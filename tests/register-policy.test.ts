// PURPOSE: Test file that checks register policy.test for aave-keeper-base.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { describe, it } from 'node:test';

const policy = JSON.parse(readFileSync(new URL('../policy.json', import.meta.url), 'utf8')) as Record<string, unknown>;
const register = readFileSync('docs/policies/REGISTER.md', 'utf8');
const policyTests = readFileSync('tests/policy.test.ts', 'utf8');
const profitFloorTests = readFileSync('tests/profit-floor.test.ts', 'utf8');

function parameterRows(): string[][] {
  return register
    .split('\n')
    .filter((line) => line.startsWith('| `') && !line.startsWith('| `AGENTS-') && !line.startsWith('| `vocab-') && !line.startsWith('| `max') && !line.startsWith('| `min') && !line.startsWith('| `tip') && !line.startsWith('| `require') && !line.startsWith('| `block') && !line.startsWith('| `cooldown') && !line.startsWith('| `allowed'))
    .map((line) => line.split('|').slice(1, -1).map((cell) => cell.trim()));
}

describe('policy register', () => {
  it('lists every policy.json parameter once with its live value', () => {
    const keys = Object.keys(policy).filter((key) => key !== 'version');
    for (const key of keys) {
      const line = register.split('\n').find((row) => row.startsWith(`| \`${key}\` |`));
      assert.ok(line, `policy parameter ${key} is missing from docs/policies/REGISTER.md`);
      assert.ok(line.includes(`\`${JSON.stringify(policy[key])}\``), `${key} value in REGISTER.md must match policy.json`);
    }
    const rows = register.split('\n').filter((row) => /^\| `[a-zA-Z]+` \|/.test(row) && !row.startsWith('| `AGENTS-') && !row.startsWith('| `vocab-'));
    assert.equal(rows.length, keys.length, 'REGISTER.md has exactly one row per policy.json parameter');
  });

  it('names a real guarding test for every parameter, and the test text exists', () => {
    for (const key of Object.keys(policy).filter((name) => name !== 'version')) {
      const line = register.split('\n').find((row) => row.startsWith(`| \`${key}\` |`)) ?? '';
      const match = /`tests\/(policy|profit-floor)\.test\.ts` -> `([^`]+)`/.exec(line);
      assert.ok(match, `${key} must name tests/policy.test.ts or tests/profit-floor.test.ts and a test title`);
      const source = match[1] === 'policy' ? policyTests : profitFloorTests;
      assert.ok(source.includes(match[2] ?? ''), `${key} guard title "${match[2]}" does not exist in the named test file`);
    }
  });

  it('has a non-empty guard for every AGENTS.md policy row', () => {
    const rows = register.split('\n').filter((row) => row.startsWith('| `AGENTS-'));
    assert.ok(rows.length >= 6, 'AGENTS.md policies are listed');
    for (const row of rows) {
      const cells = row.split('|').slice(1, -1).map((cell) => cell.trim());
      assert.equal(cells.length, 6, `row ${cells[0]} has 6 columns`);
      for (const cell of cells) assert.notEqual(cell, '');
    }
  });
});

void parameterRows;
