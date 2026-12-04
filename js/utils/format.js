/**
 * Mise en forme des nombres et normalisation des noms.
 */
(function (App) {
  'use strict';

  /** Nombre à la française, 2 décimales au plus, zéros inutiles supprimés. */
  function num(x, maxDecimals = 2) {
    const n = Number(x);
    if (!isFinite(n)) return '';
    const f = Math.pow(10, maxDecimals);
    const r = Math.round(n * f) / f;
    const [int, dec] = String(Math.abs(r)).split('.');
    const grouped = int.replace(/\B(?=(\d{3})+(?!\d))/g, ' ');
    return (r < 0 ? '-' : '') + grouped + (dec ? ',' + dec : '');
  }

  /**
   * Clé de comparaison d'un nom : minuscules, sans accents, œ → oe,
   * ponctuation retirée, pluriel simple (s/x final des mots de plus de 3 lettres).
   * "Œufs" et "oeuf" donnent la même clé.
   */
  function normalizeName(s) {
    return String(s || '')
      .toLowerCase()
      .replace(/œ/g, 'oe').replace(/æ/g, 'ae')
      .normalize('NFD').replace(/[̀-ͯ]/g, '')
      .replace(/[^a-z0-9]+/g, ' ')
      .trim()
      .split(' ')
      .filter(Boolean)
      .map((w) => (w.length > 3 && /[sx]$/.test(w) ? w.slice(0, -1) : w))
      .join(' ');
  }

  function plural(n, one, many) { return `${num(n)} ${Math.abs(n) > 1 ? many : one}`; }

  function cleanText(s, max = 200) { return String(s == null ? '' : s).replace(/\s+/g, ' ').trim().slice(0, max); }

  /** Compare deux chaînes en français (accents ignorés pour l'ordre). */
  const collator = (typeof Intl !== 'undefined' && Intl.Collator) ? new Intl.Collator('fr', { sensitivity: 'base', numeric: true }) : null;
  function compareFR(a, b) { return collator ? collator.compare(a, b) : String(a).localeCompare(String(b)); }

  App.format = { num, normalizeName, plural, cleanText, compareFR };
})(window.App = window.App || {});
