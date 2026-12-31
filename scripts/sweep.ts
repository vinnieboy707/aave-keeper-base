// PURPOSE: Operator script that runs sweep for aave-keeper-base.
/**
 * Sweeps accumulated profit from the keeper EOA to your own address.
 *
 *   npm run sweep                              show what would move (sends nothing)
 *   npm run sweep -- --to 0xbdf5...407a        same, explicit owner destination
 *   npm run sweep -- --to 0xbdf5...407a --confirm   send it
 *
 * Profit is paid in the debt asset of each liquidation, so this walks every
 * Aave reserve the pool lists and moves any non-zero balance. ETH is swept down
 * to a gas reserve (default 0.005 ETH) so the keeper can still bid and pay for
 * its own sends. `--keep 0.01` overrides it. The only allowed destination is the
 * owner wallet; any other address is refused before a transaction is built.
 *
 * No key is ever printed; the signer comes from PRIVATE_KEY.
 */
import {
  createPublicClient,
  createWalletClient,
  encodeFunctionData,
  formatEther,
  formatUnits,
  getAddress,
  http,
  parseAbi,
  parseEther,
  type Address,
  type Hex,
} from 'viem';
import { privateKeyToAccount } from 'viem/accounts';
import { oracleAbi } from '../src/abi.js';
import { ownerCallDryRun, ownerGasCeilingUsd, ownerSpendRefusal, recordScriptRefusal } from '../src/allow-paths.js';
import { chainEntry } from '../src/chains.js';
import { loadConfig } from '../src/config.js';
import { attachKeeperSigner } from '../src/signer.js';
import {
  assertSweepReceiptConfirmed,
  planSweep,
  resolveSweepDestination,
  sweepEthSendWei,
  sweepGasRefusal,
  sweepKeepRefusal,
  type TokenBalance,
} from '../src/sweep.js';

const POOL = parseAbi(['function getReservesList() view returns (address[])']);
const ERC20 = parseAbi([
  'function symbol() view returns (string)',
  'function decimals() view returns (uint8)',
  'function balanceOf(address) view returns (uint256)',
  'function transfer(address to, uint256 amount) returns (bool)',
]);

const DRY_RUN = ownerCallDryRun({ argv: process.argv, env: process.env });

function arg(name: string): string | undefined {
  const index = process.argv.indexOf(`--${name}`);
  return index === -1 ? undefined : process.argv[index + 1];
}

async function main(): Promise<void> {
  const cfg = loadConfig();
  attachKeeperSigner(cfg);
  const entry = chainEntry(cfg.chainId);
  const client = createPublicClient({ chain: entry.viemChain, transport: http(cfg.rpcUrls[0], { retryCount: 2, timeout: 30_000 }) });

  const chainId = await client.getChainId();
  if (chainId !== cfg.chainId) throw new Error(`refusing to sweep: RPC is chain ${chainId}, expected ${cfg.chainId} (${entry.name})`);

  if (cfg.privateKey === undefined) throw new Error('PRIVATE_KEY is not set, so there is no keeper wallet to sweep from');
  const account = privateKeyToAccount(cfg.privateKey);
  const owner = getAddress(account.address);

  const destinationResult = resolveSweepDestination({ raw: arg('to') ?? process.env.SWEEP_TO, keeper: owner });
  if (!destinationResult.ok) throw new Error(destinationResult.error);
  const destination = destinationResult.address;

  const keepWei = parseEther(arg('keep') ?? process.env.SWEEP_KEEP_ETH ?? '0.005');
  const keepRefusal = sweepKeepRefusal({ keepWei });
  if (keepRefusal !== undefined) throw new Error(keepRefusal);

  const reserves = (await client.readContract({
    address: cfg.poolAddress,
    abi: POOL,
    functionName: 'getReservesList',
  })) as readonly Address[];

  const tokens: TokenBalance[] = [];
  for (const address of reserves) {
    const amount = (await client.readContract({
      address,
      abi: ERC20,
      functionName: 'balanceOf',
      args: [owner],
    })) as bigint;
    if (amount === 0n) continue;

    let symbol = address.slice(0, 8);
    try {
      symbol = (await client.readContract({ address, abi: ERC20, functionName: 'symbol' })) as string;
    } catch {
      // strict: a reserve without a symbol string is still swept, labelled by its address
    }
    let decimals = 18;
    try {
      decimals = Number(await client.readContract({ address, abi: ERC20, functionName: 'decimals' }));
    } catch {
      // strict: decimals default to 18 so the balance is still swept rather than skipped
    }
    tokens.push({ address, symbol, decimals, amount });
  }

  const ethBalanceWei = await client.getBalance({ address: owner });
  const plan = planSweep({ tokens, ethBalanceWei, keepWei });

  console.log(`keeper     ${owner}`);
  console.log(`destination ${destination}`);
  console.log(`ETH        ${formatEther(ethBalanceWei)} (keeping ${formatEther(keepWei)} for gas)`);
  for (const token of plan.tokens) {
    console.log(`  ${token.symbol.padEnd(10)} ${formatUnits(token.amount, token.decimals)}`);
  }
  for (const note of plan.notes) console.log(`note: ${note}`);
  if (plan.tokens.length === 0 && plan.ethWei === 0n) return;

  // Price every transfer before anything is signed: gas comes out of the
  // excess above the reserve, never the reserve itself.
  const tokenTransfers: { token: TokenBalance; gas: bigint }[] = [];
  let totalGas = 0n;
  for (const token of plan.tokens) {
    const data = encodeFunctionData({ abi: ERC20, functionName: 'transfer', args: [destination, token.amount] });
    const gas = await client.estimateGas({ account, to: token.address, data });
    tokenTransfers.push({ token, gas });
    totalGas += gas;
  }
  let ethGas = 0n;
  if (plan.ethWei > 0n) {
    ethGas = await client.estimateGas({ account, to: destination, value: plan.ethWei });
    totalGas += ethGas;
  }
  const { maxFeePerGas, maxPriorityFeePerGas } = await client.estimateFeesPerGas();
  const gasCostWei = totalGas * maxFeePerGas;
  const refusal = sweepGasRefusal({ ethBalanceWei, keepWei, gasCostWei });
  if (refusal !== undefined) throw new Error(refusal);
  const ceilingUsd = ownerGasCeilingUsd();
  const ethUsdRaw = await client
    .readContract({ address: entry.oracle, abi: oracleAbi, functionName: 'getAssetPrice', args: [entry.weth] })
    .catch(() => {
      // strict: an unread ETH price stays undefined and ownerSpendRefusal refuses the send
      return undefined;
    });
  const ethUsd = ethUsdRaw === undefined ? undefined : Number(ethUsdRaw) / 1e8;
  const ceilingRefusal = ownerSpendRefusal({ costEth: Number(gasCostWei) / 1e18, ethUsd, ceilingUsd });
  if (ceilingRefusal !== undefined) throw new Error(ceilingRefusal);
  const ethSendWei = sweepEthSendWei({ ethBalanceWei, keepWei, gasCostWei });
  console.log(`gas        ${totalGas} gas units, up to ${formatEther(gasCostWei)} ETH`);
  console.log(`ETH to send ${formatEther(ethSendWei)}`);
  console.log(`spend cap  $${ceilingUsd.toFixed(2)} USD (OWNER_GAS_CEILING_USD)`);

  if (DRY_RUN) {
    console.log('\ndry run: nothing signed (DRY_RUN=true or --dry-run forces dry even with --confirm). Re-run with --confirm and DRY_RUN unset to send.');
    return;
  }

  const wallet = createWalletClient({ account, chain: entry.viemChain, transport: http(cfg.rpcUrls[0], { retryCount: 2, timeout: 30_000 }) });
  const hashes: { label: string; hash: Hex }[] = [];

  for (const { token, gas } of tokenTransfers) {
    const hash = await wallet.writeContract({
      address: token.address,
      abi: ERC20,
      functionName: 'transfer',
      args: [destination, token.amount],
      gas,
      maxFeePerGas,
      maxPriorityFeePerGas,
    });
    console.log(`sent ${token.symbol}: ${hash}`);
    const receipt = await client.waitForTransactionReceipt({ hash, confirmations: 1 });
    assertSweepReceiptConfirmed({ label: token.symbol, hash, status: receipt.status, blockNumber: receipt.blockNumber });
    hashes.push({ label: token.symbol, hash });
  }

  if (ethSendWei > 0n) {
    const hash = await wallet.sendTransaction({
      to: destination,
      value: ethSendWei,
      gas: ethGas,
      maxFeePerGas,
      maxPriorityFeePerGas,
    });
    console.log(`sent ETH: ${hash}`);
    const receipt = await client.waitForTransactionReceipt({ hash, confirmations: 1 });
    assertSweepReceiptConfirmed({ label: 'ETH', hash, status: receipt.status, blockNumber: receipt.blockNumber });
    hashes.push({ label: 'ETH', hash });
  }

  const leftEth = await client.getBalance({ address: owner });
  console.log(`\ndone: ${hashes.length} transfer(s) confirmed by receipt. Keeper ETH left: ${formatEther(leftEth)}`);
  console.log(`all ${hashes.length} transfer(s) listed above returned a success receipt; check the destination balance to see it arrive`);
}

main().catch((err: unknown) => {
  console.error('sweep failed:', recordScriptRefusal('sweep', err));
  process.exitCode = 1;
});
