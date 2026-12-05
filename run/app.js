// SPDX-License-Identifier: AGPL-3.0-only
// UI glue. Everything runs in the browser; the only network use is fetching this site's own static files in data/.
(function () {
  'use strict';
  var S = window.Scout;
  var $ = function (id) { return document.getElementById(id); };
  var FIELD_LABELS = {
    address: 'Address', zip: 'ZIP', county: 'County', owner: 'Your estimated value', county_value: 'County appraised value',
    assessed: 'Taxable / assessed value (optional)', tax: 'Property tax', insurance: 'Insurance', rent: 'Rent'
  };
  var data = { zip: null, rules: null, levers: null };
  var st = { rawRows: null, headerIndex: 0, mapping: null, freq: 'auto', manualRows: [], manualCount: 0,
    picks: {}, expanded: {}, props: [], results: [], summary: null, focusId: null };

  function h(tag, attrs, kids) {
    var e = document.createElement(tag);
    Object.keys(attrs || {}).forEach(function (k) {
      if (k === 'text') e.textContent = attrs[k];
      else if (k === 'class') e.className = attrs[k];
      else e.setAttribute(k, attrs[k]);
    });
    (kids || []).forEach(function (c) { if (c) e.appendChild(typeof c === 'string' ? document.createTextNode(c) : c); });
    return e;
  }
  function say(text, isErr) { var m = $('msg'); m.textContent = text || ''; m.className = 'msg' + (isErr ? ' err' : ''); }
  function loadJSON(name) {
    return fetch('data/' + name).then(function (r) { if (!r.ok) throw new Error(name); return r.json(); });
  }
  var money = S.money;

  // ---- loading ----
  function setRows(rows) {
    st.rawRows = rows; st.picks = {}; st.expanded = {};
    var d = S.detectHeaderRow(rows);
    st.headerIndex = d.index >= 0 ? d.index : 0;
    st.mapping = S.mapColumns(rows[st.headerIndex] || []);
    if (d.index < 0) say('I could not find a header row on my own. Pick the row that holds your column names in Step 2.', true);
    else say('Read ' + Math.max(0, rows.length - d.index - 1) + ' rows below the header. Check the column guesses in Step 2.');
    buildMapUI(); recompute();
  }

  function readFile(file) {
    var name = (file.name || '').toLowerCase();
    var fail = function (e) { say('Could not read that file: ' + (e && e.message ? e.message : 'unknown problem') + '. Try the CSV template.', true); };
    if (/\.csv$/.test(name) || file.type === 'text/csv') {
      var r = new FileReader();
      r.onload = function () { try { setRows(S.parseCSV(r.result)); } catch (e) { fail(e); } };
      r.onerror = fail; r.readAsText(file);
    } else {
      if (!window.XLSX) { fail(new Error('spreadsheet reader not loaded')); return; }
      var r2 = new FileReader();
      r2.onload = function () {
        try {
          var wb = window.XLSX.read(new Uint8Array(r2.result), { type: 'array' });
          var ws = wb.Sheets[wb.SheetNames[0]];
          setRows(window.XLSX.utils.sheet_to_json(ws, { header: 1, raw: false, defval: '' }));
        } catch (e) { fail(e); }
      };
      r2.onerror = fail; r2.readAsArrayBuffer(file);
    }
  }

  // ---- mapping UI ----
  function buildMapUI() {
    $('step2').hidden = !st.rawRows;
    if (!st.rawRows) return;
    var hr = $('header-row'); hr.textContent = '';
    for (var i = 0; i < Math.min(25, st.rawRows.length); i++) {
      var first = (st.rawRows[i] || []).filter(function (c) { return String(c).trim() !== ''; }).slice(0, 3).join(' | ');
      hr.appendChild(h('option', { value: String(i), text: 'Row ' + (i + 1) + (first ? ': ' + first.slice(0, 40) : ' (blank)') }));
    }
    hr.value = String(st.headerIndex);
    var grid = $('map-grid'); grid.textContent = '';
    var headers = st.rawRows[st.headerIndex] || [];
    S.FIELDS.forEach(function (f) {
      var sel = h('select', { id: 'map-' + f }, [h('option', { value: '', text: 'not in my file' })]);
      headers.forEach(function (c, ci) { if (String(c).trim() !== '') sel.appendChild(h('option', { value: String(ci), text: String(c).slice(0, 40) })); });
      sel.value = st.mapping[f] === null ? '' : String(st.mapping[f]);
      sel.addEventListener('change', function () { onMapChange(f, sel.value); });
      grid.appendChild(h('label', { 'for': 'map-' + f }, [FIELD_LABELS[f], sel]));
    });
  }
  function onMapChange(f, v) {
    st.mapping[f] = v === '' ? null : parseInt(v, 10);
    if (f === 'county_value' || f === 'assessed') st.mapping.assessedAsCounty = false;
    if (f === 'tax' || f === 'insurance' || f === 'rent') {
      st.mapping.hints[f] = st.mapping[f] === null ? null : S.headerHint(st.rawRows[st.headerIndex][st.mapping[f]]);
    }
    recompute();
  }

  // ---- compute ----
  function recompute() {
    var props = [];
    if (st.rawRows) {
      props = props.concat(S.rowsToProperties(st.rawRows.slice(st.headerIndex + 1), st.mapping,
        { frequency: st.freq, firstRowNum: st.headerIndex + 2, idPrefix: 'f' }).properties);
    }
    var fixed = { address: 0, zip: 1, county: 2, owner: 3, county_value: 4, tax: 5, insurance: 6, rent: 7, hints: { tax: 'annual', insurance: 'annual', rent: 'monthly' } };
    st.manualRows.forEach(function (row, i) {
      props = props.concat(S.rowsToProperties([row.cells], fixed, { frequency: 'auto', firstRowNum: row.n, idPrefix: 'm' }).properties);
    });
    st.props = props;
    st.results = props.map(function (p) { return S.taxCheck(p, { zipData: data.zip, countyFips: st.picks[p.id] }); });
    st.summary = S.summarize(st.results);
    // pick prompts open by default
    st.results.forEach(function (r, i) { if (r.countyPickNeeded && st.expanded[st.props[i].id] === undefined) st.expanded[st.props[i].id] = true; });
    window.__scoutState = reportState();
    render();
  }

  function reportState() {
    return { date: new Date().toISOString().slice(0, 10), freq: st.freq, summary: st.summary,
      items: st.props.map(function (p, i) { return { p: p, r: st.results[i] }; }), rules: data.rules, levers: data.levers };
  }

  // ---- render ----
  var SHORT = {
    'flagged': 'Flag: worth raising with the county',
    'needs-county-value': 'Needs county appraised value',
    'needs-owner-estimate': 'Needs your estimated value',
    'needs-annual-tax': 'Flag level gap; needs annual tax for dollars',
    'needs-county-pick': 'Gap shown; pick county',
    'needs-zip': 'Gap shown; needs valid ZIP'
  };
  var FROM = { file: 'from your file', user: 'you picked it', only: 'only county for this ZIP', likely: 'most likely (90%+ of this ZIP) - change under Show' };

  function render() {
    var sm = st.summary;
    $('sum-read').textContent = sm.read; $('sum-checked').textContent = sm.checked;
    $('sum-flagged').textContent = sm.flagged; $('sum-notchecked').textContent = sm.notChecked;
    var reasons = Object.keys(sm.notCheckedReasons).map(function (k) { return sm.notCheckedReasons[k] + ' x ' + (SHORT[k] || k).toLowerCase(); });
    $('sum-reasons').textContent = reasons.length ? 'Not fully checked: ' + reasons.join('; ') + '.' : '';
    $('sum-total').textContent = sm.flagged > 0
      ? 'Estimated annual tax sensitivity, flagged properties only: ' + money(sm.totalSensitivity) + ' (an estimate, not a refund amount).'
      : (sm.read ? 'No properties are flagged at the 5% level, so no savings figure is shown.' : '');
    $('empty-note').hidden = sm.read > 0;
    var body = $('results-body'); body.textContent = '';
    st.props.forEach(function (p, i) { renderRow(body, p, st.results[i]); });
    renderCuts();
    if (st.focusId) { var f = document.querySelector('select.county-pick[data-id="' + st.focusId + '"]'); if (f) f.focus(); st.focusId = null; }
  }

  function renderRow(body, p, r) {
    var cls = r.status === 'flagged' ? 'st-flagged' : (r.status === 'no-gap' ? 'st-no-gap' : 'st-need');
    var mark = r.status === 'flagged' ? '⚑ ' : (r.status === 'no-gap' ? '✓ ' : '? ');
    var label = r.status === 'no-gap' ? r.statusText : (SHORT[r.status] || r.status);
    var open = !!st.expanded[p.id];
    var countyCell = h('td', { 'data-label': 'County' });
    var cname = '';
    if (r.countyFips) { var o = r.countyOptions.filter(function (x) { return x.fips === r.countyFips; })[0]; cname = o ? o.name : ''; }
    if (cname) { countyCell.appendChild(document.createTextNode(cname)); countyCell.appendChild(h('div', { 'class': 'small', text: FROM[r.countyFrom] || '' })); }
    else if (r.countyPickNeeded) {
      countyCell.appendChild(h('div', { 'class': 'prompt', text: 'County not chosen' }));
      var b = h('button', { type: 'button', 'class': 'link noprint', text: 'Pick county' });
      b.addEventListener('click', function () { st.expanded[p.id] = true; st.focusId = p.id; render(); });
      countyCell.appendChild(b);
    } else countyCell.appendChild(document.createTextNode(p.countyName || '-'));
    var tog = h('button', { type: 'button', 'class': 'link noprint', 'aria-expanded': open ? 'true' : 'false', text: open ? 'Hide' : 'Show' });
    tog.addEventListener('click', function () { st.expanded[p.id] = !st.expanded[p.id]; render(); });
    var tr = h('tr', { 'class': 'prop-row', 'data-status': r.status, 'data-gap': r.gap === null ? '' : String(r.gap), 'data-address': p.address }, [
      h('td', { 'data-label': 'Address', text: p.address || '(no address)' }),
      countyCell,
      h('td', { 'class': 'num', 'data-label': 'Your estimate', text: p.ownerValue === null ? '-' : money(p.ownerValue) }),
      h('td', { 'class': 'num', 'data-label': 'County value', text: p.countyValue === null ? '-' : money(p.countyValue) }),
      h('td', { 'class': 'num', 'data-label': 'Gap', text: r.gapText || '-' }),
      h('td', { 'data-label': 'Status' }, [h('span', { 'class': 'st ' + cls, text: mark + label })]),
      h('td', { 'class': 'num', 'data-label': 'Est. annual tax sensitivity', text: r.status === 'flagged' ? money(r.sensitivity) : '-' }),
      h('td', { 'data-label': 'Details' }, [tog])
    ]);
    body.appendChild(tr);
    // detail row is always in the DOM; "closed" hides it
    var d = h('div', {}, [h('p', { text: r.statusText })]);
    if (r.countyOptions.length > 1) {
      var sel = h('select', { 'class': 'county-pick', 'data-id': p.id, 'aria-label': 'County for ' + (p.address || 'this property') },
        [h('option', { value: '', text: '- pick county -' })]);
      r.countyOptions.forEach(function (o) { sel.appendChild(h('option', { value: o.fips, text: o.name + ' - ' + o.pct + '%' })); });
      sel.value = r.countyFips || '';
      sel.addEventListener('change', function () { if (sel.value) st.picks[p.id] = sel.value; else delete st.picks[p.id]; st.focusId = p.id; recompute(); });
      d.appendChild(h('p', {}, [h('strong', { text: 'This ZIP spans several counties (share of land area). ' }), sel]));
      d.appendChild(h('p', { 'class': 'small', text: 'The gap does not depend on county; only the appeal body and deadline text do.' }));
    }
    if (r.steps.length) d.appendChild(h('ul', { 'class': 'tight' }, r.steps.map(function (s) { return h('li', { text: s }); })));
    if (p.basisNote.length) d.appendChild(h('ul', { 'class': 'tight small' }, p.basisNote.map(function (s) { return h('li', { text: s }); })));
    if (p.insuranceAnnual !== null) d.appendChild(h('p', { 'class': 'small', text: 'Insurance read as ' + money(p.insuranceAnnual) + ' per year. Rent' + (p.rentMonthly === null ? ' not given.' : ' read as ' + money(p.rentMonthly) + ' per month (not used in any calculation).') }));
    body.appendChild(h('tr', { 'class': 'detail-row' + (open ? '' : ' closed'), 'data-for': p.id }, [h('td', { colspan: '8' }, [d])]));
  }

  function renderCuts() {
    var box = $('cuts-tax'); box.textContent = '';
    var flagged = [];
    st.results.forEach(function (r, i) { if (r.status === 'flagged') flagged.push({ p: st.props[i], r: r }); });
    if (!st.summary.read) { box.appendChild(h('p', { text: 'Add properties above to see property-tax flags.' })); }
    else if (!flagged.length) {
      box.appendChild(h('p', { text: 'No properties are flagged at the 5% level on these numbers, so there is nothing to raise with the county from this check.' }));
    } else {
      box.appendChild(h('h3', { text: 'Property tax: flagged properties' }));
      var byState = {};
      flagged.forEach(function (f) {
        box.appendChild(h('p', {}, [h('strong', { text: f.p.address || '(no address)' }),
          ' - county value ' + f.r.gapText + ' above your estimate; estimated annual tax sensitivity ' + money(f.r.sensitivity) + '.']));
        byState[f.r.state] = true;
      });
      Object.keys(byState).forEach(function (s) {
        var a = S.appealInfo(s, data.rules);
        box.appendChild(h('div', { 'class': 'lever' }, [
          h('strong', { text: (a.name || s) + ' - where and how to raise it' }),
          h('p', { text: 'Appeal body: ' + a.appealBody }),
          h('p', { text: 'First step: ' + a.firstStep }),
          h('p', { text: 'Deadline rule: ' + a.deadlineRule }),
          h('p', { 'class': 'small', text: a.confirmLine })
        ]));
      });
    }
    var ins = $('cuts-ins'); ins.textContent = '';
    if (!data.levers) { ins.appendChild(h('p', { text: 'The insurance checklist could not be loaded.' })); return; }
    data.levers.forEach(function (l) {
      var src = h('a', { href: l.sourceUrl, rel: 'noopener noreferrer', target: '_blank', text: l.sourceName });
      ins.appendChild(h('div', { 'class': 'lever' }, [
        h('strong', { text: l.action }), h('p', { text: l.why }),
        h('p', { 'class': 'small', text: 'Effort: ' + l.effort + '. When: ' + l.timing }),
        h('ul', { 'class': 'tight small' }, (l.caveats || []).map(function (c) { return h('li', { text: c }); })),
        h('p', { 'class': 'small' }, ['Source: ', src, ' (retrieved ' + l.retrievedDate + ')'])
      ]));
    });
  }

  // ---- events ----
  function download(name, text, type) {
    var u = URL.createObjectURL(new Blob([text], { type: type }));
    var a = h('a', { href: u, download: name }); document.body.appendChild(a); a.click(); a.remove();
    setTimeout(function () { URL.revokeObjectURL(u); }, 1000);
  }
  function init() {
    $('file-input').addEventListener('change', function (e) { if (e.target.files[0]) readFile(e.target.files[0]); });
    var drop = $('drop');
    ['dragover', 'dragenter'].forEach(function (ev) { drop.addEventListener(ev, function (e) { e.preventDefault(); drop.classList.add('over'); }); });
    ['dragleave', 'drop'].forEach(function (ev) { drop.addEventListener(ev, function (e) { e.preventDefault(); drop.classList.remove('over'); }); });
    drop.addEventListener('drop', function (e) { var f = e.dataTransfer && e.dataTransfer.files[0]; if (f) readFile(f); });
    $('btn-template').addEventListener('click', function () { download('msa-scout-template.csv', S.toCSVTemplate(), 'text/csv'); });
    $('btn-sample').addEventListener('click', function () { setRows(S.SAMPLE_ROWS.map(function (r) { return r.slice(); })); say('Sample data loaded (invented addresses and numbers).'); });
    $('btn-clear').addEventListener('click', function () {
      st.rawRows = null; st.mapping = null; st.manualRows = []; st.picks = {}; st.expanded = {};
      $('file-input').value = ''; say(''); buildMapUI(); recompute();
    });
    $('header-row').addEventListener('change', function (e) {
      st.headerIndex = parseInt(e.target.value, 10); st.mapping = S.mapColumns(st.rawRows[st.headerIndex] || []); buildMapUI(); recompute();
    });
    $('freq-select').addEventListener('change', function (e) { st.freq = e.target.value; recompute(); });
    $('btn-add').addEventListener('click', function () {
      var ids = ['f-address', 'f-zip', 'f-county', 'f-owner', 'f-countyvalue', 'f-tax', 'f-insurance', 'f-rent'];
      var cells = ids.map(function (id) { return $(id).value; });
      if (!cells.some(function (c) { return c.trim() !== ''; })) { say('Type at least an address and a value first.', true); return; }
      st.manualCount++;
      st.manualRows.push({ n: st.manualCount, cells: cells });
      ids.forEach(function (id) { $(id).value = ''; });
      say('Property added.'); recompute();
    });
    $('btn-print').addEventListener('click', function () { window.print(); });
    $('btn-pdf').addEventListener('click', function () {
      if (!window.ScoutReport || !(window.jspdf && window.jspdf.jsPDF)) { say('The PDF library did not load, so I cannot make a PDF. Use Print and choose "Save as PDF".', true); return; }
      try { window.ScoutReport.build(reportState()).save('msa-scout-estimate.pdf'); }
      catch (e) { say('Could not make the PDF: ' + e.message + '. Use Print and choose "Save as PDF".', true); }
    });
    Promise.all([loadJSON('zip_county.json'), loadJSON('appeal_rules.json'), loadJSON('insurance_levers.json')])
      .then(function (a) { data.zip = a[0]; data.rules = a[1]; data.levers = a[2]; recompute(); })
      .catch(function (e) { say('Could not load the reference files (' + e.message + '). If you opened this page as a local file, serve the folder with a simple web server.', true); recompute(); });
  }
  document.addEventListener('DOMContentLoaded', init);
})();
