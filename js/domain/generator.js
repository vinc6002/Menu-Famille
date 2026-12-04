/**
 * Générateur de menus.
 *
 * Parcourt les créneaux à remplir dans l'ordre chronologique :
 *  1. sert d'abord les restes en attente (préparations antérieures avec portions disponibles) ;
 *  2. sinon choisit un plat de la bibliothèque par score pondéré, parmi les 5 meilleurs ;
 *  3. réserve aussitôt les repas de restes de ce plat sur les créneaux suivants compatibles.
 * Si aucun plat ne respecte les contraintes, elles sont relâchées par paliers ;
 * en dernier recours le créneau reste « à planifier ». Aucun plat n'est jamais inventé.
 *
 * Fonction pure : travaille sur une copie des semaines et la renvoie.
 */
(function (App) {
  'use strict';

  const D = App.dates;
  const P = App.prep;
  const PL = App.planning;
  const EPS = 1e-6;

  /** Générateur pseudo-aléatoire à graine (mulberry32) : tests reproductibles. */
  function mulberry32(seed) {
    let a = seed >>> 0;
    return function () {
      a = (a + 0x6d2b79f5) | 0;
      let t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  /** Paliers de relâchement des contraintes. */
  const LEVELS = [
    { gapRatio: 1, categoryRule: true, label: '' },
    { gapRatio: 0.5, categoryRule: true, label: 'espacement réduit' },
    { gapRatio: 0.5, categoryRule: false, label: 'espacement réduit, catégorie répétée' },
    { gapRatio: 0, categoryRule: false, label: 'répétition autorisée' }
  ];

  /** Distance en repas (midi/soir) entre deux créneaux, petit-déjeuner compté avec le midi. */
  function mealDistance(a, b) {
    const m = (s) => (s.meal === 'dinner' ? 1 : 0);
    return D.diffDays(a.date, b.date) * 2 + m(b) - m(a);
  }

  /**
   * @param {object} opts
   *   weeks       toutes les semaines (non modifiées)
   *   weekId      semaine à remplir
   *   dishesById  plats { id: plat }
   *   settings    préférences (generator, exclusions)
   *   mode        'fill' (créneaux vides) | 'all' (tout sauf verrouillé)
   *   slotIds     créneaux précis à régénérer (prioritaire sur mode)
   *   seed        graine du tirage
   * @returns {{ weeks, changedIds, report }}
   */
  function generate(opts) {
    const settings = opts.settings;
    const cfg = { ...PL.GENERATOR_DEFAULTS, ...(settings.generator || {}) };
    const rnd = mulberry32(opts.seed != null ? opts.seed : Date.now());
    const now = opts.now || D.nowISO();
    const uid = App.ids.uid;
    const dishesById = opts.dishesById;
    const weeks = App.ids.clone(opts.weeks);
    const week = weeks.find((w) => w.id === opts.weekId);
    if (!week) throw new Error('Semaine introuvable.');

    const excludedIng = new Set(settings.excludedIngredientIds || []);
    const excludedCat = new Set(settings.excludedCategoryIds || []);
    const chrono = PL.sortedSlots(week);
    const report = { created: 0, leftovers: 0, relaxed: 0, empty: [], messages: [], targetCount: 0 };

    /* 1. Créneaux à traiter */
    const targets = new Set();
    const usable = (s) => s.state !== 'free' && !s.locked;
    if (opts.slotIds && opts.slotIds.length) {
      for (const id of opts.slotIds) {
        const s = week.slots.find((x) => x.id === id);
        if (s && usable(s)) targets.add(s.id);
      }
    } else {
      for (const s of chrono) if (usable(s) && (opts.mode === 'all' || s.entries.length === 0)) targets.add(s.id);
    }

    /* 2. Vider ces créneaux ; vider une cuisson libère aussi ses restes non verrouillés */
    const work = [...targets];
    while (work.length) {
      const slot = week.slots.find((s) => s.id === work.pop());
      if (!slot || !slot.entries.length) continue;
      const index = P.buildIndex(weeks);
      for (const entry of slot.entries) {
        if (entry.kind !== 'prep' || P.roleOf(index, entry) !== 'cook') continue;
        const info = P.infoOf(index, entry.prepId);
        for (const r of info.entries.slice(1)) {
          if (r.week === week && usable(r.slot) && !targets.has(r.slot.id)) {
            targets.add(r.slot.id);
            work.push(r.slot.id);
          }
        }
      }
      slot.entries = [];
    }
    const changed = P.normalize(weeks);
    changed.add(week.id);
    report.targetCount = targets.size;

    /* 3. Historique : dates où chaque plat a été mangé (cuisson + restes) et cuisiné */
    const eaten = new Map();
    const cooks = new Map();
    const push = (m, k, v) => { if (!m.has(k)) m.set(k, []); m.get(k).push(v); };
    const prepDish = new Map();
    for (const w of weeks) for (const p of w.preparations) prepDish.set(p.id, p.dishId);
    {
      const index = P.buildIndex(weeks);
      for (const info of index.preps.values()) {
        info.entries.forEach((r, i) => {
          push(eaten, info.prep.dishId, r.slot.date);
          if (i === 0) push(cooks, info.prep.dishId, r.slot.date);
        });
      }
    }

    const slotDishIds = (slot) => slot.entries.filter((e) => e.kind === 'prep').map((e) => prepDish.get(e.prepId)).filter(Boolean);
    const slotCats = (slot) => slotDishIds(slot).map((id) => (dishesById[id] || {}).categoryId).filter(Boolean);
    const neighbors = (slot) => [PL.neighborMeal(chrono, slot, -1), PL.neighborMeal(chrono, slot, 1)].filter(Boolean);
    const active = Object.values(dishesById).filter(App.dishes.isActive);

    function eligible(d, slot) {
      const meals = d.meals && d.meals.length ? d.meals : ['lunch', 'dinner'];
      if (!meals.includes(slot.meal)) return false;
      if (d.avoidUntil && slot.date <= d.avoidUntil) return false;
      if (excludedCat.has(d.categoryId)) return false;
      if ((d.ingredients || []).some((l) => excludedIng.has(l.ingredientId))) return false;
      const wd = D.weekday(slot.date);
      if (cfg.weekdayDinnerMaxPrep && slot.meal === 'dinner' && wd >= 1 && wd <= 5 && d.prepTimeMin && d.prepTimeMin > cfg.weekdayDinnerMaxPrep) return false;
      return true;
    }

    function nearestGap(d, slot) {
      let min = Infinity;
      for (const x of eaten.get(d.id) || []) min = Math.min(min, Math.abs(D.diffDays(x, slot.date)));
      return min;
    }

    function daysSince(d, slot) {
      let last = null;
      for (const x of eaten.get(d.id) || []) if (x < slot.date && (!last || x > last)) last = x;
      return last ? D.diffDays(last, slot.date) : null;
    }

    function passes(d, slot, level) {
      const near = neighbors(slot);
      if (near.some((n) => slotDishIds(n).includes(d.id))) return false;
      const gap = Math.floor(cfg.minGapDays * level.gapRatio);
      if (gap > 0 && nearestGap(d, slot) < gap) return false;
      if (level.categoryRule && cfg.avoidSameCategoryInRow) {
        if (near.some((n) => slotCats(n).includes(d.categoryId))) return false;
      }
      return true;
    }

    /** Créneaux pouvant recevoir les restes d'une cuisson sur `slot`. */
    function leftoverCandidates(slot) {
      const next = PL.neighborMeal(chrono, slot, 1);
      return chrono
        .filter((s) => targets.has(s.id) && s.entries.length === 0 && s.state !== 'free' &&
          D.compareSlot(s, slot) > 0 && s !== next && D.diffDays(slot.date, s.date) <= cfg.leftoverMaxDays)
        .sort((a, b) => ((a.meal === slot.meal ? 0 : 1) - (b.meal === slot.meal ? 0 : 1)) || D.compareSlot(a, b));
    }

    /** Choisit les créneaux de restes en respectant les portions disponibles. */
    function planLeftovers(dish, factor, slot) {
      let remaining = dish.servings * dish.servicesPerBatch * factor - slot.people;
      const chosen = [];
      if (dish.servicesPerBatch > 1) {
        for (const s of leftoverCandidates(slot)) {
          if (remaining < EPS) break;
          if (s.people > remaining + EPS) continue;
          if (chosen.some((c) => PL.neighborMeal(chrono, c, 1) === s || PL.neighborMeal(chrono, c, -1) === s)) continue;
          chosen.push(s);
          remaining -= s.people;
        }
      }
      return { chosen, remaining };
    }

    function score(d, slot, level) {
      const ds = daysSince(d, slot);
      let s = 1 + Math.min(ds == null ? 30 : ds, 30) / 30;
      const recent = (cooks.get(d.id) || []).filter((x) => { const k = D.diffDays(x, slot.date); return k >= 0 && k < 56; }).length;
      s *= 1 + 0.5 / (1 + recent);
      if (d.favorite) s *= cfg.favoriteBoost;
      if (d.targetEveryDays && (ds == null || ds >= d.targetEveryDays)) s *= 2.5;
      const catCount = week.preparations.filter((p) => (dishesById[p.dishId] || {}).categoryId === d.categoryId).length;
      s *= Math.pow(0.6, catCount);
      if (!level.categoryRule && cfg.avoidSameCategoryInRow && neighbors(slot).some((n) => slotCats(n).includes(d.categoryId))) s *= 0.3;
      if (d.servicesPerBatch > 1) {
        const plan = planLeftovers(d, slot.people / d.servings, slot);
        if (plan.remaining >= slot.people - EPS) s *= 0.5;
      }
      return s;
    }

    function reasonFor(d, slot, level) {
      const parts = [];
      if (d.favorite) parts.push('favori');
      const ds = daysSince(d, slot);
      parts.push(ds == null ? 'pas servi récemment' : `pas servi depuis ${ds} j`);
      if (d.targetEveryDays && (ds == null || ds >= d.targetEveryDays)) parts.push('fréquence souhaitée atteinte');
      if (level.label) parts.push(`assoupli : ${level.label}`);
      return D.cap(parts.join(' · '));
    }

    function pickDish(slot) {
      if (!active.length) return { reason: 'Bibliothèque vide : ajoute des plats.' };
      const cands = active.filter((d) => eligible(d, slot));
      if (!cands.length) return { reason: 'Aucun plat compatible (type de repas, exclusions, plats à éviter).' };
      for (let lv = 0; lv < LEVELS.length; lv++) {
        const level = LEVELS[lv];
        const ok = cands.filter((d) => passes(d, slot, level));
        if (!ok.length) continue;
        const scored = ok
          .map((d) => ({ d, s: score(d, slot, level) }))
          .sort((a, b) => b.s - a.s || App.format.compareFR(a.d.name, b.d.name))
          .slice(0, 5);
        const total = scored.reduce((sum, x) => sum + x.s, 0);
        let r = rnd() * total;
        let pick = scored[scored.length - 1];
        for (const x of scored) { r -= x.s; if (r <= 0) { pick = x; break; } }
        return { dish: pick.d, level: lv, reason: reasonFor(pick.d, slot, level) };
      }
      return { reason: 'Tous les plats compatibles sont déjà servis au repas voisin.' };
    }

    /** Restes en attente (cette semaine ou la précédente) servables sur ce créneau. */
    function pickPendingLeftover(slot) {
      const index = P.buildIndex(weeks);
      const near = neighbors(slot);
      let best = null;
      for (const info of index.preps.values()) {
        if (!info.entries.length) continue;
        const cook = info.entries[0];
        if (D.compareSlot(cook.slot, slot) >= 0) continue;
        if (D.diffDays(cook.slot.date, slot.date) > cfg.leftoverMaxDays) continue;
        if (info.entries.some((r) => near.includes(r.slot))) continue;
        const last = info.entries[info.entries.length - 1];
        if (last.week !== week && mealDistance(last.slot, slot) < 2) continue;
        const st = P.statusOf(info, dishesById, settings);
        if (!st.dish || st.remaining + EPS < slot.people) continue;
        if (!best || D.compareSlot(cook.slot, best.entries[0].slot) < 0) best = info;
      }
      return best;
    }

    /* 4. Remplissage chronologique */
    for (const slot of chrono) {
      if (!targets.has(slot.id) || slot.entries.length) continue;

      const pending = pickPendingLeftover(slot);
      if (pending) {
        const cook = pending.entries[0].slot;
        slot.entries.push({ id: uid(), kind: 'prep', prepId: pending.prep.id, reason: `Restes de ${P.dishNameFor(pending, dishesById)} (${D.slotLabel(cook)})` });
        slot.state = 'planned';
        push(eaten, pending.prep.dishId, slot.date);
        report.leftovers++;
        continue;
      }

      const choice = pickDish(slot);
      if (!choice.dish) {
        report.empty.push({ slotId: slot.id, label: D.slotLabel(slot), reason: choice.reason });
        continue;
      }
      const dish = choice.dish;
      const factor = slot.people / dish.servings;
      const plan = planLeftovers(dish, factor, slot);
      const prep = { id: uid(), dishId: dish.id, factor, snapshot: null, createdAt: now };
      week.preparations.push(prep);
      prepDish.set(prep.id, dish.id);
      slot.entries.push({ id: uid(), kind: 'prep', prepId: prep.id, reason: choice.reason });
      slot.state = 'planned';
      push(eaten, dish.id, slot.date);
      push(cooks, dish.id, slot.date);
      report.created++;
      if (choice.level > 0) report.relaxed++;
      for (const s of plan.chosen) {
        s.entries.push({ id: uid(), kind: 'prep', prepId: prep.id, reason: `Restes de ${dish.name} (${D.slotLabel(slot)})` });
        s.state = 'planned';
        push(eaten, dish.id, s.date);
        report.leftovers++;
      }
    }

    if (active.length && targets.size && active.length < Math.ceil(targets.size / 2)) {
      report.messages.push(`Bibliothèque réduite : ${active.length} plat${active.length > 1 ? 's' : ''} pour ${targets.size} créneaux, des répétitions ont été autorisées.`);
    } else if (report.relaxed) {
      report.messages.push(`Contraintes assouplies sur ${report.relaxed} créneau${report.relaxed > 1 ? 'x' : ''} pour trouver un plat.`);
    }

    return { weeks, changedIds: [...changed], report };
  }

  App.generator = { generate, mulberry32, LEVELS };
})(window.App = window.App || {});
