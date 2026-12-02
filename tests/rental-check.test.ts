// SPDX-License-Identifier: AGPL-3.0-only
// CHECK-RENTAL-CHECK. Golden values in tests/golden/rental_check_*.json come from scripts/gen_golden.py
// (independent Python; max offer found by a LINEAR scan in $100 steps, the TS code uses bisection).
//
// Hand-checkable pieces for dfw_75217_sfr (rent 1750, taxes 4500, insurance 2400, 7%, 25% down, defaults):
//   break-even rent = (4500 + 2400 + DS) / (1 x 12 x 0.92 x (1 - 0.08 - 0.05 - 0.05)) = (6900 + 10,777.9) / 9.0528 = ~1,952.75
//   (DS = 12 x 898.16 = 10,777.9 on a $135,000 loan at 7%/30 yr)
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { rentalCheck } from "../src/tools/rental_check.js";

const cases = [
  { golden: "rental_check_75217", example: "dfw_75217_sfr" },
  { golden: "rental_check_etx_longview", example: "etx_longview_sfr" },
];

describe.each(cases)("golden $golden", ({ golden, example }) => {
  const g = JSON.parse(readFileSync("tests/golden/" + golden + ".json", "utf8"));
  const input = JSON.parse(readFileSync("examples/" + example + ".json", "utf8"));
  it("matches the independent Python numbers", async () => {
    const o = await rentalCheck(input, { online: false });
    const r = o.result as any;
    expect(r.status).toBe("complete");
    expect(Math.abs(r.breakEvenRent.monthlyRentPerUnit - g.breakEvenRent)).toBeLessThan(0.006);
    expect(r.maxOfferAtHurdle.price).toBe(g.maxOfferAtHurdle);
    expect(r.maxOfferAtHurdle.bindingHurdle).toBe(g.bindingHurdle);
    expect(r.analysis.cashFlowYear1).toBeCloseTo(g.cashFlowYear1, 1);
    expect(r.analysis.cashOnCash).toBeCloseTo(g.cashOnCash, 5);
    expect(r.buyBoxStatus).toBe(g.meetsBuyBox ? "meets" : "does not meet");
    expect(r.dealKiller.shocks.map((s: any) => s.id)).toEqual(g.shocks.map((s: any) => s.id));
    r.dealKiller.shocks.forEach((s: any, k: number) => {
      const gs = g.shocks[k];
      expect(s.cashFlowYear1).toBeCloseTo(gs.cashFlowYear1, 1);
      expect(s.irr).toBeCloseTo(gs.irr, 5);
      expect(s.irrChange).toBeCloseTo(gs.irrChange, 5);
      expect(s.flipsBuyBox).toBe(gs.flipsBuyBox);
    });
    expect(r.dealKiller.mostSensitiveAssumption.id).toBe(g.mostSensitive);
    expect(r.dealKiller.anySingleShockFlipsBuyBox).toBe(g.anyShockFlips);
  });
  it("max offer is the highest $100 step that meets both hurdles", async () => {
    const r = (await rentalCheck(input, { online: false })).result as any;
    const p = r.maxOfferAtHurdle.price as number;
    const at = async (price: number): Promise<any> => (await rentalCheck({ ...input, price }, { online: false })).result;
    const ok = await at(p);
    expect(ok.analysis.cashOnCash).toBeGreaterThanOrEqual(0.06 - 1e-6);
    expect(ok.analysis.irr).toBeGreaterThanOrEqual(0.15 - 1e-6);
    const over = await at(p + 100);
    expect(over.analysis.cashOnCash < 0.06 || over.analysis.irr < 0.15).toBe(true);
  });
});

describe("rental_check estimates and missing inputs", () => {
  const longview = JSON.parse(readFileSync("examples/etx_longview_sfr.json", "utf8"));

  it("insurance omitted in Texas -> benchmark midpoint, labeled", async () => {
    const r = (await rentalCheck(longview, { online: false })).result as any;
    const ins = r.estimatedInputs.find((e: any) => e.input === "insurance");
    expect(ins.value).toBe(1310); // (NAIC band 866 + Steadily median 1754) / 2
    expect(ins.source).toMatch(/insurance_estimate benchmark band/);
    expect(r.missingInputs).toEqual([]);
  });
  it("rent from zip + bedrooms -> HUD FY2027 SAFMR, labeled; rate from FRED, labeled", async () => {
    const { rent: _r, rate: _t, ...rest } = longview;
    const o = await rentalCheck({ ...rest, zip: "75604", bedrooms: 3 }, { online: false });
    const r = o.result as any;
    const rent = r.estimatedInputs.find((e: any) => e.input === "rent");
    expect(rent.value).toBe(1610);
    expect(rent.vintage).toMatch(/FY2027/);
    expect(rent.source).toMatch(/FY27_safmrs/);
    const rate = r.estimatedInputs.find((e: any) => e.input === "rate");
    expect(rate.value).toBeCloseTo(0.0721, 6);
    expect(rate.source).toMatch(/FRED/);
    expect(rate.vintage).toMatch(/2026-11-25/);
    expect(o.assumptions.join(" ")).toMatch(/Estimated input: rent/);
  });
  it("missing taxes -> incomplete, listed, no zero default, no buy-box result", async () => {
    // No taxes, and neither a ZIP nor a state to estimate them from -> incomplete.
    const { taxes: _x, zip: _z, state: _s, ...rest } = longview;
    const o = await rentalCheck({ ...rest, rent: 1500, insurance: 1500 }, { online: false });
    const r = o.result as any;
    expect(r.status).toBe("incomplete");
    expect(r.buyBoxStatus).toBe("incomplete");
    expect(r.missingInputs.map((m: any) => m.input)).toEqual(["taxes"]);
    expect(r.analysis).toBeNull();
    expect(r.breakEvenRent).toBeNull();
    expect(r.maxOfferAtHurdle).toBeNull();
    expect(JSON.stringify(r)).not.toMatch(/meets your buy-box/);
    expect(r.memo).toMatch(/Incomplete/);
    expect(o.disclaimer).toBeTruthy();
  });
  it("missing downPct, price and rent are each listed", async () => {
    const r = (await rentalCheck({ taxes: 3000, insurance: 1500, rate: 0.07 }, { online: false })).result as any;
    expect(r.status).toBe("incomplete");
    expect(r.missingInputs.map((m: any) => m.input).sort()).toEqual(["downPct", "price", "rent"]);
  });
  it("insurance omitted outside Texas -> missing, not guessed", async () => {
    const { zip: _z, bedrooms: _b, ...rest } = longview;
    const r = (await rentalCheck({ ...rest, state: "OK" }, { online: false })).result as any;
    expect(r.missingInputs.map((m: any) => m.input)).toEqual(["insurance"]);
  });
  it("no price meets the hurdles -> null + reason", async () => {
    const r = (await rentalCheck({ ...longview, rent: 300, insurance: 1500 }, { online: false })).result as any;
    expect(r.status).toBe("complete");
    expect(r.maxOfferAtHurdle.price).toBeNull();
    expect(r.maxOfferAtHurdle.reason).toMatch(/No positive price meets both hurdles/);
  });
  it("hurdles are overridable", async () => {
    const lo = (await rentalCheck({ ...longview, cocHurdle: "0%", irrHurdle: "5%" }, { online: false })).result as any;
    const dflt = (await rentalCheck(longview, { online: false })).result as any;
    expect(lo.maxOfferAtHurdle.price).toBeGreaterThan(dflt.maxOfferAtHurdle.price);
    expect(lo.maxOfferAtHurdle.hurdles).toEqual({ cashOnCash: 0, irr: 0.05 });
  });
  it("memo has the required sections, assumptions and disclaimer; output has disclaimer and assumptions", async () => {
    const o = await rentalCheck(longview, { online: false });
    const memo = (o.result as any).memo as string;
    for (const h of ["## Break-even rent", "## Downside: 0% appreciation", "## Hypothetical: purchase-price analysis", "## Most sensitive assumption", "## What we estimated / what's missing", "## Assumptions", "## Disclaimer"]) {
      expect(memo).toContain(h);
    }
    expect(o.assumptions.length).toBeGreaterThan(0);
    expect(o.disclaimer).toMatch(/not financial/i);
    expect(o.assumptions.join(" ")).toMatch(/Break-even rent per unit per month = /);
    expect(o.assumptions.join(" ")).toMatch(/IRR timing: t0 = purchase/);
  });
});
