// SPDX-License-Identifier: AGPL-3.0-only
import { isOnline, readCache, readData, writeCache, type Sourced } from "./store.js";

const URL_CSV = "https://fred.stlouisfed.org/graph/fredgraph.csv?id=MORTGAGE30US";
const SERIES_URL = "https://fred.stlouisfed.org/series/MORTGAGE30US";

interface Snap {
  date: string;
  value: number;
  retrievedDate: string;
}

export function parseFredCsv(csv: string): { date: string; value: number } | null {
  const rows = csv.trim().split(/\r?\n/).slice(1).map((l) => l.split(","));
  for (let i = rows.length - 1; i >= 0; i--) {
    const r = rows[i] as string[];
    const v = Number(r[1]);
    if (r[1] && r[1] !== "." && Number.isFinite(v)) return { date: r[0] as string, value: v };
  }
  return null;
}

/** Latest 30-yr mortgage rate as a decimal (0.07 = 7%). Live only when MSA_SCOUT_ONLINE=1. */
export async function mortgageRate30(): Promise<Sourced<number>> {
  if (isOnline()) {
    try {
      const res = await fetch(URL_CSV);
      if (res.ok) {
        const p = parseFredCsv(await res.text());
        if (p) {
          const out = { date: p.date, value: p.value / 100, retrievedDate: new Date().toISOString().slice(0, 10) };
          writeCache("fred_mortgage30us.json", out);
          return { value: out.value, source: SERIES_URL, asOf: out.date, retrievedDate: out.retrievedDate, origin: "live" };
        }
      }
    } catch {
      /* fall through to cache/snapshot */
    }
    const c = readCache<{ date: string; value: number; retrievedDate: string }>("fred_mortgage30us.json");
    if (c) return { value: c.value, source: SERIES_URL, asOf: c.date, retrievedDate: c.retrievedDate, origin: "cache" };
  }
  try {
    const s = readData<Snap>("snapshots/fred_mortgage30us.json");
    return { value: s.value / 100, source: SERIES_URL, asOf: s.date, retrievedDate: s.retrievedDate, origin: "snapshot" };
  } catch {
    return { value: null, source: null, asOf: null, retrievedDate: null, origin: "missing", missing: "30-yr mortgage rate unavailable" };
  }
}
