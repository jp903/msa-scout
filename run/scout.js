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
  // Sanity check only (never used to pick units): with explicit units, annualised tax / owner estimate outside this band is withheld.
  var TAX_SANITY_LO = 0.001, TAX_SANITY_HI = 0.06;
  // Appeal text is written for these states only. Other states' rows get the 5% flag and a plain "not included" note.
  var LAUNCH_STATES = ['TX'];
  var UNITS_NEEDED = 'Choose monthly or annual for your tax column in Step 2 to see it per year (tax is shown for information only).';
  var UNCONFIRMED = 'Unconfirmed; not used';
  var NOT_CONFIRMED = 'Not used: not confirmed.';
  var NOT_LAUNCHED = 'Appeal steps for this state are not included in this version';

  // 'appraised', 'countyOther' and 'assessed' are recognized only so their columns are listed as UNUSED in Step 2: no spreadsheet column is ever the county's value.
  var FIELDS = ['address', 'zip', 'county', 'owner', 'countyOther', 'appraised', 'assessed', 'tax', 'insurance', 'rent'];
  var CONFIRM_LINE = 'Check your notice and confirm the filing deadline with the appraisal district. File promptly; this tool does not calculate your deadline.';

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
      .replace(/\((e?s)\)/g, '$1').replace(/['’]/g, '').replace(/%/g, ' pct ')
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
    countyOther: ['cad value', 'cad', 'cad notice value', 'notice value', 'notice', 'county value', 'county notice value', 'appraisal district value',
      'appraisal district', 'appraisal', 'appraisal value', 'assessor value', 'assessor'],
    appraised: ['county appraised value', 'cad appraised value', 'appraised value', 'county appraised', 'appraised'],
    assessed: ['taxable value', 'taxable', 'assessed value', 'assessed', 'assessed taxable value'],
    tax: ['tax', 'taxes', 'property tax', 'property taxes', 'tax bill', 'real estate tax', 'real estate taxes', 'annual tax', 're tax'],
    insurance: ['insurance', 'premium', 'ins', 'insurance premium', 'hazard insurance', 'annual insurance', 'homeowners insurance'],
    rent: ['rent', 'monthly rent', 'rental income', 'gross rent']
  };

  // A header that names the county side + market value is recognised only so Step 2 can list it as UNUSED. It never feeds anything.
  var UNUSED_QUALIFIER = /^(county|cad|appraisal|district|assessor|cnty|cntys)$/;
  var OWNER_NEVER = /^(taxable|assessed|appraised|appraisal|cad|county|cntys?|assessor|notice|district)$/;
  // Owner-estimate year: ONLY a header with exactly ONE year-like number that is a 4-digit 19xx/20xx year. Two years, a range ("2025-2026",
  // "2025/26"), shorthand ("TY25-26", "FY25-26", "25-26") or any other 2-4 digit number that could be a year => unknown (ambiguous).
  // Unit markers on the OWNER header ("($000)", "in thousands", "$K", "in millions", "$M" ...) are read for a scale and removed before the year is read.
  var THOUSANDS_RES = [/\(\s*\$?\s*000s?\s*\)/i, /\(\s*\$?\s*k\s*\)/i, /\$\s*000s?(?![0-9a-z])/i, /\$\s*k(?![a-z0-9])/i,
    /\bin\s+thousands\b/i, /\(\s*thousands\s*\)/i, /\bthousands\b/i, /(?:^|[^0-9a-z])000s(?![a-z0-9])/i];
  var MILLIONS_RES = [/\(\s*\$?\s*mm\s*\)/i, /\(\s*millions\s*\)/i, /\bin\s+millions\b/i, /\bmillions\b/i, /\$\s*mm?(?![a-z0-9])/i];
  function firstMatch(text, list) {
    for (var i = 0; i < list.length; i++) { var m = list[i].exec(text); if (m) return m[0].replace(/^[^0-9a-z($]+/i, '').trim(); }
    return '';
  }
  function stripUnitMarkers(text) {
    var t = String(text === null || text === undefined ? '' : text);
    THOUSANDS_RES.concat(MILLIONS_RES).forEach(function (re) { t = t.replace(new RegExp(re.source, 'gi'), ' '); });
    return t;
  }
  function headerYearInfo(text) {
    // exactly ONE digit run in the whole header, and it is a 19xx/20xx year => that year. ANY other digit run (even one digit:
    // "2026-7", "2026/7", "TY25-26", "Q1") => ambiguous => year unknown.
    var runs = stripUnitMarkers(text).match(/\d+/g) || [];
    var ok = runs.length === 1 && /^(19|20)\d\d$/.test(runs[0]);
    return { year: ok ? Number(runs[0]) : null, ambiguous: runs.length > 0 && !ok };
  }
  function headerYear(text) { return headerYearInfo(text).year; }

  // An owner column is EXPLICIT only when its header says it is the owner's own number. Headers reached through the generic
  // synonyms (value, market value, property value ...) are GENERIC: not assumed to be the owner's estimate until the user confirms.
  var OWNER_EXPLICIT = ['my value', 'my estimate', 'my estimated value', 'owner value', 'owner estimate', 'your value', 'your estimate'];
  // a per-unit, percentage or other non-dollar measure: never a total market value in dollars
  var NON_DOLLAR_RE = /\bper\s+(?:acre|ac|sq|square|sf|sqft|unit|door|room|bed|lot|ft|foot)|\bpsf\b|\/\s*(?:sf|sq|sqft|acre|ac|unit)\b|%|\bpct\b|\bpercent\b|\bratio\b|\brate\b|\bprice\s+per\b/i;
  // ownerHeaderInfo(header) -> {year, yearAmbiguous, scale (1|1000|1000000), scaleText, generic, holdReason ('units'|null)}
  function ownerHeaderInfo(headerText) {
    var raw = String(headerText === null || headerText === undefined ? '' : headerText);
    var th = firstMatch(raw, THOUSANDS_RES), mi = firstMatch(raw, MILLIONS_RES);
    var scale = 1, scaleText = '', hold = null;
    if (th && mi) { hold = 'units'; scaleText = th + ' ' + mi; }   // two different scales: cannot tell which, so hold the rows
    else if (th) { scale = 1000; scaleText = th; }
    else if (mi) { scale = 1000000; scaleText = mi; }
    var clean = stripUnitMarkers(raw);
    if (NON_DOLLAR_RE.test(clean)) hold = 'units';
    var words = normalizeHeader(clean).split(' ').filter(Boolean);
    var explicit = OWNER_EXPLICIT.some(function (ph) { return scoreHeader(words, ph) > 0; });
    var yi = headerYearInfo(raw);
    return { year: yi.year, yearAmbiguous: yi.ambiguous, scale: scale, scaleText: scaleText, generic: !explicit, holdReason: hold };
  }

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

  // Only an explicit word in the header counts: annual/annually/yearly/year/yr or monthly/month/mo.
  function hintFor(words) {
    var m = words.some(function (t) { return /^(monthly|month|mo|mthly|per month)$/.test(t); });
    var a = words.some(function (t) { return /^(annual|annually|yr|year|yearly)$/.test(t); });
    if (m && !a) return 'monthly';
    if (a && !m) return 'annual';
    return null;
  }

  function headerHint(text) { return hintFor(normalizeHeader(text).split(' ').filter(Boolean)); }

  // mapping = {address, zip, county, owner, tax, insurance, rent, ... column indexes or null, hints, unused:[{col, header}], ownerYear, ownerYearAmbiguous}.
  // There is NO county-value field: a column such as "County Market Value" is only listed in mapping.unused and never feeds anything.
  function mapColumns(headerRow) {
    var cols = (headerRow || []).map(function (h) { return normalizeHeader(h).split(' ').filter(Boolean); });
    var pairs = [], unusedCols = [];
    cols.forEach(function (words, ci) {
      if (!words.length) return;
      var countyMarket = words.some(function (w) { return UNUSED_QUALIFIER.test(w); }) && words.some(function (w) { return /^(market|mkt)$/.test(w); });
      if (countyMarket) { unusedCols.push(ci); pairs.push({ f: 'unused', c: ci, s: 30 }); return; }   // claims the column so no other field takes it
      FIELDS.forEach(function (f) {
        var best = 0;
        // a county-side word (taxable, assessed, appraised, CAD, county, notice...) never makes a header the owner's own estimate
        if (f === 'owner' && words.some(function (w) { return OWNER_NEVER.test(w); })) return;
        SYNONYMS[f].forEach(function (ph) { var s = scoreHeader(words, ph); if (s > best) best = s; });
        if (best > 0) pairs.push({ f: f, c: ci, s: best });
      });
    });
    pairs.sort(function (a, b) { return b.s - a.s || a.c - b.c; });
    var map = { hints: { tax: null, insurance: null, rent: null }, unused: [], ownerYear: null, ownerYearAmbiguous: false };
    FIELDS.forEach(function (f) { map[f] = null; });
    var usedCols = {};
    pairs.forEach(function (p) {
      if (p.f === 'unused') { usedCols[p.c] = true; return; }
      if (map[p.f] !== null || usedCols[p.c]) return;
      map[p.f] = p.c; usedCols[p.c] = true;
    });
    ['tax', 'insurance', 'rent'].forEach(function (f) { if (map[f] !== null) map.hints[f] = hintFor(cols[map[f]]); });
    map.ownerScale = 1; map.ownerScaleText = ''; map.ownerGeneric = false; map.ownerHoldReason = null; map.ownerHeader = '';
    if (map.owner !== null) {
      var oh = (headerRow || [])[map.owner], oi = ownerHeaderInfo(oh);
      map.ownerYear = oi.year; map.ownerYearAmbiguous = oi.yearAmbiguous;
      map.ownerScale = oi.scale; map.ownerScaleText = oi.scaleText; map.ownerGeneric = oi.generic; map.ownerHoldReason = oi.holdReason;
      map.ownerHeader = String(oh === undefined || oh === null ? '' : oh).trim();
    }
    // listed as UNUSED in Step 2: county-side value columns (market value, CAD/notice value, appraised, taxable, assessed)
    unusedCols.concat(['countyOther', 'appraised', 'assessed'].map(function (f) { return map[f]; }).filter(function (c) { return typeof c === 'number'; }))
      .sort(function (a, b) { return a - b; }).forEach(function (ci) {
        map.unused.push({ col: ci, header: String((headerRow || [])[ci] === undefined ? '' : (headerRow || [])[ci]).trim() });
      });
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

  // ---- explicit state text ----
  // Delegated to the ONE shared parser (run/locality.js, global ScoutLocality), which cad.js uses too. Returns a code or null.
  var Loc = (typeof module === 'object' && module.exports) ? require('./locality.js') : (typeof self !== 'undefined' ? self.ScoutLocality : null);
  function parseState(text, kind) {
    if (!Loc) throw new Error('locality.js is not loaded');
    return Loc.parseState(text, kind) || null;
  }
  function toYear(v) { var n = parseInt(String(v === null || v === undefined ? '' : v).trim(), 10); return /^\s*(19|20)\d\d\s*$/.test(String(v)) ? n : null; }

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
    if (!Loc) throw new Error('locality.js is not loaded');
    return Loc.zipFromAddress(String(address || ''));   // last ZIP token after the street portion; a house number is never a ZIP
  }

  // ZIP written in the address text. A unit value ("Apt 75601", "#75601") is NEVER a ZIP: a structured address uses the strict parse's ZIP.
  function addressZipOf(address) {
    if (!Loc) throw new Error('locality.js is not loaded');
    var sr = Loc.parseStrict ? Loc.parseStrict(address, { zipTexas: function () { return true; } }) : null;
    if (sr && sr.structured && sr.number) return sr.zip || '';
    return Loc.zipFromAddress(String(address || ''));
  }

  function pct(x) { return (Math.round(x * 10000) / 100).toString() + '%'; }
  function money(n) { return '$' + Math.round(n).toLocaleString('en-US'); }

  // Units come only from an explicit header word or an explicit selector choice. Precedence: header, then selector, else 'none'.
  // Returns {basis, source:'header'|'selector'|'none', note}. There is no guessing from the size of the amount.
  function resolveFreq(value, owner, kind, hint, selector) {
    var label = kind === 'tax' ? 'Property tax' : 'Insurance';
    if (hint === 'monthly' || hint === 'annual') {
      var extra = (selector === 'monthly' || selector === 'annual') ? ' Your selector choice is ignored for this column.' : '';
      return { basis: hint, source: 'header', note: label + ' treated as ' + hint + ': the column header says so.' + extra };
    }
    if (selector === 'monthly' || selector === 'annual') {
      return { basis: selector, source: 'selector', note: label + ' treated as ' + selector + ': you chose "' + selector + '" in Step 2.' };
    }
    return { basis: null, source: 'none', note: label + ' units are not set. ' + (kind === 'tax' ? UNITS_NEEDED : 'Choose monthly or annual for insurance in Step 2 to see it per year.') };
  }

  function rowsToProperties(rows, mapping, opts) {
    opts = opts || {};
    var freq = opts.frequency || 'none', insFreq = opts.insFrequency || 'none';
    var first = opts.firstRowNum || 1, prefix = opts.idPrefix || 'r';
    var hints = (mapping && mapping.hints) || {};
    var props = [], skipped = [];
    // owner-estimate year: a single year in the owner header, else the explicit per-column picker value (opts.ownerYear), else unknown. No other fallback.
    var ownerYearUsed = (mapping && mapping.ownerYear) || toYear(opts.ownerYear) || null;
    function cell(r, f) { var i = mapping[f]; return (typeof i === 'number') ? r[i] : undefined; }
    (rows || []).forEach(function (r, idx) {
      r = r || [];
      var rowNum = first + idx;
      var firstCell = '';
      for (var k = 0; k < r.length; k++) if (!isBlank(r[k])) { firstCell = String(r[k]).trim(); break; }
      if (!firstCell) { skipped.push({ rowNum: rowNum, reason: 'blank row' }); return; }
      if (TOTAL_RE.test(firstCell)) { skipped.push({ rowNum: rowNum, reason: 'total/summary row' }); return; }
      var address = isBlank(cell(r, 'address')) ? '' : String(cell(r, 'address')).trim();
      var ownerRaw = parseNumber(cell(r, 'owner')), oScale = (mapping && mapping.ownerScale) || 1;
      var owner = ownerRaw === null ? null : Math.round(ownerRaw * oScale * 100) / 100;
      var hdr = (mapping && mapping.ownerHeader) || 'owner';
      var ownerHold = null;
      if (mapping && mapping.ownerHoldReason === 'units') ownerHold = 'Not checked: the column "' + hdr + '" looks like a per-unit, percentage or non-dollar measure, not a total market value in dollars.';
      else if (mapping && mapping.ownerGeneric && !opts.ownerConfirmed) ownerHold = 'Not checked: the column "' + hdr + '" is not clearly your own estimate. Confirm in Step 2 that it is your estimate of market value, not the county\'s.';
      var p = {
        id: prefix + rowNum, rowNum: rowNum, address: address,
        zip: pickZip(cell(r, 'zip'), '') || addressZipOf(address), zipColumn: pickZip(cell(r, 'zip'), ''), addressZip: addressZipOf(address),
        countyName: isBlank(cell(r, 'county')) ? '' : String(cell(r, 'county')).trim(),
        ownerValue: owner, ownerRaw: ownerRaw, ownerScale: oScale, ownerHold: ownerHold,
        ownerScaleNote: oScale !== 1 ? 'Your estimate was read from a column marked "' + mapping.ownerScaleText + '": multiplied by ' + oScale.toLocaleString('en-US') + '.' : '',
        countyValue: null,   // set by the CALLER only when the row's parcel is ACCEPTED (never from a spreadsheet column)
        assessedValue: parseNumber(cell(r, 'assessed')),
        tax: parseNumber(cell(r, 'tax')), insurance: parseNumber(cell(r, 'insurance')), rent: parseNumber(cell(r, 'rent')),
        countyState: parseState(cell(r, 'county'), 'county'), addressState: parseState(address, 'address'),
        ownerYear: ownerYearUsed,
        taxAnnual: null, insuranceAnnual: null, rentMonthly: null, taxBasis: null, insBasis: null, taxSource: null, insSource: null,
        taxUnitsOk: true, taxUnitsNote: '', assessedSource: null, basisNote: []
      };
      if (p.assessedValue !== null) p.assessedSource = 'your file';
      if (p.tax !== null) {
        var t = resolveFreq(p.tax, owner, 'tax', hints.tax, freq);
        p.taxBasis = t.basis; p.taxSource = t.source; p.basisNote.push(t.note);
        if (t.source === 'none') { p.taxUnitsOk = false; p.taxUnitsNote = UNITS_NEEDED; }
        else {
          p.taxAnnual = t.basis === 'monthly' ? p.tax * 12 : p.tax;
          if (owner > 0) {
            var ratio = p.taxAnnual / owner;
            if (ratio < TAX_SANITY_LO - EPS || ratio > TAX_SANITY_HI + EPS) {
              p.taxUnitsOk = false;
              p.taxUnitsNote = 'This tax amount looks unusual for ' + t.basis + '; check the column (it works out to ' + (Math.round(ratio * 100000) / 1000) + '% of your estimated value per year).';
              p.basisNote.push(p.taxUnitsNote);
            }
          }
        }
      }
      if (p.insurance !== null) {
        var s = resolveFreq(p.insurance, owner, 'insurance', hints.insurance, insFreq);
        p.insBasis = s.basis; p.insSource = s.source; p.basisNote.push(s.note);
        if (s.basis) p.insuranceAnnual = s.basis === 'monthly' ? p.insurance * 12 : p.insurance;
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

  // ---- county resolution: ONE function, used by taxCheck() and by the CAD lookup in app.js ----
  // accepted: {fips, name} of a parcel the user confirmed or that matched exactly; its county overrides everything else.
  // Otherwise: County column > user's pin > the ZIP's only county. A multi-county ZIP stays unresolved and `search` lists every county.
  // `likely` (a county with 90%+ of the ZIP's land) is a label only; it never narrows `search`.
  function resolveCounty(p, zipData, accepted, pin) {
    var options = zipCounties(p && p.zip, zipData), chosen = null, from = null;
    function inOptions(f) { return options.filter(function (o) { return o.fips === String(f); })[0] || null; }
    if (accepted && accepted.fips !== undefined && accepted.fips !== null && String(accepted.fips) !== '') {
      var af = String(accepted.fips);
      chosen = inOptions(af) || { fips: af, name: accepted.name || ('County ' + af), state: stateFromCountyLabel(accepted.name), pct: null };
      from = 'parcel';
    } else {
      var fm = matchCountyName(p && p.countyName, options);
      if (fm) { chosen = inOptions(fm); from = 'file'; }
      else if (pin && inOptions(pin)) { chosen = inOptions(pin); from = 'user'; }
      else if (options.length === 1) { chosen = options[0]; from = 'only'; }
    }
    var states = [];
    (chosen ? [chosen] : options).forEach(function (o) { if (o.state && states.indexOf(o.state) < 0) states.push(o.state); });
    return {
      options: options, fips: chosen ? chosen.fips : null, name: chosen ? chosen.name : '', from: from,
      search: chosen ? [chosen] : options.slice(), pickNeeded: !chosen && options.length > 1,
      likely: !chosen && options.length > 1 && options[0].pct >= 90 ? options[0].fips : null,
      states: states, state: states.length === 1 ? states[0] : null
    };
  }

  // ZIP typed in the ZIP column vs a ZIP written in the address line. Both present and different -> conflict.
  function zipConflict(p) {
    var c = p && p.zipColumn, a = p && p.addressZip;
    return (c && a && c !== a) ? { column: c, address: a, text: 'ZIP column says ' + c + ', address says ' + a } : null;
  }

  // ---- jurisdiction conflicts (apply to ANY county market value: from the file, typed, pasted, or from a CAD match) ----
  function countyListText(options) { return options.map(function (o) { return String(o.name || '').replace(/,.*$/, ''); }).join(' or '); }
  function withCountyWord(s) { s = String(s || '').replace(/,.*$/, '').trim(); return /\b(county|parish)\b/i.test(s) ? s : s + ' County'; }
  // Kinds: zip, state, county-column, county-parcel, county-pin, pin, parcel. A blocked row is labelled UNCONFIRMED and gets no gap, flag or appeal steps.
  // (blocked = we know or are told it is not Texas, or evidence conflicts; compare needsZip() below: we just do not know where it is.)
  function jurisdictionConflict(p, rc, opts) {
    var zc = zipConflict(p);
    if (zc) return { kind: 'zip', text: zc.text };
    var options = rc.options, zipStates = [];
    options.forEach(function (o) { if (o.state && zipStates.indexOf(o.state) < 0) zipStates.push(o.state); });
    // Texas only, for EVERY value source: an explicit state must be TX and match the ZIP's state(s); with no state, the ZIP must have a Texas county
    var claims = [['County column', p.countyState], ['address', p.addressState]], explicit = false;
    for (var i = 0; i < claims.length; i++) {
      var st = claims[i][1];
      if (!st) continue;
      explicit = true;
      var zs = zipStates.length ? ' (ZIP ' + p.zip + ' is in ' + zipStates.join(' or ') + ')' : '';
      if (st !== 'TX') return { kind: 'state', text: 'The ' + claims[i][0] + ' says state ' + st + ', but this version covers Texas only' + zs };
      if (zipStates.length && zipStates.indexOf(st) < 0) return { kind: 'state', text: 'The ' + claims[i][0] + ' says state ' + st + ' but ZIP ' + p.zip + ' is in ' + zipStates.join(' or ') };
    }
    if (!explicit && zipStates.length && zipStates.indexOf('TX') < 0) {
      return { kind: 'state', text: 'ZIP ' + p.zip + ' is in ' + zipStates.join(' or ') + ', but this version covers Texas only' };
    }
    if (rc.fips && rc.state && rc.state !== 'TX') {
      return { kind: 'state', text: 'The county (' + withCountyWord(rc.name) + ') is in ' + rc.state + ', but this version covers Texas only' };
    }
    var where = 'ZIP ' + p.zip + ' is in ' + countyListText(options);
    if (options.length && p.countyName && matchCountyName(p.countyName, options) === null) {
      return { kind: 'county-column', text: 'County column says ' + withCountyWord(p.countyName) + ' but ' + where };
    }
    var pin = opts.countyFips ? String(opts.countyFips) : null;
    if (options.length && pin && !options.some(function (o) { return o.fips === pin; })) {
      return { kind: 'pin', text: 'The county you picked is not one of the counties for ZIP ' + p.zip + ' (' + countyListText(options) + ')' };
    }
    var acc = opts.accepted, accFips = acc && acc.fips !== undefined && acc.fips !== null && String(acc.fips) !== '' ? String(acc.fips) : null;
    var accLabel = accFips ? withCountyWord(acc.name || ('county ' + accFips)) : '';
    if (options.length && accFips && !options.some(function (o) { return o.fips === accFips; })) {
      return { kind: 'parcel', text: 'The matched county record is in ' + accLabel + ' but ' + where };
    }
    // the County column, the user's pin and the accepted parcel must all name the same county (even when each one is valid for the ZIP)
    var colName = baseCountyName(p.countyName), colFips = options.length ? matchCountyName(p.countyName, options) : null;
    if (colName && accFips) {
      var accName = baseCountyName(acc.name);
      var differs = colFips ? colFips !== accFips : (accName !== '' && accName !== colName);
      if (differs) return { kind: 'county-parcel', text: 'County column says ' + withCountyWord(p.countyName) + ' but the matched county record is in ' + accLabel };
    }
    var pinOpt = pin ? options.filter(function (o) { return o.fips === pin; })[0] : null;
    if (colName && pin && colFips && colFips !== pin) {
      return { kind: 'county-pin', text: 'County column says ' + withCountyWord(p.countyName) + ' but you picked ' + withCountyWord(pinOpt ? pinOpt.name : 'county ' + pin) };
    }
    if (pin && accFips && pin !== accFips) {
      return { kind: 'county-pin', text: 'You picked ' + withCountyWord(pinOpt ? pinOpt.name : 'county ' + pin) + ' but the matched county record is in ' + accLabel };
    }
    return null;
  }

  // A saved parcel pick is current only if the pick and the loaded shard carry the same, non-empty release.
  function pickIsCurrent(pickRelease, shardRelease) {
    return typeof pickRelease === 'string' && pickRelease !== '' && pickRelease === shardRelease;
  }

  // Strict parse of the row's address (ScoutLocality.parseStrict). null = nothing to parse or "fails only because no Texas ZIP is known",
  // which the ZIP/state checks below report themselves (needs-zip, or Unconfirmed for a non-Texas ZIP).
  var ADDRESS_INCOMPLETE = 'Address needs confirmation: it is not a complete street address.';
  function strictAddress(p, opts) {
    var a = p && p.address !== undefined && p.address !== null ? String(p.address).trim() : '';
    if (!a || !Loc || !Loc.parseStrict) return null;
    var zd = opts && opts.zipData;
    var texasZip = function (z) { return zipCounties(z, zd).some(function (o) { return o.state === 'TX'; }); };
    var sr = Loc.parseStrict(a, { zipCell: p.zipColumn || '', zipTexas: texasZip });
    if (sr.usable || sr.kind === 'blocked') return sr;
    if (sr.structured && sr.number && /no state or ZIP|not in the Texas ZIP table/.test(sr.reason || '')) return null;
    return sr;
  }

  // needs-zip vs blocked (read before changing either):
  //   needs-zip              = we do NOT KNOW where the property is. Nothing says it is outside Texas; we simply cannot confirm it. The row is
  //                            NOT blocked: no gap, no flag, and it can proceed once a usable ZIP is given. needsZipKind says why:
  //                            'no-zip' (no ZIP found), 'unknown-zip' (a ZIP is present but is not in the Census ZIP table),
  //                            'multi-state' (the ZIP spans several states and none is stated).
  //   needs-confirmation + blocked = we KNOW or are TOLD it is NOT Texas, or two pieces of evidence CONFLICT (ZIP vs state, ZIP column vs
  //                            address, County column vs parcel...). Text starts "Unconfirmed; not used: ..." (see block()).
  function needsZip(r, p, options) {
    var z = String((p && p.zip) || '').trim();
    r.status = 'needs-zip';
    if (!z) {
      r.needsZipKind = 'no-zip';
      r.statusText = 'Not checked: no ZIP code was found for this row (in the ZIP column or the address), so the county and state cannot be confirmed. No gap or flag is shown.';
    } else {
      r.needsZipKind = 'unknown-zip';
      r.statusText = 'Not checked: ZIP ' + z + ' is not in the Census ZIP list, so the county and state cannot be confirmed. Check the ZIP. No gap or flag is shown.';
    }
    return r;
  }

  // ---- the check ----
  // opts: zipData, countyFips (the user's pin), accepted ({fips, name} of the accepted parcel; for a SUGGESTED parcel it is used for the
  //       jurisdiction check only), cadYear (tax year of the county value used for this row, null when unknown),
  // p.countyValue is set by the caller ONLY for an accepted parcel; opts.cadYear = that parcel's shard taxYear.
  // p.notUsed = {kind:'suggested'|'parcel', value}: a county value exists but is NOT used until the user accepts / confirms it.
  function taxCheck(p, opts) {
    opts = opts || {};
    var owner = p.ownerValue, cv = p.countyValue;
    var rc = resolveCounty(p, opts.zipData, opts.accepted, opts.countyFips);
    var options = rc.options, fips = rc.fips;
    var nu = p.notUsed || null;
    var r = {
      status: null, statusText: '', level: null, gap: null, gapText: null, conflict: null, blocked: false, yearHold: null, pendingKind: null,
      needsZipKind: null, ownerHold: false,
      ownerYear: p.ownerYear || null, cadYear: opts.cadYear || null, marketReduction: null,
      steps: [], countyOptions: options, countyFips: fips, countyName: rc.name, countyFrom: rc.from, countySearch: rc.search,
      countyLikely: rc.likely, countyPickNeeded: rc.pickNeeded, state: rc.state
    };
    function block(cf) {
      r.status = 'needs-confirmation'; r.conflict = cf; r.blocked = true;
      r.statusText = UNCONFIRMED + ': ' + cf.text + '. No gap, flag or appeal steps are shown until the ZIP, state, county and parcel agree (fix your file or remove the conflicting field).';
      return r;
    }
    // STRICT ADDRESS (Phase 9): a row is usable only if the address parses as street number + street + (city, TX [ZIP]) or has a Texas ZIP.
    // Skipped only for a row with no address text at all (nothing to parse; its county value can only come from an accepted parcel).
    var sr = strictAddress(p, opts);
    if (sr && sr.kind === 'blocked') {
      return block({ kind: 'state', text: 'The address says state ' + sr.nonTx + ', but this version covers Texas only' });
    }
    if (sr && !sr.usable) {
      r.status = 'needs-confirmation'; r.addressIncomplete = true; r.strictKind = sr.kind;
      r.statusText = ADDRESS_INCOMPLETE + ' No suggestion, value, gap, flag or appeal steps are shown for this row until the address is a full street address (street number, street, city, TX).';
      return r;
    }
    if (!(cv > 0)) {
      if (nu) r.pendingKind = nu.kind;
      var cs = jurisdictionConflict(p, rc, opts);   // a non-Texas state (address, County column, ZIP) blocks every row, with or without a parcel; ZIP/county mismatches keep their own confirm-parcel path
      if (cs && (cs.kind === 'state' || (nu && nu.kind === 'suggested'))) return block(cs);
      if (nu && nu.kind === 'suggested') {
        r.status = 'needs-acceptance';
        r.statusText = 'Suggested match, not used until you accept it. ' + NOT_CONFIRMED + ' No gap, flag or appeal steps are shown until you click Accept.';
        return r;
      }
      if (!options.length) return needsZip(r, p, options);
      r.status = 'needs-county-value';
      r.statusText = 'Not checked: no accepted county record with a market value for this property. Version 1 uses only an accepted record from the county appraisal files; it cannot take a typed or mapped county value.';
      return r;
    }
    if (!(owner > 0)) {
      r.status = 'needs-owner-estimate';
      r.statusText = 'Needs your own estimated market value to compare against the county value.';
      return r;
    }
    var cf = jurisdictionConflict(p, rc, opts);
    if (cf) return block(cf);
    var explicitState = p.countyState || p.addressState || null;
    if (!options.length) return needsZip(r, p, options);
    if (!rc.state && !explicitState && rc.states.length > 1) {
      r.status = 'needs-zip'; r.needsZipKind = 'multi-state';
      r.statusText = 'Not checked: ZIP ' + p.zip + ' spans counties in more than one state and no state is stated. Add the state to the address or County column, or pick the county. No gap or flag is shown.';
      return r;
    }
    if (!r.state && explicitState) r.state = explicitState;
    // Owner estimate came from a column that is not clearly the owner's own, or is not a dollar total: held, no gap/flag/steps.
    // (After the blocked / incomplete-address / needs-zip checks above, so those statuses win; before the year comparison.)
    if (p.ownerHold) {
      r.status = 'needs-owner-estimate'; r.ownerHold = true; r.statusText = p.ownerHold;
      return r;
    }

    var signed = cv / owner - 1;
    var flag10 = cv * 100 >= owner * 110 - 1e-6, flag5 = cv * 100 >= owner * 105 - 1e-6;   // exact ratio, float noise only
    var level = flag10 ? 'gap-10pct-or-more' : (flag5 ? 'gap-5pct-or-more' : 'gap-below-5pct');
    var gapText = gapPctText(cv, owner, level);
    // Same tax year: the county value's year must be known and in the loaded county data, and the owner's year known and equal to it.
    var cy = r.cadYear, oy = r.ownerYear, why = null;
    if (!cy) why = 'county value year not stated';
    else if (!oy) why = "your estimate's year is not stated";
    else if (oy !== cy) why = "your estimate's year is " + oy + ' but the county value is ' + cy;
    r.signedGap = signed;
    if (why) {
      // A year-hold row carries NO gap percentage anywhere: the two values are not compared.
      r.status = 'year-hold'; r.yearHold = why; r.gapText = null; r.relText = null; r.signedGap = null;
      r.statusText = 'Not flagged: year unknown/mismatch (' + why + '). Your estimate ' + money(owner) + ' (year ' + (oy || 'not stated') + ') and the county value ' +
        money(cv) + ' (year ' + (cy || 'not stated') + ') are not compared. Set the years in Step 2. No flag or appeal steps are shown.';
      return r;
    }
    r.gap = Math.max(0, signed); r.level = level; r.gapText = gapText;
    r.relText = signed >= 0 ? r.gapText + ' above your estimate' : 'county value is ' + r.gapText.replace('-', '') + ' below your estimate';
    r.marketReduction = Math.max(0, cv - owner);
    r.steps.push('County market value ' + money(cv) + ' / your estimate ' + money(owner) + ' - 1 = ' + r.gapText + (signed < 0 ? ' (' + r.relText + ').' : ' above your estimate.'));

    if (r.level === 'gap-below-5pct') {
      r.status = 'no-gap';
      r.statusText = "Below the tool's 5% review level (" + r.relText + '). Other grounds for a protest may still apply.';
      r.steps.push('The 5% level is a labeled assumption, not a legal standard.');
      return r;
    }
    r.status = 'flagged';
    r.statusText = 'Flag: your county value is ' + r.gapText + ' above your estimate (5% or more above your estimate - worth a closer look). A flag is not a prediction that a protest will succeed.';
    return r;
  }

  // Gap text: 1 decimal; when the true gap is below a threshold (5% / 10%) but would round up to it, truncate to 2 decimals.
  function gapPctText(cv, owner, level) {
    var v = (cv - owner) / owner * 100, neg = v < 0, a = Math.abs(v), s = a.toFixed(1);
    var bound = level === 'gap-10pct-or-more' ? null : (level === 'gap-5pct-or-more' ? 10 : 5);
    if (!neg && bound !== null && a < bound && parseFloat(s) >= bound) s = (Math.floor((cv - owner) * 10000 / owner + 1e-9) / 100).toFixed(2);
    return (neg ? '-' : '') + s + '%';
  }

  // Every row lands in exactly one bucket: flagged, noGap, blocked, suggested, pending, yearHold or other. read = the sum of the seven.
  function summarize(results) {
    var s = { read: results.length, checked: 0, gapFlagged: 0, flagged: 0, noGap: 0, notChecked: 0, notCheckedReasons: {},
      blocked: 0, suggested: 0, pending: 0, yearHold: 0, other: 0 };
    results.forEach(function (r) {
      if (r.gap !== null && r.gap !== undefined) s.checked++; else s.notChecked++;
      if (r.status === 'flagged') s.gapFlagged++;
      else if (r.status === 'no-gap') s.noGap++;
      else if (r.blocked) s.blocked++;
      else if (r.pendingKind === 'suggested') s.suggested++;
      else if (r.pendingKind === 'parcel') s.pending++;
      else if (r.status === 'year-hold') s.yearHold++;
      else s.other++;
      if (r.status !== 'flagged' && r.status !== 'no-gap') s.notCheckedReasons[r.status] = (s.notCheckedReasons[r.status] || 0) + 1;
    });
    s.flagged = s.gapFlagged;
    return s;
  }

  // Counts only for non-zero categories.
  function notCheckedBreakdown(sm) {
    var parts = [];
    if (sm.blocked) parts.push(sm.blocked + ' blocked as unconfirmed');
    if (sm.suggested) parts.push(sm.suggested + ' suggested matches not accepted');
    if (sm.pending) parts.push(sm.pending + ' other parcel confirmations pending');
    if (sm.yearHold) parts.push(sm.yearHold + ' not flagged for year');
    if (sm.other) parts.push(sm.other + ' other');
    return parts.join(', ');
  }

  // The one results sentence used on screen and in the PDF. Never reads like a clean result when rows were not checked.
  function summaryLine(sm) {
    if (!sm || !sm.read) return '';
    var nc = sm.read - sm.flagged - sm.noGap, br = notCheckedBreakdown(sm);
    if (sm.flagged === 0 && sm.noGap === 0) return 'No properties could be checked: all ' + sm.read + ' rows are blocked or unconfirmed (' + br + ').';
    if (sm.flagged === 0) {
      return 'None of the properties checked were flagged' + (nc ? '; ' + nc + ' were not checked (' + br + ').' : '.') + ' This is only a screen: other grounds for a protest may still apply.';
    }
    return sm.flagged + ' flagged at 5% or more above your estimate' + (nc ? '; ' + nc + ' not checked or held (' + br + ')' : '') +
      '. This version shows the flag and the Texas appeal steps only: no estimated tax savings.';
  }

  // Appeal text is returned only for launch states (Texas). Anything else: a plain "not included" note, no sources, no links.
  function appealInfo(state, rules) {
    var nv = 'Not confirmed in this tool - check your county appraisal office.';
    var st = rules && rules.states && state ? rules.states[state] : null;
    if (LAUNCH_STATES.indexOf(state) < 0 || !st) {
      return { state: state || null, launch: false, name: null, appealBody: NOT_LAUNCHED + '.', notIncluded: NOT_LAUNCHED + '.',
        firstStep: '', grounds: '', deadlineRule: '', evidenceNote: '', comparison: '', sources: [], confirmLine: CONFIRM_LINE };
    }
    return { state: state, launch: true, name: st.name, appealBody: st.appealBody || nv, firstStep: st.firstStep || nv,
      grounds: st.grounds || '', comparison: st.comparison || '', deadlineRule: st.deadlineRule || nv, evidenceNote: st.evidenceNote || '',
      sources: st.sources || [], confirmLine: CONFIRM_LINE };
  }

  // ---- sample + template (invented addresses and numbers) ----
  var SAMPLE_ROWS = [
    ['Property Address', 'ZIP', 'County', 'My Estimated Value', 'County Market Value', 'Taxable Value', 'Annual Property Tax', 'Annual Insurance', 'Monthly Rent'],
    ['100 Sample St, Anytown, TX 75601', '75601', '', 200000, 224000, 224000, 5600, 2400, 1800],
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
    appealInfo: appealInfo, toCSVTemplate: toCSVTemplate, money: money, pct: pct, resolveFreq: resolveFreq, gapPctText: gapPctText,
    resolveCounty: resolveCounty, zipConflict: zipConflict, LAUNCH_STATES: LAUNCH_STATES,
    UNITS_NEEDED: UNITS_NEEDED, NOT_LAUNCHED: NOT_LAUNCHED, pickIsCurrent: pickIsCurrent,
    jurisdictionConflict: jurisdictionConflict, parseState: parseState, summaryLine: summaryLine, notCheckedBreakdown: notCheckedBreakdown, NOT_CONFIRMED: NOT_CONFIRMED, headerYear: headerYear, headerYearInfo: headerYearInfo, ownerHeaderInfo: ownerHeaderInfo, UNCONFIRMED: UNCONFIRMED, ADDRESS_INCOMPLETE: ADDRESS_INCOMPLETE, baseCountyName: baseCountyName
  };
});
