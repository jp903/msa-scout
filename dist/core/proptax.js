// SPDX-License-Identifier: AGPL-3.0-only
// Pure property-tax math. No I/O. Flag thresholds are labeled assumptions, NOT legal standards.
export const POSSIBLE_PCT = 0.05;
export const LIKELY_PCT = 0.1;
export function quantile(sorted, q) {
    const pos = (sorted.length - 1) * q;
    const lo = Math.floor(pos), hi = Math.ceil(pos);
    return sorted[lo] + (sorted[hi] - sorted[lo]) * (pos - lo);
}
/** Market-value reference. Comps -> median (25th/75th percentile as the range when >= 3 comps). */
export function marketFromComps(comps) {
    const p = comps.map((c) => c.price).filter((x) => x > 0).sort((a, b) => a - b);
    if (!p.length)
        return null;
    const mid = quantile(p, 0.5);
    return p.length >= 3 ? { low: quantile(p, 0.25), mid, high: quantile(p, 0.75) } : { low: mid, mid, high: mid };
}
const none = (status, missing, ratioUsed = null, nmv = null) => ({
    status, ratioUsed, noticeMarketValue: nmv, overAssessedPct: null, flag: null, gapLevel: null, marketReduction: null, assessedReduction: null, savings: null, missing,
});
export function assess(i) {
    let ratio = null;
    let nmv = null;
    if (i.assessmentRatio !== undefined && i.assessmentRatio > 0) {
        ratio = i.assessmentRatio;
        nmv = i.noticeMarketValue ?? i.assessedValue / ratio;
    }
    else if (i.noticeMarketValue !== undefined && i.noticeMarketValue > 0) {
        nmv = i.noticeMarketValue;
        ratio = i.assessedValue / nmv;
    }
    if (ratio === null || nmv === null) {
        return none("basis_unknown", "Many states assess at a fraction of market value, and the ratio for your jurisdiction is not known here. Enter the market (full) value shown on your notice as noticeMarketValue, or the assessment ratio as assessmentRatio (1 = assessed at 100% of market), so the comparison is not made on mixed bases.");
    }
    if (!i.market)
        return none("needs_market_value", "Give your own market-value estimate (marketValue) or comparable sales (comps) to compare with the notice.", ratio, nmv);
    const m = i.market;
    const noticeMkt = nmv;
    // Gap on the market basis: noticeMarket / yourMarket - 1. 'low' pairs with the highest market value (smallest gap).
    const pct = (v) => Math.max(0, noticeMkt / v - 1);
    const overAssessedPct = { low: pct(m.high), mid: pct(m.mid), high: pct(m.low) };
    const red = (v) => Math.max(0, noticeMkt - v);
    const marketReduction = { low: red(m.high), mid: red(m.mid), high: red(m.low) };
    const assessedReduction = { low: marketReduction.low * ratio, mid: marketReduction.mid * ratio, high: marketReduction.high * ratio };
    let savings = null;
    if (i.rate !== null && i.rateBasis !== null) {
        const base = i.rateBasis === "assessed" ? assessedReduction : marketReduction;
        savings = { low: base.low * i.rate, mid: base.mid * i.rate, high: base.high * i.rate };
    }
    const gapLevel = overAssessedPct.mid >= LIKELY_PCT ? "gap-10pct-or-more" : overAssessedPct.mid >= POSSIBLE_PCT ? "gap-5pct-or-more" : "gap-below-5pct";
    const gapTxt = (overAssessedPct.mid * 100).toFixed(1) + "%";
    const flag = gapLevel === "gap-below-5pct"
        ? "notice value is " + gapTxt + " above the median of the market evidence you supplied (under the 5% labeled level); no gap to raise on these inputs"
        : "notice value is " + gapTxt + " above the median of the market evidence you supplied; a question to raise with the county";
    return { status: "ok", ratioUsed: ratio, noticeMarketValue: nmv, overAssessedPct, flag, gapLevel, marketReduction, assessedReduction, savings, missing: null };
}
