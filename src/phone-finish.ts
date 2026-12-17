/**
 * Rules for the one-paste phone command that finishes the mainnet keeper.
 *
 * The command is read-only unless LIVE=1 is set. Before any prompt, any write
 * or any send it checks chain id 1, the contract code, the owner and the
 * operator addresses, and requires the owner to hold 0.125 ETH plus the gas
 * reserve. A short owner balance stops with the exact shortfall in wei.
 *
 * In live mode the funding transaction is sent first (at most 0.125 ETH), then
 * the operator key and the webhook pair are written to the phone secret file at
 * mode 600, then readiness must be PASS 40/40 before keeper live starts. A key,
 * password or token is never printed or returned in a log line.
 */
import { formatEther, parseEther, type Hex } from 'viem';
import { parseReadiness, readinessRefusal } from './phone-command.js';

export const FINISH_CHAIN_ID = 1;
export const FINISH_CONTRACT = '0xeD36Fb8eb38804bf3E9685aeEc9190E36BDeC0Fa' as const;
export const FINISH_OWNER = '0xbdf5cC5F73e81E5BE2d495f04BAc1A864372407a' as const;
export const FINISH_OPERATOR = '0x7e0E77002DDb8482707086F9e3d97c8F9cd1350f' as const;
export const FINISH_WEBHOOK_URL = 'https://honeycomb-relay.chronos707.workers.dev/keeper';
export const FINISH_TARGET_WEI = parseEther('0.125');
export const FINISH_MAX_SEND_WEI = FINISH_TARGET_WEI;
export const FINISH_TRANSFER_GAS = 21_000n;

export type FinishSecretName = 'PRIVATE_KEY' | 'OWNER_KEY';

export interface ChainIdentity {
  chainId: number;
  codeBytes?: number;
  owner?: string;
  operator?: string;
}

export interface FundingPlanInput {
  ownerBalanceWei: bigint;
  operatorBalanceWei: bigint;
  gasPriceWei: bigint;
  targetWei?: bigint;
  maxSendWei?: bigint;
  transferGas?: bigint;
}

export interface FundingPlan {
  targetWei: bigint;
  maxSendWei: bigint;
  gasWei: bigint;
  requiredOwnerWei: bigint;
  shortfallWei: bigint;
  sendWei: bigint;
  ownerSufficient: boolean;
  operatorAlreadyFunded: boolean;
}

export interface OwnerKeystoreRead {
  file: string;
  body?: string;
  unsafe?: string;
}

export interface FinishDeps {
  env: NodeJS.ProcessEnv;
  userSecretsFile: string;
  ownerKeystoreFile: string;
  readSecret(label: string): Promise<string>;
  readOwnerKeystore(): OwnerKeystoreRead;
  decryptOwnerKeystore(body: string, password: string): { privateKey: Hex; address: string };
  parsePrivateKey(raw: string, name: FinishSecretName): Hex | undefined;
  addressOf(key: Hex): string;
  readChainIdentity(): Promise<ChainIdentity>;
  readBalances(): Promise<{ ownerBalanceWei: bigint; operatorBalanceWei: bigint; gasPriceWei: bigint }>;
  sendFunding(input: {
    ownerKey: Hex;
    to: string;
    valueWei: bigint;
    gasLimit: bigint;
    gasPriceWei: bigint;
  }): Promise<{ hash: string; status: 'success' | 'reverted' }>;
  readOperatorBalance(): Promise<bigint>;
  writeSecretUpdate(update: (current: string) => string): { file: string; mode: number };
  loadSecretsIntoEnv(): void;
  runPreflight(): { status: number | null; output: string };
  runKeeperLive(): { status: number | null; output: string };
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

export function planFunding(input: FundingPlanInput): FundingPlan {
  const targetWei = input.targetWei ?? FINISH_TARGET_WEI;
  const maxSendWei = input.maxSendWei ?? FINISH_MAX_SEND_WEI;
  const transferGas = input.transferGas ?? FINISH_TRANSFER_GAS;
  if (
    input.ownerBalanceWei < 0n ||
    input.operatorBalanceWei < 0n ||
    input.gasPriceWei < 0n ||
    targetWei < 0n ||
    transferGas < 0n
  ) {
    throw new Error('funding inputs cannot be negative');
  }
  if (maxSendWei > FINISH_MAX_SEND_WEI) {
    throw new Error('the send cap cannot be above 0.125 ETH');
  }
  if (maxSendWei < 0n) throw new Error('the send cap cannot be negative');
  const gasWei = transferGas * input.gasPriceWei;
  const requiredOwnerWei = targetWei + gasWei;
  const shortfallWei = input.ownerBalanceWei >= requiredOwnerWei ? 0n : requiredOwnerWei - input.ownerBalanceWei;
  const gapWei = input.operatorBalanceWei >= targetWei ? 0n : targetWei - input.operatorBalanceWei;
  const sendWei = gapWei > maxSendWei ? maxSendWei : gapWei;
  return {
    targetWei,
    maxSendWei,
    gasWei,
    requiredOwnerWei,
    shortfallWei,
    sendWei,
    ownerSufficient: shortfallWei === 0n,
    operatorAlreadyFunded: gapWei === 0n,
  };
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
          ? 'LIVE (will send at most 0.125 ETH and write the phone env)'
          : 'DRY RUN (reads only; nothing is sent or written)'
      }`,
    );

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
      `finish: owner needs ${plan.requiredOwnerWei} wei = ${plan.targetWei} wei target (0.125 ETH) + ${plan.gasWei} wei gas reserve (${FINISH_TRANSFER_GAS} gas x ${balances.gasPriceWei} wei gas price)`,
    );
    logLine(`finish: funding plan: send ${plan.sendWei} wei from owner to operator (at most ${plan.maxSendWei} wei)`);
    if (plan.shortfallWei > 0n) {
      return fail(
        `STOP — owner balance is short by ${plan.shortfallWei} wei: holds ${balances.ownerBalanceWei} wei, needs ${plan.requiredOwnerWei} wei (${plan.targetWei} wei target + ${plan.gasWei} wei gas). Fund ${FINISH_OWNER} first. Nothing was sent and nothing was written.`,
      );
    }
    logLine('finish: owner balance check — OK');

    logLine(
      `finish: step 1 — operator key: hidden prompt; require address ${FINISH_OPERATOR}; write PRIVATE_KEY to ${deps.userSecretsFile} at mode 600; remove KEYSTORE_FILE, KEYSTORE_PASSWORD and KEYSTORE_PASSWORD_FILE.`,
    );
    logLine(
      `finish: step 2 — funding: send ${plan.sendWei} wei from owner ${FINISH_OWNER} to operator ${FINISH_OPERATOR} (target 0.125 ETH; at most 0.125 ETH).`,
    );
    logLine(
      `finish: step 3 — webhook: hidden token prompt; write KEEPER_WEBHOOK_URL=${FINISH_WEBHOOK_URL} and KEEPER_WEBHOOK_TOKEN to ${deps.userSecretsFile} at mode 600. The value is never printed.`,
    );
    logLine(
      `finish: step 4 — readiness: run preflight, print each row, require PASS 40/40, then keeper live and verify status and live log.`,
    );

    if (mode.dryRun) {
      logLine('finish: DRY_RUN=1 — no key was read, no file was written, no transaction was sent.');
      return 0;
    }

    // Validate every secret in memory before moving money. The writes below
    // happen only after the funding transaction succeeds.
    const typedOperator = await deps.readSecret('Operator private key (hidden; paste or type, then Enter): ');
    let operatorKey: Hex | undefined;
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
    const operatorAddress = deps.addressOf(operatorKey);
    if (operatorAddress.toLowerCase() !== FINISH_OPERATOR.toLowerCase()) {
      return fail(
        `that key controls ${operatorAddress}, not the operator ${FINISH_OPERATOR}. Nothing was sent and nothing was written.`,
      );
    }

    const token = (await deps.readSecret('Relay keeper token (hidden; paste or type, then Enter): ')).trim();
    if (token === '') {
      return fail('no relay keeper token was typed. Nothing was sent and nothing was written.');
    }
    if (/\s/.test(token)) {
      return fail(
        'the relay keeper token must be one value with no spaces or newlines. Nothing was sent and nothing was written.',
      );
    }
    secrets.push(token);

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
          `operator balance after funding is ${after} wei, below the 0.125 ETH target ${plan.targetWei} wei. No secret was written.`,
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
        ['PRIVATE_KEY', 'KEYSTORE_FILE', 'KEYSTORE_PASSWORD', 'KEYSTORE_PASSWORD_FILE'],
        { PRIVATE_KEY: operatorKey },
      ),
    );
    logLine(
      `finish: step 1 — wrote PRIVATE_KEY for ${operatorAddress} to ${operatorWrite.file} (mode ${operatorWrite.mode.toString(8)}); removed old keeper keystore names. Key not printed.`,
    );

    const webhookWrite = deps.writeSecretUpdate((current) =>
      updateSecretText(current, ['KEEPER_WEBHOOK_URL', 'KEEPER_WEBHOOK_TOKEN'], {
        KEEPER_WEBHOOK_URL: FINISH_WEBHOOK_URL,
        KEEPER_WEBHOOK_TOKEN: token,
      }),
    );
    logLine(
      `finish: step 3 — wrote KEEPER_WEBHOOK_URL and KEEPER_WEBHOOK_TOKEN to ${webhookWrite.file} (mode ${webhookWrite.mode.toString(8)}); values not printed.`,
    );

    deps.loadSecretsIntoEnv();

    const preflight = deps.runPreflight();
    logBlock(preflight.output);
    const readiness = parseReadiness(preflight.output);
    const readinessFailure = readinessRefusal(readiness);
    if (readinessFailure !== undefined) {
      return fail(`readiness check refused: ${readinessFailure}. The keeper was not started.`);
    }

    const live = deps.runKeeperLive();
    logBlock(live.output);
    if (live.status !== 0) {
      return fail(`keeper live exited with status ${live.status ?? 'null'}.`);
    }

    const status = deps.runKeeperStatus();
    logBlock(status.output);
    if (!/UP — pid \d+/.test(status.output)) {
      return fail('keeper live check failed: keeper status does not show UP — pid <number>.');
    }
    if (!/READY — readiness PASS 40\/40 and the operator is funded/.test(status.output)) {
      return fail('keeper live check failed: keeper status does not show READY — readiness PASS 40/40 and the operator is funded.');
    }

    const keeperLog = redactSecrets(deps.readKeeperLog(), secrets);
    if (!keeperLog.includes('keeper starting') || !keeperLog.includes('"mode":"LIVE"')) {
      return fail('keeper live check failed: the live log does not show keeper starting with "mode":"LIVE".');
    }

    logLine('finish: step 4 — keeper is UP, readiness PASS 40/40 and the log shows LIVE. All four steps are complete.');
    return 0;
  } catch (error) {
    return fail(`stopped: ${plainMessage(error)}`);
  }
}
