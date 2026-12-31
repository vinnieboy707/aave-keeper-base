// PURPOSE: Operator script that runs integrity for aave-keeper-base.
/**
 * The integrity command: one mechanism, one table, one exit code.
 *
 *   npm run integrity                 build the map in memory, run all four checks, write nothing
 *   npm run integrity -- --write      regenerate data/api-map.json and docs/MAP.md first
 *   npm run integrity -- --write-ledger
 *                                     record today's dead exports and untested names (refused while a
 *                                     contradiction is open: a contradiction is a defect, not debt)
 *   npm run integrity -- --json       the machine-readable result instead of the table
 *
 * Exit 0 only when: no contradiction, no drift (seal and config), the live catalog leg is not a
 * failure, and no new dead export or untested function appeared. The live catalog prints `not run`
 * when no DATABASE_URL is set; that is visible in the table and is never counted as green.
 */
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import {
  LEDGER_FILE,
  MAP_FILE,
  PAGE_FILE,
  type IntegrityResult,
  type Problem,
  readLedger,
  run,
} from '../src/integrity.js';

const args = new Set(process.argv.slice(2));
const write = args.has('--write');
const writeLedger = args.has('--write-ledger');
const json = args.has('--json');

const put = (file: string, text: string): void => {
  const dir = dirname(file);
  if (!existsSync(dir)) mkdirSync(dir, { recursive: true });
  writeFileSync(file, text);
};

// `--write` regenerates both artefacts inside the run, so the staleness rule is then satisfied by
// construction and the rest of the checks judge the tree that was just written.
let result: IntegrityResult = await run({ write });
const stale: Problem[] = [];

if (writeLedger) {
  // The ledger is bootstrapped from the rules, never from the ledger itself: a contradiction is a defect
  // and is refused here, while a dead export or an untested function is debt that may be recorded.
  const fresh = await run({ write, ledger: false });
  if (fresh.contradictions.length > 0) {
    console.error(`refusing to write the ledger: ${fresh.contradictions.length} contradiction(s) are open. A contradiction is a defect; fix it.`);
    for (const problem of fresh.contradictions) console.error(`- [${problem.rule}] ${problem.where}: ${problem.message}`);
    process.exit(1);
  }
  const before = readLedger();
  put(LEDGER_FILE, `${JSON.stringify({
    what: 'Names the check knew about when the mechanism was added. A dead export or an untested function listed here is declared debt, not a pass. A name that is fixed must be removed by hand; a name that is not here fails npm run integrity.',
    contradictions: before.contradictions,
    deadExports: fresh.deadExports.map((problem) => problem.name ?? problem.where).sort(),
    untested: fresh.untested.map((entry) => `${entry.module}#${entry.name}`).sort(),
  }, null, 2)}\n`);
  // The ledger is now on disk, so the judgement of this run is the judgement of the tree it records.
  result = await run({ write });
  console.log(`wrote ${LEDGER_FILE}: ${fresh.deadExports.length} dead export(s), ${fresh.untested.length} untested function(s)`);
}

if (json) {
  console.log(JSON.stringify({
    modules: result.modules,
    functions: result.functions,
    calls: result.calls,
    contradictions: result.contradictions,
    deadExports: result.deadExports.length,
    drift: result.drift,
    stale,
    untested: result.untested.length,
    live: result.live,
  }, null, 2));
} else {
  const row = (label: string, value: string | number): string => `| ${label} | ${value} |`;
  console.log('');
  console.log('| measure | value |');
  console.log('| --- | --- |');
  console.log(row('modules', result.modules));
  console.log(row('functions', result.functions));
  console.log(row('calls mapped', result.calls));
  console.log(row('contradictions', result.contradictions.length));
  console.log(row('dead exports', result.deadExports.length));
  console.log(row('drift', result.drift.length + stale.length));
  console.log(row('untested', result.untested.length));
  console.log(row('live catalog', result.live.status === 'not run' ? `not run (${result.live.why ?? 'no reason given'})` : result.live.status));
  console.log(row('map', existsSync(MAP_FILE) ? MAP_FILE : 'missing'));
  console.log(row('page', existsSync(PAGE_FILE) ? PAGE_FILE : 'missing'));
  console.log('');
}

const failures: Problem[] = [...result.contradictions, ...result.drift, ...stale, ...result.live.problems];
if (failures.length > 0) {
  console.error(`${failures.length} integrity failure(s):`);
  for (const problem of failures) console.error(`- [${problem.rule}] ${problem.where}: ${problem.message}`);
}
if (result.deadExports.length > 0 && !json) {
  console.log(`${result.deadExports.length} dead export(s) recorded in ${LEDGER_FILE}; a new one fails this check.`);
}
if (result.untested.length > 0 && !json) {
  console.log(`${result.untested.length} function(s) with no test call recorded in ${LEDGER_FILE}; a new one fails this check.`);
}

process.exitCode = failures.length > 0 ? 1 : 0;
