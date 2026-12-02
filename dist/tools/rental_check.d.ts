import { type FetchLike } from "../data/hud.js";
import { type ToolOutput } from "./common.js";
import { z } from "zod";
export declare const rentalCheckSchema: z.ZodObject<{
    rent: z.ZodOptional<z.ZodNumber>;
    units: z.ZodDefault<z.ZodNumber>;
    zip: z.ZodOptional<z.ZodString>;
    bedrooms: z.ZodOptional<z.ZodNumber>;
    propertyClass: z.ZodDefault<z.ZodEnum<{
        A: "A";
        B: "B";
        C: "C";
    }>>;
    rate: z.ZodOptional<z.ZodUnion<readonly [z.ZodNumber, z.ZodString]>>;
    termYears: z.ZodDefault<z.ZodNumber>;
    hoa: z.ZodDefault<z.ZodNumber>;
    vacancy: z.ZodOptional<z.ZodUnion<readonly [z.ZodNumber, z.ZodString]>>;
    mgmt: z.ZodOptional<z.ZodUnion<readonly [z.ZodNumber, z.ZodString]>>;
    repairs: z.ZodOptional<z.ZodUnion<readonly [z.ZodNumber, z.ZodString]>>;
    capex: z.ZodOptional<z.ZodUnion<readonly [z.ZodNumber, z.ZodString]>>;
    closingCostPct: z.ZodOptional<z.ZodUnion<readonly [z.ZodNumber, z.ZodString]>>;
    rehab: z.ZodDefault<z.ZodNumber>;
    rentGrowth: z.ZodOptional<z.ZodUnion<readonly [z.ZodNumber, z.ZodString]>>;
    expenseGrowth: z.ZodOptional<z.ZodUnion<readonly [z.ZodNumber, z.ZodString]>>;
    appreciation: z.ZodOptional<z.ZodUnion<readonly [z.ZodNumber, z.ZodString]>>;
    sellingCostPct: z.ZodOptional<z.ZodUnion<readonly [z.ZodNumber, z.ZodString]>>;
    holdYears: z.ZodDefault<z.ZodNumber>;
    cocHurdle: z.ZodOptional<z.ZodUnion<readonly [z.ZodNumber, z.ZodString]>>;
    irrHurdle: z.ZodOptional<z.ZodUnion<readonly [z.ZodNumber, z.ZodString]>>;
    _note: z.ZodOptional<z.ZodString>;
    price: z.ZodOptional<z.ZodNumber>;
    taxes: z.ZodOptional<z.ZodNumber>;
    insurance: z.ZodOptional<z.ZodNumber>;
    state: z.ZodOptional<z.ZodString>;
    downPct: z.ZodOptional<z.ZodUnion<readonly [z.ZodNumber, z.ZodString]>>;
}, z.core.$loose>;
export type RentalCheckInput = z.input<typeof rentalCheckSchema>;
export interface MissingInput {
    input: string;
    why: string;
}
export interface EstimatedInput {
    input: string;
    value: number;
    unit: string;
    source: string;
    vintage: string;
    note: string;
}
export declare const BREAK_EVEN_FORMULA = "Break-even rent per unit per month = (taxes + insurance + HOA + annual debt service) / (units x 12 x (1 - vacancy) x (1 - management - repairs - capex)); year-1 cash flow after debt service is zero at this rent.";
export declare const MAX_OFFER_METHOD = "Max offer = highest price (to the nearest $100, found by bisection) at which BOTH year-1 cash-on-cash (total cash invested) >= the CoC hurdle AND the IRR >= the IRR hurdle (tested as NPV at the hurdle rate >= 0), with rent, taxes, insurance, HOA, rehab, rate and terms held fixed; down payment, closing costs and the loan scale with price.";
export declare function rentalCheck(raw: RentalCheckInput, deps?: {
    fetchImpl?: FetchLike;
    online?: boolean;
}): Promise<ToolOutput<Record<string, unknown>>>;
