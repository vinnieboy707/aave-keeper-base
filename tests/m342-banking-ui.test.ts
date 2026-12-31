// PURPOSE: Test file that checks m342 banking ui.test for aave-keeper-base.
/**
 * m342 banking-style front end tests.
 *
 * The pages stay self-contained and read-only, and the overview snapshot behind
 * them comes only from local records: missing optional records are null or an
 * honest empty state, while a bad policy or ledger throws so the server shows a
 * failed read instead of a calm zero.
 */
import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { describe, it } from 'node:test';
import { dashboardPage, loginPage } from '../src/dashboard.js';
import { buildOverview, POLICY_NUMBER_KEYS } from '../src/overview.js';

const FIXED_NOW = new Date('2026-12-24T19:00:00.000Z');
const OWNER = '0x1111111111111111111111111111111111111111';
const OPERATOR = '0x2222222222222222222222222222222222222222';
const CONTRACT = '0x3333333333333333333333333333333333333333';

function write(root: string, rel: string, value: unknown): void {
  const path = join(root, rel);
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, typeof value === 'string' ? value : JSON.stringify(value, null, 2));
}

function policyFixture(): Record<string, number> {
  const out: Record<string, number> = {};
  for (const key of POLICY_NUMBER_KEYS) out[key] = 100;
  out.maxSliceWethUnits = 4000;
  out.maxSliceWeethUnits = 2000;
  out.maxSliceDefaultUnits = 1000000;
  out.bundleAboveNetUsd = 1000;
  out.minProfitOverGasUsd = 0;
  return out;
}

function requiredFixture(root: string): void {
  write(root, 'policy.json', policyFixture());
  write(root, 'data/accounts.json', { owner: OWNER, operator: OPERATOR, floorEth: '0.005' });
  write(root, 'data/mainnet-deployment.json', {
    chainId: 1,
    contract: CONTRACT,
    readBlock: 26691911,
    readAt: '2026-12-23T08:31:31.950Z',
    readAtPt: '2026-12-23 00:31:31 PST',
  });
}

function withRoot(run: (root: string) => void): void {
  const root = mkdtempSync(join(tmpdir(), 'm342-overview-'));
  try {
    run(root);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
}

describe('banking dashboard page', () => {
  it('has the banking shell: sidebar tabs, balance card and quick actions', () => {
    const html = dashboardPage();
    for (const view of ['home', 'activity', 'vault', 'limits']) {
      assert.match(html, new RegExp(`data-view="${view}"`), `missing tab ${view}`);
    }
    assert.match(html, /id="balance"/);
    assert.match(html, /Profit since consolidation/);
    assert.match(html, /id="qaRefresh"/);
    assert.match(html, /id="recentList"/);
    assert.match(html, /id="journal"/);
    assert.match(html, /aria-label="Primary"/);
  });

  it('has search, kind chips, live toggle, sheets, refresh banner and theme controls', () => {
    const html = dashboardPage();
    assert.match(html, /id="search"/);
    for (const kind of ['all', 'liq', 'sweep', 'obs', 'clock', 'trade']) {
      assert.match(html, new RegExp(`data-kind="${kind}"`), `missing filter ${kind}`);
    }
    assert.match(html, /id="auto"[^>]*aria-pressed="true"/);
    assert.match(html, /id="detailSheet"/);
    assert.match(html, /id="accountSheet"/);
    assert.match(html, /id="banner"[^>]*role="alert"/);
    assert.match(html, /id="theme"/);
    assert.match(html, /action="\/logout"/);
  });

  it('reads the overview endpoint and keeps the existing read-only endpoints', () => {
    const html = dashboardPage();
    assert.match(html, /\/api\/overview/);
    assert.match(html, /\/api\/status/);
    assert.match(html, /\/api\/journal/);
    assert.doesNotMatch(html, /method="post" action="\/(?!login|logout)/);
    assert.doesNotMatch(html, /https?:\/\//i);
    assert.doesNotMatch(html, /<img/i);
  });

  it('login page carries the banking copy and still declares its read-only limits', () => {
    const html = loginPage('');
    assert.match(html, /Welcome back/);
    assert.match(html, /Device token/);
    assert.match(html, /cannot access your camera, microphone, location or files/i);
    assert.doesNotMatch(html, /https?:\/\//i);
    assert.doesNotMatch(html, /value="[a-f0-9]{32,}"/);
  });

  it('page script parses and the overview module has no write or network call', () => {
    const html = dashboardPage();
    const script = html.match(/<script>([\s\S]*)<\/script>/)?.[1] ?? '';
    assert.ok(script.length > 1000);
    assert.doesNotThrow(() => new Function(script));
    const source = readFileSync(new URL('../src/overview.ts', import.meta.url), 'utf8');
    for (const forbidden of ['writeFile', 'appendFile', 'fetch(', 'privateKey', 'mnemonic', 'sendTransaction']) {
      assert.equal(source.includes(forbidden), false, `overview.ts must not reference ${forbidden}`);
    }
  });
});

describe('form origin behind a proxy', () => {
  it('accepts DASH_PUBLIC_ORIGIN, refuses cross-site and null origins, and refuses a bad origin at boot', async () => {
    const token = 'e'.repeat(40);
    const port = 45000 + (process.pid % 1500);
    const base = `http://127.0.0.1:${port}`;
    const child = spawn(process.execPath, ['--import', 'tsx', 'scripts/serve.ts'], {
      cwd: process.cwd(),
      env: {
        ...process.env,
        DASH_TOKEN: token,
        DASH_HOST: '127.0.0.1',
        DASH_PORT: String(port),
        DASH_PUBLIC_ORIGIN: 'https://vault.example.test',
      },
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    let output = '';
    child.stdout.on('data', (chunk: Buffer) => {
      output += chunk.toString('utf8');
    });
    child.stderr.on('data', (chunk: Buffer) => {
      output += chunk.toString('utf8');
    });
    const exited = new Promise<void>((resolve) => child.once('exit', () => resolve()));
    const sleep = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms));
    try {
      let up = false;
      for (let attempt = 0; attempt < 300 && !up && child.exitCode === null; attempt += 1) {
        const ok = await fetch(`${base}/login`)
          .then((res) => res.status === 200)
          .catch(() => false);
        if (ok) up = true;
        else await sleep(100);
      }
      assert.equal(up, true, `server did not listen on ${base}: ${output.slice(-400)}`);
      const post = (origin: string): Promise<Response> =>
        fetch(`${base}/login`, {
          method: 'POST',
          headers: { 'content-type': 'application/x-www-form-urlencoded', origin },
          body: `token=${token}`,
          redirect: 'manual',
        });
      assert.equal((await post('https://vault.example.test')).status, 303);
      assert.equal((await post(base)).status, 303);
      assert.equal((await post('https://evil.example')).status, 403);
      assert.equal((await post('null')).status, 403);
    } finally {
      child.kill('SIGTERM');
      await Promise.race([exited, sleep(2_000)]);
      if (child.exitCode === null) child.kill('SIGKILL');
    }
    const bad = spawnSync(process.execPath, ['--import', 'tsx', 'scripts/serve.ts'], {
      cwd: process.cwd(),
      env: {
        ...process.env,
        DASH_TOKEN: token,
        DASH_HOST: '127.0.0.1',
        DASH_PORT: String(port + 1),
        DASH_PUBLIC_ORIGIN: 'https://vault.example.test/path',
      },
      encoding: 'utf8',
      timeout: 60_000,
    });
    assert.equal(bad.status, 1);
    assert.match(`${bad.stdout}${bad.stderr}`, /DASH_PUBLIC_ORIGIN/);
  });
});

describe('overview snapshot', () => {
  it('builds a complete snapshot from real repository records', () => {
    // state/watch-near/last.json is runtime state and is not tracked, so a clean
    // checkout supplies the pinned watch snapshot in a scratch root next to the
    // real tracked policy, accounts, deployment and allowlist records.
    const root = mkdtempSync(join(tmpdir(), 'm342-real-overview-'));
    try {
      for (const rel of ['policy.json', 'data/accounts.json', 'data/mainnet-deployment.json', 'spec/keeper.spec.json']) {
        mkdirSync(dirname(join(root, rel)), { recursive: true });
        cpSync(rel, join(root, rel));
      }
      write(root, 'state/watch-near/last.json', {
        block: '26675253',
        readAt: '2026-12-21T00:43:47.595Z',
        readAtAmericaLosAngeles: '2026-12-20 16:43:47 PST',
        chain: { id: 1 },
        counts: { accounts: 2593, read: 2593, failed: 0, alerts: 1254 },
      });
      const overview = buildOverview(root, FIXED_NOW);
    assert.equal(overview.ok, true);
    assert.equal(overview.generatedAt, FIXED_NOW.toISOString());
    assert.equal(overview.policy.minProfitOverGasUsd, 0);
    assert.equal(overview.policy.bundleAboveNetUsd, 1000);
    assert.equal(overview.policy.maxSliceWethUnits, 4000);
    assert.equal(overview.accounts.owner, '0xbdf5cC5F73e81E5BE2d495f04BAc1A864372407a');
    assert.equal(overview.deployment.chainId, 1);
    assert.equal(overview.watchlist?.accounts, 2593);
    assert.equal(overview.watchlist?.alerts, 1254);
    assert.equal(overview.allowlist?.pending, 1);
    assert.deepEqual(overview.allowlist?.pendingLabels, ['weETH → WETH, 0.05%']);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  it('returns honest empty states when optional snapshots are absent', () => {
    withRoot((root) => {
      requiredFixture(root);
      const overview = buildOverview(root, FIXED_NOW);
      assert.equal(overview.profit.source, 'none');
      assert.equal(overview.profit.attempts, 0);
      assert.equal(overview.profit.winRatePct, null);
      assert.equal(overview.profit.breakEven, false);
      assert.deepEqual(overview.profit.recent, []);
      assert.equal(overview.state.present, false);
      assert.equal(overview.state.repaidUsdToday, 0);
      assert.equal(overview.watchlist, null);
      assert.equal(overview.allowlist, null);
    });
  });

  it('summarizes the profit ledger and keeps the latest rows newest first', () => {
    withRoot((root) => {
      requiredFixture(root);
      const lines = [
        { event: 'consolidation', note: 'before' },
        {
          id: 'a1',
          chain: 1,
          route: 'WETH → USDC',
          size: '$500',
          expectedNetUsd: 2.5,
          feesUsd: 0.4,
          gasUsd: 0.2,
          actualNetUsd: 1.9,
          outcome: 'WIN',
          ptTime: '2026-12-24 08:00 AM PST',
        },
        {
          id: 'a2',
          chain: 1,
          route: 'weETH → WETH',
          size: '$250',
          expectedNetUsd: -1,
          feesUsd: 0.3,
          gasUsd: 0.2,
          actualNetUsd: -1.5,
          outcome: 'LOSS',
          ptTime: '2026-12-24 09:30 AM PST',
        },
      ].map((row) => JSON.stringify(row)).join('\n');
      write(root, 'state/profit-track.jsonl', lines);
      const overview = buildOverview(root, FIXED_NOW);
      assert.equal(overview.profit.source, 'profit-track');
      assert.equal(overview.profit.attempts, 2);
      assert.equal(overview.profit.wins, 1);
      assert.equal(overview.profit.losses, 1);
      assert.equal(overview.profit.netUsd, 0.4);
      assert.equal(overview.profit.winRatePct, 50);
      assert.equal(overview.profit.recent[0]?.id, 'a2');
      assert.equal(overview.profit.recent[1]?.id, 'a1');
    });
  });

  it('falls back to attempts when there is no profit ledger yet', () => {
    withRoot((root) => {
      requiredFixture(root);
      write(
        root,
        'state/attempts.jsonl',
        JSON.stringify({
          id: 'att-1',
          chain: 1,
          route: 'WETH → USDC',
          size: '$500',
          entryAmount: '500',
          exitAmount: '503',
          swapFeeUsd: 0.5,
          flashFeeUsd: 0.1,
          gasUsd: 0.3,
          l1FeeUsd: 0.1,
          netUsd: 2,
          outcome: 'SUCCESS',
          recordedAtLosAngeles: '2026-12-24 08:15 AM PST',
        }),
      );
      const overview = buildOverview(root, FIXED_NOW);
      assert.equal(overview.profit.source, 'attempts');
      assert.equal(overview.profit.attempts, 1);
      assert.equal(overview.profit.wins, 1);
      assert.equal(overview.profit.netUsd, 2);
      assert.equal(overview.profit.recent[0]?.outcome, 'WIN');
      assert.equal(overview.profit.recent[0]?.ptTime, '2026-12-24 08:15 AM PST');
    });
  });

  it('reads policy state, watch snapshot and pending routes when present', () => {
    withRoot((root) => {
      requiredFixture(root);
      write(root, 'state/policy-state.json', {
        day: '2026-12-24',
        repaidUsdToday: 120,
        gasUsdToday: 4.5,
        consecutiveFailures: 1,
        raceLosses: 2,
        lastSendAt: 1798000000,
        halted: false,
      });
      write(root, 'state/watch-near/last.json', {
        block: '26675253',
        readAt: '2026-12-21T00:43:47.595Z',
        readAtAmericaLosAngeles: '2026-12-20 16:43:47 PST',
        chain: { id: 1 },
        counts: { accounts: 10, read: 9, failed: 1, alerts: 3 },
      });
      write(root, 'spec/keeper.spec.json', {
        swapPaths: [
          { label: 'A', allowed: true },
          { label: 'B', allowed: false },
          { label: 'C', allowed: false },
        ],
      });
      const overview = buildOverview(root, FIXED_NOW);
      assert.equal(overview.state.present, true);
      assert.equal(overview.state.day, '2026-12-24');
      assert.equal(overview.state.repaidUsdToday, 120);
      assert.equal(overview.state.lastSendAt, 1798000000);
      assert.equal(overview.watchlist?.failed, 1);
      assert.equal(overview.watchlist?.readAtLosAngeles, '2026-12-20 16:43:47 PST');
      assert.deepEqual(overview.allowlist, {
        total: 3,
        allowed: 1,
        pending: 2,
        pendingLabels: ['B', 'C'],
      });
    });
  });

  it('throws on a missing or malformed policy instead of showing a guess', () => {
    withRoot((root) => {
      requiredFixture(root);
      const policy = policyFixture();
      delete policy.maxDebtToCoverUsd;
      write(root, 'policy.json', policy);
      assert.throws(() => buildOverview(root, FIXED_NOW), /policy\.maxDebtToCoverUsd/);
    });
    withRoot((root) => {
      write(root, 'policy.json', '{not json');
      assert.throws(() => buildOverview(root, FIXED_NOW), /policy\.json is not valid JSON/);
    });
  });

  it('throws on a missing required account record', () => {
    withRoot((root) => {
      requiredFixture(root);
      rmSync(join(root, 'data/accounts.json'));
      assert.throws(() => buildOverview(root, FIXED_NOW), /data\/accounts\.json must be a JSON object/);
    });
  });

  it('throws on a bad ledger line or an incomplete ledger row', () => {
    withRoot((root) => {
      requiredFixture(root);
      write(root, 'state/profit-track.jsonl', '{bad line\n');
      assert.throws(() => buildOverview(root, FIXED_NOW), /unreadable line/);
    });
    withRoot((root) => {
      requiredFixture(root);
      write(
        root,
        'state/profit-track.jsonl',
        JSON.stringify({ id: 'a1', outcome: 'WIN' }) + '\n',
      );
      assert.throws(() => buildOverview(root, FIXED_NOW), /a1 is incomplete|missing/i);
    });
  });
});
