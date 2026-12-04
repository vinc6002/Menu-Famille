/* Tests : liste de courses */
group('Liste de courses', () => {
  const S = App.shopping;

  test('exemple du cahier des charges : carbonara lundi et jeudi, poulet-riz mardi', () => {
    const w = fixtures.world();
    const c = w.carbonara();
    const pr = w.pouletRiz();
    const wk = w.week();
    w.cook(wk, '2026-12-07', 'dinner', c);
    w.cook(wk, '2026-12-08', 'dinner', pr);
    w.cook(wk, '2026-12-10', 'dinner', c);
    const { rows } = w.shopping(wk);
    eq(w.row(rows, 'Pâtes').display, '1 kg');
    eq(w.row(rows, 'Lardons').display, '600 g');
    eq(w.row(rows, 'Œufs').display, '6 unités');
    eq(w.row(rows, 'Parmesan').display, '200 g');
    eq(w.row(rows, 'Poulet').display, '800 g');
    eq(w.row(rows, 'Riz').display, '400 g');
    eq(w.row(rows, 'Crème fraîche').display, '1 l', 'crème : 40 + 40 + 20 cl regroupés');
  });

  test('les restes ne génèrent aucun achat', () => {
    const w = fixtures.world();
    const c = w.carbonara();
    const wk = w.week();
    const prep = w.cook(wk, '2026-12-05', 'lunch', c);
    w.leftover(wk, '2026-12-06', 'lunch', prep);
    const { rows } = w.shopping(wk);
    eq(w.row(rows, 'Pâtes').display, '500 g', 'une seule préparation comptée');
    eq(w.row(rows, 'Œufs').display, '3 unités');
    eq(w.row(rows, 'Pâtes').sources.length, 1);
  });

  test('une préparation n’est comptée qu’une fois, même servie sur 3 repas', () => {
    const w = fixtures.world();
    const c = w.carbonara();
    const wk = w.week('2026-12-05', fixtures.allMeals('2026-12-05'));
    const prep = w.cook(wk, '2026-12-05', 'lunch', c, 1.5);
    w.leftover(wk, '2026-12-06', 'lunch', prep);
    w.leftover(wk, '2026-12-07', 'lunch', prep);
    const { rows } = w.shopping(wk);
    eq(w.row(rows, 'Pâtes').display, '750 g', 'coefficient ×1,5 appliqué une fois');
    eq(w.row(rows, 'Œufs').display, '5 unités', '4,5 œufs arrondis à 5');
  });

  test('adapter au nombre de personnes : recette pour 4, cuisson pour 5', () => {
    const w = fixtures.world();
    const d = w.dish('Gratin', { servings: 4, lines: [['Œufs', 3, 'u'], ['Lait', 50, 'cl']] });
    const wk = w.week();
    w.cook(wk, '2026-12-05', 'dinner', d);
    const { rows } = w.shopping(wk);
    eq(w.row(rows, 'Œufs').display, '4 unités', '3 × 5/4 = 3,75 → 4');
    eq(w.row(rows, 'Lait').display, '625 ml', '50 cl × 1,25 (pas un multiple de 10 ml → ml)');
  });

  test('unités compatibles converties, incompatibles signalées', () => {
    const w = fixtures.world();
    const a = w.dish('A', { lines: [['Farine', 0.5, 'kg']] });
    const b = w.dish('B', { lines: [['Farine', 250, 'g'], ['Crème fraîche', 20, 'cl']] });
    const cc = w.dish('C', { lines: [['Crème fraîche', 200, 'g']] });
    const wk = w.week();
    w.cook(wk, '2026-12-05', 'dinner', a);
    w.cook(wk, '2026-12-06', 'dinner', b);
    w.cook(wk, '2026-12-07', 'dinner', cc);
    const { rows } = w.shopping(wk);
    eq(w.row(rows, 'Farine').display, '750 g');
    const creme = w.row(rows, 'Crème fraîche');
    assert(creme.conflict, 'conflit signalé');
    eq(creme.display, '200 g + 20 cl');
  });

  test('repas hors bibliothèque : ses ingrédients sont ajoutés', () => {
    const w = fixtures.world();
    const wk = w.week();
    const slot = w.slot(wk, '2026-12-05', 'dinner');
    slot.entries.push({ id: 'c1', kind: 'custom', name: 'Pizza', ingredients: [{ ingredientId: w.ing('Mozzarella').id, qty: 250, unit: 'g' }] });
    const { rows } = w.shopping(wk);
    eq(w.row(rows, 'Mozzarella').display, '250 g');
  });

  test('restes servis la semaine suivante : aucun achat la semaine suivante', () => {
    const w = fixtures.world();
    const c = w.carbonara();
    const wk1 = w.week('2026-12-05');
    const wk2 = w.week('2026-12-12');
    const prep = w.cook(wk1, '2026-12-11', 'dinner', c);
    w.leftover(wk2, '2026-12-12', 'dinner', prep);
    eq(w.shopping(wk2).rows.length, 0);
    eq(w.row(w.shopping(wk1).rows, 'Pâtes').display, '500 g');
  });

  test('couche utilisateur : coche, hausse après achat, correction, masquage', () => {
    const w = fixtures.world();
    const c = w.carbonara();
    const wk = w.week();
    w.cook(wk, '2026-12-05', 'lunch', c);
    let rows = w.shopping(wk).rows;
    const pates = w.row(rows, 'Pâtes');
    const list = { overrides: {}, manualItems: [] };
    list.overrides[pates.key] = { checked: true, checkedParts: { mass: 500 } };
    let merged = S.merge(rows, list);
    assert(w.row(merged.rows, 'Pâtes').checked, 'coché');
    w.cook(wk, '2026-12-09', 'dinner', c);
    rows = w.shopping(wk).rows;
    merged = S.merge(rows, list);
    const p2 = w.row(merged.rows, 'Pâtes');
    assert(!p2.checked, 'décoché car il en faut plus');
    eq(p2.increase, '+500 g depuis l’achat');
    const lard = w.row(rows, 'Lardons');
    list.overrides[lard.key] = { qty: 1, unit: 'kg', baseSig: 'autre' };
    const l2 = w.row(S.merge(rows, list).rows, 'Lardons');
    eq(l2.display, '1 kg');
    eq(l2.computedDisplay, '600 g');
    assert(l2.overrideStale);
    list.overrides[w.row(rows, 'Parmesan').key] = { hidden: true };
    const m3 = S.merge(rows, list);
    assert(!w.row(m3.rows, 'Parmesan'), 'masqué');
    eq(m3.hidden.length, 1);
  });

  test('produits manuels et récurrents', () => {
    const w = fixtures.world({ recurringItems: [{ id: 'r1', name: 'Pain', qty: 2, unit: 'u', categoryId: 'r-feculents' }] });
    const wk = w.week();
    const rows = w.shopping(wk).rows;
    eq(rows.length, 1);
    eq(rows[0].display, '2 unités');
    const merged = S.merge(rows, { overrides: {}, manualItems: [{ id: 'm1', name: 'Papier toilette', qty: null, categoryId: 'r-hygiene', checked: false }] });
    eq(merged.rows.length, 2);
    const groups = S.group(merged.rows, App.catalog.defaultCategories(fixtures.NOW).filter((c) => c.type === 'rayon'));
    eq(groups[0].rayon.name, 'Féculents', 'ordre des rayons respecté');
    eq(groups[1].rayon.name, 'Hygiène et entretien');
  });

  test('corrections obsolètes détectées', () => {
    const rows = [{ key: 'ing:a' }];
    deepEq(S.staleOverrideKeys({ overrides: { 'ing:a': {}, 'ing:b': {} } }, rows), ['ing:b']);
  });

  test('point d’extension stock : déduit ce qui est à la maison', () => {
    const w = fixtures.world();
    const c = w.carbonara();
    const wk = w.week();
    w.cook(wk, '2026-12-05', 'lunch', c);
    const pates = w.ing('Pâtes');
    const oeufs = w.ing('Œufs');
    const res = App.shopping.compute({ week: wk, weeks: w.weeks, dishesById: w.dishes, ingredientsById: w.ingredients, settings: w.settings, pantry: { [pates.id]: { mass: 200 }, [oeufs.id]: { count: 6 } } });
    eq(w.row(res.rows, 'Pâtes').display, '300 g');
    assert(!w.row(res.rows, 'Œufs'), 'œufs déjà à la maison');
  });
});
