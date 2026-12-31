// PURPOSE: Test file that checks lender chain matrix.test for aave-keeper-base.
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

interface ChainRead {
  host?: string;
  block?: number;
  address?: string;
  codeBytes?: number;
  readAtPt?: string;
  [key: string]: unknown;
}

interface FeeRead {
  chain?: string;
  status?: string;
  method?: string;
  valueBps?: number | null;
  value?: string;
  sourceUrl?: string;
  quote?: string;
  readAtPt?: string;
  note?: string;
  chainRead?: ChainRead | null;
  calls?: unknown[];
  [key: string]: unknown;
}

interface AddressConfirmation {
  method?: string;
  address?: string;
  executable?: boolean;
  sourceUrl?: string;
  quote?: string;
  readAtPt?: string;
  [key: string]: unknown;
}

interface AddressRead {
  address?: string;
  status?: string;
  confirmations?: AddressConfirmation[];
  [key: string]: unknown;
}

interface MatrixRow {
  id: string;
  kind: string;
  name?: string;
  providerId: number | null;
  chains?: string[];
  url: string;
  readAtPt: string;
  feeValue: string;
  requirement: string;
  codeRef: string;
  testRef: string;
  status: string;
  feeReads?: FeeRead[];
  addressRead?: AddressRead;
  note?: string;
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
    assert.match(result.stdout, /matrix OK: 18 provider rows, 5 chain rows, 4 chains covered, 23 PASS, 0 failed read/);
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

  it('every former gap lender has a cited fee row, a named test and no invented numeric fee', () => {
    const matrix = JSON.parse(readFileSync(MATRIX, 'utf8')) as MatrixFile;
    for (const id of [9, 10]) {
      const row = matrix.rows.find((candidate) => candidate.kind === 'provider' && candidate.providerId === id);
      assert.ok(row !== undefined, `gap lender ${id} has no row`);
      assert.match(row.feeValue, /NOT STATED|NOT A FLASH LENDER/i);
    }
    for (const id of [3, 6, 13, 14, 17, 18]) {
      const row = matrix.rows.find((candidate) => candidate.kind === 'provider' && candidate.providerId === id);
      assert.ok(row !== undefined, `fee lender ${id} has no row`);
      assert.match(row.url, /^https:\/\//);
      assert.match(row.readAtPt, /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}(?::\d{2})? PST$/);
      assert.equal(row.status, 'PASS');
      assert.doesNotMatch(row.feeValue, /\bUNKNOWN\b|not made in m355|not read in m355/i);
      assert.ok(row.codeRef.includes(' — '));
      assert.ok(row.testRef.includes(' :: '));
      assert.ok(!/\d+\s*bps/.test(row.requirement), `fee lender ${id} requirement must not carry a bps number`);
      assert.ok(Array.isArray(row.feeReads) && row.feeReads.length > 0, `fee lender ${id} needs feeReads`);
      for (const chain of row.chains ?? []) {
        const feeRead = row.feeReads?.find((entry) => entry.chain === chain);
        assert.ok(feeRead !== undefined, `fee lender ${id} has no ${chain} fee read`);
        assert.match(String(feeRead.sourceUrl), /^https:\/\//);
        assert.match(String(feeRead.readAtPt), /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}(?::\d{2})? PST$/);
        assert.ok((feeRead.quote ?? '').length >= 10, `fee lender ${id} ${chain} needs the quoted source line`);
        assert.ok((feeRead.chainRead?.codeBytes ?? 0) > 0, `fee lender ${id} ${chain} needs a confirming code read`);
        assert.match(String(feeRead.chainRead?.address), /^0x[0-9a-fA-F]{40}$/);
        assert.ok((feeRead.chainRead?.block ?? 0) > 0);
        assert.match(String(feeRead.chainRead?.readAtPt), /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}(?::\d{2})? PST$/);
      }
    }
  });

  it('a fee row that loses its source fails the drift check', () => {
    const matrix = JSON.parse(readFileSync(MATRIX, 'utf8')) as MatrixFile;
    const row = matrix.rows.find((candidate) => candidate.id === 'P03');
    const feeRead = row?.feeReads?.[0];
    assert.ok(feeRead !== undefined);
    delete feeRead.sourceUrl;
    withOverlay({ [MATRIX]: JSON.stringify(matrix, null, 2) }, (dir) => {
      const result = runCheck(dir);
      assert.equal(result.status, 1);
      assert.match(result.stderr, /P03: fee read for ethereum has no allowed https source/);
    });
  });

  it('a fee row that loses its read time fails the drift check', () => {
    const matrix = JSON.parse(readFileSync(MATRIX, 'utf8')) as MatrixFile;
    const row = matrix.rows.find((candidate) => candidate.id === 'P06');
    const feeRead = row?.feeReads?.[0];
    assert.ok(feeRead !== undefined);
    delete feeRead.readAtPt;
    withOverlay({ [MATRIX]: JSON.stringify(matrix, null, 2) }, (dir) => {
      const result = runCheck(dir);
      assert.equal(result.status, 1);
      assert.match(result.stderr, /P06: fee read for ethereum has no California read time/);
    });
  });

  it('a FAILED-READ fee turned into a guessed number fails the drift check', () => {
    const matrix = JSON.parse(readFileSync(MATRIX, 'utf8')) as MatrixFile;
    const row = matrix.rows.find((candidate) => candidate.id === 'P18');
    const feeRead = row?.feeReads?.[0];
    assert.ok(feeRead !== undefined);
    feeRead.status = 'FAILED-READ';
    feeRead.note = 'simulated failed read';
    withOverlay({ [MATRIX]: JSON.stringify(matrix, null, 2) }, (dir) => {
      const result = runCheck(dir);
      assert.equal(result.status, 1);
      assert.match(result.stderr, /P18: fee read for ethereum is FAILED-READ and carries valueBps/);
      assert.match(result.stderr, /never a guessed number/);
    });
  });

  it('a fee row with no confirming chain read fails the drift check', () => {
    const matrix = JSON.parse(readFileSync(MATRIX, 'utf8')) as MatrixFile;
    const row = matrix.rows.find((candidate) => candidate.id === 'P13');
    const feeRead = row?.feeReads?.[0];
    assert.ok(feeRead !== undefined);
    feeRead.chainRead = null;
    withOverlay({ [MATRIX]: JSON.stringify(matrix, null, 2) }, (dir) => {
      const result = runCheck(dir);
      assert.equal(result.status, 1);
      assert.match(result.stderr, /P13: fee read for ethereum: has no confirming chain read/);
    });
  });

  it('an address with no confirming Solana RPC read fails the drift check', () => {
    const matrix = JSON.parse(readFileSync(MATRIX, 'utf8')) as MatrixFile;
    const row = matrix.rows.find((candidate) => candidate.id === 'C05');
    const addressRead = row?.addressRead;
    assert.ok(addressRead?.confirmations !== undefined);
    addressRead.confirmations = addressRead.confirmations.filter((confirmation) => confirmation.method !== 'solana-rpc');
    withOverlay({ [MATRIX]: JSON.stringify(matrix, null, 2) }, (dir) => {
      const result = runCheck(dir);
      assert.equal(result.status, 1);
      assert.match(result.stderr, /C05: addressRead has no confirming Solana RPC account read/);
    });
  });

  it('an address read whose RPC address does not match fails the drift check', () => {
    const matrix = JSON.parse(readFileSync(MATRIX, 'utf8')) as MatrixFile;
    const row = matrix.rows.find((candidate) => candidate.id === 'C05');
    const rpc = row?.addressRead?.confirmations?.find((confirmation) => confirmation.method === 'solana-rpc');
    assert.ok(rpc !== undefined);
    rpc.address = 'GUESSED_PROGRAM_ADDRESS';
    withOverlay({ [MATRIX]: JSON.stringify(matrix, null, 2) }, (dir) => {
      const result = runCheck(dir);
      assert.equal(result.status, 1);
      assert.match(result.stderr, /C05: addressRead Solana RPC read address does not match/);
    });
  });
});
