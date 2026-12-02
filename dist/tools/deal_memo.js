// SPDX-License-Identifier: AGPL-3.0-only
import { z } from "zod";
import { analyzeDeal } from "./analyze_deal.js";
import { DISCLAIMER, out } from "./common.js";
const anyObj = z.record(z.string(), z.unknown());
export const dealMemoSchema = z.object({
    deal: anyObj.describe("Either the raw deal inputs (same fields as analyze_deal: price, rent, taxes, insurance, ...) or the output of analyze_deal. The tool detects which."),
    market: anyObj.optional(),
    rent: anyObj.optional(),
    insurance: anyObj.optional(),
    tax: anyObj.optional(),
    title: z.string().optional(),
});
const unwrap = (o) => (o && o.result ? o.result : o);
const money = (n) => (typeof n === "number" ? "$" + n.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 }) : "n/a");
const pct = (n) => (typeof n === "number" ? (n * 100).toFixed(2) + "%" : "n/a");
/** Detect raw deal inputs vs an analyze_deal output (full output or its `result`); raw inputs are analyzed first. */
export async function resolveDeal(deal) {
    if (deal.result && typeof deal.result === "object" && deal.result.noi !== undefined)
        return deal; // full output
    if (deal.noi !== undefined && deal.inputs && deal.buyBox)
        return { result: deal, assumptions: [], sources: [] }; // bare result
    if (typeof deal.price === "number" || typeof deal.price === "string")
        return (await analyzeDeal(deal)); // raw inputs
    throw new Error("deal must be raw deal inputs (with a price) or an analyze_deal output");
}
/** Render the memo from a resolved analyze_deal output. */
export function renderMemo(analysis, x = {}) {
    const deal = unwrap(analysis);
    const assumptions = [...(analysis.assumptions ?? [])];
    const sources = [...(analysis.sources ?? [])];
    const L = [];
    L.push("# " + (x.title ?? "Deal memo"), "");
    L.push("## Summary", "");
    L.push("- Price: " + money(deal.inputs.price) + " | Class " + deal.inputs.propertyClass + " | Units: " + deal.inputs.units);
    L.push("- NOI (year 1): " + money(deal.noi) + " | Cap rate: " + pct(deal.capRate));
    L.push("- Year-1 cash-on-cash (total cash invested): " + pct(deal.cashOnCash) + " | Year-1 cash-on-cash (down payment only): " + pct(deal.cashOnCashDownPaymentOnly) + " | DSCR after CapEx reserve (model, not a lender DSCR): " + (deal.dscr ?? "n/a") + (deal.dscrBeforeReserve !== undefined ? " | DSCR before reserve: " + deal.dscrBeforeReserve : ""));
    L.push("- " + deal.inputs.holdYears + "-yr levered IRR: " + pct(deal.irr) + " | Equity multiple: " + (deal.equityMultiple ?? "n/a"));
    L.push("- Return targets: " + deal.buyBox.summary, "");
    L.push("## Illustrative return targets", "", "| Measure | Value | Illustrative target | Compared with target |", "|---|---|---|---|");
    for (const t of deal.buyBox.tests)
        L.push("| " + t.test + " | " + pct(t.value) + " | " + pct(t.threshold) + " | " + (t.pass === null ? "n/a" : t.pass ? "at or above" : "below") + " |");
    const f = deal.buyBox.capRateFrame;
    L.push("", "Going-in cap rate " + pct(f.goingInCap) + " is " + f.position + " the class " + f.propertyClass + " frame of " + pct(f.frame) + ".", "");
    L.push("## Year 1 income and expenses", "");
    L.push("- Gross potential rent: " + money(deal.income.grossPotentialRent), "- Vacancy: " + money(deal.income.vacancy), "- Effective gross income: " + money(deal.income.effectiveGrossIncome));
    for (const [k, v] of Object.entries(deal.operatingExpenses))
        L.push("- " + k + ": " + money(v));
    L.push("- Annual debt service: " + money(deal.financing.annualDebtService), "- Cash flow after debt service: " + money(deal.cashFlowYear1), "");
    L.push("## Projection", "", "| Year | NOI | Debt service | Cash flow | Loan balance |", "|---|---|---|---|---|");
    for (const r of deal.projection)
        L.push("| " + r.year + " | " + money(r.noi) + " | " + money(r.debtService) + " | " + money(r.cashFlow) + " | " + money(r.loanBalanceEnd) + " |");
    L.push("", "Sale in year " + deal.sale.year + ": price " + money(deal.sale.salePrice) + ", net proceeds after costs and loan payoff " + money(deal.sale.netProceeds) + ".", "");
    for (const s of x.sections ?? [])
        L.push("## " + s.title, "", ...s.lines, "");
    const extra = (title, o) => {
        const u = unwrap(o);
        if (!u)
            return;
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
    if (uniqSources.length)
        L.push("## Sources", "", ...uniqSources.map((s) => "- " + s), "");
    L.push("## Disclaimer", "", DISCLAIMER, "");
    return { markdown: L.join("\n"), assumptions: uniq, sources: uniqSources };
}
export async function dealMemo(raw) {
    const i = dealMemoSchema.parse(raw);
    const analysis = await resolveDeal(i.deal);
    const m = renderMemo(analysis, { title: i.title, market: i.market, rent: i.rent, insurance: i.insurance, tax: i.tax });
    return out({ markdown: m.markdown, pdf: "PDF not generated (no dependency added); use any Markdown-to-PDF tool on the markdown." }, m.assumptions, m.sources, { dataFreshness: "Reflects the analysis you passed in (or ran from your raw inputs); no other data fetched." });
}
