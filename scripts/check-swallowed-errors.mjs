#!/usr/bin/env node
// PURPOSE: Operator script that runs check swallowed errors for aave-keeper-base.
/**
 * Swallowed-error check. Fails on an empty catch, a catch that only returns a
 * silent fallback (return, return undefined/null/false, continue, break), or a
 * a promise catch with an empty arrow body and no report. A catch is allowed only when it performs
 * an action (throw, log, return FAILED, alert, record) or carries an explicit
 * `strict:` justification in the catch or the three lines before it.
 */
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';

const ROOTS = ['src', 'cloud-brain/src', 'scripts', 'deploy'];
const EXT = /\.(ts|mjs|js)$/;

function walk(dir, out = []) {
  for (const name of readdirSync(dir)) {
    if (name === 'node_modules' || name === 'test' || name === 'tests' || name.startsWith('.')) continue;
    const path = join(dir, name);
    if (statSync(path).isDirectory()) walk(path, out);
    else if (EXT.test(name)) out.push(path);
  }
  return out;
}

function lineAt(source, index) {
  return source.slice(0, index).split('\n').length;
}

function stripComments(body) {
  return body.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/[^\n]*/g, '').trim();
}

const TRIVIAL = /^(return\s*(undefined|null|false|true|''|""|0)?;?|continue;|break;)$/;

/** Returns one line per swallowed error in a source string. */
export function findSwallowedErrors(source, name = '<source>') {
  const found = [];
  const catchRe = /catch\s*(?:\([^)]*\))?\s*\{/g;
  let match;
  while ((match = catchRe.exec(source)) !== null) {
    let index = catchRe.lastIndex;
    let depth = 1;
    for (; index < source.length && depth > 0; index += 1) {
      if (source[index] === '{') depth += 1;
      else if (source[index] === '}') depth -= 1;
    }
    const rawBody = source.slice(catchRe.lastIndex, index - 1);
    const body = stripComments(rawBody);
    const before = source.split('\n').slice(Math.max(0, lineAt(source, match.index) - 4), lineAt(source, match.index)).join('\n');
    const justified = /strict:/i.test(rawBody) || /strict:/i.test(before);
    if ((body === '' || TRIVIAL.test(body)) && !justified) {
      found.push(`${name}:${lineAt(source, match.index)}: swallowed error: catch body "${body || 'empty'}" has no action and no strict: reason`);
    }
  }
  const arrowRe = /\.catch\s*\(\s*\(\s*\)\s*=>\s*\{?\s*\}?\s*\)/g;
  while ((match = arrowRe.exec(source)) !== null) {
    const before = source.split('\n').slice(Math.max(0, lineAt(source, match.index) - 4), lineAt(source, match.index)).join('\n');
    if (!/strict:/i.test(before) && !/strict:/i.test(match[0])) {
      found.push(`${name}:${lineAt(source, match.index)}: swallowed error: empty .catch handler`);
    }
  }
  return found;
}

export function scanRepo(cwd = process.cwd()) {
  const files = ROOTS.flatMap((root) => {
    try { return walk(join(cwd, root)); } catch (err) {
      // A missing root contributes no files. Any other read failure is a failure
      // of the scan itself and must stop the gate instead of shrinking the tree.
      if (err instanceof Error && 'code' in err && err.code === 'ENOENT') return [];
      throw err;
    }
  });
  return files.flatMap((file) => findSwallowedErrors(readFileSync(file, 'utf8'), relative(cwd, file)));
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const bad = scanRepo();
  if (bad.length > 0) {
    console.error(`SWALLOWED ERRORS: ${bad.length}`);
    for (const line of bad) console.error(line);
    process.exit(1);
  }
  console.log('swallowed errors: 0');
}
