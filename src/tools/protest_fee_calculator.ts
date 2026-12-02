// SPDX-License-Identifier: AGPL-3.0-only
import { z } from "zod";
import { feeTable, type ProtestFirm, type Range3 } from "../core/protest.js";
import { readData } from "../data/store.js";
import { PROTEST_DISCLOSURE, protestFirmsHandoff } from "../monetization/handoffs.js";
import { out, pctInput, r6, rng, toDecimal, type ToolOutput } from "./common.js";

const range3 = z.object({ low: z.number().min(0), mid: z.number().min(0), high: z.number().min(0) });

export const protestFeeCalculatorSchema = z.object({
  valueReduction: range3.describe("Hypothetical appraised-value reduction in USD (low, mid, high); tax_protest_check returns this as valueReduction"),
  taxRate: pctInput.describe("Prior-year total tax rate, e.g. 0.022 or '2.2%'"),
  actualBillSavings: range3.optional().describe("Hypothetical yearly tax-bill savings (low, mid, high) after exemptions/caps. Defaults to valueReduction x taxRate."),
  homestead: z.boolean().default(false),
  over65: z.boolean().default(false).describe("Owner is 65 or older (changes one firm's published rate)"),
});
export type ProtestFeeCalculatorInput = z.input<typeof protestFeeCalculatorSchema>;

export const REGULATORY_NOTE =
  "Texas property tax consulting is regulated (Texas Occupations Code ch. 1152, administered by TDLR). MSA Scout is not a registered property tax consultant and does not represent owners; this tool only does fee arithmetic from published terms.";

export async function protestFeeCalculator(raw: ProtestFeeCalculatorInput, firms?: ProtestFirm[]): Promise<ToolOutput<Record<string, unknown>>> {
  const i = protestFeeCalculatorSchema.parse(raw);
  const list = firms ?? readData<ProtestFirm[]>("protest_firms.json");
  const rate = toDecimal(i.taxRate, "taxRate") as number;
  const vr = i.valueReduction as Range3;
  const defaulted = i.actualBillSavings === undefined;
  const actual = (i.actualBillSavings as Range3 | undefined) ?? { low: vr.low * rate, mid: vr.mid * rate, high: vr.high * rate };
  const rows = feeTable(list, { valueReduction: vr, taxRate: rate, actualBillSavings: actual, homestead: i.homestead, over65: i.over65 });

  const assumptions = [
    "Hypothetical arithmetic: every row uses the same savings inputs you entered. Net after fee = hypothetical bill savings minus the fee computed from each firm's published terms (data/protest_firms.json). Fee terms may be out of date; each row shows its source and as-of date, so confirm with the firm.",
    defaulted
      ? "Bill savings defaulted to value reduction x tax rate (no exemption or cap modeled). Enter actualBillSavings if your bill would fall by less (for example a homestead)."
      : "Bill savings are the figures you supplied.",
    "Rows are in alphabetical order by name. The order is not a ranking, and no firm is preferred; doing it yourself is always listed.",
    "Each row discloses its fee rule, fee basis and any minimum fee. Firms whose fee is not published show 'fee not published' and no computed fee.",
    "Savings are for the first year only; some firms' terms renew yearly.",
    "MSA Scout has no referral agreement with any firm listed; referralSeam is null for every row.",
  ];
  const sources = list.map((f) => f.sourceUrl).filter((s): s is string => Boolean(s));
  const dates = list.map((f) => f.retrievedDate).filter((d): d is string => Boolean(d)).sort();
  return out(
    {
      ordering: "alphabetical by name; not a ranking",
      hypotheticalSavings: { valueReduction: rng(vr), taxRate: r6(rate), actualBillSavings: rng(actual), homestead: i.homestead, over65: i.over65 },
      rows: rows.map((r) => ({ ...r, fee: rng(r.fee), netAfterFee: rng(r.netAfterFee) })),
      regulatoryNote: REGULATORY_NOTE,
      disclosure: PROTEST_DISCLOSURE,
      missing: rows.some((r) => r.feeStatus === "fee not published") ? "Some firms do not publish a fee; no fee is computed for them." : null,
    },
    assumptions,
    sources,
    {
      dataFreshness: "Firm fee terms as of " + (dates[dates.length - 1] ?? "unknown") + ", from each firm's published terms (see sourceUrl and asOf per row).",
      handoffs: [protestFirmsHandoff(list)],
    },
  );
}
