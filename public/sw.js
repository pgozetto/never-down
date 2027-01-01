// Shows alerts and opens the right post when one is tapped. It stores nothing for offline use.
self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", (e) => e.waitUntil(self.clients.claim()));

self.addEventListener("push", (e) => {
  let d = {};
  try { d = e.data.json(); } catch { /* show the general alert below */ }
  e.waitUntil(self.registration.showNotification(d.title || "Never Down", {
    body: d.body || "Open the app to see what is due.", tag: d.tag, icon: "/icon-192.png", data: { path: d.path || "/" } }));
});

self.addEventListener("notificationclick", (e) => {
  e.notification.close();
  const url = new URL(e.notification.data.path, self.location.origin);
  if (url.origin !== self.location.origin) return;
  e.waitUntil(self.clients.openWindow(url.href));
});
