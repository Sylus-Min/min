/* 梦境传讯 Service Worker v84b · 离线缓存优先（秒开零白屏）· 绝不动你的数据
 *
 * 按你的实测反馈回退：v84 初版曾改成"网络优先"，在你的手机上会白屏很久、
 * 甚至白屏无法点击，必须清后台重开 —— 这版彻底改回你原来的「离线缓存优先」。
 *
 * 策略（与 v83 一致的秒开行为，只换缓存版本号 + 两处更稳的细节）：
 *  1) 打开网站：本地缓存**立刻**返回（1MB 页面从本机读出，不等网络，零白屏）；
 *     同时后台静默拉最新版写回缓存，供下次打开使用。
 *  2) 本地确实没有缓存时才等网络（最多 3 秒），拿不到才给"正在唤醒"页，绝不白屏。
 *  3) 缓存名 dreamtx-offline-v84：install 预缓存最新版 + activate 清掉所有旧代缓存
 *     （v22/v23/v24/v39/v51/v75/v82/v83…），不会加载到旧版界面。
 *  4) 静态资源同样缓存优先 + 后台更新，断网 / 飞行模式 / 主屏幕图标进入照常可用。
 *  5) 全程只读写 Cache Storage：绝不注销自己，绝不碰 IndexedDB / localStorage，
 *     聊天记录、字卡、撷取库、电子信一概不受影响。
 *
 * 【上传新版后想立刻生效】缓存优先的代价是"新版要第二次打开才显示"。
 *   想第一次就生效：在「➕ → 数据管理」里重新开启一次离线（它会把刚下载的页面
 *   直接写进缓存），或者打开一次 → 清后台 → 再打开，就是新版。
 *   右上角版本角标显示 v84 即代表新版已生效。
 */
const CACHE = 'dreamtx-offline-v84';
const HTML_KEY = './index.html';
const NET_MS = 3000;

const FALLBACK = '<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">'
  + '<title>梦境传讯</title>'
  + '<body style="margin:0;font-family:-apple-system,sans-serif;background:linear-gradient(160deg,#fff7fa,#ffeaf3 35%,#f0e6ff 70%,#dde8ff);display:flex;align-items:center;justify-content:center;height:100vh;text-align:center;color:#8a729c">'
  + '<div><div style="font-size:56px">🌙</div><div style="font-size:20px;letter-spacing:4px;margin-top:12px">梦境传讯</div>'
  + '<div style="font-size:13px;margin-top:18px;line-height:1.8">正在唤醒小世界…<br>首次打开请联网一次，之后即可完全离线使用。</div></div></body>';

/* 后台静默更新：把服务器最新版写回缓存，供下次打开使用（不阻塞本次打开） */
function refreshCache(req, cache) {
  try {
    fetch(req, { cache: 'no-store' }).then(res => {
      if (res && res.ok) { try { cache && cache.put(HTML_KEY, res.clone()).catch(() => {}); } catch (_) {} }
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
