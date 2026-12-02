import { z } from "zod";
import { type MetaExtras, type ToolMeta } from "../monetization/meta.js";
export declare const DISCLAIMER = "Informational estimates only, based on the inputs and assumptions listed. Not financial, tax, legal, or insurance advice, and not an offer. Verify all figures independently and consult licensed professionals before making decisions.";
export interface ToolOutput<T = unknown> {
    result: T;
    assumptions: string[];
    sources: string[];
    disclaimer: string;
    meta: ToolMeta;
}
export declare const out: <T>(result: T, assumptions: string[], sources?: string[], meta?: MetaExtras) => ToolOutput<T>;
/** Percent input: number is a decimal (0.25 = 25%); string "25%" is percent; string "0.25" is a decimal. */
export declare const pctInput: z.ZodUnion<readonly [z.ZodNumber, z.ZodString]>;
export declare function toDecimal(v: number | string | undefined, name?: string): number | undefined;
export declare const r2: (x: number | null) => number | null;
export declare const r6: (x: number | null) => number | null;
export type RangeIn = {
    low: number;
    mid: number;
    high: number;
};
/** Round a low/mid/high range to cents. */
export declare const rng: (r: {
    low: number;
    mid: number;
    high: number;
} | null) => {
    low: number | null;
    mid: number | null;
    high: number | null;
} | null;
