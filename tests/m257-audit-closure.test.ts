// PURPOSE: Test file that checks m257 audit closure.test for aave-keeper-base.
/**
 * m257 closure of m251 audit rows M2, M3, M20, M24, M30, M34, M37, M38, M40 and M41.
 *
 * Each check pins the file content added by main's Cloudflare refresh and
 * inventory work so reverting that change makes the matching test fail.
 */
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { test } from 'node:test';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const read = (file: string): string => readFileSync(join(ROOT, file), 'utf8');

test('M2 CHANGELOG.md keeps the Cloudflare API refresh bullet naming ONEINCH_API and the four read-only routes', () => {
  const changelog = read('CHANGELOG.md');
  const bullet = changelog
    .split('\n')
    .find((line) => line.startsWith('- Cloudflare API refresh:')) ?? '';
  assert.ok(bullet.length > 0, 'CHANGELOG.md must keep the Cloudflare API refresh bullet');
  for (const needle of [
    '(`ONEINCH_API` first)',
    'read-only paced provider routes for 1inch, Uniswap, Arbitrum dRPC and Solana dRPC',
    'renames the Cloudflare and relay env names in code and docs',
    'adds a drift test plus `docs/CLOUDFLARE.md`',
  ]) {
    assert.ok(bullet.includes(needle), `Cloudflare CHANGELOG bullet is missing: ${needle}`);
  }
});

test('M3 OPEN-WORK.json keeps the Cloudflare refresh and inventory rows with their status', () => {
  const ledger = JSON.parse(read('OPEN-WORK.json')) as {
    items: Array<{
      id: string;
      state: string;
      opened?: string;
      closed?: string;
      proof?: string;
      progress?: Array<{ note: string }>;
    }>;
  };
  const cloudflare = ledger.items.find((item) => item.id === 'cloudflare-apis-refresh');
  assert.ok(cloudflare, 'OPEN-WORK.json must keep the cloudflare-apis-refresh item');
  assert.equal(cloudflare.state, 'done');
  assert.equal(cloudflare.opened, '2026-12-21T10:57:37Z');
  assert.equal(cloudflare.closed, '2026-12-21T11:22:01Z');
  assert.ok(
    (cloudflare.progress ?? []).some((row) =>
      row.note.includes('Updated every Cloudflare piece for the new API env names (ONEINCH_API first)'),
    ),
    'cloudflare-apis-refresh must keep its progress row',
  );
  assert.ok((cloudflare.proof ?? '').includes('docs/CLOUDFLARE.md lists every Cloudflare file, route, binding, trigger, secret name and deploy/secret command'));

  const inventory = ledger.items.find((item) => item.id === 'codebase-inventory-2026-12-21');
  assert.ok(inventory, 'OPEN-WORK.json must keep the codebase-inventory-2026-12-21 item');
  assert.equal(inventory.state, 'open');
  assert.equal(inventory.opened, '2026-12-21T11:05:50Z');
  const notes = (inventory.progress ?? []).map((row) => row.note).join('\n');
  assert.ok(notes.includes('added the 2026-12-21 read-only codebase inventory (794 components, 103 gaps) and linked it from docs/INDEX.md'));
  assert.ok(notes.includes('extended the 2026-12-21 codebase inventory with 69 API capabilities, 39 connections, 11 chains, 64 venues, 35 pairs and 26 keeper token rows'));
});

test('M20 cloud-brain/test/14-providers.test.ts keeps all nine provider test names and brain:test is in verify', () => {
  const file = 'cloud-brain/test/14-providers.test.ts';
  assert.equal(existsSync(join(ROOT, file)), true, `${file} must exist`);
  const text = read(file);
  for (const name of [
    'provider env names keep ONEINCH_API first and the documented pacing stays under every limit',
    'the pacer sleeps the remaining interval before the second call to one provider',
    'a missing secret is a loud 503 that names the missing env variable only',
    'GET /api/providers reports names and presence only, never values',
    'the 1inch route sends bearer auth, returns the price payload and redacts an echoed key',
    'the Uniswap route is a quote read only and uses the x-api-key header',
    'the arbitrum route reads eth_chainId, expects 42161 and never echoes the keyed URL or key',
    'the solana route reads getHealth and fails loudly on a non-ok health answer',
    'the provider routes are reachable through handleBrainRequest',
  ]) {
    assert.ok(text.includes(`test('${name}'`), `${file} must keep the test: ${name}`);
  }
  const pkg = JSON.parse(read('package.json')) as { scripts: Record<string, string> };
  assert.equal(pkg.scripts['brain:test'], 'node --import tsx --test cloud-brain/test/*.test.ts');
  assert.match(pkg.scripts.verify ?? '', /npm run brain:test/);
});

test('M24 data/codebase-inventory-2026-12-21.json parses, names base commit 7b1ad12 and its counts match the doc summary', () => {
  const inventory = JSON.parse(read('data/codebase-inventory-2026-12-21.json')) as {
    baseCommit: string;
    readOnly: boolean;
    counts: { total: number; byGroup: Record<string, number>; byStatus: Record<string, number> };
    components: unknown[];
    gaps: unknown[];
  };
  assert.equal(inventory.baseCommit, '7b1ad12');
  assert.equal(inventory.readOnly, true);
  assert.equal(inventory.counts.total, 794);
  assert.deepEqual(inventory.counts.byGroup, {
    Explorers: 8,
    'Flash lenders': 16,
    APIs: 34,
    Documentation: 164,
    Modules: 258,
    Workflows: 35,
    'Error logs and logs': 22,
    'AI components': 28,
    Tests: 187,
    Vocabulary: 42,
  });
  assert.deepEqual(inventory.counts.byStatus, {
    READY: 692,
    'NEEDS UPGRADE': 56,
    MISSING: 22,
    FAILING: 10,
    MISCONFIGURED: 14,
  });
  assert.equal(inventory.components.length, 794);
  assert.equal(inventory.gaps.length, 103);

  const page = readFileSync(fileURLToPath(new URL('../docs/audit/CODEBASE-INVENTORY-2026-12-21.md', import.meta.url)), 'utf8');
  for (const group of Object.entries(inventory.counts.byGroup)) {
    assert.ok(page.includes(`| ${group[0]} | ${group[1]} |`), `inventory page count is missing: ${group[0]} ${group[1]}`);
  }
  for (const status of Object.entries(inventory.counts.byStatus)) {
    assert.ok(page.includes(`| ${status[0]} | ${status[1]} |`), `inventory page status is missing: ${status[0]} ${status[1]}`);
  }
  assert.ok(page.includes('| **Total** | **794** |'));
});

test('M30 docs/FREEBUFF-CLI.md names CLOUDFLARE_API_TOKEN and CLOUDFLARE_ACC_ID and no old Cloudflare names', () => {
  const text = read('docs/FREEBUFF-CLI.md');
  assert.ok(text.includes('CLOUDFLARE_API_TOKEN'), 'docs/FREEBUFF-CLI.md must name CLOUDFLARE_API_TOKEN');
  assert.ok(text.includes('CLOUDFLARE_ACC_ID'), 'docs/FREEBUFF-CLI.md must name CLOUDFLARE_ACC_ID');
  assert.equal(/\bCLOUDFLARE_TOKEN\b/.test(text), false, 'docs/FREEBUFF-CLI.md must not use CLOUDFLARE_TOKEN');
  assert.equal(/\bCLOUDFLARE_ACCOUNT_ID\b/.test(text), false, 'docs/FREEBUFF-CLI.md must not use CLOUDFLARE_ACCOUNT_ID');
});

test('M34 docs/RUNBOOK.md names CLOUDFLARE_API_TOKEN with the shape guard and no old Cloudflare names', () => {
  const text = read('docs/RUNBOOK.md');
  assert.ok(text.includes('CLOUDFLARE_API_TOKEN'), 'docs/RUNBOOK.md must name CLOUDFLARE_API_TOKEN');
  assert.ok(text.includes('cloudflare-api-token-shape'), 'docs/RUNBOOK.md must name the shape guard');
  assert.equal(/\bCLOUDFLARE_TOKEN\b/.test(text), false, 'docs/RUNBOOK.md must not use CLOUDFLARE_TOKEN');
  assert.equal(/\bCLOUDFLARE_ACCOUNT_ID\b/.test(text), false, 'docs/RUNBOOK.md must not use CLOUDFLARE_ACCOUNT_ID');
});

test('M37 docs/audit/CODEBASE-INVENTORY-2026-12-21.md links the JSON inventory and lists the named gaps', () => {
  const page = readFileSync(fileURLToPath(new URL('../docs/audit/CODEBASE-INVENTORY-2026-12-21.md', import.meta.url)), 'utf8');
  assert.ok(page.includes('base commit `7b1ad12`'), 'inventory page must name base commit 7b1ad12');
  assert.ok(
    page.includes('[`data/codebase-inventory-2026-12-21.json`](../../data/codebase-inventory-2026-12-21.json)'),
    'inventory page must link the JSON inventory',
  );
  assert.ok(page.includes('## Gap list (ranked by money impact first)'), 'inventory page must keep the ranked gap list');
  assert.ok(page.includes('## Failed or limited reads'), 'inventory page must keep the failed-reads section');
  assert.ok(page.includes('| 103 | NEEDS UPGRADE |'), 'inventory page must keep the 103 ranked gap rows');
  assert.ok(page.includes('| 1 | MISCONFIGURED | High — blocks or misroutes real money: Live readiness state on the phone'), 'inventory page must keep the top ranked gap');
  assert.ok(page.includes('| 8 | MISCONFIGURED |'), 'inventory page must keep the Cloud Brain Worker gap row');
});

test('M38 docs/audit/m228-disk-cleanup-2026-12-20.md keeps the rewritten printf form without the old $1=="!!" test', () => {
  const page = read('docs/audit/m228-disk-cleanup-2026-12-20.md');
  assert.equal(page.includes('$1=="!!"'), false, 'the old $1=="!!" spelling must stay gone');
  assert.ok(
    page.includes(`awk 'substr($1,1,2)==sprintf("%c%c",33,33){print $2}'`),
    'the rewritten printf form must stay',
  );
  assert.ok(page.includes("find . -type f -printf '%s\\t%p\\n'"), 'the first quoted size command must stay');
});

test('M40-M41 handoff log entries exist with agent, device, item, did and next fields', () => {
  const logs = [
    [
      'handoff/log/20261221T110558537Z-freebuff-freebuff-cloud-6686c1.md',
      'codebase-inventory-2026-12-21',
      'added the 2026-12-21 read-only codebase inventory (794 components, 103 gaps) and linked it from docs/INDEX.md',
    ],
    [
      'handoff/log/20261221T112201226Z-freebuff-freebuff-cloud-493c3d.md',
      'cloudflare-apis-refresh',
      'Updated every Cloudflare piece for the new API env names (ONEINCH_API first), added read-only paced provider routes for 1inch, Uniswap, Arbitrum dRPC and Solana dRPC, renamed Cloudflare and relay env names in code/tests/docs, added drift and provider tests, and documented all files, routes, bindings, secrets and deploy steps in docs/CLOUDFLARE.md.',
    ],
  ] as const;
  for (const [file, item, did] of logs) {
    assert.equal(existsSync(join(ROOT, file)), true, `${file} must exist`);
    const text = read(file);
    assert.match(
      text,
      new RegExp(`^## \\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}Z · agent: freebuff · device: freebuff-cloud · item: ${item} · branch: `, 'm'),
      `${file} must keep its heading with agent, device and item`,
    );
    assert.ok(text.includes(`- did: ${did}`), `${file} must keep its did line`);
    assert.match(text, /^- next: .+/m);
    assert.match(text, /^- docs: .+/m);
    assert.match(text, /^- verify: .+/m);
  }
});
