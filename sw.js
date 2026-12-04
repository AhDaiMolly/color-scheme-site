/* 配色方案 · Service Worker
 * 策略：静态资源 cache-first（离线可打开、可浏览色库）；GitHub API 不缓存。
 *
 * ⚠️ 每次发布必须递增 CACHE_NAME（v8 → v9 …）：
 * SW 脚本字节变化才会触发 install；install 用新版本资源重建缓存，
 * activate 清理旧缓存。只换产物不换这里，老用户会一直命中旧 index.html。
 *
 * 更新加固（本次新增）
 * -------------------
 * 1. install 阶段 skipWaiting()：不等所有旧页面关闭就接管，避免「添加到主屏幕」
 *    的 PWA 长期不更新（iOS 上已打开的 PWA 可能几周不重新加载）。
 * 2. activate 阶段 clients.claim() 后，主动通知所有受控页面「有新版本」，
 *    由页面的 controllerchange 监听自己刷新一次（见 src/main.tsx）。
 *    这里不做 client.navigate()：它会把用户正在编辑的方案页强制重载，
 *    可能丢掉未保存内容；交给页面在安全时机刷新更稳妥。
 * 3. 导航请求（index.html）走 network-first：即使缓存里有旧 index，
 *    只要在线就优先拿新版本 —— 叠加上 gh-pages CDN 的 10 分钟缓存，
 *    最坏 10 分钟内一定能自愈。
 */
const CACHE_NAME = 'color-scheme-v10';
const BASE = '/color-scheme-site/';
const VERSION_MESSAGE = 'color-scheme:update';

const PRECACHE_URLS = [
  BASE,
  BASE + 'index.html',
  BASE + 'manifest.json',
  BASE + 'icons/icon-180x180.png',
  BASE + 'icons/icon-192x192.png',
  BASE + 'icons/icon-512x512.png',
  BASE + 'icons/icon-512x512-maskable.png',
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches
      .open(CACHE_NAME)
      .then((cache) => cache.addAll(PRECACHE_URLS).catch(() => undefined))
      .then(() => self.skipWaiting()),
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(keys.filter((k) => k !== CACHE_NAME).map((k) => caches.delete(k))),
      )
      .then(() => self.clients.claim())
      .then(() =>
        // 通知所有受控页面：SW 已升级到新版本，可以自行刷新拿新产物
        self.clients
          .matchAll({ type: 'window', includeUncontrolled: true })
          .then((clients) =>
            clients.forEach((client) => {
              try {
                client.postMessage({ type: VERSION_MESSAGE, version: CACHE_NAME });
              } catch {
                /* 页面已关闭 */
              }
            }),
          ),
      ),
  );
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;

  const url = new URL(req.url);

  // GitHub API 一律走网络，不缓存（避免缓存到含令牌的请求/响应）
  if (url.hostname === 'api.github.com') return;

  // 导航请求（HTML）network-first：在线时总是先拿新的 index.html，
  // 避免「缓存命中旧 index → 引用旧 bundle hash → 永远旧版」；
  // 离线时回退到缓存里的 index.html，仍然可打开。
  if (req.mode === 'navigate') {
    event.respondWith(
      fetch(req)
        .then((res) => {
          if (res && res.ok) {
            const copy = res.clone();
            caches.open(CACHE_NAME).then((cache) => cache.put(BASE + 'index.html', copy));
          }
          return res;
        })
        .catch(() =>
          caches
            .match(BASE + 'index.html')
            .then((r) => r || caches.match(BASE))
            .then((r) => r || Response.error()),
        ),
    );
    return;
  }

  event.respondWith(
    caches.match(req).then((cached) => {
      if (cached) return cached;
      return fetch(req)
        .then((res) => {
          // 同源静态资源写入缓存
          if (res && res.ok && url.origin === self.location.origin) {
            const copy = res.clone();
            caches.open(CACHE_NAME).then((cache) => cache.put(req, copy));
          }
          return res;
        })
        .catch(() => Response.error()),
    );
  );
});

// 允许页面主动询问/触发更新（设置页「强制检查更新」按钮）
self.addEventListener('message', (event) => {
  const data = event.data || {};
  if (data.type === 'color-scheme:skip-waiting') {
    void self.skipWaiting();
  }
  if (data.type === 'color-scheme:query-version' && event.source) {
    event.source.postMessage({ type: 'color-scheme:version', version: CACHE_NAME });
  }
});
