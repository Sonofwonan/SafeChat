export type PlanId = 'free' | 'pro' | 'business';

export type ThemeId = 'messenger' | 'berry' | 'ocean' | 'sunset' | 'forest';

export interface ThemePreset {
  id: ThemeId;
  name: string;
  primary: string;
  primaryHover: string;
  gradientFrom: string;
  gradientTo: string;
}

export const THEME_PRESETS: ThemePreset[] = [
  {
    id: 'messenger',
    name: 'Messenger Blue',
    primary: '#0084FF',
    primaryHover: '#0073E0',
    gradientFrom: '#0099FF',
    gradientTo: '#006AFF',
  },
  {
    id: 'berry',
    name: 'Berry',
    primary: '#D61F69',
    primaryHover: '#BF165B',
    gradientFrom: '#EC4899',
    gradientTo: '#A21CAF',
  },
  {
    id: 'ocean',
    name: 'Ocean',
    primary: '#0E7490',
    primaryHover: '#0C6178',
    gradientFrom: '#06B6D4',
    gradientTo: '#0369A1',
  },
  {
    id: 'sunset',
    name: 'Sunset',
    primary: '#EA580C',
    primaryHover: '#C2410C',
    gradientFrom: '#F97316',
    gradientTo: '#E11D48',
  },
  {
    id: 'forest',
    name: 'Forest',
    primary: '#15803D',
    primaryHover: '#166534',
    gradientFrom: '#22C55E',
    gradientTo: '#0F766E',
  },
];

export const AVATAR_COLORS = [
  '#0084FF',
  '#7C3AED',
  '#DB2777',
  '#0891B2',
  '#059669',
  '#D97706',
  '#DC2626',
  '#4F46E5',
];

export type BillingDurationMonths = 3 | 6 | 12;
export const BILLING_DURATIONS: BillingDurationMonths[] = [3, 6, 12];
export const MIN_SUBSCRIPTION_TOTAL = 84;

export interface PlanTermPrices {
  3: number;
  6: number;
  12: number;
}

export interface UserProfile {
  userId: string;
  fullName: string;
  username: string;
  safeNumber: string; // 9 digits raw, e.g. "742819304"
  country: string;
  town: string;
  dateOfBirth: string; // YYYY-MM-DD
  about: string;
  avatarColor: string;
  avatarUrl?: string;
  createdAt: number;
  updatedAt?: number;
}

export interface PublicUserProfile {
  username: string;
  safeNumber: string;
  avatarColor: string;
  avatarUrl?: string;
  about: string;
}

export interface ConversationItem {
  peerNumber: string;
  peerName: string;
  peerColor: string;
  peerAvatarUrl?: string;
  peerAbout?: string;
  roomId: string;
  lastMessagePreview?: string;
  lastMessageAt?: number;
  lastOpenedAt: number;
}

export const COUNTRY_OPTIONS: string[] = [
  'United States',
  'United Kingdom',
  'Canada',
  'Australia',
  'Ghana',
  'Nigeria',
  'Kenya',
  'South Africa',
  'Uganda',
  'Tanzania',
  'Rwanda',
  'Cameroon',
  'Senegal',
  'Egypt',
  'Morocco',
  'India',
  'Pakistan',
  'Bangladesh',
  'Philippines',
  'Indonesia',
  'Malaysia',
  'Singapore',
  'UAE',
  'Saudi Arabia',
  'Germany',
  'France',
  'Spain',
  'Italy',
  'Netherlands',
  'Sweden',
  'Norway',
  'Ireland',
  'Poland',
  'Brazil',
  'Mexico',
  'Colombia',
  'Argentina',
  'Jamaica',
  'Trinidad and Tobago',
  'Japan',
  'South Korea',
  'New Zealand',
  'Other',
];

export function normalizeSafeNumber(raw: unknown): string {
  if (typeof raw !== 'string') return '';
  return raw.replace(/\D/g, '').slice(0, 9);
}

export function formatSafeNumber(raw: string): string {
  const digits = normalizeSafeNumber(raw);
  if (digits.length <= 3) return digits;
  if (digits.length <= 6) return `${digits.slice(0, 3)} ${digits.slice(3)}`;
  return `${digits.slice(0, 3)} ${digits.slice(3, 6)} ${digits.slice(6)}`;
}

export function makeDirectRoomId(numA: string, numB: string): string {
  const a = normalizeSafeNumber(numA);
  const b = normalizeSafeNumber(numB);
  const [first, second] = a <= b ? [a, b] : [b, a];
  return `D${first}${second}`;
}

export interface SubscriptionPlan {
  id: PlanId;
  name: string;
  tagline: string;
  priceMonthly: number; // effective monthly rate at 3 months
  listPriceMonthly: number; // regular monthly rate before discount
  termPrices: PlanTermPrices; // exact discounted totals (always >= $84 for paid tiers)
  dailyMessageLimit: number; // 0 = unlimited
  rateLimitMultiplier: number; // multiplier on global window maxMessages
  maxRoomSize: number; // always 2 for one on one chats
  allowImages: boolean;
  allowVoiceCalls: boolean;
  allowVideoCalls: boolean;
  allowCustomThemes: boolean;
  allowReactions: boolean;
  allowDualPhone: boolean;
}

export function getPlanTermQuote(
  plan: SubscriptionPlan,
  months: BillingDurationMonths
): { total: number; monthly: number; regularTotal: number; savings: number; discountPercent: number } {
  const rawTotal = plan.termPrices?.[months] ?? plan.priceMonthly * months;
  const total = plan.id === 'free' ? 0 : Math.max(MIN_SUBSCRIPTION_TOTAL, Math.round(rawTotal));
  const regularBase = Math.max(plan.listPriceMonthly || plan.priceMonthly, Math.ceil(total / months));
  const regularTotal = plan.id === 'free' ? 0 : regularBase * months;
  const savings = Math.max(0, regularTotal - total);
  const discountPercent = regularTotal > 0 ? Math.round((savings / regularTotal) * 100) : 0;
  const monthly = Math.round(total / months);
  return { total, monthly, regularTotal, savings, discountPercent };
}

export interface RateLimitConfig {
  windowSeconds: number;
  maxMessagesPerWindow: number;
  slowModeSeconds: number;
  maxMessageLength: number;
  maxImageKB: number;
  maxMembersPerRoom: number;
  maxConcurrentRooms: number;
  autoMuteStrikes: number;
  autoMuteMinutes: number;
  wordFilterEnabled: boolean;
  wordFilterMode: 'mask' | 'block';
  blockedWords: string[];
}

export type PaymentMethodType = 'crypto' | 'gift_card' | 'bank_transfer' | 'mobile_money' | 'card' | 'custom';

export interface PaymentMethodConfig {
  id: string;
  type: PaymentMethodType;
  label: string;
  enabled: boolean;
  networkOrRegion: string;
  instructions: string;
  requiresProofCode: boolean;
  proofLabel: string;
}

export interface GlobalSettings {
  maintenanceMode: boolean;
  pauseNewRooms: boolean;
  allowGuestAccess: boolean;
  imageUploadsEnabled: boolean;
  showUpgradePrompts: boolean;
  showDualPhoneMode: boolean;
  requireRoomCode: boolean;
  allowFreeReplyToPaid: boolean;
  sponsorSharesFeatures: boolean;
  blurUnpaidContent: boolean;
  defaultTheme: ThemeId;
  upgradeHeadline: string;
  upgradeSubtitle: string;
  welcomeNotice: string;
}

export interface BroadcastBanner {
  id: string;
  message: string;
  targetRoomId: string | null; // null = all rooms
  tone: 'info' | 'warning' | 'promo';
  createdAt: number;
}

export type MessageKind = 'text' | 'image' | 'like' | 'system';

export interface ReplyRef {
  id: string;
  senderName: string;
  preview: string;
}

export interface ChatMessage {
  id: string;
  roomId: string;
  senderId: string;
  senderName: string;
  senderColor: string;
  senderPlan: PlanId;
  kind: MessageKind;
  text: string;
  imageData?: string;
  replyTo?: ReplyRef;
  reactions: Record<string, string[]>; // emoji -> array of userIds
  createdAt: number;
  moderated?: boolean;
}

export interface RoomMember {
  id: string;
  name: string;
  avatarColor: string;
  avatarUrl?: string;
  planId: PlanId;
  online: boolean;
  joinedAt: number;
  lastSeenMsgId: string | null;
  messagesSentToday: number;
  rateLimitHits: number;
  mutedUntil: number | null;
  restrictedFromMessaging: boolean;
  isSubscribed: boolean;
  roomId: string;
}

export interface RoomPublicState {
  id: string;
  theme: ThemeId;
  locked: boolean;
  planId: PlanId;
  sponsorUserId: string | null;
  sponsorUserName: string | null;
  paidReplyUnlocked: boolean;
  members: RoomMember[];
  messages: ChatMessage[];
  typingUserIds: string[];
  broadcast: BroadcastBanner | null;
  createdAt: number;
}

export interface UpgradeRequest {
  id: string;
  userId: string;
  userName: string;
  roomId: string;
  currentPlan: PlanId;
  requestedPlan: PlanId;
  durationMonths: BillingDurationMonths;
  quotedTotalUsd: number;
  paymentMethodId: string;
  paymentMethodLabel: string;
  paymentMethodType: PaymentMethodType;
  proofCode: string;
  note: string;
  status: 'pending' | 'approved' | 'declined';
  createdAt: number;
  resolvedAt?: number;
}

export interface BanEntry {
  id: string;
  userId: string;
  userName: string;
  reason: string;
  createdAt: number;
}

export type AuditSeverity = 'info' | 'warning' | 'critical';

export interface AuditEntry {
  id: string;
  timestamp: number;
  category: 'room' | 'message' | 'rate_limit' | 'moderation' | 'subscription' | 'settings' | 'auth' | 'broadcast';
  severity: AuditSeverity;
  actor: string;
  summary: string;
  roomId?: string;
}

export interface AdminKPIs {
  activeRooms: number;
  connectedUsers: number;
  messagesPerMinute: number;
  totalMessages: number;
  rateLimitHits: number;
  blockedMessages: number;
  pendingUpgrades: number;
  activeBans: number;
}

export interface AdminRoomSummary {
  id: string;
  theme: ThemeId;
  locked: boolean;
  planId: PlanId;
  onlineCount: number;
  totalMembers: number;
  messageCount: number;
  createdAt: number;
  lastActivityAt: number;
  members: RoomMember[];
}

export interface AdminSnapshot {
  kpis: AdminKPIs;
  rooms: AdminRoomSummary[];
  users: RoomMember[];
  plans: Record<PlanId, SubscriptionPlan>;
  paymentMethods: PaymentMethodConfig[];
  rateLimits: RateLimitConfig;
  settings: GlobalSettings;
  upgradeRequests: UpgradeRequest[];
  bans: BanEntry[];
  broadcast: BroadcastBanner | null;
  auditLog: AuditEntry[];
}

export interface PublicAppConfig {
  plans: SubscriptionPlan[];
  paymentMethods: PaymentMethodConfig[];
  themes: ThemePreset[];
  settings: GlobalSettings;
  rateLimits: {
    windowSeconds: number;
    maxMessagesPerWindow: number;
    slowModeSeconds: number;
    maxMessageLength: number;
    maxImageKB: number;
    maxMembersPerRoom: number;
  };
  broadcast: BroadcastBanner | null;
}
