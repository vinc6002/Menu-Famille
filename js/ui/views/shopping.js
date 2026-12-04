/**
 * Page Liste de courses : produits par rayon, cases à cocher tactiles,
 * corrections (quantité, unité, rayon, note), ajouts manuels, exports.
 */
(function (App) {
  'use strict';

  const { html, raw, mount } = App.dom;
  const D = App.dates;
  const U = App.units;
  const icon = App.ui.icon;
  const C = App.ui.common;
  const W = App.ui.weekActions;
  const store = () => App.store;

  function currentWeek() { return store().weekByStart(store().selectedStart()); }

  function findRow(weekId, key) {
    const sh = store().shoppingFor(weekId);
    if (!sh) return null;
    return sh.rows.find((r) => r.key === key) || sh.hidden.find((r) => r.key === key) || null;
  }

  function itemRow(row) {
    const flags = [];
    if (row.conflict) flags.push(html`<span class="flag warn">${icon('warn')}Unités incompatibles : corrige la recette</span>`);
    if (row.increase) flags.push(html`<span class="flag warn">${icon('warn')}${row.increase}</span>`);
    if (row.overridden) flags.push(html`<span class="flag ${row.overrideStale ? 'warn' : ''}">Calculé : ${row.computedDisplay}</span>`);
    if (row.source === 'recurring') flags.push(html`<span class="flag">${icon('refresh')}Chaque semaine</span>`);
    if (row.source === 'manual') flags.push(html`<span class="flag">Ajouté à la main</span>`);
    return html`
      <li class="item ${row.checked ? 'checked' : ''}">
        <label class="check">
          <input type="checkbox" data-change="toggle" data-key="${row.key}"${row.checked ? raw(' checked') : ''} aria-label="${row.name}${row.display ? `, ${row.display}` : ''}">
          <span class="box" aria-hidden="true">${icon('check')}</span>
        </label>
        <button type="button" class="item-main" data-act="item" data-key="${row.key}">
          <span class="item-line"><span class="item-name">${row.name}</span><span class="item-qty">${row.display}</span></span>
          ${row.note ? html`<span class="item-note">${row.note}</span>` : ''}
          ${flags.length ? html`<span class="item-flags">${flags}</span>` : ''}
        </button>
      </li>`;
  }

  function render(el) {
    const s = store();
    const start = s.selectedStart();
    const week = s.weekByStart(start);
    if (!week) {
      mount(el, html`${C.weekNav(start)}
        ${C.emptyState('cart', 'Pas de liste pour cette semaine', 'La liste se remplit à partir du menu de la semaine.',
          html`<button type="button" class="btn primary" data-act="create-week" data-start="${start}">${icon('plus')} Créer cette semaine</button>`)}`);
      return;
    }
    const sh = s.shoppingFor(week.id);
    const pct = sh.total ? Math.round((sh.checked / sh.total) * 100) : 0;
    mount(el, html`
      ${C.weekNav(start)}
      <div class="progress" role="progressbar" aria-valuemin="0" aria-valuemax="${sh.total}" aria-valuenow="${sh.checked}" aria-label="Produits cochés">
        <div class="progress-bar" style="width:${pct}%"></div>
      </div>
      <p class="stats-line"><span><strong>${sh.checked}</strong> / ${sh.total} produit${sh.total > 1 ? 's' : ''} dans le panier</span></p>
      <div class="toolbar">
        <button type="button" class="btn primary" data-act="add">${icon('plus')} Ajouter</button>
        <button type="button" class="btn secondary" data-act="export">${icon('share')} Exporter</button>
        <button type="button" class="btn secondary" data-act="reset" ${sh.checked ? '' : raw('disabled')}>${icon('undo')} Décocher tout</button>
      </div>
      ${sh.warnings.length ? html`<div class="notice warn">${icon('warn')}<div>${sh.warnings.map((w) => html`<p>${w}</p>`)}</div></div>` : ''}
      ${sh.rows.length ? sh.groups.map((g) => html`
        <section class="rayon">
          <h3 class="rayon-title">${g.rayon.name}<span class="muted">${g.rows.filter((r) => r.checked).length}/${g.rows.length}</span></h3>
          <ul class="items">${g.rows.map(itemRow)}</ul>
        </section>`) : C.emptyState('cart', 'Liste vide', 'Planifie des repas : les ingrédients de leurs préparations apparaîtront ici, regroupés et additionnés. Les restes n’ajoutent rien.',
          html`<a class="btn secondary" href="#/menus">${icon('calendar')} Voir le menu</a>`)}
      ${sh.hidden.length ? html`
        <details class="hidden-items">
          <summary>Produits retirés (${sh.hidden.length})</summary>
          <ul class="items">${sh.hidden.map((r) => html`
            <li class="item hidden-row"><span class="item-line"><span class="item-name">${r.name}</span><span class="item-qty">${r.display}</span></span>
              <button type="button" class="btn small secondary" data-act="unhide" data-key="${r.key}">Remettre</button></li>`)}</ul>
        </details>` : ''}`);
  }

  async function openItem(weekId, key) {
    const s = store();
    const row = findRow(weekId, key);
    if (!row) return;
    const canAlways = row.source === 'auto' && row.ingredientId;
    const qtyValue = row.overridden || row.source !== 'auto'
      ? (() => { const o = row.source === 'manual' ? (s.listFor(weekId).manualItems.find((m) => m.id === row.manualId) || {}) : row.source === 'recurring' ? (s.state.settings.recurringItems.find((r) => `rec:${r.id}` === key) || {}) : (s.listFor(weekId).overrides[key] || {}); return { qty: o.qty, unit: o.unit }; })()
      : { qty: null, unit: null };
    const defaultUnit = row.parts && row.parts.length === 1 ? { mass: 'g', volume: 'cl', count: 'u' }[row.parts[0].dim] : 'u';
    const value = await App.ui.openDialog({
      title: row.name,
      size: 'sheet',
      body: html`
        <div class="field">
          <span class="field-label">Quantité ${row.source === 'auto' ? html`<span class="muted">· calculée : ${row.computedDisplay || row.display}</span>` : ''}</span>
          <div class="qty-row">
            <input class="input" name="qty" inputmode="decimal" value="${qtyValue.qty != null ? String(qtyValue.qty).replace('.', ',') : ''}" placeholder="${row.source === 'auto' ? 'Calcul automatique' : 'Facultatif'}">
            <select class="input" name="unit">${App.ui.ingredientLines.unitOptions(qtyValue.unit || defaultUnit)}</select>
          </div>
          ${row.source === 'auto' ? html`<span class="hint">Laisse vide pour garder la quantité calculée.</span>` : ''}
          <span class="field-error" data-error-for="qty"></span>
        </div>
        <label class="field">
          <span class="field-label">Rayon</span>
          <select class="input" name="categoryId">${C.categoryOptions('rayon', row.categoryId)}</select>
        </label>
        ${canAlways ? html`<label class="check-field"><input type="checkbox" name="always"><span>Toujours ranger « ${row.name} » dans ce rayon</span></label>` : ''}
        <label class="field">
          <span class="field-label">Note</span>
          <input class="input" name="note" value="${row.note || ''}" maxlength="200" placeholder="Marque, taille, remarque…">
        </label>
        ${row.source === 'manual' ? html`<label class="check-field"><input type="checkbox" name="keep"><span>Garder chaque semaine</span></label>` : ''}
        ${row.source === 'recurring' ? html`<label class="check-field"><input type="checkbox" name="keep" checked><span>Ajouté chaque semaine</span></label>` : ''}
        ${row.sources && row.sources.length ? html`
          <div class="sources">
            <h3>Détail du calcul</h3>
            <ul>${row.sources.map((src) => html`<li><span>${src.label} · ${D.slotLabel(src).toLowerCase()}</span><span>${U.formatBase(src.dim, Math.round(src.value * 100) / 100)}</span></li>`)}</ul>
            <p class="hint">Les repas de restes ne sont pas comptés : ils ne demandent aucun achat.</p>
          </div>` : ''}`,
      actions: [
        { label: row.source === 'manual' ? 'Supprimer' : 'Retirer de la liste', value: 'remove', variant: 'ghost danger-text' },
        { label: 'Enregistrer', value: 'save', variant: 'primary', submit: true }
      ],
      async onAction(v, api) {
        if (v === 'remove') return v;
        if (v !== 'save') return null;
        const qtyText = api.field('qty').value.trim();
        const unit = api.field('unit').value;
        if (qtyText && !(U.parseQty(qtyText) > 0)) { api.setErrors({ qty: 'La quantité doit être un nombre positif.' }); return false; }
        const fresh = findRow(weekId, key) || row;
        const newQ = qtyText ? U.parseQty(qtyText) : null;
        const oldQ = qtyValue.qty == null ? null : Number(qtyValue.qty);
        if (newQ !== oldQ || (newQ != null && unit !== qtyValue.unit)) {
          await s.setRowQuantity(weekId, fresh, qtyText, unit);
        }
        const cat = api.field('categoryId').value;
        const always = api.field('always') ? api.field('always').checked : false;
        if (cat !== row.categoryId || always) await s.setRowCategory(weekId, findRow(weekId, key) || fresh, cat, always);
        const note = api.field('note').value.trim();
        if (note !== (row.note || '')) await s.setRowNote(weekId, findRow(weekId, key) || fresh, note);
        const keepEl = api.field('keep');
        if (keepEl) {
          if (row.source === 'manual' && keepEl.checked) await s.setKeep(weekId, findRow(weekId, key) || fresh, true);
          if (row.source === 'recurring' && !keepEl.checked) await s.setKeep(weekId, fresh, false);
        }
        App.ui.toast('Produit mis à jour.', { type: 'success' });
        return v;
      }
    });
    if (value === 'remove') {
      if (row.source === 'manual') {
        if (!(await App.ui.confirm({ title: `Supprimer « ${row.name} » ?`, message: 'Ce produit ajouté à la main sera supprimé de la liste.', confirmLabel: 'Supprimer', danger: true }))) return;
      } else if (row.source === 'recurring') {
        if (!(await App.ui.confirm({ title: `Retirer « ${row.name} » ?`, message: 'Il n’apparaîtra plus cette semaine. Pour ne plus l’ajouter chaque semaine, décoche « Ajouté chaque semaine ».', confirmLabel: 'Retirer' }))) return;
      }
      await App.ui.run(() => s.removeRow(weekId, row), row.source === 'manual' ? 'Produit supprimé.' : 'Produit retiré : tu peux le remettre en bas de la liste.');
    }
  }

  async function addItem(weekId) {
    const s = store();
    const names = s.ingredientsList().map((g) => g.name);
    await App.ui.openDialog({
      title: 'Ajouter un produit',
      size: 'sheet',
      autofocus: true,
      body: html`
        <label class="field">
          <span class="field-label">Produit</span>
          <input class="input" name="name" list="add-names" maxlength="80" autocomplete="off" placeholder="Ex. Papier toilette">
          <datalist id="add-names">${names.map((n) => html`<option value="${n}"></option>`)}</datalist>
          <span class="field-error" data-error-for="name"></span>
        </label>
        <div class="field">
          <span class="field-label">Quantité (facultatif)</span>
          <div class="qty-row">
            <input class="input" name="qty" inputmode="decimal" placeholder="Qté">
            <select class="input" name="unit">${App.ui.ingredientLines.unitOptions('u')}</select>
          </div>
          <span class="field-error" data-error-for="qty"></span>
        </div>
        <label class="field">
          <span class="field-label">Rayon</span>
          <select class="input" name="categoryId">${C.categoryOptions('rayon', App.catalog.RAYON_AUTRES)}</select>
        </label>
        <label class="check-field"><input type="checkbox" name="keep"><span>Garder chaque semaine (produit récurrent)</span></label>`,
      actions: [
        { label: 'Annuler', value: 'cancel', variant: 'ghost' },
        { label: 'Ajouter', value: 'add', variant: 'primary', submit: true }
      ],
      onOpen(api) {
        const name = api.field('name');
        let touched = false;
        api.field('categoryId').addEventListener('change', () => { touched = true; });
        name.addEventListener('change', () => {
          if (touched) return;
          const known = App.catalog.findIngredient(s.ingredientsList(), name.value);
          api.field('categoryId').value = known ? known.categoryId : App.catalog.guessRayon(name.value);
        });
      },
      async onAction(v, api) {
        if (v !== 'add') return null;
        await s.addManualItem(weekId, {
          name: api.field('name').value,
          qty: api.field('qty').value.trim(),
          unit: api.field('unit').value,
          categoryId: api.field('categoryId').value,
          keep: api.field('keep').checked
        });
        App.ui.toast('Produit ajouté.', { type: 'success' });
        return v;
      }
    });
  }

  App.views = App.views || {};
  App.views.shopping = {
    nav: 'courses',
    title: 'Liste de courses',
    render,
    actions: {
      'week-prev': () => C.shiftWeek(-1),
      'week-next': () => C.shiftWeek(1),
      'create-week': async (e, t) => { await W.openCreateWeek(t.dataset.start); },
      item: (e, t) => { const w = currentWeek(); if (w) return openItem(w.id, t.dataset.key); },
      add: () => { const w = currentWeek(); if (w) return addItem(w.id); },
      export: () => { const w = currentWeek(); if (w) return W.exportShopping(w); },
      unhide: (e, t) => { const w = currentWeek(); if (w) return App.ui.run(() => store().unhideRow(w.id, t.dataset.key)); },
      reset: async () => {
        const w = currentWeek();
        if (!w) return;
        const ok = await App.ui.confirm({ title: 'Décocher tous les produits ?', message: 'Pour repartir d’une liste vierge à la prochaine session de courses.', confirmLabel: 'Décocher tout' });
        if (ok) await App.ui.run(() => store().resetChecks(w.id), 'Coches réinitialisées.');
      }
    },
    changes: {
      toggle: async (e, t) => {
        const w = currentWeek();
        if (!w) return;
        const row = findRow(w.id, t.dataset.key);
        if (row) await App.ui.run(() => store().toggleCheck(w.id, row));
      }
    }
  };
})(window.App = window.App || {});
