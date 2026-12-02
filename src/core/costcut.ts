// SPDX-License-Identifier: AGPL-3.0-only
// Pure ranking/totals for landlord_cost_cut. No I/O.

export interface Range3 { low: number; mid: number; high: number }

export interface CostAction {
  id: string;
  category: "property-tax" | "insurance";
  action: string;
  why: string;
  /**
   * Property-tax action only: annual tax sensitivity if the assumed value change were accepted, before levy and other adjustments.
   * Not a savings promise. Insurance actions never carry a dollar range here (no like-for-like quotes).
   */
  annualTaxSensitivity: Range3 | null;
  /** Insurance actions: text shown instead of a dollar range. */
  quantification?: string;
  effort: string;
  deadlineOrTiming: string;
  sources: string[];
  caveats: string[];
  /** Illustrative only; never counted in totals. */
  illustrativeSensitivity?: { label: string; rows: { assessedValueReductionPct: number; billReduction: number }[] };
}

/** Sort by midpoint savings descending; actions without a sourced range go last, keeping their original order. */
export function rankActions(actions: CostAction[]): CostAction[] {
  return actions
    .map((a, idx) => ({ a, idx }))
    .sort((x, y) => {
      const xm = x.a.annualTaxSensitivity?.mid ?? null;
      const ym = y.a.annualTaxSensitivity?.mid ?? null;
      if (xm === null && ym === null) return x.idx - y.idx;
      if (xm === null) return 1;
      if (ym === null) return -1;
      return ym - xm || x.idx - y.idx;
    })
    .map((x) => x.a);
}

/** Sum only the ranges that exist (sourced). Returns null when none exist. */
export function sumRanges(rs: (Range3 | null)[]): { range: Range3; count: number } | null {
  const r = rs.filter((x): x is Range3 => x !== null);
  if (!r.length) return null;
  return {
    count: r.length,
    range: { low: r.reduce((s, x) => s + x.low, 0), mid: r.reduce((s, x) => s + x.mid, 0), high: r.reduce((s, x) => s + x.high, 0) },
  };
}
