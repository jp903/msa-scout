import { z } from "zod";
import { type ProtestFirm } from "../core/protest.js";
import { type AppealFile } from "../data/national.js";
import { type ToolOutput } from "./common.js";
export declare const LICENSING_NOTE = "Property-tax consultant licensing varies by state (for example Texas Occupations Code ch. 1152). Check your state's rules before hiring anyone.";
export declare const CONFIRM_NOTE = "Confirm deadlines and procedure on your official assessment notice and your county assessor's site.";
export declare const ACS_LABEL = "owner-occupied median; rentals may pay more";
export declare const propertyTaxSchema: z.ZodObject<{
    zip: z.ZodOptional<z.ZodString>;
    state: z.ZodOptional<z.ZodString>;
    county: z.ZodOptional<z.ZodString>;
    assessedValue: z.ZodNumber;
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
}, z.core.$strip>;
export type PropertyTaxInput = z.input<typeof propertyTaxSchema>;
interface RateInfo {
    rate: number | null;
    basis: "assessed" | "market" | null;
    level: "user-rate" | "bill-derived" | "zcta" | "county" | "state" | "none";
    label: string;
    vintage: string | null;
    source: string | null;
}
export declare function resolveRate(i: {
    taxRate?: number;
    currentTaxBill?: number;
    assessedValue: number;
}, zip: string | null, countyFips: string | null, state: string | null): RateInfo;
export interface PropertyTaxDeps {
    appeal?: AppealFile | null;
    firms?: ProtestFirm[];
}
export declare function propertyTaxCheck(raw: PropertyTaxInput, deps?: PropertyTaxDeps): Promise<ToolOutput<Record<string, unknown>>>;
export {};
