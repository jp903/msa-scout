// SPDX-License-Identifier: AGPL-3.0-only
// Single redaction layer for the policy reader. Pure functions: no DOM, no network, no storage.
// ONE ID tokenizer (findIds) is used for BOTH masking and the policy-number last 4:
//   normalize an ID by removing everything that is not a letter or digit (spaces, hyphens, dots, slashes),
//   an ID-like token has 6+ characters with 4+ digits after normalization.
// A token is found within the next 2 lines / 80 characters after a label (policy, pol., loan, account, acct, mortgage,
// reference, ref, certificate no), including when the label ends the previous line. Every later occurrence of the same
// normalized token is masked anywhere. Policy numbers become "[policy no. …NNNN]"; loan/account numbers are OMITTED
// ("[loan no. omitted]", no last 4). ZIPs, form codes, dollar amounts, dates, phone numbers and years are never masked.
// Masking is idempotent.
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.PolicyRedact = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  const alnum = s => String(s).replace(/[^A-Za-z0-9]/g, '');
  const digitsIn = s => (String(s).match(/\d/g) || []).length;
  const normId = s => alnum(s).toUpperCase();
  const last4 = s => { const a = alnum(s); return a.length >= 4 ? a.slice(-4) : null; };
  const idLike = n => n.length >= 6 && digitsIn(n) >= 4;
  const MASK_LOAN = '[loan no. omitted]';
  const HIDDEN = 'evidence hidden: contains an ID-like value';
  const MASK_NUM = '[number omitted]';   // 4E: generic masks never show a last 4; only the labelled policy number does
  const maskText = (kind, tok) => kind === 'loan' ? MASK_LOAN : kind === 'number' ? MASK_NUM : `[${kind} no. …` + (last4(tok) || '----') + ']';

  // "strong" label = it says number/no/#/id, or is a loan/account label: the value may sit anywhere in the window.
  // Weak labels (bare "Policy", "Ref") accept only the first word after the label.
  const NUMW = '(?:\\s*(?:number|no\\b\\.?|num\\b\\.?|#|id\\b))';
  const LABELS = [
    ['policy', new RegExp('\\b(?:prior\\s+|previous\\s+)?(?:policy|pol\\b\\.?|certificate\\s+(?:no\\b\\.?|number|#)|reference|ref\\b\\.?)' + NUMW + '?', 'gi')],
    ['loan', new RegExp('\\b(?:member|membership|claim|customer)' + NUMW, 'gi')],
    ['loan', new RegExp('\\b(?:loan|account|acct\\b\\.?|mortgage\\s+(?:loan\\s+)?(?:account|acct|number|no\\b|#))(?:' + NUMW + '|\\s*(?:account|acct\\b\\.?))*', 'gi')],
  ];
  const STRONG_RE = /number|no\b|num\b|#|\bid\b|certificate|mortgage|loan|account|acct/i;
  const MONTHS = 'JAN(?:UARY)?|FEB(?:RUARY)?|MAR(?:CH)?|APR(?:IL)?|MAY|JUN(?:E)?|JUL(?:Y)?|AUG(?:UST)?|SEP(?:T(?:EMBER)?)?|OCT(?:OBER)?|NOV(?:EMBER)?|DEC(?:EMBER)?';

  // real calendar shapes only (month 1-12, day 1-31): '12-34-5678' is an ID, not a date
  const ISO_DATE = /\b(?:19|20)\d\d-(?:0[1-9]|1[0-2])-(?:0[1-9]|[12]\d|3[01])\b/g;
  const MDY_DATE = /\b(?:0?[1-9]|1[0-2])[/.-](?:0?[1-9]|[12]\d|3[01])[/.-](?:\d{4}|\d{2})\b/g;
  // shapes that are never an ID: replaced by \u0001 (same length) while a window is scanned
  function shield(t, strong) {
    const blank = m => '\u0001'.repeat(m.length);
    const first = (m, off) => (strong && off === 0 ? m : blank(m));   // 5.5: an explicit ID label beats the date / comma-group shapes
    let u = t.replace(/\[[^\]]*\]/g, blank).replace(/\$\s*\d[\d,]*(?:\.\d+)?/g, blank).replace(/\b\d{1,3}(?:,\d{3})+(?:\.\d+)?\b/g, first);
    u = u.replace(new RegExp('\\b(?:' + MONTHS + ')\\.?\\s+\\d{1,2},?\\s+\\d{4}\\b', 'gi'), blank).replace(new RegExp('\\b(?:' + MONTHS + ')\\.?\\s*\\d{5,8}\\b', 'gi'), blank);
    u = u.replace(ISO_DATE, first).replace(MDY_DATE, first);
    // form codes FE-8443, HO-2797 are shielded EXCEPT as the first word right after the label: an explicit ID label beats the allowlist ('Policy Number: AB-12345')
    u = u.replace(/\b[A-Z]{1,3}-\d{3,5}(?:\.\d)?\b(?![-\w])/g, (m, off) => off === 0 ? m : blank(m));
    if (!strong) u = u.replace(/\b\d{5}-\d{4}\b/g, blank).replace(/\b\d{3}-\d{3}-\d{4}\b|\(\d{3}\)\s*\d{3}-\d{4}/g, blank);
    return u;
  }
  const isYear = w => /^(?:19|20)\d\d$/.test(w);

  // 6.1 STRONG labels (policy/loan/account/reference/certificate/member/claim number ...): the first value-like token after the label is ALWAYS collected,
  // whatever its length (3+ alphanumerics, at least one digit) or shape (bracketed, date-shaped, form-shaped). Explanatory sentences and a later
  // line's own "Label:" are skipped. Up to 4 non-blank lines are read. Date / form KEEP rules never restore a collected token (the token is masked first).
  function scanStrong(win) {
    const blank = m => '\u0001'.repeat(m.length);
    let u = win.replace(/\[(?:policy|loan) no\.[^\]]*\]|\[number [^\]]*\]/g, blank).replace(/[\[\]]/g, ' ');
    u = u.replace(/\$\s*\d[\d,]*(?:\.\d+)?/g, blank).replace(new RegExp('\\b(?:' + MONTHS + ')\\.?\\s+\\d{1,2},?\\s+\\d{4}\\b', 'gi'), blank).replace(new RegExp('\\b(?:' + MONTHS + ')\\.?\\s*\\d{5,8}\\b', 'gi'), blank);
    u = u.replace(/\([^)\n]*\)/g, m => /(?:[A-Za-z]{2,}\s+){2,}[A-Za-z]{2,}/.test(m) ? blank(m) : m);
    let off = 0, seen = 0;
    const lines = u.split('\n');
    for (let li = 0; li < lines.length && seen < 4; li++) {
      const line = lines[li], base = off; off += line.length + 1;
      if (!line.trim()) continue;
      seen++;
      const words = []; const re = /[A-Za-z0-9]+(?:[-./][A-Za-z0-9]+)*/g; let m;
      while ((m = re.exec(line))) words.push({ w: m[0], i: m.index, e: m.index + m[0].length });
      for (let a = 0; a < words.length; a++) {
        const w = words[a];
        const pre = /^[A-Za-z]{1,4}$/.test(w.w) && a + 1 < words.length && /\d/.test(words[a + 1].w) && /^[ \t-]$/.test(line.slice(w.e, words[a + 1].i));
        if (!pre && !(/\d/.test(w.w) && normId(w.w).length >= 3)) continue;
        const before = line.slice(0, w.i), seg = before.slice(before.lastIndexOf(':') + 1);
        const lead = before.slice(0, Math.max(0, before.lastIndexOf(':'))), leadWords = (lead.match(/[A-Za-z]{2,}/g) || []).length;
        if (before.includes(':') && leadWords >= 1 && leadWords <= 3 && !/\)\s*$/.test(lead)) return null;   // another field's "Label:" sits before the value: this label has no value of its own
        const alpha = (seg.match(/[A-Za-z]{2,}/g) || []).length;
        if (!pre && isYear(w.w) && alpha > 0) continue;
        if (alpha >= 5 && (!idLike(normId(w.w)) || /^(?:\d{4}-\d\d-\d\d|\d{1,2}[/.-]\d{1,2}[/.-]\d{2,4})$/.test(w.w))) continue;   // inside an explanatory sentence only a clear ID-shaped word counts (dates in prose do not)
        if (seen > 1 && alpha > 0) { if (/:/.test(before)) return null; break; }   // another label's line / prose on a later line
        let norm = normId(w.w), last = pre ? words[a + 1] : w, li2 = pre ? a + 1 : a;
        if (pre) norm = normId(w.w) + normId(words[a + 1].w);
        for (let b = li2 + 1; b < words.length; b++) {
          const gap = line.slice(last.e, words[b].i);
          if (!(gap.length > 0 && gap.length <= 6 && /^[ \t]*[-./]?[ \t]*$/.test(gap)) || !/\d/.test(words[b].w)) break;
          norm += normId(words[b].w); last = words[b];
          if (norm.length > 28) break;
        }
        if (norm.length >= 3) return { norm, start: base + w.i };
      }
    }
    return null;
  }

  // Scan the window after one label. Returns {norm,start}, {uncertain:true,norm} or null.
  function scanWindow(win, strong) {
    if (strong) return scanStrong(win);
    const u = shield(win, strong);
    const words = []; const re = /[A-Za-z0-9]+(?:(?:[-./]|(?<=\d),(?=\d))[A-Za-z0-9]+)*/g; let m;
    while ((m = re.exec(u))) words.push({ w: m[0], i: m.index, e: m.index + m[0].length });
    for (let a = 0; a < words.length; a++) {
      if (!strong && a > 0) break;
      // 5.5: a 1-4 letter prefix word joined to a digit word by one space or hyphen is part of the id ('LN 4521')
      const pre = strong && /^[A-Za-z]{1,4}$/.test(words[a].w) && a + 1 < words.length && /\d/.test(words[a + 1].w) && /^[ \t-]$/.test(u.slice(words[a].e, words[a + 1].i));
      if (!pre && !/\d/.test(words[a].w)) { if (!strong) break; continue; }
      if (!strong && /[^\s:#=—–.\-\u0001]/.test(u.slice(0, words[a].i))) break;
      let norm = normId(words[a].w), last = words[a], li = a;
      for (let b = a + 1; b < words.length; b++) {
        const gap = u.slice(last.e, words[b].i);
        // strong labels: groups may be separated by any spacing, one hyphen/dot/slash ('77  01  234', '12 - 34 - 5678'); weak labels: one space only
        const gapOk = strong ? (gap.length > 0 && gap.length <= 6 && /^[ \t]*[-./]?[ \t]*$/.test(gap)) : /^[ \t]$/.test(gap);
        if (!gapOk || !/\d/.test(words[b].w) || (!strong && isYear(words[b].w))) break;
        norm += normId(words[b].w); last = words[b]; li = b;
        if (norm.length > 28) break;
      }
      if (idLike(norm)) return { norm, start: words[a].i };
      if (words[a].w.length >= 4 && digitsIn(words[a].w) >= 2 && !isYear(words[a].w)) return { uncertain: true, norm: normId(words[a].w), start: words[a].i };
      a = li;
    }
    return null;
  }

  // THE tokenizer. Returns [{norm, kind, strong, prior, page, line}] (or {uncertain:true,...}) in document order per label kind.
  function findIds(pages) {
    const out = [];
    for (const pg of pages || []) {
      const text = String((pg && pg.text) || '').replace(/[“”°]/g, '');
      for (const [kind, reSrc] of LABELS) {
        const re = new RegExp(reSrc.source, reSrc.flags); let m;
        while ((m = re.exec(text))) {
          if (m[0] === '') { re.lastIndex++; continue; }
          const rest = text.slice(m.index + m[0].length);
          // label continuation: skip separators and up to 2 line breaks (blank lines count), then look at the next 80 chars
          const sep = /^[ \t:#=—–.-]*(?:\r?\n[ \t:#=—–.-]*){0,2}/.exec(rest)[0];
          const strong = STRONG_RE.test(m[0]);
          const win = strong ? rest.slice(sep.length, sep.length + 400) : rest.slice(sep.length).split(/\r?\n/).slice(0, 3).join('\n').slice(0, 160);   // weak: 3 lines / 160 chars; strong: scanStrong reads up to 4 non-blank lines

          const r = scanWindow(win, strong);
          if (!r) continue;
          const line = text.slice(0, m.index + m[0].length + sep.length + r.start).split('\n').length;
          const base = { kind, strong, prior: /^(?:prior|previous)/i.test(m[0]), page: pg.page, line };
          out.push(Object.assign({ norm: r.norm }, r.uncertain ? { uncertain: true } : {}, base));
        }
      }
    }
    return out;
  }

  function collectSensitive(pages) {
    const found = new Map();   // normalized token -> kind (loan wins over policy)
    for (const id of findIds(pages)) {
      if (!id.norm) continue;
      const k = found.get(id.norm);
      if (!k || id.kind === 'loan') found.set(id.norm, id.kind);
    }
    return Array.from(found, ([token, kind]) => ({ token, kind })).sort((a, b) => b.token.length - a.token.length);
  }

  // Policy number from the SAME tokenizer: the first non-prior policy id (an explicit "Policy Number" label wins).
  function policyId(pages) {
    const all = findIds(pages);
    const loans = new Set(all.filter(i => i.norm && i.kind === 'loan').map(i => i.norm));
    const pick = all.filter(i => i.norm && !i.uncertain && i.kind === 'policy' && !i.prior && !loans.has(i.norm));
    const best = pick.find(i => i.strong) || pick[0] || null;
    return best ? { norm: best.norm, last4: best.norm.slice(-4), page: best.page, line: best.line } : null;
  }

  const escRe = s => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  // every later occurrence: any spacing / hyphen / dot / slash between the characters of the normalized token
  function tokenRe(token) {
    return new RegExp('(?<![A-Za-z0-9$,])' + normId(token).split('').map(escRe).join('[ \\t\\-./]?') + '(?![A-Za-z0-9])', 'gi');
  }

  // ---- 4E generic pass: mask EVERY letters+digits token and EVERY 5+ digit run (spaces/hyphens between groups allowed), except the shapes below ----
  const FORM_PREFIX = 'FE|HO|FP|DP|TDP|CU|HW|MS|PS|DF|CP|HF';
  const STREET_SUFFIX = 'St|Street|Ave|Avenue|Rd|Road|Dr|Drive|Ln|Lane|Blvd|Boulevard|Ct|Court|Way|Pkwy|Parkway|Hwy|Highway|Cir|Circle|Pl|Place|Trl|Trail|Ter|Terrace|Box';
  const ADDR_RE = new RegExp('\\b[A-Z]{2}\\s+\\d{5}(?:-\\d{4})?\\b|\\b\\d+\\s+(?:[A-Za-z0-9.\'-]+\\s+){0,4}(?:' + STREET_SUFFIX + ')\\b|\\bP\\.?\\s?O\\.?\\s+Box\\b', 'i');
  const isAddressLine = l => /\b[A-Z]{2}\s+\d{5}(?:-\d{4})?\b/.test(l) || ADDR_RE.test(l);
  // swapped for placeholders while the generic passes run, then restored
  const KEEP = [
    /\[(?:policy|loan) no\.[^\]]*\]|\[number [^\]]*\]/g,                                                   // already-masked placeholders (idempotent)
    /\$\s*\d[\d,]*(?:\.\d+)?/g, /\b\d{1,3}(?:,\d{3})+(?:\.\d+)?\b/g, /\b\d+\.\d{1,2}\b/g,                    // dollar amounts, comma amounts, decimals
    /\b\d+(?:\.\d+)?\s?%/g,                                                                                // percents
    new RegExp('\\b(?:' + MONTHS + ')\\.?\\s+\\d{4}\\b|\\b(?:' + MONTHS + ')\\.?\\s+\\d{1,2},?\\s+\\d{4}\\b|\\b(?:' + MONTHS + ')\\.?\\s*\\d{5,8}\\b', 'gi'),   // JAN 15 2027, NOV 252026
    ISO_DATE, MDY_DATE,                                  // ISO and MM/DD/YYYY dates
    new RegExp('\\b(?:' + FORM_PREFIX + ')-\\d{1,5}(?:\\.\\d)?\\b(?![A-Za-z0-9]|-\\d)', 'gi'),                // form codes FE-6128, HO-3, TDP-1
    /\b[A-Z]{2,3}-\d{3,5}(?:\.\d)?\b(?![A-Za-z0-9]|-\d)/g,                                                 // allowlist shape: 2-3 capital letters, hyphen, 3-5 digits (XX-8107); an ID label overrides it via the document tokens
    new RegExp('\\b(?:HO|DP|PS|CP|IL|CG|FE|FP|TDP) \\d{2}(?: \\d{2}){1,3}\\b', 'g'),                       // DP 00 03, PS 02 03, HO 00 03 05 11
  ];
  const ZIP_KEEP = [/(?<=\b[A-Z]{2}\s+)\d{5}(?:-\d{4})?\b/g, /\b\d{5}(?:-\d{4})?(?=\s*$)/g];              // only inside an address line
  const EXEMPT_WORD = [/^\d+(?:st|nd|rd|th)$/i,   // ordinals (5.5: the glued house-number exemption is gone)
 /^\d+[x×]\d+$/i, /^\d{1,3}-(?:hour|hours|hr|day|days|month|months|year|years|week|weeks|story|stories|unit|units|car|mile|miles|foot|percent)$/i];
  const exemptWord = w => EXEMPT_WORD.some(re => re.test(w)) || w.split('-').every(p => !/\d/.test(p) || /^\d+(?:st|nd|rd|th)$/i.test(p));
  const STATE_ABBR = /\b(?:A[LKZR]|C[AOT]|D[CE]|FL|GA|HI|I[ADLN]|K[SY]|LA|M[ADEINOST]|N[CDEHJMVY]|O[HKR]|PA|RI|S[CD]|T[NX]|UT|V[AT]|W[AIVY])\b/;
  // a ZIP alone at the start of a line (address wrapped over two lines) is kept only when the line before it is an address line
  const ZIP_LEAD = /^(\s*:?\s*)(\d{5}(?:-\d{4})?)(?![\d-])/;
  function maskLine(line, prev) {
    const shelf = [], put = m => { shelf.push(m); return '\u0001' + (shelf.length - 1) + '\u0002'; };
    let t = line;
    for (const re of KEEP) t = t.replace(re, put);
    if (isAddressLine(line)) for (const re of ZIP_KEEP) t = t.replace(re, put);
    else if (prev && (isAddressLine(prev) || STATE_ABBR.test(prev))) t = t.replace(ZIP_LEAD, (m, a, z) => a + put(z));
    // 1) letters+digits words (hyphenated chains included): 5+ alphanumerics
    t = t.replace(/[A-Za-z0-9]+(?:-[A-Za-z0-9]+)*/g, w => (/[A-Za-z]/.test(w) && /\d/.test(w) && alnum(w).length >= 5 && !exemptWord(w)) ? put(MASK_NUM) : w);
    // 2) digit runs: groups joined by whitespace or hyphens (any spacing), an attached 1-4 letter prefix is part of the token; 5+ digits
    // 5.5: a cluster of 6+ characters with 4+ digits is masked too (the earlier 5+ digit rule stays); a capital 1-4 letter prefix may be joined by one space ('LN 4521'),
    // except unit / page words and roman numerals ('Section II 2026'), which are not ids.
    t = t.replace(/(?<![A-Za-z0-9])(?:[A-Za-z]{1,4}-?|(?!(?:APT|STE|UNIT|BLDG|FL|RM|LOT|SPC|TRLR|PG|PAGE|BOX|NO|YEAR|FORM|TERM|I|II|III|IV|V|VI)[ \t])[A-Z]{1,4}[ \t])?\d+(?:(?:[ \t]*-[ \t]*|[ \t]+)\d+)*/g, m => {
      const d = digitsIn(m);
      if (d >= 5) return put(MASK_NUM);
      if (d >= 4 && m.length >= 6 && !isAddressLine(line)) return put(MASK_NUM);   // address lines hold route names ('FM 1960', 'RD 0000'); their ZIPs are kept above
      return m;
    });
    return t.replace(/\u0001(\d+)\u0002/g, (_, i) => shelf[+i]);
  }
  function maskGeneric(s) {
    if (typeof s !== 'string' || !s) return s;
    const recent = [];   // the last 3 non-blank lines: OCR often puts a noise line between a city/state line and its wrapped ZIP
    return s.split('\n').map(l => { const o = maskLine(l, recent.join('\n')); if (l.trim()) { recent.push(l); if (recent.length > 3) recent.shift(); } return o; }).join('\n');
  }

  function maskString(s, tokens) {
    if (typeof s !== 'string' || !s) return s;
    let t = s;
    for (const { token, kind } of tokens || []) t = t.replace(tokenRe(token), maskText(kind, token));
    return maskGeneric(t);
  }

  // Masking is "uncertain" when a label is followed by a digit-bearing word that is not a clear ID (or an unmasked ID-like run remains).
  function uncertain(s) {
    if (typeof s !== 'string' || !s) return false;
    const plain = s.replace(/\[(?:policy|loan) no\.[^\]]*\]|\[number [^\]]*\]/g, 'X');   // already-masked placeholders are fine
    return findIds([{ page: 0, text: plain }]).length > 0;
  }

  // Typed edits: mask with the document's tokens AND with anything the tokenizer finds in the typed text itself.
  function maskTyped(s, tokens) {
    if (typeof s !== 'string' || !s) return s;
    return maskString(s, (tokens || []).concat(collectSensitive([{ page: 0, text: s }])));
  }

  // 6.1 evidence lines are hidden when they carry ANY ID label, any known token, or an uncertain match
  function hasIdLabel(s) {
    const t = String(s).replace(/\[(?:policy|loan) no\.[^\]]*\]|\[number [^\]]*\]/g, ' ');
    for (const [, reSrc] of LABELS) { const re = new RegExp(reSrc.source, reSrc.flags); let m; while ((m = re.exec(t))) { if (m[0] === '') { re.lastIndex++; continue; } if (STRONG_RE.test(m[0])) return true; } }
    return false;
  }
  function hasToken(s, tokens) { return (tokens || []).some(({ token }) => tokenRe(token).test(s)); }

  // Walk every string in arrays/objects (own enumerable keys; values only, keys untouched).
  // An `evidence` string is hidden when masking is uncertain for it.
  // 6.1 (review): v1 shows no names or addresses, so an evidence line that holds an address shape or a party label is hidden too
  const PARTY_LABEL = /\b(?:named\s+insureds?|insured\s+name|mortgagees?|lienholders?|lenders?|loss\s+payees?|additional\s+(?:insureds?|interests?)|mailing\s+address|property\s+address|insured\s+location|residence\s+premises|agent)\b/i;
  const hasPersonal = s => typeof s === 'string' && (isAddressLine(s) || PARTY_LABEL.test(s));
  function deepRedact(v, tokens, seen, key) {
    seen = seen || new Set();
    if (typeof v === 'string') {
      const m = maskString(v, tokens);
      return key === 'evidence' && (uncertain(m) || uncertain(v) || hasIdLabel(v) || hasToken(v, tokens) || hasPersonal(v)) ? HIDDEN : m;
    }
    if (!v || typeof v !== 'object') return v;
    if (seen.has(v)) return v;
    seen.add(v);
    if (Array.isArray(v)) { for (let i = 0; i < v.length; i++) v[i] = deepRedact(v[i], tokens, seen, key); return v; }
    for (const k of Object.keys(v)) v[k] = deepRedact(v[k], tokens, seen, k);
    return v;
  }

  return { collectSensitive, findIds, policyId, normId, maskString, maskTyped, deepRedact, maskGeneric, last4, uncertain, HIDDEN };
});
