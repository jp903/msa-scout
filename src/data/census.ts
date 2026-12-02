// SPDX-License-Identifier: AGPL-3.0-only
import { type Sourced } from "./store.js";

/**
 * Census ACS 5-year requires a free key (env CENSUS_API_KEY). No snapshot is shipped, so without a key
 * the value is reported missing. Live fetch is only attempted when MSA_SCOUT_ONLINE=1 and a key is present.
 * Variable codes: B25064_001E median gross rent; B19013_001E median household income; B01003_001E population.
 */
export async function acsZcta(zip: string, variable: string, year = 2023): Promise<Sourced<number>> {
  const key = process.env.CENSUS_API_KEY;
  const missing = (m: string): Sourced<number> => ({ value: null, source: null, asOf: null, retrievedDate: null, origin: "missing", missing: m });
  if (!key) return missing("CENSUS_API_KEY not set; ACS data unavailable (no snapshot)");
  if (process.env.MSA_SCOUT_ONLINE !== "1") return missing("MSA_SCOUT_ONLINE is not 1; ACS live fetch skipped");
  const url = "https://api.census.gov/data/" + year + "/acs/acs5?get=" + variable + "&for=zip%20code%20tabulation%20area:" + encodeURIComponent(zip) + "&key=" + encodeURIComponent(key);
  try {
    const res = await fetch(url);
    if (!res.ok) return missing("Census API returned HTTP " + res.status);
    const j = (await res.json()) as string[][];
    const v = Number(j[1]?.[0]);
    if (!Number.isFinite(v) || v < 0) return missing("Census value not available for ZIP " + zip);
    return {
      value: v, source: "https://api.census.gov/data/" + year + "/acs/acs5", asOf: String(year),
      retrievedDate: new Date().toISOString().slice(0, 10), origin: "live",
    };
  } catch {
    return missing("Census API request failed");
  }
}
