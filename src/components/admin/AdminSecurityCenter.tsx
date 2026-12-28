import {
  Activity,
  AlertTriangle,
  ArrowUpRight,
  Cookie,
  Database,
  Download,
  Fingerprint,
  RefreshCw,
  ShieldCheck,
  Trash2,
} from 'lucide-react';
import type {
  AdminAccountSummary,
  CookieAuditSummary,
  GlobalSettings,
} from '../../../shared/types';
import { formatSafeNumber } from '../../../shared/types';

export interface SystemHealthData {
  ok: boolean;
  timestamp: number;
  nodeVersion: string;
  uptimeSeconds: number;
  memory: {
    rssMb: number;
    heapUsedMb: number;
    heapTotalMb: number;
  };
  persistenceMode: 'supabase' | 'memory';
  sockets: {
    activeUsers: number;
    activeUserSockets: number;
    adminStreams: number;
  };
  counts: {
    accounts: number;
    rooms: number;
    groupRooms: number;
    lockedRooms: number;
    cachedMessages: number;
    bans: number;
    pendingUpgrades: number;
    auditEntries: number;
  };
  cookies: CookieAuditSummary;
}

interface ForensicSummaryData {
  trackedUsers: number;
  totalEvents: number;
  sharedIpCount: number;
  sharedFingerprintCount: number;
  sharedIps: Array<{ ip: string; userIds: string[]; usernames: string[] }>;
  sharedFingerprints: Array<{ fingerprint: string; userIds: string[]; usernames: string[] }>;
}

interface AdminSecurityCenterProps {
  health: SystemHealthData | null;
  healthLoading: boolean;
  onRefreshHealth: () => void;
  settings: GlobalSettings;
  onUpdateSettings: (patch: Partial<GlobalSettings>, label: string) => void;
  accounts: AdminAccountSummary[];
  onOpenAccount: (account: AdminAccountSummary) => void;
  onViewRiskyAccounts: () => void;
  forensicSummary: ForensicSummaryData | null;
  onOpenAuditForensics: (drill: 'ips' | 'fingerprints' | null) => void;
  cookieSummary: CookieAuditSummary | null;
  cookieLoading: boolean;
  onRefreshCookies: () => void;
  onExportCookiesCsv: () => void;
  onClearCookies: () => void;
}

function formatUptime(totalSeconds: number): string {
  const s = Math.max(0, Math.floor(totalSeconds));
  const days = Math.floor(s / 86400);
  const hours = Math.floor((s % 86400) / 3600);
  const mins = Math.floor((s % 3600) / 60);
  if (days > 0) return `${days}d ${hours}h`;
  if (hours > 0) return `${hours}h ${mins}m`;
  return `${mins}m`;
}

export function AdminSecurityCenter({
  health,
  healthLoading,
  onRefreshHealth,
  settings,
  onUpdateSettings,
  accounts,
  onOpenAccount,
  onViewRiskyAccounts,
  forensicSummary,
  onOpenAuditForensics,
  cookieSummary,
  cookieLoading,
  onRefreshCookies,
  onExportCookiesCsv,
  onClearCookies,
}: AdminSecurityCenterProps) {
  const highRiskAccounts = accounts
    .filter((a) => a.riskLevel === 'high' || (a.riskScore ?? 0) >= 25)
    .sort((a, b) => (b.riskScore ?? 0) - (a.riskScore ?? 0))
    .slice(0, 6);

  const safetyToggles: Array<{
    key: keyof Pick<
      GlobalSettings,
      'maintenanceMode' | 'allowRegistrations' | 'pauseNewGroups' | 'blurUnpaidContent'
    >;
    label: string;
    description: string;
    invertTone?: boolean;
  }> = [
    {
      key: 'maintenanceMode',
      label: 'Maintenance mode',
      description: 'Pause normal chat actions while running updates.',
      invertTone: true,
    },
    {
      key: 'allowRegistrations',
      label: 'Allow registrations',
      description: 'Permit new users to create SafeChat accounts.',
    },
    {
      key: 'pauseNewGroups',
      label: 'Pause new groups',
      description: 'Prevent creating new group conversations temporarily.',
      invertTone: true,
    },
    {
      key: 'blurUnpaidContent',
      label: 'Blur unpaid media',
      description: 'Keep locked media blurred until accounts upgrade.',
    },
  ];

  const activeCookieSummary = cookieSummary ?? health?.cookies ?? null;

  return (
    <div className="space-y-5">
      {/* Header row */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="font-display text-base font-bold text-[#1C1E21] dark:text-white">
            Security & System Health
          </h2>
          <p className="mt-0.5 text-xs text-[#65676B] dark:text-[#A0A6AE]">
            Live server diagnostics, emergency safety switches, high-risk accounts, and session-cookie privacy overview.
          </p>
        </div>
        <button
          type="button"
          disabled={healthLoading}
          onClick={onRefreshHealth}
          className="inline-flex min-h-[34px] items-center gap-1.5 rounded-lg border border-[#E4E6EB] bg-white px-3 text-xs font-semibold text-[#1C1E21] hover:bg-[#F0F2F5] disabled:opacity-60 dark:border-[#2A2E35] dark:bg-[#14171D] dark:text-white dark:hover:bg-[#1C1F26]"
        >
          <RefreshCw className={`h-3.5 w-3.5 ${healthLoading ? 'animate-spin' : ''}`} />
          <span>{healthLoading ? 'Checking...' : 'Check health'}</span>
        </button>
      </div>

      {/* KPI Strip */}
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <div className="rounded-xl border border-[#E4E6EB] bg-white p-4 dark:border-[#2A2E35] dark:bg-[#14171D]">
          <p className="text-xs text-[#65676B] dark:text-[#A0A6AE]">Server uptime</p>
          <p className="mt-1.5 font-mono text-2xl font-bold tabular-nums text-[#16A34A]">
            {health ? formatUptime(health.uptimeSeconds) : '—'}
          </p>
          <p className="mt-1 font-mono text-[11px] text-[#8E95A0]">
            {health ? health.nodeVersion : 'Loading...'}
          </p>
        </div>

        <div className="rounded-xl border border-[#E4E6EB] bg-white p-4 dark:border-[#2A2E35] dark:bg-[#14171D]">
          <p className="text-xs text-[#65676B] dark:text-[#A0A6AE]">Memory usage</p>
          <p className="mt-1.5 font-mono text-2xl font-bold tabular-nums text-[#1C1E21] dark:text-white">
            {health ? `${health.memory.rssMb} MB` : '—'}
          </p>
          <p className="mt-1 font-mono text-[11px] text-[#8E95A0]">
            {health ? `Heap ${health.memory.heapUsedMb}/${health.memory.heapTotalMb} MB` : 'Loading...'}
          </p>
        </div>

        <div className="rounded-xl border border-[#E4E6EB] bg-white p-4 dark:border-[#2A2E35] dark:bg-[#14171D]">
          <p className="text-xs text-[#65676B] dark:text-[#A0A6AE]">Live sockets</p>
          <p className="mt-1.5 font-mono text-2xl font-bold tabular-nums text-[#0084FF]">
            {health ? health.sockets.activeUserSockets : '—'}
          </p>
          <p className="mt-1 font-mono text-[11px] text-[#8E95A0]">
            {health
              ? `${health.sockets.activeUsers} users · ${health.sockets.adminStreams} admin`
              : 'Loading...'}
          </p>
        </div>

        <div className="rounded-xl border border-[#E4E6EB] bg-white p-4 dark:border-[#2A2E35] dark:bg-[#14171D]">
          <p className="text-xs text-[#65676B] dark:text-[#A0A6AE]">Risk & active bans</p>
          <p
            className={`mt-1.5 font-mono text-2xl font-bold tabular-nums ${
              highRiskAccounts.length > 0 ? 'text-rose-600 dark:text-rose-400' : 'text-[#1C1E21] dark:text-white'
            }`}
          >
            {highRiskAccounts.length} / {health?.counts.bans ?? accounts.filter((a) => a.banned).length}
          </p>
          <p className="mt-1 text-[11px] text-[#8E95A0]">Flagged accounts / bans</p>
        </div>
      </div>

      {/* Infrastructure diagnostics strip */}
      <div className="flex flex-wrap items-center gap-x-6 gap-y-2 rounded-xl border border-[#E4E6EB] bg-white px-4 py-3 text-xs dark:border-[#2A2E35] dark:bg-[#14171D]">
        <span className="inline-flex items-center gap-1.5 font-medium text-[#1C1E21] dark:text-white">
          <Database className="h-3.5 w-3.5 text-[#0084FF]" />
          Storage:{' '}
          <span className="font-mono font-semibold">
            {health?.persistenceMode === 'supabase' ? 'Supabase DB' : 'In-Memory'}
          </span>
        </span>
        <span className="inline-flex items-center gap-1.5 text-[#65676B] dark:text-[#A0A6AE]">
          <Activity className="h-3.5 w-3.5" />
          Rooms:{' '}
          <span className="font-mono tabular-nums text-[#1C1E21] dark:text-white">
            {health ? `${health.counts.rooms} (${health.counts.groupRooms} groups, ${health.counts.lockedRooms} locked)` : '—'}
          </span>
        </span>
        <span className="text-[#65676B] dark:text-[#A0A6AE]">
          Audit log:{' '}
          <span className="font-mono tabular-nums text-[#1C1E21] dark:text-white">
            {health ? health.counts.auditEntries : '—'}
          </span>
        </span>
        <span className="text-[#65676B] dark:text-[#A0A6AE]">
          Cached messages:{' '}
          <span className="font-mono tabular-nums text-[#1C1E21] dark:text-white">
            {health ? health.counts.cachedMessages : '—'}
          </span>
        </span>
      </div>

      {/* Safety toggles */}
      <section className="rounded-xl border border-[#E4E6EB] bg-white p-5 dark:border-[#2A2E35] dark:bg-[#14171D]">
        <div className="mb-3 flex items-center gap-2">
          <ShieldCheck className="h-4 w-4 text-[#0084FF]" />
          <h3 className="font-display text-sm font-bold text-[#1C1E21] dark:text-white">
            Quick Safety Controls
          </h3>
        </div>
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          {safetyToggles.map((item) => {
            const enabled = Boolean(settings[item.key]);
            const warningActive = item.invertTone ? enabled : !enabled;
            return (
              <div
                key={item.key}
                className="flex flex-col justify-between gap-3 rounded-lg border border-[#E4E6EB] p-3.5 dark:border-[#2A2E35]"
              >
                <div>
                  <p className="text-xs font-semibold text-[#1C1E21] dark:text-white">{item.label}</p>
                  <p className="mt-0.5 text-[11px] leading-relaxed text-[#65676B] dark:text-[#A0A6AE]">
                    {item.description}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => onUpdateSettings({ [item.key]: !enabled }, item.label)}
                  className={`inline-flex w-fit items-center rounded-md px-2.5 py-1 text-[11px] font-semibold transition-colors ${
                    warningActive
                      ? 'bg-amber-500/15 text-amber-700 hover:bg-amber-500/25 dark:text-amber-300'
                      : 'bg-[#16A34A]/15 text-[#15803D] hover:bg-[#16A34A]/25 dark:text-[#4ADE80]'
                  }`}
                >
                  {enabled ? 'Enabled — Click to turn off' : 'Off — Click to enable'}
                </button>
              </div>
            );
          })}
        </div>
      </section>

      {/* Two-column risk & forensics */}
      <div className="grid gap-5 lg:grid-cols-2">
        {/* High-risk accounts queue */}
        <section className="rounded-xl border border-[#E4E6EB] bg-white p-5 dark:border-[#2A2E35] dark:bg-[#14171D]">
          <div className="mb-3 flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <AlertTriangle className="h-4 w-4 text-rose-500" />
              <h3 className="font-display text-sm font-bold text-[#1C1E21] dark:text-white">
                High-Risk Accounts Queue
              </h3>
            </div>
            <button
              type="button"
              onClick={onViewRiskyAccounts}
              className="inline-flex items-center gap-1 text-xs font-semibold text-[#0084FF] hover:underline"
            >
              View all
              <ArrowUpRight className="h-3.5 w-3.5" />
            </button>
          </div>

          {highRiskAccounts.length === 0 ? (
            <div className="rounded-lg border border-dashed border-[#E4E6EB] px-4 py-6 text-center text-xs text-[#65676B] dark:border-[#2A2E35] dark:text-[#A0A6AE]">
              No high-risk accounts right now. All accounts are below the risk threshold.
            </div>
          ) : (
            <div className="divide-y divide-[#E4E6EB] dark:divide-[#2A2E35]">
              {highRiskAccounts.map((acc) => (
                <button
                  key={acc.userId}
                  type="button"
                  onClick={() => onOpenAccount(acc)}
                  className="flex w-full items-center justify-between gap-3 py-2.5 text-left transition-colors hover:bg-[#F8F9FB] dark:hover:bg-[#191C23]"
                >
                  <div className="min-w-0">
                    <p className="truncate text-xs font-semibold text-[#1C1E21] dark:text-white">
                      {acc.username}{' '}
                      <span className="font-mono font-normal text-[#8E95A0]">
                        {formatSafeNumber(acc.safeNumber)}
                      </span>
                    </p>
                    <p className="truncate text-[11px] text-[#65676B] dark:text-[#A0A6AE]">
                      {(acc.riskReasons ?? []).slice(0, 2).join(' · ') || 'Elevated risk score'}
                    </p>
                  </div>
                  <span
                    className={`shrink-0 rounded px-2 py-0.5 font-mono text-[11px] font-bold tabular-nums ${
                      acc.riskLevel === 'high'
                        ? 'bg-rose-500/15 text-rose-700 dark:text-rose-300'
                        : 'bg-amber-500/15 text-amber-700 dark:text-amber-300'
                    }`}
                  >
                    Risk {acc.riskScore ?? 0}
                  </span>
                </button>
              ))}
            </div>
          )}
        </section>

        {/* Shared IP / Device Fraud Summary */}
        <section className="rounded-xl border border-[#E4E6EB] bg-white p-5 dark:border-[#2A2E35] dark:bg-[#14171D]">
          <div className="mb-3 flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Fingerprint className="h-4 w-4 text-[#0084FF]" />
              <h3 className="font-display text-sm font-bold text-[#1C1E21] dark:text-white">
                Shared IP & Device Summary
              </h3>
            </div>
            <button
              type="button"
              onClick={() => onOpenAuditForensics(null)}
              className="inline-flex items-center gap-1 text-xs font-semibold text-[#0084FF] hover:underline"
            >
              Open Audit
              <ArrowUpRight className="h-3.5 w-3.5" />
            </button>
          </div>

          <div className="mb-3 grid grid-cols-2 gap-2.5">
            <button
              type="button"
              onClick={() => onOpenAuditForensics('ips')}
              className="rounded-lg border border-[#E4E6EB] p-3 text-left transition-colors hover:border-amber-500/40 dark:border-[#2A2E35]"
            >
              <p className="text-[11px] text-[#65676B] dark:text-[#A0A6AE]">Shared IPs</p>
              <p className="mt-0.5 font-mono text-xl font-bold tabular-nums text-amber-600 dark:text-amber-400">
                {forensicSummary?.sharedIpCount ?? 0}
              </p>
            </button>
            <button
              type="button"
              onClick={() => onOpenAuditForensics('fingerprints')}
              className="rounded-lg border border-[#E4E6EB] p-3 text-left transition-colors hover:border-rose-500/40 dark:border-[#2A2E35]"
            >
              <p className="text-[11px] text-[#65676B] dark:text-[#A0A6AE]">Shared devices</p>
              <p className="mt-0.5 font-mono text-xl font-bold tabular-nums text-rose-600 dark:text-rose-400">
                {forensicSummary?.sharedFingerprintCount ?? 0}
              </p>
            </button>
          </div>

          {forensicSummary && (forensicSummary.sharedIps.length > 0 || forensicSummary.sharedFingerprints.length > 0) ? (
            <div className="space-y-1.5 text-[11px] text-[#65676B] dark:text-[#A0A6AE]">
              {forensicSummary.sharedIps.slice(0, 3).map((item) => (
                <div key={item.ip} className="flex items-center justify-between gap-2 rounded-md bg-[#F8F9FB] px-2.5 py-1.5 dark:bg-[#191C23]">
                  <span className="truncate font-mono text-[#1C1E21] dark:text-white">{item.ip}</span>
                  <span className="truncate">{item.usernames.join(', ')}</span>
                </div>
              ))}
              {forensicSummary.sharedFingerprints.slice(0, 2).map((item) => (
                <div key={item.fingerprint} className="flex items-center justify-between gap-2 rounded-md bg-rose-500/[0.06] px-2.5 py-1.5">
                  <span className="truncate font-mono text-rose-700 dark:text-rose-300">
                    Device {item.fingerprint.slice(0, 10)}
                  </span>
                  <span className="truncate text-[#1C1E21] dark:text-[#E4E6EB]">
                    {item.usernames.join(', ')}
                  </span>
                </div>
              ))}
            </div>
          ) : (
            <p className="text-xs text-[#65676B] dark:text-[#A0A6AE]">
              No overlapping IP addresses or device fingerprints detected across accounts.
            </p>
          )}
        </section>
      </div>

      {/* Cookie Audit Snapshot */}
      <section className="rounded-xl border border-[#E4E6EB] bg-white p-5 dark:border-[#2A2E35] dark:bg-[#14171D]">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-start gap-2.5">
            <Cookie className="mt-0.5 h-4 w-4 shrink-0 text-[#0084FF]" />
            <div>
              <h3 className="font-display text-sm font-bold text-[#1C1E21] dark:text-white">
                Cookie Privacy Snapshot
              </h3>
              <p className="mt-0.5 text-xs text-[#65676B] dark:text-[#A0A6AE]">
                Sensitive authentication and session cookies are always redacted and fingerprinted — raw cookie tokens are never logged or exported.
              </p>
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              disabled={cookieLoading}
              onClick={onRefreshCookies}
              className="inline-flex min-h-[32px] items-center gap-1.5 rounded-lg border border-[#E4E6EB] bg-white px-2.5 text-xs font-semibold text-[#1C1E21] hover:bg-[#F0F2F5] disabled:opacity-60 dark:border-[#2A2E35] dark:bg-[#191C23] dark:text-white"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${cookieLoading ? 'animate-spin' : ''}`} />
              Refresh
            </button>
            <button
              type="button"
              onClick={onExportCookiesCsv}
              className="inline-flex min-h-[32px] items-center gap-1.5 rounded-lg bg-[#0084FF] px-2.5 text-xs font-semibold text-white hover:bg-[#0073E0]"
            >
              <Download className="h-3.5 w-3.5" />
              CSV
            </button>
            <button
              type="button"
              onClick={onClearCookies}
              className="inline-flex min-h-[32px] items-center gap-1.5 rounded-lg border border-rose-500/30 bg-white px-2.5 text-xs font-semibold text-rose-600 hover:bg-rose-50 dark:bg-[#191C23] dark:text-rose-400"
            >
              <Trash2 className="h-3.5 w-3.5" />
              Clear
            </button>
          </div>
        </div>

        <div className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-4">
          <div className="rounded-lg bg-[#F8F9FB] px-3 py-2.5 dark:bg-[#191C23]">
            <p className="text-[11px] text-[#65676B] dark:text-[#A0A6AE]">Total events</p>
            <p className="mt-0.5 font-mono text-lg font-bold tabular-nums text-[#1C1E21] dark:text-white">
              {activeCookieSummary?.totalEvents ?? 0}
            </p>
          </div>
          <div className="rounded-lg bg-[#F8F9FB] px-3 py-2.5 dark:bg-[#191C23]">
            <p className="text-[11px] text-[#65676B] dark:text-[#A0A6AE]">Unique names</p>
            <p className="mt-0.5 font-mono text-lg font-bold tabular-nums text-[#1C1E21] dark:text-white">
              {activeCookieSummary?.uniqueCookieNames ?? 0}
            </p>
          </div>
          <div className="rounded-lg bg-[#F8F9FB] px-3 py-2.5 dark:bg-[#191C23]">
            <p className="text-[11px] text-[#65676B] dark:text-[#A0A6AE]">Redacted auth events</p>
            <p className="mt-0.5 font-mono text-lg font-bold tabular-nums text-[#16A34A]">
              {activeCookieSummary?.redactedAuthEvents ?? 0}
            </p>
          </div>
          <div className="rounded-lg bg-[#F8F9FB] px-3 py-2.5 dark:bg-[#191C23]">
            <p className="text-[11px] text-[#65676B] dark:text-[#A0A6AE]">Rejected origins</p>
            <p className={`mt-0.5 font-mono text-lg font-bold tabular-nums ${(activeCookieSummary?.rejectedOriginEvents ?? 0) > 0 ? 'text-rose-600 dark:text-rose-400' : 'text-[#1C1E21] dark:text-white'}`}>
              {activeCookieSummary?.rejectedOriginEvents ?? 0}
            </p>
          </div>
        </div>
      </section>
    </div>
  );
}
