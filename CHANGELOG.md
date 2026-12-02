# Changelog

## 0.4.0-rc.2 (release candidate, unpublished): second-review fixes
- Sources are aggregated only from items that apply to the property's state (the Florida statute URL no longer appears in Ohio output); the memo renderer lists only URLs it rendered and asserts no other state's lever URL leaks in.
- The old "buy-box" verdict wording ("meets / does not meet") is replaced by illustrative return-target framing ("Compared with illustrative return targets (cash-on-cash 6%, 10-yr IRR 15%; your own targets may differ): ... model benchmarks, not a verdict on whether to keep or sell"). Machine fields (`buyBox`, `buyBoxStatus`, `meetsBuyBox`, `hurdles`) are unchanged.
- Insurance levers carry no dollar or percent-of-premium savings figure (`estAnnualSavings`, `pctOfPremium`, `upToPctOfPremium`, `genericGuidance` removed from tool output).
- Missing or unrecognized state no longer defaults to Texas: `insurance_estimate` returns `state: null` plus a `missingInputs` entry and omits state-specific data; `landlord_cost_cut` returns `state`; the renderer refuses an order without a valid state.
- Wording guard rewritten: shared `data/banned_phrases.json`, normalization (case, hyphens, whitespace, line breaks, HTML), variant-tolerant patterns (incl. "buy box" hurdle/default variants), combined tax+insurance total guard, insurance dollar-synonym guard, explicit `wording-allow` marker instead of per-file exemption.
- Renderer: NAIC-derived data in a paid memo is a hard failure (non-zero exit); tested.

## 0.4.0-rc.1 (release candidate, unpublished): v0.4.0-rc.1 review fixes
- landlord_cost_cut: no combined tax-plus-insurance total. The property-tax figure is an "annual tax sensitivity if the assumed value change were accepted, before levy and other adjustments" (`annualTaxSensitivity`, `totals.propertyTaxSensitivity`). Insurance actions carry no dollar range ("not quantified; get like-for-like quotes"); generic percent guidance is kept as `genericGuidance` only. The old `estAnnualSavings` field is gone from this tool.
- State-specific insurance levers (Florida wind mitigation, Alabama/South Carolina FORTIFIED) are shown only for those states.
- Neutral wording: gap statements replace the old over-assessment flags (`gapLevel` is the machine-readable field); the appeal action points to the county's review process and says MSA Scout does not file, represent you, or advise on the merits; the deductible lever is "deductible sensitivity". New banned phrases in check-wording.
- Franklin County OH deadline (tax year 2026, through March 31, 2027) via new `data/county_overrides.json` (source URL + retrieved date), with the statute as background.
- rental_check/analyze_deal: `dscr` is labeled "after CapEx reserve (model, not a lender DSCR)" and `dscrBeforeReserve` is added; `monthlyCashFlowYear1`; `zeroAppreciation` scenario; `assumedZeroInputs` for rehab/HOA ("assumed $0, not verified"); the max-offer price is labeled "model output under these assumptions, not a bid, offer, or appraisal" and moved to a "Hypothetical: purchase-price analysis" memo section.
- estimate_rent: uses only the dated FY2027 snapshot row (fiscal year, effective date, source URL, ZIP, bedrooms in `benchmark`); the undated live ArcGIS value is never used as a benchmark; the +-10% band is removed.
- Fulfillment (rollout/fulfillment): paid memos exclude NAIC data (renderer runs the engine with an empty restricted dir and refuses NAIC-derived fields); renderer refuses live orders without rehab/HOA; page-1 structure for existing owners.

## 0.4.0-rc.0 (release candidate, unpublished)
- Hosted API key path (local stub only): hashed key store, `scripts/hosted-stub.ts`, engine client for paid tools via MSA_SCOUT_API_KEY + MSA_SCOUT_HOSTED_URL.
- FEMA flood lookup: 12 s timeout + one retry. glama.json added; smithery.yaml is legacy and no longer packaged. `private` removed from package.json.

## 0.3.1 (unreleased): partial-input fixes
- Insurance levers (and dollar ranges from currentPremium) are returned even without dwellingCoverage/price; benchmark falls back to the NAIC state all-coverage average (labeled less precise).
- landlord_cost_cut: illustrative 5/10/15% tax sensitivity from currentTaxBill alone (not in totals); appeal body + deadline rule in the tax action.
- property_tax_check: clearer market-vs-assessed input descriptions; labeled unconfirmed `conditionalResult` when the basis is unknown.
- deal_memo / rental_check descriptions tuned for memo / write-up / one-pager requests.

## 0.3.0 (unreleased): national, cost-cutting
- All 50 states + DC. New `landlord_cost_cut` (ranked tax + insurance actions, sourced dollar ranges only, totals, missing inputs) and `property_tax_check` (ACS rates by ZIP/county/state, labeled over-assessment flags, appeal rules from `data/appeal_rules.json` when present, neutral DIY vs firm fees). `tax_protest_check` and `protest_fee_calculator` stay as Texas-specific tools.
- `insurance_estimate` is national: NAIC 2023 state x coverage band (restricted data, degrades when absent), FEMA NRI county hazards, NFHL flood zone (online + lat/lon), premium comparison, sourced savings levers. Never a quote.
- `estimate_rent` / `rental_check` use the national HUD FY2027 snapshot (county-FMR fallback). `rental_check` estimates missing taxes (ACS rate x price, labeled) and insurance, and adds a cost-cut teaser to the memo.
- Wording check also bans two new phrases (an insurer-switch instruction and an outcome promise); pack check forbids `data/restricted`; MCP smoke calls the two new tools. Tests run with an empty restricted dir (`vitest.config.ts`).

## 0.2.0
- New `rental_check`: full analysis, break-even rent, max offer at hurdle, one-at-a-time stress test ("most sensitive assumption"), missing/estimated input lists, Markdown memo.
- `deal_memo` accepts raw deal inputs or an `analyze_deal` output.
- `compare_protest_firms` replaced by the neutral `protest_fee_calculator` (alphabetical, same hypothetical savings, DIY included, sources and as-of dates, `referralSeam` null). Five Stone removed. Deadline wording corrected.
- HUD rent now uses the FY2027 Texas SAFMR/FMR snapshot (effective 2026-10-01).
- `analyze_deal` returns cash-on-cash on total cash invested and on the down payment only; IRR timing documented.
- All tool descriptions rewritten as investor questions; `live_rent_comps` marked NOT IMPLEMENTED YET.
- Meter events are idempotent.
- Registry `server.json` validated with ajv against the official 2025-12-11 schema; skill and Smithery checks added.

## 0.1.0 (unreleased)
- Finance core: mortgage, amortization, NOI, cap rate, CoC, DSCR, 10-year projection, IRR (bisection), equity multiple.
- Buy-box, market score, HUD rent baseline band, insurance estimate band, tax protest estimate, protest-firm comparison.
- Data adapters: FRED, BLS, Census (key), HUD (snapshot only); paid-provider seam (Mashvisor stub).
- CLI, MCP stdio server (8 tools), Agent Skill, golden tests, wording/secrets/SPDX checks.
- Known gaps: no HUD values shipped; insurance rates, providers, CAD sources, protest firms pending sourced data.
