export declare const PAID_TOOLS: readonly ["live_rent_comps", "memo_pdf"];
export declare const UPGRADE_URL_PLACEHOLDER = "https://example.com/UPGRADE_PLACEHOLDER";
export type FetchFn = (url: string, init: {
    method: string;
    headers: Record<string, string>;
    body: string;
    signal?: AbortSignal;
}) => Promise<{
    status: number;
    json(): Promise<unknown>;
}>;
export interface PremiumCallResult {
    status: "premium_required" | "ok" | "payment_required" | "error";
    tool: string;
    reason: string;
    howToEnable: string[];
    /** Hosted response body for ok / payment_required (never contains your key). */
    body?: unknown;
}
/** Returns an error string if the hosted URL is not acceptable for sending a bearer key. */
export declare function checkHostedUrl(raw: string): string | null;
export declare class HostedClient {
    private readonly env;
    private readonly fetchImpl?;
    constructor(env?: NodeJS.ProcessEnv, fetchImpl?: FetchFn | undefined);
    /** True only when a key and a hosted URL are both configured. */
    isEnabled(): boolean;
    callPremium(tool: string, input: Record<string, unknown>, opts?: {
        idempotencyKey?: string;
    }): Promise<PremiumCallResult>;
}
