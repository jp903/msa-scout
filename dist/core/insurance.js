// SPDX-License-Identifier: AGPL-3.0-only
// Pure benchmark logic. Output is a BENCHMARK band, never a quote.
export const BENCHMARK_LABEL = "benchmark, not a quote";
export function findBand(bands, coverage) {
    // Source bands are whole-dollar ranges (e.g. 300,000-324,999); treat max as inclusive up to the next dollar.
    return bands.find((b) => coverage >= b.min && (b.max === null || coverage < b.max + 1));
}
export function insuranceBenchmark(rates, state, dwellingCoverage) {
    const st = state.trim().toUpperCase();
    const base = { state: st, dwellingCoverage, label: BENCHMARK_LABEL, naicBandMatched: null };
    if (st !== rates.state.toUpperCase()) {
        return {
            ...base, available: false, annualLow: null, annualHigh: null, sources: [],
            message: "no sourced benchmark for this state yet",
        };
    }
    const steadily = rates.steadily_tx_sfr_median_2026;
    const naic = rates.naic_tx_dwelling_fire_2023_by_coverage;
    const sources = [];
    const band = findBand(naic.bands, dwellingCoverage);
    if (band) {
        sources.push({
            label: "NAIC Texas 2023 dwelling-fire average premium for this coverage band",
            population: "owner-occupied dwelling fire (not landlord policies)",
            annualPremium: band.avgPremium,
            sourceUrl: naic.sourceUrl,
            note: "Secondary tabulation of the NAIC report; verify against the NAIC PDF.",
        });
    }
    sources.push({
        label: "Steadily 2026 Texas single-family rental median premium",
        population: "Steadily landlord policies",
        annualPremium: steadily.value,
        sourceUrl: steadily.sourceUrl,
    });
    const premiums = sources.map((s) => s.annualPremium);
    return {
        ...base,
        available: true,
        annualLow: Math.min(...premiums),
        annualHigh: Math.max(...premiums),
        sources,
        naicBandMatched: band ? { min: band.min, max: band.max } : null,
        message: band
            ? "Band spans the NAIC coverage-band average and the Steadily Texas median."
            : "The NAIC band for this coverage amount is not in the sourced data (" + (naic.missingBands ?? "gap in source table") +
                "); the band uses only the Steadily Texas median.",
    };
}
