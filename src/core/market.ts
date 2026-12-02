// SPDX-License-Identifier: AGPL-3.0-only
// Transparent market score. Scoring bands are an engine heuristic (labeled assumption), not market data.

export interface MarketInputs {
  /** annual gross rent / price, e.g. from the deal or a rent baseline vs price */
  rentToPrice?: number | null;
  unemploymentRate?: number | null; // decimal
  usUnemploymentRate?: number | null; // decimal
  jobGrowth?: number | null; // YoY decimal
  populationGrowth?: number | null; // YoY decimal
  incomeGrowth?: number | null; // YoY decimal
  rentBurden?: number | null; // share of renter households paying >=30% of income, decimal
}

export interface MarketComponent {
  key: string;
  label: string;
  value: number | null;
  score: number | null; // 0..100
  weight: number; // nominal weight
  effectiveWeight: number; // after re-weighting
  band: string;
}

export interface MarketScore {
  score: number | null;
  components: MarketComponent[];
  weights: Record<string, number>;
  missing: string[];
  note: string;
}

export const WEIGHTS: Record<string, number> = {
  rentToPrice: 0.25,
  unemployment: 0.2,
  jobGrowth: 0.2,
  populationGrowth: 0.1,
  incomeGrowth: 0.1,
  rentBurden: 0.15,
};

const clamp = (x: number): number => Math.max(0, Math.min(100, x));
/** linear map: lo -> 0, hi -> 100 (lo may be > hi for "lower is better") */
const lin = (v: number, lo: number, hi: number): number => clamp(((v - lo) / (hi - lo)) * 100);

export function scoreMarket(i: MarketInputs): MarketScore {
  const defs: { key: string; label: string; value: number | null | undefined; fn: (v: number) => number; band: string }[] = [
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
  const wSum = present.reduce((a, d) => a + (WEIGHTS[d.key] as number), 0);
  const components: MarketComponent[] = defs.map((d) => {
    const w = WEIGHTS[d.key] as number;
    const has = d.value != null;
    return {
      key: d.key, label: d.label, value: has ? (d.value as number) : null,
      score: has ? d.fn(d.value as number) : null, weight: w,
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
