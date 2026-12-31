// PURPOSE: Test file that checks user journey.test for aave-keeper-base.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { describe, it } from 'node:test';

const doc = readFileSync(new URL('../docs/USER-JOURNEY.md', import.meta.url), 'utf8');

describe('user journey', () => {
  it('has a numbered table with what Chenzo does, sees, the command and done status', () => {
    const rows = doc.split('\n').filter((line) => /^\| \d+ \|/.test(line));
    assert.ok(rows.length >= 10, 'at least 10 steps');
    for (const row of rows) {
      const cells = row.split('|').slice(1, -1).map((cell) => cell.trim());
      assert.equal(cells.length, 6, `row ${cells[0]} has 6 columns`);
      for (const cell of cells) assert.notEqual(cell, '', `row ${cells[0]} has an empty cell`);
    }
  });

  it('never asks for a Basescan API key and names ETHERSCAN_API_KEY for both chains', () => {
    assert.match(doc, /never asks for a Basescan API key/i);
    assert.match(doc, /ETHERSCAN_API_KEY/);
    assert.match(doc, /8453/);
    assert.match(doc, /42161/);
    assert.equal(/set\s+BASESCAN_API_KEY/i.test(doc), false);
  });
});
