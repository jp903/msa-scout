/** Fixed-rate level monthly payment. rate is the nominal annual rate. */
export declare function monthlyPayment(principal: number, annualRate: number, years: number): number;
/** Remaining balance after `monthsPaid` payments. */
export declare function loanBalance(principal: number, annualRate: number, years: number, monthsPaid: number): number;
export declare function noi(egi: number, operatingExpenses: number): number;
/** Going-in cap rate = NOI / purchase price. null if price <= 0. */
export declare function capRate(noiValue: number, price: number): number | null;
/** CoC = (NOI - annual debt service) / total cash invested. null if cash invested <= 0. */
export declare function cashOnCash(noiValue: number, annualDebtService: number, cashInvested: number): number | null;
/** DSCR = NOI / annual debt service. null when there is no debt service. */
export declare function dscr(noiValue: number, annualDebtService: number): number | null;
export declare function equityMultiple(cashFlows: number[]): number | null;
export declare function npv(rate: number, cfs: number[]): number;
/** IRR by bisection on [-0.99, 10]. Returns null if there is no sign change in cash flows or in the NPV bracket. */
export declare function irr(cashFlows: number[]): number | null;
export interface ProjectionInput {
    price: number;
    grossPotentialRent: number;
    vacancyRate: number;
    mgmtRate: number;
    repairsRate: number;
    capexRate: number;
    fixedExpensesYear1: number;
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
    cashFlows: number[];
}
export declare function project(p: ProjectionInput): Projection;
export declare const round2: (x: number) => number;
export declare const roundN: (x: number, n: number) => number;
