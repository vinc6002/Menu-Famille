/**
 * Store : état en mémoire, actions métier et écriture automatique.
 *
 * Toute modification passe par une action ; chaque action écrit immédiatement dans
 * le stockage puis notifie les vues (subscribe). Les semaines sont remises en
 * cohérence (prep.normalize) après chaque changement du menu, et les corrections
 * de la liste de courses devenues sans objet sont oubliées.
 */
(function (App) {
  'use strict';

  const D = App.dates;
  const P = App.prep;
  const PL = App.planning;
  const S = App.shopping;
  const U = App.units;
  const F = App.format;
  const { uid, clone } = App.ids;
  const now = () => D.nowISO();
  const touch = (o) => { o.updatedAt = now(); return o; };

  const state = {
    ready: false,
    storage: null,
    persisted: null,
    error: null,
    meta: {},
    settings: null,
    dishes: {},
    ingredients: {},
    categories: {},
    weeks: {},
    lists: {},
    undo: null,
    ui: { weekStart: null }
  };

  const listeners = new Set();
  const flushers = new Set();
  let indexCache = null;

  function subscribe(fn) { listeners.add(fn); return () => listeners.delete(fn); }
  function emit(reason) {
    indexCache = null;
    for (const fn of listeners) {
      try { fn(reason); } catch (e) { console.error(e); }
    }
  }
  /** Les vues enregistrent ici leurs écritures différées (notes), vidées à la mise en arrière-plan. */
  function registerFlush(fn) { flushers.add(fn); return () => flushers.delete(fn); }
  function flush() { for (const fn of flushers) { try { fn(); } catch (e) { console.error(e); } } }

  class ValidationError extends Error {
    constructor(errors) { super('Formulaire incomplet.'); this.errors = errors; }
  }

  /* ================= Lecture ================= */

  const alive = (o) => Object.values(o).filter((x) => x && !x.deleted);
  const byOrder = (a, b) => (a.order ?? 0) - (b.order ?? 0) || F.compareFR(a.name, b.name);

  const weeksList = () => alive(state.weeks).sort((a, b) => (a.startDate < b.startDate ? -1 : 1));
  const index = () => (indexCache || (indexCache = P.buildIndex(weeksList())));
  const rayons = () => alive(state.categories).filter((c) => c.type === 'rayon').sort(byOrder);
  const dishCategories = () => alive(state.categories).filter((c) => c.type === 'dish').sort(byOrder);
  const categoryName = (id) => (state.categories[id] && state.categories[id].name) || 'Autre';
  const ingredientsList = () => alive(state.ingredients).sort((a, b) => F.compareFR(a.name, b.name));
  const dishList = (opts = {}) => alive(state.dishes)
    .filter((d) => (opts.archived ? d.archived : !d.archived))
    .sort((a, b) => F.compareFR(a.name, b.name));
  const weekByStart = (start) => weeksList().find((w) => w.startDate === start) || null;

  function currentWeek(t = D.today()) {
    const list = weeksList();
    return list.find((w) => PL.containsDate(w, t)) || list.find((w) => w.startDate > t) || list[list.length - 1] || null;
  }

  /** Début de la semaine affichée dans Menus et Courses. */
  function selectedStart() {
    if (!state.ui.weekStart) {
      const cw = currentWeek();
      state.ui.weekStart = cw ? cw.startDate : PL.suggestStart(state.settings, weeksList(), D.today());
    }
    return state.ui.weekStart;
  }
  function selectWeekStart(start) { state.ui.weekStart = start; emit('ui'); }

  function findSlot(slotId) {
    const found = PL.findSlot(weeksList(), slotId);
    if (!found) throw new Error('Ce créneau n’existe plus.');
    return found;
  }

  function listFor(weekId) {
    if (!state.lists[weekId]) {
      state.lists[weekId] = { id: weekId, overrides: {}, manualItems: [], createdAt: now(), updatedAt: now() };
    }
    return state.lists[weekId];
  }

  /** Liste de courses calculée et fusionnée avec la couche utilisateur. */
  function shoppingFor(weekId) {
    const week = state.weeks[weekId];
    if (!week) return null;
    const { rows: computed, warnings } = S.compute({
      week, weeks: weeksList(), index: index(), dishesById: state.dishes,
      ingredientsById: state.ingredients, settings: state.settings
    });
    const { rows, hidden } = S.merge(computed, state.lists[weekId]);
    const groups = S.group(rows, rayons());
    return { week, rows, hidden, groups, warnings, total: rows.length, checked: rows.filter((r) => r.checked).length };
  }

  function dishUsage(dishId) { return P.usage(index()).get(dishId) || []; }

  function weekStats(week) {
    const idx = index();
    const st = { planned: 0, todo: 0, free: 0, cooks: 0, leftovers: 0, custom: 0, warnings: 0 };
    for (const slot of week.slots) {
      if (slot.state === 'free') st.free++;
      else if (slot.entries.length) st.planned++;
      else st.todo++;
      for (const e of slot.entries) {
        if (e.attachTo) continue;
        const role = P.roleOf(idx, e);
        if (role === 'cook') st.cooks++;
        else if (role === 'leftover' || role === 'fridge') st.leftovers++;
        else st.custom++;
      }
    }
    for (const p of week.preparations) {
      const info = P.infoOf(idx, p.id);
      if (!info) continue;
      const s = P.statusOf(info, state.dishes, state.settings);
      if (s.over || s.late) st.warnings++;
    }
    return st;
  }

  /** Restes encore disponibles (portions > 0) dans les préparations de la semaine. */
  function availableLeftovers(week) {
    const idx = index();
    const out = [];
    for (const p of week.preparations) {
      if (p.role === 'side') continue;
      const info = P.infoOf(idx, p.id);
      if (!info) continue;
      const s = P.statusOf(info, state.dishes, state.settings);
      if (s.remaining >= 1 - P.EPS && s.dish && s.dish.servicesPerBatch > 1) out.push({ info, status: s });
    }
    return out;
  }

  /* ================= Écriture : semaines ================= */

  /**
   * Remet les semaines en cohérence et enregistre celles qui ont changé.
   * Fige les plats des semaines archivées et oublie les corrections de courses obsolètes.
   */
  async function commitWeeks(changedIds, reason = 'weeks') {
    // Une annulation ne vaut que pour la modification qui l'a enregistrée.
    if (!pendingUndo) state.undo = null;
    pendingUndo = false;
    const all = weeksList();
    const changed = new Set(changedIds);
    for (const id of P.normalize(all)) changed.add(id);
    for (const w of all) {
      if (w.status !== 'archived') continue;
      for (const p of w.preparations) {
        if (!p.snapshot && state.dishes[p.dishId]) { p.snapshot = App.dishes.snapshot(state.dishes[p.dishId]); changed.add(w.id); }
      }
    }
    indexCache = null;
    const writes = [];
    for (const id of changed) {
      const w = state.weeks[id];
      if (!w) continue;
      writes.push(['weeks', touch(w)]);
      const list = state.lists[id];
      if (list) {
        const computed = S.compute({ week: w, weeks: all, index: index(), dishesById: state.dishes, ingredientsById: state.ingredients, settings: state.settings }).rows;
        const stale = S.staleOverrideKeys(list, computed);
        if (stale.length) {
          for (const k of stale) delete list.overrides[k];
          writes.push(['shoppingLists', touch(list)]);
        }
      }
    }
    await App.repo.putMany(writes);
    emit(reason);
  }

  let pendingUndo = false;

  /** Mémorise l'état des semaines avant une modification annulable (une seule à la fois). */
  function rememberUndo(label, weekIds) {
    state.undo = { label, weeks: [...new Set(weekIds)].map((id) => clone(state.weeks[id])).filter(Boolean) };
    pendingUndo = true;
  }

  async function undo(expected) {
    const u = state.undo;
    if (!u || (expected && expected !== u)) return false;
    state.undo = null;
    for (const w of u.weeks) state.weeks[w.id] = w;
    await commitWeeks(u.weeks.map((w) => w.id), 'undo');
    return true;
  }

  async function createWeek({ startDate, shoppingDate, states }) {
    if (!D.isISO(startDate)) throw new Error('Date de début invalide.');
    if (shoppingDate && !D.isISO(shoppingDate)) throw new Error('Date des courses invalide.');
    const clash = PL.overlaps(weeksList(), startDate);
    if (clash) throw new Error(`Cette période chevauche la ${PL.weekLabel(clash).toLowerCase()}.`);
    const week = PL.buildWeek(state.settings, startDate, shoppingDate, states, now());
    if (PL.endDate(week) < D.today()) week.status = 'archived';
    const list = listFor(week.id);
    state.weeks[week.id] = week;
    await App.repo.putMany([['weeks', week], ['shoppingLists', list]]);
    state.ui.weekStart = startDate;
    emit('weeks');
    return week;
  }

  /**
   * Modifie la configuration d'une semaine.
   * setup = { startDate?, shoppingDate, states: { date: { meal: nombre de personnes (0 = libre) } } }
   * Un créneau passé en « libre » perd ses repas (la vue demande confirmation avant).
   */
  async function updateWeekSetup(weekId, setup) {
    const week = state.weeks[weekId];
    if (!week) throw new Error('Semaine introuvable.');
    if (!D.isISO(setup.shoppingDate)) throw new Error('Date des courses invalide.');
    const moveStart = setup.startDate && setup.startDate !== week.startDate;
    if (moveStart) {
      if (week.slots.some((s) => s.entries.length)) throw new Error('Vide d’abord le menu pour changer la date de début.');
      const clash = PL.overlaps(weeksList(), setup.startDate, weekId);
      if (clash) throw new Error(`Cette période chevauche la ${PL.weekLabel(clash).toLowerCase()}.`);
    }
    rememberUndo('Configuration de la semaine', [weekId]);
    if (moveStart) {
      const rebuilt = PL.buildWeek(state.settings, setup.startDate, setup.shoppingDate, null, now());
      week.startDate = setup.startDate;
      week.slots = rebuilt.slots;
      week.status = PL.endDate(week) < D.today() ? 'archived' : 'active';
      state.ui.weekStart = setup.startDate;
    }
    week.shoppingDate = setup.shoppingDate;
    const H = state.settings.householdSize;
    for (const [date, meals] of Object.entries(setup.states || {})) {
      for (const [meal, value] of Object.entries(meals)) {
        const n = PL.peopleOf(value, H);
        let slot = week.slots.find((s) => s.date === date && s.meal === meal);
        if (!slot) {
          if (!n) continue;
          slot = PL.makeSlot(date, meal, 'todo', n);
          week.slots.push(slot);
          continue;
        }
        if (!n) {
          if (slot.state !== 'free') { slot.state = 'free'; slot.entries = []; slot.locked = false; }
          continue;
        }
        if (slot.state === 'free') { slot.state = 'todo'; slot.freeLabel = ''; }
        if (slot.people !== n) slot.people = n;
      }
    }
    await commitWeeks([weekId]);
  }

  async function deleteWeek(weekId) {
    if (!state.weeks[weekId]) return;
    delete state.weeks[weekId];
    delete state.lists[weekId];
    state.undo = null;
    await App.repo.removeMany([['weeks', weekId], ['shoppingLists', weekId]]);
    state.ui.weekStart = null;
    await commitWeeks([]);
  }

  async function setSlotFree(slotId, label) {
    const { week, slot } = findSlot(slotId);
    rememberUndo('Repas libre', weekIdsAround(slot));
    slot.state = 'free';
    slot.entries = [];
    slot.locked = false;
    slot.freeLabel = F.cleanText(label, 40);
    await commitWeeks([week.id]);
  }

  async function setSlotTodo(slotId) {
    const { week, slot } = findSlot(slotId);
    if (slot.state === 'free') { slot.state = 'todo'; slot.freeLabel = ''; }
    await commitWeeks([week.id]);
  }

  async function setSlotPeople(slotId, people) {
    const n = Number(people);
    if (!Number.isInteger(n) || n < 1 || n > 50) throw new Error('Le nombre de personnes doit être compris entre 1 et 50.');
    const { week, slot } = findSlot(slotId);
    slot.people = n;
    await commitWeeks([week.id]);
  }

  async function toggleLock(slotId) {
    const { week, slot } = findSlot(slotId);
    slot.locked = !slot.locked;
    await commitWeeks([week.id]);
    return slot.locked;
  }

  /** Semaines concernées par un créneau et les préparations qu'il contient. */
  function weekIdsAround(slot) {
    const ids = new Set();
    const idx = index();
    const found = PL.findSlot(weeksList(), slot.id);
    if (found) ids.add(found.week.id);
    for (const e of slot.entries) {
      const info = e.kind === 'prep' ? P.infoOf(idx, e.prepId) : null;
      if (info) { ids.add(info.week.id); info.entries.forEach((r) => ids.add(r.week.id)); }
    }
    return [...ids];
  }

  /* ================= Écriture : menu ================= */

  function requireDish(dishId) {
    const d = state.dishes[dishId];
    if (!d || d.deleted) throw new Error('Ce plat n’existe plus.');
    return d;
  }

  const kidsCount = () => Math.max(0, Number(state.settings.kidsCount) || 0);

  /**
   * Nouvelle préparation pour `people` personnes, un repas.
   * Un accompagnement est compté par repas (sa recette peut en donner plusieurs).
   */
  function newPrep(dish, people, extra = {}) {
    const unit = dish.servings * (extra.role === 'side' ? dish.servicesPerBatch : 1);
    return { id: uid(), dishId: dish.id, factor: people / unit, snapshot: null, createdAt: now(), ...extra };
  }

  /**
   * Quand le nombre de personnes qui mangent le plat principal change (petits servis à part),
   * adapte les cuissons du créneau dont la quantité suivait l'ancien nombre.
   */
  function refitSlot(slot, before) {
    const after = P.adultsOf(slot);
    if (after === before) return;
    const idx = P.buildIndex(weeksList());
    for (const e of slot.entries) {
      if (e.kind !== 'prep' || e.forKids) continue;
      const info = P.infoOf(idx, e.prepId);
      if (!info || info.entries[0].entry !== e) continue;
      const dish = state.dishes[info.prep.dishId];
      if (!dish || info.prep.snapshot) continue;
      const unit = dish.servings * (info.prep.role === 'side' ? dish.servicesPerBatch : 1);
      if (Math.abs(info.prep.factor - before / unit) < 1e-6) info.prep.factor = after / unit;
    }
  }

  const openSlot = (slot) => { if (slot.state === 'free') { slot.state = 'todo'; slot.freeLabel = ''; } };

  /**
   * Ajoute une nouvelle préparation d'un plat sur un créneau.
   * opts.attachTo : id de l'entrée principale (accompagnement ou plat des petits)
   * opts.forKids  : plat servi aux petits seulement
   */
  async function addDish(slotId, dishId, opts = {}) {
    const { week, slot } = findSlot(slotId);
    const dish = requireDish(dishId);
    openSlot(slot);
    const before = P.adultsOf(slot);
    const extra = {};
    const entry = { id: uid(), kind: 'prep' };
    let people = before;
    if (opts.forKids) {
      people = kidsCount() || 1;
      extra.role = 'kids';
      entry.forKids = true;
      entry.people = people;
    } else if (opts.attachTo) {
      extra.role = 'side';
    }
    if (opts.attachTo) {
      const main = slot.entries.find((e) => e.id === opts.attachTo);
      if (!main) throw new Error('Le plat principal n’est plus dans ce créneau.');
      entry.attachTo = main.id;
      if (!opts.forKids && main.kind === 'prep') extra.pairedWith = main.prepId;
    }
    const prep = newPrep(dish, people, extra);
    week.preparations.push(prep);
    entry.prepId = prep.id;
    slot.entries.push(entry);
    if (opts.forKids) refitSlot(slot, before);
    await commitWeeks([week.id]);
    return prep;
  }

  /** Accroche aux restes d'un plat ceux de son accompagnement, s'il en reste assez. */
  function attachPairedSide(slot, entry, prepId) {
    const idx = P.buildIndex(weeksList());
    const side = P.pairedSideFor(idx, prepId, slot, P.adultsOf(slot), state.dishes, state.settings);
    if (side) slot.entries.push({ id: uid(), kind: 'prep', prepId: side.prep.id, attachTo: entry.id });
  }

  /** Sert les restes d'une préparation existante sur un créneau (aucun achat). */
  async function addLeftover(slotId, prepId) {
    const { week, slot } = findSlot(slotId);
    const info = P.infoOf(index(), prepId);
    if (!info) throw new Error('Cette préparation n’existe plus.');
    if (info.entries.some((r) => r.slot.id === slotId)) throw new Error('Ce créneau sert déjà ce plat.');
    openSlot(slot);
    const entry = { id: uid(), kind: 'prep', prepId };
    slot.entries.push(entry);
    attachPairedSide(slot, entry, prepId);
    await commitWeeks([week.id, info.week.id]);
  }

  /** Restes du frigo non prévus dans l'appli (aucun achat). */
  async function addFreeLeftover(slotId, name) {
    const { week, slot } = findSlot(slotId);
    openSlot(slot);
    slot.entries.push({ id: uid(), kind: 'leftover', name: F.cleanText(name, 60) });
    await commitWeeks([week.id]);
  }

  /**
   * Remplace un repas par des restes (et retire son accompagnement et le plat des petits).
   * choice = { prepId } pour les restes d'un plat du menu, ou { name } pour des restes du frigo.
   */
  async function replaceWithLeftovers(slotId, entryId, choice) {
    const { week, slot } = findSlot(slotId);
    const pos = slot.entries.findIndex((e) => e.id === entryId);
    if (pos < 0) throw new Error('Ce repas n’existe plus.');
    const old = slot.entries[pos];
    let info = null;
    if (choice.prepId) {
      info = P.infoOf(index(), choice.prepId);
      if (!info) throw new Error('Cette préparation n’existe plus.');
      if (old.kind === 'prep' && old.prepId === choice.prepId) throw new Error('Ce repas sert déjà ce plat.');
      if (info.entries.some((r) => r.slot.id === slotId && r.entry.id !== entryId && r.entry.attachTo !== entryId)) throw new Error('Ce créneau sert déjà ce plat.');
    }
    rememberUndo('Remplacé par des restes', weekIdsAround(slot).concat(info ? [info.week.id] : []));
    const before = P.adultsOf(slot);
    slot.entries = slot.entries.filter((e) => e.id !== entryId && e.attachTo !== entryId);
    const entry = choice.prepId
      ? { id: uid(), kind: 'prep', prepId: choice.prepId }
      : { id: uid(), kind: 'leftover', name: F.cleanText(choice.name, 60) };
    slot.entries.splice(Math.min(pos, slot.entries.length), 0, entry);
    if (choice.prepId) attachPairedSide(slot, entry, choice.prepId);
    refitSlot(slot, before);
    await commitWeeks([week.id].concat(info ? [info.week.id] : []));
  }

  /** Résout des lignes { name, qty, unit } en lignes du catalogue, en créant les ingrédients manquants. */
  function resolveLines(lines, writes) {
    const known = ingredientsList();
    return lines.map((line) => {
      const name = F.cleanText(line.name, 80);
      let ing = App.catalog.findIngredient(known, name);
      if (!ing) {
        ing = App.catalog.makeIngredient(name, line.unit, now());
        state.ingredients[ing.id] = ing;
        known.push(ing);
        writes.push(['ingredients', ing]);
      }
      return { ingredientId: ing.id, qty: U.parseQty(line.qty), unit: line.unit };
    });
  }

  /** Repas hors bibliothèque, avec ingrédients facultatifs. */
  async function addCustom(slotId, { name, ingredients }) {
    const clean = F.cleanText(name, 80);
    if (!clean) throw new ValidationError({ name: 'Donne un nom à ce repas.' });
    const lineErrors = App.dishes.validateForm({ name: clean, servings: 1, servicesPerBatch: 1, meals: ['lunch'], ingredients: ingredients || [] });
    delete lineErrors.name;
    if (Object.keys(lineErrors).length) throw new ValidationError(lineErrors);
    const { week, slot } = findSlot(slotId);
    const writes = [];
    const lines = resolveLines(ingredients || [], writes);
    if (slot.state === 'free') { slot.state = 'todo'; slot.freeLabel = ''; }
    slot.entries.push({ id: uid(), kind: 'custom', name: clean, ingredients: lines });
    if (writes.length) await App.repo.putMany(writes);
    await commitWeeks([week.id]);
  }

  /** Retire une entrée et ce qui l'accompagne (accompagnement, plat des petits). */
  function dropEntry(slot, entryId) {
    const before = P.adultsOf(slot);
    slot.entries = slot.entries.filter((e) => e.id !== entryId && e.attachTo !== entryId);
    refitSlot(slot, before);
  }

  async function removeEntry(slotId, entryId) {
    const { week, slot } = findSlot(slotId);
    const entry = slot.entries.find((e) => e.id === entryId);
    if (!entry) return;
    rememberUndo('Repas retiré', weekIdsAround(slot));
    dropEntry(slot, entryId);
    await commitWeeks([week.id]);
  }

  /** Retire une préparation et tous ses repas (cuisson et restes), avec leurs accompagnements. */
  async function removePreparation(prepId) {
    const info = P.infoOf(index(), prepId);
    if (!info) return;
    const ids = [info.week.id, ...info.entries.map((r) => r.week.id)];
    rememberUndo('Repas retirés', ids);
    for (const r of info.entries) dropEntry(r.slot, r.entry.id);
    await commitWeeks(ids);
  }

  /**
   * Après un changement de plat, retire ce qui ne va plus avec lui :
   * l'accompagnement si le plat n'est plus « à accompagner », le plat des petits s'ils le mangent.
   */
  function pruneAttached(slot, entryId, dish) {
    const before = P.adultsOf(slot);
    const keepSide = App.dishes.kindOf(dish) === 'main';
    const keepKids = App.dishes.kidsOf(dish) === 'avoid';
    slot.entries = slot.entries.filter((e) => e.attachTo !== entryId || (e.forKids ? keepKids : keepSide));
    refitSlot(slot, before);
  }

  /** Remplace un repas (cuisson, restes ou hors bibliothèque) par une nouvelle préparation d'un autre plat. */
  async function replaceEntry(slotId, entryId, dishId) {
    const { week, slot } = findSlot(slotId);
    const dish = requireDish(dishId);
    const pos = slot.entries.findIndex((e) => e.id === entryId);
    if (pos < 0) throw new Error('Ce repas n’existe plus.');
    rememberUndo('Plat remplacé', weekIdsAround(slot));
    const old = slot.entries[pos];
    const entry = { id: uid(), kind: 'prep' };
    if (old.forKids) { entry.forKids = true; entry.people = old.people; }
    if (old.attachTo) entry.attachTo = old.attachTo;
    const extra = old.forKids ? { role: 'kids' } : old.attachTo ? { role: 'side' } : {};
    const prep = newPrep(dish, old.forKids ? old.people : P.adultsOf(slot), extra);
    if (extra.role === 'side') {
      const main = slot.entries.find((e) => e.id === old.attachTo);
      if (main && main.kind === 'prep') prep.pairedWith = main.prepId;
    }
    entry.prepId = prep.id;
    week.preparations.push(prep);
    slot.entries.splice(pos, 1, entry);
    for (const e of slot.entries) if (e.attachTo === old.id) e.attachTo = entry.id;
    if (!old.attachTo && !old.forKids) pruneAttached(slot, entry.id, dish);
    await commitWeeks([week.id]);
  }

  /** Change le plat d'une préparation : ses restes suivent. */
  async function replacePrepDish(prepId, dishId) {
    const info = P.infoOf(index(), prepId);
    if (!info) throw new Error('Cette préparation n’existe plus.');
    const dish = requireDish(dishId);
    rememberUndo('Plat remplacé', info.entries.map((r) => r.week.id).concat(info.week.id));
    info.prep.dishId = dish.id;
    info.prep.snapshot = null;
    const first = info.entries[0];
    const people = P.entryPeople(first.slot, first.entry);
    const unit = dish.servings * (info.prep.role === 'side' ? dish.servicesPerBatch : 1);
    info.prep.factor = people / unit;
    if (!info.prep.role) for (const r of info.entries) pruneAttached(r.slot, r.entry.id, dish);
    await commitWeeks([info.week.id, ...info.entries.map((r) => r.week.id)]);
  }

  async function setPrepFactor(prepId, factor) {
    const f = Number(factor);
    if (!(f > 0) || f > 20) throw new Error('Le coefficient doit être compris entre 0,1 et 20.');
    const info = P.infoOf(index(), prepId);
    if (!info) throw new Error('Cette préparation n’existe plus.');
    info.prep.factor = Math.round(f * 1000) / 1000;
    await commitWeeks([info.week.id]);
  }

  /**
   * Déplace un repas vers un autre créneau.
   * mode 'add' : ajouté aux repas du créneau cible ; 'swap' : échange avec ses repas.
   */
  async function moveEntry(fromSlotId, entryId, toSlotId, mode = 'add') {
    if (fromSlotId === toSlotId) return;
    const a = findSlot(fromSlotId);
    const b = findSlot(toSlotId);
    const moving = a.slot.entries.find((e) => e.id === entryId);
    if (!moving) throw new Error('Ce repas n’existe plus.');
    // le plat part avec son accompagnement et le plat des petits
    const group = a.slot.entries.filter((e) => e === moving || e.attachTo === moving.id);
    const targetPreps = new Set(b.slot.entries.filter((e) => e.kind === 'prep').map((e) => e.prepId));
    if (group.some((e) => e.kind === 'prep' && targetPreps.has(e.prepId))) {
      throw new Error('Le créneau choisi sert déjà ce plat.');
    }
    rememberUndo('Repas déplacé', weekIdsAround(a.slot).concat(weekIdsAround(b.slot)));
    const beforeA = P.adultsOf(a.slot);
    const beforeB = P.adultsOf(b.slot);
    a.slot.entries = a.slot.entries.filter((e) => !group.includes(e));
    if (moving.attachTo) delete moving.attachTo;
    openSlot(b.slot);
    if (mode === 'swap') {
      const displaced = b.slot.entries;
      b.slot.entries = group;
      openSlot(a.slot);
      a.slot.entries.push(...displaced);
    } else {
      b.slot.entries.push(...group);
    }
    refitSlot(a.slot, beforeA);
    refitSlot(b.slot, beforeB);
    await commitWeeks([a.week.id, b.week.id]);
  }

  /** Transforme un repas de restes en nouvelle préparation (avec ses propres achats). */
  async function detachEntry(slotId, entryId) {
    const { week, slot } = findSlot(slotId);
    const entry = slot.entries.find((e) => e.id === entryId);
    if (!entry || entry.kind !== 'prep') return;
    const info = P.infoOf(index(), entry.prepId);
    const dish = P.dishFor(info, state.dishes);
    if (!dish || !state.dishes[info.prep.dishId]) throw new Error('Le plat d’origine n’existe plus.');
    const extra = info.prep.role ? { role: info.prep.role } : {};
    const prep = newPrep(state.dishes[info.prep.dishId], P.entryPeople(slot, entry), extra);
    week.preparations.push(prep);
    entry.prepId = prep.id;
    // l'accompagnement des restes devient lui aussi une nouvelle cuisson
    for (const e of slot.entries) {
      if (e.attachTo !== entry.id || e.forKids || e.kind !== 'prep') continue;
      const sInfo = P.infoOf(index(), e.prepId);
      const sDish = sInfo && state.dishes[sInfo.prep.dishId];
      if (!sDish || sInfo.entries[0].entry === e) continue;
      const sp = newPrep(sDish, P.adultsOf(slot), { role: 'side', pairedWith: prep.id });
      week.preparations.push(sp);
      e.prepId = sp.id;
    }
    await commitWeeks([week.id, info.week.id]);
  }

  /**
   * Génère le menu (créneaux vides, tout, ou créneaux choisis).
   * Renvoie le rapport du générateur.
   */
  async function generateWeek(weekId, opts = {}) {
    const res = App.generator.generate({
      weeks: weeksList(), weekId, dishesById: state.dishes, settings: state.settings,
      mode: opts.mode || 'fill', slotIds: opts.slotIds || null, seed: opts.seed
    });
    rememberUndo('Menu généré', res.changedIds);
    for (const w of res.weeks) if (res.changedIds.includes(w.id)) state.weeks[w.id] = w;
    await commitWeeks(res.changedIds);
    return res.report;
  }

  /* ================= Écriture : plats et catalogue ================= */

  /**
   * Enregistre un plat depuis le formulaire.
   * form = { name, categoryId, kind, solo, kids, description, prepTimeMin, servings, servicesPerBatch, meals[],
   *          favorite, targetEveryDays, ingredients: [{ name, qty, unit }], photoBlob?, removePhoto?, kidsCount? }
   */
  async function saveDish(form, existingId) {
    const errors = App.dishes.validateForm(form);
    if (form.kidsCount != null && form.kidsCount !== '') {
      const k = Number(form.kidsCount);
      if (!Number.isInteger(k) || k < 1 || k > 10) errors.kidsCount = 'Indique le nombre de jeunes enfants (1 à 10).';
    }
    if (Object.keys(errors).length) throw new ValidationError(errors);
    const writes = [];
    if (form.kidsCount != null && form.kidsCount !== '') {
      state.settings.kidsCount = Number(form.kidsCount);
      writes.push(['settings', touch(state.settings)]);
    }
    const dish = existingId ? clone(state.dishes[existingId]) : App.dishes.newDish(state.settings, now());
    if (!dish) throw new Error('Ce plat n’existe plus.');
    dish.name = F.cleanText(form.name, 80);
    dish.categoryId = state.categories[form.categoryId] ? form.categoryId : App.catalog.CAT_AUTRE;
    dish.kind = App.dishes.isKind(form.kind) ? form.kind : App.dishes.kindOf(dish);
    dish.kids = App.dishes.isKids(form.kids) ? form.kids : App.dishes.kidsOf(dish);
    dish.solo = !!form.solo;
    dish.description = String(form.description || '').trim().slice(0, 2000);
    dish.prepTimeMin = form.prepTimeMin === '' || form.prepTimeMin == null ? null : Number(form.prepTimeMin);
    dish.servings = Number(form.servings);
    dish.servicesPerBatch = Number(form.servicesPerBatch);
    dish.meals = D.MEALS.filter((m) => form.meals.includes(m));
    dish.favorite = !!form.favorite;
    dish.targetEveryDays = Number(form.targetEveryDays) > 0 ? Number(form.targetEveryDays) : null;
    dish.ingredients = resolveLines(form.ingredients || [], writes);
    const oldPhoto = dish.photoId;
    if (form.photoBlob) {
      dish.photoId = uid();
      await App.repo.savePhoto(dish.photoId, form.photoBlob);
    } else if (form.removePhoto) {
      dish.photoId = null;
    }
    state.dishes[dish.id] = touch(dish);
    writes.push(['dishes', dish]);
    await App.repo.putMany(writes);
    if (oldPhoto && oldPhoto !== dish.photoId) await removePhotoIfUnused(oldPhoto);
    await commitWeeks([], 'dishes');
    return dish;
  }

  async function removePhotoIfUnused(photoId) {
    const used = alive(state.dishes).some((d) => d.photoId === photoId);
    if (!used) { try { await App.repo.deletePhoto(photoId); } catch (e) { /* stockage sans photos */ } }
  }

  async function duplicateDish(dishId) {
    const copy = App.dishes.duplicate(requireDish(dishId), now());
    state.dishes[copy.id] = copy;
    await App.repo.put('dishes', copy);
    emit('dishes');
    return copy;
  }

  async function patchDish(dishId, patch) {
    const dish = requireDish(dishId);
    Object.assign(dish, patch);
    await App.repo.put('dishes', touch(dish));
    emit('dishes');
    return dish;
  }

  const toggleFavorite = (id) => patchDish(id, { favorite: !requireDish(id).favorite });
  function setAvoidUntil(id, iso) {
    if (iso && !D.isISO(iso)) throw new Error('Date invalide.');
    return patchDish(id, { avoidUntil: iso || null });
  }
  const restoreDish = (id) => patchDish(id, { archived: false });
  function setDishKind(id, kind) {
    if (!App.dishes.isKind(kind)) throw new Error('Type de plat inconnu.');
    return patchDish(id, { kind });
  }
  /** Classement rapide d'un plat : type, petits, repas solo. */
  function setDishTraits(id, traits) {
    const patch = {};
    if ('kind' in traits) { if (!App.dishes.isKind(traits.kind)) throw new Error('Type de plat inconnu.'); patch.kind = traits.kind; }
    if ('kids' in traits) { if (!App.dishes.isKids(traits.kids)) throw new Error('Valeur inconnue.'); patch.kids = traits.kids; }
    if ('solo' in traits) patch.solo = !!traits.solo;
    return patchDish(id, patch);
  }

  /** La revue des types de plats (après la mise à jour) est terminée. */
  async function markTypesReviewed() {
    if (state.settings.typesReview !== 'pending') return;
    state.settings.typesReview = 'done';
    await App.repo.put('settings', touch(state.settings));
    emit('settings');
  }

  /** Nombre de repas (passés et à venir) qui utilisent un plat. */
  function dishUseCount(dishId) {
    let total = 0;
    let upcoming = 0;
    const t = D.today();
    for (const u of dishUsage(dishId)) { total++; if (u.date >= t) upcoming++; }
    return { total, upcoming };
  }

  /**
   * Supprime un plat. S'il apparaît dans un menu, il est archivé (les menus restent lisibles) ;
   * sinon il est effacé. Renvoie 'archived' ou 'deleted'.
   */
  async function deleteDish(dishId) {
    const dish = requireDish(dishId);
    if (dishUseCount(dishId).total > 0) {
      dish.archived = true;
      await App.repo.put('dishes', touch(dish));
      emit('dishes');
      return 'archived';
    }
    delete state.dishes[dishId];
    await App.repo.remove('dishes', dishId);
    if (dish.photoId) await removePhotoIfUnused(dish.photoId);
    emit('dishes');
    return 'deleted';
  }

  function ingredientUseCount(ingId) {
    let n = 0;
    for (const d of alive(state.dishes)) if (d.ingredients.some((l) => l.ingredientId === ingId)) n++;
    for (const w of weeksList()) for (const s of w.slots) for (const e of s.entries) {
      if (e.kind === 'custom' && (e.ingredients || []).some((l) => l.ingredientId === ingId)) n++;
    }
    return n;
  }

  async function updateIngredient(ingId, patch) {
    const ing = state.ingredients[ingId];
    if (!ing) throw new Error('Ingrédient introuvable.');
    if (patch.name != null) {
      const name = F.cleanText(patch.name, 80);
      if (!name) throw new Error('Le nom ne peut pas être vide.');
      const other = App.catalog.findIngredient(ingredientsList().filter((g) => g.id !== ingId), name);
      if (other) throw new Error(`« ${other.name} » existe déjà : utilise « Fusionner ».`);
      ing.name = name;
      ing.normName = F.normalizeName(name);
    }
    if (patch.categoryId && state.categories[patch.categoryId]) ing.categoryId = patch.categoryId;
    if (patch.defaultUnit && U.isUnit(patch.defaultUnit)) ing.defaultUnit = patch.defaultUnit;
    await App.repo.put('ingredients', touch(ing));
    emit('ingredients');
  }

  /** Fusionne l'ingrédient fromId dans toId (recettes, repas hors bibliothèque, listes). */
  async function mergeIngredients(fromId, toId) {
    if (fromId === toId) return;
    const from = state.ingredients[fromId];
    const to = state.ingredients[toId];
    if (!from || !to) throw new Error('Ingrédient introuvable.');
    const writes = [];
    const mergeLines = (lines) => {
      const out = [];
      for (const l of lines) {
        const line = l.ingredientId === fromId ? { ...l, ingredientId: toId } : l;
        const twin = out.find((o) => o.ingredientId === line.ingredientId && o.unit === line.unit);
        if (twin) twin.qty = Math.round((Number(twin.qty) + Number(line.qty)) * 1000) / 1000;
        else out.push({ ...line });
      }
      return out;
    };
    for (const d of alive(state.dishes)) {
      if (!d.ingredients.some((l) => l.ingredientId === fromId)) continue;
      d.ingredients = mergeLines(d.ingredients);
      writes.push(['dishes', touch(d)]);
    }
    for (const w of weeksList()) {
      let changed = false;
      for (const s of w.slots) for (const e of s.entries) {
        if (e.kind === 'custom' && (e.ingredients || []).some((l) => l.ingredientId === fromId)) { e.ingredients = mergeLines(e.ingredients); changed = true; }
      }
      for (const p of w.preparations) {
        if (p.snapshot && p.snapshot.ingredients.some((l) => l.ingredientId === fromId)) { p.snapshot.ingredients = mergeLines(p.snapshot.ingredients); changed = true; }
      }
      if (changed) writes.push(['weeks', touch(w)]);
    }
    for (const list of Object.values(state.lists)) {
      const k = `ing:${fromId}`;
      if (list.overrides[k]) { delete list.overrides[k]; writes.push(['shoppingLists', touch(list)]); }
    }
    to.aliases = [...new Set([...(to.aliases || []), from.name, ...(from.aliases || [])])];
    writes.push(['ingredients', touch(to)]);
    state.settings.excludedIngredientIds = state.settings.excludedIngredientIds.map((id) => (id === fromId ? toId : id));
    writes.push(['settings', touch(state.settings)]);
    delete state.ingredients[fromId];
    await App.repo.putMany(writes);
    await App.repo.remove('ingredients', fromId);
    await commitWeeks([], 'ingredients');
  }

  async function deleteIngredient(ingId) {
    if (ingredientUseCount(ingId) > 0) throw new Error('Cet ingrédient est utilisé : retire-le des plats ou fusionne-le avec un autre.');
    delete state.ingredients[ingId];
    await App.repo.remove('ingredients', ingId);
    emit('ingredients');
  }

  async function addCategory(type, name) {
    const clean = F.cleanText(name, 40);
    if (!clean) throw new Error('Donne un nom.');
    const list = type === 'rayon' ? rayons() : dishCategories();
    if (list.some((c) => F.normalizeName(c.name) === F.normalizeName(clean))) throw new Error(`« ${clean} » existe déjà.`);
    const cat = { id: uid(), type, name: clean, order: list.length ? Math.max(...list.map((c) => c.order || 0)) + 1 : 0, builtIn: false, createdAt: now(), updatedAt: now(), deleted: false };
    state.categories[cat.id] = cat;
    await App.repo.put('categories', cat);
    emit('categories');
    return cat;
  }

  async function renameCategory(id, name) {
    const cat = state.categories[id];
    const clean = F.cleanText(name, 40);
    if (!cat || !clean) throw new Error('Nom invalide.');
    cat.name = clean;
    await App.repo.put('categories', touch(cat));
    emit('categories');
  }

  function categoryUseCount(id) {
    const cat = state.categories[id];
    if (!cat) return 0;
    if (cat.type === 'dish') return alive(state.dishes).filter((d) => d.categoryId === id).length;
    return ingredientsList().filter((g) => g.categoryId === id).length;
  }

  async function deleteCategory(id) {
    const cat = state.categories[id];
    if (!cat) return;
    const fallback = cat.type === 'dish' ? App.catalog.CAT_AUTRE : App.catalog.RAYON_AUTRES;
    if (id === fallback) throw new Error('Cette catégorie par défaut ne peut pas être supprimée.');
    const writes = [];
    if (cat.type === 'dish') {
      for (const d of alive(state.dishes)) if (d.categoryId === id) { d.categoryId = fallback; writes.push(['dishes', touch(d)]); }
      state.settings.excludedCategoryIds = state.settings.excludedCategoryIds.filter((x) => x !== id);
    } else {
      for (const g of ingredientsList()) if (g.categoryId === id) { g.categoryId = fallback; writes.push(['ingredients', touch(g)]); }
      for (const list of Object.values(state.lists)) {
        let changed = false;
        for (const o of Object.values(list.overrides)) if (o.categoryId === id) { o.categoryId = null; changed = true; }
        for (const m of list.manualItems) if (m.categoryId === id) { m.categoryId = fallback; changed = true; }
        if (changed) writes.push(['shoppingLists', touch(list)]);
      }
      for (const r of state.settings.recurringItems) if (r.categoryId === id) r.categoryId = fallback;
    }
    writes.push(['settings', touch(state.settings)]);
    delete state.categories[id];
    await App.repo.putMany(writes);
    await App.repo.remove('categories', id);
    emit('categories');
  }

  /** Déplace un rayon (ou une catégorie) d'un cran vers le haut (-1) ou le bas (+1). */
  async function moveCategory(id, dir) {
    const cat = state.categories[id];
    if (!cat) return;
    const list = cat.type === 'rayon' ? rayons() : dishCategories();
    const i = list.indexOf(cat);
    const j = i + dir;
    if (j < 0 || j >= list.length) return;
    [list[i], list[j]] = [list[j], list[i]];
    list.forEach((c, k) => { c.order = k; touch(c); });
    await App.repo.putMany(list.map((c) => ['categories', c]));
    emit('categories');
  }

  /* ================= Écriture : préférences ================= */

  const SETTING_RULES = {
    householdSize: [1, 30, 'Le foyer compte entre 1 et 30 personnes.'],
    kidsCount: [0, 10, 'Le nombre de jeunes enfants est compris entre 0 et 10.'],
    shoppingWeekday: [0, 6, 'Jour invalide.'],
    weekStartWeekday: [0, 6, 'Jour invalide.']
  };
  const GENERATOR_RULES = {
    minGapDays: [0, 90, 'L’espacement est compris entre 0 et 90 jours.'],
    leftoverMaxDays: [0, 7, 'Le délai des restes est compris entre 0 et 7 jours.'],
    favoriteBoost: [1, 3, 'Le bonus des favoris est compris entre 1 et 3.']
  };

  async function updateSettings(patch) {
    const s = state.settings;
    for (const [k, v] of Object.entries(patch)) {
      if (SETTING_RULES[k]) {
        const [min, max, msg] = SETTING_RULES[k];
        const n = Number(v);
        if (!Number.isInteger(n) || n < min || n > max) throw new Error(msg);
        s[k] = n;
      } else if (k === 'generator') {
        for (const [gk, gv] of Object.entries(v)) {
          if (GENERATOR_RULES[gk]) {
            const [min, max, msg] = GENERATOR_RULES[gk];
            const n = Number(gv);
            if (!isFinite(n) || n < min || n > max) throw new Error(msg);
            s.generator[gk] = n;
          } else if (gk === 'avoidSameCategoryInRow') s.generator[gk] = !!gv;
          else if (gk === 'weekdayDinnerMaxPrep') s.generator[gk] = Number(gv) > 0 ? Number(gv) : null;
        }
      } else if (k === 'template') {
        s.template = clone(v);
      } else if (k === 'breakfastEnabled' || k === 'autoKidsDish') {
        s[k] = !!v;
      } else if (k === 'exportStyle') {
        if (v === 'simple' || v === 'detailed') s.exportStyle = v;
      } else if (k === 'excludedIngredientIds' || k === 'excludedCategoryIds') {
        s[k] = [...new Set(v)];
      }
    }
    await App.repo.put('settings', touch(s));
    emit('settings');
  }

  /* ================= Écriture : liste de courses ================= */

  async function saveList(list) {
    await App.repo.put('shoppingLists', touch(list));
    emit('shopping');
  }

  async function toggleCheck(weekId, row) {
    const list = listFor(weekId);
    if (row.source === 'manual') {
      const m = list.manualItems.find((x) => x.id === row.manualId);
      if (m) m.checked = !row.checked;
    } else {
      const o = list.overrides[row.key] || (list.overrides[row.key] = {});
      if (row.checked) { o.checked = false; o.checkedParts = null; }
      else { o.checked = true; o.checkedParts = Object.fromEntries(row.parts.map((p) => [p.dim, p.value])); }
    }
    await saveList(list);
  }

  async function setRowQuantity(weekId, row, qty, unit) {
    const list = listFor(weekId);
    const q = qty === '' || qty == null ? null : U.parseQty(qty);
    if (q != null && !(q > 0)) throw new Error('La quantité doit être un nombre positif.');
    if (q != null && !U.isUnit(unit)) throw new Error('Choisis une unité.');
    if (row.source === 'manual') {
      const m = list.manualItems.find((x) => x.id === row.manualId);
      if (m) { m.qty = q; m.unit = q == null ? null : unit; }
    } else if (row.source === 'recurring') {
      const item = state.settings.recurringItems.find((r) => `rec:${r.id}` === row.key);
      if (item) { item.qty = q; item.unit = q == null ? null : unit; await App.repo.put('settings', touch(state.settings)); }
    } else {
      const o = list.overrides[row.key] || (list.overrides[row.key] = {});
      if (q == null) { o.qty = null; o.unit = null; o.baseSig = null; }
      else { o.qty = q; o.unit = unit; o.baseSig = S.signature(row); }
    }
    await saveList(list);
  }

  async function setRowCategory(weekId, row, categoryId, always) {
    if (!state.categories[categoryId]) throw new Error('Rayon inconnu.');
    const list = listFor(weekId);
    if (row.source === 'manual') {
      const m = list.manualItems.find((x) => x.id === row.manualId);
      if (m) m.categoryId = categoryId;
    } else if (row.source === 'recurring') {
      const item = state.settings.recurringItems.find((r) => `rec:${r.id}` === row.key);
      if (item) { item.categoryId = categoryId; await App.repo.put('settings', touch(state.settings)); }
    } else if (always && row.ingredientId && state.ingredients[row.ingredientId]) {
      const ing = state.ingredients[row.ingredientId];
      ing.categoryId = categoryId;
      await App.repo.put('ingredients', touch(ing));
      if (list.overrides[row.key]) list.overrides[row.key].categoryId = null;
    } else {
      const o = list.overrides[row.key] || (list.overrides[row.key] = {});
      o.categoryId = categoryId;
    }
    await saveList(list);
  }

  async function setRowNote(weekId, row, note) {
    const list = listFor(weekId);
    const clean = F.cleanText(note, 200);
    if (row.source === 'manual') {
      const m = list.manualItems.find((x) => x.id === row.manualId);
      if (m) m.note = clean;
    } else {
      const o = list.overrides[row.key] || (list.overrides[row.key] = {});
      o.note = clean;
    }
    await saveList(list);
  }

  /** Retire un produit : un ajout manuel est supprimé, un produit calculé est masqué (restaurable). */
  async function removeRow(weekId, row) {
    const list = listFor(weekId);
    if (row.source === 'manual') list.manualItems = list.manualItems.filter((m) => m.id !== row.manualId);
    else (list.overrides[row.key] || (list.overrides[row.key] = {})).hidden = true;
    await saveList(list);
  }

  async function unhideRow(weekId, key) {
    const list = listFor(weekId);
    if (list.overrides[key]) list.overrides[key].hidden = false;
    await saveList(list);
  }

  async function addManualItem(weekId, { name, qty, unit, categoryId, keep }) {
    const clean = F.cleanText(name, 80);
    if (!clean) throw new ValidationError({ name: 'Donne un nom au produit.' });
    const q = qty === '' || qty == null ? null : U.parseQty(qty);
    if (q != null && !(q > 0)) throw new ValidationError({ qty: 'La quantité doit être un nombre positif.' });
    const cat = state.categories[categoryId] ? categoryId : App.catalog.guessRayon(clean);
    const item = { id: uid(), name: clean.charAt(0).toUpperCase() + clean.slice(1), qty: q, unit: q == null ? null : (U.isUnit(unit) ? unit : 'u'), categoryId: cat, note: '', checked: false };
    if (keep) {
      state.settings.recurringItems.push(item);
      await App.repo.put('settings', touch(state.settings));
      emit('settings');
    } else {
      const list = listFor(weekId);
      list.manualItems.push(item);
      await saveList(list);
    }
    return item;
  }

  /** « Garder chaque semaine » : un ajout manuel devient récurrent, et inversement. */
  async function setKeep(weekId, row, keep) {
    const list = listFor(weekId);
    if (keep && row.source === 'manual') {
      const m = list.manualItems.find((x) => x.id === row.manualId);
      if (!m) return;
      list.manualItems = list.manualItems.filter((x) => x !== m);
      state.settings.recurringItems.push({ id: m.id, name: m.name, qty: m.qty, unit: m.unit, categoryId: m.categoryId });
      if (m.checked) list.overrides[`rec:${m.id}`] = { checked: true, checkedParts: {} };
      await App.repo.put('settings', touch(state.settings));
      await saveList(list);
    } else if (!keep && row.source === 'recurring') {
      await removeRecurring(row.key.slice(4));
    }
  }

  async function removeRecurring(id) {
    state.settings.recurringItems = state.settings.recurringItems.filter((r) => r.id !== id);
    await App.repo.put('settings', touch(state.settings));
    emit('settings');
  }

  async function resetChecks(weekId) {
    const list = listFor(weekId);
    for (const o of Object.values(list.overrides)) { o.checked = false; o.checkedParts = null; }
    for (const m of list.manualItems) m.checked = false;
    await saveList(list);
  }

  /* ================= Sauvegarde ================= */

  function dataSnapshot() {
    return {
      settings: clone(state.settings),
      dishes: clone(Object.values(state.dishes)),
      ingredients: clone(Object.values(state.ingredients)),
      categories: clone(Object.values(state.categories)),
      weeks: clone(Object.values(state.weeks)),
      shoppingLists: clone(Object.values(state.lists))
    };
  }

  async function exportBackup(includePhotos) {
    let photos = [];
    if (includePhotos) {
      for (const p of await App.repo.allPhotos()) {
        if (p && p.blob) photos.push({ id: p.id, type: p.blob.type, dataUrl: await App.backup.blobToDataUrl(p.blob) });
      }
    }
    const out = App.backup.buildExport(dataSnapshot(), photos);
    state.meta.app.lastBackupAt = now();
    await App.repo.put('meta', state.meta.app);
    emit('meta');
    return out;
  }

  /** Importe une sauvegarde déjà validée. mode : 'replace' | 'merge'. */
  async function importBackup(obj, mode) {
    const check = App.backup.validate(obj);
    if (!check.ok) throw new Error(check.errors.join(' '));
    const incoming = App.migrations.migrate(obj.data, check.version);
    const safety = { key: 'safety-backup', createdAt: now(), reason: 'import', schemaVersion: App.migrations.CURRENT_VERSION, data: dataSnapshot() };
    const data = mode === 'merge' ? App.backup.mergeData(dataSnapshot(), incoming) : incoming;
    const meta = { app: { ...state.meta.app, schemaVersion: App.migrations.CURRENT_VERSION }, 'safety-backup': safety };
    await App.repo.replaceAll(data, meta);
    if (Array.isArray(obj.photos) && obj.photos.length && state.storage === 'indexeddb') {
      const writes = obj.photos.map((p) => ['photos', { id: p.id, blob: App.backup.dataUrlToBlob(p.dataUrl), type: p.type, createdAt: now() }]);
      await App.repo.putMany(writes);
    }
    hydrate(data, meta);
    state.undo = null;
    state.ui.weekStart = null;
    emit('import');
    return check.summary;
  }

  function safetyBackupInfo() {
    const s = state.meta['safety-backup'];
    return s ? { createdAt: s.createdAt, reason: s.reason || 'import', dishes: (s.data.dishes || []).filter((d) => d && !d.deleted).length, weeks: (s.data.weeks || []).length } : null;
  }

  async function restoreSafetyBackup() {
    const s = state.meta['safety-backup'];
    if (!s) throw new Error('Aucune copie de sécurité disponible.');
    const current = { key: 'safety-backup', createdAt: now(), reason: 'restore', schemaVersion: App.migrations.CURRENT_VERSION, data: dataSnapshot() };
    const meta = { app: state.meta.app, 'safety-backup': current };
    // La copie peut dater d'un ancien format (copie faite avant une mise à jour) : on la remet au format actuel.
    const data = App.migrations.migrate(s.data, s.schemaVersion || 1);
    await App.repo.replaceAll(data, meta);
    hydrate(data, meta);
    state.ui.weekStart = null;
    emit('import');
  }

  /** Efface tout et repart des valeurs par défaut. */
  async function resetAll() {
    const t = now();
    const data = { settings: PL.defaultSettings(t), dishes: [], ingredients: [], categories: App.catalog.defaultCategories(t), weeks: [], shoppingLists: [] };
    const meta = { app: { key: 'app', schemaVersion: App.migrations.CURRENT_VERSION, deviceId: uid(), createdAt: t, lastBackupAt: null, persistAsked: state.meta.app && state.meta.app.persistAsked } };
    await App.repo.replaceAll(data, meta);
    try { await App.repo.replacePhotos([]); } catch (e) { /* sans photos */ }
    hydrate(data, meta);
    state.ui.weekStart = null;
    state.undo = null;
    emit('import');
  }

  /** Ajoute les plats d'exemple absents de la bibliothèque. Renvoie le nombre ajouté. */
  async function loadSamples() {
    const writes = [];
    let added = 0;
    const existing = new Set(alive(state.dishes).map((d) => F.normalizeName(d.name)));
    for (const [name, cat, servings, services, minutes, favorite, lines, options] of App.samples.SAMPLE_DISHES) {
      if (existing.has(F.normalizeName(name))) continue;
      const dish = App.dishes.newDish(state.settings, now());
      const o = options || {};
      Object.assign(dish, {
        name, categoryId: state.categories[cat] ? cat : App.catalog.CAT_AUTRE, servings, servicesPerBatch: services, prepTimeMin: minutes, favorite,
        kind: o.kind || App.catalog.inferKind(cat), kids: o.kids || 'ok', solo: !!o.solo
      });
      dish.ingredients = resolveLines(lines.map(([n, q, u]) => ({ name: n, qty: q, unit: u })), writes);
      state.dishes[dish.id] = dish;
      writes.push(['dishes', dish]);
      added++;
    }
    await App.repo.putMany(writes);
    emit('dishes');
    return added;
  }

  /* ================= Démarrage ================= */

  function hydrate(data, meta) {
    const defaults = PL.defaultSettings(now());
    const s = data.settings || defaults;
    state.settings = { ...defaults, ...s, generator: { ...defaults.generator, ...(s.generator || {}) }, template: { ...defaults.template, ...(s.template || {}) } };
    for (const k of ['excludedIngredientIds', 'excludedCategoryIds', 'recurringItems']) if (!Array.isArray(state.settings[k])) state.settings[k] = [];
    const toMap = (list) => Object.fromEntries((list || []).filter((x) => x && x.id).map((x) => [x.id, x]));
    state.dishes = toMap(data.dishes);
    for (const d of Object.values(state.dishes)) App.dishes.withDefaults(d);
    state.ingredients = toMap(data.ingredients);
    state.categories = toMap(data.categories);
    state.weeks = toMap(data.weeks);
    state.lists = toMap(data.shoppingLists);
    for (const list of Object.values(state.lists)) { list.overrides = list.overrides || {}; list.manualItems = list.manualItems || []; }
    for (const c of App.catalog.defaultCategories(now())) if (!state.categories[c.id] && (c.id === App.catalog.RAYON_AUTRES || c.id === App.catalog.CAT_AUTRE)) state.categories[c.id] = c;
    state.meta = meta || {};
    indexCache = null;
  }

  /** Fige les semaines terminées (copie des plats) pour garder un historique exact. */
  async function archivePastWeeks() {
    const t = D.today();
    const ids = [];
    for (const w of weeksList()) {
      if (w.status !== 'archived' && PL.endDate(w) < t) { w.status = 'archived'; ids.push(w.id); }
    }
    if (ids.length) await commitWeeks(ids);
  }

  async function requestPersistence() {
    try {
      if (!navigator.storage || !navigator.storage.persisted) return;
      state.persisted = await navigator.storage.persisted();
      if (!state.persisted && !state.meta.app.persistAsked && navigator.storage.persist) {
        state.persisted = await navigator.storage.persist();
        state.meta.app.persistAsked = true;
        await App.repo.put('meta', state.meta.app);
      }
    } catch (e) { /* non pris en charge */ }
  }

  async function init(options = {}) {
    state.storage = await App.db.open(options);
    let data = await App.repo.loadAll();
    let meta = data.meta || {};
    if (!data.settings) {
      const t = now();
      data = { settings: PL.defaultSettings(t), dishes: [], ingredients: [], categories: App.catalog.defaultCategories(t), weeks: [], shoppingLists: [] };
      meta = { app: { key: 'app', schemaVersion: App.migrations.CURRENT_VERSION, deviceId: uid(), createdAt: t, lastBackupAt: null, persistAsked: false } };
      await App.repo.replaceAll(data, meta);
    } else {
      meta.app = meta.app || { key: 'app', schemaVersion: 1, deviceId: uid(), createdAt: now(), lastBackupAt: null };
      const version = meta.app.schemaVersion || 1;
      if (version < App.migrations.CURRENT_VERSION) {
        const snapshot = { settings: data.settings, dishes: data.dishes, ingredients: data.ingredients, categories: data.categories, weeks: data.weeks, shoppingLists: data.shoppingLists };
        meta['safety-backup'] = { key: 'safety-backup', createdAt: now(), reason: 'update', schemaVersion: version, data: clone(snapshot) };
        data = App.migrations.migrate(snapshot, version);
        meta.app.schemaVersion = App.migrations.CURRENT_VERSION;
        await App.repo.replaceAll(data, meta);
      } else if (version > App.migrations.CURRENT_VERSION) {
        state.error = 'Ces données viennent d’une version plus récente de l’application. Mets-la à jour avant de modifier quoi que ce soit.';
      }
    }
    hydrate(data, meta);
    await archivePastWeeks();
    if (!options.skipPersist) await requestPersistence();
    state.ready = true;
    emit('ready');
  }

  App.store = {
    state, ValidationError,
    subscribe, emit, registerFlush, flush, init,
    // lecture
    weeksList, index, rayons, dishCategories, categoryName, ingredientsList, dishList, weekByStart,
    currentWeek, selectedStart, selectWeekStart, findSlot, listFor, shoppingFor, dishUsage, dishUseCount,
    weekStats, availableLeftovers, ingredientUseCount, categoryUseCount, safetyBackupInfo,
    // semaines et menu
    createWeek, updateWeekSetup, deleteWeek, setSlotFree, setSlotTodo, setSlotPeople, toggleLock,
    addDish, addLeftover, addFreeLeftover, replaceWithLeftovers, addCustom, removeEntry, removePreparation,
    replaceEntry, replacePrepDish, setPrepFactor, moveEntry, detachEntry, generateWeek, undo,
    // plats et catalogue
    saveDish, duplicateDish, toggleFavorite, setAvoidUntil, restoreDish, deleteDish, setDishKind, setDishTraits, markTypesReviewed,
    updateIngredient, mergeIngredients, deleteIngredient,
    addCategory, renameCategory, deleteCategory, moveCategory,
    // préférences
    updateSettings,
    // courses
    toggleCheck, setRowQuantity, setRowCategory, setRowNote, removeRow, unhideRow, addManualItem,
    setKeep, removeRecurring, resetChecks,
    // sauvegarde
    dataSnapshot, exportBackup, importBackup, restoreSafetyBackup, resetAll, loadSamples
  };
})(window.App = window.App || {});
