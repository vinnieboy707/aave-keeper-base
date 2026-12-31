#!/usr/bin/env node
// PURPOSE: Operator script that runs index check for aave-keeper-base.
/**
 * docs/INDEX.md coverage check: the part of the documentation map a program can prove.
 *
 * The map says every document in this tree is listed. Two ways it can rot are
 * invisible to a reader who trusts the map:
 *
 *   1. an INDEX entry points at a file that does not exist;
 *   2. a document under docs/audit/ or docs/profit/ exists and is missing from INDEX.
 *
 * Both are hard failures. Reads only, writes nothing, needs no dependencies.
 */
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';

const ROOT = process.cwd();
const INDEX = join(ROOT, 'docs', 'INDEX.md');
const WATCHED_DIRS = ['docs/audit', 'docs/profit'];
const failures = [];

/** Every Markdown file under docs/, except INDEX.md itself. */
function walkDocs(dir) {
  const out = [];
  for (const entry of readdirSync(join(ROOT, dir), { withFileTypes: true })) {
    const rel = `${dir}/${entry.name}`;
    if (entry.isDirectory()) out.push(...walkDocs(rel));
    else if (entry.isFile() && entry.name.endsWith('.md') && rel !== 'docs/INDEX.md') out.push(rel);
  }
  return out;
}

function fail(line, message) {
  failures.push(`docs/INDEX.md:${line}: ${message}`);
}

if (!existsSync(INDEX)) {
  console.error('docs index check failed: docs/INDEX.md is missing');
  process.exit(1);
}

const lines = readFileSync(INDEX, 'utf8').split('\n');
const linked = new Set();
let inFence = false;

lines.forEach((line, index) => {
  const number = index + 1;
  if (/^ {0,3}(```|~~~)/.test(line)) {
    inFence = !inFence;
    return;
  }
  if (inFence) return;

  for (const match of line.matchAll(/\[[^\]]*\]\(([^)\s]+)(?:\s+"[^"]*")?\)/g)) {
    const target = match[1] ?? '';
    if (target === '' || target.startsWith('#') || /^[a-z][a-z0-9+.-]*:/i.test(target)) continue;
    const hash = target.indexOf('#');
    const pathPart = hash === -1 ? target : target.slice(0, hash);
    if (pathPart === '') continue;
    const resolved = pathPart.startsWith('/') ? join(ROOT, pathPart) : join(ROOT, 'docs', pathPart);
    const rel = relative(ROOT, resolved).split('\\').join('/');
    if (!existsSync(resolved)) {
      fail(number, `entry "${target}" points at a file that does not exist (${rel})`);
      continue;
    }
    if (!statSync(resolved).isFile()) {
      fail(number, `entry "${target}" points at ${rel}, which is not a file`);
      continue;
    }
    linked.add(rel);
  }
});

let watchedCount = 0;
for (const dir of WATCHED_DIRS) {
  const full = join(ROOT, dir);
  if (!existsSync(full)) continue;
  for (const name of readdirSync(full).filter((entry) => entry.endsWith('.md')).sort()) {
    watchedCount += 1;
    const rel = `${dir}/${name}`;
    if (!linked.has(rel)) {
      fail(1, `${rel} is not listed in docs/INDEX.md`);
    }
  }
}

let allDocsCount = 0;
for (const rel of walkDocs('docs').sort()) {
  allDocsCount += 1;
  if (!linked.has(rel)) fail(1, `${rel} is not listed in docs/INDEX.md`);
}

if (failures.length > 0) {
  console.error(`docs index check failed: ${failures.length} problem(s)\n`);
  for (const failure of failures) console.error(`  - ${failure}`);
  process.exit(1);
}

console.log(
  `docs index OK: ${linked.size} entry(ies) resolve, ${watchedCount} audit/profit doc(s) listed, ${allDocsCount} doc(s) covered`,
);
