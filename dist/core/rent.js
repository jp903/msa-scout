// SPDX-License-Identifier: AGPL-3.0-only
// Pure HUD rent-baseline logic. Shapes mirror data/snapshots/hud_fmr_safmr_fy2027_tx.json (HUD ArcGIS field names).
export const RENT_LABEL = "HUD (S)AFMR baseline incl. utilities, not a market comp";
const num = (v) => (typeof v === "number" && Number.isFinite(v) && v > 0 ? v : null);
export const safmrField = (bedrooms) => "SAFMR_" + bedrooms + "BR";
export const fmrField = (bedrooms) => "FMR_" + bedrooms + "BDR";
/** "FY2026 (service last edited ...)" -> "FY2026" */
export function vintageLabel(fiscalYear) {
    return /FY\d{4}/.exec(fiscalYear)?.[0] ?? fiscalYear;
}
export function metroFmrValue(areas, code, bedrooms) {
    const a = areas.find((x) => x.FMR_CODE === code);
    const v = a ? num(a[fmrField(bedrooms)]) : null;
    return a && v !== null ? { value: v, name: a.FMR_AREANAME } : null;
}
/** ZIP-level SAFMR from the snapshot; falls back to the metro FMR (by HUD_CODE) when the SAFMR cell is empty. */
export function baselineFromSnapshot(snap, zip, bedrooms) {
    const row = snap.safmrByZip[zip];
    if (!row) {
        // County FMR fallback (ZIPs HUD does not publish a SAFMR for): zip -> county -> FMR area.
        const fips = snap.zipToCounty?.[zip];
        const code = fips ? snap.countyToArea?.[fips] : undefined;
        const area = code ? snap.fmrAreas.find((x) => x.FMR_CODE === code) : undefined;
        const v = area ? num(area[fmrField(bedrooms)]) : null;
        if (!area || v === null)
            return null;
        return { zip, bedrooms, vintage: vintageLabel(snap.fiscalYear), retrievedDate: snap.retrievedDate, origin: "snapshot", kind: "county-FMR", value: v, areaCode: code ?? null, areaName: area.FMR_AREANAME, sourceUrl: snap.fmrUrl };
    }
    const common = { zip, bedrooms, vintage: vintageLabel(snap.fiscalYear), retrievedDate: snap.retrievedDate, origin: "snapshot" };
    const s = num(row[safmrField(bedrooms)]);
    const alternates = (row._alt ?? []).map((a) => ({ areaCode: a.HUD_CODE, areaName: a.FMR_NAME, value: num(a[safmrField(bedrooms)]) }));
    const alt = alternates.length ? { alternates } : {};
    if (s !== null)
        return { ...common, ...alt, kind: "SAFMR", value: s, areaCode: row.HUD_CODE, areaName: row.FMR_NAME, sourceUrl: snap.safmrUrl };
    const m = metroFmrValue(snap.fmrAreas, row.HUD_CODE, bedrooms);
    if (m)
        return { ...common, ...alt, kind: "metro-FMR", value: m.value, areaCode: row.HUD_CODE, areaName: m.name, sourceUrl: snap.fmrUrl };
    return null;
}
export function rentBand(b, zip, bedrooms, lowPct = 0.9, highPct = 1.1, missing) {
    if (!b) {
        return {
            zip, bedrooms, baseline: null, low: null, high: null, label: RENT_LABEL, kind: null, areaName: null,
            vintage: null, sourceUrl: null, retrievedDate: null, origin: null,
            missing: missing ?? "No HUD value for ZIP " + zip + " and " + bedrooms + " bedrooms in the loaded data. Supply rent yourself.",
        };
    }
    return {
        zip, bedrooms, baseline: b.value, low: b.value * lowPct, high: b.value * highPct, label: RENT_LABEL, kind: b.kind,
        areaName: b.areaName, vintage: b.vintage, sourceUrl: b.sourceUrl, retrievedDate: b.retrievedDate, origin: b.origin, missing: null,
    };
}
/** FY2027 metro FMR for the same area/bedrooms, if the snapshot includes it (reference only, not ZIP-level). */
export function fy2027Reference(snap, areaCode, bedrooms) {
    if (!areaCode)
        return null;
    const e = snap.fy2027MetroFmr?.[areaCode];
    const v = e ? num(e[String(bedrooms)]) : null;
    if (!e || v === null)
        return null;
    return {
        value: v,
        fy2026MetroFmr: metroFmrValue(snap.fmrAreas, areaCode, bedrooms)?.value ?? null,
        sourceUrl: typeof e.source === "string" ? e.source : null,
    };
}
