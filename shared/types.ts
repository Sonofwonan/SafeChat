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

export interface SubscriptionPlan {
  id: PlanId;
  name: string;
  tagline: string;
  priceMonthly: number;
  dailyMessageLimit: number; // 0 = unlimited
  rateLimitMultiplier: number; // multiplier on global window maxMessages
  maxRoomSize: number;
  allowImages: boolean;
  allowCustomThemes: boolean;
  allowReactions: boolean;
  allowDualPhone: boolean;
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
