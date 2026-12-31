// PURPOSE: Test file that checks m261 audit closure.test for aave-keeper-base.
/**
 * m261 closure of the last 8 m251 audit rows: B19-B22, M42-M44 and M48.
 *
 * Each check pins one handoff log entry or the Cloudflare drift test file so
 * deleting that file makes the matching test fail.
 */
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { test } from 'node:test';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const read = (file: string): string => readFileSync(join(ROOT, file), 'utf8');

function checkLog(file: string, heading: string, did: string): void {
  assert.equal(existsSync(join(ROOT, file)), true, `${file} must exist`);
  const text = read(file);
  assert.ok(text.startsWith(heading), `${file} must keep its heading with agent, device, item and branch`);
  assert.ok(text.includes(`- did: ${did}`), `${file} must keep its did line`);
}

test('B19 handoff log 20261221T214250621Z exists with agent, device, item and did fields', () => {
  checkLog(
    'handoff/log/20261221T214250621Z-freebuff-freebuff-cloud-a930f8.md',
    '## 2026-12-21T21:42:50Z · agent: freebuff · device: freebuff-cloud · item: close-m245b-open-items-f1-f2-u4-u5-and-u9 · branch: freebuff/e28858df085837b27b42784e',
    'Re-read cbBTC/WETH 1% pool liquidity at fresh block 26681474 on eth.drpc.org (still 0, dust balances), recorded status OK with meaning, updated config, flash comment, AGENTS register and fixes doc',
  );
});

test('B20 handoff log 20261221T215630343Z exists with agent, device, item and did fields', () => {
  checkLog(
    'handoff/log/20261221T215630343Z-freebuff-freebuff-cloud-bfad40.md',
    '## 2026-12-21T21:56:30Z · agent: freebuff · device: freebuff-cloud · item: close-m245b-open-items-f1-f2-u4-u5-and-u9 · branch: freebuff/e28858df085837b27b42784e',
    'Synced the integrity map after adding deployFloorLabelProblems and kept the m122 decision time in src/min-profit-bps.ts',
  );
});

test('B21 handoff log 20261221T222539224Z exists with agent, device, item and did fields', () => {
  checkLog(
    'handoff/log/20261221T222539224Z-freebuff-freebuff-cloud-19abf8.md',
    '## 2026-12-21T22:25:39Z · agent: freebuff · device: freebuff-cloud · item: m250-clean-clone-test-run-at-newest-remote-head · branch: freebuff/e28858df085837b27b42784e',
    'Claimed m250: clean-clone npm test and npm run check:stats at newest remote head',
  );
});

test('B22 handoff log 20261221T222833698Z exists with agent, device, item, done and verify fields', () => {
  const file = 'handoff/log/20261221T222833698Z-freebuff-freebuff-cloud-606214.md';
  checkLog(
    file,
    '## 2026-12-21T22:28:33Z · agent: freebuff · device: freebuff-cloud · item: m250-clean-clone-test-run-at-newest-remote-head · branch: freebuff/e28858df085837b27b42784e',
    'Drove a clean clone of newest remote head 0a9926f (chat branch; main 92214c5 older and not tested): npm ci, npm test and npm run check:stats, wrote docs/audit/clean-clone-verify-2026-12-21.md and its INDEX row; no source changed',
  );
  const text = read(file);
  assert.match(text, /^- next: .+/m);
  assert.match(text, /^- docs: docs\/audit\/clean-clone-verify-2026-12-21\.md, docs\/INDEX\.md$/m);
  assert.match(text, /^- verify: clean clone: npm ci exit 0; npm test exit 0 \(2105 pass, 0 fail, 0 skipped\); npm run check:stats exit 1/m);
  assert.match(text, /^- done: docs\/audit\/clean-clone-verify-2026-12-21\.md records chat branch 0a9926f and main 92214c5/m);
});

test('M42 handoff log 20261221T112317765Z exists with agent, device, item and did fields', () => {
  checkLog(
    'handoff/log/20261221T112317765Z-freebuff-freebuff-cloud-4eff84.md',
    '## 2026-12-21T11:23:17Z · agent: freebuff · device: freebuff-cloud · item: none · branch: freebuff/ed86d4fb700b81eb6ce48f11',
    "After rebasing onto main's new 2026-12-21 codebase inventory commit, tiered data/codebase-inventory-2026-12-21.json in criticality.json, refreshed docs/CRITICALITY.md and README module map, and re-verified the docs and layout gates.",
  );
});

test('M43 handoff log 20261221T112641434Z exists with agent, device, item and did fields', () => {
  checkLog(
    'handoff/log/20261221T112641434Z-freebuff-freebuff-cloud-b97709.md',
    '## 2026-12-21T11:26:41Z · agent: freebuff · device: freebuff-cloud · item: codebase-inventory-2026-12-21 · branch: freebuff/5a81bbb1ee2aebaff7c0a30b',
    'extended the 2026-12-21 codebase inventory with 69 API capabilities, 39 connections, 11 chains, 64 venues, 35 pairs and 26 keeper token rows; existing groups unchanged',
  );
});

test('M44 handoff log 20261221T112801436Z exists with agent, device, item, done and verify fields', () => {
  const file = 'handoff/log/20261221T112801436Z-freebuff-freebuff-cloud-a2e938.md';
  checkLog(
    file,
    '## 2026-12-21T11:28:01Z · agent: freebuff · device: freebuff-cloud · item: watch-report-same-chain-check · branch: freebuff/ed86d4fb700b81eb6ce48f11',
    'Fixed newestWatchReport to skip historical audit records, which quote old cross-chain failure text with Base block numbers, so the fresh mainnet watch output check compares against current reports only.',
  );
  const text = read(file);
  assert.match(text, /^- next: .+/m);
  assert.match(text, /^- docs: No doc change; test-only fix after main's codebase inventory commit$/m);
  assert.match(text, /^- verify: focused watch-mainnet-output test: 4 pass, exit 0; full npm run verify pending on final tree$/m);
  assert.match(text, /^- done: newestWatchReport now ignores docs\/audit\/\*; current reports still checked$/m);
});

test('M48 tests/cloudflare-env-names.test.ts keeps all six drift tests and npm test runs tests/*.test.ts', () => {
  const file = 'tests/cloudflare-env-names.test.ts';
  assert.equal(existsSync(join(ROOT, file)), true, `${file} must exist`);
  const text = readFileSync(fileURLToPath(new URL('../tests/cloudflare-env-names.test.ts', import.meta.url)), 'utf8');
  for (const name of [
    'the canonical env name list starts with ONEINCH_API and has every required spelling',
    'cloud-brain/src/providers.ts exports the exact canonical env names in order',
    'every env name list and secret checklist carries every canonical spelling',
    'the Worker Env type names every canonical variable with no drift',
    'old Cloudflare and relay spellings are gone from the live code and env template',
    'the Cloudflare doc lists the Worker routes, bindings, deploy command and secret commands',
  ]) {
    assert.ok(text.includes(`test('${name}'`), `${file} must keep the test: ${name}`);
  }
  const pkg = JSON.parse(read('package.json')) as { scripts: Record<string, string> };
  assert.equal(pkg.scripts.test, 'node --import tsx --test tests/*.test.ts');
  assert.match(pkg.scripts.verify ?? '', /npm test/);
  const audit = readFileSync(fileURLToPath(new URL('../docs/audit/untested-diff-2026-12-21.md', import.meta.url)), 'utf8');
  assert.ok(
    audit.includes('| M48 | tests/cloudflare-env-names.test.ts | New drift test file | TESTED | tests/m261-audit-closure.test.ts:'),
    'the audit doc must mark M48 TESTED with this closure test',
  );
});
