/* SafeChat Service Worker: Background Web Push call alerts (works across other website tabs and when closed). */

self.addEventListener('install', () => {
  self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil(self.clients.claim());
});

self.addEventListener('push', (event) => {
  let data = {};
  if (event.data) {
    try {
      data = event.data.json();
    } catch {
      try {
        data = { type: 'incoming_call', fromName: event.data.text() || 'Contact' };
      } catch {
        data = {};
      }
    }
  }

  const roomId = typeof data.roomId === 'string' ? data.roomId : '';
  const tag = roomId ? `safechat-call-${roomId}` : 'safechat-call';

  if (data.type === 'call_clear') {
    event.waitUntil(
      self.registration.getNotifications({ tag }).then((list) => {
        list.forEach((n) => n.close());
      })
    );
    return;
  }

  if (data.type !== 'incoming_call') return;

  const callKind = data.callKind === 'video' ? 'video' : 'voice';
  const fromName = typeof data.fromName === 'string' && data.fromName.trim() ? data.fromName.trim() : 'Contact';
  const fromColor = typeof data.fromColor === 'string' ? data.fromColor : '#0084FF';
  const fromAvatarUrl =
    typeof data.fromAvatarUrl === 'string' && /^https?:\/\//i.test(data.fromAvatarUrl)
      ? data.fromAvatarUrl
      : '/safechat-logo.jpg';

  event.waitUntil(
    (async () => {
      // If a SafeChat window is already focused and visible, let the in-page popup/ring handle it silently
      const allClients = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
      const hasFocusedClient = allClients.some(
        (c) => c.focused && c.visibilityState === 'visible'
      );
      if (hasFocusedClient) return;

      await self.registration.showNotification(`Incoming ${callKind} call`, {
        body: `${fromName} is calling you on SafeChat`,
        icon: fromAvatarUrl,
        badge: '/safechat-logo.jpg',
        tag,
        renotify: true,
        requireInteraction: true,
        vibrate: [300, 150, 300, 150, 300, 150, 300],
        actions: [
          { action: 'answer', title: 'Answer' },
          { action: 'decline', title: 'Decline' },
        ],
        data: {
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
  const callKind = info.callKind === 'video' ? 'video' : 'voice';
  const fromName = typeof info.fromName === 'string' ? info.fromName : 'Contact';
  const fromColor = typeof info.fromColor === 'string' ? info.fromColor : '#0084FF';
  const fromAvatarUrl = typeof info.fromAvatarUrl === 'string' ? info.fromAvatarUrl : '';

  notif.close();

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
