#!/usr/bin/env node
// PURPOSE: Operator script that runs check error ladders for aave-keeper-base.
/**
 * Error and ladder gate.
 *
 *   npm run check:error-ladders
 *   node scripts/check-error-ladders.mjs [records-file]
 *
 * Fails when:
 *   1. an error row is dropped: an error has no ladder record or is marked dropped;
 *   2. a closed error has no lesson in shared_lessons or no known_issues row;
 *   3. a ladder rung is skipped, or a ladder does not start at info or end at
 *      solomon_review, or a lesson does not end in shared_lessons and known_issues;
 *   4. a lesson has no source or its read time is not California time (PST/PDT);
 *   5. the shared vocabulary is duplicated or broken;
 *   6. a source or script writes errors only to its own error file, or a file
 *      other than the one error writer posts directly to the error table.
 *
 * Reads only: no key, no network, no write. Records file is the positional
 * argument, ERROR_LADDER_RECORDS, or data/error-ladder-records.json.
 */
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import {
  LADDER_END_TABLES,
  LADDER_NAMES,
  LADDER_VOCABULARY,
  validateLadderVocabulary,
  validateRecordDocument,
} from '../src/ladders.mjs';

const ROOT = process.cwd();
const arg = process.argv[2];
const envPath = typeof process.env.ERROR_LADDER_RECORDS === 'string' ? process.env.ERROR_LADDER_RECORDS.trim() : '';
const recordsPath = arg !== undefined && arg !== '' ? resolve(arg) : envPath !== '' ? resolve(envPath) : join(ROOT, 'data', 'error-ladder-records.json');

const failures = [];
const fail = (message) => failures.push(message);

for (const problem of validateLadderVocabulary()) fail(`vocabulary: ${problem}`);
for (const name of LADDER_NAMES) {
  if (!LADDER_VOCABULARY[name]) fail(`vocabulary: missing ladder ${name}`);
}
if (LADDER_END_TABLES.join(',') !== 'shared_lessons,known_issues') {
  fail(`vocabulary: every ladder must end in shared_lessons and known_issues, got ${LADDER_END_TABLES.join(', ')}`);
}

if (!existsSync(recordsPath)) {
  fail(`${recordsPath} is missing: no ladder records to check`);
} else {
  let doc;
  try {
    doc = JSON.parse(readFileSync(recordsPath, 'utf8'));
  } catch (error) {
    fail(`${recordsPath} is not JSON: ${error instanceof Error ? error.message : String(error)}`);
  }
  if (doc !== undefined) {
    for (const problem of validateRecordDocument(doc)) fail(problem);
  }
}

// One error path: no local-only error file writer and one direct table writer.
const ERROR_LOG_WRITER = 'src/error-log.mjs';
function sourceFiles() {
  const files = [];
  for (const dir of ['src', 'scripts', 'deploy/relay']) {
    const full = join(ROOT, dir);
    if (!existsSync(full)) continue;
    for (const name of readdirSync(full)) {
      if (!/\.(mjs|js|ts)$/.test(name)) continue;
      if (name.endsWith('.d.mts')) continue;
      files.push(`${dir}/${name}`);
    }
  }
  return files;
}

const LOCAL_ERROR_FILE_WRITE = /(?:appendFileSync|writeFileSync|writeFile|appendFile|createWriteStream)\s*\(\s*[`'"][^`'"]*(?:error|errors)\.log/;
for (const file of sourceFiles()) {
  const text = readFileSync(join(ROOT, file), 'utf8');
  if (LOCAL_ERROR_FILE_WRITE.test(text)) {
    fail(`${file}: writes errors only to its own error file; use src/error-log.mjs (public.error_log, fallback cell_log)`);
  }
  if (file !== ERROR_LOG_WRITER && /rest\/v1\/error_log/.test(text)) {
    fail(`${file}: posts directly to error_log; ${ERROR_LOG_WRITER} is the one error writer`);
  }
}

if (!existsSync(join(ROOT, ERROR_LOG_WRITER))) {
  fail(`${ERROR_LOG_WRITER} is missing: there is no one error writer`);
} else {
  const writer = readFileSync(join(ROOT, ERROR_LOG_WRITER), 'utf8');
  for (const token of ['error_log', 'cell_log', 'writeError', 'readErrorsSince']) {
    if (!writer.includes(token)) fail(`${ERROR_LOG_WRITER} does not name ${token}`);
  }
}

if (failures.length > 0) {
  console.error(`error ladders check failed: ${failures.length} problem(s)\n`);
  for (const failure of failures) console.error(`  - ${failure}`);
  process.exit(1);
}

const parsed = JSON.parse(readFileSync(recordsPath, 'utf8'));
const counts = {
  errors: Array.isArray(parsed.errors) ? parsed.errors.length : 0,
  records: Array.isArray(parsed.records) ? parsed.records.length : 0,
  lessons: Array.isArray(parsed.lessons) ? parsed.lessons.length : 0,
  known_issues: Array.isArray(parsed.known_issues) ? parsed.known_issues.length : 0,
};
console.log(
  `error ladders OK: ${LADDER_NAMES.length} ladders (${LADDER_NAMES.join(', ')}) all info -> solomon_review, ` +
    `each ends in ${LADDER_END_TABLES.join(' and ')}; records ${recordsPath}: ` +
    `${counts.errors} error(s), ${counts.records} record(s), ${counts.lessons} lesson(s), ${counts.known_issues} known_issue(s); ` +
    'no dropped error row, no missing lesson for a closed error, no skipped rung, one error writer',
);
