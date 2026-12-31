// PURPOSE: Test file that checks brain heartbeat.test for aave-keeper-base.
/**
 * Off-host keeper heartbeat to Cloud Brain.
 *
 * Every test is offline: fetch and the clock are fakes. The tests pin the exact
 * env name BRAIN_TOKEN, the bearer header (never a token in a URL), the throttle
 * that keeps KV writes within its budget, the non-blocking rule that a failed
 * heartbeat never reaches the keeper, and that the token is never logged.
 */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { describe, it } from 'node:test';
import {
  BRAIN_TOKEN_NAME,
  DEFAULT_BRAIN_HEARTBEAT_MS,
  DEFAULT_BRAIN_URL,
  MAX_BRAIN_HEARTBEAT_MS,
  MIN_BRAIN_HEARTBEAT_MS,
  brainConfigFromEnv,
  brainHeartbeatFromEnv,
  createBrainHeartbeat,
} from '../src/brain-heartbeat.js';

const TOKEN = 'fake-brain-token-0123456789';

interface LogLine {
  level: 'info' | 'warn' | 'error';
  message: string;
}

function fakeLog(): { lines: LogLine[]; log: { info: (m: string) => void; warn: (m: string) => void; error: (m: string) => void } } {
  const lines: LogLine[] = [];
  return {
    lines,
    log: {
      info: (message) => lines.push({ level: 'info', message }),
      warn: (message) => lines.push({ level: 'warn', message }),
      error: (message) => lines.push({ level: 'error', message }),
    },
  };
}

interface CapturedCall {
  url: string;
  method: string;
  authorization: string | null;
  contentType: string | null;
  body: Record<string, unknown>;
}

function fakeClock(start = 1_700_000_000_000): { now: () => number; advance: (ms: number) => void } {
  let time = start;
  return { now: () => time, advance: (ms) => { time += ms; } };
}

function fakeFetch(answer: (call: CapturedCall) => Promise<Response> | Response): { calls: CapturedCall[]; fetchImpl: typeof fetch } {
  const calls: CapturedCall[] = [];
  const fetchImpl: typeof fetch = async (input, init) => {
    const url = String(input);
    const headers = new Headers(init?.headers);
    const call: CapturedCall = {
      url,
      method: init?.method ?? 'GET',
      authorization: headers.get('authorization'),
      contentType: headers.get('content-type'),
      body: JSON.parse(String(init?.body ?? '{}')) as Record<string, unknown>,
    };
    calls.push(call);
    return answer(call);
  };
  return { calls, fetchImpl };
}

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
}

describe('env config', () => {
  it('requires the exact name BRAIN_TOKEN and never reads another spelling', () => {
    assert.equal(BRAIN_TOKEN_NAME, 'BRAIN_TOKEN');
    const found = brainConfigFromEnv({ BRAIN_TOKEN: `  ${TOKEN}  ` });
    assert.equal(found.enabled, true);
    if (!found.enabled) return;
    assert.equal(found.config.token, TOKEN);
    assert.equal(found.config.url, DEFAULT_BRAIN_URL);
    assert.equal(found.config.heartbeatMs, DEFAULT_BRAIN_HEARTBEAT_MS);

    for (const env of [{}, { BRAIN_TOKEN: '' }, { BRAIN_TOKEN: '   ' }, { BRAIN_API_TOKEN: TOKEN }, { brain_token: TOKEN }]) {
      assert.equal(brainConfigFromEnv(env).enabled, false);
    }
  });

  it('accepts a loopback or https BRAIN_URL, strips trailing slashes, and refuses an unsafe URL', () => {
    const local = brainConfigFromEnv({ BRAIN_TOKEN: TOKEN, BRAIN_URL: 'http://127.0.0.1:8787///' });
    assert.equal(local.enabled, true);
    if (local.enabled) assert.equal(local.config.url, 'http://127.0.0.1:8787');
    const remote = brainConfigFromEnv({ BRAIN_TOKEN: TOKEN, BRAIN_URL: 'https://brain.example.workers.dev/' });
    assert.equal(remote.enabled, true);
    if (remote.enabled) assert.equal(remote.config.url, 'https://brain.example.workers.dev');
    for (const url of ['http://brain.example.workers.dev', 'ftp://brain.example', 'not-a-url', 'https://user:pass@brain.example']) {
      assert.equal(brainConfigFromEnv({ BRAIN_TOKEN: TOKEN, BRAIN_URL: url }).enabled, false, url);
    }
  });

  it('bounds BRAIN_HEARTBEAT_MS and falls back on a bad value', () => {
    const low = brainConfigFromEnv({ BRAIN_TOKEN: TOKEN, BRAIN_HEARTBEAT_MS: '1' });
    assert.equal(low.enabled, true);
    if (low.enabled) assert.equal(low.config.heartbeatMs, MIN_BRAIN_HEARTBEAT_MS);
    const high = brainConfigFromEnv({ BRAIN_TOKEN: TOKEN, BRAIN_HEARTBEAT_MS: '99999999' });
    if (high.enabled) assert.equal(high.config.heartbeatMs, MAX_BRAIN_HEARTBEAT_MS);
    const bad = brainConfigFromEnv({ BRAIN_TOKEN: TOKEN, BRAIN_HEARTBEAT_MS: 'soon' });
    if (bad.enabled) assert.equal(bad.config.heartbeatMs, DEFAULT_BRAIN_HEARTBEAT_MS);
  });

  it('is off with no token, warns only when half-configured, and prints no token on start', () => {
    const quiet = fakeLog();
    const off = brainHeartbeatFromEnv({ version: '1.0.0', chainId: 1, dryRun: true, log: quiet.log }, {});
    assert.equal(off.status().enabled, false);
    assert.equal(quiet.lines.length, 0);

    const half = fakeLog();
    const halfOff = brainHeartbeatFromEnv({ version: '1.0.0', chainId: 1, dryRun: true, log: half.log }, { BRAIN_URL: 'https://brain.example' });
    assert.equal(halfOff.status().enabled, false);
    assert.ok(half.lines.some((line) => line.level === 'warn' && line.message.includes('BRAIN_TOKEN')));

    const on = fakeLog();
    const enabled = brainHeartbeatFromEnv({ version: '1.0.0', chainId: 1, dryRun: true, log: on.log }, { BRAIN_TOKEN: TOKEN });
    assert.equal(enabled.status().enabled, true);
    assert.equal(on.lines.length, 1);
    assert.equal(on.lines[0]?.message.includes(TOKEN), false);
    assert.equal(on.lines[0]?.message.includes('https://honeycomb-cloud-brain.chronos707.workers.dev'), true);
  });
});

describe('publisher', () => {
  it('POSTs one authenticated heartbeat with the keeper state and no token in the URL', async () => {
    const config = brainConfigFromEnv({ BRAIN_TOKEN: TOKEN, BRAIN_URL: 'https://brain.example' });
    if (!config.enabled) throw new Error('fixture must be enabled');
    const clock = fakeClock();
    const server = fakeFetch(() => json({ ok: true, status: 'written' }));
    const { log } = fakeLog();
    const brain = createBrainHeartbeat({ config: config.config, version: '1.2.3', chainId: 1, dryRun: true, log, fetchImpl: server.fetchImpl, now: clock.now });
    brain.beat({ pass: 7, uptimeS: 42 });
    await brain.flush();

    assert.equal(server.calls.length, 1);
    const call = server.calls[0];
    assert.equal(call?.url, 'https://brain.example/_heartbeat');
    assert.equal(call?.method, 'POST');
    assert.equal(call?.authorization, `Bearer ${TOKEN}`);
    assert.equal(call?.contentType, 'application/json');
    assert.equal(call?.url.includes(TOKEN), false);
    assert.deepEqual(call?.body, {
      at: new Date(1_700_000_000_000).toISOString(),
      state: { pass: 7, version: '1.2.3', chainId: 1, dryRun: true, uptimeS: 42 },
    });
    assert.equal(brain.status().sent, 1);
    assert.equal(brain.status().failed, 0);
    assert.equal(brain.status().lastError, null);
  });

  it('throttles beats to BRAIN_HEARTBEAT_MS and sends the newest facts after the interval', async () => {
    const config = brainConfigFromEnv({ BRAIN_TOKEN: TOKEN, BRAIN_URL: 'https://brain.example', BRAIN_HEARTBEAT_MS: '60000' });
    if (!config.enabled) throw new Error('fixture must be enabled');
    const clock = fakeClock();
    const server = fakeFetch(() => json({ ok: true, status: 'written' }));
    const brain = createBrainHeartbeat({ config: config.config, version: '1.2.3', chainId: 1, dryRun: false, log: fakeLog().log, fetchImpl: server.fetchImpl, now: clock.now });

    brain.beat({ pass: 1, uptimeS: 1 });
    await brain.flush();
    clock.advance(30_000);
    brain.beat({ pass: 2, uptimeS: 31 });
    await brain.flush();
    assert.equal(server.calls.length, 1);

    clock.advance(30_000);
    brain.beat({ pass: 3, uptimeS: 61 });
    await brain.flush();
    assert.equal(server.calls.length, 2);
    assert.equal((server.calls[1]?.body.state as { pass: number }).pass, 3);
    assert.equal(brain.status().sent, 2);
    assert.equal(brain.status().beats, 3);
  });

  it('coalesces beats while a send is in flight without dropping the newest state', async () => {
    const config = brainConfigFromEnv({ BRAIN_TOKEN: TOKEN, BRAIN_URL: 'https://brain.example', BRAIN_HEARTBEAT_MS: '60000' });
    if (!config.enabled) throw new Error('fixture must be enabled');
    const clock = fakeClock();
    let release: (() => void) | undefined;
    const calls: CapturedCall[] = [];
    const fetchImpl: typeof fetch = async (input, init) => {
      const headers = new Headers(init?.headers);
      calls.push({
        url: String(input),
        method: init?.method ?? 'GET',
        authorization: headers.get('authorization'),
        contentType: headers.get('content-type'),
        body: JSON.parse(String(init?.body ?? '{}')) as Record<string, unknown>,
      });
      await new Promise<void>((resolve) => { release = resolve; });
      return json({ ok: true, status: 'written' });
    };
    const brain = createBrainHeartbeat({ config: config.config, version: '1.2.3', chainId: 1, dryRun: true, log: fakeLog().log, fetchImpl, now: clock.now });

    brain.beat({ pass: 1, uptimeS: 1 });
    for (let i = 0; i < 20 && calls.length < 1; i += 1) await new Promise<void>((resolve) => setImmediate(resolve));
    clock.advance(60_000);
    brain.beat({ pass: 2, uptimeS: 61 });
    brain.beat({ pass: 3, uptimeS: 62 });
    release?.();
    await brain.flush();
    assert.equal(calls.length, 2);
    assert.equal((calls[1]?.body.state as { pass: number }).pass, 3);
  });

  it('treats a non-2xx answer as a counted failure and never throws', async () => {
    const config = brainConfigFromEnv({ BRAIN_TOKEN: TOKEN, BRAIN_URL: 'https://brain.example' });
    if (!config.enabled) throw new Error('fixture must be enabled');
    const clock = fakeClock();
    const server = fakeFetch(() => json({ error: 'AUTH_REFUSED', message: `bad token ${TOKEN}` }, 401));
    const log = fakeLog();
    const brain = createBrainHeartbeat({ config: config.config, version: '1.2.3', chainId: 1, dryRun: true, log: log.log, fetchImpl: server.fetchImpl, now: clock.now });
    brain.beat({ pass: 1, uptimeS: 1 });
    await brain.flush();
    const status = brain.status();
    assert.equal(status.sent, 0);
    assert.equal(status.failed, 1);
    assert.match(status.lastError ?? '', /HTTP 401/);
    assert.equal((status.lastError ?? '').includes(TOKEN), false);
    assert.ok(log.lines.some((line) => line.level === 'warn' && line.message.includes('HTTP 401')));
    assert.ok(log.lines.every((line) => line.message.includes(TOKEN) === false));
  });

  it('counts a transport error and retries at the next interval, then logs recovery', async () => {
    const config = brainConfigFromEnv({ BRAIN_TOKEN: TOKEN, BRAIN_URL: 'https://brain.example', BRAIN_HEARTBEAT_MS: '60000' });
    if (!config.enabled) throw new Error('fixture must be enabled');
    const clock = fakeClock();
    let calls = 0;
    const fetchImpl: typeof fetch = async () => {
      calls += 1;
      if (calls === 1) throw new Error(`connect failed for ${TOKEN}`);
      return json({ ok: true, status: 'written' });
    };
    const log = fakeLog();
    const brain = createBrainHeartbeat({ config: config.config, version: '1.2.3', chainId: 1, dryRun: true, log: log.log, fetchImpl, now: clock.now });

    brain.beat({ pass: 1, uptimeS: 1 });
    await brain.flush();
    assert.equal(brain.status().failed, 1);
    clock.advance(10_000);
    brain.beat({ pass: 2, uptimeS: 11 });
    await brain.flush();
    assert.equal(calls, 1, 'a failed attempt is retried only at the next heartbeat interval');

    clock.advance(50_000);
    brain.beat({ pass: 3, uptimeS: 61 });
    await brain.flush();
    assert.equal(calls, 2);
    assert.equal(brain.status().sent, 1);
    assert.equal(brain.status().lastError, null);
    assert.ok(log.lines.some((line) => line.level === 'info' && line.message.includes('restored')));
    assert.ok(log.lines.every((line) => line.message.includes(TOKEN) === false));
  });

  it('the disabled publisher makes no request and reports why', async () => {
    let called = false;
    const fetchImpl: typeof fetch = async () => { called = true; return json({ ok: true }); };
    const quiet = fakeLog();
    const off = brainHeartbeatFromEnv({ version: '1', chainId: 1, dryRun: true, log: quiet.log, fetchImpl }, {});
    off.beat({ pass: 1, uptimeS: 1 });
    await off.flush();
    assert.equal(called, false);
    assert.equal(off.status().enabled, false);
    assert.equal(off.status().reason, 'BRAIN_TOKEN is not set');
  });

  it('the source has no signing or sending money path and no token in a URL', () => {
    const source = readFileSync('src/brain-heartbeat.ts', 'utf8');
    assert.doesNotMatch(source, /sendTransaction|writeContract|signTransaction|eth_sendRawTransaction|privateKey/);
    assert.doesNotMatch(source, /\?[^\n]*(token|key)=/i);
  });
});
