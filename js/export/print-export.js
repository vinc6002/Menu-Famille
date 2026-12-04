/**
 * Pages d'impression du menu et de la liste de courses.
 * window.print() ouvre la fenêtre d'impression : « Enregistrer au format PDF »
 * produit un PDF à importer dans Samsung Notes (annotable au stylet ou au doigt).
 */
(function (App) {
  'use strict';

  const { html, mount } = App.dom;
  const D = App.dates;
  const P = App.prep;
  const PL = App.planning;

  function cell(slot, idx, dishesById) {
    if (slot.state === 'free') return html`<span class="p-free">Libre${slot.freeLabel ? ` (${slot.freeLabel})` : ''}</span>`;
    if (!slot.entries.length) return html`<span class="p-free">À planifier</span>`;
    return slot.entries.map((e) => {
      if (e.kind === 'custom') return html`<div>${e.name}</div>`;
      const info = P.infoOf(idx, e.prepId);
      const name = P.dishNameFor(info, dishesById);
      if (info && P.roleOf(idx, e) === 'leftover') {
        return html`<div class="p-leftover">↺ Restes : ${name}<small> (de ${D.slotLabel(info.entries[0].slot).toLowerCase()})</small></div>`;
      }
      return html`<div class="p-dish">${name}</div>`;
    });
  }

  function menuDoc(week, ctx) {
    const meals = App.exporter.weekMeals(week);
    return html`
      <article class="p-doc">
        <header class="p-head">
          <h1>Menu — semaine du ${D.formatFR(week.startDate)}</h1>
          <p>Courses : ${D.dayName(week.shoppingDate)} ${D.formatFR(week.shoppingDate)}</p>
        </header>
        <table class="p-menu">
          <thead><tr><th>Jour</th>${meals.map((m) => html`<th>${D.MEAL_LABELS[m]}</th>`)}</tr></thead>
          <tbody>${PL.weekDays(week).map((date) => html`
            <tr>
              <th scope="row">${D.dayTitle(date)}</th>
              ${meals.map((m) => {
                const slot = week.slots.find((s) => s.date === date && s.meal === m);
                return html`<td>${slot ? cell(slot, ctx.index, ctx.dishesById) : ''}</td>`;
              })}
            </tr>`)}
          </tbody>
        </table>
        <p class="p-legend">↺ Restes : déjà cuisiné, rien à acheter.</p>
      </article>`;
  }

  function shoppingDoc(week, sh) {
    return html`
      <article class="p-doc">
        <header class="p-head">
          <h1>Liste de courses</h1>
          <p>Semaine du ${D.formatFR(week.startDate)} · courses ${D.dayName(week.shoppingDate)} ${D.formatFR(week.shoppingDate)} · ${sh.total} produit${sh.total > 1 ? 's' : ''}</p>
        </header>
        ${sh.groups.map((g) => html`
          <section class="p-rayon">
            <h2>${g.rayon.name}</h2>
            <ul>${g.rows.map((r) => html`
              <li class="${r.checked ? 'done' : ''}">
                <span class="p-box">${r.checked ? '✓' : ''}</span>
                <span class="p-name">${r.name}</span>
                <span class="p-qty">${r.display}</span>
                ${r.note ? html`<span class="p-note">${r.note}</span>` : ''}
              </li>`)}
            </ul>
          </section>`)}
      </article>`;
  }

  /** Place le document dans la zone d'impression et ouvre l'impression. */
  function print(doc, fileTitle) {
    const root = document.getElementById('print-root');
    mount(root, doc);
    const previous = document.title;
    document.title = fileTitle;
    const restore = () => { document.title = previous; window.removeEventListener('afterprint', restore); };
    window.addEventListener('afterprint', () => setTimeout(restore, 1500));
    setTimeout(() => {
      try { window.print(); } catch (e) { restore(); App.ui.toast('Impression indisponible dans ce navigateur.', { type: 'error' }); }
    }, 60);
  }

  App.printer = { menuDoc, shoppingDoc, print };
})(window.App = window.App || {});
