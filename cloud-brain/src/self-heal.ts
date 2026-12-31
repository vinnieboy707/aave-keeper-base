// PURPOSE: Self-healing fixer core.
/**
 * Self-healing fixer core.
 *
 * Clone/reproduce/patch/prove/commit is split into pure steps with injected
 * dependencies so tests can prove:
 *   - an already-green check is refused (nothing to heal);
 *   - a patch that leaves the check red is refused and never committed;
 *   - a patch that turns the check from red to green is committed to a branch
 *     and its hash is reported;
 *   - a patch touching a money path is refused before it is applied.
 */
import { assertPatchAllowed, draftPatch, parseDraftFiles, type FallbackEnv } from './gemini.js';
import { BrainRefusal } from './memory.js';
import { redactText } from './redact.js';

export interface SelfHealDeps {
  /** Current file contents for the files the model may read. */
  readFile(path: string): Promise<string>;
  writeFile(path: string, content: string): Promise<void>;
  runCheck(): Promise<{ exitCode: number; output: string }>;
  runGit(args: string[]): Promise<string>;
  env: FallbackEnv;
  fetchImpl?: typeof fetch;
  now?: () => Date;
}

export interface SelfHealInput {
  repo?: string;
  check: string;
  prompt: string;
  branch?: string;
  /** Files to show the model (paths relative to repo root). */
  files?: string[];
}

export interface SelfHealReport {
  ok: boolean;
  code: string;
  message: string;
  redExitCode?: number;
  greenExitCode?: number;
  branch?: string;
  commit?: string;
  files?: string[];
  source: string;
  readAt: string;
}

export async function runSelfHeal(deps: SelfHealDeps, input: SelfHealInput): Promise<SelfHealReport> {
  const now = deps.now ?? (() => new Date());
  const readAt = now().toISOString();
  const source = 'self-heal';

  const red = await deps.runCheck();
  if (red.exitCode === 0) {
    return {
      ok: false,
      code: 'ALREADY_GREEN',
      message: redactText(`REFUSED: check "${input.check}" passed before any patch; there is nothing to heal.`, deps.env),
      redExitCode: 0,
      source,
      readAt,
    };
  }

  const fileMap: Record<string, string> = {};
  for (const path of input.files ?? []) {
    fileMap[path] = await deps.readFile(path);
  }

  let draft;
  try {
    draft = await draftPatch(
      deps.env,
      { prompt: `Fix this failing check "${input.check}". ${input.prompt}`, logs: redactText(red.output, deps.env), files: fileMap },
      deps.fetchImpl,
      now,
    );
  } catch (err) {
    return {
      ok: false,
      code: err instanceof BrainRefusal ? err.code : 'DRAFT_FAILED',
      message: redactText(err instanceof Error ? err.message : String(err), deps.env),
      redExitCode: red.exitCode,
      source,
      readAt,
    };
  }

  let patchFiles: Record<string, string>;
  try {
    patchFiles = parseDraftFiles(draft.text);
    assertPatchAllowed(patchFiles);
  } catch (err) {
    return {
      ok: false,
      code: err instanceof BrainRefusal ? err.code : 'PATCH_REFUSED',
      message: redactText(err instanceof Error ? err.message : String(err), deps.env),
      redExitCode: red.exitCode,
      source: draft.source,
      readAt,
    };
  }

  for (const [path, content] of Object.entries(patchFiles)) {
    await deps.writeFile(path, content);
  }

  const green = await deps.runCheck();
  if (green.exitCode !== 0) {
    return {
      ok: false,
      code: 'STILL_RED',
      message: redactText(`REFUSED: patch from ${draft.source} did not turn the check green (exit ${green.exitCode}); no commit made.`, deps.env),
      redExitCode: red.exitCode,
      greenExitCode: green.exitCode,
      files: Object.keys(patchFiles),
      source: draft.source,
      readAt,
    };
  }

  const branch = input.branch ?? `brain/fix-${now().getTime()}`;
  await deps.runGit(['checkout', '-b', branch]);
  await deps.runGit(['add', '-A']);
  await deps.runGit(['commit', '-m', `brain: fix failing check (${input.check})`]);
  const commit = (await deps.runGit(['rev-parse', 'HEAD'])).trim();

  return {
    ok: true,
    code: 'FIXED',
    message: redactText(`Proved red (exit ${red.exitCode}) then green; committed ${commit.slice(0, 12)} on ${branch}.`, deps.env),
    redExitCode: red.exitCode,
    greenExitCode: 0,
    branch,
    commit,
    files: Object.keys(patchFiles),
    source: draft.source,
    readAt,
  };
}
