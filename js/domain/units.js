/**
 * Unités de mesure.
 *
 * Règles (dossier de conception, § Règles de calcul) :
 *  - toute quantité est convertie dans l'unité de base de sa dimension
 *    (masse → g, volume → ml, compte → unité) avant calcul ;
 *  - aucune conversion entre dimensions (pas de g ↔ ml) ;
 *  - l'arrondi n'a lieu qu'une fois, après addition.
 */
(function (App) {
  'use strict';

  const UNITS = {
    g: { dim: 'mass', factor: 1, label: 'g' },
    kg: { dim: 'mass', factor: 1000, label: 'kg' },
    ml: { dim: 'volume', factor: 1, label: 'ml' },
    cl: { dim: 'volume', factor: 10, label: 'cl' },
    l: { dim: 'volume', factor: 1000, label: 'l' },
    u: { dim: 'count', factor: 1, label: 'unité' }
  };

  /** Ordre d'affichage dans les listes déroulantes. */
  const UNIT_OPTIONS = [
    ['g', 'g'], ['kg', 'kg'], ['ml', 'ml'], ['cl', 'cl'], ['l', 'l'], ['u', 'unité(s)']
  ];

  const DIM_ORDER = ['mass', 'volume', 'count'];
  const EPS = 1e-6;

  const isUnit = (u) => Object.prototype.hasOwnProperty.call(UNITS, u);

  /** Lit "1,5" ou "1.5" ; renvoie NaN si invalide. */
  function parseQty(str) {
    if (typeof str === 'number') return str;
    const s = String(str == null ? '' : str).trim().replace(/\s/g, '').replace(',', '.');
    if (!/^(\d+(\.\d*)?|\.\d+)$/.test(s)) return NaN;
    return Number(s);
  }

  /** Quantité saisie → { dim, value } en unité de base. */
  function toBase(qty, unit) {
    if (!isUnit(unit)) throw new Error(`Unité inconnue : ${unit}`);
    const q = Number(qty);
    if (!isFinite(q) || q < 0) throw new Error(`Quantité invalide : ${qty}`);
    return { dim: UNITS[unit].dim, value: q * UNITS[unit].factor };
  }

  /**
   * Arrondi final d'une quantité agrégée en unité de base :
   * unités → entier supérieur (3,75 œufs → 4), g et ml → entier le plus proche (1 au minimum).
   * La tolérance EPS évite que 3,0000001 devienne 4.
   */
  function roundBase(dim, value) {
    if (!(value > EPS)) return 0;
    if (dim === 'count') return Math.ceil(value - EPS);
    return Math.max(1, Math.round(value));
  }

  /** Affichage d'une quantité en unité de base : 1000 g → "1 kg", 800 ml → "80 cl". */
  function formatBase(dim, value) {
    const n = App.format.num;
    if (dim === 'mass') return value >= 1000 ? `${n(value / 1000)} kg` : `${n(value)} g`;
    if (dim === 'volume') {
      if (value >= 1000) return `${n(value / 1000)} l`;
      if (Math.abs(value % 10) < EPS) return `${n(value / 10)} cl`;
      return `${n(value)} ml`;
    }
    return `${n(value)} ${value > 1 ? 'unités' : 'unité'}`;
  }

  /** Affichage d'une quantité telle que saisie : "40 cl", "3 unités". */
  function formatQty(qty, unit) {
    const n = App.format.num;
    if (!isUnit(unit) || qty == null || qty === '') return '';
    if (unit === 'u') return `${n(qty)} ${Number(qty) > 1 ? 'unités' : 'unité'}`;
    return `${n(qty)} ${UNITS[unit].label}`;
  }

  const dimOf = (unit) => (isUnit(unit) ? UNITS[unit].dim : null);
  const DIM_LABELS = { mass: 'masse', volume: 'volume', count: 'unités' };

  App.units = {
    UNITS, UNIT_OPTIONS, DIM_ORDER, DIM_LABELS, EPS,
    isUnit, parseQty, toBase, roundBase, formatBase, formatQty, dimOf
  };
})(window.App = window.App || {});
