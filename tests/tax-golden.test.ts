// SPDX-License-Identifier: AGPL-3.0-only
// CHECK-TAX-GOLDEN. Hand-checkable case:
//   assessed $300,000; implied market value low/mid/high = $260,000 / $270,000 / $280,000; total rate 2.2%.
//   value reduction (assessed - implied): high-value case 20,000 | mid 30,000 | low-value case 40,000
//   savings = reduction x 2.2%: low 440 | mid 660 | high 880
//   O'Connor: 50% x (30,000 x 2.2% = 660) = 330  -> net 660 - 330 = 330
//   Ownwell: 25% x 660 = 165                      -> net 495
//   Texas Protax: max(40% x 660 = 264, $50) = 264 -> net 396
//   DIY: $0                                       -> net 660
import { describe, expect, it } from "vitest";
import { protestFeeCalculator } from "../src/tools/protest_fee_calculator.js";
import { taxProtestCheck } from "../src/tools/tax_protest_check.js";

const r = async (): Promise<any> => (await taxProtestCheck({ assessedValue: 300000, marketValueRange: { low: 260000, mid: 270000, high: 280000 }, taxRate: "2.2%" })).result;

describe("tax_protest_check golden", () => {
  it("savings 440 / 660 / 880", async () => {
    const x = await r();
    expect(x.valueReduction).toEqual({ low: 20000, mid: 30000, high: 40000 });
    expect(x.annualTaxSavings).toEqual({ low: 440, mid: 660, high: 880 });
  });
  it("comps path reaches the same numbers (quartiles of $/sqft 260,260,270,280,280 x 1,000 sqft)", async () => {
    const o = await taxProtestCheck({
      assessedValue: 300000, subjectSqft: 1000, taxRate: 0.022,
      comps: [260, 260, 270, 280, 280].map((p) => ({ pricePerSqft: p })),
    });
    expect((o.result as any).annualTaxSavings).toEqual({ low: 440, mid: 660, high: 880 });
  });
  it("deadline, homestead and circuit-breaker wording; no advice wording", async () => {
    const x = await r();
    expect(x.deadline).toMatch(/the later of May 15 or 30 days after the appraisal notice was delivered \(Tax Code §41\.44\)/);
    expect(x.warnings.join(" ")).toMatch(/23\.231.*5\.32M.*Dec 31, 2026/);
    const h: any = (await taxProtestCheck({ assessedValue: 300000, userMarketValue: 270000, taxRate: 0.022, homestead: true })).result;
    expect(h.warnings.join(" ")).toMatch(/10%.*\$0 in savings/);
    expect(JSON.stringify(x)).not.toMatch(/you should protest|will save|guarantee/i);
  });
  it("cadSource pointer from cad_sources.json when county given", async () => {
    const x: any = (await taxProtestCheck({ assessedValue: 300000, userMarketValue: 270000, taxRate: 0.022, county: "Dallas County" })).result;
    expect(x.cadSource.url).toBe("https://gis.dallascad.org/DataProducts.aspx");
    const y: any = (await taxProtestCheck({ assessedValue: 300000, userMarketValue: 270000, taxRate: 0.022, county: "Nowhere" })).result;
    expect(y.cadSource).toBeNull();
    expect(y.cadNote).toMatch(/No appraisal-district/);
  });
});

describe("protest_fee_calculator golden", () => {
  const run = async (extra: Record<string, unknown> = {}): Promise<any> =>
    (await protestFeeCalculator({ valueReduction: { low: 20000, mid: 30000, high: 40000 }, taxRate: "2.2%", ...extra })).result;
  const row = (res: any, name: string): any => res.rows.find((x: any) => x.firm.startsWith(name));

  it("per-firm fee and net after fee (mid case)", async () => {
    const res = await run();
    expect(row(res, "O'Connor").fee.mid).toBe(330);
    expect(row(res, "O'Connor").netAfterFee.mid).toBe(330);
    expect(row(res, "Ownwell").fee.mid).toBe(165);
    expect(row(res, "Ownwell").netAfterFee.mid).toBe(495);
    expect(row(res, "Texas Protax").fee.mid).toBe(264);
    expect(row(res, "Texas Protax").netAfterFee.mid).toBe(396);
    expect(row(res, "DIY").netAfterFee.mid).toBe(660);
  });
  it("Texas Protax $50 minimum applies at small savings", async () => {
    const res = await run({ valueReduction: { low: 500, mid: 1000, high: 1500 } }); // savings 11 / 22 / 33
    expect(row(res, "Texas Protax").fee.mid).toBe(50);
    expect(row(res, "Texas Protax").netAfterFee.mid).toBe(-28);
    expect(row(res, "Texas Protax").minimumFee).toBe(50);
  });
  it("O'Connor basis can exceed actual homestead bill savings; over-65 halves its rate", async () => {
    const res = await run({ homestead: true, actualBillSavings: { low: 100, mid: 200, high: 300 } });
    const o = row(res, "O'Connor");
    expect(o.fee.mid).toBe(330); // 50% of 660 basis, although the bill only falls by 200
    expect(o.netAfterFee.mid).toBe(-130);
    expect(o.notes.join(" ")).toMatch(/exceeds actual bill savings/);
    expect(row(await run({ over65: true }), "O'Connor").fee.mid).toBe(165);
  });
  it("disclosure and regulatory note present", async () => {
    const x = (await protestFeeCalculator({ valueReduction: { low: 20000, mid: 30000, high: 40000 }, taxRate: 0.022 })).result as any;
    expect(x.disclosure).toBe("MSA Scout has no referral agreement with any firm listed. Firms appear in alphabetical order, which is not a ranking.");
    expect(x.regulatoryNote).toMatch(/Occupations Code ch\. 1152.*TDLR.*not a registered property tax consultant.*does not represent owners/);
  });
});
