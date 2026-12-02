import { z } from "zod";
import { type ToolOutput } from "./common.js";
export declare const scoreMarketSchema: z.ZodObject<{
    zip: z.ZodOptional<z.ZodString>;
    msa: z.ZodOptional<z.ZodString>;
    rentToPrice: z.ZodOptional<z.ZodNullable<z.ZodNumber>>;
    unemploymentRate: z.ZodOptional<z.ZodNullable<z.ZodNumber>>;
    usUnemploymentRate: z.ZodOptional<z.ZodNullable<z.ZodNumber>>;
    jobGrowth: z.ZodOptional<z.ZodNullable<z.ZodNumber>>;
    populationGrowth: z.ZodOptional<z.ZodNullable<z.ZodNumber>>;
    incomeGrowth: z.ZodOptional<z.ZodNullable<z.ZodNumber>>;
    rentBurden: z.ZodOptional<z.ZodNullable<z.ZodNumber>>;
}, z.core.$strip>;
export type ScoreMarketInput = z.input<typeof scoreMarketSchema>;
export declare function scoreMarketTool(raw: ScoreMarketInput): Promise<ToolOutput<Record<string, unknown>>>;
