// PURPOSE: Fail when a source file lacks a purpose line or an active file is unreferenced, and when the repository breaks an AGENTS.md rule.

import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const GATES = ['../scripts/file_purposes.py', '../scripts/agents_rules.py'] as const;

for (const gate of GATES) {
  const name = gate.split('/').pop() ?? gate;
  test(`${name} --check passes`, () => {
    const result = spawnSync('python3', [fileURLToPath(new URL(gate, import.meta.url)), '--check', '--root', ROOT], {
      encoding: 'utf8',
      env: { ...process.env, PYTHONDONTWRITEBYTECODE: '1' },
    });
    assert.equal(result.status, 0, `${name} failed:\n${result.stdout}\n${result.stderr}`);
  });
}
