#!/usr/bin/env node
// PURPOSE: Operator script that runs strict check for aave-keeper-base.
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
import { dirname, join } from 'node:path';
import ts from 'typescript';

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
// The test is the handler text only: the brace-balanced `catch` block, or the
// `.catch(...)` callback body. The old window looked at 13 lines around the
// keyword, so a log three lines above or a marker ten lines below let a silent
// handler pass. A `// strict:` marker counts only when it is attached to the
// handler: inside it, on the line where it ends, or directly above it.
const RECORDED = [
  /\bthrow\b/,
  /\blog\./,
  /\blog\(/,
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
  /[{(,]\s*error\s*:/,
  /\bwarn\(/,
  // Explicit failure channels: a push into a list named for failures, a
  // named failure-state assignment that a later line prints or throws, a
  // failure counter, or a helper whose whole job is to log the failure.
  /\b(?:errors|failures|problems|readFailures|accountFailures|reserveFailures|badLines|skipped|tried|quoteFailures|rpcLog|excluded|chunkFailures|staleTerms|undefinedTerms|state\.failures)\.push\(/,
  /\b(?:lastError|last|preflightError|configError|deployError|keeperSignerError|readError|sourceError|spawnError|failedRows|failure|failureRefusal|quoteFailures|readFailures)\s*=/,
  /\b(?:counters\.[A-Za-z]+|failures|readFailures|poolReadFailures|quoteFailures|chunkFailures|priceFailed|reserveFailed|failed\.count)\s*\+=/,
  /\b(?:noteFailure|lost|fileRefusedAttempt)\(/,
  // An explicit refusal or reason field returned to the caller is a record.
  /\b(?:reason|refusal)\s*[:=]/,
  /\/\/\s*strict:/,
];
const STRICT_MARKER = /\/\/\s*strict:/;
// A failure path must not turn a failed read into zero, an empty string or a
// false success unless the fallback is a reviewed degradation with its reason.
const SILENT_FALLBACK = /(?:\breturn\s+|=>\s*)(?:0n|0|''|""|undefined|false)\s*(?:[;,)}]|$)/m;
let silentCatches = 0;
let silentFallbacks = 0;
let unawaitedPromises = 0;
let droppedEmitResults = 0;
let reviewed = 0;
const lineOf = (sourceFile, index) => sourceFile.getLineAndCharacterOfPosition(index).line + 1;
const strictLine = (line) => /^\s*\/\/\s*strict:/.test(line);

/** True when a `// strict:` marker is attached to this handler. */
function attachedStrict(source, sourceFile, start, end, lines) {
  if (end >= start && STRICT_MARKER.test(source.slice(start, end + 1))) return true;
  const endAt = sourceFile.getLineAndCharacterOfPosition(end);
  if (STRICT_MARKER.test((lines[endAt.line] ?? '').slice(endAt.character + 1))) return true;
  const startAt = sourceFile.getLineAndCharacterOfPosition(start);
  return startAt.line > 0 && strictLine(lines[startAt.line - 1] ?? '');
}

/** True when the statement line, or the line directly above it, carries the marker. */
function markerOnLine(sourceFile, lines, index) {
  const at = sourceFile.getLineAndCharacterOfPosition(index);
  if (STRICT_MARKER.test(lines[at.line] ?? '')) return true;
  return at.line > 0 && strictLine(lines[at.line - 1] ?? '');
}

/** Names of functions in one file declared async or annotated to return a Promise. */
function promiseNamesIn(sourceFile) {
  const names = new Set();
  const isAsync = (node) => node.modifiers?.some((m) => m.kind === ts.SyntaxKind.AsyncKeyword) === true;
  const returnsPromise = (type) => type !== undefined && /^Promise\b/.test(type.getText(sourceFile));
  const visit = (node) => {
    if (ts.isFunctionDeclaration(node) && node.name !== undefined && (isAsync(node) || returnsPromise(node.type))) {
      names.add(node.name.text);
    } else if (ts.isVariableDeclaration(node) && ts.isIdentifier(node.name) && node.initializer !== undefined) {
      const init = node.initializer;
      if (
        (ts.isArrowFunction(init) || ts.isFunctionExpression(init)) &&
        (isAsync(init) || returnsPromise(init.type ?? node.type))
      ) {
        names.add(node.name.text);
      }
    }
    ts.forEachChild(node, visit);
  };
  visit(sourceFile);
  return names;
}

const promiseNamesCache = new Map();
function promiseNamesFor(file) {
  if (!promiseNamesCache.has(file)) {
    const source = read(file);
    const sourceFile = ts.createSourceFile(
      file,
      source,
      ts.ScriptTarget.Latest,
      true,
      file.endsWith('.mjs') ? ts.ScriptKind.JS : ts.ScriptKind.TS,
    );
    promiseNamesCache.set(file, promiseNamesIn(sourceFile));
  }
  return promiseNamesCache.get(file);
}

/** Promise-returning names imported from a local relative module. */
function importedPromiseNames(file, sourceFile) {
  const names = new Set();
  for (const statement of sourceFile.statements) {
    if (!ts.isImportDeclaration(statement) || !ts.isStringLiteral(statement.moduleSpecifier)) continue;
    const spec = statement.moduleSpecifier.text;
    if (!spec.startsWith('.')) continue;
    const resolved = join(dirname(file), spec);
    const target = [resolved.replace(/\.js$/, '.ts'), resolved, `${resolved}.ts`].find(
      (candidate) => candidate.endsWith('.ts') && existsSync(candidate),
    );
    if (target === undefined) continue;
    const imported = promiseNamesFor(target);
    const bindings = statement.importClause?.namedBindings;
    if (bindings !== undefined && ts.isNamedImports(bindings)) {
      for (const element of bindings.elements) {
        if (imported.has((element.propertyName ?? element.name).text)) names.add(element.name.text);
      }
    }
  }
  return names;
}

for (const file of checkedFiles) {
  const source = read(file);
  const textLines = source.split('\n');
  const sourceFile = ts.createSourceFile(
    file,
    source,
    ts.ScriptTarget.Latest,
    true,
    file.endsWith('.mjs') ? ts.ScriptKind.JS : ts.ScriptKind.TS,
  );

  const promiseCallNames = new Set([...promiseNamesFor(file), ...importedPromiseNames(file, sourceFile)]);
  const okChecked = new Set();
  const collectOkChecks = (node) => {
    if (ts.isPropertyAccessExpression(node) && node.name.text === 'ok' && ts.isIdentifier(node.expression)) {
      okChecked.add(node.expression.text);
    }
    ts.forEachChild(node, collectOkChecks);
  };
  collectOkChecks(sourceFile);

  const checkHandler = (start, end) => {
    const handler = source.slice(start, end + 1);
    const marker = attachedStrict(source, sourceFile, start, end, textLines);
    const at = `${file}:${lineOf(sourceFile, start)}`;
    // A handler that records its failure is not a degradation, even when an old
    // marker sits on it: the marker is a redundant excuse and fails the gate.
    // The strict marker itself is not evidence of recording.
    const records = RECORDED.filter((pattern) => pattern.source !== STRICT_MARKER.source);
    if (records.some((pattern) => pattern.test(handler))) {
      if (marker) fail(`${at} carries a "// strict:" marker on a handler that already records — remove the marker`);
      return;
    }
    if (marker) {
      reviewed += 1;
      return;
    }
    if (SILENT_FALLBACK.test(handler)) {
      silentFallbacks += 1;
      fail(`${at} catch returns a silent fallback (0, 0n, '', undefined or false) — record it or write "// strict: <reason>"`);
    } else {
      silentCatches += 1;
      fail(`${at} catch records nothing — log it, rethrow it, or write "// strict: <reason>"`);
    }
  };

  const visit = (node) => {
    if (ts.isCatchClause(node)) {
      checkHandler(node.getStart(sourceFile), node.end - 1);
    } else if (
      ts.isCallExpression(node) &&
      ts.isPropertyAccessExpression(node.expression) &&
      node.expression.name.text === 'catch'
    ) {
      checkHandler(node.expression.name.getStart(sourceFile) - 1, node.end - 1);
    } else if (ts.isVoidExpression(node)) {
      // `void call(...)` drops a promise result unless the chain has a .catch.
      const expr = node.expression;
      const callee = ts.isCallExpression(expr) ? expr : undefined;
      const isCall = callee !== undefined || (ts.isParenthesizedExpression(expr) && ts.isCallExpression(expr.expression));
      if (isCall && !/\.catch\s*\(/.test(source.slice(expr.getStart(sourceFile), expr.end))) {
        const at = `${file}:${lineOf(sourceFile, node.getStart(sourceFile))}`;
        if (markerOnLine(sourceFile, textLines, node.getStart(sourceFile))) reviewed += 1;
        else if (callee !== undefined && ts.isIdentifier(callee.expression) && callee.expression.text === 'emit') {
          droppedEmitResults += 1;
          fail(`${at} emit result is dropped — check ok and record a failure, or write "// strict: <reason>"`);
        } else {
          unawaitedPromises += 1;
          fail(`${at} un-awaited promise drops its failure — await it, add .catch(record), or write "// strict: <reason>"`);
        }
      }
    } else if (ts.isExpressionStatement(node)) {
      let expression = node.expression;
      if (ts.isAwaitExpression(expression)) expression = expression.expression;
      if (
        ts.isCallExpression(expression) &&
        ts.isIdentifier(expression.expression) &&
        expression.expression.text === 'emit'
      ) {
        const at = `${file}:${lineOf(sourceFile, node.getStart(sourceFile))}`;
        if (markerOnLine(sourceFile, textLines, node.getStart(sourceFile))) reviewed += 1;
        else {
          droppedEmitResults += 1;
          fail(`${at} emit result is dropped — check ok and record a failure, or write "// strict: <reason>"`);
        }
      } else if (
        ts.isCallExpression(node.expression) &&
        ts.isIdentifier(node.expression.expression) &&
        promiseCallNames.has(node.expression.expression.text) &&
        node.expression.expression.text !== 'emit' &&
        !/\.catch\s*\(/.test(source.slice(node.expression.getStart(sourceFile), node.expression.end))
      ) {
        const name = node.expression.expression.text;
        const at = `${file}:${lineOf(sourceFile, node.getStart(sourceFile))}`;
        if (markerOnLine(sourceFile, textLines, node.getStart(sourceFile))) reviewed += 1;
        else {
          unawaitedPromises += 1;
          fail(`${at} bare promise call ${name}() drops its failure — await it, add .catch(record), or write "// strict: <reason>"`);
        }
      }
    } else if (
      ts.isVariableDeclaration(node) &&
      ts.isIdentifier(node.name) &&
      node.initializer !== undefined
    ) {
      let init = node.initializer;
      if (ts.isAwaitExpression(init)) init = init.expression;
      if (
        ts.isCallExpression(init) &&
        ts.isIdentifier(init.expression) &&
        init.expression.text === 'emit' &&
        !okChecked.has(node.name.text)
      ) {
        const at = `${file}:${lineOf(sourceFile, node.getStart(sourceFile))}`;
        if (markerOnLine(sourceFile, textLines, node.getStart(sourceFile))) reviewed += 1;
        else {
          droppedEmitResults += 1;
          fail(`${at} emit result is assigned to ${node.name.text} but ok is never checked — check ok and record a failure, or write "// strict: <reason>"`);
        }
      }
    }
    ts.forEachChild(node, visit);
  };
  visit(sourceFile);
}
if (silentCatches !== strictness.catchesWithoutRecord) {
  fail(`catchesWithoutRecord is ${strictness.catchesWithoutRecord}, found ${silentCatches}`);
}
if (silentFallbacks !== strictness.silentFallbacks) {
  fail(`silentFallbacks is ${strictness.silentFallbacks}, found ${silentFallbacks}`);
}
if (unawaitedPromises !== strictness.unawaitedPromises) {
  fail(`unawaitedPromises is ${strictness.unawaitedPromises}, found ${unawaitedPromises}`);
}
if (droppedEmitResults !== strictness.droppedEmitResults) {
  fail(`droppedEmitResults is ${strictness.droppedEmitResults}, found ${droppedEmitResults}`);
}
// Every reviewed degradation is a number in policy: a new `// strict:` marker
// cannot appear without a deliberate edit to strictness.json.
if (reviewed !== strictness.reviewedDegradations) {
  fail(`reviewedDegradations is ${strictness.reviewedDegradations}, found ${reviewed}`);
}
// Every marker must be counted, and every counted degradation is a marker on a
// handler or promise call that does not record its own failure. A stray marker
// (on a recorded handler, a plain statement or a comment) fails the gate.
let markerLines = 0;
for (const file of checkedFiles) {
  if (file === join('scripts', 'strict-check.mjs')) continue;
  lines(file).forEach((line) => {
    if (STRICT_MARKER.test(line)) markerLines += 1;
  });
}
if (markerLines !== reviewed) {
  fail(`reviewedDegradations markers found ${markerLines}, counted ${reviewed} — every "// strict:" marker must sit on one counted degradation`);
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
  for (const _match of text.matchAll(THROUGH_UNKNOWN)) {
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
  if (!fatal.includes("'uncaughtException'")) fail('src/fatal.ts does not listen for uncaughtException');
  if (!fatal.includes("'unhandledRejection'")) fail('src/fatal.ts does not listen for unhandledRejection');
  if (strictness.requireAuditOnFatal && !fatal.includes('sink.audit(')) fail('src/fatal.ts does not audit a fatal error');
  if (strictness.requireHaltOnFatal && !fatal.includes('sink.halt(')) fail('src/fatal.ts does not persist a halt');
  if (strictness.requireAlertOnFatal && !fatal.includes('sink.alert(')) fail('src/fatal.ts does not alert');
  if (!fatal.includes('sink.exit(1)')) fail('src/fatal.ts does not exit non-zero');
  if (/sink\.exit\(0\)/.test(fatal)) fail('src/fatal.ts exits 0 on a fatal error — that hides the crash');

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
    `strict OK: ${checkedFiles.length} files (src + scripts, .ts and .mjs) + ${sources('tests').length} test files, ${silentCatches} silent catches, ${silentFallbacks} silent fallbacks, ${unawaitedPromises} un-awaited promises, ${droppedEmitResults} dropped emit results, 0 suppressions, 0 task markers, 0 untyped escapes, ${strictness.testDoubles} counted test doubles, ${reviewed} reviewed degradations, fatal handlers installed`,
  );
}
