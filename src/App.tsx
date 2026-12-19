import { useEffect, useState } from 'react';
import { Moon, Sun } from 'lucide-react';
import type { ConversationItem, ConversationKind, GeoLocationInfo, PlanId, PublicAppConfig, UserProfile } from '../shared/types';
import { DEFAULT_GEO_INFO, THEME_PRESETS, normalizeSafeNumber } from '../shared/types';
import { HomePage } from './components/HomePage';
import { RoomEntry } from './components/RoomEntry';
import { WhatsAppShell } from './components/WhatsAppShell';
import { UpgradeModal } from './components/UpgradeModal';
import { AccountModal } from './components/AccountModal';
import { AdminAuth } from './components/AdminAuth';
import { AdminConsole } from './components/AdminConsole';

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
    {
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
  const [adminToken, setAdminToken] = useState<string | null>(null);

  async function handleSignOut() {
    if (adminToken) {
      fetch('/api/admin/auth/logout', {
        method: 'POST',
        headers: { Authorization: `Bearer ${adminToken}` },
      }).catch(() => {});
    }
    setAdminToken(null);
  }

  return (
    <div className="flex min-h-dvh w-full flex-col bg-[#F5F6F8] text-[#1C1E21] dark:bg-[#0B0D10] dark:text-[#F0F2F5]">
      <header className="sticky top-0 z-40 flex h-14 shrink-0 items-center justify-between border-b border-[#E4E6EB] bg-white px-4 lg:px-6 dark:border-[#2A2E35] dark:bg-[#111318]">
        <div className="flex items-center gap-2.5">
          <img
            src="/src/assets/images/safechat_logo_1797715603791.jpg"
            alt="SafeChat logo"
            referrerPolicy="no-referrer"
            className="h-8 w-8 rounded-[9px] object-cover shadow-xs"
          />
          <span className="font-display text-lg font-extrabold tracking-tight text-[#0084FF]">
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
        {adminToken ? (
          <AdminConsole
            token={adminToken}
            onSignOut={handleSignOut}
            onBackToChat={onExit}
            onConfigChanged={onConfigChanged}
          />
        ) : (
          <AdminAuth onAuthenticated={setAdminToken} onBack={onExit} />
        )}
      </div>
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

  // Authenticated session stored strictly in React memory (never persisted in localStorage)
  const [sessionToken, setSessionToken] = useState<string | null>(null);
  const [profile, setProfile] = useState<UserProfile | null>(null);
  const [showReveal, setShowReveal] = useState(false);
  const [lastSafeNumber, setLastSafeNumber] = useState<string>(() => loadLastSafeNumber());
  const [conversations, setConversations] = useState<ConversationItem[]>([]);
  const [accountOpen, setAccountOpen] = useState(false);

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
    return normalizeSafeNumber(params.get('number') ?? '');
  });
  const [pendingInviteToken, setPendingInviteToken] = useState<string>(() => {
    const params = new URLSearchParams(window.location.search);
    return (params.get('invite') ?? '').trim().slice(0, 64);
  });
  const [roomId, setRoomId] = useState<string>('');
  const [currentPlanId, setCurrentPlanId] = useState<PlanId>('free');

  // Upgrade modal state
  const [upgradeOpen, setUpgradeOpen] = useState(false);
  const [upgradeMeta, setUpgradeMeta] = useState<{
    suggestedPlan: PlanId;
    reason?: string;
  }>({ suggestedPlan: 'pro' });

  // Sync Tailwind v4 dark mode class on <html>
  useEffect(() => {
    const root = document.documentElement;
    if (dark) root.classList.add('dark');
    else root.classList.remove('dark');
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

  function refreshConversations(token: string) {
    fetch('/api/account/conversations', {
      headers: { Authorization: `Bearer ${token}` },
    })
      .then((r) => (r.ok ? r.json() : null))
      .then((data) => {
        if (Array.isArray(data?.conversations)) {
          setConversations(data.conversations as ConversationItem[]);
        }
      })
      .catch(() => {});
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
    const onHash = () => setIsAdminRoute(window.location.hash === '#admin');
    window.addEventListener('hashchange', onHash);
    // Clean up any legacy sensitive keys from older builds
    try {
      localStorage.removeItem('safechat_profile');
      localStorage.removeItem('safechat_conversations');
    } catch {
      // ignore storage errors
    }
    return () => window.removeEventListener('hashchange', onHash);
  }, []);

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
    setProfile(payload.profile);
    setSessionToken(payload.token);
    setConversations(payload.conversations);
    setShowReveal(payload.isNewAccount);
    setLastSafeNumber(payload.profile.safeNumber);
    try {
      // Store only the non-sensitive 9-digit SafeChat number to prefill Sign In
      localStorage.setItem('safechat_last_number', payload.profile.safeNumber);
    } catch {
      // ignore storage errors
    }
  }

  function handleSignOut() {
    if (sessionToken) {
      fetch('/api/account/logout', {
        method: 'POST',
        headers: { Authorization: `Bearer ${sessionToken}` },
      }).catch(() => {});
    }
    setAccountOpen(false);
    setShowReveal(false);
    setActivePeer(null);
    setRoomId('');
    setSessionToken(null);
    setProfile(null);
    setConversations([]);
    setCurrentPlanId('free');
    setUnauthView('home');
    history.replaceState(null, '', window.location.pathname);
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
    <div className="flex min-h-dvh w-full flex-col bg-[#F5F6F8] text-[#1C1E21] dark:bg-[#0B0D10] dark:text-[#F0F2F5]">
      {profile && sessionToken && !showReveal ? (
        <WhatsAppShell
          profile={profile}
          sessionToken={sessionToken}
          conversations={conversations}
          activeRoomId={roomId}
          activePeer={activePeer}
          initialTargetNumber={initialTargetNumber}
          pendingInviteToken={pendingInviteToken}
          onClearPendingInvite={handleClearPendingInvite}
          onRefreshConversations={() => refreshConversations(sessionToken)}
          config={config}
          dark={dark}
          onToggleDark={() => setDark((d) => !d)}
          onConfigUpdate={setConfig}
          onOpenAccount={() => setAccountOpen(true)}
          onSignOut={handleSignOut}
          onOpenChat={handleOpenChat}
          onCloseChat={handleCloseChat}
          onPlanChange={setCurrentPlanId}
          onRequestUpgrade={(suggestedPlan, reason) => {
            setUpgradeMeta({ suggestedPlan, reason });
            setUpgradeOpen(true);
          }}
        />
      ) : !showReveal && unauthView === 'home' ? (
        <HomePage
          dark={dark}
          initialTargetNumber={initialTargetNumber}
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
              className="flex items-center gap-2.5 rounded-lg focus:outline-none focus-visible:ring-2 focus-visible:ring-[#0084FF]"
            >
              <img
                src="/src/assets/images/safechat_logo_1797715603791.jpg"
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

          <main className="flex flex-1 items-center justify-center px-4 pb-12 pt-2 sm:px-6">
            <RoomEntry
              key={authEntryMode}
              profile={profile}
              sessionToken={sessionToken}
              initialAuthMode={authEntryMode}
              lastSafeNumber={lastSafeNumber}
              geo={geo}
              showReveal={showReveal}
              onGoHome={() => {
                setUnauthView('home');
                window.scrollTo({ top: 0, behavior: 'auto' });
              }}
              onAuthenticated={handleAuthenticated}
              onFinishReveal={() => setShowReveal(false)}
            />
          </main>
        </div>
      )}

      {profile && sessionToken && (
        <AccountModal
          open={accountOpen}
          profile={profile}
          sessionToken={sessionToken}
          onClose={() => setAccountOpen(false)}
          onProfileUpdated={(updated) => setProfile(updated)}
          onSignOut={handleSignOut}
        />
      )}

      <UpgradeModal
        open={upgradeOpen}
        config={config}
        geo={geo}
        currentPlanId={currentPlanId}
        suggestedPlanId={upgradeMeta.suggestedPlan}
        userId={profile?.userId || ''}
        userName={profile?.username || 'Guest'}
        roomId={roomId}
        reason={upgradeMeta.reason}
        onClose={() => setUpgradeOpen(false)}
      />
    </div>
  );
}
