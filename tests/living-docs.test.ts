import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { cpSync, existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { describe, it } from 'node:test';
import { LIVING_DIR, LIVING_DOC_NAMES, collectTruth, renderAllLiving } from '../scripts/living-docs.js';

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
    'data/env-canon.json',
    'db',
    'config/ops-schedule.json',
    'cloud-brain/wrangler.toml',
    'cloud-brain/schema',
    'cloud-brain/src/worker.ts',
    'cloud-brain/src/providers.ts',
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
      assert.match(text, /^<!-- living-doc: doc=\S+ edition=[0-9a-f]{12} commit=\S+ date=\d{4}-\d{2}-\d{2} -->$/m);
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

      const finalGreen = run(tmp, ['--check']);
      assert.equal(finalGreen.status, 0, `restored docs check failed:\n${finalGreen.stderr}`);
    } finally {
      rmSync(tmp, { recursive: true, force: true });
    }
  });
});
