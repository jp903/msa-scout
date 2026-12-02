import type { Meter, UsageEvent, UsageEventContext } from "./types.js";
/** Canonical JSON: object keys sorted recursively, so equal arguments always hash equally. */
export declare function canonicalJson(v: unknown): string;
/** Caller-provided key, else sha256(apiKeyId + tool + canonical args + requestId). */
export declare function idempotencyKeyFor(keyId: string, tool: string, ctx?: UsageEventContext): string;
/** Reference Meter: in-memory only (no persistence, no network). A real deployment would swap this out. */
export declare class InMemoryMeter implements Meter {
    private readonly clock;
    private readonly units;
    private readonly byKey;
    readonly events: UsageEvent[];
    constructor(clock?: () => Date);
    /** Idempotent: a repeated idempotency key returns the ORIGINAL event and does not count again. */
    recordCall(tool: string, units: number, keyId?: string, ctx?: UsageEventContext): UsageEvent;
    unitsThisMonth(keyId: string, now?: Date): number;
}
