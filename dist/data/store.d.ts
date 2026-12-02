export declare const DATA_DIR: string;
export declare const isOnline: () => boolean;
export declare function readData<T>(relPath: string): T;
export declare function readCache<T>(name: string): T | null;
export declare function writeCache(name: string, value: unknown): void;
export interface Sourced<T> {
    value: T | null;
    source: string | null;
    asOf: string | null;
    retrievedDate: string | null;
    origin: "live" | "cache" | "snapshot" | "missing";
    missing?: string;
}
