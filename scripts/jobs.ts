// PURPOSE: Operator script that runs jobs for aave-keeper-base.
/**
 * Scheduled jobs: accountability pass and profit report every 100 sent trades.
 * A missing secret or failed read returns FAILED, never zero. See docs/SCHEDULING.md.
 */
import { runAccountabilityPass } from '../src/accountability.js';
import { buildProfitReport, profitReportEvery100 } from '../src/outcome-logs.js';
import { supabaseConfig } from '../src/supabase.js';

async function accountability(): Promise<void> {
  const at = new Date().toISOString();
  const result = await runAccountabilityPass({
    source: 'project_events',
    readAt: at,
    reportKey: `vp-${at}`,
  });
  if (!result.ok) {
    console.error(`FAILED accountability pass: ${result.reason}`);
    process.exit(1);
  }
  console.log(`accountability pass OK: ${result.report.summary.open} open, ${result.added} new`);
}

async function profitReport(): Promise<void> {
  let cfg;
  try {
    cfg = supabaseConfig();
  } catch (error) {
    console.error(`FAILED profit report: ${error instanceof Error ? error.message : String(error)}`);
    process.exit(1);
  }
  const response = await fetch(`${cfg.url}/rest/v1/money_ledger?select=net_usd,state&order=created_at.asc`, {
    headers: { apikey: cfg.key, authorization: `Bearer ${cfg.key}` },
    signal: AbortSignal.timeout(10_000),
  });
  if (!response.ok) {
    console.error(`FAILED profit report read: http ${response.status}`);
    process.exit(1);
  }
  const rows = (await response.json()) as Array<{ net_usd: string; state: 'expected' | 'pending' | 'confirmed' | 'failed' }>;
  const due = profitReportEvery100(rows.map((row) => ({ netUsd: String(row.net_usd), state: row.state })), new Date().toISOString());
  if (!due.ok) {
    console.log(`profit report not due: ${due.reason}`);
    return;
  }
  const inserted = await fetch(`${cfg.url}/rest/v1/vp_reports?on_conflict=report_key`, {
    method: 'POST',
    headers: { apikey: cfg.key, authorization: `Bearer ${cfg.key}`, 'content-type': 'application/json', prefer: 'resolution=merge-duplicates,return=minimal' },
    body: JSON.stringify([{ report_key: `profit-${due.report.sentTrades}-${due.report.readAtPt}`, read_at: new Date().toISOString(), source: 'money_ledger', status: 'PASS', open_issues: [due.report], new_issues: [], failed_reads: [], solomon_link: {}, summary: due.report }]),
    signal: AbortSignal.timeout(10_000),
  });
  if (!inserted.ok) {
    console.error(`FAILED profit report write: http ${inserted.status}`);
    process.exit(1);
  }
  console.log(`profit report OK at ${due.report.sentTrades} sent trades, net ${due.report.netUsd}`);
}

void buildProfitReport;
const job = process.argv[2];
if (job === 'accountability') await accountability();
else if (job === 'profit-report') await profitReport();
else { console.error('usage: tsx scripts/jobs.ts accountability|profit-report'); process.exit(1); }
