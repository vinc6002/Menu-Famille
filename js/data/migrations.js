/**
 * Versions du format de données.
 *
 * CURRENT_VERSION augmente à chaque changement de structure. Pour chaque nouvelle
 * version N, ajouter MIGRATIONS[N] = (data) => data transformée de N-1 vers N.
 * La chaîne s'exécute à l'ouverture de l'application (après une copie de sécurité)
 * et à l'import d'une ancienne sauvegarde JSON.
 *
 * Règle : une migration ajoute ou complète, elle ne supprime jamais de données.
 *
 * data = { settings, dishes[], ingredients[], categories[], weeks[], shoppingLists[] }
 */
(function (App) {
  'use strict';

  const CURRENT_VERSION = 2;

  const MIGRATIONS = {
    /**
     * v2 : types de plat (complet / à accompagner / accompagnement), repas solo,
     * plats des petits, export simple. Le type est déduit de la catégorie ;
     * l'application propose ensuite de le vérifier plat par plat.
     */
    2: (data) => {
      const dishes = Array.isArray(data.dishes) ? data.dishes : [];
      const ingNames = new Map((Array.isArray(data.ingredients) ? data.ingredients : []).filter(Boolean).map((i) => [i.id, i.name]));
      for (const d of dishes) {
        if (!d || typeof d !== 'object') continue;
        if (!App.dishes.isKind(d.kind)) d.kind = App.catalog.inferKind(d.categoryId, d, (id) => ingNames.get(id));
        if (typeof d.solo !== 'boolean') d.solo = false;
        if (!App.dishes.isKids(d.kids)) d.kids = 'ok';
      }
      const s = data.settings && typeof data.settings === 'object' ? data.settings : {};
      if (!Number.isInteger(s.kidsCount)) s.kidsCount = 0;
      if (typeof s.autoKidsDish !== 'boolean') s.autoKidsDish = true;
      if (s.exportStyle !== 'simple' && s.exportStyle !== 'detailed') s.exportStyle = 'simple';
      // Des plats existent déjà : proposer de les classer (type, petits, repas solo).
      const existing = dishes.some((d) => d && !d.deleted && !d.archived);
      if (s.typesReview == null) s.typesReview = existing ? 'pending' : null;
      data.settings = s;
      return data;
    }
  };

  function migrate(data, fromVersion, toVersion = CURRENT_VERSION, table = MIGRATIONS) {
    const from = Number(fromVersion) || 1;
    if (from > toVersion) {
      throw new Error(`Ces données viennent d'une version plus récente de l'application (format ${from}, attendu ${toVersion}). Mets l'application à jour.`);
    }
    let out = App.ids.clone(data);
    for (let v = from + 1; v <= toVersion; v++) {
      const step = table[v];
      if (typeof step !== 'function') throw new Error(`Migration vers le format ${v} introuvable.`);
      out = step(out);
    }
    return out;
  }

  App.migrations = { CURRENT_VERSION, MIGRATIONS, migrate };
})(window.App = window.App || {});
