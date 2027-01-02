// PURPOSE: Test file that checks m341 decisions.test for aave-keeper-base.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { decodeFunctionData, getAddress } from 'viem';
import {
  MAINNET_CHAIN_ID,
  MAINNET_WEETH,
  MAINNET_WETH,
  OWNER_SET_PATH_ALLOWED_ABI,
  WEETH_WETH_005_FEE,
  prepareMainnetWeeth005AllowTx,
  weethWeth005Path,
} from '../src/mainnet-allowlist.js';
import { SWAP_PATHS, WEETH_DEEPER_POOL_LABEL } from '../src/flash.js';
import {
  DEFAULT_SLICE_CAPS,
  sizeTrade,
  sliceCapDebtUsd,
  sliceCapUnits,
} from '../src/sizing.js';
import { bundleEntryGate, DEFAULT_BUNDLE_ABOVE_NET_USD } from '../src/bundle.js';
import { loadPolicy } from '../src/policy.js';
import { bundleAboveNetUsdFromEnv } from '../src/config.js';

const REPO = join(import.meta.dirname, '..');
const EXPECTED_PATH = '0xcd5fe23c85820f7b72d0926fc9b05b43e359b7ee0001f4c02aaa39b223fe8d0a0e5c4f27ead9083c756cc2';
const EXPECTED_HASH = '0x5296d07cd11429d2b68bb34ec385f534f0ec32268b828a10fb28a208aba50a9e';
const EXPECTED_CALLDATA =
  '0x24b4bc430000000000000000000000000000000000000000000000000000000000000040' +
  '0000000000000000000000000000000000000000000000000000000000000001' +
  '000000000000000000000000000000000000000000000000000000000000002b' +
  'cd5fe23c85820f7b72d0926fc9b05b43e359b7ee0001f4c02aaa39b223fe8d0a0e5c4f27ead9083c756cc2' +
  '000000000000000000000000000000000000000000';

test('m341 allowlist: prepared tx targets the live mainnet contract on chain 1', () => {
  const tx = prepareMainnetWeeth005AllowTx();
  assert.equal(tx.chainId, 1);
  assert.equal(MAINNET_CHAIN_ID, 1);
  assert.equal(getAddress(tx.target), getAddress('0xeD36Fb8eb38804bf3E9685aeEc9190E36BDeC0Fa'));
  assert.equal(tx.functionName, 'setPathAllowed');
  assert.equal(tx.args.allowed, true);
  assert.equal(tx.selector, '0x24b4bc43');
});

test('m341 allowlist: path bytes are mainnet weETH, 0.05% fee and mainnet WETH', () => {
  const tx = prepareMainnetWeeth005AllowTx();
  assert.equal(WEETH_WETH_005_FEE, 500);
  assert.equal(weethWeth005Path(), EXPECTED_PATH);
  assert.equal(tx.pathBytes, EXPECTED_PATH);
  assert.equal(tx.pathHash, EXPECTED_HASH);
  assert.equal(getAddress(MAINNET_WEETH), getAddress('0xCd5fE23C85820F7B72D0926FC9b05b43E359b7ee'));
  assert.equal(getAddress(MAINNET_WETH), getAddress('0xC02aaA39b223FE8D0A0e5C4F27eAD9083C756Cc2'));
});

test('m341 allowlist: calldata matches the audited bytes and decodes to path=true', () => {
  const tx = prepareMainnetWeeth005AllowTx();
  assert.equal(tx.calldata, EXPECTED_CALLDATA);
  const decoded = decodeFunctionData({ abi: OWNER_SET_PATH_ALLOWED_ABI, data: tx.calldata });
  assert.equal(decoded.functionName, 'setPathAllowed');
  assert.equal((decoded.args as readonly [string, boolean])[0], EXPECTED_PATH);
  assert.equal((decoded.args as readonly [string, boolean])[1], true);
});

test('m341 allowlist: repo record adds no send path and the spec row stays pending', () => {
  const source = readFileSync(join(REPO, 'src/mainnet-allowlist.ts'), 'utf8');
  assert.equal(/writeContract|sendTransaction|privateKey|PRIVATE_KEY/.test(source), false);
  const deeper = SWAP_PATHS.find((row) => row.label === WEETH_DEEPER_POOL_LABEL);
  assert.ok(deeper !== undefined, 'the deeper weETH pool row exists in SWAP_PATHS');
  assert.equal(deeper.fee, 500);
  const spec = JSON.parse(readFileSync(join(REPO, 'spec/keeper.spec.json'), 'utf8')) as {
    swapPaths: { label?: string; allowed?: boolean; mainnet?: string }[];
  };
  const row = spec.swapPaths.find((entry) => entry.label === WEETH_DEEPER_POOL_LABEL);
  assert.ok(row !== undefined, 'the spec pins the deeper row');
  assert.equal(row.allowed, false, 'the repo does not claim the mainnet owner tx was sent');
  assert.match(String(row.mainnet), /setPathAllowed/);
});

test('m341 slice cap: policy and defaults set WETH 4000, weETH 2000 and a high default', () => {
  const policy = loadPolicy(join(REPO, 'policy.json'));
  assert.equal(policy.maxSliceWethUnits, 4_000);
  assert.equal(policy.maxSliceWeethUnits, 2_000);
  assert.equal(policy.maxSliceDefaultUnits, 1_000_000);
  assert.deepEqual(DEFAULT_SLICE_CAPS, {
    maxSliceWethUnits: 4_000,
    maxSliceWeethUnits: 2_000,
    maxSliceDefaultUnits: 1_000_000,
  });
  assert.equal(sliceCapUnits('WETH'), 4_000);
  assert.equal(sliceCapUnits('weETH'), 2_000);
  assert.equal(sliceCapUnits('cbETH'), 1_000_000);
  assert.equal(sliceCapDebtUsd({ symbol: 'WETH', collateralPriceUsd: 3_000, bonusBps: 500 }), (4_000 * 3_000) / 1.05);
  assert.equal(sliceCapDebtUsd({ symbol: 'weETH', collateralPriceUsd: 3_200, bonusBps: 500 }), (2_000 * 3_200) / 1.05);
  assert.equal(sliceCapDebtUsd({ symbol: 'WETH', collateralPriceUsd: 0, bonusBps: 500 }), 0);
});

test('m341 slice cap: sizeTrade binds slice-cap and never exceeds the cap', () => {
  const capUsd = 12_000_000;
  const verdict = sizeTrade({
    limits: {
      protocolMaxUsd: 5_000_000,
      ticketUsd: 10_000,
      depthUsd: 200_000_000,
      depthShareBps: 10_000,
      sliceCapUsd: 1_000_000,
      hardCapUsd: 100_000_000,
      lenderUsd: 100_000_000,
    },
    costs: {
      bonusBps: 500,
      poolFeeBps: 5,
      flashFeeBps: 2,
      slippageBps: 30,
      floorBps: 1,
      gasUsd: 5,
      l1FeeUsd: 0,
    },
  });
  assert.equal(verdict.ok, true);
  if (!verdict.ok) return;
  assert.equal(verdict.binding, 'slice-cap');
  assert.equal(verdict.debtUsd, 1_000_000);
  assert.ok(verdict.debtUsd <= 1_000_000, 'a slice above the cap must never be sized');
  assert.ok(capUsd > verdict.debtUsd);
});

test('m341 slice cap: a slice cap below the ticket is taken when net is above zero', () => {
  const verdict = sizeTrade({
    limits: {
      protocolMaxUsd: 5_000_000,
      ticketUsd: 10_000,
      depthUsd: 200_000_000,
      depthShareBps: 10_000,
      sliceCapUsd: 5_000,
      hardCapUsd: 100_000_000,
      lenderUsd: 100_000_000,
    },
    costs: {
      bonusBps: 500,
      poolFeeBps: 5,
      flashFeeBps: 2,
      slippageBps: 30,
      floorBps: 1,
      gasUsd: 5,
      l1FeeUsd: 0,
    },
  });
  // Loose-profit rule (Chenzo, 2027-01-02): the ticket is not a minimum size.
  assert.equal(verdict.ok, true, verdict.ok ? '' : verdict.reason);
  if (!verdict.ok) return;
  assert.equal(verdict.binding, 'slice-cap');
  assert.equal(verdict.debtUsd, 5_000);
  assert.ok(verdict.netUsd > 0, `net ${verdict.netUsd}`);
});

test('m341 slice cap: keeper passes policy slice caps into MarketReader', () => {
  const keeper = readFileSync(join(REPO, 'src/keeper.ts'), 'utf8');
  assert.match(keeper, /sliceCaps:\s*\{[\s\S]*?maxSliceWethUnits:\s*policy\.maxSliceWethUnits/);
  assert.match(keeper, /maxSliceWeethUnits:\s*policy\.maxSliceWeethUnits/);
  assert.match(keeper, /maxSliceDefaultUnits:\s*policy\.maxSliceDefaultUnits/);
  const market = readFileSync(join(REPO, 'src/market.ts'), 'utf8');
  assert.match(market, /sliceCapDebtUsd\(\{/);
  assert.match(market, /sliceCapUsd,\n\s*hardCapUsd/);
});

test('m341 bundle: an entry above $1,000 is refused when BUNDLE_SEND is off', () => {
  const gate = bundleEntryGate({ netUsd: 1_500, thresholdUsd: 1_000, bundleSend: false, bundleArmed: false });
  assert.equal(gate.required, true);
  assert.equal(gate.ok, false);
  assert.equal(gate.rule, 'bundleRequired');
  assert.match(String(gate.reason), /same-block bundle is required/);
});

test('m341 bundle: an entry above $1,000 is refused when no bundle is armed, and passes when armed', () => {
  const unarmed = bundleEntryGate({ netUsd: 1_001, thresholdUsd: 1_000, bundleSend: true, bundleArmed: false });
  assert.equal(unarmed.ok, false);
  assert.equal(unarmed.rule, 'bundleRequired');
  assert.match(String(unarmed.reason), /no pre-signed bundle is armed/);
  const armed = bundleEntryGate({ netUsd: 1_001, thresholdUsd: 1_000, bundleSend: true, bundleArmed: true });
  assert.deepEqual(armed, { required: true, ok: true });
});

test('m341 bundle: entries at or below $1,000 are not constrained and threshold config is validated', () => {
  assert.deepEqual(bundleEntryGate({ netUsd: 1_000, thresholdUsd: 1_000, bundleSend: false, bundleArmed: false }), {
    required: false,
    ok: true,
  });
  assert.equal(bundleAboveNetUsdFromEnv({}), 1_000);
  assert.equal(bundleAboveNetUsdFromEnv({ BUNDLE_ABOVE_NET_USD: '2500' }), 2_500);
  assert.equal(bundleAboveNetUsdFromEnv({ BUNDLE_ABOVE_NET_USD: '-5' }), 0);
  assert.throws(() => bundleAboveNetUsdFromEnv({ BUNDLE_ABOVE_NET_USD: 'many' }), /BUNDLE_ABOVE_NET_USD must be a number/);
  assert.equal(DEFAULT_BUNDLE_ABOVE_NET_USD, 1_000);
  const policy = loadPolicy(join(REPO, 'policy.json'));
  assert.equal(policy.bundleAboveNetUsd, 1_000);
  const bad = bundleEntryGate({ netUsd: 2_000, thresholdUsd: Number.NaN, bundleSend: true, bundleArmed: true });
  assert.equal(bad.ok, false);
  assert.equal(bad.rule, 'bundleRequired');
});

test('m341 bundle: keeper entry path gates on bundleEntryGate before any broadcast', () => {
  const keeper = readFileSync(join(REPO, 'src/keeper.ts'), 'utf8');
  const gateIndex = keeper.indexOf('bundleEntryGate({');
  assert.ok(gateIndex > 0, 'the keeper calls bundleEntryGate');
  assert.ok(keeper.indexOf('bundleArmed: prepared !== undefined && armedUse.ok') > gateIndex);
  assert.ok(keeper.indexOf('const verdict = armedStillValid(') < gateIndex, 'payload validity runs before the gate');
  assert.ok(keeper.indexOf('const rule = bundleGate.rule') > gateIndex);
  assert.ok(keeper.indexOf('return emitted;', gateIndex) > gateIndex);
  assert.ok(keeper.indexOf('if (prepared !== undefined) {\n        if (armedUse.ok)') > gateIndex, 'the gate runs before the armed fast path');
  const bundleBranch = keeper.indexOf('const bundle = await sendBundle(prepared');
  assert.ok(bundleBranch > gateIndex, 'the bundle send is behind the gate');
});

test('m341 rules kept: no profit floor and minProfitBps is not in policy', () => {
  const policy = loadPolicy(join(REPO, 'policy.json'));
  assert.equal(policy.minProfitOverGasUsd, 0);
  const raw = JSON.parse(readFileSync(join(REPO, 'policy.json'), 'utf8')) as Record<string, unknown>;
  assert.equal('minProfitBps' in raw, false, 'policy.json does not carry minProfitBps');
});
