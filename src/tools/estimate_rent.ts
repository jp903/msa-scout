// SPDX-License-Identifier: AGPL-3.0-only
import { z } from "zod";
import { fy2027Reference, rentBand, RENT_LABEL, type HudSnapshot } from "../core/rent.js";
import { getRentBaseline, loadHudSnapshot, type FetchLike } from "../data/hud.js";
import { out, r2, type ToolOutput } from "./common.js";

export const estimateRentSchema = z.object({
  zip: z.string().regex(/^\d{5}$/).describe("5-digit US ZIP code"),
  bedrooms: z.number().int().min(0).max(4).describe("Bedroom count, 0 (studio) to 4"),
});
export type EstimateRentInput = z.input<typeof estimateRentSchema>;

export function vintageAssumptions(snap: HudSnapshot, areaCode: string | null, bedrooms: number): string[] {
  const lines: string[] = [
    "Vintage: HUD " + snap.fiscalYear + " Small Area / Fair Market Rents" + (snap.effectiveDate ? " (effective " + snap.effectiveDate + ")" : "") + ", national; snapshot retrieved " + snap.retrievedDate + ".",
  ];
  const ref = fy2027Reference(snap, areaCode, bedrooms);
  if (ref) lines.push("Reference metro FMR for this area and bedroom count: $" + ref.value.toLocaleString("en-US") + " (metro level, not ZIP level).");
  return lines;
}

export async function estimateRent(
  raw: EstimateRentInput,
  deps: { snapshot?: HudSnapshot; fetchImpl?: FetchLike; online?: boolean } = {},
): Promise<ToolOutput<Record<string, unknown>>> {
  const i = estimateRentSchema.parse(raw);
  const snapshot = deps.snapshot ?? loadHudSnapshot();
  const r = await getRentBaseline(i.zip, i.bedrooms, { ...deps, snapshot });
  const b = rentBand(r.baseline, i.zip, i.bedrooms, 1, 1, r.missing ?? undefined);
  const assumptions = [
    RENT_LABEL + ". No range is given: HUD publishes one value per ZIP and bedroom count, and this tool does not invent a band around it.",
    "Three different things: (1) the HUD gross-rent benchmark (includes a utility allowance); (2) a local housing authority's voucher payment standard (set by the authority, may differ from HUD's FMR/SAFMR); (3) achievable market rent (what a tenant would actually pay; check current listings). This output is only (1).",
    "HUD (S)AFMR figures include a utility allowance; rent actually charged without utilities may differ.",
    "Paid rent-comp providers (e.g. Mashvisor, RentCast) are a bring-your-own-key seam (see live_rent_comps) and are not called here.",
    ...r.notes,
  ];
  const sources: string[] = [];
  if (b.sourceUrl) sources.push(b.sourceUrl);
  if (b.origin === "snapshot") {
    assumptions.push(...vintageAssumptions(snapshot, r.baseline?.areaCode ?? null, i.bedrooms));
    const ref = fy2027Reference(snapshot, r.baseline?.areaCode ?? null, i.bedrooms);
    if (ref?.sourceUrl) sources.push(ref.sourceUrl);
  }
  const { low: _l, high: _h, ...bb } = b; // no +-% band: not a HUD range
  void _l; void _h;
  const dated = b.origin === "snapshot";
  return out(
    {
      ...bb, baseline: r2(b.baseline), benchmark: dated && b.baseline !== null ? {
        value: r2(b.baseline), kind: b.kind, zip: i.zip, bedrooms: i.bedrooms, fiscalYear: snapshot.fiscalYear, effectiveDate: snapshot.effectiveDate ?? null,
        sourceUrl: b.sourceUrl, retrievedDate: b.retrievedDate, areaName: b.areaName,
        meaning: "HUD gross-rent benchmark (includes utilities); not a voucher payment standard and not an achievable market rent",
      } : null,
      fiscalYear: dated ? snapshot.fiscalYear : null, effectiveDate: dated ? (snapshot.effectiveDate ?? null) : null, alternates: r.baseline?.alternates ?? null,
    },
    assumptions,
    sources,
    {
      dataFreshness: "HUD " + (b.vintage ?? snapshot.fiscalYear) + " (S)AFMR snapshot (effective " + (snapshot.effectiveDate ?? "n/a") + "), retrieved " + snapshot.retrievedDate + ".",
      upgrade: { what: "Live rent comps (market rents rather than a HUD baseline) are a planned premium feature." },
    },
  );
}
