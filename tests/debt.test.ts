// PURPOSE: Test file that checks debt.test for aave-keeper-base.
/**
 * The debt test: functions the integrity check found with no test call.
 *
 * Ordered the way the debt was ordered — the money path and the refusals first, then the reads that
 * decide where a tool connects, then formatting — and every test asserts behaviour, never existence.
 * The live catalog leg is proven here too, without a live connection: the query text, the `apikey`
 * header and the schema profile are the contract, and a missing variable still says `not run`.
 */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { describe, it } from 'node:test';

import { ACCESS, newSessionId } from '../src/access.js';
import { databaseSsl, databaseTarget, databaseUrl, statementTimeout } from '../src/dburl.js';
import { describeFatal } from '../src/fatal.js';
import { formatDuration } from '../src/headstart.js';
import { HEARTBEAT_PATH, heartbeatPath } from '../src/heartbeat.js';
import { buildMap, deadExports, readLedger, run } from '../src/integrity.js';
import { checkAddress } from '../src/executor.js';
import { mapLimit } from '../src/limit.js';
import { keeperVersion } from '../src/loop.js';
import { group } from '../src/roll.js';
import type { FlashProviderKind } from '../src/flash-universe.js';
import { providerIdForKind } from '../src/route-encode.js';
import { monotonicNowMs } from '../src/timing.js';

describe('the money path', () => {
  it('maps each flash provider kind to its on-chain id, and an unshipped kind to nothing', () => {
    const aave = providerIdForKind('aave-v3');
    const balancer = providerIdForKind('balancer-v2');
    const morpho = providerIdForKind('morpho-blue');
    const v4 = providerIdForKind('uniswap-v4');
    for (const id of [aave, balancer, morpho, v4]) assert.equal(typeof id, 'number');
    assert.equal(new Set([aave, balancer, morpho, v4]).size, 4, 'no two providers share an id');
    assert.equal(v4, 14, 'Uniswap V4 is provider id 14');
    assert.equal(providerIdForKind('curve' as FlashProviderKind), undefined, 'a kind the universe does not know has no id');
  });

  it('keeps result order and never runs more than the limit at once', async () => {
    let active = 0;
    let peak = 0;
    const items = [1, 2, 3, 4, 5, 6, 7];
    const out = await mapLimit(items, 3, async (item) => {
      active += 1;
      peak = Math.max(peak, active);
      await new Promise<void>((resolve) => setTimeout(resolve, 5));
      active -= 1;
      return item * 10;
    });
    assert.deepEqual(out, items.map((item) => item * 10));
    assert.ok(peak <= 3, `peak concurrency was ${peak}`);
    assert.ok(peak >= 2, 'the limit is used, not serialised');
  });

  it('propagates a failed item instead of returning a hole', async () => {
    await assert.rejects(
      mapLimit([1, 2, 3], 2, async (item) => {
        if (item === 2) throw new Error('item 2 refused');
        return item;
      }),
      /item 2 refused/,
    );
  });
});

describe('safety refusals and reads', () => {
  it('refuses a missing or non-postgres connection string by name', () => {
    assert.throws(() => databaseUrl({}), /DATABASE_URL is not set/);
    assert.throws(() => databaseUrl({ DATABASE_URL: 'https://example.com/db' }), /must be a postgres:\/\//);
    assert.equal(databaseUrl({ DATABASE_URL: 'postgres://u:p@db.example.com:5432/keeper' }), 'postgres://u:p@db.example.com:5432/keeper');
  });

  it('reports the target without the credentials', () => {
    const target = databaseTarget('postgres://user:secret@db.example.com:6543/keeper');
    assert.equal(target, 'db.example.com:6543/keeper');
    assert.ok(!target.includes('secret'));
  });

  it('defaults to a verified certificate and refuses an unknown mode', () => {
    assert.deepEqual(databaseSsl({}), { rejectUnauthorized: true });
    assert.deepEqual(databaseSsl({ DATABASE_SSL: 'no-verify' }), { rejectUnauthorized: false });
    assert.equal(databaseSsl({ DATABASE_SSL: 'disable' }), false);
    assert.throws(() => databaseSsl({ DATABASE_SSL: 'maybe' }), /must be verify, no-verify or disable/);
  });

  it('bounds the statement timeout', () => {
    assert.equal(statementTimeout({}), 30_000);
    assert.equal(statementTimeout({ DATABASE_STATEMENT_TIMEOUT_MS: '5000' }), 5000);
    assert.throws(() => statementTimeout({ DATABASE_STATEMENT_TIMEOUT_MS: '10' }), /between 1000 and 600000/);
    assert.throws(() => statementTimeout({ DATABASE_STATEMENT_TIMEOUT_MS: 'abc' }), /between 1000 and 600000/);
  });

  it('describes a fatal error in one line, whatever it was thrown as', () => {
    assert.equal(describeFatal(new Error('boom\nstack line')), 'boom');
    assert.equal(describeFatal('a bare string'), 'a bare string');
    assert.equal(describeFatal(42), '42');
  });

  it('mints a long, unique, hex session id', () => {
    const id = newSessionId();
    assert.match(id, /^[0-9a-f]+$/);
    assert.equal(id.length, ACCESS.sessionBytes * 2);
    const ids = new Set(Array.from({ length: 50 }, () => newSessionId()));
    assert.equal(ids.size, 50, 'no repeat in fifty sessions');
  });

  it('reads a monotonic clock that never goes backwards', () => {
    const first = monotonicNowMs();
    const second = monotonicNowMs();
    assert.ok(Number.isFinite(first));
    assert.ok(second >= first);
  });
});

describe('formatting', () => {
  it('groups thousands and keeps the sign', () => {
    assert.equal(group(0n), '0');
    assert.equal(group(999n), '999');
    assert.equal(group(1000n), '1,000');
    assert.equal(group(1234567n), '1,234,567');
    assert.equal(group(-1234567n), '-1,234,567');
  });
});

describe('the live catalog leg', () => {
  const KEY = 'sb_secret_test-value-not-real-000000000000';
  const URL_BASE = 'https://project.supabase.co';

  async function withEnv<T>(pairs: Record<string, string>, body: () => Promise<T>): Promise<T> {
    const saved: Record<string, string | undefined> = {};
    for (const [name, value] of Object.entries(pairs)) {
      saved[name] = process.env[name];
      process.env[name] = value;
    }
    try {
      return await body();
    } finally {
      for (const [name, value] of Object.entries(saved)) {
        if (value === undefined) delete process.env[name];
        else process.env[name] = value;
      }
    }
  }

  it('asks information_schema read-only, with the key on the apikey header and the schema profile', async () => {
    const calls: { url: string; init: { method: string; headers: Record<string, string> } }[] = [];
    const result = await withEnv({ SUPABASE_URL: URL_BASE, SUPABASE_SECRET_KEY: KEY }, () =>
      run({
        live: true,
        fetchImpl: async (url, init) => {
          calls.push({ url, init });
          return { ok: true, status: 200, json: async () => [] };
        },
      }),
    );
    const call = calls[0];
    assert.ok(call, 'the leg asked');
    assert.equal(call.url, `${URL_BASE}/rest/v1/tables?select=table_name&table_schema=eq.keeper&order=table_name.asc`);
    assert.equal(call.init.method, 'GET');
    assert.equal(call.init.headers.apikey, KEY);
    assert.equal(call.init.headers['accept-profile'], 'information_schema');
    assert.ok(!call.url.includes(KEY), 'the key is never in the url');
    assert.equal(result.live.status, 'fail', 'an empty catalog is a failure, not a pass');
    assert.ok(result.live.problems.length > 0);
    assert.ok(result.live.problems.every((problem) => problem.rule === 'live-table'));
    assert.ok(!JSON.stringify(result.live).includes(KEY), 'no key in what is reported');
  });

  it('passes only when every declared table is in the catalog', async () => {
    const sql = readFileSync('db/schema.sql', 'utf8');
    const names = [
      ...[...sql.matchAll(/create table if not exists (?:keeper\.)?(\w+)/g)].map((match) => match[1]),
      ...[...sql.matchAll(/create or replace view (?:keeper\.)?(\w+)/g)].map((match) => match[1]),
    ].filter((name): name is string => name !== undefined && name !== '');
    const result = await withEnv({ SUPABASE_URL: URL_BASE, SUPABASE_SECRET_KEY: KEY }, () =>
      run({ live: true, fetchImpl: async () => ({ ok: true, status: 200, json: async () => names.map((table_name) => ({ table_name })) }) }),
    );
    assert.deepEqual(result.live.problems, []);
    assert.equal(result.live.status, 'pass');
  });

  it('says not run when the project or the key is absent, and never green', async () => {
    const result = await withEnv({ SUPABASE_URL: '', SUPABASE_SECRET_KEY: '' }, () =>
      run({ live: true, fetchImpl: async () => ({ ok: false, status: 500, json: async () => ({}) }) }),
    );
    assert.equal(result.live.status, 'not run');
    assert.match(result.live.why ?? '', /SUPABASE_URL and SUPABASE_SECRET_KEY/);
  });

  it('says not run when the project does not serve information_schema', async () => {
    const result = await withEnv({ SUPABASE_URL: URL_BASE, SUPABASE_SECRET_KEY: KEY }, () =>
      run({ live: true, fetchImpl: async () => ({ ok: false, status: 404, json: async () => ({}) }) }),
    );
    assert.equal(result.live.status, 'not run');
    assert.match(result.live.why ?? '', /HTTP 404/);
    assert.match(result.live.why ?? '', /information_schema/);
  });
});

describe('reads that do not need a network', () => {
  it('names an export nothing calls, and gives its name in the ledger form', () => {
    const root = 'fixtures/integrity/dead-export';
    const problems = deadExports(root, buildMap(root));
    assert.equal(problems.length, 1);
    assert.equal(problems[0]?.rule, 'dead-export');
    assert.equal(problems[0]?.name, 'src/lonely.ts#neverCalled');
    assert.deepEqual(deadExports('.', buildMap('.')), [], 'this repository has no dead export left');
  });

  it('reads a ledger it can parse, and an absent one as empty', () => {
    const absent = readLedger('fixtures/integrity/dead-export');
    assert.deepEqual(absent.deadExports, []);
    assert.deepEqual(absent.untested, []);
    const real = readLedger('.');
    assert.ok(Array.isArray(real.untested));
    assert.ok(real.contradictions.length === 0, 'no contradiction is ever declared');
  });

  it('reports the version from the package the process runs in', () => {
    const version = (JSON.parse(readFileSync('package.json', 'utf8')) as { version: string }).version;
    assert.equal(keeperVersion(), version);
  });

  it('formats a duration in minutes below an hour, hours above it, and never a negative', () => {
    assert.equal(formatDuration(0), '0 min');
    assert.equal(formatDuration(90_000), '2 min');
    assert.equal(formatDuration(-5_000), '0 min');
    assert.equal(formatDuration(3_600_000), '1.0 h');
    assert.equal(formatDuration(5_400_000), '1.5 h');
  });

  it('takes the heartbeat path from the environment, and the default when unset', () => {
    assert.equal(heartbeatPath({}), HEARTBEAT_PATH);
    assert.equal(heartbeatPath({ KEEPER_HEARTBEAT_FILE: ' /tmp/beat.json ' }), '/tmp/beat.json');
  });

  it('accepts a checksum address and refuses a bad one by code', () => {
    assert.deepEqual(checkAddress('0x52908400098527886E0F7030069857D2E4169EE7', 'wallet'), {
      ok: true,
      address: '0x52908400098527886E0F7030069857D2E4169EE7',
    });
    const short = checkAddress('0x1234', 'wallet');
    assert.equal(short.ok, false);
    assert.equal(short.ok === false ? short.code : '', 'bad_checksum');
    const lower = checkAddress('0x52908400098527886e0f7030069857d2e4169ee7', 'wallet');
    assert.equal(lower.ok, false);
    assert.match(lower.ok === false ? lower.message : '', /EIP-55/);
  });
});
