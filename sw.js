/* ============================================================
 * Q❤️Q Service Worker
 * 全新缓存命名空间：qheart-offline-v2（本轮大版本更新；激活时清掉 v1 及所有旧命名空间缓存）
 * 策略：
 *   - 导航请求：network-first（约 4s 超时）→ 离线回退缓存首页
 *   - 同源静态资源：stale-while-revalidate（缓存立即返回 + 后台更新）
 *   - install：skipWaiting()，但不调用 clients.claim()、不自动刷新
 *   - activate：删除除本缓存外的【所有】Cache Storage（只删缓存，不碰 IndexedDB/业务数据）
 * ============================================================ */
'use strict';

const CACHE = 'qheart-offline-v2';

/* 外壳与首屏必需资源（相对 sw.js 所在目录，即站点根）
   index.html 已把加载帧/字体/图标全部 base64 内嵌，故这里只需缓存外壳本身、
   PWA 清单与图标、一次性清理页；离线时仅凭缓存的 index.html 即可完整运行。 */
const CORE = [
  './index.html',
  './manifest.webmanifest',
  './reset.html',
  './favicon.ico',
  './apple-touch-icon.png',
  './icon-192.png',
  './icon-512.png',
  './icon-1024.png'
];

const NAV_TIMEOUT = 4000;

function timeoutFetch(req, ms) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), ms);
  return fetch(req, { signal: ctrl.signal, cache: 'no-store' })
    .finally(() => clearTimeout(timer));
}

/* 安装：逐个缓存，单个失败不影响整体；随后 skipWaiting 等待激活 */
self.addEventListener('install', event => {
  event.waitUntil((async () => {
    const cache = await caches.open(CACHE);
    await Promise.all(CORE.map(async url => {
      try {
        const res = await fetch(url, { cache: 'no-cache' });
        if (res && res.ok) await cache.put(url, res.clone());
      } catch (e) { /* 单个资源失败可忽略，运行时 SWR 会补 */ }
    }));
    await self.skipWaiting();
  })());
});

/* 激活：清掉所有旧命名空间缓存（含旧版 qheartq-* / dreamtx* / dtx* 等），只保留自己 */
self.addEventListener('activate', event => {
  event.waitUntil((async () => {
    const keys = await caches.keys();
    await Promise.all(keys
      .filter(key => key !== CACHE)
      .map(key => caches.delete(key).catch(() => {})));
    /* 刻意不调用 self.clients.claim()：不抢已打开页面的控制权、不自动刷新 */
  })());
});

/* 导航请求：network-first，保证服务器一更新下次打开就是新版；离线回退缓存 */
async function handleNavigation(req) {
  const cache = await caches.open(CACHE);
  try {
    const fresh = await timeoutFetch(req, NAV_TIMEOUT);
    if (fresh && fresh.ok) {
      /* 统一以 index.html 为键存一份，忽略 query（如 ?fresh=1） */
      cache.put('./index.html', fresh.clone()).catch(() => {});
      return fresh;
    }
    throw new Error('bad response');
  } catch (e) {
    const cached = await cache.match('./index.html', { ignoreSearch: true });
    if (cached) return cached;
    const anyCached = await cache.match(req, { ignoreSearch: true });
    if (anyCached) return anyCached;
    return new Response(
      '<!doctype html><html lang="zh-CN"><head><meta charset="utf-8">' +
      '<meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover">' +
      '<title>Q❤️Q · 离线</title><style>body{margin:0;min-height:100vh;display:flex;align-items:center;justify-content:center;' +
      'background:#0d0709;color:#ffd9e2;font-family:-apple-system,"PingFang SC",sans-serif;text-align:center;padding:30px;line-height:1.9}' +
      'a{display:inline-block;margin-top:14px;padding:11px 26px;border-radius:999px;background:linear-gradient(135deg,#d81f43,#ff4b68);color:#fff;text-decoration:none;font-weight:800}</style></head>' +
      '<body><div><div style="font-size:40px">🌙</div><div style="font-size:18px;font-weight:800;margin:10px 0">当前离线，且本地还没有外壳缓存</div>' +
      '<div style="font-size:13px;opacity:.75">请在联网后打开一次 Q❤️Q，之后断网也能秒开。<br>你的聊天与字卡都安全保存在本机。</div>' +
      '<a href="./index.html">重新尝试</a></div></body></html>',
      { status: 503, headers: { 'Content-Type': 'text/html; charset=utf-8' } }
    );
  }
}

/* 同源静态资源：stale-while-revalidate（先给缓存，后台静默更新） */
async function handleStatic(req) {
  const cache = await caches.open(CACHE);
  const cached = await cache.match(req, { ignoreSearch: true });
  const network = fetch(req).then(res => {
    if (res && res.ok && res.type === 'basic') {
      cache.put(req, res.clone()).catch(() => {});
    }
    return res;
  }).catch(() => null);
  if (cached) {
    /* 后台更新，不阻塞返回 */
    network.catch(() => {});
    return cached;
  }
  const res = await network;
  if (res) return res;
  return cached || Response.error();
}

self.addEventListener('fetch', event => {
  const req = event.request;
  if (req.method !== 'GET') return;

  const url = new URL(req.url);
  /* 跨源请求（如天气接口）一律直连，不缓存 */
  if (url.origin !== self.location.origin) return;

  if (req.mode === 'navigate') {
    event.respondWith(handleNavigation(req));
    return;
  }
  event.respondWith(handleStatic(req));
});

/* 可选：页面通过 postMessage 让 SW 立即 skipWaiting（不自动刷新，由页面决定） */
self.addEventListener('message', event => {
  if (event.data && event.data.type === 'QHEART_SKIP_WAITING') {
    self.skipWaiting();
  }
});
