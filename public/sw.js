/* SafeChat Service Worker: Background Web Push call & message alerts (works across tabs and when browser is closed). */

const OFFLINE_CACHE = 'safechat-shell-v1';
const META_CACHE = 'safechat-meta-v1';

async function setAuthState(role, authenticated) {
  try {
    const cache = await caches.open(META_CACHE);
    await cache.put(`/__sw_auth_${role}`, new Response(authenticated ? 'in' : 'out'));
  } catch {}
}

async function isRoleAuthenticated(role) {
  try {
    const cache = await caches.open(META_CACHE);
    const res = await cache.match(`/__sw_auth_${role}`);
    if (!res) return false; // Unknown => safer to still deliver the notification
    return (await res.text()) === 'in';
  } catch {
    return false;
  }
}

self.addEventListener('message', (event) => {
  const msg = event.data;
  if (msg && msg.type === 'AUTH_STATE' && (msg.role === 'user' || msg.role === 'admin')) {
    event.waitUntil(setAuthState(msg.role, Boolean(msg.authenticated)));
  }
});

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches
      .open(OFFLINE_CACHE)
      .then((cache) => cache.addAll(['/pwa-192x192.png', '/apple-touch-icon.png', '/manifest.json', '/admin-manifest.json']))
      .catch(() => {})
  );
  self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    (async () => {
      const keys = await caches.keys().catch(() => []);
      await Promise.all(keys.filter((k) => k !== OFFLINE_CACHE && k !== META_CACHE).map((k) => caches.delete(k)));
      await self.clients.claim();
    })()
  );
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;
  if (url.pathname.startsWith('/api/') || url.pathname.startsWith('/ws')) return;

  // Network-first for HTML navigation so auth and updates are always fresh, with cache fallback if offline
  if (req.mode === 'navigate') {
    event.respondWith(
      fetch(req).catch(async () => {
        const cached = await caches.match('/');
        if (cached) return cached;
        return new Response(
          '<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>SafeChat Offline</title><style>body{font-family:system-ui,sans-serif;display:flex;align-items:center;justify-content:center;min-height:100vh;margin:0;background:#f8fafc;color:#0f172a;text-align:center;padding:24px}h1{font-size:20px;margin:0 0 8px}p{font-size:14px;color:#64748b;margin:0}</style></head><body><div><h1>You are offline</h1><p>Reconnect to the internet to continue using SafeChat.</p></div></body></html>',
          { status: 503, headers: { 'Content-Type': 'text/html; charset=utf-8' } }
        );
      })
    );
  }
});

self.addEventListener('push', (event) => {
  let data = {};
  if (event.data) {
    try {
      data = event.data.json();
    } catch {
      try {
        data = { type: 'new_message', title: 'SafeChat', body: event.data.text() || 'New message' };
      } catch {
        data = {};
      }
    }
  }

  const roomId = typeof data.roomId === 'string' ? data.roomId : '';

  if (data.type === 'call_clear') {
    const tag = roomId ? `safechat-call-${roomId}` : 'safechat-call';
    event.waitUntil(
      self.registration.getNotifications({ tag }).then((list) => {
        list.forEach((n) => n.close());
      })
    );
    return;
  }

  if (data.type === 'admin_alert') {
    const title = typeof data.title === 'string' && data.title.trim() ? data.title.trim() : 'SafeChat Admin Update';
    const body = typeof data.body === 'string' && data.body.trim() ? data.body.trim() : 'New activity in the Admin Portal.';
    const tab = typeof data.tab === 'string' && data.tab.trim() ? data.tab.trim() : 'overview';
    const category = typeof data.category === 'string' && data.category.trim() ? data.category.trim() : 'general';
    const urgent = Boolean(data.urgent);
    const tag = `safechat-admin-${category}-${Date.now()}`;
    event.waitUntil(
      (async () => {
        const allClients = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
        for (const client of allClients) {
          client.postMessage({
            type: 'ADMIN_PUSH',
            title,
            body,
            tab,
            roomId,
            category,
            urgent,
            timestamp: Date.now(),
          });
        }
        const adminAuthed = await isRoleAuthenticated('admin');
        const hasFocusedAdmin =
          adminAuthed &&
          allClients.some(
            (c) => c.focused && c.visibilityState === 'visible' && typeof c.url === 'string' && c.url.includes('#admin')
          );
        if (hasFocusedAdmin) return;

        await self.registration.showNotification(title, {
          body,
          icon: '/pwa-192x192.png',
          badge: '/pwa-192x192.png',
          tag,
          renotify: true,
          requireInteraction: urgent,
          vibrate: urgent ? [200, 100, 200] : [120, 60, 120],
          data: {
            kind: 'admin',
            tab,
            roomId,
            category,
          },
        });
      })()
    );
    return;
  }

  if (data.type === 'new_message') {
    const title = typeof data.title === 'string' && data.title.trim() ? data.title.trim() : 'New message';
    const body = typeof data.body === 'string' && data.body.trim() ? data.body.trim() : 'You have a new message on SafeChat';
    const tag = roomId ? `safechat-msg-${roomId}` : 'safechat-msg';
    event.waitUntil(
      (async () => {
        const allClients = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
        const userAuthed = await isRoleAuthenticated('user');
        const hasFocusedClient =
          userAuthed && allClients.some((c) => c.focused && c.visibilityState === 'visible' && !String(c.url || '').includes('#admin'));
        if (hasFocusedClient) return;

        await self.registration.showNotification(title, {
          body,
          icon: '/pwa-192x192.png',
          badge: '/pwa-192x192.png',
          tag,
          renotify: true,
          vibrate: [120, 60, 120],
          data: {
            kind: 'message',
            roomId,
            title,
          },
        });
      })()
    );
    return;
  }

  if (data.type !== 'incoming_call') return;

  const tag = roomId ? `safechat-call-${roomId}` : 'safechat-call';
  const callKind = data.callKind === 'video' ? 'video' : 'voice';
  const fromName = typeof data.fromName === 'string' && data.fromName.trim() ? data.fromName.trim() : 'Contact';
  const fromColor = typeof data.fromColor === 'string' ? data.fromColor : '#0084FF';
  const fromAvatarUrl =
    typeof data.fromAvatarUrl === 'string' && /^https?:\/\//i.test(data.fromAvatarUrl)
      ? data.fromAvatarUrl
      : '/pwa-192x192.png';

  event.waitUntil(
    (async () => {
      const allClients = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
      const userAuthed = await isRoleAuthenticated('user');
      const hasFocusedClient =
        userAuthed && allClients.some((c) => c.focused && c.visibilityState === 'visible' && !String(c.url || '').includes('#admin'));
      if (hasFocusedClient) return;

      await self.registration.showNotification(`Incoming ${callKind} call`, {
        body: `${fromName} is calling you on SafeChat`,
        icon: fromAvatarUrl,
        badge: '/pwa-192x192.png',
        tag,
        renotify: true,
        requireInteraction: true,
        vibrate: [300, 150, 300, 150, 300, 150, 300],
        actions: [
          { action: 'answer', title: 'Answer' },
          { action: 'decline', title: 'Decline' },
        ],
        data: {
          kind: 'call',
          roomId,
          callKind,
          fromName,
          fromColor,
          fromAvatarUrl: /^https?:\/\//i.test(fromAvatarUrl) ? fromAvatarUrl : '',
        },
      });
    })()
  );
});

self.addEventListener('notificationclick', (event) => {
  const notif = event.notification;
  const info = notif.data || {};
  const roomId = typeof info.roomId === 'string' ? info.roomId : '';
  notif.close();

  if (info.kind === 'admin') {
    const tab = typeof info.tab === 'string' && info.tab ? info.tab : 'overview';
    const targetUrl = `/#admin`;
    event.waitUntil(
      (async () => {
        const allClients = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
        for (const client of allClients) {
          if ('focus' in client && typeof client.url === 'string' && client.url.includes('#admin')) {
            await client.focus();
            client.postMessage({ type: 'OPEN_ADMIN_TAB', tab, roomId });
            return;
          }
        }
        if (self.clients.openWindow) {
          const opened = await self.clients.openWindow(targetUrl);
          if (opened) {
            setTimeout(() => {
              opened.postMessage({ type: 'OPEN_ADMIN_TAB', tab, roomId });
            }, 800);
          }
        }
      })()
    );
    return;
  }

  if (info.kind === 'message') {
    const targetUrl = roomId ? `/?openRoom=${encodeURIComponent(roomId)}` : '/';
    event.waitUntil(
      (async () => {
        const allClients = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
        for (const client of allClients) {
          if ('focus' in client) {
            await client.focus();
            if (roomId) {
              client.postMessage({ type: 'OPEN_CHAT', roomId, title: info.title || '' });
            }
            return;
          }
        }
        if (self.clients.openWindow) {
          await self.clients.openWindow(targetUrl);
        }
      })()
    );
    return;
  }

  const callKind = info.callKind === 'video' ? 'video' : 'voice';
  const fromName = typeof info.fromName === 'string' ? info.fromName : 'Contact';
  const fromColor = typeof info.fromColor === 'string' ? info.fromColor : '#0084FF';
  const fromAvatarUrl = typeof info.fromAvatarUrl === 'string' ? info.fromAvatarUrl : '';

  if (event.action === 'decline') {
    if (!roomId) return;
    event.waitUntil(
      fetch('/api/calls/decline', {
        method: 'POST',
        credentials: 'include',
        headers: {
          'Content-Type': 'application/json',
          'X-Requested-With': 'SafeChat',
        },
        body: JSON.stringify({ roomId }),
      }).catch(() => {})
    );
    return;
  }

  const autoAccept = event.action === 'answer' || event.action === '';
  const params = new URLSearchParams();
  if (roomId) params.set('callRoom', roomId);
  if (autoAccept) params.set('autoAccept', '1');
  if (fromName) params.set('caller', fromName);
  params.set('kind', callKind);
  const targetUrl = `/?${params.toString()}`;

  event.waitUntil(
    (async () => {
      const allClients = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
      for (const client of allClients) {
        if ('focus' in client) {
          await client.focus();
          client.postMessage({
            type: 'OPEN_CALL',
            roomId,
            callKind,
            fromName,
            fromColor,
            fromAvatarUrl,
            autoAccept,
          });
          return;
        }
      }
      if (self.clients.openWindow) {
        await self.clients.openWindow(targetUrl);
      }
    })()
  );
});
