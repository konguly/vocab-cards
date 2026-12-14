// Offline cache. Bump VERSION whenever app files or data change.
const VERSION = 'v54-2026-12-14';
// 自然發音查詢（同網域 /phonics/）的拆字表與音素錄音：放在自己的快取，換版本時不用重新下載
const PHON_CACHE = 'phonics-ext';
const SHELL = ['./', 'index.html', 'app.css', 'app.js', 'phon.js', 'manifest.webmanifest', 'data/banks.json',
  'icons/icon-192.png', 'icons/icon-512.png', 'icons/apple-touch-icon.png'];

self.addEventListener('install', e => {
  // cache: 'reload' skips the browser's HTTP cache so a new version never mixes with old files
  e.waitUntil(caches.open(VERSION)
    .then(c => c.addAll(SHELL.map(u => new Request(u, { cache: 'reload' }))))
    .then(() => self.skipWaiting()));
});

self.addEventListener('activate', e => {
  e.waitUntil(caches.keys().then(keys => Promise.all(keys.filter(k => k !== VERSION && k !== PHON_CACHE).map(k => caches.delete(k))))
    .then(() => self.clients.claim()));
});

self.addEventListener('fetch', e => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET' || url.origin !== location.origin) return; // online dictionary lookups go straight to network
  if (url.pathname.includes('/phonics/')) {
    e.respondWith(caches.open(PHON_CACHE).then(async cache => {
      if (url.pathname.includes('/audio/')) {
        // 錄音：網址帶版本號，有存就直接用；新版本進來時刪掉同一個檔的舊版本
        const hit = await cache.match(e.request);
        if (hit) return hit;
        const r = await fetch(e.request);
        if (r.ok) {
          const path = url.pathname;
          for (const k of await cache.keys()) if (new URL(k.url).pathname === path && k.url !== e.request.url) cache.delete(k);
          cache.put(e.request, r.clone());
        }
        return r;
      }
      // 拆字表、版本設定：先上網拿最新的（沒變只回 304），離線才用存下來的
      try {
        const r = await fetch(e.request);
        if (r.ok) cache.put(url.href, r.clone());
        return r;
      } catch (err) {
        return (await cache.match(url.href)) || Response.error();
      }
    }));
    return;
  }
  const isData = url.pathname.includes('/data/') && !url.pathname.endsWith('/banks.json');
  e.respondWith(caches.open(VERSION).then(async cache => {
    if (isData) {
      // word-bank pieces never change within a version: cache first
      const hit = await cache.match(e.request);
      if (hit) return hit;
      const r = await fetch(e.request);
      if (r.ok) cache.put(e.request, r.clone());
      return r;
    }
    // app files: network first (always the newest version), cache when offline
    try {
      const r = await fetch(e.request, { cache: 'no-cache' });
      if (r.ok) cache.put(e.request, r.clone());
      return r;
    } catch (err) {
      return (await cache.match(e.request)) || (await cache.match('index.html')) || Response.error();
    }
  }));
});
