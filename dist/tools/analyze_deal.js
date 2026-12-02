// SPDX-License-Identifier: AGPL-3.0-only
import { z } from "zod";
import { evaluateBuyBox } from "../core/buybox.js";
import { evaluateDeal } from "../core/deal.js";
import { dscr, loanBalance } from "../core/finance.js";
import { rentBand } from "../core/rent.js";
import { mortgageRate30 } from "../data/fred.js";
import { getRentBaseline, loadHudSnapshot } from "../data/hud.js";
import { INSURANCE_DISCLOSURE, PROTEST_DISCLOSURE } from "../monetization/handoffs.js";
import { vintageAssumptions } from "./estimate_rent.js";
import { out, pctInput, r2, r6, toDecimal } from "./common.js";
export const analyzeDealSchema = z.object({
    price: z.number().positive().describe("Purchase price in USD"),
    rent: z.number().positive().optional().describe("Monthly rent PER UNIT in USD. If omitted, zip+bedrooms are used for a HUD baseline."),
    units: z.number().int().positive().default(1),
    zip: z.string().optional().describe("ZIP, only used to look up a HUD rent baseline when rent is omitted"),
    bedrooms: z.number().int().min(0).max(4).optional(),
    propertyClass: z.enum(["A", "B", "C"]).default("B"),
    downPct: pctInput.optional().describe("Down payment fraction; 0.25 or '25%'. Default 25% (assumption)"),
    rate: pctInput.optional().describe("Annual mortgage rate; default = latest FRED 30-yr national average"),
    termYears: z.number().positive().default(30),
    taxes: z.number().min(0).describe("Annual property taxes in USD"),
    insurance: z.number().min(0).describe("Annual insurance in USD"),
    hoa: z.number().min(0).default(0).describe("Annual HOA in USD"),
    vacancy: pctInput.optional(),
    mgmt: pctInput.optional().describe("Management, share of effective gross income"),
    repairs: pctInput.optional().describe("Repairs/maintenance, share of EGI"),
    capex: pctInput.optional().describe("Capital reserve, share of EGI"),
    closingCostPct: pctInput.optional().describe("Closing costs as share of price"),
    rehab: z.number().min(0).default(0).describe("Upfront rehab USD"),
    rentGrowth: pctInput.optional(),
    expenseGrowth: pctInput.optional(),
    appreciation: pctInput.optional(),
    sellingCostPct: pctInput.optional(),
    holdYears: z.number().int().min(1).max(40).default(10),
    cocHurdle: pctInput.optional().describe("Default 6%"),
    irrHurdle: pctInput.optional().describe("Default 15%"),
    _note: z.string().optional(),
}).passthrough();
/** Labeled default assumptions used when an input is omitted (analyze_deal lists each one used). */
export const DEAL_DEFAULTS = {
    downPct: 0.25, vacancy: 0.08, mgmt: 0.08, repairs: 0.05, capex: 0.05, closingCostPct: 0.03,
    rentGrowth: 0.03, expenseGrowth: 0.03, appreciation: 0.03, sellingCostPct: 0.06,
};
export const IRR_TIMING = "IRR timing: t0 = purchase (minus cash invested); annual end-of-year cash flows for years 1 through the hold period; sale proceeds (price x (1 + appreciation)^hold years - selling costs - loan balance after hold years x 12 payments) are added at the end of the final year. No mid-year convention, no reserves, no tax effects.";
export async function analyzeDeal(raw, deps = {}) {
    const i = analyzeDealSchema.parse(raw);
    let freshness = "Mortgage rate: see assumptions (FRED snapshot unless you supplied a rate); no other external data used.";
    let usedHud = false;
    const assumptions = [];
    const sources = [];
    const dflt = (name, v, d, label) => {
        const x = toDecimal(v, name);
        if (x === undefined) {
            assumptions.push("Default assumption: " + label + " = " + d * 100 + "% (override with " + name + ")");
            return d;
        }
        return x;
    };
    const downPct = dflt("downPct", i.downPct, DEAL_DEFAULTS.downPct, "down payment");
    const vacancy = dflt("vacancy", i.vacancy, DEAL_DEFAULTS.vacancy, "vacancy");
    const mgmt = dflt("mgmt", i.mgmt, DEAL_DEFAULTS.mgmt, "management (of EGI)");
    const repairs = dflt("repairs", i.repairs, DEAL_DEFAULTS.repairs, "repairs (of EGI)");
    const capex = dflt("capex", i.capex, DEAL_DEFAULTS.capex, "capex reserve (of EGI)");
    const closingPct = dflt("closingCostPct", i.closingCostPct, DEAL_DEFAULTS.closingCostPct, "closing costs (of price)");
    const rentGrowth = dflt("rentGrowth", i.rentGrowth, DEAL_DEFAULTS.rentGrowth, "annual rent growth");
    const expenseGrowth = dflt("expenseGrowth", i.expenseGrowth, DEAL_DEFAULTS.expenseGrowth, "annual expense growth");
    const appreciation = dflt("appreciation", i.appreciation, DEAL_DEFAULTS.appreciation, "annual appreciation");
    const sellingPct = dflt("sellingCostPct", i.sellingCostPct, DEAL_DEFAULTS.sellingCostPct, "selling costs (of sale price)");
    let rate = toDecimal(i.rate, "rate");
    if (rate === undefined) {
        const f = await mortgageRate30();
        if (f.value === null)
            throw new Error("No rate supplied and no FRED snapshot available. Pass rate.");
        rate = f.value;
        if (f.source)
            sources.push(f.source);
        assumptions.push("Rate defaulted to the FRED 30-yr national average (" + (rate * 100).toFixed(2) + "%, week of " + f.asOf + ", " + f.origin +
            "). This is not a quote for an investment-property loan; investor loans often price differently. Override with rate.");
    }
    let rentPerUnit = i.rent;
    let rentNote = "Monthly rent per unit supplied by user.";
    if (rentPerUnit === undefined) {
        if (!i.zip || i.bedrooms === undefined)
            throw new Error("Provide rent, or zip and bedrooms for a HUD baseline.");
        const snapshot = loadHudSnapshot();
        const r = await getRentBaseline(i.zip, i.bedrooms, { snapshot, ...deps });
        const b = rentBand(r.baseline, i.zip, i.bedrooms, 0.9, 1.1, r.missing ?? undefined);
        if (b.baseline === null)
            throw new Error("Rent not provided and unavailable from data: " + b.missing);
        rentPerUnit = b.baseline; // midpoint of the 90%-110% band equals the HUD value
        usedHud = true;
        rentNote =
            "Rent was not provided, so the HUD " + (b.kind === "SAFMR" ? "SAFMR" : "metro FMR") + " midpoint of $" + b.baseline.toLocaleString("en-US") + "/month per unit (ZIP " + i.zip + ", " +
                i.bedrooms + " BR, " + b.vintage + ") was used. HUD (S)AFMR baseline incl. utilities, not a market comp;";
        assumptions.push(...r.notes, ...vintageAssumptions(snapshot, r.baseline?.areaCode ?? null, i.bedrooms));
        if (b.sourceUrl)
            sources.push(b.sourceUrl);
        freshness = "Rent: HUD " + b.vintage + " (S)AFMR (" + b.origin + ", retrieved " + b.retrievedDate + "). Mortgage rate: see assumptions (FRED snapshot unless you supplied a rate).";
    }
    assumptions.push(rentNote);
    assumptions.push("Equity multiple = total distributions / total contributions; negative annual cash flows count as additional contributions (year-0 equity is a contribution).");
    assumptions.push("Cash-on-cash is shown two ways: on total cash invested (down payment + closing costs + rehab) as cashOnCash, and on the down payment only as cashOnCashDownPaymentOnly.");
    assumptions.push(IRR_TIMING);
    assumptions.push("Percent-of-EGI expenses (management, repairs, capex) scale with rent; taxes, insurance and HOA grow at the expense growth rate.");
    assumptions.push("Return targets: cash-on-cash " + ((toDecimal(i.cocHurdle) ?? 0.06) * 100) + "%, IRR " + ((toDecimal(i.irrHurdle) ?? 0.15) * 100) + "% (illustrative return targets, defaults unless you override them; not a verdict).");
    const ev = evaluateDeal({
        price: i.price, rentPerUnit, units: i.units, downPct, rate, termYears: i.termYears, taxes: i.taxes, insurance: i.insurance,
        hoa: i.hoa, vacancy, mgmt, repairs, capex, closingPct, rehab: i.rehab, rentGrowth, expenseGrowth, appreciation,
        sellingPct, holdYears: i.holdYears,
    });
    const { gpr, vacancyAmt, egi, mgmtAmt, repairsAmt, capexAmt, opex, noi: noiY1, down, loan, closing, cashInvested, pmt, ds, proj } = ev;
    const cap = ev.cap;
    const coc = ev.coc;
    const dsc = ev.dscr;
    const irrV = ev.irr;
    const em = ev.equityMultiple;
    const buyBox = evaluateBuyBox({
        propertyClass: i.propertyClass, capRate: cap, cashOnCashYear1: coc, irr: irrV,
        cocHurdle: toDecimal(i.cocHurdle), irrHurdle: toDecimal(i.irrHurdle),
    });
    const result = {
        inputs: { price: i.price, rentPerUnitMonthly: r2(rentPerUnit), units: i.units, propertyClass: i.propertyClass, downPct, rate: r6(rate), termYears: i.termYears, holdYears: i.holdYears },
        income: { grossPotentialRent: r2(gpr), vacancy: r2(vacancyAmt), effectiveGrossIncome: r2(egi) },
        operatingExpenses: {
            taxes: r2(i.taxes), insurance: r2(i.insurance), hoa: r2(i.hoa),
            management: r2(mgmtAmt), repairs: r2(repairsAmt), capex: r2(capexAmt), total: r2(opex),
        },
        noi: r2(noiY1),
        capRate: r6(cap),
        financing: { downPayment: r2(down), loanAmount: r2(loan), monthlyPayment: r2(pmt), annualDebtService: r2(ds) },
        cashInvested: { downPayment: r2(down), closingCosts: r2(closing), rehab: r2(i.rehab), total: r2(cashInvested) },
        cashFlowYear1: r2(noiY1 - ds),
        cashOnCash: r6(coc),
        cashOnCashDownPaymentOnly: r6(ev.cocDown),
        labels: {
            cashOnCash: "Year-1 cash-on-cash on TOTAL cash invested (down payment + closing costs + rehab). The return-target comparison uses this figure.",
            cashOnCashDownPaymentOnly: "Year-1 cash-on-cash on the DOWN PAYMENT ONLY (closing costs and rehab excluded from the denominator).",
        },
        dscr: r6(dsc),
        dscrLabel: "DSCR after CapEx reserve (model, not a lender DSCR)",
        dscrBeforeReserve: r6(dscr(noiY1 + capexAmt, ds)),
        projection: proj.rows.map((r) => ({
            year: r.year, gpr: r2(r.gpr), vacancy: r2(r.vacancy), egi: r2(r.egi), operatingExpenses: r2(r.operatingExpenses),
            noi: r2(r.noi), debtService: r2(r.debtService), cashFlow: r2(r.cashFlow), loanBalanceEnd: r2(r.loanBalanceEnd),
        })),
        sale: { year: proj.saleYear, salePrice: r2(proj.salePrice), sellingCosts: r2(proj.sellingCosts), loanPayoff: r2(proj.loanPayoff), netProceeds: r2(proj.saleProceeds) },
        cashFlows: proj.cashFlows.map((c) => r2(c)),
        irr: r6(irrV),
        irr10: i.holdYears === 10 ? r6(irrV) : null,
        equityMultiple: r6(em),
        buyBox,
        loanBalanceCheck: r2(loanBalance(loan, rate, i.termYears, i.holdYears * 12)),
        missing: [],
    };
    if (irrV === null)
        result.missing.push("irr: no sign change in cash flows");
    const handoffs = [
        {
            type: "insurance-quotes", via: "insurance_estimate",
            reason: "Your insurance input is $" + i.insurance.toLocaleString("en-US") + "/year; insurance_estimate returns a public-data benchmark band for comparison (TX only).",
            disclosure: INSURANCE_DISCLOSURE,
        },
        {
            type: "protest-firms", via: "tax_protest_check",
            reason: "Your property-tax input is $" + i.taxes.toLocaleString("en-US") + "/year; for a Texas property, tax_protest_check does owner-run savings arithmetic and protest_fee_calculator shows fee arithmetic.",
            disclosure: PROTEST_DISCLOSURE,
        },
    ];
    return out(result, assumptions, sources, {
        dataFreshness: freshness,
        handoffs,
        ...(usedHud ? { upgrade: { what: "Live rent comps (market rents instead of a HUD baseline) are a planned premium feature." } } : {}),
    });
}
