import { type HudSnapshot, type RentBaseline } from "../core/rent.js";
/**
 * HUD FMR / SAFMR. Offline source: data/snapshots/hud_fmr_safmr_fy2027_tx.json (HUD FY2027 SAFMR/FMR spreadsheets, Texas only).
 * Live layer (only when MSA_SCOUT_ONLINE=1) is undated and never used as the benchmark; the dated snapshot row is: SAFMR table by ZIP (field `ID`), then metro FMR layer by FMR_CODE = HUD_CODE.
 * No API key is needed.
 */
export declare const SAFMR_LAYER = "https://services.arcgis.com/VTyQ9soqVukalItT/arcgis/rest/services/HUD_PDR_Small_Area_Fair_Market_Rents/FeatureServer/1";
export declare const FMR_LAYER = "https://services.arcgis.com/VTyQ9soqVukalItT/arcgis/rest/services/Fair_Market_Rents/FeatureServer/0";
export type FetchLike = (url: string, init?: {
    signal?: AbortSignal;
}) => Promise<{
    ok: boolean;
    status: number;
    json(): Promise<unknown>;
}>;
export declare const HUD_SNAPSHOT_FILE = "snapshots/hud_fmr_safmr_fy2027_tx.json";
/** National FY2027 snapshot (all US ZIPs) adapted to the HudSnapshot shape. Null if the file is absent (Texas file is then used). */
export declare function loadHudNationalSnapshot(): HudSnapshot | null;
/** FY2027 Texas snapshot. `safmrByZip` is stored as [zip, record] pairs; converted to a lookup record here. */
export declare function loadHudSnapshot(): HudSnapshot;
export declare function safmrQueryUrl(zip: string): string;
export declare function fmrQueryUrl(code: string): string;
/** Live lookup. Returns null when HUD has no SAFMR row for the ZIP. Throws on network/service errors. */
export declare function fetchLiveBaseline(zip: string, bedrooms: number, fetchImpl?: FetchLike, today?: string): Promise<RentBaseline | null>;
export interface BaselineResult {
    baseline: RentBaseline | null;
    missing: string | null;
    notes: string[];
}
export declare function getRentBaseline(zip: string, bedrooms: number, opts?: {
    snapshot?: HudSnapshot;
    fetchImpl?: FetchLike;
    online?: boolean;
}): Promise<BaselineResult>;
