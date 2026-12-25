import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, lstatSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, symlinkSync, unlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { describe, it } from 'node:test';
import { chainEntries } from '../src/chains.js';

const ROOT = process.cwd();
const SCRIPT = join(ROOT, 'scripts/matrix-check.mjs');
const MATRIX = 'data/lender-chain-matrix.json';
const DOC = 'docs/research/lender-chain-coverage-matrix-2026-12-25.md';

interface MatrixRow {
  id: string;
  kind: string;
  providerId: number | null;
  url: string;
  readAtPt: string;
  feeValue: string;
  requirement: string;
  codeRef: string;
  testRef: string;
  status: string;
}

interface MatrixFile {
  rows: MatrixRow[];
}

interface ChainConfig {
  configureUniversal: { providers: number[] };
}

type Run = { status: number | null; stdout: string; stderr: string };

function runCheck(cwd: string): Run {
  const result = spawnSync(process.execPath, [SCRIPT], { cwd, encoding: 'utf8' });
  return { status: result.status, stdout: result.stdout, stderr: result.stderr };
}

/** Make every parent directory real and symlink its entries, so one file can be replaced safely. */
function makeOverlay(relPath: string): string {
  let current = '';
  for (const part of dirname(relPath).split('/')) {
    if (part === '' || part === '.') continue;
    current = current === '' ? part : `${current}/${part}`;
    const target = join(ROOT, current);
    const overlay = join(overlayRoot, current);
    let stat;
    try {
      stat = lstatSync(overlay);
    } catch {
      // strict: a directory not created in the overlay yet is made below
      stat = undefined;
    }
    if (stat?.isSymbolicLink() === true) unlinkSync(overlay);
    if (!existsSync(overlay)) {
      mkdirSync(overlay, { recursive: true });
      for (const name of readdirSync(target)) {
        symlinkSync(join(target, name), join(overlay, name));
      }
    }
  }
  return join(overlayRoot, relPath);
}

let overlayRoot = '';

/** A temp tree of symlinks to the repository with the given files replaced. */
function withOverlay(files: Record<string, string>, run: (dir: string) => void): void {
  const dir = mkdtempSync(join(tmpdir(), 'matrix-check-'));
  overlayRoot = dir;
  try {
    for (const name of readdirSync(ROOT)) {
      if (name === '.git' || name === 'node_modules' || name === 'state') continue;
      if (files[name] !== undefined || Object.keys(files).some((rel) => rel.startsWith(`${name}/`))) continue;
      symlinkSync(join(ROOT, name), join(dir, name));
    }
    for (const [rel, content] of Object.entries(files)) {
      const target = makeOverlay(rel);
      if (existsSync(target)) unlinkSync(target);
      writeFileSync(target, content);
    }
    run(dir);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

describe('lender and chain coverage matrix', () => {
  it('the repository matrix agrees with the contract, chain configs, policy and tests', () => {
    assert.ok(chainEntries().length >= 3, 'the EVM chain entries must exist');
    const result = runCheck(ROOT);
    assert.equal(result.status, 0, result.stderr);
    assert.match(result.stdout, /matrix OK: 18 provider rows, 5 chain rows, 4 chains covered, 22 PASS, 1 failed read/);
  });

  it('a missing provider row fails the drift check by provider id', () => {
    const matrix = JSON.parse(readFileSync(MATRIX, 'utf8')) as MatrixFile;
    matrix.rows = matrix.rows.filter((row) => row.id !== 'P14');
    withOverlay({ [MATRIX]: JSON.stringify(matrix, null, 2) }, (dir) => {
      const result = runCheck(dir);
      assert.equal(result.status, 1);
      assert.match(result.stderr, /provider id 14 has no matrix row/);
    });
  });

  it('an enabled chain provider id that disagrees with the matrix fails', () => {
    const config = JSON.parse(readFileSync('config/chains/base.json', 'utf8')) as ChainConfig;
    config.configureUniversal.providers.push(9);
    withOverlay({ 'config/chains/base.json': JSON.stringify(config, null, 2) }, (dir) => {
      const result = runCheck(dir);
      assert.equal(result.status, 1);
      assert.match(result.stderr, /base: enabled provider ids in config/);
    });
  });

  it('a stale markdown table fails and names the --write command', () => {
    const doc = readFileSync(DOC, 'utf8').replace('Aave V3 Pool (flashLoanSimple)', 'Aave V3 Pool (stale name)');
    withOverlay({ [DOC]: doc }, (dir) => {
      const result = runCheck(dir);
      assert.equal(result.status, 1);
      assert.match(result.stderr, /matrix block is stale/);
      assert.match(result.stderr, /--write/);
    });
  });

  it('every m355 gap lender has a cited row, a named test and no invented numeric fee', () => {
    const matrix = JSON.parse(readFileSync(MATRIX, 'utf8')) as MatrixFile;
    for (const id of [3, 6, 9, 10, 13, 14, 17, 18]) {
      const row = matrix.rows.find((candidate) => candidate.kind === 'provider' && candidate.providerId === id);
      assert.ok(row !== undefined, `gap lender ${id} has no row`);
      assert.match(row.url, /^https:\/\//);
      assert.match(row.readAtPt, /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}(?::\d{2})? PST$/);
      assert.match(row.feeValue, /NOT STATED|NOT A FLASH LENDER/i);
      assert.ok(row.codeRef.includes(' — '));
      assert.ok(row.testRef.includes(' :: '));
      assert.ok(!/\d+\s*bps/.test(row.requirement), `gap lender ${id} requirement must not carry a bps number`);
      assert.ok(['PASS', 'FAILED-READ'].includes(row.status));
    }
  });
});
