#!/usr/bin/env node
export declare function parseArgs(argv: string[]): {
    cmd: string | undefined;
    input: Record<string, unknown>;
    md: boolean;
    file?: string;
};
