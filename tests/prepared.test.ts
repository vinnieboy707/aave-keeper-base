// PURPOSE: Test file that checks prepared.test for aave-keeper-base.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  decodeFunctionData,
  encodeFunctionData,
  isAddress,
  isHex,
  keccak256,
  parseTransaction,
  recoverTransactionAddress,
  type Address,
} from 'viem';
import { privateKeyToAccount } from 'viem/accounts';
import { base, mainnet } from 'viem/chains';
import { realClient, testConfig, withOverrides } from './helpers/chain-double.js';
import { flashLiquidatorAbi } from '../src/abi.js';
import { authorizedLiquidation } from '../src/caps.js';
import { createWallet, type KeeperWallet } from '../src/chain.js';
import { loadConfig } from '../src/config.js';
import { encodePath } from '../src/flash.js';
import { computeFeeBid, gweiToWei, type FeeBid } from '../src/gas-bid.js';
import type { Opportunity } from '../src/market.js';
import {
  armedPathAllowed,
  armedStillValid,
  liquidateArgs,
  liquidateData,
  liquidateParams,
  signLiquidation,
  swapDeadline,
  type LiquidateParams,
  type PreparedLiquidation,
} from '../src/prepared.js';
import { freshState, loadPolicy } from '../src/policy.js';

const policy = loadPolicy('policy.json');
const account = privateKeyToAccount(`0x${'11'.repeat(32)}`);

/** Any RPC call during signing is a bug: the whole point is that it is local. */
let rpcCalls = 0;
function signerFor(chain: typeof base | typeof mainnet): KeeperWallet {
  return createWallet(testConfig({ chainId: chain.id, privateKey: `0x${'11'.repeat(32)}` }), {
    fetchImpl: async () => {
      rpcCalls += 1;
      throw new Error('signing must not call the RPC');
    },
  });
}

const wallet = signerFor(base);
const mainnetWallet = signerFor(mainnet);

const cfg = {
  ...loadConfig(),
  chainId: 8453,
  flashLiquidator: '0xBA12222222228d8Ba445958a75a0704d566BF2C8' as Address,
  gasLimit: 2_500_000n,
  dryRun: false,
};

function opportunity(overrides: Partial<Opportunity> = {}): Opportunity {
  return {
    user: '0x10dB61129e4F3D173Ad9212295C73B6940493b24',
    healthFactor: 0.995,
    debtAsset: { symbol: 'WETH', address: '0x4200000000000000000000000000000000000006' },
    collateralAsset: { symbol: 'USDC', address: '0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913' },
    debtToCover: 10n ** 18n,
    debtToCoverUsd: 3000,
    bonusBps: 500,
    grossBonusUsd: 150,
    gasUsd: 1,
    slippageUsd: 9,
    netUsd: 140,
    walletBalance: 0n,
    affordable: false,
    ...overrides,
  };
}

function bid(): FeeBid {
  const result = computeFeeBid({
    netUsd: 140,
    minProfitOverGasUsd: policy.minProfitOverGasUsd,
    gasLimit: cfg.gasLimit,
    ethUsd: 1400,
    baseFeeWei: gweiToWei(1),
    desiredTipWei: gweiToWei(0.3),
    policyMaxTipWei: gweiToWei(policy.maxPriorityFeeGwei),
    policyMaxFeeWei: gweiToWei(policy.maxGasPriceGwei),
    operatorBalanceWei: 10n ** 18n,
    operatorReserveWei: 0n,
  });
  if (!result.ok) throw new Error(result.reason);
  return result.bid;
}

const swapPath = encodePath([opportunity().collateralAsset.address, opportunity().debtAsset.address], [500]);
const signedAt = 1_700_000_000_000;

// These tests pin the signing mechanics, so they sign a $3,000 repayment on
// purpose: the fixture must not silently stop testing the writer when
// policy.maxDebtToCoverUsd changes. The cap gate itself is pinned by
// tests/caps.test.ts and `npm run check:caps`, including the refusal without
// this flag.
async function prepared(overrides: Partial<Opportunity> = {}, nonce = 7): Promise<PreparedLiquidation> {
  return signLiquidation(
    wallet,
    cfg,
    authorizedLiquidation({ policy, state: freshState(0), override: true }, opportunity(overrides)),
    bid(),
    swapPath,
    nonce,
    signedAt,
  );
}

test('signing is local and produces a Base EIP-1559 transaction', async () => {
  const signed = await prepared();
  assert.equal(rpcCalls, 0, 'signing must not touch the network');

  const parsed = parseTransaction(signed.serialized);
  assert.equal(parsed.type, 'eip1559');
  assert.equal(parsed.chainId, 8453);
  assert.equal(parsed.to?.toLowerCase(), cfg.flashLiquidator?.toLowerCase());
  assert.equal(parsed.nonce, 7);
  assert.equal(parsed.gas, cfg.gasLimit);
  assert.equal(parsed.maxFeePerGas, signed.bid.maxFeePerGas);
  assert.equal(parsed.maxPriorityFeePerGas, signed.bid.maxPriorityFeePerGas);
  assert.equal(parsed.value ?? 0n, 0n);
});

test('a mainnet config signs a payload for chain 1', async () => {
  const signed = await signLiquidation(
    mainnetWallet,
    { ...cfg, chainId: 1 },
    authorizedLiquidation({ policy, state: freshState(0), override: true }, opportunity()),
    bid(),
    swapPath,
    7,
    signedAt,
  );
  const parsed = parseTransaction(signed.serialized);
  assert.equal(parsed.type, 'eip1559');
  assert.equal(parsed.chainId, 1);
});

test('a chain id mismatch between config and wallet refuses before signing', async () => {
  await assert.rejects(
    signLiquidation(
      wallet,
      { ...cfg, chainId: 1 },
      authorizedLiquidation({ policy, state: freshState(0), override: true }, opportunity()),
      bid(),
      swapPath,
      7,
      signedAt,
    ),
    /chain id mismatch: CHAIN_ID is 1 but the signing wallet is for chain 8453; refusing to sign/,
  );
});

test('the signature recovers to the keeper account', async () => {
  const signed = await prepared();
  // prepared() signs an EIP-1559 transaction; the union type only needs the type byte.
  assert.equal(await recoverTransactionAddress({ serializedTransaction: signed.serialized as `0x02${string}` }), account.address);
});

test('the tx hash is fixed at signing', async () => {
  const signed = await prepared();
  assert.equal(signed.digest, keccak256(signed.serialized));
});

test('the signed calldata is the liquidation that was priced', async () => {
  const opp = opportunity();
  const signed = await prepared();
  const parsed = parseTransaction(signed.serialized);
  const decoded = decodeFunctionData({ abi: flashLiquidatorAbi, data: parsed.data ?? '0x' });
  // `liquidate` takes one tuple argument; the tuple components are unnamed in the
  // parsed ABI, so viem decodes it as a positional array in ABI order. Read the
  // tuple through runtime checks instead of a cast so a changed ABI fails here.
  const [raw] = decoded.args;
  assert.ok(Array.isArray(raw), 'liquidate argument is a tuple');
  const [collateralAsset, debtAsset, user, debtToCover, swapPath, deadline] = raw;
  assert.ok(isAddress(collateralAsset), 'collateralAsset is an address');
  assert.ok(isAddress(debtAsset), 'debtAsset is an address');
  assert.ok(isAddress(user), 'user is an address');
  assert.equal(typeof debtToCover, 'bigint', 'debtToCover is a bigint');
  assert.ok(isHex(swapPath), 'swapPath is hex');
  assert.equal(typeof deadline, 'bigint', 'deadline is a bigint');
  const params: LiquidateParams = {
    collateralAsset,
    debtAsset,
    user,
    debtToCover,
    swapPath,
    deadline,
  };

  assert.equal(params.collateralAsset.toLowerCase(), opp.collateralAsset.address.toLowerCase());
  assert.equal(params.debtAsset.toLowerCase(), opp.debtAsset.address.toLowerCase());
  assert.equal(params.user.toLowerCase(), opp.user.toLowerCase());
  assert.equal(params.debtToCover, opp.debtToCover);
  assert.equal(params.swapPath.toLowerCase(), swapPath.toLowerCase());
  // The deadline is signed too, computed from the moment of signing: a payload
  // that waits too long must expire rather than be filled against a moved pool.
  assert.equal(params.deadline, swapDeadline(signedAt));
  assert.equal(signed.debtToCover, opp.debtToCover);
});

test('the encoded calldata is stable for the same inputs', () => {
  const params = liquidateParams(opportunity(), swapPath, swapDeadline(signedAt));
  assert.equal(liquidateData(params), liquidateData(params));
  assert.notEqual(liquidateData(params), liquidateData({ ...params, debtToCover: params.debtToCover + 1n }));
  // A different deadline is a different transaction: the staleness bound is signed.
  assert.notEqual(liquidateData(params), liquidateData({ ...params, deadline: params.deadline + 1n }));
});

test('liquidateArgs is liquidateData without the encoding, in the ABI tuple order', () => {
  // The viem `parseAbi` tuple makes `liquidate` take one positional tuple; the
  // helper keeps callers from spelling the order by hand. Decoding the calldata
  // back must give the same six values in the same order.
  const params = liquidateParams(opportunity(), swapPath, swapDeadline(signedAt));
  assert.deepEqual(liquidateArgs(params), [
    params.collateralAsset,
    params.debtAsset,
    params.user,
    params.debtToCover,
    params.swapPath,
    params.deadline,
  ]);
  assert.equal(
    liquidateData(params),
    encodeFunctionData({ abi: flashLiquidatorAbi, functionName: 'liquidate', args: [liquidateArgs(params)] }),
  );
});

test('signing refuses without a flash liquidator', async () => {
  await assert.rejects(
    signLiquidation(
      wallet,
      { ...cfg, flashLiquidator: undefined },
      authorizedLiquidation({ policy, state: freshState(0), override: true }, opportunity()),
      bid(),
      swapPath,
      1,
      signedAt,
    ),
    /FLASH_LIQUIDATOR/,
  );
});

test('a fresh signature for a position still below 1 is usable', async () => {
  const signed = await prepared();
  const verdict = armedStillValid(signed, { healthFactor: 0.995, debtToCoverUsd: 3000, pathAllowed: true }, signedAt + 200, 1200);
  assert.equal(verdict.ok, true, verdict.ok ? '' : verdict.reason);
});

test('a signature older than the TTL is refused', async () => {
  const signed = await prepared();
  const verdict = armedStillValid(signed, { healthFactor: 0.995, debtToCoverUsd: 3000, pathAllowed: true }, signedAt + 1201, 1200);
  assert.equal(verdict.ok, false);
  if (!verdict.ok) assert.equal(verdict.rule, 'expired');
});

test('a signature with a clock from the future is refused', async () => {
  const signed = await prepared();
  const verdict = armedStillValid(signed, { healthFactor: 0.995, debtToCoverUsd: 3000, pathAllowed: true }, signedAt - 1, 1200);
  assert.equal(verdict.ok, false);
  if (!verdict.ok) assert.equal(verdict.rule, 'expired');
});

test('a position that recovered above 1 invalidates the signature', async () => {
  const signed = await prepared();
  const verdict = armedStillValid(signed, { healthFactor: 1.0001, debtToCoverUsd: 3000, pathAllowed: true }, signedAt + 100, 1200);
  assert.equal(verdict.ok, false);
  if (!verdict.ok) assert.equal(verdict.rule, 'recovered');
});

test('a repayment that shrank the debt invalidates the signature', async () => {
  const signed = await prepared();
  const verdict = armedStillValid(signed, { healthFactor: 0.99, debtToCoverUsd: 1500, pathAllowed: true }, signedAt + 100, 1200);
  assert.equal(verdict.ok, false);
  if (!verdict.ok) assert.equal(verdict.rule, 'debtShrank');
});

test('interest accrual does not invalidate the signature', async () => {
  // Debt only grows, and Aave caps an oversized amount instead of reverting.
  const signed = await prepared();
  const verdict = armedStillValid(signed, { healthFactor: 0.99, debtToCoverUsd: 3000.5, pathAllowed: true }, signedAt + 100, 1200);
  assert.equal(verdict.ok, true, verdict.ok ? '' : verdict.reason);
});

test('a one-basis-point debt drop is inside the tolerance', async () => {
  const signed = await prepared();
  const verdict = armedStillValid(signed, { healthFactor: 0.99, debtToCoverUsd: 2999.8, pathAllowed: true }, signedAt + 100, 1200);
  assert.equal(verdict.ok, true, verdict.ok ? '' : verdict.reason);
});

test('a payload records the hash of the path it was signed for', async () => {
  const signed = await prepared();
  assert.equal(signed.swapPathHash, keccak256(swapPath));
});

test('a path the owner revoked after signing is dropped, not sent', async () => {
  const signed = await prepared();
  // The same position, still below 1, still the same size: only the allowlist moved.
  const verdict = armedStillValid(
    signed,
    { healthFactor: 0.995, debtToCoverUsd: 3000, pathAllowed: false },
    signedAt + 100,
    1200,
  );
  assert.equal(verdict.ok, false);
  if (!verdict.ok) {
    assert.equal(verdict.rule, 'path-revoked');
    assert.match(verdict.reason, /revoked this payload's swap path/);
  }
});

test('the allowlist read decides, and an unreadable one is a no', async () => {
  const signed = await prepared();
  const reader = (answer: boolean | Error) =>
    withOverrides(realClient(), {
      readContract: async () => {
        if (answer instanceof Error) throw answer;
        return answer;
      },
    });

  const allowed = await armedPathAllowed(reader(true), cfg, signed);
  assert.equal(allowed.ok, true);

  const revoked = await armedPathAllowed(reader(false), cfg, signed);
  assert.equal(revoked.ok, false);
  assert.ok(!revoked.ok && revoked.reason.includes(signed.swapPathHash));

  // A read that fails proves nothing, so it is not a yes.
  const broken = await armedPathAllowed(reader(new Error('rpc down')), cfg, signed);
  assert.equal(broken.ok, false);
  assert.ok(!broken.ok && broken.reason.includes('cannot read the allowed-path list'));

  const unconfigured = await armedPathAllowed(reader(true), { ...cfg, flashLiquidator: undefined }, signed);
  assert.equal(unconfigured.ok, false);
});
