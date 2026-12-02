// SPDX-License-Identifier: AGPL-3.0-only
import { z } from "zod";
import { protestEstimate } from "../core/tax.js";
import { readData } from "../data/store.js";
import { protestFirmsPointer } from "../monetization/handoffs.js";
import { out, pctInput, r2, r6, rng, toDecimal, type ToolOutput } from "./common.js";

const range3 = z.object({ low: z.number().positive(), mid: z.number().positive(), high: z.number().positive() });

export const taxProtestSchema = z.object({
  assessedValue: z.number().positive().describe("Appraisal-district market value on the notice, in USD"),
  subjectSqft: z.number().positive().optional(),
  comps: z.array(z.object({
    pricePerSqft: z.number().positive().optional(),
    salePrice: z.number().positive().optional(),
    sqft: z.number().positive().optional(),
  })).optional().describe("Comparable sales YOU selected; used with subjectSqft"),
  userMarketValue: z.number().positive().optional().describe("Your own single market-value estimate"),
  marketValueRange: range3.optional().describe("Your own market-value range {low, mid, high}; takes precedence over comps"),
  taxRate: pctInput.describe("Total combined tax rate of all jurisdictions, e.g. 0.022 or '2.2%'. User input."),
  homestead: z.boolean().default(false),
  county: z.string().optional().describe("Texas county name, used only to point to the appraisal-district data source"),
});
export type TaxProtestInput = z.input<typeof taxProtestSchema>;

interface CadRow {
  county: string;
  cad: string;
  access: string;
  url: string;
  api?: string;
}

export const DEADLINE_TEXT =
  "A property-value protest is due by the later of May 15 or 30 days after the appraisal notice was delivered (Tax Code §41.44). Confirm the date on your own notice.";
export const HOMESTEAD_WARNING =
  "Homestead flag set: a homestead's taxable appraised value is generally capped at a 10% yearly increase. If the capped appraised value on your notice is already below the new market value, lowering the market value may produce $0 in savings. Compare the 'appraised value' and 'market value' lines on your notice.";
export const CIRCUIT_BREAKER_NOTE =
  "Non-homestead property: appraised-value increases are capped at 20% a year under the 'circuit breaker' (Texas Tax Code §23.231) for property valued at or under $5.32M for 2026; the provision is scheduled to expire Dec 31, 2026 unless extended. A cap can make actual bill savings smaller than the value reduction times the rate.";

export function findCad(rows: CadRow[], county: string): CadRow | null {
  const k = county.trim().toLowerCase().replace(/\s+county$/, "");
  return rows.find((r) => r.county.toLowerCase() === k) ?? null;
}

export async function taxProtestCheck(raw: TaxProtestInput, deps?: { cad?: CadRow[] }): Promise<ToolOutput<Record<string, unknown>>> {
  const i = taxProtestSchema.parse(raw);
  const rate = toDecimal(i.taxRate, "taxRate") as number;
  const e = protestEstimate({
    assessedValue: i.assessedValue, subjectSqft: i.subjectSqft, comps: i.comps,
    userMarketValue: i.userMarketValue, marketValueRange: i.marketValueRange, taxRate: rate,
  });
  const assumptions = [
    "Tax rate " + (rate * 100).toFixed(4) + "% is a user-supplied total rate of all taxing jurisdictions.",
    e.method === "comps"
      ? "Implied value range = 25th percentile / median / 75th percentile of the comp price per sq ft x subject sq ft. Comps are the owner's inputs."
      : e.method === "user-range" ? "Implied value range = the market-value range you supplied." : "Implied value = the market-value estimate you supplied.",
    "Savings range = value reduction range x total tax rate (the owner's arithmetic, before any cap or exemption). 'low' uses the highest implied market value, 'high' the lowest.",
    "This is owner-run arithmetic. It does not say whether to protest, does not predict the review board's decision, and does not represent any owner.",
  ];
  const warnings: string[] = [];
  if (i.homestead) warnings.push(HOMESTEAD_WARNING);
  else warnings.push(CIRCUIT_BREAKER_NOTE);

  let cadSource: Record<string, unknown> | null = null;
  let cadNote: string | null = null;
  if (i.county) {
    const cad = findCad(deps?.cad ?? readData<CadRow[]>("cad_sources.json"), i.county);
    if (cad) cadSource = { county: cad.county, cad: cad.cad, access: cad.access, url: cad.url, ...(cad.api ? { api: cad.api } : {}) };
    else cadNote = "No appraisal-district data source for county '" + i.county + "' in MSA Scout data yet (covered: Dallas, Tarrant, Collin, Gregg, Upshur).";
  }

  return out(
    {
      method: e.method,
      assessedValue: r2(i.assessedValue),
      homestead: i.homestead,
      impliedMarketValue: rng(e.impliedMarketValue),
      valueReduction: rng(e.overAssessment),
      taxRate: r6(rate),
      annualTaxSavings: rng(e.annualSavings),
      warnings,
      deadline: DEADLINE_TEXT,
      texasDeadlines: DEADLINE_TEXT,
      cadSource,
      cadNote,
      nextStep: "See hypothetical fee arithmetic for each firm, plus doing it yourself, with protest_fee_calculator (pass valueReduction and taxRate).",
      missing: e.missing,
    },
    assumptions,
    cadSource ? [String(cadSource.url)] : [],
    {
      dataFreshness: "Statute references as of 2026-11-30 (Texas Tax Code §§23.231, 41.44); appraisal-district sources retrieved 2026-11-30.",
      handoffs: [protestFirmsPointer()],
    },
  );
}
