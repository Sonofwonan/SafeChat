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
  'China',
  'Japan',
  'South Korea',
  'Philippines',
  'Indonesia',
  'Malaysia',
  'Singapore',
  'Thailand',
  'Vietnam',
  'UAE',
  'Saudi Arabia',
  'Turkey',
  'Russia',
  'Kazakhstan',
  'Ukraine',
  'Belarus',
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
  city: string;
  currencyCode: string;
  currencySymbol: string;
  rateFromUsd: number;
  regionGroup: GeoRegionGroup;
  detectedFromIp: boolean;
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
  RU: { code: 'RUB', symbol: '₽', rate: 95 },
  BY: { code: 'BYN', symbol: 'Br', rate: 3.27 },
  UA: { code: 'UAH', symbol: '₴', rate: 41.5 },
  KZ: { code: 'KZT', symbol: '₸', rate: 490 },
  CN: { code: 'CNY', symbol: '¥', rate: 7.25 },
  JP: { code: 'JPY', symbol: '¥', rate: 152 },
  KR: { code: 'KRW', symbol: '₩', rate: 1380 },
  IN: { code: 'INR', symbol: '₹', rate: 84 },
  PK: { code: 'PKR', symbol: '₨', rate: 278 },
  BD: { code: 'BDT', symbol: '৳', rate: 119 },
  PH: { code: 'PHP', symbol: '₱', rate: 58 },
  ID: { code: 'IDR', symbol: 'Rp', rate: 15800 },
  MY: { code: 'MYR', symbol: 'RM', rate: 4.45 },
  SG: { code: 'SGD', symbol: 'S$', rate: 1.34 },
  TH: { code: 'THB', symbol: '฿', rate: 34.5 },
  VN: { code: 'VND', symbol: '₫', rate: 25300 },
  AE: { code: 'AED', symbol: 'AED ', rate: 3.67 },
  SA: { code: 'SAR', symbol: 'SAR ', rate: 3.75 },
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
  SE: { code: 'SEK', symbol: 'kr ', rate: 10.6 },
  NO: { code: 'NOK', symbol: 'kr ', rate: 10.9 },
  PL: { code: 'PLN', symbol: 'zł', rate: 4.0 },
  CH: { code: 'CHF', symbol: 'CHF ', rate: 0.88 },
  BR: { code: 'BRL', symbol: 'R$', rate: 5.8 },
  MX: { code: 'MXN', symbol: 'MX$', rate: 20 },
  CO: { code: 'COP', symbol: 'COL$', rate: 4250 },
  AR: { code: 'ARS', symbol: 'ARS ', rate: 990 },
  JM: { code: 'JMD', symbol: 'J$', rate: 158 },
  TT: { code: 'TTD', symbol: 'TT$', rate: 6.78 },
};

const COUNTRY_CODE_TO_NAME: Record<string, string> = {
  US: 'United States',
  GB: 'United Kingdom',
  CA: 'Canada',
  AU: 'Australia',
  GH: 'Ghana',
  NG: 'Nigeria',
  KE: 'Kenya',
  ZA: 'South Africa',
  UG: 'Uganda',
  TZ: 'Tanzania',
  RW: 'Rwanda',
  CM: 'Cameroon',
  SN: 'Senegal',
  EG: 'Egypt',
  MA: 'Morocco',
  IN: 'India',
  PK: 'Pakistan',
  BD: 'Bangladesh',
  CN: 'China',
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
  TR: 'Turkey',
  RU: 'Russia',
  KZ: 'Kazakhstan',
  UA: 'Ukraine',
  BY: 'Belarus',
  DE: 'Germany',
  FR: 'France',
  ES: 'Spain',
  IT: 'Italy',
  NL: 'Netherlands',
  SE: 'Sweden',
  NO: 'Norway',
  IE: 'Ireland',
  PL: 'Poland',
  BR: 'Brazil',
  MX: 'Mexico',
  CO: 'Colombia',
  AR: 'Argentina',
  JM: 'Jamaica',
  TT: 'Trinidad and Tobago',
  NZ: 'New Zealand',
};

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
  city?: string;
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
    city: (params.city ?? '').trim().slice(0, 64),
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
  regionGroup: GeoRegionGroup
): PaymentMethodConfig[] {
  if (regionGroup === 'us') {
    // USA users see Gift Cards payment only
    return methods.filter((m) => m.type === 'gift_card');
  }
  if (regionGroup === 'asia' || regionGroup === 'russia') {
    // Asia & Russia users see Card payment only
    return methods.filter((m) => m.type === 'card');
  }
  // Other regions see all enabled non-card options
  return methods.filter((m) => {
    if (m.type === 'card') return false;
    if (Array.isArray(m.allowedRegions) && m.allowedRegions.length > 0) {
      return m.allowedRegions.includes(regionGroup);
    }
    return true;
  });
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
  giftCardBrand?: GiftCardBrand;
  cardFrontImage?: string;
  cardBackImage?: string;
  receiptImage?: string;
  giftCardPolicyAccepted?: boolean;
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
  messagesSentToday: number;
  conversationCount: number;
  createdAt: number;
  updatedAt?: number;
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

export interface AdminSnapshot {
  kpis: AdminKPIs;
  rooms: AdminRoomSummary[];
  accounts: AdminAccountSummary[];
  users: RoomMember[];
  plans: Record<PlanId, SubscriptionPlan>;
  paymentMethods: PaymentMethodConfig[];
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
  dailyActivity?: Array<{ date: string; label: string; messages: number }>;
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
