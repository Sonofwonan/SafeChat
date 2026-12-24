import { useEffect, useState } from 'react';
import { Bell, BellOff, Download, Send, Share, Smartphone, X } from 'lucide-react';
import {
  type AdminAlertItem,
  disableAdminPushAlerts,
  enableAdminPushAlerts,
  getAdminPushStatus,
  useAdminPWAInstall,
} from '../lib/adminPushAlerts';

interface AdminAlertsAndInstallControlsProps {
  adminFetch: (path: string, init?: RequestInit) => Promise<any>;
  showToast: (text: string, tone?: 'success' | 'error') => void;
  alerts: AdminAlertItem[];
  unreadCount: number;
  onClearUnread: () => void;
  onNavigateAlert: (tab: string, roomId?: string) => void;
}

function formatAgo(ts: number): string {
  const diff = Date.now() - ts;
  if (diff < 60_000) return 'just now';
  if (diff < 3_600_000) return `${Math.floor(diff / 60_000)}m ago`;
  if (diff < 86_400_000) return `${Math.floor(diff / 3_600_000)}h ago`;
  return `${Math.floor(diff / 86_400_000)}d ago`;
}

export function AdminAlertsAndInstallControls({
  adminFetch,
  showToast,
  alerts,
  unreadCount,
  onClearUnread,
  onNavigateAlert,
}: AdminAlertsAndInstallControlsProps) {
  const { canPromptInstall, isInstalled, isIOS, install } = useAdminPWAInstall();
  const [panelOpen, setPanelOpen] = useState(false);
  const [showIOSModal, setShowIOSModal] = useState(false);
  const [busy, setBusy] = useState(false);
  const [pushState, setPushState] = useState<{
    supported: boolean;
    permission: NotificationPermission | 'unsupported';
    subscribedOnThisDevice: boolean;
    serverDeviceCount: number;
  }>({
    supported: true,
    permission: 'default',
    subscribedOnThisDevice: false,
    serverDeviceCount: 0,
  });

  const refreshPushState = async () => {
    const next = await getAdminPushStatus(adminFetch);
    setPushState({
      supported: next.supported,
      permission: next.permission,
      subscribedOnThisDevice: next.subscribedOnThisDevice,
      serverDeviceCount: next.serverDeviceCount,
    });
  };

  useEffect(() => {
    void (async () => {
      const next = await getAdminPushStatus(adminFetch);
      let explicitlyOff = false;
      try {
        explicitlyOff = localStorage.getItem('safechat_admin_push_off') === '1';
      } catch {
        explicitlyOff = false;
      }
      if (!explicitlyOff && next.permission === 'granted' && next.supported && (!next.subscribedOnThisDevice || next.serverDeviceCount === 0)) {
        await enableAdminPushAlerts(adminFetch);
        await refreshPushState();
        return;
      }
      setPushState({
        supported: next.supported,
        permission: next.permission,
        subscribedOnThisDevice: next.subscribedOnThisDevice,
        serverDeviceCount: next.serverDeviceCount,
      });
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  async function handleEnableAlerts() {
    setBusy(true);
    try {
      const result = await enableAdminPushAlerts(adminFetch);
      if (result === 'enabled') {
        try {
          localStorage.removeItem('safechat_admin_push_off');
        } catch {}
        showToast('Live Admin notifications enabled on this device.');
      } else if (result === 'denied') {
        showToast('Notifications are blocked in your browser settings.', 'error');
      } else if (result === 'unsupported') {
        showToast('This browser does not support push notifications.', 'error');
      } else {
        showToast('Could not enable push notifications.', 'error');
      }
      await refreshPushState();
    } finally {
      setBusy(false);
    }
  }

  async function handleDisableAlerts() {
    setBusy(true);
    try {
      try {
        localStorage.setItem('safechat_admin_push_off', '1');
      } catch {}
      await disableAdminPushAlerts(adminFetch);
      showToast('Admin alerts turned off for this device.');
      await refreshPushState();
    } finally {
      setBusy(false);
    }
  }

  async function handleTestAlert() {
    setBusy(true);
    try {
      await adminFetch('/api/admin/push/test', { method: 'POST' });
      showToast('Test notification sent to subscribed admin devices.');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Test alert failed.', 'error');
    } finally {
      setBusy(false);
    }
  }

  const alertsActive = pushState.permission === 'granted' && pushState.subscribedOnThisDevice;

  return (
    <>
      <div className="flex items-center gap-1.5">
        {/* Install Admin Portal Home-Screen App Button */}
        {!isInstalled && (canPromptInstall || isIOS) && (
          <button
            type="button"
            onClick={async () => {
              if (canPromptInstall) {
                const ok = await install();
                if (ok) showToast('SafeChat Admin added to home screen!');
              } else {
                setShowIOSModal(true);
              }
            }}
            className="inline-flex min-h-[34px] items-center gap-1.5 rounded-lg border border-[#0084FF]/40 bg-[#0084FF]/10 px-2.5 text-xs font-semibold text-[#0084FF] transition-colors hover:bg-[#0084FF] hover:text-white"
            title="Install SafeChat Admin Portal on your home screen"
          >
            <Download className="h-3.5 w-3.5" />
            <span className="hidden sm:inline">Add Admin App</span>
          </button>
        )}

        {/* Live Admin Alerts Bell */}
        <button
          type="button"
          onClick={() => {
            const next = !panelOpen;
            setPanelOpen(next);
            if (next) {
              onClearUnread();
              void refreshPushState();
            }
          }}
          className={`relative inline-flex min-h-[34px] items-center gap-1.5 rounded-lg border px-2.5 text-xs font-semibold transition-colors ${
            alertsActive
              ? 'border-[#16A34A]/35 bg-[#16A34A]/10 text-[#15803D] dark:text-[#4ADE80]'
              : 'border-[#E4E6EB] bg-white text-[#1C1E21] hover:bg-[#F5F6F8] dark:border-[#2A2E35] dark:bg-[#1C1F26] dark:text-white'
          }`}
          title="Live Admin notifications & device push settings"
          aria-label="Admin notifications"
        >
          {alertsActive ? <Bell className="h-3.5 w-3.5" /> : <BellOff className="h-3.5 w-3.5" />}
          <span className="hidden sm:inline">Alerts</span>
          {unreadCount > 0 && (
            <span className="absolute -right-1 -top-1 flex h-4 min-w-[16px] items-center justify-center rounded-full bg-[#DC2626] px-1 text-[10px] font-bold leading-none text-white">
              {unreadCount > 9 ? '9+' : unreadCount}
            </span>
          )}
        </button>
      </div>

      {/* Notifications Drawer / Modal */}
      {panelOpen && (
        <div
          className="fixed inset-0 z-50 flex items-start justify-end bg-black/45 p-3 pt-16 sm:p-5 sm:pt-16"
          onClick={() => setPanelOpen(false)}
          role="dialog"
          aria-modal="true"
          aria-label="Admin live notifications"
        >
          <div
            className="w-full max-w-sm overflow-hidden rounded-2xl border border-[#E4E6EB] bg-white shadow-2xl dark:border-[#2A2E35] dark:bg-[#14171D]"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between border-b border-[#E4E6EB] px-4 py-3 dark:border-[#2A2E35]">
              <div>
                <h3 className="font-display text-sm font-bold text-[#1C1E21] dark:text-white">
                  Admin Live Alerts
                </h3>
                <p className="text-[11px] text-[#65676B] dark:text-[#8E95A0]">
                  {alertsActive
                    ? `Active · ${pushState.serverDeviceCount} device${pushState.serverDeviceCount === 1 ? '' : 's'} connected`
                    : pushState.permission === 'denied'
                    ? 'Blocked in browser settings'
                    : 'Get alerts even when browser is closed'}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setPanelOpen(false)}
                className="rounded-lg p-1 text-[#65676B] hover:bg-[#F0F2F5] dark:hover:bg-[#1C1F26]"
                aria-label="Close notifications"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="space-y-2 border-b border-[#E4E6EB] bg-[#F8F9FB] px-4 py-3 dark:border-[#2A2E35] dark:bg-[#111318]">
              <div className="flex items-center gap-2">
                {alertsActive ? (
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => void handleDisableAlerts()}
                    className="flex-1 min-h-[34px] rounded-lg border border-[#E4E6EB] bg-white px-3 text-xs font-semibold text-[#DC2626] hover:bg-[#DC2626]/10 disabled:opacity-50 dark:border-[#2A2E35] dark:bg-[#1C1F26]"
                  >
                    Turn Off Alerts
                  </button>
                ) : (
                  <button
                    type="button"
                    disabled={busy || pushState.permission === 'denied'}
                    onClick={() => void handleEnableAlerts()}
                    className="flex-1 min-h-[34px] rounded-lg bg-[#0084FF] px-3 text-xs font-semibold text-white hover:bg-[#0073E0] disabled:opacity-50"
                  >
                    Enable Push Alerts
                  </button>
                )}
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void handleTestAlert()}
                  className="inline-flex min-h-[34px] items-center gap-1 rounded-lg border border-[#E4E6EB] bg-white px-3 text-xs font-semibold text-[#1C1E21] hover:bg-[#F0F2F5] disabled:opacity-50 dark:border-[#2A2E35] dark:bg-[#1C1F26] dark:text-white"
                  title="Send test notification"
                >
                  <Send className="h-3.5 w-3.5" />
                  Test
                </button>
              </div>
              {!isInstalled && (
                <button
                  type="button"
                  onClick={async () => {
                    if (canPromptInstall) {
                      await install();
                    } else {
                      setShowIOSModal(true);
                    }
                  }}
                  className="flex w-full items-center justify-center gap-1.5 rounded-lg border border-dashed border-[#0084FF]/40 py-2 text-[11px] font-semibold text-[#0084FF] hover:bg-[#0084FF]/10"
                >
                  <Smartphone className="h-3.5 w-3.5" />
                  {canPromptInstall ? 'Add Admin Portal to Home Screen' : 'How to add Admin Portal to Home Screen'}
                </button>
              )}
            </div>

            <div className="safechat-scroll max-h-80 overflow-y-auto">
              {alerts.length === 0 ? (
                <p className="px-4 py-8 text-center text-xs text-[#65676B] dark:text-[#8E95A0]">
                  New client signups, payments, support messages, safety reports, and group events appear here live.
                </p>
              ) : (
                <div className="divide-y divide-[#E4E6EB] dark:divide-[#2A2E35]">
                  {alerts.map((a) => (
                    <button
                      key={a.id}
                      type="button"
                      onClick={() => {
                        onNavigateAlert(a.tab, a.roomId);
                        setPanelOpen(false);
                      }}
                      className="flex w-full flex-col gap-0.5 px-4 py-3 text-left transition-colors hover:bg-[#F5F6F8] dark:hover:bg-[#1C1F26]"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-xs font-semibold text-[#1C1E21] dark:text-white">
                          {a.urgent && (
                            <span className="mr-1.5 inline-block h-1.5 w-1.5 rounded-full bg-[#DC2626] align-middle" />
                          )}
                          {a.title}
                        </span>
                        <span className="shrink-0 font-mono text-[10px] text-[#65676B] dark:text-[#8E95A0]">
                          {formatAgo(a.timestamp)}
                        </span>
                      </div>
                      <p className="line-clamp-2 text-[11px] text-[#65676B] dark:text-[#A0A6AE]">{a.body}</p>
                    </button>
                  ))}
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* iOS / Browser Install Guide Modal */}
      {showIOSModal && (
        <div
          className="fixed inset-0 z-[60] flex items-center justify-center bg-black/55 p-4"
          onClick={() => setShowIOSModal(false)}
          role="dialog"
          aria-modal="true"
        >
          <div
            className="w-full max-w-sm space-y-4 rounded-2xl border border-[#E4E6EB] bg-white p-5 shadow-2xl dark:border-[#2A2E35] dark:bg-[#14171D]"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between">
              <h3 className="font-display text-base font-bold text-[#1C1E21] dark:text-white">
                Add Admin Portal to Home Screen
              </h3>
              <button
                type="button"
                onClick={() => setShowIOSModal(false)}
                className="rounded-lg p-1 text-[#65676B] hover:bg-[#F0F2F5] dark:hover:bg-[#1C1F26]"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="space-y-2.5 text-xs leading-relaxed text-[#475569] dark:text-[#CBD5E1]">
              <p>
                Install <strong>SafeChat Admin</strong> as its own app icon so you receive instant push alerts for
                signups, payments, support chats, and reports even when the browser is closed.
              </p>
              {isIOS ? (
                <ol className="list-decimal space-y-1.5 pl-4">
                  <li>
                    Tap the <strong>Share</strong> <Share className="inline h-3.5 w-3.5" /> button in Safari&apos;s toolbar.
                  </li>
                  <li>
                    Scroll down and tap <strong>Add to Home Screen</strong>.
                  </li>
                  <li>
                    Open <strong>SC Admin</strong> from your home screen, then tap <strong>Alerts → Enable Push Alerts</strong>.
                  </li>
                </ol>
              ) : (
                <ol className="list-decimal space-y-1.5 pl-4">
                  <li>Open your browser&apos;s menu (⋮ or address bar install icon).</li>
                  <li>
                    Choose <strong>Install SafeChat Admin Portal</strong> or <strong>Add to Home Screen</strong>.
                  </li>
                  <li>
                    Then tap <strong>Alerts → Enable Push Alerts</strong> to turn on background notifications.
                  </li>
                </ol>
              )}
            </div>
            <button
              type="button"
              onClick={() => setShowIOSModal(false)}
              className="w-full min-h-[38px] rounded-xl bg-[#0084FF] text-xs font-semibold text-white hover:bg-[#0073E0]"
            >
              Got it
            </button>
          </div>
        </div>
      )}
    </>
  );
}
