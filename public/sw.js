/* 配色方案 · Service Worker
 * 策略：静态资源 cache-first（离线可打开、可浏览色库）；GitHub API 不缓存。
 */
// 每次发布必须递增版本号：SW 脚本字节变化才会触发 install，
// 而 install 会用新版本资源重建缓存、activate 会清理旧缓存。
// 只换产物不换这里，老用户会一直命中旧 index.html（cache-first）。
const CACHE_NAME = 'color-scheme-v2';
const BASE = '/color-scheme-site/';

const PRECACHE_URLS = [
  BASE,
  BASE + 'index.html',
  BASE + 'manifest.json',
  BASE + 'icons/icon-180x180.png',
  BASE + 'icons/icon-192x192.png',
  BASE + 'icons/icon-512x512.png',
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
      .then(() => self.clients.claim()),
  );
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;

  const url = new URL(req.url);

  // GitHub API 一律走网络，不缓存（避免缓存到含令牌的请求/响应）
  if (url.hostname === 'api.github.com') return;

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
        .catch(() =>
          // 离线且未缓存 → 回退到首页（导航请求）
          req.mode === 'navigate'
            ? caches.match(BASE + 'index.html').then((r) => r || Response.error())
            : Response.error(),
        );
    }),
  );
});
