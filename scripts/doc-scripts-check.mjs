#!/usr/bin/env node
// PURPOSE: Operator script that runs doc scripts check for aave-keeper-base.
/**
 * Doc script reference gate (m255).
 *
 *   npm run check:doc-scripts
 *   node scripts/doc-scripts-check.mjs [--package package.json] [doc-or-dir ...]
 *
 * Fails when a documentation file names a script through `npm run <name>` or
 * `npm run-script <name>` and package.json does not define that script. It
 * scans README.md, AGENTS.md and every Markdown file under docs/, including
 * fenced code blocks and subdirectories that docs-check does not read.
 *
 * npm flags before the script name (`npm run -s <name>`) are allowed and the
 * next token is checked. Read-only: no key, no network, no write.
 */
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { join, posix, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { findMissingScriptRefs } from '../src/doc-scripts.mjs';

/** Default set: README.md, AGENTS.md and every Markdown file under docs/. */
export function defaultDocFiles(root) {
  const files = [];
  for (const name of ['README.md', 'AGENTS.md']) {
    const full = join(root, name);
    if (existsSync(full)) files.push(full);
  }
  const walk = (dir) => {
    if (!existsSync(dir)) return;
    for (const name of readdirSync(dir).sort()) {
      const full = join(dir, name);
      if (statSync(full).isDirectory()) walk(full);
      else if (name.endsWith('.md')) files.push(full);
    }
  };
  walk(join(root, 'docs'));
  return files;
}

export function checkDocFiles(files, scripts, root = process.cwd()) {
  const failures = [];
  for (const file of files) {
    const rel = posix.relative(root, file) || file;
    const text = readFileSync(file, 'utf8');
    failures.push(...findMissingScriptRefs(text, scripts, rel));
  }
  return failures;
}

function main(argv) {
  const root = process.cwd();
  let packageFile = join(root, 'package.json');
  const targets = [];
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '--package') {
      i += 1;
      packageFile = resolve(argv[i] ?? '');
    } else if (arg !== undefined && arg !== '') {
      targets.push(resolve(arg));
    }
  }
  const parsed = JSON.parse(readFileSync(packageFile, 'utf8'));
  const scripts = parsed?.scripts ?? {};
  let files = [];
  if (targets.length === 0) {
    files = defaultDocFiles(root);
  } else {
    for (const target of targets) {
      if (!existsSync(target)) {
        console.error(`doc scripts failed: ${target} is missing`);
        process.exit(1);
      }
      if (statSync(target).isDirectory()) {
        for (const name of readdirSync(target).sort()) {
          const full = join(target, name);
          if (name.endsWith('.md') && statSync(full).isFile()) files.push(full);
        }
      } else {
        files.push(target);
      }
    }
  }
  const failures = checkDocFiles(files, scripts, root);
  if (failures.length > 0) {
    console.error(`doc scripts failed: ${failures.length} problem(s)\n`);
    for (const failure of failures) console.error(`  - ${failure}`);
    process.exit(1);
  }
  console.log(
    `doc scripts OK: ${files.length} document(s), every npm run reference names a script defined in package.json`,
  );
}

const entry = process.argv[1];
if (entry !== undefined && import.meta.url === pathToFileURL(entry).href) {
  main(process.argv.slice(2));
}
