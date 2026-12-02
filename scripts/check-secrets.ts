// SPDX-License-Identifier: AGPL-3.0-only
import { read, walk } from "./lib.js";

const PATTERNS: { re: RegExp; label: string }[] = [
  { re: /\bsk-[A-Za-z0-9_-]{16,}/, label: "sk- key" },
  { re: /\bpk_live_[A-Za-z0-9]+/, label: "pk_live key" },
  { re: /\bAKIA[0-9A-Z]{12,}/, label: "AWS access key id" },
  { re: /(KEY|TOKEN|SECRET)\w*\s*[=:]\s*["']?[A-Za-z0-9+/_-]{24,}={0,2}["']?/i, label: "long value next to KEY/TOKEN" },
  { re: /\b[0-9a-f]{40,}\b/i, label: "long hex string" },
];

const files = walk(".", [], ["node_modules", "dist", ".git", "work", "cache", "package-lock.json"]).filter(
  (f) => !f.endsWith("package-lock.json") && !f.endsWith("check-secrets.ts") && !f.endsWith("LICENSE") &&
      !f.startsWith("scripts/schemas/"), // vendored official MCP schema; its example sha256 digest is not a secret
);
let failed = 0;
for (const f of files) {
  let text: string;
  try {
    text = read(f);
  } catch {
    continue;
  }
  text.split("\n").forEach((line, i) => {
    for (const p of PATTERNS) {
      if (p.re.test(line)) {
        console.error(f + ":" + (i + 1) + " looks like a secret (" + p.label + ")");
        failed++;
      }
    }
  });
}
if (failed) {
  console.error("CHECK-SECRETS FAILED (" + failed + ")");
  process.exit(1);
}
console.log("CHECK-SECRETS ok (" + files.length + " files scanned)");
