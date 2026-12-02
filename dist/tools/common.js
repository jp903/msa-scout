// SPDX-License-Identifier: AGPL-3.0-only
import { z } from "zod";
import { buildMeta } from "../monetization/meta.js";
export const DISCLAIMER = "Informational estimates only, based on the inputs and assumptions listed. Not financial, tax, legal, or insurance advice, and not an offer. Verify all figures independently and consult licensed professionals before making decisions.";
export const out = (result, assumptions, sources = [], meta = {}) => ({
    result, assumptions, sources: [...new Set(sources)], disclaimer: DISCLAIMER, meta: buildMeta(meta),
});
/** Percent input: number is a decimal (0.25 = 25%); string "25%" is percent; string "0.25" is a decimal. */
export const pctInput = z.union([z.number(), z.string()]);
export function toDecimal(v, name = "value") {
    if (v === undefined)
        return undefined;
    if (typeof v === "number")
        return v;
    const s = v.trim();
    const n = Number(s.replace("%", "").replace(/,/g, ""));
    if (!Number.isFinite(n))
        throw new Error("Invalid number for " + name + ": " + v);
    return s.endsWith("%") ? n / 100 : n;
}
export const r2 = (x) => (x === null ? null : Math.round((x + Number.EPSILON) * 100) / 100);
export const r6 = (x) => (x === null ? null : Math.round((x + Number.EPSILON) * 1e6) / 1e6);
/** Round a low/mid/high range to cents. */
export const rng = (r) => r ? { low: r2(r.low), mid: r2(r.mid), high: r2(r.high) } : null;
