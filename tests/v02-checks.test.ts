// SPDX-License-Identifier: AGPL-3.0-only
// v0.2 named checks: CHECK-MEMO-RAW, CHECK-PROTEST-NEUTRAL, CHECK-HUD27, CHECK-COC-BOTH, CHECK-METER-IDEMPOTENT.
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { InMemoryMeter, idempotencyKeyFor } from "../src/hosted/meter.js";
import { analyzeDeal } from "../src/tools/analyze_deal.js";
import { dealMemo } from "../src/tools/deal_memo.js";
import { estimateRent } from "../src/tools/estimate_rent.js";
import { protestFeeCalculator } from "../src/tools/protest_fee_calculator.js";

const ex = (n: string): Record<string, unknown> => JSON.parse(readFileSync("examples/" + n + ".json", "utf8"));
const md = (o: any): string => o.result.markdown as string;

describe("CHECK-MEMO-RAW", () => {
  it("raw inputs give the same memo as analyze_deal -> deal_memo", async () => {
    for (const n of ["dfw_75217_sfr", "dfw_76116_duplex", "dfw_75070_sfr"]) {
      const raw = ex(n);
      const viaRaw = await dealMemo({ deal: raw });
      const viaOutput = await dealMemo({ deal: (await analyzeDeal(raw as any)) as any });
      expect(md(viaRaw)).toBe(md(viaOutput));
      expect(viaRaw.assumptions).toEqual(viaOutput.assumptions);
    }
  });
  it("a bare analyze_deal result is also accepted; junk is rejected", async () => {
    const raw = ex("dfw_75217_sfr");
    const a = await analyzeDeal(raw as any);
    expect(md(await dealMemo({ deal: a.result as any }))).toContain("## Disclaimer");
    await expect(dealMemo({ deal: { hello: 1 } })).rejects.toThrow(/raw deal inputs/);
  });
});

describe("CHECK-PROTEST-NEUTRAL", () => {
  const input = { valueReduction: { low: 20000, mid: 30000, high: 40000 }, taxRate: 0.022 };
  it("no rank/best/recommended fields or words, no Five Stone, DIY included, alphabetical", async () => {
    const o = await protestFeeCalculator(input);
    const text = JSON.stringify(o);
    expect(text).not.toMatch(/five stone|fivestone/i);
    expect(text).not.toMatch(/"(rank|rankingBasis|best|recommended|ownerNet)"/i);
    expect(text).not.toMatch(/\b(best|recommended?|top pick|ranked first)\b/i);
    const rows = (o.result as any).rows as any[];
    expect(rows.some((r) => r.firm.startsWith("DIY"))).toBe(true);
    const names = rows.map((r) => r.firm as string);
    expect(names).toEqual([...names].sort((a, b) => a.localeCompare(b, "en", { sensitivity: "base" })));
  });
  it("every computed fee has a source URL and as-of date; fee basis and minimum disclosed; referralSeam null", async () => {
    const rows = ((await protestFeeCalculator(input)).result as any).rows as any[];
    for (const r of rows) {
      expect(r.referralSeam).toBeNull();
      expect(r).toHaveProperty("minimumFee");
      expect(typeof r.feeBasis).toBe("string");
      if (r.feeStatus === "computed") {
        expect(r.sourceUrl).toMatch(/^https:\/\//);
        expect(r.asOf).toMatch(/^\d{4}-\d{2}-\d{2}$/);
      }
    }
  });
  it("identical hypothetical savings for every firm", async () => {
    const x = (await protestFeeCalculator(input)).result as any;
    expect(x.hypotheticalSavings.actualBillSavings).toEqual({ low: 440, mid: 660, high: 880 });
    for (const r of x.rows.filter((r: any) => r.fee)) {
      expect(r.netAfterFee.mid).toBeCloseTo(660 - r.fee.mid, 6); // same 660 mid savings for each (no exemptions in this case)
    }
  });
  it("Ownwell partner channel is noted in data only", () => {
    const d = JSON.parse(readFileSync("data/protest_firms.json", "utf8")) as any[];
    expect(d.find((f) => f.name === "Ownwell").partnerChannel).toBe("partner channel exists; terms not public; no agreement");
    expect(d.some((f) => /five stone/i.test(f.name))).toBe(false);
  });
});

describe("CHECK-HUD27", () => {
  it("75217 3BR = 1670 and 75604 3BR = 1610, fiscalYear FY2027", async () => {
    const a = (await estimateRent({ zip: "75217", bedrooms: 3 }, { online: false })).result as any;
    const b = (await estimateRent({ zip: "75604", bedrooms: 3 }, { online: false })).result as any;
    expect(a.baseline).toBe(1670);
    expect(b.baseline).toBe(1610);
    expect(a.fiscalYear).toBe("FY2027");
    expect(b.fiscalYear).toBe("FY2027");
    expect(a.effectiveDate).toBe("2026-10-01");
  });
  it("out-of-Texas ZIP -> null + missing note", async () => {
    const r = (await estimateRent({ zip: "00000", bedrooms: 3 }, { online: false })).result as any;
    expect(r.baseline).toBeNull();
    expect(r.missing).toMatch(/No HUD value for ZIP 00000/);
  });
  it("a ZIP in two HUD areas returns the primary and mentions the alternate", async () => {
    const o = await estimateRent({ zip: "75009", bedrooms: 3 }, { online: false });
    expect((o.result as any).baseline).toBe(2950);
    expect((o.result as any).alternates[0].areaName).toMatch(/Sherman-Denison/);
    expect(o.assumptions.join(" ")).toMatch(/also listed under another HUD area.*Sherman-Denison/);
  });
});

describe("CHECK-COC-BOTH", () => {
  it("75217: -3.64% on total cash invested and -4.08% on down payment only, both labeled", async () => {
    const o = await analyzeDeal(ex("dfw_75217_sfr") as any);
    const r = o.result as any;
    expect(r.cashOnCash).toBeCloseTo(-0.0364, 4);
    expect(r.cashOnCashDownPaymentOnly).toBeCloseTo(-0.0408, 4);
    expect(r.labels.cashOnCash).toMatch(/TOTAL cash invested/);
    expect(r.labels.cashOnCashDownPaymentOnly).toMatch(/DOWN PAYMENT ONLY/);
    const g = JSON.parse(readFileSync("tests/golden/dfw_75217_sfr.json", "utf8"));
    expect(r.cashOnCashDownPaymentOnly).toBeCloseTo(g.cashOnCashDownPaymentOnly, 5);
  });
  it("IRR timing is documented in assumptions and README", async () => {
    const o = await analyzeDeal(ex("dfw_75217_sfr") as any);
    expect(o.assumptions.join(" ")).toMatch(/t0 = purchase.*end-of-year.*years 1.*sale proceeds.*No mid-year convention, no reserves, no tax effects/);
    expect(readFileSync("README.md", "utf8")).toMatch(/No mid-year convention, no reserves, no tax effects/);
  });
});

describe("CHECK-METER-IDEMPOTENT", () => {
  const args = { price: 1, b: [1, 2], a: { y: 1, x: 2 } };
  it("same idempotency key counted once; original event returned", () => {
    const m = new InMemoryMeter(() => new Date("2026-12-01T00:00:00Z"));
    const e1 = m.recordCall("rental_check", 1, "key1", { idempotencyKey: "abc" });
    const e2 = m.recordCall("rental_check", 1, "key1", { idempotencyKey: "abc" });
    expect(e2).toBe(e1);
    expect(m.events).toHaveLength(1);
    expect(m.unitsThisMonth("key1")).toBe(1);
  });
  it("derived key = sha256(key id + tool + canonical args + request id); arg key order does not matter", () => {
    const m = new InMemoryMeter(() => new Date("2026-12-01T00:00:00Z"));
    const a = m.recordCall("t", 1, "k", { args, requestId: "r1" });
    const b = m.recordCall("t", 1, "k", { args: { a: { x: 2, y: 1 }, b: [1, 2], price: 1 }, requestId: "r1" });
    expect(a.idempotencyKey).toMatch(/^[0-9a-f]{64}$/);
    expect(b).toBe(a);
    expect(m.unitsThisMonth("k")).toBe(1);
    m.recordCall("t", 1, "k", { args, requestId: "r2" }); // different request id -> new event
    expect(m.unitsThisMonth("k")).toBe(2);
    expect(idempotencyKeyFor("k", "t", { args, requestId: "r1" })).toBe(a.idempotencyKey);
  });
  it("the same key under a different API key id is a separate event", () => {
    const m = new InMemoryMeter(() => new Date("2026-12-01T00:00:00Z"));
    m.recordCall("t", 1, "k1", { idempotencyKey: "x" });
    m.recordCall("t", 1, "k2", { idempotencyKey: "x" });
    expect(m.unitsThisMonth("k1")).toBe(1);
    expect(m.unitsThisMonth("k2")).toBe(1);
  });
});
