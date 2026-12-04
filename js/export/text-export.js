/**
 * Exports texte et Markdown du menu et de la liste de courses,
 * partage (Web Share), copie et téléchargement.
 *
 * Ces fichiers ne sont pas des notes Samsung natives : ce sont du texte brut
 * (à partager vers Samsung Notes) ou du Markdown (pour d'autres applications).
 */
(function (App) {
  'use strict';

  const D = App.dates;
  const P = App.prep;
  const PL = App.planning;

  const upper = (s) => s.toLocaleUpperCase('fr-FR');

  /** Contenu d'un créneau sous forme de texte. */
  function slotText(slot, idx, dishesById) {
    if (slot.state === 'free') return `— libre${slot.freeLabel ? ` (${slot.freeLabel})` : ''}`;
    if (!slot.entries.length) return '— à planifier';
    return slot.entries.map((e) => {
      if (e.kind === 'custom') return e.name;
      const info = P.infoOf(idx, e.prepId);
      const name = P.dishNameFor(info, dishesById);
      if (info && P.roleOf(idx, e) === 'leftover') return `↺ Restes — ${name} (de ${D.slotLabel(info.entries[0].slot).toLowerCase()})`;
      return name;
    }).join(' + ');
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

  App.exporter = { slotText, weekMeals, menuText, menuMarkdown, shoppingText, shoppingMarkdown, copyText, shareText, download };
})(window.App = window.App || {});
