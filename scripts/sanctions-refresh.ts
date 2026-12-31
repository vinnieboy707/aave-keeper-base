// PURPOSE: Operator script that runs sanctions refresh for aave-keeper-base.
/**
 * Refreshes data/sanctions.txt from the OFAC designated-address list.
 *
 *   npm run sanctions:refresh
 *
 * Writes atomically and refuses to write an empty list, so a source outage can
 * never silently disable screening.
 */
import { mkdirSync, renameSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { loadConfig } from '../src/config.js';
import { buildSanctionsFile, loadSanctions, SANCTIONS_SOURCE, sanctionsDigest } from '../src/sanctions.js';

async function main(): Promise<void> {
  const cfg = loadConfig();

  const response = await fetch(SANCTIONS_SOURCE, { signal: AbortSignal.timeout(30_000) });
  if (!response.ok) throw new Error(`sanctions source answered HTTP ${response.status}`);

  const { content, addresses } = buildSanctionsFile(await response.text(), {
    source: SANCTIONS_SOURCE,
    fetchedAt: new Date().toISOString(),
  });
  if (addresses === 0) throw new Error('parsed zero addresses; refusing to overwrite the list with an empty one');

  mkdirSync(dirname(cfg.sanctionsFile), { recursive: true });
  const tmp = `${cfg.sanctionsFile}.tmp`;
  writeFileSync(tmp, content);
  renameSync(tmp, cfg.sanctionsFile);

  const loaded = loadSanctions(cfg.sanctionsFile);
  console.log(`sanctions list refreshed: ${loaded.size} addresses, digest ${sanctionsDigest(loaded)}`);
  console.log(`written to ${cfg.sanctionsFile} (${addresses} parsed from source)`);
}

main().catch((err: unknown) => {
  console.error('sanctions refresh failed:', err instanceof Error ? err.message : String(err));
  process.exitCode = 1;
});
