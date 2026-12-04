/**
 * Démarrage de l'application.
 */
(function (App) {
  'use strict';

  function registerServiceWorker() {
    const secure = location.protocol === 'https:' || location.hostname === 'localhost' || location.hostname === '127.0.0.1';
    if (!secure || !('serviceWorker' in navigator)) return;
    navigator.serviceWorker.register('sw.js').catch(() => { /* hors ligne indisponible, l'appli fonctionne quand même */ });
  }

  async function boot() {
    const viewEl = document.getElementById('view');
    try {
      await App.store.init();
    } catch (e) {
      console.error(e);
      viewEl.innerHTML = '';
      const p = document.createElement('p');
      p.className = 'notice danger';
      p.textContent = `Impossible d’ouvrir les données : ${e.message}`;
      viewEl.appendChild(p);
      return;
    }
    document.body.classList.remove('loading');
    App.router.start(viewEl);

    // Écritures différées vidées quand l'appli passe en arrière-plan (fiable sur mobile).
    document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden') App.store.flush(); });
    window.addEventListener('pagehide', () => App.store.flush());
    registerServiceWorker();
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot);
  else boot();
})(window.App = window.App || {});
