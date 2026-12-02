import type { ToolDef } from "../tools/index.js";
import type { ToolOutput } from "../tools/common.js";
import type { ApiKeyAuth, Meter, PaymentRequiredResponse, PaywallPolicy } from "./types.js";
export type HostedResult = {
    status: 200;
    body: ToolOutput;
} | {
    status: 401;
    body: {
        error: "unauthorized";
        message: string;
    };
} | {
    status: 402;
    body: PaymentRequiredResponse;
};
export interface HostedDeps {
    auth: ApiKeyAuth;
    meter: Meter;
    paywall: PaywallPolicy;
    now?: () => Date;
}
/**
 * `opts.idempotencyKey` (or `opts.requestId`) lets a retry of the same request count once. When neither is given a
 * random requestId is generated, so separate calls with identical arguments are separate usage.
 */
export declare function runHostedTool(tool: ToolDef, input: unknown, presentedKey: string | undefined, deps: HostedDeps, opts?: {
    idempotencyKey?: string;
    requestId?: string;
}): Promise<HostedResult>;
