// SPDX-License-Identifier: AGPL-3.0-only
// Pure rental_check math: break-even rent, max offer at hurdle, one-at-a-time shocks. No I/O.
import { evaluateBuyBox, type PropertyClass } from "./buybox.js";
import { evaluateDeal, type DealParams } from "./deal.js";
import { npv } from "./finance.js";

const EPS = 1e-12;

/**
 * Monthly rent PER UNIT at which year-1 cash flow after debt service = 0.
 * CF1 = EGI x (1 - mgmt - repairs - capex) - (taxes + insurance + HOA) - DS = 0, with EGI = rent x units x 12 x (1 - vacancy)
 * => rent = (taxes + insurance + HOA + DS) / (units x 12 x (1 - vacancy) x (1 - mgmt - repairs - capex)).
 * Returns null if the denominator is not positive.
 */
export function breakEvenRent(p: DealParams): number | null {
  const denom = p.units * 12 * (1 - p.vacancy) * (1 - p.mgmt - p.repairs - p.capex);
  if (!(denom > 0)) return null;
  const ds = evaluateDeal(p).ds;
  return (p.taxes + p.insurance + p.hoa + ds) / denom;
}

export interface HurdleCheck {
  cocOk: boolean;
  irrOk: boolean;
}

/** Year-1 CoC (total cash invested) >= hurdle, and IRR >= hurdle evaluated as NPV at the hurdle rate >= 0. */
export function hurdlesAt(p: DealParams, cocHurdle: number, irrHurdle: number): HurdleCheck {
  const ev = evaluateDeal(p);
  return {
    cocOk: ev.coc !== null && ev.coc >= cocHurdle - EPS,
    irrOk: npv(irrHurdle, ev.proj.cashFlows) >= -EPS,
  };
}

export const PRICE_STEP = 100;

export interface MaxOffer {
  price: number | null;
  binding: "cashOnCash" | "irr" | "both" | null;
  reason: string | null;
}

/**
 * Highest price (to the nearest $100, rounded down) at which BOTH hurdles are met, other inputs fixed;
 * down payment, closing costs and the loan scale with price. Bisection over whole $100 steps.
 */
export function maxOfferAtHurdle(p: DealParams, cocHurdle: number, irrHurdle: number): MaxOffer {
  const meets = (units: number): boolean => {
    const h = hurdlesAt({ ...p, price: units * PRICE_STEP }, cocHurdle, irrHurdle);
    return h.cocOk && h.irrOk;
  };
  if (!meets(1)) {
    return { price: null, binding: null, reason: "No positive price meets both hurdles with the other inputs held fixed (even at $" + PRICE_STEP + ")." };
  }
  let lo = 1;
  let hi = Math.max(2, Math.ceil(p.price / PRICE_STEP) * 2);
  let guard = 0;
  while (meets(hi) && guard++ < 24) {
    lo = hi;
    hi *= 2;
  }
  if (meets(hi)) {
    return { price: null, binding: null, reason: "Both hurdles were still met at the largest price searched ($" + hi * PRICE_STEP + "); no upper bound found." };
  }
  while (hi - lo > 1) {
    const mid = Math.floor((lo + hi) / 2);
    if (meets(mid)) lo = mid;
    else hi = mid;
  }
  const next = hurdlesAt({ ...p, price: hi * PRICE_STEP }, cocHurdle, irrHurdle);
  const binding = !next.cocOk && !next.irrOk ? "both" : !next.cocOk ? "cashOnCash" : "irr";
  return { price: lo * PRICE_STEP, binding, reason: null };
}

export interface Shock {
  id: string;
  label: string;
  apply: (p: DealParams) => DealParams;
}

/** Fixed, documented one-at-a-time shocks. */
export const SHOCKS: Shock[] = [
  { id: "rent-10pct", label: "Rent -10%", apply: (p) => ({ ...p, rentPerUnit: p.rentPerUnit * 0.9 }) },
  { id: "vacancy-plus-5pts", label: "Vacancy +5 percentage points", apply: (p) => ({ ...p, vacancy: p.vacancy + 0.05 }) },
  { id: "rate-plus-1pt", label: "Mortgage rate +1 percentage point", apply: (p) => ({ ...p, rate: p.rate + 0.01 }) },
  { id: "taxes-plus-20pct", label: "Property taxes +20%", apply: (p) => ({ ...p, taxes: p.taxes * 1.2 }) },
  { id: "insurance-plus-25pct", label: "Insurance +25%", apply: (p) => ({ ...p, insurance: p.insurance * 1.25 }) },
  { id: "capex-plus-5pts", label: "Capex reserve +5 percentage points of EGI", apply: (p) => ({ ...p, capex: p.capex + 0.05 }) },
  { id: "appreciation-0", label: "Appreciation 0% per year", apply: (p) => ({ ...p, appreciation: 0 }) },
];

export interface ShockResult {
  id: string;
  label: string;
  cashFlowYear1: number;
  cashFlowYear1Change: number;
  irr: number | null;
  irrChange: number | null;
  meetsBuyBox: boolean;
  flipsBuyBox: boolean;
}

export interface DealKiller {
  base: { cashFlowYear1: number; irr: number | null; meetsBuyBox: boolean };
  shocks: ShockResult[];
  mostSensitiveAssumption: { id: string; label: string; irrChange: number } | null;
  anySingleShockFlipsBuyBox: boolean;
}

export function dealKiller(p: DealParams, propertyClass: PropertyClass, cocHurdle: number, irrHurdle: number): DealKiller {
  const box = (ev: ReturnType<typeof evaluateDeal>): boolean =>
    evaluateBuyBox({ propertyClass, capRate: ev.cap, cashOnCashYear1: ev.coc, irr: ev.irr, cocHurdle, irrHurdle }).meetsBuyBox;
  const b = evaluateDeal(p);
  const baseMeets = box(b);
  const shocks: ShockResult[] = SHOCKS.map((s) => {
    const e = evaluateDeal(s.apply(p));
    const meets = box(e);
    return {
      id: s.id, label: s.label,
      cashFlowYear1: e.cashFlowYear1, cashFlowYear1Change: e.cashFlowYear1 - b.cashFlowYear1,
      irr: e.irr, irrChange: e.irr !== null && b.irr !== null ? e.irr - b.irr : null,
      meetsBuyBox: meets, flipsBuyBox: meets !== baseMeets,
    };
  });
  let worst: ShockResult | null = null;
  for (const s of shocks) {
    if (s.irrChange !== null && s.irrChange < 0 && (worst === null || s.irrChange < (worst.irrChange as number))) worst = s;
  }
  return {
    base: { cashFlowYear1: b.cashFlowYear1, irr: b.irr, meetsBuyBox: baseMeets },
    shocks,
    mostSensitiveAssumption: worst ? { id: worst.id, label: worst.label, irrChange: worst.irrChange as number } : null,
    anySingleShockFlipsBuyBox: shocks.some((s) => s.flipsBuyBox),
  };
}
