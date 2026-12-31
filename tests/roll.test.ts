// PURPOSE: Test file that checks roll.test for aave-keeper-base.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import {
  RollPublisher,
  buildFeeLedgerRow,
  buildPublicFeeLedgerRows,
  buildSummary,
  buildWindow,
  formatUsd8,
  readRollData,
  renderWindow,
  type PolicyCaps,
} from '../src/roll.js';
import { writePublicFeeLedger, type FetchLike } from '../src/supabase.js';

/** A fixed clock keeps the window boundaries and day keys reproducible. */
const START = Date.parse('2026-12-09T10:00:00.000Z');
/** Distinct per tag: padding a tag with zeros collides ('s1' and 's10'). */
const hex = (tag: string, length: number): string =>
  createHash('sha256').update(tag).digest('hex').slice(0, length);
const HASH = (tag: string): string => `0x${hex(tag, 64)}`;

let seq = 0;
function line(event: string, fields: Record<string, unknown>, at = START + seq * 1_000): string {
  seq += 1;
  return `${JSON.stringify({
    seq,
    ts: new Date(at).toISOString(),
    prev: '0'.repeat(64),
    event,
    ...fields,
    hash: 'a'.repeat(64),
  })}`;
}

function sentLine(tag: string, at = START): string {
  return line('sent', { txHash: HASH(tag), user: `0x${hex(tag, 40)}` }, at);
}

function tradeLine(tag: string, at = START, status: 'success' | 'revert' | 'unconfirmed' = 'success'): string {
  const user = `0x${hex(tag, 40)}`;
  return line(
    'trade',
    {
      txHash: HASH(tag),
      user,
      route: `${user}:0xdebt:0xcoll`,
      status,
      block: 100 + seq,
      gasUsed: '400000',
      gasCostWei: '1000000000000000',
      profitRaw: status === 'success' ? '10000000' : '0',
      flashFeeRaw: status === 'success' ? '50000' : '0',
      debtCoveredRaw: '100000000',
      debtUsd8: '10000000000',
      ethUsd8: '300000000000',
      floorBps: 500,
    },
    at,
  );
}

const CAPS: PolicyCaps = {
  maxDebtToCoverUsd: 2500,
  maxDailyRepayUsd: 10000,
  maxDailyGasUsd: 300,
  minProfitOverGasUsd: 0.01,
  maxGasPriceGwei: 50,
  maxPriorityFeeGwei: 15,
};

function tmpState(): { path: string; cleanup: () => void } {
  const dir = mkdtempSync(join(tmpdir(), 'roll-'));
  return { path: join(dir, 'roll.json'), cleanup: () => rmSync(dir, { recursive: true, force: true }) };
}

test('the 99th send reports nothing and the 100th reports exactly once', async () => {
  const state = tmpState();
  const delivered: string[] = [];
  const records: string[] = [];
  for (let index = 1; index <= 100; index += 1) {
    records.push(sentLine(`s${index}`, START + index * 1_000));
    records.push(tradeLine(`s${index}`, START + index * 1_000));
  }
  const publisher = new RollPublisher({
    statePath: state.path,
    readAudit: () => records.join('\n'),
    deliver: async (text) => {
      delivered.push(text);
    },
    baseline: 0,
    warn: () => undefined,
  });

  try {
    await publisher.note(99);
    assert.equal(delivered.length, 0, 'no report before the 100th execution');

    await publisher.note(100);
    assert.equal(delivered.length, 1, 'the 100th execution closes one window');
    assert.match(delivered[0] ?? '', /transactions 1-100/);
    assert.match(delivered[0] ?? '', /lifetime: 100 sent/);

    await publisher.note(100);
    assert.equal(delivered.length, 1, 'noting the same count again does not duplicate the report');
    assert.equal(publisher.current.reported.length, 1);
    assert.equal(publisher.current.crossed, 1);
  } finally {
    state.cleanup();
  }
});

test('a failed report is queued, never thrown, and retried on the next send', async () => {
  const state = tmpState();
  const delivered: string[] = [];
  let fail = true;
  const records = Array.from({ length: 101 }, (_, index) => sentLine(`s${index + 1}`, START + index * 1_000));
  const publisher = new RollPublisher({
    statePath: state.path,
    readAudit: () => records.join('\n'),
    deliver: async (text) => {
      if (fail) throw new Error('channel down');
      delivered.push(text);
    },
    baseline: 0,
    warn: () => undefined,
  });

  try {
    await publisher.note(100);
    assert.equal(delivered.length, 0, 'nothing delivered while the channel is down');
    assert.equal(publisher.current.pending.length, 1, 'the report is queued');
    assert.equal(publisher.current.reported.length, 0, 'an undelivered window is not marked reported');

    fail = false;
    await publisher.note(101);
    assert.equal(delivered.length, 1, 'the queued report is delivered on the next send');
    assert.equal(publisher.current.pending.length, 0, 'the queue is empty after delivery');
  } finally {
    state.cleanup();
  }
});

test('the publisher resolves even when every delivery fails', async () => {
  const state = tmpState();
  const records = [sentLine('s1'), sentLine('s2')];
  const publisher = new RollPublisher({
    statePath: state.path,
    readAudit: () => records.join('\n'),
    deliver: async () => {
      throw new Error('telegram rejected alert: HTTP 502');
    },
    baseline: 0,
    warn: () => undefined,
  });
  try {
    await publisher.note(100);
    assert.equal(publisher.current.pending.length, 1);
  } finally {
    state.cleanup();
  }
});

test('a window with no sends says so plainly instead of printing zeros', () => {
  const data = readRollData([]);
  const report = buildWindow(data, { from: 1, to: 100 });
  assert.equal(report.sent, 0);
  assert.equal(renderWindow(report), 'No transactions were sent in this window.');
});

test('a window adds only what the records hold: success, revert, net, gas and route', () => {
  const records = [
    sentLine('a', START),
    tradeLine('a', START, 'success'),
    sentLine('b', START + 2_000),
    tradeLine('b', START + 2_000, 'success'),
    sentLine('c', START + 4_000),
    tradeLine('c', START + 4_000, 'revert'),
    line('skip', { rule: 'minProfitOverGasUsd' }, START + 2_000),
    line('skip', { rule: 'maxGasUsd' }, START + 2_000),
    line('skip', { rule: 'maxDailyGasUsd' }, START + 2_000),
    line('skip', { rule: 'sanctionedBorrower' }, START + 2_000),
    line('skip', { rule: 'cooldownMs' }, START + 2_000),
    line('skip', { rule: 'minProfitOverGasUsd' }, START + 90_000_000),
  ];
  const data = readRollData(records);
  const report = buildWindow(data, { from: 1, to: 3 }, 500);

  assert.equal(report.sent, 3);
  assert.equal(report.success, 2);
  assert.equal(report.revert, 1);
  assert.equal(report.unconfirmed, 0);
  // Success: profit $10, flash $0.05, gas $3, net $7. Revert: net -$3.
  assert.equal(report.netUsd8, 700000000n + 700000000n - 300000000n);
  assert.equal(formatUsd8(report.netUsd8 ?? 0n), '$11.00');
  assert.equal(report.grossUsd8, 1005000000n + 1005000000n);
  assert.equal(report.gasUsd8, 900000000n);
  assert.equal(report.flashUsd8, 10000000n);
  assert.equal(report.medianGasUsed, 400_000n);
  assert.match(report.best?.route ?? '', /^0x[0-9a-f]{40}:0xdebt:0xcoll$/);
  assert.equal(report.best?.netUsd8, 700000000n);
  assert.equal(report.worst?.netUsd8, -300000000n);
  assert.deepEqual(report.skips, { profitFloor: 1, gasCeiling: 1, dailyCap: 1, sanctions: 1, other: 1 });
  assert.equal(report.floorBps, 500);
});

test('a fee-ledger row carries the trade USD numbers', () => {
  const records = [sentLine('a', START), tradeLine('a', START, 'success')];
  const data = readRollData(records);
  const send = data.sends[0];
  assert.ok(send);
  const user = `0x${hex('a', 40)}`;

  assert.deepEqual(buildFeeLedgerRow(send, data), {
    tx_hash: HASH('a'),
    route: `${user}:0xdebt:0xcoll`,
    size_usd: 10_000_000_000n,
    gas_usd: 300_000_000n,
    flash_fee_usd: 5_000_000n,
    net_usd: 700_000_000n,
  });
});

test('a fee-ledger row posts to public.fee_ledger and a failed write throws', async () => {
  const user = `0x${hex('a', 40)}`;
  const route = `${user}:0xdebt:0xcoll`;
  const data = readRollData([sentLine('a', START), tradeLine('a', START, 'success')]);
  const rows = buildPublicFeeLedgerRows(data);
  const detail = {
    route,
    size_usd: '10000000000',
    gas_usd: '300000000',
    flash_fee_usd: '5000000',
    net_usd: '700000000',
    usd_unit: '1e-8 USD',
  };
  const common = {
    project: 'block_recovery',
    chain: 'base',
    tx_hash: HASH('a'),
    trade_hash: HASH('a'),
    native_symbol: 'USD',
    price_source: 'audit_trade_record',
    deductible: true,
    detail,
    ts: new Date(START).toISOString(),
  };

  assert.deepEqual(rows, [
    { ...common, kind: 'gas', native_amount: '3.00000000', usd_at_time: '3.00000000' },
    { ...common, kind: 'flash_loan_fee', native_amount: '0.05000000', usd_at_time: '0.05000000' },
  ]);
  const ethereumRows = buildPublicFeeLedgerRows(data, 'ethereum');
  assert.ok(
    ethereumRows.length > 0 && ethereumRows.every((row) => row.chain === 'ethereum'),
    'the fee row carries the configured chain name',
  );

  const cfg = { url: 'https://example.supabase.co', key: 'test-key', profile: 'keeper' };
  const calls: { url: string; headers: Record<string, string>; body?: string }[] = [];
  const okFetch: FetchLike = async (url, init) => {
    calls.push({ url, headers: init.headers, ...(init.body === undefined ? {} : { body: init.body }) });
    return { status: 201, text: async () => '' };
  };
  const result = await writePublicFeeLedger(cfg, rows, { fetchImpl: okFetch });
  assert.deepEqual(result, { ok: true, inserted: 2, status: 201 });
  assert.equal(calls.length, 1);
  assert.equal(calls[0]?.url, 'https://example.supabase.co/rest/v1/fee_ledger');
  assert.equal(calls[0]?.headers['content-profile'], 'public');
  assert.equal(calls[0]?.headers.prefer, 'resolution=ignore-duplicates,return=minimal');
  assert.equal(calls[0]?.body, JSON.stringify(rows));

  let failedCalls = 0;
  const failFetch: FetchLike = async () => {
    failedCalls += 1;
    return { status: 503, text: async () => 'fee write unavailable' };
  };
  await assert.rejects(
    () => writePublicFeeLedger(cfg, rows, { fetchImpl: failFetch, attempts: 3, retryMs: 1 }),
    /fee_ledger insert failed \(0\/2, http 503\): fee write unavailable/,
  );
  assert.equal(failedCalls, 3, 'the failed write retries and then throws; it never returns zero success');
});

test('a success trade without a flash fee or ETH price is not a complete fee-ledger trade', () => {
  const tradeWithout = (tag: string, omit: 'flashFeeRaw' | 'ethUsd8'): string => {
    const fields: Record<string, unknown> = {
      txHash: HASH(tag),
      user: `0x${hex(tag, 40)}`,
      route: `0x${hex(tag, 40)}:0xdebt:0xcoll`,
      status: 'success',
      block: 100,
      gasUsed: '400000',
      gasCostWei: '1000000000000000',
      profitRaw: '10000000',
      flashFeeRaw: '50000',
      debtCoveredRaw: '100000000',
      debtUsd8: '10000000000',
      ethUsd8: '300000000000',
    };
    delete fields[omit];
    return line('trade', fields, START);
  };

  for (const omit of ['flashFeeRaw', 'ethUsd8'] as const) {
    const data = readRollData([sentLine(omit, START), tradeWithout(omit, omit)]);
    const send = data.sends[0];
    assert.ok(send);
    assert.equal(buildFeeLedgerRow(send, data), undefined, `${omit} must not pass as a complete trade`);
    assert.deepEqual(buildPublicFeeLedgerRows(data), [], `${omit} must not write a partial or zero fee row`);
  }
});

test('the best and worst routes carry the trade count n', () => {
  const user = `0x${hex('route', 40)}`;
  const route = `${user}:0xdebt:0xcoll`;
  const sameRouteTrade = (tag: string, at: number): string =>
    line(
      'trade',
      {
        txHash: HASH(tag),
        user,
        route,
        status: 'success',
        gasUsed: '400000',
        gasCostWei: '1000000000000000',
        profitRaw: '10000000',
        flashFeeRaw: '50000',
        debtCoveredRaw: '100000000',
        debtUsd8: '10000000000',
        ethUsd8: '300000000000',
        floorBps: 500,
      },
      at,
    );
  const records = [
    line('sent', { txHash: HASH('r1'), user }, START),
    sameRouteTrade('r1', START),
    line('sent', { txHash: HASH('r2'), user }, START + 1_000),
    sameRouteTrade('r2', START + 1_000),
    sentLine('w', START + 2_000),
    tradeLine('w', START + 2_000, 'revert'),
  ];
  const report = buildWindow(readRollData(records), { from: 1, to: 3 }, 500);

  assert.equal(report.best?.route, route);
  assert.equal(report.best?.netUsd8, 1_400_000_000n);
  assert.equal(report.best?.n, 2);
  assert.equal(report.worst?.netUsd8, -300_000_000n);
  assert.equal(report.worst?.n, 1);

  const text = renderWindow(report);
  assert.match(text, /^best\s+\$14\.00 0x[0-9a-f]{40}:0xdebt:0xcoll · n=2$/m);
  assert.match(text, /^worst\s+-\$3\.00 0x[0-9a-f]{40}:0xdebt:0xcoll · n=1$/m);
});

test('the window reports open positions at the last quote', () => {
  const data = readRollData([sentLine('a', START), tradeLine('a', START)]);
  const text = renderWindow(buildWindow(data, { from: 1, to: 1 }));
  assert.match(text, /^open positions\s+not recorded at last quote$/m);
});

test('the decision line says keep going only when the window net after fees is positive', () => {
  const render = (records: string[]): string =>
    renderWindow(buildWindow(readRollData(records), { from: 1, to: 1 }));

  assert.match(
    render([sentLine('a', START), tradeLine('a', START)]),
    /^decision\s+keep going: window net after fees is \$7\.00$/m,
  );
  assert.match(
    render([sentLine('b', START), tradeLine('b', START, 'revert')]),
    /^decision\s+stop: window net after fees is -\$3\.00$/m,
  );
  assert.match(
    render([sentLine('c', START)]),
    /^decision\s+stop: window net after fees is not recorded$/m,
  );
});

test('a field the records do not hold prints as not recorded', () => {
  const data = readRollData([sentLine('a')]);
  const report = buildWindow(data, { from: 1, to: 1 });
  assert.equal(report.sent, 1);
  assert.equal(report.unconfirmed, 1);
  assert.equal(report.netUsd8, undefined);
  assert.match(renderWindow(report), /net\s+not recorded/);
  assert.match(renderWindow(report), /best\s+not recorded/);
});

test('the lifetime summary uses the same records and says what it cannot know', () => {
  const records = [
    sentLine('a', START),
    tradeLine('a', START),
    sentLine('b', START + 86_400_000),
    tradeLine('b', START + 86_400_000),
    sentLine('c', START + 86_400_000 + 1_000),
    tradeLine('c', START + 86_400_000 + 1_000, 'revert'),
  ];
  const data = readRollData(records);
  const summary = buildSummary({ data, policy: CAPS, floorBps: 500, walletBalanceWei: 6_000_000_000_000_000n });

  assert.equal(summary.sent, 3);
  assert.equal(summary.success, 2);
  assert.equal(summary.revert, 1);
  assert.equal(summary.winRate, 2 / 3);
  assert.equal(summary.totalNetUsd8, 700000000n + 700000000n - 300000000n);
  assert.equal(summary.averageNetUsd8, summary.totalNetUsd8 === undefined ? undefined : summary.totalNetUsd8 / 3n);
  assert.equal(summary.bestDay?.day, '2026-12-09');
  assert.equal(summary.floorBps, 500);
  assert.ok(summary.gasRunwayDays !== undefined && summary.gasRunwayDays > 0);
});

test('an unchanged window is not reported twice across a restart', async () => {
  const state = tmpState();
  const records = Array.from({ length: 100 }, (_, index) => sentLine(`s${index + 1}`, START + index * 1_000));
  const delivered: string[] = [];
  const options = {
    statePath: state.path,
    readAudit: () => records.join('\n'),
    deliver: async (text: string) => {
      delivered.push(text);
    },
    baseline: 0,
    warn: () => undefined,
  };
  try {
    const first = new RollPublisher(options);
    await first.note(100);
    assert.equal(delivered.length, 1);

    const second = new RollPublisher({ ...options, baseline: 100 });
    await second.note(100);
    assert.equal(delivered.length, 1, 'a restart at the same count does not repeat the window');
  } finally {
    state.cleanup();
  }
});

test('a duplicate sent hash counts once', () => {
  const data = readRollData([sentLine('a'), sentLine('a')]);
  assert.equal(data.sends.length, 1);
});


test('an unreadable audit chain queues the window and never marks it crossed', async () => {
  const state = tmpState();
  const delivered: string[] = [];
  const records = Array.from({ length: 100 }, (_, index) => sentLine(`s${index + 1}`, START + index * 1_000));
  let auditReadable = false;
  const publisher = new RollPublisher({
    statePath: state.path,
    readAudit: () => {
      if (!auditReadable) throw new Error('audit chain unavailable');
      return records.join('\n');
    },
    deliver: async (text) => {
      delivered.push(text);
    },
    baseline: 0,
    warn: () => undefined,
  });

  try {
    await publisher.note(100);
    assert.equal(delivered.length, 0, 'nothing is sent from a report that was not built');
    assert.equal(publisher.current.crossed, 0, 'a window is not crossed before its text exists');
    assert.deepEqual(
      publisher.current.pending.map((entry) => entry.window),
      [1],
      'the window is queued so the next attempt finds it',
    );
    assert.equal(publisher.current.pending[0]?.text, undefined, 'nothing was invented for the missing text');

    auditReadable = true;
    await publisher.note(100);
    assert.equal(delivered.length, 1, 'the queued window is built and delivered once the audit is readable');
    assert.match(delivered[0] ?? '', /transactions 1-100/);
    assert.equal(publisher.current.crossed, 1);
    assert.equal(publisher.current.pending.length, 0);
  } finally {
    state.cleanup();
  }
});

test('a restart delivers a window that was crossed but never reported', async () => {
  const state = tmpState();
  const records = Array.from({ length: 100 }, (_, index) => sentLine(`s${index + 1}`, START + index * 1_000));

  // The state a crash between "crossed" and "delivered" leaves behind.
  writeFileSync(
    state.path,
    JSON.stringify({ version: 1, crossed: 1, reported: [], pending: [] }, null, 2),
    'utf8',
  );

  const delivered: string[] = [];
  const publisher = new RollPublisher({
    statePath: state.path,
    readAudit: () => records.join('\n'),
    deliver: async (text) => {
      delivered.push(text);
    },
    baseline: 100,
    warn: () => undefined,
  });

  try {
    assert.equal(publisher.current.pending.length, 1, 'the crossed window is queued at startup');
    await publisher.note(100);
    assert.equal(delivered.length, 1, 'the missed window is delivered after the restart');
    assert.match(delivered[0] ?? '', /transactions 1-100/);
    assert.deepEqual(publisher.current.reported, [1]);
    assert.equal(publisher.current.pending.length, 0);

    await publisher.note(100);
    assert.equal(delivered.length, 1, 'it is delivered once, not on every note');
  } finally {
    state.cleanup();
  }
});
