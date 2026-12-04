/**
 * Liste de courses.
 *
 * compute() est une fonction pure : même menu → même liste.
 *  1. préparations dont la cuisson tombe dans la semaine (+ repas hors bibliothèque) ;
 *  2. lignes d'ingrédients × coefficient de la préparation ;
 *  3. conversion en unité de base ;
 *  4. regroupement par ingrédient du catalogue (une partie par dimension) ;
 *  5. déduction du stock (point d'extension, inactif en V1) ;
 *  6. arrondi puis format d'affichage ;
 *  7. produits récurrents ;
 *  8. rayon et tri.
 * Les restes ne sont jamais lus : ils ne génèrent aucun achat.
 *
 * merge() applique ensuite la couche utilisateur (coches, corrections, ajouts).
 */
(function (App) {
  'use strict';

  const U = App.units;
  const P = App.prep;
  const D = App.dates;
  const EPS = 1e-6;

  /**
   * @param {object} ctx { week, weeks, dishesById, ingredientsById, settings, index? }
   * @returns {{ rows: Array, warnings: string[] }}
   */
  function compute(ctx) {
    const { week, dishesById, ingredientsById, settings } = ctx;
    const index = ctx.index || P.buildIndex(ctx.weeks);
    const acc = new Map();
    const warnings = [];

    function addLine(line, factor, source) {
      const ing = ingredientsById[line.ingredientId];
      const name = ing ? ing.name : (line.name || 'Ingrédient inconnu');
      let base;
      try { base = U.toBase(line.qty, line.unit); } catch (e) {
        warnings.push(`Quantité ou unité invalide pour « ${name} » (${source.label}).`);
        return;
      }
      if (!(base.value > 0)) { warnings.push(`Quantité manquante pour « ${name} » (${source.label}).`); return; }
      const key = line.ingredientId ? `ing:${line.ingredientId}` : `name:${App.format.normalizeName(name)}`;
      if (!acc.has(key)) {
        acc.set(key, {
          key,
          ingredientId: line.ingredientId || null,
          name,
          categoryId: (ing && ing.categoryId) || App.catalog.guessRayon(name),
          parts: new Map(),
          sources: []
        });
      }
      const row = acc.get(key);
      const value = base.value * factor;
      row.parts.set(base.dim, (row.parts.get(base.dim) || 0) + value);
      row.sources.push({ label: source.label, date: source.slot.date, meal: source.slot.meal, dim: base.dim, value });
    }

    // 1-3. Préparations cuisinées cette semaine : comptées une seule fois, restes exclus.
    for (const info of index.preps.values()) {
      const cook = info.entries[0];
      if (!cook || cook.week.id !== week.id) continue;
      const dish = P.dishFor(info, dishesById);
      if (!dish) { warnings.push(`Un repas du ${D.slotLabel(cook.slot)} renvoie à un plat supprimé.`); continue; }
      const factor = Number(info.prep.factor) > 0 ? Number(info.prep.factor) : 1;
      for (const line of dish.ingredients || []) addLine(line, factor, { label: dish.name, slot: cook.slot });
    }
    // Repas hors bibliothèque avec ingrédients.
    for (const slot of week.slots) {
      for (const e of slot.entries) {
        if (e.kind !== 'custom') continue;
        for (const line of e.ingredients || []) addLine(line, 1, { label: e.name, slot });
      }
    }

    // 4-6. Regroupement, stock, arrondi, affichage.
    let rows = [];
    for (const r of acc.values()) {
      const parts = U.DIM_ORDER.filter((dim) => r.parts.has(dim)).map((dim) => {
        const value = U.roundBase(dim, r.parts.get(dim));
        return { dim, value, display: U.formatBase(dim, value) };
      }).filter((p) => p.value > 0);
      if (!parts.length) continue;
      rows.push({
        key: r.key,
        source: 'auto',
        ingredientId: r.ingredientId,
        name: r.name,
        categoryId: r.categoryId,
        parts,
        display: parts.map((p) => p.display).join(' + '),
        conflict: parts.length > 1,
        sources: r.sources.sort(D.compareSlot)
      });
    }
    if (ctx.pantry) rows = deductStock(rows, ctx.pantry);

    // 7. Produits récurrents.
    for (const item of (settings && settings.recurringItems) || []) {
      rows.push({
        key: `rec:${item.id}`,
        source: 'recurring',
        ingredientId: null,
        name: item.name,
        categoryId: item.categoryId || App.catalog.RAYON_AUTRES,
        parts: [],
        display: item.qty ? U.formatQty(item.qty, item.unit) : '',
        conflict: false,
        sources: []
      });
    }
    return { rows, warnings };
  }

  /**
   * Point d'extension « stock à la maison » (inactif en V1).
   * pantry = { ingredientId: { mass?: g, volume?: ml, count?: n } }
   */
  function deductStock(rows, pantry) {
    return rows.map((row) => {
      const stock = row.ingredientId && pantry[row.ingredientId];
      if (!stock) return row;
      const parts = row.parts
        .map((p) => ({ ...p, value: Math.max(0, p.value - (stock[p.dim] || 0)) }))
        .filter((p) => p.value > 0)
        .map((p) => ({ ...p, display: U.formatBase(p.dim, p.value) }));
      return { ...row, parts, display: parts.map((p) => p.display).join(' + '), conflict: parts.length > 1 };
    }).filter((row) => row.parts.length);
  }

  /** Signature des quantités calculées, pour détecter un changement après correction. */
  const signature = (row) => row.parts.map((p) => `${p.dim}:${p.value}`).join('|');

  /**
   * Applique la couche utilisateur.
   * list = { overrides: { key: { checked, checkedParts, qty, unit, baseSig, categoryId, note, hidden } }, manualItems: [] }
   */
  function merge(rows, list) {
    const overrides = (list && list.overrides) || {};
    const visible = [];
    const hidden = [];
    for (const r of rows) {
      const o = overrides[r.key] || {};
      const row = { ...r, note: o.note || '', categoryId: o.categoryId || r.categoryId, checked: !!o.checked, overridden: false, increase: null, computedDisplay: null };
      if (o.qty != null && U.isUnit(o.unit)) {
        row.overridden = true;
        row.computedDisplay = r.display;
        row.display = U.formatQty(o.qty, o.unit);
        row.overrideStale = o.baseSig !== signature(r);
      } else if (row.checked && o.checkedParts) {
        const inc = [];
        for (const p of r.parts) {
          const before = Number(o.checkedParts[p.dim]) || 0;
          if (p.value > before + EPS) inc.push(U.formatBase(p.dim, p.value - before));
        }
        if (inc.length) {
          row.checked = false;
          row.increase = `+${inc.join(' + ')} depuis l’achat`;
        }
      }
      (o.hidden ? hidden : visible).push(row);
    }
    for (const m of (list && list.manualItems) || []) {
      visible.push({
        key: `man:${m.id}`,
        source: 'manual',
        manualId: m.id,
        ingredientId: null,
        name: m.name,
        categoryId: m.categoryId || App.catalog.RAYON_AUTRES,
        parts: [],
        display: m.qty ? U.formatQty(m.qty, m.unit) : '',
        conflict: false,
        sources: [],
        note: m.note || '',
        checked: !!m.checked,
        keep: !!m.keep,
        overridden: false,
        increase: null
      });
    }
    return { rows: visible, hidden };
  }

  /** Regroupe par rayon, dans l'ordre des rayons ; produits cochés en bas de leur rayon. */
  function group(rows, rayons) {
    const order = new Map(rayons.map((r, i) => [r.id, i]));
    const fallback = App.catalog.RAYON_AUTRES;
    const groups = new Map();
    for (const row of rows) {
      const id = order.has(row.categoryId) ? row.categoryId : fallback;
      if (!groups.has(id)) groups.set(id, []);
      groups.get(id).push(row);
    }
    const cmp = App.format.compareFR;
    return [...groups.entries()]
      .sort((a, b) => (order.get(a[0]) ?? 999) - (order.get(b[0]) ?? 999))
      .map(([id, list]) => ({
        rayon: rayons.find((r) => r.id === id) || { id, name: 'Autres' },
        rows: list.sort((a, b) => (a.checked - b.checked) || cmp(a.name, b.name))
      }));
  }

  /** Corrections dont le produit n'est plus calculé : à oublier. */
  function staleOverrideKeys(list, rows) {
    const keys = new Set(rows.map((r) => r.key));
    return Object.keys((list && list.overrides) || {}).filter((k) => !keys.has(k));
  }

  App.shopping = { compute, deductStock, merge, group, signature, staleOverrideKeys };
})(window.App = window.App || {});
