// SPDX-License-Identifier: AGPL-3.0-only
import type { RentComp, RentCompProvider, ValueProvider } from "./types.js";

/**
 * Mashvisor stub. Activates only when MASHVISOR_API_KEY is set.
 * TODO: implement against Mashvisor's documented API once a key and docs are available.
 * We deliberately do not guess endpoints or response shapes.
 */
export class MashvisorProvider implements RentCompProvider, ValueProvider {
  readonly name = "mashvisor";
  isConfigured(): boolean {
    return Boolean(process.env.MASHVISOR_API_KEY);
  }
  async rentComps(_zip: string, _bedrooms: number): Promise<RentComp[]> {
    throw new Error("Mashvisor adapter not implemented in v0.1 (TODO)");
  }
  async estimateValue(_address: string): Promise<{ value: number; low?: number; high?: number } | null> {
    throw new Error("Mashvisor adapter not implemented in v0.1 (TODO)");
  }
}
