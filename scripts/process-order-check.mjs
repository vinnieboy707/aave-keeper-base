#!/usr/bin/env node
// PURPOSE: Operator script that runs process order check for aave-keeper-base.
/**
 * Process order gate: a step that depends on another step must be scheduled
 * after it. It reads the files the run actually uses and fails when a
 * dependency is moved before the step it needs.
 *
 *   1. package.json verify, lint and ready chains
 *   2. deploy workflow: config check -> deploy gate -> dry-run deploy -> confirm deploy -> record
 *   3. scripts/deploy.ts: loadConfig -> deploy gate -> resolveSigner -> deployContract
 *   4. scripts/preflight.ts: the 40 readiness rows in dependency order, and the
 *      failure branches that keep every row name
 *   5. src/index.ts and src/keeper.ts: keeper startup and init order
 *   6. SQL files: db/schema.sql, db/shared_ledger_v1.sql, db/public-fee-ledger.sql,
 *      db/public-notify-push.sql and scripts/phone-sql.mjs
 *   7. chain config files for Ethereum mainnet, Base, Arbitrum One and Solana
 *   8. module import cycles under src/ and scripts/
 *
 * Usage:
 *   node scripts/process-order-check.mjs
 *   node scripts/process-order-check.mjs --root /path/to/copy
 */
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';

let root = process.cwd();
const args = process.argv.slice(2);
const rootFlag = args.indexOf('--root');
if (rootFlag !== -1 && args[rootFlag + 1] !== undefined) root = resolve(args[rootFlag + 1]);

const failures = [];
const fail = (message) => failures.push(message);
const read = (rel) => {
  const path = join(root, rel);
  if (!existsSync(path)) {
    fail(`${rel} is missing`);
    return '';
  }
  return readFileSync(path, 'utf8');
};

function lineAt(text, index) {
  return text.slice(0, index).split('\n').length;
}

function findMarker(text, marker) {
  if (marker instanceof RegExp) {
    const match = marker.exec(text);
    return match === null ? undefined : match.index;
  }
  const index = text.indexOf(marker);
  return index === -1 ? undefined : index;
}

/**
 * Every [label, marker] must exist and appear in the given order. A marker
 * found before the marker it follows is reported with both line numbers.
 */
function requireOrder(file, text, pairs) {
  if (text === '') return;
  let previous;
  for (const [label, marker] of pairs) {
    const index = findMarker(text, marker);
    if (index === undefined) {
      fail(`${file}: step "${label}" is missing (expected ${String(marker)})`);
      continue;
    }
    if (previous !== undefined) {
      const [prevLabel, prevIndex] = previous;
      if (index < prevIndex) {
        fail(
          `${file}: "${label}" (line ${lineAt(text, index)}) is scheduled before "${prevLabel}" (line ${lineAt(text, prevIndex)}) that it depends on`,
        );
      }
    }
    previous = [label, index];
  }
}

function requireArrayOrder(file, label, list, pairs) {
  for (const [before, after] of pairs) {
    const a = list.indexOf(before);
    const b = list.indexOf(after);
    if (a === -1) fail(`${file}: ${label} has no step "${before}"`);
    if (b === -1) fail(`${file}: ${label} has no step "${after}"`);
    if (a !== -1 && b !== -1 && b < a) fail(`${file}: ${label} runs "${after}" before "${before}" that it depends on`);
  }
}

// --- 1. package.json chains ---------------------------------------------------
const packageText = read('package.json');
let scripts = {};
if (packageText !== '') {
  try {
    scripts = JSON.parse(packageText).scripts ?? {};
  } catch (error) {
    fail(`package.json is not valid JSON: ${error instanceof Error ? error.message : String(error)}`);
  }
}
const stepsOf = (name) =>
  typeof scripts[name] === 'string'
    ? scripts[name]
        .split('&&')
        .map((part) => part.trim())
        .filter((part) => part !== '')
    : [];
requireArrayOrder('package.json', 'verify', stepsOf('verify'), [
  ['npm run lint:eslint', 'npm run typecheck'],
  ['npm run typecheck', 'npm run compile:contract'],
  ['npm run compile:contract', 'npm run check:contracts'],
  ['npm run check:contracts', 'npm run check:contract-address'],
  ['npm run check:contract-address', 'npm test'],
  ['npm test', 'npm run check:chains'],
  ['npm run check:chains', 'npm run check:active-listening'],
  ['npm run check:active-listening', 'npm run check:canon'],
  ['npm run check:canon', 'npm run check:process-order'],
]);
requireArrayOrder('package.json', 'lint', stepsOf('lint'), [
  ['npm run lint:eslint', 'npm run typecheck'],
  ['npm run typecheck', 'npm run check:config'],
  ['npm run check:config', 'npm run check:strict'],
  ['npm run check:strict', 'npm run check:docs'],
]);
requireArrayOrder('package.json', 'ready', stepsOf('ready'), [
  ['npm run compile:contract', 'npm run check:config'],
  ['npm run check:config', 'npm run keys:check'],
  ['npm run keys:check', 'npm run preflight'],
]);

// --- 2. deploy workflow -------------------------------------------------------
const workflow = read('.github/workflows/deploy.yml');
requireOrder('.github/workflows/deploy.yml', workflow, [
  ['configuration check (secrets and addresses)', '- name: Check the deployment configuration'],
  ['five-agent deploy gate (verify, proof, rollback)', 'run: npm run deploy:gate'],
  ['dry-run deploy (signs nothing)', 'run: npm run deploy:contract'],
  ['confirm deploy (signs and sends)', 'npm run deploy:contract -- --confirm'],
  ['record the deployment', '- name: Record the deployment'],
]);

// --- 3. deploy script ---------------------------------------------------------
const deploy = read('scripts/deploy.ts');
requireOrder('scripts/deploy.ts', deploy, [
  ['load config', 'const cfg = loadConfig();'],
  ['run the deploy gate before the deploy key is read', 'deploy gate: running npm run deploy:gate before the deploy key is read'],
  ['read the deploy signer', "const signerKey = resolveSigner('deploy');"],
  ['send the deploy transaction', 'wallet.deployContract('],
]);

// --- 4. readiness rows in dependency order ------------------------------------
const preflight = read('scripts/preflight.ts');
requireOrder('scripts/preflight.ts', preflight, [
  ['policy loads and policy limit rows', 'const loadsRow = policyLoadsRow('],
  ['alert configuration', 'alertChannelCount(alerts)'],
  ['sanctions list', 'const row = sanctionsListRow({ screening: true, size: list.size'],
  ['policy state not halted', 'const stateRow = policyStateRow('],
  ['kill switch clear', 'const killRow = killSwitchRow('],
  ['secret file permissions', 'const secretRow = secretFilePermissionsRow('],
  ['audit chain intact', 'const auditRow = auditChainRow('],
  ['contract artifact', 'const artifactRow = contractArtifactRow('],
  ['payout event in ABI', "check('payout event in ABI', payoutRow.ok"],
  ['keeper ABI matches the compiled artifact', 'const abiRow = keeperAbiRow('],
  ['chain is mainnet (after the artifact rows)', 'const chainRow = chainMainnetRow('],
  ['signer key', 'const signerRow = signerKeyRow({ hasPrivateKey: true'],
  ['flash liquidator configured', 'const liquidatorRow = flashLiquidatorRow('],
  ['roles configured', 'const rolesRow = rolesConfiguredRow('],
  ['approved policy cap rows', 'for (const ceiling of capCeilings(policy))'],
  ['contract code present', 'const codeRow = contractCodePresentRow('],
  ['constructor values match the deploy record', 'const constructorRow = constructorValuesRow('],
  ['cold deploy key removed', 'const residueRow = coldDeployKeyRow('],
  ['contract wiring', 'const wiringRow = contractWiringRow('],
  ['dry run by default', 'const dryRow = dryRunRow('],
  ['gas limit covers measured liquidations', 'const gasRow = gasLimitRow('],
]);
for (const helper of ['artifactReadFailureRows', 'policyLoadFailureRows', 'policyCapsFailureRows']) {
  if (preflight !== '' && !preflight.includes(`for (const row of ${helper}(`)) {
    fail(`scripts/preflight.ts: failure branch must print every row through ${helper}() instead of one short row`);
  }
}
const readiness = read('src/readiness.ts');
function functionBody(text, name) {
  const match = new RegExp(`export function ${name}\\([\\s\\S]*?\\n}`).exec(text);
  return match === null ? '' : match[0];
}
function requireNames(file, body, label, names) {
  if (body === '') {
    fail(`${file}: ${label} is missing`);
    return;
  }
  for (const name of names) {
    if (!body.includes(`'${name}'`)) fail(`${file}: ${label} does not report the row "${name}"`);
  }
}
requireNames('src/readiness.ts', functionBody(readiness, 'artifactReadFailureRows'), 'artifactReadFailureRows', [
  'contract artifact',
  'payout event in ABI',
  'keeper ABI matches the compiled artifact',
]);
requireNames('src/readiness.ts', functionBody(readiness, 'policyLoadFailureRows'), 'policyLoadFailureRows', [
  'payout verification required',
  'tip share is inside its cap',
  'flash funding required',
  'bonus floor set',
  'gas ceiling set',
]);
if (readiness !== '' && !/export function policyLoadFailureRows[\s\S]*?policyLoadsRow\(/.test(readiness)) {
  fail('src/readiness.ts: policyLoadFailureRows must include the policy loads row');
}
const capsBody = functionBody(readiness, 'policyCapsFailureRows');
if (capsBody === '' || !capsBody.includes('APPROVED_LIMITS') || !capsBody.includes('LABELS[key]')) {
  fail('src/readiness.ts: policyCapsFailureRows must name the four approved-limit rows from APPROVED_LIMITS');
}

// --- 5. keeper startup and init order ----------------------------------------
const index = read('src/index.ts');
requireOrder('src/index.ts', index, [
  ['load config', 'const cfg = loadConfig();'],
  ['acquire the single-instance lock', 'const lock = acquireLock('],
  ['attach the keeper signer', 'const signer = attachKeeperSigner(cfg);'],
  ['assess live signer separation', 'const verdict = assessLiveSigner('],
  ['create the RPC client', 'const client = createClient(cfg);'],
  ['prewarm the RPC socket', 'await prewarmRpcSocket('],
  ['check the chain id', 'await client.getChainId()'],
  ['create the wallet', 'createWallet(cfg)'],
  ['start the listeners', 'triggers.start();'],
  ['run the keeper loop', 'await runKeeper('],
]);
const keeper = read('src/keeper.ts');
requireOrder('src/keeper.ts', keeper, [
  ['load the policy', 'const policy = loadPolicy();'],
  ['load the sanctions list', 'const sanctionsList = policy.blockSanctionedBorrowers ? loadSanctions('],
  ['load the alerts', 'const alerts = alertConfigFromEnv();'],
  ['check the webhook warning', 'const webhookWarning = missingWebhookWarning('],
  ['refuse a halted policy state', 'if (state.halted) {'],
  ['start the borrower index', 'const index = new BorrowerIndex('],
  ['start the market reader', 'const reader = new MarketReader('],
  ['install the health-warning reporter', 'opts.onHealthReady?.('],
]);

// --- 6. SQL file order --------------------------------------------------------
requireOrder('db/schema.sql', read('db/schema.sql'), [
  ['create keeper.audit_lines (the parent table)', 'create table if not exists keeper.audit_lines'],
  ['executions foreign key to audit_lines', 'references keeper.audit_lines (seq)'],
]);
requireOrder('db/shared_ledger_v1.sql', read('db/shared_ledger_v1.sql'), [
  ['create public.shared_rules (the parent table)', 'create table if not exists public.shared_rules'],
  ['shared_rule_citations foreign key to shared_rules', 'references public.shared_rules(rule_key)'],
]);
requireOrder('db/public-fee-ledger.sql', read('db/public-fee-ledger.sql'), [
  ['create public.fee_ledger', 'create table if not exists public.fee_ledger'],
  ['create public.tg_notify_fee', 'create or replace function public.tg_notify_fee()'],
  ['create the notify_fee_ins trigger', "execute 'create trigger notify_fee_ins"],
]);
const notifyPush = read('db/public-notify-push.sql');
if (notifyPush !== '' && !notifyPush.includes('create or replace function public.notify_push(')) {
  fail('db/public-notify-push.sql: public.notify_push function is missing; it must exist before db/public-fee-ledger.sql');
}
const phoneSql = read('scripts/phone-sql.mjs');
const sqlList = /export const SQL_FILES = \[([^\]]*)\];/.exec(phoneSql);
const sqlFiles = sqlList === null ? [] : [...sqlList[1].matchAll(/'([^']+)'/g)].map((match) => match[1]);
const expectedSql = ['log_accountability_v1.sql', 'outcome_logs_v1.sql', 'shared_runbook_v1.sql', 'shared_ledger_v1.sql'];
if (JSON.stringify(sqlFiles) !== JSON.stringify(expectedSql)) {
  fail(`scripts/phone-sql.mjs: SQL_FILES order is ${JSON.stringify(sqlFiles)}, expected ${JSON.stringify(expectedSql)}`);
}
for (const name of expectedSql) {
  if (!existsSync(join(root, 'db', name))) fail(`scripts/phone-sql.mjs: db/${name} is missing`);
}

// --- 7. chain config order ----------------------------------------------------
const chainFiles = [
  ['config/chains/ethereum.json', 1, 'ethereum mainnet'],
  ['config/chains/base.json', 8453, 'base'],
  ['config/chains/arbitrum.json', 42161, 'arbitrum one'],
  ['config/solana/chain.json', undefined, 'solana'],
];
for (const [file, chainId, label] of chainFiles) {
  const text = read(file);
  if (text === '') continue;
  let data;
  try {
    data = JSON.parse(text);
  } catch (error) {
    fail(`${file}: not valid JSON: ${error instanceof Error ? error.message : String(error)}`);
    continue;
  }
  if (chainId !== undefined && data.chainId !== chainId) {
    fail(`${file}: ${label} chainId is ${JSON.stringify(data.chainId)}, expected ${chainId}`);
  }
  if (chainId !== undefined && data.rpc?.host === undefined) fail(`${file}: ${label} has no rpc.host`);
  if (chainId === undefined && data.genesisHash === undefined && data.chainId === undefined) {
    fail(`${file}: ${label} has no genesisHash or chainId`);
  }
}
const chainsText = read('src/chains.ts');
for (const [constant, name, chainId] of [
  ['ETHEREUM_CHAIN_ID', 'ethereum', 1],
  ['BASE_CHAIN_ID', 'base', 8453],
  ['ARBITRUM_CHAIN_ID', 'arbitrum one', 42161],
]) {
  if (chainsText !== '' && !chainsText.includes(`chainId: ${constant}`)) {
    fail(`src/chains.ts: chain entry ${name} (${chainId}, chainId: ${constant}) is missing`);
  }
}
if (chainsText !== '' && !chainsText.includes('export const SOLANA_CHAIN_ID')) {
  fail('src/chains.ts: solana chain entry (genesis hash) is missing');
}

// --- 8. module import cycles --------------------------------------------------
function sourceFiles(dir) {
  if (!existsSync(dir)) return [];
  const out = [];
  for (const name of readdirSync(dir)) {
    if (name === 'node_modules' || name.startsWith('.')) continue;
    const full = join(dir, name);
    const info = statSync(full);
    if (info.isDirectory()) out.push(...sourceFiles(full));
    else if (name.endsWith('.ts') && !name.endsWith('.d.ts')) out.push(full);
  }
  return out;
}
const files = [...sourceFiles(join(root, 'src')), ...sourceFiles(join(root, 'scripts'))];
const graph = new Map();
for (const file of files) {
  const text = readFileSync(file, 'utf8')
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/(^|\s)\/\/[^\n]*/g, '$1')
    // A type-only import is erased at runtime, so it cannot form a runtime cycle.
    .replace(/(^|\n)\s*(?:import|export)\s+type\s[\s\S]*?;/g, '$1');
  const deps = [];
  for (const match of text.matchAll(/(?:^|\n)\s*(?:import|export)\s+(?:[^'"]*?\s+from\s+)?['"](\.[^'"]+)['"]/g)) {
    const spec = match[1];
    const base = resolve(dirname(file), spec);
    const candidates = [base.replace(/\.js$/, '.ts'), `${base}.ts`, join(base, 'index.ts')];
    const target = candidates.find((candidate) => candidate.endsWith('.ts') && existsSync(candidate));
    if (target !== undefined && !deps.includes(target)) deps.push(target);
  }
  graph.set(resolve(file), deps);
}
const colour = new Map();
const stack = [];
const cycles = [];
function visit(node) {
  colour.set(node, 'grey');
  stack.push(node);
  for (const next of graph.get(node) ?? []) {
    if (!graph.has(next)) continue;
    const state = colour.get(next);
    if (state === 'grey') {
      const start = stack.indexOf(next);
      cycles.push([...stack.slice(start), next].map((item) => relative(root, item)).join(' -> '));
    } else if (state === undefined) {
      visit(next);
    }
  }
  stack.pop();
  colour.set(node, 'black');
}
for (const node of graph.keys()) if (!colour.has(node)) visit(node);
for (const cycle of cycles) fail(`circular import: ${cycle}`);

if (failures.length > 0) {
  console.error(`process order check failed: ${failures.length} problem(s)`);
  for (const failure of failures) console.error(`  - FAILED: ${failure}`);
  process.exit(1);
}

console.log(
  `process order OK: package chains (verify, lint, ready), deploy workflow and script, 40 readiness rows, keeper startup, SQL files, 4 chains, ${graph.size} TypeScript modules, 0 import cycles`,
);
