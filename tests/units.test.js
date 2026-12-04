/* Tests : unités, dates, noms, catalogue */
group('Unités et conversions', () => {
  const U = App.units;

  test('kg, cl et l sont convertis en unité de base', () => {
    deepEq(U.toBase(1.5, 'kg'), { dim: 'mass', value: 1500 });
    deepEq(U.toBase(40, 'cl'), { dim: 'volume', value: 400 });
    deepEq(U.toBase(1.2, 'l'), { dim: 'volume', value: 1200 });
    deepEq(U.toBase(3, 'u'), { dim: 'count', value: 3 });
  });

  test('une unité inconnue ou une quantité négative est refusée', () => {
    let threw = false;
    try { U.toBase(1, 'tasse'); } catch (e) { threw = true; }
    assert(threw, 'unité inconnue acceptée');
    threw = false;
    try { U.toBase(-1, 'g'); } catch (e) { threw = true; }
    assert(threw, 'quantité négative acceptée');
  });

  test('arrondi : unités à l’entier supérieur, avec tolérance', () => {
    eq(U.roundBase('count', 3.75), 4);
    eq(U.roundBase('count', 3.0000001), 3);
    eq(U.roundBase('count', 3), 3);
    eq(U.roundBase('mass', 499.6), 500);
    eq(U.roundBase('mass', 0.3), 1, 'une petite quantité ne disparaît pas');
    eq(U.roundBase('mass', 0), 0);
  });

  test('affichage : g → kg, ml → cl ou l, unités au pluriel', () => {
    eq(U.formatBase('mass', 1000), '1 kg');
    eq(U.formatBase('mass', 1250), '1,25 kg');
    eq(U.formatBase('mass', 600), '600 g');
    eq(U.formatBase('volume', 800), '80 cl');
    eq(U.formatBase('volume', 15), '15 ml');
    eq(U.formatBase('volume', 1500), '1,5 l');
    eq(U.formatBase('count', 6), '6 unités');
    eq(U.formatBase('count', 1), '1 unité');
  });

  test('saisie avec virgule décimale', () => {
    eq(U.parseQty('1,5'), 1.5);
    eq(U.parseQty(' 40 '), 40);
    assert(Number.isNaN(U.parseQty('abc')));
    assert(Number.isNaN(U.parseQty('')));
  });
});

group('Dates', () => {
  const D = App.dates;
  test('jour de la semaine et format JJ/MM/AAAA', () => {
    eq(D.weekday('2026-12-05'), 6, 'le 05/12/2026 est un samedi');
    eq(D.formatFR('2026-12-05'), '05/12/2026');
    eq(D.parseFR('5/12/2026'), '2026-12-05');
    eq(D.parseFR('31/02/2026'), null);
  });
  test('calculs insensibles au changement d’heure', () => {
    eq(D.addDays('2026-03-28', 2), '2026-03-30');
    eq(D.diffDays('2026-10-24', '2026-10-26'), 2);
    eq(D.addDays('2026-12-30', 3), '2027-01-02');
  });
  test('jour précédent / suivant', () => {
    eq(D.nextWeekday('2026-12-03', 6), '2026-12-05');
    eq(D.prevWeekday('2026-12-05', 5), '2026-12-04');
    eq(D.prevWeekday('2026-12-05', 6), '2026-12-05');
  });
});

group('Noms et catalogue', () => {
  const N = App.format.normalizeName;
  test('« Œufs » et « oeuf » sont le même ingrédient', () => {
    eq(N('Œufs'), N('oeuf'));
    eq(N('Pâtes'), N('pates'));
    eq(N('  Crème   fraîche '), 'creme fraiche');
  });
  test('rangement automatique par rayon (le mot-clé le plus long gagne)', () => {
    const G = App.catalog.guessRayon;
    eq(G('Coulis de tomate'), 'r-epicerie-salee');
    eq(G('Tomates'), 'r-fruits-legumes');
    eq(G('Pommes de terre'), 'r-fruits-legumes');
    eq(G('Lardons'), 'r-viandes');
    eq(G('Crème fraîche'), 'r-laitiers');
    eq(G('Lait de coco'), 'r-epicerie-salee');
    eq(G('Pâtes'), 'r-feculents');
    eq(G('Œufs'), 'r-frais');
    eq(G('Papier toilette'), 'r-hygiene');
    eq(G('Truc inconnu'), 'r-autres');
  });
  test('recherche d’un ingrédient par nom, alias compris', () => {
    const a = App.catalog.makeIngredient('Œufs', 'u', fixtures.NOW);
    a.aliases = ['oeufs bio'];
    eq(App.catalog.findIngredient([a], 'oeuf'), a);
    eq(App.catalog.findIngredient([a], 'Oeufs bio'), a);
    eq(App.catalog.findIngredient([a], 'Lait'), null);
  });
  test('validation du formulaire de plat', () => {
    const errs = App.dishes.validateForm({ name: '', servings: 0, servicesPerBatch: 1, meals: [], ingredients: [{ name: 'Pâtes', qty: 'x', unit: 'g' }, { name: 'pates', qty: 1, unit: 'kg' }] });
    assert(errs.name && errs.servings && errs.meals, 'champs obligatoires');
    assert(errs['ing-0-qty'], 'quantité invalide');
    assert(errs['ing-1-name'], 'doublon détecté (même ingrédient, même dimension)');
    const ok = App.dishes.validateForm({ name: 'Riz', servings: 4, servicesPerBatch: 2, meals: ['dinner'], ingredients: [{ name: 'Riz', qty: '0,5', unit: 'kg' }] });
    deepEq(ok, {});
  });
});
