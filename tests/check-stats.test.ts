// PURPOSE: Test file that checks check stats.test for aave-keeper-base.
/**
 * The stats gate guard.
 *
 * The first test fails when `check:stats` is missing from package.json, when
 * verify stops running it, or when the runbook stops naming it or drops the
 * Stats gate section. The other tests run scripts/check-stats.mjs on this
 * repository and on small fixtures that must fail loudly: a figure missing n,
 * window, source or bound, a figure whose value differs from its source file,
 * a test count that falls below the baseline or drifts above it, a lowered
 * stored count, indented test( and it( declarations, tests registered inside a
 * loop, contract and audit test functions, the m264 arbitrage live quote
 * figures, an address record without a chain read or with a mismatched read, a
 * new address in a fixture doc or data file with no chain read (red) and its
 * removal (green), a known_non_wallet mark, malformed provenance records, a
 * missing or empty baseline, and a criticality.json unit count that disagrees
 * with data/stats.json or is absent. One test also compares both committed
 * declarations with a fresh registration count of the real unit suite.
 */
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { after, test } from 'node:test';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const GATE = fileURLToPath(new URL('../scripts/check-stats.mjs', import.meta.url));
const ADDRESS = '0xb157626af1AFC4438222895540Fad665D97C807d';
const CODE_HASH = `0x${'58'.repeat(32)}`;
const FAKE = '0xfa4e000000000000000000000000000000000001';
const CAMELOT = '0xc873fecbd354f5a56e00e710b90ef4201db2448d';

interface Baseline {
  version: number;
  taken_at: string;
  head: string;
  figures: Array<Record<string, unknown>>;
  tests: Record<string, { dir: string; files: number; declared: number; source: string }>;
  addresses: Array<Record<string, unknown>>;
}

const roots: string[] = [];
after(() => {
  for (const root of roots) rmSync(root, { recursive: true, force: true });
});

function statsFixture(): Baseline {
  return {
    version: 1,
    taken_at: '2026-12-22T04:15:00Z',
    head: 'f399681b3e4da6bb6a8e510fd576b495150ddc2d',
    figures: [
      {
        id: 'sample-value',
        value: 42,
        unit: 'units',
        n: '1 sample',
        window: 'block 1',
        source: 'data/source.json#stats.value',
        bound: 'upper bound 42',
      },
    ],
    tests: {
      unit: {
        dir: 'tests',
        files: 1,
        declared: 4,
        source: 'node --import tsx --test tests/*.test.ts',
      },
      brain: { dir: 'cloud-brain/test', files: 1, declared: 1, source: 'npm run brain:test' },
      relay: { dir: 'deploy/relay', files: 1, declared: 1, source: 'npm run test:relay' },
      contracts: {
        dir: 'contracts/test',
        files: 1,
        declared: 2,
        source: 'bash scripts/test-contract.sh (contracts/test)',
      },
      audit: {
        dir: 'tests-audit',
        files: 1,
        declared: 1,
        source: 'bash scripts/test-contract.sh (tests-audit)',
      },
    },
    addresses: [
      {
        label: 'Base test contract',
        chain_id: 8453,
        address: ADDRESS,
        source: 'data/executor-deployment.json#contract',
        read_block: 100,
        read_at: '2026-12-18T05:51:51Z',
        code_hash: CODE_HASH,
      },
    ],
  };
}

function makeFixture(edit?: (stats: Baseline) => void): string {
  const root = mkdtempSync(join(tmpdir(), 'check-stats-'));
  roots.push(root);
  mkdirSync(join(root, 'data'), { recursive: true });
  mkdirSync(join(root, 'docs'), { recursive: true });
  mkdirSync(join(root, 'src'), { recursive: true });
  mkdirSync(join(root, 'tests'), { recursive: true });
  mkdirSync(join(root, 'cloud-brain', 'test'), { recursive: true });
  mkdirSync(join(root, 'deploy', 'relay'), { recursive: true });
  mkdirSync(join(root, 'contracts', 'test'), { recursive: true });
  mkdirSync(join(root, 'tests-audit'), { recursive: true });
  writeFileSync(join(root, 'data', 'source.json'), `${JSON.stringify({ stats: { value: 42 } }, null, 2)}\n`);
  writeFileSync(
    join(root, 'data', 'executor-deployment.json'),
    `${JSON.stringify(
      {
        chainId: 8453,
        contract: ADDRESS,
        readBlock: 100,
        readAt: '2026-12-18T05:51:51Z',
        codeHash: CODE_HASH,
      },
      null,
      2,
    )}\n`,
  );
  writeFileSync(
    join(root, 'src', 'config.ts'),
    `export const LIVE_FLASH_LIQUIDATOR: Address = getAddress('${ADDRESS.toLowerCase()}');\n`,
  );
  writeFileSync(
    join(root, 'data', 'address-provenance.json'),
    `${JSON.stringify(
      {
        version: 1,
        what: 'fixture provenance',
        taken_at: '2026-12-22T04:15:00Z',
        reads: {
          '8453': {
            chain_id: 8453,
            block: 100,
            block_hash: `0x${'aa'.repeat(32)}`,
            block_time_utc: '2026-12-18T05:51:40Z',
            read_at_utc: '2026-12-18T05:51:51Z',
            read_at_pt: '2026-12-17 21:51:51 PST',
            rpc_host: 'fixture.invalid',
            method: 'eth_getCode at the pinned block',
            rpc_hosts: ['fixture.invalid'],
          },
        },
        known_non_wallet: {
          [CAMELOT]: 'Camelot V2 router; wrong-chain ETH unspendable. Not a project wallet.',
        },
        addresses: {
          [ADDRESS.toLowerCase()]: [8453, 'executor', 7678, 'Base test contract'],
        },
      },
      null,
      2,
    )}\n`,
  );
  writeFileSync(
    join(root, 'tests', 'gate.test.ts'),
    [
      "test('one', () => {});",
      "test('two', () => {});",
      "describe('group', () => {",
      "  test('indented', () => {});",
      "  it('three', () => {});",
      '});',
      '',
    ].join('\n'),
  );
  writeFileSync(join(root, 'cloud-brain', 'test', 'brain.test.ts'), "test('brain', () => {});\n");
  writeFileSync(join(root, 'deploy', 'relay', 'relay.test.mjs'), "test('relay', () => {});\n");
  writeFileSync(
    join(root, 'contracts', 'test', 'Sample.t.sol'),
    [
      'contract SampleTest {',
      '  function testOne() public {}',
      '  function testTwo() public {}',
      '}',
      '',
    ].join('\n'),
  );
  writeFileSync(
    join(root, 'tests-audit', 'Audit.t.sol'),
    ['contract AuditTest {', '  function testAudit() public {}', '}', ''].join('\n'),
  );
  const stats = statsFixture();
  if (edit !== undefined) edit(stats);
  writeFileSync(join(root, 'data', 'stats.json'), `${JSON.stringify(stats, null, 2)}\n`);
  const unit = stats.tests.unit;
  if (unit === undefined) throw new Error('fixture stats must hold tests.unit');
  writeFileSync(
    join(root, 'criticality.json'),
    `${JSON.stringify(
      {
        version: 1,
        files: [
          {
            path: 'data/stats.json',
            tier: 3,
            kind: 'data',
            declares: { unit_tests: unit.declared, unit_files: unit.files },
          },
        ],
      },
      null,
      2,
    )}\n`,
  );
  return root;
}

function runGate(cwd: string): { status: number | null; output: string } {
  const result = spawnSync(process.execPath, [GATE], { cwd, encoding: 'utf8' });
  return { status: result.status, output: `${result.stdout ?? ''}${result.stderr ?? ''}` };
}

test('package.json defines check:stats and verify runs it', () => {
  const pkg = JSON.parse(readFileSync(join(ROOT, 'package.json'), 'utf8')) as {
    scripts?: Record<string, string>;
  };
  assert.equal(
    pkg.scripts?.['check:stats'],
    'node scripts/check-stats.mjs',
    'package.json must define script "check:stats" as node scripts/check-stats.mjs',
  );
  assert.match(pkg.scripts?.verify ?? '', /npm run check:stats/, 'package.json verify must run npm run check:stats');
  const runbook = readFileSync(join(ROOT, 'docs', 'RUNBOOK.md'), 'utf8');
  assert.ok(runbook.includes('npm run check:stats'), 'docs/RUNBOOK.md must name npm run check:stats');
  assert.match(runbook, /^## Stats gate$/m, 'docs/RUNBOOK.md must keep the Stats gate section');
  assert.ok(
    runbook.includes('data/stats.json'),
    'docs/RUNBOOK.md Stats gate section must name data/stats.json',
  );
});

test('the stats gate passes on this repository', () => {
  const { status, output } = runGate(ROOT);
  assert.equal(status, 0, output);
  assert.match(output, /stats OK: 5 rules, 0 failed/);
  assert.match(output, /PASS criticality: criticality\.json declares the same unit count as data\/stats\.json/);
  assert.match(output, /PASS figures: 14 figure\(s\)/);
  assert.match(output, /PASS tests: unit \d+==\d+ declared, \d+==\d+ files/);
  assert.match(output, /brain \d+==\d+ declared, \d+==\d+ files/);
  assert.match(output, /relay \d+==\d+ declared, \d+==\d+ files/);
  assert.match(output, /contracts \d+==\d+ declared, \d+==\d+ files/);
  assert.match(output, /audit \d+==\d+ declared, \d+==\d+ files/);
  assert.match(output, /PASS addresses: 2 address record\(s\)/);
  assert.match(output, /PASS provenance: \d+ addresses in \d+ files keep a chain read/);
});

test('a stored figure missing n, window, source or bound fails the stats gate', () => {
  for (const field of ['n', 'window', 'source', 'bound']) {
    const root = makeFixture((stats) => {
      const figure = stats.figures[0];
      if (figure !== undefined) delete figure[field];
    });
    const { status, output } = runGate(root);
    assert.equal(status, 1, `${field} missing must fail: ${output}`);
    assert.match(output, new RegExp(`"sample-value" has no ${field}`));
    assert.match(output, /stats FAILED:/);
  }
});

test('a stored figure that differs from its source file fails the stats gate', () => {
  const drifted = makeFixture((stats) => {
    const figure = stats.figures[0];
    if (figure !== undefined) figure.value = 41;
  });
  const { status, output } = runGate(drifted);
  assert.equal(status, 1, output);
  assert.match(output, /"sample-value" value 41 differs from data\/source\.json#stats\.value \(42\)/);

  const unresolved = makeFixture((stats) => {
    const figure = stats.figures[0];
    if (figure !== undefined) figure.source = 'data/source.json#stats.missing';
  });
  const broken = runGate(unresolved);
  assert.equal(broken.status, 1, broken.output);
  assert.match(broken.output, /does not resolve at "missing"/);
});

test('a test count that falls below the baseline fails the stats gate', () => {
  const root = makeFixture();
  writeFileSync(join(root, 'tests', 'gate.test.ts'), "test('one', () => {});\n");
  const dropped = runGate(root);
  assert.equal(dropped.status, 1, dropped.output);
  assert.match(dropped.output, /tests: unit real count 1 is below declared 4 in data\/stats\.json \(tests\); the declared count and the real run disagree/);
});

test('a lowered or stale stored test count fails the stats gate', () => {
  const lowered = makeFixture((stats) => {
    const unit = stats.tests.unit;
    if (unit !== undefined) unit.declared = 3;
  });
  const low = runGate(lowered);
  assert.equal(low.status, 1, low.output);
  assert.match(low.output, /tests: unit real count 4 is above declared 3 in data\/stats\.json/);
  assert.match(low.output, /cannot be lowered or left stale/);

  const fewerFiles = makeFixture((stats) => {
    const unit = stats.tests.unit;
    if (unit !== undefined) unit.files = 0;
  });
  const files = runGate(fewerFiles);
  assert.equal(files.status, 1, files.output);
  assert.match(files.output, /tests: unit real files 1 is above declared 0 in data\/stats\.json/);

  const grown = makeFixture();
  writeFileSync(join(grown, 'tests', 'second.test.ts'), "test('five', () => {});\n");
  const more = runGate(grown);
  assert.equal(more.status, 1, more.output);
  assert.match(more.output, /tests: unit real count 5 is above declared 4 in data\/stats\.json/);
  assert.match(more.output, /tests: unit real files 2 is above declared 1 in data\/stats\.json/);
});

test('indented test( and it( declarations count toward the unit floor', () => {
  const ok = makeFixture();
  const pass = runGate(ok);
  assert.equal(pass.status, 0, pass.output);
  assert.match(pass.output, /tests: unit 4==4 declared, 1==1 files/);

  const missingIt = makeFixture();
  writeFileSync(
    join(missingIt, 'tests', 'gate.test.ts'),
    [
      "test('one', () => {});",
      "test('two', () => {});",
      "describe('group', () => {",
      "  test('indented', () => {});",
      '});',
      '',
    ].join('\n'),
  );
  const dropped = runGate(missingIt);
  assert.equal(dropped.status, 1, dropped.output);
  assert.match(dropped.output, /tests: unit real count 3 is below declared 4 in data\/stats\.json/);
});

test('contract and audit test functions are counted and cannot fall', () => {
  const ok = makeFixture();
  const pass = runGate(ok);
  assert.equal(pass.status, 0, pass.output);
  assert.match(pass.output, /contracts 2==2 declared, 1==1 files/);
  assert.match(pass.output, /audit 1==1 declared, 1==1 files/);

  const fewerContracts = makeFixture();
  writeFileSync(
    join(fewerContracts, 'contracts', 'test', 'Sample.t.sol'),
    'contract SampleTest {\n  function testOnly() public {}\n}\n',
  );
  const contract = runGate(fewerContracts);
  assert.equal(contract.status, 1, contract.output);
  assert.match(contract.output, /tests: contracts real count 1 is below declared 2 in data\/stats\.json/);

  const fewerAudit = makeFixture();
  writeFileSync(join(fewerAudit, 'tests-audit', 'Audit.t.sol'), 'contract AuditTest {}\n');
  const audit = runGate(fewerAudit);
  assert.equal(audit.status, 1, audit.output);
  assert.match(audit.output, /tests: audit real count 0 is below declared 1 in data\/stats\.json/);
});

test('m264 arbitrage live quote figures are stored and match docs/ARBITRAGE.md', () => {
  const stats = JSON.parse(readFileSync(join(ROOT, 'data', 'stats.json'), 'utf8')) as Baseline;
  const doc = readFileSync(join(ROOT, 'docs', 'ARBITRAGE.md'), 'utf8');
  const expected: Array<[string, string, string]> = [
    ['arb-base-net-usd-uniswap-to-slipstream', '-2.35022737', '73,600,709'],
    ['arb-base-net-usd-slipstream-to-uniswap', '-2.66893771', '73,600,709'],
    ['arb-arbitrum-net-usd-uniswap-to-pancake', '-2.85247020', '535,551,733'],
    ['arb-arbitrum-net-usd-pancake-to-uniswap', '-2.56770990', '535,551,733'],
  ];
  for (const [id, value, block] of expected) {
    const figure = stats.figures.find((entry) => entry.id === id);
    assert.ok(figure !== undefined, `data/stats.json must store ${id}`);
    assert.equal(Number(figure.value).toFixed(8), value, `${id} value must match docs/ARBITRAGE.md`);
    assert.ok(String(figure.source).startsWith('data/arbitrage-quotes-2026-12-21.json#'), `${id} source must be the stored quote file`);
    assert.ok(String(figure.window).includes(block), `${id} window must name block ${block}`);
    assert.ok(String(figure.read).includes('2026-12-21 19:35 PST'), `${id} read must name the California read time`);
    assert.ok(doc.includes(`**${value}**`), `docs/ARBITRAGE.md must name ${value}`);
  }
});

test('an address record without a valid chain read fails the stats gate', () => {
  const noBlock = makeFixture((stats) => {
    const address = stats.addresses[0];
    if (address !== undefined) address.read_block = 0;
  });
  const block = runGate(noBlock);
  assert.equal(block.status, 1, block.output);
  assert.match(block.output, /needs a positive integer read_block/);

  const wrongTime = makeFixture((stats) => {
    const address = stats.addresses[0];
    if (address !== undefined) address.read_at = '2026-12-17T00:00:00Z';
  });
  const mismatch = runGate(wrongTime);
  assert.equal(mismatch.status, 1, mismatch.output);
  assert.match(
    mismatch.output,
    /read_at 2026-12-17T00:00:00Z differs from data\/executor-deployment\.json \(2026-12-18T05:51:51Z\)/,
  );

  const wrongConfig = makeFixture();
  writeFileSync(
    join(wrongConfig, 'src', 'config.ts'),
    "export const LIVE_FLASH_LIQUIDATOR: Address = getAddress('0x0000000000000000000000000000000000000001');\n",
  );
  const pin = runGate(wrongConfig);
  assert.equal(pin.status, 1, pin.output);
  assert.match(pin.output, /does not match src\/config\.ts/);
});

test('a new address with no chain read fails the stats gate, and removing it passes', () => {
  const root = makeFixture();
  const docProbe = join(root, 'docs', 'probe.md');
  writeFileSync(docProbe, `# Probe\n\nFake address ${FAKE} has no chain read.\n`);
  const red = runGate(root);
  assert.equal(red.status, 1, red.output);
  assert.match(
    red.output,
    new RegExp(`FAIL provenance: address ${FAKE} in docs/probe\\.md has no chain read in data/address-provenance\\.json \\(add a chain read or mark it known_non_wallet with a reason\\)`),
  );
  assert.match(red.output, /0 of 5 rules passed/);

  const dataProbe = join(root, 'data', 'probe.json');
  writeFileSync(dataProbe, `${JSON.stringify({ address: FAKE }, null, 2)}\n`);
  const dataRed = runGate(root);
  assert.equal(dataRed.status, 1, dataRed.output);
  assert.match(dataRed.output, /address 0xfa4e000000000000000000000000000000000001 in docs\/probe\.md, data\/probe\.json has no chain read/);
  rmSync(dataProbe);

  rmSync(docProbe);
  const green = runGate(root);
  assert.equal(green.status, 0, green.output);
  assert.match(green.output, /stats OK: 5 rules, 0 failed/);
});

test('known_non_wallet marks and malformed provenance entries are checked by the stats gate', () => {
  const marked = makeFixture();
  const provFile = join(marked, 'data', 'address-provenance.json');
  const prov = JSON.parse(readFileSync(provFile, 'utf8')) as {
    reads: Record<string, Record<string, unknown>>;
    known_non_wallet: Record<string, string>;
    addresses: Record<string, unknown[]>;
  };
  prov.known_non_wallet[FAKE] = 'Synthetic probe address in a test fixture; no code at the read block.';
  writeFileSync(provFile, `${JSON.stringify(prov, null, 2)}\n`);
  const probe = join(marked, 'docs', 'probe.md');
  writeFileSync(probe, `# Probe\n\nFake address ${FAKE} is a marked known non-wallet.\n`);
  const known = runGate(marked);
  assert.equal(known.status, 0, known.output);
  assert.match(known.output, /2 known non-wallet marks/);

  prov.known_non_wallet[FAKE] = '';
  writeFileSync(provFile, `${JSON.stringify(prov, null, 2)}\n`);
  const emptyReason = runGate(marked);
  assert.equal(emptyReason.status, 1, emptyReason.output);
  assert.match(emptyReason.output, new RegExp(`known_non_wallet ${FAKE} needs a non-empty reason`));

  const badCode = makeFixture();
  const badCodeFile = join(badCode, 'data', 'address-provenance.json');
  const badCodeProv = JSON.parse(readFileSync(badCodeFile, 'utf8')) as { addresses: Record<string, unknown[]> };
  badCodeProv.addresses[ADDRESS.toLowerCase()] = [8453, 'wallet', 7678, 'A wallet cannot hold code at the read block'];
  writeFileSync(badCodeFile, `${JSON.stringify(badCodeProv, null, 2)}\n`);
  const badCodeRun = runGate(badCode);
  assert.equal(badCodeRun.status, 1, badCodeRun.output);
  assert.match(badCodeRun.output, /kind wallet must have code_bytes 0, got 7678/);

  const badChain = makeFixture();
  const badChainFile = join(badChain, 'data', 'address-provenance.json');
  const badChainProv = JSON.parse(readFileSync(badChainFile, 'utf8')) as { addresses: Record<string, unknown[]> };
  badChainProv.addresses[ADDRESS.toLowerCase()] = [9999, 'executor', 7678, 'Chain 9999 has no chain read'];
  writeFileSync(badChainFile, `${JSON.stringify(badChainProv, null, 2)}\n`);
  const badChainRun = runGate(badChain);
  assert.equal(badChainRun.status, 1, badChainRun.output);
  assert.match(badChainRun.output, /names chain 9999, which has no chain read/);

  const noPt = makeFixture();
  const noPtFile = join(noPt, 'data', 'address-provenance.json');
  const noPtProv = JSON.parse(readFileSync(noPtFile, 'utf8')) as { reads: Record<string, Record<string, unknown>> };
  delete noPtProv.reads['8453']?.read_at_pt;
  writeFileSync(noPtFile, `${JSON.stringify(noPtProv, null, 2)}\n`);
  const noPtRun = runGate(noPt);
  assert.equal(noPtRun.status, 1, noPtRun.output);
  assert.match(noPtRun.output, /reads\["8453"\] needs a California read_at_pt time/);
});

test('the stats gate counts unit tests registered in a loop, not only literal declarations', () => {
  const root = makeFixture();
  writeFileSync(
    join(root, 'tests', 'gate.test.ts'),
    ["test('one', () => {});", 'for (const n of [1, 2, 3]) {', '  test(`loop ${n}`, () => {});', '}', ''].join('\n'),
  );
  const pass = runGate(root);
  assert.equal(pass.status, 0, pass.output);
  assert.match(pass.output, /tests: unit 4==4 declared, 1==1 files/);

  writeFileSync(
    join(root, 'tests', 'gate.test.ts'),
    ["test('one', () => {});", 'for (const n of [1, 2, 3, 4]) {', '  test(`loop ${n}`, () => {});', '}', ''].join('\n'),
  );
  const grown = runGate(root);
  assert.equal(grown.status, 1, grown.output);
  assert.match(grown.output, /tests: unit real count 5 is above declared 4 in data\/stats\.json/);
});

test('the stats gate fails loudly when criticality.json declares another unit count or none', () => {
  const wrongTests = makeFixture();
  const wrongTestsFile = join(wrongTests, 'criticality.json');
  const wrongTestsDoc = JSON.parse(readFileSync(wrongTestsFile, 'utf8')) as {
    files: Array<{ declares: { unit_tests: number; unit_files: number } }>;
  };
  const wrongTestsEntry = wrongTestsDoc.files[0];
  assert.ok(wrongTestsEntry !== undefined);
  wrongTestsEntry.declares.unit_tests = 5;
  writeFileSync(wrongTestsFile, `${JSON.stringify(wrongTestsDoc, null, 2)}\n`);
  const mismatch = runGate(wrongTests);
  assert.equal(mismatch.status, 1, mismatch.output);
  assert.match(mismatch.output, /FAIL criticality: criticality\.json declares unit tests 5, data\/stats\.json declares 4; they must agree/);
  assert.match(mismatch.output, /0 of 5 rules passed/);

  const wrongFiles = makeFixture();
  const wrongFilesFile = join(wrongFiles, 'criticality.json');
  const wrongFilesDoc = JSON.parse(readFileSync(wrongFilesFile, 'utf8')) as {
    files: Array<{ declares: { unit_tests: number; unit_files: number } }>;
  };
  const wrongFilesEntry = wrongFilesDoc.files[0];
  assert.ok(wrongFilesEntry !== undefined);
  wrongFilesEntry.declares.unit_files = 2;
  writeFileSync(wrongFilesFile, `${JSON.stringify(wrongFilesDoc, null, 2)}\n`);
  const fileMismatch = runGate(wrongFiles);
  assert.equal(fileMismatch.status, 1, fileMismatch.output);
  assert.match(fileMismatch.output, /FAIL criticality: criticality\.json declares unit files 2, data\/stats\.json declares 1; they must agree/);

  const noDeclares = makeFixture();
  const noDeclaresFile = join(noDeclares, 'criticality.json');
  const noDeclaresDoc = JSON.parse(readFileSync(noDeclaresFile, 'utf8')) as {
    files: Array<{ declares?: unknown }>;
  };
  const noDeclaresEntry = noDeclaresDoc.files[0];
  assert.ok(noDeclaresEntry !== undefined);
  delete noDeclaresEntry.declares;
  writeFileSync(noDeclaresFile, `${JSON.stringify(noDeclaresDoc, null, 2)}\n`);
  const missing = runGate(noDeclares);
  assert.equal(missing.status, 1, missing.output);
  assert.match(missing.output, /needs declares\.unit_tests and declares\.unit_files/);

  const noFile = makeFixture();
  rmSync(join(noFile, 'criticality.json'));
  const absent = runGate(noFile);
  assert.equal(absent.status, 1, absent.output);
  assert.match(absent.output, /criticality\.json is missing/);
});

test('data/stats.json and criticality.json declare the real unit test count from a fresh registration count', () => {
  const stats = JSON.parse(readFileSync(join(ROOT, 'data', 'stats.json'), 'utf8')) as Baseline;
  const crit = JSON.parse(readFileSync(join(ROOT, 'criticality.json'), 'utf8')) as {
    files: Array<{ path: string; declares?: { unit_tests?: number; unit_files?: number } }>;
  };
  const entry = crit.files.find((row) => row.path === 'data/stats.json');
  assert.ok(entry !== undefined, 'criticality.json must keep a data/stats.json entry');
  const unit = stats.tests.unit;
  assert.ok(unit !== undefined, 'data/stats.json must keep tests.unit');
  const tsx = import.meta.resolve('tsx');
  const result = spawnSync(process.execPath, ['--import', tsx, GATE, '--collect-unit', 'tests'], {
    cwd: ROOT,
    encoding: 'utf8',
    timeout: 120000,
  });
  assert.equal(result.status, 0, `${result.stdout}\n${result.stderr}`);
  const line = String(result.stdout ?? '')
    .trim()
    .split('\n')
    .filter((row) => row.startsWith('{'))
    .pop();
  const counted = JSON.parse(line ?? '{}') as { files?: number; tests?: number };
  assert.ok(Number.isInteger(counted.tests) && (counted.tests ?? 0) > 0, 'the collector must return the registered unit test count');
  assert.equal(
    unit.declared,
    counted.tests,
    'data/stats.json tests.unit.declared must equal the real registered unit test count; update it from a real npm test run',
  );
  assert.equal(unit.files, counted.files, 'data/stats.json tests.unit.files must equal the unit test file count');
  assert.equal(
    entry?.declares?.unit_tests,
    counted.tests,
    'criticality.json declares.unit_tests must equal the real registered unit test count; update it with data/stats.json',
  );
  assert.equal(entry?.declares?.unit_files, counted.files, 'criticality.json declares.unit_files must equal the unit test file count');
});

test('check:stats names both the real count and the declared count when they disagree', () => {
  const lowered = makeFixture((stats) => {
    const unit = stats.tests.unit;
    if (unit !== undefined) unit.declared = 3;
  });
  const low = runGate(lowered);
  assert.equal(low.status, 1, low.output);
  assert.match(low.output, /FAIL tests: unit real count 4 is above declared 3 in data\/stats\.json/);
  assert.match(low.output, /cannot be lowered or left stale/);

  const raised = makeFixture((stats) => {
    const unit = stats.tests.unit;
    if (unit !== undefined) unit.declared = 5;
  });
  const high = runGate(raised);
  assert.equal(high.status, 1, high.output);
  assert.match(high.output, /FAIL tests: unit real count 4 is below declared 5 in data\/stats\.json/);
  assert.match(high.output, /the declared count and the real run disagree/);
});

test('a missing or empty data/stats.json fails the stats gate', () => {
  const root = makeFixture();
  rmSync(join(root, 'data', 'stats.json'));
  const missing = runGate(root);
  assert.equal(missing.status, 1, missing.output);
  assert.match(missing.output, /data\/stats\.json is missing/);

  const emptyRoot = makeFixture((stats) => {
    stats.figures = [];
    stats.addresses = [];
  });
  const empty = runGate(emptyRoot);
  assert.equal(empty.status, 1, empty.output);
  assert.match(empty.output, /holds no stored figures/);
  assert.match(empty.output, /holds no address records/);
});
