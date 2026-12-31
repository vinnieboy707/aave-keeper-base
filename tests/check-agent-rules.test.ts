// PURPOSE: Test file that checks check agent rules.test for aave-keeper-base.
/**
 * check-agent-rules.mjs refusal path proof.
 *
 * The gate runs in `verify` and fails when an AGENTS.md points at a file that
 * does not exist. A gate that never gets exercised can rot into a pass-through.
 * This test builds a temporary repository where the root AGENTS.md points at a
 * missing skill file and asserts the gate exits non-zero with that pointer
 * named. Then the same gate runs on this repository and must exit 0.
 */
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { test } from 'node:test';

const GATE = fileURLToPath(new URL('../scripts/check-agent-rules.mjs', import.meta.url));
const ROOT = fileURLToPath(new URL('..', import.meta.url));

function run(cwd: string): { status: number | null; output: string } {
  const result = spawnSync(process.execPath, [GATE], { cwd, encoding: 'utf8' });
  return { status: result.status, output: `${result.stdout ?? ''}${result.stderr ?? ''}` };
}

function put(dir: string, file: string, body: string): void {
  const full = join(dir, file);
  mkdirSync(dirname(full), { recursive: true });
  writeFileSync(full, body);
}

/** A minimal repository that satisfies every rule except the one under test. */
function repository(): string {
  const dir = mkdtempSync(join(tmpdir(), 'agent-rules-'));
  put(dir, 'AGENTS.md', '# Fixture\n');
  put(dir, 'src/AGENTS.md', '# Src rules\n');
  put(dir, 'contracts/AGENTS.md', '# Contracts rules\n');
  put(dir, 'scripts/AGENTS.md', '# Scripts rules\n');
  put(dir, 'docs/skills/TRIGGERS.md', '# Triggers\n');
  put(dir, 'docs/skills/STRICT-MODE.md', '# Strict mode\n');
  put(dir, 'docs/skills/CLOUD-RESOURCES.md', '# Cloud resources\n');
  put(dir, 'data/executor-deployment.json', '{}\n');
  put(dir, 'src/chains.ts', 'export const chains = {};\n');
  put(dir, 'src/config.ts', 'export const config = {};\n');
  // The rule-test sub-gate has its own fixture test. This stub keeps it quiet
  // so this fixture fails only on the pointer rule under test.
  put(dir, 'scripts/check-rule-tests.mjs', 'process.exit(0);\n');
  return dir;
}

test('an AGENTS.md pointer to a missing skill file fails check-agent-rules', () => {
  const dir = repository();
  try {
    put(dir, 'AGENTS.md', '# Fixture\n\nSee docs/skills/NOPE.md for details.\n');

    const { status, output } = run(dir);
    assert.equal(status, 1, `the gate must fail on a dead pointer:\n${output}`);
    assert.match(output, /AGENTS\.md:3: points at docs\/skills\/NOPE\.md, which does not exist/);
    assert.match(output, /check-agent-rules: 1 failure\(s\)/);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('the clean fixture and this repository pass check-agent-rules', () => {
  const dir = repository();
  try {
    const clean = run(dir);
    assert.equal(clean.status, 0, clean.output);
    assert.match(clean.output, /check-agent-rules: ok/);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
  const live = run(ROOT);
  assert.equal(live.status, 0, live.output);
  assert.match(live.output, /check-agent-rules: ok/);
});
