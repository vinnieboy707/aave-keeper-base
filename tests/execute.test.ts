// PURPOSE: Test file that checks execute.test for aave-keeper-base.
import assert from 'node:assert/strict';
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import type { Address, Hex } from 'viem';
import { keeperPreSendReads, preSendPreparedGuard, type PreSendReads } from '../src/bundle-preflight.js';
import type { SigningAuthority } from '../src/caps.js';
import type { KeeperClient, KeeperWallet } from '../src/chain.js';
import type { Config } from '../src/config.js';
import { act, minProfitUnits, sendAndCharge } from '../src/execute.js';
import { encodePath, pathHash } from '../src/flash.js';
import { lenderSourceFor } from '../src/loan-source.js';
import { freshState, loadPolicy, recordSend } from '../src/policy.js';
import type { FeeBid } from '../src/gas-bid.js';
import { readLenderLiveBalance, type Opportunity } from '../src/market.js';
import { realClient, realWallet, testConfig, withOverrides } from './helpers/chain-double.js';

/** A priced bid: a real send carries one, and a send without one is refused. */
function pricedBid(): FeeBid {
  return {
    maxFeePerGas: 1_000_000n,
    maxPriorityFeePerGas: 100_000n,
    worstCaseGasUsd: 1,
    worstCaseNetUsd: 100,
    ethUsd: 1_474.87,
  };
}

const policy = loadPolicy('policy.json');
// Direct-mode tests exercise the wallet path; production policy requires flash funding.
const directPolicy = { ...policy, requireFlashFunding: false };
const directAuthority: SigningAuthority = { policy: directPolicy, state: freshState(0) };

function opportunity(overrides: Partial<Opportunity> = {}): Opportunity {
  return {
    user: '0x10dB61129e4F3D173Ad9212295C73B6940493b24',
    healthFactor: 0.98,
    debtAsset: { symbol: 'WETH', address: '0x4200000000000000000000000000000000000006' },
    collateralAsset: { symbol: 'USDC', address: '0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913' },
    debtToCover: 10n ** 18n,
    debtToCoverUsd: 3000,
    bonusBps: 500,
    grossBonusUsd: 150,
    gasUsd: 1,
    ethUsd: 3000,
    slippageUsd: 9,
    netUsd: 140,
    walletBalance: 0n,
    affordable: false,
    loanSource: 'balancer-v2',
    ...overrides,
  };
}

test('the removed floor converts to zero debt-asset units (m321)', () => {
  assert.equal(policy.minProfitOverGasUsd, 0);
  const units = minProfitUnits(policy, opportunity());
  assert.equal(units, 0n);
});

test('gas and margin no longer create profit units above the zero line (m321)', () => {
  assert.equal(minProfitUnits(policy, opportunity({ gasUsd: 2 })), 0n);
  assert.equal(minProfitUnits(policy, opportunity({ gasUsd: 0, l1FeeUsd: 0 })), 0n);
});

test('refuses a positive margin because the floor above zero is removed (m321)', () => {
  assert.throws(
    () => minProfitUnits({ ...policy, minProfitOverGasUsd: 0.01 }, opportunity()),
    /minProfitOverGasUsd must be 0/,
  );
});

test('a simulation-time failure does not consume the daily budget', async () => {
  // The common case: another keeper landed first, so the pre-send simulation
  // reverts. No gas was spent, so the budget must not be charged.
  let state = freshState(0);
  let charges = 0;

  await assert.rejects(
    sendAndCharge(
      async () => {
        throw new Error('execution reverted: HealthFactorNotBelowThreshold()');
      },
      () => {
        charges += 1;
        state = recordSend(state, opportunity(), 0);
      },
    ),
    /HealthFactorNotBelowThreshold/,
  );

  assert.equal(charges, 0);
  assert.equal(state.repaidUsdToday, 0);
});

test('a broadcast transaction charges the daily budget exactly once', async () => {
  let state = freshState(0);
  let charges = 0;

  const sent = await sendAndCharge(
    async () => ({ hash: '0xabc123' as Hex, spendGasUsd: 0 }),
    () => {
      charges += 1;
      state = recordSend(state, opportunity(), 0);
    },
  );

  assert.equal(sent?.hash, '0xabc123');
  assert.equal(charges, 1);
  assert.equal(state.repaidUsdToday, 3000);
});

test('a dry run result charges nothing', async () => {
  let charges = 0;
  const sent = await sendAndCharge(
    async () => undefined,
    () => {
      charges += 1;
    },
  );

  assert.equal(sent, undefined);
  assert.equal(charges, 0);
});

test('returns zero when there is no debt to cover', () => {
  const units = minProfitUnits(policy, opportunity({ debtToCover: 0n, debtToCoverUsd: 0 }));
  assert.equal(units, 0n);
});

const WALLET = '0x00000000000000000000000000000000000000aa' as Address;
const FLASH = '0xeD36Fb8eb38804bf3E9685aeEc9190E36BDeC0Fa' as Address;
const POOL = '0x00000000000000000000000000000000000000bb' as Address;

interface FakeClientOptions {
  chainId?: number;
  operator?: Address;
  nonces?: number[];
  balanceWei?: bigint;
  callFails?: boolean;
  allowance?: bigint;
  l1FeeWei?: bigint;
  blockNumber?: number;
  /** Live debt-asset balance the chosen lender returns on the pre-sign re-read. */
  lenderHeld?: bigint;
  /** Named events, in the order the client or wallet saw them. */
  events?: string[];
}

/** One typed stand-in client; the cast lives here, not in a new test double. */
function fakeClient(options: FakeClientOptions = {}): KeeperClient {
  const nonces = options.nonces ?? [];
  let nonceIndex = 0;
  const nextNonce = (): number => {
    const value = nonces[Math.min(nonceIndex, nonces.length - 1)];
    nonceIndex += 1;
    return value ?? 7;
  };
  return withOverrides(realClient(), {
    getChainId: async () => options.chainId ?? 1,
    getBlockNumber: async () => BigInt(options.blockNumber ?? 100),
    getCode: async () => '0x6000' as Hex,
    getTransactionCount: async () => nextNonce(),
    getBalance: async () => options.balanceWei ?? 10n ** 18n,
    readContract: async (args: { address?: Address; functionName: string; args?: readonly unknown[] }) => {
      const fn = args.functionName;
      if (fn === 'operator') return options.operator ?? WALLET;
      if (fn === 'allowance') return options.allowance ?? 0n;
      if (fn === 'getL1Fee') return options.l1FeeWei ?? 0n;
      if (fn === 'getPool') return '0x00000000000000000000000000000000000000ee' as Address;
      if (fn === 'liquidity') return 10n ** 18n;
      if (fn === 'balanceOf') {
        options.events?.push('balanceOf');
        return options.lenderHeld ?? 10n ** 30n;
      }
      throw new Error(`unscripted read ${fn}`);
    },
    simulateContract: async (args: {
      address?: Address;
      functionName?: string;
      maxFeePerGas?: bigint;
      maxPriorityFeePerGas?: bigint;
    }) => ({
      request: {
        to: args.address,
        functionName: args.functionName,
        data: '0x' as Hex,
        ...(args.maxFeePerGas === undefined ? {} : { maxFeePerGas: args.maxFeePerGas }),
        ...(args.maxPriorityFeePerGas === undefined ? {} : { maxPriorityFeePerGas: args.maxPriorityFeePerGas }),
      },
    }),
    call: async () => {
      options.events?.push('call');
      if (options.callFails === true) throw new Error('execution reverted: HealthFactorNotBelowThreshold()');
      return { data: '0x' as Hex };
    },
    waitForTransactionReceipt: async () => ({ status: 'success' }),
  });
}

interface FakeWriteRequest {
  functionName?: string;
  args?: readonly unknown[];
  gas?: bigint;
  maxFeePerGas?: bigint;
  maxPriorityFeePerGas?: bigint;
}

function fakeWallet(onWrite?: (request: FakeWriteRequest) => void): KeeperWallet {
  return withOverrides(realWallet(), {
    account: { address: WALLET },
    writeContract: async (request: FakeWriteRequest) => {
      onWrite?.(request);
      return '0xabc123' as Hex;
    },
  });
}

function fakeConfig(values: Partial<Config> = {}): Config {
  return testConfig({
    chainId: 1,
    gasLimit: 1_000_000n,
    poolAddress: POOL,
    swapFeeTiers: [500],
    weth: '0x4200000000000000000000000000000000000006' as Address,
    swapFactory: '0x00000000000000000000000000000000000000ff' as Address,
    ...values,
  });
}

async function flashSend(client: KeeperClient, wallet: KeeperWallet, overrides: Partial<Config> = {}): Promise<void> {
  const cfg = fakeConfig({ flashLiquidator: FLASH, ...overrides });
  const authority: SigningAuthority = { policy, state: freshState(0) };
  await act(cfg, client, wallet, authority, opportunity({ affordable: true }), true, pricedBid());
}

function rawReads(overrides: { chainId?: number; operator?: Address; nonce?: number; balanceWei?: bigint } = {}): PreSendReads {
  return {
    chainId: async () => overrides.chainId ?? 1,
    code: async () => '0x6000' as Hex,
    operator: async () => overrides.operator ?? WALLET,
    nonce: async () => overrides.nonce ?? 7,
    balance: async () => overrides.balanceWei ?? 10n ** 18n,
    lenderBalance: async () => 10n ** 30n,
  };
}

function balancerSource() {
  const source = lenderSourceFor(1, 'balancer-v2');
  if (source === undefined) throw new Error('no balancer-v2 source on chain 1');
  return source;
}

async function rawPreparedSend(
  reads: PreSendReads,
  simulate: () => Promise<Hex> = async () => '0x' as Hex,
  reserveWei?: bigint,
): Promise<void> {
  await preSendPreparedGuard({
    expectedChainId: 1,
    contract: FLASH,
    signer: WALLET,
    nonce: 7,
    gasBid: 650_000n,
    gasLimit: 1_000_000n,
    maxFeePerGas: 1_000_000n,
    reserveWei,
    lender: {
      source: balancerSource(),
      debtAsset: opportunity().debtAsset.address,
      debtAssetSymbol: opportunity().debtAsset.symbol,
      amount: opportunity().debtToCover,
    },
    simulate: () => simulate(),
    reads,
  });
}

async function directSend(client: KeeperClient, wallet: KeeperWallet): Promise<void> {
  const cfg = fakeConfig({ poolAddress: POOL });
  await act(cfg, client, wallet, directAuthority, opportunity({ affordable: true, debtToCover: 7n }), true, pricedBid());
}

test('act refuses a direct send at the signing boundary while policy requires flash funding', async () => {
  const cfg = fakeConfig({ poolAddress: POOL });
  await assert.rejects(
    act(cfg, fakeClient(), fakeWallet(), { policy, state: freshState(0) }, opportunity({ affordable: true, debtToCover: 7n }), true, pricedBid()),
    /send refused \(requireFlashFunding\)/,
  );
});

test('direct mode approves exactly the repayment, never an unlimited allowance', async () => {
  // The approve is a real transaction, sent before the liquidation is simulated,
  // so it must survive a failed liquidation without handing the Pool the wallet's
  // whole balance. `maxUint256` here was an unbounded approval with no test.
  const approved: bigint[] = [];
  const client = fakeClient({ allowance: 0n });
  const wallet = fakeWallet((request) => {
    if (request.functionName === 'approve') approved.push(request.args?.[1] as bigint);
  });
  await directSend(client, wallet);

  assert.deepEqual(approved, [7n]);
});

test('direct mode does not send the approve when the signer cannot pay approve gas plus the swap', async () => {
  // One transaction costs cfg.gasLimit * maxFeePerGas = 1e12 wei. This balance
  // pays the swap alone but not the approve plus the swap.
  const writes: string[] = [];
  const client = fakeClient({ allowance: 0n, balanceWei: 1_500_000_000_000n });
  const wallet = fakeWallet((request) => {
    writes.push(request.functionName ?? 'unknown');
  });
  await assert.rejects(directSend(client, wallet));
  assert.deepEqual(writes, [], 'no approve was signed or sent');
});

test('the direct approve gas refusal names the failed gas check and the full path cost', async () => {
  const client = fakeClient({ allowance: 0n, balanceWei: 1_500_000_000_000n });
  const wallet = fakeWallet();
  await assert.rejects(
    directSend(client, wallet),
    /send refused \(gas\): the signer holds 1500000000000 wei, under the 2000000000000 wei this attempt can cost/,
  );
});

test('direct mode sends the approve then the swap in order', async () => {
  const order: string[] = [];
  const client = fakeClient({ allowance: 0n });
  const wallet = fakeWallet((request) => {
    order.push(request.functionName ?? 'unknown');
  });
  await directSend(client, wallet);
  assert.deepEqual(order, ['approve', 'liquidationCall']);
});

test('direct mode pins the approve gas limit and fee fields from the bid', async () => {
  const requests: FakeWriteRequest[] = [];
  const client = fakeClient({ allowance: 0n });
  const wallet = fakeWallet((request) => requests.push(request));
  await directSend(client, wallet);
  const approve = requests.find((request) => request.functionName === 'approve');
  assert.ok(approve !== undefined, 'the approve was sent');
  const bid = pricedBid();
  assert.equal(approve.gas, 1_000_000n, 'the approve carries the configured gas limit');
  assert.equal(approve.maxFeePerGas, bid.maxFeePerGas, 'the approve carries the bid max fee');
  assert.equal(approve.maxPriorityFeePerGas, bid.maxPriorityFeePerGas, 'the approve carries the bid priority fee');
});

test('the normal flash send runs the fresh pre-send guard before writeContract', async () => {
  let writes = 0;
  const wallet = fakeWallet(() => {
    writes += 1;
  });
  await flashSend(fakeClient(), wallet);
  assert.equal(writes, 1, 'a passing guard still reaches writeContract once');
});

test('the normal flash send refuses lender_capacity when the chosen lender live balance falls below the trade size', async () => {
  const events: string[] = [];
  let writes = 0;
  const client = fakeClient({ lenderHeld: 10n ** 18n - 1n, events });
  const wallet = fakeWallet(() => {
    writes += 1;
    events.push('writeContract');
  });
  await assert.rejects(
    flashSend(client, wallet),
    /send refused \(lender_capacity\): the chosen lender balancer-v2 holds 999999999999999999 WETH, below the 1000000000000000000 WETH this trade needs/,
  );
  assert.equal(writes, 0, 'nothing was signed or sent when the live lender balance was short');
  const balanceAt = events.indexOf('balanceOf');
  const callAt = events.indexOf('call');
  assert.ok(balanceAt >= 0, 'the chosen lender balance was re-read');
  assert.ok(callAt >= 0 && balanceAt > callAt, 'the lender balance is re-read after the fresh simulation, immediately before signing');
});

test('the normal flash send refuses a code hash mismatch before writeContract', async () => {
  let writes = 0;
  const wallet = fakeWallet(() => {
    writes += 1;
  });
  await assert.rejects(
    flashSend(fakeClient(), wallet, { flashLiquidatorCodeHash: `0x${'ab'.repeat(32)}` }),
    /send refused \(contract-code\): the code at .* hashes to 0x[0-9a-f]{64}, expected 0xabab/,
  );
  assert.equal(writes, 0, 'nothing was signed or sent');
});

test('the normal flash send refuses a wrong chain id before writeContract', async () => {
  let writes = 0;
  const wallet = fakeWallet(() => {
    writes += 1;
  });
  await assert.rejects(flashSend(fakeClient({ chainId: 8453 }), wallet), /send refused \(chain\): the RPC reports chain 8453, expected 1/);
  assert.equal(writes, 0, 'nothing was signed or sent');
});

test('the normal flash send refuses a non-operator signer before writeContract', async () => {
  let writes = 0;
  const wallet = fakeWallet(() => {
    writes += 1;
  });
  await assert.rejects(
    flashSend(fakeClient({ operator: '0x00000000000000000000000000000000000000cc' as Address }), wallet),
    /send refused \(operator\): the signing key is .* as operator/,
  );
  assert.equal(writes, 0, 'nothing was signed or sent');
});

test('the normal flash send refuses a nonce mismatch before writeContract', async () => {
  let writes = 0;
  const wallet = fakeWallet(() => {
    writes += 1;
  });
  await assert.rejects(
    flashSend(fakeClient({ nonces: [7, 8] }), wallet),
    /send refused \(nonce\): the payload carries nonce 7, but the chain says 8 is next/,
  );
  assert.equal(writes, 0, 'nothing was signed or sent');
});

test('the normal flash send refuses a fresh simulation revert before writeContract', async () => {
  let writes = 0;
  const wallet = fakeWallet(() => {
    writes += 1;
  });
  await assert.rejects(
    flashSend(fakeClient({ callFails: true }), wallet),
    /send refused \(simulate\): the signed call reverts: execution reverted: HealthFactorNotBelowThreshold/,
  );
  assert.equal(writes, 0, 'nothing was signed or sent');
});

test('the raw pre-signed send runs the fresh pre-send guard', async () => {
  await rawPreparedSend(rawReads());
});

test('keeperPreSendReads reads chain, code, operator, nonce, balance and lender balance through the client', async () => {
  const reads = keeperPreSendReads(fakeClient({ operator: WALLET }));
  assert.equal(await reads.chainId(), 1);
  assert.equal(await reads.code(FLASH), '0x6000');
  assert.equal(await reads.operator(FLASH), WALLET);
  assert.equal(await reads.nonce(WALLET), 7);
  assert.equal(await reads.balance(WALLET), 10n ** 18n);
  assert.equal(await reads.lenderBalance(balancerSource(), opportunity().debtAsset.address), 10n ** 30n);
});

test('readLenderLiveBalance reads the chosen lender own live balance without the quote cache', async () => {
  const held = await readLenderLiveBalance(fakeClient({ lenderHeld: 123n }), balancerSource(), opportunity().debtAsset.address);
  assert.equal(held, 123n);
});

test('the raw pre-signed send refuses a wrong chain id', async () => {
  await assert.rejects(rawPreparedSend(rawReads({ chainId: 8453 })), /send refused \(chain\): the RPC reports chain 8453, expected 1/);
});

test('the raw pre-signed send refuses a non-operator signer', async () => {
  await assert.rejects(
    rawPreparedSend(rawReads({ operator: '0x00000000000000000000000000000000000000cc' as Address })),
    /send refused \(operator\): the signing key is .* as operator/,
  );
});

test('the raw pre-signed send refuses a nonce mismatch', async () => {
  await assert.rejects(
    rawPreparedSend(rawReads({ nonce: 9 })),
    /send refused \(nonce\): the payload carries nonce 7, but the chain says 9 is next/,
  );
});

test('the raw pre-signed send refuses a simulation revert', async () => {
  await assert.rejects(
    rawPreparedSend(rawReads(), async () => {
      throw new Error('execution reverted: PathNotAllowed');
    }),
    /send refused \(simulate\): the signed call reverts: execution reverted: PathNotAllowed/,
  );
});

test('the raw pre-signed send enforces the operator gas reserve', async () => {
  const gasCost = 650_000n * 1_000_000n;
  await assert.rejects(
    rawPreparedSend(rawReads({ balanceWei: gasCost + 999n }), undefined, 1_000n),
    /plus the 1000 wei reserve/,
  );
});

test('a live flash send with no wallet refuses instead of looking like a dry run', async () => {
  const cfg = fakeConfig({ flashLiquidator: FLASH });
  await assert.rejects(
    act(cfg, fakeClient(), undefined, { policy, state: freshState(0) }, opportunity({ affordable: true }), true, pricedBid()),
    /send refused \(wallet\): no signer key/,
  );
});

test('a live direct send with no wallet refuses instead of looking like a dry run', async () => {
  const cfg = fakeConfig({ poolAddress: POOL });
  await assert.rejects(
    act(cfg, fakeClient(), undefined, directAuthority, opportunity({ affordable: true, debtToCover: 7n }), true, pricedBid()),
    /send refused \(wallet\): no signer key/,
  );
});

test('a dry run with no wallet still returns undefined and does not throw', async () => {
  const cfg = fakeConfig({ flashLiquidator: FLASH });
  const result = await act(cfg, fakeClient(), undefined, { policy, state: freshState(0) }, opportunity(), false);
  assert.equal(result, undefined);
});

test('the flash pre-send guard keeps the operator reserve in the signer balance', async () => {
  const cfg = fakeConfig({ flashLiquidator: FLASH, minSignerEthWei: 10n ** 16n });
  const client = fakeClient({ balanceWei: 10n ** 15n });
  await assert.rejects(
    act(cfg, client, fakeWallet(), { policy, state: freshState(0) }, opportunity({ affordable: true }), true, pricedBid()),
    /plus the .* wei reserve/,
  );
});

test('every execute pre-send guard passes the operator reserve, and the keeper raw guard does too', () => {
  const execute = readFileSync('src/execute.ts', 'utf8');
  const reserves = [...execute.matchAll(/reserveWei: cfg\.minSignerEthWei/g)];
  assert.equal(reserves.length, 3, 'approve, flash liquidate and direct liquidationCall all pass the reserve');
  const keeper = readFileSync('src/keeper.ts', 'utf8');
  const callAt = keeper.indexOf('preSendPreparedGuard(');
  assert.ok(callAt >= 0, 'the keeper calls preSendPreparedGuard');
  const block = keeper.slice(callAt, callAt + 900);
  assert.match(block, /reserveWei:\s*cfg\.minSignerEthWei/, 'the raw pre-signed guard passes the operator reserve');
});

test('F4: an armed send rejection writes a refused audit line and a refused attempt row', () => {
  const keeper = readFileSync('src/keeper.ts', 'utf8');
  const catchAt = keeper.indexOf("pre-signed send rejected, falling back to simulation");
  assert.ok(catchAt >= 0, 'the armed rejection catch is in the keeper');
  const block = keeper.slice(catchAt - 400, catchAt + 800);
  assert.match(block, /appendAudit\(\{[^}]*event:\s*'refused'[^}]*rule:\s*'armed_send'/, 'the armed rejection is audited as refused');
  assert.match(block, /fileRefusedAttempt\(best,\s*'armed_send'/, 'the armed rejection files a refused attempt');
});

test('a dry-run flash attempt with net after L1 fee below zero is written FAILED with an audit', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'execute-dry-flash-'));
  const cwd = process.cwd();
  mkdirSync(join(dir, 'config'), { recursive: true });
  copyFileSync('config/rate-budget.json', join(dir, 'config/rate-budget.json'));
  process.chdir(dir);
  try {
    const cfg = fakeConfig({ flashLiquidator: FLASH, chainId: 8453 });
    const client = fakeClient({ l1FeeWei: 1_000_000_000_000_000n });
    const opp = opportunity({ affordable: true, netUsd: 2, ethUsd: 3000 });
    await act(cfg, client, fakeWallet(), { policy, state: freshState(0) }, opp, false);
    const lines = readFileSync(join(dir, 'state/attempts.jsonl'), 'utf8').trim().split('\n');
    assert.equal(lines.length, 1, 'the dry-run flash attempt is recorded');
    const record = JSON.parse(lines[0] ?? '{}') as {
      path: string;
      l1FeeUsd: number;
      netUsd: number;
      outcome: string;
      audit?: { cause?: string; change?: string };
    };
    assert.equal(record.path, 'simulated');
    assert.equal(record.l1FeeUsd, 3, 'the measured L1 fee is recorded, not zero');
    assert.equal(record.netUsd, -1, 'net subtracts the L1 fee');
    assert.equal(record.outcome, 'FAILED');
    assert.ok((record.audit?.cause ?? '').length > 0, 'the failed attempt carries an audit cause');
    assert.ok((record.audit?.change ?? '').length > 0, 'the failed attempt carries an audit change');
  } finally {
    process.chdir(cwd);
    rmSync(dir, { recursive: true, force: true });
  }
});

test('a dry-run direct attempt with net after L1 fee below zero is written FAILED with an audit', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'execute-dry-direct-'));
  const cwd = process.cwd();
  mkdirSync(join(dir, 'config'), { recursive: true });
  copyFileSync('config/rate-budget.json', join(dir, 'config/rate-budget.json'));
  process.chdir(dir);
  try {
    const cfg = fakeConfig({ poolAddress: POOL, chainId: 8453 });
    const client = fakeClient({ l1FeeWei: 1_000_000_000_000_000n });
    const opp = opportunity({ affordable: true, debtToCover: 7n, netUsd: 2.5, ethUsd: 3000 });
    await act(cfg, client, fakeWallet(), directAuthority, opp, false);
    const lines = readFileSync(join(dir, 'state/attempts.jsonl'), 'utf8').trim().split('\n');
    assert.equal(lines.length, 1, 'the dry-run direct attempt is recorded');
    const record = JSON.parse(lines[0] ?? '{}') as {
      path: string;
      l1FeeUsd: number;
      netUsd: number;
      outcome: string;
      audit?: { cause?: string; change?: string };
    };
    assert.equal(record.path, 'direct');
    assert.equal(record.l1FeeUsd, 3, 'the measured L1 fee is recorded, not zero');
    assert.equal(record.netUsd, -0.5, 'net subtracts the L1 fee');
    assert.equal(record.outcome, 'FAILED');
    assert.ok((record.audit?.cause ?? '').length > 0, 'the failed attempt carries an audit cause');
    assert.ok((record.audit?.change ?? '').length > 0, 'the failed attempt carries an audit change');
  } finally {
    process.chdir(cwd);
    rmSync(dir, { recursive: true, force: true });
  }
});

test('F3/F4/F5: every live wallet-less send refuses and every guard keeps the reserve and logs', () => {
  const execute = readFileSync('src/execute.ts', 'utf8');
  assert.match(execute, /if \(send\) throw new Error\('send refused \(wallet\)/, 'actFlash and actDirect refuse a live send with no wallet');
});

test('every execute writeContract and the keeper raw send run the fresh guard first', () => {
  const execute = readFileSync('src/execute.ts', 'utf8');
  const writes = [...execute.matchAll(/wallet\.writeContract\(/g)];
  assert.equal(writes.length, 3, 'three writes: approve, flash liquidate and direct liquidationCall');
  let lastGuard = -1;
  for (const match of writes) {
    const at = execute.lastIndexOf('preSendGuard(', match.index ?? 0);
    assert.ok(at > lastGuard, 'each writeContract has its own fresh pre-send guard before it');
    lastGuard = at;
  }
  const keeper = readFileSync('src/keeper.ts', 'utf8');
  const rawAt = keeper.indexOf('sendRawTransaction(');
  assert.ok(rawAt >= 0, 'the raw pre-signed send is in the keeper');
  const guardAt = keeper.indexOf('preSendPreparedGuard(');
  assert.ok(guardAt >= 0 && guardAt < rawAt, 'the raw send runs the fresh guard before broadcast');
});

test('refuses a pre-chosen swap path whose pool has zero liquidity before simulation or send', async () => {
  const cfg = fakeConfig({ flashLiquidator: FLASH });
  const authority: SigningAuthority = { policy, state: freshState(0) };
  const collateral = '0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913' as Address;
  const debt = '0x4200000000000000000000000000000000000006' as Address;
  const bytes = encodePath([collateral, debt], [500]);
  const swapPath = {
    label: 'USDC → WETH, 0.05%',
    bytes,
    hash: pathHash(bytes),
    tokenIn: collateral,
    tokenOut: debt,
    fee: 500,
  };
  const calls: string[] = [];
  const base = fakeClient();
  const client = withOverrides(base, {
    getBlockNumber: async () => 4242n,
    readContract: async (args: { address?: Address; functionName: string }) => {
      if (args.functionName === 'getPool') return '0x00000000000000000000000000000000000000ee' as Address;
      if (args.functionName === 'liquidity') return 0n;
      throw new Error(`unscripted read ${args.functionName}`);
    },
    simulateContract: async () => {
      calls.push('simulateContract');
      throw new Error('a zero-liquidity path must never reach simulation');
    },
  });
  const wallet = fakeWallet(() => calls.push('writeContract'));
  await assert.rejects(
    () => act(cfg, client, wallet, authority, opportunity({ affordable: true, swapPath }), true, pricedBid()),
    (error: unknown) => {
      const message = error instanceof Error ? error.message : String(error);
      assert.match(message, /zero active liquidity in pool 0x00000000000000000000000000000000000000ee/);
      assert.match(message, /at block 4242/);
      return true;
    },
  );
  assert.deepEqual(calls, [], 'no simulation or send may run after the zero-liquidity refusal');
});

test('Arbitrum sends plain EIP-1559 with the configurable priority fee when it fits the net profit cap', async () => {
  const cfg = fakeConfig({
    chainId: 42161,
    flashLiquidator: FLASH,
    priorityFeeGwei: 0.3,
  });
  const authority: SigningAuthority = { policy, state: freshState(0) };
  const requests: FakeWriteRequest[] = [];
  const wallet = fakeWallet((request) => requests.push(request));
  await act(
    cfg,
    fakeClient({ chainId: 42161 }),
    wallet,
    authority,
    opportunity({ affordable: true }),
    true,
    pricedBid(),
  );
  assert.equal(requests.length, 1, 'one flash liquidation is sent');
  assert.equal(requests[0]?.functionName, 'liquidate');
  assert.equal(requests[0]?.maxPriorityFeePerGas, pricedBid().maxPriorityFeePerGas);
  assert.equal(requests[0]?.maxFeePerGas, pricedBid().maxFeePerGas);
});

test('Arbitrum refuses to send when the priority fee is not strictly below the net profit cap', async () => {
  const cfg = fakeConfig({
    chainId: 42161,
    flashLiquidator: FLASH,
    priorityFeeGwei: 0.3,
  });
  const authority: SigningAuthority = { policy, state: freshState(0) };
  const writes: string[] = [];
  const wallet = fakeWallet((request) => writes.push(request.functionName ?? 'unknown'));
  // 100,000 wei x 1,000,000 gas x 1,474.87 USD/ETH = 0.000147487 USD; set the
  // expected net profit after gas to exactly that cost.
  const exact = (100_000 * 1_000_000 * 1474.87) / 1e18;
  await assert.rejects(
    () =>
      act(
        cfg,
        fakeClient(),
        wallet,
        authority,
        opportunity({ affordable: true, netUsd: exact }),
        true,
        pricedBid(),
      ),
    /send refused \(priority_fee_cap\): .*not strictly below.*not sending/,
  );
  assert.deepEqual(writes, [], 'no transaction is signed or broadcast at the cap');
});

test('Arbitrum refuses a tip above the configured maxPriorityFeePerGas', async () => {
  const cfg = fakeConfig({
    chainId: 42161,
    flashLiquidator: FLASH,
    priorityFeeGwei: 0.0000001, // 100 wei, below the 100,000 wei offered tip
  });
  const authority: SigningAuthority = { policy, state: freshState(0) };
  const writes: string[] = [];
  const wallet = fakeWallet((request) => writes.push(request.functionName ?? 'unknown'));
  await assert.rejects(
    () => act(cfg, fakeClient(), wallet, authority, opportunity({ affordable: true }), true, pricedBid()),
    /send refused \(priority_fee_above_config\): .*maxPriorityFeePerGas.*not sending/,
  );
  assert.deepEqual(writes, [], 'no transaction is signed or broadcast above the configured tip');
});
