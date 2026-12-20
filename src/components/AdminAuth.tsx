import { useEffect, useState } from 'react';
import { Lock, ShieldCheck, ArrowLeft } from 'lucide-react';

interface AdminAuthProps {
  notice?: string | null;
  onAuthenticated: () => void;
  onBack: () => void;
}

export function AdminAuth({ notice, onAuthenticated, onBack }: AdminAuthProps) {
  const [mode, setMode] = useState<'loading' | 'unclaimed' | 'claimed' | 'env'>('loading');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    fetch('/api/admin/auth/status', { credentials: 'same-origin' })
      .then((r) => r.json())
      .then((data) => {
        if (!active) return;
        setMode(data.mode === 'unclaimed' || data.mode === 'claimed' || data.mode === 'env' ? data.mode : 'claimed');
      })
      .catch(() => {
        if (active) setError('Could not check admin status.');
      });
    return () => {
      active = false;
    };
  }, []);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);

    if (mode === 'unclaimed') {
      if (password.length < 8) {
        setError('Please choose a password with at least 8 characters.');
        return;
      }
      if (password !== confirmPassword) {
        setError('Passwords do not match.');
        return;
      }
    }

    setSubmitting(true);
    try {
      const endpoint = mode === 'unclaimed' ? '/api/admin/auth/claim' : '/api/admin/auth/login';
      const res = await fetch(endpoint, {
        method: 'POST',
        credentials: 'same-origin',
        headers: {
          'Content-Type': 'application/json',
          'X-Requested-With': 'SafeChat',
        },
        body: JSON.stringify({ password }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error || 'Authentication failed.');
        return;
      }
      onAuthenticated();
    } catch {
      setError('Unable to reach server.');
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="mx-auto flex min-h-[calc(100vh-4rem)] w-full max-w-md flex-col justify-center px-4 py-12">
      <button
        type="button"
        onClick={onBack}
        className="mb-6 inline-flex w-fit items-center gap-1.5 text-sm font-medium text-[#65676B] transition-colors hover:text-[#1C1E21] dark:text-[#A0A6AE] dark:hover:text-white"
      >
        <ArrowLeft className="h-4 w-4" />
        <span>Back to SafeChat</span>
      </button>

      <div className="rounded-3xl border border-[#E4E6EB] bg-white p-7 shadow-sm dark:border-[#2A2E35] dark:bg-[#14171D]">
        <div className="flex items-center gap-3">
          <div className="flex h-11 w-11 items-center justify-center rounded-2xl bg-[#0084FF]/10 text-[#0084FF]">
            {mode === 'unclaimed' ? <ShieldCheck className="h-5 w-5" /> : <Lock className="h-5 w-5" />}
          </div>
          <div>
            <h1 className="font-display text-xl font-bold text-[#1C1E21] dark:text-white">
              {mode === 'unclaimed' ? 'Set Up Admin Password' : 'Admin Sign In'}
            </h1>
            <p className="text-xs text-[#65676B] dark:text-[#A0A6AE]">
              {mode === 'unclaimed'
                ? 'Initial setup: set your SafeChat admin password.'
                : mode === 'env'
                ? 'Protected by ADMIN_PASSCODE environment secret.'
                : 'Enter your administrator password to continue.'}
            </p>
          </div>
        </div>

        {notice && (
          <p
            className="mt-4 rounded-xl border border-[#D97706]/30 bg-[#D97706]/10 px-3.5 py-2.5 text-xs font-medium text-[#92400E] dark:text-[#FBBF24]"
            role="status"
          >
            {notice}
          </p>
        )}

        {mode === 'loading' ? (
          <div className="mt-6 h-28 animate-pulse rounded-xl bg-[#F0F2F5] dark:bg-[#1C1F26]" />
        ) : (
          <form onSubmit={handleSubmit} className="mt-6 space-y-4">
            <div>
              <label htmlFor="admin-password" className="mb-1.5 block text-xs font-medium text-[#65676B] dark:text-[#A0A6AE]">
                {mode === 'unclaimed' ? 'Create admin password (min. 8 characters)' : 'Admin password'}
              </label>
              <input
                id="admin-password"
                type="password"
                autoComplete={mode === 'unclaimed' ? 'new-password' : 'current-password'}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="••••••••"
                className="min-h-[44px] w-full rounded-xl border border-[#E4E6EB] bg-[#F0F2F5] px-4 py-2.5 text-sm text-[#1C1E21] outline-none transition-colors focus:border-[#0084FF] focus:bg-white dark:border-[#2A2E35] dark:bg-[#1C1F26] dark:text-white dark:focus:bg-[#14171D]"
              />
            </div>

            {mode === 'unclaimed' && (
              <div>
                <label htmlFor="admin-password-confirm" className="mb-1.5 block text-xs font-medium text-[#65676B] dark:text-[#A0A6AE]">
                  Confirm admin password
                </label>
                <input
                  id="admin-password-confirm"
                  type="password"
                  autoComplete="new-password"
                  value={confirmPassword}
                  onChange={(e) => setConfirmPassword(e.target.value)}
                  placeholder="••••••••"
                  className="min-h-[44px] w-full rounded-xl border border-[#E4E6EB] bg-[#F0F2F5] px-4 py-2.5 text-sm text-[#1C1E21] outline-none transition-colors focus:border-[#0084FF] focus:bg-white dark:border-[#2A2E35] dark:bg-[#1C1F26] dark:text-white dark:focus:bg-[#14171D]"
                />
              </div>
            )}

            {error && (
              <p className="text-sm text-[#DC2626]" role="alert">
                {error}
              </p>
            )}

            <button
              type="submit"
              disabled={submitting}
              className="min-h-[44px] w-full rounded-xl bg-[#0084FF] px-5 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-[#0073E0] disabled:opacity-50"
            >
              {submitting
                ? 'Verifying...'
                : mode === 'unclaimed'
                ? 'Create Admin Password & Enter'
                : 'Sign In to Admin Console'}
            </button>

            <p className="text-xs leading-relaxed text-[#65676B] dark:text-[#8E95A0]">
              {mode === 'unclaimed'
                ? 'For production or Render deployments, you can also set the ADMIN_PASSCODE environment variable, which always overrides this password.'
                : 'Your session stays signed in across refreshes using a secure HttpOnly cookie (12-hour sliding timeout).'}
            </p>
          </form>
        )}
      </div>
    </div>
  );
}
