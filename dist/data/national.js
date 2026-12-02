// SPDX-License-Identifier: AGPL-3.0-only
// Lazy loaders for the national snapshots (I/O lives here, not in src/core).
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { stateFromFips } from "../core/states.js";
import { DATA_DIR, readData } from "./store.js";
const cache = new Map();
const memo = (key, f) => {
    if (!cache.has(key))
        cache.set(key, f());
    return cache.get(key);
};
export const loadAcs = () => memo("acs", () => readData("snapshots/acs_property_tax_state_county.json"));
export const loadAcsZcta = () => memo("acsz", () => readData("snapshots/acs_property_tax_zcta.json"));
export const loadZipCounty = () => memo("zc", () => readData("snapshots/zip_to_county.json"));
export const loadNri = () => memo("nri", () => readData("snapshots/fema_nri_county.json"));
export const loadHudNational = () => memo("hudn", () => readData("snapshots/hud_fy2027_national.json"));
/** Restricted data directory: $MSA_SCOUT_RESTRICTED_DIR, else <data>/restricted. Not cached so tests can switch it. */
export function loadNaic() {
    const dir = process.env.MSA_SCOUT_RESTRICTED_DIR ?? join(DATA_DIR, "restricted");
    const p = join(dir, "naic_dwelling_2023.json");
    if (!existsSync(p))
        return null;
    try {
        return JSON.parse(readFileSync(p, "utf8"));
    }
    catch {
        return null;
    }
}
/** data/appeal_rules.json (or $MSA_SCOUT_APPEAL_RULES). Absent -> null. */
export function loadAppealRules() {
    const p = process.env.MSA_SCOUT_APPEAL_RULES ?? join(DATA_DIR, "appeal_rules.json");
    if (!existsSync(p))
        return null;
    try {
        return JSON.parse(readFileSync(p, "utf8"));
    }
    catch {
        return null;
    }
}
/** data/county_overrides.json: county-level deadlines with source URL + retrieved date. Absent county -> null. */
export function loadCountyOverride(countyFips) {
    if (!countyFips)
        return null;
    try {
        const f = memo("cov", () => readData("county_overrides.json"));
        return f.counties[countyFips] ?? null;
    }
    catch {
        return null;
    }
}
/** zip -> county FIPS (primary county) -> state. The state input is used when there is no zip match. */
export function resolveJurisdiction(zip, state, countyFips) {
    let fips = countyFips ?? null;
    if (!fips && zip)
        fips = loadZipCounty().zipToCounty[zip] ?? null;
    const st = fips ? stateFromFips(fips.slice(0, 2)) ?? state : state;
    const nri = fips ? loadNri().counties[fips] : undefined;
    const countyName = fips ? loadAcs().counties[fips]?.name ?? (nri ? String(nri.COUNTY) + " County" : null) : null;
    return { zip: zip ?? null, countyFips: fips, countyName, state: st };
}
