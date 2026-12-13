/**
 * Allows every swap path the keeper can build on the deployed FlashLiquidator,
 * on Base or on Ethereum mainnet.
 *
 *   CHAIN_ID=1 npm run allow:paths -- --dry-run   read, verify and price
 *   CHAIN_ID=1 npm run allow:paths                allow every pending path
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
import type { Address, Hex } from 'viem';
import { privateKeyToAccount } from 'viem/accounts';
import { erc20Abi, oracleAbi, poolAbi, uniswapFactoryAbi } from '../src/abi.js';
import {
  chainRefusal,
  gasRefusal,
  keyRefusals,
  pathHops,
  planPaths,
  readBackRefusal,
  reserveRefusal,
  type PlanRow,
} from '../src/allow-paths.js';
import { chainEntry } from '../src/chains.js';
import { loadConfig, privateKeyFromEnv } from '../src/config.js';
import { SWAP_PATHS, encodePath, pathHash } from '../src/flash.js';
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

const DRY_RUN = process.argv.includes('--dry-run');

/** Reads one secret line without echo. */
async function promptHidden(label: string): Promise<string> {
  const stdin = process.stdin;
  if (stdin.isTTY !== true) {
    throw new Error(
      'no owner key is available: OWNER_KEY is not set, and there is no terminal for a hidden prompt. ' +
        'An owner-only step never uses PRIVATE_KEY or DEPLOY_KEY, so those are not read. ' +
        'Type the key at the hidden prompt, or set OWNER_KEY. Nothing was signed.',
    );
  }
  process.stderr.write(label);
  stdin.setRawMode(true);
  stdin.resume();
  stdin.setEncoding('utf8');

  let value = '';
  await new Promise<void>((resolve, reject) => {
    const finish = (): void => {
      stdin.setRawMode(false);
      stdin.pause();
      stdin.off('data', onData);
      process.stderr.write('\n');
    };
    const onData = (chunk: string): void => {
      for (const char of chunk) {
        if (char === '\r' || char === '\n') {
          finish();
          resolve();
          return;
        }
        if (char === '\u0003') {
          finish();
          reject(new Error('cancelled at the key prompt. Nothing was signed.'));
          return;
        }
        if (char === '\u007f' || char === '\b') {
          value = value.slice(0, -1);
          continue;
        }
        value += char;
      }
    };
    stdin.on('data', onData);
  });

  if (value.trim() === '') throw new Error('no key typed at the prompt. Nothing was signed.');
  return value;
}

async function main(): Promise<void> {
  const cfg = loadConfig();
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

  // 2. Build this chain's path list from its own reserves.
  const reserves: readonly Address[] = await client.readContract({
    address: entry.pool,
    abi: poolAbi,
    functionName: 'getReservesList',
  });

  const bySymbol = new Map<string, Address>();
  const failedReserves: string[] = [];
  for (const address of reserves) {
    const tokenCode = await client.getCode({ address });
    // strict: a reserve that answers no symbol is reported by reserveRefusal below, not hidden
    const symbol = await client
      .readContract({ address, abi: erc20Abi, functionName: 'symbol' })
      .catch(() => undefined);
    // strict: a reserve that answers no decimals is reported by reserveRefusal below, not hidden
    const decimals = await client
      .readContract({ address, abi: erc20Abi, functionName: 'decimals' })
      .catch(() => undefined);
    const refusal = reserveRefusal({ symbol: symbol ?? address, address, code: tokenCode, decimals });
    if (refusal !== undefined) {
      failedReserves.push(refusal);
      continue;
    }
    if (symbol !== undefined) bySymbol.set(symbol, address);
  }

  // Every hop any path needs, read from the factory once.
  const poolByHop = new Map<string, Address>();
  const wanted = new Set<string>();
  for (const basePath of SWAP_PATHS) {
    const hops = pathHops({ label: basePath.label, reserves: bySymbol });
    if (hops === undefined) continue;
    for (let index = 0; index < hops.fees.length; index += 1) {
      const from = hops.addresses[index];
      const to = hops.addresses[index + 1];
      const fee = hops.fees[index];
      if (from !== undefined && to !== undefined && fee !== undefined) wanted.add(`${from}:${to}:${fee}`);
    }
  }
  for (const key of wanted) {
    const [from, to, fee] = key.split(':');
    if (from === undefined || to === undefined || fee === undefined) continue;
    // strict: a failed getPool is a hop with no pool, and planPaths drops the path with that reason
    const pool = await client
      .readContract({
        address: entry.swapFactory,
        abi: uniswapFactoryAbi,
        functionName: 'getPool',
        args: [from as Address, to as Address, Number(fee)],
      })
      // strict: a hop with no pool is reported by planPaths, which drops the path with that reason
      .catch(() => undefined);
    if (pool !== undefined) poolByHop.set(key, pool);
  }

  const rows = planPaths({
    basePaths: SWAP_PATHS,
    reserves: bySymbol,
    poolAt: (from, to, fee) => poolByHop.get(`${from}:${to}:${fee}`),
  });

  const planned = rows.flatMap((row: PlanRow) => (row.status === 'ok' ? [row.path] : []));
  const encoded = planned.map((path) => {
    const bytes = encodePath(path.addresses, path.fees);
    const hash = pathHash(bytes);
    return { label: path.label, bytes, hash };
  });

  console.log('paths       :', `${planned.length} valid on ${entry.name}, ${SWAP_PATHS.length - planned.length} dropped`);
  for (const row of rows) {
    if (row.status === 'ok') console.log(`  path     ${row.path.label}`);
    else console.log(`  dropped  ${row.label} — ${row.reason}`);
  }
  for (const failure of failedReserves) console.log(`  FAILED   ${failure}`);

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

  // 4. The owner key: OWNER_KEY, the owner keystore, then a hidden prompt.
  //    There is no operator fallback, by design and by test.
  let owner = resolveOwnerSigner();
  let source = owner?.source === 'OWNER_KEYSTORE' ? 'the keystore' : 'OWNER_KEY';
  if (owner === undefined) {
    const typed = await promptHidden('Owner private key (input hidden, enter to submit): ');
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

  const balance = await client.getBalance({ address: account.address });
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
    const { maxFeePerGas, maxPriorityFeePerGas } = await client.estimateFeesPerGas();
    const cost = totalGas * maxFeePerGas;

    // The dollar figure comes from this chain's own oracle, never a fixed rate.
    // strict: a failed price read prints "ETH price FAILED" instead of a dollar figure
    const ethUsd = await client
      .readContract({ address: entry.oracle, abi: oracleAbi, functionName: 'getAssetPrice', args: [entry.weth] })
      .catch(() => undefined);
    const usd = ethUsd === undefined ? undefined : (Number(cost) / 1e18) * (Number(ethUsd) / 1e8);

    console.log(`\ngas estimate: ${pending.length} tx, ${totalGas} gas total (${gasEstimates[0]} for the first)`);
    console.log('max fee     :', `${Number(maxFeePerGas) / 1e9} gwei (tip ${Number(maxPriorityFeePerGas) / 1e9} gwei)`);
    console.log('cost        :', `${formatEther(cost)} ETH at the max fee${usd === undefined ? ' (ETH price FAILED)' : ` ≈ ${usd.toFixed(2)} USD`}`);

    const short = gasRefusal({ balanceWei: balance, costWei: cost, chainName: entry.name });
    if (short !== undefined) throw new Error(`${short} Nothing was signed.`);

    if (DRY_RUN) {
      console.log('\ndry run: nothing signed. Drop --dry-run to send.');
    } else {
      const wallet = createWalletClient({ account, chain: entry.viemChain, transport });
      for (const [index, path] of pending.entries()) {
        const hash = await wallet.writeContract({
          address: contract,
          abi: ALLOWLIST_ABI,
          functionName: 'setPathAllowed',
          args: [path.bytes, true],
          gas: gasEstimates[index] ?? undefined,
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
  console.error('allow-paths failed:', err instanceof Error ? err.message : String(err));
  process.exitCode = 1;
});
