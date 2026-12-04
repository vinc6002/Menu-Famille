/**
 * Sélecteurs en dialogue : choisir un plat, choisir un créneau.
 */
(function (App) {
  'use strict';

  const { html, $, on } = App.dom;
  const D = App.dates;
  const PL = App.planning;
  const icon = App.ui.icon;

  /**
   * Choisir un plat de la bibliothèque. Renvoie l'id du plat ou null.
   * opts = { title, meal, people, excludeId, mode: 'meal' | 'side' | 'kids' }
   *   meal : plats et plats complets d'abord, puis secours des petits, puis accompagnements
   *   side : accompagnements d'abord ; kids : plats de secours des petits d'abord
   */
  function pickDish(opts = {}) {
    const store = App.store;
    const mode = opts.mode || 'meal';
    const all = store.dishList().filter((d) => d.id !== opts.excludeId);
    const kindOf = App.dishes.kindOf;
    const kidsOf = App.dishes.kidsOf;
    const groupOf = (d) => {
      if (mode === 'side') return kindOf(d) === 'side' ? 0 : 1;
      if (mode === 'kids') return kidsOf(d) === 'backup' ? 0 : kindOf(d) === 'side' ? 2 : 1;
      return kindOf(d) === 'side' ? 2 : kidsOf(d) === 'backup' ? 1 : 0;
    };
    const HEADS = {
      meal: ['', 'Plats de secours pour les petits', 'Accompagnements'],
      side: ['', 'Autres plats', ''],
      kids: ['', 'Autres plats', 'Accompagnements']
    }[mode];
    let query = '';

    function list() {
      const q = App.format.normalizeName(query);
      const usage = App.prep.usage(store.index());
      const today = D.today();
      const items = all
        .filter((d) => !q || App.format.normalizeName(d.name).includes(q) || App.format.normalizeName(store.categoryName(d.categoryId)).includes(q))
        .sort((a, b) => (groupOf(a) - groupOf(b)) || (b.favorite - a.favorite) || App.format.compareFR(a.name, b.name));
      if (!all.length) return html`<p class="muted">La bibliothèque est vide. Ajoute des plats depuis l’onglet Plats.</p>`;
      if (!items.length) return html`<p class="muted">Aucun plat ne correspond à « ${query} ».</p>`;
      let lastGroup = 0;
      return items.map((d) => {
        const g = groupOf(d);
        const head = g !== lastGroup && HEADS[g] ? html`<h3 class="pick-head">${HEADS[g]}</h3>` : '';
        lastGroup = g;
        const used = (usage.get(d.id) || []).filter((u) => u.date <= today);
        const last = used.length ? used[used.length - 1].date : null;
        const mealOk = !opts.meal || !d.meals || !d.meals.length || d.meals.includes(opts.meal);
        const avoid = d.avoidUntil && d.avoidUntil >= today;
        const soloMismatch = mode === 'meal' && opts.people && kindOf(d) !== 'side' && ((opts.people === 1 && !d.solo && store.state.settings.householdSize > 1) || (opts.people > 1 && d.solo));
        return html`${head}
          <button type="button" class="pick-item" data-dlg-action="dish:${d.id}">
            ${App.ui.common.dishThumb(d, 'small')}
            <span class="pick-main">
              <span class="pick-name">${d.favorite ? icon('star', 'filled star') : ''}${d.name}</span>
              <span class="pick-sub">${store.categoryName(d.categoryId)} · ${d.servings} pers. · ${App.dishes.servicesLabel(d)}${last ? ` · servi ${D.relative(last)}` : ''}</span>
              ${!mealOk ? html`<span class="pick-warn">Pas prévu pour ce repas</span>` : ''}
              ${avoid ? html`<span class="pick-warn">À éviter jusqu’au ${D.formatFR(d.avoidUntil)}</span>` : ''}
              ${soloMismatch ? html`<span class="pick-warn">${d.solo ? 'Prévu pour les repas solo' : 'Pas marqué « repas solo »'}</span>` : ''}
            </span>
          </button>`;
      });
    }

    return App.ui.openDialog({
      title: opts.title || 'Choisir un plat',
      size: 'full',
      body: html`
        ${opts.hint ? html`<p class="hint">${opts.hint}</p>` : ''}
        <label class="search">
          ${icon('search')}
          <input class="input" type="search" name="q" placeholder="Rechercher un plat" autocomplete="off" aria-label="Rechercher un plat">
        </label>
        <div class="pick-list" data-pick-list>${list()}</div>`,
      onOpen(api) {
        const input = api.field('q');
        input.addEventListener('input', () => { query = input.value; App.dom.mount($('[data-pick-list]', api.body), list()); });
        input.addEventListener('keydown', (e) => { if (e.key === 'Enter') e.preventDefault(); });
      },
      onAction(value) { return value && value.startsWith('dish:') ? value.slice(5) : null; }
    });
  }

  /**
   * Choisir un créneau d'une semaine. Renvoie l'id du créneau ou null.
   * opts = { title, week, message, isAllowed(slot) → true | 'raison' }
   */
  function pickSlot(opts) {
    const store = App.store;
    const idx = store.index();
    const days = PL.weekDays(opts.week);
    const slotsBy = (date) => PL.sortedSlots(opts.week).filter((s) => s.date === date);
    return App.ui.openDialog({
      title: opts.title || 'Choisir un créneau',
      size: 'full',
      body: html`
        ${opts.message ? html`<p class="dlg-text">${opts.message}</p>` : ''}
        <div class="slot-pick">${days.map((date) => html`
          <div class="slot-pick-day">
            <h3>${D.dayTitle(date)}</h3>
            ${slotsBy(date).map((s) => {
              const allowed = opts.isAllowed ? opts.isAllowed(s) : true;
              const content = s.state === 'free' ? `Libre${s.freeLabel ? ` · ${s.freeLabel}` : ''}` : s.entries.length ? App.ui.common.slotText(s, idx) : 'À planifier';
              return html`<button type="button" class="pick-item slot-choice" data-dlg-action="slot:${s.id}" ${allowed === true ? '' : App.dom.raw('disabled')}>
                <span class="pick-main">
                  <span class="pick-name">${D.MEAL_LABELS[s.meal]} · ${s.people} pers.</span>
                  <span class="pick-sub">${content}</span>
                  ${allowed !== true && typeof allowed === 'string' ? html`<span class="pick-warn">${allowed}</span>` : ''}
                </span>
              </button>`;
            })}
          </div>`)}
        </div>`,
      onAction(value) { return value && value.startsWith('slot:') ? value.slice(5) : null; }
    });
  }

  App.ui.pickDish = pickDish;
  App.ui.pickSlot = pickSlot;
  void on;
})(window.App = window.App || {});
