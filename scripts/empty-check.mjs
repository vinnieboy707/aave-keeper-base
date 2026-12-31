// PURPOSE: Operator script that runs empty check for aave-keeper-base.
/**
 * Fails when a tracked source file has zero bytes.
 *
 * solcjs emits an empty `.bin` for every interface, so `compile:contract` prunes
 * them; this check makes sure nothing else (a truncated write, a stray touch)
 * slips through, and that the pruning keeps working.
 */
import { readdirSync, statSync } from 'node:fs';
import { join, relative, sep } from 'node:path';

const ROOT = process.cwd();
const SKIP = new Set(['node_modules', '.git', '.council']);
/**
 * Generated output is regenerated on every build, so a zero-byte file there says
 * nothing about the repository and would fail the gate for a tool's benefit.
 * The point of this check is source: a truncated write or a stray `touch`.
 */
const GENERATED = ['contracts/cache', 'contracts/build', 'contracts/out', 'dist'];
const empty = [];

function walk(dir) {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    if (SKIP.has(entry.name)) continue;
    const path = join(dir, entry.name);
    const rel = relative(ROOT, path).split(sep).join('/');
    if (GENERATED.some((prefix) => rel === prefix || rel.startsWith(`${prefix}/`))) continue;
    if (entry.isDirectory()) {
      walk(path);
      continue;
    }
    if (!entry.isFile()) continue;
    if (statSync(path).size === 0) empty.push(rel);
  }
}

walk(ROOT);

if (empty.length > 0) {
  console.error(`empty files found (${empty.length}):`);
  for (const file of empty) console.error(`  ${file}`);
  console.error('\nEvery file must carry content. Prune generated interface bytecode or delete the file.');
  process.exit(1);
}

console.log('empty check OK: no zero-byte files');
