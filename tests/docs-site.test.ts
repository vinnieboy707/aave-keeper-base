// PURPOSE: Test file that checks docs site.test for aave-keeper-base.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, describe, it } from 'node:test';
import { site } from '../docs-site/content.mjs';

/**
 * Guards the one docs site check (scripts/docs-site-check.mjs) on a scratch
 * copy: a page that loses its source must fail the check, and a commands page
 * that drops a command row must fail the check. Each case restores the file
 * and passes green again.
 */
const ROOT = process.cwd();
const scratch = mkdtempSync(join(tmpdir(), 'docs-site-test-'));
cpSync(join(ROOT, 'scripts', 'docs-site-build.mjs'), join(scratch, 'scripts', 'docs-site-build.mjs'));
cpSync(join(ROOT, 'scripts', 'docs-site-check.mjs'), join(scratch, 'scripts', 'docs-site-check.mjs'));
cpSync(join(ROOT, 'docs-site', 'content.mjs'), join(scratch, 'docs-site', 'content.mjs'));
cpSync(join(ROOT, 'docs-site', 'content'), join(scratch, 'docs-site', 'content'), { recursive: true });
cpSync(join(ROOT, 'docs-site', 'assets'), join(scratch, 'docs-site', 'assets'), { recursive: true });
cpSync(join(ROOT, 'package.json'), join(scratch, 'package.json'));

function runCheck(): { status: number | null; output: string } {
  const result = spawnSync(process.execPath, ['scripts/docs-site-check.mjs'], {
    cwd: scratch,
    encoding: 'utf8',
  });
  return { status: result.status, output: `${result.stdout ?? ''}${result.stderr ?? ''}` };
}

after(() => {
  rmSync(scratch, { recursive: true, force: true });
});

describe('one docs site check', () => {
  it('defines the three products in one site', () => {
    assert.deepEqual(site.products.map((product) => product.id), ['keeper', 'chronos', 'honeycomb']);
  });

  it('a page that loses its source and read time fails the check', () => {
    const page = join(scratch, 'docs-site', 'content', 'keeper', 'overview.md');
    const original = readFileSync(page, 'utf8');
    const clean = runCheck();
    assert.equal(clean.status, 0, clean.output);
    writeFileSync(page, `## What this is\n\n${'This page lost every citation while the body stays long enough for the length rule. '.repeat(4)}\n`);
    const red = runCheck();
    writeFileSync(page, original);
    assert.equal(red.status, 1, red.output);
    assert.match(red.output, /body has no "Source:" line/);
    assert.match(red.output, /body has no California read time \(PST\)/);
    const green = runCheck();
    assert.equal(green.status, 0, green.output);
  });

  it('a commands page that drops a command row fails the check', () => {
    const build = join(scratch, 'scripts', 'docs-site-build.mjs');
    const original = readFileSync(build, 'utf8');
    const clean = runCheck();
    assert.equal(clean.status, 0, clean.output);
    const needle = '    const body = chronosCommands.rows\n      .map(';
    assert.ok(original.includes(needle), 'commandsHtml shape changed; update this guard');
    writeFileSync(build, original.replace(needle, '    const body = chronosCommands.rows.slice(0, -1)\n      .map('));
    const red = runCheck();
    writeFileSync(build, original);
    assert.equal(red.status, 1, red.output);
    assert.match(red.output, /chronos commands page is missing/);
    const green = runCheck();
    assert.equal(green.status, 0, green.output);
  });
});
