export declare const KEY_PREFIX = "msk_live_";
export declare const hashKey: (key: string) => string;
/** Mask all but the last 4 characters. Use this for every log line or message that mentions a key. */
export declare const maskKey: (key: string | undefined) => string;
export interface KeyRecord {
    keyId: string;
    hash: string;
    last4: string;
    status: "active" | "disabled";
    customerRef: string;
    sessionRef: string;
    createdAt: string;
    disabledAt?: string;
    disabledReason?: string;
}
export type VerifyResult = {
    ok: true;
    keyId: string;
} | {
    ok: false;
    reason: "missing" | "invalid" | "disabled";
    keyId?: string;
};
export declare class KeyStore {
    private readonly file;
    constructor(dir: string);
    private load;
    private save;
    /** Issue a key for a checkout session. Same sessionRef again returns alreadyIssued (the key cannot be shown twice). */
    issue(customerRef: string, sessionRef: string): {
        key?: string;
        record: KeyRecord;
        alreadyIssued: boolean;
    };
    verify(presented: string | undefined): VerifyResult;
    /** Disable every active key of a customer (subscription canceled / past_due). Returns how many were disabled. */
    disableCustomer(customerRef: string, reason: string): number;
}
