import { z } from "zod";
import { type ToolOutput } from "./common.js";
export declare const dealMemoSchema: z.ZodObject<{
    deal: z.ZodRecord<z.ZodString, z.ZodUnknown>;
    market: z.ZodOptional<z.ZodRecord<z.ZodString, z.ZodUnknown>>;
    rent: z.ZodOptional<z.ZodRecord<z.ZodString, z.ZodUnknown>>;
    insurance: z.ZodOptional<z.ZodRecord<z.ZodString, z.ZodUnknown>>;
    tax: z.ZodOptional<z.ZodRecord<z.ZodString, z.ZodUnknown>>;
    title: z.ZodOptional<z.ZodString>;
}, z.core.$strip>;
export type DealMemoInput = z.input<typeof dealMemoSchema>;
type Obj = Record<string, any>;
export interface MemoSection {
    title: string;
    lines: string[];
}
export interface MemoExtras {
    title?: string;
    market?: Obj;
    rent?: Obj;
    insurance?: Obj;
    tax?: Obj;
    /** Extra Markdown sections placed after the projection and before Assumptions. */
    sections?: MemoSection[];
}
/** Detect raw deal inputs vs an analyze_deal output (full output or its `result`); raw inputs are analyzed first. */
export declare function resolveDeal(deal: Obj): Promise<Obj>;
/** Render the memo from a resolved analyze_deal output. */
export declare function renderMemo(analysis: Obj, x?: MemoExtras): {
    markdown: string;
    assumptions: string[];
    sources: string[];
};
export declare function dealMemo(raw: DealMemoInput): Promise<ToolOutput<Record<string, unknown>>>;
export {};
