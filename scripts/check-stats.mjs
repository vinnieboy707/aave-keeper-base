#!/usr/bin/env node
/**
 * Stats gate: stored figures keep their four fields, tests do not drift from
 * their stored counts, the stored contract address keeps its chain read, and
 * every address in docs/, data/, README.md and AGENTS.md has a chain read.
 *
 *   npm run check:stats
 *
 * The baseline is `data/stats.json`:
 *
 *   1. figures    every stored figure has a value plus non-empty n, window,
 *                 source and bound, and its source (`file#json.path`) resolves
 *                 to the same value;
 *   2. tests      every suite's file count and test count equal the stored
 *                 baseline: a deleted test, an untracked new test or a lowered
 *                 stored count fails. The unit suite is counted by actually
 *                 registering its tests with a stubbed node:test
 *                 (`--collect-unit`, in a child Node process with the repo's
 *                 tsx loader), so tests generated in loops count too and the
 *                 number is the true pass count of a real npm test run with 0
 *                 fail and 0 skipped. Brain, relay, contracts and audit are
 *                 counted from test( and it( declarations and Solidity
 *                 `function test...` declarations;
 *   3. addresses  every address record has a chain id, block, read time and
 *                 code hash, matches the chain read record it names, and
 *                 matches the live address pin in src/config.ts;
 *   4. provenance `data/address-provenance.json` validates every chain read
 *                 (chain id, named block, block hash, UTC and California read
 *                 times, RPC host, method) and every address entry
 *                 `[chain_id, kind, code_bytes, what]`, then scans every file
 *                 under docs/ and data/ plus README.md and AGENTS.md. An
 *                 address that has neither a chain read entry nor a
 *                 known_non_wallet mark with a reason fails;
 *   5. criticality criticality.json declares the same unit test count and
 *                 file count as data/stats.json in its data/stats.json entry
 *                 (`declares.unit_tests` and `declares.unit_files`). A missing
 *                 declaration or a different number fails loudly.
 *
 * Read only: it reads repository files and writes nothing. It needs no
 * network and no environment variable. The unit count spawns Node with the
 * repository's tsx loader from node_modules (run npm ci first) and imports the
 * test files with test bodies stubbed out; it cannot pass without tsx.
 * It prints no key or token.
 *
 * Exit 0 prints the baseline stamp and one PASS line per rule. Exit 1 lists
 * every failure and names the rule, the field and both values it compared.
 */
import { spawnSync } from 'node:child_process';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const ROOT = process.cwd();
const BASELINE = 'data/stats.json';
const CONFIG = 'src/config.ts';
const CRITICALITY = 'criticality.json';
const CHAINS = 'src/chains.ts';
const PROVENANCE = 'data/address-provenance.json';
const PROVENANCE_SCOPE = ['docs', 'data'];
const ADDRESS_RE = /0x[0-9a-fA-F]{40}(?![0-9a-fA-F])/g;
const PROVENANCE_KINDS = new Set([
  'wallet', 'contract', 'router', 'token', 'pool', 'lending-pool', 'vault', 'factory', 'oracle',
  'quoter', 'pool-manager', 'beacon', 'implementation', 'executor', 'a-token', 'debt-token',
  'comet', 'proxy', 'bridge', 'zero-address', 'burn-address', 'example', 'delegated-wallet',
  'no-code',
]);
const PROVENANCE_NO_CODE_KINDS = new Set(['wallet', 'zero-address', 'burn-address', 'example', 'no-code']);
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

/**
 * Count the unit tests the runner actually registers, in a child process with
 * `node:test` stubbed out, so loop-generated tests are counted and a test body
 * never runs. Returns null after recording a failure when the child fails.
 */
function countRegisteredUnitTests(dir) {
  const full = join(ROOT, dir);
  if (!existsSync(full)) return { files: 0, declared: 0 };
  let tsx;
  try {
    tsx = import.meta.resolve('tsx');
  } catch (err) {
    fail(`tests: unit registered count needs the tsx loader from node_modules (run npm ci): ${err.message}`);
    return null;
  }
  const result = spawnSync(
    process.execPath,
    ['--import', tsx, fileURLToPath(import.meta.url), '--collect-unit', dir],
    { cwd: ROOT, encoding: 'utf8', timeout: 120000, maxBuffer: 16 * 1024 * 1024 },
  );
  if (result.error) {
    fail(`tests: unit registered count failed to start: ${result.error.message}`);
    return null;
  }
  if (result.status !== 0) {
    const why = String(result.stderr ?? '').trim().split('\n').slice(-3).join(' | ');
    fail(`tests: unit registered count failed (exit ${result.status}${result.signal ? `, signal ${result.signal}` : ''}): ${why}`);
    return null;
  }
  const line = String(result.stdout ?? '').trim().split('\n').filter((row) => row.startsWith('{')).pop();
  let parsed = null;
  if (line !== undefined) {
    try {
      parsed = JSON.parse(line);
    } catch (err) {
      fail(`tests: unit registered count returned unreadable JSON (${err instanceof Error ? err.message : String(err)}): ${JSON.stringify(line.slice(0, 160))}`);
      return null;
    }
  }
  if (
    parsed === null ||
    !Number.isInteger(parsed.files) ||
    !Number.isInteger(parsed.tests) ||
    parsed.files < 0 ||
    parsed.tests < 0
  ) {
    fail(`tests: unit registered count returned no usable count (stdout: ${JSON.stringify(String(result.stdout ?? '').slice(-160))})`);
    return null;
  }
  return { files: parsed.files, declared: parsed.tests };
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
    const current = suite === 'unit' ? countRegisteredUnitTests(spec.dir) : countDeclared(spec.dir, spec);
    if (current === null) continue;
    if (current.declared < floor.declared) {
      fail(
        `tests: ${suite} real count ${current.declared} is below declared ${floor.declared} in data/stats.json (${spec.dir}); the declared count and the real run disagree`,
      );
    } else if (current.declared > floor.declared) {
      fail(
        `tests: ${suite} real count ${current.declared} is above declared ${floor.declared} in data/stats.json; update data/stats.json so the count is tracked (a stored test count cannot be lowered or left stale)`,
      );
    }
    if (current.files < floor.files) {
      fail(
        `tests: ${suite} real files ${current.files} is below declared ${floor.files} in data/stats.json (${spec.dir}); the declared count and the real run disagree`,
      );
    } else if (current.files > floor.files) {
      fail(
        `tests: ${suite} real files ${current.files} is above declared ${floor.files} in data/stats.json; update data/stats.json so the count is tracked (a stored test count cannot be lowered or left stale)`,
      );
    }
    parts.push(`${suite} ${current.declared}==${floor.declared} declared, ${current.files}==${floor.files} files`);
  }
  return parts.join('; ');
}

function checkCriticality(baseline) {
  const doc = readJson(CRITICALITY, 'criticality');
  if (doc === null || typeof doc !== 'object') return null;
  const unit = baseline.tests && typeof baseline.tests === 'object' ? baseline.tests.unit : null;
  if (!unit || !Number.isInteger(unit.declared) || !Number.isInteger(unit.files)) {
    fail('criticality: data/stats.json tests.unit needs integer declared and files to compare');
    return null;
  }
  const files = Array.isArray(doc.files) ? doc.files : null;
  if (files === null) {
    fail(`criticality: ${CRITICALITY} needs a files array`);
    return null;
  }
  const entry = files.find((row) => row && row.path === 'data/stats.json');
  if (entry === undefined) {
    fail(`criticality: ${CRITICALITY} has no entry for data/stats.json, so the unit count is not declared there`);
    return null;
  }
  const declares = entry.declares && typeof entry.declares === 'object' && !Array.isArray(entry.declares) ? entry.declares : null;
  if (declares === null) {
    fail(`criticality: ${CRITICALITY} data/stats.json entry needs declares.unit_tests and declares.unit_files`);
    return null;
  }
  const before = failures.length;
  if (!Number.isInteger(declares.unit_tests) || declares.unit_tests <= 0) {
    fail(`criticality: ${CRITICALITY} declares.unit_tests must be a positive integer, got ${JSON.stringify(declares.unit_tests)}`);
  }
  if (!Number.isInteger(declares.unit_files) || declares.unit_files <= 0) {
    fail(`criticality: ${CRITICALITY} declares.unit_files must be a positive integer, got ${JSON.stringify(declares.unit_files)}`);
  }
  if (Number.isInteger(declares.unit_tests) && declares.unit_tests !== unit.declared) {
    fail(
      `criticality: ${CRITICALITY} declares unit tests ${declares.unit_tests}, data/stats.json declares ${unit.declared}; they must agree`,
    );
  }
  if (Number.isInteger(declares.unit_files) && declares.unit_files !== unit.files) {
    fail(
      `criticality: ${CRITICALITY} declares unit files ${declares.unit_files}, data/stats.json declares ${unit.files}; they must agree`,
    );
  }
  if (failures.length !== before) return null;
  return `${CRITICALITY} declares the same unit count as data/stats.json (${declares.unit_tests} tests, ${declares.unit_files} files)`;
}

function checkProvenance() {
  const doc = readJson(PROVENANCE, 'provenance');
  if (doc === null || typeof doc !== 'object') return null;
  const before = failures.length;
  if (doc.version !== 1) fail(`provenance: ${PROVENANCE} version ${doc.version}, expected 1`);
  const reads = doc.reads && typeof doc.reads === 'object' && !Array.isArray(doc.reads) ? doc.reads : null;
  if (reads === null) {
    fail(`provenance: ${PROVENANCE} needs a reads object`);
  } else {
    const chainKeys = Object.keys(reads);
    if (chainKeys.length === 0) fail(`provenance: ${PROVENANCE} holds no chain reads`);
    for (const [key, rd] of Object.entries(reads)) {
      const id = `reads["${key}"]`;
      if (!rd || typeof rd !== 'object') {
        fail(`provenance: ${id} is not an object`);
        continue;
      }
      if (!Number.isInteger(rd.chain_id) || String(rd.chain_id) !== key) {
        fail(`provenance: ${id} chain_id ${rd.chain_id} does not match its key`);
      }
      if (!Number.isInteger(rd.block) || rd.block <= 0) {
        fail(`provenance: ${id} needs a positive integer block`);
      }
      if (!isHex(rd.block_hash, 64)) fail(`provenance: ${id} needs block_hash as 0x + 64 hex characters`);
      if (!isText(rd.block_time_utc) || Number.isNaN(Date.parse(rd.block_time_utc))) {
        fail(`provenance: ${id} needs a valid block_time_utc time`);
      }
      if (!isText(rd.read_at_utc) || Number.isNaN(Date.parse(rd.read_at_utc))) {
        fail(`provenance: ${id} needs a valid read_at_utc time`);
      }
      if (!isText(rd.read_at_pt)) fail(`provenance: ${id} needs a California read_at_pt time`);
      if (!isText(rd.rpc_host) && !(Array.isArray(rd.rpc_hosts) && rd.rpc_hosts.length > 0 && rd.rpc_hosts.every(isText))) {
        fail(`provenance: ${id} needs an rpc_host or rpc_hosts host`);
      }
      if (!isText(rd.method)) fail(`provenance: ${id} needs a method`);
    }
  }
  if (doc.known_non_wallet !== undefined && (doc.known_non_wallet === null || typeof doc.known_non_wallet !== 'object' || Array.isArray(doc.known_non_wallet))) {
    fail(`provenance: ${PROVENANCE} known_non_wallet must be an object`);
  }
  const known = doc.known_non_wallet && typeof doc.known_non_wallet === 'object' && !Array.isArray(doc.known_non_wallet) ? doc.known_non_wallet : {};
  for (const [addr, reason] of Object.entries(known)) {
    if (!/^0x[0-9a-f]{40}$/.test(addr)) {
      fail(`provenance: known_non_wallet key ${addr} must be 0x + 40 lowercase hex characters`);
    }
    if (!isText(reason)) fail(`provenance: known_non_wallet ${addr} needs a non-empty reason`);
  }
  let table = null;
  if (doc.addresses && typeof doc.addresses === 'object' && !Array.isArray(doc.addresses)) {
    table = doc.addresses;
  } else {
    fail(`provenance: ${PROVENANCE} needs an addresses object`);
  }
  let total = 0;
  if (table !== null) {
    total = Object.keys(table).length;
    if (total === 0) fail(`provenance: ${PROVENANCE} holds no addresses, so the rule proves nothing`);
    for (const [addr, rec] of Object.entries(table)) {
      if (!/^0x[0-9a-f]{40}$/.test(addr)) {
        fail(`provenance: addresses key ${addr} must be 0x + 40 lowercase hex characters`);
        continue;
      }
      if (!Array.isArray(rec) || rec.length !== 4) {
        fail(`provenance: address ${addr} must be [chain_id, kind, code_bytes, what]`);
        continue;
      }
      const [chainId, kind, codeBytes, what] = rec;
      if (!Number.isInteger(chainId) || reads === null || !Object.hasOwn(reads, String(chainId))) {
        fail(`provenance: address ${addr} names chain ${chainId}, which has no chain read`);
      }
      if (!isText(kind) || !PROVENANCE_KINDS.has(kind)) {
        fail(`provenance: address ${addr} has kind ${JSON.stringify(kind)}; allowed kinds are ${[...PROVENANCE_KINDS].join(', ')}`);
      }
      if (!Number.isInteger(codeBytes) || codeBytes < 0) {
        fail(`provenance: address ${addr} needs code_bytes as a non-negative integer`);
      } else if (typeof kind === 'string' && PROVENANCE_KINDS.has(kind)) {
        if (PROVENANCE_NO_CODE_KINDS.has(kind) && codeBytes !== 0) {
          fail(`provenance: address ${addr} kind ${kind} must have code_bytes 0, got ${codeBytes}`);
        }
        if (!PROVENANCE_NO_CODE_KINDS.has(kind) && codeBytes <= 0) {
          fail(`provenance: address ${addr} kind ${kind} must have code_bytes above 0, got ${codeBytes}`);
        }
      }
      if (!isText(what)) fail(`provenance: address ${addr} needs a non-empty description`);
    }
  }
  const scanned = [];
  const walk = (dir) => {
    for (const entry of readdirSync(join(ROOT, dir), { withFileTypes: true })) {
      const rel = `${dir}/${entry.name}`;
      if (entry.isDirectory()) walk(rel);
      else if (entry.isFile()) scanned.push(rel);
    }
  };
  for (const base of PROVENANCE_SCOPE) {
    if (existsSync(join(ROOT, base))) walk(base);
  }
  for (const file of ['README.md', 'AGENTS.md']) {
    if (existsSync(join(ROOT, file))) scanned.push(file);
  }
  const missing = new Map();
  let filesWithAddress = 0;
  for (const file of scanned) {
    if (file === PROVENANCE) continue;
    const text = readFileSync(join(ROOT, file), 'utf8');
    const found = text.match(ADDRESS_RE);
    if (found === null) continue;
    filesWithAddress += 1;
    for (const raw of found) {
      const addr = raw.toLowerCase();
      if (table !== null && Object.hasOwn(table, addr)) continue;
      if (Object.hasOwn(known, addr)) continue;
      if (!missing.has(addr)) missing.set(addr, []);
      const list = missing.get(addr);
      if (!list.includes(file)) list.push(file);
    }
  }
  for (const [addr, list] of missing) {
    fail(
      `provenance: address ${addr} in ${list.join(', ')} has no chain read in ${PROVENANCE} (add a chain read or mark it known_non_wallet with a reason)`,
    );
  }
  if (failures.length !== before) return null;
  return `${total} addresses in ${filesWithAddress} files keep a chain read at a named block (${Object.keys(known).length} known non-wallet marks); new addresses without a read fail`;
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
    if (entry.chain_id === 8453) {
      const config = readFileSync(join(ROOT, CONFIG), 'utf8');
      const pin = /export const LIVE_FLASH_LIQUIDATOR[^;\n]*?(0x[0-9a-fA-F]{40})/.exec(config);
      if (pin === null) {
        fail(`addresses: ${CONFIG} has no LIVE_FLASH_LIQUIDATOR address`);
      } else if ((pin[1] ?? '').toLowerCase() !== String(entry.address ?? '').toLowerCase()) {
        fail(`addresses: "${id}" address ${entry.address} does not match ${CONFIG} (${pin[1]})`);
      }
    } else {
      if (!existsSync(join(ROOT, CHAINS))) {
        fail(`addresses: ${CHAINS} is missing, so the chain-${entry.chain_id} contract pin cannot be checked`);
        continue;
      }
      const chains = readFileSync(join(ROOT, CHAINS), 'utf8');
      const pin = new RegExp(`flashLiquidator:\\s*'(0x[0-9a-fA-F]{40})'`, 'g');
      const pins = [...chains.matchAll(pin)].map((match) => (match[1] ?? '').toLowerCase());
      if (!pins.includes(String(entry.address ?? '').toLowerCase())) {
        fail(`addresses: "${id}" address ${entry.address} does not match any flashLiquidator entry in ${CHAINS}`);
      }
    }
  }
  return `${addresses.length} address record(s) keep chain id, block, read time and code hash and match ${CONFIG} or ${CHAINS}`;
}

const RULES = [
  ['figures', checkFigures],
  ['tests', checkTests],
  ['addresses', checkAddresses],
  ['provenance', checkProvenance],
  ['criticality', checkCriticality],
];

/** `--collect-unit <dir>`: register every unit test with node:test stubbed and print the count. */
async function collectUnitMode(dir) {
  const write = process.stdout.write.bind(process.stdout);
  const { registerHooks } = await import('node:module');
  const stub = `data:text/javascript,${encodeURIComponent(`
    const g = globalThis;
    const noop = () => {};
    const count = (name, opts, fn) => {
      const fn2 = typeof opts === 'function' ? opts : fn;
      if (typeof fn2 === 'function') g.__unitTests = (g.__unitTests ?? 0) + 1;
    };
    const make = () => {
      const t = count;
      t.skip = noop;
      t.todo = noop;
      t.only = count;
      return t;
    };
    export const test = make();
    export const it = make();
    export const describe = (name, fn) => { if (typeof fn === 'function') fn(); };
    describe.skip = noop;
    describe.todo = noop;
    describe.only = describe;
    export const suite = describe;
    export const before = noop;
    export const after = noop;
    export const beforeEach = noop;
    export const afterEach = noop;
    export default test;
  `)}`;
  registerHooks({
    resolve(spec, context, next) {
      if (spec === 'node:test' && !String(context.parentURL ?? '').startsWith('data:')) {
        return { url: stub, shortCircuit: true };
      }
      return next(spec, context);
    },
  });
  globalThis.__unitTests = 0;
  const mod = await import(stub);
  globalThis.test = mod.test;
  globalThis.it = mod.it;
  globalThis.describe = mod.describe;
  globalThis.suite = mod.suite;
  const full = join(ROOT, dir);
  const files = existsSync(full) ? readdirSync(full).filter((name) => /\.test\.ts$/.test(name)).sort() : [];
  const failures = [];
  const original = { log: console.log, info: console.info, warn: console.warn, error: console.error };
  const quiet = () => {};
  console.log = quiet;
  console.info = quiet;
  console.warn = quiet;
  console.error = quiet;
  try {
    for (const name of files) {
      try {
        await import(pathToFileURL(join(full, name)).href);
      } catch (err) {
        // strict: every import failure is recorded in failures, printed to stderr and exits 1
        failures.push(`${name}: ${err instanceof Error ? err.message : String(err)}`);
      }
    }
  } finally {
    Object.assign(console, original);
  }
  for (const message of failures) write(`collect-unit import failed: ${message}\n`, () => {});
  write(`${JSON.stringify({ files: files.length, tests: failures.length === 0 ? globalThis.__unitTests : -1 })}\n`, () => {});
  if (failures.length > 0) process.exit(1);
}

if (process.argv.includes('--collect-unit')) {
  const at = process.argv.indexOf('--collect-unit');
  await collectUnitMode(process.argv[at + 1] ?? 'tests');
} else {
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

    for (const [name, check] of RULES) {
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
    console.error(`stats FAILED: ${failures.length} failure(s), 0 of ${RULES.length} rules passed`);
    process.exit(1);
  }

  console.log(`stats OK: ${RULES.length} rules, 0 failed`);
}
