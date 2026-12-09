// SPDX-License-Identifier: AGPL-3.0-only
// Policy reader UI. Everything runs in this tab: pdf.js (text layer only) from ./vendor. There is no OCR in the public product (7.2).
// The PDF is not uploaded. Nothing is stored (no localStorage / sessionStorage / cookies / IndexedDB).
// There is no test hook in this file: tests observe the page from outside (Playwright init script).
import * as pdfjsLib from './vendor/pdfjs/pdf.min.mjs';

const PP = window.PolicyParse;
const PL = window.PolicyLimits;
const LIMITS = PL.LIMITS;            // caps and timeouts (limits.js); a page that hits one is not read and the file is unsupported
const { withTimeout, isTimeout, makeDeadline } = PL;
const $ = id => document.getElementById(id);
const here = rel => new URL(rel, import.meta.url).href;
pdfjsLib.GlobalWorkerOptions.workerSrc = here('vendor/pdfjs/pdf.worker.min.mjs');

const SAMPLES = { A: 'sample_A_rental_dwelling_special.pdf', B: 'sample_B_dp3_landlord.pdf', C: 'sample_C_dp1_scanned.pdf', E: 'sample_E_umbrella.pdf', F: 'sample_F_auto.pdf' };

// [key, label, kind]  7.1: typed rows only (numbers and ISO dates); every row is editable through PolicyParse.applyEdit
const ROWS = [
  ['termStart', 'Term start', 'e'], ['termEnd', 'Term end', 'e'],
  ['covA', 'Dwelling (Coverage A)', 'e'], ['otherStructures', 'Other structures', 'e'], ['personalProperty', 'Personal property', 'e'],
  ['lossOfRents', 'Loss of rents / fair rental value', 'e'], ['lossOfRentsMonths', 'Rent months', 'e'], ['lossOfUse', 'Loss of use', 'e'],
  ['liability', 'Liability (each occurrence)', 'e'], ['liabilityAggregate', 'Liability aggregate', 'e'], ['medPay', 'Medical payments', 'e'],
  ['allPerilsPct', 'All other perils deductible %', 'e'], ['allPerilsAmount', 'All other perils deductible $', 'e'],
  ['windHailPct', 'Wind/hail deductible %', 'e'], ['windHailAmount', 'Wind/hail deductible $', 'e'],
  ['annualPremium', 'Annual premium', 'e'], ['feesTotal', 'Fees total', 'e'], ['amountDue', 'Amount due', 'e'],
  ['yearBuilt', 'Year built', 'e'], ['roofYear', 'Roof year', 'e'],
];
const LIMIT_KEYS = new Set(['covA', 'otherStructures', 'personalProperty', 'lossOfRents', 'lossOfUse', 'liability', 'medPay']);
const TYPE_LABEL = { 'rental-dwelling-certificate': 'rental dwelling certificate', 'homeowners-dec': 'homeowners declarations', 'dwelling-iso': 'dwelling fire (ISO)', 'texas-tdp': 'Texas dwelling (TDP)',
  umbrella: 'umbrella (not read yet)', auto: 'auto', 'commercial-other': 'commercial (other)', unsupported: 'unsupported' };

let activeRun = null;      // the one run whose results may be shown
let current = null;        // {parsed, fields, analysis, warnings, pagesMeta, docType, incomplete}
let showMissing = false;
let runSeq = 0;

// ---------- progress / errors ----------
function progress(msg, pct) {
  $('progress-box').hidden = false; $('progress').textContent = msg; $('bar').setAttribute('aria-valuetext', msg);
  if (pct != null) $('bar').value = pct;
}
function fail(msg) { $('error').hidden = false; $('error').textContent = msg; $('progress-box').hidden = true; }

// 7.1: the old DOM mask sweep is removed. No document text reaches the DOM any more: field values are numbers or ISO dates, the check list and
// questions are fixed strings plus page numbers, warnings and notices are fixed strings, and typed edits are validated as numbers or dates by applyEdit.

// Empties every results element (not just hides them) so no old policy text stays in the DOM after a cancel or a new pick.
const RESULT_LISTS = ['incomplete', 'warnings', 'limits', 'not-found', 'questions', 'check-list', 'fields-body'];
const RESULT_TEXTS = ['doc-line', 'unsupported-text', 'save-status', 'error'];
function clearResults() {
  RESULT_LISTS.forEach(id => $(id).replaceChildren());
  RESULT_TEXTS.forEach(id => { $(id).textContent = ''; });
  ['results', 'error', 'incomplete', 'warnings', 'check-box', 'unsupported'].forEach(id => { $(id).hidden = true; });
  $('toggle-missing').hidden = true;
  current = null; showMissing = false;
}

// ---------- runs ----------
// A run is created synchronously when the user picks a file or sample. Every handle lives on THIS run object only.
function startRun() {
  if (activeRun) abortRun(activeRun);
  const run = { id: ++runSeq, aborted: false, doc: null, task: null, ctrl: new AbortController() };
  activeRun = run;
  clearResults();
  return run;
}
function releaseRun(run) {
  if (run.task) { const t = run.task; run.task = null; run.doc = null; try { Promise.resolve(t.destroy()).catch(() => {}); } catch (e) { /* ignore */ } }
}
function abortRun(run) {
  if (run.aborted) return;
  run.aborted = true;
  try { run.ctrl.abort(); } catch (e) { /* ignore */ }
  releaseRun(run);
}
function cancelActive(message) {
  if (activeRun) abortRun(activeRun);
  clearResults();
  progress(message || 'Cancelled. Nothing was kept.', 0);
}

// ---------- reading a PDF ----------
function pageText(content) {
  const rows = [];
  for (const it of content.items) {
    if (!it.str || !it.str.trim()) continue;
    const y = it.transform[5], x = it.transform[4];
    let row = rows.find(r => Math.abs(r.y - y) < 3);
    if (!row) { row = { y, items: [] }; rows.push(row); }
    row.items.push({ x, w: it.width || 0, s: it.str });
  }
  rows.sort((a, b) => b.y - a.y);
  return rows.map(r => {
    r.items.sort((a, b) => a.x - b.x);
    let out = '', end = null;
    for (const it of r.items) { out += (end != null && it.x - end > 12 ? '  ' : (out && !out.endsWith(' ') ? ' ' : '')) + it.s; end = it.x + it.w; }
    return out;
  }).join('\n');
}

const IMAGE_OPS = () => { const o = pdfjsLib.OPS || {}; return new Set([o.paintImageXObject, o.paintInlineImageXObject, o.paintImageMaskXObject, o.paintImageXObjectRepeat, o.paintInlineImageXObjectGroup, o.paintJpegXObject].filter(x => x != null)); };
// 7.2: EVERY page is inspected (no skip for text-rich pages). true = the page paints an image, OR the inspection timed out / failed (fail closed).
async function hasImagePaint(page, ms) {
  try { const ops = await withTimeout(page.getOperatorList(), ms); const img = IMAGE_OPS(); return ops.fnArray.some(f => img.has(f)); } catch (e) { return true; }
}

async function readPdf(run, data) {
  try {
    const dl = makeDeadline(LIMITS.DOC_MS);   // ONE deadline for opening + reading + inspecting every page
    progress('Opening the PDF', 0);
    run.task = pdfjsLib.getDocument({ data, isEvalSupported: false });
    const task = run.task;
    const doc = await withTimeout(task.promise, dl.cap(LIMITS.OPEN_MS), () => { try { Promise.resolve(task.destroy()).catch(() => {}); } catch (e) { /* ignore */ } });
    if (run.aborted) return;
    run.doc = doc;
    const total = doc.numPages, last = Math.min(total, LIMITS.MAX_PAGES), pages = [], meta = [], skipped = [], imagePages = [];   // skipped: {page, reason}
    const skip = (n, reason) => { meta.push({ page: n, source: 'skipped', reason, chars: 0 }); skipped.push({ page: n, reason }); };
    for (let n = LIMITS.MAX_PAGES + 1; n <= total; n++) skip(n, 'page limit');
    let stopReason = null;   // set after a timeout (page or whole-file): the remaining pages are not attempted
    for (let n = 1; n <= last; n++) {
      if (run.aborted) return;
      if (!stopReason && dl.expired()) stopReason = 'the whole-file time limit passed';
      if (stopReason) { skip(n, stopReason); continue; }
      progress(`Reading page ${n} of ${total} (text)`, Math.round((n - 1) / total * 100));
      let page, text;
      try {
        page = await withTimeout(doc.getPage(n), dl.cap(LIMITS.TEXT_MS));
        text = pageText(await withTimeout(page.getTextContent(), dl.cap(LIMITS.TEXT_MS)));
      } catch (e) {
        if (run.aborted) return;
        if (isTimeout(e)) { skip(n, 'reading the page text took too long'); stopReason = `not read: stopped after page ${n} timed out`; }
        else skip(n, 'this page could not be read');
        continue;
      }
      if (run.aborted) return;
      const chars = text.replace(/\s/g, '').length;
      // every page: too little text (would need OCR), a painted image, or an inspection that timed out / failed => scanned/image page => unsupported before extraction
      const img = chars < LIMITS.MIN_TEXT_CHARS ? true : await hasImagePaint(page, dl.cap(LIMITS.IMAGE_MS));
      if (run.aborted) return;
      page.cleanup();
      meta.push({ page: n, source: 'text', chars: text.length, hasImage: !!img });
      pages.push({ page: n, text, source: 'text', hasImage: !!img });
      if (img) { imagePages.push(n); break; }   // the verdict cannot change: stop reading
    }
    releaseRun(run);
    if (run.aborted || activeRun !== run) return;
    if (!imagePages.length && !pages.some(p => p.text.trim())) {
      fail('No text could be read from this PDF.' + (skipped.length ? ` Pages not read: ${skipped.map(s => s.page).join(', ')}. Reason: ${Array.from(new Set(skipped.map(s => s.reason))).join('; ')}.` : ''));
      return;
    }
    const incomplete = skipped.length ? { pages: skipped.map(s => s.page), reasons: Array.from(new Set(skipped.map(s => s.reason))) } : null;
    const parsed = PP.parsePolicy(pages, { incomplete, pageCount: total, pagesRead: pages.length, unreadPages: skipped.map(x => x.page), imagePages });
    if (activeRun !== run || run.aborted) return;
    current = { parsed, fields: parsed.fields, warnings: parsed.warnings, docType: parsed.docType, pagesMeta: meta, incomplete: parsed.incomplete || incomplete };
    $('progress-box').hidden = true;
    render();
  } catch (e) {
    if (run.aborted || activeRun !== run) return;
    releaseRun(run);
    if (isTimeout(e)) { fail('Opening this PDF took too long, so nothing was read. The result would be incomplete. Try a smaller or simpler PDF.'); return; }
    fail('Could not read this PDF: ' + (e && e.message ? e.message : e) + '. This page needs to be served over http (not opened as a file).');
  }
}

// ---------- rendering ----------
function el(tag, attrs, text) {
  const e = document.createElement(tag);
  if (attrs) for (const k in attrs) { if (k === 'class') e.className = attrs[k]; else e.setAttribute(k, attrs[k]); }
  if (text != null) e.textContent = text;
  return e;
}
const isProperty = t => !['umbrella', 'auto', 'commercial-other', 'unsupported'].includes(t);
function fillList(id, items, empty) { const ul = $(id); ul.replaceChildren(); (items.length ? items : [{ text: empty }]).forEach(i => ul.appendChild(el('li', null, i.text))); }

const shownWarning = x => x;

function renderCheckList(checkList, fields) {
  const cl = $('check-list'); cl.replaceChildren();
  checkList.forEach(c => {
    const f = fields[c.fieldKey];
    const li = el('li', { 'data-check': c.fieldKey });
    if (f && f.competing) {
      li.appendChild(el('span', null, `${c.label}: Several amounts found near this label on page ${f.competing.page != null ? f.competing.page : c.page}. Enter the right value in the table below.`));
    } else if (f && f.needsConfirmation) {
      li.appendChild(el('span', null, `${c.label}: ${c.display != null ? c.display : 'found'}${c.page != null ? ' (page ' + c.page + ')' : ''} - Needs confirmation `));
      const b = el('button', { type: 'button', 'aria-label': 'Looks right: ' + c.label, 'data-looks-right': c.fieldKey }, 'Looks right');
      b.addEventListener('click', () => confirmField(c.fieldKey, 'check'));
      li.appendChild(b);
    } else {   // found but not clear enough to show: the value is not repeated here
      li.appendChild(el('span', null, `${c.label}: something was found${c.page != null ? ' on page ' + c.page : ''} but it is not shown. Check your policy, or enter the value in the table below.`));
    }
    cl.appendChild(li);
  });
  $('check-box').hidden = !cl.children.length;
}

function render() {
  const { parsed, fields, warnings, pagesMeta, docType, incomplete } = current;
  const prop = isProperty(docType);
  // property documents are analysed from the live fields (edits, confirmations); others keep the parse-time card
  const analysis = prop ? PP.analyze(fields, { today: new Date(), docType }) : parsed.analysis;
  current.analysis = analysis;
  $('results').hidden = false;

  // banners
  const inc = $('incomplete'); inc.replaceChildren(); inc.hidden = !(incomplete && incomplete.pages && incomplete.pages.length);
  if (!inc.hidden) {
    inc.appendChild(el('strong', null, 'INCOMPLETE: not every page was read. '));
    inc.appendChild(document.createTextNode(`Pages not read or only partly read: ${incomplete.pages.join(', ')}. Reason: ${incomplete.reasons.join('; ')}. The results below cover only the pages that were read.`));
  }
  const w = $('warnings'); w.replaceChildren(); w.hidden = !warnings.length;
  warnings.forEach(x => w.appendChild(el('li', null, shownWarning(x))));

  // non-property documents: a card (no property panels, no field table, no property amounts)
  $('unsupported').hidden = prop; $('property-panels').hidden = !prop; $('fields-section').hidden = !prop;
  if (!prop) { renderNonProperty(analysis, docType, fields, parsed); return; }

  $('doc-line').textContent = 'Document type: ' + (TYPE_LABEL[docType] || docType);
  // limits: a limit that awaits confirmation is never reported as "not found" or "no limits"
  const awaiting = analysis.checkList.filter(c => LIMIT_KEYS.has(c.fieldKey)).length;
  const awaitText = `Limits awaiting confirmation (${awaiting}) - see Check these against your PDF`;
  const lim = analysis.limits.slice();
  if (awaiting) lim.push({ text: awaitText });
  fillList('limits', lim, 'No limits were found in the pages read.');
  fillList('not-found', analysis.notFound, 'Nothing listed.');
  const g = $('questions'); g.replaceChildren();
  const tags = { flag: '● Ask first', ask: '● Ask', info: '● Note' };
  const allQuestions = analysis.questions;
  ['flag', 'ask', 'info'].forEach(level => allQuestions.filter(x => x.level === level).forEach(x => {
    const d = el('div', { class: 'gap ' + level }); d.appendChild(el('span', { class: 'tag' }, tags[level])); d.appendChild(el('span', null, x.text));
    if (x.link) { d.appendChild(document.createTextNode(' ')); d.appendChild(el('a', { href: x.link.href, target: '_blank', rel: 'noopener noreferrer' }, x.link.text)); }   // anchor only: nothing is fetched
    g.appendChild(d);
  }));
  renderCheckList(analysis.checkList, fields);
  renderTable(analysis);
}

function renderNonProperty(analysis, docType, fields, parsed) {
  const mixed = !!(analysis.notice && /^Mixed document/.test(analysis.notice));
  $('unsupported-title').textContent = mixed ? 'Document not read' : 'Not a property policy';
  const guess = analysis.guess || parsed.docTypeGuess || null;
  $('unsupported-text').textContent = `${analysis.notice}` + (docType !== 'unsupported' ? ` Document type detected: ${TYPE_LABEL[docType] || docType}.` : guess && !mixed ? ` Best guess: ${guess}.` : '');
  $('doc-line').textContent = '';
}

// A value that was found but is not clear enough to show (internal certainty decides this; the page never prints a rating).
const hiddenValue = f => f.value != null && !f.edited && !f.confirmed && !f.needsConfirmation && f.confidence === 'low';
function renderTable(analysis) {
  const { fields } = current;
  const flagged = new Set(); analysis.questions.forEach(q => { if (q.level === 'flag') (q.fieldKeys || []).forEach(k => flagged.add(k)); });
  const rows = [];
  ROWS.forEach(([key, label, kind]) => {
    const f = fields[key]; if (!f) return;
    const missing = f.value == null && !f.competing;
    // order: flagged / needs a check first, then competing, found, edited, not found
    const needsCheck = f.needsConfirmation || hiddenValue(f);
    const rank = missing ? 4 : flagged.has(key) ? 0 : needsCheck ? 0.5 : f.competing ? 1 : f.edited ? 3 : 2;
    rows.push({ key, label, kind, f, missing, rank, needsCheck });
  });
  rows.sort((a, b) => a.rank - b.rank);   // Array.sort is stable
  const tb = $('fields-body'); tb.replaceChildren();
  rows.forEach(({ key, label, kind, f, missing, rank, needsCheck }) => {
    const tr = el('tr', { 'data-field': key, class: [missing ? 'missing' : '', rank === 0 ? 'flagged' : '', needsCheck || f.competing ? 'confirm' : '', f.edited ? 'editedrow' : ''].filter(Boolean).join(' ') });
    tr.appendChild(el('td', { 'data-label': 'Field' }, label));
    const vt = el('td', { 'data-label': 'Value' });
    if (f.edited) { vt.appendChild(el('div', null, f.display)); vt.appendChild(el('div', { class: 'edited' }, 'Entered by you')); }
    else if (f.competing) vt.appendChild(el('div', { class: 'confirm-note' }, 'Several amounts found near this label on page ' + (f.competing.page != null ? f.competing.page : f.page) + '. None is used until you enter the right one.'));
    else if (missing) vt.appendChild(el('div', { class: 'notfound' }, 'Not found'));
    else if (hiddenValue(f)) vt.appendChild(el('div', { class: 'confirm-note' }, 'Something was found' + (f.page != null ? ' on page ' + f.page : '') + ' but it is not shown. Check your policy.'));
    else {
      vt.appendChild(el('div', { class: 'val' }, f.display));
      const where = f.page != null ? `Found on page ${f.page}: check this against your policy` : 'Check this against your policy';
      vt.appendChild(el('div', { class: 'found' }, where));
      if (f.needsConfirmation) vt.appendChild(el('div', { class: 'confirm-note' }, 'Needs confirmation'));
    }
    tr.appendChild(vt);
    const et = el('td', { 'data-label': 'Edit', class: 'edit-cell' });
    if (kind !== 'ro') {
      const inp = el('input', { type: 'text', 'aria-label': 'New value for ' + label, 'data-edit': key });
      const btn = el('button', { type: 'button', 'aria-label': 'Save ' + label, 'data-save': key }, 'Save');
      btn.addEventListener('click', () => saveEdit(key, inp.value));
      inp.addEventListener('keydown', e => { if (e.key === 'Enter') saveEdit(key, inp.value); });
      const tgl = el('button', { type: 'button', class: 'edit-toggle', 'aria-expanded': 'false', 'aria-label': 'Edit ' + label, 'data-toggle': key }, 'Edit');   // shown on narrow screens only (CSS)
      tgl.addEventListener('click', () => { const on = tr.classList.toggle('editing'); tgl.setAttribute('aria-expanded', String(on)); if (on) inp.focus(); else tgl.focus(); });
      et.append(tgl, inp, ' ', btn);
    }
    if (f.needsConfirmation && !f.competing) { const b = el('button', { type: 'button', 'aria-label': 'Looks right: ' + label, 'data-confirm': key }, 'Looks right'); b.addEventListener('click', () => confirmField(key, 'table')); et.append(' ', b); }
    tr.appendChild(et); tb.appendChild(tr);
  });
  const nMissing = rows.filter(r => r.missing).length, tgl = $('toggle-missing'), table = $('fields-table');
  table.classList.toggle('show-missing', showMissing);
  tgl.hidden = !nMissing; tgl.setAttribute('aria-expanded', String(showMissing));
  tgl.textContent = (showMissing ? 'Hide ' : 'Show ') + nMissing + ' field' + (nMissing === 1 ? '' : 's') + ' not found';
}

function say(msg) { $('save-status').textContent = msg; }
const visible = e => !!e && e.offsetParent !== null && !e.disabled;
// Focus goes to the first VISIBLE stable element: the edited row's input, then its other buttons (narrow screens: the Edit toggle),
// then the Check list / fields heading, which always exist after render. The row may have re-sorted or been hidden by the "fields not found" toggle.
function refocus(key, source) {
  const row = document.querySelector(`#fields-body tr[data-field="${key}"]`);
  const cands = [];
  if (source !== 'check' && row) cands.push(row.querySelector('input[data-edit]'), ...row.querySelectorAll('button'));
  else if (row) cands.push(row.querySelector('input[data-edit]'));
  cands.push($('toggle-missing'), $('check-box').hidden ? null : $('check-heading'), $('fields-section').hidden ? null : $('fields-heading'), $('results-heading'));
  const t = cands.find(visible);
  if (t) t.focus();
}

function confirmField(key, source) {
  const f = current.fields[key]; if (!f) return;
  current.fields[key] = Object.assign({}, f, { needsConfirmation: false, confirmed: true });
  PP.recompute(current.fields);   // computed deductible amounts re-derive from the (now confirmed) inputs
  render(); say('Saved. Marked as checked against your PDF.'); refocus(key, source);
}
// Typed values: the RAW text is validated by PolicyParse.applyEdit (numbers and ISO dates only). Invalid => 'Not saved: reason', nothing changes.
function saveEdit(key, raw) {
  const res = PP.applyEdit(current.fields, key, raw);
  if (!res.ok) { say(res.message); refocus(key, 'table'); return; }   // 'Not saved: reason'; nothing changed
  render(); say('Saved.' + (res.warning ? ' Note: ' + res.warning + '.' : '')); refocus(key, 'table');
}

// ---------- inputs ----------
const READ_TIMEOUT_TEXT = 'Could not read that file in time. Please try again.';
function takeFile(file) {
  const run = startRun();
  if (!file) { abortRun(run); return; }
  if (!/\.pdf$/i.test(file.name) && file.type !== 'application/pdf') { fail('Please choose a PDF file.'); return; }
  if (file.size > LIMITS.MAX_BYTES) { fail('That file is over 50 MB. Please use a smaller PDF.'); return; }
  progress('Reading the file', 0);
  withTimeout(file.arrayBuffer(), LIMITS.READ_MS).then(buf => { if (run.aborted) return; readPdf(run, new Uint8Array(buf)); }, e => { if (!run.aborted) fail(isTimeout(e) ? READ_TIMEOUT_TEXT : 'Could not read that file: ' + (e && e.message ? e.message : e)); });
}
async function takeSample(letter) {
  const run = startRun();
  progress('Loading the sample', 0);
  try {
    const dl = makeDeadline(LIMITS.READ_MS), stop = () => { try { run.ctrl.abort(); } catch (e) { /* ignore */ } };
    const r = await withTimeout(fetch('samples/' + SAMPLES[letter], { signal: run.ctrl.signal }), dl.remaining(), stop);   // same-origin static sample file
    if (run.aborted) return;
    if (!r.ok) throw new Error('sample not found');
    const buf = await withTimeout(r.arrayBuffer(), dl.remaining(), stop);
    if (run.aborted) return;
    readPdf(run, new Uint8Array(buf));
  } catch (e) { if (!run.aborted) fail(isTimeout(e) ? READ_TIMEOUT_TEXT : 'Could not load the sample: ' + e.message); }
}
$('policy-file').addEventListener('change', e => { const f = e.target.files[0]; e.target.value = ''; takeFile(f); });   // reset so the same file can be chosen again
const drop = $('drop');
['dragenter', 'dragover'].forEach(ev => drop.addEventListener(ev, e => { e.preventDefault(); drop.classList.add('over'); }));
['dragleave', 'drop'].forEach(ev => drop.addEventListener(ev, e => { e.preventDefault(); drop.classList.remove('over'); }));
drop.addEventListener('drop', e => takeFile(e.dataTransfer.files[0]));
document.querySelectorAll('[data-sample]').forEach(b => b.addEventListener('click', () => takeSample(b.dataset.sample)));
$('cancel').addEventListener('click', () => cancelActive());
$('print').addEventListener('click', () => window.print());
$('toggle-missing').addEventListener('click', () => { showMissing = !showMissing; $('fields-table').classList.toggle('show-missing', showMissing); const t = $('toggle-missing'); t.setAttribute('aria-expanded', String(showMissing)); t.textContent = t.textContent.replace(/^(Show|Hide)/, showMissing ? 'Hide' : 'Show'); });
window.addEventListener('pagehide', () => { if (activeRun) abortRun(activeRun); });
