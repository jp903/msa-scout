// SPDX-License-Identifier: AGPL-3.0-only
// Golden tests: tests/golden/*.json were produced by scripts/gen_golden.py, an independent Python
// implementation (not the TypeScript engine). Each JSON has an `_arithmetic` array spelling out the formulas.
//
// Worked example, dfw_75217_sfr (hand-checkable):
//   GPR = 1750 x 12 = 21,000;  vacancy 8% = 1,680;  EGI = 19,320
//   fixed = 4,500 + 2,400 + 0 = 6,900;  mgmt 8% x EGI = 1,545.60;  repairs 5% = 966;  capex 5% = 966
//   opex = 10,377.60;  NOI = 19,320 - 10,377.60 = 8,942.40;  cap = 8,942.40 / 180,000 = 4.968%
//   loan = 180,000 x 75% = 135,000;  payment = L*i/(1-(1+i)^-360), i = 0.07/12  => ~898.16/mo
//   cash = 45,000 down + 5,400 closing (3%) = 50,400;  CoC = (NOI - DS) / 50,400;  DSCR = NOI / DS
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { analyzeDeal } from "../src/tools/analyze_deal.js";
import { estimateRent } from "../src/tools/estimate_rent.js";

const names = ["dfw_75217_sfr", "dfw_76116_duplex", "dfw_75070_sfr"];

describe.each(names)("golden %s", (name) => {
  const g = JSON.parse(readFileSync("tests/golden/" + name + ".json", "utf8"));
  const input = JSON.parse(readFileSync("examples/" + name + ".json", "utf8"));
  it("matches every intermediate number", async () => {
    const r = (await analyzeDeal(input)).result as any;
    const c2 = (a: number, b: number) => expect(a).toBeCloseTo(b, 1); // rounded to cents at output
    c2(r.income.grossPotentialRent, g.gpr);
    c2(r.income.vacancy, g.vacancy);
    c2(r.income.effectiveGrossIncome, g.egi);
    c2(r.operatingExpenses.management, g.management);
    c2(r.operatingExpenses.repairs, g.repairs);
    c2(r.operatingExpenses.capex, g.capex);
    c2(r.operatingExpenses.total, g.operatingExpenses);
    c2(r.noi, g.noi);
    expect(r.capRate).toBeCloseTo(g.capRate, 5);
    c2(r.financing.loanAmount, g.loanAmount);
    c2(r.cashInvested.total, g.cashInvested);
    c2(r.financing.monthlyPayment, g.monthlyPayment);
    c2(r.financing.annualDebtService, g.annualDebtService);
    c2(r.cashFlowYear1, g.cashFlowYear1);
    expect(r.cashOnCash).toBeCloseTo(g.cashOnCash, 5);
    expect(r.dscr).toBeCloseTo(g.dscr, 5);
    c2(r.sale.salePrice, g.salePrice);
    c2(r.sale.netProceeds, g.saleNetProceeds);
  });
  it("IRR matches to 0.01%", async () => {
    const r = (await analyzeDeal(input)).result as any;
    expect(Math.abs(r.irr10 - g.irr)).toBeLessThan(0.0001);
  });
  it("equity multiple matches (distributions / contributions incl. negative years)", async () => {
    const r = (await analyzeDeal(input)).result as any;
    const em = r.equityMultiple ?? r.returns?.equityMultiple;
    expect(em).toBeCloseTo(g.equityMultiple, 6);
  });
  it("output carries assumptions and disclaimer", async () => {
    const o = await analyzeDeal(input);
    expect(o.assumptions.length).toBeGreaterThan(0);
    expect(o.disclaimer).toMatch(/not financial/i);
  });
});

// HUD rent goldens: dated FY2027 SAFMR value per ZIP/bedrooms (the +-10% band was removed in rc.1).
describe("golden HUD rent bands", () => {
  const g = JSON.parse(readFileSync("tests/golden/hud_rent.json", "utf8")) as { cases: { zip: string; bedrooms: number; safmr: number; low: number; high: number }[] };
  it.each(g.cases)("$zip $bedrooms BR", async (c) => {
    const r = (await estimateRent({ zip: c.zip, bedrooms: c.bedrooms }, { online: false })).result as any;
    expect(r.baseline).toBe(c.safmr);
    expect(r.fiscalYear).toBe("FY2027");
    expect(r.low).toBeUndefined(); // the +-10% band was dropped in rc.1 (not a HUD range)
    expect(r.high).toBeUndefined();
  });
});
