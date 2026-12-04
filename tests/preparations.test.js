/* Tests : préparations et restes */
group('Préparations et restes', () => {
  const P = App.prep;

  test('rôle chronologique : la première entrée est la cuisson', () => {
    const w = fixtures.world();
    const c = w.carbonara();
    const wk = w.week();
    const prep = w.cook(wk, '2026-12-05', 'lunch', c);
    w.leftover(wk, '2026-12-06', 'lunch', prep);
    const idx = P.buildIndex(w.weeks);
    const info = P.infoOf(idx, prep.id);
    eq(info.entries.length, 2);
    eq(P.roleOf(idx, info.entries[0].entry), 'cook');
    eq(P.roleOf(idx, info.entries[1].entry), 'leftover');
    eq(info.entries[0].slot.date, '2026-12-05');
  });

  test('déplacer les restes avant la cuisson inverse les rôles', () => {
    const w = fixtures.world();
    const c = w.carbonara();
    const wk = w.week();
    const prep = w.cook(wk, '2026-12-06', 'dinner', c);
    w.leftover(wk, '2026-12-05', 'dinner', prep);
    const info = P.infoOf(P.buildIndex(w.weeks), prep.id);
    eq(info.entries[0].slot.date, '2026-12-05', 'la cuisson est le repas le plus ancien');
  });

  test('capacité en portions : 5 personnes × 2 repas = 10 portions', () => {
    const w = fixtures.world();
    const c = w.carbonara();
    const wk = w.week();
    const prep = w.cook(wk, '2026-12-05', 'lunch', c);
    let st = P.statusOf(P.infoOf(P.buildIndex(w.weeks), prep.id), w.dishes, w.settings);
    eq(st.capacity, 10);
    eq(st.remaining, 5);
    w.leftover(wk, '2026-12-06', 'lunch', prep);
    st = P.statusOf(P.infoOf(P.buildIndex(w.weeks), prep.id), w.dishes, w.settings);
    eq(st.remaining, 0);
    assert(!st.over);
    w.leftover(wk, '2026-12-06', 'dinner', prep);
    st = P.statusOf(P.infoOf(P.buildIndex(w.weeks), prep.id), w.dishes, w.settings);
    assert(st.over, 'un 3e repas dépasse la préparation');
    eq(st.remaining, -5);
  });

  test('portions et nombre de convives : 10 portions = 1 cuisson à 5 + 2 déjeuners à 2', () => {
    const w = fixtures.world();
    const c = w.carbonara();
    const wk = w.week('2026-12-05', fixtures.allMeals('2026-12-05'));
    const prep = w.cook(wk, '2026-12-07', 'dinner', c);
    w.slot(wk, '2026-12-08', 'lunch').people = 2;
    w.slot(wk, '2026-12-09', 'lunch').people = 2;
    w.leftover(wk, '2026-12-08', 'lunch', prep);
    w.leftover(wk, '2026-12-09', 'lunch', prep);
    const st = P.statusOf(P.infoOf(P.buildIndex(w.weeks), prep.id), w.dishes, w.settings);
    eq(st.remaining, 1);
    assert(!st.over);
  });

  test('délai des restes : au-delà de 2 jours, alerte', () => {
    const w = fixtures.world();
    const c = w.carbonara();
    const wk = w.week();
    const prep = w.cook(wk, '2026-12-05', 'lunch', c);
    w.leftover(wk, '2026-12-08', 'dinner', prep);
    const st = P.statusOf(P.infoOf(P.buildIndex(w.weeks), prep.id), w.dishes, w.settings);
    assert(st.late);
  });

  test('retirer la cuisson : le premier reste devient la cuisson', () => {
    const w = fixtures.world();
    const c = w.carbonara();
    const wk = w.week();
    const prep = w.cook(wk, '2026-12-05', 'lunch', c);
    w.leftover(wk, '2026-12-06', 'lunch', prep);
    w.slot(wk, '2026-12-05', 'lunch').entries = [];
    P.normalize(w.weeks);
    const info = P.infoOf(P.buildIndex(w.weeks), prep.id);
    eq(info.entries.length, 1);
    eq(info.entries[0].slot.date, '2026-12-06');
    eq(w.slot(wk, '2026-12-05', 'lunch').state, 'todo');
  });

  test('normalisation : préparation sans repas supprimée, repas orphelin retiré', () => {
    const w = fixtures.world();
    const c = w.carbonara();
    const wk = w.week();
    const prep = w.cook(wk, '2026-12-05', 'lunch', c);
    w.slot(wk, '2026-12-05', 'lunch').entries = [];
    w.slot(wk, '2026-12-06', 'dinner').entries.push({ id: 'x', kind: 'prep', prepId: 'inexistant' });
    const changed = P.normalize(w.weeks);
    assert(changed.has(wk.id));
    eq(wk.preparations.length, 0, 'préparation vide supprimée');
    eq(w.slot(wk, '2026-12-06', 'dinner').entries.length, 0, 'entrée orpheline retirée');
    void prep;
  });

  test('une préparation est rangée dans la semaine de sa cuisson', () => {
    const w = fixtures.world();
    const c = w.carbonara();
    const wk1 = w.week('2026-12-05');
    const wk2 = w.week('2026-12-12');
    const prep = w.cook(wk1, '2026-12-11', 'dinner', c);
    w.leftover(wk2, '2026-12-12', 'dinner', prep);
    eq(wk1.preparations.length, 1);
    w.slot(wk1, '2026-12-11', 'dinner').entries = [];
    P.normalize(w.weeks);
    eq(wk1.preparations.length, 0);
    eq(wk2.preparations.length, 1, 'déplacée dans la semaine du nouveau repas de cuisson');
  });
});
