// PURPOSE: What the keeper does with an instruction the hub sends it: `halt` and `tune`,.
/**
 * What the keeper does with an instruction the hub sends it: `halt` and `tune`,
 * each through the path that already existed for it, and nothing else.
 *
 * - `halt` is the STOP kill switch (`killSwitchEngaged` in `src/policy.ts`,
 *   control R-03): the file is written, and the running keeper stops before its
 *   next pass. Only the operator removes it.
 * - `tune` is the `TUNABLES` allowlist in `src/tuning.ts`, validated by
 *   `checkTuning` and `applyTuning` exactly as `npm run ops:apply` does, written
 *   to the same tuning file, loaded at the next restart. A money parameter has no
 *   name there, so a `tune` can never reach one.
 *
 * Every other action (`restart`, `investigate`, anything the owner types) is
 * closed `refused` with the reason: closing is the feedback. Nothing here signs,
 * sends or funds a transaction, and no instruction can start one.
 */
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import type { HubInstruction, InstructionHandler, InstructionOutcome } from './hub-loop.js';
import { appendAudit } from './policy.js';
import { applyTuning, checkTuning, isTunable, type Tunable } from './tuning.js';

/** The two actions the keeper acts on. Not configurable. */
export const HUB_ACTIONS = ['halt', 'tune'] as const;

export interface InstructionPaths {
  /** The kill-switch file `killSwitchEngaged` reads: `KILL_SWITCH_FILE`, default `STOP`. */
  stopFile: string;
  /** The tuning file `loadConfig` reads: `TUNING_FILE`, default `state/tuning.json`. */
  tuningFile: string;
}

export function instructionPathsFromEnv(env: NodeJS.ProcessEnv = process.env): InstructionPaths {
  const stop = env.KILL_SWITCH_FILE;
  const tuning = env.TUNING_FILE?.trim();
  return {
    stopFile: stop === undefined ? 'STOP' : stop,
    tuningFile: tuning === undefined || tuning === '' ? 'state/tuning.json' : tuning,
  };
}

export interface HandlerOptions extends InstructionPaths {
  /** The knob values in force, for the `from` of a tune and the all-or-nothing check. */
  current: Record<Tunable, number>;
  audit?: (event: Record<string, unknown>) => void;
  now?: () => number;
}

const refused = (why: string, extra: Record<string, unknown> = {}): InstructionOutcome => ({
  status: 'refused',
  result: { why, ...extra },
});

function halt(instruction: HubInstruction, options: HandlerOptions, audit: (event: Record<string, unknown>) => void, at: number): InstructionOutcome {
  if (existsSync(options.stopFile)) {
    return { status: 'done', result: { stopFile: options.stopFile, alreadyHalted: true } };
  }
  mkdirSync(dirname(options.stopFile), { recursive: true });
  const record = { by: 'hub', instruction: instruction.id, reason: instruction.reason, at: new Date(at).toISOString() };
  writeFileSync(options.stopFile, `${JSON.stringify(record)}\n`, { mode: 0o600, flag: 'wx' });
  audit({ event: 'hub-instruction', action: 'halt', instruction: instruction.id, reason: instruction.reason, stopFile: options.stopFile });
  return {
    status: 'done',
    result: { stopFile: options.stopFile, effect: 'the keeper stops before its next pass; the operator removes the file to resume' },
  };
}

function tune(instruction: HubInstruction, options: HandlerOptions, audit: (event: Record<string, unknown>) => void): InstructionOutcome {
  const knob = instruction.payload.knob;
  const value = instruction.payload.value;
  const extra = Object.keys(instruction.payload).filter((name) => name !== 'knob' && name !== 'value');
  if (extra.length > 0) return refused(`tune takes exactly {knob, value}; it also carried ${extra.slice(0, 5).join(', ')}`);
  if (typeof knob !== 'string') return refused('tune needs payload.knob, one of the adjustable knobs');
  const verdict = checkTuning(knob, value);
  if (!verdict.ok || verdict.value === undefined || !isTunable(knob)) {
    return refused(verdict.reason ?? `${knob} is not adjustable`);
  }
  let existing: unknown = {};
  if (existsSync(options.tuningFile)) {
    try {
      existing = JSON.parse(readFileSync(options.tuningFile, 'utf8'));
    } catch {
      const failure = { error: 'not JSON' };
      return refused(`${options.tuningFile} is ${failure.error}; fix it before any tune is applied`);
    }
  }
  if (existing === null || typeof existing !== 'object' || Array.isArray(existing)) {
    return refused(`${options.tuningFile} is not a JSON object; fix it before any tune is applied`);
  }
  const merged: Record<string, unknown> = { ...existing, [knob]: verdict.value };
  try {
    // All or nothing, the same check the keeper runs when it loads the file.
    applyTuning(options.current, merged);
  } catch (err) {
    const failure = { error: err instanceof Error ? err.message : String(err) };
    return refused(failure.error);
  }
  mkdirSync(dirname(options.tuningFile), { recursive: true });
  const temp = `${options.tuningFile}.tmp`;
  writeFileSync(temp, `${JSON.stringify(merged, null, 2)}\n`, { mode: 0o600 });
  renameSync(temp, options.tuningFile);
  const from = options.current[knob];
  audit({ event: 'tuning', source: 'hub', instruction: instruction.id, knob, from, to: verdict.value, rationale: instruction.reason });
  return {
    status: 'done',
    result: { knob, from, to: verdict.value, file: options.tuningFile, effect: 'loads at the next keeper restart' },
  };
}

/** The handler the publisher calls once per open instruction. Never throws for a bad instruction. */
export function createInstructionHandler(options: HandlerOptions): InstructionHandler {
  const audit = options.audit ?? appendAudit;
  const now = options.now ?? Date.now;
  return (instruction) => {
    switch (instruction.action) {
      case 'halt':
        return halt(instruction, options, audit, now());
      case 'tune':
        return tune(instruction, options, audit);
      case 'restart':
        return refused('the keeper does not restart itself; its supervisor (systemd or pm2) restarts it', { allowed: [...HUB_ACTIONS] });
      default:
        return refused(`the keeper acts only on ${HUB_ACTIONS.join(' and ')}; '${instruction.action.slice(0, 48)}' is not on its allowlist`, {
          allowed: [...HUB_ACTIONS],
        });
    }
  };
}
