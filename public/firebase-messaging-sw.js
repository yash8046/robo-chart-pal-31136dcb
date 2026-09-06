// Firebase Cloud Messaging service worker — handles background web push
importScripts('https://www.gstatic.com/firebasejs/10.13.0/firebase-app-compat.js');
importScripts('https://www.gstatic.com/firebasejs/10.13.0/firebase-messaging-compat.js');

firebase.initializeApp({
  apiKey: 'AIzaSyB8kD5Ma3F3LCinei3dI6f4o1ZQig_96NY',
  authDomain: 'algo-insight-1049f.firebaseapp.com',
  projectId: 'algo-insight-1049f',
  storageBucket: 'algo-insight-1049f.firebasestorage.app',
  messagingSenderId: '824601819203',
  appId: '1:824601819203:web:74f4b854b328f2b413fcf6',
});

const messaging = firebase.messaging();

// IMPORTANT: Do NOT call showNotification() here when the FCM payload contains
// a `notification` field — the browser auto-displays it, and calling
// showNotification() again causes a DUPLICATE notification.
// Only show manually for data-only payloads (no `notification` block).
messaging.onBackgroundMessage((payload) => {
  if (payload?.notification) return; // browser already displays it

  const title = payload?.data?.title || 'Algo Insight';
  const body = payload?.data?.body || '';
  const url = payload?.data?.deep_link || payload?.data?.deepLink || payload?.data?.url || '/';
  self.registration.showNotification(title, {
    body,
    icon: '/favicon.png',
    badge: '/favicon.png',
    tag: payload?.data?.tag || 'algo-insight-push', // dedupe same-tag notifications
    data: { url },
  });
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const raw = event.notification?.data || {};
  const fcmData = raw?.FCM_MSG?.data || raw?.data || {};
  let url = raw.url || raw.deep_link || raw.deepLink || fcmData.deep_link || fcmData.deepLink || fcmData.url || '/';
  try {
    if (/^https?:\/\//i.test(url)) {
      const u = new URL(url);
      url = u.hash || `${u.pathname}${u.search}` || '/';
    }
    url = String(url).replace(/^\/?#\/?/, '/').replace(/^\/stocks\//i, '/stock/');
    if (!url.startsWith('/')) url = `/${url}`;
    url = `/#${url}`;
  } catch { url = '/'; }
  event.waitUntil(
    clients.matchAll({ type: 'window', includeUncontrolled: true }).then((wins) => {
      for (const w of wins) {
        if ('navigate' in w) w.navigate(url);
        if ('focus' in w) return w.focus();
      }
      if (clients.openWindow) return clients.openWindow(url);
    })
  );
});
