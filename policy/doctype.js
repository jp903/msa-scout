// SPDX-License-Identifier: AGPL-3.0-only
// Document-type detection for the policy reader. Pure: no DOM, no network, no storage.
// DEFAULT DENY: a document is a property policy only on POSITIVE evidence:
//   (a) a title / form cue AND (b) at least two distinct property coverage labels (A/B/C/D), each followed on its row by a money amount.
//   7.2: the title cue and both amounts must be on ONE page, and that must be the only such page in the file.
// Any auto or umbrella cue fails closed. Property + auto/umbrella cues together => 'unsupported' (mixed document). There is no 'unknown' type.
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.PolicyDocType = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  const PROPERTY_TYPES = ['rental-dwelling-certificate', 'homeowners-dec', 'dwelling-iso', 'texas-tdp'];

  // 4C: the words 'umbrella' / 'excess liability' in body text do not count
  const UMBRELLA_CUES = [];   // step 5.4: umbrella is decided only by an umbrella declarations TITLE (+ a limit amount); body words such as 'Required Underlying' never count
  // STRONG auto cues (step 3C2): structural only. WEAK cues (company names such as "Mutual Automobile Insurance Company",
  // the phrases "automobile insurance"/"auto insurance", copyright footers, property-peril "collision"/"vehicles") count for nothing.
  const STRONG_AUTO = [
    /\bAuto(?:mobile)?\s+Declarations\b/i,   // 4B: "personal auto policy" in body text no longer counts; only a title/heading line does (autoTitle, as in 4C)
 /\bPersonal Car Policy\b/i,
    /\bVIN\b\s*:/, /\bVIN\b[ \t]*[A-Za-z0-9]{6,}/, /\bVehicles?\s*(?:\(s\)\s*)?covered\b/i, /\bVehicle\s+\d+\s*:/i,
    /\binsure\b[^\n]{0,60}\bvehicles?\b/i, /\bBodily Injury\b[^\n]{0,80}\beach person\b/i,
    /Uninsured\s*\/?\s*Underinsured\s+Motorist/i,
  ];
  const VEHICLE_TABLE = /^[ \t]*(?:Vehicles?|Coverages)(?:[ \t]*\(s\))?[ \t]*:?[ \t]*$/im;
  function strongAutoCount(text) {
    let n = count(STRONG_AUTO, text);
    if (/\bCollision\b/i.test(text) && (VEHICLE_TABLE.test(text) || text.split('\n').some(l => /\bComprehensive\b/i.test(l) && /\b(?:Deductible|Vehicle)/i.test(l)))) n++;
    return n;
  }
  // umbrella heading evidence: a title-like line, never a sentence about other policies
  const UMB_HEADINGS = ['UMBRELLA POLICY', 'UMBRELLA DECLARATIONS', 'PERSONAL LIABILITY UMBRELLA', 'COMMERCIAL LIABILITY UMBRELLA', 'EXCESS LIABILITY POLICY', 'EXCESS LIABILITY DECLARATIONS'];
  const MARKETING = /because you also have|also have|other policies you have|multiple lines|with us\b|other policies/i;
  const UMB_LIMIT = /(?:Each Occurrence|(?:Annual|General)?\s*Aggregate|Self-Insured Retention|Retained Limit)\b[^\n]*(?:\$\s*\d|\d{1,3}(?:\s*,\s*\d{3})+)/i;
  // drop marketing sentences about other lines before any cue detection
  function stripMarketing(text) {
    return String(text).split(/\r?\n/).map(line => line.split(/(?<=[.!?])\s+/).filter(sn => !/(because you also have|also have|other policies you have|multiple lines|ask your agent|questions about)/i.test(sn)).join(' ')).filter(l => !/^\s*(?:\u00a9|\(c\)|copyright\b)/i.test(l)).join('\n');
  }
  function umbrellaHeading(text) {
    return String(text).split(/\r?\n/).slice(0, 15).some(raw => {
      const line = stripColon(raw).toUpperCase();
      if (!line || MARKETING.test(line)) return false;
      return UMB_HEADINGS.some(h => line.startsWith(h) || (line.includes(h) && h.length / line.length >= 0.5) || (line.startsWith('PERSONAL UMBRELLA') && /^PERSONAL UMBRELLA( POLICY| DECLARATIONS)?$/.test(line)));
    });
  }
  // ---- 4C title helpers: a title line is short, has no colon / money / sentence punctuation
  const stripColon = l => String(l).trim().replace(/\s+/g, ' ').replace(/\s*:\s*$/, '');   // 6.2: a heading may end with ':' ("INSURANCE QUOTE:"); 'Label: value' text still has a colon left and is not a heading
  const titleLines = (text, n) => String(text).split(/\r?\n/).slice(0, n).map(stripColon).filter(l => l && l.length <= 70 && !/[:$]/.test(l) && !/[.!?]\s*\S/.test(l) && l.split(' ').length <= 9);
  const words = l => l.toUpperCase().replace(/[^A-Z ]+/g, ' ').split(/\s+/).filter(Boolean);
  // 5.4 strict gate: heading-only. A heading is a short line (<= 60 chars, <= 9 words), no money, not a sentence ending in a period,
  // mostly caps or title case. A quote-like marker in ANY heading on ANY page, or a "Quote No."/"Quote #" label anywhere, rejects the whole document.
  const NOT_POLICY = /\bNOT A POLICY\b/i;
  const QUOTE_MARKERS = ['QUOTE', 'QUOTATION', 'PROPOSAL', 'BINDER', 'APPLICATION', 'SPECIMEN'];
  const QUOTE_LABEL = /\bquote\s*(?:no\b|number\b|#)/i;
  const SMALL = ['of', 'for', 'the', 'a', 'an', 'and', 'to', 'no', 'or', 'on', 'in'];
  function isHeading(line) {
    const l = stripColon(line);
    if (!l || l.length > 60 || /[$:]/.test(l) || /[.!?]$/.test(l)) return false;
    const w = l.split(' ');
    if (w.length > 9) return false;
    return w.every(x => { const a = x.replace(/[^A-Za-z]/g, ''); return !a || /^[A-Z]/.test(a) || SMALL.indexOf(a) >= 0 || !/[a-z]/.test(a); });
  }
  // 7.2: a heading may also carry an inline colon ("PROPOSAL: Rental Dwelling Policy"): the part before the FIRST colon is tested as a heading too.
  // That head must be only a marker word plus INSURANCE / POLICY ("Application Date: ..." is a label, not a heading).
  const HEAD_FILL = ['INSURANCE', 'POLICY', 'NOT', 'A', 'THE'];
  function headCandidates(raw) {
    const out = [], whole = stripColon(raw);
    if (isHeading(raw)) out.push({ line: whole, inline: false });
    const i = String(raw).indexOf(':');
    if (i > 0 && i < String(raw).length - 1) { const head = String(raw).slice(0, i).trim(); if (head && isHeading(head)) out.push({ line: stripColon(head), inline: true }); }
    return out;
  }
  const CERT_HEADING = /\bCERTIFICATE OF (?:(?:LIABILITY|PROPERTY) )?INSURANCE\b|\bEVIDENCE OF PROPERTY INSURANCE\b|\bACORD\b/;
  const quoteHeading = text => String(text).split(/\r?\n/).some(raw => headCandidates(raw).some(h => {
    if (NOT_POLICY.test(h.line)) return true;
    const w = words(h.line);
    if (CERT_HEADING.test(w.join(' '))) return true;
    return w.some(x => QUOTE_MARKERS.indexOf(x) >= 0) && (!h.inline || w.every(x => QUOTE_MARKERS.indexOf(x) >= 0 || HEAD_FILL.indexOf(x) >= 0));
  }));
  const quotePage = text => QUOTE_LABEL.test(text) || quoteHeading(text);
  // 4B: a TITLE line is only the marker plus filler words ("PERSONAL AUTO POLICY DECLARATIONS"), or a short company-name prefix before it; a sentence that starts with "Personal auto ..." is not a title
  const AUTO_MARKERS = ['COMMERCIAL AUTO', 'BUSINESS AUTO', 'PERSONAL AUTO', 'AUTO POLICY', 'AUTOMOBILE POLICY'];
  const AUTO_FILL = ['POLICY', 'DECLARATIONS', 'DECLARATION', 'COVERAGE', 'INSURANCE', 'SUMMARY', 'CERTIFICATE', 'PAGE', 'RENEWAL', 'NOTICE', 'ID', 'CARD', 'PART'];
  function isAutoTitleLine(l) {
    const t = ' ' + l.toUpperCase().replace(/[^A-Z ]+/g, ' ').replace(/\s+/g, ' ').trim() + ' ';
    return AUTO_MARKERS.some(m => {
      const k = ' ' + m + ' ';
      if (t.startsWith(k)) return t.slice(k.length).trim().split(' ').filter(Boolean).every(w => AUTO_FILL.indexOf(w) >= 0);
      return t.endsWith(k) && t.slice(0, t.length - k.length).trim().split(' ').filter(Boolean).length <= 3;
    });
  }
  const AUTO_SCHEDULE = /^(?:VEHICLE SCHEDULE|SCHEDULE OF (?:COVERED )?(?:AUTOS|VEHICLES|AUTOMOBILES)|SCHEDULE OF COVERED AUTOS)$/;
  const autoTitle = text => titleLines(text, 400).some(l => isAutoTitleLine(l) || AUTO_SCHEDULE.test(words(l).join(' ')));
  const COMMERCIAL_CUES = [/COMMERCIAL GENERAL LIABILITY/i, /BUSINESSOWNERS?/i, /COMMERCIAL PROPERTY/i, /WORKERS'?\s*COMPENSATION/i, /COMMERCIAL AUTO/i, /PROFESSIONAL LIABILITY/i];

  // title / form-evidence cues, by property type
  const TYPE_CUES = [
    ['rental-dwelling-certificate', [/Rental Dwelling Pol/i, /\bFP-?8107\b/i]],
    ['homeowners-dec', [/HOMEOWNERS POLICY/i, /Location of Residence Premises/i, /\bHO[-\s]?\d\b/i, /\bHO\s?00\s?0\d\b/i]],
    ['texas-tdp', [/\bTDP-?\d/i]],
    ['dwelling-iso', [/Dwelling Fire/i, /Dwelling Property/i, /\bDP[-\s]?[123]\b/i, /\bDP\s?00\s?0\d\b/i, /\bLandlord\b[^\n]{0,60}\bPolic/i]],
  ];

  // coverage labels; each must be followed on its own row by a money amount
  const MONEY_AFTER = /\$\s*\d|\d{1,3}(?:\s*,\s*\d{3})+/;
  const LABELS = {
    A: /\bCoverage\s+A\b|\bDwelling\b/i,
    B: /\bCoverage\s+B\b|\bOther Structures\b/i,
    C: /\bCoverage\s+C\b|\bPersonal Property\b/i,
    D: /\bCoverage\s+D\b|\bFair Rental(?: Value)?\b|\bLoss of Rents?\b/i,
  };
  // 4C: each label binds only the text up to the next label (any coverage label) on its row; an amount outside its own segment does not count
  function labelsWithAmounts(text) {
    const found = new Set();
    String(text).split(/\r?\n/).forEach(line => {
      const hits = [];
      Object.keys(LABELS).forEach(k => { const re = new RegExp(LABELS[k].source, 'gi'); let m; while ((m = re.exec(line))) hits.push({ k, s: m.index, e: m.index + m[0].length }); });
      hits.sort((a, b) => a.s - b.s);
      hits.forEach((h, i) => { const end = i + 1 < hits.length ? hits[i + 1].s : line.length; if (MONEY_AFTER.test(line.slice(h.e, end))) found.add(h.k); });
    });
    return found;
  }
  const count = (res, t) => res.filter(re => re.test(t)).length;

  // opts is accepted for compatibility (carrierKnown no longer rescues anything: default deny)
  function detectDocTypeDetail(pages) {
    const pageTexts = (pages || []).map(p => stripMarketing(String((p && p.text) || '')));
    const text = pageTexts.join('\n');
    const quote = pageTexts.some(quotePage), autoTitled = pageTexts.some(autoTitle), umbTitled = pageTexts.some(umbrellaHeading);
    const strongAuto = strongAutoCount(text) + (autoTitled ? 1 : 0), auto = strongAuto, umb = count(UMBRELLA_CUES, text), com = count(COMMERCIAL_CUES, text);
    const umbHead = umbTitled, umbFull = umbHead && UMB_LIMIT.test(text);
    // 5.4b: property cues = a title/form cue on page N AND two labelled amounts that are BOTH on page N or BOTH on page N+1
    // (never split one per page, never page N+2 or later). The N+1 page must not carry a heading for a different document type.
    const typeOf = t => { for (const [type, res] of TYPE_CUES) if (res.some(re => re.test(t))) return type; return null; };
    const otherDocHeading = t => String(t).split(/\r?\n/).some(raw => headCandidates(raw).some(h => { const l = h.line; return COMMERCIAL_CUES.some(re => re.test(l)) || isAutoTitleLine(l) || umbrellaHeading(l); }));
    const types = pageTexts.map(typeOf), lbs = pageTexts.map(labelsWithAmounts);
    // 7.2: exactly ONE declarations page: a title/form cue AND two labelled amounts on that SAME page. Two or more such pages (consecutive or not), or any other
    // page with a property title plus ANY labelled coverage amount, means more than one document. Nothing is read from any other page.
    let titleType = null, labels = new Set(), block = null;
    const declIdx = [], otherPropIdx = [];
    pageTexts.forEach((pt, i) => { if (!types[i]) return; if (lbs[i].size >= 2) declIdx.push(i); else if (lbs[i].size >= 1) otherPropIdx.push(i); });
    const positive = declIdx.length >= 1;
    if (positive) { titleType = types[declIdx[0]]; labels = lbs[declIdx[0]]; if (declIdx.length === 1) block = [declIdx[0]]; }
    // 6.2: a commercial / CGL / auto / umbrella heading on ANY page, a second declarations block, or two policy numbers => not one property summary
    const anyOtherHeading = pageTexts.some(otherDocHeading);
    const secondBlock = positive && (declIdx.length >= 2 || otherPropIdx.length >= 1);
    // two distinct policy numbers: the first labelled number of each page ('Prior' / 'Previous' / 'Renewal of' numbers do not count)
    // 6.2 (review): the captured text is cut to its digit-bearing words (a trailing 'Policy Period' or name is not part of the number), OCR look-alikes
    // (O/0, I/L/1, S/5, B/8, Z/2) are folded, and two numbers count as different only when neither is a prefix of the other and they differ in 3+ places.
    // (Two real policies whose numbers differ in 1-2 characters are still caught by the second-declarations-block rule above.)
    const fold = x => x.replace(/O/g, '0').replace(/[IL]/g, '1').replace(/S/g, '5').replace(/B/g, '8').replace(/Z/g, '2');
    const core = x => { const o = []; for (const w of x.split(/\s+/)) { if (!/\d/.test(w)) break; o.push(w); } return fold(o.join('').toUpperCase().replace(/[^A-Z0-9]/g, '')); };
    const lev = (a, b) => { const d = Array.from({ length: b.length + 1 }, (_, k) => k); for (let x = 1; x <= a.length; x++) { let pr = d[0]; d[0] = x; for (let y = 1; y <= b.length; y++) { const t = d[y]; d[y] = Math.min(d[y] + 1, d[y - 1] + 1, pr + (a[x - 1] === b[y - 1] ? 0 : 1)); pr = t; } } return d[b.length]; };
    const pnumList = [];
    // 7.2: EVERY labelled policy number on every page is collected (global loop), not only the first per page
    pageTexts.forEach(t => { const re = /(?<!\b(?:Prior|Previous|Former|Replaces|Renewal of)\s)\bPolicy\s*(?:Number|No\.?|#)\s*[:#]?\s*([A-Z0-9][A-Z0-9\-\/ ]{3,24}[A-Z0-9])/gi; let m; while ((m = re.exec(t))) { const c = core(m[1]); if (c.length >= 4 && pnumList.indexOf(c) < 0) pnumList.push(c); } });
    let distinctNums = false;
    for (let a = 0; a < pnumList.length; a++) for (let b = a + 1; b < pnumList.length; b++) { const x = pnumList[a], y = pnumList[b]; if (!(x.startsWith(y) || y.startsWith(x)) && lev(x, y) > 2) distinctNums = true; }
    const multi = positive && (secondBlock || distinctNums);
    if (!positive) pageTexts.forEach((pt, i) => { titleType = titleType || types[i]; if (lbs[i].size > labels.size) labels = lbs[i]; });
    const scores = { quote, auto, strongAuto, umbrella: umb, umbrellaHeading: umbHead, commercial: com, labels: labels.size, title: titleType };
    let docType, reason = null;
    if (quote) { docType = 'unsupported'; reason = 'Quote, proposal or certificate: not read'; }
    else if (multi) { docType = 'unsupported'; reason = 'This file holds more than one policy or document, so this reader shows no fields for it.'; }
    else if (positive && anyOtherHeading) { docType = 'unsupported'; reason = 'mixed document: not read'; }
    else if (positive && (auto || umb || umbHead)) { docType = 'unsupported'; reason = 'mixed document: not read'; }
    else if (strongAuto && umbHead) { docType = 'unsupported'; reason = 'mixed document: not read'; }
    else if (strongAuto) docType = 'auto';
    else if (umbFull || umbHead) docType = 'umbrella';   // 6.2: a title-only umbrella heading gets the umbrella notice
    else if (umb) docType = 'unsupported';   // umbrella wording without a heading plus a limit amount: fail closed
    else if (auto) docType = 'auto';
    else if (positive) docType = titleType;
    else if (com) docType = 'commercial-other';
    else docType = 'unsupported';
    // a guess for the "not read" card (never any amounts)
    const guess = multi ? 'more than one policy or document' : quote ? 'quote, proposal, certificate or specimen (not a policy)' : reason ? 'mixed document (property with auto or umbrella wording)' : docType === 'unsupported' ? (titleType ? 'possible property policy, but not enough labelled limits to read it' : null) : docType;
    const blockPages = positive && block && docType === propertyOnly(docType) ? block.map(i => pages[i].page) : null;
    return { docType, scores, reason, guess, block: blockPages };
  }
  function propertyOnly(t) { return PROPERTY_TYPES.indexOf(t) >= 0 ? t : null; }
  const detectDocType = (pages, opts) => detectDocTypeDetail(pages, opts).docType;
  const isProperty = t => PROPERTY_TYPES.indexOf(t) >= 0;

  return { detectDocType, detectDocTypeDetail, isProperty, PROPERTY_TYPES };
});
