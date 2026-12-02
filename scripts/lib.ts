// SPDX-License-Identifier: AGPL-3.0-only
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";

export function walk(dir: string, exts: string[], skip = ["node_modules", "dist", ".git", "work"]): string[] {
  const res: string[] = [];
  for (const n of readdirSync(dir)) {
    if (skip.includes(n)) continue;
    const p = join(dir, n);
    const s = statSync(p);
    if (s.isDirectory()) res.push(...walk(p, exts, skip));
    else if (exts.length === 0 || exts.some((e) => n.endsWith(e))) res.push(p);
  }
  return res;
}

export const read = (p: string): string => readFileSync(p, "utf8");
