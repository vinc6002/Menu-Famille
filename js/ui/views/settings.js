/**
 * Page Paramètres : foyer, semaine type, générateur, exclusions, rayons,
 * catégories, catalogue d'ingrédients, produits récurrents, sauvegarde.
 */
(function (App) {
  'use strict';

  const { html, raw, mount } = App.dom;
  const D = App.dates;
  const F = App.format;
  const icon = App.ui.icon;
  const C = App.ui.common;
  const PL = App.planning;
  const store = () => App.store;
  const VERSION = '1.1.0';

  const ui = { ingQ: '' };

  function section(title, body, hint) {
    return html`<section class="card settings-section"><h2>${title}</h2>${hint ? html`<p class="hint">${hint}</p>` : ''}${body}</section>`;
  }

  function templateTable(s) {
    const meals = D.MEALS.filter((m) => m !== 'breakfast' || s.breakfastEnabled);
    const order = [1, 2, 3, 4, 5, 6, 0];
    return html`
      <table class="setup-table">
        <thead><tr><th scope="col">Jour</th>${meals.map((m) => html`<th scope="col">${D.MEAL_LABELS[m]}</th>`)}</tr></thead>
        <tbody>${order.map((wd) => html`
          <tr><th scope="row">${D.cap(D.DAY_NAMES[wd])}</th>
          ${meals.map((m) => html`<td>${App.ui.weekActions.toggleButton(`data-act="tpl" data-wd="${wd}" data-meal="${m}"`, PL.peopleOf(s.template[wd] && s.template[wd][m], s.householdSize))}</td>`)}
          </tr>`)}</tbody>
      </table>`;
  }

  function kidsSummary(s) {
    const list = s.dishList();
    const avoid = list.filter((d) => App.dishes.kidsOf(d) === 'avoid').length;
    const backup = list.filter((d) => App.dishes.kidsOf(d) === 'backup');
    const solo = list.filter((d) => d.solo).length;
    return `${avoid} plat${avoid > 1 ? 's' : ''} qu’ils ne mangent pas · ${backup.length} plat${backup.length > 1 ? 's' : ''} de secours${backup.length ? ` (${backup.map((d) => d.name).join(', ')})` : ''} · ${solo} plat${solo > 1 ? 's' : ''} « repas solo ».`;
  }

  function categoryList(type) {
    const s = store();
    const list = type === 'rayon' ? s.rayons() : s.dishCategories();
    const fixed = type === 'rayon' ? App.catalog.RAYON_AUTRES : App.catalog.CAT_AUTRE;
    return html`
      <ul class="cat-list">${list.map((c, i) => html`
        <li>
          <span class="cat-name">${c.name} <span class="muted">· ${s.categoryUseCount(c.id)}</span></span>
          <span class="cat-actions">
            <button type="button" class="icon-btn" data-act="cat-move" data-id="${c.id}" data-dir="-1" aria-label="Monter ${c.name}" ${i === 0 ? raw('disabled') : ''}>${icon('up')}</button>
            <button type="button" class="icon-btn" data-act="cat-move" data-id="${c.id}" data-dir="1" aria-label="Descendre ${c.name}" ${i === list.length - 1 ? raw('disabled') : ''}>${icon('down')}</button>
            <button type="button" class="icon-btn" data-act="cat-rename" data-id="${c.id}" aria-label="Renommer ${c.name}">${icon('edit')}</button>
            ${c.id !== fixed ? html`<button type="button" class="icon-btn" data-act="cat-delete" data-id="${c.id}" aria-label="Supprimer ${c.name}">${icon('trash')}</button>` : html`<span class="icon-btn placeholder"></span>`}
          </span>
        </li>`)}
      </ul>
      <button type="button" class="btn small secondary" data-act="cat-add" data-type="${type}">${icon('plus')} Ajouter</button>`;
  }

  function ingredientList() {
    const s = store();
    const q = F.normalizeName(ui.ingQ);
    const all = s.ingredientsList();
    const list = all.filter((g) => !q || g.normName.includes(q) || (g.aliases || []).some((a) => F.normalizeName(a).includes(q)));
    return html`
      <label class="search">${icon('search')}
        <input class="input" id="ing-search" type="search" value="${ui.ingQ}" placeholder="Rechercher parmi ${all.length} ingrédients" data-input="ing-search" autocomplete="off" aria-label="Rechercher un ingrédient">
      </label>
      <ul class="ing-list">${list.slice(0, 60).map((g) => html`
        <li><button type="button" class="list-btn" data-act="ing-open" data-id="${g.id}">
          <span>${g.name}</span><span class="muted">${s.categoryName(g.categoryId)} · ${s.ingredientUseCount(g.id)} utilisation${s.ingredientUseCount(g.id) > 1 ? 's' : ''}</span>
        </button></li>`)}
      </ul>
      ${list.length > 60 ? html`<p class="hint">${list.length - 60} autres : affine la recherche.</p>` : ''}
      ${!all.length ? html`<p class="muted">Le catalogue se remplit quand tu ajoutes des plats.</p>` : ''}`;
  }

  function render(el) {
    const s = store();
    const st = s.state;
    const set = st.settings;
    const g = set.generator;
    const excludedIng = set.excludedIngredientIds.map((id) => st.ingredients[id]).filter(Boolean);
    const lastBackup = st.meta.app && st.meta.app.lastBackupAt;
    const safety = s.safetyBackupInfo();
    const storageLabel = { indexeddb: 'IndexedDB', localstorage: 'localStorage (sans photos)', memory: 'mémoire uniquement (rien n’est conservé)' }[st.storage] || st.storage;

    mount(el, html`
      ${section('Foyer et semaine', html`
        <div class="field-row">
          <label class="field"><span class="field-label">Personnes dans le foyer</span>
            <input class="input" type="number" inputmode="numeric" min="1" max="30" value="${set.householdSize}" data-change="setting" data-key="householdSize"></label>
          <label class="field"><span class="field-label">Jour des courses</span>
            <select class="input" data-change="setting" data-key="shoppingWeekday">${C.weekdayOptions(set.shoppingWeekday)}</select></label>
          <label class="field"><span class="field-label">Début de semaine</span>
            <select class="input" data-change="setting" data-key="weekStartWeekday">${C.weekdayOptions(set.weekStartWeekday)}</select></label>
        </div>
        <label class="check-field"><input type="checkbox" data-change="breakfast"${set.breakfastEnabled ? raw(' checked') : ''}><span>Planifier aussi le petit-déjeuner</span></label>`)}

      ${section('Les petits', html`
        <div class="field-row">
          <label class="field"><span class="field-label">Jeunes enfants qui ne mangent pas certains plats</span>
            <input class="input" type="number" inputmode="numeric" min="0" max="10" value="${set.kidsCount || 0}" data-change="setting" data-key="kidsCount">
            <span class="hint">0 = fonction désactivée. Ils font partie des ${set.householdSize} personnes du foyer.</span></label>
        </div>
        <label class="check-field"><input type="checkbox" data-change="bool" data-key="autoKidsDish"${set.autoKidsDish !== false ? raw(' checked') : ''}><span>Le générateur ajoute leur plat de secours quand ils ne mangent pas le plat prévu</span></label>
        <p class="hint">${kidsSummary(s)}</p>
        <button type="button" class="btn small secondary" data-act="classify">${icon('sliders')} Classer mes plats (type, petits, solo)</button>`,
        'Marque les plats qu’ils ne mangent pas (« Les petits n’en mangent pas ») et 2 ou 3 plats faciles qu’ils aiment (« Plat de secours »). Le menu prévoit alors leur part, et les courses suivent.')}

      ${section('Semaine type', templateTable(set), 'Touche une case pour passer de « Libre » à « Famille » puis « 1 pers. » (repas solo : le générateur choisit un plat coché « repas solo »). S’applique aux nouvelles semaines ; chaque semaine reste modifiable.')}

      ${section('Générateur de menus', html`
        <div class="field-row">
          <label class="field"><span class="field-label">Espacement minimal d’un même plat (jours)</span>
            <input class="input" type="number" inputmode="numeric" min="0" max="90" value="${g.minGapDays}" data-change="gen" data-key="minGapDays"></label>
          <label class="field"><span class="field-label">Délai maximal des restes (jours)</span>
            <input class="input" type="number" inputmode="numeric" min="0" max="7" value="${g.leftoverMaxDays}" data-change="gen" data-key="leftoverMaxDays"></label>
        </div>
        <div class="field-row">
          <label class="field"><span class="field-label">Bonus des favoris</span>
            <select class="input" data-change="gen" data-key="favoriteBoost">${[1, 1.25, 1.5, 2, 3].map((v) => html`<option value="${v}"${v === g.favoriteBoost ? raw(' selected') : ''}>×${F.num(v)}</option>`)}</select></label>
          <label class="field"><span class="field-label">Préparation max. les soirs de semaine</span>
            <select class="input" data-change="gen" data-key="weekdayDinnerMaxPrep">${[['', 'Aucune limite'], ['20', '20 min'], ['30', '30 min'], ['45', '45 min'], ['60', '1 h']].map(([v, l]) => html`<option value="${v}"${String(g.weekdayDinnerMaxPrep || '') === v ? raw(' selected') : ''}>${l}</option>`)}</select></label>
        </div>
        <label class="check-field"><input type="checkbox" data-change="gen-bool" data-key="avoidSameCategoryInRow"${g.avoidSameCategoryInRow ? raw(' checked') : ''}><span>Éviter deux repas de la même catégorie à la suite</span></label>`,
        'Le générateur ne propose que des plats de ta bibliothèque. Si elle est trop petite, il assouplit ces règles et te le signale.')}

      ${section('Exclusions alimentaires', html`
        <div class="field">
          <span class="field-label">Ingrédients exclus</span>
          <div class="chips">${excludedIng.map((ing) => html`<button type="button" class="chip on" data-act="unexclude-ing" data-id="${ing.id}" aria-label="Ne plus exclure ${ing.name}">${ing.name} ${icon('close')}</button>`)}
          ${!excludedIng.length ? html`<span class="muted">Aucun</span>` : ''}</div>
          <select class="input" data-change="exclude-ing">
            <option value="">Exclure un ingrédient…</option>
            ${s.ingredientsList().filter((x) => !set.excludedIngredientIds.includes(x.id)).map((x) => html`<option value="${x.id}">${x.name}</option>`)}
          </select>
        </div>
        <fieldset class="field">
          <legend class="field-label">Catégories de plats exclues</legend>
          <div class="checks">${s.dishCategories().map((c) => html`<label class="check-field"><input type="checkbox" data-change="exclude-cat" data-id="${c.id}"${set.excludedCategoryIds.includes(c.id) ? raw(' checked') : ''}><span>${c.name}</span></label>`)}</div>
        </fieldset>`, 'Les plats concernés ne sont jamais proposés par le générateur (tu peux toujours les ajouter à la main).')}

      ${section('Rayons du magasin', categoryList('rayon'), 'Range-les dans l’ordre de ton parcours en magasin : la liste de courses suit cet ordre.')}
      ${section('Catégories de plats', categoryList('dish'))}
      ${section('Ingrédients', ingredientList(), 'Renomme, change de rayon ou fusionne les doublons (ex. « Oeufs » et « Œufs »).')}

      ${section('Produits récurrents', set.recurringItems.length ? html`
        <ul class="cat-list">${set.recurringItems.map((r) => html`
          <li><span class="cat-name">${r.name}${r.qty ? html` <span class="muted">· ${App.units.formatQty(r.qty, r.unit)}</span>` : ''}</span>
          <span class="cat-actions"><button type="button" class="icon-btn" data-act="rec-remove" data-id="${r.id}" aria-label="Ne plus ajouter ${r.name}">${icon('trash')}</button></span></li>`)}
        </ul>` : html`<p class="muted">Aucun. Dans la liste de courses, coche « Garder chaque semaine » sur un produit ajouté à la main.</p>`)}

      ${section('Sauvegarde', html`
        <p>Stockage : <strong>${storageLabel}</strong>${st.persisted === true ? ' · persistant' : st.persisted === false ? ' · non garanti par le navigateur' : ''}.</p>
        <p class="muted">Dernière sauvegarde exportée : ${lastBackup ? `${D.formatFR(lastBackup.slice(0, 10))}` : 'jamais'}.</p>
        <div class="actions-row">
          <button type="button" class="btn primary" data-act="export-json">${icon('download')} Exporter (JSON)</button>
          ${st.storage === 'indexeddb' ? html`<button type="button" class="btn secondary" data-act="export-json-photos">${icon('download')} Exporter avec les photos</button>` : ''}
          <label class="btn secondary file-btn">${icon('upload')} Importer<input type="file" accept="application/json,.json" data-change="import" hidden></label>
        </div>
        ${safety ? html`<p class="hint">Copie de sécurité du ${D.formatFR(safety.createdAt.slice(0, 10))} (${{ update: 'faite automatiquement avant la mise à jour', import: 'avant le dernier import', restore: 'avant la dernière restauration' }[safety.reason] || 'automatique'}) : ${safety.dishes} plats, ${safety.weeks} semaines.
          <button type="button" class="btn small ghost" data-act="restore-safety">Restaurer cette copie</button></p>` : ''}`,
        'Les données restent sur cet appareil. Exporte régulièrement un fichier JSON pour les retrouver ailleurs ou après un effacement du navigateur.')}

      ${section('Plats d’exemple', html`<button type="button" class="btn secondary" data-act="samples">Ajouter les plats d’exemple</button>`, 'Utile pour découvrir l’application ; les plats déjà présents ne sont pas dupliqués.')}

      ${section('Zone sensible', html`<button type="button" class="btn danger" data-act="reset-all">${icon('trash')} Tout effacer</button>`, 'Supprime plats, menus, listes et préférences de cet appareil.')}

      <p class="about muted">Menus en famille ${VERSION} · format de données v${App.migrations.CURRENT_VERSION}</p>`);
  }

  async function exportJSON(includePhotos) {
    const obj = await App.ui.run(() => store().exportBackup(includePhotos));
    if (!obj || obj === true) return;
    App.exporter.download(`menus-famille-sauvegarde-${D.today()}.json`, JSON.stringify(obj, null, 2), 'application/json');
    App.ui.toast('Sauvegarde exportée.', { type: 'success' });
  }

  async function importFile(input) {
    const file = input.files && input.files[0];
    input.value = '';
    if (!file) return;
    let obj;
    try { obj = JSON.parse(await file.text()); } catch (e) {
      App.ui.toast('Fichier illisible : ce n’est pas un JSON valide.', { type: 'error' });
      return;
    }
    const check = App.backup.validate(obj);
    if (!check.ok) {
      App.ui.openDialog({ title: 'Import impossible', size: 'modal', body: html`<ul>${check.errors.map((e) => html`<li>${e}</li>`)}</ul>`, actions: [{ label: 'Fermer', value: 'ok', variant: 'primary', submit: true }] });
      return;
    }
    const sum = check.summary;
    const mode = await App.ui.choose({
      title: 'Importer la sauvegarde',
      message: `${sum.dishes} plats, ${sum.weeks} semaines, ${sum.ingredients} ingrédients${sum.photos ? `, ${sum.photos} photos` : ''}${sum.exportedAt ? ` · exportée le ${D.formatFR(sum.exportedAt.slice(0, 10))}` : ''}. Une copie de sécurité des données actuelles est faite avant l’import.`,
      options: [
        { value: 'merge', label: 'Fusionner', hint: 'Ajoute les éléments ; la version la plus récente de chacun l’emporte' },
        { value: 'replace', label: 'Remplacer', hint: 'Les données actuelles sont remplacées par la sauvegarde', variant: 'danger' }
      ]
    });
    if (!mode) return;
    const r = await App.ui.run(() => store().importBackup(obj, mode));
    if (r) App.ui.toast(mode === 'merge' ? 'Sauvegarde fusionnée.' : 'Sauvegarde restaurée.', { type: 'success' });
  }

  async function openIngredient(id) {
    const s = store();
    const ing = s.state.ingredients[id];
    if (!ing) return;
    const uses = s.ingredientUseCount(id);
    const others = s.ingredientsList().filter((g) => g.id !== id);
    await App.ui.openDialog({
      title: ing.name,
      size: 'sheet',
      body: html`
        <label class="field"><span class="field-label">Nom</span>
          <input class="input" name="name" value="${ing.name}" maxlength="80"><span class="field-error" data-error-for="name"></span></label>
        <div class="field-row">
          <label class="field"><span class="field-label">Rayon</span><select class="input" name="categoryId">${C.categoryOptions('rayon', ing.categoryId)}</select></label>
          <label class="field"><span class="field-label">Unité habituelle</span><select class="input" name="unit">${App.ui.ingredientLines.unitOptions(ing.defaultUnit)}</select></label>
        </div>
        ${ing.aliases && ing.aliases.length ? html`<p class="hint">Aussi reconnu sous : ${ing.aliases.join(', ')}</p>` : ''}
        <p class="hint">Utilisé dans ${uses} plat${uses > 1 ? 's' : ''} ou repas.</p>
        ${others.length ? html`
          <div class="field">
            <span class="field-label">Fusionner dans un autre ingrédient</span>
            <div class="qty-row">
              <select class="input" name="mergeInto"><option value="">Choisir…</option>${others.map((g) => html`<option value="${g.id}">${g.name}</option>`)}</select>
              <button type="button" class="btn secondary" data-dlg-action="merge">Fusionner</button>
            </div>
            <span class="hint">Les recettes utiliseront l’ingrédient choisi ; « ${ing.name} » disparaît.</span>
          </div>` : ''}`,
      actions: [
        ...(uses === 0 ? [{ label: 'Supprimer', value: 'delete', variant: 'ghost danger-text' }] : []),
        { label: 'Enregistrer', value: 'save', variant: 'primary', submit: true }
      ],
      async onAction(v, api) {
        if (v === 'save') {
          await s.updateIngredient(id, { name: api.field('name').value, categoryId: api.field('categoryId').value, defaultUnit: api.field('unit').value });
          App.ui.toast('Ingrédient mis à jour.', { type: 'success' });
          return v;
        }
        if (v === 'merge') {
          const target = api.field('mergeInto').value;
          if (!target) { App.ui.toast('Choisis l’ingrédient à garder.', { type: 'error' }); return false; }
          const ok = await App.ui.confirm({ title: 'Fusionner ?', message: `« ${ing.name} » sera remplacé par « ${s.state.ingredients[target].name} » dans toutes les recettes.`, confirmLabel: 'Fusionner' });
          if (!ok) return false;
          await s.mergeIngredients(id, target);
          App.ui.toast('Ingrédients fusionnés.', { type: 'success' });
          return v;
        }
        if (v === 'delete') {
          const ok = await App.ui.confirm({ title: `Supprimer « ${ing.name} » ?`, message: 'Il n’est utilisé nulle part.', confirmLabel: 'Supprimer', danger: true });
          if (!ok) return false;
          await s.deleteIngredient(id);
          return v;
        }
        return null;
      }
    });
  }

  const setGen = (key, value) => App.ui.run(() => store().updateSettings({ generator: { [key]: value } }));

  App.views = App.views || {};
  App.views.settings = {
    nav: 'parametres',
    title: 'Paramètres',
    render,
    exportJSON,
    actions: {
      tpl: (e, t) => {
        const set = store().state.settings;
        const tpl = App.ids.clone(set.template);
        const wd = t.dataset.wd;
        tpl[wd] = tpl[wd] || {};
        const H = set.householdSize;
        const n = PL.nextPeople(PL.peopleOf(tpl[wd][t.dataset.meal], H), H);
        tpl[wd][t.dataset.meal] = n === 0 ? false : n === H ? true : n;
        return App.ui.run(() => store().updateSettings({ template: tpl }));
      },
      'unexclude-ing': (e, t) => {
        const ids = store().state.settings.excludedIngredientIds.filter((x) => x !== t.dataset.id);
        return App.ui.run(() => store().updateSettings({ excludedIngredientIds: ids }));
      },
      'cat-move': (e, t) => App.ui.run(() => store().moveCategory(t.dataset.id, Number(t.dataset.dir))),
      'cat-rename': async (e, t) => {
        const cat = store().state.categories[t.dataset.id];
        const name = await App.ui.prompt({ title: 'Renommer', label: 'Nom', value: cat.name, maxlength: 40 });
        if (name) await App.ui.run(() => store().renameCategory(cat.id, name));
      },
      'cat-delete': async (e, t) => {
        const s = store();
        const cat = s.state.categories[t.dataset.id];
        const n = s.categoryUseCount(cat.id);
        const ok = await App.ui.confirm({
          title: `Supprimer « ${cat.name} » ?`,
          message: n ? `${n} élément${n > 1 ? 's' : ''} passera${n > 1 ? 'ont' : ''} dans « ${cat.type === 'rayon' ? 'Autres' : 'Autre'} ».` : 'Elle n’est utilisée nulle part.',
          confirmLabel: 'Supprimer', danger: true
        });
        if (ok) await App.ui.run(() => s.deleteCategory(cat.id), 'Supprimé.');
      },
      'cat-add': async (e, t) => {
        const type = t.dataset.type;
        const name = await App.ui.prompt({ title: type === 'rayon' ? 'Nouveau rayon' : 'Nouvelle catégorie', label: 'Nom', maxlength: 40 });
        if (name) await App.ui.run(() => store().addCategory(type, name), 'Ajouté.');
      },
      'ing-open': (e, t) => openIngredient(t.dataset.id),
      classify: () => App.ui.classifyDishes(),
      'rec-remove': (e, t) => App.ui.run(() => store().removeRecurring(t.dataset.id), 'Produit retiré des récurrents.'),
      'export-json': () => exportJSON(false),
      'export-json-photos': () => exportJSON(true),
      'restore-safety': async () => {
        const ok = await App.ui.confirm({ title: 'Restaurer la copie de sécurité ?', message: 'Les données actuelles seront remplacées (elles deviennent à leur tour la copie de sécurité).', confirmLabel: 'Restaurer', danger: true });
        if (ok) await App.ui.run(() => store().restoreSafetyBackup(), 'Copie de sécurité restaurée.');
      },
      samples: async () => {
        const n = await App.ui.run(() => store().loadSamples());
        if (n != null) App.ui.toast(n ? `${n} plats d’exemple ajoutés.` : 'Les plats d’exemple sont déjà là.', { type: 'success' });
      },
      'reset-all': async () => {
        const word = await App.ui.prompt({ title: 'Tout effacer ?', label: 'Tape EFFACER pour confirmer. Pense à exporter une sauvegarde avant.', confirmLabel: 'Effacer', maxlength: 10 });
        if (word === null) return;
        if (word.trim().toUpperCase() !== 'EFFACER') { App.ui.toast('Mot de confirmation incorrect : rien n’a été effacé.'); return; }
        await App.ui.run(() => store().resetAll(), 'Toutes les données ont été effacées.');
      }
    },
    changes: {
      setting: (e, t) => App.ui.run(() => store().updateSettings({ [t.dataset.key]: Number(t.value) })),
      breakfast: (e, t) => App.ui.run(() => store().updateSettings({ breakfastEnabled: t.checked })),
      bool: (e, t) => App.ui.run(() => store().updateSettings({ [t.dataset.key]: t.checked })),
      gen: (e, t) => setGen(t.dataset.key, t.value === '' ? null : Number(t.value)),
      'gen-bool': (e, t) => setGen(t.dataset.key, t.checked),
      'exclude-ing': (e, t) => {
        if (!t.value) return;
        const ids = store().state.settings.excludedIngredientIds.concat(t.value);
        return App.ui.run(() => store().updateSettings({ excludedIngredientIds: ids }));
      },
      'exclude-cat': (e, t) => {
        const cur = new Set(store().state.settings.excludedCategoryIds);
        if (t.checked) cur.add(t.dataset.id); else cur.delete(t.dataset.id);
        return App.ui.run(() => store().updateSettings({ excludedCategoryIds: [...cur] }));
      },
      import: (e, t) => importFile(t)
    },
    inputs: {
      'ing-search': (e, t) => { ui.ingQ = t.value; store().emit('ui'); }
    }
  };
})(window.App = window.App || {});
