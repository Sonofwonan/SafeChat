import { useMemo, useState } from 'react';
import {
  Check,
  Copy,
  Link2,
  Lock,
  LogOut,
  MessageSquarePlus,
  Moon,
  Search,
  Sun,
  UserPlus,
  X,
} from 'lucide-react';
import type {
  ConversationItem,
  PlanId,
  PublicAppConfig,
  UserProfile,
} from '../../shared/types';
import { AVATAR_COLORS, formatSafeNumber, normalizeSafeNumber } from '../../shared/types';
import { formatTime } from '../lib/ws';
import { Avatar } from './Avatar';
import { MessengerClient } from './MessengerClient';

interface ActivePeerInfo {
  name: string;
  number: string;
  color: string;
  avatarUrl?: string;
}

interface WhatsAppShellProps {
  profile: UserProfile;
  sessionToken: string;
  conversations: ConversationItem[];
  activeRoomId: string;
  activePeer: ActivePeerInfo | null;
  initialTargetNumber?: string;
  config: PublicAppConfig;
  dark: boolean;
  onToggleDark: () => void;
  onConfigUpdate: (config: PublicAppConfig) => void;
  onOpenAccount: () => void;
  onSignOut: () => void;
  onOpenChat: (params: {
    roomId: string;
    peerName: string;
    peerNumber: string;
    peerColor: string;
    peerAvatarUrl?: string;
  }) => void;
  onCloseChat: () => void;
  onPlanChange: (planId: PlanId) => void;
  onRequestUpgrade: (suggestedPlan: PlanId, reason?: string) => void;
}

export function WhatsAppShell({
  profile,
  sessionToken,
  conversations,
  activeRoomId,
  activePeer,
  initialTargetNumber = '',
  config,
  dark,
  onToggleDark,
  onConfigUpdate,
  onOpenAccount,
  onSignOut,
  onOpenChat,
  onCloseChat,
  onPlanChange,
  onRequestUpgrade,
}: WhatsAppShellProps) {
  const [searchQuery, setSearchQuery] = useState('');
  const [newChatOpen, setNewChatOpen] = useState(Boolean(initialTargetNumber));
  const [targetNumber, setTargetNumber] = useState(formatSafeNumber(initialTargetNumber));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [copiedType, setCopiedType] = useState<'number' | 'link' | null>(null);

  const hasActiveChat = Boolean(activeRoomId && activePeer);

  const filteredConversations = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const digits = normalizeSafeNumber(searchQuery);
    if (!q && !digits) return conversations;
    return conversations.filter((c) => {
      if (c.peerName.toLowerCase().includes(q)) return true;
      if ((c.lastMessagePreview ?? '').toLowerCase().includes(q)) return true;
      if (digits && normalizeSafeNumber(c.peerNumber).includes(digits)) return true;
      return false;
    });
  }, [conversations, searchQuery]);

  async function handleStartChat(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    if (config.settings.maintenanceMode) {
      setError('SafeChat is paused for a short while.');
      return;
    }
    const clean = normalizeSafeNumber(targetNumber);
    if (clean.length !== 9) {
      setError('Enter a 9 digit SafeChat number.');
      return;
    }
    if (clean === profile.safeNumber) {
      setError('Enter another person’s SafeChat number.');
      return;
    }
    setBusy(true);
    try {
      const res = await fetch('/api/direct/start', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${sessionToken}`,
        },
        body: JSON.stringify({ targetNumber: clean }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error || 'Could not start that chat.');
        return;
      }
      setTargetNumber('');
      setNewChatOpen(false);
      onOpenChat({
        roomId: data.roomId,
        peerName: data.peer.username,
        peerNumber: data.peer.safeNumber,
        peerColor: data.peer.avatarColor,
        peerAvatarUrl: data.peer.avatarUrl || '',
      });
    } catch {
      setError('Could not connect right now. Please try again.');
    } finally {
      setBusy(false);
    }
  }

  function copyValue(kind: 'number' | 'link') {
    const text =
      kind === 'number'
        ? formatSafeNumber(profile.safeNumber)
        : `${window.location.origin}${window.location.pathname}?number=${encodeURIComponent(profile.safeNumber)}`;
    navigator.clipboard?.writeText(text).catch(() => {});
    setCopiedType(kind);
    setTimeout(() => setCopiedType(null), 1800);
  }

  return (
    <div className="flex h-dvh w-full overflow-hidden bg-white dark:bg-[#0B0E14]">
      {/* Left Sidebar: Chat list */}
      <aside
        className={`flex h-full w-full shrink-0 flex-col border-r border-[#E2E6EC] bg-white md:w-[360px] lg:w-[400px] dark:border-[#1E2430] dark:bg-[#0E131B] ${
          hasActiveChat ? 'hidden md:flex' : 'flex'
        }`}
      >
        {/* Compact sidebar header */}
        <header className="flex h-16 shrink-0 items-center justify-between gap-2 border-b border-[#E2E6EC] bg-[#F8FAFC] px-3 dark:border-[#1E2430] dark:bg-[#111620]">
          <div className="flex min-w-0 items-center gap-2.5">
            <button
              type="button"
              onClick={onOpenAccount}
              aria-label="Open account settings"
              title={`${profile.username} · Account settings`}
              className="flex min-h-[44px] min-w-[44px] items-center justify-center rounded-full transition-colors hover:bg-[#E2E8F0]/70 focus:outline-none focus:ring-2 focus:ring-[#0084FF] dark:hover:bg-[#1E2430]"
            >
              <Avatar
                name={profile.username}
                color={profile.avatarColor || AVATAR_COLORS[0]}
                imageUrl={profile.avatarUrl}
                size="md"
              />
            </button>
            <h1 className="truncate font-display text-lg font-bold tracking-tight text-[#0F172A] dark:text-white">
              Chats
            </h1>
          </div>

          <div className="flex shrink-0 items-center gap-0.5">
            <button
              type="button"
              onClick={() => {
                setNewChatOpen((open) => !open);
                setError(null);
              }}
              aria-label="New chat"
              title="New chat"
              className={`flex h-10 w-10 items-center justify-center rounded-full transition-colors ${
                newChatOpen
                  ? 'bg-[#0084FF]/15 text-[#0084FF]'
                  : 'text-[#475569] hover:bg-[#E2E8F0]/70 hover:text-[#0F172A] dark:text-[#94A3B8] dark:hover:bg-[#1E2430] dark:hover:text-white'
              }`}
            >
              <MessageSquarePlus className="h-5 w-5" />
            </button>
            <button
              type="button"
              onClick={onToggleDark}
              aria-label={dark ? 'Switch to light mode' : 'Switch to dark mode'}
              title={dark ? 'Light mode' : 'Dark mode'}
              className="flex h-10 w-10 items-center justify-center rounded-full text-[#475569] transition-colors hover:bg-[#E2E8F0]/70 hover:text-[#0F172A] dark:text-[#94A3B8] dark:hover:bg-[#1E2430] dark:hover:text-white"
            >
              {dark ? <Sun className="h-4.5 w-4.5" /> : <Moon className="h-4.5 w-4.5" />}
            </button>
            <button
              type="button"
              onClick={onSignOut}
              aria-label="Sign out"
              title="Sign out"
              className="flex h-10 w-10 items-center justify-center rounded-full text-[#475569] transition-colors hover:bg-[#FEE2E2] hover:text-[#DC2626] dark:text-[#94A3B8] dark:hover:bg-[#2B171A] dark:hover:text-[#F87171]"
            >
              <LogOut className="h-4.5 w-4.5" />
            </button>
          </div>
        </header>

        {/* Maintenance notice */}
        {config.settings.maintenanceMode && (
          <div className="flex items-center gap-2 border-b border-[#D97706]/30 bg-[#D97706]/10 px-4 py-2 text-xs font-medium text-[#92400E] dark:text-[#FBBF24]">
            <Lock className="h-3.5 w-3.5 shrink-0" />
            <span>SafeChat is paused for a short while.</span>
          </div>
        )}

        {/* Search bar */}
        <div className="shrink-0 border-b border-[#F1F5F9] px-3 py-2.5 dark:border-[#1A202C]">
          <div className="relative flex items-center">
            <Search className="pointer-events-none absolute left-3 h-4 w-4 text-[#64748B] dark:text-[#94A3B8]" />
            <input
              type="search"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search chats or number"
              aria-label="Search chats or number"
              className="min-h-[40px] w-full rounded-xl bg-[#F1F5F9] pl-9 pr-9 text-sm text-[#0F172A] outline-none transition-colors placeholder:text-[#64748B] focus:bg-[#E8EEF5] dark:bg-[#141A24] dark:text-white dark:placeholder:text-[#64748B] dark:focus:bg-[#1A2230]"
            />
            {searchQuery && (
              <button
                type="button"
                onClick={() => setSearchQuery('')}
                aria-label="Clear search"
                className="absolute right-2 flex h-7 w-7 items-center justify-center rounded-full text-[#64748B] hover:bg-black/5 hover:text-[#0F172A] dark:text-[#94A3B8] dark:hover:bg-white/10"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            )}
          </div>
        </div>

        {/* Toggleable New Chat drawer */}
        {newChatOpen && (
          <div className="shrink-0 border-b border-[#E2E6EC] bg-[#F8FAFC] px-3.5 py-3 dark:border-[#1E2430] dark:bg-[#111620]">
            <div className="mb-2 flex items-center justify-between">
              <span className="text-xs font-semibold text-[#0F172A] dark:text-white">
                Start a new chat
              </span>
              <button
                type="button"
                onClick={() => {
                  setNewChatOpen(false);
                  setError(null);
                }}
                aria-label="Close new chat"
                className="flex h-7 w-7 items-center justify-center rounded-full text-[#64748B] hover:bg-[#E2E8F0] hover:text-[#0F172A] dark:text-[#94A3B8] dark:hover:bg-[#1E2430] dark:hover:text-white"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <form onSubmit={handleStartChat} className="space-y-2">
              <div className="flex items-center gap-2">
                <input
                  type="tel"
                  inputMode="numeric"
                  maxLength={12}
                  value={targetNumber}
                  onChange={(e) => setTargetNumber(formatSafeNumber(e.target.value))}
                  placeholder="Enter 9 digit SafeChat number"
                  autoFocus
                  autoComplete="off"
                  className="min-h-[42px] flex-1 rounded-xl border border-[#D8DEE8] bg-white px-3 py-2 font-mono text-sm tracking-wider text-[#0F172A] outline-none transition-colors placeholder:font-sans placeholder:tracking-normal placeholder:text-[#94A3B8] focus:border-[#0084FF] dark:border-[#242C3A] dark:bg-[#0B0E14] dark:text-white"
                />
                <button
                  type="submit"
                  disabled={busy || config.settings.maintenanceMode}
                  className="inline-flex min-h-[42px] shrink-0 items-center justify-center gap-1.5 rounded-xl bg-[#0084FF] px-3.5 text-sm font-semibold text-white transition-colors hover:bg-[#0073E0] disabled:opacity-50"
                >
                  <UserPlus className="h-4 w-4" />
                  <span>{busy ? '...' : 'Chat'}</span>
                </button>
              </div>
              {error && (
                <p className="text-xs font-medium text-[#DC2626]" role="alert">
                  {error}
                </p>
              )}
            </form>
            <div className="mt-2.5 flex items-center justify-between gap-2 border-t border-[#E2E6EC] pt-2.5 text-xs text-[#64748B] dark:border-[#1E2430] dark:text-[#94A3B8]">
              <span className="truncate">
                Your number:{' '}
                <strong className="font-mono font-semibold tabular-nums text-[#0F172A] dark:text-white">
                  {formatSafeNumber(profile.safeNumber)}
                </strong>
              </span>
              <div className="flex shrink-0 items-center gap-1">
                <button
                  type="button"
                  onClick={() => copyValue('number')}
                  className="inline-flex min-h-[28px] items-center gap-1 rounded-md px-2 text-xs font-medium text-[#0084FF] transition-colors hover:bg-[#0084FF]/10"
                >
                  {copiedType === 'number' ? (
                    <Check className="h-3.5 w-3.5 text-[#16A34A]" />
                  ) : (
                    <Copy className="h-3.5 w-3.5" />
                  )}
                  <span>{copiedType === 'number' ? 'Copied' : 'Copy'}</span>
                </button>
                <button
                  type="button"
                  onClick={() => copyValue('link')}
                  aria-label="Copy invite link"
                  title="Copy invite link"
                  className="inline-flex h-7 w-7 items-center justify-center rounded-md text-[#64748B] transition-colors hover:bg-[#E2E8F0] hover:text-[#0F172A] dark:text-[#94A3B8] dark:hover:bg-[#1E2430] dark:hover:text-white"
                >
                  {copiedType === 'link' ? (
                    <Check className="h-3.5 w-3.5 text-[#16A34A]" />
                  ) : (
                    <Link2 className="h-3.5 w-3.5" />
                  )}
                </button>
              </div>
            </div>
          </div>
        )}

        {/* Full-height scrollable conversation list */}
        <div className="safechat-scroll flex-1 overflow-y-auto">
          {filteredConversations.length === 0 ? (
            <div className="flex h-full flex-col items-center justify-center px-8 py-12 text-center">
              {conversations.length === 0 ? (
                <>
                  <p className="font-display text-sm font-semibold text-[#0F172A] dark:text-white">
                    No conversations yet
                  </p>
                  <p className="mt-1 text-xs leading-relaxed text-[#64748B] dark:text-[#94A3B8]">
                    Start a private chat with someone’s 9 digit SafeChat number.
                  </p>
                  <button
                    type="button"
                    onClick={() => {
                      setNewChatOpen(true);
                      setError(null);
                    }}
                    className="mt-4 inline-flex min-h-[42px] items-center gap-2 rounded-xl bg-[#0084FF] px-4 text-sm font-semibold text-white transition-colors hover:bg-[#0073E0]"
                  >
                    <MessageSquarePlus className="h-4 w-4" />
                    <span>New chat</span>
                  </button>
                </>
              ) : (
                <p className="text-sm text-[#64748B] dark:text-[#94A3B8]">
                  No chats match “{searchQuery}”.
                </p>
              )}
            </div>
          ) : (
            <ul>
              {filteredConversations.map((item) => {
                const isSelected = item.roomId === activeRoomId && hasActiveChat;
                return (
                  <li key={item.roomId}>
                    <button
                      type="button"
                      onClick={() =>
                        onOpenChat({
                          roomId: item.roomId,
                          peerName: item.peerName,
                          peerNumber: item.peerNumber,
                          peerColor: item.peerColor,
                          peerAvatarUrl: item.peerAvatarUrl,
                        })
                      }
                      className={`flex h-[72px] w-full items-center gap-3 px-3.5 text-left transition-colors ${
                        isSelected
                          ? 'bg-[#EFF6FF] dark:bg-[#172133]'
                          : 'hover:bg-[#F8FAFC] dark:hover:bg-[#141A24]'
                      }`}
                    >
                      <Avatar
                        name={item.peerName}
                        color={item.peerColor}
                        imageUrl={item.peerAvatarUrl}
                        size="lg"
                      />
                      <div className="flex h-full min-w-0 flex-1 flex-col justify-center border-b border-[#F1F5F9] dark:border-[#1A202C]">
                        <div className="flex items-baseline justify-between gap-2">
                          <p className="truncate font-display text-[15px] font-semibold text-[#0F172A] dark:text-white">
                            {item.peerName}
                          </p>
                          {item.lastMessageAt ? (
                            <span
                              className={`shrink-0 text-[11px] tabular-nums ${
                                isSelected
                                  ? 'font-medium text-[#0084FF]'
                                  : 'text-[#64748B] dark:text-[#94A3B8]'
                              }`}
                            >
                              {formatTime(item.lastMessageAt)}
                            </span>
                          ) : null}
                        </div>
                        <p className="mt-0.5 truncate text-[13px] text-[#64748B] dark:text-[#94A3B8]">
                          {item.lastMessagePreview || formatSafeNumber(item.peerNumber)}
                        </p>
                      </div>
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
        </div>
      </aside>

      {/* Right Pane: Active chat or calm welcome screen */}
      <section
        className={`flex min-w-0 flex-1 flex-col bg-[#F8FAFC] dark:bg-[#0B0E14] ${
          hasActiveChat ? 'flex' : 'hidden md:flex'
        }`}
      >
        {hasActiveChat && activePeer ? (
          <MessengerClient
            key={activeRoomId}
            roomId={activeRoomId}
            userId={profile.userId}
            userName={profile.username}
            avatarColor={profile.avatarColor || AVATAR_COLORS[0]}
            sessionToken={sessionToken}
            peerName={activePeer.name}
            peerNumber={activePeer.number}
            peerColor={activePeer.color}
            peerAvatarUrl={activePeer.avatarUrl}
            config={config}
            dark={dark}
            onToggleDark={onToggleDark}
            onConfigUpdate={onConfigUpdate}
            onLeave={onCloseChat}
            onPlanChange={onPlanChange}
            onRequestUpgrade={onRequestUpgrade}
          />
        ) : null}
      </section>
    </div>
  );
}
