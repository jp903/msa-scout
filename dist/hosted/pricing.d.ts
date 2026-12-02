export declare const FREE_CALLS_PER_MONTH = 50;
export declare const PRO_MONTHLY_USD = 19;
export declare const PER_CALL_USD: Record<string, number>;
/** Which price class a tool falls into (assumption). */
export declare const TOOL_PRICE_CLASS: Record<string, keyof typeof PER_CALL_USD>;
export declare const priceForTool: (tool: string) => number;
export declare const pricingSummary: {
    assumption: true;
    currency: "USD";
    proMonthlyUsd: number;
    perCallUsd: Record<string, number>;
    url: string;
};
