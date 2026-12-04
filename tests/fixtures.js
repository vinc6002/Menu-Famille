/**
 * Jeux de données de test : un « monde » en mémoire, sans stockage.
 */
(function (App) {
  'use strict';

  const NOW = '2026-12-01T10:00:00.000Z';

  /** Crée un monde : préférences, catalogue, plats, semaines. */
  function world(settingsPatch) {
    const settings = App.planning.defaultSettings(NOW);
    Object.assign(settings, settingsPatch || {});
    const w = { settings, ingredients: {}, dishes: {}, weeks: [] };

    w.ing = (name, unit = 'g') => {
      const found = App.catalog.findIngredient(Object.values(w.ingredients), name);
      if (found) return found;
      const ing = App.catalog.makeIngredient(name, unit, NOW);
      w.ingredients[ing.id] = ing;
      return ing;
    };

    /** opts : { servings, services, category, meals, favorite, kind, kids, solo, lines: [[nom, qté, unité]] } */
    w.dish = (name, opts = {}) => {
      const d = App.dishes.newDish(settings, NOW);
      d.name = name;
      d.servings = opts.servings || 5;
      d.servicesPerBatch = opts.services || 1;
      d.categoryId = opts.category || 'cat-autre';
      d.meals = opts.meals || ['lunch', 'dinner'];
      d.favorite = !!opts.favorite;
      d.avoidUntil = opts.avoidUntil || null;
      d.kind = opts.kind || 'full';
      d.kids = opts.kids || 'ok';
      d.solo = !!opts.solo;
      d.ingredients = (opts.lines || []).map(([n, q, u]) => ({ ingredientId: w.ing(n, u).id, qty: q, unit: u }));
      w.dishes[d.id] = d;
      return d;
    };

    w.carbonara = () => w.dish('Pâtes carbonara', {
      servings: 5, services: 2, category: 'cat-pates', favorite: true,
      lines: [['Pâtes', 500, 'g'], ['Lardons', 300, 'g'], ['Crème fraîche', 40, 'cl'], ['Œufs', 3, 'u'], ['Parmesan', 100, 'g']]
    });

    w.pouletRiz = () => w.dish('Poulet et riz', {
      servings: 5, services: 1, category: 'cat-viande',
      lines: [['Poulet', 800, 'g'], ['Riz', 400, 'g'], ['Crème fraîche', 20, 'cl']]
    });

    /** Semaine (samedi 05/12/2026 par défaut) ; states facultatif. */
    w.week = (start = '2026-12-05', states) => {
      const wk = App.planning.buildWeek(settings, start, null, states, NOW);
      w.weeks.push(wk);
      return wk;
    };

    w.slot = (week, date, meal) => week.slots.find((s) => s.date === date && s.meal === meal);

    /** Ajoute une préparation d'un plat sur un créneau (comme le store). */
    w.cook = (week, date, meal, dish, factor) => {
      const slot = w.slot(week, date, meal);
      slot.state = 'todo';
      const prep = { id: App.ids.uid(), dishId: dish.id, factor: factor || slot.people / dish.servings, snapshot: null };
      week.preparations.push(prep);
      slot.entries.push({ id: App.ids.uid(), kind: 'prep', prepId: prep.id });
      App.prep.normalize(w.weeks);
      return prep;
    };

    /** Sert des restes d'une préparation sur un créneau. */
    w.leftover = (week, date, meal, prep) => {
      const slot = w.slot(week, date, meal);
      slot.state = 'todo';
      const entry = { id: App.ids.uid(), kind: 'prep', prepId: prep.id };
      slot.entries.push(entry);
      App.prep.normalize(w.weeks);
      return entry;
    };

    w.shopping = (week) => App.shopping.compute({ week, weeks: w.weeks, dishesById: w.dishes, ingredientsById: w.ingredients, settings });
    w.row = (rows, name) => rows.find((r) => r.name === name);
    w.generate = (week, opts = {}) => {
      const res = App.generator.generate({ weeks: w.weeks, weekId: week.id, dishesById: w.dishes, settings, seed: opts.seed ?? 42, mode: opts.mode, slotIds: opts.slotIds });
      w.weeks = res.weeks;
      return { week: res.weeks.find((x) => x.id === week.id), report: res.report };
    };
    return w;
  }

  /** Tous les états « à prévoir » du samedi au vendredi (midi et soir). */
  function allMeals(start) {
    const out = {};
    for (let i = 0; i < 7; i++) out[App.dates.addDays(start, i)] = { lunch: true, dinner: true };
    return out;
  }

  window.fixtures = { world, allMeals, NOW };
})(window.App = window.App || {});
