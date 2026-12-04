/**
 * Page Menus : vue hebdomadaire, génération, modifications manuelles.
 *
 * Modes d'interaction :
 *  - normal    : toucher un créneau ouvre sa fiche (ajouter, remplacer, déplacer…) ;
 *  - déplacer  : après « Déplacer », toucher le créneau de destination ;
 *  - sélection : toucher les créneaux à régénérer, puis « Régénérer ».
 */
(function (App) {
  'use strict';

  const { html, raw, mount } = App.dom;
  const D = App.dates;
  const P = App.prep;
  const PL = App.planning;
  const icon = App.ui.icon;
  const C = App.ui.common;
  const W = App.ui.weekActions;
  const store = () => App.store;

  const ui = { move: null, select: null, dismissed: new Set() };

  function currentWeek() { return store().weekByStart(store().selectedStart()); }

  /* ---------- Rendu ---------- */

  function entryBlock(entry, idx) {
    const d = C.describeEntry(entry, idx);
    return html`
      <span class="entry ${d.role}">
        <span class="entry-line"><span class="entry-name">${d.name}</span>${C.roleBadge(d.role)}</span>
        ${d.sub ? html`<span class="entry-sub">${d.sub}</span>` : ''}
        ${d.warnings.map((w) => html`<span class="entry-warn">${icon('warn')}${w}</span>`)}
      </span>`;
  }

  function slotRow(slot, idx) {
    const cls = ['slot', slot.state];
    if (slot.locked) cls.push('locked');
    if (ui.select && ui.select.has(slot.id)) cls.push('selected');
    if (ui.move) cls.push(ui.move.slotId === slot.id ? 'move-source' : 'move-target');
    let body;
    if (slot.state === 'free') body = html`<span class="slot-free">Repas libre${slot.freeLabel ? ` · ${slot.freeLabel}` : ''}</span>`;
    else if (!slot.entries.length) body = html`<span class="slot-todo">${icon('plus')} À planifier</span>`;
    else body = slot.entries.map((e) => entryBlock(e, idx));
    const label = `${D.slotLabel(slot)}, ${slot.state === 'free' ? 'repas libre' : slot.entries.length ? slot.entries.map((e) => C.entryText(e, idx)).join(' et ') : 'à planifier'}`;
    return html`
      <button type="button" class="${cls.join(' ')}" data-act="slot" data-slot="${slot.id}" aria-label="${label}">
        <span class="slot-head">
          <span class="slot-meal">${D.MEAL_LABELS[slot.meal]}</span>
          <span class="slot-meta">${slot.locked ? icon('lock') : ''}${slot.state !== 'free' ? html`${icon('people')}${slot.people}` : ''}</span>
        </span>
        <span class="slot-body">${body}</span>
        ${ui.select && ui.select.has(slot.id) ? html`<span class="slot-check">${icon('check')}</span>` : ''}
      </button>`;
  }

  function banner() {
    if (ui.move) {
      return html`<div class="mode-banner" role="status">
        <p>${icon('move')} Touche le créneau où placer <strong>${ui.move.name}</strong>.</p>
        <button type="button" class="btn small ghost" data-act="cancel-mode">Annuler</button>
      </div>`;
    }
    if (ui.select) {
      const n = ui.select.size;
      return html`<div class="mode-banner" role="status">
        <p>${icon('select')} Touche les créneaux à régénérer${n ? ` · ${n} sélectionné${n > 1 ? 's' : ''}` : ''}.</p>
        <div class="banner-actions">
          <button type="button" class="btn small ghost" data-act="cancel-mode">Annuler</button>
          <button type="button" class="btn small primary" data-act="regen-selected" ${n ? '' : raw('disabled')}>Régénérer</button>
        </div>
      </div>`;
    }
    return '';
  }

  function reportBox(week) {
    const r = W.reports.get(week.id);
    if (!r || ui.dismissed.has(r) || (!r.empty.length && !r.messages.length)) return '';
    return html`<div class="notice">${icon('info')}
      <div>
        ${r.messages.map((m) => html`<p>${m}</p>`)}
        ${r.empty.length ? html`<p>Non rempli${r.empty.length > 1 ? 's' : ''} : ${r.empty.map((x) => `${x.label} (${x.reason.charAt(0).toLowerCase()}${x.reason.slice(1)})`).join(' ; ')}</p>` : ''}
      </div>
      <button type="button" class="icon-btn" data-act="dismiss-report" aria-label="Masquer">${icon('close')}</button>
    </div>`;
  }

  function render(el) {
    const s = store();
    const start = s.selectedStart();
    const week = s.weekByStart(start);
    if (!week) {
      ui.move = null;
      ui.select = null;
      const cw = s.currentWeek();
      mount(el, html`
        ${C.weekNav(start)}
        ${C.emptyState('calendar', 'Pas de menu pour cette semaine', `Du ${D.formatFR(start)} au ${D.formatFR(D.addDays(start, 6))}.`,
          html`<button type="button" class="btn primary" data-act="create-week" data-start="${start}">${icon('plus')} Créer cette semaine</button>
               ${cw && cw.startDate !== start ? html`<button type="button" class="btn ghost" data-act="go-week" data-start="${cw.startDate}">Aller à la ${PL.weekLabel(cw).toLowerCase()}</button>` : ''}`)}`);
      return;
    }
    const idx = s.index();
    const stats = s.weekStats(week);
    const slots = PL.sortedSlots(week);
    mount(el, html`
      ${C.weekNav(start)}
      ${banner()}
      ${week.status === 'archived' ? html`<div class="notice">${icon('info')}<p>Semaine passée : ses recettes sont figées pour garder un historique exact.</p></div>` : ''}
      <div class="toolbar">
        <button type="button" class="btn primary" data-act="generate">${icon('magic')} Générer</button>
        <button type="button" class="btn secondary" data-act="select-mode">${icon('refresh')} Régénérer…</button>
        <button type="button" class="btn secondary" data-act="setup">${icon('sliders')} Configurer</button>
        <button type="button" class="btn secondary" data-act="export">${icon('share')} Exporter</button>
        <button type="button" class="icon-btn" data-act="more" aria-label="Plus d’actions">${icon('more')}</button>
      </div>
      <p class="stats-line">
        <span><strong>${stats.planned}</strong> planifié${stats.planned > 1 ? 's' : ''}</span>
        <span class="${stats.todo ? 'attention' : ''}"><strong>${stats.todo}</strong> à planifier</span>
        <span><strong>${stats.free}</strong> libre${stats.free > 1 ? 's' : ''}</span>
        <span><strong>${stats.leftovers}</strong> de restes</span>
      </p>
      ${reportBox(week)}
      <div class="days">
        ${PL.weekDays(week).map((date) => html`
          <section class="day ${date === D.today() ? 'today' : ''}">
            <h3 class="day-title">${D.dayTitle(date)}${date === D.today() ? html` <span class="chip small">Aujourd’hui</span>` : ''}${date === week.shoppingDate ? html` <span class="chip small shop">${icon('cart')} Courses</span>` : ''}</h3>
            <div class="day-slots">${slots.filter((sl) => sl.date === date).map((sl) => slotRow(sl, idx))}</div>
          </section>`)}
      </div>`);
  }

  /* ---------- Fiche d'un créneau ---------- */

  function entryActions(entry, d) {
    const b = (act, label, ic, extra = '') => html`<button type="button" class="btn small ${extra}" data-dlg-action="entry:${entry.id}:${act}">${icon(ic)} ${label}</button>`;
    if (d.role === 'cook') {
      const st = d.status;
      return [
        b('replace', 'Remplacer', 'refresh', 'secondary'),
        b('move', 'Déplacer', 'move', 'secondary'),
        b('factor', 'Quantités', 'people', 'secondary'),
        st && st.dish && st.dish.servicesPerBatch > 1 ? b('place', 'Placer des restes', 'leftover', 'secondary') : '',
        b('open-dish', 'Fiche du plat', 'dish', 'ghost'),
        b('remove', 'Retirer', 'trash', 'ghost danger-text')
      ];
    }
    if (d.role === 'leftover') {
      return [
        b('move', 'Déplacer', 'move', 'secondary'),
        b('replace-entry', 'Remplacer ce repas', 'refresh', 'secondary'),
        b('detach', 'Cuisiner à nouveau', 'dish', 'secondary'),
        b('remove', 'Retirer', 'trash', 'ghost danger-text')
      ];
    }
    return [
      b('move', 'Déplacer', 'move', 'secondary'),
      b('replace-entry', 'Remplacer', 'refresh', 'secondary'),
      b('remove', 'Retirer', 'trash', 'ghost danger-text')
    ];
  }

  function sheetBody(slotId) {
    const s = store();
    const found = PL.findSlot(s.weeksList(), slotId);
    if (!found) return html`<p>Ce créneau n’existe plus.</p>`;
    const { slot } = found;
    const idx = s.index();
    const leftoverChoices = P.leftoverOptions(idx, slot, s.state.dishes, s.state.settings);
    const entries = slot.entries.map((e) => {
      const d = C.describeEntry(e, idx);
      let details = '';
      if (d.role === 'cook' && d.status && d.status.dish) {
        const st = d.status;
        const fit = slot.people / st.dish.servings;
        details = html`
          <p class="sheet-detail">Coefficient ×${App.format.num(d.info.prep.factor)} · ${App.format.num(st.capacity)} portions préparées, ${App.format.num(Math.max(0, st.remaining))} en restes disponibles</p>
          ${Math.abs(fit - d.info.prep.factor) > 0.001 ? html`<div class="notice small">${icon('info')}<p>Le créneau compte ${slot.people} personnes : adapter les quantités (×${App.format.num(fit)}) ?</p>
            <button type="button" class="btn small secondary" data-dlg-action="entry:${e.id}:fit">Adapter</button></div>` : ''}`;
      } else if (d.role === 'leftover') {
        details = html`<p class="sheet-detail">Aucun achat : préparation de ${D.slotLabel(d.status.cook.slot).toLowerCase()}.</p>`;
      }
      return html`
        <div class="sheet-entry ${d.role}">
          <div class="entry-line"><strong>${d.name}</strong>${C.roleBadge(d.role)}</div>
          ${d.sub ? html`<p class="entry-sub">${d.sub}</p>` : ''}
          ${d.warnings.map((w) => html`<p class="entry-warn">${icon('warn')}${w}</p>`)}
          ${details}
          ${e.reason ? html`<p class="sheet-reason">${icon('magic')} ${e.reason}</p>` : ''}
          <div class="sheet-actions">${entryActions(e, d)}</div>
        </div>`;
    });
    return html`
      ${slot.state !== 'free' ? html`
        <div class="sheet-row">
          <span>Personnes à table</span>
          <div class="stepper">
            <button type="button" class="icon-btn" data-dlg-action="people:-1" aria-label="Une personne de moins" ${slot.people <= 1 ? raw('disabled') : ''}>${icon('minus')}</button>
            <output aria-live="polite">${slot.people}</output>
            <button type="button" class="icon-btn" data-dlg-action="people:1" aria-label="Une personne de plus">${icon('plus')}</button>
          </div>
        </div>` : html`<p class="sheet-free">Repas libre${slot.freeLabel ? ` · ${slot.freeLabel}` : ''} : rien à préparer, rien à acheter.</p>`}
      ${entries}
      <div class="sheet-group">
        <h3>${slot.entries.length ? 'Ajouter' : 'Que mange-t-on ?'}</h3>
        <div class="sheet-actions">
          <button type="button" class="btn small primary" data-dlg-action="add-dish">${icon('dish')} ${slot.entries.length ? 'Un autre plat' : 'Choisir un plat'}</button>
          ${leftoverChoices.length ? html`<button type="button" class="btn small secondary" data-dlg-action="add-leftover">${icon('leftover')} Des restes</button>` : ''}
          <button type="button" class="btn small secondary" data-dlg-action="add-custom">${icon('note')} Hors bibliothèque</button>
        </div>
      </div>
      <div class="sheet-group">
        <h3>Créneau</h3>
        <div class="sheet-actions">
          ${slot.state !== 'free' && !slot.locked ? html`<button type="button" class="btn small secondary" data-dlg-action="regen">${icon('magic')} Régénérer</button>` : ''}
          ${slot.state !== 'free' ? html`<button type="button" class="btn small secondary" data-dlg-action="lock">${icon(slot.locked ? 'unlock' : 'lock')} ${slot.locked ? 'Déverrouiller' : 'Verrouiller'}</button>` : ''}
          ${slot.state === 'free'
            ? html`<button type="button" class="btn small secondary" data-dlg-action="todo">${icon('plus')} Prévoir un repas</button>`
            : html`<button type="button" class="btn small ghost" data-dlg-action="free">${icon('ban')} Repas libre</button>`}
        </div>
        ${slot.locked ? html`<p class="hint">Verrouillé : le générateur ne touche pas à ce créneau.</p>` : ''}
      </div>`;
  }

  async function openSlotSheet(slotId) {
    const s = store();
    const found = s.findSlot(slotId);
    const title = `${D.cap(D.dayName(found.slot.date))} ${D.formatShort(found.slot.date)} · ${D.MEAL_LABELS[found.slot.meal]}`;
    const inPlace = async (value, api) => {
      const [kind, a, b] = value.split(':');
      const { slot } = s.findSlot(slotId);
      if (kind === 'people') { await s.setSlotPeople(slotId, slot.people + Number(a)); api.setBody(sheetBody(slotId)); return true; }
      if (kind === 'lock') { const locked = await s.toggleLock(slotId); App.ui.toast(locked ? 'Créneau verrouillé.' : 'Créneau déverrouillé.'); api.setBody(sheetBody(slotId)); return true; }
      if (kind === 'todo') { await s.setSlotTodo(slotId); api.setBody(sheetBody(slotId)); return true; }
      if (kind === 'entry' && b === 'fit') {
        const entry = slot.entries.find((e) => e.id === a);
        const info = P.infoOf(s.index(), entry.prepId);
        const dish = P.dishFor(info, s.state.dishes);
        await s.setPrepFactor(entry.prepId, slot.people / dish.servings);
        App.ui.toast('Quantités adaptées.', { type: 'success' });
        api.setBody(sheetBody(slotId));
        return true;
      }
      return false;
    };
    const value = await App.ui.openDialog({
      title,
      size: 'sheet',
      body: sheetBody(slotId),
      async onAction(v, api) {
        if (await inPlace(v, api)) return false;
        return v;
      }
    });
    if (value) await followUp(slotId, value);
  }

  /** Actions qui ferment la fiche puis ouvrent un autre dialogue. */
  async function followUp(slotId, value) {
    const s = store();
    let found;
    try { found = s.findSlot(slotId); } catch (e) { return; }
    const { week, slot } = found;
    const [kind, entryId, act] = value.split(':');

    if (kind === 'add-dish') {
      const dishId = await App.ui.pickDish({ title: 'Ajouter un plat', meal: slot.meal });
      if (!dishId) return;
      const prep = await App.ui.run(() => s.addDish(slotId, dishId));
      if (prep) afterAdd(prep, week.id);
      return;
    }
    if (kind === 'add-leftover') return chooseLeftover(slot);
    if (kind === 'add-custom') return openCustomMeal(slot);
    if (kind === 'regen') { await W.runGenerate(week, { slotIds: [slotId] }); return; }
    if (kind === 'free') {
      const label = await App.ui.prompt({ title: 'Repas libre', label: 'Précision (facultatif)', placeholder: 'Cantine, restaurant, invités…', suggestions: ['Cantine', 'Restaurant', 'Invités', 'Pique-nique', 'Chez la famille'], required: false, confirmLabel: 'Marquer libre', maxlength: 40 });
      if (label === null) return;
      await App.ui.run(() => s.setSlotFree(slotId, label));
      App.ui.undoToast('Créneau marqué libre.');
      return;
    }
    if (kind !== 'entry') return;

    const entry = slot.entries.find((e) => e.id === entryId);
    if (!entry) return;
    const idx = s.index();
    const info = entry.kind === 'prep' ? P.infoOf(idx, entry.prepId) : null;
    const role = P.roleOf(idx, entry);
    const name = C.entryText(entry, idx);

    switch (act) {
      case 'move':
        ui.move = { slotId, entryId, name };
        ui.select = null;
        s.emit('ui');
        return;
      case 'remove': {
        if (role === 'cook' && info && info.entries.length > 1) {
          const n = info.entries.length - 1;
          const v = await App.ui.choose({
            title: `Retirer ${name} ?`,
            options: [
              { value: 'all', label: `Retirer aussi ${n > 1 ? `les ${n} repas` : 'le repas'} de restes`, hint: info.entries.slice(1).map((r) => D.slotLabel(r.slot)).join(', ') },
              { value: 'one', label: 'Retirer seulement ce repas', hint: 'Le premier repas de restes devient la cuisson' }
            ]
          });
          if (!v) return;
          if (await App.ui.run(() => (v === 'all' ? s.removePreparation(entry.prepId) : s.removeEntry(slotId, entryId)))) App.ui.undoToast(`${name} retiré du menu.`);
        } else if (await App.ui.run(() => s.removeEntry(slotId, entryId))) {
          App.ui.undoToast(`${name} retiré du menu.`);
        }
        return;
      }
      case 'replace': {
        if (!info) return;
        const others = info.entries.slice(1);
        const dishId = await App.ui.pickDish({ title: `Remplacer ${name}`, meal: slot.meal, excludeId: info.prep.dishId });
        if (!dishId) return;
        if (others.length) {
          const newName = s.state.dishes[dishId].name;
          const ok = await App.ui.confirm({
            title: 'Remplacer aussi les restes ?',
            message: `${others.length > 1 ? `Les ${others.length} repas` : 'Le repas'} de restes (${others.map((r) => D.slotLabel(r.slot)).join(', ')}) deviendront des restes de « ${newName} ».`,
            confirmLabel: 'Remplacer'
          });
          if (!ok) return;
        }
        if (await App.ui.run(() => s.replacePrepDish(entry.prepId, dishId))) App.ui.undoToast('Plat remplacé.');
        return;
      }
      case 'replace-entry': {
        const dishId = await App.ui.pickDish({ title: `Remplacer ${name}`, meal: slot.meal });
        if (!dishId) return;
        if (await App.ui.run(() => s.replaceEntry(slotId, entryId, dishId))) App.ui.undoToast('Repas remplacé.');
        return;
      }
      case 'detach':
        await App.ui.run(() => s.detachEntry(slotId, entryId), 'Nouvelle préparation créée : ses ingrédients sont ajoutés aux courses.');
        return;
      case 'factor':
        if (info) await openFactor(info);
        return;
      case 'place':
        if (info) await placeLeftovers(info, week);
        return;
      case 'open-dish':
        if (info) location.hash = `#/plats/${info.prep.dishId}`;
        return;
      default:
    }
  }

  /** Après l'ajout manuel d'un plat à plusieurs repas, propose de placer ses restes. */
  function afterAdd(prep, weekId) {
    const s = store();
    const dish = s.state.dishes[prep.dishId];
    if (dish && dish.servicesPerBatch > 1) {
      App.ui.toast(`${dish.name} ajouté · ${dish.servicesPerBatch - 1} repas de restes à placer.`, {
        action: {
          label: 'Placer',
          run: async () => {
            const info = P.infoOf(s.index(), prep.id);
            if (info) await placeLeftovers(info, s.state.weeks[weekId]);
          }
        }
      });
    } else if (dish) {
      App.ui.toast(`${dish.name} ajouté au menu.`, { type: 'success' });
    }
  }

  async function chooseLeftover(slot) {
    const s = store();
    const options = P.leftoverOptions(s.index(), slot, s.state.dishes, s.state.settings);
    if (!options.length) { App.ui.toast('Aucun reste disponible avant ce créneau.'); return; }
    const v = await App.ui.choose({
      title: 'Servir des restes',
      message: 'Les restes ne génèrent aucun achat.',
      options: options.map((o) => ({
        value: o.info.prep.id,
        label: o.status.dish ? o.status.dish.name : 'Plat supprimé',
        hint: `Cuisiné ${D.slotLabel(o.info.entries[0].slot).toLowerCase()} · ${App.format.num(o.status.remaining)} portion${o.status.remaining >= 2 ? 's' : ''} disponible${o.status.remaining >= 2 ? 's' : ''}${o.status.remaining < slot.people ? ` (il en faut ${slot.people})` : ''}${o.late ? ' · au-delà du délai conseillé' : ''}`
      }))
    });
    if (!v) return;
    await App.ui.run(() => s.addLeftover(slot.id, v), 'Restes ajoutés au menu.');
  }

  async function placeLeftovers(info, week) {
    const s = store();
    const cook = info.entries[0];
    const st = P.statusOf(info, s.state.dishes, s.state.settings);
    const target = await App.ui.pickSlot({
      title: `Restes de ${st.dish ? st.dish.name : 'ce plat'}`,
      week,
      message: `${App.format.num(Math.max(0, st.remaining))} portion${st.remaining >= 2 ? 's' : ''} disponible${st.remaining >= 2 ? 's' : ''}. Choisis le créneau.`,
      isAllowed: (slot) => {
        if (info.entries.some((r) => r.slot.id === slot.id)) return 'Déjà servi ici';
        if (D.compareSlot(slot, cook.slot) <= 0) return 'Avant la cuisson';
        return true;
      }
    });
    if (!target) return;
    await App.ui.run(() => s.addLeftover(target, info.prep.id), 'Restes placés.');
  }

  /** Dialogue des quantités d'une préparation (coefficient). */
  async function openFactor(info) {
    const s = store();
    const dish = P.dishFor(info, s.state.dishes);
    if (!dish) return;
    let factor = info.prep.factor;
    const cookPeople = info.entries[0].slot.people;
    const summary = () => {
      const cap = dish.servings * dish.servicesPerBatch * factor;
      return `×${App.format.num(factor)} : ${App.format.num(cap)} portions, soit ${App.format.num(cookPeople)} pour la cuisson et ${App.format.num(Math.max(0, cap - cookPeople))} en restes.`;
    };
    await App.ui.openDialog({
      title: `Quantités · ${dish.name}`,
      size: 'modal',
      body: html`
        <p class="dlg-text">Recette enregistrée pour ${dish.servings} personnes et ${App.dishes.servicesLabel(dish)}. Le coefficient multiplie toutes les quantités achetées.</p>
        <label class="field">
          <span class="field-label">Coefficient</span>
          <input class="input" name="factor" inputmode="decimal" value="${App.format.num(factor, 3).replace(/ /g, '')}">
          <span class="field-error" data-error-for="factor"></span>
        </label>
        <div class="chips">
          ${[0.5, 1, 1.5, 2].map((f) => html`<button type="button" class="chip" data-factor="${f}">×${App.format.num(f)}</button>`)}
          <button type="button" class="chip" data-factor="${cookPeople / dish.servings}">Pour ${cookPeople} personnes</button>
        </div>
        <p class="hint" data-summary>${summary()}</p>`,
      actions: [
        { label: 'Annuler', value: 'cancel', variant: 'ghost' },
        { label: 'Enregistrer', value: 'save', variant: 'primary', submit: true }
      ],
      onOpen(api) {
        const input = api.field('factor');
        const update = () => {
          const f = App.units.parseQty(input.value);
          if (f > 0) { factor = f; api.body.querySelector('[data-summary]').textContent = summary(); }
        };
        input.addEventListener('input', update);
        App.dom.on(api.body, 'click', '[data-factor]', (e, b) => { input.value = App.format.num(Number(b.dataset.factor), 3).replace(/ /g, ''); update(); });
      },
      async onAction(v, api) {
        if (v !== 'save') return null;
        const f = App.units.parseQty(api.field('factor').value);
        if (!(f > 0) || f > 20) { api.setErrors({ factor: 'Indique un nombre entre 0,1 et 20 (ex. 1,5).' }); return false; }
        await s.setPrepFactor(info.prep.id, f);
        App.ui.toast('Quantités mises à jour.', { type: 'success' });
        return v;
      }
    });
  }

  /** Repas hors bibliothèque (avec ingrédients facultatifs). */
  async function openCustomMeal(slot) {
    const s = store();
    await App.ui.openDialog({
      title: 'Repas hors bibliothèque',
      size: 'full',
      body: html`
        <label class="field">
          <span class="field-label">Nom du repas</span>
          <input class="input" name="name" maxlength="80" placeholder="Ex. Pizza du marché" autocomplete="off">
          <span class="field-error" data-error-for="name"></span>
        </label>
        <div class="field">
          <span class="field-label">Ingrédients à acheter (facultatif)</span>
          ${App.ui.ingredientLines.render([])}
        </div>
        <label class="check-field">
          <input type="checkbox" name="toLibrary">
          <span>Ajouter aussi ce plat à la bibliothèque (pour ${slot.people} personnes)</span>
        </label>`,
      actions: [
        { label: 'Annuler', value: 'cancel', variant: 'ghost' },
        { label: 'Ajouter', value: 'save', variant: 'primary', submit: true }
      ],
      onOpen(api) { App.ui.ingredientLines.bind(api.body); },
      async onAction(v, api) {
        if (v !== 'save') return null;
        const name = api.field('name').value;
        const { lines, rows } = App.ui.ingredientLines.collect(api.body);
        try {
          if (api.field('toLibrary').checked) {
            const dish = await s.saveDish({ name, categoryId: App.catalog.CAT_AUTRE, description: '', prepTimeMin: '', servings: slot.people, servicesPerBatch: 1, meals: [slot.meal], favorite: false, targetEveryDays: null, ingredients: lines });
            await s.addDish(slot.id, dish.id);
          } else {
            await s.addCustom(slot.id, { name, ingredients: lines });
          }
        } catch (e) {
          if (e instanceof s.ValidationError) {
            api.setErrors({ name: e.errors.name });
            App.ui.ingredientLines.showErrors(rows, e.errors);
            return false;
          }
          throw e;
        }
        App.ui.toast('Repas ajouté.', { type: 'success' });
        return v;
      }
    });
  }

  /* ---------- Modes déplacer / sélectionner ---------- */

  async function moveTo(targetId) {
    const s = store();
    const m = ui.move;
    ui.move = null;
    if (targetId === m.slotId) { s.emit('ui'); return; }
    const { slot: target } = s.findSlot(targetId);
    let mode = 'add';
    if (target.entries.length) {
      const names = target.entries.map((e) => C.entryText(e, s.index())).join(' + ');
      const v = await App.ui.choose({
        title: 'Ce créneau est déjà prévu',
        message: `${D.slotLabel(target)} : ${names}`,
        options: [
          { value: 'swap', label: 'Échanger les deux repas' },
          { value: 'add', label: 'Ajouter au créneau', hint: 'Les deux plats seront servis ensemble' }
        ]
      });
      if (!v) { s.emit('ui'); return; }
      mode = v;
    }
    const ok = await App.ui.run(() => s.moveEntry(m.slotId, m.entryId, targetId, mode));
    if (ok !== undefined) App.ui.undoToast(`${m.name} déplacé : ${D.slotLabel(target).toLowerCase()}.`);
    else s.emit('ui');
  }

  App.views = App.views || {};
  App.views.menus = {
    nav: 'menus',
    title: 'Menus',
    render,
    onLeave() { ui.move = null; ui.select = null; },
    actions: {
      'week-prev': () => { ui.move = null; ui.select = null; C.shiftWeek(-1); },
      'week-next': () => { ui.move = null; ui.select = null; C.shiftWeek(1); },
      'go-week': (e, t) => store().selectWeekStart(t.dataset.start),
      'create-week': async (e, t) => { await W.openCreateWeek(t.dataset.start); },
      generate: () => { const w = currentWeek(); if (w) return W.runGenerate(w); },
      setup: () => { const w = currentWeek(); if (w) return W.openWeekSetup(w); },
      export: () => { const w = currentWeek(); if (w) return W.exportMenu(w); },
      more: async () => {
        const w = currentWeek();
        if (!w) return;
        const v = await App.ui.choose({
          title: PL.weekLabel(w),
          options: [
            { value: 'shopping', label: 'Liste de courses' },
            { value: 'delete', label: 'Supprimer la semaine', variant: 'danger' }
          ]
        });
        if (v === 'shopping') location.hash = '#/courses';
        if (v === 'delete') await W.deleteWeekFlow(w);
      },
      'select-mode': () => { ui.select = new Set(); ui.move = null; store().emit('ui'); },
      'cancel-mode': () => { ui.move = null; ui.select = null; store().emit('ui'); },
      'regen-selected': async () => {
        const w = currentWeek();
        const ids = ui.select ? [...ui.select] : [];
        ui.select = null;
        if (w && ids.length) await W.runGenerate(w, { slotIds: ids });
        else store().emit('ui');
      },
      'dismiss-report': () => { const w = currentWeek(); const r = w && W.reports.get(w.id); if (r) ui.dismissed.add(r); store().emit('ui'); },
      slot: async (e, t) => {
        const id = t.dataset.slot;
        if (ui.move) return moveTo(id);
        if (ui.select) {
          const { slot } = store().findSlot(id);
          if (slot.state === 'free' || slot.locked) { App.ui.toast(slot.locked ? 'Créneau verrouillé.' : 'Repas libre : rien à générer.'); return; }
          if (ui.select.has(id)) ui.select.delete(id); else ui.select.add(id);
          store().emit('ui');
          return;
        }
        return openSlotSheet(id);
      }
    }
  };
})(window.App = window.App || {});
