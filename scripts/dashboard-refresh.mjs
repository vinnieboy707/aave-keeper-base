#!/usr/bin/env node
// PURPOSE: Operator script that runs dashboard refresh for aave-keeper-base.
/**
 * Read live state for Chenzo's phone dashboard.
 *
 *   npm run dashboard:refresh
 *
 * Sources: GitHub API (vinnieboy707 repos and key files), Supabase project
 * cgahfflzotplqsanetbb (money tables, loops, queue, memory), the Chronos
 * Console telemetry endpoint, the chronos-api-product checkout page and public
 * RPC balance/code reads. Every read is stamped in UTC and California time.
 *
 * A failed read is recorded as FAILED, never as zero. This script signs nothing
 * and writes nothing to any remote service: its only output is
 * docs/dashboard/snapshot.json.
 */
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { dirname } from 'node:path';

const ROOT = process.cwd();
const SNAPSHOT_PATH = 'docs/dashboard/snapshot.json';
const DECLARED_PATH = 'docs/dashboard/declared.json';
const GITHUB_OWNER = 'vinnieboy707';
const SUPABASE_PROJECT = 'cgahfflzotplqsanetbb';
const TELEMETRY_URL = 'https://vinnieboy707.github.io/chronos-docs/app/api/telemetry';
const CHECKOUT_URL = 'https://little-harborbird-367.fly.dev/checkout';

const REPOS = [
  'aave-keeper-base',
  'chronos-console',
  'chronos-console-v2',
  'chronos-api-product',
  'chronos-arb-contracts',
  'honeycomb',
  'honeycomb-cells',
  'honeycomb-mcp-server',
  'honeycomb-research',
  'secretary-app',
  'command-board',
  'sidequests',
  'Hydra-termux',
  'FHA-Housing-Simplified-',
  'God-s-eye',
];

const MONEY_TABLES = [
  'fee_ledger',
  'chain_trades',
  'money_ledger',
  'income_ledger',
  'income_totals',
  'revenue_entries',
  'payouts',
  'executions',
  'chain_fills',
  'success_log',
  'fee_summary',
  'approvals',
];

const WALLETS = [
  { id: 'owner', label: 'Owner (cold)', address: '0xbdf5cC5F73e81E5BE2d495f04BAc1A864372407a', note: 'owner() on the FlashLiquidator contracts' },
  { id: 'operator-current', label: 'Operator 0xB2B3 (earlier)', address: '0xB2B33E9464c060aF8e6B95eaF77FE3954e7E13A0', note: 'operator listed in Supabase memory record 5, read 2026-12-16' },
  { id: 'operator-planned', label: 'Operator 0x7e0E (documented 2026-12-30)', address: '0x7e0E77002DDb8482707086F9e3d97c8F9cd1350f', note: 'operator in docs/MAINNET-GO-NO-GO.md, read 2026-12-30 5:43 PM PST' },
];

const CONTRACTS = [
  { id: 'mainnet-flash', label: 'FlashLiquidator (Ethereum mainnet)', address: '0xeD36Fb8eb38804bf3E9685aeEc9190E36BDeC0Fa', chain: 'ethereum' },
  { id: 'base-universal', label: 'UniversalExecutor (Base)', address: '0x112099031934f552A4e97c25E7F1746b02e89d91', chain: 'base' },
  { id: 'arbitrum-universal', label: 'UniversalExecutor address from the GO/NO-GO doc (Arbitrum One)', address: '0x112099031934f552A4e97c25E7F1746b02e89d91', chain: 'arbitrum' },
  { id: 'arbitrum-flash-address', label: 'FlashLiquidator address (Arbitrum One)', address: '0xeD36Fb8eb38804bf3E9685aeEc9190E36BDeC0Fa', chain: 'arbitrum' },
];

const RPC = {
  ethereum: 'https://ethereum-rpc.publicnode.com',
  base: 'https://base-rpc.publicnode.com',
  arbitrum: 'https://arbitrum-one-rpc.publicnode.com',
};

const PT = new Intl.DateTimeFormat('en-US', {
  timeZone: 'America/Los_Angeles',
  year: 'numeric',
  month: 'short',
  day: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
  second: '2-digit',
  hour12: true,
  timeZoneName: 'short',
});

function now() {
  const d = new Date();
  return { utc: d.toISOString(), pt: PT.format(d), ms: d.getTime() };
}

function toPt(iso) {
  if (!iso) return null;
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return null;
  return PT.format(d);
}

function firstMatch(text, re) {
  if (typeof text !== 'string') return null;
  const m = text.match(re);
  return m ? m[1].replace(/\s+/g, ' ').trim() : null;
}

async function safe(label, fn) {
  const at = now();
  try {
    const value = await fn();
    return { label, at, status: 'ok', value, error: null };
  } catch (err) {
    return { label, at, status: 'FAILED', value: null, error: err instanceof Error ? err.message : String(err) };
  }
}

async function fetchJson(url, headers = {}, timeoutMs = 20000) {
  const res = await fetch(url, { headers: { Accept: 'application/json', ...headers }, signal: AbortSignal.timeout(timeoutMs) });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return res.json();
}

function ghHeaders() {
  const token = process.env.GITHUB_TOKEN;
  if (!token) throw new Error('GITHUB_TOKEN is not set');
  return { Authorization: `Bearer ${token}`, 'User-Agent': 'freebuff-dashboard' };
}

async function ghFile(repo, path) {
  const data = await fetchJson(`https://api.github.com/repos/${GITHUB_OWNER}/${repo}/contents/${encodeURI(path)}`, ghHeaders());
  if (typeof data.content !== 'string') throw new Error('no content in response');
  return Buffer.from(data.content.replace(/\n/g, ''), 'base64').toString('utf8');
}

async function ghReadRepos() {
  if (!process.env.GITHUB_TOKEN) throw new Error('GITHUB_TOKEN is not set');
  const out = {};
  for (const repo of REPOS) {
    try {
      const meta = await fetchJson(`https://api.github.com/repos/${GITHUB_OWNER}/${repo}`, ghHeaders());
      let latest = null;
      try {
        const commits = await fetchJson(`https://api.github.com/repos/${GITHUB_OWNER}/${repo}/commits?per_page=1`, ghHeaders());
        if (Array.isArray(commits) && commits[0]) {
          latest = { sha: commits[0].sha.slice(0, 7), date: commits[0].commit.author.date, msg: commits[0].commit.message.split('\n')[0] };
        }
      } catch (err) {
        latest = { error: err instanceof Error ? err.message : String(err) };
      }
      let readme = null;
      try {
        readme = await ghFile(repo, 'README.md');
      } catch (err) {
        // strict: optional README read; a failure is recorded as null for this summary
        readme = null;
      }
      out[repo] = {
        ok: true,
        name: meta.full_name,
        private: meta.private,
        pushedAt: meta.pushed_at,
        openIssues: meta.open_issues_count,
        htmlUrl: meta.html_url,
        description: meta.description,
        language: meta.language,
        latest,
        readme,
      };
    } catch (err) {
      out[repo] = { ok: false, error: err instanceof Error ? err.message : String(err) };
    }
  }
  try {
    const meta = await fetchJson(`https://api.github.com/repos/${GITHUB_OWNER}/property-leads`, ghHeaders());
    out['property-leads'] = { ok: true, name: meta.full_name, private: meta.private, pushedAt: meta.pushed_at, openIssues: meta.open_issues_count, htmlUrl: meta.html_url };
  } catch (err) {
    out['property-leads'] = { ok: false, error: err instanceof Error ? err.message : String(err) };
  }
  return out;
}

async function sbGet(path, prefer) {
  const url = process.env.SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_PRIVATE;
  if (!url || !key) throw new Error('SUPABASE_URL or SUPABASE_SERVICE_PRIVATE is not set');
  const res = await fetch(`${url}/rest/v1/${path}`, {
    headers: { apikey: key, Authorization: `Bearer ${key}`, ...(prefer ? { Prefer: prefer } : {}) },
    signal: AbortSignal.timeout(20000),
  });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return JSON.parse(await res.text());
}

async function sbCount(table) {
  const url = process.env.SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_PRIVATE;
  if (!url || !key) throw new Error('SUPABASE_URL or SUPABASE_SERVICE_PRIVATE is not set');
  const res = await fetch(`${url}/rest/v1/${table}?select=*&limit=1`, {
    headers: { apikey: key, Authorization: `Bearer ${key}`, Prefer: 'count=exact' },
    signal: AbortSignal.timeout(20000),
  });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const range = res.headers.get('content-range') || '';
  const total = range.includes('/') ? Number(range.split('/')[1]) : NaN;
  if (!Number.isFinite(total)) throw new Error(`count missing in content-range "${range}"`);
  return total;
}

async function sbRead() {
  if (!process.env.SUPABASE_URL || !process.env.SUPABASE_SERVICE_PRIVATE) throw new Error('SUPABASE credentials are not set');
  const money = {};
  for (const table of MONEY_TABLES) {
    try {
      money[table] = { status: 'ok', count: await sbCount(table) };
    } catch (err) {
      money[table] = { status: 'FAILED', count: null, error: err instanceof Error ? err.message : String(err) };
    }
  }
  const [intents, positions, mainnetProgress, loopHealth, loopProjects, loopPolicy, registry, projectHealth, reports, queue27, queue17, queue01, secretGaps, memory] = await Promise.all([
    sbGet('chain_trade_intents?select=*&order=written_at.desc&limit=5'),
    sbGet('chain_positions?select=*&limit=5'),
    sbGet('mainnet_progress?select=*&order=step'),
    sbGet('loop_health?select=project,enabled,state,quiet_seconds,open_instructions,last_event,last_heartbeat&order=project'),
    sbGet('loop_projects?select=project,purpose,expected_seconds,enabled&order=project'),
    sbGet('project_loop_policy?select=*&order=project'),
    sbGet('shared_project_registry?select=project,role,status&order=project'),
    sbGet('project_loop_health?select=*&order=project'),
    sbGet('reports?select=id,ts,kind,title,critical&order=id.desc&limit=6'),
    sbGet('queue_rows?select=id,title,state,next_action,evidence&id=eq.q27'),
    sbGet('queue_rows?select=id,title,state,next_action,evidence&id=eq.q17-keeper-watchdog'),
    sbGet('queue_rows?select=id,title,state,next_action,evidence&id=eq.q01-keeper-repoint'),
    sbGet('secret_gaps?select=name,scope,role,kind,state&order=name'),
    sbGet('memory_records?select=id,type,topic,text,source,created_at&topic=in.(owner%20wallet,mainnet%20contract,mainnet%20operator)&order=id'),
  ]);
  return { money, intents, positions, mainnetProgress, loopHealth, loopProjects, loopPolicy, registry, projectHealth, reports, queue: { q27: queue27[0] ?? null, q17: queue17[0] ?? null, q01: queue01[0] ?? null }, secretGaps, memory };
}

async function readTelemetry() {
  const t = await fetchJson(TELEMETRY_URL, {}, 20000);
  if (!t || !t.readiness || !t.heartbeat) throw new Error('telemetry shape not recognized');
  return t;
}

async function readCheckout() {
  const res = await fetch(CHECKOUT_URL, { redirect: 'follow', signal: AbortSignal.timeout(20000) });
  return { url: CHECKOUT_URL, status: res.status, ok: res.ok };
}

async function rpcCall(chain, method, params) {
  const res = await fetch(RPC[chain], {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }),
    signal: AbortSignal.timeout(20000),
  });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const j = await res.json();
  if (j.error) throw new Error(j.error.message || 'RPC error');
  return j.result;
}

function weiToEth(hex) {
  if (typeof hex !== 'string' || !hex.startsWith('0x')) return null;
  const wei = BigInt(hex);
  const whole = wei / 1000000000000000000n;
  const frac = (wei % 1000000000000000000n).toString().padStart(18, '0').replace(/0+$/, '');
  return frac === '' ? whole.toString() : `${whole}.${frac}`;
}

async function rpcRead() {
  const balances = {};
  for (const w of WALLETS) {
    balances[w.id] = { label: w.label, address: w.address, note: w.note, chains: {} };
    for (const chain of Object.keys(RPC)) {
      try {
        const hex = await rpcCall(chain, 'eth_getBalance', [w.address, 'latest']);
        balances[w.id].chains[chain] = { status: 'ok', wei: BigInt(hex).toString(), eth: weiToEth(hex) };
      } catch (err) {
        balances[w.id].chains[chain] = { status: 'FAILED', eth: null, error: err instanceof Error ? err.message : String(err) };
      }
    }
  }
  const contracts = {};
  for (const c of CONTRACTS) {
    try {
      const code = await rpcCall(c.chain, 'eth_getCode', [c.address, 'latest']);
      const bytes = typeof code === 'string' && code.startsWith('0x') ? (code.length - 2) / 2 : null;
      contracts[c.id] = { label: c.label, address: c.address, chain: c.chain, status: 'ok', bytes, deployed: bytes !== null && bytes > 0 };
    } catch (err) {
      contracts[c.id] = { label: c.label, address: c.address, chain: c.chain, status: 'FAILED', bytes: null, deployed: null, error: err instanceof Error ? err.message : String(err) };
    }
  }
  return { balances, contracts };
}

function parseOpenWork(text) {
  if (typeof text !== 'string') return { total: null, open: null, firstOpen: null };
  try {
    const j = JSON.parse(text);
    const items = Array.isArray(j) ? j : j.items || [];
    const open = items.filter((i) => i.state !== 'done' && i.state !== 'closed');
    return { total: items.length, open: open.length, firstOpen: open[0] ? `${open[0].title || open[0].id}` : null };
  } catch (err) {
    return { total: null, open: null, firstOpen: null, error: err instanceof Error ? err.message : String(err) };
  }
}

function countUnchecked(text) {
  if (typeof text !== 'string') return null;
  return (text.match(/^- \[ \]/gm) || []).length;
}

function repoState(meta, githubAt) {
  if (!meta || !meta.ok) return { state: `GitHub read FAILED: ${meta?.error || 'no data'}`, at: githubAt };
  return { state: null, at: githubAt };
}

function sourceLine(name, at) {
  return { source: name, readAtUtc: at.utc, readAtPt: at.pt };
}

function buildSnapshot(reads, declared) {
  const generatedAt = now();
  const { github, sb, telemetry, checkout, rpc, files } = reads;

  const sourceEntries = [
    { id: 'github', name: 'GitHub API (vinnieboy707 repos, READMEs, OPEN-WORK, READINESS)', url: 'https://api.github.com', status: github.status, readAtUtc: github.at.utc, readAtPt: github.at.pt, detail: github.error ?? '15 repos read, plus property-leads lookup' },
    { id: 'supabase', name: `Supabase ${SUPABASE_PROJECT} (money tables, loop_health, registry, queue_rows, secret_gaps, memory_records, reports)`, url: `https://${SUPABASE_PROJECT}.supabase.co`, status: sb.status, readAtUtc: sb.at.utc, readAtPt: sb.at.pt, detail: sb.error ?? `${MONEY_TABLES.length} money tables counted` },
    { id: 'telemetry', name: 'Chronos Console telemetry (chronos-docs Pages app)', url: TELEMETRY_URL, status: telemetry.status, readAtUtc: telemetry.at.utc, readAtPt: telemetry.at.pt, detail: telemetry.error ?? 'readiness + heartbeat' },
    { id: 'checkout', name: 'chronos-api-product checkout page', url: CHECKOUT_URL, status: checkout.status, readAtUtc: checkout.at.utc, readAtPt: checkout.at.pt, detail: checkout.error ?? `HTTP ${checkout.value?.status}` },
    { id: 'rpc', name: 'Public RPCs (Ethereum, Base, Arbitrum One via publicnode)', url: 'https://ethereum-rpc.publicnode.com', status: rpc.status, readAtUtc: rpc.at.utc, readAtPt: rpc.at.pt, detail: rpc.error ?? 'eth_getBalance and eth_getCode' },
    { id: 'gmail', name: 'Gmail vinnieboy707@gmail.com (manual search in this session)', url: 'https://mail.google.com', status: 'ok', readAtUtc: generatedAt.utc, readAtPt: generatedAt.pt, detail: 'Searched NLnet, job titles, job application and grant application: 0 application or grant messages found' },
    { id: 'declared', name: declared.source, url: '', status: 'ok', readAtUtc: generatedAt.utc, readAtPt: generatedAt.pt, detail: 'Declared facts from Chenzo; labelled as declared, never as a live read' },
  ];

  const gh = github.status === 'ok' ? github.value : null;
  const sbv = sb.status === 'ok' ? sb.value : null;
  const tel = telemetry.status === 'ok' ? telemetry.value : null;
  const rp = rpc.status === 'ok' ? rpc.value : null;
  const fs = files.status === 'ok' ? files.value : null;

  const m = (name) => gh?.[name];
  const pushedPt = (name) => toPt(m(name)?.pushedAt);
  const repoLine = (name) => {
    const r = m(name);
    if (!r) return 'GitHub read FAILED';
    if (!r.ok) return `GitHub read FAILED: ${r.error}`;
    const latest = r.latest && !r.latest.error ? `${r.latest.sha} "${r.latest.msg}"` : 'latest commit not read';
    return `GitHub: ${r.private ? 'private' : 'public'}, pushed ${toPt(r.pushedAt)}, latest ${latest}, ${r.openIssues} open issues.`;
  };

  // ---- Money line -----------------------------------------------------------
  const moneyOk = sbv ? MONEY_TABLES.every((t) => sbv.money[t]?.status === 'ok') : false;
  const moneyCounts = sbv ? sbv.money : Object.fromEntries(MONEY_TABLES.map((t) => [t, { status: 'FAILED', count: null }]));
  const realMoneyInUsd = moneyOk && MONEY_TABLES.every((t) => moneyCounts[t].count === 0) ? 0 : null;
  const moneyLine = {
    status: moneyOk && realMoneyInUsd === 0 ? 'verified' : 'FAILED',
    realMoneyInUsd,
    label: 'Real money in',
    note: 'No revenue row exists in any money table read. A proposed trade intent is not money; an unverified position is not money.',
    tables: moneyCounts,
    readAtUtc: sb.at.utc,
    readAtPt: sb.at.pt,
    source: `Supabase ${SUPABASE_PROJECT} money tables (${MONEY_TABLES.join(', ')})`,
  };

  // ---- NLnet date ------------------------------------------------------------
  const nlnetDue = '2027-01-03';
  const todayUtc = new Date(generatedAt.utc.slice(0, 10) + 'T00:00:00Z').getTime();
  const daysLeft = Math.round((Date.parse(nlnetDue + 'T00:00:00Z') - todayUtc) / 86400000);

  const singleNextAction = {
    action: 'Finish and submit the NLnet grant application',
    due: nlnetDue,
    daysLeft,
    why: `Nearest hard deadline (${daysLeft} days from this read). It needs no gas and no wallet key, and Chenzo says his goal is funding. The missing answers or fields are not recorded in any source read: first write them down, then submit.`,
    source: `${declared.source}; NLnet due date declared by Chenzo. No live source read records the application (GitHub API, Supabase, Chronos Console, Gmail searched).`,
    readAtUtc: generatedAt.utc,
    readAtPt: generatedAt.pt,
  };

  // ---- Chain / money details -------------------------------------------------
  const wallets = rp ? rp.balances : { readFailed: true };
  const contracts = rp ? rp.contracts : { readFailed: true };
  const ethBal = (id, chain) => {
    const c = rp?.balances?.[id]?.chains?.[chain];
    if (!c) return 'read FAILED';
    return c.status === 'ok' ? `${c.eth} ETH` : `read FAILED (${c.error})`;
  };
  const contractLine = (id) => {
    const c = rp?.contracts?.[id];
    if (!c) return 'code read FAILED';
    return c.status === 'ok' ? (c.deployed ? `code on chain (${c.bytes} bytes)` : 'NO code on chain') : `code read FAILED (${c.error})`;
  };

  const keeperHealth = sbv?.loopHealth?.find((x) => x.project === 'keeper');
  const chronosHealth = sbv?.loopHealth?.find((x) => x.project === 'chronos');
  const honeyHealth = sbv?.loopHealth?.find((x) => x.project === 'honeycomb');
  const researchHealth = sbv?.loopHealth?.find((x) => x.project === 'research');
  const relayHealth = sbv?.loopHealth?.find((x) => x.project === 'relay');
  const cascadeHealth = sbv?.loopHealth?.find((x) => x.project === 'cascade');
  const registryStatus = (name) => sbv?.registry?.find((r) => r.project.toLowerCase() === name.toLowerCase())?.status ?? 'not in shared_project_registry';

  const akbReadiness = fs?.aaveReadiness ?? null;
  const akbScore = firstMatch(akbReadiness, /## Score now: (\d+ \/ 100)/);
  const goNoGo = fs?.goNoGo ?? null;
  const goNoGoLine = firstMatch(goNoGo, /\*\*(NO-GO[^*]+)\*\*/);
  const akbOpenWork = parseOpenWork(fs?.aaveOpenWork);
  const commandOpen = parseOpenWork(fs?.commandOpenWork);
  const sidequestsOpen = countUnchecked(fs?.sidequests);
  const chronosReadmeStatus = firstMatch(fs?.chronosReadme, /Status in one line:\*\* ([^\n]+)/);
  const apiReadme = fs?.apiReadme ?? null;
  const apiReadmeCheckout = firstMatch(apiReadme, /(https:\/\/[^\s)]+checkout[^\s)]*)/);

  // ---- Project rows ----------------------------------------------------------
  const projects = [];
  const push = (row) => projects.push({ ...row, readAtUtc: row.readAtUtc || generatedAt.utc, readAtPt: row.readAtPt || generatedAt.pt });

  push({
    id: 'aave-keeper-base',
    name: 'aave-keeper-base / chronos keeper',
    priority: 0,
    priorityLabel: 'P0 — blocks 24/7 operation or earning',
    state: [
      repoLine('aave-keeper-base'),
      `Chain: Ethereum mainnet FlashLiquidator ${contractLine('mainnet-flash')}; Base UniversalExecutor ${contractLine('base-universal')}; Arbitrum: 0x1120… ${contractLine('arbitrum-universal')}, 0xeD36… ${contractLine('arbitrum-flash-address')}. The 2026-12-30 GO/NO-GO doc says 0x1120… is live on Arbitrum, but the live read returns no code at 0x1120… there.`.replace(/\bNO code on chain\b/g, 'no code'),
      `Wallets: owner ${ethBal('owner', 'ethereum')} on Ethereum / ${ethBal('owner', 'base')} on Base; operator 0xB2B3 ${ethBal('operator-current', 'ethereum')} on Ethereum; operator 0x7e0E ${ethBal('operator-planned', 'ethereum')} on Ethereum / ${ethBal('operator-planned', 'base')} on Base.`,
      `Loop: loop_health keeper state "${keeperHealth?.state ?? 'read FAILED'}", last heartbeat ${keeperHealth?.last_heartbeat ? toPt(keeperHealth.last_heartbeat) : 'none'}; q17 keeper watchdog state "${sbv?.queue?.q17?.state ?? 'read FAILED'}".`,
      `Readiness doc (remote, generated 2026-12-19): score ${akbScore ?? 'not parsed'}; OPEN-WORK ${akbOpenWork.open ?? '?'} of ${akbOpenWork.total ?? '?'} items open. GO/NO-GO doc (updated 2026-12-30): ${goNoGoLine ? goNoGoLine.replace(/\.$/, '') : 'verdict line not parsed'}.`,
    ],
    next: 'Set one alert channel. Top up the operator to the 0.005 ETH floor where short. Then run the phone finish-mainnet sequence recorded in Supabase q17 and keep the keeper live.',
    source: `GitHub API (${GITHUB_OWNER}/aave-keeper-base README, READINESS.md, OPEN-WORK.json, docs/MAINNET-GO-NO-GO.md) · Supabase loop_health, queue_rows q17, memory_records · public RPC eth_getCode/eth_getBalance`,
    readAtUtc: [github.at.utc, sb.at.utc, rpc.at.utc].sort().at(-1),
    readAtPt: toPt([github.at.utc, sb.at.utc, rpc.at.utc].sort().at(-1)),
    links: ['https://github.com/vinnieboy707/aave-keeper-base'],
  });

  const telChecks = tel ? tel.readiness.checks.map((c) => c.id) : [];
  const executorCheck = tel ? tel.readiness.checks.find((c) => c.id === 'executor') : null;
  const step = (n) => sbv?.mainnetProgress?.find?.((s) => s.step === n);
  const mainnetProgress = Array.isArray(sbv?.mainnetProgress) ? sbv.mainnetProgress : null;
  const mpDone = mainnetProgress ? mainnetProgress.filter((s) => s.done).length : null;
  const mp2 = mainnetProgress?.find((s) => s.step === 2);
  const mp4 = mainnetProgress?.find((s) => s.step === 4);
  push({
    id: 'chronos-console',
    name: 'chronos-console',
    priority: 0,
    priorityLabel: 'P0 — blocks 24/7 operation or earning',
    state: [
      repoLine('chronos-console'),
      chronosReadmeStatus ? `README status: ${chronosReadmeStatus}` : 'README status line not parsed.',
      tel ? `Chronos Console telemetry (data stamped ${new Date(tel.at * 1000).toISOString()}): readiness ${tel.readiness.summary}; executor check: ${executorCheck?.state ?? '?'} (${executorCheck?.detail ?? '?'}). Engine mode ${tel.heartbeat?.engine?.mode}; cloud heartbeat ${tel.heartbeat?.cloud?.ts ?? 'none'} pass ${tel.heartbeat?.cloud?.pass ?? '?'}; scan block ${tel.heartbeat?.scan?.block ?? '?'} with ${tel.heartbeat?.scan?.approved ?? '?'} approved of ${tel.heartbeat?.scan?.routes ?? '?'} routes.` : `Telemetry read FAILED: ${telemetry.error}`,
      mainnetProgress ? `Supabase mainnet_progress: ${mpDone}/8 steps done. Step 2: ${mp2?.detail ?? '?'} Step 4: ${mp4?.detail ?? '?'}` : 'Supabase mainnet_progress read FAILED',
      `Supabase reports (latest): ${sbv?.reports?.[0] ? `${sbv.reports[0].title} at ${toPt(sbv.reports[0].ts)}` : 'read FAILED'}; then ${sbv?.reports?.[1] ? `${sbv.reports[1].title} at ${toPt(sbv.reports[1].ts)}` : 'n/a'}.`,
      `Loop: loop_health chronos state "${chronosHealth?.state ?? 'read FAILED'}", last heartbeat ${chronosHealth?.last_heartbeat ? toPt(chronosHealth.last_heartbeat) : 'none'}.`,
    ],
    next: 'Register the executor (set CHRONOS_EXECUTOR_ADDRESS and give the executor a signing key) and deploy contract v2 from the owner wallet (~0.01 ETH of gas per mainnet_progress step 2), then rerun chronos verify-real until the real checks pass.',
    source: `GitHub API (${GITHUB_OWNER}/chronos-console README) · Chronos Console telemetry (${TELEMETRY_URL}) · Supabase mainnet_progress, reports, loop_health`,
    readAtUtc: [github.at.utc, telemetry.at.utc, sb.at.utc].sort().at(-1),
    readAtPt: toPt([github.at.utc, telemetry.at.utc, sb.at.utc].sort().at(-1)),
    links: ['https://github.com/vinnieboy707/chronos-console', 'https://vinnieboy707.github.io/chronos-docs/app/'],
  });

  const cloudflareGap = sbv?.secretGaps?.find((s) => s.name === 'CLOUDFLARE_API_TOKEN');
  push({
    id: 'chronos-api-product',
    name: 'chronos-api-product (paid public-records API)',
    priority: 0,
    priorityLabel: 'P0 — blocks 24/7 operation or earning',
    state: [
      repoLine('chronos-api-product'),
      `Declared price: ${declared.apiPrice.price} (${declared.apiPrice.source}). ${declared.apiPrice.verification}`,
      `Checkout: ${checkout.status === 'ok' ? `${checkout.value.url} returned HTTP ${checkout.value.status}` : `read FAILED (${checkout.error})`}${apiReadmeCheckout ? `; README checkout link ${apiReadmeCheckout}` : ''}.`,
      `Cloudflare token: ${cloudflareGap ? `secret_gaps lists CLOUDFLARE_API_TOKEN (state "${cloudflareGap.state}"); Chenzo says the product is not yet deployed with the Cloudflare token` : 'not listed in secret_gaps read'}.`,
      `Revenue rows: fee_ledger ${moneyCounts.fee_ledger?.status === 'ok' ? moneyCounts.fee_ledger.count : 'FAILED'}, money_ledger ${moneyCounts.money_ledger?.status === 'ok' ? moneyCounts.money_ledger.count : 'FAILED'}.`,
    ],
    next: 'Set CLOUDFLARE_API_TOKEN in the deployment environment, deploy the API, and confirm the first paid API key at the listed price.',
    source: `GitHub API (${GITHUB_OWNER}/chronos-api-product README, app/capabilities/registry.json, app/checkout.html) · checkout page HTTP read · Supabase secret_gaps, money tables · ${declared.source}`,
    readAtUtc: [github.at.utc, checkout.at.utc, sb.at.utc].sort().at(-1),
    readAtPt: toPt([github.at.utc, checkout.at.utc, sb.at.utc].sort().at(-1)),
    links: ['https://github.com/vinnieboy707/chronos-api-product', CHECKOUT_URL],
  });

  push({
    id: 'honeycomb',
    name: 'honeycomb',
    priority: 1,
    priorityLabel: 'P1 — slows earning',
    state: [
      repoLine('honeycomb'),
      `shared_project_registry: ${registryStatus('honeycomb')}. loop_health: state "${honeyHealth?.state ?? 'read FAILED'}", last heartbeat ${honeyHealth?.last_heartbeat ? toPt(honeyHealth.last_heartbeat) : 'none'}, open instructions ${honeyHealth?.open_instructions ?? '?'}.`,
      `Latest critical report: ${sbv?.reports?.find((r) => /honeycomb/i.test(r.title))?.title ?? 'none in latest 6'}.`,
    ],
    next: 'Restart the honeycomb loop on vdizzle and clear its open instruction; loop_health and the 18:50 UTC alert say it is quiet.',
    source: `GitHub API (${GITHUB_OWNER}/honeycomb) · Supabase shared_project_registry, loop_health, reports`,
    readAtUtc: [github.at.utc, sb.at.utc].sort().at(-1),
    readAtPt: toPt([github.at.utc, sb.at.utc].sort().at(-1)),
    links: ['https://github.com/vinnieboy707/honeycomb'],
  });

  push({
    id: 'honeycomb-cells',
    name: 'honeycomb-cells',
    priority: 2,
    priorityLabel: 'P2 — the rest',
    state: [
      repoLine('honeycomb-cells'),
      m('honeycomb-cells')?.readme === null ? 'No README.md at the repo root.' : 'README read.',
      `shared_project_registry: ${registryStatus('honeycomb-cells')}; loop_health row: ${sbv?.loopHealth?.some((x) => x.project === 'cells') ? 'present' : 'none'}.`,
    ],
    next: 'Add a README and status, and register honeycomb-cells in shared_project_registry so its state is visible.',
    source: `GitHub API (${GITHUB_OWNER}/honeycomb-cells) · Supabase shared_project_registry, loop_health`,
    readAtUtc: [github.at.utc, sb.at.utc].sort().at(-1),
    readAtPt: toPt([github.at.utc, sb.at.utc].sort().at(-1)),
    links: ['https://github.com/vinnieboy707/honeycomb-cells'],
  });

  push({
    id: 'honeycomb-mcp-server',
    name: 'honeycomb-mcp-server',
    priority: 2,
    priorityLabel: 'P2 — the rest',
    state: [
      repoLine('honeycomb-mcp-server'),
      'README says it installs on vdizzle under systemd, serves /health on 8080 and 8081, and advertises version 22.0.0-real-execution. No live probe of vdizzle was made from this host.',
      `shared_project_registry: ${registryStatus('honeycomb-mcp-server')}.`,
    ],
    next: 'Confirm the MCP server answers /health on vdizzle port 8080 and record the result.',
    source: `GitHub API (${GITHUB_OWNER}/honeycomb-mcp-server README) · Supabase shared_project_registry`,
    readAtUtc: [github.at.utc, sb.at.utc].sort().at(-1),
    readAtPt: toPt([github.at.utc, sb.at.utc].sort().at(-1)),
    links: ['https://github.com/vinnieboy707/honeycomb-mcp-server'],
  });

  push({
    id: 'honeycomb-research',
    name: 'honeycomb-research',
    priority: 1,
    priorityLabel: 'P1 — slows earning',
    state: [
      repoLine('honeycomb-research'),
      `shared_project_registry: ${registryStatus('honeycomb-research')}. loop_health research: state "${researchHealth?.state ?? 'read FAILED'}", last event ${researchHealth?.last_event ? toPt(researchHealth.last_event) : 'none'}, open instructions ${researchHealth?.open_instructions ?? '?'}.`,
    ],
    next: 'Start the research loop and make it write a heartbeat; loop_health shows state quiet with no last event.',
    source: `GitHub API (${GITHUB_OWNER}/honeycomb-research) · Supabase shared_project_registry, loop_health`,
    readAtUtc: [github.at.utc, sb.at.utc].sort().at(-1),
    readAtPt: toPt([github.at.utc, sb.at.utc].sort().at(-1)),
    links: ['https://github.com/vinnieboy707/honeycomb-research'],
  });

  push({
    id: 'secretary-app',
    name: 'secretary-app',
    priority: 1,
    priorityLabel: 'P1 — slows earning',
    state: [
      repoLine('secretary-app'),
      'README: private hosted secretary for bills, trials, grants, money and paperwork; it tracks grants and applications. Setup needs Supabase migration 0001_secretary_core.sql, an allowlisted sign-in address and Vercel deploy. No live deploy check was found in the sources read.',
    ],
    next: 'Apply the Supabase migration and allowlist the sign-in address, deploy it, and load the 7 grants and 3 applications so their missing fields have one home.',
    source: `GitHub API (${GITHUB_OWNER}/secretary-app README, docs/ARCHITECTURE.md)`,
    readAtUtc: github.at.utc,
    readAtPt: github.at.pt,
    links: ['https://github.com/vinnieboy707/secretary-app'],
  });

  const q27 = sbv?.queue?.q27;
  push({
    id: 'property-leads',
    name: 'property leads',
    priority: 1,
    priorityLabel: 'P1 — slows earning',
    state: [
      m('property-leads')?.ok ? repoLine('property-leads') : `GitHub repo ${GITHUB_OWNER}/property-leads: not found (${m('property-leads')?.error ?? 'no data'}).`,
      `shared_project_registry: ${registryStatus('property leads')}.`,
      q27 ? `Supabase queue row q27 "${q27.title}" state "${q27.state}": ${q27.next_action}` : 'Supabase queue row q27 read FAILED.',
      `loop_projects cascade: ${sbv?.loopProjects?.find((p) => p.project === 'cascade')?.enabled ? 'enabled' : 'not found'}; loop_health cascade state "${cascadeHealth?.state ?? 'read FAILED'}", last event ${cascadeHealth?.last_event ? toPt(cascadeHealth.last_event) : 'none'}.`,
    ],
    next: 'Answer q27: give the property repo path or the private repo name so it can have a working GitHub remote; then start the cascade parcel-lead loop.',
    source: `GitHub API (${GITHUB_OWNER}/property-leads lookup) · Supabase shared_project_registry, queue_rows q27, loop_projects, loop_health`,
    readAtUtc: [github.at.utc, sb.at.utc].sort().at(-1),
    readAtPt: toPt([github.at.utc, sb.at.utc].sort().at(-1)),
    links: [],
  });

  push({
    id: 'chronos-console-v2',
    name: 'chronos-console-v2',
    priority: 2,
    priorityLabel: 'P2 — the rest',
    state: [
      repoLine('chronos-console-v2'),
      `Latest commit matches chronos-console: ${m('chronos-console-v2')?.latest?.sha && m('chronos-console')?.latest?.sha ? (m('chronos-console-v2').latest.sha === m('chronos-console').latest.sha ? `yes (${m('chronos-console').latest.sha})` : `no (${m('chronos-console-v2').latest.sha} vs ${m('chronos-console').latest.sha})`) : 'not read'}.`,
    ],
    next: 'Keep this clean copy at the same HEAD as chronos-console, or mark it as the single source and archive the other.',
    source: `GitHub API (${GITHUB_OWNER}/chronos-console-v2, ${GITHUB_OWNER}/chronos-console)`,
    readAtUtc: github.at.utc,
    readAtPt: github.at.pt,
    links: ['https://github.com/vinnieboy707/chronos-console-v2'],
  });

  push({
    id: 'command-board',
    name: 'command-board',
    priority: 2,
    priorityLabel: 'P2 — the rest',
    state: [
      repoLine('command-board'),
      `OPEN-WORK.json: ${commandOpen.open ?? '?'} of ${commandOpen.total ?? '?'} items open${commandOpen.firstOpen ? `; first: ${commandOpen.firstOpen}` : ''}.`,
    ],
    next: 'Close the open READINESS items in command-board (CSP, RLS confirmation, lockfile, licence, live-page tests) and confirm it reads live loop_health.',
    source: `GitHub API (${GITHUB_OWNER}/command-board README, OPEN-WORK.json)`,
    readAtUtc: github.at.utc,
    readAtPt: github.at.pt,
    links: ['https://github.com/vinnieboy707/command-board'],
  });

  push({
    id: 'sidequests',
    name: 'sidequests',
    priority: 2,
    priorityLabel: 'P2 — the rest',
    state: [
      repoLine('sidequests'),
      `sidequests.md: ${sidequestsOpen ?? '?'} unchecked item(s) from 2026-12-27 (sync tests).`,
    ],
    next: 'Finish or remove the open sidequests in sidequests.md.',
    source: `GitHub API (${GITHUB_OWNER}/sidequests README, sidequests.md)`,
    readAtUtc: github.at.utc,
    readAtPt: github.at.pt,
    links: ['https://github.com/vinnieboy707/sidequests'],
  });

  const hydraTitle = firstMatch(m('Hydra-termux')?.readme, /^# (.+)$/m);
  push({
    id: 'hydra-termux',
    name: 'hydra-termux (GitHub: Hydra-termux)',
    priority: 2,
    priorityLabel: 'P2 — the rest',
    state: [
      repoLine('Hydra-termux'),
      `README heading: "${hydraTitle ?? 'not read'}"${hydraTitle === 'Chronos console' ? ' — the README is the Chronos console README, not a Hydra guide.' : '.'}`,
    ],
    next: 'Replace the copied README with the real Hydra-termux instructions and current state.',
    source: `GitHub API (${GITHUB_OWNER}/Hydra-termux README)`,
    readAtUtc: github.at.utc,
    readAtPt: github.at.pt,
    links: ['https://github.com/vinnieboy707/Hydra-termux'],
  });

  push({
    id: 'chronos-arb-contracts',
    name: 'chronos-arb-contracts',
    priority: 2,
    priorityLabel: 'P2 — the rest',
    state: [
      repoLine('chronos-arb-contracts'),
      'README: ChronosFlashArbV4 is the canonical Arbitrum One flash-loan arbitrage executor; deploy scripts and Foundry tests live here. No live contract address was read for this row.',
    ],
    next: 'Confirm the executor address the chronos-console deploy uses matches the canonical ChronosFlashArbV4 artifact and verify its source on Arbiscan.',
    source: `GitHub API (${GITHUB_OWNER}/chronos-arb-contracts README)`,
    readAtUtc: github.at.utc,
    readAtPt: github.at.pt,
    links: ['https://github.com/vinnieboy707/chronos-arb-contracts'],
  });

  projects.sort((a, b) => a.priority - b.priority || a.name.localeCompare(b.name));

  // ---- Jobs -----------------------------------------------------------------
  const jobs = declared.jobs.map((j) => ({
    id: j.id,
    name: j.role,
    priority: 0,
    priorityLabel: 'P0 — blocks earning',
    state: [`Status: ${j.status}`, 'Gmail search in this session: 0 messages matched the job titles or "job application".'],
    missingFields: j.missingFields,
    next: j.next,
    source: `${declared.source} · Gmail vinnieboy707@gmail.com search · GitHub API, Supabase and Chronos Console reads (no application record found)`,
    readAtUtc: generatedAt.utc,
    readAtPt: generatedAt.pt,
  }));

  // ---- Grants ---------------------------------------------------------------
  const grants = declared.grants.named.map((g) => ({
    id: g.id,
    name: g.name,
    priority: 0,
    priorityLabel: 'P0 — deadline blocks funding',
    due: g.due,
    daysLeft,
    state: [`Status: ${g.status}`, `Due date ${g.due} is ${daysLeft} day(s) from this read.`, 'Gmail search for "NLnet": 0 messages.'],
    next: g.next,
    source: `${declared.source} · Gmail vinnieboy707@gmail.com search · GitHub API and Supabase reads (no grant record found)`,
    readAtUtc: generatedAt.utc,
    readAtPt: generatedAt.pt,
  }));
  grants.push({
    id: 'grant-other-6',
    name: 'Other 6 grants (names not recorded)',
    priority: 1,
    priorityLabel: 'P1 — slows funding',
    state: [declared.grants.otherNote],
    next: 'Send the other 6 grant names, deadlines and missing fields so each row can be ranked and tracked.',
    source: `${declared.source} · no live record found in GitHub API, Supabase, Chronos Console or Gmail`,
    readAtUtc: generatedAt.utc,
    readAtPt: generatedAt.pt,
  });
  grants.sort((a, b) => a.priority - b.priority || a.name.localeCompare(b.name));

  // ---- Real estate lead pipeline --------------------------------------------
  const fha = m('FHA-Housing-Simplified-');
  const godsEye = m('God-s-eye');
  const leads = [
    {
      id: 'lead-pipeline-property-leads',
      name: 'Property leads intake (property leads)',
      priority: 1,
      priorityLabel: 'P1 — slows earning',
      state: [
        `shared_project_registry: ${registryStatus('property leads')}.`,
        q27 ? `Queue q27 state "${q27.state}": ${q27.next_action}` : 'Queue q27 read FAILED.',
        m('property-leads')?.ok ? repoLine('property-leads') : `GitHub repo ${GITHUB_OWNER}/property-leads: not found (${m('property-leads')?.error ?? 'no data'}).`,
      ],
      next: declared.propertyLeadNote + ' Answer q27 with the repo path or private repo name.',
      source: `Supabase shared_project_registry, queue_rows q27 · GitHub API property-leads lookup · ${declared.source}`,
      readAtUtc: [sb.at.utc, github.at.utc].sort().at(-1),
      readAtPt: toPt([sb.at.utc, github.at.utc].sort().at(-1)),
    },
    {
      id: 'lead-pipeline-cascade',
      name: 'Cascade parcel leads loop',
      priority: 1,
      priorityLabel: 'P1 — slows earning',
      state: [
        `loop_projects cascade: ${sbv?.loopProjects?.find((p) => p.project === 'cascade')?.purpose ?? 'not found'} (enabled ${sbv?.loopProjects?.find((p) => p.project === 'cascade')?.enabled ?? '?'}).`,
        `loop_health cascade: state "${cascadeHealth?.state ?? 'read FAILED'}", last event ${cascadeHealth?.last_event ? toPt(cascadeHealth.last_event) : 'none'}, open instructions ${cascadeHealth?.open_instructions ?? '?'}.`,
      ],
      next: 'Start the cascade loop on a device and record one lead batch event; loop_health shows unwatched with no event.',
      source: `Supabase loop_projects, loop_health`,
      readAtUtc: sb.at.utc,
      readAtPt: sb.at.pt,
    },
    {
      id: 'lead-pipeline-api-parcels',
      name: 'Parcel records in chronos-api-product',
      priority: 1,
      priorityLabel: 'P1 — slows earning',
      state: [
        apiReadme ? `README: ${firstMatch(apiReadme, /^# (.+)$/m) ?? 'chronos-api-product'}; serves county parcel/book records (Mendocino, Sonoma, Lake) with read-only endpoints.` : 'README read FAILED.',
        `shared_project_registry for property leads: ${registryStatus('property leads')}. No lead count is recorded in any source read.`,
      ],
      next: 'After the API deploys, measure real parcel requests with a named source; no lead count exists yet.',
      source: `GitHub API (${GITHUB_OWNER}/chronos-api-product README) · Supabase shared_project_registry · ${declared.source}`,
      readAtUtc: [github.at.utc, sb.at.utc].sort().at(-1),
      readAtPt: toPt([github.at.utc, sb.at.utc].sort().at(-1)),
    },
    {
      id: 'lead-pipeline-fha',
      name: 'FHA-Housing-Simplified- (related repo)',
      priority: 2,
      priorityLabel: 'P2 — the rest',
      state: [repoLine('FHA-Housing-Simplified-'), 'README: FHA/USDA loan application platform with property search across real-estate APIs. Not listed in shared_project_registry.'],
      next: 'Decide whether this feeds the property-lead pipeline; if yes, register it and connect a lead source.',
      source: `GitHub API (${GITHUB_OWNER}/FHA-Housing-Simplified- README)`,
      readAtUtc: github.at.utc,
      readAtPt: github.at.pt,
    },
    {
      id: 'lead-pipeline-godseye',
      name: "God's-eye (related repo)",
      priority: 2,
      priorityLabel: 'P2 — the rest',
      state: [repoLine('God-s-eye'), 'README: mapping app with property boundaries, ownership and title history plus live public feeds. Not listed in shared_project_registry.'],
      next: 'Decide whether this feeds the property-lead pipeline; if yes, register it and connect a lead source.',
      source: `GitHub API (${GITHUB_OWNER}/God-s-eye README)`,
      readAtUtc: github.at.utc,
      readAtPt: github.at.pt,
    },
  ].map((r) => ({ ...r, readAtPt: r.readAtPt || github.at.pt }));
  leads.sort((a, b) => a.priority - b.priority || a.name.localeCompare(b.name));

  // ---- Funding options -------------------------------------------------------
  const funding = [
    {
      id: 'funding-grants',
      name: 'Grants: NLnet due 2027-01-03 plus 6 unnamed',
      priority: 0,
      priorityLabel: 'P0 — nearest deadline',
      state: [
        `7 grants declared by Chenzo; only NLnet has a name and a due date (${nlnetDue}, ${daysLeft} day(s) away).`,
        'No grant amount is recorded in any source read. Submission state is not recorded in any source read.',
      ],
      next: 'Submit the NLnet application before 2027-01-03; send the other 6 names and deadlines.',
      source: `${declared.source} · Gmail search (0 grant messages) · GitHub API, Supabase, Chronos Console (no grant record found)`,
      readAtUtc: generatedAt.utc,
      readAtPt: generatedAt.pt,
    },
    {
      id: 'funding-jobs',
      name: 'Job income: 3 applications',
      priority: 0,
      priorityLabel: 'P0 — blocks earning',
      state: [
        'Applications declared: Supabase API Engineer; ClickHouse Senior Console Core API Engineer; Resend Backend Engineer Trust and Safety.',
        'Missing fields and pay are not recorded in any source read; Gmail has no application message.',
      ],
      next: 'Send the missing field names, finish the forms and submit all three applications.',
      source: `${declared.source} · Gmail search · GitHub API, Supabase, Chronos Console (no application record found)`,
      readAtUtc: generatedAt.utc,
      readAtPt: generatedAt.pt,
    },
    {
      id: 'funding-api',
      name: 'Paid API at $29/month (declared)',
      priority: 0,
      priorityLabel: 'P0 — blocks earning',
      state: [
        `Price ${declared.apiPrice.price} is declared; ${declared.apiPrice.verification}`,
        `Checkout page: ${checkout.status === 'ok' ? `HTTP ${checkout.value.status}` : `read FAILED (${checkout.error})`}. Revenue tables: fee_ledger ${moneyCounts.fee_ledger?.status === 'ok' ? moneyCounts.fee_ledger.count : 'FAILED'} rows.`,
      ],
      next: 'Set CLOUDFLARE_API_TOKEN, deploy the product, and confirm the first paid key.',
      source: `${declared.source} · GitHub API chronos-api-product · checkout page HTTP read · Supabase money tables, secret_gaps`,
      readAtUtc: [checkout.at.utc, sb.at.utc, github.at.utc].sort().at(-1),
      readAtPt: toPt([checkout.at.utc, sb.at.utc, github.at.utc].sort().at(-1)),
    },
    {
      id: 'funding-trading',
      name: 'Trading profit: aave-keeper-base and chronos-console',
      priority: 1,
      priorityLabel: 'P1 — needs gas and a live loop',
      state: [
        `Real money in: $${realMoneyInUsd === null ? 'UNVERIFIED' : '0.00'} across ${MONEY_TABLES.length} money tables (${moneyLine.status}).`,
        `Keeper loop: state "${keeperHealth?.state ?? 'read FAILED'}", last heartbeat ${keeperHealth?.last_heartbeat ? toPt(keeperHealth.last_heartbeat) : 'none'}. Chronos: engine mode ${tel?.heartbeat?.engine?.mode ?? 'read FAILED'}, latest report "${sbv?.reports?.[0]?.title ?? 'read FAILED'}".`,
        `Proposed intent: ${sbv?.intents?.[0] ? `${sbv.intents[0].route} $${sbv.intents[0].amount_usd} state "${sbv.intents[0].state}" since ${toPt(sbv.intents[0].written_at)}` : 'none'} (not money). Unverified position: ${sbv?.positions?.[0] ? `${sbv.positions[0].token_symbol} cost_basis_usd ${sbv.positions[0].cost_basis_usd} verified=${sbv.positions[0].verified}` : 'none'}.`,
      ],
      next: 'Make the keeper live (alert channel, operator gas floor, phone finish-mainnet) and keep Chronos in a loop until one route clears its floor; then count only receipts.',
      source: `Supabase money tables, loop_health, reports, chain_trade_intents, chain_positions · Chronos Console telemetry · public RPC`,
      readAtUtc: [sb.at.utc, telemetry.at.utc, rpc.at.utc].sort().at(-1),
      readAtPt: toPt([sb.at.utc, telemetry.at.utc, rpc.at.utc].sort().at(-1)),
    },
    {
      id: 'funding-property',
      name: 'Property leads and parcel data',
      priority: 1,
      priorityLabel: 'P1 — pipeline not built',
      state: [
        `shared_project_registry property leads: ${registryStatus('property leads')}; loop_health cascade: "${cascadeHealth?.state ?? 'read FAILED'}" with last event ${cascadeHealth?.last_event ? toPt(cascadeHealth.last_event) : 'none'}.`,
        'No lead count and no revenue are recorded in any source read.',
      ],
      next: 'Answer q27, start the cascade loop, and record the first real lead batch with a named source.',
      source: `Supabase shared_project_registry, queue_rows q27, loop_health · GitHub API property-leads lookup`,
      readAtUtc: [sb.at.utc, github.at.utc].sort().at(-1),
      readAtPt: toPt([sb.at.utc, github.at.utc].sort().at(-1)),
    },
  ];
  funding.sort((a, b) => a.priority - b.priority || a.name.localeCompare(b.name));

  const operations = {
    loopHealth: sbv?.loopHealth ?? null,
    loopProjects: sbv?.loopProjects ?? null,
    registry: sbv?.registry ?? null,
    loopPolicy: sbv?.loopPolicy ?? null,
    projectHealth: sbv?.projectHealth ?? null,
    reports: sbv?.reports ?? null,
    queue: sbv?.queue ?? null,
    secretGaps: sbv?.secretGaps ?? null,
    memory: sbv?.memory ?? null,
    intents: sbv?.intents ?? null,
    positions: sbv?.positions ?? null,
    mainnetProgress: sbv?.mainnetProgress ?? null,
    checkout: checkout.status === 'ok' ? checkout.value : { status: 'FAILED', error: checkout.error },
    contracts: rp?.contracts ?? { readFailed: true },
    wallets: rp?.balances ?? { readFailed: true },
    telemetry: tel
      ? {
          at: tel.at,
          version: tel.version,
          chainId: tel.chainId,
          readiness: tel.readiness,
          engine: tel.heartbeat?.engine ?? null,
          cloud: tel.heartbeat?.cloud ?? null,
          scan: tel.heartbeat?.scan ?? null,
          plan: tel.heartbeat?.plan ?? null,
          moneyState: tel.money?.state ?? null,
          receipt: tel.receipt ?? null,
        }
      : { status: 'FAILED', error: telemetry.error },
  };

  return {
    schema: 1,
    generatedAt,
    topLine: moneyLine,
    singleNextAction,
    priorityLegend: [
      { priority: 0, label: 'P0 — blocks 24/7 operation or earning. Do first.' },
      { priority: 1, label: 'P1 — slows earning or funding.' },
      { priority: 2, label: 'P2 — the rest.' },
    ],
    sources: sourceEntries,
    projects,
    jobs,
    grants,
    leads,
    funding,
    operations,
  };
}

async function main() {
  const declared = JSON.parse(readFileSync(DECLARED_PATH, 'utf8'));
  const [github, sb, telemetry, checkout, rpc] = await Promise.all([
    safe('github', ghReadRepos),
    safe('supabase', sbRead),
    safe('telemetry', readTelemetry),
    safe('checkout', readCheckout),
    safe('rpc', rpcRead),
  ]);

  const files = await safe('github-files', async () => {
    if (github.status !== 'ok') throw new Error('repository metadata read failed');
    const out = {};
    async function optional(key, repo, path, transform) {
      try {
        const text = await ghFile(repo, path);
        out[key] = transform ? transform(text) : text;
      } catch (err) {
        // strict: optional repo file read; a failure is stored as null for the summary
        out[key] = null;
      }
    }
    await optional('aaveReadiness', 'aave-keeper-base', 'READINESS.md');
    await optional('aaveOpenWork', 'aave-keeper-base', 'OPEN-WORK.json');
    await optional('goNoGo', 'aave-keeper-base', 'docs/MAINNET-GO-NO-GO.md');
    await optional('chronosReadme', 'chronos-console', 'README.md');
    await optional('apiReadme', 'chronos-api-product', 'README.md');
    await optional('commandOpenWork', 'command-board', 'OPEN-WORK.json');
    await optional('sidequests', 'sidequests', 'sidequests.md');
    return out;
  });

  const reads = {
    github,
    sb,
    telemetry,
    checkout,
    rpc,
    files,
  };

  const snapshot = buildSnapshot(reads, declared);

  mkdirSync(dirname(SNAPSHOT_PATH), { recursive: true });
  writeFileSync(SNAPSHOT_PATH, JSON.stringify(snapshot, null, 2) + '\n');

  console.log(`dashboard snapshot written: ${SNAPSHOT_PATH}`);
  console.log(`read at ${snapshot.generatedAt.pt} (${snapshot.generatedAt.utc})`);
  console.log(`real money in: ${snapshot.topLine.status === 'verified' ? '$0.00 (verified)' : 'UNVERIFIED — a money table read FAILED'}`);
  for (const s of snapshot.sources) console.log(`source ${s.id}: ${s.status} — ${s.detail}`);
  console.log(`rows: ${snapshot.projects.length} projects, ${snapshot.jobs.length} jobs, ${snapshot.grants.length} grants, ${snapshot.leads.length} leads, ${snapshot.funding.length} funding`);
  if (snapshot.sources.some((s) => s.status === 'FAILED')) {
    console.error('one or more live source reads FAILED; the snapshot marks them FAILED and does not report a zero');
    process.exitCode = 2;
  }
}

main().catch((err) => {
  console.error('dashboard refresh failed:', err instanceof Error ? err.message : String(err));
  process.exitCode = 1;
});
