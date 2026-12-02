export interface NaicNational {
    dataYear: number;
    ranges: string[];
    rangeBounds: ([number, number | null] | null)[];
    byState: Record<string, Record<string, {
        DW?: number | null;
        HO3?: number | null;
    }>>;
}
export interface NaicBandResult {
    state: string;
    band: string | null;
    bandBounds: [number, number | null] | null;
    dwellingFire: number | null;
    homeownersHO3: number | null;
    stateAllCoverages: {
        DW: number | null;
        HO3: number | null;
    } | null;
}
/** Look up the state row (full state name) and the coverage band that contains `coverage`. */
export declare function naicStateBand(n: NaicNational, stateName: string, coverage: number): NaicBandResult | null;
/** State all-coverage averages (no coverage amount known). Less precise than a coverage band. */
export declare function naicStateAverage(n: NaicNational, stateName: string): NaicBandResult | null;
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
export declare function comparePremium(current: number, values: number[]): PremiumComparison | null;
/** FEMA NRI hazard columns -> plain names. */
export declare const HAZARD_FIELDS: [string, string][];
export declare const ELEVATED: Set<string>;
export declare function pickHazards(row: Record<string, string | number>): {
    ratings: Record<string, string>;
    elevated: string[];
    overall: string | null;
};
