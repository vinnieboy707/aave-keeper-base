#!/usr/bin/env node
// PURPOSE: Operator script that runs canon check for aave-keeper-base.
/**
 * Canon coverage check: every policy.json key and every covered protocol/API
 * code value must have a row in docs/canon/policies.md whose value matches the
 * live source and whose canon entry exists in docs/canon/claims.md.
 *
 * Usage:
 *   node scripts/canon-check.mjs
 *   node scripts/canon-check.mjs --root /path/to/copy
 */
import { existsSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';

let root = process.cwd();
const args = process.argv.slice(2);
const rootFlag = args.indexOf('--root');
if (rootFlag !== -1 && args[rootFlag + 1] !== undefined) root = resolve(args[rootFlag + 1]);

const failures = [];
const fail = (message) => failures.push(message);
const canonDir = join(root, 'docs', 'canon');
const readCanon = (name) => {
  const path = join(canonDir, name);
  if (!existsSync(path)) {
    fail(`docs/canon/${name} is missing`);
    return '';
  }
  const text = readFileSync(path, 'utf8');
  if (text.trim() === '') fail(`docs/canon/${name} is empty`);
  return text;
};

const indexText = readCanon('00-index.md');
const claimsText = readCanon('claims.md');
const policiesText = readCanon('policies.md');
const notFetchedText = readCanon('not-fetched.md');

function cellsOf(line) {
  const trimmed = line.trim();
  if (!trimmed.startsWith('|')) return null;
  const parts = trimmed.replace(/^\|/, '').replace(/\|$/, '').split('|').map((part) => part.trim());
  return parts;
}

// Page IDs and FAILED pages from the index.
const pageIds = new Set();
const failedPages = [];
for (const line of indexText.split('\n')) {
  const cells = cellsOf(line);
  if (cells === null || cells.length < 6) continue;
  const id = cells[0].replace(/`/g, '');
  if (!/^[A-Z][0-9]{2}[A-Z]?$/.test(id)) continue;
  pageIds.add(id);
  if (/FAILED/.test(cells[5] ?? '')) failedPages.push(id);
}
if (pageIds.size === 0) fail('00-index.md lists no fetched page IDs');

// Claims register. Both tables have at least five cells; page rows have six.
const claims = new Map();
for (const line of claimsText.split('\n')) {
  const cells = cellsOf(line);
  if (cells === null || cells.length < 5) continue;
  const id = cells[0].replace(/`/g, '').trim();
  if (!/^[A-Z][A-Z0-9]*-[0-9]+$/.test(id)) continue;
  if (claims.has(id)) {
    fail(`claims.md has duplicate claim ID ${id}`);
    continue;
  }
  const value = (cells[1] ?? '').trim();
  const status = (cells[2] ?? '').trim();
  if (value === '') fail(`claims.md claim ${id} has an empty value`);
  if (status === '') fail(`claims.md claim ${id} has no status`);
  claims.set(id, { value, status });
}
if (claims.size === 0) fail('claims.md lists no claim IDs');

for (const id of claims.keys()) {
  const prefix = id.slice(0, id.lastIndexOf('-'));
  if (/^[A-Z][0-9]{2}[A-Z]?$/.test(prefix) && !pageIds.has(prefix)) {
    fail(`claims.md claim ${id} cites page ${prefix} that is not in 00-index.md`);
  }
}

for (const id of failedPages) {
  if (!notFetchedText.includes(`| ${id} |`)) fail(`FAILED page ${id} is missing from not-fetched.md`);
}

// Parse policies.md tables by section.
const policyRows = new Map();
const codeRows = new Map();
let section = '';
for (const line of policiesText.split('\n')) {
  const heading = /^##\s+(.*)$/.exec(line.trim());
  if (heading !== null) {
    const title = (heading[1] ?? '').toLowerCase();
    section = title.includes('policy') ? 'policy' : title.includes('code') ? 'code' : '';
    continue;
  }
  const cells = cellsOf(line);
  if (cells === null || cells.length < 4 || section === '') continue;
  const key = (cells[0] ?? '').replace(/`/g, '').trim();
  if (key === '' || key === 'Policy key' || key === 'Code key' || /^-+$/.test(key)) continue;
  const row = {
    key,
    value: (cells[1] ?? '').trim(),
    canon: (cells[2] ?? '').trim(),
    basis: (cells[3] ?? '').trim(),
  };
  const target = section === 'policy' ? policyRows : codeRows;
  if (target.has(key)) fail(`policies.md has duplicate ${section} row for ${key}`);
  target.set(key, row);
  const ids = row.canon.split('+').map((part) => part.trim()).filter((part) => part !== '');
  if (row.value === '') fail(`policies.md row ${key} has no value`);
  if (row.basis === '') fail(`policies.md row ${key} has no basis`);
  if (ids.length === 0) {
    fail(`${section === 'policy' ? 'policy' : 'code value'} "${key}" has no canon entry in policies.md`);
  }
  for (const id of ids) {
    if (!claims.has(id)) fail(`policies.md row ${key} cites unknown canon entry ${id}`);
  }
}

function canonical(value) {
  return JSON.stringify(value);
}

// Policy keys.
const policyPath = join(root, 'policy.json');
if (!existsSync(policyPath)) {
  fail('policy.json is missing');
} else {
  let policy;
  try {
    policy = JSON.parse(readFileSync(policyPath, 'utf8'));
  } catch (error) {
    fail(`policy.json is not valid JSON: ${error instanceof Error ? error.message : String(error)}`);
  }
  if (policy !== undefined) {
    for (const key of Object.keys(policy)) {
      const row = policyRows.get(key);
      const actual = canonical(policy[key]);
      if (row === undefined) {
        fail(`policy key "${key}" has no canon entry (missing from docs/canon/policies.md)`);
      } else if (row.value !== actual) {
        fail(`policy key "${key}" value ${actual} has no canon entry (policies.md maps ${row.value})`);
      }
    }
    for (const key of policyRows.keys()) {
      if (!Object.prototype.hasOwnProperty.call(policy, key)) {
        fail(`policies.md maps unknown policy key "${key}"`);
      }
    }
  }
}

// Code values covered by the canon bridge.
const codeValues = [];
function source(file) {
  const path = join(root, file);
  if (!existsSync(path)) {
    fail(`source file ${file} is missing for canon coverage`);
    return '';
  }
  return readFileSync(path, 'utf8');
}
function compiled(file, symbol, regex, transform = (raw) => raw) {
  const text = source(file);
  if (text === '') return;
  const match = regex.exec(text);
  if (match === null) {
    fail(`code value "${file}#${symbol}" has no canon entry (symbol not found in ${file})`);
    return;
  }
  codeValues.push({ key: `${file}#${symbol}`, value: transform(match[1] ?? '') });
}
const numberText = (raw) => raw.replace(/_/g, '');
const stringText = (raw) => raw.replace(/^['"]|['"]$/g, '');

compiled('src/liquidation-math.ts', 'CLOSE_FACTOR_HF_THRESHOLD', /export const CLOSE_FACTOR_HF_THRESHOLD = ([0-9.]+);/, numberText);
compiled('src/liquidation-math.ts', 'SMALL_POSITION_USD', /export const SMALL_POSITION_USD = ([0-9_]+);/, numberText);
compiled('src/loan-source.ts', 'AAVE_V3_PREMIUM_TOTAL', /export const AAVE_V3_PREMIUM_TOTAL = ([0-9_]+);/, numberText);
compiled('src/flash-fee.ts', 'FLASH_FEE_MAX_AGE_MS', /export const FLASH_FEE_MAX_AGE_MS = ([0-9_]+);/, numberText);
compiled('src/flash-fee.ts', 'DEFAULT_MAX_FLASH_FEE_BPS', /export const DEFAULT_MAX_FLASH_FEE_BPS = ([0-9_]+);/, numberText);
compiled('src/oneinch.ts', 'ONEINCH_MIN_INTERVAL_MS', /export const ONEINCH_MIN_INTERVAL_MS = ([0-9_]+);/, numberText);
compiled('src/oneinch.ts', 'ONEINCH_CHAINS', /export const ONEINCH_CHAINS = \[([^\]]+)\] as const;/, (raw) => JSON.stringify((raw.match(/\d+/g) ?? []).map(Number)));
compiled('src/oneinch.ts', 'ONEINCH_BASE_URL', /export const ONEINCH_BASE_URL = '([^']+)';/, stringText);
compiled('src/price-usd.ts', 'ETH_PRICE_SOURCES', /export const ETH_PRICE_SOURCES = \[([^\]]+)\] as const;/, (raw) => JSON.stringify([...raw.matchAll(/'([^']+)'/g)].map((m) => m[1])));
compiled('src/price-usd.ts', 'DEFAULT_CACHE_MS', /const DEFAULT_CACHE_MS = ([0-9_]+);/, numberText);
compiled('src/price-usd.ts', 'DEFAULT_TIMEOUT_MS', /const DEFAULT_TIMEOUT_MS = ([0-9_]+);/, numberText);
compiled('src/min-profit-bps.ts', 'TARGET_MIN_PROFIT_BPS', /export const TARGET_MIN_PROFIT_BPS = ([0-9_]+);/, numberText);

// FIXED_DOC_FEES_BPS entries.
{
  const text = source('src/money-policies.ts');
  const line = text.split('\n').find((entry) => entry.includes('export const FIXED_DOC_FEES_BPS'));
  if (line === undefined) {
    fail('code value "src/money-policies.ts#FIXED_DOC_FEES_BPS" has no canon entry (symbol not found in src/money-policies.ts)');
  } else {
    const entries = [...line.matchAll(/'([^']+)':\s*([0-9_]+)/g)];
    if (entries.length === 0) fail('code value "src/money-policies.ts#FIXED_DOC_FEES_BPS" has no entries');
    for (const [, name, raw] of entries) {
      codeValues.push({ key: `src/money-policies.ts#FIXED_DOC_FEES_BPS['${name}']`, value: numberText(raw) });
    }
  }
}

// dRPC host budget rows.
for (const host of ['eth.drpc.org', 'base.drpc.org']) {
  const text = source('src/chain.ts');
  if (text === '') break;
  const block = new RegExp(`'${host.replace(/\./g, '\\.')}':\\s*\\{([\\s\\S]*?)\\n  \\},`).exec(text);
  if (block === null) {
    fail(`code value "src/chain.ts#HOST_RATE_LIMITS['${host}']" has no canon entry (host block not found)`);
    continue;
  }
  const body = block[1] ?? '';
  const fields = [
    ['steadyPerSec', /steadyPerSec:\s*([0-9_.]+)/, numberText],
    ['burst', /burst:\s*([0-9_.]+)/, numberText],
    ['margin', /margin:\s*([0-9_.]+)/, numberText],
    ['documented', /documented:\s*'([^']*)'/, stringText],
  ];
  for (const [field, regex, transform] of fields) {
    const match = regex.exec(body);
    if (match === null) fail(`code value "src/chain.ts#HOST_RATE_LIMITS['${host}'].${field}" has no canon entry (field not found)`);
    else codeValues.push({ key: `src/chain.ts#HOST_RATE_LIMITS['${host}'].${field}`, value: transform(match[1] ?? '') });
  }
}
{
  const text = source('src/chain.ts');
  if (text !== '') {
    const block = /export const DEFAULT_HOST_BUDGET: HostBudget = \{([\s\S]*?)\};/.exec(text);
    if (block === null) {
      fail('code value "src/chain.ts#DEFAULT_HOST_BUDGET" has no canon entry (block not found)');
    } else {
      const body = block[1] ?? '';
      const fields = [
        ['steadyPerSec', /steadyPerSec:\s*([0-9_.]+)/, numberText],
        ['burst', /burst:\s*([0-9_.]+)/, numberText],
        ['margin', /margin:\s*([0-9_.]+)/, numberText],
      ];
      for (const [field, regex, transform] of fields) {
        const match = regex.exec(body);
        if (match === null) fail(`code value "src/chain.ts#DEFAULT_HOST_BUDGET.${field}" has no canon entry (field not found)`);
        else codeValues.push({ key: `src/chain.ts#DEFAULT_HOST_BUDGET.${field}`, value: transform(match[1] ?? '') });
      }
    }
  }
}

const seenCodeKeys = new Set();
for (const { key, value } of codeValues) {
  if (seenCodeKeys.has(key)) {
    fail(`duplicate code value key ${key}`);
    continue;
  }
  seenCodeKeys.add(key);
  const row = codeRows.get(key);
  if (row === undefined) {
    fail(`code value "${key}" = ${value} has no canon entry (missing from docs/canon/policies.md)`);
  } else if (row.value !== value) {
    fail(`code value "${key}" = ${value} has no canon entry (policies.md maps ${row.value})`);
  }
}
for (const key of codeRows.keys()) {
  if (!seenCodeKeys.has(key)) fail(`policies.md maps unknown code value "${key}"`);
}

if (failures.length > 0) {
  console.error(`canon check failed: ${failures.length} problem(s)`);
  for (const failure of failures) console.error(`  - ${failure}`);
  process.exit(1);
}

const okPages = pageIds.size - failedPages.length;
console.log(
  `canon OK: ${pageIds.size} pages (${okPages} OK, ${failedPages.length} failed), ${claims.size} claims, ${policyRows.size} policy keys and ${codeRows.size} code values mapped`,
);
