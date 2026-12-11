/* DreamTX v91 stop-loop Service Worker
 * Purpose: stop the old cache-first SW / skipWaiting / clients.claim /
 * controllerchange reload chain that could cause a home-screen PWA reload loop.
 *
 * This file intentionally contains ASCII-only comments so editors/hosts
 * cannot mojibake it.
 *
 * It does NOT intercept fetch, does NOT cache index.html, and does NOT touch
 * IndexedDB or localStorage. On activate it removes old dreamtx-* caches
 * and unregisters itself. After that, all requests go through the normal
 * browser network path.
 */
const VERSION = 'dreamtx-stop-v91';

self.addEventListener('install', function () {
  try { self.skipWaiting(); } catch (e) {}
});

self.addEventListener('activate', function (event) {
  event.waitUntil((async function () {
    try {
      const keys = await caches.keys();
      await Promise.all((keys || []).filter(function (key) {
        return /^dreamtx/i.test(String(key || ''));
      }).map(function (key) {
        return caches.delete(key).catch(function () {});
      }));
    } catch (e) {}

    try {
      await self.registration.unregister();
    } catch (e) {}
  })());
});

/* Intentionally no fetch event listener. */
