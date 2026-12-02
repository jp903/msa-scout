export interface Range3 {
    low: number;
    mid: number;
    high: number;
}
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
    illustrativeSensitivity?: {
        label: string;
        rows: {
            assessedValueReductionPct: number;
            billReduction: number;
        }[];
    };
}
/** Sort by midpoint savings descending; actions without a sourced range go last, keeping their original order. */
export declare function rankActions(actions: CostAction[]): CostAction[];
/** Sum only the ranges that exist (sourced). Returns null when none exist. */
export declare function sumRanges(rs: (Range3 | null)[]): {
    range: Range3;
    count: number;
} | null;
