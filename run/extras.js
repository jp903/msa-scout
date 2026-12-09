// SPDX-License-Identifier: AGPL-3.0-only
// Adds three things to the results (Dec 9, 2026):
//  1. an "Open on county appraisal site" link on every matched / suggested / confirmed parcel row;
//  2. a property-tax protest firm list for the counties in the results (data/protest_firms.json);
//  3. landlord insurance options with links to each company's own site, plus a link to the declarations reader (data/landlord_options.json).
// Reads only this site's own static data files. No address is sent anywhere.
(function () {
  'use strict';
  var C = window.ScoutCad;
  var firms = null, insOpts = null;
  function h(tag, attrs, kids) {
    var e = document.createElement(tag);
    Object.keys(attrs || {}).forEach(function (k) {
      if (k === 'text') e.textContent = attrs[k];
      else if (k === 'class') e.className = attrs[k];
      else e.setAttribute(k, attrs[k]);
    });
    (kids || []).forEach(function (k) { if (k === null || k === undefined) return; e.appendChild(typeof k === 'string' ? document.createTextNode(k) : k); });
    return e;
  }
  function ext(href, text, cls) {
    var u = C && C.safeUrl ? C.safeUrl(href) : null;
    if (!u) return document.createTextNode(text);
    return h('a', { href: u, target: '_blank', rel: 'noopener noreferrer', 'class': cls || '' , text: text });
  }
  function countyKey(name) { return String(name || '').replace(/\s+County.*$/i, '').trim(); }

  // ---- 1. county appraisal site link ----
  function rowParcel(tr) {
    var id = tr.getAttribute('data-cad-id');
    return id ? id : null;
  }
  function countyMetaFor(name) {
    var idx = window.__scoutCadIndex;
    if (!idx || !idx.counties) return null;
    var key = countyKey(name).toLowerCase();
    var found = null;
    Object.keys(idx.counties).forEach(function (f) {
      var m = idx.counties[f];
      if (countyKey(m.county).toLowerCase() === key) found = m;
    });
    return found;
  }
  function appraisalLink(meta, id) {
    if (!meta) return null;
    var rec = id && C.cadRecordLink ? C.cadRecordLink(meta, id, meta.taxYear) : null;
    if (rec) return { url: rec, direct: true };
    var s = C.cadSearchLink ? C.cadSearchLink(meta) : null;
    return s ? { url: s, direct: false } : null;
  }
  function decorateRows() {
    var rows = document.querySelectorAll('#results-body tr.prop-row');
    Array.prototype.forEach.call(rows, function (tr) {
      var id = rowParcel(tr);
      var old = tr.querySelector('.cad-site-link-wrap');
      if (!id) { if (old) old.remove(); return; }
      if (old && old.getAttribute('data-id') === id) return;   // already added for this parcel: do not touch the DOM (avoids a redraw loop)
      if (old) old.remove();
      var countyCell = tr.querySelector('td[data-label="County"]');
      if (!countyCell) return;
      var meta = countyMetaFor(countyCell.childNodes[0] ? countyCell.childNodes[0].textContent : countyCell.textContent);
      var link = appraisalLink(meta, id);
      if (!link) return;
      var a = ext(link.url, 'Open on county appraisal site', 'cad-site-link');
      var wrap = h('div', { 'class': 'cad-site-link-wrap noprint', 'data-id': id }, [a]);
      if (!link.direct) wrap.appendChild(h('span', { 'class': 'small', text: ' (county search page; search account #' + id + ')' }));
      else wrap.appendChild(h('span', { 'class': 'small', text: ' (account #' + id + ')' }));
      countyCell.appendChild(wrap);
    });
  }

  // ---- 2. protest firms ----
  function countiesInResults() {
    var seen = [], rows = document.querySelectorAll('#results-body tr.prop-row td[data-label="County"]');
    Array.prototype.forEach.call(rows, function (td) {
      var t = td.childNodes[0] ? td.childNodes[0].textContent : td.textContent;
      var k = countyKey(t);
      if (k && /county/i.test(t) && seen.indexOf(k) < 0) seen.push(k);
    });
    return seen;
  }
  function firmLine(f, rank) {
    var kids = [h('strong', { text: (rank ? rank + '. ' : '') + f.name })];
    if (f.website) kids.push(' ', ext(f.website, 'firm website'));
    var p = h('p', {}, kids);
    var r = h('p', { 'class': 'small' });
    if (f.bbb && f.bbb.rating) {
      r.appendChild(document.createTextNode('BBB rating ' + f.bbb.rating + ' ('));
      r.appendChild(ext(f.bbb.url, 'BBB profile'));
      r.appendChild(document.createTextNode(', checked ' + f.bbb.checked + ')' + (f.bbb.note ? '. ' + f.bbb.note : '')));
    } else {
      r.appendChild(document.createTextNode('Unrated: no public Google or BBB rating found.'));
    }
    return h('div', { 'class': 'lever firm' }, [p, r]);
  }
  function renderFirms() {
    var box = document.getElementById('protest-firms');
    if (!box) return;
    box.textContent = '';
    var counties = countiesInResults();
    box.appendChild(h('h3', { text: 'Property-tax protest firms' }));
    if (!firms) { box.appendChild(h('p', { text: 'The protest firm list could not be loaded.' })); return; }
    box.appendChild(h('p', { 'class': 'small', text: firms.meta.disclaimer }));
    if (!counties.length) { box.appendChild(h('p', { text: 'Add properties above to see protest firms for their county.' })); return; }
    counties.forEach(function (c) {
      var ids = firms.counties[c];
      var sec = h('div', { 'class': 'firm-county' }, [h('h4', { text: c + ' County' })]);
      if (!ids) { sec.appendChild(h('p', { 'class': 'small', text: 'No protest firm list is on file for this county yet.' })); box.appendChild(sec); return; }
      var rated = [], unrated = [];
      ids.forEach(function (id) { var f = firms.firms[id]; if (!f) return; (f.bbb && f.bbb.rating ? rated : unrated).push(f); });
      rated.forEach(function (f, i) { sec.appendChild(firmLine(f, i + 1)); });
      if (unrated.length) {
        sec.appendChild(h('p', { 'class': 'small', text: 'Also serving this county, unrated:' }));
        unrated.forEach(function (f) { sec.appendChild(firmLine(f, 0)); });
      }
      box.appendChild(sec);
    });
    box.appendChild(h('p', { 'class': 'small', text: firms.meta.ranking }));
  }

  // ---- 3. insurance options ----
  function renderInsurance() {
    var box = document.getElementById('insurance-options');
    if (!box) return;
    box.textContent = '';
    box.appendChild(h('h3', { text: 'Landlord insurance options' }));
    if (!insOpts) { box.appendChild(h('p', { text: 'The insurance options list could not be loaded.' })); return; }
    var ol = h('ol', { 'class': 'tight' });
    insOpts.options.forEach(function (o) {
      ol.appendChild(h('li', {}, [ext(o.url, o.name), ' - ' + o.kind]));
    });
    box.appendChild(ol);
    box.appendChild(h('p', { 'class': 'small', text: insOpts.meta.note + ' Links checked ' + insOpts.meta.checked + '. ' + insOpts.meta.disclaimer }));
    box.appendChild(h('p', {}, [h('a', { href: insOpts.reader.href, text: insOpts.reader.label })]));
  }

  function refresh() { decorateRows(); renderFirms(); renderInsurance(); }

  function start() {
    var body = document.getElementById('results-body');
    if (!body) return;
    var busy = false;
    new MutationObserver(function () {
      if (busy) return;
      busy = true;
      setTimeout(function () { try { refresh(); } finally { busy = false; } }, 0);
    }).observe(body, { childList: true });
    Promise.all([
      fetch('data/cad/index.json').then(function (r) { return r.ok ? r.json() : null; }).catch(function () { return null; }),
      fetch('data/protest_firms.json').then(function (r) { return r.ok ? r.json() : null; }).catch(function () { return null; }),
      fetch('data/landlord_options.json').then(function (r) { return r.ok ? r.json() : null; }).catch(function () { return null; })
    ]).then(function (a) { window.__scoutCadIndex = a[0]; firms = a[1]; insOpts = a[2]; refresh(); });
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start); else start();
})();
