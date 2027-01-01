// PURPOSE: Test file that checks standards hash.test for aave-keeper-base.
/**
 * The standards-copy guard.
 *
 * `docs/standards/POLICIES.md` and `docs/standards/DEFINITIONS.md` are byte-for-byte
 * copies of the root standard files. A local edit that drifts from the root copy
 * must fail this test: the recorded SHA-256 is the published hash.
 */
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { test } from 'node:test';

const STANDARDS = [
  {
    path: '../docs/standards/POLICIES.md',
    sha256: '8f6a7b35da8d5107dfbba9e97d42652fdb9ed77fc1ab4e755b7c36a84d7b1d92',
  },
  {
    path: '../docs/standards/DEFINITIONS.md',
    sha256: 'd5ae2432dee6476f4427f28e4628792c750f94b26c63d249464359efc29b4f4b',
  },
] as const;

for (const { path, sha256 } of STANDARDS) {
  test(`docs/standards copy matches its recorded SHA-256: ${path.split('/').pop()}`, () => {
    const file = fileURLToPath(new URL(path, import.meta.url));
    const actual = createHash('sha256').update(readFileSync(file)).digest('hex');
    assert.equal(actual, sha256, `${path} differs from the recorded SHA-256; copy the root standard file again`);
  });
}

const ADDRESS_GATE = fileURLToPath(new URL('../scripts/contract-address-check.mjs', import.meta.url));
// Split so this guard's own fixture does not carry the banned address as one literal.
const OLD = ['0xe6d017c30898077a', '86fd299ed09e27a4', '8070e2ee'].join('');
const LIVE = '0x112099031934f552A4e97c25E7F1746b02e89d91';

function addressFixture(standardsCopy: string, badDoc: string): string {
  const dir = mkdtempSync(join(tmpdir(), 'standards-address-'));
  for (const folder of ['src', 'scripts', 'contracts', 'tests', 'docs/standards', 'data']) {
    mkdirSync(join(dir, folder), { recursive: true });
  }
  writeFileSync(join(dir, 'data', 'executor-deployment.json'), `${JSON.stringify({ chainId: 8453, contract: LIVE })}\n`);
  writeFileSync(join(dir, 'src', 'config.ts'), `export const LIVE_FLASH_LIQUIDATOR = '${LIVE}';\n`);
  writeFileSync(join(dir, 'docs', 'standards', 'DEFINITIONS.md'), standardsCopy);
  writeFileSync(join(dir, 'docs', 'BAD.md'), badDoc);
  return dir;
}

function runAddressGate(cwd: string): { status: number | null; output: string } {
  const result = spawnSync(process.execPath, [ADDRESS_GATE], { cwd, encoding: 'utf8' });
  return { status: result.status, output: `${result.stdout ?? ''}${result.stderr ?? ''}` };
}

test('the address gate still fails on a bad doc outside docs/standards', () => {
  const dir = addressFixture(`# Definitions\n\n${OLD}\n`, `# Bad\n\n${OLD}\n`);
  const { status, output } = runAddressGate(dir);
  assert.equal(status, 1, 'a bad doc must still fail the address gate');
  assert.match(output, /docs\/BAD\.md:3: names the superseded v3 contract/);
});

test('the address gate allows the verbatim standards copy only', () => {
  const dir = addressFixture(`# Definitions\n\n${OLD}\n`, '# Clean\n');
  const { status, output } = runAddressGate(dir);
  assert.equal(status, 0, output);
  assert.match(output, /contract address: ok/);
});
