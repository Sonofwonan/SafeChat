// Client helpers for cross-tab OS notifications, flashing tab title, and Web Push background call alerts.

let swRegistrationPromise: Promise<ServiceWorkerRegistration | null> | null = null;

export function isPushSupported(): boolean {
  return (
    typeof window !== 'undefined' &&
    'serviceWorker' in navigator &&
    'PushManager' in window &&
    'Notification' in window
  );
}

export function getNotificationPermission(): NotificationPermission | 'unsupported' {
  if (typeof window === 'undefined' || !('Notification' in window)) return 'unsupported';
  return Notification.permission;
}

export function isPageInBackground(): boolean {
  if (typeof document === 'undefined') return false;
  return document.hidden || !document.hasFocus();
}

export async function registerCallServiceWorker(): Promise<ServiceWorkerRegistration | null> {
  if (typeof window === 'undefined' || !('serviceWorker' in navigator)) return null;
  if (!swRegistrationPromise) {
    swRegistrationPromise = navigator.serviceWorker
      .register('/sw.js', { scope: '/' })
      .catch(() => null);
  }
  return swRegistrationPromise;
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

export async function syncPushSubscription(sessionToken?: string): Promise<boolean> {
  if (!isPushSupported()) return false;
  if (Notification.permission !== 'granted') return false;

  const reg = await registerCallServiceWorker();
  if (!reg) return false;

  const headers: Record<string, string> = {
    'X-Requested-With': 'SafeChat',
  };
  if (sessionToken) headers.Authorization = `Bearer ${sessionToken}`;

  const keyRes = await fetch('/api/push/public-key', {
    credentials: 'same-origin',
    headers,
  }).catch(() => null);
  if (!keyRes || !keyRes.ok) return false;
  const keyData = (await keyRes.json().catch(() => null)) as { publicKey?: string } | null;
  const publicKey = keyData?.publicKey?.trim();
  if (!publicKey) return false;

  let subscription = await reg.pushManager.getSubscription();
  if (!subscription) {
    try {
      subscription = await reg.pushManager.subscribe({
        userVisibleOnly: true,
        applicationServerKey: urlBase64ToUint8Array(publicKey) as BufferSource,
      });
    } catch {
      return false;
    }
  }

  const subJson = subscription.toJSON();
  if (!subJson.endpoint || !subJson.keys?.p256dh || !subJson.keys?.auth) return false;

  const saveRes = await fetch('/api/push/subscribe', {
    method: 'POST',
    credentials: 'same-origin',
    headers: {
      'Content-Type': 'application/json',
      ...headers,
    },
    body: JSON.stringify({
      endpoint: subJson.endpoint,
      keys: {
        p256dh: subJson.keys.p256dh,
        auth: subJson.keys.auth,
      },
    }),
  }).catch(() => null);

  return Boolean(saveRes && saveRes.ok);
}

export async function enableBackgroundCallAlerts(
  sessionToken?: string
): Promise<'granted' | 'denied' | 'default' | 'unsupported' | 'error'> {
  if (typeof window === 'undefined' || !('Notification' in window)) return 'unsupported';

  let permission: NotificationPermission = Notification.permission;
  if (permission === 'default') {
    try {
      permission = await Notification.requestPermission();
    } catch {
      return 'error';
    }
  }
  if (permission !== 'granted') return permission;

  if (isPushSupported()) {
    const ok = await syncPushSubscription(sessionToken);
    if (!ok) return 'granted'; // OS tab notifications still work even if push registration failed
  }
  return 'granted';
}

export async function disableBackgroundCallAlerts(sessionToken?: string): Promise<void> {
  if (!isPushSupported()) return;
  try {
    const reg = await registerCallServiceWorker();
    const sub = await reg?.pushManager.getSubscription();
    if (!sub) return;
    const endpoint = sub.endpoint;
    await sub.unsubscribe().catch(() => {});
    const headers: Record<string, string> = {
      'Content-Type': 'application/json',
      'X-Requested-With': 'SafeChat',
    };
    if (sessionToken) headers.Authorization = `Bearer ${sessionToken}`;
    await fetch('/api/push/unsubscribe', {
      method: 'POST',
      credentials: 'same-origin',
      headers,
      body: JSON.stringify({ endpoint }),
    }).catch(() => {});
  } catch {
    // ignore unsubscribe errors
  }
}

export async function hasActivePushSubscription(): Promise<boolean> {
  if (!isPushSupported() || Notification.permission !== 'granted') return false;
  try {
    const reg = await registerCallServiceWorker();
    const sub = await reg?.pushManager.getSubscription();
    return Boolean(sub);
  } catch {
    return false;
  }
}

/**
 * Show an OS notification immediately if a call arrives while the user is on another website tab.
 * Returns a cleanup callback that closes the notification once answered/declined/ended.
 */
export function showBackgroundCallNotification(params: {
  roomId: string;
  callKind: 'voice' | 'video';
  fromName: string;
  fromColor?: string;
  fromAvatarUrl?: string;
  onAccept?: () => void;
}): () => void {
  if (typeof window === 'undefined' || !('Notification' in window)) return () => {};
  if (Notification.permission !== 'granted') return () => {};

  const tag = `safechat-call-${params.roomId}`;
  const title = `Incoming ${params.callKind} call`;
  const body = `${params.fromName} is calling you on SafeChat`;
  const icon =
    params.fromAvatarUrl && /^https?:\/\//i.test(params.fromAvatarUrl)
      ? params.fromAvatarUrl
      : '/safechat-logo.jpg';

  let closed = false;
  let directNotif: Notification | null = null;

  // Prefer Service Worker notifications so Answer / Decline action buttons work even on another tab
  if ('serviceWorker' in navigator) {
    registerCallServiceWorker()
      .then((reg) => {
        if (closed || !reg) return;
        return reg.showNotification(title, {
          body,
          icon,
          badge: '/safechat-logo.jpg',
          tag,
          requireInteraction: true,
          actions: [
            { action: 'answer', title: 'Answer' },
            { action: 'decline', title: 'Decline' },
          ],
          data: {
            roomId: params.roomId,
            callKind: params.callKind,
            fromName: params.fromName,
            fromColor: params.fromColor || '#0084FF',
            fromAvatarUrl: params.fromAvatarUrl && /^https?:\/\//i.test(params.fromAvatarUrl) ? params.fromAvatarUrl : '',
          },
        } as NotificationOptions);
      })
      .catch(() => {
        if (closed) return;
        try {
          directNotif = new Notification(title, { body, icon, tag, requireInteraction: true });
          directNotif.onclick = () => {
            window.focus();
            params.onAccept?.();
            directNotif?.close();
          };
        } catch {
          // ignore notification error
        }
      });
  } else {
    try {
      directNotif = new Notification(title, { body, icon, tag, requireInteraction: true });
      directNotif.onclick = () => {
        window.focus();
        params.onAccept?.();
        directNotif?.close();
      };
    } catch {
      // ignore notification error
    }
  }

  return () => {
    closed = true;
    directNotif?.close();
    if ('serviceWorker' in navigator) {
      navigator.serviceWorker
        .getRegistration('/')
        .then((reg) => reg?.getNotifications({ tag }))
        .then((list) => list?.forEach((n) => n.close()))
        .catch(() => {});
    }
  };
}

/**
 * Alternates the browser tab title while a call is ringing so it stands out from other website tabs.
 */
export function startCallTitleFlash(callerName: string, callKind: 'voice' | 'video'): () => void {
  if (typeof document === 'undefined') return () => {};
  const originalTitle = document.title;
  const flashText = `📞 ${callerName} (${callKind} call)...`;
  let showFlash = true;
  document.title = flashText;
  const id = window.setInterval(() => {
    showFlash = !showFlash;
    document.title = showFlash ? flashText : originalTitle;
  }, 1000);
  return () => {
    window.clearInterval(id);
    document.title = originalTitle;
  };
}

export function showNewMessageNotification(params: {
  roomId: string;
  title: string;
  body: string;
  onOpen?: () => void;
}): void {
  if (typeof window === 'undefined' || !('Notification' in window)) return;
  if (Notification.permission !== 'granted') return;
  const tag = `safechat-msg-${params.roomId}`;
  try {
    const n = new Notification(params.title, {
      body: params.body,
      icon: '/safechat-logo.jpg',
      badge: '/safechat-logo.jpg',
      tag,
    });
    n.onclick = () => {
      window.focus();
      params.onOpen?.();
      n.close();
    };
  } catch {
    if ('serviceWorker' in navigator) {
      registerCallServiceWorker()
        .then((reg) =>
          reg?.showNotification(params.title, {
            body: params.body,
            icon: '/safechat-logo.jpg',
            badge: '/safechat-logo.jpg',
            tag,
          })
        )
        .catch(() => {});
    }
  }
}
