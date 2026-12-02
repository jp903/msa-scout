export declare const POSSIBLE_PCT = 0.05;
export declare const LIKELY_PCT = 0.1;
export interface Range3 {
    low: number;
    mid: number;
    high: number;
}
export interface Comp {
    price: number;
    sqft?: number;
    note?: string;
}
export declare function quantile(sorted: number[], q: number): number;
/** Market-value reference. Comps -> median (25th/75th percentile as the range when >= 3 comps). */
export declare function marketFromComps(comps: Comp[]): Range3 | null;
export type AssessStatus = "ok" | "basis_unknown" | "needs_market_value";
export type GapLevel = "gap-10pct-or-more" | "gap-5pct-or-more" | "gap-below-5pct";
export interface AssessInput {
    assessedValue: number;
    noticeMarketValue?: number;
    assessmentRatio?: number;
    market: Range3 | null;
    /** Rate on ASSESSED value (user rate, or bill / assessed), or an ACS rate on MARKET value. */
    rate: number | null;
    rateBasis: "assessed" | "market" | null;
}
export interface AssessResult {
    status: AssessStatus;
    ratioUsed: number | null;
    noticeMarketValue: number | null;
    overAssessedPct: Range3 | null;
    /** Neutral gap statement (no conclusion about the merits). */
    flag: string | null;
    gapLevel: GapLevel | null;
    marketReduction: Range3 | null;
    assessedReduction: Range3 | null;
    savings: Range3 | null;
    missing: string | null;
}
export declare function assess(i: AssessInput): AssessResult;
