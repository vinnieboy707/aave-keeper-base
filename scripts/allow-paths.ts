// PURPOSE: Operator script that runs allow paths for aave-keeper-base.
/**
 * Allows every swap path the keeper can build on the deployed FlashLiquidator,
 * on Base or on Ethereum mainnet.
 *
 *   CHAIN_ID=1 npm run allow:paths -- --check     read-only: exit 1 when any path is missing
 *   CHAIN_ID=1 npm run allow:paths -- --dry-run   read, verify and price
 *   CHAIN_ID=1 npm run allow:paths -- --confirm   allow every pending path
 *
 * The contract enforces a per-path allowlist: `setPathAllowed(bytes path, bool)`
 * is owner-only and keyed by `keccak256(path)`, so a swap reverts with
 * `PathNotAllowed` until the exact packed path has been allowed.
 *
 * The list is the keeper's own `SWAP_PATHS`. On Base those bytes are used as
 * they are. On chain 1 a path is rebuilt from the pool's own reserve list: the
 * label names the symbols, the chain read names the addresses, and a symbol with
 * no mainnet reserve drops the path with its reason. No address is copied from a
 * document or from memory.
 *
 * Fail-closed. Nothing is signed unless the RPC answers as `CHAIN_ID`, the
 * contract has code, the key is the contract owner (and agrees with
 * `OWNER_ADDRESS` when set), and the owner can pay the estimated gas of every
 * pending send. Every path is read back after the sends, and a refused path is a
 * failure.
 *
 * The key is never printed, and it is only ever the owner's. It comes from
 * `OWNER_KEY`, then the owner keystore (`OWNER_KEYSTORE_FILE` plus its
 * password), then a hidden prompt on the terminal. `PRIVATE_KEY`, `DEPLOY_KEY`
 * and the keeper keystore are never read here: `setPathAllowed` is owner-only, so
 * an operator key cannot do this job and must not be tried.
 */
import {
  createPublicClient,
  createWalletClient,
  encodeFunctionData,
  formatEther,
  http,
  parseAbi,
} from 'viem';
import type { Hex } from 'viem';
import { privateKeyToAccount } from 'viem/accounts';
import { poolAbi, erc20Abi, oracleAbi, uniswapFactoryAbi } from '../src/abi.js';
import {
  chainRefusal,
  gasRefusal,
  keyRefusals,
  ownerCallDryRun,
  ownerGasCeilingUsd,
  ownerSpendRefusal,
  pathFailuresRefusal,
  readBackRefusal,
  recordScriptRefusal,
} from '../src/allow-paths.js';
import { chainEntry } from '../src/chains.js';
import { loadConfig, privateKeyFromEnv } from '../src/config.js';
import { readHiddenLine } from '../src/hidden-input.js';
import { SWAP_PATHS } from '../src/flash.js';
import { readPoolLiquidity } from '../src/pool-liquidity.js';
import { readChainPaths, readTokenSymbol, tokenSymbolBytes32Abi } from '../src/chain-paths.js';
import { gasCostAtMaxFee, pinnedSendFields, readBalanceLoudly, readPinnedFees } from '../src/send-fees.js';
import { resolveOwnerSigner } from '../src/signer.js';

/**
 * Only the calls this step needs. Kept out of `src/abi.ts` on purpose: that file
 * is the keeper's custody surface, and owner tooling must not widen what the
 * keeper can encode.
 */
const ALLOWLIST_ABI = parseAbi([
  'function setPathAllowed(bytes path, bool allowed)',
  'function allowedPath(bytes32 pathHash) view returns (bool)',
  'function owner() view returns (address)',
]);

const CHECK_ONLY = process.argv.includes('--check');

async function main(): Promise<void> {
  const cfg = loadConfig({ requireOperatorKey: false });
  const DRY_RUN = ownerCallDryRun({ argv: process.argv, env: process.env });
  if (cfg.flashLiquidator === undefined) {
    throw new Error(
      'FLASH_LIQUIDATOR is not set and the chain entry names no contract. Nothing was signed.',
    );
  }
  const contract = cfg.flashLiquidator;
  const entry = chainEntry(cfg.chainId);

  const rpcUrl = cfg.rpcUrls[0];
  if (rpcUrl === undefined) throw new Error('no RPC endpoint is configured');
  const transport = http(rpcUrl, { retryCount: 2, timeout: 30_000 });
  const client = createPublicClient({ chain: entry.viemChain, transport });

  // 1. The chain, the address and the owner, in the cheapest order.
  const chainId = await client.getChainId();
  const wrongChain = chainRefusal({ rpcChainId: chainId, wantedChainId: cfg.chainId, wantedName: entry.name });
  if (wrongChain !== undefined) throw new Error(wrongChain);

  const code = await client.getCode({ address: contract });
  if (code === undefined || code === '0x') {
    throw new Error(`refusing to sign: no contract code at ${contract} on ${entry.name}. Nothing was signed.`);
  }

  const onChainOwner = await client.readContract({
    address: contract,
    abi: ALLOWLIST_ABI,
    functionName: 'owner',
  });

  console.log('--- allow every swap path ---');
  console.log('rpc host    :', URL.canParse(rpcUrl) ? new URL(rpcUrl).host : rpcUrl);
  console.log('chain       :', `${cfg.chainId} (${entry.name})`);
  console.log('contract    :', contract, `(${(code.length - 2) / 2} bytes)`, `from ${cfg.flashLiquidatorSource ?? 'the environment'}`);
  console.log('owner       :', onChainOwner);

  // 2. Build this chain's path list from its own reserves, through the same
  //    builder the keeper uses, so the two can never disagree.
  const built = await readChainPaths({
    labels: SWAP_PATHS.map((path) => ({ label: path.label })),
    reads: {
      reservesList: () =>
        client.readContract({ address: entry.pool, abi: poolAbi, functionName: 'getReservesList' }),
      getCode: (address) => client.getCode({ address }),
      symbolOf: (address) =>
        readTokenSymbol({
          string: () => client.readContract({ address, abi: erc20Abi, functionName: 'symbol' }),
          bytes32: () =>
            client.readContract({ address, abi: tokenSymbolBytes32Abi, functionName: 'symbol' }),
        }),
      decimalsOf: (address) =>
        client.readContract({ address, abi: erc20Abi, functionName: 'decimals' }),
      getPool: async (from, to, fee) => {
        const pool = await client.readContract({
          address: entry.swapFactory,
          abi: uniswapFactoryAbi,
          functionName: 'getPool',
          args: [from, to, fee],
        });
        return /^0x0+$/.test(pool) ? undefined : pool;
      },
      // Pre-plan zero-liquidity guard: a zero-liquidity pool is dropped with the
      // pool and block named, so the owner step never allows an empty pool.
      liquidityOf: async (pool) => {
        const block = await client.getBlockNumber();
        const read = await readPoolLiquidity({
          client,
          pool,
          blockNumber: block,
        });
        return read.ok ? { liquidity: read.liquidity, block } : { failed: read.reason, block };
      },
    },
  });

  const encoded = built.plan.paths;
  console.log(
    'paths       :',
    `${encoded.length} valid on ${entry.name}, ${built.plan.dropped.length} dropped`,
  );
  for (const row of built.plan.rows) {
    if (row.status === 'ok') console.log(`  path     ${row.path.label}`);
    else console.log(`  dropped  ${row.label} — ${row.reason}`);
  }
  for (const failure of built.failures) console.log(`  FAILED   ${failure.symbol} — ${failure.reason}`);

  // A failed path check is fatal, before any key read or send. Every failure is
  // printed above with its path token and reason, and the exit code is 1.
  const failureRefusal = pathFailuresRefusal(built.failures);
  if (failureRefusal !== undefined) throw new Error(failureRefusal);

  // 3. What is already allowed? Nothing is sent for a path that is on.
  const pending: { label: string; bytes: Hex; hash: Hex }[] = [];
  for (const path of encoded) {
    const allowed = await client.readContract({
      address: contract,
      abi: ALLOWLIST_ABI,
      functionName: 'allowedPath',
      args: [path.hash],
    });
    if (!allowed) pending.push(path);
  }
  const allowedNow = encoded.length - pending.length;
  console.log(`\nallowlist now: ${allowedNow} allowed, ${pending.length} pending`);
  for (const path of pending) console.log(`  pending  ${path.label}`);

  // Read-only check: no owner key is read and nothing is signed. The exit code
  // is the verdict; a single missing path fails the check.
  if (CHECK_ONLY) {
    console.log('\ncheck only: no key read, nothing signed.');
    console.log(`on-chain readback: ${allowedNow}/${encoded.length} paths allowed`);
    const verdict = readBackRefusal({ allowed: allowedNow, total: encoded.length });
    if (verdict !== undefined) throw new Error(verdict);
    return;
  }

  // 4. The owner key: OWNER_KEY, the owner keystore, then a hidden prompt.
  //    There is no operator fallback, by design and by test.
  let owner = resolveOwnerSigner();
  let source = owner?.source === 'OWNER_KEYSTORE' ? 'the keystore' : 'OWNER_KEY';
  if (owner === undefined) {
    const typed = await readHiddenLine('Owner private key (input hidden, enter to submit): ');
    const privateKey = privateKeyFromEnv(typed, 'OWNER_KEY');
    if (privateKey === undefined) throw new Error('the typed key is empty. Nothing was signed.');
    owner = {
      source: 'OWNER_KEY',
      address: privateKeyToAccount(privateKey).address,
      privateKey,
    };
    source = 'the hidden prompt';
  }

  const account = privateKeyToAccount(owner.privateKey);
  const refusals = keyRefusals({
    signer: account.address,
    onChainOwner,
    configuredOwner: cfg.ownerAddress,
    source,
  });
  if (refusals.length > 0) throw new Error(`${refusals.join(' ')} Nothing was signed.`);

  const balance = await readBalanceLoudly({
    context: 'owner allowlist signer',
    read: () => client.getBalance({ address: account.address }),
  });
  console.log('\nsigner      :', account.address, `(from ${source})`);
  console.log('key source  :', `${source} — no operator key is read by this step`);
  console.log('owner match : yes', cfg.ownerAddress === undefined ? '(contract owner)' : '(contract owner and OWNER_ADDRESS)');
  console.log('balance     :', `${formatEther(balance)} ETH`);

  if (pending.length === 0) {
    console.log('\nno transaction needed: every path is already allowed.');
  } else {
    // 5. Price the work before signing anything.
    const calldata = pending.map((path) =>
      encodeFunctionData({ abi: ALLOWLIST_ABI, functionName: 'setPathAllowed', args: [path.bytes, true] }),
    );
    const gasEstimates: bigint[] = [];
    for (const data of calldata) {
      gasEstimates.push(await client.estimateGas({ account, to: contract, data }));
    }
    const totalGas = gasEstimates.reduce((sum, value) => sum + value, 0n);
    const fees = await readPinnedFees({ context: 'owner allowlist', estimate: () => client.estimateFeesPerGas() });
    const { maxFeePerGas, maxPriorityFeePerGas } = pinnedSendFields(fees);
    const cost = gasCostAtMaxFee({ gas: totalGas, fees });

    // The dollar figure comes from this chain's own oracle, never a fixed rate.
    const ethUsd = await client
      .readContract({ address: entry.oracle, abi: oracleAbi, functionName: 'getAssetPrice', args: [entry.weth] })
      // strict: an unread oracle price is printed as ETH price FAILED and ownerSpendRefusal refuses the send
      .catch(() => undefined);
    const usd = ethUsd === undefined ? undefined : (Number(cost) / 1e18) * (Number(ethUsd) / 1e8);

    console.log(`\ngas estimate: ${pending.length} tx, ${totalGas} gas total (${gasEstimates[0]} for the first)`);
    console.log('max fee     :', `${Number(maxFeePerGas) / 1e9} gwei (tip ${Number(maxPriorityFeePerGas) / 1e9} gwei)`);
    console.log('cost        :', `${formatEther(cost)} ETH at the max fee${usd === undefined ? ' (ETH price FAILED)' : ` ≈ ${usd.toFixed(2)} USD`}`);

    const ceilingUsd = ownerGasCeilingUsd();
    console.log('spend cap   :', `$${ceilingUsd.toFixed(2)} USD (OWNER_GAS_CEILING_USD)`);
    const ceilingRefusal = ownerSpendRefusal({ costEth: Number(cost) / 1e18, ethUsd: usd, ceilingUsd });
    if (ceilingRefusal !== undefined) throw new Error(ceilingRefusal);

    const short = gasRefusal({ balanceWei: balance, costWei: cost, chainName: entry.name });
    if (short !== undefined) throw new Error(`${short} Nothing was signed.`);

    if (DRY_RUN) {
      console.log('\ndry run: nothing signed. Re-run with --confirm to send.');
    } else {
      const wallet = createWalletClient({ account, chain: entry.viemChain, transport });
      for (const [index, path] of pending.entries()) {
        const hash = await wallet.writeContract({
          address: contract,
          abi: ALLOWLIST_ABI,
          functionName: 'setPathAllowed',
          args: [path.bytes, true],
          gas: gasEstimates[index] ?? undefined,
          ...pinnedSendFields(fees),
        });
        const receipt = await client.waitForTransactionReceipt({ hash });
        if (receipt.status !== 'success') throw new Error(`setPathAllowed reverted for ${path.label} (${hash})`);
        console.log(`sent ${index + 1}/${pending.length} ${path.label}: ${hash}`);
      }
    }
  }

  // 6. Read every path back from the contract. The chain decides, not the receipt.
  console.log('\nreadback (allowedPath(keccak256(path))):');
  let allowed = 0;
  for (const path of encoded) {
    const state = await client.readContract({
      address: contract,
      abi: ALLOWLIST_ABI,
      functionName: 'allowedPath',
      args: [path.hash],
    });
    if (state) allowed += 1;
    console.log(`  ${state ? 'ALLOWED ' : 'REFUSED '} ${path.label}`);
  }
  console.log(`\n${allowed}/${encoded.length} paths ALLOWED`);
  const verdict = readBackRefusal({ allowed, total: encoded.length });
  if (verdict !== undefined) throw new Error(verdict);
}

main().catch((err: unknown) => {
  console.error('allow-paths failed:', recordScriptRefusal('allow-paths', err));
  process.exitCode = 1;
});
