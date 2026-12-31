// PURPOSE: Test file that checks script run for aave-keeper-base.
/**
 * Script runner for the no-silent-failure gate.
 *
 * Chenzo's rule: a script that prints a FAILED or an error line and exits 0 is
 * a bug, because every later check sees a green exit. `runScript` captures the
 * exit code and output; `assertCleanExit` rejects a non-zero exit and also
 * rejects exit 0 when the output holds a failure line.
 */
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

export const ROOT = fileURLToPath(new URL('../..', import.meta.url));
export const SCRIPTS_ROOT = fileURLToPath(new URL('../../scripts', import.meta.url));

/** A FAILED line, an error line, or a failure count line. */
export const FAILURE_LINE = /\bFAILED\b|(?:^|\s)error:|failure\(s\)/;

export interface ScriptResult {
  command: string;
  status: number | null;
  signal: NodeJS.Signals | null;
  output: string;
  failureLines: string[];
}

export interface ScriptOptions {
  args?: readonly string[];
  cwd?: string;
  timeoutMs?: number;
}

export function failureLines(output: string): string[] {
  return output.split(/\r?\n/).filter((line) => FAILURE_LINE.test(line));
}

export function runScript(script: string, options: ScriptOptions = {}): ScriptResult {
  const args = [
    ...(script.endsWith('.ts') ? ['--import', 'tsx'] : []),
    script,
    ...(options.args ?? []),
  ];
  const result = spawnSync(process.execPath, args, {
    cwd: options.cwd ?? ROOT,
    encoding: 'utf8',
    timeout: options.timeoutMs ?? 120_000,
    env: process.env,
  });
  const output = `${result.stdout ?? ''}${result.stderr ?? ''}`;
  return {
    command: `${process.execPath} ${args.join(' ')}`,
    status: result.status,
    signal: result.signal,
    output,
    failureLines: failureLines(output),
  };
}

/**
 * Throws when a script exits non-zero, or when it exits 0 and prints a failure
 * line. A silent failure is never a pass.
 */
export function assertCleanExit(result: ScriptResult, label = result.command): void {
  if (result.status !== 0) {
    throw new Error(
      `${label} exited ${result.status ?? result.signal ?? 'null'} (expected 0)\n${result.output}`,
    );
  }
  if (result.failureLines.length > 0) {
    throw new Error(
      `${label} exited 0 but printed ${result.failureLines.length} failure line(s): ${result.failureLines.join(' | ')}`,
    );
  }
}
