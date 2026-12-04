/**
 * Éditeur de lignes d'ingrédients (nom + quantité + unité), partagé par le
 * formulaire de plat et les repas hors bibliothèque.
 */
(function (App) {
  'use strict';

  const { html, raw, $$, on } = App.dom;
  const icon = App.ui.icon;
  const U = App.units;

  function unitOptions(selected) {
    return U.UNIT_OPTIONS.map(([v, label]) => html`<option value="${v}"${v === selected ? raw(' selected') : ''}>${label}</option>`);
  }

  function rayonHint(name) {
    const store = App.store;
    if (!name || !name.trim()) return '';
    const known = App.catalog.findIngredient(store.ingredientsList(), name);
    const id = known ? known.categoryId : App.catalog.guessRayon(name);
    return `${known ? '' : 'Nouvel ingrédient · '}Rayon : ${store.categoryName(id)}`;
  }

  function row(line) {
    const qty = line.qty === '' || line.qty == null ? '' : String(line.qty).replace('.', ',');
    return html`
      <div class="ing-row" data-ing-row>
        <div class="ing-main">
          <input class="input ing-name" name="ing-name" list="ing-names" placeholder="Ingrédient" autocomplete="off"
                 aria-label="Ingrédient" value="${line.name || ''}" maxlength="80">
          <input class="input ing-qty" name="ing-qty" inputmode="decimal" placeholder="Qté" aria-label="Quantité" value="${qty}">
          <select class="input ing-unit" name="ing-unit" aria-label="Unité">${unitOptions(line.unit || 'g')}</select>
          <button type="button" class="icon-btn" data-ing-remove aria-label="Retirer cet ingrédient">${icon('trash')}</button>
        </div>
        <div class="ing-hint">${rayonHint(line.name)}</div>
        <div class="field-error" data-ing-error></div>
      </div>`;
  }

  /** Gabarit complet ; lines = [{ name, qty, unit }]. */
  function render(lines) {
    const names = App.store.ingredientsList().map((g) => g.name);
    const list = lines && lines.length ? lines : [{ name: '', qty: '', unit: 'g' }];
    return html`
      <div class="ing-lines" data-ing-lines>
        <div class="ing-rows">${list.map(row)}</div>
        <button type="button" class="btn ghost small" data-ing-add>${icon('plus')} Ajouter un ingrédient</button>
        <datalist id="ing-names">${names.map((n) => html`<option value="${n}"></option>`)}</datalist>
      </div>`;
  }

  /** Branche les interactions (ajout, retrait, unité par défaut, rayon). */
  function bind(root) {
    on(root, 'click', '[data-ing-add]', () => {
      const rows = root.querySelector('.ing-rows');
      rows.insertAdjacentHTML('beforeend', row({ name: '', qty: '', unit: 'g' }).__html);
      const last = rows.lastElementChild.querySelector('.ing-name');
      if (last) last.focus();
    });
    on(root, 'click', '[data-ing-remove]', (e, btn) => {
      const r = btn.closest('[data-ing-row]');
      const rows = root.querySelector('.ing-rows');
      if (rows.children.length > 1) r.remove();
      else { r.querySelector('.ing-name').value = ''; r.querySelector('.ing-qty').value = ''; r.querySelector('.ing-hint').textContent = ''; }
    });
    on(root, 'change', '.ing-name', (e, input) => {
      const r = input.closest('[data-ing-row]');
      r.querySelector('.ing-hint').textContent = rayonHint(input.value);
      const known = App.catalog.findIngredient(App.store.ingredientsList(), input.value);
      const qty = r.querySelector('.ing-qty');
      if (known && !qty.value) r.querySelector('.ing-unit').value = known.defaultUnit || 'g';
    });
  }

  /** Lit les lignes non vides ; renvoie { lines, rows } (rows = éléments DOM correspondants). */
  function collect(root) {
    const lines = [];
    const rows = [];
    for (const r of $$('[data-ing-row]', root)) {
      const name = r.querySelector('.ing-name').value.trim();
      const qty = r.querySelector('.ing-qty').value.trim();
      const unit = r.querySelector('.ing-unit').value;
      if (!name && !qty) continue;
      lines.push({ name, qty, unit });
      rows.push(r);
    }
    return { lines, rows };
  }

  /** Affiche les erreurs ing-<i>-<champ> sous les bonnes lignes. Renvoie true s'il y en a. */
  function showErrors(rows, errors) {
    let any = false;
    rows.forEach((r, i) => {
      const msgs = ['name', 'qty', 'unit'].map((f) => errors[`ing-${i}-${f}`]).filter(Boolean);
      r.querySelector('[data-ing-error]').textContent = msgs.join(' ');
      r.querySelector('.ing-name').toggleAttribute('aria-invalid', !!errors[`ing-${i}-name`]);
      r.querySelector('.ing-qty').toggleAttribute('aria-invalid', !!errors[`ing-${i}-qty`]);
      if (msgs.length && !any) { any = true; r.scrollIntoView({ block: 'center', behavior: 'smooth' }); }
    });
    return any;
  }

  App.ui.ingredientLines = { render, bind, collect, showErrors, unitOptions };
})(window.App = window.App || {});
