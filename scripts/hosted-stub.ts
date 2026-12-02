// SPDX-License-Identifier: AGPL-3.0-only
// LOCAL hosted-API stub. Binds 127.0.0.1 only. NOT a deployable server and not for production.
//   POST /v1/keys/issue    simulated Stripe webhook (checkout.session.completed) -> issues a key (hash stored)
//   POST /v1/keys/disable  simulated webhook (customer.subscription.deleted / invoice.payment_failed) -> disables keys
//   POST /v1/tools/:name   paid tool call; Bearer key; Idempotency-Key header; 402 JSON when key missing/invalid/disabled
// Webhook "signature": header x-stub-signature = hex HMAC-SHA256(secret, raw body), secret from env MSA_STUB_WEBHOOK_SECRET.
// This is a stand-in for Stripe-Signature verification (see rollout/HOSTED_API_KEY_DESIGN.md). No real Stripe calls, no email.
// Usage: MSA_STUB_WEBHOOK_SECRET=test_secret npx tsx scripts/hosted-stub.ts [--port 8787] [--dir <tmpdir>]
import { createHmac, timingSafeEqual } from "node:crypto";
import { mkdtempSync } from "node:fs";
import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { PAID_TOOLS, UPGRADE_URL_PLACEHOLDER } from "../src/hosted/client.js";
import { KeyStore, maskKey } from "../src/hosted/keystore.js";
import { InMemoryMeter } from "../src/hosted/meter.js";
import { PER_CALL_USD } from "../src/hosted/pricing.js";
import { out } from "../src/tools/common.js";

export interface StubOptions {
  dir?: string;
  webhookSecret: string;
  port?: number; // 0 = random free port
  log?: (line: string) => void;
}
export interface Stub { server: Server; url: string; store: KeyStore; meter: InMemoryMeter; close(): Promise<void> }

export const signBody = (secret: string, body: string): string => createHmac("sha256", secret).update(body).digest("hex");

const MAX_BODY = 1_000_000;

function readBody(req: IncomingMessage): Promise<string> {
  return new Promise((resolve, reject) => {
    let n = 0; const chunks: Buffer[] = [];
    req.on("data", (c: Buffer) => { n += c.length; if (n > MAX_BODY) { reject(new Error("body too large")); req.destroy(); } else chunks.push(c); });
    req.on("end", () => resolve(Buffer.concat(chunks).toString("utf8")));
    req.on("error", reject);
  });
}

const send = (res: ServerResponse, status: number, body: unknown): void => {
  res.writeHead(status, { "content-type": "application/json" });
  res.end(JSON.stringify(body));
};

const paymentRequired = (reason: string) => ({
  status: 402, error: "payment_required", reason,
  message: "A valid, active MSA Scout API key is needed for this paid tool. Free tools never need a key.",
  upgrade: { url: UPGRADE_URL_PLACEHOLDER },
});

export async function startHostedStub(opts: StubOptions): Promise<Stub> {
  const log = opts.log ?? ((l: string) => console.log(l));
  const store = new KeyStore(opts.dir ?? mkdtempSync(join(tmpdir(), "msa-hosted-stub-")));
  const meter = new InMemoryMeter();

  const sigOk = (raw: string, header: string | undefined): boolean => {
    if (!header) return false;
    const a = Buffer.from(header); const b = Buffer.from(signBody(opts.webhookSecret, raw));
    return a.length === b.length && timingSafeEqual(a, b);
  };

  const server = createServer(async (req, res) => {
    try {
      const url = new URL(req.url ?? "/", "http://127.0.0.1");
      if (req.method !== "POST") return send(res, 405, { error: "method_not_allowed" });
      const raw = await readBody(req);
      let json: any; // eslint-disable-line @typescript-eslint/no-explicit-any
      try { json = raw ? JSON.parse(raw) : {}; } catch { return send(res, 400, { error: "invalid_json" }); }

      if (url.pathname === "/v1/keys/issue") {
        if (!sigOk(raw, req.headers["x-stub-signature"] as string | undefined)) return send(res, 400, { error: "bad_signature" });
        if (json.type !== "checkout.session.completed") return send(res, 200, { ok: true, ignored: json.type ?? null });
        const o = json.data?.object ?? {};
        if (!o.id || !o.customer) return send(res, 400, { error: "missing_session_or_customer" });
        const r = store.issue(String(o.customer), String(o.id));
        log("issued key " + r.record.keyId + " (" + maskKey(r.key) + ")" + (r.alreadyIssued ? " [already issued]" : ""));
        // The full key is returned once (stand-in for the success page / email). A repeat delivery cannot show it again.
        return send(res, 200, { ok: true, keyId: r.record.keyId, alreadyIssued: r.alreadyIssued, ...(r.key ? { key: r.key } : {}) });
      }

      if (url.pathname === "/v1/keys/disable") {
        if (!sigOk(raw, req.headers["x-stub-signature"] as string | undefined)) return send(res, 400, { error: "bad_signature" });
        const type = String(json.type ?? "");
        const o = json.data?.object ?? {};
        const dead = type === "customer.subscription.deleted" || type === "invoice.payment_failed" || (type === "customer.subscription.updated" && ["canceled", "past_due", "unpaid"].includes(String(o.status)));
        if (!dead) return send(res, 200, { ok: true, ignored: type });
        const n = store.disableCustomer(String(o.customer ?? ""), type);
        log("disabled " + n + " key(s) for a customer");
        return send(res, 200, { ok: true, disabled: n });
      }

      const m = /^\/v1\/tools\/([a-z_]+)$/.exec(url.pathname);
      if (m) {
        const tool = m[1] as string;
        if (!(PAID_TOOLS as readonly string[]).includes(tool)) return send(res, 404, { error: "not_a_paid_tool", message: "Free tools run locally and never need a key." });
        const auth = String(req.headers.authorization ?? "");
        const presented = /^Bearer\s+(\S+)$/i.exec(auth)?.[1];
        const v = store.verify(presented);
        if (!v.ok) { log("402 " + tool + " (" + v.reason + ") key " + maskKey(presented)); return send(res, 402, paymentRequired(v.reason)); }
        const idem = (req.headers["idempotency-key"] as string | undefined) || undefined;
        const before = meter.unitsThisMonth(v.keyId);
        meter.recordCall(tool, 1, v.keyId, { idempotencyKey: idem, args: json });
        const after = meter.unitsThisMonth(v.keyId);
        const perCall = tool === "memo_pdf" ? PER_CALL_USD.memo_pdf : PER_CALL_USD.market;
        const o = out(
          { status: "stub", implemented: false, comps: null, message: "Local hosted stub: shape of a paid-tool response only. No live data, no PDF." },
          ["This response comes from the local hosted stub; it contains no real market data."], [], { tier: "hosted-paid", dataFreshness: "No data (stub)." },
        );
        return send(res, 200, { status: 200, tool, result: o.result, assumptions: o.assumptions, disclaimer: o.disclaimer, meta: o.meta,
          usage: { counted: after > before, unitsThisMonth: after, assumedPerCallUsd: perCall } });
      }
      return send(res, 404, { error: "not_found" });
    } catch (e) {
      return send(res, 500, { error: "server_error", message: e instanceof Error ? e.message : "error" });
    }
  });

  await new Promise<void>((resolve) => server.listen(opts.port ?? 0, "127.0.0.1", resolve));
  const addr = server.address();
  const port = typeof addr === "object" && addr ? addr.port : 0;
  return { server, url: "http://127.0.0.1:" + port, store, meter, close: () => new Promise<void>((r) => server.close(() => r())) };
}

// CLI entry
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const secret = process.env.MSA_STUB_WEBHOOK_SECRET;
  if (!secret) { console.error("Set MSA_STUB_WEBHOOK_SECRET (any test string) to run the local stub."); process.exit(1); }
  const argv = process.argv.slice(2);
  const arg = (n: string): string | undefined => { const i = argv.indexOf(n); return i >= 0 ? argv[i + 1] : undefined; };
  const s = await startHostedStub({ webhookSecret: secret, port: Number(arg("--port") ?? 8787), dir: arg("--dir") });
  console.log("hosted stub listening on " + s.url + " (127.0.0.1 only; local test only)");
}
