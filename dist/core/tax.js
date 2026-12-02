export function quantile(sorted, q) {
    if (sorted.length === 0)
        return NaN;
    const pos = (sorted.length - 1) * q;
    const lo = Math.floor(pos);
    const hi = Math.ceil(pos);
    return sorted[lo] + (sorted[hi] - sorted[lo]) * (pos - lo);
}
export function compPricesPerSqft(comps) {
    const out = [];
    for (const c of comps) {
        if (c.pricePerSqft != null && c.pricePerSqft > 0)
            out.push(c.pricePerSqft);
        else if (c.salePrice != null && c.sqft != null && c.sqft > 0)
            out.push(c.salePrice / c.sqft);
    }
    return out.sort((a, b) => a - b);
}
export function protestEstimate(i) {
    const none = (missing) => ({ method: "none", impliedMarketValue: null, overAssessment: null, annualSavings: null, missing });
    let implied = null;
    let method = "user-estimate";
    if (i.marketValueRange != null) {
        implied = i.marketValueRange;
        method = "user-range";
    }
    else if (i.userMarketValue != null) {
        implied = { low: i.userMarketValue, mid: i.userMarketValue, high: i.userMarketValue };
    }
    else if (i.comps && i.comps.length) {
        const p = compPricesPerSqft(i.comps);
        if (p.length === 0)
            return none("Comps had no usable price-per-sqft values.");
        if (!i.subjectSqft || i.subjectSqft <= 0)
            return none("subjectSqft is required to apply comp $/sqft to the subject.");
        method = "comps";
        implied = {
            low: quantile(p, 0.25) * i.subjectSqft,
            mid: quantile(p, 0.5) * i.subjectSqft,
            high: quantile(p, 0.75) * i.subjectSqft,
        };
    }
    else {
        return none("Provide comps (with subjectSqft) or userMarketValue.");
    }
    // Higher implied value => smaller reduction.
    const red = (v) => Math.max(0, i.assessedValue - v);
    const over = { low: red(implied.high), mid: red(implied.mid), high: red(implied.low) };
    const sav = { low: over.low * i.taxRate, mid: over.mid * i.taxRate, high: over.high * i.taxRate };
    return { method, impliedMarketValue: implied, overAssessment: over, annualSavings: sav, missing: null };
}
