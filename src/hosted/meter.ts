// SPDX-License-Identifier: AGPL-3.0-only
import { createHash } from "node:crypto";
import type { Meter, UsageEvent, UsageEventContext } from "./types.js";

const monthKey = (d: Date): string => d.getUTCFullYear() + "-" + String(d.getUTCMonth() + 1).padStart(2, "0");

/** Canonical JSON: object keys sorted recursively, so equal arguments always hash equally. */
export function canonicalJson(v: unknown): string {
  if (Array.isArray(v)) return "[" + v.map(canonicalJson).join(",") + "]";
  if (v !== null && typeof v === "object") {
    const o = v as Record<string, unknown>;
    return "{" + Object.keys(o).filter((k) => o[k] !== undefined).sort().map((k) => JSON.stringify(k) + ":" + canonicalJson(o[k])).join(",") + "}";
  }
  return JSON.stringify(v) ?? "null";
}

/** Caller-provided key, else sha256(apiKeyId + tool + canonical args + requestId). */
export function idempotencyKeyFor(keyId: string, tool: string, ctx: UsageEventContext = {}): string {
  if (ctx.idempotencyKey) return ctx.idempotencyKey;
  return createHash("sha256").update([keyId, tool, canonicalJson(ctx.args ?? null), ctx.requestId ?? ""].join("\n")).digest("hex");
}

/** Reference Meter: in-memory only (no persistence, no network). A real deployment would swap this out. */
export class InMemoryMeter implements Meter {
  private readonly units = new Map<string, number>();
  private readonly byKey = new Map<string, UsageEvent>();
  readonly events: UsageEvent[] = [];

  constructor(private readonly clock: () => Date = () => new Date()) {}

  /** Idempotent: a repeated idempotency key returns the ORIGINAL event and does not count again. */
  recordCall(tool: string, units: number, keyId = "anonymous", ctx: UsageEventContext = {}): UsageEvent {
    const idempotencyKey = idempotencyKeyFor(keyId, tool, ctx);
    const scoped = keyId + "|" + idempotencyKey;
    const existing = this.byKey.get(scoped);
    if (existing) return existing;
    const now = this.clock();
    const k = keyId + "|" + monthKey(now);
    this.units.set(k, (this.units.get(k) ?? 0) + units);
    const ev: UsageEvent = { tool, units, keyId, at: now.toISOString(), idempotencyKey };
    this.byKey.set(scoped, ev);
    this.events.push(ev);
    return ev;
  }

  unitsThisMonth(keyId: string, now: Date = this.clock()): number {
    return this.units.get(keyId + "|" + monthKey(now)) ?? 0;
  }
}
