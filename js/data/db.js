/**
 * Accès au stockage local.
 *
 * IndexedDB en priorité ; repli sur localStorage (sans photos) si IndexedDB est
 * indisponible, puis sur la mémoire (rien n'est conservé, l'interface le signale).
 * Toutes les méthodes sont asynchrones : un adaptateur cloud pourra prendre le relais
 * plus tard sans changer le reste de l'application.
 */
(function (App) {
  'use strict';

  const DB_NAME = 'menus-famille';
  const DB_VERSION = 1;

  /** Stores et clé primaire de chacun. */
  const STORES = {
    meta: 'key',
    settings: 'key',
    dishes: 'id',
    ingredients: 'id',
    categories: 'id',
    weeks: 'id',
    shoppingLists: 'id',
    photos: 'id'
  };

  const promisify = (r) => new Promise((resolve, reject) => {
    r.onsuccess = () => resolve(r.result);
    r.onerror = () => reject(r.error);
  });

  const txDone = (tx) => new Promise((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error || new Error('Écriture refusée par le navigateur.'));
    tx.onabort = () => reject(tx.error || new Error('Écriture annulée (espace de stockage plein ?).'));
  });

  /* ---------- Adaptateur IndexedDB ---------- */
  function idbAdapter(db) {
    return {
      kind: 'indexeddb',
      async getAll(store) {
        const tx = db.transaction(store, 'readonly');
        return promisify(tx.objectStore(store).getAll());
      },
      async get(store, key) {
        const tx = db.transaction(store, 'readonly');
        return promisify(tx.objectStore(store).get(key));
      },
      /** writes = [[store, valeur], …] dans une seule transaction (tout ou rien). */
      async putMany(writes) {
        if (!writes.length) return;
        const names = [...new Set(writes.map((w) => w[0]))];
        const tx = db.transaction(names, 'readwrite');
        for (const [store, value] of writes) tx.objectStore(store).put(value);
        return txDone(tx);
      },
      async removeMany(deletes) {
        if (!deletes.length) return;
        const names = [...new Set(deletes.map((d) => d[0]))];
        const tx = db.transaction(names, 'readwrite');
        for (const [store, key] of deletes) tx.objectStore(store).delete(key);
        return txDone(tx);
      },
      /** Remplace le contenu des stores fournis : { store: [valeurs] }. */
      async replaceAll(data) {
        const names = Object.keys(data);
        const tx = db.transaction(names, 'readwrite');
        for (const name of names) {
          const os = tx.objectStore(name);
          os.clear();
          for (const value of data[name]) os.put(value);
        }
        return txDone(tx);
      }
    };
  }

  function openIDB() {
    return new Promise((resolve, reject) => {
      if (!('indexedDB' in window) || !window.indexedDB) { reject(new Error('IndexedDB absent')); return; }
      let settled = false;
      const timer = setTimeout(() => { if (!settled) { settled = true; reject(new Error('IndexedDB ne répond pas')); } }, 5000);
      let request;
      try { request = indexedDB.open(DB_NAME, DB_VERSION); } catch (e) { clearTimeout(timer); reject(e); return; }
      request.onupgradeneeded = () => {
        const db = request.result;
        for (const [name, keyPath] of Object.entries(STORES)) {
          if (!db.objectStoreNames.contains(name)) {
            const os = db.createObjectStore(name, { keyPath });
            if (name === 'weeks') os.createIndex('startDate', 'startDate');
          }
        }
      };
      request.onsuccess = () => { if (settled) return; settled = true; clearTimeout(timer); resolve(request.result); };
      request.onerror = () => { if (settled) return; settled = true; clearTimeout(timer); reject(request.error); };
      request.onblocked = () => { /* un autre onglet garde une ancienne version ouverte */ };
    });
  }

  /* ---------- Adaptateur localStorage (repli, sans photos) ---------- */
  function lsAdapter(storage, kind) {
    const keyOf = (store) => `${DB_NAME}:v${DB_VERSION}:${store}`;
    const read = (store) => { try { return JSON.parse(storage.getItem(keyOf(store)) || '{}'); } catch (e) { return {}; } };
    const write = (store, map) => storage.setItem(keyOf(store), JSON.stringify(map));
    return {
      kind,
      async getAll(store) { return Object.values(read(store)); },
      async get(store, key) { return read(store)[key]; },
      async putMany(writes) {
        const cache = {};
        for (const [store, value] of writes) {
          if (store === 'photos') throw new Error('Les photos nécessitent IndexedDB, indisponible ici.');
          cache[store] = cache[store] || read(store);
          cache[store][value[STORES[store]]] = value;
        }
        for (const [store, map] of Object.entries(cache)) write(store, map);
      },
      async removeMany(deletes) {
        const cache = {};
        for (const [store, key] of deletes) {
          cache[store] = cache[store] || read(store);
          delete cache[store][key];
        }
        for (const [store, map] of Object.entries(cache)) write(store, map);
      },
      async replaceAll(data) {
        for (const [store, values] of Object.entries(data)) {
          if (store === 'photos') continue;
          const map = {};
          for (const v of values) map[v[STORES[store]]] = v;
          write(store, map);
        }
      }
    };
  }

  function memoryStorage() {
    const m = new Map();
    return { getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, String(v)), removeItem: (k) => m.delete(k) };
  }

  let adapter = null;

  /** Ouvre le stockage et renvoie son type : 'indexeddb' | 'localstorage' | 'memory'. */
  async function open(options = {}) {
    if (options.adapter) { adapter = options.adapter; return adapter.kind; }
    try {
      adapter = idbAdapter(await openIDB());
    } catch (e) {
      try {
        const probe = `${DB_NAME}:probe`;
        window.localStorage.setItem(probe, '1');
        window.localStorage.removeItem(probe);
        adapter = lsAdapter(window.localStorage, 'localstorage');
      } catch (e2) {
        adapter = lsAdapter(memoryStorage(), 'memory');
      }
    }
    return adapter.kind;
  }

  const need = () => { if (!adapter) throw new Error('Stockage non initialisé.'); return adapter; };

  App.db = {
    STORES,
    open,
    memoryAdapter: () => lsAdapter(memoryStorage(), 'memory'),
    get kind() { return adapter ? adapter.kind : null; },
    getAll: (store) => need().getAll(store),
    get: (store, key) => need().get(store, key),
    putMany: (writes) => need().putMany(writes),
    put: (store, value) => need().putMany([[store, value]]),
    removeMany: (deletes) => need().removeMany(deletes),
    remove: (store, key) => need().removeMany([[store, key]]),
    replaceAll: (data) => need().replaceAll(data)
  };
})(window.App = window.App || {});
