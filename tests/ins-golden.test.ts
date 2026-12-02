// SPDX-License-Identifier: AGPL-3.0-only
// CHECK-INS-GOLDEN.
//   TX, coverage $310,000 -> inside NAIC band 300,000-324,999 (avg $1,933); Steadily TX median $1,754
//     => band low = min(1933, 1754) = 1754, high = max = 1933.
//   TX, coverage $220,000 -> no NAIC band (200,000-249,999 missing in source) => Steadily only: 1754-1754.
//   Non-TX -> "no sourced benchmark for this state yet".
import { describe, expect, it } from "vitest";
import { insuranceEstimate } from "../src/tools/insurance_estimate.js";

const run = async (i: Record<string, unknown>): Promise<any> => (await insuranceEstimate(i as any)).result;

describe("insurance_estimate golden", () => {
  it("$310,000 -> $1,754-$1,933", async () => {
    const x = await run({ state: "TX", dwellingCoverage: 310000 });
    expect(x.benchmark.annualLow).toBe(1754);
    expect(x.benchmark.annualHigh).toBe(1933);
    expect(x.benchmark.sources.map((s: any) => s.population)).toEqual([
      "owner-occupied dwelling fire (not landlord policies)", "Steadily landlord policies",
    ]);
    expect(x.benchmark.label).toBe("benchmark, not a quote");
  });
  it("$220,000 -> band missing, Steadily only", async () => {
    const x = await run({ state: "TX", dwellingCoverage: 220000 });
    expect(x.benchmark.annualLow).toBe(1754);
    expect(x.benchmark.annualHigh).toBe(1754);
    expect(x.benchmark.sources).toHaveLength(1);
    expect(x.benchmark.naicBandMatched).toBeNull();
    expect(x.benchmark.message).toMatch(/not in the sourced data.*only the Steadily/);
  });
  it("band edges: 150,000 and 1,200,000", async () => {
    expect((await run({ state: "TX", dwellingCoverage: 150000 })).benchmark.annualLow).toBe(1438); // band 150,000-199,999 = 1438 < 1754
    expect((await run({ state: "TX", dwellingCoverage: 1200000 })).benchmark.annualHigh).toBe(4854);
  });
  it("price + building share derives coverage and says so", async () => {
    const o = await insuranceEstimate({ state: "TX", price: 400000, buildingShare: 0.8 }); // 320,000 -> 1933 band
    expect((o.result as any).dwellingCoverage).toBe(320000);
    expect((o.result as any).benchmark.annualHigh).toBe(1933);
    expect(o.assumptions.join(" ")).toMatch(/price x building share/);
  });
  it("non-TX state: no benchmark, handoff only", async () => {
    const o = await insuranceEstimate({ state: "OK", dwellingCoverage: 300000 });
    const x = o.result as any;
    expect(x.benchmark.available).toBe(false);
    expect(x.benchmark.annualLow).toBeNull();
    expect(x.missing).toBe("no sourced benchmark for this state yet");
    expect(o.meta.handoffs?.[0]?.type).toBe("insurance-quotes");
  });
  it("caveats mention TWIA, flood and hail deductibles", async () => {
    const x = await run({ state: "TX", dwellingCoverage: 310000 });
    const t = x.caveats.join(" ");
    expect(t).toMatch(/TWIA/);
    expect(t).toMatch(/flood/i);
    expect(t).toMatch(/hail/i);
  });
});
