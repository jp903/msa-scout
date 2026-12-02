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
    [field: string]: string | number | null | SafmrAlt[] | undefined;
}
export interface FmrArea {
    FMR_CODE: string;
    FMR_AREANAME: string;
    [field: string]: string | number | null;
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
    alternates?: {
        areaCode: string;
        areaName: string;
        value: number | null;
    }[];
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
export declare const RENT_LABEL = "HUD (S)AFMR baseline incl. utilities, not a market comp";
export declare const safmrField: (bedrooms: number) => string;
export declare const fmrField: (bedrooms: number) => string;
/** "FY2026 (service last edited ...)" -> "FY2026" */
export declare function vintageLabel(fiscalYear: string): string;
export declare function metroFmrValue(areas: FmrArea[], code: string, bedrooms: number): {
    value: number;
    name: string;
} | null;
/** ZIP-level SAFMR from the snapshot; falls back to the metro FMR (by HUD_CODE) when the SAFMR cell is empty. */
export declare function baselineFromSnapshot(snap: HudSnapshot, zip: string, bedrooms: number): RentBaseline | null;
export declare function rentBand(b: RentBaseline | null, zip: string, bedrooms: number, lowPct?: number, highPct?: number, missing?: string): RentBand;
/** FY2027 metro FMR for the same area/bedrooms, if the snapshot includes it (reference only, not ZIP-level). */
export declare function fy2027Reference(snap: HudSnapshot, areaCode: string | null, bedrooms: number): {
    value: number;
    fy2026MetroFmr: number | null;
    sourceUrl: string | null;
} | null;
