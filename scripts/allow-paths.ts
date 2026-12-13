/**
 * Allows every swap path the keeper can build on the deployed FlashLiquidator.
 *
 *   npm run allow:paths -- --dry-run   read the allowlist and price the sends
 *   npm run allow:paths                allow every pending path, then read back
 *
 * The contract enforces a per-path allowlist: `setPathAllowed(bytes path, bool)`
 * is owner-only and keyed by `keccak256(path)`, so a swap reverts with
 * `PathNotAllowed` until the exact packed path has been allowed. The router is
 * already an allowed swap target from the constructor, so only paths need this
 * step.
 *
 * The list is not copied here: it is `SWAP_PATHS` from `src/flash.ts`, the same
 * sixteen paths `PathAllowlist` reads at startup. A path added to the keeper is
 * therefore allowed by this script with no second list to keep in step.
 *
 * Fail-closed. Nothing is signed unless the RPC is Base (8453), the contract has
 * code, the key is the contract owner and matches `OWNER_ADDRESS` when it is
 * set, and the owner can pay the estimated gas. Paths already allowed are
 * skipped, and every path is read back after the sends.
 *
 * The key is never printed. It comes from `DEPLOY_KEY` (or the owner keystore:
 * `DEPLOY_KEYSTORE_FILE` plus its password), or from a hidden prompt typed into
 * the terminal when neither is present.
 */
import {
  createPublicClient,
  createWalletClient,
  encodeFunctionData,
  formatEther,
  http,
  parseAbi,
} from 'viem';
import type { Address } from 'viem';
import { privateKeyToAccount } from 'viem/accounts';
import { base } from 'viem/chains';
import { loadConfig, privateKeyFromEnv } from '../src/config.js';
import { SWAP_PATHS } from '../src/flash.js';
import type { AllowedPath } from '../src/flash.js';
import { resolveSigner } from '../src/signer.js';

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

/**
 * Reads one secret line without echo.
 *
 * Node's readline still prints the characters it reads, and the terminal driver
 * echoes them before that, so the only reliable way to hide a key is raw mode:
 * no echo, and this loop owns the line. Ctrl+C still cancels.
 */
async function promptHidden(label: string): Promise<string> {
  const stdin = process.stdin;
  if (stdin.isTTY !== true) {
    throw new Error(
      'DEPLOY_KEY is not set and there is no terminal for a hidden prompt. ' +
        'Put DEPLOY_KEY in .env, or run this in a terminal. Nothing was signed.',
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
      'FLASH_LIQUIDATOR is not set, so there is no contract to allow paths on. ' +
        'Pass it, e.g. FLASH_LIQUIDATOR=0x... npm run allow:paths',
    );
  }
  const contract = cfg.flashLiquidator;

  const rpcUrl = cfg.rpcUrls[0];
  if (rpcUrl === undefined) throw new Error('BASE_RPC_URL (or RPC_URL) has no endpoint');
  const transport = http(rpcUrl, { retryCount: 2, timeout: 30_000 });
  const client = createPublicClient({ chain: base, transport });

  // 1. The chain, the address and the owner, in the cheapest possible order.
  const chainId = await client.getChainId();
  if (chainId !== 8453) throw new Error(`refusing to sign: the RPC reports chain ${chainId}, expected 8453 (Base)`);

  const code = await client.getCode({ address: contract });
  if (code === undefined || code === '0x') {
    throw new Error(`refusing to sign: no contract code at ${contract}`);
  }

  const onChainOwner = (await client.readContract({
    address: contract,
    abi: ALLOWLIST_ABI,
    functionName: 'owner',
  })) as Address;

  console.log('--- allow every swap path ---');
  // The host only: an RPC URL can carry a provider API key, and this is a log.
  console.log('rpc host    :', URL.canParse(rpcUrl) ? new URL(rpcUrl).host : rpcUrl);
  console.log('chain       : 8453 (Base)');
  console.log('contract    :', contract, `(${(code.length - 2) / 2} bytes)`, `from ${cfg.flashLiquidatorSource ?? 'the environment'}`);
  console.log('owner       :', onChainOwner);
  console.log('paths       :', SWAP_PATHS.length);

  // 2. What is already allowed? Nothing is sent for a path that is on.
  const pending: AllowedPath[] = [];
  for (const path of SWAP_PATHS) {
    const allowed = (await client.readContract({
      address: contract,
      abi: ALLOWLIST_ABI,
      functionName: 'allowedPath',
      args: [path.hash],
    })) as boolean;
    if (!allowed) pending.push(path);
  }

  console.log(`\nallowlist now: ${SWAP_PATHS.length - pending.length} allowed, ${pending.length} pending`);
  for (const path of pending) console.log(`  pending  ${path.label}`);

  // 3. The signer: DEPLOY_KEY / owner keystore, or a hidden prompt. Never printed.
  let signer = resolveSigner('deploy');
  let source = signer?.source ?? 'PROMPT';
  if (signer === undefined) {
    const typed = await promptHidden('Owner private key (input hidden, enter to submit): ');
    const privateKey = privateKeyFromEnv(typed, 'DEPLOY_KEY');
    if (privateKey === undefined) throw new Error('the typed key is empty. Nothing was signed.');
    process.env.DEPLOY_KEY = privateKey;
    signer = resolveSigner('deploy');
    source = 'PROMPT';
    if (signer === undefined) throw new Error('the typed key did not resolve to a signer. Nothing was signed.');
  }

  const account = privateKeyToAccount(signer.privateKey);
  if (account.address.toLowerCase() !== onChainOwner.toLowerCase()) {
    throw new Error(
      `refusing to sign: the key (${source}) controls ${account.address}, but the contract owner is ${onChainOwner}. ` +
        'setPathAllowed is owner-only. Nothing was signed.',
    );
  }
  if (cfg.ownerAddress !== undefined && account.address.toLowerCase() !== cfg.ownerAddress.toLowerCase()) {
    throw new Error(
      `refusing to sign: the key (${source}) controls ${account.address}, but OWNER_ADDRESS is ${cfg.ownerAddress}. ` +
        'Nothing was signed.',
    );
  }

  const balance = await client.getBalance({ address: account.address });
  console.log('\nsigner      :', account.address, `(${source === 'PROMPT' ? 'typed at a hidden prompt' : source})`);
  console.log(
    'owner match : yes',
    cfg.ownerAddress === undefined ? '(contract owner)' : '(contract owner and OWNER_ADDRESS)',
  );
  console.log('balance     :', `${formatEther(balance)} ETH`);

  if (pending.length === 0) {
    console.log('\nno transaction needed: every path is already allowed.');
  } else {
    // 4. Price the work before signing anything.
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

    console.log(`\ngas estimate: ${pending.length} tx, ${totalGas} gas total (${gasEstimates[0]} for the first)`);
    console.log('max fee     :', `${Number(maxFeePerGas) / 1e9} gwei (tip ${Number(maxPriorityFeePerGas) / 1e9} gwei)`);
    console.log('cost        :', `${formatEther(cost)} ETH at the max fee`);

    if (balance < cost) {
      throw new Error(
        `insufficient balance: ${formatEther(balance)} ETH, ${formatEther(cost)} ETH needed for the sends. ` +
          `Fund ${account.address} on Base. Nothing was signed.`,
      );
    }

    if (DRY_RUN) {
      console.log('\ndry run: nothing signed. Drop --dry-run to send.');
    } else {
      const wallet = createWalletClient({ account, chain: base, transport });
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

  // 5. Read every path back from the contract. The chain decides, not the receipt.
  console.log('\nreadback (allowedPath(keccak256(path))):');
  let allowed = 0;
  for (const path of SWAP_PATHS) {
    const state = (await client.readContract({
      address: contract,
      abi: ALLOWLIST_ABI,
      functionName: 'allowedPath',
      args: [path.hash],
    })) as boolean;
    if (state) allowed += 1;
    console.log(`  ${state ? 'ALLOWED ' : 'REFUSED '} ${path.label}`);
  }
  console.log(`\n${allowed}/${SWAP_PATHS.length} paths ALLOWED`);
  if (allowed !== SWAP_PATHS.length) {
    throw new Error(
      `${SWAP_PATHS.length - allowed} path(s) are still refused, so the keeper cannot swap that collateral. ` +
        'Re-run and read the error above.',
    );
  }
}

main().catch((err: unknown) => {
  console.error('allow-paths failed:', err instanceof Error ? err.message : String(err));
  process.exitCode = 1;
});
