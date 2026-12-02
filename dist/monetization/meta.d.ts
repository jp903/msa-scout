export declare const ENGINE_VERSION = "0.4.0-rc.2";
export declare const PRICING_URL = "https://www.msascout.com/pricing";
export type Tier = "local-free" | "hosted-free" | "hosted-paid";
export interface Handoff {
    type: string;
    [key: string]: unknown;
}
export interface ToolMeta {
    engineVersion: string;
    tier: Tier;
    /** Human-readable vintage of the data behind this result. */
    dataFreshness: string;
    upgrade?: {
        what: string;
        url: string;
    };
    handoffs?: Handoff[];
}
export interface MetaExtras {
    tier?: Tier;
    dataFreshness?: string;
    upgrade?: {
        what: string;
        url?: string;
    };
    handoffs?: Handoff[];
}
export declare function buildMeta(extras?: MetaExtras): ToolMeta;
