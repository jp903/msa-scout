import { z } from "zod";
import { type RatesFile } from "../core/insurance.js";
import { type InsuranceProviderRow } from "../monetization/handoffs.js";
import { type ToolOutput } from "./common.js";
export declare const insuranceEstimateSchema: z.ZodObject<{
    zip: z.ZodOptional<z.ZodString>;
    state: z.ZodOptional<z.ZodString>;
    dwellingCoverage: z.ZodOptional<z.ZodNumber>;
    price: z.ZodOptional<z.ZodNumber>;
    buildingShare: z.ZodDefault<z.ZodNumber>;
    currentPremium: z.ZodOptional<z.ZodNumber>;
    roofAge: z.ZodOptional<z.ZodNumber>;
    deductible: z.ZodOptional<z.ZodNumber>;
    lat: z.ZodOptional<z.ZodNumber>;
    lon: z.ZodOptional<z.ZodNumber>;
}, z.core.$strip>;
export type InsuranceEstimateInput = z.input<typeof insuranceEstimateSchema>;
export declare const INSURANCE_CAVEATS: string[];
export declare const NAIC_CAVEATS: string[];
export declare const NFHL_URL = "https://hazards.fema.gov/arcgis/rest/services/public/NFHL/MapServer/28/query";
export declare const FEMA_TIMEOUT_MS = 12000;
export declare const FLOOD_HOWTO = "Check the flood zone for the exact address at https://msc.fema.gov/portal (FEMA Map Service Center).";
export interface Lever {
    id: string;
    action: string;
    why: string;
    pctOfPremium: {
        low: number | null;
        high: number | null;
    } | null;
    rangeNote: string;
    effort: string;
    timing: string;
    caveats: string[];
    sourceUrl: string;
    sourceName: string;
    retrievedDate: string;
    /** State-specific program: shown only for these two-letter states. */
    states?: string[];
}
export type FetchJson = (url: string) => Promise<unknown>;
export declare function nfhlFloodZone(lat: number, lon: number, fetchJson?: FetchJson): Promise<Record<string, unknown> | null>;
export declare const NOT_QUANTIFIED = "not quantified; get like-for-like quotes";
/**
 * State-filtered insurance levers. No dollar or percent-of-premium savings figure is emitted: generic public discount
 * guidance does not validate a quote for this property (the cited raw ranges stay in data/insurance_levers.json for provenance).
 * With no valid state, state-specific levers are omitted (never defaulted to some state's program).
 */
export declare function leversFor(levers: Lever[], _premium: number | undefined, state?: string | null): Record<string, unknown>[];
export declare function insuranceEstimate(raw: InsuranceEstimateInput, deps?: {
    rates?: RatesFile;
    providers?: InsuranceProviderRow[];
    fetchJson?: FetchJson;
    online?: boolean;
    levers?: Lever[];
}): Promise<ToolOutput<Record<string, unknown>>>;
