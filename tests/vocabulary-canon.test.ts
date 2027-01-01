// PURPOSE: Test file that checks vocabulary canon.test for aave-keeper-base.
/**
 * Vocabulary canon tests (m340).
 *
 * A small scratch repository proves the three hard failures of
 * `scripts/vocabulary-canon-check.ts`: a fake term in code with no definition,
 * a definition with no occurrence, and an occurrence line that went stale after
 * a file change. Each proof runs the CLI so the exit code is the real one.
 */
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, it } from 'node:test';
import {
  VOCABULARY_CANON_PATH,
  checkCoreVocabularyDefinitions,
  checkVocabularyCanon,
  extractUsedVocabulary,
  listRepoPaths,
  listRepoTextFiles,
  parseVocabularyCanon,
  regenerateVocabularyCanon,
  renderVocabularyCanon,
  scanFilesForTerms,
  termRegex,
} from '../src/vocabulary-canon.js';

const ROOT = process.cwd();
const SCRIPT = fileURLToPath(new URL('../scripts/vocabulary-canon-check.ts', import.meta.url));

function put(dir: string, rel: string, text: string): void {
  const full = join(dir, rel);
  mkdirSync(dirname(full), { recursive: true });
  writeFileSync(full, text);
}

function runCheck(dir: string): { status: number | null; stdout: string; stderr: string } {
  const result = spawnSync(process.execPath, ['--import', 'tsx', SCRIPT, '--root', dir], {
    cwd: ROOT,
    encoding: 'utf8',
    timeout: 120000,
  });
  return { status: result.status, stdout: String(result.stdout ?? ''), stderr: String(result.stderr ?? '') };
}

function buildFixture(): { dir: string; canon: string } {
  const dir = mkdtempSync(join(tmpdir(), 'vocab-canon-'));
  put(
    dir,
    'docs/VOCABULARY.md',
    '# VOCABULARY\n\n| # | Word | Canonical form | Definition | Anchor |\n| --- | --- | --- | --- | --- |\n' +
      '| 1 | alpha | `alpha` | The first test term. | `src/a.ts` |\n' +
      '| 2 | complete | `complete` | A project, component or item is complete only when its full check was run on the current code, exited 0, and showed every test passed, strict lint clean, strict TypeScript clean and strict Python clean (each where the project uses that language or tool); a check that was not run, was skipped, or did not exit 0 means not complete, and a code change after the check makes the claim out of date until the check is run again. | `src/a.ts` |\n',
  );
  put(dir, 'docs/GLOSSARY.md', '# Glossary\n\n**Alpha** — The first test term.\n');
  put(
    dir,
    'data/codebase-inventory-2026-12-21.json',
    `${JSON.stringify({ vocabulary: [{ term: 'alpha', evidence: 'src/a.ts', plainMeaning: 'The first test term.' }] }, null, 2)}\n`,
  );
  put(
    dir,
    'docs/standards/DEFINITIONS.md',
    '# Definitions\n\n## B. Reason codes\nSource: test.\n\n`BAD_CODE` wrong thing | `OTHER_CODE` other thing.\n\n## C. Votes\n\n- one\n',
  );
  put(
    dir,
    'db/t.sql',
    "create table public.demo (\n  id bigint not null,\n  status text not null check (status in ('open', 'closed'))\n);\n",
  );
  const q = String.fromCharCode(39);
  const logLine = 'export const log = { level' + ': ' + q + 'info' + q + ' };';
  const stateLine = 'export const state = { status' + ': ' + q + 'open' + q + ' };';
  const eventLine = 'export const KEEPER_EVENT_' + 'KINDS = [' + q + 'evt_one' + q + '];';
  const errorLine = 'export class ' + 'DemoError' + ' extends Error {}';
  const timeLine = 'export const when = { timeZone' + ': ' + q + 'America/Los_Angeles' + q + ' };';
  put(
    dir,
    'src/a.ts',
    `export const alpha = 1;\n${logLine}\n${stateLine}\n${eventLine}\n${errorLine}\n${timeLine}\n// alpha open BAD_CODE complete\n`,
  );
  put(dir, 'package.json', `${JSON.stringify({ scripts: { 'check:demo': 'node scripts/demo.mjs' } }, null, 2)}\n`);
  // The canon is created before the scan so the scanner skips it like the real tree.
  put(dir, VOCABULARY_CANON_PATH, '# placeholder\n');
  const terms = [
    { term: 'alpha', category: 'shared-vocabulary', definition: 'The first test term.', source: 'docs/VOCABULARY.md row 1; docs/GLOSSARY.md "Alpha"; data/codebase-inventory-2026-12-21.json vocabulary[0]' },
    { term: 'complete', category: 'shared-vocabulary', definition: 'A project, component or item is complete only when its full check was run on the current code, exited 0, and showed every test passed, strict lint clean, strict TypeScript clean and strict Python clean (each where the project uses that language or tool); a check that was not run, was skipped, or did not exit 0 means not complete, and a code change after the check makes the claim out of date until the check is run again.', source: 'docs/VOCABULARY.md row 2' },
    { term: 'info', category: 'log-level', definition: 'Normal information log level.', source: 'src/a.ts log literal' },
    { term: 'open', category: 'status-value', definition: 'Status value: the item is open.', source: 'db/t.sql check; src/a.ts literal' },
    { term: 'closed', category: 'status-value', definition: 'Status value: the item is closed.', source: 'db/t.sql check' },
    { term: 'evt_one', category: 'event-name', definition: 'A test event name.', source: 'src/a.ts KEEPER_EVENT_KINDS' },
    { term: 'DemoError', category: 'error-kind', definition: 'A test error class.', source: 'src/a.ts class' },
    { term: 'America/Los_Angeles', category: 'pt-time', definition: 'The Pacific Time zone name.', source: 'src/a.ts timeZone literal' },
    { term: 'BAD_CODE', category: 'gate-code', definition: 'Wrong thing.', source: 'docs/standards/DEFINITIONS.md §B' },
    { term: 'OTHER_CODE', category: 'gate-code', definition: 'Other thing.', source: 'docs/standards/DEFINITIONS.md §B' },
    { term: 'check:demo', category: 'gate-code', definition: 'A test gate command.', source: 'package.json scripts.check:demo' },
    { term: 'public.demo', category: 'table-name', definition: 'A test table.', source: 'db/t.sql:1' },
    { term: 'id', category: 'column-name', definition: 'A test id column.', source: 'db/t.sql:2' },
    { term: 'status', category: 'column-name', definition: 'A test status column.', source: 'db/t.sql:3' },
  ].map((term, index) => ({ ...term, id: `V${String(index + 1).padStart(3, '0')}`, occurrences: [] as string[] }));
  const repo = listRepoTextFiles(dir);
  const occurrences = scanFilesForTerms(repo.files, terms.map((term) => term.term));
  for (const term of terms) term.occurrences = occurrences.get(term.term) ?? [];
  const canon = renderVocabularyCanon(terms, repo, occurrences);
  put(dir, VOCABULARY_CANON_PATH, canon);
  return { dir, canon };
}

describe('vocabulary canon check', () => {
  it('passes on the scratch fixture and prints the term count', () => {
    const { dir, canon } = buildFixture();
    try {
      const result = runCheck(dir);
      assert.equal(result.status, 0, result.stderr || result.stdout);
      assert.match(result.stdout, /vocabulary OK: 14 terms, \d+ files scanned, 1 skipped, \d+ occurrence lines, 0 orphans/);
      const parsed = parseVocabularyCanon(canon);
      assert.equal(parsed.terms.length, 14, 'the parser reads every term row');
      assert.ok(termRegex('alpha').test('export const alpha = 1;'), 'the word-boundary regex matches a whole token');
      assert.ok(listRepoPaths(dir).includes('src/a.ts'), 'the repo walk lists tracked files');
      const scanned = listRepoTextFiles(dir);
      const used = extractUsedVocabulary(dir, scanned.files);
      assert.ok(used.terms.some((item) => item.term === 'alpha'), 'extraction finds the vocabulary row');
      assert.equal(checkVocabularyCanon(dir).ok, true, 'the module check agrees with the CLI');
      assert.equal(regenerateVocabularyCanon(dir).termCount, 14, 'regeneration keeps every term');
      assert.equal(runCheck(dir).status, 0, 'the canon is still green after regeneration');
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('fails when a fake term is added to code with no definition, and passes again when removed', () => {
    const { dir } = buildFixture();
    try {
      const source = join(dir, 'src', 'a.ts');
      const before = readFileSync(source, 'utf8');
      const q = String.fromCharCode(39);
      const probe = 'export const probe = { level' + ': ' + q + 'trace' + q + ' };';
      writeFileSync(source, `${before}${probe}\n`);
      const red = runCheck(dir);
      assert.equal(red.status, 1, red.stdout || red.stderr);
      assert.match(red.stderr, /vocabulary FAILED: 14 terms.*undefined=1/);
      assert.match(red.stderr, /ORPHAN undefined term "trace" used as log-level at src\/a\.ts:/);
      writeFileSync(source, before);
      const green = runCheck(dir);
      assert.equal(green.status, 0, green.stderr || green.stdout);
      assert.match(green.stdout, /vocabulary OK: 14 terms/);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('fails when a definition never occurs', () => {
    const { dir, canon } = buildFixture();
    try {
      const row = '| V099 | `neverusedterm` | shared-vocabulary | A term with no occurrence. | test source |\n';
      const withRow = canon.replace('## Files skipped', `${row}\n## Files skipped`);
      const withBlock = `${withRow}\n### V099 \`neverusedterm\`\n\n\`\`\`text\n\`\`\`\n`;
      writeFileSync(join(dir, VOCABULARY_CANON_PATH), withBlock);
      const result = runCheck(dir);
      assert.equal(result.status, 1, result.stdout || result.stderr);
      assert.match(result.stderr, /unused=1/);
      assert.match(result.stderr, /ORPHAN unused definition "neverusedterm" \(V099\): 0 occurrences/);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('fails when an occurrence line is out of date after a file change', () => {
    const { dir } = buildFixture();
    try {
      const source = join(dir, 'src', 'a.ts');
      const before = readFileSync(source, 'utf8');
      writeFileSync(source, `${before}// alpha again\n`);
      const red = runCheck(dir);
      assert.equal(red.status, 1, red.stdout || red.stderr);
      assert.match(red.stderr, /out-of-date=1/);
      assert.match(red.stderr, /ORPHAN out-of-date occurrences "alpha" \(V001\): canon has \d+, scan has \d+; missing src\/a\.ts:8/);
      writeFileSync(source, before);
      const green = runCheck(dir);
      assert.equal(green.status, 0, green.stderr || green.stdout);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});

describe('core vocabulary definition guard', () => {
  it('fails on a blank definition and passes when the definition is restored', () => {
    const { dir } = buildFixture();
    try {
      const file = join(dir, 'docs', 'VOCABULARY.md');
      const good = readFileSync(file, 'utf8');
      const blank = good.replace('The first test term.', '');
      writeFileSync(file, blank);
      const red = runCheck(dir);
      assert.equal(red.status, 1, red.stdout || red.stderr);
      assert.match(red.stderr, /ORPHAN core vocabulary term "alpha": definition is empty/);
      writeFileSync(file, good);
      const green = runCheck(dir);
      assert.equal(green.status, 0, green.stderr || green.stdout);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('fails on a dead anchor path and on a missing npm script anchor', () => {
    const { dir } = buildFixture();
    try {
      const file = join(dir, 'docs', 'VOCABULARY.md');
      const good = readFileSync(file, 'utf8');
      writeFileSync(file, good.replace('`src/a.ts`', '`src/missing.ts`'));
      const badPath = runCheck(dir);
      assert.equal(badPath.status, 1, badPath.stdout || badPath.stderr);
      assert.match(badPath.stderr, /ORPHAN core vocabulary term "alpha": anchor "src\/missing\.ts" does not exist/);
      writeFileSync(file, good.replace('`src/a.ts`', '`npm run check:not-a-script`'));
      const badScript = runCheck(dir);
      assert.equal(badScript.status, 1, badScript.stdout || badScript.stderr);
      assert.match(badScript.stderr, /ORPHAN core vocabulary term "alpha": anchor script "npm run check:not-a-script" is not in package\.json/);
      writeFileSync(file, good);
      const green = runCheck(dir);
      assert.equal(green.status, 0, green.stderr || green.stdout);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});

describe('core vocabulary definitions', () => {
  it('accepts the repository table and refuses an empty definition, duplicate term and missing anchor', () => {
    assert.deepEqual(checkCoreVocabularyDefinitions(ROOT), []);
    const dir = mkdtempSync(join(tmpdir(), 'vocab-core-'));
    try {
      put(dir, 'package.json', JSON.stringify({ scripts: { 'check:vocab': 'x' } }));
      put(dir, 'src/a.ts', 'export const alpha = 1;\n');
      const good = '# VOCABULARY\n\n| # | Word | Canonical form | Definition | Anchor |\n| --- | --- | --- | --- | --- |\n| 1 | alpha | `alpha` | First term. | `src/a.ts` |\n| 2 | complete | `complete` | A project, component or item is complete only when its full check was run on the current code, exited 0, and showed every test passed, strict lint clean, strict TypeScript clean and strict Python clean (each where the project uses that language or tool); a check that was not run, was skipped, or did not exit 0 means not complete, and a code change after the check makes the claim out of date until the check is run again. | `src/a.ts` |\n';
      put(dir, 'docs/VOCABULARY.md', good);
      assert.deepEqual(checkCoreVocabularyDefinitions(dir), []);
      put(dir, 'docs/VOCABULARY.md', good.replace('First term.', ''));
      assert.ok(checkCoreVocabularyDefinitions(dir).some((line) => /definition is empty/.test(line)));
      put(dir, 'docs/VOCABULARY.md', `${good}| 2 | alpha | \`alpha\` | Again. | \`src/a.ts\` |\n`);
      assert.ok(checkCoreVocabularyDefinitions(dir).some((line) => /listed twice/.test(line)));
      put(dir, 'docs/VOCABULARY.md', good.replace(/^\| 2 \| complete .*$/m, ''));
      assert.ok(checkCoreVocabularyDefinitions(dir).some((line) => /term "complete": the strict definition is missing/.test(line)));
      put(dir, 'docs/VOCABULARY.md', good.replace('strict Python clean', 'the rest'));
      assert.ok(checkCoreVocabularyDefinitions(dir).some((line) => /term "complete": definition does not state strict Python/.test(line)));
      put(dir, 'docs/VOCABULARY.md', good);
      put(dir, 'docs/VOCABULARY.md', good.replace('src/a.ts', 'src/missing.ts'));
      assert.ok(checkCoreVocabularyDefinitions(dir).some((line) => /does not exist/.test(line)));
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
