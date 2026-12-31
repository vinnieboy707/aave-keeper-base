// PURPOSE: Test file that checks abi db ops exports.test for aave-keeper-base.
/**
 * abi-db-ops-exports.test.ts — covers the exported ABI constants, the policy
 * snapshot insert and the ops table exemption list that had no test naming them.
 */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { borrowEvent, pathAllowlistAbi, uniswapFactoryAbi, uniswapPoolAbi } from '../src/abi.js';
import { SNAPSHOT_INSERT } from '../src/db.js';
import { EXEMPT_TABLES, unmonitoredTables } from '../src/ops.js';

test('pathAllowlistAbi exposes allowedPath(bytes32) view returns (bool)', () => {
  const fn = pathAllowlistAbi[0];
  assert.ok(fn, 'allowedPath entry exists');
  assert.equal(fn.name, 'allowedPath');
  assert.equal(fn.stateMutability, 'view');
  assert.equal(fn.inputs[0]?.type, 'bytes32');
  assert.equal(fn.outputs[0]?.type, 'bool');
});

test('uniswapFactoryAbi exposes getPool(tokenA, tokenB, fee) and uniswapPoolAbi exposes liquidity()', () => {
  const factory = uniswapFactoryAbi[0];
  assert.ok(factory, 'getPool entry exists');
  assert.equal(factory.name, 'getPool');
  assert.deepEqual(factory.inputs.map((i) => i.type), ['address', 'address', 'uint24']);
  assert.equal(factory.outputs[0]?.type, 'address');
  const pool = uniswapPoolAbi[0];
  assert.ok(pool, 'liquidity entry exists');
  assert.equal(pool.name, 'liquidity');
  assert.equal(pool.outputs[0]?.type, 'uint128');
});

test('borrowEvent is the Aave Borrow event with onBehalfOf indexed as the debt owner', () => {
  assert.equal(borrowEvent.type, 'event');
  if (borrowEvent.type !== 'event') return;
  assert.equal(borrowEvent.name, 'Borrow');
  const onBehalfOf = borrowEvent.inputs.find((i) => i.name === 'onBehalfOf');
  assert.ok(onBehalfOf, 'onBehalfOf input exists');
  assert.equal(onBehalfOf.indexed, true);
  assert.equal(onBehalfOf.type, 'address');
});

test('SNAPSHOT_INSERT writes every policy snapshot column with seven bound values', () => {
  assert.match(SNAPSHOT_INSERT, /insert into keeper\.policy_snapshots/);
  for (const column of ['day', 'repaid_usd_today', 'gas_usd_today', 'consecutive_failures', 'race_losses', 'halted', 'last_send_at']) {
    assert.ok(SNAPSHOT_INSERT.includes(column), `SNAPSHOT_INSERT names ${column}`);
  }
  assert.match(SNAPSHOT_INSERT, /values \(\$1, \$2, \$3, \$4, \$5, \$6, \$7\)/);
});

test('EXEMPT_TABLES names audit_archives with a reason and unmonitoredTables flags any unknown table', () => {
  assert.equal(typeof EXEMPT_TABLES.audit_archives, 'string');
  assert.ok((EXEMPT_TABLES.audit_archives ?? '').length > 10, 'audit_archives carries a written reason');
  assert.deepEqual(unmonitoredTables(['audit_archives', 'audit_lines', 'policy_snapshots']), []);
  assert.deepEqual(unmonitoredTables(['mystery_table']), ['mystery_table']);
});
