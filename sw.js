/* DreamTX Service Worker v92
 * Navigation now uses STALE-WHILE-REVALIDATE (serve cache instantly, refresh in background).
 * This removes the "white screen for a long time" caused by the previous network-first strategy
 * (iPhone home-screen + slow cellular had to wait the full network timeout before rendering).
 * install() no longer calls skipWaiting(), so a freshly deployed version takes over on the NEXT
 * cold start instead of hijacking the page mid-chat via controllerchange -> auto reload (white screen).
 * All old dreamtx-* caches are purged on activate, so a stale HTML can never fight the new build.
 * This source is intentionally ASCII-only so hosts cannot mojibake it.
 */
const CACHE = 'dreamtx-static-v92';
const HTML_KEYS = ['./index.html', './', '/index.html', '/'];

const FALLBACK_HTML = '<!doctype html><html lang="zh-CN"><head><meta charset="utf-8">'
  + '<meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover">'
  + '<meta name="apple-mobile-web-app-capable" content="yes">'
  + '<title>\u68a6\u5883\u4f20\u8baf</title><style>'
  + 'body{margin:0;min-height:100vh;display:flex;align-items:center;justify-content:center;'
  + 'font-family:-apple-system,BlinkMacSystemFont,"PingFang SC",sans-serif;color:#6b4b7a;'
  + 'background:linear-gradient(160deg,#fff7fa,#ffeaf3 42%,#f0e6ff 72%,#dde8ff);text-align:center;padding:28px}'
  + '.moon{font-size:48px}.card{background:rgba(255,255,255,.96);border-radius:24px;padding:26px 22px;'
  + 'max-width:360px;box-shadow:0 18px 50px rgba(120,70,130,.2)}'
  + 'p{font-size:13px;line-height:1.9;color:#8a729c}button{border:0;border-radius:999px;padding:12px 18px;'
  + 'background:#c45b91;color:#fff;font-weight:800;font-size:15px}</style></head><body>'
  + '<div class="card"><div class="moon">\uD83C\uDF19</div>'
  + '<p>\u7f51\u7edc\u8fde\u63a5\u6709\u70b9\u6162\uff0c\u672c\u5730\u9875\u9762\u6682\u65f6\u6ca1\u6709\u51c6\u5907\u597d\u3002<br>'
  + '\u4f60\u7684\u804a\u5929\u8bb0\u5f55\u4ecd\u5b58\u5728\u672c\u673a\u3002</p>'
  + '<button onclick="location.reload()">\u91cd\u65b0\u5c1d\u8bd5</button></div></body></html>';

self.addEventListener('install', function (event) {
  // NOTE: intentionally NO skipWaiting(). A new build must NOT hijack the running page.
  event.waitUntil((async function () {
    try {
      const cache = await caches.open(CACHE);
      await Promise.allSettled([
        cache.add(new Request('./index.html', { cache: 'reload' })),
        cache.add(new Request('./', { cache: 'reload' }))
      ]);
    } catch (e) {}
  })());
});

self.addEventListener('activate', function (event) {
  event.waitUntil((async function () {
    try {
      const keys = await caches.keys();
      await Promise.all(keys
        .filter(function (k) { return k.indexOf('dreamtx-') === 0 && k !== CACHE; })
        .map(function (k) { return caches.delete(k).catch(function () {}); }));
    } catch (e) {}
    try { await self.clients.claim(); } catch (e) {}
  })());
});

self.addEventListener('message', function (event) {
  try {
    if (event.data === 'SKIP_WAITING') self.skipWaiting(); // only on explicit user action
    if (event.data === 'GET_VERSION' && event.source) {
      event.source.postMessage({ type: 'SW_VERSION', version: CACHE });
    }
  } catch (e) {}
});

function isBypass(req, url) {
  if (req.method !== 'GET') return true;
  if (url.origin !== self.location.origin) return true;
  if (url.protocol === 'data:' || url.protocol === 'blob:') return true;
  if (/\/sw\.js($|\?)/i.test(url.pathname)) return true; // never cache the worker itself
  try { if (req.headers && req.headers.get('range')) return true; } catch (e) {}
  return false;
}

function isNav(req, url) {
  return req.mode === 'navigate' || url.pathname === '/' || /\/index\.html$/i.test(url.pathname);
}

async function matchCache(cache, req) {
  if (!cache) return null;
  for (let i = 0; i < HTML_KEYS.length; i++) {
    try { const m = await cache.match(HTML_KEYS[i], { ignoreSearch: true }); if (m) return m; } catch (e) {}
  }
  try { const m = await cache.match(req, { ignoreSearch: true }); if (m) return m; } catch (e) {}
  return null;
}

async function putCache(cache, response) {
  if (!cache || !response || !response.ok || response.type === 'opaque') return;
  try {
    await Promise.allSettled([
      cache.put('./index.html', response.clone()),
      cache.put('./', response.clone())
    ]);
  } catch (e) {}
}

function networkFetch(req, ms) {
  const ctrl = new AbortController();
  const timer = setTimeout(function () { try { ctrl.abort(); } catch (e) {} }, ms || 0);
  return fetch(req, { signal: ctrl.signal, cache: 'no-store', credentials: 'same-origin' })
    .finally(function () { if (timer) clearTimeout(timer); });
}

// Navigation: SERVE CACHE IMMEDIATELY, update in background (no white screen).
async function handleNavigation(req) {
  let cache = null;
  try { cache = await caches.open(CACHE); } catch (e) {}

  const cached = await matchCache(cache, req);

  // Always refresh the cache in the background so the NEXT open gets the fresh build.
  if (cache) {
    networkFetch(req, 8000).then(function (r) { if (r && r.ok) putCache(cache, r.clone()); }).catch(function () {});
  }

  if (cached) return cached; // instant render, never waits on network

  // First ever visit / cache lost: go to network once, then fallback.
  try {
    const net = await networkFetch(req, 4000);
    if (net && net.ok) { putCache(cache, net.clone()); return net; }
  } catch (e) {}
  return new Response(FALLBACK_HTML, { status: 200, headers: { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' } });
}

async function handleStatic(req) {
  let cache = null;
  try { cache = await caches.open(CACHE); } catch (e) {}
  let hit = null;
  try { hit = cache ? await cache.match(req, { ignoreSearch: true }) : null; } catch (e) { hit = null; }
  if (hit) {
    networkFetch(req, 8000).then(function (r) { if (r && r.ok && cache) cache.put(req, r.clone()).catch(function () {}); }).catch(function () {});
    return hit;
  }
  try {
    const res = await fetch(req);
    if (res && res.ok && cache) cache.put(req, res.clone()).catch(function () {});
    return res;
  } catch (e) {
    return hit || Response.error();
  }
}

self.addEventListener('fetch', function (event) {
  const req = event.request;
  let url;
  try { url = new URL(req.url); } catch (e) { return; }
  if (isBypass(req, url)) return;
  if (isNav(req, url)) { event.respondWith(handleNavigation(req)); return; }
  event.respondWith(handleStatic(req));
});
