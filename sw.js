/* ============================================================
   Q❤️Q 字卡聊天 PWA · Service Worker（离线外壳缓存）
   版本：qheart-offline-v8（TA 可主动提问/造句、搜索与时间筛选、撷取库合并、概率可调到 0、通话时长与窗口三档等 16 项改进；升级命名空间，激活时清掉所有旧版缓存）
   ------------------------------------------------------------
   策略（同时满足《部署说明》与《桌面网站 PWA 需求说明》）：
   1) 导航页 index.html：network-first + 3 秒超时
      - 联网：永远优先取服务器最新版（部署说明：联网优先最新），
        成功后回填缓存，保证下次离线也是最新；
      - 弱网/超时/断网：立即回退本地缓存，绝不白屏、绝不长时间卡住
        （PWA 需求：弱网超时立即回退缓存）。
   2) 图标 / manifest / reset.html 等静态外壳：cache-first
      - 有缓存立即返回（秒开、离线可用），同时后台静默更新；
      - 单文件架构下“应用外壳”就是 index.html（CSS/JS/图片全内联），
        版本新旧只由导航页决定，静态资源 cache-first 不会导致版本回退。
   3) 只缓存“应用外壳”，绝不缓存 IndexedDB / localStorage 里的
      聊天记录、字卡、设置等业务数据（数据在本机三副本，与 SW 无关）。
   4) install 时 skipWaiting（让新 SW 尽快安装），但【不调用
      clients.claim()】、不 postMessage 触发刷新：不接管已打开页面、
      不自动刷新（部署说明硬性要求）。新 SW 在下次完全关闭重开、或
      用户主动打开一次 reset.html 清理页后生效。
   5) activate 时删除本命名空间以外的全部旧缓存（qheart-offline-v2/v3、
      qheartq-*、dreamtx*、dtx* 等），做到“不留旧版”。
   ============================================================ */
const CACHE = 'qheart-offline-v8';
const NAV_TIMEOUT = 3000; // 导航请求弱网超时：超过 3 秒立即回退缓存

/* 仅预缓存应用外壳（不含任何业务数据）。favicon.ico 已随包提供。 */
const CORE = [
  './',
  './index.html',
  './manifest.webmanifest',
  './reset.html',
  './favicon.ico',
  './apple-touch-icon.png',
  './icon-192.png',
  './icon-512.png',
  './icon-1024.png',
  './icon-64.png'
];

/* 安装：预缓存外壳，随后 skipWaiting（不 claim、不刷新页面） */
self.addEventListener('install', (event) => {
  event.waitUntil((async () => {
    try {
      const cache = await caches.open(CACHE);
      await Promise.all(CORE.map(async (url) => {
        try {
          const res = await fetch(url, { cache: 'no-cache' });
          if (res && res.ok) await cache.put(url, res.clone());
        } catch (e) { /* 单个资源失败不阻断安装（如个别图标缺失） */ }
      }));
    } catch (e) {}
    await self.skipWaiting();
  })());
});

/* 激活：清理所有非当前命名空间的旧缓存；不接管已有客户端 */
self.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    try {
      const keys = await caches.keys();
      await Promise.all(keys
        .filter((k) => k !== CACHE)
        .map((k) => caches.delete(k)));
    } catch (e) {}
    /* 刻意不调用 self.clients.claim()：
       已打开的旧页面继续由旧 SW 控制，直到下次正常打开/手动清理，
       避免“部署后自动刷新/抢占控制权”。 */
  })());
});

/* 导航请求：network-first + 超时回退缓存 + 离线兜底页 */
async function handleNavigation(req) {
  const cache = await caches.open(CACHE);
  try {
    const ctrl = new AbortController();
    const timer = setTimeout(() => { try { ctrl.abort(); } catch (e) {} }, NAV_TIMEOUT);
    const fresh = await fetch(req, { signal: ctrl.signal, cache: 'no-cache' });
    clearTimeout(timer);
    if (fresh && fresh.ok) {
      /* 统一以 './index.html' 为键回填，兼容 './' 与 './index.html?fresh=1' */
      try { await cache.put('./index.html', fresh.clone()); } catch (e) {}
      return fresh;
    }
    throw new Error('bad status ' + (fresh && fresh.status));
  } catch (e) {
    const cached = (await cache.match('./index.html')) || (await cache.match('./'));
    if (cached) return cached;
    return offlinePage();
  }
}

/* 静态外壳：cache-first（命中立即返回）+ 后台静默 revalidate */
async function handleStatic(req) {
  const cached = await caches.match(req);
  if (cached) {
    /* 后台更新缓存，不阻塞本次返回（stale-while-revalidate 的后台部分） */
    fetch(req, { cache: 'no-cache' }).then((res) => {
      if (res && res.ok) {
        caches.open(CACHE).then((c) => { try { c.put(req, res.clone()); } catch (e) {} });
      }
    }).catch(() => {});
    return cached;
  }
  try {
    const res = await fetch(req);
    if (res && res.ok) {
      const copy = res.clone();
      caches.open(CACHE).then((c) => { try { c.put(req, copy); } catch (e) {} });
    }
    return res;
  } catch (e) {
    /* 无缓存且断网：静态资源无法提供，返回错误响应（导航请求不会走到这里） */
    return Response.error();
  }
}

/* 离线且无任何缓存时的最终兜底页（可点“重新尝试”，不白屏） */
function offlinePage() {
  const html = '<!doctype html><html lang="zh-CN"><head><meta charset="utf-8">'
    + '<meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover">'
    + '<title>Q❤️Q · 离线</title>'
    + '<style>html,body{margin:0;height:100%;background:#160a10;color:#f8ebf0;'
    + 'font-family:-apple-system,BlinkMacSystemFont,"PingFang SC","Microsoft YaHei",sans-serif;'
    + 'display:flex;align-items:center;justify-content:center;padding:28px;box-sizing:border-box;text-align:center}'
    + '.box{max-width:340px}.logo{font-size:44px;margin-bottom:10px}'
    + 'h1{font-size:19px;margin:6px 0 10px}p{font-size:14px;line-height:1.8;color:rgba(248,235,240,.72);margin:0 0 20px}'
    + 'button{appearance:none;border:0;border-radius:999px;padding:12px 26px;font-size:15px;font-weight:700;'
    + 'color:#fff;background:linear-gradient(135deg,#ff5c7a,#e0244a);box-shadow:0 8px 24px rgba(224,36,74,.35)}'
    + '.tip{margin-top:16px;font-size:12px;color:rgba(248,235,240,.45)}</style></head><body>'
    + '<div class="box"><div class="logo">🪶</div><h1>Q❤️Q 现在离线</h1>'
    + '<p>还没有可离线打开的外壳缓存。<br>请先在联网状态下打开一次本应用，之后即可从桌面图标离线进入。<br>你的聊天与字卡都保存在本机，不会丢失。</p>'
    + '<button onclick="location.reload()">重新尝试</button>'
    + '<div class="tip">若刚部署完仍显示旧版，可手动打开一次 reset.html 清理旧缓存</div>'
    + '</div></body></html>';
  return new Response(html, { status: 503, headers: { 'Content-Type': 'text/html; charset=utf-8' } });
}

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;
  let url;
  try { url = new URL(req.url); } catch (e) { return; }
  if (url.origin !== self.location.origin) return; // 跨域资源不拦截
  /* 导航/文档请求：network-first；其余同源静态资源：cache-first */
  if (req.mode === 'navigate' || req.destination === 'document') {
    event.respondWith(handleNavigation(req));
    return;
  }
  event.respondWith(handleStatic(req));
});

/* 页面可通过 postMessage 让新 SW 立即激活（当前页面未主动发送，保留能力） */
self.addEventListener('message', (event) => {
  if (event.data && event.data.type === 'QHEART_SKIP_WAITING') self.skipWaiting();
});
