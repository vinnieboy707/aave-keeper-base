// PURPOSE: Chain entries, and the ten refusals that stand between a signature and a.
/**
 * Chain entries, and the ten refusals that stand between a signature and a
 * mistake.
 *
 * The constructor takes its owner and operator as arguments, so the deploy key
 * owns nothing. That makes one new mistake possible and one old mistake cheap:
 *
 *   - a deploy key that is not the funded deployer pays gas from an empty
 *     wallet, or from the cold owner's;
 *   - a deploy key that resolves to a contract address can never sign, because
 *     no private key exists for it;
 *   - a constructor argument from another chain is a legal transaction and an
 *     immutable, useless contract.
 *
 * Both are refused here, in pure functions, so each one has a test instead of a
 * log line. `verifyChainEntry` is the other half: it proves every address in an
 * entry by reading the contract that should be there, so a table of addresses
 * cannot be a table of guesses.
 *
 * Two guards come from the keeper side rather than the deploy side, because the
 * keeper signs too:
 *
 *   - a contract address that belongs to another chain is refused by name;
 *   - the signing key must be the deployed contract's `operator()`, read from
 *     the contract, so a stale OPERATOR_ADDRESS cannot make the keeper pay gas
 *     for a transaction that always reverts.
 */
import { getAddress, isAddress, parseAbi, zeroAddress, type Address, type Chain, type Hex, type PublicClient } from 'viem';
import { arbitrum, base, mainnet } from 'viem/chains';
import { erc20Abi, flashLiquidatorAbi, poolAbi } from './abi.js';

export const BASE_CHAIN_ID = 8453;
export const ETHEREUM_CHAIN_ID = 1;
export const ARBITRUM_CHAIN_ID = 42161;

/** The read-only ABIs this module needs to identify an address on chain. */
const vaultAbi = parseAbi(['function getProtocolFeesCollector() view returns (address)']);
const routerAbi = parseAbi(['function WETH9() view returns (address)']);
const oracleAbi = parseAbi(['function ADDRESSES_PROVIDER() view returns (address)']);
const providerAbi = parseAbi([
  'function getPool() view returns (address)',
  'function getPriceOracle() view returns (address)',
  'function getPoolDataProvider() view returns (address)',
]);
const factoryAbi = parseAbi(['function feeAmountTickSpacing(uint24 fee) view returns (int24)']);
const oraclePriceAbi = parseAbi(['function getAssetPrice(address asset) view returns (uint256)']);

/**
 * The USDC price band a working Aave oracle must report, in the oracle's own 8
 * decimals: 0.50 to 2.00 USD. A read outside it is a wrong oracle or a broken
 * feed, and both are a failure rather than a warning.
 */
export const USDC_PRICE_BAND = { min: 50_000_000n, max: 200_000_000n } as const;
/** The fee tier the keeper proves is enabled on the factory. 500 = 0.05%. */
export const PROOF_FEE_TIER = 500;

export interface ChainEntry {
  chainId: number;
  name: string;
  /** The viem chain used to build clients for this chain. */
  viemChain: Chain;
  /** Aave V3 Pool. */
  pool: Address;
  /**
   * AaveProtocolDataProvider, which reports positions and reserve configuration
   * (DATA_PROVIDER). It is named by the pool's PoolAddressesProvider through
   * `getPoolDataProvider()` and is a different contract from that provider.
   */
  dataProvider: Address;
  /** Balancer V2 Vault. */
  balancerVault: Address;
  /** Uniswap V3 SwapRouter02. */
  swapRouter: Address;
  /** Uniswap V3 Factory, read to prove a fee tier is enabled (SWAP_FACTORY). */
  swapFactory: Address;
  /** AaveOracle for the pool in `pool`. */
  oracle: Address;
  /** The FlashLiquidator the keeper calls on this chain (FLASH_LIQUIDATOR). */
  flashLiquidator: Address;
  /** Expected runtime bytecode hash for the recorded FlashLiquidator, when one exists. */
  flashLiquidatorCodeHash?: Hex;
  /** Wrapped native token the router pays out in. */
  weth: Address;
  /** The debt asset the fork tests and the preflight use. */
  usdc: Address;
  /** Default endpoints, comma-separated; the first that answers is used. */
  rpcUrl: string;
  /**
   * The ETH a deploy key must hold on this chain. It covers a deploy that costs
   * about 0.00007 ETH with room for a fee spike, and it is the floor the gas
   * guard judges the signing wallet against.
   */
  minDeployerEthWei: bigint;
}

/**
 * An endpoint that answers reads but must never be handed a log scan.
 *
 * Measured on 14 Dec 2026 with `eth_chainId` and a real 100-block `eth_getLogs`
 * over the chain's Aave Pool. Each of these answered the chain id, and each one
 * refused or capped the log read, so each is named here with the reason instead
 * of being added back to a default list later. `npm run rpc:check` prints this
 * reason when one appears in a list, and `tests/rpc-endpoints.test.ts` fails on it.
 */
export interface ReadsOnlyRpc {
  url: string;
  chainId: number;
  /** Why it cannot serve the keeper's log scan. Printed, never guessed. */
  reason: string;
}

export const READS_ONLY_RPC: readonly ReadsOnlyRpc[] = [
  {
    url: 'https://mainnet.base.org',
    chainId: BASE_CHAIN_ID,
    reason: 'refuses eth_getLogs on 8453 and returns 429 under load; reads only',
  },
  {
    url: 'https://1rpc.io/base',
    chainId: BASE_CHAIN_ID,
    reason: 'caps eth_getLogs to a 50-block range, far below the scan window; reads only',
  },
  {
    url: 'https://1rpc.io/eth',
    chainId: ETHEREUM_CHAIN_ID,
    reason: 'caps eth_getLogs to a 50-block range, far below the scan window; reads only',
  },
  {
    url: 'https://base.meowrpc.com',
    chainId: BASE_CHAIN_ID,
    reason: 'answers no eth_getLogs at all; reads only',
  },
];

const ENTRIES: readonly ChainEntry[] = [
  {
    chainId: BASE_CHAIN_ID,
    name: 'base',
    viemChain: base,
    pool: '0xA238Dd80C259a72e81d7e4664a9801593F98d1c5',
    // Live read 2026-12-25 22:46:33 PST at Base block 75386093 from the pool's
    // PoolAddressesProvider 0xe20fCBdBfFC4Dd138cE8b2E6FBb6CB49777ad64D via
    // getPoolDataProvider(); code 7,435 bytes; answers getReserveTokensAddresses
    // and getReserveConfigurationData. The old 0x2d8A3C56... is no longer the
    // provider's data provider. Provenance: config/scout-targets.json.
    balancerVault: '0xBA12222222228d8Ba445958a75a0704d566BF2C8',
    dataProvider: '0x0F43731EB8d45A581f4a36DD74F5f358bc90C73A',
    swapRouter: '0x2626664c2603336E57B271c5C0b26F421741e481',
    swapFactory: '0x33128a8fC17869897dcE68Ed026d694621f6FDfD',
    oracle: '0x2Cc0Fc26eD4563A5ce5e8bdcfe1A2878676Ae156',
    flashLiquidator: '0x112099031934f552A4e97c25E7F1746b02e89d91',
    // Live read 2026-12-30 02:43:38 PST at Base block 77,185,216 via
    // base-rpc.publicnode.com: 22,702 bytes, minProfitBps 1, operator
    // 0x7e0E77002DDb8482707086F9e3d97c8F9cd1350f. data/executor-deployment.json.
    flashLiquidatorCodeHash: '0x7fbf97feeaa78c82279b442e783d89d050fcd7b232551959a48ff65b847f725c',
    weth: '0x4200000000000000000000000000000000000006',
    usdc: '0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913',
    // The deploy and verify path reads only, but one rule is simpler than two:
    // every entry list holds only log-capable hosts (measured 14 Dec 2026; the
    // keeper's Base read list is DEFAULT_RPC_URL in src/config.ts, re-ranked
    // fastest healthy first by the 23 Dec 2026 m345 sweep).
    rpcUrl: 'https://base.drpc.org,https://base-rpc.publicnode.com',
    // Per-chain Base deploy gas floor: 0.005 ETH on the Base entry itself.
    // The value follows the owner-approved chain-1 decision of 2026-12-13
    // (docs/MAINNET-DEPLOY.md:178-200; measured on chain 1: 1,176,570 gas at
    // block 26,623,749). Each chain carries its own minDeployerEthWei value.
    // No separate Base deploy measurement exists.
    minDeployerEthWei: 5_000_000_000_000_000n,
  },
  {
    chainId: ETHEREUM_CHAIN_ID,
    name: 'ethereum',
    viemChain: mainnet,
    pool: '0x87870Bca3F3fD6335C3F4ce8392D69350B4fA4E2',
    // The AaveProtocolDataProvider, read on 2026-12-16 from the pool's
    // PoolAddressesProvider 0x2f39d218133AFaB8F2B819B1066c7E434Ad94E9e via
    // getPoolDataProvider(); it answers getUserReserveData and
    // getReserveConfigurationData. The provider itself does not.
    dataProvider: '0x0a16f2FCC0D44FaE41cc54e079281D84A363bECD',
    balancerVault: '0xBA12222222228d8Ba445958a75a0704d566BF2C8',
    swapRouter: '0x68b3465833fb72A70ecDF485E0e4C7bD8665Fc45',
    swapFactory: '0x1F98431c8aD98523631AE4a59f267346ea31F984',
    oracle: '0x54586bE62E3c3580375aE3723C145253060Ca0C2',
    // Deployed 2026-12-13 at block 26,624,213 from this tree, signed by the
    // phone operator; the cold owner owns it and it is not paused.
    flashLiquidator: '0xeD36Fb8eb38804bf3E9685aeEc9190E36BDeC0Fa',
    // data/mainnet-deployment.json, read 2026-12-28: 7,678 bytes at block 69,192,819.
    flashLiquidatorCodeHash: '0xd27317611a102d5648e88f5ec59dbea449801357da64578054a886452adcda47',
    weth: '0xC02aaA39b223FE8D0A0e5C4F27eAD9083C756Cc2',
    usdc: '0xA0b86991c6218b36c1d19D4a2e9Eb0cE3606eB48',
    // Measured fastest healthy first, every host answering eth_getLogs. The
    // 23 Dec 2026 m345 sweep measured dRPC 47.6 ms, Flashbots 71.3 ms, Tenderly
    // 80.1 ms, publicnode 82.7 ms and Blocktailor 146.6 ms (docs/research/
    // latency-2026-12-23.md). The first entry is also the wss twin the head
    // trigger derives (wss://eth.drpc.org); an explicit WS_RPC_URL wins.
    rpcUrl:
      'https://eth.drpc.org,https://rpc.flashbots.net,https://mainnet.gateway.tenderly.co,https://ethereum-rpc.publicnode.com,https://eth.blocktailor.com',
    // Per-chain Ethereum mainnet deploy gas floor: 0.005 ETH, approved by the
    // owner on 2026-12-13 (see "The gas floor decision" in
    // docs/MAINNET-DEPLOY.md). At 0.0778 gwei a
    // deploy costs 0.000091537146 ETH, so the floor covers a fee spike of about
    // 55x (at least 50x). The phone operator holds 0.00672103 ETH, which clears it.
    minDeployerEthWei: 5_000_000_000_000_000n,
  },
  {
    chainId: ARBITRUM_CHAIN_ID,
    name: 'arbitrum',
    viemChain: arbitrum,
    // Read 2026-12-17 16:24 UTC from the official Aave address book:
    // https://raw.githubusercontent.com/aave-dao/aave-address-book/main/src/AaveV3Arbitrum.sol
    // and https://assets.aave.com/address-book/releases/latest/modules/AaveV3Arbitrum.json
    pool: '0x794a61358D6845594F94dc1DB02A252b5b4814aD',
    dataProvider: '0x243Aa95cAC2a25651eda86e80bEe66114413c43b',
    // Balancer V2 Vault, read 2026-12-17 16:24 UTC from
    // https://raw.githubusercontent.com/balancer/balancer-deployments/master/addresses/arbitrum.json
    balancerVault: '0xBA12222222228d8Ba445958a75a0704d566BF2C8',
    // Uniswap V3 SwapRouter02 and factory, read 2026-12-17 16:24 UTC from
    // https://docs.uniswap.org/contracts/v3/reference/deployments/arbitrum-deployments
    swapRouter: '0x68b3465833fb72A70ecDF485E0e4C7bD8665Fc45',
    swapFactory: '0x1F98431c8aD98523631AE4a59f267346ea31F984',
    // AaveOracle, read 2026-12-17 16:24 UTC from the Aave address book above.
    oracle: '0xb56c2F0B653B2e0b10C9b928C8580Ac5Df02C7C7',
    // Live read 2026-12-30 02:43:38 PST at Arbitrum block 538,026,482 via
    // arb1.arbitrum.io: 22,702 bytes, minProfitBps 1, operator
    // 0x7e0E77002DDb8482707086F9e3d97c8F9cd1350f. Same address as chain 1; both
    // chain entries list it.
    flashLiquidator: '0xeD36Fb8eb38804bf3E9685aeEc9190E36BDeC0Fa',
    flashLiquidatorCodeHash: '0xf44f099e913b3453b1ef3e83542684c4c107dbbb61cc898a2e04d63d3bf36815',
    // WETH, read 2026-12-17 16:24 UTC from the Aave address book above and
    // https://docs.arbitrum.io/arbitrum-essentials/reference/contract-addresses
    weth: '0x82aF49447D8a07e3bd95BD0d56f35241523fBab1',
    // Native USDC (USDCn) reserve underlying, read 2026-12-17 16:24 UTC from
    // the Aave address book module JSON above.
    usdc: '0xaf88d065e77c8cC2239327C5EDb3A432268e5831',
    // Official Arbitrum One public RPC first, then the two Arbitrum publicnode
    // hosts named in src/multichain.ts and scripts/eyes-scan.ts. Measured
    // fastest healthy first by the 23 Dec 2026 m345 sweep: arb1.arbitrum.io
    // 74.9 ms, arbitrum-one-rpc.publicnode.com 86.0 ms, arbitrum-rpc.publicnode.com
    // 86.1 ms (docs/research/latency-2026-12-23.md). Official docs read
    // 2026-12-17 16:24 UTC from
    // https://docs.arbitrum.io/for-devs/dev-tools-and-resources/chain-info
    rpcUrl:
      'https://arb1.arbitrum.io/rpc,https://arbitrum-one-rpc.publicnode.com,https://arbitrum-rpc.publicnode.com',
    // Per-chain Arbitrum deploy floor: PLACEHOLDER until Arbitrum is deployed.
    // 0.005 ETH is copied from Ethereum mainnet's owner-approved floor
    // (2026-12-13, docs/MAINNET-DEPLOY.md) and is not an Arbitrum read; no Arbitrum deploy has been measured yet.
    // To fill this placeholder: read an Arbitrum One
    // deploy transaction gasUsed and its L1 data fee at a named block and host,
    // record the value with the California read time in AGENTS.md, and get
    // owner approval for the Arbitrum floor before replacing the 0.005 ETH value.
    // No value is guessed here.
    minDeployerEthWei: 5_000_000_000_000_000n,
  },
];

/**
 * Non-EVM chain entries live beside the EVM list, never inside it. Solana has
 * no numeric chain id, no EIP-55 address and no Aave Pool, so putting it in
 * `ENTRIES` would hand a Solana record to the EVM guards. The EVM chain-id
 * type stays `number`; Solana uses its genesis hash as the chain-id style
 * identifier.
 */
export const SOLANA_CHAIN_ID = '5eykt4UsFv8P8NJdTREpY1vzqKqZKvdpKuc147dw2N9d';
export const SOLANA_RPC_ENV = 'SOL_RPC';
export const SOLANA_JUPITER_QUOTE_HOST = 'api.jup.ag';
export const SOLANA_JUPITER_QUOTE_URL = 'https://api.jup.ag/swap/v2/order';

export interface NonEvmChainEntry {
  family: 'solana';
  name: 'solana';
  cluster: 'mainnet-beta';
  /** Chain-id style identifier: the Solana mainnet-beta genesis hash. */
  chainId: string;
  chainIdKind: 'genesis-hash';
  nativeToken: { symbol: 'SOL'; decimals: 9; baseUnit: 'lamports'; lamportsPerSol: string };
  /** Exact env name for the Solana RPC URL. */
  rpcEnv: 'SOL_RPC';
  rpcUrl: string;
  jupiterQuoteHost: string;
  jupiterQuoteUrl: string;
  source: string;
  readAtLosAngeles: string;
}

export const SOLANA_CHAIN: NonEvmChainEntry = {
  family: 'solana',
  name: 'solana',
  cluster: 'mainnet-beta',
  chainId: SOLANA_CHAIN_ID,
  chainIdKind: 'genesis-hash',
  nativeToken: { symbol: 'SOL', decimals: 9, baseUnit: 'lamports', lamportsPerSol: '1000000000' },
  rpcEnv: SOLANA_RPC_ENV,
  rpcUrl: 'https://api.mainnet.solana.com',
  jupiterQuoteHost: SOLANA_JUPITER_QUOTE_HOST,
  jupiterQuoteUrl: SOLANA_JUPITER_QUOTE_URL,
  source:
    'docs/solana/README.md and config/solana/chain.json: Solana docs RPC Endpoints, getHealth, getSlot, Accounts, Fee Structure and Constants Reference, Jupiter Swap V2 and Rate Limits, Aave Accessing Aave and Aave App Solana post; read 2026-12-22 02:30-02:35 PST',
  readAtLosAngeles: '2026-12-22 02:31:21 PST',
};

export const NON_EVM_CHAINS: readonly NonEvmChainEntry[] = [SOLANA_CHAIN];

/** The one non-EVM entry this build knows. */
export function solanaChainEntry(): NonEvmChainEntry {
  return SOLANA_CHAIN;
}

const ADDRESS_FIELDS = [
  'pool',
  'dataProvider',
  'balancerVault',
  'swapRouter',
  'swapFactory',
  'oracle',
  'flashLiquidator',
  'weth',
  'usdc',
] as const;

export function chainEntries(): readonly ChainEntry[] {
  for (const entry of ENTRIES) assertChecksummedEntry(entry);
  return ENTRIES;
}

export function chainEntry(chainId: number): ChainEntry {
  const found = ENTRIES.find((entry) => entry.chainId === chainId);
  if (found === undefined) {
    const known = ENTRIES.map((entry) => `${entry.chainId} (${entry.name})`).join(', ');
    throw new Error(`chain ${chainId} has no entry: known chains: ${known}`);
  }
  assertChecksummedEntry(found);
  return found;
}

/**
 * Guard 9: every address in an entry must be EIP-55 checksummed.
 *
 * A lowercased or mixed-case address that is not the EIP-55 form is refused
 * loudly: the chain entry is the one place an address is typed, and a silent
 * checksum mismatch is how a wrong address reaches a constructor or a call.
 */
export function checksumRefusal(entry: ChainEntry): string | undefined {
  for (const field of ADDRESS_FIELDS) {
    const value = entry[field];
    if (!isAddress(value, { strict: false })) {
      return `${entry.name}: ${field} ${value} is not a valid address`;
    }
    const checksummed = getAddress(value);
    if (checksummed !== value) {
      return `${entry.name}: ${field} ${value} is not EIP-55 checksummed; use ${checksummed}`;
    }
  }
  return undefined;
}

export function assertChecksummedEntry(entry: ChainEntry): void {
  const refusal = checksumRefusal(entry);
  if (refusal !== undefined) throw new Error(refusal);
}

export function zeroEntryFields(entry: ChainEntry): string[] {
  return ADDRESS_FIELDS.filter((field) => entry[field].toLowerCase() === zeroAddress);
}

/**
 * Guard 10: a chain entry with the zero FlashLiquidator placeholder is not
 * deployable yet. The deploy workflow must refuse it until a real deployed
 * contract is recorded in the entry; nothing is built and nothing is signed.
 */
export function deployEntryRefusal(entry: ChainEntry): string | undefined {
  if (entry.flashLiquidator.toLowerCase() !== zeroAddress) return undefined;
  return (
    `refusing to deploy on ${entry.name}: no real deployed FlashLiquidator is recorded — the chain entry holds ` +
    `the zero placeholder ${zeroAddress}. Deploy the contract and record the real address in src/chains.ts before ` +
    'this chain can be used. Nothing was built and nothing was signed.'
  );
}

/** Guard 1: the RPC must answer as the chain that was asked for. */
export function chainIdRefusal(rpcChainId: number, requestedChainId: number): string | undefined {
  if (rpcChainId === requestedChainId) return undefined;
  return `refusing to deploy: the RPC answers as chain ${rpcChainId}, but CHAIN_ID requested chain ${requestedChainId}. Nothing was built and nothing was signed.`;
}

/**
 * Guard 2: the wallet that signs must be the configured deployer.
 *
 * The deploy key pays gas; it owns nothing and receives nothing. The owner is
 * the constructor's first argument, so a deploy signed by the cold owner is no
 * longer *required* — and a deploy signed by a key nobody configured is a
 * balance and a role that no check has seen.
 */
export function deployerRefusal(signer: Address, deployerAddress: Address | undefined): string | undefined {
  if (deployerAddress === undefined) {
    return 'refusing to deploy: DEPLOYER_ADDRESS is not set, so the funded deployer key cannot be identified. Set it to the address the deploy key controls.';
  }
  if (signer.toLowerCase() !== deployerAddress.toLowerCase()) {
    return `refusing to deploy: the signer ${signer} is not the configured deployer ${deployerAddress}. Nothing was built and nothing was signed.`;
  }
  return undefined;
}

/**
 * Guard 3: the address that will sign must not be a contract.
 *
 * A contract address has code and no private key, so a deploy key that resolves
 * to one can never produce a signature. viem reports an address with no code as
 * `undefined` (and a raw empty result as `0x`), so both mean "a wallet"; any
 * other code means the key cannot sign. A failed RPC read throws before this
 * guard runs, so it can never be mistaken for an empty account.
 */
export function contractSignerRefusal(signer: Address, code: Hex | undefined): string | undefined {
  if (code === undefined || code === '0x') return undefined;
  return `refusing to deploy: the signing address ${signer} has ${(code.length - 2) / 2} bytes of code on this chain. A contract address has no private key, so it can never sign; name the wallet that holds the key. Nothing was built and nothing was signed.`;
}

/** Guard 4: no constructor address may be the zero address. */
export function zeroAddressRefusal(args: readonly (Address | bigint)[], entry: ChainEntry): string | undefined {
  const zero = args.filter((arg) => typeof arg === 'string' && arg.toLowerCase() === zeroAddress);
  if (zero.length === 0) return undefined;
  return `refusing to deploy on ${entry.name}: ${zero.length} constructor address(es) are the zero address — the chain entry is incomplete, and a zero argument deploys a contract that can never liquidate.`;
}

/**
 * Guard 5: the constructor arguments must be this chain's own addresses, the
 * cold owner, the hot operator, and the floor the keeper expects.
 *
 * This is the guard that catches the original failure: Base addresses sent to a
 * chain-1 deploy are a legal transaction and an immutable useless contract.
 */
export function constructorRefusal(
  args: readonly (Address | bigint)[],
  entry: ChainEntry,
  ownerAddress: Address | undefined,
  operatorAddress: Address | undefined,
  expectedBps: bigint,
): string | undefined {
  if (args.length !== 7) {
    return `refusing to deploy on ${entry.name}: the constructor takes owner, operator, vault, pool, router, oracle and minProfitBps, but ${args.length} argument(s) were built.`;
  }
  if (ownerAddress === undefined || operatorAddress === undefined) {
    return `refusing to deploy on ${entry.name}: OWNER_ADDRESS or OPERATOR_ADDRESS is not set, so the contract would be born with a role nobody named.`;
  }
  const expected: readonly (Address | bigint)[] = [
    ownerAddress,
    operatorAddress,
    entry.balancerVault,
    entry.pool,
    entry.swapRouter,
    entry.oracle,
    expectedBps,
  ];
  const names = ['owner', 'operator', 'balancerVault', 'pool', 'swapRouter', 'oracle', 'minProfitBps'] as const;
  for (let index = 0; index < expected.length; index += 1) {
    const got = args[index];
    const want = expected[index];
    const name = names[index];
    const same =
      typeof got === 'string' && typeof want === 'string'
        ? got.toLowerCase() === want.toLowerCase()
        : got === want;
    if (!same) {
      return `refusing to deploy on ${entry.name}: constructor ${name} is ${String(got)}, expected ${String(want)}.`;
    }
  }
  return undefined;
}

/**
 * Guard 6: the signing wallet must hold the gas floor.
 *
 * `requiredWei` is twice the deploy cost, plus the keeper floor when the deploy
 * key is also the operator; `floorWei` is the chain's own minimum. The stricter
 * wins, and it is judged against the SIGNER's balance: the owner pays no gas,
 * and a funded owner must never make an empty deployer look ready.
 */
export function gasFloorRefusal(input: {
  signer: Address;
  signerBalanceWei: bigint;
  owner: Address;
  ownerBalanceWei: bigint;
  requiredWei: bigint;
  floorWei: bigint;
  chainName: string;
}): string | undefined {
  const need = input.requiredWei > input.floorWei ? input.requiredWei : input.floorWei;
  if (input.signerBalanceWei >= need) return undefined;
  return (
    `refusing to deploy on ${input.chainName}: the signing wallet ${input.signer} holds ${formatEth(input.signerBalanceWei)} ETH ` +
    `(the cold owner ${input.owner} holds ${formatEth(input.ownerBalanceWei)} ETH and pays no gas), ` +
    `the gas floor is ${formatEth(need)} ETH (chain floor ${formatEth(input.floorWei)}, this deploy needs ${formatEth(input.requiredWei)}).`
  );
}

/**
 * Guard 7: the contract must belong to the chain this process is configured for.
 *
 * The two deployments share one env var name, so the way this goes wrong is a
 * `FLASH_LIQUIDATOR` copied from the other chain's notes. That address is a real
 * contract, so nothing reverts until the first `liquidate`, and every read that
 * does answer is about the wrong deployment. The address is matched against the
 * chain entries, so the refusal can name both chains instead of guessing.
 */
export function contractChainRefusal(address: Address, chainId: number): string | undefined {
  const owners = ENTRIES.filter(
    (entry) =>
      entry.flashLiquidator.toLowerCase() !== zeroAddress &&
      entry.flashLiquidator.toLowerCase() === address.toLowerCase(),
  );
  // An address listed on the requested chain too is allowed there. Only an
  // address that belongs solely to another chain is refused.
  if (owners.length === 0 || owners.some((entry) => entry.chainId === chainId)) return undefined;
  const owner = owners[0] as ChainEntry;
  const current = ENTRIES.find((entry) => entry.chainId === chainId);
  const wanted = current === undefined ? `the contract on chain ${chainId}` : `${current.flashLiquidator} on ${current.name}`;
  return (
    `refusing to run: FLASH_LIQUIDATOR ${address} is the FlashLiquidator on ${owner.name} (chain ${owner.chainId}), ` +
    `but this process is configured for chain ${chainId}. Set FLASH_LIQUIDATOR to ${wanted}, or run with CHAIN_ID=${owner.chainId}.`
  );
}

/**
 * Guard 8: the signing key must be the deployed contract's `operator()`.
 *
 * `operator()` is read from the contract at startup; OPERATOR_ADDRESS is only
 * an opinion and can be stale after a rotation. A keeper that is not the
 * operator still signs, still pays gas, and every send reverts NotOperator — the
 * most expensive way to learn that the key was replaced. Both addresses are
 * named, so the fix is one line either way: use the operator's key, or have the
 * owner call `setOperator(newOperator)`.
 */
export function operatorRefusal(input: {
  signer: Address;
  /** `operator()` read from the contract, never the configured value. */
  contractOperator: Address;
  contract: Address;
  chainName: string;
}): string | undefined {
  if (input.signer.toLowerCase() === input.contractOperator.toLowerCase()) return undefined;
  return (
    `refusing to start on ${input.chainName}: the signing key is ${input.signer}, but the contract ${input.contract} ` +
    `names ${input.contractOperator} as operator(). A keeper that is not the operator signs transactions that always revert. ` +
    `Use the key for ${input.contractOperator}, or have the owner call setOperator(${input.signer}).`
  );
}

/** 0.01 ETH, not 10000000000000000 wei, when a message names a balance. */
function formatEth(wei: bigint): string {
  const whole = wei / 10n ** 18n;
  const fraction = (wei % 10n ** 18n).toString().padStart(18, '0').replace(/0+$/, '');
  return fraction === '' ? whole.toString() : `${whole}.${fraction}`;
}

export interface DeployGuardInput {
  requestedChainId: number;
  rpcChainId: number;
  entry: ChainEntry;
  constructorArgs: readonly (Address | bigint)[];
  ownerAddress: Address | undefined;
  operatorAddress: Address | undefined;
  deployerAddress: Address | undefined;
  /** Code at the signing address on this chain; `undefined` when the read failed. */
  signerCode: Hex | undefined;
  expectedBps: bigint;
  signer: Address;
  /** Balance of the wallet that signs and pays gas. This is the one judged. */
  signerBalanceWei: bigint;
  /** Balance of the cold owner, printed and never used for the decision. */
  ownerBalanceWei: bigint;
  requiredWei: bigint;
}

/** Every refusal, in the order the deploy checks them. Empty means proceed. */
export function deployRefusals(input: DeployGuardInput): string[] {
  const refusals: string[] = [];
  const entryRefusal = deployEntryRefusal(input.entry);
  if (entryRefusal !== undefined) refusals.push(entryRefusal);
  const id = chainIdRefusal(input.rpcChainId, input.requestedChainId);
  if (id !== undefined) refusals.push(id);
  const signer = deployerRefusal(input.signer, input.deployerAddress);
  if (signer !== undefined) refusals.push(signer);
  const contract = contractSignerRefusal(input.signer, input.signerCode);
  if (contract !== undefined) refusals.push(contract);
  const zero = zeroAddressRefusal(input.constructorArgs, input.entry);
  if (zero !== undefined) refusals.push(zero);
  const wiring = constructorRefusal(
    input.constructorArgs,
    input.entry,
    input.ownerAddress,
    input.operatorAddress,
    input.expectedBps,
  );
  if (wiring !== undefined) refusals.push(wiring);
  const gas = gasFloorRefusal({
    signer: input.signer,
    signerBalanceWei: input.signerBalanceWei,
    owner: input.ownerAddress ?? zeroAddress,
    ownerBalanceWei: input.ownerBalanceWei,
    requiredWei: input.requiredWei,
    floorWei: input.entry.minDeployerEthWei,
    chainName: input.entry.name,
  });
  if (gas !== undefined) refusals.push(gas);
  return refusals;
}

export interface ChainCheck {
  name: string;
  address: Address;
  read: string;
}

/**
 * Proves an entry by reading the contracts it names. Every check is a read that
 * only the right address answers: a wrong pool has no USDC reserve, a wrong
 * router is not wired to this chain's WETH, a wrong oracle reports a provider
 * whose pool is not this entry's pool.
 */
export async function verifyChainEntry(client: PublicClient, entry: ChainEntry): Promise<ChainCheck[]> {
  const chainId = await client.getChainId();
  if (chainId !== entry.chainId) {
    throw new Error(`${entry.name}: the RPC answers as chain ${chainId}, expected ${entry.chainId}`);
  }

  const addresses = [
    'pool',
    'dataProvider',
    'balancerVault',
    'swapRouter',
    'swapFactory',
    'oracle',
    'flashLiquidator',
    'weth',
    'usdc',
  ] as const;
  const codes = await Promise.all(addresses.map((name) => client.getCode({ address: entry[name] })));
  addresses.forEach((name, index) => {
    const code = codes[index];
    if (code === undefined || code === '0x') {
      throw new Error(`${entry.name}: no code at ${name} ${entry[name]} — the entry names an address with no contract`);
    }
  });

  const reserves = await client.readContract({ address: entry.pool, abi: poolAbi, functionName: 'getReservesList' });
  if (!reserves.some((reserve) => reserve.toLowerCase() === entry.usdc.toLowerCase())) {
    throw new Error(`${entry.name}: pool ${entry.pool} returns no USDC reserve — this is not the Aave V3 pool for this chain`);
  }

  // The oracle names the PoolAddressesProvider, and that provider names both
  // this pool and the AaveProtocolDataProvider the keeper calls (DATA_PROVIDER).
  // They are two contracts: the data provider has getUserReserveData() and
  // getReserveConfigurationData(), not getPool().
  const provider = await client.readContract({ address: entry.oracle, abi: oracleAbi, functionName: 'ADDRESSES_PROVIDER' });
  if (provider.toLowerCase() === zeroAddress) throw new Error(`${entry.name}: oracle ${entry.oracle} reports a zero provider`);
  const [providerPool, oracleOfProvider, dataProviderOfProvider] = await Promise.all([
    client.readContract({ address: provider, abi: providerAbi, functionName: 'getPool' }),
    client.readContract({ address: provider, abi: providerAbi, functionName: 'getPriceOracle' }),
    client.readContract({ address: provider, abi: providerAbi, functionName: 'getPoolDataProvider' }),
  ]);
  if (dataProviderOfProvider.toLowerCase() !== entry.dataProvider.toLowerCase()) {
    throw new Error(
      `${entry.name}: DATA_PROVIDER ${entry.dataProvider} is not the AaveProtocolDataProvider of provider ${provider}, which reports ${dataProviderOfProvider} — the keeper would call the wrong contract for positions and reserves`,
    );
  }
  if (providerPool.toLowerCase() !== entry.pool.toLowerCase()) {
    throw new Error(
      `${entry.name}: oracle ${entry.oracle} belongs to provider ${provider}, whose pool is ${providerPool} — not ${entry.pool}`,
    );
  }
  if (oracleOfProvider.toLowerCase() !== entry.oracle.toLowerCase()) {
    throw new Error(`${entry.name}: provider ${provider} reports price oracle ${oracleOfProvider}, not ${entry.oracle}`);
  }

  // The factory must be the one that lists the fee tier the keeper routes
  // through. A zero spacing means the tier is off, and every swap the keeper
  // prices would revert on a pool that can never be created.
  const spacing = await client.readContract({
    address: entry.swapFactory,
    abi: factoryAbi,
    functionName: 'feeAmountTickSpacing',
    args: [PROOF_FEE_TIER],
  });
  if (Number(spacing) === 0) {
    throw new Error(
      `${entry.name}: SWAP_FACTORY ${entry.swapFactory} answers feeAmountTickSpacing(${PROOF_FEE_TIER}) = 0 — the tier the keeper routes through is disabled on this factory`,
    );
  }

  // A price read is what separates a working AaveOracle from an address that
  // merely has code. USDC is 1 USD, so a number outside the band is a failure.
  const usdcPrice = await client.readContract({
    address: entry.oracle,
    abi: oraclePriceAbi,
    functionName: 'getAssetPrice',
    args: [entry.usdc],
  });
  if (usdcPrice < USDC_PRICE_BAND.min || usdcPrice > USDC_PRICE_BAND.max) {
    throw new Error(
      `${entry.name}: oracle ${entry.oracle} answers getAssetPrice(USDC) = ${usdcPrice}, outside the 0.50-2.00 USD band ` +
        `(in 8 decimals: ${USDC_PRICE_BAND.min}-${USDC_PRICE_BAND.max}) — this is not a working price feed`,
    );
  }

  // The keeper's own contract must be wired to this chain's four addresses. It
  // is read, not trusted from a deploy record: a contract on the wrong chain or
  // with the wrong pool is exactly the mistake this check exists to catch.
  const [contractOwner, contractOperator, contractVault, contractPool, contractRouter, contractOracle] = await Promise.all([
    client.readContract({ address: entry.flashLiquidator, abi: flashLiquidatorAbi, functionName: 'owner' }),
    client.readContract({ address: entry.flashLiquidator, abi: flashLiquidatorAbi, functionName: 'operator' }),
    client.readContract({ address: entry.flashLiquidator, abi: flashLiquidatorAbi, functionName: 'vault' }),
    client.readContract({ address: entry.flashLiquidator, abi: flashLiquidatorAbi, functionName: 'pool' }),
    client.readContract({ address: entry.flashLiquidator, abi: flashLiquidatorAbi, functionName: 'router' }),
    client.readContract({ address: entry.flashLiquidator, abi: flashLiquidatorAbi, functionName: 'oracle' }),
  ]);
  const same = (a: string, b: string): boolean => a.toLowerCase() === b.toLowerCase();
  if (same(contractOwner, zeroAddress) || same(contractOperator, zeroAddress)) {
    throw new Error(`${entry.name}: FLASH_LIQUIDATOR ${entry.flashLiquidator} reports a zero owner or operator`);
  }
  if (same(contractOwner, contractOperator)) {
    throw new Error(
      `${entry.name}: FLASH_LIQUIDATOR ${entry.flashLiquidator} reports owner == operator (${contractOwner}) — one key would own and trade`,
    );
  }
  for (const [label, actual, expected] of [
    ['vault', contractVault, entry.balancerVault],
    ['pool', contractPool, entry.pool],
    ['router', contractRouter, entry.swapRouter],
    ['oracle', contractOracle, entry.oracle],
  ] as const) {
    if (!same(actual, expected)) {
      throw new Error(
        `${entry.name}: FLASH_LIQUIDATOR ${entry.flashLiquidator} reports ${label}() = ${actual}, expected ${expected} — it is not wired to this chain's entry`,
      );
    }
  }

  const collector = await client.readContract({
    address: entry.balancerVault,
    abi: vaultAbi,
    functionName: 'getProtocolFeesCollector',
  });
  if (collector.toLowerCase() === zeroAddress) throw new Error(`${entry.name}: vault ${entry.balancerVault} reports a zero fee collector`);

  const routerWeth = await client.readContract({ address: entry.swapRouter, abi: routerAbi, functionName: 'WETH9' });
  if (routerWeth.toLowerCase() !== entry.weth.toLowerCase()) {
    throw new Error(
      `${entry.name}: router ${entry.swapRouter} answers WETH9() = ${routerWeth}, expected ${entry.weth} — it is not this chain's SwapRouter02`,
    );
  }

  const [wethSymbol, wethDecimals, usdcSymbol, usdcDecimals] = await Promise.all([
    client.readContract({ address: entry.weth, abi: erc20Abi, functionName: 'symbol' }),
    client.readContract({ address: entry.weth, abi: erc20Abi, functionName: 'decimals' }),
    client.readContract({ address: entry.usdc, abi: erc20Abi, functionName: 'symbol' }),
    client.readContract({ address: entry.usdc, abi: erc20Abi, functionName: 'decimals' }),
  ]);
  if (wethSymbol !== 'WETH' || wethDecimals !== 18) {
    throw new Error(`${entry.name}: WETH ${entry.weth} reports ${wethSymbol}/${wethDecimals}, expected WETH/18`);
  }
  if (usdcSymbol !== 'USDC' || usdcDecimals !== 6) {
    throw new Error(`${entry.name}: USDC ${entry.usdc} reports ${usdcSymbol}/${usdcDecimals}, expected USDC/6`);
  }

  return [
    { name: 'pool', address: entry.pool, read: `getReservesList() includes USDC ${entry.usdc}` },
    { name: 'dataProvider', address: entry.dataProvider, read: `getPoolDataProvider() = ${dataProviderOfProvider}` },
    { name: 'balancerVault', address: entry.balancerVault, read: `getProtocolFeesCollector() = ${collector}` },
    { name: 'swapRouter', address: entry.swapRouter, read: `WETH9() = ${routerWeth}` },
    {
      name: 'swapFactory',
      address: entry.swapFactory,
      read: `feeAmountTickSpacing(${PROOF_FEE_TIER}) = ${Number(spacing)}`,
    },
    {
      name: 'flashLiquidator',
      address: entry.flashLiquidator,
      read: `owner() = ${contractOwner}, operator() = ${contractOperator}, wired to this pool and vault`,
    },
    {
      name: 'oracle',
      address: entry.oracle,
      read: `ADDRESSES_PROVIDER() = ${provider}, getPool() = ${providerPool}, getAssetPrice(USDC) = ${usdcPrice}`,
    },
    { name: 'weth', address: entry.weth, read: `symbol() = ${wethSymbol}, decimals() = ${wethDecimals}` },
    { name: 'usdc', address: entry.usdc, read: `symbol() = ${usdcSymbol}, decimals() = ${usdcDecimals}` },
  ];
}
