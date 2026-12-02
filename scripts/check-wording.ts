// SPDX-License-Identifier: AGPL-3.0-only
import { analyzeDeal } from "../src/tools/analyze_deal.js";
import { dealMemo } from "../src/tools/deal_memo.js";
import { protestFeeCalculator } from "../src/tools/protest_fee_calculator.js";
import { rentalCheck } from "../src/tools/rental_check.js";
import { insuranceEstimate } from "../src/tools/insurance_estimate.js";
import { landlordCostCut } from "../src/tools/landlord_cost_cut.js";
import { propertyTaxCheck } from "../src/tools/property_tax_check.js";
import { TOOLS } from "../src/tools/index.js";
import { read, walk } from "./lib.js";
import { findBanned, findCombinedTotal, findInsuranceDollar, stringValues } from "../src/data/wording.js";
import { existsSync } from "node:fs";

const files = [
  ...walk("src", [".ts"]),
  ...walk("skill", []),
  ...walk("examples", []),
  ...walk("tests/golden", []),
  "README.md", "CHANGELOG.md", "PLAN3.md", "PLAN4.md", "data/insurance_levers.json", "llms.txt", "llms-full.txt", "RELEASE_CHECKLIST.md", "src/hosted/README.md", "server.json", "smithery.yaml",
];

// Also scan live tool output (stdout) for the three examples.
const outputs: { name: string; text: string; json?: unknown }[] = [];
const pushJson = (name: string, v: unknown): void => { outputs.push({ name, text: "", json: v }); };
for (const ex of ["dfw_75217_sfr", "dfw_76116_duplex", "dfw_75070_sfr"]) {
  const d = await analyzeDeal(JSON.parse(read("examples/" + ex + ".json")));
  pushJson("analyze_deal:" + ex, d);
  const m = await dealMemo({ deal: d as unknown as Record<string, unknown> });
  outputs.push({ name: "deal_memo:" + ex, text: (m.result as { markdown: string }).markdown });
}
for (const ex of ["dfw_75217_sfr", "dfw_76116_duplex", "dfw_75070_sfr", "etx_longview_sfr"]) {
  const r = await rentalCheck(JSON.parse(read("examples/" + ex + ".json")));
  pushJson("rental_check:" + ex, r);
  outputs.push({ name: "rental_check memo:" + ex, text: String((r.result as { memo: string }).memo) });
}
// incomplete path too
pushJson("rental_check:incomplete", await rentalCheck({ price: 150000, rent: 1500 }));
pushJson("protest_fee_calculator", await protestFeeCalculator({ valueReduction: { low: 20000, mid: 30000, high: 40000 }, taxRate: 0.022 }));
// v0.3 national outputs (restricted NAIC data is used here when present locally).
const tax = { assessedValue: 330000, noticeMarketValue: 330000, marketValue: 300000 };
for (const z of ["33602", "43206", "10001", "94110", "30318", "75217"]) {
  pushJson("property_tax_check:" + z, await propertyTaxCheck({ zip: z, ...tax }));
  pushJson("insurance_estimate:" + z, await insuranceEstimate({ zip: z, dwellingCoverage: 300000, currentPremium: 3000, roofAge: 18, deductible: 1000 }));
  pushJson("landlord_cost_cut:" + z, await landlordCostCut({ zip: z, ...tax, currentPremium: 3000, dwellingCoverage: 300000 }));
}
pushJson("landlord_cost_cut:empty", await landlordCostCut({}));
pushJson("rental_check:national", await rentalCheck({ zip: "43206", bedrooms: 3, price: 150000, downPct: 0.25, rate: 0.07 }));
for (const t of TOOLS) outputs.push({ name: "description:" + t.name, text: t.description });

let failed = 0;
const fail = (name: string, what: string, snippet: string): void => {
  console.error(name + " banned phrase [" + what + "]: ..." + snippet + "...");
  failed++;
};
// Text blobs (files, markdown, HTML): whole text, normalized (case, hyphens, whitespace, line breaks, tags).
const scanText = (name: string, text: string): void => {
  for (const f of [...findBanned(text), ...findCombinedTotal(text)]) fail(name, f.rule, f.snippet);
};
// JSON outputs: every string value on its own; insurance actions additionally get the dollar/percent guard.
const scanJson = (name: string, v: unknown): void => {
  for (const s of stringValues(v)) scanText(name, s);
  const acts = (v as { result?: { actions?: { category?: string }[] } })?.result?.actions;
  for (const a of acts ?? []) if (a.category === "insurance") for (const f of findInsuranceDollar(stringValues(a).join("\n"))) fail(name, f.rule, f.snippet);
};
for (const f of files) {
  try {
    scanText(f, read(f));
  } catch {
    /* optional file not present yet */
  }
}
for (const o of outputs) {
  if (o.json !== undefined) scanJson(o.name, o.json);
  else scanText(o.name, o.text);
}
// The sample memo from the fulfillment kit (HTML), when present.
const sample = "../rollout/fulfillment/sample_columbus/memo.html";
if (existsSync(sample)) scanText("sample memo", read(sample));
if (failed) {
  console.error("CHECK-WORDING FAILED (" + failed + ")");
  process.exit(1);
}
console.log("CHECK-WORDING ok (" + files.length + " files + " + outputs.length + " outputs)");
