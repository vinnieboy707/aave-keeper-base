export declare const LADDER_END_TABLES: readonly string[];
export interface LadderDefinition {
  readonly name: string;
  readonly outcome: 'win' | 'loss';
  readonly rungs: readonly string[];
}
export declare const LADDER_VOCABULARY: Readonly<Record<'error' | 'success' | 'money' | 'decisions', LadderDefinition>>;
export declare const LADDER_NAMES: readonly string[];
export declare function ladderOf(name: string): LadderDefinition;
export declare function pacificTime(iso: string): string;
export declare function validateLadderVocabulary(vocabulary?: Record<string, LadderDefinition>): string[];
export declare function validateTrail(ladderName: string, trail: readonly string[]): string[];
export declare function nextRung(ladderName: string, current?: string): string | undefined;
export interface LessonInput {
  project: string;
  ladder: string;
  trail: readonly string[];
  outcome?: 'win' | 'loss';
  cause: string;
  lesson: string;
  source: string;
  readAt: string;
  ref?: string;
  detail?: Record<string, unknown>;
}
export interface LessonRow {
  project: string;
  outcome: 'win' | 'loss';
  cause: string;
  lesson: string;
  payload: { ladder: string; trail: string[]; end_tables: string[]; ref: string | null; detail: Record<string, unknown> };
  source: string;
  read_at_pt: string;
}
export declare function buildLessonRow(input: LessonInput): LessonRow;
export declare function validateRecordDocument(doc: unknown): string[];
