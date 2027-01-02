// PURPOSE: Test file that checks health exact.test for aave-keeper-base.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import {
  ExactHealthGuard,
  HEALTH_THRESHOLDS,
  buildHealthPayload,
  buildWatchlistWebhookEntries,
  crossedHealthThresholds,
  formatLosAngelesTime,
  formatScaled,
  healthAtDecimals,
  healthFactorRaw18,
  scaleThreshold,
  type ExactAccountHealth,
} from '../src/health-exact.js';
import { loadWatchlistFile } from '../src/price-hook.js';
import { createKeeperWebhook } from '../src/webhook.js';

const USER = '0xe83f596297dc4ebbd97e7e17843716103cddbdf6' as const;
const COLLATERAL = '0x4200000000000000000000000000000000000006' as const;
const DEBT = '0x833589fcd6edb6e08f4c7c32d4f71b54bda02913' as const;

function input(raw18: bigint, decimals: number): ExactAccountHealth {
  return {
    account: USER,
    chainId: 8453,
    // liquidationThresholdBps 10000 with debtBase 1e18 makes health raw equal collateralBase.
    collateralBase: raw18,
    debtBase: 10n ** 18n,
    liquidationThresholdBps: 10000n,
    collateralToken: COLLATERAL,
    collateralDecimals: decimals,
    debtAsset: DEBT,
    blockNumber: 123456,
  };
}

test('boundary equal fires and one unit below or above does not, at 18 decimals', () => {
  const computed = input(scaleThreshold('1.05', 18), 18);
  assert.equal(healthFactorRaw18(computed), 1050000000000000000n, 'health is computed from the base-currency bigint words');
  for (const threshold of HEALTH_THRESHOLDS) {
    const raw = scaleThreshold(threshold, 18);
    assert.deepEqual(crossedHealthThresholds(raw, 18), [threshold], `${threshold} equal fires`);
    assert.deepEqual(crossedHealthThresholds(raw - 1n, 18), [], `${threshold} one unit below does not fire`);
    assert.deepEqual(crossedHealthThresholds(raw + 1n, 18), [], `${threshold} one unit above does not fire`);
  }
  const below = scaleThreshold('1.05', 18) - 1n;
  assert.equal(formatScaled(below, 18), '1.049999999999999999');
  assert.deepEqual(crossedHealthThresholds(below, 18), []);
  const equal = scaleThreshold('1.05', 18);
  assert.equal(formatScaled(equal, 18), '1.050000000000000000');
  assert.deepEqual(crossedHealthThresholds(equal, 18), ['1.05']);
});

test('boundary equal fires and one token unit below or above does not, at 6 decimals', () => {
  const step = 10n ** 12n; // 18-decimal raw units in one 6-decimal unit
  for (const threshold of HEALTH_THRESHOLDS) {
    const raw18 = scaleThreshold(threshold, 6) * step;
    assert.deepEqual(crossedHealthThresholds(healthAtDecimals(raw18, 6), 6), [threshold], `${threshold} equal fires`);
    assert.deepEqual(
      crossedHealthThresholds(healthAtDecimals(raw18 - step, 6), 6),
      [],
      `${threshold} one unit below does not fire`,
    );
    assert.deepEqual(
      crossedHealthThresholds(healthAtDecimals(raw18 + step, 6), 6),
      [],
      `${threshold} one unit above does not fire`,
    );
  }
});

test('health keeps all collateral decimals in the payload, 18 and 6 with no shortening', () => {
  const at = Date.UTC(2026, 11, 20, 20, 0, 0);
  const eighteen = buildHealthPayload(input(scaleThreshold('1.05', 18), 18), '1.05', at);
  assert.equal(eighteen.healthFactor, '1.050000000000000000');
  assert.equal(eighteen.healthFactorRaw, '1050000000000000000');
  assert.equal(eighteen.collateralDecimals, 18);
  assert.equal(eighteen.healthFactor.length, '1.'.length + 18);
  assert.ok(!eighteen.healthFactor.includes('e'));

  const six = buildHealthPayload(input(scaleThreshold('1.05', 6) * 10n ** 12n, 6), '1.05', at);
  assert.equal(six.healthFactor, '1.050000');
  assert.equal(six.healthFactorRaw, '1050000');
  assert.equal(six.collateralDecimals, 6);
  assert.equal(six.healthFactor.length, '1.'.length + 6);
  assert.equal(six.debtUsd, '10000000000.00000000');
  assert.equal(six.account, USER);
  assert.equal(six.chainId, 8453);
  assert.equal(six.collateralToken, COLLATERAL);
  assert.equal(six.debtAsset, DEBT);
  assert.equal(six.threshold, '1.05');
  assert.equal(six.blockNumber, 123456);
  assert.equal(six.timeZone, 'America/Los_Angeles');
  assert.equal(six.time, '2026-12-20 12:00:00 PST');
});

test('the exact guard fires once at the threshold and resets when health leaves it', () => {
  const guard = new ExactHealthGuard([USER]);
  const equal = input(scaleThreshold('1.05', 18), 18);
  const first = guard.observe(equal);
  assert.equal(first.length, 1);
  assert.equal(first[0]?.threshold, '1.05');
  assert.equal(first[0]?.healthFactor, '1.050000000000000000');
  assert.equal(guard.observe(equal).length, 0, 'the same reading does not repeat');
  assert.equal(guard.observe(input(scaleThreshold('1.05', 18) - 1n, 18)).length, 0, 'below is quiet');
  assert.equal(guard.observe(equal).length, 1, 'leaving and returning to the boundary fires again');
  assert.equal(guard.entryCount, 1);
});

test('every watchlist account gets a webhook entry', () => {
  const loaded = loadWatchlistFile();
  assert.equal(loaded.ok, true);
  if (!loaded.ok) return;
  const raw = JSON.parse(readFileSync('data/liquidation-scout/watchlist.json', 'utf8')) as {
    accounts: unknown[];
  };
  const entries = buildWatchlistWebhookEntries(loaded.watchlist);
  assert.equal(entries.length, loaded.watchlist.accounts.length);
  assert.equal(entries.length, raw.accounts.length);
  const unique = new Set(entries.map((entry) => entry.account.toLowerCase()));
  assert.equal(unique.size, entries.length, 'one entry per account, no duplicates');
  for (const entry of entries) {
    assert.equal(entry.chainId, loaded.watchlist.chainId);
    assert.deepEqual([...entry.thresholds], [...HEALTH_THRESHOLDS]);
    assert.equal(entry.enabled, true);
  }
});

const WATCHLIST_REQUIRED_FIELDS = [
  'address',
  'healthFactor',
  'totalDebtUsd',
  'totalCollateralUsd',
  'liquidationThresholdBps',
  'block',
] as const;

function validateWatchlistText(text: string, expectedCount: number): string[] {
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    return ['watchlist is not valid JSON'];
  }
  if (parsed === null || typeof parsed !== 'object' || Array.isArray(parsed)) {
    return ['watchlist is not an object'];
  }
  const raw = parsed as { accounts?: unknown };
  if (!Array.isArray(raw.accounts)) return ['watchlist has no accounts array'];
  const accounts = raw.accounts;
  const errors: string[] = [];
  if (accounts.length !== expectedCount) {
    errors.push(`watchlist count ${accounts.length} is not ${expectedCount}`);
  }
  const seen = new Set<string>();
  accounts.forEach((entry, index) => {
    if (entry === null || typeof entry !== 'object' || Array.isArray(entry)) {
      errors.push(`entry ${index} is not an object`);
      return;
    }
    const row = entry as Record<string, unknown>;
    for (const field of WATCHLIST_REQUIRED_FIELDS) {
      if (!(field in row) || row[field] === undefined || row[field] === null) {
        errors.push(`entry ${index} missing ${field}`);
      }
    }
    if (typeof row.address === 'string') {
      const key = row.address.toLowerCase();
      if (!/^0x[0-9a-f]{40}$/.test(key)) errors.push(`entry ${index} invalid address ${row.address}`);
      if (seen.has(key)) errors.push(`duplicate address ${key}`);
      seen.add(key);
    } else if ('address' in row) {
      errors.push(`entry ${index} address is not a string`);
    }
    if ('healthFactor' in row && (typeof row.healthFactor !== 'number' || !Number.isFinite(row.healthFactor))) {
      errors.push(`entry ${index} invalid healthFactor`);
    }
    if ('totalDebtUsd' in row && (typeof row.totalDebtUsd !== 'number' || !Number.isFinite(row.totalDebtUsd))) {
      errors.push(`entry ${index} invalid totalDebtUsd`);
    }
    if (
      'totalCollateralUsd' in row &&
      (typeof row.totalCollateralUsd !== 'number' || !Number.isFinite(row.totalCollateralUsd))
    ) {
      errors.push(`entry ${index} invalid totalCollateralUsd`);
    }
    if (
      'liquidationThresholdBps' in row &&
      (typeof row.liquidationThresholdBps !== 'number' || !Number.isInteger(row.liquidationThresholdBps))
    ) {
      errors.push(`entry ${index} invalid liquidationThresholdBps`);
    }
    if ('block' in row && (typeof row.block !== 'string' || !/^\d+$/.test(row.block))) {
      errors.push(`entry ${index} invalid block`);
    }
  });
  return errors;
}

test('the mainnet watchlist pins 122 unique entries with every required field', () => {
  const text = readFileSync('data/liquidation-scout/watchlist.json', 'utf8');
  assert.deepEqual(validateWatchlistText(text, 122), []);
});

test('the watchlist validator rejects a missing required field, a dropped count and a duplicate address', () => {
  const raw = JSON.parse(readFileSync('data/liquidation-scout/watchlist.json', 'utf8')) as {
    accounts: Array<Record<string, unknown>>;
  };
  const count = raw.accounts.length;
  const missing = structuredClone(raw);
  delete missing.accounts[0]?.totalDebtUsd;
  assert.match(validateWatchlistText(JSON.stringify(missing), count).join('\n'), /missing totalDebtUsd/);
  const dropped = structuredClone(raw);
  dropped.accounts.pop();
  assert.match(
    validateWatchlistText(JSON.stringify(dropped), count).join('\n'),
    new RegExp(`watchlist count ${count - 1} is not ${count}`),
  );
  const duplicate = structuredClone(raw);
  duplicate.accounts[1] = { ...duplicate.accounts[1], address: duplicate.accounts[0]?.address };
  assert.match(validateWatchlistText(JSON.stringify(duplicate), count).join('\n'), /duplicate address/);
});

test('no Number() or toFixed() appears in the trigger path', () => {
  const files = ['src/health-exact.ts', 'src/triggers.ts', 'src/webhook.ts'];
  for (const file of files) {
    const source = readFileSync(file, 'utf8');
    assert.ok(!/\bNumber\s*\(/.test(source), `${file} must not call Number()`);
    assert.ok(!/\.toFixed\s*\(/.test(source), `${file} must not call toFixed()`);
  }
});

test('Los Angeles time is formatted in America/Los_Angeles', () => {
  assert.equal(formatLosAngelesTime(new Date('2026-12-20T20:00:00Z')), '2026-12-20 12:00:00 PST');
  assert.equal(formatLosAngelesTime(new Date('2026-07-20T19:00:00Z')), '2026-07-20 12:00:00 PDT');
});

test('the webhook body carries the exact payload fields at the top level', async () => {
  const payload = buildHealthPayload(input(scaleThreshold('1.05', 18), 18), '1.05', Date.UTC(2026, 11, 20, 20, 0, 0));
  let body: Record<string, unknown> = {};
  const webhook = createKeeperWebhook(
    { url: 'https://relay.example/keeper', token: 'test-token-not-a-real-one' },
    {
      fetchImpl: async (_input, init) => {
        body = typeof init?.body === 'string' ? (JSON.parse(init.body) as Record<string, unknown>) : {};
        return new Response(JSON.stringify({ ok: true }), { status: 200 });
      },
      log: { warn: () => undefined, error: () => undefined },
    },
  );
  const result = await webhook.send({
    kind: 'health_warning',
    subject: `${payload.account} threshold ${payload.threshold}`,
    detail: `health ${payload.healthFactor}`,
    health: payload,
  });
  assert.equal(result.sent, true);
  assert.equal(body.event, 'health_warning');
  assert.equal(body.account, USER);
  assert.equal(body.chainId, 8453);
  assert.equal(body.healthFactor, '1.050000000000000000');
  assert.equal(body.healthFactorRaw, '1050000000000000000');
  assert.equal(body.collateralToken, COLLATERAL);
  assert.equal(body.collateralDecimals, 18);
  assert.equal(body.debtUsd, '10000000000.00000000');
  assert.equal(body.debtAsset, DEBT);
  assert.equal(body.threshold, '1.05');
  assert.equal(body.blockNumber, 123456);
  assert.equal(body.time, '2026-12-20 12:00:00 PST');
});
