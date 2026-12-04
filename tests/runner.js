/**
 * Mini lanceur de tests, sans dépendance. Ouvre tests/index.html dans un navigateur.
 */
(function () {
  'use strict';

  const tests = [];
  let currentGroup = '';

  window.group = (name, fn) => { currentGroup = name; fn(); currentGroup = ''; };
  window.test = (name, fn) => tests.push({ name, fn, group: currentGroup });

  const show = (v) => JSON.stringify(v);
  window.assert = (cond, msg) => { if (!cond) throw new Error(msg || 'assertion fausse'); };
  window.eq = (actual, expected, msg) => {
    if (actual !== expected) throw new Error(`${msg ? msg + ' — ' : ''}attendu ${show(expected)}, obtenu ${show(actual)}`);
  };
  window.near = (actual, expected, msg, eps = 1e-6) => {
    if (Math.abs(actual - expected) > eps) throw new Error(`${msg ? msg + ' — ' : ''}attendu ≈ ${expected}, obtenu ${actual}`);
  };
  window.deepEq = (actual, expected, msg) => {
    const a = show(actual);
    const b = show(expected);
    if (a !== b) throw new Error(`${msg ? msg + ' — ' : ''}attendu ${b}, obtenu ${a}`);
  };

  window.runTests = async function () {
    const out = document.getElementById('results');
    const failures = [];
    let passed = 0;
    let lastGroup = null;
    const lines = [];
    for (const t of tests) {
      if (t.group !== lastGroup) { lines.push(`<h2>${t.group}</h2>`); lastGroup = t.group; }
      try {
        await t.fn();
        passed++;
        lines.push(`<p class="ok">✓ ${t.name}</p>`);
      } catch (e) {
        failures.push({ name: `${t.group} › ${t.name}`, error: e.message });
        lines.push(`<p class="ko">✗ ${t.name}<br><small>${String(e.message).replace(/</g, '&lt;')}</small></p>`);
      }
    }
    const summary = `<p class="summary ${failures.length ? 'ko' : 'ok'}">${passed} réussi(s), ${failures.length} échec(s) sur ${tests.length} tests</p>`;
    out.innerHTML = summary + lines.join('');
    window.__TEST_RESULTS__ = { passed, failed: failures.length, total: tests.length, failures };
    return window.__TEST_RESULTS__;
  };
})();
