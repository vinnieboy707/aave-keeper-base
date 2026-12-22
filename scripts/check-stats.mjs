#!/usr/bin/env node
/**
 * Stats gate: stored figures keep their four fields, tests do not drift from
 * their stored counts, and the stored contract address keeps its chain read.
 *
 *   npm run check:stats
 *
 * The baseline is `data/stats.json`:
 *
 *   1. figures   every stored figure has a value plus non-empty n, window,
 *                source and bound, and its source (`file#json.path`) resolves
 *                to the same value;
 *   2. tests     every suite's file count and declared test count equal the
 *                stored baseline: a deleted test, an untracked new test or a
 *                lowered stored count fails. Suites: unit (test( and it( at any
 *                indentation), brain, relay, contracts and audit (Solidity
 *                `function test...`);
 *   3. addresses every address record has a chain id, block, read time and
 *                code hash, matches the chain read record it names, and
 *                matches the live address pin in src/config.ts.
 *
 * Read only: it reads repository files only. It needs no dependencies, no
 * network, no environment variable and prints no key or token.
 *
 * Exit 0 prints the baseline stamp and one PASS line per rule. Exit 1 lists
 * every failure and names the rule, the field and both values it compared.
 */
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

const ROOT = process.cwd();
const BASELINE = 'data/stats.json';
const CONFIG = 'src/config.ts';
const CODE_TEST = /^[ \t]*(?:test|it)\s*\(/gm;
const CONTRACT_TEST = /^[ \t]*function[ \t]+(?:test\w*|invariant\w*)[ \t]*\(/gm;
const SUITES = {
  unit: { dir: 'tests', pattern: /\.test\.ts$/, declaration: CODE_TEST },
  brain: { dir: 'cloud-brain/test', pattern: /\.test\.ts$/, declaration: CODE_TEST },
  relay: { dir: 'deploy/relay', pattern: /\.test\.mjs$/, declaration: CODE_TEST },
  contracts: { dir: 'contracts/test', pattern: /\.t\.sol$/, declaration: CONTRACT_TEST },
  audit: { dir: 'tests-audit', pattern: /\.t\.sol$/, declaration: CONTRACT_TEST },
};

const failures = [];
const fail = (message) => failures.push(message);
const isText = (value) => typeof value === 'string' && value.trim().length > 0;
const isHex = (value, length) =>
  typeof value === 'string' && new RegExp(`^0x[0-9a-fA-F]{${length}}$`).test(value);

const jsonCache = new Map();

/** Read and parse one JSON file under the repository root; every failure is named. */
function readJson(file, label) {
  if (jsonCache.has(file)) return jsonCache.get(file);
  let value = null;
  if (!existsSync(join(ROOT, file))) {
    fail(`${label}: ${file} is missing`);
  } else {
    try {
      value = JSON.parse(readFileSync(join(ROOT, file), 'utf8'));
    } catch (err) {
      fail(`${label}: ${file} does not parse: ${err.message}`);
    }
  }
  jsonCache.set(file, value);
  return value;
}

/** Resolve a `file#json.path` source pointer and report a missing path loudly. */
function valueAt(file, pointer, label, source) {
  const doc = readJson(file, label);
  if (doc === null) return undefined;
  let node = doc;
  for (const part of pointer.split('.')) {
    if (node === null || typeof node !== 'object' || !Object.hasOwn(node, part)) {
      fail(`${label}: ${source} does not resolve at "${part}"`);
      return undefined;
    }
    node = node[part];
  }
  return node;
}

function checkFigures(baseline) {
  const figures = Array.isArray(baseline.figures) ? baseline.figures : [];
  if (figures.length === 0) {
    fail('figures: data/stats.json holds no stored figures, so this check proves nothing');
    return null;
  }
  for (const figure of figures) {
    const id = figure && isText(figure.id) ? figure.id : '(unnamed)';
    if (!figure || typeof figure !== 'object') {
      fail(`figures: entry ${id} is not an object`);
      continue;
    }
    const missing = ['n', 'window', 'source', 'bound'].filter((field) => !isText(figure[field]));
    if (missing.length > 0) fail(`figures: "${id}" has no ${missing.join(', ')}`);
    if (!('value' in figure)) {
      fail(`figures: "${id}" has no value`);
      continue;
    }
    if (!isText(figure.source)) continue;
    const hash = figure.source.indexOf('#');
    if (hash < 1 || hash === figure.source.length - 1) {
      fail(`figures: "${id}" source ${JSON.stringify(figure.source)} has no #path`);
      continue;
    }
    const file = figure.source.slice(0, hash);
    const pointer = figure.source.slice(hash + 1);
    const actual = valueAt(file, pointer, `figures: "${id}"`, figure.source);
    if (actual === undefined) continue;
    if (actual !== figure.value) {
      fail(
        `figures: "${id}" value ${JSON.stringify(figure.value)} differs from ${figure.source} (${JSON.stringify(actual)})`,
      );
    }
  }
  return `${figures.length} figure(s) keep n, window, source and bound and match their source file`;
}

function countDeclared(dir, spec) {
  const full = join(ROOT, dir);
  if (!existsSync(full)) return { files: 0, declared: 0 };
  const files = readdirSync(full).filter((name) => spec.pattern.test(name)).sort();
  let declared = 0;
  for (const name of files) {
    const body = readFileSync(join(full, name), 'utf8');
    declared += (body.match(spec.declaration) ?? []).length;
  }
  return { files: files.length, declared };
}

function checkTests(baseline) {
  const floors = baseline.tests && typeof baseline.tests === 'object' ? baseline.tests : {};
  const parts = [];
  for (const [suite, spec] of Object.entries(SUITES)) {
    const floor = floors[suite];
    if (
      !floor ||
      typeof floor !== 'object' ||
      !Number.isInteger(floor.declared) ||
      !Number.isInteger(floor.files) ||
      !isText(floor.source)
    ) {
      fail(`tests: baseline for "${suite}" needs integer declared, integer files and a source`);
      continue;
    }
    const current = countDeclared(spec.dir, spec);
    if (current.declared < floor.declared) {
      fail(`tests: ${suite} declared ${current.declared} is below baseline ${floor.declared} (${spec.dir})`);
    } else if (current.declared > floor.declared) {
      fail(
        `tests: ${suite} declared ${current.declared} is above the stored baseline ${floor.declared}; update data/stats.json so the count is tracked (a stored test count cannot be lowered or left stale)`,
      );
    }
    if (current.files < floor.files) {
      fail(`tests: ${suite} files ${current.files} is below baseline ${floor.files} (${spec.dir})`);
    } else if (current.files > floor.files) {
      fail(
        `tests: ${suite} files ${current.files} is above the stored baseline ${floor.files}; update data/stats.json so the count is tracked (a stored test count cannot be lowered or left stale)`,
      );
    }
    parts.push(`${suite} ${current.declared}==${floor.declared} declared, ${current.files}==${floor.files} files`);
  }
  return parts.join('; ');
}

function checkAddresses(baseline) {
  const addresses = Array.isArray(baseline.addresses) ? baseline.addresses : [];
  if (addresses.length === 0) {
    fail('addresses: data/stats.json holds no address records, so provenance is unchecked');
    return null;
  }
  for (const entry of addresses) {
    const id = entry && isText(entry.label) ? entry.label : '(unnamed)';
    if (!entry || typeof entry !== 'object') {
      fail(`addresses: record ${id} is not an object`);
      continue;
    }
    for (const field of ['label', 'address', 'source']) {
      if (!isText(entry[field])) fail(`addresses: "${id}" has no ${field}`);
    }
    if (!isHex(entry.address, 40)) fail(`addresses: "${id}" address is not 0x + 40 hex characters`);
    if (!Number.isInteger(entry.chain_id) || entry.chain_id <= 0) {
      fail(`addresses: "${id}" needs a positive integer chain_id`);
    }
    if (!Number.isInteger(entry.read_block) || entry.read_block <= 0) {
      fail(`addresses: "${id}" needs a positive integer read_block`);
    }
    if (!isText(entry.read_at) || Number.isNaN(Date.parse(entry.read_at))) {
      fail(`addresses: "${id}" needs a valid read_at time`);
    }
    if (!isHex(entry.code_hash, 64)) fail(`addresses: "${id}" needs code_hash as 0x + 64 hex characters`);
    if (!isText(entry.source)) continue;
    const hash = entry.source.indexOf('#');
    if (hash < 1 || hash === entry.source.length - 1) {
      fail(`addresses: "${id}" source ${JSON.stringify(entry.source)} has no #path`);
      continue;
    }
    const file = entry.source.slice(0, hash);
    const pointer = entry.source.slice(hash + 1);
    const recorded = valueAt(file, pointer, `addresses: "${id}"`, entry.source);
    if (typeof recorded === 'string' && typeof entry.address === 'string') {
      if (recorded.toLowerCase() !== entry.address.toLowerCase()) {
        fail(`addresses: "${id}" source ${entry.source} says ${recorded}, not ${entry.address}`);
      }
    } else if (recorded !== undefined) {
      fail(`addresses: "${id}" source ${entry.source} is not an address string`);
    }
    const record = readJson(file, `addresses: "${id}"`);
    if (record !== null && typeof record === 'object') {
      if (record.chainId !== entry.chain_id) {
        fail(`addresses: "${id}" chain_id ${entry.chain_id} differs from ${file} (${record.chainId})`);
      }
      if (String(record.contract ?? '').toLowerCase() !== String(entry.address ?? '').toLowerCase()) {
        fail(`addresses: "${id}" address ${entry.address} differs from ${file} (${record.contract})`);
      }
      if (record.readBlock !== entry.read_block) {
        fail(`addresses: "${id}" read_block ${entry.read_block} differs from ${file} (${record.readBlock})`);
      }
      if (record.readAt !== entry.read_at) {
        fail(`addresses: "${id}" read_at ${entry.read_at} differs from ${file} (${record.readAt})`);
      }
      if (String(record.codeHash ?? '').toLowerCase() !== String(entry.code_hash ?? '').toLowerCase()) {
        fail(`addresses: "${id}" code_hash ${entry.code_hash} differs from ${file} (${record.codeHash})`);
      }
    }
    if (!existsSync(join(ROOT, CONFIG))) {
      fail(`addresses: ${CONFIG} is missing, so the live contract pin cannot be checked`);
      continue;
    }
    const config = readFileSync(join(ROOT, CONFIG), 'utf8');
    const pin = /export const LIVE_FLASH_LIQUIDATOR[^;\n]*?(0x[0-9a-fA-F]{40})/.exec(config);
    if (pin === null) {
      fail(`addresses: ${CONFIG} has no LIVE_FLASH_LIQUIDATOR address`);
    } else if ((pin[1] ?? '').toLowerCase() !== String(entry.address ?? '').toLowerCase()) {
      fail(`addresses: "${id}" address ${entry.address} does not match ${CONFIG} (${pin[1]})`);
    }
  }
  return `${addresses.length} address record(s) keep chain id, block, read time and code hash and match ${CONFIG}`;
}

const baseline = readJson(BASELINE, 'baseline');
const passed = [];

if (baseline !== null && typeof baseline === 'object') {
  if (baseline.version !== 1) fail(`baseline: ${BASELINE} version ${baseline.version}, expected 1`);
  if (!isText(baseline.taken_at) || Number.isNaN(Date.parse(baseline.taken_at))) {
    fail(`baseline: ${BASELINE} needs a valid taken_at time`);
  }
  if (typeof baseline.head !== 'string' || !/^[0-9a-f]{7,40}$/.test(baseline.head)) {
    fail(`baseline: ${BASELINE} needs head as a commit hash`);
  }

  for (const [name, check] of [
    ['figures', checkFigures],
    ['tests', checkTests],
    ['addresses', checkAddresses],
  ]) {
    const before = failures.length;
    const detail = check(baseline);
    if (failures.length === before && detail !== null) passed.push(`PASS ${name}: ${detail}`);
  }
}

if (baseline !== null && typeof baseline === 'object' && passed.length > 0) {
  console.log(
    `stats gate: baseline taken_at ${baseline.taken_at} head ${String(baseline.head ?? '').slice(0, 7)} (${BASELINE})`,
  );
  for (const line of passed) console.log(line);
}

if (failures.length > 0 || baseline === null) {
  for (const message of failures) console.error(`FAIL ${message}`);
  console.error(`stats FAILED: ${failures.length} failure(s), 0 of 3 rules passed`);
  process.exit(1);
}

console.log('stats OK: 3 rules, 0 failed');
