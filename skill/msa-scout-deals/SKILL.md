---
name: msa-scout-deals
description: Use when a landlord (any US state or DC) says "my insurance renewal went up", "is my property tax too high", "appeal my property tax", "lower my landlord insurance", "taxes are too high", "I can't sell without a loss", or "should I sell my rental or hold"; or asks whether a rental cash-flows at a price, what rent breaks even, what to offer or the most they could pay, cap rate, cash-on-cash, DSCR or IRR. Also HUD rent baselines by ZIP, protest fee arithmetic, ZIP scoring and deal memos. Start with landlord_cost_cut for cost questions and rental_check for deal questions. Offline CLI or MCP; returns estimates with assumptions and a disclaimer, not investment, tax, legal or insurance advice.
---

# MSA Scout deals

## When to use
Reach for `landlord_cost_cut` first for "my insurance went up", "my taxes are too high", "I can't sell without a loss, what can I cut?" and "should I sell or hold?" (for sell/hold also run `rental_check` with the current taxes and insurance, then `landlord_cost_cut` to see what could be lowered, and compare the two). Reach for `rental_check` first for "check this rental", "does this cash flow?", "what should I offer?", "what rent do I need to break even?". All 50 states + DC.

- "Is my property tax too high? / appeal my property tax" -> `property-tax-check` (needs assessed value and the market value on the notice or the state's assessment ratio; never mix bases; rates are owner-occupied ACS medians, rentals may pay more; licensing varies by state, e.g. Texas Occupations Code ch. 1152; confirm the deadline on the notice)
- "Is my landlord insurance high? / lower my landlord insurance" -> `insurance-estimate` (benchmark and levers, never a quote, never tell the user to change carriers)

- "Check this rental / does this cash-flow / what's the most I could offer?" -> `rental-check` (full analysis, break-even rent, max offer at the user's hurdles, stress test, memo)
- Just the return figures (cap rate, cash-on-cash, DSCR, IRR) -> `analyze-deal`
- "What rent should I expect in 75217 for a 3-bed?" -> `estimate-rent` (HUD FY2027 baseline, any US ZIP, not a market comp)
- "Roughly what does Texas landlord insurance cost?" -> `insurance-estimate` (benchmark band, not a quote)
- "What would a property-tax protest save? When is the deadline?" -> `tax-protest-check`, then `protest-fee-calculator`
- "How does this ZIP look?" / "Which ZIP is stronger?" -> `score-market` / `compare-zips`
- "Write this up" -> `deal-memo` (raw deal inputs or an analyze-deal output)
- "Show me actual rent comps" -> `live-rent-comps` is NOT IMPLEMENTED YET; offer `estimate-rent` instead

## How to call
Preferred: the MCP server (`npx -y msa-scout@0.4.0-rc.2 mcp`, tools named with underscores). Otherwise the CLI:
```bash
npx msa-scout rental-check --file deal.json          # from a checkout: npx tsx src/cli.ts rental-check --file deal.json
npx msa-scout estimate-rent --zip 75217 --bedrooms 3
npx msa-scout deal-memo --file deal.json --md        # deal.json = raw deal inputs or a saved analyze-deal output
```
Percent values accept `25%` or `0.25`. For `rental_check` ask the user for price, annual taxes, down payment and rent (or ZIP + bedrooms). Rate and, for Texas, insurance may be left out: they are estimated and labeled. Do not fill other gaps yourself. Worked examples: `examples.md`.

## Output rules
1. Always show the `assumptions` and the `disclaimer`. Mention `meta.dataFreshness` when data vintage matters.
2. Present results as estimates. Describe the comparison with the illustrative return targets (defaults: 6% year-1 cash-on-cash, 15% IRR; the owner's own targets may differ) as "at or above" or "below", and say these are model benchmarks, not a verdict on whether to keep or sell. Never tell the user to buy, sell or pass on a property.
3. If `rental_check` returns `status: "incomplete"`, list `missingInputs` and ask for them. Never invent a value or treat a missing one as zero. Show `estimatedInputs` with their source and vintage and say they are estimates.
4. Say which cash-on-cash you mean: `cashOnCash` is on total cash invested (down payment + closing + rehab); `cashOnCashDownPaymentOnly` is on the down payment alone.
5. Present the max offer as "the highest price at which both hurdles are met under these assumptions", with the binding hurdle. Describe the stress test as "most sensitive assumption", not as a verdict.
6. If a value is `null` or has a `missing` note, say the data was unavailable. Do not fill it in.
7. Insurance is a benchmark band built from public data, labeled by population. Do not call it a quote or compare carriers' coverage terms, deductibles or exclusions. Show `meta.handoffs` and its disclosure.
8. Tax output is the owner's arithmetic (value reduction x tax rate). Never say the owner should protest or promise a result. Pass on the homestead / circuit-breaker warnings and the deadline text (the later of May 15 or 30 days after the appraisal notice was delivered, Tax Code §41.44). `protest_fee_calculator` lists firms alphabetically with the same hypothetical savings; it is not a ranking, so do not reorder it or favor a firm. Texas property tax consulting is regulated (TDLR); MSA Scout is not a registered consultant and does not represent owners.
9. Rent baselines are labeled "HUD (S)AFMR baseline incl. utilities, not a market comp". If a ZIP appears under two HUD areas, mention the alternate.
10. Referral URLs are `null` until agreements exist; do not invent links.
11. Do not describe the output as professional advice of any kind.
