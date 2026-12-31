// PURPOSE: Operator script that runs integrations status for aave-keeper-base.
/**
 * Connected-integrations status (m377).
 *
 *   npm run integrations:status
 *   npm run integrations:status -- --json
 *
 * Prints every integration in the registry with its status and exact env names
 * marked PRESENT or ABSENT. Read-only: it reads processed environment names by
 * exact name, never prints a value, never signs, sends or writes a file.
 */
import { formatPtTime } from '../src/api-routes.js';
import { INTEGRATIONS, integrationKeyReport } from '../src/integrations.js';

const json = process.argv.includes('--json');
const now = new Date();
const readAtPt = formatPtTime(now);
const rows = integrationKeyReport(process.env);

if (json) {
  console.log(JSON.stringify({ readAtPt, integrations: rows, catalog: INTEGRATIONS }, null, 2));
} else {
  console.log(`INTEGRATION STATUS (read-only) at ${readAtPt} — env names by name only, no value printed`);
  for (const row of rows) {
    const def = INTEGRATIONS.find((entry) => entry.id === row.id);
    const names = row.envNames.length === 0
      ? 'env names: none'
      : row.envNames.map((item) => `${item.name}=${item.present ? 'PRESENT' : 'ABSENT'}`).join(', ');
    console.log(`- ${row.name} [${row.status}] ${names}`);
    if (def !== undefined) {
      console.log(`    doc: ${def.docFile}; money impact: ${def.moneyImpact}`);
    }
  }
  console.log('No value was printed.');
}
