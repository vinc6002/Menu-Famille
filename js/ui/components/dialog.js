/**
 * Dialogues (élément natif <dialog>), confirmations, messages éphémères.
 *
 * openDialog({ title, body, actions, onAction, onOpen, size }) → Promise<valeur | null>
 *   body     : gabarit html`` ou fonction (api) => gabarit
 *   actions  : [{ label, value, variant: 'primary'|'secondary'|'ghost'|'danger', submit }]
 *   onAction : (valeur, api) => false pour garder le dialogue ouvert (asynchrone possible)
 *   size     : 'sheet' (feuille du bas sur téléphone) | 'modal' | 'full'
 */
(function (App) {
  'use strict';

  const { html, mount, on, $ } = App.dom;
  const icon = App.ui.icon;
  let counter = 0;

  function setErrors(root, errors) {
    root.querySelectorAll('[data-error-for]').forEach((el) => { el.textContent = ''; });
    root.querySelectorAll('[aria-invalid="true"]').forEach((el) => el.removeAttribute('aria-invalid'));
    let first = null;
    for (const [key, msg] of Object.entries(errors || {})) {
      const slot = root.querySelector(`[data-error-for="${CSS.escape(key)}"]`);
      if (slot) slot.textContent = msg;
      const input = root.querySelector(`[data-field="${CSS.escape(key)}"]`) || root.querySelector(`[name="${CSS.escape(key)}"]`);
      if (input) { input.setAttribute('aria-invalid', 'true'); if (!first) first = input; }
      else if (slot && !first) first = slot;
    }
    if (first) {
      if (first.focus) first.focus({ preventScroll: true });
      first.scrollIntoView({ block: 'center', behavior: 'smooth' });
    }
    return !!first;
  }

  function openDialog(opts) {
    return new Promise((resolve) => {
      const id = `dlg-${++counter}`;
      const previousFocus = document.activeElement;
      const dlg = document.createElement('dialog');
      dlg.className = `dlg ${opts.size || 'sheet'}`;
      dlg.setAttribute('aria-labelledby', `${id}-title`);
      const actions = opts.actions || [];
      mount(dlg, html`
        <form class="dlg-form" method="dialog" novalidate>
          <header class="dlg-head">
            <h2 id="${id}-title" class="dlg-title">${opts.title}</h2>
            <button type="button" class="icon-btn" data-dlg-close aria-label="Fermer">${icon('close')}</button>
          </header>
          <div class="dlg-body"></div>
          ${actions.length ? html`<footer class="dlg-actions">${actions.map((a) => html`
            <button type="${a.submit ? 'submit' : 'button'}" class="btn ${a.variant || 'secondary'}" data-dlg-action="${a.value}">${a.label}</button>`)}
          </footer>` : ''}
        </form>`);
      document.body.appendChild(dlg);
      const form = $('form', dlg);
      const body = $('.dlg-body', dlg);
      let done = false;
      let busy = false;

      const api = {
        el: dlg,
        form,
        body,
        setBody(tpl) { mount(body, tpl); },
        close(value) { finish(value); },
        setErrors(errors) { return setErrors(dlg, errors); },
        field(name) { return form.elements[name]; }
      };

      function finish(value) {
        if (done) return;
        done = true;
        try { dlg.close(); } catch (e) { /* déjà fermé */ }
        dlg.remove();
        if (previousFocus && previousFocus.focus && document.contains(previousFocus)) previousFocus.focus({ preventScroll: true });
        resolve(value === undefined ? null : value);
      }

      async function act(value) {
        if (busy) return;
        if (!opts.onAction) { finish(value); return; }
        busy = true;
        try {
          const r = await opts.onAction(value, api);
          if (r === false) return;
          finish(r === undefined || r === true ? value : r);
        } catch (e) {
          if (e instanceof App.store.ValidationError) setErrors(dlg, e.errors);
          else App.ui.toast(e.message || String(e), { type: 'error' });
        } finally {
          busy = false;
        }
      }

      dlg.addEventListener('cancel', (e) => { e.preventDefault(); finish(null); });
      dlg.addEventListener('click', (e) => { if (e.target === dlg) finish(null); });
      form.addEventListener('submit', (e) => {
        e.preventDefault();
        const submitter = e.submitter && e.submitter.dataset.dlgAction;
        const primary = actions.find((a) => a.submit);
        if (submitter || primary) act(submitter || primary.value);
      });
      on(dlg, 'click', '[data-dlg-action]', (e, b) => { if (b.type !== 'submit') act(b.dataset.dlgAction); });
      on(dlg, 'click', '[data-dlg-close]', () => finish(null));

      api.setBody(typeof opts.body === 'function' ? opts.body(api) : opts.body);
      dlg.showModal();
      if (opts.onOpen) opts.onOpen(api);
      if (opts.autofocus) {
        const first = $('input:not([type=hidden]):not([disabled]), textarea, select', body);
        if (first) first.focus();
      }
    });
  }

  /** Demande de confirmation. Renvoie true si l'utilisateur confirme. */
  async function confirm({ title, message, confirmLabel = 'Confirmer', cancelLabel = 'Annuler', danger = false }) {
    const v = await openDialog({
      title,
      size: 'modal',
      body: html`<div class="dlg-text">${message}</div>`,
      actions: [
        { label: cancelLabel, value: 'cancel', variant: 'ghost' },
        { label: confirmLabel, value: 'ok', variant: danger ? 'danger' : 'primary', submit: true }
      ]
    });
    return v === 'ok';
  }

  /** Choix entre plusieurs options (boutons empilés). Renvoie la valeur choisie ou null. */
  function choose({ title, message, options }) {
    return openDialog({
      title,
      size: 'modal',
      body: html`${message ? html`<div class="dlg-text">${message}</div>` : ''}
        <div class="choice-list">${options.map((o) => html`
          <button type="button" class="choice ${o.variant || ''}" data-dlg-action="${o.value}">
            <span class="choice-label">${o.label}</span>
            ${o.hint ? html`<span class="choice-hint">${o.hint}</span>` : ''}
          </button>`)}</div>`,
      actions: [{ label: 'Annuler', value: 'cancel', variant: 'ghost' }]
    }).then((v) => (v === 'cancel' ? null : v));
  }

  /** Saisie d'un texte court. Renvoie le texte ou null. */
  function prompt({ title, label, value = '', placeholder = '', confirmLabel = 'Valider', suggestions = [], maxlength = 60, required = true }) {
    return openDialog({
      title,
      size: 'modal',
      autofocus: true,
      body: html`
        <label class="field">
          <span class="field-label">${label}</span>
          <input class="input" name="value" value="${value}" placeholder="${placeholder}" maxlength="${maxlength}" autocomplete="off">
          <span class="field-error" data-error-for="value"></span>
        </label>
        ${suggestions.length ? html`<div class="chips">${suggestions.map((s) => html`<button type="button" class="chip" data-suggest="${s}">${s}</button>`)}</div>` : ''}`,
      actions: [
        { label: 'Annuler', value: 'cancel', variant: 'ghost' },
        { label: confirmLabel, value: 'ok', variant: 'primary', submit: true }
      ],
      onOpen(api) {
        on(api.body, 'click', '[data-suggest]', (e, b) => { api.field('value').value = b.dataset.suggest; api.field('value').focus(); });
      },
      onAction(v, api) {
        if (v !== 'ok') return null;
        const text = api.field('value').value.trim();
        if (required && !text) { api.setErrors({ value: 'Ce champ est obligatoire.' }); return false; }
        return { text };
      }
    }).then((r) => (r && typeof r === 'object' ? r.text : null));
  }

  /* ---------- Messages éphémères ---------- */
  /**
   * Les messages passent au-dessus des dialogues ouverts : la zone est un « popover »
   * (couche supérieure du navigateur), réaffichée à chaque nouveau message.
   */
  function raiseToasts(host) {
    if (typeof host.showPopover !== 'function') return;
    try {
      if (host.matches(':popover-open')) host.hidePopover();
      if (host.children.length) host.showPopover();
    } catch (e) { /* navigateur sans popover : la zone reste sous les dialogues */ }
  }

  function toast(message, { type = 'info', action = null, duration = null, tag = '' } = {}) {
    const host = document.getElementById('toasts');
    if (!host) return;
    if (tag) host.querySelectorAll(`.toast[data-tag="${tag}"]`).forEach((t) => t.remove());
    while (host.children.length >= 2) host.firstElementChild.remove();
    const el = document.createElement('div');
    el.className = `toast ${type}`;
    if (tag) el.dataset.tag = tag;
    el.setAttribute('role', type === 'error' ? 'alert' : 'status');
    mount(el, html`<span class="toast-msg">${message}</span>${action ? html`<button type="button" class="toast-action">${action.label}</button>` : ''}`);
    host.appendChild(el);
    raiseToasts(host);
    const remove = () => {
      el.classList.add('leaving');
      setTimeout(() => { el.remove(); if (!host.children.length) raiseToasts(host); }, 180);
    };
    const timer = setTimeout(remove, duration || (action ? 6000 : type === 'error' ? 6000 : 3200));
    if (action) {
      el.querySelector('.toast-action').addEventListener('click', async () => {
        clearTimeout(timer);
        remove();
        try { await action.run(); } catch (e) { toast(e.message, { type: 'error' }); }
      });
    }
  }

  /**
   * Exécute une action et affiche l'erreur éventuelle.
   * Renvoie le résultat (true si l'action ne renvoie rien), ou undefined en cas d'échec.
   */
  async function run(fn, successMessage) {
    try {
      const r = await fn();
      if (successMessage) toast(typeof successMessage === 'function' ? successMessage(r) : successMessage, { type: 'success' });
      return r === undefined ? true : r;
    } catch (e) {
      console.error(e);
      toast(e.message || 'Une erreur est survenue.', { type: 'error' });
      return undefined;
    }
  }

  /** Message « Annuler » après une action réversible. */
  function undoToast(message) {
    const snapshot = App.store.state.undo;
    toast(message, {
      tag: 'undo',
      action: snapshot ? {
        label: 'Annuler',
        run: async () => {
          if (await App.store.undo(snapshot)) toast('Modification annulée.');
          else toast('Trop tard : une autre modification a eu lieu depuis.');
        }
      } : null
    });
  }

  Object.assign(App.ui, { openDialog, confirm, choose, prompt, toast, run, undoToast, setErrors });
})(window.App = window.App || {});
