import { type Sourced } from "./store.js";
export declare function parseFredCsv(csv: string): {
    date: string;
    value: number;
} | null;
/** Latest 30-yr mortgage rate as a decimal (0.07 = 7%). Live only when MSA_SCOUT_ONLINE=1. */
export declare function mortgageRate30(): Promise<Sourced<number>>;
