// SPDX-License-Identifier: AGPL-3.0-only
// Shared wording guards. Rules live in data/banned_phrases.json (also read by rollout/fulfillment/render_memo.py).
import { readData } from "./store.js";
let cached = null;
const rules = () => (cached ??= readData("banned_phrases.json"));
const ENTITIES = { "&amp;": "&", "&lt;": "<", "&gt;": ">", "&quot;": '"', "&#39;": "'", "&nbsp;": " " };
/** Drop exempt lines/blocks (explicit allowlist marker only). */
export function stripAllowed(text) {
    const m = rules().allowMarker;
    let skipping = false;
    const keep = [];
    for (const line of text.split("\n")) {
        if (line.includes(m + "-start")) {
            skipping = true;
            continue;
        }
        if (line.includes(m + "-end")) {
            skipping = false;
            continue;
        }
        if (skipping || line.includes(m))
            continue;
        keep.push(line);
    }
    return keep.join("\n");
}
/** Lowercase, strip HTML tags/entities, collapse whitespace, hyphens (incl. unicode dashes) and underscores to one space. */
export function normalize(text) {
    let t = text.replace(/<[^>]+>/g, " ");
    t = t.replace(/&(?:amp|lt|gt|quot|#39|nbsp);/g, (e) => ENTITIES[e] ?? e);
    return t.toLowerCase().replace(/[\s\-‐-―­_]+/g, " ").trim();
}
/** All string VALUES of a JSON-like value (keys are not scanned). */
export function stringValues(v, out = []) {
    if (typeof v === "string")
        out.push(v);
    else if (Array.isArray(v))
        v.forEach((x) => stringValues(x, out));
    else if (v && typeof v === "object")
        Object.values(v).forEach((x) => stringValues(x, out));
    return out;
}
const snip = (n, at, len) => n.slice(Math.max(0, at - 30), at + len + 30);
export function findBanned(text) {
    const n = normalize(stripAllowed(text));
    const res = [];
    for (const b of rules().banned) {
        for (const m of n.matchAll(new RegExp(b.pattern, "g"))) {
            if (b.negatedOk) {
                const ctx = n.slice(Math.max(0, m.index - 90), m.index + m[0].length + 40);
                if (/\b(?:not|no|isn t|is not|without|never)\b/.test(ctx) || /\bdisclaimer\b/.test(ctx))
                    continue;
            }
            res.push({ rule: b.label, snippet: snip(n, m.index, m[0].length) });
        }
    }
    return res;
}
/** A combined tax+insurance dollar total phrase near a dollar amount. */
export function findCombinedTotal(text) {
    const n = normalize(stripAllowed(text));
    const w = rules().combinedTotal.windowChars;
    const res = [];
    for (const p of rules().combinedTotal.phrases) {
        for (const m of n.matchAll(new RegExp(p, "g"))) {
            const around = n.slice(Math.max(0, m.index - w), m.index + m[0].length + w);
            if (/\$ ?\d/.test(around))
                res.push({ rule: "combined tax+insurance total near a dollar amount", snippet: snip(n, m.index, m[0].length) });
        }
    }
    return res;
}
/** Dollar / percent-of-premium savings language (apply to insurance action text only). */
export function findInsuranceDollar(text) {
    const n = normalize(stripAllowed(text));
    const res = [];
    for (const p of rules().insuranceDollar.patterns) {
        for (const m of n.matchAll(new RegExp(p, "g")))
            res.push({ rule: "insurance dollar/percent savings figure", snippet: snip(n, m.index, m[0].length) });
    }
    return res;
}
/** Scan a JSON value (string values one by one) or a text blob with the general + combined-total guards. */
export function scanOutput(v) {
    const parts = typeof v === "string" ? [v] : stringValues(v);
    return parts.flatMap((s) => [...findBanned(s), ...findCombinedTotal(s)]);
}
