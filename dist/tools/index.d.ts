import type { ZodObject, ZodRawShape } from "zod";
import type { ToolOutput } from "./common.js";
export interface ToolDef {
    name: string;
    /** Agent-facing description: when to use (in user words) -> inputs -> what it does NOT do. */
    description: string;
    schema: ZodObject<ZodRawShape>;
    handler: (input: any) => Promise<ToolOutput>;
    /** True if the tool can make network calls when MSA_SCOUT_ONLINE=1 (drives the MCP openWorldHint annotation). */
    usesNetworkWhenOnline: boolean;
}
export declare const TOOLS: ToolDef[];
