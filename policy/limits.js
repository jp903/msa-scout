// SPDX-License-Identifier: AGPL-3.0-only
// Reading limits and the pure timeout / budget helpers used by policy.js. No DOM, no network, no state (UMD, also run by node tests/policy.test.js).
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.PolicyLimits = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';
  const LIMITS = Object.freeze({
    MAX_BYTES: 50 * 1024 * 1024,   // largest file accepted
    MAX_PAGES: 60,                 // pages beyond this are not read
    OCR_CAP: 25,                   // most pages that will be OCR'd
    MAX_CANVAS_PIXELS: 12000000,   // per page; scale drops from 2.5 to 1.5 to fit
    TOTAL_OCR_BUDGET_MS: 180000,   // total OCR time (render + recognise); enforced DURING a page too
    PER_PAGE_TOTAL_MS: 90000,      // ONE shared deadline per OCR page: render + engine start + recognise together (also capped by the remaining total budget)
    DOC_MS: 60000,                 // 7.2: ONE deadline for opening + reading + inspecting every page; when it passes the read stops and the file is unsupported ('could not be read completely')
    OPEN_MS: 30000,                // getDocument (opening the PDF)
    IMAGE_MS: 10000,               // operator-list / image inspect of one page
    WORKER_INIT_MS: 30000,         // createWorker + initialize (one global startup deadline per engine start)
    READ_MS: 30000,                // reading the chosen file / the sample (arrayBuffer, fetch) - one shared deadline
    PAGE_RENDER_MS: 20000,         // page.render
    TEXT_MS: 15000,                // getPage / getTextContent
    MIN_TEXT_CHARS: 40,            // fewer text-layer characters than this: scanned page
    MIXED_TEXT_CHARS: 400,         // fewer than this AND image/tiny text: scanned page with a text sliver
    MIN_OCR_CONFIDENCE: 10,        // OCR confidence below this: the page is counted as unreadable
    SCALE_MAX: 2.5, SCALE_MIN: 1.5,
  });

  // Rejects with an Error whose .code is 'timeout' after ms. onTimeout (optional) runs once at that moment, e.g. to cancel a render task.
  function withTimeout(p, ms, onTimeout) {
    return new Promise((resolve, reject) => {
      const t = setTimeout(() => {
        try { if (onTimeout) onTimeout(); } catch (e) { /* ignore */ }
        const err = new Error('timeout'); err.code = 'timeout'; reject(err);
      }, Math.max(0, ms));
      Promise.resolve(p).then(v => { clearTimeout(t); resolve(v); }, e => { clearTimeout(t); reject(e); });
    });
  }
  const isTimeout = e => !!e && e.code === 'timeout';

  // Time one OCR page may take: the per-page limit, but never more than what is left of the total budget. 0 or less left => 0 (page is skipped).
  function pageOcrBudget(perPageMs, totalMs, usedMs) { return Math.max(0, Math.min(perPageMs, totalMs - usedMs)); }

  // OCR output that is empty after trim, or below the confidence floor, is not a read page.
  function ocrReadable(res, minConfidence) {
    const text = res && res.data && typeof res.data.text === 'string' ? res.data.text : '';
    const conf = res && res.data && typeof res.data.confidence === 'number' ? res.data.confidence : 0;
    if (!text.trim() || conf < (minConfidence == null ? LIMITS.MIN_OCR_CONFIDENCE : minConfidence)) return { ok: false, reason: 'OCR found no readable text' };
    return { ok: true, reason: null };
  }

  // One deadline shared by every step of one OCR page. totalMs = the page's overall allowance (already capped by the remaining OCR budget).
  // remaining() is what is left now; cap(stepMs) is the most a single step may take (its own limit or what is left, whichever is less).
  // now is injectable so node tests need no timers.
  function makeDeadline(totalMs, now) {
    const clock = now || Date.now, t0 = clock(), total = Math.max(0, totalMs);
    return {
      remaining: () => Math.max(0, total - (clock() - t0)),
      cap: stepMs => Math.max(0, Math.min(stepMs, total - (clock() - t0))),
      expired: () => clock() - t0 >= total,
      elapsed: () => clock() - t0,
    };
  }

  // ONE OCR engine globally. A handle stands for one engine start: it collects every way of ending that engine (the raw Worker object as soon as it
  // exists, the tesseract worker once it resolves). end() runs each of them once; a part adopted AFTER end() (an engine that arrives late) is ended at once.
  function makeHandle() {
    const parts = []; let ended = false;
    const run = fn => { try { Promise.resolve(fn()).catch(() => {}); } catch (e) { /* ignore */ } };
    return {
      adopt(fn) { if (ended) run(fn); else parts.push(fn); },
      end() { if (ended) return; ended = true; parts.splice(0).forEach(run); },
      get ended() { return ended; },
    };
  }
  // The slot holds at most one live handle. claim() ends whatever was there first, so a second engine can never be alive next to a stalled one.
  function makeSlot() {
    let cur = null;
    return {
      claim(h) { const old = cur; cur = h; if (old && old !== h) old.end(); return h; },
      clear() { const h = cur; cur = null; if (h) h.end(); },
      release(h) { if (cur === h) cur = null; },
      current: () => cur,
    };
  }

  return { LIMITS, withTimeout, isTimeout, pageOcrBudget, ocrReadable, makeDeadline, makeHandle, makeSlot };
});
