import { useEffect, useMemo, useRef, useState } from 'react';
import {
  LayoutDashboard,
  MessageSquare,
  Gauge,
  CreditCard,
  Users,
  Megaphone,
  ScrollText,
  Lock,
  Unlock,
  Trash2,
  Send,
  Download,
  LogOut,
  Search,
  RefreshCw,
  Check,
  X,
  Ban,
  VolumeX,
  Volume2,
  UserX,
  Power,
  Plus,
  Copy,
  ShieldBan,
  ShieldCheck,
  Pencil,
  KeyRound,
  Link2,
  UserPlus,
  AlertTriangle,
  ArrowDown,
  ArrowUp,
  Camera,
  Clock,
  Cookie,
  Film,
  Fingerprint,
  Headphones,
  SlidersHorizontal,
} from 'lucide-react';
import type {
  AdminAccountSummary,
  AdminSnapshot,
  ChatMessage,
  CookieAuditCategory,
  CookieAuditRecord,
  CookieAuditSummary,
  CryptoExchangeGuide,
  DisplaySettings,
  GeoRegionGroup,
  GlobalSettings,
  PaymentMethodConfig,
  PaymentMethodType,
  PlanId,
  RateLimitConfig,
  RoomPublicState,
  SpamReportStatus,
  SubscriptionPlan,
  SupportThread,
  SupportThreadSummary,
  ThemeId,
} from '../../shared/types';
import {
  BILLING_DURATIONS,
  DEFAULT_DISPLAY_SETTINGS,
  DEFAULT_IDLE_TIMEOUT_MINUTES,
  MAX_IDLE_TIMEOUT_MINUTES,
  MIN_SUBSCRIPTION_TOTAL,
  THEME_PRESETS,
  formatIdleTimeoutLabel,
  formatIdleTimeoutShort,
  formatLastSeen,
  formatSafeNumber,
  getPlanTermQuote,
  normalizeDisplaySettings,
} from '../../shared/types';
import { formatTime, getWsUrl } from '../lib/ws';
import { Avatar } from './Avatar';
import { AdminAlertsAndInstallControls } from './AdminAlertsAndInstallControls';
import { AdminUserControlCenter } from './AdminUserControlCenter';
import { DisplaySettingsTab } from './DisplaySettingsTab';
import { type AdminAlertItem, showAdminDesktopNotification } from '../lib/adminPushAlerts';
import { AdminExportMenu } from './admin/AdminExportMenu';
import { AdminQuickSearch } from './admin/AdminQuickSearch';
import { AdminSecurityCenter, type SystemHealthData } from './admin/AdminSecurityCenter';
import { AdminBulkActionsBar, type BulkAccountAction } from './admin/AdminBulkActionsBar';

type AdminTab =
  | 'overview'
  | 'monitor'
  | 'support'
  | 'rate_limits'
  | 'subscriptions'
  | 'users'
  | 'broadcast'
  | 'display'
  | 'security'
  | 'audit';

interface AdminConsoleProps {
  onSignOut: () => void;
  onSessionExpired: () => void;
  onBackToChat: () => void;
  onConfigChanged?: () => void;
}

const REGION_OPTIONS: Array<{ id: GeoRegionGroup; label: string }> = [
  { id: 'us', label: 'USA' },
  { id: 'asia', label: 'Asia' },
  { id: 'russia', label: 'Russia' },
  { id: 'europe', label: 'Europe' },
  { id: 'africa', label: 'Africa' },
  { id: 'other', label: 'Other' },
];

type NavGroup = 'Operations' | 'People & Revenue' | 'Security & Trust' | 'Platform';

const NAV_GROUPS: NavGroup[] = [
  'Operations',
  'People & Revenue',
  'Security & Trust',
  'Platform',
];

const NAV_ITEMS: Array<{
  id: AdminTab;
  label: string;
  group: NavGroup;
  icon: typeof LayoutDashboard;
}> = [
  { id: 'overview', label: 'Overview', group: 'Operations', icon: LayoutDashboard },
  { id: 'monitor', label: 'Conversations', group: 'Operations', icon: MessageSquare },
  { id: 'support', label: 'Support', group: 'Operations', icon: Headphones },
  { id: 'users', label: 'Accounts & Bans', group: 'People & Revenue', icon: Users },
  { id: 'subscriptions', label: 'Subscriptions', group: 'People & Revenue', icon: CreditCard },
  { id: 'broadcast', label: 'Broadcasts', group: 'People & Revenue', icon: Megaphone },
  { id: 'security', label: 'Security Center', group: 'Security & Trust', icon: ShieldCheck },
  { id: 'rate_limits', label: 'Limits & Safety', group: 'Security & Trust', icon: Gauge },
  { id: 'audit', label: 'Audit & System', group: 'Security & Trust', icon: ScrollText },
  { id: 'display', label: 'Display', group: 'Platform', icon: SlidersHorizontal },
];

const VALID_ADMIN_TABS: AdminTab[] = NAV_ITEMS.map((item) => item.id);

export function AdminConsole({ onSignOut, onSessionExpired, onBackToChat, onConfigChanged }: AdminConsoleProps) {
  const [tab, setTab] = useState<AdminTab>('overview');
  const [forensicSummary, setForensicSummary] = useState<{
    trackedUsers: number;
    totalEvents: number;
    sharedIpCount: number;
    sharedFingerprintCount: number;
    sharedIps: Array<{ ip: string; userIds: string[]; usernames: string[] }>;
    sharedFingerprints: Array<{ fingerprint: string; userIds: string[]; usernames: string[] }>;
  } | null>(null);
  const [forensicDrillOpen, setForensicDrillOpen] = useState<null | 'ips' | 'fingerprints'>(null);
  const [cookieReport, setCookieReport] = useState<{ summary: CookieAuditSummary; entries: CookieAuditRecord[] } | null>(null);
  const [cookieSearch, setCookieSearch] = useState('');
  const [cookieCategoryFilter, setCookieCategoryFilter] = useState<'all' | CookieAuditCategory>('all');
  const [cookieLoading, setCookieLoading] = useState(false);
  const [cardRejectDraft, setCardRejectDraft] = useState<{ requestId: string; cardId: string; note: string } | null>(null);
  const [cardReviewBusyKey, setCardReviewBusyKey] = useState<string | null>(null);
  const [snapshot, setSnapshot] = useState<AdminSnapshot | null>(null);
  const [wsLive, setWsLive] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [toast, setToast] = useState<{ text: string; tone: 'success' | 'error' } | null>(null);
  const [adminAlerts, setAdminAlerts] = useState<AdminAlertItem[]>([]);
  const [unreadAlerts, setUnreadAlerts] = useState(0);
  const adminWsRef = useRef<WebSocket | null>(null);

  // Live Monitor state
  const [roomSearch, setRoomSearch] = useState('');
  const [convoFilter, setConvoFilter] = useState<'all' | 'direct' | 'group'>('all');
  const [selectedRoomId, setSelectedRoomId] = useState<string | null>(null);
  const [selectedBulkRoomIds, setSelectedBulkRoomIds] = useState<string[]>([]);
  const [bulkBusy, setBulkBusy] = useState(false);
  const [inspectedRoom, setInspectedRoom] = useState<RoomPublicState | null>(null);
  const [systemMsgDraft, setSystemMsgDraft] = useState('');
  const [editingMsgId, setEditingMsgId] = useState<string | null>(null);
  const [editingMsgText, setEditingMsgText] = useState('');
  const [groupTitleDraft, setGroupTitleDraft] = useState('');
  const [groupDescDraft, setGroupDescDraft] = useState('');
  const [addMemberNumber, setAddMemberNumber] = useState('');
  const [globalNoticeDraft, setGlobalNoticeDraft] = useState('');

  // Editable forms state
  const [rateDraft, setRateDraft] = useState<RateLimitConfig | null>(null);
  const [blockedWordsInput, setBlockedWordsInput] = useState('');
  const [settingsDraft, setSettingsDraft] = useState<GlobalSettings | null>(null);
  const [plansDraft, setPlansDraft] = useState<Record<PlanId, SubscriptionPlan> | null>(null);
  const [methodsDraft, setMethodsDraft] = useState<PaymentMethodConfig[] | null>(null);
  const [newMethod, setNewMethod] = useState<{
    type: PaymentMethodType;
    label: string;
    networkOrRegion: string;
    instructions: string;
    proofLabel: string;
    allowedRegions: GeoRegionGroup[];
  }>({
    type: 'crypto',
    label: '',
    networkOrRegion: '',
    instructions: '',
    proofLabel: 'Transaction Hash / Reference',
    allowedRegions: ['us', 'asia', 'russia', 'europe', 'africa', 'other'],
  });

  // Rich Subscriptions panel state
  const [subSection, setSubSection] = useState<'requests' | 'methods' | 'plans'>('requests');
  const [upgradeStatusFilter, setUpgradeStatusFilter] = useState<'all' | 'pending' | 'approved' | 'declined'>('all');
  const [upgradeTypeFilter, setUpgradeTypeFilter] = useState<'all' | PaymentMethodType>('all');
  const [upgradeSearch, setUpgradeSearch] = useState('');
  const [subscriberSearch, setSubscriberSearch] = useState('');
  const [reviewTarget, setReviewTarget] = useState<{ id: string; decision: 'approve' | 'decline'; userName: string } | null>(null);
  const [reviewNoteDraft, setReviewNoteDraft] = useState('');
  const [planBusyUserId, setPlanBusyUserId] = useState<string | null>(null);

  // Accounts & Bans state
  const [userSearch, setUserSearch] = useState('');
  const [userRiskyOnly, setUserRiskyOnly] = useState(false);
  const [userSortByRisk, setUserSortByRisk] = useState(false);
  const [selectedBulkUserIds, setSelectedBulkUserIds] = useState<string[]>([]);
  const [bulkUserBusy, setBulkUserBusy] = useState(false);
  const [systemHealth, setSystemHealth] = useState<SystemHealthData | null>(null);
  const [healthLoading, setHealthLoading] = useState(false);
  const [banReasonDraft, setBanReasonDraft] = useState('Repeated policy violation');
  const [editingAccount, setEditingAccount] = useState<AdminAccountSummary | null>(null);
  const [accountEditDraft, setAccountEditDraft] = useState({
    fullName: '',
    username: '',
    country: '',
    town: '',
    about: '',
    planId: 'free' as PlanId,
    restricted: false,
    cameraObsEnabled: true,
    uploadedVideoEnabled: true,
    resolutionToggleEnabled: true,
    idleTimeoutMinutes: DEFAULT_IDLE_TIMEOUT_MINUTES,
  });
  const [featureBusyKey, setFeatureBusyKey] = useState<string | null>(null);
  const [timeoutBusy, setTimeoutBusy] = useState(false);
  const [customTimeoutInput, setCustomTimeoutInput] = useState('');
  const [resetPasswordTarget, setResetPasswordTarget] = useState<AdminAccountSummary | null>(null);
  const [resetPasswordValue, setResetPasswordValue] = useState('');

  // Broadcast state
  const [bcastMsg, setBcastMsg] = useState('');
  const [bcastTarget, setBcastTarget] = useState('');
  const [bcastTone, setBcastTone] = useState<'info' | 'warning' | 'promo'>('info');

  // Audit & System state
  const [auditSearch, setAuditSearch] = useState('');
  const [auditCat, setAuditCat] = useState<string>('all');
  const [reportFilter, setReportFilter] = useState<'all' | 'open' | 'resolved'>('open');
  const [newAdminPassword, setNewAdminPassword] = useState('');
  const [proofPreview, setProofPreview] = useState<{ src: string; label: string } | null>(null);

  // Support Inbox state
  const [supportThreads, setSupportThreads] = useState<SupportThreadSummary[]>([]);
  const [activeSupportUserId, setActiveSupportUserId] = useState<string | null>(null);
  const [activeSupportThread, setActiveSupportThread] = useState<SupportThread | null>(null);
  const [supportReplyDraft, setSupportReplyDraft] = useState('');
  const [supportBusy, setSupportBusy] = useState(false);

  // Crypto Exchange Guides state
  const [exchangesDraft, setExchangesDraft] = useState<CryptoExchangeGuide[] | null>(null);
  const [newExchange, setNewExchange] = useState({
    name: '',
    url: '',
    note: '',
    allowedCountries: '',
    allowedRegions: ['europe', 'africa', 'other'] as GeoRegionGroup[],
  });

  const selectedRoomRef = useRef<string | null>(null);
  selectedRoomRef.current = selectedRoomId;
  const activeSupportUserRef = useRef<string | null>(null);
  activeSupportUserRef.current = activeSupportUserId;
  const refreshSnapshotRef = useRef<(manual?: boolean) => Promise<void>>(async () => {});

  function showToast(text: string, tone: 'success' | 'error' = 'success') {
    setToast({ text, tone });
    setTimeout(() => setToast(null), 3500);
  }

  async function adminFetch(path: string, init?: RequestInit) {
    const res = await fetch(path, {
      ...init,
      credentials: 'same-origin',
      headers: {
        'Content-Type': 'application/json',
        'X-Requested-With': 'SafeChat',
        ...(init?.headers ?? {}),
      },
    });
    if (res.status === 401) {
      onSessionExpired();
      throw new Error('Admin session expired.');
    }
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error || 'Request failed.');
    return data;
  }

  function hydrateDrafts(next: AdminSnapshot, force = false) {
    setRateDraft((prev) =>
      force || !prev ? { ...next.rateLimits, blockedWords: [...next.rateLimits.blockedWords] } : prev
    );
    setBlockedWordsInput((prev) =>
      force || !prev ? next.rateLimits.blockedWords.join(', ') : prev
    );
    setSettingsDraft((prev) => (force || !prev ? { ...next.settings } : prev));
    setPlansDraft((prev) =>
      force || !prev
        ? {
            free: { ...next.plans.free, termPrices: { ...next.plans.free.termPrices } },
            pro: { ...next.plans.pro, termPrices: { ...next.plans.pro.termPrices } },
            business: { ...next.plans.business, termPrices: { ...next.plans.business.termPrices } },
          }
        : prev
    );
    setMethodsDraft((prev) =>
      force || !prev ? next.paymentMethods.map((pm) => ({ ...pm })) : prev
    );
    setExchangesDraft((prev) =>
      force || !prev
        ? (next.cryptoExchangeGuides ?? []).map((g) => ({
            ...g,
            allowedRegions: g.allowedRegions ? [...g.allowedRegions] : ['europe', 'africa', 'other'],
            allowedCountries: g.allowedCountries ? [...g.allowedCountries] : [],
          }))
        : prev
    );
  }

  // Initial fetch + live Admin WebSocket stream (authenticates via HttpOnly cookie automatically)
  useEffect(() => {
    let closed = false;
    let ws: WebSocket | null = null;
    let timer: ReturnType<typeof setTimeout> | null = null;

    adminFetch('/api/admin/snapshot')
      .then((snap: AdminSnapshot) => {
        if (closed) return;
        setSnapshot(snap);
        hydrateDrafts(snap);
        if (!selectedRoomRef.current && snap.rooms.length > 0) {
          setSelectedRoomId(snap.rooms[0].id);
        }
      })
      .catch(() => {});

    function connectWs() {
      if (closed) return;
      ws = new WebSocket(getWsUrl('/ws-admin'));
      adminWsRef.current = ws;
      ws.onmessage = (event) => {
        let data: Record<string, unknown>;
        try {
          data = JSON.parse(event.data) as Record<string, unknown>;
        } catch {
          return;
        }
        if (data.type === 'admin:authed' || data.type === 'admin:snapshot') {
          setWsLive(true);
          const snap = data.snapshot as AdminSnapshot;
          setSnapshot(snap);
          hydrateDrafts(snap);
          if (data.type === 'admin:authed' && selectedRoomRef.current) {
            const roomIdToLoad = selectedRoomRef.current;
            adminFetch(`/api/admin/conversations/${encodeURIComponent(roomIdToLoad)}/messages`)
              .then((d) => {
                if (closed || selectedRoomRef.current !== roomIdToLoad) return;
                const convo = (d.conversation ?? d.room) as RoomPublicState;
                setInspectedRoom(convo);
                setGroupTitleDraft(convo.title || '');
                setGroupDescDraft(convo.description || '');
              })
              .catch(() => {});
          }
        } else if (data.type === 'admin:room_message' && data.message) {
          const msg = data.message as ChatMessage;
          if (selectedRoomRef.current === msg.roomId) {
            setInspectedRoom((prev) => {
              if (!prev || prev.id !== msg.roomId) return prev;
              const idx = prev.messages.findIndex((m) => m.id === msg.id);
              if (idx >= 0) {
                const next = [...prev.messages];
                next[idx] = msg;
                return { ...prev, messages: next };
              }
              return { ...prev, messages: [...prev.messages, msg] };
            });
          }
        } else if (data.type === 'support:updated') {
          adminFetch('/api/admin/support/threads')
            .then((d) => {
              if (!closed && Array.isArray(d.threads)) {
                setSupportThreads(d.threads as SupportThreadSummary[]);
              }
            })
            .catch(() => {});
          const updatedUid = typeof data.userId === 'string' ? data.userId : '';
          if (updatedUid && activeSupportUserRef.current === updatedUid) {
            adminFetch(`/api/admin/support/${encodeURIComponent(updatedUid)}`)
              .then((d) => {
                if (!closed && d.thread) setActiveSupportThread(d.thread as SupportThread);
              })
              .catch(() => {});
          }
        } else if (data.type === 'admin:alert' && data.alert) {
          const raw = data.alert as Partial<AdminAlertItem>;
          const item: AdminAlertItem = {
            id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
            title: String(raw.title || 'Admin Update'),
            body: String(raw.body || 'New activity in SafeChat.'),
            tab: String(raw.tab || 'overview'),
            roomId: typeof raw.roomId === 'string' && raw.roomId ? raw.roomId : undefined,
            category: String(raw.category || 'general'),
            urgent: Boolean(raw.urgent),
            timestamp: Number(raw.timestamp) || Date.now(),
          };
          setAdminAlerts((prev) => [item, ...prev].slice(0, 40));
          setUnreadAlerts((n) => n + 1);
          showToast(`${item.title}: ${item.body}`);
          if (typeof document !== 'undefined' && (document.hidden || !document.hasFocus())) {
            showAdminDesktopNotification(item, () => {
              if (VALID_ADMIN_TABS.includes(item.tab as AdminTab)) setTab(item.tab as AdminTab);
              if (item.roomId) setSelectedRoomId(item.roomId);
            });
          }
        }
      };
      ws.onclose = () => {
        setWsLive(false);
        if (adminWsRef.current === ws) adminWsRef.current = null;
        if (!closed) {
          timer = setTimeout(connectWs, 2500);
        }
      };
    }

    connectWs();

    return () => {
      closed = true;
      if (timer) clearTimeout(timer);
      ws?.close();
      adminWsRef.current = null;
    };
  }, []);

  // Route tapped background push notifications straight to the target Admin tab & room
  useEffect(() => {
    if (typeof navigator === 'undefined' || !('serviceWorker' in navigator)) return;
    const validTabs: AdminTab[] = VALID_ADMIN_TABS;
    const onSwMessage = (event: MessageEvent) => {
      const msg = event.data as {
        type?: string;
        tab?: string;
        roomId?: string;
        title?: string;
        body?: string;
        category?: string;
        urgent?: boolean;
        timestamp?: number;
      } | null;
      if (!msg) return;
      if (msg.type === 'OPEN_ADMIN_TAB') {
        if (msg.tab && validTabs.includes(msg.tab as AdminTab)) {
          setTab(msg.tab as AdminTab);
        }
        if (msg.roomId) {
          setSelectedRoomId(msg.roomId);
        }
      } else if (msg.type === 'ADMIN_PUSH') {
        const item: AdminAlertItem = {
          id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
          title: msg.title || 'Admin Update',
          body: msg.body || 'New activity in SafeChat.',
          tab: msg.tab || 'overview',
          roomId: msg.roomId || undefined,
          category: msg.category || 'general',
          urgent: Boolean(msg.urgent),
          timestamp: Number(msg.timestamp) || Date.now(),
        };
        setAdminAlerts((prev) => {
          // Avoid duplicates when both WS and SW push arrive close together
          if (prev.some((p) => p.title === item.title && p.body === item.body && Math.abs(p.timestamp - item.timestamp) < 5000)) {
            return prev;
          }
          return [item, ...prev].slice(0, 40);
        });
      }
    };
    navigator.serviceWorker.addEventListener('message', onSwMessage);
    navigator.serviceWorker.ready
      .then((reg) => {
        reg.active?.postMessage({ type: 'AUTH_STATE', role: 'admin', authenticated: true });
      })
      .catch(() => {});
    return () => {
      navigator.serviceWorker.removeEventListener('message', onSwMessage);
      navigator.serviceWorker.ready
        .then((reg) => {
          reg.active?.postMessage({ type: 'AUTH_STATE', role: 'admin', authenticated: false });
        })
        .catch(() => {});
    };
  }, []);

  // Load selected conversation transcript whenever selection changes
  useEffect(() => {
    if (!selectedRoomId) {
      setInspectedRoom(null);
      return;
    }
    let active = true;
    adminFetch(`/api/admin/conversations/${encodeURIComponent(selectedRoomId)}/messages`)
      .then((data) => {
        if (active) {
          const convo = (data.conversation ?? data.room) as RoomPublicState;
          setInspectedRoom(convo);
          setGroupTitleDraft(convo.title || '');
          setGroupDescDraft(convo.description || '');
        }
      })
      .catch(() => {
        if (active) setInspectedRoom(null);
      });
    return () => {
      active = false;
    };
  }, [selectedRoomId, snapshot?.rooms.length]);

  async function refreshSnapshot(manual = false) {
    if (manual) setRefreshing(true);
    try {
      const snap: AdminSnapshot = await adminFetch('/api/admin/snapshot');
      setSnapshot(snap);
      hydrateDrafts(snap, manual);
      onConfigChanged?.();
      if (adminWsRef.current && adminWsRef.current.readyState === WebSocket.OPEN) {
        adminWsRef.current.send(JSON.stringify({ type: 'admin:request_snapshot' }));
      }
      const roomIdToLoad = selectedRoomRef.current;
      if (roomIdToLoad) {
        const d = await adminFetch(`/api/admin/conversations/${encodeURIComponent(roomIdToLoad)}/messages`).catch(
          () => null
        );
        if (d) {
          const convo = (d.conversation ?? d.room) as RoomPublicState;
          setInspectedRoom(convo);
          setGroupTitleDraft(convo.title || '');
          setGroupDescDraft(convo.description || '');
        } else {
          setInspectedRoom(null);
        }
      } else if (snap.rooms.length > 0) {
        setSelectedRoomId(snap.rooms[0].id);
      }
      if (manual) showToast('Dashboard refreshed.');
    } catch (err) {
      if (manual) {
        showToast(err instanceof Error ? err.message : 'Failed to refresh dashboard.', 'error');
      }
    } finally {
      if (manual) setRefreshing(false);
    }
  }
  refreshSnapshotRef.current = refreshSnapshot;

  // Keep admin dashboard automatically fresh like the client panel (without resetting unsaved drafts)
  useEffect(() => {
    const silentRefresh = () => {
      if (document.visibilityState === 'visible') {
        void refreshSnapshotRef.current(false);
      }
    };
    const intervalId = window.setInterval(silentRefresh, 10_000);
    window.addEventListener('focus', silentRefresh);
    document.addEventListener('visibilitychange', silentRefresh);
    return () => {
      window.clearInterval(intervalId);
      window.removeEventListener('focus', silentRefresh);
      document.removeEventListener('visibilitychange', silentRefresh);
    };
  }, []);

  useEffect(() => {
    if (tab !== 'users' && selectedBulkUserIds.length > 0) {
      setSelectedBulkUserIds([]);
    }
  }, [tab, selectedBulkUserIds.length]);

  useEffect(() => {
    if (tab !== 'audit' && tab !== 'security') return;
    let cancelled = false;
    if (tab === 'security') {
      setHealthLoading(true);
      void adminFetch('/api/admin/system/health')
        .then((data) => {
          if (!cancelled && data?.ok) {
            setSystemHealth(data as SystemHealthData);
          }
        })
        .catch(() => {
          // non-blocking health fetch
        })
        .finally(() => {
          if (!cancelled) setHealthLoading(false);
        });
    }
    void adminFetch('/api/admin/forensics/summary')
      .then((data) => {
        if (!cancelled && data && typeof data.totalEvents === 'number') {
          setForensicSummary({
            trackedUsers: Number(data.trackedUsers) || 0,
            totalEvents: Number(data.totalEvents) || 0,
            sharedIpCount: Number(data.sharedIpCount) || 0,
            sharedFingerprintCount: Number(data.sharedFingerprintCount) || 0,
            sharedIps: Array.isArray(data.sharedIps) ? data.sharedIps : [],
            sharedFingerprints: Array.isArray(data.sharedFingerprints) ? data.sharedFingerprints : [],
          });
        }
      })
      .catch(() => {
        // non-blocking summary badge
      });
    setCookieLoading(true);
    void adminFetch('/api/admin/cookies')
      .then((data) => {
        if (!cancelled && data?.summary && Array.isArray(data?.entries)) {
          setCookieReport({ summary: data.summary, entries: data.entries });
        }
      })
      .catch(() => {
        // non-blocking cookie report load
      })
      .finally(() => {
        if (!cancelled) setCookieLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [tab]);

  // --- Action Handlers ---
  async function updateSettingsPatch(patch: Partial<GlobalSettings>, label: string) {
    try {
      const data = await adminFetch('/api/admin/settings', {
        method: 'PATCH',
        body: JSON.stringify(patch),
      });
      setSettingsDraft(data.settings);
      await refreshSnapshot();
      showToast(label);
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Failed to update settings.', 'error');
    }
  }

  async function applyDisplaySettings(next: DisplaySettings, label = 'Display settings applied live.') {
    const normalized = normalizeDisplaySettings(next, DEFAULT_DISPLAY_SETTINGS);
    setSettingsDraft((prev) => (prev ? { ...prev, display: normalized } : prev));
    await updateSettingsPatch({ display: normalized }, label);
  }

  async function saveRateLimits() {
    if (!rateDraft) return;
    try {
      const words = blockedWordsInput
        .split(',')
        .map((w) => w.trim().toLowerCase())
        .filter(Boolean);
      const data = await adminFetch('/api/admin/rate-limits', {
        method: 'PATCH',
        body: JSON.stringify({ ...rateDraft, blockedWords: words }),
      });
      setRateDraft(data.rateLimits);
      setBlockedWordsInput(data.rateLimits.blockedWords.join(', '));
      await refreshSnapshot();
      showToast('Rate limits and safety rules applied live.');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Could not save rate limits.', 'error');
    }
  }

  async function savePlan(planId: PlanId) {
    if (!plansDraft) return;
    try {
      const data = await adminFetch(`/api/admin/plans/${planId}`, {
        method: 'PUT',
        body: JSON.stringify(plansDraft[planId]),
      });
      setPlansDraft((prev) => (prev ? { ...prev, [planId]: data.plan } : prev));
      await refreshSnapshot();
      showToast(`${data.plan.name} plan updated live.`);
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Could not update plan.', 'error');
    }
  }

  async function resolveUpgrade(id: string, decision: 'approve' | 'decline', adminNote = '') {
    try {
      await adminFetch(`/api/admin/upgrades/${encodeURIComponent(id)}/resolve`, {
        method: 'POST',
        body: JSON.stringify({ decision, adminNote: adminNote.trim() || undefined }),
      });
      setReviewTarget(null);
      setReviewNoteDraft('');
      await refreshSnapshot();
      showToast(`Upgrade request ${decision === 'approve' ? 'approved' : 'declined'}.`);
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Failed to process request.', 'error');
    }
  }

  async function quickChangeUserPlan(userId: string, nextPlan: PlanId, userName: string) {
    setPlanBusyUserId(userId);
    try {
      await adminFetch(`/api/admin/accounts/${encodeURIComponent(userId)}`, {
        method: 'PATCH',
        body: JSON.stringify({ planId: nextPlan }),
      });
      await refreshSnapshot();
      showToast(`${userName} moved to ${nextPlan === 'business' ? 'Plus' : nextPlan === 'pro' ? 'Standard' : 'Free'}.`);
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Could not update user plan.', 'error');
    } finally {
      setPlanBusyUserId(null);
    }
  }

  function exportUpgradesCsv() {
    if (!snapshot) return;
    const esc = (v: unknown) => `"${String(v ?? '').replaceAll('"', '""')}"`;
    const rows = [
      ['ID', 'User', 'Room', 'Plan', 'Months', 'Amount USD', 'Method', 'Type', 'Proof', 'Status', 'Note', 'Created', 'Resolved'].map(esc).join(','),
      ...snapshot.upgradeRequests.map((r) =>
        [
          r.id,
          r.userName,
          r.roomId,
          r.requestedPlan,
          r.durationMonths,
          r.quotedTotalUsd,
          r.paymentMethodLabel,
          r.paymentMethodType,
          r.proofCode,
          r.status,
          r.note,
          new Date(r.createdAt).toISOString(),
          r.resolvedAt ? new Date(r.resolvedAt).toISOString() : '',
        ]
          .map(esc)
          .join(',')
      ),
    ];
    const blob = new Blob([rows.join('\n')], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `safechat-payments-${new Date().toISOString().slice(0, 10)}.csv`;
    link.click();
    URL.revokeObjectURL(url);
    showToast('Payment history exported as CSV.');
  }

  async function exportAllForensics(format: 'csv' | 'json') {
    try {
      const res = await fetch(`/api/admin/forensics/export?format=${format}`, {
        credentials: 'same-origin',
        headers: { 'X-Requested-With': 'SafeChat' },
      });
      if (res.status === 401) {
        onSessionExpired();
        throw new Error('Admin session expired.');
      }
      if (!res.ok) {
        const errData = await res.json().catch(() => ({}));
        throw new Error(errData.error || 'Could not export forensics.');
      }
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = `safechat-forensics-all-users-${new Date().toISOString().slice(0, 10)}.${format}`;
      link.click();
      URL.revokeObjectURL(url);
      showToast(`Exported all user forensic logs (${format.toUpperCase()}).`);
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Could not export forensics.', 'error');
    }
  }

  async function refreshCookieAudit() {
    setCookieLoading(true);
    try {
      const data = await adminFetch('/api/admin/cookies');
      if (data && data.summary && Array.isArray(data.entries)) {
        setCookieReport({ summary: data.summary, entries: data.entries });
      }
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Could not load cookie audit log.', 'error');
    } finally {
      setCookieLoading(false);
    }
  }

  async function exportCookiesCsv() {
    try {
      const res = await fetch('/api/admin/cookies/export', {
        credentials: 'same-origin',
        headers: { 'X-Requested-With': 'SafeChat' },
      });
      if (res.status === 401) {
        onSessionExpired();
        throw new Error('Admin session expired.');
      }
      if (!res.ok) {
        const errData = await res.json().catch(() => ({}));
        throw new Error(errData.error || 'Could not export cookie audit log.');
      }
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = `safechat-cookies-${new Date().toISOString().slice(0, 10)}.csv`;
      link.click();
      URL.revokeObjectURL(url);
      showToast('Exported cookie audit log (CSV).');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Could not export cookie audit log.', 'error');
    }
  }

  async function clearCookieAudit() {
    setCookieLoading(true);
    try {
      const res = await adminFetch('/api/admin/cookies/clear', {
        method: 'POST',
      });
      await refreshCookieAudit();
      showToast(`Cleared ${res?.cleared ?? 0} cookie audit event(s).`);
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Could not clear cookie audit log.', 'error');
      setCookieLoading(false);
    }
  }

  async function reviewUpgradeCard(
    requestId: string,
    cardId: string,
    status: 'pending' | 'approved' | 'rejected',
    reviewerNote?: string
  ) {
    const busyKey = `${requestId}:${cardId}`;
    setCardReviewBusyKey(busyKey);
    try {
      await adminFetch(`/api/admin/upgrades/${encodeURIComponent(requestId)}/cards/${encodeURIComponent(cardId)}`, {
        method: 'PATCH',
        body: JSON.stringify({ status, reviewerNote: reviewerNote?.trim() || undefined }),
      });
      setCardRejectDraft(null);
      await refreshSnapshot();
      showToast(status === 'approved' ? 'Card marked approved.' : status === 'rejected' ? 'Card marked rejected.' : 'Card reset to pending.');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Could not update card status.', 'error');
    } finally {
      setCardReviewBusyKey(null);
    }
  }

  function openAccountByUserId(userId: string) {
    const acc = snapshot?.accounts.find((a) => a.userId === userId);
    if (!acc) {
      showToast('Account not found in current snapshot.', 'error');
      return;
    }
    setEditingAccount(acc);
  }

  async function deleteUpgrade(id: string) {
    try {
      await adminFetch(`/api/admin/upgrades/${encodeURIComponent(id)}`, { method: 'DELETE' });
      await refreshSnapshot();
      showToast('Upgrade request deleted.');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Failed to delete request.', 'error');
    }
  }

  async function clearResolvedUpgrades() {
    try {
      const data = await adminFetch('/api/admin/upgrades/clear-resolved', { method: 'POST' });
      await refreshSnapshot();
      showToast(`Cleared ${data.removedCount ?? 0} resolved requests.`);
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Failed to clear resolved requests.', 'error');
    }
  }

  async function savePaymentMethod(method: PaymentMethodConfig) {
    try {
      await adminFetch(`/api/admin/payment-methods/${encodeURIComponent(method.id)}`, {
        method: 'PUT',
        body: JSON.stringify(method),
      });
      await refreshSnapshot();
      showToast(`${method.label} updated live.`);
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Could not save payment method.', 'error');
    }
  }

  async function addPaymentMethod(e: React.FormEvent) {
    e.preventDefault();
    if (!newMethod.label.trim()) return;
    try {
      const isGiftCard = newMethod.type === 'gift_card';
      const data = await adminFetch('/api/admin/payment-methods', {
        method: 'POST',
        body: JSON.stringify({
          ...newMethod,
          networkOrRegion:
            newMethod.networkOrRegion.trim() || (isGiftCard ? 'Apple · Razer Gold · Steam' : ''),
          proofLabel: isGiftCard ? 'Scanned Card & Receipt Photos' : newMethod.proofLabel,
          enabled: true,
          requiresProofCode: !isGiftCard,
        }),
      });
      setMethodsDraft((prev) => [...(prev ?? []), data.paymentMethod as PaymentMethodConfig]);
      setNewMethod({
        type: 'crypto',
        label: '',
        networkOrRegion: '',
        instructions: '',
        proofLabel: 'Transaction Hash / Reference',
        allowedRegions: ['us', 'asia', 'russia', 'europe', 'africa', 'other'],
      });
      await refreshSnapshot();
      showToast(`Added ${data.paymentMethod.label}.`);
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Could not add payment method.', 'error');
    }
  }

  async function movePaymentMethod(idx: number, direction: -1 | 1) {
    if (!methodsDraft) return;
    const targetIdx = idx + direction;
    if (targetIdx < 0 || targetIdx >= methodsDraft.length) return;
    const next = [...methodsDraft];
    const [moved] = next.splice(idx, 1);
    next.splice(targetIdx, 0, moved);
    setMethodsDraft(next);
    try {
      await adminFetch('/api/admin/payment-methods/reorder', {
        method: 'POST',
        body: JSON.stringify({ orderedIds: next.map((m) => m.id) }),
      });
      await refreshSnapshot();
      showToast('Payment method order updated.');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Could not reorder payment methods.', 'error');
    }
  }

  async function duplicatePaymentMethod(method: PaymentMethodConfig) {
    try {
      const data = await adminFetch('/api/admin/payment-methods', {
        method: 'POST',
        body: JSON.stringify({
          label: `${method.label} Copy`,
          type: method.type,
          enabled: false,
          networkOrRegion: method.networkOrRegion,
          instructions: method.instructions,
          requiresProofCode: method.requiresProofCode,
          proofLabel: method.proofLabel,
          allowedRegions: method.allowedRegions ?? [],
          allowedCountries: method.allowedCountries ?? [],
          cryptoSymbol: method.cryptoSymbol ?? '',
          currencyHint: method.currencyHint ?? '',
          badgeText: method.badgeText ?? '',
        }),
      });
      setMethodsDraft((prev) => [...(prev ?? []), data.paymentMethod as PaymentMethodConfig]);
      await refreshSnapshot();
      showToast(`Duplicated ${method.label}.`);
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Could not duplicate payment method.', 'error');
    }
  }

  async function deletePaymentMethod(id: string) {
    try {
      await adminFetch(`/api/admin/payment-methods/${encodeURIComponent(id)}`, { method: 'DELETE' });
      setMethodsDraft((prev) => (prev ? prev.filter((m) => m.id !== id) : prev));
      await refreshSnapshot();
      showToast('Payment method removed.');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Could not remove payment method.', 'error');
    }
  }

  async function saveExchangeGuide(guide: CryptoExchangeGuide) {
    try {
      await adminFetch(`/api/admin/crypto-exchanges/${encodeURIComponent(guide.id)}`, {
        method: 'PUT',
        body: JSON.stringify({
          name: guide.name,
          url: guide.url,
          note: guide.note ?? '',
          enabled: guide.enabled,
          allowedRegions: guide.allowedRegions ?? ['europe', 'africa', 'other'],
          allowedCountries: guide.allowedCountries ?? [],
        }),
      });
      await refreshSnapshot();
      showToast(`Saved ${guide.name}.`);
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Could not save exchange link.', 'error');
    }
  }

  async function addExchangeGuide(e: React.FormEvent) {
    e.preventDefault();
    if (!newExchange.name.trim() || !newExchange.url.trim()) {
      showToast('Enter an exchange name and https:// URL.', 'error');
      return;
    }
    try {
      const codes = newExchange.allowedCountries
        .split(/[,\s]+/)
        .map((s) => s.trim().toUpperCase())
        .filter(Boolean);
      const data = await adminFetch('/api/admin/crypto-exchanges', {
        method: 'POST',
        body: JSON.stringify({
          name: newExchange.name.trim(),
          url: newExchange.url.trim(),
          note: newExchange.note.trim(),
          enabled: true,
          allowedRegions: newExchange.allowedRegions,
          allowedCountries: codes,
        }),
      });
      setExchangesDraft((prev) => [...(prev ?? []), data.guide as CryptoExchangeGuide]);
      setNewExchange({
        name: '',
        url: '',
        note: '',
        allowedCountries: '',
        allowedRegions: ['europe', 'africa', 'other'],
      });
      await refreshSnapshot();
      showToast('Added crypto exchange link.');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Could not add exchange link.', 'error');
    }
  }

  async function deleteExchangeGuide(id: string) {
    try {
      await adminFetch(`/api/admin/crypto-exchanges/${encodeURIComponent(id)}`, { method: 'DELETE' });
      setExchangesDraft((prev) => (prev ? prev.filter((g) => g.id !== id) : prev));
      await refreshSnapshot();
      showToast('Exchange link removed.');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Could not remove exchange link.', 'error');
    }
  }

  async function loadSupportThreads() {
    try {
      const d = await adminFetch('/api/admin/support/threads');
      if (Array.isArray(d.threads)) {
        setSupportThreads(d.threads as SupportThreadSummary[]);
      }
    } catch {
      // silent
    }
  }

  async function openSupportThread(userId: string) {
    setActiveSupportUserId(userId);
    try {
      const d = await adminFetch(`/api/admin/support/${encodeURIComponent(userId)}`);
      if (d.thread) {
        setActiveSupportThread(d.thread as SupportThread);
        await loadSupportThreads();
        await refreshSnapshot();
      }
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Could not open support chat.', 'error');
    }
  }

  async function sendSupportReply(e: React.FormEvent) {
    e.preventDefault();
    if (!activeSupportUserId || !supportReplyDraft.trim() || supportBusy) return;
    setSupportBusy(true);
    try {
      const d = await adminFetch(`/api/admin/support/${encodeURIComponent(activeSupportUserId)}/reply`, {
        method: 'POST',
        body: JSON.stringify({ text: supportReplyDraft.trim() }),
      });
      if (d.thread) setActiveSupportThread(d.thread as SupportThread);
      setSupportReplyDraft('');
      await loadSupportThreads();
      showToast('Support reply sent live.');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Could not send reply.', 'error');
    } finally {
      setSupportBusy(false);
    }
  }

  async function setSupportThreadStatus(userId: string, status: 'open' | 'resolved') {
    try {
      const d = await adminFetch(`/api/admin/support/${encodeURIComponent(userId)}/status`, {
        method: 'POST',
        body: JSON.stringify({ status }),
      });
      if (d.thread) setActiveSupportThread(d.thread as SupportThread);
      await loadSupportThreads();
      await refreshSnapshot();
      showToast(`Support chat marked ${status}.`);
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Could not update status.', 'error');
    }
  }

  function copyProofCode(code: string) {
    navigator.clipboard?.writeText(code).catch(() => {});
    showToast('Copied to clipboard.');
  }

  async function sendRoomSystemMsg(e: React.FormEvent) {
    e.preventDefault();
    if (!selectedRoomId || !systemMsgDraft.trim()) return;
    try {
      await adminFetch(`/api/admin/conversations/${encodeURIComponent(selectedRoomId)}/system-message`, {
        method: 'POST',
        body: JSON.stringify({ text: systemMsgDraft.trim() }),
      });
      setSystemMsgDraft('');
      showToast('Admin notice sent into conversation.');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Failed to send notice.', 'error');
    }
  }

  async function handleRoomAction(roomId: string, action: 'lock' | 'unlock' | 'clear' | 'close') {
    try {
      if (action === 'lock' || action === 'unlock') {
        await adminFetch(`/api/admin/conversations/${encodeURIComponent(roomId)}/lock`, {
          method: 'POST',
          body: JSON.stringify({ locked: action === 'lock' }),
        });
        showToast(action === 'lock' ? `Conversation ${roomId} locked.` : `Conversation ${roomId} unlocked.`);
      } else if (action === 'clear') {
        await adminFetch(`/api/admin/conversations/${encodeURIComponent(roomId)}/clear`, { method: 'POST' });
        showToast(`Cleared history in ${roomId}.`);
      } else {
        await adminFetch(`/api/admin/conversations/${encodeURIComponent(roomId)}/close`, { method: 'POST' });
        setSelectedRoomId(null);
        setInspectedRoom(null);
        showToast(`Deleted conversation ${roomId}.`);
      }
      await refreshSnapshot();
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Conversation action failed.', 'error');
    }
  }

  async function handleSetRoomPlan(roomId: string, planId: PlanId) {
    try {
      await adminFetch(`/api/admin/conversations/${encodeURIComponent(roomId)}/plan`, {
        method: 'POST',
        body: JSON.stringify({ planId }),
      });
      await refreshSnapshot();
      showToast(`Conversation set to ${planId.toUpperCase()}.`);
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Could not update plan.', 'error');
    }
  }

  async function handleSaveGroupMeta(e: React.FormEvent) {
    e.preventDefault();
    if (!inspectedRoom || inspectedRoom.kind !== 'group') return;
    try {
      const data = await adminFetch(`/api/admin/conversations/${encodeURIComponent(inspectedRoom.id)}`, {
        method: 'PATCH',
        body: JSON.stringify({ title: groupTitleDraft.trim(), description: groupDescDraft.trim() }),
      });
      if (data.conversation) setInspectedRoom(data.conversation as RoomPublicState);
      await refreshSnapshot();
      showToast('Group details updated.');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Could not update group.', 'error');
    }
  }

  async function handleAdminGroupInvite(action: 'toggle' | 'rotate') {
    if (!inspectedRoom || inspectedRoom.kind !== 'group') return;
    try {
      const payload =
        action === 'toggle'
          ? { inviteEnabled: !inspectedRoom.inviteEnabled }
          : { rotateInvite: true };
      const data = await adminFetch(`/api/admin/conversations/${encodeURIComponent(inspectedRoom.id)}`, {
        method: 'PATCH',
        body: JSON.stringify(payload),
      });
      if (data.conversation) setInspectedRoom(data.conversation as RoomPublicState);
      await refreshSnapshot();
      showToast(action === 'toggle' ? 'Group invite setting updated.' : 'Invite link regenerated.');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Invite update failed.', 'error');
    }
  }

  async function handleAdminAddMember(e: React.FormEvent) {
    e.preventDefault();
    if (!inspectedRoom || !addMemberNumber.trim()) return;
    try {
      const data = await adminFetch(`/api/admin/conversations/${encodeURIComponent(inspectedRoom.id)}/members/add`, {
        method: 'POST',
        body: JSON.stringify({ safeNumber: addMemberNumber.trim() }),
      });
      setAddMemberNumber('');
      if (data.conversation) setInspectedRoom(data.conversation as RoomPublicState);
      await refreshSnapshot();
      showToast('Member added to group.');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Could not add member.', 'error');
    }
  }

  async function handleAdminRemoveMember(userId: string) {
    if (!inspectedRoom) return;
    try {
      const data = await adminFetch(`/api/admin/conversations/${encodeURIComponent(inspectedRoom.id)}/members/remove`, {
        method: 'POST',
        body: JSON.stringify({ userId }),
      });
      if (data.conversation) setInspectedRoom(data.conversation as RoomPublicState);
      await refreshSnapshot();
      showToast('Member removed from group.');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Could not remove member.', 'error');
    }
  }

  async function handleSaveEditedMessage(roomId: string, messageId: string) {
    if (!editingMsgText.trim()) return;
    try {
      const data = await adminFetch(
        `/api/admin/conversations/${encodeURIComponent(roomId)}/messages/${encodeURIComponent(messageId)}`,
        {
          method: 'PATCH',
          body: JSON.stringify({ text: editingMsgText.trim() }),
        }
      );
      setInspectedRoom((prev) =>
        prev
          ? {
              ...prev,
              messages: prev.messages.map((m) => (m.id === messageId ? (data.message as ChatMessage) : m)),
            }
          : prev
      );
      setEditingMsgId(null);
      setEditingMsgText('');
      showToast('Message edited live.');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Could not edit message.', 'error');
    }
  }

  async function handleDeleteMessage(roomId: string, messageId: string) {
    try {
      await adminFetch(
        `/api/admin/conversations/${encodeURIComponent(roomId)}/messages/${encodeURIComponent(messageId)}`,
        { method: 'DELETE' }
      );
      setInspectedRoom((prev) =>
        prev ? { ...prev, messages: prev.messages.filter((m) => m.id !== messageId) } : prev
      );
      showToast('Message removed.');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Could not delete message.', 'error');
    }
  }

  // Emergency & System actions
  async function handleLockAll(locked: boolean) {
    try {
      const data = await adminFetch('/api/admin/conversations/lock-all', {
        method: 'POST',
        body: JSON.stringify({ locked }),
      });
      await refreshSnapshot();
      showToast(`${locked ? 'Locked' : 'Unlocked'} ${data.count ?? 0} conversations.`);
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Bulk lock failed.', 'error');
    }
  }

  async function handleBroadcastSystemNotice(e: React.FormEvent) {
    e.preventDefault();
    if (!globalNoticeDraft.trim()) return;
    try {
      const data = await adminFetch('/api/admin/conversations/broadcast-system', {
        method: 'POST',
        body: JSON.stringify({ text: globalNoticeDraft.trim() }),
      });
      setGlobalNoticeDraft('');
      await refreshSnapshot();
      showToast(`Notice delivered to ${data.count ?? 0} conversations.`);
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Failed to send global notice.', 'error');
    }
  }

  async function handleForceLogoutAll() {
    try {
      const data = await adminFetch('/api/admin/system/force-logout-all', { method: 'POST' });
      await refreshSnapshot();
      showToast(`Signed out ${data.revokedSessions ?? 0} active sessions.`);
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Force sign-out failed.', 'error');
    }
  }

  async function handleResetAllQuotas() {
    try {
      await adminFetch('/api/admin/system/reset-quotas', { method: 'POST' });
      await refreshSnapshot();
      showToast('All daily message quotas reset.');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Quota reset failed.', 'error');
    }
  }

  async function handleClearAuditLog() {
    try {
      await adminFetch('/api/admin/system/clear-audit', { method: 'POST' });
      await refreshSnapshot();
      showToast('Audit log cleared.');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Failed to clear audit log.', 'error');
    }
  }

  async function handleRevokeOtherAdmins() {
    try {
      const data = await adminFetch('/api/admin/system/revoke-other-admins', { method: 'POST' });
      await refreshSnapshot();
      showToast(`Revoked ${data.revoked ?? 0} other admin session(s).`);
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Failed to revoke sessions.', 'error');
    }
  }

  async function handleChangeAdminPassword(e: React.FormEvent) {
    e.preventDefault();
    if (newAdminPassword.length < 8) {
      showToast('Admin password must be at least 8 characters.', 'error');
      return;
    }
    try {
      await adminFetch('/api/admin/system/change-password', {
        method: 'POST',
        body: JSON.stringify({ newPassword: newAdminPassword }),
      });
      setNewAdminPassword('');
      showToast('Admin password updated.');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Could not change admin password.', 'error');
    }
  }

  function openAccountEditor(acc: AdminAccountSummary) {
    setEditingAccount(acc);
    setAccountEditDraft({
      fullName: acc.fullName,
      username: acc.username,
      country: acc.country,
      town: acc.town,
      about: acc.about,
      planId: acc.planId,
      restricted: acc.restricted,
      cameraObsEnabled: acc.cameraObsEnabled !== false,
      uploadedVideoEnabled: acc.uploadedVideoEnabled !== false,
      resolutionToggleEnabled: acc.resolutionToggleEnabled !== false,
      idleTimeoutMinutes: acc.idleTimeoutMinutes ?? DEFAULT_IDLE_TIMEOUT_MINUTES,
    });
    setCustomTimeoutInput(String(acc.idleTimeoutMinutes ?? DEFAULT_IDLE_TIMEOUT_MINUTES));
  }

  function openClientProfileByUserId(userId: string) {
    const found = snapshot?.accounts.find((a) => a.userId === userId);
    if (found) openAccountEditor(found);
  }

  async function handleSetAccountIdleTimeout(acc: AdminAccountSummary, minutes: number) {
    if (!Number.isFinite(minutes) || minutes < 0 || minutes > MAX_IDLE_TIMEOUT_MINUTES) {
      showToast(`Enter 0 for Never, or 1 to ${MAX_IDLE_TIMEOUT_MINUTES} minutes.`, 'error');
      return;
    }
    const cleanMinutes = Math.round(minutes);
    const prevMinutes = accountEditDraft.idleTimeoutMinutes;
    setTimeoutBusy(true);
    setAccountEditDraft((prev) => ({ ...prev, idleTimeoutMinutes: cleanMinutes }));
    setCustomTimeoutInput(String(cleanMinutes));
    try {
      await adminFetch(`/api/admin/accounts/${encodeURIComponent(acc.userId)}`, {
        method: 'PATCH',
        body: JSON.stringify({ idleTimeoutMinutes: cleanMinutes }),
      });
      await refreshSnapshot();
      setEditingAccount((prev) =>
        prev && prev.userId === acc.userId ? { ...prev, idleTimeoutMinutes: cleanMinutes } : prev
      );
      showToast(
        cleanMinutes === 0
          ? `Inactivity timeout disabled for ${acc.username}.`
          : `Inactivity timeout set to ${formatIdleTimeoutLabel(cleanMinutes)} for ${acc.username}.`
      );
    } catch (err) {
      setAccountEditDraft((prev) => ({ ...prev, idleTimeoutMinutes: prevMinutes }));
      setCustomTimeoutInput(String(prevMinutes));
      showToast(err instanceof Error ? err.message : 'Could not update inactivity timeout.', 'error');
    } finally {
      setTimeoutBusy(false);
    }
  }

  async function handleToggleAccountFeature(
    acc: AdminAccountSummary,
    key: 'cameraObsEnabled' | 'uploadedVideoEnabled' | 'resolutionToggleEnabled',
    label: string
  ) {
    const current = accountEditDraft[key];
    const nextValue = !current;
    setFeatureBusyKey(key);
    setAccountEditDraft((prev) => ({ ...prev, [key]: nextValue }));
    try {
      await adminFetch(`/api/admin/accounts/${encodeURIComponent(acc.userId)}`, {
        method: 'PATCH',
        body: JSON.stringify({ [key]: nextValue }),
      });
      await refreshSnapshot();
      setEditingAccount((prev) => (prev && prev.userId === acc.userId ? { ...prev, [key]: nextValue } : prev));
      showToast(`${label} ${nextValue ? 'enabled' : 'disabled'} for ${acc.username}.`);
    } catch (err) {
      setAccountEditDraft((prev) => ({ ...prev, [key]: current }));
      showToast(err instanceof Error ? err.message : 'Could not update feature control.', 'error');
    } finally {
      setFeatureBusyKey(null);
    }
  }

  async function handleSaveAccountEdit(e: React.FormEvent) {
    e.preventDefault();
    if (!editingAccount) return;
    try {
      await adminFetch(`/api/admin/accounts/${encodeURIComponent(editingAccount.userId)}`, {
        method: 'PATCH',
        body: JSON.stringify(accountEditDraft),
      });
      setEditingAccount(null);
      await refreshSnapshot();
      showToast('Client profile updated.');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Could not update account.', 'error');
    }
  }

  async function handleSubmitPasswordReset(e: React.FormEvent) {
    e.preventDefault();
    if (!resetPasswordTarget) return;
    try {
      await adminFetch(`/api/admin/accounts/${encodeURIComponent(resetPasswordTarget.userId)}/reset-password`, {
        method: 'POST',
        body: JSON.stringify({ newPassword: resetPasswordValue }),
      });
      setResetPasswordTarget(null);
      setResetPasswordValue('');
      await refreshSnapshot();
      showToast(`Password reset for ${resetPasswordTarget.username}.`);
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Password reset failed.', 'error');
    }
  }

  async function handleForceLogoutAccount(acc: AdminAccountSummary) {
    try {
      await adminFetch(`/api/admin/accounts/${encodeURIComponent(acc.userId)}/logout`, { method: 'POST' });
      await refreshSnapshot();
      showToast(`Signed out ${acc.username}.`);
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Force sign-out failed.', 'error');
    }
  }

  async function handleDeleteAccount(acc: AdminAccountSummary) {
    try {
      await adminFetch(`/api/admin/accounts/${encodeURIComponent(acc.userId)}`, { method: 'DELETE' });
      await refreshSnapshot();
      showToast(`Deleted account ${acc.username}.`);
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Could not delete account.', 'error');
    }
  }

  async function handleUserAction(
    userId: string,
    userName: string,
    action: 'mute' | 'unmute' | 'restrict' | 'unrestrict' | 'kick' | 'ban' | 'plan',
    extra?: { minutes?: number; planId?: PlanId; reason?: string }
  ) {
    try {
      if (action === 'mute') {
        await adminFetch(`/api/admin/users/${encodeURIComponent(userId)}/mute`, {
          method: 'POST',
          body: JSON.stringify({ minutes: extra?.minutes ?? 5 }),
        });
        showToast(`Muted ${userName} for ${extra?.minutes ?? 5} min.`);
      } else if (action === 'unmute') {
        await adminFetch(`/api/admin/users/${encodeURIComponent(userId)}/unmute`, { method: 'POST' });
        showToast(`Unmuted ${userName}.`);
      } else if (action === 'restrict' || action === 'unrestrict') {
        const restricted = action === 'restrict';
        await adminFetch(`/api/admin/users/${encodeURIComponent(userId)}/restrict`, {
          method: 'POST',
          body: JSON.stringify({ restricted }),
        });
        showToast(restricted ? `Restricted ${userName} from messaging.` : `Allowed ${userName} to message again.`);
      } else if (action === 'kick') {
        await adminFetch(`/api/admin/users/${encodeURIComponent(userId)}/kick`, { method: 'POST' });
        showToast(`Kicked ${userName}.`);
      } else if (action === 'ban') {
        await adminFetch(`/api/admin/users/${encodeURIComponent(userId)}/ban`, {
          method: 'POST',
          body: JSON.stringify({ userName, reason: extra?.reason || banReasonDraft.trim() || 'Violated SafeChat rules' }),
        });
        showToast(`Banned ${userName}.`);
      } else if (action === 'plan' && extra?.planId) {
        await adminFetch(`/api/admin/users/${encodeURIComponent(userId)}/plan`, {
          method: 'POST',
          body: JSON.stringify({ planId: extra.planId }),
        });
        showToast(
          extra.planId === 'free'
            ? `${userName} set to Unsubscribed (Free).`
            : `${userName} set to Subscribed (${extra.planId === 'business' ? 'Plus' : 'Standard'}).`
        );
      }
      await refreshSnapshot();
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'User action failed.', 'error');
    }
  }

  async function handleUnban(userId: string) {
    try {
      await adminFetch(`/api/admin/bans/${encodeURIComponent(userId)}`, { method: 'DELETE' });
      await refreshSnapshot();
      showToast('User unbanned.');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Could not unban user.', 'error');
    }
  }

  async function handlePushBroadcast(e: React.FormEvent) {
    e.preventDefault();
    if (!bcastMsg.trim()) return;
    try {
      await adminFetch('/api/admin/broadcast', {
        method: 'POST',
        body: JSON.stringify({
          message: bcastMsg.trim(),
          targetRoomId: bcastTarget.trim() || null,
          tone: bcastTone,
        }),
      });
      setBcastMsg('');
      await refreshSnapshot();
      showToast('Broadcast pushed live.');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Could not send broadcast.', 'error');
    }
  }

  async function handleClearBroadcast() {
    try {
      await adminFetch('/api/admin/broadcast', { method: 'DELETE' });
      await refreshSnapshot();
      showToast('Broadcast cleared.');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Failed to clear broadcast.', 'error');
    }
  }

  async function handleExportJson() {
    try {
      const data = await adminFetch('/api/admin/export');
      const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `safechat-export-${new Date().toISOString().slice(0, 10)}.json`;
      a.click();
      URL.revokeObjectURL(url);
      showToast('Snapshot exported as JSON.');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Export failed.', 'error');
    }
  }

  function downloadCsvFile(filename: string, headers: string[], rows: Array<Array<string | number | boolean>>) {
    const esc = (v: string | number | boolean) => `"${String(v ?? '').replace(/"/g, '""')}"`;
    const csv = [headers.map(esc).join(','), ...rows.map((r) => r.map(esc).join(','))].join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    a.click();
    URL.revokeObjectURL(url);
  }

  function handleExportUsersCsv() {
    const accounts = snapshot?.accounts ?? [];
    downloadCsvFile(
      `safechat-users-${new Date().toISOString().slice(0, 10)}.csv`,
      ['User ID', 'Username', 'Full Name', 'SafeNumber', 'Country', 'Plan', 'Messages Today', 'Online', 'Last Seen', 'Banned', 'Restricted'],
      accounts.map((a) => [
        a.userId,
        a.username,
        a.fullName,
        a.safeNumber,
        a.country,
        a.planId,
        a.messagesSentToday,
        a.online,
        a.online ? 'Online now' : a.lastSeenAt ? new Date(a.lastSeenAt).toISOString() : 'Never',
        a.banned,
        a.restricted,
      ])
    );
    showToast(`Exported ${accounts.length} users as CSV.`);
  }

  function handleExportAuditCsv() {
    const log = snapshot?.auditLog ?? [];
    downloadCsvFile(
      `safechat-audit-${new Date().toISOString().slice(0, 10)}.csv`,
      ['Timestamp', 'Category', 'Severity', 'Actor', 'Message', 'Room ID'],
      log.map((e) => [
        new Date(e.timestamp).toISOString(),
        e.category,
        e.severity,
        e.actor,
        e.summary,
        e.roomId ?? '',
      ])
    );
    showToast(`Exported ${log.length} audit entries as CSV.`);
  }

  function handleExportPaymentsCsv() {
    const list = snapshot?.upgradeRequests ?? [];
    downloadCsvFile(
      `safechat-payments-${new Date().toISOString().slice(0, 10)}.csv`,
      ['Request ID', 'User', 'Plan', 'Duration (mo)', 'Quoted USD', 'Declared USD', 'Method', 'Proof Code', 'Status', 'Created'],
      list.map((r) => [
        r.id,
        r.userName,
        r.requestedPlan,
        r.durationMonths,
        r.quotedTotalUsd,
        r.declaredTotalUsd ?? '',
        r.paymentMethodLabel,
        r.proofCode,
        r.status,
        new Date(r.createdAt).toISOString(),
      ])
    );
    showToast(`Exported ${list.length} payment records as CSV.`);
  }

  async function refreshSystemHealth() {
    setHealthLoading(true);
    try {
      const data = await adminFetch('/api/admin/system/health');
      if (data?.ok) {
        setSystemHealth(data as SystemHealthData);
        showToast('System health refreshed.');
      }
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Could not load system health.', 'error');
    } finally {
      setHealthLoading(false);
    }
  }

  async function handleBulkUserAction(payload: {
    action: BulkAccountAction;
    planId?: PlanId;
    creditAmount?: number;
    reason?: string;
  }) {
    if (selectedBulkUserIds.length === 0 || bulkUserBusy) return;
    setBulkUserBusy(true);
    try {
      const res = await adminFetch('/api/admin/accounts/bulk', {
        method: 'POST',
        body: JSON.stringify({
          ...payload,
          userIds: selectedBulkUserIds,
        }),
      });
      setSelectedBulkUserIds([]);
      await refreshSnapshot();
      const label =
        payload.action === 'revoke_sessions'
          ? 'Revoked sessions for'
          : payload.action === 'set_plan'
          ? `Set plan to ${payload.planId} for`
          : payload.action === 'grant_credit'
          ? `Granted $${Number(payload.creditAmount ?? 0).toFixed(2)} credit to`
          : payload.action === 'unban'
          ? 'Unbanned'
          : 'Banned';
      const skippedText = res.skipped ? ` (${res.skipped} skipped)` : '';
      showToast(`${label} ${res.affected ?? 0} account${res.affected === 1 ? '' : 's'}${skippedText}.`);
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Bulk account action failed.', 'error');
    } finally {
      setBulkUserBusy(false);
    }
  }

  async function handleBulkRoomAction(action: 'lock' | 'unlock' | 'clear') {
    if (selectedBulkRoomIds.length === 0 || bulkBusy) return;
    setBulkBusy(true);
    try {
      const res = await adminFetch('/api/admin/rooms/bulk', {
        method: 'POST',
        body: JSON.stringify({ action, roomIds: selectedBulkRoomIds }),
      });
      setSelectedBulkRoomIds([]);
      await refreshSnapshot();
      showToast(`Applied ${action} to ${res.affected ?? 0} conversations.`);
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Bulk action failed.', 'error');
    } finally {
      setBulkBusy(false);
    }
  }

  // Filtered lists
  const filteredRooms = useMemo(() => {
    const q = roomSearch.trim().toLowerCase();
    const list = snapshot?.rooms ?? [];
    return list.filter((r) => {
      const kind = r.kind === 'group' ? 'group' : 'direct';
      if (convoFilter !== 'all' && kind !== convoFilter) return false;
      if (!q) return true;
      return (
        r.id.toLowerCase().includes(q) ||
        (r.title ?? '').toLowerCase().includes(q) ||
        r.members.some((m) => m.name.toLowerCase().includes(q))
      );
    });
  }, [snapshot?.rooms, roomSearch, convoFilter]);

  const filteredAccounts = useMemo(() => {
    const q = userSearch.trim().toLowerCase();
    let list = snapshot?.accounts ?? [];
    if (userRiskyOnly) {
      list = list.filter((a) => (a.riskScore ?? 0) > 0);
    }
    if (q) {
      list = list.filter(
        (a) =>
          a.username.toLowerCase().includes(q) ||
          a.fullName.toLowerCase().includes(q) ||
          a.safeNumber.includes(q.replace(/\D/g, '') || q) ||
          a.country.toLowerCase().includes(q) ||
          a.town.toLowerCase().includes(q) ||
          a.planId.toLowerCase().includes(q)
      );
    }
    if (userSortByRisk) {
      list = [...list].sort(
        (a, b) => (b.riskScore ?? 0) - (a.riskScore ?? 0) || Number(b.online) - Number(a.online)
      );
    }
    return list;
  }, [snapshot?.accounts, userSearch, userRiskyOnly, userSortByRisk]);

  const filteredAudit = useMemo(() => {
    const q = auditSearch.trim().toLowerCase();
    const list = snapshot?.auditLog ?? [];
    return list.filter((entry) => {
      if (auditCat !== 'all' && entry.category !== auditCat) return false;
      if (!q) return true;
      return (
        entry.summary.toLowerCase().includes(q) ||
        entry.actor.toLowerCase().includes(q) ||
        (entry.roomId?.toLowerCase().includes(q) ?? false)
      );
    });
  }, [snapshot?.auditLog, auditSearch, auditCat]);

  const pendingUpgrades = snapshot?.kpis.pendingUpgrades ?? 0;

  return (
    <div className="flex h-[calc(100vh-3.5rem)] w-full flex-col bg-[#F5F6F8] lg:flex-row dark:bg-[#0B0D10]">
      {/* Sidebar Navigation (256px desktop, scrollable row on mobile) */}
      <aside className="shrink-0 border-b border-[#E4E6EB] bg-white lg:flex lg:w-64 lg:flex-col lg:border-b-0 lg:border-r dark:border-[#2A2E35] dark:bg-[#111318]">
        <div className="hidden border-b border-[#E4E6EB] px-5 py-4 lg:block dark:border-[#2A2E35]">
          <p className="font-display text-sm font-bold text-[#1C1E21] dark:text-white">Admin Control</p>
          <p className="mt-0.5 text-xs text-[#65676B] dark:text-[#A0A6AE]">
            {wsLive ? 'Live stream connected' : 'Connecting stream...'}
          </p>
        </div>

        <nav className="flex gap-1 overflow-x-auto p-2 lg:flex-1 lg:flex-col lg:gap-0.5 lg:overflow-y-auto lg:p-3">
          {NAV_GROUPS.map((group, groupIdx) => {
            const items = NAV_ITEMS.filter((item) => item.group === group);
            return (
              <div
                key={group}
                className={`flex shrink-0 gap-1 lg:flex-col lg:gap-0.5 ${
                  groupIdx > 0 ? 'lg:mt-4' : ''
                }`}
              >
                <p className="hidden px-3 pb-1.5 text-[10px] font-semibold uppercase tracking-wider text-[#8E95A0] lg:block dark:text-[#6E7681]">
                  {group}
                </p>
                {items.map((item) => {
                  const Icon = item.icon;
                  const active = tab === item.id;
                  const highRiskCount =
                    item.id === 'security'
                      ? (snapshot?.accounts ?? []).filter(
                          (a) => a.riskLevel === 'high' || (a.riskScore ?? 0) >= 25
                        ).length
                      : 0;
                  return (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => {
                        setTab(item.id);
                        if (item.id === 'support') void loadSupportThreads();
                      }}
                      className={`flex shrink-0 items-center justify-between gap-2.5 rounded-xl px-3.5 py-2 text-sm font-medium whitespace-nowrap transition-colors ${
                        active
                          ? 'bg-[#0084FF]/10 text-[#0084FF]'
                          : 'text-[#65676B] hover:bg-[#F0F2F5] hover:text-[#1C1E21] dark:text-[#A0A6AE] dark:hover:bg-[#1C1F26] dark:hover:text-white'
                      }`}
                    >
                      <span className="flex items-center gap-2.5">
                        <Icon className="h-4 w-4 shrink-0" />
                        <span>{item.label}</span>
                      </span>
                      {item.id === 'subscriptions' && pendingUpgrades > 0 && (
                        <span className="font-mono text-xs font-semibold tabular-nums text-[#D97706]">
                          {pendingUpgrades}
                        </span>
                      )}
                      {item.id === 'support' && (snapshot?.unreadSupportCount ?? 0) > 0 && (
                        <span className="rounded-full bg-[#0084FF] px-1.5 py-0.5 font-mono text-[10px] font-bold tabular-nums text-white">
                          {snapshot?.unreadSupportCount}
                        </span>
                      )}
                      {item.id === 'security' && highRiskCount > 0 && (
                        <span className="font-mono text-xs font-semibold tabular-nums text-rose-600 dark:text-rose-400">
                          {highRiskCount}
                        </span>
                      )}
                    </button>
                  );
                })}
              </div>
            );
          })}
        </nav>

        <div className="hidden border-t border-[#E4E6EB] p-3 lg:block dark:border-[#2A2E35]">
          <button
            type="button"
            onClick={onBackToChat}
            className="mb-1 flex w-full items-center gap-2 rounded-xl px-3.5 py-2 text-xs font-medium text-[#65676B] transition-colors hover:bg-[#F0F2F5] hover:text-[#1C1E21] dark:text-[#A0A6AE] dark:hover:bg-[#1C1F26] dark:hover:text-white"
          >
            <MessageSquare className="h-4 w-4" />
            <span>Open Messenger</span>
          </button>
          <button
            type="button"
            onClick={onSignOut}
            className="flex w-full items-center gap-2 rounded-xl px-3.5 py-2 text-xs font-medium text-[#DC2626] transition-colors hover:bg-[#DC2626]/10"
          >
            <LogOut className="h-4 w-4" />
            <span>Sign out</span>
          </button>
        </div>
      </aside>

      {/* Main Workspace */}
      <main className="safechat-scroll flex-1 overflow-y-auto">
        {/* Contextual Top Bar */}
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#E4E6EB] bg-white px-5 py-3.5 dark:border-[#2A2E35] dark:bg-[#111318]">
          <div>
            <p className="text-xs text-[#65676B] dark:text-[#A0A6AE]">
              {NAV_ITEMS.find((i) => i.id === tab)?.group} / {NAV_ITEMS.find((i) => i.id === tab)?.label}
            </p>
            <h1 className="font-display text-lg font-bold text-[#1C1E21] dark:text-white">
              {NAV_ITEMS.find((i) => i.id === tab)?.label}
            </h1>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <AdminQuickSearch
              navItems={NAV_ITEMS}
              accounts={snapshot?.accounts ?? []}
              exportItems={[
                { id: 'users-csv', label: 'Users CSV', description: 'All accounts & plans', action: handleExportUsersCsv },
                { id: 'payments-csv', label: 'Payments CSV', description: 'Upgrade requests & proofs', action: handleExportPaymentsCsv },
                { id: 'audit-csv', label: 'Audit Log CSV', description: 'Admin & system activity', action: handleExportAuditCsv },
                { id: 'forensics-csv', label: 'Forensics CSV', description: 'IP & device logs', action: () => void exportAllForensics('csv') },
                { id: 'cookies-csv', label: 'Cookie Audit CSV', description: 'Redacted cookie summary', action: () => void exportCookiesCsv() },
                { id: 'json', label: 'Full JSON Snapshot', description: 'Complete state export', action: () => void handleExportJson() },
              ]}
              onNavigateTab={(nextTab) => {
                if (VALID_ADMIN_TABS.includes(nextTab as AdminTab)) {
                  setTab(nextTab as AdminTab);
                  if (nextTab === 'support') void loadSupportThreads();
                }
              }}
              onOpenAccount={(acc) => {
                setTab('users');
                openAccountEditor(acc);
              }}
            />
            <AdminAlertsAndInstallControls
              adminFetch={adminFetch}
              showToast={showToast}
              alerts={adminAlerts}
              unreadCount={unreadAlerts}
              onClearUnread={() => setUnreadAlerts(0)}
              onNavigateAlert={(nextTab, roomId) => {
                if (VALID_ADMIN_TABS.includes(nextTab as AdminTab)) setTab(nextTab as AdminTab);
                if (roomId) setSelectedRoomId(roomId);
              }}
            />
            <button
              type="button"
              disabled={refreshing}
              onClick={() => void refreshSnapshot(true)}
              className="inline-flex min-h-[36px] items-center gap-1.5 rounded-lg border border-[#E4E6EB] bg-white px-3 text-xs font-medium text-[#1C1E21] transition-colors hover:bg-[#F0F2F5] disabled:opacity-60 dark:border-[#2A2E35] dark:bg-[#191C23] dark:text-white dark:hover:bg-[#23272F]"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${refreshing ? 'animate-spin' : ''}`} />
              <span>{refreshing ? 'Refreshing...' : 'Refresh'}</span>
            </button>
            <AdminExportMenu
              onExportUsersCsv={handleExportUsersCsv}
              onExportPaymentsCsv={handleExportPaymentsCsv}
              onExportAuditCsv={handleExportAuditCsv}
              onExportForensicsCsv={() => void exportAllForensics('csv')}
              onExportCookiesCsv={() => void exportCookiesCsv()}
              onExportJson={() => void handleExportJson()}
            />
          </div>
        </div>

        {/* Toast confirmation */}
        {toast && (
          <div
            className={`mx-5 mt-4 rounded-xl border px-4 py-2.5 text-sm font-medium ${
              toast.tone === 'error'
                ? 'border-[#DC2626]/30 bg-[#DC2626]/10 text-[#DC2626]'
                : 'border-[#16A34A]/30 bg-[#16A34A]/10 text-[#15803D] dark:text-[#4ADE80]'
            }`}
            role="status"
          >
            {toast.text}
          </div>
        )}

        <div className="p-5">
          {!snapshot ? (
            <div className="grid grid-cols-2 gap-4 lg:grid-cols-6">
              {Array.from({ length: 6 }).map((_, i) => (
                <div key={i} className="h-24 animate-pulse rounded-xl bg-white dark:bg-[#14171D]" />
              ))}
            </div>
          ) : tab === 'overview' ? (
            <div className="space-y-6">
              {/* Live KPI Strip */}
              <div className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-6">
                {[
                  { label: 'Total accounts', value: snapshot.kpis.totalAccounts ?? snapshot.accounts?.length ?? 0, tone: 'default' },
                  { label: '1 on 1 chats', value: snapshot.kpis.directConversations ?? snapshot.rooms.filter((r) => r.kind !== 'group').length, tone: 'default' },
                  { label: 'Groups', value: snapshot.kpis.groupConversations ?? snapshot.rooms.filter((r) => r.kind === 'group').length, tone: 'default' },
                  { label: 'Online now', value: snapshot.kpis.connectedUsers, tone: 'green' },
                  { label: 'Messages / min', value: snapshot.kpis.messagesPerMinute, tone: 'default' },
                  { label: 'Pending upgrades', value: snapshot.kpis.pendingUpgrades, tone: snapshot.kpis.pendingUpgrades > 0 ? 'amber' : 'default' },
                ].map((kpi) => (
                  <div
                    key={kpi.label}
                    className="rounded-xl border border-[#E4E6EB] bg-white p-4 dark:border-[#2A2E35] dark:bg-[#14171D]"
                  >
                    <p className="text-xs text-[#65676B] dark:text-[#A0A6AE]">{kpi.label}</p>
                    <p
                      className={`mt-1.5 font-mono text-2xl font-bold tabular-nums ${
                        kpi.tone === 'green'
                          ? 'text-[#16A34A]'
                          : kpi.tone === 'amber'
                          ? 'text-[#D97706]'
                          : 'text-[#1C1E21] dark:text-white'
                      }`}
                    >
                      {kpi.value}
                    </p>
                  </div>
                ))}
              </div>

              {/* 7-day message activity bar chart */}
              {snapshot.dailyActivity && snapshot.dailyActivity.length > 0 && (() => {
                const maxVal = Math.max(1, ...snapshot.dailyActivity.map((d) => d.messages));
                const total7d = snapshot.dailyActivity.reduce((sum, d) => sum + d.messages, 0);
                return (
                  <div className="rounded-xl border border-[#E4E6EB] bg-white p-5 dark:border-[#2A2E35] dark:bg-[#14171D]">
                    <div className="flex items-center justify-between gap-2">
                      <div>
                        <h2 className="font-display text-sm font-bold text-[#1C1E21] dark:text-white">
                          7 day message activity
                        </h2>
                        <p className="mt-0.5 text-xs text-[#65676B] dark:text-[#A0A6AE]">
                          {total7d} total messages recorded in the last 7 days
                        </p>
                      </div>
                      <span className="rounded-lg bg-[#0084FF]/10 px-2.5 py-1 font-mono text-xs font-bold text-[#0084FF]">
                        Peak: {maxVal}
                      </span>
                    </div>
                    <div className="mt-5 grid grid-cols-7 items-end gap-2 sm:gap-4" style={{ height: '132px' }}>
                      {snapshot.dailyActivity.map((day) => {
                        const pct = day.messages === 0 ? 4 : Math.max(10, Math.round((day.messages / maxVal) * 100));
                        return (
                          <div key={day.date} className="flex h-full flex-col items-center justify-end gap-1.5">
                            <span className="font-mono text-[10px] font-semibold text-[#65676B] tabular-nums dark:text-[#A0A6AE]">
                              {day.messages}
                            </span>
                            <div
                              className="w-full max-w-[38px] rounded-t-lg bg-[#0084FF] transition-all"
                              style={{ height: `${pct}%`, opacity: day.messages === 0 ? 0.2 : 0.9 }}
                              title={`${day.date}: ${day.messages} messages`}
                            />
                            <span className="text-[11px] font-medium text-[#65676B] dark:text-[#A0A6AE]">
                              {day.label}
                            </span>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                );
              })()}

              {/* Global Quick Switches (11 switches) */}
              <div className="rounded-xl border border-[#E4E6EB] bg-white p-5 dark:border-[#2A2E35] dark:bg-[#14171D]">
                <h2 className="font-display text-sm font-bold text-[#1C1E21] dark:text-white">
                  Instant platform controls
                </h2>
                <p className="mt-0.5 text-xs text-[#65676B] dark:text-[#A0A6AE]">
                  Changes push live over WebSockets to every connected user immediately.
                </p>
                <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
                  {[
                    {
                      key: 'maintenanceMode' as const,
                      title: 'Maintenance mode',
                      desc: 'Pause all chats and show maintenance notice',
                      value: snapshot.settings.maintenanceMode,
                    },
                    {
                      key: 'allowRegistrations' as const,
                      title: 'New registrations',
                      desc: 'Allow new users to create SafeChat accounts',
                      value: snapshot.settings.allowRegistrations ?? true,
                    },
                    {
                      key: 'pauseNewGroups' as const,
                      title: 'Pause new groups',
                      desc: 'Stop creating new invite-link groups',
                      value: snapshot.settings.pauseNewGroups ?? false,
                    },
                    {
                      key: 'groupInvitesEnabled' as const,
                      title: 'Group invite links',
                      desc: 'Allow joining groups via invite link',
                      value: snapshot.settings.groupInvitesEnabled ?? true,
                    },
                    {
                      key: 'imageUploadsEnabled' as const,
                      title: 'Photo uploads',
                      desc: 'Global switch for image messages',
                      value: snapshot.settings.imageUploadsEnabled,
                    },
                    {
                      key: 'voiceCallsEnabled' as const,
                      title: 'Voice calls',
                      desc: 'Global switch for 1 on 1 voice calls',
                      value: snapshot.settings.voiceCallsEnabled ?? true,
                    },
                    {
                      key: 'videoCallsEnabled' as const,
                      title: 'Video calls',
                      desc: 'Global switch for 1 on 1 video calls',
                      value: snapshot.settings.videoCallsEnabled ?? true,
                    },
                    {
                      key: 'cameraObsEnabled' as const,
                      title: 'Camera & OBS settings',
                      desc: 'Global switch for the hidden 5-click Camera & OBS panel',
                      value: snapshot.settings.cameraObsEnabled ?? true,
                    },
                    {
                      key: 'uploadedVideoEnabled' as const,
                      title: 'Uploaded video calls',
                      desc: 'Global switch for saved video playback in calls',
                      value: snapshot.settings.uploadedVideoEnabled ?? true,
                    },
                    {
                      key: 'resolutionToggleEnabled' as const,
                      title: 'Landscape / portrait toggle',
                      desc: 'Global switch for call display orientation toggles',
                      value: snapshot.settings.resolutionToggleEnabled ?? true,
                    },
                    {
                      key: 'reactionsEnabled' as const,
                      title: 'Emoji reactions',
                      desc: 'Global switch for message reactions',
                      value: snapshot.settings.reactionsEnabled ?? true,
                    },
                    {
                      key: 'customThemesEnabled' as const,
                      title: 'Custom themes',
                      desc: 'Allow changing conversation colors',
                      value: snapshot.settings.customThemesEnabled ?? true,
                    },
                    {
                      key: 'showUpgradePrompts' as const,
                      title: 'Auto upgrade prompts',
                      desc: 'Show plan modal when limits hit',
                      value: snapshot.settings.showUpgradePrompts,
                    },
                    {
                      key: 'blurUnpaidContent' as const,
                      title: 'Blur unpaid photos',
                      desc: 'Blur photos for unsubscribed accounts',
                      value: snapshot.settings.blurUnpaidContent,
                    },
                  ].map((toggle) => (
                    <button
                      key={toggle.key}
                      type="button"
                      onClick={() =>
                        updateSettingsPatch(
                          { [toggle.key]: !toggle.value },
                          `${toggle.title} ${!toggle.value ? 'enabled' : 'disabled'}.`
                        )
                      }
                      className={`flex items-center justify-between gap-3 rounded-xl border p-3.5 text-left transition-colors ${
                        toggle.value
                          ? 'border-[#0084FF]/40 bg-[#0084FF]/5 dark:bg-[#0084FF]/10'
                          : 'border-[#E4E6EB] bg-white hover:bg-[#F8F9FB] dark:border-[#2A2E35] dark:bg-[#191C23]'
                      }`}
                    >
                      <div>
                        <p className="text-xs font-semibold text-[#1C1E21] dark:text-white">{toggle.title}</p>
                        <p className="mt-0.5 text-[11px] text-[#65676B] dark:text-[#A0A6AE]">{toggle.desc}</p>
                      </div>
                      <span
                        className={`text-xs font-semibold ${
                          toggle.value ? 'text-[#0084FF]' : 'text-[#65676B] dark:text-[#8E95A0]'
                        }`}
                      >
                        {toggle.value ? 'On' : 'Off'}
                      </span>
                    </button>
                  ))}
                </div>
              </div>

              {/* Emergency Platform Actions */}
              <div className="rounded-xl border border-[#DC2626]/25 bg-white p-5 dark:border-[#7F1D1D]/50 dark:bg-[#14171D]">
                <div className="flex items-center gap-2">
                  <AlertTriangle className="h-4 w-4 text-[#DC2626]" />
                  <h2 className="font-display text-sm font-bold text-[#1C1E21] dark:text-white">
                    Emergency actions
                  </h2>
                </div>
                <div className="mt-3 flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() => handleLockAll(true)}
                    className="inline-flex min-h-[36px] items-center gap-1.5 rounded-lg border border-[#DC2626]/30 bg-[#DC2626]/10 px-3 text-xs font-semibold text-[#DC2626] hover:bg-[#DC2626]/20"
                  >
                    <Lock className="h-3.5 w-3.5" />
                    <span>Lock all chats</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => handleLockAll(false)}
                    className="inline-flex min-h-[36px] items-center gap-1.5 rounded-lg border border-[#16A34A]/35 bg-[#16A34A]/10 px-3 text-xs font-semibold text-[#15803D] hover:bg-[#16A34A]/20 dark:text-[#4ADE80]"
                  >
                    <Unlock className="h-3.5 w-3.5" />
                    <span>Unlock all chats</span>
                  </button>
                  <button
                    type="button"
                    onClick={handleForceLogoutAll}
                    className="inline-flex min-h-[36px] items-center gap-1.5 rounded-lg border border-[#D97706]/35 bg-[#D97706]/10 px-3 text-xs font-semibold text-[#B45309] hover:bg-[#D97706]/20 dark:text-[#FBBF24]"
                  >
                    <LogOut className="h-3.5 w-3.5" />
                    <span>Force sign-out all users</span>
                  </button>
                  <button
                    type="button"
                    onClick={handleResetAllQuotas}
                    className="inline-flex min-h-[36px] items-center gap-1.5 rounded-lg border border-[#E4E6EB] bg-white px-3 text-xs font-semibold text-[#1C1E21] hover:bg-[#F0F2F5] dark:border-[#2A2E35] dark:bg-[#1C1F26] dark:text-white"
                  >
                    <RefreshCw className="h-3.5 w-3.5" />
                    <span>Reset daily quotas</span>
                  </button>
                </div>
                <form onSubmit={handleBroadcastSystemNotice} className="mt-3 flex flex-wrap items-center gap-2">
                  <input
                    type="text"
                    value={globalNoticeDraft}
                    onChange={(e) => setGlobalNoticeDraft(e.target.value)}
                    placeholder="Send system notice message into every active conversation..."
                    className="min-h-[38px] min-w-[220px] flex-1 rounded-lg border border-[#E4E6EB] bg-[#F5F6F8] px-3 text-xs text-[#1C1E21] outline-none focus:border-[#0084FF] dark:border-[#2A2E35] dark:bg-[#1C1F26] dark:text-white"
                  />
                  <button
                    type="submit"
                    className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg bg-[#0084FF] px-4 text-xs font-semibold text-white hover:bg-[#0073E0]"
                  >
                    <Send className="h-3.5 w-3.5" />
                    <span>Notice to all chats</span>
                  </button>
                </form>
              </div>

              {/* User Overview & Last Seen */}
              <div className="rounded-xl border border-[#E4E6EB] bg-white dark:border-[#2A2E35] dark:bg-[#14171D]">
                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#E4E6EB] px-5 py-3.5 dark:border-[#2A2E35]">
                  <div>
                    <h2 className="font-display text-sm font-bold text-[#1C1E21] dark:text-white">
                      User overview &amp; last seen
                    </h2>
                    <p className="text-[11px] text-[#65676B] dark:text-[#A0A6AE]">
                      Every registered user sorted by live presence and most recent activity.
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => setTab('users')}
                    className="text-xs font-semibold text-[#0084FF] hover:underline"
                  >
                    Manage all users
                  </button>
                </div>
                {snapshot.accounts.length === 0 ? (
                  <p className="px-5 py-8 text-center text-xs text-[#65676B] dark:text-[#A0A6AE]">
                    No registered accounts yet.
                  </p>
                ) : (
                  <div className="max-h-80 overflow-auto">
                    <table className="w-full min-w-[580px] text-left text-xs">
                      <thead className="sticky top-0 border-b border-[#E4E6EB] bg-[#F8F9FB] text-[#65676B] dark:border-[#2A2E35] dark:bg-[#191C23] dark:text-[#A0A6AE]">
                        <tr>
                          <th className="px-5 py-2 font-medium">User</th>
                          <th className="px-4 py-2 font-medium">SafeChat #</th>
                          <th className="px-4 py-2 font-medium">Plan</th>
                          <th className="px-4 py-2 font-medium">Status</th>
                          <th className="px-5 py-2 text-right font-medium">Last seen</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[#E4E6EB] dark:divide-[#2A2E35]">
                        {[...snapshot.accounts]
                          .sort(
                            (a, b) =>
                              Number(b.online) - Number(a.online) ||
                              (b.lastSeenAt ?? b.createdAt ?? 0) - (a.lastSeenAt ?? a.createdAt ?? 0)
                          )
                          .map((acc) => (
                            <tr
                              key={acc.userId}
                              onClick={() => openAccountEditor(acc)}
                              className="cursor-pointer transition-colors hover:bg-[#F8F9FB] dark:hover:bg-[#191C23]"
                            >
                              <td className="px-5 py-2.5">
                                <div className="flex items-center gap-2">
                                  <Avatar
                                    name={acc.username}
                                    color={acc.avatarColor}
                                    imageUrl={acc.avatarUrl}
                                    size="sm"
                                    online={acc.online}
                                    showPresence
                                  />
                                  <div className="min-w-0">
                                    <p className="truncate font-semibold text-[#1C1E21] dark:text-white">{acc.username}</p>
                                    <p className="truncate text-[11px] text-[#65676B] dark:text-[#8E95A0]">{acc.fullName}</p>
                                  </div>
                                </div>
                              </td>
                              <td className="px-4 py-2.5 font-mono text-[11px] tabular-nums text-[#65676B] dark:text-[#A0A6AE]">
                                {formatSafeNumber(acc.safeNumber)}
                              </td>
                              <td className="px-4 py-2.5 capitalize text-[#1C1E21] dark:text-[#E4E6EB]">
                                {acc.planId === 'pro' ? 'Standard' : acc.planId === 'business' ? 'Plus' : 'Free'}
                              </td>
                              <td className="px-4 py-2.5">
                                <span
                                  className={`font-medium ${
                                    acc.banned
                                      ? 'text-[#DC2626]'
                                      : acc.online
                                        ? 'text-[#16A34A]'
                                        : 'text-[#65676B] dark:text-[#A0A6AE]'
                                  }`}
                                >
                                  {acc.banned ? 'Banned' : acc.online ? 'Online' : 'Offline'}
                                </span>
                              </td>
                              <td
                                className="px-5 py-2.5 text-right tabular-nums text-[#1C1E21] dark:text-[#E4E6EB]"
                                title={acc.lastSeenAt ? new Date(acc.lastSeenAt).toLocaleString() : 'Never seen'}
                              >
                                <span className={acc.online ? 'font-semibold text-[#16A34A]' : ''}>
                                  {formatLastSeen(acc.lastSeenAt, acc.online)}
                                </span>
                              </td>
                            </tr>
                          ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>

              {/* Recent Audit Feed */}
              <div className="rounded-xl border border-[#E4E6EB] bg-white dark:border-[#2A2E35] dark:bg-[#14171D]">
                <div className="flex items-center justify-between border-b border-[#E4E6EB] px-5 py-3.5 dark:border-[#2A2E35]">
                  <h2 className="font-display text-sm font-bold text-[#1C1E21] dark:text-white">Recent activity</h2>
                  <button
                    type="button"
                    onClick={() => setTab('audit')}
                    className="text-xs font-semibold text-[#0084FF] hover:underline"
                  >
                    View all
                  </button>
                </div>
                {snapshot.auditLog.length === 0 ? (
                  <p className="px-5 py-8 text-center text-xs text-[#65676B] dark:text-[#A0A6AE]">
                    No events recorded yet. Activity will appear here live as users join conversations and send messages.
                  </p>
                ) : (
                  <ul className="divide-y divide-[#E4E6EB] dark:divide-[#2A2E35]">
                    {snapshot.auditLog.slice(0, 8).map((entry) => (
                      <li key={entry.id} className="flex flex-wrap items-center justify-between gap-2 px-5 py-2.5 text-xs">
                        <div className="flex min-w-0 items-center gap-2.5">
                          <span className="font-mono text-[11px] tabular-nums text-[#65676B] dark:text-[#8E95A0]">
                            {formatTime(entry.timestamp)}
                          </span>
                          <span className="font-semibold text-[#1C1E21] dark:text-white">{entry.actor}</span>
                          <span className="truncate text-[#65676B] dark:text-[#A0A6AE]">{entry.summary}</span>
                        </div>
                        <span
                          className={`text-[11px] font-medium ${
                            entry.severity === 'critical'
                              ? 'text-[#DC2626]'
                              : entry.severity === 'warning'
                              ? 'text-[#D97706]'
                              : 'text-[#65676B] dark:text-[#A0A6AE]'
                          }`}
                        >
                          {entry.category}
                        </span>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            </div>
          ) : tab === 'monitor' ? (
            <div className="grid grid-cols-1 gap-4 xl:grid-cols-12">
              {/* Active Conversations List */}
              <div className="rounded-xl border border-[#E4E6EB] bg-white xl:col-span-4 dark:border-[#2A2E35] dark:bg-[#14171D]">
                <div className="space-y-2 border-b border-[#E4E6EB] p-3.5 dark:border-[#2A2E35]">
                  <div className="relative">
                    <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#65676B]" />
                    <input
                      type="text"
                      value={roomSearch}
                      onChange={(e) => setRoomSearch(e.target.value)}
                      placeholder="Filter chats, groups, or names..."
                      className="min-h-[38px] w-full rounded-lg border border-[#E4E6EB] bg-[#F5F6F8] pl-9 pr-3 text-xs text-[#1C1E21] outline-none focus:border-[#0084FF] dark:border-[#2A2E35] dark:bg-[#1C1F26] dark:text-white"
                    />
                  </div>
                  <div className="flex items-center gap-1">
                    {([
                      { id: 'all', label: 'All' },
                      { id: 'direct', label: '1 on 1' },
                      { id: 'group', label: 'Groups' },
                    ] as const).map((f) => (
                      <button
                        key={f.id}
                        type="button"
                        onClick={() => setConvoFilter(f.id)}
                        className={`rounded-md px-2.5 py-1 text-[11px] font-semibold ${
                          convoFilter === f.id
                            ? 'bg-[#0084FF]/15 text-[#0084FF]'
                            : 'text-[#65676B] hover:bg-[#F0F2F5] dark:text-[#A0A6AE] dark:hover:bg-[#1C1F26]'
                        }`}
                      >
                        {f.label}
                      </button>
                    ))}
                  </div>
                </div>
                {filteredRooms.length > 0 && (
                  <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#E4E6EB] bg-[#F8F9FB] px-3 py-2 dark:border-[#2A2E35] dark:bg-[#191C23]">
                    <label className="inline-flex cursor-pointer items-center gap-1.5 text-[11px] font-semibold text-[#475569] dark:text-[#CBD5E1]">
                      <input
                        type="checkbox"
                        checked={
                          filteredRooms.length > 0 &&
                          filteredRooms.every((r) => selectedBulkRoomIds.includes(r.id))
                        }
                        onChange={(e) => {
                          if (e.target.checked) {
                            setSelectedBulkRoomIds(filteredRooms.map((r) => r.id));
                          } else {
                            setSelectedBulkRoomIds([]);
                          }
                        }}
                        className="h-3.5 w-3.5 rounded border-[#CBD5E1] accent-[#0084FF]"
                      />
                      <span>
                        {selectedBulkRoomIds.length > 0
                          ? `${selectedBulkRoomIds.length} selected`
                          : 'Select all'}
                      </span>
                    </label>
                    {selectedBulkRoomIds.length > 0 && (
                      <div className="flex flex-wrap items-center gap-1">
                        <button
                          type="button"
                          disabled={bulkBusy}
                          onClick={() => void handleBulkRoomAction('lock')}
                          className="rounded-md bg-amber-500/15 px-2 py-1 text-[10.5px] font-semibold text-amber-700 hover:bg-amber-500/25 disabled:opacity-50 dark:text-amber-300"
                        >
                          Lock
                        </button>
                        <button
                          type="button"
                          disabled={bulkBusy}
                          onClick={() => void handleBulkRoomAction('unlock')}
                          className="rounded-md bg-emerald-500/15 px-2 py-1 text-[10.5px] font-semibold text-emerald-700 hover:bg-emerald-500/25 disabled:opacity-50 dark:text-emerald-300"
                        >
                          Unlock
                        </button>
                        <button
                          type="button"
                          disabled={bulkBusy}
                          onClick={() => void handleBulkRoomAction('clear')}
                          className="rounded-md bg-rose-500/15 px-2 py-1 text-[10.5px] font-semibold text-rose-700 hover:bg-rose-500/25 disabled:opacity-50 dark:text-rose-300"
                        >
                          Clear
                        </button>
                      </div>
                    )}
                  </div>
                )}
                <div className="safechat-scroll max-h-[600px] divide-y divide-[#E4E6EB] overflow-y-auto dark:divide-[#2A2E35]">
                  {filteredRooms.length === 0 ? (
                    <p className="p-6 text-center text-xs text-[#65676B] dark:text-[#A0A6AE]">
                      No conversations found.
                    </p>
                  ) : (
                    filteredRooms.map((r) => {
                      const isGroup = r.kind === 'group';
                      const checked = selectedBulkRoomIds.includes(r.id);
                      return (
                        <div
                          key={r.id}
                          className={`flex w-full items-center gap-2.5 px-3 py-3 transition-colors ${
                            selectedRoomId === r.id
                              ? 'bg-[#0084FF]/10'
                              : 'hover:bg-[#F8F9FB] dark:hover:bg-[#1C1F26]'
                          }`}
                        >
                          <input
                            type="checkbox"
                            checked={checked}
                            aria-label={`Select ${r.title || r.id}`}
                            onChange={(e) => {
                              setSelectedBulkRoomIds((prev) =>
                                e.target.checked ? [...prev, r.id] : prev.filter((id) => id !== r.id)
                              );
                            }}
                            className="h-3.5 w-3.5 shrink-0 cursor-pointer rounded border-[#CBD5E1] accent-[#0084FF]"
                          />
                          <button
                            type="button"
                            onClick={() => setSelectedRoomId(r.id)}
                            className="flex min-w-0 flex-1 items-center justify-between gap-2 text-left"
                          >
                            <div className="min-w-0">
                              <div className="flex items-center gap-2">
                                <span className="truncate text-xs font-bold text-[#1C1E21] dark:text-white">
                                  {isGroup
                                    ? r.title || r.id
                                    : r.members.length > 0
                                    ? r.members.map((m) => m.name).join(' & ')
                                    : r.id}
                                </span>
                                <span
                                  className={`text-[10px] font-semibold uppercase ${
                                    isGroup ? 'text-[#0084FF]' : 'text-[#65676B]'
                                  }`}
                                >
                                  {isGroup ? 'Group' : '1 on 1'}
                                </span>
                                {r.locked && <Lock className="h-3 w-3 text-[#DC2626]" />}
                              </div>
                              <p className="mt-0.5 truncate text-[11px] text-[#65676B] dark:text-[#A0A6AE]">
                                {r.onlineCount} online · {r.messageCount} msgs ·{' '}
                                {r.planId === 'business' ? 'PLUS' : r.planId === 'pro' ? 'STANDARD' : 'FREE'}
                                {r.announcementOnly ? ' · Announcements' : ''}
                                {r.defaultMessageTimer && r.defaultMessageTimer !== 'off'
                                  ? ` · ${r.defaultMessageTimer}`
                                  : ''}
                              </p>
                            </div>
                            <span
                              className={`shrink-0 text-[11px] font-semibold ${
                                r.locked ? 'text-[#DC2626]' : r.onlineCount > 0 ? 'text-[#16A34A]' : 'text-[#65676B]'
                              }`}
                            >
                              {r.locked ? 'Locked' : r.onlineCount > 0 ? 'Live' : 'Idle'}
                            </span>
                          </button>
                        </div>
                      );
                    })
                  )}
                </div>
              </div>

              {/* Live Conversation Inspector */}
              <div className="flex flex-col rounded-xl border border-[#E4E6EB] bg-white xl:col-span-8 dark:border-[#2A2E35] dark:bg-[#14171D]">
                {!inspectedRoom ? (
                  <div className="flex min-h-[380px] flex-col items-center justify-center p-8 text-center">
                    <MessageSquare className="h-8 w-8 text-[#65676B]/50" />
                    <p className="mt-3 font-display text-sm font-semibold text-[#1C1E21] dark:text-white">
                      Select a conversation to monitor
                    </p>
                    <p className="mt-1 text-xs text-[#65676B] dark:text-[#A0A6AE]">
                      Read, edit, or delete messages, manage group members and invite links, or lock/delete conversations.
                    </p>
                  </div>
                ) : (
                  <>
                    <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#E4E6EB] px-4 py-3 dark:border-[#2A2E35]">
                      <div>
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="text-sm font-bold text-[#1C1E21] dark:text-white">
                            {inspectedRoom.kind === 'group'
                              ? inspectedRoom.title || inspectedRoom.id
                              : inspectedRoom.members.length > 0
                              ? inspectedRoom.members.map((m) => m.name).join(' & ')
                              : inspectedRoom.id}
                          </span>
                          <span className="text-[11px] font-semibold text-[#0084FF]">
                            {inspectedRoom.kind === 'group' ? 'Group' : '1 on 1'}
                          </span>
                          <span className="text-xs text-[#65676B] dark:text-[#A0A6AE]">
                            {inspectedRoom.members.length} member(s) · {inspectedRoom.messages.length} msgs
                          </span>
                          <span className="font-mono text-[10px] text-[#65676B]/80 dark:text-[#8E95A0]">
                            {inspectedRoom.id}
                          </span>
                        </div>
                      </div>
                      <div className="flex flex-wrap items-center gap-1.5">
                        <select
                          aria-label="Conversation plan tier"
                          value={inspectedRoom.planId}
                          onChange={(e) => handleSetRoomPlan(inspectedRoom.id, e.target.value as PlanId)}
                          className="min-h-[34px] rounded-lg border border-[#E4E6EB] bg-[#F5F6F8] px-2.5 text-xs font-medium text-[#1C1E21] dark:border-[#2A2E35] dark:bg-[#1C1F26] dark:text-white"
                        >
                          <option value="free">Plan: Free</option>
                          <option value="pro">Plan: Standard</option>
                          <option value="business">Plan: Plus</option>
                        </select>
                        <button
                          type="button"
                          onClick={() =>
                            handleRoomAction(inspectedRoom.id, inspectedRoom.locked ? 'unlock' : 'lock')
                          }
                          className="inline-flex min-h-[34px] items-center gap-1 rounded-lg border border-[#E4E6EB] px-2.5 text-xs font-medium text-[#1C1E21] hover:bg-[#F0F2F5] dark:border-[#2A2E35] dark:text-white dark:hover:bg-[#23272F]"
                        >
                          {inspectedRoom.locked ? <Unlock className="h-3.5 w-3.5" /> : <Lock className="h-3.5 w-3.5" />}
                          <span>{inspectedRoom.locked ? 'Unlock' : 'Lock'}</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => handleRoomAction(inspectedRoom.id, 'clear')}
                          className="inline-flex min-h-[34px] items-center gap-1 rounded-lg border border-[#E4E6EB] px-2.5 text-xs font-medium text-[#D97706] hover:bg-[#D97706]/10 dark:border-[#2A2E35]"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                          <span>Clear</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => handleRoomAction(inspectedRoom.id, 'close')}
                          className="inline-flex min-h-[34px] items-center gap-1 rounded-lg border border-[#DC2626]/30 bg-[#DC2626]/10 px-2.5 text-xs font-semibold text-[#DC2626] hover:bg-[#DC2626]/20"
                        >
                          <Power className="h-3.5 w-3.5" />
                          <span>Delete</span>
                        </button>
                      </div>
                    </div>

                    {/* Group Management Bar */}
                    {inspectedRoom.kind === 'group' && (
                      <div className="space-y-3 border-b border-[#E4E6EB] bg-[#F8F9FB] p-3.5 text-xs dark:border-[#2A2E35] dark:bg-[#191C23]">
                        <form onSubmit={handleSaveGroupMeta} className="grid grid-cols-1 gap-2 sm:grid-cols-3">
                          <input
                            type="text"
                            value={groupTitleDraft}
                            onChange={(e) => setGroupTitleDraft(e.target.value)}
                            placeholder="Group title"
                            className="min-h-[34px] rounded-lg border border-[#E4E6EB] bg-white px-2.5 dark:border-[#2A2E35] dark:bg-[#111318] dark:text-white"
                          />
                          <input
                            type="text"
                            value={groupDescDraft}
                            onChange={(e) => setGroupDescDraft(e.target.value)}
                            placeholder="Group description"
                            className="min-h-[34px] rounded-lg border border-[#E4E6EB] bg-white px-2.5 dark:border-[#2A2E35] dark:bg-[#111318] dark:text-white"
                          />
                          <button
                            type="submit"
                            className="min-h-[34px] rounded-lg bg-[#0084FF] px-3 font-semibold text-white hover:bg-[#0073E0]"
                          >
                            Save group info
                          </button>
                        </form>
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <button
                              type="button"
                              onClick={() =>
                                copyProofCode(
                                  `${window.location.origin}${window.location.pathname}?invite=${encodeURIComponent(
                                    inspectedRoom.inviteToken ?? ''
                                  )}`
                                )
                              }
                              className="inline-flex min-h-[32px] items-center gap-1 rounded-lg border border-[#E4E6EB] bg-white px-2.5 font-medium dark:border-[#2A2E35] dark:bg-[#111318] dark:text-white"
                            >
                              <Link2 className="h-3.5 w-3.5 text-[#0084FF]" />
                              <span>Copy invite</span>
                            </button>
                            <button
                              type="button"
                              onClick={() => handleAdminGroupInvite('toggle')}
                              className="min-h-[32px] rounded-lg border border-[#E4E6EB] bg-white px-2.5 font-medium dark:border-[#2A2E35] dark:bg-[#111318] dark:text-white"
                            >
                              Invite: {inspectedRoom.inviteEnabled ? 'On' : 'Off'}
                            </button>
                            <button
                              type="button"
                              onClick={() => handleAdminGroupInvite('rotate')}
                              className="inline-flex min-h-[32px] items-center gap-1 rounded-lg border border-[#E4E6EB] bg-white px-2.5 font-medium dark:border-[#2A2E35] dark:bg-[#111318] dark:text-white"
                            >
                              <RefreshCw className="h-3 w-3" />
                              <span>Reset link</span>
                            </button>
                          </div>
                          <form onSubmit={handleAdminAddMember} className="flex items-center gap-1.5">
                            <input
                              type="tel"
                              value={addMemberNumber}
                              onChange={(e) => setAddMemberNumber(e.target.value)}
                              placeholder="Add SafeChat #"
                              className="min-h-[32px] w-36 rounded-lg border border-[#E4E6EB] bg-white px-2.5 font-mono text-[11px] dark:border-[#2A2E35] dark:bg-[#111318] dark:text-white"
                            />
                            <button
                              type="submit"
                              className="inline-flex min-h-[32px] items-center gap-1 rounded-lg bg-[#16A34A] px-2.5 font-semibold text-white hover:bg-[#15803D]"
                            >
                              <UserPlus className="h-3.5 w-3.5" />
                              <span>Add</span>
                            </button>
                          </form>
                        </div>
                        <div className="flex flex-wrap gap-1.5">
                          {inspectedRoom.members.map((m) => (
                            <span
                              key={m.id}
                              className="inline-flex items-center gap-1.5 rounded-lg border border-[#E4E6EB] bg-white px-2 py-1 text-[11px] dark:border-[#2A2E35] dark:bg-[#111318]"
                            >
                              <button
                                type="button"
                                onClick={() => openClientProfileByUserId(m.id)}
                                className="font-semibold text-[#1C1E21] hover:text-[#0084FF] dark:text-white dark:hover:text-[#60A5FA]"
                                title={`Open ${m.name}'s profile & settings`}
                              >
                                {m.name}
                              </button>
                              <button
                                type="button"
                                onClick={() => handleAdminRemoveMember(m.id)}
                                className="text-[#DC2626] hover:opacity-75"
                                title={`Remove ${m.name}`}
                              >
                                <X className="h-3 w-3" />
                              </button>
                            </span>
                          ))}
                        </div>
                      </div>
                    )}

                    <div className="safechat-scroll max-h-[420px] flex-1 space-y-2.5 overflow-y-auto p-4">
                      {inspectedRoom.messages.length === 0 ? (
                        <p className="py-12 text-center text-xs text-[#65676B] dark:text-[#A0A6AE]">
                          No messages in this conversation yet.
                        </p>
                      ) : (
                        inspectedRoom.messages.map((m) => (
                          <div
                            key={m.id}
                            className="flex items-start justify-between gap-3 rounded-lg border border-[#E4E6EB] p-3 text-xs dark:border-[#2A2E35]"
                          >
                            <div className="flex min-w-0 flex-1 items-start gap-2.5">
                              {m.kind === 'system' ? (
                                <span className="mt-0.5 font-mono text-[10px] font-semibold text-[#0084FF]">SYS</span>
                              ) : (
                                <Avatar name={m.senderName} color={m.senderColor} size="sm" />
                              )}
                              <div className="min-w-0 flex-1">
                                <div className="flex flex-wrap items-center gap-2">
                                  <span className="font-semibold text-[#1C1E21] dark:text-white">
                                    {m.senderName}
                                  </span>
                                  <span className="font-mono text-[11px] tabular-nums text-[#65676B] dark:text-[#8E95A0]">
                                    {formatTime(m.createdAt)}
                                  </span>
                                  {m.editedAt && (
                                    <span className="text-[10px] font-medium text-[#0084FF]">Edited</span>
                                  )}
                                  {m.moderated && !m.editedAt && (
                                    <span className="text-[10px] font-medium text-[#D97706]">Filtered</span>
                                  )}
                                </div>
                                {m.kind === 'image' && m.imageData ? (
                                  <img
                                    src={m.imageData}
                                    alt="Conversation attachment"
                                    referrerPolicy="no-referrer"
                                    className="mt-1.5 max-h-40 rounded-lg border border-[#E4E6EB] dark:border-[#2A2E35]"
                                  />
                                ) : editingMsgId === m.id ? (
                                  <div className="mt-1.5 flex items-center gap-1.5">
                                    <input
                                      type="text"
                                      value={editingMsgText}
                                      onChange={(e) => setEditingMsgText(e.target.value)}
                                      className="min-h-[32px] flex-1 rounded-lg border border-[#0084FF] bg-white px-2.5 text-xs dark:bg-[#111318] dark:text-white"
                                    />
                                    <button
                                      type="button"
                                      onClick={() => handleSaveEditedMessage(inspectedRoom.id, m.id)}
                                      className="rounded-lg bg-[#0084FF] px-2.5 py-1.5 text-[11px] font-semibold text-white"
                                    >
                                      Save
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() => {
                                        setEditingMsgId(null);
                                        setEditingMsgText('');
                                      }}
                                      className="rounded-lg border border-[#E4E6EB] px-2 py-1.5 text-[11px] dark:border-[#2A2E35]"
                                    >
                                      Cancel
                                    </button>
                                  </div>
                                ) : (
                                  <p className="mt-1 whitespace-pre-wrap break-words text-[#1C1E21] dark:text-[#E5E7EB]">
                                    {m.text}
                                  </p>
                                )}
                              </div>
                            </div>
                            <div className="flex shrink-0 items-center gap-0.5">
                              {m.kind !== 'image' && (
                                <button
                                  type="button"
                                  onClick={() => {
                                    setEditingMsgId(m.id);
                                    setEditingMsgText(m.text);
                                  }}
                                  className="rounded p-1.5 text-[#65676B] hover:bg-[#0084FF]/10 hover:text-[#0084FF]"
                                  title="Edit message"
                                  aria-label="Edit message"
                                >
                                  <Pencil className="h-3.5 w-3.5" />
                                </button>
                              )}
                              <button
                                type="button"
                                onClick={() => handleDeleteMessage(inspectedRoom.id, m.id)}
                                className="rounded p-1.5 text-[#65676B] hover:bg-[#DC2626]/10 hover:text-[#DC2626]"
                                title="Delete message"
                                aria-label="Delete message"
                              >
                                <Trash2 className="h-3.5 w-3.5" />
                              </button>
                            </div>
                          </div>
                        ))
                      )}
                    </div>

                    <form
                      onSubmit={sendRoomSystemMsg}
                      className="flex items-center gap-2 border-t border-[#E4E6EB] p-3 dark:border-[#2A2E35]"
                    >
                      <input
                        type="text"
                        value={systemMsgDraft}
                        onChange={(e) => setSystemMsgDraft(e.target.value)}
                        placeholder={`Send official admin notice to ${inspectedRoom.title || inspectedRoom.id}...`}
                        className="min-h-[40px] flex-1 rounded-lg border border-[#E4E6EB] bg-[#F5F6F8] px-3 text-xs text-[#1C1E21] outline-none focus:border-[#0084FF] dark:border-[#2A2E35] dark:bg-[#1C1F26] dark:text-white"
                      />
                      <button
                        type="submit"
                        className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg bg-[#0084FF] px-4 text-xs font-semibold text-white hover:bg-[#0073E0]"
                      >
                        <Send className="h-3.5 w-3.5" />
                        <span>Send Notice</span>
                      </button>
                    </form>
                  </>
                )}
              </div>
            </div>
          ) : tab === 'rate_limits' && rateDraft ? (
            <div className="max-w-4xl space-y-5">
              <div className="rounded-xl border border-[#E4E6EB] bg-white p-5 dark:border-[#2A2E35] dark:bg-[#14171D]">
                <h2 className="font-display text-sm font-bold text-[#1C1E21] dark:text-white">
                  Rate limiting &amp; capacity
                </h2>
                <p className="mt-0.5 text-xs text-[#65676B] dark:text-[#A0A6AE]">
                  Enforced authoritatively on the WebSocket server before any message broadcasts.
                </p>

                <div className="mt-5 grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
                  {[
                    { label: 'Max messages / window', key: 'maxMessagesPerWindow' as const, min: 1, max: 100 },
                    { label: 'Window duration (sec)', key: 'windowSeconds' as const, min: 1, max: 120 },
                    { label: 'Slow mode cooldown (sec)', key: 'slowModeSeconds' as const, min: 0, max: 120 },
                    { label: 'Max message length (chars)', key: 'maxMessageLength' as const, min: 40, max: 5000 },
                    { label: 'Max image size (KB)', key: 'maxImageKB' as const, min: 50, max: 2048 },
                    { label: 'Max group members', key: 'maxGroupMembers' as const, min: 2, max: 500 },
                    { label: 'Max concurrent chats', key: 'maxConcurrentRooms' as const, min: 1, max: 5000 },
                    { label: 'Auto mute strike threshold', key: 'autoMuteStrikes' as const, min: 0, max: 50 },
                    { label: 'Auto mute duration (min)', key: 'autoMuteMinutes' as const, min: 1, max: 1440 },
                  ].map((field) => (
                    <label key={field.key} className="block">
                      <span className="mb-1.5 block text-xs font-medium text-[#65676B] dark:text-[#A0A6AE]">
                        {field.label}
                      </span>
                      <input
                        type="number"
                        min={field.min}
                        max={field.max}
                        value={rateDraft[field.key] ?? (field.key === 'maxGroupMembers' ? 50 : 0)}
                        onChange={(e) =>
                          setRateDraft({ ...rateDraft, [field.key]: Number(e.target.value) })
                        }
                        className="min-h-[40px] w-full rounded-lg border border-[#E4E6EB] bg-[#F5F6F8] px-3 font-mono text-sm tabular-nums text-[#1C1E21] outline-none focus:border-[#0084FF] dark:border-[#2A2E35] dark:bg-[#1C1F26] dark:text-white"
                      />
                    </label>
                  ))}
                  <div className="flex flex-col justify-center rounded-lg border border-dashed border-[#E4E6EB] px-3.5 py-2.5 text-xs text-[#65676B] dark:border-[#2A2E35] dark:text-[#A0A6AE]">
                    <span className="font-semibold text-[#1C1E21] dark:text-white">1 on 1 conversations</span>
                    <span className="mt-0.5">Always locked to strictly 2 people</span>
                  </div>
                </div>
              </div>

              <div className="rounded-xl border border-[#E4E6EB] bg-white p-5 dark:border-[#2A2E35] dark:bg-[#14171D]">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <h2 className="font-display text-sm font-bold text-[#1C1E21] dark:text-white">
                      Word &amp; spam filter
                    </h2>
                    <p className="mt-0.5 text-xs text-[#65676B] dark:text-[#A0A6AE]">
                      Mask matching words with asterisks or block the message completely.
                    </p>
                  </div>
                  <div className="flex items-center gap-3">
                    <select
                      aria-label="Filter mode"
                      value={rateDraft.wordFilterMode}
                      onChange={(e) =>
                        setRateDraft({
                          ...rateDraft,
                          wordFilterMode: e.target.value === 'block' ? 'block' : 'mask',
                        })
                      }
                      className="min-h-[36px] rounded-lg border border-[#E4E6EB] bg-[#F5F6F8] px-3 text-xs font-medium text-[#1C1E21] dark:border-[#2A2E35] dark:bg-[#1C1F26] dark:text-white"
                    >
                      <option value="mask">Mode: Mask (***)</option>
                      <option value="block">Mode: Block message</option>
                    </select>
                    <button
                      type="button"
                      onClick={() =>
                        setRateDraft({ ...rateDraft, wordFilterEnabled: !rateDraft.wordFilterEnabled })
                      }
                      className={`min-h-[36px] rounded-lg px-3 text-xs font-semibold ${
                        rateDraft.wordFilterEnabled
                          ? 'bg-[#16A34A]/15 text-[#15803D] dark:text-[#4ADE80]'
                          : 'bg-[#F0F2F5] text-[#65676B] dark:bg-[#1C1F26]'
                      }`}
                    >
                      {rateDraft.wordFilterEnabled ? 'Filter On' : 'Filter Off'}
                    </button>
                  </div>
                </div>
                <textarea
                  rows={3}
                  value={blockedWordsInput}
                  onChange={(e) => setBlockedWordsInput(e.target.value)}
                  placeholder="Enter words separated by commas..."
                  className="mt-4 w-full rounded-lg border border-[#E4E6EB] bg-[#F5F6F8] p-3 text-xs text-[#1C1E21] outline-none focus:border-[#0084FF] dark:border-[#2A2E35] dark:bg-[#1C1F26] dark:text-white"
                />
                <div className="mt-4 flex justify-end">
                  <button
                    type="button"
                    onClick={saveRateLimits}
                    className="min-h-[42px] rounded-xl bg-[#0084FF] px-5 text-sm font-semibold text-white hover:bg-[#0073E0]"
                  >
                    Apply Rate Limits Live
                  </button>
                </div>
              </div>
            </div>
          ) : tab === 'subscriptions' && plansDraft && settingsDraft ? (
            (() => {
              const allRequests = snapshot.upgradeRequests;
              const pendingReqs = allRequests.filter((r) => r.status === 'pending');
              const approvedReqs = allRequests.filter((r) => r.status === 'approved');
              const approvedRevenue = approvedReqs.reduce((s, r) => s + (Number(r.quotedTotalUsd) || 0), 0);
              const pendingRevenue = pendingReqs.reduce((s, r) => s + (Number(r.quotedTotalUsd) || 0), 0);
              const paidAccounts = snapshot.accounts.filter((a) => a.planId === 'pro' || a.planId === 'business');
              const enabledMethods = (methodsDraft ?? []).filter((m) => m.enabled);
              const cryptoMissingAddress = enabledMethods.filter(
                (m) => m.type === 'crypto' && !(m.instructions || '').trim()
              );
              const qUpgrade = upgradeSearch.trim().toLowerCase();
              const filteredRequests = allRequests.filter((r) => {
                if (upgradeStatusFilter !== 'all' && r.status !== upgradeStatusFilter) return false;
                if (upgradeTypeFilter !== 'all' && r.paymentMethodType !== upgradeTypeFilter) return false;
                if (!qUpgrade) return true;
                return (
                  r.userName.toLowerCase().includes(qUpgrade) ||
                  (r.proofCode || '').toLowerCase().includes(qUpgrade) ||
                  (r.paymentMethodLabel || '').toLowerCase().includes(qUpgrade) ||
                  (r.roomId || '').toLowerCase().includes(qUpgrade)
                );
              });
              const qSub = subscriberSearch.trim().toLowerCase();
              const filteredPaid = paidAccounts.filter((a) => {
                if (!qSub) return true;
                return (
                  a.username.toLowerCase().includes(qSub) ||
                  a.fullName.toLowerCase().includes(qSub) ||
                  a.safeNumber.includes(qSub.replace(/\D/g, ''))
                );
              });

              return (
                <div className="space-y-5">
                  {/* Live KPI Summary Strip */}
                  <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
                    <div className="rounded-xl border border-[#E4E6EB] bg-white p-4 dark:border-[#2A2E35] dark:bg-[#14171D]">
                      <p className="text-[11px] font-medium text-[#65676B] dark:text-[#A0A6AE]">Approved revenue</p>
                      <p className="mt-1 font-display text-xl font-bold tabular-nums text-[#16A34A]">
                        ${approvedRevenue.toLocaleString()}
                      </p>
                      <p className="mt-0.5 text-[11px] text-[#65676B] dark:text-[#8E95A0]">
                        {approvedReqs.length} approved order{approvedReqs.length === 1 ? '' : 's'}
                      </p>
                    </div>
                    <div
                      className={`rounded-xl border p-4 ${
                        pendingReqs.length > 0
                          ? 'border-[#D97706]/40 bg-[#FEF3C7]/35 dark:bg-[#3A280C]/25'
                          : 'border-[#E4E6EB] bg-white dark:border-[#2A2E35] dark:bg-[#14171D]'
                      }`}
                    >
                      <p className="text-[11px] font-medium text-[#65676B] dark:text-[#A0A6AE]">Pending queue</p>
                      <p className="mt-1 font-display text-xl font-bold tabular-nums text-[#D97706]">
                        {pendingReqs.length}
                      </p>
                      <p className="mt-0.5 text-[11px] text-[#65676B] dark:text-[#8E95A0]">
                        ${pendingRevenue.toLocaleString()} awaiting review
                      </p>
                    </div>
                    <div className="rounded-xl border border-[#E4E6EB] bg-white p-4 dark:border-[#2A2E35] dark:bg-[#14171D]">
                      <p className="text-[11px] font-medium text-[#65676B] dark:text-[#A0A6AE]">Paid subscribers</p>
                      <p className="mt-1 font-display text-xl font-bold tabular-nums text-[#0084FF]">
                        {paidAccounts.length}
                      </p>
                      <p className="mt-0.5 text-[11px] text-[#65676B] dark:text-[#8E95A0]">
                        of {snapshot.accounts.length} total accounts
                      </p>
                    </div>
                    <div className="rounded-xl border border-[#E4E6EB] bg-white p-4 dark:border-[#2A2E35] dark:bg-[#14171D]">
                      <p className="text-[11px] font-medium text-[#65676B] dark:text-[#A0A6AE]">Payment methods</p>
                      <p className="mt-1 font-display text-xl font-bold tabular-nums text-[#1C1E21] dark:text-white">
                        {enabledMethods.length}
                      </p>
                      <p className="mt-0.5 text-[11px] text-[#65676B] dark:text-[#8E95A0]">
                        active of {(methodsDraft ?? []).length} configured
                      </p>
                    </div>
                  </div>

                  {/* Smart Payment Health Alert */}
                  {(enabledMethods.length === 0 || cryptoMissingAddress.length > 0) && (
                    <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[#D97706]/40 bg-[#FEF3C7]/60 px-4 py-2.5 text-xs text-[#92400E] dark:border-[#D97706]/40 dark:bg-[#3A280C]/40 dark:text-[#FCD34D]">
                      <div className="flex items-center gap-2">
                        <AlertTriangle className="h-4 w-4 shrink-0" />
                        <span className="font-medium">
                          {enabledMethods.length === 0
                            ? 'No payment methods are enabled right now, so users cannot check out.'
                            : `${cryptoMissingAddress.length} enabled crypto method${cryptoMissingAddress.length === 1 ? ' is' : 's are'} missing a wallet address.`}
                        </span>
                      </div>
                      <button
                        type="button"
                        onClick={() => setSubSection('methods')}
                        className="font-semibold underline hover:opacity-80"
                      >
                        Fix in Methods
                      </button>
                    </div>
                  )}

                  {/* Clean Sub-Navigation */}
                  <div className="flex flex-wrap items-center gap-1.5 rounded-xl border border-[#E4E6EB] bg-white p-1.5 dark:border-[#2A2E35] dark:bg-[#14171D]">
                    {([
                      { id: 'requests' as const, label: 'Requests & Subscribers', badge: pendingReqs.length },
                      { id: 'methods' as const, label: 'Payment Methods', badge: 0 },
                      { id: 'plans' as const, label: 'Plans & Rules', badge: 0 },
                    ]).map((item) => {
                      const active = subSection === item.id;
                      return (
                        <button
                          key={item.id}
                          type="button"
                          onClick={() => setSubSection(item.id)}
                          className={`inline-flex min-h-[36px] flex-1 items-center justify-center gap-1.5 whitespace-nowrap rounded-lg px-3 text-xs font-semibold transition-colors ${
                            active
                              ? 'bg-[#0084FF] text-white shadow-xs'
                              : 'text-[#65676B] hover:bg-[#F5F6F8] hover:text-[#1C1E21] dark:text-[#A0A6AE] dark:hover:bg-[#1C1F26] dark:hover:text-white'
                          }`}
                        >
                          <span>{item.label}</span>
                          {item.badge > 0 && (
                            <span
                              className={`inline-flex min-w-[18px] items-center justify-center rounded-full px-1.5 text-[10px] font-bold ${
                                active ? 'bg-white text-[#0084FF]' : 'bg-[#D97706] text-white'
                              }`}
                            >
                              {item.badge}
                            </span>
                          )}
                        </button>
                      );
                    })}
                  </div>

                  {/* SUB-TAB 1: REQUESTS & ACTIVE PAID SUBSCRIBERS */}
                  {subSection === 'requests' && (
                    <div className="space-y-5">
                      <div className="rounded-xl border border-[#E4E6EB] bg-white dark:border-[#2A2E35] dark:bg-[#14171D]">
                        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#E4E6EB] px-4 py-3.5 dark:border-[#2A2E35]">
                          <h2 className="font-display text-sm font-bold text-[#1C1E21] dark:text-white">
                            Payment &amp; upgrade requests ({filteredRequests.length})
                          </h2>
                          <div className="flex flex-wrap items-center gap-2">
                            <button
                              type="button"
                              onClick={exportUpgradesCsv}
                              disabled={allRequests.length === 0}
                              className="inline-flex min-h-[32px] items-center gap-1.5 rounded-lg border border-[#E4E6EB] bg-[#F5F6F8] px-2.5 text-xs font-semibold text-[#1C1E21] hover:bg-[#E8EAEE] disabled:opacity-40 dark:border-[#2A2E35] dark:bg-[#1C1F26] dark:text-white"
                            >
                              <Download className="h-3.5 w-3.5" />
                              Export CSV
                            </button>
                            {allRequests.some((r) => r.status !== 'pending') && (
                              <button
                                type="button"
                                onClick={clearResolvedUpgrades}
                                className="text-xs font-semibold text-[#65676B] hover:text-[#DC2626]"
                              >
                                Clear resolved
                              </button>
                            )}
                          </div>
                        </div>

                        {/* Search & Filter Row */}
                        <div className="flex flex-wrap items-center gap-2 border-b border-[#E4E6EB] bg-[#F8F9FB] px-4 py-2.5 dark:border-[#2A2E35] dark:bg-[#191C23]">
                          <div className="relative min-w-[180px] flex-1">
                            <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[#65676B]" />
                            <input
                              type="text"
                              value={upgradeSearch}
                              onChange={(e) => setUpgradeSearch(e.target.value)}
                              placeholder="Search user, proof code, method..."
                              className="min-h-[34px] w-full rounded-lg border border-[#E4E6EB] bg-white pl-8 pr-3 text-xs outline-none focus:border-[#0084FF] dark:border-[#2A2E35] dark:bg-[#111318] dark:text-white"
                            />
                          </div>
                          <div className="flex flex-wrap items-center gap-1">
                            {(['all', 'pending', 'approved', 'declined'] as const).map((st) => (
                              <button
                                key={st}
                                type="button"
                                onClick={() => setUpgradeStatusFilter(st)}
                                className={`rounded-lg px-2.5 py-1.5 text-[11px] font-semibold capitalize transition-colors ${
                                  upgradeStatusFilter === st
                                    ? 'bg-[#0084FF] text-white'
                                    : 'bg-white text-[#65676B] ring-1 ring-[#E4E6EB] hover:text-[#1C1E21] dark:bg-[#14171D] dark:text-[#A0A6AE] dark:ring-[#2A2E35]'
                                }`}
                              >
                                {st}
                              </button>
                            ))}
                          </div>
                          <select
                            value={upgradeTypeFilter}
                            onChange={(e) => setUpgradeTypeFilter(e.target.value as 'all' | PaymentMethodType)}
                            className="min-h-[34px] rounded-lg border border-[#E4E6EB] bg-white px-2.5 text-[11px] font-semibold text-[#1C1E21] dark:border-[#2A2E35] dark:bg-[#14171D] dark:text-white"
                            aria-label="Filter by payment type"
                          >
                            <option value="all">All types</option>
                            <option value="crypto">Crypto</option>
                            <option value="gift_card">Gift card</option>
                            <option value="bank_transfer">Bank transfer</option>
                            <option value="mobile_money">Mobile money</option>
                            <option value="custom">Custom</option>
                          </select>
                        </div>

                        {/* Optional Review Note Composer */}
                        {reviewTarget && (
                          <div className="flex flex-wrap items-center gap-2 border-b border-[#0084FF]/25 bg-[#EFF6FF] px-4 py-2.5 dark:bg-[#0D2540]/40">
                            <span className="text-xs font-semibold text-[#0F172A] dark:text-white">
                              {reviewTarget.decision === 'approve' ? 'Approve' : 'Decline'} {reviewTarget.userName}:
                            </span>
                            <input
                              type="text"
                              value={reviewNoteDraft}
                              onChange={(e) => setReviewNoteDraft(e.target.value)}
                              maxLength={240}
                              placeholder={
                                reviewTarget.decision === 'decline'
                                  ? 'Optional reason sent to user (e.g. amount short, blurry receipt)'
                                  : 'Optional confirmation note for user'
                              }
                              className="min-h-[34px] min-w-[200px] flex-1 rounded-lg border border-[#0084FF]/30 bg-white px-3 text-xs outline-none focus:border-[#0084FF] dark:bg-[#111318] dark:text-white"
                            />
                            <button
                              type="button"
                              onClick={() => void resolveUpgrade(reviewTarget.id, reviewTarget.decision, reviewNoteDraft)}
                              className={`min-h-[34px] rounded-lg px-3 text-xs font-semibold text-white ${
                                reviewTarget.decision === 'approve'
                                  ? 'bg-[#16A34A] hover:bg-[#15803D]'
                                  : 'bg-[#DC2626] hover:bg-[#B91C1C]'
                              }`}
                            >
                              Confirm {reviewTarget.decision}
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                setReviewTarget(null);
                                setReviewNoteDraft('');
                              }}
                              className="min-h-[34px] rounded-lg px-2.5 text-xs font-semibold text-[#65676B] hover:bg-white/60 dark:text-[#A0A6AE]"
                            >
                              Cancel
                            </button>
                          </div>
                        )}

                        {filteredRequests.length === 0 ? (
                          <p className="px-5 py-8 text-center text-xs text-[#65676B] dark:text-[#A0A6AE]">
                            {allRequests.length === 0
                              ? 'No payment requests yet. Crypto, gift card, and transfer submissions appear here for verification.'
                              : 'No requests match your current filters.'}
                          </p>
                        ) : (
                          <div className="overflow-x-auto">
                            <table className="w-full text-left text-xs">
                              <thead className="border-b border-[#E4E6EB] text-[#65676B] dark:border-[#2A2E35] dark:text-[#A0A6AE]">
                                <tr>
                                  <th className="px-4 py-2.5 font-medium">User</th>
                                  <th className="px-4 py-2.5 font-medium">Plan</th>
                                  <th className="px-4 py-2.5 font-medium">Method</th>
                                  <th className="px-4 py-2.5 font-medium">Proof / Scans</th>
                                  <th className="px-4 py-2.5 font-medium">Status</th>
                                  <th className="px-4 py-2.5 text-right font-medium">Action</th>
                                </tr>
                              </thead>
                              <tbody className="divide-y divide-[#E4E6EB] dark:divide-[#2A2E35]">
                                {filteredRequests.map((req) => (
                                  <tr key={req.id}>
                                    <td className="px-4 py-3">
                                      <button
                                        type="button"
                                        onClick={() => openClientProfileByUserId(req.userId)}
                                        className="text-left font-semibold text-[#1C1E21] hover:text-[#0084FF] hover:underline dark:text-white dark:hover:text-[#60A5FA]"
                                        title={`Open User Control Center for ${req.userName}`}
                                      >
                                        {req.userName}
                                      </button>
                                      <p className="text-[11px] text-[#65676B] dark:text-[#8E95A0]">
                                        {formatTime(req.createdAt)}
                                        {req.roomId ? ` · ${req.roomId}` : ''}
                                      </p>
                                      {req.note && (
                                        <p className="mt-1 max-w-[200px] truncate rounded bg-[#F5F6F8] px-1.5 py-0.5 text-[10.5px] italic text-[#475569] dark:bg-[#1C1F26] dark:text-[#CBD5E1]" title={req.note}>
                                          “{req.note}”
                                        </p>
                                      )}
                                    </td>
                                    <td className="px-4 py-3 font-medium text-[#0084FF]">
                                      <p>{req.requestedPlan === 'business' ? 'PLUS' : req.requestedPlan === 'pro' ? 'STANDARD' : 'FREE'}</p>
                                      <p className="text-[11px] text-[#65676B] dark:text-[#A0A6AE]">
                                        {req.durationMonths} mo · ${req.quotedTotalUsd}
                                      </p>
                                    </td>
                                    <td className="px-4 py-3 text-[#1C1E21] dark:text-[#E5E7EB]">
                                      <div className="space-y-0.5">
                                        <p className="font-medium">{req.paymentMethodLabel || 'Manual'}</p>
                                        {req.giftCards && req.giftCards.length > 0 ? (
                                          <div className="space-y-0.5">
                                            <p className="text-[11px] font-semibold text-[#0084FF]">
                                              {req.giftCards.length} gift card{req.giftCards.length === 1 ? '' : 's'} · ${req.declaredTotalUsd ?? req.quotedTotalUsd} declared
                                            </p>
                                            <div className="space-y-1">
                                              {req.giftCards.map((gc, gIdx) => {
                                                const cStatus = gc.status ?? 'pending';
                                                const statusTone =
                                                  cStatus === 'approved'
                                                    ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300'
                                                    : cStatus === 'rejected'
                                                    ? 'bg-rose-500/15 text-rose-700 dark:text-rose-300'
                                                    : 'bg-[#0084FF]/10 text-[#0084FF]';
                                                const isRejecting =
                                                  cardRejectDraft?.requestId === req.id &&
                                                  cardRejectDraft?.cardId === gc.id;
                                                const isBusy = cardReviewBusyKey === `${req.id}:${gc.id}`;
                                                return (
                                                  <div key={gc.id || gIdx} className="rounded border border-[#E4E6EB] bg-[#F8FAFC] p-1.5 dark:border-[#2A2E35] dark:bg-[#0F1218]">
                                                    <div className="flex flex-wrap items-center justify-between gap-1">
                                                      <span className={`rounded px-1.5 py-0.5 font-mono text-[10px] font-semibold ${statusTone}`}>
                                                        #{gIdx + 1} {gc.brand === 'razer_gold' ? 'Razer' : gc.brand === 'apple' ? 'Apple' : 'Steam'} ${gc.valueUsd} · {cStatus}
                                                      </span>
                                                      {req.status === 'pending' && (
                                                        <div className="flex items-center gap-1">
                                                          <button
                                                            type="button"
                                                            disabled={isBusy || cStatus === 'approved'}
                                                            onClick={() => void reviewUpgradeCard(req.id, gc.id, 'approved')}
                                                            className="rounded bg-emerald-600 px-1.5 py-0.5 text-[9.5px] font-semibold text-white hover:bg-emerald-700 disabled:opacity-40"
                                                          >
                                                            OK
                                                          </button>
                                                          <button
                                                            type="button"
                                                            disabled={isBusy}
                                                            onClick={() =>
                                                              setCardRejectDraft(
                                                                isRejecting ? null : { requestId: req.id, cardId: gc.id, note: gc.reviewerNote || '' }
                                                              )
                                                            }
                                                            className="rounded bg-rose-600 px-1.5 py-0.5 text-[9.5px] font-semibold text-white hover:bg-rose-700 disabled:opacity-40"
                                                          >
                                                            Reject
                                                          </button>
                                                        </div>
                                                      )}
                                                    </div>
                                                    {gc.reviewerNote && !isRejecting && (
                                                      <p className="mt-0.5 text-[9.5px] text-rose-600 dark:text-rose-300">
                                                        Note: {gc.reviewerNote}
                                                      </p>
                                                    )}
                                                    {isRejecting && (
                                                      <div className="mt-1 flex items-center gap-1">
                                                        <input
                                                          type="text"
                                                          value={cardRejectDraft.note}
                                                          onChange={(e) =>
                                                            setCardRejectDraft((prev) => (prev ? { ...prev, note: e.target.value } : null))
                                                          }
                                                          placeholder="Reason (e.g. blurry back)"
                                                          className="min-w-0 flex-1 rounded border border-[#CBD5E1] bg-white px-1.5 py-0.5 text-[10px] text-[#1C1E21] dark:border-[#334155] dark:bg-[#14171D] dark:text-white"
                                                        />
                                                        <button
                                                          type="button"
                                                          disabled={isBusy}
                                                          onClick={() =>
                                                            void reviewUpgradeCard(req.id, gc.id, 'rejected', cardRejectDraft.note)
                                                          }
                                                          className="shrink-0 rounded bg-rose-600 px-1.5 py-0.5 text-[9.5px] font-semibold text-white hover:bg-rose-700"
                                                        >
                                                          Save
                                                        </button>
                                                      </div>
                                                    )}
                                                  </div>
                                                );
                                              })}
                                            </div>
                                          </div>
                                        ) : (
                                          req.giftCardBrand && (
                                            <p className="text-[11px] font-semibold text-[#0084FF]">
                                              {req.giftCardBrand === 'razer_gold'
                                                ? 'Razer Gold'
                                                : req.giftCardBrand === 'apple'
                                                ? 'Apple Gift Card'
                                                : 'Steam Gift Card'}
                                            </p>
                                          )
                                        )}
                                        {req.giftCardPolicyAccepted && (
                                          <p className="inline-flex items-center gap-1 text-[10px] font-medium text-[#16A34A]">
                                            <ShieldCheck className="h-3 w-3" /> New &amp; ≤12h confirmed
                                          </p>
                                        )}
                                      </div>
                                    </td>
                                    <td className="px-4 py-3">
                                      {req.giftCards && req.giftCards.length > 0 ? (
                                        <div className="space-y-1.5">
                                          {req.giftCards.map((gc, gIdx) => {
                                            const brandName =
                                              gc.brand === 'razer_gold'
                                                ? 'Razer'
                                                : gc.brand === 'apple'
                                                ? 'Apple'
                                                : 'Steam';
                                            return (
                                              <div key={gc.id || gIdx} className="flex flex-wrap items-center gap-1">
                                                <span className="mr-0.5 font-mono text-[9.5px] font-bold text-[#65676B] dark:text-[#A0A6AE]">
                                                  #{gIdx + 1}
                                                </span>
                                                {(
                                                  [
                                                    { label: 'Front', src: gc.cardFrontImage },
                                                    { label: 'Back', src: gc.cardBackImage },
                                                    { label: 'Receipt', src: gc.receiptImage },
                                                  ] as const
                                                )
                                                  .filter(
                                                    (item): item is { label: 'Front' | 'Back' | 'Receipt'; src: string } =>
                                                      typeof item.src === 'string' &&
                                                      /^data:image\/(jpeg|png|webp);base64,/i.test(item.src)
                                                  )
                                                  .map((item) => (
                                                    <button
                                                      key={`${gIdx}-${item.label}`}
                                                      type="button"
                                                      onClick={() =>
                                                        setProofPreview({
                                                          src: item.src,
                                                          label: `${req.userName} · Card #${gIdx + 1} ${brandName} ($${gc.valueUsd}) · ${item.label}`,
                                                        })
                                                      }
                                                      className="group overflow-hidden rounded border border-[#E4E6EB] bg-[#F8FAFC] text-center transition-colors hover:border-[#0084FF] dark:border-[#2A2E35] dark:bg-[#0B0E14]"
                                                      title={`Inspect Card #${gIdx + 1} ${item.label}`}
                                                    >
                                                      <img
                                                        src={item.src}
                                                        alt={`${req.userName} card ${gIdx + 1} ${item.label}`}
                                                        className="h-9 w-12 object-cover"
                                                      />
                                                      <span className="block px-0.5 py-0.5 text-[8.5px] font-semibold text-[#65676B] group-hover:text-[#0084FF] dark:text-[#A0A6AE]">
                                                        {item.label}
                                                      </span>
                                                    </button>
                                                  ))}
                                              </div>
                                            );
                                          })}
                                        </div>
                                      ) : req.cardFrontImage || req.cardBackImage || req.receiptImage ? (
                                        <div className="flex flex-wrap items-center gap-1.5">
                                          {(
                                            [
                                              { label: 'Front', src: req.cardFrontImage },
                                              { label: 'Back', src: req.cardBackImage },
                                              { label: 'Receipt', src: req.receiptImage },
                                            ] as const
                                          )
                                            .filter(
                                              (item): item is { label: 'Front' | 'Back' | 'Receipt'; src: string } =>
                                                typeof item.src === 'string' &&
                                                /^data:image\/(jpeg|png|webp);base64,/i.test(item.src)
                                            )
                                            .map((item) => (
                                              <button
                                                key={item.label}
                                                type="button"
                                                onClick={() =>
                                                  setProofPreview({
                                                    src: item.src,
                                                    label: `${req.userName} · ${item.label}${
                                                      req.giftCardBrand ? ` (${req.giftCardBrand.replace('_', ' ')})` : ''
                                                    }`,
                                                  })
                                                }
                                                className="group overflow-hidden rounded-lg border border-[#E4E6EB] bg-[#F8FAFC] text-center transition-colors hover:border-[#0084FF] dark:border-[#2A2E35] dark:bg-[#0B0E14]"
                                                title={`Inspect ${item.label}`}
                                              >
                                                <img
                                                  src={item.src}
                                                  alt={`${req.userName} ${item.label}`}
                                                  className="h-10 w-14 object-cover"
                                                />
                                                <span className="block px-1 py-0.5 text-[9px] font-semibold text-[#65676B] group-hover:text-[#0084FF] dark:text-[#A0A6AE]">
                                                  {item.label}
                                                </span>
                                              </button>
                                            ))}
                                        </div>
                                      ) : req.proofCode ? (
                                        <div className="flex items-center gap-1.5">
                                          <span className="max-w-[180px] truncate font-mono text-[11px] text-[#1C1E21] dark:text-white" title={req.proofCode}>
                                            {req.proofCode}
                                          </span>
                                          <button
                                            type="button"
                                            onClick={() => copyProofCode(req.proofCode)}
                                            className="rounded p-1 text-[#65676B] hover:bg-[#F0F2F5] dark:hover:bg-[#23272F]"
                                            title="Copy code"
                                            aria-label="Copy payment code"
                                          >
                                            <Copy className="h-3.5 w-3.5" />
                                          </button>
                                        </div>
                                      ) : (
                                        <span className="text-[#65676B]">None</span>
                                      )}
                                    </td>
                                    <td className="px-4 py-3">
                                      <span
                                        className={`font-semibold capitalize ${
                                          req.status === 'approved'
                                            ? 'text-[#16A34A]'
                                            : req.status === 'declined'
                                            ? 'text-[#DC2626]'
                                            : 'text-[#D97706]'
                                        }`}
                                      >
                                        {req.status}
                                      </span>
                                    </td>
                                    <td className="px-4 py-3 text-right">
                                      <div className="inline-flex items-center gap-1.5">
                                        {req.status === 'pending' ? (
                                          <>
                                            <button
                                              type="button"
                                              onClick={() => void resolveUpgrade(req.id, 'approve')}
                                              className="inline-flex items-center gap-1 rounded-lg bg-[#16A34A] px-2.5 py-1.5 font-semibold text-white hover:bg-[#15803D]"
                                            >
                                              <Check className="h-3.5 w-3.5" /> Approve
                                            </button>
                                            <button
                                              type="button"
                                              onClick={() => {
                                                setReviewTarget({ id: req.id, decision: 'decline', userName: req.userName });
                                                setReviewNoteDraft('');
                                              }}
                                              className="inline-flex items-center gap-1 rounded-lg border border-[#E4E6EB] px-2.5 py-1.5 font-medium text-[#DC2626] hover:bg-[#DC2626]/10 dark:border-[#2A2E35]"
                                            >
                                              <X className="h-3.5 w-3.5" /> Decline
                                            </button>
                                          </>
                                        ) : (
                                          <span className="text-[#65676B] dark:text-[#8E95A0]">Done</span>
                                        )}
                                        <button
                                          type="button"
                                          onClick={() => deleteUpgrade(req.id)}
                                          className="rounded p-1.5 text-[#65676B] hover:bg-[#DC2626]/10 hover:text-[#DC2626]"
                                          title="Delete request"
                                        >
                                          <Trash2 className="h-3.5 w-3.5" />
                                        </button>
                                      </div>
                                    </td>
                                  </tr>
                                ))}
                              </tbody>
                            </table>
                          </div>
                        )}
                      </div>

                      {/* Active Paid Subscribers Quick Manager */}
                      <div className="rounded-xl border border-[#E4E6EB] bg-white dark:border-[#2A2E35] dark:bg-[#14171D]">
                        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#E4E6EB] px-4 py-3 dark:border-[#2A2E35]">
                          <div>
                            <h3 className="font-display text-sm font-bold text-[#1C1E21] dark:text-white">
                              Active paid subscribers ({paidAccounts.length})
                            </h3>
                            <p className="text-[11px] text-[#65676B] dark:text-[#A0A6AE]">
                              Change any user’s tier instantly.
                            </p>
                          </div>
                          <div className="relative w-full max-w-[220px]">
                            <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[#65676B]" />
                            <input
                              type="text"
                              value={subscriberSearch}
                              onChange={(e) => setSubscriberSearch(e.target.value)}
                              placeholder="Filter subscribers..."
                              className="min-h-[32px] w-full rounded-lg border border-[#E4E6EB] bg-[#F5F6F8] pl-8 pr-3 text-xs outline-none focus:border-[#0084FF] dark:border-[#2A2E35] dark:bg-[#1C1F26] dark:text-white"
                            />
                          </div>
                        </div>
                        {filteredPaid.length === 0 ? (
                          <p className="px-4 py-6 text-center text-xs text-[#65676B] dark:text-[#A0A6AE]">
                            {paidAccounts.length === 0
                              ? 'No paid subscribers yet. Approve a payment request above or upgrade a user in Accounts.'
                              : 'No matching paid subscribers.'}
                          </p>
                        ) : (
                          <div className="divide-y divide-[#E4E6EB] dark:divide-[#2A2E35]">
                            {filteredPaid.map((acc) => (
                              <div key={acc.userId} className="flex flex-wrap items-center justify-between gap-3 px-4 py-2.5 text-xs">
                                <button
                                  type="button"
                                  onClick={() => openAccountEditor(acc)}
                                  className="flex min-w-0 items-center gap-2.5 text-left"
                                  title={`Open User Control Center for ${acc.username || acc.fullName}`}
                                >
                                  <Avatar name={acc.username || acc.fullName} color={acc.avatarColor} imageUrl={acc.avatarUrl} size="sm" />
                                  <div className="min-w-0">
                                    <p className="truncate font-semibold text-[#1C1E21] hover:text-[#0084FF] dark:text-white dark:hover:text-[#60A5FA]">
                                      {acc.username || acc.fullName}
                                    </p>
                                    <p className="font-mono text-[11px] text-[#65676B] dark:text-[#A0A6AE]">
                                      {formatSafeNumber(acc.safeNumber)} · {acc.online ? 'Online' : 'Offline'}
                                    </p>
                                  </div>
                                </button>
                                <select
                                  value={acc.planId}
                                  disabled={planBusyUserId === acc.userId}
                                  onChange={(e) => void quickChangeUserPlan(acc.userId, e.target.value as PlanId, acc.username || acc.fullName)}
                                  className="min-h-[34px] rounded-lg border border-[#E4E6EB] bg-[#F5F6F8] px-2.5 text-xs font-semibold text-[#0084FF] disabled:opacity-50 dark:border-[#2A2E35] dark:bg-[#1C1F26]"
                                  aria-label={`Change plan for ${acc.username}`}
                                >
                                  <option value="free">Free</option>
                                  <option value="pro">Standard</option>
                                  <option value="business">Plus</option>
                                </select>
                              </div>
                            ))}
                          </div>
                        )}
                      </div>
                    </div>
                  )}

                  {/* SUB-TAB 2: PAYMENT METHODS & CRYPTO EXCHANGES */}
                  {subSection === 'methods' && (
                    <div className="space-y-5">

              {/* Payment Methods Manager (Crypto, Gift Cards, Bank Transfer, Mobile Money, Custom) */}
              <div className="rounded-xl border border-[#E4E6EB] bg-white p-5 dark:border-[#2A2E35] dark:bg-[#14171D]">
                <h2 className="font-display text-sm font-bold text-[#1C1E21] dark:text-white">
                  Accepted payment methods
                </h2>
                <p className="mt-0.5 text-xs text-[#65676B] dark:text-[#A0A6AE]">
                  Only enabled methods appear to users. Regional routing applies automatically:{' '}
                  <span className="font-semibold text-[#1C1E21] dark:text-[#E5E7EB]">
                    USA shows Gift Cards &amp; all admin-enabled methods · Asia &amp; Russia show Card only · All other countries show Gift Cards and Crypto matched to their country and currency.
                  </span>
                </p>

                <div className="mt-4 space-y-3">
                  {(methodsDraft ?? []).map((method, idx) => {
                    const isGiftCard = method.type === 'gift_card';
                    const isCard = method.type === 'card';
                    return (
                    <div
                      key={method.id}
                      className="rounded-xl border border-[#E4E6EB] p-4 dark:border-[#2A2E35]"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex flex-wrap items-center gap-2">
                          <input
                            type="text"
                            value={method.label}
                            onChange={(e) =>
                              setMethodsDraft((prev) =>
                                prev ? prev.map((m, i) => (i === idx ? { ...m, label: e.target.value } : m)) : prev
                              )
                            }
                            className="min-h-[34px] rounded-lg border border-[#E4E6EB] bg-[#F5F6F8] px-3 text-xs font-semibold dark:border-[#2A2E35] dark:bg-[#1C1F26] dark:text-white"
                          />
                          <select
                            aria-label="Payment method type"
                            value={method.type}
                            onChange={(e) => {
                              const nextType = e.target.value as PaymentMethodType;
                              setMethodsDraft((prev) =>
                                prev
                                  ? prev.map((m, i) =>
                                      i === idx
                                        ? {
                                            ...m,
                                            type: nextType,
                                            requiresProofCode: nextType !== 'gift_card',
                                            proofLabel:
                                              nextType === 'gift_card'
                                                ? 'Scanned Card & Receipt Photos'
                                                : m.proofLabel,
                                          }
                                        : m
                                    )
                                  : prev
                              );
                            }}
                            className="min-h-[34px] rounded-lg border border-[#E4E6EB] bg-[#F5F6F8] px-2.5 text-xs dark:border-[#2A2E35] dark:bg-[#1C1F26] dark:text-white"
                          >
                            <option value="crypto">Crypto</option>
                            <option value="gift_card">Gift Card</option>
                            <option value="bank_transfer">Bank Transfer</option>
                            <option value="mobile_money">Mobile Money</option>
                            <option value="card">Card / Link</option>
                            <option value="custom">Custom</option>
                          </select>
                        </div>

                        <div className="flex items-center gap-1.5">
                          <button
                            type="button"
                            disabled={idx === 0}
                            onClick={() => void movePaymentMethod(idx, -1)}
                            className="rounded-lg border border-[#E4E6EB] p-1.5 text-[#65676B] hover:bg-[#F0F2F5] disabled:opacity-35 dark:border-[#2A2E35] dark:text-[#A0A6AE] dark:hover:bg-[#1C1F26]"
                            title="Move up"
                            aria-label={`Move ${method.label} up`}
                          >
                            <ArrowUp className="h-3.5 w-3.5" />
                          </button>
                          <button
                            type="button"
                            disabled={idx === (methodsDraft?.length ?? 1) - 1}
                            onClick={() => void movePaymentMethod(idx, 1)}
                            className="rounded-lg border border-[#E4E6EB] p-1.5 text-[#65676B] hover:bg-[#F0F2F5] disabled:opacity-35 dark:border-[#2A2E35] dark:text-[#A0A6AE] dark:hover:bg-[#1C1F26]"
                            title="Move down"
                            aria-label={`Move ${method.label} down`}
                          >
                            <ArrowDown className="h-3.5 w-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => void duplicatePaymentMethod(method)}
                            className="rounded-lg border border-[#E4E6EB] p-1.5 text-[#65676B] hover:bg-[#F0F2F5] dark:border-[#2A2E35] dark:text-[#A0A6AE] dark:hover:bg-[#1C1F26]"
                            title="Duplicate method"
                            aria-label={`Duplicate ${method.label}`}
                          >
                            <Copy className="h-3.5 w-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() =>
                              setMethodsDraft((prev) =>
                                prev ? prev.map((m, i) => (i === idx ? { ...m, enabled: !m.enabled } : m)) : prev
                              )
                            }
                            className={`min-h-[32px] rounded-lg px-2.5 text-xs font-semibold ${
                              method.enabled
                                ? 'bg-[#16A34A]/15 text-[#15803D] dark:text-[#4ADE80]'
                                : 'bg-[#F0F2F5] text-[#65676B] dark:bg-[#1C1F26]'
                            }`}
                          >
                            {method.enabled ? 'Enabled' : 'Disabled'}
                          </button>
                          <button
                            type="button"
                            onClick={() => deletePaymentMethod(method.id)}
                            className="rounded-lg p-1.5 text-[#DC2626] hover:bg-[#DC2626]/10"
                            title="Delete payment method"
                            aria-label={`Delete ${method.label}`}
                          >
                            <Trash2 className="h-4 w-4" />
                          </button>
                        </div>
                      </div>

                      {isGiftCard && (
                        <p className="mt-2.5 rounded-lg border border-[#0084FF]/25 bg-[#0084FF]/5 px-3 py-2 text-[11px] leading-relaxed text-[#1C1E21] dark:text-[#D5D9DF]">
                          Client UI uses the built in <strong>Apple Gift Card, Razer Gold &amp; Steam</strong> scanner
                          (card front, scratched back &amp; purchase receipt ≤ 12 hours). Manual code entry and the
                          instructions box below are not shown to users.
                        </p>
                      )}

                      <div className="mt-3 grid grid-cols-1 gap-2.5 md:grid-cols-2">
                        <input
                          type="text"
                          value={method.networkOrRegion}
                          onChange={(e) =>
                            setMethodsDraft((prev) =>
                              prev
                                ? prev.map((m, i) => (i === idx ? { ...m, networkOrRegion: e.target.value } : m))
                                : prev
                            )
                          }
                          placeholder={
                            isGiftCard
                              ? 'Shown subtitle (e.g., Apple · Razer Gold · Steam)'
                              : 'Network / region (e.g., TRC20 or Visa · Mastercard)'
                          }
                          className="min-h-[36px] rounded-lg border border-[#E4E6EB] bg-[#F5F6F8] px-3 text-xs dark:border-[#2A2E35] dark:bg-[#1C1F26] dark:text-white"
                        />
                        <input
                          type="text"
                          disabled={isGiftCard}
                          value={isGiftCard ? 'Scanned Card & Receipt Photos' : method.proofLabel}
                          onChange={(e) =>
                            setMethodsDraft((prev) =>
                              prev
                                ? prev.map((m, i) => (i === idx ? { ...m, proofLabel: e.target.value } : m))
                                : prev
                            )
                          }
                          placeholder="Proof input label (e.g., Transaction Hash / Reference)"
                          className="min-h-[36px] rounded-lg border border-[#E4E6EB] bg-[#F5F6F8] px-3 text-xs disabled:opacity-60 dark:border-[#2A2E35] dark:bg-[#1C1F26] dark:text-white"
                        />
                      </div>
                      <textarea
                        rows={2}
                        value={method.instructions}
                        onChange={(e) =>
                          setMethodsDraft((prev) =>
                            prev
                              ? prev.map((m, i) => (i === idx ? { ...m, instructions: e.target.value } : m))
                              : prev
                          )
                        }
                        placeholder={
                          isGiftCard
                            ? 'Internal notes (client displays built in Apple / Razer Gold / Steam rules & scanner)'
                            : 'Wallet address, bank details, or payment instructions shown to users...'
                        }
                        className="mt-2.5 w-full rounded-lg border border-[#E4E6EB] bg-[#F5F6F8] p-2.5 font-mono text-xs dark:border-[#2A2E35] dark:bg-[#1C1F26] dark:text-white"
                      />
                      <div className="mt-2.5 grid grid-cols-1 gap-2.5 sm:grid-cols-3">
                        <input
                          type="text"
                          value={method.cryptoSymbol ?? ''}
                          onChange={(e) =>
                            setMethodsDraft((prev) =>
                              prev
                                ? prev.map((m, i) =>
                                    i === idx ? { ...m, cryptoSymbol: e.target.value.toUpperCase() } : m
                                  )
                                : prev
                            )
                          }
                          placeholder="Coin symbol (e.g. BTC, USDT, ETH)"
                          className="min-h-[34px] rounded-lg border border-[#E4E6EB] bg-[#F5F6F8] px-3 font-mono text-xs dark:border-[#2A2E35] dark:bg-[#1C1F26] dark:text-white"
                        />
                        <input
                          type="text"
                          value={method.currencyHint ?? ''}
                          onChange={(e) =>
                            setMethodsDraft((prev) =>
                              prev
                                ? prev.map((m, i) =>
                                    i === idx ? { ...m, currencyHint: e.target.value.toUpperCase() } : m
                                  )
                                : prev
                            )
                          }
                          placeholder="Currency hint (e.g. EUR, GBP)"
                          className="min-h-[34px] rounded-lg border border-[#E4E6EB] bg-[#F5F6F8] px-3 font-mono text-xs dark:border-[#2A2E35] dark:bg-[#1C1F26] dark:text-white"
                        />
                        <input
                          type="text"
                          value={method.badgeText ?? ''}
                          onChange={(e) =>
                            setMethodsDraft((prev) =>
                              prev
                                ? prev.map((m, i) => (i === idx ? { ...m, badgeText: e.target.value } : m))
                                : prev
                            )
                          }
                          placeholder="Custom badge (e.g. Fastest)"
                          className="min-h-[34px] rounded-lg border border-[#E4E6EB] bg-[#F5F6F8] px-3 text-xs dark:border-[#2A2E35] dark:bg-[#1C1F26] dark:text-white"
                        />
                      </div>

                      <div className="mt-2.5 grid grid-cols-1 gap-2.5 md:grid-cols-2">
                        <input
                          type="text"
                          value={(method.allowedCountries ?? []).join(', ')}
                          onChange={(e) => {
                            const codes = e.target.value
                              .split(/[,\s]+/)
                              .map((s) => s.trim().toUpperCase())
                              .filter(Boolean);
                            setMethodsDraft((prev) =>
                              prev
                                ? prev.map((m, i) => (i === idx ? { ...m, allowedCountries: codes } : m))
                                : prev
                            );
                          }}
                          placeholder="Specific countries ISO (e.g. MC, FR, GB) or blank for region"
                          className="min-h-[34px] rounded-lg border border-[#E4E6EB] bg-[#F5F6F8] px-3 font-mono text-xs dark:border-[#2A2E35] dark:bg-[#1C1F26] dark:text-white"
                        />
                        {!isGiftCard && (
                          <label className="inline-flex cursor-pointer items-center gap-2 rounded-lg border border-[#E4E6EB] bg-[#F5F6F8] px-3 py-1.5 text-xs dark:border-[#2A2E35] dark:bg-[#1C1F26]">
                            <input
                              type="checkbox"
                              checked={method.requiresProofCode}
                              onChange={(e) =>
                                setMethodsDraft((prev) =>
                                  prev
                                    ? prev.map((m, i) =>
                                        i === idx ? { ...m, requiresProofCode: e.target.checked } : m
                                      )
                                    : prev
                                )
                              }
                              className="h-3.5 w-3.5 accent-[#0084FF]"
                            />
                            <span className="text-[#1C1E21] dark:text-[#E5E7EB]">
                              Require proof code / TXID on checkout
                            </span>
                          </label>
                        )}
                      </div>

                      <div className="mt-2.5 flex flex-wrap items-center justify-between gap-3">
                        <div className="flex flex-wrap items-center gap-2 text-[11px]">
                          {isGiftCard ? (
                            <span className="font-medium text-[#0084FF]">
                              Shown in USA, Europe, Africa &amp; Other (or override with ISO country codes above)
                            </span>
                          ) : isCard ? (
                            <span className="font-medium text-[#0084FF]">
                              Shown in Asia &amp; Russia (or override with ISO country codes above)
                            </span>
                          ) : (
                            <>
                              <span className="font-semibold text-[#65676B] dark:text-[#A0A6AE]">
                                Regions:
                              </span>
                              {REGION_OPTIONS.filter(
                                (reg) =>
                                  reg.id === 'us' ||
                                  reg.id === 'europe' ||
                                  reg.id === 'africa' ||
                                  reg.id === 'other'
                              ).map((reg) => {
                                const currentRegions =
                                  method.allowedRegions ?? ['us', 'europe', 'africa', 'other'];
                                const checked = currentRegions.includes(reg.id);
                                return (
                                  <label key={reg.id} className="inline-flex cursor-pointer items-center gap-1">
                                    <input
                                      type="checkbox"
                                      checked={checked}
                                      onChange={(e) => {
                                        const nextRegions = e.target.checked
                                          ? Array.from(new Set([...currentRegions, reg.id]))
                                          : currentRegions.filter((r) => r !== reg.id);
                                        setMethodsDraft((prev) =>
                                          prev
                                            ? prev.map((m, i) =>
                                                i === idx ? { ...m, allowedRegions: nextRegions } : m
                                              )
                                            : prev
                                        );
                                      }}
                                      className="h-3.5 w-3.5 accent-[#0084FF]"
                                    />
                                    <span className="text-[#1C1E21] dark:text-[#E5E7EB]">{reg.label}</span>
                                  </label>
                                );
                              })}
                            </>
                          )}
                        </div>
                        <button
                          type="button"
                          onClick={() => savePaymentMethod(method)}
                          className="min-h-[34px] rounded-lg bg-[#0084FF] px-3.5 text-xs font-semibold text-white hover:bg-[#0073E0]"
                        >
                          Save Method
                        </button>
                      </div>
                    </div>
                  );})}
                </div>

                {/* Add New Payment Method Form */}
                <form
                  onSubmit={addPaymentMethod}
                  className="mt-5 rounded-xl border border-dashed border-[#E4E6EB] p-4 dark:border-[#2A2E35]"
                >
                  <p className="text-xs font-semibold text-[#1C1E21] dark:text-white">Add new payment method</p>
                  <div className="mt-3 grid grid-cols-1 gap-2.5 md:grid-cols-3">
                    <input
                      type="text"
                      value={newMethod.label}
                      onChange={(e) => setNewMethod({ ...newMethod, label: e.target.value })}
                      placeholder={
                        newMethod.type === 'gift_card'
                          ? 'Name (e.g., Gift Cards)'
                          : 'Name (e.g., Ethereum, Bank Wire, Mobile Wallet)'
                      }
                      className="min-h-[36px] rounded-lg border border-[#E4E6EB] bg-[#F5F6F8] px-3 text-xs dark:border-[#2A2E35] dark:bg-[#1C1F26] dark:text-white"
                    />
                    <select
                      aria-label="New payment method type"
                      value={newMethod.type}
                      onChange={(e) =>
                        setNewMethod({ ...newMethod, type: e.target.value as PaymentMethodType })
                      }
                      className="min-h-[36px] rounded-lg border border-[#E4E6EB] bg-[#F5F6F8] px-3 text-xs dark:border-[#2A2E35] dark:bg-[#1C1F26] dark:text-white"
                    >
                      <option value="crypto">Crypto</option>
                      <option value="gift_card">Gift Card (Scanner)</option>
                      <option value="bank_transfer">Bank Transfer</option>
                      <option value="mobile_money">Mobile Money</option>
                      <option value="card">Card / Link (Asia &amp; Russia)</option>
                      <option value="custom">Custom</option>
                    </select>
                    <input
                      type="text"
                      value={newMethod.networkOrRegion}
                      onChange={(e) => setNewMethod({ ...newMethod, networkOrRegion: e.target.value })}
                      placeholder={
                        newMethod.type === 'gift_card'
                          ? 'Apple · Razer Gold · Steam'
                          : 'Network / Region'
                      }
                      className="min-h-[36px] rounded-lg border border-[#E4E6EB] bg-[#F5F6F8] px-3 text-xs dark:border-[#2A2E35] dark:bg-[#1C1F26] dark:text-white"
                    />
                  </div>
                  <div className="mt-2.5 grid grid-cols-1 gap-2.5 md:grid-cols-3">
                    <input
                      type="text"
                      value={newMethod.instructions}
                      onChange={(e) => setNewMethod({ ...newMethod, instructions: e.target.value })}
                      placeholder={
                        newMethod.type === 'gift_card'
                          ? 'Optional internal note (uses built in scanner UI)'
                          : 'Wallet address or payment instructions'
                      }
                      className="min-h-[36px] rounded-lg border border-[#E4E6EB] bg-[#F5F6F8] px-3 font-mono text-xs md:col-span-2 dark:border-[#2A2E35] dark:bg-[#1C1F26] dark:text-white"
                    />
                    <button
                      type="submit"
                      className="inline-flex min-h-[36px] items-center justify-center gap-1.5 rounded-lg bg-[#0084FF] px-4 text-xs font-semibold text-white hover:bg-[#0073E0]"
                    >
                      <Plus className="h-3.5 w-3.5" />
                      <span>Add Method</span>
                    </button>
                  </div>
                </form>
              </div>

              {/* Editable Crypto Exchange Buying Guides */}
              <div className="rounded-xl border border-[#E4E6EB] bg-white p-5 dark:border-[#2A2E35] dark:bg-[#14171D]">
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div>
                    <h3 className="font-display text-sm font-semibold text-[#1C1E21] dark:text-white">
                      Crypto Exchange Buying Links (Shown on Checkout)
                    </h3>
                    <p className="mt-0.5 text-xs text-[#65676B] dark:text-[#A0A6AE]">
                      Customize trusted crypto exchanges shown to users by region or ISO country code (for example MC, FR, NG, ZA, BR). All links must use https://.
                    </p>
                  </div>
                </div>

                <div className="mt-4 space-y-3">
                  {(exchangesDraft ?? []).map((guide, idx) => (
                    <div
                      key={guide.id}
                      className="rounded-xl border border-[#E4E6EB] bg-[#F8F9FB] p-3.5 dark:border-[#2A2E35] dark:bg-[#191C23]"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <label className="inline-flex cursor-pointer items-center gap-2 text-xs font-semibold text-[#1C1E21] dark:text-white">
                          <input
                            type="checkbox"
                            checked={guide.enabled}
                            onChange={(e) =>
                              setExchangesDraft((prev) =>
                                prev ? prev.map((g, i) => (i === idx ? { ...g, enabled: e.target.checked } : g)) : prev
                              )
                            }
                            className="h-3.5 w-3.5 accent-[#0084FF]"
                          />
                          <span>{guide.name || 'Exchange'}</span>
                        </label>
                        <div className="flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => void saveExchangeGuide(guide)}
                            className="min-h-[30px] rounded-lg bg-[#0084FF] px-3 text-[11px] font-semibold text-white hover:bg-[#0073E0]"
                          >
                            Save
                          </button>
                          <button
                            type="button"
                            onClick={() => void deleteExchangeGuide(guide.id)}
                            title="Delete exchange link"
                            className="flex h-[30px] w-[30px] items-center justify-center rounded-lg border border-[#E4E6EB] text-[#65676B] hover:border-[#DC2626]/40 hover:text-[#DC2626] dark:border-[#2A2E35]"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      </div>
                      <div className="mt-2.5 grid grid-cols-1 gap-2 md:grid-cols-3">
                        <input
                          type="text"
                          value={guide.name}
                          onChange={(e) =>
                            setExchangesDraft((prev) =>
                              prev ? prev.map((g, i) => (i === idx ? { ...g, name: e.target.value } : g)) : prev
                            )
                          }
                          placeholder="Exchange name"
                          className="min-h-[34px] rounded-lg border border-[#E4E6EB] bg-white px-3 text-xs dark:border-[#2A2E35] dark:bg-[#14171D] dark:text-white"
                        />
                        <input
                          type="url"
                          value={guide.url}
                          onChange={(e) =>
                            setExchangesDraft((prev) =>
                              prev ? prev.map((g, i) => (i === idx ? { ...g, url: e.target.value } : g)) : prev
                            )
                          }
                          placeholder="https://example.com"
                          className="min-h-[34px] rounded-lg border border-[#E4E6EB] bg-white px-3 font-mono text-xs md:col-span-2 dark:border-[#2A2E35] dark:bg-[#14171D] dark:text-white"
                        />
                      </div>
                      <div className="mt-2 grid grid-cols-1 gap-2 md:grid-cols-2">
                        <input
                          type="text"
                          value={guide.note ?? ''}
                          onChange={(e) =>
                            setExchangesDraft((prev) =>
                              prev ? prev.map((g, i) => (i === idx ? { ...g, note: e.target.value } : g)) : prev
                            )
                          }
                          placeholder="Short helper tooltip (optional)"
                          className="min-h-[34px] rounded-lg border border-[#E4E6EB] bg-white px-3 text-xs dark:border-[#2A2E35] dark:bg-[#14171D] dark:text-white"
                        />
                        <input
                          type="text"
                          value={(guide.allowedCountries ?? []).join(', ')}
                          onChange={(e) => {
                            const codes = e.target.value
                              .split(/[,\s]+/)
                              .map((s) => s.trim().toUpperCase())
                              .filter(Boolean);
                            setExchangesDraft((prev) =>
                              prev ? prev.map((g, i) => (i === idx ? { ...g, allowedCountries: codes } : g)) : prev
                            );
                          }}
                          placeholder="Countries ISO (e.g. MC, FR, GB, NG)"
                          className="min-h-[34px] rounded-lg border border-[#E4E6EB] bg-white px-3 font-mono text-xs dark:border-[#2A2E35] dark:bg-[#14171D] dark:text-white"
                        />
                      </div>
                      <div className="mt-2 flex flex-wrap items-center gap-2 text-[11px]">
                        <span className="font-semibold text-[#65676B] dark:text-[#A0A6AE]">Regions:</span>
                        {REGION_OPTIONS.filter(
                          (reg) => reg.id === 'europe' || reg.id === 'africa' || reg.id === 'other' || reg.id === 'us'
                        ).map((reg) => {
                          const currentRegions = guide.allowedRegions ?? ['europe', 'africa', 'other'];
                          const checked = currentRegions.includes(reg.id);
                          return (
                            <label key={reg.id} className="inline-flex cursor-pointer items-center gap-1">
                              <input
                                type="checkbox"
                                checked={checked}
                                onChange={(e) => {
                                  const nextRegions = e.target.checked
                                    ? Array.from(new Set([...currentRegions, reg.id]))
                                    : currentRegions.filter((r) => r !== reg.id);
                                  setExchangesDraft((prev) =>
                                    prev
                                      ? prev.map((g, i) =>
                                          i === idx ? { ...g, allowedRegions: nextRegions } : g
                                        )
                                      : prev
                                  );
                                }}
                                className="h-3 w-3 accent-[#0084FF]"
                              />
                              <span className="text-[#1C1E21] dark:text-[#E5E7EB]">{reg.label}</span>
                            </label>
                          );
                        })}
                      </div>
                    </div>
                  ))}
                </div>

                <form
                  onSubmit={(e) => void addExchangeGuide(e)}
                  className="mt-4 rounded-xl border border-dashed border-[#E4E6EB] p-4 dark:border-[#2A2E35]"
                >
                  <p className="text-xs font-semibold text-[#1C1E21] dark:text-white">Add crypto exchange link</p>
                  <div className="mt-2.5 grid grid-cols-1 gap-2 md:grid-cols-3">
                    <input
                      type="text"
                      value={newExchange.name}
                      onChange={(e) => setNewExchange({ ...newExchange, name: e.target.value })}
                      placeholder="Exchange name (e.g. Kraken)"
                      className="min-h-[34px] rounded-lg border border-[#E4E6EB] bg-[#F5F6F8] px-3 text-xs dark:border-[#2A2E35] dark:bg-[#1C1F26] dark:text-white"
                    />
                    <input
                      type="url"
                      value={newExchange.url}
                      onChange={(e) => setNewExchange({ ...newExchange, url: e.target.value })}
                      placeholder="https://www.kraken.com"
                      className="min-h-[34px] rounded-lg border border-[#E4E6EB] bg-[#F5F6F8] px-3 font-mono text-xs md:col-span-2 dark:border-[#2A2E35] dark:bg-[#1C1F26] dark:text-white"
                    />
                  </div>
                  <div className="mt-2 grid grid-cols-1 gap-2 md:grid-cols-3">
                    <input
                      type="text"
                      value={newExchange.note}
                      onChange={(e) => setNewExchange({ ...newExchange, note: e.target.value })}
                      placeholder="Short tip (optional)"
                      className="min-h-[34px] rounded-lg border border-[#E4E6EB] bg-[#F5F6F8] px-3 text-xs dark:border-[#2A2E35] dark:bg-[#1C1F26] dark:text-white"
                    />
                    <input
                      type="text"
                      value={newExchange.allowedCountries}
                      onChange={(e) => setNewExchange({ ...newExchange, allowedCountries: e.target.value })}
                      placeholder="Countries ISO (e.g. MC, FR)"
                      className="min-h-[34px] rounded-lg border border-[#E4E6EB] bg-[#F5F6F8] px-3 font-mono text-xs dark:border-[#2A2E35] dark:bg-[#1C1F26] dark:text-white"
                    />
                    <button
                      type="submit"
                      className="inline-flex min-h-[34px] items-center justify-center gap-1.5 rounded-lg bg-[#0084FF] px-4 text-xs font-semibold text-white hover:bg-[#0073E0]"
                    >
                      <Plus className="h-3.5 w-3.5" />
                      <span>Add Exchange</span>
                    </button>
                  </div>
                </form>
              </div>

              {/* Editable Plan Tier Cards */}
              </div>
                  )}

                  {/* SUB-TAB 3: PLANS, PRICING & CONVERSATION RULES */}
                  {subSection === 'plans' && (
                    <div className="space-y-5">
                      <div className="rounded-xl border border-[#E4E6EB] bg-white p-5 dark:border-[#2A2E35] dark:bg-[#14171D]">
                        <h2 className="font-display text-sm font-bold text-[#1C1E21] dark:text-white">
                          Paid conversation reply access
                        </h2>
                        <p className="mt-0.5 text-xs text-[#65676B] dark:text-[#A0A6AE]">
                          Control how a conversation behaves when 1 user pays and texts a free user.
                        </p>
                        <div className="mt-4 grid grid-cols-1 gap-3 md:grid-cols-3">
                          {[
                            {
                              key: 'allowFreeReplyToPaid' as const,
                              title: 'Allow free user to reply to paid user',
                              desc: 'Once a paid member sends a message, the other user can reply and answer calls freely.',
                              value: snapshot.settings.allowFreeReplyToPaid,
                            },
                            {
                              key: 'sponsorSharesFeatures' as const,
                              title: 'Share paid conversation features',
                              desc: 'Both people share higher rate limits, photos, custom themes, and call access.',
                              value: snapshot.settings.sponsorSharesFeatures,
                            },
                            {
                              key: 'blurUnpaidContent' as const,
                              title: 'Blur photos for unpaid users',
                              desc: 'Text and likes stay clear; photos blur until someone subscribes.',
                              value: snapshot.settings.blurUnpaidContent,
                            },
                          ].map((item) => (
                            <button
                              key={item.key}
                              type="button"
                              onClick={() =>
                                updateSettingsPatch(
                                  { [item.key]: !item.value },
                                  `${item.title} ${!item.value ? 'enabled' : 'disabled'}.`
                                )
                              }
                              className={`flex items-center justify-between gap-3 rounded-xl border p-4 text-left transition-colors ${
                                item.value
                                  ? 'border-[#0084FF]/40 bg-[#0084FF]/5 dark:bg-[#0084FF]/10'
                                  : 'border-[#E4E6EB] bg-white hover:bg-[#F8F9FB] dark:border-[#2A2E35] dark:bg-[#191C23]'
                              }`}
                            >
                              <div>
                                <p className="text-xs font-semibold text-[#1C1E21] dark:text-white">{item.title}</p>
                                <p className="mt-0.5 text-[11px] text-[#65676B] dark:text-[#A0A6AE]">{item.desc}</p>
                              </div>
                              <span
                                className={`shrink-0 text-xs font-semibold ${
                                  item.value ? 'text-[#0084FF]' : 'text-[#65676B]'
                                }`}
                              >
                                {item.value ? 'On' : 'Off'}
                              </span>
                            </button>
                          ))}
                        </div>
                      </div>
              <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
                {(['free', 'pro', 'business'] as PlanId[]).map((planId) => {
                  const p = plansDraft[planId];
                  return (
                    <div
                      key={planId}
                      className="flex flex-col rounded-xl border border-[#E4E6EB] bg-white p-5 dark:border-[#2A2E35] dark:bg-[#14171D]"
                    >
                      <div className="flex items-center justify-between">
                        <h3 className="font-display text-base font-bold text-[#1C1E21] dark:text-white">
                          {p.name}
                        </h3>
                        <span className="font-mono text-xs tabular-nums text-[#65676B] dark:text-[#A0A6AE]">
                          {planId}
                        </span>
                      </div>

                      <div className="mt-4 space-y-3 text-xs">
                        {planId !== 'free' && (
                          <>
                            <label className="block">
                              <span className="mb-1 block text-[#65676B] dark:text-[#A0A6AE]">
                                Regular list price / mo ($)
                              </span>
                              <input
                                type="number"
                                min={0}
                                value={p.listPriceMonthly}
                                onChange={(e) =>
                                  setPlansDraft({
                                    ...plansDraft,
                                    [planId]: { ...p, listPriceMonthly: Number(e.target.value) },
                                  })
                                }
                                className="min-h-[36px] w-full rounded-lg border border-[#E4E6EB] bg-[#F5F6F8] px-3 font-mono tabular-nums dark:border-[#2A2E35] dark:bg-[#1C1F26] dark:text-white"
                              />
                            </label>
                            <div className="space-y-2 rounded-lg border border-[#E4E6EB] bg-[#F8F9FB] p-3 dark:border-[#2A2E35] dark:bg-[#191C23]">
                              <p className="text-[11px] font-semibold text-[#1C1E21] dark:text-white">
                                Discounted term totals (${MIN_SUBSCRIPTION_TOTAL} min · gift-card values)
                              </p>
                              {BILLING_DURATIONS.map((months) => {
                                const q = getPlanTermQuote(p, months);
                                return (
                                  <label key={months} className="block">
                                    <span className="mb-1 flex items-center justify-between text-[11px] text-[#65676B] dark:text-[#A0A6AE]">
                                      <span>{months} mo total ($)</span>
                                      <span className="font-mono text-[#16A34A]">
                                        ${q.monthly}/mo ({q.discountPercent}% off)
                                      </span>
                                    </span>
                                    <input
                                      type="number"
                                      min={MIN_SUBSCRIPTION_TOTAL}
                                      value={p.termPrices?.[months] ?? q.total}
                                      onChange={(e) =>
                                        setPlansDraft({
                                          ...plansDraft,
                                          [planId]: {
                                            ...p,
                                            termPrices: {
                                              ...p.termPrices,
                                              [months]: Number(e.target.value),
                                            },
                                          },
                                        })
                                      }
                                      className="min-h-[34px] w-full rounded-lg border border-[#E4E6EB] bg-white px-3 font-mono tabular-nums dark:border-[#2A2E35] dark:bg-[#111318] dark:text-white"
                                    />
                                  </label>
                                );
                              })}
                            </div>
                          </>
                        )}

                        <label className="block">
                          <span className="mb-1 block text-[#65676B] dark:text-[#A0A6AE]">
                            Daily message limit (0 = unlimited)
                          </span>
                          <input
                            type="number"
                            min={0}
                            value={p.dailyMessageLimit}
                            onChange={(e) =>
                              setPlansDraft({
                                ...plansDraft,
                                [planId]: { ...p, dailyMessageLimit: Number(e.target.value) },
                              })
                            }
                            className="min-h-[36px] w-full rounded-lg border border-[#E4E6EB] bg-[#F5F6F8] px-3 font-mono tabular-nums dark:border-[#2A2E35] dark:bg-[#1C1F26] dark:text-white"
                          />
                        </label>
                        <label className="block">
                          <span className="mb-1 block text-[#65676B] dark:text-[#A0A6AE]">Rate multiplier</span>
                          <input
                            type="number"
                            step="0.5"
                            min={0.5}
                            max={10}
                            value={p.rateLimitMultiplier}
                            onChange={(e) =>
                              setPlansDraft({
                                ...plansDraft,
                                [planId]: { ...p, rateLimitMultiplier: Number(e.target.value) },
                              })
                            }
                            className="min-h-[36px] w-full rounded-lg border border-[#E4E6EB] bg-[#F5F6F8] px-3 font-mono tabular-nums dark:border-[#2A2E35] dark:bg-[#1C1F26] dark:text-white"
                          />
                        </label>

                        <div className="space-y-2 pt-2">
                          {[
                            { key: 'allowImages' as const, label: 'Allow photo sharing' },
                            { key: 'allowVoiceCalls' as const, label: 'Allow voice calls' },
                            { key: 'allowVideoCalls' as const, label: 'Allow video calls' },
                            { key: 'allowCustomThemes' as const, label: 'Allow custom themes' },
                            { key: 'allowReactions' as const, label: 'Allow emoji reactions (enforced live)' },
                          ].map((feat) => (
                            <label key={feat.key} className="flex cursor-pointer items-center justify-between">
                              <span className="text-[#1C1E21] dark:text-[#E5E7EB]">{feat.label}</span>
                              <input
                                type="checkbox"
                                checked={p[feat.key]}
                                onChange={(e) =>
                                  setPlansDraft({
                                    ...plansDraft,
                                    [planId]: { ...p, [feat.key]: e.target.checked },
                                  })
                                }
                                className="h-4 w-4 accent-[#0084FF]"
                              />
                            </label>
                          ))}
                        </div>
                      </div>

                      <button
                        type="button"
                        onClick={() => savePlan(planId)}
                        className="mt-5 min-h-[38px] w-full rounded-lg bg-[#0084FF] px-4 text-xs font-semibold text-white hover:bg-[#0073E0]"
                      >
                        Save {p.name} Tier
                      </button>
                    </div>
                  );
                })}
              </div>

              {/* Upgrade Prompt Copy */}
              <div className="rounded-xl border border-[#E4E6EB] bg-white p-5 dark:border-[#2A2E35] dark:bg-[#14171D]">
                <h2 className="font-display text-sm font-bold text-[#1C1E21] dark:text-white">
                  Upgrade prompt messaging
                </h2>
                <div className="mt-3 grid grid-cols-1 gap-3 md:grid-cols-2">
                  <input
                    type="text"
                    value={settingsDraft.upgradeHeadline}
                    onChange={(e) =>
                      setSettingsDraft({ ...settingsDraft, upgradeHeadline: e.target.value })
                    }
                    placeholder="Headline"
                    className="min-h-[40px] rounded-lg border border-[#E4E6EB] bg-[#F5F6F8] px-3 text-xs dark:border-[#2A2E35] dark:bg-[#1C1F26] dark:text-white"
                  />
                  <input
                    type="text"
                    value={settingsDraft.upgradeSubtitle}
                    onChange={(e) =>
                      setSettingsDraft({ ...settingsDraft, upgradeSubtitle: e.target.value })
                    }
                    placeholder="Subtitle"
                    className="min-h-[40px] rounded-lg border border-[#E4E6EB] bg-[#F5F6F8] px-3 text-xs dark:border-[#2A2E35] dark:bg-[#1C1F26] dark:text-white"
                  />
                </div>
                <div className="mt-3 flex justify-end">
                  <button
                    type="button"
                    onClick={() =>
                      updateSettingsPatch(
                        {
                          upgradeHeadline: settingsDraft.upgradeHeadline,
                          upgradeSubtitle: settingsDraft.upgradeSubtitle,
                        },
                        'Upgrade prompt copy saved.'
                      )
                    }
                    className="min-h-[38px] rounded-lg border border-[#E4E6EB] bg-white px-4 text-xs font-semibold text-[#1C1E21] hover:bg-[#F0F2F5] dark:border-[#2A2E35] dark:bg-[#1C1F26] dark:text-white"
                  >
                    Save Prompt Copy
                  </button>
                </div>
              </div>
                    </div>
                  )}
                </div>
              );
            })()
          ) : tab === 'users' ? (
            <div className="space-y-6">
              <div className="rounded-xl border border-[#E4E6EB] bg-white dark:border-[#2A2E35] dark:bg-[#14171D]">
                <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#E4E6EB] px-4 py-3 dark:border-[#2A2E35]">
                  <div className="relative w-full max-w-xs">
                    <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#65676B]" />
                    <input
                      type="text"
                      value={userSearch}
                      onChange={(e) => setUserSearch(e.target.value)}
                      placeholder="Search name, SafeChat #, country..."
                      className="min-h-[36px] w-full rounded-lg border border-[#E4E6EB] bg-[#F5F6F8] pl-9 pr-3 text-xs dark:border-[#2A2E35] dark:bg-[#1C1F26] dark:text-white"
                    />
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={() => setUserRiskyOnly((v) => !v)}
                      className={`min-h-[36px] rounded-lg border px-3 text-xs font-semibold transition-colors ${
                        userRiskyOnly
                          ? 'border-rose-500/40 bg-rose-500/15 text-rose-700 dark:text-rose-300'
                          : 'border-[#E4E6EB] bg-[#F5F6F8] text-[#65676B] hover:text-[#1C1E21] dark:border-[#2A2E35] dark:bg-[#1C1F26] dark:text-[#A0A6AE] dark:hover:text-white'
                      }`}
                    >
                      Risky only
                    </button>
                    <button
                      type="button"
                      onClick={() => setUserSortByRisk((v) => !v)}
                      className={`min-h-[36px] rounded-lg border px-3 text-xs font-semibold transition-colors ${
                        userSortByRisk
                          ? 'border-amber-500/40 bg-amber-500/15 text-amber-700 dark:text-amber-300'
                          : 'border-[#E4E6EB] bg-[#F5F6F8] text-[#65676B] hover:text-[#1C1E21] dark:border-[#2A2E35] dark:bg-[#1C1F26] dark:text-[#A0A6AE] dark:hover:text-white'
                      }`}
                    >
                      Sort by risk
                    </button>
                  </div>
                  <input
                    type="text"
                    value={banReasonDraft}
                    onChange={(e) => setBanReasonDraft(e.target.value)}
                    placeholder="Ban reason (optional)"
                    className="min-h-[36px] w-full max-w-xs rounded-lg border border-[#E4E6EB] bg-[#F5F6F8] px-3 text-xs dark:border-[#2A2E35] dark:bg-[#1C1F26] dark:text-white"
                  />
                </div>
                <AdminBulkActionsBar
                  selectedCount={selectedBulkUserIds.length}
                  busy={bulkUserBusy}
                  banReasonDraft={banReasonDraft}
                  onClear={() => setSelectedBulkUserIds([])}
                  onExecute={handleBulkUserAction}
                />
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-xs">
                    <thead className="border-b border-[#E4E6EB] text-[#65676B] dark:border-[#2A2E35] dark:text-[#A0A6AE]">
                      <tr>
                        <th className="w-10 px-3 py-2.5">
                          <input
                            type="checkbox"
                            aria-label="Select all visible accounts"
                            checked={
                              filteredAccounts.length > 0 &&
                              filteredAccounts.every((a) => selectedBulkUserIds.includes(a.userId))
                            }
                            onChange={(e) => {
                              if (e.target.checked) {
                                setSelectedBulkUserIds(filteredAccounts.map((a) => a.userId));
                              } else {
                                setSelectedBulkUserIds([]);
                              }
                            }}
                            className="h-3.5 w-3.5 rounded border-[#CCD0D5] accent-[#0084FF]"
                          />
                        </th>
                        <th className="px-4 py-2.5 font-medium">Account</th>
                        <th className="px-4 py-2.5 font-medium">SafeChat #</th>
                        <th className="px-4 py-2.5 font-medium">Location</th>
                        <th className="px-4 py-2.5 font-medium">Plan</th>
                        <th className="px-4 py-2.5 text-right font-medium">Msgs Today</th>
                        <th className="px-4 py-2.5 text-right font-medium">Chats</th>
                        <th className="px-4 py-2.5 font-medium">Last seen</th>
                        <th className="px-4 py-2.5 font-medium">State</th>
                        <th className="px-4 py-2.5 text-right font-medium">Controls</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#E4E6EB] dark:divide-[#2A2E35]">
                      {filteredAccounts.length === 0 ? (
                        <tr>
                          <td colSpan={10} className="px-4 py-8 text-center text-[#65676B] dark:text-[#A0A6AE]">
                            No registered accounts match your search.
                          </td>
                        </tr>
                      ) : (
                        filteredAccounts.map((acc) => {
                          const muted = Boolean(acc.mutedUntil && acc.mutedUntil > Date.now());
                          const isSelected = selectedBulkUserIds.includes(acc.userId);
                          return (
                            <tr
                              key={acc.userId}
                              onClick={(e) => {
                                const target = e.target as HTMLElement;
                                if (target.closest('button, select, input, a')) return;
                                openAccountEditor(acc);
                              }}
                              className={`cursor-pointer transition-colors ${
                                isSelected
                                  ? 'bg-[#0084FF]/[0.06] dark:bg-[#0084FF]/10'
                                  : 'hover:bg-[#F8F9FB] dark:hover:bg-[#191C23]'
                              }`}
                            >
                              <td className="w-10 px-3 py-2.5">
                                <input
                                  type="checkbox"
                                  aria-label={`Select ${acc.username}`}
                                  checked={isSelected}
                                  onChange={(e) => {
                                    setSelectedBulkUserIds((prev) =>
                                      e.target.checked
                                        ? Array.from(new Set([...prev, acc.userId]))
                                        : prev.filter((id) => id !== acc.userId)
                                    );
                                  }}
                                  className="h-3.5 w-3.5 rounded border-[#CCD0D5] accent-[#0084FF]"
                                />
                              </td>
                              <td className="px-4 py-2.5">
                                <button
                                  type="button"
                                  onClick={() => openAccountEditor(acc)}
                                  className="flex items-center gap-2 text-left"
                                  title={`Open ${acc.username}'s profile & settings`}
                                >
                                  <Avatar
                                    name={acc.username}
                                    color={acc.avatarColor}
                                    imageUrl={acc.avatarUrl}
                                    size="sm"
                                    online={acc.online}
                                    showPresence
                                  />
                                  <div className="min-w-0">
                                    <p className="truncate font-semibold text-[#1C1E21] hover:text-[#0084FF] dark:text-white dark:hover:text-[#60A5FA]">
                                      {acc.username}
                                    </p>
                                    <p className="truncate text-[11px] text-[#65676B] dark:text-[#8E95A0]">
                                      {acc.fullName}
                                      {acc.cameraObsEnabled === false ? ' · OBS off' : ''}
                                      {acc.idleTimeoutMinutes !== undefined &&
                                      acc.idleTimeoutMinutes !== DEFAULT_IDLE_TIMEOUT_MINUTES
                                        ? ` · Idle ${formatIdleTimeoutShort(acc.idleTimeoutMinutes)}`
                                        : ''}
                                    </p>
                                    {((acc.riskScore ?? 0) > 0 || (acc.creditBalanceUsd ?? 0) > 0) && (
                                      <div className="mt-1 flex flex-wrap items-center gap-1">
                                        {(acc.riskScore ?? 0) > 0 && (
                                          <span
                                            title={(acc.riskReasons ?? []).join(' · ')}
                                            className={`rounded px-1.5 py-0.5 text-[9.5px] font-bold uppercase ${
                                              acc.riskLevel === 'high'
                                                ? 'bg-rose-500/15 text-rose-700 dark:text-rose-300'
                                                : 'bg-amber-500/15 text-amber-700 dark:text-amber-300'
                                            }`}
                                          >
                                            Risk {acc.riskScore}
                                          </span>
                                        )}
                                        {(acc.creditBalanceUsd ?? 0) > 0 && (
                                          <span className="rounded bg-emerald-500/15 px-1.5 py-0.5 font-mono text-[9.5px] font-semibold text-emerald-700 dark:text-emerald-300">
                                            Credit ${acc.creditBalanceUsd!.toFixed(2)}
                                          </span>
                                        )}
                                      </div>
                                    )}
                                  </div>
                                </button>
                              </td>
                              <td className="px-4 py-2.5 font-mono text-[11px] text-[#65676B] dark:text-[#A0A6AE]">
                                {formatSafeNumber(acc.safeNumber)}
                              </td>
                              <td className="px-4 py-2.5 text-[#65676B] dark:text-[#A0A6AE]">
                                <p className="truncate">{[acc.town, acc.country].filter(Boolean).join(', ') || 'None'}</p>
                                {(acc.lastLocation || acc.lastIp) && (
                                  <p className="truncate font-mono text-[10px] text-[#0084FF]">
                                    {[acc.lastLocation, acc.lastIp].filter(Boolean).join(' · ')}
                                  </p>
                                )}
                              </td>
                              <td className="px-4 py-2.5">
                                <select
                                  aria-label={`Plan for ${acc.username}`}
                                  value={acc.planId}
                                  onChange={(e) =>
                                    handleUserAction(acc.userId, acc.username, 'plan', {
                                      planId: e.target.value as PlanId,
                                    })
                                  }
                                  className="rounded border border-[#E4E6EB] bg-[#F5F6F8] px-2 py-1 text-xs dark:border-[#2A2E35] dark:bg-[#1C1F26] dark:text-white"
                                >
                                  <option value="free">Free</option>
                                  <option value="pro">Standard</option>
                                  <option value="business">Plus</option>
                                </select>
                              </td>
                              <td className="px-4 py-2.5 text-right font-mono tabular-nums text-[#1C1E21] dark:text-white">
                                {acc.messagesSentToday}
                              </td>
                              <td className="px-4 py-2.5 text-right font-mono tabular-nums text-[#65676B] dark:text-[#A0A6AE]">
                                {acc.conversationCount}
                              </td>
                              <td
                                className="px-4 py-2.5 whitespace-nowrap text-xs tabular-nums"
                                title={acc.lastSeenAt ? new Date(acc.lastSeenAt).toLocaleString() : 'Never seen'}
                              >
                                <span
                                  className={
                                    acc.online
                                      ? 'font-semibold text-[#16A34A]'
                                      : 'text-[#65676B] dark:text-[#A0A6AE]'
                                  }
                                >
                                  {formatLastSeen(acc.lastSeenAt, acc.online)}
                                </span>
                                {!acc.online && acc.lastSeenAt ? (
                                  <p className="font-mono text-[10px] text-[#8E95A0]">
                                    {formatTime(acc.lastSeenAt)}
                                  </p>
                                ) : null}
                              </td>
                              <td className="px-4 py-2.5">
                                <span
                                  className={`font-medium ${
                                    acc.banned
                                      ? 'text-[#DC2626]'
                                      : acc.restricted
                                      ? 'text-[#DC2626]'
                                      : muted
                                      ? 'text-[#D97706]'
                                      : acc.online
                                      ? 'text-[#16A34A]'
                                      : 'text-[#65676B]'
                                  }`}
                                >
                                  {acc.banned
                                    ? 'Banned'
                                    : acc.restricted
                                    ? 'Restricted'
                                    : muted
                                    ? 'Muted'
                                    : acc.online
                                    ? 'Online'
                                    : 'Offline'}
                                </span>
                              </td>
                              <td className="px-4 py-2.5 text-right">
                                <div className="inline-flex items-center gap-0.5">
                                  <button
                                    type="button"
                                    onClick={() => openAccountEditor(acc)}
                                    className="rounded p-1.5 text-[#0084FF] hover:bg-[#0084FF]/10"
                                    title="Edit profile"
                                  >
                                    <Pencil className="h-3.5 w-3.5" />
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => {
                                      setResetPasswordTarget(acc);
                                      setResetPasswordValue('');
                                    }}
                                    className="rounded p-1.5 text-[#65676B] hover:bg-[#F0F2F5] dark:hover:bg-[#23272F]"
                                    title="Reset password"
                                  >
                                    <KeyRound className="h-3.5 w-3.5" />
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() =>
                                      handleUserAction(
                                        acc.userId,
                                        acc.username,
                                        acc.restricted ? 'unrestrict' : 'restrict'
                                      )
                                    }
                                    className={`rounded p-1.5 ${
                                      acc.restricted
                                        ? 'text-[#16A34A] hover:bg-[#16A34A]/10'
                                        : 'text-[#D97706] hover:bg-[#D97706]/10'
                                    }`}
                                    title={acc.restricted ? 'Allow messaging' : 'Restrict messaging'}
                                  >
                                    {acc.restricted ? (
                                      <ShieldCheck className="h-3.5 w-3.5" />
                                    ) : (
                                      <ShieldBan className="h-3.5 w-3.5" />
                                    )}
                                  </button>
                                  {muted ? (
                                    <button
                                      type="button"
                                      onClick={() => handleUserAction(acc.userId, acc.username, 'unmute')}
                                      className="rounded p-1.5 text-[#16A34A] hover:bg-[#16A34A]/10"
                                      title="Unmute"
                                    >
                                      <Volume2 className="h-3.5 w-3.5" />
                                    </button>
                                  ) : (
                                    <button
                                      type="button"
                                      onClick={() =>
                                        handleUserAction(acc.userId, acc.username, 'mute', { minutes: 10 })
                                      }
                                      className="rounded p-1.5 text-[#D97706] hover:bg-[#D97706]/10"
                                      title="Mute 10 min"
                                    >
                                      <VolumeX className="h-3.5 w-3.5" />
                                    </button>
                                  )}
                                  <button
                                    type="button"
                                    onClick={() => handleForceLogoutAccount(acc)}
                                    className="rounded p-1.5 text-[#65676B] hover:bg-[#F0F2F5] dark:hover:bg-[#23272F]"
                                    title="Force sign-out"
                                  >
                                    <LogOut className="h-3.5 w-3.5" />
                                  </button>
                                  {acc.banned ? (
                                    <button
                                      type="button"
                                      onClick={() => handleUnban(acc.userId)}
                                      className="rounded px-1.5 py-1 text-[10.5px] font-semibold text-[#16A34A] hover:bg-[#16A34A]/10"
                                    >
                                      Unban
                                    </button>
                                  ) : (
                                    <button
                                      type="button"
                                      onClick={() => handleUserAction(acc.userId, acc.username, 'ban')}
                                      className="rounded p-1.5 text-[#DC2626] hover:bg-[#DC2626]/10"
                                      title="Ban user"
                                    >
                                      <Ban className="h-3.5 w-3.5" />
                                    </button>
                                  )}
                                  <button
                                    type="button"
                                    onClick={() => handleDeleteAccount(acc)}
                                    className="rounded p-1.5 text-[#DC2626] hover:bg-[#DC2626]/10"
                                    title="Delete account permanently"
                                  >
                                    <Trash2 className="h-3.5 w-3.5" />
                                  </button>
                                </div>
                              </td>
                            </tr>
                          );
                        })
                      )}
                    </tbody>
                  </table>
                </div>
              </div>

              {/* Banned List */}
              <div className="rounded-xl border border-[#E4E6EB] bg-white dark:border-[#2A2E35] dark:bg-[#14171D]">
                <div className="border-b border-[#E4E6EB] px-4 py-3 dark:border-[#2A2E35]">
                  <h2 className="font-display text-sm font-bold text-[#1C1E21] dark:text-white">
                    Banned users ({snapshot.bans.length})
                  </h2>
                </div>
                {snapshot.bans.length === 0 ? (
                  <p className="px-4 py-6 text-center text-xs text-[#65676B] dark:text-[#A0A6AE]">
                    No banned users.
                  </p>
                ) : (
                  <ul className="divide-y divide-[#E4E6EB] dark:divide-[#2A2E35]">
                    {snapshot.bans.map((b) => (
                      <li key={b.id} className="flex items-center justify-between gap-3 px-4 py-3 text-xs">
                        <div>
                          <span className="font-semibold text-[#1C1E21] dark:text-white">{b.userName}</span>
                          <span className="ml-2 text-[#65676B] dark:text-[#A0A6AE]">· {b.reason}</span>
                        </div>
                        <button
                          type="button"
                          onClick={() => handleUnban(b.userId)}
                          className="font-semibold text-[#0084FF] hover:underline"
                        >
                          Unban
                        </button>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            </div>
          ) : tab === 'broadcast' && settingsDraft ? (
            <div className="max-w-3xl space-y-6">
              <form
                onSubmit={handlePushBroadcast}
                className="rounded-xl border border-[#E4E6EB] bg-white p-5 dark:border-[#2A2E35] dark:bg-[#14171D]"
              >
                <div className="flex items-center justify-between gap-2">
                  <div>
                    <h2 className="font-display text-sm font-bold text-[#1C1E21] dark:text-white">
                      Push live broadcast banner
                    </h2>
                    <p className="mt-0.5 text-xs text-[#65676B] dark:text-[#A0A6AE]">
                      Appears instantly at the top of every conversation (or one specific conversation ID).
                    </p>
                  </div>
                  {snapshot.broadcast && (
                    <button
                      type="button"
                      onClick={handleClearBroadcast}
                      className="text-xs font-semibold text-[#DC2626] hover:underline"
                    >
                      Clear active banner
                    </button>
                  )}
                </div>

                <textarea
                  rows={2}
                  value={bcastMsg}
                  onChange={(e) => setBcastMsg(e.target.value)}
                  maxLength={240}
                  placeholder="e.g., Welcome to SafeChat. Standard unlocks photos and voice calls."
                  className="mt-4 w-full rounded-lg border border-[#E4E6EB] bg-[#F5F6F8] p-3 text-xs text-[#1C1E21] outline-none focus:border-[#0084FF] dark:border-[#2A2E35] dark:bg-[#1C1F26] dark:text-white"
                />

                <div className="mt-3 flex flex-wrap items-center gap-3">
                  <input
                    type="text"
                    value={bcastTarget}
                    onChange={(e) => setBcastTarget(e.target.value.trim())}
                    placeholder="All conversations (or conversation ID)"
                    className="min-h-[38px] flex-1 rounded-lg border border-[#E4E6EB] bg-[#F5F6F8] px-3 font-mono text-xs dark:border-[#2A2E35] dark:bg-[#1C1F26] dark:text-white"
                  />
                  <select
                    aria-label="Broadcast tone"
                    value={bcastTone}
                    onChange={(e) => setBcastTone(e.target.value as 'info' | 'warning' | 'promo')}
                    className="min-h-[38px] rounded-lg border border-[#E4E6EB] bg-[#F5F6F8] px-3 text-xs dark:border-[#2A2E35] dark:bg-[#1C1F26] dark:text-white"
                  >
                    <option value="info">Info banner</option>
                    <option value="warning">Warning banner</option>
                    <option value="promo">Upgrade / Promo</option>
                  </select>
                  <button
                    type="submit"
                    className="min-h-[38px] rounded-lg bg-[#0084FF] px-4 text-xs font-semibold text-white hover:bg-[#0073E0]"
                  >
                    Push Live
                  </button>
                </div>
              </form>

              <div className="rounded-xl border border-[#E4E6EB] bg-white p-5 dark:border-[#2A2E35] dark:bg-[#14171D]">
                <h2 className="font-display text-sm font-bold text-[#1C1E21] dark:text-white">
                  Global SafeChat defaults
                </h2>
                <div className="mt-4 space-y-4 text-xs">
                  <label className="block">
                    <span className="mb-1 block text-[#65676B] dark:text-[#A0A6AE]">
                      Welcome message (saved only, not currently displayed in the client UI)
                    </span>
                    <input
                      type="text"
                      value={settingsDraft.welcomeNotice}
                      onChange={(e) =>
                        setSettingsDraft({ ...settingsDraft, welcomeNotice: e.target.value })
                      }
                      className="min-h-[40px] w-full rounded-lg border border-[#E4E6EB] bg-[#F5F6F8] px-3 dark:border-[#2A2E35] dark:bg-[#1C1F26] dark:text-white"
                    />
                  </label>
                  <label className="block">
                    <span className="mb-1 block text-[#65676B] dark:text-[#A0A6AE]">Default conversation theme</span>
                    <select
                      value={settingsDraft.defaultTheme}
                      onChange={(e) =>
                        setSettingsDraft({ ...settingsDraft, defaultTheme: e.target.value as ThemeId })
                      }
                      className="min-h-[40px] w-full rounded-lg border border-[#E4E6EB] bg-[#F5F6F8] px-3 dark:border-[#2A2E35] dark:bg-[#1C1F26] dark:text-white"
                    >
                      {THEME_PRESETS.map((t) => (
                        <option key={t.id} value={t.id}>
                          {t.name}
                        </option>
                      ))}
                    </select>
                  </label>
                  <div className="flex justify-end">
                    <button
                      type="button"
                      onClick={() =>
                        updateSettingsPatch(
                          {
                            welcomeNotice: settingsDraft.welcomeNotice,
                            defaultTheme: settingsDraft.defaultTheme,
                          },
                          'Global defaults saved.'
                        )
                      }
                      className="min-h-[38px] rounded-lg bg-[#0084FF] px-4 font-semibold text-white hover:bg-[#0073E0]"
                    >
                      Save Defaults
                    </button>
                  </div>
                </div>
              </div>
            </div>
          ) : tab === 'display' && settingsDraft ? (
            <DisplaySettingsTab
              display={settingsDraft.display}
              onApply={(next, label) => void applyDisplaySettings(next, label)}
            />
          ) : tab === 'support' ? (
            <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
              <div className="rounded-xl border border-[#E4E6EB] bg-white lg:col-span-4 dark:border-[#2A2E35] dark:bg-[#14171D]">
                <div className="flex items-center justify-between border-b border-[#E4E6EB] px-4 py-3 dark:border-[#2A2E35]">
                  <div>
                    <h2 className="font-display text-sm font-bold text-[#1C1E21] dark:text-white">
                      Support inbox
                    </h2>
                    <p className="text-[11px] text-[#65676B] dark:text-[#A0A6AE]">
                      {supportThreads.length} conversation{supportThreads.length === 1 ? '' : 's'}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => void loadSupportThreads()}
                    className="rounded-lg border border-[#E4E6EB] p-1.5 text-[#65676B] hover:bg-[#F0F2F5] dark:border-[#2A2E35] dark:text-[#A0A6AE]"
                    title="Refresh inbox"
                  >
                    <RefreshCw className="h-3.5 w-3.5" />
                  </button>
                </div>
                <div className="max-h-[65vh] divide-y divide-[#E4E6EB] overflow-y-auto dark:divide-[#2A2E35]">
                  {supportThreads.length === 0 ? (
                    <p className="px-4 py-8 text-center text-xs text-[#65676B] dark:text-[#A0A6AE]">
                      No user support messages yet.
                    </p>
                  ) : (
                    supportThreads.map((t) => {
                      const active = activeSupportUserId === t.userId;
                      return (
                        <button
                          key={t.userId}
                          type="button"
                          onClick={() => void openSupportThread(t.userId)}
                          className={`flex w-full items-start gap-2.5 px-4 py-3 text-left transition-colors ${
                            active
                              ? 'bg-[#0084FF]/10'
                              : 'hover:bg-[#F8F9FB] dark:hover:bg-[#191C23]'
                          }`}
                        >
                          <Avatar name={t.username} color={t.avatarColor} imageUrl={t.avatarUrl} size="sm" />
                          <div className="min-w-0 flex-1">
                            <div className="flex items-center justify-between gap-2">
                              <span className="truncate text-xs font-semibold text-[#1C1E21] dark:text-white">
                                {t.username}
                              </span>
                              {t.unreadForAdmin > 0 ? (
                                <span className="rounded-full bg-[#0084FF] px-1.5 py-0.5 text-[10px] font-bold text-white">
                                  {t.unreadForAdmin}
                                </span>
                              ) : (
                                <span
                                  className={`text-[10px] font-medium ${
                                    t.status === 'resolved' ? 'text-[#16A34A]' : 'text-[#D97706]'
                                  }`}
                                >
                                  {t.status}
                                </span>
                              )}
                            </div>
                            <p className="truncate text-[10.5px] text-[#65676B] dark:text-[#8E95A0]">
                              {formatSafeNumber(t.safeNumber)}
                              {t.country ? ` · ${t.country}` : ''}
                            </p>
                            <p className="mt-0.5 truncate text-[11px] text-[#65676B] dark:text-[#A0A6AE]">
                              {t.lastMessagePreview}
                            </p>
                          </div>
                        </button>
                      );
                    })
                  )}
                </div>
              </div>

              <div className="flex min-h-[480px] flex-col rounded-xl border border-[#E4E6EB] bg-white lg:col-span-8 dark:border-[#2A2E35] dark:bg-[#14171D]">
                {!activeSupportThread ? (
                  <div className="flex flex-1 flex-col items-center justify-center p-8 text-center text-xs text-[#65676B] dark:text-[#A0A6AE]">
                    <Headphones className="mb-2 h-8 w-8 text-[#0084FF]/60" />
                    <p>Select a user conversation on the left to reply live.</p>
                  </div>
                ) : (
                  <>
                    <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#E4E6EB] px-4 py-3 dark:border-[#2A2E35]">
                      <div className="flex items-center gap-2.5">
                        <Avatar
                          name={activeSupportThread.username}
                          color={activeSupportThread.avatarColor}
                          imageUrl={activeSupportThread.avatarUrl}
                          size="sm"
                        />
                        <div>
                          <p className="text-xs font-bold text-[#1C1E21] dark:text-white">
                            {activeSupportThread.username}
                          </p>
                          <p className="font-mono text-[10.5px] text-[#65676B] dark:text-[#8E95A0]">
                            {formatSafeNumber(activeSupportThread.safeNumber)}
                            {activeSupportThread.country ? ` · ${activeSupportThread.country}` : ''}
                          </p>
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() =>
                          void setSupportThreadStatus(
                            activeSupportThread.userId,
                            activeSupportThread.status === 'resolved' ? 'open' : 'resolved'
                          )
                        }
                        className={`rounded-lg px-3 py-1.5 text-xs font-semibold ${
                          activeSupportThread.status === 'resolved'
                            ? 'border border-[#D97706]/40 bg-[#D97706]/10 text-[#D97706]'
                            : 'bg-[#16A34A]/15 text-[#15803D] dark:text-[#4ADE80]'
                        }`}
                      >
                        {activeSupportThread.status === 'resolved' ? 'Reopen chat' : 'Mark resolved'}
                      </button>
                    </div>
                    <div className="flex-1 space-y-2.5 overflow-y-auto p-4">
                      {activeSupportThread.messages.map((msg) => {
                        const isUser = msg.sender === 'user';
                        return (
                          <div key={msg.id} className={`flex flex-col ${isUser ? 'items-start' : 'items-end'}`}>
                            <span className="mb-0.5 px-1 text-[10px] font-semibold text-[#65676B] dark:text-[#8E95A0]">
                              {msg.sender === 'admin'
                                ? 'Support Team'
                                : msg.sender === 'assistant'
                                ? 'Quick Help'
                                : activeSupportThread.username}
                            </span>
                            <div
                              className={`max-w-[80%] overflow-hidden rounded-2xl text-xs leading-relaxed ${
                                isUser
                                  ? 'rounded-bl-md bg-[#F0F2F5] text-[#1C1E21] dark:bg-[#1F242E] dark:text-[#F0F2F5]'
                                  : msg.sender === 'admin'
                                  ? 'rounded-br-md bg-[#0084FF] text-white'
                                  : 'rounded-br-md border border-[#0084FF]/25 bg-[#0084FF]/10 text-[#1C1E21] dark:text-[#E5E7EB]'
                              }`}
                            >
                              {msg.imageData && (
                                <button
                                  type="button"
                                  onClick={() =>
                                    setProofPreview({
                                      src: msg.imageData || '',
                                      label: `${activeSupportThread.username} screenshot`,
                                    })
                                  }
                                  className="block w-full bg-black/10"
                                >
                                  <img
                                    src={msg.imageData}
                                    alt="User screenshot"
                                    className="max-h-56 w-full object-cover"
                                  />
                                </button>
                              )}
                              {!(msg.imageData && msg.text === 'Screenshot attached') && (
                                <div className="px-3.5 py-2">{msg.text}</div>
                              )}
                            </div>
                            <span className="mt-0.5 px-1 text-[10px] text-[#8E95A0]">
                              {formatTime(msg.createdAt)}
                            </span>
                          </div>
                        );
                      })}
                    </div>
                    <form
                      onSubmit={sendSupportReply}
                      className="flex items-center gap-2 border-t border-[#E4E6EB] p-3 dark:border-[#2A2E35]"
                    >
                      <input
                        type="text"
                        value={supportReplyDraft}
                        onChange={(e) => setSupportReplyDraft(e.target.value)}
                        placeholder="Write a reply as Support Team..."
                        className="min-h-[38px] flex-1 rounded-lg border border-[#E4E6EB] bg-[#F5F6F8] px-3 text-xs dark:border-[#2A2E35] dark:bg-[#1C1F26] dark:text-white"
                      />
                      <button
                        type="submit"
                        disabled={supportBusy || !supportReplyDraft.trim()}
                        className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg bg-[#0084FF] px-4 text-xs font-semibold text-white hover:bg-[#0073E0] disabled:opacity-40"
                      >
                        <Send className="h-3.5 w-3.5" />
                        <span>Send</span>
                      </button>
                    </form>
                  </>
                )}
              </div>
            </div>
          ) : tab === 'security' ? (
            <AdminSecurityCenter
              health={systemHealth}
              healthLoading={healthLoading}
              onRefreshHealth={() => void refreshSystemHealth()}
              settings={snapshot.settings}
              onUpdateSettings={(patch, label) => void updateSettingsPatch(patch, label)}
              accounts={snapshot.accounts ?? []}
              onOpenAccount={(acc) => openAccountEditor(acc)}
              onViewRiskyAccounts={() => {
                setUserRiskyOnly(true);
                setUserSortByRisk(true);
                setTab('users');
              }}
              forensicSummary={forensicSummary}
              onOpenAuditForensics={(drill) => {
                setForensicDrillOpen(drill);
                setTab('audit');
              }}
              cookieSummary={cookieReport?.summary ?? null}
              cookieLoading={cookieLoading}
              onRefreshCookies={() => void refreshCookieAudit()}
              onExportCookiesCsv={() => void exportCookiesCsv()}
              onClearCookies={() => void clearCookieAudit()}
            />
          ) : tab === 'audit' ? (
              <div className="space-y-5">
                {/* Forensic Telemetry Export */}
                <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[#E4E6EB] bg-white p-5 dark:border-[#2A2E35] dark:bg-[#14171D]">
                  <div className="flex items-start gap-2.5">
                    <Fingerprint className="mt-0.5 h-5 w-5 shrink-0 text-[#0084FF]" />
                    <div>
                      <h2 className="font-display text-sm font-bold text-[#1C1E21] dark:text-white">
                        User Forensic Telemetry Export
                      </h2>
                      <p className="mt-0.5 text-xs text-[#65676B] dark:text-[#A0A6AE]">
                        Download complete IP, location, device, hardware, and browser fingerprint logs for all accounts (CSV formula-injection protected).
                      </p>
                      {forensicSummary && (
                        <div className="mt-2 flex flex-wrap items-center gap-1.5 text-[11px] font-semibold">
                          <span className="rounded-md bg-[#F0F2F5] px-2 py-0.5 text-[#1C1E21] dark:bg-[#1C1F26] dark:text-[#E4E6EB]">
                            {forensicSummary.totalEvents} events · {forensicSummary.trackedUsers} users
                          </span>
                          {forensicSummary.sharedIpCount > 0 && (
                            <button
                              type="button"
                              onClick={() => setForensicDrillOpen((prev) => (prev === 'ips' ? null : 'ips'))}
                              className={`rounded-md px-2 py-0.5 transition-colors ${
                                forensicDrillOpen === 'ips'
                                  ? 'bg-amber-600 text-white'
                                  : 'bg-amber-500/15 text-amber-700 hover:bg-amber-500/25 dark:text-amber-300'
                              }`}
                            >
                              {forensicSummary.sharedIpCount} shared IP{forensicSummary.sharedIpCount === 1 ? '' : 's'} {forensicDrillOpen === 'ips' ? '▴' : '▾'}
                            </button>
                          )}
                          {forensicSummary.sharedFingerprintCount > 0 && (
                            <button
                              type="button"
                              onClick={() => setForensicDrillOpen((prev) => (prev === 'fingerprints' ? null : 'fingerprints'))}
                              className={`rounded-md px-2 py-0.5 transition-colors ${
                                forensicDrillOpen === 'fingerprints'
                                  ? 'bg-rose-600 text-white'
                                  : 'bg-rose-500/15 text-rose-700 hover:bg-rose-500/25 dark:text-rose-300'
                              }`}
                            >
                              {forensicSummary.sharedFingerprintCount} shared device{forensicSummary.sharedFingerprintCount === 1 ? '' : 's'} {forensicDrillOpen === 'fingerprints' ? '▴' : '▾'}
                            </button>
                          )}
                        </div>
                      )}
                    </div>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={() => void exportAllForensics('csv')}
                      className="inline-flex min-h-[34px] items-center gap-1.5 rounded-lg bg-[#0084FF] px-3.5 text-xs font-semibold text-white hover:bg-[#0073E0]"
                    >
                      <Download className="h-3.5 w-3.5" />
                      Export CSV
                    </button>
                    <button
                      type="button"
                      onClick={() => void exportAllForensics('json')}
                      className="inline-flex min-h-[34px] items-center gap-1.5 rounded-lg border border-[#E4E6EB] bg-[#F5F6F8] px-3.5 text-xs font-semibold text-[#1C1E21] hover:bg-[#E4E6EB] dark:border-[#2A2E35] dark:bg-[#1C1F26] dark:text-white dark:hover:bg-[#23272F]"
                    >
                      <Download className="h-3.5 w-3.5" />
                      Export JSON
                    </button>
                  </div>
                  {forensicDrillOpen && forensicSummary && (
                    <div className="w-full border-t border-[#E4E6EB] pt-3 dark:border-[#2A2E35]">
                      <div className="mb-2 flex items-center justify-between gap-2">
                        <p className="text-xs font-semibold text-[#1C1E21] dark:text-white">
                          {forensicDrillOpen === 'ips'
                            ? 'Accounts sharing the same IP address'
                            : 'Accounts sharing the same device fingerprint'}
                        </p>
                        <button
                          type="button"
                          onClick={() => setForensicDrillOpen(null)}
                          className="text-[11px] font-semibold text-[#65676B] hover:text-[#1C1E21] dark:text-[#A0A6AE] dark:hover:text-white"
                        >
                          Close
                        </button>
                      </div>
                      <div className="max-h-56 space-y-2 overflow-y-auto pr-1">
                        {forensicDrillOpen === 'ips'
                          ? forensicSummary.sharedIps.map((entry) => (
                              <div
                                key={entry.ip}
                                className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-amber-500/25 bg-amber-500/5 px-3 py-2 text-xs"
                              >
                                <span className="font-mono font-semibold text-[#1C1E21] dark:text-white">{entry.ip}</span>
                                <div className="flex flex-wrap gap-1.5">
                                  {entry.userIds.map((uid, idx) => (
                                    <button
                                      key={uid}
                                      type="button"
                                      onClick={() => openAccountByUserId(uid)}
                                      className="rounded-md border border-amber-500/30 bg-white px-2 py-0.5 text-[11px] font-semibold text-amber-800 hover:bg-amber-500/15 dark:bg-[#191C23] dark:text-amber-200"
                                    >
                                      {entry.usernames[idx] || uid}
                                    </button>
                                  ))}
                                </div>
                              </div>
                            ))
                          : forensicSummary.sharedFingerprints.map((entry) => (
                              <div
                                key={entry.fingerprint}
                                className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-rose-500/25 bg-rose-500/5 px-3 py-2 text-xs"
                              >
                                <span className="max-w-[260px] truncate font-mono font-semibold text-[#1C1E21] dark:text-white" title={entry.fingerprint}>
                                  {entry.fingerprint}
                                </span>
                                <div className="flex flex-wrap gap-1.5">
                                  {entry.userIds.map((uid, idx) => (
                                    <button
                                      key={uid}
                                      type="button"
                                      onClick={() => openAccountByUserId(uid)}
                                      className="rounded-md border border-rose-500/30 bg-white px-2 py-0.5 text-[11px] font-semibold text-rose-800 hover:bg-rose-500/15 dark:bg-[#191C23] dark:text-rose-200"
                                    >
                                      {entry.usernames[idx] || uid}
                                    </button>
                                  ))}
                                </div>
                              </div>
                            ))}
                      </div>
                    </div>
                  )}
                </div>

                {/* Cookie Audit & Analysis */}
                <div className="rounded-xl border border-[#E4E6EB] bg-white p-5 dark:border-[#2A2E35] dark:bg-[#14171D]">
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div className="flex items-start gap-2.5">
                      <Cookie className="mt-0.5 h-5 w-5 shrink-0 text-[#0084FF]" />
                      <div>
                        <h2 className="font-display text-sm font-bold text-[#1C1E21] dark:text-white">
                          Cookie Audit &amp; Analysis
                        </h2>
                        <p className="mt-0.5 text-xs text-[#65676B] dark:text-[#A0A6AE]">
                          Logs cookie names, actions, categories, security flags, origins, and timestamps. Auth/session cookie values stay redacted with one-way 8-character fingerprints.
                        </p>
                      </div>
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                      <button
                        type="button"
                        onClick={() => void refreshCookieAudit()}
                        disabled={cookieLoading}
                        className="inline-flex min-h-[34px] items-center gap-1.5 rounded-lg border border-[#E4E6EB] bg-[#F5F6F8] px-3 text-xs font-semibold text-[#1C1E21] hover:bg-[#E4E6EB] disabled:opacity-50 dark:border-[#2A2E35] dark:bg-[#1C1F26] dark:text-white"
                      >
                        <RefreshCw className={`h-3.5 w-3.5 ${cookieLoading ? 'animate-spin' : ''}`} />
                        Refresh
                      </button>
                      <button
                        type="button"
                        onClick={() => void exportCookiesCsv()}
                        className="inline-flex min-h-[34px] items-center gap-1.5 rounded-lg bg-[#0084FF] px-3 text-xs font-semibold text-white hover:bg-[#0073E0]"
                      >
                        <Download className="h-3.5 w-3.5" />
                        Export CSV
                      </button>
                      <button
                        type="button"
                        onClick={() => void clearCookieAudit()}
                        className="inline-flex min-h-[34px] items-center gap-1.5 rounded-lg border border-rose-500/30 bg-rose-500/10 px-3 text-xs font-semibold text-rose-700 hover:bg-rose-500/20 dark:text-rose-300"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                        Clear
                      </button>
                    </div>
                  </div>

                  {cookieReport && (
                    <div className="mt-4 space-y-4">
                      <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-5">
                        {[
                          { label: 'Total events', value: cookieReport.summary.totalEvents },
                          { label: 'Unique names', value: cookieReport.summary.uniqueCookieNames },
                          { label: 'Redacted auth', value: cookieReport.summary.redactedAuthEvents },
                          { label: 'Consent events', value: cookieReport.summary.consentEvents },
                          { label: 'Origin blocked', value: cookieReport.summary.rejectedOriginEvents },
                        ].map((k) => (
                          <div
                            key={k.label}
                            className="rounded-lg border border-[#E4E6EB] bg-[#F8F9FB] px-3 py-2 dark:border-[#2A2E35] dark:bg-[#191C23]"
                          >
                            <p className="text-[11px] text-[#65676B] dark:text-[#A0A6AE]">{k.label}</p>
                            <p className="font-mono text-base font-bold tabular-nums text-[#1C1E21] dark:text-white">
                              {k.value}
                            </p>
                          </div>
                        ))}
                      </div>

                      {cookieReport.summary.byName.length > 0 && (
                        <div className="overflow-x-auto rounded-lg border border-[#E4E6EB] dark:border-[#2A2E35]">
                          <table className="w-full min-w-[540px] text-left text-xs">
                            <thead className="border-b border-[#E4E6EB] bg-[#F8F9FB] text-[#65676B] dark:border-[#2A2E35] dark:bg-[#191C23] dark:text-[#A0A6AE]">
                              <tr>
                                <th className="px-3 py-2 font-medium">Cookie name</th>
                                <th className="px-3 py-2 font-medium">Category</th>
                                <th className="px-3 py-2 text-right font-medium">Events</th>
                                <th className="px-3 py-2 font-medium">Security flags</th>
                                <th className="px-3 py-2 text-right font-medium">Last seen</th>
                              </tr>
                            </thead>
                            <tbody className="divide-y divide-[#E4E6EB] dark:divide-[#2A2E35]">
                              {cookieReport.summary.byName.map((stat) => (
                                <tr key={stat.cookieName}>
                                  <td className="px-3 py-2 font-mono font-semibold text-[#1C1E21] dark:text-white">
                                    {stat.cookieName}
                                  </td>
                                  <td className="px-3 py-2 capitalize text-[#65676B] dark:text-[#A0A6AE]">
                                    {stat.category.replace('_', ' ')}
                                  </td>
                                  <td className="px-3 py-2 text-right font-mono tabular-nums text-[#1C1E21] dark:text-white">
                                    {stat.count}
                                    {stat.redactedCount > 0 ? ` (${stat.redactedCount} redacted)` : ''}
                                  </td>
                                  <td className="px-3 py-2 font-mono text-[10.5px] text-[#65676B] dark:text-[#A0A6AE]">
                                    {stat.flags.length > 0 ? stat.flags.join(' · ') : 'Request header'}
                                  </td>
                                  <td className="px-3 py-2 text-right tabular-nums text-[#65676B] dark:text-[#A0A6AE]">
                                    {formatLastSeen(stat.lastSeenAt, false)}
                                  </td>
                                </tr>
                              ))}
                            </tbody>
                          </table>
                        </div>
                      )}

                      <div className="flex flex-wrap items-center gap-2">
                        <input
                          type="text"
                          value={cookieSearch}
                          onChange={(e) => setCookieSearch(e.target.value)}
                          placeholder="Filter by cookie name, user, IP, or path..."
                          className="min-h-[34px] min-w-[220px] flex-1 rounded-lg border border-[#E4E6EB] bg-[#F5F6F8] px-3 text-xs text-[#1C1E21] outline-none focus:border-[#0084FF] dark:border-[#2A2E35] dark:bg-[#1C1F26] dark:text-white"
                        />
                        <select
                          aria-label="Filter cookie category"
                          value={cookieCategoryFilter}
                          onChange={(e) => setCookieCategoryFilter(e.target.value as 'all' | CookieAuditCategory)}
                          className="min-h-[34px] rounded-lg border border-[#E4E6EB] bg-[#F5F6F8] px-2.5 text-xs text-[#1C1E21] dark:border-[#2A2E35] dark:bg-[#1C1F26] dark:text-white"
                        >
                          <option value="all">All categories</option>
                          <option value="session">Session</option>
                          <option value="admin_auth">Admin auth</option>
                          <option value="consent">Consent</option>
                          <option value="preference">Preference</option>
                          <option value="analytics">Analytics</option>
                          <option value="other">Other</option>
                        </select>
                      </div>

                      {(() => {
                        const q = cookieSearch.trim().toLowerCase();
                        const rows = cookieReport.entries.filter((r) => {
                          if (cookieCategoryFilter !== 'all' && r.category !== cookieCategoryFilter) return false;
                          if (!q) return true;
                          return (
                            r.cookieName.toLowerCase().includes(q) ||
                            (r.username ?? '').toLowerCase().includes(q) ||
                            r.ip.toLowerCase().includes(q) ||
                            r.path.toLowerCase().includes(q) ||
                            r.action.toLowerCase().includes(q)
                          );
                        });
                        if (rows.length === 0) {
                          return (
                            <p className="py-6 text-center text-xs text-[#65676B] dark:text-[#A0A6AE]">
                              No cookie events match the current filter.
                            </p>
                          );
                        }
                        return (
                          <div className="max-h-72 overflow-auto rounded-lg border border-[#E4E6EB] dark:border-[#2A2E35]">
                            <table className="w-full min-w-[680px] text-left text-xs">
                              <thead className="sticky top-0 border-b border-[#E4E6EB] bg-[#F8F9FB] text-[#65676B] dark:border-[#2A2E35] dark:bg-[#191C23] dark:text-[#A0A6AE]">
                                <tr>
                                  <th className="px-3 py-2 font-medium">Time</th>
                                  <th className="px-3 py-2 font-medium">Action</th>
                                  <th className="px-3 py-2 font-medium">Cookie</th>
                                  <th className="px-3 py-2 font-medium">Value / Hash</th>
                                  <th className="px-3 py-2 font-medium">User / IP</th>
                                  <th className="px-3 py-2 font-medium">Path</th>
                                </tr>
                              </thead>
                              <tbody className="divide-y divide-[#E4E6EB] dark:divide-[#2A2E35]">
                                {rows.slice(0, 120).map((r) => (
                                  <tr key={r.id}>
                                    <td className="px-3 py-1.5 font-mono text-[10.5px] tabular-nums text-[#65676B] dark:text-[#A0A6AE]">
                                      {formatTime(r.timestamp)}
                                    </td>
                                    <td className="px-3 py-1.5">
                                      <span
                                        className={`font-semibold ${
                                          r.action === 'rejected_origin'
                                            ? 'text-[#DC2626]'
                                            : r.action === 'set'
                                              ? 'text-[#16A34A]'
                                              : r.action === 'cleared'
                                                ? 'text-[#D97706]'
                                                : 'text-[#65676B] dark:text-[#A0A6AE]'
                                        }`}
                                      >
                                        {r.action.replace('_', ' ')}
                                      </span>
                                    </td>
                                    <td className="px-3 py-1.5 font-mono text-[#1C1E21] dark:text-white">
                                      {r.cookieName}
                                    </td>
                                    <td className="px-3 py-1.5 font-mono text-[10.5px] text-[#65676B] dark:text-[#A0A6AE]">
                                      {r.redacted ? '[REDACTED]' : r.valuePreview || '—'}
                                      {r.valueFingerprint ? ` · #${r.valueFingerprint}` : ''}
                                      {r.valueLength > 0 ? ` (${r.valueLength}B)` : ''}
                                    </td>
                                    <td className="px-3 py-1.5 text-[#65676B] dark:text-[#A0A6AE]">
                                      {r.username ? `${r.username} · ` : ''}
                                      <span className="font-mono text-[10.5px]">{r.ip}</span>
                                    </td>
                                    <td className="max-w-[180px] truncate px-3 py-1.5 font-mono text-[10.5px] text-[#65676B] dark:text-[#A0A6AE]">
                                      {r.method} {r.path}
                                    </td>
                                  </tr>
                                ))}
                              </tbody>
                            </table>
                          </div>
                        );
                      })()}
                    </div>
                  )}
                </div>

                {/* Spam & Safety Reports Queue */}
                <div className="rounded-xl border border-[#E4E6EB] bg-white p-5 dark:border-[#2A2E35] dark:bg-[#14171D]">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <h2 className="font-display text-sm font-bold text-[#1C1E21] dark:text-white">
                        Safety reports ({(snapshot.spamReports ?? []).filter((r) => r.status === 'open').length} open)
                      </h2>
                      <p className="mt-0.5 text-xs text-[#65676B] dark:text-[#A0A6AE]">
                        Review user reports and take quick safety actions.
                      </p>
                    </div>
                    <div className="flex flex-wrap items-center gap-1.5">
                      {(['open', 'all', 'resolved'] as const).map((f) => (
                        <button
                          key={f}
                          type="button"
                          onClick={() => setReportFilter(f)}
                          className={`rounded-lg px-2.5 py-1 text-[11px] font-semibold capitalize transition-colors ${
                            reportFilter === f
                              ? 'bg-[#0084FF]/15 text-[#0084FF]'
                              : 'text-[#65676B] hover:bg-slate-100 dark:text-[#A0A6AE] dark:hover:bg-[#1E2430]'
                          }`}
                        >
                          {f}
                        </button>
                      ))}
                      {(snapshot.spamReports ?? []).some((r) => r.status !== 'open') && (
                        <button
                          type="button"
                          onClick={async () => {
                            await adminFetch('/api/admin/reports/clear-resolved', { method: 'POST' });
                            showToast('Cleared resolved reports.');
                          }}
                          className="rounded-lg border border-[#E4E6EB] bg-white px-2.5 py-1 text-[11px] font-semibold text-[#65676B] hover:bg-slate-100 dark:border-[#2A2E35] dark:bg-[#191C23] dark:text-slate-200"
                        >
                          Clear resolved
                        </button>
                      )}
                    </div>
                  </div>
                  {(() => {
                    const filteredReports = (snapshot.spamReports ?? []).filter((r) =>
                      reportFilter === 'all' ? true : reportFilter === 'open' ? r.status === 'open' : r.status !== 'open'
                    );
                    if (filteredReports.length === 0) {
                      return (
                        <p className="mt-3 text-xs text-[#65676B] dark:text-[#A0A6AE]">
                          {reportFilter === 'open' ? 'No open safety reports.' : 'No reports match this filter.'}
                        </p>
                      );
                    }
                    return (
                      <div className="mt-3 space-y-2">
                        {filteredReports.slice(0, 40).map((rpt) => (
                          <div
                            key={rpt.id}
                            className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-[#E4E6EB] bg-[#F8F9FB] px-3 py-2.5 text-xs dark:border-[#2A2E35] dark:bg-[#191C23]"
                          >
                            <div className="min-w-0 flex-1">
                              <p className="font-semibold text-[#1C1E21] dark:text-white">
                                {rpt.reportedName} ({rpt.reportedSafeNumber || 'unknown'}) ·{' '}
                                <span
                                  className={
                                    rpt.status === 'open'
                                      ? 'text-amber-600'
                                      : rpt.status === 'resolved'
                                      ? 'text-emerald-600'
                                      : 'text-[#65676B]'
                                  }
                                >
                                  {rpt.status}
                                </span>
                              </p>
                              <p className="mt-0.5 text-[11px] text-[#65676B] dark:text-[#A0A6AE]">
                                {rpt.reason} · reported by {rpt.reporterName} on {new Date(rpt.createdAt).toLocaleString()}
                              </p>
                              {rpt.note && (
                                <p className="mt-0.5 text-[11px] text-[#1C1E21] dark:text-slate-300">{rpt.note}</p>
                              )}
                            </div>
                            {rpt.status === 'open' && (
                              <div className="flex shrink-0 flex-wrap items-center gap-1.5">
                                {rpt.reportedUserId && (
                                  <>
                                    <button
                                      type="button"
                                      onClick={async () => {
                                        await adminFetch(`/api/admin/users/${encodeURIComponent(rpt.reportedUserId)}/mute`, {
                                          method: 'POST',
                                          body: JSON.stringify({ minutes: 60 }),
                                        });
                                        await adminFetch(`/api/admin/reports/${encodeURIComponent(rpt.id)}/status`, {
                                          method: 'POST',
                                          body: JSON.stringify({ status: 'resolved' }),
                                        });
                                        showToast(`Muted ${rpt.reportedName} for 1 hour.`);
                                      }}
                                      className="rounded-lg bg-amber-500/15 px-2.5 py-1 text-[11px] font-semibold text-amber-700 hover:bg-amber-500/25 dark:text-amber-300"
                                    >
                                      Mute 1h
                                    </button>
                                    <button
                                      type="button"
                                      onClick={async () => {
                                        await adminFetch(`/api/admin/users/${encodeURIComponent(rpt.reportedUserId)}/ban`, {
                                          method: 'POST',
                                          body: JSON.stringify({ reason: rpt.reason || 'Safety report' }),
                                        });
                                        await adminFetch(`/api/admin/reports/${encodeURIComponent(rpt.id)}/status`, {
                                          method: 'POST',
                                          body: JSON.stringify({ status: 'resolved' }),
                                        });
                                        showToast(`Banned ${rpt.reportedName}.`);
                                      }}
                                      className="rounded-lg bg-rose-600/15 px-2.5 py-1 text-[11px] font-semibold text-[#DC2626] hover:bg-rose-600/25 dark:text-rose-400"
                                    >
                                      Ban
                                    </button>
                                  </>
                                )}
                                <button
                                  type="button"
                                  onClick={async () => {
                                    await adminFetch(`/api/admin/reports/${encodeURIComponent(rpt.id)}/status`, {
                                      method: 'POST',
                                      body: JSON.stringify({ status: 'resolved' }),
                                    });
                                  }}
                                  className="rounded-lg bg-emerald-600 px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-emerald-500"
                                >
                                  Resolve
                                </button>
                                <button
                                  type="button"
                                  onClick={async () => {
                                    await adminFetch(`/api/admin/reports/${encodeURIComponent(rpt.id)}/status`, {
                                      method: 'POST',
                                      body: JSON.stringify({ status: 'dismissed' }),
                                    });
                                  }}
                                  className="rounded-lg border border-[#E4E6EB] bg-white px-2.5 py-1 text-[11px] font-semibold text-[#65676B] hover:bg-slate-100 dark:border-[#2A2E35] dark:bg-[#14171D] dark:text-slate-200"
                                >
                                  Dismiss
                                </button>
                              </div>
                            )}
                          </div>
                        ))}
                      </div>
                    );
                  })()}
                </div>

                {/* Admin System Security Controls */}
                <div className="rounded-xl border border-[#E4E6EB] bg-white p-5 dark:border-[#2A2E35] dark:bg-[#14171D]">
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <div>
                      <h2 className="font-display text-sm font-bold text-[#1C1E21] dark:text-white">
                        System security &amp; sessions
                      </h2>
                      <p className="mt-0.5 text-xs text-[#65676B] dark:text-[#A0A6AE]">
                        Active admin sessions: {snapshot.activeAdminSessions ?? 1} · Auth mode:{' '}
                        {snapshot.authMode ?? 'claimed'} (HttpOnly cookie · 12h sliding)
                      </p>
                      <div className="mt-2.5 grid grid-cols-1 gap-2 text-[11px] sm:grid-cols-3">
                        <div className="rounded-lg border border-[#E4E6EB] bg-[#F8F9FB] px-3 py-2 dark:border-[#2A2E35] dark:bg-[#191C23]">
                          <p className="text-[#65676B] dark:text-[#A0A6AE]">User sessions</p>
                          <p className="mt-0.5 font-semibold text-[#1C1E21] dark:text-white">
                            HttpOnly cookie · {snapshot.userSessionIdleMinutes ?? DEFAULT_IDLE_TIMEOUT_MINUTES}m default · per account override
                          </p>
                        </div>
                        <div className="rounded-lg border border-[#E4E6EB] bg-[#F8F9FB] px-3 py-2 dark:border-[#2A2E35] dark:bg-[#191C23]">
                          <p className="text-[#65676B] dark:text-[#A0A6AE]">Voice / Video TURN relay</p>
                          <p
                            className={`mt-0.5 font-semibold ${
                              snapshot.turnConfigured ? 'text-[#16A34A]' : 'text-[#D97706]'
                            }`}
                          >
                            {snapshot.turnMode === 'metered_api'
                              ? 'Metered TURN API configured'
                              : snapshot.turnMode === 'static_turn'
                              ? 'Static TURN configured'
                              : 'STUN fallback only'}
                          </p>
                        </div>
                        <div className="rounded-lg border border-[#E4E6EB] bg-[#F8F9FB] px-3 py-2 dark:border-[#2A2E35] dark:bg-[#191C23]">
                          <p className="text-[#65676B] dark:text-[#A0A6AE]">Client privacy</p>
                          <p className="mt-0.5 font-semibold text-[#1C1E21] dark:text-white">
                            Numbers inside Contact Info · Live typing
                          </p>
                        </div>
                      </div>
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                      <button
                        type="button"
                        onClick={handleRevokeOtherAdmins}
                        className="min-h-[34px] rounded-lg border border-[#E4E6EB] px-3 text-xs font-semibold text-[#1C1E21] hover:bg-[#F0F2F5] dark:border-[#2A2E35] dark:text-white dark:hover:bg-[#1C1F26]"
                      >
                        Revoke other admin sessions
                      </button>
                      <button
                        type="button"
                        onClick={handleClearAuditLog}
                        className="min-h-[34px] rounded-lg border border-[#DC2626]/30 bg-[#DC2626]/10 px-3 text-xs font-semibold text-[#DC2626] hover:bg-[#DC2626]/20"
                      >
                        Clear audit log
                      </button>
                    </div>
                  </div>
                  {snapshot.authMode === 'claimed' && (
                    <form onSubmit={handleChangeAdminPassword} className="mt-3 flex flex-wrap items-center gap-2">
                      <input
                        type="password"
                        minLength={8}
                        value={newAdminPassword}
                        onChange={(e) => setNewAdminPassword(e.target.value)}
                        placeholder="New admin password (8+ characters)"
                        className="min-h-[36px] min-w-[220px] flex-1 rounded-lg border border-[#E4E6EB] bg-[#F5F6F8] px-3 text-xs dark:border-[#2A2E35] dark:bg-[#1C1F26] dark:text-white"
                      />
                      <button
                        type="submit"
                        className="min-h-[36px] rounded-lg bg-[#0084FF] px-4 text-xs font-semibold text-white hover:bg-[#0073E0]"
                      >
                        Change admin password
                      </button>
                    </form>
                  )}
                </div>

                <div className="rounded-xl border border-[#E4E6EB] bg-white dark:border-[#2A2E35] dark:bg-[#14171D]">
                  <div className="flex flex-wrap items-center gap-3 border-b border-[#E4E6EB] p-4 dark:border-[#2A2E35]">
                    <div className="relative min-w-[200px] flex-1">
                      <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#65676B]" />
                      <input
                        type="text"
                        value={auditSearch}
                        onChange={(e) => setAuditSearch(e.target.value)}
                        placeholder="Search audit events..."
                        className="min-h-[36px] w-full rounded-lg border border-[#E4E6EB] bg-[#F5F6F8] pl-9 pr-3 text-xs dark:border-[#2A2E35] dark:bg-[#1C1F26] dark:text-white"
                      />
                    </div>
                    <select
                      aria-label="Filter by category"
                      value={auditCat}
                      onChange={(e) => setAuditCat(e.target.value)}
                      className="min-h-[36px] rounded-lg border border-[#E4E6EB] bg-[#F5F6F8] px-3 text-xs dark:border-[#2A2E35] dark:bg-[#1C1F26] dark:text-white"
                    >
                      <option value="all">All categories</option>
                      <option value="conversation">1 on 1 Chat</option>
                      <option value="group">Group</option>
                      <option value="account">Account</option>
                      <option value="message">Message</option>
                      <option value="rate_limit">Rate limit</option>
                      <option value="moderation">Moderation</option>
                      <option value="subscription">Subscription</option>
                      <option value="settings">Settings</option>
                      <option value="broadcast">Broadcast</option>
                      <option value="auth">Auth</option>
                    </select>
                  </div>
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="border-b border-[#E4E6EB] text-[#65676B] dark:border-[#2A2E35] dark:text-[#A0A6AE]">
                    <tr>
                      <th className="px-4 py-2.5 font-medium">Time</th>
                      <th className="px-4 py-2.5 font-medium">Category</th>
                      <th className="px-4 py-2.5 font-medium">Severity</th>
                      <th className="px-4 py-2.5 font-medium">Actor</th>
                      <th className="px-4 py-2.5 font-medium">Event</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#E4E6EB] dark:divide-[#2A2E35]">
                    {filteredAudit.length === 0 ? (
                      <tr>
                        <td colSpan={5} className="px-4 py-8 text-center text-[#65676B] dark:text-[#A0A6AE]">
                          No matching audit entries.
                        </td>
                      </tr>
                    ) : (
                      filteredAudit.map((entry) => (
                        <tr key={entry.id}>
                          <td className="whitespace-nowrap px-4 py-2.5 font-mono tabular-nums text-[#65676B] dark:text-[#8E95A0]">
                            {formatTime(entry.timestamp)}
                          </td>
                          <td className="px-4 py-2.5 font-medium text-[#1C1E21] dark:text-white">
                            {entry.category}
                          </td>
                          <td className="px-4 py-2.5">
                            <span
                              className={`font-semibold ${
                                entry.severity === 'critical'
                                  ? 'text-[#DC2626]'
                                  : entry.severity === 'warning'
                                  ? 'text-[#D97706]'
                                  : 'text-[#65676B] dark:text-[#A0A6AE]'
                              }`}
                            >
                              {entry.severity}
                            </span>
                          </td>
                          <td className="px-4 py-2.5 text-[#1C1E21] dark:text-[#E5E7EB]">{entry.actor}</td>
                          <td className="px-4 py-2.5 text-[#65676B] dark:text-[#A0A6AE]">{entry.summary}</td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
              </div>
            </div>
          ) : null}
        </div>
      </main>

      {proofPreview && (
        <div
          className="fixed inset-0 z-[70] flex items-center justify-center bg-black/80 p-4 backdrop-blur-xs"
          role="dialog"
          aria-modal="true"
          aria-label={proofPreview.label}
          onClick={() => setProofPreview(null)}
        >
          <div
            className="w-full max-w-3xl overflow-hidden rounded-2xl border border-white/15 bg-[#111620] p-4 shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="mb-3 flex items-center justify-between gap-2">
              <p className="truncate text-sm font-semibold text-white">{proofPreview.label}</p>
              <button
                type="button"
                onClick={() => setProofPreview(null)}
                className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg text-slate-300 hover:bg-white/10 hover:text-white"
                aria-label="Close proof image"
              >
                <X className="h-5 w-5" />
              </button>
            </div>
            <img
              src={proofPreview.src}
              alt={proofPreview.label}
              className="max-h-[76vh] w-full rounded-xl bg-black/40 object-contain"
            />
          </div>
        </div>
      )}
      {/* Dedicated User Control Center */}
      {editingAccount && (() => {
        const liveAcc = snapshot?.accounts.find((a) => a.userId === editingAccount.userId) ?? editingAccount;
        return (
          <AdminUserControlCenter
            account={liveAcc}
            globalSettings={snapshot?.settings}
            adminFetch={adminFetch}
            showToast={showToast}
            onClose={() => setEditingAccount(null)}
            onRefreshSnapshot={() => refreshSnapshot()}
            onResetPassword={(acc) => {
              setResetPasswordTarget(acc);
              setResetPasswordValue('');
            }}
            onForceLogout={handleForceLogoutAccount}
            onDeleteAccount={handleDeleteAccount}
            onUserAction={handleUserAction}
            onUnban={handleUnban}
            onResolveUpgrade={resolveUpgrade}
            onUpdateReportStatus={async (id: string, status: SpamReportStatus) => {
              try {
                await adminFetch(`/api/admin/reports/${encodeURIComponent(id)}/status`, {
                  method: 'POST',
                  body: JSON.stringify({ status }),
                });
                showToast(`Report marked as ${status}.`);
                await refreshSnapshot();
              } catch (err) {
                showToast(err instanceof Error ? err.message : 'Could not update report.', 'error');
              }
            }}
            onOpenRoom={(roomId) => {
              setTab('monitor');
              setSelectedRoomId(roomId);
            }}
            onCopy={copyProofCode}
          />
        );
      })()}

      {/* Reset Password Modal */}
      {resetPasswordTarget && (
        <div className="fixed inset-0 z-[60] flex items-center justify-center bg-black/55 p-4">
          <form
            onSubmit={handleSubmitPasswordReset}
            className="w-full max-w-sm space-y-3 rounded-2xl border border-[#E4E6EB] bg-white p-5 text-xs shadow-xl dark:border-[#2A2E35] dark:bg-[#14171D]"
          >
            <h3 className="font-display text-sm font-bold text-[#1C1E21] dark:text-white">
              Reset password for {resetPasswordTarget.username}
            </h3>
            <input
              type="password"
              minLength={8}
              value={resetPasswordValue}
              onChange={(e) => setResetPasswordValue(e.target.value)}
              placeholder="New password (8+ characters)"
              required
              className="min-h-[38px] w-full rounded-lg border border-[#E4E6EB] bg-[#F5F6F8] px-3 dark:border-[#2A2E35] dark:bg-[#1C1F26] dark:text-white"
            />
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setResetPasswordTarget(null)}
                className="rounded-lg border border-[#E4E6EB] px-3 py-1.5 dark:border-[#2A2E35]"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="rounded-lg bg-[#0084FF] px-4 py-1.5 font-semibold text-white"
              >
                Reset &amp; Sign Out User
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
