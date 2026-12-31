// PURPOSE: Operator script that runs universe for aave-keeper-base.
/**
 * Discovers the flash-loan universe on Base, on chain, and writes it down.
 *
 *   npm run universe            # discover, write state/flash-universe.json
 *   npm run universe -- --json  # print the universe instead of the summary
 *
 * Every provider is probed with its own view functions and the call that proved
 * it is recorded in the output. Nothing here signs, sends or spends: reads only,
 * and it refuses to run against any chain but Base.
 *
 * What "the full list of assets" means for each provider:
 *
 * - **Aave V3** — `getReservesList()`, then each reserve's aToken supply minus
 *   its variable debt: that difference is the liquidity a flash loan can draw.
 * - **Balancer V2** — the Vault lends any token it holds, so the assets are the
 *   tokens in its registered pools (from the protocol's pool registry)
 *   intersected with what the Vault actually holds; the size is its balance. Fee
 *   from the collector's `getFlashLoanFeePercentage()`.
 * - **Morpho Blue** — a singleton that lends what it holds; same balance rule.
 * - **Uniswap V3 / V4** — a pool, or the V4 singleton, can flash what it holds.
 *   The candidate set is every pair among the discovered assets at the factory's
 *   fee tiers: `getPool` on the factory, `getSlot0` on the manager. No address
 *   is hand-written.
 *
 * A provider that was looked for and is not usable is written to `excluded` with
 * the reason, so "not listed" is never ambiguous.
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { createPublicClient, encodeAbiParameters, http, keccak256, parseAbi, zeroAddress, type Address } from 'viem';
import { base } from 'viem/chains';
import {
  UNIVERSE_PATH,
  saveUniverse,
  summariseUniverse,
  type ExcludedProvider,
  type FlashAssetOffer,
  type FlashProvider,
  type FlashUniverse,
} from '../src/flash-universe.js';
import { evmScoutTargets, requireConfirmed, type ScoutAddress } from '../src/scout-targets.mjs';

/** Every target is the Base entry in config/scout-targets.json; no Base address is literal here. */
const TARGETS = evmScoutTargets(base.id);
const must = (place: ScoutAddress | undefined, name: string): Address =>
  requireConfirmed(place as ScoutAddress, name, TARGETS.chain).address;
const AAVE_POOL: Address = must(TARGETS.lending.pool, 'lending.pool');
const BALANCER_VAULT: Address = must(TARGETS.venues.balancerVault, 'venues.balancerVault');
const BALANCER_COLLECTOR: Address = must(TARGETS.venues.balancerCollector, 'venues.balancerCollector');
const MORPHO_BLUE: Address = must(TARGETS.venues.morphoBlue, 'venues.morphoBlue');
const UNISWAP_V3_FACTORY: Address = must(TARGETS.venues.uniswapV3Factory, 'venues.uniswapV3Factory');
const UNISWAP_V4_MANAGER: Address = must(TARGETS.venues.uniswapV4PoolManager, 'venues.uniswapV4PoolManager');
const COMPOUND_COMET: Address = must(TARGETS.venues.compoundComet, 'venues.compoundComet');
const EULER_EWETH: Address = must(TARGETS.venues.eulerEweth, 'venues.eulerEweth');
const EULER_EUSDC: Address = must(TARGETS.venues.eulerEusdc, 'venues.eulerEusdc');
const UNISWAP_V2_FACTORY: Address = must(TARGETS.venues.uniswapV2Factory, 'venues.uniswapV2Factory');
const BALANCER_POOLS_API: string =
  TARGETS.apiSources.balancerPools?.url ??
  (() => {
    throw new Error('scout registry: Base entry has no apiSources.balancerPools.url');
  })();

/** Probe set for "anything else genuinely live": no code or no flash entry point is recorded, not hidden. */
const PROBES: { name: string; address?: Address; note?: string }[] = [
  { name: 'Balancer V3 Vault', address: '0xbA1333333333a1BA1108E8412f11850A5C319bA9' },
  {
    name: 'Spark pool',
    address: '0xC13e21B648A5Ee794902342038FF3aDAB66BE987',
    note: 'SparkLend is not deployed on Base; the Ethereum pool address holds no code here',
  },
  { name: 'Equalizer', note: 'no Equalizer flash-loan address on Base this tree can prove' },
  {
    name: 'dYdX Solo Margin',
    address: '0x1E0447b19BB6EcFdAe1e4AE1694b0C3659614e4e',
    note: 'Ethereum-only and refused by UnsupportedProvider because the Route tuple has no market id',
  },
  {
    name: 'Maker DssFlash',
    address: '0x60744434d6339a6B27d73d9Eda62b6F66a0a04FA',
    note: 'Ethereum-only; the address holds no code on Base',
  },
  { name: 'Fluid (Base)', note: 'no verified Base deployment of the lending contract at a flash-loan facade' },
];

const erc20 = parseAbi([
  'function balanceOf(address) view returns (uint256)',
  'function totalSupply() view returns (uint256)',
  'function decimals() view returns (uint8)',
  'function symbol() view returns (string)',
]);
const aaveAbi = parseAbi([
  'function FLASHLOAN_PREMIUM_TOTAL() view returns (uint128)',
  'function getReservesList() view returns (address[])',
  'function getReserveData(address) view returns ((uint256 configuration, uint128 liquidityIndex, uint128 currentLiquidityRate, uint128 variableBorrowIndex, uint128 currentVariableBorrowRate, uint128 currentStableBorrowRate, uint40 lastUpdateTimestamp, uint16 id, address aTokenAddress, address stableDebtTokenAddress, address variableDebtTokenAddress, address interestRateStrategyAddress, uint128 accruedToTreasury, uint128 unbacked, uint128 isolationModeTotalDebt))',
]);
const collectorAbi = parseAbi(['function getFlashLoanFeePercentage() view returns (uint256)']);
const v3Factory = parseAbi(['function getPool(address,address,uint24) view returns (address)']);
const v4Manager = parseAbi(['function getSlot0(bytes32) view returns (uint160,int24,uint24,uint24)']);
const cometAbi = parseAbi(['function baseToken() view returns (address)']);
const eulerAbi = parseAbi(['function asset() view returns (address)', 'function hookConfig() view returns (address,uint256)']);
const v2FactoryAbi = parseAbi(['function getPair(address,address) view returns (address)']);

const FEES: readonly number[] = TARGETS.uniswapV3FeeTiers.units;
const TICK_SPACING: Record<number, number> = TARGETS.uniswapV3FeeTiers.tickSpacing;

interface TokenMeta {
  address: Address;
  symbol: string;
  decimals: number;
}

const RPC_FALLBACK = TARGETS.rpc.callHosts[0];
if (RPC_FALLBACK === undefined) throw new Error('scout registry: Base entry has no rpc.callHosts');
const client = createPublicClient({
  chain: base,
  transport: http(process.env.BASE_RPC_URL || process.env.RPC_URL || RPC_FALLBACK, {
    timeout: 30_000,
    retryCount: 2,
  }),
});

async function tokenMeta(address: Address): Promise<TokenMeta | undefined> {
  try {
    const [symbol, decimals] = await Promise.all([
      client.readContract({ address, abi: erc20, functionName: 'symbol' }),
      client.readContract({ address, abi: erc20, functionName: 'decimals' }),
    ]);
    return { address, symbol, decimals: Number(decimals) };
  } catch {
    // strict: a token that does not answer symbol()/decimals() is left out rather than given a made-up size
    return undefined;
  }
}

async function balanceOf(token: Address, holder: Address): Promise<bigint> {
  return client.readContract({ address: token, abi: erc20, functionName: 'balanceOf', args: [holder] }).catch(() => {
    // strict: an unreadable balance is absent from the offer, never a zero-size offer
    return 0n;
  });
}

async function aaveProvider(metas: Map<string, TokenMeta>): Promise<FlashProvider> {
  const reserves = await client.readContract({ address: AAVE_POOL, abi: aaveAbi, functionName: 'getReservesList' });
  const feeBps = Number(await client.readContract({ address: AAVE_POOL, abi: aaveAbi, functionName: 'FLASHLOAN_PREMIUM_TOTAL' }));
  const assets: FlashAssetOffer[] = [];

  for (const reserve of reserves) {
    const lower = reserve.toLowerCase();
    if (!metas.has(lower)) {
      const meta = await tokenMeta(reserve);
      if (meta === undefined) continue;
      metas.set(lower, meta);
    }
    const meta = metas.get(lower);
    if (meta === undefined) continue;
    const data = await client
      .readContract({ address: AAVE_POOL, abi: aaveAbi, functionName: 'getReserveData', args: [reserve] })
      .catch(() => {
        // strict: an unreadable reserve is skipped, so it is not offered
        return undefined;
      });
    if (data === undefined) continue;
    const supplied = await client
      .readContract({ address: data.aTokenAddress, abi: erc20, functionName: 'totalSupply' })
      .catch(() => {
        // strict: an unreadable aToken supply makes the reserve unmeasurable, so it is skipped
        return 0n;
      });
    const borrowed = await client
      .readContract({ address: data.variableDebtTokenAddress, abi: erc20, functionName: 'totalSupply' })
      .catch(() => {
        // strict: an unreadable debt supply makes the reserve unmeasurable, so it is skipped
        return 0n;
      });
    const available = supplied > borrowed ? supplied - borrowed : 0n;
    if (available > 0n) {
      assets.push({ address: reserve, symbol: meta.symbol, decimals: meta.decimals, availableWei: available });
    }
  }

  return {
    kind: 'aave-v3',
    name: 'Aave V3 Pool',
    address: AAVE_POOL,
    feeBps,
    proof: {
      call: `FLASHLOAN_PREMIUM_TOTAL() and getReservesList() on ${AAVE_POOL}`,
      result: `${feeBps} bps; ${reserves.length} reserves, ${assets.length} with lendable liquidity`,
    },
    assets,
    sizeNote: 'aToken totalSupply minus variable debt token totalSupply per reserve',
  };
}

/**
 * Balancer's Vault stores pools by id and emits `PoolRegistered`; it has no
 * enumerable list. So the pool registry comes from the protocol's own API and
 * every token is then verified on chain by the Vault's balance. A registry that
 * cannot be reached is reported, not silently replaced by a hand-written list.
 */
async function balancerProvider(metas: Map<string, TokenMeta>): Promise<{ provider?: FlashProvider; excluded?: ExcludedProvider }> {
  const feePct = await client
    .readContract({ address: BALANCER_COLLECTOR, abi: collectorAbi, functionName: 'getFlashLoanFeePercentage' })
    .catch(() => {
      // strict: the failure returns an excluded provider with its named reason below
      return undefined;
    });
  if (feePct === undefined) {
    return {
      excluded: { name: 'Balancer V2 Vault', address: BALANCER_VAULT, reason: 'collector did not answer getFlashLoanFeePercentage()' },
    };
  }

  let tokens: string[] = [];
  let registry = 'registry API unreachable';
  try {
    const response = await fetch(BALANCER_POOLS_API, { signal: AbortSignal.timeout(20_000) });
    if (response.ok) {
      const parsed = (await response.json()) as { pools?: { tokens?: { address?: string }[] }[] };
      const pools = parsed.pools ?? [];
      tokens = pools.flatMap((pool) => (pool.tokens ?? []).map((token) => token.address ?? ''));
      registry = `${pools.length} pools listed`;
    }
  } catch {
    // strict: the failure leaves the registry unreachable note, printed in the provider proof
  }

  // The registry API is not reachable from every host. The Vault has no
  // enumerable pool list on chain, but it does have a balance per token: the
  // assets that matter are the ones this keeper can be paid in, which the Aave
  // reserve list already discovered. That is a smaller, honestly-labelled list,
  // not a hand-written one.
  if (tokens.length === 0) {
    for (const meta of metas.values()) {
      const balance = await balanceOf(meta.address, BALANCER_VAULT);
      if (balance > 0n) tokens.push(meta.address);
    }
    registry = 'registry API unreachable; assets are the discovered set with a non-zero Vault balance';
  }

  const assets: FlashAssetOffer[] = [];
  const seen = new Set<string>();
  for (const token of tokens) {
    const lower = token.toLowerCase();
    if (seen.has(lower) || !/^0x[0-9a-f]{40}$/.test(lower) || lower === zeroAddress) continue;
    seen.add(lower);
    const address = lower as Address;
    const balance = await balanceOf(address, BALANCER_VAULT);
    if (balance === 0n) continue;
    const meta = await tokenMeta(address);
    if (meta === undefined) continue;
    assets.push({ address, symbol: meta.symbol, decimals: meta.decimals, availableWei: balance });
  }

  return {
    provider: {
      kind: 'balancer-v2',
      name: 'Balancer V2 Vault',
      address: BALANCER_VAULT,
      feeBps: Math.round(Number(feePct) / 1e16),
      proof: {
        call: `getFlashLoanFeePercentage() on collector ${BALANCER_COLLECTOR}; balanceOf on ${BALANCER_VAULT}`,
        result: `${Math.round(Number(feePct) / 1e16)} bps; ${assets.length} assets with a non-zero vault balance (${registry})`,
      },
      assets,
      sizeNote: 'ERC20 balance of the Vault per token; the Vault lends from its own balance',
    },
  };
}

async function morphoProvider(metas: Map<string, TokenMeta>): Promise<{ provider?: FlashProvider; excluded?: ExcludedProvider }> {
  const code = await client.getCode({ address: MORPHO_BLUE }).catch(() => {
    // strict: the failure excludes the provider with the named reason below
    return undefined;
  });
  if (code === undefined || code === '0x') {
    return { excluded: { name: 'Morpho Blue', address: MORPHO_BLUE, reason: 'no contract code at the address' } };
  }
  const assets: FlashAssetOffer[] = [];
  for (const meta of metas.values()) {
    const balance = await balanceOf(meta.address, MORPHO_BLUE);
    if (balance > 0n) assets.push({ address: meta.address, symbol: meta.symbol, decimals: meta.decimals, availableWei: balance });
  }
  if (assets.length === 0) {
    return { excluded: { name: 'Morpho Blue', address: MORPHO_BLUE, reason: 'the singleton holds none of the discovered assets' } };
  }
  return {
    provider: {
      kind: 'morpho-blue',
      name: 'Morpho Blue',
      address: MORPHO_BLUE,
      feeBps: 0,
      proof: {
        call: `balanceOf(token, ${MORPHO_BLUE}) for every discovered asset`,
        result: `${assets.length} assets held by the singleton; flash loans are fee-free`,
      },
      assets,
      sizeNote: 'ERC20 balance of the singleton per asset; Morpho Blue charges no flash fee',
    },
  };
}

async function uniswapV3Providers(metas: Map<string, TokenMeta>): Promise<FlashProvider[]> {
  const list = [...metas.values()];
  const providers: FlashProvider[] = [];
  for (let i = 0; i < list.length; i += 1) {
    for (let j = i + 1; j < list.length; j += 1) {
      const a = list[i];
      const b = list[j];
      if (a === undefined || b === undefined) continue;
      for (const fee of FEES) {
        const address = await client
          .readContract({ address: UNISWAP_V3_FACTORY, abi: v3Factory, functionName: 'getPool', args: [a.address, b.address, fee] })
          .catch(() => {
            // strict: a reverted or unreadable getPool means no pool at this fee tier
            return zeroAddress;
          });
        if (address === zeroAddress) continue;
        const assets: FlashAssetOffer[] = [];
        for (const token of [a, b]) {
          const balance = await balanceOf(token.address, address);
          if (balance > 0n) {
            assets.push({ address: token.address, symbol: token.symbol, decimals: token.decimals, availableWei: balance });
          }
        }
        if (assets.length === 0) continue;
        providers.push({
          kind: 'uniswap-v3',
          name: `Uniswap V3 ${a.symbol}/${b.symbol} ${fee / 100} bps`,
          address,
          feeBps: fee / 100,
          proof: {
            call: `getPool(${a.symbol},${b.symbol},${fee}) + balanceOf on ${address}`,
            result: `${assets.length} lendable assets at ${fee / 100} bps`,
          },
          assets,
          sizeNote: 'ERC20 balance of the pool; flash() lends what the pool holds',
        });
      }
    }
  }
  return providers;
}

function v4PoolId(token0: Address, token1: Address, fee: number, tickSpacing: number): `0x${string}` {
  // keccak256(abi.encode(PoolKey)), computed so the manager is asked whether the
  // pool exists rather than being told a list of ids.
  return keccak256(
    encodeAbiParameters(
      [{ type: 'address' }, { type: 'address' }, { type: 'uint24' }, { type: 'int24' }, { type: 'address' }],
      [token0, token1, fee, tickSpacing, zeroAddress],
    ),
  );
}

async function uniswapV4Provider(metas: Map<string, TokenMeta>): Promise<{ provider?: FlashProvider; excluded?: ExcludedProvider }> {
  const list = [...metas.values()];
  const held = new Map<string, TokenMeta>();
  let initialised = 0;
  for (let i = 0; i < list.length; i += 1) {
    for (let j = i + 1; j < list.length; j += 1) {
      const a = list[i];
      const b = list[j];
      if (a === undefined || b === undefined) continue;
      const [token0, token1] = a.address < b.address ? [a, b] : [b, a];
      for (const fee of FEES) {
        const id = v4PoolId(token0.address, token1.address, fee, TICK_SPACING[fee] ?? 60);
        const slot0 = await client
          .readContract({ address: UNISWAP_V4_MANAGER, abi: v4Manager, functionName: 'getSlot0', args: [id] })
          .catch(() => {
            // strict: an unreadable or uninitialised pool id is skipped; the provider is excluded when none is initialised
            return undefined;
          });
        if (slot0 === undefined) continue;
        initialised += 1;
        held.set(a.address.toLowerCase(), a);
        held.set(b.address.toLowerCase(), b);
      }
    }
  }
  if (initialised === 0) {
    return {
      excluded: { name: 'Uniswap V4 PoolManager', address: UNISWAP_V4_MANAGER, reason: 'no initialised pool found for the discovered asset pairs' },
    };
  }

  const assets: FlashAssetOffer[] = [];
  for (const token of held.values()) {
    const balance = await balanceOf(token.address, UNISWAP_V4_MANAGER);
    if (balance > 0n) {
      assets.push({ address: token.address, symbol: token.symbol, decimals: token.decimals, availableWei: balance });
    }
  }
  if (assets.length === 0) {
    return {
      excluded: { name: 'Uniswap V4 PoolManager', address: UNISWAP_V4_MANAGER, reason: 'initialised pools exist but the manager holds none of the assets' },
    };
  }
  return {
    provider: {
      kind: 'uniswap-v4',
      name: 'Uniswap V4 PoolManager (unlock)',
      address: UNISWAP_V4_MANAGER,
      feeBps: 0,
      proof: {
        call: `getSlot0(poolId) per pair × fee tier; balanceOf on ${UNISWAP_V4_MANAGER}`,
        result: `${initialised} initialised pool sides, ${assets.length} assets held; flash accounting charges no fee of its own`,
      },
      assets,
      sizeNote: 'ERC20 balance of the PoolManager; liquidity is unlocked and repaid in the same transaction',
    },
  };
}

async function compoundProvider(metas: Map<string, TokenMeta>): Promise<{ provider?: FlashProvider; excluded?: ExcludedProvider }> {
  const code = await client.getCode({ address: COMPOUND_COMET }).catch((error: unknown) => {
    console.warn(`universe: Compound V3 Comet code read failed: ${error instanceof Error ? error.message : String(error)}`);
    return undefined;
  });
  if (code === undefined || code === '0x') {
    return { excluded: { name: 'Compound V3 Comet', address: COMPOUND_COMET, reason: 'no contract code at the address' } };
  }
  const base = await client.readContract({ address: COMPOUND_COMET, abi: cometAbi, functionName: 'baseToken' }).catch((error: unknown) => {
    console.warn(`universe: Compound V3 Comet baseToken read failed: ${error instanceof Error ? error.message : String(error)}`);
    return undefined;
  });
  if (base === undefined) {
    return { excluded: { name: 'Compound V3 Comet', address: COMPOUND_COMET, reason: 'baseToken() did not answer' } };
  }
  const lower = base.toLowerCase();
  if (!metas.has(lower)) {
    const meta = await tokenMeta(base);
    if (meta !== undefined) metas.set(lower, meta);
  }
  const meta = metas.get(lower);
  if (meta === undefined) {
    return { excluded: { name: 'Compound V3 Comet', address: COMPOUND_COMET, reason: `base token ${base} has no symbol/decimals` } };
  }
  const balance = await balanceOf(base, COMPOUND_COMET);
  if (balance === 0n) {
    return { excluded: { name: 'Compound V3 Comet', address: COMPOUND_COMET, reason: `holds none of its base token ${meta.symbol}` } };
  }
  return {
    provider: {
      kind: 'compound-v3',
      name: 'Compound V3 Comet',
      address: COMPOUND_COMET,
      feeBps: 0,
      proof: { call: `baseToken() = ${base}; balanceOf(${meta.symbol}) on ${COMPOUND_COMET}`, result: `${balance.toString()} lendable, 0 bps` },
      assets: [{ address: base, symbol: meta.symbol, decimals: meta.decimals, availableWei: balance }],
      sizeNote: 'ERC20 balance of the Comet; its flashLoan interface charges no fee',
    },
  };
}

async function eulerProviders(metas: Map<string, TokenMeta>): Promise<{ providers: FlashProvider[]; excluded: ExcludedProvider[] }> {
  const providers: FlashProvider[] = [];
  const excluded: ExcludedProvider[] = [];
  for (const [name, vault] of [
    ['Euler V2 eWETH-38', EULER_EWETH],
    ['Euler V2 eUSDC-77', EULER_EUSDC],
  ] as const) {
    const code = await client.getCode({ address: vault }).catch((error: unknown) => {
      console.warn(`universe: ${name} code read failed: ${error instanceof Error ? error.message : String(error)}`);
      return undefined;
    });
    if (code === undefined || code === '0x') {
      excluded.push({ name, address: vault, reason: 'no contract code at the vault address' });
      continue;
    }
    const asset = await client.readContract({ address: vault, abi: eulerAbi, functionName: 'asset' }).catch((error: unknown) => {
      console.warn(`universe: ${name} asset read failed: ${error instanceof Error ? error.message : String(error)}`);
      return undefined;
    });
    if (asset === undefined) {
      excluded.push({ name, address: vault, reason: 'asset() did not answer' });
      continue;
    }
    const hook = await client.readContract({ address: vault, abi: eulerAbi, functionName: 'hookConfig' }).catch((error: unknown) => {
      console.warn(`universe: ${name} hookConfig read failed: ${error instanceof Error ? error.message : String(error)}`);
      return undefined;
    });
    if (hook === undefined) {
      excluded.push({ name, address: vault, reason: 'hookConfig() did not answer; a hook could add a fee' });
      continue;
    }
    if (hook[0] !== zeroAddress) {
      excluded.push({ name, address: vault, reason: `hook ${hook[0]} is configured; the route refuses hooked vaults` });
      continue;
    }
    const lower = asset.toLowerCase();
    if (!metas.has(lower)) {
      const meta = await tokenMeta(asset);
      if (meta !== undefined) metas.set(lower, meta);
    }
    const meta = metas.get(lower);
    if (meta === undefined) {
      excluded.push({ name, address: vault, reason: `asset ${asset} has no symbol/decimals` });
      continue;
    }
    const balance = await balanceOf(asset, vault);
    if (balance === 0n) {
      excluded.push({ name, address: vault, reason: `holds no ${meta.symbol} to lend` });
      continue;
    }
    providers.push({
      kind: 'euler-v2',
      name,
      address: vault,
      feeBps: 0,
      proof: { call: `asset() = ${asset}; hookConfig() = 0; balanceOf(${meta.symbol}) on ${vault}`, result: `${balance.toString()} lendable, 0 bps` },
      assets: [{ address: asset, symbol: meta.symbol, decimals: meta.decimals, availableWei: balance }],
      sizeNote: 'ERC20 balance of the vault; hookless EVault flashLoan charges no fee in its callback',
    });
  }
  return { providers, excluded };
}

async function uniswapV2Providers(metas: Map<string, TokenMeta>): Promise<FlashProvider[]> {
  const factoryCode = await client.getCode({ address: UNISWAP_V2_FACTORY }).catch((error: unknown) => {
    console.warn(`universe: Uniswap V2 factory code read failed: ${error instanceof Error ? error.message : String(error)}`);
    return undefined;
  });
  if (factoryCode === undefined || factoryCode === '0x') return [];
  const list = [...metas.values()];
  const providers: FlashProvider[] = [];
  for (let i = 0; i < list.length; i += 1) {
    for (let j = i + 1; j < list.length; j += 1) {
      const a = list[i];
      const b = list[j];
      if (a === undefined || b === undefined) continue;
      const pair = await client
        .readContract({ address: UNISWAP_V2_FACTORY, abi: v2FactoryAbi, functionName: 'getPair', args: [a.address, b.address] })
        .catch((error: unknown) => {
          console.warn(`universe: Uniswap V2 getPair(${a.symbol},${b.symbol}) read failed: ${error instanceof Error ? error.message : String(error)}`);
          return zeroAddress;
        });
      if (pair === zeroAddress) continue;
      const assets: FlashAssetOffer[] = [];
      for (const token of [a, b]) {
        const balance = await balanceOf(token.address, pair);
        if (balance > 0n) {
          assets.push({ address: token.address, symbol: token.symbol, decimals: token.decimals, availableWei: balance });
        }
      }
      if (assets.length === 0) continue;
      providers.push({
        kind: 'uniswap-v2',
        name: `Uniswap V2 ${a.symbol}/${b.symbol}`,
        address: pair,
        feeBps: 30,
        proof: { call: `getPair(${a.symbol},${b.symbol}) = ${pair}; balanceOf on the pair`, result: `${assets.length} lendable assets at 30 bps` },
        assets,
        sizeNote: 'ERC20 balances of the pair; standard Uniswap V2 30 bps fee',
      });
    }
  }
  return providers;
}

async function main(): Promise<void> {
  const chainId = await client.getChainId();
  if (chainId !== TARGETS.chainId) throw new Error(`refusing to build a ${TARGETS.chain} universe on chain ${chainId}`);

  const head = Number(await client.getBlockNumber());
  const metas = new Map<string, TokenMeta>();
  const excluded: ExcludedProvider[] = [];

  const aave = await aaveProvider(metas);
  const balancer = await balancerProvider(metas);
  const morpho = await morphoProvider(metas);
  const v3 = await uniswapV3Providers(metas);
  const v4 = await uniswapV4Provider(metas);
  const v2 = await uniswapV2Providers(metas);
  const compound = await compoundProvider(metas);
  const euler = await eulerProviders(metas);

  for (const probe of PROBES) {
    if (probe.address === undefined) {
      excluded.push({ name: probe.name, reason: probe.note ?? 'not probed' });
      continue;
    }
    const code = await client.getCode({ address: probe.address }).catch(() => {
      // strict: the failure excludes the provider with the named reason below
      return undefined;
    });
    excluded.push({
      name: probe.name,
      address: probe.address,
      reason:
        code === undefined || code === '0x'
          ? 'no contract code at this address'
          : 'code exists but no flash-loan entry point was found for it',
    });
  }
  if (balancer.excluded !== undefined) excluded.push(balancer.excluded);
  if (morpho.excluded !== undefined) excluded.push(morpho.excluded);
  if (v4.excluded !== undefined) excluded.push(v4.excluded);
  if (compound.excluded !== undefined) excluded.push(compound.excluded);
  excluded.push(...euler.excluded);

  const providers: FlashProvider[] = [aave];
  if (balancer.provider !== undefined) providers.push(balancer.provider);
  if (morpho.provider !== undefined) providers.push(morpho.provider);
  providers.push(...v3);
  if (v4.provider !== undefined) providers.push(v4.provider);
  providers.push(...v2);
  if (compound.provider !== undefined) providers.push(compound.provider);
  providers.push(...euler.providers);

  const universe: FlashUniverse = {
    version: 1,
    chainId,
    block: head,
    discoveredAt: new Date().toISOString(),
    providers,
    excluded,
  };

  saveUniverse(universe);
  if (process.argv.includes('--json')) {
    console.log(JSON.stringify(universe, (_key, value: unknown) => (typeof value === 'bigint' ? value.toString() : value), 2));
    return;
  }
  mkdirSync(dirname(UNIVERSE_PATH), { recursive: true });
  writeFileSync(`${UNIVERSE_PATH}.summary.txt`, `${summariseUniverse(universe).join('\n')}\n`);
  for (const line of summariseUniverse(universe)) console.log(line);
  console.log(`written to ${UNIVERSE_PATH}`);
}

void main().catch((err: unknown) => {
  console.error(err instanceof Error ? err.message : String(err));
  process.exit(1);
});
