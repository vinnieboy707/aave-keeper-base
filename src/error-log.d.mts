export declare const ERROR_LOG_TABLE: string;
export declare const FALLBACK_ERROR_TABLE: string;
export declare const ERROR_SEVERITIES: readonly string[];
export declare const ERROR_COLUMNS: readonly string[];
export type ErrorFetch = (input: string, init: RequestInit) => Promise<Pick<Response, 'status' | 'text'>>;
export interface ErrorRowInput {
  project: string;
  kind: string;
  severity: 'info' | 'warn' | 'error' | 'critical';
  subject: string;
  detail?: Record<string, unknown>;
  source: string;
  readAt: string;
  status?: string;
  solomon_feedback_ref?: string | null;
}
export interface ErrorRow {
  project: string;
  kind: string;
  severity: string;
  subject: string;
  detail: Record<string, unknown>;
  source: string;
  read_at_pt: string;
  status: string;
  signature: string;
  solomon_feedback_ref: string | null;
}
export interface ErrorOptions {
  env?: Record<string, string | undefined>;
  fetchImpl?: ErrorFetch;
  timeoutMs?: number;
}
export declare function errorSignature(project: string, kind: string, subject: string): string;
export declare function buildErrorRow(input: ErrorRowInput): ErrorRow;
export declare function writeError(
  input: ErrorRowInput,
  options?: ErrorOptions,
): Promise<{ ok: true; table: string; status: number } | { ok: false; reason: string }>;
export declare function readErrorsSince(
  since: string,
  options?: ErrorOptions,
): Promise<{ ok: true; table: string; rows: Array<Record<string, unknown>>; since: string } | { ok: false; reason: string }>;
