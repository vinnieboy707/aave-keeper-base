// PURPOSE: Test file that checks loops check.test for aave-keeper-base.
/**
 * The loop gate's package.json script path check.
 *
 * A nested script such as cloud-brain/scripts/deploy-check.ts is a real path
 * named by package.json. The old regex matched only the trailing
 * scripts/deploy-check.ts and reported a missing top-level script. This test
 * runs scripts/loops-check.ts on a complete fixture with a nested script and
 * then with a missing nested script, so both the false positive and a real
 * missing script are covered.
 */
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { test } from 'node:test';
import { plan } from '../src/activation.js';
import { PLAYBOOKS } from '../src/playbooks.js';

const ROOT = fileURLToPath(new URL('..', import.meta.url));

function fixture(): string {
  const dir = mkdtempSync(join(tmpdir(), 'loops-check-'));
  for (const folder of ['src', 'tests', 'docs', 'scripts', 'cloud-brain/scripts']) {
    mkdirSync(join(dir, folder), { recursive: true });
  }
  symlinkSync(join(ROOT, 'node_modules'), join(dir, 'node_modules'), 'dir');
  writeFileSync(join(dir, 'scripts', 'run.ts'), 'export const run = true;\n');
  writeFileSync(join(dir, 'cloud-brain', 'scripts', 'deploy-check.ts'), 'export const checked = true;\n');
  writeFileSync(
    join(dir, 'package.json'),
    `${JSON.stringify(
      {
        scripts: {
          run: 'node scripts/run.ts',
          'brain:deploy': 'node --import tsx cloud-brain/scripts/deploy-check.ts',
        },
      },
      null,
      2,
    )}\n`,
  );
  writeFileSync(
    join(dir, 'docs', 'INDEX.md'),
    '# Index\n\n[ACTIVATION.md](ACTIVATION.md) [TIMELINE.md](TIMELINE.md) [COMPETITION.md](COMPETITION.md)\n',
  );
  writeFileSync(
    join(dir, 'docs', 'ACTIVATION.md'),
    `# Activation\n\n${plan()
      .map((step) => `- ${step.id} (${step.failure})`)
      .join('\n')}\n`,
  );
  writeFileSync(join(dir, 'docs', 'TIMELINE.md'), `# Timeline\n\n${PLAYBOOKS.map((book) => `- ${book.code}`).join('\n')}\n`);
  writeFileSync(join(dir, 'docs', 'COMPETITION.md'), '# Competition\n');
  return dir;
}

function runLoops(cwd: string): { status: number | null; output: string } {
  const result = spawnSync(process.execPath, ['--import', 'tsx', join(ROOT, 'scripts', 'loops-check.ts')], {
    cwd,
    encoding: 'utf8',
    timeout: 60_000,
  });
  return { status: result.status, output: `${result.stdout ?? ''}${result.stderr ?? ''}` };
}

test('loops-check accepts a nested script path named by package.json', () => {
  const dir = fixture();
  try {
    const result = runLoops(dir);
    assert.equal(result.status, 0, result.output);
    assert.match(result.output, /loops OK/);
    assert.equal(
      result.output.includes('scripts/deploy-check.ts is named by package.json'),
      false,
      result.output,
    );
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('loops-check still fails loudly when a nested script path is missing', () => {
  const dir = fixture();
  try {
    writeFileSync(
      join(dir, 'package.json'),
      `${JSON.stringify(
        {
          scripts: {
            run: 'node scripts/run.ts',
            'brain:deploy': 'node --import tsx cloud-brain/scripts/deploy-check.ts',
            broken: 'node cloud-brain/scripts/missing.ts',
          },
        },
        null,
        2,
      )}\n`,
    );
    const result = runLoops(dir);
    assert.equal(result.status, 1, result.output);
    assert.match(result.output, /cloud-brain\/scripts\/missing\.ts is named by package\.json but does not exist/);
    assert.equal(result.output.includes('scripts/deploy-check.ts is named by package.json'), false, result.output);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
