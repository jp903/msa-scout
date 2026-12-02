# Hosted tier seam (not live)

Local CLI/MCP use is free, offline-capable and AGPL-3.0. Nothing in this directory is needed for it, and nothing here makes a network call.

## What exists
| File | Role |
|---|---|
| `types.ts` | Interfaces: `ApiKeyAuth`, `Meter` (`recordCall(tool, units)`), `PaywallPolicy`, and the 402 `PaymentRequiredResponse` shape |
| `auth.ts` | `EnvApiKeyAuth`: one key from env `MSA_SCOUT_API_KEY`, constant-time compare, never logged or returned |
| `meter.ts` | `InMemoryMeter` (no persistence) |
| `paywall.ts` | `FreeQuotaPaywall`: free quota per month, then 402 |
| `client.ts` | `HostedClient`: how a local install would call premium tools. Calls the hosted URL only when `MSA_SCOUT_API_KEY` and `MSA_SCOUT_HOSTED_URL` are both set (https, or loopback for the local stub); otherwise no network. See `rollout/HOSTED_API_KEY_DESIGN.md` |
| `run.ts` | `runHostedTool`: auth -> paywall -> handler -> meter; sets `meta.tier` to `hosted-free` / `hosted-paid` |
| `pricing.ts` | The pricing assumptions below |

The 402 body carries an x402-style `accepts[]` entry (`payTo` and `asset` are `null`: no payment account is configured) and a Stripe-metered block (`meterEventName`, `quantity`). It is shape-compatible only; neither integration exists.

## Pricing ASSUMPTIONS (labeled assumptions, not published prices)
- Free: 50 calls per month per key.
- Pro: $19 per month (assumption; changed from $29 in v0.4.0-rc.0).
- Pay per call: $0.05 `analyze` class (analyze_deal, estimate_rent, insurance_estimate, tax tools), $0.25 `market` class (score_market, compare_zips, live_rent_comps), $2 memo PDF class (deal_memo).

These are placeholders for JP to confirm; none has been announced. Premium-only features (live rent comps, bring-your-own Mashvisor) are placeholders: `live_rent_comps` is NOT IMPLEMENTED YET and returns a clear not-implemented result.

## Referral handoffs
`insurance_estimate`, `tax_protest_check`, `protest_fee_calculator` and `analyze_deal` put neutral handoffs in `meta.handoffs`. All URLs come from `data/`; `referralUrl` is `null` with `status: "no-agreement-yet"` until partner agreements exist. No firm is ranked and no referral agreement exists.

## Metering idempotency
Usage events carry an `idempotencyKey` (caller-provided, else sha256 of API key id + tool + canonical args + request id). Recording the same key again returns the original event and does not count twice. `runHostedTool` generates a random request id when the caller supplies neither a key nor a request id, so a retry must pass one of them to be deduplicated.
