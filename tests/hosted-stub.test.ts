// SPDX-License-Identifier: AGPL-3.0-only
// Local hosted-stub tests: loopback only, temp dir, no real Stripe, no keys needed, no outside network.
import { mkdtempSync, readFileSync, readdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { startHostedStub, signBody, type Stub } from "../scripts/hosted-stub.js";
import { HostedClient, checkHostedUrl } from "../src/hosted/client.js";
import { hashKey, maskKey } from "../src/hosted/keystore.js";
import { liveRentComps } from "../src/tools/live_rent_comps.js";

const SECRET = "test_secret_not_real";
let stub: Stub; let dir: string; const logs: string[] = [];

const hook = async (path: string, body: unknown, secret = SECRET) => {
  const raw = JSON.stringify(body);
  const r = await fetch(stub.url + path, { method: "POST", headers: { "x-stub-signature": signBody(secret, raw) }, body: raw });
  return { status: r.status, json: (await r.json()) as any }; // eslint-disable-line @typescript-eslint/no-explicit-any
};
const call = async (tool: string, key?: string, idem?: string) => {
  const headers: Record<string, string> = { "content-type": "application/json" };
  if (key) headers.authorization = "Bearer " + key;
  if (idem) headers["idempotency-key"] = idem;
  const r = await fetch(stub.url + "/v1/tools/" + tool, { method: "POST", headers, body: JSON.stringify({ zip: "75217", bedrooms: 3 }) });
  return { status: r.status, json: (await r.json()) as any }; // eslint-disable-line @typescript-eslint/no-explicit-any
};
const checkout = (id: string, customer: string) => ({ type: "checkout.session.completed", data: { object: { id, customer } } });

beforeAll(async () => { dir = mkdtempSync(join(tmpdir(), "msa-stub-test-")); stub = await startHostedStub({ dir, webhookSecret: SECRET, log: (l) => logs.push(l) }); });
afterAll(async () => { await stub.close(); });

describe("hosted stub", () => {
  it("binds to 127.0.0.1 only", () => { expect(stub.url.startsWith("http://127.0.0.1:")).toBe(true); expect((stub.server.address() as any).address).toBe("127.0.0.1"); });

  it("rejects a webhook with a bad signature", async () => {
    expect((await hook("/v1/keys/issue", checkout("cs_bad", "cus_bad"), "wrong")).status).toBe(400);
  });

  it("issue -> call ok; only the hash is stored; key masked in logs", async () => {
    const r = await hook("/v1/keys/issue", checkout("cs_1", "cus_1"));
    expect(r.status).toBe(200);
    const key: string = r.json.key;
    expect(key.startsWith("msk_live_")).toBe(true);
    const c = await call("live_rent_comps", key);
    expect(c.status).toBe(200);
    expect(c.json.meta.tier).toBe("hosted-paid");
    const stored = readdirSync(dir).map((f) => readFileSync(join(dir, f), "utf8")).join("\n");
    expect(stored).not.toContain(key);
    expect(stored).toContain(hashKey(key));
    expect(logs.join("\n")).not.toContain(key);
    expect(logs.join("\n")).toContain(maskKey(key));
  });

  it("repeat delivery of the same checkout session does not issue a second key or re-show the key", async () => {
    const a = await hook("/v1/keys/issue", checkout("cs_dup", "cus_dup"));
    const b = await hook("/v1/keys/issue", checkout("cs_dup", "cus_dup"));
    expect(a.json.key).toBeTruthy();
    expect(b.json.alreadyIssued).toBe(true);
    expect(b.json.key).toBeUndefined();
  });

  it("missing key -> 402 with upgrade placeholder; invalid key -> 402", async () => {
    const m = await call("live_rent_comps");
    expect(m.status).toBe(402);
    expect(m.json.reason).toBe("missing");
    expect(m.json.upgrade.url).toContain("PLACEHOLDER");
    const bad = await call("live_rent_comps", "msk_live_nope");
    expect(bad.status).toBe(402);
    expect(bad.json.reason).toBe("invalid");
  });

  it("disabled key -> 402 (subscription canceled; past_due too)", async () => {
    const k = (await hook("/v1/keys/issue", checkout("cs_2", "cus_2"))).json.key as string;
    expect((await call("memo_pdf", k)).status).toBe(200);
    const d = await hook("/v1/keys/disable", { type: "customer.subscription.deleted", data: { object: { customer: "cus_2" } } });
    expect(d.json.disabled).toBe(1);
    const after = await call("memo_pdf", k);
    expect(after.status).toBe(402);
    expect(after.json.reason).toBe("disabled");
    const k3 = (await hook("/v1/keys/issue", checkout("cs_3", "cus_3"))).json.key as string;
    await hook("/v1/keys/disable", { type: "customer.subscription.updated", data: { object: { customer: "cus_3", status: "past_due" } } });
    expect((await call("live_rent_comps", k3)).status).toBe(402);
  });

  it("duplicate idempotency key is counted once", async () => {
    const k = (await hook("/v1/keys/issue", checkout("cs_4", "cus_4"))).json.key as string;
    const a = await call("live_rent_comps", k, "req-1");
    const b = await call("live_rent_comps", k, "req-1");
    expect(a.json.usage.counted).toBe(true);
    expect(b.json.usage.counted).toBe(false);
    expect(b.json.usage.unitsThisMonth).toBe(1);
    const c = await call("live_rent_comps", k, "req-2");
    expect(c.json.usage.unitsThisMonth).toBe(2);
  });

  it("free tools are not served (no key ever needed for them)", async () => {
    expect((await call("estimate_rent")).status).toBe(404);
  });
});

describe("engine client against the stub", () => {
  it("live_rent_comps uses the hosted URL with a valid key, and never prints the full key", async () => {
    const key = (await hook("/v1/keys/issue", checkout("cs_5", "cus_5"))).json.key as string;
    const client = new HostedClient({ MSA_SCOUT_API_KEY: key, MSA_SCOUT_HOSTED_URL: stub.url });
    const o = await liveRentComps({ zip: "75217", bedrooms: 3 }, client);
    expect(o.meta.tier).toBe("hosted-paid");
    expect(JSON.stringify(o)).not.toContain(key);
  });
  it("invalid key gives a clear upgrade message from the 402 payload, not a crash", async () => {
    const key = ["msk", "live", "wrong".repeat(4)].join("_");
    const o = await liveRentComps({ zip: "75217", bedrooms: 3 }, new HostedClient({ MSA_SCOUT_API_KEY: key, MSA_SCOUT_HOSTED_URL: stub.url }));
    const r = o.result as any; // eslint-disable-line @typescript-eslint/no-explicit-any
    expect(r.status).toBe("payment_required");
    expect(r.hostedResponse.upgrade.url).toContain("PLACEHOLDER");
    expect(JSON.stringify(o)).not.toContain(key);
  });
  it("without a hosted URL the existing premium-required / not-implemented result is returned, no network", async () => {
    let called = false;
    const client = new HostedClient({ MSA_SCOUT_API_KEY: "k" }, async () => { called = true; return { status: 200, json: async () => ({}) }; });
    expect((await client.callPremium("live_rent_comps", {})).status).toBe("premium_required");
    expect(called).toBe(false);
    expect(((await liveRentComps({ zip: "75217", bedrooms: 3 }, client)).result as any).status).toBe("not_implemented"); // eslint-disable-line @typescript-eslint/no-explicit-any
  });
  it("refuses to send a key over plain http to a non-loopback host", async () => {
    expect(checkHostedUrl("http://example.com")).not.toBeNull();
    expect(checkHostedUrl("https://example.com")).toBeNull();
    expect(checkHostedUrl("http://127.0.0.1:1")).toBeNull();
    const r = await new HostedClient({ MSA_SCOUT_API_KEY: "k", MSA_SCOUT_HOSTED_URL: "http://example.com" }).callPremium("live_rent_comps", {});
    expect(r.status).toBe("error");
  });
});

describe("maskKey", () => {
  it("keeps only the last 4 characters", () => {
    const m = maskKey("msk_live_abcdefghijklmnop");
    expect(m.endsWith("mnop")).toBe(true);
    expect(m).not.toContain("abcdefgh");
    expect(maskKey(undefined)).toBe("(none)");
  });
});
