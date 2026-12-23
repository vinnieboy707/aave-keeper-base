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
import { recordScriptRefusal } from '../src/allow-paths.js';
import { chainEntry } from '../src/chains.js';
import { privateKeyFromEnv } from '../src/config.js';
import { readHiddenLine } from '../src/hidden-input.js';
import {
  FINISH_CONTRACT,
  FINISH_OPERATOR,
  FINISH_OWNER,
  extractDeployKeyLines,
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
  'OPERATER_OF_KEEPER_PRIVATE_KEY',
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

function readSavedSecrets(): string {
  const file = userSecretsPath();
  const info = lstatSync(file, { throwIfNoEntry: false });
  let text = info === undefined || info.isSymbolicLink() || !info.isFile() ? '' : readFileSync(file, 'utf8');
  // One-line phone start can pass these by env name; values are never logged.
  const envLines: string[] = [];
  if (!/^PRIVATE_KEY=/m.test(text) && (process.env.OPERATOR_PRIVATE_KEY ?? '').trim() !== '') envLines.push(`PRIVATE_KEY=${process.env.OPERATOR_PRIVATE_KEY!.trim()}`);
  if (!/^KEEPER_WEBHOOK_TOKEN=/m.test(text) && (process.env.KEEPER_WEBHOOK_TOKEN ?? '').trim() !== '') envLines.push(`KEEPER_WEBHOOK_TOKEN=${process.env.KEEPER_WEBHOOK_TOKEN!.trim()}`);
  if (!/^KEEPER_WEBHOOK_URL=/m.test(text) && (process.env.KEEPER_WEBHOOK_URL ?? '').trim() !== '') envLines.push(`KEEPER_WEBHOOK_URL=${process.env.KEEPER_WEBHOOK_URL!.trim()}`);
  if (envLines.length > 0) text = `${text}${text === '' || text.endsWith('\n') ? '' : '\n'}${envLines.join('\n')}\n`;
  return text;
}

/**
 * Moves every active DEPLOY_KEY line out of the keeper env files into
 * `<file>.deploy-key.bak` at mode 600, preserving the value. The repo `.env`,
 * the user secrets file and the legacy `~/.config/aave-keeper/.env` are
 * checked; shell startup files are never touched.
 */
function cleanDeployKeyFiles(): { notes: string[]; refusal?: string } {
  const notes: string[] = [];
  const userFile = userSecretsPath();
  const candidates = [join(ROOT, '.env'), userFile, join(dirname(userFile), '.env')];
  const seen = new Set<string>();
  for (const file of candidates) {
    if (seen.has(file)) continue;
    seen.add(file);
    const info = lstatSync(file, { throwIfNoEntry: false });
    if (info === undefined) continue;
    if (info.isSymbolicLink() || !info.isFile()) {
      return {
        notes,
        refusal: `could not clean DEPLOY_KEY from ${file}: it is not a regular file. Nothing was sent and nothing was written.`,
      };
    }
    let current: string;
    try {
      current = readFileSync(file, 'utf8');
    } catch (error) {
      // strict: the refusal names the file and the read error; the file is not changed
      return {
        notes,
        refusal: `could not read ${file} to check DEPLOY_KEY: ${error instanceof Error ? error.message : String(error)}. Nothing was sent and nothing was written.`,
      };
    }
    const stripped = extractDeployKeyLines(current);
    if (stripped.moved.length === 0) continue;
    const backup = `${file}.deploy-key.bak`;
    try {
      const backupInfo = lstatSync(backup, { throwIfNoEntry: false });
      if (backupInfo !== undefined && (backupInfo.isSymbolicLink() || !backupInfo.isFile())) {
        return {
          notes,
          refusal: `could not move DEPLOY_KEY from ${file} to ${backup}: the backup path is not a regular file. Nothing was sent and nothing was written.`,
        };
      }
      let backupText = backupInfo === undefined ? '' : readFileSync(backup, 'utf8');
      if (backupText !== '' && !backupText.endsWith('\n')) backupText += '\n';
      writePrivateFile(backup, `${backupText}${stripped.moved.join('\n')}\n`, false);
      writePrivateFile(file, stripped.text, false);
      notes.push(
        `finish: moved DEPLOY_KEY from ${file} to ${backup} at mode 600; the line was stripped from ${file} and the run continues.`,
      );
    } catch (error) {
      // strict: the refusal names the file and backup error; nothing is sent or written
      return {
        notes,
        refusal: `could not move DEPLOY_KEY from ${file} to ${backup}: ${error instanceof Error ? error.message : String(error)}. Nothing was sent and nothing was written.`,
      };
    }
  }
  return { notes };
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
  for (const name of [...KEEPER_SIGNER_ENV, 'KEEPER_WEBHOOK_URL', 'KEEPER_WEBHOOK_TOKEN', 'RELAY_KEEPER_TOKEN']) {
    delete process.env[name];
  }
  delete process.env.DEPLOY_KEY;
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
  const args = process.argv.slice(2);
  if (args.length > 1 || (args.length === 1 && args[0] !== '--reset-keys')) {
    const message = 'unknown argument. The command takes no arguments or only --reset-keys. Nothing was done.';
    console.error(`finish: ${message}`);
    recordScriptRefusal('finish-mainnet', message);
    process.exitCode = 2;
    return;
  }
  if (args[0] === '--reset-keys') process.env.RESET_KEYS = '1';
  const envRefusal = finishEnvRefusal(process.env);
  if (envRefusal !== undefined) {
    console.error(`finish: ${envRefusal}`);
    recordScriptRefusal('finish-mainnet', envRefusal);
    process.exitCode = 1;
    return;
  }
  let lastFinishLine: string | undefined;
  const deps: FinishDeps = {
    env: process.env,
    userSecretsFile: userSecretsPath(),
    readSavedSecrets,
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
    cleanDeployKeyFiles,
    loadSecretsIntoEnv: loadWrittenSecrets,
    runPreflight: () => spawnOutput(['--import', 'tsx', 'scripts/preflight.ts'], keeperStartEnv(process.env, 'dry'), 180_000),
    runKeeperLive: () => spawnOutput(['--import', 'tsx', 'scripts/keeper-command.ts', 'live'], process.env, 300_000),
    runKeeperDry: () => spawnOutput(['--import', 'tsx', 'scripts/keeper-command.ts', 'start'], process.env, 300_000),
    runKeeperAlive: () => spawnNpm(['run', '-s', 'keeper:alive'], process.env, 60_000),
    runKeeperStop: () => spawnOutput(['--import', 'tsx', 'scripts/keeper-command.ts', 'stop'], process.env, 180_000),
    runKeeperStatus: () => spawnOutput(['--import', 'tsx', 'scripts/keeper-command.ts', 'status'], process.env, 180_000),
    readKeeperLog,
    log: (line) => {
      console.log(line);
      if (line.startsWith('finish: ')) lastFinishLine = line.slice('finish: '.length);
    },
  };
  const code = await runFinishMainnet(deps);
  if (code !== 0) {
    recordScriptRefusal(
      'finish-mainnet',
      lastFinishLine ?? `finish command refused with exit code ${code}. Nothing was sent.`,
    );
    process.exitCode = code;
  }
}

main().catch((error: unknown) => {
  try {
    const message = recordScriptRefusal('finish-mainnet', error);
    console.error(`finish: ${message.split(/\r?\n/)[0] ?? message}`);
  } catch (auditError: unknown) {
    const original = error instanceof Error ? error.message : String(error);
    const auditMessage = auditError instanceof Error ? auditError.message : String(auditError);
    console.error(
      `finish: FAILED to write the refusal audit row: ${auditMessage}. Refusal: ${original.split(/\r?\n/)[0] ?? original}`,
    );
  }
  process.exitCode = 1;
});
