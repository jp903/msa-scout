// SPDX-License-Identifier: AGPL-3.0-only
// v0.3.1 fixes: partial-input behavior of landlord_cost_cut, insurance_estimate, property_tax_check; tool triggers.
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { insuranceEstimate } from "../src/tools/insurance_estimate.js";
import { landlordCostCut } from "../src/tools/landlord_cost_cut.js";
import { propertyTaxCheck } from "../src/tools/property_tax_check.js";
import { TOOLS } from "../src/tools/index.js";

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type A = any;
const ids = (a: A[]) => a.map((x) => x.id);

describe("v0.3.1 fix 1: insurance without coverage/price", () => {
  it("insurance_estimate returns levers, state-average benchmark, and does not throw", async () => {
    const r = (await insuranceEstimate({ state: "OH", currentPremium: 2000 })).result as A;
    expect(r.levers.length).toBeGreaterThan(0);
    expect(r.dwellingCoverage).toBeNull();
    expect(r.missingInputs[0].input).toMatch(/dwellingCoverage/);
    if (r.naic.available) expect(r.naic.label).toMatch(/state average across all coverage amounts/);
    // rc.2: no lever carries a dollar or percent-of-premium figure
    for (const l of r.levers) { expect(l).not.toHaveProperty("estAnnualSavings"); expect(l).not.toHaveProperty("pctOfPremium"); }
  });
  it("landlord_cost_cut keeps every insurance lever and does not dollarize it", async () => {
    const full = (await insuranceEstimate({ state: "OH", currentPremium: 2000 })).result as A;
    const r = (await landlordCostCut({ state: "OH", currentPremium: 2000 })).result as A;
    const ins = r.actions.filter((a: A) => a.category === "insurance");
    expect(ids(ins).sort()).toEqual(ids(full.levers).sort());
    expect(r.missingInputs.some((m: A) => /dwellingCoverage/.test(m.input))).toBe(true);
    expect(r.details.insurance).not.toBeNull();
  });
});

describe("v0.3.1 fix 2: tax sensitivity with only currentTaxBill", () => {
  const saved = process.env.MSA_SCOUT_APPEAL_RULES;
  afterEach(() => { process.env.MSA_SCOUT_APPEAL_RULES = saved; });
  it("adds 5/10/15% illustrative rows, not counted in totals, with appeal body + deadline", async () => {
    process.env.MSA_SCOUT_APPEAL_RULES = join(process.cwd(), "data", "appeal_rules.json");
    const r = (await landlordCostCut({ state: "OH", currentTaxBill: 4000 })).result as A;
    const a = r.actions.find((x: A) => x.id === "assessment-appeal");
    expect(a.illustrativeSensitivity.rows.map((x: A) => x.billReduction)).toEqual([200, 400, 600]);
    expect(a.why).toMatch(/\$200 \/ \$400 \/ \$600/);
    expect(a.annualTaxSensitivity).toBeNull();
    expect(r.totals.propertyTaxSensitivity).toBeNull();
    expect(a.deadlineOrTiming).toMatch(/Board of Revision/);
    expect(a.deadlineOrTiming).toMatch(/March 31/);
  });
});

describe("v0.3.1 fix 3: basis_unknown conditional result", () => {
  const base = { state: "OH", assessedValue: 200000, comps: [{ price: 160000 }], currentTaxBill: 3000 };
  it("returns a labeled, unconfirmed conditional result", async () => {
    const r = (await propertyTaxCheck({ ...base })).result as A;
    expect(r.assessment.status).toBe("basis_unknown");
    expect(r.assessment.flag).toBeNull();
    expect(r.estimatedAnnualSavings).toBeNull();
    expect(r.conditionalResult.confirmed).toBe(false);
    expect(r.conditionalResult.label).toMatch(/^IF \$200,000 is the market value on your notice/);
    expect(r.conditionalResult.gapLevel).toBe("gap-10pct-or-more");
    // reduction (200,000 - 160,000) x (3000 / 200,000 = 1.5%) = 600
    expect(r.conditionalResult.estimatedAnnualSavings.mid).toBeCloseTo(600, 2);
  });
  it("no conditional result when the basis is known or there is no market evidence", async () => {
    expect(((await propertyTaxCheck({ ...base, noticeMarketValue: 200000 })).result as A).conditionalResult).toBeNull();
    expect(((await propertyTaxCheck({ state: "OH", assessedValue: 200000 })).result as A).conditionalResult).toBeNull();
  });
  it("cost cut surfaces the conditional but does not count it", async () => {
    const r = (await landlordCostCut({ ...base })).result as A;
    const a = r.actions.find((x: A) => x.id === "assessment-appeal");
    expect(a.why).toMatch(/IF \$200,000/);
    expect(a.annualTaxSensitivity).toBeNull();
  });
  it("input descriptions explain market vs assessed", () => {
    const shape = (TOOLS.find((x) => x.name === "property_tax_check")!.schema as A).shape;
    expect(shape.noticeMarketValue.description).toMatch(/the county has it at/);
    expect(shape.assessedValue.description).toMatch(/Ohio 35%, Georgia 40%/);
  });
});

describe("v0.3.1 fix 4: triggers", () => {
  it("deal_memo and rental_check descriptions", () => {
    const d = TOOLS.find((x) => x.name === "deal_memo")!.description;
    expect(d.startsWith("Can you write up a one-page memo / summary of this deal?")).toBe(true);
    for (const w of ["memo", "write-up", "one-pager"]) expect(d).toContain(w);
    expect(TOOLS.find((x) => x.name === "rental_check")!.description).toMatch(/returns a memo too/);
    for (const t of TOOLS) expect(t.description.length).toBeLessThan(1500);
  });
});
