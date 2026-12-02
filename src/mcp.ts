#!/usr/bin/env node
// SPDX-License-Identifier: AGPL-3.0-only
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { ENGINE_VERSION } from "./monetization/meta.js";
import { TOOLS } from "./tools/index.js";

const server = new McpServer({ name: "msa-scout", version: ENGINE_VERSION });
const online = process.env.MSA_SCOUT_ONLINE === "1";

for (const t of TOOLS) {
  server.registerTool(
    t.name,
    {
      description: t.description,
      inputSchema: t.schema.shape,
      // Read-only always; open-world only when live network lookups are enabled and the tool can use them.
      annotations: { readOnlyHint: true, openWorldHint: online && t.usesNetworkWhenOnline },
    },
    async (args: unknown) => {
      try {
        const res = await t.handler(args);
        return { content: [{ type: "text" as const, text: JSON.stringify(res, null, 2) }] };
      } catch (e) {
        return { isError: true, content: [{ type: "text" as const, text: JSON.stringify({ error: e instanceof Error ? e.message : String(e) }) }] };
      }
    },
  );
}

await server.connect(new StdioServerTransport());
