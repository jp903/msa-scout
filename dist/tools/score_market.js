// SPDX-License-Identifier: AGPL-3.0-only
import { z } from "zod";
import { scoreMarket } from "../core/market.js";
import { MSA_SERIES, US_UNEMPLOYMENT_SERIES, unemployment } from "../data/bls.js";
import { out, r2, r6 } from "./common.js";
const comp = z.number().nullable().optional();
export const scoreMarketSchema = z.object({
    zip: z.string().optional(),
    msa: z.string().optional().describe("MSA key. v0.1 supports: dfw (BLS unemployment auto-filled from snapshot/live)"),
    rentToPrice: comp.describe("Annual rent / price as decimal"),
    unemploymentRate: comp,
    usUnemploymentRate: comp,
    jobGrowth: comp,
    populationGrowth: comp,
    incomeGrowth: comp,
    rentBurden: comp,
});
export async function scoreMarketTool(raw) {
    const i = scoreMarketSchema.parse(raw);
    const assumptions = [
        "Component scoring bands are an engine heuristic (linear between stated bounds), not market data.",
        "Weights: " + JSON.stringify({ rentToPrice: 0.25, unemployment: 0.2, jobGrowth: 0.2, populationGrowth: 0.1, incomeGrowth: 0.1, rentBurden: 0.15 }),
    ];
    const sources = [];
    const m = { ...i };
    const notes = [];
    if (i.msa) {
        const s = MSA_SERIES[i.msa.toLowerCase()];
        if (!s)
            notes.push("Unknown msa '" + i.msa + "'; no automatic data. Supported: " + Object.keys(MSA_SERIES).join(", "));
        else {
            if (m.unemploymentRate == null) {
                const u = await unemployment(s.seriesId);
                m.unemploymentRate = u.value;
                if (u.source)
                    sources.push(u.source);
                if (u.value !== null)
                    notes.push("MSA unemployment from BLS " + s.seriesId + " (" + u.asOf + ", " + u.origin + ")");
            }
            if (m.usUnemploymentRate == null) {
                const u = await unemployment(US_UNEMPLOYMENT_SERIES);
                m.usUnemploymentRate = u.value;
                if (u.source)
                    sources.push(u.source);
            }
        }
    }
    if (i.zip && !i.msa)
        notes.push("ZIP-level data (ACS) needs CENSUS_API_KEY and MSA_SCOUT_ONLINE=1; not auto-filled in v0.1.");
    const s = scoreMarket(m);
    return out({
        zip: i.zip ?? null, msa: i.msa ?? null,
        score: s.score === null ? null : r2(s.score),
        components: s.components.map((c) => ({ ...c, value: r6(c.value), score: c.score === null ? null : r2(c.score), effectiveWeight: r6(c.effectiveWeight) })),
        weights: s.weights, missing: s.missing, note: s.note, dataNotes: notes,
    }, assumptions, sources, { dataFreshness: "Unemployment from the BLS snapshot (or live when MSA_SCOUT_ONLINE=1); all other components are values you supplied." });
}
