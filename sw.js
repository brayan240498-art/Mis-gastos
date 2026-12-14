// ==========================================================
// sw.js — service worker: la app funciona sin internet
// IMPORTANTE: sube VERSION cada vez que publiques cambios,
// así el iPhone descarga los archivos nuevos.
// ==========================================================
const VERSION = 'v1.1.1';
const CACHE = `mis-gastos-${VERSION}`;

const ARCHIVOS = [
  './',
  './index.html',
  './styles.css',
  './app.js',
  './db.js',
  './charts.js',
  './util.js',
  './manifest.webmanifest',
  './icons/icon-180.png',
  './icons/icon-192.png',
  './icons/icon-512.png',
];
const CHART_JS = 'https://cdn.jsdelivr.net/npm/chart.js@4.5.1/dist/chart.umd.min.js';

self.addEventListener('install', (event) => {
  event.waitUntil((async () => {
    const cache = await caches.open(CACHE);
    // cache: 'reload' evita que se guarden copias viejas del caché HTTP
    await cache.addAll(ARCHIVOS.map((url) => new Request(url, { cache: 'reload' })));
    try {
      const res = await fetch(CHART_JS, { mode: 'cors' });
      if (res.ok) await cache.put(CHART_JS, res);
    } catch (err) {
      // Sin internet en la instalación: se guardará la próxima vez que cargue
      console.warn('No se pudo guardar Chart.js en caché', err);
    }
    await self.skipWaiting();
  })());
});

self.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    const claves = await caches.keys();
    await Promise.all(claves.filter((k) => k.startsWith('mis-gastos-') && k !== CACHE).map((k) => caches.delete(k)));
    await self.clients.claim();
  })());
});

// Estrategia: primero caché, luego red (y se guarda lo nuevo)
self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  const mismoOrigen = url.origin === self.location.origin;
  if (!mismoOrigen && req.url !== CHART_JS) return;

  event.respondWith((async () => {
    const cache = await caches.open(CACHE);
    if (req.mode === 'navigate') {
      const shell = await cache.match('./index.html');
      if (shell) return shell;
    }
    const enCache = await cache.match(req, { ignoreSearch: true });
    if (enCache) return enCache;
    try {
      const res = await fetch(req);
      if (res.ok && (mismoOrigen || res.type === 'cors')) cache.put(req, res.clone());
      return res;
    } catch (err) {
      if (req.mode === 'navigate') {
        const shell = await cache.match('./index.html');
        if (shell) return shell;
      }
      throw err;
    }
  })());
});
