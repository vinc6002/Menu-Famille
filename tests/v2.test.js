/* Tests : version 1.1 — plats composés, repas solo, plats des petits, restes du frigo, export simple, mise à jour des données */

/** États d'une semaine où seul ce repas est à prévoir (valeur : true = foyer, n = n personnes). */
function onlyMeal(date, meal, value = true) {
  const out = {};
  for (let i = 0; i < 7; i++) out[App.dates.addDays('2026-12-05', i)] = { lunch: false, dinner: false };
  out[date][meal] = value;
  return out;
}
group('Mise à jour des données (format v1 → v2)', () => {
  /** Données telles qu'enregistrées par la version 1.0 (aucun champ v2). */
  function v1Data() {
    const t = '2026-11-20T10:00:00.000Z';
    const d = (id, name, categoryId, ing = 'i1') => ({
      id, name, categoryId, description: '', prepTimeMin: null, servings: 5, servicesPerBatch: 1,
      meals: ['lunch', 'dinner'], ingredients: [{ ingredientId: ing, qty: 500, unit: 'g' }],
      favorite: false, targetEveryDays: null, avoidUntil: null, photoId: null, archived: false, deleted: false, createdAt: t, updatedAt: t
    });
    return {
      settings: { householdSize: 5, template: {}, generator: {}, updatedAt: t },
      dishes: [d('a', 'Poulet', 'cat-viande', 'i2'), d('b', 'Patates', 'cat-legumes'), d('c', 'Tartiflette', 'cat-autre'), d('e', 'Riz', 'cat-feculents')],
      ingredients: [{ id: 'i1', name: 'Pommes de terre' }, { id: 'i2', name: 'Poulet' }],
      categories: App.catalog.defaultCategories(t),
      weeks: [],
      shoppingLists: []
    };
  }

  test('aucun plat n’est perdu ni modifié (nom, ingrédients, quantités)', () => {
    const before = v1Data();
    const after = App.migrations.migrate(before, 1);
    eq(after.dishes.length, 4);
    for (const d of before.dishes) {
      const m = after.dishes.find((x) => x.id === d.id);
      eq(m.name, d.name);
      deepEq(m.ingredients, d.ingredients);
      eq(m.servings, d.servings);
      eq(m.createdAt, d.createdAt);
    }
    eq(after.ingredients.length, 2);
    eq(before.dishes[0].kind, undefined, 'les données d’origine ne sont pas modifiées en place');
  });

  test('type déduit de la catégorie : viande = à accompagner, légumes/féculents = accompagnement', () => {
    const after = App.migrations.migrate(v1Data(), 1);
    const kind = (id) => after.dishes.find((x) => x.id === id).kind;
    eq(kind('a'), 'main');
    eq(kind('b'), 'side');
    eq(kind('c'), 'full');
    eq(kind('e'), 'side');
    assert(after.dishes.every((d) => d.solo === false && d.kids === 'ok'));
    eq(after.settings.kidsCount, 0);
    eq(after.settings.typesReview, 'pending', 'l’appli propose de classer les plats');
    eq(after.settings.householdSize, 5, 'préférences conservées');
  });

  test('cas évidents : plat complet malgré sa catégorie', () => {
    const ing = { p: 'Pommes de terre', b: 'Bœuf haché', c: 'Cordons bleus', h: 'Haricots rouges', l: 'Lentilles corail', o: 'Oignon' };
    const name = (id) => ing[id];
    const k = (cat, n, ids) => App.catalog.inferKind(cat, { name: n, ingredients: (ids || []).map((x) => ({ ingredientId: x })) }, name);
    eq(k('cat-viande', 'Poulet'), 'main');
    eq(k('cat-viande', 'Cordon bleu', ['c']), 'main');
    eq(k('cat-viande', 'Poulet et riz'), 'full');
    eq(k('cat-viande', 'Hachis parmentier', ['b', 'p', 'o']), 'full');
    eq(k('cat-viande', 'Bœuf mijoté', ['b', 'p']), 'full', 'pommes de terre dans les ingrédients');
    eq(k('cat-viande', 'Chili con carne', ['b', 'h']), 'full');
    eq(k('cat-legumes', 'Patates'), 'side');
    eq(k('cat-legumes', 'Haricots verts'), 'side');
    eq(k('cat-legumes', 'Curry de lentilles', ['l', 'o']), 'full');
    eq(k('cat-legumes', 'Gratin de courgettes'), 'full');
    eq(k('cat-autre', 'Tartiflette'), 'full');
  });

  test('migration rejouée sans effet (copie de sécurité restaurée, import)', () => {
    const once = App.migrations.migrate(v1Data(), 1);
    once.dishes[0].kind = 'full';
    once.dishes[0].kids = 'avoid';
    once.settings.typesReview = 'done';
    const twice = App.migrations.migrate(once, 1);
    eq(twice.dishes[0].kind, 'full', 'un choix de l’utilisateur n’est pas écrasé');
    eq(twice.dishes[0].kids, 'avoid');
    eq(twice.settings.typesReview, 'done');
  });

  test('une sauvegarde JSON v1 s’importe et passe au format v2', () => {
    const file = { app: 'menus-famille', schemaVersion: 1, exportedAt: '2026-11-20T10:00:00.000Z', data: v1Data() };
    const check = App.backup.validate(JSON.parse(JSON.stringify(file)));
    assert(check.ok, check.errors && check.errors.join(' '));
    const data = App.migrations.migrate(file.data, check.version);
    eq(data.dishes.length, 4);
    eq(data.dishes.find((d) => d.id === 'a').kind, 'main');
  });

  test('ouverture de l’appli sur des données v1 : plats intacts et copie de sécurité', async () => {
    const S = App.store;
    const adapter = App.db.memoryAdapter();
    // Simule le stockage laissé par la version 1.0
    await App.db.open({ adapter });
    const data = v1Data();
    data.settings = Object.assign(App.planning.defaultSettings('2026-11-20T10:00:00.000Z'), { householdSize: 4 });
    for (const k of ['kidsCount', 'autoKidsDish', 'exportStyle', 'typesReview']) delete data.settings[k];
    await App.repo.replaceAll(data, { app: { key: 'app', schemaVersion: 1, deviceId: 'x', createdAt: '2026-11-20T10:00:00.000Z', lastBackupAt: null } });
    await S.init({ adapter, skipPersist: true });
    eq(S.dishList().length, 4, 'les 4 plats sont là');
    eq(S.state.dishes.a.kind, 'main');
    eq(S.state.settings.householdSize, 4);
    eq(S.state.meta.app.schemaVersion, 2);
    const safety = S.safetyBackupInfo();
    assert(safety, 'copie de sécurité créée avant la mise à jour');
    eq(safety.reason, 'update');
    eq(safety.dishes, 4);
    // Recharger : la migration ne se rejoue pas
    await S.init({ adapter, skipPersist: true });
    eq(S.dishList().length, 4);
    eq(S.safetyBackupInfo().createdAt, safety.createdAt);
    // Restaurer la copie (format v1) : remise au format v2
    await S.restoreSafetyBackup();
    eq(S.dishList().length, 4);
    eq(S.state.dishes.a.kind, 'main');
  });
});

group('Plats composés : « poulet patates »', () => {
  const P = App.prep;

  function family(settings) {
    const w = fixtures.world(Object.assign({ householdSize: 5 }, settings || {}));
    const poulet = w.dish('Poulet', { kind: 'main', category: 'cat-viande', lines: [['Poulet', 800, 'g']] });
    const patates = w.dish('Patates', { kind: 'side', category: 'cat-legumes', lines: [['Pommes de terre', 1, 'kg']] });
    const tartiflette = w.dish('Tartiflette', { services: 2, lines: [['Reblochon', 1, 'u'], ['Pommes de terre', 1.5, 'kg']] });
    return { w, poulet, patates, tartiflette };
  }

  test('un plat à accompagner reçoit toujours un accompagnement', () => {
    for (let seed = 1; seed <= 20; seed++) {
      const { w, poulet, patates } = family();
      const { week } = w.generate(w.week(), { seed });
      const idx = P.buildIndex(w.weeks);
      for (const slot of week.slots) {
        for (const g of P.slotGroups(slot, idx, w.dishes)) {
          if (g.dish && g.dish.id === poulet.id && g.role === 'cook') {
            eq(g.sides.length, 1, `seed ${seed} : poulet sans accompagnement`);
            eq(g.sides[0].dish.id, patates.id);
          }
          assert(!(g.dish && g.dish.id === patates.id), 'un accompagnement n’est jamais servi seul');
        }
      }
    }
  });

  test('les ingrédients de l’accompagnement sont dans la liste de courses', () => {
    const { w, poulet, patates } = family();
    const week = w.week();
    const slot = w.slot(week, '2026-12-05', 'dinner');
    const main = w.cook(week, '2026-12-05', 'dinner', poulet);
    const sideId = App.ids.uid();
    week.preparations.push({ id: sideId, dishId: patates.id, factor: 1, role: 'side', pairedWith: main.id, snapshot: null });
    slot.entries.push({ id: App.ids.uid(), kind: 'prep', prepId: sideId, attachTo: slot.entries[0].id });
    const rows = w.shopping(week).rows;
    eq(w.row(rows, 'Poulet').display, '800 g');
    eq(w.row(rows, 'Pommes de terre').display, '1 kg');
    eq(App.exporter.slotSimple(slot, P.buildIndex(w.weeks), w.dishes), 'poulet patates');
  });
});

group('Repas pour 1 personne', () => {
  const P = App.prep;

  test('un repas solo prend un plat coché « repas solo », jamais un plat de famille', () => {
    for (let seed = 1; seed <= 15; seed++) {
      const w = fixtures.world({ householdSize: 5 });
      const salade = w.dish('Salade', { solo: true, servings: 1, lines: [['Salade', 1, 'u']] });
      w.dish('Gratin', { lines: [['Pâtes', 500, 'g']] });
      w.dish('Soupe', { lines: [['Carottes', 1, 'kg']] });
      const states = fixtures.allMeals('2026-12-05');
      states['2026-12-07'].lunch = 1;
      states['2026-12-08'].lunch = 1;
      const { week } = w.generate(w.week('2026-12-05', states), { seed });
      const idx = P.buildIndex(w.weeks);
      for (const slot of week.slots) {
        for (const e of slot.entries) {
          if (e.kind !== 'prep' || P.roleOf(idx, e) !== 'cook') continue;
          const dishId = P.infoOf(idx, e.prepId).prep.dishId;
          if (slot.people === 1) eq(dishId, salade.id, `seed ${seed} : repas solo`);
          else assert(dishId !== salade.id, `seed ${seed} : plat solo servi à toute la famille`);
        }
      }
      const solo = week.slots.find((s) => s.date === '2026-12-07' && s.meal === 'lunch');
      eq(solo.people, 1);
      assert(solo.entries.length, 'le repas solo est rempli');
    }
  });

  test('aucun plat solo : créneau laissé à planifier avec la raison', () => {
    const w = fixtures.world({ householdSize: 5 });
    w.dish('Gratin', { lines: [['Pâtes', 500, 'g']] });
    const states = onlyMeal('2026-12-07', 'lunch', 1);
    const { report } = w.generate(w.week('2026-12-05', states));
    assert(report.empty.some((x) => /repas solo/.test(x.reason)), JSON.stringify(report.empty));
  });
});

group('Plats des petits', () => {
  const P = App.prep;

  function setup(kidsCount = 2) {
    const w = fixtures.world({ householdSize: 5, kidsCount });
    const curry = w.dish('Curry', { kids: 'avoid', servings: 5, lines: [['Lentilles', 500, 'g']] });
    const pates = w.dish('Pâtes au beurre', { kids: 'backup', servings: 2, lines: [['Pâtes', 200, 'g']] });
    return { w, curry, pates };
  }

  test('plat que les petits ne mangent pas : leur plat de secours est ajouté ce jour-là', () => {
    const { w, curry, pates } = setup();
    const states = onlyMeal('2026-12-05', 'dinner');
    const { week } = w.generate(w.week('2026-12-05', states));
    const slot = week.slots.find((s) => s.date === '2026-12-05' && s.meal === 'dinner');
    const idx = P.buildIndex(w.weeks);
    const [g] = P.slotGroups(slot, idx, w.dishes);
    eq(g.dish.id, curry.id);
    eq(g.kids.length, 1, 'plat des petits rattaché');
    eq(g.kids[0].dish.id, pates.id);
    eq(g.kids[0].entry.people, 2);
    near(g.info.prep.factor, 3 / 5, 'curry pour les 3 grands');
    near(g.kids[0].info.prep.factor, 2 / 2, 'pâtes pour les 2 petits');
    const rows = w.shopping(week).rows;
    eq(w.row(rows, 'Lentilles').display, '300 g');
    eq(w.row(rows, 'Pâtes').display, '200 g');
    eq(App.exporter.slotSimple(slot, idx, w.dishes), 'curry - petits : pâtes au beurre');
  });

  test('sans enfants indiqués, rien n’est ajouté', () => {
    const { w } = setup(0);
    const { week } = w.generate(w.week('2026-12-05', onlyMeal('2026-12-05', 'dinner')));
    const slot = week.slots.find((s) => s.date === '2026-12-05' && s.meal === 'dinner');
    eq(slot.entries.length, 1);
    assert(!slot.entries.some((e) => e.forKids));
  });

  test('un plat de secours n’est pas proposé comme repas de famille', () => {
    for (let seed = 1; seed <= 10; seed++) {
      const { w, pates } = setup();
      w.dish('Gratin', { lines: [['Pâtes', 500, 'g']] });
      const { week } = w.generate(w.week(), { seed });
      const idx = P.buildIndex(w.weeks);
      for (const slot of week.slots) {
        for (const e of slot.entries) {
          if (e.kind === 'prep' && !e.forKids) assert(P.infoOf(idx, e.prepId).prep.dishId !== pates.id, `seed ${seed}`);
        }
      }
    }
  });
});

group('Export texte simple', () => {
  const P = App.prep;

  test('format « Samedi … / Soir … / Dimanche reste … » puis la liste', () => {
    const w = fixtures.world({ householdSize: 5 });
    const cordon = w.dish('Cordon bleu', { kind: 'main', lines: [['Cordons bleus', 5, 'u']] });
    const haricots = w.dish('Haricot vert', { kind: 'side', lines: [['Haricots verts', 750, 'g']] });
    const tartiflette = w.dish('Tartiflette', { services: 2, lines: [['Patates', 1.5, 'kg'], ['Fromage', 1, 'u']] });
    const soupe = w.dish('Soupe', { services: 2, lines: [['Carottes', 1, 'kg']] });
    const states = {};
    for (let i = 0; i < 7; i++) states[App.dates.addDays('2026-12-05', i)] = { lunch: i < 2, dinner: i < 2 };
    const week = w.week('2026-12-05', states);
    const slot = w.slot(week, '2026-12-05', 'lunch');
    const main = w.cook(week, '2026-12-05', 'lunch', cordon);
    const sideId = App.ids.uid();
    week.preparations.push({ id: sideId, dishId: haricots.id, factor: 1, role: 'side', pairedWith: main.id, snapshot: null });
    slot.entries.push({ id: App.ids.uid(), kind: 'prep', prepId: sideId, attachTo: slot.entries[0].id });
    const tarti = w.cook(week, '2026-12-05', 'dinner', tartiflette);
    w.leftover(week, '2026-12-06', 'lunch', tarti);
    w.cook(week, '2026-12-06', 'dinner', soupe);
    w.slot(week, '2026-12-07', 'lunch').state = 'todo';
    const ctx = { index: P.buildIndex(w.weeks), dishesById: w.dishes };
    const sh = { total: 2, groups: [{ rows: [{ name: 'Patates', checked: false }, { name: 'Fromage', checked: false }, { name: 'Sel', checked: true }] }] };
    const text = App.exporter.compose(week, ctx, sh, 'both', 'simple');
    const expected = [
      'Samedi cordon bleu haricot vert',
      'Soir tartiflette',
      'Dimanche reste tartiflette',
      'Soir soupe',
      'Lundi ?',
      'Mardi',
      'Mercredi',
      'Jeudi',
      'Vendredi',
      '',
      '',
      'Patates',
      'Fromage'
    ].join('\n');
    eq(text, expected);
  });

  test('restes du frigo et repas libre', () => {
    const w = fixtures.world();
    const states = onlyMeal('2026-12-05', 'lunch');
    states['2026-12-05'].dinner = true;
    const week = w.week('2026-12-05', states);
    const lunch = w.slot(week, '2026-12-05', 'lunch');
    lunch.state = 'planned';
    lunch.entries.push({ id: 'x', kind: 'leftover', name: 'Lasagnes' });
    const dinner = w.slot(week, '2026-12-05', 'dinner');
    dinner.state = 'free';
    dinner.freeLabel = 'Restaurant';
    const ctx = { index: P.buildIndex(w.weeks), dishesById: w.dishes };
    eq(App.exporter.menuSimple(week, ctx).split('\n').slice(0, 2).join('\n'), 'Samedi reste lasagnes\nSoir restaurant');
  });
});

group('Restes à la place d’un plat (store)', () => {
  const S = App.store;
  const P = App.prep;
  const D = App.dates;
  const form = (name, extra) => Object.assign({
    name, categoryId: 'cat-autre', description: '', prepTimeMin: '', servings: '5', servicesPerBatch: '1',
    meals: ['lunch', 'dinner'], favorite: false, targetEveryDays: '', ingredients: [{ name: `${name} ingrédient`, qty: '500', unit: 'g' }]
  }, extra || {});

  test('remplacer le 1er plat de la semaine par des restes du frigo : rien à acheter', async () => {
    await S.init({ adapter: App.db.memoryAdapter(), skipPersist: true });
    const chili = await S.saveDish(form('Chili', { servicesPerBatch: '2' }));
    const start = D.nextWeekday(D.addDays(D.today(), 1), 6);
    const week = await S.createWeek({ startDate: start, shoppingDate: start, states: null });
    const first = PL0(week);
    const prep = await S.addDish(first.id, chili.id);
    const second = S.state.weeks[week.id].slots.find((s) => s.state === 'todo' && D.compareSlot(s, first) > 0);
    await S.addLeftover(second.id, prep.id);
    let slot = S.findSlot(first.id).slot;
    await S.replaceWithLeftovers(first.id, slot.entries[0].id, { name: 'Lasagnes' });
    slot = S.findSlot(first.id).slot;
    eq(slot.entries.length, 1);
    eq(slot.entries[0].kind, 'leftover');
    eq(slot.entries[0].name, 'Lasagnes');
    const idx = S.index();
    const info = P.infoOf(idx, prep.id);
    eq(info.entries.length, 1, 'le chili reste prévu une fois');
    eq(info.entries[0].slot.id, second.id, 'il est cuisiné au repas suivant');
    const sh = S.shoppingFor(week.id);
    assert(sh.rows.some((r) => r.name === 'Chili ingrédient'), 'chili toujours dans les courses');
    // Annuler revient en arrière
    await S.undo();
    eq(S.findSlot(first.id).slot.entries[0].kind, 'prep');
  });

  test('remplacer par les restes d’un plat du menu', async () => {
    await S.init({ adapter: App.db.memoryAdapter(), skipPersist: true });
    const chili = await S.saveDish(form('Chili', { servicesPerBatch: '2' }));
    const soupe = await S.saveDish(form('Soupe'));
    const start = D.nextWeekday(D.addDays(D.today(), 1), 6);
    const week = await S.createWeek({ startDate: start, shoppingDate: start, states: null });
    const slots = S.state.weeks[week.id].slots.filter((s) => s.state === 'todo').sort(D.compareSlot);
    const prep = await S.addDish(slots[0].id, chili.id);
    await S.addDish(slots[1].id, soupe.id);
    const entryId = S.findSlot(slots[1].id).slot.entries[0].id;
    await S.replaceWithLeftovers(slots[1].id, entryId, { prepId: prep.id });
    const info = P.infoOf(S.index(), prep.id);
    eq(info.entries.length, 2);
    eq(info.entries[1].slot.id, slots[1].id);
    assert(!S.state.weeks[week.id].preparations.some((p) => p.dishId === soupe.id), 'la soupe n’est plus achetée');
  });

  function PL0(week) {
    return S.state.weeks[week.id].slots.filter((s) => s.state === 'todo').sort(D.compareSlot)[0];
  }
});
