/* 梦境传讯 Service Worker v83 · 秒开零白屏 / 版本稳定 / 离线可用
 * 关键策略（v83 彻底重写）：
 *  1) 导航请求「缓存优先 + 后台静默更新」：有缓存立即返回（本地 1MB 秒开，绝不白屏），
 *     同时后台 fetch 最新版本写回缓存供下次使用；无缓存才等网络（3 秒超时给可见骨架）。
 *  2) 缓存名 dreamtx-offline-v83：每次发版改动此名 → install 预缓存最新版 + activate 清所有旧缓存，
 *     彻底杜绝"多代缓存并存 → 加载到旧版 HTML → 跳回没有拾取模式的旧界面/主题变旧"。
 *  3) install skipWaiting + activate clients.claim 立即接管；不主动 reload，绝不会反复刷新。
 *  4) 其余资源缓存优先 + 后台更新，离线照常。
 */
const CACHE = 'dreamtx-offline-v83';
const HTML_KEY = './index.html';

const FALLBACK = '<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">'
  + '<title>梦境传讯</title>'
  + '<body style="margin:0;font-family:-apple-system,sans-serif;background:linear-gradient(160deg,#fff7fa,#ffeaf3 35%,#f0e6ff 70%,#dde8ff);display:flex;align-items:center;justify-content:center;height:100vh;text-align:center;color:#8a729c">'
  + '<div><div style="font-size:56px">🌙</div><div style="font-size:20px;letter-spacing:4px;margin-top:12px">梦境传讯</div>'
  + '<div style="font-size:13px;margin-top:18px;line-height:1.8">正在唤醒小世界…<br>首次打开请联网一次，之后即可完全离线使用。</div></div></body>';

self.addEventListener('install', e => {
  e.waitUntil((async () => {
    try {
      const c = await caches.open(CACHE);
      // cache:'reload' 绕过 HTTP 缓存，确保预缓存的是服务器最新版
      await Promise.allSettled(['./', HTML_KEY, './sw.js'].map(u => c.add(new Request(u, { cache: 'reload' }))));
    } catch (err) {}
    self.skipWaiting();
  })());
});

self.addEventListener('activate', e => {
  e.waitUntil((async () => {
    try {
      const keys = await caches.keys();
      // 删除所有旧版本缓存（v22/v23/v24/v39/v51/v75/v82…），只保留当前版本
      await Promise.all(keys.filter(k => /^dreamtx-offline-/.test(k) && k !== CACHE).map(k => caches.delete(k).catch(() => {})));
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

  const isNav = req.mode === 'navigate' || url.pathname === '/' || /\/index\.html$/.test(url.pathname);
  if (isNav) {
    e.respondWith((async () => {
      let cache = null;
      try { cache = await caches.open(CACHE); } catch (_) {}

      // 后台静默更新：把网络最新 HTML 写回缓存（下次打开即最新版）
      const net = fetch(req, { cache: 'no-store' }).then(res => {
        if (res && res.ok) {
          try { cache && cache.put(HTML_KEY, res.clone()).catch(() => {}); } catch (_) {}
        }
        return res;
      }).catch(() => null);

      // 有缓存：立即返回（秒开零白屏），后台继续更新
      if (cache) {
        let cached = null;
        try { cached = await cache.match(HTML_KEY) || await cache.match('./') || await cache.match('/'); } catch (_) {}
        if (cached) {
          net.catch(() => {});
          return cached;
        }
      }

      // 无缓存：等网络最多 3 秒，仍拿不到就给可见骨架页（绝不白屏）
      let raced = null;
      try { raced = await Promise.race([net, new Promise(r => setTimeout(() => r(null), 3000))]); } catch (_) {}
      if (raced && raced.ok) return raced;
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
