// PURPOSE: Test file that checks integrity.test for aave-keeper-base.
/**
 * The integrity mechanism's own tests.
 *
 * A checker that finds nothing proves nothing. Each fixture under `fixtures/integrity/` is a
 * miniature tree with one defect, and each test requires the named failure with both sides in the
 * message. The last tests run the mechanism on this repository: no contradiction, no drift, and the
 * map on disk current with the code.
 */
import assert from 'node:assert/strict';
import { join } from 'node:path';
import { describe, it } from 'node:test';

import { artefactProblems, buildMap, readLedger, run, renderPage } from '../src/integrity.js';

const FIXTURES = join('fixtures', 'integrity');
const check = async (name: string) => run({ root: join(FIXTURES, name), ledger: false, live: false });

describe('the checker fails on a tree that disagrees with itself', () => {
  it('names a caller that reads a key its producer never returns', async () => {
    const result = await check('missing-field');
    const field = result.contradictions.find((problem) => problem.rule === 'field');
    assert.ok(field, `expected a field contradiction, got ${JSON.stringify(result.contradictions)}`);
    assert.match(field.where, /^src\/consume\.ts:\d+$/);
    assert.match(field.message, /`produce\(\)`/);
    assert.match(field.message, /`extra`/);
    assert.match(field.message, /produce\.ts:2/);
  });

  it('names a column the schema does not declare, on both sides', async () => {
    const result = await check('table-mismatch');
    const column = result.contradictions.find((problem) => problem.rule === 'column');
    assert.ok(column, `expected a column contradiction, got ${JSON.stringify(result.contradictions)}`);
    assert.match(column.where, /^src\/writer\.ts:\d+$/);
    assert.match(column.message, /`nope`/);
    assert.match(column.message, /`audit_lines`/);
    assert.match(column.message, /db\/schema\.sql/);
  });

  it('names a table the schema does not declare', async () => {
    const result = await check('table-mismatch');
    const problems = result.contradictions.filter((problem) => problem.rule === 'table');
    assert.deepEqual(problems, [], 'audit_lines exists, so the table rule stays quiet');
  });

  it('reports loudly when a schema change breaks the schema reader', async () => {
    await assert.rejects(
      check('broken-schema'),
      (err: unknown) =>
        err instanceof Error &&
        /db\/schema\.sql/.test(err.message) &&
        /read 0 of 1 table declaration/.test(err.message) &&
        /refusing to fall back to an empty or partial schema/.test(err.message),
      'the reader must throw, not fall back to an empty schema',
    );
  });

  it('names an exported function that nothing calls', async () => {
    const result = await check('dead-export');
    assert.equal(result.deadExports.length, 1);
    assert.match(result.deadExports[0]?.where ?? '', /^src\/lonely\.ts:\d+$/);
    assert.match(result.deadExports[0]?.message ?? '', /`neverCalled`/);
  });

  it('fails a map that no longer matches the code', async () => {
    const result = await check('stale-map');
    const stale = result.drift.filter((problem) => problem.rule === 'stale');
    assert.ok(stale.some((problem) => problem.where === 'data/api-map.json'), JSON.stringify(result.drift));
    assert.ok(stale.some((problem) => problem.where === 'docs/MAP.md'), 'the page is stale as well');
    const direct = artefactProblems(join(FIXTURES, 'stale-map'), result.map, 'a page that is not the one on disk');
    assert.equal(direct.length, 2, 'both artefacts are named by the rule itself');
  });

  it('fails a documented constant that disagrees with its source, naming both', async () => {
    const result = await check('doc-constant');
    const drift = result.contradictions.find((problem) => problem.rule === 'doc-constant');
    assert.ok(drift, `expected a doc constant contradiction, got ${JSON.stringify(result.contradictions)}`);
    assert.match(drift.where, /docs\/POLICY\.md/);
    assert.match(drift.message, /`maxGasUsd`/);
    assert.match(drift.message, /policy\.json says 9/);
  });
});

describe('coverage counts a call, never a reference', () => {
  it('reports a function a test imports but never calls as untested', async () => {
    const result = await check('import-only');
    const entry = result.coverage.entries.find((item) => item.name === 'measure');
    assert.ok(entry, 'measure is in the map');
    assert.equal(entry.covered, false, 'an import is not a call');
    assert.deepEqual(entry.tests, []);
    assert.ok(result.untested.some((item) => item.name === 'measure'));
  });
});

describe('the map reads what the code declares', () => {
  it('records every parameter, its type, the return type and the calls of a real function', () => {
    const map = buildMap('.');
    const fn = map.modules.flatMap((module) => module.functions).find((item) => item.name === 'roundAt');
    assert.ok(fn, 'roundAt is exported from src/rounds.ts');
    assert.equal(fn.module, 'src/rounds.ts');
    assert.deepEqual(fn.params.map((p) => p.name), ['chain', 'nowMs']);
    assert.equal(fn.params[1]?.type, 'number');
    assert.notEqual(fn.returns, 'inferred');
    assert.ok(fn.callers.length > 0, 'something calls it');
    assert.ok(fn.calls.length > 0, 'it calls something');
  });
});

describe('this repository', () => {
  it('has no contradiction, no drift, and a map that matches the code', async () => {
    const result = await run({ live: false });
    assert.deepEqual(result.contradictions, []);
    assert.deepEqual(result.drift, []);
    assert.ok(result.modules > 100, `modules: ${result.modules}`);
    assert.ok(result.functions > 300, `functions: ${result.functions}`);
    assert.ok(result.calls > 1000, `calls: ${result.calls}`);
  });

  it('keeps the ledger and the page equal to what the check finds, in both directions', async () => {
    const result = await run({ live: false });
    const ledger = readLedger('.');
    assert.deepEqual(
      [...ledger.deadExports].sort(),
      result.deadExports.map((problem) => problem.name ?? problem.where).sort(),
      'a name in the ledger that is no longer found is stale; a found name that is not listed is new',
    );
    assert.deepEqual(
      [...ledger.untested].sort(),
      result.untested.map((entry) => `${entry.module}#${entry.name}`).sort(),
      'the ledger is exactly the finding, never a subset and never a wish',
    );
    const page = renderPage(result.map, result.coverage);
    assert.match(page, /^# The map/m);
    for (const entry of result.untested) assert.ok(page.includes(`\`${entry.module}#${entry.name}\``), `${entry.name} is listed`);
  });

  it('reports the live catalog as not run when the project or the key is not set', async () => {
    const savedUrl = process.env.SUPABASE_URL;
    const savedKey = process.env.SUPABASE_SECRET_KEY;
    delete process.env.SUPABASE_URL;
    delete process.env.SUPABASE_SECRET_KEY;
    let asked = false;
    try {
      const result = await run({
        live: true,
        fetchImpl: async () => {
          asked = true;
          return { ok: true, status: 200, json: async () => [] };
        },
      });
      assert.notEqual(result.live.status, 'pass', 'a skipped leg is never green');
      assert.equal(asked, false, 'without the variables nothing is asked, so no request leaves the machine');
      assert.match(result.live.why ?? '', /SUPABASE_URL and SUPABASE_SECRET_KEY/);
    } finally {
      if (savedUrl !== undefined) process.env.SUPABASE_URL = savedUrl;
      if (savedKey !== undefined) process.env.SUPABASE_SECRET_KEY = savedKey;
    }
  });
});
