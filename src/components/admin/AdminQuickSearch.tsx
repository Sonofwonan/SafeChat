import { useEffect, useMemo, useRef, useState } from 'react';
import { ArrowRight, Download, Search, User, X } from 'lucide-react';
import type { AdminAccountSummary } from '../../../shared/types';
import { formatSafeNumber } from '../../../shared/types';

export interface QuickNavItem {
  id: string;
  label: string;
  group: string;
  icon: typeof Search;
}

export interface QuickExportItem {
  id: string;
  label: string;
  description: string;
  action: () => void;
}

interface AdminQuickSearchProps {
  navItems: QuickNavItem[];
  exportItems: QuickExportItem[];
  accounts: AdminAccountSummary[];
  onNavigateTab: (tabId: string) => void;
  onOpenAccount: (account: AdminAccountSummary) => void;
}

interface PaletteEntry {
  key: string;
  section: 'Pages' | 'Accounts' | 'Exports';
  title: string;
  subtitle: string;
  onSelect: () => void;
}

export function AdminQuickSearch({
  navItems,
  exportItems,
  accounts,
  onNavigateTab,
  onOpenAccount,
}: AdminQuickSearchProps) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [activeIndex, setActiveIndex] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    function onGlobalKeyDown(e: KeyboardEvent) {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setOpen((prev) => !prev);
      } else if (e.key === 'Escape' && open) {
        setOpen(false);
      }
    }
    window.addEventListener('keydown', onGlobalKeyDown);
    return () => window.removeEventListener('keydown', onGlobalKeyDown);
  }, [open]);

  useEffect(() => {
    if (open) {
      setQuery('');
      setActiveIndex(0);
      setTimeout(() => inputRef.current?.focus(), 0);
    }
  }, [open]);

  const entries = useMemo<PaletteEntry[]>(() => {
    const q = query.trim().toLowerCase();
    const out: PaletteEntry[] = [];

    for (const item of navItems) {
      if (!q || item.label.toLowerCase().includes(q) || item.group.toLowerCase().includes(q)) {
        out.push({
          key: `nav-${item.id}`,
          section: 'Pages',
          title: item.label,
          subtitle: item.group,
          onSelect: () => onNavigateTab(item.id),
        });
      }
    }

    const matchingAccounts = q
      ? accounts
          .filter(
            (a) =>
              a.username.toLowerCase().includes(q) ||
              a.fullName.toLowerCase().includes(q) ||
              a.safeNumber.toLowerCase().includes(q) ||
              a.country.toLowerCase().includes(q)
          )
          .slice(0, 6)
      : accounts.slice(0, 4);

    for (const acc of matchingAccounts) {
      out.push({
        key: `acc-${acc.userId}`,
        section: 'Accounts',
        title: acc.username,
        subtitle: `${formatSafeNumber(acc.safeNumber)} · ${acc.planId}${acc.banned ? ' · Banned' : acc.online ? ' · Online' : ''}`,
        onSelect: () => onOpenAccount(acc),
      });
    }

    for (const exp of exportItems) {
      if (!q || exp.label.toLowerCase().includes(q) || exp.description.toLowerCase().includes(q)) {
        out.push({
          key: `exp-${exp.id}`,
          section: 'Exports',
          title: exp.label,
          subtitle: exp.description,
          onSelect: exp.action,
        });
      }
    }

    return out;
  }, [query, navItems, exportItems, accounts, onNavigateTab, onOpenAccount]);

  useEffect(() => {
    setActiveIndex(0);
  }, [query]);

  function handleKeyDown(e: React.KeyboardEvent<HTMLInputElement>) {
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      setActiveIndex((i) => (entries.length === 0 ? 0 : (i + 1) % entries.length));
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setActiveIndex((i) => (entries.length === 0 ? 0 : (i - 1 + entries.length) % entries.length));
    } else if (e.key === 'Enter' && entries[activeIndex]) {
      e.preventDefault();
      const chosen = entries[activeIndex];
      setOpen(false);
      chosen.onSelect();
    }
  }

  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        className="inline-flex min-h-[36px] min-w-[160px] items-center justify-between gap-2 rounded-lg border border-[#E4E6EB] bg-[#F5F6F8] px-3 text-xs text-[#65676B] transition-colors hover:border-[#CCD0D5] hover:text-[#1C1E21] sm:min-w-[220px] dark:border-[#2A2E35] dark:bg-[#191C23] dark:text-[#A0A6AE] dark:hover:text-white"
      >
        <span className="flex items-center gap-2">
          <Search className="h-3.5 w-3.5 shrink-0" />
          <span className="truncate">Quick find...</span>
        </span>
        <kbd className="hidden rounded border border-[#D4D7DD] bg-white px-1.5 py-0.5 font-mono text-[10px] font-medium text-[#65676B] sm:inline dark:border-[#343942] dark:bg-[#111318] dark:text-[#A0A6AE]">
          Ctrl K
        </kbd>
      </button>

      {open && (
        <div
          className="fixed inset-0 z-50 flex items-start justify-center bg-black/45 px-4 pt-[12vh] backdrop-blur-[1px]"
          onMouseDown={(e) => {
            if (e.target === e.currentTarget) setOpen(false);
          }}
        >
          <div className="w-full max-w-lg overflow-hidden rounded-2xl border border-[#E4E6EB] bg-white shadow-2xl dark:border-[#2A2E35] dark:bg-[#14171D]">
            <div className="flex items-center gap-2.5 border-b border-[#E4E6EB] px-4 py-3 dark:border-[#2A2E35]">
              <Search className="h-4 w-4 shrink-0 text-[#65676B]" />
              <input
                ref={inputRef}
                type="text"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                onKeyDown={handleKeyDown}
                placeholder="Jump to page, find a user, or run an export..."
                className="w-full bg-transparent text-sm text-[#1C1E21] placeholder-[#8E95A0] focus:outline-none dark:text-white"
              />
              <button
                type="button"
                onClick={() => setOpen(false)}
                aria-label="Close quick find"
                className="rounded-lg p-1 text-[#65676B] hover:bg-[#F0F2F5] dark:hover:bg-[#1C1F26]"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="safechat-scroll max-h-[380px] overflow-y-auto p-2">
              {entries.length === 0 ? (
                <p className="px-3 py-8 text-center text-xs text-[#65676B] dark:text-[#A0A6AE]">
                  No matching pages, accounts, or exports.
                </p>
              ) : (
                (['Pages', 'Accounts', 'Exports'] as const).map((section) => {
                  const group = entries
                    .map((entry, idx) => ({ entry, idx }))
                    .filter((item) => item.entry.section === section);
                  if (group.length === 0) return null;
                  return (
                    <div key={section} className="mb-2 last:mb-0">
                      <p className="px-2.5 pb-1 pt-1.5 text-[10px] font-semibold uppercase tracking-wider text-[#65676B] dark:text-[#8E95A0]">
                        {section}
                      </p>
                      {group.map(({ entry, idx }) => {
                        const selected = idx === activeIndex;
                        return (
                          <button
                            key={entry.key}
                            type="button"
                            onMouseEnter={() => setActiveIndex(idx)}
                            onClick={() => {
                              setOpen(false);
                              entry.onSelect();
                            }}
                            className={`flex w-full items-center justify-between gap-3 rounded-xl px-2.5 py-2 text-left transition-colors ${
                              selected
                                ? 'bg-[#0084FF]/10 text-[#0084FF]'
                                : 'text-[#1C1E21] hover:bg-[#F0F2F5] dark:text-[#E4E6EB] dark:hover:bg-[#1C1F26]'
                            }`}
                          >
                            <div className="flex min-w-0 items-center gap-2.5">
                              {section === 'Accounts' ? (
                                <User className="h-4 w-4 shrink-0 opacity-75" />
                              ) : section === 'Exports' ? (
                                <Download className="h-4 w-4 shrink-0 opacity-75" />
                              ) : (
                                <ArrowRight className="h-4 w-4 shrink-0 opacity-75" />
                              )}
                              <div className="min-w-0">
                                <p className="truncate text-xs font-semibold">{entry.title}</p>
                                <p className="truncate text-[11px] opacity-70">{entry.subtitle}</p>
                              </div>
                            </div>
                            <span className="shrink-0 font-mono text-[10px] opacity-55">
                              {selected ? 'Enter' : ''}
                            </span>
                          </button>
                        );
                      })}
                    </div>
                  );
                })
              )}
            </div>
          </div>
        </div>
      )}
    </>
  );
}
