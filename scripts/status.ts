// PURPOSE: Operator script that runs status for aave-keeper-base.
/**
 * One command to answer "what is going on?" without knowing any variable names.
 *
 *   npm run status
 *
 * Read-only: it loads configuration, probes the resolved RPC, reads balances and
 * contract roles, and looks at the head-start checkpoint. It never signs, never
 * sends, never writes a file. Safe to run at any time, with no flags, and it ends
 * with the exact command to run next.
 *
 * Every setting line names the environment variable the value came from, so a
 * dead `RPC_URL` sitting next to a working `BASE_RPC_URL` is visible instead of
 * implied.
 */
import { existsSync, readFileSync, statSync } from 'node:fs';
import { createPublicClient, formatEther, http, type Address } from 'viem';
import { privateKeyToAccount } from 'viem/accounts';
import { flashLiquidatorAbi } from '../src/abi.js';
import { redactUrl } from '../src/alerts.js';
import { chainEntry } from '../src/chains.js';
import { DEFAULT_RPC_URL, loadConfig, resolveEnvChoice, type Config } from '../src/config.js';
import { coverageNote, coverageOf, endsAtOf, parseState, type HeadstartState } from '../src/headstart.js';
import { loadEnvLayers, secretLayer } from '../src/secrets.js';

const STATE = 'logs/headstart-state.json';
const SUMMARY = 'logs/headstart-summary.json';
const LOCK = 'logs/headstart.lock';
const HOUR = 3_600_000;

const problems: string[] = [];

function line(label: string, value: string): void {
  console.log(`${label.padEnd(19)} ${value}`);
}

/** The useful part of a viem error: `details` carries the provider's reason (a 429 quota, a wrong chain). */
function reason(err: unknown): string {
  const error = err as { details?: string; shortMessage?: string; message?: string };
  return error.details ?? error.shortMessage ?? error.message?.split('\n')[0] ?? String(err);
}

/** The layer an operator reads: env, user file, .env or default. */
function layer(name: string | undefined): string {
  if (name === undefined) return 'default';
  const found = secretLayer(name);
  if (found === 'environment') return 'env';
  if (found === 'local') return '.env.local';
  if (found === 'user') return 'user file';
  if (found === 'project') return '.env';
  return 'default';
}

function ptTime(ms: number): string {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: 'America/Los_Angeles',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
    timeZoneName: 'short',
  }).formatToParts(new Date(ms));
  const get = (type: string): string => parts.find((part) => part.type === type)?.value ?? '';
  return `${get('year')}-${get('month')}-${get('day')} ${get('hour')}:${get('minute')} ${get('timeZoneName')}`;
}

function iso(ms: number): string {
  return `${new Date(ms).toISOString().replace('T', ' ').slice(0, 16)} UTC (${ptTime(ms)})`;
}

function checkpoint(): HeadstartState | undefined {
  if (!existsSync(STATE)) return undefined;
  const parsed = parseState(readFileSync(STATE, 'utf8'));
  if (!parsed.ok) {
    problems.push(`headstart checkpoint is unusable (${parsed.reason}); the next run would start clean`);
    return undefined;
  }
  return parsed.state;
}

/** The pid holding the chunk lock, if a live one does. */
function runningChunk(): number | undefined {
  if (!existsSync(LOCK)) return undefined;
  const pid = Number(readFileSync(LOCK, 'utf8').trim());
  if (!Number.isInteger(pid) || pid <= 0) return undefined;
  try {
    process.kill(pid, 0);
    return pid;
  } catch {
    // strict: ESRCH means the recorded chunk pid is not alive, reported as not running
    return undefined;
  }
}

async function main(): Promise<void> {
  console.log('status — read-only; nothing is signed or sent\n');

  // --- Where settings come from -------------------------------------------------
  const layers = loadEnvLayers();
  const userMode = existsSync(layers.userFile) ? (statSync(layers.userFile).mode & 0o777).toString(8) : undefined;
  line(
    'secrets file',
    `${layers.userFile} — ${
      userMode === undefined ? 'not created yet (run `npm run env:init`)' : `mode ${userMode}, ${layers.userKeys.length} key(s) set`
    }`,
  );
  line(
    '  project .env.local',
    `${layers.localFile} — ${existsSync(layers.localFile) ? `${layers.localKeys.length} key(s) set` : 'absent'}`,
  );
  line(
    '  project .env',
    `${layers.projectFile} — ${existsSync(layers.projectFile) ? `${layers.projectKeys.length} key(s) set` : 'absent'}`,
  );
  line('  precedence', 'env > .env.local > user file > .env > default (.env.example)');

  let cfg: Config | undefined;
  let configError: string | undefined;
  try {
    cfg = loadConfig();
  } catch (err) {
    configError = err instanceof Error ? err.message.split('\n')[0] : String(err);
    problems.push(`configuration could not be loaded: ${configError}`);
  }

  const chainIdHint = cfg?.chainId ?? (Number(process.env.CHAIN_ID) === 1 ? 1 : 8453);
  const entry = chainEntry(chainIdHint);
  const rpc = resolveEnvChoice(
    'HTTP RPC endpoint',
    chainIdHint === 8453 ? ['BASE_RPC_URL', 'RPC_URL', 'RPC_URLS'] : ['RPC_URL', 'RPC_URLS'],
  );
  const ws = resolveEnvChoice(
    'websocket endpoint',
    chainIdHint === 8453 ? ['BASE_WS_RPC_URL', 'WS_RPC_URL'] : ['WS_RPC_URL'],
  );
  const explorer = resolveEnvChoice('Etherscan key', ['ETHERSCAN_API_KEY']);  const fallbackRpc = chainIdHint === 8453 ? DEFAULT_RPC_URL : entry.rpcUrl;
  const urls = cfg?.rpcUrls ?? (rpc.value ?? fallbackRpc).split(',').map((url) => url.trim()).filter((url) => url !== '');
  const first = urls[0];

  line('DRY_RUN', `${cfg?.dryRun ?? 'true (unreadable config, defaults shown)'}  (from ${layer('DRY_RUN')})`);

  // --- RPC ---------------------------------------------------------------------
  const rpcWinner = cfg?.rpcSource ?? rpc.name;
  const rpcLabel = rpcWinner === undefined ? 'default' : `${rpcWinner}, ${layer(rpcWinner)}`;
  line('RPC endpoint', `${first === undefined ? 'none configured' : redactUrl(first)}  (from ${rpcLabel})`);
  if (rpc.ignored.length > 0 && rpc.name !== undefined) {
    line('  also set', `${rpc.ignored.join(', ')} — ignored, ${rpc.name} takes precedence`);
  }

  const chainClient = first === undefined ? undefined : createPublicClient({
    chain: entry.viemChain,
    transport: http(first, { timeout: 15_000, retryCount: 0 }),
  });
  let onChain = false;
  let latencyMs: number | undefined;
  if (first === undefined || chainClient === undefined) {
    problems.push('no HTTP RPC endpoint resolved');
  } else {
    const started = Date.now();
    try {
      const chainId = await chainClient.getChainId();
      latencyMs = Date.now() - started;
      onChain = chainId === chainIdHint;
      line(
        '  chain',
        onChain
          ? `${chainId} ${entry.name} mainnet — ${latencyMs} ms`
          : `${chainId} — NOT ${entry.name} mainnet (expected ${chainIdHint})`,
      );
      if (!onChain) problems.push(`the RPC answers chain ${chainId}; the keeper is configured for chain ${chainIdHint} (${entry.name})`);
      const block = await chainClient.getBlockNumber();
      line('  block', block.toString());
    } catch (err) {
      line('  chain', `unreachable — ${reason(err)}`);
      problems.push('the RPC did not answer; check the endpoint, its quota and its chain');
    }
  }

  line(
    'WebSocket',
    ws.value === undefined ? 'not set (optional; polling is used)' : `${redactUrl(ws.value)}  (from ${ws.name}, ${layer(ws.name)})`,
  );
  if (ws.ignored.length > 0 && ws.name !== undefined) {
    line('  also set', `${ws.ignored.join(', ')} — ignored, ${ws.name} takes precedence`);
  }

  // --- Signer ------------------------------------------------------------------
  let signer: Address | undefined;
  let signerSource = 'not configured';
  let signerNote = 'no signing key: nothing can be signed or sent';
  if (cfg?.privateKey !== undefined) {
    try {
      signer = privateKeyToAccount(cfg.privateKey).address;
      signerSource = cfg.keystoreFile === undefined ? 'PRIVATE_KEY' : 'KEYSTORE_FILE';
      signerNote = 'valid';
    } catch {
      signerNote = 'invalid: not a usable 32-byte key';
      problems.push('the configured private key is not a valid 32-byte hex key');
    }
  } else if (cfg?.keystoreFile !== undefined) {
    signer = cfg.operatorAddress;
    signerSource = 'KEYSTORE_FILE';
    signerNote = 'keystore present; password and MAC are checked by npm run keys:check';
  } else if (cfg?.operatorAddress !== undefined) {
    signer = cfg.operatorAddress;
    signerSource = 'OPERATOR_ADDRESS';
  }

  line(
    'Signer',
    signer === undefined ? 'not configured' : `${signer}  (from ${signerSource}, ${layer(signerSource)})`,
  );
  line('  validity', signerNote);
  if (signer !== undefined && chainClient !== undefined && onChain) {
    try {
      const balance = await chainClient.getBalance({ address: signer });
      const floor = cfg?.minSignerEthWei ?? 0n;
      const enough = balance >= floor;
      line('  balance', `${formatEther(balance)} ETH — ${enough ? 'at or above' : 'BELOW'} the ${formatEther(floor)} floor`);
      if (!enough) problems.push('the signer holds less than the gas floor; a live run refuses to send');
    } catch (err) {
      // strict: the failure is printed in the balance line as unreadable
      line('  balance', `unreadable — ${err instanceof Error ? err.message.split('\n')[0] : String(err)}`);
    }
  }

  if (cfg?.ownerAddress !== undefined && cfg?.operatorAddress !== undefined && cfg.ownerAddress === cfg.operatorAddress) {
    problems.push('OWNER_ADDRESS and OPERATOR_ADDRESS are the same address; a stolen keeper key would own the contract');
  }

  if (cfg?.flashLiquidator === undefined) {
    line('  role', `no FLASH_LIQUIDATOR deployed; configured operator ${cfg?.operatorAddress ?? 'unset'}`);
  } else if (chainClient !== undefined && onChain) {
    try {
      const [owner, operator] = await Promise.all([
        chainClient.readContract({ address: cfg.flashLiquidator, abi: flashLiquidatorAbi, functionName: 'owner' }),
        chainClient.readContract({ address: cfg.flashLiquidator, abi: flashLiquidatorAbi, functionName: 'operator' }),
      ]);
      const role =
        signer === undefined
          ? 'no signer'
          : signer.toLowerCase() === owner.toLowerCase()
            ? 'owner'
            : signer.toLowerCase() === operator.toLowerCase()
              ? 'operator'
              : 'neither owner nor operator';
      line('  contract', `${cfg.flashLiquidator}`);
      line('  role', `${role} (on-chain owner ${owner.slice(0, 10)}…, operator ${operator.slice(0, 10)}…)`);
      if (role === 'neither owner nor operator') problems.push('the signer is neither the contract owner nor its operator');
      if (owner.toLowerCase() === operator.toLowerCase()) {
        problems.push('the contract owner and operator are the same address');
      }
    } catch (err) {
      // strict: the failure is printed in the role line as unreadable
      line('  role', `unreadable — ${err instanceof Error ? err.message.split('\n')[0] : String(err)}`);
    }
  }

  line(
    'Basescan key',
    explorer.value === undefined ? 'not set (source verification unavailable)' : `set  (from ${explorer.name}, ${layer(explorer.name)})`,
  );

  // --- Head-start measurement --------------------------------------------------
  const state = checkpoint();
  const pid = runningChunk();
  if (state === undefined) {
    line('Headstart', 'no checkpoint: the 72-hour measurement has not started');
  } else {
    const now = Date.now();
    const end = endsAtOf(state);
    const elapsed = Math.max(0, Math.min(now - state.startedAt, state.durationMs));
    const left = Math.max(0, end - now);
    const finished = state.finishedAt !== null || left === 0;
    line(
      'Headstart',
      `${(elapsed / HOUR).toFixed(1)} h elapsed of ${(state.durationMs / HOUR).toFixed(0)} h — ${
        finished ? 'window complete' : `${(left / HOUR).toFixed(1)} h left`
      }`,
    );
    line('  started', `${iso(state.startedAt)}  (ends ${iso(end)})`);
    line('  counts', `${state.counters.sweeps} sweeps, ${state.counters.events} events, ${state.counters.smallEvents} small`);
    const coverage = coverageOf({
      unreadBlocks: state.counters.unreadBlocks,
      backlogBlocks: state.counters.backlogBlocks,
      blindAtFinish: state.counters.blindAtFinish,
      finished,
      coverageKnown: state.counters.coverageKnown,
    });
    line('  coverage', coverage);
    line(
      '  event feed',
      `cursor ${state.cursor} · backlog ${state.counters.backlogBlocks} blocks · worst ${state.counters.maxBacklogBlocks} · unread ${state.counters.unreadBlocks}`,
    );
    if (coverage !== 'current' && coverage !== 'complete') {
      line(
        '  blind',
        coverageNote(coverage, {
          unreadBlocks: state.counters.unreadBlocks,
          backlogBlocks: state.counters.backlogBlocks,
          blindAtFinish: state.counters.blindAtFinish,
          blockTimeMs: 200,
        }),
      );
      problems.push(
        coverage === 'blind'
          ? 'the head-start window is blind: blocks were never read, so events are not a count of opportunities'
          : coverage === 'unknown'
            ? 'the event feed has never been measured by this code; the backlog is unknown, not zero'
            : `the event feed is ${state.counters.backlogBlocks} blocks behind; the backfill must close it before the window is evidence`,
      );
    }
    line(
      '  timing',
      `${state.clockSkewMs === null ? 'clock skew not sampled' : `clock skew ${state.clockSkewMs} ms against chain time`} · ${state.counters.staleObservations} stale observation(s)`,
    );
    if (state.rpcHost !== null) line('  host', `${state.rpcHost} (endpoint location for this window)`);
    line('  chunk', pid === undefined ? 'not running' : `running now (pid ${pid})`);
    if (state.finishedAt !== null) line('  finished', iso(state.finishedAt));
  }

  // --- What to run next --------------------------------------------------------
  const finished = state !== undefined && (state.finishedAt !== null || Date.now() >= endsAtOf(state));
  const next =
    state === undefined
      ? 'npm run headstart:go        # start the 72-hour measurement'
      : finished
        ? `cat ${SUMMARY}   # done: read byVerdictSmall against the kill criterion`
        : pid !== undefined
          ? 'npm run status              # a chunk is running; check again later'
          : 'npm run headstart:go        # resume the same 72-hour clock';
  line('Next', next);

  if (problems.length > 0) {
    console.log('\nproblems:');
    for (const problem of problems) console.log(`  - ${problem}`);
  } else {
    console.log('\nno problems found in what status can see.');
  }
}

main().catch((err: unknown) => {
  console.error(`status could not finish: ${err instanceof Error ? err.message : String(err)}`);
  process.exitCode = 1;
});

