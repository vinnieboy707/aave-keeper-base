// PURPOSE: Test file that checks power48.test for aave-keeper-base.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';

const POWER = readFileSync(new URL('../docs/doctrine/POWER_48.md', import.meta.url), 'utf8');
const GLOSSARY = readFileSync(new URL('../docs/GLOSSARY.md', import.meta.url), 'utf8');
const POLICY = readFileSync(new URL('../docs/POLICY.md', import.meta.url), 'utf8');
const CONTROLS = readFileSync(new URL('../controls.json', import.meta.url), 'utf8');

type Law = { n: number; title: string; body: string };

function parseLaws(text: string): Law[] {
  const parts = text.split(/^### Law (\d+) — (.+)$/gm);
  const laws: Law[] = [];
  for (let i = 1; i + 2 < parts.length + 1; i += 3) {
    if (parts[i] === undefined) break;
    laws.push({ n: Number(parts[i]), title: (parts[i + 1] ?? '').trim(), body: parts[i + 2] ?? '' });
  }
  if (laws.length !== 48) throw new Error(`expected 48 laws, parsed ${laws.length}`);
  const seen = new Set<number>();
  for (const law of laws) {
    if (!Number.isInteger(law.n) || law.n < 1 || law.n > 48) throw new Error(`bad law number ${law.n}`);
    if (seen.has(law.n)) throw new Error(`duplicate law ${law.n}`);
    seen.add(law.n);
    for (const field of ['**Lawful rule:**', '**Guardrail:**', '**Applies here:**', '**Checked by:**']) {
      const idx = law.body.indexOf(field);
      if (idx < 0) throw new Error(`law ${law.n} is missing ${field}`);
      const rest = (law.body.slice(idx + field.length).split('\n')[0] ?? '').trim();
      if (rest.length < 10) throw new Error(`law ${law.n} has an empty ${field}`);
    }
  }
  for (let n = 1; n <= 48; n += 1) if (!seen.has(n)) throw new Error(`law ${n} is missing`);
  return laws;
}

test('the doctrine keeps all 48 laws, each with a rule, guardrail, application and check', () => {
  const laws = parseLaws(POWER);
  assert.equal(laws.length, 48);
  assert.equal(laws[0]?.title, 'Never outshine the master');
  assert.match(laws[2]?.title ?? '', /Conceal your intentions/);
  assert.match(laws[47]?.title ?? '', /Assume formlessness/);
});

test('a policy file that loses a law fails this test', () => {
  const start = POWER.indexOf('### Law 48 —');
  assert.ok(start > 0, 'Law 48 heading must exist');
  const muted = POWER.slice(0, start);
  assert.throws(() => parseLaws(muted), /expected 48 laws, parsed 47/);
  const missingField = POWER.replace('**Guardrail:**', 'Guardrail removed:');
  assert.throws(() => parseLaws(missingField), /missing \*\*Guardrail:\*\*/);
});

test('the lawful boundary sits above every law', () => {
  assert.match(POWER, /## The lawful boundary/);
  assert.match(POWER, /No deception of counterparties/);
  assert.match(POWER, /No breaking contracts, securities law or tax law/);
  assert.match(POWER, /No fake claims to buyers, lenders, grantors or employers/);
  assert.match(POWER, /No harming third parties/);
  assert.match(POWER, /When a rule breaks the boundary, refuse/);
});

test('the shared vocabulary carries the doctrine terms and cites the doctrine file', () => {
  assert.match(GLOSSARY, /## 7\. Power doctrine vocabulary/);
  assert.match(GLOSSARY, /doctrine\/POWER_48\.md/);
  for (const term of [
    'Lawful boundary',
    'Conceal intentions',
    'Option control',
    'Concentration of force',
    'Timing window',
    'Endgame',
    'Spotless reputation',
    'Boldness inside policy',
    'Formlessness',
    'Root-cause closure',
    'Cost of a free lunch',
  ]) {
    assert.ok(GLOSSARY.includes(term), `glossary lost the term: ${term}`);
  }
});

test('the money policy cites the doctrine and maps the binding laws', () => {
  assert.match(POLICY, /## Power doctrine in the money rules/);
  assert.match(POLICY, /doctrine\/POWER_48\.md/);
  assert.match(POLICY, /\| 3, 16 \|/);
  assert.match(POLICY, /\| 5, 9, 46 \|/);
  assert.match(POLICY, /\| 15, 26, 42 \|/);
  assert.match(POLICY, /\| 23, 28, 29, 35, 47 \|/);
  assert.match(POLICY, /\| 31, 40 \|/);
  assert.match(POLICY, /\| 18, 20, 48 \|/);
  assert.match(POLICY, /\| 10, 19 \|/);
});

test('the control register pins the doctrine and fails when it is lost', () => {
  const controls = JSON.parse(CONTROLS) as { controls: Array<{ id: string; enforcedIn: string; evidence: string; onFailure: string }> };
  const d04 = controls.controls.find((c) => c.id === 'D-04');
  assert.ok(d04, 'D-04 control is missing');
  assert.equal(d04.enforcedIn, 'docs/doctrine/POWER_48.md:The lawful boundary');
  assert.equal(d04.evidence, 'tests/power48.test.ts');
  assert.equal(d04.onFailure, 'record');
  const anchor = d04.enforcedIn.split(':')[1] ?? '';
  assert.ok(POWER.includes(anchor), 'the D-04 anchor line left the doctrine file');
  const d05 = controls.controls.find((c) => c.id === 'D-05');
  assert.ok(d05, 'D-05 dashboard control is missing');
  assert.equal(d05.evidence, 'tests/command-deck.test.ts');
});
