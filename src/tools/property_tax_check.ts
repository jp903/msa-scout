// SPDX-License-Identifier: AGPL-3.0-only
import { z } from "zod";
import { assess, marketFromComps, POSSIBLE_PCT, LIKELY_PCT, type AssessResult, type Range3 } from "../core/proptax.js";
import { feeTable, type ProtestFirm } from "../core/protest.js";
import { normState, STATES } from "../core/states.js";
import { loadAcs, loadAcsZcta, loadAppealRules, resolveJurisdiction, type AppealFile } from "../data/national.js";
import { readData } from "../data/store.js";
import { out, pctInput, r2, r6, rng, toDecimal, type ToolOutput } from "./common.js";

export const LICENSING_NOTE =
  "Property-tax consultant licensing varies by state (for example Texas Occupations Code ch. 1152). Check your state's rules before hiring anyone.";
export const CONFIRM_NOTE = "Confirm deadlines and procedure on your official assessment notice and your county assessor's site.";
export const ACS_LABEL = "owner-occupied median; rentals may pay more";

export const propertyTaxSchema = z.object({
  zip: z.string().regex(/^\d{5}$/).optional().describe("5-digit ZIP of the property"),
  state: z.string().optional().describe("Two-letter state (used when no ZIP)"),
  county: z.string().optional().describe("County name or 5-digit FIPS (optional; ZIP is enough)"),
  assessedValue: z.number().positive().describe("The taxable ASSESSED value on your notice, in USD (in many states a fraction of market, e.g. Ohio 35%, Georgia 40%). If the owner says 'the county has it at $X' and X is the market/appraised value, put X in noticeMarketValue instead."),
  noticeMarketValue: z.number().positive().optional().describe("The market / appraised / just / full cash value shown on your notice or county auditor/assessor website — use this when the owner says 'the county has it at $X'"),
  assessmentRatio: z.number().positive().max(1.5).optional().describe("Assessed value as a share of market value in your jurisdiction (1 = 100%)"),
  marketValue: z.number().positive().optional().describe("Your own market-value estimate"),
  comps: z.array(z.object({ price: z.number().positive(), sqft: z.number().positive().optional(), note: z.string().optional() })).optional().describe("Comparable sales you chose; the median price is used"),
  currentTaxBill: z.number().positive().optional().describe("Your latest annual tax bill in USD"),
  taxRate: pctInput.optional().describe("Your total tax rate on assessed value, e.g. 0.022 or '2.2%'"),
  homestead: z.boolean().default(false).describe("True only if the property gets a homestead exemption (default false for rentals)"),
  noticeDate: z.string().optional().describe("Date your notice was issued/delivered (YYYY-MM-DD); echoed, not used to compute a deadline"),
});
export type PropertyTaxInput = z.input<typeof propertyTaxSchema>;

interface RateInfo {
  rate: number | null;
  basis: "assessed" | "market" | null;
  level: "user-rate" | "bill-derived" | "zcta" | "county" | "state" | "none";
  label: string;
  vintage: string | null;
  source: string | null;
}

export function resolveRate(
  i: { taxRate?: number; currentTaxBill?: number; assessedValue: number },
  zip: string | null, countyFips: string | null, state: string | null,
): RateInfo {
  if (i.taxRate !== undefined) return { rate: i.taxRate, basis: "assessed", level: "user-rate", label: "your own total tax rate on assessed value", vintage: null, source: null };
  if (i.currentTaxBill !== undefined) {
    return { rate: i.currentTaxBill / i.assessedValue, basis: "assessed", level: "bill-derived", label: "your tax bill / assessed value", vintage: null, source: null };
  }
  const acs = loadAcs();
  const z = zip ? loadAcsZcta().zcta[zip] : undefined;
  if (z) return { rate: z[2], basis: "market", level: "zcta", label: "ACS ZIP-area effective rate (" + ACS_LABEL + ")", vintage: acs.vintage, source: acs.sourceUrl };
  const c = countyFips ? acs.counties[countyFips] : undefined;
  if (c) return { rate: c.effectiveRate, basis: "market", level: "county", label: "ACS county effective rate, " + c.name + " (" + ACS_LABEL + ")", vintage: acs.vintage, source: acs.sourceUrl };
  const fips2 = state ? STATES[state]?.[1] : undefined;
  const s = fips2 ? acs.states[fips2] : undefined;
  if (s) return { rate: s.effectiveRate, basis: "market", level: "state", label: "ACS state effective rate, " + s.name + " (" + ACS_LABEL + ")", vintage: acs.vintage, source: acs.sourceUrl };
  return { rate: null, basis: null, level: "none", label: "no rate available (give a ZIP, state, taxRate or currentTaxBill)", vintage: null, source: null };
}

export interface PropertyTaxDeps { appeal?: AppealFile | null; firms?: ProtestFirm[] }

export async function propertyTaxCheck(raw: PropertyTaxInput, deps: PropertyTaxDeps = {}): Promise<ToolOutput<Record<string, unknown>>> {
  const i = propertyTaxSchema.parse(raw);
  const stateIn = normState(i.state);
  const countyFips = i.county && /^\d{5}$/.test(i.county) ? i.county : undefined;
  const j = resolveJurisdiction(i.zip, stateIn, countyFips);
  const userRate = i.taxRate === undefined ? undefined : (toDecimal(i.taxRate, "taxRate") as number);
  const rateInfo = resolveRate({ taxRate: userRate, currentTaxBill: i.currentTaxBill, assessedValue: i.assessedValue }, j.zip, j.countyFips, j.state);

  const market: Range3 | null = i.marketValue !== undefined
    ? { low: i.marketValue, mid: i.marketValue, high: i.marketValue }
    : i.comps?.length ? marketFromComps(i.comps) : null;
  const a: AssessResult = assess({
    assessedValue: i.assessedValue, noticeMarketValue: i.noticeMarketValue, assessmentRatio: i.assessmentRatio,
    market, rate: rateInfo.rate, rateBasis: rateInfo.basis,
  });

  // Conditional result: basis unknown but market evidence given. Treats assessedValue as the notice's market value, clearly labeled, never confirmed.
  let conditionalResult: Record<string, unknown> | null = null;
  if (a.status === "basis_unknown" && market) {
    const c = assess({ assessedValue: i.assessedValue, noticeMarketValue: i.assessedValue, market, rate: rateInfo.rate, rateBasis: rateInfo.basis });
    if (c.status === "ok") {
      const v = "$" + Math.round(i.assessedValue).toLocaleString("en-US");
      conditionalResult = {
        confirmed: false,
        label: "IF " + v + " is the market value on your notice (not a fraction-of-market assessed value): these results use that assumption and are NOT confirmed.",
        ask: "Please confirm whether " + v + " is the market / appraised value on the notice or the taxable assessed value; if it is the assessed value, give noticeMarketValue or assessmentRatio.",
        overAssessedPct: c.overAssessedPct ? { low: r6(c.overAssessedPct.low), mid: r6(c.overAssessedPct.mid), high: r6(c.overAssessedPct.high) } : null,
        flag: c.flag,
        gapLevel: c.gapLevel,
        marketValueReduction: rng(c.marketReduction),
        estimatedAnnualSavings: rng(c.savings),
      };
    }
  }

  const missing: string[] = [];
  if (a.missing) missing.push(a.missing);
  if (rateInfo.rate === null) missing.push("No tax rate: give a ZIP or state, your tax bill (currentTaxBill) or your rate (taxRate).");

  // Appeal rules
  const rules = deps.appeal !== undefined ? deps.appeal : loadAppealRules();
  const rule = j.state ? rules?.states?.[j.state] ?? null : null;
  const appealRules = rule
    ? { state: j.state, ...rule }
    : null;
  const appealNote = rule ? null : "No appeal-rule data for " + (j.state ?? "this location") + " in MSA Scout yet: confirm on your county assessor site.";

  // Fees: DIY $0 always. Texas firms from data/protest_firms.json; nationally the contingency range is null (no two public sources cited).
  let firms: unknown[] | null = null;
  if (j.state === "TX" && a.savings && a.assessedReduction) {
    const list = deps.firms ?? readData<ProtestFirm[]>("protest_firms.json");
    const vr = a.assessedReduction;
    const rate = vr.mid > 0 ? a.savings.mid / vr.mid : 0;
    firms = feeTable(list, { valueReduction: vr, taxRate: rate, actualBillSavings: a.savings, homestead: i.homestead, over65: false })
      .map((r) => ({ ...r, fee: rng(r.fee), netAfterFee: rng(r.netAfterFee) }));
  }
  const fees = {
    diy: { fee: 0, note: "Doing it yourself costs $0 in fees; it takes your time and evidence." },
    firms,
    typicalContingencyRange: null,
    note: j.state === "TX"
      ? "Texas firm fees come from each firm's published terms in data/protest_firms.json (alphabetical, not a ranking; see each row's source and as-of date)."
      : "No typical contingency-fee range is shown: it is not yet backed by at least two public sources. Ask any firm for its written fee terms; DIY is always an option.",
    ordering: "alphabetical; not a ranking",
  };

  const acs = loadAcs();
  const assumptions = [
    "Gap levels are labeled assumptions, not legal standards: a market gap of " + POSSIBLE_PCT * 100 + "% or more and of " + LIKELY_PCT * 100 + "% or more are reported as neutral gap statements. The gap = value on the notice (market basis) / the median of the market evidence you supplied - 1. A gap is a question to raise with the county, not a conclusion about the merits.",
    "Many states assess at a fraction of market value. This tool compares market to market: it needs the market value on your notice (noticeMarketValue) or the assessment ratio; otherwise the check is 'basis_unknown'.",
    rateInfo.basis === "market"
      ? "Rate: " + rateInfo.label + ", " + (rateInfo.vintage ?? "") + ". It is a ratio of medians (median taxes / median home value) on MARKET value, so savings = market-value reduction x rate. ACS rates are for owner-occupied homes and include homestead exemptions and caps; a rental (non-homestead) may pay more, so this can understate your rate."
      : rateInfo.rate !== null ? "Rate: " + rateInfo.label + " (" + r6(rateInfo.rate) + "), applied to the reduction in ASSESSED value." : "No rate was available.",
    "Savings range (low / mid / high) = value reduction x rate, before caps, exemptions, circuit breakers or phase-ins, which can make the real change smaller. 'low' uses the highest market value in your range, 'high' the lowest.",
    "Savings are one-year estimates. No outcome is promised; this does not predict what an appeal board will decide.",
    LICENSING_NOTE, CONFIRM_NOTE,
  ];
  if (i.homestead) assumptions.push("Homestead flag set: homestead exemptions and assessment caps may already limit your taxable value, so actual savings can be $0 or less than shown.");
  else assumptions.push("Homestead flag is false (rental default). Assessment caps for non-homestead property differ by state; see appealRules.caps when available.");
  if (i.noticeDate) assumptions.push("Notice date " + i.noticeDate + " is echoed only; the filing deadline is whatever your notice and state rule say. Do not rely on a computed date.");

  const sources = [rateInfo.source, ...(rule?.sources ?? [])].filter((s): s is string => Boolean(s));
  return out(
    {
      jurisdiction: { zip: j.zip, state: j.state, countyFips: j.countyFips, county: j.countyName },
      effectiveRate: {
        rate: rateInfo.rate === null ? null : r6(rateInfo.rate), basis: rateInfo.basis, level: rateInfo.level,
        label: rateInfo.label, vintage: rateInfo.vintage, source: rateInfo.source,
        caveat: rateInfo.basis === "market" ? "ACS " + ACS_LABEL + "; includes homestead exemptions/caps, which rentals usually do not get." : null,
      },
      assessment: {
        status: a.status, assessedValue: r2(i.assessedValue), noticeMarketValue: a.noticeMarketValue === null ? null : r2(a.noticeMarketValue),
        assessmentRatioUsed: a.ratioUsed === null ? null : r6(a.ratioUsed),
        marketValueUsed: market ? rng(market) : null,
        overAssessedPct: a.overAssessedPct ? { low: r6(a.overAssessedPct.low), mid: r6(a.overAssessedPct.mid), high: r6(a.overAssessedPct.high) } : null,
        flag: a.flag, gapLevel: a.gapLevel, flagThresholds: { moderate: POSSIBLE_PCT, large: LIKELY_PCT, note: "labeled assumptions, not legal standards" },
        marketValueReduction: rng(a.marketReduction), assessedValueReduction: rng(a.assessedReduction),
      },
      estimatedAnnualSavings: rng(a.savings),
      conditionalResult,
      homestead: i.homestead,
      noticeDate: i.noticeDate ?? null,
      fees,
      appealRules,
      appealRulesNote: appealNote,
      consultantLicensing: LICENSING_NOTE,
      confirm: CONFIRM_NOTE,
      acsRatesForReference: { state: j.state ? acs.states[STATES[j.state]?.[1] ?? ""]?.effectiveRate ?? null : null },
      missing: missing.length ? missing : null,
    },
    assumptions,
    sources,
    { dataFreshness: "ACS " + acs.vintage + " (retrieved " + acs.retrievedDate + "); zip-to-county Census 2020; appeal rules " + (rules ? "from data/appeal_rules.json" : "not loaded") + "." },
  );
}
