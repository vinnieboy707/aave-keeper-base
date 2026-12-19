export const WATCH_OUTPUT_PATH: 'jobs/watch-mainnet/last.json';
export const WATCH_OUTPUT_SCHEMA: 'watch-mainnet/v1';

export function resolveWatchOutputPath(root?: string): string;
export function isWatchOutputObject(value: unknown): value is Record<string, unknown>;
export function watchOutputBlock(value: unknown): number;
export function readWatchOutput(root?: string): Record<string, unknown>;
export function writeWatchOutput(output: Record<string, unknown>, root?: string): string;
