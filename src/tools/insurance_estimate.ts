// SPDX-License-Identifier: AGPL-3.0-only
import { z } from "zod";
import { insuranceBenchmark, type RatesFile } from "../core/insurance.js";
import { comparePremium, naicStateAverage, naicStateBand, pickHazards } from "../core/insurance_national.js";
import { normState, STATES } from "../core/states.js";
import { loadNaic, loadNri, resolveJurisdiction } from "../data/national.js";
import { isOnline, readData } from "../data/store.js";
import { insuranceHandoff, type InsuranceProviderRow } from "../monetization/handoffs.js";
import { out, r2, r6, type ToolOutput } from "./common.js";

export const insuranceEstimateSchema = z.object({
  zip: z.string().regex(/^\d{5}$/).optional().describe("5-digit ZIP (gives state, county hazard ratings)"),
  state: z.string().optional().describe("Two-letter US state (used when no ZIP; if neither is valid no state is assumed)"),
  dwellingCoverage: z.number().positive().optional().describe("Dwelling (building) coverage amount in USD"),
  price: z.number().positive().optional().describe("Purchase price; used with buildingShare when dwellingCoverage is omitted"),
  buildingShare: z.number().min(0).max(1).default(0.8).describe("Share of price that is building (assumption)"),
  currentPremium: z.number().positive().optional().describe("Your current annual premium in USD"),
  roofAge: z.number().min(0).optional().describe("Roof age in years"),
  deductible: z.number().min(0).optional().describe("Your all-perils deductible in USD"),
  lat: z.number().min(-90).max(90).optional().describe("Latitude (optional; flood-zone lookup when MSA_SCOUT_ONLINE=1)"),
  lon: z.number().min(-180).max(180).optional().describe("Longitude (optional)"),
});
export type InsuranceEstimateInput = z.input<typeof insuranceEstimateSchema>;

export const INSURANCE_CAVEATS = [
  "Scope of these benchmarks: they do not reflect Texas Windstorm Insurance Association (TWIA) coastal wind coverage, flood coverage, or the cost effect of hail/wind deductibles, any of which can move a real premium.",
  "These sources are statewide averages/medians, not a price for your property; location, age, roof, claims history and underwriting change actual premiums.",
];
export const NAIC_CAVEATS = [
  "NAIC figures are 2023 average premiums by state and coverage band (owner-occupied dwelling-fire 'DW' and homeowners 'HO-3'); they are not landlord-policy prices and are older than today's renewals.",
  "Carrier, coverage terms, deductibles, location inside the state, roof and claims history all differ from the average; thin coverage bands can be noisy.",
];
export const NFHL_URL = "https://hazards.fema.gov/arcgis/rest/services/public/NFHL/MapServer/28/query";
export const FEMA_TIMEOUT_MS = 12_000;
export const FLOOD_HOWTO = "Check the flood zone for the exact address at https://msc.fema.gov/portal (FEMA Map Service Center).";

export interface Lever {
  id: string; action: string; why: string; pctOfPremium: { low: number | null; high: number | null } | null; rangeNote: string;
  effort: string; timing: string; caveats: string[]; sourceUrl: string; sourceName: string; retrievedDate: string;
  /** State-specific program: shown only for these two-letter states. */
  states?: string[];
}
export type FetchJson = (url: string) => Promise<unknown>;

export async function nfhlFloodZone(lat: number, lon: number, fetchJson?: FetchJson): Promise<Record<string, unknown> | null> {
  const q = NFHL_URL + "?geometry=" + encodeURIComponent(lon + "," + lat) + "&geometryType=esriGeometryPoint&inSR=4326&spatialRel=esriSpatialRelIntersects&outFields=FLD_ZONE,ZONE_SUBTY,SFHA_TF&returnGeometry=false&f=json";
  const once: FetchJson = fetchJson ?? (async (u) => {
    const r = await fetch(u, { signal: AbortSignal.timeout(FEMA_TIMEOUT_MS) });
    if (!r.ok) throw new Error("HTTP " + r.status);
    return r.json();
  });
  // One retry: a live test showed an occasional FEMA timeout (Tampa) while other points worked.
  const get: FetchJson = async (u) => { try { return await once(u); } catch { return once(u); } };
  const body = (await get(q)) as { features?: { attributes?: Record<string, unknown> }[] };
  const a = body.features?.[0]?.attributes;
  return a ? { floodZone: a.FLD_ZONE ?? null, zoneSubtype: a.ZONE_SUBTY ?? null, specialFloodHazardArea: a.SFHA_TF ?? null } : null;
}

export const NOT_QUANTIFIED = "not quantified; get like-for-like quotes";

/**
 * State-filtered insurance levers. No dollar or percent-of-premium savings figure is emitted: generic public discount
 * guidance does not validate a quote for this property (the cited raw ranges stay in data/insurance_levers.json for provenance).
 * With no valid state, state-specific levers are omitted (never defaulted to some state's program).
 */
export function leversFor(levers: Lever[], _premium: number | undefined, state?: string | null): Record<string, unknown>[] {
  return levers.filter((l) => !l.states || (state != null && l.states.includes(state))).map((l) => ({
    id: l.id, action: l.action, why: l.why, effort: l.effort, timing: l.timing, caveats: l.caveats,
    quantification: NOT_QUANTIFIED,
    rangeNote: "No dollar figure is given; ask your agent for a like-for-like quote.",
    source: l.sourceUrl, sourceName: l.sourceName, retrievedDate: l.retrievedDate,
  }));
}

export async function insuranceEstimate(
  raw: InsuranceEstimateInput,
  deps?: { rates?: RatesFile; providers?: InsuranceProviderRow[]; fetchJson?: FetchJson; online?: boolean; levers?: Lever[] },
): Promise<ToolOutput<Record<string, unknown>>> {
  const i = insuranceEstimateSchema.parse(raw);
  const j = resolveJurisdiction(i.zip, normState(i.state));
  const st = j.state; // null when missing/unrecognized: nothing is defaulted to any state
  const missingState = st === null;
  const assumptions: string[] = [
    "Output is a BENCHMARK band built from public data, not a quote. Labels: NAIC = owner-occupied dwelling fire / HO-3; Steadily = Steadily landlord policies.",
  ];
  if (missingState) assumptions.push("No valid ZIP or state was given, so no state's benchmark, rules or programs are applied.");
  let coverage: number | undefined = i.dwellingCoverage;
  if (coverage === undefined && i.price !== undefined) {
    coverage = i.price * i.buildingShare;
    assumptions.push("Dwelling coverage = price x building share (" + i.buildingShare * 100 + "%), an assumption; replacement cost may differ.");
  }
  const rates = deps?.rates ?? readData<RatesFile>("insurance_rates.json");
  const noCoverage = coverage === undefined;
  const b = missingState
    ? { available: false as const, label: "no state", annualLow: null, annualHigh: null, naicBandMatched: null, sources: [] as { annualPremium: number }[], message: "No valid state: the benchmark was not computed." }
    : coverage !== undefined
    ? insuranceBenchmark(rates, st, coverage)
    : { available: false as const, label: "no coverage amount given", annualLow: null, annualHigh: null, naicBandMatched: null, sources: [] as { annualPremium: number }[], message: "No dwelling coverage or price given, so the coverage-band benchmark is skipped; the NAIC state all-coverage average is used when available." };
  if (noCoverage) assumptions.push("No dwellingCoverage or price: the NAIC benchmark is the state average across all coverage amounts — less precise. Coverage (or price) would sharpen it.");
  const sources = (b.sources as { sourceUrl?: string }[]).map((s) => s.sourceUrl).filter((u): u is string => Boolean(u));

  // NAIC state x coverage band (restricted data; degrade when absent).
  const naicFile = loadNaic();
  const stateName = st ? STATES[st]?.[0] ?? null : null;
  const nb = naicFile && stateName ? (coverage === undefined ? naicStateAverage(naicFile, stateName) : naicStateBand(naicFile, stateName, coverage)) : null;
  const naic = nb && naicFile
    ? { available: true, dataYear: naicFile.dataYear, state: stateName, coverageBand: nb.band, dwellingFireAvg: nb.dwellingFire, homeownersHO3Avg: nb.homeownersHO3, stateAllCoverages: nb.stateAllCoverages, label: noCoverage ? "state average across all coverage amounts — less precise (benchmark, not a quote)" : "benchmark, not a quote", caveats: NAIC_CAVEATS }
    : { available: false, reason: missingState ? "No valid state given." : naicFile ? "No NAIC row for this state." : "NAIC benchmark unavailable: the restricted NAIC table is not installed here (data/restricted or $MSA_SCOUT_RESTRICTED_DIR). Hazard flags and savings levers are still returned.", caveats: [] as string[] };
  if (nb) sources.push(naicFile!.sourceUrl);

  // FEMA NRI county ratings.
  const nriRow = j.countyFips ? loadNri().counties[j.countyFips] : undefined;
  const nriFile = nriRow ? loadNri() : null;
  const hazards = nriRow && nriFile
    ? { available: true, county: j.countyName, countyFips: j.countyFips, ...pickHazards(nriRow), source: nriFile.sourceUrl, note: nriFile.note }
    : { available: false, reason: "Give a ZIP (or a county) to see FEMA National Risk Index county ratings." };
  if (nriFile && nriRow) sources.push(nriFile.sourceUrl);

  // FEMA NFHL flood zone: only online with lat/lon.
  let flood: Record<string, unknown> = { floodZone: null, how: FLOOD_HOWTO };
  const online = deps?.online ?? isOnline();
  if (i.lat !== undefined && i.lon !== undefined) {
    if (online) {
      try {
        const z = await nfhlFloodZone(i.lat, i.lon, deps?.fetchJson);
        flood = z ? { ...z, source: NFHL_URL, how: FLOOD_HOWTO } : { floodZone: null, note: "No NFHL polygon at that point (area may be unmapped).", how: FLOOD_HOWTO };
        sources.push(NFHL_URL);
      } catch (e) {
        flood = { floodZone: null, note: "FEMA lookup failed (" + (e instanceof Error ? e.message : String(e)) + ").", how: FLOOD_HOWTO };
      }
    } else flood = { floodZone: null, note: "Offline mode: set MSA_SCOUT_ONLINE=1 for a FEMA NFHL point lookup.", how: FLOOD_HOWTO };
  } else flood = { floodZone: null, note: "No lat/lon given.", how: FLOOD_HOWTO };

  // Current premium vs benchmark.
  let premiumComparison: Record<string, unknown> | null = null;
  if (i.currentPremium !== undefined) {
    const vals: number[] = [];
    const parts: string[] = [];
    if (nb?.dwellingFire) { vals.push(nb.dwellingFire); parts.push("NAIC 2023 dwelling-fire avg"); }
    if (nb?.homeownersHO3) { vals.push(nb.homeownersHO3); parts.push("NAIC 2023 HO-3 avg"); }
    if (b.available) { vals.push(...b.sources.map((s) => s.annualPremium)); parts.push("Texas benchmark sources"); }
    const c = comparePremium(i.currentPremium, vals);
    premiumComparison = c
      ? { ...c, pctVsLow: r6(c.pctVsLow), pctVsHigh: r6(c.pctVsHigh), comparedWith: parts, caveats: ["2023 averages by state and coverage band, not your property.", "Different carriers, coverage forms, deductibles and perils make a gap an invitation to ask questions, not proof of overpaying."] }
      : { available: false, reason: "No benchmark is available for this state/coverage, so no comparison is made." };
  }

  const levers = deps?.levers ?? readData<Lever[]>("insurance_levers.json");
  const leverOut = leversFor(levers, i.currentPremium, j.state);
  sources.push(...leverOut.map((l) => String(l.source))); // only levers that apply to this state
  if (i.roofAge !== undefined) assumptions.push("Roof age " + i.roofAge + " years was given; no sourced threshold is applied. Ask the agent how roof age affects your price.");
  if (i.deductible !== undefined) assumptions.push("Current deductible $" + i.deductible + " was given; no sourced savings figure for a specific deductible change is applied.");
  assumptions.push("Insurance levers carry no dollar or percent-of-premium figure: generic public discount guidance does not validate a price for your property and may not stack. Get like-for-like quotes.");

  return out(
    {
      state: st,
      jurisdiction: { zip: j.zip, county: j.countyName, countyFips: j.countyFips },
      dwellingCoverage: coverage === undefined ? null : r2(coverage),
      missingInputs: [
        ...(missingState ? [{ input: "state", why: "A valid ZIP or two-letter state is required: the benchmark, hazard ratings and state-specific programs depend on it. Nothing was defaulted." }] : []),
        ...(noCoverage ? [{ input: "dwellingCoverage or price", why: "Would let the benchmark use your coverage band instead of the less precise state all-coverage average." }] : []),
      ],
      benchmark: {
        available: b.available, label: b.label, annualLow: r2(b.annualLow), annualHigh: r2(b.annualHigh),
        naicBandMatched: b.naicBandMatched, sources: b.sources, message: b.message,
      },
      naic,
      hazards,
      flood,
      premiumComparison,
      levers: leverOut,
      caveats: b.available ? INSURANCE_CAVEATS : [],
      referral: null,
      notice: "Not a quote. Get quotes from a licensed agent.",
      missing: b.available || noCoverage ? null : b.message,
    },
    assumptions,
    sources,
    {
      dataFreshness: "NAIC 2023 premium tables (restricted, " + (naicFile ? "loaded" : "not installed") + "); FEMA NRI county ratings; Steadily 2026 Texas median; retrieved " + rates.retrieved + ".",
      handoffs: [insuranceHandoff(deps?.providers)],
    },
  );
}
