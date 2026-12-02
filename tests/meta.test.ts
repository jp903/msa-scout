// SPDX-License-Identifier: AGPL-3.0-only
// CHECK-META: every tool result has meta.tier, assumptions[], disclaimer.
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { ENGINE_VERSION, PRICING_URL } from "../src/monetization/meta.js";
import { TOOLS } from "../src/tools/index.js";

const inputs: Record<string, Record<string, unknown>> = {
  analyze_deal: { price: 200000, rent: 2000, taxes: 4000, insurance: 2000, rate: "7%" },
  score_market: { msa: "dfw" },
  compare_zips: { zips: [{ zip: "75217", rentToPrice: 0.09 }] },
  estimate_rent: { zip: "75217", bedrooms: 3 },
  live_rent_comps: { zip: "75217", bedrooms: 3 },
  insurance_estimate: { dwellingCoverage: 310000 },
  tax_protest_check: { assessedValue: 300000, userMarketValue: 270000, taxRate: 0.022 },
  protest_fee_calculator: { valueReduction: { low: 1, mid: 2, high: 3 }, taxRate: 0.02 },
  property_tax_check: { zip: "75217", assessedValue: 300000, marketValue: 270000 },
  landlord_cost_cut: { zip: "75217", assessedValue: 300000, marketValue: 270000, noticeMarketValue: 300000, currentPremium: 2400, dwellingCoverage: 250000 },
  rental_check: { price: 200000, rent: 2000, taxes: 4000, insurance: 2000, rate: "7%", downPct: 0.25 },
};

describe("meta on every tool", () => {
  it("covers every registered tool", () => {
    const need = TOOLS.map((t) => t.name).filter((n) => n !== "deal_memo").sort();
    expect(Object.keys(inputs).sort()).toEqual(need);
  });
  it("engineVersion matches package.json", () => {
    expect(ENGINE_VERSION).toBe(JSON.parse(readFileSync("package.json", "utf8")).version);
  });
  for (const t of TOOLS.filter((x) => x.name !== "deal_memo")) {
    it(t.name + " has meta.tier, assumptions[], disclaimer", async () => {
      const o = await t.handler(inputs[t.name]);
      expect(o.meta.tier).toBe("local-free");
      expect(o.meta.engineVersion).toBe(ENGINE_VERSION);
      expect(typeof o.meta.dataFreshness).toBe("string");
      expect(Array.isArray(o.assumptions)).toBe(true);
      expect(o.assumptions.length).toBeGreaterThan(0);
      expect(typeof o.disclaimer).toBe("string");
      expect(o.disclaimer.length).toBeGreaterThan(20);
      if (o.meta.upgrade) expect(o.meta.upgrade.url).toBe(PRICING_URL);
    });
  }
  it("deal_memo has meta too", async () => {
    const deal = await TOOLS.find((t) => t.name === "analyze_deal")!.handler(inputs.analyze_deal);
    const memo = await TOOLS.find((t) => t.name === "deal_memo")!.handler({ deal });
    expect(memo.meta.tier).toBe("local-free");
    expect(memo.assumptions.length).toBeGreaterThan(0);
    expect(memo.disclaimer).toBeTruthy();
  });
});
