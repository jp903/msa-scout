export const DEFAULT_CAP_FRAME = { A: 0.05, B: 0.06, C: 0.07 };
export const DEFAULT_COC_HURDLE = 0.06;
export const DEFAULT_IRR_HURDLE = 0.15;
const EPS = 1e-12;
const pctTxt = (x) => String(Number((x * 100).toFixed(2))) + "%";
export const NOT_A_VERDICT = "These are model benchmarks, not a verdict on whether to keep or sell.";
/** Illustrative return-target framing (never a verdict). */
export function returnTargetSummary(tests, coc, irrH) {
    const head = "Compared with illustrative return targets (cash-on-cash " + pctTxt(coc) + ", 10-yr IRR " + pctTxt(irrH) + "; your own targets may differ): ";
    const [a, b] = tests;
    if (tests.some((t) => t.pass === null))
        return head + "could not be fully compared: at least one measure is missing an input (see missing inputs). " + NOT_A_VERDICT;
    const word = (t) => (t?.pass ? "at or above" : "below");
    const body = a?.pass === b?.pass ? word(a) + " both" : word(a) + " cash-on-cash, " + word(b) + " IRR";
    return head + body + ". " + NOT_A_VERDICT;
}
export function evaluateBuyBox(i) {
    const coc = i.cocHurdle ?? DEFAULT_COC_HURDLE;
    const irrH = i.irrHurdle ?? DEFAULT_IRR_HURDLE;
    const frame = i.capFrame?.[i.propertyClass] ?? DEFAULT_CAP_FRAME[i.propertyClass];
    const ge = (v, t) => (v === null ? null : v >= t - EPS);
    const tests = [
        { test: "year-1 cash-on-cash >= hurdle", value: i.cashOnCashYear1, threshold: coc, pass: ge(i.cashOnCashYear1, coc) },
        {
            test: "10-yr levered IRR >= hurdle", value: i.irr, threshold: irrH, pass: ge(i.irr, irrH),
            note: i.irr === null ? "IRR could not be computed (no sign change in cash flows)" : undefined,
        },
    ];
    let position = "unknown";
    if (i.capRate !== null)
        position = Math.abs(i.capRate - frame) < EPS ? "at" : i.capRate > frame ? "above" : "below";
    const meets = tests.every((t) => t.pass === true); // machine-readable flag only; user-facing text is the return-target summary
    return {
        meetsBuyBox: meets,
        tests,
        capRateFrame: { propertyClass: i.propertyClass, frame, goingInCap: i.capRate, position },
        summary: returnTargetSummary(tests, coc, irrH),
    };
}
