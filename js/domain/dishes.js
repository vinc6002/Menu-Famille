/**
 * Plats de la bibliothèque : création, validation, copie figée.
 *
 * servings          = personnes nourries par UN repas de cette préparation
 * servicesPerBatch  = repas obtenus par préparation (1 = pas de restes)
 * Les quantités des ingrédients sont celles de la préparation ENTIÈRE.
 */
(function (App) {
  'use strict';

  const { uid } = App.ids;

  function newDish(settings, now) {
    return {
      id: uid(),
      name: '',
      categoryId: App.catalog.CAT_AUTRE,
      tags: [],
      description: '',
      prepTimeMin: null,
      photoId: null,
      servings: (settings && settings.householdSize) || 4,
      servicesPerBatch: 1,
      meals: ['lunch', 'dinner'],
      ingredients: [],
      favorite: false,
      avoidUntil: null,
      targetEveryDays: null,
      archived: false,
      deleted: false,
      createdAt: now,
      updatedAt: now
    };
  }

  const isActive = (d) => !!d && !d.archived && !d.deleted;

  /**
   * Valide les données du formulaire de plat.
   * form.ingredients = [{ name, qty, unit }] (noms libres, résolus ensuite dans le catalogue)
   * Renvoie un objet { champ: message } vide si tout est correct.
   */
  function validateForm(form) {
    const errors = {};
    const name = App.format.cleanText(form.name, 200);
    if (!name) errors.name = 'Donne un nom au plat.';
    else if (name.length > 80) errors.name = 'Le nom ne doit pas dépasser 80 caractères.';

    const servings = Number(form.servings);
    if (!Number.isInteger(servings) || servings < 1 || servings > 50) errors.servings = 'Indique un nombre de personnes entre 1 et 50.';

    const services = Number(form.servicesPerBatch);
    if (!Number.isInteger(services) || services < 1 || services > 10) errors.servicesPerBatch = 'Indique un nombre de repas entre 1 et 10.';

    if (!form.meals || form.meals.length === 0) errors.meals = 'Coche au moins un repas (midi, soir…).';

    if (form.prepTimeMin !== '' && form.prepTimeMin != null) {
      const t = Number(form.prepTimeMin);
      if (!Number.isInteger(t) || t < 1 || t > 1440) errors.prepTimeMin = 'Le temps de préparation est un nombre de minutes (1 à 1440).';
    }

    const seen = new Map();
    (form.ingredients || []).forEach((line, i) => {
      const n = App.format.cleanText(line.name, 200);
      if (!n) { errors[`ing-${i}-name`] = 'Nom de l’ingrédient manquant.'; return; }
      if (n.length > 80) errors[`ing-${i}-name`] = '80 caractères au maximum.';
      const q = App.units.parseQty(line.qty);
      if (!(q > 0)) errors[`ing-${i}-qty`] = 'La quantité doit être un nombre positif.';
      else if (q > 100000) errors[`ing-${i}-qty`] = 'Quantité trop grande.';
      if (!App.units.isUnit(line.unit)) errors[`ing-${i}-unit`] = 'Choisis une unité.';
      const key = `${App.format.normalizeName(n)}|${App.units.dimOf(line.unit)}`;
      if (seen.has(key)) errors[`ing-${i}-name`] = `« ${n} » figure déjà à la ligne ${seen.get(key) + 1}.`;
      else seen.set(key, i);
    });
    return errors;
  }

  function capacity(dish, factor = 1) { return dish.servings * dish.servicesPerBatch * factor; }

  /** "2 repas (dont 1 de restes)" */
  function servicesLabel(dish) {
    const n = dish.servicesPerBatch;
    if (n <= 1) return '1 repas';
    return `${n} repas (dont ${n - 1} de restes)`;
  }

  /** Copie figée utilisée par les semaines archivées. */
  function snapshot(dish) {
    return {
      name: dish.name,
      categoryId: dish.categoryId,
      servings: dish.servings,
      servicesPerBatch: dish.servicesPerBatch,
      ingredients: dish.ingredients.map((l) => ({ ...l }))
    };
  }

  function duplicate(dish, now) {
    return {
      ...App.ids.clone(dish),
      id: uid(),
      name: `${dish.name} (copie)`.slice(0, 80),
      favorite: false,
      photoId: dish.photoId,
      archived: false,
      createdAt: now,
      updatedAt: now
    };
  }

  App.dishes = { newDish, isActive, validateForm, capacity, servicesLabel, snapshot, duplicate };
})(window.App = window.App || {});
