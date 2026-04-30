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
  const url = payload?.data?.url || '/';
  self.registration.showNotification(title, {
    body,
    icon: '/favicon.ico',
    badge: '/favicon.ico',
    tag: payload?.data?.tag || 'algo-insight-push', // dedupe same-tag notifications
    data: { url },
  });
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const url = event.notification?.data?.url || '/';
  event.waitUntil(
    clients.matchAll({ type: 'window', includeUncontrolled: true }).then((wins) => {
      for (const w of wins) {
        if ('focus' in w) return w.focus();
      }
      if (clients.openWindow) return clients.openWindow(url);
    })
  );
});
