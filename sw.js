/* 梦境传讯 Service Worker v86
 * 策略：导航缓存优先（秒开零白屏）+ 后台静默更新；静态资源缓存优先。
 * 相对 v84 的改动：
 *  1) refreshCache 只缓存 text/html 的 200 响应，防止把错误页缓存住导致下次打不开
 *  2) 静态资源单文件上限 8MB，避免 Cache Storage 膨胀
 *  3) 缓存名升到 v86 —— 页面里「清理旧离线缓存」的判断必须同步，不要删 v86
 *  4) 导航策略保持「缓存优先立刻返回 + 后台静默更新」，不动秒开行为
 *  5) 只读写 Cache Storage，绝不碰 IndexedDB / localStorage，不动你的数据
 */
const CACHE = 'dreamtx-offline-v86';
const HTML_KEY = './index.html';
const NET_MS = 3000;
const MAX_STATIC = 8 * 1024 * 1024;

const FALLBACK = '<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">'
  + '<title>梦境传讯</title>'
  + '<body style="margin:0;font-family:-apple-system,sans-serif;background:linear-gradient(160deg,#fff7fa,#ffeaf3 35%,#f0e6ff 70%,#dde8ff);display:flex;align-items:center;justify-content:center;height:100vh;text-align:center;color:#8a729c">'
  + '<div><div style="font-size:56px">🌙</div><div style="font-size:20px;letter-spacing:4px;margin-top:12px">梦境传讯</div>'
  + '<div style="font-size:13px;margin-top:18px;line-height:1.8">正在唤醒小世界…<br>首次打开请联网一次，之后即可完全离线使用。</div></div></body>';

/* 后台静默更新：只接受真正的 HTML 200，避免缓存错误页 */
function refreshCache(req, cache) {
  try {
    fetch(req, { cache: 'no-store' }).then(res => {
      if (!res || !res.ok || res.status !== 200) return;
      const ct = (res.headers.get('content-type') || '').toLowerCase();
      if (!ct.includes('text/html')) return;
      try { cache && cache.put(HTML_KEY, res.clone()).catch(() => {}); } catch (_) {}
    }).catch(() => {});
  } catch (_) {}
}

self.addEventListener('install', e => {
  e.waitUntil((async () => {
    try {
      const c = await caches.open(CACHE);
      /* cache:'reload' 绕过 HTTP 缓存，预缓存的一定是服务器最新版 */
      await Promise.allSettled(['./', HTML_KEY].map(u => c.add(new Request(u, { cache: 'reload' }))));
    } catch (err) {}
    self.skipWaiting();
  })());
});

self.addEventListener('activate', e => {
  e.waitUntil((async () => {
    try {
      const keys = await caches.keys();
      await Promise.all(keys.filter(k => /^dreamtx-offline-/.test(k) && k !== CACHE)
        .map(k => caches.delete(k).catch(() => {})));
    } catch (err) {}
    await self.clients.claim();
  })());
});

self.addEventListener('fetch', e => {
  const req = e.request;
  if (req.method !== 'GET') return;
  let url;
  try { url = new URL(req.url); } catch (_) { return; }
  if (url.origin !== self.location.origin) return;

  /* 诊断页 diag.html 只读工具：绕过缓存，永远取网络最新版，不参与预缓存 */
  if (/(^|\/)diag\.html?$/i.test(url.pathname)) {
    e.respondWith(fetch(req, { cache: 'no-store' }).catch(() => Response.error()));
    return;
  }

  const isNav = req.mode === 'navigate' || url.pathname === '/' || /\/index\.html?$/i.test(url.pathname);

  if (isNav) {
    e.respondWith((async () => {
      let cache = null;
      try { cache = await caches.open(CACHE); } catch (_) {}

      /* ① 有缓存：立刻返回（秒开零白屏），后台继续更新最新版 */
      if (cache) {
        let cached = null;
        try {
          cached = await cache.match(HTML_KEY, { ignoreSearch: true })
            || await cache.match('./', { ignoreSearch: true })
            || await cache.match('/');
        } catch (_) {}
        if (cached) { refreshCache(req, cache); return cached; }
      }

      /* ② 没有缓存（首次安装 / 刚清完旧缓存）：等网络最多 3 秒 */
      let raced = null;
      try {
        raced = await Promise.race([
          fetch(req, { cache: 'default' }),
          new Promise(r => setTimeout(() => r(null), NET_MS))
        ]);
      } catch (_) { raced = null; }
      if (raced && raced.ok) {
        try { cache && cache.put(HTML_KEY, raced.clone()).catch(() => {}); } catch (_) {}
        return raced;
      }

      /* ③ 网络也不通：给可见的唤醒页，绝不白屏 */
      return new Response(FALLBACK, { headers: { 'Content-Type': 'text/html; charset=utf-8' } });
    })());
    return;
  }

  /* 其他静态资源：缓存优先 + 后台更新，离线照常 */
  e.respondWith((async () => {
    try {
      const c = await caches.open(CACHE);
      const hit = await c.match(req).catch(() => null);
      const net = fetch(req).then(res => {
        if (res && res.ok && res.status === 200) {
          const len = Number(res.headers.get('content-length') || 0);
          if (!len || len <= MAX_STATIC) {
            try { c.put(req, res.clone()).catch(() => {}); } catch (_) {}
          }
        }
        return res;
      }).catch(() => null);
      if (hit) return hit;
      return (await net) || Response.error();
    } catch (_) {
      return fetch(req).catch(() => Response.error());
    }
  })());
});
