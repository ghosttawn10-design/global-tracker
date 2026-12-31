// GlobalTrack Logistique Service Worker
// Focused on PWA installability and Web Push notifications without stale asset caching.

self.addEventListener("install", () => {
  self.skipWaiting();
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(keys.map((key) => caches.delete(key)))
    ).then(() => self.clients.claim())
  );
});

self.addEventListener("push", (event) => {
  let payload = {
    title: "GlobalTrack Notification",
    body: "You have a new message.",
    url: "/admin/chat",
    tag: "globaltrack-chat",
    icon: "/pwa-192.png",
    badge: "/pwa-192.png",
  };

  if (event.data) {
    try {
      const parsed = event.data.json();
      payload = { ...payload, ...parsed };
    } catch {
      payload.body = event.data.text() || payload.body;
    }
  }

  event.waitUntil(
    self.registration.showNotification(payload.title, {
      body: payload.body,
      icon: payload.icon || "/pwa-192.png",
      badge: payload.badge || "/pwa-192.png",
      tag: payload.tag || "globaltrack-chat",
      renotify: true,
      vibrate: [150, 80, 150],
      data: { url: payload.url || "/admin/chat" },
    })
  );
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const targetUrl = (event.notification.data && event.notification.data.url) || "/admin/chat";

  event.waitUntil(
    self.clients.matchAll({ type: "window", includeUncontrolled: true }).then((windowClients) => {
      for (const client of windowClients) {
        if ("focus" in client) {
          try {
            const target = new URL(targetUrl, self.location.origin);
            client.navigate(target.href);
          } catch {
            // ignore navigate errors
          }
          return client.focus();
        }
      }
      if (self.clients.openWindow) {
        return self.clients.openWindow(targetUrl);
      }
    })
  );
});
