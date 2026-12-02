export interface Finding {
    rule: string;
    snippet: string;
}
/** Drop exempt lines/blocks (explicit allowlist marker only). */
export declare function stripAllowed(text: string): string;
/** Lowercase, strip HTML tags/entities, collapse whitespace, hyphens (incl. unicode dashes) and underscores to one space. */
export declare function normalize(text: string): string;
/** All string VALUES of a JSON-like value (keys are not scanned). */
export declare function stringValues(v: unknown, out?: string[]): string[];
export declare function findBanned(text: string): Finding[];
/** A combined tax+insurance dollar total phrase near a dollar amount. */
export declare function findCombinedTotal(text: string): Finding[];
/** Dollar / percent-of-premium savings language (apply to insurance action text only). */
export declare function findInsuranceDollar(text: string): Finding[];
/** Scan a JSON value (string values one by one) or a text blob with the general + combined-total guards. */
export declare function scanOutput(v: unknown): Finding[];
