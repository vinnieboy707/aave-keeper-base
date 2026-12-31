import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { cpSync, existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { describe, it } from 'node:test';
import { LIVING_DIR, LIVING_DOC_NAMES, collectTruth, renderAllLiving } from '../scripts/living-docs.js';
// @ts-expect-error -- plain .mjs mirror script has no type declarations
import { checkLivingDrift, livingRunbookRows, syncLivingRunbook } from '../scripts/runbook-sync.mjs';

const ROOT = resolve(new URL('..', import.meta.url).pathname);
const SCRIPT = join(ROOT, 'scripts', 'living-docs.ts');

function run(dir: string, args: string[]): { status: number | null; stdout: string; stderr: string } {
  const result = spawnSync(process.execPath, ['--import', 'tsx', SCRIPT, ...args, '--root', dir], {
    cwd: ROOT,
    encoding: 'utf8',
  });
  return { status: result.status, stdout: result.stdout ?? '', stderr: result.stderr ?? '' };
}

function copyForScratch(tmp: string): void {
  for (const rel of [
    'package.json',
    '.env.example',
    'policy.json',
    'controls.json',
    'criticality.json',
    'data/env-canon.json',
    'data/webhook-routing.json',
    'db',
    'config/ops-schedule.json',
    'config/rate-budget.json',
    'config/agent-fleet.json',
    'docs/canon/vocabulary-2026-12-23.md',
    'cloud-brain/wrangler.toml',
    'cloud-brain/schema',
    'cloud-brain/src/worker.ts',
    'cloud-brain/src/providers.ts',
    'cloud-brain/src/mcp.ts',
    'cloud-brain/src/tools.ts',
    'cloud-brain/src/cron.ts',
    'cloud-brain/src/deploy-check.ts',
    'deploy/relay',
    'deploy/systemd',
    '.github/workflows',
    'docs/CHANGELOG.md',
    'docs/GLOSSARY.md',
    'docs/KNOWN-ERRORS.md',
    'docs/RUNBOOK.md',
    'docs/INDEX.md',
    'src/api-routes.ts',
    'src/abi.ts',
    'src/brain-heartbeat.ts',
    'src/webhook.ts',
    'src/triggers.ts',
    'scripts',
  ]) {
    const from = join(ROOT, rel);
    if (!existsSync(from)) continue;
    cpSync(from, join(tmp, rel), { recursive: true });
  }
}

function gitIn(dir: string, args: string[]): number {
  const result = spawnSync('git', ['-C', dir, ...args], {
    encoding: 'utf8',
    env: {
      ...process.env,
      GIT_AUTHOR_NAME: 'Living Docs Test',
      GIT_AUTHOR_EMAIL: 'test@example.invalid',
      GIT_COMMITTER_NAME: 'Living Docs Test',
      GIT_COMMITTER_EMAIL: 'test@example.invalid',
    },
  });
  return result.status ?? 1;
}

describe('living docs', () => {
  it('real repository check exits 0 and every living doc names its purpose', () => {
    const result = run(ROOT, ['--check']);
    assert.equal(result.status, 0, `living:check failed:\n${result.stderr}`);
    for (const name of LIVING_DOC_NAMES) {
      const text = readFileSync(join(ROOT, LIVING_DIR, `${name}.md`), 'utf8');
      assert.match(text, /^<!-- living-doc: doc=\S+ edition=[0-9a-f]{12} commit=\S+ date=\d{4}-\d{2}-\d{2}(?: build_lock=[0-9a-f]{12} date_pt="[^"]*")? -->$/m);
      assert.match(text, /^Purpose: \S/m);
    }
  });

  it('collects the real routes, env canon, tables and crons without inventing facts', () => {
    const truth = collectTruth(ROOT);
    assert.ok(truth.env.length > 0);
    assert.equal(truth.unknownEnvReads.length, 0);
    assert.ok(truth.routes.worker.some((row) => row[0] === '/mcp'));
    assert.ok(truth.routes.relay.some((row) => row[0] === '/keeper'));
    assert.ok(truth.schemaFiles.some((file) => file.tables.some((table) => table.name === 'keeper.audit_lines')));
    assert.ok(truth.crons.length >= 3);
    assert.ok(truth.opsJobs.length > 0);
    const rendered = renderAllLiving(ROOT);
    assert.equal(rendered.docs.length, LIVING_DOC_NAMES.length);
    for (const doc of rendered.docs) assert.ok(doc.purpose.trim().length > 0);
  });

  it('proves red then green with exit codes: drift, stale edition and missing purpose fail', () => {
    const tmp = mkdtempSync(join(tmpdir(), 'living-docs-'));
    try {
      copyForScratch(tmp);
      assert.equal(gitIn(tmp, ['init', '-q']), 0);
      assert.equal(gitIn(tmp, ['add', '.']), 0);
      assert.equal(gitIn(tmp, ['commit', '-q', '-m', 'scratch baseline']), 0);

      const gen = run(tmp, ['--write']);
      assert.equal(gen.status, 0, `generator failed:\n${gen.stderr}`);
      const green = run(tmp, ['--check']);
      assert.equal(green.status, 0, `fresh docs check failed:\n${green.stderr}`);

      const workerPath = join(tmp, 'cloud-brain/src/worker.ts');
      const workerBefore = readFileSync(workerPath, 'utf8');
      writeFileSync(
        workerPath,
        workerBefore.replace(
          "  return writeJson(404, 'NOT_FOUND'",
          "  if (request.method === 'GET' && url.pathname === '/drift-route') return json({ ok: true });\n  return writeJson(404, 'NOT_FOUND'",
        ),
      );
      const drift = run(tmp, ['--check']);
      assert.notEqual(drift.status, 0, 'check must fail on a new route');
      assert.match(drift.stderr, /drift from code\/config/);
      writeFileSync(workerPath, workerBefore);
      assert.equal(run(tmp, ['--check']).status, 0, 'check must pass again after the source is restored');

      const readmePath = join(tmp, LIVING_DIR, 'README.md');
      const readmeBefore = readFileSync(readmePath, 'utf8');
      writeFileSync(readmePath, readmeBefore.replace(/edition=[0-9a-f]{12}/, 'edition=000000000000'));
      const stale = run(tmp, ['--check']);
      assert.notEqual(stale.status, 0, 'check must fail on a stale edition marker');
      assert.match(stale.stderr, /stale edition marker/);
      writeFileSync(readmePath, readmeBefore);

      writeFileSync(readmePath, readmeBefore.replace(/^Purpose: .*$/m, 'No purpose line here'));
      const noPurpose = run(tmp, ['--check']);
      assert.notEqual(noPurpose.status, 0, 'check must fail on a missing purpose line');
      assert.match(noPurpose.stderr, /missing Purpose: line/);
      writeFileSync(readmePath, readmeBefore);

      const lineagePath = join(tmp, LIVING_DIR, 'lineage.md');
      const lineageBefore = readFileSync(lineagePath, 'utf8');
      const lineageBlank = lineageBefore.replace(/^(\| `[^`]+` \| [^|]+ \|) [^|]* \|/m, '$1  |');
      assert.notEqual(lineageBlank, lineageBefore, 'scratch lineage row must be editable');
      writeFileSync(lineagePath, lineageBlank);
      const emptyLineage = run(tmp, ['--check']);
      assert.notEqual(emptyLineage.status, 0, 'check must fail on an empty lineage column');
      assert.match(emptyLineage.stderr, /file lineage: empty column/);
      writeFileSync(lineagePath, lineageBefore);

      const resourcesPath = join(tmp, LIVING_DIR, 'resources.md');
      const resourcesBefore = readFileSync(resourcesPath, 'utf8');
      const resourcesNoTime = resourcesBefore.replace(/^(\| R\d+ \| https:\/\/[^|]+ \| [^|]+ \|) [^|]* \|/m, '$1  |');
      assert.notEqual(resourcesNoTime, resourcesBefore, 'scratch resources row must be editable');
      writeFileSync(resourcesPath, resourcesNoTime);
      const noReadTime = run(tmp, ['--check']);
      assert.notEqual(noReadTime.status, 0, 'check must fail on a cited source with no read time');
      assert.match(noReadTime.stderr, /no read time/);
      writeFileSync(resourcesPath, resourcesBefore);

      const indexBefore = readFileSync(join(tmp, LIVING_DIR, 'index.md'), 'utf8');
      writeFileSync(join(tmp, LIVING_DIR, 'index.md'), indexBefore.replace(/^- \[2\. Policies\].*\n/m, ''));
      const noIndexLink = run(tmp, ['--check']);
      assert.notEqual(noIndexLink.status, 0, 'check must fail when index.md misses a runbook section');
      assert.match(noIndexLink.stderr, /index\.md: missing link to runbook section/);
      writeFileSync(join(tmp, LIVING_DIR, 'index.md'), indexBefore);

      const abiPath = join(tmp, 'src/abi.ts');
      const abiBefore = readFileSync(abiPath, 'utf8');
      if (!existsSync(abiPath)) writeFileSync(abiPath, 'export {};\n');
      writeFileSync(abiPath, `${readFileSync(abiPath, 'utf8')}\n// build-lock drift probe\n`);
      const lockDrift = run(tmp, ['--check']);
      assert.notEqual(lockDrift.status, 0, 'check must fail when code changes without regenerating the runbook');
      assert.match(lockDrift.stderr, /build lock FAILED/);
      writeFileSync(abiPath, existsSync(abiPath) ? abiBefore : abiBefore);

      const finalGreen = run(tmp, ['--check']);
      assert.equal(finalGreen.status, 0, `restored docs check failed:\n${finalGreen.stderr}`);
    } finally {
      rmSync(tmp, { recursive: true, force: true });
    }
  });

  it('mirrors the living runbook rows and fails loudly on missing secrets or Supabase drift', async () => {
    const rows = livingRunbookRows(join(ROOT, LIVING_DIR));
    assert.equal(rows.length, LIVING_DOC_NAMES.length);
    for (const row of rows) {
      assert.equal(row.project, 'aave-keeper-base');
      assert.equal(row.version, 'living-v1');
      assert.match(row.hash, /^[0-9a-f]{64}$/);
      assert.match(row.read_at_pt, /(PST|PDT)$/);
      assert.equal(row.source, `docs/living/${row.section}.md`);
    }
    const env = { SUPABASE_URL: 'https://example.supabase.co', SUPABASE_SERVICE_KEY: 'test-key' };
    const calls: { url: string; method: string; body?: string; headers: Record<string, string> }[] = [];
    const fakeFetch = async (url: string, init: { method: string; headers: Record<string, string>; body?: string }) => {
      calls.push({ url, method: init.method, body: init.body, headers: init.headers });
      return { status: 201, text: async () => '', json: async () => [] };
    };
    const synced = await syncLivingRunbook({ env, fetchImpl: fakeFetch, dir: join(ROOT, LIVING_DIR) });
    assert.deepEqual(synced, { ok: true, rows: rows.length });
    assert.match(calls[0]?.url ?? '', /\/rest\/v1\/shared_runbook\?on_conflict=project,version,section$/);
    const posted = JSON.parse(calls[0]?.body ?? '[]') as { section: string; hash: string }[];
    assert.equal(posted.length, rows.length);
    assert.equal(posted[0]?.hash, rows[0]?.hash);

    const noKey = await syncLivingRunbook({ env: { SUPABASE_URL: 'https://example.supabase.co' }, fetchImpl: fakeFetch, dir: join(ROOT, LIVING_DIR) });
    assert.equal(noKey.ok, false);
    assert.match(noKey.ok ? '' : noKey.reason, /FAILED no-key/);

    type MirrorRow = { section: string; hash: string; source: string };
    const mirror = rows.map((row: MirrorRow) => ({ section: row.section, hash: row.hash, source: row.source }));
    const driftFetch = (remote: unknown[]) => async () => ({ status: 200, text: async () => '', json: async () => remote });
    const same = await checkLivingDrift({ env, fetchImpl: driftFetch(mirror), dir: join(ROOT, LIVING_DIR) });
    assert.equal(same.ok, true);
    assert.match(calls[0]?.headers.authorization ?? '', /^Bearer /);

    const changed = mirror.map((row: MirrorRow, index: number) => (index === 3 ? { ...row, hash: '0'.repeat(64) } : row));
    const drifted = await checkLivingDrift({ env, fetchImpl: driftFetch(changed), dir: join(ROOT, LIVING_DIR) });
    assert.equal(drifted.ok, false);
    assert.match(drifted.ok ? '' : drifted.reason, /FAILED DRIFT/);
    assert.match(drifted.ok ? '' : drifted.reason, new RegExp(rows[3]?.section ?? ''));

    const missing = mirror.slice(1);
    const missingDrift = await checkLivingDrift({ env, fetchImpl: driftFetch(missing), dir: join(ROOT, LIVING_DIR) });
    assert.equal(missingDrift.ok, false);
    assert.match(missingDrift.ok ? '' : missingDrift.reason, /missing in Supabase/);
    const extraDrift = await checkLivingDrift({ env, fetchImpl: driftFetch([...mirror, { section: 'extra', hash: 'a', source: 'x' }]), dir: join(ROOT, LIVING_DIR) });
    assert.equal(extraDrift.ok, false);
    assert.match(extraDrift.ok ? '' : extraDrift.reason, /extra section in Supabase/);
  });
});
