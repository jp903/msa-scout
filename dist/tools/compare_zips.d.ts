import { z } from "zod";
import { type ToolOutput } from "./common.js";
export declare const compareZipsSchema: z.ZodObject<{
    zips: z.ZodArray<z.ZodObject<{
        msa: z.ZodOptional<z.ZodString>;
        rentToPrice: z.ZodOptional<z.ZodNullable<z.ZodNumber>>;
        unemploymentRate: z.ZodOptional<z.ZodNullable<z.ZodNumber>>;
        usUnemploymentRate: z.ZodOptional<z.ZodNullable<z.ZodNumber>>;
        jobGrowth: z.ZodOptional<z.ZodNullable<z.ZodNumber>>;
        populationGrowth: z.ZodOptional<z.ZodNullable<z.ZodNumber>>;
        incomeGrowth: z.ZodOptional<z.ZodNullable<z.ZodNumber>>;
        rentBurden: z.ZodOptional<z.ZodNullable<z.ZodNumber>>;
        zip: z.ZodString;
    }, z.core.$strip>>;
}, z.core.$strip>;
export type CompareZipsInput = z.input<typeof compareZipsSchema>;
export declare function compareZips(raw: CompareZipsInput): Promise<ToolOutput<Record<string, unknown>>>;
