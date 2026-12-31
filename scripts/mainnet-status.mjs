#!/usr/bin/env node
// PURPOSE: Operator script that runs mainnet status for aave-keeper-base.
/**
 * Read-only status for the Ethereum mainnet finish path.
 *
 *   npm run status:mainnet
 *   node scripts/mainnet-status.mjs
 *
 * Prints chain id and block, the contract owner and exact owner balance in wei,
 * the contract operator, operator balance in wei and nonce, the 0.005 ETH
 * finish target with the exact owner requirement (only the send plus gas, zero
 * when the operator already holds the target) and shortfall in wei, and the
 * readiness pass and fail counts with each failing row name. Every value line names the source URL and
 * the UTC time and the PT time it was read.
 *
 * The funding arithmetic comes from `src/finish-plan.mjs`, the same helper the
 * finish command uses. This command never signs, never sends, writes no file
 * and holds no key. Any failed read prints FAILED with the reason and exits 1.
 */
import { spawnSync } from 'node:child_process';
import { formatLosAngelesPst } from './borrower-buckets-lib.mjs';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { decodeFunctionResult, encodeFunctionData, formatEther, getAddress, parseAbi } from 'viem';
import {
  FINISH_CHAIN_ID,
  FINISH_CONTRACT,
  FINISH_OPERATOR,
  FINISH_OWNER,
  FINISH_TRANSFER_GAS,
  mainnetPreflightEnv,
  planFunding,
} from '../src/finish-plan.mjs';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const DEFAULT_RPC_URL = 'https://ethereum-rpc.publicnode.com';
const ROLES_ABI = parseAbi([
  'function owner() view returns (address)',
  'function operator() view returns (address)',
]);
const OWNER_CALLDATA = encodeFunctionData({ abi: ROLES_ABI, functionName: 'owner' });
const OPERATOR_CALLDATA = encodeFunctionData({ abi: ROLES_ABI, functionName: 'operator' });
const LABEL_WIDTH = 21;

/** A UTC time in the format every status line shows. */
export function formatUtc(date) {
  const iso = date.toISOString();
  return `${iso.slice(0, 10)} ${iso.slice(11, 19)} UTC`;
}

/** The same instant in UTC and Pacific time; the policy reports both. */
export function formatWhen(date) {
  return `${formatUtc(date)} (${formatLosAngelesPst(date)})`;
}

/**
 * The URL a line may show. A paid RPC URL can carry a key in its path or query,
 * so only scheme and host are shown when a path, query or user info is present.
 */
export function displayRpcUrl(url) {
  try {
    const parsed = new URL(url);
    const hasPath = parsed.pathname !== '' && parsed.pathname !== '/';
    if (parsed.username !== '' || parsed.password !== '' || parsed.search !== '' || parsed.hash !== '' || hasPath) {
      return `${parsed.protocol}//${parsed.host}/[redacted]`;
    }
    return `${parsed.protocol}//${parsed.host}`;
  } catch (error) {
    const reason = `(invalid URL — error: ${firstLine(error)})`;
    return reason;
  }
}

/** The readiness verdict, pass and fail counts, and failing row names from preflight output. */
export function parseReadinessSummary(output) {
  let state = 'UNKNOWN';
  let passed = 0;
  let total = 0;
  let skipped = 0;
  let line;
  const failed = [];
  for (const rawLine of output.split(/\r?\n/)) {
    const trimmed = rawLine.trim();
    const verdict = /^READINESS:\s+(PASS|FAIL)\s+(\d+)\/(\d+)(?:\s+\((\d+)\s+skipped\))?/.exec(trimmed);
    if (verdict !== null) {
      state = verdict[1] === 'PASS' ? 'PASS' : 'FAIL';
      passed = Number(verdict[2]);
      total = Number(verdict[3]);
      skipped = verdict[4] === undefined ? 0 : Number(verdict[4]);
      line = trimmed;
      continue;
    }
    const fail = /^FAIL\s{2,}(.+)$/.exec(trimmed);
    if (fail !== null && fail[1] !== undefined) {
      const name = (fail[1].split(/\s{2,}/)[0] ?? trimmed).trim();
      failed.push(name);
    }
  }
  return { state, passed, total, skipped, line, failed };
}

function firstLine(error) {
  const text = error instanceof Error ? error.message : String(error);
  return text.split(/\r?\n/)[0] ?? text;
}

export function resolveRpcUrl(env) {
  const raw = env.RPC_URL?.trim() ?? '';
  const url = raw === '' ? DEFAULT_RPC_URL : raw;
  if (url.includes(',')) {
    throw new Error('RPC_URL must be one URL for this command, not a comma-separated list');
  }
  if (
    !/^https:\/\/[^\s]+$/.test(url) &&
    !/^http:\/\/(127\.0\.0\.1|localhost)(:\d+)?(\/[^\s]*)?$/.test(url)
  ) {
    throw new Error('RPC_URL must be an https URL (a local http URL is accepted only for tests)');
  }
  return url;
}

export async function rpc(url, method, params) {
  try {
    const response = await fetch(url, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }),
      signal: AbortSignal.timeout(15_000),
    });
    if (!response.ok) {
      return { ok: false, error: `HTTP ${response.status} ${response.statusText}`.trim(), readAt: new Date() };
    }
    const payload = await response.json();
    if (payload?.error !== undefined) {
      const message = typeof payload.error.message === 'string' ? payload.error.message : 'RPC error';
      return { ok: false, error: message, readAt: new Date() };
    }
    if (payload?.result === undefined) {
      return { ok: false, error: `${method} returned no result`, readAt: new Date() };
    }
    return { ok: true, result: payload.result, readAt: new Date() };
  } catch (error) {
    return { ok: false, error: firstLine(error), readAt: new Date() };
  }
}

export function parseHexQuantity(value, label) {
  if (typeof value !== 'string' || !/^0x[0-9a-fA-F]+$/.test(value)) {
    throw new Error(`${label} returned an invalid quantity`);
  }
  return BigInt(value);
}

export async function readQuantity(url, method, params, label) {
  const call = await rpc(url, method, params);
  if (!call.ok) return call;
  try {
    return { ok: true, value: parseHexQuantity(call.result, label), readAt: call.readAt };
  } catch (error) {
    return { ok: false, error: firstLine(error), readAt: call.readAt };
  }
}

export async function readRole(url, functionName) {
  const data = functionName === 'owner' ? OWNER_CALLDATA : OPERATOR_CALLDATA;
  const call = await rpc(url, 'eth_call', [{ to: FINISH_CONTRACT, data }, 'latest']);
  if (!call.ok) return call;
  try {
    const decoded = decodeFunctionResult({ abi: ROLES_ABI, functionName, data: call.result });
    if (typeof decoded !== 'string') throw new Error(`${functionName}() did not return an address`);
    return { ok: true, value: getAddress(decoded), readAt: call.readAt };
  } catch (error) {
    return { ok: false, error: `${functionName}() returned an unreadable address: ${firstLine(error)}`, readAt: call.readAt };
  }
}

function runPreflight(rpcUrl) {
  const env = mainnetPreflightEnv(process.env, rpcUrl);
  const result = spawnSync(process.execPath, ['--import', 'tsx', 'scripts/preflight.ts'], {
    cwd: ROOT,
    env,
    encoding: 'utf8',
    timeout: 120_000,
    maxBuffer: 16 * 1024 * 1024,
  });
  const output = `${result.stdout ?? ''}${result.stderr ?? ''}`;
  if (result.error !== undefined) {
    return { ok: false, error: result.error.message, output, status: result.status };
  }
  return { ok: true, output, status: result.status };
}

function statusLine(label, value, source, readAt) {
  return `${label.padEnd(LABEL_WIDTH)}: ${value} — source ${source} — read ${formatWhen(readAt)}`;
}

function latestDate(...dates) {
  return dates.reduce((latest, date) => (date.getTime() > latest.getTime() ? date : latest), dates[0] ?? new Date());
}

async function main() {
  let rpcUrl;
  try {
    rpcUrl = resolveRpcUrl(process.env);
  } catch (error) {
    console.error(`mainnet-status: FAILED — ${firstLine(error)}`);
    process.exitCode = 1;
    return;
  }
  const source = displayRpcUrl(rpcUrl);
  const lines = [];
  let failed = false;
  const add = (label, value, readAt, lineSource = source) => {
    lines.push(statusLine(label, value, lineSource, readAt));
  };

  const [chainIdRead, blockRead] = await Promise.all([
    readQuantity(rpcUrl, 'eth_chainId', [], 'eth_chainId'),
    readQuantity(rpcUrl, 'eth_blockNumber', [], 'eth_blockNumber'),
  ]);

  if (chainIdRead.ok) {
    const chainId = Number(chainIdRead.value);
    if (chainId === FINISH_CHAIN_ID) {
      add('chain id', `${chainId} (Ethereum mainnet)`, chainIdRead.readAt);
    } else {
      failed = true;
      add('chain id', `FAILED — RPC chain id is ${chainId}, expected ${FINISH_CHAIN_ID} (Ethereum mainnet)`, chainIdRead.readAt);
    }
  } else {
    failed = true;
    add('chain id', `FAILED — ${chainIdRead.error}`, chainIdRead.readAt);
  }
  if (blockRead.ok) {
    add('block', blockRead.value.toString(), blockRead.readAt);
  } else {
    failed = true;
    add('block', `FAILED — ${blockRead.error}`, blockRead.readAt);
  }

  const [ownerRole, operatorRole] = await Promise.all([
    readRole(rpcUrl, 'owner'),
    readRole(rpcUrl, 'operator'),
  ]);
  const ownerAddress = ownerRole.ok ? ownerRole.value : undefined;
  const operatorAddress = operatorRole.ok ? operatorRole.value : undefined;
  const [ownerBalance, operatorBalance, operatorNonce, gasPrice] = await Promise.all([
    ownerAddress === undefined
      ? Promise.resolve({ ok: false, error: 'owner() could not be read', readAt: ownerRole.readAt })
      : readQuantity(rpcUrl, 'eth_getBalance', [ownerAddress, 'latest'], 'owner balance'),
    operatorAddress === undefined
      ? Promise.resolve({ ok: false, error: 'operator() could not be read', readAt: operatorRole.readAt })
      : readQuantity(rpcUrl, 'eth_getBalance', [operatorAddress, 'latest'], 'operator balance'),
    operatorAddress === undefined
      ? Promise.resolve({ ok: false, error: 'operator() could not be read', readAt: operatorRole.readAt })
      : readQuantity(rpcUrl, 'eth_getTransactionCount', [operatorAddress, 'latest'], 'operator nonce'),
    readQuantity(rpcUrl, 'eth_gasPrice', [], 'gas price'),
  ]);

  if (ownerRole.ok) {
    const matches = ownerRole.value.toLowerCase() === FINISH_OWNER.toLowerCase();
    if (!matches) failed = true;
    add(
      'owner',
      matches ? ownerRole.value : `${ownerRole.value} — FAILED — expected ${FINISH_OWNER}`,
      ownerRole.readAt,
    );
  } else {
    failed = true;
    add('owner', `FAILED — ${ownerRole.error}`, ownerRole.readAt);
  }
  if (ownerBalance.ok) {
    add('owner balance', `${ownerBalance.value} wei (${formatEther(ownerBalance.value)} ETH at ${ownerAddress})`, ownerBalance.readAt);
  } else {
    failed = true;
    add('owner balance', `FAILED — ${ownerBalance.error}`, ownerBalance.readAt);
  }
  if (operatorRole.ok) {
    const matches = operatorRole.value.toLowerCase() === FINISH_OPERATOR.toLowerCase();
    if (!matches) failed = true;
    add(
      'operator',
      matches ? operatorRole.value : `${operatorRole.value} — FAILED — expected ${FINISH_OPERATOR}`,
      operatorRole.readAt,
    );
  } else {
    failed = true;
    add('operator', `FAILED — ${operatorRole.error}`, operatorRole.readAt);
  }
  if (operatorBalance.ok) {
    add('operator balance', `${operatorBalance.value} wei (${formatEther(operatorBalance.value)} ETH at ${operatorAddress})`, operatorBalance.readAt);
  } else {
    failed = true;
    add('operator balance', `FAILED — ${operatorBalance.error}`, operatorBalance.readAt);
  }
  if (operatorNonce.ok) {
    add('operator nonce', operatorNonce.value.toString(), operatorNonce.readAt);
  } else {
    failed = true;
    add('operator nonce', `FAILED — ${operatorNonce.error}`, operatorNonce.readAt);
  }

  if (ownerBalance.ok && operatorBalance.ok && gasPrice.ok) {
    const plan = planFunding({
      ownerBalanceWei: ownerBalance.value,
      operatorBalanceWei: operatorBalance.value,
      gasPriceWei: gasPrice.value,
    });
    const readAt = latestDate(ownerBalance.readAt, operatorBalance.readAt, gasPrice.readAt);
    add(
      'owner funding target',
      plan.sendWei === 0n
        ? `0 wei = 0 wei send + 0 wei gas (operator holds ${operatorBalance.value} wei, at or above the ${plan.targetWei} wei target (${formatEther(plan.targetWei)} ETH); no funding transaction is sent)`
        : `${plan.requiredOwnerWei} wei = ${plan.sendWei} wei send + ${plan.gasWei} wei gas reserve (${FINISH_TRANSFER_GAS} gas x ${gasPrice.value} wei gas price) toward the ${plan.targetWei} wei target (${formatEther(plan.targetWei)} ETH)`,
      readAt,
    );
    add(
      'owner shortfall',
      `${plan.shortfallWei} wei (owner holds ${ownerBalance.value} wei; needs ${plan.requiredOwnerWei} wei)`,
      readAt,
    );
  } else {
    failed = true;
    const why = !ownerBalance.ok ? ownerBalance.error : !operatorBalance.ok ? operatorBalance.error : gasPrice.error;
    const readAt = latestDate(ownerBalance.readAt, operatorBalance.readAt, gasPrice.readAt);
    add('owner funding target', `FAILED — ${why}`, readAt);
    add('owner shortfall', `FAILED — ${why}`, readAt);
  }

  const coreReadFailed = [
    chainIdRead,
    blockRead,
    ownerRole,
    operatorRole,
    ownerBalance,
    operatorBalance,
    operatorNonce,
    gasPrice,
  ].some((read) => !read.ok);
  const readinessSource = `${source} via scripts/preflight.ts`;
  if (coreReadFailed) {
    failed = true;
    add(
      'readiness',
      'FAILED — not run because a chain read failed',
      new Date(),
      readinessSource,
    );
  } else {
    const preflight = runPreflight(rpcUrl);
    const readAt = new Date();
    if (!preflight.ok) {
      failed = true;
      add('readiness', `FAILED — scripts/preflight.ts could not run: ${preflight.error}`, readAt, readinessSource);
    } else {
      const summary = parseReadinessSummary(preflight.output);
      if (summary.state === 'UNKNOWN') {
        failed = true;
        const tail = preflight.output.trim().split(/\r?\n/).slice(-1)[0] ?? '';
        add(
          'readiness',
          `FAILED — no READINESS line from scripts/preflight.ts (exit ${preflight.status ?? 'null'})${tail === '' ? '' : `: ${tail}`}`,
          readAt,
          readinessSource,
        );
      } else {
        const names = summary.failed.length === 0 ? 'none' : summary.failed.join(', ');
        add(
          'readiness',
          `${summary.state} ${summary.passed}/${summary.total} — pass ${summary.passed}, fail ${summary.failed.length}` +
            `${summary.skipped > 0 ? `, skipped ${summary.skipped}` : ''} — failing rows: ${names}`,
          readAt,
          readinessSource,
        );
      }
    }
  }

  console.log('mainnet status: read-only — signs nothing, sends nothing, writes nothing. Every value line names its source URL, its UTC read time and its Pacific time.');
  for (const line of lines) console.log(line);
  if (failed) process.exitCode = 1;
}

const invokedDirectly =
  process.argv[1] !== undefined && import.meta.url === pathToFileURL(process.argv[1]).href;
if (invokedDirectly) {
  main().catch((error) => {
    console.error(`mainnet-status: FAILED — ${firstLine(error)}`);
    process.exitCode = 1;
  });
}
