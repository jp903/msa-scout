// SPDX-License-Identifier: AGPL-3.0-only
// CHECK-HANDOFF
import { describe, expect, it } from "vitest";
import { analyzeDeal } from "../src/tools/analyze_deal.js";
import { protestFeeCalculator } from "../src/tools/protest_fee_calculator.js";
import { insuranceEstimate } from "../src/tools/insurance_estimate.js";
import { taxProtestCheck } from "../src/tools/tax_protest_check.js";

/** Remove the only allowed uses of the word, then assert none remain. "insurance-quotes" is the handoff type identifier. */
const strip = (s: string): string => s.replace(/insurance-quotes/g, "").replace(/not a quote|not quotes|get quotes|get like-for-like quotes?|a like-for-like quote|quotes at other deductibles/gi, "");

describe("insurance_estimate wording and handoff", () => {
  for (const cov of [310000, 220000]) {
    it("never says 'quote' except 'not a quote' / 'get quotes' (coverage " + cov + ")", async () => {
      const o = await insuranceEstimate({ state: "TX", dwellingCoverage: cov });
      expect(strip(JSON.stringify(o))).not.toMatch(/quote/i);
    });
  }
  it("handoff: neutral partners, null referral URLs, flat-fee disclosure, no payout or coverage terms", async () => {
    const o = await insuranceEstimate({ state: "TX", dwellingCoverage: 310000 });
    const h = o.meta.handoffs?.[0] as any;
    expect(h.type).toBe("insurance-quotes");
    expect(h.disclosure).toBe("MSA Scout may receive a flat referral fee that does not depend on whether you buy a policy.");
    expect(h.partners.map((p: any) => p.name)).toContain("Steadily");
    for (const p of h.partners) {
      expect(p.referralUrl).toBeNull();
      expect(p.status).toBe("no-agreement-yet");
    }
    const text = JSON.stringify(o);
    expect(text).not.toMatch(/payout|\$120|\$25 per lead|bind API|per sale|commission/i);
    // Provider entries carry no coverage terms (deductibles, exclusions, coverages) — Tex. Ins. Code §4001.051(d).
    expect(JSON.stringify(h.partners)).not.toMatch(/deductible|exclusion|coverage/i);
  });
  it("handoff URLs come from data files (official host only)", async () => {
    const h = (await insuranceEstimate({ state: "TX", dwellingCoverage: 310000 })).meta.handoffs?.[0] as any;
    const by = Object.fromEntries(h.partners.map((p: any) => [p.name, p.url]));
    expect(by.Steadily).toBe("https://www.steadily.com/partners");
    expect(by.Policygenius).toBeNull(); // only third-party directories in data
    expect(by.Hippo).toBeNull();
  });
});

describe("protest_fee_calculator ordering and fee-not-published", () => {
  const input = { valueReduction: { low: 20000, mid: 30000, high: 40000 }, taxRate: 0.022 };
  it("alphabetical, independent of any referral arrangement", async () => {
    const x = (await protestFeeCalculator(input)).result as any;
    const names = x.rows.map((r: any) => r.firm);
    expect(names).toEqual([...names].sort((a: string, b: string) => a.localeCompare(b, "en", { sensitivity: "base" })));
    expect(JSON.stringify(x)).not.toMatch(/referralValue|payout/i);
  });
  it("only firms with a sourced, dated fee are listed (unsourced firms dropped)", async () => {
    const x = (await protestFeeCalculator(input)).result as any;
    expect(x.rows.find((r: any) => /Property Tax Protest Texas|Five Stone/i.test(r.firm))).toBeUndefined();
    for (const r of x.rows) expect(r.sourceUrl).toBeTruthy();
  });
  it("each firm carries sourceUrl and sourceQuality; handoff has null referral URLs", async () => {
    const o = await protestFeeCalculator(input);
    for (const r of (o.result as any).rows) {
      expect(r).toHaveProperty("sourceUrl");
      expect(r.sourceQuality).toBeTruthy();
    }
    const h = o.meta.handoffs?.[0] as any;
    expect(h.type).toBe("protest-firms");
    expect(h.disclosure).toMatch(/no referral agreement with any firm listed.*alphabetical order, which is not a ranking/);
    for (const f of h.firms) {
      expect(f.referralUrl).toBeNull();
      expect(f.status).toBe("no-agreement-yet");
    }
  });
});

describe("other handoffs", () => {
  it("tax_protest_check -> protest-firms via protest_fee_calculator", async () => {
    const o = await taxProtestCheck({ assessedValue: 300000, userMarketValue: 270000, taxRate: 0.022 });
    expect(o.meta.handoffs).toEqual([{ type: "protest-firms", via: "protest_fee_calculator" }]);
  });
  it("analyze_deal adds insurance and tax suggestions", async () => {
    const o = await analyzeDeal({ price: 200000, rent: 2000, taxes: 4000, insurance: 2000, rate: "7%" });
    expect(o.meta.handoffs?.map((h) => h.type)).toEqual(["insurance-quotes", "protest-firms"]);
    expect(JSON.stringify(o.meta.handoffs)).not.toMatch(/should|recommend/i);
  });
});
