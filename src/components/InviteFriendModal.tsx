import { useEffect, useState } from 'react';
import QRCode from 'qrcode';
import {
  Check,
  Copy,
  Download,
  MessageCircle,
  QrCode,
  Send,
  Share2,
  Smartphone,
  X,
} from 'lucide-react';
import { formatSafeNumber } from '../../shared/types';

interface InviteFriendModalProps {
  open: boolean;
  userName: string;
  safeNumber: string;
  onClose: () => void;
}

export function InviteFriendModal({
  open,
  userName,
  safeNumber,
  onClose,
}: InviteFriendModalProps) {
  const [includeNumber, setIncludeNumber] = useState(true);
  const [message, setMessage] = useState(
    "Hey! I'm using SafeChat for private texting and calls. Grab your free 9-digit SafeChat number and chat with me:"
  );
  const [copiedLink, setCopiedLink] = useState(false);
  const [copiedMsg, setCopiedMsg] = useState(false);
  const [showQr, setShowQr] = useState(false);
  const [qrDataUrl, setQrDataUrl] = useState('');

  const origin = typeof window !== 'undefined' ? window.location.origin : '';
  const inviteUrl = includeNumber
    ? `${origin}/?ref=${encodeURIComponent(safeNumber)}`
    : `${origin}/`;
  const fullShareText = `${message.trim()} ${inviteUrl}`.trim();
  const displayTitle = includeNumber
    ? `Join ${userName || 'me'} on SafeChat`
    : 'SafeChat – Private Messaging with Your Own Number';

  useEffect(() => {
    if (!open || !showQr) return;
    let active = true;
    QRCode.toDataURL(inviteUrl, {
      width: 260,
      margin: 2,
      color: { dark: '#0F172A', light: '#FFFFFF' },
    })
      .then((url) => {
        if (active) setQrDataUrl(url);
      })
      .catch(() => {
        if (active) setQrDataUrl('');
      });
    return () => {
      active = false;
    };
  }, [open, showQr, inviteUrl]);

  if (!open) return null;

  const canNativeShare = typeof navigator !== 'undefined' && typeof navigator.share === 'function';

  async function handleNativeShare() {
    if (!canNativeShare) {
      handleCopyMessage();
      return;
    }
    try {
      await navigator.share({
        title: displayTitle,
        text: message.trim(),
        url: inviteUrl,
      });
    } catch {
      // user cancelled share sheet
    }
  }

  function handleCopyLink() {
    navigator.clipboard?.writeText(inviteUrl).catch(() => {});
    setCopiedLink(true);
    setTimeout(() => setCopiedLink(false), 1800);
  }

  function handleCopyMessage() {
    navigator.clipboard?.writeText(fullShareText).catch(() => {});
    setCopiedMsg(true);
    setTimeout(() => setCopiedMsg(false), 1800);
  }

  function handleDownloadQr() {
    if (!qrDataUrl) return;
    const link = document.createElement('a');
    link.href = qrDataUrl;
    link.download = 'safechat-invite-qr.png';
    link.click();
  }

  const whatsappUrl = `https://wa.me/?text=${encodeURIComponent(fullShareText)}`;
  const telegramUrl = `https://t.me/share/url?url=${encodeURIComponent(inviteUrl)}&text=${encodeURIComponent(message.trim())}`;
  const smsUrl = `sms:?&body=${encodeURIComponent(fullShareText)}`;

  return (
    <div
      className="fixed inset-0 z-[130] flex items-end justify-center bg-black/55 p-0 backdrop-blur-[2px] sm:items-center sm:p-4"
      onClick={onClose}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Invite friends to SafeChat"
        onClick={(e) => e.stopPropagation()}
        className="flex max-h-[92dvh] w-full max-w-md flex-col overflow-hidden rounded-t-2xl bg-white shadow-2xl sm:rounded-2xl dark:bg-[#14171D]"
      >
        <div className="flex items-center justify-between border-b border-[#E4E6EB] px-4 py-3 dark:border-[#2A2E35]">
          <div className="min-w-0">
            <h2 className="font-display text-base font-bold text-[#0F172A] dark:text-white">
              Invite friends
            </h2>
            <p className="text-xs text-[#64748B] dark:text-[#94A3B8]">
              Share a rich preview card on any app
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close invite modal"
            className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-[#64748B] hover:bg-[#F1F5F9] dark:text-[#94A3B8] dark:hover:bg-[#1E2636]"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="safechat-scroll flex-1 space-y-3.5 overflow-y-auto p-4">
          {/* Rich Link Preview Card (matches OG card shown on WhatsApp/iMessage/Telegram) */}
          <div className="overflow-hidden rounded-2xl border border-[#E4E6EB] bg-[#F8FAFC] shadow-xs dark:border-[#2A2E35] dark:bg-[#0B0E14]">
            <img
              src="/og-image.jpg"
              alt="SafeChat invite preview"
              className="aspect-[1200/630] w-full object-cover"
            />
            <div className="space-y-0.5 px-3 py-2.5">
              <p className="truncate text-[10.5px] font-medium uppercase tracking-wide text-[#64748B] dark:text-[#94A3B8]">
                {origin.replace(/^https?:\/\//, '')}
              </p>
              <p className="truncate text-sm font-bold text-[#0F172A] dark:text-white">
                {displayTitle}
              </p>
              <p className="line-clamp-2 text-xs text-[#64748B] dark:text-[#94A3B8]">
                {message.trim()}
              </p>
            </div>
          </div>

          {/* Editable message */}
          <div className="space-y-1.5">
            <label
              htmlFor="invite-message-input"
              className="text-xs font-semibold text-[#0F172A] dark:text-white"
            >
              Invite message
            </label>
            <textarea
              id="invite-message-input"
              rows={2}
              maxLength={240}
              value={message}
              onChange={(e) => setMessage(e.target.value)}
              className="w-full resize-none rounded-xl border border-[#E4E6EB] bg-[#F8FAFC] px-3 py-2 text-xs text-[#0F172A] outline-none focus:border-[var(--sc-accent)] dark:border-[#2A2E35] dark:bg-[#0B0E14] dark:text-white"
            />
          </div>

          {/* Include SafeNumber toggle */}
          <button
            type="button"
            role="switch"
            aria-checked={includeNumber}
            onClick={() => setIncludeNumber((v) => !v)}
            className="flex w-full items-center justify-between gap-3 rounded-xl border border-[#E4E6EB] bg-[#F8FAFC] px-3 py-2.5 text-left dark:border-[#2A2E35] dark:bg-[#191C23]"
          >
            <div className="min-w-0">
              <p className="text-xs font-semibold text-[#0F172A] dark:text-white">
                Include my SafeNumber
              </p>
              <p className="truncate font-mono text-[11px] text-[var(--sc-accent)]">
                {formatSafeNumber(safeNumber)}
              </p>
            </div>
            <span
              className={`relative inline-flex h-5 w-9 shrink-0 items-center rounded-full transition-colors ${
                includeNumber ? 'bg-[var(--sc-accent)]' : 'bg-[#CBD5E1] dark:bg-[#3A404D]'
              }`}
            >
              <span
                className={`inline-block h-4 w-4 rounded-full bg-white shadow-xs transition-transform ${
                  includeNumber ? 'translate-x-4.5' : 'translate-x-0.5'
                }`}
              />
            </span>
          </button>

          {/* Optional inline QR code */}
          {showQr && (
            <div className="flex flex-col items-center rounded-2xl border border-[#E4E6EB] bg-[#F8FAFC] p-3 dark:border-[#2A2E35] dark:bg-[#0B0E14]">
              {qrDataUrl ? (
                <img
                  src={qrDataUrl}
                  alt="Invite QR code"
                  className="h-44 w-44 rounded-xl bg-white p-2 shadow-sm"
                />
              ) : (
                <div className="flex h-44 w-44 items-center justify-center rounded-xl bg-white text-xs text-[#64748B]">
                  Generating QR...
                </div>
              )}
              <button
                type="button"
                onClick={handleDownloadQr}
                disabled={!qrDataUrl}
                className="mt-2.5 inline-flex items-center gap-1.5 rounded-lg bg-white px-3 py-1.5 text-xs font-semibold text-[#0F172A] ring-1 ring-[#E4E6EB] hover:bg-[#F1F5F9] disabled:opacity-50 dark:bg-[#191C23] dark:text-white dark:ring-[#2A2E35]"
              >
                <Download className="h-3.5 w-3.5" />
                Save QR image
              </button>
            </div>
          )}

          {/* Primary actions */}
          <div className="grid grid-cols-2 gap-2">
            <button
              type="button"
              onClick={() => void handleNativeShare()}
              className="col-span-2 inline-flex min-h-[42px] items-center justify-center gap-2 rounded-xl bg-[var(--sc-accent)] px-4 text-sm font-semibold text-white hover:bg-[var(--sc-accent-hover)]"
            >
              <Share2 className="h-4 w-4" />
              Share invite
            </button>
            <button
              type="button"
              onClick={handleCopyLink}
              className="inline-flex min-h-[38px] items-center justify-center gap-1.5 rounded-xl border border-[#E4E6EB] bg-white px-3 text-xs font-semibold text-[#0F172A] hover:bg-[#F8FAFC] dark:border-[#2A2E35] dark:bg-[#191C23] dark:text-white"
            >
              {copiedLink ? <Check className="h-3.5 w-3.5 text-[#16A34A]" /> : <Copy className="h-3.5 w-3.5" />}
              {copiedLink ? 'Link copied' : 'Copy link'}
            </button>
            <button
              type="button"
              onClick={handleCopyMessage}
              className="inline-flex min-h-[38px] items-center justify-center gap-1.5 rounded-xl border border-[#E4E6EB] bg-white px-3 text-xs font-semibold text-[#0F172A] hover:bg-[#F8FAFC] dark:border-[#2A2E35] dark:bg-[#191C23] dark:text-white"
            >
              {copiedMsg ? <Check className="h-3.5 w-3.5 text-[#16A34A]" /> : <Copy className="h-3.5 w-3.5" />}
              {copiedMsg ? 'Copied text' : 'Copy message'}
            </button>
          </div>

          {/* Quick share to messaging apps */}
          <div className="grid grid-cols-4 gap-2 pt-0.5">
            <a
              href={whatsappUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="flex flex-col items-center gap-1 rounded-xl border border-[#E4E6EB] bg-[#F8FAFC] py-2 text-[11px] font-semibold text-[#0F172A] hover:border-[#25D366] hover:text-[#16A34A] dark:border-[#2A2E35] dark:bg-[#191C23] dark:text-white"
            >
              <MessageCircle className="h-4 w-4 text-[#25D366]" />
              WhatsApp
            </a>
            <a
              href={telegramUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="flex flex-col items-center gap-1 rounded-xl border border-[#E4E6EB] bg-[#F8FAFC] py-2 text-[11px] font-semibold text-[#0F172A] hover:border-[#0088CC] hover:text-[#0088CC] dark:border-[#2A2E35] dark:bg-[#191C23] dark:text-white"
            >
              <Send className="h-4 w-4 text-[#0088CC]" />
              Telegram
            </a>
            <a
              href={smsUrl}
              className="flex flex-col items-center gap-1 rounded-xl border border-[#E4E6EB] bg-[#F8FAFC] py-2 text-[11px] font-semibold text-[#0F172A] hover:border-[var(--sc-accent)] hover:text-[var(--sc-accent)] dark:border-[#2A2E35] dark:bg-[#191C23] dark:text-white"
            >
              <Smartphone className="h-4 w-4 text-[var(--sc-accent)]" />
              SMS
            </a>
            <button
              type="button"
              onClick={() => setShowQr((v) => !v)}
              className={`flex flex-col items-center gap-1 rounded-xl border py-2 text-[11px] font-semibold transition-colors ${
                showQr
                  ? 'border-[var(--sc-accent)] bg-[var(--sc-accent)]/10 text-[var(--sc-accent)]'
                  : 'border-[#E4E6EB] bg-[#F8FAFC] text-[#0F172A] hover:border-[var(--sc-accent)] dark:border-[#2A2E35] dark:bg-[#191C23] dark:text-white'
              }`}
            >
              <QrCode className="h-4 w-4" />
              QR Code
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
