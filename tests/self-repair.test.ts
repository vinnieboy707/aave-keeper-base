/**
 * Self-repair: one test per rule for the action firing, and one per reason it
 * must not.
 *
 * Every case is offline and pure: an observation is a value, so the tests assert
 * the exact code and the numbers behind it. The last tests pin the two structural
 * claims — an empty observation fires nothing, and the module has no surface that
 * can sign, send or change a contract value — plus the heartbeat file the rules
 * read.
 */
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import * as repair from '../src/self-repair.js';
import {
  DEFAULT_REPAIR_CONFIG,
  REPAIR_RULES,
  decide,
  repairConfigFromEnv,
  summarise,
  type RepairDecision,
  type RepairObservation,
  type RepairRuleId,
} from '../src/self-repair.js';
import { heartbeatAgeMs, readHeartbeat, writeHeartbeat } from '../src/heartbeat.js';
import { perform } from '../scripts/repair.js';

const NOW = 1_700_000_000_000;

/**
 * An observation where nothing is wrong: a young heartbeat, a live pid, one
 * healthy host, no failures, a healthy channel, a small log. Every rule refuses
 * on this, which is the baseline the fire cases move one field away from.
 */
function observation(overrides: Partial<RepairObservation> = {}): RepairObservation {
  return {
    now: NOW,
    heartbeat: { pid: 4242, at: NOW - 1_000, pass: 7 },
    keeperAlive: true,
    supervisor: { kind: 'systemd', name: 'aave-keeper.service' },
    lastFired: {},
    rpc: {
      current: 'base.drpc.org',
      order: ['base.drpc.org', 'base-rpc.publicnode.com'],
      consecutiveFailures: 0,
      hosts: [
        { name: 'base.drpc.org', lastResult: 'ok' },
        { name: 'base-rpc.publicnode.com', lastResult: 'untried' },
      ],
    },
    swaps: { paused: false, failures: 0, windowMs: 900_000 },
    alerts: [{ channel: 'telegram', configured: true, health: 'ok', consecutiveFailures: 0 }],
    logs: [{ path: 'logs/keeper.log', bytes: 1024, kind: 'plain' }],
    ...overrides,
  };
}

/** The dead-keeper snapshot: the restart rule's trip condition, nothing else. */
function deadKeeper(overrides: Partial<RepairObservation> = {}): RepairObservation {
  return observation({ heartbeat: { pid: 4242, at: NOW - 200_000, pass: 7 }, keeperAlive: false, ...overrides });
}

function one(decisions: readonly RepairDecision[], rule: RepairRuleId): RepairDecision {
  const found = decisions.find((decision) => decision.rule === rule);
  if (found === undefined) throw new Error(`no decision for ${rule}`);
  return found;
}

test('restart fires on a stale heartbeat and a dead pid', () => {
  const decision = one(decide(deadKeeper()), 'restart_keeper');
  assert.equal(decision.verdict, 'fire');
  assert.equal(decision.code, 'stale_heartbeat');
  assert.equal(decision.evidence.ageMs, 200_000);
  assert.equal(decision.action?.kind, 'restart');
  assert.equal(decision.action?.target, 'aave-keeper.service');
  assert.equal(decision.action?.detail.supervisor, 'systemd');
  assert.equal(decision.evidence.supervisor, 'systemd:aave-keeper.service');
});

test('restart names a PM2 app on a phone', () => {
  const decision = one(
    decide(deadKeeper({ supervisor: { kind: 'pm2', name: 'keeper' } })),
    'restart_keeper',
  );
  assert.equal(decision.verdict, 'fire');
  assert.equal(decision.action?.target, 'keeper');
  assert.equal(decision.action?.detail.supervisor, 'pm2');
  assert.match(decision.message, /pm2/);
});

test('restart refuses a fresh heartbeat', () => {
  const decision = one(decide(observation({ keeperAlive: false })), 'restart_keeper');
  assert.equal(decision.verdict, 'refused');
  assert.equal(decision.code, 'heartbeat_fresh');
  assert.equal(decision.action, undefined);
});

test('restart refuses a live pid with a stale heartbeat', () => {
  const decision = one(decide(deadKeeper({ keeperAlive: true })), 'restart_keeper');
  assert.equal(decision.code, 'keeper_alive');
  assert.equal(decision.evidence.alive, true);
});

test('restart refuses while a money event is inside the quiet window', () => {
  const decision = one(decide(deadKeeper({ lastMoneyEventAt: NOW - 1_000 })), 'restart_keeper');
  assert.equal(decision.code, 'money_in_flight');
  assert.equal(decision.evidence.lastMoneyEventAt, NOW - 1_000);
});

test('restart refuses without a supervisor unit', () => {
  const decision = one(decide(deadKeeper({ supervisor: undefined })), 'restart_keeper');
  assert.equal(decision.code, 'no_supervisor');
});

test('restart refuses with no heartbeat at all', () => {
  const decision = one(decide(deadKeeper({ heartbeat: undefined })), 'restart_keeper');
  assert.equal(decision.code, 'no_measurement');
  assert.equal(decision.evidence.heartbeat, 'absent');
});

test('restart refuses inside the cooldown', () => {
  const decision = one(decide(deadKeeper({ lastFired: { restart_keeper: NOW - 1_000 } })), 'restart_keeper');
  assert.equal(decision.code, 'restart_cooldown');
  assert.equal(decision.evidence.cooldownLeftMs, 899_000);
});

test('switch fires after the measured failure streak', () => {
  const decision = one(
    decide(
      observation({
        rpc: {
          current: 'base.drpc.org',
          order: ['base.drpc.org', 'base-mainnet.gateway.tatum.io'],
          consecutiveFailures: 3,
          hosts: [
            { name: 'base.drpc.org', lastResult: 'failed' },
            { name: 'base-mainnet.gateway.tatum.io', lastResult: 'untried' },
          ],
        },
      }),
    ),
    'switch_rpc',
  );
  assert.equal(decision.verdict, 'fire');
  assert.equal(decision.code, 'host_failures');
  assert.equal(decision.action?.kind, 'switch-rpc');
  assert.equal(decision.action?.target, 'base-mainnet.gateway.tatum.io');
});

test('switch moves the keeper off the failed host after two failures', () => {
  const decision = one(
    decide(
      observation({
        rpc: {
          current: 'base.drpc.org',
          order: ['base.drpc.org', 'base-rpc.publicnode.com'],
          consecutiveFailures: 2,
          hosts: [
            { name: 'base.drpc.org', lastResult: 'failed' },
            { name: 'base-rpc.publicnode.com', lastResult: 'untried' },
          ],
        },
      }),
    ),
    'switch_rpc',
  );
  assert.equal(decision.verdict, 'fire');
  assert.equal(decision.code, 'host_failures');
  assert.notEqual(decision.action?.target, 'base.drpc.org', 'the keeper must not keep the failed host');
  assert.equal(decision.action?.target, 'base-mainnet.gateway.tatum.io');
});

test('switch refuses below the failure threshold', () => {
  const decision = one(
    decide(
      observation({
        rpc: {
          current: 'base.drpc.org',
          order: ['base.drpc.org', 'base-rpc.publicnode.com'],
          consecutiveFailures: 1,
          hosts: [
            { name: 'base.drpc.org', lastResult: 'failed' },
            { name: 'base-rpc.publicnode.com', lastResult: 'untried' },
          ],
        },
      }),
    ),
    'switch_rpc',
  );
  assert.equal(decision.code, 'failures_below_threshold');
  assert.equal(decision.action, undefined);
});

test('switch refuses a next host that is measured down', () => {
  const decision = one(
    decide(
      observation({
        rpc: {
          current: 'base.drpc.org',
          order: ['base.drpc.org', 'base-mainnet.gateway.tatum.io'],
          consecutiveFailures: 5,
          hosts: [
            { name: 'base.drpc.org', lastResult: 'failed' },
            { name: 'base-mainnet.gateway.tatum.io', lastResult: 'failed' },
          ],
        },
      }),
    ),
    'switch_rpc',
  );
  assert.equal(decision.code, 'next_host_down');
  assert.equal(decision.evidence.next, 'base-mainnet.gateway.tatum.io');
});

test('switch refuses when the current host is the last one', () => {
  const decision = one(
    decide(
      observation({
        rpc: {
          current: 'base.daybreak-rpc.network',
          order: ['base.daybreak-rpc.network'],
          consecutiveFailures: 9,
          hosts: [{ name: 'base.daybreak-rpc.network', lastResult: 'failed' }],
        },
      }),
    ),
    'switch_rpc',
  );
  assert.equal(decision.code, 'no_next_host');
});

test('switch refuses while a send is in flight', () => {
  const decision = one(
    decide(
      observation({
        lastMoneyEventAt: NOW - 500,
        rpc: {
          current: 'base.drpc.org',
          order: ['base.drpc.org', 'base-rpc.publicnode.com'],
          consecutiveFailures: 4,
          hosts: [
            { name: 'base.drpc.org', lastResult: 'failed' },
            { name: 'base-rpc.publicnode.com', lastResult: 'untried' },
          ],
        },
      }),
    ),
    'switch_rpc',
  );
  assert.equal(decision.code, 'money_in_flight');
});

test('pause fires on a route failure streak inside the window', () => {
  const decision = one(
    decide(observation({ swaps: { paused: false, failures: 2, windowMs: 900_000, lastFailureAt: NOW - 1_000 } })),
    'pause_swaps',
  );
  assert.equal(decision.verdict, 'fire');
  assert.equal(decision.code, 'route_failure_streak');
  assert.equal(decision.action?.kind, 'pause-swaps');
  assert.equal(decision.action?.target, 'local', 'the pause is local; the chain pause is not reachable from here');
});

test('pause refuses when swaps are already paused', () => {
  const decision = one(
    decide(observation({ swaps: { paused: true, failures: 5, windowMs: 900_000, lastFailureAt: NOW - 1_000 } })),
    'pause_swaps',
  );
  assert.equal(decision.code, 'already_paused');
});

test('pause refuses evidence older than the window', () => {
  const decision = one(
    decide(observation({ swaps: { paused: false, failures: 2, windowMs: 900_000, lastFailureAt: NOW - 2_000_000 } })),
    'pause_swaps',
  );
  assert.equal(decision.code, 'evidence_stale');
  assert.equal(decision.evidence.sinceLastMs, 2_000_000);
});

test('pause refuses below the failure threshold and while a send is in flight', () => {
  const below = one(
    decide(observation({ swaps: { paused: false, failures: 1, windowMs: 900_000, lastFailureAt: NOW - 1_000 } })),
    'pause_swaps',
  );
  assert.equal(below.code, 'failures_below_threshold');

  const inFlight = one(
    decide(
      observation({
        lastMoneyEventAt: NOW - 100,
        swaps: { paused: false, failures: 3, windowMs: 900_000, lastFailureAt: NOW - 1_000 },
      }),
    ),
    'pause_swaps',
  );
  assert.equal(inFlight.code, 'money_in_flight');
});

test('resend fires on a dead validated channel', () => {
  const decision = one(
    decide(observation({ alerts: [{ channel: 'telegram', configured: true, health: 'dead', consecutiveFailures: 2 }] })),
    'resend_alert',
  );
  assert.equal(decision.verdict, 'fire');
  assert.equal(decision.code, 'channel_dead');
  assert.equal(decision.action?.kind, 'resend-alert');
  assert.equal(decision.action?.target, 'telegram');
});

test('the repair flow retries a dead alert channel and does not skip the resend', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'repair-resend-flow-'));
  try {
    let calls = 0;
    const decision = one(
      decide(
        observation({
          alerts: [{ channel: 'ntfy', configured: true, health: 'dead', consecutiveFailures: 2 }],
        }),
      ),
      'resend_alert',
    );
    assert.equal(decision.verdict, 'fire');
    assert.equal(decision.action?.kind, 'resend-alert');
    const performed = await perform(decision, DEFAULT_REPAIR_CONFIG, {
      sendAlert: async () => {
        calls += 1;
        if (calls === 1) throw new Error('temporary alert outage');
      },
      alertConfig: () => ({ ntfyUrl: 'https://ntfy.invalid', ntfyTopic: 'test-topic' }),
      logFile: join(dir, 'keeper.log'),
    });
    assert.equal(calls, 2, 'the repair flow must retry the dead alert channel once');
    assert.equal(performed.done, true);
    assert.match(performed.note, /resent on ntfy/);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('repair restarts a keeper in the mode saved in state/keeper-mode', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'repair-restart-mode-'));
  try {
    mkdirSync(join(dir, 'state'), { recursive: true });
    const modeFile = join(dir, 'state', 'keeper-mode');
    const decision = one(
      decide(deadKeeper({ supervisor: { kind: 'pm2', name: 'keeper' } })),
      'restart_keeper',
    );
    assert.equal(decision.verdict, 'fire');
    assert.equal(decision.action?.kind, 'restart');
    for (const [mode, expected] of [['live', 'live'], ['dry', 'start']] as const) {
      writeFileSync(modeFile, `${mode}\n`);
      const calls: { command: string; args: readonly string[] }[] = [];
      const performed = await perform(decision, DEFAULT_REPAIR_CONFIG, {
        modeFile,
        runCommand: (command, args) => {
          calls.push({ command, args });
          return { status: 0, stderr: '' };
        },
      });
      assert.equal(performed.done, true);
      assert.deepEqual(
        calls,
        [{ command: 'keeper', args: [expected] }],
        `repair must use keeper ${expected} for the ${mode} marker`,
      );
      assert.match(performed.note, new RegExp(`keeper ${expected}`));
    }
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('resend refuses a healthy channel', () => {
  const decision = one(decide(observation()), 'resend_alert');
  assert.equal(decision.code, 'channel_ok');
});

test('resend refuses a channel no check can validate', () => {
  const decision = one(
    decide(observation({ alerts: [{ channel: 'webhook', configured: true, health: 'unknown', consecutiveFailures: 4 }] })),
    'resend_alert',
  );
  assert.equal(decision.code, 'channel_unvalidated');
  assert.equal(decision.action, undefined);
});

test('resend refuses inside the resend backoff', () => {
  const decision = one(
    decide(
      observation({
        alerts: [
          {
            channel: 'telegram',
            configured: true,
            health: 'dead',
            consecutiveFailures: 6,
            lastAttemptAt: NOW - 1_000,
          },
        ],
      }),
    ),
    'resend_alert',
  );
  assert.equal(decision.code, 'resend_backoff');
});

test('prune fires on a plain log over the cap', () => {
  const decision = one(
    decide(observation({ logs: [{ path: 'logs/keeper.log', bytes: 9 * 1024 * 1024, kind: 'plain' }] })),
    'prune_logs',
  );
  assert.equal(decision.verdict, 'fire');
  assert.equal(decision.code, 'log_over_cap');
  assert.equal(decision.action?.kind, 'prune-log');
  assert.equal(decision.action?.target, 'logs/keeper.log');
  assert.equal(decision.action?.detail.keepBytes, 2 * 1024 * 1024);
});

test('prune refuses the hash-chained audit file', () => {
  const decision = one(
    decide(observation({ logs: [{ path: 'logs/audit.jsonl', bytes: 9 * 1024 * 1024, kind: 'audit-chain' }] })),
    'prune_logs',
  );
  assert.equal(decision.code, 'audit_chain_protected');
  assert.equal(decision.action, undefined);
});

test('prune refuses a log inside the cap and a keep size above it', () => {
  const inside = one(decide(observation()), 'prune_logs');
  assert.equal(inside.code, 'log_within_cap');

  const impossible = decide(
    observation({ logs: [{ path: 'logs/keeper.log', bytes: 9 * 1024 * 1024, kind: 'plain' }] }),
    { ...DEFAULT_REPAIR_CONFIG, logKeepBytes: 9 * 1024 * 1024 },
  );
  assert.equal(one(impossible, 'prune_logs').code, 'cap_below_keep');
});

test('the master and per-rule off switches refuse a true condition', () => {
  const master = one(decide(deadKeeper(), { ...DEFAULT_REPAIR_CONFIG, enabled: false }), 'restart_keeper');
  assert.equal(master.code, 'repair_off');

  const single = one(
    decide(deadKeeper(), { ...DEFAULT_REPAIR_CONFIG, rules: { ...DEFAULT_REPAIR_CONFIG.rules, restart_keeper: false } }),
    'restart_keeper',
  );
  assert.equal(single.code, 'rule_off');
  assert.equal(single.verdict, 'refused');

  // The other four rules are untouched by one rule's switch.
  const others = decide(deadKeeper(), {
    ...DEFAULT_REPAIR_CONFIG,
    rules: { ...DEFAULT_REPAIR_CONFIG.rules, restart_keeper: false },
  });
  assert.equal(one(others, 'switch_rpc').code, 'failures_below_threshold');
});

test('an empty observation fires nothing and names every refusal', () => {
  const decisions = decide({
    now: NOW,
    keeperAlive: false,
    lastFired: {},
    rpc: { current: '', order: [], consecutiveFailures: 0, hosts: [] },
    swaps: { paused: false, failures: 0, windowMs: 0 },
    alerts: [],
    logs: [],
  });
  const counts = summarise(decisions);
  assert.equal(counts.fire, 0);
  assert.ok(counts.refused >= REPAIR_RULES.length);
  for (const decision of decisions) {
    assert.equal(decision.action, undefined);
    assert.ok(Object.keys(decision.evidence).length > 0, `${decision.rule} must carry its measurements`);
    assert.match(decision.code, /^[a-z_]+$/);
  }
  assert.equal(one(decisions, 'restart_keeper').code, 'no_measurement');
  assert.equal(one(decisions, 'switch_rpc').code, 'no_measurement');
});

test('every decision carries evidence and a named code, and only a fire carries an action', () => {
  for (const snapshot of [observation(), deadKeeper()]) {
    for (const decision of decide(snapshot)) {
      assert.ok(Object.keys(decision.evidence).length > 0);
      assert.match(decision.code, /^[a-z_]+$/);
      if (decision.verdict === 'fire') assert.notEqual(decision.action, undefined);
      else assert.equal(decision.action, undefined);
    }
  }
});

test('bank-level self-repair alerts on restart, RPC switch, pause swaps, dead channel, and log prune', () => {
  const allFive = observation({
    heartbeat: { pid: 4242, at: NOW - 200_000, pass: 7 },
    keeperAlive: false,
    rpc: {
      current: 'base.drpc.org',
      order: ['base.drpc.org', 'base-rpc.publicnode.com'],
      consecutiveFailures: 2,
      hosts: [
        { name: 'base.drpc.org', lastResult: 'failed' },
        { name: 'base-rpc.publicnode.com', lastResult: 'untried' },
      ],
    },
    swaps: { paused: false, failures: 2, windowMs: 900_000, lastFailureAt: NOW - 1_000 },
    alerts: [{ channel: 'telegram', configured: true, health: 'dead', consecutiveFailures: 2 }],
    logs: [{ path: 'logs/keeper.log', bytes: 9 * 1024 * 1024, kind: 'plain' }],
  });
  const decisions = decide(allFive);
  const expected: [RepairRuleId, string][] = [
    ['restart_keeper', 'restart'],
    ['switch_rpc', 'switch-rpc'],
    ['pause_swaps', 'pause-swaps'],
    ['resend_alert', 'resend-alert'],
    ['prune_logs', 'prune-log'],
  ];
  const fired = decisions.filter((decision) => decision.verdict === 'fire');
  assert.deepEqual(
    fired.map((decision) => decision.rule).sort(),
    expected.map(([rule]) => rule).sort(),
    'all five self-repair actions must fire and reach the summary alert',
  );
  for (const [rule, kind] of expected) {
    const decision = one(decisions, rule);
    assert.equal(decision.verdict, 'fire');
    assert.equal(decision.action?.kind, kind);
  }

  const script = readFileSync('scripts/repair.ts', 'utf8');
  const firedAt = script.indexOf("const fired = decisions.filter((decision) => decision.verdict === 'fire');");
  const gateAt = script.indexOf('if (EXECUTE && fired.length > 0) {', firedAt);
  const sendAt = script.indexOf('await sendAlert(alertConfigFromEnv(), {', gateAt);
  assert.ok(firedAt >= 0, 'repair must collect every fired decision');
  assert.ok(gateAt > firedAt, 'the summary alert must be gated on a fired decision in execute mode');
  assert.ok(sendAt > gateAt, 'the summary alert must call sendAlert after the fire gate');
  const summary = script.slice(sendAt, script.indexOf('} catch (err) {', sendAt));
  assert.ok(
    summary.includes("message: `self-repair acted: ${fired.map((decision) => decision.rule).join(', ')} (${counts.fire} fired, ${counts.refused} refused)`"),
    'the summary alert must name every fired rule',
  );
  assert.ok(
    summary.includes('meta: { rules: fired.map((decision) => `${decision.rule}:${decision.code}`) }'),
    'the summary alert metadata must carry every fired rule and code',
  );
});

test('the module exports nothing that can sign, send or change a contract value', () => {
  const source = readFileSync(new URL('../src/self-repair.ts', import.meta.url), 'utf8');
  for (const forbidden of [
    'eth_sendRawTransaction',
    'eth_sendTransaction',
    'sendTransaction(',
    'writeContract(',
    'signTransaction(',
    'createWalletClient(',
    'privateKey',
    'setPaused(',
    "from 'viem'",
    'chain.js',
  ]) {
    assert.equal(source.includes(forbidden), false, `src/self-repair.ts must not mention ${forbidden}`);
  }
  // `resendAlertDecisions` is an alert resend, not a transaction send, so the
  // prefix is what matters: an export that starts with a value-moving verb fails.
  for (const name of Object.keys(repair)) {
    assert.equal(
      /^(send|sign|write|transfer|broadcast|approve)|wallet|privatekey/i.test(name),
      false,
      `export ${name} looks like it can move value`,
    );
  }
});

test('the environment switches rules off and reports a misspelled name', () => {
  const { config, problems } = repairConfigFromEnv({
    REPAIR_ENABLED: 'off',
    REPAIR_OFF: 'switch_rpc, restart-keeper',
    REPAIR_RPC_FAILURES: 'lots',
    REPAIR_LOG_CAP_BYTES: '4096',
  });
  assert.equal(config.enabled, false);
  assert.equal(config.rules.switch_rpc, false);
  assert.equal(config.rules.prune_logs, true);
  assert.equal(config.rpcFailures, DEFAULT_REPAIR_CONFIG.rpcFailures);
  assert.equal(config.logCapBytes, 4096);
  assert.equal(problems.length, 2);
  assert.match(problems.join(' '), /restart-keeper/);
  assert.match(problems.join(' '), /REPAIR_RPC_FAILURES/);
});

test('the keeper writes a heartbeat before its first slow sweep', () => {
  const source = readFileSync('src/keeper.ts', 'utf8');
  const beatAt = source.indexOf('beat(0);');
  const sweepAt = source.indexOf('await sweep();');
  assert.ok(beatAt > 0, 'the keeper has a startup heartbeat');
  assert.ok(sweepAt > 0, 'the keeper runs its first sweep');
  assert.ok(beatAt < sweepAt, 'the heartbeat exists while the first sweep runs, so repair has an age to judge');
});

test('a heartbeat is written, read back, and named absent when damaged', () => {
  const dir = mkdtempSync(join(tmpdir(), 'repair-heartbeat-'));
  const file = join(dir, 'state', 'keeper-heartbeat.json');
  assert.equal(readHeartbeat(file), undefined, 'no file is no heartbeat');

  writeHeartbeat(file, { pid: 99, at: NOW, pass: 3, dryRun: true });
  const beat = readHeartbeat(file);
  assert.deepEqual(beat, { pid: 99, at: NOW, pass: 3, dryRun: true });
  if (beat === undefined) return;
  assert.equal(heartbeatAgeMs(beat, NOW + 5_000), 5_000);

  writeFileSync(file, '{"pid":"nope"}\n');
  assert.equal(readHeartbeat(file), undefined, 'a damaged heartbeat is not evidence');
  writeFileSync(file, 'not json');
  assert.equal(readHeartbeat(file), undefined);
});
