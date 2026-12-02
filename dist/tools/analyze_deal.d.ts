import { z } from "zod";
import { type FetchLike } from "../data/hud.js";
import { type ToolOutput } from "./common.js";
export declare const analyzeDealSchema: z.ZodObject<{
    price: z.ZodNumber;
    rent: z.ZodOptional<z.ZodNumber>;
    units: z.ZodDefault<z.ZodNumber>;
    zip: z.ZodOptional<z.ZodString>;
    bedrooms: z.ZodOptional<z.ZodNumber>;
    propertyClass: z.ZodDefault<z.ZodEnum<{
        A: "A";
        B: "B";
        C: "C";
    }>>;
    downPct: z.ZodOptional<z.ZodUnion<readonly [z.ZodNumber, z.ZodString]>>;
    rate: z.ZodOptional<z.ZodUnion<readonly [z.ZodNumber, z.ZodString]>>;
    termYears: z.ZodDefault<z.ZodNumber>;
    taxes: z.ZodNumber;
    insurance: z.ZodNumber;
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
}, z.core.$loose>;
/** Labeled default assumptions used when an input is omitted (analyze_deal lists each one used). */
export declare const DEAL_DEFAULTS: {
    readonly downPct: 0.25;
    readonly vacancy: 0.08;
    readonly mgmt: 0.08;
    readonly repairs: 0.05;
    readonly capex: 0.05;
    readonly closingCostPct: 0.03;
    readonly rentGrowth: 0.03;
    readonly expenseGrowth: 0.03;
    readonly appreciation: 0.03;
    readonly sellingCostPct: 0.06;
};
export declare const IRR_TIMING = "IRR timing: t0 = purchase (minus cash invested); annual end-of-year cash flows for years 1 through the hold period; sale proceeds (price x (1 + appreciation)^hold years - selling costs - loan balance after hold years x 12 payments) are added at the end of the final year. No mid-year convention, no reserves, no tax effects.";
export type AnalyzeDealInput = z.input<typeof analyzeDealSchema>;
export declare function analyzeDeal(raw: AnalyzeDealInput, deps?: {
    fetchImpl?: FetchLike;
    online?: boolean;
}): Promise<ToolOutput<Record<string, unknown>>>;
