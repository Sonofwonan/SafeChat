import { useEffect, useState } from 'react';
import { Moon, Sun } from 'lucide-react';
import type { ConversationItem, PlanId, PublicAppConfig, UserProfile } from '../shared/types';
import { AVATAR_COLORS, THEME_PRESETS, normalizeSafeNumber } from '../shared/types';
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
  },
  rateLimits: {
    windowSeconds: 5,
    maxMessagesPerWindow: 5,
    slowModeSeconds: 0,
    maxMessageLength: 1000,
    maxImageKB: 500,
    maxMembersPerRoom: 2,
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

function loadStoredProfile(): UserProfile | null {
  try {
    const raw = localStorage.getItem('safechat_profile');
    if (!raw) return null;
    const parsed = JSON.parse(raw) as UserProfile;
    if (parsed && parsed.userId && parsed.username && parsed.safeNumber) return parsed;
    return null;
  } catch {
    return null;
  }
}

function loadStoredConversations(): ConversationItem[] {
  try {
    const raw = localStorage.getItem('safechat_conversations');
    if (!raw) return [];
    const parsed = JSON.parse(raw) as ConversationItem[];
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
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

  // User profile, dedicated number & active 1 on 1 chat
  const [userId] = useState<string>(() => getPersistentUserId());
  const [profile, setProfile] = useState<UserProfile | null>(() => loadStoredProfile());
  const [conversations, setConversations] = useState<ConversationItem[]>(() => loadStoredConversations());
  const [activePeer, setActivePeer] = useState<{
    name: string;
    number: string;
    color: string;
  } | null>(null);
  const [initialTargetNumber] = useState<string>(() => {
    const params = new URLSearchParams(window.location.search);
    return normalizeSafeNumber(params.get('number') ?? '');
  });
  const [roomId, setRoomId] = useState<string>(() => {
    const params = new URLSearchParams(window.location.search);
    return (params.get('room') ?? '').toUpperCase().replace(/[^A-Z0-9-]/g, '').slice(0, 24);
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

  // Re-sync existing profile with server so the user's SafeChat number stays reachable
  useEffect(() => {
    if (!profile) return;
    fetch('/api/profile/register', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        userId: profile.userId,
        username: profile.username,
        avatarColor: profile.avatarColor,
        preferredNumber: profile.safeNumber,
      }),
    })
      .then((r) => (r.ok ? r.json() : null))
      .then((data) => {
        if (data?.profile) {
          const synced = data.profile as UserProfile;
          setProfile(synced);
          try {
            localStorage.setItem('safechat_profile', JSON.stringify(synced));
          } catch {
            // ignore storage errors
          }
        }
      })
      .catch(() => {});
  }, []);

  function exitAdminRoute() {
    history.replaceState(null, '', window.location.pathname + window.location.search);
    setIsAdminRoute(false);
  }

  function handleProfileSaved(saved: UserProfile) {
    setProfile(saved);
    try {
      localStorage.setItem('safechat_profile', JSON.stringify(saved));
    } catch {
      // ignore storage errors
    }
  }

  function handleOpenChat(params: {
    roomId: string;
    peerName: string;
    peerNumber: string;
    peerColor: string;
  }) {
    setRoomId(params.roomId);
    setActivePeer({ name: params.peerName, number: params.peerNumber, color: params.peerColor });
    setConversations((prev) => {
      const next: ConversationItem[] = [
        {
          peerNumber: params.peerNumber,
          peerName: params.peerName,
          peerColor: params.peerColor,
          roomId: params.roomId,
          lastOpenedAt: Date.now(),
        },
        ...prev.filter((c) => c.roomId !== params.roomId),
      ].slice(0, 20);
      try {
        localStorage.setItem('safechat_conversations', JSON.stringify(next));
      } catch {
        // ignore storage errors
      }
      return next;
    });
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
            userId={profile?.userId || userId}
            userName={profile?.username || 'Guest'}
            avatarColor={profile?.avatarColor || AVATAR_COLORS[0]}
            peerName={activePeer?.name}
            peerNumber={activePeer?.number}
            peerColor={activePeer?.color}
            config={config}
            dark={dark}
            onToggleDark={() => setDark((d) => !d)}
            onConfigUpdate={setConfig}
            onLeave={() => {
              setInRoom(false);
              history.replaceState(null, '', window.location.pathname);
            }}
            onPlanChange={setCurrentPlanId}
            onRequestUpgrade={(suggestedPlan, reason) => {
              setUpgradeMeta({ suggestedPlan, reason });
              setUpgradeOpen(true);
            }}
          />
        </div>
      ) : (
        <div className="flex min-h-screen flex-col bg-white dark:bg-[#0B0E14]">
          <header className="flex h-16 shrink-0 items-center justify-between px-5 sm:px-8">
            <span className="font-display text-lg font-extrabold tracking-tight text-[#0F172A] dark:text-white">
              SafeChat
            </span>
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
              config={config}
              userId={userId}
              profile={profile}
              conversations={conversations}
              initialTargetNumber={initialTargetNumber}
              onProfileSaved={handleProfileSaved}
              onOpenChat={handleOpenChat}
            />
          </main>
        </div>
      )}

      <UpgradeModal
        open={upgradeOpen}
        config={config}
        currentPlanId={currentPlanId}
        suggestedPlanId={upgradeMeta.suggestedPlan}
        userId={profile?.userId || userId}
        userName={profile?.username || 'Guest'}
        roomId={roomId}
        reason={upgradeMeta.reason}
        onClose={() => setUpgradeOpen(false)}
      />
    </div>
  );
}
