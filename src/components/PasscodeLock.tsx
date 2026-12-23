import React, { useState } from 'react';
import { Delete, Lock, ShieldCheck } from 'lucide-react';

const PASSCODE_STORAGE_KEY = 'safechat_passcode_hash_v1';
const PASSCODE_LAST_HIDDEN_KEY = 'safechat_last_hidden_at_v1';
const PASSCODE_TIMEOUT_KEY = 'safechat_passcode_timeout_ms_v1';

export const PASSCODE_TIMEOUT_OPTIONS: Array<{ value: number; label: string }> = [
  { value: 0, label: 'Immediately' },
  { value: 60_000, label: 'After 1 minute' },
  { value: 300_000, label: 'After 5 minutes' },
  { value: 900_000, label: 'After 15 minutes' },
  { value: 1_800_000, label: 'After 30 minutes' },
  { value: -1, label: 'On reload only' },
];

export function getAppPasscodeTimeoutMs(): number {
  try {
    const raw = localStorage.getItem(PASSCODE_TIMEOUT_KEY);
    if (raw === null) return 60_000;
    const n = Number(raw);
    if (PASSCODE_TIMEOUT_OPTIONS.some((o) => o.value === n)) return n;
    return 60_000;
  } catch {
    return 60_000;
  }
}

export function setAppPasscodeTimeoutMs(ms: number): void {
  try {
    localStorage.setItem(PASSCODE_TIMEOUT_KEY, String(ms));
  } catch {
    // ignore
  }
}

async function sha256Hex(input: string): Promise<string> {
  const bytes = new TextEncoder().encode(`safechat-pin-v1:${input}`);
  const digest = await crypto.subtle.digest('SHA-256', bytes);
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

export function hasAppPasscode(): boolean {
  try {
    return Boolean(localStorage.getItem(PASSCODE_STORAGE_KEY));
  } catch {
    return false;
  }
}

export async function setAppPasscode(pin: string): Promise<void> {
  const clean = pin.replace(/\D/g, '');
  if (clean.length < 4 || clean.length > 6) {
    throw new Error('Passcode must be 4 to 6 digits.');
  }
  const hash = await sha256Hex(clean);
  localStorage.setItem(PASSCODE_STORAGE_KEY, hash);
}

export function clearAppPasscode(): void {
  try {
    localStorage.removeItem(PASSCODE_STORAGE_KEY);
    localStorage.removeItem(PASSCODE_LAST_HIDDEN_KEY);
  } catch {
    // ignore
  }
}

export async function verifyAppPasscode(pin: string): Promise<boolean> {
  try {
    const stored = localStorage.getItem(PASSCODE_STORAGE_KEY);
    if (!stored) return true;
    const clean = pin.replace(/\D/g, '');
    const hash = await sha256Hex(clean);
    return hash === stored;
  } catch {
    return false;
  }
}

export function recordAppHidden(): void {
  try {
    localStorage.setItem(PASSCODE_LAST_HIDDEN_KEY, String(Date.now()));
  } catch {
    // ignore
  }
}

export function shouldAutoLockAfterBackground(thresholdMs?: number): boolean {
  if (!hasAppPasscode()) return false;
  const effective = thresholdMs ?? getAppPasscodeTimeoutMs();
  if (effective < 0) return false;
  try {
    const raw = localStorage.getItem(PASSCODE_LAST_HIDDEN_KEY);
    if (!raw) return false;
    const ts = Number(raw);
    if (!Number.isFinite(ts)) return false;
    return Date.now() - ts >= effective;
  } catch {
    return false;
  }
}

export function clearLastHiddenAt(): void {
  try {
    localStorage.removeItem(PASSCODE_LAST_HIDDEN_KEY);
  } catch {
    // ignore
  }
}

interface PasscodeLockProps {
  onUnlock: () => void;
  onSignOutFallback?: () => void;
}

export default function PasscodeLock({ onUnlock, onSignOutFallback }: PasscodeLockProps) {
  const [pin, setPin] = useState('');
  const [error, setError] = useState('');
  const [checking, setChecking] = useState(false);

  const tryVerify = async (value: string) => {
    if (value.length < 4 || checking) return;
    setChecking(true);
    setError('');
    const ok = await verifyAppPasscode(value);
    setChecking(false);
    if (ok) {
      clearLastHiddenAt();
      onUnlock();
    } else {
      setError('Incorrect passcode. Try again.');
      setPin('');
    }
  };

  const handleDigit = (digit: string) => {
    if (pin.length >= 6 || checking) return;
    setError('');
    const next = pin + digit;
    setPin(next);
    if (next.length === 6) {
      void tryVerify(next);
    }
  };

  const handleBackspace = () => {
    if (checking) return;
    setError('');
    setPin((prev) => prev.slice(0, -1));
  };

  const digits = ['1', '2', '3', '4', '5', '6', '7', '8', '9'];

  return (
    <div className="fixed inset-0 z-[120] flex flex-col items-center justify-center bg-[#0F172A] px-4 py-6 text-white">
      <div className="flex w-full max-w-[300px] flex-col items-center">
        <div className="mb-3 flex h-12 w-12 items-center justify-center rounded-full bg-white/10 text-emerald-400">
          <Lock className="h-6 w-6" />
        </div>
        <h1 className="text-lg font-bold tracking-tight">SafeChat Locked</h1>
        <p className="mt-1 text-center text-xs text-slate-300">
          Enter your passcode to continue.
        </p>

        <div className="mt-5 flex items-center justify-center gap-2.5" aria-label="Entered passcode digits">
          {[0, 1, 2, 3, 4, 5].map((idx) => (
            <span
              key={idx}
              className={`h-3 w-3 rounded-full border transition-all ${
                idx < pin.length
                  ? 'border-emerald-400 bg-emerald-400 scale-110'
                  : 'border-slate-500 bg-transparent'
              }`}
            />
          ))}
        </div>

        <div className="mt-3 min-h-[20px] text-center text-xs font-medium text-rose-400">
          {error}
        </div>

        <div className="mt-3 grid w-full grid-cols-3 gap-2.5">
          {digits.map((d) => (
            <button
              key={d}
              type="button"
              onClick={() => handleDigit(d)}
              className="flex h-12 items-center justify-center rounded-xl bg-white/10 text-lg font-semibold text-white transition hover:bg-white/20 active:scale-95"
            >
              {d}
            </button>
          ))}
          <button
            type="button"
            onClick={() => void tryVerify(pin)}
            disabled={pin.length < 4 || checking}
            className="flex h-12 items-center justify-center rounded-xl bg-emerald-600/90 text-xs font-semibold text-white transition hover:bg-emerald-500 disabled:opacity-40"
            aria-label="Unlock"
          >
            <ShieldCheck className="h-5 w-5" />
          </button>
          <button
            type="button"
            onClick={() => handleDigit('0')}
            className="flex h-12 items-center justify-center rounded-xl bg-white/10 text-lg font-semibold text-white transition hover:bg-white/20 active:scale-95"
          >
            0
          </button>
          <button
            type="button"
            onClick={handleBackspace}
            className="flex h-12 items-center justify-center rounded-xl bg-white/10 text-white transition hover:bg-white/20 active:scale-95"
            aria-label="Delete digit"
          >
            <Delete className="h-5 w-5" />
          </button>
        </div>

        {onSignOutFallback && (
          <button
            type="button"
            onClick={() => {
              clearAppPasscode();
              onSignOutFallback();
            }}
            className="mt-5 text-[11px] font-medium text-slate-400 underline-offset-2 hover:text-white hover:underline"
          >
            Forgot passcode? Sign out
          </button>
        )}
      </div>
    </div>
  );
}
