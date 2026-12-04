/**
 * Outils DOM : gabarits HTML échappés par défaut, délégation d'événements.
 *
 * html`<p>${nom}</p>` échappe automatiquement les valeurs interpolées.
 * Pour insérer du HTML déjà sûr : raw(chaine) ou un autre gabarit html``.
 */
(function (App) {
  'use strict';

  const ESC = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
  const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ESC[c]);

  function raw(s) { return { __html: String(s) }; }

  function renderValue(v) {
    if (v == null || v === false) return '';
    if (Array.isArray(v)) return v.map(renderValue).join('');
    if (typeof v === 'object' && '__html' in v) return v.__html;
    return esc(v);
  }

  function html(strings, ...values) {
    let out = '';
    strings.forEach((s, i) => {
      out += s;
      if (i < values.length) out += renderValue(values[i]);
    });
    return raw(out);
  }

  function mount(el, tpl) { el.innerHTML = renderValue(tpl); }

  const $ = (sel, root = document) => root.querySelector(sel);
  const $$ = (sel, root = document) => Array.from(root.querySelectorAll(sel));

  /** Délégation : on(conteneur, 'click', '[data-action]', (e, cible) => …) */
  function on(root, type, selector, handler, opts) {
    const listener = (e) => {
      const target = e.target.closest(selector);
      if (target && root.contains(target)) handler(e, target);
    };
    root.addEventListener(type, listener, opts);
    return () => root.removeEventListener(type, listener, opts);
  }

  function debounce(fn, ms) {
    let t = null;
    let lastArgs = null;
    const d = (...args) => {
      lastArgs = args;
      clearTimeout(t);
      t = setTimeout(() => { t = null; fn(...lastArgs); }, ms);
    };
    d.flush = () => { if (t) { clearTimeout(t); t = null; fn(...lastArgs); } };
    return d;
  }

  /** Attribut "selected"/"checked" conditionnel dans un gabarit. */
  const attrIf = (cond, name) => (cond ? raw(` ${name}`) : '');

  App.dom = { esc, raw, html, mount, $, $$, on, debounce, attrIf };
})(window.App = window.App || {});
