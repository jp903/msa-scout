import type { Handoff } from "./meta.js";
export declare const INSURANCE_DISCLOSURE = "MSA Scout may receive a flat referral fee that does not depend on whether you buy a policy.";
export declare const PROTEST_DISCLOSURE = "MSA Scout has no referral agreement with any firm listed. Firms appear in alphabetical order, which is not a ranking.";
export declare const NO_AGREEMENT: "no-agreement-yet";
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
export declare function officialUrl(name: string, urls: string[] | undefined): string | null;
export declare function loadInsuranceProviders(): InsuranceProviderRow[];
export declare function insurancePartners(rows?: InsuranceProviderRow[]): Partner[];
export declare function insuranceHandoff(rows?: InsuranceProviderRow[]): Handoff;
/** Lightweight pointer used by tax_protest_check (no firm list, no ranking here). */
export declare function protestFirmsPointer(): Handoff;
export declare function protestFirmsHandoff(firms: ProtestFirmRow[]): Handoff;
