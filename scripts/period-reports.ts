#!/usr/bin/env tsx
// PURPOSE: Operator script that runs period reports for aave-keeper-base.
/**
 * Quarterly audit and yearly close (m369). Both fail closed when an inner report
 * is missing and write the report path named in config/ops-schedule.json.
 * Nothing here signs, sends, moves money or prints a key.
 */
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { writeHeartbeat } from '../src/self-maintain.js';

const root = resolve(process.cwd());
const mode = process.argv[2] ?? '';
const now = Date.now();
const pt = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Los_Angeles', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(now));
const [yearStr, monthStr] = pt.split('-');
const year = Number(yearStr);
const month = Number(monthStr);

function checkFiles(paths: string[]): string[] {
  return paths.filter((rel) => !existsSync(join(root, rel)));
}

if (mode === 'quarterly') {
  const quarter = Math.floor((month - 1) / 3);
  const q = quarter === 0 ? 4 : quarter;
  const qYear = quarter === 0 ? year - 1 : year;
  const weeks: string[] = [];
  for (let i = 1; i <= 13; i += 1) weeks.push(`reports/weekly/${qYear}-week-${String(i + (q - 1) * 13).padStart(2, '0')}.md`);
  const months = [1, 2, 3].map((offset) => {
    const m = (q - 1) * 3 + offset;
    return `reports/monthly-audit-${qYear}-${String(m).padStart(2, '0')}.md`;
  });
  const missing = checkFiles([...weeks, ...months]);
  const rel = `reports/quarterly/${qYear}-q${q}.md`;
  const body = `# Quarterly Audit Report for ${qYear} Quarter ${q}\n\nGenerated ${pt} PT.\n\n## Reports Checked in This Quarter\n\n- Weekly archives expected: 13.\n- Monthly audits expected: 3.\n- Missing reports: ${missing.length === 0 ? 'none' : missing.join(', ')}.\n\n## Result and Reason for Chenzo\n\n${missing.length === 0 ? 'PASS: all 13 weekly archives and 3 monthly audits exist.' : 'FAILED: the quarter is incomplete; missing reports are named above and no missing report was invented.'}\n`;
  mkdirSync(join(root, 'reports/quarterly'), { recursive: true });
  writeFileSync(join(root, rel), body, 'utf8');
  writeHeartbeat(root, { jobId: 'quarterly:audit', at: now, status: missing.length === 0 ? 'OK' : 'FAILED', exitCode: missing.length === 0 ? 0 : 1, output: rel });
  console.log(`quarterly audit written: ${rel}; missing ${missing.length}`);
  process.exit(missing.length === 0 ? 0 : 1);
}

if (mode === 'yearly') {
  const closeYear = year - 1;
  const quarters = [1, 2, 3, 4].map((q) => `reports/quarterly/${closeYear}-q${q}.md`);
  const missing = checkFiles(quarters);
  const rel = `reports/yearly/${closeYear}-close.md`;
  const body = `# Yearly Close Report for ${closeYear}\n\nGenerated ${pt} PT.\n\n## Reports Checked in This Year\n\n- Quarterly audits expected: 4.\n- Missing quarterly audits: ${missing.length === 0 ? 'none' : missing.join(', ')}.\n\n## Result and Reason for Chenzo\n\n${missing.length === 0 ? 'PASS: all four quarterly audits exist for the close.' : 'FAILED: the yearly close is incomplete; missing quarterly audits are named above.'}\n`;
  mkdirSync(join(root, 'reports/yearly'), { recursive: true });
  writeFileSync(join(root, rel), body, 'utf8');
  writeHeartbeat(root, { jobId: 'yearly:close', at: now, status: missing.length === 0 ? 'OK' : 'FAILED', exitCode: missing.length === 0 ? 0 : 1, output: rel });
  console.log(`yearly close written: ${rel}; missing ${missing.length}`);
  process.exit(missing.length === 0 ? 0 : 1);
}

console.error('usage: tsx scripts/period-reports.ts quarterly|yearly');
process.exit(2);
