// SPDX-License-Identifier: AGPL-3.0-only
// Pure ranking/totals for landlord_cost_cut. No I/O.
/** Sort by midpoint savings descending; actions without a sourced range go last, keeping their original order. */
export function rankActions(actions) {
    return actions
        .map((a, idx) => ({ a, idx }))
        .sort((x, y) => {
        const xm = x.a.annualTaxSensitivity?.mid ?? null;
        const ym = y.a.annualTaxSensitivity?.mid ?? null;
        if (xm === null && ym === null)
            return x.idx - y.idx;
        if (xm === null)
            return 1;
        if (ym === null)
            return -1;
        return ym - xm || x.idx - y.idx;
    })
        .map((x) => x.a);
}
/** Sum only the ranges that exist (sourced). Returns null when none exist. */
export function sumRanges(rs) {
    const r = rs.filter((x) => x !== null);
    if (!r.length)
        return null;
    return {
        count: r.length,
        range: { low: r.reduce((s, x) => s + x.low, 0), mid: r.reduce((s, x) => s + x.mid, 0), high: r.reduce((s, x) => s + x.high, 0) },
    };
}
