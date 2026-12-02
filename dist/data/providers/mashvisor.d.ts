import type { RentComp, RentCompProvider, ValueProvider } from "./types.js";
/**
 * Mashvisor stub. Activates only when MASHVISOR_API_KEY is set.
 * TODO: implement against Mashvisor's documented API once a key and docs are available.
 * We deliberately do not guess endpoints or response shapes.
 */
export declare class MashvisorProvider implements RentCompProvider, ValueProvider {
    readonly name = "mashvisor";
    isConfigured(): boolean;
    rentComps(_zip: string, _bedrooms: number): Promise<RentComp[]>;
    estimateValue(_address: string): Promise<{
        value: number;
        low?: number;
        high?: number;
    } | null>;
}
