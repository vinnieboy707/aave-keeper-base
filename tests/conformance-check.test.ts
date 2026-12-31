// PURPOSE: Test file that checks conformance check.test for aave-keeper-base.
/**
 * conformance-check.test.ts — proves scripts/conformance-check.mjs reads
 * AGENTS.md rules and fails listing each broken rule.
 *
 * Green: the current tree meets every applicable rule (exit 0).
 * Red: a scratch root with one broken rule makes it exit 1 and name that rule:
 *   - policy.json minProfitOverGasUsd changed from 0 to 5 -> BROKEN R11
 *   - AGENTS.md loses the setMinProfitBps(1) rule -> BROKEN R12
 *   - README.md loses the purpose header -> BROKEN R55
 */
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, readdirSync, rmSync, statSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const SCRIPT = fileURLToPath(new URL('../scripts/conformance-check.mjs', import.meta.url));
const dirs: string[] = [];
process.on('exit', () => {
  for (const dir of dirs) rmSync(dir, { recursive: true, force: true });
});

function runConformance(root: string): { status: number | null; out: string } {
  const result = spawnSync(process.execPath, [SCRIPT, '--root', root], {
    cwd: ROOT,
    encoding: 'utf8',
    timeout: 60_000,
  });
  return { status: result.status, out: `${result.stdout ?? ''}${result.stderr ?? ''}` };
}

/** Scratch root: symlink every top-level entry, then override one file. */
function scratchWith(replaceFile: string, transform: (text: string) => string): string {
  const dir = mkdtempSync(join(tmpdir(), 'conformance-'));
  dirs.push(dir);
  for (const entry of readdirSync(ROOT)) {
    if (entry === '.git' || entry === replaceFile) continue;
    const full = join(ROOT, entry);
    symlinkSync(full, join(dir, entry), statSync(full).isDirectory() ? 'dir' : 'file');
  }
  const original = readFileSync(join(ROOT, replaceFile), 'utf8');
  writeFileSync(join(dir, replaceFile), transform(original));
  return dir;
}

test('conformance check passes on the current tree and prints OK', () => {
  const { status, out } = runConformance(ROOT);
  assert.equal(status, 0, `conformance check must exit 0 on the current tree:\n${out}`);
  assert.match(out, /conformance: OK — 55 AGENTS\.md rule\(s\) enforced/);
});

test('conformance check fails with BROKEN R11 when the profit floor is changed from 0', () => {
  const dir = scratchWith('policy.json', (text) => {
    const policy = JSON.parse(text) as { minProfitOverGasUsd: number };
    policy.minProfitOverGasUsd = 5;
    return JSON.stringify(policy, null, 2);
  });
  const { status, out } = runConformance(dir);
  assert.equal(status, 1, `broken profit floor must exit 1:\n${out}`);
  assert.match(out, /BROKEN R11 \(Profit floor above zero is removed/);
});

test('conformance check fails with BROKEN R12 when AGENTS.md drops the contract floor rule', () => {
  const dir = scratchWith('AGENTS.md', (text) => text.replaceAll('setMinProfitBps(1)', 'setMinProfitBps'));
  const { status, out } = runConformance(dir);
  assert.equal(status, 1, `missing AGENTS.md rule anchor must exit 1:\n${out}`);
  assert.match(out, /BROKEN R12 \(Contract floor target is setMinProfitBps\(1\)/);
});

test('conformance check fails with BROKEN R55 when the README purpose header is removed', () => {
  const dir = scratchWith('README.md', (text) => text.replaceAll('Purpose', 'Intent'));
  const { status, out } = runConformance(dir);
  assert.equal(status, 1, `missing purpose header must exit 1:\n${out}`);
  assert.match(out, /BROKEN R55 \(README carries the purpose header/);
});
