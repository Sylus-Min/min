// v68：仅缓存名随版本升级到 v68，逻辑仍为「不自动接管/不强制刷新/离线可用」稳定版，修复刷新崩溃的根因不变。
// 梦境传讯 Service Worker v68（稳定版：不自动接管页面 / 不强制刷新 / 离线可用）
// 关键改动：
// 1) install 不再 skipWaiting、activate 不再 clients.claim —— 新版本只在下次冷启动生效，
//    绝不会在用户聊天时突然接管并让页面重新载入（iOS 主屏幕模式下这是「一直刷新」的主因）。
// 2) 页面导航改为「缓存优先 + 后台静默更新」：打开即出内容，弱网也不会白屏或反复重载。
// 3) 只在收到页面主动发来的 SKIP_WAITING 消息时才切换；安装失败时自动继承旧缓存，离线不会断。
const CACHE = 'dreamtx-offline-v68';
const CORE = ['./', './index.html'];

self.addEventListener('install', e => {
  e.waitUntil((async () => {
    const cache = await caches.open(CACHE);
    for (const u of CORE) {
      try { await cache.add(new Request(u, { cache: 'reload' })); } catch (err) {}
    }
    // 若本次没能下载到页面（弱网/离线），从上一版缓存继承，避免激活后离线直接失效
    try {
      const have = await cache.match('./index.html');
      if (!have) {
        const keys = await caches.keys();
        for (const k of keys) {
          if (!/^dreamtx-offline-/.test(k) || k === CACHE) continue;
          const old = await caches.open(k);
          const hit = (await old.match('./index.html')) || (await old.match('./'));
          if (hit) { await cache.put('./index.html', hit.clone()); break; }
        }
      }
    } catch (err) {}
  })());
  // 注意：这里故意不调用 self.skipWaiting()
});

self.addEventListener('activate', e => {
  e.waitUntil((async () => {
    let safeToClean = false;
    try {
      const cache = await caches.open(CACHE);
      safeToClean = !!(await cache.match('./index.html')) || !!(await cache.match('./'));
    } catch (err) {}
    if (!safeToClean) return;               // 新缓存还没内容，先别删旧缓存
    const keys = await caches.keys();
    await Promise.all(
      keys.filter(k => /^dreamtx-offline-/.test(k) && k !== CACHE).map(k => caches.delete(k))
    );
    // 注意：这里故意不调用 self.clients.claim()
  })());
});

async function matchIndex() {
  const cache = await caches.open(CACHE);
  let hit =
    (await cache.match('./index.html')) ||
    (await cache.match('./')) ||
    (await cache.match('index.html'));
  if (hit) return hit;
  // 新版缓存还没写成功时，临时借用旧版本缓存，保证离线仍能打开
  try {
    const keys = await caches.keys();
    for (const k of keys) {
      if (!/^dreamtx-offline-/.test(k) || k === CACHE) continue;
      const old = await caches.open(k);
      hit = (await old.match('./index.html')) || (await old.match('./'));
      if (hit) return hit;
    }
  } catch (err) {}
  return null;
}

self.addEventListener('message', e => {
  try {
    if (e.data && e.data.type === 'SKIP_WAITING') self.skipWaiting();
  } catch (err) {}
});

self.addEventListener('fetch', e => {
  const req = e.request;
  if (req.method !== 'GET') return;
  let url;
  try { url = new URL(req.url); } catch { return; }
  if (url.origin !== self.location.origin) return;

  const isIndex = /\/(index\.html)?$/.test(url.pathname);
  // 页面导航：先给缓存（秒开），同时后台拉取最新版本写回缓存，下次启动生效
  if (req.mode === 'navigate' && isIndex) {
    e.respondWith((async () => {
      const cache = await caches.open(CACHE);
      const cached = await matchIndex();

      const net = fetch(req, { cache: 'no-store' })
        .then(res => {
          if (res && res.ok) {
            try { cache.put('./index.html', res.clone()); } catch (err) {}
          }
          return res;
        })
        .catch(() => null);

      if (cached) {
        e.waitUntil(net);
        return cached;
      }
      const res = await net;
      if (res) return res;
      return new Response(
        '<!doctype html><meta charset="utf-8"><title>梦境传讯</title>' +
        '<body style="font-family:-apple-system,sans-serif;text-align:center;padding:48px;color:#6a5a7a">' +
        '🌙 当前离线，本地也还没有缓存。联网后打开一次即可离线使用。</body>',
        { headers: { 'Content-Type': 'text/html; charset=utf-8' } }
      );
    })());
    return;
  }

  // 静态资源：缓存优先 + 后台更新
  e.respondWith((async () => {
    const cache = await caches.open(CACHE);
    const hit = await cache.match(req);
    const net = fetch(req)
      .then(res => {
        if (res && res.ok) {
          try { cache.put(req, res.clone()); } catch (err) {}
        }
        return res;
      })
      .catch(() => null);
    if (hit) {
      e.waitUntil(net);
      return hit;
    }
    const res = await net;
    return res || Response.error();
  })());
});
