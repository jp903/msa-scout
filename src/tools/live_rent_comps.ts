// SPDX-License-Identifier: AGPL-3.0-only
import { z } from "zod";
import { HostedClient } from "../hosted/client.js";
import { out, type ToolOutput } from "./common.js";

export const liveRentCompsSchema = z.object({
  zip: z.string().regex(/^\d{5}$/).describe("5-digit US ZIP code"),
  bedrooms: z.number().int().min(0).max(4).describe("Bedroom count, 0 (studio) to 4"),
});
export type LiveRentCompsInput = z.input<typeof liveRentCompsSchema>;

/**
 * NOT IMPLEMENTED YET. Always returns a clear not-implemented result (never an error, never a network call).
 * The paid-provider seam (Mashvisor stub in src/data/providers) and hosted client remain interfaces only.
 */
export async function liveRentComps(raw: LiveRentCompsInput, client: HostedClient = new HostedClient()): Promise<ToolOutput<Record<string, unknown>>> {
  const i = liveRentCompsSchema.parse(raw);
  // Paid path: only when MSA_SCOUT_API_KEY and MSA_SCOUT_HOSTED_URL are both set. Otherwise falls through to the local result.
  if (client.isEnabled()) {
    const r = await client.callPremium("live_rent_comps", i);
    if (r.status === "ok") {
      const b = (r.body ?? {}) as { result?: Record<string, unknown> };
      return out({ ...(b.result ?? {}), zip: i.zip, bedrooms: i.bedrooms, hostedStatus: "ok" }, ["Result came from the hosted paid tier."], [], { tier: "hosted-paid", dataFreshness: "From the hosted endpoint; see result." });
    }
    return out(
      { status: r.status, implemented: false, zip: i.zip, bedrooms: i.bedrooms, comps: null, message: r.reason, hostedResponse: r.status === "payment_required" ? r.body : undefined,
        fallback: { tool: "estimate_rent", note: "Free HUD FY2027 baseline for the same ZIP and bedrooms." }, missing: "No live rent comps returned." },
      ["The hosted call did not return comps. Your key is never shown in this output."], [], { dataFreshness: "No data returned." },
    );
  }
  return out(
    {
      status: "not_implemented",
      implemented: false,
      zip: i.zip,
      bedrooms: i.bedrooms,
      comps: null,
      message: "NOT IMPLEMENTED YET: live rent comps are not available in this version. No comps were returned and no network call was made.",
      fallback: { tool: "estimate_rent", note: "Free HUD FY2027 Small Area FMR baseline for the same ZIP and bedrooms; it is a baseline, not a market comp." },
      missing: "No live rent comps returned (not implemented).",
    },
    ["This tool is a placeholder. It reads no keys and makes no network call."],
    [],
    { dataFreshness: "No data returned (not implemented)." },
  );
}
