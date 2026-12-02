// SPDX-License-Identifier: AGPL-3.0-only
// Live FEMA NFHL point check. NOT part of `npm test` (needs network). Run: MSA_SCOUT_ONLINE=1 npx tsx scripts/live-flood-check.ts
import { nfhlFloodZone } from "../src/tools/insurance_estimate.js";

if (process.env.MSA_SCOUT_ONLINE !== "1") {
  console.log("Offline: set MSA_SCOUT_ONLINE=1 to run the live FEMA check. Nothing was queried.");
  process.exit(0);
}
const points: { name: string; lat: number; lon: number; expected: string }[] = [
  { name: "St. Petersburg FL", lat: 27.8155, lon: -82.6003, expected: "AE" },
  { name: "Houston TX", lat: 29.7604, lon: -95.3698, expected: "X" },
  { name: "Columbus OH", lat: 40.0, lon: -83.0, expected: "X" },
  { name: "Tampa FL", lat: 27.9506, lon: -82.4572, expected: "(not specified)" },
];
console.log("FEMA NFHL live check " + new Date().toISOString() + " (timeout 12 s, one retry)");
let failures = 0;
for (const p of points) {
  const t0 = Date.now();
  try {
    const r = await nfhlFloodZone(p.lat, p.lon);
    const zone = r ? String(r.floodZone) : "no polygon";
    const flag = p.expected.startsWith("(") ? "" : zone === p.expected ? " OK" : " MISMATCH";
    if (flag === " MISMATCH") failures++;
    console.log(p.name.padEnd(18) + " " + p.lat + "," + p.lon + "  zone=" + zone + "  expected=" + p.expected + flag + "  (" + (Date.now() - t0) + " ms)" + (r ? "  " + JSON.stringify(r) : ""));
  } catch (e) {
    failures++;
    console.log(p.name.padEnd(18) + " " + p.lat + "," + p.lon + "  FAILED: " + (e instanceof Error ? e.message : String(e)) + "  (" + (Date.now() - t0) + " ms)");
  }
}
console.log(failures ? failures + " point(s) failed or mismatched." : "All points returned.");
