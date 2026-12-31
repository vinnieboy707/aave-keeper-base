#!/usr/bin/env node
// PURPOSE: Operator script that runs money plan check for aave-keeper-base.
/**
 * Money plan blocker check: every blocker row in
 * docs/plan/money-plan-2026-12-23.md must name a source that resolves on disk
 * (or an https URL), a PT read time and an owner. The plan must keep the four
 * named blockers: signer key, gas money on the operator, roles and readiness
 * score out of 40.
 *
 * Usage:
 *   node scripts/money-plan-check.mjs
 *   node scripts/money-plan-check.mjs --root /path/to/copy
 */
import { existsSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';

let root = process.cwd();
const args = process.argv.slice(2);
const rootFlag = args.indexOf('--root');
if (rootFlag !== -1 && args[rootFlag + 1] !== undefined) root = resolve(args[rootFlag + 1]);
else {
  const inline = args.find((arg) => arg.startsWith('--root='));
  if (inline !== undefined) root = resolve(inline.slice('--root='.length));
}

const PLAN = 'docs/plan/money-plan-2026-12-23.md';
const HEADER = ['ID', 'Blocker', 'Exact state', 'Source', 'Read at (PT)', 'Owner', 'On shortest path'];
const PT_TIME = /2026-\d{2}-\d{2} \d{1,2}:\d{2}(?::\d{2})?(?:[–-]\d{1,2}:\d{2}(?::\d{2})?)?\s*(?:PST|PDT|PT)\b/;
const REQUIRED = [
  ['signer key', /\bsigner key\b/i],
  ['gas money on the operator', /\bgas money on the operator\b/i],
  ['roles', /\broles\b/i],
  ['readiness score out of 40', /\breadiness score out of 40\b/i],
];

const failures = [];
const fail = (message) => failures.push(message);

function cellsOf(line) {
  const trimmed = line.trim();
  if (!trimmed.startsWith('|')) return null;
  const raw = trimmed.replace(/^\|/, '').replace(/\|$/, '');
  const cells = [];
  let current = '';
  for (let index = 0; index < raw.length; index += 1) {
    const char = raw[index];
    if (char === '\\' && raw[index + 1] === '|') {
      current += '|';
      index += 1;
      continue;
    }
    if (char === '|') {
      cells.push(current.trim());
      current = '';
      continue;
    }
    current += char;
  }
  cells.push(current.trim());
  return cells;
}

function isSeparator(cells) {
  return cells !== null && cells.length === HEADER.length && cells.every((cell) => /^:?-{3,}:?$/.test(cell));
}

function checkSource(rowId, source) {
  const citations = [];
  for (const match of source.matchAll(/`([^`]+)`/g)) citations.push(match[1].trim());
  for (const match of source.matchAll(/<([^>]+)>/g)) citations.push(match[1].trim());
  if (citations.length === 0) {
    fail(`${rowId}: blocker source has no citation`);
    return;
  }
  let valid = 0;
  for (const citation of citations) {
    const token = citation.split(/\s+/)[0].replace(/[.,;)]+$/, '');
    if (token.startsWith('https://')) {
      if (!/^https:\/\/\S+$/.test(token)) fail(`${rowId}: source URL is malformed: ${token}`);
      else valid += 1;
      continue;
    }
    const path = token.replace(/:\d+(?:-\d+)?$/, '').replace(/#.*$/, '');
    if (/^(docs|data|scripts|tests|config|src|deploy|contracts)\//.test(path)) {
      if (!existsSync(join(root, path))) fail(`${rowId}: source path does not exist: ${path}`);
      else valid += 1;
    }
  }
  if (valid === 0) fail(`${rowId}: blocker source has no resolvable citation`);
}

const planPath = join(root, PLAN);
let rows = [];
if (!existsSync(planPath)) {
  fail(`${PLAN} is missing`);
} else {
  const text = readFileSync(planPath, 'utf8');
  if (text.trim() === '') fail(`${PLAN} is empty`);
  const lines = text.split('\n');
  const start = lines.findIndex((line) => /^##\s+(?:\d+\.\s+)?Blocker register\s*$/.test(line));
  if (start === -1) {
    fail('blocker register heading is missing (expected "## 3. Blocker register")');
  } else {
    const end = lines.findIndex((line, index) => index > start && /^##\s/.test(line));
    const section = lines.slice(start + 1, end === -1 ? lines.length : end);
    const headerIndex = section.findIndex((line) => {
      const cells = cellsOf(line);
      return cells !== null && cells.length === HEADER.length &&
        cells.every((cell, index) => cell.toLowerCase() === HEADER[index].toLowerCase());
    });
    if (headerIndex === -1) {
      fail(`blocker table header is missing (expected ${HEADER.join(' | ')})`);
    } else {
      for (let index = headerIndex + 1; index < section.length; index += 1) {
        const line = section[index];
        const cells = cellsOf(line);
        if (cells === null) {
          if (rows.length > 0) break;
          continue;
        }
        if (isSeparator(cells)) continue;
        if (cells.length !== HEADER.length) {
          fail(`blocker row ${rows.length + 1} has ${cells.length} cells, expected ${HEADER.length}`);
          continue;
        }
        rows.push({
          id: cells[0],
          blocker: cells[1],
          state: cells[2],
          source: cells[3],
          readAt: cells[4],
          owner: cells[5],
          path: cells[6],
        });
      }
    }
  }

  if (rows.length === 0) fail('blocker register has no rows');
  const seen = new Set();
  for (const row of rows) {
    const label = row.id === '' ? 'blocker row' : row.id;
    if (!/^B\d+$/.test(row.id)) fail(`${label}: ID must match B<number>`);
    if (seen.has(row.id)) fail(`${label}: duplicate blocker ID`);
    seen.add(row.id);
    if (row.blocker === '') fail(`${label}: blocker name is empty`);
    if (row.state === '') fail(`${label}: exact state is empty`);
    if (row.owner === '') fail(`${label}: owner is empty`);
    if (!/^(yes|no)$/.test(row.path)) fail(`${label}: on shortest path must be yes or no`);
    checkSource(label, row.source);
    if (!PT_TIME.test(row.readAt)) fail(`${label}: blocker has no PT read time (expected e.g. 2026-12-23 16:34:22 PST)`);
  }
  for (const [name, pattern] of REQUIRED) {
    if (!rows.some((row) => pattern.test(row.blocker))) fail(`missing required blocker row: ${name}`);
  }
}

if (failures.length > 0) {
  console.error(`money-plan-check: FAIL (${failures.length} problem(s))`);
  for (const failure of failures) console.error(`- ${failure}`);
  process.exit(1);
}
console.log(`money-plan-check: PASS (${rows.length} blockers, sources resolve, PT read times present)`);
