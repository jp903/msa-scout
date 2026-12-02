import { z } from "zod";
import { type HudSnapshot } from "../core/rent.js";
import { type FetchLike } from "../data/hud.js";
import { type ToolOutput } from "./common.js";
export declare const estimateRentSchema: z.ZodObject<{
    zip: z.ZodString;
    bedrooms: z.ZodNumber;
}, z.core.$strip>;
export type EstimateRentInput = z.input<typeof estimateRentSchema>;
export declare function vintageAssumptions(snap: HudSnapshot, areaCode: string | null, bedrooms: number): string[];
export declare function estimateRent(raw: EstimateRentInput, deps?: {
    snapshot?: HudSnapshot;
    fetchImpl?: FetchLike;
    online?: boolean;
}): Promise<ToolOutput<Record<string, unknown>>>;
