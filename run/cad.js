// SPDX-License-Identifier: AGPL-3.0-only
// MSA Scout - county appraisal (CAD) address matching. Pure logic: no DOM, no network.
// Matching is deliberately conservative: only an "exact" single account may fill a value by itself.
// Everything else ("confirm", "ambiguous", "possible") is returned as candidates for the user to confirm with a click.
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.ScoutCad = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';
  var Locality = (typeof module === 'object' && module.exports) ? require('./locality.js') : ScoutLocality;

  // ---- street normalization ----
  var MULTI = [
    [/\b(?:PRIVATE ROAD|PRIVATE RD|PVT ROAD|PVT RD|PRIV ROAD|PRIV RD)\b/g, 'PR'],
    [/\b(?:COUNTY ROAD|COUNTY RD|CNTY ROAD|CNTY RD|CO ROAD|CO RD)\b/g, 'CR'],
    [/\b(?:FARM TO MARKET ROAD|FARM TO MARKET RD|FARM TO MARKET|FM ROAD|FM RD|F M)\b/g, 'FM'],
    [/\b(?:STATE HIGHWAY|STATE HWY|ST HWY|HIGHWAY)\b/g, 'HWY']
  ];
  var DIRS = { N: 'N', NORTH: 'N', S: 'S', SOUTH: 'S', E: 'E', EAST: 'E', W: 'W', WEST: 'W',
    NE: 'NE', NORTHEAST: 'NE', NW: 'NW', NORTHWEST: 'NW', SE: 'SE', SOUTHEAST: 'SE', SW: 'SW', SOUTHWEST: 'SW' };
  var SUFFIX = { STREET: 'ST', ST: 'ST', AVENUE: 'AVE', AVE: 'AVE', AV: 'AVE', DRIVE: 'DR', DR: 'DR', LANE: 'LN', LN: 'LN',
    ROAD: 'RD', RD: 'RD', CIRCLE: 'CIR', CIR: 'CIR', CIRC: 'CIR', COURT: 'CT', CT: 'CT', PLACE: 'PL', PL: 'PL',
    BOULEVARD: 'BLVD', BLVD: 'BLVD', PARKWAY: 'PKWY', PKWY: 'PKWY', TRAIL: 'TRL', TRL: 'TRL', TERRACE: 'TER', TER: 'TER',
    WAY: 'WAY', LOOP: 'LOOP', COVE: 'CV', CV: 'CV', BEND: 'BND', BND: 'BND', CROSSING: 'XING', XING: 'XING', PATH: 'PATH',
    RUN: 'RUN', SQUARE: 'SQ', SQ: 'SQ', HOLLOW: 'HOLW', HOLW: 'HOLW', POINT: 'PT', PT: 'PT', RIDGE: 'RDG', RDG: 'RDG',
    HILL: 'HL', HL: 'HL' };

  function normalizeStreet(s) {
    var t = String(s === null || s === undefined ? '' : s).toUpperCase().replace(/&/g, ' ')
      .replace(/'/g, '').replace(/[^A-Z0-9 ]+/g, ' ').replace(/\s+/g, ' ').trim();
    MULTI.forEach(function (m) { t = t.replace(m[0], m[1]); });
    var tokens = t ? t.split(' ') : [];
    var dir = '';
    if (tokens.length >= 3 && DIRS[tokens[0]]) { dir = DIRS[tokens[0]]; tokens = tokens.slice(1); }
    // a suffix word followed by anything (e.g. a number) is part of the core, so only trailing tokens are stripped
    // the WHOLE trailing run of street-type words is the suffix (in order); the core is what comes before it
    var run = [];
    while (tokens.length > 1 && SUFFIX[tokens[tokens.length - 1]]) run.unshift(SUFFIX[tokens.pop()]);
    var suffix = run.join(' ');
    var core = tokens.join(' ');
    return { dir: dir, core: core, suffix: suffix, key: core };
  }

  // ---- number text parsing (used for the address AND for the row's raw situs number text) ----
  var NUM = /^(\d+)(?:([A-Z])(?![A-Z0-9]))?(?![A-Z0-9])/;
  var UNIT_WORD = /\b(?:APT|APARTMENT|UNIT|STE|SUITE)\b\.?\s*#?\s*([A-Z0-9-]+)/g;

  // LOT / BLDG / BUILDING / TRLR / SPC / SPACE are designators only with a short value (one letter, or a value with a digit), so
  // "SPACE CENTER BLVD" stays a street. NOT RM / FL / NO: "RM 1960" is a route, "FL" is Florida.
  var UNIT_WORD2 = /\b(?:LOT|BLDG|BUILDING|TRLR|SPC|SPACE)\b\.?\s*#?\s*([A-Z](?![A-Z0-9])|[A-Z]*\d[A-Z0-9-]*)/g;

  function uniqSorted(arr) {
    var out = [];
    arr.forEach(function (x) { if (out.indexOf(x) < 0) out.push(x); });
    return out.sort(function (x, y) { return x < y ? -1 : (x > y ? 1 : 0); });
  }

  // Pull "#B", "APT B", "UNIT 2", "STE 5" out of the text; returns the cleaned text and the unit tokens.
  function pullUnits(text) {
    var units = [];
    var t = String(text).replace(/#\s*([A-Z0-9-]+)/g, function (_, u) { units.push(u); return ' '; })
      .replace(UNIT_WORD, function (_, u) { units.push(u); return ' '; })
      .replace(UNIT_WORD2, function (_, u) { units.push(u); return ' '; });
    return { text: t, units: units };
  }

  function parseLead(s) {
    var rest = s.trim(), out = { nums: [], units: [], frac: '', range: null, rest: rest }, m = NUM.exec(rest);
    if (!m) return out;
    out.nums.push(parseInt(m[1], 10)); if (m[2]) out.units.push(m[2]);
    rest = rest.slice(m[0].length);
    for (;;) {
      var ws = /^\s/.test(rest), t = rest.replace(/^\s+/, ''), sep, n, fm;
      // "1113 1/2": a fraction (needs a space before it), never a second house number
      if (ws && !out.frac && (fm = /^(\d{1,2})\s*\/\s*(\d{1,2})(?!\d)(?=\s|$)/.exec(t))) {
        out.frac = fm[1] + '/' + fm[2]; rest = t.slice(fm[0].length); continue;
      }
      if ((sep = /^[\/&,]\s*/.exec(t))) {
        var after = t.slice(sep[0].length);
        if ((n = NUM.exec(after))) { out.nums.push(parseInt(n[1], 10)); if (n[2]) out.units.push(n[2]); rest = after.slice(n[0].length); continue; }
        rest = after; break;
      }
      if ((sep = /^-\s*/.exec(t))) {
        var after2 = t.slice(sep[0].length), ul;
        if ((n = NUM.exec(after2))) {
          // any "N-M" of two different integers is a range (either order, any spread); both endpoints are kept
          var v = parseInt(n[1], 10), first = out.nums[out.nums.length - 1];
          if (v !== first) {
            out.nums.push(v); out.range = [Math.min(first, v), Math.max(first, v)];
            out.nums.sort(function (x, y) { return x - y; });
          }
          rest = after2.slice(n[0].length); continue;
        }
        if ((ul = /^([A-Z])(?![A-Z0-9])/.exec(after2))) { out.units.push(ul[1]); rest = after2.slice(1); continue; }
        rest = after2; break;
      }
      // a lone letter after a number is a unit letter ("111 L"); N/S/E/W is kept as a direction unless it ends the number list
      var lm = /^([A-Z])(?=\s*(?:[&\/]|$))/.exec(t);
      if (!lm) { lm = /^([A-Z])(?=\s+\S+\s+\S)/.exec(t); if (lm && /[NSEW]/.test(lm[1])) lm = null; }
      if (lm) { out.units.push(lm[1]); rest = t.slice(1); continue; }
      rest = t; break;
    }
    out.rest = rest;
    return out;
  }

  // Parses number text such as "111 L", "116-136", "1221 & 1223", "1113 1/2", "100 UNIT B".
  function parseNumText(text) {
    var pu = pullUnits(String(text === null || text === undefined ? '' : text).toUpperCase());
    var lead = parseLead(pu.text);
    return { nums: lead.nums, unit: uniqSorted(pu.units.concat(lead.units)).join('/'), frac: lead.frac, range: lead.range, rest: lead.rest };
  }

  // ---- explicit state in the address: ONE shared parser (run/locality.js, ScoutLocality); no copy of it lives here ----
  function shardState(shard) {
    var m = /,\s*([A-Z]{2})\s*$/.exec(String((shard && shard.meta && shard.meta.county) || '').toUpperCase());
    return m ? m[1] : '';
  }

  function parseAddress(addr) {
    var full0 = String(addr === null || addr === undefined ? '' : addr).toUpperCase();
    var pu = pullUnits(full0), full = pu.text;
    var ci = full.indexOf(',');
    var line = ci >= 0 ? full.slice(0, ci) : full;
    var lead = parseLead(line);
    var ns = normalizeStreet(lead.rest);
    var tail = ci >= 0 ? full.slice(ci + 1) : lead.rest;
    var strict = Locality.parseStrict(addr);
    // units: the strict parser knows No/Apt/Unit/Ste/Bldg/Lot/Trlr/Rm/Fl/Spc/#...; merged with the older sources, never lost
    var strictUnits = String(strict.unit || '').toUpperCase().split('/').filter(Boolean);
    var zip = Locality.zipFromAddress(addr);   // last ZIP token after the street portion; a house number is never a ZIP
    var state = Locality.parseState(full, 'address');
    var city = '';
    if (ci >= 0) {
      var segs = tail.split(',');
      for (var i = 0; i < segs.length; i++) {
        var seg = segs[i].trim();
        if (!seg) continue;
        if (/^(?:[A-Z]{2}|TEXAS)(?:\s*\d{5}(?:-\d{4})?)?$/.test(seg) || /^\d{5}(?:-\d{4})?$/.test(seg)) continue;
        city = seg.replace(/\s*\d{5}(?:-\d{4})?\.?$/, '').replace(/\s+(?:TX|TEXAS)\.?$/, '');
        if (state && state !== 'TX') city = city.replace(new RegExp('\\s+' + state + '\\.?$'), '');
        city = city.replace(/\.$/, '').replace(/\s+/g, ' ').trim();
        break;
      }
    }
    return { nums: lead.nums, unit: uniqSorted(pu.units.concat(lead.units).concat(strictUnits)).join('/'), frac: lead.frac, range: lead.range,
      dir: ns.dir, core: ns.core, suffix: ns.suffix, key: ns.key, city: city, zip: zip, state: state,
      strict: strict };   // Phase 9: no zipTexas here; the page applies the Texas-ZIP-table form
  }

  // ---- URLs ----
  // https only, no credentials, no control characters. Returns the normalized href or null.
  function safeUrl(u) {
    if (typeof u !== 'string' || !u || /[\u0000-\u001f\u007f\s]/.test(u)) return null;
    var p;
    try { p = new URL(u); } catch (e) { return null; }
    if (p.protocol !== 'https:' || p.username || p.password || !p.hostname) return null;
    return p.href;
  }

  // ---- shards ----
  // The published street text sometimes carries more house numbers ("& 2118 HORTON ST", "220 & 222 BASS RD",
  // "#1 & #2 BOBWHITE RD") or a leading fraction ("1/2 S WHATLEY RD"). Split those off so they count on the row.
  function splitStreet(raw) {
    var s = String(raw === null || raw === undefined ? '' : raw).toUpperCase().replace(/#\s*[A-Z0-9-]+/g, ' ').replace(/\s+/g, ' ').trim();
    var fm = /^(\d{1,2})\s*\/\s*(\d{1,2})(?!\d)\s*(.*)$/.exec(s);
    if (fm) return { extra: [], shown: fm[3], frac: fm[1] + '/' + fm[2] };
    var m = /^[&\/-]\s*(.*)$/.exec(s);
    if (m) s = m[1];
    if (!/^\d/.test(s)) return { extra: [], shown: s, frac: '' };
    var lead = parseLead(s);
    return { extra: lead.nums, shown: lead.rest, frac: '' };
  }

  function rowZip(row) {
    var z = String(row[3] === null || row[3] === undefined ? '' : row[3]).trim();
    var m = /^(\d{5})/.exec(z);
    return m ? m[1] : '';
  }

  // Per-row number info. Schema 2 shards give the raw situs text in json.sit[rowIndex]; otherwise row[0] is "127|129".
  function buildInfo(shard, i) {
    var row = shard.rows[i], sit = shard.sit ? shard.sit[String(i)] : undefined;
    if (sit !== undefined && sit !== null && String(sit).trim() !== '') {
      var p = parseNumText(sit);
      if (p.nums.length) return { nums: uniqSorted(p.nums.slice()).sort(function (x, y) { return x - y; }), unit: p.unit, range: p.range, frac: p.frac, text: String(sit).trim() };
    }
    var nums = row[0].split('|').map(function (x) { return +x; });   // row[0] was checked against NUMS_RE by prepareShard: digit groups only
    (shard.streetExtra[row[1]] || []).forEach(function (n) { if (nums.indexOf(n) < 0) nums.push(n); });
    nums.sort(function (x, y) { return x - y; });
    return { nums: nums, unit: '', range: null, frac: shard.streetFrac[row[1]] || '', text: nums.join(' & ') };
  }

  // House-number string format (row[0]), as written by tools/build_shards.py nums(): decimal digit groups joined by "|"
  // ("127", "127|129"), each group 1-9 digits, at most 64 characters in all. The builder never emits "" (it skips such rows).
  // tools/validate_bundle.js checks the same format with its own copy of this rule.
  var NUMS_MAX_DIGITS = 9, NUMS_MAX_LEN = 64;
  var NUMS_RE = /^\d{1,9}(?:\|\d{1,9})*$/;
  var SHARD_FIELDS =['nums', 'streetIdx', 'cityIdx', 'zip', 'id', 'market', 'assessed', 'homestead'];
  var AUTH_KEYS = ['release', 'cad', 'county', 'fips', 'taxYear', 'valueBasis', 'source', 'sourceUrl', 'asOf', 'rollStage'];
  var INDEX_KEYS = ['searchUrl', 'searchPrefill', 'recordUrl', 'status', 'bytes', 'gzipBytes', 'terms', 'file'];

  // The shard's own metadata is authoritative. The index only supplies links and size info.
  function prepareShard(json, indexMeta) {
    if (!json || typeof json !== 'object') throw new Error('shard is not an object');
    if (json.fips === undefined || json.fips === null || String(json.fips) === '') throw new Error('shard has no fips');
    if (typeof json.taxYear !== 'number' || !isFinite(json.taxYear) || Math.floor(json.taxYear) !== json.taxYear) throw new Error('shard has no integer taxYear');
    if (indexMeta) {
      if (indexMeta.fips !== undefined && indexMeta.fips !== null && String(indexMeta.fips) !== String(json.fips)) throw new Error('shard/index mismatch');
      if (indexMeta.taxYear !== undefined && indexMeta.taxYear !== null && Number(indexMeta.taxYear) !== json.taxYear) throw new Error('shard/index mismatch');
    }
    if (json.schema !== 2) throw new Error('unsupported shard schema ' + json.schema);
    if (!Array.isArray(json.fields) || json.fields.length !== SHARD_FIELDS.length || !SHARD_FIELDS.every(function (f, k) { return json.fields[k] === f; })) throw new Error('unexpected shard fields layout');
    if (typeof json.release !== 'string' || !json.release.trim() || /\s/.test(json.release)) throw new Error('shard release is blank or contains whitespace');
    if (indexMeta && (typeof indexMeta.release !== 'string' || !indexMeta.release || indexMeta.release !== json.release)) throw new Error('shard/index mismatch: release ' + json.release + ' vs ' + indexMeta.release);
    if (!Array.isArray(json.rows)) throw new Error('shard rows is not an array');
    if (typeof json.count !== 'number' || Math.floor(json.count) !== json.count) throw new Error('shard has no count');
    if (json.count !== json.rows.length) throw new Error('shard count ' + json.count + ' does not match ' + json.rows.length + ' rows');
    if (!/^\d{5}$/.test(String(json.fips))) throw new Error('shard fips is not 5 digits: ' + json.fips);
    ['cad', 'county', 'source', 'asOf', 'retrieved'].forEach(function (k) {
      if (typeof json[k] !== 'string') throw new Error('shard field ' + k + ' is not a string');
    });
    ['sourceUrl', 'valueBasis', 'rollStage'].forEach(function (k) {
      if (json[k] !== undefined && json[k] !== null && typeof json[k] !== 'string') throw new Error('shard field ' + k + ' is not a string');
    });
    if (!Array.isArray(json.streets) || !json.streets.every(function (x) { return typeof x === 'string'; })) throw new Error('shard streets is not an array of strings');
    if (!Array.isArray(json.cities) || !json.cities.every(function (x) { return typeof x === 'string'; })) throw new Error('shard cities is not an array of strings');
    var nStreets = json.streets.length, nCities = json.cities.length, nRows = json.rows.length;
    if (json.sit !== undefined && json.sit !== null) {
      if (typeof json.sit !== 'object' || Array.isArray(json.sit)) throw new Error('shard sit is not an object');
      Object.keys(json.sit).forEach(function (k) {
        if (!/^(?:0|[1-9]\d*)$/.test(k) || +k >= nRows) throw new Error('shard sit key ' + k + ' is not a row index in [0,' + nRows + ')');
        if (typeof json.sit[k] !== 'string') throw new Error('shard sit value for row ' + k + ' is not a string');
      });
    }
    var isIdx = function (v, n) { return typeof v === 'number' && v >= 0 && v < n && Math.floor(v) === v; };
    var isVal = function (v) { return v === null || (typeof v === 'number' && isFinite(v) && v >= 0); };
    var seenIds = new Set();
    json.rows.forEach(function (row, k) {
      if (!Array.isArray(row) || row.length !== SHARD_FIELDS.length) throw new Error('bad shard row ' + k + ': not an array of ' + SHARD_FIELDS.length + ' fields');
      if (typeof row[0] !== 'string' || row[0].length > NUMS_MAX_LEN || !NUMS_RE.test(row[0])) throw new Error('bad shard row ' + k + ': nums is not "|"-joined digit groups (1-' + NUMS_MAX_DIGITS + ' digits each)');
      if (!isIdx(row[1], nStreets)) throw new Error('bad shard row ' + k + ': streetIdx ' + row[1] + ' is not an integer in [0,' + nStreets + ')');
      if (!isIdx(row[2], nCities)) throw new Error('bad shard row ' + k + ': cityIdx ' + row[2] + ' is not an integer in [0,' + nCities + ')');
      if (typeof row[3] !== 'string' || (row[3] !== '' && !/^\d{5}$/.test(row[3]))) throw new Error('bad shard row ' + k + ': zip is not blank or 5 digits');
      if (typeof row[4] !== 'string' || row[4] === '') throw new Error('bad shard row ' + k + ': id is not a non-empty string');
      if (!isVal(row[5])) throw new Error('bad shard row ' + k + ': market is not a finite non-negative number or null');
      if (!isVal(row[6])) throw new Error('bad shard row ' + k + ': assessed is not a finite non-negative number or null');
      if (row[7] !== null && row[7] !== 0 && row[7] !== 1) throw new Error('bad shard row ' + k + ': homestead is not 0, 1 or null');
      if (seenIds.has(row[4])) throw new Error('duplicate account id ' + row[4]);
      seenIds.add(row[4]);
    });
    var streets = json.streets || [], split = streets.map(splitStreet);
    var streetNorm = split.map(function (sp) { return normalizeStreet(sp.shown); });
    var shard = { rows: json.rows || [], streets: streets, cities: json.cities || [], sit: json.sit || null, streetNorm: streetNorm,
      streetExtra: split.map(function (sp) { return sp.extra; }), streetShown: split.map(function (sp) { return sp.shown; }),
      streetFrac: split.map(function (sp) { return sp.frac; }), index: new Map(), ranges: new Map(), infos: [], byNum: new Map(), byId: null };
    shard.rows.forEach(function (row, i) {
      var info = buildInfo(shard, i); shard.infos[i] = info;
      info.nums.forEach(function (n) { var a = shard.byNum.get(n); if (!a) shard.byNum.set(n, [i]); else a.push(i); });
      var sn = streetNorm[row[1]];
      if (!sn || !sn.key) return;
      info.nums.forEach(function (n) {
        var k = n + '|' + sn.key, a = shard.index.get(k);
        if (!a) shard.index.set(k, [i]); else if (a[a.length - 1] !== i) a.push(i);
      });
      if (info.range) {
        var ra = shard.ranges.get(sn.key); if (!ra) { ra = []; shard.ranges.set(sn.key, ra); }
        ra.push({ i: i, lo: info.range[0], hi: info.range[1] });
      }
    });
    var m = {};
    INDEX_KEYS.forEach(function (k) { if (indexMeta && indexMeta[k] !== undefined && indexMeta[k] !== null) m[k] = indexMeta[k]; });
    AUTH_KEYS.forEach(function (k) { if (json[k] !== undefined && json[k] !== null) m[k] = json[k]; });
    m.fips = String(json.fips);
    shard.meta = m; shard.json = json;
    return shard;
  }

  // ---- matching ----
  function levenshtein(a, b) {
    var prev = [], cur, i, j;
    for (j = 0; j <= b.length; j++) prev[j] = j;
    for (i = 1; i <= a.length; i++) {
      cur = [i];
      for (j = 1; j <= b.length; j++) cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
      prev = cur;
    }
    return prev[b.length];
  }

  function oneTokenApart(a, b) {
    var x = a.split(' '), y = b.split(' ');
    if (x.length === y.length) return false;
    var small = x.length < y.length ? x : y, big = x.length < y.length ? y : x;
    if (big.length - small.length !== 1) return false;
    for (var i = 0; i < big.length; i++) {
      var cut = big.slice(0, i).concat(big.slice(i + 1));
      if (cut.join(' ') === small.join(' ')) return true;
    }
    return false;
  }

  function similarKey(a, b) {
    if (a === b) return false;
    // road numbers (PR 101 vs PR 102) are different roads, never a typo
    var dig = function (k) { return k.split(' ').filter(function (t) { return /\d/.test(t); }).join(' '); };
    if (dig(a) !== dig(b)) return false;
    if (a.length >= 5 && b.length >= 5 && levenshtein(a, b) <= 1) return true;
    return oneTokenApart(a, b);
  }

  function shortCad(meta) {
    var c = String((meta && meta.county) || '').replace(/,.*$/, '').replace(/\s+County\s*$/i, '').trim();
    if (!c) c = String((meta && meta.cad) || 'County').replace(/\s*(Central\s+)?Appraisal District\s*$/i, '').replace(/\s+County\s*$/i, '').trim();
    return (c || 'County') + ' CAD';
  }
  function cadLabel(meta) { return shortCad(meta) + (meta && meta.taxYear ? ' ' + meta.taxYear : ''); }
  // "Gregg CAD 2026 certified roll, as of 2026-08-31"
  function rollShort(meta) {
    return cadLabel(meta) + ' ' + ((meta && meta.rollStage) || 'roll') + (meta && meta.asOf ? ', as of ' + meta.asOf : '');
  }
  function rollText(meta) {
    return rollShort(meta) + ' - this is the ' + (meta && meta.taxYear) + ' roll, not a later notice';
  }

  function cityOf(shard, i) { return String(shard.cities[shard.rows[i][2]] || '').trim(); }

  function candidateOf(shard, i, quality, whyList) {
    var row = shard.rows[i], m = shard.meta, info = shard.infos[i], city = cityOf(shard, i);
    var street = shard.streetShown[row[1]] || '';
    var wl = whyList || [];
    return { fips: m.fips, cad: m.cad, county: m.county, taxYear: m.taxYear, release: m.release, rollStage: m.rollStage || '', asOf: m.asOf || '',
      source: m.source || '', sourceUrl: m.sourceUrl || '', valueBasis: m.valueBasis || '', meta: m, id: String(row[4]),
      market: typeof row[5] === 'number' ? row[5] : null, assessed: typeof row[6] === 'number' ? row[6] : null,
      homestead: row[7] === undefined ? null : row[7],
      situs: info.text + ' ' + street + (city ? ', ' + city : ''), city: city, zip: rowZip(row), unit: info.unit, nums: info.nums, range: info.range,
      cityConf: false, zipConf: false, locConflict: false,
      quality: quality, why: wl.join('; '), whyList: wl };
  }

  function dirConflict(a, sn) { return !!(a.dir && sn.dir && a.dir !== sn.dir); }
  function sameList(x, y) { return x.length === y.length && x.every(function (v, k) { return v === y[k]; }); }

  // 'agree' | 'conflict' | 'unknown' for city/ZIP evidence of one row against the address
  function location(a, shard, i) {
    var ac = String(a.city || '').trim().toUpperCase(), az = String(a.zip || '').trim();
    var rc = cityOf(shard, i).toUpperCase(), rz = rowZip(shard.rows[i]);
    var cityAgree = !!(ac && rc && ac === rc), zipAgree = !!(az && rz && az === rz);
    var cityConf = !!(ac && rc && ac !== rc), zipConf = !!(az && rz && az !== rz);
    return { cls: (cityAgree || zipAgree) ? 'agree' : ((cityConf || zipConf) ? 'conflict' : 'unknown'),
      cityConf: cityConf, zipConf: zipConf, agree: cityAgree || zipAgree, rc: rc, rz: rz };
  }

  function evaluate(a, shard, i) {
    var row = shard.rows[i], sn = shard.streetNorm[row[1]], ri = shard.infos[i], why = [];
    if ((a.suffix || '') !== (sn.suffix || '')) why.push('street type ' + (a.suffix || 'none') + ' vs ' + (sn.suffix || 'none'));
    if ((a.dir || '') !== (sn.dir || '')) why.push('direction ' + (a.dir || 'none') + ' vs ' + (sn.dir || 'none'));
    var an = uniqSorted(a.nums.slice()).sort(function (x, y) { return x - y; }), rn = ri.nums;
    if (ri.range) {
      if (a.range) why.push('your address is a range ' + a.range[0] + '-' + a.range[1] + '; confirm which parcel');
      var lo = ri.range[0], hi = ri.range[1], inside = an.some(function (n) { return n >= lo && n <= hi && (n - lo) % 2 === 0; });
      why.push(inside ? 'your number is inside the range ' + lo + '-' + hi + ' on this account' : 'the record lists the range ' + lo + '-' + hi);
    } else if (!sameList(an, rn) && !a.range) {
      var allIn = an.every(function (n) { return rn.indexOf(n) >= 0; }), rowIn = rn.every(function (n) { return an.indexOf(n) >= 0; });
      if (allIn) why.push('record lists ' + rn.join(' & '));
      else if (rowIn) why.push('only ' + rn.join('/') + ' of ' + a.nums.join('/') + ' on record');
      else why.push('house numbers differ (' + a.nums.join('/') + ' vs ' + rn.join('/') + ')');
    }
    if (a.range && !ri.range) why.push('your address is a range ' + a.range[0] + '-' + a.range[1] + '; confirm which parcel');
    if ((a.unit || '') !== (ri.unit || '')) {
      if (a.unit && !ri.unit) why.push('your address has unit ' + a.unit + ' but the record has none');
      else if (!a.unit) why.push('the record has unit ' + ri.unit + ' but your address has none');
      else why.push('unit ' + a.unit + ' vs ' + ri.unit);
    }
    if ((a.frac || '') !== (ri.frac || '')) {
      if (a.frac && !ri.frac) why.push('your address has the fraction ' + a.frac + ' but the record has none');
      else if (!a.frac) why.push('the record has the fraction ' + ri.frac + ' but your address has none');
      else why.push('fraction ' + a.frac + ' vs ' + ri.frac);
    }
    var ss = shardState(shard);
    if (a.state && ss && a.state !== ss) why.push('address says ' + a.state + ', this county file is ' + (Locality.STATE_NAMES[ss] || ss));
    var loc = location(a, shard, i);
    if (loc.cityConf) why.push('city on record is ' + loc.rc + ', not ' + String(a.city).toUpperCase());
    if (loc.zipConf) why.push('ZIP on record is ' + loc.rz + ', you gave ' + a.zip);
    if (!loc.agree && !loc.cityConf && !loc.zipConf) {
      why.push(a.city || a.zip ? 'no city/ZIP on record to confirm' : 'your address has no city or ZIP to confirm the location');
    }
    var both = loc.cityConf && loc.zipConf;   // BOTH differ: the street and number match but the place does not
    if (both) why.push('city AND ZIP on record both differ from your row: confirm the account number on your notice');
    var cand = candidateOf(shard, i, why.length ? 'check' : 'exact', why);
    cand.cityConf = loc.cityConf; cand.zipConf = loc.zipConf; cand.locConflict = both;
    return cand;
  }

  // True when BOTH the row's city differs from the candidate's city AND the row's ZIP differs from its ZIP (each known on both sides).
  // Same logic as location(); app.js uses it to re-check an accepted pick.
  function locConflict(a, cand) {
    if (!a || !cand) return false;
    var ac = String(a.city || '').trim().toUpperCase(), az = String(a.zip || '').trim();
    var rc = String(cand.city || '').trim().toUpperCase(), rz = String(cand.zip || '').trim();
    return !!(ac && rc && ac !== rc && az && rz && az !== rz);
  }

  function matchAddress(addr, shards, opts) {
    opts = opts || {};
    var a = typeof addr === 'object' && addr ? addr : parseAddress(addr);
    var list = (shards || []).filter(function (s) { return s && (!opts.countyFips || String(s.meta.fips) === String(opts.countyFips)); });
    var unchecked = (opts.unchecked || []).filter(Boolean);
    var uncheckedNote = unchecked.length && !opts.countyFips ? ' Could not check: ' + unchecked.join(', ') + '.' : '';
    if (a.strict && a.strict.kind === 'bare') return { status: 'none', candidates: [], note: 'This is only digits, not an address. Enter the street address.' };
    if (!a.nums.length || !a.key) return { status: 'none', candidates: [], note: 'No street number and street name could be read from this address.' };
    if (!list.length) return { status: 'none', candidates: [], note: 'No county appraisal file is loaded for this address.' + uncheckedNote };

    var pool = [];
    list.forEach(function (shard) {
      var seen = {};
      function add(i) {
        if (seen[i]) return; seen[i] = 1;
        if (dirConflict(a, shard.streetNorm[shard.rows[i][1]])) return;
        pool.push({ shard: shard, i: i });
      }
      a.nums.forEach(function (n) { (shard.index.get(n + '|' + a.key) || []).forEach(add); });
      (shard.ranges.get(a.key) || []).forEach(function (r) {
        if (a.range ? (r.lo <= a.range[1] && r.hi >= a.range[0])
          : a.nums.some(function (n) { return n >= r.lo && n <= r.hi && (n - r.lo) % 2 === 0; })) add(r.i);
      });
    });

    var hasLoc = !!(a.city || a.zip);
    if (pool.length && hasLoc) {
      // only an explicit city/ZIP conflict removes a candidate; a missing locality is "unknown" and stays
      var locs = pool.map(function (h) { return location(a, h.shard, h.i).cls; });
      var kept = pool.filter(function (h, k) { return locs[k] !== 'conflict'; });
      if (kept.length) pool = kept;
      else {
        var cands = pool.map(function (h) {
          var c = evaluate(a, h.shard, h.i); c.quality = 'possible'; return c;
        });
        return { status: 'possible', candidates: cands, note: 'The street and number match, but the city or ZIP on record is different. Pick one only if it is your property.' + uncheckedNote };
      }
    }

    if (!pool.length) {
      var near = [];
      list.forEach(function (shard) {
        var seen = {};
        a.nums.forEach(function (n) {
          (shard.byNum.get(n) || []).forEach(function (i) {
            if (seen[i]) return; seen[i] = 1;
            var sn = shard.streetNorm[shard.rows[i][1]];
            if (!sn.key || dirConflict(a, sn) || !similarKey(a.key, sn.key)) return;
            near.push(candidateOf(shard, i, 'possible', ['street name on record is ' + sn.key + ', you wrote ' + a.key]));
          });
        });
      });
      if (near.length) return { status: 'possible', candidates: near.slice(0, 12), note: 'No exact street match. These are similar; nothing is filled until you pick one.' + uncheckedNote };
      return { status: 'none', candidates: [], note: 'No account with this number and street was found in the county file.' + uncheckedNote };
    }

    var cands2 = pool.map(function (h) { return evaluate(a, h.shard, h.i); });
    cands2.sort(function (x, y) { return (x.quality === y.quality ? 0 : (x.quality === 'exact' ? -1 : 1)); });

    if (cands2.length > 1) return { status: 'ambiguous', candidates: cands2, note: 'More than one account fits this address. Pick the right one; nothing is filled until you do.' };
    var c = cands2[0];
    if (c.market === null) return { status: 'no-value', candidates: cands2, note: 'The county file lists this account but publishes no value for it.' };
    if (c.quality === 'exact' && unchecked.length && !opts.countyFips) {
      c.quality = 'check';
      c.whyList.push('this ZIP also covers ' + unchecked.join(', ') + ', which was not checked');
      c.why = c.whyList.join('; ');
    }
    if (c.quality === 'exact' && a.state && a.state !== 'TX') {   // Texas only: an explicit non-Texas state is never suggested
      c.quality = 'check'; c.whyList.push('your address names the state ' + a.state + ', this version covers Texas only'); c.why = c.whyList.join('; ');
    }
    var sk = a.strict;   // Phase 9: a row that fails the strict address parse is never a suggestion
    if (c.quality === 'exact' && sk && sk.kind === 'blocked') {
      c.quality = 'check'; c.whyList.push('your address names a state other than Texas'); c.why = c.whyList.join('; ');
    }
    if (c.quality === 'exact') return { status: 'auto', candidates: cands2, note: 'One account fits this address.' };
    return { status: 'confirm', candidates: cands2, note: 'One account might fit, but it needs your confirmation: ' + c.why + '.' };
  }

  // Look up one account by id in a prepared shard (used to re-validate a saved pick). Returns a candidate or null.
  function findAccount(shard, id) {
    if (!shard) return null;
    if (!shard.byId) {
      shard.byId = new Map();
      shard.rows.forEach(function (row, i) { shard.byId.set(String(row[4]), i); });
    }
    var i = shard.byId.get(String(id));
    return i === undefined ? null : candidateOf(shard, i, 'picked', []);
  }

  // ---- links (index.json fields only; never contain an address) ----
  function cadSearchLink(meta) { return meta && meta.searchUrl ? safeUrl(meta.searchUrl) : null; }
  function cadRecordLink(meta, id, year) {
    if (!meta || !meta.recordUrl || id === null || id === undefined || id === '') return null;
    var y = year !== undefined && year !== null ? year : meta.taxYear;
    return safeUrl(String(meta.recordUrl).replace(/\{id\}/g, encodeURIComponent(String(id))).replace(/\{year\}/g, encodeURIComponent(String(y === undefined ? '' : y))));
  }

  return { normalizeStreet: normalizeStreet, parseAddress: parseAddress, parseNumText: parseNumText, prepareShard: prepareShard,
    matchAddress: matchAddress, locConflict: locConflict, findAccount: findAccount, safeUrl: safeUrl,
    cadSearchLink: cadSearchLink, cadRecordLink: cadRecordLink, shortCad: shortCad, cadLabel: cadLabel,
    rollShort: rollShort, rollText: rollText, levenshtein: levenshtein };
});
