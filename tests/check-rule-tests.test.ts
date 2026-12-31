// PURPOSE: Test file that checks check rule tests.test for aave-keeper-base.
/**
 * check-rule-tests.mjs refusal path proof.
 *
 * The gate runs in `verify` and fails when a rule this repository carries has
 * no test that can fail. A gate that never gets exercised can rot into a
 * pass-through. This test builds a temporary repository carrying rule R1 and
 * asserts the gate exits non-zero when R1 has no test mapped: both when its
 * entry has an empty test list and when R1 has no entry at all. Then the same
 * gate runs on this repository and must exit 0.
 */
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { test } from 'node:test';

const GATE = fileURLToPath(new URL('../scripts/check-rule-tests.mjs', import.meta.url));
const ROOT = fileURLToPath(new URL('..', import.meta.url));
const RULE_LINE = 'Apply the money-safe rule before any send.';

function run(cwd: string): { status: number | null; output: string } {
  const result = spawnSync(process.execPath, [GATE], { cwd, encoding: 'utf8' });
  return { status: result.status, output: `${result.stdout ?? ''}${result.stderr ?? ''}` };
}

/** A minimal repository that carries R1 and passes the AGENTS.md policy scan. */
function repository(): string {
  const dir = mkdtempSync(join(tmpdir(), 'rule-tests-'));
  mkdirSync(join(dir, 'docs', 'skills'), { recursive: true });
  writeFileSync(
    join(dir, 'AGENTS.md'),
    '# Fixture\n\n## Chenzo safety rules\n\n- **R1 money-safe-coding** apply it.\n\n## Next section\n',
  );
  writeFileSync(join(dir, 'docs', 'skills', 'R1-money-safe-coding.md'), `# R1\n\n${RULE_LINE}\n`);
  return dir;
}

function writeMap(dir: string, rules: unknown[]): void {
  writeFileSync(
    join(dir, 'docs', 'skills', 'rule-tests.json'),
    JSON.stringify({ rules }, null, 2),
  );
}

test('a rule with an empty test list fails check-rule-tests', () => {
  const dir = repository();
  try {
    writeMap(dir, [
      {
        id: 'R1',
        ruleFile: 'docs/skills/R1-money-safe-coding.md',
        covers: RULE_LINE,
        tests: [],
      },
    ]);

    const { status, output } = run(dir);
    assert.equal(status, 1, `the gate must fail on a rule with no test:\n${output}`);
    assert.match(output, /docs\/skills\/rule-tests\.json: R1: no test/);
    assert.match(output, /rule-tests: 1 failure\(s\)/);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('a carried rule with no entry in rule-tests.json fails check-rule-tests', () => {
  const dir = repository();
  try {
    writeMap(dir, []);

    const { status, output } = run(dir);
    assert.equal(status, 1, `the gate must fail on an unmapped rule:\n${output}`);
    assert.match(output, /docs\/skills\/rule-tests\.json: R1 is carried but has no entry/);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('the clean fixture and this repository pass check-rule-tests', () => {
  const dir = repository();
  try {
    writeMap(dir, [
      {
        id: 'R1',
        ruleFile: 'docs/skills/R1-money-safe-coding.md',
        covers: RULE_LINE,
        tests: [
          {
            file: 'tests/fixture.test.ts',
            name: 'a fixture test that exists',
            command: 'node --import tsx --test tests/fixture.test.ts',
            fails: 'the fixture assertion fails with exit 1',
          },
        ],
      },
    ]);
    mkdirSync(join(dir, 'tests'), { recursive: true });
    writeFileSync(join(dir, 'tests', 'fixture.test.ts'), "test('a fixture test that exists', () => {});\n");
    mkdirSync(join(dir, 'scripts'), { recursive: true });
    writeFileSync(join(dir, 'scripts', 'contract-address-check.mjs'), 'process.exit(0);\n');

    const clean = run(dir);
    assert.equal(clean.status, 0, clean.output);
    assert.match(clean.output, /rule-tests: ok/);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
  const live = run(ROOT);
  assert.equal(live.status, 0, live.output);
  assert.match(live.output, /rule-tests: ok/);
});
