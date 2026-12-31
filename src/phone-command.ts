// PURPOSE: The phone keeper command's rules, kept out of the shell and the terminal loop.
/**
 * The phone keeper command's rules, kept out of the shell and the terminal loop
 * so each one has a test that can fail.
 *
 * The baked mainnet settings are the ones measured and run in dry run on
 * 2026-12-16. `keeper start` always uses them with DRY_RUN=true; only
 * `keeper live` sets DRY_RUN=false, and only when readiness is PASS 40/40 and
 * the operator is funded.
 */
import { chmodSync, lstatSync, mkdirSync, renameSync, statSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, join } from 'node:path';
import { formatEther, parseEther, type Hex } from 'viem';
import { privateKeyToAccount } from 'viem/accounts';
import { MIN_SIGNER_ETH_DEFAULT, mainnetAlertEnv } from './finish-plan.mjs';
import { USER_CONFIG_DIR } from './secrets.js';
import { encryptKeystore } from './signer.js';

/** The measured mainnet settings from the phone's dry-run command. */
export const MAINNET_KEEPER_ENV = {
  CHAIN_ID: '1',
  RPC_URL: 'https://eth.drpc.org,https://rpc.flashbots.net',
  WS_RPC_URL: 'wss://eth.drpc.org',
  POLL_MS: '12000',
  ORACLE_POLL_MS: '12000',
  SWEEP_MS: '60000',
  OWNER_ADDRESS: '0xbdf5cC5F73e81E5BE2d495f04BAc1A864372407a',
  OPERATOR_ADDRESS: '0x7e0E77002DDb8482707086F9e3d97c8F9cd1350f',
} as const;

/** The on-chain operator after the 2026-12-16 rotation (tx 0xd7aa7d01…c2c5). */
export const ROTATION_OPERATOR = '0x7e0E77002DDb8482707086F9e3d97c8F9cd1350f' as const;

export const OWNER_KEYSTORE_NAME = 'owner-keystore.json';
export const MIN_OWNER_PASSWORD_LENGTH = 8;

export type KeeperMode = 'dry' | 'live';
export type KeeperSubcommand =
  | 'help'
  | 'guide'
  | 'status'
  | 'start'
  | 'stop'
  | 'live'
  | 'rotate-operator'
  | 'allow-paths'
  | 'save-owner-keystore'
  | 'logs';

export interface KeeperCommand {
  command: KeeperSubcommand;
  dryRun: boolean;
  replace: boolean;
  log: KeeperMode | undefined;
}

/**
 * Parses the subcommand. Unknown arguments are refused instead of ignored, so
 * `keeper start --live` cannot look like it did something it did not do.
 */
/** Owner steps default to dry: no --confirm is dry, --dry-run forces dry, and DRY_RUN=true wins over --confirm. */
export function ownerStepDryRun(input: {
  confirm: boolean;
  forcedDryRun?: boolean;
  env?: NodeJS.ProcessEnv;
}): boolean {
  if (input.forcedDryRun === true) return true;
  if (!input.confirm) return true;
  const raw = (input.env ?? process.env).DRY_RUN?.trim().toLowerCase();
  return raw === '1' || raw === 'true' || raw === 'yes' || raw === 'on';
}

export function parseKeeperCommand(argv: readonly string[]): KeeperCommand {
  const [first, ...rest] = argv;
  if (first === undefined || first === '--help' || first === '-h' || first === 'help') {
    if (first !== undefined && rest.length > 0) {
      throw new Error(`keeper ${first} takes no arguments, got "${rest.join(' ')}". Run "keeper help".`);
    }
    return { command: 'help', dryRun: false, replace: false, log: undefined };
  }
  switch (first) {
    case 'guide':
    case 'status':
    case 'start':
    case 'stop':
    case 'live':
      if (rest.length > 0) {
        throw new Error(`keeper ${first} takes no arguments, got "${rest.join(' ')}".`);
      }
      return { command: first, dryRun: false, replace: false, log: undefined };
    case 'rotate-operator':
    case 'allow-paths': {
      for (const arg of rest) {
        if (arg !== '--dry-run' && arg !== '--confirm') {
          throw new Error(`keeper ${first}: unknown argument "${arg}". Only --dry-run or --confirm is accepted.`);
        }
      }
      if (rest.includes('--dry-run') && rest.includes('--confirm')) {
        throw new Error(`keeper ${first}: --dry-run and --confirm cannot be used together.`);
      }
      return { command: first, dryRun: !rest.includes('--confirm'), replace: false, log: undefined };
    }
    case 'save-owner-keystore': {
      for (const arg of rest) {
        if (arg !== '--replace') {
          throw new Error(`keeper save-owner-keystore: unknown argument "${arg}". Only --replace is accepted.`);
        }
      }
      return { command: first, dryRun: false, replace: rest.includes('--replace'), log: undefined };
    }
    case 'logs': {
      if (rest.length > 1) {
        throw new Error(`keeper logs takes at most one of "dry" or "live", got "${rest.join(' ')}".`);
      }
      const which = rest[0];
      if (which !== undefined && which !== 'dry' && which !== 'live') {
        throw new Error(`keeper logs: "${which}" is not a log name; use "dry", "live", or no argument.`);
      }
      return { command: first, dryRun: false, replace: false, log: which };
    }
    default:
      throw new Error(`unknown keeper command "${first}". Run "keeper help" for the list.`);
  }
}

/** Directory `~/.config/aave-keeper` (or under XDG_CONFIG_HOME), outside the repository. */
export function ownerConfigDir(options: { home?: string; xdgConfigHome?: string } = {}): string {
  const xdg = options.xdgConfigHome ?? process.env.XDG_CONFIG_HOME;
  const base =
    xdg !== undefined && xdg.trim() !== '' ? xdg.trim() : join(options.home ?? homedir(), '.config');
  return join(base, USER_CONFIG_DIR);
}

/** The saved owner keystore path: `~/.config/aave-keeper/owner-keystore.json`. */
export function ownerKeystorePath(options: { home?: string; xdgConfigHome?: string } = {}): string {
  return join(ownerConfigDir(options), OWNER_KEYSTORE_NAME);
}

/**
 * The environment for a keeper child: baked mainnet settings win over the
 * caller's copy. The ntfy alert channel is not baked: it is the host's own
 * ALERT_NTFY_URL / ALERT_NTFY_TOPIC / ALERT_NTFY_TOKEN, and a half-set channel
 * throws here (mainnetAlertEnv) before any keeper starts.
 */
export function keeperStartEnv(base: NodeJS.ProcessEnv, mode: KeeperMode): NodeJS.ProcessEnv {
  mainnetAlertEnv(base);
  return {
    ...base,
    ...MAINNET_KEEPER_ENV,
    DRY_RUN: mode === 'live' ? 'false' : 'true',
  };
}

/** The signer gas floor in wei, from MIN_SIGNER_ETH or the shared 0.005 ETH default. */
export function signerFloorWei(raw: string | undefined): bigint {
  const value = raw === undefined || raw.trim() === '' ? MIN_SIGNER_ETH_DEFAULT : raw.trim();
  if (!/^\d+(\.\d+)?$/.test(value)) {
    throw new Error(`MIN_SIGNER_ETH must be a decimal ETH amount, got "${value}"`);
  }
  return parseEther(value);
}

/** The pid in `state/keeper.lock`, or undefined when the file holds no usable pid. */
export function parseLockPid(text: string): number | undefined {
  const pid = Number(text.trim().split(/\s+/)[0]);
  return Number.isInteger(pid) && pid > 0 ? pid : undefined;
}

/** True when a process command line is the keeper itself. */
export function isKeeperCommandLine(cmdline: string): boolean {
  return /(?:src[\\/]index\.ts|dist[\\/]index\.js)/.test(cmdline);
}

export interface SaveOwnerKeystoreInput {
  file: string;
  privateKey: Hex;
  password: string;
  /** The expected owner address; the key must control it or nothing is saved. */
  expectedOwner: string;
  replace?: boolean;
}

export interface SavedOwnerKeystore {
  file: string;
  address: string;
  mode: number;
}

/**
 * Writes an encrypted v3 keystore at mode 600 in a mode 700 directory. The key
 * is never written in plain text, a symlink is refused, and an existing file is
 * not replaced unless `replace` is explicitly true.
 */
export function saveOwnerKeystore(input: SaveOwnerKeystoreInput): SavedOwnerKeystore {
  if (input.password.length < MIN_OWNER_PASSWORD_LENGTH) {
    throw new Error(
      `the keystore password must be at least ${MIN_OWNER_PASSWORD_LENGTH} characters. Nothing was saved.`,
    );
  }
  const account = privateKeyToAccount(input.privateKey);
  if (account.address.toLowerCase() !== input.expectedOwner.toLowerCase()) {
    throw new Error(
      `that key controls ${account.address}, not OWNER_ADDRESS ${input.expectedOwner}; refusing to save it as the owner keystore. Nothing was saved.`,
    );
  }
  const dir = dirname(input.file);
  const dirInfo = lstatSync(dir, { throwIfNoEntry: false });
  if (dirInfo !== undefined) {
    if (dirInfo.isSymbolicLink()) {
      throw new Error(`${dir} is a symlink; refusing to store an owner keystore behind it. Nothing was saved.`);
    }
    if (!dirInfo.isDirectory()) {
      throw new Error(`${dir} is not a directory; refusing to store the owner keystore there. Nothing was saved.`);
    }
  }
  mkdirSync(dir, { recursive: true, mode: 0o700 });
  chmodSync(dir, 0o700);

  const existing = lstatSync(input.file, { throwIfNoEntry: false });
  if (existing !== undefined) {
    if (existing.isSymbolicLink()) {
      throw new Error(`${input.file} is a symlink; refusing to overwrite it. Nothing was saved.`);
    }
    if (!existing.isFile()) {
      throw new Error(`${input.file} is not a regular file; refusing to overwrite it. Nothing was saved.`);
    }
    if (input.replace !== true) {
      throw new Error(
        `owner keystore already exists at ${input.file}; delete it or run keeper save-owner-keystore --replace. Nothing was saved.`,
      );
    }
  }

  const body = `${encryptKeystore(input.privateKey, input.password)}\n`;
  const temp = join(dir, `.${OWNER_KEYSTORE_NAME}.tmp-${process.pid}-${Date.now()}`);
  writeFileSync(temp, body, { mode: 0o600, flag: 'wx' });
  renameSync(temp, input.file);
  chmodSync(input.file, 0o600);
  return { file: input.file, address: account.address, mode: statSync(input.file).mode & 0o777 };
}

export type OwnerCredentialPlan =
  | { kind: 'raw-env' }
  | { kind: 'keystore'; file: string; promptPassword: boolean }
  | { kind: 'prompt-key' };

/**
 * Decides what an owner step asks for. A saved or named keystore is preferred
 * and asks only for its password; otherwise the key is typed at the hidden
 * prompt. Two sources, a missing named file or two passwords are refusals.
 */
export function ownerCredentialPlan(input: {
  env: NodeJS.ProcessEnv;
  defaultKeystore: string;
  fileExists: (file: string) => boolean;
}): OwnerCredentialPlan {
  const raw = input.env.OWNER_PRIVATE_KEY?.trim() || input.env.OWNER_KEY?.trim() || '';
  const named = input.env.OWNER_KEYSTORE_FILE?.trim() ?? '';
  if (raw !== '' && named !== '') {
    throw new Error(
      'OWNER_KEY and OWNER_KEYSTORE_FILE are both set: two owner key sources is ambiguous (accepted owner key names: OWNER_PRIVATE_KEY, OWNER_KEY). Keep the keystore, or remove it.',
    );
  }
  const password = input.env.OWNER_KEYSTORE_PASSWORD?.trim() ?? '';
  const passwordFile = input.env.OWNER_KEYSTORE_PASSWORD_FILE?.trim() ?? '';
  if (password !== '' && passwordFile !== '') {
    throw new Error('OWNER_KEYSTORE_PASSWORD and OWNER_KEYSTORE_PASSWORD_FILE are both set; keep one');
  }
  const hasPassword = password !== '' || passwordFile !== '';
  if (named !== '') {
    if (!input.fileExists(named)) {
      throw new Error(
        `OWNER_KEYSTORE_FILE is set to ${named}, which does not exist. Save one with keeper save-owner-keystore, or unset OWNER_KEYSTORE_FILE.`,
      );
    }
    return { kind: 'keystore', file: named, promptPassword: !hasPassword };
  }
  if (raw !== '') return { kind: 'raw-env' };
  if (input.fileExists(input.defaultKeystore)) {
    return { kind: 'keystore', file: input.defaultKeystore, promptPassword: !hasPassword };
  }
  return { kind: 'prompt-key' };
}

export interface ReadinessResult {
  state: 'PASS' | 'FAIL' | 'UNKNOWN';
  passed: number;
  total: number;
  skipped: number;
  line: string | undefined;
  /** Policy digest from the READINESS line suffix, when it is 12 lowercase hex. */
  policy: string | undefined;
  /** Why a printed READINESS line is not the exact allowed line, when malformed. */
  lineProblem: string | undefined;
  failed: { name: string; detail: string }[];
  /** Warning rows from preflight, with the `WARN` prefix removed. */
  warnings: string[];
}

const READINESS_PREFIX = /^READINESS: (PASS|FAIL) (\d+)\/(\d+)(?: \(([1-9]\d*) skipped\))?(?: \(policy ([0-9a-f]{12})\))?/;
const READINESS_LINE = /^READINESS: (PASS|FAIL) (\d+)\/(\d+)(?: \(([1-9]\d*) skipped\))?(?: \(policy ([0-9a-f]{12})\))?$/;

/**
 * Parses every `READINESS:` line, every `FAIL` row anywhere and every `WARN` row
 * from preflight output. No line means UNKNOWN, never PASS. A READINESS line
 * with trailing text or a malformed policy suffix is recorded as a lineProblem.
 * The PASS line must be the full expected line with its policy suffix, and any
 * FAIL row is kept so the gate refuses it even beside a PASS line.
 */
export function parseReadiness(output: string): ReadinessResult {
  let state: 'PASS' | 'FAIL' | 'UNKNOWN' = 'UNKNOWN';
  let passed = 0;
  let total = 0;
  let skipped = 0;
  let line: string | undefined;
  let policy: string | undefined;
  let lineProblem: string | undefined;
  const failed: { name: string; detail: string }[] = [];
  const warnings: string[] = [];
  for (const rawLine of output.split(/\r?\n/)) {
    const trimmed = rawLine.trim();
    if (/^READINESS:/.test(trimmed)) {
      line = trimmed;
      const readiness = READINESS_PREFIX.exec(trimmed);
      if (readiness === null) {
        state = 'UNKNOWN';
        passed = 0;
        total = 0;
        skipped = 0;
        policy = undefined;
        lineProblem = 'not the exact READINESS line; require READINESS: PASS 40/40 (policy <12 lowercase hex>) with no trailing text';
        continue;
      }
      state = readiness[1] === 'PASS' ? 'PASS' : 'FAIL';
      passed = Number(readiness[2]);
      total = Number(readiness[3]);
      skipped = readiness[4] === undefined ? 0 : Number(readiness[4]);
      policy = readiness[5];
      lineProblem = READINESS_LINE.test(trimmed)
        ? undefined
        : 'there is trailing text or a malformed policy suffix; require READINESS: PASS 40/40 (policy <12 lowercase hex>) with no trailing text';
      continue;
    }
    const fail = /^FAIL(?:\s+(.*))?$/.exec(trimmed);
    if (fail !== null) {
      const body = (fail[1] ?? '').trim();
      const parts = body.split(/\s{2,}/);
      const name = (parts[0] ?? '').trim() || 'FAIL row';
      const detail = parts.slice(1).join('  ').trim();
      failed.push({ name, detail });
      continue;
    }
    const warning = /^WARN\s{2,}(.+)$/.exec(trimmed);
    if (warning !== null && warning[1] !== undefined) {
      warnings.push(warning[1].trim());
    }
  }
  return { state, passed, total, skipped, line, policy, lineProblem, failed, warnings };
}

export interface LiveGateInput {
  readiness: ReadinessResult;
  operatorAddress: string;
  operatorBalanceWei: bigint | undefined;
  floorWei: bigint | undefined;
  balanceError?: string;
}

/**
 * The readiness 40-check gate: PASS 40/40 with no skip. Any shortfall is a
 * refusal, including a missing READINESS line.
 */
export function readinessRefusal(readiness: ReadinessResult): string | undefined {
  if (readiness.line === undefined) return 'readiness is UNKNOWN — no READINESS line was printed';
  const summary = readiness.line.replace(/^READINESS:\s*/, '');
  const names = readiness.failed.map((row) => row.name).join(', ');
  const failedSuffix = names === '' ? '' : ` (failed: ${names})`;
  if (readiness.lineProblem !== undefined) {
    return `readiness line is invalid: ${summary}${failedSuffix}; ${readiness.lineProblem}`;
  }
  if (readiness.failed.length > 0 && readiness.state === 'PASS') {
    return `readiness claims PASS but ${readiness.failed.length} FAIL row(s) appear in the output${failedSuffix}: ${summary}`;
  }
  if (
    readiness.state !== 'PASS' ||
    readiness.passed !== 40 ||
    readiness.total !== 40 ||
    readiness.skipped !== 0
  ) {
    return `readiness is ${summary}${failedSuffix}`;
  }
  if (readiness.policy === undefined) {
    return `readiness line is missing the required policy suffix: got ${summary}, expected READINESS: PASS 40/40 (policy <12 lowercase hex>)`;
  }
  return undefined;
}

export interface StartReadinessInput {
  runPreflight: () => string;
  launch: () => Promise<void>;
}

export interface StartReadinessOutcome {
  readiness: ReadinessResult;
  refusal: string | undefined;
  launched: boolean;
}

/**
 * Every keeper start runs the readiness 40-check recheck. Below PASS 40/40 the
 * start refuses and the launch callback is never called.
 */
export async function runStartWithReadiness(input: StartReadinessInput): Promise<StartReadinessOutcome> {
  const readiness = parseReadiness(input.runPreflight());
  const refusal = readinessRefusal(readiness);
  if (refusal !== undefined) return { readiness, refusal, launched: false };
  await input.launch();
  return { readiness, refusal: undefined, launched: true };
}

/**
 * The one live gate: readiness PASS 40/40 (no skip) and the operator balance at
 * or above the floor. Returns the refusal reason, or undefined when allowed.
 */
export function liveRefusal(input: LiveGateInput): string | undefined {
  const readinessRefusalReason = readinessRefusal(input.readiness);
  if (readinessRefusalReason !== undefined) return readinessRefusalReason;
  if (input.operatorBalanceWei === undefined || input.floorWei === undefined) {
    return `operator balance could not be read${input.balanceError === undefined ? '' : `: ${input.balanceError}`}`;
  }
  if (input.operatorBalanceWei < input.floorWei) {
    const short = input.floorWei - input.operatorBalanceWei;
    return (
      `operator ${input.operatorAddress} holds ${formatEther(input.operatorBalanceWei)} ETH, ` +
      `below the ${formatEther(input.floorWei)} ETH floor (short ${formatEther(short)} ETH)`
    );
  }
  return undefined;
}

export interface OperatorStatusInput {
  onChain: string | undefined;
  onChainError?: string;
  configured: string;
  rotationTarget: string;
}

/** The operator lines for `keeper status`: chain value, rotation target and start env. */
export function formatOperatorStatus(input: OperatorStatusInput): string[] {
  const same = (a: string, b: string): boolean => a.toLowerCase() === b.toLowerCase();
  const lines: string[] = [];
  const rotationDone = input.onChain !== undefined && same(input.onChain, input.rotationTarget);
  const rotationNote =
    input.onChain === undefined
      ? 'rotation state unknown — operator() read FAILED'
      : rotationDone
        ? 'rotation is done'
        : 'NOT the operator yet';
  if (input.onChain === undefined) {
    lines.push(`operator now      : FAILED — ${input.onChainError ?? 'could not read operator()'}`);
  } else {
    lines.push(`operator now      : ${input.onChain} (on chain)`);
  }
  lines.push(`operator expected : ${input.rotationTarget} (rotation target; ${rotationNote})`);
  if (input.onChain === undefined) {
    lines.push(`start env operator: ${input.configured} (OPERATOR_ADDRESS baked into keeper start)`);
  } else {
    lines.push(
      `start env operator: ${input.configured} (OPERATOR_ADDRESS baked into keeper start) — ${
        same(input.onChain, input.configured) ? 'MATCH' : 'MISMATCH'
      }`,
    );
  }
  return lines;
}

/** The last `count` lines of a log, without a trailing blank line. */
export function lastLines(text: string, count = 30): string[] {
  if (text === '') return [];
  const lines = text.replace(/\r\n/g, '\n').split('\n');
  if (lines[lines.length - 1] === '') lines.pop();
  return lines.slice(-count);
}
