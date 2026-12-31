#!/usr/bin/env node
// PURPOSE: Operator script that runs cited check for aave-keeper-base.
import { readFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';

const ROOT = process.cwd();
const failures = [];

const citedPath = join(ROOT, 'docs', 'CITED.md');
const reportPath = join(ROOT, 'docs', 'audit', 'm326-findings.md');
if (!existsSync(citedPath)) failures.push('docs/CITED.md is missing');
if (!existsSync(reportPath)) failures.push('docs/audit/m326-findings.md is missing');

const citedText = existsSync(citedPath) ? readFileSync(citedPath, 'utf8') : '';
const citedIds = new Set([...citedText.matchAll(/\|\s*(C\d+)\s*\|/g)].map((m) => m[1]));

const reportText = existsSync(reportPath) ? readFileSync(reportPath, 'utf8') : '';
const claimLines = reportText.split('\n').filter((line) => /^\d+\.\s/.test(line.trim()));

for (const line of claimLines) {
  const cites = [...line.matchAll(/\[C(\d+)\]/g)].map((m) => `C${m[1]}`);
  if (cites.length === 0) {
    failures.push(`claim has no citation: ${line.trim()}`);
    continue;
  }
  for (const id of cites) {
    if (!citedIds.has(id)) failures.push(`claim cites unknown entry ${id}: ${line.trim()}`);
  }
}

if (failures.length > 0) {
  console.error(`cited check failed: ${failures.length} problem(s)`);
  for (const f of failures) console.error(`  - ${f}`);
  process.exit(1);
}
console.log(`cited OK: ${claimLines.length} claim(s), ${citedIds.size} CITED.md entries`);
