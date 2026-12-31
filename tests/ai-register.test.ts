// PURPOSE: Test file that checks ai register.test for aave-keeper-base.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { describe, it } from 'node:test';

const inventory = JSON.parse(readFileSync('data/codebase-inventory-2026-12-21.json', 'utf8')) as {
  components: Array<{ id: string; group: string; status: string }>;
};
const register = readFileSync(new URL('../docs/AI-REGISTER.md', import.meta.url), 'utf8');
const aiIds = inventory.components.filter((row) => row.group === 'AI components').map((row) => row.id);

function registerRows(): string[][] {
  return register
    .split('\n')
    .filter((line) => line.startsWith('| `ai-components-'))
    .map((line) => line.split('|').slice(1, -1).map((cell) => cell.trim()));
}

describe('AI components register', () => {
  it('has one row for every AI component in the inventory', () => {
    const rows = registerRows();
    assert.equal(rows.length, aiIds.length, `inventory has ${aiIds.length} AI components`);
    assert.deepEqual(rows.map((row) => row[0]?.replaceAll('`', '')).sort(), [...aiIds].sort());
  });

  it('gives every row an implementation, data source, tool and status', () => {
    for (const row of registerRows()) {
      assert.equal(row.length, 6, `row ${row[0]} must have 6 columns`);
      for (const cell of row) assert.notEqual(cell, '', `row ${row[0]} has an empty cell`);
    }
  });

  it('states strict mode for every row and keeps the inventory status', () => {
    assert.match(register, /Every row is set to strict mode: no silent fallback/);
    assert.match(register, /failed read is reported\s+`FAILED`/);
    assert.match(register.replace(/\s+/g, ' '), /every output carries its source and a Pacific read time/);
    const statusById = new Map(inventory.components.map((row) => [row.id, row.status]));
    for (const row of registerRows()) {
      const id = row[0]?.replaceAll('`', '') ?? '';
      assert.equal(row[5], statusById.get(id), `status for ${id} must match the inventory`);
    }
  });
});
