import { useEffect, useState } from 'react';
import { Moon, Sun } from 'lucide-react';
import type { PlanId, PublicAppConfig } from '../shared/types';
import { AVATAR_COLORS, THEME_PRESETS } from '../shared/types';
import { makeClientId } from './lib/ws';
import { RoomEntry } from './components/RoomEntry';
import { MessengerClient } from './components/MessengerClient';
import { UpgradeModal } from './components/UpgradeModal';
import { AdminAuth } from './components/AdminAuth';
import { AdminConsole } from './components/AdminConsole';

const FALLBACK_CONFIG: PublicAppConfig = {
  plans: [
    {
      id: 'free',
      name: 'Free',
      tagline: 'For casual 1-on-1 texting',
      priceMonthly: 0,
      dailyMessageLimit: 40,
      rateLimitMultiplier: 1,
      maxRoomSize: 2,
      allowImages: false,
      allowCustomThemes: false,
      allowReactions: true,
      allowDualPhone: false,
    },
    {
      id: 'pro',
      name: 'Pro',
      tagline: 'For power chatters & creators',
      priceMonthly: 9,
      dailyMessageLimit: 500,
      rateLimitMultiplier: 2,
      maxRoomSize: 8,
      allowImages: true,
      allowCustomThemes: true,
      allowReactions: true,
      allowDualPhone: false,
    },
    {
      id: 'business',
      name: 'Business',
      tagline: 'For teams & high-volume rooms',
      priceMonthly: 29,
      dailyMessageLimit: 0,
      rateLimitMultiplier: 4,
      maxRoomSize: 50,
      allowImages: true,
      allowCustomThemes: true,
      allowReactions: true,
      allowDualPhone: false,
    },
  ],
  paymentMethods: [],
  themes: THEME_PRESETS,
  settings: {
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
    upgradeHeadline: 'Upgrade your SafeChat experience',
    upgradeSubtitle: 'Pay once to unlock photo sharing, custom themes, higher limits — and let the other person reply freely in your room.',
    welcomeNotice: 'Messages are private to your room code and synced live over WebSockets.',
  },
  rateLimits: {
    windowSeconds: 5,
    maxMessagesPerWindow: 5,
    slowModeSeconds: 0,
    maxMessageLength: 1000,
    maxImageKB: 500,
    maxMembersPerRoom: 10,
  },
  broadcast: null,
};

function getPersistentUserId(): string {
  try {
    const existing = localStorage.getItem('safechat_user_id');
    if (existing && existing.length >= 4) return existing;
    const created = makeClientId('usr');
    localStorage.setItem('safechat_user_id', created);
    return created;
  } catch {
    return makeClientId('usr');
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
    <div className="flex min-h-screen flex-col bg-[#F5F6F8] text-[#1C1E21] dark:bg-[#0B0D10] dark:text-[#F0F2F5]">
      <header className="sticky top-0 z-40 flex h-14 shrink-0 items-center justify-between border-b border-[#E4E6EB] bg-white px-4 lg:px-6 dark:border-[#2A2E35] dark:bg-[#111318]">
        <span className="font-display text-lg font-extrabold tracking-tight text-[#0084FF]">
          SafeChat
        </span>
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
  const [isAdminRoute, setIsAdminRoute] = useState<boolean>(() => window.location.hash === '#admin');
  const [inRoom, setInRoom] = useState(false);

  // User identity & active room
  const [userId] = useState<string>(() => getPersistentUserId());
  const [userName, setUserName] = useState('');
  const [avatarColor, setAvatarColor] = useState(AVATAR_COLORS[0]);
  const [roomId, setRoomId] = useState<string>(() => {
    const params = new URLSearchParams(window.location.search);
    return (params.get('room') ?? '').toUpperCase().replace(/[^A-Z0-9-]/g, '').slice(0, 12);
  });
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

  useEffect(() => {
    loadPublicConfig();
    const onHash = () => setIsAdminRoute(window.location.hash === '#admin');
    window.addEventListener('hashchange', onHash);
    return () => window.removeEventListener('hashchange', onHash);
  }, []);

  function exitAdminRoute() {
    history.replaceState(null, '', window.location.pathname + window.location.search);
    setIsAdminRoute(false);
  }

  function handleJoinRoom(params: { name: string; roomId: string; avatarColor: string }) {
    setUserName(params.name);
    setRoomId(params.roomId);
    setAvatarColor(params.avatarColor);
    const nextUrl = `${window.location.pathname}?room=${encodeURIComponent(params.roomId)}`;
    history.replaceState(null, '', nextUrl);
    setInRoom(true);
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

  // Pure Messenger Client UI
  return (
    <div className="flex min-h-screen flex-col bg-[#F5F6F8] text-[#1C1E21] dark:bg-[#0B0D10] dark:text-[#F0F2F5]">
      {inRoom && roomId ? (
        <div className="h-screen w-full">
          <MessengerClient
            roomId={roomId}
            userId={userId}
            userName={userName || 'Guest'}
            avatarColor={avatarColor}
            config={config}
            dark={dark}
            onToggleDark={() => setDark((d) => !d)}
            onConfigUpdate={setConfig}
            onLeave={() => setInRoom(false)}
            onPlanChange={setCurrentPlanId}
            onRequestUpgrade={(suggestedPlan, reason) => {
              setUpgradeMeta({ suggestedPlan, reason });
              setUpgradeOpen(true);
            }}
          />
        </div>
      ) : (
        <>
          <header className="sticky top-0 z-40 flex h-14 shrink-0 items-center justify-between border-b border-[#E4E6EB] bg-white px-4 lg:px-6 dark:border-[#2A2E35] dark:bg-[#111318]">
            <span className="font-display text-lg font-extrabold tracking-tight text-[#0084FF]">
              SafeChat
            </span>
            <button
              type="button"
              onClick={() => setDark((d) => !d)}
              className="flex h-10 w-10 items-center justify-center rounded-full text-[#65676B] transition-colors hover:bg-[#F0F2F5] hover:text-[#1C1E21] dark:text-[#A0A6AE] dark:hover:bg-[#23272F] dark:hover:text-white"
              aria-label={dark ? 'Switch to light mode' : 'Switch to dark mode'}
              title={dark ? 'Light mode' : 'Dark mode'}
            >
              {dark ? <Sun className="h-4.5 w-4.5" /> : <Moon className="h-4.5 w-4.5" />}
            </button>
          </header>

          <main className="flex flex-1 items-center">
            <RoomEntry
              config={config}
              initialRoomCode={roomId}
              onJoinRoom={handleJoinRoom}
              onOpenPlans={() => {
                setUpgradeMeta({ suggestedPlan: 'pro' });
                setUpgradeOpen(true);
              }}
            />
          </main>
        </>
      )}

      <UpgradeModal
        open={upgradeOpen}
        config={config}
        currentPlanId={currentPlanId}
        suggestedPlanId={upgradeMeta.suggestedPlan}
        userId={userId}
        userName={userName || 'Guest'}
        roomId={roomId}
        reason={upgradeMeta.reason}
        onClose={() => setUpgradeOpen(false)}
      />
    </div>
  );
}
