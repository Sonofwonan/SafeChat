import { useEffect, useState } from 'react';
import {
  AlertCircle,
  Check,
  Clock,
  Eye,
  Keyboard,
  Link2,
  Phone,
  PhoneOff,
  Search,
  Shield,
  Sparkles,
  UserCheck,
  Users,
} from 'lucide-react';
import type {
  DisappearingTimer,
  GroupInviteAudience,
  PrivacyAudience,
  UserPrivacySettings,
  UserProfile,
} from '../../shared/types';
import { DEFAULT_PRIVACY_SETTINGS, normalizePrivacySettings } from '../../shared/types';

interface PrivacySettingsTabProps {
  profile: UserProfile;
  sessionToken: string;
  onProfileUpdated: (profile: UserProfile) => void;
}

const AUDIENCE_OPTIONS: Array<{ value: PrivacyAudience; label: string }> = [
  { value: 'everyone', label: 'Everyone' },
  { value: 'contacts', label: 'Contacts' },
  { value: 'nobody', label: 'Nobody' },
];

const GROUP_OPTIONS: Array<{ value: GroupInviteAudience; label: string }> = [
  { value: 'everyone', label: 'Everyone' },
  { value: 'contacts', label: 'Contacts' },
];

const TIMER_OPTIONS: Array<{ value: DisappearingTimer; label: string }> = [
  { value: 'off', label: 'Off' },
  { value: '24h', label: '24 hours' },
  { value: '7d', label: '7 days' },
  { value: '90d', label: '90 days' },
];

function PrivacyToggleRow({
  icon: Icon,
  label,
  description,
  checked,
  disabled,
  onToggle,
}: {
  icon: typeof Eye;
  label: string;
  description: string;
  checked: boolean;
  disabled?: boolean;
  onToggle: () => void;
}) {
  return (
    <div className="flex items-start justify-between gap-3 py-2.5">
      <div className="flex min-w-0 items-start gap-2.5">
        <Icon className="mt-0.5 h-4 w-4 shrink-0 text-[var(--sc-accent)]" />
        <div className="min-w-0">
          <p className="text-xs font-semibold text-[#0F172A] dark:text-white">{label}</p>
          <p className="mt-0.5 text-[11px] leading-snug text-[#64748B] dark:text-[#94A3B8]">
            {description}
          </p>
        </div>
      </div>
      <button
        type="button"
        role="switch"
        aria-checked={checked}
        aria-label={label}
        disabled={disabled}
        onClick={onToggle}
        className={`relative mt-0.5 inline-flex h-6 w-11 shrink-0 cursor-pointer items-center rounded-full transition-colors disabled:opacity-50 ${
          checked ? 'bg-[var(--sc-accent)]' : 'bg-[#CBD5E1] dark:bg-[#2A3342]'
        }`}
      >
        <span
          className={`inline-block h-4.5 w-4.5 transform rounded-full bg-white shadow-xs transition-transform ${
            checked ? 'translate-x-5.5' : 'translate-x-0.5'
          }`}
        />
      </button>
    </div>
  );
}

function PrivacySelectRow<T extends string>({
  icon: Icon,
  label,
  description,
  value,
  options,
  disabled,
  onChange,
}: {
  icon: typeof Eye;
  label: string;
  description?: string;
  value: T;
  options: Array<{ value: T; label: string }>;
  disabled?: boolean;
  onChange: (value: T) => void;
}) {
  return (
    <div className="flex items-center justify-between gap-3 py-2.5">
      <div className="flex min-w-0 items-start gap-2.5">
        <Icon className="mt-0.5 h-4 w-4 shrink-0 text-[var(--sc-accent)]" />
        <div className="min-w-0">
          <p className="text-xs font-semibold text-[#0F172A] dark:text-white">{label}</p>
          {description && (
            <p className="mt-0.5 text-[11px] leading-snug text-[#64748B] dark:text-[#94A3B8]">
              {description}
            </p>
          )}
        </div>
      </div>
      <select
        aria-label={label}
        value={value}
        disabled={disabled}
        onChange={(e) => onChange(e.target.value as T)}
        className="min-h-[34px] shrink-0 rounded-lg border border-[#D8DEE8] bg-white px-2.5 text-xs font-medium text-[#0F172A] outline-none focus:border-[var(--sc-accent)] disabled:opacity-50 dark:border-[#242C3A] dark:bg-[#141A24] dark:text-white"
      >
        {options.map((opt) => (
          <option key={opt.value} value={opt.value}>
            {opt.label}
          </option>
        ))}
      </select>
    </div>
  );
}

export function PrivacySettingsTab({
  profile,
  sessionToken,
  onProfileUpdated,
}: PrivacySettingsTabProps) {
  const [privacy, setPrivacy] = useState<UserPrivacySettings>(() =>
    normalizePrivacySettings(profile.privacy ?? DEFAULT_PRIVACY_SETTINGS)
  );
  const [busyKey, setBusyKey] = useState<keyof UserPrivacySettings | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [savedNotice, setSavedNotice] = useState<string | null>(null);

  useEffect(() => {
    setPrivacy(normalizePrivacySettings(profile.privacy ?? DEFAULT_PRIVACY_SETTINGS));
  }, [profile.privacy]);

  async function updateField<K extends keyof UserPrivacySettings>(
    key: K,
    value: UserPrivacySettings[K]
  ) {
    const previous = privacy;
    const optimistic = { ...privacy, [key]: value };
    setPrivacy(optimistic);
    setBusyKey(key);
    setError(null);
    setSavedNotice(null);
    try {
      const res = await fetch('/api/account/privacy', {
        method: 'PATCH',
        credentials: 'same-origin',
        headers: {
          'Content-Type': 'application/json',
          'X-Requested-With': 'SafeChat',
          ...(sessionToken ? { Authorization: `Bearer ${sessionToken}` } : {}),
        },
        body: JSON.stringify({ [key]: value }),
      });
      const data = await res.json();
      if (!res.ok) {
        setPrivacy(previous);
        setError(data?.error || 'Could not save privacy setting.');
        return;
      }
      if (data?.profile) {
        onProfileUpdated(data.profile as UserProfile);
      }
      if (data?.privacy) {
        setPrivacy(normalizePrivacySettings(data.privacy));
      }
      setSavedNotice('Privacy settings saved.');
      window.setTimeout(() => {
        setSavedNotice((prev) => (prev === 'Privacy settings saved.' ? null : prev));
      }, 2000);
    } catch {
      setPrivacy(previous);
      setError('Could not connect right now. Please try again.');
    } finally {
      setBusyKey(null);
    }
  }

  return (
    <div className="space-y-4">
      {/* Personal info visibility */}
      <section className="rounded-xl border border-[#E2E6EC] bg-[#F8FAFC] px-3.5 py-2 dark:border-[#242C3A] dark:bg-[#0B0E14]">
        <p className="border-b border-[#E2E6EC] py-2 text-[10.5px] font-bold uppercase tracking-wider text-[#64748B] dark:border-[#1E2430] dark:text-[#94A3B8]">
          Who can see my personal info
        </p>
        <div className="divide-y divide-[#E2E6EC] dark:divide-[#1E2430]">
          <PrivacySelectRow
            icon={Eye}
            label="Last seen & online"
            description="When you are active"
            value={privacy.lastSeenAndOnline}
            options={AUDIENCE_OPTIONS}
            disabled={busyKey === 'lastSeenAndOnline'}
            onChange={(val) => void updateField('lastSeenAndOnline', val)}
          />
          <PrivacySelectRow
            icon={UserCheck}
            label="Profile photo"
            description="Your avatar picture"
            value={privacy.profilePhoto}
            options={AUDIENCE_OPTIONS}
            disabled={busyKey === 'profilePhoto'}
            onChange={(val) => void updateField('profilePhoto', val)}
          />
          <PrivacySelectRow
            icon={UserCheck}
            label="About"
            description="Your bio line"
            value={privacy.about}
            options={AUDIENCE_OPTIONS}
            disabled={busyKey === 'about'}
            onChange={(val) => void updateField('about', val)}
          />
          <PrivacySelectRow
            icon={Eye}
            label="Status"
            description="Status updates visibility"
            value={privacy.status}
            options={AUDIENCE_OPTIONS}
            disabled={busyKey === 'status'}
            onChange={(val) => void updateField('status', val)}
          />
          <PrivacyToggleRow
            icon={Check}
            label="Read receipts"
            description="If turned off, you won't send or receive read receipts in one on one chats. Group chats always show read receipts."
            checked={privacy.readReceipts}
            disabled={busyKey === 'readReceipts'}
            onToggle={() => void updateField('readReceipts', !privacy.readReceipts)}
          />
          <PrivacyToggleRow
            icon={Keyboard}
            label="Typing indicators"
            description="Show others when you are typing a message."
            checked={privacy.typingIndicators}
            disabled={busyKey === 'typingIndicators'}
            onToggle={() => void updateField('typingIndicators', !privacy.typingIndicators)}
          />
        </div>
      </section>

      {/* Disappearing messages */}
      <section className="rounded-xl border border-[#E2E6EC] bg-[#F8FAFC] px-3.5 py-2 dark:border-[#242C3A] dark:bg-[#0B0E14]">
        <p className="border-b border-[#E2E6EC] py-2 text-[10.5px] font-bold uppercase tracking-wider text-[#64748B] dark:border-[#1E2430] dark:text-[#94A3B8]">
          Disappearing messages
        </p>
        <PrivacySelectRow
          icon={Clock}
          label="Default message timer"
          description="New one on one messages auto-expire"
          value={privacy.defaultMessageTimer}
          options={TIMER_OPTIONS}
          disabled={busyKey === 'defaultMessageTimer'}
          onChange={(val) => void updateField('defaultMessageTimer', val)}
        />
      </section>

      {/* Groups, calls & contacts */}
      <section className="rounded-xl border border-[#E2E6EC] bg-[#F8FAFC] px-3.5 py-2 dark:border-[#242C3A] dark:bg-[#0B0E14]">
        <p className="border-b border-[#E2E6EC] py-2 text-[10.5px] font-bold uppercase tracking-wider text-[#64748B] dark:border-[#1E2430] dark:text-[#94A3B8]">
          Groups, calls &amp; contacts
        </p>
        <div className="divide-y divide-[#E2E6EC] dark:divide-[#1E2430]">
          <PrivacySelectRow
            icon={Users}
            label="Groups"
            description="Who can add me to groups"
            value={privacy.groupsAdd}
            options={GROUP_OPTIONS}
            disabled={busyKey === 'groupsAdd'}
            onChange={(val) => void updateField('groupsAdd', val)}
          />
          <PrivacySelectRow
            icon={Phone}
            label="Calls"
            description="Who can call me"
            value={privacy.callsFrom}
            options={AUDIENCE_OPTIONS}
            disabled={busyKey === 'callsFrom'}
            onChange={(val) => void updateField('callsFrom', val)}
          />
          <PrivacyToggleRow
            icon={PhoneOff}
            label="Silence unknown callers"
            description="Mute ringing and alerts for calls from non-contacts."
            checked={privacy.silenceUnknownCallers}
            disabled={busyKey === 'silenceUnknownCallers'}
            onToggle={() => void updateField('silenceUnknownCallers', !privacy.silenceUnknownCallers)}
          />
          <PrivacyToggleRow
            icon={Search}
            label="Find me by SafeChat number"
            description="Allow new people to look up your number and message you."
            checked={privacy.allowNumberDiscovery}
            disabled={busyKey === 'allowNumberDiscovery'}
            onToggle={() => void updateField('allowNumberDiscovery', !privacy.allowNumberDiscovery)}
          />
        </div>
      </section>

      {/* Camera & call privacy */}
      <section className="rounded-xl border border-[#E2E6EC] bg-[#F8FAFC] px-3.5 py-2 dark:border-[#242C3A] dark:bg-[#0B0E14]">
        <p className="border-b border-[#E2E6EC] py-2 text-[10.5px] font-bold uppercase tracking-wider text-[#64748B] dark:border-[#1E2430] dark:text-[#94A3B8]">
          Camera &amp; call privacy
        </p>
        <div className="divide-y divide-[#E2E6EC] dark:divide-[#1E2430]">
          <PrivacyToggleRow
            icon={Sparkles}
            label="Allow camera effects"
            description="Enable mirror preview and visual effects during video calls."
            checked={privacy.allowCameraEffects}
            disabled={busyKey === 'allowCameraEffects'}
            onToggle={() => void updateField('allowCameraEffects', !privacy.allowCameraEffects)}
          />
          <PrivacyToggleRow
            icon={Link2}
            label="Link previews"
            description="Display previews for web links inside conversations."
            checked={privacy.linkPreviews}
            disabled={busyKey === 'linkPreviews'}
            onToggle={() => void updateField('linkPreviews', !privacy.linkPreviews)}
          />
          <PrivacyToggleRow
            icon={Shield}
            label="Protect IP address in calls"
            description="Relay calls through SafeChat TURN servers when configured to hide your IP."
            checked={privacy.protectCallIp}
            disabled={busyKey === 'protectCallIp'}
            onToggle={() => void updateField('protectCallIp', !privacy.protectCallIp)}
          />
        </div>
      </section>

      {error && (
        <p className="flex items-start gap-1.5 text-xs font-medium text-[#DC2626]" role="alert">
          <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
          <span>{error}</span>
        </p>
      )}
      {savedNotice && (
        <p className="flex items-center gap-1.5 text-xs font-semibold text-[#16A34A]" role="status">
          <Check className="h-3.5 w-3.5" />
          <span>{savedNotice}</span>
        </p>
      )}
    </div>
  );
}
