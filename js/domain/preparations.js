/**
 * Préparations et restes.
 *
 * Une préparation = une cuisson d'un plat. Les entrées de menu (kind: 'prep')
 * pointent vers elle. Règles (dossier de conception, § Préparations et restes) :
 *  - rôle chronologique : la première entrée est la cuisson, les suivantes des restes ;
 *  - capacité = servings × servicesPerBatch × factor portions ;
 *    chaque entrée consomme les personnes de son créneau ;
 *  - une préparation appartient à la semaine de sa cuisson (achats dans cette semaine) ;
 *  - une préparation sans entrée disparaît.
 */
(function (App) {
  'use strict';

  const D = App.dates;
  const EPS = 1e-6;

  /**
   * Index de toutes les préparations des semaines fournies.
   * Renvoie { preps: Map(prepId → { prep, week, entries: [{ week, slot, entry }] }), orphans }
   * Les entrées sont triées chronologiquement : entries[0] est la cuisson.
   */
  function buildIndex(weeks) {
    const preps = new Map();
    const orphans = [];
    for (const week of weeks) {
      for (const prep of week.preparations || []) preps.set(prep.id, { prep, week, entries: [] });
    }
    for (const week of weeks) {
      for (const slot of week.slots) {
        slot.entries.forEach((entry, pos) => {
          if (entry.kind !== 'prep') return;
          const info = preps.get(entry.prepId);
          if (!info) orphans.push({ week, slot, entry });
          else info.entries.push({ week, slot, entry, pos });
        });
      }
    }
    for (const info of preps.values()) {
      info.entries.sort((a, b) => D.compareSlot(a.slot, b.slot) || a.pos - b.pos);
    }
    return { preps, orphans };
  }

  const infoOf = (index, prepId) => index.preps.get(prepId) || null;

  function roleOf(index, entry) {
    if (entry.kind !== 'prep') return 'custom';
    const info = infoOf(index, entry.prepId);
    if (!info || !info.entries.length) return 'cook';
    return info.entries[0].entry === entry ? 'cook' : 'leftover';
  }

  /** Plat d'une préparation : copie figée si la semaine est archivée, sinon le plat vivant. */
  function dishFor(info, dishesById) {
    if (!info) return null;
    return info.prep.snapshot || dishesById[info.prep.dishId] || null;
  }

  function dishNameFor(info, dishesById) {
    const d = dishFor(info, dishesById);
    return d ? d.name : 'Plat supprimé';
  }

  /**
   * État d'une préparation : capacité, consommation, portions restantes, délai.
   */
  function statusOf(info, dishesById, settings) {
    const dish = dishFor(info, dishesById);
    const capacity = dish ? dish.servings * dish.servicesPerBatch * info.prep.factor : 0;
    const consumed = info.entries.reduce((s, r) => s + (Number(r.slot.people) || 0), 0);
    const first = info.entries[0];
    const last = info.entries[info.entries.length - 1];
    const spanDays = first ? D.diffDays(first.slot.date, last.slot.date) : 0;
    const maxDays = (settings && settings.generator && settings.generator.leftoverMaxDays) ?? 2;
    const remaining = capacity - consumed;
    return {
      dish,
      capacity,
      consumed,
      remaining,
      over: remaining < -EPS,
      spanDays,
      late: info.entries.length > 1 && spanDays > maxDays,
      cook: first || null,
      leftovers: info.entries.slice(1)
    };
  }

  /**
   * Remet les semaines en cohérence après une modification. Modifie les objets en place.
   *  - supprime les entrées qui pointent vers une préparation inexistante ;
   *  - supprime les préparations sans entrée ;
   *  - range chaque préparation dans la semaine de sa cuisson ;
   *  - recalcule l'état des créneaux (todo / planned).
   * Renvoie l'ensemble des id de semaines modifiées.
   */
  function normalize(weeks) {
    const changed = new Set();
    const index = buildIndex(weeks);
    for (const o of index.orphans) {
      o.slot.entries = o.slot.entries.filter((e) => e !== o.entry);
      changed.add(o.week.id);
    }
    for (const [id, info] of index.preps) {
      if (!info.entries.length) {
        info.week.preparations = info.week.preparations.filter((p) => p.id !== id);
        changed.add(info.week.id);
        continue;
      }
      const home = info.entries[0].week;
      if (home !== info.week) {
        info.week.preparations = info.week.preparations.filter((p) => p.id !== id);
        home.preparations.push(info.prep);
        changed.add(info.week.id);
        changed.add(home.id);
      }
    }
    for (const week of weeks) {
      for (const slot of week.slots) {
        if (slot.state === 'free') {
          if (slot.entries.length) { slot.entries = []; changed.add(week.id); }
          continue;
        }
        const state = slot.entries.length ? 'planned' : 'todo';
        if (slot.state !== state) { slot.state = state; changed.add(week.id); }
      }
    }
    return changed;
  }

  /**
   * Préparations dont on peut servir les restes sur ce créneau :
   * cuisson antérieure au créneau et portions restantes > 0.
   */
  function leftoverOptions(index, slot, dishesById, settings) {
    const out = [];
    for (const info of index.preps.values()) {
      if (!info.entries.length) continue;
      if (info.entries.some((r) => r.slot === slot)) continue;
      const cook = info.entries[0];
      if (D.compareSlot(cook.slot, slot) >= 0) continue;
      const st = statusOf(info, dishesById, settings);
      if (st.remaining <= EPS) continue;
      const maxDays = settings.generator.leftoverMaxDays;
      out.push({ info, status: st, late: D.diffDays(cook.slot.date, slot.date) > maxDays });
    }
    out.sort((a, b) => D.compareSlot(b.info.entries[0].slot, a.info.entries[0].slot));
    return out;
  }

  /** Historique d'utilisation : Map dishId → [{ date, meal, role, weekId }] trié. */
  function usage(index) {
    const map = new Map();
    for (const info of index.preps.values()) {
      const id = info.prep.dishId;
      if (!map.has(id)) map.set(id, []);
      info.entries.forEach((r, i) => map.get(id).push({ date: r.slot.date, meal: r.slot.meal, role: i === 0 ? 'cook' : 'leftover', weekId: r.week.id }));
    }
    for (const list of map.values()) list.sort(D.compareSlot);
    return map;
  }

  App.prep = { EPS, buildIndex, infoOf, roleOf, dishFor, dishNameFor, statusOf, normalize, leftoverOptions, usage };
})(window.App = window.App || {});
