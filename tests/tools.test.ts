// SPDX-License-Identifier: AGPL-3.0-only
import { describe, expect, it } from "vitest";
import { TOOLS } from "../src/tools/index.js";
import { analyzeDeal } from "../src/tools/analyze_deal.js";
import { dealMemo } from "../src/tools/deal_memo.js";
import { taxProtestCheck } from "../src/tools/tax_protest_check.js";
import { scoreMarketTool } from "../src/tools/score_market.js";
import { compareZips } from "../src/tools/compare_zips.js";
import { toDecimal } from "../src/tools/common.js";

const deal = { price: 200000, rent: 2000, taxes: 4000, insurance: 2000, rate: "7%", downPct: "25%" };

describe("tools", () => {
  it("registers 12 tools", () => expect(TOOLS.map((t) => t.name).sort()).toEqual([
    "analyze_deal", "compare_zips", "deal_memo", "estimate_rent", "insurance_estimate", "landlord_cost_cut", "live_rent_comps", "property_tax_check", "protest_fee_calculator", "rental_check", "score_market", "tax_protest_check",
  ]));
  it("every description's first sentence is the investor question; unimplemented tools say so", () => {
    for (const t of TOOLS) {
      if (t.name === "live_rent_comps") expect(t.description).toMatch(/^NOT IMPLEMENTED YET — /);
      else expect(t.description.split(/(?<=[?.])\s/)[0]).toMatch(/\?$/);
    }
    expect(TOOLS.map((t) => t.name)).not.toContain("compare_protest_firms");
  });
  it("percent parsing", () => {
    expect(toDecimal("25%")).toBe(0.25);
    expect(toDecimal("0.25")).toBe(0.25);
    expect(toDecimal(0.25)).toBe(0.25);
  });
  it("analyze_deal works with no network and defaults rate from snapshot", async () => {
    const o = await analyzeDeal({ price: 200000, rent: 2000, taxes: 4000, insurance: 2000 });
    expect((o.result as any).inputs.rate).toBeGreaterThan(0);
    expect(o.assumptions.join(" ")).toMatch(/FRED/);
  });
  it("tax_protest_check includes statute note", async () => {
    const o = await taxProtestCheck({ assessedValue: 300000, userMarketValue: 270000, taxRate: "2.5%" });
    expect((o.result as any).annualTaxSavings.mid).toBeCloseTo(750, 6);
    expect((o.result as any).deadline).toMatch(/41\.44/);
    expect((o.result as any).deadline).toMatch(/the later of May 15 or 30 days after the appraisal notice was delivered \(Tax Code §41\.44\)/);
  });
  it("score_market dfw uses snapshot unemployment", async () => {
    const o = await scoreMarketTool({ msa: "dfw" });
    expect((o.result as any).score).not.toBeNull();
    expect((o.result as any).missing).toContain("jobGrowth");
  });
  it("compare_zips sorts by score with null last", async () => {
    const o = await compareZips({ zips: [{ zip: "11111" }, { zip: "22222", rentToPrice: 0.12 }, { zip: "33333", rentToPrice: 0.04 }] });
    expect((o.result as any).table.map((r: any) => r.zip)).toEqual(["22222", "33333", "11111"]);
  });
  it("deal_memo has Assumptions and Disclaimer", async () => {
    const d = await analyzeDeal(deal);
    const m = await dealMemo({ deal: d as any });
    const md = (m.result as any).markdown as string;
    expect(md).toMatch(/## Assumptions/);
    expect(md).toMatch(/## Disclaimer/);
  });
});
