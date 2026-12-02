import { type Sourced } from "./store.js";
export declare const MSA_SERIES: Record<string, {
    seriesId: string;
    name: string;
}>;
export declare const US_UNEMPLOYMENT_SERIES = "LNS14000000";
/** Unemployment rate as a decimal. */
export declare function unemployment(seriesId: string): Promise<Sourced<number>>;
