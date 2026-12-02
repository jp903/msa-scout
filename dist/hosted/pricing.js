// SPDX-License-Identifier: AGPL-3.0-only
// PRICING ASSUMPTIONS (labeled assumptions, not published prices). See src/hosted/README.md.
import { PRICING_URL } from "../monetization/meta.js";
export const FREE_CALLS_PER_MONTH = 50;
export const PRO_MONTHLY_USD = 19;
export const PER_CALL_USD = { analyze: 0.05, market: 0.25, memo_pdf: 2 };
/** Which price class a tool falls into (assumption). */
export const TOOL_PRICE_CLASS = {
    analyze_deal: "analyze",
    rental_check: "analyze",
    estimate_rent: "analyze",
    insurance_estimate: "analyze",
    tax_protest_check: "analyze",
    protest_fee_calculator: "analyze",
    live_rent_comps: "market",
    score_market: "market",
    compare_zips: "market",
    deal_memo: "memo_pdf",
};
export const priceForTool = (tool) => PER_CALL_USD[TOOL_PRICE_CLASS[tool] ?? "analyze"];
export const pricingSummary = {
    assumption: true,
    currency: "USD",
    proMonthlyUsd: PRO_MONTHLY_USD,
    perCallUsd: PER_CALL_USD,
    url: PRICING_URL,
};
