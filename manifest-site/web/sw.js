// CEVTUO MANIFEST — PWA Service Worker（离线缓存 app shell 与确定性内核）
// 策略：同源 GET 缓存优先；成功后更新缓存；离线回退 index.html。网络请求只缓存同源资源。
const CACHE = "cevtuo-manifest-m8-v1";
const ASSETS = [
  "./index.html", "./app.css", "./app.js", "./manifest.webmanifest",
  "./icons/icon-192.png", "./icons/icon-512.png",
  "../core/case.js", "../core/bid.js", "../core/prove.js", "../core/clear.js",
  "../core/prov.js", "../core/redteam.js", "../core/twins.js", "../core/dossier.js", "../core/i18n.js", "../core/caselaw.js",
  "../core/sha256.js", "../core/newcase.js", "../core/export.js",
];
self.addEventListener("install", (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(ASSETS)).then(() => self.skipWaiting()));
});
self.addEventListener("activate", (e) => {
  e.waitUntil(caches.keys().then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k)))).then(() => self.clients.claim()));
});
self.addEventListener("message", (e) => { if (e.data === "SKIP_WAITING") self.skipWaiting(); });
self.addEventListener("fetch", (e) => {
  const req = e.request;
  if (req.method !== "GET") return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;
  e.respondWith(
    caches.match(req).then((hit) => hit || fetch(req).then((res) => {
      if (res && res.ok) { const copy = res.clone(); caches.open(CACHE).then((c) => c.put(req, copy)); }
      return res;
    }).catch(() => (req.mode === "navigate" ? caches.match("./index.html") : undefined)))
  );
});
