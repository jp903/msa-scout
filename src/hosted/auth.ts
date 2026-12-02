// SPDX-License-Identifier: AGPL-3.0-only
import { createHash, timingSafeEqual } from "node:crypto";
import type { ApiKeyAuth, AuthResult, Plan } from "./types.js";

/** Reference ApiKeyAuth: a single key read from env MSA_SCOUT_API_KEY. The key is never logged or returned. */
export class EnvApiKeyAuth implements ApiKeyAuth {
  private readonly expected: string | undefined;
  constructor(private readonly plan: Plan = "free", expected: string | undefined = process.env.MSA_SCOUT_API_KEY) {
    this.expected = expected;
  }

  authenticate(presentedKey: string | undefined): AuthResult {
    if (!this.expected) return { ok: false, reason: "No API key is configured on this server." };
    if (!presentedKey) return { ok: false, reason: "Missing API key." };
    const a = Buffer.from(presentedKey);
    const b = Buffer.from(this.expected);
    if (a.length !== b.length || !timingSafeEqual(a, b)) return { ok: false, reason: "Invalid API key." };
    return { ok: true, keyId: "key_" + createHash("sha256").update(this.expected).digest("hex").slice(0, 12), plan: this.plan };
  }
}

export const hasHostedKey = (env: NodeJS.ProcessEnv = process.env): boolean => Boolean(env.MSA_SCOUT_API_KEY);
