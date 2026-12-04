/**
 * Éléments d'interface partagés entre les pages.
 */
(function (App) {
  'use strict';

  const { html, raw } = App.dom;
  const D = App.dates;
  const P = App.prep;
  const PL = App.planning;
  const icon = App.ui.icon;
  const store = () => App.store;

  /** Navigation entre semaines : ◀ Semaine du … ▶ */
  function weekNav(start, extra) {
    const week = store().weekByStart(start);
    return html`
      <div class="week-nav">
        <button type="button" class="icon-btn" data-act="week-prev" aria-label="Semaine précédente">${icon('left')}</button>
        <div class="week-nav-label">
          <strong>Semaine du ${D.formatFR(start)}</strong>
          <span class="muted">${week ? html`Courses : ${D.dayName(week.shoppingDate)} ${D.formatFR(week.shoppingDate)}` : `au ${D.formatFR(D.addDays(start, 6))}`}${extra || ''}</span>
        </div>
        <button type="button" class="icon-btn" data-act="week-next" aria-label="Semaine suivante">${icon('right')}</button>
      </div>`;
  }

  /** Décale la semaine sélectionnée de ±7 jours (en se calant sur les semaines existantes). */
  function shiftWeek(dir) {
    const start = store().selectedStart();
    const list = store().weeksList();
    const target = D.addDays(start, dir * 7);
    const exact = list.find((w) => w.startDate === target);
    if (exact) return store().selectWeekStart(exact.startDate);
    // semaine existante la plus proche dans cette direction, si elle est à moins de 7 jours de la cible
    const near = list.filter((w) => (dir > 0 ? w.startDate > start : w.startDate < start))
      .sort((a, b) => Math.abs(D.diffDays(a.startDate, target)) - Math.abs(D.diffDays(b.startDate, target)))[0];
    if (near && Math.abs(D.diffDays(near.startDate, target)) < 7) return store().selectWeekStart(near.startDate);
    return store().selectWeekStart(target);
  }

  function emptyState(iconName, title, text, actions) {
    return html`
      <div class="empty">
        <div class="empty-icon">${icon(iconName)}</div>
        <h3>${title}</h3>
        ${text ? html`<p>${text}</p>` : ''}
        ${actions ? html`<div class="empty-actions">${actions}</div>` : ''}
      </div>`;
  }

  /** Texte court décrivant un repas du menu (avec son accompagnement). */
  function entryText(entry, idx) {
    if (entry.kind === 'custom') return entry.name;
    if (entry.kind === 'leftover') return entry.name ? `Restes : ${entry.name}` : 'Restes';
    const info = P.infoOf(idx, entry.prepId);
    return P.dishNameFor(info, store().state.dishes);
  }

  /** Texte d'un créneau : « Poulet + patates · Petits : pâtes au beurre ». */
  function slotText(slot, idx) {
    return P.slotGroups(slot, idx, store().state.dishes).map((g) => {
      if (g.role === 'fridge') return g.name ? `Restes : ${g.name}` : 'Restes';
      let t = [g.name, ...g.sides.map((s) => App.exporter.lower(s.name))].join(' + ');
      if (g.entry.forKids) t = `Petits : ${t}`;
      if (g.kids.length) t += ` (petits : ${g.kids.map((k) => App.exporter.lower(k.name)).join(', ')})`;
      return t;
    }).join(' et ');
  }

  /**
   * Description d'une entrée : { name, role, sub, warnings[] }.
   */
  function describeEntry(entry, idx) {
    const s = store().state;
    if (entry.kind === 'custom') {
      const n = (entry.ingredients || []).length;
      return { name: entry.name, role: 'custom', sub: n ? `Hors bibliothèque · ${n} ingrédient${n > 1 ? 's' : ''}` : 'Hors bibliothèque', warnings: [] };
    }
    if (entry.kind === 'leftover') {
      return { name: entry.name ? `Restes : ${entry.name}` : 'Restes', role: 'fridge', sub: 'Restes du frigo · rien à acheter', warnings: [] };
    }
    const info = P.infoOf(idx, entry.prepId);
    if (!info) return { name: 'Repas introuvable', role: 'custom', sub: '', warnings: [] };
    const role = P.roleOf(idx, entry);
    const st = P.statusOf(info, s.dishes, s.settings);
    const name = st.dish ? st.dish.name : 'Plat supprimé';
    const warnings = [];
    let sub = '';
    if (role === 'cook') {
      const lo = st.leftovers.map((r) => D.slotLabel(r.slot).toLowerCase());
      if (lo.length) sub = `Restes : ${lo.join(', ')}`;
      else if (st.dish && st.remaining >= 1 - P.EPS && st.dish.servicesPerBatch > 1 && info.prep.role !== 'side') sub = `${App.format.num(st.remaining)} portion${st.remaining >= 2 ? 's' : ''} en restes à placer`;
      if (st.over) warnings.push(`Restes insuffisants (${App.format.num(st.remaining)} portions)`);
      if (st.late) warnings.push(`Restes servis ${st.spanDays} jours après la cuisson`);
      if (st.dish && st.dish.archived) warnings.push('Plat archivé');
    } else {
      sub = `Cuisiné ${D.slotLabel(st.cook.slot).toLowerCase()}`;
      if (st.over) warnings.push('Portions insuffisantes');
    }
    return { name, role, sub, warnings, info, status: st };
  }

  const ROLE_BADGE = {
    cook: ['cook', 'Cuisson'],
    leftover: ['leftover', 'Restes'],
    fridge: ['leftover', 'Restes'],
    custom: ['custom', 'Hors bibliothèque'],
    kids: ['kids', 'Petits']
  };

  function roleBadge(role) {
    const [cls, label] = ROLE_BADGE[role] || ROLE_BADGE.custom;
    return html`<span class="badge ${cls}">${role === 'leftover' || role === 'fridge' ? icon('leftover') : role === 'kids' ? icon('kids') : ''}${label}</span>`;
  }

  /** Pastilles d'un plat : type, repas solo, petits. */
  function dishBadges(d) {
    const out = [];
    const kind = App.dishes.kindOf(d);
    const kids = App.dishes.kidsOf(d);
    if (kind === 'main') out.push(html`<span class="badge main">À accompagner</span>`);
    if (kind === 'side') out.push(html`<span class="badge side">Accompagnement</span>`);
    if (d.solo) out.push(html`<span class="badge plain">${icon('person')}Solo</span>`);
    if (kids === 'avoid') out.push(html`<span class="badge warn">Pas pour les petits</span>`);
    if (kids === 'backup') out.push(html`<span class="badge kids">${icon('kids')}Secours petits</span>`);
    return out;
  }

  const peopleLabel = (n) => `${n} pers.`;

  /* ---------- Photos : URL objet en cache ---------- */
  const photoCache = new Map();
  function photoUrl(photoId) {
    if (!photoId) return null;
    const cached = photoCache.get(photoId);
    if (cached === 'pending' || cached === 'missing') return null;
    if (cached) return cached;
    photoCache.set(photoId, 'pending');
    App.repo.getPhoto(photoId).then((blob) => {
      photoCache.set(photoId, blob ? URL.createObjectURL(blob) : 'missing');
      if (blob) App.store.emit('photos');
    }).catch(() => photoCache.set(photoId, 'missing'));
    return null;
  }

  function dishThumb(dish, size = '') {
    const url = photoUrl(dish.photoId);
    if (url) return html`<img class="thumb ${size}" src="${url}" alt="">`;
    const letter = (dish.name || '?').trim().charAt(0).toUpperCase();
    return html`<span class="thumb ${size} placeholder" aria-hidden="true">${letter}</span>`;
  }

  /** Redimensionne une image (côté max 800 px, JPEG) avant stockage. */
  async function resizeImage(file, max = 800) {
    const url = URL.createObjectURL(file);
    try {
      const img = await new Promise((resolve, reject) => {
        const i = new Image();
        i.onload = () => resolve(i);
        i.onerror = () => reject(new Error('Image illisible.'));
        i.src = url;
      });
      const scale = Math.min(1, max / Math.max(img.naturalWidth, img.naturalHeight));
      const canvas = document.createElement('canvas');
      canvas.width = Math.round(img.naturalWidth * scale);
      canvas.height = Math.round(img.naturalHeight * scale);
      canvas.getContext('2d').drawImage(img, 0, 0, canvas.width, canvas.height);
      return await new Promise((resolve) => canvas.toBlob(resolve, 'image/jpeg', 0.82));
    } finally {
      URL.revokeObjectURL(url);
    }
  }

  function categoryOptions(type, selected) {
    const list = type === 'rayon' ? store().rayons() : store().dishCategories();
    return list.map((c) => html`<option value="${c.id}"${c.id === selected ? raw(' selected') : ''}>${c.name}</option>`);
  }

  function weekdayOptions(selected) {
    const order = [1, 2, 3, 4, 5, 6, 0];
    return order.map((wd) => html`<option value="${wd}"${wd === selected ? raw(' selected') : ''}>${D.cap(D.DAY_NAMES[wd])}</option>`);
  }

  App.ui.common = {
    weekNav, shiftWeek, emptyState, entryText, slotText, describeEntry, roleBadge, dishBadges, peopleLabel,
    photoUrl, dishThumb, resizeImage, categoryOptions, weekdayOptions, PL
  };
})(window.App = window.App || {});
