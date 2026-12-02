// SPDX-License-Identifier: AGPL-3.0-only
// Hosted-mode seam. Interfaces only (plus tiny reference implementations in sibling files).
// Nothing here is needed for local CLI/MCP use, which is free, offline-capable and AGPL.

export type Plan = "free" | "pro";

export interface AuthResult {
  ok: boolean;
  /** Opaque, non-secret identifier of the key (never the key itself). */
  keyId?: string;
  plan?: Plan;
  reason?: string;
}

/** Validates a caller's API key. The reference implementation reads env MSA_SCOUT_API_KEY. */
export interface ApiKeyAuth {
  authenticate(presentedKey: string | undefined): AuthResult;
}

export interface UsageEventContext {
  /** Caller-provided key; wins over the derived one. */
  idempotencyKey?: string;
  /** Tool arguments (canonicalized into the derived key). */
  args?: unknown;
  requestId?: string;
}

export interface UsageEvent {
  tool: string;
  units: number;
  keyId: string;
  at: string;
  idempotencyKey: string;
}

/** Records billable usage. Idempotent: the same idempotency key is counted once. */
export interface Meter {
  recordCall(tool: string, units: number, keyId?: string, ctx?: UsageEventContext): UsageEvent;
  /** Billable units recorded for this key in the calendar month (UTC) of `now`. */
  unitsThisMonth(keyId: string, now?: Date): number;
}

/** Body of a 402 Payment Required response. Shape-compatible with x402 `accepts[]` and Stripe metered billing. */
export interface PaymentRequiredResponse {
  status: 402;
  error: "payment_required";
  message: string;
  quota: { limit: number; used: number; period: "month" };
  pricing: { assumption: true; currency: "USD"; proMonthlyUsd: number; perCallUsd: Record<string, number>; url: string };
  x402: {
    x402Version: 1;
    error: "payment_required";
    accepts: {
      scheme: "exact";
      network: string | null;
      maxAmountRequired: string; // atomic units of `asset`; USDC has 6 decimals
      resource: string;
      description: string;
      mimeType: "application/json";
      payTo: string | null; // not configured: no payment account exists yet
      asset: string | null;
      maxTimeoutSeconds: number;
    }[];
  };
  stripe: { mode: "metered"; meterEventName: string; quantity: number };
}

export interface PaywallContext {
  keyId: string;
  plan: Plan;
  tool: string;
  units: number;
  unitsThisMonth: number;
}

export interface PaywallDecision {
  allow: boolean;
  response?: PaymentRequiredResponse;
}

export interface PaywallPolicy {
  check(ctx: PaywallContext): PaywallDecision;
}
