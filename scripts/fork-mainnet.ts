/**
 * The mainnet money-path rehearsal, on a fork, against the deployed contract.
 *
 *   MAINNET_FORK_RPC_URL=https://ethereum-rpc.publicnode.com npm run fork:mainnet
 *
 * It answers one question: does a real liquidation on Ethereum mainnet, through
 * the deployed FlashLiquidator at 0xeD36Fb8eb38804bf3E9685aeEc9190E36BDeC0Fa, go
 * from the flash loan to the owner's profit in one transaction — and does the
 * send gate refuse the three bad inputs before anything is sent?
 *
 * Nothing here signs or broadcasts to the network. Anvil forks mainnet at a fixed
 * block, the money moves on that fork only, and the operator is an impersonated
 * address, not a secret: no key is read, held or printed.
 *
 * The run, in order:
 *
 *   1. Start anvil on a fork of the block, chain id 1.
 *   2. Read the live contract state, and print it with the block number.
 *   3. Re-read the watchlist at that block and pick the account: the largest debt
 *      among accounts below 1.00, else the lowest health factor with debt over
 *      $1,000,000. A failed read is FAILED, never a zero.
 *   4. Find its largest collateral and largest debt reserve, build this chain's
 *      swap paths (`chainPaths`), and require the contract to allow the one the
 *      liquidation needs.
 *   5. Advance the fork's clock until the account is liquidatable. When this ran
 *      no watchlist account was below 1.00, so the position is moved under the
 *      line by interest accrual only: no balance and no price is written.
 *   6. Send `liquidate` as the contract's own operator, then read the `Liquidated`
 *      event and the owner's balance back.
 *   7. Prove the three refusals at the send gate (`planExecution`): wrong chain,
 *      a destination not on the record, and an amount above the balance.
 *
 * Exit 0 means every assertion held. Exit 1 names the first thing that did not.
 */
import { spawn, type ChildProcess } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import {
  createPublicClient,
  decodeEventLog,
  encodeFunctionData,
  http,
  keccak256,
  toBytes,
  type Address,
  type Hex,
} from 'viem';
import { mainnet } from 'viem/chains';
import {
  dataProviderAbi,
  erc20Abi,
  flashLiquidatorAbi,
  oracleAbi,
  poolAbi,
  uniswapFactoryAbi,
} from '../src/abi.js';
import { pathHops } from '../src/allow-paths.js';
import { planChainPaths } from '../src/chain-paths.js';
import { chainEntry } from '../src/chains.js';
import { planExecution, type DeploymentRecord, type ExecutorRpc } from '../src/executor.js';
import { SWAP_PATHS } from '../src/flash.js';
import { loadPolicy } from '../src/policy.js';

const RPC_URL = process.env.MAINNET_FORK_RPC_URL?.trim() ?? '';
if (RPC_URL === '') {
  console.error('SKIPPED: MAINNET_FORK_RPC_URL is not set, so the mainnet fork rehearsal did not run.');
  console.error('Run it with: MAINNET_FORK_RPC_URL=https://ethereum-rpc.publicnode.com npm run fork:mainnet');
  process.exit(1);
}
const FORK_RPC = RPC_URL;
const PORT = Number(process.env.MAINNET_FORK_PORT ?? '8548');
const FORK = `http://127.0.0.1:${PORT}`;
const CONTRACT: Address = '0xeD36Fb8eb38804bf3E9685aeEc9190E36BDeC0Fa';
const POOL: Address = '0x87870Bca3F3fD6335C3F4ce8392D69350B4fA4E2';
const DATA_PROVIDER: Address = '0x7B4EB56E7CD4b454BA8ff71E4518426369a138a3';
const FACTORY: Address = '0x1F98431c8aD98523631AE4a59f267346ea31F984';
const BASE_POOL: Address = '0xA238Dd80C259a72e81d7e4664a9801593F98d1c5';
const EXPECTED_OWNER: Address = '0xbdf5cC5F73e81E5BE2d495f04BAc1A864372407a';
const DEPLOY_BLOCK = 26_624_213n;
const HF_UNIT = 10n ** 18n;
const CLOSE_FACTOR_BPS = 5000n;
const MAX_WARP_DAYS = 120;
const ZERO = '0x0000000000000000000000000000000000000000';

function fail(message: string): never {
  console.error(`FAILED: ${message}`);
  process.exit(1);
}

const usd = (value: bigint): string =>
  (Number(value) / 1e8).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const eth = (value: bigint): string => (Number(value) / 1e18).toFixed(9);

/** JSON-RPC straight to anvil, for the methods viem has no typed wrapper for. */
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

function foundryBinary(name: string): string {
  const local = join(homedir(), '.foundry', 'bin', name);
  return existsSync(local) ? local : name;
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
    ['--fork-url', FORK_RPC, '--fork-block-number', block.toString(), '--chain-id', '1', '--port', String(PORT), '--silent'],
    { stdio: 'ignore' },
  );
  anvilProcess.on('error', (err) => fail(`anvil did not start: ${err.message}`));
  for (let attempt = 0; attempt < 60; attempt += 1) {
    try {
      const id = await anvil<string>('eth_chainId', []);
      if (Number(BigInt(id)) === 1) return;
    } catch {
      // strict: anvil is not listening yet; the loop proves it started or fails below
    }
    await new Promise((done) => setTimeout(done, 1000));
  }
  fail(`anvil did not answer on ${FORK} within 60 s`);
}

// The watchlist, and the block to fork. The rule is Chenzo's, applied below.
const watched = JSON.parse(readFileSync('data/liquidation-scout/watchlist.json', 'utf8')) as {
  accounts: { address: Address; healthFactor: number; totalDebtUsd: number }[];
};
const forkBlockArg = process.env.MAINNET_FORK_BLOCK?.trim();
console.log('--- mainnet fork rehearsal ---');
if (forkBlockArg !== undefined && forkBlockArg !== '') {
  await startFork(BigInt(forkBlockArg));
} else {
  const head = createPublicClient({ chain: mainnet, transport: http(FORK_RPC, { timeout: 40_000 }) });
  const headBlock = await head
    .getBlockNumber()
    .catch((err: unknown) => fail(`eth_blockNumber: ${err instanceof Error ? err.message : String(err)}`));
  await startFork(headBlock);
}

const client = createPublicClient({ chain: mainnet, transport: http(FORK, { timeout: 60_000 }) });
const blockNumber = await client
  .getBlockNumber()
  .catch((err: unknown) => fail(`fork eth_blockNumber: ${err instanceof Error ? err.message : String(err)}`));
const block = await client
  .getBlock({ blockNumber })
  .catch((err: unknown) => fail(`fork eth_getBlockByNumber: ${err instanceof Error ? err.message : String(err)}`));
const chainId = await client.getChainId();
if (chainId !== 1) fail(`the fork answers chain ${chainId}, not 1`);
console.log(`fork: block ${blockNumber}, timestamp ${block.timestamp}, base fee ${block.baseFeePerGas ?? 0n} wei`);

// 1. The live contract state.
const code = await client.getCode({ address: CONTRACT });
if (code === undefined || code === '0x') fail(`no code at ${CONTRACT} on the fork`);
const readLiquidator = client.readContract;
const owner = await readLiquidator({ address: CONTRACT, abi: flashLiquidatorAbi, functionName: 'owner', blockNumber });
const operator = await readLiquidator({ address: CONTRACT, abi: flashLiquidatorAbi, functionName: 'operator', blockNumber });
const paused = await readLiquidator({ address: CONTRACT, abi: flashLiquidatorAbi, functionName: 'paused', blockNumber });
const floorBps = await readLiquidator({ address: CONTRACT, abi: flashLiquidatorAbi, functionName: 'minProfitBps', blockNumber });
const pending = await readLiquidator({ address: CONTRACT, abi: flashLiquidatorAbi, functionName: 'pending', blockNumber });
const contractBalance = await client.getBalance({ address: CONTRACT });
const vault = await readLiquidator({ address: CONTRACT, abi: flashLiquidatorAbi, functionName: 'vault', blockNumber });
const poolAddress = await readLiquidator({ address: CONTRACT, abi: flashLiquidatorAbi, functionName: 'pool', blockNumber });
const router = await readLiquidator({ address: CONTRACT, abi: flashLiquidatorAbi, functionName: 'router', blockNumber });
const oracle = await readLiquidator({ address: CONTRACT, abi: flashLiquidatorAbi, functionName: 'oracle', blockNumber });

console.log(`contract ${CONTRACT}, code ${(code.length - 2) / 2} bytes`);
console.log(`  owner        ${owner}${owner === EXPECTED_OWNER ? ' (the recorded cold owner)' : '  <-- NOT the recorded owner'}`);
console.log(`  operator     ${operator}`);
console.log(`  paused       ${paused}`);
console.log(`  minProfitBps ${floorBps}`);
console.log(`  pending      ${pending}`);
console.log(`  ETH balance  ${contractBalance} wei`);
console.log(`  vault ${vault}  pool ${poolAddress}  router ${router}  oracle ${oracle}`);

// The allowed paths: every PathAllowedChanged from the deploy block, then the
// contract's answer for every path this chain builds. A failed log read is said
// out loud; the reads below still decide.
const topic = keccak256(toBytes('PathAllowedChanged(bytes32,bool)'));
let eventAllowed = -1;
try {
  const logs = await client.getLogs({ address: CONTRACT, fromBlock: DEPLOY_BLOCK, toBlock: blockNumber });
  const last = new Map<string, boolean>();
  for (const entry of logs) {
    if (entry.topics[0] !== topic) continue;
    const key = entry.topics[1];
    if (key !== undefined) last.set(key, entry.data.endsWith('1'));
  }
  eventAllowed = [...last.values()].filter((value) => value).length;
  console.log(`  PathAllowedChanged ${DEPLOY_BLOCK}..${blockNumber}: ${logs.length} event(s), ${last.size} key(s), ${eventAllowed} allowed at the end`);
} catch (err) {
  console.log(`  PathAllowedChanged FAILED: ${err instanceof Error ? err.message : String(err)} (the path reads below still decide)`);
}

// 2. The account.
const rows: { address: Address; health: bigint; debtUsd: number }[] = [];
const readFailures: string[] = [];
const accountQueue = [...watched.accounts];
await Promise.all(
  Array.from({ length: 6 }, async () => {
    for (;;) {
      const account = accountQueue.shift();
      if (account === undefined) return;
      try {
        const data = await readLiquidator({ address: POOL, abi: poolAbi, functionName: 'getUserAccountData', args: [account.address], blockNumber });
        rows.push({ address: account.address, health: data[5], debtUsd: Number(data[1]) / 1e8 });
      } catch (err) {
        // strict: the account error is pushed to readFailures and reported in the summary
        readFailures.push(`${account.address}: ${err instanceof Error ? err.message : String(err)}`);
      }
    }
  }),
);
if (readFailures.length > 0) fail(`the watchlist could not be read in full: ${readFailures.join(' | ')}`);
const below = rows.filter((row) => row.health < HF_UNIT);
const eligible = rows.filter((row) => row.debtUsd > 1_000_000).sort((a, b) => (a.health < b.health ? -1 : 1));
const pick = below.length > 0 ? below.reduce((a, b) => (b.debtUsd > a.debtUsd ? b : a)) : eligible[0];
if (pick === undefined) fail('the watchlist has no account with debt over $1,000,000; nothing to liquidate');
console.log(
  `\naccount ${pick.address}: HF ${(Number(pick.health) / 1e18).toFixed(6)}, $${usd(BigInt(Math.round(pick.debtUsd * 1e8)))} debt`,
);
console.log(`  watchlist: ${watched.accounts.length} accounts read at block ${blockNumber}, ${below.length} below 1.00, ${readFailures.length} FAILED`);

// 3. Its reserves.
const reserves = await readLiquidator({ address: POOL, abi: poolAbi, functionName: 'getReservesList', blockNumber });
interface Reserve {
  asset: Address;
  symbol: string;
  collateral: bigint;
  debt: bigint;
  decimals: number;
  bonus: bigint;
}
const details: Reserve[] = [];
const reserveFailures: string[] = [];
const reserveQueue = [...reserves];
await Promise.all(
  Array.from({ length: 6 }, async () => {
    for (;;) {
      const asset = reserveQueue.shift();
      if (asset === undefined) return;
      try {
        const [data, config, symbol] = await Promise.all([
          readLiquidator({ address: DATA_PROVIDER, abi: dataProviderAbi, functionName: 'getUserReserveData', args: [asset, pick.address], blockNumber }),
          readLiquidator({ address: DATA_PROVIDER, abi: dataProviderAbi, functionName: 'getReserveConfigurationData', args: [asset], blockNumber }),
          // Some reserves (MKR) answer symbol() as bytes32, which the string ABI
          // cannot decode. A name is a label, not a fact the run needs: '?' is
          // printed, and the path builder simply has no label for that token.
          // strict: a symbol is a label, not a fact the run depends on; '?' is printed and the path builder has no label for that token.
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
      } catch (err) {
        // strict: the reserve error is pushed to reserveFailures and reported in the summary
        reserveFailures.push(`${asset}: ${err instanceof Error ? err.message : String(err)}`);
      }
    }
  }),
);
if (reserveFailures.length > 0) fail(`reserve reads failed: ${reserveFailures.join(' | ')}`);
const collateralReserve = details.filter((row) => row.collateral > 0n).sort((a, b) => (b.collateral > a.collateral ? 1 : -1))[0];
const debtReserve = details.filter((row) => row.debt > 0n).sort((a, b) => (b.debt > a.debt ? 1 : -1))[0];
if (collateralReserve === undefined || debtReserve === undefined) fail(`${pick.address} has no collateral or no debt`);
console.log(`  collateral ${collateralReserve.symbol} ${collateralReserve.asset} ${collateralReserve.collateral} (bonus ${collateralReserve.bonus} bps)`);
console.log(`  debt       ${debtReserve.symbol} ${debtReserve.asset} ${debtReserve.debt} (${debtReserve.decimals} decimals)`);

// 4. This chain's paths, and the contract's answer for the one the swap needs.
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
    }).catch(() => ZERO as Address); // strict: an unreadable pool is recorded as no pool, so the hop is skipped
    pools.set(key, answer === ZERO ? undefined : answer);
  }),
);
const built = planChainPaths({
  labels: SWAP_PATHS,
  reserves: reservesBySymbol,
  poolAt: (from, to, fee) => pools.get(`${from}:${to}:${fee}`),
});
for (const dropped of built.dropped) console.log(`  path not built: ${dropped.label} — ${dropped.reason}`);
const path = built.paths.find(
  (entry) =>
    entry.tokenIn.toLowerCase() === collateralReserve.asset.toLowerCase() &&
    entry.tokenOut.toLowerCase() === debtReserve.asset.toLowerCase(),
);
if (path === undefined) {
  fail(`no built path from ${collateralReserve.symbol} to ${debtReserve.symbol}; the contract could not swap this collateral`);
}
const pathAllowed = await readLiquidator({
  address: CONTRACT,
  abi: flashLiquidatorAbi,
  functionName: 'allowedPath',
  args: [path.hash],
  blockNumber,
});
if (pathAllowed !== true) fail(`the contract does not allow ${path.label} (${path.hash}); a liquidation would revert PathNotAllowed`);
let allowedBuilt = 0;
for (const entry of built.paths) {
  const yes = await readLiquidator({
    address: CONTRACT,
    abi: flashLiquidatorAbi,
    functionName: 'allowedPath',
    args: [entry.hash],
    blockNumber,
  });
  if (yes === true) allowedBuilt += 1;
}
console.log(`  path ${path.label} allowed: hash ${path.hash}`);
console.log(
  `  paths: ${built.paths.length} of the keeper's ${SWAP_PATHS.length} labels build on chain 1, ${allowedBuilt} allowed now` +
    (eventAllowed >= 0 ? `, ${eventAllowed} allowed at the newest event` : ', the event scan FAILED'),
);

// 5. The clock, not the balances: interest alone takes this position under 1.00.
let health = pick.health;
let timestamp = block.timestamp;
let days = 0;
while (health >= HF_UNIT && days < MAX_WARP_DAYS) {
  days += 1;
  timestamp += 86_400n;
  await anvil('evm_setNextBlockTimestamp', [`0x${timestamp.toString(16)}`]);
  await anvil('evm_mine', []);
  const data = await readLiquidator({ address: POOL, abi: poolAbi, functionName: 'getUserAccountData', args: [pick.address] });
  health = data[5];
}
if (health >= HF_UNIT) {
  fail(`the position is still at HF ${(Number(health) / 1e18).toFixed(6)} after ${days} day(s); there is nothing to liquidate`);
}
console.log(`\nliquidatable after ${days} day(s) of accrual: HF ${(Number(health) / 1e18).toFixed(6)} at timestamp ${timestamp}`);

// 6. The liquidation, sent as the contract's own operator on the fork.
const debtToCover = (debtReserve.debt * CLOSE_FACTOR_BPS) / 10_000n;
if (debtToCover === 0n) fail('the close factor leaves nothing to cover');
await anvil('anvil_impersonateAccount', [operator]);
await anvil('anvil_setBalance', [operator, '0x56bc75e2d63100000']);
const ownerBefore = await readLiquidator({
  address: debtReserve.asset,
  abi: erc20Abi,
  functionName: 'balanceOf',
  args: [EXPECTED_OWNER],
});
const callData = encodeFunctionData({
  abi: flashLiquidatorAbi,
  functionName: 'liquidate',
  args: [
    [
      collateralReserve.asset,
      debtReserve.asset,
      pick.address,
      debtToCover,
      path.bytes,
      timestamp + 600n,
    ],
  ],
});
console.log(`\nsending liquidate as operator ${operator}: debtToCover ${debtToCover} ${debtReserve.symbol}`);
// A raw eth_sendTransaction from the impersonated operator: anvil signs nothing,
// and no key exists on this host.
const hash = await anvil<Hex>('eth_sendTransaction', [
  { from: operator, to: CONTRACT, data: callData, gas: `0x${(3_000_000).toString(16)}` },
]).catch((err: unknown) => fail(`eth_sendTransaction: ${err instanceof Error ? err.message : String(err)}`));
const receipt = await client.waitForTransactionReceipt({ hash });
console.log(
  `  tx ${hash}  status ${receipt.status}  gas used ${receipt.gasUsed}  gas price ${receipt.effectiveGasPrice} wei`,
);
if (receipt.status !== 'success') fail(`the liquidation reverted in tx ${hash}`);

const liquidated = receipt.logs
  .filter((entry) => entry.address.toLowerCase() === CONTRACT.toLowerCase())
  .map((entry) => {
    try {
      return decodeEventLog({ abi: flashLiquidatorAbi, eventName: 'Liquidated', data: entry.data, topics: entry.topics });
    } catch {
      // strict: a log this contract emits that is not Liquidated is not the receipt being read
      return undefined;
    }
  })
  .find((entry) => entry !== undefined);
if (liquidated === undefined) fail('the transaction succeeded but emitted no Liquidated event');
const event = liquidated.args;
const ownerAfter = await readLiquidator({
  address: debtReserve.asset,
  abi: erc20Abi,
  functionName: 'balanceOf',
  args: [EXPECTED_OWNER],
});
const collateralPrice = await readLiquidator({
  address: oracle,
  abi: oracleAbi,
  functionName: 'getAssetPrice',
  args: [collateralReserve.asset],
});
const debtPrice = await readLiquidator({ address: oracle, abi: oracleAbi, functionName: 'getAssetPrice', args: [debtReserve.asset] });
const collateralUsd = (event.collateralSeized * collateralPrice) / 10n ** BigInt(collateralReserve.decimals);
const coveredUsd = (event.debtCovered * debtPrice) / 10n ** BigInt(debtReserve.decimals);
const owed = event.debtCovered + event.flashFee;
const unspent = debtToCover - event.debtCovered;
const swapReceived = owed + event.profit - unspent;
const swapReceivedUsd = (swapReceived * debtPrice) / 10n ** BigInt(debtReserve.decimals);
const bonusUsd = collateralUsd - coveredUsd;
const slippageUsd = collateralUsd - swapReceivedUsd;
const gasCost = receipt.gasUsed * receipt.effectiveGasPrice;
const profitUsd = (event.profit * debtPrice) / 10n ** BigInt(debtReserve.decimals);
const gasUsd = (gasCost * debtPrice) / 10n ** 18n;
const netProfitUsd = profitUsd - gasUsd;
const contractAfter = await client.getBalance({ address: CONTRACT });

console.log('\n--- fork result ---');
console.log('  reverted            no');
console.log(`  debt covered        ${event.debtCovered} ${debtReserve.symbol} ($${usd(coveredUsd)})`);
console.log(`  collateral seized   ${event.collateralSeized} ${collateralReserve.symbol} ($${usd(collateralUsd)})`);
console.log(`  flash fee           ${event.flashFee} ${debtReserve.symbol}`);
console.log(`  swap received       ${swapReceived} ${debtReserve.symbol} ($${usd(swapReceivedUsd)})`);
console.log(`  gross bonus         $${usd(bonusUsd)}`);
console.log(
  `  swap slippage       $${usd(slippageUsd)} (${((Number(slippageUsd) / Number(collateralUsd)) * 100).toFixed(2)}% of the seized value)`,
);
console.log(`  net profit          ${event.profit} ${debtReserve.symbol} = $${usd(profitUsd)} at ${debtReserve.symbol} $${usd(debtPrice)}`);
console.log(`  gas used            ${receipt.gasUsed} at ${receipt.effectiveGasPrice} wei = ${eth(gasCost)} ETH ($${usd(gasUsd)})`);
console.log(`  net after gas       $${usd(netProfitUsd)}`);
console.log(`  owner balance       ${ownerBefore} -> ${ownerAfter} ${debtReserve.symbol} (delta ${ownerAfter - ownerBefore})`);
console.log(`  contract balance    ${contractBalance} -> ${contractAfter} wei`);

if (event.collateralAsset.toLowerCase() !== collateralReserve.asset.toLowerCase()) fail('the event names another collateral');
if (event.debtAsset.toLowerCase() !== debtReserve.asset.toLowerCase()) fail('the event names another debt asset');
if (ownerAfter - ownerBefore !== event.profit) fail(`the owner received ${ownerAfter - ownerBefore}, the event says ${event.profit}`);
if (contractAfter !== 0n) fail('the contract kept a balance after the liquidation');
if (event.profit === 0n) fail('the liquidation paid the owner nothing');
const policy = loadPolicy();
const marginUsd8 = BigInt(Math.round(policy.minProfitOverGasUsd * 100_000_000));
if (netProfitUsd < gasUsd + marginUsd8) {
  fail(`the liquidation net after gas is below the floor: net $${usd(netProfitUsd)} < gas $${usd(gasUsd)} + margin $${usd(marginUsd8)}`);
}

// 7. The three refusals, at the send gate, none of them a send.
const gate: ExecutorRpc = {
  chainId: async () => BigInt(chainId),
  code: async (address) => (await client.getCode({ address: address as Address })) ?? '0x',
  balance: async (address) => client.getBalance({ address: address as Address }),
  gasPrice: async () => client.getGasPrice(),
  call: async (transaction) => {
    try {
      await client.call({
        account: transaction.from as Address,
        to: transaction.to as Address,
        data: transaction.data as Hex,
        value: BigInt(transaction.value),
      });
      return { ok: true, data: '0x' };
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      return { ok: false, error: message.split('\n')[0] ?? message };
    }
  },
  answeredBy: () => `anvil fork at block ${blockNumber}`,
  hosts: () => [FORK],
};
const record: DeploymentRecord = {
  chainId: 1,
  contract: CONTRACT,
  codeHash: keccak256(code),
  codeBytes: (code.length - 2) / 2,
  allowedDestinations: [operator],
  recordedAt: new Date(0).toISOString(),
  note: 'the fork rehearsal record: the deployed contract and its own operator',
};
const base = {
  deployment: record,
  token: { address: debtReserve.asset, symbol: debtReserve.symbol, decimals: debtReserve.decimals },
  amount: '1',
  usdPerToken8: debtPrice,
  maxTradeUsd: debtPrice * 10_000_000n,
  ethUsd8: debtPrice,
  recipient: operator,
  gasLimit: 100_000n,
  gasHeadroom: 2n,
};
const cases = [
  { name: 'wrong chain id', request: { ...base, deployment: { ...record, chainId: 8453, contract: BASE_POOL } } },
  { name: 'wrong destination', request: { ...base, recipient: EXPECTED_OWNER } },
  { name: 'amount above the balance', request: { ...base, amount: '1000' } },
];
console.log('\n--- refusals at the send gate ---');
for (const entry of cases) {
  const result = await planExecution(entry.request, gate);
  if (result.ok) fail(`the gate planned a transaction for: ${entry.name}`);
  console.log(`  ${entry.name.padEnd(26)} refused by ${result.code}: ${result.message}`);
}
console.log('  (the balance case ends in simulation_reverted because WETH9 reverts without a message on a transfer above the balance)');

// The lines Chenzo asked for: the operator the contract will accept, the switch,
// and what a first live attempt costs at the base fee of this block.
const chain = chainEntry(1);
const phoneOperator: Address = '0x7e0E77002DDb8482707086F9e3d97c8F9cd1350f';
const oldOperator: Address = '0xB2B33E9464c060aF8e6B95eaF77FE3954e7E13A0';
const phoneBalance = await client.getBalance({ address: phoneOperator });
const baseFee = block.baseFeePerGas ?? 0n;
const baseFeeCost = receipt.gasUsed * baseFee;
const priorityFee = receipt.effectiveGasPrice > baseFee ? receipt.effectiveGasPrice - baseFee : 0n;
console.log('\n--- for the live send ---');
console.log(`  the contract's operator: ${operator}`);
console.log(`    phone operator ${phoneOperator}: balance ${phoneBalance} wei, ${operator.toLowerCase() === phoneOperator.toLowerCase() ? 'IS the contract operator' : 'is NOT the contract operator, so a send from it reverts NotOperator'}`);
console.log(`    old operator   ${oldOperator}: ${operator.toLowerCase() === oldOperator.toLowerCase() ? 'IS the contract operator' : 'is not'}`);
console.log('  the switch: BUNDLE_SEND=true in the phone .env (src/config.ts: bool(\'BUNDLE_SEND\', false)); defaults to false.');
console.log(`  chain 1 RPC first in the list: ${chain.rpcUrl.split(',')[0]}`);
console.log(
  `  the fork tx paid ${receipt.effectiveGasPrice} wei/gas (base ${baseFee} + priority ${priorityFee}); ` +
    `${receipt.gasUsed} gas at the base fee alone = ${eth(baseFeeCost)} ETH ($${usd((baseFeeCost * debtPrice) / 10n ** 18n)}).`,
);
console.log('\nrehearsal PASSED: the full path ran on the fork and the gate refused all three bad inputs.');
stopAnvil();
