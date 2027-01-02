#!/usr/bin/env tsx
// PURPOSE: Operator script that runs rate budget for aave-keeper-base.
/**
 * Shared rate budget command (m368).
 *
 * --check      validate config/rate-budget.json and print the one planned schedule; never sends a request
 * --no-probe   write the live record from the table without sending a request
 * --json       print the full snapshot JSON
 * --probe      (default) send one governed probe to keyless OK-limit RPC hosts and to keyed hosts whose saved key exists
 */
import {
  checkRateBudgetBypass,
  checkRateBudgetLocations,
  loadRateBudgetConfig,
  loadRateBudgetLocations,
  rateBudgetUsageRows,
  safeCallsPerHour,
  validateRateBudgetConfig,
  radarScanCost,
  hasUsableLimit,
  sharedRateBudget,
  writeRateBudgetRecord,
  writeRateBudgetUsageToSupabase,
  type RateHost,
} from '../src/rate-budget.js';

const ROOT = process.cwd();
const args = new Set(process.argv.slice(2));
const checkOnly = args.has('--check');
const noProbe = args.has('--no-probe');
const wantJson = args.has('--json');
const config = loadRateBudgetConfig(ROOT);
const locations = loadRateBudgetLocations(ROOT);
const errors = validateRateBudgetConfig(config);
const locationErrors = checkRateBudgetLocations(ROOT, config, locations);
const bypassErrors = checkRateBudgetBypass(ROOT);
const allErrors = [...errors, ...locationErrors, ...bypassErrors];

if (allErrors.length > 0) {
  console.error(`rate budget FAILED: ${allErrors.length} error(s): config ${errors.length}, locations ${locationErrors.length}, bypass ${bypassErrors.length}`);
  for (const error of allErrors) console.error(`- ${error}`);
  process.exit(1);
}

const safeHour = safeCallsPerHour(config);
const radar = radarScanCost(config);

if (checkOnly) {
  console.log(`rate budget config OK: ${config.hosts.length} hosts, ${config.jobs.length} jobs, ${allErrors.length} errors, safe calls/hour ${safeHour}`);
  console.log(`locations OK: every host names its files and lines (${Object.values(locations).reduce((sum, list) => sum + list.length, 0)} locations); bypass check OK`);
  console.log(`radar scan cost: before ${radar.before.totalCalls} calls at ${radar.before.fixedPaceMs} ms fixed pace with no shared tracking; after planned ${radar.after.plannedCalls}, sent ${radar.after.sentCalls}, skipped ${radar.after.skippedCalls}`);
  process.exit(0);
}

function bearerEnv(spec: RateHost): string | undefined {
  const text = spec.keyEnv ?? '';
  for (const token of text.split(/[^A-Z0-9_]+/).filter((part) => part.length > 2 && part === part.toUpperCase())) {
    if (process.env[token]) return token;
  }
  return undefined;
}

interface ProbeTarget { url: string; init: RequestInit; redact?: string }

function probeTarget(spec: RateHost): ProbeTarget | undefined {
  const keylessRpc = spec.kind === 'rpc' && (spec.keyEnv === undefined || spec.keyEnv.trim() === '');
  if (keylessRpc) {
    const body = spec.host.startsWith('solana') || spec.host.includes('solana')
      ? { jsonrpc: '2.0', id: 1, method: 'getHealth' }
      : { jsonrpc: '2.0', id: 1, method: 'eth_blockNumber', params: [] };
    return {
      url: spec.id === 'tenderly-base' ? 'https://gateway.tenderly.co/public/base' : `https://${spec.host}`,
      init: { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body), signal: AbortSignal.timeout(8000) },
    };
  }
  if (spec.id === 'etherscan-v2' && process.env.ETHERSCAN_API_KEY) {
    const key = process.env.ETHERSCAN_API_KEY;
    return {
      url: `https://api.etherscan.io/v2/api?chainid=1&module=proxy&action=eth_blockNumber&apikey=${encodeURIComponent(key)}`,
      init: { method: 'GET', signal: AbortSignal.timeout(8000) },
      redact: key,
    };
  }
  if (spec.id === 'github-api' && process.env.GITHUB_TOKEN) {
    return {
      url: 'https://api.github.com/rate_limit',
      init: { method: 'GET', headers: { authorization: `Bearer ${process.env.GITHUB_TOKEN}`, accept: 'application/vnd.github+json', 'user-agent': 'aave-keeper-base-rate-budget' }, signal: AbortSignal.timeout(8000) },
      redact: process.env.GITHUB_TOKEN,
    };
  }
  if (spec.id === 'alchemy-rpc' && process.env.ALCHEMY_API_KEY) {
    const key = process.env.ALCHEMY_API_KEY;
    return {
      url: `https://eth-mainnet.g.alchemy.com/v2/${encodeURIComponent(key)}`,
      init: { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'eth_blockNumber', params: [] }), signal: AbortSignal.timeout(8000) },
      redact: key,
    };
  }
  return undefined;
}

const controller = sharedRateBudget();
const nowPt = new Intl.DateTimeFormat('en-US', { timeZone: 'America/Los_Angeles', dateStyle: 'short', timeStyle: 'medium' }).format(new Date());
let probed = 0;
let probeOk = 0;
let probeFailed = 0;
let skippedLimitFailed = 0;
let skippedKeyed = 0;

if (noProbe) {
  for (const spec of config.hosts) {
    if (!hasUsableLimit(spec)) {
      controller.setLiveState(spec.id, spec.limitStatus === 'NOT_CALLED'
        ? `NOT CALLED: link or reference row, no request sent; recorded ${spec.liveState}`
        : `FAILED limit: no documented numeric limit, no request sent; recorded ${spec.liveState}`);
    }
  }
} else {
  for (const spec of config.hosts) {
    if (!hasUsableLimit(spec) || spec.limit === null) {
      skippedLimitFailed += 1;
      controller.setLiveState(spec.id, spec.limitStatus === 'NOT_CALLED'
        ? `NOT CALLED: link or reference row, no request sent; recorded ${spec.liveState}`
        : `FAILED limit: no documented numeric limit, no request sent; recorded ${spec.liveState}`);
      continue;
    }
    const target = probeTarget(spec);
    if (target === undefined) {
      skippedKeyed += 1;
      const keyName = bearerEnv(spec);
      controller.setLiveState(spec.id, keyName === undefined
        ? `NOT_PROBED: no saved key for this host, no request sent; recorded ${spec.liveState}`
        : `NOT_PROBED: saved key exists but this command does not spend its quota; recorded ${spec.liveState}`);
      continue;
    }
    let lease;
    try {
      lease = await controller.acquire('radar-scan', { hostIds: [spec.id] });
    } catch (error) {
      // strict: probe refusal is recorded as a FAILED live state and never crashes the whole table run
      probeFailed += 1;
      controller.setLiveState(spec.id, `FAILED live probe: controller refused before send (${error instanceof Error ? error.message.split(':')[0] : 'error'})`);
      continue;
    }
    probed += 1;
    try {
      const response = await fetch(target.url, target.init);
      const text = await response.text();
      const rateLimited = response.status === 429 || /rate limit|too many requests|quota/i.test(text);
      if (rateLimited) {
        controller.recordLimitError(lease, response.status, `live probe HTTP ${response.status}`);
        probeFailed += 1;
        controller.setLiveState(spec.id, `FAILED live probe: rate limit HTTP ${response.status} at ${nowPt}`);
      } else if (!response.ok) {
        controller.recordOutcome(lease, { down: true, detail: `live probe HTTP ${response.status}` });
        probeFailed += 1;
        controller.setLiveState(spec.id, `FAILED live probe: HTTP ${response.status} at ${nowPt}`);
      } else {
        controller.recordSuccess(lease);
        probeOk += 1;
        controller.setLiveState(spec.id, `OK live probe HTTP ${response.status} at ${nowPt}`);
      }
    } catch (error) {
      // strict: probe network error is recorded as a down host and FAILED live state, never thrown
      controller.recordOutcome(lease, { down: true, detail: 'live probe network error' });
      probeFailed += 1;
      controller.setLiveState(spec.id, `FAILED live probe: network error ${error instanceof Error ? error.name : 'unknown'} at ${nowPt}`);
    }
  }
}

const written = writeRateBudgetRecord(ROOT, controller);
const snapshot = controller.snapshot();
let supabaseResult: string;
if (args.has('--no-supabase')) {
  supabaseResult = 'NOT WRITTEN: --no-supabase given';
} else {
  const stored = await writeRateBudgetUsageToSupabase(process.env, snapshot);
  supabaseResult = stored.ok
    ? `written ${stored.inserted} usage row(s) to public.${stored.table} at ${stored.readAt}`
    : `NOT WRITTEN: ${stored.reason}`;
  if (!stored.ok && args.has('--require-supabase')) {
    console.error(`rate budget Supabase FAILED: ${supabaseResult}`);
    process.exit(1);
  }
}
if (wantJson) {
  console.log(JSON.stringify({ ...snapshot, supabase: supabaseResult, usageRows: rateBudgetUsageRows(snapshot) }, null, 2));
} else {
  console.log(`rate budget live record written: ${written.state}, ${written.job}, ${written.telemetry}`);
  console.log(`supabase usage store: ${supabaseResult}`);
  console.log(`hosts ${snapshot.hosts.length}; active host ${snapshot.activeHost ?? 'none'}; total safe calls/hour ${snapshot.totalSafeCallsPerHour}; probes sent ${probed} (ok ${probeOk}, failed ${probeFailed}); skipped limit FAILED ${skippedLimitFailed}; skipped key-gated ${skippedKeyed}`);
  console.log('host | state | headroom % | limit | calls used | calls left | reset s | last error | locations | active');
  for (const host of snapshot.hosts) {
    const tier = host.limitStatus === 'OK' ? host.state : host.limitStatus === 'OPERATOR_BUDGET' ? 'OPERATOR_BUDGET' : host.limitStatus === 'NOT_CALLED' ? 'NOT_CALLED' : 'LIMIT_FAILED';
    const where = host.locations.length === 0 ? 'NONE' : `${host.locations[0]}${host.locations.length > 1 ? ` (+${host.locations.length - 1})` : ''}`;
    console.log(`${host.id} | ${tier} | ${host.headroomPct} | ${host.limit === null ? 'UNKNOWN' : `${host.limit} ${host.unit}`} | ${host.callsInWindow} | ${host.callsLeftWindow} | ${host.timeToResetSeconds} | ${host.lastError === null ? 'none' : host.lastError.replace(/\|/g, '/').slice(0, 60)} | ${where} | ${host.active ? 'YES' : 'no'}`);
  }
  console.log(`radar scan cost: before ${radar.before.totalCalls} calls; after planned ${radar.after.plannedCalls}, sent ${radar.after.sentCalls}, skipped ${radar.after.skippedCalls}`);
}
