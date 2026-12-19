/**
 * First-send rehearsal on a local Ethereum mainnet fork.
 *
 *   MAINNET_FORK_RPC_URL=https://ethereum-rpc.publicnode.com npm run rehearse:first-send
 *
 * THIS SCRIPT SENDS NOTHING ON MAINNET. It starts a local anvil fork of Ethereum
 * mainnet, runs the 40 readiness checks with the phone signer present, requires
 * READINESS: PASS 40/40 with no failed row, simulates one liquidation on the
 * live FlashLiquidator 0xeD36Fb8eb38804bf3E9685aeEc9190E36BDeC0Fa, sends that
 * call only to the local anvil fork as the impersonated operator, and prints the
 * gas cost, the gross bonus, the dollar floor (gas + $0.01) and the net after
 * gas. Any refusal exits non-zero.
 *
 * With no MAINNET_FORK_RPC_URL it prints FORK_RPC_UNSET and exits 1. That is a
 * refusal, never a pass.
 */
import { spawn, spawnSync, type ChildProcess } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  createPublicClient,
  decodeEventLog,
  encodeFunctionData,
  http,
  type Address,
  type Hex,
} from 'viem';
import { mainnet } from 'viem/chains';
import { dataProviderAbi, erc20Abi, flashLiquidatorAbi, oracleAbi, poolAbi, uniswapFactoryAbi } from '../src/abi.js';
import { pathHops } from '../src/allow-paths.js';
import { planChainPaths } from '../src/chain-paths.js';
import { chainEntry } from '../src/chains.js';
import { SWAP_PATHS } from '../src/flash.js';
import { mainnetPreflightEnv } from '../src/finish-plan.mjs';
import { loadPolicy } from '../src/policy.js';
import {
  REHEARSAL_CHAIN_ID,
  REHEARSAL_CONTRACT,
  REHEARSAL_FORK_PORT_ENV,
  REHEARSAL_OPERATOR,
  REHEARSAL_OWNER,
  runFirstSendRehearsal,
  usdToUsd8,
  type ForkIdentityInput,
  type LiquidationOutcome,
  type PreparationFacts,
  type RehearsalDeps,
  type SimulationResult,
  type StartedFork,
} from '../src/first-send-rehearsal.js';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const ENTRY = chainEntry(REHEARSAL_CHAIN_ID);
const POOL = ENTRY.pool;
const DATA_PROVIDER = ENTRY.dataProvider;
const FACTORY = ENTRY.swapFactory;
const ORACLE = ENTRY.oracle;
const WETH = ENTRY.weth;
const DEPLOY_BLOCK = 26_624_213n;
const HF_UNIT = 10n ** 18n;
const CLOSE_FACTOR_BPS = 5_000n;
const MAX_WARP_DAYS = 120;
const ZERO = '0x0000000000000000000000000000000000000000';
const TX_GAS = 3_000_000;

interface Watchlist {
  accounts: { address: Address; healthFactor: number; totalDebtUsd: number }[];
}

interface ReserveInfo {
  asset: Address;
  symbol: string;
  collateral: bigint;
  debt: bigint;
  decimals: number;
  bonus: bigint;
}

interface PreparedContext {
  localUrl: string;
  client: ForkClient;
  account: Address;
  collateral: ReserveInfo;
  debt: ReserveInfo;
  debtToCover: bigint;
  calldata: Hex;
  deadline: bigint;
}

function createForkClient(url: string) {
  return createPublicClient({ chain: mainnet, transport: http(url, { timeout: 60_000 }) });
}
type ForkClient = ReturnType<typeof createForkClient>;

function plainError(error: unknown): string {
  const text = error instanceof Error ? error.message : String(error);
  return text.split(/\r?\n/)[0] ?? text;
}

function foundryBinary(name: string): string {
  const local = join(homedir(), '.foundry', 'bin', name);
  return existsSync(local) ? local : name;
}

async function localRpc<T>(url: string, method: string, params: unknown[]): Promise<T> {
  const response = await fetch(url, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }),
  });
  if (!response.ok) throw new Error(`${method}: HTTP ${response.status} ${response.statusText}`.trim());
  const body = (await response.json()) as { result?: T; error?: { message?: string } };
  if (body.error !== undefined) throw new Error(`${method}: ${body.error.message ?? 'unknown error'}`);
  if (body.result === undefined) throw new Error(`${method}: no result`);
  return body.result;
}

let anvilProcess: ChildProcess | undefined;
let forkClient: ForkClient | undefined;
let forkLocalUrl: string | undefined;
let prepared: PreparedContext | undefined;

function stopAnvil(): void {
  if (anvilProcess !== undefined && anvilProcess.exitCode === null) anvilProcess.kill('SIGKILL');
  anvilProcess = undefined;
  forkClient = undefined;
  forkLocalUrl = undefined;
  prepared = undefined;
}

process.on('exit', stopAnvil);

async function startFork(upstreamRpcUrl: string, blockNumber: bigint | undefined): Promise<StartedFork> {
  const portRaw = process.env[REHEARSAL_FORK_PORT_ENV]?.trim() ?? '';
  const port = portRaw === '' ? 8548 : Number(portRaw);
  if (!Number.isInteger(port) || port <= 0 || port > 65535) {
    throw new Error(`${REHEARSAL_FORK_PORT_ENV} must be a port number between 1 and 65535, got ${portRaw}`);
  }
  let forkBlock: bigint;
  if (blockNumber !== undefined) {
    forkBlock = blockNumber;
  } else {
    try {
      const head = createPublicClient({ chain: mainnet, transport: http(upstreamRpcUrl, { timeout: 40_000 }) });
      forkBlock = await head.getBlockNumber();
    } catch (error) {
      throw new Error(`could not read the mainnet head block: ${plainError(error)}`);
    }
  }
  const localUrl = `http://127.0.0.1:${port}`;
  let spawnError: string | undefined;
  anvilProcess = spawn(
    foundryBinary('anvil'),
    [
      '--fork-url',
      upstreamRpcUrl,
      '--fork-block-number',
      forkBlock.toString(),
      '--chain-id',
      String(REHEARSAL_CHAIN_ID),
      '--port',
      String(port),
      '--silent',
    ],
    { stdio: 'ignore' },
  );
  anvilProcess.on('error', (error) => {
    spawnError = plainError(error);
  });

  let lastError = '';
  for (let attempt = 0; attempt < 60; attempt += 1) {
    if (spawnError !== undefined) throw new Error(`anvil did not start: ${spawnError}`);
    if (anvilProcess.exitCode !== null) throw new Error(`anvil exited with code ${anvilProcess.exitCode}`);
    let answered = false;
    let answeredChainId = 0;
    try {
      const id = await localRpc<string>(localUrl, 'eth_chainId', []);
      answered = true;
      answeredChainId = Number(BigInt(id));
    } catch (error) {
      // strict: anvil is not listening yet; the loop proves it started or fails below
      lastError = plainError(error);
    }
    if (answered) {
      if (answeredChainId !== REHEARSAL_CHAIN_ID) {
        stopAnvil();
        throw new Error(`local fork answered chain id ${answeredChainId}, expected ${REHEARSAL_CHAIN_ID}`);
      }
      forkClient = createForkClient(localUrl);
      forkLocalUrl = localUrl;
      return { localUrl, stop: stopAnvil };
    }
    await new Promise((resolveWait) => setTimeout(resolveWait, 1000));
  }
  stopAnvil();
  throw new Error(`anvil did not answer on ${localUrl} within 60 s${lastError === '' ? '' : `: ${lastError}`}`);
}

function runReadiness(localForkUrl: string): { status: number | null; output: string } {
  const env = mainnetPreflightEnv(process.env, localForkUrl);
  const result = spawnSync(process.execPath, ['--import', 'tsx', 'scripts/preflight.ts'], {
    cwd: ROOT,
    env,
    encoding: 'utf8',
    timeout: 120_000,
    maxBuffer: 16 * 1024 * 1024,
  });
  const output = `${result.stdout ?? ''}${result.stderr ?? ''}`;
  if (result.error !== undefined) {
    return { status: null, output: `${output}\npreflight could not run: ${plainError(result.error)}` };
  }
  return { status: result.status, output };
}

async function readForkIdentity(localForkUrl: string): Promise<ForkIdentityInput> {
  if (forkClient === undefined || forkLocalUrl !== localForkUrl) {
    throw new Error('the local fork client is not running');
  }
  const client = forkClient;
  const chainId = await client.getChainId();
  if (chainId !== REHEARSAL_CHAIN_ID) {
    return { chainId, blockNumber: 0n, codeBytes: 0 };
  }
  const blockNumber = await client.getBlockNumber();
  const code = await client.getCode({ address: REHEARSAL_CONTRACT });
  const codeBytes = code === undefined ? 0 : Math.max(0, (code.length - 2) / 2);
  if (codeBytes === 0) {
    return { chainId, blockNumber, codeBytes, owner: undefined, operator: undefined, paused: undefined };
  }
  const readLiquidator = client.readContract;
  const [owner, operator, paused] = await Promise.all([
    readLiquidator({ address: REHEARSAL_CONTRACT, abi: flashLiquidatorAbi, functionName: 'owner' }),
    readLiquidator({ address: REHEARSAL_CONTRACT, abi: flashLiquidatorAbi, functionName: 'operator' }),
    readLiquidator({ address: REHEARSAL_CONTRACT, abi: flashLiquidatorAbi, functionName: 'paused' }),
  ]);
  return { chainId, blockNumber, codeBytes, owner, operator, paused };
}

async function prepareFork(localForkUrl: string): Promise<PreparationFacts> {
  if (forkClient === undefined || forkLocalUrl !== localForkUrl) {
    throw new Error('the local fork client is not running');
  }
  if (ENTRY.flashLiquidator.toLowerCase() !== REHEARSAL_CONTRACT.toLowerCase()) {
    throw new Error(`the chain entry names ${ENTRY.flashLiquidator}, not ${REHEARSAL_CONTRACT}`);
  }
  const client = forkClient;
  const blockNumber = await client.getBlockNumber();
  const block = await client.getBlock({ blockNumber });
  const watched = JSON.parse(readFileSync(join(ROOT, 'data/liquidation-scout/watchlist.json'), 'utf8')) as Watchlist;
  const readLiquidator = client.readContract;

  const rows: { address: Address; health: bigint; debtUsd: number }[] = [];
  const accountFailures: string[] = [];
  for (let offset = 0; offset < watched.accounts.length; offset += 8) {
    const chunk = watched.accounts.slice(offset, offset + 8);
    await Promise.all(
      chunk.map(async (account) => {
        try {
          const data = await readLiquidator({
            address: POOL,
            abi: poolAbi,
            functionName: 'getUserAccountData',
            args: [account.address],
            blockNumber,
          });
          rows.push({ address: account.address, health: data[5], debtUsd: Number(data[1]) / 1e8 });
        } catch (error) {
          // strict: the failed account read is pushed to accountFailures and stops the rehearsal
          accountFailures.push(`${account.address}: ${plainError(error)}`);
        }
      }),
    );
  }
  if (accountFailures.length > 0) throw new Error(`watchlist read failed: ${accountFailures.join(' | ')}`);
  const below = rows.filter((row) => row.health < HF_UNIT);
  const eligible = rows
    .filter((row) => row.debtUsd > 1_000_000)
    .sort((a, b) => (a.health < b.health ? -1 : 1));
  const pick = below.length > 0 ? below.reduce((a, b) => (b.debtUsd > a.debtUsd ? b : a)) : eligible[0];
  if (pick === undefined) {
    return {
      accountFound: false,
      pathFound: false,
      pathAllowed: false,
      debtToCover: 0n,
      summary: `watchlist: ${rows.length} accounts read, none below 1.00 and none with debt over $1,000,000`,
    };
  }

  const reserves = await readLiquidator({
    address: POOL,
    abi: poolAbi,
    functionName: 'getReservesList',
    blockNumber,
  });
  const details: ReserveInfo[] = [];
  const reserveFailures: string[] = [];
  for (let offset = 0; offset < reserves.length; offset += 6) {
    const chunk = reserves.slice(offset, offset + 6);
    await Promise.all(
      chunk.map(async (asset) => {
        try {
          const [data, config, symbol] = await Promise.all([
            readLiquidator({
              address: DATA_PROVIDER,
              abi: dataProviderAbi,
              functionName: 'getUserReserveData',
              args: [asset, pick.address],
              blockNumber,
            }),
            readLiquidator({
              address: DATA_PROVIDER,
              abi: dataProviderAbi,
              functionName: 'getReserveConfigurationData',
              args: [asset],
              blockNumber,
            }),
            // strict: a symbol is a display label only; '?' keeps the reserve usable without one
            readLiquidator({ address: asset, abi: erc20Abi, functionName: 'symbol' }).catch(() => '?'),
          ]);
          details.push({
            asset,
            symbol,
            collateral: data[0],
            debt: data[1] + data[2],
            decimals: Number(config[0]),
            bonus: config[3],
          });
        } catch (error) {
          // strict: the failed reserve read is pushed to reserveFailures and stops the rehearsal
          reserveFailures.push(`${asset}: ${plainError(error)}`);
        }
      }),
    );
  }
  if (reserveFailures.length > 0) throw new Error(`reserve reads failed: ${reserveFailures.join(' | ')}`);
  const collateralReserve = details
    .filter((row) => row.collateral > 0n)
    .sort((a, b) => (b.collateral > a.collateral ? 1 : -1))[0];
  const debtReserve = details.filter((row) => row.debt > 0n).sort((a, b) => (b.debt > a.debt ? 1 : -1))[0];
  if (collateralReserve === undefined || debtReserve === undefined) {
    return {
      accountFound: false,
      pathFound: false,
      pathAllowed: false,
      debtToCover: 0n,
      summary: `account ${pick.address} has no collateral or no debt on the fork`,
    };
  }

  const reservesBySymbol = new Map<string, Address>();
  for (const row of details) if (row.symbol !== '?') reservesBySymbol.set(row.symbol, row.asset);
  const hops = new Map<string, { from: Address; to: Address; fee: number }>();
  for (const label of SWAP_PATHS) {
    const parsed = pathHops({ label: label.label, reserves: reservesBySymbol });
    if (parsed === undefined) continue;
    parsed.fees.forEach((fee, index) => {
      const from = parsed.addresses[index];
      const to = parsed.addresses[index + 1];
      if (from !== undefined && to !== undefined) hops.set(`${from}:${to}:${fee}`, { from, to, fee });
    });
  }
  const pools = new Map<string, Address | undefined>();
  await Promise.all(
    [...hops.entries()].map(async ([key, hop]) => {
      const answer = await readLiquidator({
        address: FACTORY,
        abi: uniswapFactoryAbi,
        functionName: 'getPool',
        args: [hop.from, hop.to, hop.fee],
      }).catch(() => ZERO as Address); // strict: an unreadable pool is recorded as no pool so the hop is skipped
      pools.set(key, answer === ZERO ? undefined : answer);
    }),
  );
  const built = planChainPaths({
    labels: SWAP_PATHS,
    reserves: reservesBySymbol,
    poolAt: (from, to, fee) => pools.get(`${from}:${to}:${fee}`),
  });
  const path = built.paths.find(
    (entry) =>
      entry.tokenIn.toLowerCase() === collateralReserve.asset.toLowerCase() &&
      entry.tokenOut.toLowerCase() === debtReserve.asset.toLowerCase(),
  );
  if (path === undefined) {
    return {
      accountFound: true,
      pathFound: false,
      pathAllowed: false,
      debtToCover: 0n,
      summary: `account ${pick.address}: no built path from ${collateralReserve.symbol} to ${debtReserve.symbol}`,
    };
  }
  const pathAllowed = await readLiquidator({
    address: REHEARSAL_CONTRACT,
    abi: flashLiquidatorAbi,
    functionName: 'allowedPath',
    args: [path.hash],
    blockNumber,
  });
  if (pathAllowed !== true) {
    return {
      accountFound: true,
      pathFound: true,
      pathAllowed: false,
      debtToCover: 0n,
      summary: `account ${pick.address}: path ${path.label} (${path.hash}) is not allowed by the contract`,
    };
  }

  let health = pick.health;
  let timestamp = block.timestamp;
  let days = 0;
  while (health >= HF_UNIT && days < MAX_WARP_DAYS) {
    days += 1;
    timestamp += 86_400n;
    await localRpc(localForkUrl, 'evm_setNextBlockTimestamp', [`0x${timestamp.toString(16)}`]);
    await localRpc(localForkUrl, 'evm_mine', []);
    const data = await readLiquidator({
      address: POOL,
      abi: poolAbi,
      functionName: 'getUserAccountData',
      args: [pick.address],
    });
    health = data[5];
  }
  if (health >= HF_UNIT) {
    return {
      accountFound: false,
      pathFound: true,
      pathAllowed: true,
      debtToCover: 0n,
      summary: `account ${pick.address} is still at health factor ${(Number(health) / 1e18).toFixed(6)} after ${days} day(s)`,
    };
  }
  const debtToCover = (debtReserve.debt * CLOSE_FACTOR_BPS) / 10_000n;
  if (debtToCover === 0n) {
    return {
      accountFound: true,
      pathFound: true,
      pathAllowed: true,
      debtToCover,
      summary: `account ${pick.address}: the 50% close factor leaves 0 debt to cover`,
    };
  }
  const deadline = timestamp + 600n;
  const calldata = encodeFunctionData({
    abi: flashLiquidatorAbi,
    functionName: 'liquidate',
    args: [
      {
        collateralAsset: collateralReserve.asset,
        debtAsset: debtReserve.asset,
        user: pick.address,
        debtToCover,
        swapPath: path.bytes,
        deadline,
      },
    ],
  });
  prepared = {
    localUrl: localForkUrl,
    client,
    account: pick.address,
    collateral: collateralReserve,
    debt: debtReserve,
    debtToCover,
    calldata,
    deadline,
  };
  return {
    accountFound: true,
    pathFound: true,
    pathAllowed: true,
    debtToCover,
    summary:
      `account ${pick.address} health ${(Number(health) / 1e18).toFixed(6)} after ${days} day(s) of accrual; ` +
      `collateral ${collateralReserve.symbol} ${collateralReserve.collateral} (bonus ${collateralReserve.bonus} bps); ` +
      `debt ${debtReserve.symbol} ${debtReserve.debt}; path ${path.label}; debtToCover ${debtToCover}`,
  };
}

async function simulateLiquidation(localForkUrl: string): Promise<SimulationResult> {
  if (prepared === undefined || prepared.localUrl !== localForkUrl) {
    throw new Error('the liquidation was not prepared on the local fork');
  }
  try {
    await prepared.client.call({
      account: REHEARSAL_OPERATOR,
      to: REHEARSAL_CONTRACT,
      data: prepared.calldata,
    });
    return { ok: true };
  } catch (error) {
    // strict: the revert reason is returned as the refusal and is never treated as success
    return { ok: false, error: plainError(error) };
  }
}

async function executeLiquidation(localForkUrl: string): Promise<LiquidationOutcome> {
  if (prepared === undefined || prepared.localUrl !== localForkUrl) {
    throw new Error('the liquidation was not prepared on the local fork');
  }
  const ctx = prepared;
  const client = ctx.client;
  await localRpc(localForkUrl, 'anvil_impersonateAccount', [REHEARSAL_OPERATOR]);
  await localRpc(localForkUrl, 'anvil_setBalance', [REHEARSAL_OPERATOR, `0x${(10n ** 20n).toString(16)}`]);
  const ownerBefore = await client.readContract({
    address: ctx.debt.asset,
    abi: erc20Abi,
    functionName: 'balanceOf',
    args: [REHEARSAL_OWNER],
  });
  const hash = await localRpc<Hex>(localForkUrl, 'eth_sendTransaction', [
    {
      from: REHEARSAL_OPERATOR,
      to: REHEARSAL_CONTRACT,
      data: ctx.calldata,
      gas: `0x${TX_GAS.toString(16)}`,
    },
  ]);
  const receipt = await client.waitForTransactionReceipt({ hash });
  const ownerAfter = await client.readContract({
    address: ctx.debt.asset,
    abi: erc20Abi,
    functionName: 'balanceOf',
    args: [REHEARSAL_OWNER],
  });
  const contractAfter = await client.getBalance({ address: REHEARSAL_CONTRACT });
  const gasCostWei = receipt.gasUsed * receipt.effectiveGasPrice;
  const emptyOutcome = (receiptStatus: 'success' | 'reverted', liquidated: boolean): LiquidationOutcome => ({
    receiptStatus,
    liquidated,
    profitTokenWei: 0n,
    ownerDeltaTokenWei: ownerAfter - ownerBefore,
    contractBalanceWei: contractAfter,
    profitUsd8: 0n,
    gasCostUsd8: 0n,
    bonusUsd8: 0n,
    gasUsed: receipt.gasUsed,
    effectiveGasPriceWei: receipt.effectiveGasPrice,
    gasCostWei,
  });
  if (receipt.status !== 'success') return emptyOutcome('reverted', false);

  const liquidated = receipt.logs
    .filter((entry) => entry.address.toLowerCase() === REHEARSAL_CONTRACT.toLowerCase())
    .map((entry) => {
      try {
        return decodeEventLog({ abi: flashLiquidatorAbi, eventName: 'Liquidated', data: entry.data, topics: entry.topics });
      } catch {
        // strict: a log this contract emits that is not Liquidated is not the receipt being read
        return undefined;
      }
    })
    .find((entry) => entry !== undefined);
  if (liquidated === undefined) return emptyOutcome('success', false);

  const event = liquidated.args;
  const readLiquidator = client.readContract;
  const [collateralPrice, debtPrice, ethPrice] = await Promise.all([
    readLiquidator({ address: ORACLE, abi: oracleAbi, functionName: 'getAssetPrice', args: [ctx.collateral.asset] }),
    readLiquidator({ address: ORACLE, abi: oracleAbi, functionName: 'getAssetPrice', args: [ctx.debt.asset] }),
    readLiquidator({ address: ORACLE, abi: oracleAbi, functionName: 'getAssetPrice', args: [WETH] }),
  ]);
  const collateralUsd8 = (event.collateralSeized * collateralPrice) / 10n ** BigInt(ctx.collateral.decimals);
  const coveredUsd8 = (event.debtCovered * debtPrice) / 10n ** BigInt(ctx.debt.decimals);
  const bonusUsd8 = collateralUsd8 - coveredUsd8;
  const profitUsd8 = (event.profit * debtPrice) / 10n ** BigInt(ctx.debt.decimals);
  const gasCostUsd8 = (gasCostWei * ethPrice) / 10n ** 18n;
  return {
    receiptStatus: 'success',
    liquidated: true,
    profitTokenWei: event.profit,
    ownerDeltaTokenWei: ownerAfter - ownerBefore,
    contractBalanceWei: contractAfter,
    profitUsd8,
    gasCostUsd8,
    bonusUsd8,
    gasUsed: receipt.gasUsed,
    effectiveGasPriceWei: receipt.effectiveGasPrice,
    gasCostWei,
    collateralUsd8,
    coveredUsd8,
  };
}

async function main(): Promise<void> {
  const deps: RehearsalDeps = {
    env: process.env,
    now: () => new Date(),
    log: (line) => console.log(line),
    logError: (line) => console.error(line),
    minProfitOverGasUsd8: () => usdToUsd8(loadPolicy().minProfitOverGasUsd, 'policy minProfitOverGasUsd'),
    startFork,
    runReadiness,
    readForkIdentity,
    prepareFork,
    simulateLiquidation,
    executeLiquidation,
  };
  process.exitCode = await runFirstSendRehearsal(deps);
}

main().catch((error: unknown) => {
  console.error(`REFUSED: REHEARSAL_FAILED — ${plainError(error)}`);
  process.exitCode = 1;
});
