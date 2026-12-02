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
    taxRate: number;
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
export declare function quantile(sorted: number[], q: number): number;
export declare function compPricesPerSqft(comps: Comp[]): number[];
export declare function protestEstimate(i: ProtestInput): ProtestResult;
