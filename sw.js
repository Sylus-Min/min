// 梦境传讯 Service Worker v78（网络优先 · 立即生效 · 离线兜底）
// 导航请求网络优先：联网永远拿最新页面，断网才回退缓存；install 立即激活并接管。
const CACHE = 'dreamtx-offline-v78';
const CORE = ['./', './index.html'];

self.addEventListener('install', e => {
  e.waitUntil((async () => {
    const cache = await caches.open(CACHE);
    for (const u of CORE) {
      try { await cache.add(new Request(u, { cache: 'reload' })); } catch (err) {}
    }
  })());
  self.skipWaiting();
});

self.addEventListener('activate', e => {
  e.waitUntil((async () => {
    try {
      const keys = await caches.keys();
      await Promise.all(keys.filter(k => /^dreamtx-offline-/.test(k) && k !== CACHE).map(k => caches.delete(k)));
    } catch (err) {}
    await self.clients.claim();
  })());
});

async function offlineHTML() {
  const cache = await caches.open(CACHE);
  const hit = (await cache.match('./index.html')) || (await cache.match('./')) || (await cache.match('index.html'));
  if (hit) return hit;
  try {
    const keys = await caches.keys();
    for (const k of keys) {
      if (!/^dreamtx-offline-/.test(k) || k === CACHE) continue;
      const old = await caches.open(k);
      const h = (await old.match('./index.html')) || (await old.match('./'));
      if (h) return h;
    }
  } catch (err) {}
  return new Response('<!doctype html><meta charset="utf-8"><title>梦境传讯</title><body style="font-family:-apple-system,sans-serif;text-align:center;padding:48px;color:#6a5a7a">🌙 当前离线，联网后打开一次即可离线使用。</body>', { headers: { 'Content-Type': 'text/html; charset=utf-8' } });
}

self.addEventListener('fetch', e => {
  const req = e.request;
  if (req.method !== 'GET') return;
  let url;
  try { url = new URL(req.url); } catch { return; }
  if (url.origin !== self.location.origin) return;
  const isIndex = /\/index\.html$/.test(url.pathname) || url.pathname === '/' || /\/$/.test(url.pathname);
  if (req.mode === 'navigate' || isIndex) {
    e.respondWith((async () => {
      try {
        const res = await fetch(req, { cache: 'no-store' });
        if (res && res.ok) { try { const c = await caches.open(CACHE); await c.put('./index.html', res.clone()); } catch (err) {} }
        return res;
      } catch (err) { return await offlineHTML(); }
    })());
    return;
  }
  e.respondWith((async () => {
    const cache = await caches.open(CACHE);
    try {
      const res = await fetch(req);
      if (res && res.ok) { try { await cache.put(req, res.clone()); } catch (err) {} }
      return res;
    } catch (err) { return (await cache.match(req)) || Response.error(); }
  })());
});
