/**
 * Préparations et restes.
 *
 * Une préparation = une cuisson d'un plat. Les entrées de menu (kind: 'prep')
 * pointent vers elle. Règles (dossier de conception, § Préparations et restes) :
 *  - rôle chronologique : la première entrée est la cuisson, les suivantes des restes ;
 *  - capacité = servings × servicesPerBatch × factor portions ;
 *    chaque entrée consomme les personnes qui la mangent (voir entryPeople) ;
 *  - une préparation appartient à la semaine de sa cuisson (achats dans cette semaine) ;
 *  - une préparation sans entrée disparaît.
 *
 * Entrées d'un créneau :
 *  { kind: 'prep', prepId }                    plat de la bibliothèque (cuisson ou restes)
 *  { kind: 'custom', name, ingredients }       repas hors bibliothèque
 *  { kind: 'leftover', name }                  restes du frigo, non prévus dans l'appli
 *  attachTo : id de l'entrée principale (accompagnement ou plat des petits du même créneau)
 *  forKids  : plat servi aux petits seulement, people = nombre de petits
 * Préparations : role 'side' (accompagnement, pairedWith = préparation du plat) ou 'kids'.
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

  /** 'cook' | 'leftover' | 'fridge' (restes hors appli) | 'custom' (hors bibliothèque) */
  function roleOf(index, entry) {
    if (entry.kind === 'leftover') return 'fridge';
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

  /* ---------- Personnes à table ---------- */

  /** Nombre de petits servis à part dans ce créneau. */
  function kidsPeople(slot) {
    return slot.entries.reduce((s, e) => s + (e.forKids ? Number(e.people) || 0 : 0), 0);
  }

  /** Personnes qui mangent le repas principal (créneau moins les petits servis à part). */
  function adultsOf(slot) {
    return Math.max(1, (Number(slot.people) || 0) - kidsPeople(slot));
  }

  /** Personnes qui mangent cette entrée. */
  function entryPeople(slot, entry) {
    return entry.forKids ? Number(entry.people) || 0 : adultsOf(slot);
  }

  /**
   * État d'une préparation : capacité, consommation, portions restantes, délai.
   */
  function statusOf(info, dishesById, settings) {
    const dish = dishFor(info, dishesById);
    const capacity = dish ? dish.servings * dish.servicesPerBatch * info.prep.factor : 0;
    const consumed = info.entries.reduce((s, r) => s + entryPeople(r.slot, r.entry), 0);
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
   *  - détache les accompagnements dont le plat a quitté le créneau ;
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
    for (const week of weeks) {
      for (const slot of week.slots) {
        const ids = new Set(slot.entries.map((e) => e.id));
        for (const e of slot.entries) {
          if (e.attachTo && (!ids.has(e.attachTo) || e.attachTo === e.id)) { delete e.attachTo; changed.add(week.id); }
        }
      }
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
   * Les accompagnements ne sont pas proposés seuls (ils suivent leur plat).
   */
  function leftoverOptions(index, slot, dishesById, settings) {
    const out = [];
    for (const info of index.preps.values()) {
      if (!info.entries.length || info.prep.role === 'side') continue;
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

  /** Accompagnement d'une préparation qui peut encore suivre ses restes sur un créneau. */
  function pairedSideFor(index, prepId, slot, need, dishesById, settings) {
    for (const info of index.preps.values()) {
      if (info.prep.pairedWith !== prepId || !info.entries.length) continue;
      if (info.entries.some((r) => r.slot === slot)) continue;
      if (D.compareSlot(info.entries[0].slot, slot) >= 0) continue;
      const st = statusOf(info, dishesById, settings);
      if (st.remaining + EPS >= need) return info;
    }
    return null;
  }

  /**
   * Repas d'un créneau regroupés : chaque plat avec ses accompagnements et le plat des petits.
   * [{ entry, role, name, dish, sides: [{ entry, role, name, dish }], kids: [...] }]
   */
  function slotGroups(slot, index, dishesById) {
    const ids = new Set(slot.entries.map((e) => e.id));
    const describe = (e) => {
      const info = e.kind === 'prep' ? infoOf(index, e.prepId) : null;
      const name = e.kind === 'prep' ? dishNameFor(info, dishesById) : (e.name || '');
      return { entry: e, role: roleOf(index, e), name, info, dish: info ? dishFor(info, dishesById) : null };
    };
    const groups = [];
    const byId = new Map();
    for (const e of slot.entries) {
      if (e.attachTo && ids.has(e.attachTo)) continue;
      const g = { ...describe(e), sides: [], kids: [] };
      groups.push(g);
      byId.set(e.id, g);
    }
    for (const e of slot.entries) {
      if (!e.attachTo || !ids.has(e.attachTo)) continue;
      const g = byId.get(e.attachTo);
      if (!g) { groups.push({ ...describe(e), sides: [], kids: [] }); continue; }
      (e.forKids ? g.kids : g.sides).push(describe(e));
    }
    return groups;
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

  App.prep = {
    EPS, buildIndex, infoOf, roleOf, dishFor, dishNameFor, kidsPeople, adultsOf, entryPeople,
    statusOf, normalize, leftoverOptions, pairedSideFor, slotGroups, usage
  };
})(window.App = window.App || {});
