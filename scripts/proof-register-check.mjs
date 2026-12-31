#!/usr/bin/env node
// PURPOSE: Operator script that runs proof register check for aave-keeper-base.
/**
 * Proof register check. Fails on a row with no source, a dead local link or
 * line, a quote that no longer matches the source line, a missing test, or a
 * DERIVED row that carries a quote or lacks a date and reason.
 */
import { existsSync, readFileSync, statSync } from 'node:fs';
import { join, resolve } from 'node:path';

const KINDS = new Set(['policy', 'procedure', 'rule', 'parameter', 'threshold', 'vocabulary', 'design decision']);

function norm(text) {
  return String(text).replace(/\s+/g, ' ').trim();
}

export function validateRegister(rows, cwd = process.cwd()) {
  const errors = [];
  const ids = new Set();
  for (const row of rows) {
    const id = row?.id ?? '<missing id>';
    const fail = (msg) => errors.push(`${id}: ${msg}`);
    if (typeof row?.id !== 'string' || row.id.trim() === '') fail('missing id');
    else if (ids.has(row.id)) fail('duplicate id');
    else ids.add(row.id);
    if (!KINDS.has(row?.kind)) fail(`unknown kind ${row?.kind}`);
    if (typeof row?.plain !== 'string' || row.plain.trim() === '') fail('missing plain rule');
    if (typeof row?.test !== 'string' || row.test.trim() === '') fail('missing test');
    if (!row?.source || typeof row.source !== 'object') {
      fail('missing source');
      continue;
    }
    if (row.derived !== undefined) {
      if (row.derived.date === undefined || row.derived.reason === undefined || norm(row.derived.reason) === '') fail('DERIVED row needs date and reason');
      if (row.quote !== undefined) fail('DERIVED row must not carry a quote');
    } else if (typeof row.quote !== 'string' || norm(row.quote) === '') fail('source row needs a quote');
    const link = row.link ?? '';
    const [target, anchor] = String(link).split('#');
    if (target === undefined || target === '') {
      fail('missing link');
    } else if (/^https?:\/\//.test(target)) {
      if (typeof row.source.readAt !== 'string' || !/PT/.test(row.source.readAt)) fail('URL source needs readAt with PT time');
    } else {
      const path = resolve(cwd, target);
      if (!existsSync(path)) {
        fail(`dead link: ${target} does not exist`);
      } else if (anchor !== undefined) {
        const match = /^L(\d+)$/.exec(anchor);
        if (match === null) {
          if (!path.endsWith('.md')) fail(`bad line anchor ${anchor}`);
        } else {
          const lineNo = Number(match[1]);
          const lines = readFileSync(path, 'utf8').split('\n');
          if (lineNo < 1 || lineNo > lines.length) fail(`dead link: ${target}#L${lineNo} is outside the file (${lines.length} lines)`);
          else if (row.derived === undefined && !norm(lines[lineNo - 1]).includes(norm(row.quote))) fail(`quote no longer matches ${target}:${lineNo}`);
        }
      } else if (statSync(path).isDirectory()) fail(`link points to a directory: ${target}`);
    }
    const sourceFile = row.source?.file;
    const sourceLine = row.source?.line;
    if (typeof sourceFile === 'string' && sourceFile.trim() !== '' && Number.isInteger(sourceLine) && sourceLine > 0) {
      const sourcePath = resolve(cwd, sourceFile);
      if (!existsSync(sourcePath)) {
        fail(`missing source file ${sourceFile}`);
      } else {
        const lines = readFileSync(sourcePath, 'utf8').split('\n');
        if (sourceLine > lines.length) fail(`source line ${sourceFile}:${sourceLine} is outside the file (${lines.length} lines)`);
        else if (row.derived === undefined && typeof row.quote === 'string' && !norm(lines[sourceLine - 1]).includes(norm(row.quote))) fail(`quote no longer matches source ${sourceFile}:${sourceLine}`);
      }
    }
    if (typeof row.test === 'string' && row.test.trim() !== '') {
      const [testFile, testTitle] = row.test.split(' :: ');
      const testPath = resolve(cwd, testFile ?? '');
      if (!existsSync(testPath)) fail(`missing test file ${testFile}`);
      else if (testTitle !== undefined && !readFileSync(testPath, 'utf8').includes(testTitle)) fail(`test title "${testTitle}" not found in ${testFile}`);
    }
  }
  return errors;
}

export function loadRegister(cwd = process.cwd()) {
  return JSON.parse(readFileSync(join(cwd, 'docs/PROOF-REGISTER.json'), 'utf8')).rows;
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const rows = loadRegister();
  const errors = validateRegister(rows);
  if (errors.length > 0) {
    console.error(`PROOF REGISTER FAILED: ${errors.length} error(s)`);
    for (const error of errors) console.error(error);
    process.exit(1);
  }
  console.log(`proof register OK: ${rows.length} rows (${rows.filter((row) => row.derived).length} DERIVED)`);
}
