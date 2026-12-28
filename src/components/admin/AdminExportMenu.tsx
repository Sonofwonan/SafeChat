import { useEffect, useRef, useState } from 'react';
import {
  ChevronDown,
  Cookie,
  CreditCard,
  Download,
  FileJson,
  Fingerprint,
  ScrollText,
  Users,
} from 'lucide-react';

interface AdminExportMenuProps {
  onExportUsersCsv: () => void;
  onExportPaymentsCsv: () => void;
  onExportAuditCsv: () => void;
  onExportForensicsCsv: () => void;
  onExportCookiesCsv: () => void;
  onExportJson: () => void;
}

export function AdminExportMenu({
  onExportUsersCsv,
  onExportPaymentsCsv,
  onExportAuditCsv,
  onExportForensicsCsv,
  onExportCookiesCsv,
  onExportJson,
}: AdminExportMenuProps) {
  const [open, setOpen] = useState(false);
  const containerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    function onDocClick(e: MouseEvent) {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    }
    function onKeyDown(e: KeyboardEvent) {
      if (e.key === 'Escape') setOpen(false);
    }
    document.addEventListener('mousedown', onDocClick);
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('mousedown', onDocClick);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [open]);

  function run(fn: () => void) {
    setOpen(false);
    fn();
  }

  return (
    <div ref={containerRef} className="relative">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-expanded={open}
        aria-haspopup="menu"
        className="inline-flex min-h-[36px] items-center gap-1.5 rounded-lg bg-[#0084FF] px-3 text-xs font-semibold text-white transition-colors hover:bg-[#0073E0]"
      >
        <Download className="h-3.5 w-3.5" />
        <span>Export</span>
        <ChevronDown className={`h-3.5 w-3.5 transition-transform ${open ? 'rotate-180' : ''}`} />
      </button>

      {open && (
        <div
          role="menu"
          className="absolute right-0 z-40 mt-2 w-60 overflow-hidden rounded-xl border border-[#E4E6EB] bg-white p-1.5 shadow-lg dark:border-[#2A2E35] dark:bg-[#14171D]"
        >
          <p className="px-2.5 pb-1 pt-1.5 text-[10px] font-semibold uppercase tracking-wider text-[#65676B] dark:text-[#8E95A0]">
            Data Tables
          </p>
          <button
            type="button"
            role="menuitem"
            onClick={() => run(onExportUsersCsv)}
            className="flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-left text-xs font-medium text-[#1C1E21] transition-colors hover:bg-[#F0F2F5] dark:text-[#E4E6EB] dark:hover:bg-[#1C1F26]"
          >
            <Users className="h-3.5 w-3.5 text-[#65676B]" />
            <span>Users CSV</span>
          </button>
          <button
            type="button"
            role="menuitem"
            onClick={() => run(onExportPaymentsCsv)}
            className="flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-left text-xs font-medium text-[#1C1E21] transition-colors hover:bg-[#F0F2F5] dark:text-[#E4E6EB] dark:hover:bg-[#1C1F26]"
          >
            <CreditCard className="h-3.5 w-3.5 text-[#65676B]" />
            <span>Payments CSV</span>
          </button>
          <button
            type="button"
            role="menuitem"
            onClick={() => run(onExportAuditCsv)}
            className="flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-left text-xs font-medium text-[#1C1E21] transition-colors hover:bg-[#F0F2F5] dark:text-[#E4E6EB] dark:hover:bg-[#1C1F26]"
          >
            <ScrollText className="h-3.5 w-3.5 text-[#65676B]" />
            <span>Audit Log CSV</span>
          </button>

          <div className="my-1.5 border-t border-[#E4E6EB] dark:border-[#2A2E35]" />
          <p className="px-2.5 pb-1 pt-1 text-[10px] font-semibold uppercase tracking-wider text-[#65676B] dark:text-[#8E95A0]">
            Security & Logs
          </p>
          <button
            type="button"
            role="menuitem"
            onClick={() => run(onExportForensicsCsv)}
            className="flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-left text-xs font-medium text-[#1C1E21] transition-colors hover:bg-[#F0F2F5] dark:text-[#E4E6EB] dark:hover:bg-[#1C1F26]"
          >
            <Fingerprint className="h-3.5 w-3.5 text-[#65676B]" />
            <span>Forensics CSV</span>
          </button>
          <button
            type="button"
            role="menuitem"
            onClick={() => run(onExportCookiesCsv)}
            className="flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-left text-xs font-medium text-[#1C1E21] transition-colors hover:bg-[#F0F2F5] dark:text-[#E4E6EB] dark:hover:bg-[#1C1F26]"
          >
            <Cookie className="h-3.5 w-3.5 text-[#65676B]" />
            <span>Cookie Audit CSV</span>
          </button>

          <div className="my-1.5 border-t border-[#E4E6EB] dark:border-[#2A2E35]" />
          <button
            type="button"
            role="menuitem"
            onClick={() => run(onExportJson)}
            className="flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-left text-xs font-semibold text-[#0084FF] transition-colors hover:bg-[#0084FF]/10"
          >
            <FileJson className="h-3.5 w-3.5" />
            <span>Full JSON Snapshot</span>
          </button>
        </div>
      )}
    </div>
  );
}
