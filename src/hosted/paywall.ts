// SPDX-License-Identifier: AGPL-3.0-only
import { FREE_CALLS_PER_MONTH, pricingSummary, priceForTool } from "./pricing.js";
import type { PaymentRequiredResponse, PaywallContext, PaywallDecision, PaywallPolicy } from "./types.js";

/** Free plan: FREE_CALLS_PER_MONTH billable units, then 402. Pro plan: never blocked here (billed upstream). */
export class FreeQuotaPaywall implements PaywallPolicy {
  constructor(private readonly freeCalls: number = FREE_CALLS_PER_MONTH) {}

  check(ctx: PaywallContext): PaywallDecision {
    if (ctx.plan === "pro") return { allow: true };
    if (ctx.unitsThisMonth + ctx.units <= this.freeCalls) return { allow: true };
    return { allow: false, response: paymentRequired(ctx, this.freeCalls) };
  }
}

export function paymentRequired(ctx: PaywallContext, limit: number): PaymentRequiredResponse {
  const usd = priceForTool(ctx.tool) * ctx.units;
  return {
    status: 402,
    error: "payment_required",
    message: "Free monthly quota of " + limit + " calls used. Upgrade or pay per call to continue.",
    quota: { limit, used: ctx.unitsThisMonth, period: "month" },
    pricing: pricingSummary,
    x402: {
      x402Version: 1,
      error: "payment_required",
      accepts: [
        {
          scheme: "exact",
          network: null,
          maxAmountRequired: String(Math.round(usd * 1_000_000)), // USD -> 6-decimal atomic units (USDC-style)
          resource: ctx.tool,
          description: "MSA Scout call: " + ctx.tool,
          mimeType: "application/json",
          payTo: null,
          asset: null,
          maxTimeoutSeconds: 60,
        },
      ],
    },
    stripe: { mode: "metered", meterEventName: "msa_scout_tool_call", quantity: ctx.units },
  };
}
