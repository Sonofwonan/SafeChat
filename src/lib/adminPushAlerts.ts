// Client helpers for installing the SafeChat Admin Portal PWA and managing live background Web Push alerts.
import { useEffect, useState } from 'react';
import { isPushSupported, registerCallServiceWorker } from './pushAlerts';

export interface AdminAlertItem {
  id: string;
  title: string;
  body: string;
  tab: string;
  roomId?: string;
  category: string;
  urgent?: boolean;
  timestamp: number;
}

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed'; platform: string }>;
}

function urlBase64ToUint8Array(base64String: string): Uint8Array {
  const padding = '='.repeat((4 - (base64String.length % 4)) % 4);
  const base64 = (base64String + padding).replace(/-/g, '+').replace(/_/g, '/');
  const rawData = window.atob(base64);
  const outputArray = new Uint8Array(rawData.length);
  for (let i = 0; i < rawData.length; i += 1) {
    outputArray[i] = rawData.charCodeAt(i);
  }
  return outputArray;
}

export function useAdminPWAInstall() {
  const [deferredPrompt, setDeferredPrompt] = useState<BeforeInstallPromptEvent | null>(null);
  const [isInstalled, setIsInstalled] = useState(false);
  const [isIOS, setIsIOS] = useState(false);

  useEffect(() => {
    const standalone =
      window.matchMedia('(display-mode: standalone)').matches ||
      (window.navigator as unknown as { standalone?: boolean }).standalone === true;
    setIsInstalled(standalone);

    const ua = window.navigator.userAgent.toLowerCase();
    setIsIOS(/iphone|ipad|ipod/.test(ua));

    const handleBeforeInstall = (e: Event) => {
      e.preventDefault();
      setDeferredPrompt(e as BeforeInstallPromptEvent);
    };
    const handleInstalled = () => {
      setIsInstalled(true);
      setDeferredPrompt(null);
    };
    window.addEventListener('beforeinstallprompt', handleBeforeInstall);
    window.addEventListener('appinstalled', handleInstalled);
    return () => {
      window.removeEventListener('beforeinstallprompt', handleBeforeInstall);
      window.removeEventListener('appinstalled', handleInstalled);
    };
  }, []);

  const install = async (): Promise<boolean> => {
    if (!deferredPrompt) return false;
    await deferredPrompt.prompt();
    const { outcome } = await deferredPrompt.userChoice;
    if (outcome === 'accepted') {
      setIsInstalled(true);
      setDeferredPrompt(null);
      return true;
    }
    return false;
  };

  return {
    canPromptInstall: Boolean(deferredPrompt),
    isInstalled,
    isIOS,
    install,
  };
}

export async function getAdminPushStatus(
  adminFetch: (path: string, init?: RequestInit) => Promise<any>
): Promise<{
  supported: boolean;
  permission: NotificationPermission | 'unsupported';
  subscribedOnThisDevice: boolean;
  serverDeviceCount: number;
  devices: Array<{ deviceLabel: string; updatedAt: number }>;
}> {
  const permission: NotificationPermission | 'unsupported' =
    typeof window !== 'undefined' && 'Notification' in window ? Notification.permission : 'unsupported';
  const server = (await adminFetch('/api/admin/push/status').catch(() => null)) as {
    supported?: boolean;
    deviceCount?: number;
    devices?: Array<{ deviceLabel: string; updatedAt: number }>;
  } | null;

  let subscribedOnThisDevice = false;
  if (isPushSupported() && permission === 'granted') {
    const reg = await registerCallServiceWorker();
    const sub = await reg?.pushManager.getSubscription().catch(() => null);
    subscribedOnThisDevice = Boolean(sub);
  }

  return {
    supported: isPushSupported() && Boolean(server?.supported),
    permission,
    subscribedOnThisDevice,
    serverDeviceCount: server?.deviceCount ?? 0,
    devices: server?.devices ?? [],
  };
}

export async function enableAdminPushAlerts(
  adminFetch: (path: string, init?: RequestInit) => Promise<any>
): Promise<'enabled' | 'denied' | 'unsupported' | 'error'> {
  if (typeof window === 'undefined' || !('Notification' in window)) return 'unsupported';

  let permission: NotificationPermission = Notification.permission;
  if (permission === 'default') {
    try {
      permission = await Notification.requestPermission();
    } catch {
      return 'error';
    }
  }
  if (permission !== 'granted') return 'denied';

  if (!isPushSupported()) return 'enabled';

  const reg = await registerCallServiceWorker();
  if (!reg) return 'enabled';

  const status = (await adminFetch('/api/admin/push/status').catch(() => null)) as {
    publicKey?: string;
    supported?: boolean;
  } | null;
  const publicKey = status?.publicKey?.trim();
  if (!publicKey) return 'enabled';

  let sub = await reg.pushManager.getSubscription().catch(() => null);
  if (!sub) {
    try {
      sub = await reg.pushManager.subscribe({
        userVisibleOnly: true,
        applicationServerKey: urlBase64ToUint8Array(publicKey) as BufferSource,
      });
    } catch {
      return 'error';
    }
  }

  const json = sub.toJSON();
  if (!json.endpoint || !json.keys?.p256dh || !json.keys?.auth) return 'error';

  try {
    await adminFetch('/api/admin/push/subscribe', {
      method: 'POST',
      body: JSON.stringify({
        endpoint: json.endpoint,
        keys: {
          p256dh: json.keys.p256dh,
          auth: json.keys.auth,
        },
      }),
    });
    return 'enabled';
  } catch {
    return 'error';
  }
}

export async function disableAdminPushAlerts(
  adminFetch: (path: string, init?: RequestInit) => Promise<any>
): Promise<void> {
  if (!isPushSupported()) return;
  try {
    const reg = await registerCallServiceWorker();
    const sub = await reg?.pushManager.getSubscription();
    if (!sub) return;
    const endpoint = sub.endpoint;
    await adminFetch('/api/admin/push/unsubscribe', {
      method: 'POST',
      body: JSON.stringify({ endpoint }),
    }).catch(() => {});
    // Keep browser push subscription untouched only if user chat isn't relying on a separate one;
    // unsubscribing explicitly removes it from admin alerts on server.
  } catch {
    // ignore
  }
}

export function showAdminDesktopNotification(alert: AdminAlertItem, onClick?: () => void): void {
  if (typeof window === 'undefined' || !('Notification' in window)) return;
  if (Notification.permission !== 'granted') return;
  try {
    const n = new Notification(alert.title, {
      body: alert.body,
      icon: '/pwa-192x192.png',
      badge: '/pwa-192x192.png',
      tag: `safechat-admin-live-${alert.category}`,
    });
    n.onclick = () => {
      window.focus();
      onClick?.();
      n.close();
    };
  } catch {
    // ignore if browser requires SW-only notifications
  }
}
