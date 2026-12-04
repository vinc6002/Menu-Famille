/* Tests : sauvegarde JSON, migrations, et scénario de validation complet (store réel, stockage en mémoire) */
group('Sauvegarde et versions', () => {
  test('un export est valide et se réimporte', () => {
    const w = fixtures.world();
    w.carbonara();
    w.week();
    const data = { settings: w.settings, dishes: Object.values(w.dishes), ingredients: Object.values(w.ingredients), categories: App.catalog.defaultCategories(fixtures.NOW), weeks: w.weeks, shoppingLists: [] };
    const exp = App.backup.buildExport(data);
    const check = App.backup.validate(JSON.parse(JSON.stringify(exp)));
    assert(check.ok, check.errors && check.errors.join(' '));
    eq(check.summary.dishes, 1);
    eq(check.summary.weeks, 1);
  });

  test('un fichier étranger ou plus récent est refusé', () => {
    assert(!App.backup.validate({ app: 'autre', schemaVersion: 1, data: {} }).ok);
    const tooNew = App.backup.validate({ app: 'menus-famille', schemaVersion: 99, data: { settings: {}, dishes: [], ingredients: [], categories: [], weeks: [], shoppingLists: [] } });
    assert(!tooNew.ok);
    assert(!App.backup.validate('texte').ok);
  });

  test('migrations enchaînées v1 → v3', () => {
    const table = {
      2: (d) => { d.dishes.forEach((x) => { x.tags = ['v2']; }); return d; },
      3: (d) => { d.dishes.forEach((x) => { x.tags.push('v3'); }); return d; }
    };
    const out = App.migrations.migrate({ dishes: [{ id: 'a' }] }, 1, 3, table);
    deepEq(out.dishes[0].tags, ['v2', 'v3']);
    let threw = false;
    try { App.migrations.migrate({}, 1, 4, table); } catch (e) { threw = true; }
    assert(threw, 'migration manquante détectée');
  });

  test('fusion : la version la plus récente l’emporte', () => {
    const cur = { settings: { updatedAt: '1' }, dishes: [{ id: 'a', name: 'Ancien', updatedAt: '2026-01-01' }, { id: 'b', name: 'B', updatedAt: '2026-01-01' }], ingredients: [], categories: [], weeks: [], shoppingLists: [] };
    const inc = { settings: { updatedAt: '2' }, dishes: [{ id: 'a', name: 'Nouveau', updatedAt: '2026-06-01' }, { id: 'c', name: 'C', updatedAt: '2026-01-01' }], ingredients: [], categories: [], weeks: [], shoppingLists: [] };
    const m = App.backup.mergeData(cur, inc);
    eq(m.dishes.length, 3);
    eq(m.dishes.find((d) => d.id === 'a').name, 'Nouveau');
    eq(m.settings.updatedAt, '2');
  });
});

group('Scénario de validation (cahier des charges § 12)', () => {
  const S = App.store;
  const P = App.prep;
  const D = App.dates;
  let adapter;

  const carbonaraForm = {
    name: 'Pâtes carbonara', categoryId: 'cat-pates', description: '', prepTimeMin: '20',
    servings: '5', servicesPerBatch: '2', meals: ['lunch', 'dinner'], favorite: true, targetEveryDays: '',
    ingredients: [
      { name: 'Pâtes', qty: '500', unit: 'g' }, { name: 'Lardons', qty: '300', unit: 'g' },
      { name: 'Crème fraîche', qty: '40', unit: 'cl' }, { name: 'Œufs', qty: '3', unit: 'u' },
      { name: 'Parmesan', qty: '100', unit: 'g' }
    ]
  };
  const pouletForm = {
    name: 'Poulet et riz', categoryId: 'cat-viande', description: '', prepTimeMin: '',
    servings: '5', servicesPerBatch: '1', meals: ['lunch', 'dinner'], favorite: false, targetEveryDays: '',
    ingredients: [{ name: 'Poulet', qty: '800', unit: 'g' }, { name: 'Riz', qty: '400', unit: 'g' }, { name: 'crème fraiche', qty: '20', unit: 'cl' }]
  };

  let carbo;
  let poulet;
  let week;

  test('1-3. créer « Pâtes carbonara » (5 pers., 2 repas) et « Poulet et riz »', async () => {
    adapter = App.db.memoryAdapter();
    await S.init({ adapter, skipPersist: true });
    carbo = await S.saveDish(carbonaraForm);
    poulet = await S.saveDish(pouletForm);
    eq(carbo.servicesPerBatch, 2);
    eq(App.dishes.capacity(carbo), 10);
    eq(S.ingredientsList().length, 7, '« crème fraiche » réutilise « Crème fraîche »');
  });

  test('4. configurer une semaine du samedi au vendredi', async () => {
    const start = D.nextWeekday(D.addDays(D.today(), 1), 6);
    week = await S.createWeek({ startDate: start, shoppingDate: start, states: null });
    eq(D.weekday(week.startDate), 6);
    eq(week.slots.length, 14);
    eq(week.slots.filter((s) => s.state === 'todo').length, 9, 'midi le week-end, soir tous les jours');
  });

  test('5-6. générer : les restes de carbonara sont proposés', async () => {
    let ok = false;
    for (let seed = 1; seed <= 30 && !ok; seed++) {
      await S.generateWeek(week.id, { mode: 'all', seed });
      week = S.state.weeks[week.id];
      const idx = S.index();
      const prep = week.preparations.find((p) => p.dishId === carbo.id);
      const info = prep && P.infoOf(idx, prep.id);
      if (info && info.entries.length === 2) ok = true;
    }
    assert(ok, 'aucune génération ne place de restes');
    const idx = S.index();
    for (const p of week.preparations) {
      const st = P.statusOf(P.infoOf(idx, p.id), S.state.dishes, S.state.settings);
      assert(!st.over, 'portions dépassées');
    }
    assert(week.slots.filter((s) => s.state !== 'free').every((s) => s.entries.length), 'tous les créneaux remplis');
  });

  test('7. déplacer manuellement un repas', async () => {
    const idx = S.index();
    const from = week.slots.find((s) => s.entries.length && P.roleOf(idx, s.entries[0]) === 'cook' && P.infoOf(idx, s.entries[0].prepId).prep.dishId === poulet.id);
    const to = week.slots.find((s) => s.state === 'free');
    await S.moveEntry(from.id, from.entries[0].id, to.id, 'add');
    week = S.state.weeks[week.id];
    const moved = week.slots.find((s) => s.id === to.id);
    eq(moved.state, 'planned', 'un repas libre devient planifié');
    eq(week.slots.find((s) => s.id === from.id).state, 'todo');
  });

  test('8. remplacer un plat par un autre : les restes suivent', async () => {
    const idx = S.index();
    const prep = week.preparations.find((p) => p.dishId === carbo.id);
    const n = P.infoOf(idx, prep.id).entries.length;
    await S.replacePrepDish(prep.id, poulet.id);
    const info = P.infoOf(S.index(), prep.id);
    eq(info.prep.dishId, poulet.id);
    eq(info.entries.length, n, 'les repas de restes sont conservés');
    assert(P.statusOf(info, S.state.dishes, S.state.settings).over, 'poulet (1 repas) ne couvre pas les restes : alerte');
    await S.undo();
    eq(P.infoOf(S.index(), prep.id).prep.dishId, carbo.id, 'annulation');
  });

  test('9-11. liste de courses : additions exactes, restes sans achat', async () => {
    week = S.state.weeks[week.id];
    const idx = S.index();
    const cooks = { [carbo.id]: 0, [poulet.id]: 0 };
    let leftovers = 0;
    for (const p of week.preparations) {
      const info = P.infoOf(idx, p.id);
      if (info.entries[0].week.id === week.id) cooks[p.dishId] += p.factor;
      leftovers += info.entries.length - 1;
    }
    assert(leftovers >= 1, 'au moins un repas de restes');
    const sh = S.shoppingFor(week.id);
    const row = (n) => sh.rows.find((r) => r.name === n);
    const masse = (n) => row(n).parts.find((p) => p.dim === 'mass').value;
    eq(masse('Pâtes'), Math.round(500 * cooks[carbo.id]), 'pâtes = 500 g × préparations');
    eq(masse('Riz'), Math.round(400 * cooks[poulet.id]), 'riz = 400 g × préparations');
    const creme = row('Crème fraîche').parts.find((p) => p.dim === 'volume').value;
    eq(creme, Math.round(400 * cooks[carbo.id] + 200 * cooks[poulet.id]), 'crème regroupée entre recettes');
    eq(row('Œufs').parts[0].value, Math.ceil(3 * cooks[carbo.id] - 1e-6));
  });

  test('12. exporter le menu et la liste', () => {
    const ctx = { index: S.index(), dishesById: S.state.dishes };
    const menu = App.exporter.menuText(week, ctx);
    assert(menu.startsWith(`MENU — semaine du ${D.formatFR(week.startDate)}`));
    assert(menu.includes('↺ Restes — Pâtes carbonara'), 'restes indiqués clairement');
    assert(menu.includes('SAMEDI'));
    const list = App.exporter.shoppingText(week, S.shoppingFor(week.id));
    assert(/☐ Pâtes — \d/.test(list), 'case à cocher, nom et quantité');
    assert(list.includes('FÉCULENTS'));
    const md = App.exporter.shoppingMarkdown(week, S.shoppingFor(week.id));
    assert(md.includes('- [ ] Pâtes'));
  });

  test('annulation : seule la dernière modification est annulable', async () => {
    week = S.state.weeks[week.id];
    const slot = week.slots.find((s) => s.entries.length);
    await S.removeEntry(slot.id, slot.entries[0].id);
    const token = S.state.undo;
    assert(token, 'annulation mémorisée');
    const free = S.state.weeks[week.id].slots.find((s) => s.state === 'free');
    await S.addDish(free.id, poulet.id);
    eq(S.state.undo, null, 'une autre modification invalide l’annulation');
    eq(await S.undo(token), false);
    await S.removeEntry(free.id, S.findSlot(free.id).slot.entries[0].id);
  });

  test('13-14. fermer puis rouvrir : tout est retrouvé', async () => {
    const t = (x) => x.updatedAt;
    void t;
    const sort = (list) => [...list].sort((a, b) => (a.id < b.id ? -1 : 1));
    const before = S.dataSnapshot();
    await S.init({ adapter, skipPersist: true });
    const after = S.dataSnapshot();
    for (const k of ['dishes', 'ingredients', 'categories', 'weeks', 'shoppingLists']) {
      deepEq(sort(after[k]), sort(before[k]), `collection ${k}`);
    }
    deepEq(after.settings, before.settings, 'préférences');
    eq(S.dishList().length, 2);
  });
});
