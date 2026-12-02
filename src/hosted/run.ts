// SPDX-License-Identifier: AGPL-3.0-only
// Hosted pipeline seam: auth -> paywall -> handler -> meter. A future HTTP wrapper would call this per request.
// Not used by the local CLI or MCP server.
import { randomUUID } from "node:crypto";
import type { ToolDef } from "../tools/index.js";
import type { ToolOutput } from "../tools/common.js";
import type { ApiKeyAuth, Meter, PaymentRequiredResponse, PaywallPolicy } from "./types.js";

export type HostedResult =
  | { status: 200; body: ToolOutput }
  | { status: 401; body: { error: "unauthorized"; message: string } }
  | { status: 402; body: PaymentRequiredResponse };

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
export async function runHostedTool(
  tool: ToolDef, input: unknown, presentedKey: string | undefined, deps: HostedDeps,
  opts: { idempotencyKey?: string; requestId?: string } = {},
): Promise<HostedResult> {
  const a = deps.auth.authenticate(presentedKey);
  if (!a.ok || !a.keyId) return { status: 401, body: { error: "unauthorized", message: a.reason ?? "Unauthorized." } };
  const plan = a.plan ?? "free";
  const units = 1;
  const decision = deps.paywall.check({
    keyId: a.keyId, plan, tool: tool.name, units, unitsThisMonth: deps.meter.unitsThisMonth(a.keyId, deps.now?.()),
  });
  if (!decision.allow && decision.response) return { status: 402, body: decision.response };
  const result = await tool.handler(input);
  deps.meter.recordCall(tool.name, units, a.keyId, { idempotencyKey: opts.idempotencyKey, args: input, requestId: opts.requestId ?? randomUUID() });
  return { status: 200, body: { ...result, meta: { ...result.meta, tier: plan === "pro" ? "hosted-paid" : "hosted-free" } } };
}
