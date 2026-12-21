/**
 * m245b floor and fee source guard.
 *
 * Every value fixed in this change must keep its stored source, sample count,
 * block or window, and date. Remove a citation, drop the n/window/date, or let a
 * code constant drift from the stored scan and the matching test below fails.
 */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import {
  BUNDLE_GAS_FLOOR,
  BUNDLE_MEASURED_GAS_BOUND,
  BUNDLE_PAYMENT_GAS,
} from '../src/bundle.js';
import { deployFloorLabelProblems } from '../scripts/chains-config-check.js';

const read = (path: string): string => readFileSync(path, 'utf8');
const readJson = <T>(path: string): T => JSON.parse(read(path)) as T;

interface BundleGas {
  chain: string;
  chain_id: number;
  pool: string;
  read_utc: string;
  read_pt: string;
  rpc_host: string;
  window: {
    from_block: number;
    to_block: number;
    blocks: number;
    from_utc: string;
    to_utc: string;
    observed_event_from_block: number;
    observed_event_to_block: number;
  };
  n_events: number;
  n_unique_txs: number;
  stats: {
    gas_used_median_per_event: number;
    gas_used_median_per_unique_tx: number;
    gas_used_min: number;
    gas_used_max: number;
    headroom_bps: number;
    bound_gas: number;
    bound_formula: string;
  };
  rows: { tx: string; block: number; gasUsed: number; status: string; events: number }[];
}

interface BaseGasTips {
  chain: string;
  chain_id: number;
  pool: string;
  read_utc: string;
  read_pt: string;
  rpc_host: string;
  window: { from_block: number; to_block: number; blocks: number; from_utc: string; to_utc: string };
  n_events: number;
  n_unique_txs: number;
  stats: {
    gas_used_median: number;
    gas_used_min: number;
    gas_used_max: number;
    priority_fee_gwei_min: string;
    priority_fee_gwei_max: string;
    priority_fee_gwei_median: string;
  };
  rows: {
    tx: string;
    block: number;
    gasUsed: number;
    effectiveGasPriceWei: string;
    baseFeePerGasWei: string;
    priorityFeeWei: string;
    priorityFeeGwei: string;
  }[];
}

interface VenueScan {
  chain: string;
  chain_id: number;
  read_utc: string;
  read_pt: string;
  rpc_host: string;
  block: number;
  block_hash: string;
  block_time_utc: string;
  allowed_paths: number;
  pools: {
    from: string;
    to: string;
    tokenIn: string;
    tokenOut: string;
    feeTierBps: number;
    pool: string;
    exists: boolean;
    feeOnChain: number;
    feeMatches: boolean;
    liquidity: string;
    codeBytes: number;
  }[];
  dropped_hops: { hop: { from: string; to: string; fee: number }; reason: string }[];
  liquidity_recheck?: {
    pool: string;
    pair: string;
    status: string;
    rpc_host: string;
    block: number;
    block_hash: string;
    block_time_utc: string;
    read_utc: string;
    read_pt: string;
    liquidity: string;
    feeOnChain: number;
    slot0_sqrtPriceX96: string;
    slot0_tick: number;
    cbBTC_balance_raw: string;
    WETH_balance_raw: string;
    codeBytes: number;
    meaning: string;
  };
}

function median(values: bigint[]): bigint {
  const sorted = [...values].sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
  const middle = sorted.length / 2;
  return sorted.length % 2 === 1
    ? (sorted[(sorted.length - 1) / 2] ?? 0n)
    : ((sorted[middle - 1] ?? 0n) + (sorted[middle] ?? 0n)) / 2n;
}

function gwei(wei: bigint): string {
  const whole = wei / 1_000_000_000n;
  const frac = (wei % 1_000_000_000n).toString().padStart(9, '0').replace(/0+$/, '');
  return frac === '' ? whole.toString() : `${whole}.${frac}`;
}

test('M1/M2 bundle gas scan, measured bound, floor and payment gas keep source, n, window and date', () => {
  const scan = readJson<BundleGas>('data/bundle-gas-mainnet-2026-12-21.json');
  assert.equal(scan.chain, 'ethereum');
  assert.equal(scan.chain_id, 1);
  assert.equal(scan.rpc_host, 'mainnet.gateway.tenderly.co');
  assert.equal(scan.read_utc, '2026-12-21T19:24:47Z');
  assert.equal(scan.read_pt, '2026-12-21 11:24:47 PST');
  assert.equal(scan.window.from_block, 26_408_300);
  assert.equal(scan.window.to_block, 26_624_300);
  assert.equal(scan.window.blocks, 216_001);
  assert.equal(scan.window.observed_event_from_block, 26_596_580);
  assert.equal(scan.window.observed_event_to_block, 26_623_823);
  assert.equal(scan.n_events, 20);
  assert.equal(scan.n_unique_txs, 14);
  assert.equal(scan.rows.length, 14);
  assert.equal(new Set(scan.rows.map((r) => r.tx)).size, 14);
  assert.equal(scan.rows.reduce((sum, r) => sum + r.events, 0), 20);
  assert.ok(scan.rows.every((r) => r.status === '0x1'), 'every winning transaction receipt has status 0x1');

  const gas = scan.rows.map((r) => BigInt(r.gasUsed));
  const eventGas = scan.rows.flatMap((r) => Array.from({ length: r.events }, () => BigInt(r.gasUsed)));
  assert.equal(scan.stats.gas_used_median_per_unique_tx, 622_971);
  assert.equal(Number(median(gas)), scan.stats.gas_used_median_per_unique_tx);
  assert.equal(scan.stats.gas_used_median_per_event, 1_198_285);
  assert.equal(Number(median(eventGas)), scan.stats.gas_used_median_per_event);
  assert.equal(scan.stats.gas_used_min, 284_202);
  assert.equal(Number(gas.reduce((a, b) => (a < b ? a : b))), scan.stats.gas_used_min);
  assert.equal(scan.stats.gas_used_max, 7_691_214);
  assert.equal(Number(gas.reduce((a, b) => (a > b ? a : b))), scan.stats.gas_used_max);
  assert.equal(scan.stats.headroom_bps, 2_000);
  const expectedBound = (BigInt(scan.stats.gas_used_max) * BigInt(10_000 + scan.stats.headroom_bps) + 9_999n) / 10_000n;
  assert.equal(scan.stats.bound_gas, 9_229_457);
  assert.equal(BigInt(scan.stats.bound_gas), expectedBound);

  assert.equal(BUNDLE_MEASURED_GAS_BOUND, BigInt(scan.stats.bound_gas));
  assert.equal(BUNDLE_MEASURED_GAS_BOUND, 9_229_457n);
  assert.equal(BUNDLE_GAS_FLOOR, 650_000n);
  assert.equal(BUNDLE_PAYMENT_GAS, 21_000n);

  const bundle = read('src/bundle.ts');
  assert.match(bundle, /BUNDLE_MEASURED_GAS_BOUND = 9_229_457n/);
  assert.match(bundle, /BUNDLE_GAS_FLOOR = 650_000n/);
  assert.match(bundle, /BUNDLE_PAYMENT_GAS = 21_000n/);
  assert.ok(bundle.includes('data/bundle-gas-mainnet-2026-12-21.json'));
  assert.ok(bundle.includes('26,408,300-26,624,300'));
  assert.ok(bundle.includes('2026-12-21 11:24:47 PST'));
  assert.ok(bundle.includes('20 events'));
  assert.ok(bundle.includes('14 unique'));
  assert.ok(bundle.includes('622,971'));
  assert.ok(bundle.includes('7,691,214'));
  assert.ok(bundle.includes('20%'));
  assert.ok(bundle.includes('Yellow Paper'));
  assert.ok(bundle.includes('21,000 gas'));
  assert.equal(bundle.includes('docs/FRONTRUN.md'), false, 'the missing docs/FRONTRUN.md citation must stay removed');
  assert.equal(bundle.includes('BUNDLE_MEASURED_GAS_BOUND = 2_500_000n'), false);

  const sendDoc = read('docs/BUNDLE-SEND.md');
  assert.ok(sendDoc.includes('data/bundle-gas-mainnet-2026-12-21.json'));
  assert.ok(sendDoc.includes('26,408,300–26,624,300'));
  assert.ok(sendDoc.includes('2026-12-21 11:24:47 PST'));
  assert.ok(sendDoc.includes('20 events'));
  assert.ok(sendDoc.includes('14 unique winning'));
  assert.ok(sendDoc.includes('622,971'));
  assert.ok(sendDoc.includes('1,198,285'));
  assert.ok(sendDoc.includes('7,691,214'));
  assert.ok(sendDoc.includes('9,229,457'));
  assert.equal(sendDoc.includes('docs/FRONTRUN.md'), false);

  const config = read('src/config.ts');
  assert.match(config, /num\('BUNDLE_GAS_BOUND', 9_229_457\)/);
  assert.ok(config.includes('data/bundle-gas-mainnet-2026-12-21.json'));
  assert.ok(config.includes('26,408,300-26,624,300'));
  assert.ok(config.includes('2026-12-21 11:24:47 PST'));
});

test('M3/M4/M5 minProfitBps sources name the chain read and never call 10 the default rule', () => {
  const base = readJson<{ constructor: { minProfitBps: number; minProfitBpsSource: string } }>('config/chains/base.json');
  assert.equal(base.constructor.minProfitBps, 10);
  assert.ok(base.constructor.minProfitBpsSource.includes('0xb157626af1AFC4438222895540Fad665D97C807d'));
  assert.ok(base.constructor.minProfitBpsSource.includes('block 73298514'));
  assert.ok(base.constructor.minProfitBpsSource.includes('2026-12-21T10:47:58Z'));
  assert.ok(base.constructor.minProfitBpsSource.includes('owner target is 1 bps'));
  assert.equal(base.constructor.minProfitBpsSource.includes('live v4 contract on chain 1'), false);

  const arbitrum = readJson<{ constructor: { minProfitBps: number; minProfitBpsSource: string } }>('config/chains/arbitrum.json');
  assert.equal(arbitrum.constructor.minProfitBps, 10);
  assert.ok(arbitrum.constructor.minProfitBpsSource.includes('copied'));
  assert.ok(arbitrum.constructor.minProfitBpsSource.includes('UNREAD'));
  assert.ok(arbitrum.constructor.minProfitBpsSource.includes('0x31837899Aa8e17a5EF802A17e86149216545D076'));
  assert.ok(arbitrum.constructor.minProfitBpsSource.includes('no minProfitBps() getter'));

  const deploy = read('scripts/deploy-universal.ts');
  assert.ok(deploy.includes('current config/live value; owner target 1 bps'));
  assert.equal(deploy.includes('10 bps default rule'), false);
  const check = read('scripts/chains-config-check.ts');
  assert.ok(check.includes('current deploy value (owner target 1 bps)'));
  assert.equal(check.includes('10 bps default rule'), false);

  const plan = read('docs/UNIVERSAL-DEPLOY-PLAN.md');
  assert.ok(plan.includes('owner target 1 bps'));
  assert.ok(plan.includes('UNREAD'));
  assert.ok(plan.includes('copied from chain 1/spec'));
  assert.equal(plan.includes('`minProfitBps()` is 10,'), false);
});

test('M6 PancakeSwap V2 25 bps cites the page that states the fixed 0.25% fee, read 2026-12-21', () => {
  const liquidation = read('docs/LIQUIDATION.md');
  const pan = liquidation.split('\n').find((line) => line.startsWith('| PAN-01 |')) ?? '';
  assert.ok(pan.includes('https://docs.pancakeswap.finance/trade/pancakeswap-exchange/trade'));
  assert.ok(pan.includes('fixed 0.25%'));
  assert.ok(pan.includes('read 2026-12-21'));
  assert.ok(pan.includes('25 bps'));
  assert.equal(pan.includes('[PancakeSwap docs](https://docs.pancakeswap.finance/)'), false);

  const audit = read('docs/PROVIDER-AUDIT.md');
  assert.ok(audit.includes('https://docs.pancakeswap.finance/trade/pancakeswap-exchange/trade'));
  assert.ok(audit.includes('fixed 0.25%'));
  assert.ok(audit.includes('read 2026-12-21'));
});

test('M7 deploy floor coverage is stated as about 55x (at least 50x), not about 50x', () => {
  const mainnet = read('docs/MAINNET-DEPLOY.md');
  assert.ok(mainnet.includes('about 55x (at least 50x)'));
  assert.ok(mainnet.includes('about 55 times (at least 50x)'));
  assert.equal(mainnet.includes('about 50x'), false);
  assert.equal(mainnet.includes('about 50 times'), false);
  const controls = read('docs/CONTROLS.md');
  assert.ok(controls.includes('about 55x (at least 50x)'));
  assert.equal(controls.includes('about 50x'), false);
  const controlsJson = read('controls.json');
  assert.ok(controlsJson.includes('about 55x (at least 50x)'));
  assert.equal(controlsJson.includes('about 50x'), false);
  const chains = read('src/chains.ts');
  assert.ok(chains.includes('55x (at least 50x)'));
  assert.equal(chains.includes('about\n    // 50x'), false);
});

test('U1 slippage 30 bps is recorded as an operator assumption dated 2026-12-21', () => {
  const config = read('src/config.ts');
  assert.ok(config.includes('Operator assumption dated 2026-12-21'));
  assert.ok(config.includes("num('SLIPPAGE_BPS', 30)"));
  const env = read('.env.example');
  assert.ok(env.includes('Operator assumption dated 2026-12-21'));
  assert.ok(env.includes('SLIPPAGE_BPS=30'));
  const glossary = read('docs/GLOSSARY.md');
  assert.ok(glossary.includes('Operator assumption dated 2026-12-21'));
  assert.equal(glossary.includes('Conservative taker cost'), false);
  assert.ok(read('docs/PROFIT-OPTIONS.md').includes('30 bps operator slippage assumption (2026-12-21)'));
  assert.ok(read('docs/profit/weeth-pool-selector-2026-12-19.md').includes('operator assumption dated 2026-12-21'));
});

test('U2 gas limit is a 2,500,000 policy ceiling and both measured medians keep source, block, date and n', () => {
  const config = read('src/config.ts');
  assert.ok(config.includes('2,500,000 is a policy ceiling, not a measured median'));
  assert.ok(config.includes('docs/PROFIT-AUDIT-REAL.md:117'));
  assert.ok(config.includes('4,081 Base receipts'));
  assert.ok(config.includes('54,050,000-'));
  assert.ok(config.includes('67,079,583'));
  assert.ok(config.includes('2026-12-07'));
  assert.ok(config.includes('1,140,000'));
  assert.ok(config.includes('data/base-gas-tips-2026-12-21.json'));
  assert.ok(config.includes('823,671'));
  assert.ok(config.includes('66,176,414-'));
  assert.ok(config.includes('66,176,501'));
  assert.ok(config.includes('2026-12-21 11:24:46 PST'));

  const readiness = read('src/readiness.ts');
  assert.match(readiness, /ok: gasLimit >= 2_500_000n/);
  assert.ok(readiness.includes('2,500,000 policy ceiling'));
  assert.ok(readiness.includes('1,140,000 (4,081 receipts, 2026-12-07)'));
  assert.ok(readiness.includes('823,671 (n=9, 2026-12-21)'));
  assert.ok(readiness.includes('docs/PROFIT-AUDIT-REAL.md:117'));
  assert.ok(readiness.includes('data/base-gas-tips-2026-12-21.json'));
  assert.equal(readiness.includes('2_093_919'), false);

  const glossary = read('docs/GLOSSARY.md');
  assert.ok(glossary.includes('Policy ceiling, not a measured median'));
  assert.ok(glossary.includes('1,140,000'));
  assert.ok(glossary.includes('823,671'));
  assert.equal(glossary.includes('2,093,919'), false);
  const rd = read('docs/READINESS.md');
  assert.ok(rd.includes('2,500,000 policy ceiling'));
  assert.ok(rd.includes('1,140,000 (4,081 receipts, 2026-12-07)'));
  assert.ok(rd.includes('823,671 (n=9, 2026-12-21)'));
  assert.equal(rd.includes('2,093,919'), false);
  const std = read('docs/STANDARDS.md');
  assert.ok(std.includes('2,500,000'));
  assert.ok(std.includes('docs/PROFIT-AUDIT-REAL.md:117'));
  assert.ok(std.includes('data/base-gas-tips-2026-12-21.json'));
  assert.equal(std.includes('2,093,919'), false);
  const blockers = read('docs/READINESS-BLOCKERS.md');
  assert.ok(blockers.includes('2,500,000 policy ceiling'));
  assert.ok(blockers.includes('823,671 (n=9, 2026-12-21)'));
  assert.equal(blockers.includes('2,093,919'), false);
  const env = read('.env.example');
  assert.ok(env.includes('2,500,000\n# is a policy ceiling'));
  assert.ok(env.includes('1,140,000'));
  assert.ok(env.includes('823,671'));
});

test('U2/U3 Base gas and priority fee scan values are exact and config, policy and gas-bid cite it', () => {
  const scan = readJson<BaseGasTips>('data/base-gas-tips-2026-12-21.json');
  assert.equal(scan.chain, 'base');
  assert.equal(scan.chain_id, 8453);
  assert.equal(scan.pool, '0xA238Dd80C259a72e81d7e4664a9801593F98d1c5');
  assert.equal(scan.rpc_host, 'base-rpc.publicnode.com');
  assert.equal(scan.read_utc, '2026-12-21T19:24:46Z');
  assert.equal(scan.read_pt, '2026-12-21 11:24:46 PST');
  assert.equal(scan.window.from_block, 66_176_414);
  assert.equal(scan.window.to_block, 66_176_501);
  assert.equal(scan.window.blocks, 88);
  assert.equal(scan.n_events, 9);
  assert.equal(scan.n_unique_txs, 9);
  assert.equal(scan.rows.length, 9);
  assert.equal(new Set(scan.rows.map((r) => r.tx)).size, 9);

  const gas = scan.rows.map((r) => BigInt(r.gasUsed));
  const tipsWei = scan.rows.map((r) => BigInt(r.priorityFeeWei));
  for (const row of scan.rows) {
    const tip = BigInt(row.effectiveGasPriceWei) - BigInt(row.baseFeePerGasWei);
    assert.equal(tip.toString(), row.priorityFeeWei, `priority fee for ${row.tx}`);
    assert.equal(gwei(tip), row.priorityFeeGwei, `gwei string for ${row.tx}`);
  }
  assert.equal(scan.stats.gas_used_median, 823_671);
  assert.equal(Number(median(gas)), scan.stats.gas_used_median);
  assert.equal(scan.stats.gas_used_min, 539_528);
  assert.equal(Number(gas.reduce((a, b) => (a < b ? a : b))), scan.stats.gas_used_min);
  assert.equal(scan.stats.gas_used_max, 1_365_342);
  assert.equal(Number(gas.reduce((a, b) => (a > b ? a : b))), scan.stats.gas_used_max);
  assert.equal(scan.stats.priority_fee_gwei_min, '0.002');
  assert.equal(scan.stats.priority_fee_gwei_max, '1.085510207');
  assert.equal(scan.stats.priority_fee_gwei_median, '0.217605928');
  assert.equal(gwei(tipsWei.reduce((a, b) => (a < b ? a : b))), scan.stats.priority_fee_gwei_min);
  assert.equal(gwei(tipsWei.reduce((a, b) => (a > b ? a : b))), scan.stats.priority_fee_gwei_max);
  assert.equal(gwei(median(tipsWei)), scan.stats.priority_fee_gwei_median);

  const config = read('src/config.ts');
  assert.ok(config.includes('data/base-gas-tips-2026-12-21.json'));
  assert.ok(config.includes('66,176,414-66,176,501'));
  assert.ok(config.includes('9 transactions'));
  assert.ok(config.includes('0.002-1.085510207'));
  assert.ok(config.includes('0.217605928'));
  assert.ok(config.includes('2026-12-21 11:24:46 PST'));
  assert.ok(config.includes("num('PRIORITY_FEE_GWEI', 0.3)"));
  assert.equal(config.includes('0.1535'), false);

  const policy = read('docs/POLICY.md');
  assert.ok(policy.includes('data/base-gas-tips-2026-12-21.json'));
  assert.ok(policy.includes('66,176,414–66,176,501'));
  assert.ok(policy.includes('0.002–1.085510207'));
  assert.ok(policy.includes('0.217605928'));
  assert.ok(policy.includes('2026-12-21 11:24:46 PST'));
  assert.equal(policy.includes('0.1535'), false);
  const bid = read('src/gas-bid.ts');
  assert.ok(bid.includes('data/base-gas-tips-2026-12-21.json'));
  assert.ok(bid.includes('66,176,414–66,176,501'));
  assert.ok(bid.includes('0.217605928'));
  assert.ok(bid.includes('2026-12-21'));
  assert.equal(bid.includes('0.1535'), false);
});

test('U4 Base deploy floor is per-chain and never reported as shared', () => {
  const chains = read('src/chains.ts');
  const baseBlock = chains.slice(chains.indexOf("name: 'base'"), chains.indexOf("name: 'ethereum'"));
  assert.ok(baseBlock.includes('Per-chain Base deploy gas floor'));
  assert.ok(baseBlock.includes('Each chain carries its own minDeployerEthWei value'));
  assert.ok(baseBlock.includes('docs/MAINNET-DEPLOY.md:178-200'));
  assert.ok(baseBlock.includes('block 26,623,749'));
  assert.ok(baseBlock.includes('No separate Base deploy measurement exists'));
  assert.ok(baseBlock.includes('minDeployerEthWei: 5_000_000_000_000_000n'));
  assert.equal(
    /Shared\s+0\.005|shared\s+deploy\s+gas\s+floor|same floor as Base/i.test(baseBlock),
    false,
    'the Base floor must never be reported as shared',
  );
  const ethBlock = chains.slice(chains.indexOf("name: 'ethereum'"), chains.indexOf("name: 'arbitrum'"));
  assert.ok(ethBlock.includes('Per-chain Ethereum mainnet deploy gas floor'));
  assert.equal(ethBlock.includes('same floor as Base'), false);
  assert.deepEqual(deployFloorLabelProblems(chains), []);
  const bad = chains.replace(
    'Per-chain Base deploy gas floor',
    'Shared 0.005 ETH deploy gas floor approved by the owner on 2026-12-13',
  );
  assert.ok(
    deployFloorLabelProblems(bad).some((problem) => problem.includes('base deploy floor is reported as shared')),
    'a per-chain floor reported as shared must fail the gate check',
  );
  const fixes = read('docs/audit/floor-and-fee-fixes-2026-12-21.md');
  assert.ok(fixes.includes('Base deploy floor is labelled per-chain'));
});

test('U5 Arbitrum deploy floor is an explicit PLACEHOLDER with the fill steps', () => {
  const chains = read('src/chains.ts');

  const arbBlock = chains.slice(chains.indexOf("name: 'arbitrum'"));
  assert.ok(arbBlock.includes('PLACEHOLDER until Arbitrum is deployed'));
  assert.ok(arbBlock.includes("copied from Ethereum mainnet's"));
  assert.ok(arbBlock.includes('no Arbitrum deploy has been measured'));
  assert.ok(arbBlock.includes('To fill this placeholder'));
  assert.ok(arbBlock.includes('deploy transaction gasUsed and its L1 data fee'));
  assert.ok(arbBlock.includes('at a named block and host'));
  assert.ok(arbBlock.includes('California read time'));
  assert.ok(arbBlock.includes('owner approval for the Arbitrum floor'));
  assert.ok(arbBlock.includes('minDeployerEthWei: 5_000_000_000_000_000n'));
  const arbConfig = readJson<{ notes: string[] }>('config/chains/arbitrum.json');
  const floorNote = arbConfig.notes.find((note) => note.startsWith('Arbitrum deploy floor 0.005 ETH')) ?? '';
  assert.ok(floorNote.includes('explicit PLACEHOLDER'));
  assert.ok(floorNote.includes('To fill it'));
  assert.ok(floorNote.includes('deploy transaction gasUsed and its L1 data fee'));
  assert.ok(floorNote.includes('named block and host'));
  assert.ok(floorNote.includes('California read time'));
  assert.ok(floorNote.includes('owner approval'));
  const agents = read('AGENTS.md');
  assert.ok(agents.includes('explicit PLACEHOLDER (not measured)'));
  const fixes = read('docs/audit/floor-and-fee-fixes-2026-12-21.md');
  assert.ok(fixes.includes('Arbitrum deploy floor is an explicit PLACEHOLDER with the fill steps'));
});

test('U8 1inch client and research note state read-only and no fee belongs in code', () => {
  const client = read('src/oneinch.ts');
  assert.ok(client.includes('This client is read-only and is never used for net profit math'));
  assert.ok(client.includes('No 1inch'));
  assert.ok(client.includes('infrastructure fee belongs in this code'));
  assert.equal(/FEE_BPS|feeBps/.test(client), false, 'the read-only 1inch client must hold no fee constant');
  const research = read('docs/research/1inch-business-docs-2026-12-21.md');
  assert.ok(research.includes('never used for net profit math'));
  assert.ok(research.includes('no 1inch infrastructure fee belongs in the code'));
  assert.ok(research.includes('Read-only: no fee in code'));
});

test('U9 Ethereum venue fee scan covers the allowed-path hops with block, host, date and pool address', () => {
  const scan = readJson<VenueScan>('data/ethereum-venue-fees-2026-12-21.json');
  assert.equal(scan.chain, 'ethereum');
  assert.equal(scan.chain_id, 1);
  assert.equal(scan.rpc_host, 'ethereum-rpc.publicnode.com');
  assert.equal(scan.block, 26_680_818);
  assert.equal(scan.block_hash, '0xc81bde776a8d60c3ea817290580dba90735ddb60a233aaeff9ca7be1a0cfd16d');
  assert.equal(scan.read_utc, '2026-12-21T19:21:53Z');
  assert.equal(scan.read_pt, '2026-12-21 11:21:53 PST');
  assert.equal(scan.allowed_paths, 16);
  assert.equal(scan.pools.length, 14);
  assert.equal(new Set(scan.pools.map((p) => p.pool)).size, 13);
  assert.ok(scan.pools.every((p) => /^0x[0-9a-fA-F]{40}$/.test(p.pool)));
  assert.ok(scan.pools.every((p) => p.exists && p.codeBytes > 0 && BigInt(p.liquidity) >= 0n));
  assert.ok(scan.pools.every((p) => p.feeMatches && p.feeOnChain === p.feeTierBps));
  assert.ok(scan.pools.every((p) => [100, 500, 3_000, 10_000].includes(p.feeTierBps)));
  assert.deepEqual(
    scan.pools.filter((p) => BigInt(p.liquidity) === 0n).map((p) => `${p.from}/${p.to}:${p.feeTierBps}:${p.pool}`),
    ['cbBTC/WETH:10000:0xce1790BB9f2327525d5e99B2C2b92EB5a486c6f8'],
    'the only zero-liquidity pool read is recorded, not hidden',
  );
  const pairs = new Set(scan.pools.map((p) => `${p.from}/${p.to}:${p.feeTierBps}:${p.pool}`));
  for (const expected of [
    'cbETH/WETH:100:0x177622E79aCECe98C39F6E12fa78aC7Fc8a8bf62',
    'cbETH/WETH:500:0x840DEEef2f115Cf50DA625F7368C24af6fE74410',
    'wstETH/WETH:100:0x109830a1AAaD605BbF02a9dFA7B0B92EC2FB7dAa',
    'weETH/WETH:100:0x202A6012894Ae5c288eA824cbc8A9bfb26A49b93',
    'cbBTC/WETH:500:0x66DD1ACc5da42502ddD469277aed509D1de22b69',
    'cbBTC/WETH:3000:0x15aA01580ae866f9FF4DBe45E06e307941d90C7b',
    'cbBTC/WETH:10000:0xce1790BB9f2327525d5e99B2C2b92EB5a486c6f8',
    'cbBTC/USDC:500:0x54E58c986818903d2d86dAfE03f5F5E6C2cA6710',
    'cbBTC/USDC:3000:0x4548280AC92507C9092a511C7396Cbea78FA9E49',
    'EURC/USDC:500:0x95DBB3C7546F22BCE375900AbFdd64a4E5bD73d6',
    'AAVE/WETH:3000:0x5aB53EE1d50eeF2C1DD3d5402789cd27bB52c1bB',
    'tBTC/cbBTC:100:0x17156Ad656A9Bf1cE4c917B702aE366D48c37428',
  ]) {
    assert.ok(pairs.has(expected), `missing Ethereum pool read ${expected}`);
  }
  assert.equal(scan.dropped_hops.length, 1);
  assert.deepEqual(scan.dropped_hops[0]?.hop, { from: 'USDbC', to: 'WETH', fee: 500 });
  assert.ok(scan.dropped_hops[0]?.reason.includes('not in Aave reserves on ethereum'));

  const ethConfig = read('config/chains/ethereum.json');
  assert.ok(ethConfig.includes('data/ethereum-venue-fees-2026-12-21.json'));
  assert.ok(ethConfig.includes('block 26680818'));
  assert.ok(ethConfig.includes('ethereum-rpc.publicnode.com'));
  assert.ok(ethConfig.includes('2026-12-21 11:21:53 PST'));
  assert.ok(ethConfig.includes('No allowed path was widened or narrowed'));
  assert.ok(ethConfig.includes('block 26681474'));
  assert.ok(ethConfig.includes('eth.drpc.org'));
  assert.ok(ethConfig.includes('2026-12-21 13:33:20 PST'));
  assert.ok(ethConfig.includes('liquidity_recheck'));
  assert.ok(ethConfig.includes('unusable at both reads'));
  const flash = read('src/flash.ts');
  assert.ok(flash.includes('data/ethereum-venue-fees-2026-12-21.json'));
  assert.ok(flash.includes('block 26680818'));
  assert.ok(flash.includes('2026-12-21 11:21:53 PST'));
  assert.ok(flash.includes('block 26681474'));
  assert.ok(flash.includes('eth.drpc.org'));
  assert.ok(flash.includes('2026-12-21 13:33:20 PST'));

  const recheck = scan.liquidity_recheck;
  assert.ok(recheck, 'the second cbBTC/WETH 1% liquidity read must be recorded');
  assert.equal(recheck.pool, '0xce1790BB9f2327525d5e99B2C2b92EB5a486c6f8');
  assert.equal(recheck.pair, 'cbBTC/WETH 1%');
  assert.equal(recheck.rpc_host, 'eth.drpc.org');
  assert.notEqual(recheck.rpc_host, scan.rpc_host, 'the second read must use a different host');
  assert.equal(recheck.block, 26_681_474);
  assert.ok(recheck.block > scan.block, 'the second read must use a fresh block');
  assert.equal(recheck.block_hash, '0x5e2cd5e7d39a22e75dd319dad36efea28f0b90813683be0ab7297688d8a87985');
  assert.equal(recheck.block_time_utc, '2026-12-21T21:33:11.000Z');
  assert.equal(recheck.read_utc, '2026-12-21T21:33:20Z');
  assert.equal(recheck.read_pt, '2026-12-21 13:33:20 PST');
  assert.equal(recheck.feeOnChain, 10_000);
  assert.equal(recheck.liquidity, '0');
  assert.equal(recheck.status, 'OK');
  assert.equal(recheck.cbBTC_balance_raw, '1');
  assert.equal(recheck.WETH_balance_raw, '2');
  assert.ok(recheck.meaning.includes('zero active liquidity'));
  assert.ok(recheck.meaning.includes('unusable at both blocks'));
  assert.ok(recheck.meaning.includes('flag it before routing'));
  if (recheck.liquidity === '0') {
    assert.equal(recheck.status, 'OK', 'a zero liquidity needs a successful read; a failed read is FAILED, never zero');
  }
  const agents = read('AGENTS.md');
  assert.ok(agents.includes('26,681,474'));
  assert.ok(agents.includes('2026-12-21 13:33:20 PST'));
  assert.ok(agents.includes('eth.drpc.org'));
  const fixes = read('docs/audit/floor-and-fee-fixes-2026-12-21.md');
  assert.ok(fixes.includes('cbBTC/WETH 1% pool liquidity re-read'));
});

test('U10 Arbitrum venue fee scan covers the allowed-path hops with block, host, date and pool address', () => {
  const scan = readJson<VenueScan>('data/arbitrum-venue-fees-2026-12-21.json');
  assert.equal(scan.chain, 'arbitrum');
  assert.equal(scan.chain_id, 42161);
  assert.equal(scan.rpc_host, 'arb1.arbitrum.io');
  assert.equal(scan.block, 535_448_941);
  assert.equal(scan.block_hash, '0x2c4eb5ca8f56439d8ee511b5c15d18fc2a6c120c651bb57d4be7ad56a45b3142');
  assert.equal(scan.read_utc, '2026-12-21T19:21:54Z');
  assert.equal(scan.read_pt, '2026-12-21 11:21:54 PST');
  assert.equal(scan.allowed_paths, 16);
  assert.equal(scan.pools.length, 5);
  assert.equal(new Set(scan.pools.map((p) => p.pool)).size, 4);
  assert.ok(scan.pools.every((p) => /^0x[0-9a-fA-F]{40}$/.test(p.pool)));
  assert.ok(scan.pools.every((p) => p.exists && p.codeBytes > 0 && BigInt(p.liquidity) > 0n));
  assert.ok(scan.pools.every((p) => p.feeMatches && p.feeOnChain === p.feeTierBps));
  assert.ok(scan.pools.every((p) => [100, 500, 3_000].includes(p.feeTierBps)));
  const pairs = new Set(scan.pools.map((p) => `${p.from}/${p.to}:${p.feeTierBps}:${p.pool}`));
  for (const expected of [
    'WETH/USDC:500:0xC6962004f452bE9203591991D15f6b388e09E8D0',
    'USDC/WETH:500:0xC6962004f452bE9203591991D15f6b388e09E8D0',
    'wstETH/WETH:100:0x35218a1cbaC5Bbc3E57fd9Bd38219D37571b3537',
    'weETH/WETH:100:0x14353445c8329Df76e6f15e9EAD18fA2D45A8BB6',
    'AAVE/WETH:3000:0xDD672b3B768A16b9BcB4eE1060d3e8221435BeAa',
  ]) {
    assert.ok(pairs.has(expected), `missing Arbitrum pool read ${expected}`);
  }
  assert.equal(scan.dropped_hops.length, 10);
  for (const symbol of ['cbETH', 'USDbC', 'cbBTC', 'EURC', 'tBTC']) {
    assert.ok(
      scan.dropped_hops.some((d) => d.hop.from === symbol || d.hop.to === symbol),
      `dropped hops must record ${symbol}`,
    );
  }
  assert.ok(scan.dropped_hops.every((d) => d.reason.includes('not in Aave reserves on arbitrum')));

  const arbConfig = read('config/chains/arbitrum.json');
  assert.ok(arbConfig.includes('data/arbitrum-venue-fees-2026-12-21.json'));
  assert.ok(arbConfig.includes('block 535448941'));
  assert.ok(arbConfig.includes('arb1.arbitrum.io'));
  assert.ok(arbConfig.includes('2026-12-21 11:21:54 PST'));
  assert.ok(arbConfig.includes('No allowed path was widened or narrowed'));
  const flash = read('src/flash.ts');
  assert.ok(flash.includes('data/arbitrum-venue-fees-2026-12-21.json'));
  assert.ok(flash.includes('block 535448941'));
  assert.ok(flash.includes('2026-12-21 11:21:54 PST'));
});

test('F1/F2 owner instructions are marked operator assumptions and no source URL is invented', () => {
  const audit = read('docs/audit/floor-and-fee-numbers-vs-source-2026-12-21.md');
  assert.ok(audit.includes('OPERATOR ASSUMPTION (F1, closed 2026-12-21)'));
  assert.ok(audit.includes('OPERATOR ASSUMPTION (F2, closed 2026-12-21)'));
  assert.ok(audit.includes('Closed 2026-12-21 as an operator assumption'));
  assert.ok(audit.includes('no source URL exists'));
  assert.equal(audit.includes('**FAILED SOURCE (F1).**'), false);
  assert.equal(audit.includes('**FAILED SOURCE (F2)'), false);

  const fixes = read('docs/audit/floor-and-fee-fixes-2026-12-21.md');
  assert.ok(fixes.includes('Closed as operator assumptions with no source URL'));
  assert.ok(fixes.includes('No link was invented; the docs say no source URL or stored message exists'));

  for (const file of ['src/profit-floor.ts', 'src/min-profit-bps.ts']) {
    const text = read(file);
    assert.ok(text.includes('operator assumption'), `${file} must mark the rule an operator assumption`);
    assert.ok(text.includes('No source URL or stored message exists'), `${file} must say no source exists`);
    assert.equal(/https?:\/\//.test(text), false, `${file} must not invent a source URL`);
  }
  const agents = read('AGENTS.md');
  assert.ok(agents.includes('Operator\n  assumption dated 2026-12-17 22:29 PT; no source URL or stored message exists'));
  const policy = read('docs/POLICY.md');
  assert.ok(policy.includes('**operator assumption**. No source URL or stored\nmessage exists'));
  const glossary = read('docs/GLOSSARY.md');
  assert.ok(glossary.includes('operator assumption dated 2026-12-17 22:29 PT with no source URL'));
});

test('AGENTS.md source register carries every new value with source, block/window and California read time', () => {
  const agents = read('AGENTS.md');
  for (const needle of [
    'Floor and fee source register (m245b, 2026-12-21)',
    '9,229,457',
    '7,691,214',
    '622,971',
    '1,198,285',
    '650,000',
    '21,000',
    '823,671',
    '0.217605928',
    '1.085510207',
    '1,140,000',
    '2,500,000',
    '30 bps is an operator assumption',
    '26,680,818',
    '535,448,941',
    '73,298,514',
    '535,337,098',
    '26,623,749',
    '2026-12-21 11:24:47 PST',
    '2026-12-21 11:24:46 PST',
    '2026-12-21 11:21:53 PST',
    '2026-12-21 11:21:54 PST',
    '2026-12-21 02:47:58 PST',
    '2026-12-21 02:48:02 PST',
    '2026-12-07',
    '2026-12-13',
    'https://docs.pancakeswap.finance/trade/pancakeswap-exchange/trade',
  ]) {
    assert.ok(agents.includes(needle), `AGENTS.md source register is missing: ${needle}`);
  }
});
