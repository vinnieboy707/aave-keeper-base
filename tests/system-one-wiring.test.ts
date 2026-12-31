// PURPOSE: Test file that checks system one wiring.test for aave-keeper-base.
/**
 * Guard for the System 1 live submission wiring.
 *
 * These tests fail if the send gate ever opens by default, if it opens without
 * DRY_RUN=false plus the confirm flag plus a keeper key, if a closed gate lets
 * any transaction be built or sent, if a profitable candidate cannot be passed
 * to the FlashLiquidator executor as encoded calldata when the gate is open, or
 * if the inbound price webhook row stops reporting configured.
 */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { verifySubmissionReceipt, type DoubleTapReceipt } from '../src/executor-double-tap.js';
import {
  SYSTEM_ONE_CONFIRM_FLAG,
  SYSTEM_ONE_MODE,
  SYSTEM_ONE_OWNER,
  SYSTEM_ONE_SENDS,
  buildPriceFeedStatus,
  createSystemOneSender,
  systemOneSendGate,
  type ScoutCandidate,
  type SystemOneExecuteCall,
} from '../src/system-one.js';

const KEY_ENV = { DRY_RUN: 'false', PRIVATE_KEY: 'unit-test-value-not-a-key' } as NodeJS.ProcessEnv;
const HASH = `0x${'ab'.repeat(32)}`;

const CANDIDATE: ScoutCandidate = {
  route: {
    chain: 'ethereum',
    chainId: 1,
    pairId: 'ethereum:WETH/USDC',
    venue: 'ethereum-uniswap-v3-weth-usdc-500',
    lenderId: 'provider-1',
    direction: 'A->B',
  },
  key: 'ethereum:ethereum:WETH/USDC:ethereum-uniswap-v3-weth-usdc-500:provider-1:A->B',
  netUsd: 12.5,
  feesUsd: 1.5,
  flashLenderFeeUsd: 0.25,
  quoteId: 'q1',
  readAtUtc: '2026-12-29T01:26:00.000Z',
  block: '26720004',
  inputUsd: 500,
};

function goodReceipt(overrides: Partial<DoubleTapReceipt> = {}): DoubleTapReceipt {
  return {
    ok: true,
    txHash: HASH,
    owner: SYSTEM_ONE_OWNER,
    profitRecipient: SYSTEM_ONE_OWNER,
    repayAmountRaw: '100500',
    requiredRepayRaw: '100000',
    profitRaw: '500',
    ...overrides,
  };
}

test('send gate: closed by default even with DRY_RUN=false, confirm flag and a keeper key present', () => {
  assert.equal(SYSTEM_ONE_MODE, 'SHADOW');
  assert.equal(SYSTEM_ONE_SENDS, false);
  const gate = systemOneSendGate({ env: KEY_ENV, argv: [SYSTEM_ONE_CONFIRM_FLAG] });
  assert.equal(gate.open, false);
  assert.equal(gate.sends, false);
  assert.equal(gate.mode, 'SHADOW');
  assert.equal(gate.keeperKeyPresent, true);
  assert.equal(gate.dryRunFalse, true);
  assert.equal(gate.confirmed, true);
  assert.match(gate.reason, /SHADOW/);
  assert.equal(gate.reason.includes('unit-test-value-not-a-key'), false);
});

test('send gate: stays closed with allowOpen when any one of DRY_RUN=false, confirm flag or keeper key is missing', () => {
  const noDry = systemOneSendGate({ env: { PRIVATE_KEY: 'x' }, argv: [SYSTEM_ONE_CONFIRM_FLAG], allowOpen: true });
  assert.equal(noDry.open, false);
  assert.match(noDry.reason, /DRY_RUN must be exactly false/);
  const wrongDry = systemOneSendGate({ env: { DRY_RUN: 'true', PRIVATE_KEY: 'x' }, argv: [SYSTEM_ONE_CONFIRM_FLAG], allowOpen: true });
  assert.equal(wrongDry.open, false);
  const noConfirm = systemOneSendGate({ env: KEY_ENV, argv: [], allowOpen: true });
  assert.equal(noConfirm.open, false);
  assert.match(noConfirm.reason, /--confirm-send/);
  const noKey = systemOneSendGate({ env: { DRY_RUN: 'false' }, argv: [SYSTEM_ONE_CONFIRM_FLAG], allowOpen: true });
  assert.equal(noKey.open, false);
  assert.match(noKey.reason, /no keeper key/);
  const all = systemOneSendGate({ env: KEY_ENV, argv: [SYSTEM_ONE_CONFIRM_FLAG], allowOpen: true });
  assert.equal(all.open, true);
  assert.equal(all.sends, true);
  assert.equal(all.mode, 'LIVE');
});

test('sender: a closed gate refuses before any route is built or any transaction is sent', async () => {
  let sent = 0;
  let receipt = 0;
  const sender = createSystemOneSender({
    gate: () => systemOneSendGate({ env: KEY_ENV, argv: [SYSTEM_ONE_CONFIRM_FLAG] }),
    owner: SYSTEM_ONE_OWNER,
    contract: () => '0xb157626af1AFC4438222895540Fad665D97C807d',
    amount: () => 1_000_000n,
    minOut: () => 1_000_001n,
    deadline: () => 2_000_000_000n,
    sendTransaction: async () => {
      sent += 1;
      return { txHash: HASH };
    },
    readReceipt: async () => {
      receipt += 1;
      return goodReceipt();
    },
  });
  await assert.rejects(sender(CANDIDATE), /send gate closed/);
  assert.equal(sent, 0);
  assert.equal(receipt, 0);
});

test('sender: an open gate passes a profitable candidate to the executor as encoded calldata and returns the receipt', async () => {
  const calls: SystemOneExecuteCall[] = [];
  const sender = createSystemOneSender({
    gate: () => systemOneSendGate({ env: KEY_ENV, argv: [SYSTEM_ONE_CONFIRM_FLAG], allowOpen: true }),
    owner: SYSTEM_ONE_OWNER,
    contract: () => '0xb157626af1AFC4438222895540Fad665D97C807d',
    amount: () => 1_000_000n,
    minOut: () => 1_000_001n,
    deadline: () => 2_000_000_000n,
    sendTransaction: async (call) => {
      calls.push(call);
      return { txHash: HASH };
    },
    readReceipt: async (txHash) => goodReceipt({ txHash }),
  });
  const result = await sender(CANDIDATE);
  assert.equal(calls.length, 1);
  assert.equal(calls[0]?.chainId, 1);
  assert.equal(calls[0]?.to, '0xb157626af1AFC4438222895540Fad665D97C807d');
  assert.equal(calls[0]?.provider, 1);
  assert.match(calls[0]?.data ?? '', /^0x[0-9a-f]+$/);
  assert.ok((calls[0]?.data.length ?? 0) > 10);
  assert.equal(result.txHash, HASH);
  const verified = verifySubmissionReceipt(result, SYSTEM_ONE_OWNER);
  assert.equal(verified.ok, true);
});

test('sender: an open gate refuses an unknown venue, a missing contract and a bad tx hash without reading a receipt', async () => {
  const base = {
    gate: () => systemOneSendGate({ env: KEY_ENV, argv: [SYSTEM_ONE_CONFIRM_FLAG], allowOpen: true }),
    owner: SYSTEM_ONE_OWNER,
    contract: () => '0xb157626af1AFC4438222895540Fad665D97C807d' as const,
    amount: () => 1_000_000n,
    minOut: () => 1_000_001n,
    deadline: () => 2_000_000_000n,
  };
  let sent = 0;
  let receipts = 0;
  const unknownVenue = createSystemOneSender({
    ...base,
    sendTransaction: async () => {
      sent += 1;
      return { txHash: HASH };
    },
    readReceipt: async () => {
      receipts += 1;
      return goodReceipt();
    },
  });
  await assert.rejects(unknownVenue({ ...CANDIDATE, route: { ...CANDIDATE.route, venue: 'ethereum-curve' } }), /not venueA or venueB/);
  const noContract = createSystemOneSender({
    ...base,
    contract: () => undefined,
    sendTransaction: async () => {
      sent += 1;
      return { txHash: HASH };
    },
    readReceipt: async () => {
      receipts += 1;
      return goodReceipt();
    },
  });
  await assert.rejects(noContract(CANDIDATE), /no FlashLiquidator contract/);
  const badHash = createSystemOneSender({
    ...base,
    sendTransaction: async () => {
      sent += 1;
      return { txHash: 'not-a-hash' };
    },
    readReceipt: async () => {
      receipts += 1;
      return goodReceipt();
    },
  });
  await assert.rejects(badHash(CANDIDATE), /no transaction hash/);
  assert.equal(sent, 1);
  assert.equal(receipts, 0);
});

test('sender: a closed gate cannot be opened by the read-only runner default', async () => {
  const gate = systemOneSendGate({ env: KEY_ENV, argv: [SYSTEM_ONE_CONFIRM_FLAG, '--dry-run'] });
  assert.equal(gate.open, false);
  const sender = createSystemOneSender({
    gate: () => gate,
    owner: SYSTEM_ONE_OWNER,
    contract: () => '0xb157626af1AFC4438222895540Fad665D97C807d',
    amount: () => 1n,
    minOut: () => 1_000_001n,
    deadline: () => 1n,
    sendTransaction: async () => {
      throw new Error('sendTransaction must not be called');
    },
    readReceipt: async () => {
      throw new Error('readReceipt must not be called');
    },
  });
  await assert.rejects(sender(CANDIDATE), /send gate closed/);
});

test('inbound price webhook: the default feed status reports the /price route configured', () => {
  const status = buildPriceFeedStatus({
    env: {},
    readAt: '2026-12-29T01:26:00.000Z',
    aave: {},
    chainlink: {},
    venue: { chains: ['ethereum'], read: { status: 'LIVE', detail: 'ok', readAt: '2026-12-29T01:26:00.000Z' } },
  });
  const row = status.rows.find((entry) => entry.id === 'price-webhook');
  assert.ok(row);
  assert.equal(row.status, 'CONFIGURED');
  assert.match(row.detail, /\/price/);
  assert.match(row.detail, /report-only/);
});
