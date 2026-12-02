// SPDX-License-Identifier: AGPL-3.0-only
import { isOnline, readData } from "./store.js";
export const MSA_SERIES = {
    dfw: { seriesId: "LAUMT481910000000003", name: "Dallas-Fort Worth-Arlington, TX MSA" },
};
export const US_UNEMPLOYMENT_SERIES = "LNS14000000";
async function live(seriesId) {
    const key = process.env.BLS_API_KEY;
    const url = key
        ? "https://api.bls.gov/publicAPI/v2/timeseries/data/"
        : "https://api.bls.gov/publicAPI/v1/timeseries/data/";
    const year = new Date().getFullYear();
    const body = { seriesid: [seriesId], startyear: String(year - 1), endyear: String(year) };
    if (key)
        body.registrationkey = key;
    try {
        const res = await fetch(url, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
        if (!res.ok)
            return null;
        const j = (await res.json());
        const d = j.Results?.series?.[0]?.data?.[0];
        return d ? { value: Number(d.value), year: d.year, period: d.period } : null;
    }
    catch {
        return null;
    }
}
/** Unemployment rate as a decimal. */
export async function unemployment(seriesId) {
    const src = "https://data.bls.gov/timeseries/" + seriesId;
    if (isOnline()) {
        const l = await live(seriesId);
        if (l)
            return { value: l.value / 100, source: src, asOf: l.year + "-" + l.period, retrievedDate: new Date().toISOString().slice(0, 10), origin: "live" };
    }
    try {
        const s = readData("snapshots/bls_unemployment.json");
        const e = s.series[seriesId];
        if (e)
            return { value: e.value / 100, source: src, asOf: e.year + "-" + e.period, retrievedDate: s.retrievedDate, origin: "snapshot" };
    }
    catch {
        /* ignore */
    }
    return { value: null, source: null, asOf: null, retrievedDate: null, origin: "missing", missing: "No unemployment data for " + seriesId };
}
