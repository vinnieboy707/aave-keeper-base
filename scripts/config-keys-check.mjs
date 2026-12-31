// PURPOSE: Operator script that runs config keys check for aave-keeper-base.
/**
 * Fails when code reads a config field that the Config interface does not have.
 *
 * Why this exists: `scripts/balance.ts` and `scripts/sweep.ts` read `cfg.pool`
 * while the real field is `cfg.poolAddress`. TypeScript caught it in neither
 * because the cast (`cfg.pool as Address`) silenced the error, and the runtime
 * symptom was an `OpcodeNotFound` from a call to `undefined`. That is a class of
 * bug, not an incident. A misspelt `cfg` field behind a cast can ship silently,
 *
 *   node scripts/config-keys-check.mjs
 *
 * Exits 1 and prints file:line for every unknown field.
 */
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';

const configSource = readFileSync('src/config.ts', 'utf8');
const interfaceBody = configSource.match(/export interface Config \{([\s\S]*?)\n\}/);
if (!interfaceBody) {
  console.error('config-keys: could not find `export interface Config` in src/config.ts');
  process.exit(1);
}

const known = new Set(
  [...interfaceBody[1].matchAll(/^\s{2}([A-Za-z_][A-Za-z0-9_]*)\??:/gm)].map((match) => match[1]),
);
if (known.size === 0) {
  console.error('config-keys: parsed zero fields from Config; refusing to pass');
  process.exit(1);
}

const files = [];
for (const dir of ['src', 'scripts']) {
  for (const name of readdirSync(dir)) {
    if (name.endsWith('.ts')) files.push(join(dir, name));
  }
}

const problems = [];
for (const file of files) {
  const source = readFileSync(file, 'utf8');
  // Only files that build the real Config can have a `cfg` of that shape.
  // src/alerts.ts has its own alert-settings object called `cfg`, which is not
  // this interface and must not be reported as a typo.
  if (!/\bloadConfig\b/.test(source)) continue;
  const lines = source.split('\n');
  lines.forEach((line, index) => {
    for (const match of line.matchAll(/\bcfg\.([A-Za-z_][A-Za-z0-9_]*)/g)) {
      const field = match[1];
      if (!known.has(field)) problems.push(`${file}:${index + 1}  cfg.${field}`);
    }
  });
}

if (problems.length > 0) {
  console.error(`config-keys: ${problems.length} unknown config field read(s):`);
  for (const problem of problems) console.error(`  ${problem}`);
  console.error(`known fields: ${[...known].sort().join(', ')}`);
  process.exit(1);
}

console.log(`config-keys OK: ${known.size} fields, ${files.length} files, no unknown reads`);
