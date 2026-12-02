# MSA Scout Deal Engine (v0.4.0-rc.2)

Open-source rental-property deal engine for AI agents and humans: **CLI**, **MCP server (stdio)** and **Agent Skill**. License: AGPL-3.0-only. Local use is free and works offline.

> Informational estimates only. Not financial, tax, legal or insurance advice. See [Disclaimers](#disclaimers).

## Install (one line each)

**MSA Scout Deal Engine** is an open-source toolkit (CLI, MCP server and Agent Skill) for landlords and their AI assistants. It looks at the two biggest costs a landlord can influence, property tax and insurance, in all 50 states and DC, and tests whether a rental covers its costs at a given price.

Site: https://jp903.github.io/msa-scout/ · Contact: jp@msascoutai.com · License: AGPL-3.0-only.

> **Release candidate.** The npm package is not on the public registry yet. Until it is, install from this repo with `npx -y github:jp903/msa-scout mcp` (or see [From source](#from-source)). After npm publish, you can use `npx -y github:jp903/msa-scout mcp`.

## Quickstart

Local use is free, needs no key and works offline.

**Claude Desktop** — edit `claude_desktop_config.json` (Settings → Developer → Edit Config), then restart the app:

```json
{ "mcpServers": { "msa-scout": { "command": "npx", "args": ["-y", "github:jp903/msa-scout", "mcp"] } } }
```

**Cursor** — put the same JSON in `.cursor/mcp.json` (project) or `~/.cursor/mcp.json` (all projects):

```json
{ "mcpServers": { "msa-scout": { "command": "npx", "args": ["-y", "github:jp903/msa-scout", "mcp"] } } }
```

**Claude Code**:

```bash
claude mcp add msa-scout -- npx -y github:jp903/msa-scout mcp
```

**CLI** (no agent needed): `npx -y github:jp903/msa-scout rental-check --file examples/etx_longview_sfr.json`

**Agent Skill** — copy the folder `skill/msa-scout-deals/` (it contains `SKILL.md`) into your agent's skills folder, e.g. `~/.claude/skills/msa-scout-deals/` for Claude Code, or `.claude/skills/msa-scout-deals/` inside a project. The skill tells the agent which tool to call for which landlord question.

Add `"env": { "MSA_SCOUT_ONLINE": "1" }` to the server entry to allow live public-data lookups (HUD, FRED, BLS, FEMA flood zone). Default is offline.

### Optional: `MSA_SCOUT_API_KEY` (paid hosted tier, coming soon)

Every tool above is free and never needs a key. A paid hosted tier (live rent comps, PDF memo, higher limits) is **coming soon and not live**. When it exists you will set two env vars in the same MCP entry:

```json
{ "mcpServers": { "msa-scout": { "command": "npx", "args": ["-y", "github:jp903/msa-scout", "mcp"],
  "env": { "MSA_SCOUT_API_KEY": "msk_live_...", "MSA_SCOUT_HOSTED_URL": "https://<hosted-endpoint>" } } } }
```

Paid tools send the key as `Authorization: Bearer ...` only to that URL (https, or http on 127.0.0.1 for local testing). With a missing or invalid key a paid tool returns a clear upgrade message; free tools are unaffected. The key is never printed in full. A local test server is in `scripts/hosted-stub.ts` (`npm run hosted:stub`; loopback only, no real payments).

### From source

```bash
npm install && npm run build            # Node 20+
npx tsx src/cli.ts analyze-deal --file examples/dfw_75217_sfr.json
npx tsx src/cli.ts rental-check --file examples/etx_longview_sfr.json
claude mcp add msa-scout -- npx tsx /path/to/engine/src/mcp.ts
```

## Tools (12)

Start with `landlord_cost_cut` for tax/insurance questions and `rental_check` for deal questions. Each description's first sentence is the question the tool answers. All 50 states + DC.

| Tool | Question it answers |
|---|---|
| `landlord_cost_cut` | How do I lower property taxes and insurance on my rental? (ranked actions; property-tax sensitivity from your inputs, insurance not quantified without like-for-like quotes; no combined total; missing inputs) |
| `property_tax_check` | Is the value on my rental's tax notice higher than comparable sales, and what could a county review change? (ACS rate by ZIP/county/state, labeled owner-occupied; neutral gap statements; state appeal rules from `data/appeal_rules.json` when present; neutral DIY vs firm fees). Supersedes the Texas-only `tax_protest_check`, which is kept unchanged as a Texas-specific tool for the deadline and cap detail. |
| `rental_check` | Does this rental cash-flow at my price, what rent do I need to break even, and what is the most I could pay and still meet my hurdles? (full analysis + break-even rent + max offer + stress test + Markdown memo) |
| `analyze_deal` | Does this rental cash-flow, and what are its cap rate, cash-on-cash (two ways), DSCR and 10-year IRR? |
| `estimate_rent` | What rent should I expect for this ZIP and bedroom count? (HUD FY2027 SAFMR baseline, any US ZIP; county FMR fallback) |
| `live_rent_comps` | **NOT IMPLEMENTED YET.** Returns a clear not-implemented result and points to `estimate_rent`. |
| `score_market` / `compare_zips` | How do the rental fundamentals look for this ZIP or metro / which ZIP looks stronger? |
| `insurance_estimate` | Is my rental's insurance high, and how can I lower it? (NAIC 2023 state benchmark when installed, FEMA hazards, savings levers; not a quote) |
| `tax_protest_check` | What could a Texas property-tax protest save, and when is the deadline? |
| `protest_fee_calculator` | What would each protest option cost on the same hypothetical savings, firms in alphabetical order plus doing it yourself? (neutral; no ranking) |
| `deal_memo` | Can I get a shareable written summary? (accepts raw deal inputs or an `analyze_deal` output) |

Every result is `{result, assumptions, sources, disclaimer, meta}`. `meta` = `{engineVersion, tier, dataFreshness, upgrade?, handoffs?}`.

## CLI

```bash
npx tsx src/cli.ts rental-check --price 200000 --rent 2000 --taxes 4000 --insurance 2000 --rate 7% --downPct 25%   # + break-even rent, max offer, stress test, memo
npx tsx src/cli.ts analyze-deal --price 200000 --rent 2000 --taxes 4000 --insurance 2000 --rate 7% --downPct 25%
npx tsx src/cli.ts analyze-deal --price 180000 --zip 75217 --bedrooms 3 --taxes 4500 --insurance 2400   # rent = HUD SAFMR midpoint
npx tsx src/cli.ts estimate-rent --zip 75217 --bedrooms 3
npx tsx src/cli.ts insurance-estimate --dwellingCoverage 310000
npx tsx src/cli.ts tax-protest-check --assessedValue 300000 --userMarketValue 270000 --taxRate 2.2% --county Dallas
npx tsx src/cli.ts deal-memo --file examples/dfw_75217_sfr.json --md     # raw deal inputs or a saved analyze-deal output
```

Percent flags accept `25%` or `0.25`. Nested inputs (e.g. `protest-fee-calculator`) are easiest via `--file input.json`.

## Environment variable names (all optional)

| Name | Purpose |
|---|---|
| `MSA_SCOUT_ONLINE` | `1` allows live network lookups; otherwise snapshots only |
| `MSA_SCOUT_RESTRICTED_DIR` | Folder holding restricted data (NAIC table); default `data/restricted` |
| `MSA_SCOUT_APPEAL_RULES` | Path to an appeal-rules JSON; default `data/appeal_rules.json` |
| `MSA_SCOUT_API_KEY` | Hosted-tier key (seam only; no hosted service is live) |
| `MASHVISOR_API_KEY` | Bring-your-own key for the premium rent-comp seam (not implemented) |
| `BLS_API_KEY` | BLS v2 API (v1 works without a key) |
| `CENSUS_API_KEY` | Census ACS 5-year (free key) |

HUD rent data needs no key. Keys are read from the environment only and are never logged or stored.

## Data sources (every value has a source URL and retrieval date)

- **HUD FY2027 FMR / SAFMR** (effective 2026-10-01; retrieved 2026-11-30): HUD's FY27_safmrs.xlsx and FY27_FMRs.xlsx, Texas only (`data/snapshots/hud_fmr_safmr_fy2027_tx.json`). A ZIP listed under two HUD areas returns the primary record and mentions the alternate. A ZIP outside Texas returns `null` plus a missing note (a live HUD lookup of other ZIPs is possible only with `MSA_SCOUT_ONLINE=1`). The older FY2026 snapshot (`hud_fmr_safmr.json`) is kept but no longer used.
- **Insurance benchmarks**: NAIC Texas 2023 dwelling-fire table (secondary tabulation) and Steadily 2026 Texas median — `data/insurance_rates.json`. Providers: `data/insurance_providers.json`.
- **Protest firms and fee rules**: `data/protest_firms.json`; appraisal-district sources: `data/cad_sources.json`.
- FRED 30-yr mortgage rate and BLS unemployment snapshots in `data/snapshots/`.

## Method notes

- Year-1 cash-on-cash is returned two ways: `cashOnCash` = (NOI - annual debt service) / **total cash invested** (down payment + closing + rehab), and `cashOnCashDownPaymentOnly` = the same numerator / **down payment only**. The return-target comparison uses `cashOnCash`. Cap = NOI / price. DSCR = NOI / debt service.
- **IRR timing:** t0 = purchase (minus cash invested); annual end-of-year cash flows for years 1-10; year-10 sale proceeds (price x (1 + appreciation)^10 - selling costs - loan balance after 120 payments) are added at the end of year 10. No mid-year convention, no reserves, no tax effects. Bisection; `null` if no sign change.
- `rental_check`: break-even rent per unit per month = (taxes + insurance + HOA + annual debt service) / (units x 12 x (1 - vacancy) x (1 - mgmt - repairs - capex)). Max offer = highest price (nearest $100, bisection) at which both the cash-on-cash and IRR hurdles are met, with down payment, closing costs and loan scaling with price. Stress test (one at a time): rent -10%, vacancy +5 pts, rate +1 pt, taxes +20%, insurance +25%, capex +5 pts of EGI, appreciation 0%. Missing required inputs are listed in `missingInputs` (status `incomplete`); estimated ones (HUD rent, FRED rate, Texas insurance band midpoint) are listed in `estimatedInputs` with source and vintage.
- Equity multiple = total distributions ÷ total contributions; negative annual cash flows count as additional contributions.
- Default illustrative return targets: 6% year-1 cash-on-cash, 15% IRR (not a verdict on keeping or selling); cap-rate frame A 5% / B 6% / C 7%. All overridable; defaults are labeled assumptions in every output.

## Free local vs hosted

Local CLI/MCP use stays free and offline. A hosted tier is a **seam only** (`src/hosted/`, with labeled pricing assumptions in `src/hosted/README.md`). Referral handoffs (`meta.handoffs`) list providers neutrally; referral URLs are `null` (`no-agreement-yet`) until agreements exist.

### National data (v0.3)
- **HUD FY2027** national (`data/snapshots/hud_fy2027_national.json`): every US ZIP with a SAFMR; others fall back to the county FMR (labeled `county-FMR`; approximate in New England). Supersedes the Texas-only snapshot, which stays as a fallback.
- **ACS 5-year property-tax rates** (`acs_property_tax_zcta.json`, `acs_property_tax_state_county.json`): median taxes paid / median home value, owner-occupied only (include homestead exemptions and caps; a rental may pay more).
- **FEMA National Risk Index** county ratings (`fema_nri_county.json`), via `zip_to_county.json`. Flood zone: FEMA NFHL point query only with lat/lon and `MSA_SCOUT_ONLINE=1`; offline it returns null plus how to check at msc.fema.gov.
- **NAIC 2023 premium tables by state and coverage band**: restricted (NAIC prohibits redistribution). Lives only in `data/restricted/` (gitignored, excluded from the npm package) or `$MSA_SCOUT_RESTRICTED_DIR`; when absent, `insurance_estimate` says the benchmark is unavailable and still returns hazards and levers. See `scripts/data-build/README.md`.
- **Savings levers**: `data/insurance_levers.json`; a percentage range appears only where the cited source (Triple-I, NAIC consumer guides, state statute) gives one.
- **State appeal rules**: `data/appeal_rules.json` (built separately). If absent or the state is missing, `property_tax_check` returns null plus "confirm on your county assessor site". Tests use `tests/fixtures/appeal_rules.sample.json` (FIXTURE data).
- `tax_protest_check` and `protest_fee_calculator` stay as Texas-specific tools; `property_tax_check` is the national tool and reuses the Texas fee table for Texas ZIPs.

## Checks

```bash
npm run check    # build, tests, wording, secrets, spdx, mcp smoke, pack, schema (ajv + glama.json), skill, smithery (legacy header), meta, hosted stub, handoff, tax-golden, ins-golden, rental-check, v0.2 checks
```

## Disclaimers

This software produces estimates from the inputs and assumptions you provide. It does not provide investment, financial, tax, legal or insurance advice, and nothing it outputs is an offer. Insurance output is a public-data benchmark, not a quote. Tax output is owner-run arithmetic; MSA Scout is not a registered property tax consultant and does not represent owners. Verify all figures independently.
