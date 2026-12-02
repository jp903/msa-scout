// SPDX-License-Identifier: AGPL-3.0-only
import type { ZodObject, ZodRawShape } from "zod";
import { analyzeDeal, analyzeDealSchema } from "./analyze_deal.js";
import { compareZips, compareZipsSchema } from "./compare_zips.js";
import type { ToolOutput } from "./common.js";
import { dealMemo, dealMemoSchema } from "./deal_memo.js";
import { estimateRent, estimateRentSchema } from "./estimate_rent.js";
import { insuranceEstimate, insuranceEstimateSchema } from "./insurance_estimate.js";
import { liveRentComps, liveRentCompsSchema } from "./live_rent_comps.js";
import { protestFeeCalculator, protestFeeCalculatorSchema } from "./protest_fee_calculator.js";
import { landlordCostCut, landlordCostCutSchema } from "./landlord_cost_cut.js";
import { propertyTaxCheck, propertyTaxSchema } from "./property_tax_check.js";
import { rentalCheck, rentalCheckSchema } from "./rental_check.js";
import { scoreMarketSchema, scoreMarketTool } from "./score_market.js";
import { taxProtestCheck, taxProtestSchema } from "./tax_protest_check.js";

export interface ToolDef {
  name: string;
  /** Agent-facing description: when to use (in user words) -> inputs -> what it does NOT do. */
  description: string;
  schema: ZodObject<ZodRawShape>;
  handler: (input: any) => Promise<ToolOutput>; // eslint-disable-line @typescript-eslint/no-explicit-any
  /** True if the tool can make network calls when MSA_SCOUT_ONLINE=1 (drives the MCP openWorldHint annotation). */
  usesNetworkWhenOnline: boolean;
}

export const TOOLS: ToolDef[] = [
  {
    name: "landlord_cost_cut",
    description:
      "How do I lower property taxes and insurance on my rental? Use it for 'my insurance renewal went up', 'are my property taxes too high', 'I can't sell without a loss, what can I cut', or 'should I sell my rental or hold'. " +
      "Give a ZIP plus whatever you have: tax notice assessed value, your own market value or comparable sales, tax bill, current insurance premium, dwelling coverage, deductible, roof age. " +
      "Returns ranked actions, each with why, effort, timing, sources and caveats; the property-tax line is an annual tax sensitivity if the assumed value change were accepted (before levy and other adjustments), insurance actions are not quantified without like-for-like quotes, and there is no combined total; also a list of inputs that would sharpen it. " +
      "Works in all 50 states and DC. It does not guarantee any outcome, give a quote or tell you to switch carriers or hire anyone; a dollar figure appears only for the property-tax sensitivity.",
    schema: landlordCostCutSchema as unknown as ZodObject<ZodRawShape>,
    handler: (i) => landlordCostCut(i),
    usesNetworkWhenOnline: true,
  },
  {
    name: "property_tax_check",
    description:
      "Is the value on my rental's tax notice higher than comparable sales, and what could a county review change? Use it for 'appeal my property tax' or 'is my property tax too high'. " +
      "Give a ZIP (or state), the assessed value from your notice, and your own market value or comparable sales; add your tax bill or rate if you know it, and the market value shown on the notice if your state assesses at a fraction of market. " +
      "Returns the tax rate used (your own, or the ACS owner-occupied median for the ZIP, county or state, labeled; rentals may pay more), a labeled over-assessment check, a savings range (value reduction x rate), a neutral do-it-yourself vs firm fee comparison, and that state's appeal body, first step, deadline rule and caps when loaded. " +
      "It does not predict outcomes, rank any firm or say whether to appeal. Consultant licensing varies by state; confirm deadlines on your notice.",
    schema: propertyTaxSchema as unknown as ZodObject<ZodRawShape>,
    handler: (i) => propertyTaxCheck(i),
    usesNetworkWhenOnline: false,
  },
  {
    name: "rental_check",
    description:
      "Does this rental cash-flow at my price, what rent do I need to break even, and what is the most I could pay and still reach my own return targets? Also useful for 'should I sell my rental or hold'. " +
      "One read-only call returns the full deal math (cap rate, cash-on-cash, DSCR, 10-year IRR, comparison with illustrative return targets), the break-even rent, the highest price at which both illustrative return targets are met, a stress test that changes one assumption at a time and names the most sensitive one, and a one-page Markdown memo / write-up (rental_check returns a memo too; use deal_memo for a memo of an existing analysis). " +
      "Give price, annual taxes, down payment and either rent or ZIP + bedrooms (any US ZIP). If you leave out the rate, the taxes (ZIP + price: ACS rate, rentals may pay more) or the insurance, it uses a public-data estimate and labels it; anything else that is missing is listed (and the result is marked incomplete) instead of guessed. " +
      "It is an estimate under stated assumptions, not advice, and it does not verify listing facts.",
    schema: rentalCheckSchema as unknown as ZodObject<ZodRawShape>,
    handler: (i) => rentalCheck(i),
    usesNetworkWhenOnline: true,
  },
  {
    name: "analyze_deal",
    description:
      "Does this rental property cash-flow, and what returns would it produce? " +
      "Give price, monthly rent per unit (or ZIP + bedrooms to use a HUD rent baseline), annual taxes and annual insurance; down payment, rate, vacancy, expenses, growth and hurdles are optional overrides. " +
      "Returns NOI, cap rate, year-1 cash-on-cash (on total cash invested, and on the down payment only), DSCR, a 10-year projection, levered IRR, equity multiple and a comparison with illustrative return targets (not a verdict), with every assumption listed. " +
      "For break-even rent, the most you could pay and a stress test, use rental_check. It does not verify listing facts or say whether to buy.",
    schema: analyzeDealSchema as unknown as ZodObject<ZodRawShape>,
    handler: analyzeDeal,
    usesNetworkWhenOnline: true,
  },
  {
    name: "score_market",
    description:
      "How do the rental-market fundamentals look for this ZIP or metro? " +
      "Give a ZIP and/or metro ('dfw' gets BLS unemployment filled in automatically) plus any component values you have: rent-to-price, unemployment, job, population and income growth, rent burden. " +
      "Returns a 0-100 score from transparent weighted components; components you did not supply are listed as missing and the weights are re-normalized. " +
      "It does not forecast prices or rents and does not look up components it cannot source.",
    schema: scoreMarketSchema as unknown as ZodObject<ZodRawShape>,
    handler: scoreMarketTool,
    usesNetworkWhenOnline: true,
  },
  {
    name: "compare_zips",
    description:
      "Which of these ZIP codes looks stronger on rental-market fundamentals? " +
      "Give a list of ZIPs, each with whatever market components you have. " +
      "Returns a table sorted by market score with missing-data flags. " +
      "It does not fill in missing data, and scores are not comparable between rows that are missing different components.",
    schema: compareZipsSchema as unknown as ZodObject<ZodRawShape>,
    handler: compareZips,
    usesNetworkWhenOnline: true,
  },
  {
    name: "estimate_rent",
    description:
      "What rent should I expect for this ZIP and bedroom count? " +
      "Give any 5-digit US ZIP and bedrooms (0-4). " +
      "Returns the dated HUD FY2027 Small Area Fair Market Rent (effective 2026-10-01) for the ZIP and bedroom count, labeled as a HUD gross-rent benchmark that includes utilities (no range is invented around it; not a voucher payment standard or a market rent). If a ZIP is listed under two HUD areas it returns the primary and mentions the other. " +
      "It is not a market comp or a listing; ZIPs HUD has no small-area rent for fall back to the county Fair Market Rent, labeled; a ZIP with neither returns null with a note.",
    schema: estimateRentSchema as unknown as ZodObject<ZodRawShape>,
    handler: estimateRent,
    usesNetworkWhenOnline: true,
  },
  {
    name: "live_rent_comps",
    description:
      "NOT IMPLEMENTED YET — this will answer 'what are comparable rentals actually asking in this ZIP?' in a future version. " +
      "Today it returns a clear not-implemented result and points to estimate_rent (HUD baseline) as the working alternative. " +
      "Give a 5-digit ZIP and bedrooms (0-4). It returns no comps and makes no network call.",
    schema: liveRentCompsSchema as unknown as ZodObject<ZodRawShape>,
    handler: (i) => liveRentComps(i),
    usesNetworkWhenOnline: false,
  },
  {
    name: "deal_memo",
    description:
      "Can you write up a one-page memo / summary of this deal? Use it for 'memo', 'write-up' or 'one-pager' requests. " +
      "Give either your raw deal inputs (the same fields analyze_deal takes) or an analyze_deal output as 'deal'; the tool detects which. Optional: market, rent, insurance and tax outputs to append. " +
      "Returns a Markdown memo with summary, return-target comparison, projection, assumptions, sources and disclaimer. " +
      "It makes no PDF and fetches no new data.",
    schema: dealMemoSchema as unknown as ZodObject<ZodRawShape>,
    handler: dealMemo,
    usesNetworkWhenOnline: true,
  },
  {
    name: "insurance_estimate",
    description:
      "Is my rental's insurance high, and how can I lower it? Use it for 'my insurance renewal went up' or 'lower my landlord insurance'. " +
      "Give a ZIP or state and either dwelling coverage or a price; add your current premium, deductible, roof age or lat/lon if you have them. " +
      "Returns the NAIC 2023 average premium for your state and coverage band (dwelling-fire and HO-3; used when that table is installed), FEMA county hazard ratings, a flood zone (only with lat/lon and MSA_SCOUT_ONLINE=1), a comparison of your premium with the benchmark, and savings levers with a percent or dollar range only where a public source gives one. Texas also gets the Steadily median band. " +
      "It is not a quote, does not compare coverage terms, and never tells you to switch carriers; get quotes from a licensed agent.",
    schema: insuranceEstimateSchema as unknown as ZodObject<ZodRawShape>,
    handler: insuranceEstimate,
    usesNetworkWhenOnline: false,
  },
  {
    name: "tax_protest_check",
    description:
      "What could a Texas property-tax protest save, and when is the deadline? (Texas-only; property_tax_check covers every state and is the main tool, this one stays for the Texas deadline and cap detail.) " +
      "Give the notice value, your own market-value estimate or range (or comps with the subject's square footage), the total tax rate, a homestead flag and optionally the county. " +
      "Returns the value-reduction range, a savings range (reduction x rate), homestead and non-homestead cap warnings, the deadline (the later of May 15 or 30 days after the appraisal notice was delivered, Tax Code §41.44) and the county appraisal-district data source. " +
      "It does not say whether to protest, predict the outcome or represent owners, and is not tax or legal advice.",
    schema: taxProtestSchema as unknown as ZodObject<ZodRawShape>,
    handler: taxProtestCheck,
    usesNetworkWhenOnline: false,
  },
  {
    name: "protest_fee_calculator",
    description:
      "What would each Texas tax-protest option cost on the same hypothetical savings: each firm's published fee, or doing it yourself? " +
      "Give a hypothetical value reduction (low, mid, high), the tax rate, and optionally the actual bill savings, homestead and over-65 flags. " +
      "Returns one row per option in alphabetical order (doing it yourself always included) with the fee rule, fee basis, any minimum, the fee, the amount left after the fee, and the source URL and as-of date for each fee. " +
      "It does not rank or vouch for any firm, has no referral agreement with any firm, and is arithmetic from published terms only.",
    schema: protestFeeCalculatorSchema as unknown as ZodObject<ZodRawShape>,
    handler: (i) => protestFeeCalculator(i),
    usesNetworkWhenOnline: false,
  },
];
