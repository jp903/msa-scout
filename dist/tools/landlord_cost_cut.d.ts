import { z } from "zod";
import { type ToolOutput } from "./common.js";
import { propertyTaxCheck } from "./property_tax_check.js";
export declare const landlordCostCutSchema: z.ZodObject<{
    zip: z.ZodOptional<z.ZodString>;
    state: z.ZodOptional<z.ZodString>;
    assessedValue: z.ZodOptional<z.ZodNumber>;
    noticeMarketValue: z.ZodOptional<z.ZodNumber>;
    assessmentRatio: z.ZodOptional<z.ZodNumber>;
    marketValue: z.ZodOptional<z.ZodNumber>;
    comps: z.ZodOptional<z.ZodArray<z.ZodObject<{
        price: z.ZodNumber;
        sqft: z.ZodOptional<z.ZodNumber>;
        note: z.ZodOptional<z.ZodString>;
    }, z.core.$strip>>>;
    currentTaxBill: z.ZodOptional<z.ZodNumber>;
    taxRate: z.ZodOptional<z.ZodUnion<readonly [z.ZodNumber, z.ZodString]>>;
    homestead: z.ZodDefault<z.ZodBoolean>;
    noticeDate: z.ZodOptional<z.ZodString>;
    currentPremium: z.ZodOptional<z.ZodNumber>;
    dwellingCoverage: z.ZodOptional<z.ZodNumber>;
    price: z.ZodOptional<z.ZodNumber>;
    deductible: z.ZodOptional<z.ZodNumber>;
    roofAge: z.ZodOptional<z.ZodNumber>;
    lat: z.ZodOptional<z.ZodNumber>;
    lon: z.ZodOptional<z.ZodNumber>;
}, z.core.$strip>;
export type LandlordCostCutInput = z.input<typeof landlordCostCutSchema>;
export declare const NO_MERITS = "MSA Scout does not file, represent you, or advise on the merits.";
export declare function landlordCostCut(raw: LandlordCostCutInput, deps?: {
    appeal?: Parameters<typeof propertyTaxCheck>[1];
}): Promise<ToolOutput<Record<string, unknown>>>;
