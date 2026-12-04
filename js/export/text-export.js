/**
 * Exports texte et Markdown du menu et de la liste de courses,
 * partage (Web Share), copie et téléchargement.
 *
 * Deux styles :
 *  - simple   : une ligne par repas, sans titre ni quantités (« Samedi cordon bleu haricots verts », « Soir soupe ») ;
 *  - détaillé : titre, dates, rayons, quantités, cases à cocher.
 * Ces fichiers ne sont pas des notes Samsung natives : ce sont du texte brut
 * (à partager vers Samsung Notes) ou du Markdown (pour d'autres applications).
 */
(function (App) {
  'use strict';

  const D = App.dates;
  const P = App.prep;
  const PL = App.planning;

  const upper = (s) => s.toLocaleUpperCase('fr-FR');

  /** Première lettre en minuscule, sauf sigle (« Cordon bleu » → « cordon bleu », « BBQ » reste). */
  function lower(s) {
    const t = String(s || '').trim();
    if (t.length < 2 || t[1] !== t[1].toLowerCase()) return t;
    return t.charAt(0).toLocaleLowerCase('fr-FR') + t.slice(1);
  }

  /* ---------- Style simple ---------- */

  function groupSimple(g) {
    let text;
    if (g.role === 'fridge') text = g.name ? `reste ${lower(g.name)}` : 'reste';
    else {
      text = [g.name, ...g.sides.map((s) => s.name)].map(lower).join(' ');
      if (g.role === 'leftover') text = `reste ${text}`;
    }
    if (g.entry.forKids) text = `petits : ${text}`;
    if (g.kids.length) text += ` - petits : ${g.kids.map((k) => lower(k.name)).join(', ')}`;
    return text;
  }

  function slotSimple(slot, idx, dishesById) {
    if (slot.state === 'free') return lower(slot.freeLabel || '');
    if (!slot.entries.length) return '?';
    return P.slotGroups(slot, idx, dishesById).map(groupSimple).join(' - ');
  }

  /** « Samedi cordon bleu haricots verts » / « Soir tartiflette » … */
  function menuSimple(week, ctx) {
    const lines = [];
    for (const date of PL.weekDays(week)) {
      const slots = week.slots.filter((s) => s.date === date);
      const txt = (meal) => { const s = slots.find((x) => x.meal === meal); return s ? slotSimple(s, ctx.index, ctx.dishesById) : ''; };
      const day = D.cap(D.dayName(date));
      const b = txt('breakfast');
      const l = txt('lunch');
      const d = txt('dinner');
      if (b) {
        lines.push(`${day} matin ${b}`);
        if (l) lines.push(`Midi ${l}`);
      } else {
        lines.push(l ? `${day} ${l}` : day);
      }
      if (d) lines.push(`Soir ${d}`);
    }
    return lines.join('\n');
  }

  /** Un produit par ligne, dans l'ordre des rayons, sans les produits déjà cochés. */
  function shoppingSimple(week, sh) {
    const names = [];
    for (const g of sh.groups) for (const r of g.rows) if (!r.checked) names.push(r.name);
    return names.join('\n');
  }

  /* ---------- Style détaillé ---------- */

  function groupDetailed(g) {
    if (g.role === 'fridge') return `↺ Restes${g.name ? ` — ${g.name}` : ''} (frigo)`;
    if (g.role === 'custom') return g.name;
    let text = [g.name, ...g.sides.map((s) => lower(s.name))].join(' + ');
    if (g.role === 'leftover' && g.info) text = `↺ Restes — ${text} (de ${D.slotLabel(g.info.entries[0].slot).toLowerCase()})`;
    if (g.entry.forKids) text = `Petits : ${text}`;
    if (g.kids.length) text += ` · petits : ${g.kids.map((k) => k.name).join(', ')}`;
    return text;
  }

  function slotText(slot, idx, dishesById) {
    if (slot.state === 'free') return `— libre${slot.freeLabel ? ` (${slot.freeLabel})` : ''}`;
    if (!slot.entries.length) return '— à planifier';
    return P.slotGroups(slot, idx, dishesById).map(groupDetailed).join(' / ');
  }

  function weekMeals(week) {
    return D.MEALS.filter((m) => week.slots.some((s) => s.meal === m));
  }

  function menuText(week, ctx) {
    const lines = [
      `MENU — semaine du ${D.formatFR(week.startDate)}`,
      `Courses : ${D.dayName(week.shoppingDate)} ${D.formatFR(week.shoppingDate)}`,
      ''
    ];
    for (const date of PL.weekDays(week)) {
      lines.push(upper(D.dayTitle(date)));
      for (const slot of PL.sortedSlots(week).filter((s) => s.date === date)) {
        lines.push(`  ${D.MEAL_LABELS[slot.meal]} : ${slotText(slot, ctx.index, ctx.dishesById)}`);
      }
      lines.push('');
    }
    lines.push('↺ = restes : déjà cuisiné, rien à acheter.');
    return lines.join('\n');
  }

  function menuMarkdown(week, ctx) {
    const lines = [
      `# Menu — semaine du ${D.formatFR(week.startDate)}`,
      '',
      `**Courses :** ${D.dayName(week.shoppingDate)} ${D.formatFR(week.shoppingDate)}`,
      ''
    ];
    for (const date of PL.weekDays(week)) {
      lines.push(`## ${D.dayTitle(date)}`, '');
      for (const slot of PL.sortedSlots(week).filter((s) => s.date === date)) {
        lines.push(`- **${D.MEAL_LABELS[slot.meal]} :** ${slotText(slot, ctx.index, ctx.dishesById)}`);
      }
      lines.push('');
    }
    lines.push('_↺ = restes : déjà cuisiné, rien à acheter._');
    return lines.join('\n');
  }

  function itemLine(row, box) {
    return `${box} ${row.name}${row.display ? ` — ${row.display}` : ''}`;
  }

  function shoppingText(week, sh) {
    const lines = [
      `LISTE DE COURSES — semaine du ${D.formatFR(week.startDate)}`,
      `Courses : ${D.dayName(week.shoppingDate)} ${D.formatFR(week.shoppingDate)} · ${sh.total} produit${sh.total > 1 ? 's' : ''}`,
      ''
    ];
    for (const g of sh.groups) {
      lines.push(upper(g.rayon.name));
      for (const row of g.rows) {
        lines.push(itemLine(row, row.checked ? '☑' : '☐'));
        if (row.note) lines.push(`    ${row.note}`);
      }
      lines.push('');
    }
    return lines.join('\n').trimEnd() + '\n';
  }

  function shoppingMarkdown(week, sh) {
    const lines = [
      `# Liste de courses — semaine du ${D.formatFR(week.startDate)}`,
      '',
      `**Courses :** ${D.dayName(week.shoppingDate)} ${D.formatFR(week.shoppingDate)}`,
      ''
    ];
    for (const g of sh.groups) {
      lines.push(`## ${g.rayon.name}`, '');
      for (const row of g.rows) {
        lines.push(`- [${row.checked ? 'x' : ' '}] ${row.name}${row.display ? ` — ${row.display}` : ''}${row.note ? ` _(${row.note})_` : ''}`);
      }
      lines.push('');
    }
    return lines.join('\n');
  }

  /**
   * Texte à partager. content : 'menu' | 'shopping' | 'both' ; style : 'simple' | 'detailed'.
   */
  function compose(week, ctx, sh, content, style) {
    const simple = style !== 'detailed';
    const menu = () => (simple ? menuSimple(week, ctx) : menuText(week, ctx).trimEnd());
    const list = () => {
      if (!sh || !sh.total) return simple ? '' : 'Liste de courses vide.';
      return simple ? shoppingSimple(week, sh) : shoppingText(week, sh).trimEnd();
    };
    if (content === 'menu') return menu();
    if (content === 'shopping') return list();
    const l = list();
    return l ? `${menu()}\n\n\n${l}` : menu();
  }

  /* ---------- Partage, copie, téléchargement ---------- */

  async function copyText(text) {
    try {
      if (navigator.clipboard && window.isSecureContext) { await navigator.clipboard.writeText(text); return true; }
    } catch (e) { /* repli ci-dessous */ }
    const host = document.querySelector('dialog[open]') || document.body;
    const ta = document.createElement('textarea');
    ta.value = text;
    ta.setAttribute('readonly', '');
    ta.style.cssText = 'position:fixed;top:0;left:0;opacity:0;';
    host.appendChild(ta);
    ta.select();
    let ok = false;
    try { ok = document.execCommand('copy'); } catch (e) { ok = false; }
    ta.remove();
    return ok;
  }

  /** Partage via le menu du téléphone ; sinon copie. Renvoie 'shared' | 'cancelled' | 'copied' | 'manual'. */
  async function shareText(title, text) {
    if (navigator.share) {
      try { await navigator.share({ title, text }); return 'shared'; } catch (e) {
        if (e && e.name === 'AbortError') return 'cancelled';
      }
    }
    return (await copyText(text)) ? 'copied' : 'manual';
  }

  function download(filename, content, mime = 'text/plain;charset=utf-8') {
    const blob = content instanceof Blob ? content : new Blob([content], { type: mime });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    a.rel = 'noopener';
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 4000);
  }

  App.exporter = {
    lower, slotSimple, menuSimple, shoppingSimple, slotText, weekMeals, menuText, menuMarkdown,
    shoppingText, shoppingMarkdown, compose, copyText, shareText, download
  };
})(window.App = window.App || {});
