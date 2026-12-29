/**
 * index — keeper module. Its exported behavior is guarded by tests and by callers in src/.
 */
import { appendFileSync } from 'node:fs';
import type { Address } from 'viem';
import { flashLiquidatorAbi, poolAbi } from './abi.js';
import { alertConfigFromEnv, sendAlert } from './alerts.js';
import { chainEntry, ETHEREUM_CHAIN_ID, operatorRefusal } from './chains.js';
import { loadConfig, loadDotEnv } from './config.js';
import { loadEnvCanon, validateBootEnv } from './env-canon.js';
import { closeRpcSockets, createClient, createWallet, prewarmRpcSocket } from './chain.js';
import { fundingMode } from './execute.js';
import { describeFatal, handleFatal, installFatalHandlers, type FatalSink } from './fatal.js';
import { acquireLock, releaseLock } from './lock.js';
import { emit, keeperVersion, LOOP_PROJECT } from './loop.js';
import { runKeeper } from './keeper.js';
import { readCouncilTradeApproval, supabaseConfig } from './supabase.js';
import { log, setDebug } from './logger.js';
import { appendAudit, loadPolicy, loadState, saveState } from './policy.js';
import { assessLiveSigner, attachKeeperSigner } from './signer.js';
import { predictFromWatch, type PredictionConfig } from './account-predictions.js';
import { HOT_NINETEEN_ACCOUNTS } from './every-block-watch.js';
import { HotList, Poke } from './hot-list.js';
import { readAccountsAtHead, TriggerRunner, type HealthReading, type TriggerSocket } from './triggers.js';

/** The eight accounts closest to health 1.00: read on every head before the normal poll. */
const PRIORITY_ACCOUNTS: readonly Address[] = [
  '0xe83f596297dc4ebbd97e7e17843716103cddbdf6',
  '0x47f6604c7e2a5ae066b9272dfd693dac5ca65292',
  '0xe2d6048b90c127f6e9eeacba729bcedfac497a88',
  '0x6ddb8eac7ad4f906d6de85a2faa9018eeeb9cadc',
  '0x25d84ad48ec789cf91b2d0b288cdbbd1a9819191',
  '0x35cc2deae6c2f9f36ab9c3715e86c1733f5d8804',
  '0xafbf278e06d2269aba2a4898afbab2ecb2584924',
  '0x19647b0e6f6e3776378dac18047148d324472e02',
];

const USAGE = `Aave V3 liquidation keeper — Base mainnet (CHAIN_ID=8453) or Ethereum mainnet (CHAIN_ID=1)

Usage:
  npm run once            one pass, then exit (dry run by default)
  npm run dev             keep polling
  npm run dev -- --live   sign and send real liquidations

Funding:
  With FLASH_LIQUIDATOR set, each liquidation borrows its debt asset from
  Balancer inside the same transaction and repays it from the seized collateral.
  Without it, the wallet must already hold the debt asset (direct mode).

Flags:
  --once       run a single pass and exit
  --live       override DRY_RUN=false (requires OPERATER_OF_KEEPER_PRIVATE_KEY or PRIVATE_KEY)
  --verbose    log every scanned borrower
  --help       show this text

Configuration lives in .env (see .env.example).`;

/**
 * A crash is a record, a halt and an alert — never a silent stop. Installed
 * before main() so a startup failure is covered too.
 */
const fatalSink: FatalSink = {
  audit: (event) => appendAudit(event),
  halt: (reason) => {
    const state = loadState();
    saveState({ ...state, halted: true, haltReason: reason });
  },
  alert: async (event) => sendAlert(alertConfigFromEnv(), event),
  log: (message) => log.error(message),
  exit: (code) => process.exit(code),
};

installFatalHandlers(fatalSink);

async function main(): Promise<void> {
  const argv = new Set(process.argv.slice(2));

  if (argv.has('--help') || argv.has('-h')) {
    console.log(USAGE);
    return;
  }

  // m339: every required env name must be present and non-empty before the
  // keeper reads any setting. A missing required name stops the boot with its
  // name, never a silent default and never a zero.
  loadDotEnv();
  validateBootEnv(process.env, loadEnvCanon());
  const cfg = loadConfig();
  if (argv.has('--live')) cfg.dryRun = false;
  setDebug(cfg.debug || argv.has('--verbose'));

  // One signer per host. The daily caps live in a state file each process holds
  // in memory, so a second keeper is a second budget and a second nonce stream —
  // not a second pair of eyes. The lock is released on exit; a SIGKILL leaves it
  // behind and the next start takes it over because its pid is gone.
  const lock = acquireLock({ file: process.env.KEEPER_LOCK_FILE ?? 'state/keeper.lock' });
  process.on('exit', () => releaseLock(lock));

  // A raw key or an encrypted keystore, resolved once here so every later
  // module sees one normalized key. The keystore path is verified (owner-only,
  // not a symlink, address matches OPERATOR_ADDRESS) before this returns.
  const signer = attachKeeperSigner(cfg);

  if (!cfg.dryRun) {
    if (cfg.privateKey === undefined) {
      throw new Error('live mode needs PRIVATE_KEY or KEYSTORE_FILE — set one, or run without --live (accepted operator key names: OPERATER_OF_KEEPER_PRIVATE_KEY or PRIVATE_KEY)');
    }
    // Role separation is a runtime law, not a deploy-time suggestion: with the
    // policy on, the live signer must be the operator and never the owner.
    const verdict = assessLiveSigner({
      signer: signer?.address,
      owner: cfg.ownerAddress,
      operator: cfg.operatorAddress,
      requireSeparation: loadPolicy().requireOperatorSeparation,
    });
    if (!verdict.ok) throw new Error(verdict.reason ?? 'live signer failed the separation policy');
  }

  const client = createClient(cfg);
  const entry = chainEntry(cfg.chainId);

  // Wait for the WebSocket RPC socket before the first read. The first read used
  // to fire while the socket was CONNECTING and throw `Sent before connected.`,
  // which the fatal handler turned into a persistent halt. A timeout is not
  // fatal: the HTTPS endpoints behind the websocket carry startup.
  const warm = await prewarmRpcSocket(cfg.wsRpcUrl);
  if (cfg.wsRpcUrl !== undefined && !warm.ready) {
    log.warn(
      `rpc: websocket did not open before the first read (${warm.error ?? 'unknown reason'}); ` +
        'the HTTP fallback carries startup',
    );
  }

  // Fail loudly rather than trade on the wrong chain: one typo in RPC_URL must
  // never turn into a signed transaction on a testnet or a fork.
  const chainId = await client.getChainId();
  if (chainId !== cfg.chainId) {
    throw new Error(`refusing to run: RPC is chain ${chainId}, expected ${cfg.chainId} (${entry.name} mainnet)`);
  }

  const wallet = cfg.dryRun ? (cfg.privateKey === undefined ? undefined : createWallet(cfg)) : createWallet(cfg);

  // On Ethereum mainnet the keeper signs with a key that must be the contract's
  // operator(). That role is read from the contract here, before the first pass:
  // OPERATOR_ADDRESS is an opinion, the chain is the fact, and a keeper that is
  // not the operator pays gas for transactions that always revert.
  if (chainId === ETHEREUM_CHAIN_ID) {
    if (cfg.flashLiquidator === undefined) {
      throw new Error('refusing to start on ethereum mainnet: FLASH_LIQUIDATOR is not set and the chain entry names no contract');
    }
    const signingAddress = signer?.address ?? wallet?.account.address;
    if (signingAddress === undefined) {
      throw new Error(
        'refusing to start on ethereum mainnet: no keeper key. Set KEYSTORE_FILE (+ KEYSTORE_PASSWORD_FILE) or PRIVATE_KEY (or OPERATER_OF_KEEPER_PRIVATE_KEY) to the operator key; ' +
          'every other key is refused before a transaction is built.',
      );
    }
    let contractOperator: `0x${string}`;
    try {
      contractOperator = await client.readContract({
        address: cfg.flashLiquidator,
        abi: flashLiquidatorAbi,
        functionName: 'operator',
      });
    } catch (err) {
      throw new Error(
        `refusing to start on ethereum mainnet: operator() could not be read from ${cfg.flashLiquidator} ` +
          `(${err instanceof Error ? err.message.split('\n')[0] : String(err)}), so the key cannot be proven to be the operator`,
      );
    }
    const refusal = operatorRefusal({
      signer: signingAddress,
      contractOperator,
      contract: cfg.flashLiquidator,
      chainName: entry.name,
    });
    if (refusal !== undefined) throw new Error(refusal);
    log.section('READINESS');
    log.info(`operator check: ${signingAddress} is operator() on ${cfg.flashLiquidator}`);
  }

  // The shared log's first row: who this keeper is, on which chain, at what version.
  void emit(LOOP_PROJECT, 'heartbeat', 'info', cfg.flashLiquidator ?? 'no-contract', {
    contract: cfg.flashLiquidator ?? null,
    chainId,
    operator: wallet?.account.address ?? cfg.operatorAddress ?? null,
    version: keeperVersion(),
  })
    .then((sent) => {
      if (!sent.ok) log.warn(`shared log heartbeat not written: ${sent.reason}`);
    })
    .catch((err: unknown) => {
      log.warn(`shared log heartbeat failed: ${err instanceof Error ? err.message.split('\n')[0] : String(err)}`);
    });

  if (!cfg.dryRun && wallet !== undefined) {
    log.warn(
      `live signer is ${wallet.account.address}, loaded from ${signer?.source ?? 'the environment'} — ` +
        'a software key holder. The keystore decrypts locally and never leaves this host; before this handles ' +
        'meaningful capital, move signing to a KMS/HSM or hardware wallet.',
    );
    if (fundingMode(cfg) === 'direct') {
      log.warn(
        'direct funding: the wallet must already hold each debt asset. Fund it, or set FLASH_LIQUIDATOR to trade without capital.',
      );
    }
  }

  const controller = new AbortController();
  const stop = (signal: string) => {
    if (controller.signal.aborted) process.exit(1);
    log.warn(`${signal} received — finishing this pass, then stopping`);
    controller.abort();
  };
  process.on('SIGINT', () => stop('SIGINT'));
  process.on('SIGTERM', () => stop('SIGTERM'));

  // The four head triggers. They decide what to look at and when; the send path
  // above stays the only sender, and a trigger that is switched off leaves the
  // poller with its own schedule. The socket needs a WebSocket global (Node 22+);
  // without it the runner says so and the poller carries on.
  // One hot list for the whole process: the trigger runner pushes into it, and
  // the keeper's fast pass reads exactly what was pushed.
  const hotBook = new HotList();
  const poke = new Poke();
  // Predictions read the current watch data and feed the trigger arm level.
  // A broken config falls back to the keeper's own configured threshold.
  let predictionConfig: PredictionConfig | undefined;
  try {
    const loaded = predictFromWatch();
    predictionConfig = loaded.config;
    log.info(`account predictions: ${loaded.rows.length} account(s) scored; trigger arm ${loaded.config.triggerLevels.arm}`, {
      critical: loaded.rows.filter((row) => row.tier === 'critical').length,
      high: loaded.rows.filter((row) => row.tier === 'high').length,
      medium: loaded.rows.filter((row) => row.tier === 'medium').length,
      low: loaded.rows.filter((row) => row.tier === 'low').length,
    });
  } catch (err) {
    predictionConfig = undefined;
    log.warn(
      `account predictions off: ${err instanceof Error ? err.message.split('\n')[0] : String(err)} — using configured trigger levels`,
    );
  }
  const armHealthFactor = predictionConfig?.triggerLevels.arm ?? cfg.armHealthFactor;
  // A head can arrive before runKeeper installs its health-warning reporter.
  // Buffer the readings and flush them once the reporter is ready.
  const pendingHealth: HealthReading[] = [];
  let reportHealth:
    | ((
        user: Address,
        healthFactor: number,
        debtUsd?: number,
        exact?: HealthReading,
        at?: bigint,
      ) => void)
    | undefined;
  const onHealthRead = (readings: readonly HealthReading[]): void => {
    for (const reading of readings) {
      const at = reading.block === undefined ? undefined : BigInt(reading.block);
      if (reportHealth !== undefined) reportHealth(reading.user, reading.healthFactor, reading.debtUsd, reading, at);
      else pendingHealth.push(reading);
    }
  };
  // The reserve list the price watch seeds from, shared so the head read can
  // price every reserve in the same Multicall3 it uses for the accounts. Empty
  // until the keeper's price watch seeds it; an empty list just means no price
  // rides a head.
  const reserves: { list: readonly Address[] } = { list: [] };
  /** Every crossing the triggers found, with the milliseconds it took. */
  const crossings: { block: number; accounts: number; ms: number; source: string }[] = [];
  const triggers = new TriggerRunner({
    url: cfg.wsRpcUrl,
    urls: cfg.wsRpcUrls,
    connect: (url) => socketFor(url),
    pool: cfg.poolAddress,
    oracle: cfg.oracle,
    // One block, one call: the accounts and the 15 reserve prices ride one
    // aggregate3, so the price read costs nothing extra per head.
    oracleForPrices: cfg.oracle,
    assets: () => reserves.list,
    flags: cfg.triggers,
    users: () => hotBook.users(Date.now(), { armTtlMs: cfg.armTtlMs, sweepMs: cfg.sweepMs }),
    priorityUsers: () => PRIORITY_ACCOUNTS,
    everyBlockUsers: () => HOT_NINETEEN_ACCOUNTS,
    currentBlock: () => client.getBlockNumber(),
    hot: hotBook,
    onHealth: onHealthRead,
    armHealthFactor,
    accountDataAbi: poolAbi,
    call: async (to, data, blockNumber) => {
      const answer = await client.call({ to, data, blockNumber });
      return answer.data ?? '0x';
    },
    gasPriceOf: async (hash) => {
      const tx = await client.getTransaction({ hash });
      return tx.gasPrice ?? null;
    },
    writeMissed: (line) => appendFileSync('logs/missed-opportunities.jsonl', line),
    log: (line) => log.info(line),
    // A dead or silent socket must be an error line, not an info line: this is the
    // one failure that used to look like a quiet market.
    loud: (line) => log.error(line),
    onPoolEvent: (event) => {
      // Borrow, Repay, Withdraw or Supply: this account's position changed at this
      // block. The event does not say the new health factor, so the entry carries
      // 0 — the documented "the read did not say" — and the read decides.
      const added = hotBook.push({
        user: event.user,
        healthFactor: 0,
        block: event.block,
        at: Date.now(),
        source: 'pool',
      });
      log.info(
        `triggers: pool ${event.kind} at ${event.block} for ${event.user}; ` +
          `${added ? 'pushed' : 'already newer in the hot list'}, hot list ${hotBook.size}`,
      );
      poke.wake('pool');
    },
    onCross: (crossed, block, ms) => {
      crossings.push({ block, accounts: crossed.length, ms, source: 'head' });
      log.info(
        `triggers: ${crossed.length} account(s) at or below the arm threshold at block ${block}; ` +
          `hot list ${hotBook.size}, wake after ${ms} ms from head arrival`,
      );
      // The keeper stops waiting on its own clock: the pass runs now, and reads
      // the accounts the read found at this block.
      poke.wake('cross');
    },
    onHead: (report) => {
      // Every head is a reason to read prices: the lane is the clock now, and the
      // read is one Multicall3 call the loop makes once per block, not per tick.
      poke.wake('head');
      if (report.status === 'FAILED') {
        // The timer path is the fallback, and the failure is named, never counted
        // as zero accounts. The keeper keeps its own schedule.
        log.warn(
          `triggers: head ${report.block} FAILED (${report.error ?? 'unknown'}) — timer path carries the watchlist`,
        );
        return;
      }
      void emit(LOOP_PROJECT, 'head', 'info', cfg.flashLiquidator ?? 'keeper', {
        block: report.block,
        accounts: report.accountsRead,
        hot: report.hot,
        ms: report.ms,
        transport: report.transport,
      })
        .then((sent) => {
          if (!sent.ok) log.warn(`shared log head row not written: ${sent.reason}`);
        })
        .catch((err: unknown) => {
          log.warn(`shared log head row failed: ${err instanceof Error ? err.message.split('\n')[0] : String(err)}`);
        });
    },
    onOracleMove: (asset, users, block) => {
      // The oracle named an asset. Re-read the watched accounts at that block and
      // hand the crossings over, so a price move becomes a hot entry in the block
      // it happened, not at the next sweep.
      void readAccountsAtHead({
        block,
        users,
        pool: cfg.poolAddress,
        accountDataAbi: poolAbi,
        call: async (to, data, blockNumber) => {
          const answer = await client.call({ to, data, blockNumber });
          return answer.data ?? '0x';
        },
        now: () => Date.now(),
        transport: 'ws',
        seenAt: Date.now(),
        armHealthFactor,
      })
        .then((report) => {
          if (report.status === 'FAILED') {
            log.warn(
              `triggers: oracle re-read of ${asset} at block ${block} FAILED (${report.error ?? 'unknown'}) — timer path carries it`,
            );
            return;
          }
          let pushed = 0;
          for (const crossing of report.crossed) {
            if (
              hotBook.push({
                user: crossing.user,
                healthFactor: crossing.healthFactor,
                block,
                at: Date.now(),
                source: 'oracle',
              })
            ) {
              pushed += 1;
            }
          }
          crossings.push({ block, accounts: report.crossed.length, ms: report.ms, source: 'oracle' });
          log.info(
            `triggers: oracle ${asset} at block ${block}; ${report.crossed.length} crossing(s), ${pushed} pushed, ` +
              `read ${report.ms} ms`,
          );
          onHealthRead(report.readings);
          if (pushed > 0) poke.wake('oracle');
        })
        .catch((err: unknown) => {
          log.warn(
            `triggers: oracle re-read failed (${err instanceof Error ? err.message.split('\n')[0] : String(err)}) — timer path carries it`,
          );
        });
    },
    onRival: (take) => {
      // The pool already paid this account at this block: no second attempt.
      hotBook.markTaken(take.user, take.block);
    },
  });
  if (typeof WebSocket === 'undefined') {
    log.warn('triggers: this runtime has no WebSocket global, so the socket trigger is off and the poller runs');
    // No socket will deliver a first head, so run the startup priority check here.
    void triggers.checkPriorityAtStartup().catch((err: unknown) => {
      log.warn(
        `triggers: startup priority check failed: ${err instanceof Error ? err.message.split('\n')[0] : String(err)}`,
      );
    });
  } else {
    triggers.start();
  }

  log.info('hot list: triggers push, the keeper reads', {
    armHealthFactor,
    armTtlMs: cfg.armTtlMs,
    sweepMs: cfg.sweepMs,
    crossings: crossings.length,
    push: triggers.health().line,
  });

  try {
    await runKeeper(cfg, client, wallet, {
      once: argv.has('--once'),
      signal: controller.signal,
      hotBook,
      poke,
      // The loop's timers are gated on this, so the socket pays for the pass and
      // a dead lane is reported instead of being read as a quiet market.
      reserves,
      onHealthReady: (report) => {
        reportHealth = report;
        for (const reading of pendingHealth.splice(0)) {
          const at = reading.block === undefined ? undefined : BigInt(reading.block);
          report(reading.user, reading.healthFactor, reading.debtUsd, reading, at);
        }
      },
      push: {
        live: () => triggers.health().state === 'live',
        blind: () => triggers.blindness(),
        head: () => triggers.head,
        prices: () => triggers.prices,
      },
      // S3: every live send needs a passed council trade targeting this
      // keeper contract on this chain. A missing key, table or proposal refuses.
      councilGate: async ({ chainId }) => {
        try {
          if (cfg.flashLiquidator === undefined) {
            return { ok: false, code: 'S3_NO_TARGET', reason: 'FLASH_LIQUIDATOR is not set; no council target' };
          }
          return await readCouncilTradeApproval(supabaseConfig(), {
            chain: String(chainId),
            kind: 'trade',
            targetContract: cfg.flashLiquidator,
          });
        } catch (err) {
          const message = err instanceof Error ? (err.message.split('\n')[0] ?? 'unknown') : String(err);
          return { ok: false, code: 'S3_COUNCIL_CONFIG', reason: message };
        }
      },
    });
  } finally {
    triggers.stop();
  }

  // A clean stop is still an event: a keeper that goes quiet without one row is
  // indistinguishable from a keeper that died.
  const stopped = await emit(LOOP_PROJECT, 'stopped', 'fatal', cfg.flashLiquidator ?? 'keeper', {
    reason: 'the keeper stopped',
    chainId,
  });
  if (!stopped.ok) log.warn(`shared log stopped row not written: ${stopped.reason}`);

  // viem's webSocket transport keeps an open socket and a ref'd keep-alive
  // interval, so without this the stopped keeper never exited and held
  // state/keeper.lock; the next start was refused as a second keeper. Closing
  // the socket lets the process end and its exit handler release the lock.
  closeRpcSockets(cfg.wsRpcUrl);
  for (const wsUrl of cfg.wsRpcUrls ?? []) {
    if (wsUrl !== cfg.wsRpcUrl) closeRpcSockets(wsUrl);
  }
}

/**
 * The WebSocket the trigger runner needs, from the runtime's own global.
 * A key in the URL is never logged: only the host is ever printed by the runner.
 */
function socketFor(url: string): TriggerSocket {
  const socket = new WebSocket(url);
  return {
    onOpen: (handler) => socket.addEventListener('open', () => handler()),
    onMessage: (handler) =>
      socket.addEventListener('message', (event) => {
        const data = (event as MessageEvent).data;
        handler(typeof data === 'string' ? data : '');
      }),
    onClose: (handler) => socket.addEventListener('close', () => handler()),
    onError: (handler) => socket.addEventListener('error', () => handler('the socket reported an error')),
    isOpen: () => socket.readyState === WebSocket.OPEN,
    send: (data) => {
      if (socket.readyState !== WebSocket.OPEN) throw new Error('Sent before connected.');
      socket.send(data);
    },
    close: () => socket.close(),
  };
}

main().catch(async (err: unknown) => {
  // A startup refusal (bad config, wrong chain, unreadable state) is still
  // reported and alerted, but it does not persist a halt: the operator fixes the
  // cause and restarts, rather than having to clear a halt the start created.
  // The shared log hears it first: a keeper that dies without a row is the
  // silent failure this handler exists to prevent.
  const stoppedRow = await emit(LOOP_PROJECT, 'stopped', 'fatal', 'keeper', {
    reason: 'the keeper failed to start or stopped with an error',
    error: describeFatal(err),
  });
  if (!stoppedRow.ok) log.warn(`shared log stopped row not written: ${stoppedRow.reason}`);
  await handleFatal(fatalSink, 'main', err, { halt: false });
});
