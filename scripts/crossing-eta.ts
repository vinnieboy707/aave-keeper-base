#!/usr/bin/env node
// PURPOSE: Operator script that runs crossing eta for aave-keeper-base.
/**
 * crossing:eta — read-only linear crossing ETA calculation and report writer.
 *
 * Reads data/liquidation-scout/watch-near.json and state/watch-near/last.json,
 * writes data/discovery/crossing-eta-2026-12-20.json and
 * docs/audit/crossing-eta-2026-12-20.md. No send, no money, no key, no Supabase.
 */
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import {
  calculateCrossingEtas,
  type CrossingEtaResult,
  type CrossingEtaRow,
  type CurrentReadFile,
  type WatchNearInputRead,
} from '../src/crossing-eta.js';

const ROOT = process.cwd();
const START = 'data/liquidation-scout/watch-near.json';
const END = 'state/watch-near/last.json';
const JSON_OUT = 'data/discovery/crossing-eta-2026-12-20.json';
const DOC_OUT = 'docs/audit/crossing-eta-2026-12-20.md';

const watchNear = JSON.parse(readFileSync(join(ROOT, START), 'utf8')) as WatchNearInputRead;
const current = JSON.parse(readFileSync(join(ROOT, END), 'utf8')) as CurrentReadFile;
const result = calculateCrossingEtas(watchNear, current, { startFile: START, endFile: END });

mkdirSync(dirname(join(ROOT, JSON_OUT)), { recursive: true });
writeFileSync(join(ROOT, JSON_OUT), `${JSON.stringify(result, null, 2)}\n`);

function confidence(row: CrossingEtaRow): string {
  if (row.status === 'NOT FALLING') return 'NOT FALLING';
  if (row.status === 'ALREADY BELOW 1.00') return 'ALREADY BELOW 1.00';
  return row.lowConfidence ? `LOW CONFIDENCE (${row.lowConfidenceReasons.join(', ')})` : 'OK';
}

function top25Table(rows: readonly CrossingEtaRow[]): string {
  const lines = [
    '| Rank | Address | Health now | Fall per hour | ETA hours | ETA clock (America/Los_Angeles) | Debt USD | 5% bonus USD | Confidence |',
    '| ---: | --- | ---: | ---: | ---: | --- | ---: | ---: | --- |',
  ];
  for (const row of rows) {
    lines.push(
      `| ${row.rank} | \`${row.address}\` | \`${row.healthNow}\` | \`${row.fallPerHour ?? ''}\` | \`${row.etaHours ?? ''}\` | ${row.etaClockTimeLA ?? 'beyond Date range'} | ${row.debtUsd} | ${row.bonusUsd} | ${confidence(row)} |`,
    );
  }
  return lines.join('\n');
}

function bonusTable(rows: readonly CrossingEtaRow[]): string {
  const lines = [
    '| Address | Debt USD | 5% bonus USD | Fall per hour | ETA hours | ETA clock (America/Los_Angeles) | Rank |',
    '| --- | ---: | ---: | ---: | ---: | --- | ---: |',
  ];
  for (const row of rows) {
    lines.push(
      `| \`${row.address}\` | ${row.debtUsd} | ${row.bonusUsd} | \`${row.fallPerHour ?? ''}\` | \`${row.etaHours ?? ''}\` | ${row.etaClockTimeLA ?? 'beyond Date range'} | ${row.rank} |`,
    );
  }
  return lines.join('\n');
}

function bigTable(rows: CrossingEtaResult['bigAccounts']): string {
  const lines = [
    '| Prefix | Address | Status | Health start | Health now | Measured fall per hour | ETA hours | ETA clock (America/Los_Angeles) | Debt USD | 5% bonus USD |',
    '| --- | --- | --- | ---: | ---: | ---: | ---: | --- | ---: | ---: |',
  ];
  for (const row of rows) {
    const fall = row.status === 'NOT FALLING' ? `NOT FALLING (change ${row.healthChange ?? ''} over the window)` : (row.fallPerHour ?? 'n/a');
    lines.push(
      `| ${row.prefix} | ${row.address === null ? 'not in watch-near' : `\`${row.address}\``} | ${row.status} | ${row.healthStart === undefined ? 'n/a' : `\`${row.healthStart}\``} | ${row.healthNow === undefined ? 'n/a' : `\`${row.healthNow}\``} | ${fall} | ${row.etaHours ?? 'n/a'} | ${row.etaClockTimeLA ?? 'n/a'} | ${row.debtUsd ?? 'n/a'} | ${row.bonusUsd ?? 'n/a'} |`,
    );
  }
  return lines.join('\n');
}

const doc = `# Aave V3 Near-Line Crossing ETAs (2026-12-20)

[← docs map](../INDEX.md) | [Near-line watch](../WATCH-NEAR.md)

Read-only calculation from the two saved reads. No transaction was signed or sent, no money moved, no key was printed, and Supabase and the watchlist were not changed. All times are in \`America/Los_Angeles\` (\`PST\`, UTC-8).

**Linear extrapolation assumes the same collateral move continues.** An ETA is arithmetic from two points, not a prediction, not advice and not a send signal. A collateral price change, repay, borrow or liquidation can stop or reverse the move at any block.

## 1. Sources and Window

| Read | Block | Read time (America/Los_Angeles) | Read time (UTC) | Accounts | Source |
| --- | ---: | --- | --- | ---: | --- |
| Start | ${result.sources.start.block} | ${result.sources.start.readAt} | ${result.sources.start.readAtUtc} | ${result.sources.start.accounts} | \`${result.sources.start.file}\` |
| End | ${result.sources.end.block} | ${result.sources.end.readAtAmericaLosAngeles} | ${result.sources.end.readAt} | ${result.sources.end.accounts} | \`${result.sources.end.file}\` |

The exact window is \`${result.windowMs}\` ms = \`${result.windowMinutes}\` minutes = \`${result.windowHours}\` hours (\`36.5\` minutes rounded). Every account is joined by lower-case address at exact 18-decimal bigint health. A missing account, duplicate account or failed read stops the calculation; a failed read is never treated as zero.

## 2. Method and Low Confidence

For a falling account, health fell by \`healthStart - healthNow\` raw units. Fall per hour is \`(healthStart - healthNow) * 3,600,000 / windowMs\`. ETA hours to the exact \`1.00\` line is \`(healthNow - 1.00) * windowMs / ((healthStart - healthNow) * 3,600,000)\`. Both use bigint arithmetic at 18 decimals; no float comparison is used.

**LOW CONFIDENCE** is flagged when any of these is true:

- fall per hour is below \`${result.thresholds.lowConfidenceFallPerHour}\` (tiny fall);
- the read window is under \`${result.thresholds.lowConfidenceMinWindowMinutes}\` minutes (window too short to trust); or
- ETA is over \`${result.thresholds.lowConfidenceMaxEtaHours}\` hours, which is far beyond this \`${result.windowMinutes}\`-minute window (window too short to trust that far).

An account already at or below \`1.00\` on the second read that also fell is marked \`ALREADY BELOW 1.00\` and is not a future crossing. It stays in the falling count below but is not ranked. An ETA beyond the JavaScript Date range keeps its exact \`etaHours\` in the JSON, has \`null\` clock time fields and is marked LOW CONFIDENCE.

## 3. Counts

| Group | Count |
| --- | ---: |
| Watch-near accounts joined | ${result.counts.joined} / ${result.counts.watchNearAccounts} |
| Falling | ${result.counts.falling} |
| Not falling (flat or rose) | ${result.counts.notFalling} |
| Falling and above 1.00 (future crossing candidates) | ${result.counts.fallingAboveOne} |
| Falling and already at or below 1.00 | ${result.counts.fallingAlreadyBelowOne} |
| LOW CONFIDENCE among future crossing candidates | ${result.counts.lowConfidence} |

Bonus is the nominal \`5%\` of current debt USD, not net profit. Debt is from the end read at block \`${result.sources.end.block}\`.

## 4. Top 25 Soonest Future Crossings

${top25Table(result.top25)}

## 5. Five Biggest Bonuses Among the Top 25

${bonusTable(result.top5Bonus)}

## 6. Nearest Big Accounts by Debt

${bigTable(result.bigAccounts)}

\`0xCA6869\` is not one of the \`2,593\` accounts in \`data/liquidation-scout/watch-near.json\`; it is only in the older \`data/liquidation-scout/watchlist.json\` read at block \`26645822\`, so these two reads give it no measured fall and no ETA. \`0xBA20c11a\` rose over the window and is marked \`NOT FALLING\`. The three falling big accounts have tiny falls and very long ETAs, so all three are LOW CONFIDENCE.

## 7. Full Output

The complete joined rows, top lists and big-account rows are in [data/discovery/crossing-eta-2026-12-20.json](../../data/discovery/crossing-eta-2026-12-20.json). The calculation is \`src/crossing-eta.ts\`; the report writer is \`scripts/crossing-eta.ts\`; the guards are \`tests/crossing-eta.test.ts\`.
`;

writeFileSync(join(ROOT, DOC_OUT), doc);
console.log(
  `crossing:eta: ${result.counts.joined} joined, falling ${result.counts.falling}, not falling ${result.counts.notFalling}, low confidence ${result.counts.lowConfidence}; wrote ${JSON_OUT} and ${DOC_OUT}; end read ${result.sources.end.readAtAmericaLosAngeles}`,
);
