// PURPOSE: Operator script that runs keeper command for aave-keeper-base.
/**
 * The phone keeper command: one short entry point for the mainnet keeper.
 *
 *   keeper status                 plain-word state and live blockers
 *   keeper start                  mainnet dry run (DRY_RUN=true)
 *   keeper stop                   wait for a clean stop and lock release
 *   keeper live                   refuse unless readiness PASS 40/40 and operator funded
 *   keeper rotate-operator        owner step for 0x7e0E…350f; --confirm to send
 *   keeper allow-paths            owner step for the mainnet paths; --confirm to send
 *   keeper save-owner-keystore    hidden key once → encrypted v3 keystore at mode 600
 *   keeper logs                   last 30 lines of the dry or live log, styled for the phone
 *   keeper help                   commands, daily checks, hints and safety rules
 *   keeper guide                  interactive next-step menu and hints
 *
 * Color is used only when stdout is a terminal; pipes, log files and CI get
 * plain text. No key is ever printed, put in a command line or stored in shell history.
 */
import { spawn, spawnSync } from 'node:child_process';
import { closeSync, existsSync, lstatSync, mkdirSync, openSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { createInterface, type Interface } from 'node:readline';
import { createPublicClient, fallback, formatEther, getAddress, http, parseAbi } from 'viem';
import { privateKeyToAccount } from 'viem/accounts';
import { chainEntry } from '../src/chains.js';
import { privateKeyFromEnv } from '../src/config.js';
import { readHiddenLine } from '../src/hidden-input.js';
import {
  GUIDE_CHOICES,
  guideChoice,
  logsHint,
  renderGuide,
  renderGuideMenu,
  renderHelp,
  statusHint,
} from '../src/keeper-help.js';
import { redactSecrets } from '../src/logger.js';
import {
  colorEnabled,
  fieldLine,
  formatLogLine,
  hintLine,
  restyleFieldLine,
  sectionHeader,
  styleText,
  type Tone,
} from '../src/terminal-style.js';
import { isProcessAlive } from '../src/lock.js';
import {
  MAINNET_KEEPER_ENV,
  MIN_OWNER_PASSWORD_LENGTH,
  ROTATION_OPERATOR,
  formatOperatorStatus,
  isKeeperCommandLine,
  keeperStartEnv,
  lastLines,
  liveRefusal,
  ownerCredentialPlan,
  ownerKeystorePath,
  ownerStepDryRun,
  parseKeeperCommand,
  parseLockPid,
  parseReadiness,
  runStartWithReadiness,
  saveOwnerKeystore,
  signerFloorWei,
  type KeeperMode,
  type ReadinessResult,
} from '../src/phone-command.js';
import { loadEnvLayers } from '../src/secrets.js';

const ROOT = process.cwd();
const NODE = process.execPath;
const LOCK_FILE = 'state/keeper.lock';
const DRY_LOG = 'logs/keeper-dry.log';
const LIVE_LOG = 'logs/keeper-live.log';
const MODE_FILE = 'state/keeper-mode';

const ROLES_ABI = parseAbi([
  'function owner() view returns (address)',
  'function operator() view returns (address)',
  'function paused() view returns (bool)',
]);

const COLOR = colorEnabled(process.stdout);

function printField(label: string, value: string, tone: Tone = 'plain'): void {
  console.log(fieldLine(label, value, COLOR, { tone }));
}

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function lockPid(): number | undefined {
  if (!existsSync(LOCK_FILE)) return undefined;
  return parseLockPid(readFileSync(LOCK_FILE, 'utf8'));
}

function runningPid(): number | undefined {
  const pid = lockPid();
  return pid !== undefined && isProcessAlive(pid) ? pid : undefined;
}

function mainnetClient() {
  const urls = MAINNET_KEEPER_ENV.RPC_URL.split(',')
    .map((url) => url.trim())
    .filter((url) => url !== '');
  return createPublicClient({
    chain: chainEntry(1).viemChain,
    transport: fallback(urls.map((url) => http(url, { timeout: 8000, retryCount: 0 }))),
  });
}

function tailOfLog(file: string, count = 20): string {
  if (!existsSync(file)) return '(no log file yet)';
  return lastLines(readFileSync(file, 'utf8'), count).join('\n');
}

interface ChainStatusOk {
  ok: true;
  chainId: number;
  block: bigint;
  owner: string;
  operator: string;
  paused: boolean;
  operatorBalanceWei: bigint;
  ms: number;
}

interface ChainStatusFailed {
  ok: false;
  error: string;
}

async function readChainStatus(): Promise<ChainStatusOk | ChainStatusFailed> {
  const started = Date.now();
  try {
    const client = mainnetClient();
    const chainId = await client.getChainId();
    if (chainId !== 1) {
      return { ok: false, error: `the RPC answers chain ${chainId}, expected 1 (ethereum mainnet)` };
    }
    const block = await client.getBlockNumber();
    const contract = chainEntry(1).flashLiquidator;
    const [owner, operator, paused] = await Promise.all([
      client.readContract({ address: contract, abi: ROLES_ABI, functionName: 'owner' }),
      client.readContract({ address: contract, abi: ROLES_ABI, functionName: 'operator' }),
      client.readContract({ address: contract, abi: ROLES_ABI, functionName: 'paused' }),
    ]);
    const operatorBalanceWei = await client.getBalance({
      address: getAddress(MAINNET_KEEPER_ENV.OPERATOR_ADDRESS),
    });
    return { ok: true, chainId, block, owner, operator, paused, operatorBalanceWei, ms: Date.now() - started };
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? (err.message.split('\n')[0] ?? err.message) : String(err),
    };
  }
}

interface BalanceRead {
  balanceWei?: bigint;
  error?: string;
}

async function readOperatorBalance(): Promise<BalanceRead> {
  try {
    const balanceWei = await mainnetClient().getBalance({
      address: getAddress(MAINNET_KEEPER_ENV.OPERATOR_ADDRESS),
    });
    return { balanceWei };
  } catch (err) {
    return {
      error: err instanceof Error ? (err.message.split('\n')[0] ?? err.message) : String(err),
    };
  }
}

async function statusCommand(): Promise<void> {
  let failed = false;
  const pid = lockPid();
  const alive = pid !== undefined && isProcessAlive(pid);
  const staleLock = pid !== undefined && !alive;
  const processLine =
    pid === undefined
      ? 'DOWN — no keeper process'
      : alive
        ? `UP — pid ${pid}`
        : `DOWN — stale lock from pid ${pid}; the next start replaces it`;
  console.log(sectionHeader('KEEPER STATUS', COLOR));
  printField('keeper process', processLine, alive ? 'success' : 'warn');

  const head = spawnSync('git', ['rev-parse', '--short', 'HEAD'], { cwd: ROOT, encoding: 'utf8' });
  if (head.status !== 0) {
    failed = true;
    const why = redactSecrets(String(head.stderr ?? head.error?.message ?? 'git rev-parse failed').trim().split('\n')[0] ?? '');
    printField('commit', `FAILED — ${why}`, 'error');
  } else {
    const sha = String(head.stdout ?? '').trim();
    const dirty = spawnSync('git', ['status', '--porcelain'], { cwd: ROOT, encoding: 'utf8' });
    if (dirty.status !== 0) {
      failed = true;
      printField('commit', `${sha} (working tree state FAILED)`, 'error');
    } else {
      const hasChanges = String(dirty.stdout ?? '').trim() !== '';
      printField('commit', `${sha} (${hasChanges ? 'working tree has changes' : 'clean'})`, hasChanges ? 'warn' : 'plain');
    }
  }

  const chain = await readChainStatus();
  const floor = signerFloorWei(process.env.MIN_SIGNER_ETH);
  let operatorShort = false;
  if (!chain.ok) {
    failed = true;
    const why = redactSecrets(chain.error);
    printField('chain', `FAILED — ${why}`, 'error');
    printField('contract', chainEntry(1).flashLiquidator);
    for (const line of formatOperatorStatus({
      onChain: undefined,
      onChainError: why,
      configured: MAINNET_KEEPER_ENV.OPERATOR_ADDRESS,
      rotationTarget: ROTATION_OPERATOR,
    })) {
      console.log(restyleFieldLine(line, COLOR));
    }
    printField('operator balance', `FAILED — ${why}`, 'error');
  } else {
    printField('chain', `${chain.chainId} (ethereum mainnet) — block ${chain.block.toString()}, read in ${chain.ms} ms`);
    printField(
      'contract',
      `${chainEntry(1).flashLiquidator} (owner ${chain.owner}) — ${chain.paused ? 'PAUSED' : 'unpaused'}`,
      chain.paused ? 'warn' : undefined,
    );
    for (const line of formatOperatorStatus({
      onChain: chain.operator,
      configured: MAINNET_KEEPER_ENV.OPERATOR_ADDRESS,
      rotationTarget: ROTATION_OPERATOR,
    })) {
      console.log(restyleFieldLine(line, COLOR));
    }
    const enough = chain.operatorBalanceWei >= floor;
    operatorShort = !enough;
    const short = floor - chain.operatorBalanceWei;
    printField(
      'operator balance',
      `${formatEther(chain.operatorBalanceWei)} ETH at ${MAINNET_KEEPER_ENV.OPERATOR_ADDRESS} — ` +
        `${enough ? 'at or above' : 'BELOW'} the ${formatEther(floor)} ETH floor` +
        `${enough ? '' : ` (short ${formatEther(short)} ETH)`}`,
      enough ? undefined : 'error',
    );
  }

  const readinessEnv = keeperStartEnv(process.env, 'dry');
  const preflight = spawnSync(NODE, ['--import', 'tsx', 'scripts/preflight.ts'], {
    cwd: ROOT,
    env: readinessEnv,
    encoding: 'utf8',
    timeout: 120_000,
  });
  const readinessOutput = `${preflight.stdout ?? ''}${preflight.stderr ?? ''}`;
  const readiness: ReadinessResult = parseReadiness(readinessOutput);
  if (readiness.line === undefined) {
    failed = true;
    const why = redactSecrets(
      lastLines(readinessOutput, 5).join(' | ') ||
        preflight.error?.message ||
        `preflight exited ${preflight.status ?? 'null'}`,
    );
    printField('readiness', `FAILED — no READINESS line from preflight (${why})`, 'error');
  } else {
    const pass = readiness.line.startsWith('READINESS: PASS');
    printField('readiness', readiness.line.replace(/^READINESS:\s*/, ''), pass ? 'success' : 'error');
    for (const row of readiness.failed) {
      console.log(styleText(`  failed: ${row.name}${row.detail === '' ? '' : ` — ${row.detail}`}`, 'error', COLOR));
    }
    for (const warning of readiness.warnings) {
      console.log(styleText(`  warning: ${warning}`, 'warn', COLOR));
    }
  }

  const refusal = liveRefusal({
    readiness,
    operatorAddress: MAINNET_KEEPER_ENV.OPERATOR_ADDRESS,
    operatorBalanceWei: chain.ok ? chain.operatorBalanceWei : undefined,
    floorWei: chain.ok ? floor : undefined,
    balanceError: chain.ok ? undefined : chain.error,
  });
  printField(
    'live mode',
    refusal === undefined
      ? 'READY — readiness PASS 40/40 and the operator is funded (keeper live checks again before it starts)'
      : `BLOCKED — ${redactSecrets(refusal)}`,
    refusal === undefined ? 'success' : 'error',
  );
  console.log('');
  console.log(
    hintLine(
      statusHint({
        pidAlive: alive,
        staleLock,
        readinessPass: readiness.line?.startsWith('READINESS: PASS') === true,
        liveBlocked: refusal !== undefined,
        operatorShort,
      }),
      COLOR,
    ),
  );
  if (failed) process.exitCode = 1;
}

/** How long a fresh keeper process may take to load its modules and take the lock. */
const KEEPER_START_TIMEOUT_MS = 60_000;

async function waitForKeeperStart(pid: number, logFile: string, mode: KeeperMode): Promise<void> {
  const deadline = Date.now() + KEEPER_START_TIMEOUT_MS;
  let locked = false;
  while (Date.now() < deadline) {
    await delay(250);
    if (!isProcessAlive(pid)) {
      throw new Error(
        `keeper exited during start (pid ${pid}). Last log lines (${logFile}):\n${tailOfLog(logFile)}`,
      );
    }
    if (lockPid() === pid) {
      locked = true;
      break;
    }
  }
  if (!locked) {
    if (isProcessAlive(pid)) process.kill(pid, 'SIGTERM');
    throw new Error(
      `keeper did not take state/keeper.lock within ${KEEPER_START_TIMEOUT_MS / 1000} s; stopped pid ${pid}. Last log lines (${logFile}):\n${tailOfLog(logFile)}`,
    );
  }
  // A start refusal after the lock (wrong key, wrong chain) exits within this window.
  await delay(2_500);
  if (!isProcessAlive(pid) || lockPid() !== pid) {
    throw new Error(
      `keeper stopped right after it started (pid ${pid}). Last log lines (${logFile}):\n${tailOfLog(logFile)}`,
    );
  }
  console.log(
    styleText(
      `keeper started in ${mode === 'live' ? 'LIVE mode (DRY_RUN=false)' : 'DRY RUN (DRY_RUN=true)'} (pid ${pid}).`,
      'success',
      COLOR,
    ),
  );
  console.log(styleText(`log: ${logFile} — run "keeper logs" to see it.`, 'info', COLOR));
}

async function launchKeeper(mode: KeeperMode): Promise<void> {
  const existing = runningPid();
  if (existing !== undefined) {
    throw new Error(`keeper is already running (pid ${existing}); run keeper stop first`);
  }
  mkdirSync('logs', { recursive: true });
  mkdirSync('state', { recursive: true });
  // Remember the last launched mode so a restart never turns a live keeper dry.
  writeFileSync(MODE_FILE, `${mode}\n`, { mode: 0o600 });
  const logFile = mode === 'live' ? LIVE_LOG : DRY_LOG;
  const fd = openSync(logFile, 'w', 0o600);
  let spawnError: string | undefined;
  const child = spawn(NODE, ['--import', 'tsx', 'src/index.ts', ...(mode === 'live' ? ['--confirm'] : [])], {
    cwd: ROOT,
    env: keeperStartEnv(process.env, mode),
    detached: true,
    stdio: ['ignore', fd, fd],
  });
  closeSync(fd);
  child.on('error', (err: Error) => {
    spawnError = err.message;
  });
  const pid = child.pid;
  if (pid === undefined) {
    await delay(100);
    throw new Error(`could not start the keeper: ${spawnError ?? 'the process did not start'}`);
  }
  try {
    await waitForKeeperStart(pid, logFile, mode);
  } catch (err) {
    if (isProcessAlive(pid)) process.kill(pid, 'SIGTERM');
    throw err;
  }
  child.unref();
}

async function startCommand(): Promise<void> {
  const existing = runningPid();
  if (existing !== undefined) {
    throw new Error(`keeper is already running (pid ${existing}); run keeper stop first`);
  }
  console.log(styleText('checking readiness before start (signs nothing)...', 'info', COLOR));
  const env = keeperStartEnv(process.env, 'dry');
  const outcome = await runStartWithReadiness({
    runPreflight: () => {
      const preflight = spawnSync(NODE, ['--import', 'tsx', 'scripts/preflight.ts'], {
        cwd: ROOT,
        env,
        encoding: 'utf8',
        timeout: 120_000,
      });
      const output = `${preflight.stdout ?? ''}${preflight.stderr ?? ''}`;
      if (preflight.error !== undefined) {
        return `${output}${output === '' ? '' : '\n'}${preflight.error.message}`;
      }
      return output;
    },
    launch: () => launchKeeper('dry'),
  });
  if (outcome.readiness.line !== undefined) {
    console.log(
      styleText(
        outcome.readiness.line,
        outcome.readiness.line.startsWith('READINESS: PASS') ? 'success' : 'error',
        COLOR,
      ),
    );
  }
  for (const row of outcome.readiness.failed) {
    console.log(styleText(`FAIL  ${row.name}  ${row.detail}`, 'error', COLOR));
  }
  for (const warning of outcome.readiness.warnings) console.log(styleText(`WARN  ${warning}`, 'warn', COLOR));
  if (outcome.refusal !== undefined) {
    throw new Error(`start refused: ${outcome.refusal}. Nothing was started.`);
  }
}

async function stopCommand(): Promise<void> {
  const pid = lockPid();
  if (pid === undefined) {
    console.log(styleText('keeper is not running (no state/keeper.lock).', 'warn', COLOR));
    console.log(hintLine('Run "keeper start" for a dry run, or "keeper live" after readiness passes.', COLOR));
    return;
  }
  if (!isProcessAlive(pid)) {
    console.log(
      styleText(`keeper is not running (stale lock from pid ${pid}; the next start replaces it).`, 'warn', COLOR),
    );
    console.log(hintLine('The stale lock is harmless: the next "keeper start" replaces it.', COLOR));
    return;
  }
  const procFile = `/proc/${pid}/cmdline`;
  if (existsSync(procFile)) {
    const cmdline = readFileSync(procFile, 'utf8').replace(/\0/g, ' ').trim();
    if (!isKeeperCommandLine(cmdline)) {
      throw new Error(
        `state/keeper.lock names pid ${pid}, but that process is not the keeper (${cmdline}). ` +
          'Refusing to signal it; remove state/keeper.lock if you are sure it is stale.',
      );
    }
  }
  process.kill(pid, 'SIGTERM');
  console.log(
    styleText(
      `sent SIGTERM to keeper pid ${pid}; waiting for the pass to finish and the lock to release (up to 2 minutes)...`,
      'info',
      COLOR,
    ),
  );
  const deadline = Date.now() + 120_000;
  while (Date.now() < deadline) {
    await delay(300);
    if (!isProcessAlive(pid)) {
      console.log(styleText(`keeper stopped (pid ${pid}).`, 'success', COLOR));
      return;
    }
  }
  throw new Error(
    `keeper pid ${pid} is still running after 2 minutes. It was not force-killed; check "keeper logs" and try "keeper stop" again.`,
  );
}

async function liveCommand(): Promise<void> {
  const existing = runningPid();
  if (existing !== undefined) {
    throw new Error(`keeper is already running (pid ${existing}); run keeper stop before keeper live`);
  }
  console.log(
    styleText('checking readiness with npm run ready (signs nothing; sends one alert channel test)...', 'info', COLOR),
  );
  const env = keeperStartEnv(process.env, 'dry');
  const ready = spawnSync('npm', ['run', '-s', 'ready'], {
    cwd: ROOT,
    env,
    encoding: 'utf8',
    maxBuffer: 16 * 1024 * 1024,
    timeout: 600_000,
  });
  const output = `${ready.stdout ?? ''}${ready.stderr ?? ''}`;
  const readiness = parseReadiness(output);
  for (const row of readiness.failed) {
    console.log(styleText(`FAIL  ${row.name}  ${row.detail}`, 'error', COLOR));
  }
  for (const warning of readiness.warnings) console.log(styleText(`WARN  ${warning}`, 'warn', COLOR));
  if (readiness.line === undefined) {
    throw new Error(
      `live refused: npm run ready printed no READINESS line (exit ${ready.status ?? 'null'}` +
        `${ready.error === undefined ? '' : `, ${ready.error.message}`}).\n${lastLines(output, 20).join('\n')}`,
    );
  }
  console.log(styleText(readiness.line, readiness.line.startsWith('READINESS: PASS') ? 'success' : 'error', COLOR));
  const balance = await readOperatorBalance();
  const floor = signerFloorWei(process.env.MIN_SIGNER_ETH);
  const refusal = liveRefusal({
    readiness,
    operatorAddress: MAINNET_KEEPER_ENV.OPERATOR_ADDRESS,
    operatorBalanceWei: balance.balanceWei,
    floorWei: floor,
    balanceError: balance.error,
  });
  if (refusal !== undefined) {
    throw new Error(`live refused: ${refusal}. Nothing was started and nothing was signed.`);
  }
  await launchKeeper('live');
}

async function ownerChildEnv(dry: boolean): Promise<NodeJS.ProcessEnv> {
  const env: NodeJS.ProcessEnv = { ...process.env, ...MAINNET_KEEPER_ENV, DRY_RUN: dry ? 'true' : 'false' };
  const plan = ownerCredentialPlan({
    env: process.env,
    defaultKeystore: ownerKeystorePath(),
    fileExists: (file) => existsSync(file),
  });
  if (plan.kind === 'raw-env') return env;
  if (plan.kind === 'keystore') {
    env.OWNER_KEYSTORE_FILE = plan.file;
    delete env.OWNER_KEY;
    if (plan.promptPassword) {
      const typed = await readHiddenLine(`Owner keystore password for ${plan.file} (hidden): `);
      const password = typed.trim();
      if (password === '') throw new Error('no password was typed. Nothing was signed.');
      env.OWNER_KEYSTORE_PASSWORD = password;
      delete env.OWNER_KEYSTORE_PASSWORD_FILE;
    }
    return env;
  }
  const typed = await readHiddenLine('Owner private key (hidden; paste or type, then Enter): ');
  const privateKey = privateKeyFromEnv(typed, 'OWNER_KEY');
  if (privateKey === undefined) throw new Error('no key was typed. Nothing was signed.');
  env.OWNER_KEY = privateKey;
  delete env.OWNER_KEYSTORE_FILE;
  delete env.OWNER_KEYSTORE_PASSWORD;
  delete env.OWNER_KEYSTORE_PASSWORD_FILE;
  return env;
}

async function ownerStep(command: 'rotate-operator' | 'allow-paths', requestedDryRun: boolean): Promise<number> {
  // No --confirm is a dry run, and DRY_RUN=true wins over --confirm.
  const dry = ownerStepDryRun({ confirm: !requestedDryRun, forcedDryRun: requestedDryRun, env: process.env });
  const env = await ownerChildEnv(dry);
  const suffix = dry ? ' — dry run, signs nothing' : '';
  if (command === 'rotate-operator') {
    console.log(styleText(`owner step: rotate the contract operator to ${ROTATION_OPERATOR}${suffix}`, 'info', COLOR));
    const result = spawnSync(
      NODE,
      [
        '--import',
        'tsx',
        'scripts/set-operator.ts',
        '--address',
        ROTATION_OPERATOR,
        ...(dry ? ['--dry-run'] : ['--confirm']),
      ],
      { cwd: ROOT, env, stdio: 'inherit' },
    );
    return result.status ?? 1;
  }
  console.log(styleText(`owner step: allow every mainnet swap path${suffix}`, 'info', COLOR));
  const result = spawnSync(
    NODE,
    ['--import', 'tsx', 'scripts/allow-paths.ts', ...(dry ? ['--dry-run'] : ['--confirm'])],
    { cwd: ROOT, env, stdio: 'inherit' },
  );
  return result.status ?? 1;
}

async function saveOwnerKeystoreCommand(replace: boolean): Promise<void> {
  const file = ownerKeystorePath();
  const existing = lstatSync(file, { throwIfNoEntry: false });
  if (existing !== undefined && replace !== true) {
    throw new Error(
      `owner keystore already exists at ${file}; delete it or run keeper save-owner-keystore --replace. Nothing was saved.`,
    );
  }
  console.log(styleText(`saving the owner key as an encrypted v3 keystore at ${file}`, 'info', COLOR));
  console.log(
    styleText('the key and password are read with echo off; neither is printed or stored in history.', 'dim', COLOR),
  );
  const typed = await readHiddenLine('Owner private key (hidden; paste or type, then Enter): ');
  const privateKey = privateKeyFromEnv(typed, 'OWNER_KEY');
  if (privateKey === undefined) throw new Error('no key was typed. Nothing was saved.');
  const account = privateKeyToAccount(privateKey);
  if (account.address.toLowerCase() !== MAINNET_KEEPER_ENV.OWNER_ADDRESS.toLowerCase()) {
    throw new Error(
      `that key controls ${account.address}, not OWNER_ADDRESS ${MAINNET_KEEPER_ENV.OWNER_ADDRESS}; ` +
        'refusing to save it as the owner keystore. Nothing was saved.',
    );
  }
  const password = (await readHiddenLine(`New keystore password (hidden, at least ${MIN_OWNER_PASSWORD_LENGTH} characters): `)).trim();
  if (password.length < MIN_OWNER_PASSWORD_LENGTH) {
    throw new Error(
      `the keystore password must be at least ${MIN_OWNER_PASSWORD_LENGTH} characters. Nothing was saved.`,
    );
  }
  const again = (await readHiddenLine('Repeat the password (hidden): ')).trim();
  if (again !== password) {
    throw new Error('the two passwords are different. Nothing was saved.');
  }
  const saved = saveOwnerKeystore({
    file,
    privateKey,
    password,
    expectedOwner: MAINNET_KEEPER_ENV.OWNER_ADDRESS,
    replace,
  });
  console.log(styleText(`saved: ${saved.file} (address ${saved.address}, mode ${saved.mode.toString(8)})`, 'success', COLOR));
  console.log(styleText('later owner steps ask only for this keystore password; the key is never printed.', 'info', COLOR));
}

function logCommand(which: KeeperMode | undefined): void {
  const candidates: { name: KeeperMode; file: string }[] = [
    { name: 'dry', file: DRY_LOG },
    { name: 'live', file: LIVE_LOG },
  ];
  const chosen =
    which === undefined
      ? candidates
          .filter((row) => existsSync(row.file))
          .sort((a, b) => statSync(b.file).mtimeMs - statSync(a.file).mtimeMs)[0]
      : candidates.find((row) => row.name === which && existsSync(row.file));
  if (chosen === undefined) {
    process.exitCode = 1;
    const message =
      which === undefined
        ? 'no keeper log found (logs/keeper-dry.log and logs/keeper-live.log are both absent). Run "keeper start" first.'
        : `logs/keeper-${which}.log is absent. Run "keeper ${which === 'live' ? 'live' : 'start'}" first.`;
    console.error(styleText(message, 'error', colorEnabled(process.stderr)));
    return;
  }
  const lines = lastLines(readFileSync(chosen.file, 'utf8'), 30);
  console.log(sectionHeader(`${chosen.file} — last 30 lines`, COLOR));
  if (lines.length === 0) {
    console.log(styleText('(the log is empty)', 'dim', COLOR));
    console.log(hintLine(logsHint(lines), COLOR));
    return;
  }
  console.log(lines.map((line) => formatLogLine(line, COLOR, redactSecrets)).join('\n'));
  console.log('');
  console.log(hintLine(logsHint(lines), COLOR));
}

function askGuide(rl: Interface, prompt: string): Promise<string> {
  return new Promise<string>((resolve) => {
    let settled = false;
    const finish = (value: string): void => {
      if (settled) return;
      settled = true;
      resolve(value);
    };
    rl.question(prompt, (answer) => finish(answer));
    rl.once('close', () => finish('q'));
  });
}

async function guideCommand(): Promise<void> {
  if (process.stdin.isTTY !== true || process.stdout.isTTY !== true) {
    console.log(renderGuide(COLOR));
    return;
  }
  console.log(renderGuideMenu(COLOR));
  const rl = createInterface({ input: process.stdin, output: process.stdout });
  let done = false;
  while (!done) {
    const answer = await askGuide(rl, styleText('Choose a number, or q to quit: ', 'info', COLOR));
    const key = answer.trim().toLowerCase();
    if (key === '' || key === 'q' || key === 'quit' || key === 'exit') {
      done = true;
      break;
    }
    const reply = guideChoice(key, COLOR);
    if (reply === undefined) {
      console.log(styleText(`Type a number from 1 to ${GUIDE_CHOICES.length}, or q to quit.`, 'warn', COLOR));
      continue;
    }
    console.log(reply);
  }
  rl.close();
}

async function main(): Promise<void> {
  const cmd = parseKeeperCommand(process.argv.slice(2));
  if (cmd.command === 'help') {
    console.log(renderHelp(COLOR));
    return;
  }
  if (cmd.command === 'guide') {
    await guideCommand();
    return;
  }
  loadEnvLayers();
  switch (cmd.command) {
    case 'status':
      await statusCommand();
      return;
    case 'start':
      await startCommand();
      return;
    case 'stop':
      await stopCommand();
      return;
    case 'live':
      await liveCommand();
      return;
    case 'rotate-operator':
      process.exitCode = await ownerStep('rotate-operator', cmd.dryRun);
      return;
    case 'allow-paths':
      process.exitCode = await ownerStep('allow-paths', cmd.dryRun);
      return;
    case 'save-owner-keystore':
      await saveOwnerKeystoreCommand(cmd.replace);
      return;
    case 'logs':
      logCommand(cmd.log);
      return;
  }
}

main().catch((err: unknown) => {
  const errColor = colorEnabled(process.stderr);
  const message = redactSecrets(err instanceof Error ? err.message : String(err));
  console.error(`${styleText('keeper:', 'error', errColor)} ${styleText(message, 'error', errColor)}`);
  process.exitCode = 1;
});
