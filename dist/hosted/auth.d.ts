import type { ApiKeyAuth, AuthResult, Plan } from "./types.js";
/** Reference ApiKeyAuth: a single key read from env MSA_SCOUT_API_KEY. The key is never logged or returned. */
export declare class EnvApiKeyAuth implements ApiKeyAuth {
    private readonly plan;
    private readonly expected;
    constructor(plan?: Plan, expected?: string | undefined);
    authenticate(presentedKey: string | undefined): AuthResult;
}
export declare const hasHostedKey: (env?: NodeJS.ProcessEnv) => boolean;
