// PURPOSE: Operator script that runs rescue tokens for aave-keeper-base.
/**
 * Rescues ERC-20 balances stranded in the deployed FlashLiquidator to the cold
 * owner wallet.
 *
 *   CHAIN_ID=1 npm run rescue:tokens -- --dry-run   read, verify, price
 *   CHAIN_ID=1 npm run rescue:tokens -- --confirm   rescue every non-zero reserve
 *
 * `rescueToken(address,address,uint256)` is owner-only. This script signs only
 * with the owner key (`OWNER_KEY`, the owner keystore, then a hidden prompt) and
 * never reads `PRIVATE_KEY`, `DEPLOY_KEY` or the keeper keystore. The recipient
 * is fixed to the cold owner `0xbdf5cC5F73e81E5BE2d495f04BAc1A864372407a`; any
 * other `--to` address is refused before an estimate or a signature.
 *
 * Token discovery is the Aave pool's own `getReservesList()`. Each reserve's
 * symbol, decimals and `balanceOf(contract)` are read on chain. Only non-zero
 * balances are rescued, each for the full balance read, with pinned EIP-1559
 * fees. After every receipt, the script reads the contract and cold-owner
 * balances back: a receipt is not proof of where the tokens went.
 *
 * Native ETH is not rescued here: the current contract has no ETH sweep. The
 * plan for a future contract version is in `docs/RESCUE.md`.
 */
import {
  createPublicClient,
  createWalletClient,
  formatEther,
  formatUnits,
  getAddress,
  http,
} from 'viem';
import { privateKeyToAccount } from 'viem/accounts';
import { erc20Abi, oracleAbi, poolAbi } from '../src/abi.js';
import {
  chainRefusal,
  gasRefusal,
  keyRefusals,
  ownerCallDryRun,
  ownerGasCeilingUsd,
  ownerSpendRefusal,
  recordScriptRefusal,
} from '../src/allow-paths.js';
import { chainEntry } from '../src/chains.js';
import { readTokenSymbol, tokenSymbolBytes32Abi } from '../src/chain-paths.js';
import { loadConfig, privateKeyFromEnv } from '../src/config.js';
import { readHiddenLine } from '../src/hidden-input.js';
import {
  planRescue,
  RESCUE_ABI,
  RESCUE_OWNER,
  rescueReadbackRefusal,
  resolveRescueDestination,
} from '../src/owner-rescue.js';
import { gasCostAtMaxFee, pinnedSendFields, readBalanceLoudly, readPinnedFees } from '../src/send-fees.js';
import { resolveOwnerSigner } from '../src/signer.js';

/** `--to 0x…`, `--to=0x…`, or undefined when absent. */
function toFlag(argv: readonly string[]): string | undefined {
  for (const [index, arg] of argv.entries()) {
    if (arg.startsWith('--to=')) return arg.slice('--to='.length).trim();
    if (arg === '--to') return argv[index + 1]?.trim();
  }
  return undefined;
}

async function main(): Promise<void> {
  const cfg = loadConfig({ requireOperatorKey: false });
  if (cfg.flashLiquidator === undefined) {
    throw new Error('FLASH_LIQUIDATOR is not set and the chain entry names no contract. Nothing was signed.');
  }
  const contract = cfg.flashLiquidator;
  const entry = chainEntry(cfg.chainId);
  const dryRun = ownerCallDryRun({ argv: process.argv, env: process.env });

  const destination = resolveRescueDestination({ raw: toFlag(process.argv) });
  if (!destination.ok) throw new Error(destination.error);

  const rpcUrl = cfg.rpcUrls[0];
  if (rpcUrl === undefined) throw new Error('no RPC endpoint is configured');
  const transport = http(rpcUrl, { retryCount: 2, timeout: 30_000 });
  const client = createPublicClient({ chain: entry.viemChain, transport });

  // 1. Chain, address, owner role and the locked destination.
  const chainId = await client.getChainId();
  const wrongChain = chainRefusal({ rpcChainId: chainId, wantedChainId: cfg.chainId, wantedName: entry.name });
  if (wrongChain !== undefined) throw new Error(wrongChain);

  const code = await client.getCode({ address: contract });
  if (code === undefined || code === '0x') {
    throw new Error(`refusing to sign: no contract code at ${contract} on ${entry.name}. Nothing was signed.`);
  }
  const onChainOwner = await client.readContract({ address: contract, abi: RESCUE_ABI, functionName: 'owner' });

  // 2. The owner key, from the owner sources only.
  let ownerSigner = resolveOwnerSigner();
  let source = ownerSigner?.source === 'OWNER_KEYSTORE' ? 'the keystore' : 'OWNER_KEY';
  if (ownerSigner === undefined) {
    const typed = await readHiddenLine('Owner private key (input hidden, enter to submit): ');
    const privateKey = privateKeyFromEnv(typed, 'OWNER_KEY');
    if (privateKey === undefined) throw new Error('the typed key is empty. Nothing was signed.');
    ownerSigner = { source: 'OWNER_KEY', address: privateKeyToAccount(privateKey).address, privateKey };
    source = 'the hidden prompt';
  }

  const account = privateKeyToAccount(ownerSigner.privateKey);
  const keyProblems = keyRefusals({
    signer: account.address,
    onChainOwner,
    configuredOwner: cfg.ownerAddress,
    source,
    action: 'rescueToken',
  });
  if (keyProblems.length > 0) throw new Error(`${keyProblems.join(' ')} Nothing was signed.`);

  console.log('--- rescue tokens to the cold owner ---');
  console.log('chain        :', `${cfg.chainId} (${entry.name})`);
  console.log('contract     :', contract, `(${(code.length - 2) / 2} bytes)`);
  console.log('owner        :', onChainOwner);
  console.log('recipient    :', destination.address, '(locked cold owner)');
  console.log('signer       :', account.address, `(from ${source})`);
  console.log('key source   :', `${source} — no operator key is read by this step`);

  // 3. Discover every reserve and read the contract's actual balance.
  const reserves = await client.readContract({
    address: entry.pool,
    abi: poolAbi,
    functionName: 'getReservesList',
  });
  const balances = [];
  for (const rawToken of reserves) {
    const token = getAddress(rawToken.toLowerCase());
    const tokenCode = await client.getCode({ address: token });
    if (tokenCode === undefined || tokenCode === '0x') {
      throw new Error(`refusing to rescue: pool reserve ${token} has no code on ${entry.name}. Nothing was signed.`);
    }
    const symbol = await readTokenSymbol({
      string: () => client.readContract({ address: token, abi: erc20Abi, functionName: 'symbol' }),
      bytes32: () =>
        client.readContract({ address: token, abi: tokenSymbolBytes32Abi, functionName: 'symbol' }),
    });
    const decimals = await client.readContract({ address: token, abi: erc20Abi, functionName: 'decimals' });
    const amount = await client.readContract({
      address: token,
      abi: erc20Abi,
      functionName: 'balanceOf',
      args: [contract],
    });
    balances.push({ token, symbol, decimals, amount });
  }

  const plan = planRescue({ balances });
  console.log('reserves     :', reserves.length, `on ${entry.name}, ${plan.calls.length} with a non-zero balance`);
  for (const token of plan.skipped) console.log(`  zero       ${token.symbol} ${token.token}`);
  for (const call of plan.calls) {
    console.log(`  rescue     ${call.symbol.padEnd(10)} ${formatUnits(call.amount, call.decimals)} (${call.amount} units) -> ${call.to}`);
  }
  if (plan.calls.length === 0) {
    console.log('\nnothing to rescue: every reserve balance is zero.');
    return;
  }

  // 4. Price every call before signing anything.
  const priced = [];
  let totalGas = 0n;
  for (const call of plan.calls) {
    const gas = await client.estimateGas({ account, to: contract, data: call.data });
    priced.push({ ...call, gas });
    totalGas += gas;
  }
  const fees = await readPinnedFees({ context: 'owner rescue', estimate: () => client.estimateFeesPerGas() });
  const { maxFeePerGas, maxPriorityFeePerGas } = pinnedSendFields(fees);
  const cost = gasCostAtMaxFee({ gas: totalGas, fees });
  const balance = await readBalanceLoudly({
    context: 'owner rescue signer',
    read: () => client.getBalance({ address: account.address }),
  });
  console.log('gas estimate :', `${totalGas} gas at ${Number(maxFeePerGas) / 1e9} gwei max (tip ${Number(maxPriorityFeePerGas) / 1e9} gwei)`);
  console.log('cost         :', `${formatEther(cost)} ETH`);
  console.log('owner balance:', `${formatEther(balance)} ETH`);

  const ceilingUsd = ownerGasCeilingUsd();
  const ethUsdRaw = await client
    .readContract({ address: entry.oracle, abi: oracleAbi, functionName: 'getAssetPrice', args: [entry.weth] })
    .catch(() => {
      // strict: an unread ETH price stays undefined and ownerSpendRefusal refuses the send
      return undefined;
    });
  const ethUsd = ethUsdRaw === undefined ? undefined : Number(ethUsdRaw) / 1e8;
  console.log('spend cap    :', `$${ceilingUsd.toFixed(2)} USD (OWNER_GAS_CEILING_USD)`);
  const ceilingRefusal = ownerSpendRefusal({ costEth: Number(cost) / 1e18, ethUsd, ceilingUsd });
  if (ceilingRefusal !== undefined) throw new Error(ceilingRefusal);

  const short = gasRefusal({ balanceWei: balance, costWei: cost, chainName: entry.name });
  if (short !== undefined) throw new Error(`${short} Nothing was signed.`);

  if (dryRun) {
    console.log('\ndry run: nothing signed (DRY_RUN=true or --dry-run forces dry even with --confirm). Re-run with --confirm and DRY_RUN unset to rescue.');
    return;
  }

  const wallet = createWalletClient({ account, chain: entry.viemChain, transport });
  for (const call of priced) {
    const ownerBefore = await client.readContract({
      address: call.token,
      abi: erc20Abi,
      functionName: 'balanceOf',
      args: [RESCUE_OWNER],
    });
    const hash = await wallet.sendTransaction({
      to: contract,
      data: call.data,
      gas: call.gas,
      maxFeePerGas,
      maxPriorityFeePerGas,
    });
    const receipt = await client.waitForTransactionReceipt({ hash });
    if (receipt.status !== 'success') {
      throw new Error(`rescueToken for ${call.symbol} reverted (${hash}) in block ${receipt.blockNumber}`);
    }
    console.log(`sent ${call.symbol}: ${hash} in block ${receipt.blockNumber}, ${call.amount} units to ${RESCUE_OWNER}`);

    const contractAfter = await client.readContract({
      address: call.token,
      abi: erc20Abi,
      functionName: 'balanceOf',
      args: [contract],
    });
    const ownerAfter = await client.readContract({
      address: call.token,
      abi: erc20Abi,
      functionName: 'balanceOf',
      args: [RESCUE_OWNER],
    });
    const verdict = rescueReadbackRefusal({
      label: call.symbol,
      contractBalanceAfter: contractAfter,
      ownerBalanceBefore: ownerBefore,
      ownerBalanceAfter: ownerAfter,
      amount: call.amount,
    });
    if (verdict !== undefined) throw new Error(verdict);
    console.log(`readback ${call.symbol}: contract ${contractAfter}, cold owner +${ownerAfter - ownerBefore}`);
  }
}

main().catch((err: unknown) => {
  console.error('rescue-tokens failed:', recordScriptRefusal('rescue-tokens', err));
  process.exitCode = 1;
});
