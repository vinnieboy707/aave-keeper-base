// PURPOSE: Test file that checks definitions check.test for aave-keeper-base.
/**
 * Definition workflow gate tests.
 *
 * The fixture proves the gate fails on a missing doc section, a missing schema
 * object name, a missing guard test and an uncovered workflow file, then passes
 * when the mapping is complete. This is the red-then-green proof for every
 * workflow, schema and GitHub workflow entry in docs/definitions-registry.json.
 */
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, it } from 'node:test';

const ROOT = process.cwd();
const SCRIPT = fileURLToPath(new URL('../scripts/definitions-check.mjs', import.meta.url));

function put(dir: string, rel: string, text: string): void {
  const full = join(dir, rel);
  mkdirSync(dirname(full), { recursive: true });
  writeFileSync(full, text);
}

function runCheck(dir: string): { status: number | null; stdout: string; stderr: string } {
  const result = spawnSync(process.execPath, [SCRIPT, '--root', dir], {
    cwd: ROOT,
    encoding: 'utf8',
    timeout: 120000,
  });
  return { status: result.status, stdout: String(result.stdout ?? ''), stderr: String(result.stderr ?? '') };
}

function buildFixture(): string {
  const dir = mkdtempSync(join(tmpdir(), 'definitions-check-'));
  put(dir, 'docs/WORKFLOWS.md', '# Workflows\n\n## Change workflow\n\n### `verify.yml`\n');
  put(dir, 'docs/SCHEMAS.md', '# Schemas\n\n## demo\n\n### `public.demo` (`db/demo.sql`)\n\nNames public.demo and public.demo_view.\n');
  put(dir, 'tests/demo.test.ts', "test('guard', () => {});\n");
  put(dir, 'db/demo.sql', 'create table if not exists public.demo (id bigint);\ncreate or replace view public.demo_view as select 1 as id;\n');
  put(dir, '.github/workflows/verify.yml', 'name: verify\non: push\njobs: {}\n');
  put(
    dir,
    'docs/definitions-registry.json',
    JSON.stringify(
      {
        schema: 1,
        workflows: [
          {
            id: 'change',
            doc: 'docs/WORKFLOWS.md',
            anchor: '## Change workflow',
            tests: [{ file: 'tests/demo.test.ts', name: 'guard' }],
          },
        ],
        schemas: [
          {
            file: 'db/demo.sql',
            doc: 'docs/SCHEMAS.md',
            anchor: '### `public.demo` (`db/demo.sql`)',
            tests: [{ file: 'tests/demo.test.ts', name: 'guard' }],
          },
        ],
        github: [
          {
            file: '.github/workflows/verify.yml',
            doc: 'docs/WORKFLOWS.md',
            anchor: '### `verify.yml`',
            tests: [{ file: 'tests/demo.test.ts', name: 'guard' }],
          },
        ],
      },
      null,
      2,
    ),
  );
  return dir;
}

describe('definition workflow and schema coverage gate', () => {
  it('passes on a complete scratch fixture and prints the counts', () => {
    const dir = buildFixture();
    try {
      const result = runCheck(dir);
      assert.equal(result.status, 0, result.stderr || result.stdout);
      assert.match(result.stdout, /definitions OK: 3 entries, 3 guarding test reference\(s\), 1 schema file\(s\), 1 GitHub workflow file\(s\), 2 SQL object\(s\) documented/);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('fails on a missing doc section, then passes when the section is restored', () => {
    const dir = buildFixture();
    try {
      const file = join(dir, 'docs', 'WORKFLOWS.md');
      const good = readFileSync(file, 'utf8');
      writeFileSync(file, good.replace('## Change workflow', '## Other workflow'));
      const red = runCheck(dir);
      assert.equal(red.status, 1, red.stdout || red.stderr);
      assert.match(red.stderr, /has no section "## Change workflow"/);
      writeFileSync(file, good);
      const green = runCheck(dir);
      assert.equal(green.status, 0, green.stderr || green.stdout);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('fails when a schema object name is missing from the doc, then passes when named', () => {
    const dir = buildFixture();
    try {
      const file = join(dir, 'docs', 'SCHEMAS.md');
      const good = readFileSync(file, 'utf8');
      writeFileSync(file, good.replace('public.demo_view', 'not_documented'));
      const red = runCheck(dir);
      assert.equal(red.status, 1, red.stdout || red.stderr);
      assert.match(red.stderr, /view public\.demo_view is not named in docs\/SCHEMAS\.md/);
      writeFileSync(file, good);
      const green = runCheck(dir);
      assert.equal(green.status, 0, green.stderr || green.stdout);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('fails on an uncovered schema file, a missing guard test name and an uncovered GitHub workflow', () => {
    const dir = buildFixture();
    try {
      const registryFile = join(dir, 'docs', 'definitions-registry.json');
      const good = readFileSync(registryFile, 'utf8');
      const registry = JSON.parse(good) as { schemas: unknown[]; github: unknown[]; workflows: Array<{ tests: Array<{ name: string }> }> };
      writeFileSync(registryFile, JSON.stringify({ ...registry, schemas: [] }));
      const noSchema = runCheck(dir);
      assert.equal(noSchema.status, 1, noSchema.stdout || noSchema.stderr);
      assert.match(noSchema.stderr, /db\/demo\.sql has no schema entry/);

      const badTest = JSON.parse(good) as typeof registry;
      badTest.workflows[0]!.tests[0]!.name = 'test that does not exist';
      writeFileSync(registryFile, JSON.stringify({ ...badTest, schemas: registry.schemas }));
      const noTest = runCheck(dir);
      assert.equal(noTest.status, 1, noTest.stdout || noTest.stderr);
      assert.match(noTest.stderr, /has no test named "test that does not exist"/);

      writeFileSync(registryFile, good);
      put(dir, '.github/workflows/other.yml', 'name: other\non: push\njobs: {}\n');
      const noGithub = runCheck(dir);
      assert.equal(noGithub.status, 1, noGithub.stdout || noGithub.stderr);
      assert.match(noGithub.stderr, /\.github\/workflows\/other\.yml has no GitHub workflow entry/);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('the repository registry covers every workflow, schema and GitHub workflow file', () => {
    const result = runCheck(ROOT);
    assert.equal(result.status, 0, result.stderr || result.stdout);
    assert.match(result.stdout, /definitions OK: 23 entries/);
    assert.match(result.stdout, /10 schema file\(s\), 3 GitHub workflow file\(s\)/);
  });

  it('the product chart keeps status, website and evidence columns', () => {
    const chart = readFileSync(join(ROOT, 'docs', 'PRODUCTS.md'), 'utf8');
    assert.match(chart, /^\| Product \| What it is \| Status \| Website \| Evidence \|$/m);
    for (const name of ['aave-keeper-base', 'chronos-console', 'chronos-arb-contracts', 'honeycomb', 'honeycomb-relay']) {
      assert.ok(chart.includes(name), `product chart names ${name}`);
    }
    assert.match(chart, /2026-12-26/, 'the chart carries its read date');
  });
});
