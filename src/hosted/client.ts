// SPDX-License-Identifier: AGPL-3.0-only
// HostedClient: how a LOCAL install calls PAID tools (live_rent_comps, memo_pdf).
// It contacts the hosted endpoint ONLY when both MSA_SCOUT_API_KEY and MSA_SCOUT_HOSTED_URL are set.
// Otherwise it returns the "premium required" result and makes no network call. Free tools never use this client.
// The key is sent only as an Authorization header, over https (or http to loopback for the local stub), and is never
// returned, logged or put in an error message.

export const PAID_TOOLS = ["live_rent_comps", "memo_pdf"] as const;
export const UPGRADE_URL_PLACEHOLDER = "https://example.com/UPGRADE_PLACEHOLDER";

export type FetchFn = (url: string, init: { method: string; headers: Record<string, string>; body: string; signal?: AbortSignal }) =>
  Promise<{ status: number; json(): Promise<unknown> }>;

export interface PremiumCallResult {
  status: "premium_required" | "ok" | "payment_required" | "error";
  tool: string;
  reason: string;
  howToEnable: string[];
  /** Hosted response body for ok / payment_required (never contains your key). */
  body?: unknown;
}

const isLoopback = (h: string): boolean => h === "127.0.0.1" || h === "localhost" || h === "[::1]";

/** Returns an error string if the hosted URL is not acceptable for sending a bearer key. */
export function checkHostedUrl(raw: string): string | null {
  let u: URL;
  try { u = new URL(raw); } catch { return "MSA_SCOUT_HOSTED_URL is not a valid URL."; }
  if (u.protocol === "https:") return null;
  if (u.protocol === "http:" && isLoopback(u.hostname)) return null;
  return "MSA_SCOUT_HOSTED_URL must be https (http is only allowed for 127.0.0.1/localhost).";
}

export class HostedClient {
  constructor(private readonly env: NodeJS.ProcessEnv = process.env, private readonly fetchImpl?: FetchFn) {}

  /** True only when a key and a hosted URL are both configured. */
  isEnabled(): boolean {
    return Boolean(this.env.MSA_SCOUT_API_KEY) && Boolean(this.env.MSA_SCOUT_HOSTED_URL);
  }

  async callPremium(tool: string, input: Record<string, unknown>, opts: { idempotencyKey?: string } = {}): Promise<PremiumCallResult> {
    if (!this.isEnabled()) {
      return {
        status: "premium_required", tool,
        reason: "This tool is part of the paid hosted tier (coming soon). No API key / hosted URL is configured, so no network call was made.",
        howToEnable: ["Set MSA_SCOUT_API_KEY (hosted key) and MSA_SCOUT_HOSTED_URL in your agent's MCP config", "Free tools never need a key"],
      };
    }
    const base = String(this.env.MSA_SCOUT_HOSTED_URL);
    const bad = checkHostedUrl(base);
    if (bad) return { status: "error", tool, reason: bad + " No network call was made.", howToEnable: [] };
    const doFetch: FetchFn = this.fetchImpl ?? ((url, init) => fetch(url, init));
    try {
      const headers: Record<string, string> = {
        "content-type": "application/json",
        authorization: "Bearer " + String(this.env.MSA_SCOUT_API_KEY),
      };
      if (opts.idempotencyKey) headers["idempotency-key"] = opts.idempotencyKey;
      const res = await doFetch(base.replace(/\/+$/, "") + "/v1/tools/" + encodeURIComponent(tool), {
        method: "POST", headers, body: JSON.stringify(input), signal: AbortSignal.timeout(15_000),
      });
      const body = await res.json();
      if (res.status === 200) return { status: "ok", tool, reason: "Hosted call succeeded.", howToEnable: [], body };
      if (res.status === 402) {
        return { status: "payment_required", tool, reason: "The hosted tier did not accept this key (missing, invalid or disabled). See the upgrade link in body.", howToEnable: ["Check MSA_SCOUT_API_KEY", "Visit the upgrade link in the response"], body };
      }
      return { status: "error", tool, reason: "Hosted endpoint returned HTTP " + res.status + ".", howToEnable: [], body };
    } catch (e) {
      // Never include the request headers; the message alone is safe.
      return { status: "error", tool, reason: "Hosted call failed: " + (e instanceof Error ? e.name : "error"), howToEnable: [] };
    }
  }
}
