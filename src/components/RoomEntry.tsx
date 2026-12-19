import { useState } from 'react';
import { ArrowRight, Copy, Check, MessageCircle, Lock } from 'lucide-react';
import type { PublicAppConfig } from '../../shared/types';
import { AVATAR_COLORS } from '../../shared/types';
import { Avatar } from './Avatar';

interface RoomEntryProps {
  config: PublicAppConfig;
  initialRoomCode?: string;
  onJoinRoom: (params: { name: string; roomId: string; avatarColor: string }) => void;
  onOpenPlans: () => void;
}

export function RoomEntry({
  config,
  initialRoomCode = '',
  onJoinRoom,
  onOpenPlans,
}: RoomEntryProps) {
  const [name, setName] = useState('');
  const [roomCode, setRoomCode] = useState(initialRoomCode);
  const [avatarColor, setAvatarColor] = useState(AVATAR_COLORS[0]);
  const [creating, setCreating] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [copiedCode, setCopiedCode] = useState(false);

  async function handleCreateNew() {
    setError(null);
    if (!name.trim()) {
      setError('Enter your display name first.');
      return;
    }
    if (config.settings.maintenanceMode) {
      setError('SafeChat is currently under maintenance. Please check back soon.');
      return;
    }
    setCreating(true);
    try {
      const res = await fetch('/api/rooms/generate', { method: 'POST' });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error || 'Could not create a room right now.');
        return;
      }
      onJoinRoom({ name: name.trim(), roomId: data.roomId, avatarColor });
    } catch {
      setError('Unable to reach server. Please try again.');
    } finally {
      setCreating(false);
    }
  }

  function handleJoin(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    if (!name.trim()) {
      setError('Enter your display name to join.');
      return;
    }
    const cleanCode = roomCode.trim().toUpperCase().replace(/[^A-Z0-9-]/g, '');
    if (!cleanCode) {
      setError('Enter a room code or click Create New Room.');
      return;
    }
    onJoinRoom({ name: name.trim(), roomId: cleanCode, avatarColor });
  }

  function handleCopyLink() {
    const clean = roomCode.trim().toUpperCase();
    if (!clean) return;
    const url = `${window.location.origin}${window.location.pathname}?room=${encodeURIComponent(clean)}`;
    navigator.clipboard?.writeText(url).catch(() => {});
    setCopiedCode(true);
    setTimeout(() => setCopiedCode(false), 1800);
  }

  return (
    <div className="mx-auto grid w-full max-w-6xl grid-cols-1 items-stretch gap-8 px-4 py-8 lg:grid-cols-12 lg:px-8 lg:py-12">
      {/* Left: Crisp Messenger Introduction & Interactive Preview */}
      <div className="flex flex-col justify-between gap-8 lg:col-span-7">
        <div>
          <h1 className="max-w-xl text-balance font-display text-4xl font-bold tracking-tight text-[#1C1E21] sm:text-5xl dark:text-white">
            Text live in private Messenger rooms.
          </h1>
          <p className="mt-4 max-w-lg text-base leading-relaxed text-[#65676B] dark:text-[#A0A6AE]">
            {config.settings.welcomeNotice}
          </p>

          <div className="mt-6 flex flex-wrap items-center gap-x-5 gap-y-2 text-sm text-[#65676B] dark:text-[#A0A6AE]">
            <span>Real-time WebSockets</span>
            <span aria-hidden="true">·</span>
            <span>Typing &amp; seen receipts</span>
            <span aria-hidden="true">·</span>
            <span>Rate-limited &amp; moderated</span>
          </div>
        </div>

        {/* Authentic Miniature Conversation Showcase */}
        <div className="rounded-3xl border border-[#E4E6EB] bg-white p-5 shadow-sm dark:border-[#2A2E35] dark:bg-[#14171D]">
          <div className="flex items-center justify-between border-b border-[#E4E6EB] pb-3.5 dark:border-[#2A2E35]">
            <div className="flex items-center gap-3">
              <Avatar name="Maya Lin" color="#7C3AED" size="md" online showPresence />
              <div>
                <p className="font-display text-sm font-semibold text-[#1C1E21] dark:text-white">Maya Lin</p>
                <p className="text-xs text-[#65676B] dark:text-[#A0A6AE]">Active now · Room SAFE42</p>
              </div>
            </div>
            <MessageCircle className="h-5 w-5 text-[#0084FF]" />
          </div>

          <div className="mt-4 space-y-1.5">
            <div className="flex items-end gap-2">
              <Avatar name="Maya Lin" color="#7C3AED" size="sm" />
              <div className="max-w-[76%] rounded-2xl rounded-bl-sm bg-[#F0F2F5] px-3.5 py-2 text-sm text-[#1C1E21] dark:bg-[#23272F] dark:text-[#F0F2F5]">
                Hey! Just opened a private room link.
              </div>
            </div>
            <div className="flex justify-end">
              <div className="max-w-[76%] rounded-2xl rounded-br-sm bg-[#0084FF] px-3.5 py-2 text-sm text-white">
                Joined right away — messages arrive instantly!
              </div>
            </div>
            <div className="flex justify-end">
              <div className="flex items-center gap-1.5 pr-1 text-[11px] text-[#65676B] dark:text-[#A0A6AE]">
                <span>Seen</span>
                <Avatar name="Maya Lin" color="#7C3AED" size="xs" />
              </div>
            </div>
          </div>

          <div className="mt-4 flex flex-wrap items-center justify-between gap-3 border-t border-[#E4E6EB] pt-3.5 text-xs text-[#65676B] dark:border-[#2A2E35] dark:text-[#A0A6AE]">
            <span className="tabular-nums">
              Current global limit: {config.rateLimits.maxMessagesPerWindow} msgs / {config.rateLimits.windowSeconds}s
            </span>
            <div className="flex items-center gap-4">
              <button
                type="button"
                onClick={onOpenPlans}
                className="font-semibold text-[#0084FF] transition-colors hover:underline"
              >
                Compare plans
              </button>
            </div>
          </div>
        </div>
      </div>

      {/* Right: Join / Create Private Room Panel */}
      <div className="flex flex-col justify-center lg:col-span-5">
        <div className="rounded-3xl border border-[#E4E6EB] bg-white p-6 shadow-sm dark:border-[#2A2E35] dark:bg-[#14171D]">
          {config.settings.maintenanceMode && (
            <div className="mb-5 flex items-start gap-2.5 rounded-xl border border-[#D97706]/30 bg-[#D97706]/10 p-3 text-sm text-[#92400E] dark:text-[#FBBF24]">
              <Lock className="mt-0.5 h-4 w-4 shrink-0" />
              <span>SafeChat is temporarily in maintenance mode. Please check back shortly.</span>
            </div>
          )}

          <div className="flex items-center gap-3.5">
            <Avatar name={name || 'You'} color={avatarColor} size="lg" />
            <div>
              <h2 className="font-display text-lg font-bold text-[#1C1E21] dark:text-white">Start texting</h2>
              <p className="text-xs text-[#65676B] dark:text-[#A0A6AE]">Pick a name and join or create a room.</p>
            </div>
          </div>

          <form onSubmit={handleJoin} className="mt-5 space-y-4">
            <div>
              <label htmlFor="entry-name" className="mb-1.5 block text-xs font-medium text-[#65676B] dark:text-[#A0A6AE]">
                Display name
              </label>
              <input
                id="entry-name"
                type="text"
                maxLength={36}
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="e.g., Alex"
                className="min-h-[44px] w-full rounded-xl border border-[#E4E6EB] bg-[#F0F2F5] px-4 py-2.5 text-sm text-[#1C1E21] outline-none transition-colors focus:border-[#0084FF] focus:bg-white dark:border-[#2A2E35] dark:bg-[#1C1F26] dark:text-white dark:focus:bg-[#14171D]"
              />
            </div>

            <div>
              <span className="mb-1.5 block text-xs font-medium text-[#65676B] dark:text-[#A0A6AE]">
                Avatar color
              </span>
              <div className="flex flex-wrap items-center gap-2">
                {AVATAR_COLORS.map((color) => (
                  <button
                    key={color}
                    type="button"
                    onClick={() => setAvatarColor(color)}
                    className={`h-8 w-8 rounded-full transition-transform ${
                      avatarColor === color ? 'scale-110 ring-2 ring-[#0084FF] ring-offset-2 dark:ring-offset-[#14171D]' : 'hover:scale-105'
                    }`}
                    style={{ backgroundColor: color }}
                    aria-label={`Choose avatar color ${color}`}
                  />
                ))}
              </div>
            </div>

            <div>
              <label htmlFor="entry-room" className="mb-1.5 block text-xs font-medium text-[#65676B] dark:text-[#A0A6AE]">
                Room code
              </label>
              <div className="flex items-center gap-2">
                <input
                  id="entry-room"
                  type="text"
                  maxLength={12}
                  value={roomCode}
                  onChange={(e) => setRoomCode(e.target.value.toUpperCase())}
                  placeholder="Enter code (e.g., SAFE42)"
                  className="min-h-[44px] flex-1 rounded-xl border border-[#E4E6EB] bg-[#F0F2F5] px-4 py-2.5 font-mono text-sm uppercase tracking-wider text-[#1C1E21] outline-none transition-colors focus:border-[#0084FF] focus:bg-white dark:border-[#2A2E35] dark:bg-[#1C1F26] dark:text-white dark:focus:bg-[#14171D]"
                />
                {roomCode.trim() && (
                  <button
                    type="button"
                    onClick={handleCopyLink}
                    className="flex min-h-[44px] min-w-[44px] items-center justify-center rounded-xl border border-[#E4E6EB] text-[#65676B] transition-colors hover:bg-[#F0F2F5] hover:text-[#1C1E21] dark:border-[#2A2E35] dark:text-[#A0A6AE] dark:hover:bg-[#23272F] dark:hover:text-white"
                    title="Copy invite link"
                    aria-label="Copy invite link"
                  >
                    {copiedCode ? <Check className="h-4 w-4 text-[#16A34A]" /> : <Copy className="h-4 w-4" />}
                  </button>
                )}
              </div>
            </div>

            {error && (
              <p className="text-sm text-[#DC2626]" role="alert">
                {error}
              </p>
            )}

            <div className="flex flex-col gap-2.5 pt-1">
              <button
                type="submit"
                disabled={config.settings.maintenanceMode}
                className="flex min-h-[46px] w-full items-center justify-center gap-2 rounded-xl bg-[#0084FF] px-5 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-[#0073E0] disabled:cursor-not-allowed disabled:opacity-50"
              >
                <span>Join Room</span>
                <ArrowRight className="h-4 w-4" />
              </button>

              <button
                type="button"
                disabled={creating || config.settings.maintenanceMode || config.settings.pauseNewRooms}
                onClick={handleCreateNew}
                className="min-h-[44px] w-full rounded-xl border border-[#E4E6EB] bg-white px-5 py-2.5 text-sm font-semibold text-[#1C1E21] transition-colors hover:bg-[#F0F2F5] disabled:cursor-not-allowed disabled:opacity-50 dark:border-[#2A2E35] dark:bg-[#1C1F26] dark:text-white dark:hover:bg-[#262B34]"
              >
                {creating
                  ? 'Creating room...'
                  : config.settings.pauseNewRooms
                  ? 'New rooms paused by admin'
                  : 'Create Private Room'}
              </button>
            </div>
          </form>
        </div>
      </div>
    </div>
  );
}
