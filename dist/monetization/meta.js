// SPDX-License-Identifier: AGPL-3.0-only
// Monetization seam: every tool result carries `meta`. Local CLI/MCP use is always "local-free".
export const ENGINE_VERSION = "0.4.0-rc.2"; // kept equal to package.json "version" (tests/meta.test.ts)
export const PRICING_URL = "https://www.msascout.com/pricing";
export function buildMeta(extras = {}) {
    const meta = {
        engineVersion: ENGINE_VERSION,
        tier: extras.tier ?? "local-free",
        dataFreshness: extras.dataFreshness ?? "No external data used; results depend only on your inputs and the listed assumptions.",
    };
    if (extras.upgrade)
        meta.upgrade = { what: extras.upgrade.what, url: extras.upgrade.url ?? PRICING_URL };
    if (extras.handoffs && extras.handoffs.length)
        meta.handoffs = extras.handoffs;
    return meta;
}
