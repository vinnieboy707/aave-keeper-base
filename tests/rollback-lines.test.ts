// PURPOSE: Test file that checks rollback lines.test for aave-keeper-base.
/**
 * Every deploy path needs one exact rollback command in docs/ROLLBACK.md.
 *
 * Pins the pure parser with fixtures (a missing row fails, an empty command
 * fails, a complete page passes), then checks the shipped page against every
 * deploy path in the repository: the CI workflow, the contract deploy script,
 * the phone scripts under deploy/termux, the systemd units, the database
 * migration and mirror scripts and the Supabase sync script. It also records
 * that the Cloudflare relay is referenced but not deployed from this repo.
 */
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, it } from 'node:test';
import { parseRollbackRows, validateRollbackDoc } from '../src/rollback-lines.mjs';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const DOC = readFileSync(join(ROOT, 'docs', 'ROLLBACK.md'), 'utf8');

const REQUIRED_PATHS = [
  '.github/workflows/deploy.yml',
  'scripts/deploy.ts',
  'scripts/finish-mainnet.ts',
  'deploy/termux/finish-mainnet.sh',
  'deploy/termux/deploy-base.sh',
  'deploy/termux/install.sh',
  'deploy/termux/install-autostart.sh',
  'deploy/termux/install-boot.sh',
  'deploy/termux/keeper-supervisor.sh',
  'deploy/termux/keeper-cli.sh',
  'deploy/systemd/keeper.service',
  'deploy/systemd/keeper-headstart.service',
  'deploy/systemd/keeper-dashboard.service',
  'deploy/systemd/keeper-review.service',
  'deploy/systemd/keeper-review.timer',
  'deploy/systemd/aave-keeper-jobs.service',
  'deploy/systemd/aave-keeper-jobs.timer',
  'deploy/systemd/aave-keeper-crossing-watch.service',
  'deploy/systemd/aave-keeper-crossing-watch.timer',
  'deploy/systemd/aave-keeper-liquidation-oracle.service',
  'scripts/db-migrate.ts',
  'scripts/db-sync.ts',
  'scripts/supabase-sync.ts',
];

function fixture(rows: string[]): string {
  return [
    '# Deploy rollback lines',
    '',
    '| Deploy path | What it deploys | Rollback command (exact) |',
    '| --- | --- | --- |',
    ...rows,
    '',
  ].join('\n');
}

describe('rollback line rules', () => {
  it('fails when a deploy path has no rollback row', () => {
    const doc = fixture(['| `a.sh` | one thing | `rm -f a` |']);
    const result = validateRollbackDoc(doc, ['a.sh', 'b.sh']);
    assert.equal(result.ok, false);
    assert.ok(
      result.problems.some((problem) => problem === 'deploy path b.sh has no rollback row in docs/ROLLBACK.md'),
      result.problems.join('; '),
    );
  });

  it('fails when a rollback row has no exact command in backticks', () => {
    const doc = fixture([
      '| `a.sh` | one thing | `rm -f a` |',
      '| `b.sh` | another thing | — |',
    ]);
    const result = validateRollbackDoc(doc, ['a.sh', 'b.sh']);
    assert.equal(result.ok, false);
    assert.ok(
      result.problems.some(
        (problem) => problem === 'deploy path b.sh has no exact rollback command in backticks',
      ),
      result.problems.join('; '),
    );
    const parsed = parseRollbackRows(doc);
    assert.equal(parsed.get('a.sh')?.command, 'rm -f a');
    assert.equal(parsed.get('b.sh')?.command, undefined);
  });

  it('passes when every deploy path has an exact rollback command', () => {
    const doc = fixture([
      '| `a.sh` | one thing | `rm -f a` |',
      '| `b.sh` | another thing | `pm2 delete b && rm -f b` |',
    ]);
    const result = validateRollbackDoc(doc, ['a.sh', 'b.sh']);
    assert.equal(result.ok, true, result.problems.join('; '));
    assert.equal(result.rows.size, 2);
  });
});

describe('docs/ROLLBACK.md', () => {
  it('has one exact rollback command for every required deploy path', () => {
    const result = validateRollbackDoc(DOC, REQUIRED_PATHS);
    assert.equal(result.ok, true, result.problems.join('; '));
    for (const path of REQUIRED_PATHS) {
      const row = result.rows.get(path);
      assert.ok(row !== undefined, `${path} must have a rollback row`);
      assert.ok(
        row.command !== undefined && row.command.trim() !== '',
        `${path} must have a non-empty rollback command`,
      );
    }
  });

  it('covers every script under deploy/termux and every file under deploy/systemd', () => {
    const termux = readdirSync(join(ROOT, 'deploy', 'termux'))
      .filter((name) => name.endsWith('.sh'))
      .map((name) => `deploy/termux/${name}`);
    const systemd = readdirSync(join(ROOT, 'deploy', 'systemd')).map(
      (name) => `deploy/systemd/${name}`,
    );
    const found = [...termux, ...systemd];
    assert.ok(found.length >= 11, `expected at least 11 deploy files, found ${found.length}`);
    const result = validateRollbackDoc(DOC, found);
    assert.equal(result.ok, true, result.problems.join('; '));
    for (const path of found) {
      assert.ok(
        REQUIRED_PATHS.includes(path),
        `${path} is a deploy path but is not in the required list; add it and its rollback row`,
      );
    }
  });

  it('is linked from the docs index and records the referenced relay gap', () => {
    const index = readFileSync(join(ROOT, 'docs', 'INDEX.md'), 'utf8');
    assert.ok(index.includes('[docs/ROLLBACK.md](ROLLBACK.md)'), 'docs/INDEX.md must link docs/ROLLBACK.md');
    assert.ok(DOC.includes('deploy/relay/keeper-webhook.js'), 'docs/ROLLBACK.md must name the referenced relay module');
    assert.ok(
      DOC.includes('not deployed from this repo'),
      'docs/ROLLBACK.md must say the relay is not deployed from this repo',
    );
  });
});
