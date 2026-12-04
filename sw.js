/**
 * Service worker : met l'application en cache pour un fonctionnement hors ligne.
 * Actif uniquement en HTTPS (ou sur localhost). Les données, elles, restent dans IndexedDB.
 * Changer CACHE à chaque mise à jour des fichiers.
 */
const CACHE = 'menus-famille-v1.1.0';
const V = '?v=1.1.0';

const ASSETS = [
  'css/base.css', 'css/layout.css', 'css/components.css', 'css/pages.css', 'css/print.css',
  'js/utils/dates.js', 'js/utils/ids.js', 'js/utils/format.js', 'js/utils/dom.js',
  'js/domain/units.js', 'js/domain/catalog.js', 'js/domain/dishes.js', 'js/domain/planning.js',
  'js/domain/preparations.js', 'js/domain/generator.js', 'js/domain/shopping.js',
  'js/data/db.js', 'js/data/migrations.js', 'js/data/repositories.js', 'js/data/backup.js', 'js/data/samples.js',
  'js/store.js',
  'js/export/text-export.js', 'js/export/print-export.js',
  'js/ui/icons.js', 'js/ui/components/dialog.js', 'js/ui/components/ingredient-lines.js',
  'js/ui/components/pickers.js', 'js/ui/common.js', 'js/ui/week-actions.js',
  'js/ui/views/dashboard.js', 'js/ui/views/menus.js', 'js/ui/views/dishes.js',
  'js/ui/views/dish-form.js', 'js/ui/views/shopping.js', 'js/ui/views/settings.js',
  'js/router.js', 'js/app.js'
];

const FILES = [
  './',
  'index.html',
  'manifest.webmanifest',
  ...ASSETS.map((f) => f + V),
  'assets/icons/icon.svg', 'assets/icons/icon-192.png', 'assets/icons/icon-512.png', 'assets/icons/icon-maskable-512.png'
];

self.addEventListener('install', (event) => {
  event.waitUntil(caches.open(CACHE).then((cache) => cache.addAll(FILES)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

/*
 * Réseau d'abord (pour recevoir les mises à jour), cache en secours hors ligne.
 * La page elle-même est revalidée auprès du serveur à chaque ouverture.
 */
self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET' || new URL(req.url).origin !== self.location.origin) return;
  const network = req.mode === 'navigate' ? fetch(req, { cache: 'no-cache' }) : fetch(req);
  event.respondWith(
    network
      .then((res) => {
        if (res && res.ok) {
          const copy = res.clone();
          caches.open(CACHE).then((cache) => cache.put(req, copy));
        }
        return res;
      })
      .catch(() => caches.match(req)
        .then((hit) => hit || caches.match(req, { ignoreSearch: true }))
        .then((hit) => hit || caches.match('index.html')))
  );
});
