import assert from 'node:assert/strict';
import test from 'node:test';
import { DEFAULT_NTFY_TOPIC, sendNtfy } from '../src/alerts.js';
import { BrainEngine } from '../src/brain.js';
import { readWatchSnapshot } from '../src/watch.js';
import { renderStatusHtml } from '../src/status.js';
import type { Env } from '../src/types.js';
import { ADDR, MemoryStorage, fakeFetch, jsonResponse, snapshot } from './helpers.js';

test('ntfy sends to the existing chenzo-keeper topic; HTTP failure is FAILED; empty topic is REFUSED', async () => {
  const { fetchImpl, calls } = fakeFetch(() => new Response('ok', { status: 200 }));
  const sent = await sendNtfy({}, { title: 'Brain', message: 'hello', priority: 4 }, fetchImpl, () => new Date('2026-12-19T00:00:00Z'));
  assert.equal(sent.ok, true);
  assert.equal(sent.status, 'sent');
  assert.equal(calls[0].url, `https://ntfy.sh/${DEFAULT_NTFY_TOPIC}`);
  assert.equal(DEFAULT_NTFY_TOPIC, 'chenzo-keeper-7f3a91bd');
  assert.equal(calls[0].headers.title, 'Brain');
  assert.equal(calls[0].body, 'hello');

  const failed = await sendNtfy({}, { title: 'Brain', message: 'hello' }, fakeFetch(() => new Response('down', { status: 503 })).fetchImpl);
  assert.equal(failed.ok, false);
  assert.equal(failed.status, 'FAILED');
  assert.match(failed.message, /HTTP 503/);

  const refused = await sendNtfy({ NTFY_TOPIC: '  ' }, { title: 'Brain', message: 'hello' }, fetchImpl);
  assert.equal(refused.ok, false);
  assert.equal(refused.status, 'REFUSED');
});

test('watch read with no source is FAILED, never zero accounts', async () => {
  const { fetchImpl, calls } = fakeFetch(() => jsonResponse({}));
  const result = await readWatchSnapshot({}, fetchImpl);
  assert.equal(result.ok, false);
  if (!result.ok) {
    assert.equal(result.status, 'FAILED');
    assert.match(result.error, /FAILED: neither WATCH_ACCOUNTS nor WATCH_SOURCE_URL/);
    assert.match(result.error, /not zero accounts/);
    assert.ok(result.source);
    assert.ok(result.readAt);
  }
  assert.equal(calls.length, 0);
});

test('watch read treats an empty account list and HTTP errors as FAILED', async () => {
  const empty = await readWatchSnapshot({ WATCH_SOURCE_URL: 'https://watch.example/read' }, fakeFetch(() => jsonResponse({ accounts: [] })).fetchImpl);
  assert.equal(empty.ok, false);
  if (!empty.ok) assert.match(empty.error, /0 accounts/);

  const httpErr = await readWatchSnapshot({ WATCH_SOURCE_URL: 'https://watch.example/read' }, fakeFetch(() => new Response('nope', { status: 500 })).fetchImpl);
  assert.equal(httpErr.ok, false);
  if (!httpErr.ok) assert.match(httpErr.error, /HTTP 500/);

  const good = await readWatchSnapshot(
    { WATCH_SOURCE_URL: 'https://watch.example/read' },
    fakeFetch(() => jsonResponse({ source: 'relay:watch', readAt: '2026-12-19T00:00:00Z', accounts: [{ address: ADDR, health: 1.03, debtUsd: 500 }] })).fetchImpl,
  );
  assert.equal(good.ok, true);
  if (good.ok) {
    assert.equal(good.data.source, 'relay:watch');
    assert.equal(good.data.accounts.length, 1);
    assert.equal(good.data.accounts[0].debtUsd, 500);
  }
});

test('watch read decodes Aave mainnet getUserAccountData and fails loudly on RPC error', async () => {
  const word = (n: bigint) => n.toString(16).padStart(64, '0');
  const debtBase = BigInt(1000) * 10n ** 8n;
  const health = BigInt(Math.round(1.02 * 1e18));
  const hex = `0x${word(0n)}${word(debtBase)}${word(0n)}${word(0n)}${word(0n)}${word(health)}`;
  const { fetchImpl, calls } = fakeFetch((call) => {
    if (call.url.includes('rpc.example')) {
      const req = JSON.parse(call.body ?? '[]') as Array<{ id: number }>;
      return jsonResponse(req.map((r) => ({ jsonrpc: '2.0', id: r.id, result: hex })));
    }
    return new Response('no', { status: 404 });
  });
  const env: Env = { WATCH_ACCOUNTS: ADDR, ETH_RPC_URL: 'https://rpc.example' };
  const result = await readWatchSnapshot(env, fetchImpl, () => new Date('2026-12-19T00:00:00Z'));
  assert.equal(result.ok, true);
  if (result.ok) {
    assert.equal(result.data.accounts.length, 1);
    assert.equal(result.data.accounts[0].address, ADDR);
    assert.ok(Math.abs(result.data.accounts[0].health - 1.02) < 1e-12);
    assert.equal(result.data.accounts[0].debtUsd, 1000);
    assert.match(result.data.source, /aave_v3_mainnet:rpc\.example/);
    assert.equal(result.data.readAt, '2026-12-19T00:00:00.000Z');
  }
  assert.equal(calls[0].method, 'POST');

  const rpcError = fakeFetch(() => jsonResponse([{ jsonrpc: '2.0', id: 0, error: { code: -32000, message: 'rate limited' } }])).fetchImpl;
  const failed = await readWatchSnapshot(env, rpcError);
  assert.equal(failed.ok, false);
  if (!failed.ok) assert.match(failed.error, /FAILED: eth_call failed.*rate limited/);
});

test('cron tick: first read only, second predicts, third scores + logs missed profit + alerts', async () => {
  const storage = new MemoryStorage();
  const snapshots = [
    snapshot('2026-12-19T00:00:00.000Z', [{ address: ADDR, health: 1.04, debtUsd: 1000 }], { keeperFunded: true, watching: true }),
    snapshot('2026-12-19T01:00:00.000Z', [{ address: ADDR, health: 1.02, debtUsd: 1000 }], { keeperFunded: true, watching: true }),
    snapshot('2026-12-19T02:00:00.000Z', [{ address: ADDR, health: 0.98, debtUsd: 1000 }], { keeperFunded: false, watching: true }),
  ];
  let index = 0;
  const { fetchImpl, calls } = fakeFetch((call) => {
    if (call.url === 'https://watch.example/read') return jsonResponse(snapshots[Math.min(index++, snapshots.length - 1)]);
    if (call.url.startsWith('https://ntfy.sh/')) return new Response('ok', { status: 200 });
    return jsonResponse({});
  });
  let clock = new Date('2026-12-19T00:05:00.000Z');
  const env: Env = { BRAIN_TOKEN: 't', WATCH_SOURCE_URL: 'https://watch.example/read' };
  const engine = new BrainEngine(storage, env, fetchImpl, () => clock);
  const alerts = () => calls.filter((c) => c.url.startsWith('https://ntfy.sh/'));

  const t1 = await engine.tick({ alert: true });
  assert.equal(t1.received.ok, true);
  assert.equal(t1.summary?.predictionsMade, 0);
  assert.equal(alerts().length, 0);

  clock = new Date('2026-12-19T01:05:00.000Z');
  const t2 = await engine.tick({ alert: true });
  assert.equal(t2.summary?.predictionsMade, 1);
  const afterTwo = await engine.load();
  assert.equal(afterTwo.predictions.length, 1);
  assert.equal(afterTwo.predictions[0].predictedCrossAt, '2026-12-19T02:00:00.000Z');

  clock = new Date('2026-12-19T02:05:00.000Z');
  const t3 = await engine.tick({ alert: true });
  assert.equal(t3.summary?.scored, 1);
  assert.equal(t3.summary?.missed, 1);
  const afterThree = await engine.load();
  assert.equal(afterThree.predictions[0].status, 'hit');
  assert.equal(afterThree.shadow.length, 1);
  assert.equal(afterThree.shadow[0].reason, 'unfunded');
  assert.ok(Math.abs(afterThree.shadow[0].netUsd - 22) < 1e-9);
  assert.equal(alerts().length, 1);
  assert.match(alerts()[0].url, /chenzo-keeper-7f3a91bd/);
  assert.match(alerts()[0].body ?? '', /missed \$22\.00 \(unfunded\)/);
  assert.equal(afterThree.memorySync.ok, false, 'no Supabase key: shared memory sync reported FAILED');
  assert.match(afterThree.memorySync.message, /FAILED: SUPABASE_SERVICE_ROLE_KEY/);

  const localRows = await engine.listMemory();
  assert.ok(localRows.some((r) => r.kind === 'prediction'));
  assert.ok(localRows.some((r) => r.kind === 'outcome'));
  assert.ok(localRows.some((r) => r.kind === 'decision'));

  const view = await engine.statusView();
  const html = renderStatusHtml(view);
  assert.ok(html.includes(ADDR));
  assert.ok(html.includes('hit'));
  assert.ok(html.includes('Missed profit ledger'));
  assert.ok(html.includes('unfunded'));
  assert.ok(html.includes('2026-12-19T01:00:00.000Z'));
});

test('cron tick with a failed watch read stores FAILED and alerts, not zeros', async () => {
  const storage = new MemoryStorage();
  const { fetchImpl, calls } = fakeFetch((call) => {
    if (call.url === 'https://watch.example/read') return new Response('down', { status: 502 });
    return new Response('ok', { status: 200 });
  });
  const env: Env = { WATCH_SOURCE_URL: 'https://watch.example/read' };
  const engine = new BrainEngine(storage, env, fetchImpl, () => new Date('2026-12-19T00:05:00.000Z'));
  const tick = await engine.tick({ alert: true });
  assert.equal(tick.received.ok, false);
  assert.equal(tick.summary, null);
  assert.ok(tick.failures.some((f) => f.includes('HTTP 502')));
  const state = await engine.load();
  assert.equal(state.lastSnapshot, null);
  assert.equal(state.lastTick?.ok, false);
  assert.equal(state.predictions.length, 0);
  const alert = calls.find((c) => c.url.startsWith('https://ntfy.sh/'));
  assert.ok(alert, 'failed watch read must alert');
  assert.match(alert!.body ?? '', /FAILED/);
});
