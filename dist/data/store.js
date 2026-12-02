// SPDX-License-Identifier: AGPL-3.0-only
import { readFileSync, writeFileSync, mkdirSync, existsSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
const here = dirname(fileURLToPath(import.meta.url));
export const DATA_DIR = join(here, "..", "..", "data");
export const isOnline = () => process.env.MSA_SCOUT_ONLINE === "1";
export function readData(relPath) {
    return JSON.parse(readFileSync(join(DATA_DIR, relPath), "utf8"));
}
export function readCache(name) {
    const p = join(DATA_DIR, "cache", name);
    if (!existsSync(p))
        return null;
    try {
        return JSON.parse(readFileSync(p, "utf8"));
    }
    catch {
        return null;
    }
}
export function writeCache(name, value) {
    const dir = join(DATA_DIR, "cache");
    mkdirSync(dir, { recursive: true });
    writeFileSync(join(dir, name), JSON.stringify(value, null, 2));
}
