export type PropertyClass = "A" | "B" | "C";
export declare const DEFAULT_CAP_FRAME: Record<PropertyClass, number>;
export declare const DEFAULT_COC_HURDLE = 0.06;
export declare const DEFAULT_IRR_HURDLE = 0.15;
export interface BuyBoxInput {
    propertyClass: PropertyClass;
    capRate: number | null;
    cashOnCashYear1: number | null;
    irr: number | null;
    cocHurdle?: number;
    irrHurdle?: number;
    capFrame?: Partial<Record<PropertyClass, number>>;
}
export interface BuyBoxTest {
    test: string;
    value: number | null;
    threshold: number;
    pass: boolean | null;
    note?: string;
}
export interface BuyBoxResult {
    meetsBuyBox: boolean;
    tests: BuyBoxTest[];
    capRateFrame: {
        propertyClass: PropertyClass;
        frame: number;
        goingInCap: number | null;
        position: "above" | "below" | "at" | "unknown";
    };
    summary: string;
}
export declare const NOT_A_VERDICT = "These are model benchmarks, not a verdict on whether to keep or sell.";
/** Illustrative return-target framing (never a verdict). */
export declare function returnTargetSummary(tests: BuyBoxTest[], coc: number, irrH: number): string;
export declare function evaluateBuyBox(i: BuyBoxInput): BuyBoxResult;
