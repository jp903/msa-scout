// SPDX-License-Identifier: AGPL-3.0-only
// UI glue. Your spreadsheet and addresses are never uploaded; the only network use is fetching this site's own static files in data/.
(function () {
  'use strict';
  var S = window.Scout;
  var C = window.ScoutCad;
  var $ = function (id) { return document.getElementById(id); };
  var FIELD_LABELS = {
    address: 'Address', zip: 'ZIP', county: 'County', owner: 'Your estimated value',
    tax: 'Property tax (information only)', insurance: 'Insurance (information only)', rent: 'Rent (information only)'
  };
  // Columns that hold a county-side value are never mapped: they are listed in Step 2 as "Not used".
  var MAP_FIELDS = ['address', 'zip', 'county', 'owner', 'tax', 'insurance', 'rent'];
  var data = { zip: null, rules: null, levers: null, cad: null };
  var st = { rawRows: null, headerIndex: 0, mapping: null, freq: 'none', freqIns: 'none', manualRows: [], manualCount: 0,
    picks: {}, expanded: {}, props: [], results: [], summary: null, focusId: null, sheets: null, sheetIndex: 0,
    cadUser: {}, cadStale: {}, cadShards: {}, cadLoading: {}, cadFailed: {}, ownerPick: null, mapTouched: false,
    fileToken: 0, sheetToken: 0, reading: false, failed: false, ownerConfirm: null, noRows: false };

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
  function localDate() {
    var d = new Date(), p = function (n) { return (n < 10 ? '0' : '') + n; };
    return d.getFullYear() + '-' + p(d.getMonth() + 1) + '-' + p(d.getDate());
  }

  // ---- loading ----
  function resetFreq() {
    st.freq = 'none'; st.freqIns = 'none';
    if ($('freq-select')) $('freq-select').value = 'none';
    if ($('freq-ins-select')) $('freq-ins-select').value = 'none';
  }
  // tax years of the loaded county data (from the county file list)
  function cadYears() {
    var ys = [];
    if (data.cad && data.cad.counties) Object.keys(data.cad.counties).forEach(function (f) { var y = Number(data.cad.counties[f].taxYear); if (y && ys.indexOf(y) < 0) ys.push(y); });
    return ys;
  }
  // choices for the explicit year pickers: the loaded county tax year(s) and the two years before. There is no default and no fallback.
  function yearChoices() {
    var out = [];
    cadYears().forEach(function (y) { [y, y - 1, y - 2].forEach(function (v) { if (out.indexOf(v) < 0) out.push(v); }); });
    return out.sort(function (a, b) { return b - a; });
  }
  function fillYearSelect(sel, keep) {
    if (!sel) return;
    sel.textContent = '';
    sel.appendChild(h('option', { value: '', text: 'Not stated' }));
    yearChoices().forEach(function (y) { sel.appendChild(h('option', { value: String(y), text: String(y) })); });
    sel.value = keep && Array.prototype.some.call(sel.options, function (o) { return o.value === String(keep); }) ? String(keep) : '';
  }

  // ---- the owner-estimate year picker (the only year the user supplies) ----
  // Bound to the owner column index, its header text, the header row, the worksheet and the file. Any change invalidates it, and every
  // such change (remap, header row, worksheet, new file, sample, Clear, failed read) also resets it to "Not stated".
  function ownerBinding() {
    var c = st.mapping && typeof st.mapping.owner === 'number' ? st.mapping.owner : null;
    if (c === null || !st.rawRows) return null;
    var hd = (st.rawRows[st.headerIndex] || [])[c];
    return { col: c, header: String(hd === undefined ? '' : hd), headerRow: st.headerIndex, sheet: st.sheetIndex, file: st.fileToken };
  }
  function sameBinding(a, b) { return !!a && !!b && a.col === b.col && a.header === b.header && a.headerRow === b.headerRow && a.sheet === b.sheet && a.file === b.file; }
  function pickedOwnerYear() { var k = st.ownerPick; return k && sameBinding(k.bind, ownerBinding()) ? k.year : null; }
  // The "this column is my own estimate" tick is bound exactly like the year pick and is reset in the same places.
  function pickedOwnerConfirm() { var k = st.ownerConfirm; return !!(k && sameBinding(k.bind, ownerBinding())); }
  function resetOwnerYear() {
    st.ownerPick = null; st.ownerConfirm = null;
    if ($('owner-year')) $('owner-year').value = '';
    if ($('owner-confirm')) $('owner-confirm').checked = false;
  }
  function ownerHeaderText() {
    var oi = st.mapping && st.mapping.owner;
    return typeof oi === 'number' && st.rawRows ? String((st.rawRows[st.headerIndex] || [])[oi] === undefined ? '' : (st.rawRows[st.headerIndex] || [])[oi]) : '';
  }
  // notes about how the owner-estimate column is read (scale marker, held units); null when there is nothing to say
  function ownerUnitsNote() {
    var m = st.mapping;
    if (!m || typeof m.owner !== 'number') return null;
    var hd = ownerHeaderText().slice(0, 40);
    if (m.ownerHoldReason === 'units') return 'The column "' + hd + '" looks like a per-unit, percentage or non-dollar measure (or names two scales), not a total market value in dollars. Rows from that column are not checked.';
    if (m.ownerScale && m.ownerScale !== 1) return 'Values in the column "' + hd + '" are read as ' + (m.ownerScale === 1000 ? 'thousands' : 'millions') + ' of dollars (marker "' + m.ownerScaleText + '") and multiplied by ' + m.ownerScale.toLocaleString('en-US') + '. If that is wrong, rename the column header in your file.';
    return null;
  }
  function renderOwnerConfirm() {
    var wrap = $('owner-confirm-wrap'), cb = $('owner-confirm'), note = $('owner-units-note');
    if (!wrap) return;
    var m = st.mapping, hasOwner = !!(m && typeof m.owner === 'number');
    var need = hasOwner && m.ownerGeneric && m.ownerHoldReason !== 'units';
    wrap.hidden = !need;
    cb.checked = need && pickedOwnerConfirm();
    var un = ownerUnitsNote();
    note.hidden = !un; note.textContent = un || '';
    if (need && !cb.checked) note.hidden = false, note.textContent = (un ? un + ' ' : '') + 'The column "' + ownerHeaderText().slice(0, 40) + '" does not say it is your own estimate. Rows are not checked until you tick the box above.';
  }
  function renderOwnerYear() {
    var sel = $('owner-year'), note = $('owner-year-note');
    if (!sel) return;
    var m = st.mapping, hasOwner = !!(m && typeof m.owner === 'number');
    fillYearSelect(sel, pickedOwnerYear());
    sel.disabled = false;
    if (!hasOwner) { sel.disabled = true; note.textContent = 'No estimate column is mapped, so there is no estimate year to state.'; return; }
    if (m.ownerYear) {
      if (!Array.prototype.some.call(sel.options, function (o) { return o.value === String(m.ownerYear); })) sel.appendChild(h('option', { value: String(m.ownerYear), text: String(m.ownerYear) }));
      sel.value = String(m.ownerYear); sel.disabled = true;
      note.textContent = 'Year ' + m.ownerYear + ' is read from the estimate column\'s header (it names exactly one year).';
    } else if (m.ownerYearAmbiguous) {
      note.textContent = 'Year not stated: the header is ambiguous (a range, shorthand or two years). Choose the year yourself below; nothing is assumed.';
    } else {
      note.textContent = 'The header has no year. Choose the year yourself; there is no default. A row is flagged only when this year equals the tax year of the county data.';
    }
  }
  function setRows(rows) {
    st.rawRows = rows; st.picks = {}; st.expanded = {}; st.cadUser = {}; st.cadStale = {}; st.mapTouched = false; st.failed = false;
    resetOwnerYear();
    resetFreq();   // tax / insurance units are per worksheet: back to "Not set" on a new file or sheet
    var d = S.detectHeaderRow(rows);
    st.headerIndex = d.index >= 0 ? d.index : 0;
    st.mapping = S.mapColumns(rows[st.headerIndex] || []);
    if (d.index < 0) say('I could not find a header row on my own. Pick the row that holds your column names in Step 2.', true);
    else say('Read ' + Math.max(0, rows.length - d.index - 1) + ' rows below the header. Check the column guesses in Step 2.');
    updateExport();
    buildMapUI(); recompute();
  }

  function sheetRows(wb, name) {
    return window.XLSX.utils.sheet_to_json(wb.Sheets[name], { header: 1, raw: false, defval: '' });
  }
  // Reads every sheet of the in-memory workbook (still local). Default = the sheet with the most mapped header columns.
  // An empty workbook is a failed read (it throws; readFile turns that into the failed-read state).
  function loadWorkbook(wb) {
    var sheets = [];
    wb.SheetNames.forEach(function (name) {
      var rows = sheetRows(wb, name);
      var n = rows.filter(function (r) { return (r || []).some(function (c) { return String(c).trim() !== ''; }); }).length;
      if (n > 0) sheets.push({ name: name, rows: rows, count: n, score: S.detectHeaderRow(rows).score });
    });
    if (!sheets.length) throw new Error('the workbook has no rows');
    var best = 0;
    sheets.forEach(function (s, i) { if (s.score > sheets[best].score || (s.score === sheets[best].score && s.count > sheets[best].count)) best = i; });
    st.sheets = sheets.length > 1 ? sheets : null; st.sheetIndex = best;
    setRows(sheets[best].rows);
  }

  // Exports are off while a file is being read ("Reading file...") and after a failed read, until a successful load.
  function updateExport() {
    // also off whenever there is nothing to report (an empty import, or no properties at all); typed-in rows turn it back on
    var off = !!(st.reading || st.failed || !st.props.length);
    ['btn-pdf', 'btn-print'].forEach(function (id) { if ($(id)) $(id).disabled = off; });
  }
  function setReading(on) {
    st.reading = !!on;
    updateExport();
    if (on) say('Reading file...');
  }
  // Every change of "which file/sheet is current" (new file, sample, Clear) bumps these tokens and ends any pending read.
  function invalidateReads() { st.fileToken++; st.sheetToken++; setReading(false); }

  // Forget everything that came from a file (and the typed-in rows): rows, mapping, results, picks, accepted parcels, the owner-year picker.
  function clearAllState() {
    st.rawRows = null; st.mapping = null; st.manualRows = []; st.picks = {}; st.expanded = {}; st.cadUser = {}; st.cadStale = {}; st.mapTouched = false;
    st.sheets = null; st.sheetIndex = 0; resetOwnerYear(); resetFreq(); invalidateReads();
  }

  // a real .xlsx/.xlsm/.xlsb is a ZIP ("PK\x03\x04", or "PK\x05\x06" for an empty archive); a real .xls is OLE ("D0 CF 11 E0 A1 B1 1A E1")
  function looksLikeSpreadsheet(u8) {
    var has = function (sig) { if (u8.length < sig.length) return false; for (var i = 0; i < sig.length; i++) if (u8[i] !== sig[i]) return false; return true; };
    return has([0x50, 0x4B, 0x03, 0x04]) || has([0x50, 0x4B, 0x05, 0x06]) || has([0xD0, 0xCF, 0x11, 0xE0, 0xA1, 0xB1, 0x1A, 0xE1]);
  }
  function readFile(file) {
    var name = (file.name || '').toLowerCase();
    invalidateReads(); st.sheetIndex = 0;   // a new file: nothing confirmed for the old file carries over, and an older pending read is ignored
    var tok = st.fileToken, live = function () { return tok === st.fileToken; };
    var fail = function (e) {
      if (!live()) return;
      // a failed or aborted read leaves NOTHING from the previous file on screen, and the exports stay off until a read succeeds
      clearAllState(); st.failed = true; updateExport(); buildMapUI(); recompute();
      say('Could not read that file. Nothing from the previous file is shown.' + (e && e.message ? ' (' + e.message + ')' : '') + ' Try the CSV template.', true);
    };
    setReading(true);
    if (/\.csv$/.test(name) || file.type === 'text/csv') {
      var r = new FileReader();
      r.onload = function () { if (!live()) return;
        try {
          var rows = S.parseCSV(r.result);
          if (!rows.some(function (x) { return (x || []).some(function (c) { return String(c).trim() !== ''; }); })) throw new Error('the file has no rows');
          st.sheets = null; setReading(false); setRows(rows);
        } catch (e) { fail(e); }
      };
      r.onerror = fail; r.onabort = fail; r.readAsText(file);
    } else {
      if (!window.XLSX) { fail(new Error('spreadsheet reader not loaded')); return; }
      var r2 = new FileReader();
      r2.onload = function () {
        if (!live()) return;
        try {
          var bytes = new Uint8Array(r2.result);
          if (!looksLikeSpreadsheet(bytes)) throw new Error('this is not a spreadsheet file');   // checked BEFORE SheetJS, which would silently parse plain text
          setReading(false); loadWorkbook(window.XLSX.read(bytes, { type: 'array' }));
        }
        catch (e) { fail(e); }
      };
      r2.onerror = fail; r2.onabort = fail; r2.readAsArrayBuffer(file);
    }
  }

  // ---- mapping UI ----
  function buildMapUI() {
    $('step2').hidden = !st.rawRows;
    $('file-part').hidden = !st.rawRows; $('file-part-2').hidden = !st.rawRows;
    if (!st.rawRows) return;
    var sw = $('sheet-wrap'), ss = $('sheet-select');
    sw.hidden = !(st.sheets && st.sheets.length > 1);
    ss.textContent = '';
    if (!sw.hidden) {
      st.sheets.forEach(function (s, i) { ss.appendChild(h('option', { value: String(i), text: (s.name.length > 28 ? s.name.slice(0, 27) + '…' : s.name) + ' (' + s.count + ' rows)' })); });
      ss.value = String(st.sheetIndex);
    }
    var hr = $('header-row'); hr.textContent = '';
    for (var i = 0; i < Math.min(25, st.rawRows.length); i++) {
      var first = (st.rawRows[i] || []).filter(function (c) { return String(c).trim() !== ''; }).slice(0, 3).join(' | ');
      hr.appendChild(h('option', { value: String(i), text: 'Row ' + (i + 1) + (first ? ': ' + first.slice(0, 40) : ' (blank)') }));
    }
    hr.value = String(st.headerIndex);
    var grid = $('map-grid'); grid.textContent = '';
    var headers = st.rawRows[st.headerIndex] || [];
    MAP_FIELDS.forEach(function (f) {
      var sel = h('select', { id: 'map-' + f }, [h('option', { value: '', text: 'not in my file' })]);
      headers.forEach(function (c, ci) { if (String(c).trim() !== '') sel.appendChild(h('option', { value: String(ci), text: String(c).slice(0, 40) })); });
      sel.value = st.mapping[f] === null ? '' : String(st.mapping[f]);
      sel.addEventListener('change', function () { onMapChange(f, sel.value); });
      grid.appendChild(h('label', { 'for': 'map-' + f }, [FIELD_LABELS[f], sel]));
    });
  }
  function onMapChange(f, v) {
    st.mapping[f] = v === '' ? null : parseInt(v, 10);
    st.mapTouched = true;
    resetOwnerYear();   // any remap resets the estimate-year picker to "Not stated"
    if (f === 'owner') {
      var mo = st.mapping, oi = mo.owner === null ? { year: null, yearAmbiguous: false, scale: 1, scaleText: '', generic: false, holdReason: null } : S.ownerHeaderInfo(st.rawRows[st.headerIndex][mo.owner]);
      mo.ownerYear = oi.year; mo.ownerYearAmbiguous = oi.yearAmbiguous; mo.ownerScale = oi.scale; mo.ownerScaleText = oi.scaleText;
      mo.ownerGeneric = oi.generic; mo.ownerHoldReason = oi.holdReason; mo.ownerHeader = mo.owner === null ? '' : String(st.rawRows[st.headerIndex][mo.owner]);
    }
    // a different tax / insurance column means the old units choice no longer applies: back to "Not set"
    if (f === 'tax') { st.freq = 'none'; if ($('freq-select')) $('freq-select').value = 'none'; }
    if (f === 'insurance') { st.freqIns = 'none'; if ($('freq-ins-select')) $('freq-ins-select').value = 'none'; }
    if (f === 'tax' || f === 'insurance' || f === 'rent') {
      st.mapping.hints[f] = st.mapping[f] === null ? null : S.headerHint(st.rawRows[st.headerIndex][st.mapping[f]]);
    }
    recompute();
  }

  var SRC_WORDS = { selector: 'you chose it', header: 'the header says so', none: 'not set' };
  var UNUSED_NOTE = "Not used. In this version the county value comes only from a county record you accept; a spreadsheet column never supplies it.";
  function freqLine(label, field) {
    if (!st.mapping || st.mapping[field] === null || st.mapping[field] === undefined) return null;
    var name = String((st.rawRows[st.headerIndex] || [])[st.mapping[field]] || '').slice(0, 40);
    var hint = st.mapping.hints && st.mapping.hints[field], sel = field === 'tax' ? st.freq : st.freqIns;
    var state = hint ? 'Header says ' + hint + ' -> selector ignored' : ((sel === 'monthly' || sel === 'annual') ? 'You chose ' + sel : 'Not set');
    return label + ' column "' + name + '": ' + state + '.';
  }
  function renderPreview() {
    var box = $('unit-preview'); box.textContent = '';
    var lines = [];
    if (st.rawRows && st.mapping) {
      var ft = freqLine('Property tax', 'tax'), fi = freqLine('Insurance', 'insurance');
      if (ft) lines.push(ft);
      if (fi) lines.push(fi);
      (st.mapping.unused || []).forEach(function (u) {
        lines.push('Column "' + String(u.header || '').slice(0, 40) + '": ' + UNUSED_NOTE);
      });
      var oi = st.mapping.owner, oh = typeof oi === 'number' ? String((st.rawRows[st.headerIndex] || [])[oi] || '') : '';
      var un = ownerUnitsNote(); if (un) lines.push(un);
      if (typeof oi === 'number' && st.mapping.ownerGeneric && st.mapping.ownerHoldReason !== 'units' && !pickedOwnerConfirm()) lines.push('Column "' + oh.slice(0, 40) + '": not clearly your own estimate; rows are not checked until you tick the confirmation in Step 2.');
      if (st.mapping.ownerYearAmbiguous) lines.push('Column "' + oh.slice(0, 40) + '": ambiguous years (a range, shorthand or two years): year not stated. Choose the year in the picker below; until then rows that depend on it are not flagged (year unknown/mismatch).');
    }
    var rows = st.props.filter(function (p) { return /^f/.test(p.id) && (p.tax !== null || p.insurance !== null); }).slice(0, 3);
    rows.forEach(function (p) {
      var parts = [];
      if (p.tax !== null) parts.push('tax ' + money(p.tax) + ' -> ' + (p.taxAnnual === null ? 'not set (choose monthly or annual)' : money(p.taxAnnual) + '/yr (' + p.taxBasis + '; ' + SRC_WORDS[p.taxSource] + ')') + (p.taxSource !== 'none' && !p.taxUnitsOk ? ' - looks unusual, check the column' : ''));
      if (p.insurance !== null) parts.push('insurance ' + money(p.insurance) + ' -> ' + (p.insuranceAnnual === null ? 'not set' : money(p.insuranceAnnual) + '/yr (' + p.insBasis + '; ' + SRC_WORDS[p.insSource] + ')'));
      lines.push('Row ' + p.rowNum + ': ' + parts.join('; '));
    });
    if (!lines.length) return;
    box.appendChild(h('p', { 'class': 'small', text: 'How the units and columns are read:' }));
    box.appendChild(h('ul', { 'class': 'tight small' }, lines.map(function (t) { return h('li', { text: t }); })));
  }

  // ---- county value lookup (county appraisal files, matched on this device) ----
  function cadMeta(fips) {
    var c = data.cad && data.cad.counties && data.cad.counties[fips];
    if (!c) return null;
    var m = {}; Object.keys(c).forEach(function (k) { m[k] = c[k]; }); m.fips = fips;
    return m;
  }
  function linkTo(href, text, cls) {
    var u = C.safeUrl(href);
    if (!u) return document.createTextNode(text);
    var a = h('a', { href: u, target: '_blank', rel: 'noopener noreferrer', text: text });
    if (cls) a.className = cls;
    return a;
  }
  function countyShort(label) { return String(label || '').replace(/,.*$/, ''); }

  // Only a 5-digit FIPS from the index ever goes into a URL; never an address.
  function loadShard(fips, meta) {
    if (!/^\d{5}$/.test(fips) || st.cadShards[fips] || st.cadLoading[fips] || st.cadFailed[fips]) return;
    st.cadLoading[fips] = true;
    var kb = Math.max(10, Math.round((meta.gzipBytes || meta.bytes || 0) / 10000) * 10);
    say('Loading ' + countyShort(meta.county) + ' appraisal file (' + kb + ' KB)...');
    loadJSON('cad/' + fips + '.json')
      .then(function (j) { st.cadShards[fips] = C.prepareShard(j, meta); })   // throws on a year/FIPS mismatch
      .catch(function () { st.cadFailed[fips] = true; })
      .then(function () {
        delete st.cadLoading[fips];
        recompute();
        if (st.cadFailed[fips]) say('Could not load the ' + countyShort(meta.county) + ' appraisal file. Use the county search link in the property details to look the value up on the county site.', true);
        else if (!Object.keys(st.cadLoading).length && $('msg').textContent.indexOf('Loading ') === 0) say('County appraisal files loaded.');
      });
  }

  function normAddr(s) { return String(s || '').toUpperCase().replace(/\s+/g, ' ').trim(); }
  // A saved pick/rejection only applies to the exact row it was made for.
  function sigOf(p) { return [normAddr(p.address), p.zip || '', normAddr(p.countyName), st.picks[p.id] || ''].join('|'); }

  // The user's confirmed parcel (if any) decides the county; see Scout.resolveCounty.
  function pickedAccepted(p) {
    var cu = st.cadUser[p.id];
    if (!cu || cu.mode !== 'picked' || cu.sig !== sigOf(p)) return null;
    var m = cadMeta(cu.fips);
    return { fips: cu.fips, name: m ? m.county : '' };
  }
  function acceptedOf(p) {
    var c = p.cad;
    if (c && c.candidate && (p.countySource === 'cad' || p.countySource === 'picked')) return { fips: c.candidate.fips, name: c.candidate.county };
    return null;
  }
  // a suggested (not yet accepted) parcel: used ONLY for the jurisdiction check, never for a value
  function suggestedOf(p) {
    var c = p.cad && p.cad.suggestion;
    return c ? { fips: c.fips, name: c.county } : null;
  }

  function withZipReason(m, zcf) {
    if (!m || !zcf || !m.candidates || !m.candidates.length) return m;
    var cands = m.candidates.map(function (c) {
      var k = {}; Object.keys(c).forEach(function (x) { k[x] = c[x]; });
      k.whyList = (c.whyList || []).filter(function (w) { return w !== zcf.text; }).concat([zcf.text]);
      k.why = k.whyList.join('; ');
      if (k.quality === 'exact') k.quality = 'check';
      return k;
    });
    var out = {}; Object.keys(m).forEach(function (x) { out[x] = m[x]; });
    out.candidates = cands;
    if (m.status === 'auto') {
      out.status = 'confirm';
      out.note = 'One account might fit, but it needs your confirmation: ' + cands[0].why + '.';
    }
    return out;
  }

  function cadLookup(p) {
    var rc = S.resolveCounty(p, data.zip, pickedAccepted(p), st.picks[p.id]), fips = rc.fips;
    var info = rc.search.map(function (o) {
      var m = cadMeta(o.fips);
      return { fips: o.fips, name: o.name, pct: o.pct, meta: m, auto: !!(m && m.status === 'auto' && m.file),
        shard: st.cadShards[o.fips] || null, failed: !!st.cadFailed[o.fips] };
    });
    var lk = { counties: info, fips: fips, status: null, match: null, note: '', missing: [], zipConflict: S.zipConflict(p) };
    if (!info.length) { lk.status = 'none'; lk.note = 'This ZIP is missing or not recognized, so I cannot tell which county to look in.'; return lk; }
    var pending = info.filter(function (i) { return i.auto && !i.shard && !i.failed; });
    if (pending.length) { pending.forEach(function (i) { loadShard(i.fips, i.meta); }); lk.status = 'loading'; return lk; }
    // A county whose file failed, is absent or is link-only is missing evidence, not a negative match.
    lk.missing = info.filter(function (i) { return !i.shard; });
    var loaded = info.filter(function (i) { return i.shard; });
    if (!loaded.length) { lk.status = 'link-only'; return lk; }
    // every ZIP county with no loaded county file stays "unchecked", even when the user or the County column pinned another county.
    // A county that has a file but was not searched only because of that pin is not reported (the user chose).
    var searched = {}; info.forEach(function (i) { searched[i.fips] = true; });
    var uncheckedInfo = S.zipCounties(p.zip, data.zip).filter(function (o) {
      if (st.cadShards[o.fips]) return false;
      var m = cadMeta(o.fips);
      return searched[o.fips] || st.cadFailed[o.fips] || !(m && m.status === 'auto' && m.file);
    }).map(function (o) { return { fips: o.fips, name: o.name, failed: !!st.cadFailed[o.fips] }; });
    lk.missing = uncheckedInfo;   // what the row's "could not check" note lists
    var unchecked = uncheckedInfo.map(function (i) { return countyShort(i.name); });
    // The ZIP column is evidence about the same property: use it when the address text has no ZIP of its own.
    var pa = C.parseAddress(p.address);
    if (!pa.zip && /^\d{5}$/.test(p.zip || '')) pa.zip = p.zip;
    lk.match = withZipReason(C.matchAddress(pa, loaded.map(function (i) { return i.shard; }), { unchecked: unchecked }), lk.zipConflict);   // `loaded` already holds only the searched county's file; no countyFips, so a non-empty `unchecked` always blocks an auto match
    lk.status = lk.match.status; lk.note = lk.match.note;
    return lk;
  }

  function setAssessed(p, cand) {
    // Always carry the county's assessed (capped) value when the file has none, even if it equals the market value.
    if (typeof cand.assessed === 'number' && !(p.assessedValue > 0)) { p.assessedValue = cand.assessed; p.assessedSource = 'county file'; }
  }

  // p.countyValue comes ONLY from an ACCEPTED parcel in the county files (lookupCad); nothing in a spreadsheet or on the form supplies it.
  // p.notUsed describes a suggestion or pending parcel whose value exists but is NOT used: {kind:'suggested'|'parcel', value}.
  function applyCad(p) {
    p.countyValue = null; p.notUsed = null;
    lookupCad(p);
  }

  function lookupCad(p) {
    var cu = st.cadUser[p.id], fill = null, src = null;
    if (cu && cu.sig !== sigOf(p)) { delete st.cadUser[p.id]; delete st.expanded[p.id]; cu = null; }
    // a saved pick belongs to the data release it was made on; if the loaded county file is a different release (or the pick has none), ask again
    if (cu && cu.mode === 'picked' && st.cadShards[cu.fips] && !S.pickIsCurrent(cu.release, st.cadShards[cu.fips].meta && st.cadShards[cu.fips].meta.release)) {
      delete st.cadUser[p.id]; st.cadStale[p.id] = true; st.expanded[p.id] = true; cu = null;
    }
    var lk = cadLookup(p);
    p.countySource = 'missing';
    p.cad = { status: lk.status, candidate: null, suggestion: null, source: null, meta: null, lookup: lk, stale: !!st.cadStale[p.id] };
    if (lk.status === 'loading') return;
    if (cu && cu.mode === 'picked') {
      var acct = C.findAccount(st.cadShards[cu.fips], cu.id);
      var pa0 = C.parseAddress(p.address); if (!pa0.zip && /^\d{5}$/.test(p.zip || '')) pa0.zip = p.zip;
      if (acct && C.locConflict(pa0, acct) && !cu.acctConfirmed) { delete st.cadUser[p.id]; cu = null; acct = null; }   // defence in depth: a city+ZIP double conflict is never restored without the typed account number
      if (acct && cu && acct.taxYear === cu.taxYear && acct.asOf === cu.asOf && S.pickIsCurrent(cu.release, acct.release)) { fill = acct; fill.quality = 'picked by you'; fill.why = ''; src = 'picked'; }
      else if (cu) { delete st.cadUser[p.id]; st.cadStale[p.id] = true; p.cad.stale = true; st.expanded[p.id] = true; cu = null; }   // same guard as the release check above: a changed roll/year/as-of or a vanished account asks again, with the notice
    }
    var needsClick = lk.status === 'confirm' || lk.status === 'ambiguous' || lk.status === 'possible';
    if (!fill && (needsClick || lk.status === 'auto') && cu && cu.mode === 'rejected') p.cad.status = 'rejected';
    else if (!fill && lk.status === 'auto') {
      if (cu && cu.mode === 'cleared') { p.cad.status = 'confirm'; p.cad.cleared = true; }
      else if (st.cadStale[p.id]) { p.cad.status = 'confirm'; }   // never suggest again right after a stale pick: ask first
      else {
        // an exact match is a preselected SUGGESTION: shown beside the row, used for nothing until the user accepts it
        var sug = lk.match.candidates[0];
        p.cad.status = 'suggested'; p.cad.suggestion = sug; p.countySource = 'suggested';
        p.notUsed = { kind: 'suggested', value: sug && sug.market > 0 ? sug.market : null };
      }
    }
    if (fill && fill.market > 0) {
      p.countyValue = fill.market; setAssessed(p, fill);
      p.countySource = src; p.cad.source = src; p.cad.candidate = fill; p.cad.meta = fill.meta;
    }
    if (!fill && CONFIRM_STATES[p.cad.status]) p.notUsed = { kind: 'parcel', value: null };
  }

  // Accepting = the same stored state as the "Yes, this is my property" click: picked, bound to the shard release and tax year.
  function acceptCandidate(p, cand, extra) {
    st.cadUser[p.id] = { mode: 'picked', fips: cand.fips, id: cand.id, taxYear: cand.taxYear, asOf: cand.asOf, release: cand.release, sig: sigOf(p), acctConfirmed: !!(extra && extra.acctConfirmed) };
    delete st.cadStale[p.id];
  }

  function renderSources() {
    var box = $('cad-source-list'); box.textContent = '';
    if (!data.cad || !data.cad.counties) { box.appendChild(h('p', { text: 'The county file list could not be loaded, so suggested matches are off, so no property can be checked in this version.' })); return; }
    var all = Object.keys(data.cad.counties).map(cadMeta).sort(function (a, b) { return a.county < b.county ? -1 : 1; });
    var autos = all.filter(function (m) { return m.status === 'auto'; }), links = all.filter(function (m) { return m.status !== 'auto'; });
    box.appendChild(h('p', {}, [h('strong', { text: 'Counties with auto-fill (' + autos.length + ')' })]));
    box.appendChild(h('ul', { 'class': 'tight' }, autos.map(function (m) {
      return h('li', {}, [m.cad + ' (' + m.county + ') - tax year ' + m.taxYear + ', as of ' + m.asOf + ' - ', linkTo(m.sourceUrl, 'source page')]);
    })));
    box.appendChild(h('p', {}, [h('strong', { text: 'Link-only counties (' + links.length + '): no values bundled; you get a link to the county search' })]));
    box.appendChild(h('ul', { 'class': 'tight' }, links.map(function (m) {
      return h('li', {}, [m.cad + ' (' + m.county + ') - ', linkTo(m.searchUrl, 'county property search')]);
    })));
  }

  // ---- compute ----
  var CONFIRM_STATES = { confirm: 1, ambiguous: 1, possible: 1 };
  var COMPARE = 'Compare the account number to your notice.';

  function recompute() {
    var props = [];
    if (st.rawRows) {
      props = props.concat(S.rowsToProperties(st.rawRows.slice(st.headerIndex + 1), st.mapping,
        { frequency: st.freq, insFrequency: st.freqIns, firstRowNum: st.headerIndex + 2, idPrefix: 'f', ownerYear: pickedOwnerYear(), ownerConfirmed: pickedOwnerConfirm() }).properties);
    }
    var fixed = { address: 0, zip: 1, county: 2, owner: 3, tax: 4, insurance: 5, rent: 6, hints: { tax: 'annual', insurance: 'annual', rent: 'monthly' }, ownerYear: null };   // the typed-in form labels say per year
    st.manualRows.forEach(function (row) {
      // a typed-in row keeps the estimate year that was chosen on the form when it was added (Not stated = unknown); the Step 2 picker never re-dates it
      props = props.concat(S.rowsToProperties([row.cells], fixed, { frequency: 'none', insFrequency: 'none', firstRowNum: row.n, idPrefix: 'm', ownerYear: row.ownerYear }).properties);
    });
    props.forEach(applyCad);
    // was the county named by the user (their pick) or by the County column, before any parcel was suggested? (wording only)
    props.forEach(function (p) { var f = S.resolveCounty(p, data.zip, null, st.picks[p.id]).from; p.pinnedCounty = f === 'user' || f === 'file'; });
    st.props = props;
    st.results = props.map(function (p) {
      return S.taxCheck(p, { zipData: data.zip, countyFips: st.picks[p.id], accepted: acceptedOf(p) || suggestedOf(p), cadYear: rowCadYear(p) });
    });
    st.results.forEach(function (r, i) {
      var p = props[i];
      if (r.status === 'needs-county-value') {
        if (p.cad && CONFIRM_STATES[p.cad.status]) {
          r.confirmParcel = true;
          r.statusText = 'Confirm parcel: the county file has a possible match. ' + S.NOT_CONFIRMED + ' Nothing is filled and no gap is computed until you click "Yes, this is my property" in the details below. ' + COMPARE;
        } else {
          r.statusText = 'Not checked: version 1 uses a county value only from a county record you accept, and none is available for this row. Open the county search below to look it up on the county\'s own site; there is no way to type a county value here.';
        }
        if (p.cad && p.cad.stale && r.confirmParcel) r.statusText += ' County data was updated since you chose; please confirm again.';
      }
    });
    st.summary = S.summarize(st.results);
    // pick/confirm prompts open by default
    st.results.forEach(function (r, i) {
      var p = st.props[i];
      if (st.expanded[p.id] !== undefined) return;
      if (r.countyPickNeeded || r.status === 'needs-confirmation' || (p.cad && CONFIRM_STATES[p.cad.status])) st.expanded[p.id] = true;
    });
    window.__scoutState = reportState();
    st.noRows = !!st.rawRows && !st.props.length;
    if (st.noRows) say('No property rows found.', true);
    updateExport();
    renderPreview(); renderOwnerYear(); renderOwnerConfirm();
    render();
  }

  // Tax year of the county value USED for a row: the accepted parcel's shard tax year. Never guessed, never typed.
  function rowCadYear(p) {
    var c = p.cad;
    if (p.countySource === 'picked' && c && c.candidate) return Number(c.candidate.taxYear) || null;
    return null;
  }

  function reportState() {
    return { date: localDate(), freq: st.freq, summary: st.summary,
      items: st.props.map(function (p, i) { return { p: p, r: st.results[i] }; }), rules: data.rules, levers: data.levers };
  }

  // ---- render ----
  // needs-zip = we do NOT KNOW where the property is (no usable ZIP / ZIP not in the Census list / multi-state ZIP with no state); it is not blocked and
  // can proceed once a ZIP is given. needs-confirmation = BLOCKED: we know or are told it is not Texas, or two pieces of evidence conflict.
  var SHORT = {
    'flagged': 'Flag: 5% or more above your estimate - worth a closer look',
    'needs-county-value': 'Not checked: no accepted county record with a market value',
    'confirm-parcel': 'Confirm parcel',
    'needs-owner-estimate': 'Needs your estimated value',
    'needs-confirmation': 'Unconfirmed; not used (not Texas / conflicting ZIP, state, county or parcel)',
    'needs-acceptance': 'Not used: not confirmed',
    'suggested': 'Suggested match not accepted',
    'year-hold': 'Not flagged: year unknown/mismatch',
    'needs-zip': 'Not checked: needs a valid ZIP (and a state, if the ZIP spans several)',
    'needs-zip:no-zip': 'Not checked: needs a valid ZIP (none found for this row)',
    'needs-zip:unknown-zip': 'Not checked: needs a valid ZIP (this ZIP is not in the Census ZIP list)',
    'needs-zip:multi-state': 'Not checked: needs a state (this ZIP spans several states)',
    'owner-hold': 'Not checked: not clearly your own estimate (confirm the column in Step 2)',
    'owner-hold:units': 'Not checked: the estimate column is not a total value in dollars'
  };
  function zipKey(r) { return r.status === 'needs-zip' && r.needsZipKind ? 'needs-zip:' + r.needsZipKind : 'needs-zip'; }
  function ownerHoldKey(r) { return /not clearly your own estimate/.test(r.statusText || '') ? 'owner-hold' : 'owner-hold:units'; }
  var FROM = { file: 'from your County column', user: 'you picked it', only: 'only county for this ZIP', parcel: 'from the matched county record' };

  function render() {
    var sm = st.summary;
    $('sum-read').textContent = sm.read; $('sum-checked').textContent = sm.checked;
    $('sum-flagged').textContent = sm.gapFlagged; $('sum-notchecked').textContent = sm.notChecked;
    var rc = {};
    st.results.forEach(function (r) {
      if (r.status === 'flagged' || r.status === 'no-gap') return;
      var k = r.blocked ? 'needs-confirmation' : (r.pendingKind === 'suggested' ? 'suggested' : (r.confirmParcel ? 'confirm-parcel' : (r.ownerHold ? ownerHoldKey(r) : (r.status === 'needs-zip' ? zipKey(r) : r.status))));
      rc[k] = (rc[k] || 0) + 1;
    });
    var reasons = Object.keys(rc).map(function (k) { return rc[k] + ' x ' + (SHORT[k] || k).toLowerCase(); });
    $('sum-reasons').textContent = reasons.length ? 'Not checked, or held: ' + reasons.join('; ') + '.' : '';
    $('sum-total').textContent = S.summaryLine(sm);
    $('sum-year').textContent = sm.yearHold ? sm.yearHold + ' row' + (sm.yearHold === 1 ? '' : 's') + ' not flagged: the tax year of your estimate is unknown or different from the county data\'s tax year. Choose the estimate year in Step 2 (or on the typed-in form).' : '';
    var cnt = { picked: 0, suggested: 0, missing: 0 };
    st.props.forEach(function (p) { var k = p.countySource === 'picked' ? 'picked' : (p.countySource === 'suggested' ? 'suggested' : 'missing'); cnt[k]++; });
    $('sum-county').textContent = sm.read ? 'County values: ' + cnt.picked + ' from county records you accepted, ' + cnt.suggested + ' suggested matches (not used until accepted), ' + cnt.missing + ' with no county value' : '';
    $('empty-note').hidden = sm.read > 0;
    $('empty-note').textContent = st.noRows ? 'No property rows found.' : 'No properties yet. Load a file, load the sample data, or type one in.';
    var body = $('results-body'); body.textContent = '';
    st.props.forEach(function (p, i) { renderRow(body, p, st.results[i]); });
    renderCuts();
    if (st.focusId) { var f = document.querySelector('select.county-pick[data-id="' + st.focusId + '"]'); if (f) f.focus(); st.focusId = null; }
  }

  function statusLabel(r) {
    if (r.blocked) return SHORT['needs-confirmation'];
    if (r.addressIncomplete) return 'Address needs confirmation: not a complete street address';
    if (r.pendingKind === 'suggested') return 'Suggested match. ' + S.NOT_CONFIRMED;
    if (r.confirmParcel) return SHORT['confirm-parcel'] + '. ' + S.NOT_CONFIRMED;
    if (r.status === 'year-hold') return SHORT['year-hold'] + ' (' + r.yearHold + ')';
    if (r.status === 'needs-zip') return SHORT[zipKey(r)] || SHORT['needs-zip'];
    if (r.ownerHold) return SHORT[ownerHoldKey(r)];
    if (r.status === 'no-gap') return 'Below the 5% review level (' + r.relText + ')';
    return SHORT[r.status] || r.status;
  }

  // per-row "Accept" for a suggested match (not offered on a row blocked by a jurisdiction conflict or an incomplete address)
  function acceptButton(p, r) {
    if (!(p.cad && p.cad.status === 'suggested' && p.cad.suggestion) || r.blocked || r.status !== 'needs-acceptance') return null;
    var b = h('button', { type: 'button', 'class': 'accept-row noprint', 'aria-label': 'Accept suggested match for ' + (p.address || 'this property'), text: 'Accept' });
    b.addEventListener('click', function () { acceptCandidate(p, p.cad.suggestion); st.expanded[p.id] = false; recompute(); });
    return h('div', { 'class': 'accept-wrap' }, [b, h('span', { 'class': 'small compare-note', text: ' ' + COMPARE })]);
  }

  function renderRow(body, p, r) {
    var cls = r.status === 'flagged' ? 'st-flagged' : (r.status === 'no-gap' ? 'st-no-gap' : 'st-need');
    var mark = r.status === 'flagged' ? '⚑ ' : (r.status === 'no-gap' ? '✓ ' : '? ');
    var open = !!st.expanded[p.id];
    var countyCell = h('td', { 'data-label': 'County' });
    var cname = r.countyName || '';
    if (cname) { countyCell.appendChild(document.createTextNode(cname)); countyCell.appendChild(h('div', { 'class': 'small', text: FROM[r.countyFrom] || '' })); }
    else if (r.countyPickNeeded) {
      countyCell.appendChild(h('div', { 'class': 'prompt', text: 'County not chosen' }));
      var lo = r.countyLikely ? r.countyOptions.filter(function (x) { return x.fips === r.countyLikely; })[0] : null;
      countyCell.appendChild(h('div', { 'class': 'small', text: (lo ? 'Most likely ' + countyShort(lo.name) + ' (' + lo.pct + '% of this ZIP), shown as a label only. ' : '') + 'Every county listed for this ZIP is searched.' }));
      var b = h('button', { type: 'button', 'class': 'link noprint', text: 'Pick county' });
      b.addEventListener('click', function () { st.expanded[p.id] = true; st.focusId = p.id; render(); });
      countyCell.appendChild(b);
    } else countyCell.appendChild(document.createTextNode(p.countyName || '-'));
    var tog = h('button', { type: 'button', 'class': 'link noprint', 'aria-expanded': open ? 'true' : 'false', text: open ? 'Hide' : 'Show' });
    tog.addEventListener('click', function () { st.expanded[p.id] = !st.expanded[p.id]; render(); });
    var cadCand = p.cad && (p.cad.candidate || p.cad.suggestion || ((p.cad.status === 'no-value') && p.cad.lookup && p.cad.lookup.match ? p.cad.lookup.match.candidates[0] : null));
    var nu = p.notUsed, shown = p.countyValue !== null ? p.countyValue : (nu && nu.value > 0 ? nu.value : null);
    var valueCell = h('td', { 'class': 'num', 'data-label': 'County value', text: shown === null ? '-' : money(shown) });
    var badge = r.confirmParcel ? 'Confirm parcel' : sourceBadge(p);
    if (badge) valueCell.appendChild(h('span', { 'class': 'cad-badge', text: badge }));
    if (r.blocked) valueCell.appendChild(h('span', { 'class': 'cad-badge unconfirmed', text: S.UNCONFIRMED }));
    else if (nu) {
      if (nu.kind === 'suggested' && p.cad.suggestion) {
        var sg = p.cad.suggestion;
        valueCell.appendChild(h('span', { 'class': 'cad-badge suggested-badge', text: 'Suggested, not used until you accept: account #' + sg.id + ', ' + countyShort(sg.county) + ', tax year ' + sg.taxYear }));
      }
      if (nu.kind === 'suggested' && p.cad.suggestion && p.pinnedCounty) {
        valueCell.appendChild(h('span', { 'class': 'cad-badge pinned-note', text: 'Matched within the selected county' }));
      }
      valueCell.appendChild(h('span', { 'class': 'cad-badge not-used', text: S.NOT_CONFIRMED.replace(/\.$/, '') }));
    }
    var tr = h('tr', { 'class': 'prop-row', 'data-status': r.status, 'data-gap': (r.gap === null || r.status === 'year-hold' || r.ownerHold || r.blocked) ? '' : String(r.gap), 'data-address': p.address,
      'data-county-source': p.countySource || 'missing', 'data-cad-id': cadCand ? String(cadCand.id) : '', 'data-cad-status': p.cad ? p.cad.status : '',
      'data-confirm': r.confirmParcel ? '1' : '', 'data-blocked': r.blocked ? '1' : '' }, [
      h('td', { 'data-label': 'Address', text: p.address || '(no address)' }),
      countyCell,
      h('td', { 'class': 'num', 'data-label': 'Your estimate', text: p.ownerValue === null ? '-' : money(p.ownerValue) }),
      valueCell,
      h('td', { 'class': 'num', 'data-label': 'Gap', text: (r.status === 'year-hold' || r.ownerHold || r.blocked) ? 'held' : (r.gapText || '-') }),
      h('td', { 'data-label': 'Status' }, [h('span', { 'class': 'st ' + cls, text: mark + statusLabel(r) }), acceptButton(p, r)]),
      h('td', { 'data-label': 'Details' }, [tog])
    ]);
    body.appendChild(tr);
    // detail row is always in the DOM; "closed" hides it
    var d = h('div', {}, [h('p', { text: r.statusText })]);
    if (r.blocked) {
      d.appendChild(h('p', { 'class': 'cad-note unconfirmed', text: S.UNCONFIRMED + ': county value ' + (p.countyValue === null ? '-' : money(p.countyValue)) + ' and your estimate ' + (p.ownerValue === null ? '-' : money(p.ownerValue)) + ' are shown as they came in, but no gap, flag or appeal steps are computed from them.' }));
    }
    if (p.ownerScaleNote) d.appendChild(h('p', { 'class': 'small owner-scale-note', text: p.ownerScaleNote }));
    if (r.gap !== null || r.blocked || r.status === 'year-hold') {
      d.appendChild(h('p', { 'class': 'small owner-year-line', text: 'Year of your estimate: ' + (p.ownerYear || 'not stated') + '. County value year: ' + (r.cadYear || 'not stated') + '.' }));
      if (r.yearHold) d.appendChild(h('p', { 'class': 'cad-note year-hold', text: 'Not flagged: year unknown/mismatch (' + r.yearHold + '). Choose the year of your estimate in Step 2 (file rows) or on the typed-in form (typed-in rows; add the row again to change it).' }));
    }
    if (r.countyOptions.length > 1 && (r.countyFrom === 'parcel' || r.countyFrom === 'file')) {
      d.appendChild(h('p', { 'class': 'small', text: r.countyFrom === 'parcel'
        ? 'County for this row comes from the matched county record (' + r.countyName + '), not from the ZIP. This ZIP also lists: ' + r.countyOptions.map(function (o) { return countyShort(o.name) + ' ' + o.pct + '%'; }).join(', ') + '.'
        : 'County for this row comes from your County column (' + r.countyName + '). This ZIP lists: ' + r.countyOptions.map(function (o) { return countyShort(o.name) + ' ' + o.pct + '%'; }).join(', ') + '.' }));
    } else if (r.countyOptions.length > 1) {
      var sel = h('select', { 'class': 'county-pick', 'data-id': p.id, 'aria-label': 'County for ' + (p.address || 'this property') },
        [h('option', { value: '', text: '- pick county -' })]);
      r.countyOptions.forEach(function (o) { sel.appendChild(h('option', { value: o.fips, text: o.name + ' - ' + o.pct + '%' })); });
      sel.value = r.countyFips || '';
      sel.addEventListener('change', function () {
        if (sel.value) st.picks[p.id] = sel.value; else delete st.picks[p.id];
        st.focusId = p.id; recompute();   // saved picks/overrides carry the pinned county in their signature, so stale ones drop
      });
      d.appendChild(h('p', {}, [h('strong', { text: 'This ZIP spans several counties (share of land area). ' }), sel]));
      d.appendChild(h('p', { 'class': 'small', text: 'The selected county determines which appraisal roll is searched; confirm the account number before using the result.' }));
    }
    var cb = cadBlock(p); if (cb) d.appendChild(cb);
    if (r.level && r.level !== 'gap-below-5pct' && r.state) {
      var a = S.appealInfo(r.state, data.rules);
      if (a.launch) {
        if (a.comparison) d.appendChild(h('p', { 'class': 'small', text: a.comparison }));
        if (a.grounds) d.appendChild(h('p', { 'class': 'small', text: a.grounds }));
        if (a.evidenceNote) d.appendChild(h('p', { 'class': 'cad-note', text: a.evidenceNote }));
        d.appendChild(h('p', { 'class': 'small', text: 'Deadline: ' + a.deadlineRule }));
      } else d.appendChild(h('p', { 'class': 'small', text: a.notIncluded + ' The 5% flag above is all this version shows for ' + r.state + '.' }));
    }
    if (r.steps.length) d.appendChild(h('ul', { 'class': 'tight' }, r.steps.map(function (s) { return h('li', { text: s }); })));
    if (p.basisNote.length) d.appendChild(h('ul', { 'class': 'tight small' }, p.basisNote.map(function (s) { return h('li', { text: s }); })));
    if (p.insurance !== null) d.appendChild(h('p', { 'class': 'small', text: (p.insuranceAnnual !== null ? 'Insurance read as ' + money(p.insuranceAnnual) + ' per year.' : 'Insurance units not set (choose monthly or annual in Step 2).') + ' Rent' + (p.rentMonthly === null ? ' not given.' : ' read as ' + money(p.rentMonthly) + ' per month (not used in any calculation).') }));
    body.appendChild(h('tr', { 'class': 'detail-row' + (open ? '' : ' closed'), 'data-for': p.id }, [h('td', { colspan: '7' }, [d])]));
  }

  // ---- county value details (source badge, matched account, candidates, fallback) ----
  function sourceBadge(p) {
    var c = p.cad;
    if (!c || !c.source) return '';
    var lab = c.candidate ? C.rollShort(c.candidate) : '';
    if (c.source === 'picked') return 'from ' + lab + ' - accepted by you';
    return '';
  }

  function copyAddress(text) {
    var fail = function () { say('Could not copy automatically. Select the address in the table and copy it yourself.', true); };
    if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(text).then(function () { say('Address copied. Paste it into the county search box.'); }, fail);
    else fail();
  }

  function dlist(pairs) {
    var d = h('dl', {});
    pairs.forEach(function (pr) { d.appendChild(h('dt', { text: pr[0] })); d.appendChild(h('dd', {}, [].concat(pr[1]))); });
    return d;
  }

  function missingNote(lk) {
    if (!lk || !lk.missing || !lk.missing.length) return null;
    return h('p', { 'class': 'cad-note cad-unchecked', text: lk.missing.map(function (i) {
      return 'Could not check ' + countyShort(i.name) + (i.failed ? ' (its county file failed to load)' : ' (no county file is bundled for it; use its county search link)') + '.';
    }).join(' ') });
  }

  function filledBox(p) {
    var c = p.cad, cand = c.candidate;
    var q = 'accepted by you';
    var rec = C.cadRecordLink(cand.meta, cand.id, cand.taxYear);
    var box = h('div', { 'class': 'cad-box' }, [h('strong', { text: 'County value from ' + C.rollShort(cand) + ' (accepted by you)' })]);
    box.appendChild(h('p', { 'class': 'small', text: C.rollText(cand) + '.' }));
    var pairs = [['County appraisal district', cand.cad], ['Tax year', String(cand.taxYear)], ['Roll stage / as of', (cand.rollStage || 'not stated') + (cand.asOf ? ', as of ' + cand.asOf : '')],
      ['Value basis', cand.valueBasis || 'not stated'], ['Market value on record', money(cand.market)]];
    if (typeof cand.assessed === 'number') pairs.push(['Assessed value on record', money(cand.assessed)]);
    pairs.push(['Account id', [rec ? linkTo(rec, '#' + cand.id, 'cad-record-link') : '#' + cand.id]]);
    pairs.push(['Address on record', cand.situs]);
    pairs.push(['Match', q]);
    pairs.push(['Source file', [linkTo(cand.sourceUrl, cand.source || 'source page'), cand.asOf ? ' (as of ' + cand.asOf + ')' : '']]);
    box.appendChild(dlist(pairs));
    var clr = h('button', { type: 'button', 'class': 'cad-clear alt noprint', text: 'Clear my acceptance' });
    clr.addEventListener('click', function () { delete st.cadUser[p.id]; st.expanded[p.id] = true; recompute(); });
    box.appendChild(h('p', { 'class': 'noprint' }, [clr]));
    return box;
  }

  function compareTable(p, cand) {
    var pa = C.parseAddress(p.address || ''), rec = C.cadRecordLink(cand.meta, cand.id, cand.taxYear);
    var rows = [
      ['Address', p.address || '(no address)', cand.situs],
      ['ZIP', p.zip || pa.zip || '-', cand.zip || '-'],
      ['City', pa.city || '-', cand.city || '-'],
      ['Unit', pa.unit || '-', cand.unit || '-'],
      ['Account id', '-', rec ? linkTo(rec, '#' + cand.id, 'cad-record-link') : '#' + cand.id],
      ['County + CAD', p.countyName || '-', countyShort(cand.county) + ' - ' + cand.cad],
      ['Tax year / roll stage / as of', '-', cand.taxYear + ' ' + (cand.rollStage || 'roll') + (cand.asOf ? ', as of ' + cand.asOf : '')],
      ['County market value', '-', cand.market === null ? 'not published' : money(cand.market)],
      ['Assessed value', '-', typeof cand.assessed === 'number' ? money(cand.assessed) : 'not published']
    ];
    var t = h('table', { 'class': 'cad-compare' }, [
      h('thead', {}, [h('tr', {}, [h('th', { text: '' }), h('th', { text: 'You entered' }), h('th', { text: 'County record' })])]),
      h('tbody', {}, rows.map(function (r) { return h('tr', {}, [h('th', { scope: 'row', text: r[0] }), h('td', { text: r[1] }), h('td', {}, [].concat(r[2]))]); }))
    ]);
    return h('div', { 'class': 'wrap' }, [t]);
  }

  function confirmPanel(p, c, lk) {
    var m = lk.match, cands = m ? m.candidates : [], box = h('div', { 'class': 'cad-box cad-confirm' });
    if (c.stale) box.appendChild(h('p', { 'class': 'cad-note cad-stale', text: 'County data was updated since you chose; please confirm again.' }));
    var sugg = c.status === 'suggested';
    box.appendChild(h('p', { 'class': 'cad-note', text: sugg ? 'Exact match found: same street, number, unit and city or ZIP. It is only a suggestion. ' + S.NOT_CONFIRMED + ' Nothing is filled and no gap is computed until you accept it.'
      : (c.cleared ? 'Cleared. Nothing is filled until you confirm a parcel or enter a value.' : (m ? m.note : '')) }));
    cands.forEach(function (cand) {
      var one = h('div', { 'class': 'cad-cand' });
      one.appendChild(compareTable(p, cand));
      var reasons = cand.whyList && cand.whyList.length ? cand.whyList : (cand.why ? [cand.why] : []);
      if (reasons.length) one.appendChild(h('ul', { 'class': 'tight small cad-why' }, reasons.map(function (w) { return h('li', { text: w }); })));
      if (cand.market === null) one.appendChild(h('p', { 'class': 'small', text: 'Not usable: the county file publishes no value for account #' + cand.id + '.' }));
      else if (cand.locConflict) {
        // the city AND the ZIP on this record both differ from the row: no one-click accept; the account number from the notice must be typed
        var iid = 'acct-' + p.id + '-' + String(cand.id).replace(/[^A-Za-z0-9_-]/g, '_');
        one.appendChild(h('p', { 'class': 'cad-note loc-conflict', text: 'Warning: the city and the ZIP on this county record both differ from your row. Only continue if the account number on your notice is exactly #' + cand.id + '.' }));
        var inp = h('input', { type: 'text', id: iid, 'class': 'acct-input', autocomplete: 'off' });
        var cbtn = h('button', { type: 'button', 'class': 'cad-acct-confirm', text: 'Confirm this account' });
        cbtn.disabled = true;
        inp.addEventListener('input', function () { cbtn.disabled = inp.value.trim() !== String(cand.id); });
        cbtn.addEventListener('click', function () { if (inp.value.trim() !== String(cand.id)) return; acceptCandidate(p, cand, { acctConfirmed: true }); st.expanded[p.id] = true; recompute(); });
        one.appendChild(h('p', {}, [h('label', { 'for': iid, text: 'Type the account number from your notice ' }), inp, ' ', cbtn]));
      } else {
        var label = 'Yes, this is my property - ' + cand.situs + ', account #' + cand.id + ', ' + money(cand.market) + ' (' + cand.taxYear + ')';
        var b = h('button', { type: 'button', 'class': 'cad-candidate', text: label });
        b.addEventListener('click', function () { acceptCandidate(p, cand); st.expanded[p.id] = true; recompute(); });
        one.appendChild(b);
      }
      box.appendChild(one);
    });
    box.appendChild(h('p', { 'class': 'small compare-note', text: COMPARE }));
    var none = h('button', { type: 'button', 'class': 'cad-none alt', text: 'None of these' });
    none.addEventListener('click', function () { st.cadUser[p.id] = { mode: 'rejected', sig: sigOf(p) }; delete st.cadStale[p.id]; st.expanded[p.id] = true; recompute(); });
    box.appendChild(h('p', { 'class': 'noprint' }, [none]));
    return box;
  }

  function fallbackBoxes(p, lk, acct) {
    var list = lk && lk.counties.length ? lk.counties : [null], wrap = h('div', {});
    list.forEach(function (info) {
      var meta = info && info.meta, fips = info ? info.fips : 'none';
      var box = h('div', { 'class': 'cad-fallback noprint', 'data-fips': fips }, [h('strong', { text: info ? info.name : 'County not identified' })]);
      var sl = meta ? C.cadSearchLink(meta) : null;
      if (sl) box.appendChild(h('p', {}, [linkTo(sl, 'Open ' + meta.cad + ' property search (the county\'s own site)', 'cad-search-link')]));
      else box.appendChild(h('p', { 'class': 'small', text: 'No county search link is on file for this county. Look the value up on your appraisal notice or your county appraisal district website.' }));
      if (acct && info && String(acct.fips) === String(info.fips)) {
        var rec = C.cadRecordLink(acct.meta, acct.id, acct.taxYear);
        box.appendChild(h('p', { 'class': 'small' }, ['The county file lists this address as account #' + acct.id + ' (' + acct.situs + ') but publishes no value. ',
          rec ? linkTo(rec, 'Open the account record', 'cad-record-link') : 'Search for that account id on the county site.']));
      }
      var copy = h('button', { type: 'button', 'class': 'cad-copy alt', id: 'cad-copy-' + p.id + '-' + fips, text: 'Copy address' });
      copy.addEventListener('click', function () { copyAddress(p.address || ''); });
      box.appendChild(h('p', {}, [copy, h('span', { 'class': 'small', text: ' The link does not carry your address. If you paste it into the county site, that site receives it.' })]));
      wrap.appendChild(box);
    });
    return wrap;
  }

  var V1_NOTE = 'Version 1 cannot check this property: it uses a county market value only from a county record you accept, and there is no way to type or paste a value here. The county search link below goes to the county\'s own site.';
  function cadBlock(p) {
    var c = p.cad;
    if (!c) return null;
    var box = h('div', { 'class': 'cad-detail' }), lk = c.lookup;
    if (c.status === 'loading') { box.appendChild(h('p', { 'class': 'small', text: 'Checking the county appraisal file...' })); return box; }
    if (c.candidate) {
      box.appendChild(filledBox(p));
      var mn = missingNote(lk); if (mn) box.appendChild(mn); return box;
    }
    var mn2 = missingNote(lk); if (mn2) box.appendChild(mn2);
    var m = lk && lk.match;
    if (CONFIRM_STATES[c.status] || c.status === 'suggested') {
      box.appendChild(confirmPanel(p, c, lk));
      box.appendChild(fallbackBoxes(p, lk, null));
      return box;
    }
    if (c.status === 'rejected') {
      box.appendChild(h('p', { 'class': 'cad-note', text: 'You said none of the county records is your property. Nothing is filled. ' + V1_NOTE }));
      var again = h('button', { type: 'button', 'class': 'cad-review alt noprint', text: 'Review the candidates again' });
      again.addEventListener('click', function () { delete st.cadUser[p.id]; st.expanded[p.id] = true; recompute(); });
      box.appendChild(h('p', {}, [again]));
      box.appendChild(fallbackBoxes(p, lk, null));
      return box;
    }
    var failed = lk && lk.counties.some(function (i) { return i.failed; });
    var text = c.status === 'no-value' ? (m ? m.note : '')
      : c.status === 'link-only' ? (failed ? 'The county appraisal file could not be loaded.' : "This county's appraisal file is not bundled with this page.")
        : (lk && lk.note) || (m && m.note) || '';
    box.appendChild(h('p', { 'class': 'cad-note v1-note', text: (text ? text + ' ' : '') + V1_NOTE }));
    box.appendChild(fallbackBoxes(p, lk, c.status === 'no-value' && m ? m.candidates[0] : null));
    return box;
  }

  function renderCuts() {
    var box = $('cuts-tax'); box.textContent = '';
    var flagged = [];
    st.results.forEach(function (r, i) { if (r.level === 'gap-5pct-or-more' || r.level === 'gap-10pct-or-more') flagged.push({ p: st.props[i], r: r }); });
    if (!st.summary.read) { box.appendChild(h('p', { text: 'Add properties above to see property-tax flags.' })); }
    else if (!flagged.length) {
      box.appendChild(h('p', { text: S.summaryLine(st.summary) }));
    } else {
      box.appendChild(h('h3', { text: 'Property tax: properties 5% or more above your estimate' }));
      if (st.summary.read > st.summary.flagged + st.summary.noGap) box.appendChild(h('p', { 'class': 'small', text: S.summaryLine(st.summary) }));
      var byState = {};
      flagged.forEach(function (f) {
        box.appendChild(h('p', {}, [h('strong', { text: f.p.address || '(no address)' }), ' - county value ' + f.r.gapText + ' above your estimate.']));
        if (f.r.state) byState[f.r.state] = true;
      });
      Object.keys(byState).forEach(function (s) {
        var a = S.appealInfo(s, data.rules), kids;
        if (!a.launch) kids = [h('strong', { text: s }), h('p', { text: a.notIncluded })];
        else {
          kids = [h('strong', { text: (a.name || s) + ' - where and how to raise it' }),
            h('p', { text: 'Appeal body: ' + a.appealBody }), h('p', { text: 'First step: ' + a.firstStep })];
          if (a.comparison) kids.push(h('p', { 'class': 'small', text: a.comparison }));
          if (a.grounds) kids.push(h('p', { text: a.grounds }));
          if (a.evidenceNote) kids.push(h('p', { 'class': 'cad-note', text: a.evidenceNote }));
          kids.push(h('p', { text: 'Deadline rule: ' + a.deadlineRule }));
        }
        box.appendChild(h('div', { 'class': 'lever' }, kids));
      });
    }
    var ins = $('cuts-ins'); ins.textContent = '';
    if (!data.levers) { ins.appendChild(h('p', { text: 'The insurance checklist could not be loaded.' })); return; }
    data.levers.forEach(function (l) {
      ins.appendChild(h('div', { 'class': 'lever' }, [
        h('strong', { text: l.action }), h('p', { text: l.why }),
        h('p', { 'class': 'small', text: 'Effort: ' + l.effort + '. When: ' + l.timing }),
        h('ul', { 'class': 'tight small' }, (l.caveats || []).map(function (c) { return h('li', { text: c }); })),
        h('p', { 'class': 'small' }, ['Source: ', linkTo(l.sourceUrl, l.sourceName), ' (retrieved ' + l.retrievedDate + ')'])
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
    // the input is emptied after the File object is taken, so choosing the same file again (for example after fixing it) fires a new change event
    $('file-input').addEventListener('change', function (e) { var f = e.target.files[0]; if (f) { readFile(f); e.target.value = ''; } });
    var drop = $('drop');
    ['dragover', 'dragenter'].forEach(function (ev) { drop.addEventListener(ev, function (e) { e.preventDefault(); drop.classList.add('over'); }); });
    ['dragleave', 'drop'].forEach(function (ev) { drop.addEventListener(ev, function (e) { e.preventDefault(); drop.classList.remove('over'); }); });
    drop.addEventListener('drop', function (e) { var f = e.dataTransfer && e.dataTransfer.files[0]; if (f) readFile(f); });
    $('btn-template').addEventListener('click', function () { download('msa-scout-template.csv', S.toCSVTemplate(), 'text/csv;charset=utf-8'); });
    $('btn-sample').addEventListener('click', function () {
      st.sheets = null; invalidateReads(); st.sheetIndex = 0;
      setRows(S.SAMPLE_ROWS.map(function (r) { return r.slice(); }));
      say('Sample data loaded (invented addresses and numbers). In this version a county value comes only from a county record you accept, so sample rows show as not checked until a record is accepted; no year is filled in for you.');
    });
    $('btn-clear').addEventListener('click', function () {
      clearAllState(); st.failed = false; updateExport();
      $('file-input').value = ''; say(''); buildMapUI(); recompute();
    });
    $('header-row').addEventListener('change', function (e) {
      st.headerIndex = parseInt(e.target.value, 10); st.mapping = S.mapColumns(st.rawRows[st.headerIndex] || []); st.mapTouched = false;
      resetOwnerYear();   // a different header row is a different set of columns: the estimate year goes back to "Not stated"
      resetFreq();        // ... and so do the units: back to "Not set"
      buildMapUI(); recompute();
    });
    $('sheet-select').addEventListener('change', function (e) {
      // applied on the next tick under a token: a newer sheet change, a new file, the sample or Clear makes this one stale and it is ignored
      var i = parseInt(e.target.value, 10), tok = ++st.sheetToken, ft = st.fileToken, sheets = st.sheets;
      setTimeout(function () {
        if (tok !== st.sheetToken || ft !== st.fileToken || st.sheets !== sheets || !sheets || !sheets[i]) return;
        st.sheetIndex = i; setRows(sheets[i].rows);
      }, 0);
    });
    // the estimate-year picker commits on change only (it is a select; there is no text year field)
    $('owner-year').addEventListener('change', function (e) {
      var v = e.target.value, y = /^(19|20)\d\d$/.test(v) ? parseInt(v, 10) : null;
      var b = ownerBinding();
      st.ownerPick = y && b ? { year: y, bind: b } : null;
      recompute();
    });
    $('owner-confirm').addEventListener('change', function (e) {
      var b = ownerBinding();
      st.ownerConfirm = e.target.checked && b ? { bind: b } : null;
      recompute();
    });
    $('freq-select').addEventListener('change', function (e) { st.freq = e.target.value; recompute(); });
    $('freq-ins-select').addEventListener('change', function (e) { st.freqIns = e.target.value; recompute(); });
    $('btn-add').addEventListener('click', function () {
      var ids = ['f-address', 'f-zip', 'f-county', 'f-owner', 'f-tax', 'f-insurance', 'f-rent'];
      var cells = ids.map(function (id) { return $(id).value; });
      if (!cells.some(function (c) { return c.trim() !== ''; })) { say('Type at least an address and your estimated value first.', true); return; }
      st.manualCount++;
      // the estimate year is stamped now, from this row's own select (default Not stated); it is never taken from the Step 2 picker
      var yv = $('f-owner-year').value, yy = /^(19|20)\d\d$/.test(yv) ? parseInt(yv, 10) : null;
      st.manualRows.push({ n: st.manualCount, cells: cells, ownerYear: yy });
      st.failed = false; updateExport();
      ids.forEach(function (id) { $(id).value = ''; }); $('f-owner-year').value = '';
      say('Property added.'); recompute();
    });
    fillYearSelect($('f-owner-year'), null);
    $('btn-print').addEventListener('click', function () { if (st.reading) return; if (st.failed) return; window.print(); });
    $('btn-pdf').addEventListener('click', function () {
      if (st.reading) return;
      if (st.failed) return;
      if (!window.ScoutReport || !(window.jspdf && window.jspdf.jsPDF)) { say('The PDF library did not load, so I cannot make a PDF. Use Print and choose "Save as PDF".', true); return; }
      try { window.ScoutReport.build(reportState()).save('msa-scout-estimate.pdf'); }
      catch (e) { say('Could not make the PDF: ' + e.message + '. Use Print and choose "Save as PDF".', true); }
    });
    Promise.all([loadJSON('zip_county.json'), loadJSON('appeal_rules.json'), loadJSON('insurance_levers.json'),
      loadJSON('cad/index.json').catch(function () { return null; })])
      .then(function (a) { data.zip = a[0]; data.rules = a[1]; data.levers = a[2]; data.cad = a[3]; renderSources();
        fillYearSelect($('f-owner-year'), null);   // the typed-in form's estimate-year choices (no default)
        recompute(); })
      .catch(function (e) { say('Could not load the reference files (' + e.message + '). If you opened this page as a local file, serve the folder with a simple web server.', true); recompute(); });
  }
  document.addEventListener('DOMContentLoaded', init);
})();
