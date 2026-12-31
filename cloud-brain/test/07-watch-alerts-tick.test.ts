// PURPOSE: 07 watch alerts tick.test module or file in aave-keeper-base.
import assert from 'node:assert/strict';
import test from 'node:test';
import { DEFAULT_NTFY_TOPIC, sendNtfy } from '../src/alerts.js';
import { BrainEngine } from '../src/brain.js';
import { redactText } from '../src/redact.js';
import { summarize } from '../src/tools.js';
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

test('watch and RPC sources keep host only; token URLs never reach ntfy, state or status', async () => {
  const watchToken = 'watch-token-sentinel-xyz';
  const watchUrl = `https://user:${watchToken}@watch.example/read?token=${watchToken}#frag`;
  const failed = await readWatchSnapshot({ WATCH_SOURCE_URL: watchUrl }, fakeFetch(() => new Response('down', { status: 502 })).fetchImpl);
  assert.equal(failed.ok, false);
  assert.equal(failed.source, 'watch_url:watch.example');
  assert.equal(failed.source.includes(watchToken), false);

  const good = await readWatchSnapshot(
    { WATCH_SOURCE_URL: `https://watch.example/read?token=${watchToken}` },
    fakeFetch(() =>
      jsonResponse({
        source: `https://relay.example/watch?token=${watchToken}`,
        accounts: [{ address: ADDR, health: 1.03, debtUsd: 500 }],
      }),
    ).fetchImpl,
  );
  assert.equal(good.ok, true);
  if (good.ok) {
    assert.equal(good.source, 'relay.example');
    assert.equal(good.data.source, 'relay.example');
    assert.equal(good.data.accounts[0].source, 'relay.example');
    for (const bad of [watchToken, 'https://', '?token=']) {
      assert.equal(good.source.includes(bad), false, `watch source leaked ${bad}`);
    }
  }

  const rpcToken = 'rpc-key-sentinel-879';
  const rpcUrl = `https://${rpcToken}.rpc.example/v3/secretpath?apikey=${rpcToken}`;
  const rpcFailed = await readWatchSnapshot(
    { WATCH_ACCOUNTS: ADDR, ETH_RPC_URL: rpcUrl },
    fakeFetch(() =>
      jsonResponse([
        { jsonrpc: '2.0', id: 0, error: { code: -32000, message: `boom ${rpcToken} at https://rpc.example/v3/${rpcToken}?apikey=${rpcToken}` } },
      ]),
    ).fetchImpl,
  );
  assert.equal(rpcFailed.ok, false);
  if (!rpcFailed.ok) {
    assert.equal(rpcFailed.source, 'aave_v3_mainnet:***.rpc.example');
    assert.match(rpcFailed.error, /boom/);
    for (const bad of [rpcToken, 'https://', '/v3/', '?apikey=']) {
      assert.equal(rpcFailed.error.includes(bad), false, `RPC error leaked ${bad}`);
    }
  }

  const storage = new MemoryStorage();
  const env: Env = { BRAIN_TOKEN: watchToken, WATCH_SOURCE_URL: watchUrl };
  const { fetchImpl, calls } = fakeFetch((call) => {
    if (call.url.startsWith('https://ntfy.sh/')) return new Response('ok', { status: 200 });
    return new Response('down', { status: 502 });
  });
  const engine = new BrainEngine(storage, env, fetchImpl, () => new Date('2026-12-19T00:05:00.000Z'));
  const tick = await engine.tick({ alert: true });
  assert.equal(tick.received.ok, false);
  const alert = calls.find((c) => c.url.startsWith('https://ntfy.sh/'));
  assert.ok(alert, 'failed watch read must alert');
  assert.match(alert!.body ?? '', /watch_url:watch\.example/);
  const stateRaw = JSON.stringify(await storage.get('state'));
  const view = await engine.statusView();
  const html = renderStatusHtml(view);
  const api = JSON.stringify(summarize(view));
  for (const bad of [watchToken, 'https://', '?token=', '#frag']) {
    assert.equal((alert!.body ?? '').includes(bad), false, `ntfy leaked ${bad}`);
    assert.equal(JSON.stringify(tick).includes(bad), false, `tick leaked ${bad}`);
    assert.equal(stateRaw.includes(bad), false, `stored state leaked ${bad}`);
    assert.equal(html.includes(bad), false, `status HTML leaked ${bad}`);
    assert.equal(api.includes(bad), false, `/api/status leaked ${bad}`);
  }
});

test('ntfy messages and upstream error text are redacted before send and return', async () => {
  const secret = 'alert-token-sentinel-12345';
  const env = { NTFY_TOPIC: 'topic', BRAIN_TOKEN: secret };
  const { fetchImpl, calls } = fakeFetch(
    () => new Response(`upstream failed https://ntfy.example/err?token=${secret} ${secret}`, { status: 503 }),
  );
  const result = await sendNtfy(
    env,
    { title: `t ${secret}`, message: `m ${secret} at https://watch.example/x?token=${secret}` },
    fetchImpl,
  );
  assert.equal(result.ok, false);
  assert.match(result.message, /HTTP 503/);
  assert.match(result.url, /ntfy\.sh/);
  assert.equal((calls[0].body ?? '').includes(secret), false);
  assert.equal((calls[0].body ?? '').includes('https://'), false);
  assert.equal(calls[0].headers.title.includes(secret), false);
  for (const bad of [secret, 'https://', '/err?token=']) {
    assert.equal(result.message.includes(bad), false, `alert result leaked ${bad}`);
  }
  assert.equal(result.url.includes(secret), false);
});

test('bare token from ETH_RPC_URL in an RPC error is redacted from the error, tick, ntfy, state, status and memory', async () => {
  const rpcToken = 'rpc-bare-sentinel-3f7c1a9e';
  const rpcUrl = `https://rpc.example/v3/${rpcToken}?apikey=${rpcToken}`;
  const bareError = `invalid api key ${rpcToken}: project ${rpcToken} is not authorized`;
  const storage = new MemoryStorage();
  const env: Env = { WATCH_ACCOUNTS: ADDR, ETH_RPC_URL: rpcUrl, BRAIN_TOKEN: 't', NTFY_TOPIC: 'topic' };
  const { fetchImpl, calls } = fakeFetch((call) => {
    if (call.url.startsWith('https://ntfy.sh/')) return new Response('ok', { status: 200 });
    return jsonResponse([{ jsonrpc: '2.0', id: 0, error: { code: -32000, message: bareError } }]);
  });
  const read = await readWatchSnapshot(env, fetchImpl, () => new Date('2026-12-19T00:00:00Z'));
  assert.equal(read.ok, false);
  if (!read.ok) {
    assert.match(read.error, /invalid api key/);
    assert.equal(read.error.includes(rpcToken), false, 'bare RPC error leaked the key');
    assert.equal(read.source, 'aave_v3_mainnet:rpc.example');
  }
  const engine = new BrainEngine(storage, env, fetchImpl, () => new Date('2026-12-19T00:05:00Z'));
  const tick = await engine.tick({ alert: true });
  assert.equal(tick.received.ok, false);
  const alert = calls.find((c) => c.url.startsWith('https://ntfy.sh/'));
  assert.ok(alert, 'failed RPC read must alert');
  const leakSurfaces: Array<[string, string]> = [
    ['alert', alert!.body ?? ''],
    ['tick', JSON.stringify(tick)],
    ['state', JSON.stringify(await storage.get('state'))],
    ['status', JSON.stringify(summarize(await engine.statusView()))],
    ['memory', JSON.stringify(await engine.listMemory())],
  ];
  for (const [label, text] of leakSurfaces) {
    assert.equal(text.includes(rpcToken), false, `${label} leaked the bare RPC key`);
    assert.equal(text.includes('https://'), false, `${label} leaked a full URL`);
  }
});

test('link secrets from ETH_RPC_URL, WATCH_SOURCE_URL, NTFY_URL and SUPABASE_URL are masked and links keep host only', () => {
  const rpcSecret = 'rpc-link-sentinel-3f7c1a9e';
  const watchSecret = 'watch-link-sentinel-6b2d9f4a';
  const ntfySecret = 'ntfy-link-sentinel-8c1d2e3f';
  const supabaseSecret = 'supabase-link-sentinel-4a5b6c7d';
  const env = {
    ETH_RPC_URL: `https://rpc.example/v3/${rpcSecret}?apikey=${rpcSecret}`,
    WATCH_SOURCE_URL: `https://watch.example/read?token=${watchSecret}`,
    NTFY_URL: `https://ntfy.example/${ntfySecret}`,
    SUPABASE_URL: `https://supabase.example/rest?key=${supabaseSecret}`,
  };
  const bare = `rpc ${rpcSecret} watch ${watchSecret} ntfy ${ntfySecret} supabase ${supabaseSecret}`;
  const masked = redactText(bare, env);
  for (const secret of [rpcSecret, watchSecret, ntfySecret, supabaseSecret]) {
    assert.equal(masked.includes(secret), false, `bare link secret leaked ${secret}`);
  }
  const fromUrls = redactText(`rpc ${env.ETH_RPC_URL} watch ${env.WATCH_SOURCE_URL} ntfy ${env.NTFY_URL} supabase ${env.SUPABASE_URL}`, env);
  for (const bad of [rpcSecret, watchSecret, ntfySecret, supabaseSecret, 'https://', '/v3/', '/read', '/rest', '?apikey=', '?token=', '?key=']) {
    assert.equal(fromUrls.includes(bad), false, `full link leaked ${bad}`);
  }
  for (const host of ['rpc.example', 'watch.example', 'ntfy.example', 'supabase.example']) {
    assert.equal(fromUrls.includes(host), true, `redacted text must keep host ${host}`);
  }
});

test('bare link secrets from ARB_ONE_RPC, ARB_ONE_WSS, SOL_RPC, SOL_WSS and CLOUDFLARE_S3_API_ENDPOINT are masked and links keep host only', () => {
  const secretFor = (name: string): string => `${name.toLowerCase().replace(/_/g, '-')}-bare-sentinel-7d3e9a2c`;
  const names = ['ARB_ONE_RPC', 'ARB_ONE_WSS', 'SOL_RPC', 'SOL_WSS', 'CLOUDFLARE_S3_API_ENDPOINT'] as const;
  const env: Record<string, string> = {
    ARB_ONE_RPC: `https://arb-rpc.example/v3/${secretFor('ARB_ONE_RPC')}`,
    ARB_ONE_WSS: `wss://arb-ws.example/ws/${secretFor('ARB_ONE_WSS')}`,
    SOL_RPC: `https://sol-rpc.example/v3/${secretFor('SOL_RPC')}`,
    SOL_WSS: `wss://sol-ws.example/ws/${secretFor('SOL_WSS')}`,
    CLOUDFLARE_S3_API_ENDPOINT: `https://s3.example/bucket/${secretFor('CLOUDFLARE_S3_API_ENDPOINT')}`,
  };
  const bare = names.map((name) => `${name} ${secretFor(name)}`).join(' ');
  const masked = redactText(bare, env);
  for (const name of names) {
    assert.equal(masked.includes(secretFor(name)), false, `bare link secret leaked for ${name}`);
  }
  const fromUrls = redactText(names.map((name) => `${name} ${env[name]}`).join(' '), env);
  for (const name of names) {
    assert.equal(fromUrls.includes(secretFor(name)), false, `full link leaked the secret for ${name}`);
    assert.equal(fromUrls.includes('://'), false, `full link leaked a scheme for ${name}`);
    assert.equal(fromUrls.includes('/v3/'), false, `full link leaked a path for ${name}`);
    assert.equal(fromUrls.includes('/ws/'), false, `full link leaked a path for ${name}`);
  }
  for (const host of ['arb-rpc.example', 'arb-ws.example', 'sol-rpc.example', 'sol-ws.example', 's3.example']) {
    assert.equal(fromUrls.includes(host), true, `redacted text must keep host ${host}`);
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
