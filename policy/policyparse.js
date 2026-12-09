// SPDX-License-Identifier: AGPL-3.0-only
// Landlord/homeowner policy declarations parser. Pure functions: no DOM, no network, no storage.
// Every field: {value, display, confidence:'high'|'medium'|'low'|'unknown', page, line, evidence, source, signals}.
// Unknown => value null. Nothing is ever defaulted or guessed; computed values are labeled and 'low'.
// Confidence is DERIVED: 'high' needs (a) a labelled row, (b) validation, (c) an agreeing second signal.
// OCR pages and generic-carrier values never exceed 'medium'; material OCR fields carry needsConfirmation.
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory(require('./redact.js'), require('./doctype.js'));
  else root.PolicyParse = factory(root.PolicyRedact, root.PolicyDocType);
})(typeof self !== 'undefined' ? self : this, function (Redact, DocType) {
  'use strict';

  // ---------- small helpers ----------
  // Money kinds: 'dollar' ($ printed), 'comma' (thousands commas), 'bare' (digits only).
  // "$250 000", "$384, 800" and "$ 471,000" are full amounts.
  const MONEY_RE = /\$\s*\d{1,3}(?:\s*,\s*\d{3})+(?:\.\d{1,2})?(?![\d,])|\$\s*\d{1,3}(?:\s\d{3})+(?:\.\d{1,2})?(?![\d,])|\$\s*\d+(?:\.\d{1,2})?(?!\d)|(?<![\d,.])\d{1,3}(?:\s*,\s*\d{3})+(?:\.\d{1,2})?(?![\d,])|(?<![\d.,])\d{3,}(?:\.\d\d)?(?![\d.]*\d)(?!\s*%)/;
  const FORM_RE = /\b([A-Z]{2})\s*[-=_]\s*(\d{4}(?:\.\d)?)\b/;
  const ISO_FORM_RE = /^([A-Z]{2})\s(\d{2})\s(\d{2})\b\s*(.*)$/;
  const MONTHS = { JAN: 1, FEB: 2, MAR: 3, APR: 4, MAY: 5, JUN: 6, JUL: 7, AUG: 8, SEP: 9, OCT: 10, NOV: 11, DEC: 12 };
  // groups: 1 month name; 2,3 day + year ("NOV 25 2027"); 4,5 merged day+year from OCR ("NOV 252026"); 6,7,8 numeric m/d/y
  const DATE_RE = /\b(JAN|FEB|MAR|APR|MAY|JUN|JUL|AUG|SEP|OCT|NOV|DEC)[A-Z]*\.?\s+(?:(\d{1,2}),?\s+(\d{4})\b|(0[1-9]|[12]\d|3[01])((?:19|20)\d{2})\b)|\b(\d{1,2})[\/-](\d{1,2})[\/-](\d{4}|\d{2})\b/gi;
  const BANNER_RE = /SAMPLE - INVENTED DATA/i;
  const US_STATES = ['AL', 'AK', 'AZ', 'AR', 'CA', 'CO', 'CT', 'DE', 'DC', 'FL', 'GA', 'HI', 'ID', 'IL', 'IN', 'IA', 'KS', 'KY', 'LA', 'ME', 'MD', 'MA', 'MI', 'MN', 'MS', 'MO', 'MT', 'NE', 'NV', 'NH', 'NJ', 'NM', 'NY', 'NC', 'ND', 'OH', 'OK', 'OR', 'PA', 'RI', 'SC', 'SD', 'TN', 'TX', 'UT', 'VT', 'VA', 'WA', 'WV', 'WI', 'WY', 'PR', 'GU', 'VI', 'AS', 'MP'];
  const STATE_ALT = US_STATES.join('|');

  function parseMoney(s) {
    if (s == null) return null;
    let t = String(s).replace(/[$\s]*$/, '').replace(/^\s*\$?\s*/, '').trim();
    t = t.replace(/\s*,\s*/g, ',');
    if (/^\d{1,3}( \d{3})+$/.test(t)) t = t.replace(/ /g, ',');
    if (/^\d{1,3}(,\d{3})+(\.\d{1,2})?$/.test(t) || /^\d+(\.\d{1,2})?$/.test(t) || /^\.\d{1,2}$/.test(t)) return Number(t.replace(/,/g, ''));
    return null;
  }
  function findMoney(s) {
    const m = MONEY_RE.exec(s || '');
    if (!m) return null;
    const n = parseMoney(m[0]);
    if (n == null) return null;
    return { n, kind: m[0].trim().charAt(0) === '$' ? 'dollar' : /,/.test(m[0]) ? 'comma' : 'bare', index: m.index, end: m.index + m[0].length };
  }
  const firstMoney = s => { const m = findMoney(s); return m ? m.n : null; };
  function allMoney(s) {
    const re = new RegExp(MONEY_RE.source, 'g'), out = []; let m;
    while ((m = re.exec(s || ''))) { const n = parseMoney(m[0]); if (n != null) out.push({ n, index: m.index, end: m.index + m[0].length }); }
    return out;
  }
  // form codes such as FE-8443 / HW-2143 must never be read as dollar amounts
  const stripFormCodes = s => String(s).replace(/\b[A-Z]{2,3}-\d{3,5}(?:\.\d)?\b/g, ' ');
  const fmtc = n => n == null ? '' : '$' + n.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  const fmt = n => n == null ? '' : '$' + n.toLocaleString('en-US', { minimumFractionDigits: Number.isInteger(n) ? 0 : 2, maximumFractionDigits: 2 });

  function validDate(y, m, d) {
    if (!Number.isInteger(y) || !Number.isInteger(m) || !Number.isInteger(d) || y < 1900 || y > 2200 || m < 1 || m > 12 || d < 1) return false;
    const leap = (y % 4 === 0 && y % 100 !== 0) || y % 400 === 0;
    return d <= [31, leap ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31][m - 1];
  }
  function parseDate(s) {
    DATE_RE.lastIndex = 0;
    const m = DATE_RE.exec(String(s || ''));
    return m ? dateFromMatch(m) : null;
  }
  function dateFromMatch(m) {
    let y, mo, d;
    let merged = false;
    if (m[1]) { mo = MONTHS[m[1].toUpperCase()]; if (m[4]) { d = +m[4]; y = +m[5]; merged = true; } else { d = +m[2]; y = +m[3]; } }
    else { mo = +m[6]; d = +m[7]; y = +m[8]; if (m[8].length === 2) y += 2000; }
    if (!validDate(y, mo, d)) return null;   // impossible calendar dates (Feb 30) are never accepted
    return { y, m: mo, d, merged, iso: `${y}-${String(mo).padStart(2, '0')}-${String(d).padStart(2, '0')}` };
  }
  function parseTerm(line) {
    const out = []; let m; DATE_RE.lastIndex = 0;
    while ((m = DATE_RE.exec(line || ''))) { const d = dateFromMatch(m); if (d) out.push(d); }
    return out.length >= 2 ? { start: out[0], end: out[1] } : null;
  }
  const rawDateCount = line => { DATE_RE.lastIndex = 0; return (String(line || '').match(DATE_RE) || []).length; };
  const dayNum = iso => Date.UTC(+iso.slice(0, 4), +iso.slice(5, 7) - 1, +iso.slice(8, 10)) / 86400000;

  function normalizeOcr(line) {
    return String(line)
      .replace(/[“”°]/g, '').replace(/[‘’]/g, "'")
      .replace(/\bSection\s+(?:Il|II|lI|ll)(?![A-Za-z0-9])/g, 'Section II')
      .replace(/\bSection\s+[|lI1](?![A-Za-z0-9])/g, 'Section I')
      .replace(/\b([A-Z]{2})\s*[=_]\s*(\d{4})\b/g, '$1-$2')
      .replace(/^[\s—–_=|~-]+/, '').replace(/[\s—–_=|~]+$/, '')
      .replace(/\s+[gRq]$/, '').replace(/\s+[=:.]+$/, '')
      .replace(/\s+/g, ' ').trim();
  }
  // OCR'd routing code after a named-insured line: " -GE- 7", " -G\V- .", " -GA- K", " -GH-| »"
  const CODE_SUFFIX_RE = /\s+-\s?[A-Za-z\\/|]{1,3}\s?-[|\s]*(?:\S[|\s]*)?$/;
  const PERSONAL_CODED_RE = /^[A-Z][A-Z'.-]+,\s+[A-Z][A-Z .'-]*[A-Z]\s+-\s?[A-Za-z\\/|]{1,3}\s?-[|\s]*(?:\S[|\s]*)?$/;
  const last4 = s => { const a = String(s || '').replace(/[^A-Za-z0-9]/g, ''); return a.length >= 4 ? a.slice(-4) : null; };
  function classifyInsured(name) {
    if (!name) return null;
    if (/\b(LLC|L\.L\.C\.)/i.test(name)) return 'LLC';
    if (/\bTrust\b/i.test(name)) return 'Trust';
    if (/\b(Inc|Corp|Corporation|LP|LLP|Company)\b\.?/i.test(name)) return 'Corporation';
    if (/^[A-Za-z'.-]+,\s+\S+/.test(name) || /^\S+(\s+\S+)+$/.test(name)) return 'Individual';
    return null;
  }
  function normalizeForm(prefix, num) { return (prefix === 'EP' || prefix === 'FP') ? 'FE-' + num : prefix + '-' + num; }

  // ---------- carriers ----------
  const CARRIERS = [
    ['statefarm', /State\s*Farm/i, 'State Farm'], ['allstate', /Allstate/i, 'Allstate'], ['foremost', /Foremost/i, 'Foremost'],
    ['americanmodern', /American Modern/i, 'American Modern'], ['steadily', /Steadily|Obsidian/i, 'Steadily'],
    ['travelers', /Travelers/i, 'Travelers'], ['tfpa', /Texas FAIR Plan/i, 'Texas FAIR Plan'],
    ['nationallloyds', /National Lloyds/i, 'National Lloyds'], ['germania', /Germania/i, 'Germania'],
  ];
  function detectCarrier(pages) {
    const text = pages.slice(0, 2).map(p => p.text).join('\n');
    let best = null, bestN = 0, tie = false;
    for (const [key, re, name] of CARRIERS) {
      const n = (text.match(new RegExp(re.source, 'gi')) || []).length;
      if (n > bestN) { best = { key, name }; bestN = n; tie = false; } else if (n && n === bestN) tie = true;
    }
    return best && !tie ? best : { key: 'generic', name: null, tie };
  }

  // Label tables: per-carrier extras merge over generic. Adding a carrier = adding a row here.
  const L = {
    covA: [/(?:Coverage\s+A\b\s*[-–:]?\s*(?:Dwelling)?|\bA\s+Dwelling\b(?!\s+Ext)|Dwelling Protection|^Dwelling(?!\s+(?:Ext|Property|Pol)))/i],
    otherStructures: [/(?:Coverage\s+B\b\s*[-–:]?\s*(?:Other Structures)?|Other Structures(?: Protection)?|Dwelling Extension)/i],
    personalProperty: [/(?:Coverage\s+C\b\s*[-–:]?\s*(?:Personal Property|Contents)?|Personal Property(?: Protection)?|Business Personal Property|\bContents\b)/i],
    lossOfRents: [/(?:\bC\s+Loss of Rents?|Loss of Rents?|Fair Rental Value|\bD\s+Rental Value|Rental Value|Rental Income|Rent Loss)/i],
    lossOfUse: [/(?:\bC\s+Loss of Use|Coverage\s+D\s*[-–:]?\s*Loss of Use|Additional Living Expense|Loss of Use)/i],
    liability: [/(?:\bL\s+(?:Business|Personal) Liab\w*|Coverage\s+L\b\s*[-–:]?\s*(?:Personal Liability)?|(?:Personal|Business|Premises) Liability|Family Liability Protection|Liability (?:Limit|Coverage))/i],
    liabilityAggregate: [/\(?annual aggregate\)?/i, /\baggregate\b/i],
    medPay: [/(?:\bM\s+Medical Payments?|Coverage\s+(?:M|F)\b\s*[-–:]?\s*(?:Medical Payments?)?|Guest Medical Protection|Medical Payments?)/i],
  };
  const LIMIT_KEYS = ['covA', 'otherStructures', 'personalProperty', 'lossOfRents', 'lossOfUse', 'liability', 'liabilityAggregate', 'medPay'];
  // global copies (so '^' only matches at line start and we can search from an offset)
  const GL = {}; LIMIT_KEYS.forEach(k => { GL[k] = L[k].map(re => new RegExp(re.source, 'gi')); });
  function nextLabelStart(text, from, ownKey) {
    let best = text.length;
    for (const k of LIMIT_KEYS) {
      if (k === ownKey) continue;
      for (const g of GL[k]) { g.lastIndex = from; const m = g.exec(text); if (m && m.index < best) best = m.index; }
    }
    return best;
  }
  const MATERIAL = new Set(['covA', 'otherStructures', 'personalProperty', 'lossOfRents', 'lossOfRentsMonths', 'lossOfUse', 'liability', 'liabilityAggregate', 'medPay',
    'allPerilsPct', 'allPerilsAmount', 'windHailPct', 'windHailAmount', 'termStart', 'termEnd', 'annualPremium', 'amountDue', 'feesTotal']);
  // words that make a line conditional / negated: such a line is quoted, never turned into a status
  const COND_RE = /does not apply|not apply|\bunless\b|\bif\b|\bexcept\b|only while|only when|\bwhile\b|\bwhen\b|subject to|\bonly\b|\bnot\b|\bno\b|\bnever\b|provided|older than|after \d|\bover\b/i;
  const EXCL_WORD = /exclusion|excluded|excludes|does not cover/i;
  const EXCL_DENY = /does not apply|not apply|\bunless\b|\bif\b|\bexcept\b|only while|only when|limited|coverage endorsement|\b(?:flood|mold)\s+coverage\b/i;
  const RANGES = { covA: [20000, 20000000, 'Coverage A'], liability: [10000, Infinity, 'Liability'], medPay: [100, 100000, 'Medical payments'] };
  const PARTY_STOP = /FOR INFORMATION|INFORMATIONAL|PURPOSES|\bONLY\b|NOTICE|\bCOPY\b|\bSEE\b|ATTACHED|\bBELOW\b|\bN\/A\b/i;
  // D3: words that mark an amount as something other than a coverage limit. A label segment holding one before its first amount is not a limit candidate.
  const SEG_KW = /\b(?:premiums?|rates?|charges?|fees?|deductibles?|sub-?limits?|factors?|credits?|surcharges?|discounts?|tax(?:es)?|assessments?|installments?|due)\b/i;
  // 5.2: NONLIMIT_KW = the amount is something other than a limit (row rejected: plain Not found, unless it also holds two amounts => competing).
  const NONLIMIT_KW = /\b(?:premiums?|rates?|deductibles?|coinsurance|surcharges?|discounts?|factors?|charges?|fees?|tax(?:es)?|assessments?|installments?|due|minimums?|earned|commissions?|refunds?|balances?|billed|invoiced?|valuations?|appraised|market\s+values?)\b/i;   // 6.5: broadened
  // 5.2: AMBIG_KW = more than one meaning for the amount: the row is NOT filled; competing {page,count} is set ("Several amounts found").
  const AMBIG_KW = /\b(?:or|up\s+to(?!\s+\d+\s*(?:months?|days?|years?)\b)|not\s+to\s+exceed|no\s+more\s+than|caps?|capped|max(?:imum)?|sub-?limits?|loss\s+limits?|credits?)\b|\$\s*[\d,.]+\s*\/|\/\s*\$/i;
  // 6.3/6.5: QUAL_KW = a qualifier that makes the amount conditional (up to / not to exceed / maximum / cap ...): one amount => plain Not found, two or more => competing.
  const QUAL_KW = /\b(?:up\s+to(?!\s+\d+\s*(?:months?|days?|years?)\b)|not\s+to\s+exceed|no\s+more\s+than|caps?|capped|max(?:imum)?|sub-?limits?|loss\s+limits?)\b/i;
  // 6.5: a percent printed as a qualifier of a limit: inside parentheses, or "N% of ..." after the amount
  const PCT_QUAL = /\([^)]*\d\s*%[^)]*\)|\d\s*%\s*of\b/i;
  // 6.3: an amount that applies to one named location / building / premises only
  const LOC_RE = /\b(?:Location|Loc\.?|Building|Bldg\.?|Premises)\s*(?:No\.?|#)?\s*\d+\b|\b(?:Location|Building|Premises)\s+only\b/i;
  const AMBIG_OTHER = /\b(?:or|credits?)\b|\$\s*[\d,.]+\s*\/|\/\s*\$/i;   // ambiguity words that are not qualifiers
  const ACV_RC = /(?:Actual\s+Cash\s+Value|ACV|(?:Extended\s+)?Replacement\s+Cost|RCV)(?:\s*(?:\/|or|and|&)\s*(?:Actual\s+Cash\s+Value|ACV|(?:Extended\s+)?Replacement\s+Cost|RCV))*/gi;
  const stripAcv = x => String(x).replace(ACV_RC, ' ');
  const beforeLabel = x => String(x).replace(/^[\s\S]*\d[\d,.]*\s*%?/, '');   // 5.2: words printed before the label on the same row, after the last amount (an earlier label's own amount is not ours)
  const DED_BAD = /\b(?:premiums?|rates?|charges?|fees?|factors?|surcharges?|discounts?|tax(?:es)?|assessments?|installments?)\b/i;   // 5.2: credit is an ambiguity word (AMBIG_KW), not a plain non-limit word
  // 7.3 strict single-value rows: decided on the ORIGINAL row text (before display masking).
  const STRICT_QUAL = /\b(?:subject\s+to|inspection|approval|if|when|unless|only|provided|while|except|roofs?|years?\s+old|age|examples?|e\.g\.?|for\s+instance|claims?|paid\s+less)\b|\bloss\s+of\s+\$|\b(?:Location|Loc|Building|Bldg|Premises|Unit)\b\.?\s*(?:No\.?|#)?\s*(?:\d+|[A-Z])\b/i;
  // returns {n: number tokens, bad: qualifier present} for the text after a label (a percent may be followed by "of [the] Coverage A [limit]")
  function strictSeg(seg, allowMonths, isLimit) {
    let t = String(seg || '').replace(/\bof\s+(?:the\s+)?Coverage\s+A(?:\s+limit)?\b/gi, ' ');
    if (allowMonths) t = t.replace(/\b\d{1,2}\s*months?\b/gi, ' ');
    let money = 0, pct = 0, other = 0;
    t = t.replace(/\d+(?:\.\d+)?\s*%/g, () => { pct++; return ' '; });
    t = t.replace(new RegExp(MONEY_RE.source, 'g'), () => { money++; return ' '; });
    other = (t.match(/\d[\d,]*(?:\.\d+)?/g) || []).length;
    // one amount, or one percent (a deductible may also print its own dollar figure beside it); anything else is a second number
    const n = money + pct + other, ok = money <= 1 && pct <= 1 && other === 0 && (!isLimit || pct === 0);
    return { n: ok ? Math.min(n, 1) : Math.max(2, n), bad: STRICT_QUAL.test(t) };
  }
  const partyOk = n => !!n && /[A-Za-z]{3,}/.test(n) && !PARTY_STOP.test(n);
  const rank = { unknown: 0, low: 1, medium: 2, high: 3, edited: 3 };
  const minConf = (a, b) => rank[a] <= rank[b] ? a : b;
  const reliable = f => !!f && f.value != null && !f.needsConfirmation && !f.competing && (f.confidence === 'high' || f.confidence === 'edited');
  const normKey = s => String(s).toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();

  // Analysis for documents that are not property policies: a notice only (umbrella: "Umbrella policies aren't read yet"). No lists, no gaps, no fields.
  function nonPropertyAnalysis(type, fields, extra) {
    const base = { docType: type, notice: 'Not a property policy. This reader is built for property declarations, so it shows no coverage summary for this document.', limits: [], notFound: [], questions: [], checkList: [], wording: [] };
    if (extra && extra.reason) base.notice = 'Mixed document: not read. It has property wording together with auto or umbrella wording, so this reader shows no fields for it.';
    if (extra && extra.guess) base.guess = extra.guess;
    if (extra && extra.notice) base.notice = extra.notice;
    else if (extra && extra.reason && /more than one/.test(extra.reason)) base.notice = extra.reason;
    if (type === 'umbrella') { base.notice = "Umbrella policies aren't read yet. This reader is built for property declarations, so it shows no fields for this document."; base.guess = 'umbrella'; }
    return base;
  }

  // ---------- main parse ----------
  const SCAN_NOTICE = 'This file has scanned or image pages. This version reads only text declarations pages.';
  function parsePolicy(pages, opts) {
    opts = opts || {};
    const warnings = [];
    const carrier = detectCarrier(pages);
    const tokens = Redact.collectSensitive(pages);
    const R = s => Redact.maskString(s, tokens);
    const meta = {};
    pages.forEach(p => { meta[p.page] = p; });
    const isOcrPage = pg => { const p = meta[pg]; return !!p && (p.source === 'ocr' || p.source === 'mixed' || p.ocrConfidence != null); };

    // lines. norm = OCR-normalised; num = norm with form codes removed (used for every number scan)
    const lines = [];
    pages.forEach(p => {
      // 7.3: a limit row that is only a label and ONE plain number (275000) keeps it as an amount (masking is display-only)
      const rawLines = String(p.text || '').split(/\r?\n/).map(l => {
        const mm = /^(\D*?)(\d{5,9})\s*$/.exec(l);
        return mm && /Coverage\s+[A-CDEF]\b|Dwelling|Personal\s+Property|Other\s+Structures|Liability/i.test(mm[1]) ? mm[1] + String(+mm[2]).replace(/\B(?=(\d{3})+$)/g, ',') : l;
      });
      // 4E: ids are masked before ANY parsing, so no fragment of one can become a field. The page is masked as ONE string (same line count) so a ZIP wrapped onto its own line keeps its address context.
      const maskedLines = R(rawLines.map(normalizeOcr).join('\n')).split('\n');
      rawLines.forEach((raw, i) => {
      const norm = maskedLines[i];
      if (norm) lines.push({ page: p.page, line: i + 1, raw: raw.trim(), pre: normalizeOcr(raw), ind: /^(?:\t|\s{2,})\S/.test(raw), norm, num: stripFormCodes(norm) });
      });
    });
    // doc type FIRST: only property documents go through property extraction
    const carrierKnown = carrier.key !== 'generic';
    const carrierEnum = carrierKnown ? 'known' : 'generic';   // 7.1: opaque enum, never a printed or product name
    const dtDetail = DocType.detectDocTypeDetail(pages, { carrierKnown });
    let docType = dtDetail.docType, capReason = null;
    // 6.2 page cap: more pages than the read cap, or any page not read (a truly blank page is not "unread") => nothing is shown
    const pageCount = Number(opts.pageCount) || 0, unread = Array.isArray(opts.unreadPages) ? opts.unreadPages.length : 0;
    const readCount = opts.pagesRead != null ? Number(opts.pagesRead) : pages.length;
    if ((pageCount && (pageCount > 60 || readCount < pageCount)) || unread) {
      capReason = 'This file is too long or could not be read completely, so this reader shows no property values for it.';
      docType = 'unsupported';
    }
    // 7.2 (defence in depth): a page that holds an image, a page not read from the text layer, or any page the reader flagged as an image page => unsupported, before extraction.
    const imgPages = Array.isArray(opts.imagePages) ? opts.imagePages : [];
    if (imgPages.length || pages.some(p => p && (p.hasImage === true || (p.source != null && p.source !== 'text')))) {
      capReason = SCAN_NOTICE;
      docType = 'unsupported';
    }
    // 6.2: gate and extraction use ONE declarations block: lines of every other page are dropped
    if (DocType.isProperty(docType) && dtDetail.block) {
      const keep = new Set(dtDetail.block);
      for (let i = lines.length - 1; i >= 0; i--) if (!keep.has(lines[i].page)) lines.splice(i, 1);
    }
    lines.forEach((l, i) => { l.idx = i; });
    const lineKeys = lines.map(l => normKey(l.norm));
    const occurrences = str => { const k = normKey(str); if (k.length < 4) return 0; let n = 0; for (const lk of lineKeys) if (lk.includes(k)) n++; return n; };

    // v1 shows no policy wording quotes (a clipped clause can change meaning). Questions and the check list carry page references only.
    const ASK = ln => `Check page ${ln.page} of your policy and ask your agent how it applies.`;

    const capFor = page => {
      if (!isOcrPage(page)) return 'high';
      const c = meta[page].ocrConfidence;
      return c != null && c < 60 ? 'low' : 'medium';   // OCR is never 'high'
    };
    const interleaved = ln => FORM_RE.test(ln.norm.replace(/\bEP-/, 'FE-')) && !/Endorsement|Excl|Option|\bForm\b/.test(ln.norm.split(FORM_RE)[0] || '');
    // F: build a field. `conf` is the REQUESTED level; sig = {labelled, valid, second} decides whether 'high' is earned.
    // 7.1: no field carries evidence or printed text; text topics are page-only prompts (addNote)
    function F(value, display, conf, ln, evidence, sig) {
      if (value == null) return { value: null, display: 'Not found', confidence: 'unknown', page: null, line: null };
      sig = sig || {};
      const labelled = sig.labelled !== false, valid = sig.valid !== false;
      const dispText = display == null ? String(value) : display;
      const second = sig.second != null ? !!sig.second : (typeof value === 'string' || Array.isArray(value)) && occurrences(dispText) >= 2;
      let c = conf || 'high';
      if (!valid) c = minConf(c, 'low');
      else if (c === 'high' && !(labelled && second)) c = 'medium';
      if (ln) c = minConf(c, capFor(ln.page));
      if (c === 'high' && carrier.key === 'generic') c = 'medium';   // D3: no carrier label table => never above medium
      const signals = []; if (labelled) signals.push('labelled'); if (valid) signals.push('range-checked'); if (second) signals.push('second-signal');
      const f = {
        value: typeof value === 'string' ? R(value) : value, display: typeof display === 'string' || display == null ? R(dispText) : display,
        confidence: c, page: ln ? ln.page : null, line: ln ? ln.line : null,
        source: ln && meta[ln.page] ? (meta[ln.page].source === 'ocr' || meta[ln.page].source === 'mixed' || meta[ln.page].ocrConfidence != null ? (meta[ln.page].source === 'mixed' ? 'mixed' : 'ocr') : 'text') : 'text', signals,
      };
      return f;
    }
    const U = () => F(null);
    const fields = {};

    // scan: first (line,label) with a non-null extractor result (number scans use the form-code-free text)
    function scan(labels, extract, from, to) {
      for (let i = from || 0; i < (to == null ? lines.length : to); i++) {
        const ln = lines[i];
        for (const re of labels) {
          const m = re.exec(ln.num);
          if (!m) continue;
          const rest = ln.num.slice(m.index + m[0].length);
          const r = extract(rest, ln, i, m);
          if (r) return Object.assign({ ln }, r);
        }
      }
      return null;
    }

    // ---- shared extractors ----
    // Policy term: only from labelled lines, or the first date pair within 3 lines after a policy-form/period header.
    function extractTerm() {
      fields.termStart = U(); fields.termEnd = U();
      const TERM_LABEL = /Policy Period|Effective Dates?|Policy Term|\bTerm\b|Effective\b.*\bExpiration/i;
      const SKIP_TERM = /endorsement|amended|prepared|reinstat|notice/i;
      const cands = [];
      let impossible = false;
      lines.forEach((ln, i) => {
        if (SKIP_TERM.test(ln.norm)) return;
        const t = parseTerm(ln.norm);
        const labelled = TERM_LABEL.test(ln.norm);
        let header = false;
        for (let k = i - 1; k >= Math.max(0, i - 3) && !labelled; k--) if (lines[k].page === ln.page && /Rental Dwelling Pol|Policy Period/i.test(lines[k].norm)) header = true;
        if (!labelled && !header) return;
        const raw = rawDateCount(ln.norm);
        if (!raw) return;
        const validCount = (() => { let c = 0, mm; DATE_RE.lastIndex = 0; while ((mm = DATE_RE.exec(ln.norm))) if (dateFromMatch(mm)) c++; return c; })();
        if (raw === 1 && validCount === 1) return;   // a single real date is not a pair; nothing to promote
        if (raw !== 2 || validCount !== 2 || !t) { impossible = true; return; }   // D3: exactly one pair of real dates on the line, otherwise nothing is promoted
        cands.push({ t, ln, labelled });
      });
      if (impossible) { warnings.push('The policy dates on a labelled line are unclear (not exactly two real calendar dates, for example Feb 30 or a third date) - none were used; check the dates against your PDF'); return; }
      if (!cands.length) return;
      const keyOf = c => c.t.start.iso + '|' + c.t.end.iso;
      const distinct = Array.from(new Set(cands.map(keyOf)));
      const monthsOf = c => (dayNum(c.t.end.iso) - dayNum(c.t.start.iso)) / 30.4375;
      let pick = cands[0];
      if (distinct.length > 1) {
        pick = cands.find(c => Math.abs(monthsOf(c) - 12) <= 0.5) || cands[0];   // prefer ~12 months; both stay 'low'
        warnings.push('more than one policy period found - check which one is current');
      }
      const t = pick.t, ln = pick.ln;
      const months = monthsOf(pick);
      let valid = true;
      if (!(t.end.iso > t.start.iso)) { valid = false; warnings.push('policy end date is not after the start date - check'); }
      else if (months < 6 || months > 18) { valid = false; warnings.push(`policy term is ${months.toFixed(1)} months - unusual, check the dates`); }
      const el = lines.find(l => /Effective:\s*(?:JAN|FEB|MAR|APR|MAY|JUN|JUL|AUG|SEP|OCT|NOV|DEC|\d{1,2}[\/-])/i.test(l.norm) && !/\bto\b/i.test(l.norm) && !/Expiration/i.test(l.norm));
      const ed = el ? parseDate(el.norm.replace(/^.*?Effective:/i, '')) : null;
      const printedTwice = cands.filter(c => keyOf(c) === keyOf(pick)).length >= 2;
      const agrees = !!(ed && ed.iso === t.start.iso);
      if (ed && !agrees && (t.start.merged || t.end.merged)) warnings.push('term start differs from the "Effective" date - check the dates');
      let conf = pick.labelled ? 'high' : 'medium';
      if (t.start.merged || t.end.merged) conf = agrees ? 'high' : 'medium';   // OCR ran day and year together: need agreement
      const sig = { valid, labelled: !!pick.labelled, second: agrees || printedTwice };   // allowed second signals: Effective line equals the start, or the pair is printed twice
      if (distinct.length > 1) { conf = 'low'; }
      fields.termStart = F(t.start.iso, t.start.iso, conf, ln, undefined, sig);
      fields.termEnd = F(t.end.iso, t.end.iso, conf, ln, undefined, sig);
    }

    const done = (res) => {
      res.warnings = Array.from(new Set(res.warnings));
      // 4E: page meta (no page text is kept) is part of the result, so deep redact covers it too; it runs on the FINAL object, last
      res.pageMeta = pages.map(p => ({ page: p.page, source: p.source || 'text', ocrConfidence: p.ocrConfidence != null ? p.ocrConfidence : null, chars: String(p.text || '').length, note: p.note || p.error || null }));
      Redact.deepRedact(res, tokens);
      Object.defineProperty(res, 'redact', { value: s => Redact.maskTyped(s, tokens), enumerable: false });
      return res;
    };

    if (!DocType.isProperty(docType)) {
      const label = { umbrella: 'an umbrella policy', auto: 'an auto policy', 'commercial-other': 'a commercial (non-property) document', unsupported: 'a document this reader does not support' }[docType] || 'an unsupported document';
      warnings.push(capReason ? capReason : dtDetail.reason ? dtDetail.reason : 'This looks like ' + label + '. This reader is built for property and landlord declarations, so it shows no fields.');
      return done({ fields: {}, carrierKey: carrierEnum, docType, warnings, incomplete: opts.incomplete || null, analysis: nonPropertyAnalysis(docType, null, { reason: capReason ? null : dtDetail.reason, guess: capReason ? null : dtDetail.guess, notice: capReason }), docTypeGuess: capReason ? null : (dtDetail.guess || null) });
    }

    if (carrier.tie) warnings.push('carrier not recognised - generic labels used');
    if (carrier.key === 'generic') warnings.push('carrier not recognised - generic labels used');

    // ---------- property extraction ----------
    // pages that look like a declarations table: 3+ limit labels on the page (bare numbers are only accepted there)
    const declPages = {};
    lines.forEach(ln => { if (LIMIT_KEYS.some(k => k !== 'liabilityAggregate' && L[k].some(re => re.test(ln.num)))) declPages[ln.page] = (declPages[ln.page] || 0) + 1; });
    const isDecl = pg => (declPages[pg] || 0) >= 3;

    // D3: returns {wording}, {reject} (the segment holds a premium/rate/deductible/sublimit keyword before its first amount: not a candidate at all),
    // or {cands:[{value,display,kind}], capMedium} - EVERY amount of the segment that no keyword claims (two or more => competing).
    function limitOf(rest, ctxPage, before) {
      const parenKw = false;
      const t = rest.replace(/\([^)]*\)/g, ' ');
      { const nc = /Not\s+Covered|\bExcluded\b/i.exec(t); if (nc) return { wording: true, printed: nc[0], qualified: COND_RE.test(t.replace(nc[0], ' ')) || /\d/.test(t) }; }
      const bf = beforeLabel(before || ''), whole = stripAcv(bf + ' ' + rest);
      const nonLimit = NONLIMIT_KW.test(bf) || NONLIMIT_KW.test(rest);   // 4B/5.2: a premium / rate / ... word ANYWHERE on the row (parentheses too, before or after the label)
      const pctQ = PCT_QUAL.test(rest), loc = LOC_RE.test(whole), qual = QUAL_KW.test(whole) || pctQ;
      const ambig = AMBIG_KW.test(whole) || pctQ || loc;
      if (!nonLimit && !ambig && /Actual\s+Loss/i.test(t)) return { cands: [{ value: 'Actual Loss', display: 'Actual Loss', kind: 'text' }], capMedium: parenKw };
      const re = new RegExp(MONEY_RE.source, 'g'), cands = []; let m;
      while ((m = re.exec(rest))) {   // 6.3: parentheticals are NOT stripped before counting amounts
        const n = parseMoney(m[0]); if (n == null) continue;
        const kind = m[0].trim().charAt(0) === '$' ? 'dollar' : /,/.test(m[0]) ? 'comma' : 'bare', end = m.index + m[0].length;
        if (kind === 'bare') {   // no '$', no thousands comma: only on a declarations table, never a year or a measurement
          if (!isDecl(ctxPage)) continue;
          if (Number.isInteger(n) && n >= 1900 && n <= 2100) continue;
          if (/^\s*(?:sq|ft|%|months?|days?)/i.test(rest.slice(end))) continue;
        }
        cands.push({ value: n, display: fmt(n), kind });
      }
      const distinct = new Set(cands.map(c => c.value)).size;
      if (nonLimit) return distinct >= 2 ? { ambiguous: true, count: distinct, cands } : { reject: true };
      if (ambig) {
        if (distinct >= 2) return { ambiguous: true, count: distinct, cands };
        if (cands.length && (qual || loc) && !AMBIG_OTHER.test(whole)) return { reject: true };   // 6.3: a single qualified / location-specific amount stays unfilled (plain Not found)
        return cands.length ? { ambiguous: true, count: Math.max(1, distinct), cands } : null;
      }
      return cands.length ? { cands, capMedium: parenKw } : null;
    }
    // A labelled row binds only the first amount AFTER ITS OWN label and BEFORE the next label.
    // printed Not Covered / Excluded in a limit row: the field stays Not found; a page-reference question only
    // page notes: where to look (page, line, a fixed question). NO policy text is kept.
    const noteItems = [], wSeen = new Set();
    function addNote(ln, o) {
      const k = ln.page + ':' + ln.line + ':' + (o.kind || ''); if (wSeen.has(k)) return; wSeen.add(k);
      noteItems.push({ page: ln.page, line: ln.line, kind: o.kind || null, ask: o.ask || null, fieldKeys: o.fieldKeys || [], ocr: isOcrPage(ln.page) });
    }
    // 7.1: text topics (vacancy, wind/hail wording, forms and endorsements) are page-only prompts. No document text, no field.
    const topicSeen = new Set();
    function topicNote(topic, ln) {
      const k = topic + ':' + ln.page; if (topicSeen.has(k)) return; topicSeen.add(k);
      const what = { vacancy: 'vacancy wording', wind: 'wind/hail wording', forms: 'forms and endorsements' }[topic];
      addNote(ln, { kind: 'topic-' + topic, ask: `Check ${what} on page ${ln.page}.`, fieldKeys: [] });
    }
    const LIMIT_NAMES = { covA: 'Dwelling (Coverage A)', otherStructures: 'Other structures', personalProperty: 'Personal property', lossOfRents: 'Loss of rents', lossOfUse: 'Loss of use', liability: 'Liability', liabilityAggregate: 'Liability aggregate', medPay: 'Medical payments' };
    function noteWording(ln, key) {   // printed Not Covered / Excluded in a limit row: the field stays Not found; a page reference only
      addNote(ln, { kind: 'printed-limit-note', ask: ASK(ln), fieldKeys: [key] });
    }
    // every row that holds a candidate for this label. A label only binds the amounts after it and before the next label.
    function limitHits(key) {
      const hits = [];
      for (let i = 0; i < lines.length; i++) {
        const ln = lines[i];
        for (const re of L[key]) {
          const m = re.exec(ln.num); if (!m) continue;
          const from = m.index + m[0].length, to = nextLabelStart(ln.num, from, key);
          if (/(?:%|\bof|\bdeductible)\s*[:=-]?\s*$/i.test(ln.num.slice(0, m.index))) continue;   // "2% of Coverage A": the label is part of a deductible phrase, not a limit row
          const rest = ln.num.slice(from, to);
          if (key === 'personalProperty' && !/Personal Property|Contents/i.test(m[0]) && /\bRent|Loss of Use/i.test(ln.num)) continue;   // bare "Coverage C" on a rents/use row is not property
          const r = limitOf(rest, ln.page, ln.num.slice(0, m.index));
          if (!r) continue;
          if (r.wording) { noteWording(ln, key); continue; }
          if (r.reject) continue;
          { const pm = re.exec(ln.pre || ''); if (pm) {   // 7.3: second number / qualifier on the ORIGINAL row text => blank (2+ amounts => several amounts)
            const pf = pm.index + pm[0].length, sg = (ln.pre || '').slice(pf, nextLabelStart(ln.pre, pf, key));
            const st = strictSeg(sg, key === 'lossOfRents', true);
            if (st.n >= 2 || st.bad) { if (st.n >= 2 && r.cands && r.cands.length) { r.ambiguous = true; r.count = Math.max(2, r.count || 0); } else continue; }
          } }
          if (key === 'liabilityAggregate') r.cands = r.cands.filter(c => typeof c.value === 'number');
          if (!r.cands.length) continue;
          hits.push({ ln, segEnd: to, labelEnd: from, cands: r.cands, capMedium: !!r.capMedium, ambiguous: !!r.ambiguous, count: r.count || 0 });
          break;
        }
      }
      return hits;
    }
    const num = x => typeof x === 'number';
    const covNum = () => (fields.covA && num(fields.covA.value) ? fields.covA.value : null);
    function competingField(key, hits, vals) {
      const ln = hits[0].ln, name = LIMIT_NAMES[key] || key;
      warnings.push(`competing values for ${name}: several amounts found near this label on page ${ln.page} - none used; enter the right one`);
      const note = 'Several amounts found near this label on page ' + ln.page;
      return { value: null, display: note, note, confidence: 'low', competing: { page: ln.page, count: Math.max(1, vals.length) }, page: ln.page, line: ln.line,
        source: meta[ln.page] && (meta[ln.page].source === 'ocr' || meta[ln.page].source === 'mixed' || meta[ln.page].ocrConfidence != null) ? 'ocr' : 'text', signals: [] };
    }
    function limitField(key) {
      const hits = limitHits(key);
      if (!hits.length) { fields[key] = U(); return null; }
      const vals = []; hits.forEach(h => h.cands.forEach(c => { if (!vals.includes(c.value)) vals.push(c.value); }));
      if (vals.length > 1 || hits.some(h => h.ambiguous)) { fields[key] = competingField(key, hits, vals); return null; }   // D3/5.2: all candidates dropped
      const hit = Object.assign({}, hits[0], hits[0].cands[0]);
      const second = new Set(hits.map(h => h.ln.page + ':' + h.ln.line)).size >= 2;   // the same amount on a second, separate line labelled for the same coverage
      let valid = true;
      if (num(hit.value)) {
        const r = RANGES[key];
        if (r && (hit.value < r[0] || hit.value > r[1])) { valid = false; warnings.push(`${r[2]} looks unusual - check it`); }
        const ca = covNum();
        if ((key === 'personalProperty' || key === 'otherStructures') && ca != null && hit.value > ca * 1.5) { valid = false; warnings.push(`${key === 'personalProperty' ? 'Personal property' : 'Other structures'} limit is more than 1.5 times Coverage A - check it`); }
      }
      let conf = interleaved(hit.ln) ? 'medium' : 'high';
      if (hit.kind === 'bare') conf = 'low';
      if (hit.kind === 'text' || hit.capMedium) conf = minConf(conf, 'medium');
      fields[key] = F(hit.value, hit.display, conf, hit.ln, undefined, { valid, second });
      return hit;
    }

    const WHX = /(wind|hail|windstorm)[^.\n]{0,40}(exclusion|excluded|excl\b)|FE-8443|exclusion[^.\n]{0,40}(wind|hail)/i;
    // wind/hail wording: a page-only prompt (never a field, never a deductible, never a dollar amount)
    let whxFound = false;
    for (const ln of lines) {
      if (!/wind|hail/i.test(ln.norm) || !WHX.test(ln.norm)) continue;   // the line must name wind/hail
      topicNote('wind', ln);
      if (EXCL_WORD.test(ln.norm) && !COND_RE.test(ln.norm) && !EXCL_DENY.test(ln.norm)) whxFound = true;
    }

    // coverages
    limitField('covA');
    ['otherStructures', 'personalProperty', 'lossOfUse', 'liabilityAggregate', 'medPay'].forEach(k => limitField(k));
    const hitLiab = limitField('liability');
    if (hitLiab && num(fields.liability.value) && fields.liability.value % 1000 !== 0) { fields.liability.confidence = minConf(fields.liability.confidence, 'medium'); warnings.push('Liability limit is not a round thousand - check it'); }

    // loss of rents (+ months): 'medium' only when printed on the rents row, one months figure, no sublimit words
    const hitR = limitField('lossOfRents');
    fields.lossOfRentsMonths = U();
    if (hitR) {
      const t = hitR.ln.num, all = Array.from(t.matchAll(/(\d{1,2})\s*months?/gi));
      if (all.length) {
        const first = all[0];
        const inSeg = first.index >= hitR.labelEnd && first.index < hitR.segEnd;
        const sub = /sublimit|mold|\bper\b|civil authority/i.test(t);
        const c = inSeg && all.length === 1 && !sub ? 'medium' : 'low';
        fields.lossOfRentsMonths = F(+first[1], first[1] + ' months', c, hitR.ln, undefined, { second: false });
        if (c === 'low' || sub) addNote(hitR.ln, { kind: 'rent-months', ask: ASK(hitR.ln), fieldKeys: ['lossOfRentsMonths'] });
      }
    }

    // deductibles (D3 binding): windHail* binds ONLY to a label with wind|hail; allPerils* ONLY to an all-other-perils / Basic label that says "deductible" or sits under a Deductibles heading.
    // A label's segment ends at the next deductible label; a segment with premium/rate/fee/credit... words never fills a deductible; a Basic value is never copied into a wind/hail slot.
    const covAv = covNum();
    const DED = { wind: /\b(?:Wind(?:storm)?|Hail)\b(?:\s*(?:or|\/|and|&)\s*\b(?:Wind(?:storm)?|Hail)\b)?/i, aop: /(?:All Other Perils|Other Losses|\bAOP\b|All Perils|Other Perils)/i, basic: /\bBasic\b(?!\s+(?:Form|Policy|Coverage)\b)/i };
    // 4B: a deductible amount needs the word "deductible" on the same row, OR the row sits in a block under a heading line containing "Deductible(s)"
    // (within the previous 8 lines, same page, no other section heading in between) AND the row names the peril. Loss limits are never deductibles.
    const DED_HEAD = /\bDeductibles?\b/i;
    const isHeadLine = l => { const t = l.norm; return t.length <= 60 && !/[$%\d]/.test(t) && ((t === t.toUpperCase() && /[A-Z]{3}/.test(t)) || /:$/.test(t) || DED_HEAD.test(t) || /^(?:Coverages?|Limits|Forms|Endorsements|Mortgagee|Premium|Conditions|Exclusions|Loss Settlement|Discounts|Section\b)/i.test(t)); };
    const inDedSection = i => { for (let k = i - 1; k >= Math.max(0, i - 8); k--) { if (lines[k].page !== lines[i].page) break; if (isHeadLine(lines[k])) return DED_HEAD.test(lines[k].norm); } return false; };
    const firstFullMoney = x => { const re = new RegExp(MONEY_RE.source, 'g'); let m; while ((m = re.exec(x || ''))) { if (m[0].trim().charAt(0) !== '$' && !/,/.test(m[0])) continue; const n = parseMoney(m[0]); if (n != null) return n; } return null; };   // '$' or thousands comma only: 2027 / 15 never an amount
    function dedLine(kind) {
      const moneyAll = x => { const re = new RegExp(MONEY_RE.source, 'g'), v = []; let m; while ((m = re.exec(x || ''))) { if (m[0].trim().charAt(0) !== '$' && !/,/.test(m[0])) continue; const n = parseMoney(m[0]); if (n != null) v.push(n); } return v; };
      const compete = (ln, count) => ({ competing: { page: ln.page, count: Math.max(1, count) }, ln });
      const found = [];   // 6.3: EVERY hit for this peril is collected and compared; a location row or a second distinct value => competing
      for (let i = 0; i < lines.length; i++) {
        const ln = lines[i], m = DED[kind].exec(ln.num); if (!m) continue;
        const hasWord = /deductible/i.test(ln.num);
        if (!hasWord && !inDedSection(i)) continue;
        if (!hasWord && /\blimits?\b/i.test(ln.num)) continue;   // "Wind/Hail Loss Limit $15,000" with no "deductible" word is a loss limit row, not a deductible row
        const from = m.index + m[0].length; let to = ln.num.length;
        for (const k of Object.keys(DED)) { if (k === kind) continue; const g = new RegExp(DED[k].source, 'gi'); g.lastIndex = from; const o = g.exec(ln.num); if (o && o.index < to) to = o.index; }
        { const nl = nextLabelStart(ln.num, from, null); if (nl < to && !/\bof\s*[:=-]?\s*$/i.test(ln.num.slice(from, nl))) to = nl; }   // 5.2: another coverage label ends this deductible's segment
        const seg = ln.num.slice(from, to), bf = beforeLabel(ln.num.slice(0, m.index));
        { const pm = DED[kind].exec(ln.pre || ''); if (pm) {   // 7.3: exactly one amount (or percent), nothing else on the ORIGINAL row text
          const pf = pm.index + pm[0].length; let pto = (ln.pre || '').length;
          for (const k of Object.keys(DED)) { if (k === kind) continue; const g = new RegExp(DED[k].source, 'gi'); g.lastIndex = pf; const o = g.exec(ln.pre); if (o && o.index < pto) pto = o.index; }
          { const nl = nextLabelStart(ln.pre, pf, null); if (nl < pto && !/\bof\s*[:=-]?\s*$/i.test(ln.pre.slice(pf, nl))) pto = nl; }
          const st = strictSeg(ln.pre.slice(pf, pto));
          if (st.n >= 2) { found.push(compete(ln, st.n)); break; }
          if (st.bad && st.n >= 1) continue;
        } }
        const amts = moneyAll(seg), distinct = new Set(amts).size;
        const pcts = (seg.match(/\d+(?:\.\d+)?\s*%/g) || []).map(x => parseFloat(x));
        const whole = stripAcv(bf + ' ' + seg);
        const locRow = LOC_RE.test(ln.num);
        const pctParen = /\([^)]*\d\s*%[^)]*\)/.test(seg);
        const amb = AMBIG_KW.test(whole) || pctParen || (hasWord && /\blimits?\b/i.test(seg)) || distinct >= 2 || new Set(pcts).size >= 2;
        if (DED_BAD.test(seg) || DED_BAD.test(bf)) { if (distinct >= 2) { found.push(compete(ln, distinct)); break; } continue; }   // premium / rate ... row: plain Not found unless it also holds two amounts
        const t = seg.replace(/^\s*Deductible\b/i, '');
        const pm = /(\d+(?:\.\d+)?)\s*%/.exec(t);
        const after = pm ? t.slice(pm.index + pm[0].length) : t;
        const amt = firstFullMoney(after.replace(/^\s*of\s+Coverage\s+A\s*=?/i, ''));
        if (locRow && (pm || amts.length)) { found.push(compete(ln, 2)); break; }
        if (amb && (pm || amts.length)) {
          const n2 = distinct + new Set(pcts).size;
          if (n2 < 2 && (QUAL_KW.test(whole) || pctParen) && !AMBIG_OTHER.test(whole) && !(hasWord && /\blimits?\b/i.test(seg))) continue;   // 6.3: one qualified amount stays unfilled (plain Not found)
          found.push(compete(ln, n2)); break;
        }
        if (pm || amt != null) { found.push({ pct: pm ? +pm[1] : null, amt, ln }); continue; }
        if (hasWord && !amts.length && !pcts.length) {   // amounts split over the following lines: two or more amount-only lines => competing
          const split = [];
          for (let k = i + 1; k < Math.min(lines.length, i + 4) && lines[k].page === ln.page; k++) { if (/^\s*\$\s*[\d,]+(?:\.\d\d)?\s*$|^\s*\d+(?:\.\d+)?\s*%\s*$/.test(lines[k].num)) split.push(lines[k].num.trim()); else break; }
          if (new Set(split).size >= 2) { found.push(compete(ln, new Set(split).size)); break; }
        }
      }
      if (!found.length) return null;
      const cp = found.find(h => h.competing); if (cp) return cp;
      if (new Set(found.map(h => h.pct + '|' + h.amt)).size >= 2) return compete(found[1].ln, found.length);
      return found[0];
    }
    function dedFields(prefix, hit, note) {
      if (hit && hit.competing) {   // 5.2: several amounts on or near the deductible row: nothing is filled
        const c = hit.competing, note2 = 'Several amounts found near this label on page ' + c.page;
        warnings.push(`competing values for ${prefix === 'windHail' ? 'wind/hail deductible' : 'deductible'}: several amounts found near this label on page ${c.page} - none used; enter the right one`);
        const mk = () => ({ value: null, display: note2, note: note2, confidence: 'low', competing: { page: c.page, count: c.count }, page: hit.ln.page, line: hit.ln.line, source: meta[hit.ln.page] && (meta[hit.ln.page].source === 'ocr' || meta[hit.ln.page].source === 'mixed' || meta[hit.ln.page].ocrConfidence != null) ? 'ocr' : 'text', signals: [] });
        fields[prefix + 'Pct'] = mk(); fields[prefix + 'Amount'] = mk(); return;
      }
      const nice = prefix === 'windHail' ? 'Wind/hail deductible' : 'Deductible';
      let pctOk = true, amtOk = true;
      if (hit && hit.pct != null && (hit.pct < 0.1 || hit.pct > 20)) { pctOk = false; warnings.push(`${nice} percent looks unusual - check it`); }
      if (hit && hit.amt != null && covAv != null && hit.amt >= covAv) { amtOk = false; warnings.push(`${nice} is not less than Coverage A - check it`); }
      const covText = !!(fields.covA && fields.covA.value != null && fields.covA.source === 'text' && !fields.covA.competing);   // 4B: an OCR-read Coverage A is unconfirmed, so it can never be the second signal for a printed deductible
      const agree = !!(covText && hit && hit.amt != null && hit.pct != null && covAv != null && Math.abs(hit.amt - covAv * hit.pct / 100) <= 0.01 * hit.amt);   // agreement check only; no amount is computed
      // 7.3 (review): a row that prints a percent AND a dollar figure is a double value; it fills only when the two agree with a text-read Coverage A
      if (hit && hit.amt != null && hit.pct != null && !agree) { dedFields(prefix, { competing: { page: hit.ln.page, count: 2 }, ln: hit.ln }, note); return; }
      fields[prefix + 'Pct'] = hit && hit.pct != null ? F(hit.pct, hit.pct + '%', note ? 'medium' : 'high', hit.ln, undefined, { valid: pctOk, second: agree }) : U();
      let conf = note ? 'medium' : 'high';
      if (hit && hit.amt != null && hit.pct != null && covAv != null && !agree) { conf = 'medium'; warnings.push(`${prefix} deductible: percent and dollar amount do not match Coverage A - check`); }
      // a percent with no printed dollar amount stays unknown: nothing is computed (4B)
      fields[prefix + 'Amount'] = hit && hit.amt != null ? F(hit.amt, fmt(hit.amt), conf, hit.ln, undefined, { valid: amtOk, second: agree }) : U();
    }
    const basic = dedLine('basic'), aop = dedLine('aop'), wind = dedLine('wind');
    dedFields('allPerils', aop || basic, aop ? null : (basic ? 'basic' : null));
    dedFields('windHail', wind, null);
    if (basic && !wind && !whxFound) {   // a single Basic deductible: a page-only question; NEVER copied into the wind/hail fields
      addNote(basic.ln, { kind: 'basic-deductible', ask: ASK(basic.ln), fieldKeys: ['allPerilsAmount'] });
    }

    // endorsements (bounded by section headers; at most one continuation page)
    const endorsements = [];
    const STOP_SECTION = /^(COVERAGES?|LIMITS|DEDUCTIBLES?|MORTGAGEE|CONDITIONS|PREMIUM|SECTION\s+[I|1]+|LOSS SETTLEMENT)/i;
    const formLike = t => ISO_FORM_RE.test(t) || FORM_RE.test(t.replace(/\bEP-/, 'FE-')) || /Endorsement|Additional Insured|OPT\s*AI/i.test(t);
    const hi = lines.findIndex(l => /Forms,? Options,? and Endorsements|^ENDORSEMENTS$/i.test(l.norm));
    if (hi >= 0) {
      const startPage = lines[hi].page;
      let contPage = null;
      for (let i = hi + 1; i < lines.length; i++) {
        const ln = lines[i];
        if (ln.page !== startPage) {
          if (contPage == null) {   // a single continuation page, and only if its first line looks like an endorsement/form line
            if (ln.page !== startPage + 1 || !formLike(ln.norm)) break;
            contPage = ln.page;
          } else if (ln.page !== contPage) break;
        }
        if (/^(Annual Premium|PREMIUM|MORTGAGEE|Exclusions:|Agent|Inflation|\*Effective|Prepared|Moving\?)/i.test(ln.norm) || STOP_SECTION.test(ln.norm)) break;
        const t = ln.norm.replace(/\s*(Annual Premium|FAIR Plan|Amount Due|Premium Reductions|Utility Rating|Home Alert|Prepared).*$/i, '').replace(/\*/g, '').trim();
        if (!t) continue;
        let m = ISO_FORM_RE.exec(t);
        if (m) { endorsements.push({ form: `${m[1]} ${m[2]} ${m[3]}`, name: m[4].trim(), page: ln.page, line: ln.line }); continue; }
        const gre = new RegExp(FORM_RE.source, 'g'), ms = []; let g;
        while ((g = gre.exec(t))) ms.push(g);
        if (ms.length) {
          ms.forEach((fm, j) => {
            const end = j + 1 < ms.length ? ms[j + 1].index : t.length;
            const after = t.slice(fm.index + fm[0].length, end).trim(), before = j === 0 ? t.slice(0, fm.index).trim() : '';
            endorsements.push({ form: normalizeForm(fm[1], fm[2]), name: (before || after).replace(/\s+/g, ' '), page: ln.page, line: ln.line });
          });
        } else if (/Additional Insured|OPT\s*AI/i.test(t)) endorsements.push({ form: null, name: t, page: ln.page, line: ln.line });
      }
    }
    const endLn = e => lines.find(l => l.page === e.page && l.line === e.line);
    if (endorsements.length) { const el = endLn(endorsements[0]); if (el) topicNote('forms', el); }
    // exclusions (printed exclusion lists and exclusion endorsements)
    const excl = [];
    endorsements.forEach(e => { if (/Excl|Fungus|Mold|Pollution|Seepage|Flood|Earth Movement/i.test(e.name)) excl.push(e.name + (e.form ? ' (' + e.form + ')' : '')); });
    const exHit = scan([/^Exclusions:\s*/i], rest => rest.trim() ? { list: rest.split(/;/).map(s => s.trim()).filter(Boolean) } : null);
    if (exHit) exHit.list.forEach(s => excl.push(s));
    if (excl.length) { const el = exHit ? exHit.ln : endLn(endorsements.find(e => /Excl|Fungus|Mold|Pollution|Seepage|Flood/i.test(e.name))); if (el) topicNote('forms', el); }

    // vacancy
    const vp = scan([/Vacancy Permit\s*[-–:]?\s*/i], rest => rest.trim() ? { t: true } : null);
    if (vp) topicNote('vacancy', vp.ln);
    const vi = lines.findIndex(l => /\bVacan/i.test(l.norm) && !/Vacancy Permit/i.test(l.norm));
    if (vi >= 0) topicNote('vacancy', lines[vi]);

    // term (7.1: no carrier, underwriter or policy number field exists; the carrier only picks the label set)
    extractTerm();

    // v1 shows no names, addresses or lender/party names, and no additional-insured field (see README).

    // premium and fees
    const prem = scan([/(?:Total\s+)?(?:Annual|Policy)\s+Premium|Total Premium/i], (rest) => { const n = firstMoney(rest); return n != null ? { n } : null; });
    const due = scan([/(?:Amount|Total) Due:?\s*/i], rest => { if (/^\s*None\b/i.test(rest)) return { v: 'None', d: 'None' }; const n = firstMoney(rest); return n != null ? { v: n, d: fmtc(n) } : null; });
    const fees = []; let feeLn = null;
    const feeRe = /(FAIR Plan Assm\w*(?:\s+\d(?=\s+[\d$.,]))?|Policy Fee|Surplus Lines Tax|Stamping Fee|Inspection Fee)\s*:?\s*(\$?\s*(?:\d{1,3}(?:,\d{3})+(?:\.\d\d)?|\d{1,3},\d{2}(?!\d)|[\d,]*\.\d\d|\d{1,5}))(?![\d%])/gi;
    lines.forEach(ln => {
      let m; feeRe.lastIndex = 0;
      while ((m = feeRe.exec(ln.norm))) {
        const tok = m[2].replace(/\s/g, ''), f = { label: m[1].replace(/\s+/g, ' '), amount: null, conf: 'high', note: null, pending: false, tok };
        if (/[$.]/.test(tok)) f.amount = parseMoney(tok);                       // ".40" -> 0.40
        else if (/^\d{1,3},\d{2}$/.test(tok)) { f.amount = Number(tok.replace(',', '.')); f.conf = 'medium'; f.note = `printed "${tok}" read as ${f.amount.toFixed(2)} (decimal point not read)`; }
        else if (/^\d{1,2}$/.test(tok)) f.pending = true;                       // bare 1-2 digits: cents-ambiguous
        else f.amount = parseMoney(tok);
        fees.push(f); feeLn = feeLn || ln;
      }
    });
    const pend = fees.filter(f => f.pending);
    if (pend.length) {   // a bare integer is only accepted when it reconciles Amount Due - Annual Premium - other fees
      let rem = null;
      if (prem && due && typeof due.v === 'number') rem = Math.round((due.v - prem.n) * 100) - Math.round(fees.filter(f => f.amount != null).reduce((a, f) => a + f.amount, 0) * 100);
      const want = pend.reduce((a, f) => a + +f.tok, 0);
      pend.forEach(f => {
        if (rem != null && rem === want) { f.amount = +f.tok / 100; f.conf = 'medium'; f.note = `printed "${f.tok}" (cents); Amount Due minus Annual Premium minus other fees equals it`; }
        else { f.amount = null; f.conf = 'low'; f.note = `${f.label}: unclear (decimal point not read)`; }
      });
    }
    const unclear = fees.some(f => f.amount == null);
    if (unclear) warnings.push('A fee amount could not be read reliably (decimal point not read) - check the fees against your PDF');
    const feeConf = unclear ? 'low' : fees.some(f => f.conf !== 'high') ? 'medium' : 'high';
    const feeTotal = Math.round(fees.reduce((a, f) => a + (f.amount || 0), 0) * 100) / 100;
    // premium / amount due: the second signal is that Amount Due = Annual Premium + fees
    const reconciles = !!(prem && due && typeof due.v === 'number' && !unclear && Math.abs(due.v - prem.n - feeTotal) < 0.005);
    fields.annualPremium = prem ? F(prem.n, fmtc(prem.n), interleaved(prem.ln) ? 'medium' : 'high', prem.ln, undefined, { second: reconciles }) : U();
    fields.amountDue = due ? F(due.v, due.d, interleaved(due.ln) ? 'medium' : 'high', due.ln, undefined, { second: reconciles }) : U();
    const feesF = fees.length ? F(fees.map(f => ({ label: f.label, amount: f.amount })), fees.map(f => `${f.label} ${f.amount == null ? 'unclear' : fmtc(f.amount)}`).join('; '), feeConf, feeLn, fees.map(f => f.note).filter(Boolean).join('; ') || undefined, { second: reconciles }) : U();
    fields.feesTotal = fees.length && !unclear ? F(feeTotal, fmtc(feeTotal), feesF.confidence, feeLn, undefined, { second: reconciles }) : U();

    // year built / roof year
    const thisYear = (opts.today ? new Date(opts.today) : new Date()).getFullYear();
    const yr = (re, key, conf) => {
      const h = scan([re], rest => { const m = /(\d{4})/.exec(rest); return m ? { y: +m[1] } : null; });
      fields[key] = h ? (h.y >= 1850 && h.y <= thisYear ? F(h.y, String(h.y), conf || 'high', h.ln, undefined, { second: false }) : F(h.y, String(h.y), 'low', h.ln)) : U();
    };
    yr(/Year Built:?\s*/i, 'yearBuilt');
    yr(/(?:Roof Installation Year|Roof Year|Year Roof Installed)\s*:?\s*/i, 'roofYear');
    if (fields.roofYear.value == null) {
      const h = scan([/\bRoof:\s*[^,\n]*,\s*/i], rest => { const m = /^(\d{4})/.exec(rest); return m ? { y: +m[1] } : null; });
      if (h && h.y >= 1850 && h.y <= thisYear) fields.roofYear = F(h.y, String(h.y), 'medium', h.ln);
    }

    // no settlement interpretation: a line that mentions actual cash value / ACV / replacement cost, or the roof with settlement words, only gets a page reference.
    lines.forEach(ln => {
      const roofSettle = /\broof/i.test(ln.norm) && /settle|payment|\bpaid\b|\bpay\b|valued|surfac|depreciat|cosmetic|schedule/i.test(ln.norm);
      if (!(/actual\s+cash\s+value|\bACV\b|replacement\s+cost/i.test(ln.norm) || roofSettle)) return;
      if (noteItems.some(w => w.page === ln.page && w.line === ln.line)) return;
      addNote(ln, { kind: 'settlement', ask: ASK(ln), fieldKeys: [] });
    });
    // 7.2: only the declarations page is read. A fixed, text-free prompt points at the next page (deductibles / liability often continue there).
    if (dtDetail.block && dtDetail.block.length) {
      const di = pages.findIndex(p => p.page === dtDetail.block[0]);
      if (di >= 0 && di + 1 < pages.length) addNote({ page: pages[di + 1].page, line: 0 }, { kind: 'next-page', ask: `Check page ${pages[di + 1].page} for deductibles and liability. This reader did not read it.`, fieldKeys: [] });
    }
    // page notes (no text) travel with the parse result; analyze() turns them into page-reference questions
    Object.defineProperty(fields, 'pageNotes', { value: { value: noteItems }, enumerable: false, writable: true });   // not a field: invisible to the field table, edits and scorers
    // OCR: material fields need the reader's confirmation and never feed flags/questions until confirmed
    Object.keys(fields).forEach(k => { const f = fields[k]; if (MATERIAL.has(k) && f && f.value != null && (f.source === 'ocr' || f.source === 'mixed')) f.needsConfirmation = true; });
    const ocrPages = pages.filter(p => p.ocrConfidence != null);
    if (ocrPages.length) {
      const mean = ocrPages.reduce((a, p) => a + p.ocrConfidence, 0) / ocrPages.length;
      if (mean < 70) warnings.push('Low OCR confidence on pages ' + ocrPages.map(p => p.page).join(', ') + ' - check every number');
    }
    recompute(fields);   // computed deductible amounts inherit the least reliable input (needs the OCR flags set just above)
    return done({ fields, carrierKey: carrierEnum, docType, warnings, incomplete: opts.incomplete || null });
  }

  // ---------- recompute + edits (one place; policy.js must call applyEdit/recompute, never re-implement) ----------
  const unknownField = () => ({ value: null, display: 'Not found', confidence: 'unknown', page: null, line: null });
  // 4B: percent x Coverage A amounts are removed (finder posture: only printed amounts are shown). recompute() stays as a null-safe API for policy.js and
  // only clears a leftover legacy computed amount.
  function recompute(fields) {
    ['windHail', 'allPerils'].forEach(p => { const amt = fields[p + 'Amount']; if (amt && amt.computed) fields[p + 'Amount'] = unknownField(); });
    return fields;
  }
  const EDIT = {
    covA: ['money', 20000, 20000000, 'Coverage A'], otherStructures: ['money', 0, 20000000, 'Other structures'], personalProperty: ['money', 0, 20000000, 'Personal property'],
    lossOfUse: ['money', 0, 20000000, 'Loss of use'], lossOfRents: ['moneyOrText', 0, 20000000, 'Loss of rents'], liability: ['money', 10000, 10000000000, 'Liability'],
    liabilityAggregate: ['money', 10000, 10000000000, 'Liability aggregate'], medPay: ['money', 100, 100000, 'Medical payments'],
    allPerilsAmount: ['money', 100, 20000000, 'Deductible'], windHailAmount: ['money', 100, 20000000, 'Wind/hail deductible'],
    annualPremium: ['premium', 1, 1000000, 'Annual premium'], amountDue: ['premium', 0, 1000000, 'Amount due'],
    allPerilsPct: ['pct'], windHailPct: ['pct'], lossOfRentsMonths: ['int', 1, 60, 'Months of rent'], yearBuilt: ['year'], roofYear: ['year'],
    termStart: ['date'], termEnd: ['date'],
  };
  const TEXT_BAD = /[<>{}\u0000-\u001f]/;
  function editDate(raw) {
    const s = String(raw).trim();
    let m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s), y, mo, d;
    if (m) { y = +m[1]; mo = +m[2]; d = +m[3]; if (!validDate(y, mo, d)) return null; }
    else {
      m = new RegExp(DATE_RE.source, 'i').exec(s);
      if (!m || m.index !== 0 || m[0].length !== s.length) return null;
      const dm = dateFromMatch(m); if (!dm) return null; y = dm.y;
      return y >= 1990 && y <= 2100 ? dm.iso : null;
    }
    return y >= 1990 && y <= 2100 ? `${y}-${String(mo).padStart(2, '0')}-${String(d).padStart(2, '0')}` : null;
  }
  // validateEdit(key, raw, fields?) => {ok:true, value, display, confidence:'edited', source:'you'} | {ok:false, reason, message:'Not saved: ...'}.
  function validateEdit(key, raw, fields) {
    const no = reason => ({ ok: false, reason, message: 'Not saved: ' + reason });
    const yes = (value, display, warning) => Object.assign({ ok: true, value, display, confidence: 'edited', source: 'you' }, warning ? { warning } : {});
    const spec = EDIT[key];
    if (!spec) return no('this field cannot be edited here');
    const s = raw == null ? '' : String(raw).trim();
    if (!s) return no('enter a value first');
    if (s.length > 300) return no('that is too long');
    const kind = spec[0], f = fields || {};
    if (kind === 'money' || kind === 'premium' || kind === 'moneyOrText') {
      if (kind === 'moneyOrText' && /^actual\s+loss$/i.test(s)) return yes('Actual Loss', 'Actual Loss');
      const n = parseMoney(s);
      if (n == null || !Number.isFinite(n)) return no('enter a dollar amount such as $250,000 (digits and commas only)');
      if (n < spec[1] || n > spec[2]) return no(`${spec[3]} should be between ${fmt(spec[1])} and ${fmt(spec[2])}`);
      const cv = f.covA && typeof f.covA.value === 'number' ? f.covA.value : null;
      if ((key === 'allPerilsAmount' || key === 'windHailAmount') && cv != null && n >= cv) return no('a deductible must be less than Coverage A');
      const warn = (key === 'otherStructures' || key === 'personalProperty') && cv != null && n > cv * 1.5 ? 'more than 1.5 times Coverage A - check it' : null;
      return yes(n, kind === 'premium' ? fmtc(n) : fmt(n), warn);
    }
    if (kind === 'pct') {
      const m = /^(\d+(?:\.\d+)?)\s*%?$/.exec(s);
      if (!m) return no('enter a percent such as 2 or 2%');
      const n = +m[1]; if (n < 0.1 || n > 20) return no('a deductible percent should be between 0.1 and 20');
      return yes(n, n + '%');
    }
    if (kind === 'int') {
      const m = /^(\d{1,3})(?:\s*months?)?$/i.exec(s);
      if (!m) return no('enter a whole number');
      const n = +m[1]; if (n < spec[1] || n > spec[2]) return no(`${spec[3]} should be between ${spec[1]} and ${spec[2]}`);
      return yes(n, n + ' months');
    }
    if (kind === 'year') {
      const m = /^(\d{4})$/.exec(s), top = new Date().getFullYear();
      if (!m || +m[1] < 1850 || +m[1] > top) return no(`enter a four-digit year between 1850 and ${top}`);
      return yes(+m[1], m[1]);
    }
    if (kind === 'date') {
      const iso = editDate(s);
      if (!iso) return no('enter a real calendar date such as 2027-01-15 or JAN 15 2027');
      if (key === 'termEnd' && f.termStart && typeof f.termStart.value === 'string' && iso <= f.termStart.value) return no('the end date must be after the start date');
      if (key === 'termStart' && f.termEnd && typeof f.termEnd.value === 'string' && iso >= f.termEnd.value) return no('the start date must be before the end date');
      return yes(iso, iso);
    }
    if (kind === 'settle') {
      const v = /^(replacement\s+cost|rc)$/i.test(s) ? 'Replacement Cost' : /^(actual\s+cash\s+value|acv)$/i.test(s) ? 'Actual Cash Value' : null;
      return v ? yes(v, v) : no('enter Replacement Cost or Actual Cash Value');
    }
    if (kind === 'last4') {
      if (!/^[A-Za-z0-9]{4}$/.test(s)) return no('enter exactly four letters or digits');
      return yes(s, s);
    }
    if (TEXT_BAD.test(s) || !/[A-Za-z0-9]{2}/.test(s)) return no('that text has characters that are not allowed or is too short');
    return yes(s, s);
  }
  // applies a valid edit: stored as confidence 'edited', source 'you' (never a document finding), then ONE recompute. Invalid => nothing changes.
  function applyEdit(fields, key, raw) {
    const v = validateEdit(key, raw, fields);
    if (!v.ok) return v;
    fields[key] = { value: v.value, display: v.display, confidence: 'edited', page: null, line: null, source: 'you', signals: ['edited'], edited: true };
    recompute(fields);
    return Object.assign({ field: fields[key] }, v);
  }

  // ---------- analysis ----------
  // Reports what the document says; never a coverage conclusion. Missing never means "not covered".
  const LIMIT_ROWS = [['Dwelling (Coverage A)', 'covA'], ['Other structures', 'otherStructures'], ['Personal property', 'personalProperty'], ['Loss of rents / fair rental value', 'lossOfRents'],
    ['Loss of use', 'lossOfUse'], ['Liability (each occurrence)', 'liability'], ['Medical payments to others', 'medPay']];
  const MATERIAL_LABELS = { covA: 'Dwelling (Coverage A)', otherStructures: 'Other structures', personalProperty: 'Personal property', lossOfRents: 'Loss of rents', lossOfRentsMonths: 'Months of rent', lossOfUse: 'Loss of use',
    liability: 'Liability', liabilityAggregate: 'Liability aggregate', medPay: 'Medical payments', allPerilsPct: 'All-perils deductible %', allPerilsAmount: 'All-perils deductible', windHailPct: 'Wind/hail deductible %',
    windHailAmount: 'Wind/hail deductible', termStart: 'Term start', termEnd: 'Term end', annualPremium: 'Annual premium', amountDue: 'Amount due', feesTotal: 'Fees total' };
  function analyze(fields, opts) {
    opts = opts || {};
    const today = opts.today ? new Date(opts.today) : new Date();
    const mk = o => { Object.defineProperty(o, 'covered', { get: () => o.limits, enumerable: false }); Object.defineProperty(o, 'notCovered', { get: () => o.notFound, enumerable: false }); Object.defineProperty(o, 'gaps', { get: () => o.questions, enumerable: false }); return o; };   // legacy aliases (not enumerable) until the UI is updated
    if (opts.docType && !DocType.isProperty(opts.docType)) return mk(nonPropertyAnalysis(opts.docType, fields));
    // D3: only high / medium / edited values that are not waiting on confirmation and not competing feed lists and questions; everything else is in the field table + Check list only
    const usable = f => !!f && f.value != null && !f.needsConfirmation && !f.competing && (f.confidence === 'high' || f.confidence === 'medium' || f.confidence === 'edited');
    const v = k => (usable(fields[k]) ? fields[k].value : null);
    const limits = [], notFound = [], questions = [], checkList = [];
    const FE3650_URL = 'https://doi.nv.gov/uploadedFiles/doinvgov/_public-documents/Consumers/Home/State_Farm/FE-3650.pdf';
    const q = (level, text, fieldKeys, extra) => questions.push(Object.assign({ level, text, fieldKeys }, extra || {}));
    const num = x => typeof x === 'number';
    Object.keys(MATERIAL_LABELS).forEach(k => {
      const f = fields[k]; if (!f) return;
      if (f.competing) checkList.push({ fieldKey: k, label: MATERIAL_LABELS[k], display: f.display, page: f.page, reason: 'several amounts found near this label: none used until you enter the right one' });
      else if (f.value != null && f.needsConfirmation) checkList.push({ fieldKey: k, label: MATERIAL_LABELS[k], page: f.page, reason: 'read by OCR or low confidence: confirm against your PDF', display: f.display });
      else if (f.value != null && f.confidence === 'low') checkList.push({ fieldKey: k, label: MATERIAL_LABELS[k], display: f.display, page: f.page, reason: 'low confidence: confirm against your PDF' });
    });
    LIMIT_ROWS.forEach(([label, k]) => {
      const f = fields[k], x = v(k);
      if (f && (f.competing || (f.value != null && !usable(f)))) return;   // listed under "Check these against your PDF", never in a summary list
      if (x == null) notFound.push({ label, text: label + ': not found in the pages read', fieldKeys: [k] });
      else limits.push({ label, text: label + ': ' + f.display + (f.confidence === 'edited' ? ' (entered by you)' : ''), fieldKeys: [k] });
    });

    // page-reference questions from the parser's notes (no policy text).
    const askSeen = new Set(), notes = fields.pageNotes && Array.isArray(fields.pageNotes.value) ? fields.pageNotes.value : [];
    notes.forEach(w => {
      if (w.ask && !askSeen.has(w.ask + '|' + w.line)) { askSeen.add(w.ask + '|' + w.line); q('ask', w.ask, w.fieldKeys || []); }
    });
    // "Not found" prompts only (no computed or interpretive questions)
    const liab = v('liability');
    if (liab == null && !(fields.liability && (fields.liability.needsConfirmation || fields.liability.competing || fields.liability.value != null))) q('ask', 'No liability limit was found in the pages read. Check the page or ask your agent.', ['liability']);
    if (!notes.some(w => w.kind === 'topic-vacancy')) q('ask', 'Vacancy not found in the pages read. Ask how vacancy is treated.', []);
    return mk({ limits, notFound, questions, checkList, wording: [] });   // v1: no policy wording cards; always empty
  }

  return { parsePolicy, analyze, recompute, validateEdit, applyEdit, parseMoney, parseDate, parseTerm, normalizeOcr, detectCarrier, last4, classifyInsured, normalizeForm, firstMoney, findMoney, validDate, stripFormCodes,
    detectDocType: DocType.detectDocType, US_STATES, maskString: Redact.maskString, maskTyped: Redact.maskTyped };
});
