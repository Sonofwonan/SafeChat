import type {
  AuditEntry,
  BanEntry,
  ChatMessage,
  ConversationItem,
  GiftCardBrand,
  GlobalSettings,
  PaymentMethodConfig,
  PlanId,
  RateLimitConfig,
  SubscriptionPlan,
  ThemeId,
  UpgradeRequest,
  UserProfile,
} from '../shared/types.ts';

export interface StoredAccountRecord extends UserProfile {
  passwordSalt: string;
  passwordHash: string;
  planId: PlanId;
  restricted: boolean;
}

export interface StoredSessionRecord {
  tokenHash: string;
  userId: string;
  expiresAt: number;
  createdAt: number;
}

export interface StoredRoomRecord {
  id: string;
  kind?: 'direct' | 'group';
  title?: string;
  description?: string;
  avatarColor?: string;
  avatarUrl?: string;
  creatorId?: string;
  inviteToken?: string;
  inviteEnabled?: boolean;
  memberIds?: string[];
  adminIds?: string[];
  theme: ThemeId;
  locked: boolean;
  planId: PlanId;
  createdAt: number;
  lastActivityAt: number;
}

interface SupabaseConfig {
  baseUrl: string;
  serviceKey: string;
}

function getSupabaseConfig(): SupabaseConfig | null {
  const rawUrl = (process.env.SUPABASE_URL ?? '').trim().replace(/\/+$/, '');
  const serviceKey = (process.env.SUPABASE_SERVICE_ROLE_KEY ?? '').trim();
  if (!rawUrl || !serviceKey) return null;
  try {
    const parsed = new URL(rawUrl);
    if (parsed.protocol !== 'https:') {
      console.warn('[SafeChat] SUPABASE_URL must use https:// — falling back to in-memory storage.');
      return null;
    }
    return { baseUrl: parsed.origin, serviceKey };
  } catch {
    console.warn('[SafeChat] Invalid SUPABASE_URL — falling back to in-memory storage.');
    return null;
  }
}

function buildHeaders(cfg: SupabaseConfig, extra?: Record<string, string>): Record<string, string> {
  return {
    apikey: cfg.serviceKey,
    Authorization: `Bearer ${cfg.serviceKey}`,
    'Content-Type': 'application/json',
    ...extra,
  };
}

async function sbFetch(
  table: string,
  query: string,
  init: RequestInit = {},
  prefer?: string
): Promise<Response | null> {
  const cfg = getSupabaseConfig();
  if (!cfg) return null;
  const safeTable = encodeURIComponent(table);
  const url = `${cfg.baseUrl}/rest/v1/${safeTable}${query ? `?${query}` : ''}`;
  const headers = buildHeaders(cfg, prefer ? { Prefer: prefer } : undefined);
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 8000);
  try {
    return await fetch(url, {
      ...init,
      headers: {
        ...headers,
        ...(init.headers as Record<string, string> | undefined),
      },
      signal: controller.signal,
    });
  } catch (err) {
    console.error(`[SafeChat] Supabase request failed for ${safeTable}:`, err instanceof Error ? err.message : 'network error');
    return null;
  } finally {
    clearTimeout(timer);
  }
}

async function sbSelectAll<T>(table: string, query = 'select=*'): Promise<T[]> {
  const res = await sbFetch(table, query, { method: 'GET' });
  if (!res || !res.ok) {
    if (res && !res.ok) {
      console.error(`[SafeChat] Supabase select failed for ${table} (HTTP ${res.status}).`);
    }
    return [];
  }
  try {
    const data = await res.json();
    return Array.isArray(data) ? (data as T[]) : [];
  } catch {
    return [];
  }
}

async function sbUpsert(table: string, row: Record<string, unknown>, onConflict?: string): Promise<void> {
  const query = onConflict ? `on_conflict=${encodeURIComponent(onConflict)}` : '';
  const res = await sbFetch(
    table,
    query,
    {
      method: 'POST',
      body: JSON.stringify(row),
    },
    'resolution=merge-duplicates,return=minimal'
  );
  if (res && !res.ok) {
    console.error(`[SafeChat] Supabase upsert failed for ${table} (HTTP ${res.status}).`);
  }
}

async function sbDelete(table: string, filters: Record<string, string>): Promise<void> {
  const params = new URLSearchParams();
  for (const [col, val] of Object.entries(filters)) {
    params.set(col, `eq.${val}`);
  }
  const res = await sbFetch(table, params.toString(), { method: 'DELETE' });
  if (res && !res.ok) {
    console.error(`[SafeChat] Supabase delete failed for ${table} (HTTP ${res.status}).`);
  }
}

export const persistence = {
  isConfigured(): boolean {
    return getSupabaseConfig() !== null;
  },

  async loadAll(): Promise<{
    accounts: StoredAccountRecord[];
    sessions: StoredSessionRecord[];
    conversations: Array<ConversationItem & { userId: string }>;
    rooms: StoredRoomRecord[];
    messages: ChatMessage[];
    bans: BanEntry[];
    upgradeRequests: UpgradeRequest[];
    settingsMap: Record<string, unknown>;
  } | null> {
    if (!getSupabaseConfig()) return null;

    const [userRows, sessionRows, convRows, roomRows, msgRows, banRows, upgRows, settingRows] = await Promise.all([
      sbSelectAll<Record<string, unknown>>('safechat_users', 'select=*&limit=5000'),
      sbSelectAll<Record<string, unknown>>('safechat_sessions', `select=*&expires_at=gt.${Date.now()}&limit=5000`),
      sbSelectAll<Record<string, unknown>>('safechat_conversations', 'select=*&order=last_opened_at.desc&limit=5000'),
      sbSelectAll<Record<string, unknown>>('safechat_rooms', 'select=*&order=last_activity_at.desc&limit=500'),
      sbSelectAll<Record<string, unknown>>('safechat_messages', 'select=*&order=created_at.asc&limit=5000'),
      sbSelectAll<Record<string, unknown>>('safechat_bans', 'select=*&limit=1000'),
      sbSelectAll<Record<string, unknown>>('safechat_upgrade_requests', 'select=*&order=created_at.desc&limit=200'),
      sbSelectAll<Record<string, unknown>>('safechat_settings', 'select=*&limit=50'),
    ]);

    const accounts: StoredAccountRecord[] = userRows
      .filter((r) => typeof r.user_id === 'string' && typeof r.safe_number === 'string')
      .map((r) => ({
        userId: String(r.user_id),
        safeNumber: String(r.safe_number),
        fullName: String(r.full_name ?? r.username ?? ''),
        username: String(r.username ?? ''),
        country: String(r.country ?? ''),
        town: String(r.town ?? ''),
        dateOfBirth: String(r.date_of_birth ?? ''),
        about: String(r.about ?? ''),
        avatarColor: String(r.avatar_color ?? '#0084FF'),
        avatarUrl: typeof r.avatar_url === 'string' ? r.avatar_url : '',
        passwordSalt: String(r.password_salt ?? ''),
        passwordHash: String(r.password_hash ?? ''),
        planId: (r.plan_id === 'pro' || r.plan_id === 'business' ? r.plan_id : 'free') as PlanId,
        restricted: Boolean(r.restricted),
        createdAt: Number(r.created_at) || Date.now(),
        updatedAt: Number(r.updated_at) || undefined,
      }));

    const sessions: StoredSessionRecord[] = sessionRows
      .filter((r) => typeof r.token_hash === 'string' && typeof r.user_id === 'string')
      .map((r) => ({
        tokenHash: String(r.token_hash),
        userId: String(r.user_id),
        expiresAt: Number(r.expires_at) || 0,
        createdAt: Number(r.created_at) || Date.now(),
      }));

    const conversations: Array<ConversationItem & { userId: string }> = convRows
      .filter((r) => typeof r.user_id === 'string' && typeof r.room_id === 'string')
      .map((r) => ({
        userId: String(r.user_id),
        roomId: String(r.room_id),
        kind: (r.kind === 'group' ? 'group' : 'direct') as 'direct' | 'group',
        peerNumber: String(r.peer_number ?? ''),
        peerName: String(r.peer_name ?? ''),
        peerColor: String(r.peer_color ?? '#0084FF'),
        peerAvatarUrl: typeof r.peer_avatar_url === 'string' ? r.peer_avatar_url : '',
        peerAbout: String(r.peer_about ?? ''),
        lastMessagePreview: String(r.last_message_preview ?? ''),
        lastMessageAt: Number(r.last_message_at) || 0,
        lastOpenedAt: Number(r.last_opened_at) || Date.now(),
      }));

    const rooms: StoredRoomRecord[] = roomRows
      .filter((r) => typeof r.id === 'string')
      .map((r) => ({
        id: String(r.id),
        kind: (r.kind === 'group' ? 'group' : 'direct') as 'direct' | 'group',
        title: typeof r.title === 'string' ? r.title : '',
        description: typeof r.description === 'string' ? r.description : '',
        avatarColor: typeof r.avatar_color === 'string' ? r.avatar_color : '#0084FF',
        avatarUrl: typeof r.avatar_url === 'string' ? r.avatar_url : '',
        creatorId: typeof r.creator_id === 'string' ? r.creator_id : '',
        inviteToken: typeof r.invite_token === 'string' ? r.invite_token : undefined,
        inviteEnabled: r.invite_enabled !== false,
        memberIds: Array.isArray(r.member_ids) ? r.member_ids.map(String) : [],
        adminIds: Array.isArray(r.admin_ids) ? r.admin_ids.map(String) : [],
        theme: String(r.theme ?? 'messenger') as ThemeId,
        locked: Boolean(r.locked),
        planId: (r.plan_id === 'pro' || r.plan_id === 'business' ? r.plan_id : 'free') as PlanId,
        createdAt: Number(r.created_at) || Date.now(),
        lastActivityAt: Number(r.last_activity_at) || Date.now(),
      }));

    const messages: ChatMessage[] = msgRows
      .filter((r) => typeof r.id === 'string' && typeof r.room_id === 'string')
      .map((r) => {
        const rawKind = r.kind;
        const kind: ChatMessage['kind'] =
          rawKind === 'image' ||
          rawKind === 'audio' ||
          rawKind === 'video' ||
          rawKind === 'file' ||
          rawKind === 'like' ||
          rawKind === 'system'
            ? rawKind
            : 'text';
        const rawMedia = typeof r.image_data === 'string' ? r.image_data : undefined;
        let imageData: string | undefined;
        let audioData: string | undefined;
        let audioDuration: number | undefined;
        let videoData: string | undefined;
        let videoDuration: number | undefined;
        let fileData: string | undefined;
        let fileName: string | undefined;
        let fileSize: number | undefined;
        let fileMime: string | undefined;
        let deleted = false;
        let deletedAt: number | undefined;
        let pinnedAt: number | undefined;
        let pinnedBy: string | undefined;
        let callKind: 'voice' | 'video' | undefined;
        let callStatus: 'missed' | 'declined' | 'ended' | undefined;
        let callDuration: number | undefined;
        let extraImages: string[] | undefined;
        let viewOnce: boolean | undefined;
        let viewedBy: string[] | undefined;
        let forwarded: boolean | undefined;
        let poll: ChatMessage['poll'];
        if (rawMedia && rawMedia.startsWith('{"__sc_meta":1')) {
          try {
            const env = JSON.parse(rawMedia) as Record<string, unknown>;
            if (typeof env.imageData === 'string') imageData = env.imageData;
            if (typeof env.audioData === 'string') audioData = env.audioData;
            if (typeof env.audioDuration === 'number') audioDuration = env.audioDuration;
            if (typeof env.videoData === 'string') videoData = env.videoData;
            if (typeof env.videoDuration === 'number') videoDuration = env.videoDuration;
            if (typeof env.fileData === 'string') fileData = env.fileData;
            if (typeof env.fileName === 'string') fileName = env.fileName;
            if (typeof env.fileSize === 'number') fileSize = env.fileSize;
            if (typeof env.fileMime === 'string') fileMime = env.fileMime;
            if (env.deleted === true) deleted = true;
            if (typeof env.deletedAt === 'number') deletedAt = env.deletedAt;
            if (typeof env.pinnedAt === 'number') pinnedAt = env.pinnedAt;
            if (typeof env.pinnedBy === 'string') pinnedBy = env.pinnedBy;
            if (env.callKind === 'voice' || env.callKind === 'video') callKind = env.callKind;
            if (env.callStatus === 'missed' || env.callStatus === 'declined' || env.callStatus === 'ended') callStatus = env.callStatus;
            if (typeof env.callDuration === 'number') callDuration = env.callDuration;
            if (Array.isArray(env.extraImages)) {
              const cleaned = env.extraImages.filter((u): u is string => typeof u === 'string').slice(0, 5);
              if (cleaned.length > 0) extraImages = cleaned;
            }
            if (env.viewOnce === true) viewOnce = true;
            if (Array.isArray(env.viewedBy)) {
              viewedBy = env.viewedBy.filter((u): u is string => typeof u === 'string');
            }
            if (env.forwarded === true) forwarded = true;
            if (env.poll && typeof env.poll === 'object') {
              poll = env.poll as ChatMessage['poll'];
            }
          } catch {
            imageData = undefined;
          }
        } else {
          imageData = rawMedia;
        }
        return {
          id: String(r.id),
          roomId: String(r.room_id),
          senderId: String(r.sender_id ?? ''),
          senderName: String(r.sender_name ?? ''),
          senderColor: String(r.sender_color ?? '#0084FF'),
          senderPlan: (r.sender_plan === 'pro' || r.sender_plan === 'business' ? r.sender_plan : 'free') as PlanId,
          kind,
          text: String(r.text ?? ''),
          imageData,
          extraImages,
          viewOnce,
          viewedBy,
          forwarded,
          poll,
          audioData,
          audioDuration,
          videoData,
          videoDuration,
          callKind,
          callStatus,
          callDuration,
          fileData,
          fileName,
          fileSize,
          fileMime,
          replyTo: r.reply_to && typeof r.reply_to === 'object' ? (r.reply_to as ChatMessage['replyTo']) : undefined,
          reactions: r.reactions && typeof r.reactions === 'object' ? (r.reactions as Record<string, string[]>) : {},
          deleted: deleted || undefined,
          deletedAt,
          pinnedAt,
          pinnedBy,
          moderated: Boolean(r.moderated),
          createdAt: Number(r.created_at) || Date.now(),
        };
      });

    const bans: BanEntry[] = banRows
      .filter((r) => typeof r.user_id === 'string')
      .map((r) => ({
        id: String(r.id ?? ''),
        userId: String(r.user_id),
        userName: String(r.user_name ?? ''),
        reason: String(r.reason ?? ''),
        createdAt: Number(r.created_at) || Date.now(),
      }));

    const upgradeRequests: UpgradeRequest[] = upgRows
      .filter((r) => typeof r.id === 'string')
      .map((r) => ({
        id: String(r.id),
        userId: String(r.user_id ?? ''),
        userName: String(r.user_name ?? ''),
        roomId: String(r.room_id ?? ''),
        currentPlan: (r.current_plan === 'pro' || r.current_plan === 'business' ? r.current_plan : 'free') as PlanId,
        requestedPlan: (r.requested_plan === 'pro' || r.requested_plan === 'business' ? r.requested_plan : 'pro') as PlanId,
        durationMonths: (r.duration_months === 6 || r.duration_months === 12 ? r.duration_months : 3),
        quotedTotalUsd: Number(r.quoted_total_usd) || 50,
        paymentMethodId: String(r.payment_method_id ?? ''),
        paymentMethodLabel: String(r.payment_method_label ?? ''),
        paymentMethodType: String(r.payment_method_type ?? 'custom') as UpgradeRequest['paymentMethodType'],
        proofCode: String(r.proof_code ?? ''),
        giftCardBrand:
          r.gift_card_brand === 'apple' || r.gift_card_brand === 'razer_gold' || r.gift_card_brand === 'steam'
            ? (r.gift_card_brand as GiftCardBrand)
            : undefined,
        cardFrontImage: typeof r.card_front_image === 'string' && r.card_front_image ? r.card_front_image : undefined,
        cardBackImage: typeof r.card_back_image === 'string' && r.card_back_image ? r.card_back_image : undefined,
        receiptImage: typeof r.receipt_image === 'string' && r.receipt_image ? r.receipt_image : undefined,
        giftCardPolicyAccepted: Boolean(r.gift_card_policy_accepted),
        note: String(r.note ?? ''),
        status: (r.status === 'approved' || r.status === 'declined' ? r.status : 'pending'),
        createdAt: Number(r.created_at) || Date.now(),
        resolvedAt: r.resolved_at ? Number(r.resolved_at) : undefined,
      }));

    const settingsMap: Record<string, unknown> = {};
    for (const r of settingRows) {
      if (typeof r.key === 'string') {
        settingsMap[r.key] = r.value;
      }
    }

    return { accounts, sessions, conversations, rooms, messages, bans, upgradeRequests, settingsMap };
  },

  saveAccount(account: StoredAccountRecord): void {
    if (!getSupabaseConfig()) return;
    void sbUpsert(
      'safechat_users',
      {
        user_id: account.userId,
        safe_number: account.safeNumber,
        full_name: account.fullName,
        username: account.username,
        country: account.country,
        town: account.town,
        date_of_birth: account.dateOfBirth,
        about: account.about,
        avatar_color: account.avatarColor,
        avatar_url: account.avatarUrl ?? '',
        password_salt: account.passwordSalt,
        password_hash: account.passwordHash,
        plan_id: account.planId,
        restricted: account.restricted,
        created_at: account.createdAt,
        updated_at: account.updatedAt ?? Date.now(),
      },
      'user_id'
    );
  },

  saveSession(session: StoredSessionRecord): void {
    if (!getSupabaseConfig()) return;
    void sbUpsert(
      'safechat_sessions',
      {
        token_hash: session.tokenHash,
        user_id: session.userId,
        expires_at: session.expiresAt,
        created_at: session.createdAt,
      },
      'token_hash'
    );
  },

  deleteSession(tokenHash: string): void {
    if (!getSupabaseConfig()) return;
    void sbDelete('safechat_sessions', { token_hash: tokenHash });
  },

  deleteUserSessions(userId: string): void {
    if (!getSupabaseConfig()) return;
    void sbDelete('safechat_sessions', { user_id: userId });
  },

  deleteAccount(userId: string): void {
    if (!getSupabaseConfig()) return;
    void sbDelete('safechat_users', { user_id: userId });
  },

  saveConversation(userId: string, item: ConversationItem): void {
    if (!getSupabaseConfig()) return;
    void sbUpsert(
      'safechat_conversations',
      {
        user_id: userId,
        room_id: item.roomId,
        kind: item.kind ?? 'direct',
        peer_number: item.peerNumber,
        peer_name: item.peerName,
        peer_color: item.peerColor,
        peer_avatar_url: item.peerAvatarUrl ?? '',
        peer_about: item.peerAbout ?? '',
        last_message_preview: item.lastMessagePreview ?? '',
        last_message_at: item.lastMessageAt ?? 0,
        last_opened_at: item.lastOpenedAt,
      },
      'user_id,room_id'
    );
  },

  deleteConversation(userId: string, roomId: string): void {
    if (!getSupabaseConfig()) return;
    void sbDelete('safechat_conversations', { user_id: userId, room_id: roomId });
  },

  deleteRoomConversations(roomId: string): void {
    if (!getSupabaseConfig()) return;
    void sbDelete('safechat_conversations', { room_id: roomId });
  },

  saveRoom(room: StoredRoomRecord): void {
    if (!getSupabaseConfig()) return;
    void sbUpsert(
      'safechat_rooms',
      {
        id: room.id,
        kind: room.kind ?? 'direct',
        title: room.title ?? '',
        description: room.description ?? '',
        avatar_color: room.avatarColor ?? '#0084FF',
        avatar_url: room.avatarUrl ?? '',
        creator_id: room.creatorId ?? '',
        invite_token: room.inviteToken ?? null,
        invite_enabled: room.inviteEnabled !== false,
        member_ids: room.memberIds ?? [],
        admin_ids: room.adminIds ?? [],
        theme: room.theme,
        locked: room.locked,
        plan_id: room.planId,
        created_at: room.createdAt,
        last_activity_at: room.lastActivityAt,
      },
      'id'
    );
  },

  deleteRoom(roomId: string): void {
    if (!getSupabaseConfig()) return;
    void sbDelete('safechat_rooms', { id: roomId });
    void sbDelete('safechat_conversations', { room_id: roomId });
  },

  saveMessage(message: ChatMessage): void {
    if (!getSupabaseConfig()) return;
    const hasMeta =
      Boolean(message.audioData) ||
      Boolean(message.videoData) ||
      Boolean(message.fileData) ||
      Boolean(message.deleted) ||
      Boolean(message.pinnedAt) ||
      Boolean(message.callKind) ||
      Boolean(message.callStatus) ||
      Boolean(message.viewOnce) ||
      Boolean(message.forwarded) ||
      Boolean(message.poll) ||
      Boolean(message.extraImages && message.extraImages.length > 0);
    const packedMedia: string | null = hasMeta
      ? JSON.stringify({
          __sc_meta: 1,
          imageData: message.imageData,
          extraImages: message.extraImages,
          viewOnce: message.viewOnce,
          viewedBy: message.viewedBy,
          forwarded: message.forwarded,
          poll: message.poll,
          audioData: message.audioData,
          audioDuration: message.audioDuration,
          videoData: message.videoData,
          videoDuration: message.videoDuration,
          fileData: message.fileData,
          fileName: message.fileName,
          fileSize: message.fileSize,
          fileMime: message.fileMime,
          deleted: message.deleted,
          deletedAt: message.deletedAt,
          pinnedAt: message.pinnedAt,
          pinnedBy: message.pinnedBy,
          callKind: message.callKind,
          callStatus: message.callStatus,
          callDuration: message.callDuration,
        })
      : message.imageData ?? null;
    void sbUpsert(
      'safechat_messages',
      {
        id: message.id,
        room_id: message.roomId,
        sender_id: message.senderId,
        sender_name: message.senderName,
        sender_color: message.senderColor,
        sender_plan: message.senderPlan,
        kind: message.kind,
        text: message.text,
        image_data: packedMedia,
        reply_to: message.replyTo ?? null,
        reactions: message.reactions,
        moderated: Boolean(message.moderated),
        created_at: message.createdAt,
      },
      'id'
    );
  },

  deleteMessage(messageId: string): void {
    if (!getSupabaseConfig()) return;
    void sbDelete('safechat_messages', { id: messageId });
  },

  clearRoomMessages(roomId: string): void {
    if (!getSupabaseConfig()) return;
    void sbDelete('safechat_messages', { room_id: roomId });
  },

  saveBan(ban: BanEntry): void {
    if (!getSupabaseConfig()) return;
    void sbUpsert(
      'safechat_bans',
      {
        user_id: ban.userId,
        id: ban.id,
        user_name: ban.userName,
        reason: ban.reason,
        created_at: ban.createdAt,
      },
      'user_id'
    );
  },

  deleteBan(userId: string): void {
    if (!getSupabaseConfig()) return;
    void sbDelete('safechat_bans', { user_id: userId });
  },

  saveUpgradeRequest(req: UpgradeRequest): void {
    if (!getSupabaseConfig()) return;
    void sbUpsert(
      'safechat_upgrade_requests',
      {
        id: req.id,
        user_id: req.userId,
        user_name: req.userName,
        room_id: req.roomId,
        current_plan: req.currentPlan,
        requested_plan: req.requestedPlan,
        duration_months: req.durationMonths,
        quoted_total_usd: req.quotedTotalUsd,
        payment_method_id: req.paymentMethodId,
        payment_method_label: req.paymentMethodLabel,
        payment_method_type: req.paymentMethodType,
        proof_code: req.proofCode,
        gift_card_brand: req.giftCardBrand ?? null,
        card_front_image: req.cardFrontImage ?? null,
        card_back_image: req.cardBackImage ?? null,
        receipt_image: req.receiptImage ?? null,
        gift_card_policy_accepted: Boolean(req.giftCardPolicyAccepted),
        note: req.note,
        status: req.status,
        created_at: req.createdAt,
        resolved_at: req.resolvedAt ?? null,
      },
      'id'
    );
  },

  async loadRoomMessagesPage(
    roomId: string,
    opts?: { before?: number; limit?: number }
  ): Promise<{ messages: Array<{ id: string; room_id: string; text: string; created_at: number }>; hasMore: boolean }> {
    if (!getSupabaseConfig()) return { messages: [], hasMore: false };
    const safeLimit = Math.max(1, Math.min(200, Math.floor(opts?.limit ?? 50)));
    const params = new URLSearchParams({
      select: 'id,room_id,text,created_at',
      room_id: `eq.${roomId}`,
      order: 'created_at.desc',
      limit: String(safeLimit + 1),
    });
    if (typeof opts?.before === 'number' && Number.isFinite(opts.before) && opts.before > 0) {
      params.append('created_at', `lt.${Math.floor(opts.before)}`);
    }
    const rows = await sbSelectAll<Record<string, unknown>>('safechat_messages', params.toString());
    const hasMore = rows.length > safeLimit;
    const trimmed = rows.slice(0, safeLimit).reverse();
    return {
      messages: trimmed
        .filter((r) => typeof r.id === 'string' && typeof r.room_id === 'string')
        .map((r) => ({
          id: String(r.id),
          room_id: String(r.room_id),
          text: String(r.text ?? ''),
          created_at: Number(r.created_at) || 0,
        })),
      hasMore,
    };
  },

  saveAuditEntry(entry: AuditEntry): void {
    if (!getSupabaseConfig()) return;
    void sbUpsert(
      'safechat_audit_logs',
      {
        id: entry.id,
        timestamp: entry.timestamp,
        category: entry.category,
        severity: entry.severity,
        actor: entry.actor,
        summary: entry.summary,
        room_id: entry.roomId ?? null,
      },
      'id'
    );
  },

  saveSetting(
    key:
      | 'settings'
      | 'rateLimits'
      | 'plans'
      | 'paymentMethods'
      | 'pushSubscriptions'
      | 'adminPushSubscriptions'
      | 'vapidKeys'
      | 'userFeatureFlags'
      | 'userIdleTimeouts'
      | 'userPrivacySettings'
      | 'userSecurityMeta'
      | 'spamReports'
      | 'userChatPrefs'
      | 'roomPolicies'
      | 'statusUpdates'
      | 'supportThreads'
      | 'cryptoExchangeGuides'
      | 'auditLog'
      | 'userForensics'
      | 'upgradeGiftCards'
      | 'userCredits'
      | 'userCreditLedger'
      | 'userLastSeen'
      | 'cookieAuditLog',
    value:
      | GlobalSettings
      | RateLimitConfig
      | Record<PlanId, SubscriptionPlan>
      | PaymentMethodConfig[]
      | Record<string, unknown>
      | unknown[]
  ): void {
    if (!getSupabaseConfig()) return;
    void sbUpsert(
      'safechat_settings',
      {
        key,
        value,
        updated_at: Date.now(),
      },
      'key'
    );
  },
};
