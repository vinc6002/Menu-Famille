/**
 * Versions du format de données.
 *
 * CURRENT_VERSION augmente à chaque changement de structure. Pour chaque nouvelle
 * version N, ajouter MIGRATIONS[N] = (data) => data transformée de N-1 vers N.
 * La chaîne s'exécute à l'ouverture de l'application (après une copie de sécurité)
 * et à l'import d'une ancienne sauvegarde JSON.
 *
 * data = { settings, dishes[], ingredients[], categories[], weeks[], shoppingLists[] }
 */
(function (App) {
  'use strict';

  const CURRENT_VERSION = 1;

  const MIGRATIONS = {
    // Exemple pour la future version 2 :
    // 2: (data) => { data.dishes.forEach((d) => { d.tags = d.tags || []; }); return data; }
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
