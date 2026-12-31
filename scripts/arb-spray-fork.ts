// PURPOSE: Operator script that runs arb spray fork for aave-keeper-base.
/**
 * Fork proof for the rapid small flash-loan spray (npm run spray:fork).
 *
 *   MAINNET_FORK_RPC_URL=https://eth.drpc.org npm run spray:fork
 *
 * It starts a local anvil fork of Ethereum mainnet, deploys the compiled
 * FlashLiquidator with random local owner and operator keys (funded only on the
 * fork), runs the owner setup for provider 1 (Aave), skews the WETH/USDC 0.30%
 * pool with a large WETH sale through SwapRouter02, then runs the real spray CLI
 * (`npm run arb:spray`) against the local fork with DRY_RUN=false and --confirm.
 *
 * Nothing is sent to mainnet or any public network. The proof requires:
 * - the CLI exits 0 and prints SEND SUCCESS;
 * - at least one mined transaction succeeds against the local contract;
 * - its logs contain an Aave Pool FlashLoan for provider 1, and the contract's
 *   RouteExecuted event shows a positive fee and profit;
 * - the owner's WETH balance rises by exactly the event profits and the
 *   contract keeps no WETH after the route.
 *
 * Exit 0 means every assertion held. Exit 1 names the first failure.
 */
import { spawn, spawnSync, type ChildProcess } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  createPublicClient,
  createWalletClient,
  decodeEventLog,
  http,
  keccak256,
  parseAbi,
  parseAbiItem,
  toBytes,
  type Abi,
  type Address,
  type Chain,
  type Hex,
  type PublicClient,
  type Transport,
} from 'viem';
import { generatePrivateKey, privateKeyToAccount } from 'viem/accounts';
import { mainnet } from 'viem/chains';
import { arbExecutablePairForChain, type ArbExecutablePair } from '../src/arbitrage.js';
import { chainEntry } from '../src/chains.js';
import { flashLiquidatorAbi } from '../src/abi.js';
import { dualTime } from '../src/clock.js';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const ARTIFACT_BASE = 'contracts/build/contracts_FlashLiquidator_sol_FlashLiquidator';
const UPSTREAM_RPC = process.env.MAINNET_FORK_RPC_URL?.trim() ?? '';
const PORT = Number(process.env.ARB_SPRAY_FORK_PORT ?? '8559');
const FORK = `http://127.0.0.1:${PORT}`;
const FORK_BLOCK_ENV = process.env.MAINNET_FORK_BLOCK?.trim();
const SKEW_ETH = 10_000n * 10n ** 18n;
const FUND_ETH = 1_000_000n * 10n ** 18n;
const MIN_OPERATOR_ETH = 1_000n * 10n ** 18n;

const erc20ForkAbi = parseAbi([
  'function deposit() payable',
  'function approve(address spender, uint256 amount) returns (bool)',
  'function balanceOf(address owner) view returns (uint256)',
]);
const routerForkAbi = parseAbi([
  'function exactInput((bytes path,address recipient,uint256 amountIn,uint256 amountOutMinimum) params) payable returns (uint256 amountOut)',
]);
const aaveFlashLoanEvent = parseAbiItem(
  'event FlashLoan(address indexed target, address initiator, address indexed asset, uint256 amount, uint8 interestRateMode, uint256 premium, uint16 indexed referralCode)',
);
const ROUTE_EXECUTED_TOPIC = keccak256(toBytes('RouteExecuted(uint8,address,uint256,uint256,uint256,uint256)'));
const AAVE_FLASH_LOAN_TOPIC = keccak256(toBytes('FlashLoan(address,address,address,uint256,uint8,uint256,uint16)'));

function fail(message: string): never {
  console.error(`FAILED: ${message}`);
  process.exit(1);
}

function firstLine(error: unknown): string {
  if (!(error instanceof Error)) return String(error);
  return error.message.split(/\r?\n/)[0] ?? error.name;
}

function foundryBinary(name: string): string {
  const local = join(homedir(), '.foundry', 'bin', name);
  return existsSync(local) ? local : name;
}

async function anvil<T>(method: string, params: unknown[]): Promise<T> {
  const response = await fetch(FORK, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }),
  });
  const body = (await response.json()) as { result?: T; error?: { message?: string } };
  if (body.error !== undefined) throw new Error(`${method}: ${body.error.message ?? 'unknown error'}`);
  if (body.result === undefined) throw new Error(`${method}: no result`);
  return body.result;
}

let anvilProcess: ChildProcess | undefined;
function stopAnvil(): void {
  if (anvilProcess !== undefined && anvilProcess.exitCode === null) anvilProcess.kill('SIGKILL');
  anvilProcess = undefined;
}
process.on('exit', stopAnvil);

async function startFork(block: bigint): Promise<void> {
  anvilProcess = spawn(
    foundryBinary('anvil'),
    [
      '--fork-url',
      UPSTREAM_RPC,
      '--fork-block-number',
      block.toString(),
      '--chain-id',
      '1',
      '--port',
      String(PORT),
      '--silent',
    ],
    { stdio: 'ignore' },
  );
  anvilProcess.on('error', (error) => fail(`anvil did not start: ${firstLine(error)}`));
  for (let attempt = 0; attempt < 90; attempt += 1) {
    try {
      const id = await anvil<string>('eth_chainId', []);
      if (Number(BigInt(id)) === 1) return;
    } catch (error) {
      if (attempt === 89) fail(`anvil did not answer on ${FORK}: ${firstLine(error)}`);
    }
    await new Promise((resolveWait) => setTimeout(resolveWait, 1_000));
  }
  fail(`anvil did not answer on ${FORK} within 90 s`);
}

async function sendAndWait(
  client: PublicClient<Transport, Chain>,
  hashPromise: Promise<Hex>,
  label: string,
): Promise<Hex> {
  let hash: Hex;
  try {
    hash = await hashPromise;
  } catch (error) {
    const detail = error instanceof Error ? error.message.replace(/\s+/g, ' ') : String(error);
    fail(`${label} could not be sent: ${detail}`);
  }
  const receipt = await client.waitForTransactionReceipt({ hash });
  if (receipt.status !== 'success') fail(`${label} reverted (${hash}) in block ${receipt.blockNumber}`);
  return hash;
}

async function main(): Promise<void> {
  if (UPSTREAM_RPC === '') {
    console.error('SKIPPED: MAINNET_FORK_RPC_URL is not set, so the spray fork proof did not run.');
    console.error('Run it with: MAINNET_FORK_RPC_URL=https://eth.drpc.org npm run spray:fork');
    process.exit(1);
  }
  if (!Number.isInteger(PORT) || PORT <= 0 || PORT > 65535) fail(`ARB_SPRAY_FORK_PORT must be a port, got ${PORT}`);
  const pair = arbExecutablePairForChain(1) as ArbExecutablePair | undefined;
  if (pair === undefined) fail('no executable arbitrage pair is configured for Ethereum');
  const entry = chainEntry(1);
  const abiPath = join(ROOT, `${ARTIFACT_BASE}.abi`);
  const binPath = join(ROOT, `${ARTIFACT_BASE}.bin`);
  if (!existsSync(abiPath) || !existsSync(binPath)) fail('contract artifact is missing; run npm run compile:contract');
  const abi = JSON.parse(readFileSync(abiPath, 'utf8')) as Abi;
  const bytecode = `0x${readFileSync(binPath, 'utf8').trim().replace(/^0x/, '')}` as Hex;
  const chainConfig = JSON.parse(readFileSync(join(ROOT, 'config/chains/ethereum.json'), 'utf8')) as {
    configureUniversal: { morpho: { address: Address }; poolManager: { address: Address }; v3Factory: { address: Address }; weth: { address: Address } };
  };

  console.log('--- arbitrage spray fork proof (local anvil only; nothing sent to mainnet) ---');
  let forkBlock: bigint;
  if (FORK_BLOCK_ENV !== undefined && FORK_BLOCK_ENV !== '') {
    forkBlock = BigInt(FORK_BLOCK_ENV);
  } else {
    const upstream = createPublicClient({ chain: mainnet, transport: http(UPSTREAM_RPC, { timeout: 40_000, retryCount: 1 }) });
    forkBlock = await upstream.getBlockNumber();
  }
  await startFork(forkBlock);
  const client = createPublicClient({ chain: mainnet, transport: http(FORK, { timeout: 60_000 }) }) as PublicClient<Transport, Chain>;
  const block = await client.getBlockNumber();
  console.log(`fork ${FORK} at block ${block} (upstream ${UPSTREAM_RPC})`);

  const ownerKey = generatePrivateKey();
  const operatorKey = generatePrivateKey();
  const ownerAccount = privateKeyToAccount(ownerKey);
  const operatorAccount = privateKeyToAccount(operatorKey);
  await anvil<string>('anvil_setBalance', [ownerAccount.address, `0x${FUND_ETH.toString(16)}`]);
  await anvil<string>('anvil_setBalance', [operatorAccount.address, `0x${MIN_OPERATOR_ETH.toString(16)}`]);
  const ownerWallet = createWalletClient({ account: ownerAccount, chain: mainnet, transport: http(FORK, { timeout: 60_000 }) });

  const deployHash = await sendAndWait(
    client,
    ownerWallet.deployContract({
      abi,
      bytecode,
      args: [ownerAccount.address, operatorAccount.address, entry.balancerVault, entry.pool, entry.swapRouter, entry.oracle, 1n],
      gas: 12_000_000n,
    }),
    'FlashLiquidator deploy',
  );
  const deployReceipt = await client.waitForTransactionReceipt({ hash: deployHash });
  const target = deployReceipt.contractAddress;
  if (target === null || target === undefined) fail('deploy receipt has no contract address');
  console.log(`deployed test FlashLiquidator ${target} (local fork, owner ${ownerAccount.address}, operator ${operatorAccount.address})`);

  const settings = [
    chainConfig.configureUniversal.morpho.address,
    chainConfig.configureUniversal.poolManager.address,
    chainConfig.configureUniversal.v3Factory.address,
    chainConfig.configureUniversal.weth.address,
    500,
    [1],
  ] as const;
  await sendAndWait(
    client,
    ownerWallet.writeContract({ address: target, abi: flashLiquidatorAbi, functionName: 'configureUniversal', args: [settings], gas: 3_000_000n }),
    'configureUniversal',
  );
  await sendAndWait(
    client,
    ownerWallet.writeContract({ address: target, abi: flashLiquidatorAbi, functionName: 'setMaxGasPrice', args: [50_000_000_000n] }),
    'setMaxGasPrice',
  );
  await sendAndWait(
    client,
    ownerWallet.writeContract({ address: target, abi: flashLiquidatorAbi, functionName: 'setMaxLoan', args: [pair.base, 1_000n * 10n ** 18n] }),
    'setMaxLoan(WETH)',
  );
  await sendAndWait(
    client,
    ownerWallet.writeContract({ address: target, abi: flashLiquidatorAbi, functionName: 'setAllowedPool', args: [pair.venueA.pool, true] }),
    'setAllowedPool(500)',
  );
  await sendAndWait(
    client,
    ownerWallet.writeContract({ address: target, abi: flashLiquidatorAbi, functionName: 'setAllowedPool', args: [pair.venueB.pool, true] }),
    'setAllowedPool(3000)',
  );
  const [operatorRead, pausedRead, providerRead, poolARead, poolBRead, capRead, gasCapRead] = await Promise.all([
    client.readContract({ address: target, abi: flashLiquidatorAbi, functionName: 'operator' }),
    client.readContract({ address: target, abi: flashLiquidatorAbi, functionName: 'paused' }),
    client.readContract({ address: target, abi: flashLiquidatorAbi, functionName: 'providerEnabled', args: [1] }),
    client.readContract({ address: target, abi: flashLiquidatorAbi, functionName: 'allowedPool', args: [pair.venueA.pool] }),
    client.readContract({ address: target, abi: flashLiquidatorAbi, functionName: 'allowedPool', args: [pair.venueB.pool] }),
    client.readContract({ address: target, abi: flashLiquidatorAbi, functionName: 'maxLoan', args: [pair.base] }),
    client.readContract({ address: target, abi: flashLiquidatorAbi, functionName: 'maxGasPrice' }),
  ]);
  if (operatorRead.toLowerCase() !== operatorAccount.address.toLowerCase()) fail('operator() read-back mismatch');
  if (pausedRead) fail('contract is paused after setup');
  if (!providerRead || !poolARead || !poolBRead) fail('contract allowlist read-back is false');
  if (capRead < 100n * 10n ** 18n || gasCapRead === 0n) fail('contract cap read-back is not usable');
  console.log('owner setup read-back: provider 1 enabled, both pools allowed, cap and gas cap set, operator matches, not paused');

  // Skew the 0.30% pool: sell 1,000 WETH for USDC so WETH is cheaper there.
  console.log(`skew step 1/3: wrap ${SKEW_ETH / 10n ** 18n} ETH to WETH`);
  await sendAndWait(
    client,
    ownerWallet.writeContract({ address: pair.base, abi: erc20ForkAbi, functionName: 'deposit', value: SKEW_ETH, gas: 100_000n }),
    'WETH deposit',
  );
  console.log('skew step 2/3: approve SwapRouter02 for WETH');
  await sendAndWait(
    client,
    ownerWallet.writeContract({ address: pair.base, abi: erc20ForkAbi, functionName: 'approve', args: [entry.swapRouter, SKEW_ETH], gas: 100_000n }),
    'WETH approve router',
  );
  const swapPath = `0x${pair.base.slice(2)}${(3000).toString(16).padStart(6, '0')}${pair.quote.slice(2)}` as Hex;
  console.log(`skew step 3/3: sell ${SKEW_ETH / 10n ** 18n} WETH -> USDC on pool 3000 (path ${swapPath})`);
  const skewSwapHash = await sendAndWait(
    client,
    ownerWallet.writeContract({
      address: entry.swapRouter,
      abi: routerForkAbi,
      functionName: 'exactInput',
      args: [{ path: swapPath, recipient: ownerAccount.address, amountIn: SKEW_ETH, amountOutMinimum: 0n }],
      gas: 2_000_000n,
    }),
    'skew WETH->USDC on pool 3000',
  );
  const usdcAfterSkew = await client.readContract({ address: pair.quote, abi: erc20ForkAbi, functionName: 'balanceOf', args: [ownerAccount.address] });
  console.log(`skewed pool 3000 by selling ${SKEW_ETH / 10n ** 18n} WETH (tx ${skewSwapHash}); owner USDC ${usdcAfterSkew}`);

  const ownerWethBefore = await client.readContract({ address: pair.base, abi: erc20ForkAbi, functionName: 'balanceOf', args: [ownerAccount.address] });
  const stateFile = `/tmp/arb-spray-fork-state-${process.pid}-${Date.now()}.json`;
  const childEnv: NodeJS.ProcessEnv = {
    ...process.env,
    ETHEREUM_RPC_URL: FORK,
    PRIVATE_KEY: operatorKey,
    OPERATER_OF_KEEPER_PRIVATE_KEY: '',
    KEYSTORE_FILE: '',
    KEYSTORE_PASSWORD: '',
    KEYSTORE_PASSWORD_FILE: '',
    DRY_RUN: 'false',
    ARB_SPRAY_FORK_LOOPBACK: 'true',
    POLICY_STATE_FILE: stateFile,
  };
  const cli = spawnSync(
    process.execPath,
    ['--import', 'tsx', 'scripts/arb-spray.ts', '--chain', 'ethereum', '--size-usd', '100', '--burst', '2', '--contract', target, '--confirm'],
    { cwd: ROOT, env: childEnv, encoding: 'utf8', timeout: 180_000, maxBuffer: 16 * 1024 * 1024 },
  );
  const output = `${cli.stdout ?? ''}${cli.stderr ?? ''}`;
  process.stdout.write(output);
  if (cli.error !== undefined) fail(`spray CLI could not run: ${firstLine(cli.error)}`);
  if (cli.status !== 0) fail(`spray CLI exited ${String(cli.status)}`);
  const txHashes = [...output.matchAll(/SEND SUCCESS tx=(0x[0-9a-fA-F]{64})/g)].map((match) => match[1] as Hex);
  if (txHashes.length === 0) fail('spray CLI printed no SEND SUCCESS transaction; no real flash loan completed');

  const routeTopic0 = ROUTE_EXECUTED_TOPIC;
  const aaveTopic0 = AAVE_FLASH_LOAN_TOPIC;
  let totalProfit = 0n;
  let loans = 0;
  for (const hash of txHashes) {
    const receipt = await client.waitForTransactionReceipt({ hash });
    if (receipt.status !== 'success') fail(`spray tx ${hash} did not succeed`);
    let routeSeen = false;
    let aaveSeen = false;
    for (const log of receipt.logs) {
      const topic0 = log.topics[0];
      if (log.address.toLowerCase() === target.toLowerCase() && topic0 === routeTopic0) {
        const decoded = decodeEventLog({
          abi: flashLiquidatorAbi,
          eventName: 'RouteExecuted',
          data: log.data,
          topics: log.topics as [Hex, ...Hex[]],
        });
        const args = decoded.args as { provider: number; asset: Address; borrowed: bigint; flashFee: bigint; returned: bigint; profit: bigint };
        if (args.provider !== 1) fail(`RouteExecuted provider is ${args.provider}, expected 1 (Aave)`);
        if (args.asset.toLowerCase() !== pair.base.toLowerCase()) fail('RouteExecuted asset is not WETH');
        if (args.borrowed <= 0n || args.flashFee <= 0n) fail('RouteExecuted has a zero loan or zero flash fee');
        if (args.returned < args.borrowed + args.flashFee) fail('RouteExecuted returned less than loan plus fee');
        if (args.profit <= 0n) fail('RouteExecuted profit is not positive');
        totalProfit += args.profit;
        routeSeen = true;
        console.log(`route tx ${hash}: Aave loan ${args.borrowed} wei WETH, flash fee ${args.flashFee} wei, returned ${args.returned} wei, profit ${args.profit} wei`);
      }
      if (log.address.toLowerCase() === entry.pool.toLowerCase() && topic0 === aaveTopic0) {
        const decoded = decodeEventLog({
          abi: [aaveFlashLoanEvent],
          eventName: 'FlashLoan',
          data: log.data,
          topics: log.topics as [Hex, ...Hex[]],
        });
        const args = decoded.args as { target: Address; asset: Address; amount: bigint; premium: bigint };
        if (args.target.toLowerCase() !== target.toLowerCase()) fail('Aave FlashLoan target is not the test contract');
        if (args.asset.toLowerCase() !== pair.base.toLowerCase()) fail('Aave FlashLoan asset is not WETH');
        if (args.amount <= 0n || args.premium <= 0n) fail('Aave FlashLoan amount or premium is not positive');
        aaveSeen = true;
        console.log(`aave tx ${hash}: pool ${entry.pool} FlashLoan amount ${args.amount} wei, premium ${args.premium} wei`);
      }
    }
    if (!routeSeen) fail(`tx ${hash} has no RouteExecuted event from the test contract`);
    if (!aaveSeen) fail(`tx ${hash} has no Aave Pool FlashLoan event`);
    loans += 1;
  }
  const ownerWethAfter = await client.readContract({ address: pair.base, abi: erc20ForkAbi, functionName: 'balanceOf', args: [ownerAccount.address] });
  const contractWeth = await client.readContract({ address: pair.base, abi: erc20ForkAbi, functionName: 'balanceOf', args: [target] });
  const delta = ownerWethAfter - ownerWethBefore;
  if (delta <= 0n) fail(`owner WETH did not rise: before ${ownerWethBefore}, after ${ownerWethAfter}`);
  if (delta !== totalProfit) fail(`owner WETH delta ${delta} does not equal RouteExecuted profit sum ${totalProfit}`);
  if (contractWeth !== 0n) fail(`test contract kept ${contractWeth} wei WETH after the spray`);
  const stamp = dualTime(Date.now());
  console.log(
    `FORK PROOF PASS: ${loans} real Aave flash loan(s), owner WETH +${delta} wei, contract WETH 0, at ${stamp.losAngeles} (${stamp.utc})`,
  );
  stopAnvil();
}

main().catch((error: unknown) => {
  console.error(`FAILED: spray fork proof: ${error instanceof Error ? error.message.replace(/\s+/g, ' ') : String(error)}`);
  stopAnvil();
  process.exit(1);
});
