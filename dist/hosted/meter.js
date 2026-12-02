// SPDX-License-Identifier: AGPL-3.0-only
import { createHash } from "node:crypto";
const monthKey = (d) => d.getUTCFullYear() + "-" + String(d.getUTCMonth() + 1).padStart(2, "0");
/** Canonical JSON: object keys sorted recursively, so equal arguments always hash equally. */
export function canonicalJson(v) {
    if (Array.isArray(v))
        return "[" + v.map(canonicalJson).join(",") + "]";
    if (v !== null && typeof v === "object") {
        const o = v;
        return "{" + Object.keys(o).filter((k) => o[k] !== undefined).sort().map((k) => JSON.stringify(k) + ":" + canonicalJson(o[k])).join(",") + "}";
    }
    return JSON.stringify(v) ?? "null";
}
/** Caller-provided key, else sha256(apiKeyId + tool + canonical args + requestId). */
export function idempotencyKeyFor(keyId, tool, ctx = {}) {
    if (ctx.idempotencyKey)
        return ctx.idempotencyKey;
    return createHash("sha256").update([keyId, tool, canonicalJson(ctx.args ?? null), ctx.requestId ?? ""].join("\n")).digest("hex");
}
/** Reference Meter: in-memory only (no persistence, no network). A real deployment would swap this out. */
export class InMemoryMeter {
    clock;
    units = new Map();
    byKey = new Map();
    events = [];
    constructor(clock = () => new Date()) {
        this.clock = clock;
    }
    /** Idempotent: a repeated idempotency key returns the ORIGINAL event and does not count again. */
    recordCall(tool, units, keyId = "anonymous", ctx = {}) {
        const idempotencyKey = idempotencyKeyFor(keyId, tool, ctx);
        const scoped = keyId + "|" + idempotencyKey;
        const existing = this.byKey.get(scoped);
        if (existing)
            return existing;
        const now = this.clock();
        const k = keyId + "|" + monthKey(now);
        this.units.set(k, (this.units.get(k) ?? 0) + units);
        const ev = { tool, units, keyId, at: now.toISOString(), idempotencyKey };
        this.byKey.set(scoped, ev);
        this.events.push(ev);
        return ev;
    }
    unitsThisMonth(keyId, now = this.clock()) {
        return this.units.get(keyId + "|" + monthKey(now)) ?? 0;
    }
}
