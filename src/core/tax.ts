// SPDX-License-Identifier: AGPL-3.0-only
export interface Comp {
  pricePerSqft?: number;
  salePrice?: number;
  sqft?: number;
}

export interface ProtestInput {
  assessedValue: number;
  subjectSqft?: number;
  comps?: Comp[];
  userMarketValue?: number;
  /** Owner-supplied market-value range (e.g. from comps the owner chose). Takes precedence over comps. */
  marketValueRange?: Range3;
  taxRate: number; // combined, decimal (0.025 = 2.5%)
}

export interface Range3 {
  low: number;
  mid: number;
  high: number;
}

export interface ProtestResult {
  method: "comps" | "user-estimate" | "user-range" | "none";
  impliedMarketValue: Range3 | null;
  /** assessed value minus implied market value, floored at 0 (low = most conservative) */
  overAssessment: Range3 | null;
  annualSavings: Range3 | null;
  missing: string | null;
}

export function quantile(sorted: number[], q: number): number {
  if (sorted.length === 0) return NaN;
  const pos = (sorted.length - 1) * q;
  const lo = Math.floor(pos);
  const hi = Math.ceil(pos);
  return (sorted[lo] as number) + ((sorted[hi] as number) - (sorted[lo] as number)) * (pos - lo);
}

export function compPricesPerSqft(comps: Comp[]): number[] {
  const out: number[] = [];
  for (const c of comps) {
    if (c.pricePerSqft != null && c.pricePerSqft > 0) out.push(c.pricePerSqft);
    else if (c.salePrice != null && c.sqft != null && c.sqft > 0) out.push(c.salePrice / c.sqft);
  }
  return out.sort((a, b) => a - b);
}

export function protestEstimate(i: ProtestInput): ProtestResult {
  const none = (missing: string): ProtestResult => ({ method: "none", impliedMarketValue: null, overAssessment: null, annualSavings: null, missing });
  let implied: Range3 | null = null;
  let method: "comps" | "user-estimate" | "user-range" = "user-estimate";
  if (i.marketValueRange != null) {
    implied = i.marketValueRange;
    method = "user-range";
  } else if (i.userMarketValue != null) {
    implied = { low: i.userMarketValue, mid: i.userMarketValue, high: i.userMarketValue };
  } else if (i.comps && i.comps.length) {
    const p = compPricesPerSqft(i.comps);
    if (p.length === 0) return none("Comps had no usable price-per-sqft values.");
    if (!i.subjectSqft || i.subjectSqft <= 0) return none("subjectSqft is required to apply comp $/sqft to the subject.");
    method = "comps";
    implied = {
      low: quantile(p, 0.25) * i.subjectSqft,
      mid: quantile(p, 0.5) * i.subjectSqft,
      high: quantile(p, 0.75) * i.subjectSqft,
    };
  } else {
    return none("Provide comps (with subjectSqft) or userMarketValue.");
  }
  // Higher implied value => smaller reduction.
  const red = (v: number): number => Math.max(0, i.assessedValue - v);
  const over: Range3 = { low: red(implied.high), mid: red(implied.mid), high: red(implied.low) };
  const sav: Range3 = { low: over.low * i.taxRate, mid: over.mid * i.taxRate, high: over.high * i.taxRate };
  return { method, impliedMarketValue: implied, overAssessment: over, annualSavings: sav, missing: null };
}
