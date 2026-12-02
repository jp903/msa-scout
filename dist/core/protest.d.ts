export interface Range3 {
    low: number;
    mid: number;
    high: number;
}
export interface ProtestFirm {
    name: string;
    url: string | null;
    feeModel: string | null;
    contingencyPct: number | null;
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
export declare const DIY_PREFIX = "DIY";
declare const CASES: (keyof Range3)[];
/** The firm's fee basis ignores exemptions/caps (value cut x prior-year rate), per its published terms text. */
export declare function basisIgnoresExemptions(f: ProtestFirm): boolean;
export declare function feeRuleText(f: ProtestFirm, over65: boolean): string;
export declare function computeFirm(f: ProtestFirm, ctx: FeeContext): FirmRow;
/** One row per firm, ALPHABETICAL by name (case-insensitive). Not ranked: order carries no meaning beyond the alphabet. */
export declare function feeTable(firms: ProtestFirm[], ctx: FeeContext): FirmRow[];
export { CASES };
