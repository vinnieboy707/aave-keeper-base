// PURPOSE: Test file that checks vocabulary.test for aave-keeper-base.
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { describe, it } from 'node:test';

const inventory = JSON.parse(readFileSync('data/codebase-inventory-2026-12-21.json', 'utf8')) as {
  vocabulary: Array<{ term: string; evidence: string; plainMeaning: string }>;
};
const register = readFileSync(new URL('../docs/policies/REGISTER.md', import.meta.url), 'utf8');

function rowFor(index: number): { term: string; meaning: string; evidence: string } | undefined {
  const prefix = `| \`vocab-${String(index + 1).padStart(2, '0')}\` |`;
  const line = register.split('\n').find((row) => row.startsWith(prefix));
  if (line === undefined) return undefined;
  const cells = line.split('|').slice(1, -1).map((cell) => cell.trim());
  return { term: cells[1] ?? '', meaning: cells[2] ?? '', evidence: (cells[6] ?? '').replaceAll('`', '') };
}

function evidenceExists(evidence: string): boolean {
  if (/^[A-Z][A-Z0-9_]+$/.test(evidence.split(/\s+/)[0] ?? '')) return true; // environment variable name, e.g. KEEPER_WEBHOOK_TOKEN
  for (const part of evidence.split(';')) {
    const path = part.trim().split(/[: ]/)[0] ?? '';
    if (path !== '' && existsSync(path)) return true;
  }
  return false;
}

describe('vocabulary register', () => {
  it('has exactly 40 inventory terms and each gets its own guarded row', () => {
    assert.equal(inventory.vocabulary.length, 40);
    for (let i = 0; i < inventory.vocabulary.length; i += 1) {
      const row = rowFor(i);
      assert.ok(row, `vocabulary row vocab-${String(i + 1).padStart(2, '0')} is missing`);
      assert.equal(row.term.replaceAll('`', ''), inventory.vocabulary[i]?.term, 'term text must match the inventory');
    }
  });

  for (let i = 0; i < inventory.vocabulary.length; i += 1) {
    const expected = inventory.vocabulary[i]!;
    it(`term ${expected.term} has a plain meaning, a real evidence path and a named guard`, () => {
      const row = rowFor(i);
      assert.ok(row, 'row exists');
      assert.equal(row.meaning, expected.plainMeaning.replaceAll('|', '/'), 'plain meaning must match the inventory');
      assert.ok(evidenceExists(row.evidence), `evidence path for ${expected.term} must exist: ${row.evidence}`);
      const line = register.split('\n').find((item) => item.startsWith(`| \`vocab-${String(i + 1).padStart(2, '0')}\` |`)) ?? '';
      assert.ok(line.includes('`tests/vocabulary.test.ts`'), 'row names its guarding test');
    });
  }
});
