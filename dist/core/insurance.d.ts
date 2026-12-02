export interface NaicBand {
    min: number;
    max: number | null;
    avgPremium: number;
}
export interface RatesFile {
    status: string;
    retrieved: string;
    state: string;
    note?: string;
    naic_tx_dwelling_fire_2023_by_coverage: {
        source: string;
        sourceUrl: string;
        population: string;
        bands: NaicBand[];
        statewideAvg?: number;
        missingBands?: string;
    };
    steadily_tx_sfr_median_2026: {
        value: number;
        population: string;
        sourceUrl: string;
        nationalMedian?: number;
    };
}
export interface BenchmarkSource {
    label: string;
    population: string;
    annualPremium: number;
    sourceUrl: string;
    note?: string;
}
export interface InsuranceBenchmark {
    state: string;
    available: boolean;
    dwellingCoverage: number;
    annualLow: number | null;
    annualHigh: number | null;
    label: string;
    sources: BenchmarkSource[];
    naicBandMatched: {
        min: number;
        max: number | null;
    } | null;
    message: string;
}
export declare const BENCHMARK_LABEL = "benchmark, not a quote";
export declare function findBand(bands: NaicBand[], coverage: number): NaicBand | undefined;
export declare function insuranceBenchmark(rates: RatesFile, state: string, dwellingCoverage: number): InsuranceBenchmark;
