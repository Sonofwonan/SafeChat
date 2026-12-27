import { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  Camera,
  Check,
  Copy,
  Eye,
  EyeOff,
  ShieldCheck,
  Trash2,
} from 'lucide-react';
import type { ConversationItem, GeoLocationInfo, UserProfile } from '../../shared/types';
import {
  AVATAR_COLORS,
  COUNTRY_OPTIONS,
  formatSafeNumber,
  normalizeSafeNumber,
} from '../../shared/types';
import { collectClientFingerprint } from '../lib/deviceForensics';
import { compressAvatarFile } from '../lib/ws';
import { Avatar } from './Avatar';

interface RoomEntryProps {
  profile: UserProfile | null;
  sessionToken: string | null;
  initialAuthMode?: 'signup' | 'login';
  lastSafeNumber?: string;
  geo?: GeoLocationInfo;
  showReveal: boolean;
  onGoHome: () => void;
  onAuthenticated: (payload: {
    profile: UserProfile;
    token: string;
    conversations: ConversationItem[];
    isNewAccount: boolean;
  }) => void;
  onFinishReveal: () => void;
}

type SignupStep = 1 | 2 | 3 | 4;

const STEP_LABELS: Record<SignupStep, string> = {
  1: 'About you',
  2: 'Profile details',
  3: 'Profile photo',
  4: 'Set your password',
};

const STEP_SUBTITLES: Record<SignupStep, string> = {
  1: 'Start with your name to set up your profile.',
  2: 'Add your location, date of birth, and about line.',
  3: 'Upload a profile photo so people recognize you in chats.',
  4: 'Create a password to protect your account and get your SafeChat number.',
};

export function RoomEntry({
  profile,
  sessionToken,
  initialAuthMode,
  lastSafeNumber = '',
  geo,
  showReveal,
  onGoHome,
  onAuthenticated,
  onFinishReveal,
}: RoomEntryProps) {
  // Auth screen state (when signed out)
  const [authMode, setAuthMode] = useState<'signup' | 'login'>(
    initialAuthMode ?? (lastSafeNumber ? 'login' : 'signup')
  );
  const [signupStep, setSignupStep] = useState<SignupStep>(1);
  const [fullName, setFullName] = useState('');
  const [username, setUsername] = useState('');
  const [country, setCountry] = useState(() => geo?.country || 'United States');
  const [town, setTown] = useState(() => geo?.city || '');
  const [postalCode, setPostalCode] = useState(() => geo?.postal || '');
  const countryTouchedRef = useRef(false);
  const townTouchedRef = useRef(false);
  const postalTouchedRef = useRef(false);
  const [dateOfBirth, setDateOfBirth] = useState('');
  const [about, setAbout] = useState('Hey there! I am using SafeChat.');
  const [avatarUrl, setAvatarUrl] = useState('');
  const [randomAvatarColor] = useState(
    () => AVATAR_COLORS[Math.floor(Math.random() * AVATAR_COLORS.length)]
  );
  const [photoBusy, setPhotoBusy] = useState(false);
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);

  // Login fields
  const [loginNumber, setLoginNumber] = useState(formatSafeNumber(lastSafeNumber));
  const [loginPassword, setLoginPassword] = useState('');

  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [copiedNumber, setCopiedNumber] = useState(false);

  const countryOptions = useMemo(() => {
    const detected = geo?.country?.trim();
    if (detected && !COUNTRY_OPTIONS.includes(detected)) {
      return [detected, ...COUNTRY_OPTIONS];
    }
    return COUNTRY_OPTIONS;
  }, [geo?.country]);

  useEffect(() => {
    if (!geo) return;
    if (geo.detectedFromIp && !countryTouchedRef.current && geo.country) {
      setCountry(geo.country);
    }
    if (geo.detectedFromIp && !townTouchedRef.current && geo.city) {
      setTown((prev) => prev || geo.city);
    }
    if (geo.detectedFromIp && !postalTouchedRef.current && geo.postal) {
      setPostalCode((prev) => prev || geo.postal || '');
    }
  }, [geo]);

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

  function handleAdvanceStep(): boolean {
    setError(null);
    if (signupStep === 1) {
      if (fullName.trim().length < 2) {
        setError('Enter your full name (at least 2 characters).');
        return false;
      }
      setSignupStep(2);
      return true;
    }
    if (signupStep === 2) {
      if (country.trim().length < 2) {
        setError('Select your country.');
        return false;
      }
      if (town.trim().length < 2) {
        setError('Enter your town or city.');
        return false;
      }
      if (!dateOfBirth) {
        setError('Enter your date of birth.');
        return false;
      }
      setSignupStep(3);
      return true;
    }
    if (signupStep === 3) {
      setSignupStep(4);
      return true;
    }
    return false;
  }

  async function handleSignup(e: React.FormEvent) {
    e.preventDefault();
    if (signupStep < 4) {
      handleAdvanceStep();
      return;
    }
    setError(null);
    if (fullName.trim().length < 2) {
      setSignupStep(1);
      setError('Enter your full name.');
      return;
    }
    if (town.trim().length < 2) {
      setSignupStep(2);
      setError('Enter your town or city.');
      return;
    }
    if (!dateOfBirth) {
      setSignupStep(2);
      setError('Enter your date of birth.');
      return;
    }
    if (password.length < 8) {
      setError('Create a password with at least 8 characters.');
      return;
    }
    if (password !== confirmPassword) {
      setError('Passwords do not match.');
      return;
    }

    setBusy(true);
    try {
      const clientForensics = await collectClientFingerprint();
      const res = await fetch('/api/account/register', {
        method: 'POST',
        credentials: 'same-origin',
        headers: {
          'Content-Type': 'application/json',
          'X-Requested-With': 'SafeChat',
        },
        body: JSON.stringify({
          fullName: fullName.trim(),
          username: username.trim() || fullName.trim().split(/\s+/)[0],
          country,
          town: town.trim(),
          postalCode: postalCode.trim(),
          dateOfBirth,
          about: about.trim(),
          avatarColor: avatarUrl ? '' : randomAvatarColor,
          avatarUrl,
          password,
          clientForensics,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        const msg = String(data.error || 'Could not create your account right now.');
        if (/photo|image/i.test(msg)) {
          setSignupStep(3);
        } else if (/birth|age|year/i.test(msg) || /country|town|city/i.test(msg)) {
          setSignupStep(2);
        } else if (/name/i.test(msg)) {
          setSignupStep(1);
        }
        setError(msg);
        return;
      }
      setPassword('');
      setConfirmPassword('');
      onAuthenticated({
        profile: data.profile as UserProfile,
        token: String(data.token),
        conversations: [],
        isNewAccount: true,
      });
    } catch {
      setError('Could not connect right now. Please try again.');
    } finally {
      setBusy(false);
    }
  }

  async function handleLogin(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    const clean = normalizeSafeNumber(loginNumber);
    if (clean.length !== 9) {
      setError('Enter your 9 digit SafeChat number.');
      return;
    }
    if (!loginPassword) {
      setError('Enter your password.');
      return;
    }
    setBusy(true);
    try {
      const clientForensics = await collectClientFingerprint();
      const res = await fetch('/api/account/login', {
        method: 'POST',
        credentials: 'same-origin',
        headers: {
          'Content-Type': 'application/json',
          'X-Requested-With': 'SafeChat',
        },
        body: JSON.stringify({
          safeNumber: clean,
          password: loginPassword,
          clientForensics,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error || 'Invalid SafeChat number or password.');
        return;
      }
      setLoginPassword('');
      onAuthenticated({
        profile: data.profile as UserProfile,
        token: String(data.token),
        conversations: Array.isArray(data.conversations) ? (data.conversations as ConversationItem[]) : [],
        isNewAccount: false,
      });
    } catch {
      setError('Could not connect right now. Please try again.');
    } finally {
      setBusy(false);
    }
  }

  function handleCopyNumber(num: string) {
    navigator.clipboard?.writeText(formatSafeNumber(num)).catch(() => {});
    setCopiedNumber(true);
    setTimeout(() => setCopiedNumber(false), 1800);
  }

  const [showForgot, setShowForgot] = useState(false);
  const [resetNumber, setResetNumber] = useState('');
  const [resetKey, setResetKey] = useState('');
  const [resetNewPw, setResetNewPw] = useState('');
  const [resetSuccess, setResetSuccess] = useState<string | null>(null);

  async function handleResetWithKey(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setResetSuccess(null);
    const clean = normalizeSafeNumber(resetNumber);
    if (clean.length !== 9) {
      setError('Enter your 9 digit SafeChat number.');
      return;
    }
    if (resetKey.trim().length < 16) {
      setError('Enter your recovery key (SC-XXXX-XXXX-XXXX-XXXX).');
      return;
    }
    if (resetNewPw.length < 8) {
      setError('New password must be at least 8 characters.');
      return;
    }
    setBusy(true);
    try {
      const res = await fetch('/api/account/reset-password', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'SafeChat' },
        body: JSON.stringify({
          safeNumber: clean,
          recoveryKey: resetKey.trim(),
          newPassword: resetNewPw,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error || 'Could not reset password.');
        return;
      }
      setResetSuccess('Password reset! Sign in with your new password.');
      setLoginNumber(formatSafeNumber(clean));
      setResetKey('');
      setResetNewPw('');
      setShowForgot(false);
    } catch {
      setError('Could not connect right now. Please try again.');
    } finally {
      setBusy(false);
    }
  }

  // Post-signup reveal card so user copies their dedicated login number
  if (profile && sessionToken && showReveal) {
    return (
      <div className="w-full max-w-[420px] rounded-2xl border border-[#E2E6EC] bg-[#F8FAFC] p-6 text-center dark:border-[#1E2430] dark:bg-[#111620]">
        <div className="mx-auto mb-4 flex justify-center">
          <div className="relative">
            <Avatar
              name={profile.username}
              color={profile.avatarColor}
              imageUrl={profile.avatarUrl}
              size="xl"
            />
            <span className="absolute -bottom-1 -right-1 flex h-8 w-8 items-center justify-center rounded-full border-2 border-[#F8FAFC] bg-[#16A34A] text-white dark:border-[#111620]">
              <ShieldCheck className="h-4 w-4" />
            </span>
          </div>
        </div>
        <h2 className="font-display text-xl font-bold text-[#0F172A] dark:text-white">
          Save your SafeChat number
        </h2>
        <p className="mt-1.5 text-sm text-[#64748B] dark:text-[#94A3B8]">
          This is your permanent number, {profile.username}. Use it with your password to sign back in anytime.
        </p>

        <div className="my-5 flex items-center justify-between gap-2 rounded-xl border border-[#E2E6EC] bg-white px-4 py-3.5 dark:border-[#242C3A] dark:bg-[#0B0E14]">
          <span className="font-mono text-xl font-bold tracking-wider text-[#0F172A] tabular-nums dark:text-white">
            {formatSafeNumber(profile.safeNumber)}
          </span>
          <button
            type="button"
            onClick={() => handleCopyNumber(profile.safeNumber)}
            className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg bg-[#F0F2F5] px-3 text-xs font-semibold text-[#0F172A] transition-colors hover:bg-[#E4E6EB] dark:bg-[#1A202C] dark:text-white dark:hover:bg-[#252D3D]"
          >
            {copiedNumber ? (
              <Check className="h-3.5 w-3.5 text-[#16A34A]" />
            ) : (
              <Copy className="h-3.5 w-3.5" />
            )}
            <span>{copiedNumber ? 'Copied' : 'Copy'}</span>
          </button>
        </div>

        <button
          type="button"
          onClick={onFinishReveal}
          className="flex min-h-[48px] w-full items-center justify-center gap-2 rounded-xl bg-[var(--sc-accent)] px-5 text-sm font-semibold text-white transition-colors hover:bg-[var(--sc-accent-hover)]"
        >
          <span>I saved my number, open chats</span>
          <ArrowRight className="h-4 w-4" />
        </button>
      </div>
    );
  }

  const displayPreviewName = username.trim() || fullName.trim() || 'You';

  // Signed-out onboarding / sign-in view
  return (
    <div className="w-full max-w-[440px]">
      <div className="mb-4 text-center sm:mb-6">
        <div className="mx-auto mb-2.5 flex justify-center sm:mb-3.5">
          <button
            type="button"
            onClick={onGoHome}
            aria-label="Back to SafeChat home"
            title="Back to home"
            className="rounded-2xl transition-transform hover:scale-105 focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--sc-accent)] focus-visible:ring-offset-4 dark:focus-visible:ring-offset-[#0B0E14]"
          >
            <img
              src="/safechat-logo.jpg"
              alt="SafeChat logo"
              referrerPolicy="no-referrer"
              className="h-14 w-14 rounded-2xl object-cover shadow-md sm:h-16 sm:w-16"
            />
          </button>
        </div>
        <h1 className="font-display text-xl font-bold tracking-tight text-[#0F172A] sm:text-2xl dark:text-white">
          {authMode === 'signup' ? 'Create your account' : showForgot ? 'Reset password' : 'Welcome back'}
        </h1>
        <p className="mt-1 text-xs text-[#64748B] sm:text-sm dark:text-[#94A3B8]">
          {authMode === 'login'
            ? showForgot
              ? 'Use your 9 digit SafeChat number and one time recovery key.'
              : 'Sign in with your dedicated 9 digit SafeChat number and password.'
            : STEP_SUBTITLES[signupStep]}
        </p>
      </div>

      {/* Mode switch */}
      <div className="mb-4 grid grid-cols-2 gap-1 rounded-xl bg-[#F1F5F9] p-1 sm:mb-5 dark:bg-[#141A24]">
        <button
          type="button"
          onClick={() => {
            setAuthMode('signup');
            setSignupStep(1);
            setShowForgot(false);
            setResetSuccess(null);
            setError(null);
          }}
          className={`min-h-[40px] rounded-lg text-sm font-semibold transition-colors ${
            authMode === 'signup'
              ? 'bg-white text-[#0F172A] shadow-xs dark:bg-[#1E2636] dark:text-white'
              : 'text-[#64748B] hover:text-[#0F172A] dark:text-[#94A3B8] dark:hover:text-white'
          }`}
        >
          Create account
        </button>
        <button
          type="button"
          onClick={() => {
            setAuthMode('login');
            setShowForgot(false);
            setError(null);
          }}
          className={`min-h-[40px] rounded-lg text-sm font-semibold transition-colors ${
            authMode === 'login'
              ? 'bg-white text-[#0F172A] shadow-xs dark:bg-[#1E2636] dark:text-white'
              : 'text-[#64748B] hover:text-[#0F172A] dark:text-[#94A3B8] dark:hover:text-white'
          }`}
        >
          Sign in
        </button>
      </div>

      {authMode === 'signup' ? (
        <form onSubmit={handleSignup} className="space-y-4">
          {/* Step progress indicator */}
          <div className="space-y-1.5">
            <div className="flex items-center justify-between text-xs font-medium text-[#64748B] dark:text-[#94A3B8]">
              <span>{STEP_LABELS[signupStep]}</span>
              <span className="tabular-nums">Step {signupStep} of 4</span>
            </div>
            <div className="grid grid-cols-4 gap-1.5">
              {([1, 2, 3, 4] as SignupStep[]).map((step) => (
                <div
                  key={step}
                  className={`h-1.5 rounded-full transition-colors ${
                    step <= signupStep
                      ? 'bg-[var(--sc-accent)]'
                      : 'bg-[#E2E8F0] dark:bg-[#1E2636]'
                  }`}
                />
              ))}
            </div>
          </div>

          {signupStep === 1 && (
            <div className="space-y-3.5">
              <div>
                <label
                  htmlFor="signup-fullname"
                  className="mb-1 block text-xs font-medium text-[#475569] dark:text-[#CBD5E1]"
                >
                  Full name
                </label>
                <input
                  id="signup-fullname"
                  type="text"
                  required
                  maxLength={64}
                  value={fullName}
                  onChange={(e) => setFullName(e.target.value)}
                  placeholder="Alex Mensah"
                  autoComplete="name"
                  autoFocus
                  className="min-h-[46px] w-full rounded-xl border border-[#D8DEE8] bg-[#F8FAFC] px-3.5 py-2.5 text-base sm:text-sm text-[#0F172A] outline-none transition-colors focus:border-[var(--sc-accent)] focus:bg-white dark:border-[#242C3A] dark:bg-[#141A24] dark:text-white"
                />
              </div>
              <div>
                <label
                  htmlFor="signup-username"
                  className="mb-1 block text-xs font-medium text-[#475569] dark:text-[#CBD5E1]"
                >
                  Display name <span className="font-normal text-[#94A3B8]">(optional)</span>
                </label>
                <input
                  id="signup-username"
                  type="text"
                  maxLength={32}
                  value={username}
                  onChange={(e) => setUsername(e.target.value)}
                  placeholder="Shown to people you chat with"
                  autoComplete="nickname"
                  className="min-h-[46px] w-full rounded-xl border border-[#D8DEE8] bg-[#F8FAFC] px-3.5 py-2.5 text-base sm:text-sm text-[#0F172A] outline-none transition-colors focus:border-[var(--sc-accent)] focus:bg-white dark:border-[#242C3A] dark:bg-[#141A24] dark:text-white"
                />
              </div>
            </div>
          )}

          {signupStep === 2 && (
            <div className="space-y-3.5">
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div>
                  <label
                    htmlFor="signup-country"
                    className="mb-1 block text-xs font-medium text-[#475569] dark:text-[#CBD5E1]"
                  >
                    Country
                  </label>
                  <select
                    id="signup-country"
                    value={country}
                    onChange={(e) => {
                      countryTouchedRef.current = true;
                      setCountry(e.target.value);
                    }}
                    required
                    className="min-h-[46px] w-full rounded-xl border border-[#D8DEE8] bg-[#F8FAFC] px-3 py-2.5 text-base sm:text-sm text-[#0F172A] outline-none transition-colors focus:border-[var(--sc-accent)] focus:bg-white dark:border-[#242C3A] dark:bg-[#141A24] dark:text-white"
                  >
                    {countryOptions.map((c) => (
                      <option key={c} value={c}>
                        {c}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label
                    htmlFor="signup-town"
                    className="mb-1 block text-xs font-medium text-[#475569] dark:text-[#CBD5E1]"
                  >
                    Town / City
                  </label>
                  <input
                    id="signup-town"
                    type="text"
                    required
                    maxLength={64}
                    value={town}
                    onChange={(e) => {
                      townTouchedRef.current = true;
                      setTown(e.target.value);
                    }}
                    autoComplete="address-level2"
                    autoFocus
                    className="min-h-[46px] w-full rounded-xl border border-[#D8DEE8] bg-[#F8FAFC] px-3.5 py-2.5 text-base sm:text-sm text-[#0F172A] outline-none transition-colors focus:border-[var(--sc-accent)] focus:bg-white dark:border-[#242C3A] dark:bg-[#141A24] dark:text-white"
                  />
                </div>
              </div>
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div>
                  <label
                    htmlFor="signup-postal"
                    className="mb-1 block text-xs font-medium text-[#475569] dark:text-[#CBD5E1]"
                  >
                    ZIP / Postal code <span className="font-normal text-[#94A3B8]">(optional)</span>
                  </label>
                  <input
                    id="signup-postal"
                    type="text"
                    maxLength={20}
                    value={postalCode}
                    onChange={(e) => {
                      postalTouchedRef.current = true;
                      setPostalCode(e.target.value);
                    }}
                    placeholder={geo?.postal || 'e.g. 90210'}
                    autoComplete="postal-code"
                    className="min-h-[46px] w-full rounded-xl border border-[#D8DEE8] bg-[#F8FAFC] px-3.5 py-2.5 text-base sm:text-sm text-[#0F172A] outline-none transition-colors focus:border-[var(--sc-accent)] focus:bg-white dark:border-[#242C3A] dark:bg-[#141A24] dark:text-white"
                  />
                </div>
                <div className="flex items-end pb-1">
                  {geo?.detectedFromIp ? (
                    <p className="text-[11px] leading-snug text-[#64748B] dark:text-[#94A3B8]">
                      Auto-filled from your IP (
                      {[geo.city, geo.region, geo.postal].filter(Boolean).join(', ') || geo.country}
                      ). You can edit these anytime.
                    </p>
                  ) : (
                    <p className="text-[11px] leading-snug text-[#94A3B8]">
                      Helps tailor regional settings on your account.
                    </p>
                  )}
                </div>
              </div>

              <div>
                <label
                  htmlFor="signup-dob"
                  className="mb-1 block text-xs font-medium text-[#475569] dark:text-[#CBD5E1]"
                >
                  Date of birth
                </label>
                <input
                  id="signup-dob"
                  type="date"
                  required
                  value={dateOfBirth}
                  onChange={(e) => setDateOfBirth(e.target.value)}
                  autoComplete="bday"
                  className="min-h-[46px] w-full rounded-xl border border-[#D8DEE8] bg-[#F8FAFC] px-3.5 py-2.5 text-base sm:text-sm text-[#0F172A] outline-none transition-colors focus:border-[var(--sc-accent)] focus:bg-white dark:border-[#242C3A] dark:bg-[#141A24] dark:text-white"
                />
              </div>

              <div>
                <label
                  htmlFor="signup-about"
                  className="mb-1 block text-xs font-medium text-[#475569] dark:text-[#CBD5E1]"
                >
                  About
                </label>
                <input
                  id="signup-about"
                  type="text"
                  maxLength={160}
                  value={about}
                  onChange={(e) => setAbout(e.target.value)}
                  placeholder="Hey there! I am using SafeChat."
                  className="min-h-[46px] w-full rounded-xl border border-[#D8DEE8] bg-[#F8FAFC] px-3.5 py-2.5 text-base sm:text-sm text-[#0F172A] outline-none transition-colors focus:border-[var(--sc-accent)] focus:bg-white dark:border-[#242C3A] dark:bg-[#141A24] dark:text-white"
                />
              </div>
            </div>
          )}

          {signupStep === 3 && (
            <div className="flex flex-col items-center gap-4 py-3 text-center">
              <input
                ref={fileInputRef}
                type="file"
                accept="image/jpeg,image/png,image/webp,image/gif"
                className="hidden"
                onChange={handlePhotoSelected}
              />

              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                disabled={photoBusy}
                aria-label={avatarUrl ? 'Change profile photo' : 'Upload profile photo'}
                className="group relative rounded-full focus:outline-none focus:ring-2 focus:ring-[var(--sc-accent)] focus:ring-offset-4 dark:focus:ring-offset-[#0B0E14]"
              >
                <Avatar
                  name={displayPreviewName}
                  color={randomAvatarColor}
                  imageUrl={avatarUrl}
                  size="xl"
                />
                <span className="absolute bottom-0 right-0 flex h-8 w-8 items-center justify-center rounded-full border-2 border-white bg-[var(--sc-accent)] text-white shadow-sm transition-transform group-hover:scale-105 dark:border-[#0B0E14]">
                  <Camera className="h-4 w-4" />
                </span>
              </button>

              <div className="space-y-1">
                <p className="font-display text-sm font-semibold text-[#0F172A] dark:text-white">
                  {avatarUrl ? 'Looking good' : 'Add a profile photo'}
                </p>
                <p className="text-xs text-[#64748B] dark:text-[#94A3B8]">
                  Optional. Photos are cropped square and compressed automatically.
                </p>
              </div>

              <div className="flex flex-wrap items-center justify-center gap-2.5">
                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  disabled={photoBusy}
                  className="inline-flex min-h-[42px] items-center justify-center gap-2 rounded-xl border border-[#D8DEE8] bg-[#F8FAFC] px-4 text-sm font-semibold text-[#0F172A] transition-colors hover:bg-[#EEF2F6] disabled:opacity-50 dark:border-[#242C3A] dark:bg-[#141A24] dark:text-white dark:hover:bg-[#1E2636]"
                >
                  <Camera className="h-4 w-4" />
                  <span>
                    {photoBusy
                      ? 'Processing...'
                      : avatarUrl
                        ? 'Change photo'
                        : 'Upload photo'}
                  </span>
                </button>
                {avatarUrl && (
                  <button
                    type="button"
                    onClick={() => setAvatarUrl('')}
                    disabled={photoBusy}
                    className="inline-flex min-h-[42px] items-center justify-center gap-1.5 rounded-xl border border-[#DC2626]/30 px-3.5 text-sm font-semibold text-[#DC2626] transition-colors hover:bg-[#DC2626]/5 disabled:opacity-50"
                  >
                    <Trash2 className="h-4 w-4" />
                    <span>Remove</span>
                  </button>
                )}
              </div>
            </div>
          )}

          {signupStep === 4 && (
            <div className="space-y-3.5">
              <div>
                <label
                  htmlFor="signup-password"
                  className="mb-1 block text-xs font-medium text-[#475569] dark:text-[#CBD5E1]"
                >
                  Create password
                </label>
                <div className="relative">
                  <input
                    id="signup-password"
                    type={showPassword ? 'text' : 'password'}
                    required
                    minLength={8}
                    maxLength={128}
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="At least 8 characters"
                    autoComplete="new-password"
                    autoFocus
                    className="min-h-[46px] w-full rounded-xl border border-[#D8DEE8] bg-[#F8FAFC] px-3.5 pr-11 py-2.5 text-base sm:text-sm text-[#0F172A] outline-none transition-colors focus:border-[var(--sc-accent)] focus:bg-white dark:border-[#242C3A] dark:bg-[#141A24] dark:text-white"
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword((v) => !v)}
                    className="absolute right-2 top-1/2 flex h-9 w-9 -translate-y-1/2 items-center justify-center rounded-lg text-[#64748B] hover:text-[#0F172A] dark:text-[#94A3B8]"
                    aria-label={showPassword ? 'Hide password' : 'Show password'}
                  >
                    {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                  </button>
                </div>
              </div>
              <div>
                <label
                  htmlFor="signup-confirm"
                  className="mb-1 block text-xs font-medium text-[#475569] dark:text-[#CBD5E1]"
                >
                  Confirm password
                </label>
                <input
                  id="signup-confirm"
                  type={showPassword ? 'text' : 'password'}
                  required
                  minLength={8}
                  maxLength={128}
                  value={confirmPassword}
                  onChange={(e) => setConfirmPassword(e.target.value)}
                  placeholder="Repeat password"
                  autoComplete="new-password"
                  className="min-h-[46px] w-full rounded-xl border border-[#D8DEE8] bg-[#F8FAFC] px-3.5 py-2.5 text-base sm:text-sm text-[#0F172A] outline-none transition-colors focus:border-[var(--sc-accent)] focus:bg-white dark:border-[#242C3A] dark:bg-[#141A24] dark:text-white"
                />
              </div>
              <p className="text-xs text-[#64748B] dark:text-[#94A3B8]">
                Your date of birth, country, and town stay private on your account. You’ll get your dedicated SafeChat number right after this step.
              </p>
            </div>
          )}

          {error && (
            <p className="text-sm font-medium text-[#DC2626]" role="alert">
              {error}
            </p>
          )}

          <div className={signupStep === 1 ? 'block' : 'flex items-center gap-2.5'}>
            {signupStep > 1 && (
              <button
                type="button"
                onClick={() => {
                  setError(null);
                  setSignupStep((s) => (s > 1 ? ((s - 1) as SignupStep) : 1));
                }}
                disabled={busy || photoBusy}
                className="inline-flex min-h-[48px] shrink-0 items-center justify-center gap-1.5 rounded-xl border border-[#D8DEE8] bg-white px-4 text-sm font-semibold text-[#0F172A] transition-colors hover:bg-[#F8FAFC] disabled:opacity-50 dark:border-[#242C3A] dark:bg-[#141A24] dark:text-white dark:hover:bg-[#1B2230]"
              >
                <ArrowLeft className="h-4 w-4" />
                <span>Back</span>
              </button>
            )}
            <button
              type="submit"
              disabled={busy || photoBusy}
              className="flex min-h-[48px] w-full flex-1 items-center justify-center gap-2 rounded-xl bg-[var(--sc-accent)] px-5 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-[var(--sc-accent-hover)] disabled:opacity-50"
            >
              <span>
                {signupStep === 3
                  ? avatarUrl
                    ? 'Next'
                    : 'Skip for now'
                  : signupStep < 4
                    ? 'Next'
                    : busy
                      ? 'Creating account...'
                      : 'Create account & get number'}
              </span>
              <ArrowRight className="h-4 w-4" />
            </button>
          </div>
        </form>
      ) : showForgot ? (
        <form onSubmit={handleResetWithKey} className="space-y-3.5">
          <div>
            <label
              htmlFor="reset-number"
              className="mb-1 block text-xs font-medium text-[#475569] dark:text-[#CBD5E1]"
            >
              SafeChat number
            </label>
            <input
              id="reset-number"
              type="tel"
              inputMode="numeric"
              required
              maxLength={12}
              value={resetNumber}
              onChange={(e) => setResetNumber(formatSafeNumber(e.target.value))}
              placeholder="742 819 304"
              className="min-h-[44px] w-full rounded-xl border border-[#D8DEE8] bg-[#F8FAFC] px-3.5 py-2 font-mono text-base tracking-wider text-[#0F172A] outline-none transition-colors focus:border-[var(--sc-accent)] focus:bg-white dark:border-[#242C3A] dark:bg-[#141A24] dark:text-white"
            />
          </div>
          <div>
            <label
              htmlFor="reset-key"
              className="mb-1 block text-xs font-medium text-[#475569] dark:text-[#CBD5E1]"
            >
              One time recovery key
            </label>
            <input
              id="reset-key"
              type="text"
              required
              value={resetKey}
              onChange={(e) => setResetKey(e.target.value.toUpperCase())}
              placeholder="SC-XXXX-XXXX-XXXX-XXXX"
              className="min-h-[44px] w-full rounded-xl border border-[#D8DEE8] bg-[#F8FAFC] px-3.5 py-2 font-mono text-base sm:text-sm tracking-wider text-[#0F172A] outline-none transition-colors focus:border-[var(--sc-accent)] focus:bg-white dark:border-[#242C3A] dark:bg-[#141A24] dark:text-white"
            />
          </div>
          <div>
            <label
              htmlFor="reset-password"
              className="mb-1 block text-xs font-medium text-[#475569] dark:text-[#CBD5E1]"
            >
              New password
            </label>
            <input
              id="reset-password"
              type={showPassword ? 'text' : 'password'}
              required
              minLength={8}
              maxLength={128}
              value={resetNewPw}
              onChange={(e) => setResetNewPw(e.target.value)}
              placeholder="At least 8 characters"
              autoComplete="new-password"
              className="min-h-[44px] w-full rounded-xl border border-[#D8DEE8] bg-[#F8FAFC] px-3.5 py-2 text-base sm:text-sm text-[#0F172A] outline-none transition-colors focus:border-[var(--sc-accent)] focus:bg-white dark:border-[#242C3A] dark:bg-[#141A24] dark:text-white"
            />
          </div>
          {error && (
            <p className="text-sm font-medium text-[#DC2626]" role="alert">
              {error}
            </p>
          )}
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => {
                setShowForgot(false);
                setError(null);
              }}
              className="inline-flex min-h-[44px] shrink-0 items-center justify-center rounded-xl border border-[#D8DEE8] bg-white px-4 text-sm font-semibold text-[#0F172A] hover:bg-[#F8FAFC] dark:border-[#242C3A] dark:bg-[#141A24] dark:text-white"
            >
              Back
            </button>
            <button
              type="submit"
              disabled={busy}
              className="flex min-h-[44px] flex-1 items-center justify-center gap-2 rounded-xl bg-[var(--sc-accent)] px-4 text-sm font-semibold text-white hover:bg-[var(--sc-accent-hover)] disabled:opacity-50"
            >
              <span>{busy ? 'Resetting...' : 'Reset password'}</span>
            </button>
          </div>
        </form>
      ) : (
        <form onSubmit={handleLogin} className="space-y-3.5">
          <div>
            <label
              htmlFor="login-number"
              className="mb-1 block text-xs font-medium text-[#475569] dark:text-[#CBD5E1]"
            >
              SafeChat number
            </label>
            <input
              id="login-number"
              type="tel"
              inputMode="numeric"
              required
              maxLength={12}
              value={loginNumber}
              onChange={(e) => setLoginNumber(formatSafeNumber(e.target.value))}
              placeholder="742 819 304"
              autoComplete="username"
              className="min-h-[46px] w-full rounded-xl border border-[#D8DEE8] bg-[#F8FAFC] px-3.5 py-2 font-mono text-base tracking-wider text-[#0F172A] outline-none transition-colors focus:border-[var(--sc-accent)] focus:bg-white dark:border-[#242C3A] dark:bg-[#141A24] dark:text-white"
            />
          </div>

          <div>
            <div className="mb-1 flex items-center justify-between">
              <label
                htmlFor="login-password"
                className="text-xs font-medium text-[#475569] dark:text-[#CBD5E1]"
              >
                Password
              </label>
              <button
                type="button"
                onClick={() => {
                  setResetNumber(loginNumber);
                  setResetSuccess(null);
                  setError(null);
                  setShowForgot(true);
                }}
                className="text-xs font-semibold text-[var(--sc-accent)] hover:underline"
              >
                Forgot password?
              </button>
            </div>
            <div className="relative">
              <input
                id="login-password"
                type={showPassword ? 'text' : 'password'}
                required
                value={loginPassword}
                onChange={(e) => setLoginPassword(e.target.value)}
                placeholder="Enter your password"
                autoComplete="current-password"
                className="min-h-[46px] w-full rounded-xl border border-[#D8DEE8] bg-[#F8FAFC] px-3.5 pr-11 py-2 text-base sm:text-sm text-[#0F172A] outline-none transition-colors focus:border-[var(--sc-accent)] focus:bg-white dark:border-[#242C3A] dark:bg-[#141A24] dark:text-white"
              />
              <button
                type="button"
                onClick={() => setShowPassword((v) => !v)}
                className="absolute right-2 top-1/2 flex h-9 w-9 -translate-y-1/2 items-center justify-center rounded-lg text-[#64748B] hover:text-[#0F172A] dark:text-[#94A3B8]"
                aria-label={showPassword ? 'Hide password' : 'Show password'}
              >
                {showPassword ? <EyeOff className="h-4.5 w-4.5" /> : <Eye className="h-4.5 w-4.5" />}
              </button>
            </div>
          </div>

          {resetSuccess && (
            <p className="text-sm font-medium text-[#16A34A]" role="status">
              {resetSuccess}
            </p>
          )}
          {error && (
            <p className="text-sm font-medium text-[#DC2626]" role="alert">
              {error}
            </p>
          )}

          <button
            type="submit"
            disabled={busy}
            className="flex min-h-[46px] w-full items-center justify-center gap-2 rounded-xl bg-[var(--sc-accent)] px-5 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-[var(--sc-accent-hover)] disabled:opacity-50"
          >
            <span>{busy ? 'Signing in...' : 'Sign in'}</span>
            <ArrowRight className="h-4 w-4" />
          </button>
        </form>
      )}
    </div>
  );
}
