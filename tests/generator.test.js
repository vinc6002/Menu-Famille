/* Tests : générateur de menus */
group('Générateur de menus', () => {
  const P = App.prep;
  const D = App.dates;
  const PL = App.planning;

  function dishIdsOf(w, week) {
    const idx = P.buildIndex(w.weeks);
    const ids = [];
    for (const s of week.slots) for (const e of s.entries) if (e.kind === 'prep') ids.push(P.infoOf(idx, e.prepId).prep.dishId);
    return ids;
  }

  function samples(w) {
    for (const [name, cat, servings, services, , favorite, lines, o] of App.samples.SAMPLE_DISHES) {
      w.dish(name, { servings, services, category: cat, favorite, lines, ...(o || {}) });
    }
  }

  test('ne propose jamais de plat absent de la bibliothèque', () => {
    const w = fixtures.world();
    samples(w);
    const { week } = w.generate(w.week());
    for (const id of dishIdsOf(w, week)) assert(w.dishes[id], `plat inconnu ${id}`);
  });

  test('bibliothèque vide : créneaux laissés à planifier, avec la raison', () => {
    const w = fixtures.world();
    const { week, report } = w.generate(w.week());
    eq(week.preparations.length, 0);
    assert(report.empty.length > 0);
    assert(/Bibliothèque vide/.test(report.empty[0].reason));
    assert(week.slots.every((s) => s.state !== 'planned'));
  });

  test('restes proposés automatiquement après la cuisson, jamais au repas suivant', () => {
    for (let seed = 1; seed <= 25; seed++) {
      const ww = fixtures.world();
      const c = ww.carbonara(); ww.pouletRiz(); ww.dish('Soupe', { category: 'cat-soupe', lines: [['Carottes', 1, 'kg']] });
      const { week } = ww.generate(ww.week(), { seed });
      const idx = P.buildIndex(ww.weeks);
      const chrono = PL.sortedSlots(week);
      for (const p of week.preparations.filter((x) => x.dishId === c.id)) {
        const info = P.infoOf(idx, p.id);
        const st = P.statusOf(info, ww.dishes, ww.settings);
        assert(!st.over, `seed ${seed} : plus de portions servies que préparées`);
        if (info.entries.length > 1) {
          const cook = info.entries[0].slot;
          const lo = info.entries[1].slot;
          assert(D.compareSlot(lo, cook) > 0, 'restes après la cuisson');
          assert(PL.neighborMeal(chrono, cook, 1) !== lo, `seed ${seed} : restes au repas immédiatement suivant`);
          assert(D.diffDays(cook.date, lo.date) <= 2, 'restes dans le délai');
        }
      }
    }
  });

  test('exemple : carbonara samedi midi → restes dimanche midi', () => {
    let found = false;
    for (let seed = 1; seed <= 60 && !found; seed++) {
      const w = fixtures.world();
      const c = w.carbonara(); w.pouletRiz();
      const { week } = w.generate(w.week(), { seed });
      const sat = w.slot(week, '2026-12-05', 'lunch');
      const idx = P.buildIndex(w.weeks);
      const e = sat.entries[0];
      if (e && P.infoOf(idx, e.prepId).prep.dishId === c.id) {
        const info = P.infoOf(idx, e.prepId);
        eq(info.entries.length, 2, 'un repas de restes');
        eq(info.entries[1].slot.date, '2026-12-06');
        eq(info.entries[1].slot.meal, 'lunch', 'même repas le lendemain');
        found = true;
      }
    }
    assert(found, 'aucune graine ne place la carbonara samedi midi');
  });

  test('tous les créneaux à prévoir sont remplis quand la bibliothèque suffit', () => {
    const w = fixtures.world();
    samples(w);
    const { week, report } = w.generate(w.week());
    eq(report.empty.length, 0);
    assert(week.slots.filter((s) => s.state !== 'free').every((s) => s.entries.length > 0));
  });

  test('diversité : pas deux cuissons du même plat dans la semaine avec 10 plats', () => {
    const w = fixtures.world();
    samples(w);
    const { week } = w.generate(w.week(), { seed: 7 });
    const ids = week.preparations.map((p) => p.dishId);
    eq(new Set(ids).size, ids.length);
  });

  test('repas libres et verrouillés intacts', () => {
    const w = fixtures.world();
    samples(w);
    const wk = w.week();
    const pr = Object.values(w.dishes).find((d) => d.name === 'Poulet et riz');
    w.cook(wk, '2026-12-07', 'dinner', pr);
    w.slot(wk, '2026-12-07', 'dinner').locked = true;
    const { week } = w.generate(wk, { mode: 'all' });
    const locked = w.slot(week, '2026-12-07', 'dinner');
    eq(locked.entries.length, 1);
    eq(P.infoOf(P.buildIndex(w.weeks), locked.entries[0].prepId).prep.dishId, pr.id);
    assert(week.slots.filter((s) => s.state === 'free').every((s) => s.entries.length === 0));
  });

  test('régénération partielle : seuls les créneaux choisis changent', () => {
    const w = fixtures.world();
    samples(w);
    const first = w.generate(w.week(), { seed: 3 }).week;
    const before = JSON.stringify(first.slots.map((s) => [s.id, s.entries.map((e) => e.id)]));
    const target = first.slots.find((s) => s.date === '2026-12-09' && s.meal === 'dinner');
    const idx = P.buildIndex(w.weeks);
    const touched = new Set([target.id]);
    for (const e of target.entries) {
      const info = P.infoOf(idx, e.prepId);
      if (info.entries[0].entry === e) info.entries.slice(1).forEach((r) => touched.add(r.slot.id));
    }
    const second = w.generate(first, { seed: 99, slotIds: [target.id] }).week;
    const prev = new Map(JSON.parse(before));
    for (const s of second.slots) {
      if (touched.has(s.id)) continue;
      if (prev.get(s.id).length === 0) continue;
      deepEq(s.entries.map((e) => e.id), prev.get(s.id), `créneau ${D.slotLabel(s)} modifié`);
    }
    assert(w.slot(second, '2026-12-09', 'dinner').entries.length === 1, 'le créneau choisi est rempli');
  });

  test('exclusions alimentaires et plats à éviter respectés', () => {
    const w = fixtures.world();
    samples(w);
    const lardons = w.ing('Lardons');
    w.settings.excludedIngredientIds = [lardons.id];
    const croque = Object.values(w.dishes).find((d) => d.name === 'Croque-monsieur');
    croque.avoidUntil = '2026-12-31';
    w.settings.excludedCategoryIds = ['cat-poisson'];
    for (let seed = 1; seed <= 10; seed++) {
      const ww = fixtures.world();
      Object.assign(ww.dishes, w.dishes);
      Object.assign(ww.ingredients, w.ingredients);
      ww.settings.excludedIngredientIds = [lardons.id];
      ww.settings.excludedCategoryIds = ['cat-poisson'];
      const { week } = ww.generate(ww.week(), { seed });
      for (const id of dishIdsOf(ww, week)) {
        const d = ww.dishes[id];
        assert(!d.ingredients.some((l) => l.ingredientId === lardons.id), `${d.name} contient un ingrédient exclu`);
        assert(d.id !== croque.id, 'plat à éviter proposé');
        assert(d.categoryId !== 'cat-poisson', 'catégorie exclue proposée');
      }
    }
  });

  test('espacement : un plat servi récemment est évité', () => {
    const w = fixtures.world();
    samples(w);
    const prev = w.week('2026-11-28');
    const hachis = Object.values(w.dishes).find((d) => d.name === 'Hachis parmentier');
    w.cook(prev, '2026-12-04', 'dinner', hachis);
    for (let seed = 1; seed <= 10; seed++) {
      const ww = fixtures.world();
      Object.assign(ww.dishes, w.dishes); Object.assign(ww.ingredients, w.ingredients);
      ww.weeks.push(App.ids.clone(prev));
      const { week } = ww.generate(ww.week(), { seed });
      const cooked = week.preparations.map((p) => p.dishId);
      assert(!cooked.includes(hachis.id), `seed ${seed} : hachis reproposé 1 à 7 jours après`);
    }
  });

  test('restes de la semaine précédente servis en priorité', () => {
    const w = fixtures.world();
    samples(w);
    const prev = w.week('2026-11-28');
    const hachis = Object.values(w.dishes).find((d) => d.name === 'Hachis parmentier');
    w.cook(prev, '2026-12-04', 'dinner', hachis);
    const { week } = w.generate(w.week(), { seed: 5 });
    const idx = P.buildIndex(w.weeks);
    const info = P.infoOf(idx, w.weeks.find((x) => x.startDate === '2026-11-28').preparations[0].id);
    eq(info.entries.length, 2, 'les restes du vendredi sont placés');
    eq(info.entries[1].week.id, week.id);
    assert(info.entries[1].slot.date <= '2026-12-06', 'dans le délai de 2 jours');
    eq(week.preparations.filter((p) => p.dishId === hachis.id).length, 0, 'pas de nouvelle cuisson');
  });

  test('même graine, même menu', () => {
    const a = fixtures.world(); samples(a);
    const b = fixtures.world(); samples(b);
    const names = (w, week) => PL.sortedSlots(week).map((s) => s.entries.map((e) => P.dishNameFor(P.infoOf(P.buildIndex(w.weeks), e.prepId), w.dishes)).join('+'));
    deepEq(names(a, a.generate(a.week(), { seed: 11 }).week), names(b, b.generate(b.week(), { seed: 11 }).week));
  });
});
