// SPDX-License-Identifier: AGPL-3.0-only
// v0.3 named checks: CHECK-NATIONAL-RENT, CHECK-TAX-NATIONAL, CHECK-INS-NATIONAL, CHECK-COST-CUT, CHECK-APPEAL-SCHEMA.
// Goldens: tests/golden/v03_golden.json, produced by scripts/gen_golden_v03.py (independent Python reading the data files).
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { rankActions, sumRanges } from "../src/core/costcut.js";
import { loadNaic, type AppealFile } from "../src/data/national.js";
import { estimateRent } from "../src/tools/estimate_rent.js";
import { insuranceEstimate } from "../src/tools/insurance_estimate.js";
import { landlordCostCut } from "../src/tools/landlord_cost_cut.js";
import { propertyTaxCheck } from "../src/tools/property_tax_check.js";
import { rentalCheck } from "../src/tools/rental_check.js";

const G = JSON.parse(readFileSync("tests/golden/v03_golden.json", "utf8"));
const fixture = JSON.parse(readFileSync("tests/fixtures/appeal_rules.sample.json", "utf8")) as AppealFile;
const RESTRICTED = join(process.cwd(), "data", "restricted");
const savedDir = process.env.MSA_SCOUT_RESTRICTED_DIR;
afterEach(() => { process.env.MSA_SCOUT_RESTRICTED_DIR = savedDir; });

describe("CHECK-NATIONAL-RENT", () => {
  for (const z of ["33602", "43206", "30318", "10001", "94110", "75217", "75604"]) {
    it("estimate_rent " + z + " 3BR = golden (FY2027 SAFMR)", async () => {
      const r = (await estimateRent({ zip: z, bedrooms: 3 }, { online: false })).result as any;
      expect(r.baseline).toBe(G.rent[z]["3BR"]);
      expect(r.kind).toBe("SAFMR");
      expect(r.fiscalYear).toBe("FY2027");
    });
  }
  it("rural ZIP outside the SAFMR file falls back to the county FMR, labeled", async () => {
    const r = (await estimateRent({ zip: G.ruralZip, bedrooms: 3 }, { online: false })).result as any;
    expect(r.baseline).toBe(G.rent[G.ruralZip]["3BR"]);
    expect(r.kind).toBe("county-FMR");
  });
});

describe("CHECK-TAX-NATIONAL", () => {
  for (const [z, g] of Object.entries<any>(G.tax)) {
    it(g.state + " " + z + ": ACS rate, over-assessment %, flag, savings", async () => {
      const o = await propertyTaxCheck({ zip: z, assessedValue: 330000, noticeMarketValue: 330000, marketValue: 300000 }, { appeal: null });
      const r = o.result as any;
      expect(r.effectiveRate.level).toBe(g.level);
      expect(r.effectiveRate.rate).toBeCloseTo(g.rate, 6);
      expect(r.effectiveRate.label).toMatch(/owner-occupied median; rentals may pay more/);
      expect(r.assessment.overAssessedPct.mid).toBeCloseTo(g.overPct, 6);
      expect(r.assessment.gapLevel).toBe(g.gapLevel);
      expect(r.estimatedAnnualSavings.mid).toBeCloseTo(g.savingsMid, 1);
      expect(r.fees.diy.fee).toBe(0);
      expect(r.fees.typicalContingencyRange).toBeNull();
      expect(r.appealRules).toBeNull();
      expect(r.appealRulesNote).toMatch(/confirm on your county assessor site/);
      expect(JSON.stringify(o)).toMatch(/Texas Occupations Code ch\. 1152/);
    });
  }
  it("no notice market value or ratio -> basis_unknown, no savings", async () => {
    const r = (await propertyTaxCheck({ zip: "43206", assessedValue: 100000, marketValue: 300000 }, { appeal: null })).result as any;
    expect(r.assessment.status).toBe("basis_unknown");
    expect(r.estimatedAnnualSavings).toBeNull();
    expect(r.missing.join(" ")).toMatch(/market \(full\) value shown on your notice/);
  });
  it("assessment ratio converts the basis (35% ratio, user rate on assessed value)", async () => {
    // assessed 105,000 / ratio 0.35 = 300,000 notice market; your market 270,000 -> over 11.11%; assessed reduction 30,000 x 0.35 = 10,500; x 4% = 420.
    const r = (await propertyTaxCheck({ state: "OH", assessedValue: 105000, assessmentRatio: 0.35, marketValue: 270000, taxRate: 0.04 }, { appeal: null })).result as any;
    expect(r.assessment.gapLevel).toBe("gap-10pct-or-more");
    expect(r.assessment.flag).toMatch(/above the median of the market evidence you supplied; a question to raise with the county/);
    expect(r.estimatedAnnualSavings.mid).toBeCloseTo(420, 6);
  });
  it("comps -> median market value", async () => {
    const r = (await propertyTaxCheck({ state: "GA", assessedValue: 300000, noticeMarketValue: 300000, comps: [{ price: 250000 }, { price: 270000 }, { price: 290000 }], taxRate: 0.01 }, { appeal: null })).result as any;
    expect(r.assessment.marketValueUsed.mid).toBe(270000);
    expect(r.estimatedAnnualSavings.mid).toBeCloseTo(300, 6);
  });
  it("appeal rules from the fixture are returned; other states null + note", async () => {
    const fl = (await propertyTaxCheck({ zip: "33602", assessedValue: 330000, noticeMarketValue: 330000, marketValue: 300000 }, { appeal: fixture })).result as any;
    expect(fl.appealRules.firstStep).toMatch(/FIXTURE/);
    const ny = (await propertyTaxCheck({ zip: "10001", assessedValue: 330000, noticeMarketValue: 330000, marketValue: 300000 }, { appeal: fixture })).result as any;
    expect(ny.appealRules).toBeNull();
  });
  it("Texas shows firms alphabetically, DIY included, no rank/best/recommended", async () => {
    const o = await propertyTaxCheck({ zip: "75217", assessedValue: 330000, noticeMarketValue: 330000, marketValue: 300000 }, { appeal: null });
    const f = (o.result as any).fees.firms as any[];
    expect(f.length).toBeGreaterThan(1);
    const names = f.map((x) => x.name ?? x.option);
    expect(names).toEqual([...names].sort((a, b) => String(a).localeCompare(String(b))));
    expect(JSON.stringify(o)).not.toMatch(/"rank"|\bbest\b|recommended/i);
  });
  it("no ZIP, state or rate -> missing rate, no invented number", async () => {
    const r = (await propertyTaxCheck({ assessedValue: 300000, noticeMarketValue: 300000, marketValue: 270000 }, { appeal: null })).result as any;
    expect(r.effectiveRate.rate).toBeNull();
    expect(r.estimatedAnnualSavings).toBeNull();
  });
});

const hasNaic = existsSync(join(RESTRICTED, "naic_dwelling_2023.json"));
describe("CHECK-INS-NATIONAL", () => {
  it("restricted data absent -> degrades: NAIC unavailable, hazards and levers still returned", async () => {
    const r = (await insuranceEstimate({ zip: "33602", dwellingCoverage: 310000 })).result as any;
    expect(r.naic.available).toBe(false);
    expect(r.naic.reason).toMatch(/unavailable/);
    expect(r.hazards.available).toBe(true);
    expect(Object.keys(r.hazards.ratings)).toEqual(expect.arrayContaining(["hurricane", "tornado", "hail", "wildfire", "coastalFlood", "inlandFlood", "strongWind", "earthquake", "winterWeather"]));
    expect(r.levers.length).toBeGreaterThan(5);
    expect(r.referral).toBeNull();
  });
  it.skipIf(!hasNaic)("restricted dir present -> NAIC DW/HO3 for state x band (golden)", async () => {
    process.env.MSA_SCOUT_RESTRICTED_DIR = RESTRICTED;
    expect(loadNaic()).not.toBeNull();
    for (const [st, g] of Object.entries<any>(G.naic ?? {})) {
      const r = (await insuranceEstimate({ state: st, dwellingCoverage: g.coverage })).result as any;
      expect(r.naic.available).toBe(true);
      expect(r.naic.coverageBand).toBe(g.band);
      expect(r.naic.dwellingFireAvg).toBe(g.DW);
      expect(r.naic.homeownersHO3Avg).toBe(g.HO3);
    }
  });
  it.skipIf(!hasNaic)("premium comparison: above / below benchmark", async () => {
    process.env.MSA_SCOUT_RESTRICTED_DIR = RESTRICTED;
    const g = G.naic.FL;
    const hi = (await insuranceEstimate({ state: "FL", dwellingCoverage: g.coverage, currentPremium: 50000 })).result as any;
    expect(hi.premiumComparison.position).toBe("above");
    const lo = (await insuranceEstimate({ state: "FL", dwellingCoverage: g.coverage, currentPremium: 10 })).result as any;
    expect(lo.premiumComparison.position).toBe("below");
  });
  it("flood zone: offline -> null + how to check; online with lat/lon -> parsed point query", async () => {
    const off = (await insuranceEstimate({ zip: "33602", dwellingCoverage: 300000, lat: 27.95, lon: -82.46 }, { online: false })).result as any;
    expect(off.flood.floodZone).toBeNull();
    expect(off.flood.how).toMatch(/msc\.fema\.gov/);
    let called = "";
    const on = (await insuranceEstimate({ zip: "33602", dwellingCoverage: 300000, lat: 27.95, lon: -82.46 }, {
      online: true,
      fetchJson: async (u) => { called = u; return { features: [{ attributes: { FLD_ZONE: "AE", ZONE_SUBTY: "FLOODWAY", SFHA_TF: "T" } }] }; },
    })).result as any;
    expect(called).toMatch(/NFHL\/MapServer\/28\/query/);
    expect(called).toMatch(/FLD_ZONE,ZONE_SUBTY,SFHA_TF/);
    expect(on.flood.floodZone).toBe("AE");
  });
  it("levers: no dollar or percent figure on any lever (rc.2); Florida mitigation named", async () => {
    const r = (await insuranceEstimate({ zip: "33602", dwellingCoverage: 300000, currentPremium: 3000 })).result as any;
    const by = Object.fromEntries(r.levers.map((l: any) => [l.id, l]));
    for (const l of r.levers) for (const k of ["estAnnualSavings", "pctOfPremium", "upToPctOfPremium", "genericGuidance"]) expect(l).not.toHaveProperty(k);
    expect(by.bundling.quantification).toBe("not quantified; get like-for-like quotes");
    expect(by.mitigation.action).toMatch(/Florida/);
    for (const l of r.levers) expect(l.source).toMatch(/^https?:\/\//);
  });
});

describe("CHECK-COST-CUT", () => {
  it("rankActions: midpoint desc, nulls last", () => {
    const a = (id: string, mid: number | null) => ({ id, category: "insurance" as const, action: id, why: "", annualTaxSensitivity: mid === null ? null : { low: mid, mid, high: mid }, effort: "", deadlineOrTiming: "", sources: [], caveats: [] });
    expect(rankActions([a("n", null), a("s", 10), a("b", 50)]).map((x) => x.id)).toEqual(["b", "s", "n"]);
    expect(sumRanges([null, null])).toBeNull();
  });
  it("golden: tax + insurance ranges, totals add sourced ranges only, ranked, missing inputs listed", async () => {
    const o = await landlordCostCut({ zip: "33602", assessedValue: 330000, noticeMarketValue: 330000, marketValue: 300000, currentPremium: 3000, dwellingCoverage: 300000 }, { appeal: { appeal: null } });
    const r = o.result as any;
    const ids = r.actions.map((a: any) => a.id);
    const tax = r.actions.find((a: any) => a.id === "assessment-appeal");
    expect(tax.annualTaxSensitivity.mid).toBeCloseTo(G.tax["33602"].savingsMid, 1);
    const bund = r.actions.find((a: any) => a.id === "bundling");
    // rc.1: generic insurance guidance is NOT dollarized in the cost-cut output
    expect(bund.annualTaxSensitivity).toBeNull();
    expect(bund.quantification).toBe("not quantified; get like-for-like quotes");
    expect(bund).not.toHaveProperty("genericGuidance"); // rc.2: no percent-of-premium figure either
    // ranked by midpoint: protective-devices (375) > assessment appeal (236.4) > bundling (300)? computed below from the golden numbers
    const mids = r.actions.map((a: any) => a.annualTaxSensitivity?.mid ?? null);
    const firstNull = mids.indexOf(null);
    expect(mids.slice(firstNull).every((m: any) => m === null)).toBe(true);
    const nums = mids.slice(0, firstNull);
    expect(nums).toEqual([...nums].sort((x: number, y: number) => y - x));
    expect(r.totals.propertyTaxSensitivity.mid).toBeCloseTo(G.tax["33602"].savingsMid, 1);
    expect(r.totals.insurance).toBe("not quantified; get like-for-like quotes");
    expect(r.totals).not.toHaveProperty("combined"); // no tax + insurance sum
    expect(JSON.stringify(r)).not.toMatch(/estAnnualSavings/);
    for (const a of r.actions) {
      expect(a).toHaveProperty("why");
      expect(a).toHaveProperty("effort");
      expect(a).toHaveProperty("deadlineOrTiming");
      expect(Array.isArray(a.sources)).toBe(true);
      expect(Array.isArray(a.caveats)).toBe(true);
    }
    expect(ids).toContain("shop-agent");
    expect(r.missingInputs.map((m: any) => m.input)).toEqual(expect.arrayContaining(["deductible", "roofAge"]));
    expect(o.disclaimer).toBeTruthy();
    expect(o.assumptions.length).toBeGreaterThan(0);
  });
  it("nothing given -> no invented numbers, everything listed as missing", async () => {
    const o = await landlordCostCut({}, { appeal: { appeal: null } });
    const r = o.result as any;
    expect(r.totals).not.toHaveProperty("combined");
    expect(r.totals.propertyTaxSensitivity).toBeNull();
    expect(r.actions.every((a: any) => a.annualTaxSensitivity === null)).toBe(true);
    expect(r.missingInputs.length).toBeGreaterThanOrEqual(3);
  });
});

describe("rc.1 review fixes", () => {
  const ohio = { zip: "43207", state: "OH", assessedValue: 85750, noticeMarketValue: 245000, assessmentRatio: 0.35, comps: [{ price: 205000 }, { price: 212000 }, { price: 219000 }], currentTaxBill: 3900, currentPremium: 2100, dwellingCoverage: 180000 };
  it("state filter: Columbus (OH) has no FL/AL/SC mitigation row; FL, AL and SC do", async () => {
    const ids = async (z: string, st: string) => ((await landlordCostCut({ zip: z, state: st, currentPremium: 2000 })).result as any).actions.map((a: any) => a.id);
    expect(await ids("43207", "OH")).not.toContain("mitigation");
    expect(await ids("33602", "FL")).toContain("mitigation");
    expect(await ids("35203", "AL")).toContain("mitigation");
    expect(await ids("29401", "SC")).toContain("mitigation");
  });
  it("Columbus: tax sensitivity 469.59-581.02, county deadline named, no combined total, neutral wording", async () => {
    const o = await landlordCostCut(ohio);
    const r = o.result as any;
    const tax = r.actions.find((a: any) => a.id === "assessment-appeal");
    expect(tax.annualTaxSensitivity.low).toBeCloseTo(469.59, 1);
    expect(tax.annualTaxSensitivity.high).toBeCloseTo(581.02, 1);
    expect(tax.quantification).toMatch(/annual tax sensitivity if the assumed value change were accepted, before levy and other adjustments/);
    expect(tax.deadlineOrTiming).toContain("Franklin County Board of Revision, tax year 2026: complaints accepted through March 31, 2027 (county auditor, retrieved 2026-12-01)");
    expect(tax.deadlineOrTiming).toMatch(/R\.C\. 5715\.19/);
    expect(tax.deadlineOrTiming).toContain("MSA Scout does not file, represent you, or advise on the merits.");
    expect(tax.why).toMatch(/above the median of the market evidence you supplied; a question to raise with the county/);
    const text = JSON.stringify(r);
    expect(text).not.toMatch(/combined|likely over-assessed|file an appeal|if it looks high|raise the deductible/i);
    const ded = r.actions.find((a: any) => a.id === "deductible");
    expect(ded.action).toMatch(/Deductible sensitivity: ask your agent for quotes at other deductibles/);
  });
  it("another Ohio county has no county override (state rule only)", async () => {
    const r = (await landlordCostCut({ ...ohio, zip: "44101" })).result as any;
    expect(r.actions.find((a: any) => a.id === "assessment-appeal").deadlineOrTiming).not.toMatch(/Franklin/);
  });
});

describe("rental_check national", () => {
  it("taxes missing + ZIP + price -> ACS estimate, labeled 'rentals may pay more'", async () => {
    const r = (await rentalCheck({ zip: "43206", bedrooms: 3, price: 150000, downPct: 0.25, rate: 0.07, insurance: 1500 }, { online: false })).result as any;
    const t = r.estimatedInputs.find((e: any) => e.input === "taxes");
    expect(t.value).toBeCloseTo(150000 * G.tax["43206"].rate, 0);
    expect(t.note).toMatch(/rentals .*may pay more/);
    expect(r.memo).toMatch(/Cost-cut opportunities/);
  });
});

describe("CHECK-APPEAL-SCHEMA", () => {
  const check = (f: AppealFile): string[] => {
    const bad: string[] = [];
    const https = (u: unknown) => typeof u === "string" && u.startsWith("https://");
    for (const [st, s] of Object.entries(f.states)) {
      for (const k of ["name", "appealBody", "firstStep", "deadlineRule", "assessmentCycle", "caps", "consultantLicensing", "sources", "confidence"]) if (!(k in s)) bad.push(st + ": missing " + k);
      for (const c of s.caps ?? []) if (!https(c.source)) bad.push(st + ": cap source not https");
      if (s.consultantLicensing && s.consultantLicensing.rule && !https(s.consultantLicensing.source)) bad.push(st + ": licensing source not https");
      for (const u of s.sources ?? []) if (!https(u)) bad.push(st + ": source not https");
      if ((s.appealBody || s.firstStep || s.deadlineRule) && !(s.sources ?? []).length) bad.push(st + ": facts without sources");
    }
    return bad;
  };
  it("fixture has the full schema shape (https sources)", () => expect(check(fixture)).toEqual([]));
  const real = join(process.cwd(), "data", "appeal_rules.json");
  it.skipIf(!existsSync(real))("data/appeal_rules.json validates (when present)", () => {
    expect(check(JSON.parse(readFileSync(real, "utf8")) as AppealFile)).toEqual([]);
  });
});
