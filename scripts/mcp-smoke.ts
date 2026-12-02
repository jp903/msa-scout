// SPDX-License-Identifier: AGPL-3.0-only
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";

const transport = new StdioClientTransport({
  command: "npx",
  args: ["tsx", "src/mcp.ts"],
  env: { PATH: process.env.PATH ?? "", HOME: process.env.HOME ?? "" }, // no keys, offline mode
});
const client = new Client({ name: "smoke", version: "0.0.0" });
try {
  await client.connect(transport);
  const { tools } = await client.listTools();
  const names = tools.map((t) => t.name).sort();
  console.log("tools:", names.join(", "));
  if (names.length !== 12) throw new Error("expected 12 tools, got " + names.length);
  if (!names.includes("landlord_cost_cut") || !names.includes("property_tax_check")) throw new Error("missing v0.3 tools");
  if (!names.includes("rental_check") || !names.includes("protest_fee_calculator") || names.includes("compare_protest_firms")) throw new Error("unexpected tool names");
  for (const t of tools) {
    if (t.annotations?.readOnlyHint !== true || t.annotations?.openWorldHint !== false) throw new Error("bad annotations on " + t.name);
  }
  const res = await client.callTool({
    name: "analyze_deal",
    arguments: { price: 200000, rent: 2000, taxes: 4000, insurance: 2000, rate: "7%" },
  });
  const text = (res.content as { type: string; text: string }[])[0]?.text ?? "";
  const parsed = JSON.parse(text);
  if (res.isError || typeof parsed.result?.capRate !== "number" || !parsed.disclaimer || !Array.isArray(parsed.assumptions) || parsed.meta?.tier !== "local-free") {
    throw new Error("analyze_deal returned unexpected output: " + text.slice(0, 300));
  }
  console.log("analyze_deal ok: capRate=" + parsed.result.capRate + " meetsBuyBox=" + parsed.result.buyBox.meetsBuyBox);
  const rc = await client.callTool({
    name: "rental_check",
    arguments: { price: 200000, rent: 2000, taxes: 4000, insurance: 2000, rate: "7%", downPct: 0.25 },
  });
  const rcParsed = JSON.parse((rc.content as { type: string; text: string }[])[0]?.text ?? "{}");
  const rr = rcParsed.result;
  if (rc.isError || rr?.status !== "complete" || typeof rr.breakEvenRent?.monthlyRentPerUnit !== "number" || !rr.dealKiller?.shocks?.length || typeof rr.memo !== "string" || !rcParsed.disclaimer || !Array.isArray(rcParsed.assumptions)) {
    throw new Error("rental_check returned unexpected output: " + JSON.stringify(rcParsed).slice(0, 300));
  }
  console.log("rental_check ok: breakEvenRent=" + rr.breakEvenRent.monthlyRentPerUnit + " maxOffer=" + rr.maxOfferAtHurdle.price);
  const call = async (name: string, args: Record<string, unknown>): Promise<any> => { // eslint-disable-line @typescript-eslint/no-explicit-any
    const r = await client.callTool({ name, arguments: args });
    const p = JSON.parse((r.content as { type: string; text: string }[])[0]?.text ?? "{}");
    if (r.isError || !p.disclaimer || !Array.isArray(p.assumptions) || !p.result) throw new Error(name + " returned unexpected output: " + JSON.stringify(p).slice(0, 300));
    return p;
  };
  const ptc = await call("property_tax_check", { zip: "33602", assessedValue: 330000, noticeMarketValue: 330000, marketValue: 300000 });
  if (ptc.result.assessment?.gapLevel !== "gap-10pct-or-more") throw new Error("property_tax_check flag unexpected");
  console.log("property_tax_check ok: flag=" + ptc.result.assessment.flag);
  const lcc = await call("landlord_cost_cut", { zip: "33602", assessedValue: 330000, noticeMarketValue: 330000, marketValue: 300000, currentPremium: 3000, dwellingCoverage: 300000 });
  if (!Array.isArray(lcc.result.actions) || !lcc.result.actions.length || !lcc.result.totals) throw new Error("landlord_cost_cut output unexpected");
  console.log("landlord_cost_cut ok: " + lcc.result.actions.length + " actions");
  await client.close();
  console.log("MCP smoke ok");
} catch (e) {
  console.error("MCP smoke FAILED:", e instanceof Error ? e.message : e);
  await client.close().catch(() => undefined);
  process.exit(1);
}
