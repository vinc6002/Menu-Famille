/**
 * Tableau de bord : semaine en cours, prochaines courses, repas à planifier,
 * accès rapide à la liste, rappels (sauvegarde, stockage).
 */
(function (App) {
  'use strict';

  const { html, mount } = App.dom;
  const D = App.dates;
  const PL = App.planning;
  const icon = App.ui.icon;
  const C = App.ui.common;
  const W = App.ui.weekActions;
  const store = () => App.store;

  function storageNotice(s) {
    if (s.storage === 'localstorage') {
      return html`<div class="notice warn">${icon('warn')}<p>Stockage simplifié (IndexedDB indisponible) : les photos sont désactivées. Ouvre l’application depuis son adresse web pour un stockage complet.</p></div>`;
    }
    if (s.storage === 'memory') {
      return html`<div class="notice danger">${icon('warn')}<p><strong>Rien ne sera conservé</strong> : le navigateur bloque le stockage (navigation privée ?). Ouvre l’application dans une fenêtre normale.</p></div>`;
    }
    return '';
  }

  function backupNotice(s) {
    const dishes = store().dishList().length;
    if (!dishes) return '';
    const last = s.meta.app && s.meta.app.lastBackupAt;
    const days = last ? D.diffDays(last.slice(0, 10), D.today()) : null;
    if (days != null && days < 30) return '';
    return html`<div class="notice">${icon('save')}<p>${last ? `Dernière sauvegarde il y a ${days} jours.` : 'Aucune sauvegarde exportée pour l’instant.'} Effacer les données du navigateur effacerait tout.</p>
      <button type="button" class="btn small secondary" data-act="backup">Exporter</button></div>`;
  }

  function dayLine(week, date, idx) {
    const slots = PL.sortedSlots(week).filter((s) => s.date === date);
    return html`
      <li class="dash-day ${date === D.today() ? 'today' : ''}">
        <span class="dash-day-name">${D.cap(D.dayShort(date))} ${D.formatShort(date)}</span>
        <span class="dash-day-meals">${slots.map((s) => html`
          <span class="dash-meal ${s.state}">
            <span class="dash-meal-label">${D.MEAL_SHORT[s.meal]}</span>
            ${s.state === 'free' ? html`<span class="muted">libre</span>` : !s.entries.length ? html`<span class="todo-text">à planifier</span>` :
              App.prep.slotGroups(s, idx, store().state.dishes).map((g, i) => {
                const left = g.role === 'leftover' || g.role === 'fridge';
                const name = g.role === 'fridge' ? (g.name ? `restes : ${g.name}` : 'restes') : g.name;
                const sides = g.sides.map((x) => ` ${App.exporter.lower(x.name)}`).join('');
                return html`${i ? ' · ' : ''}<span class="${left ? 'leftover-text' : ''}${g.entry.forKids ? ' kids-text' : ''}">${left ? '↺ ' : ''}${g.entry.forKids ? 'petits : ' : ''}${name}${sides}</span>${g.kids.length ? html`<span class="kids-text"> · petits : ${g.kids.map((k) => k.name).join(', ')}</span>` : ''}`;
              })}
          </span>`)}
        </span>
      </li>`;
  }

  function weekCard(week) {
    const s = store();
    const idx = s.index();
    const stats = s.weekStats(week);
    const sh = s.shoppingFor(week.id);
    const t = D.today();
    const running = PL.containsDate(week, t);
    const leftovers = s.availableLeftovers(week);
    return html`
      <section class="card">
        <div class="card-head">
          <div>
            <h2>${PL.weekLabel(week)}</h2>
            <p class="muted">${running ? 'En cours' : week.startDate > t ? `Commence ${D.relative(week.startDate)}` : 'Terminée'} · jusqu’au ${D.formatFR(PL.endDate(week))}</p>
          </div>
        </div>
        <div class="shop-date ${week.shoppingDate === t ? 'now' : ''}">
          ${icon('cart')}
          <div><strong>Courses ${D.dayName(week.shoppingDate)} ${D.formatFR(week.shoppingDate)}</strong>
          <span class="muted">${D.relative(week.shoppingDate)}</span></div>
        </div>
        <div class="stats">
          <div class="stat"><span class="stat-n">${stats.planned}</span><span class="stat-l">repas planifiés</span></div>
          <div class="stat ${stats.todo ? 'attention' : ''}"><span class="stat-n">${stats.todo}</span><span class="stat-l">à planifier</span></div>
          <div class="stat"><span class="stat-n">${stats.leftovers}</span><span class="stat-l">repas de restes</span></div>
          <div class="stat"><span class="stat-n">${sh ? sh.total : 0}</span><span class="stat-l">produits${sh && sh.checked ? ` · ${sh.checked} cochés` : ''}</span></div>
        </div>
        ${stats.warnings ? html`<div class="notice warn">${icon('warn')}<p>${stats.warnings} préparation${stats.warnings > 1 ? 's' : ''} à vérifier (restes insuffisants ou tardifs).</p></div>` : ''}
        ${leftovers.length ? html`<p class="hint">${icon('leftover')} Restes à placer : ${leftovers.map((l) => `${App.format.num(l.status.remaining)} portion${l.status.remaining >= 2 ? 's' : ''} de ${l.status.dish.name} (${D.slotLabel(l.status.cook.slot).toLowerCase()})`).join(' · ')}</p>` : ''}
        <div class="actions-row">
          ${stats.todo ? html`<button type="button" class="btn primary" data-act="generate" data-week="${week.id}">${icon('magic')} Générer ${stats.todo} repas</button>` : ''}
          <button type="button" class="btn ${stats.todo ? 'secondary' : 'primary'}" data-act="open-menu" data-start="${week.startDate}">${icon('calendar')} Voir le menu</button>
          <button type="button" class="btn secondary" data-act="open-shopping" data-start="${week.startDate}">${icon('cart')} Liste de courses</button>
        </div>
        <ul class="dash-week">${PL.weekDays(week).map((d) => dayLine(week, d, idx))}</ul>
      </section>`;
  }

  function render(el) {
    const s = store();
    const st = s.state;
    const dishes = s.dishList();
    const week = s.currentWeek();
    const list = s.weeksList();
    const next = week ? list.find((w) => w.startDate > week.startDate) : null;
    mount(el, html`
      ${st.error ? html`<div class="notice danger">${icon('warn')}<p>${st.error}</p></div>` : ''}
      ${storageNotice(st)}
      ${dishes.length && st.settings.typesReview === 'pending' ? html`<div class="notice">${icon('info')}
        <div>
          <p><strong>Mise à jour installée, tes ${dishes.length} plats sont conservés.</strong> Nouveau : plats « à accompagner » + accompagnements, repas solo et plats de secours pour les petits. Prends une minute pour classer tes plats.</p>
          <div class="banner-actions"><button type="button" class="btn small primary" data-act="classify">Classer mes plats</button></div>
        </div>
      </div>` : ''}
      ${!dishes.length ? html`
        <section class="card onboarding">
          <h2>Bienvenue !</h2>
          <p>Commence par ta bibliothèque de plats : nom, ingrédients et quantités pour ta famille. Le générateur s’en sert ensuite pour proposer les menus et la liste de courses.</p>
          <div class="actions-row">
            <a class="btn primary" href="#/plats/nouveau">${icon('plus')} Ajouter un plat</a>
            <button type="button" class="btn secondary" data-act="samples">Charger des plats d’exemple</button>
          </div>
        </section>` : ''}
      ${week ? weekCard(week) : html`
        <section class="card">
          ${C.emptyState('calendar', 'Aucune semaine planifiée', 'Choisis les repas à prévoir, puis laisse le générateur proposer un menu.',
            html`<button type="button" class="btn primary" data-act="create-week">${icon('plus')} Planifier une semaine</button>`)}
        </section>`}
      ${week && !next ? html`
        <section class="card compact">
          <div class="card-head"><div><h2>Semaine suivante</h2><p class="muted">Pas encore planifiée.</p></div>
          <button type="button" class="btn secondary" data-act="create-week">${icon('plus')} Planifier</button></div>
        </section>` : ''}
      ${backupNotice(st)}
    `);
  }

  App.views = App.views || {};
  App.views.dashboard = {
    nav: 'accueil',
    title: 'Tableau de bord',
    render,
    actions: {
      'open-menu': (e, t) => { store().selectWeekStart(t.dataset.start); location.hash = '#/menus'; },
      'open-shopping': (e, t) => { store().selectWeekStart(t.dataset.start); location.hash = '#/courses'; },
      generate: async (e, t) => {
        const week = store().state.weeks[t.dataset.week];
        if (week) await W.runGenerate(week);
      },
      'create-week': async () => {
        const w = await W.openCreateWeek();
        if (w) { store().selectWeekStart(w.startDate); location.hash = '#/menus'; }
      },
      samples: async () => {
        const n = await App.ui.run(() => store().loadSamples());
        if (n != null) App.ui.toast(n ? `${n} plats d’exemple ajoutés.` : 'Les plats d’exemple sont déjà là.', { type: 'success' });
      },
      backup: () => App.views.settings.exportJSON(false),
      classify: () => App.ui.classifyDishes()
    }
  };
})(window.App = window.App || {});
