/* 梦境传讯 Service Worker v82 · 秒开 / 弱网不白屏 / 离线可用
 * 关键策略：
 *  1) 导航请求「网络优先 + 1.5 秒超时竞速缓存」——联网秒拿最新版，弱网/切网/电梯断网最多等 1.5 秒立即用缓存，绝不全屏空白。
 *  2) install 预缓存页面，activate 清旧缓存 + 立即接管；不主动 reload 页面，不会造成反复刷新。
 *  3) 其余资源缓存优先 + 后台更新，离线照常。
 */
const CACHE = 'dreamtx-offline-v82';
const HTML_KEY = './index.html';
const NAV_TIMEOUT = 1500;

const FALLBACK = '<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">'
  + '<title>梦境传讯</title>'
  + '<body style="margin:0;font-family:-apple-system,sans-serif;background:linear-gradient(160deg,#fff7fa,#f0e6ff);display:flex;align-items:center;justify-content:center;height:100vh;text-align:center;color:#8a729c">'
  + '<div><div style="font-size:56px">🌙</div><div style="font-size:20px;letter-spacing:4px;margin-top:12px">梦境传讯</div>'
  + '<div style="font-size:13px;margin-top:18px;line-height:1.8">正在唤醒小世界…<br>首次离线打开请联网一次，之后即可完全离线使用。</div></div></body>';

self.addEventListener('install', e => {
  e.waitUntil((async () => {
    try {
      const c = await caches.open(CACHE);
      await Promise.allSettled(['./', HTML_KEY, './sw.js'].map(u => c.add(new Request(u, { cache: 'reload' }))));
    } catch (err) {}
  })());
  self.skipWaiting();
});

self.addEventListener('activate', e => {
  e.waitUntil((async () => {
    try {
      const keys = await caches.keys();
      await Promise.all(keys.filter(k => /^dreamtx-offline-/.test(k) && k !== CACHE).map(k => caches.delete(k).catch(() => {})));
    } catch (err) {}
    await self.clients.claim();
  })());
});

async function cachedHTML() {
  try {
    const c = await caches.open(CACHE);
    return (await c.match(HTML_KEY)) || (await c.match('./')) || (await c.match('/')) || null;
  } catch (e) { return null; }
}

self.addEventListener('fetch', e => {
  const req = e.request;
  if (req.method !== 'GET') return;
  let url;
  try { url = new URL(req.url); } catch (_) { return; }
  if (url.origin !== self.location.origin) return;

  const isNav = req.mode === 'navigate' || url.pathname === '/' || /\/index\.html$/.test(url.pathname);
  if (isNav) {
    e.respondWith((async () => {
      // 网络请求：成功即写缓存（供下次秒开/离线）
      const net = fetch(req, { cache: 'no-store' }).then(res => {
        if (res && res.ok) {
          try { caches.open(CACHE).then(c => c.put(HTML_KEY, res.clone()).catch(() => {})).catch(() => {}); } catch (_) {}
        }
        return res;
      }).catch(() => null);

      // 竞速：网络在 NAV_TIMEOUT 内返回就用它（最新代码），否则立即回退缓存
      let raced = null;
      try {
        raced = await Promise.race([
          net,
          new Promise(res => setTimeout(() => res(null), NAV_TIMEOUT))
        ]);
      } catch (_) {}
      if (raced && raced.ok) return raced;

      const cached = await cachedHTML();
      if (cached) return cached;

      // 兜底：仍无缓存，给一个可见页面而不是白屏；后台继续把网络结果写缓存
      try { net.then(res => { if (res && res.ok) { caches.open(CACHE).then(c => c.put(HTML_KEY, res.clone()).catch(() => {})).catch(() => {}); } }); } catch (_) {}
      return new Response(FALLBACK, { headers: { 'Content-Type': 'text/html; charset=utf-8' } });
    })());
    return;
  }

  // 静态资源：缓存优先 + 后台更新
  e.respondWith((async () => {
    try {
      const c = await caches.open(CACHE);
      const hit = await c.match(req).catch(() => null);
      const net = fetch(req).then(res => {
        if (res && res.ok) { try { c.put(req, res.clone()).catch(() => {}); } catch (_) {} }
        return res;
      }).catch(() => null);
      if (hit) return hit;
      return (await net) || Response.error();
    } catch (_) {
      return fetch(req).catch(() => Response.error());
    }
  })());
});
