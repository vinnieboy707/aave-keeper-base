/**
 * Chain entries, and the six refusals that stand between a deploy request and a
 * signature.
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
 */
import { parseAbi, zeroAddress, type Address, type Chain, type Hex, type PublicClient } from 'viem';
import { base, mainnet } from 'viem/chains';
import { erc20Abi, poolAbi } from './abi.js';

export const BASE_CHAIN_ID = 8453;
export const ETHEREUM_CHAIN_ID = 1;

/** The read-only ABIs this module needs to identify an address on chain. */
const vaultAbi = parseAbi(['function getProtocolFeesCollector() view returns (address)']);
const routerAbi = parseAbi(['function WETH9() view returns (address)']);
const oracleAbi = parseAbi(['function ADDRESSES_PROVIDER() view returns (address)']);
const providerAbi = parseAbi([
  'function getPool() view returns (address)',
  'function getPriceOracle() view returns (address)',
]);

export interface ChainEntry {
  chainId: number;
  name: string;
  /** The viem chain used to build clients for this chain. */
  viemChain: Chain;
  /** Aave V3 Pool. */
  pool: Address;
  /** Balancer V2 Vault. */
  balancerVault: Address;
  /** Uniswap V3 SwapRouter02. */
  swapRouter: Address;
  /** AaveOracle for the pool in `pool`. */
  oracle: Address;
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

const ENTRIES: readonly ChainEntry[] = [
  {
    chainId: BASE_CHAIN_ID,
    name: 'base',
    viemChain: base,
    pool: '0xA238Dd80C259a72e81d7e4664a9801593F98d1c5',
    balancerVault: '0xBA12222222228d8Ba445958a75a0704d566BF2C8',
    swapRouter: '0x2626664c2603336E57B271c5C0b26F421741e481',
    oracle: '0x2Cc0Fc26eD4563A5ce5e8bdcfe1A2878676Ae156',
    weth: '0x4200000000000000000000000000000000000006',
    usdc: '0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913',
    rpcUrl: 'https://base-rpc.publicnode.com,https://mainnet.base.org',
    minDeployerEthWei: 5_000_000_000_000_000n,
  },
  {
    chainId: ETHEREUM_CHAIN_ID,
    name: 'ethereum',
    viemChain: mainnet,
    pool: '0x87870Bca3F3fD6335C3F4ce8392D69350B4fA4E2',
    balancerVault: '0xBA12222222228d8Ba445958a75a0704d566BF2C8',
    swapRouter: '0x68b3465833fb72A70ecDF485E0e4C7bD8665Fc45',
    oracle: '0x54586bE62E3c3580375aE3723C145253060Ca0C2',
    weth: '0xC02aaA39b223FE8D0A0e5C4F27eAD9083C756Cc2',
    usdc: '0xA0b86991c6218b36c1d19D4a2e9Eb0cE3606eB48',
    rpcUrl: 'https://ethereum-rpc.publicnode.com,https://eth.drpc.org',
    // 0.005 ETH, the same floor as Base, approved by the owner on 2026-12-13
    // (see "The gas floor decision" in docs/MAINNET-DEPLOY.md). At 0.0778 gwei a
    // deploy costs 0.000091537146 ETH, so the floor covers a fee spike of about
    // 50x. The phone operator holds 0.00672103 ETH, which clears it.
    minDeployerEthWei: 5_000_000_000_000_000n,
  },
];

export function chainEntries(): readonly ChainEntry[] {
  return ENTRIES;
}

export function chainEntry(chainId: number): ChainEntry {
  const found = ENTRIES.find((entry) => entry.chainId === chainId);
  if (found === undefined) {
    const known = ENTRIES.map((entry) => `${entry.chainId} (${entry.name})`).join(', ');
    throw new Error(`chain ${chainId} has no entry: known chains: ${known}`);
  }
  return found;
}

export function zeroEntryFields(entry: ChainEntry): string[] {
  const fields = ['pool', 'balancerVault', 'swapRouter', 'oracle', 'weth', 'usdc'] as const;
  return fields.filter((field) => entry[field].toLowerCase() === zeroAddress);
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

  const addresses = ['pool', 'balancerVault', 'swapRouter', 'oracle', 'weth', 'usdc'] as const;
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

  const provider = await client.readContract({ address: entry.oracle, abi: oracleAbi, functionName: 'ADDRESSES_PROVIDER' });
  if (provider.toLowerCase() === zeroAddress) throw new Error(`${entry.name}: oracle ${entry.oracle} reports a zero provider`);
  const [poolOfProvider, oracleOfProvider] = await Promise.all([
    client.readContract({ address: provider, abi: providerAbi, functionName: 'getPool' }),
    client.readContract({ address: provider, abi: providerAbi, functionName: 'getPriceOracle' }),
  ]);
  if (poolOfProvider.toLowerCase() !== entry.pool.toLowerCase()) {
    throw new Error(
      `${entry.name}: oracle ${entry.oracle} belongs to provider ${provider}, whose pool is ${poolOfProvider} — not ${entry.pool}`,
    );
  }
  if (oracleOfProvider.toLowerCase() !== entry.oracle.toLowerCase()) {
    throw new Error(`${entry.name}: provider ${provider} reports price oracle ${oracleOfProvider}, not ${entry.oracle}`);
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
    { name: 'balancerVault', address: entry.balancerVault, read: `getProtocolFeesCollector() = ${collector}` },
    { name: 'swapRouter', address: entry.swapRouter, read: `WETH9() = ${routerWeth}` },
    { name: 'oracle', address: entry.oracle, read: `ADDRESSES_PROVIDER() = ${provider}, getPool() = ${poolOfProvider}` },
    { name: 'weth', address: entry.weth, read: `symbol() = ${wethSymbol}, decimals() = ${wethDecimals}` },
    { name: 'usdc', address: entry.usdc, read: `symbol() = ${usdcSymbol}, decimals() = ${usdcDecimals}` },
  ];
}
