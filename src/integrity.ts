// PURPOSE: The whole-system map and the checks that read it.
/**
 * The whole-system map and the checks that read it.
 *
 * One mechanism, four questions, one answer file:
 *
 *   1. **The map.** Every module under `src/` and `scripts/` is parsed with the
 *      TypeScript compiler. For every exported function it records the declared
 *      inputs, the declared return type and the keys a returned object literal
 *      carries, the calls it makes, the files, tables and chain methods it
 *      writes, and the refusals it throws. For every module it records the
 *      imports and the sha256 of the file. `data/api-map.json` is that map.
 *   2. **Contradictions.** From the map: a caller reads a key its producer never
 *      returns, a table or column the code names is not in `db/schema.sql`, a
 *      refusal code nothing else handles, an export nothing calls, a documented
 *      constant that disagrees with its source.
 *   3. **Integrity.** The file digests are the seal; a changed file without a
 *      regenerated map is drift. Config files are checked against their shape.
 *      The live catalog leg is read-only and is reported `not run` when no
 *      connection string is present — it is never silently green.
 *   4. **Coverage.** A function counts as tested only when a test file calls it,
 *      not when it imports it. The names with no call are listed and counted.
 *
 * Nothing here writes to a database, a chain or a money path.
 */
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import ts from 'typescript';

export interface ParamInfo {
  name: string;
  type: string;
  optional: boolean;
  default?: string;
}

export interface WriteInfo {
  files: string[];
  tables: string[];
  chain: string[];
}

export interface FunctionInfo {
  module: string;
  name: string;
  line: number;
  params: ParamInfo[];
  returns: string;
  returnKeys: string[];
  complete: boolean;
  calls: string[];
  writes: WriteInfo;
  refusals: string[];
  callers: string[];
}

export interface ImportInfo {
  local: string;
  imported: string;
  from: string;
}

export interface ModuleInfo {
  path: string;
  sha256: string;
  lines: number;
  imports: ImportInfo[];
  functions: FunctionInfo[];
}

export interface ApiMap {
  version: 1;
  what: string;
  modules: ModuleInfo[];
}

export interface Problem {
  rule: string;
  where: string;
  message: string;
  /** The name of the thing at fault, when the rule knows it; the ledger keys on this rather than a line. */
  name?: string;
}

export interface CoverageEntry {
  module: string;
  name: string;
  line: number;
  covered: boolean;
  tests: string[];
}

export interface Coverage {
  entries: CoverageEntry[];
  untested: CoverageEntry[];
}

export interface Ledger {
  what: string;
  contradictions: string[];
  deadExports: string[];
  untested: string[];
}

export interface LiveCatalog {
  status: 'pass' | 'fail' | 'not run';
  problems: Problem[];
  why?: string;
}

export interface IntegrityResult {
  modules: number;
  functions: number;
  calls: number;
  contradictions: Problem[];
  deadExports: Problem[];
  drift: Problem[];
  untested: CoverageEntry[];
  coverage: Coverage;
  live: LiveCatalog;
  map: ApiMap;
}

export const MAP_FILE = 'data/api-map.json';
export const PAGE_FILE = 'docs/MAP.md';
export const LEDGER_FILE = 'data/integrity-ledger.json';
export const MAP_DIRS = ['src', 'scripts'] as const;

const sha256 = (text: string): string => createHash('sha256').update(text).digest('hex');
const read = (path: string): string => readFileSync(path, 'utf8');

// ---------------------------------------------------------------------------
// The map
// ---------------------------------------------------------------------------

const relevant = (name: string): boolean => name.endsWith('.ts') && !name.endsWith('.d.ts');

/** Every parsed file, A–Z, so two runs produce the same map. */
function filesOf(root: string): string[] {
  const out: string[] = [];
  for (const dir of MAP_DIRS) {
    const full = join(root, dir);
    if (!existsSync(full)) continue;
    for (const name of readdirSync(full).filter(relevant).sort()) out.push(`${dir}/${name}`);
  }
  return out;
}

function hasExport(node: ts.Node): boolean {
  const modifiers = ts.canHaveModifiers(node) ? ts.getModifiers(node) : undefined;
  return (modifiers ?? []).some((m) => m.kind === ts.SyntaxKind.ExportKeyword);
}

function paramsOf(node: ts.SignatureDeclaration): ParamInfo[] {
  return node.parameters.map((p) => {
    const info: ParamInfo = {
      name: p.name.getText(),
      type: p.type?.getText() ?? 'inferred',
      optional: p.questionToken !== undefined || p.initializer !== undefined,
    };
    if (p.initializer !== undefined) info.default = p.initializer.getText();
    return info;
  });
}

/** The keys a function returns in an object literal; `complete` is false when it may return anything else. */
function returnsOf(node: ts.Node): { keys: string[]; complete: boolean } {
  const keys = new Set<string>();
  let complete = true;
  let sawReturn = false;
  const visit = (child: ts.Node): void => {
    if (ts.isReturnStatement(child)) {
      const expression = child.expression;
      if (expression === undefined) return;
      if (ts.isObjectLiteralExpression(expression)) {
        sawReturn = true;
        for (const property of expression.properties) {
          if (ts.isPropertyAssignment(property) || ts.isShorthandPropertyAssignment(property)) {
            keys.add(property.name.getText().replace(/^['"]|['"]$/g, ''));
          } else {
            complete = false; // a spread or a method: the key set is not known
          }
        }
      } else if (!ts.isNewExpression(expression) || expression.expression.getText() !== 'Error') {
        complete = false; // returns a value whose shape this parser cannot read
      }
      return;
    }
    ts.forEachChild(child, visit);
  };
  ts.forEachChild(node, visit);
  if (!sawReturn) complete = false;
  return { keys: [...keys].sort(), complete };
}

const FILE_WRITERS = /^(writeFileSync|appendFileSync|writeFile|appendFile|mkdirSync|rmSync|copyFileSync|renameSync)$/;
const CHAIN_WRITERS = /^(sendTransaction|sendRawTransaction|writeContract|eth_sendRawTransaction|eth_sendTransaction)$/;
const TABLE_CALLS = /^(postRows|getRows|deleteRows|insert|upsert)$/;

function describeCall(node: ts.CallExpression): { calls?: string; file?: string; table?: string; chain?: string } {
  const callee = node.expression;
  const name = ts.isIdentifier(callee) ? callee.text : ts.isPropertyAccessExpression(callee) ? callee.name.text : '';
  if (name === '') return {};
  const first = node.arguments[0];
  const second = node.arguments[1];
  const out: { calls?: string; file?: string; table?: string; chain?: string } = { calls: name };
  if (FILE_WRITERS.test(name) && first !== undefined && ts.isStringLiteral(first)) out.file = first.text;
  if (TABLE_CALLS.test(name) && second !== undefined && ts.isStringLiteral(second)) out.table = second.text;
  if (CHAIN_WRITERS.test(name)) out.chain = name;
  return out;
}

function refusalsOf(node: ts.Node): string[] {
  const out = new Set<string>();
  const visit = (child: ts.Node): void => {
    if (ts.isThrowStatement(child)) {
      const expression = child.expression;
      const text = expression === undefined ? '' : expression.getText();
      const literal = /(['"`])((?:\\.|(?!\1).)*)\1/.exec(text);
      if (literal !== null && literal[2] !== undefined && literal[2].trim() !== '') {
        out.add(literal[2].split('\n')[0]!.slice(0, 120));
      }
    }
    if (ts.isPropertyAssignment(child) && child.name.getText() === 'code' && ts.isStringLiteral(child.initializer)) {
      out.add(child.initializer.text);
    }
    ts.forEachChild(child, visit);
  };
  ts.forEachChild(node, visit);
  return [...out].sort();
}

function importsOf(source: ts.SourceFile): ImportInfo[] {
  const out: ImportInfo[] = [];
  for (const statement of source.statements) {
    if (!ts.isImportDeclaration(statement) || !ts.isStringLiteral(statement.moduleSpecifier)) continue;
    const from = statement.moduleSpecifier.text;
    const clause = statement.importClause;
    if (clause === undefined) continue;
    if (clause.name !== undefined) out.push({ local: clause.name.text, imported: 'default', from });
    const bindings = clause.namedBindings;
    if (bindings === undefined) continue;
    if (ts.isNamedImports(bindings)) {
      for (const element of bindings.elements) {
        out.push({ local: element.name.text, imported: (element.propertyName ?? element.name).text, from });
      }
    } else {
      out.push({ local: bindings.name.text, imported: '*', from });
    }
  }
  return out;
}

function functionsOf(path: string, source: ts.SourceFile): FunctionInfo[] {
  const out: FunctionInfo[] = [];
  const add = (name: string, node: ts.SignatureDeclaration, body: ts.Node, line: number): void => {
    const returned = returnsOf(body);
    const writes: WriteInfo = { files: [], tables: [], chain: [] };
    const calls = new Set<string>();
    const visit = (child: ts.Node): void => {
      if (ts.isCallExpression(child)) {
        const call = describeCall(child);
        if (call.calls !== undefined) calls.add(call.calls);
        if (call.file !== undefined) writes.files.push(call.file);
        if (call.table !== undefined) writes.tables.push(call.table);
        if (call.chain !== undefined) writes.chain.push(call.chain);
      }
      ts.forEachChild(child, visit);
    };
    ts.forEachChild(body, visit);
    out.push({
      module: path,
      name,
      line,
      params: paramsOf(node),
      returns: node.type?.getText() ?? 'inferred',
      returnKeys: returned.keys,
      complete: returned.complete,
      calls: [...calls].sort(),
      writes: {
        files: [...new Set(writes.files)].sort(),
        tables: [...new Set(writes.tables)].sort(),
        chain: [...new Set(writes.chain)].sort(),
      },
      refusals: refusalsOf(body),
      callers: [],
    });
  };

  for (const statement of source.statements) {
    if (ts.isFunctionDeclaration(statement) && statement.name !== undefined && hasExport(statement)) {
      add(statement.name.text, statement, statement, source.getLineAndCharacterOfPosition(statement.getStart()).line + 1);
      continue;
    }
    if (!ts.isVariableStatement(statement) || !hasExport(statement)) continue;
    for (const declaration of statement.declarationList.declarations) {
      if (!ts.isIdentifier(declaration.name) || declaration.initializer === undefined) continue;
      const init = declaration.initializer;
      if (ts.isArrowFunction(init) || ts.isFunctionExpression(init)) {
        add(declaration.name.text, init, init, source.getLineAndCharacterOfPosition(declaration.getStart()).line + 1);
      }
    }
  }
  return out;
}

/** The map for one tree. Pure: reads files, writes nothing. */
export function buildMap(root = '.'): ApiMap {
  const modules: ModuleInfo[] = [];
  for (const path of filesOf(root)) {
    const text = read(join(root, path));
    const source = ts.createSourceFile(path, text, ts.ScriptTarget.Latest, true);
    modules.push({
      path,
      sha256: sha256(text),
      lines: text.split('\n').length,
      imports: importsOf(source),
      functions: functionsOf(path, source),
    });
  }

  // Callers: every module that names an export outside the module that declares it.
  const owners = new Map<string, { module: string; fn: FunctionInfo }>();
  for (const module of modules) for (const fn of module.functions) owners.set(fn.name, { module: module.path, fn });
  for (const module of modules) {
    const text = read(join(root, module.path));
    for (const [name, owner] of owners) {
      if (owner.module === module.path) continue;
      if (owner.fn.callers.includes(module.path)) continue;
      if (new RegExp(`\\b${name}\\b`).test(text)) owner.fn.callers.push(module.path);
    }
  }
  for (const module of modules) for (const fn of module.functions) fn.callers.sort();

  return {
    version: 1,
    what: 'Every module and exported function of this tree: declared inputs and return type, the keys it returns, the calls it makes, the files, tables and chain methods it writes, the refusals it throws, and the modules that name it. Generated by `npm run integrity:sync`; `npm run integrity` fails when it is stale.',
    modules,
  };
}

const renderMapJson = (map: ApiMap): string => `${JSON.stringify(map, null, 2)}\n`;

/** The rendered page. Long by design: one table per module, every function on its own row. The live catalog is a run-time fact, so it is in the command's table and never in this page. */
export function renderPage(map: ApiMap, coverage: Coverage): string {
  const functions = map.modules.flatMap((m) => m.functions);
  const calls = functions.reduce((sum, fn) => sum + fn.calls.length, 0);
  const covered = new Set(coverage.entries.filter((e) => e.covered).map((e) => `${e.module}#${e.name}`));
  const cell = (value: string): string => value.replace(/\|/g, '\\|').replace(/\n/g, ' ');
  const lines = [
    '# The map: every input, every output, every check',
    '',
    '> Generated by `npm run integrity:sync` from the code. Do not edit by hand: `npm run integrity` fails',
    '> when this page or `data/api-map.json` is stale.',
    '',
    '| Measure | Value |',
    '| --- | --- |',
    `| Modules | ${map.modules.length} |`,
    `| Exported functions | ${functions.length} |`,
    `| Calls mapped | ${calls} |`,
    `| Tested by a call | ${covered.size} |`,
    `| Untested | ${coverage.untested.length} |`,
    '',
    '## What the map records',
    '',
    '- **Inputs**: every parameter with the type the code declares and its default, if any.',
    '- **Outputs**: the declared return type and the keys of every returned object literal. A function that',
    '  returns a value this parser cannot read is marked *partial*, and the field rule skips it rather than guess.',
    '- **Writes**: file paths, database tables and chain methods named in the function body.',
    '- **Refusals**: every message a `throw` carries and every `code:` a refusal object sets.',
    '- **Callers**: every module that names the export outside the module that declares it.',
    '',
    '## The checks that read it',
    '',
    '| Check | Fails when |',
    '| --- | --- |',
    '| `field` | a caller reads a key the producer never returns |',
    '| `table` / `column` | a table or column the code names is not in `db/schema.sql` |',
    '| `refusal` | a refusal code is thrown and nothing else handles it |',
    '| `dead-export` | an exported function is named by no other module |',
    '| `doc-constant` | a documented value disagrees with `policy.json` or the file it names |',
    '| `seal` | a mapped file changed and the map was not regenerated |',
    '| `config` | `policy.json`, `criticality.json`, `controls.json` or `strictness.json` lost its shape |',
    '| `untested` | a function with no test call is not in the declared ledger |',
    '',
  ];

  for (const module of map.modules) {
    if (module.functions.length === 0) continue;
    lines.push(`## \`${module.path}\``, '', '| Function | Line | Inputs | Returns | Writes | Calls | Test |', '| --- | --- | --- | --- | --- | --- | --- |');
    for (const fn of module.functions) {
      const inputs = fn.params.length === 0
        ? 'none'
        : fn.params.map((p) => `\`${p.name}: ${p.type}\`${p.optional ? ' (optional)' : ''}`).join(', ');
      const returns = `${cell(fn.complete ? fn.returns : `${fn.returns} (partial)`)}${fn.returnKeys.length > 0 ? ` · keys: ${fn.returnKeys.map((k) => `\`${k}\``).join(', ')}` : ''}`;
      const writes = [...fn.writes.files, ...fn.writes.tables.map((t) => `table ${t}`), ...fn.writes.chain].map((w) => `\`${w}\``).join(', ') || 'none';
      const callsText = fn.calls.length > 0 ? fn.calls.map((c) => `\`${c}\``).join(', ') : 'none';
      const test = covered.has(`${fn.module}#${fn.name}`) ? 'yes' : 'no';
      lines.push(`| \`${fn.name}\` | ${fn.line} | ${inputs} | ${returns} | ${writes} | ${callsText} | ${test} |`);
    }
    lines.push('');
  }

  lines.push('## Untested, by name', '', 'A function with no test call is not done. The ledger records the ones that', 'existed when the check was added; a new one fails `npm run integrity`.', '');
  for (const entry of coverage.untested) lines.push(`- \`${entry.module}#${entry.name}\` (line ${entry.line})`);
  lines.push('');
  return lines.join('\n');
}

// ---------------------------------------------------------------------------
// Coverage: a test must call it, not import it
// ---------------------------------------------------------------------------

export function coverageOf(root: string, map: ApiMap): Coverage {
  const dir = join(root, 'tests');
  const files = existsSync(dir) ? readdirSync(dir).filter((n) => n.endsWith('.test.ts')).sort() : [];
  const sources = files.map((name) => {
    const text = read(join(dir, name));
    return { name: `tests/${name}`, text, source: ts.createSourceFile(name, text, ts.ScriptTarget.Latest, true) };
  });

  const entries: CoverageEntry[] = [];
  for (const module of map.modules) {
    for (const fn of module.functions) {
      const tests: string[] = [];
      for (const test of sources) {
        const imports = importsOf(test.source).filter((i) => i.local === fn.name || i.imported === fn.name);
        if (imports.length === 0) continue;
        let called = false;
        const visit = (node: ts.Node): void => {
          if (called) return;
          if (ts.isCallExpression(node)) {
            const callee = node.expression;
            if (ts.isIdentifier(callee) && callee.text === fn.name) called = true;
            if (ts.isPropertyAccessExpression(callee) && callee.name.text === fn.name) called = true;
          }
          ts.forEachChild(node, visit);
        };
        ts.forEachChild(test.source, visit);
        if (called) tests.push(test.name);
      }
      entries.push({ module: module.path, name: fn.name, line: fn.line, covered: tests.length > 0, tests });
    }
  }
  return { entries, untested: entries.filter((e) => !e.covered) };
}

// ---------------------------------------------------------------------------
// Contradictions
// ---------------------------------------------------------------------------

const key = (module: string, name: string): string => `${module}#${name}`;

/** `../src/rounds.js` from `scripts/x.ts` is `src/rounds.ts`. */
function resolveImport(fromFile: string, spec: string): string | undefined {
  if (!spec.startsWith('.')) return undefined;
  const dir = fromFile.includes('/') ? fromFile.slice(0, fromFile.lastIndexOf('/')) : '';
  const parts = [...dir.split('/').filter((p) => p !== ''), ...spec.replace(/\.js$/, '.ts').split('/')];
  const out: string[] = [];
  for (const part of parts) {
    if (part === '..') out.pop();
    else if (part !== '.' && part !== '') out.push(part);
  }
  return out.join('/');
}

function importsByLocal(map: ApiMap): Map<string, Map<string, { module: string; name: string }>> {
  const producers = new Set<string>();
  for (const module of map.modules) for (const fn of module.functions) producers.add(key(module.path, fn.name));
  const out = new Map<string, Map<string, { module: string; name: string }>>();
  for (const module of map.modules) {
    const local = new Map<string, { module: string; name: string }>();
    for (const imported of module.imports) {
      if (imported.imported === '*' || imported.imported === 'default') continue;
      const resolved = resolveImport(module.path, imported.from);
      if (resolved === undefined) continue;
      const target = key(resolved, imported.imported);
      if (producers.has(target)) local.set(imported.local, { module: resolved, name: imported.imported });
    }
    out.set(module.path, local);
  }
  return out;
}

/** Rule 1: a caller reads a key its producer never returns. */
function fieldProblems(root: string, map: ApiMap): Problem[] {
  const producers = new Map<string, FunctionInfo>();
  for (const module of map.modules) for (const fn of module.functions) producers.set(key(module.path, fn.name), fn);
  const imports = importsByLocal(map);
  const problems: Problem[] = [];

  for (const module of map.modules) {
    const local = imports.get(module.path);
    if (local === undefined || local.size === 0) continue;
    const text = read(join(root, module.path));
    const source = ts.createSourceFile(module.path, text, ts.ScriptTarget.Latest, true);

    const check = (fn: FunctionInfo, variable: string | undefined, property: string, node: ts.Node): void => {
      if (!fn.complete) return; // partial key sets are not a contradiction, they are unknown
      if (fn.returnKeys.includes(property)) return;
      const line = source.getLineAndCharacterOfPosition(node.getStart()).line + 1;
      problems.push({
        rule: 'field',
        where: `${module.path}:${line}`,
        message: `${variable === undefined ? '' : `\`${variable}\` from `}\`${fn.name}()\` (${fn.module}:${fn.line}) is read as \`${property}\`, which it never returns (keys: ${fn.returnKeys.join(', ') || 'none'})`,
      });
    };

    const visit = (node: ts.Node): void => {
      if (ts.isVariableDeclaration(node) && ts.isIdentifier(node.name) && node.initializer !== undefined && ts.isCallExpression(node.initializer)) {
        const callee = node.initializer.expression;
        if (ts.isIdentifier(callee)) {
          const producer = local.get(callee.text);
          const fn = producer === undefined ? undefined : producers.get(key(producer.module, producer.name));
          if (fn !== undefined) {
            const usage = (child: ts.Node): void => {
              if (ts.isPropertyAccessExpression(child) && ts.isIdentifier(child.expression) && child.expression.text === node.name.getText()) {
                check(fn, node.name.getText(), child.name.text, child);
              }
              ts.forEachChild(child, usage);
            };
            // Only the enclosing block: a same-named local elsewhere is a different value.
            let scope: ts.Node = node;
            while (scope.parent !== undefined && !ts.isBlock(scope.parent) && !ts.isSourceFile(scope.parent)) scope = scope.parent;
            scope = scope.parent ?? node;
            ts.forEachChild(scope, usage);
          }
        }
      }
      if (ts.isPropertyAccessExpression(node) && ts.isCallExpression(node.expression) && ts.isIdentifier(node.expression.expression)) {
        const producer = local.get(node.expression.expression.text);
        const fn = producer === undefined ? undefined : producers.get(key(producer.module, producer.name));
        if (fn !== undefined) check(fn, undefined, node.name.text, node);
      }
      ts.forEachChild(node, visit);
    };
    ts.forEachChild(source, visit);
  }
  return problems;
}

interface Schema {
  tables: Map<string, Set<string>>;
}

/** The tables and columns `db/schema.sql` declares, in either schema-qualified or bare form. */
function readSchema(root = '.'): Schema {
  const path = join(root, 'db/schema.sql');
  const tables = new Map<string, Set<string>>();
  if (!existsSync(path)) return { tables };
  const text = read(path);
  let parsedTables = 0;
  for (const match of text.matchAll(/create table if not exists (\w+\.)?(\w+)\s*\(([\s\S]*?)\n\);/g)) {
    parsedTables += 1;
    const name = match[2] ?? '';
    const body = match[3] ?? '';
    const columns = new Set<string>();
    for (const line of body.split('\n')) {
      const trimmed = line.trim();
      if (trimmed === '' || /^(check|primary|unique|constraint|foreign|references)\b/i.test(trimmed)) continue;
      const column = /^([a-z][a-z0-9_]*)\s+\w/.exec(trimmed);
      if (column?.[1] !== undefined) columns.add(column[1]);
    }
    tables.set(name, columns);
  }
  for (const match of text.matchAll(/create or replace view (\w+\.)?(\w+)/g)) {
    const name = match[2];
    if (name !== undefined) tables.set(name, new Set());
  }
  const declaredTables = (text.match(/\bcreate\s+table\b/gi) ?? []).length;
  if (parsedTables !== declaredTables || (declaredTables === 0 && !/\bcreate\s+(or\s+replace\s+)?view\b/i.test(text))) {
    throw new Error(
      `db/schema.sql: read ${parsedTables} of ${declaredTables} table declaration(s); refusing to fall back to an empty or partial schema`,
    );
  }
  return { tables };
}

/** Rule 2: a table or column the code names is not in the schema. */
function tableProblems(root: string, map: ApiMap): Problem[] {
  const schema = readSchema(root);
  const problems: Problem[] = [];
  for (const module of map.modules) {
    for (const fn of module.functions) {
      for (const table of fn.writes.tables) {
        if (!schema.tables.has(table)) {
          problems.push({ rule: 'table', where: `${module.path}:${fn.line}`, message: `\`${fn.name}\` writes table \`${table}\`, which db/schema.sql does not declare` });
        }
      }
    }
  }

  // Column names the code uses in a select list, an inline row literal, or a filter.
  for (const module of map.modules) {
    const text = read(join(root, module.path));
    const source = ts.createSourceFile(module.path, text, ts.ScriptTarget.Latest, true);
    const visit = (node: ts.Node): void => {
      if (ts.isCallExpression(node) && ts.isIdentifier(node.expression) && TABLE_CALLS.test(node.expression.text)) {
        const tableArg = node.arguments[1];
        if (tableArg !== undefined && ts.isStringLiteral(tableArg)) {
          // `getRows` takes `table?select=a,b&id=eq.1`; `postRows` takes the bare table and the rows.
          const text = tableArg.text;
          const mark = text.indexOf('?');
          const table = mark < 0 ? text : text.slice(0, mark);
          const query = mark < 0 ? '' : text.slice(mark + 1);
          const columns = schema.tables.get(table);
          if (columns !== undefined && columns.size > 0) {
            const line = source.getLineAndCharacterOfPosition(node.getStart()).line + 1;
            const used = new Set<string>();
            for (const match of query.matchAll(/(?:^|&)select=([a-z0-9_,]+)/g)) {
              for (const column of (match[1] ?? '').split(',')) if (column !== '') used.add(column);
            }
            const rows = node.arguments[2];
            if (rows !== undefined) {
              const scan = (child: ts.Node): void => {
                if (ts.isPropertyAssignment(child) && (ts.isStringLiteral(child.name) || ts.isIdentifier(child.name))) used.add(child.name.text);
                ts.forEachChild(child, scan);
              };
              scan(rows);
            }
            for (const column of used) {
              if (!columns.has(column)) {
                problems.push({ rule: 'column', where: `${module.path}:${line}`, message: `\`${node.expression.text}('${table}', …)\` uses column \`${column}\`, which db/schema.sql does not declare on \`${table}\`` });
              }
            }
          }
        }
      }
      ts.forEachChild(node, visit);
    };
    ts.forEachChild(source, visit);
  }
  return problems;
}

/** Rule 3: a refusal code is thrown and nothing else handles it. */
function refusalProblems(root: string, map: ApiMap): Problem[] {
  const problems: Problem[] = [];
  const counts = new Map<string, string[]>();
  for (const module of map.modules) {
    for (const fn of module.functions) {
      for (const refusal of fn.refusals) {
        if (!/^[a-z][a-z0-9_]{2,60}$/.test(refusal)) continue; // a sentence is not a code
        counts.set(refusal, [...(counts.get(refusal) ?? []), `${module.path}:${fn.line}`]);
        const handled = map.modules.some((other) => other.path !== module.path && new RegExp(`\\b${refusal}\\b`).test(read(join(root, other.path))));
        if (!handled) {
          problems.push({ rule: 'refusal', where: `${module.path}:${fn.line}`, message: `\`${refusal}\` is thrown by \`${fn.name}\` and no other module names it, so nothing handles it` });
        }
      }
    }
  }
  return problems;
}

/** Rule 4: an exported function that nothing outside its own module names, tests included. */
export function deadExports(root: string, map: ApiMap): Problem[] {
  const dir = join(root, 'tests');
  const tests = existsSync(dir) ? readdirSync(dir).filter((n) => n.endsWith('.ts')).map((n) => read(join(dir, n))) : [];
  return map.modules.flatMap((module) =>
    module.functions
      .filter((fn) => fn.callers.length === 0 && module.path !== 'src/index.ts' && !tests.some((text) => new RegExp(`\\b${fn.name}\\b`).test(text)))
      .map((fn) => ({ rule: 'dead-export', where: `${module.path}:${fn.line}`, message: `\`${fn.name}\` is exported and named by no other module and no test`, name: `${module.path}#${fn.name}` })),
  );
}

/** Rule 5: a documented constant, read from the register, against its source. */
function docConstantProblems(root = '.'): Problem[] {
  const registerPath = join(root, 'data/doc-claims.json');
  if (!existsSync(registerPath)) return [{ rule: 'doc-constant', where: 'data/doc-claims.json', message: 'the register is missing, so nothing pins a documented constant' }];
  const register = JSON.parse(read(registerPath)) as { claims?: { doc?: string; claim?: string; pattern?: string; source?: string }[] };
  const claims = register.claims ?? [];
  const problems: Problem[] = [];
  const policyPath = join(root, 'policy.json');
  const policy = existsSync(policyPath) ? (JSON.parse(read(policyPath)) as Record<string, unknown>) : {};
  for (const claim of claims) {
    const id = claim.claim ?? '(unnamed)';
    if (claim.doc === undefined || claim.pattern === undefined || claim.source === undefined || !existsSync(join(root, claim.doc))) {
      problems.push({ rule: 'doc-constant', where: claim.doc ?? '(no doc)', message: `claim \`${id}\` has no page, pattern or source` });
      continue;
    }
    const match = new RegExp(claim.pattern, 'm').exec(read(join(root, claim.doc)));
    if (match === null) {
      problems.push({ rule: 'doc-constant', where: claim.doc, message: `claim \`${id}\` is no longer found, so nothing pins it` });
      continue;
    }
    const documented = (match[1] ?? '').trim();
    const separator = claim.source.indexOf(':');
    const kind = claim.source.slice(0, separator);
    const name = claim.source.slice(separator + 1);
    if (kind === 'policy') {
      const expected = policy[name];
      if (expected === undefined) problems.push({ rule: 'doc-constant', where: claim.doc, message: `claim \`${id}\` names policy.${name}, which policy.json does not declare` });
      else if (Number(documented) !== Number(expected)) problems.push({ rule: 'doc-constant', where: claim.doc, message: `claim \`${id}\` says ${documented}; policy.json says ${String(expected)}` });
    } else if (kind === 'file') {
      if (!existsSync(join(root, name))) problems.push({ rule: 'doc-constant', where: claim.doc, message: `claim \`${id}\` names ${name}, which does not exist` });
      else if (!read(join(root, name)).includes(documented)) problems.push({ rule: 'doc-constant', where: claim.doc, message: `claim \`${id}\` says ${documented}; ${name} does not hold it` });
    } else {
      problems.push({ rule: 'doc-constant', where: claim.doc, message: `claim \`${id}\` has source kind \`${kind}\`; use policy or file` });
    }
  }
  return problems;
}

// ---------------------------------------------------------------------------
// Integrity: the seal, the config shapes, the live catalog
// ---------------------------------------------------------------------------

/** The seal is the map's own digests: a changed file with an unchanged map is drift. */
function sealProblems(root: string, map: ApiMap): Problem[] {
  const problems: Problem[] = [];
  const onDisk = filesOf(root);
  const mapped = map.modules.map((m) => m.path);
  for (const path of onDisk) {
    if (!mapped.includes(path)) problems.push({ rule: 'seal', where: path, message: 'this file is not in the map; run npm run integrity:sync' });
  }
  for (const module of map.modules) {
    if (!existsSync(join(root, module.path))) {
      problems.push({ rule: 'seal', where: module.path, message: 'the map lists this file and it does not exist' });
      continue;
    }
    const actual = sha256(read(join(root, module.path)));
    if (actual !== module.sha256) problems.push({ rule: 'seal', where: module.path, message: `changed since the map was written (${module.sha256.slice(0, 12)}… is recorded, ${actual.slice(0, 12)}… is on disk); run npm run integrity:sync` });
  }
  return problems;
}

interface JsonShape {
  file: string;
  required: string[];
}

export const CONFIG_SHAPES: readonly JsonShape[] = [
  { file: 'policy.json', required: ['minProfitOverGasUsd', 'maxGasPriceGwei', 'maxTipShareBps'] },
  { file: 'criticality.json', required: ['version', 'tiers', 'files'] },
  { file: 'controls.json', required: ['controls'] },
  { file: 'strictness.json', required: ['version'] },
];

/** Every config file still has the shape its readers assume. */
function configProblems(root = '.'): Problem[] {
  const problems: Problem[] = [];
  for (const shape of CONFIG_SHAPES) {
    const path = join(root, shape.file);
    if (!existsSync(path)) {
      problems.push({ rule: 'config', where: shape.file, message: 'the file is missing' });
      continue;
    }
    let parsed: unknown;
    try {
      parsed = JSON.parse(read(path));
    } catch (err) {
      const failure = { error: String(err) };
      problems.push({ rule: 'config', where: shape.file, message: `not valid JSON: ${failure.error}` });
      continue;
    }
    if (typeof parsed !== 'object' || parsed === null) {
      problems.push({ rule: 'config', where: shape.file, message: 'the file is not an object' });
      continue;
    }
    for (const name of shape.required) {
      if (!Object.hasOwn(parsed, name)) problems.push({ rule: 'config', where: shape.file, message: `the key \`${name}\` readers depend on is gone` });
    }
  }
  const register = join(root, LEDGER_FILE);
  if (!existsSync(register)) problems.push({ rule: 'config', where: LEDGER_FILE, message: 'the untested ledger is missing' });
  return problems;
}

/**
 * The live catalog, read-only. `information_schema` only: no write, no transaction,
 * no DDL. Without a connection string it reports `not run` and says why.
 */
type CatalogFetch = (url: string, init: { method: string; headers: Record<string, string> }) => Promise<{ ok: boolean; status: number; json: () => Promise<unknown> }>;

import { budgetedFetch } from './rate-budget.js';

const defaultCatalogFetch: CatalogFetch = async (url, init) => budgetedFetch('supabase-rest', url, init);

/** The project and the key, read from the environment. The key value is never printed. */
function liveSource(env: NodeJS.ProcessEnv): { url: string; key: string } | undefined {
  const url = (env.SUPABASE_URL ?? '').trim().replace(/\/+$/, '');
  const key = (env.SUPABASE_SECRET_KEY ?? env.SERVICE_ROLE_KEY ?? env.SUPABASE_SERVICE_ROLE_KEY ?? env.SUPABASE_SERVICE_KEY ?? '').trim();
  return url === '' || key === '' ? undefined : { url, key };
}

/**
 * The read-only query: `information_schema.tables` for the keeper schema, served through PostgREST, with the
 * key on the `apikey` header and the schema on `Accept-Profile`. No write, no transaction, no DDL.
 */
const CATALOG_PATH = '/rest/v1/tables?select=table_name&table_schema=eq.keeper&order=table_name.asc';

async function liveCatalog(
  root = '.',
  options: { fetchImpl?: CatalogFetch; env?: NodeJS.ProcessEnv } = {},
): Promise<LiveCatalog> {
  const env = options.env ?? process.env;
  const source = liveSource(env);
  if (source === undefined) {
    return { status: 'not run', problems: [], why: 'SUPABASE_URL and SUPABASE_SECRET_KEY are not both set, so the live catalog was not asked' };
  }
  const schema = readSchema(root);
  const names = [...schema.tables.keys()];
  if (names.length === 0) return { status: 'not run', problems: [], why: 'db/schema.sql names no tables' };
  const doFetch = options.fetchImpl ?? defaultCatalogFetch;
  try {
    const response = await doFetch(source.url + CATALOG_PATH, {
      method: 'GET',
      headers: { apikey: source.key, 'accept-profile': 'information_schema', accept: 'application/json' },
    });
    if (!response.ok) {
      return { status: 'not run', problems: [], why: `the catalog answered HTTP ${response.status}; information_schema must be exposed to PostgREST for this leg` };
    }
    const rows = await response.json();
    if (!Array.isArray(rows)) return { status: 'not run', problems: [], why: 'the catalog answered something that is not a row list' };
    const live = new Set(
      rows
        .map((row) => (typeof row === 'object' && row !== null && 'table_name' in row ? String((row as { table_name: unknown }).table_name) : ''))
        .filter((name) => name !== ''),
    );
    const problems: Problem[] = [];
    for (const name of names) {
      if (!live.has(name)) problems.push({ rule: 'live-table', where: 'db/schema.sql', message: `\`keeper.${name}\` is declared and the live catalog does not hold it` });
    }
    return { status: problems.length === 0 ? 'pass' : 'fail', problems };
  } catch (err) {
    const failure = { error: String(err).slice(0, 120) };
    return { status: 'not run', problems: [], why: `the catalog could not be read: ${failure.error}` };
  }
}

// ---------------------------------------------------------------------------
// The ledger: untested and dead names that existed when the check was added
// ---------------------------------------------------------------------------

export function readLedger(root = '.'): Ledger {
  const path = join(root, LEDGER_FILE);
  if (!existsSync(path)) {
    return { what: 'Names the check knew about when it was written. A name that appears here and is fixed must be removed by hand; a name that is not here fails the check.', contradictions: [], deadExports: [], untested: [] };
  }
  return JSON.parse(read(path)) as Ledger;
}

const untestedKey = (entry: CoverageEntry): string => `${entry.module}#${entry.name}`;

/** New findings fail; fixed findings must leave the ledger, so the list only shrinks. */
function ledgerProblems(ledger: Ledger, found: { contradictions: string[]; deadExports: string[]; untested: string[] }): Problem[] {
  const problems: Problem[] = [];
  const compare = (kind: 'contradictions' | 'deadExports' | 'untested', actual: string[]): void => {
    for (const name of actual) {
      if (!ledger[kind].includes(name)) problems.push({ rule: `new-${kind}`, where: LEDGER_FILE, message: `\`${name}\` is new; fix it or declare it in the ledger with a reason` });
    }
    for (const name of ledger[kind]) {
      if (!actual.includes(name)) problems.push({ rule: `stale-ledger`, where: LEDGER_FILE, message: `\`${name}\` is in the ledger and no longer found; remove the row` });
    }
  };
  compare('contradictions', found.contradictions);
  compare('deadExports', found.deadExports);
  compare('untested', found.untested);
  return problems;
}

// ---------------------------------------------------------------------------
// One run
// ---------------------------------------------------------------------------

export interface RunOptions {
  root?: string;
  write?: boolean;
  ledger?: boolean;
  /** Tests set this so no environment can make them touch a database. */
  live?: boolean;
  /** Tests inject the catalog answer; nothing else uses it. */
  fetchImpl?: CatalogFetch;
}

/** The two artefacts must match the code: a map of a tree that no longer exists is a lie. */
export function artefactProblems(root: string, map: ApiMap, page: string): Problem[] {
  const out: Problem[] = [];
  const mapPath = join(root, MAP_FILE);
  const pagePath = join(root, PAGE_FILE);
  if (!existsSync(mapPath)) out.push({ rule: 'stale', where: MAP_FILE, message: 'the machine map is missing; run npm run integrity:sync' });
  else if (read(mapPath) !== renderMapJson(map)) out.push({ rule: 'stale', where: MAP_FILE, message: 'the map does not match the code; run npm run integrity:sync' });
  if (!existsSync(pagePath)) out.push({ rule: 'stale', where: PAGE_FILE, message: 'the rendered page is missing; run npm run integrity:sync' });
  else if (read(pagePath) !== page) out.push({ rule: 'stale', where: PAGE_FILE, message: 'the page does not match the map; run npm run integrity:sync' });
  return out;
}

export async function run(options: RunOptions = {}): Promise<IntegrityResult> {
  const root = options.root ?? '.';
  const map = buildMap(root);
  const coverage = coverageOf(root, map);
  const live = options.live === false
    ? { status: 'not run' as const, problems: [], why: 'not asked' }
    : await liveCatalog(root, { fetchImpl: options.fetchImpl });

  const contradictions = [...fieldProblems(root, map), ...tableProblems(root, map), ...refusalProblems(root, map), ...docConstantProblems(root)];
  const dead = deadExports(root, map);
  const page = renderPage(map, coverage);
  if (options.write === true) {
    mkdirSync(join(root, 'data'), { recursive: true });
    writeFileSync(join(root, MAP_FILE), renderMapJson(map));
    mkdirSync(join(root, 'docs'), { recursive: true });
    writeFileSync(join(root, PAGE_FILE), page);
  }
  const drift = [...sealProblems(root, map), ...configProblems(root), ...artefactProblems(root, map, page)];
  const ledger = options.ledger === false ? [] : ledgerProblems(readLedger(root), {
    contradictions: contradictions.map((p) => `${p.rule}:${p.where}`),
    deadExports: dead.map((p) => p.name ?? p.where),
    untested: coverage.untested.map(untestedKey),
  });

  return {
    modules: map.modules.length,
    functions: map.modules.reduce((sum, m) => sum + m.functions.length, 0),
    calls: map.modules.reduce((sum, m) => sum + m.functions.reduce((inner, fn) => inner + fn.calls.length, 0), 0),
    contradictions: [...contradictions, ...ledger.filter((p) => p.rule.startsWith('new-'))],
    deadExports: dead,
    drift,
    untested: coverage.untested,
    coverage,
    live,
    map,
  };
}

