import { useState } from 'react';
import { ArrowRight, Check, Copy, Link2, Lock, Pencil, UserPlus } from 'lucide-react';
import type { ConversationItem, PublicAppConfig, UserProfile } from '../../shared/types';
import { AVATAR_COLORS, formatSafeNumber, normalizeSafeNumber } from '../../shared/types';
import { Avatar } from './Avatar';

interface RoomEntryProps {
  config: PublicAppConfig;
  userId: string;
  profile: UserProfile | null;
  conversations: ConversationItem[];
  initialTargetNumber?: string;
  onProfileSaved: (profile: UserProfile) => void;
  onOpenChat: (params: {
    roomId: string;
    peerName: string;
    peerNumber: string;
    peerColor: string;
  }) => void;
}

export function RoomEntry({
  config,
  userId,
  profile,
  conversations,
  initialTargetNumber = '',
  onProfileSaved,
  onOpenChat,
}: RoomEntryProps) {
  const [usernameInput, setUsernameInput] = useState(profile?.username ?? '');
  const [editingProfile, setEditingProfile] = useState(false);
  const [targetNumber, setTargetNumber] = useState(formatSafeNumber(initialTargetNumber));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [copiedType, setCopiedType] = useState<'number' | 'link' | null>(null);

  const pickColor = (seed: string) => {
    let hash = 0;
    for (let i = 0; i < seed.length; i++) hash = (hash * 31 + seed.charCodeAt(i)) >>> 0;
    return AVATAR_COLORS[hash % AVATAR_COLORS.length];
  };

  async function handleSaveProfile(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    const clean = usernameInput.trim();
    if (clean.length < 2) {
      setError('Enter a username with at least 2 characters.');
      return;
    }
    setBusy(true);
    try {
      const res = await fetch('/api/profile/register', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          userId,
          username: clean,
          avatarColor: profile?.avatarColor || pickColor(clean),
          preferredNumber: profile?.safeNumber,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error || 'Could not save your profile right now.');
        return;
      }
      const saved = data.profile as UserProfile;
      onProfileSaved(saved);
      setEditingProfile(false);
    } catch {
      setError('Could not connect right now. Please try again.');
    } finally {
      setBusy(false);
    }
  }

  async function handleStartChat(e: React.FormEvent) {
    e.preventDefault();
    if (!profile) return;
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
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ userId: profile.userId, targetNumber: clean }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error || 'Could not start that chat.');
        return;
      }
      setTargetNumber('');
      onOpenChat({
        roomId: data.roomId,
        peerName: data.peer.username,
        peerNumber: data.peer.safeNumber,
        peerColor: data.peer.avatarColor,
      });
    } catch {
      setError('Could not connect right now. Please try again.');
    } finally {
      setBusy(false);
    }
  }

  function copyValue(kind: 'number' | 'link') {
    if (!profile) return;
    const text =
      kind === 'number'
        ? formatSafeNumber(profile.safeNumber)
        : `${window.location.origin}${window.location.pathname}?number=${encodeURIComponent(profile.safeNumber)}`;
    navigator.clipboard?.writeText(text).catch(() => {});
    setCopiedType(kind);
    setTimeout(() => setCopiedType(null), 1800);
  }

  // First time onboarding or editing username
  if (!profile || editingProfile) {
    return (
      <div className="w-full max-w-[390px]">
        <div className="mb-7 text-center">
          <div className="mx-auto mb-4 flex justify-center">
            <div className="flex h-20 w-20 items-center justify-center rounded-full bg-[#0084FF] font-display text-[13px] font-extrabold tracking-tight text-white shadow-sm">
              SafeChat
            </div>
          </div>
          <h1 className="font-display text-2xl font-bold tracking-tight text-[#0F172A] dark:text-white">
            {profile ? 'Edit profile' : 'Create profile'}
          </h1>
          <p className="mt-1.5 text-sm text-[#64748B] dark:text-[#94A3B8]">
            {profile
              ? 'Update your username. Your SafeChat number stays the same.'
              : 'Pick a username to get your private SafeChat number.'}
          </p>
        </div>

        <form onSubmit={handleSaveProfile} className="space-y-4">
          <div>
            <label
              htmlFor="entry-username"
              className="mb-1.5 block text-xs font-medium text-[#475569] dark:text-[#CBD5E1]"
            >
              Username
            </label>
            <input
              id="entry-username"
              type="text"
              maxLength={32}
              value={usernameInput}
              onChange={(e) => setUsernameInput(e.target.value)}
              placeholder="alex"
              autoComplete="off"
              className="min-h-[46px] w-full rounded-xl border border-[#D8DEE8] bg-[#F8FAFC] px-4 py-2.5 text-sm text-[#0F172A] outline-none transition-colors focus:border-[#0084FF] focus:bg-white dark:border-[#242C3A] dark:bg-[#141A24] dark:text-white dark:focus:border-[#60A5FA]"
            />
          </div>

          {error && (
            <p className="text-sm font-medium text-[#DC2626]" role="alert">
              {error}
            </p>
          )}

          <button
            type="submit"
            disabled={busy}
            className="flex min-h-[48px] w-full items-center justify-center gap-2 rounded-xl bg-[#0084FF] px-5 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-[#0073E0] disabled:opacity-50"
          >
            <span>{busy ? 'Saving...' : profile ? 'Save username' : 'Get my number'}</span>
            <ArrowRight className="h-4 w-4" />
          </button>

          {profile && (
            <button
              type="button"
              onClick={() => {
                setUsernameInput(profile.username);
                setEditingProfile(false);
                setError(null);
              }}
              className="min-h-[42px] w-full rounded-xl text-sm font-medium text-[#64748B] hover:text-[#0F172A] dark:text-[#94A3B8] dark:hover:text-white"
            >
              Cancel
            </button>
          )}
        </form>
      </div>
    );
  }

  // Zangi style Home: Profile number card + Start chat by number + Recent chats
  return (
    <div className="w-full max-w-[440px] space-y-5">
      {config.settings.maintenanceMode && (
        <div className="flex items-start gap-2.5 rounded-xl border border-[#D97706]/30 bg-[#D97706]/10 p-3 text-sm text-[#92400E] dark:text-[#FBBF24]">
          <Lock className="mt-0.5 h-4 w-4 shrink-0" />
          <span>SafeChat is paused for a short while.</span>
        </div>
      )}

      {/* Own profile & dedicated SafeChat number */}
      <div className="rounded-2xl border border-[#E2E6EC] bg-[#F8FAFC] p-5 dark:border-[#1E2430] dark:bg-[#111620]">
        <div className="flex items-center justify-between gap-3">
          <div className="flex min-w-0 items-center gap-3">
            <Avatar name={profile.username} color={profile.avatarColor} size="lg" />
            <div className="min-w-0">
              <p className="truncate font-display text-base font-bold text-[#0F172A] dark:text-white">
                {profile.username}
              </p>
              <p className="text-[11px] text-[#64748B] dark:text-[#94A3B8]">My SafeChat number</p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => {
              setUsernameInput(profile.username);
              setEditingProfile(true);
            }}
            className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-[#64748B] transition-colors hover:bg-white hover:text-[#0F172A] dark:text-[#94A3B8] dark:hover:bg-[#1E2430] dark:hover:text-white"
            aria-label="Edit username"
            title="Edit username"
          >
            <Pencil className="h-4 w-4" />
          </button>
        </div>

        <div className="mt-4 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[#E2E6EC] bg-white px-4 py-3 dark:border-[#242C3A] dark:bg-[#0B0E14]">
          <span className="font-mono text-lg font-bold tracking-wider text-[#0F172A] tabular-nums dark:text-white">
            {formatSafeNumber(profile.safeNumber)}
          </span>
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => copyValue('number')}
              className="inline-flex min-h-[34px] items-center gap-1.5 rounded-lg bg-[#F0F2F5] px-2.5 text-xs font-semibold text-[#0F172A] transition-colors hover:bg-[#E4E6EB] dark:bg-[#1A202C] dark:text-white dark:hover:bg-[#252D3D]"
              title="Copy number"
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
              className="inline-flex min-h-[34px] items-center justify-center rounded-lg bg-[#F0F2F5] px-2.5 text-xs font-semibold text-[#0F172A] transition-colors hover:bg-[#E4E6EB] dark:bg-[#1A202C] dark:text-white dark:hover:bg-[#252D3D]"
              title="Copy direct link"
              aria-label="Copy direct link"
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

      {/* Start a 1 on 1 chat by SafeChat number */}
      <form onSubmit={handleStartChat} className="space-y-2.5">
        <label
          htmlFor="target-safe-number"
          className="block text-xs font-medium text-[#475569] dark:text-[#CBD5E1]"
        >
          Message by number
        </label>
        <div className="flex items-center gap-2">
          <input
            id="target-safe-number"
            type="tel"
            inputMode="numeric"
            maxLength={12}
            value={targetNumber}
            onChange={(e) => setTargetNumber(formatSafeNumber(e.target.value))}
            placeholder="742 819 304"
            autoComplete="off"
            className="min-h-[46px] flex-1 rounded-xl border border-[#D8DEE8] bg-[#F8FAFC] px-4 py-2.5 font-mono text-sm tracking-wider text-[#0F172A] outline-none transition-colors placeholder:text-[#94A3B8] focus:border-[#0084FF] focus:bg-white dark:border-[#242C3A] dark:bg-[#141A24] dark:text-white dark:focus:border-[#60A5FA]"
          />
          <button
            type="submit"
            disabled={busy || config.settings.maintenanceMode}
            className="inline-flex min-h-[46px] shrink-0 items-center justify-center gap-1.5 rounded-xl bg-[#0084FF] px-4 text-sm font-semibold text-white transition-colors hover:bg-[#0073E0] disabled:opacity-50"
          >
            <UserPlus className="h-4 w-4" />
            <span>Chat</span>
          </button>
        </div>
        {error && (
          <p className="text-sm font-medium text-[#DC2626]" role="alert">
            {error}
          </p>
        )}
      </form>

      {/* Recent 1 on 1 chats */}
      {conversations.length > 0 && (
        <div className="border-t border-[#E2E6EC] pt-4 dark:border-[#1E2430]">
          <p className="mb-2 text-xs font-medium text-[#64748B] dark:text-[#94A3B8]">Chats</p>
          <ul className="divide-y divide-[#E2E6EC] overflow-hidden rounded-2xl border border-[#E2E6EC] bg-white dark:divide-[#1E2430] dark:border-[#1E2430] dark:bg-[#111620]">
            {conversations.map((item) => (
              <li key={item.roomId}>
                <button
                  type="button"
                  onClick={() =>
                    onOpenChat({
                      roomId: item.roomId,
                      peerName: item.peerName,
                      peerNumber: item.peerNumber,
                      peerColor: item.peerColor,
                    })
                  }
                  className="flex w-full items-center justify-between gap-3 px-4 py-3 text-left transition-colors hover:bg-[#F8FAFC] dark:hover:bg-[#171E2C]"
                >
                  <div className="flex min-w-0 items-center gap-3">
                    <Avatar name={item.peerName} color={item.peerColor} size="md" />
                    <div className="min-w-0">
                      <p className="truncate font-display text-sm font-semibold text-[#0F172A] dark:text-white">
                        {item.peerName}
                      </p>
                      <p className="font-mono text-xs tabular-nums text-[#64748B] dark:text-[#94A3B8]">
                        {formatSafeNumber(item.peerNumber)}
                      </p>
                    </div>
                  </div>
                  <ArrowRight className="h-4 w-4 shrink-0 text-[#94A3B8]" />
                </button>
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}
