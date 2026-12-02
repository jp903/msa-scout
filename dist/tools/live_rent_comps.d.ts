import { z } from "zod";
import { HostedClient } from "../hosted/client.js";
import { type ToolOutput } from "./common.js";
export declare const liveRentCompsSchema: z.ZodObject<{
    zip: z.ZodString;
    bedrooms: z.ZodNumber;
}, z.core.$strip>;
export type LiveRentCompsInput = z.input<typeof liveRentCompsSchema>;
/**
 * NOT IMPLEMENTED YET. Always returns a clear not-implemented result (never an error, never a network call).
 * The paid-provider seam (Mashvisor stub in src/data/providers) and hosted client remain interfaces only.
 */
export declare function liveRentComps(raw: LiveRentCompsInput, client?: HostedClient): Promise<ToolOutput<Record<string, unknown>>>;
