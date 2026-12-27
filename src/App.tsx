import { Suspense, lazy, useCallback, useEffect, useRef, useState } from 'react';
import { LogOut, Moon, Sun } from 'lucide-react';
import type {
  ConversationItem,
  ConversationKind,
  GeoLocationInfo,
  PlanId,
  PublicAppConfig,
  SupportMessage,
  UserProfile,
  UserUpgradeHistoryItem,
} from '../shared/types';
import {
  DEFAULT_DISPLAY_SETTINGS,
  DEFAULT_GEO_INFO,
  DEFAULT_IDLE_TIMEOUT_MINUTES,
  THEME_PRESETS,
  formatIdleTimeoutLabel,
  normalizeDisplaySettings,
  normalizeIdleTimeoutMinutes,
  normalizeSafeNumber,
} from '../shared/types';
import { HomePage } from './components/HomePage';
import { RoomEntry } from './components/RoomEntry';
import { WhatsAppShell } from './components/WhatsAppShell';
import { AdminAuth } from './components/AdminAuth';
const UpgradeModal = lazy(() =>
  import('./components/UpgradeModal').then((m) => ({ default: m.UpgradeModal }))
);
const AdminConsole = lazy(() =>
  import('./components/AdminConsole').then((m) => ({ default: m.AdminConsole }))
);
const SupportChannelModal = lazy(() =>
  import('./components/SupportChannelModal').then((m) => ({ default: m.SupportChannelModal }))
);
const AccountModal = lazy(() =>
  import('./components/AccountModal').then((m) => ({ default: m.AccountModal }))
);
const InviteFriendModal = lazy(() =>
  import('./components/InviteFriendModal').then((m) => ({ default: m.InviteFriendModal }))
);
import { disableBackgroundCallAlerts } from './lib/pushAlerts';
import { AppReadinessGate } from './components/AppReadinessGate';
import { OfflineIndicator } from './components/OfflineIndicator';
import PasscodeLock, {
  getAppPasscodeTimeoutMs,
  hasAppPasscode,
  recordAppHidden,
  shouldAutoLockAfterBackground,
} from './components/PasscodeLock';

const FALLBACK_CONFIG: PublicAppConfig = {
  plans: [
    {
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
    {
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
    {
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
  ],
  paymentMethods: [],
  themes: THEME_PRESETS,
  settings: {
    maintenanceMode: false,
    allowRegistrations: true,
    pauseNewGroups: false,
    groupInvitesEnabled: true,
    imageUploadsEnabled: true,
    voiceCallsEnabled: true,
    videoCallsEnabled: true,
    reactionsEnabled: true,
    customThemesEnabled: true,
    cameraObsEnabled: true,
    uploadedVideoEnabled: true,
    resolutionToggleEnabled: true,
    showUpgradePrompts: true,
    allowFreeReplyToPaid: true,
    sponsorSharesFeatures: true,
    blurUnpaidContent: true,
    defaultTheme: 'messenger',
    upgradeHeadline: 'Unlock full private chat',
    upgradeSubtitle: 'Choose a plan starting from 3 months. Once one person subscribes, the other can reply and answer calls freely.',
    welcomeNotice: 'Private one-on-one chats and invite-link groups with your dedicated SafeChat number.',
  },
  rateLimits: {
    windowSeconds: 5,
    maxMessagesPerWindow: 5,
    slowModeSeconds: 0,
    maxMessageLength: 1000,
    maxImageKB: 500,
    maxMembersPerRoom: 2,
    maxGroupMembers: 50,
  },
  broadcast: null,
};

const HEARTBEAT_INTERVAL_MS = 60 * 1000; // Refresh server session at most once per minute while active

function loadLastSafeNumber(): string {
  try {
    return normalizeSafeNumber(localStorage.getItem('safechat_last_number') ?? '');
  } catch {
    return '';
  }
}

function AdminPortal({
  dark,
  onToggleDark,
  onExit,
  onConfigChanged,
}: {
  dark: boolean;
  onToggleDark: () => void;
  onExit: () => void;
  onConfigChanged: () => void;
}) {
  const [adminAuthenticated, setAdminAuthenticated] = useState(false);
  const [checkingAdminSession, setCheckingAdminSession] = useState(true);
  const [adminAuthNotice, setAdminAuthNotice] = useState<string | null>(null);
  const [confirmSignOut, setConfirmSignOut] = useState(false);

  useEffect(() => {
    let active = true;
    fetch('/api/admin/auth/me', {
      credentials: 'same-origin',
      headers: { 'X-Requested-With': 'SafeChat' },
    })
      .then((r) => r.json())
      .then((data) => {
        if (!active) return;
        setAdminAuthenticated(Boolean(data?.authenticated));
      })
      .catch(() => {
        if (active) setAdminAuthenticated(false);
      })
      .finally(() => {
        if (active) setCheckingAdminSession(false);
      });
    return () => {
      active = false;
    };
  }, []);

  async function handleSignOut() {
    fetch('/api/admin/auth/logout', {
      method: 'POST',
      credentials: 'same-origin',
      headers: { 'X-Requested-With': 'SafeChat' },
    }).catch(() => {});
    setConfirmSignOut(false);
    setAdminAuthenticated(false);
    setAdminAuthNotice(null);
  }

  function handleSessionExpired() {
    setConfirmSignOut(false);
    setAdminAuthenticated(false);
    setAdminAuthNotice('Your admin session expired. Please sign in again.');
  }

  return (
    <div className="flex min-h-dvh w-full flex-col bg-[#F5F6F8] text-[#1C1E21] dark:bg-[#0B0D10] dark:text-[#F0F2F5]">
      <header className="sticky top-0 z-40 flex h-14 shrink-0 items-center justify-between border-b border-[#E4E6EB] bg-white px-4 lg:px-6 dark:border-[#2A2E35] dark:bg-[#111318]">
        <div className="flex items-center gap-2.5">
          <img
            src="/safechat-logo.jpg"
            alt="SafeChat logo"
            referrerPolicy="no-referrer"
            className="h-8 w-8 rounded-[9px] object-cover shadow-xs"
          />
          <span className="font-display text-lg font-extrabold tracking-tight text-[var(--sc-accent)]">
            SafeChat
          </span>
        </div>
        <button
          type="button"
          onClick={onToggleDark}
          className="flex h-10 w-10 items-center justify-center rounded-full text-[#65676B] transition-colors hover:bg-[#F0F2F5] dark:text-[#A0A6AE] dark:hover:bg-[#23272F]"
          aria-label={dark ? 'Switch to light mode' : 'Switch to dark mode'}
        >
          {dark ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
        </button>
      </header>
      <div className="flex-1">
        {checkingAdminSession ? (
          <div className="flex min-h-[calc(100vh-4rem)] items-center justify-center text-sm text-[#65676B] dark:text-[#A0A6AE]">
            Checking admin session...
          </div>
        ) : adminAuthenticated ? (
          <Suspense
            fallback={
              <div className="flex min-h-[calc(100vh-4rem)] items-center justify-center text-sm text-[#65676B] dark:text-[#A0A6AE]">
                Loading admin portal...
              </div>
            }
          >
            <AdminConsole
              onSignOut={() => setConfirmSignOut(true)}
              onSessionExpired={handleSessionExpired}
              onBackToChat={onExit}
              onConfigChanged={onConfigChanged}
            />
          </Suspense>
        ) : (
          <AdminAuth
            notice={adminAuthNotice}
            onAuthenticated={() => {
              setAdminAuthNotice(null);
              setAdminAuthenticated(true);
            }}
            onBack={onExit}
          />
        )}
      </div>

      {confirmSignOut && (
        <div
          className="fixed inset-0 z-[60] flex items-center justify-center bg-black/55 p-4 backdrop-blur-xs"
          role="dialog"
          aria-modal="true"
          aria-labelledby="admin-logout-confirm-title"
          onClick={() => setConfirmSignOut(false)}
        >
          <div
            className="w-full max-w-sm rounded-2xl border border-[#E2E6EC] bg-white p-5 shadow-xl dark:border-[#242C3A] dark:bg-[#111620]"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="mb-3 flex h-10 w-10 items-center justify-center rounded-full bg-[#FEE2E2] text-[#DC2626] dark:bg-[#2B171A] dark:text-[#F87171]">
              <LogOut className="h-5 w-5" />
            </div>
            <h2
              id="admin-logout-confirm-title"
              className="font-display text-base font-bold text-[#0F172A] dark:text-white"
            >
              Sign out of Admin Control?
            </h2>
            <p className="mt-1 text-sm text-[#64748B] dark:text-[#94A3B8]">
              You will need your admin password to sign back in.
            </p>
            <div className="mt-5 flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => setConfirmSignOut(false)}
                className="min-h-[40px] rounded-xl border border-[#D8DEE8] bg-white px-4 text-sm font-semibold text-[#0F172A] transition-colors hover:bg-[#F8FAFC] dark:border-[#242C3A] dark:bg-[#141A24] dark:text-white dark:hover:bg-[#1E2430]"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleSignOut}
                className="min-h-[40px] rounded-xl bg-[#DC2626] px-4 text-sm font-semibold text-white transition-colors hover:bg-[#B91C1C]"
              >
                Sign out
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

export default function App() {
  const [dark, setDark] = useState<boolean>(() => {
    try {
      return localStorage.getItem('safechat_theme') === 'dark';
    } catch {
      return false;
    }
  });
  const [config, setConfig] = useState<PublicAppConfig>(FALLBACK_CONFIG);
  const [geo, setGeo] = useState<GeoLocationInfo>(DEFAULT_GEO_INFO);
  const [isAdminRoute, setIsAdminRoute] = useState<boolean>(() => window.location.hash === '#admin');

  // Signed-out view defaults to the dedicated homepage before onboarding
  const [unauthView, setUnauthView] = useState<'home' | 'auth'>('home');
  const [authEntryMode, setAuthEntryMode] = useState<'signup' | 'login'>('signup');

  // Authenticated session: persisted via HttpOnly cookie (never in localStorage)
  // Optional in-memory token kept when received from login/register for immediate requests
  const [sessionToken, setSessionToken] = useState<string | null>(null);
  const [profile, setProfile] = useState<UserProfile | null>(null);
  const [authChecking, setAuthChecking] = useState(true);
  const [sessionNotice, setSessionNotice] = useState<string | null>(null);
  const [logoutConfirmOpen, setLogoutConfirmOpen] = useState(false);
  const [showReveal, setShowReveal] = useState(false);
  const [lastSafeNumber, setLastSafeNumber] = useState<string>(() => loadLastSafeNumber());
  const [conversations, setConversations] = useState<ConversationItem[]>([]);
  const [accountOpen, setAccountOpen] = useState(false);
  const [supportOpen, setSupportOpen] = useState(false);
  const [unreadSupportCount, setUnreadSupportCount] = useState(0);
  const [incomingSupportMsg, setIncomingSupportMsg] = useState<SupportMessage | null>(null);
  const [upgradeRefreshKey, setUpgradeRefreshKey] = useState(0);
  const [hasUpgradeNotice, setHasUpgradeNotice] = useState(false);
  const [appLocked, setAppLocked] = useState<boolean>(() => hasAppPasscode());
  const lastActivityRef = useRef<number>(Date.now());
  const lastActivityUserIdRef = useRef<string | null>(null);
  const lastHeartbeatRef = useRef<number>(0);

  useEffect(() => {
    const onVisChange = () => {
      if (document.visibilityState === 'hidden') {
        recordAppHidden();
      } else if (document.visibilityState === 'visible' && shouldAutoLockAfterBackground()) {
        setAppLocked(true);
      }
    };
    const bump = () => {
      lastActivityRef.current = Date.now();
    };
    const idleTimer = window.setInterval(() => {
      if (!hasAppPasscode()) return;
      const timeoutMs = getAppPasscodeTimeoutMs();
      if (timeoutMs < 60_000) return;
      if (Date.now() - lastActivityRef.current >= timeoutMs) {
        setAppLocked(true);
      }
    }, 15_000);
    document.addEventListener('visibilitychange', onVisChange);
    window.addEventListener('pointerdown', bump, { passive: true });
    window.addEventListener('keydown', bump, { passive: true });
    return () => {
      document.removeEventListener('visibilitychange', onVisChange);
      window.removeEventListener('pointerdown', bump);
      window.removeEventListener('keydown', bump);
      window.clearInterval(idleTimer);
    };
  }, []);

  const [activePeer, setActivePeer] = useState<{
    name: string;
    number: string;
    color: string;
    avatarUrl?: string;
    kind?: ConversationKind;
    memberCount?: number;
    inviteToken?: string;
    isGroupAdmin?: boolean;
  } | null>(null);
  const [initialTargetNumber] = useState<string>(() => {
    const params = new URLSearchParams(window.location.search);
    return normalizeSafeNumber(params.get('ref') ?? params.get('number') ?? '');
  });
  const [inviterName, setInviterName] = useState<string>('');
  const [inviteOpen, setInviteOpen] = useState(false);

  useEffect(() => {
    if (initialTargetNumber.length !== 9) return;
    let active = true;
    fetch(`/api/public/inviter/${encodeURIComponent(initialTargetNumber)}`)
      .then((r) => (r.ok ? r.json() : null))
      .then((d: { displayName?: string } | null) => {
        if (active && typeof d?.displayName === 'string' && d.displayName && d.displayName !== 'a friend') {
          setInviterName(d.displayName);
        }
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [initialTargetNumber]);

  const [pendingInviteToken, setPendingInviteToken] = useState<string>(() => {
    const params = new URLSearchParams(window.location.search);
    return (params.get('invite') ?? '').trim().slice(0, 64);
  });
  const [pendingCallLink, setPendingCallLink] = useState<{
    roomId: string;
    caller: string;
    autoAccept: boolean;
  } | null>(() => {
    const params = new URLSearchParams(window.location.search);
    const callRoom = (params.get('callRoom') ?? '').trim().slice(0, 80);
    if (!callRoom) return null;
    return {
      roomId: callRoom,
      caller: (params.get('caller') ?? '').trim().slice(0, 40) || 'Contact',
      autoAccept: params.get('autoAccept') === '1',
    };
  });
  const [initialAutoAcceptRoomId, setInitialAutoAcceptRoomId] = useState<string>('');
  const [pendingOpenRoomId, setPendingOpenRoomId] = useState<string>(() => {
    const params = new URLSearchParams(window.location.search);
    return (params.get('openRoom') ?? '').trim().slice(0, 80);
  });
  const [setupModalOpen, setSetupModalOpen] = useState(false);
  const pendingPostSignupSetupRef = useRef(false);
  const [roomId, setRoomId] = useState<string>('');
  const [currentPlanId, setCurrentPlanId] = useState<PlanId>('free');

  // Upgrade modal state
  const [upgradeOpen, setUpgradeOpen] = useState(false);
  const [upgradeMeta, setUpgradeMeta] = useState<{
    suggestedPlan: PlanId;
    reason?: string;
    initialTab?: 'plan' | 'pay' | 'status';
  }>({ suggestedPlan: 'pro', initialTab: 'plan' });

  const computeUpgradeNotice = useCallback((items: UserUpgradeHistoryItem[]) => {
    const hasPending = items.some((r) => r.status === 'pending');
    const hasExpiring = items.some(
      (r) =>
        r.status === 'approved' &&
        r.planExpiresAt &&
        r.planExpiresAt > Date.now() &&
        r.planExpiresAt - Date.now() <= 7 * 24 * 60 * 60 * 1000
    );
    setHasUpgradeNotice(hasPending || hasExpiring);
  }, []);

  useEffect(() => {
    if (!profile || !sessionToken) {
      setUnreadSupportCount(0);
      setHasUpgradeNotice(false);
      return;
    }
    const headers = {
      'X-Requested-With': 'SafeChat',
      Authorization: `Bearer ${sessionToken}`,
    };
    fetch('/api/support/unread', { credentials: 'same-origin', headers })
      .then((r) => (r.ok ? r.json() : null))
      .then((d: { unreadCount?: number } | null) => {
        if (typeof d?.unreadCount === 'number') setUnreadSupportCount(d.unreadCount);
      })
      .catch(() => {});
    fetch('/api/upgrades/mine', { credentials: 'same-origin', headers })
      .then((r) => (r.ok ? r.json() : null))
      .then((d: { requests?: UserUpgradeHistoryItem[] } | null) => {
        if (Array.isArray(d?.requests)) computeUpgradeNotice(d.requests);
      })
      .catch(() => {});
  }, [profile?.userId, sessionToken, upgradeRefreshKey, computeUpgradeNotice]);

  const displaySettings = normalizeDisplaySettings(config.settings.display, DEFAULT_DISPLAY_SETTINGS);
  const effectiveDark =
    !isAdminRoute && displaySettings.forcedThemeMode !== 'user'
      ? displaySettings.forcedThemeMode === 'dark'
      : dark;

  // Sync Tailwind v4 dark mode class on <html>, honoring admin forced theme outside #admin
  useEffect(() => {
    const root = document.documentElement;
    if (effectiveDark) root.classList.add('dark');
    else root.classList.remove('dark');
  }, [effectiveDark]);

  // Persist user's personal theme choice independently from admin overrides
  useEffect(() => {
    try {
      localStorage.setItem('safechat_theme', dark ? 'dark' : 'light');
    } catch {
      // ignore storage errors
    }
  }, [dark]);

  function loadPublicConfig() {
    fetch('/api/public/config')
      .then((r) => (r.ok ? r.json() : null))
      .then((data) => {
        if (data && Array.isArray(data.plans)) setConfig(data as PublicAppConfig);
      })
      .catch(() => {});
  }

  function refreshConversations(token: string | null) {
    fetch('/api/account/conversations', {
      credentials: 'same-origin',
      headers: token ? { Authorization: `Bearer ${token}` } : undefined,
    })
      .then((r) => (r.ok ? r.json() : null))
      .then((data) => {
        if (Array.isArray(data?.conversations)) {
          setConversations(data.conversations as ConversationItem[]);
        }
      })
      .catch(() => {});
  }

  const performSignOut = useCallback(
    (reason?: string) => {
      if (!reason) {
        void disableBackgroundCallAlerts(sessionToken ?? undefined);
      }
      fetch('/api/account/logout', {
        method: 'POST',
        credentials: 'same-origin',
        headers: {
          'X-Requested-With': 'SafeChat',
          ...(sessionToken ? { Authorization: `Bearer ${sessionToken}` } : {}),
        },
      }).catch(() => {});
      setLogoutConfirmOpen(false);
      setAccountOpen(false);
      setShowReveal(false);
      setActivePeer(null);
      setRoomId('');
      setSessionToken(null);
      setProfile(null);
      setConversations([]);
      setCurrentPlanId('free');
      if (reason) {
        setSessionNotice(reason);
        setAuthEntryMode('login');
        setUnauthView('auth');
      } else {
        setSessionNotice(null);
        setUnauthView('home');
      }
      history.replaceState(null, '', window.location.pathname);
    },
    [sessionToken]
  );

  function requestSignOut() {
    setLogoutConfirmOpen(true);
  }

  useEffect(() => {
    loadPublicConfig();
    fetch('/api/geo')
      .then((r) => (r.ok ? r.json() : null))
      .then((data) => {
        if (data && typeof data.countryCode === 'string' && typeof data.currencyCode === 'string') {
          setGeo(data as GeoLocationInfo);
        }
      })
      .catch(() => {});

    // Restore active session from HttpOnly cookie across tab refreshes
    let cancelled = false;
    fetch('/api/account/me', {
      credentials: 'same-origin',
    })
      .then(async (r) => {
        if (!r.ok) return null;
        return r.json();
      })
      .then((data) => {
        if (cancelled) return;
        if (data?.profile) {
          setProfile(data.profile as UserProfile);
          setConversations(Array.isArray(data.conversations) ? (data.conversations as ConversationItem[]) : []);
          if (data.planId === 'free' || data.planId === 'pro' || data.planId === 'business') {
            setCurrentPlanId(data.planId as PlanId);
          }
          setLastSafeNumber(String(data.profile.safeNumber ?? ''));
          lastActivityRef.current = Date.now();
          lastHeartbeatRef.current = Date.now();
        }
      })
      .catch(() => {})
      .finally(() => {
        if (!cancelled) setAuthChecking(false);
      });

    const onHash = () => setIsAdminRoute(window.location.hash === '#admin');
    window.addEventListener('hashchange', onHash);
    // Clean up any legacy sensitive keys from older builds
    try {
      localStorage.removeItem('safechat_profile');
      localStorage.removeItem('safechat_conversations');
    } catch {
      // ignore storage errors
    }
    return () => {
      cancelled = true;
      window.removeEventListener('hashchange', onHash);
    };
  }, []);

  // Swap PWA manifest & theme tags on #admin so "Add to Home Screen" installs the Admin Portal directly
  useEffect(() => {
    const manifestLink = document.querySelector<HTMLLinkElement>('link[rel="manifest"]');
    const themeMeta = document.querySelector<HTMLMetaElement>('meta[name="theme-color"]');
    const appleTitleMeta = document.querySelector<HTMLMetaElement>('meta[name="apple-mobile-web-app-title"]');
    if (manifestLink) {
      manifestLink.href = isAdminRoute ? '/admin-manifest.json' : '/manifest.json';
    }
    if (themeMeta) {
      themeMeta.content = isAdminRoute ? '#0F172A' : 'var(--sc-accent)';
    }
    if (appleTitleMeta) {
      appleTitleMeta.content = isAdminRoute ? 'SC Admin' : 'SafeChat';
    }
    if (isAdminRoute) {
      document.title = 'SafeChat Admin Portal';
    }
  }, [isAdminRoute]);

  // Keep Service Worker aware of auth state so push notifications ALWAYS show when timed out on login screen
  useEffect(() => {
    if (typeof navigator === 'undefined' || !('serviceWorker' in navigator)) return;
    const authenticated = Boolean(profile);
    navigator.serviceWorker.ready
      .then((reg) => {
        reg.active?.postMessage({ type: 'AUTH_STATE', role: 'user', authenticated });
      })
      .catch(() => {});
  }, [profile]);

  // Automatically open incoming call room when launched from a background push notification
  useEffect(() => {
    if (!profile || showReveal || !pendingCallLink) return;
    const { roomId: targetRoomId, caller, autoAccept } = pendingCallLink;
    const match = conversations.find((c) => c.roomId === targetRoomId);
    setPendingCallLink(null);
    if (autoAccept) setInitialAutoAcceptRoomId(targetRoomId);
    handleOpenChat({
      roomId: targetRoomId,
      peerName: match?.peerName || caller,
      peerNumber: match?.peerNumber || '',
      peerColor: match?.peerColor || 'var(--sc-accent)',
      peerAvatarUrl: match?.peerAvatarUrl || '',
      kind: 'direct',
    });
  }, [profile, showReveal, pendingCallLink, conversations]);

  // Automatically open chat room when launched from a background message push notification
  useEffect(() => {
    if (!profile || showReveal || !pendingOpenRoomId) return;
    const match = conversations.find((c) => c.roomId === pendingOpenRoomId);
    if (!match) return;
    setPendingOpenRoomId('');
    handleOpenChat({
      roomId: match.roomId,
      peerName: match.peerName,
      peerNumber: match.peerNumber,
      peerColor: match.peerColor,
      peerAvatarUrl: match.peerAvatarUrl,
      kind: match.kind,
      memberCount: match.memberCount,
      inviteToken: match.inviteToken,
      isGroupAdmin: match.isGroupAdmin,
    });
    try {
      const url = new URL(window.location.href);
      url.searchParams.delete('openRoom');
      window.history.replaceState({}, '', url.pathname + url.search + url.hash);
    } catch {
      // ignore history errors
    }
  }, [profile, showReveal, pendingOpenRoomId, conversations]);

  // Track user activity and auto-logout after the account's admin-controlled inactivity timeout
  const activeUserId = profile?.userId ?? null;
  const idleTimeoutMinutes = profile?.idleTimeoutMinutes ?? DEFAULT_IDLE_TIMEOUT_MINUTES;

  useEffect(() => {
    if (!activeUserId) {
      lastActivityUserIdRef.current = null;
      return;
    }
    if (lastActivityUserIdRef.current !== activeUserId) {
      lastActivityUserIdRef.current = activeUserId;
      lastActivityRef.current = Date.now();
      lastHeartbeatRef.current = Date.now();
    }

    const idleTimeoutMs = idleTimeoutMinutes > 0 ? idleTimeoutMinutes * 60 * 1000 : 0;
    const timeoutMsg =
      idleTimeoutMinutes > 0
        ? `You were signed out after ${formatIdleTimeoutLabel(idleTimeoutMinutes)} of inactivity.`
        : 'Your session ended. Please sign in again.';

    const isExpired = () => idleTimeoutMs > 0 && Date.now() - lastActivityRef.current >= idleTimeoutMs;

    if (isExpired()) {
      performSignOut(timeoutMsg);
      return;
    }

    const sendHeartbeat = () => {
      const now = Date.now();
      if (now - lastHeartbeatRef.current < HEARTBEAT_INTERVAL_MS) return;
      lastHeartbeatRef.current = now;
      fetch('/api/account/heartbeat', {
        method: 'POST',
        credentials: 'same-origin',
        headers: {
          'X-Requested-With': 'SafeChat',
          ...(sessionToken ? { Authorization: `Bearer ${sessionToken}` } : {}),
        },
      })
        .then(async (r) => {
          if (r.status === 401) {
            performSignOut(timeoutMsg);
            return;
          }
          if (r.ok) {
            const data = await r.json().catch(() => null);
            const nextMin = normalizeIdleTimeoutMinutes(data?.idleTimeoutMinutes);
            if (nextMin !== null) {
              setProfile((prev) =>
                prev && prev.idleTimeoutMinutes !== nextMin ? { ...prev, idleTimeoutMinutes: nextMin } : prev
              );
            }
          }
        })
        .catch(() => {});
    };

    const onActivity = () => {
      const now = Date.now();
      if (isExpired()) {
        performSignOut(timeoutMsg);
        return;
      }
      lastActivityRef.current = now;
      sendHeartbeat();
    };

    const onVisibility = () => {
      if (document.visibilityState === 'visible') {
        if (isExpired()) {
          performSignOut(timeoutMsg);
        } else {
          sendHeartbeat();
        }
      }
    };

    const events: Array<keyof WindowEventMap> = ['pointerdown', 'keydown', 'mousemove', 'scroll', 'touchstart'];
    for (const ev of events) {
      window.addEventListener(ev, onActivity, { passive: true });
    }
    document.addEventListener('visibilitychange', onVisibility);

    const timer = window.setInterval(() => {
      if (isExpired()) {
        performSignOut(timeoutMsg);
      }
    }, 15_000);

    return () => {
      for (const ev of events) {
        window.removeEventListener(ev, onActivity);
      }
      document.removeEventListener('visibilitychange', onVisibility);
      window.clearInterval(timer);
    };
  }, [activeUserId, idleTimeoutMinutes, sessionToken, performSignOut]);

  // Allow Escape key to cancel the sign-out confirmation dialog
  useEffect(() => {
    if (!logoutConfirmOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setLogoutConfirmOpen(false);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [logoutConfirmOpen]);

  function exitAdminRoute() {
    history.replaceState(null, '', window.location.pathname + window.location.search);
    setIsAdminRoute(false);
  }

  function handleAuthenticated(payload: {
    profile: UserProfile;
    token: string;
    conversations: ConversationItem[];
    isNewAccount: boolean;
  }) {
    setSessionNotice(null);
    setProfile(payload.profile);
    setSessionToken(payload.token);
    setConversations(payload.conversations);
    setShowReveal(payload.isNewAccount);
    pendingPostSignupSetupRef.current = payload.isNewAccount;
    setLastSafeNumber(payload.profile.safeNumber);
    lastActivityRef.current = Date.now();
    lastHeartbeatRef.current = Date.now();
    try {
      // Store only the non-sensitive 9-digit SafeChat number to prefill Sign In
      localStorage.setItem('safechat_last_number', payload.profile.safeNumber);
    } catch {
      // ignore storage errors
    }
  }

  function handleOpenChat(params: {
    roomId: string;
    peerName: string;
    peerNumber: string;
    peerColor: string;
    peerAvatarUrl?: string;
    kind?: ConversationKind;
    memberCount?: number;
    inviteToken?: string;
    isGroupAdmin?: boolean;
  }) {
    setRoomId(params.roomId);
    setActivePeer({
      name: params.peerName,
      number: params.peerNumber,
      color: params.peerColor,
      avatarUrl: params.peerAvatarUrl,
      kind: params.kind ?? 'direct',
      memberCount: params.memberCount,
      inviteToken: params.inviteToken,
      isGroupAdmin: params.isGroupAdmin,
    });
    setConversations((prev) => [
      {
        peerNumber: params.peerNumber,
        peerName: params.peerName,
        peerColor: params.peerColor,
        peerAvatarUrl: params.peerAvatarUrl,
        roomId: params.roomId,
        kind: params.kind ?? 'direct',
        memberCount: params.memberCount,
        inviteToken: params.inviteToken,
        isGroupAdmin: params.isGroupAdmin,
        lastOpenedAt: Date.now(),
      },
      ...prev.filter((c) => c.roomId !== params.roomId),
    ]);
    history.replaceState(null, '', window.location.pathname);
  }

  function handleCloseChat() {
    setActivePeer(null);
    setRoomId('');
    history.replaceState(null, '', window.location.pathname);
    if (sessionToken) refreshConversations(sessionToken);
  }

  function handleClearPendingInvite() {
    setPendingInviteToken('');
    const url = new URL(window.location.href);
    if (url.searchParams.has('invite')) {
      url.searchParams.delete('invite');
      history.replaceState(null, '', url.pathname + url.search + url.hash);
    }
  }

  // Isolated Admin route — only reachable via direct #admin URL, never shown in Messenger UI
  if (isAdminRoute) {
    return (
      <AdminPortal
        dark={dark}
        onToggleDark={() => setDark((d) => !d)}
        onExit={exitAdminRoute}
        onConfigChanged={loadPublicConfig}
      />
    );
  }

  return (
    <div
      className="sc-user-root sc-canvas flex min-h-dvh w-full flex-col"
      data-sc-style={displaySettings.designStyle}
      data-sc-wallpapers={String(displaySettings.tierWallpapersEnabled)}
      data-sc-text={displaySettings.textSize}
      data-sc-icons={displaySettings.iconSize}
      data-sc-avatars={displaySettings.avatarSize}
      data-sc-show-avatars={String(displaySettings.showAvatars)}
      data-sc-show-timestamps={String(displaySettings.showTimestamps)}
      data-sc-weight={displaySettings.fontWeightMode}
      data-sc-radius={displaySettings.bubbleRadius}
      data-sc-density={displaySettings.uiDensity}
      data-sc-compact-list={String(displaySettings.compactChatList)}
      data-sc-contrast={displaySettings.highContrast ? 'high' : 'normal'}
      data-sc-motion={displaySettings.reduceMotion ? 'reduced' : 'normal'}
    >
      {authChecking ? (
        <div className="flex min-h-dvh w-full items-center justify-center bg-white dark:bg-[#0B0E14]">
          <div className="h-7 w-7 animate-spin rounded-full border-2 border-[#E2E6EC] border-t-[var(--sc-accent)] dark:border-[#242C3A] dark:border-t-[var(--sc-accent)]" aria-label="Loading" />
        </div>
      ) : profile && !showReveal ? (
        <WhatsAppShell
          profile={profile}
          sessionToken={sessionToken ?? ''}
          conversations={conversations}
          activeRoomId={roomId}
          activePeer={activePeer}
          initialTargetNumber={initialTargetNumber}
          pendingInviteToken={pendingInviteToken}
          onClearPendingInvite={handleClearPendingInvite}
          onRefreshConversations={() => refreshConversations(sessionToken)}
          onConversationsSync={setConversations}
          config={config}
          dark={effectiveDark}
          onToggleDark={() => setDark((d) => !d)}
          onConfigUpdate={setConfig}
          onProfileUpdate={setProfile}
          onOpenAccount={() => setAccountOpen(true)}
          onOpenChat={handleOpenChat}
          onCloseChat={handleCloseChat}
          onPlanChange={setCurrentPlanId}
          initialAutoAcceptRoomId={initialAutoAcceptRoomId}
          onClearInitialAutoAccept={() => setInitialAutoAcceptRoomId('')}
          onOpenSetup={() => setSetupModalOpen(true)}
          currentPlanId={currentPlanId}
          hasUpgradeNotice={hasUpgradeNotice}
          unreadSupportCount={unreadSupportCount}
          onOpenSupport={() => {
            setUnreadSupportCount(0);
            setSupportOpen(true);
          }}
          onOpenInvite={() => setInviteOpen(true)}
          onSupportMessage={(msg, serverUnread) => {
            setIncomingSupportMsg(msg);
            if (!supportOpen) {
              if (typeof serverUnread === 'number') setUnreadSupportCount(serverUnread);
              else setUnreadSupportCount((c) => c + 1);
            }
          }}
          onUpgradeUpdated={() => {
            setUpgradeRefreshKey((k) => k + 1);
          }}
          onRequestUpgrade={(suggestedPlan, reason) => {
            setUpgradeMeta({ suggestedPlan, reason, initialTab: 'plan' });
            setUpgradeOpen(true);
          }}
          onOpenPlanStatus={(tab) => {
            setUpgradeMeta({
              suggestedPlan: currentPlanId === 'pro' ? 'business' : 'pro',
              initialTab: tab,
            });
            setUpgradeOpen(true);
          }}
        />
      ) : !showReveal && unauthView === 'home' ? (
        <HomePage
          dark={dark}
          initialTargetNumber={initialTargetNumber}
          inviterName={inviterName}
          lastSafeNumber={lastSafeNumber}
          onToggleDark={() => setDark((d) => !d)}
          onCreateAccount={() => {
            setAuthEntryMode('signup');
            setUnauthView('auth');
            window.scrollTo({ top: 0, behavior: 'auto' });
          }}
          onSignIn={() => {
            setAuthEntryMode('login');
            setUnauthView('auth');
            window.scrollTo({ top: 0, behavior: 'auto' });
          }}
        />
      ) : (
        <div className="flex min-h-dvh w-full flex-col bg-white dark:bg-[#0B0E14]">
          <header className="flex h-16 shrink-0 items-center justify-between px-5 sm:px-8">
            <button
              type="button"
              onClick={() => {
                if (!showReveal) {
                  setUnauthView('home');
                  window.scrollTo({ top: 0, behavior: 'auto' });
                }
              }}
              aria-label="Back to SafeChat home"
              title="Back to home"
              className="flex items-center gap-2.5 rounded-lg focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--sc-accent)]"
            >
              <img
                src="/safechat-logo.jpg"
                alt="SafeChat logo"
                referrerPolicy="no-referrer"
                className="h-8 w-8 rounded-[9px] object-cover shadow-xs"
              />
              <span className="font-display text-lg font-extrabold tracking-tight text-[#0F172A] dark:text-white">
                SafeChat
              </span>
            </button>
            <button
              type="button"
              onClick={() => setDark((d) => !d)}
              className="flex h-10 w-10 items-center justify-center rounded-full text-[#475569] transition-colors hover:bg-[#F1F5F9] hover:text-[#0F172A] dark:text-[#A3B0C2] dark:hover:bg-[#1E2430] dark:hover:text-white"
              aria-label={dark ? 'Switch to light mode' : 'Switch to dark mode'}
              title={dark ? 'Light mode' : 'Dark mode'}
            >
              {dark ? <Sun className="h-4.5 w-4.5" /> : <Moon className="h-4.5 w-4.5" />}
            </button>
          </header>

          <main className="flex flex-1 flex-col items-center justify-center px-4 pb-12 pt-2 sm:px-6">
            {sessionNotice && !showReveal && (
              <div
                role="status"
                className="mb-4 w-full max-w-md rounded-xl border border-[#D97706]/30 bg-[#FEF3C7]/70 px-4 py-2.5 text-center text-sm font-medium text-[#92400E] dark:border-[#D97706]/40 dark:bg-[#451A03]/40 dark:text-[#FCD34D]"
              >
                {sessionNotice}
              </div>
            )}
            <RoomEntry
              key={authEntryMode}
              profile={profile}
              sessionToken={sessionToken}
              initialAuthMode={authEntryMode}
              lastSafeNumber={lastSafeNumber}
              geo={geo}
              showReveal={showReveal}
              onGoHome={() => {
                setSessionNotice(null);
                setUnauthView('home');
                window.scrollTo({ top: 0, behavior: 'auto' });
              }}
              onAuthenticated={handleAuthenticated}
              onFinishReveal={() => {
                setShowReveal(false);
                if (pendingPostSignupSetupRef.current) {
                  pendingPostSignupSetupRef.current = false;
                  setSetupModalOpen(true);
                }
              }}
            />
          </main>
        </div>
      )}

      {profile && accountOpen && (
        <Suspense fallback={null}>
        <AccountModal
          open={accountOpen}
          profile={profile}
          settings={config.settings}
          currentPlanId={currentPlanId}
          onOpenPlan={(tab) => {
            setUpgradeMeta({
              suggestedPlan: currentPlanId === 'pro' ? 'business' : 'pro',
              initialTab: tab,
            });
            setUpgradeOpen(true);
          }}
          sessionToken={sessionToken ?? ''}
          onClose={() => setAccountOpen(false)}
          onProfileUpdated={(updated) => setProfile(updated)}
          onSignOut={requestSignOut}
          onLockAppNow={() => setAppLocked(true)}
          onOpenInvite={() => {
            setAccountOpen(false);
            setInviteOpen(true);
          }}
        />
        </Suspense>
      )}

      {profile && appLocked && (
        <PasscodeLock
          onUnlock={() => setAppLocked(false)}
          onSignOutFallback={() => {
            setAppLocked(false);
            performSignOut();
          }}
        />
      )}

      {logoutConfirmOpen && (
        <div
          className="fixed inset-0 z-[60] flex items-center justify-center bg-black/55 p-4 backdrop-blur-xs"
          role="dialog"
          aria-modal="true"
          aria-labelledby="logout-confirm-title"
          onClick={() => setLogoutConfirmOpen(false)}
        >
          <div
            className="w-full max-w-sm rounded-2xl border border-[#E2E6EC] bg-white p-5 shadow-xl dark:border-[#242C3A] dark:bg-[#111620]"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="mb-3 flex h-10 w-10 items-center justify-center rounded-full bg-[#FEE2E2] text-[#DC2626] dark:bg-[#2B171A] dark:text-[#F87171]">
              <LogOut className="h-5 w-5" />
            </div>
            <h2
              id="logout-confirm-title"
              className="font-display text-base font-bold text-[#0F172A] dark:text-white"
            >
              Sign out of SafeChat?
            </h2>
            <p className="mt-1 text-sm text-[#64748B] dark:text-[#94A3B8]">
              You will need your SafeChat number and password to sign back in.
            </p>
            <div className="mt-5 flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => setLogoutConfirmOpen(false)}
                className="min-h-[40px] rounded-xl border border-[#D8DEE8] bg-white px-4 text-sm font-semibold text-[#0F172A] transition-colors hover:bg-[#F8FAFC] dark:border-[#242C3A] dark:bg-[#141A24] dark:text-white dark:hover:bg-[#1E2430]"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={() => performSignOut()}
                className="min-h-[40px] rounded-xl bg-[#DC2626] px-4 text-sm font-semibold text-white transition-colors hover:bg-[#B91C1C]"
              >
                Sign out
              </button>
            </div>
          </div>
        </div>
      )}

      {upgradeOpen && (
        <Suspense fallback={null}>
          <UpgradeModal
            open={upgradeOpen}
            config={config}
            geo={geo}
            currentPlanId={currentPlanId}
            suggestedPlanId={upgradeMeta.suggestedPlan}
            initialTab={upgradeMeta.initialTab || 'plan'}
            sessionToken={sessionToken ?? ''}
            upgradeRefreshKey={upgradeRefreshKey}
            userId={profile?.userId || ''}
            userName={profile?.username || 'Guest'}
            roomId={roomId}
            creditBalanceUsd={profile?.creditBalanceUsd ?? 0}
            reason={upgradeMeta.reason}
            onHistorySync={computeUpgradeNotice}
            onClose={() => setUpgradeOpen(false)}
            onOpenSupport={
              profile
                ? () => {
                    setUnreadSupportCount(0);
                    setSupportOpen(true);
                  }
                : undefined
            }
          />
        </Suspense>
      )}

      {profile && supportOpen && (
        <Suspense fallback={null}>
          <SupportChannelModal
            open={supportOpen}
            sessionToken={sessionToken ?? ''}
            incomingMessage={incomingSupportMsg}
            onUnreadCleared={() => setUnreadSupportCount(0)}
            onOpenUpgradeStatus={() => {
              setUpgradeMeta({ suggestedPlan: currentPlanId === 'pro' ? 'business' : 'pro', initialTab: 'status' });
              setUpgradeOpen(true);
            }}
            onClose={() => setSupportOpen(false)}
          />
        </Suspense>
      )}

      {profile && inviteOpen && (
        <Suspense fallback={null}>
          <InviteFriendModal
            open={inviteOpen}
            userName={profile.username}
            safeNumber={profile.safeNumber}
            onClose={() => setInviteOpen(false)}
          />
        </Suspense>
      )}

      <AppReadinessGate
        sessionToken={sessionToken ?? undefined}
        isSignedIn={Boolean(profile)}
        forceOpen={setupModalOpen}
        onCloseForced={() => setSetupModalOpen(false)}
      />
      <OfflineIndicator />
    </div>
  );
}
