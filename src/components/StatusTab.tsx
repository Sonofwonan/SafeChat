import { useEffect, useMemo, useRef, useState } from 'react';
import { Eye, Image as ImageIcon, Plus, Trash2, Type, X } from 'lucide-react';
import type { StatusUpdate, UserProfile } from '../../shared/types';
import { compressImageFile } from '../lib/ws';
import { Avatar } from './Avatar';

interface StatusTabProps {
  profile: UserProfile;
  sessionToken: string;
}

const STATUS_COLORS = ['var(--sc-accent)', '#0F172A', '#059669', '#7C3AED', '#DB2777', '#D97706', '#DC2626'];

function formatRelative(ts: number): string {
  const diff = Math.max(0, Date.now() - ts);
  const mins = Math.floor(diff / 60_000);
  if (mins < 1) return 'Just now';
  if (mins < 60) return `${mins}m ago`;
  const hrs = Math.floor(mins / 60);
  if (hrs < 24) return `${hrs}h ago`;
  return '1d ago';
}

export function StatusTab({ profile, sessionToken }: StatusTabProps) {
  const [updates, setUpdates] = useState<StatusUpdate[]>([]);
  const [loading, setLoading] = useState(true);
  const [composerOpen, setComposerOpen] = useState(false);
  const [mode, setMode] = useState<'text' | 'image'>('text');
  const [textDraft, setTextDraft] = useState('');
  const [bgColor, setBgColor] = useState(STATUS_COLORS[0]);
  const [imageDraft, setImageDraft] = useState<string>('');
  const [posting, setPosting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [activeStatus, setActiveStatus] = useState<StatusUpdate | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);

  const authHeaders = () => {
    const h: Record<string, string> = { 'X-Requested-With': 'SafeChat' };
    if (sessionToken) h.Authorization = `Bearer ${sessionToken}`;
    return h;
  };

  async function loadStatuses() {
    try {
      const res = await fetch('/api/status', {
        credentials: 'same-origin',
        headers: authHeaders(),
      });
      if (!res.ok) return;
      const data = (await res.json()) as { updates?: StatusUpdate[] };
      if (Array.isArray(data.updates)) setUpdates(data.updates);
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void loadStatuses();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sessionToken]);

  const myUpdates = useMemo(
    () => updates.filter((u) => u.userId === profile.userId),
    [updates, profile.userId]
  );

  const otherUpdates = useMemo(
    () => updates.filter((u) => u.userId !== profile.userId),
    [updates, profile.userId]
  );

  async function handleImagePicked(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setError(null);
    try {
      const dataUrl = await compressImageFile(file, 600);
      if (dataUrl.length > 900_000) {
        setError('Image is too large. Pick a smaller photo.');
        return;
      }
      setImageDraft(dataUrl);
      setMode('image');
      setComposerOpen(true);
    } catch {
      setError('Could not read that image.');
    }
  }

  async function handlePost(e: React.FormEvent) {
    e.preventDefault();
    if (posting) return;
    if (mode === 'text' && !textDraft.trim()) {
      setError('Write a short message first.');
      return;
    }
    if (mode === 'image' && !imageDraft) {
      setError('Choose a photo first.');
      return;
    }
    setPosting(true);
    setError(null);
    try {
      const res = await fetch('/api/status', {
        method: 'POST',
        credentials: 'same-origin',
        headers: { 'Content-Type': 'application/json', ...authHeaders() },
        body: JSON.stringify({
          kind: mode,
          text: textDraft.trim(),
          imageData: mode === 'image' ? imageDraft : undefined,
          bgColor,
        }),
      });
      const data = (await res.json().catch(() => ({}))) as { status?: StatusUpdate; error?: string };
      if (!res.ok || !data.status) {
        setError(data.error || 'Could not post status.');
        return;
      }
      setUpdates((prev) => [data.status!, ...prev]);
      setTextDraft('');
      setImageDraft('');
      setComposerOpen(false);
    } finally {
      setPosting(false);
    }
  }

  function handleOpenStatus(item: StatusUpdate) {
    setActiveStatus(item);
    if (item.userId !== profile.userId && !item.viewedByMe) {
      setUpdates((prev) => prev.map((u) => (u.id === item.id ? { ...u, viewedByMe: true } : u)));
      fetch(`/api/status/${encodeURIComponent(item.id)}/view`, {
        method: 'POST',
        credentials: 'same-origin',
        headers: authHeaders(),
      }).catch(() => {});
    }
  }

  async function handleDelete(item: StatusUpdate) {
    const res = await fetch(`/api/status/${encodeURIComponent(item.id)}`, {
      method: 'DELETE',
      credentials: 'same-origin',
      headers: authHeaders(),
    });
    if (res.ok) {
      setUpdates((prev) => prev.filter((u) => u.id !== item.id));
      if (activeStatus?.id === item.id) setActiveStatus(null);
    }
  }

  return (
    <div className="space-y-3 p-3">
      <input
        ref={fileRef}
        type="file"
        accept="image/*"
        className="hidden"
        onChange={handleImagePicked}
      />

      {/* My status row */}
      <div className="rounded-xl border border-[#E2E6EC] bg-[#F8FAFC] p-3 dark:border-[#242C3A] dark:bg-[#141A24]">
        <div className="flex items-center justify-between gap-2">
          <div className="flex min-w-0 items-center gap-2.5">
            <div className={myUpdates.length > 0 ? 'rounded-full p-0.5 ring-2 ring-[var(--sc-accent)]' : ''}>
              <Avatar
                name={profile.username}
                color={profile.avatarColor}
                imageUrl={profile.avatarUrl}
                size="md"
              />
            </div>
            <div className="min-w-0">
              <p className="truncate text-sm font-semibold text-[#0F172A] dark:text-white">
                My status
              </p>
              <p className="text-[11px] text-[#64748B] dark:text-[#94A3B8]">
                {myUpdates.length > 0
                  ? `${myUpdates.length} active · expires in 24h`
                  : 'Share a 24 hour update'}
              </p>
            </div>
          </div>
          <div className="flex shrink-0 items-center gap-1.5">
            <button
              type="button"
              onClick={() => fileRef.current?.click()}
              className="flex h-8 w-8 items-center justify-center rounded-full border border-[#D8DEE8] bg-white text-[#475569] hover:text-[var(--sc-accent)] dark:border-[#242C3A] dark:bg-[#0B0E14] dark:text-[#CBD5E1]"
              aria-label="Add photo status"
              title="Photo status"
            >
              <ImageIcon className="h-4 w-4" />
            </button>
            <button
              type="button"
              onClick={() => {
                setMode('text');
                setComposerOpen(true);
              }}
              className="flex h-8 w-8 items-center justify-center rounded-full bg-[var(--sc-accent)] text-white hover:bg-[var(--sc-accent-hover)]"
              aria-label="Add text status"
              title="Text status"
            >
              <Plus className="h-4 w-4" />
            </button>
          </div>
        </div>

        {myUpdates.length > 0 && (
          <div className="mt-2.5 space-y-1.5 border-t border-[#E2E6EC] pt-2 dark:border-[#242C3A]">
            {myUpdates.map((item) => (
              <div
                key={item.id}
                className="flex items-center justify-between gap-2 rounded-lg bg-white px-2.5 py-2 dark:bg-[#0B0E14]"
              >
                <button
                  type="button"
                  onClick={() => handleOpenStatus(item)}
                  className="flex min-w-0 flex-1 items-center gap-2 text-left"
                >
                  {item.kind === 'image' && item.imageData ? (
                    <img
                      src={item.imageData}
                      alt=""
                      className="h-8 w-8 shrink-0 rounded-md object-cover"
                    />
                  ) : (
                    <span
                      className="flex h-8 w-8 shrink-0 items-center justify-center rounded-md text-xs font-bold text-white"
                      style={{ backgroundColor: item.bgColor || 'var(--sc-accent)' }}
                    >
                      <Type className="h-3.5 w-3.5" />
                    </span>
                  )}
                  <div className="min-w-0">
                    <p className="truncate text-xs font-medium text-[#0F172A] dark:text-white">
                      {item.text || 'Photo update'}
                    </p>
                    <p className="flex items-center gap-1 text-[10px] text-[#64748B] dark:text-[#94A3B8]">
                      <span>{formatRelative(item.createdAt)}</span>
                      <span>·</span>
                      <Eye className="h-3 w-3" />
                      <span>{item.viewerCount ?? 0}</span>
                    </p>
                  </div>
                </button>
                <button
                  type="button"
                  onClick={() => void handleDelete(item)}
                  className="rounded-lg p-1.5 text-[#64748B] hover:bg-rose-50 hover:text-[#DC2626] dark:text-[#94A3B8] dark:hover:bg-rose-950/30"
                  aria-label="Delete status"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                </button>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Recent updates */}
      <div>
        <p className="mb-1.5 px-1 text-[11px] font-semibold uppercase tracking-wide text-[#64748B] dark:text-[#94A3B8]">
          Recent updates
        </p>
        {loading ? (
          <p className="px-1 py-4 text-center text-xs text-[#64748B]">Loading updates...</p>
        ) : otherUpdates.length === 0 ? (
          <div className="rounded-xl border border-dashed border-[#D8DEE8] p-5 text-center text-xs text-[#64748B] dark:border-[#242C3A] dark:text-[#94A3B8]">
            No updates yet. Status posts disappear automatically after 24 hours and follow each user&apos;s privacy setting.
          </div>
        ) : (
          <div className="space-y-1">
            {otherUpdates.map((item) => (
              <button
                key={item.id}
                type="button"
                onClick={() => handleOpenStatus(item)}
                className="flex w-full items-center gap-2.5 rounded-xl px-2 py-2 text-left transition hover:bg-[#F2F4F7] dark:hover:bg-[#1E2636]"
              >
                <div
                  className={`rounded-full p-0.5 ring-2 ${
                    item.viewedByMe ? 'ring-[#CBD5E1] dark:ring-[#475569]' : 'ring-[var(--sc-accent)]'
                  }`}
                >
                  <Avatar
                    name={item.userName}
                    color={item.userAvatarColor}
                    imageUrl={item.userAvatarUrl}
                    size="sm"
                  />
                </div>
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm font-semibold text-[#0F172A] dark:text-white">
                    {item.userName}
                  </p>
                  <p className="truncate text-[11px] text-[#64748B] dark:text-[#94A3B8]">
                    {formatRelative(item.createdAt)} · {item.kind === 'image' ? (item.text || 'Photo') : item.text}
                  </p>
                </div>
              </button>
            ))}
          </div>
        )}
      </div>

      {/* Composer modal */}
      {composerOpen && (
        <div
          className="fixed inset-0 z-[130] flex items-center justify-center bg-black/55 p-3"
          onClick={() => setComposerOpen(false)}
        >
          <form
            onSubmit={handlePost}
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-[340px] rounded-2xl bg-white p-4 shadow-xl dark:bg-[#161C28]"
          >
            <div className="mb-3 flex items-center justify-between">
              <h3 className="text-sm font-bold text-[#0F172A] dark:text-white">
                New 24h status
              </h3>
              <button
                type="button"
                onClick={() => setComposerOpen(false)}
                className="rounded-full p-1 text-[#64748B] hover:bg-[#F1F5F9] dark:hover:bg-[#1E2636]"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            {mode === 'image' && imageDraft ? (
              <div className="overflow-hidden rounded-xl bg-black">
                <img src={imageDraft} alt="Status preview" className="max-h-56 w-full object-contain" />
              </div>
            ) : (
              <div
                className="flex min-h-[140px] items-center justify-center rounded-xl p-4"
                style={{ backgroundColor: bgColor }}
              >
                <textarea
                  value={textDraft}
                  onChange={(e) => setTextDraft(e.target.value.slice(0, 200))}
                  placeholder="Type a status..."
                  rows={3}
                  className="w-full resize-none bg-transparent text-center text-base font-semibold text-white placeholder:text-white/70 focus:outline-none"
                />
              </div>
            )}

            {mode === 'text' && (
              <div className="mt-2.5 flex items-center justify-center gap-1.5">
                {STATUS_COLORS.map((c) => (
                  <button
                    key={c}
                    type="button"
                    onClick={() => setBgColor(c)}
                    className={`h-6 w-6 rounded-full transition ${
                      bgColor === c ? 'ring-2 ring-[var(--sc-accent)] ring-offset-2 dark:ring-offset-[#161C28]' : ''
                    }`}
                    style={{ backgroundColor: c }}
                    aria-label="Pick background color"
                  />
                ))}
              </div>
            )}

            {mode === 'image' && (
              <input
                type="text"
                value={textDraft}
                onChange={(e) => setTextDraft(e.target.value.slice(0, 140))}
                placeholder="Optional caption..."
                className="mt-2.5 w-full rounded-xl border border-[#E2E6EC] bg-[#F8FAFC] px-3 py-2 text-base sm:text-sm text-[#0F172A] outline-none focus:border-[var(--sc-accent)] dark:border-[#242C3A] dark:bg-[#0B0E14] dark:text-white"
              />
            )}

            {error && <p className="mt-2 text-xs font-medium text-[#DC2626]">{error}</p>}

            <div className="mt-3 flex items-center gap-2">
              <button
                type="button"
                onClick={() => fileRef.current?.click()}
                className="inline-flex min-h-[38px] items-center justify-center gap-1 rounded-xl border border-[#E2E6EC] px-3 text-xs font-semibold text-[#475569] hover:bg-[#F8FAFC] dark:border-[#242C3A] dark:text-[#CBD5E1]"
              >
                <ImageIcon className="h-3.5 w-3.5" />
                Photo
              </button>
              <button
                type="submit"
                disabled={posting}
                className="min-h-[38px] flex-1 rounded-xl bg-[var(--sc-accent)] px-3 text-xs font-semibold text-white hover:bg-[var(--sc-accent-hover)] disabled:opacity-50"
              >
                {posting ? 'Posting...' : 'Post status'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Viewer modal */}
      {activeStatus && (
        <div
          className="fixed inset-0 z-[140] flex flex-col bg-black/95 p-4 text-white"
          onClick={() => setActiveStatus(null)}
        >
          <div className="mx-auto flex w-full max-w-[420px] items-center justify-between gap-2">
            <div className="flex min-w-0 items-center gap-2">
              <Avatar
                name={activeStatus.userName}
                color={activeStatus.userAvatarColor}
                imageUrl={activeStatus.userAvatarUrl}
                size="sm"
              />
              <div className="min-w-0">
                <p className="truncate text-sm font-semibold">{activeStatus.userName}</p>
                <p className="text-[11px] text-white/70">{formatRelative(activeStatus.createdAt)}</p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => setActiveStatus(null)}
              className="rounded-full bg-white/10 p-2 hover:bg-white/20"
              aria-label="Close status"
            >
              <X className="h-4 w-4" />
            </button>
          </div>

          <div
            className="mx-auto flex w-full max-w-[420px] flex-1 flex-col items-center justify-center py-6"
            onClick={(e) => e.stopPropagation()}
          >
            {activeStatus.kind === 'image' && activeStatus.imageData ? (
              <div className="flex w-full flex-col items-center gap-3">
                <img
                  src={activeStatus.imageData}
                  alt={activeStatus.text || 'Status photo'}
                  className="max-h-[65vh] w-full rounded-2xl object-contain"
                />
                {activeStatus.text && (
                  <p className="text-center text-sm font-medium text-white">{activeStatus.text}</p>
                )}
              </div>
            ) : (
              <div
                className="flex min-h-[260px] w-full items-center justify-center rounded-2xl p-6 text-center text-xl font-bold shadow-lg"
                style={{ backgroundColor: activeStatus.bgColor || 'var(--sc-accent)' }}
              >
                {activeStatus.text}
              </div>
            )}
          </div>

          {activeStatus.userId === profile.userId && (
            <div
              className="mx-auto w-full max-w-[420px] rounded-xl bg-white/10 p-3 text-xs"
              onClick={(e) => e.stopPropagation()}
            >
              <p className="flex items-center gap-1.5 font-semibold">
                <Eye className="h-3.5 w-3.5" />
                Viewed by {activeStatus.viewerCount ?? 0}
              </p>
              {activeStatus.viewers && activeStatus.viewers.length > 0 && (
                <div className="mt-2 max-h-24 space-y-1 overflow-y-auto">
                  {activeStatus.viewers.map((v) => (
                    <div key={v.userId} className="flex items-center justify-between text-white/85">
                      <span className="truncate">{v.name}</span>
                      <span className="text-[10px] text-white/60">{formatRelative(v.viewedAt)}</span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
