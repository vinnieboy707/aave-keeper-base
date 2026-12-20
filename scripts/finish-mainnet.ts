/**
 * The real wiring for the one-paste phone finish command.
 *
 *   DRY_RUN=1 RPC_URL=https://ethereum-rpc.publicnode.com bash deploy/termux/finish-mainnet.sh
 *   LIVE=1 RPC_URL=https://ethereum-rpc.publicnode.com bash deploy/termux/finish-mainnet.sh
 *
 * No key, password or token is printed, passed on a command line or stored in
 * shell history. The pure rules and refusals live in src/phone-finish.ts.
 */
import { spawnSync } from 'node:child_process';
import {
  chmodSync,
  existsSync,
  lstatSync,
  mkdirSync,
  readFileSync,
  renameSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import { basename, dirname, join } from 'node:path';
import { createPublicClient, createWalletClient, getAddress, http, parseAbi } from 'viem';
import { privateKeyToAccount } from 'viem/accounts';
import { chainEntry } from '../src/chains.js';
import { privateKeyFromEnv } from '../src/config.js';
import { readHiddenLine } from '../src/hidden-input.js';
import {
  FINISH_CONTRACT,
  FINISH_OPERATOR,
  FINISH_OWNER,
  finishEnvRefusal,
  runFinishMainnet,
  updateSecretText,
  type ChainIdentity,
  type FinishDeps,
} from '../src/phone-finish.js';
import { keeperStartEnv, ownerKeystorePath } from '../src/phone-command.js';
import { loadEnvLayers, userSecretsPath } from '../src/secrets.js';
import { decryptKeystore } from '../src/signer.js';

const ROOT = process.cwd();
const NODE = process.execPath;
const RPC_URL = process.env.RPC_URL?.trim() ?? '';
const ROLES_ABI = parseAbi([
  'function owner() view returns (address)',
  'function operator() view returns (address)',
]);
const KEEPER_SIGNER_ENV = [
  'PRIVATE_KEY',
  'KEYSTORE_FILE',
  'KEYSTORE_PASSWORD',
  'KEYSTORE_PASSWORD_FILE',
];

function publicClient() {
  return createPublicClient({
    chain: chainEntry(1).viemChain,
    transport: http(RPC_URL, { timeout: 15_000, retryCount: 0 }),
  });
}

function writePrivateFile(file: string, text: string, tightenDir: boolean): number {
  const dir = dirname(file);
  const dirInfo = lstatSync(dir, { throwIfNoEntry: false });
  if (dirInfo !== undefined) {
    if (dirInfo.isSymbolicLink()) {
      throw new Error(`${dir} is a symlink; refusing to write secrets behind it. Nothing was written.`);
    }
    if (!dirInfo.isDirectory()) {
      throw new Error(`${dir} is not a directory; refusing to write secrets there. Nothing was written.`);
    }
    if (tightenDir) chmodSync(dir, 0o700);
  } else {
    mkdirSync(dir, { recursive: true, mode: 0o700 });
  }
  const existing = lstatSync(file, { throwIfNoEntry: false });
  if (existing !== undefined) {
    if (existing.isSymbolicLink()) {
      throw new Error(`${file} is a symlink; refusing to overwrite it. Nothing was written.`);
    }
    if (!existing.isFile()) {
      throw new Error(`${file} is not a regular file; refusing to overwrite it. Nothing was written.`);
    }
  }
  const temp = join(dir, `.${basename(file)}.tmp-${process.pid}-${Date.now()}`);
  writeFileSync(temp, text, { mode: 0o600, flag: 'wx' });
  chmodSync(temp, 0o600);
  renameSync(temp, file);
  chmodSync(file, 0o600);
  return statSync(file).mode & 0o777;
}

function writeSecretUpdate(update: (current: string) => string): { file: string; mode: number } {
  const file = userSecretsPath();
  const info = lstatSync(file, { throwIfNoEntry: false });
  if (info !== undefined) {
    if (info.isSymbolicLink()) {
      throw new Error(`${file} is a symlink; refusing to overwrite it. Nothing was written.`);
    }
    if (!info.isFile()) {
      throw new Error(`${file} is not a regular file; refusing to overwrite it. Nothing was written.`);
    }
  }
  const current = info === undefined ? '' : readFileSync(file, 'utf8');
  const next = update(current);
  const mode = writePrivateFile(file, next, true);
  return { file, mode };
}

function readOwnerKeystoreFile(): { file: string; body?: string; unsafe?: string } {
  const file = ownerKeystorePath();
  const info = lstatSync(file, { throwIfNoEntry: false });
  if (info === undefined) return { file };
  if (info.isSymbolicLink()) {
    return { file, unsafe: `${file} is a symlink; refusing to read the owner key from it` };
  }
  if (!info.isFile()) {
    return { file, unsafe: `${file} is not a regular file; refusing to read the owner key from it` };
  }
  const mode = info.mode & 0o777;
  if ((mode & 0o077) !== 0) {
    return { file, unsafe: `${file} is mode ${mode.toString(8)}; run chmod 600 ${file}` };
  }
  return { file, body: readFileSync(file, 'utf8') };
}

/**
 * Make the freshly written user file the source for readiness: clear stale
 * keeper names from this process, remove old active keeper keystore names from
 * the project .env, then load the layers in their normal order.
 */
function loadWrittenSecrets(): void {
  for (const name of [...KEEPER_SIGNER_ENV, 'KEEPER_WEBHOOK_URL', 'KEEPER_WEBHOOK_TOKEN']) {
    delete process.env[name];
  }
  const projectEnv = join(ROOT, '.env');
  const info = lstatSync(projectEnv, { throwIfNoEntry: false });
  if (info !== undefined && info.isFile() && !info.isSymbolicLink()) {
    const text = readFileSync(projectEnv, 'utf8');
    const next = updateSecretText(text, ['KEYSTORE_FILE', 'KEYSTORE_PASSWORD', 'KEYSTORE_PASSWORD_FILE'], {});
    if (next !== text) writePrivateFile(projectEnv, next, false);
  }
  loadEnvLayers();
}

async function readChainIdentity(): Promise<ChainIdentity> {
  const client = publicClient();
  const chainId = await client.getChainId();
  if (chainId !== 1) return { chainId };
  const code = await client.getCode({ address: FINISH_CONTRACT });
  const owner = await client.readContract({
    address: FINISH_CONTRACT,
    abi: ROLES_ABI,
    functionName: 'owner',
  });
  const operator = await client.readContract({
    address: FINISH_CONTRACT,
    abi: ROLES_ABI,
    functionName: 'operator',
  });
  const hex = code ?? '0x';
  return { chainId, codeBytes: Math.max(0, (hex.length - 2) / 2), owner, operator };
}

async function readBalances(): Promise<{ ownerBalanceWei: bigint; operatorBalanceWei: bigint; gasPriceWei: bigint }> {
  const client = publicClient();
  const [ownerBalanceWei, operatorBalanceWei, gasPriceWei] = await Promise.all([
    client.getBalance({ address: getAddress(FINISH_OWNER) }),
    client.getBalance({ address: getAddress(FINISH_OPERATOR) }),
    client.getGasPrice(),
  ]);
  return { ownerBalanceWei, operatorBalanceWei, gasPriceWei };
}

async function readFundingPending(): Promise<{ pending: boolean; detail?: string }> {
  const client = publicClient();
  const address = getAddress(FINISH_OWNER);
  const [latest, pending] = await Promise.all([
    client.getTransactionCount({ address, blockTag: 'latest' }),
    client.getTransactionCount({ address, blockTag: 'pending' }),
  ]);
  if (pending > latest) return { pending: true, detail: `${pending - latest} pending transaction(s)` };
  return { pending: false };
}

async function sendFunding(input: {
  ownerKey: `0x${string}`;
  to: string;
  valueWei: bigint;
  gasLimit: bigint;
  gasPriceWei: bigint;
}): Promise<{ hash: string; status: 'success' | 'reverted' }> {
  const pending = await readFundingPending();
  if (pending.pending) {
    throw new Error(
      `a prior funding transaction from ${FINISH_OWNER} is still pending${pending.detail === undefined ? '' : ` (${pending.detail})`}; refusing to send a second one`,
    );
  }
  const account = privateKeyToAccount(input.ownerKey);
  const wallet = createWalletClient({
    account,
    chain: chainEntry(1).viemChain,
    transport: http(RPC_URL, { timeout: 60_000, retryCount: 0 }),
  });
  const hash = await wallet.sendTransaction({
    to: getAddress(input.to),
    value: input.valueWei,
    gas: input.gasLimit,
    gasPrice: input.gasPriceWei,
  });
  const receipt = await publicClient().waitForTransactionReceipt({ hash, timeout: 180_000 });
  return { hash, status: receipt.status === 'success' ? 'success' : 'reverted' };
}

function spawnOutput(
  args: readonly string[],
  env: NodeJS.ProcessEnv,
  timeout: number,
): { status: number | null; output: string } {
  const result = spawnSync(NODE, args, {
    cwd: ROOT,
    env,
    encoding: 'utf8',
    timeout,
    maxBuffer: 32 * 1024 * 1024,
  });
  return {
    status: result.status,
    output: `${result.stdout ?? ''}${result.stderr ?? ''}${result.error === undefined ? '' : `${result.stdout === '' ? '' : '\n'}${result.error.message}`}`,
  };
}

function spawnNpm(
  args: readonly string[],
  env: NodeJS.ProcessEnv,
  timeout: number,
): { status: number | null; output: string } {
  const result = spawnSync('npm', args, {
    cwd: ROOT,
    env,
    encoding: 'utf8',
    timeout,
    maxBuffer: 32 * 1024 * 1024,
  });
  return {
    status: result.status,
    output: `${result.stdout ?? ''}${result.stderr ?? ''}${result.error === undefined ? '' : `${result.stdout === '' ? '' : '\n'}${result.error.message}`}`,
  };
}

function readKeeperLog(): string {
  const file = join(ROOT, 'logs', 'keeper-live.log');
  return existsSync(file) ? readFileSync(file, 'utf8') : '';
}

async function main(): Promise<void> {
  if (process.argv.slice(2).length > 0) {
    console.error('finish: this command takes no arguments. Nothing was done.');
    process.exitCode = 2;
    return;
  }
  const envRefusal = finishEnvRefusal(process.env);
  if (envRefusal !== undefined) {
    console.error(`finish: ${envRefusal}`);
    process.exitCode = 1;
    return;
  }
  const deps: FinishDeps = {
    env: process.env,
    userSecretsFile: userSecretsPath(),
    ownerKeystoreFile: ownerKeystorePath(),
    readSecret: (label) => readHiddenLine(label),
    readOwnerKeystore: readOwnerKeystoreFile,
    decryptOwnerKeystore: (body, password) => decryptKeystore(body, password),
    parsePrivateKey: (raw, name) => privateKeyFromEnv(raw, name),
    addressOf: (key) => privateKeyToAccount(key).address,
    readChainIdentity,
    readBalances,
    readFundingPending,
    sendFunding,
    readOperatorBalance: () =>
      publicClient().getBalance({ address: getAddress(FINISH_OPERATOR) }),
    writeSecretUpdate,
    loadSecretsIntoEnv: loadWrittenSecrets,
    runPreflight: () => spawnOutput(['--import', 'tsx', 'scripts/preflight.ts'], keeperStartEnv(process.env, 'dry'), 180_000),
    runKeeperLive: () => spawnOutput(['--import', 'tsx', 'scripts/keeper-command.ts', 'live'], process.env, 300_000),
    runKeeperDry: () => spawnOutput(['--import', 'tsx', 'scripts/keeper-command.ts', 'start'], process.env, 300_000),
    runKeeperAlive: () => spawnNpm(['run', '-s', 'keeper:alive'], process.env, 60_000),
    runKeeperStop: () => spawnOutput(['--import', 'tsx', 'scripts/keeper-command.ts', 'stop'], process.env, 180_000),
    runKeeperStatus: () => spawnOutput(['--import', 'tsx', 'scripts/keeper-command.ts', 'status'], process.env, 180_000),
    readKeeperLog,
    log: (line) => console.log(line),
  };
  const code = await runFinishMainnet(deps);
  if (code !== 0) process.exitCode = code;
}

main().catch((error: unknown) => {
  console.error(`finish: ${error instanceof Error ? error.message.split(/\r?\n/)[0] ?? error.message : String(error)}`);
  process.exitCode = 1;
});
