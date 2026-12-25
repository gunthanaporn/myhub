// MyHub Super-App Service Worker (PWA lifecycle + Web Push deep-linking)
// Intentionally avoids caching authenticated HTML/API responses so financial
// data and Supabase sessions are always fresh and never served stale.

self.addEventListener('install', () => {
  self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil(self.clients.claim());
});

self.addEventListener('push', (event) => {
  if (!event.data) return;

  let payload = {
    title: 'MyHub',
    body: 'คุณมีการแจ้งเตือนใหม่จาก MyHub',
    url: '/',
    icon: '/icons/icon-192.png',
    badge: '/icons/icon-192.png',
    tag: 'myhub-general',
  };

  try {
    const parsed = event.data.json();
    if (parsed && typeof parsed === 'object') {
      payload = {
        ...payload,
        ...parsed,
      };
    }
  } catch {
    const text = event.data.text();
    if (text) {
      payload.body = text;
    }
  }

  const targetUrl =
    typeof payload.url === 'string' && payload.url.startsWith('/')
      ? payload.url
      : '/';

  event.waitUntil(
    self.registration.showNotification(payload.title || 'MyHub', {
      body: payload.body || '',
      icon: payload.icon || '/icons/icon-192.png',
      badge: payload.badge || '/icons/icon-192.png',
      tag: payload.tag || 'myhub-general',
      renotify: true,
      data: {
        url: targetUrl,
      },
    })
  );
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();

  const rawUrl = event.notification?.data?.url;
  const targetPath =
    typeof rawUrl === 'string' && rawUrl.startsWith('/') ? rawUrl : '/';
  const targetUrl = new URL(targetPath, self.location.origin).href;

  event.waitUntil(
    self.clients
      .matchAll({ type: 'window', includeUncontrolled: true })
      .then((clientList) => {
        for (const client of clientList) {
          if (client.url.startsWith(self.location.origin) && 'focus' in client) {
            return client
              .navigate(targetUrl)
              .catch(() => undefined)
              .then(() => client.focus());
          }
        }
        if (self.clients.openWindow) {
          return self.clients.openWindow(targetUrl);
        }
        return undefined;
      })
  );
});
