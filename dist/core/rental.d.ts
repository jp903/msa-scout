import { type PropertyClass } from "./buybox.js";
import { type DealParams } from "./deal.js";
/**
 * Monthly rent PER UNIT at which year-1 cash flow after debt service = 0.
 * CF1 = EGI x (1 - mgmt - repairs - capex) - (taxes + insurance + HOA) - DS = 0, with EGI = rent x units x 12 x (1 - vacancy)
 * => rent = (taxes + insurance + HOA + DS) / (units x 12 x (1 - vacancy) x (1 - mgmt - repairs - capex)).
 * Returns null if the denominator is not positive.
 */
export declare function breakEvenRent(p: DealParams): number | null;
export interface HurdleCheck {
    cocOk: boolean;
    irrOk: boolean;
}
/** Year-1 CoC (total cash invested) >= hurdle, and IRR >= hurdle evaluated as NPV at the hurdle rate >= 0. */
export declare function hurdlesAt(p: DealParams, cocHurdle: number, irrHurdle: number): HurdleCheck;
export declare const PRICE_STEP = 100;
export interface MaxOffer {
    price: number | null;
    binding: "cashOnCash" | "irr" | "both" | null;
    reason: string | null;
}
/**
 * Highest price (to the nearest $100, rounded down) at which BOTH hurdles are met, other inputs fixed;
 * down payment, closing costs and the loan scale with price. Bisection over whole $100 steps.
 */
export declare function maxOfferAtHurdle(p: DealParams, cocHurdle: number, irrHurdle: number): MaxOffer;
export interface Shock {
    id: string;
    label: string;
    apply: (p: DealParams) => DealParams;
}
/** Fixed, documented one-at-a-time shocks. */
export declare const SHOCKS: Shock[];
export interface ShockResult {
    id: string;
    label: string;
    cashFlowYear1: number;
    cashFlowYear1Change: number;
    irr: number | null;
    irrChange: number | null;
    meetsBuyBox: boolean;
    flipsBuyBox: boolean;
}
export interface DealKiller {
    base: {
        cashFlowYear1: number;
        irr: number | null;
        meetsBuyBox: boolean;
    };
    shocks: ShockResult[];
    mostSensitiveAssumption: {
        id: string;
        label: string;
        irrChange: number;
    } | null;
    anySingleShockFlipsBuyBox: boolean;
}
export declare function dealKiller(p: DealParams, propertyClass: PropertyClass, cocHurdle: number, irrHurdle: number): DealKiller;
