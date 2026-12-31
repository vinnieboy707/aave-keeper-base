// PURPOSE: The activation state file.
/**
 * The activation state file.
 *
 * One JSON file is the memory of the ramp: which steps finished, what failed and
 * why, and which notices were already sent. It is written atomically (temp file,
 * then rename) so a crash mid-write cannot leave a half-step that looks done.
 *
 * Decoding is total and strict: an unknown field is ignored, but a malformed
 * step result is a hard error. A ramp that silently forgets a failure is worse
 * than one that refuses to load.
 */
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import type { StepResult } from './activation.js';
import type { Notice, SentNotice } from './notices.js';

export const ACTIVATION_STATE_FILE = 'logs/activation.json';

export interface ActivationState {
  version: 1;
  updatedAt: string;
  steps: StepResult[];
  notices: SentNotice[];
  note: string;
}

export function emptyState(now: Date): ActivationState {
  return { version: 1, updatedAt: now.toISOString(), steps: [], notices: [], note: 'not started' };
}

function asRecord(value: unknown): Record<string, unknown> | undefined {
  return typeof value === 'object' && value !== null ? (value as Record<string, unknown>) : undefined;
}

function decodeStep(value: unknown): StepResult {
  const raw = asRecord(value);
  if (raw === undefined) throw new Error('activation state: a step entry is not an object');
  const id = typeof raw.id === 'string' ? raw.id : '';
  const status = raw.status === 'done' || raw.status === 'failed' ? raw.status : undefined;
  const at = typeof raw.at === 'string' ? raw.at : '';
  const attempts = typeof raw.attempts === 'number' && Number.isFinite(raw.attempts) ? Math.max(0, Math.round(raw.attempts)) : 0;
  if (id === '' || status === undefined || at === '') {
    throw new Error(`activation state: step entry is incomplete (${JSON.stringify(Object.keys(raw))})`);
  }
  return { id, status, detail: typeof raw.detail === 'string' ? raw.detail : '', at, attempts };
}

function decodeNotice(value: unknown): SentNotice {
  const raw = asRecord(value);
  if (raw === undefined) throw new Error('activation state: a notice entry is not an object');
  const key = typeof raw.key === 'string' ? raw.key : '';
  const at = typeof raw.at === 'string' ? raw.at : '';
  if (key === '' || at === '') throw new Error('activation state: a notice entry is incomplete');
  return { key, at };
}

/** Reads the file. A missing file is a fresh ramp, not an error. */
export function loadActivation(file = ACTIVATION_STATE_FILE): ActivationState {
  if (!existsSync(file)) return emptyState(new Date());
  let parsed: unknown;
  try {
    parsed = JSON.parse(readFileSync(file, 'utf8'));
  } catch (err) {
    throw new Error(`activation state at ${file} is not valid JSON: ${err instanceof Error ? err.message : String(err)}`);
  }
  const raw = asRecord(parsed);
  if (raw === undefined || !Array.isArray(raw.steps) || !Array.isArray(raw.notices)) {
    throw new Error(`activation state at ${file} has no steps/notices arrays`);
  }
  return {
    version: 1,
    updatedAt: typeof raw.updatedAt === 'string' ? raw.updatedAt : new Date().toISOString(),
    steps: raw.steps.map(decodeStep),
    notices: raw.notices.map(decodeNotice),
    note: typeof raw.note === 'string' ? raw.note : '',
  };
}

/** Atomic write: a reader sees the old file or the new one, never a fragment. */
export function saveActivation(state: ActivationState, file = ACTIVATION_STATE_FILE): void {
  mkdirSync(dirname(file), { recursive: true });
  const temp = `${file}.tmp-${process.pid}`;
  writeFileSync(temp, `${JSON.stringify(state, null, 2)}\n`, 'utf8');
  renameSync(temp, file);
}

export function recordStep(state: ActivationState, result: StepResult, now = new Date()): ActivationState {
  const steps = [...state.steps.filter((entry) => entry.id !== result.id), result];
  return { ...state, steps, updatedAt: now.toISOString(), note: `${result.id} ${result.status}` };
}

export function recordNotice(state: ActivationState, notice: Notice, now = new Date()): ActivationState {
  return {
    ...state,
    notices: [...state.notices, { key: notice.key, at: notice.at }].slice(-200),
    updatedAt: now.toISOString(),
    note: `notice ${notice.kind}`,
  };
}

export function completedIds(state: ActivationState): string[] {
  return state.steps.filter((entry) => entry.status === 'done').map((entry) => entry.id);
}

/** A failed step is retried from zero attempts on the next explicit run. */
export function clearStep(state: ActivationState, id: string, now = new Date()): ActivationState {
  return { ...state, steps: state.steps.filter((entry) => entry.id !== id), updatedAt: now.toISOString(), note: `${id} cleared` };
}
