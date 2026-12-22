export interface SolomonOptions {
  since?: string;
  now?: string;
  env?: Record<string, string | undefined>;
  fetchImpl?: (input: string, init: RequestInit) => Promise<Pick<Response, 'status' | 'text'>>;
  boardsFile?: string;
  agentsFile?: string;
  agentsText?: string;
}
export type SolomonResult =
  | {
      ok: true;
      since: string;
      read_at: string;
      table: string;
      read: number;
      lessons: number;
      known_issues: number;
      boards_posted: number;
      boards_skipped: number;
      processed: Array<{ error_id: string | null; signature: string; lesson_ref: string; severity: string; task: string }>;
    }
  | { ok: false; reason: string };
export declare function runSolomon(input?: SolomonOptions): Promise<SolomonResult>;
