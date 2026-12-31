// PURPOSE: Test file that checks debt reads.test for aave-keeper-base.
/**
 * The read-side debt: the functions the integrity check found with no test call that read a file, a
 * folder, the environment or a record, plus the two formatters that sit on the operator's screen.
 *
 * Every file this test needs is made in a temporary folder and removed afterwards, and every
 * environment variable it sets is a probe name that no real file carries. Nothing here reads a live
 * chain, a real wallet or a secret store.
 */
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, it } from 'node:test';

import { loadDotEnv } from '../src/config.js';
import { sleep } from '../src/logger.js';
import { loadRollState, readAuditText, renderSummary } from '../src/roll.js';
import type { Summary } from '../src/roll.js';
import { fileSecretValues } from '../src/secrets.js';
import { ERRORS_PATH, GENERATED_BY, REFERENCE_PATH, readSpec, renderAll } from '../src/spec.js';

function tempDir(): { dir: string; done: () => void } {
  const dir = mkdtempSync(join(tmpdir(), 'debt-reads-'));
  return { dir, done: () => rmSync(dir, { recursive: true, force: true }) };
}

const CAPS = {
  maxDebtToCoverUsd: 2_000,
  maxDailyRepayUsd: 500,
  maxDailyGasUsd: 20,
  minProfitOverGasUsd: 0.01,
  maxGasPriceGwei: 25,
  maxPriorityFeeGwei: 2,
};

describe('the roll record and the audit tail', () => {
  it('returns nothing for a roll state that was never written', () => {
    const { dir, done } = tempDir();
    try {
      assert.equal(loadRollState(join(dir, 'roll-state.json')), undefined);
    } finally {
      done();
    }
  });

  it('keeps the numbers it can read and drops the entries it cannot', () => {
    const { dir, done } = tempDir();
    const file = join(dir, 'roll-state.json');
    try {
      writeFileSync(
        file,
        JSON.stringify({
          crossed: 2,
          reported: [1, 'one', 3, 2.5],
          pending: [{ window: 4, text: 'ready' }, { window: 'five' }, { text: 'no window' }, { window: 6 }],
        }),
      );
      assert.deepEqual(loadRollState(file), {
        version: 1,
        crossed: 2,
        reported: [1, 3],
        pending: [{ window: 4, text: 'ready' }, { window: 6 }],
      });
    } finally {
      done();
    }
  });

  it('refuses a roll state that is not an object, naming the file', () => {
    const { dir, done } = tempDir();
    const file = join(dir, 'roll-state.json');
    try {
      writeFileSync(file, '7');
      assert.throws(() => loadRollState(file), /roll state is not an object/);
    } finally {
      done();
    }
  });

  it('reads the audit tail as written, and says nothing when there is none', () => {
    const { dir, done } = tempDir();
    const file = join(dir, 'audit.jsonl');
    try {
      assert.equal(readAuditText(file), '');
      writeFileSync(file, '{"a":1}\n{"b":2}\n');
      assert.equal(readAuditText(file), '{"a":1}\n{"b":2}\n');
    } finally {
      done();
    }
  });
});

describe('the summary on the operator screen', () => {
  it('says "not recorded" for every figure a fresh install does not have', () => {
    const summary: Summary = { sent: 0, success: 0, revert: 0, unconfirmed: 0, caps: CAPS };
    const text = renderSummary(summary);
    assert.match(text, /^lifetime sent {2}0$/m);
    assert.match(text, /^win rate {7}not recorded$/m);
    assert.match(text, /^total net {6}not recorded$/m);
    assert.match(text, /^best day {7}not recorded$/m);
    assert.match(text, /^floor {10}not recorded$/m);
    assert.match(text, /^wallet {9}not recorded$/m);
    assert.match(text, /^gas runway {5}not recorded at not recorded$/m);
  });

  it('renders a filled summary with money, rate, gas and runway', () => {
    const summary: Summary = {
      sent: 3,
      success: 2,
      revert: 1,
      unconfirmed: 0,
      winRate: 2 / 3,
      totalNetUsd8: 1_204_550_000_000n,
      averageNetUsd8: 401_516_666_666n,
      bestDay: { day: '2026-12-01', netUsd8: 120_455_000_000n },
      medianGasUsed: 250_000n,
      sendsPerDay: 1.25,
      gasRunwayDays: 42.5,
      caps: CAPS,
      floorBps: 20,
      walletBalanceWei: 2_500_000_000_000_000_000n,
    };
    const text = renderSummary(summary);
    assert.match(text, /^win rate {7}66\.7% \(2\/3\)$/m);
    assert.match(text, /^total net {6}\$12,045\.50$/m);
    assert.match(text, /^best day {7}2026-12-01 · \$1,204\.55$/m);
    assert.match(text, /^floor {10}20 bps$/m);
    assert.match(text, /^median gas {5}250,000 per send$/m);
    assert.match(text, /^wallet {9}2\.500000 ETH on Base$/m);
    assert.match(text, /^gas runway {5}42\.5 days at 1\.25 sends\/day$/m);
    assert.match(text, /daily repay \$500 · daily gas \$20 · min profit over gas \$0\.01/);
  });
});

describe('the clock, the environment and the secret layers', () => {
  it('waits the requested time and then resolves', async () => {
    const started = Date.now();
    const value = await sleep(30);
    const elapsed = Date.now() - started;
    assert.equal(value, undefined);
    assert.ok(elapsed >= 20, `waited ${elapsed} ms`);
  });

  it('fills an unset name from the project .env and never overwrites one the environment set', () => {
    const { dir, done } = tempDir();
    const cwd = process.cwd();
    try {
      writeFileSync(join(dir, '.env'), 'DEBT_READS_FILLED=from-file\nDEBT_READS_KEPT=from-file\n');
      process.env.DEBT_READS_KEPT = 'from-env';
      delete process.env.DEBT_READS_FILLED;
      process.chdir(dir);
      loadDotEnv();
      assert.equal(process.env.DEBT_READS_FILLED, 'from-file');
      assert.equal(process.env.DEBT_READS_KEPT, 'from-env', 'the environment wins over the file');
    } finally {
      process.chdir(cwd);
      delete process.env.DEBT_READS_FILLED;
      delete process.env.DEBT_READS_KEPT;
      done();
    }
  });

  it('names the layer that holds a secret, and skips a placeholder', () => {
    const { dir, done } = tempDir();
    try {
      writeFileSync(
        join(dir, '.env'),
        'DEBT_READS_SECRET=real-value\nDEBT_READS_PLACEHOLDER=your-key-here\n',
      );
      writeFileSync(join(dir, '.env.example'), 'DEBT_READS_SECRET=<your-key-here>\n');
      const options = { cwd: dir, exampleFile: join(dir, '.env.example') };

      const found = fileSecretValues('DEBT_READS_SECRET', options);
      assert.equal(found.length, 1, 'the example placeholder is not a value');
      assert.equal(found[0]?.layer, 'project');
      assert.equal(found[0]?.value, 'real-value');

      assert.deepEqual(fileSecretValues('DEBT_READS_PLACEHOLDER', options), []);
      assert.deepEqual(fileSecretValues('DEBT_READS_ABSENT', options), []);
    } finally {
      done();
    }
  });
});

describe('the generated documents', () => {
  it('renders the reference and the errors page from the spec, naming the script that wrote them', () => {
    const { spec } = readSpec('.');
    const rendered = renderAll(spec);
    assert.deepEqual([...rendered.keys()], [REFERENCE_PATH, ERRORS_PATH]);
    for (const [path, text] of rendered) {
      assert.ok(text.length > 200, `${path} is a page`);
      assert.ok(text.includes(GENERATED_BY), `${path} names the generator`);
      assert.match(text, /^# /m, `${path} has a heading`);
    }
    const reference = rendered.get(REFERENCE_PATH) ?? '';
    assert.ok(reference.includes(spec.contract.name), 'the reference names the contract');
  });
});
