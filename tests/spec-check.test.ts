/**
 * The drift gate, proved both ways.
 *
 * A check that never fails is decoration. Each test below takes the real spec and
 * doctors exactly one thing — an ABI entry, a rendered page, a document address, a
 * number a claim depends on, the changelog digest — and asserts that the rule
 * notices. The first test asserts the real tree passes every rule, so the failing
 * cases cannot be passing for the wrong reason.
 */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { describe, it } from 'node:test';
import {
  CHANGELOG_PATH,
  ERRORS_PATH,
  REFERENCE_PATH,
  artifactAbi,
  checkAbi,
  checkAddresses,
  checkChangelog,
  checkClaims,
  checkFresh,
  documents,
  readSpec,
  renderReference,
  renderErrors,
  specDigest,
  type Spec,
} from '../src/spec.js';

const { raw, spec } = readSpec('.');
const artifact = artifactAbi('.');
const docs = documents('.');
const copy = (): Spec => JSON.parse(JSON.stringify(spec)) as Spec;
const changelog = readFileSync(CHANGELOG_PATH, 'utf8');
const onDisk = (): Record<string, string | undefined> => ({
  [REFERENCE_PATH]: readFileSync(REFERENCE_PATH, 'utf8'),
  [ERRORS_PATH]: readFileSync(ERRORS_PATH, 'utf8'),
});

describe('the real spec', () => {
  it('passes all five rules', () => {
    assert.deepEqual(checkAbi(spec, artifact), []);
    assert.deepEqual(checkFresh(spec, onDisk()), []);
    assert.deepEqual(checkAddresses(spec, docs), []);
    assert.deepEqual(checkClaims(spec, docs), []);
    assert.deepEqual(checkChangelog(spec, raw, changelog), []);
  });

  it('covers every function and error the artifact defines', () => {
    const functions = artifact.filter((entry) => entry.type === 'function').length;
    assert.equal(Object.keys(spec.contract.functions).length, functions);
    assert.equal(spec.errors.length, artifact.filter((entry) => entry.type === 'error').length);
  });
});

describe('a doctored spec fails the gate', () => {
  it('notices an ABI that is not the artifact', () => {
    const doctored = copy();
    doctored.contract.abi = doctored.contract.abi.filter((entry) => entry.name !== 'liquidate');
    const problems = checkAbi(doctored, artifact);
    assert.ok(problems.length > 0, 'a shorter ABI must be reported');
    assert.match(problems[0] ?? '', /entries/);
  });

  it('notices an ABI entry whose inputs changed', () => {
    const doctored = copy();
    const target = doctored.contract.abi.find((entry) => entry.name === 'liquidate');
    assert.ok(target !== undefined);
    target.inputs = [{ name: 'p', type: 'bytes' }];
    assert.ok(checkAbi(doctored, artifact).some((problem) => problem.includes('not in the artifact')));
  });

  it('notices a generated page that no longer matches the spec', () => {
    const doctored = copy();
    const base = doctored.contract.functions.liquidate;
    assert.ok(base !== undefined);
    doctored.contract.functions.liquidate = { ...base, summary: 'A hand edit that the gate must catch.' };
    const problems = checkFresh(doctored, onDisk());
    // REFERENCE.md prints the summary; ERRORS.md does not, so exactly one page is stale.
    assert.equal(problems.length, 1);
    assert.match(problems[0] ?? '', /docs\/REFERENCE\.md is stale/);
  });

  it('notices a missing generated page', () => {
    const problems = checkFresh(spec, { [REFERENCE_PATH]: undefined, [ERRORS_PATH]: undefined });
    assert.equal(problems.length, 2);
    assert.ok(problems.every((problem) => problem.includes('missing')));
  });

  it('notices an address a document invented', () => {
    const problems = checkAddresses(spec, [
      { file: 'docs/EXAMPLE.md', text: 'line one\ncontract 0x1111111111111111111111111111111111111111 here' },
    ]);
    assert.equal(problems.length, 1);
    assert.match(problems[0] ?? '', /docs\/EXAMPLE\.md:2 names 0x1111111111111111111111111111111111111111/);
  });

  it('accepts an address that the spec knows', () => {
    const live = spec.deployments.v2?.address ?? '';
    assert.deepEqual(checkAddresses(spec, [{ file: 'docs/EXAMPLE.md', text: `contract ${live}` }]), []);
  });

  it('notices a number a claim depends on moving', () => {
    const doctored = copy();
    const floor = doctored.numbers.profitFloorDefaultBps;
    assert.ok(floor !== undefined);
    doctored.numbers.profitFloorDefaultBps = { ...floor, value: 500 };
    const problems = checkClaims(doctored, docs);
    assert.ok(problems.length > 0, 'a claim about the floor must fail when the spec says 500');
    assert.ok(problems.every((problem) => problem.includes('no longer contains')));
  });

  it('refuses to render a function the spec does not describe', () => {
    const doctored = copy();
    delete doctored.contract.functions.rescueToken;
    assert.throws(() => renderReference(doctored), /describes no function rescueToken/);
  });

  it('refuses to render an error the spec does not describe', () => {
    const doctored = copy();
    doctored.errors = doctored.errors.filter((entry) => entry.name !== 'Paused');
    assert.throws(() => renderErrors(doctored), /no cause or fix for Paused/);
  });
});

describe('the changelog rule', () => {
  it('notices a spec changed without a new entry', () => {
    const problems = checkChangelog(spec, `${raw} `, changelog);
    assert.ok(problems.some((problem) => problem.includes('hashes to')));
  });

  it('notices a missing digest line', () => {
    const withoutDigest = changelog.replace(/spec-sha256: [0-9a-f]{64}/, 'spec-sha256: (removed)');
    const problems = checkChangelog(spec, raw, withoutDigest);
    assert.ok(problems.some((problem) => problem.includes('no `spec-sha256:` line')));
  });

  it('notices a version that does not match the spec', () => {
    const withOldVersion = changelog.replace(/spec-version: \d+/, 'spec-version: 99');
    const problems = checkChangelog(spec, raw, withOldVersion);
    assert.ok(problems.some((problem) => problem.includes(`spec-version: ${spec.specVersion}`)));
  });

  it('notices an undated entry', () => {
    const undated = `# Changelog\n\n## the latest change\n\nspec-version: 1\nspec-sha256: ${specDigest(raw)}\n`;
    const problems = checkChangelog(spec, raw, undated);
    assert.ok(problems.some((problem) => problem.includes('ISO date')));
  });

  it('accepts an entry that records the right version and digest', () => {
    const good = `# Changelog\n\n## 2026-12-10 — test\n\nspec-version: ${spec.specVersion}\nspec-sha256: ${specDigest(raw)}\n`;
    assert.deepEqual(checkChangelog(spec, raw, good), []);
  });
});
