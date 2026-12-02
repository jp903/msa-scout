// SPDX-License-Identifier: AGPL-3.0-only
import { baselineFromSnapshot, fmrField, safmrField, type FmrArea, type HudSnapshot, type RentBaseline, type SafmrRow } from "../core/rent.js";
import { loadHudNational, loadZipCounty } from "./national.js";
import { isOnline, readData } from "./store.js";

/**
 * HUD FMR / SAFMR. Offline source: data/snapshots/hud_fmr_safmr_fy2027_tx.json (HUD FY2027 SAFMR/FMR spreadsheets, Texas only).
 * Live layer (only when MSA_SCOUT_ONLINE=1) is undated and never used as the benchmark; the dated snapshot row is: SAFMR table by ZIP (field `ID`), then metro FMR layer by FMR_CODE = HUD_CODE.
 * No API key is needed.
 */
export const SAFMR_LAYER = "https://services.arcgis.com/VTyQ9soqVukalItT/arcgis/rest/services/HUD_PDR_Small_Area_Fair_Market_Rents/FeatureServer/1";
export const FMR_LAYER = "https://services.arcgis.com/VTyQ9soqVukalItT/arcgis/rest/services/Fair_Market_Rents/FeatureServer/0";

export type FetchLike = (url: string, init?: { signal?: AbortSignal }) => Promise<{ ok: boolean; status: number; json(): Promise<unknown> }>;

export const HUD_SNAPSHOT_FILE = "snapshots/hud_fmr_safmr_fy2027_tx.json";

let nationalCache: HudSnapshot | null = null;
/** National FY2027 snapshot (all US ZIPs) adapted to the HudSnapshot shape. Null if the file is absent (Texas file is then used). */
export function loadHudNationalSnapshot(): HudSnapshot | null {
  if (nationalCache) return nationalCache;
  try {
    const n = loadHudNational();
    const safmrByZip: Record<string, SafmrRow> = {};
    for (const [zip, a] of Object.entries(n.safmrByZip)) {
      const row: SafmrRow = { HUD_CODE: String(a[0]), FMR_NAME: String(n.fmrAreas[String(a[0])]?.[0] ?? a[0]) };
      for (let b = 0; b <= 4; b++) row[safmrField(b)] = (a[b + 1] as number | null) ?? null;
      if (a[6]) {
        const alt = String(a[6]);
        row._alt = [{ HUD_CODE: alt, FMR_NAME: String(n.fmrAreas[alt]?.[0] ?? alt) }];
      }
      safmrByZip[zip] = row;
    }
    const fmrAreas = Object.entries(n.fmrAreas).map(([code, a]) => {
      const f: FmrArea = { FMR_CODE: code, FMR_AREANAME: String(a[0]) };
      for (let b = 0; b <= 4; b++) f[fmrField(b)] = a[b + 1] as number;
      return f;
    });
    nationalCache = {
      source: n.source, fiscalYear: n.fiscalYear, retrievedDate: n.retrievedDate, effectiveDate: n.effectiveDate,
      scope: "national", safmrUrl: n.safmrUrl, fmrUrl: n.fmrUrl, fmrAreas, safmrByZip,
      countyToArea: n.countyToArea, zipToCounty: loadZipCounty().zipToCounty,
    };
    return nationalCache;
  } catch {
    return null;
  }
}

/** FY2027 Texas snapshot. `safmrByZip` is stored as [zip, record] pairs; converted to a lookup record here. */
export function loadHudSnapshot(): HudSnapshot {
  const nat = loadHudNationalSnapshot();
  if (nat) return nat;
  try {
    const raw = readData<Omit<HudSnapshot, "safmrByZip"> & { safmrByZip: [string, SafmrRow][] | Record<string, SafmrRow> }>(HUD_SNAPSHOT_FILE);
    const byZip = Array.isArray(raw.safmrByZip) ? Object.fromEntries(raw.safmrByZip) : raw.safmrByZip;
    return { ...raw, safmrByZip: byZip };
  } catch {
    return { source: "missing", fiscalYear: "unknown", retrievedDate: "unknown", safmrUrl: SAFMR_LAYER, fmrUrl: FMR_LAYER, fmrAreas: [], safmrByZip: {} };
  }
}

export function safmrQueryUrl(zip: string): string {
  if (!/^\d{5}$/.test(zip)) throw new Error("zip must be 5 digits");
  return SAFMR_LAYER + "/query?where=" + encodeURIComponent("ID='" + zip + "'") + "&outFields=*&f=json";
}

export function fmrQueryUrl(code: string): string {
  if (!/^[A-Za-z0-9]+$/.test(code)) throw new Error("invalid FMR code");
  return FMR_LAYER + "/query?where=" + encodeURIComponent("FMR_CODE='" + code + "'") + "&outFields=*&f=json&returnGeometry=false";
}

type Attrs = Record<string, unknown>;

async function queryFirst(url: string, fetchImpl: FetchLike): Promise<Attrs | null> {
  const res = await fetchImpl(url, { signal: AbortSignal.timeout(10_000) });
  if (!res.ok) throw new Error("HUD service HTTP " + res.status);
  const body = (await res.json()) as { features?: { attributes?: Attrs }[]; error?: { message?: string } };
  if (body.error) throw new Error("HUD service error: " + (body.error.message ?? "unknown"));
  return body.features?.[0]?.attributes ?? null;
}

const pos = (v: unknown): number | null => (typeof v === "number" && Number.isFinite(v) && v > 0 ? v : null);

/** Live lookup. Returns null when HUD has no SAFMR row for the ZIP. Throws on network/service errors. */
export async function fetchLiveBaseline(zip: string, bedrooms: number, fetchImpl: FetchLike = fetch as unknown as FetchLike, today = new Date().toISOString().slice(0, 10)): Promise<RentBaseline | null> {
  const row = await queryFirst(safmrQueryUrl(zip), fetchImpl);
  if (!row) return null;
  const common = { zip, bedrooms, vintage: "current HUD service (fiscal year not stated in response)", retrievedDate: today, origin: "live" as const };
  const code = typeof row.HUD_CODE === "string" ? row.HUD_CODE : null;
  const s = pos(row[safmrField(bedrooms)]);
  if (s !== null) {
    return { ...common, kind: "SAFMR", value: s, areaCode: code, areaName: typeof row.FMR_NAME === "string" ? row.FMR_NAME : null, sourceUrl: SAFMR_LAYER };
  }
  if (code) {
    const m = await queryFirst(fmrQueryUrl(code), fetchImpl);
    const v = m ? pos(m[fmrField(bedrooms)]) : null;
    if (m && v !== null) {
      return { ...common, kind: "metro-FMR", value: v, areaCode: code, areaName: typeof m.FMR_AREANAME === "string" ? m.FMR_AREANAME : null, sourceUrl: FMR_LAYER };
    }
  }
  return null;
}

export interface BaselineResult {
  baseline: RentBaseline | null;
  missing: string | null;
  notes: string[];
}

export async function getRentBaseline(
  zip: string,
  bedrooms: number,
  opts: { snapshot?: HudSnapshot; fetchImpl?: FetchLike; online?: boolean } = {},
): Promise<BaselineResult> {
  const snapshot = opts.snapshot ?? loadHudSnapshot();
  const notes: string[] = [];
  const online = opts.online ?? isOnline();
  const snap = baselineFromSnapshot(snapshot, zip, bedrooms);
  if (snap) {
    for (const a of snap.alternates ?? []) {
      notes.push(
        "ZIP " + zip + " is also listed under another HUD area (" + a.areaName + ", " + (a.value === null ? "no value for this bedroom count" : "$" + a.value.toLocaleString("en-US")) +
          "); the primary record (" + snap.areaName + ") is used.",
      );
    }
    return { baseline: snap, missing: null, notes };
  }
  if (online) {
    // The live ArcGIS layer returns no fiscal year, so its value is undated and is NOT used as a benchmark; mention it only.
    try {
      const live = await fetchLiveBaseline(zip, bedrooms, opts.fetchImpl);
      if (live) notes.push("HUD's live service returned an undated value for ZIP " + zip + " (no fiscal year stated); it is not used because it cannot be tied to a fiscal year or effective date.");
    } catch { /* ignore */ }
  }
  return {
    baseline: null,
    notes,
    missing: "No HUD value for ZIP " + zip + " in the offline " + snapshot.fiscalYear + " snapshot (ZIP not found, and no county FMR for it)." +
      (online ? " HUD's live service had no small-area row either." : " Set MSA_SCOUT_ONLINE=1 for a live lookup of any US ZIP, or supply rent yourself."),
  };
}
