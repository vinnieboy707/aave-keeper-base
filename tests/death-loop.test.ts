// PURPOSE: Test file that checks death loop.test for aave-keeper-base.
import test from 'node:test';
import assert from 'node:assert/strict';
import { RpcBudgetError, RpcDeathLoopError, RpcHostRouter, WsHostPool } from '../src/chain.js';
import {
  DEFAULT_DEATH_LOOP_POLICY,
  detectActionLoop,
  pruneLoopHistory,
  type LoopEvent,
} from '../src/death-loop.js';
import { nextRpcHost } from '../src/keeper-repair.js';
import { decide, type RepairObservation } from '../src/self-repair.js';

const NOW = 1_800_000_000_000;

function event(overrides: Partial<LoopEvent>): LoopEvent {
  return { at: NOW, key: 'restart_keeper', signature: 'dead-pid:1:pass:1', ...overrides };
}

test('three prior restarts and a fourth attempt are a restart_storm death loop', () => {
  const history = [event({ at: NOW - 3000 }), event({ at: NOW - 2000 }), event({ at: NOW - 1000 })];
  const verdict = detectActionLoop(history, event({}));
  assert.equal(verdict.detected, true);
  assert.equal(verdict.code, 'restart_storm');
  assert.equal(verdict.evidence.eventsInWindow, 4);

  const below = detectActionLoop(history.slice(0, 2), event({ signature: 'a-new-state' }));
  assert.equal(below.detected, false);
});

test('the same failure signature repeated with no state change is detected separately', () => {
  const policy = { ...DEFAULT_DEATH_LOOP_POLICY, maxEvents: 10 };
  const history = [
    event({ at: NOW - 2000, signature: 'same' }),
    event({ at: NOW - 1000, signature: 'same' }),
  ];
  const verdict = detectActionLoop(history, event({ signature: 'same' }), policy);
  assert.equal(verdict.detected, true);
  assert.equal(verdict.code, 'same_failure_no_change');
  const changed = detectActionLoop(history, event({ signature: 'different' }), policy);
  assert.equal(changed.detected, false);
});

test('a fallback that bounces back to a failed host is detected', () => {
  const history = [
    event({ at: NOW - 300, key: 'switch_rpc', signature: 'host-failed:a', from: 'a', to: 'b' }),
    event({ at: NOW - 200, key: 'switch_rpc', signature: 'host-failed:b', from: 'b', to: 'a' }),
    event({ at: NOW - 100, key: 'switch_rpc', signature: 'host-failed:a', from: 'a', to: 'b' }),
  ];
  const verdict = detectActionLoop(
    history,
    event({ key: 'switch_rpc', signature: 'host-failed:a', from: 'a', to: 'b' }),
  );
  assert.equal(verdict.detected, true);
  assert.equal(verdict.code, 'fallback_bounce');
  const straight = detectActionLoop(
    [history[0] as LoopEvent],
    event({ key: 'switch_rpc', signature: 'host-failed:b', from: 'b', to: 'c' }),
  );
  assert.equal(straight.detected, false);
});

test('old loop history is pruned and never counts in a later window', () => {
  const old = [event({ at: NOW - 10_000_000 }), event({ at: NOW - 9_000_000 })];
  assert.equal(pruneLoopHistory(old, NOW, 60_000).length, 0);
  const verdict = detectActionLoop(old, event({}), { maxEvents: 2, windowMs: 60_000, maxSameSignature: 10 });
  assert.equal(verdict.detected, false);
});

function observation(overrides: Partial<RepairObservation> = {}): RepairObservation {
  return {
    now: NOW,
    heartbeat: { pid: 4242, at: NOW - 200_000, pass: 7 },
    keeperAlive: false,
    supervisor: { kind: 'systemd', name: 'aave-keeper.service' },
    lastFired: {},
    rpc: {
      current: 'base.drpc.org',
      order: ['base.drpc.org', 'gateway.tenderly.co'],
      consecutiveFailures: 0,
      hosts: [
        { name: 'base.drpc.org', lastResult: 'ok' },
        { name: 'gateway.tenderly.co', lastResult: 'untried' },
      ],
    },
    swaps: { paused: false, failures: 0, windowMs: 900_000 },
    alerts: [{ channel: 'ntfy', configured: true, health: 'ok', consecutiveFailures: 0 }],
    logs: [{ path: 'logs/keeper.log', bytes: 1024, kind: 'plain' }],
    ...overrides,
  };
}

test('self-repair refuses a restart death loop and a fallback bounce instead of acting', () => {
  const dead = observation({
    loopHistory: [
      event({ at: NOW - 3_000_000 }),
      event({ at: NOW - 2_000_000 }),
      event({ at: NOW - 1_000_000 }),
    ],
  });
  const restart = decide(dead).find((decision) => decision.rule === 'restart_keeper');
  assert.equal(restart?.verdict, 'refused');
  assert.equal(restart?.code, 'death_loop');
  assert.equal(restart?.action, undefined);

  const bounce = observation({
    keeperAlive: true,
    heartbeat: { pid: 4242, at: NOW - 1_000, pass: 7 },
    rpc: {
      current: 'base.drpc.org',
      order: ['base.drpc.org', 'gateway.tenderly.co'],
      consecutiveFailures: 2,
      hosts: [
        { name: 'base.drpc.org', lastResult: 'failed' },
        { name: 'gateway.tenderly.co', lastResult: 'untried' },
      ],
    },
    loopHistory: [
      event({ at: NOW - 300, key: 'switch_rpc', signature: 'host-failed:base.drpc.org', from: 'base.drpc.org', to: 'gateway.tenderly.co' }),
      event({ at: NOW - 200, key: 'switch_rpc', signature: 'host-failed:gateway.tenderly.co', from: 'gateway.tenderly.co', to: 'base.drpc.org' }),
      event({ at: NOW - 100, key: 'switch_rpc', signature: 'host-failed:base.drpc.org', from: 'base.drpc.org', to: 'gateway.tenderly.co' }),
    ],
  });
  const switched = decide(bounce).find((decision) => decision.rule === 'switch_rpc');
  assert.equal(switched?.verdict, 'refused');
  assert.equal(switched?.code, 'fallback_bounce');
  assert.equal(switched?.action, undefined);

  const healthy = observation({ keeperAlive: true, heartbeat: { pid: 4242, at: NOW - 1_000, pass: 7 } });
  const none = decide(healthy).find((decision) => decision.rule === 'restart_keeper');
  assert.equal(none?.code, 'heartbeat_fresh');
});

test('the RPC selector follows the chain pool order, not the Base default', () => {
  assert.equal(
    nextRpcHost('base.drpc.org', 2),
    'gateway.tenderly.co',
    'the default order stays the Base order',
  );
  assert.equal(
    nextRpcHost('eth.drpc.org', 2, 'https://eth.drpc.org,https://rpc.flashbots.net'),
    'rpc.flashbots.net',
    'a chain-specific pool order must select that chain next host',
  );
  assert.equal(
    nextRpcHost('https://eth.drpc.org', 1, 'https://eth.drpc.org,https://rpc.flashbots.net'),
    'eth.drpc.org',
    'below two failures the current host stays',
  );
});

test('RpcHostRouter stops with a named death loop when the fallback repeats the same host pair', async () => {
  const logs: string[] = [];
  let now = NOW;
  const failing = {
    request: async (): Promise<unknown> => {
      throw new Error('HTTP 429 rate-limited');
    },
  };
  const router = new RpcHostRouter({
    hosts: [
      { url: 'https://a.example', kind: 'http', transport: failing },
      { url: 'https://b.example', kind: 'http', transport: failing },
    ],
    now: () => now,
    sleep: async () => undefined,
    log: (level, line) => {
      logs.push(`${level}:${line}`);
    },
    baseCooldownMs: 0,
    maxCooldownMs: 0,
    budgets: {
      'a.example': { steadyPerSec: 10, burst: 10, margin: 0 },
      'b.example': { steadyPerSec: 10, burst: 10, margin: 0 },
    },
    deathLoop: { maxBounces: 3, windowMs: 60_000, maxEvents: 10, maxSameSignature: 10 },
  });
  for (let call = 0; call < 2; call += 1) {
    await assert.rejects(
      router.request({ method: 'eth_blockNumber' }),
      (err: unknown) => err instanceof RpcBudgetError && !(err instanceof RpcDeathLoopError),
    );
    now += 1000;
  }
  await assert.rejects(
    router.request({ method: 'eth_blockNumber' }),
    (err: unknown) =>
      err instanceof RpcDeathLoopError &&
      err.code === 'fallback_bounce' &&
      /death loop/i.test(err.message),
  );
  assert.ok(logs.some((line) => line.startsWith('error:') && /death loop/i.test(line)));
});

test('WsHostPool detects same-host failure and fallback bounce death loops', () => {
  let now = NOW;
  const repeated = new WsHostPool({
    urls: ['https://a.example', 'https://b.example'],
    now: () => now,
    baseCooldownMs: 1000,
    maxCooldownMs: 60_000,
    closeThreshold: 10,
    maxSameFailure: 3,
    log: () => undefined,
  });
  assert.equal(repeated.fail('https://a.example', 'socket closed').deathLoop, undefined);
  now += 1000;
  assert.equal(repeated.fail('https://a.example', 'socket closed').deathLoop, undefined);
  now += 1000;
  const third = repeated.fail('https://a.example', 'socket closed');
  assert.equal(third.deathLoop?.code, 'same_failure_no_change');
  assert.equal(repeated.loopStopped, true);
  assert.equal(repeated.current(), undefined);
  assert.equal(repeated.allCooling(), true);

  let bounceNow = NOW;
  const bouncing = new WsHostPool({
    urls: ['https://a.example', 'https://b.example'],
    now: () => bounceNow,
    baseCooldownMs: 1000,
    maxCooldownMs: 60_000,
    closeThreshold: 10,
    maxSameFailure: 10,
    maxBounces: 2,
    log: () => undefined,
  });
  assert.equal(bouncing.fail('https://a.example', 'close').deathLoop, undefined);
  bounceNow += 1000;
  assert.equal(bouncing.fail('https://b.example', 'close').deathLoop, undefined);
  bounceNow += 1000;
  assert.equal(bouncing.fail('https://a.example', 'close').deathLoop, undefined);
  bounceNow += 1000;
  const bounced = bouncing.fail('https://b.example', 'close');
  assert.equal(bounced.deathLoop?.code, 'fallback_bounce');
  assert.equal(bouncing.loopStopped, true);

  bouncing.success('https://b.example');
  assert.equal(bouncing.loopStopped, false, 'a real frame clears the loop stop');
});
