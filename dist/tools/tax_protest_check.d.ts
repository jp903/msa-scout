import { z } from "zod";
import { type ToolOutput } from "./common.js";
export declare const taxProtestSchema: z.ZodObject<{
    assessedValue: z.ZodNumber;
    subjectSqft: z.ZodOptional<z.ZodNumber>;
    comps: z.ZodOptional<z.ZodArray<z.ZodObject<{
        pricePerSqft: z.ZodOptional<z.ZodNumber>;
        salePrice: z.ZodOptional<z.ZodNumber>;
        sqft: z.ZodOptional<z.ZodNumber>;
    }, z.core.$strip>>>;
    userMarketValue: z.ZodOptional<z.ZodNumber>;
    marketValueRange: z.ZodOptional<z.ZodObject<{
        low: z.ZodNumber;
        mid: z.ZodNumber;
        high: z.ZodNumber;
    }, z.core.$strip>>;
    taxRate: z.ZodUnion<readonly [z.ZodNumber, z.ZodString]>;
    homestead: z.ZodDefault<z.ZodBoolean>;
    county: z.ZodOptional<z.ZodString>;
}, z.core.$strip>;
export type TaxProtestInput = z.input<typeof taxProtestSchema>;
interface CadRow {
    county: string;
    cad: string;
    access: string;
    url: string;
    api?: string;
}
export declare const DEADLINE_TEXT = "A property-value protest is due by the later of May 15 or 30 days after the appraisal notice was delivered (Tax Code \u00A741.44). Confirm the date on your own notice.";
export declare const HOMESTEAD_WARNING = "Homestead flag set: a homestead's taxable appraised value is generally capped at a 10% yearly increase. If the capped appraised value on your notice is already below the new market value, lowering the market value may produce $0 in savings. Compare the 'appraised value' and 'market value' lines on your notice.";
export declare const CIRCUIT_BREAKER_NOTE = "Non-homestead property: appraised-value increases are capped at 20% a year under the 'circuit breaker' (Texas Tax Code \u00A723.231) for property valued at or under $5.32M for 2026; the provision is scheduled to expire Dec 31, 2026 unless extended. A cap can make actual bill savings smaller than the value reduction times the rate.";
export declare function findCad(rows: CadRow[], county: string): CadRow | null;
export declare function taxProtestCheck(raw: TaxProtestInput, deps?: {
    cad?: CadRow[];
}): Promise<ToolOutput<Record<string, unknown>>>;
export {};
