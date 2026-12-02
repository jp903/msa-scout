#!/usr/bin/env node
// SPDX-License-Identifier: AGPL-3.0-only
import { readFileSync } from "node:fs";
import { TOOLS } from "./tools/index.js";

function usage(): string {
  return [
    "Usage: msa-scout <command> [--file input.json] [--key value ...] [--md]   (or: msa-scout mcp to start the MCP stdio server)",
    "Commands: " + TOOLS.map((t) => t.name.replace(/_/g, "-")).join(", "),
    "Percent flags accept 25% or 0.25. --md prints the Markdown memo (deal-memo only).",
  ].join("\n");
}

function coerce(v: string): unknown {
  if (v === "true") return true;
  if (v === "false") return false;
  if (/^-?\d+(\.\d+)?$/.test(v)) return Number(v);
  return v; // strings such as "25%" are handled by the tools
}

export function parseArgs(argv: string[]): { cmd: string | undefined; input: Record<string, unknown>; md: boolean; file?: string } {
  const [cmd, ...rest] = argv;
  const input: Record<string, unknown> = {};
  let md = false;
  let file: string | undefined;
  for (let i = 0; i < rest.length; i++) {
    const a = rest[i] as string;
    if (a === "--md") md = true;
    else if (a === "--file") file = rest[++i];
    else if (a.startsWith("--")) {
      const key = a.slice(2);
      const val = rest[++i] ?? "true";
      input[key] = key === "zip" || key === "county" ? val : coerce(val); // ZIPs are strings, never numbers
    }
  }
  return { cmd, input, md, file };
}

async function main(): Promise<void> {
  if (process.argv[2] === "mcp") {
    // `npx -y msa-scout mcp` starts the MCP stdio server (same as the msa-scout-mcp bin).
    await import("./mcp.js");
    return;
  }
  const { cmd, input, md, file } = parseArgs(process.argv.slice(2));
  if (!cmd || cmd === "--help" || cmd === "help") {
    console.log(usage());
    return;
  }
  const tool = TOOLS.find((t) => t.name === cmd.replace(/-/g, "_"));
  if (!tool) {
    console.error("Unknown command: " + cmd + "\n" + usage());
    process.exitCode = 2;
    return;
  }
  let data: Record<string, unknown> = { ...input };
  if (file) data = { ...(JSON.parse(readFileSync(file, "utf8")) as Record<string, unknown>), ...input };
  // deal-memo convenience: a file holding raw deal inputs or an analyze-deal output is treated as the `deal` input.
  if (tool.name === "deal_memo" && data.deal === undefined && (data.result !== undefined || data.price !== undefined)) data = { deal: data };
  try {
    const res = await tool.handler(data);
    if (md && tool.name === "deal_memo") console.log((res.result as { markdown: string }).markdown);
    else console.log(JSON.stringify(res, null, 2));
  } catch (e) {
    console.error(JSON.stringify({ error: e instanceof Error ? e.message : String(e) }));
    process.exitCode = 1;
  }
}

await main();
