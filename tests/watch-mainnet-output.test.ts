// PURPOSE: Test file that checks watch mainnet output.test for aave-keeper-base.
/**
 * Mainnet watch output drift guard.
 *
 * One canonical file, `jobs/watch-mainnet/last.json`, is the single source of
 * the watch output. Every reader resolves that path through `src/watch-output.mjs`.
 * A second copy in a clone, a copy in docs, a JSON paste in a proof doc, or a
 * block older than the newest report of it makes this suite fail.
 */
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { test } from 'node:test';
import {
  WATCH_OUTPUT_PATH,
  WATCH_OUTPUT_SCHEMA,
  isWatchOutputObject,
  readWatchOutput,
  resolveWatchOutputPath,
  watchOutputBlock,
  writeWatchOutput,
} from '../src/watch-output.mjs';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
/** The gap monitor keeps its own state at jobs/gap-watch/last.json; it is not watch-mainnet output. */
const GAP_WATCH_OUTPUT_PATH = 'jobs/gap-watch/last.json';
/** The rate budget keeps its own record at jobs/rate-budget/last.json; it is not watch-mainnet output. */
const RATE_BUDGET_OUTPUT_PATH = 'jobs/rate-budget/last.json';
const SKIP_DIRS = new Set([
  '.git',
  'node_modules',
  'dist',
  '.tools',
  'contracts/build',
  'contracts/out',
  'contracts/cache',
  'state',
  'logs',
  'out',
]);

function walk(root: string, dir = ''): string[] {
  const fullDir = dir === '' ? root : join(root, dir);
  const out: string[] = [];
  for (const entry of readdirSync(fullDir, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name))) {
    const rel = dir === '' ? entry.name : `${dir}/${entry.name}`;
    if (entry.isDirectory()) {
      if (SKIP_DIRS.has(rel) || SKIP_DIRS.has(entry.name)) continue;
      out.push(...walk(root, rel));
    } else if (entry.isFile()) {
      out.push(rel);
    }
  }
  return out;
}

function looksLikePastedWatchOutput(value: unknown): boolean {
  if (isWatchOutputObject(value)) return true;
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return false;
  const accounts = (value as { accounts?: unknown }).accounts;
  if (!Array.isArray(accounts)) return false;
  return accounts.some((row) => {
    if (typeof row !== 'object' || row === null || Array.isArray(row)) return false;
    const record = row as Record<string, unknown>;
    return (
      typeof record.address === 'string' &&
      'healthFactor' in record &&
      'totalDebtUsd' in record &&
      'liquidationThresholdBps' in record
    );
  });
}

function lineAt(text: string, offset: number): number {
  return text.slice(0, offset).split('\n').length;
}

function duplicateWatchOutputOffenders(root: string): string[] {
  const offenders: string[] = [];
  for (const rel of walk(root)) {
    if (rel === WATCH_OUTPUT_PATH || rel === GAP_WATCH_OUTPUT_PATH || rel === RATE_BUDGET_OUTPUT_PATH) continue;
    const base = rel.split('/').pop() ?? '';
    if (
      base === 'last.json' ||
      /(^|\/)watch-mainnet\/.+\.(json|md|txt)$/.test(rel) ||
      /watch-mainnet.*\.json$/i.test(base)
    ) {
      offenders.push(`${rel}: second watch output path, canonical is ${WATCH_OUTPUT_PATH}`);
      continue;
    }
    if (!rel.endsWith('.json')) continue;
    let text: string;
    try {
      text = readFileSync(join(root, rel), 'utf8');
    } catch {
      // strict: an unreadable file cannot be a readable JSON watch output
      continue;
    }
    let parsed: unknown;
    try {
      parsed = JSON.parse(text);
    } catch {
      // strict: invalid JSON cannot be a JSON watch output; the path rule above still runs
      continue;
    }
    if (isWatchOutputObject(parsed)) {
      offenders.push(`${rel}: duplicate watch output JSON, canonical is ${WATCH_OUTPUT_PATH}`);
    }
  }
  return offenders;
}

function pastedWatchOutputOffenders(root: string): string[] {
  const offenders: string[] = [];
  for (const rel of walk(root)) {
    if (!rel.startsWith('docs/') || !rel.endsWith('.md')) continue;
    const text = readFileSync(join(root, rel), 'utf8');
    const fence = /```[^\n]*\n([\s\S]*?)```/g;
    let match = fence.exec(text);
    while (match !== null) {
      const content = (match[1] ?? '').trim();
      if (content !== '') {
        let parsed: unknown;
        let parsedOk = false;
        try {
          parsed = JSON.parse(content);
          parsedOk = true;
        } catch {
          // strict: a fenced block that is not pure JSON is checked for quoted watch keys below
        }
        if (parsedOk && looksLikePastedWatchOutput(parsed)) {
          offenders.push(`${rel}:${lineAt(text, match.index)}: watch output JSON pasted in a fenced block`);
        }
      }
      match = fence.exec(text);
    }
    text.split('\n').forEach((line, index) => {
      if (/"(?:zeroDebtAddresses|schema)"\s*:\s*(?:\[|"watch-mainnet\/)/.test(line)) {
        offenders.push(`${rel}:${index + 1}: watch output JSON key pasted in docs`);
      }
    });
  }
  return offenders;
}

function newestWatchReport(root: string): { block: number; file: string; line: number } {
  let newest = { block: 0, file: '', line: 0 };
  for (const rel of walk(root)) {
    // Audit records quote past failure text, including Base blocks from older
    // cross-chain failures; they are history, not a fresh mainnet watch report.
    if (!rel.startsWith('docs/') || rel.startsWith('docs/audit/') || !rel.endsWith('.md')) continue;
    const lines = readFileSync(join(root, rel), 'utf8').split('\n');
    lines.forEach((line, index) => {
      if (!/watch/i.test(line)) return;
      if (/watch-near|watch:near|near-line/i.test(line)) return;
      if (!/(?:jobs\/watch-mainnet\/last\.json|watch output|watch is healthy|(?:the )?watch checked|\b95-account watch(?:list)?\b|watch file)/i.test(line)) {
        return;
      }
      // A failure message that quotes a gap or an assertion is evidence about the
      // test, not a watch report. Its other-chain block (for example a Base block
      // in an inventory row) must not make the mainnet output look stale.
      if (/npm (?:run )?(?:test|verify)|AssertionError|is older than the newest report/i.test(line)) return;      const candidates: string[] = [];
      const otherChain = /\b(?:Base|Arbitrum|Solana|Optimism|Polygon)\b/i.test(line);
      if (!otherChain) {
        for (const cell of line.split('|')) {
          const trimmed = cell.trim();
          if (/^\d{1,3}(?:,\d{3}){2}$/.test(trimmed) || /^\d{8,9}$/.test(trimmed)) candidates.push(trimmed);
        }
      }
      const plain = line.replace(/[`*]/g, '');
      for (const match of plain.matchAll(/\bblock\s+(\d{1,3}(?:,\d{3}){2,}|\d{8,9})\b/gi)) {
        const before = plain.slice(Math.max(0, (match.index ?? 0) - 24), match.index ?? 0);
        if (/\b(?:Base|Arbitrum|Solana|Optimism|Polygon)\b[^.]{0,8}$/i.test(before)) continue;
        if (match[1] !== undefined) candidates.push(match[1]);      }
      for (const token of candidates) {
        const value = Number(token.replace(/,/g, ''));
        if (Number.isSafeInteger(value) && value > newest.block) {
          newest = { block: value, file: rel, line: index + 1 };
        }
      }
    });
  }
  return newest;
}

test('the watch output path resolves to jobs/watch-mainnet/last.json for the writer and every reader', () => {
  assert.equal(WATCH_OUTPUT_PATH, 'jobs/watch-mainnet/last.json');
  assert.equal(resolveWatchOutputPath('/clone'), join('/clone', 'jobs', 'watch-mainnet', 'last.json'));

  const script = readFileSync(join(ROOT, 'scripts/liquidation-watch.mjs'), 'utf8');
  assert.match(script, /from '\.\.\/src\/watch-output\.mjs'/, 'the watch script must use the canonical path module');
  assert.match(script, /writeWatchOutput\(/, 'the watch script must write through writeWatchOutput');
  assert.match(script, /WATCH_OUTPUT_PATH/, 'the watch script must name the one canonical path');

  const hardcoded: string[] = [];
  for (const rel of ['src', 'scripts'].flatMap((dir) => walk(ROOT, dir))) {
    if (rel === 'src/watch-output.mjs' || !/\.(?:ts|mjs)$/.test(rel)) continue;
    const lines = readFileSync(join(ROOT, rel), 'utf8').split('\n');
    lines.forEach((line, index) => {
      if (/^\s*(?:\*|\/\/)/.test(line)) return;
      const hit = /['"`]([^'"`\n]*watch-mainnet\/[^'"`\n]*\.json)['"`]/.exec(line);
      if (hit !== null) hardcoded.push(`${rel}:${index + 1}: hardcodes ${hit[1] ?? 'a watch path'}`);
    });
  }
  assert.deepEqual(hardcoded, [], 'every reader and writer must resolve the path through src/watch-output.mjs');

  const scratch = mkdtempSync(join(tmpdir(), 'watch-output-test-'));
  try {
    const sample = {
      schema: WATCH_OUTPUT_SCHEMA,
      block: '26666000',
      readAt: '2026-12-19T17:00:00.000Z',
      counts: { checked: 1, read: 1, failed: 0, withDebt: 1, zeroDebt: 0, hot: 1, belowOne: 0 },
      accounts: [],
      zeroDebtAddresses: [],
    };
    const written = writeWatchOutput(sample, scratch);
    assert.equal(written, resolveWatchOutputPath(scratch), 'the writer must use the canonical path');
    assert.deepEqual(readWatchOutput(scratch), sample, 'the reader must read the same canonical path');
    assert.equal(watchOutputBlock(sample), 26666000);
  } finally {
    rmSync(scratch, { recursive: true, force: true });
  }
});

test('no second watch output file exists in the clone or docs', () => {
  assert.deepEqual(
    duplicateWatchOutputOffenders(ROOT),
    [],
    `a second watch output file is refused; the only allowed path is ${WATCH_OUTPUT_PATH}`,
  );
});

test('no watch output JSON is pasted into a proof doc', () => {
  assert.deepEqual(
    pastedWatchOutputOffenders(ROOT),
    [],
    'a pasted watch output in docs is refused; cite the canonical path instead',
  );
});

test('the watch output block is not older than the newest report of it', () => {
  const output = readWatchOutput(ROOT);
  const block = watchOutputBlock(output);
  const newest = newestWatchReport(ROOT);
  assert.ok(newest.block > 0, 'at least one watch report with a block must exist under docs/');
  assert.ok(
    block >= newest.block,
    `${WATCH_OUTPUT_PATH} block ${block} is older than the newest report block ${newest.block} at ${newest.file}:${newest.line}`,
  );
});

test('runtime watch state under state/ is not mistaken for a second clone watch output', () => {
  const scratch = mkdtempSync(join(tmpdir(), 'watch-output-runtime-'));
  try {
    mkdirSync(join(scratch, 'state', 'watch-near'), { recursive: true });
    writeFileSync(join(scratch, 'state', 'watch-near', 'last.json'), '{"schema":"watch-near/v1"}\n');
    assert.deepEqual(duplicateWatchOutputOffenders(scratch), []);
  } finally {
    rmSync(scratch, { recursive: true, force: true });
  }
});

test('a Base block in a watch report line is not compared with the mainnet watch output', () => {
  const scratch = mkdtempSync(join(tmpdir(), 'watch-output-base-block-'));
  try {
    mkdirSync(join(scratch, 'docs'), { recursive: true });
    writeFileSync(
      join(scratch, 'docs', 'report.md'),
      '95-account watch at mainnet block 26,671,924 and Base block 72,916,800\n',
    );
    assert.deepEqual(newestWatchReport(scratch), { block: 26671924, file: 'docs/report.md', line: 1 });
  } finally {
    rmSync(scratch, { recursive: true, force: true });
  }
});

test('a near-line watch block is not compared with the mainnet watch output', () => {
  const scratch = mkdtempSync(join(tmpdir(), 'watch-output-near-line-'));
  try {
    mkdirSync(join(scratch, 'docs'), { recursive: true });
    writeFileSync(
      join(scratch, 'docs', 'report.md'),
      '| End | 26675253 | state/watch-near/last.json |\n',
    );
    assert.deepEqual(newestWatchReport(scratch), { block: 0, file: '', line: 0 });
  } finally {
    rmSync(scratch, { recursive: true, force: true });
  }
});
