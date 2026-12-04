/**
 * Dates au format interne AAAA-MM-JJ (chaînes), affichage JJ/MM/AAAA.
 * Tous les calculs passent par Date.UTC pour éviter les décalages de fuseau
 * et de passage à l'heure d'été.
 */
(function (App) {
  'use strict';

  const DAY_NAMES = ['dimanche', 'lundi', 'mardi', 'mercredi', 'jeudi', 'vendredi', 'samedi'];
  const DAY_SHORT = ['dim.', 'lun.', 'mar.', 'mer.', 'jeu.', 'ven.', 'sam.'];
  const MEALS = ['breakfast', 'lunch', 'dinner'];
  const MEAL_LABELS = { breakfast: 'Petit-déjeuner', lunch: 'Midi', dinner: 'Soir' };
  const MEAL_SHORT = { breakfast: 'p.-déj.', lunch: 'midi', dinner: 'soir' };
  const DAY_MS = 86400000;

  const pad = (n) => String(n).padStart(2, '0');

  function parts(iso) {
    const [y, m, d] = String(iso).split('-').map(Number);
    return { y, m, d };
  }

  function toUTC(iso) {
    const { y, m, d } = parts(iso);
    return Date.UTC(y, m - 1, d);
  }

  function fromUTC(ms) {
    const dt = new Date(ms);
    return `${dt.getUTCFullYear()}-${pad(dt.getUTCMonth() + 1)}-${pad(dt.getUTCDate())}`;
  }

  /** Vrai si la chaîne est une date AAAA-MM-JJ existante. */
  function isISO(s) {
    if (typeof s !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(s)) return false;
    return fromUTC(toUTC(s)) === s;
  }

  function today(now = new Date()) {
    return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
  }

  function addDays(iso, n) { return fromUTC(toUTC(iso) + n * DAY_MS); }

  /** Nombre de jours de a à b (positif si b est après a). */
  function diffDays(a, b) { return Math.round((toUTC(b) - toUTC(a)) / DAY_MS); }

  /** 0 = dimanche … 6 = samedi */
  function weekday(iso) { return new Date(toUTC(iso)).getUTCDay(); }

  function formatFR(iso) {
    if (!isISO(iso)) return '';
    const { y, m, d } = parts(iso);
    return `${pad(d)}/${pad(m)}/${y}`;
  }

  function formatShort(iso) {
    const { m, d } = parts(iso);
    return `${pad(d)}/${pad(m)}`;
  }

  /** "05/12/2026" → "2026-12-05", ou null si invalide. */
  function parseFR(s) {
    const m = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(String(s || '').trim());
    if (!m) return null;
    const iso = `${m[3]}-${pad(m[2])}-${pad(m[1])}`;
    return isISO(iso) ? iso : null;
  }

  const cap = (s) => (s ? s.charAt(0).toUpperCase() + s.slice(1) : s);
  const dayName = (iso) => DAY_NAMES[weekday(iso)];
  const dayShort = (iso) => DAY_SHORT[weekday(iso)];

  /** Prochaine occurrence du jour wd à partir de iso (incluse). */
  function nextWeekday(iso, wd) { return addDays(iso, (wd - weekday(iso) + 7) % 7); }

  /** Dernière occurrence du jour wd jusqu'à iso (incluse). */
  function prevWeekday(iso, wd) { return addDays(iso, -((weekday(iso) - wd + 7) % 7)); }

  const mealIndex = (meal) => MEALS.indexOf(meal);

  /** Ordre chronologique de deux créneaux { date, meal }. */
  function compareSlot(a, b) {
    if (a.date !== b.date) return a.date < b.date ? -1 : 1;
    return mealIndex(a.meal) - mealIndex(b.meal);
  }

  function relative(iso, ref = today()) {
    const d = diffDays(ref, iso);
    if (d === 0) return "aujourd'hui";
    if (d === 1) return 'demain';
    if (d === -1) return 'hier';
    if (d > 1) return `dans ${d} jours`;
    return `il y a ${-d} jours`;
  }

  /** "Sam. 05/12 midi" */
  function slotLabel(slot) {
    return `${cap(dayShort(slot.date))} ${formatShort(slot.date)} ${MEAL_SHORT[slot.meal]}`;
  }

  /** "Samedi 05/12" */
  function dayTitle(iso) { return `${cap(dayName(iso))} ${formatShort(iso)}`; }

  const nowISO = () => new Date().toISOString();

  App.dates = {
    DAY_NAMES, DAY_SHORT, MEALS, MEAL_LABELS, MEAL_SHORT,
    isISO, today, addDays, diffDays, weekday, formatFR, formatShort, parseFR,
    dayName, dayShort, cap, nextWeekday, prevWeekday, mealIndex, compareSlot,
    relative, slotLabel, dayTitle, nowISO
  };
})(window.App = window.App || {});
