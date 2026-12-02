// SPDX-License-Identifier: AGPL-3.0-only
// Lazy loaders for the national snapshots (I/O lives here, not in src/core).
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { stateFromFips } from "../core/states.js";
import { DATA_DIR, readData } from "./store.js";

export interface AcsRow { name: string; medianTaxesPaid: number; medianHomeValue: number; effectiveRate: number }
export interface AcsFile {
  source: string; method: string; sourceUrl: string; vintage: string; retrievedDate: string;
  states: Record<string, AcsRow>; counties: Record<string, AcsRow>;
}
export interface AcsZctaFile { source: string; sourceUrl: string; vintage: string; retrievedDate: string; zcta: Record<string, [number, number, number]> }
export interface ZipCountyFile { source: string; sourceUrl: string; retrievedDate: string; zipToCounty: Record<string, string> }
export interface NriFile { source: string; sourceUrl: string; docs: string; retrievedDate: string; note: string; counties: Record<string, Record<string, string | number>> }
export interface HudNationalFile {
  source: string; safmrUrl: string; fmrUrl: string; fiscalYear: string; effectiveDate: string; retrievedDate: string;
  safmrByZip: Record<string, (string | number | null)[]>;
  fmrAreas: Record<string, (string | number)[]>;
  countyToArea: Record<string, string>;
}
export interface NaicFile {
  source: string; sourceUrl: string; dataYear: number; retrievedDate: string; ranges: string[]; rangeBounds: ([number, number | null] | null)[];
  byState: Record<string, Record<string, { DW?: number | null; HO3?: number | null }>>;
}
export interface AppealRule {
  name: string; appealBody: string | null; firstStep: string | null; deadlineRule: string | null; assessmentCycle: string | null;
  caps: { name: string; appliesTo: string; rule: string; source: string }[];
  consultantLicensing: { required: boolean | null; rule: string | null; source: string | null } | null;
  sources: string[]; confidence: string | null;
}
export interface AppealFile { states: Record<string, AppealRule> }

const cache = new Map<string, unknown>();
const memo = <T>(key: string, f: () => T): T => {
  if (!cache.has(key)) cache.set(key, f());
  return cache.get(key) as T;
};

export const loadAcs = (): AcsFile => memo("acs", () => readData<AcsFile>("snapshots/acs_property_tax_state_county.json"));
export const loadAcsZcta = (): AcsZctaFile => memo("acsz", () => readData<AcsZctaFile>("snapshots/acs_property_tax_zcta.json"));
export const loadZipCounty = (): ZipCountyFile => memo("zc", () => readData<ZipCountyFile>("snapshots/zip_to_county.json"));
export const loadNri = (): NriFile => memo("nri", () => readData<NriFile>("snapshots/fema_nri_county.json"));
export const loadHudNational = (): HudNationalFile => memo("hudn", () => readData<HudNationalFile>("snapshots/hud_fy2027_national.json"));

/** Restricted data directory: $MSA_SCOUT_RESTRICTED_DIR, else <data>/restricted. Not cached so tests can switch it. */
export function loadNaic(): NaicFile | null {
  const dir = process.env.MSA_SCOUT_RESTRICTED_DIR ?? join(DATA_DIR, "restricted");
  const p = join(dir, "naic_dwelling_2023.json");
  if (!existsSync(p)) return null;
  try {
    return JSON.parse(readFileSync(p, "utf8")) as NaicFile;
  } catch {
    return null;
  }
}

/** data/appeal_rules.json (or $MSA_SCOUT_APPEAL_RULES). Absent -> null. */
export function loadAppealRules(): AppealFile | null {
  const p = process.env.MSA_SCOUT_APPEAL_RULES ?? join(DATA_DIR, "appeal_rules.json");
  if (!existsSync(p)) return null;
  try {
    return JSON.parse(readFileSync(p, "utf8")) as AppealFile;
  } catch {
    return null;
  }
}

export interface CountyOverride {
  county: string; state: string; appealBody: string; taxYear: number; deadlineText: string; deadlineDate: string | null;
  statuteBackground: string; sources: string[]; retrievedDate: string;
}
/** data/county_overrides.json: county-level deadlines with source URL + retrieved date. Absent county -> null. */
export function loadCountyOverride(countyFips: string | null): CountyOverride | null {
  if (!countyFips) return null;
  try {
    const f = memo("cov", () => readData<{ counties: Record<string, CountyOverride> }>("county_overrides.json"));
    return f.counties[countyFips] ?? null;
  } catch {
    return null;
  }
}

export interface Jurisdiction { zip: string | null; countyFips: string | null; countyName: string | null; state: string | null }

/** zip -> county FIPS (primary county) -> state. The state input is used when there is no zip match. */
export function resolveJurisdiction(zip: string | undefined, state: string | null, countyFips?: string): Jurisdiction {
  let fips = countyFips ?? null;
  if (!fips && zip) fips = loadZipCounty().zipToCounty[zip] ?? null;
  const st = fips ? stateFromFips(fips.slice(0, 2)) ?? state : state;
  const nri = fips ? loadNri().counties[fips] : undefined;
  const countyName = fips ? loadAcs().counties[fips]?.name ?? (nri ? String(nri.COUNTY) + " County" : null) : null;
  return { zip: zip ?? null, countyFips: fips, countyName, state: st };
}
