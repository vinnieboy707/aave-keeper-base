#!/usr/bin/env node
/**
 * Make the contract artifact before the unit suite runs.
 *
 *   npm test        (npm runs this file as the `pretest` hook)
 *
 * Two test files read `contracts/build`: `tests/chains.test.ts` spawns
 * `scripts/deploy.ts`, which reads the ABI and the bytecode, and
 * `tests/spec-check.test.ts` reads both ABIs when it loads. The directory is
 * compiler output and `.gitignore` holds it, so it is absent in every fresh
 * clone, every new worktree, and every container that installs from the
 * lockfile.
 *
 * Before this step, `npm test` on a clean clone failed in those two files with
 * ENOENT and reported it as a code failure. Nothing was wrong with the code.
 * That is a false red: it sends a reader after a test bug that does not exist,
 * and it buries a real one under it.
 *
 * The step is quiet on a warm tree. When every artifact is present it exits 0
 * and runs nothing, so a normal test run pays one existence check, not a compile.
 * When one is missing it runs `npm run compile:contract` once and looks again.
 *
 * If the artifact still is not there — no solc, a source that does not compile —
 * it exits 1 with one line that names the missing file and the command that makes
 * it. It never skips a test, never marks one as todo, and never lets a missing
 * file read as a pass.
 *
 * `--root` and `--build` exist for `tests/contract-artifact.test.ts`, which proves
 * both paths on a fixture. `pretest` passes neither, so the real run uses the
 * repository root and `npm run compile:contract`.
 */
import { spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { join, resolve } from 'node:path';

/** The one command that makes the artifacts. Every refusal below names it. */
const BUILD = 'npm run compile:contract';

/**
    * Every file in `contracts/build` that the unit suite reads. The FlashLiquidator
 * and RouteExecutor ABIs and bytecodes are what `scripts/deploy.ts` loads; the
 * RouteExecutor ABI is also what `tests/spec-check.test.ts` loads for the
 * provider error rule.
 */
const ARTIFACTS = [
  'contracts/build/contracts_FlashLiquidator_sol_FlashLiquidator.abi',
  'contracts/build/contracts_FlashLiquidator_sol_FlashLiquidator.bin',
  'contracts/build/contracts_FlashLiquidator_sol_RouteExecutor.abi',
  'contracts/build/contracts_FlashLiquidator_sol_RouteExecutor.bin',
];

/** The value after a flag, or undefined. A following flag is not a value. */
function option(name) {
  const index = process.argv.indexOf(name);
  if (index === -1) return undefined;
  const value = process.argv[index + 1];
  return value === undefined || value.startsWith('--') ? undefined : value;
}

const root = resolve(option('--root') ?? process.cwd());
const build = option('--build') ?? BUILD;
const missing = () => ARTIFACTS.filter((file) => !existsSync(join(root, file)));

const before = missing();
if (before.length > 0) {
  const run = spawnSync(build, { cwd: root, shell: true, encoding: 'utf8' });
  const after = missing();
  if (run.status !== 0 || after.length > 0) {
    // The build's own error goes first: "no solc" and "a source does not compile"
    // are the two ways here, and both are the build's message, not ours.
    const output = `${run.stdout ?? ''}${run.stderr ?? ''}`.trim();
    if (output !== '') console.error(output);
    const named = after.length > 0 ? after : before;
    console.error(
      `pretest: ${named.join(', ')} ${named.length > 1 ? 'are' : 'is'} not there: \`${BUILD}\` ` +
        `exited ${run.status ?? 'with no status'}. The unit suite reads those files, so this run ` +
        `is a failure, not a pass. Run \`${BUILD}\` and read its error.`,
    );
    process.exitCode = 1;
  } else {
    // One line, only on the cold path: it says why the test run took longer than
    // usual, and nothing more.
    console.log(`pretest: built the contract artifact with \`${BUILD}\` (it was missing, which is normal in a fresh clone)`);
  }
}
