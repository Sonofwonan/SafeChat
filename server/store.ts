import crypto from 'node:crypto';
import type {
  AdminKPIs,
  AdminRoomSummary,
  AdminSnapshot,
  AuditEntry,
  AuditSeverity,
  BanEntry,
  BroadcastBanner,
  ChatMessage,
  ConversationItem,
  GlobalSettings,
  PaymentMethodConfig,
  PlanId,
  PublicAppConfig,
  PublicUserProfile,
  RateLimitConfig,
  RoomMember,
  RoomPublicState,
  SubscriptionPlan,
  ThemeId,
  UpgradeRequest,
  UserProfile,
} from '../shared/types.ts';
import {
  AVATAR_COLORS,
  MIN_SUBSCRIPTION_TOTAL,
  THEME_PRESETS,
  getPlanTermQuote,
  normalizeSafeNumber,
} from '../shared/types.ts';
import type { BillingDurationMonths } from '../shared/types.ts';
import { persistence } from './persistence.ts';
import type { StoredAccountRecord } from './persistence.ts';

export interface InternalRoom {
  id: string;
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
const USER_SESSION_TTL_MS = 7 * 24 * 60 * 60 * 1000;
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
    priceMonthly: 28,
    listPriceMonthly: 32,
    termPrices: { 3: 84, 6: 156, 12: 276 },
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
    priceMonthly: 40,
    listPriceMonthly: 48,
    termPrices: { 3: 120, 6: 216, 12: 384 },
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
  maxConcurrentRooms: 50,
  autoMuteStrikes: 4,
  autoMuteMinutes: 2,
  wordFilterEnabled: true,
  wordFilterMode: 'mask',
  blockedWords: ['spamlink', 'scam', 'phishing'],
};

export const DEFAULT_PAYMENT_METHODS: PaymentMethodConfig[] = [
  {
    id: 'btc',
    type: 'crypto',
    label: 'Bitcoin (BTC)',
    enabled: true,
    networkOrRegion: 'BTC Network',
    instructions: 'Configure your BTC wallet address in Admin → Subscriptions → Payment Methods.',
    requiresProofCode: true,
    proofLabel: 'Transaction Hash (TXID)',
  },
  {
    id: 'usdt-trc20',
    type: 'crypto',
    label: 'USDT (TRC20)',
    enabled: true,
    networkOrRegion: 'Tron (TRC20)',
    instructions: 'Configure your USDT TRC20 wallet address in Admin → Subscriptions → Payment Methods.',
    requiresProofCode: true,
    proofLabel: 'Transaction Hash (TXID)',
  },
  {
    id: 'gift-card',
    type: 'gift_card',
    label: 'Gift Cards',
    enabled: true,
    networkOrRegion: 'Apple · Amazon · Steam · Google Play',
    instructions: 'Accepted brands can be customized in Admin. Enter the card brand, value, and redemption code below.',
    requiresProofCode: true,
    proofLabel: 'Gift Card Brand & Redemption Code',
  },
  {
    id: 'bank-transfer',
    type: 'bank_transfer',
    label: 'Bank Transfer',
    enabled: true,
    networkOrRegion: 'Wire / Local Transfer',
    instructions: 'Configure your bank transfer details in Admin → Subscriptions → Payment Methods.',
    requiresProofCode: true,
    proofLabel: 'Transfer Reference Number',
  },
  {
    id: 'mobile-money',
    type: 'mobile_money',
    label: 'Mobile Money / Cash App',
    enabled: false,
    networkOrRegion: 'Cash App · Venmo · Mobile Wallet',
    instructions: 'Configure your wallet handle or phone tag in Admin → Subscriptions → Payment Methods.',
    requiresProofCode: true,
    proofLabel: 'Payment Tag or Receipt ID',
  },
];

export const DEFAULT_SETTINGS: GlobalSettings = {
  maintenanceMode: false,
  pauseNewRooms: false,
  allowGuestAccess: true,
  imageUploadsEnabled: true,
  showUpgradePrompts: true,
  showDualPhoneMode: false,
  requireRoomCode: false,
  allowFreeReplyToPaid: true,
  sponsorSharesFeatures: true,
  blurUnpaidContent: true,
  defaultTheme: 'messenger',
  upgradeHeadline: 'Unlock full private chat',
  upgradeSubtitle: 'Choose a plan starting from 3 months. Once one person subscribes, the other can reply and answer calls freely.',
  welcomeNotice: 'Private one on one chat with no account and no phone number.',
};

function makeId(prefix = 'id'): string {
  return `${prefix}_${crypto.randomBytes(6).toString('hex')}`;
}

export function normalizeRoomCode(raw: unknown): string {
  if (typeof raw !== 'string') return '';
  return raw
    .toUpperCase()
    .replace(/[^A-Z0-9-]/g, '')
    .slice(0, 24);
}

export function generateRoomCode(): string {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let code = '';
  const bytes = crypto.randomBytes(6);
  for (let i = 0; i < 6; i++) {
    code += chars[bytes[i] % chars.length];
  }
  return code;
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

function toOwnerProfile(account: StoredAccountRecord): UserProfile {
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
  private userSessions = new Map<string, { userId: string; expiresAt: number; createdAt: number }>(); // tokenHash -> session
  private conversationsByUserId = new Map<string, Map<string, ConversationItem>>(); // userId -> (roomId -> item)
  private loginFailures = new Map<string, { count: number; lockedUntil: number }>(); // safeNumber -> failure state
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
      this.rooms.set(r.id, {
        id: r.id,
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
      if (p.free) this.plans.free = p.free;
      if (p.pro) this.plans.pro = p.pro;
      if (p.business) this.plans.business = p.business;
    }
    if (Array.isArray(data.settingsMap.paymentMethods)) {
      this.paymentMethods = data.settingsMap.paymentMethods as PaymentMethodConfig[];
    }

    this.persistenceReady = true;
    console.log(
      `[SafeChat] Synced from Supabase: ${this.accountsByUserId.size} accounts, ${this.rooms.size} rooms.`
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

  private issueUserSession(userId: string): string {
    const now = Date.now();
    const token = crypto.randomBytes(32).toString('hex');
    const tokenHash = hashToken(token);
    const expiresAt = now + USER_SESSION_TTL_MS;
    this.userSessions.set(tokenHash, { userId, expiresAt, createdAt: now });
    persistence.saveSession({ tokenHash, userId, expiresAt, createdAt: now });
    return token;
  }

  public getSessionUser(token: string | null | undefined): UserProfile | null {
    if (!token || token.length < 16) return null;
    const tokenHash = hashToken(token);
    const sess = this.userSessions.get(tokenHash);
    if (!sess) return null;
    if (Date.now() > sess.expiresAt) {
      this.userSessions.delete(tokenHash);
      persistence.deleteSession(tokenHash);
      return null;
    }
    const account = this.accountsByUserId.get(sess.userId);
    if (!account) return null;
    return toOwnerProfile(account);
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

  public getPublicProfileByNumber(rawNumber: string): PublicUserProfile | undefined {
    const clean = normalizeSafeNumber(rawNumber);
    if (clean.length !== 9) return undefined;
    const userId = this.userIdBySafeNumber.get(clean);
    if (!userId) return undefined;
    const account = this.accountsByUserId.get(userId);
    return account ? toPublicUser(account) : undefined;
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
    const merged: ConversationItem = {
      roomId: item.roomId,
      peerNumber: item.peerNumber,
      peerName: item.peerName,
      peerColor: item.peerColor,
      peerAvatarUrl: item.peerAvatarUrl !== undefined ? item.peerAvatarUrl : (existing?.peerAvatarUrl ?? ''),
      peerAbout: item.peerAbout ?? existing?.peerAbout ?? '',
      lastMessagePreview: item.lastMessagePreview ?? existing?.lastMessagePreview ?? '',
      lastMessageAt: item.lastMessageAt ?? existing?.lastMessageAt ?? 0,
      lastOpenedAt: item.lastOpenedAt || Date.now(),
    };
    this.conversationsByUserId.get(userId)!.set(item.roomId, merged);
    persistence.saveConversation(userId, merged);
  }

  public recordDirectMessageActivity(roomId: string, message: ChatMessage): void {
    if (message.kind === 'system') return;
    if (!roomId.startsWith('D') || roomId.length !== 19) return;
    const numA = roomId.slice(1, 10);
    const numB = roomId.slice(10, 19);
    const userIdA = this.userIdBySafeNumber.get(numA);
    const userIdB = this.userIdBySafeNumber.get(numB);
    const accA = userIdA ? this.accountsByUserId.get(userIdA) : undefined;
    const accB = userIdB ? this.accountsByUserId.get(userIdB) : undefined;
    const preview =
      message.kind === 'image' ? 'Photo' : message.kind === 'like' ? '👍' : message.text.slice(0, 80);

    if (accA && accB) {
      this.upsertConversation(accA.userId, {
        roomId,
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

  public getUserConversations(userId: string): ConversationItem[] {
    const map = this.conversationsByUserId.get(userId);
    if (!map) return [];
    const list = Array.from(map.values()).map((c) => {
      const peerUserId = this.userIdBySafeNumber.get(c.peerNumber);
      const peerAcc = peerUserId ? this.accountsByUserId.get(peerUserId) : undefined;
      return peerAcc
        ? {
            ...c,
            peerName: peerAcc.username,
            peerColor: peerAcc.avatarColor,
            peerAvatarUrl: peerAcc.avatarUrl || '',
            peerAbout: peerAcc.about,
          }
        : c;
    });
    list.sort((a, b) => Math.max(b.lastMessageAt ?? 0, b.lastOpenedAt) - Math.max(a.lastMessageAt ?? 0, a.lastOpenedAt));
    return list.slice(0, 50);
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

  public isValidAdminToken(token: string | null | undefined): boolean {
    if (!token) return false;
    const expiresAt = this.adminSessions.get(token);
    if (!expiresAt) return false;
    if (Date.now() > expiresAt) {
      this.adminSessions.delete(token);
      return false;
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

  // --- Rooms ---
  public getOrCreateRoom(roomId: string, creatorPlan: PlanId = 'free'): { ok: true; room: InternalRoom; created: boolean } | { ok: false; error: string } {
    const existing = this.rooms.get(roomId);
    if (existing) {
      return { ok: true, room: existing, created: false };
    }
    if (this.settings.pauseNewRooms) {
      return { ok: false, error: 'Creating new rooms is temporarily paused by the administrator.' };
    }
    if (this.rooms.size >= this.rateLimits.maxConcurrentRooms) {
      return { ok: false, error: 'Maximum active room capacity reached. Please try again shortly.' };
    }
    const now = Date.now();
    const room: InternalRoom = {
      id: roomId,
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
    persistence.saveRoom({
      id: room.id,
      theme: room.theme,
      locked: room.locked,
      planId: room.planId,
      createdAt: room.createdAt,
      lastActivityAt: room.lastActivityAt,
    });
    this.addAudit('room', 'info', 'System', `Created room ${roomId}.`, roomId);
    return { ok: true, room, created: true };
  }

  public getRoomPublicState(roomId: string): RoomPublicState | null {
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
    return {
      id: room.id,
      theme: room.theme,
      locked: room.locked,
      planId: sponsor.sponsorPlanId !== 'free' ? sponsor.sponsorPlanId : room.planId,
      sponsorUserId: sponsor.sponsorUserId,
      sponsorUserName: sponsor.sponsorUserName,
      paidReplyUnlocked,
      members: Array.from(room.members.values()).map((m) => {
        const planId = this.getUserPlanId(m.id);
        return {
          ...m,
          planId,
          isSubscribed: planId !== 'free',
          restrictedFromMessaging: this.isUserRestricted(m.id),
          messagesSentToday: this.getDailyCount(m.id),
        };
      }),
      messages: room.messages.slice(-MAX_ROOM_MESSAGES),
      typingUserIds: Array.from(room.typingUserIds),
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
    persistence.saveRoom({
      id: room.id,
      theme: room.theme,
      locked: room.locked,
      planId: room.planId,
      createdAt: room.createdAt,
      lastActivityAt: room.lastActivityAt,
    });
    persistence.saveMessage(message);
    this.recordDirectMessageActivity(room.id, message);
    return true;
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
    kind: 'text' | 'image' | 'like',
    text: string,
    imageData?: string
  ):
    | { ok: true; finalText: string; moderated: boolean }
    | {
        ok: false;
        code: 'LOCKED' | 'RESTRICTED' | 'MUTED' | 'RATE_LIMIT' | 'SLOW_MODE' | 'QUOTA' | 'PLAN_FEATURE' | 'BLOCKED_WORD' | 'INVALID' | 'IMAGES_DISABLED';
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
    return entry;
  }

  public getPublicConfig(): PublicAppConfig {
    return {
      plans: [this.plans.free, this.plans.pro, this.plans.business],
      paymentMethods: this.paymentMethods.filter((pm) => pm.enabled).map((pm) => ({ ...pm })),
      themes: THEME_PRESETS,
      settings: { ...this.settings },
      rateLimits: {
        windowSeconds: this.rateLimits.windowSeconds,
        maxMessagesPerWindow: this.rateLimits.maxMessagesPerWindow,
        slowModeSeconds: this.rateLimits.slowModeSeconds,
        maxMessageLength: this.rateLimits.maxMessageLength,
        maxImageKB: this.rateLimits.maxImageKB,
        maxMembersPerRoom: this.rateLimits.maxMembersPerRoom,
      },
      broadcast: this.broadcast && this.broadcast.targetRoomId === null ? this.broadcast : null,
    };
  }

  public getAdminSnapshot(): AdminSnapshot {
    this.pruneMessageTimestamps();
    const rooms: AdminRoomSummary[] = [];
    const users: RoomMember[] = [];

    let connectedUsers = 0;
    for (const room of this.rooms.values()) {
      const members = Array.from(room.members.values()).map((m) => {
        const planId = this.getUserPlanId(m.id);
        return {
          ...m,
          planId,
          isSubscribed: planId !== 'free',
          restrictedFromMessaging: this.isUserRestricted(m.id),
          messagesSentToday: this.getDailyCount(m.id),
        };
      });
      const onlineCount = members.filter((m) => m.online).length;
      connectedUsers += onlineCount;
      rooms.push({
        id: room.id,
        theme: room.theme,
        locked: room.locked,
        planId: room.planId,
        onlineCount,
        totalMembers: members.length,
        messageCount: room.messages.length,
        createdAt: room.createdAt,
        lastActivityAt: room.lastActivityAt,
        members,
      });
      users.push(...members);
    }

    rooms.sort((a, b) => b.lastActivityAt - a.lastActivityAt);
    users.sort((a, b) => Number(b.online) - Number(a.online) || b.joinedAt - a.joinedAt);

    const kpis: AdminKPIs = {
      activeRooms: this.rooms.size,
      connectedUsers,
      messagesPerMinute: this.messageTimestamps.length,
      totalMessages: this.totalMessagesCount,
      rateLimitHits: this.rateLimitHitsCount,
      blockedMessages: this.blockedMessagesCount,
      pendingUpgrades: this.upgradeRequests.filter((r) => r.status === 'pending').length,
      activeBans: this.bans.size,
    };

    return {
      kpis,
      rooms,
      users,
      plans: {
        free: { ...this.plans.free },
        pro: { ...this.plans.pro },
        business: { ...this.plans.business },
      },
      paymentMethods: this.paymentMethods.map((pm) => ({ ...pm })),
      rateLimits: {
        ...this.rateLimits,
        blockedWords: [...this.rateLimits.blockedWords],
      },
      settings: { ...this.settings },
      upgradeRequests: this.upgradeRequests.slice(0, 100),
      bans: Array.from(this.bans.values()),
      broadcast: this.broadcast ? { ...this.broadcast } : null,
      auditLog: this.auditLog.slice(0, 200),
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
    note: string;
  }): { ok: true; request: UpgradeRequest } | { ok: false; error: string } {
    const method = this.paymentMethods.find((pm) => pm.id === params.paymentMethodId && pm.enabled);
    if (!method) {
      return { ok: false, error: 'Selected payment method is not currently available.' };
    }
    const cleanProof = sanitizeText(params.proofCode, 200);
    if (method.requiresProofCode && !cleanProof) {
      return { ok: false, error: `Please enter your ${method.proofLabel}.` };
    }

    const plan = this.plans[params.requestedPlan];
    const durationMonths: BillingDurationMonths =
      params.durationMonths === 6 || params.durationMonths === 12 ? params.durationMonths : 3;
    const quote = getPlanTermQuote(plan, durationMonths);
    const quotedTotalUsd = Math.max(MIN_SUBSCRIPTION_TOTAL, quote.total);

    const req: UpgradeRequest = {
      id: makeId('upg'),
      userId: params.userId,
      userName: sanitizeText(params.userName, 40) || 'Guest',
      roomId: normalizeRoomCode(params.roomId),
      currentPlan: this.getUserPlanId(params.userId),
      requestedPlan: params.requestedPlan,
      durationMonths,
      quotedTotalUsd,
      paymentMethodId: method.id,
      paymentMethodLabel: method.label,
      paymentMethodType: method.type,
      proofCode: cleanProof,
      note: sanitizeText(params.note, 240),
      status: 'pending',
      createdAt: Date.now(),
    };
    this.upgradeRequests.unshift(req);
    if (this.upgradeRequests.length > 100) this.upgradeRequests.length = 100;
    persistence.saveUpgradeRequest(req);
    // Never write raw gift card codes or TX proofs into the general audit log
    this.addAudit(
      'subscription',
      'info',
      req.userName,
      `Submitted ${plan.name} (${durationMonths} mo, $${quotedTotalUsd}) payment via ${method.label}${req.roomId ? ` (chat ${req.roomId})` : ''}.`,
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
