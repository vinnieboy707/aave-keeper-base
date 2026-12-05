#!/usr/bin/env node
/**
 * Strict mode, as a machine check rather than a promise.
 *
 *   npm run check:strict
 *
 * Every rule in strictness.json is read from the file and compared with what is
 * actually in the tree. A catch that ends in silence, a suppression comment, a
 * leftover task marker, an untyped escape, a cast through `unknown`, a
 * `process.exit` outside the entry point, or a missing fatal handler is a
 * failure — not a warning — because the whole
 * point is that nothing gets to be "noticed later by a human".
 *
 * It is offline and read-only. The one thing it respects is an explicit
 * `// strict: <reason>` marker inside (or on) a catch: a deliberate degradation
 * still has to say why, in the file, where the next reader will see it.
 */
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';

const failures = [];
const fail = (message) => failures.push(message);

const strictness = JSON.parse(readFileSync('strictness.json', 'utf8'));

/** Source that can move money or stop the process. */
function sources(dir = 'src', out = []) {
  for (const name of readdirSync(dir)) {
    const full = join(dir, name);
    if (statSync(full).isDirectory()) sources(full, out);
    else if (name.endsWith('.ts')) out.push(full);
  }
  return out;
}

/**
 * Operational scripts are type- and error-checked by the same rules, including
 * the `.mjs` gates: a build gate that swallows an error is how a repository
 * starts reporting a clean tree it never read.
 */
function scriptSources() {
  return readdirSync('scripts')
    .filter((name) => name.endsWith('.ts') || name.endsWith('.mjs'))
    .map((name) => join('scripts', name));
}

const checkedFiles = [...sources(), ...scriptSources()];
const read = (file) => readFileSync(file, 'utf8');
const lines = (file) => read(file).split('\n');

// 1. The policy itself -------------------------------------------------------------
if (strictness.version !== 1) fail(`strictness.json version ${strictness.version}, expected 1`);
if (strictness.mode !== 'strict') fail(`strictness.json mode is "${strictness.mode}", expected "strict"`);
if (strictness.failClosed !== true) fail('strictness.json failClosed must be true');
for (const name of [
  'requireFatalHandlers',
  'requireAuditOnFatal',
  'requireHaltOnFatal',
  'requireAlertOnFatal',
]) {
  if (strictness[name] !== true) fail(`strictness.json ${name} must be true`);
}
if (!Number.isInteger(strictness.alertTimeoutMs) || strictness.alertTimeoutMs < 100 || strictness.alertTimeoutMs > 30_000) {
  fail(`strictness.json alertTimeoutMs must be an integer 100..30000, got ${strictness.alertTimeoutMs}`);
}

// 2. Every catch records, rethrows, or states why it does not ----------------------
// A `catch` is one of the few places an error can disappear. The window below
// covers a one-line catch and a small block; a longer block must still name its
// reason with the marker.
const RECORDED = [
  /\bthrow\b/,
  /\blog\./,
  /\bnotify\(/,
  /\bappendAudit\(/,
  /\bsaveState\(/,
  /\bchecks\.push\(/,
  /\bcheck\(/,
  /\brecord\(/,
  /\bscanNote =/,
  /\bnote\.push\(/,
  /\bhandleFatal\(/,
  /\bconsole\./,
  /\bfail\(/,
  /\bskipped \+=/,
  /\bfailed \+=/,
  /\bok: false/,
  /\berror:/,
  /\bwarn\(/,
  /\/\/\s*strict:/,
];
let silentCatches = 0;
let reviewed = 0;
for (const file of checkedFiles) {
  const text = lines(file);
  for (let index = 0; index < text.length; index += 1) {
    // Only real syntax: the keyword followed by an opening paren or a bare
    // brace. The word also appears in prose, and prose is not an error that can
    // be swallowed.
    if (!/\bcatch\b\s*[({]/.test(text[index])) continue;
    // A marker sits immediately above the catch it reviews, so look back too.
    const window = text.slice(Math.max(0, index - 3), index + 10).join('\n');
    if (RECORDED.some((pattern) => pattern.test(window))) {
      if (/\/\/\s*strict:/.test(window)) reviewed += 1;
      continue;
    }
    silentCatches += 1;
    fail(`${file}:${index + 1} catch records nothing — log it, rethrow it, or write "// strict: <reason>"`);
  }
}
if (silentCatches !== strictness.catchesWithoutRecord) {
  fail(`catchesWithoutRecord is ${strictness.catchesWithoutRecord}, found ${silentCatches}`);
}
// Every reviewed degradation is a number in policy: a new `// strict:` marker
// cannot appear without a deliberate edit to strictness.json.
if (reviewed !== strictness.reviewedDegradations) {
  fail(`reviewedDegradations is ${strictness.reviewedDegradations}, found ${reviewed}`);
}

// 3. No suppression comments ------------------------------------------------------
// Assembled from fragments for the same reason as the patterns above.
const suppression = new RegExp(['@ts-', 'ignore|@ts-', 'expect-error|eslint-', 'disable|ts-', 'nocheck'].join(''));
let suppressions = 0;
for (const file of checkedFiles) {
  lines(file).forEach((line, index) => {
    if (suppression.test(line)) {
      suppressions += 1;
      fail(`${file}:${index + 1} suppresses a diagnostic (${line.trim()})`);
    }
  });
}
if (suppressions !== strictness.suppressions) {
  fail(`suppressions is ${strictness.suppressions}, found ${suppressions}`);
}

// 4. No promise of work left in the code -------------------------------------------
// The tokens live in strictness.json so this file does not contain the words it
// searches for. strictness.json defines them, so it is the one file exempt from
// the scan; every other file, including this checker, is scanned.
const markers = strictness.forbiddenMarkers;
if (!Array.isArray(markers) || markers.length === 0) fail('strictness.json has no forbiddenMarkers');
if (!markers.every((marker) => typeof marker === 'string' && /^[A-Z]{3,8}$/.test(marker))) {
  fail('strictness.json forbiddenMarkers must be 3-8 uppercase letters each');
}
const todo = new RegExp(`\\b(${markers.join('|')})\\b`);
let todos = 0;
for (const file of [...checkedFiles, 'package.json', 'policy.json', 'criticality.json']) {
  if (!existsSync(file)) continue;
  lines(file).forEach((line, index) => {
    if (todo.test(line)) {
      todos += 1;
      fail(`${file}:${index + 1} carries a forbidden task marker (${line.trim()})`);
    }
  });
}
if (todos !== strictness.todoMarkers) fail(`todoMarkers is ${strictness.todoMarkers}, found ${todos}`);

// 5. Nothing untyped in the money path --------------------------------------------
// Both patterns are assembled from fragments so this file does not match its
// own rule: the untyped-escape check and the cast-through-unknown check.
const UNTYPED = new RegExp([':', '\\s*any\\b|<', 'any>|as ', 'any\\b'].join(''), 'g');
const THROUGH_UNKNOWN = new RegExp(['as ', 'unknown', ' as'].join(''), 'g');
let anys = 0;
let unknownCasts = 0;
for (const file of checkedFiles) {
  const text = read(file);
  for (const match of text.matchAll(UNTYPED)) {
    anys += 1;
    fail(`${file} uses an untyped escape (${match[0].trim()})`);
  }
  for (const match of text.matchAll(THROUGH_UNKNOWN)) {
    unknownCasts += 1;
    fail(`${file} casts through unknown (${match[0]}) — narrow it or decode it properly`);
  }
}
if (anys !== strictness.anyInSource) fail(`anyInSource is ${strictness.anyInSource}, found ${anys}`);
if (unknownCasts !== strictness.unknownCastsInSource) {
  fail(`unknownCastsInSource is ${strictness.unknownCastsInSource}, found ${unknownCasts}`);
}

// 5b. Test doubles are counted, not open --------------------------------------------
// tests/ stands in for viem's client and wallet types, which cannot be built
// structurally. The count is pinned in strictness.json, so a new cast in a test
// fails the gate even though the existing ones are accepted: the hatch is not open.
let testDoubles = 0;
for (const file of sources('tests')) {
  const text = read(file);
  for (const match of text.matchAll(THROUGH_UNKNOWN)) {
    testDoubles += 1;
    if (!/^tests\/[a-z0-9-]+\.test\.ts$/.test(file)) fail(`${file} casts through unknown outside a test file`);
  }
  for (const match of text.matchAll(UNTYPED)) fail(`${file} uses an untyped escape (${match[0].trim()})`);
}
if (testDoubles !== strictness.testDoubles) {
  fail(`testDoubles is ${strictness.testDoubles}, found ${testDoubles}`);
}

// 6. Only the entry point may end the process -------------------------------------
let exits = 0;
for (const file of sources()) {
  if (file === join('src', 'index.ts')) continue;
  lines(file).forEach((line, index) => {
    if (!/process\.exit\s*\(/.test(line)) return;
    exits += 1;
    fail(`${file}:${index + 1} calls process.exit outside the entry point — return or throw instead`);
  });
}
if (exits !== strictness.processExitOutsideEntrypoint) {
  fail(`processExitOutsideEntrypoint is ${strictness.processExitOutsideEntrypoint}, found ${exits}`);
}

// 7. The fatal path exists, and does all four things ------------------------------
if (strictness.requireFatalHandlers) {
  const index = read('src/index.ts');
  if (!index.includes('installFatalHandlers(')) {
    fail('src/index.ts never installs the fatal handlers — an uncaught crash would stop silently');
  }
  const fatal = read('src/fatal.ts');
  if (strictness.requireAuditOnFatal && !fatal.includes('sink.audit(')) fail('src/fatal.ts does not audit a fatal error');
  if (strictness.requireHaltOnFatal && !fatal.includes('sink.halt(')) fail('src/fatal.ts does not persist a halt');
  if (strictness.requireAlertOnFatal && !fatal.includes('sink.alert(')) fail('src/fatal.ts does not alert');
  if (!fatal.includes('sink.exit(1)')) fail('src/fatal.ts does not exit non-zero');

  const declared = /DEFAULT_ALERT_TIMEOUT_MS\s*=\s*(\d+)/.exec(fatal)?.[1];
  if (declared === undefined) fail('src/fatal.ts has no DEFAULT_ALERT_TIMEOUT_MS constant to compare with policy');
  else if (Number(declared) !== strictness.alertTimeoutMs) {
    fail(`src/fatal.ts alert timeout is ${declared}ms, policy says ${strictness.alertTimeoutMs}ms`);
  }
}

// Report ---------------------------------------------------------------------------
if (failures.length > 0) {
  console.error(`\n${failures.length} strict-mode violation(s):`);
  for (const message of failures) console.error(`- ${message}`);
  process.exitCode = 1;
} else {
  console.log(
    `strict OK: ${checkedFiles.length} files (src + scripts, .ts and .mjs) + ${sources('tests').length} test files, 0 silent catches, 0 suppressions, 0 task markers, 0 untyped escapes, ${strictness.testDoubles} counted test doubles, fatal handlers installed`,
  );
}
