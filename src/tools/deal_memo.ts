// SPDX-License-Identifier: AGPL-3.0-only
import { z } from "zod";
import { analyzeDeal } from "./analyze_deal.js";
import { DISCLAIMER, out, type ToolOutput } from "./common.js";

const anyObj = z.record(z.string(), z.unknown());
export const dealMemoSchema = z.object({
  deal: anyObj.describe("Either the raw deal inputs (same fields as analyze_deal: price, rent, taxes, insurance, ...) or the output of analyze_deal. The tool detects which."),
  market: anyObj.optional(),
  rent: anyObj.optional(),
  insurance: anyObj.optional(),
  tax: anyObj.optional(),
  title: z.string().optional(),
});
export type DealMemoInput = z.input<typeof dealMemoSchema>;

type Obj = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any
const unwrap = (o: Obj | undefined): Obj | undefined => (o && o.result ? (o.result as Obj) : o);
const money = (n: unknown): string => (typeof n === "number" ? "$" + n.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 }) : "n/a");
const pct = (n: unknown): string => (typeof n === "number" ? (n * 100).toFixed(2) + "%" : "n/a");

export interface MemoSection {
  title: string;
  lines: string[];
}

export interface MemoExtras {
  title?: string;
  market?: Obj;
  rent?: Obj;
  insurance?: Obj;
  tax?: Obj;
  /** Extra Markdown sections placed after the projection and before Assumptions. */
  sections?: MemoSection[];
}

/** Detect raw deal inputs vs an analyze_deal output (full output or its `result`); raw inputs are analyzed first. */
export async function resolveDeal(deal: Obj): Promise<Obj> {
  if (deal.result && typeof deal.result === "object" && (deal.result as Obj).noi !== undefined) return deal; // full output
  if (deal.noi !== undefined && deal.inputs && deal.buyBox) return { result: deal, assumptions: [], sources: [] }; // bare result
  if (typeof deal.price === "number" || typeof deal.price === "string") return (await analyzeDeal(deal as never)) as unknown as Obj; // raw inputs
  throw new Error("deal must be raw deal inputs (with a price) or an analyze_deal output");
}

/** Render the memo from a resolved analyze_deal output. */
export function renderMemo(analysis: Obj, x: MemoExtras = {}): { markdown: string; assumptions: string[]; sources: string[] } {
  const deal = unwrap(analysis) as Obj;
  const assumptions: string[] = [...(analysis.assumptions ?? [])];
  const sources: string[] = [...(analysis.sources ?? [])];
  const L: string[] = [];
  L.push("# " + (x.title ?? "Deal memo"), "");
  L.push("## Summary", "");
  L.push("- Price: " + money(deal.inputs.price) + " | Class " + deal.inputs.propertyClass + " | Units: " + deal.inputs.units);
  L.push("- NOI (year 1): " + money(deal.noi) + " | Cap rate: " + pct(deal.capRate));
  L.push("- Year-1 cash-on-cash (total cash invested): " + pct(deal.cashOnCash) + " | Year-1 cash-on-cash (down payment only): " + pct(deal.cashOnCashDownPaymentOnly) + " | DSCR after CapEx reserve (model, not a lender DSCR): " + (deal.dscr ?? "n/a") + (deal.dscrBeforeReserve !== undefined ? " | DSCR before reserve: " + deal.dscrBeforeReserve : ""));
  L.push("- " + deal.inputs.holdYears + "-yr levered IRR: " + pct(deal.irr) + " | Equity multiple: " + (deal.equityMultiple ?? "n/a"));
  L.push("- Return targets: " + deal.buyBox.summary, "");
  L.push("## Illustrative return targets", "", "| Measure | Value | Illustrative target | Compared with target |", "|---|---|---|---|");
  for (const t of deal.buyBox.tests) L.push("| " + t.test + " | " + pct(t.value) + " | " + pct(t.threshold) + " | " + (t.pass === null ? "n/a" : t.pass ? "at or above" : "below") + " |");
  const f = deal.buyBox.capRateFrame;
  L.push("", "Going-in cap rate " + pct(f.goingInCap) + " is " + f.position + " the class " + f.propertyClass + " frame of " + pct(f.frame) + ".", "");
  L.push("## Year 1 income and expenses", "");
  L.push("- Gross potential rent: " + money(deal.income.grossPotentialRent), "- Vacancy: " + money(deal.income.vacancy), "- Effective gross income: " + money(deal.income.effectiveGrossIncome));
  for (const [k, v] of Object.entries(deal.operatingExpenses)) L.push("- " + k + ": " + money(v));
  L.push("- Annual debt service: " + money(deal.financing.annualDebtService), "- Cash flow after debt service: " + money(deal.cashFlowYear1), "");
  L.push("## Projection", "", "| Year | NOI | Debt service | Cash flow | Loan balance |", "|---|---|---|---|---|");
  for (const r of deal.projection) L.push("| " + r.year + " | " + money(r.noi) + " | " + money(r.debtService) + " | " + money(r.cashFlow) + " | " + money(r.loanBalanceEnd) + " |");
  L.push("", "Sale in year " + deal.sale.year + ": price " + money(deal.sale.salePrice) + ", net proceeds after costs and loan payoff " + money(deal.sale.netProceeds) + ".", "");
  for (const s of x.sections ?? []) L.push("## " + s.title, "", ...s.lines, "");
  const extra = (title: string, o: Obj | undefined): void => {
    const u = unwrap(o);
    if (!u) return;
    L.push("## " + title, "", "```json", JSON.stringify(u, null, 2), "```", "");
    assumptions.push(...(o?.assumptions ?? []));
    sources.push(...(o?.sources ?? []));
  };
  extra("Market", x.market);
  extra("Rent baseline", x.rent);
  extra("Insurance estimate (not a quote)", x.insurance);
  extra("Property tax protest estimate", x.tax);
  const uniq = [...new Set(assumptions)];
  const uniqSources = [...new Set(sources)];
  L.push("## Assumptions", "", ...uniq.map((a) => "- " + a), "");
  if (uniqSources.length) L.push("## Sources", "", ...uniqSources.map((s) => "- " + s), "");
  L.push("## Disclaimer", "", DISCLAIMER, "");
  return { markdown: L.join("\n"), assumptions: uniq, sources: uniqSources };
}

export async function dealMemo(raw: DealMemoInput): Promise<ToolOutput<Record<string, unknown>>> {
  const i = dealMemoSchema.parse(raw);
  const analysis = await resolveDeal(i.deal as Obj);
  const m = renderMemo(analysis, { title: i.title, market: i.market as Obj, rent: i.rent as Obj, insurance: i.insurance as Obj, tax: i.tax as Obj });
  return out(
    { markdown: m.markdown, pdf: "PDF not generated (no dependency added); use any Markdown-to-PDF tool on the markdown." },
    m.assumptions,
    m.sources,
    { dataFreshness: "Reflects the analysis you passed in (or ran from your raw inputs); no other data fetched." },
  );
}
