// SPDX-License-Identifier: AGPL-3.0-only
// Transparent market score. Scoring bands are an engine heuristic (labeled assumption), not market data.
export const WEIGHTS = {
    rentToPrice: 0.25,
    unemployment: 0.2,
    jobGrowth: 0.2,
    populationGrowth: 0.1,
    incomeGrowth: 0.1,
    rentBurden: 0.15,
};
const clamp = (x) => Math.max(0, Math.min(100, x));
/** linear map: lo -> 0, hi -> 100 (lo may be > hi for "lower is better") */
const lin = (v, lo, hi) => clamp(((v - lo) / (hi - lo)) * 100);
export function scoreMarket(i) {
    const defs = [
        { key: "rentToPrice", label: "Annual rent / price", value: i.rentToPrice, fn: (v) => lin(v, 0.04, 0.12), band: "4% -> 0, 12% -> 100" },
        {
            key: "unemployment", label: "Unemployment vs US (pct-pt gap, lower is better)",
            value: i.unemploymentRate != null && i.usUnemploymentRate != null ? i.unemploymentRate - i.usUnemploymentRate : null,
            fn: (v) => lin(v, 0.02, -0.02), band: "+2pts vs US -> 0, -2pts -> 100",
        },
        { key: "jobGrowth", label: "Job growth YoY", value: i.jobGrowth, fn: (v) => lin(v, -0.01, 0.03), band: "-1% -> 0, +3% -> 100" },
        { key: "populationGrowth", label: "Population growth YoY", value: i.populationGrowth, fn: (v) => lin(v, -0.005, 0.02), band: "-0.5% -> 0, +2% -> 100" },
        { key: "incomeGrowth", label: "Income growth YoY", value: i.incomeGrowth, fn: (v) => lin(v, 0, 0.06), band: "0% -> 0, 6% -> 100" },
        { key: "rentBurden", label: "Renter households paying >=30% of income (lower is better)", value: i.rentBurden, fn: (v) => lin(v, 0.6, 0.35), band: "60% -> 0, 35% -> 100" },
    ];
    const present = defs.filter((d) => d.value != null);
    const wSum = present.reduce((a, d) => a + WEIGHTS[d.key], 0);
    const components = defs.map((d) => {
        const w = WEIGHTS[d.key];
        const has = d.value != null;
        return {
            key: d.key, label: d.label, value: has ? d.value : null,
            score: has ? d.fn(d.value) : null, weight: w,
            effectiveWeight: has && wSum > 0 ? w / wSum : 0, band: d.band,
        };
    });
    const missing = defs.filter((d) => d.value == null).map((d) => d.key);
    const score = wSum > 0 ? components.reduce((a, c) => a + (c.score ?? 0) * c.effectiveWeight, 0) : null;
    return {
        score, components, weights: WEIGHTS, missing,
        note: missing.length
            ? "Missing components were dropped and remaining weights re-normalized: " + missing.join(", ")
            : "All components present.",
    };
}
