import React, { useEffect, useState } from 'react';
import {
  Bell,
  Check,
  Cookie,
  Download,
  ExternalLink,
  RefreshCw,
  Share,
  ShieldCheck,
  Smartphone,
  X,
} from 'lucide-react';
import { usePWAInstall } from '../hooks/usePWAInstall';
import {
  enableBackgroundCallAlerts,
  getNotificationPermission,
  registerCallServiceWorker,
  syncPushSubscription,
} from '../lib/pushAlerts';

const COOKIE_CONSENT_KEY = 'safechat_cookies_ok';
const COOKIE_NOTICE_DISMISSED_KEY = 'safechat_cookie_notice_dismissed';

export function hasLocalCookieConsent(): boolean {
  try {
    return localStorage.getItem(COOKIE_CONSENT_KEY) === '1';
  } catch {
    return false;
  }
}

interface AppReadinessGateProps {
  sessionToken?: string;
  isSignedIn: boolean;
  forceOpen?: boolean;
  onCloseForced?: () => void;
}

export const AppReadinessGate: React.FC<AppReadinessGateProps> = ({
  sessionToken,
  isSignedIn,
  forceOpen = false,
  onCloseForced,
}) => {
  const { isInstallable, isInstalled, isIOS, isAndroid, isInIframe, install } = usePWAInstall();

  const [cookiesAccepted, setCookiesAccepted] = useState<boolean>(() => hasLocalCookieConsent());
  const [cookieNoticeDismissed, setCookieNoticeDismissed] = useState<boolean>(() => {
    try {
      return localStorage.getItem(COOKIE_NOTICE_DISMISSED_KEY) === '1';
    } catch {
      return false;
    }
  });
  const [storageBlocked, setStorageBlocked] = useState(false);
  const [acceptingCookies, setAcceptingCookies] = useState(false);

  const [notifPerm, setNotifPerm] = useState<NotificationPermission | 'unsupported'>(() =>
    getNotificationPermission()
  );
  const [enablingNotif, setEnablingNotif] = useState(false);
  const [notifMessage, setNotifMessage] = useState<string | null>(null);
  const [installing, setInstalling] = useState(false);
  const [installMessage, setInstallMessage] = useState<string | null>(null);

  // Check server cookie consent status silently and keep SW registered
  useEffect(() => {
    void registerCallServiceWorker();
    let cancelled = false;
    fetch('/api/consent/status', { credentials: 'same-origin' })
      .then((res) => (res.ok ? res.json() : null))
      .then((data: { accepted?: boolean } | null) => {
        if (cancelled) return;
        if (data?.accepted) {
          setCookiesAccepted(true);
          try {
            localStorage.setItem(COOKIE_CONSENT_KEY, '1');
          } catch {
            // ignore storage errors
          }
        }
      })
      .catch(() => {});

    const onFocus = () => setNotifPerm(getNotificationPermission());
    window.addEventListener('focus', onFocus);
    return () => {
      cancelled = true;
      window.removeEventListener('focus', onFocus);
    };
  }, []);

  // Re-sync Web Push subscription whenever user signs in and notifications are already granted
  useEffect(() => {
    if (isSignedIn && notifPerm === 'granted') {
      void syncPushSubscription(sessionToken);
    }
  }, [isSignedIn, notifPerm, sessionToken]);

  const notificationsReady = notifPerm === 'granted';
  const allReady = cookiesAccepted && notificationsReady && isInstalled;

  async function handleAcceptCookies() {
    setAcceptingCookies(true);
    setStorageBlocked(false);
    try {
      const testKey = '__sc_test__';
      localStorage.setItem(testKey, '1');
      localStorage.removeItem(testKey);
    } catch {
      setStorageBlocked(true);
      setAcceptingCookies(false);
      return;
    }

    try {
      const res = await fetch('/api/consent/accept', {
        method: 'POST',
        credentials: 'same-origin',
        headers: {
          'Content-Type': 'application/json',
          'X-Requested-With': 'SafeChat',
        },
        body: JSON.stringify({ accepted: true }),
      });
      if (res.ok) {
        localStorage.setItem(COOKIE_CONSENT_KEY, '1');
        setCookiesAccepted(true);
      } else {
        setStorageBlocked(true);
      }
    } catch {
      localStorage.setItem(COOKIE_CONSENT_KEY, '1');
      setCookiesAccepted(true);
    } finally {
      setAcceptingCookies(false);
    }
  }

  function handleDismissCookieNotice() {
    setCookieNoticeDismissed(true);
    try {
      localStorage.setItem(COOKIE_NOTICE_DISMISSED_KEY, '1');
    } catch {
      // ignore storage errors
    }
  }

  async function handleEnableNotifications() {
    setEnablingNotif(true);
    setNotifMessage(null);
    const result = await enableBackgroundCallAlerts(sessionToken);
    setEnablingNotif(false);
    const current = getNotificationPermission();
    setNotifPerm(current);
    if (result === 'granted' || current === 'granted') {
      setNotifMessage('Background alerts are active.');
    } else if (result === 'denied' || current === 'denied') {
      setNotifMessage('Notifications are blocked in your browser settings. You can allow them anytime and tap Check.');
    } else if (result === 'unsupported') {
      setNotifMessage(
        isIOS && !isInstalled
          ? 'On iPhone/iPad, add SafeChat to your Home Screen to enable background alerts.'
          : 'This browser does not support background notifications.'
      );
    } else if (isInIframe) {
      setNotifMessage('Open SafeChat in its own tab to allow browser notifications.');
    } else {
      setNotifMessage('Tap Allow when your browser asks for notification permission.');
    }
  }

  async function handleInstallApp() {
    setInstalling(true);
    setInstallMessage(null);
    const outcome = await install();
    setInstalling(false);
    if (outcome === 'accepted') {
      setInstallMessage('SafeChat has been added to your device.');
    } else if (outcome === 'dismissed') {
      setInstallMessage('No problem. You can install anytime from the header button.');
    } else {
      setInstallMessage(
        isIOS
          ? 'Tap Share in Safari, then choose Add to Home Screen.'
          : 'Open your browser menu and choose Install app or Add to Home Screen.'
      );
    }
  }

  // Non-blocking optional cookie banner when the modal isn't open
  if (!forceOpen) {
    if (cookiesAccepted || cookieNoticeDismissed) return null;
    return (
      <div
        role="region"
        aria-label="Cookie notice"
        className="fixed bottom-3 left-3 right-3 z-[65] mx-auto flex max-w-md items-center justify-between gap-2.5 rounded-xl border border-[#E2E6EC] bg-white/95 px-3.5 py-2.5 shadow-lg backdrop-blur-xs dark:border-[#242C3A] dark:bg-[#111620]/95"
      >
        <div className="flex min-w-0 items-center gap-2 text-xs text-[#334155] dark:text-[#CBD5E1]">
          <Cookie className="h-4 w-4 shrink-0 text-[#0084FF]" />
          <span className="truncate sm:whitespace-normal">
            SafeChat uses essential cookies for sign-in, drafts, and alerts.
          </span>
        </div>
        <div className="flex shrink-0 items-center gap-1.5">
          <button
            type="button"
            disabled={acceptingCookies}
            onClick={handleAcceptCookies}
            className="rounded-lg bg-[#0084FF] px-2.5 py-1.5 text-xs font-semibold text-white transition-colors hover:bg-[#0073E0] disabled:opacity-60"
          >
            {acceptingCookies ? '...' : 'OK'}
          </button>
          <button
            type="button"
            onClick={handleDismissCookieNotice}
            aria-label="Dismiss cookie notice"
            className="flex h-7 w-7 items-center justify-center rounded-full text-[#64748B] hover:bg-[#F1F5F9] hover:text-[#0F172A] dark:text-[#94A3B8] dark:hover:bg-[#1E2430] dark:hover:text-white"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>
    );
  }

  const completedCount =
    (cookiesAccepted ? 1 : 0) + (notificationsReady ? 1 : 0) + (isInstalled ? 1 : 0);

  return (
    <div
      className="fixed inset-0 z-[80] flex items-end justify-center bg-black/55 p-3 backdrop-blur-xs sm:items-center sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="safechat-setup-title"
      onClick={() => onCloseForced?.()}
    >
      <div
        className="safechat-scroll max-h-[92vh] w-full max-w-md overflow-y-auto rounded-2xl border border-[#E2E6EC] bg-white p-5 shadow-2xl dark:border-[#242C3A] dark:bg-[#111620]"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-center gap-3">
            <img
              src="/pwa-192x192.png"
              alt="SafeChat"
              className="h-11 w-11 shrink-0 rounded-xl object-cover shadow-xs"
            />
            <div>
              <h2
                id="safechat-setup-title"
                className="font-display text-base font-bold text-[#0F172A] dark:text-white"
              >
                {allReady ? 'SafeChat is ready' : 'Install SafeChat'}
              </h2>
              <p className="text-xs text-[#64748B] dark:text-[#94A3B8]">
                {completedCount} of 3 set up. Add SafeChat to your Home Screen for quick access and alerts.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => onCloseForced?.()}
            aria-label="Close setup"
            className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-[#64748B] hover:bg-[#F1F5F9] hover:text-[#0F172A] dark:text-[#94A3B8] dark:hover:bg-[#1E2430] dark:hover:text-white"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="mt-4 h-1.5 w-full overflow-hidden rounded-full bg-[#E2E8F0] dark:bg-[#1E2430]">
          <div
            className="h-full rounded-full bg-[#0084FF] transition-all duration-300"
            style={{ width: `${Math.round((completedCount / 3) * 100)}%` }}
          />
        </div>

        <div className="mt-4 space-y-3">
          {/* Option 1: Add to Home Screen (recommended right after signup) */}
          <div
            className={`rounded-xl border p-3.5 transition-colors ${
              isInstalled
                ? 'border-emerald-200 bg-emerald-50/70 dark:border-emerald-500/30 dark:bg-emerald-500/10'
                : 'border-[#0084FF]/35 bg-[#EFF6FF]/60 dark:border-[#0084FF]/40 dark:bg-[#132033]/60'
            }`}
          >
            <div className="flex items-start gap-2.5">
              <div
                className={`mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-lg ${
                  isInstalled
                    ? 'bg-emerald-600 text-white'
                    : 'bg-[#0084FF] text-white'
                }`}
              >
                {isInstalled ? <Check className="h-4 w-4" /> : <Smartphone className="h-4 w-4" />}
              </div>
              <div className="min-w-0 flex-1">
                <p className="text-sm font-semibold text-[#0F172A] dark:text-white">
                  Add to Home Screen
                </p>
                <p className="mt-0.5 text-xs leading-relaxed text-[#64748B] dark:text-[#94A3B8]">
                  {isInstalled
                    ? 'SafeChat is installed on this device.'
                    : isIOS
                    ? 'Put SafeChat on your iPhone or iPad Home Screen for fast access and message alerts.'
                    : 'Install SafeChat on your device for one tap access and reliable message and call alerts.'}
                </p>

                {!isInstalled && isInstallable && (
                  <button
                    type="button"
                    disabled={installing}
                    onClick={handleInstallApp}
                    className="mt-3 flex min-h-[38px] w-full items-center justify-center gap-2 rounded-xl bg-[#0084FF] px-4 text-xs font-semibold text-white transition-colors hover:bg-[#0073E0] disabled:opacity-50"
                  >
                    <Download className="h-4 w-4" />
                    {installing ? 'Opening prompt...' : 'Install SafeChat'}
                  </button>
                )}

                {!isInstalled && !isInstallable && isIOS && (
                  <ol className="mt-2.5 space-y-1.5 rounded-lg border border-[#E2E8F0] bg-white p-2.5 text-xs text-[#334155] dark:border-[#242C3A] dark:bg-[#0E131B] dark:text-[#CBD5E1]">
                    <li className="flex items-center gap-2">
                      <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-[#0084FF]/15 text-[10px] font-bold text-[#0084FF]">
                        1
                      </span>
                      <span>
                        Tap the <Share className="mx-0.5 inline h-3.5 w-3.5 text-[#0084FF]" />{' '}
                        <strong>Share</strong> button in Safari
                      </span>
                    </li>
                    <li className="flex items-center gap-2">
                      <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-[#0084FF]/15 text-[10px] font-bold text-[#0084FF]">
                        2
                      </span>
                      <span>
                        Scroll down and tap <strong>Add to Home Screen</strong>
                      </span>
                    </li>
                    <li className="flex items-center gap-2">
                      <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-[#0084FF]/15 text-[10px] font-bold text-[#0084FF]">
                        3
                      </span>
                      <span>Tap <strong>Add</strong>, then open SafeChat from your Home Screen</span>
                    </li>
                  </ol>
                )}

                {!isInstalled && !isInstallable && !isIOS && (
                  <div className="mt-2.5 rounded-lg border border-[#E2E8F0] bg-white p-2.5 text-xs text-[#334155] dark:border-[#242C3A] dark:bg-[#0E131B] dark:text-[#CBD5E1]">
                    {isInIframe ? (
                      <p className="flex items-start gap-1.5">
                        <ExternalLink className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[#0084FF]" />
                        <span>Open SafeChat in its own tab, then choose <strong>Install</strong> or <strong>Add to Home Screen</strong> from the menu.</span>
                      </p>
                    ) : isAndroid ? (
                      <ol className="space-y-1.5">
                        <li className="flex items-center gap-2">
                          <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-[#0084FF]/15 text-[10px] font-bold text-[#0084FF]">
                            1
                          </span>
                          <span>Tap the menu button (<strong>⋮</strong>) at the top corner</span>
                        </li>
                        <li className="flex items-center gap-2">
                          <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-[#0084FF]/15 text-[10px] font-bold text-[#0084FF]">
                            2
                          </span>
                          <span>Choose <strong>Install SafeChat</strong> or <strong>Add to Home screen</strong></span>
                        </li>
                        <li className="flex items-center gap-2">
                          <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-[#0084FF]/15 text-[10px] font-bold text-[#0084FF]">
                            3
                          </span>
                          <span>Confirm to place the icon on your Home Screen</span>
                        </li>
                      </ol>
                    ) : (
                      <span>
                        Click the install icon in the address bar or open the menu to install SafeChat on this device.
                      </span>
                    )}
                  </div>
                )}

                {installMessage && (
                  <p className="mt-2 text-xs font-medium text-[#0084FF]">{installMessage}</p>
                )}
              </div>
            </div>
          </div>

          {/* Option 2: Background Notifications */}
          <div
            className={`rounded-xl border p-3.5 transition-colors ${
              notificationsReady
                ? 'border-emerald-200 bg-emerald-50/70 dark:border-emerald-500/30 dark:bg-emerald-500/10'
                : 'border-[#E2E8F0] bg-[#F8FAFC] dark:border-[#242C3A] dark:bg-[#141A24]'
            }`}
          >
            <div className="flex items-start gap-2.5">
              <div
                className={`mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-lg ${
                  notificationsReady
                    ? 'bg-emerald-600 text-white'
                    : 'bg-[#0084FF]/12 text-[#0084FF]'
                }`}
              >
                {notificationsReady ? <Check className="h-4 w-4" /> : <Bell className="h-4 w-4" />}
              </div>
              <div className="min-w-0 flex-1">
                <p className="text-sm font-semibold text-[#0F172A] dark:text-white">
                  Background notifications
                </p>
                <p className="mt-0.5 text-xs leading-relaxed text-[#64748B] dark:text-[#94A3B8]">
                  {notificationsReady
                    ? 'You will receive message and call alerts even when SafeChat is closed.'
                    : 'Receive incoming messages and calls even when SafeChat is closed.'}
                </p>

                {!notificationsReady && (
                  <div className="mt-3 flex items-center gap-2">
                    <button
                      type="button"
                      disabled={enablingNotif}
                      onClick={handleEnableNotifications}
                      className="flex min-h-[38px] flex-1 items-center justify-center gap-2 rounded-xl bg-[#0084FF] px-3 text-xs font-semibold text-white transition-colors hover:bg-[#0073E0] disabled:opacity-50"
                    >
                      <Bell className="h-4 w-4" />
                      {enablingNotif
                        ? 'Enabling...'
                        : notifPerm === 'denied'
                        ? 'Try again'
                        : 'Enable notifications'}
                    </button>
                    {notifPerm === 'denied' && (
                      <button
                        type="button"
                        onClick={() => {
                          const next = getNotificationPermission();
                          setNotifPerm(next);
                          if (next === 'granted') {
                            void syncPushSubscription(sessionToken);
                            setNotifMessage('Background alerts are active.');
                          }
                        }}
                        className="flex min-h-[38px] items-center justify-center gap-1 rounded-xl border border-[#CBD5E1] bg-white px-3 text-xs font-semibold text-[#334155] hover:bg-[#F1F5F9] dark:border-[#334155] dark:bg-[#0E131B] dark:text-[#E2E8F0]"
                      >
                        <RefreshCw className="h-3.5 w-3.5" />
                        Check
                      </button>
                    )}
                  </div>
                )}

                {notifMessage && (
                  <p className="mt-2 text-xs font-medium text-[#475569] dark:text-[#CBD5E1]">
                    {notifMessage}
                  </p>
                )}
              </div>
            </div>
          </div>

          {/* Option 3: Essential Cookies & Local Storage */}
          <div
            className={`rounded-xl border p-3.5 transition-colors ${
              cookiesAccepted
                ? 'border-emerald-200 bg-emerald-50/70 dark:border-emerald-500/30 dark:bg-emerald-500/10'
                : 'border-[#E2E8F0] bg-[#F8FAFC] dark:border-[#242C3A] dark:bg-[#141A24]'
            }`}
          >
            <div className="flex items-start gap-2.5">
              <div
                className={`mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-lg ${
                  cookiesAccepted
                    ? 'bg-emerald-600 text-white'
                    : 'bg-[#0084FF]/12 text-[#0084FF]'
                }`}
              >
                {cookiesAccepted ? <Check className="h-4 w-4" /> : <Cookie className="h-4 w-4" />}
              </div>
              <div className="min-w-0 flex-1">
                <p className="text-sm font-semibold text-[#0F172A] dark:text-white">
                  Essential cookies & storage
                </p>
                <p className="mt-0.5 text-xs leading-relaxed text-[#64748B] dark:text-[#94A3B8]">
                  Helps keep you signed in, save drafts and preferences, and deliver alerts reliably. No ad tracking.
                </p>
                {storageBlocked && (
                  <p className="mt-2 rounded-lg bg-[#FEE2E2] px-2.5 py-1.5 text-xs font-medium text-[#991B1B] dark:bg-[#2B171A] dark:text-[#FCA5A5]">
                    Cookies or site storage appear to be blocked for this page.
                  </p>
                )}
                {!cookiesAccepted && (
                  <button
                    type="button"
                    disabled={acceptingCookies}
                    onClick={handleAcceptCookies}
                    className="mt-3 flex min-h-[38px] w-full items-center justify-center gap-2 rounded-xl bg-[#0084FF] px-4 text-xs font-semibold text-white transition-colors hover:bg-[#0073E0] disabled:opacity-60"
                  >
                    <ShieldCheck className="h-4 w-4" />
                    {acceptingCookies ? 'Saving...' : 'Allow cookies'}
                  </button>
                )}
              </div>
            </div>
          </div>
        </div>

        <div className="mt-4">
          <button
            type="button"
            onClick={() => onCloseForced?.()}
            className="min-h-[40px] w-full rounded-xl border border-[#D8DEE8] bg-white px-4 text-xs font-semibold text-[#475569] transition-colors hover:bg-[#F1F5F9] dark:border-[#242C3A] dark:bg-[#141A24] dark:text-[#CBD5E1] dark:hover:bg-[#1E2430]"
          >
            Close
          </button>
        </div>
      </div>
    </div>
  );
};
