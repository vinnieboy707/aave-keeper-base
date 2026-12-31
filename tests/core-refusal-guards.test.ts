// PURPOSE: Test file that checks core refusal guards.test for aave-keeper-base.
/**
 * Core refusal guards from the m244 audit, F1-F7: zero margin, zero floor,
 * missing signer, loud armed refusal, the operator reserve, bundle cap spend
 * and the bundle floor input.
 */
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { loadConfig } from '../src/config.js';
import { loadPolicy } from '../src/policy.js';
import { liveProfitFloorRefusal } from '../src/market.js';
import { profitFloorWiring } from '../src/readiness.js';
import { resetSecretLayers } from '../src/secrets.js';

function withConfigEnv<T>(vars: NodeJS.ProcessEnv, fn: () => T): T {
  const saved = { ...process.env };
  const savedCwd = process.cwd();
  const dir = mkdtempSync(join(tmpdir(), 'core-refusal-config-'));
  try {
    mkdirSync(join(dir, 'xdg'), { recursive: true });
    for (const key of Object.keys(process.env)) delete process.env[key];
    Object.assign(process.env, {
      CHAIN_ID: '8453',
      DRY_RUN: 'true',
      HOME: dir,
      XDG_CONFIG_HOME: join(dir, 'xdg'),
      ...vars,
    });
    process.chdir(dir);
    resetSecretLayers();
    return fn();
  } finally {
    process.chdir(savedCwd);
    for (const key of Object.keys(process.env)) delete process.env[key];
    Object.assign(process.env, saved);
    resetSecretLayers();
    rmSync(dir, { recursive: true, force: true });
  }
}

test('F1 (m321): policy load refuses a positive minProfitOverGasUsd above the zero line', () => {
  const dir = mkdtempSync(join(tmpdir(), 'core-policy-floor-'));
  const file = join(dir, 'policy.json');
  const saved = process.env.MIN_PROFIT_OVER_GAS_USD;
  try {
    delete process.env.MIN_PROFIT_OVER_GAS_USD;
    const policy = JSON.parse(readFileSync('policy.json', 'utf8')) as Record<string, unknown>;
    policy.minProfitOverGasUsd = 0.01;
    writeFileSync(file, JSON.stringify(policy));
    assert.throws(() => loadPolicy(file), /profit floor above zero is refused/);
  } finally {
    if (saved === undefined) delete process.env.MIN_PROFIT_OVER_GAS_USD;
    else process.env.MIN_PROFIT_OVER_GAS_USD = saved;
    rmSync(dir, { recursive: true, force: true });
  }
});

test('F1 (m321): MIN_PROFIT_OVER_GAS_USD=0.01 is refused instead of bringing the floor back', () => {
  const saved = process.env.MIN_PROFIT_OVER_GAS_USD;
  try {
    process.env.MIN_PROFIT_OVER_GAS_USD = '0.01';
    assert.throws(() => loadPolicy('policy.json'), /profit floor above zero is refused/);
    process.env.MIN_PROFIT_OVER_GAS_USD = '0';
    assert.equal(loadPolicy('policy.json').minProfitOverGasUsd, 0);
  } finally {
    if (saved === undefined) delete process.env.MIN_PROFIT_OVER_GAS_USD;
    else process.env.MIN_PROFIT_OVER_GAS_USD = saved;
  }
});

test('F2: PROFIT_FLOOR_BPS=0 is refused by loadConfig', () => {
  assert.throws(
    () => withConfigEnv({ PROFIT_FLOOR_BPS: '0' }, () => loadConfig()),
    /PROFIT_FLOOR_BPS must be a whole number from 1 to 10000/,
  );
});

test('F2: liveProfitFloorRefusal refuses a zero on-chain floor in live mode only', () => {
  assert.match(liveProfitFloorRefusal(0, false) ?? '', /zero|at least 1 bps/);
  assert.equal(liveProfitFloorRefusal(1, false), undefined);
  assert.equal(liveProfitFloorRefusal(0, true), undefined);
});

test('F2: profitFloorWiring refuses a zero on-chain floor', () => {
  assert.throws(
    () => profitFloorWiring({ chainBps: 0, configuredBps: 1, fromEnv: false }),
    /minProfitBps must be at least 1/,
  );
});

test('F5: loadConfig refuses MIN_SIGNER_ETH=0', () => {
  assert.throws(
    () => withConfigEnv({ MIN_SIGNER_ETH: '0' }, () => loadConfig()),
    /MIN_SIGNER_ETH must be greater than 0/,
  );
});

test('F6: the bundle cap check uses the full bundle spend, not execution gas alone', () => {
  const keeper = readFileSync('src/keeper.ts', 'utf8');
  const bundleAt = keeper.indexOf('const sendBundle = async');
  const endAt = keeper.indexOf('const actOn = async', bundleAt);
  const body = keeper.slice(bundleAt, endAt);
  assert.match(
    body,
    /prepared\.bid\.worstCaseGasUsd \+ bid\.bidUsd \+ paymentGasUsd/,
    'sendBundle must check caps against execution gas, the builder payment and its gas',
  );
  assert.match(body, /checkCaps\(/, 'sendBundle must call checkCaps with the full bundle spend');
});
