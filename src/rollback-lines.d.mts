export interface RollbackRow {
  path: string;
  what: string;
  rollback: string;
  command: string | undefined;
}

export interface RollbackValidation {
  ok: boolean;
  problems: string[];
  rows: Map<string, RollbackRow>;
}

export function parseRollbackRows(docText: string): Map<string, RollbackRow>;
export function validateRollbackDoc(docText: string, paths: readonly string[]): RollbackValidation;
