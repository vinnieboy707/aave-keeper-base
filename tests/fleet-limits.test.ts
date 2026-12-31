// PURPOSE: Test file that checks fleet limits.test for aave-keeper-base.
/**
 * The fleet-limits check.
 *
 * Pins every cap of the five-agent fleet: 5 agents, 40 messages per rolling
 * hour, 8 per agent per rolling hour, 1 send per rolling minute in rotation
 * 124e55c4, e1d2386b, bd229a74, c0b40c0e, 76c1c65c, 5 chats running, and an
 * immediate queue of at most 2 agents while at least 3 stay on the main queue.
 * Each cap has a test that fails when it is broken. The CLI tests use a fresh
 * state file, a missing state file, a broken state file and a state with 5
 * sends in one minute, and the source guard proves the check is read-only.
 */
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, it } from 'node:test';
import { checkFleetLimits, FLEET_LIMITS } from '../src/fleet-limits.mjs';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const NOW = Date.parse('2026-12-17T18:00:00Z');
const ROTATION = ['124e55c4', 'e1d2386b', 'bd229a74', 'c0b40c0e', '76c1c65c'];

function messages(agent: string, count: number, at: number): { agent: string; at: number }[] {
  return Array.from({ length: count }, () => ({ agent, at }));
}

function runCheck(env: NodeJS.ProcessEnv): Promise<{ status: number | null; output: string }> {
  return new Promise((resolveRun) => {
    const child = spawn(process.execPath, ['scripts/fleet-check.mjs'], { cwd: ROOT, env });
    let stdout = '';
    let stderr = '';
    const timer = setTimeout(() => child.kill('SIGKILL'), 30_000);
    child.stdout.on('data', (chunk: Buffer | string) => {
      stdout += chunk.toString();
    });
    child.stderr.on('data', (chunk: Buffer | string) => {
      stderr += chunk.toString();
    });
    child.on('error', (error) => {
      clearTimeout(timer);
      resolveRun({ status: null, output: `${stdout}${stderr}${error.message}` });
    });
    child.on('close', (status) => {
      clearTimeout(timer);
      resolveRun({ status, output: `${stdout}${stderr}` });
    });
  });
}

describe('fleet limits rules', () => {
  it('passes a fresh state with zero counts', () => {
    const result = checkFleetLimits({}, NOW);
    assert.equal(result.ok, true, result.violations.join('; '));
    assert.deepEqual(result.violations, []);
    assert.deepEqual(result.counts, {
      agents: 0,
      messagesLastHour: 0,
      messagesPerAgent: {},
      maxMessagesForOneAgent: 0,
      sendsLastMinuteMax: 0,
      running: 0,
      immediate: 0,
      main: 0,
    });
    assert.equal(FLEET_LIMITS.maxAgents, 5);
    assert.deepEqual([...FLEET_LIMITS.rotation], ROTATION);
  });

  it('fails when the fleet has more than 5 agents', () => {
    const five = checkFleetLimits({ agents: ROTATION }, NOW);
    assert.equal(five.ok, true, five.violations.join('; '));
    const six = checkFleetLimits({ agents: [...ROTATION, 'extra001'] }, NOW);
    assert.equal(six.ok, false);
    assert.ok(
      six.violations.some((line) => line === 'agents: 6 agents is above the limit 5'),
      six.violations.join('; '),
    );
  });

  it('fails when messages exceed 40 in a rolling hour', () => {
    const forty = [
      ...messages('a1', 8, NOW - 1_000),
      ...messages('a2', 8, NOW - 1_000),
      ...messages('a3', 8, NOW - 1_000),
      ...messages('a4', 8, NOW - 1_000),
      ...messages('a5', 8, NOW - 1_000),
    ];
    const pass = checkFleetLimits({ agents: ROTATION, messages: forty }, NOW);
    assert.equal(pass.ok, true, pass.violations.join('; '));
    assert.equal(pass.counts.messagesLastHour, 40);

    const fortyOne = [...forty, { agent: 'a6', at: NOW - 1_000 }];
    const fail = checkFleetLimits({ agents: ROTATION, messages: fortyOne }, NOW);
    assert.equal(fail.ok, false);
    assert.ok(
      fail.violations.some((line) => line === 'messagesPerHour: 41 messages in the last hour is above the limit 40'),
      fail.violations.join('; '),
    );

    const old = Array.from({ length: 41 }, (_, index) => ({
      agent: `old${index}`,
      at: NOW - FLEET_LIMITS.hourMs - 1,
    }));
    const oldPass = checkFleetLimits({ agents: ROTATION, messages: old }, NOW);
    assert.equal(oldPass.ok, true, oldPass.violations.join('; '));
    assert.equal(oldPass.counts.messagesLastHour, 0);
  });

  it('fails when one agent sends more than 8 messages in a rolling hour', () => {
    const eight = checkFleetLimits({ agents: ROTATION, messages: messages('124e55c4', 8, NOW - 1_000) }, NOW);
    assert.equal(eight.ok, true, eight.violations.join('; '));
    const nine = checkFleetLimits({ agents: ROTATION, messages: messages('124e55c4', 9, NOW - 1_000) }, NOW);
    assert.equal(nine.ok, false);
    assert.ok(
      nine.violations.some(
        (line) => line === 'messagesPerAgent: agent 124e55c4 has 9 messages in the last hour, above the limit 8',
      ),
      nine.violations.join('; '),
    );
  });

  it('fails when 5 sends land in one minute', () => {
    const five = checkFleetLimits(
      {
        agents: ROTATION,
        sends: ROTATION.map((agent, index) => ({ agent, at: NOW - 50_000 + index * 10_000 })),
      },
      NOW,
    );
    assert.equal(five.ok, false);
    assert.ok(
      five.violations.some((line) => line === 'sendsPerMinute: 5 sends in one minute is above the limit 1'),
      five.violations.join('; '),
    );
    assert.equal(five.counts.sendsLastMinuteMax, 5);

    const one = checkFleetLimits({ agents: ROTATION, sends: [{ agent: '124e55c4', at: NOW - 30_000 }] }, NOW);
    assert.equal(one.ok, true, one.violations.join('; '));

    const two = checkFleetLimits(
      {
        agents: ROTATION,
        sends: [
          { agent: '124e55c4', at: NOW - 40_000 },
          { agent: 'e1d2386b', at: NOW - 10_000 },
        ],
      },
      NOW,
    );
    assert.equal(two.ok, false);
    assert.ok(
      two.violations.some((line) => line === 'sendsPerMinute: 2 sends in one minute is above the limit 1'),
      two.violations.join('; '),
    );

    const spaced = checkFleetLimits(
      {
        agents: ROTATION,
        sends: [
          { agent: '124e55c4', at: NOW - 70_000 },
          { agent: 'e1d2386b', at: NOW - 5_000 },
        ],
      },
      NOW,
    );
    assert.equal(spaced.ok, true, spaced.violations.join('; '));
  });

  it('fails when a send is outside the rotation or out of rotation order', () => {
    const stranger = checkFleetLimits({ agents: ROTATION, sends: [{ agent: 'deadbeef', at: NOW - 5_000 }] }, NOW);
    assert.equal(stranger.ok, false);
    assert.ok(
      stranger.violations.some((line) => line === 'sendsPerMinute: send agent deadbeef is not in the rotation'),
      stranger.violations.join('; '),
    );
    const wrongOrder = checkFleetLimits(
      {
        agents: ROTATION,
        sends: [
          { agent: '124e55c4', at: NOW - 120_000 },
          { agent: 'bd229a74', at: NOW - 5_000 },
        ],
      },
      NOW,
    );
    assert.equal(wrongOrder.ok, false);
    assert.ok(
      wrongOrder.violations.some(
        (line) => line === 'sendsPerMinute: send agent bd229a74 is out of rotation order; expected e1d2386b',
      ),
      wrongOrder.violations.join('; '),
    );
  });

  it('fails when more than 5 chats are running', () => {
    const five = checkFleetLimits({ agents: ROTATION, running: 5 }, NOW);
    assert.equal(five.ok, true, five.violations.join('; '));
    const six = checkFleetLimits({ agents: ROTATION, running: 6 }, NOW);
    assert.equal(six.ok, false);
    assert.ok(
      six.violations.some((line) => line === 'running: 6 running chats is above the limit 5'),
      six.violations.join('; '),
    );
  });

  it('fails when the immediate queue is over 2 or main drops under 3', () => {
    const ok = checkFleetLimits({ agents: ROTATION, queues: { immediate: 2, main: 3 } }, NOW);
    assert.equal(ok.ok, true, ok.violations.join('; '));
    const tooManyImmediate = checkFleetLimits({ agents: ROTATION, queues: { immediate: 3, main: 3 } }, NOW);
    assert.equal(tooManyImmediate.ok, false);
    assert.ok(
      tooManyImmediate.violations.some((line) => line === 'immediate: 3 immediate agents is above the limit 2'),
      tooManyImmediate.violations.join('; '),
    );
    const tooFewMain = checkFleetLimits({ agents: ROTATION, queues: { immediate: 2, main: 2 } }, NOW);
    assert.equal(tooFewMain.ok, false);
    assert.ok(
      tooFewMain.violations.some(
        (line) =>
          line === 'main: 2 main queue agents is below the minimum 3 while the immediate queue has 2 agent(s)',
      ),
      tooFewMain.violations.join('; '),
    );
    const fresh = checkFleetLimits({ queues: { immediate: 0, main: 0 } }, NOW);
    assert.equal(fresh.ok, true, fresh.violations.join('; '));
  });

  it('reports an invalid timestamp as a violation, not zero', () => {
    const bad = checkFleetLimits({ messages: [{ agent: '124e55c4', at: 'not-a-time' }] }, NOW);
    assert.equal(bad.ok, false);
    assert.ok(
      bad.violations.some((line) => line === 'state: message 1 has an invalid time'),
      bad.violations.join('; '),
    );
    assert.equal(bad.counts.messagesLastHour, 0);
  });
});

describe('fleet limits command', () => {
  it('passes with a fresh state file and with a missing state file', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'fleet-check-'));
    try {
      const freshPath = join(dir, 'fleet-state.json');
      writeFileSync(freshPath, '{}\n');
      const fresh = await runCheck({ ...process.env, FLEET_STATE_FILE: freshPath });
      assert.equal(fresh.status, 0, fresh.output);
      assert.match(fresh.output, /^PASS\s+state file\s+: read /m);
      assert.match(fresh.output, /^PASS\s+agents\s+: 0 of 5/m);
      assert.match(fresh.output, /^PASS\s+messages per hour\s+: 0 of 40/m);
      assert.match(fresh.output, /^PASS\s+running chats\s+: 0 of 5/m);
      assert.match(fresh.output, /^SUMMARY: PASS \d+ FAIL 0 of \d+ lines$/m);

      const missing = await runCheck({ ...process.env, FLEET_STATE_FILE: join(dir, 'absent.json') });
      assert.equal(missing.status, 0, missing.output);
      assert.match(missing.output, /^PASS\s+state file\s+: fresh state \(file not found: /m);
      assert.match(missing.output, /^SUMMARY: PASS \d+ FAIL 0 of \d+ lines$/m);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('prints FAILED and exits non-zero on a broken state file or a broken cap', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'fleet-check-'));
    try {
      const brokenPath = join(dir, 'broken.json');
      writeFileSync(brokenPath, '{ not json');
      const broken = await runCheck({ ...process.env, FLEET_STATE_FILE: brokenPath });
      assert.notEqual(broken.status, 0, broken.output);
      assert.match(broken.output, /^FAIL\s+state file\s+: FAILED — /m);
      assert.match(broken.output, /^SUMMARY: PASS 0 FAIL \d+ of \d+ lines$/m);

      const overPath = join(dir, 'over.json');
      const now = Date.now();
      writeFileSync(
        overPath,
        JSON.stringify({
          agents: ROTATION,
          sends: ROTATION.map((agent, index) => ({ agent, at: now - 50_000 + index * 10_000 })),
        }),
      );
      const over = await runCheck({ ...process.env, FLEET_STATE_FILE: overPath });
      assert.notEqual(over.status, 0, over.output);
      assert.match(over.output, /^FAIL\s+sends per minute\s+: FAILED — 5 sends in one minute is above the limit 1/m);
      assert.match(over.output, /^SUMMARY: PASS \d+ FAIL \d+ of \d+ lines$/m);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('contains no send, key or write call and is wired into npm run verify', () => {
    const source = readFileSync(join(ROOT, 'scripts', 'fleet-check.mjs'), 'utf8');
    const banned = [
      /eth_sendRawTransaction|eth_sendTransaction|eth_sign|sendTransaction|sendRawTransaction|writeContract|signMessage|signTypedData/,
      /privateKey|PRIVATE_KEY|KEYSTORE|keystore|readHiddenLine|decryptKeystore|createWalletClient|viem\/accounts/,
      /writeFileSync|appendFileSync|mkdirSync|renameSync|rmSync|unlinkSync|createWriteStream|\bBun\.write\b|\.writeFile\b/,
    ];
    for (const pattern of banned) {
      assert.equal(pattern.test(source), false, `scripts/fleet-check.mjs must not contain ${pattern}`);
    }
    const pkg = JSON.parse(readFileSync(join(ROOT, 'package.json'), 'utf8')) as {
      scripts?: Record<string, string>;
    };
    assert.equal(pkg.scripts?.['check:fleet'], 'node scripts/fleet-check.mjs');
    assert.match(pkg.scripts?.verify ?? '', /npm run check:fleet/);
    const runbook = readFileSync(join(ROOT, 'docs', 'RUNBOOK.md'), 'utf8');
    assert.ok(runbook.includes('npm run check:fleet'), 'docs/RUNBOOK.md must name npm run check:fleet');
  });
});
