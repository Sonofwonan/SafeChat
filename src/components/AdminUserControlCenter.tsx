import { FormEvent, useCallback, useEffect, useState } from 'react';
import {
  Activity,
  ArrowLeft,
  Ban,
  Bell,
  BellOff,
  Camera,
  Check,
  Clock,
  Copy,
  Cpu,
  CreditCard,
  Download,
  Film,
  Fingerprint,
  Globe,
  KeyRound,
  Lock,
  LogOut,
  MapPin,
  MessageSquare,
  RefreshCw,
  Shield,
  ShieldAlert,
  ShieldBan,
  ShieldCheck,
  SlidersHorizontal,
  Smartphone,
  Trash2,
  Unlock,
  UserCheck,
  UserX,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import type {
  AdminAccountSummary,
  AdminUserDetail,
  DisappearingTimer,
  GlobalSettings,
  GroupInviteAudience,
  PlanId,
  PrivacyAudience,
  SpamReportStatus,
  UserForensicEventType,
  UserPrivacySettings,
} from '../../shared/types';
import {
  DEFAULT_IDLE_TIMEOUT_MINUTES,
  MAX_IDLE_TIMEOUT_MINUTES,
  formatIdleTimeoutLabel,
  formatIdleTimeoutShort,
  formatSafeNumber,
} from '../../shared/types';
import { Avatar } from './Avatar';

type ControlSection = 'overview' | 'security' | 'controls' | 'plan' | 'activity';

interface AdminUserControlCenterProps {
  account: AdminAccountSummary;
  globalSettings?: GlobalSettings;
  adminFetch: (path: string, init?: RequestInit) => Promise<any>;
  showToast: (text: string, tone?: 'success' | 'error') => void;
  onClose: () => void;
  onRefreshSnapshot: () => Promise<void> | void;
  onResetPassword: (acc: AdminAccountSummary) => void;
  onForceLogout: (acc: AdminAccountSummary) => Promise<void>;
  onDeleteAccount: (acc: AdminAccountSummary) => Promise<void>;
  onUserAction: (
    userId: string,
    userName: string,
    action: 'mute' | 'unmute' | 'kick' | 'ban' | 'restrict' | 'unrestrict' | 'plan',
    extra?: { minutes?: number; planId?: PlanId; reason?: string }
  ) => Promise<void>;
  onUnban: (userId: string) => Promise<void>;
  onResolveUpgrade: (id: string, decision: 'approve' | 'decline', adminNote?: string) => Promise<void>;
  onUpdateReportStatus: (id: string, status: SpamReportStatus) => Promise<void>;
  onOpenRoom?: (roomId: string) => void;
  onCopy: (text: string) => void;
}

const AUDIENCE_OPTIONS: Array<{ value: PrivacyAudience; label: string }> = [
  { value: 'everyone', label: 'Everyone' },
  { value: 'contacts', label: 'Contacts only' },
  { value: 'nobody', label: 'Nobody' },
];

const GROUP_AUDIENCE_OPTIONS: Array<{ value: GroupInviteAudience; label: string }> = [
  { value: 'everyone', label: 'Everyone' },
  { value: 'contacts', label: 'Contacts only' },
];

const TIMER_OPTIONS: Array<{ value: DisappearingTimer; label: string }> = [
  { value: 'off', label: 'Off' },
  { value: '1h', label: '1 hour' },
  { value: '24h', label: '24 hours' },
  { value: '7d', label: '7 days' },
  { value: '90d', label: '90 days' },
];

function formatDateTime(ts?: number | null): string {
  if (!ts) return '—';
  return new Date(ts).toLocaleString(undefined, {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  });
}

function formatRelative(ts?: number | null): string {
  if (!ts) return '—';
  const diff = Date.now() - ts;
  if (diff < 60_000) return 'just now';
  if (diff < 3_600_000) return `${Math.floor(diff / 60_000)}m ago`;
  if (diff < 86_400_000) return `${Math.floor(diff / 3_600_000)}h ago`;
  return `${Math.floor(diff / 86_400_000)}d ago`;
}

function planLabel(planId: PlanId): string {
  if (planId === 'business') return 'Plus';
  if (planId === 'pro') return 'Standard';
  return 'Free';
}

function formatForensicEventLabel(type: UserForensicEventType): string {
  switch (type) {
    case 'register':
      return 'Account Created';
    case 'login':
      return 'Signed In';
    case 'online':
      return 'Came Online';
    case 'logout':
      return 'Signed Out';
    case 'profile_update':
      return 'Profile Updated';
    case 'recovery_key':
      return 'Recovery Key';
    case 'upgrade_request':
      return 'Payment Request';
    case 'support_message':
      return 'Support Message';
    case 'report':
      return 'Safety Report';
    case 'group_create':
      return 'Created Group';
    case 'group_join':
      return 'Joined Group';
    case 'call_start':
      return 'Started Call';
    default:
      return type;
  }
}

export function AdminUserControlCenter({
  account,
  globalSettings,
  adminFetch,
  showToast,
  onClose,
  onRefreshSnapshot,
  onResetPassword,
  onForceLogout,
  onDeleteAccount,
  onUserAction,
  onUnban,
  onResolveUpgrade,
  onUpdateReportStatus,
  onOpenRoom,
  onCopy,
}: AdminUserControlCenterProps) {
  const [section, setSection] = useState<ControlSection>('overview');
  const [detail, setDetail] = useState<AdminUserDetail | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [busyKey, setBusyKey] = useState<string | null>(null);
  const [creditAmountDraft, setCreditAmountDraft] = useState('');
  const [creditReasonDraft, setCreditReasonDraft] = useState('');
  const [banReasonDraft, setBanReasonDraft] = useState('');
  const [customTimeoutInput, setCustomTimeoutInput] = useState('');
  const [reviewTarget, setReviewTarget] = useState<{ id: string; decision: 'approve' | 'decline' } | null>(null);
  const [reviewNote, setReviewNote] = useState('');

  const [profileDraft, setProfileDraft] = useState({
    fullName: account.fullName,
    username: account.username,
    country: account.country,
    town: account.town,
    about: account.about,
  });

  const liveAcc = detail?.account ?? account;
  const isMuted = Boolean(liveAcc.mutedUntil && liveAcc.mutedUntil > Date.now());
  const globalCamObs = globalSettings?.cameraObsEnabled !== false;
  const globalUploaded = globalSettings?.uploadedVideoEnabled !== false;
  const globalRes = globalSettings?.resolutionToggleEnabled !== false;

  const loadDetail = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const data = await adminFetch(`/api/admin/accounts/${encodeURIComponent(account.userId)}/detail`);
      if (data?.detail) {
        const d = data.detail as AdminUserDetail;
        setDetail(d);
        setProfileDraft({
          fullName: d.account.fullName,
          username: d.account.username,
          country: d.account.country,
          town: d.account.town,
          about: d.account.about,
        });
        setCustomTimeoutInput(String(d.account.idleTimeoutMinutes ?? DEFAULT_IDLE_TIMEOUT_MINUTES));
      } else {
        setError('Could not load user details.');
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to connect to server.');
    } finally {
      setLoading(false);
    }
  }, [account.userId, adminFetch]);

  useEffect(() => {
    void loadDetail();
  }, [loadDetail]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  async function runAndReload(key: string, fn: () => Promise<void>) {
    setBusyKey(key);
    try {
      await fn();
      await onRefreshSnapshot();
      await loadDetail();
    } finally {
      setBusyKey(null);
    }
  }

  async function saveProfile(e: FormEvent) {
    e.preventDefault();
    await runAndReload('profile', async () => {
      try {
        await adminFetch(`/api/admin/accounts/${encodeURIComponent(liveAcc.userId)}`, {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(profileDraft),
        });
        showToast(`Saved profile for ${profileDraft.username}.`);
      } catch (err) {
        showToast(err instanceof Error ? err.message : 'Failed to save profile.', 'error');
      }
    });
  }

  async function toggleFeature(
    key: 'cameraObsEnabled' | 'uploadedVideoEnabled' | 'resolutionToggleEnabled',
    label: string
  ) {
    const nextValue = !(liveAcc[key] !== false);
    await runAndReload(key, async () => {
      try {
        await adminFetch(`/api/admin/accounts/${encodeURIComponent(liveAcc.userId)}`, {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ [key]: nextValue }),
        });
        showToast(`${label} turned ${nextValue ? 'on' : 'off'} for ${liveAcc.username}.`);
      } catch (err) {
        showToast(err instanceof Error ? err.message : 'Could not update feature.', 'error');
      }
    });
  }

  async function setIdleTimeout(minutes: number) {
    const rounded = Math.round(minutes);
    if (!Number.isFinite(rounded) || rounded < 0 || rounded > MAX_IDLE_TIMEOUT_MINUTES) {
      showToast(`Enter 0 (Never) or 1–${MAX_IDLE_TIMEOUT_MINUTES} minutes.`, 'error');
      return;
    }
    await runAndReload('timeout', async () => {
      try {
        await adminFetch(`/api/admin/accounts/${encodeURIComponent(liveAcc.userId)}`, {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ idleTimeoutMinutes: rounded }),
        });
        showToast(`Inactivity timeout set to ${formatIdleTimeoutLabel(rounded)}.`);
      } catch (err) {
        showToast(err instanceof Error ? err.message : 'Could not update timeout.', 'error');
      }
    });
  }

  async function updatePrivacy(patch: Partial<UserPrivacySettings>, label: string) {
    await runAndReload(`privacy-${label}`, async () => {
      try {
        await adminFetch(`/api/admin/accounts/${encodeURIComponent(liveAcc.userId)}/privacy`, {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(patch),
        });
        showToast(`Updated ${label} for ${liveAcc.username}.`);
      } catch (err) {
        showToast(err instanceof Error ? err.message : 'Could not update privacy setting.', 'error');
      }
    });
  }

  async function exportUserForensics(format: 'csv' | 'json') {
    setBusyKey(`export-${format}`);
    try {
      const res = await fetch(
        `/api/admin/forensics/export?format=${format}&userId=${encodeURIComponent(liveAcc.userId)}`,
        {
          credentials: 'same-origin',
          headers: { 'X-Requested-With': 'SafeChat' },
        }
      );
      if (!res.ok) {
        const errData = await res.json().catch(() => ({}));
        throw new Error(errData.error || 'Export failed.');
      }
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = `safechat-forensics-${liveAcc.username.replace(/[^a-zA-Z0-9_-]/g, '') || 'user'}-${new Date().toISOString().slice(0, 10)}.${format}`;
      link.click();
      URL.revokeObjectURL(url);
      showToast(`Exported ${liveAcc.username}'s forensic log (${format.toUpperCase()}).`);
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Export failed.', 'error');
    } finally {
      setBusyKey(null);
    }
  }

  async function postSecurityAction(path: string, key: string, successMsg: string, method = 'POST') {
    await runAndReload(key, async () => {
      try {
        await adminFetch(path, { method });
        showToast(successMsg);
      } catch (err) {
        showToast(err instanceof Error ? err.message : 'Action failed.', 'error');
      }
    });
  }

  const security = detail?.security;
  const forensics = detail?.forensics;
  const latestForensic = forensics?.latest;
  const privacy = detail?.privacy;
  const blockedUsers = detail?.blockedUsers ?? [];
  const rooms = detail?.rooms ?? [];
  const upgrades = detail?.upgrades ?? [];
  const reports = detail?.reports ?? [];
  const audit = detail?.audit ?? [];
  const pendingUpgradesCount = upgrades.filter((u) => u.status === 'pending').length;
  const openReportsCount = reports.filter((r) => r.status === 'open').length;

  const NAV_TABS: Array<{ id: ControlSection; label: string; badge?: number; icon: typeof Shield }> = [
    { id: 'overview', label: 'Overview', icon: UserCheck },
    {
      id: 'security',
      label: 'Security & Enrollments',
      badge: security && (security.lockedUntil || security.strikes > 0) ? 1 : undefined,
      icon: Shield,
    },
    { id: 'controls', label: 'Controls & Privacy', icon: SlidersHorizontal },
    { id: 'plan', label: 'Plan & Payments', badge: pendingUpgradesCount || undefined, icon: CreditCard },
    { id: 'activity', label: 'Activity & Rooms', badge: openReportsCount || undefined, icon: Activity },
  ];

  return (
    <div
      className="fixed inset-0 z-50 flex flex-col bg-[#F5F6F8] dark:bg-[#0D0F14]"
      role="dialog"
      aria-modal="true"
      aria-label={`User Control Center for ${liveAcc.username}`}
    >
      {/* Top Sticky Header */}
      <header className="shrink-0 border-b border-[#E4E6EB] bg-white px-4 py-3.5 sm:px-6 dark:border-[#2A2E35] dark:bg-[#111318]">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-3">
          <div className="flex min-w-0 items-center gap-3">
            <button
              type="button"
              onClick={onClose}
              className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-[#E4E6EB] bg-[#F5F6F8] text-[#1C1E21] hover:bg-[#E4E6EB] dark:border-[#2A2E35] dark:bg-[#1C1F26] dark:text-white dark:hover:bg-[#2A2E35]"
              aria-label="Back to Admin Console"
              title="Back (Esc)"
            >
              <ArrowLeft className="h-4 w-4" />
            </button>
            <Avatar
              name={liveAcc.username || liveAcc.fullName}
              color={liveAcc.avatarColor}
              imageUrl={liveAcc.avatarUrl}
              size="lg"
              online={liveAcc.online}
              showPresence
            />
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-[11px] font-medium text-[#65676B] dark:text-[#8E95A0]">Accounts /</span>
                <h2 className="truncate font-display text-base font-bold text-[#1C1E21] sm:text-lg dark:text-white">
                  {liveAcc.fullName || liveAcc.username}
                </h2>
                <span
                  className={`rounded-full px-2 py-0.5 text-[10.5px] font-semibold ${
                    liveAcc.banned
                      ? 'bg-[#DC2626]/15 text-[#DC2626]'
                      : liveAcc.restricted
                      ? 'bg-[#DC2626]/10 text-[#DC2626]'
                      : isMuted
                      ? 'bg-[#D97706]/15 text-[#B45309] dark:text-[#FBBF24]'
                      : liveAcc.online
                      ? 'bg-[#16A34A]/15 text-[#15803D] dark:text-[#4ADE80]'
                      : 'bg-[#F0F2F5] text-[#65676B] dark:bg-[#1C1F26] dark:text-[#A0A6AE]'
                  }`}
                >
                  {liveAcc.banned
                    ? 'Banned'
                    : liveAcc.restricted
                    ? 'Restricted'
                    : isMuted
                    ? 'Muted'
                    : liveAcc.online
                    ? 'Online now'
                    : 'Offline'}
                </span>
                <span className="rounded-full bg-[#0084FF]/10 px-2 py-0.5 text-[10.5px] font-semibold text-[#0084FF]">
                  {planLabel(liveAcc.planId)}
                </span>
              </div>
              <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-[#65676B] dark:text-[#A0A6AE]">
                <span>@{liveAcc.username}</span>
                <button
                  type="button"
                  onClick={() => onCopy(formatSafeNumber(liveAcc.safeNumber))}
                  className="inline-flex items-center gap-1 font-mono font-semibold text-[#0084FF] hover:underline"
                  title="Copy SafeChat number"
                >
                  {formatSafeNumber(liveAcc.safeNumber)}
                  <Copy className="h-3 w-3" />
                </button>
                <button
                  type="button"
                  onClick={() => onCopy(liveAcc.userId)}
                  className="inline-flex items-center gap-1 font-mono hover:text-[#1C1E21] dark:hover:text-white"
                  title="Copy internal User ID"
                >
                  ID: {liveAcc.userId.slice(0, 10)}…
                  <Copy className="h-3 w-3" />
                </button>
                <span>Joined {formatDateTime(liveAcc.createdAt)}</span>
                {(liveAcc.lastLocation || liveAcc.lastDevice || liveAcc.lastIp) && (
                  <span className="inline-flex items-center gap-1 rounded bg-[#0084FF]/10 px-1.5 py-0.5 text-[10.5px] font-medium text-[#0084FF]">
                    <MapPin className="h-3 w-3" />
                    {[liveAcc.lastLocation || liveAcc.lastIp, liveAcc.lastDevice].filter(Boolean).join(' · ')}
                  </span>
                )}
              </div>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => void loadDetail()}
              disabled={loading}
              className="inline-flex min-h-[34px] items-center gap-1.5 rounded-lg border border-[#E4E6EB] bg-white px-3 text-xs font-semibold text-[#1C1E21] hover:bg-[#F5F6F8] disabled:opacity-50 dark:border-[#2A2E35] dark:bg-[#1C1F26] dark:text-white dark:hover:bg-[#23272F]"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
              Refresh
            </button>
            <button
              type="button"
              onClick={() => onResetPassword(liveAcc)}
              className="inline-flex min-h-[34px] items-center gap-1.5 rounded-lg border border-[#E4E6EB] bg-white px-3 text-xs font-semibold text-[#1C1E21] hover:bg-[#F5F6F8] dark:border-[#2A2E35] dark:bg-[#1C1F26] dark:text-white dark:hover:bg-[#23272F]"
            >
              <KeyRound className="h-3.5 w-3.5" />
              Reset PW
            </button>
            <button
              type="button"
              onClick={() => void runAndReload('logout', () => onForceLogout(liveAcc))}
              disabled={busyKey === 'logout'}
              className="inline-flex min-h-[34px] items-center gap-1.5 rounded-lg border border-[#D97706]/35 bg-[#D97706]/10 px-3 text-xs font-semibold text-[#B45309] hover:bg-[#D97706]/20 disabled:opacity-50 dark:text-[#FBBF24]"
            >
              <LogOut className="h-3.5 w-3.5" />
              Sign Out All
            </button>
            <button
              type="button"
              onClick={onClose}
              className="inline-flex h-9 w-9 items-center justify-center rounded-lg text-[#65676B] hover:bg-[#F0F2F5] dark:text-[#A0A6AE] dark:hover:bg-[#1C1F26]"
              aria-label="Close User Control Center"
            >
              <X className="h-4.5 w-4.5" />
            </button>
          </div>
        </div>

        {/* Sub-navigation Tabs */}
        <nav className="mx-auto mt-3 flex max-w-6xl gap-1.5 overflow-x-auto pb-0.5">
          {NAV_TABS.map(({ id, label, badge, icon: Icon }) => {
            const active = section === id;
            return (
              <button
                key={id}
                type="button"
                onClick={() => setSection(id)}
                className={`inline-flex shrink-0 items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors ${
                  active
                    ? 'bg-[#0084FF] text-white shadow-xs'
                    : 'text-[#65676B] hover:bg-[#F0F2F5] hover:text-[#1C1E21] dark:text-[#A0A6AE] dark:hover:bg-[#1C1F26] dark:hover:text-white'
                }`}
              >
                <Icon className="h-3.5 w-3.5" />
                {label}
                {badge !== undefined && badge > 0 && (
                  <span
                    className={`rounded-full px-1.5 py-0.5 text-[10px] font-bold leading-none ${
                      active ? 'bg-white/25 text-white' : 'bg-[#DC2626] text-white'
                    }`}
                  >
                    {badge}
                  </span>
                )}
              </button>
            );
          })}
        </nav>
      </header>

      {/* Main Scrollable Workspace */}
      <main className="safechat-scroll flex-1 overflow-y-auto px-4 py-5 sm:px-6">
        <div className="mx-auto max-w-6xl space-y-5">
          {error && (
            <div className="rounded-xl border border-[#DC2626]/35 bg-[#DC2626]/10 px-4 py-3 text-xs font-medium text-[#DC2626]">
              {error}
            </div>
          )}

          {/* KPI Strip */}
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
            {[
              { label: 'Msgs today', value: liveAcc.messagesSentToday },
              { label: 'Conversations', value: liveAcc.conversationCount },
              { label: 'Active sessions', value: security?.sessions.length ?? '—' },
              { label: 'Push devices', value: security?.pushDeviceCount ?? '—' },
              { label: 'Mod strikes', value: security?.strikes ?? '—', danger: (security?.strikes ?? 0) > 0 },
              { label: 'Plan tier', value: planLabel(liveAcc.planId) },
            ].map((kpi) => (
              <div
                key={kpi.label}
                className="rounded-xl border border-[#E4E6EB] bg-white px-3.5 py-3 dark:border-[#2A2E35] dark:bg-[#14171D]"
              >
                <p className="text-[10.5px] font-medium uppercase tracking-wide text-[#65676B] dark:text-[#8E95A0]">
                  {kpi.label}
                </p>
                <p
                  className={`mt-1 font-mono text-lg font-bold tabular-nums ${
                    kpi.danger ? 'text-[#DC2626]' : 'text-[#1C1E21] dark:text-white'
                  }`}
                >
                  {kpi.value}
                </p>
              </div>
            ))}
          </div>

          {/* SECTION 1: OVERVIEW */}
          {section === 'overview' && (
            <div className="grid grid-cols-1 gap-5 lg:grid-cols-3">
              {/* Editable Profile */}
              <form
                onSubmit={saveProfile}
                className="space-y-4 rounded-xl border border-[#E4E6EB] bg-white p-5 lg:col-span-2 dark:border-[#2A2E35] dark:bg-[#14171D]"
              >
                <div>
                  <h3 className="font-display text-sm font-bold text-[#1C1E21] dark:text-white">
                    Profile & Identity
                  </h3>
                  <p className="mt-0.5 text-xs text-[#65676B] dark:text-[#8E95A0]">
                    Edits push live to the user&apos;s app and all active conversations.
                  </p>
                </div>

                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <label className="block space-y-1 text-xs">
                    <span className="font-medium text-[#65676B] dark:text-[#A0A6AE]">Full name</span>
                    <input
                      type="text"
                      value={profileDraft.fullName}
                      onChange={(e) => setProfileDraft({ ...profileDraft, fullName: e.target.value })}
                      className="min-h-[38px] w-full rounded-lg border border-[#E4E6EB] bg-[#F5F6F8] px-3 dark:border-[#2A2E35] dark:bg-[#1C1F26] dark:text-white"
                    />
                  </label>
                  <label className="block space-y-1 text-xs">
                    <span className="font-medium text-[#65676B] dark:text-[#A0A6AE]">Display name</span>
                    <input
                      type="text"
                      value={profileDraft.username}
                      onChange={(e) => setProfileDraft({ ...profileDraft, username: e.target.value })}
                      className="min-h-[38px] w-full rounded-lg border border-[#E4E6EB] bg-[#F5F6F8] px-3 dark:border-[#2A2E35] dark:bg-[#1C1F26] dark:text-white"
                    />
                  </label>
                  <label className="block space-y-1 text-xs">
                    <span className="font-medium text-[#65676B] dark:text-[#A0A6AE]">Country</span>
                    <input
                      type="text"
                      value={profileDraft.country}
                      onChange={(e) => setProfileDraft({ ...profileDraft, country: e.target.value })}
                      className="min-h-[38px] w-full rounded-lg border border-[#E4E6EB] bg-[#F5F6F8] px-3 dark:border-[#2A2E35] dark:bg-[#1C1F26] dark:text-white"
                    />
                  </label>
                  <label className="block space-y-1 text-xs">
                    <span className="font-medium text-[#65676B] dark:text-[#A0A6AE]">City / Town</span>
                    <input
                      type="text"
                      value={profileDraft.town}
                      onChange={(e) => setProfileDraft({ ...profileDraft, town: e.target.value })}
                      className="min-h-[38px] w-full rounded-lg border border-[#E4E6EB] bg-[#F5F6F8] px-3 dark:border-[#2A2E35] dark:bg-[#1C1F26] dark:text-white"
                    />
                  </label>
                </div>

                <label className="block space-y-1 text-xs">
                  <span className="font-medium text-[#65676B] dark:text-[#A0A6AE]">About / Bio</span>
                  <textarea
                    rows={2}
                    value={profileDraft.about}
                    onChange={(e) => setProfileDraft({ ...profileDraft, about: e.target.value })}
                    className="w-full rounded-lg border border-[#E4E6EB] bg-[#F5F6F8] p-3 dark:border-[#2A2E35] dark:bg-[#1C1F26] dark:text-white"
                  />
                </label>

                <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[#E4E6EB] pt-3 text-[11px] text-[#65676B] dark:border-[#2A2E35] dark:text-[#8E95A0]">
                  <span>DOB: {liveAcc.dateOfBirth || 'Not set'} · Last updated: {formatDateTime(liveAcc.updatedAt)}</span>
                  <button
                    type="submit"
                    disabled={busyKey === 'profile'}
                    className="inline-flex min-h-[36px] items-center gap-1.5 rounded-lg bg-[#0084FF] px-4 text-xs font-semibold text-white hover:bg-[#0073E0] disabled:opacity-60"
                  >
                    <Check className="h-3.5 w-3.5" />
                    Save Profile
                  </button>
                </div>
              </form>

              {/* Moderation & Enforcement */}
              <div className="space-y-4 rounded-xl border border-[#E4E6EB] bg-white p-5 dark:border-[#2A2E35] dark:bg-[#14171D]">
                <div>
                  <h3 className="font-display text-sm font-bold text-[#1C1E21] dark:text-white">
                    Enforcement & Actions
                  </h3>
                  <p className="mt-0.5 text-xs text-[#65676B] dark:text-[#8E95A0]">
                    Instant moderation controls for this account.
                  </p>
                </div>

                {/* Restrict Messaging */}
                <button
                  type="button"
                  disabled={busyKey === 'restrict'}
                  onClick={() =>
                    void runAndReload('restrict', () =>
                      onUserAction(
                        liveAcc.userId,
                        liveAcc.username,
                        liveAcc.restricted ? 'unrestrict' : 'restrict'
                      )
                    )
                  }
                  className={`flex min-h-[38px] w-full items-center justify-center gap-2 rounded-lg border px-3 text-xs font-semibold disabled:opacity-50 ${
                    liveAcc.restricted
                      ? 'border-[#16A34A]/40 bg-[#16A34A]/10 text-[#15803D] dark:text-[#4ADE80]'
                      : 'border-[#D97706]/40 bg-[#D97706]/10 text-[#B45309] dark:text-[#FBBF24]'
                  }`}
                >
                  {liveAcc.restricted ? <ShieldCheck className="h-4 w-4" /> : <ShieldBan className="h-4 w-4" />}
                  {liveAcc.restricted ? 'Restore Messaging Access' : 'Restrict Messaging'}
                </button>

                {/* Timed Mute Buttons */}
                <div className="space-y-1.5">
                  <p className="text-[11px] font-medium text-[#65676B] dark:text-[#A0A6AE]">
                    {isMuted ? `Muted until ${formatDateTime(liveAcc.mutedUntil)}` : 'Temporary Mute'}
                  </p>
                  <div className="grid grid-cols-3 gap-1.5">
                    {isMuted ? (
                      <button
                        type="button"
                        onClick={() =>
                          void runAndReload('mute', () => onUserAction(liveAcc.userId, liveAcc.username, 'unmute'))
                        }
                        className="col-span-3 inline-flex min-h-[34px] items-center justify-center gap-1.5 rounded-lg border border-[#16A34A]/40 bg-[#16A34A]/10 text-xs font-semibold text-[#15803D] dark:text-[#4ADE80]"
                      >
                        <Volume2 className="h-3.5 w-3.5" />
                        Unmute User Now
                      </button>
                    ) : (
                      [
                        { label: '10m', mins: 10 },
                        { label: '1h', mins: 60 },
                        { label: '24h', mins: 1440 },
                      ].map((opt) => (
                        <button
                          key={opt.label}
                          type="button"
                          onClick={() =>
                            void runAndReload('mute', () =>
                              onUserAction(liveAcc.userId, liveAcc.username, 'mute', { minutes: opt.mins })
                            )
                          }
                          className="inline-flex min-h-[34px] items-center justify-center gap-1 rounded-lg border border-[#E4E6EB] bg-[#F5F6F8] text-xs font-semibold text-[#1C1E21] hover:border-[#D97706] hover:text-[#B45309] dark:border-[#2A2E35] dark:bg-[#1C1F26] dark:text-white"
                        >
                          <VolumeX className="h-3 w-3" />
                          {opt.label}
                        </button>
                      ))
                    )}
                  </div>
                </div>

                {/* Kick from Live Rooms */}
                <button
                  type="button"
                  onClick={() =>
                    void runAndReload('kick', () => onUserAction(liveAcc.userId, liveAcc.username, 'kick'))
                  }
                  className="flex min-h-[36px] w-full items-center justify-center gap-2 rounded-lg border border-[#E4E6EB] bg-[#F5F6F8] px-3 text-xs font-semibold text-[#1C1E21] hover:bg-[#E4E6EB] dark:border-[#2A2E35] dark:bg-[#1C1F26] dark:text-white"
                >
                  <UserX className="h-3.5 w-3.5" />
                  Kick From Active Rooms
                </button>

                {/* Ban / Unban */}
                <div className="space-y-2 border-t border-[#E4E6EB] pt-3 dark:border-[#2A2E35]">
                  {liveAcc.banned ? (
                    <>
                      <p className="rounded-lg bg-[#DC2626]/10 px-3 py-2 text-[11px] font-medium text-[#DC2626]">
                        Ban reason: {liveAcc.banReason || 'Policy violation'}
                      </p>
                      <button
                        type="button"
                        onClick={() => void runAndReload('unban', () => onUnban(liveAcc.userId))}
                        className="flex min-h-[36px] w-full items-center justify-center gap-1.5 rounded-lg bg-[#16A34A] text-xs font-semibold text-white hover:bg-[#15803D]"
                      >
                        <ShieldCheck className="h-4 w-4" />
                        Unban Account
                      </button>
                    </>
                  ) : (
                    <>
                      <input
                        type="text"
                        value={banReasonDraft}
                        onChange={(e) => setBanReasonDraft(e.target.value)}
                        placeholder="Ban reason (optional)"
                        className="min-h-[34px] w-full rounded-lg border border-[#E4E6EB] bg-[#F5F6F8] px-3 text-xs dark:border-[#2A2E35] dark:bg-[#1C1F26] dark:text-white"
                      />
                      <button
                        type="button"
                        onClick={() =>
                          void runAndReload('ban', () =>
                            onUserAction(liveAcc.userId, liveAcc.username, 'ban', {
                              reason: banReasonDraft.trim() || undefined,
                            })
                          )
                        }
                        className="flex min-h-[36px] w-full items-center justify-center gap-1.5 rounded-lg border border-[#DC2626]/40 bg-[#DC2626]/10 text-xs font-semibold text-[#DC2626] hover:bg-[#DC2626]/20"
                      >
                        <Ban className="h-3.5 w-3.5" />
                        Ban Account
                      </button>
                    </>
                  )}
                </div>

                {/* Danger Zone */}
                <button
                  type="button"
                  onClick={async () => {
                    await onDeleteAccount(liveAcc);
                    onClose();
                  }}
                  className="flex min-h-[36px] w-full items-center justify-center gap-1.5 rounded-lg border border-[#DC2626]/30 text-xs font-semibold text-[#DC2626] hover:bg-[#DC2626] hover:text-white"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                  Delete Account Permanently
                </button>
              </div>
            </div>
          )}

          {/* SECTION 2: SECURITY & ENROLLMENTS */}
          {section === 'security' && (
            <div className="space-y-5">
              {/* Enrollment Status Grid */}
              <div className="grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-4">
                {/* Recovery Key */}
                <div className="flex flex-col justify-between gap-3 rounded-xl border border-[#E4E6EB] bg-white p-4 dark:border-[#2A2E35] dark:bg-[#14171D]">
                  <div>
                    <div className="flex items-center gap-2">
                      <KeyRound className="h-4 w-4 text-[#0084FF]" />
                      <h4 className="text-xs font-bold text-[#1C1E21] dark:text-white">Recovery Key</h4>
                    </div>
                    <p className="mt-2 text-sm font-bold">
                      {security?.hasRecoveryKey ? (
                        <span className="text-[#16A34A]">Enrolled</span>
                      ) : (
                        <span className="text-[#65676B] dark:text-[#8E95A0]">Not enrolled</span>
                      )}
                    </p>
                    <p className="mt-0.5 text-[11px] text-[#65676B] dark:text-[#8E95A0]">
                      One-time account recovery code stored as salted hash.
                    </p>
                  </div>
                  <button
                    type="button"
                    disabled={!security?.hasRecoveryKey || busyKey === 'clear-rk'}
                    onClick={() =>
                      void postSecurityAction(
                        `/api/admin/accounts/${encodeURIComponent(liveAcc.userId)}/clear-recovery-key`,
                        'clear-rk',
                        'Recovery key cleared.'
                      )
                    }
                    className="min-h-[32px] rounded-lg border border-[#E4E6EB] px-2.5 text-[11px] font-semibold text-[#DC2626] hover:bg-[#DC2626]/10 disabled:opacity-40 dark:border-[#2A2E35]"
                  >
                    Revoke Recovery Key
                  </button>
                </div>

                {/* Push Notification Enrollment */}
                <div className="flex flex-col justify-between gap-3 rounded-xl border border-[#E4E6EB] bg-white p-4 dark:border-[#2A2E35] dark:bg-[#14171D]">
                  <div>
                    <div className="flex items-center gap-2">
                      {security && security.pushDeviceCount > 0 ? (
                        <Bell className="h-4 w-4 text-[#16A34A]" />
                      ) : (
                        <BellOff className="h-4 w-4 text-[#65676B]" />
                      )}
                      <h4 className="text-xs font-bold text-[#1C1E21] dark:text-white">Push Enrollments</h4>
                    </div>
                    <p className="mt-2 font-mono text-sm font-bold text-[#1C1E21] dark:text-white">
                      {security?.pushDeviceCount ?? 0} device{(security?.pushDeviceCount ?? 0) === 1 ? '' : 's'}
                    </p>
                    {security && security.pushDevices.length > 0 ? (
                      <ul className="mt-1 space-y-0.5 text-[10.5px] text-[#65676B] dark:text-[#8E95A0]">
                        {security.pushDevices.map((d, i) => (
                          <li key={`${d.host}-${i}`} className="truncate font-mono">
                            {d.host} · {formatRelative(d.updatedAt)}
                          </li>
                        ))}
                      </ul>
                    ) : (
                      <p className="mt-0.5 text-[11px] text-[#65676B] dark:text-[#8E95A0]">
                        No push subscriptions registered.
                      </p>
                    )}
                  </div>
                  <button
                    type="button"
                    disabled={!security?.pushDeviceCount || busyKey === 'clear-push'}
                    onClick={() =>
                      void postSecurityAction(
                        `/api/admin/accounts/${encodeURIComponent(liveAcc.userId)}/clear-push`,
                        'clear-push',
                        'Push notification devices cleared.'
                      )
                    }
                    className="min-h-[32px] rounded-lg border border-[#E4E6EB] px-2.5 text-[11px] font-semibold text-[#1C1E21] hover:bg-[#F5F6F8] disabled:opacity-40 dark:border-[#2A2E35] dark:text-white dark:hover:bg-[#1C1F26]"
                  >
                    Clear Push Devices
                  </button>
                </div>

                {/* Sign-In Lockout */}
                <div className="flex flex-col justify-between gap-3 rounded-xl border border-[#E4E6EB] bg-white p-4 dark:border-[#2A2E35] dark:bg-[#14171D]">
                  <div>
                    <div className="flex items-center gap-2">
                      {security?.lockedUntil ? (
                        <Lock className="h-4 w-4 text-[#DC2626]" />
                      ) : (
                        <Unlock className="h-4 w-4 text-[#16A34A]" />
                      )}
                      <h4 className="text-xs font-bold text-[#1C1E21] dark:text-white">Sign-In Lockout</h4>
                    </div>
                    <p className="mt-2 text-sm font-bold">
                      {security?.lockedUntil ? (
                        <span className="text-[#DC2626]">Locked</span>
                      ) : (
                        <span className="text-[#16A34A]">Unlocked</span>
                      )}
                    </p>
                    <p className="mt-0.5 text-[11px] text-[#65676B] dark:text-[#8E95A0]">
                      {security?.lockedUntil
                        ? `Locked until ${formatDateTime(security.lockedUntil)}`
                        : `${security?.loginFailures ?? 0} failed login attempt(s).`}
                    </p>
                  </div>
                  <button
                    type="button"
                    disabled={(!security?.lockedUntil && !(security?.loginFailures ?? 0)) || busyKey === 'unlock'}
                    onClick={() =>
                      void postSecurityAction(
                        `/api/admin/accounts/${encodeURIComponent(liveAcc.userId)}/unlock-login`,
                        'unlock',
                        'Sign-in lockout cleared.'
                      )
                    }
                    className="min-h-[32px] rounded-lg border border-[#0084FF]/40 bg-[#0084FF]/10 px-2.5 text-[11px] font-semibold text-[#0084FF] hover:bg-[#0084FF]/20 disabled:opacity-40"
                  >
                    Clear Lockout
                  </button>
                </div>

                {/* Moderation Strikes */}
                <div className="flex flex-col justify-between gap-3 rounded-xl border border-[#E4E6EB] bg-white p-4 dark:border-[#2A2E35] dark:bg-[#14171D]">
                  <div>
                    <div className="flex items-center gap-2">
                      <ShieldAlert className="h-4 w-4 text-[#D97706]" />
                      <h4 className="text-xs font-bold text-[#1C1E21] dark:text-white">Moderation Strikes</h4>
                    </div>
                    <p className="mt-2 font-mono text-sm font-bold text-[#1C1E21] dark:text-white">
                      {security?.strikes ?? 0} strike{(security?.strikes ?? 0) === 1 ? '' : 's'}
                    </p>
                    <p className="mt-0.5 text-[11px] text-[#65676B] dark:text-[#8E95A0]">
                      Automated spam/policy warnings issued to this user.
                    </p>
                  </div>
                  <button
                    type="button"
                    disabled={!(security?.strikes ?? 0) || busyKey === 'clear-strikes'}
                    onClick={() =>
                      void postSecurityAction(
                        `/api/admin/accounts/${encodeURIComponent(liveAcc.userId)}/clear-strikes`,
                        'clear-strikes',
                        'Moderation strikes cleared.'
                      )
                    }
                    className="min-h-[32px] rounded-lg border border-[#E4E6EB] px-2.5 text-[11px] font-semibold text-[#1C1E21] hover:bg-[#F5F6F8] disabled:opacity-40 dark:border-[#2A2E35] dark:text-white dark:hover:bg-[#1C1F26]"
                  >
                    Reset Strikes
                  </button>
                </div>
              </div>

              {/* Inactivity Timeout */}
              <div className="rounded-xl border border-[#E4E6EB] bg-white p-5 dark:border-[#2A2E35] dark:bg-[#14171D]">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <Clock className="h-4 w-4 text-[#0084FF]" />
                    <div>
                      <h3 className="font-display text-sm font-bold text-[#1C1E21] dark:text-white">
                        Session Inactivity Timeout
                      </h3>
                      <p className="text-xs text-[#65676B] dark:text-[#8E95A0]">
                        Auto sign-out after idle time. Applies immediately to active sessions.
                      </p>
                    </div>
                  </div>
                  <span className="rounded-full bg-[#0084FF]/10 px-2.5 py-1 text-xs font-semibold text-[#0084FF]">
                    {liveAcc.idleTimeoutMinutes === 0
                      ? 'Never'
                      : formatIdleTimeoutShort(liveAcc.idleTimeoutMinutes ?? DEFAULT_IDLE_TIMEOUT_MINUTES)}
                  </span>
                </div>
                <div className="mt-3 flex flex-wrap gap-2">
                  {[
                    { label: '5m', value: 5 },
                    { label: '10m', value: 10 },
                    { label: '20m', value: 20 },
                    { label: '30m', value: 30 },
                    { label: '1h', value: 60 },
                    { label: '6h', value: 360 },
                    { label: '24h', value: 1440 },
                    { label: 'Never', value: 0 },
                  ].map((opt) => {
                    const active = (liveAcc.idleTimeoutMinutes ?? DEFAULT_IDLE_TIMEOUT_MINUTES) === opt.value;
                    return (
                      <button
                        key={opt.label}
                        type="button"
                        disabled={busyKey === 'timeout'}
                        onClick={() => void setIdleTimeout(opt.value)}
                        className={`min-h-[34px] rounded-lg border px-3 text-xs font-semibold transition-colors ${
                          active
                            ? 'border-[#0084FF] bg-[#0084FF] text-white'
                            : 'border-[#E4E6EB] bg-[#F5F6F8] text-[#1C1E21] hover:border-[#0084FF]/50 dark:border-[#2A2E35] dark:bg-[#1C1F26] dark:text-white'
                        }`}
                      >
                        {opt.label}
                      </button>
                    );
                  })}
                  <div className="flex items-center gap-1.5">
                    <input
                      type="number"
                      min={0}
                      max={MAX_IDLE_TIMEOUT_MINUTES}
                      value={customTimeoutInput}
                      onChange={(e) => setCustomTimeoutInput(e.target.value)}
                      className="min-h-[34px] w-24 rounded-lg border border-[#E4E6EB] bg-[#F5F6F8] px-2.5 text-xs dark:border-[#2A2E35] dark:bg-[#1C1F26] dark:text-white"
                      placeholder="Minutes"
                    />
                    <button
                      type="button"
                      disabled={busyKey === 'timeout'}
                      onClick={() => void setIdleTimeout(Number(customTimeoutInput))}
                      className="min-h-[34px] rounded-lg border border-[#0084FF] px-3 text-xs font-semibold text-[#0084FF] hover:bg-[#0084FF] hover:text-white"
                    >
                      Set
                    </button>
                  </div>
                </div>
              </div>

              {/* Active Sessions List */}
              <div className="rounded-xl border border-[#E4E6EB] bg-white dark:border-[#2A2E35] dark:bg-[#14171D]">
                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#E4E6EB] px-5 py-3.5 dark:border-[#2A2E35]">
                  <div className="flex items-center gap-2">
                    <Smartphone className="h-4 w-4 text-[#0084FF]" />
                    <h3 className="font-display text-sm font-bold text-[#1C1E21] dark:text-white">
                      Active Sessions ({security?.sessions.length ?? 0})
                    </h3>
                  </div>
                  <button
                    type="button"
                    disabled={!security?.sessions.length || busyKey === 'logout'}
                    onClick={() => void runAndReload('logout', () => onForceLogout(liveAcc))}
                    className="inline-flex min-h-[32px] items-center gap-1.5 rounded-lg border border-[#DC2626]/35 px-3 text-xs font-semibold text-[#DC2626] hover:bg-[#DC2626]/10 disabled:opacity-40"
                  >
                    <LogOut className="h-3.5 w-3.5" />
                    Revoke All Sessions
                  </button>
                </div>
                {!security?.sessions.length ? (
                  <p className="px-5 py-8 text-center text-xs text-[#65676B] dark:text-[#8E95A0]">
                    No active signed-in sessions right now.
                  </p>
                ) : (
                  <div className="divide-y divide-[#E4E6EB] dark:divide-[#2A2E35]">
                    {security.sessions.map((sess) => (
                      <div key={sess.sessionId} className="flex flex-wrap items-center justify-between gap-3 px-5 py-3 text-xs">
                        <div>
                          <p className="font-semibold text-[#1C1E21] dark:text-white">{sess.deviceLabel}</p>
                          <p className="mt-0.5 text-[11px] text-[#65676B] dark:text-[#8E95A0]">
                            Last active {formatRelative(sess.lastActiveAt)} · Created {formatDateTime(sess.createdAt)} · Expires {formatDateTime(sess.expiresAt)}
                          </p>
                        </div>
                        <button
                          type="button"
                          disabled={busyKey === `sess-${sess.sessionId}`}
                          onClick={() =>
                            void postSecurityAction(
                              `/api/admin/accounts/${encodeURIComponent(liveAcc.userId)}/sessions/${encodeURIComponent(sess.sessionId)}/revoke`,
                              `sess-${sess.sessionId}`,
                              'Session revoked.'
                            )
                          }
                          className="min-h-[30px] rounded-lg border border-[#DC2626]/35 px-2.5 text-[11px] font-semibold text-[#DC2626] hover:bg-[#DC2626]/10"
                        >
                          Revoke
                        </button>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {/* Device Forensics & Location History (Admin-only) */}
              <div className="rounded-xl border border-[#E4E6EB] bg-white dark:border-[#2A2E35] dark:bg-[#14171D]">
                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#E4E6EB] px-5 py-3.5 dark:border-[#2A2E35]">
                  <div className="flex items-center gap-2">
                    <Fingerprint className="h-4 w-4 text-[#0084FF]" />
                    <div>
                      <h3 className="font-display text-sm font-bold text-[#1C1E21] dark:text-white">
                        Device Forensics &amp; Location History
                      </h3>
                      <p className="text-[11px] text-[#65676B] dark:text-[#8E95A0]">
                        Admin-only IP geolocation, browser fingerprint, hardware signals, and activity trail.
                      </p>
                    </div>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="rounded-full bg-[#F0F2F5] px-2.5 py-0.5 text-[11px] font-semibold text-[#65676B] dark:bg-[#1C1F26] dark:text-[#A0A6AE]">
                      {forensics?.history.length ?? 0} event{(forensics?.history.length ?? 0) === 1 ? '' : 's'}
                    </span>
                    <button
                      type="button"
                      disabled={!forensics?.history.length || busyKey === 'export-csv'}
                      onClick={() => void exportUserForensics('csv')}
                      className="inline-flex min-h-[28px] items-center gap-1 rounded-lg border border-[#E4E6EB] bg-white px-2.5 text-[11px] font-semibold text-[#1C1E21] hover:bg-[#F5F6F8] disabled:opacity-40 dark:border-[#2A2E35] dark:bg-[#1C1F26] dark:text-white"
                    >
                      <Download className="h-3 w-3" />
                      CSV
                    </button>
                    <button
                      type="button"
                      disabled={!forensics?.history.length || busyKey === 'export-json'}
                      onClick={() => void exportUserForensics('json')}
                      className="inline-flex min-h-[28px] items-center gap-1 rounded-lg border border-[#E4E6EB] bg-white px-2.5 text-[11px] font-semibold text-[#1C1E21] hover:bg-[#F5F6F8] disabled:opacity-40 dark:border-[#2A2E35] dark:bg-[#1C1F26] dark:text-white"
                    >
                      <Download className="h-3 w-3" />
                      JSON
                    </button>
                  </div>
                </div>

                {!latestForensic ? (
                  <p className="px-5 py-8 text-center text-xs text-[#65676B] dark:text-[#8E95A0]">
                    No forensic telemetry recorded for this account yet. It populates automatically on signup, sign-in, presence, and activity.
                  </p>
                ) : (
                  <div className="space-y-4 p-5">
                    <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
                      {/* IP Address */}
                      <div className="rounded-lg border border-[#E4E6EB] bg-[#F8F9FB] p-3 dark:border-[#2A2E35] dark:bg-[#191C23]">
                        <div className="flex items-center gap-1.5 text-[10.5px] font-semibold uppercase tracking-wide text-[#65676B] dark:text-[#8E95A0]">
                          <Globe className="h-3.5 w-3.5" />
                          Latest IP Address
                        </div>
                        <div className="mt-1 flex items-center justify-between gap-2">
                          <span className="truncate font-mono text-xs font-bold text-[#1C1E21] dark:text-white">
                            {latestForensic.ip || 'Unknown'}
                          </span>
                          {latestForensic.ip && (
                            <button
                              type="button"
                              onClick={() => onCopy(latestForensic.ip)}
                              className="text-[#0084FF] hover:opacity-80"
                              title="Copy IP address"
                            >
                              <Copy className="h-3.5 w-3.5" />
                            </button>
                          )}
                        </div>
                        <p className="mt-0.5 truncate text-[11px] text-[#65676B] dark:text-[#8E95A0]">
                          {latestForensic.isp || 'ISP unknown'}
                        </p>
                      </div>

                      {/* Exact Location */}
                      <div className="rounded-lg border border-[#E4E6EB] bg-[#F8F9FB] p-3 dark:border-[#2A2E35] dark:bg-[#191C23]">
                        <div className="flex items-center gap-1.5 text-[10.5px] font-semibold uppercase tracking-wide text-[#65676B] dark:text-[#8E95A0]">
                          <MapPin className="h-3.5 w-3.5" />
                          City / Region / ZIP
                        </div>
                        <p className="mt-1 truncate text-xs font-bold text-[#1C1E21] dark:text-white">
                          {[latestForensic.city, latestForensic.region, latestForensic.postal]
                            .filter(Boolean)
                            .join(', ') || latestForensic.country || 'Unknown'}
                        </p>
                        <p className="mt-0.5 truncate text-[11px] text-[#65676B] dark:text-[#8E95A0]">
                          {latestForensic.country}
                          {latestForensic.timezone ? ` · ${latestForensic.timezone}` : ''}
                        </p>
                      </div>

                      {/* Fingerprint Hash */}
                      <div className="rounded-lg border border-[#E4E6EB] bg-[#F8F9FB] p-3 dark:border-[#2A2E35] dark:bg-[#191C23]">
                        <div className="flex items-center gap-1.5 text-[10.5px] font-semibold uppercase tracking-wide text-[#65676B] dark:text-[#8E95A0]">
                          <Fingerprint className="h-3.5 w-3.5" />
                          Browser Fingerprint
                        </div>
                        <div className="mt-1 flex items-center justify-between gap-2">
                          <span className="truncate font-mono text-xs font-bold text-[#1C1E21] dark:text-white">
                            {latestForensic.fingerprint || 'Unavailable'}
                          </span>
                          {latestForensic.fingerprint && (
                            <button
                              type="button"
                              onClick={() => onCopy(latestForensic.fingerprint!)}
                              className="text-[#0084FF] hover:opacity-80"
                              title="Copy fingerprint hash"
                            >
                              <Copy className="h-3.5 w-3.5" />
                            </button>
                          )}
                        </div>
                        <p className="mt-0.5 truncate text-[11px] text-[#65676B] dark:text-[#8E95A0]">
                          Captured {formatRelative(latestForensic.timestamp)}
                        </p>
                      </div>

                      {/* Device & OS */}
                      <div className="rounded-lg border border-[#E4E6EB] bg-[#F8F9FB] p-3 dark:border-[#2A2E35] dark:bg-[#191C23]">
                        <div className="flex items-center gap-1.5 text-[10.5px] font-semibold uppercase tracking-wide text-[#65676B] dark:text-[#8E95A0]">
                          <Smartphone className="h-3.5 w-3.5" />
                          Browser &amp; OS
                        </div>
                        <p className="mt-1 truncate text-xs font-bold text-[#1C1E21] dark:text-white">
                          {[latestForensic.browser, latestForensic.os].filter(Boolean).join(' · ') || 'Unknown'}
                        </p>
                        <p className="mt-0.5 truncate text-[11px] text-[#65676B] dark:text-[#8E95A0]">
                          {[latestForensic.deviceType, latestForensic.platform, latestForensic.language]
                            .filter(Boolean)
                            .join(' · ') || '—'}
                        </p>
                      </div>

                      {/* Hardware Signals */}
                      <div className="rounded-lg border border-[#E4E6EB] bg-[#F8F9FB] p-3 dark:border-[#2A2E35] dark:bg-[#191C23]">
                        <div className="flex items-center gap-1.5 text-[10.5px] font-semibold uppercase tracking-wide text-[#65676B] dark:text-[#8E95A0]">
                          <Cpu className="h-3.5 w-3.5" />
                          Hardware &amp; Screen
                        </div>
                        <p className="mt-1 truncate text-xs font-bold text-[#1C1E21] dark:text-white">
                          {latestForensic.screen || 'Screen unknown'}
                          {latestForensic.colorDepth ? ` (${latestForensic.colorDepth}-bit)` : ''}
                        </p>
                        <p className="mt-0.5 truncate text-[11px] text-[#65676B] dark:text-[#8E95A0]">
                          {[
                            latestForensic.hardwareConcurrency ? `${latestForensic.hardwareConcurrency} cores` : '',
                            latestForensic.deviceMemory ? `${latestForensic.deviceMemory} GB RAM` : '',
                            typeof latestForensic.touchPoints === 'number' ? `${latestForensic.touchPoints} touch` : '',
                          ]
                            .filter(Boolean)
                            .join(' · ') || 'No hardware details'}
                        </p>
                      </div>

                      {/* Coordinates */}
                      <div className="rounded-lg border border-[#E4E6EB] bg-[#F8F9FB] p-3 dark:border-[#2A2E35] dark:bg-[#191C23]">
                        <div className="flex items-center gap-1.5 text-[10.5px] font-semibold uppercase tracking-wide text-[#65676B] dark:text-[#8E95A0]">
                          <MapPin className="h-3.5 w-3.5" />
                          Coordinates (Approx.)
                        </div>
                        {typeof latestForensic.lat === 'number' && typeof latestForensic.lon === 'number' ? (
                          <div className="mt-1 flex items-center justify-between gap-2">
                            <span className="truncate font-mono text-xs font-bold text-[#1C1E21] dark:text-white">
                              {latestForensic.lat.toFixed(4)}, {latestForensic.lon.toFixed(4)}
                            </span>
                            <button
                              type="button"
                              onClick={() => onCopy(`${latestForensic.lat}, ${latestForensic.lon}`)}
                              className="text-[#0084FF] hover:opacity-80"
                              title="Copy coordinates"
                            >
                              <Copy className="h-3.5 w-3.5" />
                            </button>
                          </div>
                        ) : (
                          <p className="mt-1 text-xs font-bold text-[#65676B] dark:text-[#8E95A0]">Unavailable</p>
                        )}
                        <p className="mt-0.5 truncate text-[11px] text-[#65676B] dark:text-[#8E95A0]">
                          Last event: {formatForensicEventLabel(latestForensic.eventType)}
                        </p>
                      </div>
                    </div>

                    {/* Raw User Agent */}
                    {latestForensic.userAgent && (
                      <div className="rounded-lg border border-[#E4E6EB] bg-[#F8F9FB] px-3 py-2 dark:border-[#2A2E35] dark:bg-[#191C23]">
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-[10.5px] font-semibold uppercase tracking-wide text-[#65676B] dark:text-[#8E95A0]">
                            Raw User-Agent
                          </span>
                          <button
                            type="button"
                            onClick={() => onCopy(latestForensic.userAgent)}
                            className="inline-flex items-center gap-1 text-[10.5px] font-semibold text-[#0084FF] hover:underline"
                          >
                            <Copy className="h-3 w-3" />
                            Copy UA
                          </button>
                        </div>
                        <p className="mt-1 break-all font-mono text-[11px] text-[#1C1E21] dark:text-[#D1D5DB]">
                          {latestForensic.userAgent}
                        </p>
                      </div>
                    )}

                    {/* History Timeline */}
                    {forensics && forensics.history.length > 0 && (
                      <div className="overflow-x-auto rounded-lg border border-[#E4E6EB] dark:border-[#2A2E35]">
                        <table className="w-full min-w-[640px] border-collapse text-left text-[11px]">
                          <thead className="bg-[#F5F6F8] text-[10.5px] uppercase tracking-wide text-[#65676B] dark:bg-[#1C1F26] dark:text-[#8E95A0]">
                            <tr>
                              <th className="px-3 py-2 font-semibold">Event</th>
                              <th className="px-3 py-2 font-semibold">Time</th>
                              <th className="px-3 py-2 font-semibold">IP</th>
                              <th className="px-3 py-2 font-semibold">Location</th>
                              <th className="px-3 py-2 font-semibold">Device</th>
                              <th className="px-3 py-2 font-semibold">FP</th>
                              <th className="px-3 py-2 font-semibold">Note</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-[#E4E6EB] dark:divide-[#2A2E35]">
                            {forensics.history.map((rec) => {
                              const loc =
                                [rec.city, rec.region, rec.postal].filter(Boolean).join(', ') || rec.country || '—';
                              return (
                                <tr key={rec.id} className="hover:bg-[#F8F9FB] dark:hover:bg-[#191C23]">
                                  <td className="whitespace-nowrap px-3 py-2 font-semibold text-[#1C1E21] dark:text-white">
                                    {formatForensicEventLabel(rec.eventType)}
                                  </td>
                                  <td className="whitespace-nowrap px-3 py-2 text-[#65676B] dark:text-[#A0A6AE]">
                                    {formatDateTime(rec.timestamp)}
                                  </td>
                                  <td className="whitespace-nowrap px-3 py-2 font-mono text-[#1C1E21] dark:text-[#D1D5DB]">
                                    {rec.ip || '—'}
                                  </td>
                                  <td className="max-w-[180px] truncate px-3 py-2 text-[#65676B] dark:text-[#A0A6AE]" title={`${loc} (${rec.country})`}>
                                    {loc}
                                  </td>
                                  <td className="max-w-[160px] truncate px-3 py-2 text-[#65676B] dark:text-[#A0A6AE]">
                                    {[rec.os, rec.browser].filter(Boolean).join(' · ') || '—'}
                                  </td>
                                  <td className="whitespace-nowrap px-3 py-2 font-mono text-[#65676B] dark:text-[#8E95A0]">
                                    {rec.fingerprint ? rec.fingerprint.slice(0, 8) : '—'}
                                  </td>
                                  <td className="max-w-[200px] truncate px-3 py-2 text-[#65676B] dark:text-[#8E95A0]" title={rec.note || ''}>
                                    {rec.note || '—'}
                                  </td>
                                </tr>
                              );
                            })}
                          </tbody>
                        </table>
                      </div>
                    )}
                  </div>
                )}
              </div>
            </div>
          )}

          {/* SECTION 3: CONTROLS & PRIVACY */}
          {section === 'controls' && (
            <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
              {/* Feature Controls */}
              <div className="space-y-3 rounded-xl border border-[#E4E6EB] bg-white p-5 dark:border-[#2A2E35] dark:bg-[#14171D]">
                <div>
                  <h3 className="font-display text-sm font-bold text-[#1C1E21] dark:text-white">
                    Feature Permissions
                  </h3>
                  <p className="mt-0.5 text-xs text-[#65676B] dark:text-[#8E95A0]">
                    Pushes live to this client immediately.
                  </p>
                </div>
                {!globalCamObs && (
                  <div className="rounded-lg border border-[#D97706]/30 bg-[#D97706]/10 px-3 py-2 text-[11px] text-[#92400E] dark:text-[#FBBF24]">
                    Camera &amp; OBS is currently disabled globally in Overview.
                  </div>
                )}
                {[
                  {
                    key: 'cameraObsEnabled' as const,
                    label: 'Camera & OBS settings',
                    desc: 'Allows the 5-click hidden panel & virtual camera controls',
                    Icon: Camera,
                    value: liveAcc.cameraObsEnabled !== false,
                    blocked: !globalCamObs,
                  },
                  {
                    key: 'uploadedVideoEnabled' as const,
                    label: 'Uploaded video calls',
                    desc: 'Allows streaming pre-uploaded video clips during calls',
                    Icon: Film,
                    value: liveAcc.uploadedVideoEnabled !== false,
                    blocked: !globalCamObs || !globalUploaded || liveAcc.cameraObsEnabled === false,
                  },
                  {
                    key: 'resolutionToggleEnabled' as const,
                    label: 'Landscape / portrait toggle',
                    desc: 'Allows switching call orientation (16:9 / 9:16)',
                    Icon: SlidersHorizontal,
                    value: liveAcc.resolutionToggleEnabled !== false,
                    blocked: !globalCamObs || !globalRes || liveAcc.cameraObsEnabled === false,
                  },
                ].map(({ key, label, desc, Icon, value, blocked }) => (
                  <button
                    key={key}
                    type="button"
                    disabled={busyKey === key}
                    onClick={() => void toggleFeature(key, label)}
                    className={`flex w-full items-center justify-between gap-3 rounded-xl border p-3.5 text-left transition-colors disabled:opacity-60 ${
                      value && !blocked
                        ? 'border-[#0084FF]/40 bg-[#0084FF]/5 dark:bg-[#0084FF]/10'
                        : 'border-[#E4E6EB] bg-[#F8F9FB] dark:border-[#2A2E35] dark:bg-[#191C23]'
                    }`}
                  >
                    <div className="flex min-w-0 items-start gap-2.5">
                      <Icon className={`mt-0.5 h-4 w-4 shrink-0 ${value && !blocked ? 'text-[#0084FF]' : 'text-[#65676B]'}`} />
                      <div>
                        <p className="text-xs font-semibold text-[#1C1E21] dark:text-white">{label}</p>
                        <p className="mt-0.5 text-[11px] text-[#65676B] dark:text-[#8E95A0]">
                          {blocked ? 'Overridden by global or parent toggle' : desc}
                        </p>
                      </div>
                    </div>
                    <span
                      className={`relative inline-flex h-5 w-9 shrink-0 items-center rounded-full ${
                        value ? 'bg-[#0084FF]' : 'bg-[#CBD5E1] dark:bg-[#334155]'
                      }`}
                    >
                      <span
                        className={`inline-block h-3.5 w-3.5 transform rounded-full bg-white transition-transform ${
                          value ? 'translate-x-4.5' : 'translate-x-0.5'
                        }`}
                      />
                    </span>
                  </button>
                ))}

                {/* Blocked Contacts */}
                <div className="border-t border-[#E4E6EB] pt-4 dark:border-[#2A2E35]">
                  <h4 className="text-xs font-bold uppercase tracking-wider text-[#1C1E21] dark:text-white">
                    Blocked Contacts ({blockedUsers.length})
                  </h4>
                  {blockedUsers.length === 0 ? (
                    <p className="mt-2 text-xs text-[#65676B] dark:text-[#8E95A0]">No blocked contacts.</p>
                  ) : (
                    <div className="mt-2 divide-y divide-[#E4E6EB] rounded-lg border border-[#E4E6EB] dark:divide-[#2A2E35] dark:border-[#2A2E35]">
                      {blockedUsers.map((b) => (
                        <div key={b.userId} className="flex items-center justify-between gap-2 px-3 py-2 text-xs">
                          <div>
                            <p className="font-semibold text-[#1C1E21] dark:text-white">{b.name}</p>
                            <p className="font-mono text-[10.5px] text-[#65676B] dark:text-[#8E95A0]">
                              {formatSafeNumber(b.safeNumber)} · {formatRelative(b.blockedAt)}
                            </p>
                          </div>
                          <button
                            type="button"
                            onClick={() =>
                              void postSecurityAction(
                                `/api/admin/accounts/${encodeURIComponent(liveAcc.userId)}/blocked/${encodeURIComponent(b.userId)}`,
                                `unblock-${b.userId}`,
                                `Unblocked ${b.name}.`,
                                'DELETE'
                              )
                            }
                            className="rounded-md border border-[#E4E6EB] px-2 py-1 text-[11px] font-semibold text-[#0084FF] hover:bg-[#0084FF]/10 dark:border-[#2A2E35]"
                          >
                            Unblock
                          </button>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </div>

              {/* Privacy Settings Overrides */}
              <div className="space-y-3 rounded-xl border border-[#E4E6EB] bg-white p-5 dark:border-[#2A2E35] dark:bg-[#14171D]">
                <div>
                  <h3 className="font-display text-sm font-bold text-[#1C1E21] dark:text-white">
                    Privacy Settings Override
                  </h3>
                  <p className="mt-0.5 text-xs text-[#65676B] dark:text-[#8E95A0]">
                    View and adjust this user&apos;s live privacy enrollments.
                  </p>
                </div>
                {!privacy ? (
                  <p className="py-6 text-center text-xs text-[#65676B]">Loading privacy settings…</p>
                ) : (
                  <div className="space-y-3 text-xs">
                    <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                      {(
                        [
                          ['lastSeenAndOnline', 'Last seen & online', AUDIENCE_OPTIONS],
                          ['profilePhoto', 'Profile photo', AUDIENCE_OPTIONS],
                          ['about', 'About bio', AUDIENCE_OPTIONS],
                          ['status', 'Status updates', AUDIENCE_OPTIONS],
                          ['callsFrom', 'Incoming calls from', AUDIENCE_OPTIONS],
                          ['groupsAdd', 'Who can add to groups', GROUP_AUDIENCE_OPTIONS],
                          ['defaultMessageTimer', 'Default disappearing timer', TIMER_OPTIONS],
                        ] as const
                      ).map(([field, label, options]) => (
                        <label key={field} className="block space-y-1">
                          <span className="text-[11px] font-medium text-[#65676B] dark:text-[#A0A6AE]">{label}</span>
                          <select
                            value={privacy[field]}
                            onChange={(e) =>
                              void updatePrivacy({ [field]: e.target.value } as Partial<UserPrivacySettings>, label)
                            }
                            className="min-h-[34px] w-full rounded-lg border border-[#E4E6EB] bg-[#F5F6F8] px-2.5 dark:border-[#2A2E35] dark:bg-[#1C1F26] dark:text-white"
                          >
                            {options.map((opt) => (
                              <option key={opt.value} value={opt.value}>
                                {opt.label}
                              </option>
                            ))}
                          </select>
                        </label>
                      ))}
                    </div>

                    <div className="grid grid-cols-1 gap-2 border-t border-[#E4E6EB] pt-3 sm:grid-cols-2 dark:border-[#2A2E35]">
                      {(
                        [
                          ['readReceipts', 'Read receipts'],
                          ['typingIndicators', 'Typing indicators'],
                          ['allowNumberDiscovery', 'SafeChat # discovery'],
                          ['silenceUnknownCallers', 'Silence unknown callers'],
                          ['allowCameraEffects', 'Camera effects'],
                          ['linkPreviews', 'Link previews'],
                          ['protectCallIp', 'Protect call IP (relay)'],
                        ] as const
                      ).map(([field, label]) => (
                        <label
                          key={field}
                          className="flex cursor-pointer items-center justify-between gap-2 rounded-lg border border-[#E4E6EB] bg-[#F8F9FB] px-3 py-2 dark:border-[#2A2E35] dark:bg-[#191C23]"
                        >
                          <span className="font-medium text-[#1C1E21] dark:text-white">{label}</span>
                          <input
                            type="checkbox"
                            checked={privacy[field]}
                            onChange={(e) =>
                              void updatePrivacy({ [field]: e.target.checked } as Partial<UserPrivacySettings>, label)
                            }
                            className="h-4 w-4 accent-[#0084FF]"
                          />
                        </label>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            </div>
          )}

          {/* SECTION 4: PLAN & PAYMENTS */}
          {section === 'plan' && (
            <div className="space-y-5">
              {/* Account Credit & Ledger */}
              <div className="rounded-xl border border-[#E4E6EB] bg-white p-5 dark:border-[#2A2E35] dark:bg-[#14171D]">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h3 className="font-display text-sm font-bold text-[#1C1E21] dark:text-white">
                      Account Credit Balance
                    </h3>
                    <p className="mt-0.5 text-xs text-[#65676B] dark:text-[#8E95A0]">
                      Overpayments auto-credit on approval. Users can redeem full credit for instant upgrades.
                    </p>
                  </div>
                  <span className="rounded-lg bg-emerald-500/15 px-3 py-1 font-mono text-sm font-bold text-emerald-700 dark:text-emerald-300">
                    ${(detail?.account.creditBalanceUsd ?? liveAcc.creditBalanceUsd ?? 0).toFixed(2)}
                  </span>
                </div>
                <div className="mt-3 flex flex-wrap items-center gap-2">
                  <input
                    type="number"
                    min="0.01"
                    step="0.01"
                    value={creditAmountDraft}
                    onChange={(e) => setCreditAmountDraft(e.target.value)}
                    placeholder="Amount ($)"
                    className="min-h-[34px] w-28 rounded-lg border border-[#E4E6EB] bg-[#F5F6F8] px-2.5 text-xs dark:border-[#2A2E35] dark:bg-[#1C1F26] dark:text-white"
                  />
                  <input
                    type="text"
                    value={creditReasonDraft}
                    onChange={(e) => setCreditReasonDraft(e.target.value)}
                    placeholder="Required reason (e.g. promo credit or correction)"
                    className="min-h-[34px] min-w-[200px] flex-1 rounded-lg border border-[#E4E6EB] bg-[#F5F6F8] px-2.5 text-xs dark:border-[#2A2E35] dark:bg-[#1C1F26] dark:text-white"
                  />
                  <button
                    type="button"
                    disabled={busyKey === 'credit-add' || busyKey === 'credit-deduct'}
                    onClick={() => {
                      const amt = Math.abs(Number(creditAmountDraft));
                      if (!Number.isFinite(amt) || amt <= 0) {
                        showToast('Enter a positive amount.', 'error');
                        return;
                      }
                      if (!creditReasonDraft.trim()) {
                        showToast('Enter a reason for this credit adjustment.', 'error');
                        return;
                      }
                      void runAndReload('credit-add', async () => {
                        await adminFetch(`/api/admin/users/${encodeURIComponent(liveAcc.userId)}/credits`, {
                          method: 'POST',
                          body: JSON.stringify({ deltaUsd: amt, reason: creditReasonDraft.trim() }),
                        });
                        setCreditAmountDraft('');
                        setCreditReasonDraft('');
                        showToast(`Added $${amt.toFixed(2)} credit.`);
                      });
                    }}
                    className="min-h-[34px] rounded-lg bg-emerald-600 px-3 text-xs font-semibold text-white hover:bg-emerald-700 disabled:opacity-40"
                  >
                    + Add
                  </button>
                  <button
                    type="button"
                    disabled={busyKey === 'credit-add' || busyKey === 'credit-deduct'}
                    onClick={() => {
                      const amt = Math.abs(Number(creditAmountDraft));
                      if (!Number.isFinite(amt) || amt <= 0) {
                        showToast('Enter a positive amount.', 'error');
                        return;
                      }
                      if (!creditReasonDraft.trim()) {
                        showToast('Enter a reason for this credit adjustment.', 'error');
                        return;
                      }
                      void runAndReload('credit-deduct', async () => {
                        await adminFetch(`/api/admin/users/${encodeURIComponent(liveAcc.userId)}/credits`, {
                          method: 'POST',
                          body: JSON.stringify({ deltaUsd: -amt, reason: creditReasonDraft.trim() }),
                        });
                        setCreditAmountDraft('');
                        setCreditReasonDraft('');
                        showToast(`Deducted $${amt.toFixed(2)} credit.`);
                      });
                    }}
                    className="min-h-[34px] rounded-lg bg-rose-600 px-3 text-xs font-semibold text-white hover:bg-rose-700 disabled:opacity-40"
                  >
                    - Deduct
                  </button>
                </div>
                {detail?.creditLedger && detail.creditLedger.length > 0 && (
                  <div className="mt-3 max-h-48 overflow-y-auto rounded-lg border border-[#E4E6EB] dark:border-[#2A2E35]">
                    <table className="w-full text-left text-[11px]">
                      <thead className="bg-[#F8F9FB] text-[#65676B] dark:bg-[#191C23] dark:text-[#8E95A0]">
                        <tr>
                          <th className="px-3 py-1.5 font-semibold">Amount</th>
                          <th className="px-3 py-1.5 font-semibold">Balance</th>
                          <th className="px-3 py-1.5 font-semibold">Reason</th>
                          <th className="px-3 py-1.5 font-semibold">By</th>
                          <th className="px-3 py-1.5 font-semibold">When</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[#E4E6EB] dark:divide-[#2A2E35]">
                        {detail.creditLedger.map((entry) => (
                          <tr key={entry.id}>
                            <td className={`whitespace-nowrap px-3 py-1.5 font-mono font-bold ${entry.amountUsd >= 0 ? 'text-emerald-600 dark:text-emerald-400' : 'text-rose-600 dark:text-rose-400'}`}>
                              {entry.amountUsd >= 0 ? '+' : '-'}${Math.abs(entry.amountUsd).toFixed(2)}
                            </td>
                            <td className="whitespace-nowrap px-3 py-1.5 font-mono text-[#1C1E21] dark:text-white">
                              ${entry.balanceAfterUsd.toFixed(2)}
                            </td>
                            <td className="max-w-[200px] truncate px-3 py-1.5 text-[#65676B] dark:text-[#A0A6AE]" title={entry.reason}>
                              {entry.reason}
                            </td>
                            <td className="whitespace-nowrap px-3 py-1.5 text-[#65676B] dark:text-[#8E95A0]">
                              {entry.actor}
                            </td>
                            <td className="whitespace-nowrap px-3 py-1.5 text-[#65676B] dark:text-[#8E95A0]">
                              {formatDateTime(entry.createdAt)}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>

              {/* Plan Switcher */}
              <div className="rounded-xl border border-[#E4E6EB] bg-white p-5 dark:border-[#2A2E35] dark:bg-[#14171D]">
                <h3 className="font-display text-sm font-bold text-[#1C1E21] dark:text-white">
                  Subscription Tier
                </h3>
                <p className="mt-0.5 text-xs text-[#65676B] dark:text-[#8E95A0]">
                  Switching tiers applies live to this account and updates active conversations.
                </p>
                <div className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-3">
                  {(
                    [
                      { id: 'free' as PlanId, name: 'Free', desc: 'Basic messaging access' },
                      { id: 'pro' as PlanId, name: 'Standard', desc: 'Expanded limits & features' },
                      { id: 'business' as PlanId, name: 'Plus', desc: 'Full SafeChat capabilities' },
                    ]
                  ).map((tier) => {
                    const active = liveAcc.planId === tier.id;
                    return (
                      <button
                        key={tier.id}
                        type="button"
                        disabled={active || busyKey === 'plan'}
                        onClick={() =>
                          void runAndReload('plan', () =>
                            onUserAction(liveAcc.userId, liveAcc.username, 'plan', { planId: tier.id })
                          )
                        }
                        className={`rounded-xl border p-4 text-left transition-colors ${
                          active
                            ? 'border-[#0084FF] bg-[#0084FF]/10'
                            : 'border-[#E4E6EB] bg-[#F8F9FB] hover:border-[#0084FF]/50 dark:border-[#2A2E35] dark:bg-[#191C23]'
                        }`}
                      >
                        <div className="flex items-center justify-between">
                          <span className="font-display text-sm font-bold text-[#1C1E21] dark:text-white">
                            {tier.name}
                          </span>
                          {active && (
                            <span className="rounded-full bg-[#0084FF] px-2 py-0.5 text-[10px] font-bold text-white">
                              Active
                            </span>
                          )}
                        </div>
                        <p className="mt-1 text-[11px] text-[#65676B] dark:text-[#8E95A0]">{tier.desc}</p>
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Payment History */}
              <div className="rounded-xl border border-[#E4E6EB] bg-white dark:border-[#2A2E35] dark:bg-[#14171D]">
                <div className="border-b border-[#E4E6EB] px-5 py-3.5 dark:border-[#2A2E35]">
                  <h3 className="font-display text-sm font-bold text-[#1C1E21] dark:text-white">
                    Payment & Upgrade Requests ({upgrades.length})
                  </h3>
                </div>
                {upgrades.length === 0 ? (
                  <p className="px-5 py-8 text-center text-xs text-[#65676B] dark:text-[#8E95A0]">
                    No payment requests submitted by this user.
                  </p>
                ) : (
                  <div className="divide-y divide-[#E4E6EB] dark:divide-[#2A2E35]">
                    {upgrades.map((req) => (
                      <div key={req.id} className="space-y-2.5 px-5 py-4 text-xs">
                        <div className="flex flex-wrap items-start justify-between gap-3">
                          <div className="space-y-1">
                            <div className="flex flex-wrap items-center gap-2">
                              <span className="font-semibold text-[#1C1E21] dark:text-white">
                                {planLabel(req.requestedPlan)} · {req.durationMonths || 1} mo
                              </span>
                              <span className="font-mono font-bold text-[#0084FF]">
                                ${req.quotedTotalUsd.toFixed(2)}
                              </span>
                              <span
                                className={`rounded-full px-2 py-0.5 text-[10px] font-semibold uppercase ${
                                  req.status === 'approved'
                                    ? 'bg-[#16A34A]/15 text-[#15803D] dark:text-[#4ADE80]'
                                    : req.status === 'declined'
                                    ? 'bg-[#DC2626]/15 text-[#DC2626]'
                                    : 'bg-[#D97706]/15 text-[#B45309] dark:text-[#FBBF24]'
                                }`}
                              >
                                {req.status}
                              </span>
                            </div>
                            <p className="text-[11px] text-[#65676B] dark:text-[#8E95A0]">
                              {req.paymentMethodLabel} · {formatDateTime(req.createdAt)}
                            </p>
                            {req.proofCode && (
                              <button
                                type="button"
                                onClick={() => onCopy(req.proofCode)}
                                className="inline-flex items-center gap-1 rounded bg-[#F5F6F8] px-2 py-0.5 font-mono text-[11px] text-[#1C1E21] hover:bg-[#E4E6EB] dark:bg-[#1C1F26] dark:text-white"
                              >
                                Proof: {req.proofCode.slice(0, 32)}
                                <Copy className="h-3 w-3" />
                              </button>
                            )}
                          </div>
                          {req.status === 'pending' && (
                            <div className="flex items-center gap-1.5">
                              <button
                                type="button"
                                onClick={() =>
                                  void runAndReload(`upg-${req.id}`, () => onResolveUpgrade(req.id, 'approve'))
                                }
                                className="min-h-[32px] rounded-lg bg-[#16A34A] px-3 font-semibold text-white hover:bg-[#15803D]"
                              >
                                Approve
                              </button>
                              <button
                                type="button"
                                onClick={() => {
                                  setReviewTarget({ id: req.id, decision: 'decline' });
                                  setReviewNote('');
                                }}
                                className="min-h-[32px] rounded-lg border border-[#DC2626]/40 px-3 font-semibold text-[#DC2626] hover:bg-[#DC2626]/10"
                              >
                                Decline
                              </button>
                            </div>
                          )}
                        </div>
                        {reviewTarget?.id === req.id && (
                          <div className="flex flex-wrap items-center gap-2 rounded-lg bg-[#F8F9FB] p-2.5 dark:bg-[#1C1F26]">
                            <input
                              type="text"
                              value={reviewNote}
                              onChange={(e) => setReviewNote(e.target.value)}
                              placeholder="Optional note sent to user..."
                              className="min-h-[32px] flex-1 rounded border border-[#E4E6EB] bg-white px-2.5 text-xs dark:border-[#2A2E35] dark:bg-[#14171D] dark:text-white"
                            />
                            <button
                              type="button"
                              onClick={async () => {
                                const target = reviewTarget;
                                setReviewTarget(null);
                                await runAndReload(`upg-${target.id}`, () =>
                                  onResolveUpgrade(target.id, target.decision, reviewNote)
                                );
                              }}
                              className="min-h-[32px] rounded bg-[#DC2626] px-3 text-xs font-semibold text-white"
                            >
                              Confirm Decline
                            </button>
                            <button
                              type="button"
                              onClick={() => setReviewTarget(null)}
                              className="text-xs text-[#65676B] hover:underline"
                            >
                              Cancel
                            </button>
                          </div>
                        )}
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          )}

          {/* SECTION 5: ACTIVITY & ROOMS */}
          {section === 'activity' && (
            <div className="space-y-5">
              {/* Conversations */}
              <div className="rounded-xl border border-[#E4E6EB] bg-white dark:border-[#2A2E35] dark:bg-[#14171D]">
                <div className="flex items-center gap-2 border-b border-[#E4E6EB] px-5 py-3.5 dark:border-[#2A2E35]">
                  <MessageSquare className="h-4 w-4 text-[#0084FF]" />
                  <h3 className="font-display text-sm font-bold text-[#1C1E21] dark:text-white">
                    Conversations & Rooms ({rooms.length})
                  </h3>
                </div>
                {rooms.length === 0 ? (
                  <p className="px-5 py-6 text-center text-xs text-[#65676B]">Not in any active rooms.</p>
                ) : (
                  <div className="divide-y divide-[#E4E6EB] dark:divide-[#2A2E35]">
                    {rooms.map((r) => (
                      <div key={r.id} className="flex flex-wrap items-center justify-between gap-2 px-5 py-3 text-xs">
                        <div>
                          <p className="font-semibold text-[#1C1E21] dark:text-white">
                            {r.title}{' '}
                            <span className="ml-1 rounded bg-[#F0F2F5] px-1.5 py-0.5 text-[10px] font-medium uppercase text-[#65676B] dark:bg-[#1C1F26] dark:text-[#A0A6AE]">
                              {r.kind}
                            </span>
                            {r.locked && (
                              <span className="ml-1 rounded bg-[#DC2626]/10 px-1.5 py-0.5 text-[10px] font-semibold text-[#DC2626]">
                                Locked
                              </span>
                            )}
                          </p>
                          <p className="mt-0.5 text-[11px] text-[#65676B] dark:text-[#8E95A0]">
                            {r.memberCount} members · {r.onlineCount} online · {r.messageCount} msgs · Active {formatRelative(r.lastActivityAt)}
                          </p>
                        </div>
                        {onOpenRoom && (
                          <button
                            type="button"
                            onClick={() => {
                              onOpenRoom(r.id);
                              onClose();
                            }}
                            className="min-h-[30px] rounded-lg border border-[#E4E6EB] px-2.5 text-[11px] font-semibold text-[#0084FF] hover:bg-[#0084FF]/10 dark:border-[#2A2E35]"
                          >
                            Inspect Room
                          </button>
                        )}
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {/* Safety Reports */}
              <div className="rounded-xl border border-[#E4E6EB] bg-white dark:border-[#2A2E35] dark:bg-[#14171D]">
                <div className="flex items-center gap-2 border-b border-[#E4E6EB] px-5 py-3.5 dark:border-[#2A2E35]">
                  <ShieldAlert className="h-4 w-4 text-[#D97706]" />
                  <h3 className="font-display text-sm font-bold text-[#1C1E21] dark:text-white">
                    Safety Reports ({reports.length})
                  </h3>
                </div>
                {reports.length === 0 ? (
                  <p className="px-5 py-6 text-center text-xs text-[#65676B]">No reports involving this user.</p>
                ) : (
                  <div className="divide-y divide-[#E4E6EB] dark:divide-[#2A2E35]">
                    {reports.map((rep) => {
                      const isTarget = rep.reportedUserId === liveAcc.userId;
                      return (
                        <div key={rep.id} className="flex flex-wrap items-center justify-between gap-3 px-5 py-3 text-xs">
                          <div>
                            <p className="font-semibold text-[#1C1E21] dark:text-white">
                              {isTarget ? `Reported by ${rep.reporterName}` : `Filed against ${rep.reportedName}`} ·{' '}
                              <span className="capitalize text-[#D97706]">{rep.reason}</span>
                            </p>
                            <p className="mt-0.5 text-[11px] text-[#65676B] dark:text-[#8E95A0]">
                              {rep.note || 'No note'} · {formatDateTime(rep.createdAt)} · Status: {rep.status}
                            </p>
                          </div>
                          {rep.status === 'open' && (
                            <div className="flex gap-1.5">
                              <button
                                type="button"
                                onClick={() =>
                                  void runAndReload(`rep-${rep.id}`, () => onUpdateReportStatus(rep.id, 'resolved'))
                                }
                                className="rounded-md bg-[#16A34A]/15 px-2.5 py-1 text-[11px] font-semibold text-[#15803D] dark:text-[#4ADE80]"
                              >
                                Resolve
                              </button>
                              <button
                                type="button"
                                onClick={() =>
                                  void runAndReload(`rep-${rep.id}`, () => onUpdateReportStatus(rep.id, 'dismissed'))
                                }
                                className="rounded-md bg-[#F0F2F5] px-2.5 py-1 text-[11px] font-semibold text-[#65676B] dark:bg-[#1C1F26]"
                              >
                                Dismiss
                              </button>
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>

              {/* Audit Log */}
              <div className="rounded-xl border border-[#E4E6EB] bg-white dark:border-[#2A2E35] dark:bg-[#14171D]">
                <div className="flex items-center gap-2 border-b border-[#E4E6EB] px-5 py-3.5 dark:border-[#2A2E35]">
                  <Activity className="h-4 w-4 text-[#0084FF]" />
                  <h3 className="font-display text-sm font-bold text-[#1C1E21] dark:text-white">
                    Recent Audit Events ({audit.length})
                  </h3>
                </div>
                {audit.length === 0 ? (
                  <p className="px-5 py-6 text-center text-xs text-[#65676B]">No recent audit events mention this user.</p>
                ) : (
                  <div className="divide-y divide-[#E4E6EB] dark:divide-[#2A2E35]">
                    {audit.map((entry) => (
                      <div key={entry.id} className="flex flex-wrap items-start justify-between gap-2 px-5 py-2.5 text-xs">
                        <div>
                          <span className="font-semibold text-[#1C1E21] dark:text-white">{entry.actor}</span>{' '}
                          <span className="text-[#65676B] dark:text-[#A0A6AE]">{entry.summary}</span>
                        </div>
                        <span className="shrink-0 font-mono text-[10.5px] text-[#65676B] dark:text-[#8E95A0]">
                          {formatDateTime(entry.timestamp)}
                        </span>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          )}
        </div>
      </main>
    </div>
  );
}
