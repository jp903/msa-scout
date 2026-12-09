// SPDX-License-Identifier: AGPL-3.0-only
// PDF report built on your device with jsPDF + autotable. ASCII text only (standard PDF fonts).
(function () {
  'use strict';
  var GREEN = [11, 93, 75], WARN = [255, 244, 214];
  var FOOT = 'Estimates only - not tax or legal advice, not an appraisal, not a quote - generated on your device';

  function ascii(s) {
    return String(s === null || s === undefined ? '' : s)
      .replace(/[‘’]/g, "'").replace(/[“”]/g, '"').replace(/[–—]/g, '-')
      .replace(/[^\x20-\x7E\n]/g, '?');
  }

  function isFlagLevel(r) { return r.level === 'gap-5pct-or-more' || r.level === 'gap-10pct-or-more'; }
  function addr(p) { return p.address || '(no address)'; }
  function releases(items) {
    var seen = {}, out = [];
    items.forEach(function (it) {
      var c = it.p.cad, s = it.p.countySource;
      if ((s === 'cad' || s === 'picked') && c && c.candidate) {
        var cand = c.candidate, rel = (cand.meta && cand.meta.release) || cand.release || '';
        var t = (cand.cad || 'County') + ' ' + cand.taxYear + ' ' + (cand.rollStage || 'roll') + (cand.asOf ? ', as of ' + cand.asOf : '') + (rel ? ', data release ' + rel : '');
        if (!seen[t]) { seen[t] = 1; out.push(t); }
      }
    });
    return out;
  }

  function statusLabel(r) {
    if (r.pendingKind === 'suggested' && !r.blocked) return 'SUGGESTED MATCH - Not used: not confirmed. No gap, flag or appeal steps until you accept it.';
    if (r.confirmParcel) return 'CONFIRM PARCEL - Not used: not confirmed. No gap until you confirm the parcel.';
    if (r.status === 'year-hold') return 'NOT FLAGGED: YEAR UNKNOWN/MISMATCH (' + r.yearHold + '). The two values are not compared; no gap, flag or appeal steps.';
    if (r.status === 'needs-confirmation') return 'UNCONFIRMED; NOT USED - ' + r.statusText.replace(/^Unconfirmed; not used: /, '') + ' No gap, flag or appeal steps are shown.';
    if (r.status === 'flagged') return 'FLAG - 5% or more above your estimate; worth a closer look';
    if (r.status === 'no-gap') return 'BELOW 5% - ' + r.statusText;
    if (r.status === 'needs-zip') return 'NOT CHECKED - ' + r.statusText;
    return 'NOT CHECKED - ' + r.statusText;
  }

  // Gap column: never a percentage for a held row. '' = ordinary not-checked row; 'held' = year-hold, owner-hold or blocked row.
  function gapCell(r) {
    if (r.status === 'year-hold' || r.ownerHold || r.blocked) return 'held';
    if (r.gap === null || r.gap === undefined) return '';
    return r.gapText || '';
  }

  function sourceTag(p) {
    var c = p.cad, Cd = window.ScoutCad, s = p.countySource;
    if ((s === 'cad' || s === 'picked') && c && c.candidate) return Cd.rollShort(c.candidate) + ' #' + c.candidate.id + ' (accepted by you)';
    return '';
  }

  function build(state) {
    var jsPDF = window.jspdf && window.jspdf.jsPDF;
    if (!jsPDF) throw new Error('jsPDF is not loaded');
    var S = window.Scout, Cd = window.ScoutCad, money = S.money;
    var doc = new jsPDF({ orientation: 'landscape', unit: 'pt', format: 'letter' });
    var W = doc.internal.pageSize.getWidth(), H = doc.internal.pageSize.getHeight(), M = 40;
    var items = state.items || [], sm = state.summary || S.summarize(items.map(function (i) { return i.r; }));
    var y = M;

    function ensure(h) { if (y + h > H - 50) { doc.addPage(); y = M; } }
    function para(text, size, bold, indent) {
      doc.setFont('helvetica', bold ? 'bold' : 'normal'); doc.setFontSize(size);
      var lines = doc.splitTextToSize(ascii(text), W - 2 * M - (indent || 0));
      lines.forEach(function (ln) { ensure(size + 4); doc.text(ln, M + (indent || 0), y + size); y += size + 3; });
      y += 3;
    }
    function table(opts) {
      ensure(60);
      doc.autoTable(Object.assign({ startY: y, margin: { left: M, right: M, bottom: 50 }, styles: { fontSize: 8, cellPadding: 3 },
        headStyles: { fillColor: GREEN } }, opts));
      y = doc.lastAutoTable.finalY + 12;
    }

    doc.setTextColor(11, 93, 75);
    para('MSA Scout - Property tax review and insurance checklist', 18, true);
    doc.setTextColor(0, 0, 0);
    para('Prepared ' + ascii(state.date || '') + '. Gap = county value / your estimate - 1. A flag means the county value is 5% or more above your estimate (a labeled assumption, not a legal standard). A flag is not a prediction that a protest will succeed.', 9);

    table({ head: [['Read this first']], styles: { fontSize: 8.5, cellPadding: 5 }, headStyles: { fillColor: [201, 138, 0] },
      bodyStyles: { fillColor: WARN },
      body: [[ascii('Estimates only. Not tax or legal advice, not an appraisal, and not a quote. The check only means something if the county value and your own estimate are real numbers for the same property and tax year; use the appraisal district market value for the same tax year (generally as of January 1), not an appraised or taxable value after caps and exemptions. Live online lookups and an insurance price benchmark are not part of this tool (county values can come from appraisal district files bundled with it); insurance is a checklist with no dollar figures, and no estimated tax savings are shown. Your spreadsheet and addresses are never uploaded. Appeal steps are included for Texas only in this version. Check your notice and confirm the filing deadline with the appraisal district. File promptly; this tool does not calculate your deadline. An informal conference with the appraisal district does not replace filing your protest on time.')]] });

    para('Summary: ' + sm.read + ' properties read; ' + sm.checked + ' checked; ' + sm.gapFlagged + ' at 5% or more above your estimate; ' + sm.notChecked + ' not checked.' +
      ' No estimated tax savings are shown.', 10, true);
    para(S.summaryLine(sm), 10, true);
    if (sm.yearHold) para(sm.yearHold + ' row' + (sm.yearHold === 1 ? '' : 's') + ' not flagged: the tax year of your estimate is unknown or different from the tax year of the accepted county record (year unknown/mismatch).', 9);
    para('Not used: not confirmed - a row whose county parcel was only suggested, or still needs your confirmation, shows any value it has with that label and feeds no gap, flag or appeal step.', 8.5);

    if (items.length) {
      table({
        head: [['Address', 'County', 'Your estimate', 'County value', 'Gap', 'Status']],
        body: items.map(function (it) {
          var r = it.r, p = it.p, cn = '';
          if (r.countyName) cn = r.countyName + (r.countyFrom === 'parcel' ? ' (from matched record)' : '');
          else if (r.countyPickNeeded) cn = 'County not chosen';
          else cn = p.countyName || '-';
          var nu = p.notUsed, shown = p.countyValue !== null ? p.countyValue : (nu && nu.value > 0 ? nu.value : null);
          var vtxt = shown === null ? '-' : money(shown) + (r.blocked ? '\n' + S.UNCONFIRMED : '') + (nu && !r.blocked ? '\n' + S.NOT_CONFIRMED.replace(/\.$/, '') : '') + (sourceTag(p) ? '\n' + sourceTag(p) : '');
          if (nu && nu.kind === 'suggested' && p.cad && p.cad.suggestion && shown !== null) {
            vtxt += '\nSuggested, not used: account #' + p.cad.suggestion.id + ', tax year ' + p.cad.suggestion.taxYear;
            if (p.pinnedCounty) vtxt += '\nMatched within the selected county';
          }
          return [ascii(addr(p)), ascii(cn), p.ownerValue === null ? '-' : money(p.ownerValue), ascii(vtxt),
            gapCell(r), ascii(statusLabel(r))];
        }),
        columnStyles: { 2: { halign: 'right' }, 3: { halign: 'right' }, 4: { halign: 'right' } }
      });
    }

    // county value sources: which appraisal district files supplied values
    var srcs = {}, nFilled = 0;
    items.forEach(function (it) {
      var c = it.p.cad, s = it.p.countySource;
      if ((s === 'cad' || s === 'picked') && c && c.candidate) {
        nFilled++;
        var cand = c.candidate;
        srcs[cand.fips] = { text: Cd.rollText(cand), url: Cd.safeUrl(cand.sourceUrl) || '' };
      }
    });
    para('County value sources', 13, true);
    var nSugg = items.filter(function (it) { return it.p.notUsed && it.p.notUsed.kind === 'suggested'; }).length;
    if (!nFilled && !nSugg) para('No county values were used from appraisal district files. In this version a county value comes only from a county record you accept; no value was typed, pasted or taken from your spreadsheet.', 9);
    else if (!nFilled) {
      // never describe a suggested (not accepted) value as the user's or the file's
      para('No county values were used from appraisal district files.' + (nSugg ? ' ' + nSugg + ' value' + (nSugg === 1 ? '' : 's') + ' shown beside suggested matches ' + (nSugg === 1 ? 'is' : 'are') + ' suggested, not used: ' + (nSugg === 1 ? 'it is' : 'they are') + ' not from you or from your file and feed no gap, flag or appeal step until you accept the match.' : ''), 9);
    } else {
      Object.keys(srcs).forEach(function (k) {
        var s = srcs[k];
        para(s.text + (s.url ? ' - ' + s.url : ''), 9, false, 10);
      });
      para("Values are the appraisal district's figures for the roll shown, not an appraisal. Matched on your device by address. Every county value used above was accepted by you (an exact match is only a suggestion until you accept it). Check each match against the county record.", 8.5);
    }

    var blockedItems = items.filter(function (it) { return it.r.blocked; });
    blockedItems.forEach(function (it) {
      para(S.UNCONFIRMED + ': ' + addr(it.p) + ' - ' + it.r.conflict.text + '. The county value and estimate are shown above as they came in; no gap, flag or appeal steps are computed.', 9, true);
    });
    var flagged = items.filter(function (it) { return isFlagLevel(it.r) && !it.r.confirmParcel && !it.r.blocked; });
    para('Property tax: where to look', 13, true);
    if (!items.length) para('No properties were entered.', 10);
    else if (!flagged.length) para(S.summaryLine(sm), 10);
    else {
      var states = {};
      if (sm.read > sm.flagged + sm.noGap) para(S.summaryLine(sm), 9.5, true);
      flagged.forEach(function (it) {
        var r = it.r;
        para(addr(it.p) + ' - county value ' + r.gapText + ' above your estimate.', 10, true);
        r.steps.forEach(function (s) { para('- ' + s, 8.5, false, 10); });
        para('Year of your estimate: ' + (it.p.ownerYear || 'not stated') + '; county value year: ' + (r.cadYear || 'not stated') + '.', 8.5, false, 10);
        if (r.state) states[r.state] = true;
      });
      Object.keys(states).forEach(function (s) {
        var a = S.appealInfo(s, state.rules);
        if (!a.launch) { para(s + ': ' + a.notIncluded + '. This version shows the 5% flag only.', 9.5, true); return; }
        para((a.name || s) + ': appeal body - ' + a.appealBody, 9.5, true);
        para('First step: ' + a.firstStep, 9, false, 10);
        if (a.comparison) para(a.comparison, 9, false, 10);
        if (a.grounds) para(a.grounds, 9, false, 10);
        if (a.evidenceNote) para(a.evidenceNote, 9, true, 10);
        para('Deadline rule: ' + a.deadlineRule, 9, false, 10);
      });
    }

    para('Insurance checklist (questions to ask your agent; no dollar figures)', 13, true);
    (state.levers || []).forEach(function (l) {
      para(l.action, 9.5, true);
      para(l.why + ' Effort: ' + l.effort + '. When: ' + l.timing, 9, false, 10);
      (l.caveats || []).forEach(function (c) { para('- ' + c, 8.5, false, 14); });
      var u = Cd.safeUrl(l.sourceUrl);
      para('Source: ' + l.sourceName + (u ? ' (' + u + ')' : '') + ', retrieved ' + l.retrievedDate, 8, false, 10);
    });
    if (!state.levers || !state.levers.length) para('The insurance checklist was not loaded.', 9);

    var rel = releases(items), foot2 = rel.length ? 'County data: ' + rel.join(' | ') : 'County data: no county file values were used';
    var n = doc.getNumberOfPages();
    for (var i = 1; i <= n; i++) {
      doc.setPage(i); doc.setFont('helvetica', 'normal'); doc.setFontSize(8); doc.setTextColor(90, 90, 90);
      doc.splitTextToSize(ascii(foot2), W - 2 * M).slice(0, 2).forEach(function (ln, k) { doc.text(ln, M, H - 44 + k * 9); });
      doc.text(FOOT, M, H - 24); doc.text('Page ' + i + ' of ' + n, W - M, H - 24, { align: 'right' });
    }
    return doc;
  }

  window.ScoutReport = { build: build, gapCell: gapCell, statusLabel: statusLabel };
})();
