// SPDX-License-Identifier: AGPL-3.0-only
import { z } from "zod";
import { rankActions, sumRanges, type CostAction, type Range3 } from "../core/costcut.js";
import { out, r2, type ToolOutput } from "./common.js";
import { CONFIRM_NOTE, LICENSING_NOTE, propertyTaxCheck, propertyTaxSchema } from "./property_tax_check.js";
import { loadAppealRules, loadCountyOverride, resolveJurisdiction } from "../data/national.js";
import { normState } from "../core/states.js";
import { insuranceEstimate, insuranceEstimateSchema, NOT_QUANTIFIED } from "./insurance_estimate.js";

export const landlordCostCutSchema = z.object({
  zip: z.string().regex(/^\d{5}$/).optional().describe("5-digit ZIP of the rental"),
  state: z.string().optional().describe("Two-letter state (when no ZIP)"),
  assessedValue: z.number().positive().optional().describe("The taxable ASSESSED value on your notice (often a fraction of market). If the owner says the county has it at $X as market/appraised value, use noticeMarketValue"),
  noticeMarketValue: propertyTaxSchema.shape.noticeMarketValue,
  assessmentRatio: propertyTaxSchema.shape.assessmentRatio,
  marketValue: propertyTaxSchema.shape.marketValue,
  comps: propertyTaxSchema.shape.comps,
  currentTaxBill: propertyTaxSchema.shape.currentTaxBill,
  taxRate: propertyTaxSchema.shape.taxRate,
  homestead: propertyTaxSchema.shape.homestead,
  noticeDate: propertyTaxSchema.shape.noticeDate,
  currentPremium: z.number().positive().optional().describe("Your current annual insurance premium in USD"),
  dwellingCoverage: z.number().positive().optional().describe("Dwelling coverage amount on the policy"),
  price: z.number().positive().optional().describe("Purchase price or value (used for coverage if dwellingCoverage is omitted)"),
  deductible: insuranceEstimateSchema.shape.deductible,
  roofAge: insuranceEstimateSchema.shape.roofAge,
  lat: insuranceEstimateSchema.shape.lat,
  lon: insuranceEstimateSchema.shape.lon,
});
export type LandlordCostCutInput = z.input<typeof landlordCostCutSchema>;

export const NO_MERITS = "MSA Scout does not file, represent you, or advise on the merits.";
function deadlineText(rules: Record<string, any> | null, cty: { deadlineText: string; statuteBackground: string } | null): string { // eslint-disable-line @typescript-eslint/no-explicit-any
  const base = rules ? "Appeal body: " + rules.appealBody + ". State rule: " + rules.deadlineRule : "Deadline unknown here.";
  if (cty) return cty.deadlineText + ". " + cty.statuteBackground + " " + NO_MERITS + " " + CONFIRM_NOTE;
  return "The county's review process and deadline: " + base + " " + NO_MERITS + " " + CONFIRM_NOTE;
}
const rangeOf = (r: { low: number | null; mid: number | null; high: number | null } | null | undefined): Range3 | null =>
  r && r.low !== null && r.mid !== null && r.high !== null ? { low: r.low, mid: r.mid, high: r.high } : null;

function sensitivity(bill: number): NonNullable<CostAction["illustrativeSensitivity"]> {
  return {
    label: "Illustrative only (bill x percent); not an estimate of any outcome; not counted in totals.",
    rows: [5, 10, 15].map((p) => ({ assessedValueReductionPct: p, billReduction: Math.round(bill * p) / 100 })),
  };
}
const sensText = (s: NonNullable<CostAction["illustrativeSensitivity"]>): string =>
  "Illustrative: each 5% / 10% / 15% reduction in assessed value would cut the bill by about " + s.rows.map((r) => "$" + r.billReduction.toLocaleString("en-US")).join(" / ") + " (bill x percent; not an estimate of any outcome; not counted in totals).";

export async function landlordCostCut(raw: LandlordCostCutInput, deps: { appeal?: Parameters<typeof propertyTaxCheck>[1] } = {}): Promise<ToolOutput<Record<string, unknown>>> {
  const i = landlordCostCutSchema.parse(raw);
  const missingInputs: { input: string; why: string }[] = [];
  const actions: CostAction[] = [];
  const sources: string[] = [];
  const assumptions: string[] = [
    "The property-tax dollar range is an annual tax sensitivity if the assumed value change were accepted, before levy and other adjustments; it is arithmetic on your inputs, not a prediction or promise.",
    "Insurance actions have no dollar range: generic public discount guidance does not validate a quote for your property and may not stack. Get like-for-like quotes.",
    "No tax-plus-insurance total is given.",
    LICENSING_NOTE, CONFIRM_NOTE,
  ];
  const jur = resolveJurisdiction(i.zip, normState(i.state));
  if (!i.zip && !i.state) missingInputs.push({ input: "zip", why: "A ZIP (or state) selects the tax rate, appeal rules, county hazard ratings and the insurance benchmark." });
  else if (!jur.state) missingInputs.push({ input: "state", why: "The ZIP or state given was not recognized, so no state's tax rates, appeal rules or insurance programs are applied. Nothing was defaulted." });

  // ---- Property tax ----
  let taxSavings: Range3 | null = null;
  let taxDetail: Record<string, unknown> | null = null;
  if (i.assessedValue !== undefined && (i.zip || i.state)) {
    const t = await propertyTaxCheck(
      {
        zip: i.zip, state: i.state, assessedValue: i.assessedValue, noticeMarketValue: i.noticeMarketValue, assessmentRatio: i.assessmentRatio,
        marketValue: i.marketValue, comps: i.comps, currentTaxBill: i.currentTaxBill, taxRate: i.taxRate, homestead: i.homestead, noticeDate: i.noticeDate,
      },
      deps.appeal ?? {},
    );
    const tr = t.result as Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any
    taxDetail = { assessment: tr.assessment, effectiveRate: tr.effectiveRate, appealRulesNote: tr.appealRulesNote, countyDeadline: loadCountyOverride((tr.jurisdiction as { countyFips: string | null }).countyFips), noticeDate: tr.noticeDate, missing: tr.missing };
    sources.push(...t.sources);
    taxSavings = rangeOf(tr.estimatedAnnualSavings);
    const gapLevel = tr.assessment.gapLevel as string | null;
    const flag = tr.assessment.flag as string | null;
    const cty = loadCountyOverride((tr.jurisdiction as { countyFips: string | null }).countyFips);
    if (cty) sources.push(...cty.sources);
    const rules = tr.appealRules as Record<string, any> | null; // eslint-disable-line @typescript-eslint/no-explicit-any
    const savingsIfFlagged = gapLevel && gapLevel !== "gap-below-5pct" ? taxSavings : null;
    actions.push({
      id: "assessment-appeal",
      category: "property-tax",
      action: "Compare the value on your notice with comparable sales and ask the county about its review process",
      why: flag
        ? "Your inputs give: " + flag + " (labeled assumption levels, not a legal standard)." + (savingsIfFlagged ? "" : " No dollar range is shown because the gap is small or the data is incomplete.")
        : "No comparison could be made yet: " + String(tr.assessment.status).replace(/_/g, " ") + ".",
      annualTaxSensitivity: savingsIfFlagged,
      quantification: savingsIfFlagged ? "annual tax sensitivity if the assumed value change were accepted, before levy and other adjustments" : undefined,
      effort: "medium",
      deadlineOrTiming: deadlineText(rules, cty),
      sources: [...(tr.effectiveRate.source ? [tr.effectiveRate.source] : []), ...((rules?.sources as string[] | undefined) ?? []), ...(cty?.sources ?? [])],
      caveats: [
        NO_MERITS,
        "ACS rates are owner-occupied medians; a rental (non-homestead) may pay more.",
        "Caps, exemptions and phase-ins can shrink the real change. " + CONFIRM_NOTE,
        LICENSING_NOTE,
      ],
    });
    for (const m of (tr.missing as string[] | null) ?? []) missingInputs.push({ input: "property tax", why: m });
    const last = actions[actions.length - 1] as CostAction;
    if (i.currentTaxBill !== undefined && !savingsIfFlagged) {
      const sens = sensitivity(i.currentTaxBill);
      last.illustrativeSensitivity = sens;
      last.why += " " + sensText(sens);
    }
    const cond = tr.conditionalResult as Record<string, any> | null; // eslint-disable-line @typescript-eslint/no-explicit-any
    if (cond) {
      last.why += " " + cond.label + " Gap under that assumption: " + cond.flag + ". " + cond.ask;
      taxDetail = { ...taxDetail, conditionalResult: cond };
    }
  } else {
    missingInputs.push({ input: "assessedValue", why: "The assessed value on your tax notice is needed to compare it with market value." });
    const jr = resolveJurisdiction(i.zip, normState(i.state));
    const rule = jr.state ? loadAppealRules()?.states?.[jr.state] ?? null : null;
    const sens = i.currentTaxBill !== undefined ? sensitivity(i.currentTaxBill) : undefined;
    if (rule?.sources) sources.push(...rule.sources);
    actions.push({
      id: "assessment-appeal", category: "property-tax",
      action: "Compare the value on your notice with comparable sales and ask the county about its review process",
      why: "Not computed: assessed value (and a ZIP or state) were not given." + (sens ? " " + sensText(sens) : ""),
      annualTaxSensitivity: null, effort: "medium",
      deadlineOrTiming: rule ? deadlineText(rule as never, null) : "Deadlines are set by your state and county: " + CONFIRM_NOTE,
      sources: rule?.sources ?? [], caveats: [LICENSING_NOTE],
      ...(sens ? { illustrativeSensitivity: sens } : {}),
    });
  }
  actions.push({
    id: "exemptions-caps-review", category: "property-tax",
    action: "Ask the assessor which exemptions, classifications or caps apply to a rental, and whether any are missing from your bill",
    why: "Exemptions and caps differ by state and by property class; a rental often gets fewer than an owner-occupied home.",
    annualTaxSensitivity: null, effort: "low", deadlineOrTiming: "Often tied to an annual application date: " + CONFIRM_NOTE,
    sources: [], caveats: ["No sourced dollar range, so none is shown."],
  });

  // ---- Insurance ----
  let insDetail: Record<string, unknown> | null = null;
  const coverageKnown = i.dwellingCoverage !== undefined || i.price !== undefined;
  if (i.zip || i.state) {
    const ins = await insuranceEstimate({
      zip: i.zip, state: i.state, dwellingCoverage: i.dwellingCoverage, price: i.price, currentPremium: i.currentPremium,
      deductible: i.deductible, roofAge: i.roofAge, lat: i.lat, lon: i.lon,
    });
    const r = ins.result as Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any
    insDetail = { naic: r.naic, hazards: r.hazards, flood: r.flood, premiumComparison: r.premiumComparison };
    sources.push(...ins.sources);
    for (const l of r.levers as Record<string, any>[]) { // eslint-disable-line @typescript-eslint/no-explicit-any
      actions.push({
        id: l.id, category: "insurance", action: l.action, why: l.why,
        annualTaxSensitivity: null, quantification: NOT_QUANTIFIED, effort: l.effort, deadlineOrTiming: l.timing,
        sources: [l.source], caveats: [...l.caveats, l.rangeNote],
      });
    }
    if (!coverageKnown) missingInputs.push({ input: "dwellingCoverage or price", why: "Optional: sharpens the NAIC benchmark (without it the state average across all coverage amounts is used — less precise)." });
    if (i.currentPremium === undefined) missingInputs.push({ input: "currentPremium", why: "Your annual premium turns the sourced percentage ranges into dollars and enables the benchmark comparison." });
    if (i.deductible === undefined) missingInputs.push({ input: "deductible", why: "Your deductible (and any separate wind/hail deductible) shows which levers apply." });
    if (i.roofAge === undefined) missingInputs.push({ input: "roofAge", why: "Roof age is a common pricing factor to raise with your agent." });
    if (i.lat === undefined || i.lon === undefined) missingInputs.push({ input: "lat/lon", why: "Optional: enables a FEMA flood-zone lookup when MSA_SCOUT_ONLINE=1." });
  } else {
    missingInputs.push({ input: "dwellingCoverage or price", why: "Sharpens the NAIC benchmark; a ZIP or state is needed first to return the insurance levers." });
  }

  const ranked = rankActions(actions);
  const taxTotal = sumRanges(ranked.filter((a) => a.category === "property-tax").map((a) => a.annualTaxSensitivity));
  const fmt = (s: { range: Range3; count: number } | null) => (s ? { low: r2(s.range.low), mid: r2(s.range.mid), high: r2(s.range.high), actionsCounted: s.count } : null);

  return out(
    {
      question: "How do I lower property taxes and insurance on my rental?",
      state: jur.state,
      actions: ranked.map((a) => ({
        ...a,
        annualTaxSensitivity: a.annualTaxSensitivity ? { low: r2(a.annualTaxSensitivity.low), mid: r2(a.annualTaxSensitivity.mid), high: r2(a.annualTaxSensitivity.high) } : null,
      })),
      totals: { propertyTaxSensitivity: fmt(taxTotal), insurance: NOT_QUANTIFIED, basis: "property-tax sensitivity only (annual tax sensitivity if the assumed value change were accepted, before levy and other adjustments); no cross-category total" },
      missingInputs,
      details: { propertyTax: taxDetail, insurance: insDetail },
      referral: null,
    },
    assumptions,
    sources,
    { dataFreshness: "ACS 5-year property-tax rates, FEMA NRI county ratings, NAIC 2023 (when installed), Triple-I/NAIC consumer guides; see sources." },
  );
}
