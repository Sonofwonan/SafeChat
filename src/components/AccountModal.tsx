import { useEffect, useRef, useState } from 'react';
import { Bell, Camera, Check, Copy, Eye, EyeOff, KeyRound, LogOut, Save, Trash2, X } from 'lucide-react';
import type { GlobalSettings, UserProfile } from '../../shared/types';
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

interface AccountModalProps {
  open: boolean;
  profile: UserProfile;
  settings?: GlobalSettings;
  sessionToken: string;
  onClose: () => void;
  onProfileUpdated: (profile: UserProfile) => void;
  onSignOut: () => void;
}

export function AccountModal({
  open,
  profile,
  settings,
  sessionToken,
  onClose,
  onProfileUpdated,
  onSignOut,
}: AccountModalProps) {
  const mediaPerms = getEffectiveMediaPermissions(profile, settings);
  const [tab, setTab] = useState<'profile' | 'privacy' | 'camera' | 'security'>('profile');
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

  useEffect(() => {
    if (open) {
      setTab('profile');
      setCurrentPassword('');
      setNewPassword('');
      setConfirmPassword('');
      setError(null);
      setSuccess(null);
      headerClickTimesRef.current = [];
      setAlertPerm(getNotificationPermission());
      void hasActivePushSubscription().then(setPushSubscribed);
    }
  }, [open]);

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
        setTab('profile');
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
        const next = prev === 'camera' ? 'profile' : 'camera';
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
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/55 p-4 backdrop-blur-xs"
      role="dialog"
      aria-modal="true"
      aria-labelledby="account-modal-title"
    >
      <div className="safechat-scroll max-h-[92vh] w-full max-w-md overflow-y-auto rounded-2xl border border-[#E2E6EC] bg-white shadow-xl dark:border-[#242C3A] dark:bg-[#111620]">
        <div className="sticky top-0 z-10 flex items-center border-b border-[#E2E6EC] bg-white px-5 py-4 dark:border-[#242C3A] dark:bg-[#111620]">
          <h2
            id="account-modal-title"
            className="shrink-0 font-display text-lg font-bold tracking-tight text-[#0F172A] dark:text-white"
          >
            Account settings
          </h2>
          <div
            onClick={handleSecretHeaderClick}
            className="mx-2 h-9 flex-1 select-none"
            aria-hidden="true"
          />
          <button
            type="button"
            onClick={onClose}
            className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-[#64748B] transition-colors hover:bg-[#F1F5F9] hover:text-[#0F172A] dark:text-[#94A3B8] dark:hover:bg-[#1E2430] dark:hover:text-white"
            aria-label="Close account settings"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="p-5">
          {/* Header summary with dedicated number */}
          <div className="mb-4 flex items-center justify-between gap-3 rounded-xl border border-[#E2E6EC] bg-[#F8FAFC] p-3.5 dark:border-[#242C3A] dark:bg-[#0B0E14]">
            <div className="flex min-w-0 items-center gap-3">
              <Avatar
                name={username || profile.username}
                color={profile.avatarColor}
                imageUrl={avatarUrl}
                size="md"
              />
              <div className="min-w-0">
                <p className="truncate font-display text-sm font-bold text-[#0F172A] dark:text-white">
                  {profile.fullName}
                </p>
                <p className="font-mono text-xs font-semibold tabular-nums text-[#0084FF]">
                  {formatSafeNumber(profile.safeNumber)}
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={handleCopyNumber}
              className="inline-flex min-h-[34px] shrink-0 items-center gap-1.5 rounded-lg bg-white px-2.5 text-xs font-semibold text-[#0F172A] ring-1 ring-[#E2E6EC] transition-colors hover:bg-[#F1F5F9] dark:bg-[#161C28] dark:text-white dark:ring-[#242C3A] dark:hover:bg-[#1E2636]"
            >
              {copied ? <Check className="h-3.5 w-3.5 text-[#16A34A]" /> : <Copy className="h-3.5 w-3.5" />}
              <span>{copied ? 'Copied' : 'Copy'}</span>
            </button>
          </div>

          {/* Tabs (Camera & OBS stays hidden until 5 rapid clicks in header space, and disabled if turned off by admin) */}
          {tab === 'camera' && mediaPerms.cameraObs ? (
            <div className="space-y-4">
              <div className="flex items-center justify-between border-b border-[#E2E6EC] pb-2.5 dark:border-[#242C3A]">
                <span className="font-display text-sm font-bold text-[#0F172A] dark:text-white">
                  Camera &amp; OBS
                </span>
                <button
                  type="button"
                  onClick={() => setTab('profile')}
                  className="rounded-lg px-2.5 py-1 text-xs font-semibold text-[#0084FF] transition-colors hover:bg-[#0084FF]/10"
                >
                  Back
                </button>
              </div>
              <CameraConnectorPanel
                active={open && tab === 'camera' && mediaPerms.cameraObs}
                allowUploadedVideo={mediaPerms.uploadedVideo}
                allowResolutionToggle={mediaPerms.resolutionToggle}
                allowCameraEffects={profile.privacy?.allowCameraEffects !== false}
              />
            </div>
          ) : (
            <>
              <div className="mb-4 grid grid-cols-3 gap-1 rounded-xl bg-[#F1F5F9] p-1 dark:bg-[#0B0E14]">
                <button
                  type="button"
                  onClick={() => {
                    setTab('profile');
                    setError(null);
                    setSuccess(null);
                  }}
                  className={`min-h-[38px] rounded-lg text-xs font-semibold transition-colors ${
                    tab === 'profile'
                      ? 'bg-white text-[#0F172A] shadow-xs dark:bg-[#1B2230] dark:text-white'
                      : 'text-[#64748B] hover:text-[#0F172A] dark:text-[#94A3B8] dark:hover:text-white'
                  }`}
                >
                  Profile
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setTab('privacy');
                    setError(null);
                    setSuccess(null);
                  }}
                  className={`min-h-[38px] rounded-lg text-xs font-semibold transition-colors ${
                    tab === 'privacy'
                      ? 'bg-white text-[#0F172A] shadow-xs dark:bg-[#1B2230] dark:text-white'
                      : 'text-[#64748B] hover:text-[#0F172A] dark:text-[#94A3B8] dark:hover:text-white'
                  }`}
                >
                  Privacy
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setTab('security');
                    setError(null);
                    setSuccess(null);
                  }}
                  className={`min-h-[38px] rounded-lg text-xs font-semibold transition-colors ${
                    tab === 'security'
                      ? 'bg-white text-[#0F172A] shadow-xs dark:bg-[#1B2230] dark:text-white'
                      : 'text-[#64748B] hover:text-[#0F172A] dark:text-[#94A3B8] dark:hover:text-white'
                  }`}
                >
                  Password
                </button>
              </div>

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
                    className="min-h-[42px] w-full rounded-xl border border-[#D8DEE8] bg-[#F8FAFC] px-3 py-2 text-sm text-[#0F172A] outline-none focus:border-[#0084FF] focus:bg-white dark:border-[#242C3A] dark:bg-[#141A24] dark:text-white"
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
                    className="min-h-[42px] w-full rounded-xl border border-[#D8DEE8] bg-[#F8FAFC] px-3 py-2 text-sm text-[#0F172A] outline-none focus:border-[#0084FF] focus:bg-white dark:border-[#242C3A] dark:bg-[#141A24] dark:text-white"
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
                    className="min-h-[42px] w-full rounded-xl border border-[#D8DEE8] bg-[#F8FAFC] px-3 py-2 text-sm text-[#0F172A] outline-none focus:border-[#0084FF] focus:bg-white dark:border-[#242C3A] dark:bg-[#141A24] dark:text-white"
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
                    className="min-h-[42px] w-full rounded-xl border border-[#D8DEE8] bg-[#F8FAFC] px-3 py-2 text-sm text-[#0F172A] outline-none focus:border-[#0084FF] focus:bg-white dark:border-[#242C3A] dark:bg-[#141A24] dark:text-white"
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
                  className="min-h-[42px] w-full rounded-xl border border-[#D8DEE8] bg-[#F8FAFC] px-3 py-2 text-sm text-[#0F172A] outline-none focus:border-[#0084FF] focus:bg-white dark:border-[#242C3A] dark:bg-[#141A24] dark:text-white"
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
                  className="min-h-[42px] w-full rounded-xl border border-[#D8DEE8] bg-[#F8FAFC] px-3 py-2 text-sm text-[#0F172A] outline-none focus:border-[#0084FF] focus:bg-white dark:border-[#242C3A] dark:bg-[#141A24] dark:text-white"
                />
              </div>

              <div className="flex items-center justify-between gap-3 rounded-xl border border-[#E2E6EC] bg-[#F8FAFC] p-3 dark:border-[#242C3A] dark:bg-[#0B0E14]">
                <div className="flex min-w-0 items-center gap-2.5">
                  <Bell className="h-4 w-4 shrink-0 text-[#0084FF]" />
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
                        ? 'On — calls reach you on other tabs or when closed.'
                        : alertPerm === 'granted'
                        ? 'Browser alerts on — tap to sync background push.'
                        : 'Off — turn on to get calls from other tabs.'}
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
                        : 'bg-[#0084FF] text-white hover:bg-[#0073E0]'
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
                className="flex min-h-[44px] w-full items-center justify-center gap-2 rounded-xl bg-[#0084FF] px-4 text-sm font-semibold text-white transition-colors hover:bg-[#0073E0] disabled:opacity-50"
              >
                <Save className="h-4 w-4" />
                <span>{busy ? 'Saving...' : 'Save changes'}</span>
              </button>
            </form>
          ) : (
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
                    className="min-h-[42px] w-full rounded-xl border border-[#D8DEE8] bg-[#F8FAFC] px-3 pr-10 py-2 text-sm text-[#0F172A] outline-none focus:border-[#0084FF] focus:bg-white dark:border-[#242C3A] dark:bg-[#141A24] dark:text-white"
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
                  className="min-h-[42px] w-full rounded-xl border border-[#D8DEE8] bg-[#F8FAFC] px-3 py-2 text-sm text-[#0F172A] outline-none focus:border-[#0084FF] focus:bg-white dark:border-[#242C3A] dark:bg-[#141A24] dark:text-white"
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
                  className="min-h-[42px] w-full rounded-xl border border-[#D8DEE8] bg-[#F8FAFC] px-3 py-2 text-sm text-[#0F172A] outline-none focus:border-[#0084FF] focus:bg-white dark:border-[#242C3A] dark:bg-[#141A24] dark:text-white"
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
                className="flex min-h-[44px] w-full items-center justify-center gap-2 rounded-xl bg-[#0084FF] px-4 text-sm font-semibold text-white transition-colors hover:bg-[#0073E0] disabled:opacity-50"
              >
                <KeyRound className="h-4 w-4" />
                <span>{busy ? 'Updating...' : 'Update password'}</span>
              </button>
              </form>
              )}
            </>
          )}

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
        </div>
      </div>
    </div>
  );
}
