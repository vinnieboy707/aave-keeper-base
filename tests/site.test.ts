// PURPOSE: Test file that checks site.test for aave-keeper-base.
import test from 'node:test';
import assert from 'node:assert/strict';
import { appendFileSync, existsSync, mkdtempSync, readFileSync, rmSync, unlinkSync, writeFileSync, mkdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { buildSite, checkSite, loginPageHtml, renderMarkdown, textPageHtml } from '../src/site-pages.js';
import { collectTelemetry, escapeHtml, nextCronRun, nextRunFor, renderTelemetryHtml } from '../src/site-telemetry.js';

function write(root: string, rel: string, content: string): void {
  const target = join(root, rel);
  mkdirSync(dirname(target), { recursive: true });
  writeFileSync(target, content, 'utf8');
}

function makeFixture(): string {
  const root = mkdtempSync(join(tmpdir(), 'keeper-site-test-'));
  write(root, 'README.md', '# Keeper site fixture\n\nRead-only fixture documentation.\n');
  write(root, 'docs/GUIDE.md', '# Keeper guide\n\nSee [the private page](PRIVATE.md) and [the audit](../reports/audit-2026-12-26.md).\n');
  write(
    root,
    'docs/PRIVATE.md',
    '# Private page\n\nA private host https://project.supabase.co/rest/v1/rows?apikey=abcdefghijklmnop and [worker](https://team.workers.dev/path).\n',
  );
  write(
    root,
    'reports/audit-2026-12-26.md',
    '# Daily audit\n\n- Generated: 2026-12-26 09:00 AM PST (2026-12-26T17:00:00.000Z)\n- Result: PASS\n\n| Check | Result |\n| --- | --- |\n| policy | PASS |\n',
  );
  write(
    root,
    'reports/profit-scan-2026-12-26.md',
    '# Daily profit scan\n\n- Generated: 2026-12-26 09:01 AM PST (2026-12-26T17:01:30.309Z)\n- Result: PASS\n\nAttempts: 3; wins: 1; losses: 2; net USD: -0.250000; break-even: no.\n',
  );
  write(root, 'reports/daily-ops-2026-12-26.md', '# Daily ops\n\n- Generated: 2026-12-26 09:04 AM PST (2026-12-26T17:04:00.000Z)\n- Result: PASS\n');
  write(root, 'reports/reconcile-2026-12-26.md', '# Daily reconcile\n\n- Generated: 2026-12-26 09:06 AM PST (2026-12-26T17:06:00.000Z)\n- Result: FAIL\n');
  write(
    root,
    'jobs/watch-mainnet/last.json',
    JSON.stringify({
      block: '26674469',
      readAt: '2026-12-20T22:06:15.727Z',
      counts: { checked: 97, read: 97, failed: 0, hot: 22, belowOne: 0 },
      accounts: [{ address: '0xabc', healthFactor: 1.000682, totalDebtUsd: 1681693.29 }],
    }),
  );
  write(
    root,
    'data/discovery/crossing-eta-2026-12-20.json',
    JSON.stringify({ top25: [{ address: '0xabc', etaHours: '1.185380' }] }),
  );
  write(
    root,
    'data/deploy-reads-2026-12-24.json',
    JSON.stringify({
      chains: {
        ethereum: { readAtUtc: '2026-12-24T13:12:59.830Z', wethUsd: 1568.4432237, operator: { balanceEth: 0.00688, nonce: 2 }, owner: { balanceEth: 0.00017 } },
        base: { readAtUtc: '2026-12-24T13:13:01.861Z', wethUsd: 1565.72, operator: { balanceEth: 0.005 }, owner: { balanceEth: 0.0013 } },
        arbitrum: { readAtUtc: '2026-12-24T13:13:03.601Z', wethUsd: 1567.34, operator: { balanceEth: 0.0048 }, owner: { balanceEth: 0.0001 } },
      },
    }),
  );
  write(
    root,
    'config/ops-schedule.json',
    JSON.stringify({
      backup: { destinationPath: '$HOME/backups', existingCommand: null, restoreDrill: 'Missing: no drill', suggestedCadence: 'monthly' },
      jobs: [{ name: 'daily:profit-scan', command: 'npm run daily:profit-scan', schedule: '0 3 * * *', scheduleReadable: 'daily 03:00', output: 'reports/profit-scan-YYYY-MM-DD.md' }],
    }),
  );
  write(root, 'logs/audit.jsonl', `${JSON.stringify({ ts: '2026-12-26T06:37:03.437Z', event: 'refusal' })}\n`);
  return root;
}

test('telemetry renders FAILED in red for every missing read, never zero', async () => {
  const root = mkdtempSync(join(tmpdir(), 'keeper-site-empty-'));
  try {
    const telemetry = await collectTelemetry(root, new Date('2026-12-26T17:00:00Z'), {});
    assert.equal(telemetry.sections.length, 4);
    const html = renderTelemetryHtml(telemetry);
    assert.match(html, /class="failed">FAILED<\/span>/);
    assert.match(html, /FAILED<\/span>: state\/keeper\.lock is missing/);
    assert.match(html, /FAILED<\/span>: no staggered guard record exists/);
    assert.match(html, /FAILED<\/span>: no profit scan report exists/);
    assert.doesNotMatch(html, /Attempts recorded<\/h3>\s*<p class="value-line">0</);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test('telemetry shows the live rate budget record with calls left, reset time and active host', async () => {
  const root = mkdtempSync(join(tmpdir(), 'keeper-site-budget-'));
  try {
    write(root, 'state/rate-budget.json', JSON.stringify({
      schema: 'rate-budget-live/v1',
      generatedAtUtc: '2026-12-26T20:55:00.000Z',
      generatedAtPt: '2026-12-26 12:55:00 PM PST',
      activeHostId: 'base-drpc',
      activeHost: 'base.drpc.org',
      totalSafeCallsPerHour: 141782,
      hosts: [{
        id: 'base-drpc', host: 'base.drpc.org', calledFor: 'Base keeper reads', limit: 25, unit: 'calls per second', limitStatus: 'OK',
        budgetPerMinute: 1200, plannedPerMinute: 52.0667, headroomPct: 20, callCost: 1, costUnit: 'call', callsMade: 3,
        callsInWindow: 3, callsLeftWindow: 17, callsInMinute: 3, callsLeftMinute: 91, timeToResetSeconds: 59, minuteResetSeconds: 59,
        rateMultiplier: 1, state: 'OK', active: true, liveState: 'OK live probe at 2026-12-26 12:55 PM PST',
        fallbacks: ['tenderly-base', 'blockreq-base'], sourceUrl: 'https://docs.drpc.org/', sourceReadAt: '2026-12-26',
      }],
      jobs: [], events: [], radarScan: { before: { totalCalls: 0, callsByHost: {}, fixedPaceMs: 400, sharedQuotaTracking: false, headroomPct: 20 }, after: { plannedCalls: 0, sentCalls: 0, skippedCalls: 0, callsByHost: {}, skippedHosts: [] } },
    }));
    const telemetry = await collectTelemetry(root, new Date('2026-12-26T21:00:00Z'), {});
    const health = telemetry.sections.find((section) => section.id === 'health');
    const budgetTable = health?.tables.find((entry) => entry.title.includes('Live Rate Budget'));
    assert.ok(budgetTable, 'the live rate budget table must be on the telemetry page');
    assert.ok(budgetTable.title.split(/\s+/).length >= 5, 'the chart title is a full phrase of at least five words');
    for (const column of budgetTable.columns) {
      assert.ok(column.split(/\s+/).length >= 4, `column title must be a full phrase: ${column}`);
    }
    const text = budgetTable.rows.map((row) => row.cells.join(' | ')).join('\n');
    assert.match(text, /active host now base\.drpc\.org/);
    assert.match(text, /calls planned by the one schedule per minute/);
    assert.match(text, /calls left this minute 91/);
    assert.match(text, /time until reset 59 seconds/);
    assert.match(text, /headroom kept 20 percent/);
    assert.match(renderTelemetryHtml(telemetry), /Live Rate Budget for Every Host and API Right Now/);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test('telemetry reads report numbers, watch estimates and scheduler results from files', async () => {
  const root = makeFixture();
  try {
    const telemetry = await collectTelemetry(root, new Date('2026-12-26T17:10:00Z'), {});
    const money = telemetry.sections.find((section) => section.id === 'money');
    assert.ok(money);
    const profit = money.tables.find((entry) => entry.title === 'Profit scan last numbers and result');
    assert.ok(profit);
    const attempts = profit.rows.find((row) => row.cells[0] === 'Attempts recorded');
    assert.ok(attempts);
    assert.equal(attempts.cells[1], '3');
    assert.equal(attempts.source, 'reports/profit-scan-2026-12-26.md');
    assert.equal(attempts.readAt, '2026-12-26 09:01:30 PST');
    const accounts = money.tables.find((entry) => entry.title === 'Closest accounts and their time to 1.00');
    assert.ok(accounts);
    assert.match(accounts.rows[0]?.cells[3] ?? '', /1\.19 hours/);
    const health = telemetry.sections.find((section) => section.id === 'health');
    assert.ok(health);
    const jobs = health.tables.find((entry) => entry.title === 'Scheduled jobs with last run and next run');
    assert.ok(jobs);
    assert.equal(jobs.rows[0]?.cells[3], 'PASS');
    assert.match(jobs.rows[0]?.cells[2] ?? '', /2026-12-27 03:00:00 PST/);
    assert.match(renderTelemetryHtml(telemetry), /class="failed">FAILED<\/span>/);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test('cron and interval next-run helpers return California times', () => {
  const now = new Date('2026-12-26T17:00:00Z');
  assert.equal(nextCronRun('0 0 * * *', now), '2026-12-27 00:00:00 PST');
  assert.equal(nextCronRun('1 0 * * 1', now), '2026-12-28 00:01:00 PST');
  assert.equal(nextRunFor('every 15 minutes after a 5 minute boot delay', new Date('2026-12-26T17:02:00Z')), '2026-12-26 09:15:00 PST');
  assert.match(nextRunFor('on every repair pass', now), /^on every repair pass$/);
});

test('site build and check pass green, with every link resolving', () => {
  const root = makeFixture();
  const dist = join(root, 'dist', 'site');
  try {
    const built = buildSite({ root, dist, now: new Date('2026-12-26T17:10:00Z') });
    assert.ok(built.pages.length >= 10);
    const checked = checkSite({ root, dist });
    assert.deepEqual(checked.failures, []);
    assert.equal(checked.ok, true);
    assert.ok(checked.checkedLinks > 20);
    const live = readFileSync(join(dist, 'live', 'index.html'), 'utf8');
    assert.match(live, /data-refresh-seconds="20"/);
    assert.match(live, /data-endpoint="\/api\/telemetry"/);
    const reportsIndex = readFileSync(join(dist, 'reports', 'index.html'), 'utf8');
    assert.match(reportsIndex, /href="\/reports\/audit-2026-12-26\/"/);
    assert.match(reportsIndex, /href="\/reports\/profit-scan-2026-12-26\/"/);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test('guard fails red when a page is missing, then passes green after rebuild', () => {
  const root = makeFixture();
  const dist = join(root, 'dist', 'site');
  try {
    buildSite({ root, dist, now: new Date('2026-12-26T17:10:00Z') });
    unlinkSync(join(dist, 'live', 'index.html'));
    const red = checkSite({ root, dist });
    assert.equal(red.ok, false);
    assert.ok(red.failures.some((failure) => failure.startsWith('page missing:')));
    buildSite({ root, dist, now: new Date('2026-12-26T17:10:00Z') });
    assert.equal(checkSite({ root, dist }).ok, true);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test('guard fails red when a link breaks, then passes green after rebuild', () => {
  const root = makeFixture();
  const dist = join(root, 'dist', 'site');
  try {
    buildSite({ root, dist, now: new Date('2026-12-26T17:10:00Z') });
    const homePath = join(dist, 'index.html');
    writeFileSync(homePath, readFileSync(homePath, 'utf8').replace('href="/reports/"', 'href="/reports-missing/"'), 'utf8');
    const red = checkSite({ root, dist });
    assert.equal(red.ok, false);
    assert.ok(red.failures.some((failure) => failure.includes('broken link') && failure.includes('/reports-missing/')));
    buildSite({ root, dist, now: new Date('2026-12-26T17:10:00Z') });
    assert.equal(checkSite({ root, dist }).ok, true);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test('guard fails red when a report page is stale, then passes green after rebuild', () => {
  const root = makeFixture();
  const dist = join(root, 'dist', 'site');
  try {
    buildSite({ root, dist, now: new Date('2026-12-26T17:10:00Z') });
    appendFileSync(join(root, 'reports', 'audit-2026-12-26.md'), '\n- One more audited line.\n', 'utf8');
    const red = checkSite({ root, dist });
    assert.equal(red.ok, false);
    assert.ok(red.failures.some((failure) => failure.startsWith('stale report page:')));
    buildSite({ root, dist, now: new Date('2026-12-26T17:10:00Z') });
    assert.equal(checkSite({ root, dist }).ok, true);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test('guard fails red on a short heading and on private URLs in built HTML', () => {
  const root = makeFixture();
  const dist = join(root, 'dist', 'site');
  try {
    buildSite({ root, dist, now: new Date('2026-12-26T17:10:00Z') });
    const docPage = readFileSync(join(dist, 'docs', 'private', 'index.html'), 'utf8');
    assert.doesNotMatch(docPage, /supabase\.co|workers\.dev/);
    assert.match(docPage, /\[private URL redacted\]/);
    assert.match(docPage, /<p class="md-heading md-h1">Private page<\/p>/);
    assert.doesNotMatch(docPage, /<h1>Private page<\/h1>/);
    const homePath = join(dist, 'index.html');
    const original = readFileSync(homePath, 'utf8');
    writeFileSync(homePath, original.replace('<h1>', '<h2>Two words</h2><h1>'), 'utf8');
    const red = checkSite({ root, dist });
    assert.equal(red.ok, false);
    assert.ok(red.failures.some((failure) => failure.startsWith('short heading')));
    writeFileSync(homePath, original, 'utf8');
    assert.equal(checkSite({ root, dist }).ok, true);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test('markdown table headers and report headings stay out of heading tags', () => {
  const root = makeFixture();
  const dist = join(root, 'dist', 'site');
  try {
    buildSite({ root, dist, now: new Date('2026-12-26T17:10:00Z') });
    const reportPage = readFileSync(join(dist, 'reports', 'audit-2026-12-26', 'index.html'), 'utf8');
    assert.match(reportPage, /<td class="md-table-head">Check<\/td>/);
    assert.doesNotMatch(reportPage, /<th>Check<\/th>/);
    assert.match(reportPage, /<p class="md-heading md-h1">Daily audit<\/p>/);
    assert.doesNotMatch(reportPage, /<h1>Daily audit<\/h1>/);
    assert.ok(existsSync(join(dist, 'site-manifest.json')));
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test('page helpers escape HTML and render markdown, login and text pages read-only', () => {
  assert.equal(escapeHtml('<a href="x">&\'</a>'), '&lt;a href=&quot;x&quot;&gt;&amp;&#39;&lt;/a&gt;');
  const markdown = renderMarkdown('# Title\n\nText with `code`.\n\n```ts\nconst x = 1;\n```\n', undefined);
  assert.match(markdown, /<p class="md-heading md-h1">Title<\/p>/);
  assert.match(markdown, /<code>code<\/code>/);
  assert.match(markdown, /<pre class="md-code"><code class="language-ts">const x = 1;<\/code><\/pre>/);
  const login = loginPageHtml('bad <token>');
  assert.match(login, /Private Access Login Page/);
  assert.match(login, /bad &lt;token&gt;/);
  const text = textPageHtml('Notice', 'Read only <ok>');
  assert.match(text, /<h1>Notice<\/h1>/);
  assert.match(text, /Read only &lt;ok&gt;/);
});
