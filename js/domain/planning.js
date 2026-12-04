/**
 * Semaines et créneaux de repas.
 *
 * Une semaine est un document autonome : ses créneaux (slots), ses préparations
 * et les entrées de menu (entries) placées dans chaque créneau.
 * État d'un créneau : todo (à planifier) | planned (au moins un repas) | free (repas libre).
 *
 * Semaine type et configuration d'une semaine : pour chaque repas,
 *   false / 0 → libre, true → toute la famille, nombre → ce nombre de personnes (1 = repas solo).
 */
(function (App) {
  'use strict';

  const D = App.dates;
  const { uid } = App.ids;

  /** Semaine type par défaut : midi le week-end, soir tous les jours (exemple du cahier des charges). */
  function defaultTemplate() {
    const t = {};
    for (let wd = 0; wd < 7; wd++) t[wd] = { breakfast: false, lunch: wd === 0 || wd === 6, dinner: true };
    return t;
  }

  const GENERATOR_DEFAULTS = {
    minGapDays: 14,
    leftoverMaxDays: 2,
    favoriteBoost: 1.5,
    avoidSameCategoryInRow: true,
    weekdayDinnerMaxPrep: null
  };

  function defaultSettings(now) {
    return {
      key: 'settings',
      householdSize: 5,
      kidsCount: 0,
      autoKidsDish: true,
      exportStyle: 'simple',
      typesReview: null,
      shoppingWeekday: 6,
      weekStartWeekday: 6,
      breakfastEnabled: false,
      template: defaultTemplate(),
      generator: { ...GENERATOR_DEFAULTS },
      excludedIngredientIds: [],
      excludedCategoryIds: [],
      recurringItems: [],
      createdAt: now,
      updatedAt: now
    };
  }

  /** Nombre de personnes d'une valeur de semaine type (0 = libre). */
  function peopleOf(value, householdSize) {
    if (value === true) return householdSize;
    const n = Number(value);
    return Number.isInteger(n) && n > 0 ? n : 0;
  }

  /** Valeur suivante quand on touche une case : libre → famille → 1 personne → libre. */
  function nextPeople(n, householdSize) {
    if (!n) return householdSize;
    if (n === householdSize && householdSize > 1) return 1;
    return 0;
  }

  const endDate = (week) => D.addDays(week.startDate, 6);
  const containsDate = (week, iso) => iso >= week.startDate && iso <= endDate(week);
  const weekLabel = (week) => `Semaine du ${D.formatFR(week.startDate)}`;
  const weekDays = (week) => Array.from({ length: 7 }, (_, i) => D.addDays(week.startDate, i));
  const sortedSlots = (week) => [...week.slots].sort(D.compareSlot);

  /** Date de courses par défaut : dernier jour de courses jusqu'au début de semaine inclus. */
  function defaultShoppingDate(settings, startIso) {
    return D.prevWeekday(startIso, settings.shoppingWeekday);
  }

  function makeSlot(date, meal, state, people) {
    return { id: uid(), date, meal, state, freeLabel: '', people, locked: false, entries: [] };
  }

  /**
   * Construit une semaine à partir de la semaine type.
   * states (facultatif) : { 'AAAA-MM-JJ': { lunch: 5, dinner: 0, … } } pour surcharger.
   */
  function buildWeek(settings, startDate, shoppingDate, states, now) {
    const slots = [];
    const H = settings.householdSize;
    for (let i = 0; i < 7; i++) {
      const date = D.addDays(startDate, i);
      const tpl = (states && states[date]) || settings.template[D.weekday(date)] || {};
      for (const meal of D.MEALS) {
        const n = peopleOf(tpl[meal], H);
        if (meal === 'breakfast' && !settings.breakfastEnabled && !n) continue;
        slots.push(makeSlot(date, meal, n ? 'todo' : 'free', n || H));
      }
    }
    return {
      id: uid(),
      startDate,
      shoppingDate: shoppingDate || defaultShoppingDate(settings, startDate),
      status: 'active',
      slots,
      preparations: [],
      createdAt: now,
      updatedAt: now,
      deleted: false
    };
  }

  /** Vrai si la période [start, start+6] chevauche une semaine existante (autre que exceptId). */
  function overlaps(weeks, startDate, exceptId) {
    const end = D.addDays(startDate, 6);
    return weeks.find((w) => !w.deleted && w.id !== exceptId && !(end < w.startDate || startDate > endDate(w))) || null;
  }

  /** Début proposé pour une nouvelle semaine. */
  function suggestStart(settings, weeks, todayIso) {
    let start = D.nextWeekday(todayIso, settings.weekStartWeekday);
    const current = weeks.find((w) => !w.deleted && containsDate(w, todayIso));
    if (current && start <= endDate(current)) start = D.addDays(endDate(current), 1);
    let guard = 0;
    while (overlaps(weeks, start) && guard++ < 60) {
      const o = overlaps(weeks, start);
      start = D.addDays(endDate(o), 1);
    }
    return start;
  }

  function findSlot(weeks, slotId) {
    for (const week of weeks) {
      const slot = week.slots.find((s) => s.id === slotId);
      if (slot) return { week, slot };
    }
    return null;
  }

  /** Créneau précédent / suivant qui comporte un repas (ignore les repas libres). */
  function neighborMeal(chrono, slot, dir) {
    let i = chrono.indexOf(slot) + dir;
    while (i >= 0 && i < chrono.length) {
      if (chrono[i].state !== 'free') return chrono[i];
      i += dir;
    }
    return null;
  }

  App.planning = {
    GENERATOR_DEFAULTS, defaultTemplate, defaultSettings, peopleOf, nextPeople, endDate, containsDate, weekLabel, weekDays,
    sortedSlots, defaultShoppingDate, makeSlot, buildWeek, overlaps, suggestStart, findSlot, neighborMeal
  };
})(window.App = window.App || {});
