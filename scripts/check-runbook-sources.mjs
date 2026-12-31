#!/usr/bin/env node
// PURPOSE: Operator script that runs check runbook sources for aave-keeper-base.
/**
 * Runbook source check for docs/runbook/phone-lines-2026-12-21.md.
 *
 * Chenzo's rule: every claim carries its value, its source and the California
 * (America/Los_Angeles) read time; a failed read is reported as FAILED, never
 * as zero or empty. This gate makes that rule mechanical for the runbook's
 * tables:
 *
 *   1. Every table has a Source column and a Read time column.
 *   2. Every data row has a non-empty Source: a repo file with a line number,
 *      an https URL, a chain read naming its block, or a terminal run.
 *   3. Every data row has a non-empty Read time in California time:
 *      YYYY-MM-DD HH:MM:SS PST or PDT.
 *
 * A missing column, a short row, a blank source or a time without PST/PDT is a
 * hard failure. Reads only, writes nothing, needs no dependencies.
 */
import { existsSync, readFileSync } from 'node:fs';

const TARGET = process.argv[2] ?? 'docs/runbook/phone-lines-2026-12-21.md';
const failures = [];
const fail = (line, message) => failures.push(`${TARGET}:${line}: ${message}`);

const SOURCE_HEADER = /^source\b/i;
const TIME_HEADER = /^read time( \(america\/los_angeles\))?$/i;
const SOURCE_PATTERNS = [
  /[A-Za-z0-9_.-]+\/[A-Za-z0-9_./-]+:\d+(?:-\d+)?/, // repo file:line or file:start-end
  /https?:\/\/[^\s`]+/i, // URL
  /\bchain read\b[^|]*\bblock\s+\d+/i, // chain read with block number
  /\bterminal run\b/i, // local command evidence
];
const TIME_PATTERN = /^\d{4}-\d{2}-\d{2} \d{1,2}:\d{2}:\d{2} (PST|PDT)$/;

if (!existsSync(TARGET)) {
  console.error(`runbook source check failed: ${TARGET} is missing`);
  process.exit(1);
}

const lines = readFileSync(TARGET, 'utf8').split('\n');
const splitRow = (line) =>
  line
    .trim()
    .replace(/^\|/, '')
    .replace(/\|$/, '')
    .split(/(?<!\\)\|/)
    .map((cell) => cell.trim());

const isSeparator = (line) => {
  if (!line.trim().startsWith('|')) return false;
  const cells = splitRow(line);
  return cells.length > 0 && cells.every((cell) => /^:?-{3,}:?$/.test(cell));
};

let tableCount = 0;
let rowCount = 0;
let inFence = false;

for (let i = 0; i < lines.length; i += 1) {
  const raw = lines[i] ?? '';
  if (/^ {0,3}(```|~~~)/.test(raw)) {
    inFence = !inFence;
    continue;
  }
  if (inFence) continue;
  if (!raw.trim().startsWith('|')) continue;
  if (!isSeparator(lines[i + 1] ?? '')) continue;

  tableCount += 1;
  const headerLine = i + 1;
  const header = splitRow(raw);
  const sourceIndex = header.findIndex((cell) => SOURCE_HEADER.test(cell));
  const timeIndex = header.findIndex((cell) => TIME_HEADER.test(cell));
  if (sourceIndex === -1) fail(headerLine, 'table header has no Source column');
  if (timeIndex === -1) fail(headerLine, 'table header has no Read time (America/Los_Angeles) column');

  let j = i + 2;
  let rows = 0;
  for (; j < lines.length; j += 1) {
    const rowLine = lines[j] ?? '';
    if (!rowLine.trim().startsWith('|')) break;
    rows += 1;
    rowCount += 1;
    const cells = splitRow(rowLine);
    if (cells.length !== header.length) {
      fail(j + 1, `row has ${cells.length} cell(s), header has ${header.length}`);
      continue;
    }
    if (sourceIndex !== -1) {
      const source = (cells[sourceIndex] ?? '').replace(/`/g, '').trim();
      if (source === '') {
        fail(j + 1, 'row has no source');
      } else if (!SOURCE_PATTERNS.some((pattern) => pattern.test(source))) {
        fail(j + 1, `source "${source}" is not a repo file:line, URL, chain read with block or terminal run`);
      }
    }
    if (timeIndex !== -1) {
      const time = (cells[timeIndex] ?? '').replace(/`/g, '').trim();
      if (time === '') {
        fail(j + 1, 'row has no read time');
      } else if (!TIME_PATTERN.test(time)) {
        fail(j + 1, `read time "${time}" is not California time (YYYY-MM-DD HH:MM:SS PST or PDT)`);
      }
    }
  }
  if (rows === 0) fail(headerLine, 'table has no data rows');
  i = j - 1;
}

if (tableCount === 0) fail(1, 'no tables found; expected rows with Source and Read time columns');

if (failures.length > 0) {
  console.error(`runbook source check failed: ${failures.length} problem(s)\n`);
  for (const failure of failures) console.error(`  - ${failure}`);
  process.exit(1);
}

console.log(
  `runbook source check OK: ${tableCount} table(s), ${rowCount} row(s), every row has a source and a California read time`,
);
