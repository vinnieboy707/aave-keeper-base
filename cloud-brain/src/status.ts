// PURPOSE: Public status page: queue, predictions, shadow profit, last fixes,.
/**
 * Public status page: queue, predictions, shadow profit, last fixes,
 * rate-limit status. Shows FAILED wherever a read failed; never a fake zero.
 */
import type { StatusView } from './brain.js';

function esc(value: unknown): string {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function readLine(label: string, r: { ok: boolean; source?: string; readAt?: string; error?: string; status?: string } | null | undefined): string {
  if (!r) return `<tr><td>${esc(label)}</td><td>FAILED</td><td>no read yet</td><td>none</td></tr>`;
  if (!r.ok) return `<tr><td>${esc(label)}</td><td class="fail">FAILED</td><td>${esc(r.error ?? r.status ?? 'read failed')}</td><td>${esc(r.source)} · ${esc(r.readAt)}</td></tr>`;
  const data = (r as { data?: unknown }).data;
  const count = Array.isArray(data) ? `${data.length} rows` : data === undefined ? 'ok' : 'ok';
  return `<tr><td>${esc(label)}</td><td class="ok">OK</td><td>${esc(count)}</td><td>${esc(r.source)} · ${esc(r.readAt)}</td></tr>`;
}

export function renderStatusHtml(view: StatusView): string {
  const s = view.state;
  const lastRead = s.lastSnapshotResult;
  const predRows = view.state.predictions
    .slice(-30)
    .reverse()
    .map((p) => {
      const predicted = p.predictedCrossAt ? esc(p.predictedCrossAt) : 'no crossing at current rate';
      const actual = p.actualCrossAt ? esc(p.actualCrossAt) : '—';
      return `<tr><td>${esc(p.address)}</td><td>${p.healthAtPrediction.toFixed(4)}</td><td>${p.ratePerHour.toFixed(5)}/h</td><td>${predicted}</td><td>${esc(p.status)}</td><td>${actual}</td><td>${p.errorMinutes === null || p.errorMinutes === undefined ? '—' : `${p.errorMinutes.toFixed(1)} min`}</td><td>${esc(p.source)} · ${esc(p.readAt)}</td></tr>`;
    })
    .join('');
  const shadowRows = view.rankedShadow
    .slice(0, 30)
    .map((e) => `<tr><td>${esc(e.address)}</td><td>${e.netUsd.toFixed(2)}</td><td>${esc(e.reason)}</td><td>${e.health.toFixed(4)}</td><td>${e.debtUsd.toFixed(2)}</td><td>${e.bonusBps}</td><td>${e.gasUsd.toFixed(2)}</td><td>${e.flipCostUsd.toFixed(2)}</td><td>${esc(e.source)} · ${esc(e.readAt)}</td></tr>`)
    .join('');
  const nowShadow = view.shadowNow
    .slice(0, 30)
    .map((row) => {
      if ('status' in row) return `<tr><td>${esc(row.address)}</td><td class="fail">FAILED</td><td>${esc(row.error)}</td><td>${row.health.toFixed(4)}</td><td colspan="6"></td></tr>`;
      return `<tr><td>${esc(row.address)}</td><td>${row.netUsd.toFixed(2)}</td><td>${row.grossBonusUsd.toFixed(2)}</td><td>${row.health.toFixed(4)}</td><td>${row.debtToCoverUsd.toFixed(2)}</td><td>${row.gasUsd.toFixed(2)}</td><td>${row.flipCostUsd.toFixed(2)}</td><td colspan="2"></td></tr>`;
    })
    .join('');
  const fixRows = view.state.fixes
    .slice(-20)
    .reverse()
    .map((f) => `<tr><td>${esc(f.at)}</td><td>${esc(f.repo)}</td><td>${esc(f.branch)}</td><td><code>${esc(f.commit)}</code></td><td>${esc(f.check)}</td><td>${esc(f.summary)}</td><td>${esc(f.source)} · ${esc(f.readAt)}</td></tr>`)
    .join('');
  const money = s.moneyStatus;
  const rate = s.rateLimit;
  const cronLast = view.cron.lastRun;
  const hbCheck = view.cron.heartbeatCheck;
  const relayCheck = view.cron.relayCheck;
  const cronCard = cronLast
    ? `${cronLast.ok ? '<span class="ok">OK</span>' : '<span class="fail">FAILED</span>'} cron ${esc(cronLast.cron)} · ${esc(cronLast.at)}${cronLast.failures.length > 0 ? ` · ${esc(cronLast.failures.join('; '))}` : ''}`
    : '<span class="fail">FAILED</span> no cron run yet';
  const hbCard = hbCheck
    ? `${hbCheck.ok ? '<span class="ok">OK</span>' : '<span class="fail">FAILED</span>'} ${esc(hbCheck.message)} · ${esc(hbCheck.checkedAt)}`
    : '<span class="fail">FAILED</span> no heartbeat check yet';
  const relayCard = relayCheck
    ? `${relayCheck.ok ? '<span class="ok">OK</span>' : '<span class="fail">FAILED</span>'} ${esc(relayCheck.message)} · ${esc(relayCheck.checkedAt)}`
    : '<span class="fail">FAILED</span> no relay check yet';

  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Honeycomb Cloud Brain</title>
<style>
  :root { color-scheme: dark; }
  body { margin: 0; padding: 24px; font: 14px/1.45 ui-monospace, SFMono-Regular, Menlo, monospace; background: #0e1116; color: #e6edf3; }
  h1 { font-size: 20px; margin: 0 0 4px; color: #ffcb47; }
  h2 { font-size: 15px; margin: 28px 0 8px; color: #9ecbff; border-bottom: 1px solid #2d333b; padding-bottom: 4px; }
  .sub { color: #8b949e; margin-bottom: 18px; }
  table { border-collapse: collapse; width: 100%; margin-bottom: 8px; }
  th, td { text-align: left; padding: 5px 8px; border-bottom: 1px solid #21262d; vertical-align: top; word-break: break-word; }
  th { color: #8b949e; font-weight: normal; }
  .ok { color: #3fb950; } .fail { color: #f85149; font-weight: bold; }
  code { color: #ffcb47; }
  .card { border: 1px solid #2d333b; border-radius: 6px; padding: 10px 14px; display: inline-block; margin: 0 10px 10px 0; }
</style>
</head>
<body>
<h1>Honeycomb Cloud Brain</h1>
<div class="sub">Always-on MCP brain · page generated ${esc(view.readAt)} · source ${esc(lastRead?.source ?? 'none')}</div>

<div class="card">Watch read: ${lastRead ? (lastRead.ok ? `<span class="ok">OK</span> (${lastRead.data.accounts.length} accounts)` : `<span class="fail">FAILED</span> ${esc(lastRead.error)}`) : '<span class="fail">FAILED</span> no read yet'}</div>
<div class="card">Rate-limit / fallback: <b>${esc(rate.status)}</b> · ${esc(rate.provider ?? 'none')} · ${esc(rate.source)} · ${esc(rate.readAt)}</div>
<div class="card">Cron: ${cronCard}</div>
<div class="card">Heartbeat: ${hbCard}</div>
<div class="card">Relay: ${relayCard}</div>
<div class="card">Memory sync: ${s.memorySync.ok ? `<span class="ok">OK</span>` : `<span class="fail">FAILED</span>`} ${esc(s.memorySync.message)} · ${esc(s.memorySync.at)}</div>

<h2>Cron and heartbeat checks</h2>
<table><tr><th>Check</th><th>Status</th><th>Detail</th><th>At</th></tr>
<tr><td>Cron (last run)</td><td>${cronLast ? (cronLast.ok ? '<span class="ok">OK</span>' : '<span class="fail">FAILED</span>') : '<span class="fail">FAILED</span>'}</td><td>${esc(cronLast ? `${cronLast.cron} · ${cronLast.failures.length === 0 ? 'no failures' : cronLast.failures.join('; ')}` : 'no cron run yet')}</td><td>${esc(cronLast?.at ?? 'none')}</td></tr>
<tr><td>Keeper heartbeat</td><td>${hbCheck ? (hbCheck.ok ? '<span class="ok">OK</span>' : '<span class="fail">FAILED</span>') : '<span class="fail">FAILED</span>'}</td><td>${esc(hbCheck?.message ?? 'no heartbeat check yet')}</td><td>${esc(hbCheck?.checkedAt ?? 'none')}</td></tr>
<tr><td>Relay (hourly)</td><td>${relayCheck ? (relayCheck.ok ? '<span class="ok">OK</span>' : '<span class="fail">FAILED</span>') : '<span class="fail">FAILED</span>'}</td><td>${esc(relayCheck?.message ?? 'no relay check yet')}</td><td>${esc(relayCheck?.checkedAt ?? 'none')}</td></tr>
</table>

<h2>Queue, intents, fees, council (read-only)</h2>
<table><tr><th>Table</th><th>Status</th><th>Detail</th><th>Source · read time</th></tr>
${readLine('queue_rows', money?.queue)}
${readLine('chain_trade_intents', money?.intents)}
${readLine('fee_ledger', money?.fees)}
${readLine('council_proposals', money?.council)}
</table>

<h2>Foresight predictions</h2>
<div class="sub">Hit rate: ${view.predictionStats.hitRate === null ? 'n/a (no scored predictions)' : `${(view.predictionStats.hitRate * 100).toFixed(1)}%`} · mean absolute error: ${view.predictionStats.meanAbsErrorMinutes === null ? 'n/a' : `${view.predictionStats.meanAbsErrorMinutes.toFixed(1)} min`} · open ${view.predictionStats.open}, hit ${view.predictionStats.hit}, missed ${view.predictionStats.missed}, void ${view.predictionStats.void} · source ${esc(view.predictionStats.source)} · ${esc(view.predictionStats.readAt)}</div>
<table><tr><th>Account</th><th>Health</th><th>Rate</th><th>Predicted 1.00 at</th><th>Status</th><th>Actual crossing</th><th>Error</th><th>Source · read time</th></tr>
${predRows || '<tr><td colspan="8">No predictions yet. A prediction needs two watch reads.</td></tr>'}
</table>

<h2>Shadow profit — accounts below 1.05 health (now)</h2>
<div class="sub">Bonus minus gas minus flip · defaults: bonus ${view.defaults.bonusBps} bps, gas $${view.defaults.gasUsd}, flip $${view.defaults.flipCostUsd} · source ${esc(s.lastSnapshot?.source ?? 'none')} · read ${esc(s.lastSnapshot?.readAt ?? 'none')}</div>
<table><tr><th>Account</th><th>Net USD</th><th>Gross bonus</th><th>Health</th><th>Debt covered</th><th>Gas</th><th>Flip</th><th>Source · read time</th></tr>
${nowShadow || '<tr><td colspan="8">No account below 1.05 in the last watch read, or no watch read yet.</td></tr>'}
</table>

<h2>Missed profit ledger (ranked)</h2>
<div class="sub">Total missed: $${view.shadowTotalUsd.toFixed(2)} across ${s.shadow.length} crossing(s). Logged when an account crossed 1.00 while unfunded or unwatched.</div>
<table><tr><th>Account</th><th>Net USD</th><th>Reason</th><th>Health</th><th>Debt</th><th>Bonus bps</th><th>Gas</th><th>Flip</th><th>Source · read time</th></tr>
${shadowRows || '<tr><td colspan="9">No missed profit logged yet.</td></tr>'}
</table>

<h2>Last fixes</h2>
<table><tr><th>At</th><th>Repo</th><th>Branch</th><th>Commit</th><th>Check</th><th>Summary</th><th>Source · read time</th></tr>
${fixRows || '<tr><td colspan="7">No fixes recorded yet.</td></tr>'}
</table>
</body>
</html>`;
}
