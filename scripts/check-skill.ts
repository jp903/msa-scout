// SPDX-License-Identifier: AGPL-3.0-only
// CHECK-SKILL: SKILL.md frontmatter validated against the Agent Skills specification (agentskills.io/specification).
// HAND-WRITTEN, spec-derived validator (the official `skills-ref` is a Python reference library that is not installed here).
// Rules: name 1-64 chars, lowercase letters/digits/hyphens, no leading/trailing/consecutive hyphens, equals the folder name;
// description 1-1024 chars; compatibility <= 500; only known frontmatter keys; plus a trigger-phrase requirement from CLAUDE.md.
import { existsSync } from "node:fs";
import { basename, dirname } from "node:path";
import { read } from "./lib.js";

const file = "skill/msa-scout-deals/SKILL.md";
const errs: string[] = [];
const fail = (m: string): number => errs.push(m);

if (!existsSync(file)) fail(file + " not found");
const text = existsSync(file) ? read(file) : "";
const m = /^---\r?\n([\s\S]*?)\r?\n---\r?\n/.exec(text);
if (!m) fail("missing YAML frontmatter");
const fm: Record<string, string> = {};
for (const line of (m?.[1] ?? "").split(/\r?\n/)) {
  const kv = /^([A-Za-z-]+):\s*(.*)$/.exec(line);
  if (kv) fm[kv[1] as string] = (kv[2] as string).replace(/^["']|["']$/g, "");
}
const ALLOWED = ["name", "description", "license", "compatibility", "metadata", "allowed-tools"];
for (const k of Object.keys(fm)) if (!ALLOWED.includes(k)) fail("unknown frontmatter key: " + k);

const name = fm.name ?? "";
if (!name) fail("name is required");
if (name.length < 1 || name.length > 64) fail("name must be 1-64 characters");
if (!/^[a-z0-9]+(-[a-z0-9]+)*$/.test(name)) fail("name must be lowercase letters/digits/hyphens, no leading, trailing or consecutive hyphens");
if (name !== basename(dirname(file))) fail("name must equal the folder name (" + basename(dirname(file)) + ")");
const desc = fm.description ?? "";
if (!desc) fail("description is required");
if (desc.length > 1024) fail("description must be <= 1024 characters (is " + desc.length + ")");
if ((fm.compatibility ?? "").length > 500) fail("compatibility must be <= 500 characters");
for (const phrase of ["rental", "cash-flow", "offer"]) if (!new RegExp(phrase, "i").test(desc)) fail("description should include the trigger phrase '" + phrase + "'");
if (!/rental_check|rental-check/.test(text)) fail("SKILL.md must mention rental_check");
if (/compare[-_]protest[-_]firms/.test(text)) fail("SKILL.md still names the removed compare_protest_firms tool");

if (errs.length) {
  console.error("CHECK-SKILL FAILED:\n- " + errs.join("\n- "));
  process.exit(1);
}
console.log("CHECK-SKILL ok (hand-written spec-derived validator; description " + desc.length + "/1024 chars)");
