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
export const MIN_SUBSCRIPTION_TOTAL = 50;

export interface PlanTermPrices {
  3: number;
  6: number;
  12: number;
}

export type PrivacyAudience = 'everyone' | 'contacts' | 'nobody';
export type GroupInviteAudience = 'everyone' | 'contacts';
export type DisappearingTimer = 'off' | '1h' | '24h' | '7d' | '90d';

export interface UserPrivacySettings {
  lastSeenAndOnline: PrivacyAudience;
  profilePhoto: PrivacyAudience;
  about: PrivacyAudience;
  status: PrivacyAudience;
  readReceipts: boolean;
  typingIndicators: boolean;
  defaultMessageTimer: DisappearingTimer;
  groupsAdd: GroupInviteAudience;
  callsFrom: PrivacyAudience;
  silenceUnknownCallers: boolean;
  allowNumberDiscovery: boolean;
  allowCameraEffects: boolean;
  linkPreviews: boolean;
  protectCallIp: boolean;
}

export const DEFAULT_PRIVACY_SETTINGS: UserPrivacySettings = {
  lastSeenAndOnline: 'everyone',
  profilePhoto: 'everyone',
  about: 'everyone',
  status: 'everyone',
  readReceipts: true,
  typingIndicators: true,
  defaultMessageTimer: 'off',
  groupsAdd: 'everyone',
  callsFrom: 'everyone',
  silenceUnknownCallers: false,
  allowNumberDiscovery: true,
  allowCameraEffects: true,
  linkPreviews: true,
  protectCallIp: false,
};

function isPrivacyAudience(v: unknown): v is PrivacyAudience {
  return v === 'everyone' || v === 'contacts' || v === 'nobody';
}

function isGroupInviteAudience(v: unknown): v is GroupInviteAudience {
  return v === 'everyone' || v === 'contacts';
}

function isDisappearingTimer(v: unknown): v is DisappearingTimer {
  return v === 'off' || v === '1h' || v === '24h' || v === '7d' || v === '90d';
}

export function normalizePrivacySettings(raw: unknown): UserPrivacySettings {
  const src = raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : {};
  return {
    lastSeenAndOnline: isPrivacyAudience(src.lastSeenAndOnline)
      ? src.lastSeenAndOnline
      : DEFAULT_PRIVACY_SETTINGS.lastSeenAndOnline,
    profilePhoto: isPrivacyAudience(src.profilePhoto) ? src.profilePhoto : DEFAULT_PRIVACY_SETTINGS.profilePhoto,
    about: isPrivacyAudience(src.about) ? src.about : DEFAULT_PRIVACY_SETTINGS.about,
    status: isPrivacyAudience(src.status) ? src.status : DEFAULT_PRIVACY_SETTINGS.status,
    readReceipts:
      typeof src.readReceipts === 'boolean' ? src.readReceipts : DEFAULT_PRIVACY_SETTINGS.readReceipts,
    typingIndicators:
      typeof src.typingIndicators === 'boolean'
        ? src.typingIndicators
        : DEFAULT_PRIVACY_SETTINGS.typingIndicators,
    defaultMessageTimer: isDisappearingTimer(src.defaultMessageTimer)
      ? src.defaultMessageTimer
      : DEFAULT_PRIVACY_SETTINGS.defaultMessageTimer,
    groupsAdd: isGroupInviteAudience(src.groupsAdd) ? src.groupsAdd : DEFAULT_PRIVACY_SETTINGS.groupsAdd,
    callsFrom: isPrivacyAudience(src.callsFrom) ? src.callsFrom : DEFAULT_PRIVACY_SETTINGS.callsFrom,
    silenceUnknownCallers:
      typeof src.silenceUnknownCallers === 'boolean'
        ? src.silenceUnknownCallers
        : DEFAULT_PRIVACY_SETTINGS.silenceUnknownCallers,
    allowNumberDiscovery:
      typeof src.allowNumberDiscovery === 'boolean'
        ? src.allowNumberDiscovery
        : DEFAULT_PRIVACY_SETTINGS.allowNumberDiscovery,
    allowCameraEffects:
      typeof src.allowCameraEffects === 'boolean'
        ? src.allowCameraEffects
        : DEFAULT_PRIVACY_SETTINGS.allowCameraEffects,
    linkPreviews:
      typeof src.linkPreviews === 'boolean' ? src.linkPreviews : DEFAULT_PRIVACY_SETTINGS.linkPreviews,
    protectCallIp:
      typeof src.protectCallIp === 'boolean' ? src.protectCallIp : DEFAULT_PRIVACY_SETTINGS.protectCallIp,
  };
}

export function canViewByAudience(audience: PrivacyAudience, viewerIsContact: boolean): boolean {
  if (audience === 'everyone') return true;
  if (audience === 'contacts') return viewerIsContact;
  return false;
}

export function getDisappearingTimerMs(timer: DisappearingTimer): number {
  if (timer === '1h') return 60 * 60 * 1000;
  if (timer === '24h') return 24 * 60 * 60 * 1000;
  if (timer === '7d') return 7 * 24 * 60 * 60 * 1000;
  if (timer === '90d') return 90 * 24 * 60 * 60 * 1000;
  return 0;
}

export interface SyncedStarredMessage {
  id: string;
  roomId: string;
  peerName: string;
  peerNumber: string;
  senderName: string;
  preview: string;
  createdAt: number;
}

export interface SyncedChatPrefs {
  pinnedRooms: string[];
  mutedRooms: string[];
  archivedRooms: string[];
  nicknames: Record<string, string>;
  starredMessages: SyncedStarredMessage[];
  updatedAt: number;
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
  cameraObsEnabled?: boolean;
  uploadedVideoEnabled?: boolean;
  resolutionToggleEnabled?: boolean;
  idleTimeoutMinutes?: number; // 0 = never expire due to inactivity, 1..10080 = minutes
  privacy?: UserPrivacySettings;
  hasRecoveryKey?: boolean;
  blockedUserIds?: string[];
  creditBalanceUsd?: number;
  createdAt: number;
  updatedAt?: number;
}

export const DEFAULT_IDLE_TIMEOUT_MINUTES = 20;
export const MAX_IDLE_TIMEOUT_MINUTES = 10080; // 7 days

export function normalizeIdleTimeoutMinutes(raw: unknown): number | null {
  if (raw === null || raw === undefined || raw === '') return null;
  const num = typeof raw === 'number' ? raw : Number(raw);
  if (!Number.isFinite(num)) return null;
  const rounded = Math.round(num);
  if (rounded === 0) return 0;
  if (rounded < 1 || rounded > MAX_IDLE_TIMEOUT_MINUTES) return null;
  return rounded;
}

export function formatIdleTimeoutLabel(minutes?: number): string {
  const m = minutes === undefined ? DEFAULT_IDLE_TIMEOUT_MINUTES : minutes;
  if (m === 0) return 'Never';
  if (m % 1440 === 0) {
    const days = m / 1440;
    return days === 1 ? '1 day' : `${days} days`;
  }
  if (m % 60 === 0) {
    const hours = m / 60;
    return hours === 1 ? '1 hour' : `${hours} hours`;
  }
  return m === 1 ? '1 minute' : `${m} minutes`;
}

export function formatIdleTimeoutShort(minutes?: number): string {
  const m = minutes === undefined ? DEFAULT_IDLE_TIMEOUT_MINUTES : minutes;
  if (m === 0) return 'Never';
  if (m % 1440 === 0) return `${m / 1440}d`;
  if (m % 60 === 0) return `${m / 60}h`;
  return `${m}m`;
}

export interface PublicUserProfile {
  username: string;
  safeNumber: string;
  avatarColor: string;
  avatarUrl?: string;
  about: string;
}

export type ConversationKind = 'direct' | 'group';

export interface ConversationItem {
  peerNumber: string;
  peerName: string;
  peerColor: string;
  peerAvatarUrl?: string;
  peerAbout?: string;
  roomId: string; // conversationId: "D<numA><numB>" for 1-on-1, "G<hex>" for groups
  kind?: ConversationKind;
  memberCount?: number;
  inviteToken?: string;
  isGroupAdmin?: boolean;
  lastMessagePreview?: string;
  lastMessageAt?: number;
  lastOpenedAt: number;
}

export interface GroupInvitePreview {
  groupId: string;
  name: string;
  description: string;
  avatarColor: string;
  avatarUrl?: string;
  memberCount: number;
  maxMembers: number;
  inviteEnabled: boolean;
  alreadyMember: boolean;
}

export const COUNTRY_OPTIONS: string[] = [
  'Algeria',
  'Andorra',
  'Angola',
  'Argentina',
  'Australia',
  'Austria',
  'Bahamas',
  'Bahrain',
  'Bangladesh',
  'Barbados',
  'Belarus',
  'Belgium',
  'Bermuda',
  'Botswana',
  'Brazil',
  'Bulgaria',
  'Cameroon',
  'Canada',
  'Cayman Islands',
  'Chile',
  'China',
  'Colombia',
  'Costa Rica',
  'Croatia',
  'Cyprus',
  'Czechia',
  'Denmark',
  'Dominican Republic',
  'Ecuador',
  'Egypt',
  'Estonia',
  'Ethiopia',
  'Finland',
  'France',
  'Germany',
  'Ghana',
  'Greece',
  'Hong Kong',
  'Hungary',
  'Iceland',
  'India',
  'Indonesia',
  'Ireland',
  'Israel',
  'Italy',
  'Ivory Coast',
  'Jamaica',
  'Japan',
  'Jordan',
  'Kazakhstan',
  'Kenya',
  'Kuwait',
  'Latvia',
  'Liechtenstein',
  'Lithuania',
  'Luxembourg',
  'Malaysia',
  'Malta',
  'Mauritius',
  'Mexico',
  'Monaco',
  'Morocco',
  'Mozambique',
  'Namibia',
  'Nepal',
  'Netherlands',
  'New Zealand',
  'Nigeria',
  'Norway',
  'Oman',
  'Pakistan',
  'Panama',
  'Peru',
  'Philippines',
  'Poland',
  'Portugal',
  'Qatar',
  'Romania',
  'Russia',
  'Rwanda',
  'San Marino',
  'Saudi Arabia',
  'Senegal',
  'Serbia',
  'Singapore',
  'Slovakia',
  'Slovenia',
  'South Africa',
  'South Korea',
  'Spain',
  'Sri Lanka',
  'Sweden',
  'Switzerland',
  'Taiwan',
  'Tanzania',
  'Thailand',
  'Trinidad and Tobago',
  'Tunisia',
  'Turkey',
  'UAE',
  'Uganda',
  'Ukraine',
  'United Kingdom',
  'United States',
  'Uruguay',
  'Vietnam',
  'Zambia',
  'Zimbabwe',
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

export function isDirectConversationId(id: string): boolean {
  return /^D\d{18}$/.test(id);
}

export function isGroupConversationId(id: string): boolean {
  return /^G[A-Z0-9]{8,20}$/i.test(id);
}

export function getDirectNumbersFromId(id: string): [string, string] | null {
  if (!isDirectConversationId(id)) return null;
  return [id.slice(1, 10), id.slice(10, 19)];
}

export interface SubscriptionPlan {
  id: PlanId;
  name: string;
  tagline: string;
  priceMonthly: number; // effective monthly rate at 3 months
  listPriceMonthly: number; // regular monthly rate before discount
  termPrices: PlanTermPrices; // gift-card-friendly discounted totals (always >= $50 for paid tiers)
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
  maxGroupMembers: number;
  maxConcurrentRooms: number;
  autoMuteStrikes: number;
  autoMuteMinutes: number;
  wordFilterEnabled: boolean;
  wordFilterMode: 'mask' | 'block';
  blockedWords: string[];
}

export type PaymentMethodType = 'crypto' | 'gift_card' | 'bank_transfer' | 'mobile_money' | 'card' | 'custom';

export type GeoRegionGroup = 'us' | 'asia' | 'russia' | 'europe' | 'africa' | 'other';

export interface GeoLocationInfo {
  countryCode: string;
  country: string;
  region?: string;
  city: string;
  postal?: string;
  timezone?: string;
  currencyCode: string;
  currencySymbol: string;
  rateFromUsd: number;
  regionGroup: GeoRegionGroup;
  detectedFromIp: boolean;
}

export interface ClientFingerprintPayload {
  fingerprint?: string;
  platform?: string;
  language?: string;
  screen?: string;
  timezone?: string;
  hardwareConcurrency?: number;
  deviceMemory?: number;
  touchPoints?: number;
  colorDepth?: number;
  userAgent?: string;
}

export type UserForensicEventType =
  | 'register'
  | 'login'
  | 'online'
  | 'logout'
  | 'profile_update'
  | 'recovery_key'
  | 'upgrade_request'
  | 'support_message'
  | 'report'
  | 'group_create'
  | 'group_join'
  | 'call_start';

export interface UserForensicRecord {
  id: string;
  eventType: UserForensicEventType;
  timestamp: number;
  ip: string;
  country: string;
  countryCode?: string;
  region?: string;
  city?: string;
  postal?: string;
  timezone?: string;
  isp?: string;
  lat?: number;
  lon?: number;
  userAgent: string;
  browser?: string;
  os?: string;
  deviceType?: string;
  language?: string;
  platform?: string;
  screen?: string;
  hardwareConcurrency?: number;
  deviceMemory?: number;
  touchPoints?: number;
  colorDepth?: number;
  fingerprint?: string;
  note?: string;
}

export interface UserForensicSummary {
  latest?: UserForensicRecord;
  history: UserForensicRecord[];
}

export interface AdminForensicExportRow {
  userId: string;
  username: string;
  safeNumber: string;
  record: UserForensicRecord;
}

/** Quotes a CSV cell and neutralizes leading spreadsheet formula characters. */
export function escapeCsvCell(value: unknown): string {
  const raw = String(value ?? '');
  const neutralized = /^[=+\-@\t\r]/.test(raw) ? `'${raw}` : raw;
  return `"${neutralized.replaceAll('"', '""')}"`;
}

export function formatForensicsCsv(rows: AdminForensicExportRow[]): string {
  const headers = [
    'Event ID',
    'Timestamp (ISO)',
    'User ID',
    'Username',
    'SafeChat Number',
    'Event Type',
    'IP Address',
    'Country',
    'Country Code',
    'Region',
    'City',
    'ZIP / Postal',
    'Timezone',
    'ISP',
    'Latitude',
    'Longitude',
    'Browser',
    'OS',
    'Device Type',
    'Platform',
    'Language',
    'Screen',
    'CPU Cores',
    'Memory GB',
    'Touch Points',
    'Color Depth',
    'Fingerprint Hash',
    'User-Agent',
    'Note',
  ];
  const lines = [headers.map(escapeCsvCell).join(',')];
  for (const row of rows) {
    const r = row.record;
    lines.push(
      [
        r.id,
        new Date(r.timestamp).toISOString(),
        row.userId,
        row.username,
        row.safeNumber,
        r.eventType,
        r.ip,
        r.country,
        r.countryCode ?? '',
        r.region ?? '',
        r.city ?? '',
        r.postal ?? '',
        r.timezone ?? '',
        r.isp ?? '',
        r.lat ?? '',
        r.lon ?? '',
        r.browser ?? '',
        r.os ?? '',
        r.deviceType ?? '',
        r.platform ?? '',
        r.language ?? '',
        r.screen ?? '',
        r.hardwareConcurrency ?? '',
        r.deviceMemory ?? '',
        r.touchPoints ?? '',
        r.colorDepth ?? '',
        r.fingerprint ?? '',
        r.userAgent,
        r.note ?? '',
      ]
        .map(escapeCsvCell)
        .join(',')
    );
  }
  return lines.join('\n');
}

export interface PaymentMethodConfig {
  id: string;
  type: PaymentMethodType;
  label: string;
  enabled: boolean;
  networkOrRegion: string;
  instructions: string;
  requiresProofCode: boolean;
  proofLabel: string;
  allowedRegions?: GeoRegionGroup[];
  allowedCountries?: string[]; // Optional ISO 2-letter country codes (e.g. ['MC', 'FR'])
  cryptoSymbol?: string; // Optional ticker e.g. 'BTC', 'USDT', 'ETH', 'SOL', 'USDC'
  currencyHint?: string; // Optional currency label override e.g. 'EUR', 'GBP'
  badgeText?: string; // Optional badge shown on checkout button e.g. 'Fastest'
}

const ASIA_CODES = new Set([
  'AF', 'AM', 'AZ', 'BD', 'BH', 'BN', 'BT', 'CN', 'CY', 'GE', 'HK', 'ID', 'IL',
  'IN', 'IQ', 'IR', 'JO', 'JP', 'KG', 'KH', 'KP', 'KR', 'KW', 'KZ', 'LA', 'LB',
  'LK', 'MM', 'MN', 'MO', 'MV', 'MY', 'NP', 'OM', 'PH', 'PK', 'PS', 'QA', 'SA',
  'SG', 'SY', 'TH', 'TJ', 'TL', 'TM', 'TR', 'TW', 'UZ', 'VN', 'YE',
]);

const RUSSIA_REGION_CODES = new Set(['RU', 'BY']);

const EUROPE_CODES = new Set([
  'AL', 'AD', 'AT', 'BA', 'BE', 'BG', 'CH', 'CZ', 'DE', 'DK', 'EE', 'ES', 'FI',
  'FR', 'GB', 'GR', 'HR', 'HU', 'IE', 'IS', 'IT', 'LI', 'LT', 'LU', 'LV', 'MC',
  'MD', 'ME', 'MK', 'MT', 'NL', 'NO', 'PL', 'PT', 'RO', 'RS', 'SE', 'SI', 'SK',
  'SM', 'UA', 'VA',
]);

const AFRICA_CODES = new Set([
  'AO', 'BF', 'BI', 'BJ', 'BW', 'CD', 'CF', 'CG', 'CI', 'CM', 'CV', 'DJ', 'DZ',
  'EG', 'ER', 'ET', 'GA', 'GH', 'GM', 'GN', 'GQ', 'GW', 'KE', 'KM', 'LR', 'LS',
  'LY', 'MA', 'MG', 'ML', 'MR', 'MU', 'MW', 'MZ', 'NA', 'NE', 'NG', 'RW', 'SC',
  'SD', 'SL', 'SN', 'SO', 'SS', 'ST', 'SZ', 'TD', 'TG', 'TN', 'TZ', 'UG', 'ZA',
  'ZM', 'ZW',
]);

const CURRENCY_BY_COUNTRY_CODE: Record<string, { code: string; symbol: string; rate: number }> = {
  US: { code: 'USD', symbol: '$', rate: 1 },
  CA: { code: 'CAD', symbol: 'C$', rate: 1.38 },
  GB: { code: 'GBP', symbol: '£', rate: 0.79 },
  AU: { code: 'AUD', symbol: 'A$', rate: 1.52 },
  NZ: { code: 'NZD', symbol: 'NZ$', rate: 1.66 },
  MC: { code: 'EUR', symbol: '€', rate: 0.92 },
  AD: { code: 'EUR', symbol: '€', rate: 0.92 },
  SM: { code: 'EUR', symbol: '€', rate: 0.92 },
  VA: { code: 'EUR', symbol: '€', rate: 0.92 },
  LU: { code: 'EUR', symbol: '€', rate: 0.92 },
  MT: { code: 'EUR', symbol: '€', rate: 0.92 },
  CY: { code: 'EUR', symbol: '€', rate: 0.92 },
  EE: { code: 'EUR', symbol: '€', rate: 0.92 },
  LV: { code: 'EUR', symbol: '€', rate: 0.92 },
  LT: { code: 'EUR', symbol: '€', rate: 0.92 },
  SK: { code: 'EUR', symbol: '€', rate: 0.92 },
  SI: { code: 'EUR', symbol: '€', rate: 0.92 },
  HR: { code: 'EUR', symbol: '€', rate: 0.92 },
  DE: { code: 'EUR', symbol: '€', rate: 0.92 },
  FR: { code: 'EUR', symbol: '€', rate: 0.92 },
  ES: { code: 'EUR', symbol: '€', rate: 0.92 },
  IT: { code: 'EUR', symbol: '€', rate: 0.92 },
  NL: { code: 'EUR', symbol: '€', rate: 0.92 },
  IE: { code: 'EUR', symbol: '€', rate: 0.92 },
  PT: { code: 'EUR', symbol: '€', rate: 0.92 },
  BE: { code: 'EUR', symbol: '€', rate: 0.92 },
  AT: { code: 'EUR', symbol: '€', rate: 0.92 },
  FI: { code: 'EUR', symbol: '€', rate: 0.92 },
  GR: { code: 'EUR', symbol: '€', rate: 0.92 },
  LI: { code: 'CHF', symbol: 'CHF ', rate: 0.88 },
  CH: { code: 'CHF', symbol: 'CHF ', rate: 0.88 },
  SE: { code: 'SEK', symbol: 'kr ', rate: 10.6 },
  NO: { code: 'NOK', symbol: 'kr ', rate: 10.9 },
  DK: { code: 'DKK', symbol: 'kr ', rate: 6.86 },
  IS: { code: 'ISK', symbol: 'kr ', rate: 138 },
  PL: { code: 'PLN', symbol: 'zł', rate: 4.0 },
  CZ: { code: 'CZK', symbol: 'Kč ', rate: 23.2 },
  HU: { code: 'HUF', symbol: 'Ft ', rate: 375 },
  RO: { code: 'RON', symbol: 'lei ', rate: 4.58 },
  BG: { code: 'BGN', symbol: 'лв ', rate: 1.8 },
  RS: { code: 'RSD', symbol: 'din ', rate: 108 },
  RU: { code: 'RUB', symbol: '₽', rate: 95 },
  BY: { code: 'BYN', symbol: 'Br', rate: 3.27 },
  UA: { code: 'UAH', symbol: '₴', rate: 41.5 },
  KZ: { code: 'KZT', symbol: '₸', rate: 490 },
  CN: { code: 'CNY', symbol: '¥', rate: 7.25 },
  HK: { code: 'HKD', symbol: 'HK$', rate: 7.78 },
  TW: { code: 'TWD', symbol: 'NT$', rate: 32.3 },
  JP: { code: 'JPY', symbol: '¥', rate: 152 },
  KR: { code: 'KRW', symbol: '₩', rate: 1380 },
  IN: { code: 'INR', symbol: '₹', rate: 84 },
  PK: { code: 'PKR', symbol: '₨', rate: 278 },
  BD: { code: 'BDT', symbol: '৳', rate: 119 },
  LK: { code: 'LKR', symbol: 'Rs ', rate: 295 },
  NP: { code: 'NPR', symbol: 'Rs ', rate: 134 },
  PH: { code: 'PHP', symbol: '₱', rate: 58 },
  ID: { code: 'IDR', symbol: 'Rp', rate: 15800 },
  MY: { code: 'MYR', symbol: 'RM', rate: 4.45 },
  SG: { code: 'SGD', symbol: 'S$', rate: 1.34 },
  TH: { code: 'THB', symbol: '฿', rate: 34.5 },
  VN: { code: 'VND', symbol: '₫', rate: 25300 },
  AE: { code: 'AED', symbol: 'AED ', rate: 3.67 },
  SA: { code: 'SAR', symbol: 'SAR ', rate: 3.75 },
  QA: { code: 'QAR', symbol: 'QAR ', rate: 3.64 },
  KW: { code: 'KWD', symbol: 'KWD ', rate: 0.31 },
  BH: { code: 'BHD', symbol: 'BHD ', rate: 0.38 },
  OM: { code: 'OMR', symbol: 'OMR ', rate: 0.38 },
  JO: { code: 'JOD', symbol: 'JOD ', rate: 0.71 },
  IL: { code: 'ILS', symbol: '₪', rate: 3.7 },
  TR: { code: 'TRY', symbol: '₺', rate: 34.5 },
  GH: { code: 'GHS', symbol: 'GH₵', rate: 15.5 },
  NG: { code: 'NGN', symbol: '₦', rate: 1600 },
  KE: { code: 'KES', symbol: 'KSh', rate: 129 },
  ZA: { code: 'ZAR', symbol: 'R', rate: 18 },
  EG: { code: 'EGP', symbol: 'E£', rate: 49 },
  UG: { code: 'UGX', symbol: 'USh', rate: 3700 },
  TZ: { code: 'TZS', symbol: 'TSh', rate: 2700 },
  RW: { code: 'RWF', symbol: 'RF', rate: 1350 },
  MA: { code: 'MAD', symbol: 'MAD ', rate: 10 },
  DZ: { code: 'DZD', symbol: 'DA ', rate: 134 },
  TN: { code: 'TND', symbol: 'DT ', rate: 3.12 },
  ET: { code: 'ETB', symbol: 'Br ', rate: 122 },
  CI: { code: 'XOF', symbol: 'CFA ', rate: 604 },
  SN: { code: 'XOF', symbol: 'CFA ', rate: 604 },
  CM: { code: 'XAF', symbol: 'CFA ', rate: 604 },
  BW: { code: 'BWP', symbol: 'P ', rate: 13.5 },
  NA: { code: 'NAD', symbol: 'N$', rate: 18 },
  ZM: { code: 'ZMW', symbol: 'ZK ', rate: 27 },
  ZW: { code: 'USD', symbol: '$', rate: 1 },
  MU: { code: 'MUR', symbol: 'Rs ', rate: 46 },
  AO: { code: 'AOA', symbol: 'Kz ', rate: 910 },
  MZ: { code: 'MZN', symbol: 'MT ', rate: 64 },
  BR: { code: 'BRL', symbol: 'R$', rate: 5.8 },
  MX: { code: 'MXN', symbol: 'MX$', rate: 20 },
  CO: { code: 'COP', symbol: 'COL$', rate: 4250 },
  AR: { code: 'ARS', symbol: 'ARS ', rate: 990 },
  CL: { code: 'CLP', symbol: 'CLP$', rate: 970 },
  PE: { code: 'PEN', symbol: 'S/', rate: 3.75 },
  UY: { code: 'UYU', symbol: '$U ', rate: 42 },
  EC: { code: 'USD', symbol: '$', rate: 1 },
  CR: { code: 'CRC', symbol: '₡', rate: 515 },
  PA: { code: 'USD', symbol: '$', rate: 1 },
  DO: { code: 'DOP', symbol: 'RD$', rate: 60 },
  BS: { code: 'BSD', symbol: 'B$', rate: 1 },
  BB: { code: 'BBD', symbol: 'Bds$', rate: 2 },
  BM: { code: 'BMD', symbol: 'BD$', rate: 1 },
  KY: { code: 'KYD', symbol: 'CI$', rate: 0.83 },
  JM: { code: 'JMD', symbol: 'J$', rate: 158 },
  TT: { code: 'TTD', symbol: 'TT$', rate: 6.78 },
};

const COUNTRY_CODE_TO_NAME: Record<string, string> = {
  US: 'United States',
  GB: 'United Kingdom',
  CA: 'Canada',
  AU: 'Australia',
  NZ: 'New Zealand',
  MC: 'Monaco',
  AD: 'Andorra',
  SM: 'San Marino',
  LU: 'Luxembourg',
  LI: 'Liechtenstein',
  MT: 'Malta',
  CY: 'Cyprus',
  CH: 'Switzerland',
  DK: 'Denmark',
  IS: 'Iceland',
  AT: 'Austria',
  BE: 'Belgium',
  BG: 'Bulgaria',
  HR: 'Croatia',
  CZ: 'Czechia',
  EE: 'Estonia',
  FI: 'Finland',
  FR: 'France',
  DE: 'Germany',
  GR: 'Greece',
  HU: 'Hungary',
  IE: 'Ireland',
  IT: 'Italy',
  LV: 'Latvia',
  LT: 'Lithuania',
  NL: 'Netherlands',
  NO: 'Norway',
  PL: 'Poland',
  PT: 'Portugal',
  RO: 'Romania',
  RS: 'Serbia',
  SK: 'Slovakia',
  SI: 'Slovenia',
  ES: 'Spain',
  SE: 'Sweden',
  UA: 'Ukraine',
  RU: 'Russia',
  BY: 'Belarus',
  KZ: 'Kazakhstan',
  GH: 'Ghana',
  NG: 'Nigeria',
  KE: 'Kenya',
  ZA: 'South Africa',
  UG: 'Uganda',
  TZ: 'Tanzania',
  RW: 'Rwanda',
  CM: 'Cameroon',
  SN: 'Senegal',
  CI: 'Ivory Coast',
  ET: 'Ethiopia',
  BW: 'Botswana',
  NA: 'Namibia',
  ZM: 'Zambia',
  ZW: 'Zimbabwe',
  MU: 'Mauritius',
  AO: 'Angola',
  MZ: 'Mozambique',
  DZ: 'Algeria',
  TN: 'Tunisia',
  EG: 'Egypt',
  MA: 'Morocco',
  IN: 'India',
  PK: 'Pakistan',
  BD: 'Bangladesh',
  LK: 'Sri Lanka',
  NP: 'Nepal',
  CN: 'China',
  HK: 'Hong Kong',
  TW: 'Taiwan',
  JP: 'Japan',
  KR: 'South Korea',
  PH: 'Philippines',
  ID: 'Indonesia',
  MY: 'Malaysia',
  SG: 'Singapore',
  TH: 'Thailand',
  VN: 'Vietnam',
  AE: 'UAE',
  SA: 'Saudi Arabia',
  QA: 'Qatar',
  KW: 'Kuwait',
  BH: 'Bahrain',
  OM: 'Oman',
  JO: 'Jordan',
  IL: 'Israel',
  TR: 'Turkey',
  BR: 'Brazil',
  MX: 'Mexico',
  CO: 'Colombia',
  AR: 'Argentina',
  CL: 'Chile',
  PE: 'Peru',
  UY: 'Uruguay',
  EC: 'Ecuador',
  CR: 'Costa Rica',
  PA: 'Panama',
  DO: 'Dominican Republic',
  BS: 'Bahamas',
  BB: 'Barbados',
  BM: 'Bermuda',
  KY: 'Cayman Islands',
  JM: 'Jamaica',
  TT: 'Trinidad and Tobago',
};

export interface RecommendedCryptoInfo {
  symbol: 'BTC' | 'USDT' | 'ETH' | 'SOL' | 'USDC';
  label: string;
  note: string;
}

const RECOMMENDED_CRYPTO_BY_CODE: Record<string, RecommendedCryptoInfo> = {
  // Europe wealth & Bitcoin hubs
  MC: { symbol: 'BTC', label: 'Bitcoin (BTC)', note: 'Most widely used crypto in Monaco' },
  CH: { symbol: 'BTC', label: 'Bitcoin (BTC)', note: 'Top choice in Switzerland' },
  LI: { symbol: 'BTC', label: 'Bitcoin (BTC)', note: 'Popular across Liechtenstein' },
  LU: { symbol: 'BTC', label: 'Bitcoin (BTC)', note: 'Top choice in Luxembourg' },
  DE: { symbol: 'BTC', label: 'Bitcoin (BTC)', note: 'Most famous crypto in Germany' },
  AT: { symbol: 'BTC', label: 'Bitcoin (BTC)', note: 'Most popular in Austria' },
  NO: { symbol: 'BTC', label: 'Bitcoin (BTC)', note: 'Most popular in Norway' },
  IS: { symbol: 'BTC', label: 'Bitcoin (BTC)', note: 'Most popular in Iceland' },
  CZ: { symbol: 'BTC', label: 'Bitcoin (BTC)', note: 'Top crypto in Czechia' },
  CA: { symbol: 'BTC', label: 'Bitcoin (BTC)', note: 'Most popular crypto in Canada' },
  AU: { symbol: 'BTC', label: 'Bitcoin (BTC)', note: 'Most popular crypto in Australia' },
  NZ: { symbol: 'BTC', label: 'Bitcoin (BTC)', note: 'Most popular crypto in New Zealand' },
  // Europe ETH & USDC hubs
  GB: { symbol: 'ETH', label: 'Ethereum (ETH)', note: 'Widely used across the United Kingdom' },
  FR: { symbol: 'ETH', label: 'Ethereum (ETH)', note: 'Very popular across France' },
  NL: { symbol: 'ETH', label: 'Ethereum (ETH)', note: 'Top network in the Netherlands' },
  BE: { symbol: 'ETH', label: 'Ethereum (ETH)', note: 'Popular across Belgium' },
  IE: { symbol: 'ETH', label: 'Ethereum (ETH)', note: 'Popular across Ireland' },
  SE: { symbol: 'ETH', label: 'Ethereum (ETH)', note: 'Popular across Sweden' },
  DK: { symbol: 'ETH', label: 'Ethereum (ETH)', note: 'Popular across Denmark' },
  FI: { symbol: 'ETH', label: 'Ethereum (ETH)', note: 'Popular across Finland' },
  IT: { symbol: 'USDC', label: 'USD Coin (USDC)', note: 'Popular Euro era stablecoin in Italy' },
  ES: { symbol: 'SOL', label: 'Solana (SOL)', note: 'Fast and low fee favorite in Spain' },
  PT: { symbol: 'SOL', label: 'Solana (SOL)', note: 'Very popular across Portugal' },
  GR: { symbol: 'USDC', label: 'USD Coin (USDC)', note: 'Stable choice across Greece' },
  MT: { symbol: 'USDC', label: 'USD Coin (USDC)', note: 'Widely accepted in Malta' },
  CY: { symbol: 'USDT', label: 'USDT (TRC20)', note: 'Popular stablecoin in Cyprus' },
  PL: { symbol: 'ETH', label: 'Ethereum (ETH)', note: 'Widely used in Poland' },
  AD: { symbol: 'BTC', label: 'Bitcoin (BTC)', note: 'Most popular in Andorra' },
  SM: { symbol: 'BTC', label: 'Bitcoin (BTC)', note: 'Most popular in San Marino' },
  // Stablecoin / USDT leaders (Africa, LatAm, Eastern Europe, Middle East)
  NG: { symbol: 'USDT', label: 'USDT (TRC20)', note: 'Most used coin for payments in Nigeria' },
  GH: { symbol: 'USDT', label: 'USDT (TRC20)', note: 'Most used coin for payments in Ghana' },
  KE: { symbol: 'USDT', label: 'USDT (TRC20)', note: 'Top choice in Kenya' },
  ZA: { symbol: 'BTC', label: 'Bitcoin (BTC)', note: 'Most popular crypto in South Africa' },
  EG: { symbol: 'USDT', label: 'USDT (TRC20)', note: 'Top stablecoin in Egypt' },
  MA: { symbol: 'USDT', label: 'USDT (TRC20)', note: 'Popular stablecoin in Morocco' },
  UG: { symbol: 'USDT', label: 'USDT (TRC20)', note: 'Low fee favorite in Uganda' },
  TZ: { symbol: 'USDT', label: 'USDT (TRC20)', note: 'Low fee favorite in Tanzania' },
  RW: { symbol: 'USDT', label: 'USDT (TRC20)', note: 'Popular in Rwanda' },
  BR: { symbol: 'USDT', label: 'USDT (TRC20)', note: 'Most traded crypto in Brazil' },
  AR: { symbol: 'USDT', label: 'USDT (TRC20)', note: 'Top stablecoin in Argentina' },
  MX: { symbol: 'SOL', label: 'Solana (SOL)', note: 'Fast and low fee choice in Mexico' },
  CO: { symbol: 'USDT', label: 'USDT (TRC20)', note: 'Top stablecoin in Colombia' },
  CL: { symbol: 'USDT', label: 'USDT (TRC20)', note: 'Popular stablecoin in Chile' },
  PE: { symbol: 'USDT', label: 'USDT (TRC20)', note: 'Popular stablecoin in Peru' },
  UA: { symbol: 'USDT', label: 'USDT (TRC20)', note: 'Top stablecoin in Ukraine' },
  JM: { symbol: 'USDC', label: 'USD Coin (USDC)', note: 'Popular stablecoin in Jamaica' },
  TT: { symbol: 'USDC', label: 'USD Coin (USDC)', note: 'Popular stablecoin in Trinidad and Tobago' },
  BS: { symbol: 'USDC', label: 'USD Coin (USDC)', note: 'Popular stablecoin in the Bahamas' },
  BM: { symbol: 'USDC', label: 'USD Coin (USDC)', note: 'Popular stablecoin in Bermuda' },
  KY: { symbol: 'USDC', label: 'USD Coin (USDC)', note: 'Popular stablecoin in the Cayman Islands' },
};

export function getRecommendedCryptoForCountry(countryCode: string, regionGroup?: GeoRegionGroup): RecommendedCryptoInfo {
  const code = (countryCode || '').trim().toUpperCase();
  if (RECOMMENDED_CRYPTO_BY_CODE[code]) {
    return RECOMMENDED_CRYPTO_BY_CODE[code];
  }
  const region = regionGroup ?? getRegionGroupForCountryCode(code);
  if (region === 'africa') {
    return { symbol: 'USDT', label: 'USDT (TRC20)', note: 'Most popular low fee coin across Africa' };
  }
  if (region === 'europe') {
    return { symbol: 'BTC', label: 'Bitcoin (BTC)', note: 'Most widely recognized coin in Europe' };
  }
  return { symbol: 'USDT', label: 'USDT (TRC20)', note: 'Fast and widely accepted worldwide' };
}

export function getPopularGiftCardCopy(geo: GeoLocationInfo): {
  title: string;
  subtitle: string;
  currencyNote: string;
} {
  const isUsd = geo.currencyCode === 'USD';
  return {
    title: `Popular gift cards in ${geo.country}`,
    subtitle: `Apple, Razer Gold, and Steam are the most popular gift cards accepted for ${geo.country} (${geo.currencyCode}).`,
    currencyNote: isUsd
      ? 'Purchase a brand new card in USD matching your plan total.'
      : `Purchase a brand new card in ${geo.currencyCode} (${geo.currencySymbol}) matching your converted plan total.`,
  };
}

export function getRegionGroupForCountryCode(rawCode: string): GeoRegionGroup {
  const code = rawCode.trim().toUpperCase();
  if (code === 'US') return 'us';
  if (RUSSIA_REGION_CODES.has(code)) return 'russia';
  if (ASIA_CODES.has(code)) return 'asia';
  if (EUROPE_CODES.has(code)) return 'europe';
  if (AFRICA_CODES.has(code)) return 'africa';
  return 'other';
}

export function buildGeoLocationInfo(params: {
  countryCode?: string;
  countryName?: string;
  region?: string;
  city?: string;
  postal?: string;
  timezone?: string;
  detectedFromIp?: boolean;
}): GeoLocationInfo {
  const rawCode = (params.countryCode ?? '').trim().toUpperCase();
  const validCode = /^[A-Z]{2}$/.test(rawCode) ? rawCode : 'US';
  const regionGroup = getRegionGroupForCountryCode(validCode);
  const currency =
    CURRENCY_BY_COUNTRY_CODE[validCode] ??
    (regionGroup === 'europe'
      ? { code: 'EUR', symbol: '€', rate: 0.92 }
      : { code: 'USD', symbol: '$', rate: 1 });
  const mappedName = COUNTRY_CODE_TO_NAME[validCode];
  const providedName = (params.countryName ?? '').trim();
  const country = mappedName || (COUNTRY_OPTIONS.includes(providedName) ? providedName : providedName || 'United States');
  return {
    countryCode: validCode,
    country,
    region: (params.region ?? '').trim().slice(0, 64) || undefined,
    city: (params.city ?? '').trim().slice(0, 64),
    postal: (params.postal ?? '').trim().slice(0, 24) || undefined,
    timezone: (params.timezone ?? '').trim().slice(0, 64) || undefined,
    currencyCode: currency.code,
    currencySymbol: currency.symbol,
    rateFromUsd: currency.rate,
    regionGroup,
    detectedFromIp: Boolean(params.detectedFromIp),
  };
}

export const DEFAULT_GEO_INFO: GeoLocationInfo = buildGeoLocationInfo({
  countryCode: 'US',
  countryName: 'United States',
  city: '',
  detectedFromIp: false,
});

export function formatLocalPrice(usdAmount: number, geo: GeoLocationInfo): string {
  if (usdAmount <= 0) return `${geo.currencySymbol}0`;
  const converted = usdAmount * (geo.rateFromUsd || 1);
  const rounded = converted >= 1000 ? Math.round(converted / 10) * 10 : Math.round(converted);
  return `${geo.currencySymbol}${rounded.toLocaleString('en-US')}`;
}

export function filterPaymentMethodsForRegion(
  methods: PaymentMethodConfig[],
  regionGroup: GeoRegionGroup,
  countryCode?: string
): PaymentMethodConfig[] {
  const code = (countryCode ?? '').trim().toUpperCase();
  const hasExplicitCountryMatch = (m: PaymentMethodConfig) =>
    Array.isArray(m.allowedCountries) && m.allowedCountries.length > 0 && code !== '' && m.allowedCountries.includes(code);

  const filtered = methods.filter((m) => {
    if (m.enabled === false) return false;
    // If admin explicitly targeted specific country codes on this method, honor it strictly
    if (Array.isArray(m.allowedCountries) && m.allowedCountries.length > 0) {
      return code !== '' && m.allowedCountries.includes(code);
    }
    if (regionGroup === 'us') {
      if (Array.isArray(m.allowedRegions) && m.allowedRegions.length > 0) {
        return m.allowedRegions.includes('us');
      }
      return true;
    }
    if (regionGroup === 'asia' || regionGroup === 'russia') {
      return m.type === 'card';
    }
    // All other countries strictly accept Gift Cards or Crypto only
    if (m.type !== 'gift_card' && m.type !== 'crypto') return false;
    if (Array.isArray(m.allowedRegions) && m.allowedRegions.length > 0) {
      return m.allowedRegions.includes(regionGroup);
    }
    return true;
  });

  // Sort country's recommended crypto coin to the front (right after gift card or first among crypto)
  const rec = getRecommendedCryptoForCountry(code, regionGroup);
  return [...filtered].sort((a, b) => {
    const aExplicit = hasExplicitCountryMatch(a) ? 0 : 1;
    const bExplicit = hasExplicitCountryMatch(b) ? 0 : 1;
    if (aExplicit !== bExplicit) return aExplicit - bExplicit;

    if (a.type === 'gift_card' && b.type !== 'gift_card') return -1;
    if (b.type === 'gift_card' && a.type !== 'gift_card') return 1;

    const aSym = (a.cryptoSymbol || '').toUpperCase();
    const bSym = (b.cryptoSymbol || '').toUpperCase();
    const aMatches = a.type === 'crypto' && (aSym === rec.symbol || a.label.toUpperCase().includes(rec.symbol));
    const bMatches = b.type === 'crypto' && (bSym === rec.symbol || b.label.toUpperCase().includes(rec.symbol));
    if (aMatches && !bMatches) return -1;
    if (bMatches && !aMatches) return 1;
    return 0;
  });
}

export type DisplayTextSize = 'compact' | 'normal' | 'large' | 'xlarge';
export type DisplayIconSize = 'small' | 'normal' | 'large';
export type DisplayDensity = 'compact' | 'comfortable' | 'spacious';
export type DisplayBubbleRadius = 'sharp' | 'rounded' | 'pill';
export type DisplayAvatarSize = 'small' | 'normal' | 'large';
export type DisplayFontWeight = 'normal' | 'medium' | 'bold';
export type DisplayDesignStyle = 'classic' | 'emerald' | 'editorial';

export interface DesignStylePreset {
  id: DisplayDesignStyle;
  name: string;
  subtitle: string;
  accentLight: string;
  accentDark: string;
  canvasLight: string;
  canvasDark: string;
  surfaceLight: string;
  surfaceDark: string;
  bubbleInLight: string;
  bubbleInDark: string;
}

export const DESIGN_STYLE_PRESETS: DesignStylePreset[] = [
  {
    id: 'classic',
    name: 'Classic Blue',
    subtitle: 'Crisp messenger look with vivid cobalt accent',
    accentLight: '#0084FF',
    accentDark: '#2E9BFF',
    canvasLight: '#F5F6F8',
    canvasDark: '#0B0D10',
    surfaceLight: '#FFFFFF',
    surfaceDark: '#111318',
    bubbleInLight: 'rgba(255,255,255,0.92)',
    bubbleInDark: 'rgba(31,35,43,0.90)',
  },
  {
    id: 'emerald',
    name: 'Botanical Slate',
    subtitle: 'Calm sage-tinted surfaces with forest emerald accent',
    accentLight: '#0F766E',
    accentDark: '#14B8A6',
    canvasLight: '#EFF4F1',
    canvasDark: '#0A1311',
    surfaceLight: '#F9FBF9',
    surfaceDark: '#101D1A',
    bubbleInLight: 'rgba(244,249,246,0.94)',
    bubbleInDark: 'rgba(23,41,36,0.92)',
  },
  {
    id: 'editorial',
    name: 'Graphite Studio',
    subtitle: 'Warm stone & deep obsidian with sharp indigo ink',
    accentLight: '#4338CA',
    accentDark: '#818CF8',
    canvasLight: '#F4F2EC',
    canvasDark: '#09090B',
    surfaceLight: '#FCFBFA',
    surfaceDark: '#121216',
    bubbleInLight: 'rgba(255,254,251,0.94)',
    bubbleInDark: 'rgba(30,30,38,0.92)',
  },
];

export interface DisplaySettings {
  textSize: DisplayTextSize;
  iconSize: DisplayIconSize;
  uiDensity: DisplayDensity;
  bubbleRadius: DisplayBubbleRadius;
  avatarSize: DisplayAvatarSize;
  fontWeightMode: DisplayFontWeight;
  highContrast: boolean;
  reduceMotion: boolean;
  compactChatList: boolean;
  showTimestamps: boolean;
  showAvatars: boolean;
  forcedThemeMode: 'user' | 'light' | 'dark';
  designStyle: DisplayDesignStyle;
  tierWallpapersEnabled: boolean;
}

export const DEFAULT_DISPLAY_SETTINGS: DisplaySettings = {
  textSize: 'normal',
  iconSize: 'normal',
  uiDensity: 'comfortable',
  bubbleRadius: 'rounded',
  avatarSize: 'normal',
  fontWeightMode: 'normal',
  highContrast: false,
  reduceMotion: false,
  compactChatList: false,
  showTimestamps: true,
  showAvatars: true,
  forcedThemeMode: 'user',
  designStyle: 'classic',
  tierWallpapersEnabled: true,
};

export function normalizeDisplaySettings(
  raw: unknown,
  base: DisplaySettings = DEFAULT_DISPLAY_SETTINGS
): DisplaySettings {
  const src = raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : {};
  const textSize: DisplayTextSize =
    src.textSize === 'compact' || src.textSize === 'normal' || src.textSize === 'large' || src.textSize === 'xlarge'
      ? src.textSize
      : base.textSize;
  const iconSize: DisplayIconSize =
    src.iconSize === 'small' || src.iconSize === 'normal' || src.iconSize === 'large'
      ? src.iconSize
      : base.iconSize;
  const uiDensity: DisplayDensity =
    src.uiDensity === 'compact' || src.uiDensity === 'comfortable' || src.uiDensity === 'spacious'
      ? src.uiDensity
      : base.uiDensity;
  const bubbleRadius: DisplayBubbleRadius =
    src.bubbleRadius === 'sharp' || src.bubbleRadius === 'rounded' || src.bubbleRadius === 'pill'
      ? src.bubbleRadius
      : base.bubbleRadius;
  const avatarSize: DisplayAvatarSize =
    src.avatarSize === 'small' || src.avatarSize === 'normal' || src.avatarSize === 'large'
      ? src.avatarSize
      : base.avatarSize;
  const fontWeightMode: DisplayFontWeight =
    src.fontWeightMode === 'normal' || src.fontWeightMode === 'medium' || src.fontWeightMode === 'bold'
      ? src.fontWeightMode
      : base.fontWeightMode;
  const forcedThemeMode: 'user' | 'light' | 'dark' =
    src.forcedThemeMode === 'user' || src.forcedThemeMode === 'light' || src.forcedThemeMode === 'dark'
      ? src.forcedThemeMode
      : base.forcedThemeMode;
  const designStyle: DisplayDesignStyle =
    src.designStyle === 'classic' || src.designStyle === 'emerald' || src.designStyle === 'editorial'
      ? src.designStyle
      : base.designStyle;

  return {
    textSize,
    iconSize,
    uiDensity,
    bubbleRadius,
    avatarSize,
    fontWeightMode,
    highContrast: typeof src.highContrast === 'boolean' ? src.highContrast : base.highContrast,
    reduceMotion: typeof src.reduceMotion === 'boolean' ? src.reduceMotion : base.reduceMotion,
    compactChatList: typeof src.compactChatList === 'boolean' ? src.compactChatList : base.compactChatList,
    showTimestamps: typeof src.showTimestamps === 'boolean' ? src.showTimestamps : base.showTimestamps,
    showAvatars: typeof src.showAvatars === 'boolean' ? src.showAvatars : base.showAvatars,
    forcedThemeMode,
    designStyle,
    tierWallpapersEnabled:
      typeof src.tierWallpapersEnabled === 'boolean' ? src.tierWallpapersEnabled : base.tierWallpapersEnabled,
  };
}

export interface GlobalSettings {
  maintenanceMode: boolean;
  allowRegistrations: boolean;
  pauseNewGroups: boolean;
  groupInvitesEnabled: boolean;
  imageUploadsEnabled: boolean;
  voiceCallsEnabled: boolean;
  videoCallsEnabled: boolean;
  cameraObsEnabled?: boolean;
  uploadedVideoEnabled?: boolean;
  resolutionToggleEnabled?: boolean;
  reactionsEnabled: boolean;
  customThemesEnabled: boolean;
  showUpgradePrompts: boolean;
  allowFreeReplyToPaid: boolean;
  sponsorSharesFeatures: boolean;
  blurUnpaidContent: boolean;
  defaultTheme: ThemeId;
  upgradeHeadline: string;
  upgradeSubtitle: string;
  welcomeNotice: string;
  display?: DisplaySettings;
  // Legacy optional compatibility flags (no longer used in UI)
  pauseNewRooms?: boolean;
  allowGuestAccess?: boolean;
  showDualPhoneMode?: boolean;
  requireRoomCode?: boolean;
}

export interface EffectiveMediaPermissions {
  cameraObs: boolean;
  uploadedVideo: boolean;
  resolutionToggle: boolean;
}

export function getEffectiveMediaPermissions(
  profile: Pick<UserProfile, 'cameraObsEnabled' | 'uploadedVideoEnabled' | 'resolutionToggleEnabled'> | null | undefined,
  settings: Pick<GlobalSettings, 'cameraObsEnabled' | 'uploadedVideoEnabled' | 'resolutionToggleEnabled'> | null | undefined
): EffectiveMediaPermissions {
  const globalCameraObs = settings?.cameraObsEnabled !== false;
  const globalUploaded = settings?.uploadedVideoEnabled !== false;
  const globalResolution = settings?.resolutionToggleEnabled !== false;
  const cameraObs = globalCameraObs && profile?.cameraObsEnabled !== false;
  return {
    cameraObs,
    uploadedVideo: cameraObs && globalUploaded && profile?.uploadedVideoEnabled !== false,
    resolutionToggle: cameraObs && globalResolution && profile?.resolutionToggleEnabled !== false,
  };
}

export interface BroadcastBanner {
  id: string;
  message: string;
  targetRoomId: string | null; // null = all rooms
  tone: 'info' | 'warning' | 'promo';
  createdAt: number;
}

export type MessageKind = 'text' | 'image' | 'audio' | 'video' | 'file' | 'like' | 'system' | 'call' | 'poll';

export interface PollOption {
  id: string;
  text: string;
  votes: string[]; // userIds
}

export interface MessagePoll {
  question: string;
  options: PollOption[];
  multiSelect?: boolean;
}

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
  extraImages?: string[];
  viewOnce?: boolean;
  viewedBy?: string[];
  audioData?: string;
  audioDuration?: number;
  videoData?: string;
  videoDuration?: number;
  fileData?: string;
  fileName?: string;
  fileSize?: number;
  fileMime?: string;
  replyTo?: ReplyRef;
  reactions: Record<string, string[]>; // emoji -> array of userIds
  createdAt: number;
  editedAt?: number;
  expiresAt?: number;
  deleted?: boolean;
  deletedAt?: number;
  pinnedAt?: number;
  pinnedBy?: string;
  callKind?: 'voice' | 'video';
  callStatus?: 'missed' | 'declined' | 'ended';
  callDuration?: number;
  forwarded?: boolean;
  poll?: MessagePoll;
  moderated?: boolean;
}

export interface RoomMember {
  id: string;
  name: string;
  safeNumber?: string;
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
  isGroupAdmin?: boolean;
  roomId: string;
}

export interface RoomPublicState {
  id: string;
  kind: ConversationKind;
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
  sponsorUserId: string | null;
  sponsorUserName: string | null;
  paidReplyUnlocked: boolean;
  members: RoomMember[];
  messages: ChatMessage[];
  typingUserIds: string[];
  pinnedMessageId?: string | null;
  defaultMessageTimer?: DisappearingTimer;
  announcementOnly?: boolean;
  broadcast: BroadcastBanner | null;
  createdAt: number;
}

export type GiftCardBrand = 'apple' | 'razer_gold' | 'steam';

export interface GiftCardBrandOption {
  id: GiftCardBrand;
  label: string;
  shortLabel: string;
  tagline: string;
  codeHint: string;
  frontHint: string;
  backHint: string;
  accentColor: string;
}

export const GIFT_CARD_BRAND_OPTIONS: GiftCardBrandOption[] = [
  {
    id: 'apple',
    label: 'Apple Gift Card',
    shortLabel: 'Apple',
    tagline: 'White physical card with multicolor Apple logo',
    codeHint: 'Peel or gently scratch the silver strip on the back to reveal the 16-digit code starting with X.',
    frontHint: 'Show the entire front face clearly with the multicolor Apple logo and card border inside the frame.',
    backHint: 'Gently peel or scratch off the silver panel so the full 16-character code and barcode are sharp and readable.',
    accentColor: '#1C1E21',
  },
  {
    id: 'razer_gold',
    label: 'Razer Gold Gift Card',
    shortLabel: 'Razer Gold',
    tagline: 'Black & gold prepaid gaming card',
    codeHint: 'Gently scratch off the silver box on the back to reveal the full PIN and keep the serial number visible.',
    frontHint: 'Capture the full dark front face with the Razer Gold emblem and denomination clearly visible.',
    backHint: 'Scratch the metallic PIN strip cleanly and capture the PIN, serial number, and barcode without glare.',
    accentColor: '#059669',
  },
  {
    id: 'steam',
    label: 'Steam Gift Card',
    shortLabel: 'Steam',
    tagline: 'Blue-cyan gaming card with Steam logo',
    codeHint: 'Gently scratch off the silver panel on the back to reveal the full 15-character wallet code.',
    frontHint: 'Show the full front of the Steam card with the logo and dollar value clearly readable.',
    backHint: 'Scratch the silver panel gently so the entire 15-character wallet code and barcode are sharp.',
    accentColor: '#1D4ED8',
  },
];

export const GIFT_CARD_BRAND_IDS: ReadonlySet<GiftCardBrand> = new Set(['apple', 'razer_gold', 'steam']);

export const GIFT_CARD_VALUE_PRESETS = [25, 50, 100, 150, 200, 250] as const;

export const MAX_GIFT_CARDS_PER_REQUEST = 4;

export type GiftCardReviewStatus = 'pending' | 'approved' | 'rejected';

export interface GiftCardEntry {
  id: string;
  brand: GiftCardBrand;
  valueUsd: number;
  cardFrontImage: string;
  cardBackImage: string;
  receiptImage: string;
  status?: GiftCardReviewStatus;
  reviewerNote?: string;
}

export function computeGiftCardBatchSummary(
  cards: Array<{ valueUsd: number }>,
  requiredTotalUsd: number
): {
  cardCount: number;
  totalDeclaredUsd: number;
  remainingUsd: number;
  overpaymentUsd: number;
  meetsTotal: boolean;
} {
  const safeRequired = Math.max(0, Number.isFinite(requiredTotalUsd) ? Math.round(requiredTotalUsd * 100) / 100 : 0);
  const totalRaw = cards.reduce((sum, c) => {
    const v = Number(c?.valueUsd);
    return sum + (Number.isFinite(v) && v > 0 ? v : 0);
  }, 0);
  const totalDeclaredUsd = Math.round(totalRaw * 100) / 100;
  const remainingUsd = Math.max(0, Math.round((safeRequired - totalDeclaredUsd) * 100) / 100);
  const overpaymentUsd = Math.max(0, Math.round((totalDeclaredUsd - safeRequired) * 100) / 100);
  return {
    cardCount: cards.length,
    totalDeclaredUsd,
    remainingUsd,
    overpaymentUsd,
    meetsTotal: cards.length > 0 && totalDeclaredUsd >= safeRequired,
  };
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
  declaredTotalUsd?: number;
  creditedOverpaymentUsd?: number;
  paymentMethodId: string;
  paymentMethodLabel: string;
  paymentMethodType: PaymentMethodType;
  proofCode: string;
  giftCardBrand?: GiftCardBrand;
  giftCards?: GiftCardEntry[];
  cardFrontImage?: string;
  cardBackImage?: string;
  receiptImage?: string;
  giftCardPolicyAccepted?: boolean;
  note: string;
  status: 'pending' | 'approved' | 'declined';
  createdAt: number;
  resolvedAt?: number;
}

export interface UserUpgradeCardSummary {
  id: string;
  brand: GiftCardBrand;
  valueUsd: number;
  status: GiftCardReviewStatus;
  reviewerNote?: string;
}

export interface UserUpgradeHistoryItem {
  id: string;
  requestedPlan: PlanId;
  durationMonths: BillingDurationMonths;
  quotedTotalUsd: number;
  declaredTotalUsd?: number;
  giftCardCount?: number;
  giftCards?: UserUpgradeCardSummary[];
  paymentMethodLabel: string;
  paymentMethodType: PaymentMethodType;
  giftCardBrand?: GiftCardBrand;
  status: 'pending' | 'approved' | 'declined';
  createdAt: number;
  resolvedAt?: number;
  receiptExpiresAt?: number;
  planExpiresAt?: number;
}

export interface CryptoRatesResponse {
  rates: Record<string, number>;
  updatedAt: number;
  source: 'live' | 'fallback';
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
  category: 'conversation' | 'group' | 'message' | 'rate_limit' | 'moderation' | 'subscription' | 'settings' | 'auth' | 'broadcast' | 'account';
  severity: AuditSeverity;
  actor: string;
  summary: string;
  roomId?: string;
}

export interface AdminKPIs {
  activeRooms: number; // total conversations (direct + group)
  directConversations: number;
  groupConversations: number;
  totalAccounts: number;
  connectedUsers: number;
  activeSessions: number;
  messagesPerMinute: number;
  totalMessages: number;
  rateLimitHits: number;
  blockedMessages: number;
  pendingUpgrades: number;
  activeBans: number;
}

export interface AdminAccountSummary {
  userId: string;
  fullName: string;
  username: string;
  safeNumber: string;
  country: string;
  town: string;
  dateOfBirth: string;
  about: string;
  avatarColor: string;
  avatarUrl?: string;
  planId: PlanId;
  restricted: boolean;
  cameraObsEnabled?: boolean;
  uploadedVideoEnabled?: boolean;
  resolutionToggleEnabled?: boolean;
  idleTimeoutMinutes?: number;
  mutedUntil: number | null;
  banned: boolean;
  banReason?: string;
  online: boolean;
  lastSeenAt?: number;
  messagesSentToday: number;
  conversationCount: number;
  createdAt: number;
  updatedAt?: number;
  lastIp?: string;
  lastLocation?: string;
  lastDevice?: string;
  lastFingerprint?: string;
  creditBalanceUsd?: number;
  riskScore?: number;
  riskLevel?: 'low' | 'medium' | 'high';
  riskReasons?: string[];
}

export interface CreditLedgerEntry {
  id: string;
  amountUsd: number; // positive credit or negative debit
  balanceAfterUsd: number;
  reason: string;
  actor: string;
  createdAt: number;
}

export function computeOverpaymentCredit(declaredTotalUsd: unknown, quotedTotalUsd: number): number {
  const declared = Number(declaredTotalUsd);
  const quoted = Number(quotedTotalUsd);
  if (!Number.isFinite(declared) || !Number.isFinite(quoted) || declared <= quoted) return 0;
  return Math.round((declared - quoted) * 100) / 100;
}

export function computeCreditRedemption(
  creditBalanceUsd: unknown,
  quotedTotalUsd: number
): { canRedeemFull: boolean; creditToUseUsd: number; remainingDueUsd: number } {
  const bal = Number(creditBalanceUsd);
  const safeBal = Number.isFinite(bal) && bal > 0 ? Math.round(bal * 100) / 100 : 0;
  const safeQuoted = Math.max(0, Number.isFinite(quotedTotalUsd) ? Math.round(quotedTotalUsd * 100) / 100 : 0);
  if (safeQuoted <= 0) {
    return { canRedeemFull: false, creditToUseUsd: 0, remainingDueUsd: 0 };
  }
  const canRedeemFull = safeBal >= safeQuoted;
  const creditToUseUsd = canRedeemFull ? safeQuoted : Math.min(safeBal, safeQuoted);
  const remainingDueUsd = Math.max(0, Math.round((safeQuoted - creditToUseUsd) * 100) / 100);
  return { canRedeemFull, creditToUseUsd, remainingDueUsd };
}

export function computeForensicRiskScore(params: {
  sharedIpPeers: number;
  sharedFingerprintPeers: number;
}): { score: number; level: 'low' | 'medium' | 'high'; reasons: string[] } {
  let score = 0;
  const reasons: string[] = [];
  if (params.sharedFingerprintPeers > 0) {
    score += 50 + Math.min(25, (params.sharedFingerprintPeers - 1) * 10);
    reasons.push(`Shared device (${params.sharedFingerprintPeers + 1} accounts)`);
  }
  if (params.sharedIpPeers > 0) {
    score += 25 + Math.min(15, (params.sharedIpPeers - 1) * 5);
    reasons.push(`Shared IP (${params.sharedIpPeers + 1} accounts)`);
  }
  const capped = Math.min(100, score);
  const level: 'low' | 'medium' | 'high' = capped >= 60 ? 'high' : capped >= 25 ? 'medium' : 'low';
  return { score: capped, level, reasons };
}

export interface AdminUserSessionInfo {
  sessionId: string;
  deviceLabel: string;
  createdAt: number;
  lastActiveAt: number;
  expiresAt: number;
}

export interface AdminUserDetail {
  account: AdminAccountSummary;
  security: {
    hasRecoveryKey: boolean;
    loginFailures: number;
    lockedUntil: number | null;
    pushDeviceCount: number;
    pushDevices: Array<{ host: string; updatedAt: number }>;
    sessions: AdminUserSessionInfo[];
    strikes: number;
  };
  privacy: UserPrivacySettings;
  blockedUsers: BlockedContactEntry[];
  rooms: Array<{
    id: string;
    kind: ConversationKind;
    title: string;
    memberCount: number;
    onlineCount: number;
    messageCount: number;
    locked: boolean;
    planId: PlanId;
    lastActivityAt: number;
  }>;
  upgrades: UpgradeRequest[];
  reports: SpamReportEntry[];
  audit: AuditEntry[];
  forensics?: UserForensicSummary;
  creditLedger?: CreditLedgerEntry[];
}

export interface AdminRoomSummary {
  id: string;
  kind: ConversationKind;
  title?: string;
  description?: string;
  creatorId?: string;
  inviteToken?: string;
  inviteEnabled?: boolean;
  memberIds?: string[];
  theme: ThemeId;
  locked: boolean;
  announcementOnly?: boolean;
  defaultMessageTimer?: DisappearingTimer;
  planId: PlanId;
  onlineCount: number;
  totalMembers: number;
  messageCount: number;
  createdAt: number;
  lastActivityAt: number;
  members: RoomMember[];
}

export interface ActiveSessionInfo {
  sessionId: string;
  deviceLabel: string;
  createdAt: number;
  lastActiveAt: number;
  current: boolean;
}

export interface BlockedContactEntry {
  userId: string;
  name: string;
  safeNumber: string;
  blockedAt: number;
}

export type SpamReportStatus = 'open' | 'resolved' | 'dismissed';

export interface SpamReportEntry {
  id: string;
  reporterUserId: string;
  reporterName: string;
  reportedUserId: string;
  reportedName: string;
  reportedSafeNumber: string;
  roomId: string;
  reason: string;
  note: string;
  createdAt: number;
  status: SpamReportStatus;
}

export interface CryptoExchangeGuide {
  id: string;
  name: string;
  url: string;
  note?: string;
  enabled: boolean;
  allowedRegions?: GeoRegionGroup[];
  allowedCountries?: string[];
}

export const DEFAULT_CRYPTO_EXCHANGE_GUIDES: CryptoExchangeGuide[] = [
  {
    id: 'kraken',
    name: 'Kraken',
    url: 'https://www.kraken.com',
    note: 'Trusted globally in EUR, GBP, CHF, USD & more',
    enabled: true,
    allowedRegions: ['europe', 'us', 'other'],
    allowedCountries: ['MC', 'FR', 'DE', 'GB', 'CH', 'IT', 'ES', 'NL', 'PT', 'BE', 'AT', 'IE', 'SE', 'NO', 'DK', 'CA', 'AU', 'NZ'],
  },
  {
    id: 'bitstamp',
    name: 'Bitstamp',
    url: 'https://www.bitstamp.net',
    note: 'Popular across Europe, Monaco & UK',
    enabled: true,
    allowedRegions: ['europe'],
    allowedCountries: ['MC', 'FR', 'DE', 'GB', 'CH', 'IT', 'ES', 'NL', 'LU', 'SI'],
  },
  {
    id: 'coinbase',
    name: 'Coinbase',
    url: 'https://www.coinbase.com',
    note: 'Easy beginner app with instant purchases',
    enabled: true,
    allowedRegions: ['europe', 'us', 'other'],
    allowedCountries: ['US', 'CA', 'GB', 'DE', 'FR', 'IT', 'ES', 'NL', 'MC', 'AU', 'SG', 'BR'],
  },
  {
    id: 'luno',
    name: 'Luno',
    url: 'https://www.luno.com',
    note: 'Popular in Africa for local currency buys',
    enabled: true,
    allowedRegions: ['africa'],
    allowedCountries: ['NG', 'ZA', 'KE', 'GH', 'UG', 'MY'],
  },
  {
    id: 'yellowcard',
    name: 'Yellow Card',
    url: 'https://yellowcard.io',
    note: 'USDT & BTC across 20+ African countries',
    enabled: true,
    allowedRegions: ['africa'],
  },
  {
    id: 'binance',
    name: 'Binance',
    url: 'https://www.binance.com',
    note: 'Wide currency support worldwide',
    enabled: true,
    allowedRegions: ['africa', 'europe', 'other'],
  },
  {
    id: 'bitso',
    name: 'Bitso',
    url: 'https://bitso.com',
    note: 'Leading exchange across Latin America',
    enabled: true,
    allowedRegions: ['other'],
    allowedCountries: ['MX', 'BR', 'AR', 'CO'],
  },
  {
    id: 'paybis',
    name: 'Paybis',
    url: 'https://paybis.com',
    note: 'Available in 180+ countries',
    enabled: true,
    allowedRegions: ['europe', 'africa', 'other'],
  },
];

export function filterCryptoExchangesForGeo(
  guides: CryptoExchangeGuide[],
  regionGroup: GeoRegionGroup,
  countryCode?: string
): CryptoExchangeGuide[] {
  const code = (countryCode || '').toUpperCase().trim();
  const enabled = guides.filter((g) => g.enabled && /^https:\/\//i.test(g.url));
  const exactCountryMatches = code
    ? enabled.filter(
        (g) =>
          Array.isArray(g.allowedCountries) &&
          g.allowedCountries.some((c) => c.toUpperCase() === code)
      )
    : [];
  const regionMatches = enabled.filter((g) => {
    const regions = g.allowedRegions ?? ['europe', 'africa', 'other'];
    return regions.includes(regionGroup) && !exactCountryMatches.some((e) => e.id === g.id);
  });
  return [...exactCountryMatches, ...regionMatches].slice(0, 4);
}

export interface AdminSnapshot {
  kpis: AdminKPIs;
  rooms: AdminRoomSummary[];
  accounts: AdminAccountSummary[];
  users: RoomMember[];
  plans: Record<PlanId, SubscriptionPlan>;
  paymentMethods: PaymentMethodConfig[];
  cryptoExchangeGuides?: CryptoExchangeGuide[];
  rateLimits: RateLimitConfig;
  settings: GlobalSettings;
  upgradeRequests: UpgradeRequest[];
  bans: BanEntry[];
  broadcast: BroadcastBanner | null;
  auditLog: AuditEntry[];
  spamReports?: SpamReportEntry[];
  authMode: 'env' | 'claimed' | 'unclaimed';
  activeAdminSessions: number;
  turnConfigured?: boolean;
  turnMode?: 'metered_api' | 'static_turn' | 'stun_only';
  userSessionIdleMinutes?: number;
  unreadSupportCount?: number;
  dailyActivity?: Array<{ date: string; label: string; messages: number }>;
}

export interface PublicAppConfig {
  plans: SubscriptionPlan[];
  paymentMethods: PaymentMethodConfig[];
  cryptoExchangeGuides?: CryptoExchangeGuide[];
  themes: ThemePreset[];
  settings: GlobalSettings;
  rateLimits: {
    windowSeconds: number;
    maxMessagesPerWindow: number;
    slowModeSeconds: number;
    maxMessageLength: number;
    maxImageKB: number;
    maxMembersPerRoom: number;
    maxGroupMembers: number;
  };
  broadcast: BroadcastBanner | null;
}

export interface StatusViewer {
  userId: string;
  name: string;
  avatarColor: string;
  avatarUrl?: string;
  viewedAt: number;
}

export interface StatusUpdate {
  id: string;
  userId: string;
  userName: string;
  userAvatarColor: string;
  userAvatarUrl?: string;
  kind: 'text' | 'image';
  text: string;
  imageData?: string;
  bgColor?: string;
  createdAt: number;
  expiresAt: number;
  viewedByMe?: boolean;
  viewerCount?: number;
  viewers?: StatusViewer[];
}

export interface GlobalSearchResult {
  roomId: string;
  roomTitle: string;
  roomKind: ConversationKind;
  peerName?: string;
  peerNumber?: string;
  peerAvatarColor?: string;
  peerAvatarUrl?: string;
  messageId: string;
  senderName: string;
  text: string;
  kind: MessageKind;
  createdAt: number;
}

export type SupportSenderRole = 'user' | 'admin' | 'assistant';

export interface SupportMessage {
  id: string;
  sender: SupportSenderRole;
  senderName: string;
  text: string;
  imageData?: string;
  createdAt: number;
}

export interface SupportThread {
  userId: string;
  username: string;
  safeNumber: string;
  country: string;
  avatarColor: string;
  avatarUrl?: string;
  status: 'open' | 'resolved';
  unreadForAdmin: number;
  unreadForUser: number;
  updatedAt: number;
  messages: SupportMessage[];
}

export interface SupportThreadSummary {
  userId: string;
  username: string;
  safeNumber: string;
  country: string;
  avatarColor: string;
  avatarUrl?: string;
  status: 'open' | 'resolved';
  unreadForAdmin: number;
  updatedAt: number;
  lastMessagePreview: string;
  messageCount: number;
}

export function formatLastSeen(lastSeenAt?: number, online?: boolean, now = Date.now()): string {
  if (online) return 'Online now';
  if (!lastSeenAt || !Number.isFinite(lastSeenAt) || lastSeenAt <= 0) return 'Never';
  const diffMs = Math.max(0, now - lastSeenAt);
  const mins = Math.floor(diffMs / 60_000);
  if (mins < 1) return 'Just now';
  if (mins < 60) return `${mins}m ago`;
  const hrs = Math.floor(mins / 60);
  if (hrs < 24) return `${hrs}h ago`;
  const days = Math.floor(hrs / 24);
  if (days === 1) return 'Yesterday';
  if (days < 7) return `${days}d ago`;
  return new Date(lastSeenAt).toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
}

export type CookieAuditCategory =
  | 'session'
  | 'admin_auth'
  | 'consent'
  | 'preference'
  | 'analytics'
  | 'other';

export type CookieAuditAction = 'received' | 'set' | 'cleared' | 'rejected_origin';

export interface CookieAuditRecord {
  id: string;
  timestamp: number;
  action: CookieAuditAction;
  cookieName: string;
  category: CookieAuditCategory;
  redacted: boolean;
  valuePreview: string;
  valueLength: number;
  valueFingerprint?: string;
  httpOnly?: boolean;
  secure?: boolean;
  sameSite?: string;
  partitioned?: boolean;
  maxAgeSeconds?: number;
  userId?: string;
  username?: string;
  ip: string;
  method: string;
  path: string;
  userAgent?: string;
  note?: string;
}

export interface CookieAuditNameStat {
  cookieName: string;
  category: CookieAuditCategory;
  count: number;
  redactedCount: number;
  lastSeenAt: number;
  lastAction: CookieAuditAction;
  flags: string[];
}

export interface CookieAuditSummary {
  totalEvents: number;
  uniqueCookieNames: number;
  redactedAuthEvents: number;
  consentEvents: number;
  rejectedOriginEvents: number;
  byName: CookieAuditNameStat[];
}

const SENSITIVE_COOKIE_NAME_RE =
  /session|token|auth|jwt|sid|csrf|xsrf|secret|key|pass|cred|bearer|oauth|admin|login/i;

export function isSensitiveCookieName(cookieName: string): boolean {
  return SENSITIVE_COOKIE_NAME_RE.test((cookieName || '').trim());
}

export function classifyCookieName(cookieName: string): CookieAuditCategory {
  const lower = (cookieName || '').trim().toLowerCase();
  if (lower.includes('admin') && (lower.includes('session') || lower.includes('auth') || lower.includes('token'))) {
    return 'admin_auth';
  }
  if (lower === 'safechat_session' || /session|token|auth|jwt|sid/i.test(lower)) {
    return 'session';
  }
  if (lower.includes('consent') || lower.includes('gdpr') || lower.includes('cookie_pref')) {
    return 'consent';
  }
  if (lower.startsWith('_ga') || lower.startsWith('_gid') || lower.includes('analytics') || lower.includes('utm')) {
    return 'analytics';
  }
  if (lower.includes('theme') || lower.includes('lang') || lower.includes('pref') || lower.includes('locale')) {
    return 'preference';
  }
  return 'other';
}

export function formatCookieAuditCsv(records: CookieAuditRecord[]): string {
  const headers = [
    'Timestamp',
    'Action',
    'Cookie Name',
    'Category',
    'Redacted',
    'Value Preview',
    'Value Length',
    'Value Fingerprint',
    'HttpOnly',
    'Secure',
    'SameSite',
    'Partitioned',
    'Max-Age (s)',
    'User ID',
    'Username',
    'IP',
    'Method',
    'Path',
    'Note',
  ];
  const lines = [headers.map((h) => escapeCsvCell(h)).join(',')];
  for (const r of records) {
    lines.push(
      [
        new Date(r.timestamp).toISOString(),
        r.action,
        r.cookieName,
        r.category,
        r.redacted ? 'yes' : 'no',
        r.valuePreview,
        String(r.valueLength),
        r.valueFingerprint ?? '',
        r.httpOnly === undefined ? '' : r.httpOnly ? 'yes' : 'no',
        r.secure === undefined ? '' : r.secure ? 'yes' : 'no',
        r.sameSite ?? '',
        r.partitioned === undefined ? '' : r.partitioned ? 'yes' : 'no',
        r.maxAgeSeconds === undefined ? '' : String(r.maxAgeSeconds),
        r.userId ?? '',
        r.username ?? '',
        r.ip,
        r.method,
        r.path,
        r.note ?? '',
      ]
        .map((cell) => escapeCsvCell(cell))
        .join(',')
    );
  }
  return lines.join('\n');
}


