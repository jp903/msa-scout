// SPDX-License-Identifier: AGPL-3.0-only
// Pure deal evaluation shared by analyze_deal and rental_check. No I/O. Percentages are decimals.
// IRR timing: t0 = purchase (-cash invested); annual end-of-year cash flows for years 1..holdYears;
// sale proceeds (price x (1+appreciation)^hold - selling costs - loan balance after hold x 12 payments)
// are added to the final year's cash flow. No mid-year convention, no reserves, no tax effects.
import {
  capRate, cashOnCash, dscr, equityMultiple, irr, monthlyPayment, project, type Projection,
} from "./finance.js";

export interface DealParams {
  price: number;
  rentPerUnit: number; // monthly, per unit
  units: number;
  downPct: number;
  rate: number;
  termYears: number;
  taxes: number;
  insurance: number;
  hoa: number;
  vacancy: number;
  mgmt: number;
  repairs: number;
  capex: number;
  closingPct: number;
  rehab: number;
  rentGrowth: number;
  expenseGrowth: number;
  appreciation: number;
  sellingPct: number;
  holdYears: number;
}

export interface DealEval {
  gpr: number;
  vacancyAmt: number;
  egi: number;
  fixed: number;
  mgmtAmt: number;
  repairsAmt: number;
  capexAmt: number;
  opex: number;
  noi: number;
  down: number;
  loan: number;
  closing: number;
  cashInvested: number;
  pmt: number;
  ds: number;
  proj: Projection;
  cap: number | null;
  coc: number | null; // on total cash invested (down + closing + rehab)
  cocDown: number | null; // on down payment only
  dscr: number | null;
  irr: number | null;
  equityMultiple: number | null;
  cashFlowYear1: number;
}

export function evaluateDeal(p: DealParams): DealEval {
  const gpr = p.rentPerUnit * p.units * 12;
  const vacancyAmt = gpr * p.vacancy;
  const egi = gpr - vacancyAmt;
  const fixed = p.taxes + p.insurance + p.hoa;
  const mgmtAmt = egi * p.mgmt;
  const repairsAmt = egi * p.repairs;
  const capexAmt = egi * p.capex;
  const opex = fixed + mgmtAmt + repairsAmt + capexAmt;
  const noi = egi - opex;
  const down = p.price * p.downPct;
  const loan = p.price - down;
  const closing = p.price * p.closingPct;
  const cashInvested = down + closing + p.rehab;
  const pmt = monthlyPayment(loan, p.rate, p.termYears);
  const ds = pmt * 12;
  const proj = project({
    price: p.price, grossPotentialRent: gpr, vacancyRate: p.vacancy, mgmtRate: p.mgmt, repairsRate: p.repairs, capexRate: p.capex,
    fixedExpensesYear1: fixed, loanAmount: loan, annualRate: p.rate, termYears: p.termYears, cashInvested,
    rentGrowth: p.rentGrowth, expenseGrowth: p.expenseGrowth, appreciation: p.appreciation, sellingCostRate: p.sellingPct,
    holdYears: p.holdYears,
  });
  return {
    gpr, vacancyAmt, egi, fixed, mgmtAmt, repairsAmt, capexAmt, opex, noi, down, loan, closing, cashInvested, pmt, ds, proj,
    cap: capRate(noi, p.price),
    coc: cashOnCash(noi, ds, cashInvested),
    cocDown: cashOnCash(noi, ds, down),
    dscr: dscr(noi, ds),
    irr: irr(proj.cashFlows),
    equityMultiple: equityMultiple(proj.cashFlows),
    cashFlowYear1: noi - ds,
  };
}
