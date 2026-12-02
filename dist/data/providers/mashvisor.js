/**
 * Mashvisor stub. Activates only when MASHVISOR_API_KEY is set.
 * TODO: implement against Mashvisor's documented API once a key and docs are available.
 * We deliberately do not guess endpoints or response shapes.
 */
export class MashvisorProvider {
    name = "mashvisor";
    isConfigured() {
        return Boolean(process.env.MASHVISOR_API_KEY);
    }
    async rentComps(_zip, _bedrooms) {
        throw new Error("Mashvisor adapter not implemented in v0.1 (TODO)");
    }
    async estimateValue(_address) {
        throw new Error("Mashvisor adapter not implemented in v0.1 (TODO)");
    }
}
