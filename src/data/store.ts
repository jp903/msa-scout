// SPDX-License-Identifier: AGPL-3.0-only
import { readFileSync, writeFileSync, mkdirSync, existsSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
export const DATA_DIR = join(here, "..", "..", "data");

export const isOnline = (): boolean => process.env.MSA_SCOUT_ONLINE === "1";

export function readData<T>(relPath: string): T {
  return JSON.parse(readFileSync(join(DATA_DIR, relPath), "utf8")) as T;
}

export function readCache<T>(name: string): T | null {
  const p = join(DATA_DIR, "cache", name);
  if (!existsSync(p)) return null;
  try {
    return JSON.parse(readFileSync(p, "utf8")) as T;
  } catch {
    return null;
  }
}

export function writeCache(name: string, value: unknown): void {
  const dir = join(DATA_DIR, "cache");
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, name), JSON.stringify(value, null, 2));
}

export interface Sourced<T> {
  value: T | null;
  source: string | null;
  asOf: string | null;
  retrievedDate: string | null;
  origin: "live" | "cache" | "snapshot" | "missing";
  missing?: string;
}
