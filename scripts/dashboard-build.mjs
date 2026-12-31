#!/usr/bin/env node
// PURPOSE: Operator script that runs dashboard build for aave-keeper-base.
/**
 * Render docs/dashboard/snapshot.json into one self-contained mobile page.
 *
 *   npm run dashboard:build
 *
 * The page has no external script, font or stylesheet. Every row carries the
 * named source and the California read time from the snapshot. A failed read is
 * shown as FAILED, never as zero.
 */
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { dirname } from 'node:path';

const SNAPSHOT_PATH = 'docs/dashboard/snapshot.json';
const OUTPUT_PATH = 'docs/dashboard/index.html';

const snapshot = JSON.parse(readFileSync(SNAPSHOT_PATH, 'utf8'));

function esc(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function isDeclared(row) {
  return /Chenzo brief/i.test(row.source || '');
}

function stateList(items) {
  if (!Array.isArray(items)) items = [items];
  return `<ul class="state">${items.map((s) => `<li>${esc(s)}</li>`).join('')}</ul>`;
}

function card(row, kind) {
  const p = Number(row.priority) || 0;
  const declared = isDeclared(row);
  return `<article class="card p${p}" data-priority="${p}" data-kind="${esc(kind)}" data-source="${esc(row.source)}" data-read-pt="${esc(row.readAtPt)}">
  <div class="card-head">
    <span class="badge p${p}">P${p}</span>
    <h3>${esc(row.name)}</h3>
    ${declared ? '<span class="tag">declared</span>' : ''}
  </div>
  <p class="priority-label">${esc(row.priorityLabel || '')}</p>
  ${row.due ? `<p class="due">Due ${esc(row.due)} · ${esc(row.daysLeft)} day(s) left</p>` : ''}
  ${row.missingFields ? `<div class="missing"><span>Fields still missing</span>${esc(row.missingFields)}</div>` : ''}
  ${stateList(row.state)}
  ${row.next ? `<div class="next"><span>Next</span>${esc(row.next)}</div>` : ''}
  <div class="meta"><span>Source</span>${esc(row.source)}<br><span>Read</span>${esc(row.readAtPt)} (California time)</div>
</article>`;
}

function section(id, title, subtitle, rows, kind) {
  const sorted = [...rows].sort((a, b) => a.priority - b.priority || String(a.name).localeCompare(String(b.name)));
  return `<section id="${esc(id)}">
  <div class="sec-head"><h2>${esc(title)}</h2><p>${esc(subtitle)}</p></div>
  <div class="cards">${sorted.map((r) => card(r, kind)).join('\n')}</div>
</section>`;
}

const s = snapshot;
const counts = { 0: 0, 1: 0, 2: 0 };
for (const list of [s.projects, s.jobs, s.grants, s.leads, s.funding]) {
  for (const r of list || []) counts[Number(r.priority) || 0] += 1;
}

const topOk = s.topLine.status === 'verified';
const topText = topOk ? '$0.00' : 'UNVERIFIED — a money table read FAILED';
const failedSources = (s.sources || []).filter((x) => x.status === 'FAILED');

const priorityZero = [
  ...(s.projects || []).map((r) => ({ ...r, kind: 'Project' })),
  ...(s.jobs || []).map((r) => ({ ...r, kind: 'Job application' })),
  ...(s.grants || []).map((r) => ({ ...r, kind: 'Grant' })),
  ...(s.leads || []).map((r) => ({ ...r, kind: 'Property lead' })),
  ...(s.funding || []).map((r) => ({ ...r, kind: 'Funding' })),
]
  .filter((r) => Number(r.priority) === 0)
  .sort((a, b) => String(a.name).localeCompare(String(b.name)));

const moneyRows = Object.entries(s.topLine.tables || {})
  .map(
    ([table, v]) =>
      `<tr><td><code>${esc(table)}</code></td><td class="${v.status === 'ok' ? (v.count === 0 ? 'zero' : 'num') : 'fail'}">${v.status === 'ok' ? esc(v.count) : 'FAILED'}</td></tr>`,
  )
  .join('');

const walletRows = Object.entries(s.operations?.wallets || {})
  .filter(([, w]) => w && w.chains)
  .map(([, w]) => {
    const cells = Object.entries(w.chains)
      .map(([chain, c]) => `<td class="${c.status === 'ok' ? '' : 'fail'}">${c.status === 'ok' ? `${esc(c.eth)} ETH` : 'FAILED'}</td>`)
      .join('');
    return `<tr><td>${esc(w.label)}<br><code class="addr">${esc(w.address)}</code><br><span class="small">${esc(w.note)}</span></td>${cells}</tr>`;
  })
  .join('');

const contractRows = Object.entries(s.operations?.contracts || {})
  .filter(([, c]) => c && c.label)
  .map(([, c]) => `<tr><td>${esc(c.label)}<br><code class="addr">${esc(c.address)}</code></td><td>${esc(c.chain)}</td><td class="${c.status === 'ok' ? '' : 'fail'}">${c.status === 'ok' ? (c.deployed ? `${esc(c.bytes)} bytes` : 'NO CODE') : 'FAILED'}</td></tr>`)
  .join('');

const loopRows = (s.operations?.loopHealth || [])
  .map(
    (l) =>
      `<tr><td>${esc(l.project)}</td><td class="${l.state === 'ok' ? 'zero' : ''}">${esc(l.state)}</td><td>${l.last_heartbeat ? esc(new Date(l.last_heartbeat).toLocaleString('en-US', { timeZone: 'America/Los_Angeles', hour12: true })) + ' PT' : 'none'}</td><td>${esc(l.open_instructions ?? '?')}</td></tr>`,
  )
  .join('');

const reportRows = (s.operations?.reports || [])
  .map(
    (r) =>
      `<tr><td>${esc(new Date(r.ts).toLocaleString('en-US', { timeZone: 'America/Los_Angeles', hour12: true }))} PT</td><td>${r.critical ? '<span class="fail">critical</span>' : 'alert'}</td><td>${esc(r.title)}</td></tr>`,
  )
  .join('');

const sourceRows = (s.sources || [])
  .map(
    (x) =>
      `<tr><td>${esc(x.name)}${x.url ? `<br><span class="small">${esc(x.url)}</span>` : ''}</td><td class="${x.status === 'ok' ? 'zero' : 'fail'}">${esc(x.status)}</td><td>${esc(x.readAtPt)} PT<br><span class="small">${esc(x.readAtUtc)}</span></td><td>${esc(x.detail)}</td></tr>`,
  )
  .join('');

const intent = s.operations?.intents?.[0] ?? null;
const position = s.operations?.positions?.[0] ?? null;

const html = `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<meta name="color-scheme" content="dark">
<title>Chenzo command deck</title>
<style>
:root{--bg:#0b0f14;--card:#121821;--line:#1f2a36;--text:#e8eef5;--dim:#8b9aab;--hot:#ff5d5d;--warn:#ffb020;--ok:#37d67a;--cool:#5ab6ff}
*{box-sizing:border-box}
body{margin:0;background:var(--bg);color:var(--text);font:15px/1.45 system-ui,-apple-system,Segoe UI,Roboto,sans-serif;padding:0 0 48px;overflow-wrap:anywhere}
header{padding:18px 14px 10px;border-bottom:1px solid var(--line);position:sticky;top:0;background:rgba(11,15,20,.96);backdrop-filter:blur(8px);z-index:5}
h1{font-size:19px;margin:0 0 2px}
h2{font-size:17px;margin:0}
h3{font-size:16px;margin:0;flex:1;line-height:1.25}
.stamp{color:var(--dim);font-size:12px}
main{padding:12px 12px 0;max-width:860px;margin:0 auto}
.hero{display:grid;gap:10px;margin:12px 0 14px}
.money{background:var(--card);border:1px solid var(--line);border-radius:14px;padding:14px}
.money .label{color:var(--dim);font-size:11px;letter-spacing:.08em;text-transform:uppercase}
.money .big{font-size:34px;font-weight:800;letter-spacing:-.02em;margin:2px 0}
.money .big.bad{color:var(--warn)}
.money .note{color:var(--dim);font-size:12px}
.next-action{background:linear-gradient(135deg,#12211a,#121821);border:1px solid #214a33;border-radius:14px;padding:14px}
.next-action .kicker{color:var(--ok);font-size:11px;letter-spacing:.08em;text-transform:uppercase;font-weight:700}
.next-action .action{font-size:20px;font-weight:750;margin:4px 0}
.next-action .due{color:var(--warn);font-weight:650}
.next-action p{margin:6px 0;color:#c7d3df;font-size:13px}
.next-action .meta{font-size:11px;color:var(--dim)}
.filters{display:flex;gap:8px;margin:8px 0 2px;flex-wrap:wrap}
.filters button{background:var(--card);border:1px solid var(--line);color:var(--text);border-radius:999px;padding:7px 12px;font:inherit;font-size:13px;cursor:pointer}
.filters button.on{border-color:var(--cool);color:var(--cool)}
section{margin:22px 0 0}
.sec-head{margin:0 0 8px}
.sec-head p{margin:2px 0 0;color:var(--dim);font-size:12px}
.cards{display:grid;gap:10px}
.card{background:var(--card);border:1px solid var(--line);border-left:4px solid var(--cool);border-radius:12px;padding:12px}
.card.p0{border-left-color:var(--hot)}
.card.p1{border-left-color:var(--warn)}
.card.p2{border-left-color:var(--dim)}
.card-head{display:flex;align-items:flex-start;gap:8px}
.badge{font-size:10px;font-weight:800;border-radius:6px;padding:3px 6px;flex:none;margin-top:2px}
.badge.p0{background:rgba(255,93,93,.16);color:var(--hot)}
.badge.p1{background:rgba(255,176,32,.15);color:var(--warn)}
.badge.p2{background:rgba(139,154,171,.16);color:var(--dim)}
.tag{font-size:10px;border:1px solid var(--line);color:var(--dim);border-radius:5px;padding:2px 5px;flex:none;margin-top:2px}
.priority-label{margin:4px 0 0;color:var(--dim);font-size:11px}
.due{margin:6px 0 0;color:var(--warn);font-weight:700;font-size:13px}
.state{margin:8px 0 0;padding-left:18px;color:#c7d3df;font-size:13px}
.state li{margin:2px 0}
.missing{margin:8px 0 0;background:#1d1710;border:1px solid #4b3a1c;border-radius:8px;padding:8px;font-size:13px;color:#ffd894}
.missing span,.next span,.meta span{display:block;font-size:10px;letter-spacing:.08em;text-transform:uppercase;color:var(--dim);font-weight:700;margin-bottom:2px}
.next{margin:8px 0 0;background:#0e1a13;border:1px solid #1f4431;border-radius:8px;padding:8px;font-size:13px;color:#c9f5dc}
.meta{margin:8px 0 0;font-size:11px;color:var(--dim);line-height:1.5;word-break:break-word}
.small{font-size:11px;color:var(--dim)}
.fail{color:var(--hot);font-weight:700}
.zero{color:var(--ok);font-weight:700}
.banner{background:#2a1212;border:1px solid #6b2323;color:#ffc9c9;border-radius:10px;padding:10px;margin:12px 0;font-size:13px}
.panel{background:var(--card);border:1px solid var(--line);border-radius:12px;padding:12px;overflow-x:auto;max-width:100%}
table{width:100%;border-collapse:collapse;font-size:12px}
th,td{text-align:left;padding:6px 6px;border-bottom:1px solid var(--line);vertical-align:top}
th{color:var(--dim);font-weight:600;font-size:11px}
code{font-family:ui-monospace,SFMono-Regular,Menlo,monospace;font-size:11px}
.addr{word-break:break-all;color:var(--dim)}
footer{max-width:860px;margin:22px auto 0;padding:0 12px;color:var(--dim);font-size:12px}
.hidden{display:none}
.quick{display:grid;gap:6px}
.quick a{color:var(--cool);text-decoration:none}
</style>
</head>
<body>
<header>
  <h1>Chenzo command deck</h1>
  <div class="stamp">Read ${esc(s.generatedAt.pt)} (California time) · ${esc(s.generatedAt.utc)} UTC · every row names its source and read time</div>
</header>
<main>
  ${failedSources.length ? `<div class="banner"><strong>FAILED reads:</strong> ${failedSources.map((x) => esc(x.name + ' — ' + x.detail)).join('; ')}. A failed read is never shown as zero.</div>` : ''}
  <div class="hero">
    <div class="money">
      <div class="label">Real money in so far</div>
      <div class="big ${topOk ? '' : 'bad'}">${esc(topText)}</div>
      <div class="note">${topOk ? 'Verified: every money table read returned 0 rows.' : 'A money table read failed; money in is unverified.'} ${esc(s.topLine.note)}</div>
      <div class="meta"><span>Source</span>${esc(s.topLine.source)}<br><span>Read</span>${esc(s.topLine.readAtPt)} (California time)</div>
    </div>
    <div class="next-action">
      <div class="kicker">Single next action most likely to earn</div>
      <div class="action">${esc(s.singleNextAction.action)}</div>
      <div class="due">Due ${esc(s.singleNextAction.due)} · ${esc(s.singleNextAction.daysLeft)} day(s) left</div>
      <p>${esc(s.singleNextAction.why)}</p>
      <div class="meta"><span>Source</span>${esc(s.singleNextAction.source)}<br><span>Read</span>${esc(s.singleNextAction.readAtPt)} (California time)</div>
    </div>
  </div>

  <div class="filters" role="group" aria-label="Filter by priority">
    <button class="on" data-filter="all">All (${counts[0] + counts[1] + counts[2]})</button>
    <button data-filter="0">P0 (${counts[0]})</button>
    <button data-filter="1">P1 (${counts[1]})</button>
    <button data-filter="2">P2 (${counts[2]})</button>
  </div>
  <section id="priority-board">
    <div class="sec-head"><h2>Do first: every P0</h2><p>Anything blocking 24/7 operation or earning, ranked first across all lists.</p></div>
    <div class="cards">${priorityZero.map((r) => card(r, r.kind)).join('\n')}</div>
  </section>

  ${section('projects', 'Projects', 'Every project, where it stands, and what it needs next. Sorted by priority.', s.projects, 'project')}
  ${section('jobs', 'Job applications', 'Three applications. Fields still missing are shown; nothing is invented when no source records them.', s.jobs, 'job')}
  ${section('grants', 'Grants', '7 grants declared. NLnet has the nearest deadline.', s.grants, 'grant')}
  ${section('leads', 'Real estate lead pipeline', 'Property leads and the parcel-lead loop.', s.leads, 'lead')}
  ${section('funding', 'Funding options', 'Every path to funding found in the sources. No option shows money received.', s.funding, 'funding')}

  <section id="money">
    <div class="sec-head"><h2>Money, wallets and contracts</h2><p>Live reads. A failed read says FAILED.</p></div>
    <div class="panel">
      <table>
        <thead><tr><th>Money table (Supabase ${esc('cgahfflzotplqsanetbb')})</th><th>Rows</th></tr></thead>
        <tbody>${moneyRows}</tbody>
      </table>
    </div>
    <div class="panel" style="margin-top:10px">
      <table>
        <thead><tr><th>Wallet</th><th>Ethereum</th><th>Base</th><th>Arbitrum</th></tr></thead>
        <tbody>${walletRows || '<tr><td colspan="4" class="fail">wallet read FAILED</td></tr>'}</tbody>
      </table>
    </div>
    <div class="panel" style="margin-top:10px">
      <table>
        <thead><tr><th>Contract</th><th>Chain</th><th>Code read</th></tr></thead>
        <tbody>${contractRows || '<tr><td colspan="3" class="fail">contract read FAILED</td></tr>'}</tbody>
      </table>
    </div>
    <div class="panel" style="margin-top:10px">
      <p class="small">Another wallet note: the owner and operator roles are read from the docs and Supabase memory, not from an on-chain operator() call in this build.</p>
      <p class="small">Proposed trade intent (not money): ${intent ? `${esc(intent.route)} · $${esc(intent.amount_usd)} · state "${esc(intent.state)}" since ${esc(new Date(intent.written_at).toLocaleString('en-US', { timeZone: 'America/Los_Angeles', hour12: true }))} PT` : 'none read'}</p>
      <p class="small">Unverified position (not money): ${position ? `${esc(position.token_symbol)} · cost basis $${esc(position.cost_basis_usd)} · verified=${esc(position.verified)}` : 'none read'}</p>
    </div>
  </section>

  <section id="ops">
    <div class="sec-head"><h2>Loops and recent reports</h2><p>Supabase loop_health and latest reports.</p></div>
    <div class="panel">
      <table><thead><tr><th>Loop</th><th>State</th><th>Last heartbeat (PT)</th><th>Open instructions</th></tr></thead><tbody>${loopRows || '<tr><td colspan="4" class="fail">loop_health read FAILED</td></tr>'}</tbody></table>
    </div>
    <div class="panel" style="margin-top:10px">
      <table><thead><tr><th>Time (PT)</th><th>Kind</th><th>Report</th></tr></thead><tbody>${reportRows || '<tr><td colspan="3" class="fail">reports read FAILED</td></tr>'}</tbody></table>
    </div>
  </section>

  <section id="sources">
    <div class="sec-head"><h2>Sources and read times</h2><p>Every live source used for this page. Read time is in California time (PST/PDT) and UTC.</p></div>
    <div class="panel">
      <table><thead><tr><th>Source</th><th>Status</th><th>Read time</th><th>Detail</th></tr></thead><tbody>${sourceRows}</tbody></table>
    </div>
  </section>
</main>
<footer>
  <p>Rebuild the live snapshot with <code>npm run dashboard:refresh && npm run dashboard:build</code>. It needs <code>GITHUB_TOKEN</code>, <code>SUPABASE_URL</code> and <code>SUPABASE_SERVICE_PRIVATE</code> in the environment. It signs nothing.</p>
  <p>Doctrine: <a href="../doctrine/POWER_48.md" style="color:var(--cool)">docs/doctrine/POWER_48.md</a>. Nothing here is a promise of profit; a proposed trade and an unverified position are not money.</p>
</footer>
<script>
(function(){
  var buttons = document.querySelectorAll('.filters button');
  function apply(f){
    document.querySelectorAll('article.card').forEach(function(c){
      c.classList.toggle('hidden', f !== 'all' && c.getAttribute('data-priority') !== f);
    });
    buttons.forEach(function(b){ b.classList.toggle('on', b.getAttribute('data-filter') === f); });
  }
  buttons.forEach(function(b){ b.addEventListener('click', function(){ apply(b.getAttribute('data-filter')); }); });
})();
</script>
</body>
</html>
`;

mkdirSync(dirname(OUTPUT_PATH), { recursive: true });
writeFileSync(OUTPUT_PATH, html);
console.log(`dashboard built: ${OUTPUT_PATH}`);
console.log(`cards: ${(s.projects || []).length + (s.jobs || []).length + (s.grants || []).length + (s.leads || []).length + (s.funding || []).length}`);
