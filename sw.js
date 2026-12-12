/* DreamTX v97 safe offline Service Worker (clean-cache rebuild)
 *
 * 目标：只缓存应用外壳，保证飞行模式/无信号/主屏 PWA 冷启动能打开；
 * 不碰 IndexedDB/localStorage，不自动刷新，不接管已打开页面。
 *
 * v96 调整：
 * 1. 只有应用外壳路径（/min/ 与 /min/index.html）走缓存优先；
 *    /min/rescue.html 等救援页走网络优先，避免旧 SW 把救援页也替换成主应用。
 * 2. install 可 skipWaiting 让新 SW 尽快安装，但刻意不调用 clients.claim()。
 * 3. 不监听 controllerchange，不 postMessage 触发 location.reload。
 * 4. activate 只清理旧 dreamtx 缓存，不注销自己，不删除任何业务数据。
 */
const VERSION = 'dreamtx-offline-v98';
const CACHE = VERSION;
const CORE = ['./', './index.html', './rescue.html'];

const FALLBACK = '<!doctype html><html lang="zh-CN"><head><meta charset="utf-8">'
  + '<meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover">'
  + '<title>梦境传讯</title></head>'
  + '<body style="margin:0;min-height:100vh;display:flex;align-items:center;justify-content:center;'
  + 'padding:28px;font-family:-apple-system,BlinkMacSystemFont,\'PingFang SC\',sans-serif;'
  + 'background:#050507;color:#ffe7eb">'
  + '<div style="max-width:360px;text-align:center;line-height:1.8">'
  + '<div style="font-size:42px;margin-bottom:10px">🌙</div>'
  + '<div style="font-size:19px;font-weight:800;margin-bottom:8px">梦境传讯</div>'
  + '<div style="font-size:14px;color:rgba(255,231,235,.78)">这台设备还没有缓存应用外壳。<br>请联网打开一次，之后即可离线使用；聊天记录仍保存在本机。</div>'
  + '</div></body></html>';

function scopeUrl(path) {
  try { return new URL(path, self.registration.scope).href; }
  catch (e) { return path; }
}

function scopePath() {
  try { return new URL(self.registration.scope).pathname || '/'; }
  catch (e) { return '/min/'; }
}

function isAppShellPath(url) {
  const p = url.pathname || '/';
  const scope = scopePath();
  if (scope === '/') return p === '/' || /\/index\.html?$/i.test(p);
  return p === scope || p === scope + 'index.html' || p === scope.replace(/\/$/, '') + '/index.html';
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
      if (response && response.ok && cache) {
        putCache(cache, request, response);
        putCache(cache, './index.html', response);
        putCache(cache, './', response);
      }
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
    /* 只让新 SW 进入 waiting/activated；绝不 claim 已有页面，也不触发刷新。 */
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
    /* Intentionally no clients.claim() and no reload message. */
  })());
});

self.addEventListener('fetch', function (event) {
  const request = event.request;
  if (!request || request.method !== 'GET') return;

  let url;
  try { url = new URL(request.url); } catch (e) { return; }
  if (url.origin !== self.location.origin) return;

  if (isNavigationRequest(request, url)) {
    /* 救援页/其他页面：网络优先，离线时才读缓存；绝不能被应用外壳缓存顶替。 */
    if (!isAppShellPath(url)) {
      event.respondWith((async function () {
        let cache = null;
        try { cache = await caches.open(CACHE); } catch (e) {}
        try {
          const network = await fetch(request, { cache: 'no-store' });
          if (network && network.ok && cache) putCache(cache, request, network);
          return network;
        } catch (e) {
          if (cache) {
            const hit = await cache.match(request, { ignoreSearch: true });
            if (hit) return hit;
          }
          return Response.error();
        }
      })());
      return;
    }

    event.respondWith((async function () {
      let cache = null;
      try { cache = await caches.open(CACHE); } catch (e) {}
      const cached = cache ? await matchNavigation(cache, request, url) : null;

      /* 有外壳：立即离线/本地返回，后台更新，绝不因弱网或断网卡住启动。 */
      if (cached) {
        backgroundRevalidate(request, cache);
        return cached;
      }

      /* 首次安装且本地无外壳：才尝试网络，最多等 4 秒。 */
      try {
        const networkPromise = fetch(request, { cache: 'no-store' });
        const timeout = new Promise(function (_, reject) {
          setTimeout(function () { reject(new Error('navigation-timeout')); }, 4000);
        });
        const network = await Promise.race([networkPromise, timeout]);
        if (network && network.ok && cache) {
          putCache(cache, request, network);
          putCache(cache, './index.html', network);
          putCache(cache, './', network);
        }
        return network;
      } catch (e) {
        try {
          const network = await fetch(request, { cache: 'no-store' });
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

  /* 同源静态资源：缓存优先 + 后台更新。 */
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
