// SPDX-License-Identifier: AGPL-3.0-only
import { z } from "zod";
import { out, type ToolOutput } from "./common.js";
import { scoreMarketSchema, scoreMarketTool } from "./score_market.js";

export const compareZipsSchema = z.object({
  zips: z.array(scoreMarketSchema.extend({ zip: z.string() })).min(1).describe("Each entry: zip plus optional msa and market components"),
});
export type CompareZipsInput = z.input<typeof compareZipsSchema>;

export async function compareZips(raw: CompareZipsInput): Promise<ToolOutput<Record<string, unknown>>> {
  const i = compareZipsSchema.parse(raw);
  const rows: { zip: string; score: number | null; missing: string[]; dataComplete: boolean }[] = [];
  const sources: string[] = [];
  let assumptions: string[] = [];
  for (const z of i.zips) {
    const r = await scoreMarketTool(z);
    const res = r.result as { score: number | null; missing: string[] };
    rows.push({ zip: z.zip, score: res.score, missing: res.missing, dataComplete: res.missing.length === 0 });
    sources.push(...r.sources);
    assumptions = r.assumptions;
  }
  rows.sort((a, b) => (b.score ?? -1) - (a.score ?? -1));
  return out({ table: rows, note: "Sorted by score (highest first); rows with missing components are re-weighted and flagged. Scores are not comparable when different components are missing." }, assumptions, sources, { dataFreshness: "Unemployment from the BLS snapshot (or live when MSA_SCOUT_ONLINE=1); all other components are values you supplied." });
}
