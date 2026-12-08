// 梦境传讯 Service Worker v77（网络优先 · 立即生效 · 离线兜底）
// 关键改动：
// 1) 导航请求「网络优先」：联网时永远拿服务器上的最新页面，只有断网才回退缓存。
//    彻底解决「部署了新版却一直被旧缓存挡住、版本回退到 v67/v71」的问题。
// 2) install 立即 skipWaiting、activate 立即 clients.claim：新版本一次生效，不再卡在 waiting。
// 3) 只保留一个干净缓存 dreamtx-offline-v77，激活时清掉历代旧缓存。
const CACHE = 'dreamtx-offline-v77';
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
      await Promise.all(
        keys.filter(k => /^dreamtx-offline-/.test(k) && k !== CACHE).map(k => caches.delete(k))
      );
    } catch (err) {}
    await self.clients.claim();
    // 新版本首次接管时，温和重载一次页面让用户立刻看到新版；每个版本只做一次，绝不反复刷新。
    try {
      const cache = await caches.open(CACHE);
      const flag = await cache.match('./__reloaded_v77');
      if (!flag) {
        await cache.put('./__reloaded_v77', new Response('1'));
        const cls = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
        for (const c of cls) {
          try {
            const u = new URL(c.url);
            if (!u.searchParams.has('__v')) {
              u.searchParams.set('__v', '77');
              c.navigate(u.toString());
            }
          } catch (err) {}
        }
      }
    } catch (err) {}
  })());
});

async function offlineHTML() {
  const cache = await caches.open(CACHE);
  const hit =
    (await cache.match('./index.html')) ||
    (await cache.match('./')) ||
    (await cache.match('index.html'));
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
  return new Response(
    '<!doctype html><meta charset="utf-8"><title>梦境传讯</title>' +
    '<body style="font-family:-apple-system,sans-serif;text-align:center;padding:48px;color:#6a5a7a">' +
    '🌙 当前离线，本地也还没有缓存。联网后打开一次即可离线使用。</body>',
    { headers: { 'Content-Type': 'text/html; charset=utf-8' } }
  );
}

self.addEventListener('fetch', e => {
  const req = e.request;
  if (req.method !== 'GET') return;
  let url;
  try { url = new URL(req.url); } catch { return; }
  if (url.origin !== self.location.origin) return;

  const isIndex = /\/index\.html$/.test(url.pathname) || url.pathname === '/' || /\/$/.test(url.pathname);

  // 页面导航：网络优先，联网永远拿最新，离线才回退缓存
  if (req.mode === 'navigate' || isIndex) {
    e.respondWith((async () => {
      try {
        const res = await fetch(req, { cache: 'no-store' });
        if (res && res.ok) {
          try {
            const cache = await caches.open(CACHE);
            await cache.put('./index.html', res.clone());
          } catch (err) {}
          return res;
        }
        return await offlineHTML();
      } catch (err) {
        return await offlineHTML();
      }
    })());
    return;
  }

  // 静态资源：网络优先 + 缓存兜底
  e.respondWith((async () => {
    const cache = await caches.open(CACHE);
    try {
      const res = await fetch(req);
      if (res && res.ok) { try { await cache.put(req, res.clone()); } catch (err) {} }
      return res;
    } catch (err) {
      const hit = await cache.match(req);
      return hit || Response.error();
    }
  })());
});
