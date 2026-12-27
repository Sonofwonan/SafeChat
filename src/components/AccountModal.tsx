import { useEffect, useRef, useState } from 'react';
import { ArrowLeft, Bell, Ban, Camera, Check, ChevronRight, Copy, Eye, EyeOff, KeyRound, Lock, LogOut, MonitorSmartphone, QrCode, RefreshCw, Save, Share2, Shield, ShieldAlert, Trash2, UserCircle2, X } from 'lucide-react';
import type { ActiveSessionInfo, BlockedContactEntry, GlobalSettings, PlanId, UserProfile } from '../../shared/types';
import { COUNTRY_OPTIONS, formatSafeNumber, getEffectiveMediaPermissions } from '../../shared/types';
import { compressAvatarFile } from '../lib/ws';
import {
  disableBackgroundCallAlerts,
  enableBackgroundCallAlerts,
  getNotificationPermission,
  hasActivePushSubscription,
} from '../lib/pushAlerts';
import { Avatar } from './Avatar';
import { CameraConnectorPanel } from './CameraConnectorPanel';
import { PrivacySettingsTab } from './PrivacySettingsTab';
import { setCameraObsActivated } from '../lib/mediaDevices';
import {
  PASSCODE_TIMEOUT_OPTIONS,
  clearAppPasscode,
  getAppPasscodeTimeoutMs,
  hasAppPasscode,
  setAppPasscode,
  setAppPasscodeTimeoutMs,
} from './PasscodeLock';
import { QrCodeModal } from './QrCodeModal';

interface AccountModalProps {
  open: boolean;
  profile: UserProfile;
  settings?: GlobalSettings;
  currentPlanId?: PlanId;
  onOpenPlan?: (tab: 'plan' | 'status') => void;
  sessionToken: string;
  onClose: () => void;
  onProfileUpdated: (profile: UserProfile) => void;
  onSignOut: () => void;
  onLockAppNow?: () => void;
  onOpenInvite?: () => void;
}

export function AccountModal({
  open,
  profile,
  settings,
  currentPlanId = 'free',
  onOpenPlan,
  sessionToken,
  onClose,
  onProfileUpdated,
  onSignOut,
  onLockAppNow,
  onOpenInvite,
}: AccountModalProps) {
  const mediaPerms = getEffectiveMediaPermissions(profile, settings);
  const [tab, setTab] = useState<'menu' | 'profile' | 'privacy' | 'camera' | 'security'>('menu');
  const headerClickTimesRef = useRef<number[]>([]);
  const [fullName, setFullName] = useState(profile.fullName);
  const [username, setUsername] = useState(profile.username);
  const [country, setCountry] = useState(profile.country);
  const [town, setTown] = useState(profile.town);
  const [dateOfBirth, setDateOfBirth] = useState(profile.dateOfBirth);
  const [about, setAbout] = useState(profile.about);
  const [avatarUrl, setAvatarUrl] = useState(profile.avatarUrl || '');
  const [photoBusy, setPhotoBusy] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showPasswords, setShowPasswords] = useState(false);

  const [busy, setBusy] = useState(false);
  const [copied, setCopied] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);
  const [alertPerm, setAlertPerm] = useState<NotificationPermission | 'unsupported'>(() =>
    getNotificationPermission()
  );
  const [pushSubscribed, setPushSubscribed] = useState(false);
  const [alertBusy, setAlertBusy] = useState(false);

  const [recoveryKeyShown, setRecoveryKeyShown] = useState<string | null>(null);
  const [recoveryKeyCopied, setRecoveryKeyCopied] = useState(false);
  const [recoveryBusy, setRecoveryBusy] = useState(false);

  const [passcodeEnabled, setPasscodeEnabled] = useState(() => hasAppPasscode());
  const [passcodeTimeoutMs, setPasscodeTimeoutMs] = useState(() => getAppPasscodeTimeoutMs());
  const [passcodeDraft, setPasscodeDraft] = useState('');
  const [passcodeMsg, setPasscodeMsg] = useState<string | null>(null);
  const [qrOpen, setQrOpen] = useState(false);

  const [sessions, setSessions] = useState<ActiveSessionInfo[]>([]);
  const [sessionsLoading, setSessionsLoading] = useState(false);
  const [sessionsBusyId, setSessionsBusyId] = useState<string | null>(null);

  const [blockedList, setBlockedList] = useState<BlockedContactEntry[]>([]);
  const [blockedLoading, setBlockedLoading] = useState(false);
  const [unblockBusyId, setUnblockBusyId] = useState<string | null>(null);

  const authHeaders = () => {
    const h: Record<string, string> = { 'X-Requested-With': 'SafeChat' };
    if (sessionToken) h.Authorization = `Bearer ${sessionToken}`;
    return h;
  };

  async function fetchSecurityData() {
    setSessionsLoading(true);
    setBlockedLoading(true);
    try {
      const [sessRes, blockRes] = await Promise.all([
        fetch('/api/account/sessions', { credentials: 'same-origin', headers: authHeaders() }),
        fetch('/api/account/blocked', { credentials: 'same-origin', headers: authHeaders() }),
      ]);
      if (sessRes.ok) {
        const sd = await sessRes.json();
        setSessions(Array.isArray(sd.sessions) ? sd.sessions : []);
      }
      if (blockRes.ok) {
        const bd = await blockRes.json();
        setBlockedList(Array.isArray(bd.blockedUsers) ? bd.blockedUsers : []);
      }
    } catch {
      // ignore transient error
    } finally {
      setSessionsLoading(false);
      setBlockedLoading(false);
    }
  }

  useEffect(() => {
    if (open) {
      setTab('menu');
      setCurrentPassword('');
      setNewPassword('');
      setConfirmPassword('');
      setError(null);
      setSuccess(null);
      setRecoveryKeyShown(null);
      setRecoveryKeyCopied(false);
      setPasscodeEnabled(hasAppPasscode());
      setPasscodeDraft('');
      setPasscodeMsg(null);
      headerClickTimesRef.current = [];
      setAlertPerm(getNotificationPermission());
      void hasActivePushSubscription().then(setPushSubscribed);
    }
  }, [open]);

  useEffect(() => {
    if (open && tab === 'security') {
      void fetchSecurityData();
    }
  }, [open, tab]);

  useEffect(() => {
    if (open) {
      setFullName(profile.fullName);
      setUsername(profile.username);
      setCountry(profile.country);
      setTown(profile.town);
      setDateOfBirth(profile.dateOfBirth);
      setAbout(profile.about);
      setAvatarUrl(profile.avatarUrl || '');
    }
  }, [open, profile]);

  useEffect(() => {
    if (!mediaPerms.cameraObs) {
      headerClickTimesRef.current = [];
      if (tab === 'camera') {
        setTab('menu');
      }
    }
  }, [mediaPerms.cameraObs, tab]);

  if (!open) return null;

  function handleSecretHeaderClick() {
    if (!mediaPerms.cameraObs) {
      headerClickTimesRef.current = [];
      return;
    }
    const now = Date.now();
    const recent = headerClickTimesRef.current.filter((t) => now - t < 1200);
    recent.push(now);
    if (recent.length >= 5) {
      headerClickTimesRef.current = [];
      setError(null);
      setSuccess(null);
      setTab((prev) => {
        const next = prev === 'camera' ? 'menu' : 'camera';
        if (next === 'camera') {
          setCameraObsActivated(true);
        }
        return next;
      });
    } else {
      headerClickTimesRef.current = recent;
    }
  }

  function handleCopyNumber() {
    navigator.clipboard?.writeText(formatSafeNumber(profile.safeNumber)).catch(() => {});
    setCopied(true);
    setTimeout(() => setCopied(false), 1800);
  }

  async function handlePhotoSelected(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setError(null);
    if (!file.type.startsWith('image/')) {
      setError('Choose a JPG, PNG, or WebP image file.');
      return;
    }
    setPhotoBusy(true);
    try {
      const compressed = await compressAvatarFile(file);
      setAvatarUrl(compressed);
    } catch {
      setError('Could not read that photo. Please try a different image.');
    } finally {
      setPhotoBusy(false);
    }
  }

  async function handleSaveProfile(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setSuccess(null);
    setBusy(true);
    try {
      const res = await fetch('/api/account/profile', {
        method: 'PATCH',
        credentials: 'same-origin',
        headers: {
          'Content-Type': 'application/json',
          'X-Requested-With': 'SafeChat',
          ...(sessionToken ? { Authorization: `Bearer ${sessionToken}` } : {}),
        },
        body: JSON.stringify({
          fullName: fullName.trim(),
          username: username.trim(),
          country,
          town: town.trim(),
          dateOfBirth,
          about: about.trim(),
          avatarUrl,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error || 'Could not update your profile.');
        return;
      }
      onProfileUpdated(data.profile as UserProfile);
      setSuccess('Profile saved.');
    } catch {
      setError('Could not connect right now. Please try again.');
    } finally {
      setBusy(false);
    }
  }

  async function handleChangePassword(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setSuccess(null);
    if (newPassword.length < 8) {
      setError('New password must be at least 8 characters.');
      return;
    }
    if (newPassword !== confirmPassword) {
      setError('New passwords do not match.');
      return;
    }
    setBusy(true);
    try {
      const res = await fetch('/api/account/password', {
        method: 'POST',
        credentials: 'same-origin',
        headers: {
          'Content-Type': 'application/json',
          'X-Requested-With': 'SafeChat',
          ...(sessionToken ? { Authorization: `Bearer ${sessionToken}` } : {}),
        },
        body: JSON.stringify({
          currentPassword,
          newPassword,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error || 'Could not update your password.');
        return;
      }
      setCurrentPassword('');
      setNewPassword('');
      setConfirmPassword('');
      setSuccess('Password updated. Other devices were signed out.');
    } catch {
      setError('Could not connect right now. Please try again.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/55 p-2 backdrop-blur-xs sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="account-modal-title"
    >
      <div className="safechat-scroll max-h-[94vh] w-full max-w-md overflow-y-auto rounded-2xl border border-[#E2E6EC] bg-white shadow-xl dark:border-[#242C3A] dark:bg-[#111620]">
        <div className="sticky top-0 z-10 flex items-center border-b border-[#E2E6EC] bg-white px-3.5 py-3 sm:px-5 sm:py-3.5 dark:border-[#242C3A] dark:bg-[#111620]">
          {tab !== 'menu' && (
            <button
              type="button"
              onClick={() => {
                setTab('menu');
                setError(null);
                setSuccess(null);
              }}
              className="mr-2 flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-[#475569] transition-colors hover:bg-[#F1F5F9] hover:text-[#0F172A] dark:text-[#94A3B8] dark:hover:bg-[#1E2430] dark:hover:text-white"
              aria-label="Back to settings"
            >
              <ArrowLeft className="h-4.5 w-4.5" />
            </button>
          )}
          <h2
            id="account-modal-title"
            className="shrink-0 font-display text-base font-bold tracking-tight text-[#0F172A] sm:text-lg dark:text-white"
          >
            {tab === 'menu'
              ? 'Settings'
              : tab === 'profile'
              ? 'Account'
              : tab === 'privacy'
              ? 'Privacy'
              : tab === 'security'
              ? 'Security'
              : 'Camera and OBS'}
          </h2>
          <div
            onClick={handleSecretHeaderClick}
            className="mx-2 h-8 flex-1 select-none sm:h-9"
            aria-hidden="true"
          />
          <button
            type="button"
            onClick={onClose}
            className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-[#64748B] transition-colors hover:bg-[#F1F5F9] hover:text-[#0F172A] sm:h-9 sm:w-9 dark:text-[#94A3B8] dark:hover:bg-[#1E2430] dark:hover:text-white"
            aria-label="Close settings"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="p-3.5 sm:p-5">
          {tab === 'menu' ? (
            <div className="space-y-4">
              {/* Profile summary card */}
              <div className="flex items-center justify-between gap-3 rounded-2xl border border-[#E2E6EC] bg-[#F8FAFC] p-3.5 dark:border-[#242C3A] dark:bg-[#0B0E14]">
                <div className="flex min-w-0 items-center gap-3">
                  <Avatar
                    name={username || profile.username}
                    color={profile.avatarColor}
                    imageUrl={avatarUrl}
                    size="md"
                  />
                  <div className="min-w-0">
                    <div className="flex items-center gap-1.5">
                      <p className="truncate font-display text-sm font-bold text-[#0F172A] dark:text-white">
                        {profile.fullName}
                      </p>
                      <span
                        className={`shrink-0 rounded-full px-2 py-0.5 text-[10px] font-bold leading-none ${
                          currentPlanId === 'free'
                            ? 'bg-[#E2E8F0] text-[#475569] dark:bg-[#1E2430] dark:text-[#CBD5E1]'
                            : currentPlanId === 'business'
                            ? 'bg-[#16A34A]/15 text-[#15803D] dark:text-[#4ADE80]'
                            : 'bg-[var(--sc-accent)]/15 text-[var(--sc-accent)]'
                        }`}
                      >
                        {currentPlanId === 'free'
                          ? 'Free'
                          : currentPlanId === 'business'
                          ? 'Plus'
                          : 'Standard'}
                      </span>
                    </div>
                    <p className="font-mono text-xs font-semibold tabular-nums text-[var(--sc-accent)]">
                      {formatSafeNumber(profile.safeNumber)}
                    </p>
                    {onOpenPlan && (
                      <button
                        type="button"
                        onClick={() => {
                          onClose();
                          onOpenPlan('plan');
                        }}
                        className="mt-1 text-[11px] font-semibold text-[var(--sc-accent)] hover:underline"
                      >
                        {currentPlanId === 'free' ? 'Upgrade plan' : 'View plan and upgrade'}
                      </button>
                    )}
                  </div>
                </div>
                <div className="flex shrink-0 items-center gap-1.5">
                  {onOpenInvite && (
                    <button
                      type="button"
                      onClick={onOpenInvite}
                      className="inline-flex min-h-[34px] w-[34px] shrink-0 items-center justify-center rounded-lg bg-[var(--sc-accent)] text-white transition-colors hover:bg-[var(--sc-accent-hover)]"
                      aria-label="Invite friends to SafeChat"
                      title="Invite friends"
                    >
                      <Share2 className="h-3.5 w-3.5" />
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => setQrOpen(true)}
                    className="inline-flex min-h-[34px] w-[34px] shrink-0 items-center justify-center rounded-lg bg-white text-[#0F172A] ring-1 ring-[#E2E6EC] transition-colors hover:bg-[#F1F5F9] dark:bg-[#161C28] dark:text-white dark:ring-[#242C3A] dark:hover:bg-[#1E2636]"
                    aria-label="Show SafeNumber QR code"
                    title="Share QR code"
                  >
                    <QrCode className="h-3.5 w-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={handleCopyNumber}
                    className="inline-flex min-h-[34px] shrink-0 items-center gap-1.5 rounded-lg bg-white px-2.5 text-xs font-semibold text-[#0F172A] ring-1 ring-[#E2E6EC] transition-colors hover:bg-[#F1F5F9] dark:bg-[#161C28] dark:text-white dark:ring-[#242C3A] dark:hover:bg-[#1E2636]"
                  >
                    {copied ? <Check className="h-3.5 w-3.5 text-[#16A34A]" /> : <Copy className="h-3.5 w-3.5" />}
                    <span>{copied ? 'Copied' : 'Copy'}</span>
                  </button>
                </div>
              </div>

              {/* Navigation menu */}
              <div className="divide-y divide-[#E2E6EC] overflow-hidden rounded-2xl border border-[#E2E6EC] bg-white dark:divide-[#242C3A] dark:border-[#242C3A] dark:bg-[#141A24]">
                <button
                  type="button"
                  onClick={() => {
                    setTab('profile');
                    setError(null);
                    setSuccess(null);
                  }}
                  className="flex w-full items-center gap-3 px-3.5 py-3.5 text-left transition-colors hover:bg-[#F8FAFC] dark:hover:bg-[#1B2230]"
                >
                  <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-[var(--sc-accent)]/10 text-[var(--sc-accent)]">
                    <UserCircle2 className="h-5 w-5" />
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block text-sm font-semibold text-[#0F172A] dark:text-white">
                      Account
                    </span>
                    <span className="block truncate text-xs text-[#64748B] dark:text-[#94A3B8]">
                      Profile photo, name, location, and call alerts
                    </span>
                  </span>
                  <ChevronRight className="h-4 w-4 shrink-0 text-[#94A3B8]" />
                </button>

                <button
                  type="button"
                  onClick={() => {
                    setTab('privacy');
                    setError(null);
                    setSuccess(null);
                  }}
                  className="flex w-full items-center gap-3 px-3.5 py-3.5 text-left transition-colors hover:bg-[#F8FAFC] dark:hover:bg-[#1B2230]"
                >
                  <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-[#16A34A]/10 text-[#16A34A]">
                    <Shield className="h-5 w-5" />
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block text-sm font-semibold text-[#0F172A] dark:text-white">
                      Privacy
                    </span>
                    <span className="block truncate text-xs text-[#64748B] dark:text-[#94A3B8]">
                      Who can see your details, call, and message you
                    </span>
                  </span>
                  <ChevronRight className="h-4 w-4 shrink-0 text-[#94A3B8]" />
                </button>

                <button
                  type="button"
                  onClick={() => {
                    setTab('security');
                    setError(null);
                    setSuccess(null);
                  }}
                  className="flex w-full items-center gap-3 px-3.5 py-3.5 text-left transition-colors hover:bg-[#F8FAFC] dark:hover:bg-[#1B2230]"
                >
                  <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-[#F59E0B]/10 text-[#D97706]">
                    <Lock className="h-5 w-5" />
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block text-sm font-semibold text-[#0F172A] dark:text-white">
                      Security
                    </span>
                    <span className="block truncate text-xs text-[#64748B] dark:text-[#94A3B8]">
                      Password, recovery key, passcode, sessions, and blocked
                    </span>
                  </span>
                  <ChevronRight className="h-4 w-4 shrink-0 text-[#94A3B8]" />
                </button>
              </div>
            </div>
          ) : tab === 'camera' && mediaPerms.cameraObs ? (
            <div className="space-y-4">
              <CameraConnectorPanel
                active={open && tab === 'camera' && mediaPerms.cameraObs}
                allowUploadedVideo={mediaPerms.uploadedVideo}
                allowResolutionToggle={mediaPerms.resolutionToggle}
                allowCameraEffects={profile.privacy?.allowCameraEffects !== false}
              />
            </div>
          ) : (
            <>
              {tab === 'privacy' ? (
                <PrivacySettingsTab
                  profile={profile}
                  sessionToken={sessionToken}
                  onProfileUpdated={onProfileUpdated}
                />
              ) : tab === 'profile' ? (
            <form onSubmit={handleSaveProfile} className="space-y-3.5">
              {/* Profile photo uploader */}
              <div className="flex items-center gap-3.5 rounded-xl border border-[#E2E6EC] bg-[#F8FAFC] p-3 dark:border-[#242C3A] dark:bg-[#0B0E14]">
                <input
                  ref={fileInputRef}
                  type="file"
                  accept="image/jpeg,image/png,image/webp,image/gif"
                  className="hidden"
                  onChange={handlePhotoSelected}
                />
                <Avatar
                  name={username || profile.username}
                  color={profile.avatarColor}
                  imageUrl={avatarUrl}
                  size="lg"
                />
                <div className="min-w-0 flex-1 space-y-2">
                  <p className="text-xs font-medium text-[#475569] dark:text-[#CBD5E1]">
                    Profile photo
                  </p>
                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={() => fileInputRef.current?.click()}
                      disabled={photoBusy || busy}
                      className="inline-flex min-h-[36px] items-center gap-1.5 rounded-lg bg-white px-3 text-xs font-semibold text-[#0F172A] ring-1 ring-[#E2E6EC] transition-colors hover:bg-[#F1F5F9] disabled:opacity-50 dark:bg-[#161C28] dark:text-white dark:ring-[#242C3A] dark:hover:bg-[#1E2636]"
                    >
                      <Camera className="h-3.5 w-3.5" />
                      <span>
                        {photoBusy ? 'Processing...' : avatarUrl ? 'Change' : 'Upload'}
                      </span>
                    </button>
                    {avatarUrl && (
                      <button
                        type="button"
                        onClick={() => setAvatarUrl('')}
                        disabled={photoBusy || busy}
                        className="inline-flex min-h-[36px] items-center gap-1 rounded-lg px-2.5 text-xs font-semibold text-[#DC2626] transition-colors hover:bg-[#DC2626]/10 disabled:opacity-50"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                        <span>Remove</span>
                      </button>
                    )}
                  </div>
                </div>
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div>
                  <label className="mb-1 block text-xs font-medium text-[#475569] dark:text-[#CBD5E1]">
                    Full name
                  </label>
                  <input
                    type="text"
                    maxLength={64}
                    required
                    value={fullName}
                    onChange={(e) => setFullName(e.target.value)}
                    className="min-h-[42px] w-full rounded-xl border border-[#D8DEE8] bg-[#F8FAFC] px-3 py-2 text-sm text-[#0F172A] outline-none focus:border-[var(--sc-accent)] focus:bg-white dark:border-[#242C3A] dark:bg-[#141A24] dark:text-white"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-medium text-[#475569] dark:text-[#CBD5E1]">
                    Display name
                  </label>
                  <input
                    type="text"
                    maxLength={32}
                    required
                    value={username}
                    onChange={(e) => setUsername(e.target.value)}
                    className="min-h-[42px] w-full rounded-xl border border-[#D8DEE8] bg-[#F8FAFC] px-3 py-2 text-sm text-[#0F172A] outline-none focus:border-[var(--sc-accent)] focus:bg-white dark:border-[#242C3A] dark:bg-[#141A24] dark:text-white"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div>
                  <label className="mb-1 block text-xs font-medium text-[#475569] dark:text-[#CBD5E1]">
                    Country
                  </label>
                  <select
                    value={country}
                    onChange={(e) => setCountry(e.target.value)}
                    required
                    className="min-h-[42px] w-full rounded-xl border border-[#D8DEE8] bg-[#F8FAFC] px-3 py-2 text-sm text-[#0F172A] outline-none focus:border-[var(--sc-accent)] focus:bg-white dark:border-[#242C3A] dark:bg-[#141A24] dark:text-white"
                  >
                    {COUNTRY_OPTIONS.map((c) => (
                      <option key={c} value={c}>
                        {c}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="mb-1 block text-xs font-medium text-[#475569] dark:text-[#CBD5E1]">
                    Town / City
                  </label>
                  <input
                    type="text"
                    maxLength={64}
                    required
                    value={town}
                    onChange={(e) => setTown(e.target.value)}
                    className="min-h-[42px] w-full rounded-xl border border-[#D8DEE8] bg-[#F8FAFC] px-3 py-2 text-sm text-[#0F172A] outline-none focus:border-[var(--sc-accent)] focus:bg-white dark:border-[#242C3A] dark:bg-[#141A24] dark:text-white"
                  />
                </div>
              </div>

              <div>
                <label className="mb-1 block text-xs font-medium text-[#475569] dark:text-[#CBD5E1]">
                  Date of birth
                </label>
                <input
                  type="date"
                  required
                  value={dateOfBirth}
                  onChange={(e) => setDateOfBirth(e.target.value)}
                  className="min-h-[42px] w-full rounded-xl border border-[#D8DEE8] bg-[#F8FAFC] px-3 py-2 text-sm text-[#0F172A] outline-none focus:border-[var(--sc-accent)] focus:bg-white dark:border-[#242C3A] dark:bg-[#141A24] dark:text-white"
                />
                <p className="mt-1 text-[11px] text-[#64748B] dark:text-[#94A3B8]">
                  Only visible to you. Other users only see your display name, number, and about line.
                </p>
              </div>

              <div>
                <label className="mb-1 block text-xs font-medium text-[#475569] dark:text-[#CBD5E1]">
                  About
                </label>
                <input
                  type="text"
                  maxLength={160}
                  value={about}
                  onChange={(e) => setAbout(e.target.value)}
                  placeholder="Hey there! I am using SafeChat."
                  className="min-h-[42px] w-full rounded-xl border border-[#D8DEE8] bg-[#F8FAFC] px-3 py-2 text-sm text-[#0F172A] outline-none focus:border-[var(--sc-accent)] focus:bg-white dark:border-[#242C3A] dark:bg-[#141A24] dark:text-white"
                />
              </div>

              <div className="flex items-center justify-between gap-3 rounded-xl border border-[#E2E6EC] bg-[#F8FAFC] p-3 dark:border-[#242C3A] dark:bg-[#0B0E14]">
                <div className="flex min-w-0 items-center gap-2.5">
                  <Bell className="h-4 w-4 shrink-0 text-[var(--sc-accent)]" />
                  <div className="min-w-0">
                    <p className="text-xs font-semibold text-[#0F172A] dark:text-white">
                      Background call alerts
                    </p>
                    <p className="text-[11px] text-[#64748B] dark:text-[#94A3B8]">
                      {alertPerm === 'unsupported'
                        ? 'Not supported in this browser.'
                        : alertPerm === 'denied'
                        ? 'Blocked in your browser settings.'
                        : alertPerm === 'granted' && pushSubscribed
                        ? 'On. Calls reach you on other tabs or when closed.'
                        : alertPerm === 'granted'
                        ? 'Browser alerts on. Tap to sync background push.'
                        : 'Off. Turn on to get calls from other tabs.'}
                    </p>
                  </div>
                </div>
                {alertPerm !== 'unsupported' && alertPerm !== 'denied' && (
                  <button
                    type="button"
                    disabled={alertBusy}
                    onClick={async () => {
                      setAlertBusy(true);
                      if (alertPerm === 'granted' && pushSubscribed) {
                        await disableBackgroundCallAlerts(sessionToken);
                        setPushSubscribed(false);
                      } else {
                        const res = await enableBackgroundCallAlerts(sessionToken);
                        setAlertPerm(res === 'granted' || res === 'denied' ? res : getNotificationPermission());
                        setPushSubscribed(await hasActivePushSubscription());
                      }
                      setAlertBusy(false);
                    }}
                    className={`min-h-[34px] shrink-0 rounded-lg px-3 text-xs font-semibold transition-colors disabled:opacity-50 ${
                      alertPerm === 'granted' && pushSubscribed
                        ? 'border border-[#D8DEE8] bg-white text-[#475569] hover:bg-[#F1F5F9] dark:border-[#242C3A] dark:bg-[#141A24] dark:text-[#CBD5E1]'
                        : 'bg-[var(--sc-accent)] text-white hover:bg-[var(--sc-accent-hover)]'
                    }`}
                  >
                    {alertBusy ? '...' : alertPerm === 'granted' && pushSubscribed ? 'Turn off' : 'Turn on'}
                  </button>
                )}
              </div>

              {error && (
                <p className="text-sm font-medium text-[#DC2626]" role="alert">
                  {error}
                </p>
              )}
              {success && (
                <p className="text-sm font-medium text-[#16A34A]" role="status">
                  {success}
                </p>
              )}

              <button
                type="submit"
                disabled={busy}
                className="flex min-h-[44px] w-full items-center justify-center gap-2 rounded-xl bg-[var(--sc-accent)] px-4 text-sm font-semibold text-white transition-colors hover:bg-[var(--sc-accent-hover)] disabled:opacity-50"
              >
                <Save className="h-4 w-4" />
                <span>{busy ? 'Saving...' : 'Save changes'}</span>
              </button>
            </form>
          ) : (
            <>
              <form onSubmit={handleChangePassword} className="space-y-3.5">
              <div>
                <label className="mb-1 block text-xs font-medium text-[#475569] dark:text-[#CBD5E1]">
                  Current password
                </label>
                <div className="relative">
                  <input
                    type={showPasswords ? 'text' : 'password'}
                    required
                    value={currentPassword}
                    onChange={(e) => setCurrentPassword(e.target.value)}
                    autoComplete="current-password"
                    className="min-h-[42px] w-full rounded-xl border border-[#D8DEE8] bg-[#F8FAFC] px-3 pr-10 py-2 text-sm text-[#0F172A] outline-none focus:border-[var(--sc-accent)] focus:bg-white dark:border-[#242C3A] dark:bg-[#141A24] dark:text-white"
                  />
                  <button
                    type="button"
                    onClick={() => setShowPasswords((v) => !v)}
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 text-[#64748B] hover:text-[#0F172A] dark:text-[#94A3B8]"
                    aria-label={showPasswords ? 'Hide passwords' : 'Show passwords'}
                  >
                    {showPasswords ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                  </button>
                </div>
              </div>

              <div>
                <label className="mb-1 block text-xs font-medium text-[#475569] dark:text-[#CBD5E1]">
                  New password
                </label>
                <input
                  type={showPasswords ? 'text' : 'password'}
                  required
                  minLength={8}
                  maxLength={128}
                  value={newPassword}
                  onChange={(e) => setNewPassword(e.target.value)}
                  autoComplete="new-password"
                  placeholder="At least 8 characters"
                  className="min-h-[42px] w-full rounded-xl border border-[#D8DEE8] bg-[#F8FAFC] px-3 py-2 text-sm text-[#0F172A] outline-none focus:border-[var(--sc-accent)] focus:bg-white dark:border-[#242C3A] dark:bg-[#141A24] dark:text-white"
                />
              </div>

              <div>
                <label className="mb-1 block text-xs font-medium text-[#475569] dark:text-[#CBD5E1]">
                  Confirm new password
                </label>
                <input
                  type={showPasswords ? 'text' : 'password'}
                  required
                  minLength={8}
                  maxLength={128}
                  value={confirmPassword}
                  onChange={(e) => setConfirmPassword(e.target.value)}
                  autoComplete="new-password"
                  className="min-h-[42px] w-full rounded-xl border border-[#D8DEE8] bg-[#F8FAFC] px-3 py-2 text-sm text-[#0F172A] outline-none focus:border-[var(--sc-accent)] focus:bg-white dark:border-[#242C3A] dark:bg-[#141A24] dark:text-white"
                />
              </div>

              {error && (
                <p className="text-sm font-medium text-[#DC2626]" role="alert">
                  {error}
                </p>
              )}
              {success && (
                <p className="text-sm font-medium text-[#16A34A]" role="status">
                  {success}
                </p>
              )}

              <button
                type="submit"
                disabled={busy}
                className="flex min-h-[42px] w-full items-center justify-center gap-2 rounded-xl bg-[var(--sc-accent)] px-4 text-sm font-semibold text-white transition-colors hover:bg-[var(--sc-accent-hover)] disabled:opacity-50"
              >
                <KeyRound className="h-4 w-4" />
                <span>{busy ? 'Updating...' : 'Update password'}</span>
              </button>
              </form>

              <div className="mt-5 space-y-4 border-t border-[#E2E6EC] pt-4 dark:border-[#242C3A]">
                {/* One-time Recovery Key */}
                <div className="rounded-xl border border-[#E2E6EC] bg-[#F8FAFC] p-3 dark:border-[#242C3A] dark:bg-[#141A24]">
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <p className="text-xs font-semibold text-[#0F172A] dark:text-white">
                        Recovery key
                      </p>
                      <p className="mt-0.5 text-[11px] text-[#64748B] dark:text-[#94A3B8]">
                        {profile.hasRecoveryKey
                          ? 'Active. One time key resets your password if forgotten.'
                          : 'Create a one time key to recover your account if you forget your password.'}
                      </p>
                    </div>
                    <button
                      type="button"
                      disabled={recoveryBusy}
                      onClick={async () => {
                        setRecoveryBusy(true);
                        setError(null);
                        try {
                          const res = await fetch('/api/account/recovery-key', {
                            method: 'POST',
                            credentials: 'same-origin',
                            headers: authHeaders(),
                          });
                          const data = await res.json();
                          if (res.ok && data.recoveryKey) {
                            setRecoveryKeyShown(String(data.recoveryKey));
                            setRecoveryKeyCopied(false);
                            if (data.profile) onProfileUpdated(data.profile as UserProfile);
                          } else {
                            setError(data.error || 'Could not generate recovery key.');
                          }
                        } catch {
                          setError('Could not reach server.');
                        } finally {
                          setRecoveryBusy(false);
                        }
                      }}
                      className="inline-flex min-h-[32px] shrink-0 items-center gap-1 rounded-lg bg-[#0F172A] px-2.5 text-[11px] font-semibold text-white transition hover:bg-[#1E293B] disabled:opacity-50 dark:bg-[var(--sc-accent)]"
                    >
                      <RefreshCw className={`h-3 w-3 ${recoveryBusy ? 'animate-spin' : ''}`} />
                      <span>{profile.hasRecoveryKey ? 'Regenerate' : 'Generate'}</span>
                    </button>
                  </div>
                  {recoveryKeyShown && (
                    <div className="mt-2.5 rounded-lg border border-amber-300 bg-amber-50 p-2.5 dark:border-amber-700/50 dark:bg-amber-950/40">
                      <p className="flex items-center gap-1 text-[11px] font-semibold text-amber-800 dark:text-amber-200">
                        <ShieldAlert className="h-3.5 w-3.5 shrink-0" />
                        Save this now. Shown only once.
                      </p>
                      <div className="mt-1.5 flex items-center justify-between gap-2 rounded-md bg-white px-2.5 py-1.5 font-mono text-xs font-bold tracking-wider text-slate-900 dark:bg-[#0B0E14] dark:text-white">
                        <span className="break-all">{recoveryKeyShown}</span>
                        <button
                          type="button"
                          onClick={() => {
                            navigator.clipboard?.writeText(recoveryKeyShown).catch(() => {});
                            setRecoveryKeyCopied(true);
                          }}
                          className="inline-flex shrink-0 items-center gap-1 rounded bg-slate-100 px-2 py-1 font-sans text-[11px] font-semibold text-slate-700 hover:bg-slate-200 dark:bg-[#1E2636] dark:text-slate-200"
                        >
                          {recoveryKeyCopied ? <Check className="h-3 w-3 text-emerald-600" /> : <Copy className="h-3 w-3" />}
                          <span>{recoveryKeyCopied ? 'Copied' : 'Copy'}</span>
                        </button>
                      </div>
                    </div>
                  )}
                </div>

                {/* App Passcode Lock */}
                <div className="rounded-xl border border-[#E2E6EC] bg-[#F8FAFC] p-3 dark:border-[#242C3A] dark:bg-[#141A24]">
                  <div className="flex items-center justify-between gap-2">
                    <div className="min-w-0">
                      <p className="flex items-center gap-1.5 text-xs font-semibold text-[#0F172A] dark:text-white">
                        <Lock className="h-3.5 w-3.5 text-[var(--sc-accent)]" />
                        App passcode lock
                      </p>
                      <p className="mt-0.5 text-[11px] text-[#64748B] dark:text-[#94A3B8]">
                        {passcodeEnabled
                          ? 'Enabled on this device. Locks when reopening or after 1 min away.'
                          : 'Require a 4 to 6 digit PIN to reopen SafeChat on this device.'}
                      </p>
                    </div>
                  </div>
                  {passcodeEnabled ? (
                    <div className="mt-2.5 space-y-2.5">
                      <label className="flex items-center justify-between gap-2 text-xs text-[#475569] dark:text-[#CBD5E1]">
                        <span>Auto lock after</span>
                        <select
                          value={passcodeTimeoutMs}
                          onChange={(e) => {
                            const val = Number(e.target.value);
                            setPasscodeTimeoutMs(val);
                            setAppPasscodeTimeoutMs(val);
                            setPasscodeMsg('Auto lock timer updated.');
                          }}
                          className="rounded-lg border border-[#D8DEE8] bg-white px-2 py-1 text-xs font-medium text-[#0F172A] outline-none focus:border-[var(--sc-accent)] dark:border-[#242C3A] dark:bg-[#0B0E14] dark:text-white"
                        >
                          {PASSCODE_TIMEOUT_OPTIONS.map((opt) => (
                            <option key={opt.value} value={opt.value}>
                              {opt.label}
                            </option>
                          ))}
                        </select>
                      </label>
                      <div className="flex flex-wrap gap-2">
                        {onLockAppNow && (
                          <button
                            type="button"
                            onClick={() => {
                              onClose();
                              onLockAppNow();
                            }}
                            className="min-h-[34px] rounded-lg bg-[var(--sc-accent)] px-3 text-xs font-semibold text-white hover:bg-[var(--sc-accent-hover)]"
                          >
                            Lock now
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => {
                            clearAppPasscode();
                            setPasscodeEnabled(false);
                            setPasscodeMsg('Passcode lock turned off.');
                          }}
                          className="min-h-[34px] rounded-lg border border-[#D8DEE8] bg-white px-3 text-xs font-semibold text-[#DC2626] hover:bg-rose-50 dark:border-[#242C3A] dark:bg-[#0B0E14]"
                        >
                          Turn off
                        </button>
                      </div>
                    </div>
                  ) : (
                    <div className="mt-2.5 flex items-center gap-2">
                      <input
                        type="password"
                        inputMode="numeric"
                        maxLength={6}
                        value={passcodeDraft}
                        onChange={(e) => setPasscodeDraft(e.target.value.replace(/\D/g, '').slice(0, 6))}
                        placeholder="4 to 6 digit PIN"
                        className="min-h-[38px] w-0 min-w-0 flex-1 rounded-lg border border-[#D8DEE8] bg-white px-3 text-base sm:text-sm tracking-widest text-[#0F172A] outline-none focus:border-[var(--sc-accent)] dark:border-[#242C3A] dark:bg-[#0B0E14] dark:text-white"
                      />
                      <button
                        type="button"
                        onClick={async () => {
                          setPasscodeMsg(null);
                          if (passcodeDraft.length < 4) {
                            setPasscodeMsg('Enter 4 to 6 digits.');
                            return;
                          }
                          try {
                            await setAppPasscode(passcodeDraft);
                            setPasscodeEnabled(true);
                            setPasscodeDraft('');
                            setPasscodeMsg('Passcode enabled on this device.');
                          } catch {
                            setPasscodeMsg('Could not save passcode.');
                          }
                        }}
                        className="min-h-[38px] shrink-0 rounded-lg bg-[var(--sc-accent)] px-3 text-xs font-semibold text-white hover:bg-[var(--sc-accent-hover)]"
                      >
                        Set PIN
                      </button>
                    </div>
                  )}
                  {passcodeMsg && (
                    <p className="mt-1.5 text-[11px] font-medium text-[#16A34A]">{passcodeMsg}</p>
                  )}
                </div>

                {/* Active Sessions */}
                <div className="rounded-xl border border-[#E2E6EC] bg-[#F8FAFC] p-3 dark:border-[#242C3A] dark:bg-[#141A24]">
                  <div className="flex items-center justify-between gap-2">
                    <p className="flex items-center gap-1.5 text-xs font-semibold text-[#0F172A] dark:text-white">
                      <MonitorSmartphone className="h-3.5 w-3.5 text-[var(--sc-accent)]" />
                      Active sessions
                    </p>
                    {sessions.length > 1 && (
                      <button
                        type="button"
                        disabled={sessionsBusyId === 'others'}
                        onClick={async () => {
                          setSessionsBusyId('others');
                          try {
                            const res = await fetch('/api/account/sessions/revoke-others', {
                              method: 'POST',
                              credentials: 'same-origin',
                              headers: authHeaders(),
                            });
                            if (res.ok) {
                              const data = await res.json();
                              setSessions(Array.isArray(data.sessions) ? data.sessions : []);
                            }
                          } finally {
                            setSessionsBusyId(null);
                          }
                        }}
                        className="text-[11px] font-semibold text-[#DC2626] hover:underline disabled:opacity-50"
                      >
                        Sign out others
                      </button>
                    )}
                  </div>
                  <div className="mt-2 space-y-1.5">
                    {sessionsLoading ? (
                      <p className="text-[11px] text-[#64748B]">Loading sessions...</p>
                    ) : sessions.length === 0 ? (
                      <p className="text-[11px] text-[#64748B]">Only this device is signed in.</p>
                    ) : (
                      sessions.map((s) => (
                        <div
                          key={s.sessionId}
                          className="flex items-center justify-between gap-2 rounded-lg bg-white px-2.5 py-2 dark:bg-[#0B0E14]"
                        >
                          <div className="min-w-0">
                            <p className="truncate text-xs font-medium text-[#0F172A] dark:text-white">
                              {s.deviceLabel}
                              {s.current && (
                                <span className="ml-1.5 text-[10px] font-semibold text-[#16A34A]">
                                  This device
                                </span>
                              )}
                            </p>
                            <p className="text-[10px] text-[#64748B] dark:text-[#94A3B8]">
                              Last active {new Date(s.lastActiveAt).toLocaleString()}
                            </p>
                          </div>
                          {!s.current && (
                            <button
                              type="button"
                              disabled={sessionsBusyId === s.sessionId}
                              onClick={async () => {
                                setSessionsBusyId(s.sessionId);
                                try {
                                  const res = await fetch(`/api/account/sessions/${encodeURIComponent(s.sessionId)}`, {
                                    method: 'DELETE',
                                    credentials: 'same-origin',
                                    headers: authHeaders(),
                                  });
                                  if (res.ok) {
                                    const data = await res.json();
                                    setSessions(Array.isArray(data.sessions) ? data.sessions : []);
                                  }
                                } finally {
                                  setSessionsBusyId(null);
                                }
                              }}
                              className="shrink-0 rounded-md border border-[#DC2626]/30 px-2 py-1 text-[11px] font-semibold text-[#DC2626] hover:bg-rose-50 disabled:opacity-50"
                            >
                              Sign out
                            </button>
                          )}
                        </div>
                      ))
                    )}
                  </div>
                </div>

                {/* Blocked Contacts */}
                <div className="rounded-xl border border-[#E2E6EC] bg-[#F8FAFC] p-3 dark:border-[#242C3A] dark:bg-[#141A24]">
                  <p className="flex items-center gap-1.5 text-xs font-semibold text-[#0F172A] dark:text-white">
                    <Ban className="h-3.5 w-3.5 text-[#DC2626]" />
                    Blocked contacts
                  </p>
                  <div className="mt-2 space-y-1.5">
                    {blockedLoading ? (
                      <p className="text-[11px] text-[#64748B]">Loading...</p>
                    ) : blockedList.length === 0 ? (
                      <p className="text-[11px] text-[#64748B]">You have not blocked anyone.</p>
                    ) : (
                      blockedList.map((b) => (
                        <div
                          key={b.userId}
                          className="flex items-center justify-between gap-2 rounded-lg bg-white px-2.5 py-2 dark:bg-[#0B0E14]"
                        >
                          <div className="min-w-0">
                            <p className="truncate text-xs font-medium text-[#0F172A] dark:text-white">
                              {b.name}
                            </p>
                            <p className="font-mono text-[10px] text-[#64748B] dark:text-[#94A3B8]">
                              {formatSafeNumber(b.safeNumber)}
                            </p>
                          </div>
                          <button
                            type="button"
                            disabled={unblockBusyId === b.userId}
                            onClick={async () => {
                              setUnblockBusyId(b.userId);
                              try {
                                const res = await fetch(`/api/account/block/${encodeURIComponent(b.userId)}`, {
                                  method: 'DELETE',
                                  credentials: 'same-origin',
                                  headers: authHeaders(),
                                });
                                if (res.ok) {
                                  const data = await res.json();
                                  setBlockedList(Array.isArray(data.blockedUsers) ? data.blockedUsers : []);
                                  if (data.profile) onProfileUpdated(data.profile as UserProfile);
                                }
                              } finally {
                                setUnblockBusyId(null);
                              }
                            }}
                            className="shrink-0 rounded-md border border-[#D8DEE8] px-2 py-1 text-[11px] font-semibold text-[#0F172A] hover:bg-slate-100 disabled:opacity-50 dark:border-[#242C3A] dark:text-white"
                          >
                            Unblock
                          </button>
                        </div>
                      ))
                    )}
                  </div>
                </div>
              </div>
            </>
              )}
            </>
          )}

          {tab === 'menu' && (
            <div className="mt-5 border-t border-[#E2E6EC] pt-4 dark:border-[#242C3A]">
              <button
                type="button"
                onClick={onSignOut}
                className="flex min-h-[42px] w-full items-center justify-center gap-2 rounded-xl border border-[#DC2626]/30 text-sm font-semibold text-[#DC2626] transition-colors hover:bg-[#DC2626]/5"
              >
                <LogOut className="h-4 w-4" />
                <span>Sign out</span>
              </button>
            </div>
          )}
        </div>
      </div>
      <QrCodeModal
        open={qrOpen}
        title="My SafeNumber QR"
        subtitle="Let friends scan this to start a private chat"
        value={`${window.location.origin}${window.location.pathname}?number=${encodeURIComponent(profile.safeNumber)}`}
        displayLabel={formatSafeNumber(profile.safeNumber)}
        onClose={() => setQrOpen(false)}
      />
    </div>
  );
}
