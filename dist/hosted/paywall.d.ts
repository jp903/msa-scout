import type { PaymentRequiredResponse, PaywallContext, PaywallDecision, PaywallPolicy } from "./types.js";
/** Free plan: FREE_CALLS_PER_MONTH billable units, then 402. Pro plan: never blocked here (billed upstream). */
export declare class FreeQuotaPaywall implements PaywallPolicy {
    private readonly freeCalls;
    constructor(freeCalls?: number);
    check(ctx: PaywallContext): PaywallDecision;
}
export declare function paymentRequired(ctx: PaywallContext, limit: number): PaymentRequiredResponse;
