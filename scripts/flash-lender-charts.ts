#!/usr/bin/env node
// PURPOSE: Operator script that runs flash lender charts for aave-keeper-base.
/**
 * Flash-lender chart check.
 *
 *   npm run check:flash-charts
 *   npm run check:flash-charts -- --write
 *
 * Validates all 18 provider rows against the contract provider constants and
 * the canon claims, then checks the generated page in docs/FLASH-LENDER-CHARTS.md
 * against the JSON. --write regenerates the page. No network.
 */
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import {
  FLASH_LENDER_CHART_SCHEMA,
  renderFlashLenderChartsDoc,
  validateFlashLenderCharts,
  type FlashLenderChartsFile,
} from '../src/flash-lender-charts.js';

const ROOT = process.cwd();
const DATA = 'data/flash-lender-charts.json';
const DOC = 'docs/FLASH-LENDER-CHARTS.md';
const CONTRACT = 'contracts/FlashLiquidator.sol';
const CLAIMS = 'docs/canon/claims.md';

const failures: string[] = [];
const read = (file: string): string => {
  if (!existsSync(`${ROOT}/${file}`)) {
    failures.push(`${file} is missing`);
    return '';
  }
  return readFileSync(`${ROOT}/${file}`, 'utf8');
};

let file: FlashLenderChartsFile | undefined;
try {
  file = JSON.parse(read(DATA)) as FlashLenderChartsFile;
} catch (error) {
  failures.push(`${DATA} is not valid JSON: ${error instanceof Error ? error.message : String(error)}`);
}
const contract = read(CONTRACT);
const claimsText = read(CLAIMS);

const providerIds = Array.from(contract.matchAll(/uint8 (?:public|internal) constant PROVIDER_\w+ = (\d+);/g)).map((match) => Number(match[1]));
const claims = new Set<string>();
for (const line of claimsText.split('\n')) {
  const match = /^\|\s*`?([A-Z][A-Z0-9]*-\d+)`?\s*\|/.exec(line.trim());
  if (match?.[1] !== undefined) claims.add(match[1]);
}

if (file !== undefined) {
  if (file.schema !== FLASH_LENDER_CHART_SCHEMA) failures.push(`${DATA} schema must be ${FLASH_LENDER_CHART_SCHEMA}, got ${String(file.schema)}`);
  if (!Array.isArray(file.rows)) {
    failures.push(`${DATA} has no rows array`);
  } else {
    failures.push(...validateFlashLenderCharts(file.rows, { providerIds, claims }));
    const generated = renderFlashLenderChartsDoc(file);
    if (process.argv.includes('--write')) {
      writeFileSync(`${ROOT}/${DOC}`, generated);
    } else if (read(DOC) !== generated) {
      failures.push(`${DOC} disagrees with ${DATA}; run npm run check:flash-charts -- --write`);
    }
  }
}

if (failures.length > 0) {
  for (const failure of failures) console.error(`FAILED flash-lender-charts: ${failure}`);
  process.exit(1);
}
console.log(`flash-lender-charts OK: ${file?.rows.length ?? 0} provider rows, ${providerIds.length} contract provider ids, all fee/citation/combine checks pass`);
