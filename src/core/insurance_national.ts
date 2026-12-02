// SPDX-License-Identifier: AGPL-3.0-only
// Pure national insurance helpers (NAIC 2023 by state x coverage band; NRI hazard picks; premium comparison). No I/O.

export interface NaicNational {
  dataYear: number;
  ranges: string[];
  rangeBounds: ([number, number | null] | null)[];
  byState: Record<string, Record<string, { DW?: number | null; HO3?: number | null }>>;
}

export interface NaicBandResult {
  state: string;
  band: string | null;
  bandBounds: [number, number | null] | null;
  dwellingFire: number | null;
  homeownersHO3: number | null;
  stateAllCoverages: { DW: number | null; HO3: number | null } | null;
}

/** Look up the state row (full state name) and the coverage band that contains `coverage`. */
export function naicStateBand(n: NaicNational, stateName: string, coverage: number): NaicBandResult | null {
  const row = n.byState[stateName];
  if (!row) return null;
  let band: string | null = null;
  let bounds: [number, number | null] | null = null;
  n.ranges.forEach((label, idx) => {
    const b = n.rangeBounds[idx];
    if (b && coverage >= b[0] && (b[1] === null || coverage < b[1] + 1)) {
      band = label;
      bounds = b;
    }
  });
  const cell = band ? row[band] : undefined;
  const tot = row["Total"];
  return {
    state: stateName, band, bandBounds: bounds,
    dwellingFire: cell?.DW ?? null, homeownersHO3: cell?.HO3 ?? null,
    stateAllCoverages: tot ? { DW: tot.DW ?? null, HO3: tot.HO3 ?? null } : null,
  };
}

/** State all-coverage averages (no coverage amount known). Less precise than a coverage band. */
export function naicStateAverage(n: NaicNational, stateName: string): NaicBandResult | null {
  const row = n.byState[stateName];
  if (!row) return null;
  const tot = row["Total"];
  if (!tot) return null;
  return { state: stateName, band: null, bandBounds: null, dwellingFire: tot.DW ?? null, homeownersHO3: tot.HO3 ?? null, stateAllCoverages: { DW: tot.DW ?? null, HO3: tot.HO3 ?? null } };
}

export interface PremiumComparison {
  currentPremium: number;
  benchmarkLow: number;
  benchmarkHigh: number;
  position: "above" | "within" | "below";
  /** current / low - 1 */
  pctVsLow: number;
  /** current / high - 1 */
  pctVsHigh: number;
}

/** Compare a current premium with the min/max of the benchmark values. */
export function comparePremium(current: number, values: number[]): PremiumComparison | null {
  const v = values.filter((x) => Number.isFinite(x) && x > 0);
  if (!v.length) return null;
  const lo = Math.min(...v);
  const hi = Math.max(...v);
  return {
    currentPremium: current, benchmarkLow: lo, benchmarkHigh: hi,
    position: current > hi ? "above" : current < lo ? "below" : "within",
    pctVsLow: current / lo - 1, pctVsHigh: current / hi - 1,
  };
}

/** FEMA NRI hazard columns -> plain names. */
export const HAZARD_FIELDS: [string, string][] = [
  ["HRCN_RISKR", "hurricane"], ["TRND_RISKR", "tornado"], ["HAIL_RISKR", "hail"], ["WFIR_RISKR", "wildfire"],
  ["CFLD_RISKR", "coastalFlood"], ["IFLD_RISKR", "inlandFlood"], ["SWND_RISKR", "strongWind"], ["ERQK_RISKR", "earthquake"], ["WNTW_RISKR", "winterWeather"],
];
export const ELEVATED = new Set(["Relatively High", "Very High"]);

export function pickHazards(row: Record<string, string | number>): { ratings: Record<string, string>; elevated: string[]; overall: string | null } {
  const ratings: Record<string, string> = {};
  const elevated: string[] = [];
  for (const [col, name] of HAZARD_FIELDS) {
    const v = String(row[col] ?? "Not Available");
    ratings[name] = v;
    if (ELEVATED.has(v)) elevated.push(name);
  }
  return { ratings, elevated, overall: row["RISK_RATNG"] === undefined ? null : String(row["RISK_RATNG"]) };
}
