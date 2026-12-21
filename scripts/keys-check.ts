/**
 * Validates every key the keeper can use, without printing any of them.
 *
 *   npm run keys:check
 *
 * Exit code 0 means every key that is present works and no required key is
 * missing. Exit code 1 means something is set but broken. Nothing here writes
 * a secret to disk or to stdout: webhook URLs are shown with their key segments
 * redacted and private keys are never rendered at all.
 */
import { createPublicClient, formatEther, http } from 'viem';
import { log, redactSecrets } from '../src/logger.js';
import { privateKeyToAccount } from 'viem/accounts';
import { alertConfigFromEnv, redactUrl, validateAlerts } from '../src/alerts.js';
import { flashLiquidatorAbi } from '../src/abi.js';
import { chainEntry } from '../src/chains.js';
import { assessRoles, loadConfig, resolveEnvChoice } from '../src/config.js';
import { attachKeeperSigner, deployKeyConfigured, resolveSigner } from '../src/signer.js';

interface Result {
  name: string;
  status: 'ok' | 'fail' | 'skip';
  detail: string;
}

const results: Result[] = [];
const cfg = loadConfig();
const chain = chainEntry(cfg.chainId).viemChain;

/** One read-only client for one endpoint; the caller loops over the list. */
function clientFor(url: string) {
  return createPublicClient({ chain, transport: http(url, { timeout: 8000, retryCount: 0 }) });
}

// Keystore failures are reported as a row, not thrown before the other keys are
// checked. The script exists to show every problem in one run.
let keeperSignerError: string | undefined;
try {
  attachKeeperSigner(cfg);
} catch (err) {
  // strict: the signer error is kept in keeperSignerError and printed by the report
  keeperSignerError = err instanceof Error ? err.message : String(err);
}

function record(name: string, status: Result['status'], detail: string): void {
  // Every row is printed. A viem transport error carries its request URL, and a
  // paid RPC keeps the key in that URL, so scrub once here instead of trusting
  // each caller to have split the message first.
  results.push({ name, status, detail: redactSecrets(detail) });
}

async function checkRpc(): Promise<boolean> {
  let healthy = false;

  for (const [index, url] of cfg.rpcUrls.entries()) {
    const client = clientFor(url);
    const startedAt = Date.now();
    try {
      const chainId = await client.getChainId();
      const latency = Date.now() - startedAt;
      if (chainId === cfg.chainId) {
        healthy = true;
        record(`RPC_URL[${index}]`, 'ok', `${redactUrl(url)} chain ${chainId} in ${latency}ms`);
      } else {
        record(`RPC_URL[${index}]`, 'fail', `${redactUrl(url)} is chain ${chainId}, expected ${cfg.chainId}`);
      }
    } catch (err) {
      record(`RPC_URL[${index}]`, 'fail', `${redactUrl(url)}: ${err instanceof Error ? err.message.split('\n')[0] : String(err)}`);
    }
  }

  return healthy;
}

async function checkSigner(): Promise<void> {
  if (keeperSignerError !== undefined) {
    record('signer', 'fail', keeperSignerError);
    return;
  }
  // cfg.privateKey is normalized by loadConfig (raw) or attachKeeperSigner
  // (keystore), so both forms are checked the same way from here on.
  if (cfg.privateKey === undefined) {
    record('signer', 'skip', 'no KEYSTORE_FILE or PRIVATE_KEY (or OPERATER_OF_KEEPER_PRIVATE_KEY) (no signing; ethereum mainnet needs the operator key)');
    return;
  }
  let account;
  try {
    account = privateKeyToAccount(cfg.privateKey);
  } catch {
    record('signer', 'fail', 'not a valid 32-byte hex private key or keystore');
    return;
  }
  let balance: bigint | undefined;
  let lastError = '';
  for (const url of cfg.rpcUrls) {
    try {
      balance = await clientFor(url).getBalance({ address: account.address });
      break;
    } catch (err) {
      // strict: the error is kept in lastError and printed when every host fails
      lastError = err instanceof Error ? (err.message.split('\n')[0] ?? '') : String(err);
    }
  }
  if (balance === undefined) {
    record('signer', 'fail', `balance unreadable at every endpoint: ${lastError}`);
    return;
  }
  record(
    'signer',
    balance > 0n ? 'ok' : 'fail',
    `signer ${account.address}, balance ${formatEther(balance)} ETH${balance === 0n ? ' (cannot pay gas)' : ''}`,
  );
}

/**
 * DEPLOY_KEY is read by the deploy script alone. This row exists so a key under
 * the wrong name is caught here, before a deploy is signed, rather than by a
 * revert after a contract already exists with the wrong immutable owner.
 */
function checkDeployKey(): void {
  if (!deployKeyConfigured() && cfg.deployerAddress === undefined) {
    record('deploy key', 'skip', 'no deploy key configured');
    return;
  }
  let key;
  try {
    key = resolveSigner('deploy');
  } catch (err) {
    record('deploy key', 'fail', err instanceof Error ? err.message : String(err));
    return;
  }
  if (key === undefined) {
    record('deploy key', 'skip', 'no deploy key configured');
    return;
  }
  // The deploy key pays gas and owns nothing, so it must be the funded deployer.
  // A keeper key is a legitimate deployer on the keeper host; it is wrong only
  // when it is not the address DEPLOYER_ADDRESS names.
  const expected = cfg.deployerAddress;
  const ok = expected !== undefined && key.address.toLowerCase() === expected.toLowerCase();
  record(
    'deploy key',
    ok ? 'ok' : 'fail',
    ok
      ? `resolves to the deployer ${key.address} (${key.source}) — read only by deploy:contract, owns nothing`
      : `resolves to ${key.address} (${key.source}), which is not DEPLOYER_ADDRESS ${expected ?? '(unset)'}`,
  );
}

async function checkContract(): Promise<void> {
  if (cfg.flashLiquidator === undefined) {
    record('FLASH_LIQUIDATOR', 'skip', 'not set (direct funding mode)');
    return;
  }
  let found: { owner: string; operator: string; paused: boolean } | undefined;
  let lastError = '';
  for (const url of cfg.rpcUrls) {
    try {
      const client = clientFor(url);
      const code = await client.getCode({ address: cfg.flashLiquidator });
      if (code === undefined || code === '0x') {
        lastError = `${cfg.flashLiquidator} has no contract code`;
        continue;
      }
      const [owner, operator, paused] = await Promise.all([
        client.readContract({ address: cfg.flashLiquidator, abi: flashLiquidatorAbi, functionName: 'owner' }),
        client.readContract({ address: cfg.flashLiquidator, abi: flashLiquidatorAbi, functionName: 'operator' }),
        client.readContract({ address: cfg.flashLiquidator, abi: flashLiquidatorAbi, functionName: 'paused' }),
      ]);
      found = { owner, operator, paused };
      break;
    } catch (err) {
      // strict: the error is kept in lastError and printed when every host fails
      lastError = err instanceof Error ? (err.message.split('\n')[0] ?? '') : String(err);
    }
  }
  if (found === undefined) {
    record('FLASH_LIQUIDATOR', 'fail', lastError === '' ? 'no endpoint answered the contract read' : lastError);
    return;
  }
  const { owner, operator, paused } = found;
  const expected = cfg.privateKey === undefined ? undefined : privateKeyToAccount(cfg.privateKey).address;
  const same = (a: string, b: string): boolean => a.toLowerCase() === b.toLowerCase();

  if (paused) {
    record('FLASH_LIQUIDATOR', 'fail', `${cfg.flashLiquidator} is paused by its owner`);
    return;
  }
  if (expected !== undefined && !same(owner, expected) && !same(operator, expected)) {
    record(
      'FLASH_LIQUIDATOR',
      'fail',
      `signer ${expected} is neither owner ${owner} nor operator ${operator}, so liquidate would revert`,
    );
    return;
  }
  const matchesConfig =
    (cfg.ownerAddress === undefined || same(owner, cfg.ownerAddress)) &&
    (cfg.operatorAddress === undefined || same(operator, cfg.operatorAddress));
  record(
    'FLASH_LIQUIDATOR',
    matchesConfig ? 'ok' : 'fail',
    matchesConfig
      ? `${cfg.flashLiquidator}, owner ${owner}, operator ${operator}`
      : `${cfg.flashLiquidator} on-chain roles do not match OWNER_ADDRESS/OPERATOR_ADDRESS: owner ${owner}, operator ${operator}`,
  );
}

async function checkExplorer(): Promise<void> {
  const explorer = resolveEnvChoice('Etherscan key', ['ETHERSCAN_API_KEY', 'BASESCAN_API_KEY']);
  if (explorer.warning !== undefined) log.warn(explorer.warning);
  const key = explorer.value;
  if (key === undefined || key === '') {
    record('ETHERSCAN_API_KEY', 'skip', 'not set (contract verification unavailable; accepted names: ETHERSCAN_API_KEY or BASESCAN_API_KEY)');
    return;
  }
  const api = process.env.VERIFY_API_URL ?? 'https://api.etherscan.io/v2/api';
  try {
    // Probe the module that verification actually uses: `contract`. Etherscan's
    // free tier answers `NOTOK` — "Free API access is not supported for this
    // chain" — for `stats` and `proxy` on Base, so a key that verifies contracts
    // perfectly would look broken against those. getabi on the Aave Pool is a
    // read-only call that exercises chain 8453 and the same module.
    const url = new URL(api);
    url.searchParams.set('chainid', '8453');
    url.searchParams.set('module', 'contract');
    url.searchParams.set('action', 'getabi');
    url.searchParams.set('address', '0xA238Dd80C259a72e81d7e4664a9801593F98d1c5');
    url.searchParams.set('apikey', key);
    const response = await fetch(url, { signal: AbortSignal.timeout(10_000) });
    const payload = (await response.json()) as {
      status?: string;
      message?: string;
      result?: unknown;
      /** Added by Etherscan in Dec 2026 to key errors; safe to surface, it never carries the key. */
      agent_help?: { code?: string; message?: string };
    };
    const ok = payload.status === '1';
    const detail = `${payload.message ?? `HTTP ${response.status}`}: ${String(payload.result ?? '').slice(0, 160)}`;
    const help = payload.agent_help?.message;
    record(
      'ETHERSCAN_API_KEY',
      ok ? 'ok' : 'fail',
      ok
        ? `accepted by ${new URL(api).host} for chain 8453`
        : `${detail}${help === undefined ? '' : ` — ${help.slice(0, 200)}`}`,
    );
  } catch (err) {
    record('ETHERSCAN_API_KEY', 'fail', err instanceof Error ? err.message : String(err));
  }
}

async function checkAlerts(): Promise<void> {
  let alerts;
  try {
    alerts = alertConfigFromEnv();
  } catch (err) {
    record('alerts', 'fail', err instanceof Error ? err.message : String(err));
    return;
  }

  const checks = await validateAlerts(alerts);
  if (checks.length === 0) {
    record('alerts', 'skip', 'no ALERT_WEBHOOK_URL, TELEGRAM_* or ALERT_NTFY_* configured');
    return;
  }
  for (const check of checks) {
    record(`${check.channel} (${check.target})`, check.ok ? 'ok' : 'fail', check.detail);
  }
}

async function checkRoles(): Promise<void> {
  const signer = cfg.privateKey === undefined ? undefined : privateKeyToAccount(cfg.privateKey).address;
  const roles = assessRoles({ owner: cfg.ownerAddress, operator: cfg.operatorAddress, signer });
  record(
    'roles',
    roles.ok ? 'ok' : 'fail',
    roles.ok
      ? `owner ${cfg.ownerAddress}, operator ${cfg.operatorAddress}`
      : (roles.reason ?? 'roles are invalid'),
  );
}

async function main(): Promise<void> {
  const rpcOk = await checkRpc();
  await checkSigner();
  checkDeployKey();
  await checkRoles();
  await checkContract();
  await checkExplorer();
  await checkAlerts();

  const width = Math.max(...results.map((r) => r.name.length));
  for (const result of results) {
    console.log(`${result.status.toUpperCase().padEnd(5)} ${result.name.padEnd(width)}  ${result.detail}`);
  }

  const failures = results.filter((r) => r.status === 'fail');
  if (!rpcOk) failures.push({ name: 'RPC', status: 'fail', detail: `no working endpoint for chain ${cfg.chainId}` });

  if (failures.length > 0) {
    console.error(`\n${failures.length} key problem(s). The keeper refuses to run with a broken key it is configured to use.`);
    process.exitCode = 1;
  } else {
    console.log('\nall configured keys valid');
  }
}

main().catch((err: unknown) => {
  console.error('keys check failed:', err instanceof Error ? err.message : String(err));
  process.exitCode = 1;
});
