// SPDX-License-Identifier: AGPL-3.0-only
// Pure deal evaluation shared by analyze_deal and rental_check. No I/O. Percentages are decimals.
// IRR timing: t0 = purchase (-cash invested); annual end-of-year cash flows for years 1..holdYears;
// sale proceeds (price x (1+appreciation)^hold - selling costs - loan balance after hold x 12 payments)
// are added to the final year's cash flow. No mid-year convention, no reserves, no tax effects.
import { capRate, cashOnCash, dscr, equityMultiple, irr, monthlyPayment, project, } from "./finance.js";
export function evaluateDeal(p) {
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
