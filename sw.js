/* DreamTX Service Worker v89
 * Cache-first navigation, silent background update, slow-network fallback.
 * This source is intentionally ASCII-only so editors/hosts cannot mojibake it.
 */
const CACHE = 'dreamtx-static-v90';
const HTML_KEY = './index.html';

const FALLBACK_HTML = `<!doctype html>
<html lang="zh-CN">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover">
<meta name="apple-mobile-web-app-capable" content="yes">
<meta name="apple-mobile-web-app-status-bar-style" content="default">
<title>\u68a6\u5883\u4f20\u8baf</title>
<style>
  *{box-sizing:border-box}
  body{margin:0;min-height:100vh;display:flex;align-items:center;justify-content:center;padding:28px;
    font-family:-apple-system,BlinkMacSystemFont,"PingFang SC","Microsoft YaHei",sans-serif;
    color:#6b4b7a;background:linear-gradient(160deg,#fff7fa,#ffeaf3 42%,#f0e6ff 72%,#dde8ff);}
  .card{width:100%;max-width:360px;background:rgba(255,255,255,.96);border-radius:24px;padding:26px 22px;
    text-align:center;box-shadow:0 18px 50px rgba(120,70,130,.20);}
  .moon{font-size:48px;line-height:1}
  h1{font-size:21px;margin:12px 0 8px;letter-spacing:2px}
  p{font-size:13px;line-height:1.9;color:#8a729c;margin:0 0 18px}
  button{width:100%;border:0;border-radius:999px;padding:12px 16px;background:#c45b91;color:#fff;
    font-size:15px;font-weight:800;cursor:pointer;-webkit-tap-highlight-color:transparent}
  .tip{margin-top:12px;font-size:12px;color:#a48bb2;line-height:1.7}
</style>
</head>
<body>
  <div class="card">
    <div class="moon">\uD83C\uDF19</div>
    <h1>\u68a6\u5883\u4f20\u8baf</h1>
    <p>\u7f51\u7edc\u8fde\u63a5\u6709\u70b9\u6162\uff0c\u672c\u5730\u9875\u9762\u6682\u65f6\u6ca1\u6709\u51c6\u5907\u597d\u3002<br>\u4f60\u7684\u804a\u5929\u8bb0\u5f55\u548c\u5b57\u5361\u4ecd\u4fdd\u5b58\u5728\u8fd9\u53f0\u8bbe\u5907\u4e0a\uff0c\u4e0d\u4f1a\u56e0\u4e3a\u91cd\u65b0\u6253\u5f00\u800c\u5220\u9664\u3002</p>
    <button onclick="location.reload()">\u91cd\u65b0\u8fde\u63a5\u5e76\u6253\u5f00</button>
    <div class="tip">\u5982\u679c\u591a\u6b21\u5931\u8d25\uff0c\u8bf7\u786e\u8ba4\u7f51\u7edc\u540e\u518d\u8bd5\uff1b\u4e0d\u8981\u5220\u9664\u4e3b\u5c4f\u5e55\u56fe\u6807\u6216\u6e05\u9664\u7f51\u7ad9\u6570\u636e\u3002</div>
  </div>
</body>
</html>`;

self.addEventListener('install', function (event) {
  event.waitUntil((async function () {
    try {
      const cache = await caches.open(CACHE);
      // Precache the core page. A single failure must not block installation.
      await Promise.allSettled([
        cache.add(new Request('./', { cache: 'reload' })),
        cache.add(new Request(HTML_KEY, { cache: 'reload' }))
      ]);
    } catch (e) {}
    self.skipWaiting();
  })());
});

self.addEventListener('activate', function (event) {
  event.waitUntil((async function () {
    try {
      const keys = await caches.keys();
      await Promise.all(keys
        .filter(function (key) { return key.indexOf('dreamtx-') === 0 && key !== CACHE; })
        .map(function (key) { return caches.delete(key).catch(function () {}); }));
    } catch (e) {}
    try { await self.clients.claim(); } catch (e) {}
  })());
});

self.addEventListener('message', function (event) {
  try {
    if (event.data === 'SKIP_WAITING') self.skipWaiting();
    if (event.data === 'GET_VERSION' && event.source) {
      event.source.postMessage({ type: 'SW_VERSION', version: CACHE });
    }
  } catch (e) {}
});

function isBypassRequest(req, url) {
  if (req.method !== 'GET') return true;
  if (url.origin !== self.location.origin) return true;
  if (url.protocol === 'data:' || url.protocol === 'blob:') return true;
  if (/\/sw\.js($|\?)/i.test(url.pathname)) return true;
  try {
    if (req.headers && req.headers.get('range')) return true;
  } catch (e) {}
  return false;
}

function isNavigationRequest(req, url) {
  return req.mode === 'navigate' ||
    url.pathname === '/' ||
    /\/index\.html$/i.test(url.pathname);
}

async function matchNavigation(cache, req) {
  if (!cache) return null;
  return (await cache.match(HTML_KEY, { ignoreSearch: true })) ||
    (await cache.match('./', { ignoreSearch: true })) ||
    (await cache.match(req, { ignoreSearch: true })) ||
    (await cache.match('/index.html', { ignoreSearch: true })) ||
    (await cache.match('/', { ignoreSearch: true }));
}

async function putNavigation(cache, response) {
  if (!cache || !response || !response.ok || response.type === 'opaque') return;
  const copyA = response.clone();
  const copyB = response.clone();
  await Promise.allSettled([
    cache.put(HTML_KEY, copyA),
    cache.put('./', copyB)
  ]);
}

function fetchWithTimeout(req, timeoutMs) {
  const controller = new AbortController();
  const timer = setTimeout(function () {
    try { controller.abort(); } catch (e) {}
  }, timeoutMs);
  return fetch(req, {
    signal: controller.signal,
    cache: 'no-store',
    credentials: 'same-origin'
  }).finally(function () { clearTimeout(timer); });
}

async function backgroundUpdateNavigation(req, cache) {
  try {
    if (!cache) return;
    if (self.navigator && self.navigator.onLine === false) return;
    const response = await fetchWithTimeout(req, 8000);
    if (response && response.ok) await putNavigation(cache, response);
  } catch (e) {}
}

async function handleNavigation(req) {
  let cache = null;
  try { cache = await caches.open(CACHE); } catch (e) {}

  const cached = await matchNavigation(cache, req);
  if (cached) {
    // Return cached page immediately, then refresh it in the background.
    try { backgroundUpdateNavigation(req, cache); } catch (e) {}
    return cached;
  }

  // First visit without cache: wait at most 3.5s to avoid an infinite white screen.
  try {
    const fresh = await fetchWithTimeout(req, 3500);
    if (fresh && fresh.ok) {
      if (cache) await putNavigation(cache, fresh.clone());
      return fresh;
    }
  } catch (e) {}

  const fallbackCache = await matchNavigation(cache, req);
  if (fallbackCache) return fallbackCache;

  return new Response(FALLBACK_HTML, {
    status: 200,
    headers: {
      'Content-Type': 'text/html; charset=utf-8',
      'Cache-Control': 'no-store'
    }
  });
}

async function backgroundUpdateStatic(req, cache) {
  try {
    if (!cache) return;
    if (self.navigator && self.navigator.onLine === false) return;
    const response = await fetchWithTimeout(req, 8000);
    if (response && response.ok) cache.put(req, response.clone()).catch(function () {});
  } catch (e) {}
}

async function handleStatic(req) {
  let cache = null;
  try { cache = await caches.open(CACHE); } catch (e) {}
  const hit = cache ? await cache.match(req, { ignoreSearch: true }).catch(function () { return null; }) : null;
  if (hit) {
    try { backgroundUpdateStatic(req, cache); } catch (e) {}
    return hit;
  }
  try {
    const response = await fetch(req);
    if (response && response.ok && cache) {
      cache.put(req, response.clone()).catch(function () {});
    }
    return response;
  } catch (e) {
    if (hit) return hit;
    return Response.error();
  }
}

self.addEventListener('fetch', function (event) {
  const req = event.request;
  let url;
  try { url = new URL(req.url); } catch (e) { return; }

  if (isBypassRequest(req, url)) return;

  if (isNavigationRequest(req, url)) {
    event.respondWith(handleNavigation(req));
    return;
  }

  event.respondWith(handleStatic(req));
});
