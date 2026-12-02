import { type Sourced } from "./store.js";
/**
 * Census ACS 5-year requires a free key (env CENSUS_API_KEY). No snapshot is shipped, so without a key
 * the value is reported missing. Live fetch is only attempted when MSA_SCOUT_ONLINE=1 and a key is present.
 * Variable codes: B25064_001E median gross rent; B19013_001E median household income; B01003_001E population.
 */
export declare function acsZcta(zip: string, variable: string, year?: number): Promise<Sourced<number>>;
