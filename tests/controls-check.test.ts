// PURPOSE: Test file that checks controls check.test for aave-keeper-base.
/**
 * controls-check env corpus fixture (m253, closes M45).
 *
 * The env scan must include cloud-brain/src and cloud-brain/scripts. A fake
 * variable documented in .env.example and read only by cloud-brain/src is
 * accepted while the scan includes cloud-brain, and refused loudly when the
 * scan is narrowed back to src/ and scripts/.
 */
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { after, test } from 'node:test';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const GATE = fileURLToPath(new URL('../scripts/controls-check.mjs', import.meta.url));
const FIXTURE_ENV = 'M253_CLOUDBRAIN_ENV_FIXTURE';
const roots: string[] = [];

after(() => {
  for (const root of roots) rmSync(root, { recursive: true, force: true });
});

function fixtureTree(): string {
  const root = mkdtempSync(join(tmpdir(), 'controls-check-'));
  roots.push(root);
  for (const dir of ['src', 'scripts', 'cloud-brain/src', 'cloud-brain/scripts', 'tests', 'docs']) {
    cpSync(join(ROOT, dir), join(root, dir), { recursive: true });
  }
  for (const file of ['controls.json', 'policy.json', 'strictness.json', 'package.json', '.env.example']) {
    cpSync(join(ROOT, file), join(root, file));
  }
  writeFileSync(join(root, 'cloud-brain', 'src', 'm253-env-fixture.ts'), `export const fixture = '${FIXTURE_ENV}';\n`);
  writeFileSync(
    join(root, '.env.example'),
    `${readFileSync(join(root, '.env.example'), 'utf8')}# m253 controls env corpus fixture\n${FIXTURE_ENV}=fixture\n`,
  );
  return root;
}

test('controls-check env scan accepts an env name that only cloud-brain/src reads', () => {
  const root = fixtureTree();
  const sync = spawnSync(process.execPath, [GATE, '--write'], { cwd: root, encoding: 'utf8' });
  assert.equal(sync.status, 0, `controls --write must pass on the fixture; stderr: ${sync.stderr}`);
  const check = spawnSync(process.execPath, [GATE], { cwd: root, encoding: 'utf8' });
  assert.equal(check.status, 0, `controls check must pass with the cloud-brain scan; stderr: ${check.stderr}`);
  assert.match(check.stdout, /controls OK:/);
  assert.equal(check.stderr.includes(FIXTURE_ENV), false);
});
