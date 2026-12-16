// 每次更新網頁核心版面後，將版本號 +1（例如 v2 -> v3）即可通知已安裝用戶更新
const CACHE_VERSION = "tw-stock-pwa-v2";
const APP_SHELL_CACHE = `${CACHE_VERSION}-shell`;
const DATA_CACHE = `${CACHE_VERSION}-data`;
const CDN_CACHE = `${CACHE_VERSION}-cdn`;

const CORE_ASSETS = [
  "./",
  "./index.html",
  "./manifest.json",
  "./icon.svg"
];

// 安裝：預先快取核心 App Shell
self.addEventListener("install", (event) => {
  event.waitUntil(
    caches.open(APP_SHELL_CACHE).then((cache) => cache.addAll(CORE_ASSETS))
  );
});

// 啟用：清除舊版本快取並接管頁面
self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(
        keys
          .filter((k) => !k.startsWith(CACHE_VERSION))
          .map((k) => caches.delete(k))
      )
    ).then(() => self.clients.claim())
  );
});

// 接收頁面送出的立即套用新版本指令
self.addEventListener("message", (event) => {
  if (event.data && event.data.type === "SKIP_WAITING") {
    self.skipWaiting();
  }
});

// 攔截請求並套用分層快取策略
self.addEventListener("fetch", (event) => {
  const req = event.request;
  if (req.method !== "GET") return;

  const url = new URL(req.url);

  // 1. 盤後數據檔 (market_data.json)：網路優先，離線回傳最近一次快取
  if (url.pathname.endsWith("market_data.json")) {
    event.respondWith(
      fetch(req)
        .then((res) => {
          if (res && res.ok) {
            const clone = res.clone();
            caches.open(DATA_CACHE).then((cache) => cache.put("./data/market_data.json", clone));
          }
          return res;
        })
        .catch(() => caches.match("./data/market_data.json"))
    );
    return;
  }

  // 2. HTML 導覽與同源核心檔：網路優先（確保 GitHub 更新即時生效），離線回傳快取
  if (req.mode === "navigate" || url.origin === self.location.origin) {
    event.respondWith(
      fetch(req)
        .then((res) => {
          if (res && res.ok) {
            const clone = res.clone();
            caches.open(APP_SHELL_CACHE).then((cache) => cache.put(req, clone));
          }
          return res;
        })
        .catch(() => caches.match(req).then((cached) => cached || caches.match("./index.html")))
    );
    return;
  }

  // 3. 外部 CDN（Tailwind / Chart.js / Google Fonts）：Stale-While-Revalidate
  if (
    url.hostname.includes("cdn.tailwindcss.com") ||
    url.hostname.includes("cdn.jsdelivr.net") ||
    url.hostname.includes("fonts.googleapis.com") ||
    url.hostname.includes("fonts.gstatic.com")
  ) {
    event.respondWith(
      caches.open(CDN_CACHE).then((cache) =>
        cache.match(req).then((cached) => {
          const networkFetch = fetch(req)
            .then((res) => {
              if (res && (res.ok || res.type === "opaque")) {
                cache.put(req, res.clone());
              }
              return res;
            })
            .catch(() => cached);
          return cached || networkFetch;
        })
      )
    );
  }
});
