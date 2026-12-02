// SPDX-License-Identifier: AGPL-3.0-only
import { describe, expect, it } from "vitest";
import { EnvApiKeyAuth } from "../src/hosted/auth.js";
import { HostedClient } from "../src/hosted/client.js";
import { InMemoryMeter } from "../src/hosted/meter.js";
import { FreeQuotaPaywall } from "../src/hosted/paywall.js";
import { runHostedTool } from "../src/hosted/run.js";
import { TOOLS } from "../src/tools/index.js";
import { liveRentComps } from "../src/tools/live_rent_comps.js";

const tool = TOOLS.find((t) => t.name === "insurance_estimate")!;
const input = { dwellingCoverage: 310000 };
const mk = (plan: "free" | "pro" = "free") => ({
  auth: new EnvApiKeyAuth(plan, "test-key-not-real"), meter: new InMemoryMeter(() => new Date("2026-12-05T00:00:00Z")),
  paywall: new FreeQuotaPaywall(), now: () => new Date("2026-12-05T00:00:00Z"),
});

describe("hosted seam", () => {
  it("rejects missing/invalid keys with 401", async () => {
    expect((await runHostedTool(tool, input, undefined, mk())).status).toBe(401);
    expect((await runHostedTool(tool, input, "wrong", mk())).status).toBe(401);
    expect((await runHostedTool(tool, input, "anything", { ...mk(), auth: new EnvApiKeyAuth("free", undefined) })).status).toBe(401);
  });
  it("200 within quota, meters, tier hosted-free; 51st call is 402", async () => {
    const d = mk();
    const first = await runHostedTool(tool, input, "test-key-not-real", d);
    expect(first.status).toBe(200);
    if (first.status === 200) expect(first.body.meta.tier).toBe("hosted-free");
    for (let i = 1; i < 50; i++) expect((await runHostedTool(tool, input, "test-key-not-real", d)).status).toBe(200);
    const over = await runHostedTool(tool, input, "test-key-not-real", d);
    expect(over.status).toBe(402);
    if (over.status === 402) {
      expect(over.body.error).toBe("payment_required");
      expect(over.body.quota).toEqual({ limit: 50, used: 50, period: "month" });
      expect(over.body.x402.accepts[0]?.maxAmountRequired).toBe("50000"); // $0.05 in 6-decimal units
      expect(over.body.x402.accepts[0]?.payTo).toBeNull();
      expect(over.body.stripe.mode).toBe("metered");
      expect(over.body.pricing.assumption).toBe(true);
    }
  });
  it("quota resets next month; pro plan is not blocked and is tier hosted-paid", async () => {
    const d = mk();
    for (let i = 0; i < 50; i++) await runHostedTool(tool, input, "test-key-not-real", d);
    const nextMonth = { ...d, now: () => new Date("2027-01-02T00:00:00Z"), meter: d.meter };
    expect((await runHostedTool(tool, input, "test-key-not-real", nextMonth)).status).toBe(200);
    const p = mk("pro");
    for (let i = 0; i < 52; i++) {
      const r = await runHostedTool(tool, input, "test-key-not-real", p);
      expect(r.status).toBe(200);
      if (r.status === 200) expect(r.body.meta.tier).toBe("hosted-paid");
    }
  });
});

describe("HostedClient and live_rent_comps never touch the network", () => {
  it("client disabled without online+key; stub even when enabled", async () => {
    expect(new HostedClient({}).isEnabled()).toBe(false);
    expect((await new HostedClient({ MSA_SCOUT_ONLINE: "1" }).callPremium("live_rent_comps", {})).status).toBe("premium_required");
    // a key alone (no MSA_SCOUT_HOSTED_URL) still makes no network call
    expect((await new HostedClient({ MSA_SCOUT_ONLINE: "1", MSA_SCOUT_API_KEY: "k" }).callPremium("live_rent_comps", {})).status).toBe("premium_required");
  });
  it("live_rent_comps: clear not-implemented result, not an error, no key read", async () => {
    const o = await liveRentComps({ zip: "75217", bedrooms: 3 });
    const r = o.result as any;
    expect(r.status).toBe("not_implemented");
    expect(r.implemented).toBe(false);
    expect(r.comps).toBeNull();
    expect(r.message).toMatch(/NOT IMPLEMENTED YET/);
    expect(r.fallback.tool).toBe("estimate_rent");
  });
});
