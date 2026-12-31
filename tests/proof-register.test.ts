// PURPOSE: Test file that checks proof register.test for aave-keeper-base.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { describe, it } from 'node:test';
// @ts-expect-error -- plain .mjs guard script has no type declarations
import { validateRegister } from '../scripts/proof-register-check.mjs';

const rows = JSON.parse(readFileSync('docs/PROOF-REGISTER.json', 'utf8')).rows as Array<Record<string, unknown>>;
const md = readFileSync('docs/PROOF-REGISTER.md', 'utf8');

describe('proof register', () => {
  it('every row has a source and a quote that matches', () => {
    assert.ok(rows.length >= 90, `expected a full register, got ${rows.length}`);
    assert.deepEqual(validateRegister(rows), []);
  });

  it('has one markdown row per JSON row and marks DERIVED rules', () => {
    const mdRows = md.split('\n').filter((line) => line.startsWith('| `'));
    assert.equal(mdRows.length, rows.length);
    const derived = rows.filter((row) => row.derived !== undefined);
    assert.ok(derived.length >= 1);
    for (const row of derived) {
      assert.ok(md.includes(`DERIVED ${(row.derived as { date: string }).date}`), `${row.id} is marked DERIVED`);
    }
  });

  it('fails a row with no source, a dead link, a stale quote or a DERIVED row with a quote', () => {
    assert.ok(validateRegister([{ ...rows[0], source: undefined }]).some((error: string) => error.includes('missing source')));
    assert.ok(validateRegister([{ ...rows[0], link: 'docs/NO-SUCH-FILE.md#L1' }]).some((error: string) => error.includes('dead link')));
    assert.ok(validateRegister([{ ...rows[0], quote: 'this quote is not in the line' }]).some((error: string) => error.includes('quote no longer matches')));
    assert.ok(validateRegister([{ ...rows[0], link: 'docs/KEYS.md#L99999' }]).some((error: string) => error.includes('outside the file')));
    assert.ok(
      validateRegister([{ ...rows[0], link: 'AGENTS.md#chenzo-safety-rules', quote: 'this quote is not in the line' }]).some((error: string) =>
        error.includes('quote no longer matches source'),
      ),
      'a section anchor must not skip the source.line quote check',
    );
    assert.ok(validateRegister([{ ...rows[0], derived: { date: '2026-12-21', reason: 'test' } }]).some((error: string) => error.includes('must not carry a quote')));
    assert.ok(validateRegister([{ ...rows[0], derived: { date: '2026-12-21', reason: '' }, quote: undefined }]).some((error: string) => error.includes('needs date and reason')));
    assert.ok(validateRegister([{ ...rows[0], test: 'tests/no-such.test.ts' }]).some((error: string) => error.includes('missing test file')));
  });
});
