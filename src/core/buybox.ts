// SPDX-License-Identifier: AGPL-3.0-only
export type PropertyClass = "A" | "B" | "C";

export const DEFAULT_CAP_FRAME: Record<PropertyClass, number> = { A: 0.05, B: 0.06, C: 0.07 };
export const DEFAULT_COC_HURDLE = 0.06;
export const DEFAULT_IRR_HURDLE = 0.15;

export interface BuyBoxInput {
  propertyClass: PropertyClass;
  capRate: number | null;
  cashOnCashYear1: number | null;
  irr: number | null;
  cocHurdle?: number;
  irrHurdle?: number;
  capFrame?: Partial<Record<PropertyClass, number>>;
}

export interface BuyBoxTest {
  test: string;
  value: number | null;
  threshold: number;
  pass: boolean | null; // null = could not be evaluated
  note?: string;
}

export interface BuyBoxResult {
  meetsBuyBox: boolean;
  tests: BuyBoxTest[];
  capRateFrame: {
    propertyClass: PropertyClass;
    frame: number;
    goingInCap: number | null;
    position: "above" | "below" | "at" | "unknown";
  };
  summary: string;
}

const EPS = 1e-12;
const pctTxt = (x: number): string => String(Number((x * 100).toFixed(2))) + "%";
export const NOT_A_VERDICT = "These are model benchmarks, not a verdict on whether to keep or sell.";

/** Illustrative return-target framing (never a verdict). */
export function returnTargetSummary(tests: BuyBoxTest[], coc: number, irrH: number): string {
  const head = "Compared with illustrative return targets (cash-on-cash " + pctTxt(coc) + ", 10-yr IRR " + pctTxt(irrH) + "; your own targets may differ): ";
  const [a, b] = tests;
  if (tests.some((t) => t.pass === null)) return head + "could not be fully compared: at least one measure is missing an input (see missing inputs). " + NOT_A_VERDICT;
  const word = (t: BuyBoxTest | undefined): string => (t?.pass ? "at or above" : "below");
  const body = a?.pass === b?.pass ? word(a) + " both" : word(a) + " cash-on-cash, " + word(b) + " IRR";
  return head + body + ". " + NOT_A_VERDICT;
}

export function evaluateBuyBox(i: BuyBoxInput): BuyBoxResult {
  const coc = i.cocHurdle ?? DEFAULT_COC_HURDLE;
  const irrH = i.irrHurdle ?? DEFAULT_IRR_HURDLE;
  const frame = i.capFrame?.[i.propertyClass] ?? DEFAULT_CAP_FRAME[i.propertyClass];
  const ge = (v: number | null, t: number): boolean | null => (v === null ? null : v >= t - EPS);
  const tests: BuyBoxTest[] = [
    { test: "year-1 cash-on-cash >= hurdle", value: i.cashOnCashYear1, threshold: coc, pass: ge(i.cashOnCashYear1, coc) },
    {
      test: "10-yr levered IRR >= hurdle", value: i.irr, threshold: irrH, pass: ge(i.irr, irrH),
      note: i.irr === null ? "IRR could not be computed (no sign change in cash flows)" : undefined,
    },
  ];
  let position: "above" | "below" | "at" | "unknown" = "unknown";
  if (i.capRate !== null) position = Math.abs(i.capRate - frame) < EPS ? "at" : i.capRate > frame ? "above" : "below";
  const meets = tests.every((t) => t.pass === true); // machine-readable flag only; user-facing text is the return-target summary
  return {
    meetsBuyBox: meets,
    tests,
    capRateFrame: { propertyClass: i.propertyClass, frame, goingInCap: i.capRate, position },
    summary: returnTargetSummary(tests, coc, irrH),
  };
}
