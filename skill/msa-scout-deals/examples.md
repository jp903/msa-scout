# Worked examples

Numbers below were produced by the engine on 2026-11-30 from the shipped data (HUD FY2027 Texas snapshot, sourced insurance and fee files). They are estimates from the stated inputs and assumptions, not advice.

## 0. "Check this rental: does it cash-flow, and what should I offer?" (start here)

Call (`rental_check`, input = `examples/dfw_75217_sfr.json`: $180,000, rent $1,750, taxes $4,500, insurance $2,400, 7%, 25% down):

Key output (`result`): year-1 cash flow -$1,835.50; cash-on-cash -3.64% on total cash invested and -4.08% on the down payment only; DSCR 0.83; 10-year IRR 7.28%; compared with the illustrative return targets: below both (model benchmarks, not a verdict). `breakEvenRent` $1,952.75 per unit per month. `maxOfferAtHurdle` $116,400 (the IRR hurdle binds). `dealKiller`: most sensitive assumption "Appreciation 0% per year" (IRR -7.70 points); no single shock changes the buy-box result. `memo` is the Markdown write-up.

If the user leaves out insurance on a Texas property, `estimatedInputs` shows the benchmark-band midpoint with its source; if taxes are left out, `status` is "incomplete" and `missingInputs` lists taxes.

How to answer: give the figures as estimates, name the binding hurdle, list assumptions and the disclaimer, and say which inputs were estimated.

## 1. "Does a 3-bed at $180,000 in 75217 cash-flow? I don't know the rent."

Call (`analyze_deal`):
```json
{ "price": 180000, "zip": "75217", "bedrooms": 3, "taxes": 4500, "insurance": 2400, "rate": "7%", "propertyClass": "C" }
```
Key output (`result`): NOI $8,218.18; cap rate 4.57%; year-1 cash flow -$2,559.72; cash-on-cash -5.08% (total cash invested) and -5.69% (down payment only); DSCR 0.76; 10-year IRR 6.17%; equity multiple 1.74; compared with illustrative return targets (cash-on-cash 6%, 10-yr IRR 15%; your own targets may differ): below both. These are model benchmarks, not a verdict on whether to keep or sell.

Relevant assumption line: "Rent was not provided, so the HUD SAFMR midpoint of $1,670/month per unit (ZIP 75217, 3 BR, FY2027) was used. HUD (S)AFMR baseline incl. utilities, not a market comp."

How to answer: report the figures as estimates, say it does not meet the default hurdles under these assumptions, list the assumptions and the disclaimer, and note that the rent is a HUD baseline the user can replace with their own.

## 2. "Roughly what would insurance cost on a $310,000 dwelling in Texas?"

Call (`insurance_estimate`):
```json
{ "state": "TX", "dwellingCoverage": 310000 }
```
Key output: benchmark band **$1,754-$1,933 per year**, "benchmark, not a quote".
- $1,933: NAIC Texas 2023 average, one-family owner-occupied dwelling fire, coverage band $300,000-$324,999 (secondary tabulation).
- $1,754: Steadily 2026 Texas single-family rental median (Steadily landlord policies).
- Caveats: the benchmarks do not reflect TWIA coastal wind, flood, or hail/wind deductible effects.
- `meta.handoffs`: neutral provider list (referral URLs `null`) and "MSA Scout may receive a flat referral fee that does not depend on whether you buy a policy."

With `dwellingCoverage: 220000` the NAIC band is missing in the source data, so the band is the Steadily median only ($1,754-$1,754) and the output says so.

How to answer: give the band and both labels; do not compare carriers or coverage terms.

## 3. "Assessed at $300,000 but I think it's worth about $270,000; tax rate 2.2%. What would a firm cost versus doing it myself?"

Call 1 (`tax_protest_check`):
```json
{ "assessedValue": 300000, "marketValueRange": { "low": 260000, "mid": 270000, "high": 280000 }, "taxRate": "2.2%", "county": "Dallas" }
```
Output: value reduction $20,000 / $30,000 / $40,000; savings range $440 / $660 / $880 per year; non-homestead circuit-breaker note; deadline "the later of May 15 or 30 days after the appraisal notice was delivered (Tax Code §41.44)"; Dallas CAD data source.

Call 2 (`protest_fee_calculator`):
```json
{ "valueReduction": { "low": 20000, "mid": 30000, "high": 40000 }, "taxRate": "2.2%" }
```
Rows in alphabetical order, same hypothetical savings for each (mid case): DIY fee $0, $660 left; O'Connor & Associates fee $330, $330 left; Ownwell fee $165, $495 left; Texas Protax fee $264, $396 left. Each row shows its fee basis, minimum, source URL and as-of date.

How to answer: present the arithmetic as a table in the order returned (alphabetical, not a ranking), include the homestead/cap warnings if relevant, the deadline, the disclosure and the TDLR note. Do not say whether to protest, which option to pick, or predict the board's decision.
