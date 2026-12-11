/* DreamTX v94 safe offline Service Worker
 *
 * Goal: make the single-file app shell available offline without bringing
 * back the old skipWaiting + clients.claim + controllerchange reload loop.
 *
 * Safety rules:
 * 1. Cache only same-origin GET app-shell requests. IndexedDB/localStorage
 *    are never touched by this worker.
 * 2. Navigation requests use cache-first with background revalidation.
 *    A cached page is returned immediately; the network is only used to
 *    refresh the cache for the next launch.
 * 3. install() may skipWaiting so the new worker can activate, but this file
 *    intentionally never calls clients.claim(). Existing pages are not
 *    taken over or reloaded automatically.
 * 4. activate() deletes old dreamtx cache versions, but never unregisters
 *    itself.
 */
const VERSION = 'dreamtx-offline-v94';
const CACHE = VERSION;
const CORE = ['./', './index.html'];

const FALLBACK = '<!doctype html><html lang="zh-CN"><head><meta charset="utf-8">'
  + '<meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover">'
  + '<title>梦境传讯</title></head>'
  + '<body style="margin:0;min-height:100vh;display:flex;align-items:center;justify-content:center;'
  + 'padding:28px;font-family:-apple-system,BlinkMacSystemFont,\'PingFang SC\',sans-serif;'
  + 'background:linear-gradient(160deg,#fff7fa,#ffeaf3 35%,#f0e6ff 70%,#dde8ff);color:#6b4b7a">'
  + '<div style="max-width:360px;text-align:center;line-height:1.8">'
  + '<div style="font-size:42px;margin-bottom:10px">🌙</div>'
  + '<div style="font-size:19px;font-weight:800;margin-bottom:8px">梦境传讯</div>'
  + '<div style="font-size:14px">这台设备还没有缓存应用外壳。<br>请联网打开一次，之后即可离线使用；聊天记录仍保存在本机。</div>'
  + '</div></body></html>';

function scopeUrl(path) {
  try { return new URL(path, self.registration.scope).href; }
  catch (e) { return path; }
}

async function putCache(cache, key, response) {
  try {
    if (response && response.ok) await cache.put(key, response.clone());
  } catch (e) {}
}

async function matchNavigation(cache, request, url) {
  const candidates = [
    request,
    './index.html',
    './',
    scopeUrl('./index.html'),
    scopeUrl('./')
  ];
  for (const candidate of candidates) {
    try {
      const hit = await cache.match(candidate, { ignoreSearch: true });
      if (hit) return hit;
    } catch (e) {}
  }
  return null;
}

function backgroundRevalidate(request, cache) {
  try {
    fetch(request, { cache: 'no-store' }).then(function (response) {
      if (response && response.ok) putCache(cache, request, response);
    }).catch(function () {});
  } catch (e) {}
}

function isNavigationRequest(request, url) {
  if (request.mode === 'navigate') return true;
  return url.pathname === '/' || /\/index\.html?$/i.test(url.pathname);
}

self.addEventListener('install', function (event) {
  event.waitUntil((async function () {
    try {
      const cache = await caches.open(CACHE);
      await Promise.allSettled(CORE.map(function (path) {
        return cache.add(new Request(path, { cache: 'reload' }));
      }));
    } catch (e) {}
    try { await self.skipWaiting(); } catch (e) {}
  })());
});

self.addEventListener('activate', function (event) {
  event.waitUntil((async function () {
    try {
      const keys = await caches.keys();
      await Promise.all((keys || []).filter(function (key) {
        return key !== CACHE && /^dreamtx/i.test(String(key || ''));
      }).map(function (key) {
        return caches.delete(key).catch(function () {});
      }));
    } catch (e) {}
    /* Intentionally no clients.claim() and no postMessage reload. */
  })());
});

self.addEventListener('fetch', function (event) {
  const request = event.request;
  if (!request || request.method !== 'GET') return;

  let url;
  try { url = new URL(request.url); } catch (e) { return; }
  if (url.origin !== self.location.origin) return;

  if (isNavigationRequest(request, url)) {
    event.respondWith((async function () {
      let cache = null;
      try { cache = await caches.open(CACHE); } catch (e) {}
      const cached = cache ? await matchNavigation(cache, request, url) : null;

      /* Online: prefer the fresh shell, but never wait forever on a weak
         network. A 3s timeout falls back to the cached shell. The network
         response still updates the cache when it arrives later. */
      const networkPromise = fetch(request, { cache: 'no-store' });
      networkPromise.then(function (response) {
        if (response && response.ok && cache) {
          putCache(cache, request, response);
          putCache(cache, './index.html', response);
          putCache(cache, './', response);
        }
      }).catch(function () {});

      try {
        const timeout = new Promise(function (_, reject) {
          setTimeout(function () { reject(new Error('navigation-timeout')); }, 3000);
        });
        const network = await Promise.race([networkPromise, timeout]);
        if (network && network.ok) return network;
        if (cached) return cached;
        return network;
      } catch (e) {
        if (cached) return cached;
        try {
          const network = await networkPromise;
          if (network && network.ok) return network;
        } catch (e2) {}
        return new Response(FALLBACK, {
          status: 200,
          headers: { 'Content-Type': 'text/html; charset=utf-8' }
        });
      }
    })());
    return;
  }

  /* Same-origin static assets: stale-while-revalidate. */
  event.respondWith((async function () {
    let cache = null;
    try { cache = await caches.open(CACHE); } catch (e) {}

    if (cache) {
      const hit = await cache.match(request, { ignoreSearch: false });
      if (hit) {
        backgroundRevalidate(request, cache);
        return hit;
      }
    }

    try {
      const network = await fetch(request);
      if (network && network.ok && cache) await putCache(cache, request, network);
      return network;
    } catch (e) {
      if (cache) {
        const hit = await cache.match(request);
        if (hit) return hit;
      }
      return Response.error();
    }
  })());
});
