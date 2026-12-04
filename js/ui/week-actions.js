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

  const household = () => store().state.settings.householdSize;

  /** États { date: { repas: nombre de personnes (0 = libre) } } depuis la semaine type. */
  function statesFromTemplate(start) {
    const s = store().state.settings;
    const out = {};
    for (let i = 0; i < 7; i++) {
      const date = D.addDays(start, i);
      const t = s.template[D.weekday(date)] || {};
      out[date] = {};
      for (const m of D.MEALS) out[date][m] = PL.peopleOf(t[m], s.householdSize);
    }
    return out;
  }

  function statesFromWeek(week) {
    const out = {};
    for (const date of PL.weekDays(week)) {
      out[date] = {};
      for (const m of D.MEALS) {
        const slot = week.slots.find((s) => s.date === date && s.meal === m);
        out[date][m] = slot && slot.state !== 'free' ? slot.people : 0;
      }
    }
    return out;
  }

  /** Libellé d'une case : Libre / Famille / 1 pers. / n pers. */
  function toggleLabel(n) {
    if (!n) return 'Libre';
    if (n === household()) return 'Famille';
    return `${n} pers.`;
  }

  function toggleButton(attr, n) {
    const cls = ['toggle', n ? 'on' : '', n === 1 && household() > 1 ? 'solo' : ''].join(' ');
    return html`<button type="button" class="${cls}" ${raw(attr)} aria-pressed="${!!n}">${toggleLabel(n)}</button>`;
  }

  function setupTable(start, states, meals) {
    return html`
      <table class="setup-table">
        <thead><tr><th scope="col">Jour</th>${meals.map((m) => html`<th scope="col">${D.MEAL_LABELS[m]}</th>`)}</tr></thead>
        <tbody>${Array.from({ length: 7 }, (_, i) => D.addDays(start, i)).map((date) => html`
          <tr>
            <th scope="row">${D.dayTitle(date)}</th>
            ${meals.map((m) => html`<td>${toggleButton(`data-toggle="${date}|${m}"`, (states[date] && states[date][m]) || 0)}</td>`)}
          </tr>`)}
        </tbody>
      </table>
      <p class="hint">Touche une case pour passer de « Libre » à « Famille » (${household()} pers.) puis « 1 pers. ». Libre : rien à préparer (cantine, extérieur…). 1 pers. : repas solo, choisi parmi les plats cochés « repas solo ».</p>`;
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
      const n = PL.nextPeople(states[date][meal] || 0, household());
      states[date][meal] = n;
      b.classList.toggle('on', !!n);
      b.classList.toggle('solo', n === 1 && household() > 1);
      b.setAttribute('aria-pressed', String(!!n));
      b.textContent = toggleLabel(n);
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
        const lost = week.slots.filter((s) => s.entries.length && states[s.date] && states[s.date][s.meal] === 0);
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
    if (!report || report === true) return null;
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

  function showText(title, text) {
    App.ui.openDialog({
      title,
      size: 'full',
      body: html`<p class="hint">Sélectionne le texte puis copie-le.</p><textarea class="input export-text" readonly rows="16">${text}</textarea>`,
      actions: [{ label: 'Fermer', value: 'close', variant: 'primary', submit: true }]
    });
  }

  const CONTENT_LABELS = { menu: 'Menu', shopping: 'Liste de courses', both: 'Menu et courses' };
  const FILE_BASES = { menu: 'menu', shopping: 'courses', both: 'menu-et-courses' };

  /**
   * Exporter le menu, la liste ou les deux : aperçu du texte, partage, copie, PDF, .txt, .md.
   * initial : 'menu' | 'shopping' | 'both'
   */
  async function openExport(week, initial = 'menu') {
    const s = store();
    let content = initial;
    let style = s.state.settings.exportStyle === 'detailed' ? 'detailed' : 'simple';
    const ctx = exportContext();
    const sh = s.shoppingFor(week.id);
    const text = () => App.exporter.compose(week, ctx, sh, content, style);
    const title = () => `${CONTENT_LABELS[content]} — semaine du ${D.formatFR(week.startDate)}`;
    const fileBase = () => `${FILE_BASES[content]}-${week.startDate}`;
    const seg = (name, value, label, current) => html`<button type="button" class="seg-btn" data-seg="${name}" data-val="${value}" aria-pressed="${value === current}">${label}</button>`;

    function printDoc() {
      const parts = [];
      if (content !== 'shopping') parts.push(App.printer.menuDoc(week, ctx));
      if (content !== 'menu' && sh && sh.total) parts.push(App.printer.shoppingDoc(week, sh));
      const doc = parts.length === 2 ? html`${parts[0]}<div class="p-break"></div>${parts[1]}` : parts[0];
      App.printer.print(doc, `${CONTENT_LABELS[content]} ${D.formatFR(week.startDate).replace(/\//g, '-')}`);
    }

    function markdown() {
      const parts = [];
      if (content !== 'shopping') parts.push(App.exporter.menuMarkdown(week, ctx));
      if (content !== 'menu' && sh && sh.total) parts.push(App.exporter.shoppingMarkdown(week, sh));
      return parts.join('\n\n');
    }

    await App.ui.openDialog({
      title: 'Exporter',
      size: 'full',
      body: html`
        <div class="seg" role="group" aria-label="Contenu">
          ${seg('content', 'menu', 'Menu', content)}${seg('content', 'shopping', 'Courses', content)}${seg('content', 'both', 'Les deux', content)}
        </div>
        <div class="seg" role="group" aria-label="Présentation">
          ${seg('style', 'simple', 'Texte simple', style)}${seg('style', 'detailed', 'Détaillé', style)}
        </div>
        <textarea class="input export-preview" name="preview" readonly rows="14" aria-label="Aperçu du texte">${text()}</textarea>
        <p class="hint">Pour Samsung Notes : « Partager », puis choisis Samsung Notes : une note modifiable est créée. Le PDF, lui, s’importe dans Samsung Notes pour cocher au stylet.</p>
        <div class="actions-row">
          <button type="button" class="btn small secondary" data-dlg-action="pdf">${icon('print')} PDF</button>
          <button type="button" class="btn small secondary" data-dlg-action="txt">${icon('download')} Fichier .txt</button>
          <button type="button" class="btn small secondary" data-dlg-action="md">${icon('download')} Markdown</button>
        </div>`,
      actions: [
        { label: 'Copier', value: 'copy', variant: 'secondary' },
        { label: 'Partager', value: 'share', variant: 'primary', submit: true }
      ],
      onOpen(api) {
        on(api.body, 'click', '[data-seg]', (e, b) => {
          if (b.dataset.seg === 'content') content = b.dataset.val;
          else {
            style = b.dataset.val;
            s.updateSettings({ exportStyle: style }).catch(() => { /* préférence non enregistrée : sans gravité */ });
          }
          api.body.querySelectorAll(`[data-seg="${b.dataset.seg}"]`).forEach((x) => x.setAttribute('aria-pressed', String(x === b)));
          api.field('preview').value = text();
        });
      },
      async onAction(v) {
        const t = text();
        if (v === 'pdf') { printDoc(); return v; }
        if (v === 'md') { App.exporter.download(`${fileBase()}.md`, markdown(), 'text/markdown;charset=utf-8'); return v; }
        if (!t.trim()) { App.ui.toast('Rien à exporter : la liste de courses est vide.', { type: 'error' }); return false; }
        if (v === 'txt') { App.exporter.download(`${fileBase()}.txt`, t); return v; }
        if (v === 'copy') {
          if (await App.exporter.copyText(t)) { App.ui.toast('Texte copié.', { type: 'success' }); return v; }
          App.ui.toast('Copie impossible ici : sélectionne le texte de l’aperçu.', { type: 'error' });
          return false;
        }
        if (v === 'share') {
          const r = await App.exporter.shareText(title(), t);
          if (r === 'cancelled') return false;
          if (r === 'copied') App.ui.toast('Partage indisponible ici : texte copié, colle-le dans Samsung Notes.', { type: 'success' });
          if (r === 'manual') { App.ui.toast('Partage indisponible : sélectionne le texte de l’aperçu.', { type: 'error' }); return false; }
          return v;
        }
        return null;
      }
    });
  }

  const exportMenu = (week) => openExport(week, 'menu');
  const exportShopping = (week) => openExport(week, 'shopping');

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
    reports, openCreateWeek, openWeekSetup, runGenerate, openExport, exportMenu, exportShopping, deleteWeekFlow,
    showText, toggleLabel, toggleButton, icon
  };
})(window.App = window.App || {});
