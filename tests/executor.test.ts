// PURPOSE: Test file that checks executor.test for aave-keeper-base.
/**
 * The executor's refusals, proven without a network.
 *
 * Eight tests, one per refusal name, plus the happy path and the structural
 * proof that the module cannot sign or broadcast. The RPC is a stub, so each
 * case asserts the exact code and the numbers that produced it.
 */
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { keccak256 } from 'viem';
import * as executor from '../src/executor.js';
import {
  planExecution,
  toChecksumAddress,
  type DeploymentRecord,
  type ExecutionRequest,
  type ExecutorRpc,
} from '../src/executor.js';

const CONTRACT = '0xb157626af1AFC4438222895540Fad665D97C807d';
const TOKEN = '0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913';
const OPERATOR = '0x7e0E77002DDb8482707086F9e3d97c8F9cd1350f';
const OTHER = '0x000000000000000000000000000000000000dEaD';
const CODE = '0x6001600155';
const CODE_HASH = keccak256(CODE);

function record(overrides: Partial<DeploymentRecord> = {}): DeploymentRecord {
  return {
    chainId: 8453,
    contract: CONTRACT,
    codeHash: CODE_HASH,
    codeBytes: 5,
    allowedDestinations: [OPERATOR],
    recordedAt: '2026-12-12',
    note: 'test record',
    ...overrides,
  };
}

function request(overrides: Partial<ExecutionRequest> = {}): ExecutionRequest {
  return {
    deployment: record(),
    token: { address: TOKEN, symbol: 'USDC', decimals: 6 },
    amount: '45.00',
    usdPerToken8: 100_000_000n,
    maxTradeUsd: 2_500n * 100_000_000n,
    ethUsd8: 146_997_810_767n,
    recipient: OPERATOR,
    gasLimit: 65_000n,
    gasHeadroom: 2n,
    ...overrides,
  };
}

interface Counts {
  chainId: number;
  code: number;
  balance: number;
  gasPrice: number;
  call: number;
}

function stub(overrides: Partial<ExecutorRpc> = {}): { rpc: ExecutorRpc; counts: Counts } {
  const counts: Counts = { chainId: 0, code: 0, balance: 0, gasPrice: 0, call: 0 };
  const rpc: ExecutorRpc = {
    chainId: async () => {
      counts.chainId += 1;
      return 8453n;
    },
    code: async () => {
      counts.code += 1;
      return CODE;
    },
    balance: async () => {
      counts.balance += 1;
      return 10n ** 18n;
    },
    gasPrice: async () => {
      counts.gasPrice += 1;
      return 6_000_000n;
    },
    call: async () => {
      counts.call += 1;
      return { ok: true, data: '0x01' };
    },
    answeredBy: () => 'stub.example',
    hosts: () => ['stub.example'],
    ...overrides,
  };
  return { rpc, counts };
}

test('bad_checksum: a lowercase contract address is refused before the chain is read', async () => {
  const { rpc, counts } = stub();
  const result = await planExecution(
    request({ deployment: record({ contract: CONTRACT.toLowerCase() }) }),
    rpc,
  );

  assert.equal(result.ok, false);
  assert.equal(result.ok === false ? result.code : '', 'bad_checksum');
  assert.match(result.ok === false ? result.message : '', /not EIP-55/);
  assert.match(result.ok === false ? result.message : '', new RegExp(CONTRACT));
  assert.equal(counts.chainId, 0, 'the checksum check must run before anything touches the chain');
});

test('wrong_chain: an RPC on another chain is refused with the id it answered', async () => {
  const { rpc } = stub({ chainId: async () => 1n });
  const result = await planExecution(request(), rpc);

  assert.equal(result.ok, false);
  assert.equal(result.ok === false ? result.code : '', 'wrong_chain');
  assert.match(result.ok === false ? result.message : '', /chain 1/);
  assert.equal(result.ok === false ? result.detail.expected : undefined, 8453);
});

test('contract_mismatch: missing code and a changed hash are both refused with both hashes', async () => {
  const missing = await planExecution(request(), stub({ code: async () => '0x' }).rpc);
  assert.equal(missing.ok, false);
  assert.equal(missing.ok === false ? missing.code : '', 'contract_mismatch');
  assert.match(missing.ok === false ? missing.message : '', /no code/);
  assert.equal(missing.ok === false ? missing.detail.expected : undefined, CODE_HASH);

  const changed = await planExecution(request(), stub({ code: async () => '0x6002' }).rpc);
  assert.equal(changed.ok, false);
  assert.equal(changed.ok === false ? changed.code : '', 'contract_mismatch');
  const message = changed.ok === false ? changed.message : '';
  assert.match(message, new RegExp(CODE_HASH));
  assert.match(message, new RegExp(keccak256('0x6002')));
});

test('amount_bad: too many decimals or a zero are refused, never rounded', async () => {
  const tooFine = await planExecution(request({ amount: '45.0000001' }), stub().rpc);
  assert.equal(tooFine.ok, false);
  assert.equal(tooFine.ok === false ? tooFine.code : '', 'amount_bad');
  assert.match(tooFine.ok === false ? tooFine.message : '', /7 decimals/);

  const zero = await planExecution(request({ amount: '0.00' }), stub().rpc);
  assert.equal(zero.ok, false);
  assert.equal(zero.ok === false ? zero.code : '', 'amount_bad');
  assert.match(zero.ok === false ? zero.message : '', /zero/);
});

test('over_cap: an amount above the 2500 USD per-trade cap is refused', async () => {
  const result = await planExecution(request({ amount: '2600.00' }), stub().rpc);

  assert.equal(result.ok, false);
  assert.equal(result.ok === false ? result.code : '', 'over_cap');
  assert.match(result.ok === false ? result.message : '', /2500/);
  assert.equal(result.ok === false ? result.detail.capUsd : undefined, '2500');
});

test('destination_not_allowed: a checksummed address off the allowlist is refused with both', async () => {
  const result = await planExecution(request({ recipient: OTHER }), stub().rpc);

  assert.equal(result.ok, false);
  assert.equal(result.ok === false ? result.code : '', 'destination_not_allowed');
  const message = result.ok === false ? result.message : '';
  assert.match(message, new RegExp(OTHER));
  assert.match(message, new RegExp(OPERATOR));
});

test('invalid cap: a zero or negative per-trade cap is refused instead of passing every amount', async () => {
  for (const maxTradeUsd of [0n, -1n]) {
    const result = await planExecution(request({ maxTradeUsd }), stub().rpc);
    assert.equal(result.ok, false);
    assert.equal(result.ok === false ? result.code : '', 'over_cap');
    assert.match(result.ok === false ? result.message : '', /per-trade cap is missing or not positive/);
  }
});

test('zero gas price: eth_gasPrice 0 is refused instead of passing the balance check', async () => {
  const { rpc } = stub({ gasPrice: async () => 0n });
  const result = await planExecution(request(), rpc);
  assert.equal(result.ok, false);
  assert.equal(result.ok === false ? result.code : '', 'insufficient_gas');
  assert.match(result.ok === false ? result.message : '', /eth_gasPrice returned 0/);
  assert.equal(result.ok === false ? result.detail.gasPriceWei : undefined, '0');
});

test('the executor script writes a refusal audit row for printed refusals and for a thrown stop', () => {
  const source = readFileSync(new URL('../scripts/executor.ts', import.meta.url), 'utf8');
  assert.ok(source.includes("import { appendAudit } from '../src/policy.js';"), 'scripts/executor.ts must import appendAudit');
  assert.ok(
    source.includes("appendAudit({ event: 'refusal', script: 'scripts/executor.ts', error: `${result.code}: ${result.message}` });"),
    'the printed refusal branch must write an audit row',
  );
  assert.ok(
    source.includes("appendAudit({ event: 'refusal', script: 'scripts/executor.ts', error: message });"),
    'the caught stop must write an audit row',
  );
});

test('insufficient_gas: a zero balance is refused with wei and USD on both sides', async () => {
  const result = await planExecution(request(), stub({ balance: async () => 0n }).rpc);

  assert.equal(result.ok, false);
  assert.equal(result.ok === false ? result.code : '', 'insufficient_gas');
  const detail = result.ok === false ? result.detail : {};
  assert.equal(detail.balanceWei, '0');
  assert.equal(detail.costWei, '780000000000');
  assert.equal(detail.shortfallWei, '780000000000');
  assert.match(String(detail.costUsd), /^\d+\.\d+$/);
  assert.match(result.ok === false ? result.message : '', /shortfall 780000000000 wei/);
});

test('simulation_reverted: the revert text is returned verbatim', async () => {
  const revert = 'execution reverted: ERC20: transfer amount exceeds balance';
  const result = await planExecution(request(), stub({ call: async () => ({ ok: false, error: revert }) }).rpc);

  assert.equal(result.ok, false);
  assert.equal(result.ok === false ? result.code : '', 'simulation_reverted');
  assert.equal(result.ok === false ? result.message : '', revert);
});

test('the module exports nothing that can sign or broadcast', () => {
  const source = readFileSync(new URL('../src/executor.ts', import.meta.url), 'utf8');
  for (const forbidden of [
    'eth_sendRawTransaction',
    'eth_sendTransaction',
    'sendTransaction',
    'privateKey',
    'privateKeyToAccount',
    'createWalletClient',
    'signTransaction',
    'signMessage',
  ]) {
    assert.equal(source.includes(forbidden), false, `src/executor.ts must not mention ${forbidden}`);
  }
  for (const name of Object.keys(executor)) {
    assert.equal(/sign|send|broadcast|wallet|privatekey/i.test(name), false, `export ${name} looks like it can move value`);
  }
});

test('the happy path builds the transfer, the plan and its own sha256', async () => {
  const { rpc } = stub();
  const result = await planExecution(request(), rpc);

  assert.equal(result.ok, true);
  if (!result.ok) return;
  const plan = result.plan;
  assert.equal(plan.chainId, 8453);
  assert.equal(plan.sender, OPERATOR);
  assert.equal(plan.recipient, OPERATOR);
  assert.equal(plan.token.address, TOKEN);
  assert.equal(plan.amount.units, '45000000');
  assert.equal(plan.amount.usd, '45');
  assert.equal(plan.simulation.ok, true);
  assert.equal(plan.transaction.to, TOKEN);
  assert.match(plan.transaction.data, /^0xa9059cbb/);
  assert.equal(plan.transaction.value, '0x0');

  const { sha256, ...body } = plan;
  assert.equal(createHash('sha256').update(JSON.stringify(body)).digest('hex'), sha256);
  assert.equal(toChecksumAddress(CONTRACT.toLowerCase()), CONTRACT);
});

test('the plan names the host that answered, and only that host', async () => {
  const { rpc } = stub({
    answeredBy: () => 'read.example',
    hosts: () => ['read.example'],
  });
  const result = await planExecution(request(), rpc);

  assert.equal(result.ok, true);
  if (!result.ok) return;
  assert.equal(result.plan.rpc.answeredBy, 'read.example');
  assert.deepEqual(result.plan.rpc.hosts, ['read.example']);
});
