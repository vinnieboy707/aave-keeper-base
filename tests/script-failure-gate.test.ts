// PURPOSE: Test file that checks script failure gate.test for aave-keeper-base.
/**
 * No silent failures in scripts/.
 *
 * A script that prints a FAILED or an error line and exits 0 is a bug: every
 * later check sees a green exit. The helper proves that rule on a fixture, then
 * runs every read-only or dry-run script that is safe in a test and asserts
 * exit 0 with no failure line. Scripts that need a network, a key, a deploy,
 * real money, a state write or long-running work are listed below with the
 * reason, and the list is checked to cover every file in scripts/.
 */
import assert from 'node:assert/strict';
import { mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { test } from 'node:test';
import { assertCleanExit, runScript, SCRIPTS_ROOT } from './helpers/script-run.js';

const SAFE_SCRIPTS: ReadonlyArray<readonly [string, readonly string[]]> = [
  ['check-agent-rules.mjs', []],
  ['command-line-check.mjs', []],
  ['check-rule-tests.mjs', []],
  ['config-keys-check.mjs', []],
  ['contracts-check.mjs', []],
  ['contract-address-check.mjs', []],
  ['criticality-check.mjs', []],
  ['security-check.mjs', []],
  ['layout-check.mjs', []],
  ['docs-check.mjs', []],
  ['process-order-check.mjs', []],
  ['check-runbook-sources.mjs', []],
  ['doc-scripts-check.mjs', []],
  ['conformance-check.mjs', []],
  ['check-agent-boards.mjs', []],
  ['agent-fleet.ts', ['check']],
  ['check-error-ladders.mjs', []],
  ['check-swallowed-errors.mjs', []],
  ['proof-register-check.mjs', []],
  ['fleet-check.mjs', []],
  ['index-check.mjs', []],
  ['status.mjs', ['--check']],
  ['doc-constants-check.mjs', []],
  ['check-stats.mjs', []],
  ['api-routes-check.ts', []],
  ['model-fallback-check.ts', []],
  ['liquidation-check.mjs', []],
  ['dive-board-check.mjs', []],
  ['matrix-check.mjs', []],
  ['flash-lender-charts.ts', []],
  ['workflows-check.mjs', []],
  ['runbook-lock-check.mjs', []],
  ['strict-check.mjs', []],
  ['controls-check.mjs', []],
  ['device-report.mjs', []],
  ['secrets-check.ts', []],
  ['loops-check.ts', []],
  ['policy-check.ts', []],
  ['caps-check.ts', []],
  ['chains-config-check.ts', []],
  ['spec-check.ts', []],
  ['ledger-verify.ts', []],
  ['audit-verify.ts', []],
  ['integrity.ts', []],
  ['integrations-status.ts', []],
  ['payout-report.ts', []],
  ['timeline.ts', ['--check']],
  ['guide.ts', ['--status']],
  ['docs-gen.ts', ['--check']],
  ['definitions-check.mjs', []],
  ['rate-budget.ts', ['--check']],
  ['ops-self-maintain.ts', ['--check']],
  ['active-listening-check.mjs', []],
  ['cited-check.mjs', []],
  ['canon-check.mjs', []],
  ['vocabulary-canon-check.ts', []],
  ['money-plan-check.mjs', []],
  ['webhook-routing-check.mjs', []],
  ['env-canon-check.ts', []],
  ['known-errors-check.ts', []],
  ['complete-check.ts', []],
  ['profit-track-check.ts', []],
  ['strict-standard-check.ts', []],
  ['profit-report.ts', []],
];

/** Every other script in scripts/, with the reason it is not run in a test. */
const SKIPPED: Readonly<Record<string, string>> = {
  'backfill-liquidations.ts': 'needs Supabase and RPC writes; its cursor and RPC fallback rules are covered by tests/backfill-cursor.test.ts and tests/backfill-rpc.test.ts',
  'liquidation-oracle.ts': 'needs Supabase and multi-chain RPC reads; its rules, scorecard, feedback and indicators are covered by tests/liquidation-oracle.test.ts and tests/liquidation-indicators.test.ts',
  'rate-monitor.ts': 'webhook-first rate monitor CLI: --seed and --verify need provider network reads and keys; ranking, webhook apply and widening schedule rules are covered by tests/rate-monitor.test.ts',
  'aave-history-scan.ts': 'needs Etherscan V2 and Tenderly network reads and writes the scan checkpoint and manifest',
  'aave-health-sweep.ts': 'needs mainnet RPC, Etherscan V2 and Tenderly network reads and writes health checkpoints, manifest and proof page; the offline guard is tests/aave-health-sweep.test.ts',
  'borrower-buckets-enrich.mjs': 'needs mainnet RPC reads and writes the enrichment checkpoint under state/borrower-buckets',
  'borrower-buckets-lib.mjs': 'helper library imported by the borrower-buckets scripts; no CLI entry',
  'borrower-buckets-quotes.mjs': 'needs mainnet RPC reads and writes the quotes checkpoint under state/borrower-buckets',
  'borrower-buckets-scan.mjs': 'needs mainnet RPC reads and writes the scan checkpoint under state/borrower-buckets',
  'borrower-buckets-score.mjs': 'reads the state/borrower-buckets checkpoints and writes the result files',
  'activate.ts': 'runs live activation steps, prompts a person and writes activation state',
  'agent-board.mjs': 'writes the agent board store',
  'allow-paths.ts': 'owner send path: network reads and a key path; exits 1 loudly on a path failure (m306)',
  'arbitrage-scan.ts': 'needs network RPC reads (finding m301 fixed separately)',
  'arb-spray.ts': 'spray runner CLI: needs network RPC reads and, for a live send, the operator key and a ready contract; policy rules are covered by tests/arb-spray.test.ts and the local fork proof is scripts/arb-spray-fork.ts',
  'arb-spray-measure.ts': 'read-only measurement CLI: needs saved scan samples (--sample-dir) or network RPC reads (--live) and writes the --out artifact; its pure summary rules, CLI wiring and red/green proofs are covered by tests/arb-spray-measure.test.ts',
  'arb-spray-ready.ts': 'read-only readiness CLI: needs network RPC reads of the target contract and prints FAILED on a stale address; its pure evaluator, pinned fresh reader and CLI wiring are covered by tests/arb-spray-ready.test.ts',
  'arb-spray-fork.ts': 'local anvil fork proof: needs an upstream MAINNET_FORK_RPC_URL and a local anvil binary; the real CLI is run against the fork, never mainnet',
  'venue-matrix.ts': 'read-only same-asset venue matrix CLI: needs network RPC reads across ethereum, base and arbitrum and writes the --out data file; its pure builder, rate-limit backoff and CLI wiring are covered by tests/venue-matrix.test.ts',
  'lender-pair-scan.ts': 'read-only live RPC lender and pair scan across ethereum, base and arbitrum that writes the --out data/lender-pair-rules-2026-12-28.json data file; its pure rule validation, ranking and scan are covered by tests/lender-rules.test.ts',
  'arb-spray-ping.ts': 'read-only repeat ping tracker CLI: needs network RPC reads and pings on the named steady interval until net closes; its pure tracker, measured thresholds, durable log and CLI wiring are covered by tests/arb-spray-ping.test.ts',
  'arb-heartbeat.ts': 'needs network RPC, Jupiter and Solana RPC reads across every venue and chain; its pure rules are covered by tests/arb-heartbeat.test.ts',
  'dashboard.sh': 'interactive terminal dashboard for PHONE (Termux) and LAPTOP (Ubuntu); every menu action and helper is covered by tests/terminal-dashboard.test.ts with fake PATH tools and its own temporary repo and home',
  'dashboard-build.mjs': 'builds docs/dashboard/index.html from the committed snapshot; its rendering and read-time rules are covered by tests/command-deck.test.ts',
  'dashboard-refresh.mjs': 'needs GitHub API, Supabase and RPC network reads and writes docs/dashboard/snapshot.json; its snapshot and failure rules are covered by tests/command-deck.test.ts',
  'opportunity-radar.ts': 'needs paced network host probes and writes data/radar and state/radar history; its pure alert rules and coverage guards are tests/opportunity-radar.test.ts',
  'api-routes.ts': 'prints recorded FAILED rows for the ten dead APIs and probes live APIs when the three working keys are set; the offline guard is scripts/api-routes-check.ts',
  'ai-status.ts': 'read-only env status CLI that loads env layers, reads config/ai-resources.json and prints SET or MISSING with no value; its logic is covered by tests/agents-md-numbers.test.ts',
  'money-capabilities.ts': 'read-only status CLI that reads the tracked watch output and probes working APIs when their keys are set; its pure report logic and source contract are covered by tests/money-capabilities.test.ts',
  'model-providers.ts': 'probes live model providers (OpenRouter, Groq, Gemini, Cloudflare and keyless Pollinations) and prints FAILED rows for any provider that fails; the offline guard is scripts/model-fallback-check.ts',
  'audit-seal.ts': 'appends to the audit chain and writes state',
  'audit-repair.ts': 'renames a broken audit log and appends a chain-start line; logic and CLI output are covered by tests/audit-repair.test.ts',
  'balance.ts': 'needs network RPC reads and a key',
  'bidder.ts': 'needs network RPC reads',
  'competition.mjs': 'needs network RPC reads (finding m301 fixed separately)',
  'crossing-eta.ts': 'writes data and docs output files',
  'crossing-watch.ts': 'needs network RPC reads',
  'db-migrate.ts': 'database/Supabase migration',
  'db-sync.ts': 'database/Supabase write',
  'debt-loop.ts': 'needs network reads and sends alerts',
  'dive-board.mjs': 'needs mainnet RPC reads and writes jobs/dive-board/latest.json and latest.md; its offline guard is scripts/dive-board-check.mjs and tests/dive-board.test.ts',
  'watch-dive.mjs': 'runs scripts/dive-board.mjs each minute (network RPC reads) and writes marks under state/dive-board; its pure mark rules are covered by tests/dive-board.test.ts',
  'deploy-gate.ts': 'deploy gate: network reads',
  'deploy-stage.ts': 'needs the Supabase network and a real completed_stages row; read-only GET, writes only the local stage file',
  'deploy-universal.ts': 'deploy and owner send (money path)',
  'deploy.ts': 'deploy and owner send (money path)',
  'empty-check.mjs': 'runs the unit test suite (nested test runner)',
  'ensure-contract-artifact.mjs': 'compiles the contract and writes contracts/build',
  'executor.ts': 'needs network RPC reads and the signing boundary',
  'eyes-scan.ts': 'needs network RPC reads',
  'feed.ts': 'live websocket watch (long-running)',
  'finish-mainnet.ts': 'money path: writes secrets and funds the operator',
  'fork-mainnet.ts': 'needs a network fork and runs a money rehearsal',
  'gap-watch.ts': 'network RPC loop that writes job state',
  'gate-100.mjs': 'needs network RPC reads',
  'headstart-go.mjs': 'needs network RPC reads and writes headstart state',
  'headstart.ts': 'needs network RPC reads and writes headstart state',
  'history-indicators.mjs': 'writes data/discovery output file',
  'hub.ts': 'needs the Chronos hub network and signed events',
  'import-secrets.mjs': 'reads and writes secret files',
  'jobs.ts': 'Supabase/network jobs',
  'keeper-alive.ts': 'needs live keeper lock and heartbeat state files; exits 1 loudly when they are missing',
  'keeper-command.ts': 'operator command: reads chain and key state and has owner send paths',
  'keys-check.ts': 'reads keys and network state',
  'latency.ts': 'needs network RPC reads',
  'host-latency.mjs': 'needs network RPC and API reads; writes state/latency.json and data/host-latency-2026-12-23.json',
  'ledger-open.ts': 'ledger write / Supabase',
  'liquidation-scout.mjs': 'needs network RPC reads and writes data/docs (finding m301 fixed separately)',
  'liquidation-watch.mjs': 'needs network RPC reads',
  'live-analysis.ts': 'needs network RPC reads',
  'live-start.mjs': 'starts and stops keeper processes',
  'loop.ts': 'runs the keeper loop and writes loop state',
  'mainnet-status.mjs': 'needs network RPC reads',
  'make-a-trade.ts': 'money path: signs and sends a trade',
  'measure-base-venues.ts': 'needs network RPC reads',
  'mutation-check.mjs': 'runs mutation tests (nested long test runner)',
  'oneinch.ts': 'needs the 1inch API network and a key',
  'ops-apply.ts': 'applies operations and writes state',
  'ops-monitor.ts': 'needs network monitoring reads',
  'path-scan.ts': 'needs network RPC reads',
  'phone-jobs.mjs': 'runs nested jobs over network/Supabase',
  'phone-live.ts': 'money path: live phone start',
  'phone-sql.mjs': 'needs Supabase network and an access token',
  'pool-scan.ts': 'needs network RPC reads',
  'posture.mjs': 'runs the gates again and writes state/posture.json',
  'preflight.ts': 'reads keys and network state',
  'price-shock.ts': 'needs network RPC reads and writes data/docs',
  'queue-floor-check.mjs': 'needs Supabase key and network',
  'reconcile.ts': 'needs network/ledger reads and writes',
  'records-export.ts': 'writes the export file',
  'red-check.mjs': 'runs a deliberately broken test (nested test runner)',
  'rehearse-first-send.ts': 'money path rehearsal: needs network and signing setup',
  'reliquidation-focus.ts': 'needs network RPC reads',
  'repair.ts': 'performs repair actions (restarts services)',
  'replay.ts': 'reads network/state replay data',
  'report.ts': 'needs network/Supabase report data',
  'rescue-tokens.ts': 'money path: signs and sends a token rescue',
  'review-idle.sh': 'long-running idle reviewer',
  'rpc-check.ts': 'needs network RPC reads',
  'runbook-sync.mjs': 'Supabase write',
  'sanctions-refresh.ts': 'needs network fetch and writes data',
  'secrets.ts': 'reads and writes secret files',
  'serve.ts': 'starts the web server',
  'site-build.ts': 'writes dist/site from repository files; covered by tests/site.test.ts',
  'site-check.ts': 'checks dist/site and prints named FAILED lines; covered by tests/site.test.ts',
  'site-serve.ts': 'starts the read-only website server; covered by tests/site.test.ts',
  'daily-ops.ts': 'writes dated reports and weekly archives; covered by tests/daily-ops.test.ts',
  'executor-double-tap.ts': 'needs OWNER_WALLET and quote, cost, dry-run and price files; pure guarded double-tap logic is covered by tests/executor-double-tap.test.ts',
  'price-ping.ts': 'prints host budget and with --live makes network Aave oracle reads; pure read and price-book logic is covered by tests/price-ping.test.ts',
  'continuous-runner.ts': 'long-running always-on runner (runs until dead or --once) that needs wallet, quote and dry-run JSON files; pure cycle logic is covered by tests/continuous-runner.test.ts',
  'docs-site-build.mjs': 'builds docs-site/dist; covered by tests/docs-site.test.ts',
  'docs-site-check.mjs': 'builds and checks docs-site/dist; covered by tests/docs-site.test.ts',
  'period-reports.ts': 'writes quarterly or yearly report files and needs a mode argument',
  'send-mainnet-gas.ts': 'operator send (money path): one fixed 0.0008 ETH transfer to the owner; the guards and a mocked send are covered by tests/send-mainnet-gas.test.ts',
  'set-min-profit-bps.ts': 'owner send (money path)',
  'set-operator.ts': 'owner send (money path)',
  'solana-scan.ts': 'needs Solana network RPC reads',
  'solomon.mjs': 'needs Supabase/network error-log reads and writes',
  'status.ts': 'needs network RPC reads and a key',
  'contract-connections-read.mjs': 'needs network RPC reads and writes data/contract-connections-<date>.json',
  'stop-old-keeper.mjs': 'stops processes (mutating)',
  'supabase-sync.ts': 'Supabase write',
  'sweep.ts': 'money path: signs and sends a token sweep',
  'telemetry.ts': 'reads telemetry and activation state; operator board command',
  'terminal-pickup.mjs': 'needs Supabase/network queue rows and writes pickup state',
  'test-audit-verify.sh': 'shell test runner (nested test, runs audit tests)',
  'test-contract.sh': 'runs forge contract tests',
  'test-fork.mjs': 'needs network fork and runs a money rehearsal',
  'test-review-idle.sh': 'shell test runner (nested test, runs review tests)',
  'time-chain-paths.ts': 'needs network RPC reads',
  'universal-deploy.ts': 'deploy (money path)',
  'universal-owner-setup.mjs': 'owner setup (money path)',
  'universal-verify.ts': 'needs network RPC verification',
  'universe.ts': 'needs network RPC reads',
  'verify-chains.ts': 'needs network RPC reads',
  'verify-contract.ts': 'needs network contract verification',
  'venue-lender-matrix.ts': 'needs network RPC and Jupiter reads; writes data/discovery/venue-lender-matrix-2026-12-23.json',
  'watch-near-alerts.ts': 'needs network RPC reads and sends alerts',
  'watch-near.mjs': 'needs network RPC reads and writes output',
  'watch.ts': 'live websocket watch (long-running)',
  'scout-radar.ts': 'read-only scout radar live pass: needs network RPC reads across Ethereum, Base and Arbitrum plus a keyless Jupiter quote on Solana; its registry, plan and validator are covered by tests/scout-radar.test.ts',
  'system-one.ts': 'read-only System 1 live pass needing network RPC and venue reads; pipeline logic is covered by tests/system-one.test.ts',
  'winning-contracts-scan.mjs': 'needs network RPC reads',
};

test('the helper fails a fixture script that prints FAILED and exits 0', () => {
  const dir = mkdtempSync(join(tmpdir(), 'script-failure-fixture-'));
  try {
    const fixture = join(dir, 'prints-failed.mjs');
    writeFileSync(fixture, "console.log('FAILED: fixture read failed');\nprocess.exit(0);\n");
    const result = runScript(fixture, { cwd: dir });
    assert.equal(result.status, 0, 'the fixture exits 0');
    assert.deepEqual(result.failureLines, ['FAILED: fixture read failed']);
    assert.throws(
      () => assertCleanExit(result, 'fixture'),
      /fixture exited 0 but printed 1 failure line\(s\): FAILED: fixture read failed/,
    );
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

// The vocabulary occurrence canon scans every indexed file; on a busy shared VM
// that clean read can take longer than the 120 s default, so it gets a longer
// bound while still requiring a clean exit 0 and no failure line.
const SAFE_SCRIPT_TIMEOUT_MS: Readonly<Record<string, number>> = {
  'check-stats.mjs': 300_000,
  'integrity.ts': 300_000,
  'vocabulary-canon-check.ts': 300_000,
};

for (const [script, args] of SAFE_SCRIPTS) {
  test(`scripts/${script}${args.length > 0 ? ` ${args.join(' ')}` : ''} exits 0 without a failure line`, () => {
    const timeoutMs = SAFE_SCRIPT_TIMEOUT_MS[script];
    const result = runScript(join(SCRIPTS_ROOT, script), { args, ...(timeoutMs === undefined ? {} : { timeoutMs }) });
    assertCleanExit(result, `scripts/${script}`);
  });
}

test('every script under scripts/ is either run by a test or listed as skipped with a reason', () => {
  const files = readdirSync(SCRIPTS_ROOT)
    .filter((name) => /\.(ts|mjs|sh)$/.test(name))
    .sort();
  const covered = new Set([...SAFE_SCRIPTS.map(([script]) => script), ...Object.keys(SKIPPED)]);
  const missing = files.filter((name) => !covered.has(name));
  const extra = [...covered].filter((name) => !files.includes(name));
  assert.deepEqual(missing, [], `scripts not covered by the safe list or the skip list: ${missing.join(', ')}`);
  assert.deepEqual(extra, [], `safe/skip list names files that do not exist: ${extra.join(', ')}`);
  for (const [name, reason] of Object.entries(SKIPPED)) {
    assert.ok(reason.trim().length > 0, `${name} needs a skip reason`);
  }
});

test('read-only scanners set a non-zero exit when they print a failure line', () => {
  const checks: ReadonlyArray<readonly [string, string, RegExp]> = [
    [
      'arbitrage-scan.ts',
      fileURLToPath(new URL('../scripts/arbitrage-scan.ts', import.meta.url)),
      /if \(anyFailed\) process\.exitCode = 1;/,
    ],
    [
      'arb-spray-ping.ts',
      fileURLToPath(new URL('../scripts/arb-spray-ping.ts', import.meta.url)),
      /if \(failures\.length > 0\) process\.exitCode = 1;/,
    ],
    [
      'liquidation-scout.mjs',
      fileURLToPath(new URL('../scripts/liquidation-scout.mjs', import.meta.url)),
      /if \(failures\.length > 0\) process\.exitCode = 1;/,
    ],
    [
      'competition.mjs',
      fileURLToPath(new URL('../scripts/competition.mjs', import.meta.url)),
      /if \(failures\.length > 0\) process\.exitCode = 1;/,
    ],
  ];
  for (const [script, path, pattern] of checks) {
    const text = readFileSync(path, 'utf8');
    assert.match(text, pattern, `scripts/${script} must exit non-zero after printing a failure line`);
  }
});
