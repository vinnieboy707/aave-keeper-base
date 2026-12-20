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
  ROUTER_ARTIFACT_PATH,
  artifactAbi,
  checkAbi,
  checkAddresses,
  checkChangelog,
  checkClaims,
  checkFresh,
  checkProviders,
  checkRecordedClaims,
  checkRouterErrors,
  documents,
  readSpec,
  renderReference,
  renderErrors,
  specDigest,
  type AbiEntry,
  type Spec,
} from '../src/spec.js';

const { raw, spec } = readSpec('.');
const artifact = artifactAbi('.');
const routerAbi = JSON.parse(readFileSync(ROUTER_ARTIFACT_PATH, 'utf8')) as AbiEntry[];
const docs = documents('.');
const copy = (): Spec => JSON.parse(JSON.stringify(spec)) as Spec;
const changelog = readFileSync(CHANGELOG_PATH, 'utf8');
const onDisk = (): Record<string, string | undefined> => ({
  [REFERENCE_PATH]: readFileSync(REFERENCE_PATH, 'utf8'),
  [ERRORS_PATH]: readFileSync(ERRORS_PATH, 'utf8'),
});

describe('the real spec', () => {
  it('passes every rule', () => {
    assert.deepEqual(checkAbi(spec, artifact), []);
    assert.deepEqual(checkProviders(spec), []);
    assert.deepEqual(checkRouterErrors(spec, routerAbi), []);
    assert.deepEqual(checkRecordedClaims(spec), []);
    assert.deepEqual(checkFresh(spec, onDisk()), []);
    assert.deepEqual(checkAddresses(spec, docs), []);
    assert.deepEqual(checkClaims(spec, docs), []);
    assert.deepEqual(checkChangelog(spec, raw, changelog), []);
  });

  it('has eleven provider rows, each with a Base address or a not-on-Base line', () => {
    const rows = spec.providers ?? [];
    assert.equal(rows.length, 11);
    const onBase = rows.filter((row) => row.base.address !== undefined).length;
    assert.equal(onBase, 7);
    assert.equal(rows.length - onBase, 4);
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

  it('accepts an unknown address the doc marks as an example address or not our address', () => {
    const stranger = '0x000000000000000000000000000000000000dEaD';
    assert.deepEqual(
      checkAddresses(spec, [
        { file: 'docs/EXAMPLE.md', text: `probe ${stranger} is an example address, not ours` },
      ]),
      [],
    );
    assert.deepEqual(
      checkAddresses(spec, [
        { file: 'docs/EXAMPLE.md', text: `probe ${stranger} is not our address; the spec does not name it` },
      ]),
      [],
    );
  });

  it('still notices an unmarked unknown address in a doc that also marks an example', () => {
    const stranger = '0x000000000000000000000000000000000000dEaD';
    const invented = '0x1111111111111111111111111111111111111111';
    const problems = checkAddresses(spec, [
      {
        file: 'docs/EXAMPLE.md',
        text: `probe ${stranger} is an example address, not ours\ncontract ${invented} here`,
      },
    ]);
    assert.equal(problems.length, 1);
    assert.match(problems[0] ?? '', /docs\/EXAMPLE\.md:2 names 0x1111111111111111111111111111111111111111/);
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

describe('the provider rule', () => {
  it('notices a row with neither a Base address nor a not-on-Base line', () => {
    const doctored = copy();
    const row = doctored.providers?.[5];
    assert.ok(row !== undefined);
    row.base = {};
    const problems = checkProviders(doctored);
    assert.ok(problems.some((problem) => problem.includes('neither a Base address nor a "not on Base" line')));
  });

  it('notices a row that claims an address and an absence at once', () => {
    const doctored = copy();
    const row = doctored.providers?.[0];
    assert.ok(row !== undefined);
    row.base = { address: row.base.address, codeBytes: 1, notOnBase: 'also absent' };
    assert.ok(checkProviders(doctored).some((problem) => problem.includes('contradicts itself')));
  });

  it('notices an address with no measured code size', () => {
    const doctored = copy();
    const row = doctored.providers?.[0];
    assert.ok(row !== undefined);
    row.base = { address: row.base.address };
    assert.ok(checkProviders(doctored).some((problem) => problem.includes('no measured code size')));
  });

  it('notices a row that lost its auth check, and one that was dropped', () => {
    const doctored = copy();
    const row = doctored.providers?.[3];
    assert.ok(row !== undefined);
    row.auth = '';
    assert.ok(checkProviders(doctored).some((problem) => problem.includes('no auth')));

    const short = copy();
    short.providers = (short.providers ?? []).filter((entry) => entry.id !== 10);
    assert.ok(checkProviders(short).some((problem) => problem.includes('eleven, numbered 1 to 11')));
  });

  it('renders the address or the absence, and refuses to render a blank row', () => {
    const page = renderReference(spec);
    assert.ok(page.includes('`0x9c4ec768c28520B50860ea7a15bd7213a9fF58bf`, 1878 B'));
    assert.ok(page.includes('**not on Base**'));
    const doctored = copy();
    const row = doctored.providers?.[0];
    assert.ok(row !== undefined);
    row.base = {};
    assert.ok(renderReference(doctored).includes('**not on Base** —'));
  });
});

describe('the executor error rule', () => {
  it('notices an artifact error with no cause or fix', () => {
    const doctored = copy();
    doctored.providerErrors = (doctored.providerErrors ?? []).filter((entry) => entry.name !== 'UnsupportedProvider');
    assert.ok(
      checkRouterErrors(doctored, routerAbi).some((problem) => problem.includes('UnsupportedProvider(uint8)')),
    );
  });

  it('notices an error the artifact does not define', () => {
    const doctored = copy();
    doctored.providerErrors = [...(doctored.providerErrors ?? []), { name: 'Imaginary', signature: 'Imaginary()', cause: 'x', fix: 'y' }];
    assert.ok(checkRouterErrors(doctored, routerAbi).some((problem) => problem.includes('Imaginary()')));
  });

  it('notices an entry with no fix', () => {
    const doctored = copy();
    const entry = doctored.providerErrors?.[0];
    assert.ok(entry !== undefined);
    entry.fix = '  ';
    assert.ok(checkRouterErrors(doctored, routerAbi).some((problem) => problem.includes('no cause or no fix')));
  });
});

describe('the recorded claims rule', () => {
  it('notices a claim with no source and one with no read date', () => {
    const doctored = copy();
    const first = doctored.recordedClaims?.[0];
    assert.ok(first !== undefined);
    first.source = '';
    assert.ok(checkRecordedClaims(doctored).some((problem) => problem.includes('no source URL or document')));

    const undated = copy();
    const claim = undated.recordedClaims?.[1];
    assert.ok(claim !== undefined);
    claim.readAt = 'last week';
    assert.ok(checkRecordedClaims(undated).some((problem) => problem.includes('no ISO read date')));
  });

  it('renders both Balancer claims with their sources', () => {
    const page = renderReference(spec);
    assert.ok(page.includes('## Recorded claims'));
    assert.ok(page.includes('docs-v2.balancer.fi/reference/contracts/flash-loans.html'));
    assert.ok(page.includes('blog.trailofbits.com, 2025-11-07'));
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
