// SPDX-License-Identifier: AGPL-3.0-only
// CHECK-PACK: `npm pack --dry-run` must list dist/, README, LICENSE, llms.txt, skill/ and nothing sensitive.
import { execFileSync } from "node:child_process";

const raw = execFileSync("npm", ["pack", "--dry-run", "--json"], { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] });
const info = JSON.parse(raw) as { files: { path: string }[] }[];
const files = (info[0]?.files ?? []).map((f) => f.path);
const errs: string[] = [];
const has = (re: RegExp): boolean => files.some((f) => re.test(f));

for (const [label, re] of [
  ["dist/cli.js", /^dist\/cli\.js$/], ["dist/mcp.js", /^dist\/mcp\.js$/], ["README.md", /^README\.md$/], ["LICENSE", /^LICENSE$/],
  ["llms.txt", /^llms\.txt$/], ["llms-full.txt", /^llms-full\.txt$/], ["skill/msa-scout-deals/SKILL.md", /^skill\/msa-scout-deals\/SKILL\.md$/],
  ["server.json", /^server\.json$/], ["data/snapshots/hud_fy2027_national.json", /^data\/snapshots\/hud_fy2027_national\.json$/], ["data/insurance_levers.json", /^data\/insurance_levers\.json$/], ["data/insurance_rates.json", /^data\/insurance_rates\.json$/], ["data/snapshots/hud_fmr_safmr_fy2027_tx.json", /^data\/snapshots\/hud_fmr_safmr_fy2027_tx\.json$/],
] as [string, RegExp][]) if (!has(re)) errs.push("missing from package: " + label);

const forbidden: [string, RegExp][] = [
  ["data/restricted (CHECK-PACK-RESTRICTED)", /^data\/restricted\//], ["node_modules", /(^|\/)node_modules\//], ["tests/", /^tests\//], ["scripts/", /^scripts\//], ["work/", /^work\//],
  ["env files", /(^|\/)\.env/], ["data/cache", /^data\/cache\//], ["agent prompts", /^prompt\d*\.txt$|^run_claude\.sh$/],
  ["key/pem files", /\.(pem|key|p12)$/], ["source maps of tests", /\.test\./],
];
for (const [label, re] of forbidden) if (has(re)) errs.push("must not be packaged: " + label + " (" + files.filter((f) => re.test(f)).slice(0, 3).join(", ") + ")");

if (errs.length) {
  console.error("CHECK-PACK FAILED:\n- " + errs.join("\n- "));
  process.exit(1);
}
console.log("CHECK-PACK ok (" + files.length + " files; no tests, scripts, work/, caches or secrets)");
