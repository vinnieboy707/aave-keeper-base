// PURPOSE: Rules for the one-paste phone command that finishes the mainnet keeper.
/**
 * Rules for the one-paste phone command that finishes the mainnet keeper.
 *
 * Without LIVE=1 the command stays in dry mode: it prompts for no key, writes
 * no secret file and sends no transaction. It checks chain id 1, the contract
 * code, the owner and the operator addresses, and requires the owner to hold
 * only the amount that will actually be sent plus the transfer gas. When the
 * operator already holds the 0.005 ETH target (the MIN_SIGNER_ETH floor), the
 * send is zero, the owner requirement is zero, and no funding transaction is
 * sent. A short owner balance stops with the exact shortfall in wei. After the
 * funding check, dry mode runs the strict readiness gate, starts a dry keeper,
 * runs keeper:alive for a real heartbeat age, stops the dry keeper and prints
 * the finish report; any failed step stops loudly.
 *
 * In live mode the funding transaction is sent first (at most 0.005 ETH), then
 * the operator key and the webhook pair are written to the phone secret file at
 * mode 600, then readiness must be PASS 40/40 before keeper live starts. A key,
 * password or token is never printed or returned in a log line.
 */
import { formatEther, type Hex } from 'viem';
import {
  FINISH_CHAIN_ID,
  FINISH_CONTRACT,
  FINISH_MAX_SEND_WEI,
  FINISH_OPERATOR,
  FINISH_OWNER,
  FINISH_TARGET_WEI,
  FINISH_TRANSFER_GAS,
  planFunding,
  type FundingPlan,
  type FundingPlanInput,
} from './finish-plan.mjs';
import { parseReadiness, readinessRefusal } from './phone-command.js';
import { parseEnvText } from './secrets.js';

export {
  FINISH_CHAIN_ID,
  FINISH_CONTRACT,
  FINISH_MAX_SEND_WEI,
  FINISH_OPERATOR,
  FINISH_OWNER,
  FINISH_TARGET_WEI,
  FINISH_TRANSFER_GAS,
  planFunding,
};
export type { FundingPlan, FundingPlanInput };

export const FINISH_WEBHOOK_URL = 'https://honeycomb-relay.chronos707.workers.dev/keeper';

export type FinishSecretName = 'PRIVATE_KEY' | 'OWNER_KEY';

export interface ChainIdentity {
  chainId: number;
  codeBytes?: number;
  owner?: string;
  operator?: string;
}

export interface OwnerKeystoreRead {
  file: string;
  body?: string;
  unsafe?: string;
}

export interface FinishDeps {
  env: NodeJS.ProcessEnv;
  userSecretsFile: string;
  readSavedSecrets(): string;
  ownerKeystoreFile: string;
  readSecret(label: string): Promise<string>;
  readOwnerKeystore(): OwnerKeystoreRead;
  decryptOwnerKeystore(body: string, password: string): { privateKey: Hex; address: string };
  parsePrivateKey(raw: string, name: FinishSecretName): Hex | undefined;
  addressOf(key: Hex): string;
  readChainIdentity(): Promise<ChainIdentity>;
  readBalances(): Promise<{ ownerBalanceWei: bigint; operatorBalanceWei: bigint; gasPriceWei: bigint }>;
  readFundingPending(): Promise<{ pending: boolean; detail?: string }>;
  sendFunding(input: {
    ownerKey: Hex;
    to: string;
    valueWei: bigint;
    gasLimit: bigint;
    gasPriceWei: bigint;
  }): Promise<{ hash: string; status: 'success' | 'reverted' }>;
  readOperatorBalance(): Promise<bigint>;
  writeSecretUpdate(update: (current: string) => string): { file: string; mode: number };
  cleanDeployKeyFiles(): { notes: string[]; refusal?: string };
  loadSecretsIntoEnv(): void;
  runPreflight(): { status: number | null; output: string };
  runKeeperLive(): { status: number | null; output: string };
  runKeeperDry(): { status: number | null; output: string };
  runKeeperAlive(): { status: number | null; output: string };
  runKeeperStop(): { status: number | null; output: string };
  runKeeperStatus(): { status: number | null; output: string };
  readKeeperLog(): string;
  log(line: string): void;
}

function isTrue(value: string | undefined): boolean {
  return value === '1' || value?.toLowerCase() === 'true';
}

/** DRY_RUN wins over LIVE when both are set: the safe mode is never lost. */
export function finishMode(env: NodeJS.ProcessEnv): { dryRun: boolean; live: boolean } {
  if (isTrue(env.DRY_RUN)) return { dryRun: true, live: false };
  const live = isTrue(env.LIVE);
  return { dryRun: !live, live };
}

/** RESET_KEYS=1 or RESET_KEYS=true forces the operator key and relay token prompts. */
export function finishResetKeys(env: NodeJS.ProcessEnv): boolean {
  return isTrue(env.RESET_KEYS);
}

export interface SavedFinishSecrets {
  operatorKeyRaw?: string;
  token?: string;
  url?: string;
}

/** Reads the active values from the saved secrets file text. Never returns a log line. */
export function readSavedFinishSecrets(text: string): SavedFinishSecrets {
  const values = new Map<string, string>();
  for (const entry of parseEnvText(text)) values.set(entry.key, entry.raw);
  return {
    operatorKeyRaw: values.get('OPERATER_OF_KEEPER_PRIVATE_KEY') ?? values.get('PRIVATE_KEY'),
    token: values.get('RELAY_KEEPER_TOKEN') ?? values.get('KEEPER_WEBHOOK_TOKEN'),
    url: values.get('KEEPER_WEBHOOK_URL'),
  };
}

/** A saved relay webhook URL is reusable only when it is one valid http or https URL. */
function isValidWebhookUrl(raw: string): boolean {
  const value = raw.trim();
  if (value === '' || /\s/.test(value)) return false;
  if (!/^https?:\/\//i.test(value)) return false;
  if (!URL.canParse(value)) return false;
  const parsed = new URL(value);
  return (parsed.protocol === 'https:' || parsed.protocol === 'http:') && parsed.hostname !== '';
}

/**
 * DEPLOY_KEY must not exist after the deploy. A value in the process
 * environment comes from the parent shell; this finisher never edits
 * ~/.bashrc or ~/.profile, so it refuses and names that source.
 */
export function deployKeyProcessRefusal(env: NodeJS.ProcessEnv): string | undefined {
  if ((env.DEPLOY_KEY ?? '').trim() === '') return undefined;
  return (
    'DEPLOY_KEY is still set in the process environment (source: the parent shell). ' +
    'The finisher did not touch ~/.bashrc or ~/.profile. Remove DEPLOY_KEY from the shell (or run with env -u DEPLOY_KEY) and run again. ' +
    'Nothing was sent and nothing was written.'
  );
}

/**
 * Removes every active DEPLOY_KEY line, including `export DEPLOY_KEY=...`, and
 * returns those exact lines so the caller can move them to the backup file.
 * Comments and other settings stay.
 */
export function extractDeployKeyLines(text: string): { text: string; moved: string[] } {
  const normalized = text.replace(/\r\n/g, '\n');
  const lines = normalized === '' ? [] : normalized.split('\n');
  if (lines.length > 0 && lines[lines.length - 1] === '') lines.pop();
  const kept: string[] = [];
  const moved: string[] = [];
  for (const line of lines) {
    const trimmed = line.trim();
    if (trimmed === '' || trimmed.startsWith('#')) {
      kept.push(line);
      continue;
    }
    const assignment = /^(?:export\s+)?([A-Za-z_][A-Za-z0-9_]*)\s*=/.exec(trimmed);
    if (assignment?.[1] === 'DEPLOY_KEY') {
      moved.push(line);
      continue;
    }
    kept.push(line);
  }
  if (moved.length === 0) return { text, moved };
  return { text: kept.length === 0 ? '' : `${kept.join('\n')}\n`, moved };
}

/**
 * The command needs one explicit RPC URL in the real environment. A missing
 * value is refused before any network read; the URL is never echoed because a
 * paid RPC URL can contain a key in its path.
 */
export function finishEnvRefusal(env: NodeJS.ProcessEnv): string | undefined {
  const rpc = env.RPC_URL?.trim() ?? '';
  if (rpc === '') {
    return 'RPC_URL is not set. Set RPC_URL=https://ethereum-rpc.publicnode.com and run again. Nothing was done.';
  }
  if (rpc.includes(',')) {
    return 'RPC_URL must be one URL for this command, not a comma-separated list. Nothing was done.';
  }
  if (
    !/^https:\/\/[^\s]+$/.test(rpc) &&
    !/^http:\/\/(127\.0\.0\.1|localhost)(:\d+)?(\/[^\s]*)?$/.test(rpc)
  ) {
    return 'RPC_URL must be an https URL (a local http URL is accepted only for tests). Nothing was done.';
  }
  return undefined;
}

export function identityRefusal(identity: ChainIdentity): string | undefined {
  if (identity.chainId !== FINISH_CHAIN_ID) {
    return `RPC chain id is ${identity.chainId}, expected ${FINISH_CHAIN_ID} (Ethereum mainnet). Nothing was done.`;
  }
  if (identity.codeBytes === undefined || identity.codeBytes <= 0) {
    return `no contract code at ${FINISH_CONTRACT} on chain ${FINISH_CHAIN_ID}. Nothing was done.`;
  }
  if (identity.owner === undefined) {
    return `could not read owner() from ${FINISH_CONTRACT}. Nothing was done.`;
  }
  if (identity.owner.toLowerCase() !== FINISH_OWNER.toLowerCase()) {
    return `contract owner is ${identity.owner}, expected ${FINISH_OWNER}. Nothing was done.`;
  }
  if (identity.operator === undefined) {
    return `could not read operator() from ${FINISH_CONTRACT}. Nothing was done.`;
  }
  if (identity.operator.toLowerCase() !== FINISH_OPERATOR.toLowerCase()) {
    return `contract operator is ${identity.operator}, expected ${FINISH_OPERATOR}. Nothing was done.`;
  }
  return undefined;
}

/**
 * Removes every active line for `removeKeys` and appends `setEntries` once.
 * Comments and unrelated lines stay; values must be one line, so a pasted
 * newline can never inject a second setting. No value is returned in an error.
 */
export function updateSecretText(
  text: string,
  removeKeys: readonly string[],
  setEntries: Readonly<Record<string, string>>,
): string {
  const drop = new Set(removeKeys);
  const lines = text === '' ? [] : text.replace(/\r\n/g, '\n').split('\n');
  if (lines[lines.length - 1] === '') lines.pop();
  const kept: string[] = [];
  for (const line of lines) {
    const trimmed = line.trim();
    if (trimmed === '' || trimmed.startsWith('#')) {
      kept.push(line);
      continue;
    }
    const eq = trimmed.indexOf('=');
    const key = eq === -1 ? '' : trimmed.slice(0, eq).trim();
    if (key !== '' && drop.has(key)) continue;
    kept.push(line);
  }
  for (const [key, value] of Object.entries(setEntries)) {
    if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(key)) throw new Error('invalid secret setting name');
    if (value === '' || /[\r\n]/.test(value)) {
      throw new Error(`the value for ${key} must be one non-empty line`);
    }
    kept.push(`${key}=${value}`);
  }
  return `${kept.join('\n')}\n`;
}

/** Replaces every known secret value in text before it can reach a log line. */
export function redactSecrets(text: string, secrets: readonly string[]): string {
  let out = text;
  for (const secret of secrets) {
    if (secret === '') continue;
    out = out.split(secret).join('[redacted]');
  }
  return out;
}

function plainMessage(error: unknown): string {
  const message = error instanceof Error ? error.message : String(error);
  return message.split(/\r?\n/)[0] ?? message;
}

function failureLine(output: string): string {
  const lines = output
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line !== '');
  const line =
    lines.find((entry) => /^(?:keeper:|FAILED:|FAIL\s|ERROR\b)/.test(entry)) ??
    lines[lines.length - 1] ??
    'no output';
  return line.replace(/\.$/, '');
}

function startedPid(output: string, mode: 'dry' | 'live'): number | undefined {
  const marker =
    mode === 'live'
      ? 'keeper started in LIVE mode (DRY_RUN=false) (pid '
      : 'keeper started in DRY RUN (DRY_RUN=true) (pid ';
  const at = output.indexOf(marker);
  if (at === -1) return undefined;
  const match = /^(\d+)\)/.exec(output.slice(at + marker.length));
  return match === null ? undefined : Number(match[1]);
}

function aliveHeartbeatAgeMs(output: string): number | undefined {
  if (!/result\s+: ALIVE\b/.test(output)) return undefined;
  const match = /heartbeat age\s+: (\d+) ms/.exec(output);
  return match === null ? undefined : Number(match[1]);
}

async function waitForKeeperAlive(deps: FinishDeps): Promise<{
  status: number | null;
  output: string;
  ageMs?: number;
  reason?: string;
}> {
  const deadline = Date.now() + 10_000;
  let attempt = deps.runKeeperAlive();
  for (;;) {
    const ageMs = attempt.status === 0 ? aliveHeartbeatAgeMs(attempt.output) : undefined;
    if (ageMs !== undefined) return { ...attempt, ageMs };
    const heartbeatNotYet = /heartbeat is UNKNOWN — .*file is missing/.test(attempt.output);
    if (!heartbeatNotYet || Date.now() >= deadline) {
      return {
        ...attempt,
        reason: failureLine(attempt.output),
      };
    }
    await new Promise((resolve) => setTimeout(resolve, 500));
    attempt = deps.runKeeperAlive();
  }
}

type OwnerKeyResult = { ok: true; key: Hex } | { ok: false; refusal: string };

async function readOwnerKeyForSend(deps: FinishDeps, secrets: string[]): Promise<OwnerKeyResult> {
  const read = deps.readOwnerKeystore();
  if (read.unsafe !== undefined) {
    return { ok: false, refusal: `${read.unsafe}. Nothing was sent and nothing was written.` };
  }
  if (read.body !== undefined) {
    const password = (await deps.readSecret('Owner keystore password (hidden): ')).trim();
    if (password === '') {
      return { ok: false, refusal: 'no owner keystore password was typed. Nothing was sent and nothing was written.' };
    }
    secrets.push(password);
    let opened: { privateKey: Hex; address: string };
    try {
      opened = deps.decryptOwnerKeystore(read.body, password);
    } catch (error) {
      return {
        ok: false,
        refusal: `the owner keystore could not be opened: ${plainMessage(error)}. Nothing was sent and nothing was written.`,
      };
    }
    if (opened.address.toLowerCase() !== FINISH_OWNER.toLowerCase()) {
      return {
        ok: false,
        refusal: `that keystore controls ${opened.address}, not the owner ${FINISH_OWNER}. Nothing was sent and nothing was written.`,
      };
    }
    secrets.push(opened.privateKey);
    return { ok: true, key: opened.privateKey };
  }
  const raw = await deps.readSecret('Owner private key (hidden; paste or type, then Enter): ');
  let key: Hex | undefined;
  try {
    key = deps.parsePrivateKey(raw, 'OWNER_KEY');
  } catch (error) {
    return {
      ok: false,
      refusal: `owner key refused: ${plainMessage(error)}. Nothing was sent and nothing was written.`,
    };
  }
  if (key === undefined) {
    return { ok: false, refusal: 'no owner key was typed. Nothing was sent and nothing was written.' };
  }
  secrets.push(key);
  const address = deps.addressOf(key);
  if (address.toLowerCase() !== FINISH_OWNER.toLowerCase()) {
    return {
      ok: false,
      refusal: `that key controls ${address}, not the owner ${FINISH_OWNER}. Nothing was sent and nothing was written.`,
    };
  }
  return { ok: true, key };
}

/**
 * Runs the finish flow and returns 0 on success or 1 on any failed check.
 * Every side effect goes through `deps`, so the order and refusals are testable
 * without a phone terminal or a live mainnet transaction.
 */
export async function runFinishMainnet(deps: FinishDeps): Promise<number> {
  const secrets: string[] = [];
  const logLine = (line: string): void => {
    const clean = redactSecrets(line, secrets);
    for (const part of clean.split(/\r?\n/)) deps.log(part);
  };
  const logBlock = (text: string): void => {
    if (text.trim() !== '') logLine(text.trimEnd());
  };
  const fail = (message: string): number => {
    logLine(`finish: ${message}`);
    return 1;
  };

  try {
    const envRefusal = finishEnvRefusal(deps.env);
    if (envRefusal !== undefined) return fail(envRefusal);
    const mode = finishMode(deps.env);
    logLine(
      `finish: mode ${
        mode.live
          ? `LIVE (will send at most ${formatEther(FINISH_MAX_SEND_WEI)} ETH and write the phone env)`
          : 'DRY RUN (no key prompt, no secret file write, no transaction send)'
      }`,
    );
    const deployKeyEnvRefusal = deployKeyProcessRefusal(deps.env);
    if (deployKeyEnvRefusal !== undefined) return fail(deployKeyEnvRefusal);

    const identity = await deps.readChainIdentity();
    const refusal = identityRefusal(identity);
    if (refusal !== undefined) return fail(refusal);
    logLine(`finish: chain ${identity.chainId} (Ethereum mainnet) — OK`);
    logLine(`finish: contract ${FINISH_CONTRACT} — ${identity.codeBytes ?? 0} bytes of code — OK`);
    logLine(`finish: owner ${identity.owner} — OK`);
    logLine(`finish: operator ${identity.operator} — OK`);

    const balances = await deps.readBalances();
    const plan = planFunding({
      ownerBalanceWei: balances.ownerBalanceWei,
      operatorBalanceWei: balances.operatorBalanceWei,
      gasPriceWei: balances.gasPriceWei,
    });
    logLine(`finish: owner balance ${balances.ownerBalanceWei} wei (${formatEther(balances.ownerBalanceWei)} ETH) at ${FINISH_OWNER}`);
    logLine(`finish: operator balance ${balances.operatorBalanceWei} wei (${formatEther(balances.operatorBalanceWei)} ETH) at ${FINISH_OPERATOR}`);
    logLine(
      plan.sendWei === 0n
        ? `finish: owner needs 0 wei = 0 wei send + 0 wei gas (operator already holds ${balances.operatorBalanceWei} wei, at or above the ${plan.targetWei} wei target; nothing will be sent)`
        : `finish: owner needs ${plan.requiredOwnerWei} wei = ${plan.sendWei} wei send + ${plan.gasWei} wei gas reserve (${FINISH_TRANSFER_GAS} gas x ${balances.gasPriceWei} wei gas price) toward the ${plan.targetWei} wei target (${formatEther(plan.targetWei)} ETH)`,
    );
    logLine(`finish: funding plan: send ${plan.sendWei} wei from owner to operator (at most ${plan.maxSendWei} wei)`);
    if (plan.shortfallWei > 0n) {
      return fail(
        `STOP — owner balance is short by ${plan.shortfallWei} wei: holds ${balances.ownerBalanceWei} wei, needs ${plan.requiredOwnerWei} wei (${plan.sendWei} wei send + ${plan.gasWei} wei gas). Fund ${FINISH_OWNER} first. Nothing was sent and nothing was written.`,
      );
    }
    logLine('finish: owner balance check — OK');

    if (mode.live && plan.sendWei > 0n) {
      const pending = await deps.readFundingPending();
      if (pending.pending) {
        return fail(
          `a prior funding transaction from ${FINISH_OWNER} is still pending${pending.detail === undefined ? '' : ` (${pending.detail})`}; wait for it to confirm before running again. Nothing was sent and nothing was written.`,
        );
      }
    }

    if (mode.dryRun) {
      logLine(
        `finish: step 1 — operator key: hidden prompt; require address ${FINISH_OPERATOR}; write PRIVATE_KEY to ${deps.userSecretsFile} at mode 600; remove KEYSTORE_FILE, KEYSTORE_PASSWORD and KEYSTORE_PASSWORD_FILE.`,
      );
      logLine(
        `finish: step 2 — funding: send ${plan.sendWei} wei from owner ${FINISH_OWNER} to operator ${FINISH_OPERATOR} (target ${formatEther(plan.targetWei)} ETH; at most ${formatEther(plan.maxSendWei)} ETH).`,
      );
      logLine(
        `finish: step 3 — webhook: hidden token prompt; write KEEPER_WEBHOOK_URL=${FINISH_WEBHOOK_URL} and KEEPER_WEBHOOK_TOKEN to ${deps.userSecretsFile} at mode 600. The value is never printed.`,
      );
      logLine(
        'finish: step 4 — readiness: run preflight, print each row, require PASS 40/40, then keeper start in DRY RUN, keeper:alive and the finish report.',
      );
      logLine(
        'finish: DRY_RUN=1 — no key prompt, no secret file write, no transaction send; the dry keeper writes only its own lock, heartbeat, state and log files.',
      );
      const preflight = deps.runPreflight();
      logBlock(preflight.output);
      const readiness = parseReadiness(preflight.output);
      const readinessFailure = readinessRefusal(readiness);
      if (readinessFailure !== undefined) {
        return fail(`readiness check refused: ${readinessFailure}. The keeper was not started.`);
      }
      if (preflight.status !== 0) {
        return fail(
          `readiness check failed: preflight exited with status ${preflight.status ?? 'null'}. The keeper was not started.`,
        );
      }
      logLine(`finish: readiness gate — OK: ${readiness.line ?? ''}`);
      logLine(
        'finish: keeper start plan — start the keeper in DRY RUN (DRY_RUN=true) with the baked mainnet env; no live mode and no signing.',
      );
      const dryStart = deps.runKeeperDry();
      logBlock(dryStart.output);
      const dryPid = dryStart.status === 0 ? startedPid(dryStart.output, 'dry') : undefined;
      if (dryPid === undefined) {
        return fail(
          `keeper start failed: ${failureLine(dryStart.output)}. The keeper liveness check was not run.`,
        );
      }
      logLine(`finish: keeper start — OK: DRY RUN (DRY_RUN=true), pid ${dryPid}.`);
      const liveness = await waitForKeeperAlive(deps);
      logBlock(liveness.output);
      if (liveness.ageMs === undefined) {
        const stop = deps.runKeeperStop();
        logBlock(stop.output);
        return fail(
          `keeper liveness check failed: ${liveness.reason ?? 'no ALIVE heartbeat age line'}. ${
            stop.status === 0 ? 'The dry keeper was stopped and its lock released.' : 'The dry keeper stop also failed.'
          }`,
        );
      }
      logLine(
        `finish: keeper liveness — ALIVE: pid ${dryPid}, heartbeat age ${liveness.ageMs} ms, mode DRY RUN.`,
      );
      const dryStop = deps.runKeeperStop();
      logBlock(dryStop.output);
      if (dryStop.status !== 0) {
        return fail(`dry keeper stop failed: ${failureLine(dryStop.output)}.`);
      }
      logLine('finish: dry keeper stop — OK: dry keeper stopped and lock released.');
      logLine(
        `finish: report — DRY RUN complete: readiness ${readiness.line ?? ''}, keeper started in DRY RUN (pid ${dryPid}), liveness ALIVE (heartbeat age ${liveness.ageMs} ms), dry keeper stopped; no key was read, no secret file was written, no transaction was sent.`,
      );
      return 0;
    }

    // Validate every secret in memory before moving money. The writes below
    // happen only after the funding transaction succeeds. Saved values from
    // the user secrets file are reused when valid; a missing or refused value
    // prompts for that value only. RESET_KEYS or --reset-keys forces prompts.
    logLine(
      `finish: step 1 — operator key: require address ${FINISH_OPERATOR}; reuse the saved key in ${deps.userSecretsFile} when valid, otherwise hidden prompt; write PRIVATE_KEY to ${deps.userSecretsFile} at mode 600; remove KEYSTORE_FILE, KEYSTORE_PASSWORD and KEYSTORE_PASSWORD_FILE.`,
    );
    logLine(
      `finish: step 2 — funding: send ${plan.sendWei} wei from owner ${FINISH_OWNER} to operator ${FINISH_OPERATOR} (target ${formatEther(plan.targetWei)} ETH; at most ${formatEther(plan.maxSendWei)} ETH).`,
    );
    logLine(
      `finish: step 3 — webhook: reuse the saved relay token and webhook URL in ${deps.userSecretsFile} when valid, otherwise hidden prompt; write KEEPER_WEBHOOK_URL and KEEPER_WEBHOOK_TOKEN to ${deps.userSecretsFile} at mode 600. The token value is never printed.`,
    );
    logLine(
      'finish: step 4 — readiness: run preflight, print each row, require PASS 40/40, then keeper live and verify status and live log.',
    );
    const resetKeys = finishResetKeys(deps.env);
    const saved = readSavedFinishSecrets(deps.readSavedSecrets());
    if (resetKeys) {
      logLine('finish: RESET_KEYS is set; prompting for the operator key and relay token again.');
      logLine('finish: RESET_KEYS is set; replacing the webhook URL with the fixed relay webhook URL.');
    }

    let operatorKey: Hex | undefined;
    if (!resetKeys) {
      const savedOperator = saved.operatorKeyRaw?.trim() ?? '';
      if (savedOperator === '') {
        logLine('finish: saved operator key is missing; replacing it with a prompt.');
      } else {
        let parsedSaved: Hex | undefined;
        let savedKeyError: { error: string } | undefined;
        try {
          parsedSaved = deps.parsePrivateKey(savedOperator, 'PRIVATE_KEY');
        } catch (err) {
          savedKeyError = {
            error: err instanceof Error ? err.message.split('\n')[0] ?? String(err) : String(err),
          };
          parsedSaved = undefined;
        }
        if (parsedSaved === undefined) {
          logLine(
            `finish: saved operator key is not valid${savedKeyError === undefined ? '' : ` (${savedKeyError.error})`}: it is not a private key; replacing it with a prompt.`,
          );
        } else {
          secrets.push(parsedSaved);
          const savedAddress = deps.addressOf(parsedSaved);
          if (savedAddress.toLowerCase() === FINISH_OPERATOR.toLowerCase()) {
            operatorKey = parsedSaved;
            logLine(
              `finish: using saved operator key for ${FINISH_OPERATOR.slice(0, 6)}...${FINISH_OPERATOR.slice(-4)}`,
            );
          } else {
            logLine(
              `finish: saved operator key is not valid: it controls ${savedAddress}, not the operator ${FINISH_OPERATOR}; replacing it with a prompt.`,
            );
          }
        }
      }
    }
    if (operatorKey === undefined) {
      const typedOperator = await deps.readSecret('Operator private key (hidden; paste or type, then Enter): ');
      try {
        operatorKey = deps.parsePrivateKey(typedOperator, 'PRIVATE_KEY');
      } catch (error) {
        return fail(
          `operator key refused: ${plainMessage(error)}. Nothing was sent and nothing was written.`,
        );
      }
      if (operatorKey === undefined) {
        return fail('no operator key was typed. Nothing was sent and nothing was written.');
      }
      secrets.push(operatorKey);
    }
    const operatorAddress = deps.addressOf(operatorKey);
    if (operatorAddress.toLowerCase() !== FINISH_OPERATOR.toLowerCase()) {
      return fail(
        `that key controls ${operatorAddress}, not the operator ${FINISH_OPERATOR}. Nothing was sent and nothing was written.`,
      );
    }

    let token: string | undefined;
    let webhookUrl: string | undefined;
    const savedToken = saved.token?.trim() ?? '';
    const savedWebhookUrl = saved.url?.trim() ?? '';
    if (!resetKeys) {
      if (savedToken === '') {
        logLine('finish: saved relay token is missing; replacing it with a prompt.');
      } else if (/\s/.test(savedToken)) {
        logLine('finish: saved relay token is not valid: it contains whitespace; replacing it with a prompt.');
      } else {
        token = savedToken;
        secrets.push(token);
        logLine('finish: using saved relay token');
      }
      if (savedWebhookUrl === '') {
        webhookUrl = FINISH_WEBHOOK_URL;
        logLine('finish: saved relay webhook URL is missing; replacing it with the fixed relay webhook URL.');
      } else if (!isValidWebhookUrl(savedWebhookUrl)) {
        logLine(
          'finish: saved relay webhook URL is not valid: it is not a valid http or https URL; replacing it with a prompt.',
        );
      } else {
        webhookUrl = savedWebhookUrl;
        secrets.push(webhookUrl);
        logLine('finish: using saved relay webhook URL');
      }
    } else {
      webhookUrl = FINISH_WEBHOOK_URL;
    }
    if (token === undefined) {
      const typedToken = (await deps.readSecret('Relay keeper token (hidden; paste or type, then Enter): ')).trim();
      if (typedToken === '') {
        return fail('no relay keeper token was typed. Nothing was sent and nothing was written.');
      }
      if (/\s/.test(typedToken)) {
        return fail(
          'the relay keeper token must be one value with no spaces or newlines. Nothing was sent and nothing was written.',
        );
      }
      secrets.push(typedToken);
      token = typedToken;
    }
    if (webhookUrl === undefined) {
      const typedUrl = (await deps.readSecret('Relay keeper webhook URL (hidden; paste or type, then Enter): ')).trim();
      if (typedUrl === '') {
        return fail('no relay keeper webhook URL was typed. Nothing was sent and nothing was written.');
      }
      if (!isValidWebhookUrl(typedUrl)) {
        return fail(
          'the relay keeper webhook URL must be a valid http or https URL with no spaces. Nothing was sent and nothing was written.',
        );
      }
      webhookUrl = typedUrl;
      secrets.push(webhookUrl);
    }

    let ownerKey: Hex | undefined;
    if (plan.sendWei > 0n) {
      const owner = await readOwnerKeyForSend(deps, secrets);
      if (!owner.ok) return fail(owner.refusal);
      ownerKey = owner.key;
    }

    if (plan.sendWei > 0n) {
      if (ownerKey === undefined) return fail('no owner key is available for the funding step. Nothing was sent.');
      const sent = await deps.sendFunding({
        ownerKey,
        to: FINISH_OPERATOR,
        valueWei: plan.sendWei,
        gasLimit: FINISH_TRANSFER_GAS,
        gasPriceWei: balances.gasPriceWei,
      });
      if (sent.status !== 'success') {
        return fail(`funding transaction ${sent.hash} failed (${sent.status}). No secret was written.`);
      }
      const after = await deps.readOperatorBalance();
      if (after < plan.targetWei) {
        return fail(
          `operator balance after funding is ${after} wei, below the ${formatEther(plan.targetWei)} ETH target ${plan.targetWei} wei. No secret was written.`,
        );
      }
      logLine(
        `finish: step 2 — sent ${plan.sendWei} wei from owner to operator ${FINISH_OPERATOR}; tx ${sent.hash}; operator balance now ${after} wei (${formatEther(after)} ETH).`,
      );
    } else {
      logLine(
        `finish: step 2 — operator already holds ${balances.operatorBalanceWei} wei (at or above the ${plan.targetWei} wei target); nothing was sent.`,
      );
    }

    const operatorWrite = deps.writeSecretUpdate((current) =>
      updateSecretText(
        current,
        [
          'OPERATER_OF_KEEPER_PRIVATE_KEY',
          'PRIVATE_KEY',
          'KEYSTORE_FILE',
          'KEYSTORE_PASSWORD',
          'KEYSTORE_PASSWORD_FILE',
        ],
        { OPERATER_OF_KEEPER_PRIVATE_KEY: operatorKey },
      ),
    );
    logLine(
      `finish: step 1 — wrote PRIVATE_KEY for ${operatorAddress} to ${operatorWrite.file} (mode ${operatorWrite.mode.toString(8)}); removed old keeper keystore names. Key not printed.`,
    );

    const webhookWrite = deps.writeSecretUpdate((current) =>
      updateSecretText(current, ['KEEPER_WEBHOOK_URL', 'KEEPER_WEBHOOK_TOKEN', 'RELAY_KEEPER_TOKEN'], {
        KEEPER_WEBHOOK_URL: webhookUrl,
        KEEPER_WEBHOOK_TOKEN: token,
        RELAY_KEEPER_TOKEN: token,
      }),
    );
    logLine(
      `finish: step 3 — wrote KEEPER_WEBHOOK_URL and KEEPER_WEBHOOK_TOKEN to ${webhookWrite.file} (mode ${webhookWrite.mode.toString(8)}); values not printed.`,
    );

    const deployKeyCleanup = deps.cleanDeployKeyFiles();
    for (const note of deployKeyCleanup.notes) logLine(note);
    if (deployKeyCleanup.refusal !== undefined) return fail(deployKeyCleanup.refusal);
    deps.loadSecretsIntoEnv();

    const preflight = deps.runPreflight();
    logBlock(preflight.output);
    const readiness = parseReadiness(preflight.output);
    const readinessFailure = readinessRefusal(readiness);
    if (readinessFailure !== undefined) {
      return fail(`readiness check refused: ${readinessFailure}. The keeper was not started.`);
    }
    if (preflight.status !== 0) {
      return fail(
        `readiness check failed: preflight exited with status ${preflight.status ?? 'null'}. The keeper was not started.`,
      );
    }
    logLine(`finish: readiness gate — OK: ${readiness.line ?? ''}`);
    logLine(
      'finish: keeper start plan — start the keeper in LIVE mode (DRY_RUN=false) with the operator key loaded; funding was checked above.',
    );

    const live = deps.runKeeperLive();
    logBlock(live.output);
    if (live.status !== 0) {
      return fail(`keeper live exited with status ${live.status ?? 'null'}.`);
    }

    const status = deps.runKeeperStatus();
    logBlock(status.output);
    const pidMatch = /UP — pid (\d+)/.exec(status.output);
    if (pidMatch === null) {
      return fail('keeper live check failed: keeper status does not show UP — pid <number>.');
    }
    const livePid = Number(pidMatch[1]);
    if (!/READY — readiness PASS 40\/40 and the operator is funded/.test(status.output)) {
      return fail('keeper live check failed: keeper status does not show READY — readiness PASS 40/40 and the operator is funded.');
    }

    const keeperLog = redactSecrets(deps.readKeeperLog(), secrets);
    if (!keeperLog.includes('keeper starting') || !keeperLog.includes('"mode":"LIVE"')) {
      return fail('keeper live check failed: the live log does not show keeper starting with "mode":"LIVE".');
    }

    const liveness = await waitForKeeperAlive(deps);
    logBlock(liveness.output);
    if (liveness.ageMs === undefined) {
      return fail(`keeper liveness check failed: ${liveness.reason ?? 'no ALIVE heartbeat age line'}.`);
    }
    logLine(
      `finish: keeper liveness — ALIVE: pid ${livePid}, heartbeat age ${liveness.ageMs} ms, mode LIVE.`,
    );
    logLine(
      `finish: report — LIVE complete: readiness ${readiness.line ?? ''}, keeper UP (pid ${livePid}), liveness ALIVE (heartbeat age ${liveness.ageMs} ms), log shows mode LIVE; all four steps are complete.`,
    );
    return 0;
  } catch (error) {
    return fail(`stopped: ${plainMessage(error)}`);
  }
}
