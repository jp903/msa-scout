// SPDX-License-Identifier: AGPL-3.0-only
// PDF report built in the browser with jsPDF + autotable. ASCII text only (standard PDF fonts). Nothing is sent anywhere.
(function () {
  'use strict';
  var GREEN = [11, 93, 75], WARN = [255, 244, 214];
  var FOOT = 'Estimates only - not tax or legal advice, not an appraisal, not a quote - generated in your browser';

  function ascii(s) {
    return String(s === null || s === undefined ? '' : s)
      .replace(/[‘’]/g, "'").replace(/[“”]/g, '"').replace(/[–—]/g, '-')
      .replace(/[^\x20-\x7E\n]/g, '?');
  }

  function statusLabel(r) {
    if (r.status === 'flagged') return 'FLAG - worth raising with the county';
    if (r.status === 'no-gap') return 'OK - ' + r.statusText;
    if (r.status === 'needs-county-pick') return 'NEEDS INFO - gap shown; pick county';
    if (r.status === 'needs-zip') return 'NEEDS INFO - gap shown; needs valid ZIP';
    if (r.status === 'needs-annual-tax') return 'NEEDS INFO - flag-level gap; needs annual tax for dollars';
    return 'NEEDS INFO - ' + r.statusText;
  }

  function build(state) {
    var jsPDF = window.jspdf && window.jspdf.jsPDF;
    if (!jsPDF) throw new Error('jsPDF is not loaded');
    var S = window.Scout, money = S.money;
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
    para('MSA Scout - property tax and insurance estimate', 18, true);
    doc.setTextColor(0, 0, 0);
    para('Prepared ' + ascii(state.date || '') + '. Gap = county value / your estimate - 1. A flag means the gap is 5% or more (a labeled assumption, not a legal standard).', 9);

    table({ head: [['Read this first']], styles: { fontSize: 8.5, cellPadding: 5 }, headStyles: { fillColor: [201, 138, 0] },
      bodyStyles: { fillColor: WARN },
      body: [[ascii('Estimates only. Not tax or legal advice, not an appraisal, and not a quote. The check only means something if the county value and your own estimate are real numbers; use the county market (appraised) value, not a taxable value after exemptions. Online lookups and an insurance price benchmark are not part of this tool; insurance is a checklist with no dollar figures. Appeal deadlines vary by state, county and notice: confirm on your official notice.')]] });

    para('Summary: ' + sm.read + ' properties read; ' + sm.checked + ' checked; ' + sm.flagged + ' flagged at 5% or more; ' + sm.notChecked + ' not checked.' +
      (sm.flagged > 0 ? ' Estimated annual tax sensitivity, flagged properties only: ' + money(sm.totalSensitivity) + ' (an estimate, not a refund amount).'
        : ' No properties are flagged, so no savings figure is shown.'), 10, true);

    if (items.length) {
      table({
        head: [['Address', 'County', 'Your estimate', 'County value', 'Gap', 'Status', 'Est. annual tax sensitivity']],
        body: items.map(function (it) {
          var r = it.r, p = it.p, cn = '';
          if (r.countyFips) { var o = r.countyOptions.filter(function (x) { return x.fips === r.countyFips; })[0]; cn = o ? o.name : ''; }
          else if (r.countyPickNeeded) cn = 'County not chosen';
          else cn = p.countyName || '-';
          return [ascii(p.address || '(no address)'), ascii(cn), p.ownerValue === null ? '-' : money(p.ownerValue),
            p.countyValue === null ? '-' : money(p.countyValue), r.gapText || '-', ascii(statusLabel(r)),
            r.status === 'flagged' ? money(r.sensitivity) : '-'];
        }),
        columnStyles: { 2: { halign: 'right' }, 3: { halign: 'right' }, 4: { halign: 'right' }, 6: { halign: 'right' } }
      });
    }

    var flagged = items.filter(function (it) { return it.r.status === 'flagged'; });
    para('Property tax: where to look', 13, true);
    if (!items.length) para('No properties were entered.', 10);
    else if (!flagged.length) para('No properties are flagged at the 5% level on these numbers, so there is nothing to raise with the county from this check.', 10);
    else {
      var states = {};
      flagged.forEach(function (it) {
        para(it.p.address + ' - county value ' + it.r.gapText + ' above your estimate; estimated annual tax sensitivity ' + money(it.r.sensitivity) + '.', 10, true);
        it.r.steps.forEach(function (s) { para('- ' + s, 8.5, false, 10); });
        states[it.r.state] = true;
      });
      Object.keys(states).forEach(function (s) {
        var a = S.appealInfo(s, state.rules);
        para((a.name || s) + ': appeal body - ' + a.appealBody, 9.5, true);
        para('First step: ' + a.firstStep, 9, false, 10);
        para('Deadline rule: ' + a.deadlineRule, 9, false, 10);
        para(a.confirmLine, 9, true, 10);
      });
    }

    para('Insurance checklist (questions to ask your agent; no dollar figures)', 13, true);
    (state.levers || []).forEach(function (l) {
      para(l.action, 9.5, true);
      para(l.why + ' Effort: ' + l.effort + '. When: ' + l.timing, 9, false, 10);
      (l.caveats || []).forEach(function (c) { para('- ' + c, 8.5, false, 14); });
      para('Source: ' + l.sourceName + ' (' + l.sourceUrl + '), retrieved ' + l.retrievedDate, 8, false, 10);
    });
    if (!state.levers || !state.levers.length) para('The insurance checklist was not loaded.', 9);

    var n = doc.getNumberOfPages();
    for (var i = 1; i <= n; i++) {
      doc.setPage(i); doc.setFont('helvetica', 'normal'); doc.setFontSize(8); doc.setTextColor(90, 90, 90);
      doc.text(FOOT, M, H - 24); doc.text('Page ' + i + ' of ' + n, W - M, H - 24, { align: 'right' });
    }
    return doc;
  }

  window.ScoutReport = { build: build };
})();
