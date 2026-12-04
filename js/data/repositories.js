/**
 * Repositories : lecture et écriture des collections métier.
 * Seule couche qui connaît les noms des stores.
 */
(function (App) {
  'use strict';

  const db = App.db;

  /** Charge toutes les données en mémoire (quelques centaines de Ko pour une famille). */
  async function loadAll() {
    const [metaList, settingsList, dishes, ingredients, categories, weeks, shoppingLists] = await Promise.all([
      db.getAll('meta'), db.getAll('settings'), db.getAll('dishes'), db.getAll('ingredients'),
      db.getAll('categories'), db.getAll('weeks'), db.getAll('shoppingLists')
    ]);
    const meta = {};
    for (const m of metaList) meta[m.key] = m;
    return {
      meta,
      settings: settingsList.find((s) => s.key === 'settings') || null,
      dishes, ingredients, categories, weeks, shoppingLists
    };
  }

  /** Écrit un jeu complet de données (import, migration, réinitialisation). */
  async function replaceAll(data, meta) {
    await db.replaceAll({
      settings: data.settings ? [data.settings] : [],
      dishes: data.dishes || [],
      ingredients: data.ingredients || [],
      categories: data.categories || [],
      weeks: data.weeks || [],
      shoppingLists: data.shoppingLists || [],
      meta: Object.values(meta || {})
    });
  }

  async function savePhoto(id, blob) { await db.put('photos', { id, blob, type: blob.type, createdAt: App.dates.nowISO() }); }
  async function getPhoto(id) { const p = await db.get('photos', id); return p ? p.blob : null; }
  async function allPhotos() { return db.kind === 'indexeddb' ? db.getAll('photos') : []; }

  App.repo = {
    loadAll,
    replaceAll,
    putMany: (writes) => db.putMany(writes),
    put: (store, value) => db.put(store, value),
    removeMany: (deletes) => db.removeMany(deletes),
    remove: (store, key) => db.remove(store, key),
    get: (store, key) => db.get(store, key),
    savePhoto,
    getPhoto,
    allPhotos,
    deletePhoto: (id) => db.remove('photos', id),
    replacePhotos: (photos) => db.replaceAll({ photos })
  };
})(window.App = window.App || {});
