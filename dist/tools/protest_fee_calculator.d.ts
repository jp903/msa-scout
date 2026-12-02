import { z } from "zod";
import { type ProtestFirm } from "../core/protest.js";
import { type ToolOutput } from "./common.js";
export declare const protestFeeCalculatorSchema: z.ZodObject<{
    valueReduction: z.ZodObject<{
        low: z.ZodNumber;
        mid: z.ZodNumber;
        high: z.ZodNumber;
    }, z.core.$strip>;
    taxRate: z.ZodUnion<readonly [z.ZodNumber, z.ZodString]>;
    actualBillSavings: z.ZodOptional<z.ZodObject<{
        low: z.ZodNumber;
        mid: z.ZodNumber;
        high: z.ZodNumber;
    }, z.core.$strip>>;
    homestead: z.ZodDefault<z.ZodBoolean>;
    over65: z.ZodDefault<z.ZodBoolean>;
}, z.core.$strip>;
export type ProtestFeeCalculatorInput = z.input<typeof protestFeeCalculatorSchema>;
export declare const REGULATORY_NOTE = "Texas property tax consulting is regulated (Texas Occupations Code ch. 1152, administered by TDLR). MSA Scout is not a registered property tax consultant and does not represent owners; this tool only does fee arithmetic from published terms.";
export declare function protestFeeCalculator(raw: ProtestFeeCalculatorInput, firms?: ProtestFirm[]): Promise<ToolOutput<Record<string, unknown>>>;
