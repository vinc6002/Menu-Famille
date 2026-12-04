/**
 * Page Plats : bibliothèque (cartes, recherche, filtres) et fiche d'un plat.
 */
(function (App) {
  'use strict';

  const { html, raw, mount } = App.dom;
  const D = App.dates;
  const F = App.format;
  const U = App.units;
  const icon = App.ui.icon;
  const C = App.ui.common;
  const store = () => App.store;

  const ui = { q: '', filter: 'all' };

  function lastServed(dishId) {
    const t = D.today();
    const past = store().dishUsage(dishId).filter((u) => u.date <= t);
    return past.length ? past[past.length - 1].date : null;
  }

  function card(d) {
    const last = lastServed(d.id);
    const avoid = d.avoidUntil && d.avoidUntil >= D.today();
    return html`
      <article class="dish-card ${d.archived ? 'archived' : ''}">
        <a class="dish-link" href="#/plats/${d.id}">
          ${C.dishThumb(d)}
          <span class="dish-info">
            <span class="dish-name">${d.name}</span>
            <span class="dish-meta">${store().categoryName(d.categoryId)} · ${d.servings} pers. · ${App.dishes.servicesLabel(d)}</span>
            <span class="dish-tags">
              ${C.dishBadges(d)}
              ${avoid ? html`<span class="badge warn">${icon('ban')}Évité jusqu’au ${D.formatShort(d.avoidUntil)}</span>` : ''}
              ${d.prepTimeMin ? html`<span class="badge plain">${icon('clock')}${d.prepTimeMin} min</span>` : ''}
              ${last ? html`<span class="badge plain">Servi ${D.relative(last)}</span>` : ''}
            </span>
          </span>
        </a>
        <button type="button" class="icon-btn fav ${d.favorite ? 'on' : ''}" data-act="fav" data-id="${d.id}" aria-pressed="${d.favorite}" aria-label="${d.favorite ? 'Retirer des favoris' : 'Ajouter aux favoris'}">${icon('star', d.favorite ? 'filled' : '')}</button>
      </article>`;
  }

  const kindOf = (d) => App.dishes.kindOf(d);
  const kidsOf = (d) => App.dishes.kidsOf(d);
  const TRAIT_FILTERS = {
    main: ['À accompagner', (d) => kindOf(d) === 'main'],
    side: ['Accompagnements', (d) => kindOf(d) === 'side'],
    solo: ['Repas solo', (d) => !!d.solo],
    'kids-avoid': ['Pas pour les petits', (d) => kidsOf(d) === 'avoid'],
    'kids-backup': ['Secours petits', (d) => kidsOf(d) === 'backup']
  };

  function filtered() {
    const s = store();
    const q = F.normalizeName(ui.q);
    const base = ui.filter === 'archived' ? s.dishList({ archived: true }) : s.dishList();
    return base.filter((d) => {
      if (ui.filter === 'fav' && !d.favorite) return false;
      if (ui.filter === 'avoid' && !(d.avoidUntil && d.avoidUntil >= D.today())) return false;
      if (TRAIT_FILTERS[ui.filter] && !TRAIT_FILTERS[ui.filter][1](d)) return false;
      if (ui.filter.startsWith('cat-') || store().state.categories[ui.filter]) { if (d.categoryId !== ui.filter) return false; }
      if (!q) return true;
      const hay = [d.name, s.categoryName(d.categoryId), ...d.ingredients.map((l) => (s.state.ingredients[l.ingredientId] || {}).name || '')].map(F.normalizeName).join(' ');
      return hay.includes(q);
    });
  }

  function renderList(el) {
    const s = store();
    const all = s.dishList();
    const archived = s.dishList({ archived: true });
    if (!all.length && !archived.length) {
      mount(el, html`${C.emptyState('dish', 'Ta bibliothèque est vide', 'Ajoute les plats que ta famille mange souvent, avec les quantités habituelles.',
        html`<a class="btn primary" href="#/plats/nouveau">${icon('plus')} Ajouter un plat</a>
             <button type="button" class="btn secondary" data-act="samples">Charger des plats d’exemple</button>`)}`);
      return;
    }
    const cats = s.dishCategories().filter((c) => all.some((d) => d.categoryId === c.id));
    const chip = (value, label, count) => html`<button type="button" class="chip ${ui.filter === value ? 'on' : ''}" data-act="filter" data-value="${value}" aria-pressed="${ui.filter === value}">${label}${count != null ? html` <span class="chip-count">${count}</span>` : ''}</button>`;
    const list = filtered();
    const pending = s.state.settings.typesReview === 'pending';
    mount(el, html`
      ${pending ? html`<div class="notice">${icon('info')}
        <div>
          <p><strong>Nouveau : types de plats.</strong> Tes plats sont bien là. J’ai deviné leur type d’après leur catégorie (ex. « Viande » = à accompagner, « Légumes » = accompagnement). Vérifie en une minute, et indique ceux que les petits ne mangent pas.</p>
          <div class="banner-actions"><button type="button" class="btn small primary" data-act="classify">Classer mes plats</button><button type="button" class="btn small ghost" data-act="classify-done">C’est bon</button></div>
        </div>
      </div>` : ''}
      <label class="search">
        ${icon('search')}
        <input class="input" id="dish-search" type="search" placeholder="Rechercher un plat ou un ingrédient" value="${ui.q}" data-input="search" autocomplete="off" aria-label="Rechercher">
      </label>
      <div class="chips scroll" role="toolbar" aria-label="Filtres">
        ${chip('all', 'Tous', all.length)}
        ${chip('fav', 'Favoris', all.filter((d) => d.favorite).length)}
        ${chip('avoid', 'À éviter', all.filter((d) => d.avoidUntil && d.avoidUntil >= D.today()).length)}
        ${Object.entries(TRAIT_FILTERS).map(([k, [label, fn]]) => { const n = all.filter(fn).length; return n || ui.filter === k ? chip(k, label, n) : ''; })}
        ${cats.map((c) => chip(c.id, c.name, all.filter((d) => d.categoryId === c.id).length))}
        ${archived.length ? chip('archived', 'Archivés', archived.length) : ''}
      </div>
      ${list.length ? html`<div class="dish-grid">${list.map(card)}</div>` : html`<p class="muted center">Aucun plat ne correspond.</p>`}
      ${!pending && all.length ? html`<p class="center"><button type="button" class="btn small ghost" data-act="classify">${icon('sliders')} Classer mes plats (type, petits, solo)</button></p>` : ''}
      <a class="fab" href="#/plats/nouveau" aria-label="Ajouter un plat">${icon('plus')}<span>Ajouter</span></a>`);
  }

  /* ---------- Fiche ---------- */

  function renderDetail(el, params) {
    const s = store();
    const d = s.state.dishes[params.id];
    if (!d || d.deleted) {
      mount(el, C.emptyState('dish', 'Plat introuvable', 'Il a peut-être été supprimé.', html`<a class="btn secondary" href="#/plats">Retour aux plats</a>`));
      return;
    }
    const usage = s.dishUsage(d.id);
    const t = D.today();
    const past = usage.filter((u) => u.date <= t);
    const future = usage.filter((u) => u.date > t);
    const photo = C.photoUrl(d.photoId);
    const avoid = d.avoidUntil && d.avoidUntil >= t;
    const meals = D.MEALS.filter((m) => d.meals.includes(m)).map((m) => D.MEAL_LABELS[m]).join(', ');
    mount(el, html`
      <a class="back" href="#/plats">${icon('left')} Plats</a>
      <article class="card dish-detail">
        ${photo ? html`<img class="dish-photo" src="${photo}" alt="Photo : ${d.name}">` : ''}
        <div class="card-head">
          <div>
            <h2>${d.name}</h2>
            <p class="muted">${s.categoryName(d.categoryId)}${d.archived ? ' · archivé' : ''}</p>
          </div>
          ${d.archived ? '' : html`<button type="button" class="icon-btn fav ${d.favorite ? 'on' : ''}" data-act="fav" data-id="${d.id}" aria-pressed="${d.favorite}" aria-label="Favori">${icon('star', d.favorite ? 'filled' : '')}</button>`}
        </div>
        <dl class="facts">
          <div><dt>Personnes</dt><dd>${d.servings}</dd></div>
          <div><dt>Repas obtenus</dt><dd>${App.dishes.servicesLabel(d)}</dd></div>
          <div><dt>Préparation</dt><dd>${d.prepTimeMin ? `${d.prepTimeMin} min` : '—'}</dd></div>
          <div><dt>Repas</dt><dd>${meals || '—'}</dd></div>
          <div><dt>Type</dt><dd>${(App.dishes.KINDS.find(([v]) => v === kindOf(d)) || [])[1]}</dd></div>
          <div><dt>Les petits</dt><dd>${(App.dishes.KIDS.find(([v]) => v === kidsOf(d)) || [])[1]}</dd></div>
          ${d.solo ? html`<div><dt>Repas solo</dt><dd>Oui</dd></div>` : ''}
        </dl>
        <p class="hint">Une préparation = ${App.format.num(App.dishes.capacity(d))} portions (${d.servings} personnes × ${d.servicesPerBatch} repas).${d.targetEveryDays ? ` Fréquence souhaitée : tous les ${d.targetEveryDays} jours.` : ''}</p>
        ${avoid ? html`<div class="notice warn">${icon('ban')}<p>À éviter jusqu’au ${D.formatFR(d.avoidUntil)} : le générateur ne le propose pas.</p><button type="button" class="btn small secondary" data-act="unavoid" data-id="${d.id}">Ne plus éviter</button></div>` : ''}
        ${d.description ? html`<p class="description">${d.description}</p>` : ''}
        <h3>Ingrédients <span class="muted">(toute la préparation)</span></h3>
        ${d.ingredients.length ? html`<table class="ing-table">
          <tbody>${d.ingredients.map((l) => {
            const ing = s.state.ingredients[l.ingredientId];
            return html`<tr><td>${ing ? ing.name : 'Ingrédient supprimé'}<span class="muted small-block">${ing ? s.categoryName(ing.categoryId) : ''}</span></td><td class="num">${U.formatQty(l.qty, l.unit)}</td></tr>`;
          })}</tbody></table>` : html`<p class="muted">Aucun ingrédient.</p>`}
        <div class="actions-row">
          ${d.archived ? html`<button type="button" class="btn primary" data-act="restore" data-id="${d.id}">Restaurer dans la bibliothèque</button>` : html`
            <a class="btn primary" href="#/plats/${d.id}/modifier">${icon('edit')} Modifier</a>
            <button type="button" class="btn secondary" data-act="add-to-menu" data-id="${d.id}">${icon('calendar')} Ajouter au menu</button>
            <button type="button" class="btn secondary" data-act="duplicate" data-id="${d.id}">${icon('copy')} Dupliquer</button>
            ${avoid ? '' : html`<button type="button" class="btn secondary" data-act="avoid" data-id="${d.id}">${icon('ban')} Éviter un temps</button>`}`}
          <button type="button" class="btn ghost danger-text" data-act="delete" data-id="${d.id}">${icon('trash')} Supprimer</button>
        </div>
      </article>
      <section class="card">
        <h3>Historique</h3>
        ${usage.length ? html`
          <p class="muted">Cuisiné ${past.filter((u) => u.role === 'cook').length} fois${future.length ? ` · ${future.length} repas à venir` : ''}.</p>
          <ul class="history">${[...usage].reverse().slice(0, 12).map((u) => html`
            <li><span>${D.cap(D.dayName(u.date))} ${D.formatFR(u.date)} · ${D.MEAL_LABELS[u.meal].toLowerCase()}</span>
                <span class="badge ${u.role}">${u.role === 'cook' ? 'Cuisson' : 'Restes'}</span></li>`)}
          </ul>` : html`<p class="muted">Jamais servi pour l’instant.</p>`}
      </section>`);
  }

  async function avoidFlow(id) {
    const t = D.today();
    const options = [[7, 'Une semaine'], [14, 'Deux semaines'], [30, 'Un mois'], [60, 'Deux mois']];
    const v = await App.ui.choose({
      title: 'Éviter ce plat',
      message: 'Le générateur ne le proposera pas pendant cette période.',
      options: options.map(([n, label]) => ({ value: String(n), label, hint: `Jusqu’au ${D.formatFR(D.addDays(t, n))}` }))
    });
    if (!v) return;
    await App.ui.run(() => store().setAvoidUntil(id, D.addDays(t, Number(v))), 'Plat mis de côté.');
  }

  async function deleteFlow(id) {
    const s = store();
    const d = s.state.dishes[id];
    const use = s.dishUseCount(id);
    const ok = await App.ui.confirm({
      title: `Supprimer « ${d.name} » ?`,
      message: use.total
        ? `Ce plat apparaît dans ${use.total} repas${use.upcoming ? `, dont ${use.upcoming} à venir` : ''}. Il sera archivé : retiré de la bibliothèque et du générateur, mais les menus qui le citent restent lisibles et leur liste de courses intacte.`
        : 'Ce plat n’a jamais été servi : il sera supprimé définitivement.',
      confirmLabel: use.total ? 'Archiver' : 'Supprimer',
      danger: true
    });
    if (!ok) return;
    const r = await App.ui.run(() => s.deleteDish(id));
    if (r === 'archived') App.ui.toast(`${d.name} archivé.`, { type: 'success' });
    if (r === 'deleted') App.ui.toast(`${d.name} supprimé.`, { type: 'success' });
    location.hash = '#/plats';
  }

  async function addToMenu(id) {
    const s = store();
    let week = s.weekByStart(s.selectedStart()) || s.currentWeek();
    if (!week) {
      week = await App.ui.weekActions.openCreateWeek();
      if (!week) return;
    }
    const slotId = await App.ui.pickSlot({
      title: `Ajouter ${s.state.dishes[id].name}`,
      week,
      message: `${PLlabel(week)} : choisis le créneau.`,
      isAllowed: (slot) => (slot.entries.some((e) => e.kind === 'prep' && (App.prep.infoOf(s.index(), e.prepId) || { prep: {} }).prep.dishId === id) ? 'Déjà prévu ici' : true)
    });
    if (!slotId) return;
    const prep = await App.ui.run(() => s.addDish(slotId, id), 'Ajouté au menu.');
    if (prep) s.selectWeekStart(week.startDate);
  }
  const PLlabel = (w) => App.planning.weekLabel(w);

  /* ---------- Classement rapide : type, petits, repas solo ---------- */

  const KIND_SHORT = [['full', 'Complet'], ['main', 'À accomp.'], ['side', 'Accomp.']];
  const KIDS_SHORT = [['ok', 'Mangent'], ['avoid', 'N’aiment pas'], ['backup', 'Secours']];

  function classifyRow(d) {
    const seg = (field, options, current) => html`
      <div class="seg small" role="group" aria-label="${field === 'kind' ? 'Type' : 'Les petits'} : ${d.name}">
        ${options.map(([v, l]) => html`<button type="button" class="seg-btn" data-dlg-action="trait:${d.id}:${field}:${v}" aria-pressed="${current === v}">${l}</button>`)}
      </div>`;
    return html`
      <li class="type-row" data-dish="${d.id}">
        <span class="type-head">
          <span class="type-name">${d.name}<span class="muted"> · ${store().categoryName(d.categoryId)}</span></span>
          <button type="button" class="seg-btn solo-btn" data-dlg-action="trait:${d.id}:solo:${d.solo ? '0' : '1'}" aria-pressed="${!!d.solo}" aria-label="Repas solo : ${d.name}">${icon('person')}Solo</button>
        </span>
        <span class="type-line"><span class="type-label">Type</span>${seg('kind', KIND_SHORT, kindOf(d))}</span>
        <span class="type-line"><span class="type-label">Petits</span>${seg('kids', KIDS_SHORT, kidsOf(d))}</span>
      </li>`;
  }

  function classifyBody() {
    const s = store();
    const order = { main: 0, side: 1, full: 2 };
    const list = s.dishList().sort((a, b) => (order[kindOf(a)] - order[kindOf(b)]) || F.compareFR(a.name, b.name));
    const k = Number(s.state.settings.kidsCount) || 0;
    return html`
      <ul class="classify-help">
        <li><strong>Complet</strong> : servi seul (lasagnes, tartiflette…).</li>
        <li><strong>À accomp.</strong> : viande, poisson, œufs ; le menu ajoute un accompagnement (« poulet patates »).</li>
        <li><strong>Accomp.</strong> : légume ou féculent, jamais servi seul.</li>
        <li><strong>Petits</strong> : « N’aiment pas » = un plat de secours leur est prévu ce jour-là ; « Secours » = plat facile qu’ils aiment (2 ou 3 suffisent).</li>
        <li><strong>Solo</strong> : convient à un repas pour 1 personne.</li>
      </ul>
      <div class="sheet-row">
        <span>${icon('kids')} Nombre de petits</span>
        <div class="stepper">
          <button type="button" class="icon-btn" data-dlg-action="kids:-1" aria-label="Un enfant de moins">${icon('minus')}</button>
          <output data-kids-out aria-live="polite">${k}</output>
          <button type="button" class="icon-btn" data-dlg-action="kids:1" aria-label="Un enfant de plus">${icon('plus')}</button>
        </div>
      </div>
      <ul class="type-list">${list.map(classifyRow)}</ul>`;
  }

  async function classifyDishes() {
    const s = store();
    await App.ui.openDialog({
      title: 'Classer mes plats',
      size: 'full',
      body: classifyBody(),
      actions: [{ label: 'Terminé', value: 'done', variant: 'primary' }],
      async onAction(v, api) {
        if (v && v.startsWith('kids:')) {
          const n = Math.min(10, Math.max(0, (Number(s.state.settings.kidsCount) || 0) + Number(v.slice(5))));
          await s.updateSettings({ kidsCount: n });
          api.body.querySelector('[data-kids-out]').textContent = String(n);
          return false;
        }
        if (!v || !v.startsWith('trait:')) return v;
        const [, id, field, value] = v.split(':');
        const traits = field === 'solo' ? { solo: value === '1' } : { [field]: value };
        try {
          await s.setDishTraits(id, traits);
        } catch (e) {
          App.ui.toast(e.message, { type: 'error' });
          return false;
        }
        const row = api.body.querySelector(`[data-dish="${id}"]`);
        if (row) {
          row.outerHTML = classifyRow(s.state.dishes[id]).__html;
          const btn = api.body.querySelector(`[data-dish="${id}"] [data-dlg-action^="trait:${id}:${field}:"]${field === 'solo' ? '' : '[aria-pressed="true"]'}`);
          if (btn) btn.focus();
        }
        return false;
      }
    });
    await s.markTypesReviewed();
  }
  App.ui.classifyDishes = classifyDishes;

  const actions = {
    fav: (e, t) => App.ui.run(() => store().toggleFavorite(t.dataset.id)),
    filter: (e, t) => { ui.filter = t.dataset.value; store().emit('ui'); },
    samples: async () => {
      const n = await App.ui.run(() => store().loadSamples());
      if (n != null) App.ui.toast(n ? `${n} plats d’exemple ajoutés.` : 'Les plats d’exemple sont déjà là.', { type: 'success' });
    },
    duplicate: async (e, t) => {
      const copy = await App.ui.run(() => store().duplicateDish(t.dataset.id));
      if (copy) { App.ui.toast('Plat dupliqué.', { type: 'success' }); location.hash = `#/plats/${copy.id}/modifier`; }
    },
    avoid: (e, t) => avoidFlow(t.dataset.id),
    unavoid: (e, t) => App.ui.run(() => store().setAvoidUntil(t.dataset.id, null), 'Le plat peut de nouveau être proposé.'),
    restore: (e, t) => App.ui.run(() => store().restoreDish(t.dataset.id), 'Plat restauré.'),
    delete: (e, t) => deleteFlow(t.dataset.id),
    'add-to-menu': (e, t) => addToMenu(t.dataset.id),
    classify: () => classifyDishes(),
    'classify-done': () => App.ui.run(() => store().markTypesReviewed(), 'C’est noté.')
  };

  App.views = App.views || {};
  App.views.dishes = {
    nav: 'plats',
    title: 'Plats',
    render: renderList,
    actions,
    inputs: { search: (e, t) => { ui.q = t.value; store().emit('ui'); } }
  };
  App.views.dishDetail = {
    nav: 'plats',
    title: 'Plat',
    render: renderDetail,
    actions
  };
  void raw;
})(window.App = window.App || {});
