// SPDX-License-Identifier: AGPL-3.0-only
// CHECK-SCHEMA: validate server.json against the OFFICIAL MCP Registry server.json schema (2025-12-11, saved in
// scripts/schemas/, fetched from static.modelcontextprotocol.io) with a real JSON-Schema validator (ajv + ajv-formats),
// then check cross-file consistency.
import { createRequire } from "node:module";
import { read } from "./lib.js";

const require = createRequire(import.meta.url);
const Ajv = require("ajv").default ?? require("ajv");
const addFormats = require("ajv-formats").default ?? require("ajv-formats");

const SCHEMA_URL = "https://static.modelcontextprotocol.io/schemas/2025-12-11/server.schema.json";
const errs: string[] = [];
const fail = (m: string): number => errs.push(m);

const schema = JSON.parse(read("scripts/schemas/server.schema.2025-12-11.json"));
const server = JSON.parse(read("server.json")) as Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any
const pkg = JSON.parse(read("package.json")) as Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any

const ajv = new Ajv({ allErrors: true, strict: false });
addFormats(ajv);
const validate = ajv.compile(schema);
if (server.$schema !== SCHEMA_URL) fail("server.json $schema must be " + SCHEMA_URL);
if (!validate(server)) for (const e of validate.errors ?? []) fail("schema: " + (e.instancePath || "/") + " " + e.message);

if (pkg.mcpName !== server.name) fail("package.json mcpName (" + pkg.mcpName + ") must equal server.json name (" + server.name + ")");
if (pkg.version !== server.version) fail("package.json version must equal server.json version");
// v0.4: "private" removed because `npm publish --dry-run` fails on private packages. Publishing stays gated by rollout/PUBLISH_CHECKLIST.md.
if (pkg.private === true) fail('package.json must not be "private": true (needed for npm publish --dry-run)');
const glama = JSON.parse(read("glama.json")) as Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any
if (glama.$schema !== "https://glama.ai/mcp/schemas/server.json") fail("glama.json $schema must be https://glama.ai/mcp/schemas/server.json");
if (!Array.isArray(glama.maintainers) || glama.maintainers.length === 0) fail("glama.json needs a maintainers array");
if (!(pkg.files as string[]).includes("glama.json")) fail("glama.json must be in package.json files");
if ((pkg.files as string[]).includes("smithery.yaml")) fail("smithery.yaml must not be packaged (legacy)");
for (const [i, p] of (server.packages ?? []).entries()) {
  if (p.version !== pkg.version) fail("packages[" + i + "].version must equal package version " + pkg.version);
  if (p.registryType === "npm" && p.identifier !== pkg.name) fail("packages[" + i + "].identifier must equal package.json name");
  const args = (p.packageArguments ?? []).map((a: { value?: string }) => a.value);
  if (!args.includes("mcp")) fail("packages[" + i + "].packageArguments must include 'mcp'");
}
if (/(sk-|pk_live|AKIA)/.test(JSON.stringify(server))) fail("server.json looks like it contains a key");

if (errs.length) {
  console.error("CHECK-SCHEMA FAILED:\n- " + errs.join("\n- "));
  process.exit(1);
}
console.log("CHECK-SCHEMA ok (ajv + ajv-formats against the official 2025-12-11 schema; mcpName, versions, pinned args consistent)");
