// SPDX-License-Identifier: AGPL-3.0-only
// MSA Scout - ONE shared locality parser (explicit state text). Pure logic: no DOM, no network.
// Used by both run/cad.js (address matching) and run/scout.js (jurisdiction check of every value source).
// Browser global: ScoutLocality. Node: module.exports.
//
// parseState(text, kind) -> two-letter state code, or '' when no state is stated.
//   kind 'county'  : County-column text: "Gregg County, OK", "Gregg County, Oklahoma", "Gregg, OK", "Texas", "TX".
//   kind 'address' : a whole address. The street line (before the first comma) is NEVER read, so "100 OK ST", "12 Hi Way" and
//                    "Washington St" never produce a state. After the first comma:
//                      - an upper/lower-case 2-letter abbreviation closing the last segment ("Tyler, TX 75601", "Tyler TX");
//                      - a spelled-out state ("Tyler, New York", "Tyler, Oklahoma 75601") that is the whole last segment and has a city
//                        segment before it or a ZIP after it ("1 A St, New York" is NOT a state), or a city+state tail with a ZIP after it
//                        ("Tyler Oklahoma 75601");
//                      - with no comma at all: only "ST 12345" at the very end.
//   Trailing country text ("USA", "U.S.A.", "US", "United States", "United States of America") is removed first.
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.ScoutLocality = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  var STATE_NAMES = { AL: 'Alabama', AK: 'Alaska', AZ: 'Arizona', AR: 'Arkansas', CA: 'California', CO: 'Colorado', CT: 'Connecticut', DE: 'Delaware',
    DC: 'District of Columbia', FL: 'Florida', GA: 'Georgia', HI: 'Hawaii', ID: 'Idaho', IL: 'Illinois', IN: 'Indiana', IA: 'Iowa', KS: 'Kansas',
    KY: 'Kentucky', LA: 'Louisiana', ME: 'Maine', MD: 'Maryland', MA: 'Massachusetts', MI: 'Michigan', MN: 'Minnesota', MS: 'Mississippi',
    MO: 'Missouri', MT: 'Montana', NE: 'Nebraska', NV: 'Nevada', NH: 'New Hampshire', NJ: 'New Jersey', NM: 'New Mexico', NY: 'New York',
    NC: 'North Carolina', ND: 'North Dakota', OH: 'Ohio', OK: 'Oklahoma', OR: 'Oregon', PA: 'Pennsylvania', RI: 'Rhode Island', SC: 'South Carolina',
    SD: 'South Dakota', TN: 'Tennessee', TX: 'Texas', UT: 'Utah', VT: 'Vermont', VA: 'Virginia', WA: 'Washington', WV: 'West Virginia',
    WI: 'Wisconsin', WY: 'Wyoming',
    PR: 'Puerto Rico', GU: 'Guam', VI: 'Virgin Islands', AS: 'American Samoa', MP: 'Northern Mariana Islands' };
  var NAME_TO_CODE = {};
  Object.keys(STATE_NAMES).forEach(function (c) { NAME_TO_CODE[STATE_NAMES[c].toUpperCase()] = c; });
  var NAMES_LONG_FIRST = Object.keys(NAME_TO_CODE).sort(function (a, b) { return b.length - a.length; });

  var ZIP_TAIL = /\s*\d{5}(?:-\d{4})?$/;
  var COUNTRY = /(?:^|[\s,]+)(?:UNITED STATES(?: OF AMERICA)?|U\.\s?S\.(?:\s?A\.?)?|USA|US)[\s.,]*$/;

  function norm(t) { return String(t === null || t === undefined ? '' : t).toUpperCase().replace(/\s+/g, ' ').trim(); }
  function stripCountry(s) {
    var prev, m;
    do {
      prev = s; m = COUNTRY.exec(s);
      if (m && m.index > 0) s = s.slice(0, m.index).replace(/[\s,]+$/, '');
    } while (s !== prev);
    return s;
  }
  // Abbreviation or full name (upper-case input) -> code, or ''.
  function codeOf(x) {
    x = String(x || '').replace(/\.+$/, '').trim();
    if (STATE_NAMES.hasOwnProperty(x)) return x;
    return NAME_TO_CODE.hasOwnProperty(x) ? NAME_TO_CODE[x] : '';
  }
  // A whole text that is only a state ("Texas", "tx", "New York", "OK, USA") -> code, or ''.
  function normalizeStateName(text) { return codeOf(stripCountry(norm(text)).replace(ZIP_TAIL, '')); }

  // Spelled-out state at the END of base (after a city prefix): returns code or ''.
  function nameSuffix(base) {
    for (var i = 0; i < NAMES_LONG_FIRST.length; i++) {
      var n = NAMES_LONG_FIRST[i];
      if (base.length > n.length + 1 && base.slice(-n.length - 1) === ' ' + n) return NAME_TO_CODE[n];
    }
    return '';
  }

  // ---- Phase 8: ANY non-Texas state token blocks (names and 2-letter codes, whole tokens, case-insensitive) ----
  var ROUTE_TYPES = { CR: 1, FM: 1, HWY: 1, HIGHWAY: 1, SH: 1, RTE: 1, ROUTE: 1, SPUR: 1, RM: 1, RR: 1, PR: 1 };
  var ROUTE_PREFIX = { COUNTY: 1, CO: 1, CNTY: 1, PRIVATE: 1, PVT: 1, STATE: 1, FARM: 1, RANCH: 1, RURAL: 1 };
  var STREET_TYPES = {};
  ('ST STREET DR DRIVE RD ROAD LN LANE AVE AV AVENUE BLVD BOULEVARD CT COURT CIR CIRCLE CIRC PL PLACE WAY TRL TRAIL PKWY PARKWAY ' +
    'HWY HIGHWAY FM CR SH RTE ROUTE LOOP TER TERRACE CV COVE BND BEND XING CROSSING PATH RUN SQ SQUARE PT POINT RDG RIDGE HL HILL ' +
    'ALY ALLEY EXPY FWY FREEWAY PIKE PLZ PLAZA TRCE PASS GLEN GRV GROVE SPUR').split(' ').forEach(function (w) { STREET_TYPES[w] = 1; });
  // Both a street type and a state code: at the very end, after an earlier street type, it is the state ("1 A St Tyler CT").
  var TYPE_IS_STATE = { CT: 1 };
  var TX_COUNTY_NAMES = { WASHINGTON: 1, COLORADO: 1 };
  var NAME_TOKENS = [];   // {code, toks}, longest first, TX excluded
  Object.keys(STATE_NAMES).forEach(function (c) { if (c !== 'TX') NAME_TOKENS.push({ code: c, toks: STATE_NAMES[c].toUpperCase().split(' ') }); });
  NAME_TOKENS.sort(function (a, b) { return b.toks.length - a.toks.length; });
  var ZIP_TOKEN = /^\d{5}(?:-\d{4})?$/;

  function words(s) { return s.replace(/[^A-Z0-9]+/g, ' ').trim().split(' ').filter(Boolean); }
  function foldDots(s) { return s.replace(/\bD\.\s?C\b\.?/g, 'DC').replace(/\b([A-Z])\.\s?([A-Z])\b\.?/g, '$1$2'); }

  // Index of the last street-type word, or -1. Never index 0 (a street needs a name).
  function lastTypeIdx(tokens) {
    var idx = [], i;
    for (i = 1; i < tokens.length; i++) if (STREET_TYPES[tokens[i]]) idx.push(i);
    if (!idx.length) return -1;
    var k = idx[idx.length - 1], j = k + 1;
    if (idx.length > 1 && TYPE_IS_STATE[tokens[k]]) {
      while (j < tokens.length && ZIP_TOKEN.test(tokens[j])) j++;
      if (j >= tokens.length) { idx.pop(); k = idx[idx.length - 1]; }
    }
    return k;
  }
  // The number after "FM", "CR", "HWY", "County Road" is part of the street name ("100 CR 12345"), never a ZIP.
  function absorbRouteNumber(tokens, k) {
    var t = tokens[k], n = tokens[k + 1];
    if (n === undefined || !/^\d{1,5}[A-Z]?$/.test(n)) return k;
    if (ROUTE_TYPES[t] || ((t === 'ROAD' || t === 'RD') && ROUTE_PREFIX[tokens[k - 1]])) return k + 1;
    return k;
  }
  // Non-street tokens of an address (hyphens kept so ZIP+4 survives).
  //   comma present : text before the first comma is the street, except words after its last street-type word.
  //   no comma      : house number .. last street-type word is the street; with no street-type word only the leading house number is.
  function addressRest(text) {
    var s = foldDots(stripCountry(norm(text))), ci = s.indexOf(','), pre = ci >= 0 ? s.slice(0, ci) : s, post = ci >= 0 ? s.slice(ci + 1) : '';
    var t = pre.split(/[^A-Z0-9#-]+/).filter(Boolean), k = lastTypeIdx(t), cut;
    if (k >= 0) cut = absorbRouteNumber(t, k) + 1;
    else if (ci >= 0) cut = t.length;
    else cut = (t.length > 1 && /^\d/.test(t[0])) ? 1 : 0;
    return t.slice(cut).concat(post.split(/[^A-Z0-9#-]+/).filter(Boolean));
  }

  // ---- units: "#5", "# 5", "Apt 5", "Unit 75601" ... A unit value is NEVER a ZIP. ----
  var UNIT_WORDS = { NO: 1, APT: 1, APARTMENT: 1, UNIT: 1, STE: 1, SUITE: 1, BLDG: 1, BUILDING: 1, LOT: 1, TRLR: 1, RM: 1, ROOM: 1, FL: 1, FLOOR: 1, SPC: 1, SPACE: 1 };
  // Remove designator+value pairs wherever they sit. "FL" is also Florida: it is a unit designator only when its value is short and not a ZIP.
  function removeUnits(tokens) {
    var out = [], units = [], i, t, n;
    for (i = 0; i < tokens.length; i++) {
      t = tokens[i];
      if (t === '#') { if (i + 1 < tokens.length) { units.push(tokens[i + 1]); i++; } continue; }
      if (t.charAt(0) === '#' && t.length > 1) { units.push(t.slice(1)); continue; }
      n = tokens[i + 1];
      if (UNIT_WORDS[t] && n !== undefined && /^[A-Z0-9][A-Z0-9-]*$/.test(n) && !(t === 'FL' && (ZIP_TOKEN.test(n) || n.length > 4))) { units.push(n); i++; continue; }
      out.push(t);
    }
    return { tokens: out, units: units };
  }

  function firstNonTexas(tokens, countyKind) {
    for (var i = 0; i < tokens.length; i++) {
      var hit = null, code = '', len = 1, isName = false, t = tokens[i], n, q, nt, ok;
      for (n = 0; n < NAME_TOKENS.length && !hit; n++) {
        nt = NAME_TOKENS[n].toks; ok = i + nt.length <= tokens.length;
        for (q = 0; ok && q < nt.length; q++) if (tokens[i + q] !== nt[q]) ok = false;
        if (ok) { hit = NAME_TOKENS[n]; len = nt.length; isName = true; }
      }
      if (hit) code = hit.code;
      else if (/^[A-Z]{2}$/.test(t) && t !== 'TX' && STATE_NAMES.hasOwnProperty(t)) code = t;
      if (!code) continue;
      // A 2-letter CODE is the state only in the trailing zone (nothing, a ZIP, or another state token after it): "La Porte", "De Soto" are cities.
      if (!isName && !tokens.slice(i + 1).every(function (x) { return /^\d{4,5}$/.test(x) || x === 'TEXAS' || (x.length === 2 && STATE_NAMES.hasOwnProperty(x)); })) continue;
      if (isName) {
        var nx = tokens[i + len];
        if (nx === 'TX' || nx === 'TEXAS') { i += len - 1; continue; }                                  // a place named "Nevada, TX"
        if (STREET_TYPES[nx] && !(nx === 'CT' && i + len + 1 >= tokens.length)) { i += len - 1; continue; }   // "Washington Ave" in a later segment is a street
        var nm = tokens.slice(i, i + len).join(' ');
        if ((nx === 'COUNTY' || nx === 'PARISH') && TX_COUNTY_NAMES[nm]) { i += len - 1; continue; }   // Washington / Colorado County
        if (countyKind && tokens.length === len && TX_COUNTY_NAMES[nm]) return '';                       // bare "Washington" county text
      }
      if (code === 'WA' && tokens[i + len] === 'DC') return 'DC';                                        // "Washington DC"
      return code;
    }
    return '';
  }

  // ANY non-Texas state name/abbreviation in County-column text, or in the non-street part of an address -> its code, else ''.
  function nonTexasState(text, kind) {
    var s = stripCountry(norm(text));
    if (!s) return '';
    if (kind === 'county') return firstNonTexas(words(foldDots(s.replace(/,/g, ' '))), true);
    return firstNonTexas(words(foldDots(addressRest(text).join(' '))), false);
  }

  // The ZIP of an address: the LAST 5-digit / ZIP+4 token AFTER the street portion; a house number is never a ZIP.
  function zipFromAddress(text) {
    var s = stripCountry(norm(text)), z = '', one = s.split(/[^A-Z0-9-]+/).filter(Boolean);
    if (one.length === 1) return ZIP_TOKEN.test(one[0]) ? one[0].slice(0, 5) : '';
    // "TX75601" (state glued to the ZIP) still counts: the ZIP token is the digits after a 2-letter prefix
    // the glued prefix must be a REAL US state / territory code ("AB75601" is not a ZIP; "OK75601" and "TX75601" are)
    removeUnits(addressRest(text)).tokens.forEach(function (w) { var m = /^([A-Z]{2})?(\d{5}(?:-\d{4})?)$/.exec(w); if (m && (!m[1] || STATE_NAMES.hasOwnProperty(m[1]))) z = m[2].slice(0, 5); });
    return z;
  }

  function legacyParseState(text, kind) {
    var s = stripCountry(norm(text));
    if (!s) return '';
    var ci = s.indexOf(','), segs, last, base, hasZip, c, m;
    if (kind === 'county') {
      segs = s.split(',').map(function (x) { return x.trim(); }).filter(Boolean);
      last = segs[segs.length - 1] || '';
      base = last.replace(ZIP_TAIL, '').replace(/\.+$/, '').trim();
      c = codeOf(base);
      if (c) return c;
      if (segs.length === 1) { m = /\bCOUNTY\s+([A-Z ]+)$/.exec(base); if (m) return codeOf(m[1]); return ''; }
      m = /^(?:.*\s)?([A-Z]{2})$/.exec(base);
      c = m ? codeOf(m[1]) : '';
      return c || nameSuffix(base);
    }
    // address
    if (ci < 0) {
      m = /(?:^|\s)(TEXAS|[A-Z]{2})\s*\d{5}(?:-\d{4})?\.?$/.exec(s);
      c = m ? codeOf(m[1]) : '';
      return c || (NAME_TO_CODE.hasOwnProperty(s.replace(/\.+$/, '')) ? NAME_TO_CODE[s.replace(/\.+$/, '')] : '');
    }
    segs = s.slice(ci + 1).split(',').map(function (x) { return x.trim(); }).filter(Boolean);
    if (!segs.length) return '';
    last = segs[segs.length - 1];
    hasZip = ZIP_TAIL.test(last.replace(/\.+$/, ''));
    base = last.replace(/\.+$/, '').replace(ZIP_TAIL, '').trim();
    m = /^(?:.*\s)?([A-Z]{2})$/.exec(base);
    c = m ? codeOf(m[1]) : '';
    if (c) return c;
    if (NAME_TO_CODE.hasOwnProperty(base)) return (segs.length >= 2 || hasZip) ? NAME_TO_CODE[base] : '';
    c = nameSuffix(base);
    return c && (hasZip || c === 'TX') ? c : '';
  }

  // Combined: any non-Texas state token wins; otherwise the older context rules (which can still say 'TX').
  function parseState(text, kind) {
    var nt = nonTexasState(text, kind);
    if (nt) return nt;
    if (kind === 'county' && TX_COUNTY_NAMES[stripCountry(norm(text)).replace(/[,.\s]+$/, '')]) return '';
    return legacyParseState(text, kind);
  }

  // ---- parseStrict: is this ADDRESS text usable as a Texas address? (addresses only; County-column text uses nonTexasState) ----
  var ROUTE_NAMES = { FM: 1, CR: 1, HWY: 1, HIGHWAY: 1, SH: 1, US: 1, IH: 1, I: 1, RM: 1, RR: 1, RTE: 1, ROUTE: 1, SPUR: 1, LOOP: 1, PR: 1, BU: 1, SL: 1 };
  function strictResult(kind, o, usable, reason) {
    return { usable: !!usable, kind: kind, number: o.number || '', street: o.street || '', unit: o.unit || '', city: o.city || '', state: o.state || '',
      zip: o.zip || '', nonTx: o.nonTx || '', structured: !!o.structured, reason: reason || '' };
  }
  function parseStrict(text, opts) {
    opts = opts || {};
    var s = foldDots(stripCountry(norm(text))).replace(/\.+(?=\s|,|$)/g, ''), o = {};
    var zc = String(opts.zipCell === undefined || opts.zipCell === null ? '' : opts.zipCell).trim();
    var zipCell = /^\d{5}(?:-\d{4})?$/.test(zc) ? zc.slice(0, 5) : '';
    if (!s || /^[\d\s-]+$/.test(s)) return strictResult('bare', o, false, 'digits only: not an address');
    var T = s.replace(/#/g, ' # ').replace(/&/g, ' AND ').replace(/,/g, ' , ').split(/\s+/).filter(Boolean), tok = [], commaAfter = {}, i, k, e = -1, L, rest;
    for (i = 0; i < T.length; i++) {
      if (T[i] === ',') { if (tok.length) commaAfter[tok.length - 1] = true; }
      else { var w = T[i].replace(/^[^A-Z0-9#]+|[^A-Z0-9#]+$/g, ''); if (w) tok.push(w); }
    }
    var hasNum = tok.length > 0 && /^\d+[A-Z]?(?:[-\/]\d+[A-Z]?)*$/.test(tok[0]) && !commaAfter[0];
    var nEnd = 1;   // multi-number leads: "127/129", "127 & 129", "127 1/2", "127 L & 129 R" are all ONE street-number group
    if (hasNum) {
      for (;;) {
        var a0 = tok[nEnd], a1 = tok[nEnd + 1];
        if (a0 === undefined || commaAfter[nEnd - 1]) break;
        if (a0 === '&' || a0 === 'AND') { if (a1 !== undefined && /^\d/.test(a1)) { nEnd += 2; continue; } break; }
        if (/^\d+\/\d+$/.test(a0)) { nEnd++; continue; }
        if (/^[LR]$/.test(a0) && (a1 === '&' || a1 === 'AND')) { nEnd++; continue; }
        break;
      }
    }
    if (hasNum) {
      o.number = tok.slice(0, nEnd).join(' ');
      L = tok.length;   // the street is searched before the first unit designator (index >= 2) and before the first comma
      for (i = nEnd + 1; i < tok.length; i++) {
        if (tok[i].charAt(0) === '#' || (UNIT_WORDS[tok[i]] && removeUnits(tok.slice(i, i + 2)).units.length)) { L = i; break; }
      }
      for (i = nEnd; i < L; i++) if (commaAfter[i]) { L = i + 1; break; }
      k = lastTypeIdx(tok.slice(nEnd - 1, L)); if (k >= 0) k += nEnd - 1;   // index 0 of the slice is the last number token, never a street word
      if (k >= 0) e = absorbRouteNumber(tok, k);
      for (i = nEnd; i + 1 < L; i++) if (ROUTE_NAMES[tok[i]] && /^\d{1,5}[A-Z]?$/.test(tok[i + 1]) && i + 1 > e) e = i + 1;
      if (e < nEnd + 1) e = -1;   // a street needs a name AND a type (or a route name AND its number)
    }
    if (e >= nEnd + 1) { o.structured = true; o.street = tok.slice(nEnd, e + 1).join(' '); rest = tok.slice(e + 1); }
    else rest = tok.slice(hasNum ? nEnd : 0);
    var ru = removeUnits(rest), tail = ru.tokens.slice(), cand, m, st = '', zip = '';
    o.unit = ru.units.join('/');
    // ANY non-Texas state anywhere: shared address logic, the tail words (units removed), and the unit values themselves
    cand = nonTexasState(text, 'address') || firstNonTexas(words(tail.join(' ')), false);
    tail.forEach(function (x) {   // a state code glued to its ZIP ("OK75601")
      var g = /^([A-Z]{2})\d{5}(?:-\d{4})?$/.exec(x);
      if (!cand && g && g[1] !== 'TX' && STATE_NAMES.hasOwnProperty(g[1])) cand = g[1];
    });
    for (i = 0; i < ru.units.length && !cand; i++) {
      var uw = words(ru.units[i]);
      if (uw.length === 1 && uw[0].length === 2 && uw[0] !== 'TX' && STATE_NAMES.hasOwnProperty(uw[0])) cand = uw[0];
    }
    if (cand) { o.nonTx = cand; return strictResult('blocked', o, false, 'names a state other than Texas (' + cand + ')'); }
    if (!hasNum) return strictResult('incomplete', o, false, 'no street number');
    if (!o.structured) return strictResult('incomplete', o, false, 'no street name with a street type');
    // tail = [city...] [TX|TEXAS] [ZIP]
    m = tail.length ? /^(?:TX)?(\d{5})(?:-\d{4})?$/.exec(tail[tail.length - 1]) : null;
    if (m) { zip = m[1]; if (/^TX/.test(tail[tail.length - 1])) { st = 'TX'; } tail.pop(); }
    if (!st && tail.length && (tail[tail.length - 1] === 'TX' || tail[tail.length - 1] === 'TEXAS')) { st = 'TX'; tail.pop(); }
    if (tail.some(function (x) { return /\d/.test(x); })) return strictResult('incomplete', o, false, 'locality could not be read');
    o.city = tail.join(' '); o.zip = zip || zipCell;
    if (st === 'TX' && o.city) { o.state = 'TX'; return strictResult('full', o, true); }
    if (!o.zip) return strictResult('incomplete', o, false, st ? 'city missing' : 'no state or ZIP');
    if (typeof opts.zipTexas !== 'function') return strictResult('zip-only', o, false, 'needs ZIP check');
    if (opts.zipTexas(o.zip)) { o.state = st; return strictResult('zip-only', o, true); }
    return strictResult('incomplete', o, false, 'ZIP is not in the Texas ZIP table');
  }

  return { parseStrict: parseStrict, parseState: parseState, nonTexasState: nonTexasState, zipFromAddress: zipFromAddress, normalizeStateName: normalizeStateName, STATE_NAMES: STATE_NAMES };
});
