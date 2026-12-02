// SPDX-License-Identifier: AGPL-3.0-only
// CHECK-SMITHERY: parse smithery.yaml and assert the fields a stdio server needs (startCommand.type stdio, configSchema,
// commandFunction, exampleConfig). HAND-WRITTEN: Smithery's docs could not be fetched (smithery.ai/docs returned 404 on
// 2026-11-30), so the field list comes from CLAUDE.md, not from the live docs. Uses a minimal parser for this file's shape.
import { read } from "./lib.js";

const y = read("smithery.yaml");
const pkg = JSON.parse(read("package.json")) as { version: string };
const errs: string[] = [];
if (!/^# legacy; Smithery stopped accepting servers Oct 31, 2026/.test(y)) errs.push("smithery.yaml must start with the legacy header comment");
if ((JSON.parse(read("package.json")).files as string[]).includes("smithery.yaml")) errs.push("smithery.yaml must not be in package files");
const fail = (m: string): number => errs.push(m);
const lines = y.split(/\r?\n/).filter((l) => !/^\s*#/.test(l));

const top = lines.filter((l) => /^\S/.test(l)).map((l) => l.replace(/:.*/, ""));
if (!top.includes("startCommand")) fail("missing top-level startCommand");
const block = (key: string, indent: number): string[] | null => {
  const i = lines.findIndex((l) => new RegExp("^ {" + indent + "}" + key + ":").test(l));
  if (i < 0) return null;
  const out: string[] = [];
  for (let j = i + 1; j < lines.length; j++) {
    const l = lines[j] as string;
    if (l.trim() && !new RegExp("^ {" + (indent + 1) + ",}").test(l)) break;
    out.push(l);
  }
  return out;
};
if (!lines.some((l) => /^ {2}type:\s*stdio\s*$/.test(l))) fail("startCommand.type must be stdio");
const cs = block("configSchema", 2);
if (!cs) fail("missing startCommand.configSchema");
else {
  if (!cs.some((l) => /^ {4}type:\s*object/.test(l))) fail("configSchema.type must be object");
  if (!cs.some((l) => /^ {4}properties:/.test(l))) fail("configSchema.properties missing");
}
const cf = block("commandFunction", 2);
if (!cf || !cf.join("\n").trim()) fail("missing startCommand.commandFunction");
else {
  const f = cf.join("\n");
  if (!/command:\s*'npx'/.test(f)) fail("commandFunction must run npx");
  if (!f.includes("msa-scout@" + pkg.version)) fail("commandFunction must pin msa-scout@" + pkg.version);
  if (!/'mcp'/.test(f)) fail("commandFunction args must include 'mcp'");
}
if (!block("exampleConfig", 2)) fail("missing startCommand.exampleConfig");
if (/compare_protest_firms/.test(y)) fail("smithery.yaml names the removed compare_protest_firms tool");

if (errs.length) {
  console.error("CHECK-SMITHERY FAILED:\n- " + errs.join("\n- "));
  process.exit(1);
}
console.log("CHECK-SMITHERY ok (fields asserted from CLAUDE.md; live Smithery docs unreachable)");
