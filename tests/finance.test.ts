// SPDX-License-Identifier: AGPL-3.0-only
import { describe, expect, it } from "vitest";
import { capRate, cashOnCash, dscr, equityMultiple, irr, loanBalance, monthlyPayment, noi, project } from "../src/core/finance.js";
import { evaluateBuyBox } from "../src/core/buybox.js";
import { scoreMarket } from "../src/core/market.js";
import { baselineFromSnapshot, rentBand } from "../src/core/rent.js";
import { protestEstimate, quantile } from "../src/core/tax.js";
import { feeTable } from "../src/core/protest.js";
import { insuranceBenchmark } from "../src/core/insurance.js";

describe("finance", () => {
  it("mortgage payment: $100,000 at 6% / 30yr = $599.55", () => {
    expect(monthlyPayment(100000, 0.06, 30)).toBeCloseTo(599.55, 2);
  });
  it("zero-rate payment is principal / months", () => {
    expect(monthlyPayment(120000, 0, 10)).toBeCloseTo(1000, 6);
  });
  it("balance after full term is 0; after 0 payments is principal", () => {
    expect(loanBalance(100000, 0.06, 30, 360)).toBe(0);
    expect(loanBalance(100000, 0.06, 30, 0)).toBeCloseTo(100000, 6);
  });
  it("balance after 1 payment: 100000*(1.005) - 599.55 = 99900.45", () => {
    expect(loanBalance(100000, 0.06, 30, 1)).toBeCloseTo(99900.45, 2);
  });
  it("NOI, cap, CoC, DSCR", () => {
    expect(noi(20000, 8000)).toBe(12000);
    expect(capRate(12000, 200000)).toBeCloseTo(0.06, 12);
    expect(cashOnCash(12000, 9000, 50000)).toBeCloseTo(0.06, 12);
    expect(dscr(12000, 9000)).toBeCloseTo(4 / 3, 12);
    expect(dscr(12000, 0)).toBeNull();
    expect(capRate(1, 0)).toBeNull();
  });
  it("IRR known cases", () => {
    expect(irr([-100, 110])).toBeCloseTo(0.1, 8);
    expect(irr([-1000, 0, 0, 1331])).toBeCloseTo(0.1, 8);
  });
  it("IRR returns null with no sign change", () => {
    expect(irr([100, 100])).toBeNull();
    expect(irr([-100, -5])).toBeNull();
  });
  it("equity multiple", () => {
    expect(equityMultiple([-100, 50, 100])).toBeCloseTo(1.5, 12);
    expect(equityMultiple([10, 20])).toBeNull();
  });
  it("projection: no growth, no leverage, no appreciation", () => {
    const p = project({
      price: 100000, grossPotentialRent: 12000, vacancyRate: 0, mgmtRate: 0, repairsRate: 0, capexRate: 0,
      fixedExpensesYear1: 2000, loanAmount: 0, annualRate: 0.06, termYears: 30, cashInvested: 100000,
      rentGrowth: 0, expenseGrowth: 0, appreciation: 0, sellingCostRate: 0, holdYears: 10,
    });
    expect(p.rows[0]?.noi).toBe(10000);
    expect(p.saleProceeds).toBeCloseTo(100000, 6);
    // -100k, 10k x9, 10k + 100k => IRR = 10%
    expect(irr(p.cashFlows)).toBeCloseTo(0.1, 8);
  });
});

describe("buy-box", () => {
  const base = { propertyClass: "B" as const, capRate: 0.06, irr: 0.15 };
  it("exactly 6% CoC passes; just below fails", () => {
    expect(evaluateBuyBox({ ...base, cashOnCashYear1: 0.06 }).meetsBuyBox).toBe(true);
    expect(evaluateBuyBox({ ...base, cashOnCashYear1: 0.0599 }).meetsBuyBox).toBe(false);
  });
  it("exactly 15% IRR passes; null IRR cannot pass", () => {
    expect(evaluateBuyBox({ ...base, cashOnCashYear1: 0.07, irr: 0.15 }).meetsBuyBox).toBe(true);
    expect(evaluateBuyBox({ ...base, cashOnCashYear1: 0.07, irr: null }).meetsBuyBox).toBe(false);
  });
  it("cap frames by class and position", () => {
    expect(evaluateBuyBox({ propertyClass: "A", capRate: 0.049, cashOnCashYear1: 0, irr: 0 }).capRateFrame.position).toBe("below");
    expect(evaluateBuyBox({ propertyClass: "C", capRate: 0.071, cashOnCashYear1: 0, irr: 0 }).capRateFrame.position).toBe("above");
    expect(evaluateBuyBox({ propertyClass: "C", capRate: 0.07, cashOnCashYear1: 0, irr: 0 }).capRateFrame.frame).toBe(0.07);
  });
  it("hurdles overridable", () => {
    expect(evaluateBuyBox({ ...base, cashOnCashYear1: 0.04, cocHurdle: 0.04, irrHurdle: 0.1 }).meetsBuyBox).toBe(true);
  });
});

describe("market", () => {
  it("re-weights when components are missing and lists them", () => {
    const s = scoreMarket({ rentToPrice: 0.08, jobGrowth: 0.01 });
    expect(s.missing).toContain("unemployment");
    const sum = s.components.reduce((a, c) => a + c.effectiveWeight, 0);
    expect(sum).toBeCloseTo(1, 12);
    // rentToPrice 8% -> 50; jobGrowth 1% -> 50; weights .25/.45 and .20/.45 => 50
    expect(s.score).toBeCloseTo(50, 8);
  });
  it("no data -> null score", () => {
    expect(scoreMarket({}).score).toBeNull();
  });
});

describe("rent / insurance / tax / protest", () => {
  it("rent baseline: SAFMR value, band 90-110%, null when ZIP absent", () => {
    const snap: any = { source: "s", fiscalYear: "FY2026 (x)", retrievedDate: "d", safmrUrl: "u", fmrUrl: "f", fmrAreas: [], safmrByZip: { "00000": { HUD_CODE: "C", FMR_NAME: "N", SAFMR_2BR: 1000 } } };
    const b = rentBand(baselineFromSnapshot(snap, "00000", 2), "00000", 2);
    expect(b.low).toBeCloseTo(900, 8);
    expect(b.high).toBeCloseTo(1100, 8);
    expect(b.vintage).toBe("FY2026");
    const m = rentBand(baselineFromSnapshot(snap, "11111", 2), "11111", 2);
    expect(m.baseline).toBeNull();
    expect(m.missing).toMatch(/No HUD/);
  });
  it("insurance benchmark: non-TX unavailable; TX uses band + Steadily", () => {
    const rates: any = { status: "sourced", retrieved: "d", state: "TX", naic_tx_dwelling_fire_2023_by_coverage: { source: "s", sourceUrl: "n", population: "p", bands: [{ min: 0, max: 99999, avgPremium: 500 }] }, steadily_tx_sfr_median_2026: { value: 1000, population: "q", sourceUrl: "st" } };
    expect(insuranceBenchmark(rates, "OK", 100000).available).toBe(false);
    const b = insuranceBenchmark(rates, "tx", 50000);
    expect(b.annualLow).toBe(500);
    expect(b.annualHigh).toBe(1000);
  });
  it("quantile interpolation", () => {
    expect(quantile([1, 2, 3, 4, 5], 0.5)).toBe(3);
    expect(quantile([1, 2, 3, 4, 5], 0.25)).toBe(2);
  });
  it("protest estimate from comps", () => {
    // comps $/sqft 100,110,120,130,140 -> Q1 110, median 120, Q3 130; subject 1000 sqft; assessed 150,000
    const r = protestEstimate({
      assessedValue: 150000, subjectSqft: 1000, taxRate: 0.02,
      comps: [100, 110, 120, 130, 140].map((p) => ({ pricePerSqft: p })),
    });
    expect(r.overAssessment).toEqual({ low: 20000, mid: 30000, high: 40000 });
    expect(r.annualSavings?.low).toBeCloseTo(400, 8);
    expect(r.annualSavings?.high).toBeCloseTo(800, 8);
  });
  it("protest needs sqft for comps; user estimate works", () => {
    expect(protestEstimate({ assessedValue: 1, taxRate: 0.02, comps: [{ pricePerSqft: 1 }] }).missing).toMatch(/subjectSqft/);
    expect(protestEstimate({ assessedValue: 200000, taxRate: 0.02, userMarketValue: 180000 }).annualSavings?.mid).toBeCloseTo(400, 8);
  });
  it("protest firms: min fee, unpublished, DIY, alphabetical (not ranked)", () => {
    const f = (o: object) => ({ url: null, feeModel: "contingency", contingencyPct: null, minimumFee: null, noSavingsNoFee: true, sourceUrl: null, ...o });
    const firms: any[] = [
      f({ name: "A", contingencyPct: 0.25, minimumFee: 100 }),
      f({ name: "B", feeModel: null }),
      f({ name: "DIY", feeModel: "none", contingencyPct: 0, minimumFee: 0 }),
    ];
    const range = { low: 200, mid: 500, high: 800 };
    const rows = feeTable(firms, { valueReduction: { low: 1, mid: 1, high: 1 }, taxRate: 0.02, actualBillSavings: range, homestead: false, over65: false });
    expect(rows.map((r) => r.firm)).toEqual(["A", "B", "DIY"]);
    expect(rows[0]?.fee).toEqual({ low: 100, mid: 125, high: 200 });
    expect(rows[0]?.netAfterFee).toEqual({ low: 100, mid: 375, high: 600 });
    expect(rows[1]?.feeStatus).toBe("fee not published");
    expect(rows[2]?.netAfterFee).toEqual(range);
  });
});
