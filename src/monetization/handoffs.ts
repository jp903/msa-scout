// SPDX-License-Identifier: AGPL-3.0-only
// Referral handoffs. Every URL here comes from files in data/. Referral URLs stay null (status
// "no-agreement-yet") until partner agreements exist. Handoffs never rank, compare coverage terms, or
// carry payout amounts.
import { readData } from "../data/store.js";
import type { Handoff } from "./meta.js";

export const INSURANCE_DISCLOSURE = "MSA Scout may receive a flat referral fee that does not depend on whether you buy a policy.";
export const PROTEST_DISCLOSURE = "MSA Scout has no referral agreement with any firm listed. Firms appear in alphabetical order, which is not a ranking.";
export const NO_AGREEMENT = "no-agreement-yet" as const;

export interface InsuranceProviderRow {
  name: string;
  type?: string;
  landlordFit?: string;
  sourceUrls?: string[];
}

export interface ProtestFirmRow {
  name: string;
  url: string | null;
}

export interface Partner {
  name: string;
  type: string | null;
  url: string | null;
  referralUrl: null;
  status: typeof NO_AGREEMENT;
  note?: string;
}

/** The provider's own site, if one of its data-file source URLs is on a host containing its name. */
export function officialUrl(name: string, urls: string[] | undefined): string | null {
  const key = name.toLowerCase().replace(/[^a-z]/g, "");
  for (const u of urls ?? []) {
    try {
      const host = new URL(u).hostname.toLowerCase().replace(/[^a-z.]/g, "");
      if (host.includes(key)) return u;
    } catch {
      /* ignore malformed */
    }
  }
  return null;
}

export function loadInsuranceProviders(): InsuranceProviderRow[] {
  return readData<InsuranceProviderRow[]>("insurance_providers.json");
}

export function insurancePartners(rows: InsuranceProviderRow[] = loadInsuranceProviders()): Partner[] {
  return rows.map((r) => {
    const p: Partner = {
      name: r.name,
      type: r.type ?? null,
      url: officialUrl(r.name, r.sourceUrls),
      referralUrl: null,
      status: NO_AGREEMENT,
    };
    if (r.landlordFit) p.note = "Availability for Texas rental-property policies not verified in MSA Scout data.";
    return p;
  });
}

export function insuranceHandoff(rows?: InsuranceProviderRow[]): Handoff {
  return { type: "insurance-quotes", partners: insurancePartners(rows), disclosure: INSURANCE_DISCLOSURE };
}

/** Lightweight pointer used by tax_protest_check (no firm list, no ranking here). */
export function protestFirmsPointer(): Handoff {
  return { type: "protest-firms", via: "protest_fee_calculator" };
}

export function protestFirmsHandoff(firms: ProtestFirmRow[]): Handoff {
  return {
    type: "protest-firms",
    via: "protest_fee_calculator",
    firms: firms.map((f) => ({ name: f.name, url: f.url, referralUrl: null, status: NO_AGREEMENT })),
    disclosure: PROTEST_DISCLOSURE,
  };
}
