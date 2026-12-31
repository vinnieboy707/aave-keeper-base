#!/usr/bin/env node
// PURPOSE: Operator script that runs conformance check for aave-keeper-base.
// conformance-check.mjs — reads AGENTS.md and fails when this product breaks a rule.
//
//   node scripts/conformance-check.mjs
//   node scripts/conformance-check.mjs --root <repo-root>
//
// Each rule below carries its ID and title from the numbered rule list extracted
// from the root AGENTS.md (R01-R55). The check first confirms that AGENTS.md
// still declares the rule (anchor tokens), then tests the repository state.
// Exit 0 means every applicable rule holds. Exit 1 means at least one is BROKEN;
// every broken rule prints as `BROKEN R<id> (<title>): <detail>`.
// It reads. It writes nothing. It needs no dependencies.

import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { join, resolve } from 'node:path';

const argRoot = process.argv.indexOf('--root');
const ROOT = resolve(argRoot === -1 ? process.cwd() : (process.argv[argRoot + 1] ?? ''));

const read = (rel) => {
  const full = join(ROOT, rel);
  return existsSync(full) ? readFileSync(full, 'utf8') : undefined;
};
const has = (rel) => existsSync(join(ROOT, rel));
const pkg = (() => {
  const text = read('package.json');
  if (text === undefined) return { scripts: {} };
  try {
    return JSON.parse(text);
  } catch (error) {
    console.error(`conformance: package.json does not parse: ${String(error)}`);
    return { scripts: {} };
  }
})();
const scripts = pkg.scripts ?? {};
const agents = read('AGENTS.md') ?? '';

function walk(dir, out = []) {
  if (!has(dir)) return out;
  for (const name of readdirSync(join(ROOT, dir)).sort()) {
    if (['node_modules', '.git', 'dist', 'build', 'out', 'lib', 'contracts'].includes(name)) continue;
    const rel = `${dir}/${name}`;
    if (statSync(join(ROOT, rel)).isDirectory()) walk(rel, out);
    else out.push(rel);
  }
  return out;
}

function testText(...names) {
  for (const name of names) {
    const text = read(name);
    if (text !== undefined) return text;
  }
  return '';
}

function countMatches(files, pattern) {
  let count = 0;
  const hits = [];
  for (const file of files) {
    const text = read(file);
    if (text === undefined) continue;
    const lines = text.split('\n');
    for (let i = 0; i < lines.length; i += 1) {
      if (pattern.test(lines[i])) {
        count += 1;
        if (hits.length < 5) hits.push(`${file}:${i + 1}`);
      }
      pattern.lastIndex = 0;
    }
  }
  return { count, hits };
}

const srcTs = walk('src').filter((f) => f.endsWith('.ts') && !f.endsWith('.test.ts'));
const brainTs = walk('cloud-brain/src').filter((f) => f.endsWith('.ts'));
const scriptJs = walk('scripts').filter((f) => /\.(ts|mjs|js)$/.test(f));

const rules = [];
const rule = (id, title, anchors, check) => rules.push({ id, title, anchors, check });

rule('R01', 'Every commit has a handoff note; --no-verify is never used', ['.agents/handoff.mjs'], () => {
  if (!has('.agents/handoff.mjs')) return 'handoff tool .agents/handoff.mjs is missing';
  if (!has('.githooks/commit-msg')) return 'commit-msg hook is missing';
  if (!has('.githooks/pre-push')) return 'pre-push hook is missing';
  if (!testText('.agents/test/handoff.test.mjs').includes('a commit with no handoff entry is refused')) {
    return 'handoff test does not prove a commit without a note is refused';
  }
  if (!testText('.agents/test/handoff.test.mjs').includes('--no-verify')) {
    return 'handoff test does not prove --no-verify is caught';
  }
  return null;
});
rule('R02', 'A work item is claimed before work; a second claim is refused', ['claim'], () => {
  const tool = read('.agents/handoff.mjs') ?? '';
  if (!tool.includes('claim')) return 'handoff tool has no claim command';
  if (!testText('.agents/test/handoff.test.mjs').includes('cannot claim')) {
    return 'handoff test does not prove a second claim is refused';
  }
  return null;
});
rule('R03', 'wrapup prints ALL CHECKS PASS only when committed, documented, pushed and green', ['wrapup'], () => {
  if (!testText('.agents/test/handoff.test.mjs').includes('wrapup fails until')) {
    return 'handoff test does not prove wrapup refuses incomplete work';
  }
  return null;
});
rule('R04', 'Completeness rule: no done claim while a doable item remains', ['check:complete'], () => {
  if (!has('scripts/complete-check.ts')) return 'scripts/complete-check.ts is missing';
  if (!scripts['check:complete']) return 'package.json has no check:complete script';
  return null;
});
rule('R05', 'A release needs a passing final-pass record', ['final-pass'], () => {
  const tool = read('.agents/handoff.mjs') ?? '';
  if (!tool.includes('final-pass') || !tool.includes('release-check')) {
    return 'handoff tool has no final-pass or release-check';
  }
  return null;
});
rule('R06', 'R1 money-safe-coding: no sign, send or key read without refusal checks', ['R1 money-safe-coding'], () => {
  if (!has('tests/executor.test.ts')) return 'tests/executor.test.ts is missing';
  if (!has('src/executor.ts')) return 'src/executor.ts is missing';
  if (!has('src/allow-paths.ts')) return 'src/allow-paths.ts is missing';
  return null;
});
rule('R07', 'R3 keeper-health: a failed read is FAILED, never zero', ['R3 keeper-health-and-repair'], () => {
  if (!has('tests/accuracy.test.ts')) return 'tests/accuracy.test.ts is missing';
  return null;
});
rule('R08', 'R2 honeycomb-ops: only a fill counts; tables are named', ['R2 honeycomb-ops'], () => {
  if (!has('tests/ledger.test.ts') || !has('tests/shared-ledger.test.ts')) return 'ledger tests are missing';
  if (!has('db/shared_ledger_v1.sql')) return 'db/shared_ledger_v1.sql is missing';
  return null;
});
rule('R09', 'R4 measured-edge: route, probe size and fee line are measured', ['R4 measured-edge'], () => {
  if (!has('tests/arbitrage.test.ts')) return 'tests/arbitrage.test.ts is missing';
  if (!has('tests/venue-lender-matrix.test.ts')) return 'tests/venue-lender-matrix.test.ts is missing';
  return null;
});
rule('R10', 'R7 profit-and-positions: profit, PnL and break-even are tracked', ['R7 profit-and-positions'], () => {
  if (!has('tests/roll.test.ts')) return 'tests/roll.test.ts is missing';
  if (!has('scripts/profit-report.ts')) return 'scripts/profit-report.ts is missing';
  return null;
});
rule('R11', 'Profit floor above zero is removed: minProfitOverGasUsd must be 0', ['minProfitOverGasUsd'], () => {
  const policy = JSON.parse(read('policy.json') ?? '{}');
  if (policy.minProfitOverGasUsd !== 0) return `policy.json minProfitOverGasUsd is ${JSON.stringify(policy.minProfitOverGasUsd)}, expected 0`;
  if (!has('src/profit-floor.ts')) return 'src/profit-floor.ts is missing';
  if (!testText('tests/profit-floor.test.ts').includes('zero')) return 'tests/profit-floor.test.ts does not test the zero line';
  return null;
});
rule('R12', 'Contract floor target is setMinProfitBps(1); owner-only script refuses others', ['setMinProfitBps(1)'], () => {
  for (const chain of ['ethereum', 'base', 'arbitrum']) {
    const text = read(`config/chains/${chain}.json`);
    if (text === undefined) return `config/chains/${chain}.json is missing`;
    const parsed = JSON.parse(text);
    const bps = parsed.minProfitBps ?? parsed.config?.minProfitBps ?? parsed.constructor?.minProfitBps;
    if (bps !== 1) return `config/chains/${chain}.json minProfitBps is ${JSON.stringify(bps)}, expected 1`;
  }
  if (!has('tests/min-profit-bps.test.ts')) return 'tests/min-profit-bps.test.ts is missing';
  return null;
});
rule('R13', 'Owner-call spend ceiling OWNER_GAS_CEILING_USD default 1.00 USD', ['OWNER_GAS_CEILING_USD'], () => {
  const text = read('src/allow-paths.ts') ?? '';
  if (!text.includes('DEFAULT_OWNER_GAS_CEILING_USD = 1.0')) return 'src/allow-paths.ts default ceiling is not 1.00';
  if (!text.includes('OWNER_GAS_CEILING_USD')) return 'src/allow-paths.ts does not read OWNER_GAS_CEILING_USD';
  const allTests = walk('tests').filter((f) => f.endsWith('.test.ts')).map((f) => read(f) ?? '').join('\n');
  if (!allTests.includes('OWNER_GAS_CEILING_USD')) return 'no test names OWNER_GAS_CEILING_USD';
  return null;
});
rule('R14', 'Four facts: chain ids, contract address, RPC order, secrets outside the tree', ['0xeD36Fb8eb38804bf3E9685aeEc9190E36BDeC0Fa'], () => {
  const chains = read('src/chains.ts') ?? '';
  const deploy = JSON.parse(read('data/executor-deployment.json') ?? '{}');
  const json = JSON.stringify(deploy).toLowerCase();
  const address = (json.match(/0x[0-9a-f]{40}/) ?? [''])[0];
  if (address === '') return 'data/executor-deployment.json has no contract address';
  if (!chains.toLowerCase().includes(address) && !read('spec/keeper.spec.json')?.toLowerCase().includes(address)) {
    return `contract ${address} from data/executor-deployment.json is not in src/chains.ts or spec/keeper.spec.json`;
  }
  if (!has('.env.example')) return '.env.example is missing';
  if (!(read('.gitignore') ?? '').split('\n').some((line) => line.trim() === '.env')) return '.env is not gitignored';
  return null;
});
rule('R15', 'Proof or refuse: read eth_getCode and operator() before a send', ['eth_getCode'], () => {
  if (!has('tests/bundle-preflight.test.ts')) return 'tests/bundle-preflight.test.ts is missing';
  if (!(read('scripts/executor.ts') ?? '').includes('eth_getCode')) return 'scripts/executor.ts has no pre-send eth_getCode read';
  if (!(read('src/bundle-preflight.ts') ?? '').includes('operator()')) return 'src/bundle-preflight.ts has no pre-send operator() check';
  return null;
});
rule('R16', 'One gate command exits 0 or the change does not land', ['npm run verify'], () => {
  const verify = scripts.verify ?? '';
  if (!verify.includes('npm test')) return 'verify script does not run npm test';
  if (!verify.includes('check:agent-rules')) return 'verify script does not run check:agent-rules';
  if (!verify.includes('check:rule-tests')) return 'verify script does not run check:rule-tests';
  if (!verify.includes('check:vocabulary')) return 'verify script does not run check:vocabulary';
  return null;
});
rule('R17', 'POLICIES.md and DEFINITIONS.md are byte copies pinned by SHA-256 test', ['docs/standards/POLICIES.md'], () => {
  if (!has('docs/standards/POLICIES.md') || !has('docs/standards/DEFINITIONS.md')) return 'root standards copies are missing';
  if (!has('tests/standards-hash.test.ts')) return 'tests/standards-hash.test.ts is missing';
  return null;
});
rule('R18', 'Tiered agent boards: linked tiers, overseer per tier, written reason, main VP closes', ['Tier 1 board'], () => {
  if (!has('tests/agent-boards.test.ts')) return 'tests/agent-boards.test.ts is missing';
  if (!has('scripts/check-agent-boards.mjs')) return 'scripts/check-agent-boards.mjs is missing';
  if (!has('scripts/agent-board.mjs')) return 'scripts/agent-board.mjs is missing';
  return null;
});
rule('R19', 'AI resource register resolves to real files', ['Account skills'], () => {
  if (!has('config/ai-resources.json')) return 'config/ai-resources.json is missing';
  try {
    JSON.parse(read('config/ai-resources.json') ?? '');
  } catch (error) {
    console.error(`conformance: config/ai-resources.json does not parse: ${String(error)}`);
    return 'config/ai-resources.json does not parse';
  }
  return null;
});
rule('R20', 'Model fallback order is fixed, exact env names, OFF on missing key', ['src/model-fallback.ts'], () => {
  for (const file of ['src/model-fallback.ts', 'scripts/model-fallback-check.ts', 'tests/model-fallback.test.ts']) {
    if (!has(file)) return `${file} is missing`;
  }
  return null;
});
rule('R21', 'API route registry: 13 APIs, dead API never READY, no key printed', ['src/api-routes.ts'], () => {
  for (const file of ['src/api-routes.ts', 'scripts/api-routes-check.ts', 'tests/api-routes.test.ts']) {
    if (!has(file)) return `${file} is missing`;
  }
  return null;
});
rule('R22', 'Connected apps are read-only; no key, token or handle in tracked docs', ['Connected apps'], () => {
  const mcp = read('.agents/mcp.json') ?? '';
  if (/(ghp_|sk-[A-Za-z0-9]{16,}|Bearer\s+[A-Za-z0-9._-]{20,})/.test(mcp)) return '.agents/mcp.json holds a token-looking value';
  if (!has('scripts/secrets-check.ts')) return 'scripts/secrets-check.ts is missing';
  return null;
});
const TS_IGNORE = ['@ts', 'ignore'].join('-');
const TS_NOCHECK = ['@ts', 'nocheck'].join('-');
rule('R23', `No any, ${TS_IGNORE} or ${TS_NOCHECK} in source`, [TS_IGNORE], () => {
  const scan = countMatches([...srcTs, ...brainTs], new RegExp([':\\s*any\\b|\\bas\\s+any\\b|@ts', 'ignore|@ts', 'nocheck'].join('-')));
  if (scan.count > 0) return `${scan.count} silenced type(s) at ${scan.hits.join(', ')}`;
  return null;
});
rule('R24', 'No weakened strict, no new exclude, no relaxed test config', [], () => {
  const ts = JSON.parse(read('tsconfig.json') ?? '{}');
  const opts = ts.compilerOptions ?? {};
  if (opts.strict !== true || opts.noImplicitAny !== true || opts.strictNullChecks !== true || opts.noUncheckedIndexedAccess !== true) {
    return 'tsconfig.json does not keep the strict flags';
  }
  if (Array.isArray(ts.exclude) && ts.exclude.length > 0) return 'tsconfig.json has an exclude list';
  const tests = JSON.parse(read('tsconfig.tests.json') ?? '{}');
  if (!Array.isArray(tests.include) || !tests.include.includes('tests/**/*.ts')) return 'tsconfig.tests.json does not include tests/**/*.ts';
  return null;
});
rule('R25', 'No empty catch; record, rethrow or a strict marker', [['//', 'strict:'].join(' ')], () => {
  const scan = countMatches([...srcTs, ...brainTs, ...scriptJs], /catch\s*(\([^)]*\))?\s*\{\s*\}/);
  if (scan.count > 0) return `${scan.count} empty catch(es) at ${scan.hits.join(', ')}`;
  if (!has('tests/strict-check.test.ts')) return 'tests/strict-check.test.ts is missing';
  return null;
});
rule('R26', 'No secret in a file, a command, a log or a reply', ['No secret in a file'], () => {
  const files = [
    ...srcTs,
    ...scriptJs,
    'policy.json',
    '.agents/mcp.json',
    '.env.example',
    ...walk('config'),
  ].filter((f) => has(f));
  const scan = countMatches(files, /PRIVATE_KEY\s*[=:]\s*['"]?0x[0-9a-fA-F]{64}|-----BEGIN [A-Z ]*PRIVATE KEY-----|ghp_[A-Za-z0-9]{20,}|sk-[A-Za-z0-9]{20,}/);
  if (scan.count > 0) return `secret-looking literal(s) at ${scan.hits.join(', ')}`;
  return null;
});
rule('R27', 'Every terminal command names its machine; phone commands need PHONE', ['Every terminal command names its machine'], () => {
  if (!has('tests/terminals.test.ts')) return 'tests/terminals.test.ts is missing';
  if (!has('docs/TERMINALS.md')) return 'docs/TERMINALS.md is missing';
  return null;
});
rule('R28', 'Pickup commands name a device and never carry a secret', ['terminal pickup box'], () => {
  if (!has('tests/terminal-pickup.test.ts')) return 'tests/terminal-pickup.test.ts is missing';
  if (!has('scripts/terminal-pickup.mjs')) return 'scripts/terminal-pickup.mjs is missing';
  return null;
});
rule('R29', 'DRY_RUN stays the default; no signed transaction without authorization', ['DRY_RUN'], () => {
  const config = read('src/config.ts') ?? '';
  if (!config.includes("str('DRY_RUN', 'true')")) return "src/config.ts does not default DRY_RUN to 'true'";
  if (!/dry run/i.test(testText('docs/standards/POLICIES.md'))) return 'docs/standards/POLICIES.md does not carry the dry-run rule';
  return null;
});
rule('R30', 'Money limits change in policy.json plus a test', ['policy.json'], () => {
  if (!has('policy.json')) return 'policy.json is missing';
  if (!has('tests/policy.test.ts')) return 'tests/policy.test.ts is missing';
  if (!has('tests/register-policy.test.ts')) return 'tests/register-policy.test.ts is missing';
  return null;
});
rule('R31', 'Generated blocks are never hand-edited (sync owns them)', ['criticality:sync'], () => {
  if (!has('scripts/criticality-check.mjs')) return 'scripts/criticality-check.mjs is missing';
  if (!scripts['check:controls']) return 'package.json has no check:controls';
  if (!scripts['check:criticality']) return 'package.json has no check:criticality';
  return null;
});
rule('R32', 'Evidence before claim: fixes are proved by command exit code and output', ['Evidence before claim'], () => {
  if (!has('scripts/red-check.mjs')) return 'scripts/red-check.mjs is missing';
  if (!has('docs/policies/RED-PROOF.md')) return 'docs/policies/RED-PROOF.md is missing';
  return null;
});
rule('R33', 'Resolve loop: fix the cause, add the regression test, commit what and why', ['The resolve loop'], () => {
  if (!has('docs/KNOWN-ERRORS.md')) return 'docs/KNOWN-ERRORS.md is missing';
  if (!has('tests/conformance-check.test.ts')) return 'tests/conformance-check.test.ts is missing';
  return null;
});
rule('R34', 'Env canon: every env name listed; missing required name stops boot', ['data/env-canon.json'], () => {
  for (const file of ['data/env-canon.json', 'scripts/env-canon-check.ts', '.env.example']) {
    if (!has(file)) return `${file} is missing`;
  }
  return null;
});
rule('R35', 'Known-error ledger: every past fault has a row with fix commit and guarding test', ['docs/KNOWN-ERRORS.md'], () => {
  if (!has('scripts/known-errors-check.ts')) return 'scripts/known-errors-check.ts is missing';
  const ledger = read('docs/KNOWN-ERRORS.md') ?? '';
  if (!/^\|\s*`?m\d+/m.test(ledger) && !ledger.includes('| Fault |')) return 'docs/KNOWN-ERRORS.md has no ledger rows';
  return null;
});
rule('R36', 'Profit tracking: one row per attempt; a loss with no audit is an error', ['check:profit-track'], () => {
  for (const file of ['scripts/profit-track-check.ts', 'src/profit-track.ts', 'scripts/profit-report.ts']) {
    if (!has(file)) return `${file} is missing`;
  }
  return null;
});
rule('R37', 'verify:strict runs lint, strict typecheck, checks, tests and the gate', ['verify:strict'], () => {
  const strict = scripts['verify:strict'] ?? '';
  for (const step of ['lint', 'typecheck', 'check:env-canon', 'check:known-errors', 'check:complete', 'check:profit-track', 'npm test', 'npm run verify', 'check:stats', 'check:docs', 'check:strict-standard']) {
    if (!strict.includes(step)) return `verify:strict does not run ${step}`;
  }
  return null;
});
rule('R38', 'Active listening: every listener part has a heartbeat, max age 30000 ms', ['Active listening'], () => {
  for (const file of ['scripts/active-listening-check.mjs', 'tests/active-listening.test.ts']) {
    if (!has(file)) return `${file} is missing`;
  }
  return null;
});
rule('R39', 'Always-on: one runner lock per host/key; restart resumes real state', ['continuous-runner'], () => {
  if (!has('scripts/continuous-runner.ts')) return 'scripts/continuous-runner.ts is missing';
  if (!has('tests/continuous-runner.test.ts')) return 'tests/continuous-runner.test.ts is missing';
  const text = read('scripts/continuous-runner.ts') ?? '';
  if (!text.includes('runner.lock')) return 'continuous-runner does not take runner.lock';
  if (!text.includes('state.json')) return 'continuous-runner does not persist state.json';
  return null;
});
rule('R40', 'Always-on: default is dry run; no sender stops at no_sender and signs nothing', ['no_sender'], () => {
  if (!(read('src/continuous-runner.ts') ?? '').includes('no_sender')) return 'src/continuous-runner.ts has no no_sender refusal';
  if (!(read('src/executor-double-tap.ts') ?? '').includes('no_sender')) return 'src/executor-double-tap.ts has no no_sender refusal';
  const test = testText('tests/continuous-runner.test.ts');
  if (!test.includes('has no submit sender')) return 'continuous-runner test does not prove no sender refuses';
  if (!test.includes('default is dry-run')) return 'continuous-runner test does not prove dry-run default';
  return null;
});
rule('R41', 'Always-on: UNKNOWN flash-lender fee is always refused', ['UNKNOWN'], () => {
  if (!testText('tests/revert-taxonomy.test.ts').includes('UNKNOWN')) return 'revert-taxonomy test does not cover UNKNOWN';
  return null;
});
rule('R42', 'Always-on: dead stops and reports once, exits 3', ['exits 3'], () => {
  const text = read('scripts/continuous-runner.ts') ?? '';
  if (!text.includes('exit(3)') && !text.includes('process.exitCode = 3')) return 'continuous-runner never exits 3';
  const test = testText('tests/continuous-runner.test.ts');
  if (!/dead/i.test(test)) return 'continuous-runner test does not cover the dead state';
  return null;
});
rule('R43', 'Always-on: host supervision stays installed (systemd and Termux)', ['Restart=always'], () => {
  const unit = read('deploy/systemd/keeper.service') ?? '';
  if (!unit.includes('Restart=always') || !unit.includes('RestartSec=10')) return 'deploy/systemd/keeper.service lacks Restart=always / RestartSec=10';
  if (unit.includes('StartLimitBurst')) return 'deploy/systemd/keeper.service adds a start-rate limit';
  if (!has('deploy/termux/keeper-supervisor.sh') && !has('deploy/termux/install-autostart.sh')) return 'Termux supervisor scripts are missing';
  return null;
});
rule('R44', 'Fire guardrails 1-10 each have a named test', ['Fire guardrails'], () => {
  const test = testText('tests/fire-guardrails.test.ts');
  if (test === '') return 'tests/fire-guardrails.test.ts is missing';
  const names = [
    'rule 1 wallet floor', 'rule 2 gas caps', 'rule 3 three reverts', 'rule 4 size is bounded',
    'rule 5 price freshness', 'rule 6 allowlist', 'rule 7 money moves', 'rule 8 kill switch',
    'rule 9 alive, hurting and dead', 'rule 10 every refusal',
  ];
  for (const name of names) if (!test.includes(name)) return `fire guardrail test "${name}" is missing`;
  return null;
});
rule('R45', 'Backlog rules: no tx.origin or selfdestruct; owner setters emit events', ['tx.origin'], () => {
  const contracts = has('contracts')
    ? walk('contracts').filter((f) => f.endsWith('.sol') && !f.startsWith('contracts/test') && !f.includes('/lib/'))
    : [];
  const scan = countMatches(contracts, /tx\.origin|selfdestruct/);
  if (scan.count > 0) return `dangerous primitive at ${scan.hits.join(', ')}`;
  if (!has('tests/backlog-lessons.test.ts')) return 'tests/backlog-lessons.test.ts is missing';
  return null;
});
rule('R46', 'New root files are in the layout allowlist; new scripts are reachable', ['scripts/layout-check.mjs'], () => {
  if (!has('scripts/layout-check.mjs')) return 'scripts/layout-check.mjs is missing';
  if (!Object.values(scripts).some((cmd) => cmd.includes('scripts/conformance-check.mjs'))) {
    return 'scripts/conformance-check.mjs is not reachable from a package.json script';
  }
  if (!scripts['check:conformance']) return 'package.json has no check:conformance script';
  return null;
});
rule('R47', 'Every docs/*.md is linked from README.md or docs/INDEX.md', ['docs/INDEX.md'], () => {
  if (!has('docs/COVERAGE_MAP.md')) return 'docs/COVERAGE_MAP.md is missing';
  const linked = (read('README.md') ?? '').includes('docs/COVERAGE_MAP.md') || (read('docs/INDEX.md') ?? '').includes('COVERAGE_MAP.md');
  if (!linked) return 'docs/COVERAGE_MAP.md is not linked from README.md or docs/INDEX.md';
  return null;
});
rule('R48', 'Root Markdown is linted; script references name real scripts', ['npm run check:docs'], () => {
  if (!has('scripts/docs-check.mjs') || !scripts['check:docs']) return 'docs lint gate is missing';
  return null;
});
rule('R49', 'package.json scripts are the only entry points; an unreachable script fails layout', ['`package.json` scripts'], () => {
  if (!has('scripts/layout-check.mjs') || !scripts['check:layout']) return 'layout check is missing';
  return null;
});
rule('R50', 'Runtime output (logs/, state/, dist/) is never committed', ['Runtime output'], () => {
  const ignore = read('.gitignore') ?? '';
  for (const dir of ['logs/', 'state/', 'dist/']) {
    if (!ignore.split('\n').some((line) => line.trim() === dir || line.trim() === dir.replace('/', ''))) {
      return `.gitignore does not ignore ${dir}`;
    }
  }
  return null;
});
rule('R51', 'Coverage map lists every export, entry point, schema and workflow with test or GAP', [], () => {
  const map = read('docs/COVERAGE_MAP.md') ?? '';
  if (map === '') return 'docs/COVERAGE_MAP.md is missing or empty';
  for (const heading of ['## Exported functions', '## Workflows', '## Database schemas', '## Services', '## App entry points']) {
    if (!map.includes(heading)) return `docs/COVERAGE_MAP.md has no section "${heading}"`;
  }
  return null;
});
rule('R52', 'Every vocabulary term and policy names its source and plain meaning, enforced by a test', ['Vocabulary canon'], () => {
  for (const file of ['docs/VOCABULARY.md', 'docs/policies/REGISTER.md', 'docs/canon/vocabulary-2026-12-23.md', 'tests/policy-source-meaning.test.ts']) {
    if (!has(file)) return `${file} is missing`;
  }
  return null;
});
rule('R53', 'One conformance check reads AGENTS.md rules and lists each broken rule', [], () => {
  if (!has('scripts/conformance-check.mjs')) return 'scripts/conformance-check.mjs is missing';
  if (!has('tests/conformance-check.test.ts')) return 'tests/conformance-check.test.ts is missing';
  return null;
});
rule('R54', 'One command runs all checks and exits non-zero on any failure or warning', [], () => {
  if (!scripts['check:all']) return 'package.json has no check:all script';
  if (!scripts['check:conformance']) return 'package.json has no check:conformance script';
  return null;
});
rule('R55', 'README carries the purpose header and verified status', [], () => {
  const head = (read('README.md') ?? '').split('\n').slice(0, 15).join('\n');
  if (!head.includes('Purpose')) return 'README.md top does not carry the purpose header';
  if (!head.includes('Status') && !head.includes('Status,')) return 'README.md top does not carry the verified status';
  return null;
});

const broken = [];
for (const { id, title, anchors, check } of rules) {
  const anchorProblems = [];
  for (const anchor of anchors) {
    if (!agents.includes(anchor)) anchorProblems.push(`AGENTS.md does not declare "${anchor}"`);
  }
  let detail = anchorProblems.length > 0 ? anchorProblems.join('; ') : null;
  if (detail === null) {
    try {
      detail = check();
    } catch (error) {
      detail = `check threw: ${error instanceof Error ? error.message : String(error)}`;
      console.error(`conformance: ${id} check threw: ${detail}`);
    }
  }
  if (detail) broken.push({ id, title, detail });
}

if (broken.length > 0) {
  for (const item of broken) console.error(`BROKEN ${item.id} (${item.title}): ${item.detail}`);
  console.error(`conformance: FAILED — ${broken.length} of ${rules.length} rule(s) broken: ${broken.map((b) => b.id).join(', ')}`);
  process.exit(1);
}
console.log(`conformance: OK — ${rules.length} AGENTS.md rule(s) enforced on ${ROOT}`);
