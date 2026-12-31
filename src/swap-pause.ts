// PURPOSE: The local swap pause: one file, read as a refusal.
/**
 * The local swap pause: one file, read as a refusal.
 *
 * `npm run repair -- --execute` writes `state/swap-pause.json` when route
 * failures cross their threshold. This module is what the keeper reads. Two laws
 * make it safe next to money:
 *
 * 1. **It refuses closed.** A file that exists but cannot be read as JSON, or
 *    holds something that is not an object, still pauses. An unreadable brake is
 *    a brake.
 * 2. **It cannot unpause.** There is no `resume`, no `clear`, no `write` and no
 *    `unlink` in this module. Only a person ends a pause, by removing the file
 *    after they have read the reason it holds.
 *
 * No chain access, no key, no network.
 */
import { existsSync, readFileSync } from 'node:fs';

export const SWAP_PAUSE_PATH = 'state/swap-pause.json';

export interface SwapPause {
  paused: boolean;
  /** One of `no-pause-file`, `pause-file-present`, `pause-file-unreadable`. */
  reason: string;
  /** What the file said, when it said anything. Never a credential. */
  detail: Record<string, unknown>;
}

/** `SWAP_PAUSE_FILE`, or the default. */
export function pausePath(env: NodeJS.ProcessEnv = process.env): string {
  const value = env.SWAP_PAUSE_FILE?.trim();
  return value === undefined || value === '' ? SWAP_PAUSE_PATH : value;
}

/**
 * The rule as a pure function of what was on disk: absent means run, present
 * means paused, and present-but-unreadable also means paused.
 */
export function pauseVerdict(present: boolean, raw: string | undefined): SwapPause {
  if (!present) return { paused: false, reason: 'no-pause-file', detail: {} };
  if (raw === undefined || raw.trim() === '') {
    return { paused: true, reason: 'pause-file-unreadable', detail: { closed: true } };
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return { paused: true, reason: 'pause-file-unreadable', detail: { closed: true } };
  }
  if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) {
    return { paused: true, reason: 'pause-file-unreadable', detail: { closed: true } };
  }
  const record = parsed as { at?: unknown; failures?: unknown; reason?: unknown };
  return {
    paused: true,
    reason: 'pause-file-present',
    detail: {
      at: typeof record.at === 'number' ? record.at : null,
      failures: typeof record.failures === 'number' ? record.failures : null,
      why: typeof record.reason === 'string' ? record.reason : null,
    },
  };
}

/**
 * Reads the pause file. Never throws: a keeper whose brake cannot be read must
 * still stop, and the return value is the only thing it consults.
 */
export function readSwapPause(file: string = pausePath()): SwapPause {
  if (!existsSync(file)) return pauseVerdict(false, undefined);
  let raw: string;
  try {
    raw = readFileSync(file, 'utf8');
    // strict: an unreadable pause file reads as present and paused; the named pause-file-unreadable refusal is returned
  } catch {
    return pauseVerdict(true, undefined);
  }
  return pauseVerdict(true, raw);
}
