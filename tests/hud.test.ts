// SPDX-License-Identifier: AGPL-3.0-only
// HUD rent: offline snapshot goldens + live adapter against RECORDED fixtures (no live network).
//   band = SAFMR x 0.90 .. x 1.10, e.g. 75217 3BR (FY2027): 1670 x 0.9 = 1503 ; 1670 x 1.1 = 1837
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { fetchLiveBaseline, fmrQueryUrl, getRentBaseline, safmrQueryUrl, type FetchLike } from "../src/data/hud.js";
import { analyzeDeal } from "../src/tools/analyze_deal.js";
import { estimateRent } from "../src/tools/estimate_rent.js";

const fx = (n: string): unknown => JSON.parse(readFileSync("tests/fixtures/" + n, "utf8"));
const GOLD: [string, number, number, number, number][] = [
  ["75217", 3, 1670, 1503, 1837],
  ["76116", 3, 1960, 1764, 2156],
  ["75070", 3, 2690, 2421, 2959],
  ["75604", 3, 1610, 1449, 1771],
];

describe("estimate_rent offline golden (HUD FY2027)", () => {
  it.each(GOLD)("%s %iBR SAFMR %i -> band %i-%i", async (zip, br, base, lo, hi) => {
    const o = await estimateRent({ zip, bedrooms: br }, { online: false });
    const r = o.result as any;
    expect(r.baseline).toBe(base);
    expect(r.low).toBeUndefined(); // no +-10% band (not a HUD range)
    expect(r.high).toBeUndefined();
    expect(r.benchmark).toMatchObject({ value: base, zip, bedrooms: br, fiscalYear: "FY2027", effectiveDate: "2026-10-01" });
    expect(r.benchmark.sourceUrl).toMatch(/^https:\/\//);
    expect(r.kind).toBe("SAFMR");
    expect(r.label).toBe("HUD (S)AFMR baseline incl. utilities, not a market comp");
    expect(r.vintage).toBe("FY2027");
    expect(o.meta.dataFreshness).toMatch(/FY2027/);
  });
  it("vintage note says FY2027, effective 2026-10-01, Texas only", async () => {
    const o = await estimateRent({ zip: "75217", bedrooms: 2 }, { online: false });
    const t = o.assumptions.join(" ");
    expect(t).toMatch(/Vintage: HUD FY2027.*effective 2026-10-01.*national/);
    expect(t).not.toMatch(/stale/);
  });
  it("ZIP not in snapshot -> null + missing, offline", async () => {
    const o = await estimateRent({ zip: "00000", bedrooms: 2 }, { online: false });
    expect((o.result as any).baseline).toBeNull();
    expect((o.result as any).missing).toMatch(/MSA_SCOUT_ONLINE=1/);
  });
});

describe("live adapter (recorded fixtures)", () => {
  const calls: string[] = [];
  const fakeFetch: FetchLike = async (url) => {
    calls.push(url);
    const body = url.includes("/FeatureServer/1/") ? fx("arcgis_safmr_75217.json") : url.includes("FMR_CODE") ? fx("arcgis_fmr_dallas.json") : { features: [] };
    return { ok: true, status: 200, json: async () => body };
  };
  it("builds the documented query URLs", () => {
    expect(decodeURIComponent(safmrQueryUrl("75217"))).toMatch(/FeatureServer\/1\/query\?where=ID='75217'&outFields=\*&f=json$/);
    expect(decodeURIComponent(fmrQueryUrl("METRO19100M19100"))).toMatch(/FeatureServer\/0\/query\?where=FMR_CODE='METRO19100M19100'/);
    expect(() => safmrQueryUrl("75217' OR 1=1")).toThrow();
  });
  it("SAFMR by ZIP", async () => {
    const b = await fetchLiveBaseline("75217", 3, fakeFetch, "2026-11-30");
    expect(b?.value).toBe(1780);
    expect(b?.kind).toBe("SAFMR");
    expect(b?.origin).toBe("live");
  });
  it("falls back to metro FMR when the SAFMR cell is empty", async () => {
    const empty = structuredClone(fx("arcgis_safmr_75217.json") as any);
    empty.features[0].attributes.SAFMR_3BR = null;
    const f: FetchLike = async (url) => ({ ok: true, status: 200, json: async () => (url.includes("/FeatureServer/1/") ? empty : fx("arcgis_fmr_dallas.json")) });
    const b = await fetchLiveBaseline("75217", 3, f, "2026-11-30");
    expect(b?.kind).toBe("metro-FMR");
    expect(b?.value).toBe(2431);
  });
  it("estimate_rent online: undated live value is NOT used as the benchmark; no dated row -> benchmark omitted", async () => {
    const o = await estimateRent({ zip: "75217", bedrooms: 3 }, { online: true, fetchImpl: fakeFetch, snapshot: { source: "x", fiscalYear: "FY2026", retrievedDate: "x", safmrUrl: "u", fmrUrl: "u", fmrAreas: [], safmrByZip: {} } });
    expect((o.result as any).baseline).toBeNull();
    expect((o.result as any).benchmark).toBeNull();
    expect(o.assumptions.join(" ")).toMatch(/undated value.*no fiscal year/);
  });
  it("online with a dated snapshot row prefers the snapshot (FY2027 1670, not live 1780)", async () => {
    const o = await estimateRent({ zip: "75217", bedrooms: 3 }, { online: true, fetchImpl: fakeFetch });
    expect((o.result as any).baseline).toBe(1670);
    expect((o.result as any).benchmark.fiscalYear).toBe("FY2027");
  });
  it("network failure still returns the snapshot value", async () => {
    const boom: FetchLike = async () => { throw new Error("offline"); };
    const r = await getRentBaseline("75217", 3, { online: true, fetchImpl: boom });
    expect(r.baseline?.origin).toBe("snapshot");
  });
  it("offline never calls fetch", async () => {
    const spy: FetchLike = async () => { throw new Error("must not be called"); };
    const r = await getRentBaseline("75217", 3, { online: false, fetchImpl: spy });
    expect(r.baseline?.value).toBe(1670);
  });
});

describe("analyze_deal with zip + bedrooms", () => {
  it("uses the SAFMR midpoint and says so", async () => {
    const o = await analyzeDeal({ price: 180000, zip: "75217", bedrooms: 3, taxes: 4500, insurance: 2400, rate: 0.07 }, { online: false });
    expect((o.result as any).inputs.rentPerUnitMonthly).toBe(1670);
    expect(o.assumptions.join(" ")).toMatch(/Rent was not provided.*SAFMR midpoint of \$1,670.*75217.*3 BR.*FY2027.*not a market comp/);
    expect(o.meta.upgrade?.url).toBe("https://www.msascout.com/pricing");
  });
  it("errors (no guess) when ZIP has no data", async () => {
    await expect(analyzeDeal({ price: 1, zip: "00000", bedrooms: 3, taxes: 1, insurance: 1, rate: 0.07 }, { online: false })).rejects.toThrow(/unavailable/);
  });
  it("documents the equity-multiple definition", async () => {
    const o = await analyzeDeal({ price: 200000, rent: 2000, taxes: 4000, insurance: 2000, rate: "7%" });
    expect(o.assumptions.join(" ")).toMatch(/Equity multiple = total distributions \/ total contributions; negative annual cash flows count as additional contributions/);
  });
});
