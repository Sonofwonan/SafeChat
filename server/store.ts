import crypto from 'node:crypto';
import type {
  ActiveSessionInfo,
  AdminAccountSummary,
  AdminKPIs,
  AdminRoomSummary,
  AdminSnapshot,
  AdminUserDetail,
  AdminUserSessionInfo,
  AuditEntry,
  AuditSeverity,
  BanEntry,
  BlockedContactEntry,
  BroadcastBanner,
  ChatMessage,
  ConversationItem,
  ConversationKind,
  CookieAuditNameStat,
  CookieAuditRecord,
  CookieAuditSummary,
  CreditLedgerEntry,
  CryptoExchangeGuide,
  DisappearingTimer,
  GiftCardBrand,
  GlobalSearchResult,
  GlobalSettings,
  GroupInvitePreview,
  PaymentMethodConfig,
  PlanId,
  PublicAppConfig,
  PublicUserProfile,
  RateLimitConfig,
  RoomMember,
  RoomPublicState,
  SpamReportEntry,
  SpamReportStatus,
  StatusUpdate,
  StatusViewer,
  SubscriptionPlan,
  SupportMessage,
  SupportSenderRole,
  SupportThread,
  SupportThreadSummary,
  AdminForensicExportRow,
  GiftCardEntry,
  GiftCardReviewStatus,
  SyncedChatPrefs,
  SyncedStarredMessage,
  ThemeId,
  UpgradeRequest,
  UserForensicRecord,
  UserForensicSummary,
  UserPrivacySettings,
  UserProfile,
  UserUpgradeHistoryItem,
} from '../shared/types.ts';
import {
  AVATAR_COLORS,
  DEFAULT_CRYPTO_EXCHANGE_GUIDES,
  DEFAULT_DISPLAY_SETTINGS,
  DEFAULT_IDLE_TIMEOUT_MINUTES,
  DEFAULT_PRIVACY_SETTINGS,
  GIFT_CARD_BRAND_IDS,
  MAX_GIFT_CARDS_PER_REQUEST,
  MAX_IDLE_TIMEOUT_MINUTES,
  MIN_SUBSCRIPTION_TOTAL,
  THEME_PRESETS,
  canViewByAudience,
  computeForensicRiskScore,
  computeGiftCardBatchSummary,
  computeOverpaymentCredit,
  computeCreditRedemption,
  formatIdleTimeoutLabel,
  getDirectNumbersFromId,
  getDisappearingTimerMs,
  getPlanTermQuote,
  isDirectConversationId,
  isGroupConversationId,
  makeDirectRoomId,
  normalizeIdleTimeoutMinutes,
  normalizePrivacySettings,
  normalizeSafeNumber,
} from '../shared/types.ts';
import type { BillingDurationMonths } from '../shared/types.ts';
import { persistence } from './persistence.ts';
import type { StoredAccountRecord } from './persistence.ts';

export interface InternalRoom {
  id: string;
  kind: ConversationKind;
  title: string;
  description: string;
  avatarColor: string;
  avatarUrl: string;
  creatorId: string;
  inviteToken: string | null;
  inviteEnabled: boolean;
  memberIds: Set<string>;
  adminIds: Set<string>;
  theme: ThemeId;
  locked: boolean;
  planId: PlanId;
  members: Map<string, RoomMember>;
  messages: ChatMessage[];
  typingUserIds: Set<string>;
  createdAt: number;
  lastActivityAt: number;
}

const MAX_ROOM_MESSAGES = 200;
const MAX_AUDIT_ENTRIES = 300;
const SESSION_TTL_MS = 12 * 60 * 60 * 1000;
const USER_SESSION_IDLE_MS = DEFAULT_IDLE_TIMEOUT_MINUTES * 60 * 1000; // 20-minute default inactivity timeout
const NEVER_EXPIRE_SESSION_MS = 365 * 24 * 60 * 60 * 1000; // 1 year rolling TTL when admin sets Never (0)
const SESSION_PERSIST_INTERVAL_MS = 30 * 1000;
const LOGIN_MAX_FAILS = 5;
const LOGIN_LOCKOUT_MS = 2 * 60 * 1000;

export const DEFAULT_PLANS: Record<PlanId, SubscriptionPlan> = {
  free: {
    id: 'free',
    name: 'Free',
    tagline: 'Simple texting to get started',
    priceMonthly: 0,
    listPriceMonthly: 0,
    termPrices: { 3: 0, 6: 0, 12: 0 },
    dailyMessageLimit: 40,
    rateLimitMultiplier: 1,
    maxRoomSize: 2,
    allowImages: false,
    allowVoiceCalls: false,
    allowVideoCalls: false,
    allowCustomThemes: false,
    allowReactions: true,
    allowDualPhone: false,
  },
  pro: {
    id: 'pro',
    name: 'Standard',
    tagline: 'More messages, photos, and voice calls',
    priceMonthly: 17,
    listPriceMonthly: 20,
    termPrices: { 3: 50, 6: 100, 12: 150 },
    dailyMessageLimit: 500,
    rateLimitMultiplier: 2,
    maxRoomSize: 2,
    allowImages: true,
    allowVoiceCalls: true,
    allowVideoCalls: false,
    allowCustomThemes: true,
    allowReactions: true,
    allowDualPhone: false,
  },
  business: {
    id: 'business',
    name: 'Plus',
    tagline: 'Unlimited chat, photos, voice, and video calls',
    priceMonthly: 33,
    listPriceMonthly: 40,
    termPrices: { 3: 100, 6: 150, 12: 250 },
    dailyMessageLimit: 0,
    rateLimitMultiplier: 4,
    maxRoomSize: 2,
    allowImages: true,
    allowVoiceCalls: true,
    allowVideoCalls: true,
    allowCustomThemes: true,
    allowReactions: true,
    allowDualPhone: false,
  },
};

export const DEFAULT_RATE_LIMITS: RateLimitConfig = {
  windowSeconds: 5,
  maxMessagesPerWindow: 5,
  slowModeSeconds: 0,
  maxMessageLength: 1000,
  maxImageKB: 500,
  maxMembersPerRoom: 2,
  maxGroupMembers: 50,
  maxConcurrentRooms: 500,
  autoMuteStrikes: 4,
  autoMuteMinutes: 2,
  wordFilterEnabled: true,
  wordFilterMode: 'mask',
  blockedWords: ['spamlink', 'scam', 'phishing'],
};

export const DEFAULT_PAYMENT_METHODS: PaymentMethodConfig[] = [
  {
    id: 'card',
    type: 'card',
    label: 'Debit / Credit Card',
    enabled: true,
    networkOrRegion: 'Visa · Mastercard · Regional Cards',
    instructions: 'Card payment instructions can be configured in Admin → Subscriptions → Payment Methods.',
    requiresProofCode: true,
    proofLabel: 'Payment Reference / Receipt ID',
    allowedRegions: ['asia', 'russia'],
  },
  {
    id: 'gift-card',
    type: 'gift_card',
    label: 'Gift Cards',
    enabled: true,
    networkOrRegion: 'Apple · Razer Gold · Steam',
    instructions: 'Select Apple, Razer Gold, or Steam below. Scan or upload the card front, scratched back, and purchase receipt (within 12 hours). Partially used cards are not accepted.',
    requiresProofCode: false,
    proofLabel: 'Scanned Card & Receipt Photos',
    allowedRegions: ['us', 'europe', 'africa', 'other'],
  },
  {
    id: 'btc',
    type: 'crypto',
    label: 'Bitcoin (BTC)',
    cryptoSymbol: 'BTC',
    enabled: true,
    networkOrRegion: 'Bitcoin Network',
    instructions: 'Configure your BTC wallet address in Admin → Subscriptions → Payment Methods.',
    requiresProofCode: true,
    proofLabel: 'Transaction Hash (TXID)',
    allowedRegions: ['us', 'europe', 'africa', 'other'],
  },
  {
    id: 'usdt-trc20',
    type: 'crypto',
    label: 'USDT (TRC20)',
    cryptoSymbol: 'USDT',
    enabled: true,
    networkOrRegion: 'Tron (TRC20)',
    instructions: 'Configure your USDT TRC20 wallet address in Admin → Subscriptions → Payment Methods.',
    requiresProofCode: true,
    proofLabel: 'Transaction Hash (TXID)',
    allowedRegions: ['us', 'europe', 'africa', 'other'],
  },
  {
    id: 'eth',
    type: 'crypto',
    label: 'Ethereum (ETH)',
    cryptoSymbol: 'ETH',
    enabled: true,
    networkOrRegion: 'Ethereum (ERC20)',
    instructions: 'Configure your ETH wallet address in Admin → Subscriptions → Payment Methods.',
    requiresProofCode: true,
    proofLabel: 'Transaction Hash (TXID)',
    allowedRegions: ['us', 'europe', 'africa', 'other'],
  },
  {
    id: 'sol',
    type: 'crypto',
    label: 'Solana (SOL)',
    cryptoSymbol: 'SOL',
    enabled: true,
    networkOrRegion: 'Solana Network',
    instructions: 'Configure your Solana wallet address in Admin → Subscriptions → Payment Methods.',
    requiresProofCode: true,
    proofLabel: 'Transaction Signature',
    allowedRegions: ['us', 'europe', 'africa', 'other'],
  },
  {
    id: 'usdc',
    type: 'crypto',
    label: 'USD Coin (USDC)',
    cryptoSymbol: 'USDC',
    enabled: true,
    networkOrRegion: 'USDC (ERC20 / Solana / Base)',
    instructions: 'Configure your USDC wallet address in Admin → Subscriptions → Payment Methods.',
    requiresProofCode: true,
    proofLabel: 'Transaction Hash (TXID)',
    allowedRegions: ['us', 'europe', 'africa', 'other'],
  },
  {
    id: 'bank-transfer',
    type: 'bank_transfer',
    label: 'Bank Transfer',
    enabled: false,
    networkOrRegion: 'Wire / Local Transfer',
    instructions: 'Configure your bank transfer details in Admin → Subscriptions → Payment Methods.',
    requiresProofCode: true,
    proofLabel: 'Transfer Reference Number',
    allowedRegions: [],
  },
  {
    id: 'mobile-money',
    type: 'mobile_money',
    label: 'Mobile Money / Cash App',
    enabled: false,
    networkOrRegion: 'Mobile Wallet',
    instructions: 'Configure your wallet handle or phone tag in Admin → Subscriptions → Payment Methods.',
    requiresProofCode: true,
    proofLabel: 'Payment Tag or Receipt ID',
    allowedRegions: [],
  },
];

export const DEFAULT_SETTINGS: GlobalSettings = {
  maintenanceMode: false,
  allowRegistrations: true,
  pauseNewGroups: false,
  groupInvitesEnabled: true,
  imageUploadsEnabled: true,
  voiceCallsEnabled: true,
  videoCallsEnabled: true,
  cameraObsEnabled: true,
  uploadedVideoEnabled: true,
  resolutionToggleEnabled: true,
  reactionsEnabled: true,
  customThemesEnabled: true,
  showUpgradePrompts: true,
  allowFreeReplyToPaid: true,
  sponsorSharesFeatures: true,
  blurUnpaidContent: true,
  defaultTheme: 'messenger',
  upgradeHeadline: 'Unlock full private chat',
  upgradeSubtitle: 'Choose a plan starting from 3 months. Once one person subscribes, the other can reply and answer calls freely.',
  welcomeNotice: 'Private one on one conversations and invite only groups with your dedicated SafeChat number.',
  display: { ...DEFAULT_DISPLAY_SETTINGS },
};

function makeId(prefix = 'id'): string {
  return `${prefix}_${crypto.randomBytes(6).toString('hex')}`;
}

export function makeInviteToken(): string {
  return crypto.randomBytes(12).toString('base64url');
}

export function makeGroupId(): string {
  return `G${crypto.randomBytes(6).toString('hex').toUpperCase()}`;
}

export function normalizeRoomCode(raw: unknown): string {
  if (typeof raw !== 'string') return '';
  return raw
    .toUpperCase()
    .replace(/[^A-Z0-9-]/g, '')
    .slice(0, 24);
}

export function sanitizeText(raw: unknown, maxLen: number): string {
  if (typeof raw !== 'string') return '';
  return raw.replace(/\r\n/g, '\n').trim().slice(0, maxLen);
}

export function isValidImageDataUrl(raw: unknown, maxKB: number): boolean {
  if (typeof raw !== 'string') return false;
  if (!/^data:image\/(jpeg|jpg|png|webp|gif);base64,[A-Za-z0-9+/=]+$/.test(raw)) {
    return false;
  }
  const base64Part = raw.split(',')[1] ?? '';
  const approxBytes = Math.ceil((base64Part.length * 3) / 4);
  return approxBytes > 0 && approxBytes <= maxKB * 1024;
}

function escapeRegExp(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function hashPassword(password: string, salt?: string): { salt: string; hash: string } {
  const usedSalt = salt ?? crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(password, usedSalt, 64).toString('hex');
  return { salt: usedSalt, hash: derived };
}

function hashToken(token: string): string {
  return crypto.createHash('sha256').update(token).digest('hex');
}

function safeEqualHexOrText(a: string, b: string): boolean {
  const bufA = Buffer.from(a);
  const bufB = Buffer.from(b);
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

function isValidDob(raw: string): { ok: true; value: string } | { ok: false; error: string } {
  const trimmed = raw.trim();
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(trimmed);
  if (!match) {
    return { ok: false, error: 'Enter a valid date of birth (YYYY-MM-DD).' };
  }
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const date = new Date(Date.UTC(year, month - 1, day));
  if (
    date.getUTCFullYear() !== year ||
    date.getUTCMonth() !== month - 1 ||
    date.getUTCDate() !== day
  ) {
    return { ok: false, error: 'Enter a real calendar date of birth.' };
  }
  const now = new Date();
  if (date.getTime() > now.getTime()) {
    return { ok: false, error: 'Date of birth cannot be in the future.' };
  }
  if (year < 1900) {
    return { ok: false, error: 'Enter a valid birth year.' };
  }
  let age = now.getUTCFullYear() - year;
  const mDiff = now.getUTCMonth() + 1 - month;
  if (mDiff < 0 || (mDiff === 0 && now.getUTCDate() < day)) age -= 1;
  if (age < 13) {
    return { ok: false, error: 'You must be at least 13 years old to create an account.' };
  }
  return { ok: true, value: trimmed };
}

function toPublicUser(account: StoredAccountRecord): PublicUserProfile {
  return {
    username: account.username,
    safeNumber: account.safeNumber,
    avatarColor: account.avatarColor,
    avatarUrl: account.avatarUrl || '',
    about: account.about,
  };
}

function toOwnerProfile(
  account: StoredAccountRecord,
  extra?: { hasRecoveryKey?: boolean; blockedUserIds?: string[]; creditBalanceUsd?: number }
): UserProfile {
  return {
    userId: account.userId,
    fullName: account.fullName,
    username: account.username,
    safeNumber: account.safeNumber,
    country: account.country,
    town: account.town,
    dateOfBirth: account.dateOfBirth,
    about: account.about,
    avatarColor: account.avatarColor,
    avatarUrl: account.avatarUrl || '',
    cameraObsEnabled: account.cameraObsEnabled !== false,
    uploadedVideoEnabled: account.uploadedVideoEnabled !== false,
    resolutionToggleEnabled: account.resolutionToggleEnabled !== false,
    idleTimeoutMinutes: account.idleTimeoutMinutes ?? DEFAULT_IDLE_TIMEOUT_MINUTES,
    privacy: normalizePrivacySettings(account.privacy),
    hasRecoveryKey: Boolean(extra?.hasRecoveryKey),
    blockedUserIds: extra?.blockedUserIds ?? [],
    creditBalanceUsd: extra?.creditBalanceUsd ?? 0,
    createdAt: account.createdAt,
    updatedAt: account.updatedAt,
  };
}

export class SafeChatStore {
  public rooms = new Map<string, InternalRoom>();
  public plans: Record<PlanId, SubscriptionPlan> = {
    free: { ...DEFAULT_PLANS.free },
    pro: { ...DEFAULT_PLANS.pro },
    business: { ...DEFAULT_PLANS.business },
  };
  public rateLimits: RateLimitConfig = {
    ...DEFAULT_RATE_LIMITS,
    blockedWords: [...DEFAULT_RATE_LIMITS.blockedWords],
  };
  public settings: GlobalSettings = { ...DEFAULT_SETTINGS };
  public paymentMethods: PaymentMethodConfig[] = DEFAULT_PAYMENT_METHODS.map((pm) => ({ ...pm }));
  public cryptoExchangeGuides: CryptoExchangeGuide[] = DEFAULT_CRYPTO_EXCHANGE_GUIDES.map((g) => ({
    ...g,
    allowedRegions: g.allowedRegions ? [...g.allowedRegions] : undefined,
    allowedCountries: g.allowedCountries ? [...g.allowedCountries] : undefined,
  }));
  public upgradeRequests: UpgradeRequest[] = [];
  public bans = new Map<string, BanEntry>();
  public broadcast: BroadcastBanner | null = null;
  public auditLog: AuditEntry[] = [];

  // Runtime counters & sliding windows
  private messageTimestamps: number[] = [];
  private totalMessagesCount = 0;
  private rateLimitHitsCount = 0;
  private blockedMessagesCount = 0;
  private userSendHistory = new Map<string, number[]>(); // userId -> timestamps in window
  private userLastSendAt = new Map<string, number>();
  private userStrikes = new Map<string, number>();
  private userDailyQuota = new Map<string, { day: string; count: number }>();
  private userPlans = new Map<string, PlanId>();
  private restrictedUsers = new Set<string>();
  public accountsByUserId = new Map<string, StoredAccountRecord>();
  public userIdBySafeNumber = new Map<string, string>();
  private userSessions = new Map<
    string,
    { userId: string; expiresAt: number; createdAt: number; lastPersistedAt?: number; lastActiveAt?: number; deviceLabel?: string }
  >(); // tokenHash -> session
  private conversationsByUserId = new Map<string, Map<string, ConversationItem>>(); // userId -> (roomId -> item)
  private loginFailures = new Map<string, { count: number; lockedUntil: number }>(); // safeNumber -> failure state
  private pushSubscriptionsByUser = new Map<
    string,
    Array<{ endpoint: string; keys: { p256dh: string; auth: string }; updatedAt: number }>
  >();
  private adminPushSubscriptions: Array<{
    endpoint: string;
    keys: { p256dh: string; auth: string };
    deviceLabel?: string;
    updatedAt: number;
  }> = [];
  private vapidKeys: { publicKey: string; privateKey: string } | null = null;
  private userFeatureFlags = new Map<
    string,
    { cameraObsEnabled: boolean; uploadedVideoEnabled: boolean; resolutionToggleEnabled: boolean }
  >();
  private userIdleTimeouts = new Map<string, number>(); // userId -> minutes (0 = never expire)
  private userForensics = new Map<string, UserForensicRecord[]>();
  private forensicsPersistTimer: ReturnType<typeof setTimeout> | null = null;
  private userPrivacySettings = new Map<string, UserPrivacySettings>();
  private userSecurityMeta = new Map<
    string,
    { recoveryKeySalt?: string; recoveryKeyHash?: string; blockedUsers: BlockedContactEntry[] }
  >();
  private userCredits = new Map<string, number>(); // userId -> reusable USD credit from gift card overpayments
  private userCreditLedger = new Map<string, CreditLedgerEntry[]>();
  private userLastSeen = new Map<string, number>();
  private lastSeenPersistTimer: ReturnType<typeof setTimeout> | null = null;
  public cookieAuditLog: CookieAuditRecord[] = [];
  private cookieAuditPersistTimer: ReturnType<typeof setTimeout> | null = null;
  private cookieAuditDedupe = new Map<string, number>();
  private userChatPrefs = new Map<string, SyncedChatPrefs>();
  private roomPolicies = new Map<string, { announcementOnly?: boolean; disappearingTimer?: DisappearingTimer }>();
  public statusUpdates: StatusUpdate[] = [];
  public spamReports: SpamReportEntry[] = [];
  public supportThreads = new Map<string, SupportThread>();
  public persistenceReady = false;

  public async hydrateFromPersistence(): Promise<void> {
    if (!persistence.isConfigured()) {
      this.persistenceReady = false;
      return;
    }
    const data = await persistence.loadAll();
    if (!data) return;

    this.accountsByUserId.clear();
    this.userIdBySafeNumber.clear();
    for (const acc of data.accounts) {
      this.accountsByUserId.set(acc.userId, acc);
      this.userIdBySafeNumber.set(acc.safeNumber, acc.userId);
      this.userPlans.set(acc.userId, acc.planId);
      if (acc.restricted) this.restrictedUsers.add(acc.userId);
    }

    this.userSessions.clear();
    const now = Date.now();
    for (const s of data.sessions) {
      if (s.expiresAt > now && this.accountsByUserId.has(s.userId)) {
        this.userSessions.set(s.tokenHash, {
          userId: s.userId,
          expiresAt: s.expiresAt,
          createdAt: s.createdAt,
          lastPersistedAt: now,
        });
      }
    }

    this.conversationsByUserId.clear();
    for (const conv of data.conversations) {
      if (!this.conversationsByUserId.has(conv.userId)) {
        this.conversationsByUserId.set(conv.userId, new Map());
      }
      this.conversationsByUserId.get(conv.userId)!.set(conv.roomId, {
        roomId: conv.roomId,
        kind: conv.kind === 'group' || isGroupConversationId(conv.roomId) ? 'group' : 'direct',
        peerNumber: conv.peerNumber,
        peerName: conv.peerName,
        peerColor: conv.peerColor,
        peerAvatarUrl: conv.peerAvatarUrl ?? '',
        peerAbout: conv.peerAbout,
        lastMessagePreview: conv.lastMessagePreview,
        lastMessageAt: conv.lastMessageAt,
        lastOpenedAt: conv.lastOpenedAt,
      });
    }

    this.rooms.clear();
    for (const r of data.rooms) {
      const kind: ConversationKind =
        r.kind === 'group' || isGroupConversationId(r.id) ? 'group' : 'direct';
      // Drop legacy random room codes that are neither 1-on-1 direct pairs nor invite groups
      if (kind === 'direct' && !isDirectConversationId(r.id)) continue;
      this.rooms.set(r.id, {
        id: r.id,
        kind,
        title: r.title ?? '',
        description: r.description ?? '',
        avatarColor: r.avatarColor ?? AVATAR_COLORS[0],
        avatarUrl: r.avatarUrl ?? '',
        creatorId: r.creatorId ?? '',
        inviteToken: r.inviteToken ?? null,
        inviteEnabled: r.inviteEnabled !== false,
        memberIds: new Set(r.memberIds ?? []),
        adminIds: new Set(r.adminIds ?? (r.creatorId ? [r.creatorId] : [])),
        theme: r.theme,
        locked: r.locked,
        planId: r.planId,
        members: new Map(),
        messages: [],
        typingUserIds: new Set(),
        createdAt: r.createdAt,
        lastActivityAt: r.lastActivityAt,
      });
    }

    for (const msg of data.messages) {
      const room = this.rooms.get(msg.roomId);
      if (room && !room.messages.some((m) => m.id === msg.id)) {
        room.messages.push(msg);
        if (room.messages.length > MAX_ROOM_MESSAGES) {
          room.messages.shift();
        }
      }
    }

    this.bans.clear();
    for (const ban of data.bans) {
      this.bans.set(ban.userId, ban);
    }

    this.upgradeRequests = data.upgradeRequests;

    if (data.settingsMap.settings && typeof data.settingsMap.settings === 'object') {
      this.settings = { ...this.settings, ...(data.settingsMap.settings as Partial<GlobalSettings>) };
    }
    if (data.settingsMap.rateLimits && typeof data.settingsMap.rateLimits === 'object') {
      this.rateLimits = { ...this.rateLimits, ...(data.settingsMap.rateLimits as Partial<RateLimitConfig>) };
    }
    if (data.settingsMap.plans && typeof data.settingsMap.plans === 'object') {
      const p = data.settingsMap.plans as Partial<Record<PlanId, SubscriptionPlan>>;
      let migratedLegacyPlans = false;
      if (p.free) this.plans.free = p.free;
      if (p.pro) {
        const tp = p.pro.termPrices;
        if (tp && tp[3] === 84 && tp[6] === 156 && tp[12] === 276) {
          this.plans.pro = {
            ...p.pro,
            priceMonthly: DEFAULT_PLANS.pro.priceMonthly,
            listPriceMonthly: DEFAULT_PLANS.pro.listPriceMonthly,
            termPrices: { ...DEFAULT_PLANS.pro.termPrices },
          };
          migratedLegacyPlans = true;
        } else {
          this.plans.pro = p.pro;
        }
      }
      if (p.business) {
        const tp = p.business.termPrices;
        if (tp && tp[3] === 120 && tp[6] === 216 && tp[12] === 384) {
          this.plans.business = {
            ...p.business,
            priceMonthly: DEFAULT_PLANS.business.priceMonthly,
            listPriceMonthly: DEFAULT_PLANS.business.listPriceMonthly,
            termPrices: { ...DEFAULT_PLANS.business.termPrices },
          };
          migratedLegacyPlans = true;
        } else {
          this.plans.business = p.business;
        }
      }
      if (migratedLegacyPlans) {
        persistence.saveSetting('plans', this.plans);
      }
    }
    if (Array.isArray(data.settingsMap.paymentMethods)) {
      let migratedUsaPayments = false;
      this.paymentMethods = (data.settingsMap.paymentMethods as PaymentMethodConfig[]).map((pm) => {
        if (
          pm.type === 'crypto' &&
          Array.isArray(pm.allowedRegions) &&
          pm.allowedRegions.length === 3 &&
          [...pm.allowedRegions].sort().join(',') === 'africa,europe,other'
        ) {
          migratedUsaPayments = true;
          return { ...pm, allowedRegions: ['us', 'europe', 'africa', 'other'] };
        }
        return pm;
      });
      if (migratedUsaPayments) {
        persistence.saveSetting('paymentMethods', this.paymentMethods);
      }
    }
    if (Array.isArray(data.settingsMap.cryptoExchangeGuides)) {
      this.cryptoExchangeGuides = data.settingsMap.cryptoExchangeGuides as CryptoExchangeGuide[];
    }
    if (data.settingsMap.vapidKeys && typeof data.settingsMap.vapidKeys === 'object') {
      const vk = data.settingsMap.vapidKeys as { publicKey?: unknown; privateKey?: unknown };
      if (typeof vk.publicKey === 'string' && vk.publicKey && typeof vk.privateKey === 'string' && vk.privateKey) {
        this.vapidKeys = { publicKey: vk.publicKey, privateKey: vk.privateKey };
      }
    }
    this.pushSubscriptionsByUser.clear();
    if (data.settingsMap.pushSubscriptions && typeof data.settingsMap.pushSubscriptions === 'object') {
      const rawMap = data.settingsMap.pushSubscriptions as Record<string, unknown>;
      for (const [uid, list] of Object.entries(rawMap)) {
        if (!Array.isArray(list) || !this.accountsByUserId.has(uid)) continue;
        const cleaned = list
          .filter((item): item is { endpoint: string; keys: { p256dh: string; auth: string }; updatedAt?: number } => {
            if (!item || typeof item !== 'object') return false;
            const obj = item as Record<string, unknown>;
            const keys = obj.keys as Record<string, unknown> | undefined;
            return (
              typeof obj.endpoint === 'string' &&
              obj.endpoint.startsWith('https://') &&
              Boolean(keys) &&
              typeof keys?.p256dh === 'string' &&
              typeof keys?.auth === 'string'
            );
          })
          .map((item) => ({
            endpoint: item.endpoint,
            keys: { p256dh: item.keys.p256dh, auth: item.keys.auth },
            updatedAt: Number(item.updatedAt) || Date.now(),
          }))
          .slice(0, 10);
        if (cleaned.length > 0) this.pushSubscriptionsByUser.set(uid, cleaned);
      }
    }
    this.adminPushSubscriptions = [];
    if (Array.isArray(data.settingsMap.adminPushSubscriptions)) {
      this.adminPushSubscriptions = data.settingsMap.adminPushSubscriptions
        .filter((item): item is { endpoint: string; keys: { p256dh: string; auth: string }; deviceLabel?: string; updatedAt?: number } => {
          if (!item || typeof item !== 'object') return false;
          const obj = item as Record<string, unknown>;
          const keys = obj.keys as Record<string, unknown> | undefined;
          return (
            typeof obj.endpoint === 'string' &&
            obj.endpoint.startsWith('https://') &&
            typeof keys?.p256dh === 'string' &&
            typeof keys?.auth === 'string'
          );
        })
        .map((item) => ({
          endpoint: item.endpoint,
          keys: { p256dh: item.keys.p256dh, auth: item.keys.auth },
          deviceLabel: typeof item.deviceLabel === 'string' ? item.deviceLabel.slice(0, 80) : 'Admin device',
          updatedAt: Number(item.updatedAt) || Date.now(),
        }))
        .slice(0, 20);
    }
    this.userFeatureFlags.clear();
    if (data.settingsMap.userFeatureFlags && typeof data.settingsMap.userFeatureFlags === 'object') {
      const rawFlags = data.settingsMap.userFeatureFlags as Record<string, unknown>;
      for (const [uid, entry] of Object.entries(rawFlags)) {
        if (!entry || typeof entry !== 'object') continue;
        const obj = entry as Record<string, unknown>;
        const flags = {
          cameraObsEnabled: obj.cameraObsEnabled !== false,
          uploadedVideoEnabled: obj.uploadedVideoEnabled !== false,
          resolutionToggleEnabled: obj.resolutionToggleEnabled !== false,
        };
        this.userFeatureFlags.set(uid, flags);
        const acc = this.accountsByUserId.get(uid);
        if (acc) {
          acc.cameraObsEnabled = flags.cameraObsEnabled;
          acc.uploadedVideoEnabled = flags.uploadedVideoEnabled;
          acc.resolutionToggleEnabled = flags.resolutionToggleEnabled;
        }
      }
    }
    this.userIdleTimeouts.clear();
    if (data.settingsMap.userIdleTimeouts && typeof data.settingsMap.userIdleTimeouts === 'object') {
      const rawTimeouts = data.settingsMap.userIdleTimeouts as Record<string, unknown>;
      for (const [uid, entry] of Object.entries(rawTimeouts)) {
        const minutes = normalizeIdleTimeoutMinutes(entry);
        if (minutes === null) continue;
        this.userIdleTimeouts.set(uid, minutes);
        const acc = this.accountsByUserId.get(uid);
        if (acc) acc.idleTimeoutMinutes = minutes;
      }
    }
    this.supportThreads.clear();
    if (data.settingsMap.supportThreads && typeof data.settingsMap.supportThreads === 'object') {
      const rawThreads = data.settingsMap.supportThreads as Record<string, unknown>;
      for (const [uid, entry] of Object.entries(rawThreads)) {
        if (!entry || typeof entry !== 'object') continue;
        const obj = entry as Partial<SupportThread>;
        if (!Array.isArray(obj.messages)) continue;
        this.supportThreads.set(uid, {
          userId: uid,
          username: typeof obj.username === 'string' ? obj.username : 'User',
          safeNumber: typeof obj.safeNumber === 'string' ? obj.safeNumber : '',
          country: typeof obj.country === 'string' ? obj.country : '',
          avatarColor: typeof obj.avatarColor === 'string' ? obj.avatarColor : '#0084FF',
          avatarUrl: typeof obj.avatarUrl === 'string' ? obj.avatarUrl : '',
          status: obj.status === 'resolved' ? 'resolved' : 'open',
          unreadForAdmin: Number(obj.unreadForAdmin) || 0,
          unreadForUser: Number(obj.unreadForUser) || 0,
          updatedAt: Number(obj.updatedAt) || Date.now(),
          messages: obj.messages
            .filter((m): m is SupportMessage => Boolean(m && typeof m.id === 'string' && typeof m.text === 'string'))
            .map((m) => ({
              id: m.id,
              sender: m.sender,
              senderName: m.senderName,
              text: m.text,
              createdAt: m.createdAt,
              ...(typeof m.imageData === 'string' &&
              /^data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+/=]+$/.test(m.imageData) &&
              m.imageData.length <= 950_000
                ? { imageData: m.imageData }
                : {}),
            }))
            .slice(-120),
        });
      }
    }
    this.userPrivacySettings.clear();
    if (data.settingsMap.userPrivacySettings && typeof data.settingsMap.userPrivacySettings === 'object') {
      const rawPrivacy = data.settingsMap.userPrivacySettings as Record<string, unknown>;
      for (const [uid, entry] of Object.entries(rawPrivacy)) {
        if (!entry || typeof entry !== 'object') continue;
        const normalized = normalizePrivacySettings(entry);
        this.userPrivacySettings.set(uid, normalized);
        const acc = this.accountsByUserId.get(uid);
        if (acc) {
          acc.privacy = normalized;
        }
      }
    }

    this.userSecurityMeta.clear();
    if (data.settingsMap.userSecurityMeta && typeof data.settingsMap.userSecurityMeta === 'object') {
      const rawSec = data.settingsMap.userSecurityMeta as Record<string, unknown>;
      for (const [uid, entry] of Object.entries(rawSec)) {
        if (!entry || typeof entry !== 'object') continue;
        const obj = entry as Record<string, unknown>;
        const blockedRaw = Array.isArray(obj.blockedUsers) ? obj.blockedUsers : [];
        const blockedUsers: BlockedContactEntry[] = blockedRaw
          .filter((b): b is Record<string, unknown> => Boolean(b && typeof b === 'object'))
          .map((b) => ({
            userId: String(b.userId ?? ''),
            name: String(b.name ?? 'User'),
            safeNumber: String(b.safeNumber ?? ''),
            blockedAt: Number(b.blockedAt) || Date.now(),
          }))
          .filter((b) => Boolean(b.userId));
        this.userSecurityMeta.set(uid, {
          recoveryKeySalt: typeof obj.recoveryKeySalt === 'string' ? obj.recoveryKeySalt : undefined,
          recoveryKeyHash: typeof obj.recoveryKeyHash === 'string' ? obj.recoveryKeyHash : undefined,
          blockedUsers,
        });
      }
    }
    this.spamReports = [];
    if (Array.isArray(data.settingsMap.spamReports)) {
      this.spamReports = (data.settingsMap.spamReports as Array<Record<string, unknown>>)
        .filter((r) => r && typeof r === 'object' && typeof r.id === 'string')
        .map((r) => ({
          id: String(r.id),
          reporterUserId: String(r.reporterUserId ?? ''),
          reporterName: String(r.reporterName ?? 'User'),
          reportedUserId: String(r.reportedUserId ?? ''),
          reportedName: String(r.reportedName ?? 'User'),
          reportedSafeNumber: String(r.reportedSafeNumber ?? ''),
          roomId: String(r.roomId ?? ''),
          reason: String(r.reason ?? 'Spam'),
          note: String(r.note ?? ''),
          createdAt: Number(r.createdAt) || Date.now(),
          status: (r.status === 'resolved' || r.status === 'dismissed' ? r.status : 'open') as SpamReportStatus,
        }))
        .slice(0, 200);
    }

    this.userChatPrefs.clear();
    const rawChatPrefs = data.settingsMap.userChatPrefs;
    if (rawChatPrefs && typeof rawChatPrefs === 'object') {
      for (const [uid, val] of Object.entries(rawChatPrefs as Record<string, unknown>)) {
        if (!val || typeof val !== 'object') continue;
        const obj = val as Record<string, unknown>;
        const starred: SyncedStarredMessage[] = Array.isArray(obj.starredMessages)
          ? (obj.starredMessages as Array<Record<string, unknown>>)
              .filter((m) => m && typeof m === 'object' && typeof m.id === 'string' && typeof m.roomId === 'string')
              .slice(0, 120)
              .map((m) => ({
                id: String(m.id).slice(0, 100),
                roomId: String(m.roomId).slice(0, 80),
                peerName: sanitizeText(m.peerName, 60),
                peerNumber: String(m.peerNumber ?? '').slice(0, 20),
                senderName: sanitizeText(m.senderName, 40),
                preview: sanitizeText(m.preview, 200),
                createdAt: Number(m.createdAt) || Date.now(),
              }))
          : [];
        const nicknames: Record<string, string> = {};
        if (obj.nicknames && typeof obj.nicknames === 'object') {
          for (const [k, v] of Object.entries(obj.nicknames as Record<string, unknown>).slice(0, 200)) {
            if (typeof v === 'string' && v.trim()) {
              nicknames[k.slice(0, 80)] = sanitizeText(v, 40);
            }
          }
        }
        this.userChatPrefs.set(uid, {
          pinnedRooms: Array.isArray(obj.pinnedRooms) ? obj.pinnedRooms.filter((x): x is string => typeof x === 'string').slice(0, 100) : [],
          mutedRooms: Array.isArray(obj.mutedRooms) ? obj.mutedRooms.filter((x): x is string => typeof x === 'string').slice(0, 200) : [],
          archivedRooms: Array.isArray(obj.archivedRooms) ? obj.archivedRooms.filter((x): x is string => typeof x === 'string').slice(0, 200) : [],
          nicknames,
          starredMessages: starred,
          updatedAt: Number(obj.updatedAt) || Date.now(),
        });
      }
    }

    this.roomPolicies.clear();
    const rawPolicies = data.settingsMap.roomPolicies;
    if (rawPolicies && typeof rawPolicies === 'object') {
      for (const [rid, val] of Object.entries(rawPolicies as Record<string, unknown>)) {
        if (!val || typeof val !== 'object') continue;
        const obj = val as Record<string, unknown>;
        const timer = obj.disappearingTimer;
        const validTimer: DisappearingTimer | undefined =
          timer === 'off' || timer === '1h' || timer === '24h' || timer === '7d' || timer === '90d'
            ? timer
            : undefined;
        this.roomPolicies.set(rid, {
          announcementOnly: typeof obj.announcementOnly === 'boolean' ? obj.announcementOnly : undefined,
          disappearingTimer: validTimer,
        });
      }
    }

    this.statusUpdates = [];
    const rawStatuses = data.settingsMap.statusUpdates;
    if (Array.isArray(rawStatuses)) {
      const nowMs = Date.now();
      for (const item of rawStatuses) {
        if (!item || typeof item !== 'object') continue;
        const s = item as Partial<StatusUpdate>;
        if (!s.id || !s.userId || typeof s.expiresAt !== 'number' || s.expiresAt <= nowMs) continue;
        if (s.kind !== 'text' && s.kind !== 'image') continue;
        this.statusUpdates.push({
          id: String(s.id),
          userId: String(s.userId),
          userName: String(s.userName || 'SafeChat user'),
          userAvatarColor: String(s.userAvatarColor || '#0084FF'),
          userAvatarUrl: typeof s.userAvatarUrl === 'string' ? s.userAvatarUrl : '',
          kind: s.kind,
          text: String(s.text || ''),
          imageData: typeof s.imageData === 'string' ? s.imageData : undefined,
          bgColor: typeof s.bgColor === 'string' ? s.bgColor : '#0F172A',
          createdAt: Number(s.createdAt) || nowMs,
          expiresAt: s.expiresAt,
          viewers: Array.isArray(s.viewers) ? s.viewers.slice(0, 200) : [],
        });
      }
    }

    const rawAudit = data.settingsMap.auditLog;
    if (Array.isArray(rawAudit)) {
      this.auditLog = rawAudit
        .filter((item): item is AuditEntry => {
          if (!item || typeof item !== 'object') return false;
          const a = item as Partial<AuditEntry>;
          return (
            typeof a.id === 'string' &&
            typeof a.timestamp === 'number' &&
            typeof a.category === 'string' &&
            typeof a.severity === 'string' &&
            typeof a.actor === 'string' &&
            typeof a.summary === 'string'
          );
        })
        .slice(0, MAX_AUDIT_ENTRIES);
    }

    this.userForensics.clear();
    const rawForensics = data.settingsMap.userForensics;
    if (rawForensics && typeof rawForensics === 'object') {
      for (const [uid, list] of Object.entries(rawForensics as Record<string, unknown>)) {
        if (!Array.isArray(list)) continue;
        const cleaned = list
          .filter((item): item is UserForensicRecord => {
            if (!item || typeof item !== 'object') return false;
            const r = item as Partial<UserForensicRecord>;
            return typeof r.id === 'string' && typeof r.eventType === 'string' && typeof r.timestamp === 'number';
          })
          .slice(0, 40);
        if (cleaned.length > 0) this.userForensics.set(uid, cleaned);
      }
    }

    const rawUpgradeGiftCards = data.settingsMap.upgradeGiftCards;
    if (rawUpgradeGiftCards && typeof rawUpgradeGiftCards === 'object') {
      const metaMap = rawUpgradeGiftCards as Record<
        string,
        { declaredTotalUsd?: unknown; creditedOverpaymentUsd?: unknown; giftCards?: unknown }
      >;
      for (const req of this.upgradeRequests) {
        const meta = metaMap[req.id];
        if (!meta || typeof meta !== 'object') continue;
        if (typeof meta.declaredTotalUsd === 'number' && Number.isFinite(meta.declaredTotalUsd)) {
          req.declaredTotalUsd = meta.declaredTotalUsd;
        }
        if (typeof meta.creditedOverpaymentUsd === 'number' && Number.isFinite(meta.creditedOverpaymentUsd)) {
          req.creditedOverpaymentUsd = meta.creditedOverpaymentUsd;
        }
        if (Array.isArray(meta.giftCards) && meta.giftCards.length > 0) {
          req.giftCards = meta.giftCards as GiftCardEntry[];
        }
      }
    }

    const rawUserCredits = data.settingsMap.userCredits;
    if (rawUserCredits && typeof rawUserCredits === 'object') {
      for (const [uid, val] of Object.entries(rawUserCredits as Record<string, unknown>)) {
        const amt = Number(val);
        if (uid && Number.isFinite(amt) && amt > 0) {
          this.userCredits.set(uid, Math.round(amt * 100) / 100);
        }
      }
    }

    const rawUserCreditLedger = data.settingsMap.userCreditLedger;
    if (rawUserCreditLedger && typeof rawUserCreditLedger === 'object') {
      for (const [uid, arr] of Object.entries(rawUserCreditLedger as Record<string, unknown>)) {
        if (!Array.isArray(arr)) continue;
        const cleaned = arr
          .filter(
            (e): e is CreditLedgerEntry =>
              Boolean(e) &&
              typeof e.id === 'string' &&
              typeof e.amountUsd === 'number' &&
              typeof e.balanceAfterUsd === 'number' &&
              typeof e.reason === 'string' &&
              typeof e.createdAt === 'number'
          )
          .slice(0, 50);
        if (cleaned.length > 0) this.userCreditLedger.set(uid, cleaned);
      }
    }

    const rawLastSeen = data.settingsMap.userLastSeen;
    if (rawLastSeen && typeof rawLastSeen === 'object') {
      for (const [uid, val] of Object.entries(rawLastSeen as Record<string, unknown>)) {
        const ts = Number(val);
        if (uid && Number.isFinite(ts) && ts > 0) {
          this.userLastSeen.set(uid, ts);
        }
      }
    }

    const rawCookieLog = data.settingsMap.cookieAuditLog;
    if (Array.isArray(rawCookieLog)) {
      this.cookieAuditLog = rawCookieLog
        .filter(
          (e): e is CookieAuditRecord =>
            Boolean(e) &&
            typeof e.id === 'string' &&
            typeof e.cookieName === 'string' &&
            typeof e.timestamp === 'number'
        )
        .slice(0, 500);
    }

    this.persistenceReady = true;
    console.log(
      `[SafeChat] Synced from Supabase: ${this.accountsByUserId.size} accounts, ${this.rooms.size} rooms, ${this.auditLog.length} audit entries.`
    );
  }

  // --- User Profiles, Accounts & Dedicated SafeChat Numbers ---
  public generateUniqueSafeNumber(): string {
    for (let attempt = 0; attempt < 50; attempt++) {
      const first = 2 + (crypto.randomBytes(1)[0] % 8); // 2..9 like a real number
      const restBytes = crypto.randomBytes(8);
      let rest = '';
      for (let i = 0; i < 8; i++) rest += String(restBytes[i] % 10);
      const candidate = `${first}${rest}`;
      if (!this.userIdBySafeNumber.has(candidate)) return candidate;
    }
    return String(Date.now()).slice(-9);
  }

  public getUserIdleTimeoutMinutes(userId: string): number {
    const stored = this.userIdleTimeouts.get(userId);
    if (stored !== undefined) return stored;
    const acc = this.accountsByUserId.get(userId);
    if (acc?.idleTimeoutMinutes !== undefined) return acc.idleTimeoutMinutes;
    return DEFAULT_IDLE_TIMEOUT_MINUTES;
  }

  public getUserIdleTimeoutMs(userId: string): number {
    const minutes = this.getUserIdleTimeoutMinutes(userId);
    if (minutes === 0) return NEVER_EXPIRE_SESSION_MS;
    if (minutes > 0) return minutes * 60 * 1000;
    return USER_SESSION_IDLE_MS;
  }

  private persistUserIdleTimeouts(): void {
    const out: Record<string, number> = {};
    for (const [uid, minutes] of this.userIdleTimeouts.entries()) {
      if (this.accountsByUserId.has(uid)) {
        out[uid] = minutes;
      }
    }
    persistence.saveSetting('userIdleTimeouts', out);
  }

  private issueUserSession(userId: string, deviceLabel?: string): string {
    const now = Date.now();
    const token = crypto.randomBytes(32).toString('hex');
    const tokenHash = hashToken(token);
    const expiresAt = now + this.getUserIdleTimeoutMs(userId);
    this.userSessions.set(tokenHash, {
      userId,
      expiresAt,
      createdAt: now,
      lastPersistedAt: now,
      lastActiveAt: now,
      deviceLabel: deviceLabel || 'Web browser',
    });
    persistence.saveSession({ tokenHash, userId, expiresAt, createdAt: now });
    this.markUserLastSeen(userId, now);
    return token;
  }

  public setSessionDeviceLabel(token: string | null | undefined, deviceLabel: string): void {
    if (!token || token.length < 16) return;
    const sess = this.userSessions.get(hashToken(token));
    if (sess) {
      sess.deviceLabel = sanitizeText(deviceLabel, 64) || 'Web browser';
      sess.lastActiveAt = Date.now();
    }
  }

  public listUserSessions(userId: string, currentToken?: string | null): ActiveSessionInfo[] {
    const now = Date.now();
    const currentHash = currentToken ? hashToken(currentToken) : '';
    const out: ActiveSessionInfo[] = [];
    for (const [th, sess] of this.userSessions.entries()) {
      if (sess.userId !== userId) continue;
      if (now > sess.expiresAt) {
        this.userSessions.delete(th);
        persistence.deleteSession(th);
        continue;
      }
      out.push({
        sessionId: th.slice(0, 16),
        deviceLabel: sess.deviceLabel || 'Web browser',
        createdAt: sess.createdAt,
        lastActiveAt: sess.lastActiveAt ?? sess.createdAt,
        current: Boolean(currentHash && th === currentHash),
      });
    }
    out.sort((a, b) => Number(b.current) - Number(a.current) || b.lastActiveAt - a.lastActiveAt);
    return out;
  }

  public revokeUserSessionById(userId: string, sessionId: string): { ok: true; tokenHash: string } | { ok: false; error: string } {
    for (const [th, sess] of this.userSessions.entries()) {
      if (sess.userId === userId && th.startsWith(sessionId) && sessionId.length >= 12) {
        this.userSessions.delete(th);
        persistence.deleteSession(th);
        return { ok: true, tokenHash: th };
      }
    }
    return { ok: false, error: 'Session not found.' };
  }

  public revokeOtherUserSessions(userId: string, keepToken: string): number {
    const keepHash = hashToken(keepToken);
    let count = 0;
    for (const [th, sess] of this.userSessions.entries()) {
      if (sess.userId === userId && th !== keepHash) {
        this.userSessions.delete(th);
        count += 1;
      }
    }
    persistence.deleteUserSessions(userId);
    const kept = this.userSessions.get(keepHash);
    if (kept) {
      persistence.saveSession({ tokenHash: keepHash, userId, expiresAt: kept.expiresAt, createdAt: kept.createdAt });
    }
    return count;
  }

  public enrichOwnerProfile(account: StoredAccountRecord): UserProfile {
    const sec = this.userSecurityMeta.get(account.userId);
    return toOwnerProfile(account, {
      hasRecoveryKey: Boolean(sec?.recoveryKeyHash && sec?.recoveryKeySalt),
      blockedUserIds: sec?.blockedUsers.map((b) => b.userId) ?? [],
      creditBalanceUsd: this.getUserCreditBalance(account.userId),
    });
  }

  public getUserCreditBalance(userId: string): number {
    const raw = this.userCredits.get(userId) ?? 0;
    return Number.isFinite(raw) && raw > 0 ? Math.round(raw * 100) / 100 : 0;
  }

  private persistUserCredits(): void {
    const out: Record<string, number> = {};
    for (const [uid, amt] of this.userCredits.entries()) {
      if (amt > 0) out[uid] = Math.round(amt * 100) / 100;
    }
    persistence.saveSetting('userCredits', out);
  }

  private persistUserCreditLedger(): void {
    const out: Record<string, CreditLedgerEntry[]> = {};
    for (const [uid, list] of this.userCreditLedger.entries()) {
      if (list.length > 0) out[uid] = list.slice(0, 50);
    }
    persistence.saveSetting('userCreditLedger', out);
  }

  private appendCreditLedger(
    userId: string,
    amountUsd: number,
    balanceAfterUsd: number,
    reason: string,
    actor: string
  ): CreditLedgerEntry {
    const entry: CreditLedgerEntry = {
      id: this.makeSimpleId('cred'),
      amountUsd: Math.round(amountUsd * 100) / 100,
      balanceAfterUsd: Math.round(balanceAfterUsd * 100) / 100,
      reason: reason.trim().slice(0, 180) || 'Account credit adjustment',
      actor: actor.trim().slice(0, 60) || 'System',
      createdAt: Date.now(),
    };
    const curr = this.userCreditLedger.get(userId) ?? [];
    this.userCreditLedger.set(userId, [entry, ...curr].slice(0, 50));
    this.persistUserCreditLedger();
    return entry;
  }

  public getUserCreditLedger(userId: string): CreditLedgerEntry[] {
    return (this.userCreditLedger.get(userId) ?? []).map((e) => ({ ...e }));
  }

  public markUserLastSeen(userId: string, at = Date.now()): void {
    if (!userId || !this.accountsByUserId.has(userId)) return;
    const prev = this.userLastSeen.get(userId) ?? 0;
    const safeAt = Number.isFinite(at) && at > 0 ? at : Date.now();
    if (safeAt <= prev) return;
    this.userLastSeen.set(userId, safeAt);
    if (this.lastSeenPersistTimer) return;
    this.lastSeenPersistTimer = setTimeout(() => {
      this.lastSeenPersistTimer = null;
      const out: Record<string, number> = {};
      for (const [uid, ts] of this.userLastSeen.entries()) {
        if (this.accountsByUserId.has(uid) && ts > 0) out[uid] = ts;
      }
      persistence.saveSetting('userLastSeen', out);
    }, 1500);
  }

  public getUserLastSeen(userId: string): number {
    let latest = this.userLastSeen.get(userId) ?? 0;
    for (const sess of this.userSessions.values()) {
      if (sess.userId === userId) {
        latest = Math.max(latest, sess.lastActiveAt ?? sess.createdAt ?? 0);
      }
    }
    const forensics = this.userForensics.get(userId);
    if (forensics && forensics.length > 0) {
      latest = Math.max(latest, forensics[0].timestamp ?? 0);
    }
    const acc = this.accountsByUserId.get(userId);
    if (acc) {
      latest = Math.max(latest, acc.updatedAt ?? 0, acc.createdAt ?? 0);
    }
    return latest;
  }

  private schedulePersistCookieAudit(): void {
    if (this.cookieAuditPersistTimer) return;
    this.cookieAuditPersistTimer = setTimeout(() => {
      this.cookieAuditPersistTimer = null;
      persistence.saveSetting('cookieAuditLog', this.cookieAuditLog.slice(0, 500));
    }, 1500);
  }

  public recordCookieAudit(
    entry: Omit<CookieAuditRecord, 'id' | 'timestamp'> & { timestamp?: number; skipDedupe?: boolean }
  ): CookieAuditRecord | null {
    const now = entry.timestamp && Number.isFinite(entry.timestamp) ? entry.timestamp : Date.now();
    // Deduplicate identical noisy repeated reads within 30s (never drop set/cleared/rejected_origin)
    if (!entry.skipDedupe && entry.action === 'received') {
      const dedupeKey = `${entry.cookieName}|${entry.valueFingerprint ?? entry.valuePreview}|${entry.ip}|${entry.path}|${entry.userId ?? ''}`;
      const lastTs = this.cookieAuditDedupe.get(dedupeKey) ?? 0;
      if (now - lastTs < 30_000) return null;
      this.cookieAuditDedupe.set(dedupeKey, now);
      if (this.cookieAuditDedupe.size > 1000) {
        for (const [k, ts] of this.cookieAuditDedupe.entries()) {
          if (now - ts > 60_000) this.cookieAuditDedupe.delete(k);
        }
      }
    }
    const record: CookieAuditRecord = {
      id: this.makeSimpleId('ck'),
      timestamp: now,
      action: entry.action,
      cookieName: entry.cookieName.slice(0, 80),
      category: entry.category,
      redacted: entry.redacted,
      valuePreview: entry.redacted ? '[REDACTED]' : entry.valuePreview.slice(0, 32),
      valueLength: Math.max(0, Math.round(entry.valueLength)),
      valueFingerprint: entry.valueFingerprint ? entry.valueFingerprint.slice(0, 16) : undefined,
      httpOnly: entry.httpOnly,
      secure: entry.secure,
      sameSite: entry.sameSite,
      partitioned: entry.partitioned,
      maxAgeSeconds: entry.maxAgeSeconds,
      userId: entry.userId,
      username: entry.username,
      ip: (entry.ip || 'unknown').slice(0, 64),
      method: (entry.method || 'GET').slice(0, 12),
      path: (entry.path || '/').slice(0, 140),
      userAgent: entry.userAgent ? entry.userAgent.slice(0, 180) : undefined,
      note: entry.note ? entry.note.slice(0, 160) : undefined,
    };
    this.cookieAuditLog.unshift(record);
    if (this.cookieAuditLog.length > 500) {
      this.cookieAuditLog.length = 500;
    }
    this.schedulePersistCookieAudit();
    return record;
  }

  public getCookieAuditReport(): { summary: CookieAuditSummary; entries: CookieAuditRecord[] } {
    const byNameMap = new Map<string, CookieAuditNameStat>();
    let redactedAuthEvents = 0;
    let consentEvents = 0;
    let rejectedOriginEvents = 0;
    for (const rec of this.cookieAuditLog) {
      if (rec.redacted) redactedAuthEvents += 1;
      if (rec.category === 'consent') consentEvents += 1;
      if (rec.action === 'rejected_origin') rejectedOriginEvents += 1;

      const flags: string[] = [];
      if (rec.httpOnly) flags.push('HttpOnly');
      if (rec.secure) flags.push('Secure');
      if (rec.sameSite) flags.push(`SameSite=${rec.sameSite}`);
      if (rec.partitioned) flags.push('Partitioned');

      const existing = byNameMap.get(rec.cookieName);
      if (!existing) {
        byNameMap.set(rec.cookieName, {
          cookieName: rec.cookieName,
          category: rec.category,
          count: 1,
          redactedCount: rec.redacted ? 1 : 0,
          lastSeenAt: rec.timestamp,
          lastAction: rec.action,
          flags,
        });
      } else {
        existing.count += 1;
        if (rec.redacted) existing.redactedCount += 1;
        if (rec.timestamp >= existing.lastSeenAt) {
          existing.lastSeenAt = rec.timestamp;
          existing.lastAction = rec.action;
        }
        if (flags.length > 0 && existing.flags.length === 0) {
          existing.flags = flags;
        }
      }
    }
    const byName = Array.from(byNameMap.values()).sort((a, b) => b.count - a.count || b.lastSeenAt - a.lastSeenAt);
    return {
      summary: {
        totalEvents: this.cookieAuditLog.length,
        uniqueCookieNames: byName.length,
        redactedAuthEvents,
        consentEvents,
        rejectedOriginEvents,
        byName,
      },
      entries: this.cookieAuditLog.map((e) => ({ ...e })),
    };
  }

  public clearCookieAuditLog(): number {
    const count = this.cookieAuditLog.length;
    this.cookieAuditLog = [];
    this.cookieAuditDedupe.clear();
    persistence.saveSetting('cookieAuditLog', []);
    this.addAudit('auth', 'info', 'Admin', `Cleared cookie audit log (${count} entries).`);
    return count;
  }

  public adjustUserCredit(
    userId: string,
    deltaUsd: number,
    reason: string,
    actor = 'Admin'
  ): { ok: true; balanceUsd: number; entry: CreditLedgerEntry } | { ok: false; error: string } {
    if (!this.accountsByUserId.has(userId)) {
      return { ok: false, error: 'Account not found.' };
    }
    const cleanDelta = Math.round(Number(deltaUsd) * 100) / 100;
    if (!Number.isFinite(cleanDelta) || cleanDelta === 0 || Math.abs(cleanDelta) > 10_000) {
      return { ok: false, error: 'Enter a non-zero credit adjustment between -$10,000 and $10,000.' };
    }
    const cleanReason = (reason || '').trim().slice(0, 180);
    if (!cleanReason) {
      return { ok: false, error: 'A reason is required for manual credit adjustments.' };
    }
    const curr = this.getUserCreditBalance(userId);
    const nextBalance = Math.max(0, Math.round((curr + cleanDelta) * 100) / 100);
    const actualDelta = Math.round((nextBalance - curr) * 100) / 100;
    if (actualDelta === 0) {
      return { ok: false, error: 'Credit balance is already $0.00.' };
    }
    this.userCredits.set(userId, nextBalance);
    this.persistUserCredits();
    const entry = this.appendCreditLedger(userId, actualDelta, nextBalance, cleanReason, actor);
    const uname = this.accountsByUserId.get(userId)?.username || userId;
    this.addAudit(
      'subscription',
      'info',
      actor,
      `${actualDelta >= 0 ? 'Added' : 'Deducted'} $${Math.abs(actualDelta).toFixed(2)} credit for ${uname} (new balance: $${nextBalance.toFixed(2)}). Reason: ${cleanReason}`
    );
    return { ok: true, balanceUsd: nextBalance, entry };
  }

  public applyOverpaymentCreditOnApproval(req: UpgradeRequest): number {
    if (typeof req.creditedOverpaymentUsd === 'number' && req.creditedOverpaymentUsd > 0) {
      return 0; // guard against double-crediting
    }
    const overpayment = computeOverpaymentCredit(req.declaredTotalUsd, req.quotedTotalUsd);
    if (overpayment <= 0) return 0;
    const nextBalance = Math.round((this.getUserCreditBalance(req.userId) + overpayment) * 100) / 100;
    this.userCredits.set(req.userId, nextBalance);
    req.creditedOverpaymentUsd = overpayment;
    this.persistUserCredits();
    this.persistUpgradeGiftCardsMeta();
    this.appendCreditLedger(
      req.userId,
      overpayment,
      nextBalance,
      `Gift card overpayment on ${this.plans[req.requestedPlan]?.name || req.requestedPlan} (${req.durationMonths}m)`,
      'Admin approval'
    );
    return overpayment;
  }

  public redeemCreditForUpgrade(params: {
    userId: string;
    requestedPlan: PlanId;
    durationMonths: BillingDurationMonths;
    roomId?: string;
  }):
    | { ok: true; balanceUsd: number; quotedTotalUsd: number; entry: CreditLedgerEntry; planId: PlanId }
    | { ok: false; error: string } {
    const account = this.accountsByUserId.get(params.userId);
    if (!account) return { ok: false, error: 'Account not found.' };
    if (params.requestedPlan !== 'pro' && params.requestedPlan !== 'business') {
      return { ok: false, error: 'Choose Standard or Plus plan.' };
    }
    const plan = this.plans[params.requestedPlan];
    const durationMonths: BillingDurationMonths =
      params.durationMonths === 6 || params.durationMonths === 12 ? params.durationMonths : 3;
    const quote = getPlanTermQuote(plan, durationMonths);
    const balance = this.getUserCreditBalance(params.userId);
    const check = computeCreditRedemption(balance, quote.total);
    if (!check.canRedeemFull) {
      return {
        ok: false,
        error: `Insufficient credit ($${balance.toFixed(2)} available, $${quote.total.toFixed(2)} needed).`,
      };
    }
    const nextBalance = Math.round((balance - check.creditToUseUsd) * 100) / 100;
    this.userCredits.set(params.userId, nextBalance);
    this.persistUserCredits();
    const entry = this.appendCreditLedger(
      params.userId,
      -check.creditToUseUsd,
      nextBalance,
      `Redeemed for ${plan.name} (${durationMonths}m)`,
      account.username
    );
    this.setUserPlan(params.userId, params.requestedPlan);
    if (params.roomId) {
      const room = this.rooms.get(params.roomId);
      if (room) room.planId = params.requestedPlan;
    }
    this.addAudit(
      'subscription',
      'info',
      account.username,
      `Redeemed $${check.creditToUseUsd.toFixed(2)} account credit for instant ${plan.name} (${durationMonths}m) upgrade (remaining credit: $${nextBalance.toFixed(2)}).`,
      params.roomId || undefined
    );
    return {
      ok: true,
      balanceUsd: nextBalance,
      quotedTotalUsd: quote.total,
      entry,
      planId: params.requestedPlan,
    };
  }

  public findDuplicateForensicLinks(
    userId: string,
    ip: string,
    fingerprint?: string
  ): { sharedIpUsernames: string[]; sharedFpUsernames: string[] } {
    const cleanIp = (ip || '').trim();
    const cleanFp = (fingerprint || '').trim();
    const ipSet = new Set<string>();
    const fpSet = new Set<string>();
    const isRoutableIp = Boolean(cleanIp && cleanIp !== 'unknown' && cleanIp !== '127.0.0.1' && cleanIp !== '::1');
    for (const [otherUid, list] of this.userForensics.entries()) {
      if (otherUid === userId) continue;
      for (const rec of list) {
        if (isRoutableIp && (rec.ip || '').trim() === cleanIp) {
          ipSet.add(otherUid);
        }
        if (cleanFp && (rec.fingerprint || '').trim() === cleanFp) {
          fpSet.add(otherUid);
        }
      }
    }
    const toName = (uid: string) => this.accountsByUserId.get(uid)?.username || uid;
    return {
      sharedIpUsernames: Array.from(ipSet).map(toName),
      sharedFpUsernames: Array.from(fpSet).map(toName),
    };
  }

  private persistUserSecurityMeta(): void {
    const out: Record<string, unknown> = {};
    for (const [uid, meta] of this.userSecurityMeta.entries()) {
      if (this.accountsByUserId.has(uid)) {
        out[uid] = meta;
      }
    }
    persistence.saveSetting('userSecurityMeta', out);
  }

  private persistSpamReports(): void {
    persistence.saveSetting('spamReports', this.spamReports.slice(0, 200));
  }

  private persistSupportThreads(): void {
    const out: Record<string, SupportThread> = {};
    for (const [uid, thread] of this.supportThreads.entries()) {
      out[uid] = { ...thread, messages: thread.messages.slice(-120) };
    }
    persistence.saveSetting('supportThreads', out);
  }

  public getOrCreateSupportThread(userId: string): SupportThread | null {
    const acc = this.accountsByUserId.get(userId);
    if (!acc) return null;
    let thread = this.supportThreads.get(userId);
    if (!thread) {
      thread = {
        userId,
        username: acc.username,
        safeNumber: acc.safeNumber,
        country: acc.country || '',
        avatarColor: acc.avatarColor || '#0084FF',
        avatarUrl: acc.avatarUrl || '',
        status: 'open',
        unreadForAdmin: 0,
        unreadForUser: 0,
        updatedAt: Date.now(),
        messages: [
          {
            id: this.makeSimpleId('sup'),
            sender: 'assistant',
            senderName: 'SafeChat Support',
            text: `Hi ${acc.username}, welcome to SafeChat Support. Pick a quick topic below or send us a message and our team will reply right here.`,
            createdAt: Date.now(),
          },
        ],
      };
      this.supportThreads.set(userId, thread);
      this.persistSupportThreads();
    } else {
      thread.username = acc.username;
      thread.safeNumber = acc.safeNumber;
      thread.country = acc.country || thread.country;
      thread.avatarColor = acc.avatarColor || thread.avatarColor;
      thread.avatarUrl = acc.avatarUrl || '';
    }
    return thread;
  }

  public addSupportMessage(params: {
    userId: string;
    sender: SupportSenderRole;
    senderName: string;
    text: string;
    imageData?: unknown;
  }): { thread: SupportThread; message: SupportMessage } | null {
    const thread = this.getOrCreateSupportThread(params.userId);
    if (!thread) return null;
    let validImage: string | undefined;
    if (typeof params.imageData === 'string') {
      const trimmed = params.imageData.trim();
      if (
        trimmed &&
        trimmed.length <= 950_000 &&
        /^data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+/=]+$/.test(trimmed)
      ) {
        validImage = trimmed;
      }
    }
    const cleanText = sanitizeText(params.text, 1000);
    if (!cleanText && !validImage) return null;
    const message: SupportMessage = {
      id: this.makeSimpleId('sup'),
      sender: params.sender,
      senderName: sanitizeText(params.senderName, 48) || (params.sender === 'admin' ? 'Support Team' : 'SafeChat Support'),
      text: cleanText || 'Screenshot attached',
      ...(validImage ? { imageData: validImage } : {}),
      createdAt: Date.now(),
    };
    thread.messages.push(message);
    if (thread.messages.length > 120) {
      thread.messages = thread.messages.slice(-120);
    }
    thread.updatedAt = message.createdAt;
    if (params.sender === 'user') {
      thread.status = 'open';
      thread.unreadForAdmin = (thread.unreadForAdmin || 0) + 1;
    } else if (params.sender === 'admin') {
      thread.unreadForUser = (thread.unreadForUser || 0) + 1;
      thread.unreadForAdmin = 0;
    }
    this.persistSupportThreads();
    return { thread, message };
  }

  public markSupportThreadReadForUser(userId: string): boolean {
    const thread = this.supportThreads.get(userId);
    if (!thread || !thread.unreadForUser) return false;
    thread.unreadForUser = 0;
    this.persistSupportThreads();
    return true;
  }

  public getUserUnreadSupportCount(userId: string): number {
    const thread = this.supportThreads.get(userId);
    return thread ? Number(thread.unreadForUser) || 0 : 0;
  }

  public listSupportThreadSummaries(): SupportThreadSummary[] {
    const list: SupportThreadSummary[] = [];
    for (const t of this.supportThreads.values()) {
      const last = t.messages[t.messages.length - 1];
      list.push({
        userId: t.userId,
        username: t.username,
        safeNumber: t.safeNumber,
        country: t.country,
        avatarColor: t.avatarColor,
        avatarUrl: t.avatarUrl,
        status: t.status,
        unreadForAdmin: t.unreadForAdmin || 0,
        updatedAt: t.updatedAt,
        lastMessagePreview: last
          ? last.imageData && last.text === 'Screenshot attached'
            ? 'Screenshot attached'
            : last.text.slice(0, 90)
          : '',
        messageCount: t.messages.length,
      });
    }
    list.sort((a, b) => Number(b.status === 'open') - Number(a.status === 'open') || b.updatedAt - a.updatedAt);
    return list;
  }

  public getUnreadSupportCount(): number {
    let total = 0;
    for (const t of this.supportThreads.values()) {
      if (t.unreadForAdmin > 0) total += 1;
    }
    return total;
  }

  public getUserUpgradeHistory(userId: string): UserUpgradeHistoryItem[] {
    if (!userId) return [];
    const TWELVE_HOURS_MS = 12 * 60 * 60 * 1000;
    const THIRTY_DAYS_MS = 30 * 24 * 60 * 60 * 1000;
    return this.upgradeRequests
      .filter((r) => r.userId === userId)
      .sort((a, b) => b.createdAt - a.createdAt)
      .slice(0, 20)
      .map((r) => ({
        id: r.id,
        requestedPlan: r.requestedPlan,
        durationMonths: r.durationMonths,
        quotedTotalUsd: r.quotedTotalUsd,
        declaredTotalUsd: r.declaredTotalUsd,
        giftCardCount: r.giftCards?.length ?? (r.paymentMethodType === 'gift_card' ? 1 : undefined),
        giftCards:
          r.giftCards && r.giftCards.length > 0
            ? r.giftCards.map((c) => ({
                id: c.id,
                brand: c.brand,
                valueUsd: c.valueUsd,
                status: c.status ?? (r.status === 'approved' ? 'approved' : r.status === 'declined' ? 'rejected' : 'pending'),
                reviewerNote: c.reviewerNote || undefined,
              }))
            : undefined,
        paymentMethodLabel: r.paymentMethodLabel,
        paymentMethodType: r.paymentMethodType,
        giftCardBrand: r.giftCardBrand,
        status: r.status,
        createdAt: r.createdAt,
        resolvedAt: r.resolvedAt,
        receiptExpiresAt:
          r.paymentMethodType === 'gift_card' && r.status === 'pending'
            ? r.createdAt + TWELVE_HOURS_MS
            : undefined,
        planExpiresAt:
          r.status === 'approved' && r.resolvedAt
            ? r.resolvedAt + r.durationMonths * THIRTY_DAYS_MS
            : undefined,
      }));
  }

  public generateRecoveryKey(userId: string): { ok: true; recoveryKey: string; profile: UserProfile } | { ok: false; error: string } {
    const account = this.accountsByUserId.get(userId);
    if (!account) return { ok: false, error: 'Account not found.' };
    const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
    const bytes = crypto.randomBytes(16);
    let raw = '';
    for (let i = 0; i < 16; i++) {
      raw += alphabet[bytes[i] % alphabet.length];
    }
    const recoveryKey = `SC-${raw.slice(0, 4)}-${raw.slice(4, 8)}-${raw.slice(8, 12)}-${raw.slice(12, 16)}`;
    const normalized = raw.toUpperCase();
    const { salt, hash } = hashPassword(normalized);
    const existing = this.userSecurityMeta.get(userId) ?? { blockedUsers: [] };
    existing.recoveryKeySalt = salt;
    existing.recoveryKeyHash = hash;
    this.userSecurityMeta.set(userId, existing);
    this.persistUserSecurityMeta();
    this.addAudit('account', 'info', account.username, `Generated a new recovery key for ${account.safeNumber}.`);
    return { ok: true, recoveryKey, profile: this.enrichOwnerProfile(account) };
  }

  public resetPasswordWithRecoveryKey(
    rawSafeNumber: unknown,
    rawRecoveryKey: unknown,
    newPassword: unknown
  ): { ok: true } | { ok: false; error: string } {
    const cleanNum = normalizeSafeNumber(rawSafeNumber);
    if (cleanNum.length !== 9) {
      return { ok: false, error: 'Enter your 9 digit SafeChat number.' };
    }
    const pw = typeof newPassword === 'string' ? newPassword : '';
    if (pw.length < 8 || pw.length > 128) {
      return { ok: false, error: 'New password must be between 8 and 128 characters.' };
    }
    const cleanKey = String(rawRecoveryKey ?? '').toUpperCase().replace(/[^A-Z0-9]/g, '').replace(/^SC/, '');
    if (cleanKey.length < 16) {
      return { ok: false, error: 'Enter your full recovery key (SC-XXXX-XXXX-XXXX-XXXX).' };
    }
    const userId = this.userIdBySafeNumber.get(cleanNum);
    const account = userId ? this.accountsByUserId.get(userId) : undefined;
    const sec = userId ? this.userSecurityMeta.get(userId) : undefined;
    if (!userId || !account || !sec?.recoveryKeyHash || !sec?.recoveryKeySalt) {
      return { ok: false, error: 'Invalid SafeChat number or recovery key.' };
    }
    const derived = hashPassword(cleanKey, sec.recoveryKeySalt);
    if (!safeEqualHexOrText(derived.hash, sec.recoveryKeyHash)) {
      return { ok: false, error: 'Invalid SafeChat number or recovery key.' };
    }
    const updated = hashPassword(pw);
    account.passwordSalt = updated.salt;
    account.passwordHash = updated.hash;
    account.updatedAt = Date.now();
    // Single-use: consume recovery key immediately after reset
    sec.recoveryKeyHash = undefined;
    sec.recoveryKeySalt = undefined;
    this.userSecurityMeta.set(userId, sec);
    this.persistUserSecurityMeta();
    persistence.saveAccount(account);
    this.revokeAllUserSessions(userId);
    this.loginFailures.delete(cleanNum);
    this.addAudit('account', 'warning', account.username, `Reset password using one time recovery key.`);
    return { ok: true };
  }

  public getBlockedUsers(userId: string): BlockedContactEntry[] {
    return this.userSecurityMeta.get(userId)?.blockedUsers ?? [];
  }

  public isBlockedBy(ownerUserId: string, targetUserId: string): boolean {
    const list = this.userSecurityMeta.get(ownerUserId)?.blockedUsers;
    if (!list || list.length === 0) return false;
    return list.some((b) => b.userId === targetUserId);
  }

  public isBlockedEitherWay(userA: string, userB: string): boolean {
    return this.isBlockedBy(userA, userB) || this.isBlockedBy(userB, userA);
  }

  public blockUser(
    ownerUserId: string,
    targetUserIdOrNumber: string
  ): { ok: true; blockedUsers: BlockedContactEntry[]; profile: UserProfile } | { ok: false; error: string } {
    const owner = this.accountsByUserId.get(ownerUserId);
    if (!owner) return { ok: false, error: 'Account not found.' };
    let targetId = targetUserIdOrNumber.trim();
    if (!this.accountsByUserId.has(targetId)) {
      const cleanNum = normalizeSafeNumber(targetId);
      const foundId = cleanNum.length === 9 ? this.userIdBySafeNumber.get(cleanNum) : undefined;
      if (foundId) targetId = foundId;
    }
    const target = this.accountsByUserId.get(targetId);
    if (!target) return { ok: false, error: 'Contact not found.' };
    if (target.userId === ownerUserId) return { ok: false, error: 'You cannot block yourself.' };
    const existing = this.userSecurityMeta.get(ownerUserId) ?? { blockedUsers: [] };
    if (!existing.blockedUsers.some((b) => b.userId === target.userId)) {
      existing.blockedUsers.unshift({
        userId: target.userId,
        name: target.username,
        safeNumber: target.safeNumber,
        blockedAt: Date.now(),
      });
      this.userSecurityMeta.set(ownerUserId, existing);
      this.persistUserSecurityMeta();
    }
    return {
      ok: true,
      blockedUsers: existing.blockedUsers,
      profile: this.enrichOwnerProfile(owner),
    };
  }

  public unblockUser(
    ownerUserId: string,
    targetUserId: string
  ): { ok: true; blockedUsers: BlockedContactEntry[]; profile: UserProfile } | { ok: false; error: string } {
    const owner = this.accountsByUserId.get(ownerUserId);
    if (!owner) return { ok: false, error: 'Account not found.' };
    const existing = this.userSecurityMeta.get(ownerUserId) ?? { blockedUsers: [] };
    existing.blockedUsers = existing.blockedUsers.filter((b) => b.userId !== targetUserId);
    this.userSecurityMeta.set(ownerUserId, existing);
    this.persistUserSecurityMeta();
    return {
      ok: true,
      blockedUsers: existing.blockedUsers,
      profile: this.enrichOwnerProfile(owner),
    };
  }

  public createSpamReport(params: {
    reporterUserId: string;
    reportedUserIdOrNumber: string;
    roomId: string;
    reason: string;
    note?: string;
  }): { ok: true; report: SpamReportEntry } | { ok: false; error: string } {
    const reporter = this.accountsByUserId.get(params.reporterUserId);
    if (!reporter) return { ok: false, error: 'Account not found.' };
    let targetId = params.reportedUserIdOrNumber.trim();
    if (!this.accountsByUserId.has(targetId)) {
      const cleanNum = normalizeSafeNumber(targetId);
      const foundId = cleanNum.length === 9 ? this.userIdBySafeNumber.get(cleanNum) : undefined;
      if (foundId) targetId = foundId;
    }
    const target = this.accountsByUserId.get(targetId);
    const report: SpamReportEntry = {
      id: `rpt_${Date.now().toString(36)}_${crypto.randomBytes(3).toString('hex')}`,
      reporterUserId: reporter.userId,
      reporterName: reporter.username,
      reportedUserId: target?.userId ?? targetId,
      reportedName: target?.username ?? 'Unknown user',
      reportedSafeNumber: target?.safeNumber ?? '',
      roomId: sanitizeText(params.roomId, 120),
      reason: sanitizeText(params.reason, 80) || 'Spam or unwanted messages',
      note: sanitizeText(params.note ?? '', 300),
      createdAt: Date.now(),
      status: 'open',
    };
    this.spamReports.unshift(report);
    if (this.spamReports.length > 200) this.spamReports.length = 200;
    this.persistSpamReports();
    this.addAudit(
      'moderation',
      'warning',
      reporter.username,
      `Reported ${report.reportedName} (${report.reportedSafeNumber || 'n/a'}): ${report.reason}.`,
      report.roomId
    );
    return { ok: true, report };
  }

  public updateSpamReportStatus(
    reportId: string,
    status: SpamReportStatus
  ): { ok: true; report: SpamReportEntry } | { ok: false; error: string } {
    const report = this.spamReports.find((r) => r.id === reportId);
    if (!report) return { ok: false, error: 'Report not found.' };
    report.status = status;
    this.persistSpamReports();
    this.addAudit('moderation', 'info', 'Admin', `Marked report ${report.id} as ${status}.`, report.roomId);
    return { ok: true, report };
  }

  public clearResolvedSpamReports(): number {
    const before = this.spamReports.length;
    this.spamReports = this.spamReports.filter((r) => r.status === 'open');
    const removed = before - this.spamReports.length;
    if (removed > 0) {
      this.persistSpamReports();
      this.addAudit('moderation', 'info', 'Admin', `Cleared ${removed} resolved safety report(s).`);
    }
    return removed;
  }

  private persistUserChatPrefs(): void {
    const obj: Record<string, SyncedChatPrefs> = {};
    for (const [uid, prefs] of this.userChatPrefs.entries()) {
      obj[uid] = prefs;
    }
    persistence.saveSetting('userChatPrefs', obj);
  }

  public getUserChatPrefs(userId: string): SyncedChatPrefs {
    return (
      this.userChatPrefs.get(userId) ?? {
        pinnedRooms: [],
        mutedRooms: [],
        archivedRooms: [],
        nicknames: {},
        starredMessages: [],
        updatedAt: 0,
      }
    );
  }

  public saveUserChatPrefs(userId: string, raw: Record<string, unknown>): SyncedChatPrefs {
    const nicknames: Record<string, string> = {};
    if (raw.nicknames && typeof raw.nicknames === 'object') {
      for (const [k, v] of Object.entries(raw.nicknames as Record<string, unknown>).slice(0, 200)) {
        if (typeof v === 'string' && v.trim()) {
          nicknames[k.slice(0, 80)] = sanitizeText(v, 40);
        }
      }
    }
    const starredMessages: SyncedStarredMessage[] = Array.isArray(raw.starredMessages)
      ? (raw.starredMessages as Array<Record<string, unknown>>)
          .filter((m) => m && typeof m === 'object' && typeof m.id === 'string' && typeof m.roomId === 'string')
          .slice(0, 120)
          .map((m) => ({
            id: String(m.id).slice(0, 100),
            roomId: String(m.roomId).slice(0, 80),
            peerName: sanitizeText(m.peerName, 60),
            peerNumber: String(m.peerNumber ?? '').slice(0, 20),
            senderName: sanitizeText(m.senderName, 40),
            preview: sanitizeText(m.preview, 200),
            createdAt: Number(m.createdAt) || Date.now(),
          }))
      : [];
    const saved: SyncedChatPrefs = {
      pinnedRooms: Array.isArray(raw.pinnedRooms)
        ? raw.pinnedRooms.filter((x): x is string => typeof x === 'string').slice(0, 100)
        : [],
      mutedRooms: Array.isArray(raw.mutedRooms)
        ? raw.mutedRooms.filter((x): x is string => typeof x === 'string').slice(0, 200)
        : [],
      archivedRooms: Array.isArray(raw.archivedRooms)
        ? raw.archivedRooms.filter((x): x is string => typeof x === 'string').slice(0, 200)
        : [],
      nicknames,
      starredMessages,
      updatedAt: Date.now(),
    };
    this.userChatPrefs.set(userId, saved);
    this.persistUserChatPrefs();
    return saved;
  }

  public searchMessagesForUser(userId: string, rawQuery: string, limit = 30): GlobalSearchResult[] {
    const q = rawQuery.trim().toLowerCase();
    if (q.length < 2) return [];
    const convs = this.conversationsByUserId.get(userId);
    if (!convs || convs.size === 0) return [];
    const now = Date.now();
    const results: GlobalSearchResult[] = [];
    for (const conv of convs.values()) {
      const room = this.rooms.get(conv.roomId);
      if (!room) continue;
      for (let i = room.messages.length - 1; i >= 0; i--) {
        const m = room.messages[i];
        if (m.deleted || (m.expiresAt && m.expiresAt <= now)) continue;
        if (m.kind === 'system' || m.kind === 'call') continue;
        if (m.viewOnce && m.senderId !== userId && !m.text) continue;
        const haystack = `${m.text || ''} ${m.fileName || ''} ${m.senderName || ''}`.toLowerCase();
        if (!haystack.includes(q)) continue;
        results.push({
          roomId: conv.roomId,
          roomTitle: room.kind === 'group' ? room.title || conv.peerName || 'Group' : conv.peerName || 'Chat',
          roomKind: room.kind,
          peerName: conv.peerName,
          peerNumber: conv.peerNumber,
          peerAvatarColor: conv.peerColor,
          peerAvatarUrl: conv.peerAvatarUrl,
          messageId: m.id,
          senderName: m.senderName,
          text: m.text || (m.fileName ? m.fileName : m.kind),
          kind: m.kind,
          createdAt: m.createdAt,
        });
        if (results.length >= limit) break;
      }
      if (results.length >= limit) break;
    }
    results.sort((a, b) => b.createdAt - a.createdAt);
    return results.slice(0, limit);
  }

  private pruneExpiredStatuses(): boolean {
    const now = Date.now();
    const before = this.statusUpdates.length;
    this.statusUpdates = this.statusUpdates.filter((s) => s.expiresAt > now);
    return this.statusUpdates.length !== before;
  }

  private persistStatusUpdates(): void {
    this.pruneExpiredStatuses();
    persistence.saveSetting('statusUpdates', this.statusUpdates.slice(0, 120));
  }

  public createStatusUpdate(
    userId: string,
    payload: { kind: 'text' | 'image'; text: string; imageData?: string; bgColor?: string }
  ): { ok: true; status: StatusUpdate } | { ok: false; error: string } {
    const account = this.accountsByUserId.get(userId);
    if (!account) return { ok: false, error: 'Account not found.' };
    const cleanText = String(payload.text || '').trim().slice(0, 200);
    if (payload.kind === 'text' && !cleanText) {
      return { ok: false, error: 'Enter a status message first.' };
    }
    let cleanImage: string | undefined;
    if (payload.kind === 'image') {
      if (
        typeof payload.imageData !== 'string' ||
        !payload.imageData.startsWith('data:image/') ||
        payload.imageData.length > 900_000
      ) {
        return { ok: false, error: 'Choose a smaller image under 650 KB.' };
      }
      cleanImage = payload.imageData;
    }
    const allowedColors = ['#0F172A', '#0084FF', '#059669', '#7C3AED', '#DB2777', '#D97706', '#DC2626'];
    const bgColor =
      typeof payload.bgColor === 'string' && allowedColors.includes(payload.bgColor)
        ? payload.bgColor
        : '#0084FF';
    const now = Date.now();
    const entry: StatusUpdate = {
      id: `st_${crypto.randomBytes(8).toString('hex')}`,
      userId: account.userId,
      userName: account.username,
      userAvatarColor: account.avatarColor,
      userAvatarUrl: account.avatarUrl || '',
      kind: payload.kind,
      text: cleanText,
      imageData: cleanImage,
      bgColor,
      createdAt: now,
      expiresAt: now + 24 * 60 * 60 * 1000,
      viewers: [],
    };
    this.statusUpdates.unshift(entry);
    if (this.statusUpdates.length > 120) {
      this.statusUpdates = this.statusUpdates.slice(0, 120);
    }
    this.persistStatusUpdates();
    return { ok: true, status: { ...entry, viewerCount: 0, viewers: [], viewedByMe: false } };
  }

  public listStatusUpdatesForUser(viewerUserId: string): StatusUpdate[] {
    if (this.pruneExpiredStatuses()) {
      this.persistStatusUpdates();
    }
    const out: StatusUpdate[] = [];
    for (const s of this.statusUpdates) {
      const isSelf = s.userId === viewerUserId;
      if (!isSelf) {
        if (this.isBlockedBy(s.userId, viewerUserId) || this.isBlockedBy(viewerUserId, s.userId)) {
          continue;
        }
        const privacy = this.getUserPrivacySettings(s.userId);
        const isContact = this.areUsersContacts(viewerUserId, s.userId);
        if (!canViewByAudience(privacy.status, isContact)) continue;
      }
      const authorAcc = this.accountsByUserId.get(s.userId);
      const viewersList = Array.isArray(s.viewers) ? s.viewers : [];
      const hideAvatar =
        !isSelf &&
        !canViewByAudience(
          this.getUserPrivacySettings(s.userId).profilePhoto,
          this.areUsersContacts(viewerUserId, s.userId)
        );
      out.push({
        id: s.id,
        userId: s.userId,
        userName: authorAcc?.username ?? s.userName,
        userAvatarColor: authorAcc?.avatarColor ?? s.userAvatarColor,
        userAvatarUrl: hideAvatar ? '' : authorAcc?.avatarUrl ?? s.userAvatarUrl ?? '',
        kind: s.kind,
        text: s.text,
        imageData: s.imageData,
        bgColor: s.bgColor,
        createdAt: s.createdAt,
        expiresAt: s.expiresAt,
        viewedByMe: isSelf ? false : viewersList.some((v) => v.userId === viewerUserId),
        viewerCount: isSelf ? viewersList.length : undefined,
        viewers: isSelf ? viewersList : undefined,
      });
    }
    return out;
  }

  public markStatusViewed(viewerUserId: string, statusId: string): boolean {
    const entry = this.statusUpdates.find((s) => s.id === statusId);
    if (!entry || entry.expiresAt <= Date.now()) return false;
    if (entry.userId === viewerUserId) return true;
    const acc = this.accountsByUserId.get(viewerUserId);
    if (!acc) return false;
    const viewers = Array.isArray(entry.viewers) ? entry.viewers : [];
    if (viewers.some((v) => v.userId === viewerUserId)) return true;
    const viewer: StatusViewer = {
      userId: acc.userId,
      name: acc.username,
      avatarColor: acc.avatarColor,
      avatarUrl: acc.avatarUrl || '',
      viewedAt: Date.now(),
    };
    entry.viewers = [viewer, ...viewers].slice(0, 200);
    this.persistStatusUpdates();
    return true;
  }

  public deleteStatusUpdate(userId: string, statusId: string): boolean {
    const idx = this.statusUpdates.findIndex((s) => s.id === statusId && s.userId === userId);
    if (idx === -1) return false;
    this.statusUpdates.splice(idx, 1);
    this.persistStatusUpdates();
    return true;
  }

  public markMessageViewOnceOpened(
    room: InternalRoom,
    messageId: string,
    viewerId: string
  ): { ok: boolean; viewedBy: string[]; cleared: boolean; message?: ChatMessage } {
    const msg = room.messages.find((m) => m.id === messageId);
    if (!msg || !msg.viewOnce || msg.deleted) {
      return { ok: false, viewedBy: [], cleared: false };
    }
    if (msg.senderId === viewerId) {
      return { ok: true, viewedBy: msg.viewedBy ?? [], cleared: false, message: msg };
    }
    const existing = Array.isArray(msg.viewedBy) ? msg.viewedBy : [];
    const nextViewed = existing.includes(viewerId) ? existing : [...existing, viewerId];
    msg.viewedBy = nextViewed;

    let cleared = false;
    if (room.kind === 'direct') {
      cleared = true;
    } else {
      const otherMembers = Array.from(room.memberIds).filter((id) => id !== msg.senderId);
      if (otherMembers.length > 0 && otherMembers.every((id) => nextViewed.includes(id))) {
        cleared = true;
      }
    }
    if (cleared) {
      msg.imageData = undefined;
      msg.extraImages = undefined;
    }
    persistence.saveMessage(msg);
    return { ok: true, viewedBy: nextViewed, cleared, message: msg };
  }

  public votePollOption(
    room: InternalRoom,
    messageId: string,
    optionId: string,
    userId: string
  ): ChatMessage | null {
    const msg = room.messages.find((m) => m.id === messageId);
    if (!msg || msg.deleted || msg.kind !== 'poll' || !msg.poll) return null;
    const targetOpt = msg.poll.options.find((o) => o.id === optionId);
    if (!targetOpt) return null;
    const multi = Boolean(msg.poll.multiSelect);
    const already = targetOpt.votes.includes(userId);
    if (!multi) {
      for (const opt of msg.poll.options) {
        opt.votes = opt.votes.filter((id) => id !== userId);
      }
      if (!already) targetOpt.votes.push(userId);
    } else {
      targetOpt.votes = already
        ? targetOpt.votes.filter((id) => id !== userId)
        : [...targetOpt.votes, userId];
    }
    persistence.saveMessage(msg);
    return msg;
  }

  private persistRoomPolicies(): void {
    const obj: Record<string, { announcementOnly?: boolean; disappearingTimer?: DisappearingTimer }> = {};
    for (const [rid, p] of this.roomPolicies.entries()) {
      obj[rid] = p;
    }
    persistence.saveSetting('roomPolicies', obj);
  }

  public getRoomPolicy(roomId: string): { announcementOnly: boolean; disappearingTimer?: DisappearingTimer } {
    const p = this.roomPolicies.get(roomId);
    return {
      announcementOnly: Boolean(p?.announcementOnly),
      disappearingTimer: p?.disappearingTimer,
    };
  }

  public setGroupAnnouncementOnly(group: InternalRoom, enabled: boolean, actor: string): ChatMessage {
    const curr = this.roomPolicies.get(group.id) ?? {};
    this.roomPolicies.set(group.id, { ...curr, announcementOnly: enabled });
    this.persistRoomPolicies();
    const msg = this.makeSystemMessage(
      group.id,
      enabled
        ? `${actor} turned on admin only announcements.`
        : `${actor} allowed all members to send messages.`
    );
    this.addMessageToRoom(group, msg);
    this.syncGroupConversations(group, msg);
    this.addAudit('group', 'info', actor, `${enabled ? 'Enabled' : 'Disabled'} announcement mode in "${group.title}".`, group.id);
    return msg;
  }

  public setRoomDisappearingTimer(
    room: InternalRoom,
    timer: DisappearingTimer,
    actor: string
  ): ChatMessage {
    const curr = this.roomPolicies.get(room.id) ?? {};
    this.roomPolicies.set(room.id, { ...curr, disappearingTimer: timer });
    this.persistRoomPolicies();
    const labelMap: Record<DisappearingTimer, string> = {
      off: 'off',
      '1h': '1 hour',
      '24h': '24 hours',
      '7d': '7 days',
      '90d': '90 days',
    };
    const msg = this.makeSystemMessage(
      room.id,
      timer === 'off'
        ? `${actor} turned off disappearing messages.`
        : `${actor} set disappearing messages to ${labelMap[timer]}.`
    );
    this.addMessageToRoom(room, msg);
    if (room.kind === 'group') {
      this.syncGroupConversations(room, msg);
    }
    this.addAudit('conversation', 'info', actor, `Set disappearing timer to ${timer}.`, room.id);
    return msg;
  }

  public setGroupMemberAdmin(
    group: InternalRoom,
    targetUserId: string,
    makeAdmin: boolean,
    actor: string
  ): { ok: true; message: ChatMessage } | { ok: false; error: string } {
    if (group.kind !== 'group') return { ok: false, error: 'Not a group conversation.' };
    if (!group.memberIds.has(targetUserId)) return { ok: false, error: 'User is not a member of this group.' };
    if (targetUserId === group.creatorId && !makeAdmin) {
      return { ok: false, error: 'The group creator must remain an admin.' };
    }
    const acc = this.accountsByUserId.get(targetUserId);
    const targetName = acc?.username ?? group.members.get(targetUserId)?.name ?? 'Member';
    if (makeAdmin) {
      group.adminIds.add(targetUserId);
    } else {
      group.adminIds.delete(targetUserId);
    }
    group.lastActivityAt = Date.now();
    this.persistRoom(group);
    const msg = this.makeSystemMessage(
      group.id,
      makeAdmin ? `${targetName} is now a group admin.` : `${targetName} is no longer a group admin.`
    );
    this.addMessageToRoom(group, msg);
    this.syncGroupConversations(group, msg);
    this.addAudit('group', 'info', actor, `${makeAdmin ? 'Promoted' : 'Demoted'} ${targetName} in "${group.title}".`, group.id);
    return { ok: true, message: msg };
  }

  public getSessionExpiry(token: string | null | undefined): number | null {
    if (!token || token.length < 16) return null;
    const tokenHash = hashToken(token);
    const sess = this.userSessions.get(tokenHash);
    if (!sess) return null;
    const timeoutMin = this.getUserIdleTimeoutMinutes(sess.userId);
    if (timeoutMin > 0 && Date.now() > sess.expiresAt) {
      this.userSessions.delete(tokenHash);
      persistence.deleteSession(tokenHash);
      return null;
    }
    return sess.expiresAt;
  }

  public touchUserSession(token: string | null | undefined): number | null {
    if (!token || token.length < 16) return null;
    const tokenHash = hashToken(token);
    const sess = this.userSessions.get(tokenHash);
    if (!sess) return null;
    const now = Date.now();
    const timeoutMin = this.getUserIdleTimeoutMinutes(sess.userId);
    if (timeoutMin > 0 && now > sess.expiresAt) {
      this.userSessions.delete(tokenHash);
      persistence.deleteSession(tokenHash);
      return null;
    }
    sess.expiresAt = now + this.getUserIdleTimeoutMs(sess.userId);
    sess.lastActiveAt = now;
    this.markUserLastSeen(sess.userId, now);
    if (!sess.lastPersistedAt || now - sess.lastPersistedAt >= SESSION_PERSIST_INTERVAL_MS) {
      sess.lastPersistedAt = now;
      persistence.saveSession({
        tokenHash,
        userId: sess.userId,
        expiresAt: sess.expiresAt,
        createdAt: sess.createdAt,
      });
    }
    return sess.expiresAt;
  }

  public getSessionUser(token: string | null | undefined, touch = true): UserProfile | null {
    if (!token || token.length < 16) return null;
    const tokenHash = hashToken(token);
    const sess = this.userSessions.get(tokenHash);
    if (!sess) return null;
    const now = Date.now();
    const timeoutMin = this.getUserIdleTimeoutMinutes(sess.userId);
    if (timeoutMin > 0 && now > sess.expiresAt) {
      this.userSessions.delete(tokenHash);
      persistence.deleteSession(tokenHash);
      return null;
    }
    const account = this.accountsByUserId.get(sess.userId);
    if (!account) return null;
    if (touch) {
      sess.expiresAt = now + this.getUserIdleTimeoutMs(sess.userId);
      if (!sess.lastPersistedAt || now - sess.lastPersistedAt >= SESSION_PERSIST_INTERVAL_MS) {
        sess.lastPersistedAt = now;
        persistence.saveSession({
          tokenHash,
          userId: sess.userId,
          expiresAt: sess.expiresAt,
          createdAt: sess.createdAt,
        });
      }
    }
    return this.enrichOwnerProfile(account);
  }

  public revokeUserSession(token: string | null | undefined): void {
    if (!token) return;
    const tokenHash = hashToken(token);
    this.userSessions.delete(tokenHash);
    persistence.deleteSession(tokenHash);
  }

  private revokeAllUserSessions(userId: string, keepTokenHash?: string): void {
    for (const [th, sess] of this.userSessions.entries()) {
      if (sess.userId === userId && th !== keepTokenHash) {
        this.userSessions.delete(th);
      }
    }
    persistence.deleteUserSessions(userId);
    if (keepTokenHash) {
      const kept = this.userSessions.get(keepTokenHash);
      if (kept) {
        persistence.saveSession({ tokenHash: keepTokenHash, userId, expiresAt: kept.expiresAt, createdAt: kept.createdAt });
      }
    }
  }

  public createAccount(params: {
    fullName: unknown;
    username: unknown;
    country: unknown;
    town: unknown;
    dateOfBirth: unknown;
    about: unknown;
    avatarColor: unknown;
    avatarUrl?: unknown;
    password: unknown;
  }): { ok: true; profile: UserProfile; token: string } | { ok: false; error: string } {
    const fullName = sanitizeText(params.fullName, 64);
    if (fullName.length < 2) {
      return { ok: false, error: 'Enter your full name (at least 2 characters).' };
    }
    const rawUser = sanitizeText(params.username, 32);
    const username = rawUser.length >= 2 ? rawUser : fullName.split(/\s+/)[0].slice(0, 32);
    if (username.length < 2) {
      return { ok: false, error: 'Enter a display name with at least 2 characters.' };
    }
    const country = sanitizeText(params.country, 64);
    if (country.length < 2) {
      return { ok: false, error: 'Select your country.' };
    }
    const town = sanitizeText(params.town, 64);
    if (town.length < 2) {
      return { ok: false, error: 'Enter your town or city.' };
    }
    const dobCheck = isValidDob(typeof params.dateOfBirth === 'string' ? params.dateOfBirth : '');
    if (!dobCheck.ok) {
      return { ok: false, error: dobCheck.error };
    }
    const about = sanitizeText(params.about, 160) || 'Hey there! I am using SafeChat.';
    const password = typeof params.password === 'string' ? params.password : '';
    if (password.length < 8) {
      return { ok: false, error: 'Create a password with at least 8 characters.' };
    }
    if (password.length > 128) {
      return { ok: false, error: 'Password must be 128 characters or fewer.' };
    }
    const avatarColor =
      typeof params.avatarColor === 'string' && /^#[0-9a-fA-F]{6}$/.test(params.avatarColor)
        ? params.avatarColor
        : AVATAR_COLORS[crypto.randomInt(AVATAR_COLORS.length)];
    let avatarUrl = '';
    if (typeof params.avatarUrl === 'string' && params.avatarUrl.trim().length > 0) {
      const candidate = params.avatarUrl.trim();
      if (!isValidImageDataUrl(candidate, 250)) {
        return { ok: false, error: 'Profile photo must be a valid image under 250 KB.' };
      }
      avatarUrl = candidate;
    }

    const { salt, hash } = hashPassword(password);
    const now = Date.now();
    const userId = makeId('usr');
    const safeNumber = this.generateUniqueSafeNumber();

    const record: StoredAccountRecord = {
      userId,
      fullName,
      username,
      safeNumber,
      country,
      town,
      dateOfBirth: dobCheck.value,
      about,
      avatarColor,
      avatarUrl,
      passwordSalt: salt,
      passwordHash: hash,
      planId: 'free',
      restricted: false,
      cameraObsEnabled: true,
      uploadedVideoEnabled: true,
      resolutionToggleEnabled: true,
      privacy: { ...DEFAULT_PRIVACY_SETTINGS },
      createdAt: now,
      updatedAt: now,
    };

    this.accountsByUserId.set(userId, record);
    this.userIdBySafeNumber.set(safeNumber, userId);
    persistence.saveAccount(record);

    const token = this.issueUserSession(userId);
    this.addAudit('auth', 'info', username, `Created new SafeChat account (${safeNumber.slice(0, 3)} ${safeNumber.slice(3, 6)} ${safeNumber.slice(6)}).`);
    return { ok: true, profile: toOwnerProfile(record), token };
  }

  public loginWithSafeNumber(
    rawNumber: unknown,
    rawPassword: unknown
  ): { ok: true; profile: UserProfile; token: string; conversations: ConversationItem[] } | { ok: false; error: string; status: number } {
    const cleanNumber = normalizeSafeNumber(rawNumber);
    const password = typeof rawPassword === 'string' ? rawPassword : '';
    if (cleanNumber.length !== 9) {
      return { ok: false, status: 400, error: 'Enter your 9 digit SafeChat number.' };
    }
    if (!password) {
      return { ok: false, status: 400, error: 'Enter your password.' };
    }

    const now = Date.now();
    const failState = this.loginFailures.get(cleanNumber);
    if (failState && failState.lockedUntil > now) {
      const waitSecs = Math.ceil((failState.lockedUntil - now) / 1000);
      return { ok: false, status: 429, error: `Too many failed attempts. Try again in ${waitSecs}s.` };
    }

    const userId = this.userIdBySafeNumber.get(cleanNumber);
    const account = userId ? this.accountsByUserId.get(userId) : undefined;
    if (!account) {
      this.recordLoginFailure(cleanNumber);
      return { ok: false, status: 401, error: 'Invalid SafeChat number or password.' };
    }

    const ban = this.isUserBanned(account.userId);
    if (ban) {
      return { ok: false, status: 403, error: `This account is banned: ${ban.reason}` };
    }

    const derived = hashPassword(password, account.passwordSalt);
    if (!safeEqualHexOrText(derived.hash, account.passwordHash)) {
      this.recordLoginFailure(cleanNumber);
      this.addAudit('auth', 'warning', account.username, 'Failed password sign in attempt.');
      return { ok: false, status: 401, error: 'Invalid SafeChat number or password.' };
    }

    this.loginFailures.delete(cleanNumber);
    const token = this.issueUserSession(account.userId);
    this.addAudit('auth', 'info', account.username, 'Signed into SafeChat account.');
    return {
      ok: true,
      profile: toOwnerProfile(account),
      token,
      conversations: this.getUserConversations(account.userId),
    };
  }

  private recordLoginFailure(cleanNumber: string): void {
    const now = Date.now();
    const prev = this.loginFailures.get(cleanNumber) ?? { count: 0, lockedUntil: 0 };
    const nextCount = prev.count + 1;
    if (nextCount >= LOGIN_MAX_FAILS) {
      this.loginFailures.set(cleanNumber, { count: 0, lockedUntil: now + LOGIN_LOCKOUT_MS });
    } else {
      this.loginFailures.set(cleanNumber, { count: nextCount, lockedUntil: 0 });
    }
  }

  public updateAccountProfile(
    userId: string,
    patch: Record<string, unknown>
  ): { ok: true; profile: UserProfile } | { ok: false; error: string } {
    const account = this.accountsByUserId.get(userId);
    if (!account) return { ok: false, error: 'Account not found.' };

    if (patch.fullName !== undefined) {
      const fullName = sanitizeText(patch.fullName, 64);
      if (fullName.length < 2) return { ok: false, error: 'Full name must be at least 2 characters.' };
      account.fullName = fullName;
    }
    if (patch.username !== undefined) {
      const username = sanitizeText(patch.username, 32);
      if (username.length < 2) return { ok: false, error: 'Display name must be at least 2 characters.' };
      account.username = username;
    }
    if (patch.country !== undefined) {
      const country = sanitizeText(patch.country, 64);
      if (country.length < 2) return { ok: false, error: 'Select a valid country.' };
      account.country = country;
    }
    if (patch.town !== undefined) {
      const town = sanitizeText(patch.town, 64);
      if (town.length < 2) return { ok: false, error: 'Enter a valid town or city.' };
      account.town = town;
    }
    if (patch.dateOfBirth !== undefined) {
      const dobCheck = isValidDob(typeof patch.dateOfBirth === 'string' ? patch.dateOfBirth : '');
      if (!dobCheck.ok) return { ok: false, error: dobCheck.error };
      account.dateOfBirth = dobCheck.value;
    }
    if (patch.about !== undefined) {
      account.about = sanitizeText(patch.about, 160);
    }
    if (typeof patch.avatarColor === 'string' && /^#[0-9a-fA-F]{6}$/.test(patch.avatarColor)) {
      account.avatarColor = patch.avatarColor;
    }
    if (patch.avatarUrl !== undefined) {
      if (typeof patch.avatarUrl !== 'string') {
        return { ok: false, error: 'Invalid profile photo.' };
      }
      const trimmed = patch.avatarUrl.trim();
      if (trimmed.length === 0) {
        account.avatarUrl = '';
      } else {
        if (!isValidImageDataUrl(trimmed, 250)) {
          return { ok: false, error: 'Profile photo must be a valid image under 250 KB.' };
        }
        account.avatarUrl = trimmed;
      }
    }

    account.updatedAt = Date.now();
    persistence.saveAccount(account);

    for (const room of this.rooms.values()) {
      const member = room.members.get(userId);
      if (member) {
        member.name = account.username;
        member.avatarColor = account.avatarColor;
        member.avatarUrl = account.avatarUrl || '';
      }
    }

    return { ok: true, profile: toOwnerProfile(account) };
  }

  public changeAccountPassword(
    userId: string,
    currentPassword: unknown,
    newPassword: unknown,
    currentToken: string
  ): { ok: true } | { ok: false; error: string } {
    const account = this.accountsByUserId.get(userId);
    if (!account) return { ok: false, error: 'Account not found.' };
    const curr = typeof currentPassword === 'string' ? currentPassword : '';
    const next = typeof newPassword === 'string' ? newPassword : '';

    const derived = hashPassword(curr, account.passwordSalt);
    if (!safeEqualHexOrText(derived.hash, account.passwordHash)) {
      return { ok: false, error: 'Current password is incorrect.' };
    }
    if (next.length < 8) {
      return { ok: false, error: 'New password must be at least 8 characters.' };
    }
    if (next.length > 128) {
      return { ok: false, error: 'New password must be 128 characters or fewer.' };
    }

    const updated = hashPassword(next);
    account.passwordSalt = updated.salt;
    account.passwordHash = updated.hash;
    account.updatedAt = Date.now();
    persistence.saveAccount(account);

    this.revokeAllUserSessions(userId, hashToken(currentToken));
    this.addAudit('auth', 'info', account.username, 'Changed account password.');
    return { ok: true };
  }

  public getPublicProfileByNumber(rawNumber: string, viewerUserId?: string): PublicUserProfile | undefined {
    const clean = normalizeSafeNumber(rawNumber);
    if (clean.length !== 9) return undefined;
    const userId = this.userIdBySafeNumber.get(clean);
    if (!userId) return undefined;
    const account = this.accountsByUserId.get(userId);
    if (!account) return undefined;

    const isOwner = Boolean(viewerUserId && viewerUserId === userId);
    if (isOwner) return toPublicUser(account);

    const privacy = this.getUserPrivacySettings(userId);
    const isContact = viewerUserId ? this.areUsersContacts(viewerUserId, userId) : false;
    if (!privacy.allowNumberDiscovery && !isContact) {
      return undefined;
    }
    return {
      username: account.username,
      safeNumber: account.safeNumber,
      avatarColor: account.avatarColor,
      avatarUrl: canViewByAudience(privacy.profilePhoto, isContact) ? account.avatarUrl || '' : '',
      about: canViewByAudience(privacy.about, isContact) ? account.about : '',
    };
  }

  public areUsersContacts(userIdA: string, userIdB: string): boolean {
    if (!userIdA || !userIdB || userIdA === userIdB) return false;
    const accA = this.accountsByUserId.get(userIdA);
    const accB = this.accountsByUserId.get(userIdB);
    if (!accA || !accB) return false;
    const directRoomId = makeDirectRoomId(accA.safeNumber, accB.safeNumber);
    if (this.rooms.has(directRoomId)) return true;
    if (this.conversationsByUserId.get(userIdA)?.has(directRoomId)) return true;
    if (this.conversationsByUserId.get(userIdB)?.has(directRoomId)) return true;
    return false;
  }

  public getUserPrivacySettings(userId: string): UserPrivacySettings {
    const existing = this.userPrivacySettings.get(userId);
    if (existing) return { ...existing };
    const acc = this.accountsByUserId.get(userId);
    return normalizePrivacySettings(acc?.privacy);
  }

  public updateUserPrivacySettings(
    userId: string,
    patch: Record<string, unknown>
  ): { ok: true; profile: UserProfile; privacy: UserPrivacySettings } | { ok: false; error: string } {
    const account = this.accountsByUserId.get(userId);
    if (!account) return { ok: false, error: 'Account not found.' };
    const current = this.getUserPrivacySettings(userId);
    const merged = normalizePrivacySettings({
      ...current,
      ...(patch && typeof patch === 'object' ? patch : {}),
    });
    this.userPrivacySettings.set(userId, merged);
    account.privacy = merged;
    account.updatedAt = Date.now();
    this.persistUserPrivacySettings();
    return { ok: true, profile: toOwnerProfile(account), privacy: merged };
  }

  private persistUserPrivacySettings(): void {
    const out: Record<string, UserPrivacySettings> = {};
    for (const [uid, prefs] of this.userPrivacySettings.entries()) {
      if (this.accountsByUserId.has(uid)) {
        out[uid] = prefs;
      }
    }
    persistence.saveSetting('userPrivacySettings', out);
  }

  public getProfileByNumber(rawNumber: string): UserProfile | undefined {
    const clean = normalizeSafeNumber(rawNumber);
    if (clean.length !== 9) return undefined;
    const userId = this.userIdBySafeNumber.get(clean);
    if (!userId) return undefined;
    const account = this.accountsByUserId.get(userId);
    return account ? toOwnerProfile(account) : undefined;
  }

  public upsertConversation(userId: string, item: ConversationItem): void {
    if (!this.conversationsByUserId.has(userId)) {
      this.conversationsByUserId.set(userId, new Map());
    }
    const existing = this.conversationsByUserId.get(userId)!.get(item.roomId);
    const kind: ConversationKind =
      item.kind ?? existing?.kind ?? (isGroupConversationId(item.roomId) ? 'group' : 'direct');
    const merged: ConversationItem = {
      roomId: item.roomId,
      kind,
      peerNumber: item.peerNumber,
      peerName: item.peerName,
      peerColor: item.peerColor,
      peerAvatarUrl: item.peerAvatarUrl !== undefined ? item.peerAvatarUrl : (existing?.peerAvatarUrl ?? ''),
      peerAbout: item.peerAbout ?? existing?.peerAbout ?? '',
      memberCount: item.memberCount ?? existing?.memberCount,
      inviteToken: item.inviteToken ?? existing?.inviteToken,
      isGroupAdmin: item.isGroupAdmin ?? existing?.isGroupAdmin,
      lastMessagePreview: item.lastMessagePreview ?? existing?.lastMessagePreview ?? '',
      lastMessageAt: item.lastMessageAt ?? existing?.lastMessageAt ?? 0,
      lastOpenedAt: item.lastOpenedAt || Date.now(),
    };
    this.conversationsByUserId.get(userId)!.set(item.roomId, merged);
    persistence.saveConversation(userId, merged);
  }

  public syncGroupConversations(group: InternalRoom, lastMessage?: ChatMessage): void {
    const preview = lastMessage
      ? lastMessage.deleted
        ? `${lastMessage.senderName}: Message deleted`
        : lastMessage.kind === 'image'
        ? `${lastMessage.senderName}: Photo`
        : lastMessage.kind === 'audio'
        ? `${lastMessage.senderName}: Voice note`
        : lastMessage.kind === 'video'
        ? `${lastMessage.senderName}: Video`
        : lastMessage.kind === 'file'
        ? `${lastMessage.senderName}: ${lastMessage.fileName || 'Document'}`
        : lastMessage.kind === 'like'
        ? `${lastMessage.senderName}: 👍`
        : lastMessage.kind === 'system'
        ? lastMessage.text.slice(0, 80)
        : `${lastMessage.senderName}: ${lastMessage.text.slice(0, 65)}`
      : undefined;

    for (const memberId of group.memberIds) {
      this.upsertConversation(memberId, {
        roomId: group.id,
        kind: 'group',
        peerNumber: '',
        peerName: group.title || 'Group',
        peerColor: group.avatarColor,
        peerAvatarUrl: group.avatarUrl || '',
        peerAbout: group.description,
        memberCount: group.memberIds.size,
        inviteToken: group.inviteEnabled && group.inviteToken ? group.inviteToken : undefined,
        isGroupAdmin: group.adminIds.has(memberId) || group.creatorId === memberId,
        lastMessagePreview: preview,
        lastMessageAt: lastMessage?.createdAt,
        lastOpenedAt: lastMessage?.createdAt ?? Date.now(),
      });
    }
  }

  public recordDirectMessageActivity(roomId: string, message: ChatMessage): void {
    if (message.kind === 'system') return;
    const conv = this.rooms.get(roomId);
    if (conv && conv.kind === 'group') {
      this.syncGroupConversations(conv, message);
      return;
    }
    const pair = getDirectNumbersFromId(roomId);
    if (!pair) return;
    const [numA, numB] = pair;
    const userIdA = this.userIdBySafeNumber.get(numA);
    const userIdB = this.userIdBySafeNumber.get(numB);
    const accA = userIdA ? this.accountsByUserId.get(userIdA) : undefined;
    const accB = userIdB ? this.accountsByUserId.get(userIdB) : undefined;
    const preview = message.deleted
      ? 'Message deleted'
      : message.kind === 'image'
      ? 'Photo'
      : message.kind === 'audio'
      ? 'Voice note'
      : message.kind === 'video'
      ? 'Video'
      : message.kind === 'file'
      ? message.fileName || 'Document'
      : message.kind === 'like'
      ? '👍'
      : message.text.slice(0, 80);

    if (accA && accB) {
      this.upsertConversation(accA.userId, {
        roomId,
        kind: 'direct',
        peerNumber: accB.safeNumber,
        peerName: accB.username,
        peerColor: accB.avatarColor,
        peerAvatarUrl: accB.avatarUrl || '',
        peerAbout: accB.about,
        lastMessagePreview: preview,
        lastMessageAt: message.createdAt,
        lastOpenedAt: message.createdAt,
      });
      this.upsertConversation(accB.userId, {
        roomId,
        kind: 'direct',
        peerNumber: accA.safeNumber,
        peerName: accA.username,
        peerColor: accA.avatarColor,
        peerAvatarUrl: accA.avatarUrl || '',
        peerAbout: accA.about,
        lastMessagePreview: preview,
        lastMessageAt: message.createdAt,
        lastOpenedAt: message.createdAt,
      });
    }
  }

  public deleteConversationForUser(userId: string, roomId: string): boolean {
    const cleanRoomId = normalizeRoomCode(roomId);
    if (!userId || !cleanRoomId) return false;
    const map = this.conversationsByUserId.get(userId);
    const hadEntry = Boolean(map?.delete(cleanRoomId));
    persistence.deleteConversation(userId, cleanRoomId);
    const grp = this.rooms.get(cleanRoomId);
    if (grp && (grp.kind === 'group' || isGroupConversationId(cleanRoomId))) {
      grp.memberIds.delete(userId);
      grp.adminIds.delete(userId);
      this.persistRoom(grp);
    }
    return hadEntry || Boolean(grp);
  }

  public getUserConversations(userId: string): ConversationItem[] {
    const map = this.conversationsByUserId.get(userId);
    if (!map) return [];
    const list: ConversationItem[] = [];
    for (const c of map.values()) {
      if (c.kind === 'group' || isGroupConversationId(c.roomId)) {
        const grp = this.rooms.get(c.roomId);
        if (!grp || !grp.memberIds.has(userId)) continue;
        list.push({
          ...c,
          kind: 'group',
          peerName: grp.title || c.peerName,
          peerColor: grp.avatarColor,
          peerAvatarUrl: grp.avatarUrl || '',
          peerAbout: grp.description,
          memberCount: grp.memberIds.size,
          inviteToken: grp.inviteEnabled && grp.inviteToken ? grp.inviteToken : undefined,
          isGroupAdmin: grp.adminIds.has(userId) || grp.creatorId === userId,
        });
      } else if (isDirectConversationId(c.roomId)) {
        const peerUserId = this.userIdBySafeNumber.get(c.peerNumber);
        const peerAcc = peerUserId ? this.accountsByUserId.get(peerUserId) : undefined;
        if (peerAcc && peerUserId) {
          const peerPrivacy = this.getUserPrivacySettings(peerUserId);
          list.push({
            ...c,
            kind: 'direct',
            peerName: peerAcc.username,
            peerColor: peerAcc.avatarColor,
            peerAvatarUrl: canViewByAudience(peerPrivacy.profilePhoto, true) ? peerAcc.avatarUrl || '' : '',
            peerAbout: canViewByAudience(peerPrivacy.about, true) ? peerAcc.about : '',
          });
        } else {
          list.push({ ...c, kind: 'direct' });
        }
      }
    }
    list.sort((a, b) => Math.max(b.lastMessageAt ?? 0, b.lastOpenedAt) - Math.max(a.lastMessageAt ?? 0, a.lastOpenedAt));
    return list.slice(0, 100);
  }

  // Admin auth state (never hardcoded secrets)
  private claimedAdminCredential: { salt: string; hash: string } | null = null;
  private adminSessions = new Map<string, number>(); // token -> expiresAt

  // --- Admin Auth ---
  public getEnvAdminPasscode(): string {
    return (process.env.ADMIN_PASSCODE ?? '').trim();
  }

  public getAuthStatus(): { mode: 'env' | 'claimed' | 'unclaimed' } {
    if (this.getEnvAdminPasscode().length > 0) return { mode: 'env' };
    if (this.claimedAdminCredential !== null) return { mode: 'claimed' };
    return { mode: 'unclaimed' };
  }

  public claimAdminPassword(password: string): { ok: true; token: string } | { ok: false; error: string } {
    const status = this.getAuthStatus();
    if (status.mode !== 'unclaimed') {
      return { ok: false, error: 'Admin password is already configured.' };
    }
    if (password.length < 8) {
      return { ok: false, error: 'Choose a password with at least 8 characters.' };
    }
    this.claimedAdminCredential = hashPassword(password);
    const token = this.issueAdminToken();
    this.addAudit('auth', 'info', 'Admin', 'Completed initial admin password setup.');
    return { ok: true, token };
  }

  public verifyAdminLogin(password: string): { ok: true; token: string } | { ok: false; error: string } {
    const envCode = this.getEnvAdminPasscode();
    if (envCode.length > 0) {
      const providedDigest = crypto.createHash('sha256').update(password).digest('hex');
      const expectedDigest = crypto.createHash('sha256').update(envCode).digest('hex');
      if (!safeEqualHexOrText(providedDigest, expectedDigest)) {
        this.addAudit('auth', 'warning', 'Anonymous', 'Failed admin sign in attempt.');
        return { ok: false, error: 'Invalid admin password.' };
      }
      const token = this.issueAdminToken();
      this.addAudit('auth', 'info', 'Admin', 'Signed into Admin Console.');
      return { ok: true, token };
    }

    if (!this.claimedAdminCredential) {
      return { ok: false, error: 'Admin password has not been set up yet.' };
    }

    const derived = hashPassword(password, this.claimedAdminCredential.salt);
    if (!safeEqualHexOrText(derived.hash, this.claimedAdminCredential.hash)) {
      this.addAudit('auth', 'warning', 'Anonymous', 'Failed admin sign in attempt.');
      return { ok: false, error: 'Invalid admin password.' };
    }

    const token = this.issueAdminToken();
    this.addAudit('auth', 'info', 'Admin', 'Signed into Admin Console.');
    return { ok: true, token };
  }

  private issueAdminToken(): string {
    this.pruneAdminSessions();
    const token = crypto.randomBytes(32).toString('hex');
    this.adminSessions.set(token, Date.now() + SESSION_TTL_MS);
    return token;
  }

  public isValidAdminToken(token: string | null | undefined, touch = true): boolean {
    if (!token) return false;
    const expiresAt = this.adminSessions.get(token);
    if (!expiresAt) return false;
    const now = Date.now();
    if (now > expiresAt) {
      this.adminSessions.delete(token);
      return false;
    }
    if (touch) {
      this.adminSessions.set(token, now + SESSION_TTL_MS);
    }
    return true;
  }

  public revokeAdminToken(token: string): void {
    this.adminSessions.delete(token);
  }

  private pruneAdminSessions(): void {
    const now = Date.now();
    for (const [token, expiresAt] of this.adminSessions.entries()) {
      if (now > expiresAt) this.adminSessions.delete(token);
    }
  }

  // --- Plans & Quota ---
  public getUserPlanId(userId: string): PlanId {
    return this.userPlans.get(userId) ?? 'free';
  }

  public setUserPlan(userId: string, planId: PlanId): void {
    this.userPlans.set(userId, planId);
    const account = this.accountsByUserId.get(userId);
    if (account) {
      account.planId = planId;
      account.updatedAt = Date.now();
      persistence.saveAccount(account);
    }
    for (const room of this.rooms.values()) {
      const member = room.members.get(userId);
      if (member) {
        member.planId = planId;
      }
    }
  }

  public getRoomSponsor(room: InternalRoom): {
    sponsorUserId: string | null;
    sponsorUserName: string | null;
    sponsorPlanId: PlanId;
    paidUserHasMessaged: boolean;
  } {
    const rank: Record<PlanId, number> = { free: 0, pro: 1, business: 2 };
    let bestMember: RoomMember | null = null;
    let bestRank = 0;

    for (const m of room.members.values()) {
      const mPlan = this.getUserPlanId(m.id);
      if (rank[mPlan] > bestRank) {
        bestRank = rank[mPlan];
        bestMember = m;
      }
    }

    const paidUserHasMessaged = room.messages.some(
      (msg) => msg.kind !== 'system' && rank[this.getUserPlanId(msg.senderId)] > 0
    );

    if (bestMember && bestRank > 0) {
      return {
        sponsorUserId: bestMember.id,
        sponsorUserName: bestMember.name,
        sponsorPlanId: this.getUserPlanId(bestMember.id),
        paidUserHasMessaged,
      };
    }

    if (rank[room.planId] > 0) {
      return {
        sponsorUserId: null,
        sponsorUserName: 'Room Plan',
        sponsorPlanId: room.planId,
        paidUserHasMessaged: room.messages.some((msg) => msg.kind !== 'system'),
      };
    }

    return {
      sponsorUserId: null,
      sponsorUserName: null,
      sponsorPlanId: 'free',
      paidUserHasMessaged: false,
    };
  }

  public getEffectivePlan(roomId: string, userId: string): SubscriptionPlan {
    const room = this.rooms.get(roomId);
    const userPlan = this.getUserPlanId(userId);
    const rank: Record<PlanId, number> = { free: 0, pro: 1, business: 2 };
    if (!room || !this.settings.sponsorSharesFeatures) {
      return this.plans[userPlan];
    }
    const sponsor = this.getRoomSponsor(room);
    const roomWinner = rank[sponsor.sponsorPlanId] > rank[room.planId] ? sponsor.sponsorPlanId : room.planId;
    const winner = rank[roomWinner] > rank[userPlan] ? roomWinner : userPlan;
    return this.plans[winner];
  }

  private todayKey(): string {
    return new Date().toISOString().slice(0, 10);
  }

  public getDailyCount(userId: string): number {
    const entry = this.userDailyQuota.get(userId);
    const today = this.todayKey();
    if (!entry || entry.day !== today) return 0;
    return entry.count;
  }

  public incrementDailyCount(userId: string): number {
    const today = this.todayKey();
    const current = this.getDailyCount(userId);
    const next = current + 1;
    this.userDailyQuota.set(userId, { day: today, count: next });
    return next;
  }

  // --- Persistence helper for conversations / groups ---
  public persistRoom(room: InternalRoom): void {
    persistence.saveRoom({
      id: room.id,
      kind: room.kind,
      title: room.title,
      description: room.description,
      avatarColor: room.avatarColor,
      avatarUrl: room.avatarUrl,
      creatorId: room.creatorId,
      inviteToken: room.inviteToken ?? undefined,
      inviteEnabled: room.inviteEnabled,
      memberIds: Array.from(room.memberIds),
      adminIds: Array.from(room.adminIds),
      theme: room.theme,
      locked: room.locked,
      planId: room.planId,
      createdAt: room.createdAt,
      lastActivityAt: room.lastActivityAt,
    });
  }

  // --- Authorization: direct pairs (strictly 2 numbers) and invite groups (explicit members) ---
  public canUserAccessConversation(roomId: string, user: UserProfile): boolean {
    if (isDirectConversationId(roomId)) {
      const pair = getDirectNumbersFromId(roomId);
      if (!pair) return false;
      return pair[0] === user.safeNumber || pair[1] === user.safeNumber;
    }
    if (isGroupConversationId(roomId)) {
      const group = this.rooms.get(roomId);
      return Boolean(group && group.kind === 'group' && group.memberIds.has(user.userId));
    }
    return false;
  }

  public getOrCreateDirectConversation(
    roomId: string,
    creatorPlan: PlanId = 'free'
  ): { ok: true; room: InternalRoom; created: boolean } | { ok: false; error: string } {
    if (!isDirectConversationId(roomId)) {
      return { ok: false, error: 'Invalid conversation identifier.' };
    }
    const existing = this.rooms.get(roomId);
    if (existing) {
      return { ok: true, room: existing, created: false };
    }
    if (this.rooms.size >= this.rateLimits.maxConcurrentRooms) {
      return { ok: false, error: 'Maximum active conversations reached. Please try again shortly.' };
    }
    const pair = getDirectNumbersFromId(roomId);
    const memberIds = new Set<string>();
    if (pair) {
      const uA = this.userIdBySafeNumber.get(pair[0]);
      const uB = this.userIdBySafeNumber.get(pair[1]);
      if (uA) memberIds.add(uA);
      if (uB) memberIds.add(uB);
    }
    const now = Date.now();
    const room: InternalRoom = {
      id: roomId,
      kind: 'direct',
      title: '',
      description: '',
      avatarColor: AVATAR_COLORS[0],
      avatarUrl: '',
      creatorId: '',
      inviteToken: null,
      inviteEnabled: false,
      memberIds,
      adminIds: new Set(),
      theme: this.settings.defaultTheme,
      locked: false,
      planId: creatorPlan,
      members: new Map(),
      messages: [],
      typingUserIds: new Set(),
      createdAt: now,
      lastActivityAt: now,
    };
    this.rooms.set(roomId, room);
    this.persistRoom(room);
    this.addAudit('conversation', 'info', 'System', `Started one on one conversation ${roomId}.`, roomId);
    return { ok: true, room, created: true };
  }

  // Backward-compatible wrapper used by WebSocket direct/group join
  public getOrCreateRoom(roomId: string, creatorPlan: PlanId = 'free'): { ok: true; room: InternalRoom; created: boolean } | { ok: false; error: string } {
    if (isGroupConversationId(roomId)) {
      const group = this.rooms.get(roomId);
      if (!group) return { ok: false, error: 'Group not found or has been deleted.' };
      return { ok: true, room: group, created: false };
    }
    return this.getOrCreateDirectConversation(roomId, creatorPlan);
  }

  // --- Invite-Link Groups ---
  public createGroup(
    creator: UserProfile,
    params: { name: unknown; description?: unknown; avatarColor?: unknown; avatarUrl?: unknown }
  ): { ok: true; group: InternalRoom } | { ok: false; error: string } {
    if (this.settings.pauseNewGroups) {
      return { ok: false, error: 'Creating new groups is temporarily paused by the administrator.' };
    }
    if (this.rooms.size >= this.rateLimits.maxConcurrentRooms) {
      return { ok: false, error: 'Maximum conversation capacity reached. Please try again shortly.' };
    }
    const name = sanitizeText(params.name, 60);
    if (name.length < 2) {
      return { ok: false, error: 'Group name must be at least 2 characters.' };
    }
    const description = sanitizeText(params.description, 200);
    const avatarColor =
      typeof params.avatarColor === 'string' && /^#[0-9a-fA-F]{6}$/.test(params.avatarColor)
        ? params.avatarColor
        : AVATAR_COLORS[crypto.randomInt(AVATAR_COLORS.length)];
    let avatarUrl = '';
    if (typeof params.avatarUrl === 'string' && params.avatarUrl.trim().length > 0) {
      if (!isValidImageDataUrl(params.avatarUrl.trim(), 250)) {
        return { ok: false, error: 'Group photo must be a valid image under 250 KB.' };
      }
      avatarUrl = params.avatarUrl.trim();
    }

    const id = makeGroupId();
    const now = Date.now();
    const group: InternalRoom = {
      id,
      kind: 'group',
      title: name,
      description,
      avatarColor,
      avatarUrl,
      creatorId: creator.userId,
      inviteToken: makeInviteToken(),
      inviteEnabled: true,
      memberIds: new Set([creator.userId]),
      adminIds: new Set([creator.userId]),
      theme: this.settings.defaultTheme,
      locked: false,
      planId: this.getUserPlanId(creator.userId),
      members: new Map(),
      messages: [],
      typingUserIds: new Set(),
      createdAt: now,
      lastActivityAt: now,
    };

    this.rooms.set(id, group);
    const createdMsg = this.makeSystemMessage(id, `${creator.username} created the group "${name}".`);
    group.messages.push(createdMsg);
    this.persistRoom(group);
    persistence.saveMessage(createdMsg);
    this.syncGroupConversations(group, createdMsg);
    this.addAudit('group', 'info', creator.username, `Created group "${name}" (${id}).`, id);
    return { ok: true, group };
  }

  public getGroupByInviteToken(rawToken: unknown): InternalRoom | null {
    if (typeof rawToken !== 'string') return null;
    const token = rawToken.trim();
    if (token.length < 8 || token.length > 64) return null;
    for (const room of this.rooms.values()) {
      if (room.kind === 'group' && room.inviteToken && safeEqualHexOrText(room.inviteToken, token)) {
        return room;
      }
    }
    return null;
  }

  public getGroupInvitePreview(rawToken: string, viewerUserId?: string): GroupInvitePreview | null {
    const group = this.getGroupByInviteToken(rawToken);
    if (!group) return null;
    return {
      groupId: group.id,
      name: group.title || 'Group',
      description: group.description,
      avatarColor: group.avatarColor,
      avatarUrl: group.avatarUrl || '',
      memberCount: group.memberIds.size,
      maxMembers: Math.max(2, this.rateLimits.maxGroupMembers || 50),
      inviteEnabled: Boolean(this.settings.groupInvitesEnabled && group.inviteEnabled),
      alreadyMember: Boolean(viewerUserId && group.memberIds.has(viewerUserId)),
    };
  }

  public joinGroupByToken(
    user: UserProfile,
    rawToken: unknown
  ): { ok: true; group: InternalRoom; alreadyMember: boolean } | { ok: false; error: string; status: number } {
    if (!this.settings.groupInvitesEnabled) {
      return { ok: false, status: 403, error: 'Joining groups via invite link is temporarily paused.' };
    }
    const group = this.getGroupByInviteToken(rawToken);
    if (!group) {
      return { ok: false, status: 404, error: 'This group invite link is invalid or has expired.' };
    }
    if (group.memberIds.has(user.userId)) {
      this.syncGroupConversations(group);
      return { ok: true, group, alreadyMember: true };
    }
    if (!group.inviteEnabled) {
      return { ok: false, status: 403, error: 'Invites are currently turned off for this group.' };
    }
    const maxMembers = Math.max(2, this.rateLimits.maxGroupMembers || 50);
    if (group.memberIds.size >= maxMembers) {
      return { ok: false, status: 403, error: `This group has reached its limit of ${maxMembers} members.` };
    }

    group.memberIds.add(user.userId);
    group.lastActivityAt = Date.now();
    const joinedMsg = this.makeSystemMessage(group.id, `${user.username} joined via invite link.`);
    this.addMessageToRoom(group, joinedMsg);
    this.syncGroupConversations(group, joinedMsg);
    this.persistRoom(group);
    this.addAudit('group', 'info', user.username, `Joined group "${group.title}" via invite link.`, group.id);
    return { ok: true, group, alreadyMember: false };
  }

  public addGroupMemberById(
    group: InternalRoom,
    userId: string,
    actor: string
  ): { ok: true; message: ChatMessage } | { ok: false; error: string } {
    if (group.kind !== 'group') return { ok: false, error: 'Cannot add members to a one on one conversation.' };
    const acc = this.accountsByUserId.get(userId);
    if (!acc) return { ok: false, error: 'Account not found.' };
    if (group.memberIds.has(userId)) return { ok: false, error: 'User is already in this group.' };
    group.memberIds.add(userId);
    group.lastActivityAt = Date.now();
    const msg = this.makeSystemMessage(group.id, `${acc.username} was added to the group.`);
    this.addMessageToRoom(group, msg);
    this.syncGroupConversations(group, msg);
    this.persistRoom(group);
    this.addAudit('group', 'info', actor, `Added ${acc.username} to group "${group.title}".`, group.id);
    return { ok: true, message: msg };
  }

  public removeGroupMember(
    group: InternalRoom,
    targetUserId: string,
    actor: string
  ): { ok: true; message: ChatMessage } | { ok: false; error: string } {
    if (group.kind !== 'group') return { ok: false, error: 'Not a group conversation.' };
    if (!group.memberIds.has(targetUserId)) return { ok: false, error: 'User is not a member of this group.' };
    const acc = this.accountsByUserId.get(targetUserId);
    const targetName = acc?.username ?? group.members.get(targetUserId)?.name ?? targetUserId;
    group.memberIds.delete(targetUserId);
    group.adminIds.delete(targetUserId);
    group.members.delete(targetUserId);
    group.typingUserIds.delete(targetUserId);
    const userMap = this.conversationsByUserId.get(targetUserId);
    if (userMap) userMap.delete(group.id);
    persistence.deleteConversation(targetUserId, group.id);
    const msg = this.makeSystemMessage(
      group.id,
      actor === targetName ? `${targetName} left the group.` : `${targetName} was removed from the group.`
    );
    this.addMessageToRoom(group, msg);
    this.syncGroupConversations(group, msg);
    this.persistRoom(group);
    this.addAudit('group', 'info', actor, `Removed ${targetName} from group "${group.title}".`, group.id);
    return { ok: true, message: msg };
  }

  public rotateGroupInvite(group: InternalRoom, actor: string): string {
    group.inviteToken = makeInviteToken();
    group.inviteEnabled = true;
    group.lastActivityAt = Date.now();
    this.persistRoom(group);
    this.syncGroupConversations(group);
    this.addAudit('group', 'warning', actor, `Regenerated invite link for group "${group.title}".`, group.id);
    return group.inviteToken;
  }

  public setGroupInviteEnabled(group: InternalRoom, enabled: boolean, actor: string): void {
    group.inviteEnabled = enabled;
    group.lastActivityAt = Date.now();
    this.persistRoom(group);
    this.syncGroupConversations(group);
    this.addAudit('group', 'info', actor, `${enabled ? 'Enabled' : 'Disabled'} invite link for "${group.title}".`, group.id);
  }

  public updateGroupDetails(
    group: InternalRoom,
    patch: { title?: unknown; description?: unknown; avatarUrl?: unknown },
    actor: string
  ): { ok: true } | { ok: false; error: string } {
    if (patch.title !== undefined) {
      const clean = sanitizeText(patch.title, 60);
      if (clean.length < 2) return { ok: false, error: 'Group name must be at least 2 characters.' };
      group.title = clean;
    }
    if (patch.description !== undefined) {
      group.description = sanitizeText(patch.description, 200);
    }
    if (patch.avatarUrl !== undefined) {
      if (patch.avatarUrl === '' || patch.avatarUrl === null) {
        group.avatarUrl = '';
      } else if (
        typeof patch.avatarUrl === 'string' &&
        patch.avatarUrl.startsWith('data:image/') &&
        patch.avatarUrl.length <= 450_000
      ) {
        group.avatarUrl = patch.avatarUrl;
      } else {
        return { ok: false, error: 'Please choose a smaller image file for the group avatar.' };
      }
    }
    group.lastActivityAt = Date.now();
    this.persistRoom(group);
    this.syncGroupConversations(group);
    this.addAudit('group', 'info', actor, `Updated group details for "${group.title}".`, group.id);
    return { ok: true };
  }

  public getEffectiveRoomTimer(roomId: string): DisappearingTimer {
    const policy = this.roomPolicies.get(roomId);
    if (policy?.disappearingTimer) return policy.disappearingTimer;
    return this.getDirectRoomTimer(roomId);
  }

  public getDirectRoomTimer(roomId: string): DisappearingTimer {
    const nums = getDirectNumbersFromId(roomId);
    if (!nums) return 'off';
    const [numA, numB] = nums;
    const uidA = this.userIdBySafeNumber.get(numA);
    const uidB = this.userIdBySafeNumber.get(numB);
    const tA = uidA ? this.getUserPrivacySettings(uidA).defaultMessageTimer : 'off';
    const tB = uidB ? this.getUserPrivacySettings(uidB).defaultMessageTimer : 'off';
    const msA = getDisappearingTimerMs(tA);
    const msB = getDisappearingTimerMs(tB);
    if (msA > 0 && msB > 0) return msA <= msB ? tA : tB;
    if (msA > 0) return tA;
    if (msB > 0) return tB;
    return 'off';
  }

  public getRoomPublicState(roomId: string, viewerUserId?: string): RoomPublicState | null {
    const room = this.rooms.get(roomId);
    if (!room) return null;
    const activeBroadcast =
      this.broadcast && (this.broadcast.targetRoomId === null || this.broadcast.targetRoomId === roomId)
        ? this.broadcast
        : null;
    const sponsor = this.getRoomSponsor(room);
    const paidReplyUnlocked =
      this.settings.allowFreeReplyToPaid &&
      (sponsor.paidUserHasMessaged || sponsor.sponsorPlanId !== 'free');

    const now = Date.now();
    const viewerPrivacy = viewerUserId ? this.getUserPrivacySettings(viewerUserId) : null;
    const directReadReceiptsDisabled =
      room.kind === 'direct' &&
      viewerUserId &&
      viewerPrivacy &&
      !viewerPrivacy.readReceipts;

    // Include live sockets AND offline group members so member rosters stay accurate
    const membersMap = new Map<string, RoomMember>();
    for (const m of room.members.values()) {
      const planId = this.getUserPlanId(m.id);
      const acc = this.accountsByUserId.get(m.id);
      const isSelf = Boolean(viewerUserId && viewerUserId === m.id);
      const memberPrivacy = !isSelf && viewerUserId ? this.getUserPrivacySettings(m.id) : null;
      const isContact = !isSelf && viewerUserId ? this.areUsersContacts(viewerUserId, m.id) : true;
      const hideOnline = Boolean(memberPrivacy && !canViewByAudience(memberPrivacy.lastSeenAndOnline, isContact));
      const hideAvatar = Boolean(memberPrivacy && !canViewByAudience(memberPrivacy.profilePhoto, isContact));
      const hideRead =
        !isSelf &&
        room.kind === 'direct' &&
        (Boolean(directReadReceiptsDisabled) || Boolean(memberPrivacy && !memberPrivacy.readReceipts));

      membersMap.set(m.id, {
        ...m,
        safeNumber: acc?.safeNumber ?? m.safeNumber,
        avatarUrl: hideAvatar ? '' : m.avatarUrl,
        online: hideOnline ? false : m.online,
        lastSeenMsgId: hideRead ? null : m.lastSeenMsgId,
        planId,
        isSubscribed: planId !== 'free',
        restrictedFromMessaging: this.isUserRestricted(m.id),
        messagesSentToday: this.getDailyCount(m.id),
        isGroupAdmin: room.kind === 'group' ? (room.adminIds.has(m.id) || room.creatorId === m.id) : undefined,
      });
    }
    if (room.kind === 'group') {
      for (const memberId of room.memberIds) {
        if (membersMap.has(memberId)) continue;
        const acc = this.accountsByUserId.get(memberId);
        if (!acc) continue;
        const planId = this.getUserPlanId(memberId);
        const isSelf = Boolean(viewerUserId && viewerUserId === memberId);
        const memberPrivacy = !isSelf && viewerUserId ? this.getUserPrivacySettings(memberId) : null;
        const isContact = !isSelf && viewerUserId ? this.areUsersContacts(viewerUserId, memberId) : true;
        const hideAvatar = Boolean(memberPrivacy && !canViewByAudience(memberPrivacy.profilePhoto, isContact));
        membersMap.set(memberId, {
          id: acc.userId,
          name: acc.username,
          safeNumber: acc.safeNumber,
          avatarColor: acc.avatarColor,
          avatarUrl: hideAvatar ? '' : acc.avatarUrl || '',
          planId,
          online: false,
          joinedAt: acc.createdAt,
          lastSeenMsgId: null,
          messagesSentToday: this.getDailyCount(memberId),
          rateLimitHits: 0,
          mutedUntil: null,
          restrictedFromMessaging: this.isUserRestricted(memberId),
          isSubscribed: planId !== 'free',
          isGroupAdmin: room.adminIds.has(memberId) || room.creatorId === memberId,
          roomId: room.id,
        });
      }
    }

    const visibleMessages = room.messages
      .filter((msg) => !msg.expiresAt || msg.expiresAt > now)
      .slice(-MAX_ROOM_MESSAGES)
      .map((msg) => {
        if (
          msg.viewOnce &&
          viewerUserId &&
          msg.senderId !== viewerUserId &&
          Array.isArray(msg.viewedBy) &&
          msg.viewedBy.includes(viewerUserId)
        ) {
          return { ...msg, imageData: undefined, extraImages: undefined };
        }
        return msg;
      });
    const typingUserIds = Array.from(room.typingUserIds).filter((uid) => {
      if (viewerUserId && uid === viewerUserId) return true;
      return this.getUserPrivacySettings(uid).typingIndicators;
    });

    const pinnedMsg = visibleMessages
      .filter((m) => Boolean(m.pinnedAt) && !m.deleted)
      .sort((a, b) => (b.pinnedAt ?? 0) - (a.pinnedAt ?? 0))[0];

    return {
      id: room.id,
      kind: room.kind,
      title: room.title || undefined,
      description: room.description || undefined,
      avatarColor: room.kind === 'group' ? room.avatarColor : undefined,
      avatarUrl: room.kind === 'group' ? room.avatarUrl || '' : undefined,
      creatorId: room.creatorId || undefined,
      inviteToken: room.kind === 'group' ? (room.inviteToken ?? undefined) : undefined,
      inviteEnabled: room.kind === 'group' ? room.inviteEnabled : undefined,
      memberIds: room.kind === 'group' ? Array.from(room.memberIds) : undefined,
      adminIds: room.kind === 'group' ? Array.from(room.adminIds) : undefined,
      theme: room.theme,
      locked: room.locked,
      planId: sponsor.sponsorPlanId !== 'free' ? sponsor.sponsorPlanId : room.planId,
      sponsorUserId: sponsor.sponsorUserId,
      sponsorUserName: sponsor.sponsorUserName,
      paidReplyUnlocked,
      members: Array.from(membersMap.values()),
      messages: visibleMessages,
      typingUserIds,
      pinnedMessageId: pinnedMsg?.id ?? null,
      defaultMessageTimer: this.getEffectiveRoomTimer(room.id),
      announcementOnly: room.kind === 'group' ? this.getRoomPolicy(room.id).announcementOnly : false,
      broadcast: activeBroadcast,
      createdAt: room.createdAt,
    };
  }

  public addMessageToRoom(room: InternalRoom, message: ChatMessage): boolean {
    if (room.messages.some((m) => m.id === message.id)) {
      return false; // Idempotent guard
    }
    room.messages.push(message);
    if (room.messages.length > MAX_ROOM_MESSAGES) {
      room.messages.splice(0, room.messages.length - MAX_ROOM_MESSAGES);
    }
    room.lastActivityAt = Date.now();
    this.totalMessagesCount += 1;
    this.messageTimestamps.push(Date.now());
    this.pruneMessageTimestamps();
    this.persistRoom(room);
    persistence.saveMessage(message);
    this.recordDirectMessageActivity(room.id, message);
    return true;
  }

  // --- Admin Absolute Control Methods ---
  public adminEditMessage(roomId: string, messageId: string, newText: unknown): { ok: true; message: ChatMessage } | { ok: false; error: string } {
    const room = this.rooms.get(roomId);
    if (!room) return { ok: false, error: 'Conversation not found.' };
    const msg = room.messages.find((m) => m.id === messageId);
    if (!msg) return { ok: false, error: 'Message not found.' };
    const clean = sanitizeText(newText, this.rateLimits.maxMessageLength);
    if (!clean) return { ok: false, error: 'Edited message cannot be empty.' };
    msg.text = clean;
    msg.editedAt = Date.now();
    msg.moderated = true;
    persistence.saveMessage(msg);
    this.addAudit('moderation', 'warning', 'Admin', `Edited a message in ${roomId}.`, roomId);
    return { ok: true, message: msg };
  }

  public adminUpdateAccount(
    userId: string,
    patch: Record<string, unknown>
  ): { ok: true; account: StoredAccountRecord } | { ok: false; error: string } {
    const account = this.accountsByUserId.get(userId);
    if (!account) return { ok: false, error: 'Account not found.' };
    if (patch.fullName !== undefined) {
      const v = sanitizeText(patch.fullName, 64);
      if (v.length < 2) return { ok: false, error: 'Full name must be at least 2 characters.' };
      account.fullName = v;
    }
    if (patch.username !== undefined) {
      const v = sanitizeText(patch.username, 32);
      if (v.length < 2) return { ok: false, error: 'Display name must be at least 2 characters.' };
      account.username = v;
    }
    if (patch.country !== undefined) account.country = sanitizeText(patch.country, 64);
    if (patch.town !== undefined) account.town = sanitizeText(patch.town, 64);
    if (patch.about !== undefined) account.about = sanitizeText(patch.about, 160);
    if (patch.planId === 'free' || patch.planId === 'pro' || patch.planId === 'business') {
      account.planId = patch.planId;
      this.userPlans.set(userId, patch.planId);
    }
    if (typeof patch.restricted === 'boolean') {
      account.restricted = patch.restricted;
      if (patch.restricted) this.restrictedUsers.add(userId);
      else this.restrictedUsers.delete(userId);
    }
    let featureChanged = false;
    const currentFlags = this.getUserFeatureFlags(userId);
    if (typeof patch.cameraObsEnabled === 'boolean') {
      currentFlags.cameraObsEnabled = patch.cameraObsEnabled;
      account.cameraObsEnabled = patch.cameraObsEnabled;
      featureChanged = true;
    }
    if (typeof patch.uploadedVideoEnabled === 'boolean') {
      currentFlags.uploadedVideoEnabled = patch.uploadedVideoEnabled;
      account.uploadedVideoEnabled = patch.uploadedVideoEnabled;
      featureChanged = true;
    }
    if (typeof patch.resolutionToggleEnabled === 'boolean') {
      currentFlags.resolutionToggleEnabled = patch.resolutionToggleEnabled;
      account.resolutionToggleEnabled = patch.resolutionToggleEnabled;
      featureChanged = true;
    }
    if (featureChanged) {
      this.userFeatureFlags.set(userId, currentFlags);
      this.persistUserFeatureFlags();
    }
    let timeoutChanged = false;
    let nextTimeoutMinutes: number | undefined;
    if (patch.idleTimeoutMinutes !== undefined) {
      const normalized = normalizeIdleTimeoutMinutes(patch.idleTimeoutMinutes);
      if (normalized === null) {
        return {
          ok: false,
          error: `Inactivity timeout must be 0 (Never) or between 1 and ${MAX_IDLE_TIMEOUT_MINUTES} minutes.`,
        };
      }
      nextTimeoutMinutes = normalized;
      account.idleTimeoutMinutes = normalized;
      if (normalized === DEFAULT_IDLE_TIMEOUT_MINUTES) {
        this.userIdleTimeouts.delete(userId);
      } else {
        this.userIdleTimeouts.set(userId, normalized);
      }
      this.persistUserIdleTimeouts();
      const now = Date.now();
      const nextTtlMs = this.getUserIdleTimeoutMs(userId);
      for (const [th, sess] of this.userSessions.entries()) {
        if (sess.userId === userId) {
          sess.expiresAt = now + nextTtlMs;
          sess.lastPersistedAt = now;
          persistence.saveSession({
            tokenHash: th,
            userId,
            expiresAt: sess.expiresAt,
            createdAt: sess.createdAt,
          });
        }
      }
      timeoutChanged = true;
    }
    account.updatedAt = Date.now();
    persistence.saveAccount(account);
    for (const room of this.rooms.values()) {
      const m = room.members.get(userId);
      if (m) {
        m.name = account.username;
        m.planId = account.planId;
        m.isSubscribed = account.planId !== 'free';
        m.restrictedFromMessaging = account.restricted;
      }
    }
    this.addAudit(
      'account',
      'info',
      'Admin',
      timeoutChanged && nextTimeoutMinutes !== undefined
        ? `Set inactivity timeout to ${formatIdleTimeoutLabel(nextTimeoutMinutes)} for ${account.username} (${account.safeNumber}).`
        : featureChanged
        ? `Updated profile & feature controls for ${account.username} (${account.safeNumber}).`
        : `Updated account ${account.username} (${account.safeNumber}).`
    );
    return { ok: true, account };
  }

  public getUserFeatureFlags(userId: string): {
    cameraObsEnabled: boolean;
    uploadedVideoEnabled: boolean;
    resolutionToggleEnabled: boolean;
  } {
    const existing = this.userFeatureFlags.get(userId);
    if (existing) return { ...existing };
    const acc = this.accountsByUserId.get(userId);
    return {
      cameraObsEnabled: acc?.cameraObsEnabled !== false,
      uploadedVideoEnabled: acc?.uploadedVideoEnabled !== false,
      resolutionToggleEnabled: acc?.resolutionToggleEnabled !== false,
    };
  }

  public getOwnerProfile(userId: string): UserProfile | undefined {
    const account = this.accountsByUserId.get(userId);
    return account ? toOwnerProfile(account) : undefined;
  }

  private persistUserFeatureFlags(): void {
    const out: Record<string, { cameraObsEnabled: boolean; uploadedVideoEnabled: boolean; resolutionToggleEnabled: boolean }> = {};
    for (const [uid, flags] of this.userFeatureFlags.entries()) {
      if (this.accountsByUserId.has(uid)) {
        out[uid] = flags;
      }
    }
    persistence.saveSetting('userFeatureFlags', out);
  }

  public adminResetPassword(userId: string, newPassword: unknown): { ok: true } | { ok: false; error: string } {
    const account = this.accountsByUserId.get(userId);
    if (!account) return { ok: false, error: 'Account not found.' };
    const pw = typeof newPassword === 'string' ? newPassword : '';
    if (pw.length < 8 || pw.length > 128) {
      return { ok: false, error: 'New password must be 8 to 128 characters.' };
    }
    const { salt, hash } = hashPassword(pw);
    account.passwordSalt = salt;
    account.passwordHash = hash;
    account.updatedAt = Date.now();
    persistence.saveAccount(account);
    this.revokeAllUserSessions(userId);
    this.addAudit('account', 'warning', 'Admin', `Reset password for ${account.username}.`);
    return { ok: true };
  }

  public adminForceLogoutUser(userId: string): boolean {
    const account = this.accountsByUserId.get(userId);
    this.revokeAllUserSessions(userId);
    if (account) {
      this.addAudit('account', 'warning', 'Admin', `Signed out all sessions for ${account.username}.`);
      return true;
    }
    return false;
  }

  public getAdminUserDetail(userId: string): AdminUserDetail | null {
    const acc = this.accountsByUserId.get(userId);
    if (!acc) return null;
    const now = Date.now();
    const ban = this.bans.get(userId);
    let online = false;
    let mutedUntil: number | null = null;

    const rooms: AdminUserDetail['rooms'] = [];
    for (const room of this.rooms.values()) {
      const isMember = room.members.has(userId) || room.memberIds.has(userId);
      const member = room.members.get(userId);
      if (member?.online) online = true;
      if (member?.mutedUntil && member.mutedUntil > now) {
        mutedUntil = Math.max(mutedUntil ?? 0, member.mutedUntil);
      }
      if (!isMember) continue;

      let displayTitle = room.title;
      if (room.kind === 'direct' && !displayTitle) {
        const pair = getDirectNumbersFromId(room.id);
        if (pair) {
          const uA = this.userIdBySafeNumber.get(pair[0]);
          const uB = this.userIdBySafeNumber.get(pair[1]);
          const nA = uA ? this.accountsByUserId.get(uA)?.username : pair[0];
          const nB = uB ? this.accountsByUserId.get(uB)?.username : pair[1];
          displayTitle = `${nA ?? pair[0]} ↔ ${nB ?? pair[1]}`;
        }
      }
      const onlineCount = Array.from(room.members.values()).filter((m) => m.online).length;
      rooms.push({
        id: room.id,
        kind: room.kind,
        title: displayTitle || room.id,
        memberCount: room.kind === 'group' ? Math.max(room.memberIds.size, room.members.size) : Math.max(2, room.members.size),
        onlineCount,
        messageCount: room.messages.length,
        locked: room.locked,
        planId: room.planId,
        lastActivityAt: room.lastActivityAt,
      });
    }
    rooms.sort((a, b) => b.lastActivityAt - a.lastActivityAt);

    const flags = this.getUserFeatureFlags(userId);
    const account: AdminAccountSummary = {
      userId: acc.userId,
      fullName: acc.fullName,
      username: acc.username,
      safeNumber: acc.safeNumber,
      country: acc.country,
      town: acc.town,
      dateOfBirth: acc.dateOfBirth,
      about: acc.about,
      avatarColor: acc.avatarColor,
      avatarUrl: acc.avatarUrl || '',
      planId: this.getUserPlanId(userId),
      restricted: this.isUserRestricted(userId),
      cameraObsEnabled: flags.cameraObsEnabled,
      uploadedVideoEnabled: flags.uploadedVideoEnabled,
      resolutionToggleEnabled: flags.resolutionToggleEnabled,
      idleTimeoutMinutes: this.getUserIdleTimeoutMinutes(userId),
      mutedUntil,
      banned: Boolean(ban),
      banReason: ban?.reason,
      online,
      messagesSentToday: this.getDailyCount(userId),
      conversationCount: this.getUserConversations(userId).length,
      createdAt: acc.createdAt,
      updatedAt: acc.updatedAt,
      creditBalanceUsd: this.getUserCreditBalance(userId),
      ...this.getForensicSummaryFields(userId),
    };

    const sessions: AdminUserSessionInfo[] = [];
    for (const [th, sess] of this.userSessions.entries()) {
      if (sess.userId !== userId) continue;
      if (now > sess.expiresAt) {
        this.userSessions.delete(th);
        persistence.deleteSession(th);
        continue;
      }
      sessions.push({
        sessionId: th.slice(0, 16),
        deviceLabel: sess.deviceLabel || 'Web browser',
        createdAt: sess.createdAt,
        lastActiveAt: sess.lastActiveAt ?? sess.createdAt,
        expiresAt: sess.expiresAt,
      });
    }
    sessions.sort((a, b) => b.lastActiveAt - a.lastActiveAt);

    const sec = this.userSecurityMeta.get(userId);
    const failState = this.loginFailures.get(acc.safeNumber);
    const pushSubs = this.pushSubscriptionsByUser.get(userId) ?? [];
    const pushDevices = pushSubs.map((sub) => {
      let host = 'Push service';
      try {
        host = new URL(sub.endpoint).hostname || host;
      } catch {
        // Keep fallback
      }
      return { host, updatedAt: sub.updatedAt || now };
    });

    const upgrades = this.upgradeRequests
      .filter((r) => r.userId === userId)
      .sort((a, b) => b.createdAt - a.createdAt)
      .map((r) => ({ ...r }));

    const reports = this.spamReports
      .filter((r) => r.reportedUserId === userId || r.reporterUserId === userId)
      .sort((a, b) => b.createdAt - a.createdAt)
      .map((r) => ({ ...r }));

    const lowerName = acc.username.toLowerCase();
    const audit = this.auditLog
      .filter((entry) => {
        const hay = `${entry.actor} ${entry.summary} ${entry.roomId ?? ''}`.toLowerCase();
        return (
          hay.includes(userId.toLowerCase()) ||
          hay.includes(acc.safeNumber.toLowerCase()) ||
          (lowerName.length >= 3 && hay.includes(lowerName))
        );
      })
      .slice(0, 40)
      .map((entry) => ({ ...entry }));

    return {
      account,
      security: {
        hasRecoveryKey: Boolean(sec?.recoveryKeyHash),
        loginFailures: failState?.count ?? 0,
        lockedUntil: failState && failState.lockedUntil > now ? failState.lockedUntil : null,
        pushDeviceCount: pushSubs.length,
        pushDevices,
        sessions,
        strikes: this.userStrikes.get(userId) ?? 0,
      },
      privacy: this.getUserPrivacySettings(userId),
      blockedUsers: [...(sec?.blockedUsers ?? [])],
      rooms,
      upgrades,
      reports,
      audit,
      forensics: this.getUserForensics(userId),
      creditLedger: this.getUserCreditLedger(userId),
    };
  }

  public adminUnlockLogin(userId: string): boolean {
    const account = this.accountsByUserId.get(userId);
    if (!account) return false;
    this.loginFailures.delete(account.safeNumber);
    this.addAudit('auth', 'info', 'Admin', `Cleared sign-in lockout for ${account.username} (${account.safeNumber}).`);
    return true;
  }

  public adminClearRecoveryKey(userId: string): boolean {
    const account = this.accountsByUserId.get(userId);
    if (!account) return false;
    const sec = this.userSecurityMeta.get(userId) ?? { blockedUsers: [] };
    sec.recoveryKeyHash = undefined;
    sec.recoveryKeySalt = undefined;
    this.userSecurityMeta.set(userId, sec);
    this.persistUserSecurityMeta();
    this.addAudit('account', 'warning', 'Admin', `Cleared recovery key for ${account.username} (${account.safeNumber}).`);
    return true;
  }

  public adminClearPushSubscriptions(userId: string): number {
    const account = this.accountsByUserId.get(userId);
    if (!account) return 0;
    const count = (this.pushSubscriptionsByUser.get(userId) ?? []).length;
    this.pushSubscriptionsByUser.delete(userId);
    this.persistPushSubscriptions();
    this.addAudit('account', 'info', 'Admin', `Cleared ${count} push notification device(s) for ${account.username}.`);
    return count;
  }

  public adminClearStrikes(userId: string): boolean {
    const account = this.accountsByUserId.get(userId);
    if (!account) return false;
    this.userStrikes.set(userId, 0);
    this.addAudit('moderation', 'info', 'Admin', `Cleared moderation strikes for ${account.username}.`);
    return true;
  }

  public adminForceLogoutAllUsers(): number {
    const count = this.userSessions.size;
    for (const accountId of this.accountsByUserId.keys()) {
      persistence.deleteUserSessions(accountId);
    }
    this.userSessions.clear();
    this.addAudit('auth', 'critical', 'Admin', `Revoked all ${count} active user session(s).`);
    return count;
  }

  public adminDeleteAccount(userId: string): { ok: true; username: string } | { ok: false; error: string } {
    const account = this.accountsByUserId.get(userId);
    if (!account) return { ok: false, error: 'Account not found.' };
    this.revokeAllUserSessions(userId);
    this.accountsByUserId.delete(userId);
    this.userIdBySafeNumber.delete(account.safeNumber);
    this.userPlans.delete(userId);
    this.restrictedUsers.delete(userId);
    this.bans.delete(userId);
    this.conversationsByUserId.delete(userId);
    if (this.userFeatureFlags.delete(userId)) {
      this.persistUserFeatureFlags();
    }
    if (this.userIdleTimeouts.delete(userId)) {
      this.persistUserIdleTimeouts();
    }
    if (this.userPrivacySettings.delete(userId)) {
      this.persistUserPrivacySettings();
    }
    if (this.userSecurityMeta.delete(userId)) {
      this.persistUserSecurityMeta();
    }
    if (this.pushSubscriptionsByUser.delete(userId)) {
      this.persistPushSubscriptions();
    }
    if (this.userForensics.delete(userId)) {
      this.schedulePersistForensics();
    }
    for (const room of this.rooms.values()) {
      if (room.kind === 'group' && room.memberIds.has(userId)) {
        room.memberIds.delete(userId);
        room.adminIds.delete(userId);
        room.members.delete(userId);
        room.typingUserIds.delete(userId);
        this.persistRoom(room);
      } else {
        room.members.delete(userId);
        room.typingUserIds.delete(userId);
      }
    }
    persistence.deleteBan(userId);
    persistence.deleteUserSessions(userId);
    persistence.deleteAccount(userId);
    this.addAudit('account', 'critical', 'Admin', `Permanently deleted account ${account.username} (${account.safeNumber}).`);
    return { ok: true, username: account.username };
  }

  // --- Server-Only Web Push Subscriptions & VAPID Keys ---
  public getStoredVapidKeys(): { publicKey: string; privateKey: string } | null {
    return this.vapidKeys;
  }

  public setStoredVapidKeys(keys: { publicKey: string; privateKey: string }): void {
    this.vapidKeys = keys;
    persistence.saveSetting('vapidKeys', keys);
  }

  private persistPushSubscriptions(): void {
    const out: Record<string, Array<{ endpoint: string; keys: { p256dh: string; auth: string }; updatedAt: number }>> = {};
    for (const [uid, list] of this.pushSubscriptionsByUser.entries()) {
      if (list.length > 0) out[uid] = list;
    }
    persistence.saveSetting('pushSubscriptions', out);
  }

  public getPushSubscriptions(
    userId: string
  ): Array<{ endpoint: string; keys: { p256dh: string; auth: string }; updatedAt: number }> {
    return this.pushSubscriptionsByUser.get(userId) ?? [];
  }

  public savePushSubscription(
    userId: string,
    sub: { endpoint: string; keys: { p256dh: string; auth: string } }
  ): void {
    const existing = (this.pushSubscriptionsByUser.get(userId) ?? []).filter((s) => s.endpoint !== sub.endpoint);
    existing.unshift({ endpoint: sub.endpoint, keys: sub.keys, updatedAt: Date.now() });
    this.pushSubscriptionsByUser.set(userId, existing.slice(0, 10));
    this.persistPushSubscriptions();
  }

  public removePushSubscription(userId: string, endpoint: string): void {
    const list = this.pushSubscriptionsByUser.get(userId);
    if (!list) return;
    const next = list.filter((s) => s.endpoint !== endpoint);
    if (next.length === 0) this.pushSubscriptionsByUser.delete(userId);
    else this.pushSubscriptionsByUser.set(userId, next);
    this.persistPushSubscriptions();
  }

  public getAdminPushSubscriptions(): Array<{
    endpoint: string;
    keys: { p256dh: string; auth: string };
    deviceLabel?: string;
    updatedAt: number;
  }> {
    return this.adminPushSubscriptions;
  }

  public saveAdminPushSubscription(sub: {
    endpoint: string;
    keys: { p256dh: string; auth: string };
    deviceLabel?: string;
  }): void {
    const filtered = this.adminPushSubscriptions.filter((s) => s.endpoint !== sub.endpoint);
    filtered.unshift({
      endpoint: sub.endpoint,
      keys: sub.keys,
      deviceLabel: sub.deviceLabel ? sub.deviceLabel.slice(0, 80) : 'Admin device',
      updatedAt: Date.now(),
    });
    this.adminPushSubscriptions = filtered.slice(0, 20);
    persistence.saveSetting('adminPushSubscriptions', this.adminPushSubscriptions);
  }

  public removeAdminPushSubscription(endpoint: string): void {
    const next = this.adminPushSubscriptions.filter((s) => s.endpoint !== endpoint);
    if (next.length === this.adminPushSubscriptions.length) return;
    this.adminPushSubscriptions = next;
    persistence.saveSetting('adminPushSubscriptions', this.adminPushSubscriptions);
  }

  private schedulePersistForensics(): void {
    if (this.forensicsPersistTimer) return;
    this.forensicsPersistTimer = setTimeout(() => {
      this.forensicsPersistTimer = null;
      const out: Record<string, UserForensicRecord[]> = {};
      for (const [uid, list] of this.userForensics.entries()) {
        if (this.accountsByUserId.has(uid) && list.length > 0) {
          out[uid] = list.slice(0, 40);
        }
      }
      persistence.saveSetting('userForensics', out);
    }, 1500);
  }

  public recordUserForensic(userId: string, record: Omit<UserForensicRecord, 'id'>): UserForensicRecord {
    const entry: UserForensicRecord = {
      ...record,
      id: this.makeSimpleId('frn'),
    };
    const prev = this.userForensics.get(userId) ?? [];
    this.userForensics.set(userId, [entry, ...prev].slice(0, 40));
    this.schedulePersistForensics();
    return entry;
  }

  public getUserForensics(userId: string): UserForensicSummary {
    const history = this.userForensics.get(userId) ?? [];
    return {
      latest: history[0],
      history,
    };
  }

  private getForensicSummaryFields(userId: string): {
    lastIp?: string;
    lastLocation?: string;
    lastDevice?: string;
    lastFingerprint?: string;
  } {
    const latest = this.userForensics.get(userId)?.[0];
    if (!latest) return {};
    const loc = [latest.city, latest.region, latest.postal].filter(Boolean).join(', ');
    const lastLocation = [loc, latest.country].filter(Boolean).join(' · ') || undefined;
    const lastDevice = [latest.os, latest.browser].filter(Boolean).join(' · ') || latest.deviceType || undefined;
    return {
      lastIp: latest.ip || undefined,
      lastLocation,
      lastDevice,
      lastFingerprint: latest.fingerprint || undefined,
    };
  }

  public getAllForensicRows(filterUserId?: string): AdminForensicExportRow[] {
    const rows: AdminForensicExportRow[] = [];
    const targetIds = filterUserId ? [filterUserId] : Array.from(this.userForensics.keys());
    for (const uid of targetIds) {
      const list = this.userForensics.get(uid);
      if (!list || list.length === 0) continue;
      const acc = this.accountsByUserId.get(uid);
      const username = acc?.username || acc?.fullName || uid;
      const safeNumber = acc?.safeNumber || '';
      for (const record of list) {
        rows.push({ userId: uid, username, safeNumber, record });
      }
    }
    rows.sort((a, b) => b.record.timestamp - a.record.timestamp);
    return rows;
  }

  public getForensicRiskStats(): {
    trackedUsers: number;
    totalEvents: number;
    sharedIpCount: number;
    sharedFingerprintCount: number;
    sharedIps: Array<{ ip: string; userIds: string[]; usernames: string[] }>;
    sharedFingerprints: Array<{ fingerprint: string; userIds: string[]; usernames: string[] }>;
  } {
    const ipUsers = new Map<string, Set<string>>();
    const fpUsers = new Map<string, Set<string>>();
    let totalEvents = 0;

    for (const [uid, list] of this.userForensics.entries()) {
      totalEvents += list.length;
      for (const rec of list) {
        const ip = (rec.ip || '').trim();
        if (ip && ip !== 'unknown' && ip !== '127.0.0.1' && ip !== '::1') {
          if (!ipUsers.has(ip)) ipUsers.set(ip, new Set());
          ipUsers.get(ip)!.add(uid);
        }
        const fp = (rec.fingerprint || '').trim();
        if (fp) {
          if (!fpUsers.has(fp)) fpUsers.set(fp, new Set());
          fpUsers.get(fp)!.add(uid);
        }
      }
    }

    const toUsername = (uid: string) => this.accountsByUserId.get(uid)?.username || uid;
    const sharedIps = Array.from(ipUsers.entries())
      .filter(([, users]) => users.size > 1)
      .map(([ip, users]) => {
        const userIds = Array.from(users);
        return { ip, userIds, usernames: userIds.map(toUsername) };
      })
      .sort((a, b) => b.userIds.length - a.userIds.length)
      .slice(0, 15);

    const sharedFingerprints = Array.from(fpUsers.entries())
      .filter(([, users]) => users.size > 1)
      .map(([fingerprint, users]) => {
        const userIds = Array.from(users);
        return { fingerprint, userIds, usernames: userIds.map(toUsername) };
      })
      .sort((a, b) => b.userIds.length - a.userIds.length)
      .slice(0, 15);

    return {
      trackedUsers: this.userForensics.size,
      totalEvents,
      sharedIpCount: sharedIps.length,
      sharedFingerprintCount: sharedFingerprints.length,
      sharedIps,
      sharedFingerprints,
    };
  }

  private persistUpgradeGiftCardsMeta(): void {
    const out: Record<
      string,
      { declaredTotalUsd?: number; creditedOverpaymentUsd?: number; giftCards?: GiftCardEntry[] }
    > = {};
    for (const r of this.upgradeRequests) {
      if (
        (r.giftCards && r.giftCards.length > 0) ||
        typeof r.declaredTotalUsd === 'number' ||
        typeof r.creditedOverpaymentUsd === 'number'
      ) {
        out[r.id] = {
          declaredTotalUsd: r.declaredTotalUsd,
          creditedOverpaymentUsd: r.creditedOverpaymentUsd,
          giftCards: r.giftCards,
        };
      }
    }
    persistence.saveSetting('upgradeGiftCards', out);
  }

  public reviewUpgradeGiftCard(params: {
    requestId: string;
    cardId: string;
    status: GiftCardReviewStatus;
    reviewerNote?: string;
  }): { ok: true; request: UpgradeRequest; card: GiftCardEntry } | { ok: false; error: string; statusCode: number } {
    const req = this.upgradeRequests.find((r) => r.id === params.requestId);
    if (!req) return { ok: false, error: 'Upgrade request not found.', statusCode: 404 };
    if (!req.giftCards || req.giftCards.length === 0) {
      return { ok: false, error: 'No individual gift cards found on this request.', statusCode: 400 };
    }
    const card = req.giftCards.find((c) => c.id === params.cardId);
    if (!card) return { ok: false, error: 'Gift card entry not found.', statusCode: 404 };

    card.status = params.status;
    const trimmedNote = typeof params.reviewerNote === 'string' ? params.reviewerNote.trim().slice(0, 180) : '';
    card.reviewerNote = trimmedNote || undefined;

    this.persistUpgradeGiftCardsMeta();
    this.addAudit(
      'subscription',
      params.status === 'rejected' ? 'warning' : 'info',
      'Admin',
      `Marked card ($${card.valueUsd} ${card.brand}) as ${params.status} for ${req.userName}.${trimmedNote ? ` Note: ${trimmedNote}` : ''}`,
      req.roomId || undefined
    );
    return { ok: true, request: req, card };
  }

  public resubmitUpgradeGiftCards(params: {
    requestId: string;
    userId: string;
    cards: unknown;
  }): { ok: true; request: UpgradeRequest; replacedCount: number } | { ok: false; error: string; statusCode: number } {
    const req = this.upgradeRequests.find((r) => r.id === params.requestId && r.userId === params.userId);
    if (!req) return { ok: false, error: 'Upgrade request not found.', statusCode: 404 };
    if (!req.giftCards || req.giftCards.length === 0) {
      return { ok: false, error: 'This payment does not support card resubmission.', statusCode: 400 };
    }
    if (!Array.isArray(params.cards) || params.cards.length === 0) {
      return { ok: false, error: 'Please upload at least one replacement card.', statusCode: 400 };
    }

    const SAFE_PROOF_IMAGE_RE = /^data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+/=]+$/;
    const MAX_PROOF_IMAGE_CHARS = 1_400_000;
    const validateImg = (raw: unknown): string | null => {
      if (typeof raw !== 'string') return null;
      const trimmed = raw.trim();
      if (!trimmed || trimmed.length > MAX_PROOF_IMAGE_CHARS) return null;
      return SAFE_PROOF_IMAGE_RE.test(trimmed) ? trimmed : null;
    };

    let replacedCount = 0;
    const updatedCards = req.giftCards.map((c) => ({ ...c }));

    for (const rawItem of params.cards) {
      if (!rawItem || typeof rawItem !== 'object') continue;
      const item = rawItem as Record<string, unknown>;
      const targetId = typeof item.id === 'string' ? item.id.trim() : '';
      const idx = updatedCards.findIndex((c) => c.id === targetId);
      if (idx === -1) continue;
      const existing = updatedCards[idx];
      if (existing.status !== 'rejected' && req.status !== 'declined') {
        continue;
      }
      const brand = typeof item.brand === 'string' ? item.brand.trim().toLowerCase() : existing.brand;
      if (!GIFT_CARD_BRAND_IDS.has(brand as GiftCardBrand)) {
        return { ok: false, error: 'Choose a valid gift card brand (Apple, Razer Gold, or Steam).', statusCode: 400 };
      }
      const valueUsd = Number(item.valueUsd);
      if (!Number.isFinite(valueUsd) || valueUsd < 5 || valueUsd > 5000) {
        return { ok: false, error: 'Each card value must be between $5 and $5,000.', statusCode: 400 };
      }
      const front = validateImg(item.cardFrontImage);
      const back = validateImg(item.cardBackImage);
      const receipt = validateImg(item.receiptImage);
      if (!front || !back || !receipt) {
        return { ok: false, error: 'Please attach clear Front, Back, and Receipt photos for each replaced card.', statusCode: 400 };
      }
      updatedCards[idx] = {
        ...existing,
        brand: brand as GiftCardBrand,
        valueUsd: Math.round(valueUsd * 100) / 100,
        cardFrontImage: front,
        cardBackImage: back,
        receiptImage: receipt,
        status: 'pending',
        reviewerNote: undefined,
      };
      replacedCount += 1;
    }

    if (replacedCount === 0) {
      return { ok: false, error: 'No rejected cards matched for resubmission.', statusCode: 400 };
    }

    const batch = computeGiftCardBatchSummary(updatedCards, req.quotedTotalUsd);
    if (!batch.meetsTotal) {
      return {
        ok: false,
        error: `Replacement card total ($${batch.totalDeclaredUsd}) is below the required $${req.quotedTotalUsd}.`,
        statusCode: 400,
      };
    }

    req.giftCards = updatedCards;
    req.declaredTotalUsd = batch.totalDeclaredUsd;
    req.giftCardBrand = updatedCards[0].brand;
    req.cardFrontImage = updatedCards[0].cardFrontImage;
    req.cardBackImage = updatedCards[0].cardBackImage;
    req.receiptImage = updatedCards[0].receiptImage;
    req.status = 'pending';
    req.resolvedAt = undefined;

    persistence.saveUpgradeRequest(req);
    this.persistUpgradeGiftCardsMeta();
    this.addAudit(
      'subscription',
      'info',
      req.userName,
      `Resubmitted ${replacedCount} replacement gift card${replacedCount === 1 ? '' : 's'} ($${batch.totalDeclaredUsd} total) for ${this.plans[req.requestedPlan]?.name || req.requestedPlan}.`,
      req.roomId || undefined
    );
    return { ok: true, request: req, replacedCount };
  }

  public removeConversationFromAllUsers(roomId: string): void {
    for (const userMap of this.conversationsByUserId.values()) {
      userMap.delete(roomId);
    }
  }

  public adminResetAllDailyQuotas(): void {
    this.userDailyQuota.clear();
    this.userStrikes.clear();
    this.userSendHistory.clear();
    this.addAudit('rate_limit', 'info', 'Admin', 'Reset daily message quotas and strike counts for all users.');
  }

  public adminDeleteUpgradeRequest(id: string): boolean {
    const idx = this.upgradeRequests.findIndex((r) => r.id === id);
    if (idx < 0) return false;
    this.upgradeRequests.splice(idx, 1);
    this.addAudit('subscription', 'info', 'Admin', `Deleted upgrade request ${id}.`);
    return true;
  }

  public adminClearResolvedUpgrades(): number {
    const before = this.upgradeRequests.length;
    this.upgradeRequests = this.upgradeRequests.filter((r) => r.status === 'pending');
    const removed = before - this.upgradeRequests.length;
    this.addAudit('subscription', 'info', 'Admin', `Cleared ${removed} resolved upgrade request(s).`);
    return removed;
  }

  public adminClearAuditLog(): void {
    this.auditLog = [];
  }

  public adminRevokeOtherAdminSessions(currentToken: string): number {
    let removed = 0;
    for (const token of Array.from(this.adminSessions.keys())) {
      if (token !== currentToken) {
        this.adminSessions.delete(token);
        removed += 1;
      }
    }
    this.addAudit('auth', 'warning', 'Admin', `Revoked ${removed} other admin session(s).`);
    return removed;
  }

  public adminChangeClaimedPassword(newPassword: unknown): { ok: true } | { ok: false; error: string } {
    if (this.getEnvAdminPasscode().length > 0) {
      return { ok: false, error: 'Admin password is managed by ADMIN_PASSCODE in your environment settings.' };
    }
    const pw = typeof newPassword === 'string' ? newPassword : '';
    if (pw.length < 8 || pw.length > 128) {
      return { ok: false, error: 'New admin password must be 8 to 128 characters.' };
    }
    this.claimedAdminCredential = hashPassword(pw);
    this.addAudit('auth', 'warning', 'Admin', 'Updated admin console password.');
    return { ok: true };
  }

  private pruneMessageTimestamps(): void {
    const cutoff = Date.now() - 60_000;
    while (this.messageTimestamps.length > 0 && this.messageTimestamps[0] < cutoff) {
      this.messageTimestamps.shift();
    }
  }

  // --- Rate Limit & Filter Checks ---
  public isUserBanned(userId: string): BanEntry | undefined {
    return this.bans.get(userId);
  }

  public isUserRestricted(userId: string): boolean {
    return this.restrictedUsers.has(userId);
  }

  public setUserRestricted(userId: string, restricted: boolean): void {
    if (restricted) this.restrictedUsers.add(userId);
    else this.restrictedUsers.delete(userId);
    const account = this.accountsByUserId.get(userId);
    if (account) {
      account.restricted = restricted;
      account.updatedAt = Date.now();
      persistence.saveAccount(account);
    }
    for (const room of this.rooms.values()) {
      const m = room.members.get(userId);
      if (m) m.restrictedFromMessaging = restricted;
    }
  }

  public checkSendAllowed(
    room: InternalRoom,
    member: RoomMember,
    kind: 'text' | 'image' | 'audio' | 'video' | 'file' | 'like',
    text: string,
    imageData?: string,
    mediaPayload?: { audioData?: string; videoData?: string; fileData?: string }
  ):
    | { ok: true; finalText: string; moderated: boolean }
    | {
        ok: false;
        code: 'LOCKED' | 'RESTRICTED' | 'MUTED' | 'RATE_LIMIT' | 'SLOW_MODE' | 'QUOTA' | 'PLAN_FEATURE' | 'BLOCKED_WORD' | 'INVALID' | 'IMAGES_DISABLED' | 'BLOCKED';
        error: string;
        retryAfterMs?: number;
        requiredPlan?: PlanId;
      } {
    const now = Date.now();

    if (room.locked) {
      return { ok: false, code: 'LOCKED', error: 'Sending is paused for this chat.' };
    }

    if (this.isUserRestricted(member.id)) {
      return {
        ok: false,
        code: 'RESTRICTED',
        error: 'Messaging is currently unavailable for your account.',
      };
    }

    if (room.kind === 'direct') {
      const pair = getDirectNumbersFromId(room.id);
      if (pair) {
        const senderNum = this.accountsByUserId.get(member.id)?.safeNumber;
        const otherNum = pair[0] === senderNum ? pair[1] : pair[0];
        const otherId = otherNum ? this.userIdBySafeNumber.get(otherNum) : undefined;
        if (otherId && this.isBlockedBy(otherId, member.id)) {
          return { ok: false, code: 'BLOCKED', error: 'Unable to send message to this contact.' };
        }
        if (otherId && this.isBlockedBy(member.id, otherId)) {
          return { ok: false, code: 'BLOCKED', error: 'Unblock this contact to send messages.' };
        }
      }
    }

    if (member.mutedUntil && member.mutedUntil > now) {
      const remaining = member.mutedUntil - now;
      const secs = Math.ceil(remaining / 1000);
      return {
        ok: false,
        code: 'MUTED',
        error: `You are muted for ${secs}s.`,
        retryAfterMs: remaining,
      };
    }

    const plan = this.getEffectivePlan(room.id, member.id);
    const sponsor = this.getRoomSponsor(room);
    const replyUnlockedByPaidPeer =
      this.settings.allowFreeReplyToPaid &&
      sponsor.paidUserHasMessaged &&
      sponsor.sponsorUserId !== member.id;

    // Daily message quota (bypassed for Free users replying after a paid user messaged them in this room)
    const usedToday = this.getDailyCount(member.id);
    if (!replyUnlockedByPaidPeer && plan.dailyMessageLimit > 0 && usedToday >= plan.dailyMessageLimit) {
      this.rateLimitHitsCount += 1;
      member.rateLimitHits += 1;
      return {
        ok: false,
        code: 'QUOTA',
        error: `Daily limit reached (${plan.dailyMessageLimit} messages on ${plan.name}). Upgrade to keep texting.`,
        requiredPlan: plan.id === 'free' ? 'pro' : 'business',
      };
    }

    // Slow-mode check
    if (this.rateLimits.slowModeSeconds > 0) {
      const lastSent = this.userLastSendAt.get(member.id) ?? 0;
      const cooldownMs = this.rateLimits.slowModeSeconds * 1000;
      if (now - lastSent < cooldownMs) {
        const waitMs = cooldownMs - (now - lastSent);
        this.rateLimitHitsCount += 1;
        member.rateLimitHits += 1;
        return {
          ok: false,
          code: 'SLOW_MODE',
          error: `Slow mode active. Please wait ${Math.ceil(waitMs / 1000)}s.`,
          retryAfterMs: waitMs,
        };
      }
    }

    // Sliding-window rate limit
    const windowMs = Math.max(1, this.rateLimits.windowSeconds) * 1000;
    const maxAllowed = Math.max(1, Math.round(this.rateLimits.maxMessagesPerWindow * plan.rateLimitMultiplier));
    const history = (this.userSendHistory.get(member.id) ?? []).filter((t) => now - t < windowMs);
    if (history.length >= maxAllowed) {
      this.rateLimitHitsCount += 1;
      member.rateLimitHits += 1;
      const strikes = (this.userStrikes.get(member.id) ?? 0) + 1;
      this.userStrikes.set(member.id, strikes);
      this.userSendHistory.set(member.id, history);

      if (this.rateLimits.autoMuteStrikes > 0 && strikes >= this.rateLimits.autoMuteStrikes) {
        const muteMs = Math.max(1, this.rateLimits.autoMuteMinutes) * 60_000;
        member.mutedUntil = now + muteMs;
        this.userStrikes.set(member.id, 0);
        this.addAudit(
          'moderation',
          'warning',
          'Auto Moderator',
          `Muted ${member.name} in ${room.id} for ${this.rateLimits.autoMuteMinutes} min after repeated limit warnings.`,
          room.id
        );
        return {
          ok: false,
          code: 'MUTED',
          error: `Too many rapid messages. Muted for ${this.rateLimits.autoMuteMinutes} minute(s).`,
          retryAfterMs: muteMs,
        };
      }

      const oldest = history[0];
      const waitMs = Math.max(500, windowMs - (now - oldest));
      this.addAudit(
        'rate_limit',
        'warning',
        'Rate Limiter',
        `${member.name} hit rate limit (${maxAllowed}/${this.rateLimits.windowSeconds}s) in ${room.id}.`,
        room.id
      );
      return {
        ok: false,
        code: 'RATE_LIMIT',
        error: `Slow down. Limit is ${maxAllowed} messages every ${this.rateLimits.windowSeconds}s.`,
        retryAfterMs: waitMs,
      };
    }

    // Image checks (unsubscribed users may send images; they appear blurred until upgraded)
    if (kind === 'image') {
      if (!this.settings.imageUploadsEnabled) {
        return { ok: false, code: 'IMAGES_DISABLED', error: 'Photo sharing is paused right now.' };
      }
      if (!isValidImageDataUrl(imageData, this.rateLimits.maxImageKB)) {
        return {
          ok: false,
          code: 'INVALID',
          error: `Photo is invalid or larger than ${this.rateLimits.maxImageKB} KB.`,
        };
      }
    }

    if (kind === 'audio') {
      const aud = mediaPayload?.audioData ?? '';
      if (!aud || !/^data:audio\/[a-z0-9.+-]+;base64,/i.test(aud) || aud.length > 2_200_000) {
        return { ok: false, code: 'INVALID', error: 'Voice note is invalid or too large (max ~1.5 MB).' };
      }
    }

    if (kind === 'video') {
      const vid = mediaPayload?.videoData ?? '';
      if (!vid || !/^data:video\/(mp4|webm|quicktime|x-m4v);base64,/i.test(vid) || vid.length > 4_400_000) {
        return { ok: false, code: 'INVALID', error: 'Short video must be MP4, WebM, or MOV and under 3 MB.' };
      }
    }

    if (kind === 'file') {
      const fd = mediaPayload?.fileData ?? '';
      if (!fd || !/^data:(application\/pdf|text\/plain|application\/msword|application\/vnd\.openxmlformats-officedocument\.wordprocessingml\.document);base64,/i.test(fd) || fd.length > 2_400_000) {
        return { ok: false, code: 'INVALID', error: 'Supported documents: PDF, TXT, DOC, or DOCX (max 1.5 MB).' };
      }
    }

    // Text validation & word filter
    let finalText = text;
    let moderated = false;
    if (kind === 'text') {
      if (!finalText) {
        return { ok: false, code: 'INVALID', error: 'Message cannot be empty.' };
      }
      if (finalText.length > this.rateLimits.maxMessageLength) {
        return {
          ok: false,
          code: 'INVALID',
          error: `Message exceeds max length (${this.rateLimits.maxMessageLength} characters).`,
        };
      }
      if (this.rateLimits.wordFilterEnabled && this.rateLimits.blockedWords.length > 0) {
        const lower = finalText.toLowerCase();
        const hit = this.rateLimits.blockedWords.find((w) => w && lower.includes(w.toLowerCase()));
        if (hit) {
          this.blockedMessagesCount += 1;
          if (this.rateLimits.wordFilterMode === 'block') {
            this.addAudit(
              'moderation',
              'warning',
              'Word Filter',
              `Blocked message from ${member.name} in ${room.id} (matched filter).`,
              room.id
            );
            return {
              ok: false,
              code: 'BLOCKED_WORD',
              error: 'Your message was blocked by the room safety filter.',
            };
          }
          for (const word of this.rateLimits.blockedWords) {
            if (!word) continue;
            const regex = new RegExp(escapeRegExp(word), 'gi');
            finalText = finalText.replace(regex, (match) => '*'.repeat(match.length));
          }
          moderated = true;
          this.addAudit('moderation', 'info', 'Word Filter', `Masked filtered word from ${member.name} in ${room.id}.`, room.id);
        }
      }
    }

    // Record successful send timestamp
    history.push(now);
    this.userSendHistory.set(member.id, history);
    this.userLastSendAt.set(member.id, now);
    this.incrementDailyCount(member.id);
    member.messagesSentToday = this.getDailyCount(member.id);

    return { ok: true, finalText, moderated };
  }

  // --- Audit & Config Builders ---
  public addAudit(
    category: AuditEntry['category'],
    severity: AuditSeverity,
    actor: string,
    summary: string,
    roomId?: string
  ): AuditEntry {
    const entry: AuditEntry = {
      id: makeId('aud'),
      timestamp: Date.now(),
      category,
      severity,
      actor,
      summary,
      roomId,
    };
    this.auditLog.unshift(entry);
    if (this.auditLog.length > MAX_AUDIT_ENTRIES) {
      this.auditLog.length = MAX_AUDIT_ENTRIES;
    }
    this.scheduleAuditPersist();
    return entry;
  }

  private auditPersistTimer: ReturnType<typeof setTimeout> | null = null;

  private scheduleAuditPersist(): void {
    if (this.auditPersistTimer) return;
    this.auditPersistTimer = setTimeout(() => {
      this.auditPersistTimer = null;
      persistence.saveSetting('auditLog', this.auditLog.slice(0, MAX_AUDIT_ENTRIES));
    }, 2500);
  }

  public getPublicConfig(): PublicAppConfig {
    return {
      plans: [this.plans.free, this.plans.pro, this.plans.business],
      paymentMethods: this.paymentMethods.filter((pm) => pm.enabled).map((pm) => ({ ...pm })),
      cryptoExchangeGuides: this.cryptoExchangeGuides
        .filter((g) => g.enabled)
        .map((g) => ({
          ...g,
          allowedRegions: g.allowedRegions ? [...g.allowedRegions] : undefined,
          allowedCountries: g.allowedCountries ? [...g.allowedCountries] : undefined,
        })),
      themes: THEME_PRESETS,
      settings: { ...this.settings },
      rateLimits: {
        windowSeconds: this.rateLimits.windowSeconds,
        maxMessagesPerWindow: this.rateLimits.maxMessagesPerWindow,
        slowModeSeconds: this.rateLimits.slowModeSeconds,
        maxMessageLength: this.rateLimits.maxMessageLength,
        maxImageKB: this.rateLimits.maxImageKB,
        maxMembersPerRoom: this.rateLimits.maxMembersPerRoom,
        maxGroupMembers: this.rateLimits.maxGroupMembers,
      },
      broadcast: this.broadcast && this.broadcast.targetRoomId === null ? this.broadcast : null,
    };
  }

  public getAdminSnapshot(): AdminSnapshot {
    this.pruneMessageTimestamps();
    this.pruneAdminSessions();
    const rooms: AdminRoomSummary[] = [];
    const users: RoomMember[] = [];
    const onlineUserIds = new Set<string>();
    const mutedUntilByUser = new Map<string, number>();

    let directConversations = 0;
    let groupConversations = 0;

    for (const room of this.rooms.values()) {
      if (room.kind === 'group') groupConversations += 1;
      else directConversations += 1;

      const members = Array.from(room.members.values()).map((m) => {
        const planId = this.getUserPlanId(m.id);
        const acc = this.accountsByUserId.get(m.id);
        if (m.online) onlineUserIds.add(m.id);
        if (m.mutedUntil && m.mutedUntil > Date.now()) {
          mutedUntilByUser.set(m.id, Math.max(mutedUntilByUser.get(m.id) ?? 0, m.mutedUntil));
        }
        return {
          ...m,
          safeNumber: acc?.safeNumber ?? m.safeNumber,
          planId,
          isSubscribed: planId !== 'free',
          restrictedFromMessaging: this.isUserRestricted(m.id),
          messagesSentToday: this.getDailyCount(m.id),
        };
      });
      const onlineCount = members.filter((m) => m.online).length;
      const totalMembers = room.kind === 'group' ? Math.max(room.memberIds.size, members.length) : Math.max(2, members.length);

      let displayTitle = room.title;
      if (room.kind === 'direct' && !displayTitle) {
        const pair = getDirectNumbersFromId(room.id);
        if (pair) {
          const uA = this.userIdBySafeNumber.get(pair[0]);
          const uB = this.userIdBySafeNumber.get(pair[1]);
          const nA = uA ? this.accountsByUserId.get(uA)?.username : pair[0];
          const nB = uB ? this.accountsByUserId.get(uB)?.username : pair[1];
          displayTitle = `${nA ?? pair[0]} ↔ ${nB ?? pair[1]}`;
        }
      }

      rooms.push({
        id: room.id,
        kind: room.kind,
        title: displayTitle || undefined,
        description: room.description || undefined,
        creatorId: room.creatorId || undefined,
        inviteToken: room.kind === 'group' ? (room.inviteToken ?? undefined) : undefined,
        inviteEnabled: room.kind === 'group' ? room.inviteEnabled : undefined,
        memberIds: room.kind === 'group' ? Array.from(room.memberIds) : undefined,
        theme: room.theme,
        locked: room.locked,
        announcementOnly: room.kind === 'group' ? this.getRoomPolicy(room.id).announcementOnly : false,
        defaultMessageTimer: this.getEffectiveRoomTimer(room.id),
        planId: room.planId,
        onlineCount,
        totalMembers,
        messageCount: room.messages.length,
        createdAt: room.createdAt,
        lastActivityAt: room.lastActivityAt,
        members,
      });
      users.push(...members);
    }

    const riskStats = this.getForensicRiskStats();
    const ipPeersByUser = new Map<string, Set<string>>();
    const fpPeersByUser = new Map<string, Set<string>>();
    for (const entry of riskStats.sharedIps) {
      for (const uid of entry.userIds) {
        if (!ipPeersByUser.has(uid)) ipPeersByUser.set(uid, new Set());
        for (const other of entry.userIds) {
          if (other !== uid) ipPeersByUser.get(uid)!.add(other);
        }
      }
    }
    for (const entry of riskStats.sharedFingerprints) {
      for (const uid of entry.userIds) {
        if (!fpPeersByUser.has(uid)) fpPeersByUser.set(uid, new Set());
        for (const other of entry.userIds) {
          if (other !== uid) fpPeersByUser.get(uid)!.add(other);
        }
      }
    }

    const accounts: AdminAccountSummary[] = Array.from(this.accountsByUserId.values()).map((acc) => {
      const ban = this.bans.get(acc.userId);
      const risk = computeForensicRiskScore({
        sharedIpPeers: ipPeersByUser.get(acc.userId)?.size ?? 0,
        sharedFingerprintPeers: fpPeersByUser.get(acc.userId)?.size ?? 0,
      });
      return {
        userId: acc.userId,
        fullName: acc.fullName,
        username: acc.username,
        safeNumber: acc.safeNumber,
        country: acc.country,
        town: acc.town,
        dateOfBirth: acc.dateOfBirth,
        about: acc.about,
        avatarColor: acc.avatarColor,
        avatarUrl: acc.avatarUrl || '',
        planId: this.getUserPlanId(acc.userId),
        restricted: this.isUserRestricted(acc.userId),
        cameraObsEnabled: this.getUserFeatureFlags(acc.userId).cameraObsEnabled,
        uploadedVideoEnabled: this.getUserFeatureFlags(acc.userId).uploadedVideoEnabled,
        resolutionToggleEnabled: this.getUserFeatureFlags(acc.userId).resolutionToggleEnabled,
        idleTimeoutMinutes: this.getUserIdleTimeoutMinutes(acc.userId),
        mutedUntil: mutedUntilByUser.get(acc.userId) ?? null,
        banned: Boolean(ban),
        banReason: ban?.reason,
        online: onlineUserIds.has(acc.userId),
        lastSeenAt: onlineUserIds.has(acc.userId) ? Date.now() : this.getUserLastSeen(acc.userId),
        messagesSentToday: this.getDailyCount(acc.userId),
        conversationCount: this.getUserConversations(acc.userId).length,
        createdAt: acc.createdAt,
        updatedAt: acc.updatedAt,
        creditBalanceUsd: this.getUserCreditBalance(acc.userId),
        riskScore: risk.score,
        riskLevel: risk.level,
        riskReasons: risk.reasons,
        ...this.getForensicSummaryFields(acc.userId),
      };
    });

    rooms.sort((a, b) => b.lastActivityAt - a.lastActivityAt);
    users.sort((a, b) => Number(b.online) - Number(a.online) || b.joinedAt - a.joinedAt);
    accounts.sort((a, b) => Number(b.online) - Number(a.online) || b.createdAt - a.createdAt);

    const kpis: AdminKPIs = {
      activeRooms: this.rooms.size,
      directConversations,
      groupConversations,
      totalAccounts: this.accountsByUserId.size,
      connectedUsers: onlineUserIds.size,
      activeSessions: this.userSessions.size,
      messagesPerMinute: this.messageTimestamps.length,
      totalMessages: this.totalMessagesCount,
      rateLimitHits: this.rateLimitHitsCount,
      blockedMessages: this.blockedMessagesCount,
      pendingUpgrades: this.upgradeRequests.filter((r) => r.status === 'pending').length,
      activeBans: this.bans.size,
    };

    // Build 7-day message activity series for overview chart
    const dayBuckets = new Map<string, { date: string; label: string; messages: number }>();
    const weekdayFmt = new Intl.DateTimeFormat('en-US', { weekday: 'short' });
    const nowDay = new Date();
    nowDay.setHours(0, 0, 0, 0);
    for (let i = 6; i >= 0; i--) {
      const d = new Date(nowDay.getTime() - i * 86_400_000);
      const key = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
      dayBuckets.set(key, { date: key, label: weekdayFmt.format(d), messages: 0 });
    }
    for (const room of this.rooms.values()) {
      for (const msg of room.messages) {
        if (msg.kind === 'system' || msg.deleted) continue;
        const d = new Date(msg.createdAt);
        const key = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
        const bucket = dayBuckets.get(key);
        if (bucket) bucket.messages += 1;
      }
    }
    const dailyActivity = Array.from(dayBuckets.values());

    return {
      kpis,
      rooms,
      accounts,
      users,
      plans: {
        free: { ...this.plans.free },
        pro: { ...this.plans.pro },
        business: { ...this.plans.business },
      },
      paymentMethods: this.paymentMethods.map((pm) => ({ ...pm })),
      cryptoExchangeGuides: this.cryptoExchangeGuides.map((g) => ({
        ...g,
        allowedRegions: g.allowedRegions ? [...g.allowedRegions] : undefined,
        allowedCountries: g.allowedCountries ? [...g.allowedCountries] : undefined,
      })),
      unreadSupportCount: this.getUnreadSupportCount(),
      rateLimits: {
        ...this.rateLimits,
        blockedWords: [...this.rateLimits.blockedWords],
      },
      settings: { ...this.settings },
      upgradeRequests: this.upgradeRequests.slice(0, 100),
      bans: Array.from(this.bans.values()),
      broadcast: this.broadcast ? { ...this.broadcast } : null,
      auditLog: this.auditLog.slice(0, 200),
      spamReports: this.spamReports.slice(0, 200),
      authMode: this.getAuthStatus().mode,
      activeAdminSessions: this.adminSessions.size,
      dailyActivity,
    };
  }

  public createUpgradeRequest(params: {
    userId: string;
    userName: string;
    roomId: string;
    requestedPlan: PlanId;
    durationMonths: BillingDurationMonths;
    paymentMethodId: string;
    proofCode: string;
    giftCardBrand?: unknown;
    giftCards?: unknown;
    cardFrontImage?: unknown;
    cardBackImage?: unknown;
    receiptImage?: unknown;
    giftCardPolicyAccepted?: unknown;
    note: string;
  }): { ok: true; request: UpgradeRequest } | { ok: false; error: string } {
    const method = this.paymentMethods.find((pm) => pm.id === params.paymentMethodId && pm.enabled);
    if (!method) {
      return { ok: false, error: 'Selected payment method is not currently available.' };
    }

    const plan = this.plans[params.requestedPlan];
    const durationMonths: BillingDurationMonths =
      params.durationMonths === 6 || params.durationMonths === 12 ? params.durationMonths : 3;
    const quote = getPlanTermQuote(plan, durationMonths);
    const quotedTotalUsd = Math.max(MIN_SUBSCRIPTION_TOTAL, quote.total);

    const SAFE_PROOF_IMAGE_RE = /^data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+/=]+$/;
    const MAX_PROOF_IMAGE_CHARS = 1_400_000;
    const validateProofImage = (raw: unknown): string | null => {
      if (typeof raw !== 'string') return null;
      const trimmed = raw.trim();
      if (!trimmed || trimmed.length > MAX_PROOF_IMAGE_CHARS) return null;
      if (!SAFE_PROOF_IMAGE_RE.test(trimmed)) return null;
      return trimmed;
    };

    let cleanProof = sanitizeText(params.proofCode, 200);
    let giftCardBrand: GiftCardBrand | undefined;
    let giftCards: GiftCardEntry[] | undefined;
    let declaredTotalUsd: number | undefined;
    let cardFrontImage: string | undefined;
    let cardBackImage: string | undefined;
    let receiptImage: string | undefined;
    let giftCardPolicyAccepted = false;

    if (method.type === 'gift_card') {
      if (params.giftCardPolicyAccepted !== true) {
        return {
          ok: false,
          error: 'Please confirm that the card(s) are brand new, unused, and purchased within the last 12 hours.',
        };
      }

      if (Array.isArray(params.giftCards) && params.giftCards.length > 0) {
        if (params.giftCards.length > MAX_GIFT_CARDS_PER_REQUEST) {
          return { ok: false, error: `You can combine up to ${MAX_GIFT_CARDS_PER_REQUEST} gift cards per payment.` };
        }
        const validated: GiftCardEntry[] = [];
        for (let i = 0; i < params.giftCards.length; i += 1) {
          const rawCard = params.giftCards[i] as Record<string, unknown> | null;
          if (!rawCard || typeof rawCard !== 'object') {
            return { ok: false, error: `Card #${i + 1} is invalid.` };
          }
          const brandCandidate = typeof rawCard.brand === 'string' ? rawCard.brand.trim() : '';
          if (!GIFT_CARD_BRAND_IDS.has(brandCandidate as GiftCardBrand)) {
            return { ok: false, error: `Select Apple, Razer Gold, or Steam for card #${i + 1}.` };
          }
          const rawVal = Number(rawCard.valueUsd);
          if (!Number.isFinite(rawVal) || rawVal < 5 || rawVal > 5000) {
            return { ok: false, error: `Enter a valid dollar value ($5–$5,000) for card #${i + 1}.` };
          }
          const front = validateProofImage(rawCard.cardFrontImage);
          const back = validateProofImage(rawCard.cardBackImage);
          const receipt = validateProofImage(rawCard.receiptImage);
          if (!front) return { ok: false, error: `Add a clear front photo for card #${i + 1}.` };
          if (!back) return { ok: false, error: `Add a clear back photo for card #${i + 1}.` };
          if (!receipt) return { ok: false, error: `Add the purchase receipt photo for card #${i + 1}.` };
          validated.push({
            id: makeId('gc'),
            brand: brandCandidate as GiftCardBrand,
            valueUsd: Math.round(rawVal * 100) / 100,
            cardFrontImage: front,
            cardBackImage: back,
            receiptImage: receipt,
          });
        }
        const summary = computeGiftCardBatchSummary(validated, quotedTotalUsd);
        if (!summary.meetsTotal) {
          return {
            ok: false,
            error: `Declared cards total $${summary.totalDeclaredUsd}, which is $${summary.remainingUsd} short of the $${quotedTotalUsd} plan total. Add another card to cover the balance.`,
          };
        }
        giftCards = validated;
        declaredTotalUsd = summary.totalDeclaredUsd;
        giftCardBrand = validated[0].brand;
        cardFrontImage = validated[0].cardFrontImage;
        cardBackImage = validated[0].cardBackImage;
        receiptImage = validated[0].receiptImage;
        giftCardPolicyAccepted = true;
        cleanProof = '';
      } else {
        // Backwards-compatible single-card submission
        const candidateBrand = typeof params.giftCardBrand === 'string' ? params.giftCardBrand.trim() : '';
        if (!GIFT_CARD_BRAND_IDS.has(candidateBrand as GiftCardBrand)) {
          return { ok: false, error: 'Please select Apple, Razer Gold, or Steam Gift Card.' };
        }
        giftCardBrand = candidateBrand as GiftCardBrand;

        const front = validateProofImage(params.cardFrontImage);
        const back = validateProofImage(params.cardBackImage);
        const receipt = validateProofImage(params.receiptImage);
        if (!front) {
          return { ok: false, error: 'Please scan or upload a clear photo of the card front.' };
        }
        if (!back) {
          return { ok: false, error: 'Please scan or upload a clear photo of the card back showing the code.' };
        }
        if (!receipt) {
          return { ok: false, error: 'Please scan or upload a clear photo of the purchase receipt (within 12 hours).' };
        }
        cardFrontImage = front;
        cardBackImage = back;
        receiptImage = receipt;
        giftCardPolicyAccepted = true;
        cleanProof = '';
      }
    } else if (method.requiresProofCode && !cleanProof) {
      return { ok: false, error: `Please enter your ${method.proofLabel}.` };
    }

    const req: UpgradeRequest = {
      id: makeId('upg'),
      userId: params.userId,
      userName: sanitizeText(params.userName, 40) || 'Guest',
      roomId: normalizeRoomCode(params.roomId),
      currentPlan: this.getUserPlanId(params.userId),
      requestedPlan: params.requestedPlan,
      durationMonths,
      quotedTotalUsd,
      declaredTotalUsd,
      paymentMethodId: method.id,
      paymentMethodLabel: method.label,
      paymentMethodType: method.type,
      proofCode: cleanProof,
      giftCardBrand,
      giftCards,
      cardFrontImage,
      cardBackImage,
      receiptImage,
      giftCardPolicyAccepted,
      note: sanitizeText(params.note, 240),
      status: 'pending',
      createdAt: Date.now(),
    };
    this.upgradeRequests.unshift(req);
    if (this.upgradeRequests.length > 100) this.upgradeRequests.length = 100;
    persistence.saveUpgradeRequest(req);
    if (giftCards && giftCards.length > 0) {
      this.persistUpgradeGiftCardsMeta();
    }
    // Never write raw gift card codes, images, or TX proofs into the general audit log
    const brandNote = giftCards?.length
      ? ` (${giftCards.length} gift card${giftCards.length === 1 ? '' : 's'}, $${declaredTotalUsd} declared)`
      : giftCardBrand
      ? ` (${giftCardBrand === 'razer_gold' ? 'Razer Gold' : giftCardBrand === 'apple' ? 'Apple' : 'Steam'} scan + receipt)`
      : '';
    this.addAudit(
      'subscription',
      'info',
      req.userName,
      `Submitted ${plan.name} (${durationMonths} mo, $${quotedTotalUsd}) payment via ${method.label}${brandNote}${req.roomId ? ` (chat ${req.roomId})` : ''}.`,
      req.roomId || undefined
    );
    return { ok: true, request: req };
  }

  public makeSystemMessage(roomId: string, text: string): ChatMessage {
    return {
      id: makeId('sys'),
      roomId,
      senderId: 'system-admin',
      senderName: 'SafeChat Admin',
      senderColor: '#0F172A',
      senderPlan: 'business',
      kind: 'system',
      text,
      reactions: {},
      createdAt: Date.now(),
    };
  }

  public makeMessageId(): string {
    return makeId('msg');
  }

  public makeSimpleId(prefix: string): string {
    return makeId(prefix);
  }
}

export const store = new SafeChatStore();
