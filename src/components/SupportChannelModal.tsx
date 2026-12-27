import { useCallback, useEffect, useRef, useState } from 'react';
import type { ChangeEvent, FormEvent } from 'react';
import { Headphones, ImagePlus, Receipt, Send, ShieldCheck, X } from 'lucide-react';
import type { SupportMessage, SupportThread } from '../../shared/types';
import { compressProofImageFile, formatTime } from '../lib/ws';

interface SupportChannelModalProps {
  open: boolean;
  sessionToken: string;
  onClose: () => void;
  incomingMessage?: SupportMessage | null;
  onUnreadCleared?: () => void;
  onOpenUpgradeStatus?: () => void;
}

const QUICK_TOPICS: Array<{ id: string; label: string; prompt: string }> = [
  { id: 'gift_card', label: 'Gift card help', prompt: 'I need help paying with a gift card.' },
  { id: 'crypto', label: 'Crypto help', prompt: 'I need help paying with crypto.' },
  { id: 'upgrade', label: 'Upgrade status', prompt: 'I submitted an upgrade and want to check its status.' },
  { id: 'account', label: 'Account help', prompt: 'I need help with my account or sign in.' },
  { id: 'technical', label: 'Report a problem', prompt: 'I ran into a problem using SafeChat.' },
];

export function SupportChannelModal({
  open,
  sessionToken,
  onClose,
  incomingMessage,
  onUnreadCleared,
  onOpenUpgradeStatus,
}: SupportChannelModalProps) {
  const [thread, setThread] = useState<SupportThread | null>(null);
  const [draft, setDraft] = useState('');
  const [attachment, setAttachment] = useState<string>('');
  const [attaching, setAttaching] = useState(false);
  const [zoomImage, setZoomImage] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const endRef = useRef<HTMLDivElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const authHeaders = useCallback(
    (): Record<string, string> => ({
      'Content-Type': 'application/json',
      'X-Requested-With': 'SafeChat',
      ...(sessionToken ? { Authorization: `Bearer ${sessionToken}` } : {}),
    }),
    [sessionToken]
  );

  const loadThread = useCallback(
    async (quiet = false) => {
      if (!quiet) setLoading(true);
      try {
        const res = await fetch('/api/support/thread', {
          credentials: 'same-origin',
          headers: authHeaders(),
        });
        if (!res.ok) {
          if (!quiet) setError('Could not load Support right now.');
          return;
        }
        const data = await res.json();
        if (data?.thread) {
          setThread(data.thread as SupportThread);
          setError(null);
          onUnreadCleared?.();
        }
      } catch {
        if (!quiet) setError('Network issue reaching Support.');
      } finally {
        if (!quiet) setLoading(false);
      }
    },
    [authHeaders, onUnreadCleared]
  );

  useEffect(() => {
    if (!open) return;
    void loadThread(false);
    const interval = window.setInterval(() => {
      void loadThread(true);
    }, 5000);
    return () => window.clearInterval(interval);
  }, [open, loadThread]);

  useEffect(() => {
    if (!open || !incomingMessage) return;
    setThread((prev) => {
      if (!prev) return prev;
      if (prev.messages.some((m) => m.id === incomingMessage.id)) return prev;
      return {
        ...prev,
        updatedAt: incomingMessage.createdAt,
        messages: [...prev.messages, incomingMessage],
      };
    });
    onUnreadCleared?.();
  }, [open, incomingMessage, onUnreadCleared]);

  useEffect(() => {
    if (!open) return;
    endRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [open, thread?.messages.length]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (zoomImage) setZoomImage(null);
        else onClose();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, zoomImage, onClose]);

  async function handleFileSelect(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setAttaching(true);
    setError(null);
    try {
      const compressed = await compressProofImageFile(file, 360);
      setAttachment(compressed);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not attach that image.');
    } finally {
      setAttaching(false);
    }
  }

  async function sendMessage(text: string, topic?: string, imageData?: string) {
    const clean = text.trim();
    const img = imageData || '';
    if ((!clean && !img) || sending) return;
    setSending(true);
    setError(null);
    try {
      const res = await fetch('/api/support/message', {
        method: 'POST',
        credentials: 'same-origin',
        headers: authHeaders(),
        body: JSON.stringify({
          text: clean,
          topic,
          ...(img ? { imageData: img } : {}),
        }),
      });
      const data = await res.json().catch(() => null);
      if (!res.ok) {
        setError(data?.error || 'Could not send message.');
        return;
      }
      if (data?.thread) {
        setThread(data.thread as SupportThread);
      }
      setDraft('');
      setAttachment('');
    } catch {
      setError('Network error sending message.');
    } finally {
      setSending(false);
    }
  }

  function handleSubmit(e: FormEvent) {
    e.preventDefault();
    void sendMessage(draft, undefined, attachment);
  }

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-end justify-center bg-black/55 p-0 backdrop-blur-xs sm:items-center sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-label="SafeChat Support"
      onClick={onClose}
    >
      <div
        className="flex h-[88dvh] w-full max-w-md flex-col overflow-hidden rounded-t-2xl border border-[#E4E6EB] bg-white shadow-2xl sm:h-[620px] sm:rounded-2xl dark:border-[#2A2E35] dark:bg-[#111318]"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex shrink-0 items-center justify-between gap-3 border-b border-[#E4E6EB] bg-[#F8FAFC] px-4 py-3.5 dark:border-[#2A2E35] dark:bg-[#141821]">
          <div className="flex min-w-0 items-center gap-3">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-[var(--sc-accent)] text-white shadow-xs">
              <Headphones className="h-5 w-5" />
            </div>
            <div className="min-w-0">
              <div className="flex items-center gap-1.5">
                <h2 className="truncate font-display text-sm font-bold text-[#1C1E21] dark:text-white">
                  SafeChat Support
                </h2>
                <ShieldCheck className="h-3.5 w-3.5 shrink-0 text-[var(--sc-accent)]" />
              </div>
              <p className="truncate text-[11px] text-[#16A34A] dark:text-[#4ADE80]">
                Direct support channel · Replies saved here
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close Support"
            className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-[#65676B] hover:bg-[#E4E6EB]/80 hover:text-[#1C1E21] dark:text-[#A0A6AE] dark:hover:bg-[#23272F] dark:hover:text-white"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Quick Help Topic Chips */}
        <div className="flex shrink-0 gap-1.5 overflow-x-auto border-b border-[#E4E6EB] bg-white px-3.5 py-2.5 [scrollbar-width:none] dark:border-[#2A2E35] dark:bg-[#111318]">
          {QUICK_TOPICS.map((t) => (
            <button
              key={t.id}
              type="button"
              disabled={sending}
              onClick={() => void sendMessage(t.prompt, t.id)}
              className="shrink-0 whitespace-nowrap rounded-full border border-[var(--sc-accent)]/30 bg-[var(--sc-accent)]/8 px-3 py-1.5 text-[11px] font-semibold text-[var(--sc-accent)] transition-colors hover:bg-[var(--sc-accent)] hover:text-white disabled:opacity-50"
            >
              {t.label}
            </button>
          ))}
        </div>

        {/* Messages */}
        <div className="safechat-scroll flex-1 space-y-2.5 overflow-y-auto px-4 py-3.5">
          {loading && !thread ? (
            <div className="flex h-full items-center justify-center text-xs text-[#65676B] dark:text-[#A0A6AE]">
              Connecting to Support...
            </div>
          ) : (
            (thread?.messages ?? []).map((msg) => {
              const isUser = msg.sender === 'user';
              const isUpgradeReply =
                msg.sender === 'assistant' && /status tab|upgrade help|pending/i.test(msg.text);
              return (
                <div key={msg.id} className={`flex flex-col ${isUser ? 'items-end' : 'items-start'}`}>
                  {!isUser && (
                    <span className="mb-0.5 px-1 text-[10px] font-semibold text-[#65676B] dark:text-[#8E95A0]">
                      {msg.sender === 'admin' ? 'Support Agent' : msg.senderName}
                    </span>
                  )}
                  <div
                    className={`max-w-[85%] overflow-hidden rounded-2xl text-[13.5px] leading-relaxed ${
                      isUser
                        ? 'rounded-br-md bg-[var(--sc-accent)] text-white'
                        : 'rounded-bl-md bg-[#F0F2F5] text-[#1C1E21] dark:bg-[#1F242E] dark:text-[#F0F2F5]'
                    }`}
                  >
                    {msg.imageData && (
                      <button
                        type="button"
                        onClick={() => setZoomImage(msg.imageData || null)}
                        className="block w-full bg-black/10"
                        aria-label="Open attached screenshot"
                      >
                        <img
                          src={msg.imageData}
                          alt="Support attachment"
                          className="max-h-52 w-full object-cover"
                        />
                      </button>
                    )}
                    {!(msg.imageData && msg.text === 'Screenshot attached') && (
                      <div className="px-3.5 py-2">{msg.text}</div>
                    )}
                  </div>
                  {isUpgradeReply && onOpenUpgradeStatus && (
                    <button
                      type="button"
                      onClick={() => {
                        onClose();
                        onOpenUpgradeStatus();
                      }}
                      className="mt-1 inline-flex items-center gap-1 rounded-lg border border-[var(--sc-accent)]/30 bg-[var(--sc-accent)]/10 px-2.5 py-1 text-[11px] font-semibold text-[var(--sc-accent)] hover:bg-[var(--sc-accent)]/15"
                    >
                      <Receipt className="h-3 w-3" />
                      <span>Check payment status</span>
                    </button>
                  )}
                  <span className="mt-0.5 px-1 text-[10px] text-[#8E95A0]">
                    {formatTime(msg.createdAt)}
                  </span>
                </div>
              );
            })
          )}
          <div ref={endRef} />
        </div>

        {error && (
          <p className="border-t border-[#DC2626]/20 bg-[#DC2626]/10 px-4 py-1.5 text-[11px] font-medium text-[#DC2626]">
            {error}
          </p>
        )}

        {/* Attachment preview */}
        {attachment && (
          <div className="flex items-center justify-between gap-2 border-t border-[#E4E6EB] bg-[#F8FAFC] px-3.5 py-2 dark:border-[#2A2E35] dark:bg-[#141821]">
            <div className="flex items-center gap-2">
              <img
                src={attachment}
                alt="Pending screenshot"
                className="h-11 w-11 rounded-lg border border-[#E4E6EB] object-cover dark:border-[#2A2E35]"
              />
              <span className="text-[11px] font-medium text-[#65676B] dark:text-[#A0A6AE]">
                Screenshot ready to send
              </span>
            </div>
            <button
              type="button"
              onClick={() => setAttachment('')}
              aria-label="Remove screenshot"
              className="flex h-7 w-7 items-center justify-center rounded-full text-[#65676B] hover:bg-[#E4E6EB] hover:text-[#DC2626] dark:hover:bg-[#23272F]"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        )}

        {/* Composer */}
        <form
          onSubmit={handleSubmit}
          className="flex shrink-0 items-center gap-2 border-t border-[#E4E6EB] bg-white px-3 py-2.5 dark:border-[#2A2E35] dark:bg-[#111318]"
        >
          <input
            ref={fileInputRef}
            type="file"
            accept="image/jpeg,image/png,image/webp"
            onChange={(e) => void handleFileSelect(e)}
            className="hidden"
          />
          <button
            type="button"
            disabled={attaching || sending}
            onClick={() => fileInputRef.current?.click()}
            aria-label="Attach screenshot"
            title="Attach screenshot"
            className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full border border-[#E4E6EB] bg-[#F5F6F8] text-[#475569] transition-colors hover:border-[var(--sc-accent)] hover:text-[var(--sc-accent)] disabled:opacity-40 dark:border-[#2A2E35] dark:bg-[#191C23] dark:text-[#CBD5E1]"
          >
            <ImagePlus className="h-4.5 w-4.5" />
          </button>
          <input
            type="text"
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            maxLength={1000}
            placeholder="Write a message or attach a screenshot..."
            className="min-h-[42px] flex-1 rounded-full border border-[#E4E6EB] bg-[#F5F6F8] px-4 text-sm text-[#1C1E21] outline-none transition-colors placeholder:text-[#8E95A0] focus:border-[var(--sc-accent)] dark:border-[#2A2E35] dark:bg-[#191C23] dark:text-white"
          />
          <button
            type="submit"
            disabled={sending || (!draft.trim() && !attachment)}
            aria-label="Send message to Support"
            className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-[var(--sc-accent)] text-white transition-colors hover:bg-[var(--sc-accent-hover)] disabled:opacity-40"
          >
            <Send className="h-4 w-4" />
          </button>
        </form>
      </div>

      {/* Screenshot zoom preview */}
      {zoomImage && (
        <div
          className="fixed inset-0 z-[70] flex items-center justify-center bg-black/85 p-4"
          onClick={(e) => {
            e.stopPropagation();
            setZoomImage(null);
          }}
        >
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              setZoomImage(null);
            }}
            aria-label="Close screenshot"
            className="absolute right-4 top-4 flex h-10 w-10 items-center justify-center rounded-full bg-white/10 text-white hover:bg-white/20"
          >
            <X className="h-5 w-5" />
          </button>
          <img
            src={zoomImage}
            alt="Zoomed support screenshot"
            className="max-h-[85dvh] max-w-full rounded-xl object-contain"
            onClick={(e) => e.stopPropagation()}
          />
        </div>
      )}
    </div>
  );
}
