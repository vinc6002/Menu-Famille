/**
 * Sauvegarde et restauration JSON.
 *
 * Format : { app, schemaVersion, exportedAt, data: { settings, dishes, ingredients,
 *            categories, weeks, shoppingLists }, photos?: [{ id, type, dataUrl }] }
 */
(function (App) {
  'use strict';

  const APP_ID = 'menus-famille';
  const COLLECTIONS = ['dishes', 'ingredients', 'categories', 'weeks', 'shoppingLists'];

  function buildExport(data, photos) {
    const out = {
      app: APP_ID,
      schemaVersion: App.migrations.CURRENT_VERSION,
      exportedAt: App.dates.nowISO(),
      data: App.ids.clone(data)
    };
    if (photos && photos.length) out.photos = photos;
    return out;
  }

  const isObj = (x) => x && typeof x === 'object' && !Array.isArray(x);

  /**
   * Vérifie un fichier de sauvegarde. Renvoie { ok, errors, summary, version }.
   */
  function validate(obj) {
    const errors = [];
    if (!isObj(obj)) return { ok: false, errors: ['Le fichier ne contient pas un objet JSON.'] };
    if (obj.app !== APP_ID) errors.push('Ce fichier ne vient pas de cette application.');
    const version = Number(obj.schemaVersion);
    if (!Number.isInteger(version) || version < 1) errors.push('Version du format absente ou invalide.');
    else if (version > App.migrations.CURRENT_VERSION) errors.push(`Format ${version} plus récent que l'application (${App.migrations.CURRENT_VERSION}) : mets-la à jour.`);
    const data = obj.data;
    if (!isObj(data)) errors.push('Section « data » absente.');
    else {
      if (!isObj(data.settings)) errors.push('Préférences absentes.');
      for (const c of COLLECTIONS) {
        if (!Array.isArray(data[c])) errors.push(`Collection « ${c} » absente ou invalide.`);
      }
      if (!errors.length) {
        data.dishes.forEach((d, i) => {
          if (!d || typeof d.id !== 'string' || typeof d.name !== 'string' || !Array.isArray(d.ingredients)) errors.push(`Plat n° ${i + 1} invalide.`);
        });
        data.weeks.forEach((w, i) => {
          if (!w || typeof w.id !== 'string' || !App.dates.isISO(w.startDate) || !Array.isArray(w.slots) || !Array.isArray(w.preparations)) errors.push(`Semaine n° ${i + 1} invalide.`);
        });
        data.ingredients.forEach((g, i) => {
          if (!g || typeof g.id !== 'string' || typeof g.name !== 'string') errors.push(`Ingrédient n° ${i + 1} invalide.`);
        });
      }
    }
    const summary = errors.length ? null : {
      dishes: data.dishes.filter((d) => !d.deleted).length,
      weeks: data.weeks.filter((w) => !w.deleted).length,
      ingredients: data.ingredients.filter((g) => !g.deleted).length,
      photos: Array.isArray(obj.photos) ? obj.photos.length : 0,
      exportedAt: obj.exportedAt || null
    };
    return { ok: errors.length === 0, errors: errors.slice(0, 8), summary, version };
  }

  /** Fusion par identifiant : la version la plus récente (updatedAt) l'emporte. */
  function mergeData(current, incoming) {
    const out = { settings: newer(current.settings, incoming.settings) };
    for (const c of COLLECTIONS) {
      const map = new Map();
      const keyOf = (x) => x.id;
      for (const x of current[c] || []) map.set(keyOf(x), x);
      for (const x of incoming[c] || []) {
        const prev = map.get(keyOf(x));
        map.set(keyOf(x), prev ? newer(prev, x) : x);
      }
      out[c] = [...map.values()];
    }
    return out;
  }

  function newer(a, b) {
    if (!a) return b;
    if (!b) return a;
    return String(b.updatedAt || '') > String(a.updatedAt || '') ? b : a;
  }

  function blobToDataUrl(blob) {
    return new Promise((resolve, reject) => {
      const r = new FileReader();
      r.onload = () => resolve(r.result);
      r.onerror = () => reject(r.error);
      r.readAsDataURL(blob);
    });
  }

  function dataUrlToBlob(dataUrl) {
    const [head, body] = String(dataUrl).split(',');
    const mime = (/data:([^;]+)/.exec(head) || [])[1] || 'application/octet-stream';
    const bin = atob(body || '');
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    return new Blob([bytes], { type: mime });
  }

  App.backup = { APP_ID, COLLECTIONS, buildExport, validate, mergeData, blobToDataUrl, dataUrlToBlob };
})(window.App = window.App || {});
