import { useEffect, useState } from 'react';
import QRCode from 'qrcode';
import { Check, Copy, Download, X } from 'lucide-react';

interface QrCodeModalProps {
  open: boolean;
  title: string;
  subtitle?: string;
  value: string;
  displayLabel?: string;
  onClose: () => void;
}

export function QrCodeModal({
  open,
  title,
  subtitle,
  value,
  displayLabel,
  onClose,
}: QrCodeModalProps) {
  const [dataUrl, setDataUrl] = useState<string>('');
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    if (!open || !value) return;
    let active = true;
    QRCode.toDataURL(value, {
      width: 280,
      margin: 2,
      color: { dark: '#0F172A', light: '#FFFFFF' },
    })
      .then((url) => {
        if (active) setDataUrl(url);
      })
      .catch(() => {
        if (active) setDataUrl('');
      });
    return () => {
      active = false;
    };
  }, [open, value]);

  if (!open) return null;

  function handleCopy() {
    navigator.clipboard?.writeText(value).catch(() => {});
    setCopied(true);
    setTimeout(() => setCopied(false), 1800);
  }

  function handleDownload() {
    if (!dataUrl) return;
    const link = document.createElement('a');
    link.href = dataUrl;
    link.download = 'safechat-qr.png';
    link.click();
  }

  return (
    <div
      className="fixed inset-0 z-[130] flex items-center justify-center bg-black/55 p-3 backdrop-blur-[2px]"
      onClick={onClose}
    >
      <div
        className="w-full max-w-[320px] rounded-2xl bg-white p-4 shadow-xl dark:bg-[#161C28]"
        onClick={(e) => e.stopPropagation()}
        role="dialog"
        aria-modal="true"
        aria-label={title}
      >
        <div className="flex items-start justify-between gap-2">
          <div className="min-w-0">
            <h2 className="truncate font-display text-base font-bold text-[#0F172A] dark:text-white">
              {title}
            </h2>
            {subtitle && (
              <p className="mt-0.5 text-xs text-[#64748B] dark:text-[#94A3B8]">{subtitle}</p>
            )}
          </div>
          <button
            type="button"
            onClick={onClose}
            className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-[#64748B] hover:bg-[#F1F5F9] dark:text-[#94A3B8] dark:hover:bg-[#1E2636]"
            aria-label="Close QR code"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="mt-4 flex flex-col items-center rounded-2xl bg-[#F8FAFC] p-4 dark:bg-[#0B0E14]">
          {dataUrl ? (
            <img
              src={dataUrl}
              alt={title}
              className="h-52 w-52 rounded-xl bg-white p-2 shadow-sm"
            />
          ) : (
            <div className="flex h-52 w-52 items-center justify-center rounded-xl bg-white text-xs text-[#64748B]">
              Generating QR...
            </div>
          )}
          {displayLabel && (
            <p className="mt-3 font-mono text-sm font-bold tracking-wide text-[var(--sc-accent)]">
              {displayLabel}
            </p>
          )}
        </div>

        <div className="mt-4 flex items-center gap-2">
          <button
            type="button"
            onClick={handleCopy}
            className="inline-flex min-h-[38px] flex-1 items-center justify-center gap-1.5 rounded-xl bg-[var(--sc-accent)] px-3 text-xs font-semibold text-white hover:bg-[var(--sc-accent-hover)]"
          >
            {copied ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
            {copied ? 'Copied' : 'Copy link'}
          </button>
          <button
            type="button"
            onClick={handleDownload}
            disabled={!dataUrl}
            className="inline-flex min-h-[38px] items-center justify-center gap-1.5 rounded-xl border border-[#E2E6EC] bg-white px-3 text-xs font-semibold text-[#0F172A] hover:bg-[#F8FAFC] disabled:opacity-50 dark:border-[#242C3A] dark:bg-[#0B0E14] dark:text-white"
          >
            <Download className="h-3.5 w-3.5" />
            Save
          </button>
        </div>
      </div>
    </div>
  );
}
