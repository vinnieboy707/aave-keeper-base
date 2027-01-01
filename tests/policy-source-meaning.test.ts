// PURPOSE: Test file that checks policy source meaning.test for aave-keeper-base.
/**
 * policy-source-meaning.test.ts — every policy names its source and every
 * vocabulary word carries a plain meaning and an anchor; every starred term in
 * a policy is defined in docs/VOCABULARY.md or docs/GLOSSARY.md.
 */
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { test } from 'node:test';

const register = readFileSync(fileURLToPath(new URL('../docs/policies/REGISTER.md', import.meta.url)), 'utf8');
const policy = JSON.parse(readFileSync(fileURLToPath(new URL('../policy.json', import.meta.url)), 'utf8')) as Record<string, unknown>;
const vocabulary = readFileSync(fileURLToPath(new URL('../docs/VOCABULARY.md', import.meta.url)), 'utf8');
const glossary = readFileSync(fileURLToPath(new URL('../docs/GLOSSARY.md', import.meta.url)), 'utf8');
const policyFiles = readdirSync('docs/policies')
  .filter((name) => name.endsWith('.md'))
  .map((name) => `docs/policies/${name}`);
const policyDocs = [...policyFiles, 'docs/standards/POLICIES.md'];

function cells(line: string): string[] {
  return line.split('|').slice(1, -1).map((cell) => cell.trim());
}

test('every policy.json parameter row names a source, a guarding test and a file', () => {
  const keys = Object.keys(policy).filter((key) => key !== 'version');
  for (const key of keys) {
    const line = register.split('\n').find((row) => row.startsWith(`| \`${key}\` |`));
    assert.ok(line, `policy parameter ${key} is missing from docs/policies/REGISTER.md`);
    const row = cells(line);
    assert.equal(row.length, 6, `${key} row has 6 columns`);
    for (const [index, cell] of row.entries()) assert.notEqual(cell, '', `${key} column ${index + 1} must not be empty`);
    assert.match(row[3] ?? '', /read|policy\.json|docs\//, `${key} source cell must name its source`);
    assert.match(row[4] ?? '', /`tests\//, `${key} guard cell must name a test file`);
    assert.match(row[5] ?? '', /`(src|scripts|config|policy)/, `${key} file cell must name a code path`);
  }
});

test('every VOCABULARY.md index row has a plain meaning and a real anchor', () => {
  const rows = vocabulary.split('\n').filter((line) => /^\|\s*\d+\s*\|/.test(line));
  assert.ok(rows.length >= 40, 'the vocabulary index keeps its terms');
  for (const line of rows) {
    const row = cells(line);
    assert.equal(row.length, 5, `vocabulary row "${row[1] ?? line}" has 5 columns`);
    assert.ok((row[3] ?? '').length >= 20, `term "${row[1]}" needs a plain meaning`);
    assert.notEqual(row[4] ?? '', '', `term "${row[1]}" needs an anchor`);
  }
});

test('every starred term in a policy or standard doc is defined in VOCABULARY.md or GLOSSARY.md', () => {
  const defined = `${vocabulary}\n${glossary}`.toLowerCase();
  const missing: string[] = [];
  for (const file of policyDocs) {
    const text = readFileSync(file, 'utf8');
    for (const match of text.matchAll(/(^|[^*\w])\*([A-Za-z][A-Za-z0-9 /_-]{1,40})\*/g)) {
      const term = (match[2] ?? '').trim();
      if (term === '') continue;
      if (!defined.includes(term.toLowerCase())) missing.push(`${file}: *${term}*`);
    }
  }
  assert.deepEqual(missing, [], `starred terms without a plain meaning: ${missing.join('; ')}`);
});

test('docs/standards/DEFINITIONS.md defines complete with the strict check clauses', () => {
  const definitions = readFileSync(fileURLToPath(new URL('../docs/standards/DEFINITIONS.md', import.meta.url)), 'utf8');
  const line = definitions.split('\n').find((l) => l.startsWith('- **complete**: ')) ?? '';
  for (const clause of ['exited 0', 'every test passed', 'strict lint clean', 'strict TypeScript clean', 'strict Python clean']) {
    assert.ok(line.includes(clause), `DEFINITIONS.md complete line must state ${clause}`);
  }
  assert.match(definitions, /^- \*\*complete \(code\)\*\*: .*exits 0.*strict lint.*strict TypeScript.*strict Python/m);
});
