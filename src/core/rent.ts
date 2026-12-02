// SPDX-License-Identifier: AGPL-3.0-only
// Pure HUD rent-baseline logic. Shapes mirror data/snapshots/hud_fmr_safmr_fy2027_tx.json (HUD ArcGIS field names).

export interface SafmrAlt {
  HUD_CODE: string;
  FMR_NAME: string;
  [field: string]: string | number | null;
}

export interface SafmrRow {
  HUD_CODE: string;
  FMR_NAME: string;
  /** Same ZIP listed under another HUD area (FY2027 TX snapshot); the primary record is used. */
  _alt?: SafmrAlt[];
  [field: string]: string | number | null | SafmrAlt[] | undefined; // SAFMR_0BR .. SAFMR_4BR
}

export interface FmrArea {
  FMR_CODE: string;
  FMR_AREANAME: string;
  [field: string]: string | number | null; // FMR_0BDR .. FMR_4BDR
}

export interface HudSnapshot {
  source: string;
  fiscalYear: string;
  retrievedDate: string;
  effectiveDate?: string;
  scope?: string;
  safmrUrl: string;
  fmrUrl: string;
  fmrAreas: FmrArea[];
  safmrByZip: Record<string, SafmrRow>;
  fy2027MetroFmr?: Record<string, Record<string, string | number>>;
  /** National FY2027 file only: county FIPS -> FMR area code, and ZIP -> county FIPS, for the county-FMR fallback. */
  countyToArea?: Record<string, string>;
  zipToCounty?: Record<string, string>;
}

export type BaselineKind = "SAFMR" | "metro-FMR" | "county-FMR";

export interface RentBaseline {
  zip: string;
  bedrooms: number;
  kind: BaselineKind;
  value: number;
  areaCode: string | null;
  areaName: string | null;
  vintage: string;
  sourceUrl: string;
  retrievedDate: string;
  origin: "snapshot" | "live";
  /** Other HUD areas that list the same ZIP (primary record is the value above). */
  alternates?: { areaCode: string; areaName: string; value: number | null }[];
}

export interface RentBand {
  zip: string;
  bedrooms: number;
  baseline: number | null;
  low: number | null;
  high: number | null;
  label: string;
  kind: BaselineKind | null;
  areaName: string | null;
  vintage: string | null;
  sourceUrl: string | null;
  retrievedDate: string | null;
  origin: "snapshot" | "live" | null;
  missing: string | null;
}

export const RENT_LABEL = "HUD (S)AFMR baseline incl. utilities, not a market comp";

const num = (v: unknown): number | null => (typeof v === "number" && Number.isFinite(v) && v > 0 ? v : null);

export const safmrField = (bedrooms: number): string => "SAFMR_" + bedrooms + "BR";
export const fmrField = (bedrooms: number): string => "FMR_" + bedrooms + "BDR";

/** "FY2026 (service last edited ...)" -> "FY2026" */
export function vintageLabel(fiscalYear: string): string {
  return /FY\d{4}/.exec(fiscalYear)?.[0] ?? fiscalYear;
}

export function metroFmrValue(areas: FmrArea[], code: string, bedrooms: number): { value: number; name: string } | null {
  const a = areas.find((x) => x.FMR_CODE === code);
  const v = a ? num(a[fmrField(bedrooms)]) : null;
  return a && v !== null ? { value: v, name: a.FMR_AREANAME } : null;
}

/** ZIP-level SAFMR from the snapshot; falls back to the metro FMR (by HUD_CODE) when the SAFMR cell is empty. */
export function baselineFromSnapshot(snap: HudSnapshot, zip: string, bedrooms: number): RentBaseline | null {
  const row = snap.safmrByZip[zip];
  if (!row) {
    // County FMR fallback (ZIPs HUD does not publish a SAFMR for): zip -> county -> FMR area.
    const fips = snap.zipToCounty?.[zip];
    const code = fips ? snap.countyToArea?.[fips] : undefined;
    const area = code ? snap.fmrAreas.find((x) => x.FMR_CODE === code) : undefined;
    const v = area ? num(area[fmrField(bedrooms)]) : null;
    if (!area || v === null) return null;
    return { zip, bedrooms, vintage: vintageLabel(snap.fiscalYear), retrievedDate: snap.retrievedDate, origin: "snapshot", kind: "county-FMR", value: v, areaCode: code ?? null, areaName: area.FMR_AREANAME, sourceUrl: snap.fmrUrl };
  }
  const common = { zip, bedrooms, vintage: vintageLabel(snap.fiscalYear), retrievedDate: snap.retrievedDate, origin: "snapshot" as const };
  const s = num(row[safmrField(bedrooms)]);
  const alternates = (row._alt ?? []).map((a) => ({ areaCode: a.HUD_CODE, areaName: a.FMR_NAME, value: num(a[safmrField(bedrooms)]) }));
  const alt = alternates.length ? { alternates } : {};
  if (s !== null) return { ...common, ...alt, kind: "SAFMR", value: s, areaCode: row.HUD_CODE, areaName: row.FMR_NAME, sourceUrl: snap.safmrUrl };
  const m = metroFmrValue(snap.fmrAreas, row.HUD_CODE, bedrooms);
  if (m) return { ...common, ...alt, kind: "metro-FMR", value: m.value, areaCode: row.HUD_CODE, areaName: m.name, sourceUrl: snap.fmrUrl };
  return null;
}

export function rentBand(b: RentBaseline | null, zip: string, bedrooms: number, lowPct = 0.9, highPct = 1.1, missing?: string): RentBand {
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
export function fy2027Reference(snap: HudSnapshot, areaCode: string | null, bedrooms: number): { value: number; fy2026MetroFmr: number | null; sourceUrl: string | null } | null {
  if (!areaCode) return null;
  const e = snap.fy2027MetroFmr?.[areaCode];
  const v = e ? num(e[String(bedrooms)]) : null;
  if (!e || v === null) return null;
  return {
    value: v,
    fy2026MetroFmr: metroFmrValue(snap.fmrAreas, areaCode, bedrooms)?.value ?? null,
    sourceUrl: typeof e.source === "string" ? e.source : null,
  };
}
