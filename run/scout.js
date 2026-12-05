// SPDX-License-Identifier: AGPL-3.0-only
// MSA Scout "Run it yourself" - pure logic. No DOM, no network.
// Property-tax rules ported from the engine: gap on the market basis, 5% / 10% flag levels.
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.Scout = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  // ---- labeled assumptions (not data) ----
  var FLAG_5 = 0.05;            // assumption: "worth raising" level, not a legal standard
  var FLAG_10 = 0.10;
  var EPS = 1e-9;               // float noise only
  var TAX_MONTHLY_BELOW = 0.0025;   // auto-detect: tax is monthly if value < 0.25% of owner value
  var TAX_UNSURE_UPTO = 0.0035;     // 0.25%-0.35%: annual, but the guess is uncertain
  var INS_MONTHLY_BELOW = 0.0015;   // auto-detect: insurance is monthly if value < 0.15% of owner value

  var FIELDS = ['address', 'zip', 'county', 'owner', 'county_value', 'assessed', 'tax', 'insurance', 'rent'];
  var CONFIRM_LINE = 'Deadlines vary - confirm on your official notice.';

  // ---- numbers / text ----
  function parseNumber(v) {
    if (typeof v === 'number') return isFinite(v) ? v : null;
    if (v === null || v === undefined) return null;
    var s = String(v).trim();
    if (s === '' || /^(-|--|n\/?a|na|null|none|tbd|\?)$/i.test(s)) return null;
    var neg = /^\(.*\)$/.test(s);
    s = s.replace(/[()$,\s]/g, '');
    if (!/^-?\d*\.?\d+$/.test(s)) return null;
    var n = parseFloat(s);
    if (!isFinite(n)) return null;
    return neg ? -Math.abs(n) : n;
  }

  function normalizeHeader(s) {
    return String(s === null || s === undefined ? '' : s).toLowerCase()
      .replace(/\((e?s)\)/g, '$1').replace(/['’]/g, '')
      .replace(/[^a-z0-9]+/g, ' ').trim();
  }

  function isBlank(v) { return v === null || v === undefined || String(v).trim() === ''; }

  // ---- column mapping ----
  var SYNONYMS = {
    address: ['address', 'property address', 'street address', 'street', 'property', 'site address', 'location'],
    zip: ['zip', 'zip code', 'zipcode', 'postal', 'postal code', 'zip postal', 'postcode'],
    county: ['county', 'county name'],
    owner: ['my value', 'my estimate', 'my estimated value', 'owner value', 'owner estimate', 'your value', 'your estimate',
      'estimated value', 'est value', 'estimate', 'value', 'market value', 'property value', 'current value', 'fair market value'],
    county_value: ['county appraised value', 'county appraised', 'appraised value', 'appraised', 'appraisal district value',
      'appraisal district', 'appraisal', 'cad value', 'cad', 'cad notice value', 'notice value', 'notice',
      'market value per county', 'county value', 'county market value', 'assessor value', 'assessor'],
    assessed: ['taxable value', 'taxable', 'assessed value', 'assessed', 'assessed taxable value'],
    tax: ['tax', 'taxes', 'property tax', 'property taxes', 'tax bill', 'real estate tax', 'real estate taxes', 'annual tax', 're tax'],
    insurance: ['insurance', 'premium', 'ins', 'insurance premium', 'hazard insurance', 'annual insurance', 'homeowners insurance'],
    rent: ['rent', 'monthly rent', 'rental income', 'gross rent']
  };

  function scoreHeader(words, phrase) {
    var p = phrase.split(' ');
    if (p.length === words.length && p.every(function (w, i) { return w === words[i]; })) return 10 + p.length;
    for (var i = 0; i + p.length <= words.length; i++) {
      var ok = true;
      for (var j = 0; j < p.length; j++) if (words[i + j] !== p[j]) { ok = false; break; }
      if (ok) return p.length;
    }
    return 0;
  }

  function hintFor(words) {
    var m = words.some(function (t) { return /^(monthly|month|mo|mthly|per month)$/.test(t); });
    var a = words.some(function (t) { return /^(annual|annually|yr|year|yearly)$/.test(t); });
    if (m && !a) return 'monthly';
    if (a && !m) return 'annual';
    return null;
  }

  function headerHint(text) { return hintFor(normalizeHeader(text).split(' ').filter(Boolean)); }

  function mapColumns(headerRow) {
    var cols = (headerRow || []).map(function (h) { return normalizeHeader(h).split(' ').filter(Boolean); });
    var pairs = [];
    cols.forEach(function (words, ci) {
      if (!words.length) return;
      FIELDS.forEach(function (f) {
        var best = 0;
        SYNONYMS[f].forEach(function (ph) { var s = scoreHeader(words, ph); if (s > best) best = s; });
        if (best > 0) pairs.push({ f: f, c: ci, s: best });
      });
    });
    pairs.sort(function (a, b) { return b.s - a.s || a.c - b.c; });
    var map = { hints: { tax: null, insurance: null, rent: null }, assessedAsCounty: false };
    FIELDS.forEach(function (f) { map[f] = null; });
    var usedCols = {};
    pairs.forEach(function (p) {
      if (map[p.f] !== null || usedCols[p.c]) return;
      map[p.f] = p.c; usedCols[p.c] = true;
    });
    // Only an "assessed value" column and no county value column: use it as the county value.
    if (map.county_value === null && map.assessed !== null) {
      map.county_value = map.assessed; map.assessed = null; map.assessedAsCounty = true;
    }
    ['tax', 'insurance', 'rent'].forEach(function (f) { if (map[f] !== null) map.hints[f] = hintFor(cols[map[f]]); });
    return map;
  }

  function mappedCount(map) {
    return FIELDS.filter(function (f) { return typeof map[f] === 'number'; }).length;
  }

  function detectHeaderRow(rows, maxScan) {
    var limit = Math.min(maxScan || 25, (rows || []).length);
    var best = -1, bestScore = 0;
    for (var i = 0; i < limit; i++) {
      var cells = (rows[i] || []).map(function (c) { return typeof c === 'string' ? c : ''; });
      if (!cells.some(Boolean)) continue;
      var sc = mappedCount(mapColumns(cells));
      if (sc > bestScore) { best = i; bestScore = sc; }
    }
    if (bestScore < 2) return { index: -1, score: bestScore };
    return { index: best, score: bestScore };
  }

  // ---- CSV ----
  function parseCSV(text) {
    text = String(text || '').replace(/^﻿/, '');
    var rows = [], row = [], cur = '', q = false;
    for (var i = 0; i < text.length; i++) {
      var ch = text[i];
      if (q) {
        if (ch === '"') { if (text[i + 1] === '"') { cur += '"'; i++; } else q = false; }
        else cur += ch;
      } else if (ch === '"') q = true;
      else if (ch === ',') { row.push(cur); cur = ''; }
      else if (ch === '\n' || ch === '\r') {
        if (ch === '\r' && text[i + 1] === '\n') i++;
        row.push(cur); cur = ''; rows.push(row); row = [];
      } else cur += ch;
    }
    if (cur !== '' || row.length) { row.push(cur); rows.push(row); }
    return rows;
  }

  function toCSV(rows) {
    return rows.map(function (r) {
      return r.map(function (c) {
        var s = c === null || c === undefined ? '' : String(c);
        return /[",\n\r]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
      }).join(',');
    }).join('\r\n') + '\r\n';
  }

  // ---- rows -> properties ----
  var TOTAL_RE = /^(grand\s+)?(totals?|subtotals?|sum|average|avg)\b/i;

  function pickZip(zipCell, address) {
    if (typeof zipCell === 'number' && isFinite(zipCell) && zipCell >= 0 && zipCell <= 99999 && Math.floor(zipCell) === zipCell) {
      return ('00000' + zipCell).slice(-5);
    }
    var s = isBlank(zipCell) ? '' : String(zipCell).trim();
    var m = s.match(/^(\d{5})(?:-\d{4})?$/);
    if (m) return m[1];
    if (/^\d{1,4}$/.test(s)) return ('00000' + s).slice(-5);
    var a = String(address || ''), last = null, re = /\b(\d{5})(?:-\d{4})?\b/g, x;
    while ((x = re.exec(a)) !== null) last = x[1];
    return last || '';
  }

  function pct(x) { return (Math.round(x * 10000) / 100).toString() + '%'; }
  function money(n) { return '$' + Math.round(n).toLocaleString('en-US'); }

  function resolveFreq(value, owner, kind, hint, global) {
    // Returns {annual, basis, note}. Order: explicit selector > header hint > auto-detect.
    var label = kind === 'tax' ? 'Property tax' : 'Insurance';
    if (global === 'monthly' || global === 'annual') {
      return { basis: global, note: label + ' treated as ' + global + ': you chose "' + global + '" in the selector.' };
    }
    if (hint) return { basis: hint, note: label + ' treated as ' + hint + ': the column header says so.' };
    if (!(owner > 0)) {
      return { basis: 'annual', note: label + ' treated as annual: no estimated value to compare against. Use the selector if this is wrong.' };
    }
    var ratio = value / owner;
    var below = kind === 'tax' ? TAX_MONTHLY_BELOW : INS_MONTHLY_BELOW;
    var shown = (Math.round(ratio * 100000) / 1000) + '% of your estimated value';
    if (ratio < below) {
      return { basis: 'monthly', note: label + ' guessed monthly (' + shown + ', under ' + (below * 100) + '%). Use the selector if this is wrong.' };
    }
    var note = label + ' guessed annual (' + shown + '). Use the selector if this is wrong.';
    if (kind === 'tax' && ratio <= TAX_UNSURE_UPTO + EPS) {
      note = label + ' guessed annual (' + shown + '), but this guess is uncertain: values between 0.25% and 0.35% could be either. Check the selector.';
    }
    return { basis: 'annual', note: note };
  }

  function rowsToProperties(rows, mapping, opts) {
    opts = opts || {};
    var freq = opts.frequency || 'auto';
    var first = opts.firstRowNum || 1, prefix = opts.idPrefix || 'r';
    var hints = (mapping && mapping.hints) || {};
    var props = [], skipped = [];
    function cell(r, f) { var i = mapping[f]; return (typeof i === 'number') ? r[i] : undefined; }
    (rows || []).forEach(function (r, idx) {
      r = r || [];
      var rowNum = first + idx;
      var firstCell = '';
      for (var k = 0; k < r.length; k++) if (!isBlank(r[k])) { firstCell = String(r[k]).trim(); break; }
      if (!firstCell) { skipped.push({ rowNum: rowNum, reason: 'blank row' }); return; }
      if (TOTAL_RE.test(firstCell)) { skipped.push({ rowNum: rowNum, reason: 'total/summary row' }); return; }
      var address = isBlank(cell(r, 'address')) ? '' : String(cell(r, 'address')).trim();
      var owner = parseNumber(cell(r, 'owner'));
      var p = {
        id: prefix + rowNum, rowNum: rowNum, address: address,
        zip: pickZip(cell(r, 'zip'), address),
        countyName: isBlank(cell(r, 'county')) ? '' : String(cell(r, 'county')).trim(),
        ownerValue: owner, countyValue: parseNumber(cell(r, 'county_value')),
        assessedValue: parseNumber(cell(r, 'assessed')),
        tax: parseNumber(cell(r, 'tax')), insurance: parseNumber(cell(r, 'insurance')), rent: parseNumber(cell(r, 'rent')),
        taxAnnual: null, insuranceAnnual: null, rentMonthly: null, taxBasis: null, insBasis: null, basisNote: []
      };
      if (mapping.assessedAsCounty && p.countyValue !== null) {
        p.basisNote.push('Your file only had an "assessed value" column, so it was used as the county value. If your county market value is higher than the taxable value, add a separate county-value column.');
      }
      if (p.tax !== null) {
        var t = resolveFreq(p.tax, owner, 'tax', hints.tax, freq);
        p.taxBasis = t.basis; p.taxAnnual = t.basis === 'monthly' ? p.tax * 12 : p.tax; p.basisNote.push(t.note);
      }
      if (p.insurance !== null) {
        var s = resolveFreq(p.insurance, owner, 'insurance', hints.insurance, freq);
        p.insBasis = s.basis; p.insuranceAnnual = s.basis === 'monthly' ? p.insurance * 12 : p.insurance; p.basisNote.push(s.note);
      }
      if (p.rent !== null) {
        if (hints.rent === 'annual') { p.rentMonthly = p.rent / 12; p.basisNote.push('Rent treated as annual (column header says so); shown per month.'); }
        else p.rentMonthly = p.rent;
      }
      props.push(p);
    });
    return { properties: props, skipped: skipped };
  }

  // ---- ZIP -> counties ----
  function stateFromCountyLabel(label) {
    var m = String(label || '').match(/,\s*([A-Z]{2})\s*$/);
    return m ? m[1] : null;
  }

  function zipCounties(zip, zipData) {
    var z = String(zip || '').trim();
    if (!/^\d{5}$/.test(z) || !zipData || !zipData.zip || !zipData.zip[z]) return [];
    return String(zipData.zip[z]).split(',').map(function (part) {
      var kv = part.split(':'), fips = kv[0], name = (zipData.counties && zipData.counties[fips]) || ('County ' + fips);
      return { fips: fips, name: name, state: stateFromCountyLabel(name), pct: parseFloat(kv[1]) };
    }).sort(function (a, b) { return b.pct - a.pct; });
  }

  function baseCountyName(s) {
    return normalizeHeader(String(s || '').replace(/,.*$/, '')).replace(/\bcounty\b/g, '').replace(/\s+/g, ' ').trim();
  }

  function matchCountyName(text, list) {
    var b = baseCountyName(text);
    if (!b || !list) return null;
    for (var i = 0; i < list.length; i++) if (baseCountyName(list[i].name) === b) return list[i].fips;
    return null;
  }

  // ---- the check ----
  function taxCheck(p, opts) {
    opts = opts || {};
    var owner = p.ownerValue, cv = p.countyValue;
    var options = zipCounties(p.zip, opts.zipData);
    var fips = null, from = null;
    if (opts.countyFips && options.some(function (o) { return o.fips === opts.countyFips; })) { fips = opts.countyFips; from = 'user'; }
    else {
      var fm = matchCountyName(p.countyName, options);
      if (fm) { fips = fm; from = 'file'; }
      else if (options.length === 1) { fips = options[0].fips; from = 'only'; }
      else if (options.length > 1 && options[0].pct >= 90) { fips = options[0].fips; from = 'likely'; }
    }
    var states = [];
    (fips ? options.filter(function (o) { return o.fips === fips; }) : options).forEach(function (o) { if (o.state && states.indexOf(o.state) < 0) states.push(o.state); });
    var r = {
      status: null, statusText: '', level: null, gap: null, gapText: null,
      marketReduction: null, ratio: null, assessedReduction: null, rate: null, sensitivity: null,
      steps: [], countyOptions: options, countyFips: fips, countyFrom: from,
      countyPickNeeded: options.length > 1 && !fips, state: states.length === 1 ? states[0] : null
    };
    if (!(cv > 0)) {
      r.status = 'needs-county-value';
      r.statusText = 'Needs county appraised value. Look it up on your appraisal notice or on your county appraisal district website, then enter it.';
      return r;
    }
    if (!(owner > 0)) {
      r.status = 'needs-owner-estimate';
      r.statusText = 'Needs your own estimated market value to compare against the county value.';
      return r;
    }
    var gap = Math.max(0, cv / owner - 1);
    r.gap = gap; r.gapText = (gap * 100).toFixed(1) + '%';
    r.marketReduction = Math.max(0, cv - owner);
    r.steps.push('County value ' + money(cv) + ' / your estimate ' + money(owner) + ' - 1 = ' + r.gapText + ' above your estimate.');
    if (gap >= FLAG_10 - EPS) r.level = 'gap-10pct-or-more';
    else if (gap >= FLAG_5 - EPS) r.level = 'gap-5pct-or-more';
    else r.level = 'gap-below-5pct';

    if (r.level === 'gap-below-5pct') {
      r.status = 'no-gap';
      r.statusText = 'No gap to raise (' + r.gapText + ' above your estimate, under the 5% level).';
      r.steps.push('The 5% level is a labeled assumption, not a legal standard. Under it, no savings figure is shown.');
      return r;
    }
    // flagged-level gap: dollars only if the inputs allow it
    var assessed = p.assessedValue > 0 ? p.assessedValue : cv;
    r.ratio = assessed / cv;
    r.assessedReduction = r.marketReduction * r.ratio;
    r.steps.push('Market reduction = ' + money(cv) + ' - ' + money(owner) + ' = ' + money(r.marketReduction) + '.');
    r.steps.push('Assessed ratio = ' + money(assessed) + ' / ' + money(cv) + ' = ' + (Math.round(r.ratio * 10000) / 10000) + (p.assessedValue > 0 ? ' (from your taxable value).' : ' (no taxable value given, so 1).'));
    r.steps.push('Assessed reduction = ' + money(r.marketReduction) + ' x ' + (Math.round(r.ratio * 10000) / 10000) + ' = ' + money(r.assessedReduction) + '.');
    var flagText = 'Flag: your county value is ' + r.gapText + ' above your estimate - worth raising with the county.';
    if (options.length === 0) {
      r.status = 'needs-zip';
      r.statusText = flagText + ' Needs a valid US ZIP code (found in the Census list) to show which appeal rules apply.';
      return r;
    }
    if (r.countyPickNeeded && states.length > 1) {
      r.status = 'needs-county-pick';
      r.statusText = flagText + ' This ZIP spans counties in more than one state: pick the county to see the appeal rules.';
      return r;
    }
    if (!(p.taxAnnual > 0)) {
      r.status = 'needs-annual-tax';
      r.statusText = flagText + ' Needs your annual property tax to estimate the dollar effect.';
      return r;
    }
    r.rate = p.taxAnnual / assessed;
    r.sensitivity = r.assessedReduction * r.rate;
    r.steps.push('Effective rate = ' + money(p.taxAnnual) + ' annual tax / ' + money(assessed) + ' = ' + (Math.round(r.rate * 1000000) / 10000) + '%.');
    r.steps.push('Estimated annual tax sensitivity = ' + money(r.assessedReduction) + ' x rate = ' + money(r.sensitivity) + ' (an estimate, not a refund amount).');
    r.status = 'flagged';
    r.statusText = flagText;
    return r;
  }

  function summarize(results) {
    var s = { read: results.length, checked: 0, flagged: 0, noGap: 0, notChecked: 0, notCheckedReasons: {}, totalSensitivity: 0 };
    results.forEach(function (r) {
      if (r.gap !== null && r.gap !== undefined) s.checked++; else s.notChecked++;
      if (r.status === 'flagged') { s.flagged++; s.totalSensitivity += r.sensitivity || 0; }
      else if (r.status === 'no-gap') s.noGap++;
      else s.notCheckedReasons[r.status] = (s.notCheckedReasons[r.status] || 0) + 1;
    });
    return s;
  }

  function appealInfo(state, rules) {
    var st = rules && rules.states && state ? rules.states[state] : null;
    var nv = 'Not confirmed in this tool - check your county appraisal office.';
    if (!st) {
      return { state: state || null, name: null, appealBody: 'Not available for this state in this tool - check your county appraisal office.',
        firstStep: nv, deadlineRule: nv, sources: [], confirmLine: CONFIRM_LINE };
    }
    return { state: state, name: st.name, appealBody: st.appealBody || nv, firstStep: st.firstStep || nv,
      deadlineRule: st.deadlineRule || nv, sources: st.sources || [], confirmLine: CONFIRM_LINE };
  }

  // ---- sample + template (invented addresses and numbers) ----
  var SAMPLE_ROWS = [
    ['Property Address', 'ZIP', 'County', 'My Estimated Value', 'County Appraised Value', 'Taxable Value', 'Annual Property Tax', 'Annual Insurance', 'Monthly Rent'],
    ['100 Sample St, Anytown, TX 75601', '75601', '', 200000, 224000, '', 5600, 2400, 1800],
    ['200 Example Ave, Anytown, TX 75701', '75701', '', 200000, 207000, '', 4200, 2100, 1700],
    ['300 Demo Rd, Anytown, TX 75647', '75647', 'Upshur', 250000, 270000, 189000, 5400, 2600, 2000],
    ['400 Test Ln, Anytown, TX 75647', '75647', '', 180000, 190000, '', 3800, 1900, 1500],
    ['500 Placeholder Dr, Anytown, TX 77002', '77002', '', 300000, '', '', 7000, 3100, 2400],
    ['600 Sample Ct, Anytown, TX 75701', '75701', '', 150000, 151000, '', 3000, 1500, 1300]
  ];

  function toCSVTemplate() { return toCSV(SAMPLE_ROWS.slice(0, 3)); }

  return {
    FIELDS: FIELDS, SYNONYMS: SYNONYMS, SAMPLE_ROWS: SAMPLE_ROWS, CONFIRM_LINE: CONFIRM_LINE,
    parseNumber: parseNumber, normalizeHeader: normalizeHeader, headerHint: headerHint, mapColumns: mapColumns, detectHeaderRow: detectHeaderRow,
    parseCSV: parseCSV, toCSV: toCSV, rowsToProperties: rowsToProperties, zipCounties: zipCounties,
    matchCountyName: matchCountyName, stateFromCountyLabel: stateFromCountyLabel, taxCheck: taxCheck, summarize: summarize,
    appealInfo: appealInfo, toCSVTemplate: toCSVTemplate, money: money, pct: pct
  };
});
