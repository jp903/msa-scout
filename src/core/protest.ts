// SPDX-License-Identifier: AGPL-3.0-only
// Pure fee math for property-tax protest firms, using each firm's published rule from data/protest_firms.json.
// Neutral fee arithmetic: every firm gets the same hypothetical savings; rows are alphabetical; no ranking,
// no referral/payout input exists anywhere in this module.

export interface Range3 {
  low: number;
  mid: number;
  high: number;
}

export interface ProtestFirm {
  name: string;
  url: string | null;
  feeModel: string | null;
  contingencyPct: number | null; // decimal
  contingencyPctOver65?: number | null;
  minimumFee: number | null;
  flatFee?: number | null;
  noSavingsNoFee?: boolean | null;
  autoRenews?: boolean;
  feeBasis?: string;
  altFee?: string;
  referralProgram?: string | null;
  partnerChannel?: string | null;
  sourceUrl: string | null;
  retrievedDate?: string | null;
  sourceQuality?: string | null;
}

export interface FeeContext {
  /** Appraised-value reduction in USD (low = most conservative). */
  valueReduction: Range3;
  /** Prior-year total tax rate, decimal. */
  taxRate: number;
  /** What the owner's tax bill would actually fall by (exemptions/caps considered). */
  actualBillSavings: Range3;
  homestead: boolean;
  over65: boolean;
}

export interface FirmRow {
  firm: string;
  url: string | null;
  feeRule: string;
  fee: Range3 | null;
  /** Hypothetical bill savings minus the fee (same savings inputs for every firm). */
  netAfterFee: Range3 | null;
  feeBasis: string;
  minimumFee: number | null;
  /** As-of date of the fee terms (data retrieval date). */
  asOf: string | null;
  /** Always null: no referral agreements exist. */
  referralSeam: null;
  feeStatus: "computed" | "fee not published";
  notes: string[];
  sourceUrl: string | null;
  sourceQuality: string | null;
  retrievedDate: string | null;
}

export const DIY_PREFIX = "DIY";
const CASES: (keyof Range3)[] = ["low", "mid", "high"];

/** The firm's fee basis ignores exemptions/caps (value cut x prior-year rate), per its published terms text. */
export function basisIgnoresExemptions(f: ProtestFirm): boolean {
  return /without regard to exemption/i.test(f.feeBasis ?? "");
}

const mapCases = (fn: (c: keyof Range3) => number): Range3 => ({ low: fn("low"), mid: fn("mid"), high: fn("high") });
const pctText = (p: number): string => Number((p * 100).toFixed(2)) + "%";
const usd = (n: number): string => "$" + (Math.round(n * 100) / 100).toLocaleString("en-US");

export function feeRuleText(f: ProtestFirm, over65: boolean): string {
  if (f.contingencyPct == null) return "fee not published";
  if (f.feeModel === "none" || f.contingencyPct === 0) return "no fee (you file it yourself)";
  const pct = over65 && f.contingencyPctOver65 != null ? f.contingencyPctOver65 : f.contingencyPct;
  const basis = basisIgnoresExemptions(f) ? "estimated tax savings (value reduction x prior-year total rate, exemptions and caps ignored)" : "actual tax-bill savings";
  const min = f.minimumFee ? ", with a " + usd(f.minimumFee) + " minimum" : "";
  return pctText(pct) + " of " + basis + min;
}

export function computeFirm(f: ProtestFirm, ctx: FeeContext): FirmRow {
  const base = {
    firm: f.name, url: f.url ?? null, sourceUrl: f.sourceUrl ?? null,
    sourceQuality: f.sourceQuality ?? null, retrievedDate: f.retrievedDate ?? null, asOf: f.retrievedDate ?? null,
    minimumFee: f.minimumFee ?? null, referralSeam: null as null,
    feeBasis: f.feeBasis ?? (f.feeModel === "none" ? "not applicable (no fee)" : f.contingencyPct == null ? "not published" : "tax savings per the firm's published terms; this calculator applies it to the actual bill savings you enter (the firm's exact basis is not stated in our data)"),
  };
  const notes: string[] = [];
  if (f.contingencyPct == null) {
    return { ...base, feeRule: "fee not published", fee: null, netAfterFee: null, feeStatus: "fee not published", notes: ["fee not published"] };
  }
  const pct = ctx.over65 && f.contingencyPctOver65 != null ? f.contingencyPctOver65 : f.contingencyPct;
  const ignoresExemptions = basisIgnoresExemptions(f);
  const basis: Range3 = ignoresExemptions
    ? mapCases((c) => ctx.valueReduction[c] * ctx.taxRate)
    : ctx.actualBillSavings;
  const min = f.minimumFee ?? 0;
  const fee = mapCases((c) => {
    const b = basis[c];
    if (f.noSavingsNoFee === true && b <= 0) return 0;
    return Math.max(pct * b, min);
  });
  const netAfterFee = mapCases((c) => ctx.actualBillSavings[c] - fee[c]);

  if (ignoresExemptions) {
    notes.push("Fee basis ignores exemptions and caps, so it can exceed your actual bill savings (homesteads especially).");
    if (basis.mid > ctx.actualBillSavings.mid) {
      notes.push("In this case the fee basis (" + usd(basis.mid) + ", mid) exceeds actual bill savings (" + usd(ctx.actualBillSavings.mid) + ", mid).");
    }
    if (f.contingencyPctOver65 != null) notes.push(ctx.over65 ? "Over-65 rate applied." : "A lower rate applies for owners over 65 (set over65 = true).");
  }
  if (f.autoRenews) notes.push("Per its terms the engagement auto-renews yearly; check the cancellation window.");
  if (f.noSavingsNoFee === false && min > 0) notes.push("A minimum fee applies even when savings are small or zero.");
  if (f.altFee && ctx.homestead) notes.push("Firm lists an alternate fee for capped/special-use property: " + f.altFee + ". Not computed here; confirm with the firm.");
  if (/^secondary/i.test(f.sourceQuality ?? "")) notes.push("SECONDARY source for these fee terms; verify with the firm.");
  if (f.feeModel === "none") notes.push("No fee; requires your own time and evidence.");
  return { ...base, feeRule: feeRuleText(f, ctx.over65), fee, netAfterFee, feeStatus: "computed", notes };
}

/** One row per firm, ALPHABETICAL by name (case-insensitive). Not ranked: order carries no meaning beyond the alphabet. */
export function feeTable(firms: ProtestFirm[], ctx: FeeContext): FirmRow[] {
  return firms.map((f) => computeFirm(f, ctx)).sort((a, b) => a.firm.localeCompare(b.firm, "en", { sensitivity: "base" }));
}

export { CASES };
