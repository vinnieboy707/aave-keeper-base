/**
 * Rotates the operator role on the deployed FlashLiquidator.
 *
 *   CHAIN_ID=1 npm run set:operator -- --address 0x… --dry-run   read, verify, price
 *   CHAIN_ID=1 npm run set:operator -- --address 0x…            rotate
 *
 * `setOperator(address)` is owner-only, so this step signs with the owner key and
 * with nothing else: `OWNER_KEY`, the owner keystore, then a hidden prompt.
 * `PRIVATE_KEY` and `DEPLOY_KEY` are never read here — an operator key cannot do
 * this job, and trying one is how a key that cannot work gets used.
 *
 * The operator can liquidate and route the proceeds to the owner. It cannot move
 * funds out. That is the whole reason the owner key does the rotation.
 *
 * Fail-closed. Nothing is signed unless the RPC answers as `CHAIN_ID`, the
 * contract has code, the key is `owner()` (and agrees with `OWNER_ADDRESS` when
 * set), the new operator is neither the owner nor the zero address, and the owner
 * can pay the gas. After the send, `operator()` is read back and printed, with the
 * new operator's balance and how many attempts that balance buys.
 */
import { createPublicClient, createWalletClient, encodeFunctionData, formatEther, http, isAddress, parseAbi } from 'viem';
import type { Address } from 'viem';
import { privateKeyToAccount } from 'viem/accounts';
import { chainRefusal, gasRefusal, keyRefusals } from '../src/allow-paths.js';
import { chainEntry } from '../src/chains.js';
import { loadConfig, privateKeyFromEnv } from '../src/config.js';
import { fundingNote, readbackRefusal, rotationRefusals } from '../src/operator-rotation.js';
import { resolveOwnerSigner } from '../src/signer.js';

/** Only the calls this step needs; the keeper's ABI is not widened for owner tools. */
const ROLES_ABI = parseAbi([
  'function setOperator(address operator)',
  'function owner() view returns (address)',
  'function operator() view returns (address)',
]);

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

/** `--address 0x…`, `--address=0x…`, or undefined when the flag is absent. */
function addressFlag(argv: readonly string[]): string | undefined {
  for (const [index, arg] of argv.entries()) {
    if (arg.startsWith('--address=')) return arg.slice('--address='.length).trim();
    if (arg === '--address') return argv[index + 1]?.trim();
  }
  return undefined;
}

async function main(): Promise<void> {
  const cfg = loadConfig();
  if (cfg.flashLiquidator === undefined) {
    throw new Error('FLASH_LIQUIDATOR is not set and the chain entry names no contract. Nothing was signed.');
  }
  const contract = cfg.flashLiquidator;
  const entry = chainEntry(cfg.chainId);
  const dryRun = process.argv.includes('--dry-run');
  const asContract = process.argv.includes('--as-contract');
  const typedAddress = addressFlag(process.argv);
  const newOperator = typedAddress !== undefined && isAddress(typedAddress) ? (typedAddress as Address) : undefined;
  if (typedAddress !== undefined && newOperator === undefined) {
    throw new Error(`refusing to sign: --address "${typedAddress}" is not an address. Nothing was signed.`);
  }

  const rpcUrl = cfg.rpcUrls[0];
  if (rpcUrl === undefined) throw new Error('no RPC endpoint is configured');
  const transport = http(rpcUrl, { retryCount: 2, timeout: 30_000 });
  const client = createPublicClient({ chain: entry.viemChain, transport });

  // 1. Chain, address, roles.
  const chainId = await client.getChainId();
  const wrongChain = chainRefusal({ rpcChainId: chainId, wantedChainId: cfg.chainId, wantedName: entry.name });
  if (wrongChain !== undefined) throw new Error(wrongChain);

  const code = await client.getCode({ address: contract });
  if (code === undefined || code === '0x') {
    throw new Error(`refusing to sign: no contract code at ${contract} on ${entry.name}. Nothing was signed.`);
  }
  const owner = await client.readContract({ address: contract, abi: ROLES_ABI, functionName: 'owner' });
  const current = await client.readContract({ address: contract, abi: ROLES_ABI, functionName: 'operator' });

  const newOperatorCode =
    newOperator === undefined ? undefined : await client.getCode({ address: newOperator });

  console.log('--- rotate the operator ---');
  console.log('chain        :', `${cfg.chainId} (${entry.name})`);
  console.log('contract     :', contract, `(${(code.length - 2) / 2} bytes)`);
  console.log('owner        :', owner);
  console.log('operator now :', current);
  console.log('operator new :', newOperator ?? '(no --address given)');

  const refusals = rotationRefusals({
    newOperator,
    owner,
    newOperatorCode,
    asContract,
    current,
  });
  if (refusals.length > 0) throw new Error(refusals.join(' '));

  // 2. The owner key, from the owner sources only.
  let ownerSigner = resolveOwnerSigner();
  let source = ownerSigner?.source === 'OWNER_KEYSTORE' ? 'the keystore' : 'OWNER_KEY';
  if (ownerSigner === undefined) {
    const typed = await promptHidden('Owner private key (input hidden, enter to submit): ');
    const privateKey = privateKeyFromEnv(typed, 'OWNER_KEY');
    if (privateKey === undefined) throw new Error('the typed key is empty. Nothing was signed.');
    ownerSigner = { source: 'OWNER_KEY', address: privateKeyToAccount(privateKey).address, privateKey };
    source = 'the hidden prompt';
  }

  const account = privateKeyToAccount(ownerSigner.privateKey);
  const keyProblems = keyRefusals({
    signer: account.address,
    onChainOwner: owner,
    configuredOwner: cfg.ownerAddress,
    source,
  });
  if (keyProblems.length > 0) throw new Error(`${keyProblems.join(' ')} Nothing was signed.`);

  if (newOperator !== undefined && newOperator.toLowerCase() === current.toLowerCase()) {
    console.log('\nno transaction needed: that address is already the operator.');
    return;
  }

  // 3. Price it before signing anything.
  const data = encodeFunctionData({ abi: ROLES_ABI, functionName: 'setOperator', args: [newOperator as Address] });
  const gas = await client.estimateGas({ account, to: contract, data });
  const { maxFeePerGas, maxPriorityFeePerGas } = await client.estimateFeesPerGas();
  const cost = gas * maxFeePerGas;
  const balance = await client.getBalance({ address: account.address });
  console.log('\nsigner       :', account.address, `(from ${source})`);
  console.log('key source   :', `${source} — no operator key is read by this step`);
  console.log('gas estimate :', `${gas} gas at ${Number(maxFeePerGas) / 1e9} gwei max (tip ${Number(maxPriorityFeePerGas) / 1e9} gwei)`);
  console.log('cost         :', `${formatEther(cost)} ETH`);
  console.log('owner balance:', `${formatEther(balance)} ETH`);

  const short = gasRefusal({ balanceWei: balance, costWei: cost, chainName: entry.name });
  if (short !== undefined) throw new Error(`${short} Nothing was signed.`);

  if (dryRun) {
    // Nothing was sent, so operator() still names the old operator. The read
    // back belongs to a send; checking it here would fail every dry run.
    console.log('\ndry run: nothing signed. Drop --dry-run to rotate.');
  } else {
    const wallet = createWalletClient({ account, chain: entry.viemChain, transport });
    const hash = await wallet.writeContract({
      address: contract,
      abi: ROLES_ABI,
      functionName: 'setOperator',
      args: [newOperator as Address],
      gas,
    });
    const receipt = await client.waitForTransactionReceipt({ hash });
    if (receipt.status !== 'success') throw new Error(`setOperator reverted (${hash}) in block ${receipt.blockNumber}`);
    console.log(`\nsent ${hash} in block ${receipt.blockNumber}, gas used ${receipt.gasUsed}`);

    // 4. The chain decides. A rotation that did not take is a failure.
    const readBack = await client.readContract({ address: contract, abi: ROLES_ABI, functionName: 'operator' });
    console.log('\nreadback     : operator() =', readBack);
    const verdict = readbackRefusal({ readOperator: readBack, expected: newOperator as Address });
    if (verdict !== undefined) throw new Error(verdict);
  }

  // 5. A rotation that leaves the new operator unable to pay gas is a half fix.
  const newBalance = await client.getBalance({ address: newOperator as Address });
  const attemptCost = cfg.gasLimit * maxFeePerGas;
  const note = fundingNote({ balanceWei: newBalance, attemptCostWei: attemptCost });
  console.log('new operator :', newOperator, `balance ${formatEther(newBalance)} ETH`);
  console.log('attempts     :', note.attempts, `at ${formatEther(attemptCost)} ETH per attempt (GAS_LIMIT ${cfg.gasLimit})`);
  if (note.short) {
    console.log(
      '\nHALF FIX: the new operator holds less than one attempt costs. Fund it before the keeper can send a liquidation.',
    );
    process.exitCode = dryRun ? 0 : 2;
  } else {
    console.log('\nthe new operator can pay for', note.attempts, 'attempt(s) at the current fee.');
  }
}

main().catch((err: unknown) => {
  console.error('set-operator failed:', err instanceof Error ? err.message : String(err));
  process.exitCode = 1;
});
