// PURPOSE: Test file that checks sanctions.test for aave-keeper-base.
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { buildSanctionsFile, loadSanctions, parseSanctions, sanctionsDigest } from '../src/sanctions.js';

const A = '0x0330070FD38Ec3bB94F58FA55D40368271E9e54A';
const B = '0x038989cbb1710c72b9920dc4fa529158f463e72c';

test('parses addresses, ignoring comments, blanks and junk', () => {
  const set = parseSanctions(`# header\n\n${A}\n${B}\nnot-an-address\n  ${A}  \n`);
  assert.equal(set.size, 2);
  assert.ok(set.has(A.toLowerCase()));
  assert.ok(set.has(B.toLowerCase()));
});

test('accepts an Etherscan metadata export row', () => {
  const csv = `"address";"nametag";"internal_nametag";"url";"shortdescription";"notes_1";"notes_2";"labels";"labels_slug";"reputation";"other_attributes";"lastupdatedtimestamp"
"${A}";"Fake_Phishing589039";"";"";"";"There are reports…";"";"Phish / Hack";"phish-hack";"2";"";"1728292621"
"not-an-address";"junk";"";"";"";"";"";"";"";"0";"";"0"`;
  const set = parseSanctions(csv);
  assert.equal(set.size, 1);
  assert.ok(set.has(A.toLowerCase()));
});

test('normalises case so a checksummed address still matches', () => {
  const set = parseSanctions(A);
  assert.ok(set.has(A.toLowerCase()));
  assert.ok(!set.has(A));
});

test('builds a deterministic file with a header', () => {
  const one = buildSanctionsFile(`${B}\n${A}\n`, { source: 'src', fetchedAt: 'now' });
  const two = buildSanctionsFile(`${A}\n${B}\n`, { source: 'src', fetchedAt: 'now' });
  assert.equal(one.content, two.content, 'order in the source must not change the file');
  assert.equal(one.addresses, 2);
  assert.match(one.content, /^# OFAC sanctioned/);
  assert.match(one.content, /# addresses: 2/);
  assert.ok(one.content.indexOf(A.toLowerCase()) < one.content.indexOf(B.toLowerCase()));
});

test('an empty or junk-only source is refused', () => {
  assert.equal(parseSanctions('').size, 0);
  assert.equal(parseSanctions('# only a comment\n').size, 0);
  assert.equal(buildSanctionsFile('# nothing\n', { source: 'src', fetchedAt: 'now' }).addresses, 0);
});

test('a missing list is an error, not an empty set', () => {
  assert.throws(() => loadSanctions('/nonexistent/sanctions.txt'), /not found/);
});

test('a list with no addresses is an error, not a pass', () => {
  const dir = mkdtempSync(join(tmpdir(), 'sanctions-'));
  try {
    const file = join(dir, 'list.txt');
    writeFileSync(file, '# empty\n');
    assert.throws(() => loadSanctions(file), /no addresses/);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('the digest is stable and changes with the list', () => {
  const one = parseSanctions(A);
  const two = parseSanctions(`${A}\n${B}`);
  assert.equal(sanctionsDigest(one), sanctionsDigest(new Set([A.toLowerCase()])));
  assert.notEqual(sanctionsDigest(one), sanctionsDigest(two));
});
