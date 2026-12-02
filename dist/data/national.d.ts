export interface AcsRow {
    name: string;
    medianTaxesPaid: number;
    medianHomeValue: number;
    effectiveRate: number;
}
export interface AcsFile {
    source: string;
    method: string;
    sourceUrl: string;
    vintage: string;
    retrievedDate: string;
    states: Record<string, AcsRow>;
    counties: Record<string, AcsRow>;
}
export interface AcsZctaFile {
    source: string;
    sourceUrl: string;
    vintage: string;
    retrievedDate: string;
    zcta: Record<string, [number, number, number]>;
}
export interface ZipCountyFile {
    source: string;
    sourceUrl: string;
    retrievedDate: string;
    zipToCounty: Record<string, string>;
}
export interface NriFile {
    source: string;
    sourceUrl: string;
    docs: string;
    retrievedDate: string;
    note: string;
    counties: Record<string, Record<string, string | number>>;
}
export interface HudNationalFile {
    source: string;
    safmrUrl: string;
    fmrUrl: string;
    fiscalYear: string;
    effectiveDate: string;
    retrievedDate: string;
    safmrByZip: Record<string, (string | number | null)[]>;
    fmrAreas: Record<string, (string | number)[]>;
    countyToArea: Record<string, string>;
}
export interface NaicFile {
    source: string;
    sourceUrl: string;
    dataYear: number;
    retrievedDate: string;
    ranges: string[];
    rangeBounds: ([number, number | null] | null)[];
    byState: Record<string, Record<string, {
        DW?: number | null;
        HO3?: number | null;
    }>>;
}
export interface AppealRule {
    name: string;
    appealBody: string | null;
    firstStep: string | null;
    deadlineRule: string | null;
    assessmentCycle: string | null;
    caps: {
        name: string;
        appliesTo: string;
        rule: string;
        source: string;
    }[];
    consultantLicensing: {
        required: boolean | null;
        rule: string | null;
        source: string | null;
    } | null;
    sources: string[];
    confidence: string | null;
}
export interface AppealFile {
    states: Record<string, AppealRule>;
}
export declare const loadAcs: () => AcsFile;
export declare const loadAcsZcta: () => AcsZctaFile;
export declare const loadZipCounty: () => ZipCountyFile;
export declare const loadNri: () => NriFile;
export declare const loadHudNational: () => HudNationalFile;
/** Restricted data directory: $MSA_SCOUT_RESTRICTED_DIR, else <data>/restricted. Not cached so tests can switch it. */
export declare function loadNaic(): NaicFile | null;
/** data/appeal_rules.json (or $MSA_SCOUT_APPEAL_RULES). Absent -> null. */
export declare function loadAppealRules(): AppealFile | null;
export interface CountyOverride {
    county: string;
    state: string;
    appealBody: string;
    taxYear: number;
    deadlineText: string;
    deadlineDate: string | null;
    statuteBackground: string;
    sources: string[];
    retrievedDate: string;
}
/** data/county_overrides.json: county-level deadlines with source URL + retrieved date. Absent county -> null. */
export declare function loadCountyOverride(countyFips: string | null): CountyOverride | null;
export interface Jurisdiction {
    zip: string | null;
    countyFips: string | null;
    countyName: string | null;
    state: string | null;
}
/** zip -> county FIPS (primary county) -> state. The state input is used when there is no zip match. */
export declare function resolveJurisdiction(zip: string | undefined, state: string | null, countyFips?: string): Jurisdiction;
