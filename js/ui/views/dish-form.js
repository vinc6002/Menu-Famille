/**
 * Formulaire d'ajout / modification d'un plat.
 * La vue n'est pas redessinée pendant la saisie (keepAlive).
 */
(function (App) {
  'use strict';

  const { html, raw, mount, $, on } = App.dom;
  const D = App.dates;
  const U = App.units;
  const icon = App.ui.icon;
  const C = App.ui.common;
  const store = () => App.store;

  let form = null;   // état de la saisie en cours
  let unbind = [];

  const FREQUENCIES = [['', 'Aucune'], ['7', 'Chaque semaine'], ['14', 'Toutes les 2 semaines'], ['21', 'Toutes les 3 semaines'], ['30', 'Chaque mois']];

  function servicesHint(n) {
    const v = Number(n);
    if (!(v >= 1)) return '';
    return v === 1 ? 'Pas de restes : tout est mangé au premier repas.' : `1 repas principal + ${v - 1} repas de restes (sans nouvel achat).`;
  }

  function render(el, params) {
    unbind.forEach((f) => f());
    unbind = [];
    const s = store();
    const existing = params.id ? s.state.dishes[params.id] : null;
    if (params.id && !existing) {
      mount(el, C.emptyState('dish', 'Plat introuvable', '', html`<a class="btn secondary" href="#/plats">Retour aux plats</a>`));
      return;
    }
    const d = existing || App.dishes.newDish(s.state.settings, D.nowISO());
    form = { id: existing ? existing.id : null, photoBlob: null, removePhoto: false, dirty: false };
    const lines = d.ingredients.map((l) => ({ name: (s.state.ingredients[l.ingredientId] || {}).name || '', qty: l.qty, unit: l.unit }));
    const photo = C.photoUrl(d.photoId);
    const photosOk = s.state.storage === 'indexeddb';

    mount(el, html`
      <a class="back" href="${existing ? `#/plats/${existing.id}` : '#/plats'}">${icon('left')} ${existing ? existing.name : 'Plats'}</a>
      <form class="card dish-form" data-dish-form novalidate>
        <h2>${existing ? 'Modifier le plat' : 'Nouveau plat'}</h2>

        <label class="field">
          <span class="field-label">Nom du plat *</span>
          <input class="input" name="name" value="${d.name}" maxlength="80" required autocomplete="off" placeholder="Ex. Pâtes carbonara">
          <span class="field-error" data-error-for="name"></span>
        </label>

        <div class="field-row">
          <label class="field">
            <span class="field-label">Catégorie</span>
            <select class="input" name="categoryId">
              ${C.categoryOptions('dish', d.categoryId)}
              <option value="__new">+ Nouvelle catégorie…</option>
            </select>
          </label>
          <label class="field">
            <span class="field-label">Préparation (min)</span>
            <input class="input" name="prepTimeMin" inputmode="numeric" value="${d.prepTimeMin || ''}" placeholder="Facultatif">
            <span class="field-error" data-error-for="prepTimeMin"></span>
          </label>
        </div>

        <fieldset class="field">
          <legend class="field-label">Type de plat</legend>
          <div class="kind-choices" data-field="kind">
            ${App.dishes.KINDS.map(([v, l, h]) => html`
              <label class="kind-choice">
                <input type="radio" name="kind" value="${v}"${App.dishes.kindOf(d) === v ? raw(' checked') : ''}>
                <span><strong>${l}</strong><small>${h}</small></span>
              </label>`)}
          </div>
          <span class="hint">Exemple : « Poulet » (à accompagner) + « Patates » (accompagnement) donne « Poulet patates » dans le menu.</span>
        </fieldset>

        <div class="field-row">
          <label class="field">
            <span class="field-label">Les petits</span>
            <select class="input" name="kids">
              ${App.dishes.KIDS.map(([v, l]) => html`<option value="${v}"${App.dishes.kidsOf(d) === v ? raw(' selected') : ''}>${l}</option>`)}
            </select>
            <span class="hint" data-kids-hint></span>
          </label>
          <label class="check-field big">
            <input type="checkbox" name="solo"${d.solo ? raw(' checked') : ''}>
            <span>${icon('person')} Repas solo (pour 1 personne)</span>
          </label>
        </div>
        <label class="field" data-kids-count hidden>
          <span class="field-label">Combien de jeunes enfants ne mangent pas certains plats ?</span>
          <input class="input" name="kidsCount" type="number" inputmode="numeric" min="1" max="10" placeholder="Ex. 2">
          <span class="hint">Sert à prévoir leur part. Modifiable ensuite dans Réglages.</span>
          <span class="field-error" data-error-for="kidsCount"></span>
        </label>

        <div class="field-row">
          <label class="field">
            <span class="field-label">Nombre de personnes *</span>
            <input class="input" name="servings" type="number" inputmode="numeric" min="1" max="50" value="${d.servings}">
            <span class="hint">Personnes nourries par un repas, avec les quantités ci-dessous.</span>
            <span class="field-error" data-error-for="servings"></span>
          </label>
          <label class="field">
            <span class="field-label">Repas obtenus par préparation *</span>
            <input class="input" name="servicesPerBatch" type="number" inputmode="numeric" min="1" max="10" value="${d.servicesPerBatch}">
            <span class="hint" data-services-hint>${servicesHint(d.servicesPerBatch)}</span>
            <span class="field-error" data-error-for="servicesPerBatch"></span>
          </label>
        </div>

        <fieldset class="field">
          <legend class="field-label">Repas concernés *</legend>
          <div class="checks" data-field="meals">
            ${D.MEALS.map((m) => html`<label class="check-field"><input type="checkbox" name="meals" value="${m}"${d.meals.includes(m) ? raw(' checked') : ''}><span>${D.MEAL_LABELS[m]}</span></label>`)}
          </div>
          <span class="field-error" data-error-for="meals"></span>
        </fieldset>

        <div class="field">
          <span class="field-label">Ingrédients <span class="muted">— quantités totales pour toute la préparation</span></span>
          ${App.ui.ingredientLines.render(lines)}
        </div>

        <label class="field">
          <span class="field-label">Description</span>
          <textarea class="input" name="description" rows="3" maxlength="2000" placeholder="Facultatif : astuces, étapes…">${d.description || ''}</textarea>
        </label>

        <div class="field-row">
          <label class="field">
            <span class="field-label">Fréquence souhaitée</span>
            <select class="input" name="targetEveryDays">
              ${FREQUENCIES.map(([v, l]) => html`<option value="${v}"${String(d.targetEveryDays || '') === v ? raw(' selected') : ''}>${l}</option>`)}
            </select>
          </label>
          <label class="check-field big">
            <input type="checkbox" name="favorite"${d.favorite ? raw(' checked') : ''}>
            <span>${icon('star')} Plat favori</span>
          </label>
        </div>

        <div class="field">
          <span class="field-label">Photo</span>
          ${photosOk ? html`
            <div class="photo-field">
              <div class="photo-preview" data-photo-preview>${photo ? html`<img src="${photo}" alt="">` : html`<span class="muted">${icon('photo')} Aucune photo</span>`}</div>
              <div class="photo-actions">
                <label class="btn small secondary file-btn">${icon('photo')} Choisir<input type="file" name="photo" accept="image/*" hidden></label>
                <button type="button" class="btn small ghost" data-remove-photo ${photo ? '' : raw('hidden')}>Retirer</button>
              </div>
            </div>` : html`<p class="hint">Photos indisponibles avec ce mode de stockage.</p>`}
        </div>

        <div class="form-actions">
          <button type="button" class="btn ghost" data-cancel>Annuler</button>
          <button type="submit" class="btn primary">${icon('check')} Enregistrer</button>
        </div>
      </form>`);

    const formEl = $('[data-dish-form]', el);
    App.ui.ingredientLines.bind(formEl);
    const markDirty = () => { form.dirty = true; };
    formEl.addEventListener('input', markDirty);
    formEl.addEventListener('change', markDirty);

    formEl.elements.servicesPerBatch.addEventListener('input', (e) => {
      $('[data-services-hint]', formEl).textContent = servicesHint(e.target.value);
    });

    // Type proposé d'après la catégorie, tant que l'utilisateur ne l'a pas choisi lui-même.
    let kindTouched = !!existing;
    formEl.addEventListener('change', (e) => { if (e.target.name === 'kind') kindTouched = true; });
    const KIDS_HINTS = {
      ok: '',
      avoid: 'Quand ce plat est au menu, un plat de secours est prévu pour les petits.',
      backup: 'Plat facile qu’ils aiment : proposé quand ils ne mangent pas le plat prévu.'
    };
    const syncKids = () => {
      const v = formEl.elements.kids.value;
      $('[data-kids-hint]', formEl).textContent = KIDS_HINTS[v] || '';
      $('[data-kids-count]', formEl).hidden = v === 'ok' || Number(s.state.settings.kidsCount) > 0;
    };
    formEl.elements.kids.addEventListener('change', syncKids);
    syncKids();

    const suggestKind = () => {
      const cat = formEl.elements.categoryId.value;
      if (kindTouched || cat === '__new') return;
      const k = App.catalog.inferKind(cat, { name: formEl.elements.name.value, ingredients: [] });
      const radio = [...formEl.elements.kind].find((r) => r.value === k);
      if (radio) radio.checked = true;
    };
    formEl.elements.name.addEventListener('change', suggestKind);

    formEl.elements.categoryId.addEventListener('change', async (e) => {
      suggestKind();
      if (e.target.value !== '__new') return;
      const name = await App.ui.prompt({ title: 'Nouvelle catégorie', label: 'Nom', placeholder: 'Ex. Plats du dimanche', maxlength: 40 });
      const select = e.target;
      if (!name) { select.value = App.catalog.CAT_AUTRE; return; }
      const cat = await App.ui.run(() => store().addCategory('dish', name));
      if (cat && cat.id) {
        mount(select, html`${C.categoryOptions('dish', cat.id)}<option value="__new">+ Nouvelle catégorie…</option>`);
        select.value = cat.id;
      } else select.value = App.catalog.CAT_AUTRE;
    });

    if (photosOk) {
      const fileInput = formEl.elements.photo;
      fileInput.addEventListener('change', async () => {
        const file = fileInput.files && fileInput.files[0];
        if (!file) return;
        try {
          form.photoBlob = await C.resizeImage(file);
          form.removePhoto = false;
          const url = URL.createObjectURL(form.photoBlob);
          mount($('[data-photo-preview]', formEl), html`<img src="${url}" alt="">`);
          $('[data-remove-photo]', formEl).hidden = false;
        } catch (err) {
          App.ui.toast(err.message, { type: 'error' });
        }
      });
      unbind.push(on(formEl, 'click', '[data-remove-photo]', (e, b) => {
        form.photoBlob = null;
        form.removePhoto = true;
        mount($('[data-photo-preview]', formEl), html`<span class="muted">${icon('photo')} Aucune photo</span>`);
        b.hidden = true;
        markDirty();
      }));
    }

    unbind.push(on(formEl, 'click', '[data-cancel]', async () => {
      if (form.dirty && !(await App.ui.confirm({ title: 'Abandonner les modifications ?', message: 'Ce que tu as saisi ne sera pas enregistré.', confirmLabel: 'Abandonner', danger: true }))) return;
      form.dirty = false;
      location.hash = existing ? `#/plats/${existing.id}` : '#/plats';
    }));

    formEl.addEventListener('submit', async (e) => {
      e.preventDefault();
      const fd = new FormData(formEl);
      const { lines: ing, rows } = App.ui.ingredientLines.collect(formEl);
      const data = {
        name: fd.get('name'),
        categoryId: fd.get('categoryId') === '__new' ? App.catalog.CAT_AUTRE : fd.get('categoryId'),
        kind: fd.get('kind'),
        kids: fd.get('kids'),
        solo: fd.get('solo') === 'on',
        kidsCount: $('[data-kids-count]', formEl).hidden ? null : String(fd.get('kidsCount') || '').trim(),
        description: fd.get('description'),
        prepTimeMin: String(fd.get('prepTimeMin') || '').trim(),
        servings: fd.get('servings'),
        servicesPerBatch: fd.get('servicesPerBatch'),
        meals: fd.getAll('meals'),
        favorite: fd.get('favorite') === 'on',
        targetEveryDays: fd.get('targetEveryDays'),
        ingredients: ing,
        photoBlob: form.photoBlob,
        removePhoto: form.removePhoto
      };
      try {
        const dish = await store().saveDish(data, form.id);
        form.dirty = false;
        App.ui.toast(existing ? 'Plat enregistré.' : `${dish.name} ajouté à la bibliothèque.`, { type: 'success' });
        location.hash = `#/plats/${dish.id}`;
      } catch (err) {
        if (err instanceof store().ValidationError) {
          App.ui.setErrors(formEl, err.errors);
          App.ui.ingredientLines.showErrors(rows, err.errors);
          App.ui.toast('Vérifie les champs signalés.', { type: 'error' });
        } else {
          App.ui.toast(err.message, { type: 'error' });
        }
      }
    });
  }

  App.views = App.views || {};
  App.views.dishForm = {
    nav: 'plats',
    title: (params) => (params.id ? 'Modifier le plat' : 'Nouveau plat'),
    keepAlive: true,
    render,
    onLeave() { unbind.forEach((f) => f()); unbind = []; form = null; }
  };
  void U;
})(window.App = window.App || {});
