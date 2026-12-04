/**
 * Navigation par fragment d'URL (#/menus, #/plats/…) et répartition des événements.
 *
 * Chaque vue déclare : render(el, params), et éventuellement
 *   actions  { nom: (event, élément, params) }  ← clic sur [data-act="nom"]
 *   changes  { nom: … }                          ← change sur [data-change="nom"]
 *   inputs   { nom: … }                          ← input sur [data-input="nom"]
 *   keepAlive (ne pas redessiner sur changement de données), onLeave().
 */
(function (App) {
  'use strict';

  const ROUTES = [
    [/^\/?$/, 'dashboard'],
    [/^\/accueil$/, 'dashboard'],
    [/^\/menus$/, 'menus'],
    [/^\/plats$/, 'dishes'],
    [/^\/plats\/nouveau$/, 'dishForm', () => ({})],
    [/^\/plats\/([\w-]+)\/modifier$/, 'dishForm', (m) => ({ id: m[1] })],
    [/^\/plats\/([\w-]+)$/, 'dishDetail', (m) => ({ id: m[1] })],
    [/^\/courses$/, 'shopping'],
    [/^\/parametres$/, 'settings']
  ];

  let viewEl = null;
  let current = null;
  let pending = false;

  function resolve(hash) {
    const path = decodeURIComponent((hash || '').replace(/^#/, '')) || '/';
    for (const [re, view, params] of ROUTES) {
      const m = re.exec(path);
      if (m) return { view, params: params ? params(m) : {} };
    }
    return { view: 'dashboard', params: {} };
  }

  function captureFocus() {
    const a = document.activeElement;
    if (!a || !viewEl.contains(a) || !a.id) return null;
    return { id: a.id, start: a.selectionStart, end: a.selectionEnd };
  }

  function restoreFocus(f) {
    if (!f) return;
    const el = document.getElementById(f.id);
    if (!el) return;
    el.focus({ preventScroll: true });
    try { if (f.start != null) el.setSelectionRange(f.start, f.end); } catch (e) { /* type sans sélection */ }
  }

  function render(routeChanged) {
    if (!App.store.state.ready) return;
    const { view, params } = resolve(location.hash);
    const def = App.views[view];
    if (!def) return;
    if (current && current.view !== view && current.def.onLeave) current.def.onLeave();
    if (!routeChanged && def.keepAlive && current && current.view === view) return;
    const focus = routeChanged ? null : captureFocus();
    const scroll = window.scrollY;
    current = { view, def, params };
    const title = typeof def.title === 'function' ? def.title(params) : def.title;
    document.getElementById('page-title').textContent = title;
    document.title = view === 'dashboard' ? 'Menus en famille' : `${title} · Menus en famille`;
    try {
      def.render(viewEl, params);
    } catch (e) {
      console.error(e);
      viewEl.innerHTML = '';
      const p = document.createElement('p');
      p.className = 'notice danger';
      p.textContent = `Affichage impossible : ${e.message}`;
      viewEl.appendChild(p);
    }
    document.querySelectorAll('.nav a').forEach((a) => {
      const on = a.dataset.nav === def.nav;
      a.classList.toggle('active', on);
      if (on) a.setAttribute('aria-current', 'page'); else a.removeAttribute('aria-current');
    });
    if (routeChanged) {
      window.scrollTo(0, 0);
      viewEl.focus({ preventScroll: true });
    } else {
      restoreFocus(focus);
      window.scrollTo(0, scroll);
    }
  }

  /** Redessine la vue courante au prochain rafraîchissement d'écran (regroupe les notifications). */
  function refresh() {
    if (pending) return;
    pending = true;
    requestAnimationFrame(() => { pending = false; render(false); });
  }

  function dispatch(kind, attr) {
    return async (e) => {
      const target = e.target.closest(`[${attr}]`);
      if (!target || !current) return;
      const handlers = current.def[kind];
      const name = target.getAttribute(attr);
      const fn = handlers && handlers[name];
      if (!fn) return;
      if (kind === 'actions' && target.tagName !== 'A') e.preventDefault();
      try { await fn(e, target, current.params); } catch (err) {
        console.error(err);
        App.ui.toast(err.message || 'Une erreur est survenue.', { type: 'error' });
      }
    };
  }

  function start(el) {
    viewEl = el;
    viewEl.addEventListener('click', dispatch('actions', 'data-act'));
    viewEl.addEventListener('change', dispatch('changes', 'data-change'));
    viewEl.addEventListener('input', dispatch('inputs', 'data-input'));
    window.addEventListener('hashchange', () => render(true));
    App.store.subscribe(refresh);
    render(true);
  }

  App.router = { start, refresh, resolve };
})(window.App = window.App || {});
