/**
 * Chain-aware parameters: one entry per chain, so a deploy can never name Base
 * addresses on Ethereum mainnet.
 *
 * Why this exists: `src/config.ts` carried a single set of defaults with the
 * comment "Aave V3 + Uniswap V3, Base mainnet". A deploy script that reused it
 * against a mainnet RPC would have deployed a contract wired to Base protocol
 * addresses on chain 1: every liquidation would revert, but the gas is spent and
 * the contract is immutable.
 *
 * The rule this module enforces:
 *   - Base keeps exactly the values it ran with, unchanged.
 *   - Every other chain's addresses are read on chain before they are used
 *     (`verifyChainEntry`), never copied from memory.
 *   - A missing or zero address is a refusal, not a default.
 *
 * Nothing here reads the environment or opens a socket: the client is passed in,
 * so the verification is unit-testable without a network.
 */
import { formatEther, zeroAddress, type Address, type Chain, type PublicClient } from 'viem';
import { base, mainnet } from 'viem/chains';
import { balancerVaultAbi, erc20Abi, poolAbi, swapRouter02Abi } from './abi.js';

export const BASE_CHAIN_ID = 8453;
export const ETHEREUM_CHAIN_ID = 1;

export interface ChainEntry {
  readonly name: 'base' | 'ethereum';
  readonly chainId: number;
  /** The viem chain object, so clients are built for the requested chain. */
  readonly viemChain: Chain;
  /** Default read endpoints in failover order. */
  readonly rpcUrl: string;
  /** Aave V3 Pool. */
  readonly pool: Address;
  /** Balancer V2 Vault: the flash-loan source, same address on both chains. */
  readonly balancerVault: Address;
  /** Uniswap V3 SwapRouter02. */
  readonly swapRouter: Address;
  readonly weth: Address;
  /**
   * USDC: the reserve whose `getReserveData` proves the pool address is the
   * real Aave Pool and not a copy on another chain.
   */
  readonly usdc: Address;
  /** AaveProtocolDataProvider. Absent until the address is read on chain. */
  readonly dataProvider?: Address;
  /** AaveOracle. Absent until the address is read on chain. */
  readonly oracle?: Address;
  /** Uniswap V3 factory used for route discovery. */
  readonly swapFactory?: Address;
  /** Receipt and block polling cadence for this chain's block time. */
  readonly pollingIntervalMs: number;
  /** Blocks scanned at startup: roughly one day of this chain's blocks. */
  readonly scanBlocks: bigint;
  readonly defaultGasLimit: bigint;
  /** ETH the deployer must hold on this chain before a deploy is attempted. */
  readonly minDeployerEthWei: bigint;
}

/**
 * Base mainnet. Every value is the one the keeper ran with before this module
 * existed; a change here is a change to live behaviour, not a tidy-up.
 */
const BASE: ChainEntry = {
  name: 'base',
  chainId: BASE_CHAIN_ID,
  viemChain: base,
  // publicnode first because mainnet.base.org throttles eth_getLogs.
  rpcUrl: 'https://base-rpc.publicnode.com,https://mainnet.base.org',
  pool: '0xA238Dd80C259a72e81d7e4664a9801593F98d1c5',
  balancerVault: '0xBA12222222228d8Ba445958a75a0704d566BF2C8',
  swapRouter: '0x2626664c2603336E57B271c5C0b26F421741e481',
  weth: '0x4200000000000000000000000000000000000006',
  usdc: '0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913',
  dataProvider: '0x2d8A3C5677189723C4cB8873CfC9C8976FDF38Ac',
  oracle: '0x2Cc0Fc26eD4563A5ce5e8bdcfe1A2878676Ae156',
  swapFactory: '0x33128a8fC17869897dcE68Ed026d694621f6FDfD',
  pollingIntervalMs: 250,
  scanBlocks: 432_000n,
  defaultGasLimit: 2_500_000n,
  minDeployerEthWei: 5_000_000_000_000_000n,
};

/**
 * Ethereum mainnet.
 *
 * The five protocol addresses below, and USDC, were each read on chain before
 * they were written here: `npm run verify:chains` re-reads them and fails on any
 * answer that does not identify the contract. The keeper's data provider, oracle
 * and Uniswap factory are deliberately absent: they were not verified in this
 * change, and `loadConfig` refuses to start a keeper on a chain that lacks them
 * instead of falling back to Base addresses.
 */
const ETHEREUM: ChainEntry = {
  name: 'ethereum',
  chainId: ETHEREUM_CHAIN_ID,
  viemChain: mainnet,
  rpcUrl: 'https://ethereum-rpc.publicnode.com',
  pool: '0x87870Bca3F3fD6335C3F4ce8392D69350B4fA4E2',
  balancerVault: '0xBA12222222228d8Ba445958a75a0704d566BF2C8',
  swapRouter: '0x68b3465833fb72A70ecDF485E0e4C7bD8665Fc45',
  weth: '0xC02aaA39b223FE8D0A0e5C4F27eAD9083C756Cc2',
  usdc: '0xA0b86991c6218b36c1d19D4a2e9Eb0cE3606eB48',
  // 12-second blocks: 7,200 blocks is one day.
  pollingIntervalMs: 4_000,
  scanBlocks: 7_200n,
  defaultGasLimit: 2_500_000n,
  minDeployerEthWei: 10_000_000_000_000_000n,
};

const ENTRIES: readonly ChainEntry[] = [BASE, ETHEREUM];

/** Every chain this repository is prepared for. */
export function chainEntries(): readonly ChainEntry[] {
  return ENTRIES;
}

/** One entry, or a refusal that names the chains that exist. */
export function chainEntry(chainId: number): ChainEntry {
  const entry = ENTRIES.find((candidate) => candidate.chainId === chainId);
  if (entry === undefined) {
    const known = ENTRIES.map((candidate) => `${candidate.chainId} (${candidate.name})`).join(', ');
    throw new Error(`chain ${chainId} has no entry in src/chains.ts; known chains: ${known}`);
  }
  return entry;
}

/** Chain entries whose addresses are all zero, which no deploy may use. */
export function zeroEntryFields(entry: ChainEntry): string[] {
  const fields: readonly [string, Address][] = [
    ['pool', entry.pool],
    ['balancerVault', entry.balancerVault],
    ['swapRouter', entry.swapRouter],
    ['weth', entry.weth],
    ['usdc', entry.usdc],
  ];
  return fields.filter(([, value]) => value.toLowerCase() === zeroAddress).map(([name]) => name);
}

/**
 * Guard 1: the RPC must answer as the chain that was requested.
 *
 * A Base config pointed at a mainnet endpoint would otherwise settle `POOL`, the
 * flash loan and the swap against addresses that do not exist there.
 */
export function chainIdRefusal(rpcChainId: number, expectedChainId: number): string | undefined {
  if (rpcChainId === expectedChainId) return undefined;
  return `refusing to deploy: the RPC answers as chain ${rpcChainId}, but CHAIN_ID requested chain ${expectedChainId}`;
}

/** Guard 2: a zero address in the constructor arguments stops the deploy. */
export function zeroAddressRefusal(args: readonly Address[], entry: ChainEntry): string | undefined {
  const zero = args.filter((arg) => arg.toLowerCase() === zeroAddress);
  if (zero.length === 0) return undefined;
  return `refusing to deploy on ${entry.name}: ${zero.length} constructor address(es) are the zero address — the chain entry is incomplete, and a zero argument deploys a contract that can never liquidate`;
}

/**
 * Guard 3: the constructor arguments must be the chain entry's own addresses,
 * and the fourth must be the configured cold owner.
 *
 * This is the guard that would have caught the original problem: Base addresses
 * sent to a chain-1 deploy are a legal transaction and a useless contract. The
 * owner is checked here too, because the contract takes its owner as an
 * argument: a deploy that lost it would hand ownership to the deployer.
 */
export function constructorRefusal(
  args: readonly Address[],
  entry: ChainEntry,
  ownerAddress: Address | undefined,
): string | undefined {
  if (args.length !== 4) {
    return `refusing to deploy on ${entry.name}: the constructor takes vault, pool, router and owner, but ${args.length} argument(s) were built`;
  }
  const expected = [entry.balancerVault, entry.pool, entry.swapRouter] as const;
  const names = ['balancerVault', 'pool', 'swapRouter'] as const;
  for (let index = 0; index < expected.length; index += 1) {
    const got = args[index];
    const want = expected[index];
    const name = names[index];
    if (got === undefined || want === undefined || got.toLowerCase() !== want.toLowerCase()) {
      return `refusing to deploy on ${entry.name}: constructor ${name} is ${got ?? 'missing'}, the ${entry.name} chain entry says ${want}`;
    }
  }
  if (ownerAddress === undefined) {
    return `refusing to deploy on ${entry.name}: OWNER_ADDRESS is not set, so the contract would be deployed with no cold owner`;
  }
  const ownerArg = args[3];
  if (ownerArg === undefined || ownerArg.toLowerCase() !== ownerAddress.toLowerCase()) {
    return `refusing to deploy on ${entry.name}: constructor owner is ${ownerArg ?? 'missing'}, OWNER_ADDRESS is ${ownerAddress}`;
  }
  return undefined;
}

/**
 * Guard 4: the wallet that signs must be the configured deployer.
 *
 * The deploy key pays gas and owns nothing, so it must be the funded deployer,
 * not the cold owner. Requiring the address makes "which key signed" a fact the
 * operator configured, not a surprise in the preflight print.
 */
export function deployerRefusal(signer: Address, deployerAddress: Address | undefined): string | undefined {
  if (deployerAddress === undefined) {
    return 'refusing to deploy: DEPLOYER_ADDRESS is not set, so the funded deployer key cannot be identified';
  }
  if (signer.toLowerCase() !== deployerAddress.toLowerCase()) {
    return `refusing to deploy: the signer ${signer} is not the configured deployer ${deployerAddress}`;
  }
  return undefined;
}

/**
 * Guard 5: the signing wallet must hold the chain's gas floor.
 *
 * `requiredWei` is what this deploy costs with a safety buffer plus the keeper
 * floor; `floorWei` is the chain's own minimum. The stricter one wins.
 *
 * The balance that is judged is the signer's, because the signer pays. The cold
 * owner's balance is printed to show it was looked at and is not what pays: a
 * funded owner must never make an empty deployer look ready.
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
    `refusing to deploy on ${input.chainName}: the signing wallet ${input.signer} holds ${formatEther(input.signerBalanceWei)} ETH ` +
    `(the cold owner ${input.owner} holds ${formatEther(input.ownerBalanceWei)} ETH and pays no gas), ` +
    `the gas floor is ${formatEther(need)} ETH (chain floor ${formatEther(input.floorWei)}, ` +
    `this deploy needs ${formatEther(input.requiredWei)})`
  );
}

export interface DeployGuardInput {
  requestedChainId: number;
  rpcChainId: number;
  entry: ChainEntry;
  constructorArgs: readonly Address[];
  ownerAddress: Address | undefined;
  deployerAddress: Address | undefined;
  signer: Address;
  /** Balance of the wallet that signs and pays gas. This is the one judged. */
  signerBalanceWei: bigint;
  /** Balance of the cold owner, printed and never used for the decision. */
  ownerBalanceWei: bigint;
  requiredWei: bigint;
}

/**
 * Every deploy refusal, in the order the deploy checks them. Empty means the
 * deploy may proceed to the preflight print; the caller must not send while any
 * string is present.
 */
export function deployRefusals(input: DeployGuardInput): string[] {
  const refusals: string[] = [];
  const id = chainIdRefusal(input.rpcChainId, input.requestedChainId);
  if (id !== undefined) refusals.push(id);
  const signer = deployerRefusal(input.signer, input.deployerAddress);
  if (signer !== undefined) refusals.push(signer);
  const zero = zeroAddressRefusal(input.constructorArgs, input.entry);
  if (zero !== undefined) refusals.push(zero);
  const wiring = constructorRefusal(input.constructorArgs, input.entry, input.ownerAddress);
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

/** One address, the read that identified it, and whether it matched. */
export interface ChainCheck {
  name: string;
  address: Address;
  read: string;
}

/**
 * Reads every address of a chain entry on chain and throws on the first answer
 * that does not identify the contract.
 *
 * A wrong address cannot pass: no code is a failure, a router whose `WETH9()` is
 * a different token is a failure, a pool with no USDC reserve is a failure, and
 * an endpoint that answers as another chain is a failure. The returned rows are
 * the evidence, printed by `npm run verify:chains`.
 */
export async function verifyChainEntry(client: PublicClient, entry: ChainEntry): Promise<ChainCheck[]> {
  const chainId = await client.getChainId();
  if (chainId !== entry.chainId) {
    throw new Error(`${entry.name}: the RPC answers as chain ${chainId}, expected ${entry.chainId}`);
  }

  const checks: ChainCheck[] = [];
  const names: readonly [string, Address][] = [
    ['pool', entry.pool],
    ['balancerVault', entry.balancerVault],
    ['swapRouter', entry.swapRouter],
    ['weth', entry.weth],
    ['usdc', entry.usdc],
  ];
  const sizes = new Map<Address, number>();
  for (const [name, address] of names) {
    const code = await client.getCode({ address });
    if (code === undefined || code === '0x') {
      throw new Error(`${entry.name}: no code at ${name} ${address} — wrong address, or the RPC is another chain`);
    }
    sizes.set(address, (code.length - 2) / 2);
  }

  // The pool must know the USDC reserve. A pool that answers no reserve is a
  // copy of the ABI at an address that is not Aave.
  const reserve = await client.readContract({
    address: entry.pool,
    abi: poolAbi,
    functionName: 'getReserveData',
    args: [entry.usdc],
  });
  const aToken = reserve[8];
  if (aToken === undefined || aToken.toLowerCase() === zeroAddress) {
    throw new Error(`${entry.name}: pool ${entry.pool} returns no USDC reserve — not the Aave V3 Pool on this chain`);
  }
  checks.push({ name: 'pool', address: entry.pool, read: `getReserveData(USDC).aToken = ${aToken}` });

  const collector = await client.readContract({
    address: entry.balancerVault,
    abi: balancerVaultAbi,
    functionName: 'getProtocolFeesCollector',
  });
  if (collector.toLowerCase() === zeroAddress) {
    throw new Error(`${entry.name}: Balancer Vault ${entry.balancerVault} returns no fee collector — not the Vault`);
  }
  checks.push({
    name: 'balancerVault',
    address: entry.balancerVault,
    read: `getProtocolFeesCollector() = ${collector}`,
  });

  // SwapRouter02 answers `WETH9()`: a router wired to a different WETH is a
  // different deployment, and the swap leg would pay out to the wrong token.
  const weth9 = await client.readContract({
    address: entry.swapRouter,
    abi: swapRouter02Abi,
    functionName: 'WETH9',
  });
  if (weth9.toLowerCase() !== entry.weth.toLowerCase()) {
    throw new Error(
      `${entry.name}: router ${entry.swapRouter} answers WETH9() = ${weth9}, expected ${entry.weth} — wrong router for this chain`,
    );
  }
  checks.push({ name: 'swapRouter', address: entry.swapRouter, read: `WETH9() = ${weth9}` });

  const [wethName, wethDecimals] = await Promise.all([
    client.readContract({ address: entry.weth, abi: erc20Abi, functionName: 'name' }),
    client.readContract({ address: entry.weth, abi: erc20Abi, functionName: 'decimals' }),
  ]);
  if (wethDecimals !== 18) {
    throw new Error(`${entry.name}: WETH ${entry.weth} reports ${wethDecimals} decimals, expected 18`);
  }
  checks.push({ name: 'weth', address: entry.weth, read: `name() = ${wethName}, decimals() = ${wethDecimals}` });

  const [usdcSymbol, usdcDecimals] = await Promise.all([
    client.readContract({ address: entry.usdc, abi: erc20Abi, functionName: 'symbol' }),
    client.readContract({ address: entry.usdc, abi: erc20Abi, functionName: 'decimals' }),
  ]);
  if (usdcSymbol !== 'USDC' || usdcDecimals !== 6) {
    throw new Error(
      `${entry.name}: USDC ${entry.usdc} reports ${usdcSymbol} with ${usdcDecimals} decimals, expected USDC with 6`,
    );
  }
  checks.push({ name: 'usdc', address: entry.usdc, read: `symbol() = ${usdcSymbol}, decimals() = ${usdcDecimals}` });

  // Bytecode size is printed as the last line of evidence: an EOA or a proxy
  // stub would already have failed above, but a reader can see it was non-trivial.
  const poolBytes = sizes.get(entry.pool) ?? 0;
  checks.push({ name: 'pool code', address: entry.pool, read: `${poolBytes} bytes of code` });

  return checks;
}
