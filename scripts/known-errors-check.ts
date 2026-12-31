// PURPOSE: Operator script that runs known errors check for aave-keeper-base.
/**
 * Known-error ledger check (m339).
 *
 *   npm run check:known-errors
 *   tsx scripts/known-errors-check.ts --root <scratch copy>
 *
 * The ledger is docs/KNOWN-ERRORS.md: one row per past fault in
 * docs/TEST-RED-PROOFS.md, with the fault, its fix commit and the guarding
 * test. This check fails when:
 *   1. a ledger row names a test file or test title that does not exist in the
 *      repo (an orphan row);
 *   2. a past fault row in docs/TEST-RED-PROOFS.md has no ledger row (a new
 *      fault fixed with no ledger row);
 *   3. a ledger row points at a TEST-RED-PROOFS row that does not exist.
 *
 * Prints the row count and every orphan. Exit 1 on any failure.
 */
import { existsSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';

export interface KnownErrorRow {
  id: string;
  fault: string;
  fixCommit: string;
  testFile: string;
  testName: string;
  source: string;
}

function cellsOf(line: string): string[] | undefined {
  const trimmed = line.trim();
  if (!trimmed.startsWith('|')) return undefined;
  return trimmed
    .replace(/^\|/, '')
    .replace(/\|$/, '')
    .split('|')
    .map((cell) => cell.trim());
}

/** Data rows of a markdown table (header and separator excluded). */
export function tableRows(text: string): string[][] {
  const rows: string[][] = [];
  let sawHeader = false;
  for (const line of text.split('\n')) {
    const cells = cellsOf(line);
    if (cells === undefined) continue;
    if (cells.every((cell) => /^:?-{2,}:?$/.test(cell))) continue;
    if (!sawHeader) {
      sawHeader = true;
      continue;
    }
    rows.push(cells);
  }
  return rows;
}

/** Past fault rows in docs/TEST-RED-PROOFS.md. */
export function proofRows(text: string): string[][] {
  return tableRows(text);
}

/** Parses the ledger table: | ID | Fault | Fix commit | Guarding test | Source |. */
export function parseLedger(text: string): KnownErrorRow[] {
  const rows: KnownErrorRow[] = [];
  for (const cells of tableRows(text)) {
    if (cells.length < 5) continue;
    const id = cells[0] ?? '';
    if (!/^KE-\d+$/.test(id)) continue;
    const test = cells[3] ?? '';
    const split = test.indexOf('::');
    const testFile = split === -1 ? test.trim() : test.slice(0, split).trim();
    const testName = split === -1 ? '' : test.slice(split + 2).trim();
    rows.push({
      id,
      fault: cells[1] ?? '',
      fixCommit: cells[2] ?? '',
      testFile: testFile.replace(/^`|`$/g, ''),
      testName: testName.replace(/^`|`$/g, ''),
      source: cells[4] ?? '',
    });
  }
  return rows;
}

/** True when the test title is in the source, allowing for a backslash-escaped quote. */
export function hasTestTitle(source: string, title: string): boolean {
  return source.includes(title) || source.includes(title.replace(/'/g, "\\'"));
}

export interface ValidationInput {
  rows: readonly KnownErrorRow[];
  proofRowCount: number;
  readFile: (rel: string) => string | undefined;
}

/** Returns every problem: orphan rows and uncovered proof rows. */
export function validateKnownErrors(input: ValidationInput): { problems: string[]; orphans: string[] } {
  const problems: string[] = [];
  const orphans: string[] = [];
  const ids = new Set<string>();
  const sources = new Set<string>();
  for (const row of input.rows) {
    const fail = (message: string): void => {
      problems.push(`${row.id}: ${message}`);
      orphans.push(`${row.id}: ${message}`);
    };
    if (ids.has(row.id)) problems.push(`${row.id}: duplicate id`);
    ids.add(row.id);
    if (row.fault.trim() === '') fail('missing fault');
    if (row.fixCommit.trim() === '') fail('missing fix commit');
    if (row.source.trim() === '') fail('missing source');
    if (row.testFile === '' || row.testName === '') {
      fail('guarding test must read "tests/<file>.test.ts :: <test name>"');
    } else {
      const text = input.readFile(row.testFile);
      if (text === undefined) {
        fail(`guarding test file ${row.testFile} does not exist`);
      } else if (!hasTestTitle(text, row.testName)) {
        fail(`guarding test "${row.testName}" not found in ${row.testFile}`);
      }
    }
    const match = /TEST-RED-PROOFS row (\d+)/.exec(row.source);
    if (match !== null) {
      const number = Number(match[1]);
      if (!Number.isInteger(number) || number < 1 || number > input.proofRowCount) {
        problems.push(`${row.id}: source ${row.source} is outside docs/TEST-RED-PROOFS.md (${input.proofRowCount} rows)`);
      } else {
        sources.add(String(number));
      }
    } else {
      problems.push(`${row.id}: source must name "TEST-RED-PROOFS row <n>", got "${row.source}"`);
    }
  }
  for (let number = 1; number <= input.proofRowCount; number += 1) {
    if (!sources.has(String(number))) {
      problems.push(
        `TEST-RED-PROOFS row ${number} is a fixed fault with no ledger row in docs/KNOWN-ERRORS.md (new fault with no ledger row)`,
      );
    }
  }
  return { problems, orphans };
}

function main(): void {
  const index = process.argv.indexOf('--root');
  const root = index === -1 ? process.cwd() : resolve(process.argv[index + 1] ?? '');
  const ledgerPath = join(root, 'docs/KNOWN-ERRORS.md');
  const proofsPath = join(root, 'docs/TEST-RED-PROOFS.md');
  if (!existsSync(ledgerPath)) {
    console.error('known-errors FAILED: docs/KNOWN-ERRORS.md is missing');
    process.exit(1);
  }
  if (!existsSync(proofsPath)) {
    console.error('known-errors FAILED: docs/TEST-RED-PROOFS.md is missing');
    process.exit(1);
  }
  const rows = parseLedger(readFileSync(ledgerPath, 'utf8'));
  const proofs = proofRows(readFileSync(proofsPath, 'utf8'));
  if (rows.length === 0) {
    console.error('known-errors FAILED: docs/KNOWN-ERRORS.md holds no rows, so it proves nothing');
    process.exit(1);
  }
  const result = validateKnownErrors({
    rows,
    proofRowCount: proofs.length,
    readFile: (rel) => {
      const full = join(root, rel);
      return existsSync(full) ? readFileSync(full, 'utf8') : undefined;
    },
  });
  if (result.problems.length > 0) {
    console.error(`known-errors FAILED: ${result.problems.length} problem(s), ${result.orphans.length} orphan row(s)`);
    for (const problem of result.problems) console.error(`  - ${problem}`);
    console.error(`ledger rows: ${rows.length}, TEST-RED-PROOFS rows: ${proofs.length}`);
    process.exit(1);
  }
  console.log(
    `known-errors OK: ${rows.length} ledger row(s), ${proofs.length} past fault row(s) covered, 0 orphan(s)`,
  );
}

if (process.argv[1]?.endsWith('known-errors-check.ts')) main();
