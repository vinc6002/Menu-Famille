/**
 * Actions sur une semaine, partagées par le tableau de bord, Menus et Courses :
 * création, configuration, génération, exports, suppression.
 */
(function (App) {
  'use strict';

  const { html, raw, on } = App.dom;
  const D = App.dates;
  const PL = App.planning;
  const icon = App.ui.icon;
  const store = () => App.store;

  /** Derniers rapports du générateur, par semaine (affichés dans Menus). */
  const reports = new Map();

  function mealsFor(week) {
    const s = store().state.settings;
    return D.MEALS.filter((m) => m !== 'breakfast' || s.breakfastEnabled || (week && week.slots.some((x) => x.meal === 'breakfast')));
  }

  function statesFromTemplate(start) {
    const s = store().state.settings;
    const out = {};
    for (let i = 0; i < 7; i++) {
      const date = D.addDays(start, i);
      const t = s.template[D.weekday(date)] || {};
      out[date] = { breakfast: !!t.breakfast, lunch: !!t.lunch, dinner: !!t.dinner };
    }
    return out;
  }

  function statesFromWeek(week) {
    const out = {};
    for (const date of PL.weekDays(week)) {
      out[date] = {};
      for (const m of D.MEALS) {
        const slot = week.slots.find((s) => s.date === date && s.meal === m);
        out[date][m] = !!slot && slot.state !== 'free';
      }
    }
    return out;
  }

  function setupTable(start, states, meals) {
    return html`
      <table class="setup-table">
        <thead><tr><th scope="col">Jour</th>${meals.map((m) => html`<th scope="col">${D.MEAL_LABELS[m]}</th>`)}</tr></thead>
        <tbody>${Array.from({ length: 7 }, (_, i) => D.addDays(start, i)).map((date) => html`
          <tr>
            <th scope="row">${D.dayTitle(date)}</th>
            ${meals.map((m) => {
              const on = !!(states[date] && states[date][m]);
              return html`<td><button type="button" class="toggle ${on ? 'on' : ''}" data-toggle="${date}|${m}" aria-pressed="${on}">${on ? 'À prévoir' : 'Libre'}</button></td>`;
            })}
          </tr>`)}
        </tbody>
      </table>
      <p class="hint">« Libre » : repas sans préparation (extérieur, cantine, invitation…).</p>`;
  }

  /** Rappel de la date au format JJ/MM/AAAA sous un champ date (son affichage dépend du téléphone). */
  const dateEcho = (iso) => (D.isISO(iso) ? `${D.cap(D.dayName(iso))} ${D.formatFR(iso)}` : '');
  function bindDateEchoes(root) {
    root.querySelectorAll('input[type=date]').forEach((input) => {
      const echo = root.querySelector(`[data-echo="${input.name}"]`);
      if (!echo) return;
      const update = () => { echo.textContent = dateEcho(input.value); };
      input.addEventListener('input', update);
      input.addEventListener('change', update);
    });
  }

  function bindToggles(root, states) {
    on(root, 'click', '[data-toggle]', (e, b) => {
      const [date, meal] = b.dataset.toggle.split('|');
      states[date] = states[date] || {};
      states[date][meal] = !states[date][meal];
      const v = states[date][meal];
      b.classList.toggle('on', v);
      b.setAttribute('aria-pressed', String(v));
      b.textContent = v ? 'À prévoir' : 'Libre';
    });
  }

  /** Dialogue de création d'une semaine. Renvoie la semaine créée ou null. */
  async function openCreateWeek(startSuggestion) {
    const s = store().state.settings;
    let start = startSuggestion || PL.suggestStart(s, store().weeksList(), D.today());
    const states = statesFromTemplate(start);
    const meals = mealsFor(null);
    const body = () => html`
      <div class="field-row">
        <label class="field">
          <span class="field-label">Début de la semaine</span>
          <input class="input" type="date" name="start" value="${start}" required>
          <span class="hint" data-echo="start">${dateEcho(start)}</span>
          <span class="field-error" data-error-for="start"></span>
        </label>
        <label class="field">
          <span class="field-label">Jour des courses</span>
          <input class="input" type="date" name="shopping" value="${PL.defaultShoppingDate(s, start)}" required>
          <span class="hint" data-echo="shopping">${dateEcho(PL.defaultShoppingDate(s, start))}</span>
          <span class="field-error" data-error-for="shopping"></span>
        </label>
      </div>
      <div data-setup>${setupTable(start, states, meals)}</div>`;
    let created = null;
    const result = await App.ui.openDialog({
      title: 'Nouvelle semaine',
      size: 'full',
      body,
      actions: [
        { label: 'Créer', value: 'create', variant: 'secondary' },
        { label: 'Créer et générer', value: 'create-generate', variant: 'primary', submit: true }
      ],
      onOpen(api) {
        bindToggles(api.body, states);
        bindDateEchoes(api.body);
        api.field('start').addEventListener('change', () => {
          const v = api.field('start').value;
          if (!D.isISO(v)) return;
          start = v;
          for (const k of Object.keys(states)) delete states[k];
          Object.assign(states, statesFromTemplate(start));
          api.field('shopping').value = PL.defaultShoppingDate(s, start);
          api.body.querySelector('[data-echo="shopping"]').textContent = dateEcho(api.field('shopping').value);
          App.dom.mount(api.body.querySelector('[data-setup]'), setupTable(start, states, meals));
        });
      },
      async onAction(value, api) {
        if (value !== 'create' && value !== 'create-generate') return null;
        const startDate = api.field('start').value;
        const shoppingDate = api.field('shopping').value;
        const errors = {};
        if (!D.isISO(startDate)) errors.start = 'Choisis une date.';
        if (!D.isISO(shoppingDate)) errors.shopping = 'Choisis une date.';
        if (Object.keys(errors).length) { api.setErrors(errors); return false; }
        const clash = PL.overlaps(store().weeksList(), startDate);
        if (clash) { api.setErrors({ start: `Chevauche la ${PL.weekLabel(clash).toLowerCase()}.` }); return false; }
        const cleanStates = {};
        for (let i = 0; i < 7; i++) { const d = D.addDays(startDate, i); cleanStates[d] = states[d] || {}; }
        created = await store().createWeek({ startDate, shoppingDate, states: cleanStates });
        return value;
      }
    });
    if (!created) return null;
    if (result === 'create-generate') await runGenerate(created);
    else App.ui.toast(`${PL.weekLabel(created)} créée.`, { type: 'success' });
    return created;
  }

  /** Configuration d'une semaine existante. */
  async function openWeekSetup(week) {
    const states = statesFromWeek(week);
    const meals = mealsFor(week);
    const hasEntries = week.slots.some((s) => s.entries.length);
    await App.ui.openDialog({
      title: `Configurer la ${PL.weekLabel(week).toLowerCase()}`,
      size: 'full',
      body: html`
        <div class="field-row">
          <label class="field">
            <span class="field-label">Début de la semaine</span>
            <input class="input" type="date" name="start" value="${week.startDate}" ${hasEntries ? raw('disabled') : ''}>
            <span class="hint" data-echo="start">${dateEcho(week.startDate)}</span>
            ${hasEntries ? html`<span class="hint">Vide le menu pour changer cette date.</span>` : ''}
            <span class="field-error" data-error-for="start"></span>
          </label>
          <label class="field">
            <span class="field-label">Jour des courses</span>
            <input class="input" type="date" name="shopping" value="${week.shoppingDate}">
            <span class="hint" data-echo="shopping">${dateEcho(week.shoppingDate)}</span>
            <span class="field-error" data-error-for="shopping"></span>
          </label>
        </div>
        ${setupTable(week.startDate, states, meals)}`,
      actions: [
        { label: 'Annuler', value: 'cancel', variant: 'ghost' },
        { label: 'Enregistrer', value: 'save', variant: 'primary', submit: true }
      ],
      onOpen(api) { bindToggles(api.body, states); bindDateEchoes(api.body); },
      async onAction(value, api) {
        if (value !== 'save') return null;
        const shoppingDate = api.field('shopping').value;
        const startDate = api.field('start').value;
        if (!D.isISO(shoppingDate)) { api.setErrors({ shopping: 'Choisis une date.' }); return false; }
        if (!hasEntries && !D.isISO(startDate)) { api.setErrors({ start: 'Choisis une date.' }); return false; }
        const lost = week.slots.filter((s) => s.entries.length && states[s.date] && states[s.date][s.meal] === false);
        if (lost.length) {
          const ok = await App.ui.confirm({
            title: 'Retirer des repas ?',
            message: html`Ces créneaux deviennent libres et perdent leur repas :<ul>${lost.map((s) => html`<li>${D.slotLabel(s)}</li>`)}</ul>`,
            confirmLabel: 'Continuer', danger: true
          });
          if (!ok) return false;
        }
        await store().updateWeekSetup(week.id, { startDate: hasEntries ? undefined : startDate, shoppingDate, states });
        App.ui.undoToast('Semaine mise à jour.');
        return value;
      }
    });
  }

  /** Génère le menu d'une semaine (ou de créneaux précis). */
  async function runGenerate(week, opts = {}) {
    const s = store();
    if (!s.dishList().length) {
      App.ui.toast('Ajoute d’abord des plats à la bibliothèque.', { type: 'error' });
      return null;
    }
    let mode = 'fill';
    if (!opts.slotIds) {
      const todo = week.slots.filter((x) => x.state !== 'free' && !x.entries.length && !x.locked).length;
      const planned = week.slots.filter((x) => x.entries.length).length;
      if (planned) {
        const v = await App.ui.choose({
          title: 'Générer le menu',
          options: [
            { value: 'fill', label: 'Compléter les créneaux vides', hint: `${todo} créneau${todo > 1 ? 'x' : ''} à planifier` },
            { value: 'all', label: 'Tout régénérer', hint: 'Les créneaux verrouillés ne bougent pas' }
          ]
        });
        if (!v) return null;
        mode = v;
        if (mode === 'fill' && !todo) { App.ui.toast('Tous les créneaux sont déjà planifiés.'); return null; }
      } else if (!todo) {
        App.ui.toast('Aucun créneau à planifier : configure la semaine.', { type: 'error' });
        return null;
      }
    }
    const report = await App.ui.run(() => s.generateWeek(week.id, { mode, slotIds: opts.slotIds }));
    if (!report) return null;
    reports.set(week.id, report);
    const parts = [];
    parts.push(`${report.created} plat${report.created > 1 ? 's' : ''} proposé${report.created > 1 ? 's' : ''}`);
    if (report.leftovers) parts.push(`${report.leftovers} repas de restes`);
    if (report.empty.length) parts.push(`${report.empty.length} créneau${report.empty.length > 1 ? 'x' : ''} sans plat`);
    App.ui.undoToast(`Menu généré : ${parts.join(', ')}.`);
    s.emit('report');
    return report;
  }

  function exportContext() {
    const s = store();
    return { index: s.index(), dishesById: s.state.dishes };
  }

  async function deliverText(title, text, filenameBase, markdown, kind) {
    const choice = await App.ui.choose({
      title,
      message: 'Pour Samsung Notes : « Partager » puis choisis Samsung Notes (une note modifiable est créée), ou crée un PDF et importe-le pour cocher à la main.',
      options: [
        { value: 'share', label: 'Partager le texte', hint: 'Menu de partage du téléphone' },
        { value: 'pdf', label: 'PDF / imprimer', hint: '« Enregistrer au format PDF » dans la fenêtre d’impression' },
        { value: 'copy', label: 'Copier le texte' },
        { value: 'txt', label: 'Télécharger le fichier texte (.txt)' },
        { value: 'md', label: 'Télécharger en Markdown (.md)' }
      ]
    });
    if (!choice) return;
    if (choice === 'share') {
      const r = await App.exporter.shareText(title, text);
      if (r === 'copied') App.ui.toast('Partage indisponible ici : texte copié, colle-le dans Samsung Notes.', { type: 'success' });
      else if (r === 'manual') showText(title, text);
    } else if (choice === 'copy') {
      if (await App.exporter.copyText(text)) App.ui.toast('Texte copié.', { type: 'success' });
      else showText(title, text);
    } else if (choice === 'txt') {
      App.exporter.download(`${filenameBase}.txt`, text);
    } else if (choice === 'md') {
      App.exporter.download(`${filenameBase}.md`, markdown, 'text/markdown;charset=utf-8');
    } else if (choice === 'pdf') {
      kind();
    }
  }

  function showText(title, text) {
    App.ui.openDialog({
      title,
      size: 'full',
      body: html`<p class="hint">Sélectionne le texte puis copie-le.</p><textarea class="input export-text" readonly rows="16">${text}</textarea>`,
      actions: [{ label: 'Fermer', value: 'close', variant: 'primary', submit: true }]
    });
  }

  async function exportMenu(week) {
    const ctx = exportContext();
    const stamp = week.startDate;
    await deliverText(
      `Menu — semaine du ${D.formatFR(week.startDate)}`,
      App.exporter.menuText(week, ctx),
      `menu-${stamp}`,
      App.exporter.menuMarkdown(week, ctx),
      () => App.printer.print(App.printer.menuDoc(week, ctx), `Menu ${D.formatFR(week.startDate).replace(/\//g, '-')}`)
    );
  }

  async function exportShopping(week) {
    const sh = store().shoppingFor(week.id);
    if (!sh || !sh.total) { App.ui.toast('La liste de courses est vide.', { type: 'error' }); return; }
    await deliverText(
      `Liste de courses — semaine du ${D.formatFR(week.startDate)}`,
      App.exporter.shoppingText(week, sh),
      `courses-${week.startDate}`,
      App.exporter.shoppingMarkdown(week, sh),
      () => App.printer.print(App.printer.shoppingDoc(week, sh), `Courses ${D.formatFR(week.startDate).replace(/\//g, '-')}`)
    );
  }

  async function deleteWeekFlow(week) {
    const ok = await App.ui.confirm({
      title: 'Supprimer la semaine ?',
      message: `La ${PL.weekLabel(week).toLowerCase()}, son menu et sa liste de courses seront supprimés définitivement.`,
      confirmLabel: 'Supprimer',
      danger: true
    });
    if (!ok) return;
    await App.ui.run(() => store().deleteWeek(week.id), 'Semaine supprimée.');
  }

  App.ui.weekActions = {
    reports, openCreateWeek, openWeekSetup, runGenerate, exportMenu, exportShopping, deleteWeekFlow, showText, icon
  };
})(window.App = window.App || {});
