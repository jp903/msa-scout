import { type Projection } from "./finance.js";
export interface DealParams {
    price: number;
    rentPerUnit: number;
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
    coc: number | null;
    cocDown: number | null;
    dscr: number | null;
    irr: number | null;
    equityMultiple: number | null;
    cashFlowYear1: number;
}
export declare function evaluateDeal(p: DealParams): DealEval;
