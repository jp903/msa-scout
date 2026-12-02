// SPDX-License-Identifier: AGPL-3.0-only
import { DEFAULT_COC_HURDLE, DEFAULT_IRR_HURDLE } from "../core/buybox.js";
import { evaluateDeal } from "../core/deal.js";
import { breakEvenRent, dealKiller, maxOfferAtHurdle, SHOCKS } from "../core/rental.js";
import type { DealParams } from "../core/deal.js";
import { normState } from "../core/states.js";
import { resolveJurisdiction } from "../data/national.js";
import { mortgageRate30 } from "../data/fred.js";
import { resolveRate } from "./property_tax_check.js";
import { getRentBaseline, loadHudSnapshot, type FetchLike } from "../data/hud.js";
import { DEAL_DEFAULTS, analyzeDeal, analyzeDealSchema, IRR_TIMING } from "./analyze_deal.js";
import { DISCLAIMER, out, r2, r6, toDecimal, type ToolOutput } from "./common.js";
import { renderMemo, type MemoSection } from "./deal_memo.js";
import { vintageAssumptions } from "./estimate_rent.js";
import { insuranceEstimate } from "./insurance_estimate.js";
import { z } from "zod";

export const rentalCheckSchema = analyzeDealSchema.extend({
  price: z.number().positive().optional().describe("Purchase price in USD (required)"),
  taxes: z.number().min(0).optional().describe("Annual property taxes in USD. If omitted but a ZIP/state and price are given, estimated from the ACS effective rate x price and labeled (rentals may pay more)."),
  insurance: z.number().min(0).optional().describe("Annual insurance in USD. If omitted, the midpoint of the insurance_estimate benchmark (Texas band, or NAIC 2023 state average when installed) is used and labeled."),
  state: z.string().optional().describe("Two-letter state; only used to decide whether the Texas insurance benchmark applies (a Texas ZIP also works)"),
  downPct: analyzeDealSchema.shape.downPct.describe("Down payment fraction; 0.25 or '25%'. Required (no default is applied)."),
});
export type RentalCheckInput = z.input<typeof rentalCheckSchema>;

export interface MissingInput {
  input: string;
  why: string;
}
export interface EstimatedInput {
  input: string;
  value: number;
  unit: string;
  source: string;
  vintage: string;
  note: string;
}

export const BREAK_EVEN_FORMULA =
  "Break-even rent per unit per month = (taxes + insurance + HOA + annual debt service) / (units x 12 x (1 - vacancy) x (1 - management - repairs - capex)); year-1 cash flow after debt service is zero at this rent.";
export const MAX_OFFER_METHOD =
  "Max offer = highest price (to the nearest $100, found by bisection) at which BOTH year-1 cash-on-cash (total cash invested) >= the CoC hurdle AND the IRR >= the IRR hurdle (tested as NPV at the hurdle rate >= 0), with rent, taxes, insurance, HOA, rehab, rate and terms held fixed; down payment, closing costs and the loan scale with price.";

const usd = (n: number | null): string => (n === null ? "n/a" : "$" + n.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 }));
const usd0 = (n: number | null): string => (n === null ? "n/a" : "$" + Math.round(n).toLocaleString("en-US"));
const pct = (n: number | null): string => (n === null ? "n/a" : (n * 100).toFixed(2) + "%");
const pts = (n: number | null): string => (n === null ? "n/a" : (n >= 0 ? "+" : "") + (n * 100).toFixed(2) + " pts");

function incompleteMemo(title: string, missing: MissingInput[], estimated: EstimatedInput[]): string {
  const L = ["# " + title, "", "## Status", "", "Incomplete: required inputs are missing, so no comparison with return targets is given.", ""];
  L.push(...estimatedLines(missing, estimated).flatMap((l) => [l]));
  L.push("", "## Disclaimer", "", DISCLAIMER, "");
  return L.join("\n");
}

function estimatedLines(missing: MissingInput[], estimated: EstimatedInput[]): string[] {
  const L: string[] = ["## What we estimated / what's missing", ""];
  L.push("**Estimated (not supplied by you):**");
  if (!estimated.length) L.push("- Nothing was estimated.");
  for (const e of estimated) L.push("- " + e.input + ": " + e.value.toLocaleString("en-US") + " " + e.unit + " (" + e.source + ", " + e.vintage + "). " + e.note);
  L.push("", "**Missing (required):**");
  if (!missing.length) L.push("- Nothing required is missing.");
  for (const m of missing) L.push("- " + m.input + ": " + m.why);
  return L;
}

export async function rentalCheck(
  raw: RentalCheckInput,
  deps: { fetchImpl?: FetchLike; online?: boolean } = {},
): Promise<ToolOutput<Record<string, unknown>>> {
  const i = rentalCheckSchema.parse(raw);
  const missing: MissingInput[] = [];
  const estimated: EstimatedInput[] = [];
  const extraAssumptions: string[] = [];
  const extraSources: string[] = [];
  const title = "Rental Check" + (i.zip ? " (ZIP " + i.zip + ")" : "");

  if (i.price === undefined) missing.push({ input: "price", why: "purchase price in USD." });
  const jur = resolveJurisdiction(i.zip, normState(i.state));
  // Taxes: user value, else ACS effective rate x price (labeled estimate; rentals may pay more). Needs a ZIP or state and a price.
  let taxes = i.taxes;
  if (taxes === undefined && i.price !== undefined && (i.zip || jur.state)) {
    const ri = resolveRate({ assessedValue: i.price }, jur.zip, jur.countyFips, jur.state);
    if (ri.rate !== null) {
      taxes = ri.rate * i.price;
      estimated.push({
        input: "taxes", value: r2(taxes) as number, unit: "USD per year",
        source: ri.label + " x price (" + (ri.source ?? "") + ")", vintage: "ACS " + (ri.vintage ?? ""),
        note: "Owner-occupied median rate; rentals (non-homestead) may pay more. Replace with your county's actual bill; property_tax_check can estimate savings.",
      });
      if (ri.source) extraSources.push(ri.source);
    }
  }
  if (taxes === undefined) missing.push({ input: "taxes", why: "annual property taxes in USD; no zero default is applied. Give a ZIP and price to estimate from the ACS rate, or look it up on the county site." });
  if (i.downPct === undefined) missing.push({ input: "downPct", why: "down payment fraction (for example 0.25); no default is applied." });

  // Rent: user value, else HUD FY2027 SAFMR baseline from zip + bedrooms (labeled estimate).
  let rent = i.rent;
  if (rent === undefined) {
    if (i.zip && i.bedrooms !== undefined) {
      const snapshot = loadHudSnapshot();
      const r = await getRentBaseline(i.zip, i.bedrooms, { snapshot, ...deps });
      if (r.baseline) {
        rent = r.baseline.value;
        estimated.push({
          input: "rent", value: rent, unit: "USD per unit per month",
          source: "HUD " + (r.baseline.kind === "SAFMR" ? "Small Area FMR" : r.baseline.kind === "county-FMR" ? "county FMR" : "metro FMR") + " for ZIP " + i.zip + ", " + i.bedrooms + " BR (" + r.baseline.sourceUrl + ")",
          vintage: r.baseline.vintage + ", retrieved " + r.baseline.retrievedDate,
          note: "HUD baseline incl. utilities, not a market comp; replace with a rent you have verified.",
        });
        extraSources.push(r.baseline.sourceUrl);
        extraAssumptions.push(...r.notes, ...vintageAssumptions(snapshot, r.baseline.areaCode, i.bedrooms));
      } else {
        missing.push({ input: "rent", why: r.missing ?? "no HUD value found for this ZIP and bedroom count; supply rent." });
      }
    } else {
      missing.push({ input: "rent", why: "monthly rent per unit, or zip + bedrooms to use the HUD baseline." });
    }
  }

  // Rate: user value, else FRED snapshot (labeled estimate).
  let rate = toDecimal(i.rate, "rate");
  if (rate === undefined) {
    const f = await mortgageRate30();
    if (f.value === null) {
      missing.push({ input: "rate", why: "mortgage rate; the FRED snapshot was unavailable." });
    } else {
      rate = f.value;
      estimated.push({
        input: "rate", value: r6(f.value) as number, unit: "annual rate (decimal)",
        source: "FRED MORTGAGE30US 30-yr national average (" + (f.source ?? "") + ")",
        vintage: "week of " + f.asOf + ", " + f.origin + ", retrieved " + f.retrievedDate,
        note: "A national average, not a quote for an investment-property loan.",
      });
      if (f.source) extraSources.push(f.source);
    }
  }

  // Insurance: user value, else Texas benchmark band midpoint (labeled estimate).
  let insurance = i.insurance;
  if (insurance === undefined) {
    const isTx = jur.state === "TX";
    if (!isTx) {
      // National: midpoint of the NAIC 2023 DW and HO-3 band averages (restricted data; unavailable -> missing).
      const nat = i.price !== undefined && jur.state ? await insuranceEstimate({ zip: i.zip, state: jur.state, price: i.price }) : null;
      const n = nat ? ((nat.result as Record<string, any>).naic as Record<string, any>) : null; // eslint-disable-line @typescript-eslint/no-explicit-any
      const vals = n?.available ? [n.dwellingFireAvg, n.homeownersHO3Avg].filter((x: unknown): x is number => typeof x === "number") : [];
      if (nat && vals.length) {
        insurance = vals.reduce((s: number, x: number) => s + x, 0) / vals.length;
        estimated.push({
          input: "insurance", value: r2(insurance) as number, unit: "USD per year",
          source: "NAIC 2023 average premiums for " + n!.state + ", coverage band " + n!.coverageBand + " (" + nat.sources.join("; ") + ")",
          vintage: nat.meta.dataFreshness,
          note: "Midpoint of NAIC owner-occupied dwelling-fire / HO-3 averages, not a quote and not a landlord-policy price; dwelling coverage assumed at 80% of price.",
        });
        extraSources.push(...nat.sources);
      } else {
        missing.push({ input: "insurance", why: "annual insurance in USD; no benchmark is available here (needs a ZIP or state, a price, and the NAIC table installed)." });
      }
    } else if (i.price === undefined) {
      missing.push({ input: "insurance", why: "annual insurance in USD (the Texas benchmark needs a price)." });
    } else {
      const ie = await insuranceEstimate({ state: "TX", price: i.price });
      const b = (ie.result as { benchmark: { available: boolean; annualLow: number | null; annualHigh: number | null } }).benchmark;
      if (b.available && b.annualLow !== null && b.annualHigh !== null) {
        insurance = (b.annualLow + b.annualHigh) / 2;
        estimated.push({
          input: "insurance", value: r2(insurance) as number, unit: "USD per year",
          source: "insurance_estimate benchmark band $" + b.annualLow + "-$" + b.annualHigh + " (" + ie.sources.join("; ") + ")",
          vintage: ie.meta.dataFreshness,
          note: "Midpoint of a public-data benchmark band, not a quote; dwelling coverage assumed at 80% of price.",
        });
        extraSources.push(...ie.sources);
      } else {
        missing.push({ input: "insurance", why: "annual insurance in USD; no benchmark band available." });
      }
    }
  }

  if (missing.length) {
    return out(
      {
        status: "incomplete",
        buyBoxStatus: "incomplete",
        message: "Required inputs are missing, so no analysis or return-target comparison is given. Nothing was defaulted to zero.",
        missingInputs: missing,
        estimatedInputs: estimated,
        analysis: null, breakEvenRent: null, maxOfferAtHurdle: null, dealKiller: null,
        memo: incompleteMemo(title, missing, estimated),
      },
      ["Required inputs: price, rent (or zip + bedrooms), taxes, down payment fraction, and rate (a FRED estimate is allowed, labeled); insurance may be estimated for Texas."],
      extraSources,
      { dataFreshness: "No analysis run (inputs incomplete)." },
    );
  }

  const price = i.price as number;
  const analysisOut = await analyzeDeal({ ...(i as Record<string, unknown>), price, rent, rate, insurance, taxes: taxes as number, downPct: i.downPct } as never, deps);
  const a = analysisOut.result as Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any
  const dec = (v: number | string | undefined, d: number, name: string): number => toDecimal(v, name) ?? d;
  const params: DealParams = {
    price, rentPerUnit: rent as number, units: i.units, downPct: toDecimal(i.downPct, "downPct") as number, rate: rate as number,
    termYears: i.termYears, taxes: taxes as number, insurance: insurance as number, hoa: i.hoa,
    vacancy: dec(i.vacancy, DEAL_DEFAULTS.vacancy, "vacancy"), mgmt: dec(i.mgmt, DEAL_DEFAULTS.mgmt, "mgmt"),
    repairs: dec(i.repairs, DEAL_DEFAULTS.repairs, "repairs"), capex: dec(i.capex, DEAL_DEFAULTS.capex, "capex"),
    closingPct: dec(i.closingCostPct, DEAL_DEFAULTS.closingCostPct, "closingCostPct"), rehab: i.rehab,
    rentGrowth: dec(i.rentGrowth, DEAL_DEFAULTS.rentGrowth, "rentGrowth"), expenseGrowth: dec(i.expenseGrowth, DEAL_DEFAULTS.expenseGrowth, "expenseGrowth"),
    appreciation: dec(i.appreciation, DEAL_DEFAULTS.appreciation, "appreciation"), sellingPct: dec(i.sellingCostPct, DEAL_DEFAULTS.sellingCostPct, "sellingCostPct"),
    holdYears: i.holdYears,
  };
  const cocH = toDecimal(i.cocHurdle, "cocHurdle") ?? DEFAULT_COC_HURDLE;
  const irrH = toDecimal(i.irrHurdle, "irrHurdle") ?? DEFAULT_IRR_HURDLE;

  const be = breakEvenRent(params);
  const mo = maxOfferAtHurdle(params, cocH, irrH);
  const dk = dealKiller(params, i.propertyClass, cocH, irrH);

  const breakEven = {
    monthlyRentPerUnit: r2(be),
    formula: BREAK_EVEN_FORMULA,
    rentUsedPerUnit: r2(rent as number),
    rentUsedVsBreakEven: be === null ? null : r2((rent as number) - be),
  };
  const maxOffer = {
    price: mo.price,
    bindingHurdle: mo.binding,
    reason: mo.reason,
    hurdles: { cashOnCash: cocH, irr: irrH },
    label: "model output under these assumptions, not a bid, offer, or appraisal",
    askingPrice: price,
    priceMinusMaxOffer: mo.price === null ? null : r2(price - mo.price),
    method: MAX_OFFER_METHOD,
  };
  const killer = {
    shocksTested: SHOCKS.map((s) => s.label),
    base: { cashFlowYear1: r2(dk.base.cashFlowYear1), irr: r6(dk.base.irr), meetsBuyBox: dk.base.meetsBuyBox },
    shocks: dk.shocks.map((s) => ({
      id: s.id, label: s.label, cashFlowYear1: r2(s.cashFlowYear1), cashFlowYear1Change: r2(s.cashFlowYear1Change),
      irr: r6(s.irr), irrChange: r6(s.irrChange), meetsBuyBox: s.meetsBuyBox, flipsBuyBox: s.flipsBuyBox,
    })),
    mostSensitiveAssumption: dk.mostSensitiveAssumption
      ? { id: dk.mostSensitiveAssumption.id, label: dk.mostSensitiveAssumption.label, irrChange: r6(dk.mostSensitiveAssumption.irrChange) }
      : null,
    anySingleShockFlipsBuyBox: dk.anySingleShockFlipsBuyBox,
    note: "Each shock changes one assumption at a time; the others stay at their base values.",
  };

  const z = evaluateDeal({ ...params, appreciation: 0 });
  const zeroAppreciation = {
    label: "Downside scenario: 0% annual appreciation (all other inputs unchanged)",
    irr: r6(z.irr),
    equityMultiple: r6(z.equityMultiple),
    totalReturnDollars: r2(z.proj.cashFlows.reduce((t, c) => t + c, 0)),
    totalReturnNote: "Sum of all modeled cash flows over the hold (year-0 cash invested, annual cash flows, net sale proceeds); before taxes.",
    salePrice: r2(z.proj.salePrice),
    meetsBuyBox: dk.shocks.find((x) => x.id === "appreciation-0")?.meetsBuyBox ?? null,
  };
  const assumedZeroInputs = [
    ...((raw as Record<string, unknown>).rehab === undefined ? [{ input: "rehab", assumed: 0, note: "assumed $0, not verified" }] : []),
    ...((raw as Record<string, unknown>).hoa === undefined ? [{ input: "hoa", assumed: 0, note: "assumed $0, not verified" }] : []),
  ];
  const monthlyCashFlowYear1 = r2(a.cashFlowYear1 / 12);
  const assumptions = [
    ...analysisOut.assumptions,
    ...extraAssumptions,
    ...estimated.map((e) => "Estimated input: " + e.input + " = " + e.value.toLocaleString("en-US") + " " + e.unit + " (" + e.source + "; " + e.vintage + "). " + e.note),
    BREAK_EVEN_FORMULA,
    MAX_OFFER_METHOD,
    "Max-offer IRR test: IRR >= hurdle is evaluated as NPV at the hurdle rate >= 0 (same answer as comparing the IRR when cash flows change sign once; it stays defined at very low prices).",
    "Deal-killer shocks (one at a time): " + SHOCKS.map((s) => s.label).join("; ") + ".",
    "HOA and rehab are assumed $0, not verified, unless supplied.",
    "DSCR here is after the CapEx reserve and is a model figure, not a lender DSCR; dscrBeforeReserve is also given.",
  ];

  const sections: MemoSection[] = [
    {
      title: "Break-even rent",
      lines: [
        "- Current year-1 cash flow after debt service: " + usd0(a.cashFlowYear1) + " per year (" + usd0(monthlyCashFlowYear1) + " per month).",
        "- Break-even rent (year-1 cash flow after debt service = 0): " + usd(r2(be)) + " per unit per month; rent used: " + usd(rent as number) + ".",
        "- DSCR after CapEx reserve (model, not a lender DSCR): " + a.dscr.toFixed(2) + "x; before the reserve: " + a.dscrBeforeReserve.toFixed(2) + "x.",
        "- Formula: " + BREAK_EVEN_FORMULA,
      ],
    },
    {
      title: "Downside: 0% appreciation",
      lines: [
        "- With 0% annual appreciation (other inputs unchanged): IRR " + pct(z.irr) + ", equity multiple " + (z.equityMultiple === null ? "n/a" : z.equityMultiple.toFixed(2) + "x") + ", total modeled return " + usd0(zeroAppreciation.totalReturnDollars) + " over the hold, before taxes.",
      ],
    },
    {
      title: "Most sensitive assumption",
      lines: [
        dk.mostSensitiveAssumption
          ? "The single change with the largest negative effect on IRR is \"" + dk.mostSensitiveAssumption.label + "\" (" + pts(dk.mostSensitiveAssumption.irrChange) + ")."
          : "No tested single change lowered the IRR.",
        "Any single change moves the result across an illustrative return target: " + (dk.anySingleShockFlipsBuyBox ? "yes" : "no") + ".",
        "",
        "| Shock | Year-1 cash flow | Change | IRR | IRR change | Compared with return targets |",
        "|---|---|---|---|---|---|",
        ...dk.shocks.map((s) => "| " + s.label + " | " + usd(s.cashFlowYear1) + " | " + usd(s.cashFlowYear1Change) + " | " + pct(s.irr) + " | " + pts(s.irrChange) + " | " + (s.meetsBuyBox ? "at or above both" : "below at least one") + " |"),
      ],
    },
    { title: "What we estimated / what's missing", lines: estimatedLines(missing, estimated).slice(2) },
    {
      title: "Cost-cut opportunities",
      lines: [
        "Property tax and insurance are the two biggest costs you can influence. Run `landlord_cost_cut` (or `property_tax_check` and `insurance_estimate`) with your tax notice and current premium to see sourced savings ranges and what to ask.",
        "Taxes used: " + usd0(taxes as number) + (i.taxes === undefined ? " (estimate; rentals may pay more)" : "") + "; insurance used: " + usd0(insurance as number) + (i.insurance === undefined ? " (estimate)" : "") + ".",
      ],
    },
    {
      title: "Hypothetical: purchase-price analysis",
      lines: [
        "- Highest price at which both illustrative return targets are met (CoC " + pct(cocH) + ", IRR " + pct(irrH) + "): " + (mo.price === null ? "none. " + mo.reason : usd0(mo.price) + " (binding hurdle: " + (mo.binding === "irr" ? "IRR" : mo.binding === "cashOnCash" ? "cash-on-cash" : "both") + "); price entered " + usd0(price) + ".") + " This is a model output under these assumptions, not a bid, offer, or appraisal.",
        "- Method: " + MAX_OFFER_METHOD,
      ],
    },
  ];
  const memo = renderMemo(analysisOut as unknown as Record<string, unknown>, { title, sections });

  return out(
    {
      status: "complete",
      buyBoxStatus: a.buyBox.meetsBuyBox ? "meets" : "does not meet", // machine-readable only; read returnTargetComparison for text
      returnTargetComparison: a.buyBox.summary,
      analysis: a,
      breakEvenRent: breakEven,
      maxOfferAtHurdle: maxOffer,
      monthlyCashFlowYear1,
      zeroAppreciation,
      assumedZeroInputs,
      dealKiller: killer,
      missingInputs: missing,
      estimatedInputs: estimated,
      memo: memo.markdown,
    },
    [...new Set([...assumptions, IRR_TIMING])],
    [...analysisOut.sources, ...extraSources],
    { dataFreshness: analysisOut.meta.dataFreshness, handoffs: analysisOut.meta.handoffs },
  );
}
