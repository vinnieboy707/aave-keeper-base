/**
 * The allowlist step's refusals, one test each.
 *
 * Remove any refusal from `src/allow-paths.ts` and one of these goes red. The
 * tests are offline: reserves, pools and balances are values, not network calls.
 */
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, it } from 'node:test';
import type { Address } from 'viem';
import {
  chainRefusal,
  gasRefusal,
  keyRefusals,
  ownerCallDryRun,
  ownerGasCeilingUsd,
  ownerSpendRefusal,
  parsePathLabel,
  pathHops,
  planPaths,
  readBackRefusal,
  recordScriptRefusal,
  reserveRefusal,
} from '../src/allow-paths.js';
import { verifyAuditChain } from '../src/policy.js';
import { SWAP_PATHS } from '../src/flash.js';
import { readSpec } from '../src/spec.js';

const OWNER = '0xbdf5cC5F73e81E5BE2d495f04BAc1A864372407a' as Address;
const STRANGER = '0x7e0E77002DDb8482707086F9e3d97c8F9cd1350f' as Address;
const WETH = '0xC02aaA39b223FE8D0A0e5C4F27eAD9083C756Cc2' as Address;
const USDC = '0xA0b86991c6218b36c1d19D4a2e9Eb0cE3606eB48' as Address;
const WBTC = '0x2260FAC5E5542a773Aa44fBCfeDf7C193bc2C599' as Address;

describe('the chain comes from config', () => {
  it('refuses an RPC that answers as another chain, and names both', () => {
    assert.equal(chainRefusal({ rpcChainId: 1, wantedChainId: 1, wantedName: 'ethereum' }), undefined);
    const refusal = chainRefusal({ rpcChainId: 8453, wantedChainId: 1, wantedName: 'ethereum' }) ?? '';
    assert.match(refusal, /the RPC reports chain 8453, expected 1 \(ethereum\)/);
    assert.match(refusal, /Nothing was signed/);
  });
});

describe('the key must be the contract owner', () => {
  it('refuses a key that is not owner(), and names both addresses', () => {
    const refusals = keyRefusals({ signer: STRANGER, onChainOwner: OWNER, configuredOwner: undefined, source: 'OWNER_KEY' });
    assert.equal(refusals.length, 1);
    assert.match(refusals[0] ?? '', new RegExp(STRANGER));
    assert.match(refusals[0] ?? '', new RegExp(OWNER));
    assert.match(refusals[0] ?? '', /setPathAllowed is owner-only/);
  });

  it('refuses a key that disagrees with OWNER_ADDRESS', () => {
    const refusals = keyRefusals({ signer: STRANGER, onChainOwner: STRANGER, configuredOwner: OWNER, source: 'PROMPT' });
    assert.equal(refusals.length, 1);
    assert.match(refusals[0] ?? '', /OWNER_ADDRESS/);
  });

  it('accepts the owner, configured or not', () => {
    assert.deepEqual(keyRefusals({ signer: OWNER, onChainOwner: OWNER, configuredOwner: OWNER, source: 'OWNER_KEY' }), []);
    assert.deepEqual(keyRefusals({ signer: OWNER, onChainOwner: OWNER, configuredOwner: undefined, source: 'OWNER_KEY' }), []);
  });
});

describe('the owner pays for every pending send', () => {
  it('refuses a balance below the estimated gas', () => {
    const refusal = gasRefusal({ balanceWei: 1_000n, costWei: 2_000n, chainName: 'ethereum' }) ?? '';
    assert.match(refusal, /holds 1000 wei/);
    assert.match(refusal, /2000 wei of estimated gas/);
    assert.equal(gasRefusal({ balanceWei: 2_000n, costWei: 2_000n, chainName: 'ethereum' }), undefined);
  });
});

describe('owner calls have a named spend ceiling (F8)', () => {
  it('defaults OWNER_GAS_CEILING_USD to 1.00 and refuses a bad value loudly', () => {
    assert.equal(ownerGasCeilingUsd(undefined), 1);
    assert.equal(ownerGasCeilingUsd(''), 1);
    assert.equal(ownerGasCeilingUsd('   '), 1);
    assert.equal(ownerGasCeilingUsd('2.5'), 2.5);
    assert.throws(() => ownerGasCeilingUsd('0'), /OWNER_GAS_CEILING_USD must be a positive finite USD amount/);
    assert.throws(() => ownerGasCeilingUsd('-1'), /OWNER_GAS_CEILING_USD/);
    assert.throws(() => ownerGasCeilingUsd('abc'), /OWNER_GAS_CEILING_USD/);
    assert.throws(() => ownerGasCeilingUsd('Infinity'), /OWNER_GAS_CEILING_USD/);
  });

  it('refuses an owner call above the ceiling and passes one at or below it', () => {
    // 0.001 ETH at 1000 USD/ETH is exactly 1.00 USD: the ceiling is inclusive.
    assert.equal(ownerSpendRefusal({ costEth: 0.001, ethUsd: 1000, ceilingUsd: 1 }), undefined);
    assert.equal(ownerSpendRefusal({ costEth: 0.0009, ethUsd: 1000, ceilingUsd: 1 }), undefined);
    const over = ownerSpendRefusal({ costEth: 0.0011, ethUsd: 1000, ceilingUsd: 1 }) ?? '';
    assert.match(over, /above the OWNER_GAS_CEILING_USD ceiling of \$1\.00 USD/);
    assert.match(over, /Nothing was signed/);
    const noPrice = ownerSpendRefusal({ costEth: 0.001, ethUsd: undefined, ceilingUsd: 1 }) ?? '';
    assert.match(noPrice, /ETH price could not be read/);
    assert.match(noPrice, /spend ceiling cannot be checked/);
    assert.match(ownerSpendRefusal({ costEth: Number.NaN, ethUsd: 1000, ceilingUsd: 1 }) ?? '', /not a usable amount/);
  });

  it('every owner call script enforces the ceiling from the chain oracle', () => {
    for (const file of [
      'scripts/set-min-profit-bps.ts',
      'scripts/set-operator.ts',
      'scripts/allow-paths.ts',
      'scripts/rescue-tokens.ts',
      'scripts/sweep.ts',
    ]) {
      const source = readFileSync(file, 'utf8');
      assert.match(source, /ownerGasCeilingUsd\(/, `${file} must read OWNER_GAS_CEILING_USD`);
      assert.match(source, /ownerSpendRefusal\(/, `${file} must refuse above the owner spend ceiling`);
      assert.match(source, /getAssetPrice/, `${file} must price the call from the chain oracle`);
    }
  });
});

describe('owner scripts refuse until confirmed and write a refusal audit row (F9, F10, F12)', () => {
  it('requires --confirm to send, honours DRY_RUN=true and keeps --dry-run', () => {
    assert.equal(ownerCallDryRun({ argv: [], env: {} }), true, 'no --confirm is a dry run');
    assert.equal(ownerCallDryRun({ argv: ['--confirm'], env: {} }), false, '--confirm with no dry env sends');
    assert.equal(ownerCallDryRun({ argv: ['--confirm'], env: { DRY_RUN: 'true' } }), true, 'DRY_RUN=true wins over --confirm');
    assert.equal(ownerCallDryRun({ argv: ['--confirm', '--dry-run'], env: {} }), true, '--dry-run wins over --confirm');
    assert.equal(ownerCallDryRun({ argv: [], env: { DRY_RUN: 'false' } }), true, 'DRY_RUN=false alone must not send');
    assert.equal(ownerCallDryRun({ argv: ['--confirm'], env: { DRY_RUN: 'false' } }), false);
  });

  it('set-operator and allow-paths both use the confirm rule', () => {
    for (const file of ['scripts/set-operator.ts', 'scripts/allow-paths.ts']) {
      assert.match(readFileSync(file, 'utf8'), /ownerCallDryRun\(/, `${file} must use ownerCallDryRun`);
    }
  });

  it('writes a hashed refusal audit row for a script and keeps the message', () => {
    const dir = mkdtempSync(join(tmpdir(), 'script-refusal-audit-'));
    const file = join(dir, 'audit.jsonl');
    try {
      const message = recordScriptRefusal('set-operator', new Error('refused x'), file);
      assert.equal(message, 'refused x');
      const rows = readFileSync(file, 'utf8')
        .trim()
        .split('\n')
        .map((line) => JSON.parse(line) as { event?: string; script?: string; error?: string });
      assert.equal(rows.length, 1);
      assert.equal(rows[0]?.event, 'refusal');
      assert.equal(rows[0]?.script, 'set-operator');
      assert.match(rows[0]?.error ?? '', /refused x/);
      assert.equal(verifyAuditChain(file).ok, true, 'the refusal row must continue the hash chain');
      const plain = recordScriptRefusal('sweep', 'plain failure', file);
      assert.equal(plain, 'plain failure');
      assert.equal(readFileSync(file, 'utf8').trim().split('\n').length, 2);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('every script that can broadcast writes a refusal audit row in its catch', () => {
    for (const [file, name] of [
      ['scripts/set-min-profit-bps.ts', 'set-min-profit-bps'],
      ['scripts/set-operator.ts', 'set-operator'],
      ['scripts/allow-paths.ts', 'allow-paths'],
      ['scripts/rescue-tokens.ts', 'rescue-tokens'],
      ['scripts/sweep.ts', 'sweep'],
      ['scripts/deploy.ts', 'deploy'],
      ['scripts/finish-mainnet.ts', 'finish-mainnet'],
    ] as const) {
      const source = readFileSync(file, 'utf8');
      assert.match(source, /recordScriptRefusal\(/, `${file} must write a refusal audit row`);
      assert.ok(source.includes(`recordScriptRefusal('${name}'`), `${file} must name itself in the refusal audit row`);
    }
  });
});

describe('a token is read on chain, never remembered', () => {
  it('refuses a token with no code: a failed read, not a path', () => {
    const refusal = reserveRefusal({ symbol: 'FAKE', address: STRANGER, code: '0x', decimals: 18 }) ?? '';
    assert.match(refusal, /no code on this chain/);
    assert.match(refusal, /FAILED read, not a path/);
    assert.equal(reserveRefusal({ symbol: 'WETH', address: WETH, code: '0x6000', decimals: 18 }), undefined);
  });

  it('refuses a token with no usable decimals', () => {
    assert.match(reserveRefusal({ symbol: 'X', address: WETH, code: '0x6000', decimals: 0 }) ?? '', /no usable decimals/);
  });
});

describe('the path plan follows this chain', () => {
  const reserves = new Map<string, Address>([
    ['WETH', WETH],
    ['USDC', USDC],
    ['WBTC', WBTC],
  ]);
  const everyPool = (): Address => USDC;

  it('keeps a path whose symbols are reserves and whose pool exists', () => {
    const rows = planPaths({ basePaths: [{ label: 'WETH → USDC, 0.05%' }], reserves, poolAt: everyPool });
    assert.equal(rows[0]?.status, 'ok');
    if (rows[0]?.status === 'ok') {
      assert.deepEqual(rows[0].path.addresses, [WETH, USDC]);
      assert.deepEqual(rows[0].path.fees, [500]);
    }
  });

  it('drops a Base-only asset and says why', () => {
    // cbETH is a Base reserve with no mainnet reserve in this map.
    const rows = planPaths({ basePaths: [{ label: 'cbETH → WETH, 0.01%' }], reserves, poolAt: everyPool });
    assert.equal(rows[0]?.status, 'dropped');
    if (rows[0]?.status === 'dropped') assert.match(rows[0].reason, /cbETH is not a reserve on this chain/);
  });

  it('drops a path whose fee tier has no live pool', () => {
    const rows = planPaths({
      basePaths: [{ label: 'WBTC → WETH, 0.3%' }],
      reserves,
      poolAt: (_from, _to, fee) => (fee === 3000 ? undefined : USDC),
    });
    assert.equal(rows[0]?.status, 'dropped');
    if (rows[0]?.status === 'dropped') assert.match(rows[0].reason, /no live Uniswap V3 pool: WBTC\/WETH has no pool at 3000/);
  });

  it('drops a two-hop path when either hop has no pool', () => {
    const rows = planPaths({
      basePaths: [{ label: 'WBTC → WETH 0.05% → USDC 0.05%' }],
      reserves,
      poolAt: (from, to) => (from === WETH && to === USDC ? USDC : undefined),
    });
    assert.equal(rows[0]?.status, 'dropped');
  });

  it('lists the hops a label resolves to, and says no when a symbol has no reserve', () => {
    assert.deepEqual(pathHops({ label: 'WETH → USDC, 0.05%', reserves })?.addresses, [WETH, USDC]);
    assert.deepEqual(pathHops({ label: 'WETH → USDC, 0.05%', reserves })?.fees, [500]);
    assert.equal(pathHops({ label: 'cbETH → WETH, 0.01%', reserves }), undefined);
  });

  it('reads the keeper list: the label decides the symbols', () => {
    assert.deepEqual(parsePathLabel('WETH → USDC, 0.05%'), { symbols: ['WETH', 'USDC'], fees: [500] });
    assert.deepEqual(parsePathLabel('tBTC → cbBTC 0.01% → USDC 0.05%'), {
      symbols: ['tBTC', 'cbBTC', 'USDC'],
      fees: [100, 500],
    });
    assert.equal(parsePathLabel('not a path'), undefined);
    // The keeper's own table is the source of truth, and every row parses.
    for (const path of SWAP_PATHS) assert.ok(parsePathLabel(path.label) !== undefined, path.label);
  });
});

describe('the read back decides', () => {
  it('accepts every path allowed and refuses one short', () => {
    assert.equal(readBackRefusal({ allowed: 16, total: 16 }), undefined);
    const refusal = readBackRefusal({ allowed: 15, total: 16 }) ?? '';
    assert.match(refusal, /1 of 16 path\(s\) are still refused/);
  });
});

describe('the step cannot sign without a chain entry', () => {
  it('takes no hardcoded Base chain', () => {
    const script = readFileSync('scripts/allow-paths.ts', 'utf8');
    assert.equal(script.includes("from 'viem/chains'"), false, 'the script imports a hardcoded chain');
    assert.equal(/expected 8453/.test(script), false, 'the script hardcodes 8453');
    assert.match(script, /chainEntry\(cfg\.chainId\)/);
  });
});


/**
 * The eight near-1.00 mainnet accounts read on chain at block 26645670: six hold
 * weETH against WETH debt and two hold wstETH against WETH debt. The mainnet
 * allowlist is the sixteen spec rows less the one marked dropped on mainnet
 * (USDbC), so fifteen allowed paths. Removing either exit must fail here, not
 * at a live send.
 */
const EIGHT_ACCOUNT_MAINNET_PATHS = [
  { account: '0xe83f596297dc4ebbd97e7e17843716103cddbdf6', collateral: 'weETH', debt: 'WETH', label: 'weETH → WETH, 0.01%' },
  { account: '0x47f6604c7e2a5ae066b9272dfd693dac5ca65292', collateral: 'weETH', debt: 'WETH', label: 'weETH → WETH, 0.01%' },
  { account: '0xe2d6048b90c127f6e9eeacba729bcedfac497a88', collateral: 'wstETH', debt: 'WETH', label: 'wstETH → WETH, 0.01%' },
  { account: '0x6ddb8eac7ad4f906d6de85a2faa9018eeeb9cadc', collateral: 'weETH', debt: 'WETH', label: 'weETH → WETH, 0.01%' },
  { account: '0x25d84ad48ec789cf91b2d0b288cdbbd1a9819191', collateral: 'weETH', debt: 'WETH', label: 'weETH → WETH, 0.01%' },
  { account: '0x35cc2deae6c2f9f36ab9c3715e86c1733f5d8804', collateral: 'weETH', debt: 'WETH', label: 'weETH → WETH, 0.01%' },
  { account: '0xafbf278e06d2269aba2a4898afbab2ecb2584924', collateral: 'weETH', debt: 'WETH', label: 'weETH → WETH, 0.01%' },
  { account: '0x19647b0e6f6e3776378dac18047148d324472e02', collateral: 'wstETH', debt: 'WETH', label: 'wstETH → WETH, 0.01%' },
] as const;

describe('the mainnet allowlist keeps the exits the eight near-1.00 accounts need', () => {
  it('keeps weETH to WETH 0.01% and wstETH to WETH 0.01% for all eight accounts', () => {
    const { spec } = readSpec();
    const mainnet = spec.swapPaths.filter((row) => {
      if (row.allowed !== true) return false;
      const note = (row as { mainnet?: unknown }).mainnet;
      return !(typeof note === 'string' && note.startsWith('dropped'));
    });
    for (const account of EIGHT_ACCOUNT_MAINNET_PATHS) {
      const row = mainnet.find((entry) => entry.label === account.label);
      assert.ok(
        row !== undefined,
        `the mainnet allowlist is missing ${account.label}, the ${account.collateral} -> ${account.debt} exit for ${account.account}`,
      );
      const path = SWAP_PATHS.find((entry) => entry.label === account.label);
      assert.ok(
        path !== undefined,
        `the keeper no longer carries ${account.label}, the ${account.collateral} -> ${account.debt} exit for ${account.account}`,
      );
      assert.equal(path.hash, row.hash, `${account.label} must be the same path in code and spec`);
    }
    assert.equal(mainnet.length, 15, 'the real mainnet allowlist has fifteen allowed paths');
  });
});
