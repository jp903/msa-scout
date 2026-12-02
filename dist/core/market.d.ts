export interface MarketInputs {
    /** annual gross rent / price, e.g. from the deal or a rent baseline vs price */
    rentToPrice?: number | null;
    unemploymentRate?: number | null;
    usUnemploymentRate?: number | null;
    jobGrowth?: number | null;
    populationGrowth?: number | null;
    incomeGrowth?: number | null;
    rentBurden?: number | null;
}
export interface MarketComponent {
    key: string;
    label: string;
    value: number | null;
    score: number | null;
    weight: number;
    effectiveWeight: number;
    band: string;
}
export interface MarketScore {
    score: number | null;
    components: MarketComponent[];
    weights: Record<string, number>;
    missing: string[];
    note: string;
}
export declare const WEIGHTS: Record<string, number>;
export declare function scoreMarket(i: MarketInputs): MarketScore;
