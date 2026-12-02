// SPDX-License-Identifier: AGPL-3.0-only
// Pure finance functions. No I/O. Percentages are decimals (0.06 = 6%).

/** Fixed-rate level monthly payment. rate is the nominal annual rate. */
export function monthlyPayment(principal: number, annualRate: number, years: number): number {
  const n = Math.round(years * 12);
  if (principal <= 0 || n <= 0) return 0;
  const r = annualRate / 12;
  if (r === 0) return principal / n;
  return (principal * r) / (1 - Math.pow(1 + r, -n));
}

/** Remaining balance after `monthsPaid` payments. */
export function loanBalance(principal: number, annualRate: number, years: number, monthsPaid: number): number {
  const n = Math.round(years * 12);
  if (principal <= 0) return 0;
  if (monthsPaid >= n) return 0;
  const r = annualRate / 12;
  if (r === 0) return principal * (1 - monthsPaid / n);
  const pmt = monthlyPayment(principal, annualRate, years);
  return principal * Math.pow(1 + r, monthsPaid) - pmt * ((Math.pow(1 + r, monthsPaid) - 1) / r);
}

export function noi(egi: number, operatingExpenses: number): number {
  return egi - operatingExpenses;
}

/** Going-in cap rate = NOI / purchase price. null if price <= 0. */
export function capRate(noiValue: number, price: number): number | null {
  return price > 0 ? noiValue / price : null;
}

/** CoC = (NOI - annual debt service) / total cash invested. null if cash invested <= 0. */
export function cashOnCash(noiValue: number, annualDebtService: number, cashInvested: number): number | null {
  return cashInvested > 0 ? (noiValue - annualDebtService) / cashInvested : null;
}

/** DSCR = NOI / annual debt service. null when there is no debt service. */
export function dscr(noiValue: number, annualDebtService: number): number | null {
  return annualDebtService > 0 ? noiValue / annualDebtService : null;
}

export function equityMultiple(cashFlows: number[]): number | null {
  const invested = cashFlows.filter((c) => c < 0).reduce((a, b) => a - b, 0);
  const returned = cashFlows.filter((c) => c > 0).reduce((a, b) => a + b, 0);
  return invested > 0 ? returned / invested : null;
}

export function npv(rate: number, cfs: number[]): number {
  let v = 0;
  for (let t = 0; t < cfs.length; t++) v += (cfs[t] as number) / Math.pow(1 + rate, t);
  return v;
}

/** IRR by bisection on [-0.99, 10]. Returns null if there is no sign change in cash flows or in the NPV bracket. */
export function irr(cashFlows: number[]): number | null {
  const hasNeg = cashFlows.some((c) => c < 0);
  const hasPos = cashFlows.some((c) => c > 0);
  if (!hasNeg || !hasPos) return null;
  let lo = -0.99;
  let hi = 10;
  let fLo = npv(lo, cashFlows);
  const fHi = npv(hi, cashFlows);
  if (!Number.isFinite(fLo) || !Number.isFinite(fHi) || fLo * fHi > 0) return null;
  for (let i = 0; i < 300; i++) {
    const mid = (lo + hi) / 2;
    const fMid = npv(mid, cashFlows);
    if (Math.abs(fMid) < 1e-12 || hi - lo < 1e-14) return mid;
    if (fLo * fMid < 0) {
      hi = mid;
    } else {
      lo = mid;
      fLo = fMid;
    }
  }
  return (lo + hi) / 2;
}

export interface ProjectionInput {
  price: number;
  grossPotentialRent: number; // year-1 annual
  vacancyRate: number;
  mgmtRate: number; // of EGI
  repairsRate: number; // of EGI
  capexRate: number; // of EGI
  fixedExpensesYear1: number; // taxes + insurance + HOA, annual
  loanAmount: number;
  annualRate: number;
  termYears: number;
  cashInvested: number;
  rentGrowth: number;
  expenseGrowth: number;
  appreciation: number;
  sellingCostRate: number;
  holdYears: number;
}

export interface YearRow {
  year: number;
  gpr: number;
  vacancy: number;
  egi: number;
  fixedExpenses: number;
  mgmt: number;
  repairs: number;
  capex: number;
  operatingExpenses: number;
  noi: number;
  debtService: number;
  cashFlow: number;
  loanBalanceEnd: number;
}

export interface Projection {
  rows: YearRow[];
  saleYear: number;
  salePrice: number;
  sellingCosts: number;
  loanPayoff: number;
  saleProceeds: number;
  cashFlows: number[]; // t0..tN
}

export function project(p: ProjectionInput): Projection {
  const annualDS = monthlyPayment(p.loanAmount, p.annualRate, p.termYears) * 12;
  const rows: YearRow[] = [];
  for (let y = 1; y <= p.holdYears; y++) {
    const gpr = p.grossPotentialRent * Math.pow(1 + p.rentGrowth, y - 1);
    const vacancy = gpr * p.vacancyRate;
    const egi = gpr - vacancy;
    const fixed = p.fixedExpensesYear1 * Math.pow(1 + p.expenseGrowth, y - 1);
    const mgmt = egi * p.mgmtRate;
    const repairs = egi * p.repairsRate;
    const capex = egi * p.capexRate;
    const opex = fixed + mgmt + repairs + capex;
    const n = noi(egi, opex);
    const ds = p.loanAmount > 0 && y <= p.termYears ? annualDS : 0;
    rows.push({
      year: y, gpr, vacancy, egi, fixedExpenses: fixed, mgmt, repairs, capex,
      operatingExpenses: opex, noi: n, debtService: ds, cashFlow: n - ds,
      loanBalanceEnd: loanBalance(p.loanAmount, p.annualRate, p.termYears, y * 12),
    });
  }
  const salePrice = p.price * Math.pow(1 + p.appreciation, p.holdYears);
  const sellingCosts = salePrice * p.sellingCostRate;
  const loanPayoff = rows.length ? (rows[rows.length - 1] as YearRow).loanBalanceEnd : p.loanAmount;
  const saleProceeds = salePrice - sellingCosts - loanPayoff;
  const cashFlows = [-p.cashInvested, ...rows.map((r) => r.cashFlow)];
  if (cashFlows.length > 1) cashFlows[cashFlows.length - 1] = (cashFlows[cashFlows.length - 1] as number) + saleProceeds;
  return { rows, saleYear: p.holdYears, salePrice, sellingCosts, loanPayoff, saleProceeds, cashFlows };
}

export const round2 = (x: number): number => Math.round((x + Number.EPSILON) * 100) / 100;
export const roundN = (x: number, n: number): number => {
  const f = Math.pow(10, n);
  return Math.round((x + Number.EPSILON) * f) / f;
};
