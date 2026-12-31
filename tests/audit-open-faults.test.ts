// PURPOSE: Test file that checks audit open faults.test for aave-keeper-base.
/**
 * Guards for open audit faults and open items (m308).
 *
 * Each test pins a fault from docs/audit/UNGUARDED-FAULTS-2026-12-22.md or an
 * open row from docs/AUDIT-RESOLUTION.md. When the wrong text, wrong address,
 * wrong constructor label or missing guard comes back, the named test fails.
 */
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { test } from 'node:test';
import { TARGET_MIN_PROFIT_BPS } from '../src/min-profit-bps.js';
import { SWAP_DEADLINE_SECONDS, swapDeadline } from '../src/prepared.js';

const ROOT = process.cwd();
const text = (path: string): string => readFileSync(`${ROOT}/${path}`, 'utf8');
const json = <T>(path: string): T => JSON.parse(text(path));
interface ReadEntry { id: string; kind: string; address: string; role: string; value?: string | boolean | number | null; codeBytes?: number; codeHash?: string; ok: boolean; reverted?: boolean; block: number; blockHash: string; readAtUtc: string; readAtPt: string }
interface Evidence {
  chainId: number; block: number; blockHash: string; readAtUtc: string; readAtPt: string; reads: ReadEntry[];
  fixedVersion: { deployedAddress: string | null; sameBytecodeAsLive: boolean; liveCodeBytes: number; runtimeBytes: number; liveCodeHash: string; runtimeCodeHash: string };
}
interface ChainConfig { chainId: number; constructor: { vault: { address: string } } }
interface AbiItem { type: string; name?: string; inputs?: { name: string }[] }
interface MainnetRecord { chainId: number; contract: string; codeHash: string; codeBytes: number; readBlock: number; readAt: string; readAtPt: string }
interface StatsAddress { chain_id: number; address: string; source: string; read_block: number; read_at: string; code_hash: string }
interface Stats { addresses: StatsAddress[] }
const flat = (source: string): string => source.replace(/\s+/g, ' ');

const EV = json<Evidence>('data/contract-connections-2026-12-23.json');
const CFG = json<ChainConfig>('config/chains/ethereum.json');
const SRC = text('contracts/FlashLiquidator.sol');
const ABI: AbiItem[] = json<AbiItem[]>('contracts/build/contracts_FlashLiquidator_sol_FlashLiquidator.abi');
const ABI_NAMES: string[] = ABI.filter((item) => item.type === 'function').map((item) => item.name ?? '');
const RESOLUTION = text('docs/AUDIT-RESOLUTION.md');
const UNGUARDED = text('docs/audit/UNGUARDED-FAULTS-2026-12-22.md');
const PLAN = text('docs/UNIVERSAL-DEPLOY-PLAN.md');
const read = (id: string): ReadEntry => {
  const found = EV.reads.find((entry) => entry.id === id);
  assert.ok(found, `connection read ${id} is missing`);
  assert.equal(found.ok, true, `connection read ${id} failed`);
  return found;
};
const between = (source: string, start: string, end: string, message: string): string => {
  const from = source.indexOf(start);
  assert.notEqual(from, -1, `${message}: start marker not found: ${start}`);
  const to = source.indexOf(end, from + start.length);
  assert.notEqual(to, -1, `${message}: end marker not found: ${end}`);
  return source.slice(from, to + end.length);
};
const row = (id: string): string => {
  const line = RESOLUTION.split('\n').find((item) => item.startsWith(`| ${id} |`));
  assert.ok(line, `AUDIT-RESOLUTION.md must keep the ${id} row`);
  return line!;
};

test('audit open fault: supabase gap names the companion audit, not a missing local path', () => {
  const doc = text('docs/supabase-gap-2026-12-20.md');
  const companionPath = ['docs', 'audit', 'edge-function-drift-2026-12-19.md'].join('/');
  assert.equal(existsSync(`${ROOT}/${companionPath}`), false, 'the companion audit does not live in this repository');
  assert.doesNotMatch(doc, new RegExp('`' + companionPath.replace(/[.]/g, '\\.') + '`'), 'supabase gap must not name a local audit path that does not exist in this tree');
  const companion = doc.match(/companion[\s\S]{0,80}?chronos-console/g) ?? [];
  assert.ok(companion.length >= 2, `both references must say the audit is in the companion chronos-console repository (found ${companion.length})`);
});

test('audit open fault: every docs/audit path named in an instruction doc exists', () => {
  const HISTORY = new Set([
    'docs/CHANGELOG.md',
    'docs/TEST-RED-PROOFS.md',
    'docs/audit/UNGUARDED-FAULTS-2026-12-22.md',
    'docs/audit/m191-m186-fix-and-m181-settlement-2026-12-19.md',
  ]);
  const walk = (dir: string): string[] => {
    const out: string[] = [];
    for (const entry of readdirSync(`${ROOT}/${dir}`, { withFileTypes: true })) {
      const rel = `${dir}/${entry.name}`;
      if (entry.isDirectory()) out.push(...walk(rel));
      else if (entry.name.endsWith('.md')) out.push(rel);
    }
    return out;
  };
  const missing: string[] = [];
  for (const file of [...walk('docs'), 'AGENTS.md', 'README.md']) {
    if (HISTORY.has(file) || file === 'docs/audit/CONTRACT-CONNECTIONS-2026-12-23.md') continue;
    const body = text(file);
    for (const match of body.matchAll(/docs\/audit\/[A-Za-z0-9_.-]+\.md/g)) {
      if (match[0].includes('CONTRACT-CONNECTIONS-2026-12-23')) continue;
      if (!existsSync(`${ROOT}/${match[0]}`)) missing.push(`${file}: ${match[0]}`);
    }
  }
  assert.deepEqual(missing, [], `instruction docs name missing audit files: ${missing.join(', ')}`);
});

test('audit open fault: check:stats carries a live mainnet code-hash record', () => {
  const record = json<MainnetRecord>('data/mainnet-deployment.json');
  const live = read('live-flash-liquidator');
  assert.equal(record.chainId, 1, 'mainnet record chain id must be 1');
  assert.equal(record.contract, '0xeD36Fb8eb38804bf3E9685aeEc9190E36BDeC0Fa', 'mainnet record contract must be the live FlashLiquidator');
  assert.equal(record.codeHash, live.codeHash, 'mainnet record code hash must equal the chain read');
  assert.equal(record.codeBytes, live.codeBytes, 'mainnet record code bytes must equal the chain read');
  assert.equal(record.codeBytes, 7678, 'mainnet record code bytes must be 7,678');
  assert.equal(record.readBlock, EV.block, 'mainnet record block must equal the evidence block');
  assert.equal(record.readAt, EV.readAtUtc, 'mainnet record read time must equal the evidence read time');
  assert.equal(record.readAtPt, EV.readAtPt, 'mainnet record PT read time must equal the evidence read time');
  const stats = json<Stats>('data/stats.json');
  const stored = stats.addresses.find((entry) => entry.chain_id === 1);
  assert.ok(stored, 'data/stats.json must hold a chain 1 address record');
  assert.equal(stored.address, record.contract, 'stats mainnet address must equal the record');
  assert.equal(stored.source, 'data/mainnet-deployment.json#contract', 'stats mainnet source pointer must name the record contract field');
  assert.equal(stored.read_block, record.readBlock, 'stats mainnet read block must equal the record');
  assert.equal(stored.read_at, record.readAt, 'stats mainnet read time must equal the record');
  assert.equal(stored.code_hash, record.codeHash, 'stats mainnet code hash must equal the record');
  const base = stats.addresses.find((entry) => entry.chain_id === 8453);
  assert.ok(base, 'the Base v4 address record must remain');
  assert.equal(stats.addresses.length, 2, 'stats addresses must hold the Base v4 and mainnet records');
  const checker = text('scripts/check-stats.mjs');
  assert.match(checker, /const CHAINS = 'src\/chains\.ts'/, 'check:stats must read the chain table for non-Base pins');
  assert.match(checker, /flashLiquidator:/, 'check:stats must match the flashLiquidator entry in src/chains.ts');
  const run = spawnSync(process.execPath, ['scripts/check-stats.mjs'], { cwd: ROOT, encoding: 'utf8' });
  assert.equal(run.status, 0, `check:stats must pass:\n${run.stdout}\n${run.stderr}`);
  assert.match(run.stdout, /PASS addresses: 2 address record\(s\)/, 'check:stats must report both address records');
  assert.match(run.stdout, /PASS provenance: \d+ addresses/, 'check:stats must pass the provenance rule with the new addresses');
});

test('audit open fault: the m254 check:stats record is marked superseded', () => {
  const doc = text('docs/audit/m254-check-stats-gate-2026-12-22.md');
  assert.match(doc, /^# m254 check:stats gate record\n\n> \*\*Superseded record \(m308, 2026-12-23\)\.\*\*/, 'm254 must open with the superseded banner');
  assert.match(doc, /check:stats`? now runs 5 rules/, 'the banner must say check:stats now runs 5 rules');
  assert.match(doc, /provenance rule covers every address in `docs\/` and `data\/`/, 'the banner must name the provenance rule');
  assert.match(doc, /m265: 31,765 addresses/, 'the banner must name the m265 supersession and current count');
  const run = spawnSync(process.execPath, ['scripts/check-stats.mjs'], { cwd: ROOT, encoding: 'utf8' });
  assert.equal(run.status, 0);
  assert.match(run.stdout, /stats OK: 5 rules, 0 failed/, 'the live gate must still run 5 rules');
});

test('audit open fault: maker-sky S11 read times carry a confirmation note', () => {
  const doc = text('docs/research/maker-sky-liquidations-2026-12-19.md');
  assert.match(doc, /\*\*S11 read-time note \(m308, 2026-12-23\)\.\*\*/, 'S11 must carry the read-time note');
  const note = between(doc, '**S11 read-time note', 'second-method proof.', 'S11 note');
  assert.match(note, /m167 finding 8/, 'the note must name m167 finding 8');
  assert.match(note, /not a\s+second-method proof/, 'the note must say the times are not a second-method proof');
  assert.match(note, /42 chunks through flashbots and 58 through mevblocker/, 'the note must keep the corrected re-scan counts');
  assert.match(doc, /^\| S11 \|[^\n]*06:29:42 PST[^\n]*06:43:20 PST/m, 'the S11 source row must keep its original recorded times');
});

test('audit open fault: deploy plan constructor labels match the artifact ABI names', () => {
  const ctor = ABI.find((item) => item.type === 'constructor');
  assert.ok(ctor && ctor.inputs, 'ABI constructor must exist');
  const names: string[] = ctor.inputs.map((input) => input.name);
  const block = between(PLAN, '| Constructor argument |', '\n\nEncoded initcode', 'constructor argument table');
  const labels = [...block.matchAll(/^\| `([A-Za-z0-9_]+)`/gm)].map((match) => match[1]);
  assert.deepEqual(labels, names, 'plan constructor labels must equal the ABI constructor input names');
  assert.deepEqual(names, ['owner_', 'operator_', 'vault_', 'pool_', 'router_', 'oracle_', 'minProfitBps_'], 'constructor names changed');
  assert.ok(!/^\| `(owner|operator|vault|pool|router|oracle|minProfitBps)` \|/m.test(block), 'a plan label drops the trailing underscore');
});

test('audit open fault: closed rows in UNGUARDED-FAULTS stay closed with their tests', () => {
  assert.match(UNGUARDED, /CLOSED \(m298, 2026-12-22\)/, 'm298 row must stay marked closed');
  assert.match(UNGUARDED, /CLOSED \(m295, head `9baeb27`, 2026-12-22\)/, 'm295 row must stay marked closed');
  assert.match(text('src/phone-command.ts'), /rotation state unknown/, 'm298 fix must stay in place');
  assert.ok(text('tests/keeper-command.test.ts').includes('rotation state unknown'), 'm298 must keep its test');
  assert.ok(existsSync(`${ROOT}/tests/security-check.test.ts`), 'm295 security-check test must exist');
  assert.ok(existsSync(`${ROOT}/tests/script-failure-gate.test.ts`), 'm295 script-failure-gate test must exist');
  const section3 = UNGUARDED.slice(UNGUARDED.indexOf('## 3. Faults still unguarded'));
  const openRows = section3.split('\n').filter((line) => line.startsWith('| ') && !line.startsWith('| ---') && !line.includes('CLOSED') && !line.startsWith('| Fault '));
  assert.equal(openRows.length, 5, `section 3 should list the 5 faults guarded by this file; found ${openRows.length}`);
});

test('audit open item M-1 and M-3: the floor is an owner choice, live 10 bps, target 1 bps', () => {
  assert.equal(read('live-min-profit-bps').value, '10', 'live floor must stay 10 bps');
  assert.match(text('spec/keeper.spec.json'), /"floorBps": 1/, 'spec deployed floor must stay 1 bps');
  const floor = text('src/min-profit-bps.ts');
  assert.equal(TARGET_MIN_PROFIT_BPS, 1, 'owner target must stay 1 bps, not 0');
  assert.match(floor, /export const TARGET_MIN_PROFIT_BPS = 1;/, 'owner target must stay 1 bps, not 0');
  assert.match(floor, /export const COLD_OWNER = '0xbdf5cC5F73e81E5BE2d495f04BAc1A864372407a'/, 'cold owner must match chain');
  assert.match(floor, /export const MIN_PROFIT_BPS_CONTRACT = '0xeD36Fb8eb38804bf3E9685aeEc9190E36BDeC0Fa'/, 'floor tool must target the live contract');
  assert.match(PLAN, /owner target 1 bps/, 'deploy plan must record the owner 1 bps target');
  assert.ok(!/^\| \d+[a-z]? \| `setMinProfitBps\(/m.test(PLAN), 'Step 1 must not call setMinProfitBps automatically; it is an owner decision');
  assert.match(row('M-1'), /\| Open \|/, 'M-1 must stay open until the owner decides');
  assert.match(row('M-3'), /\| Open \|/, 'M-3 must stay open until the owner decides');
});

test('audit open item M-2: on-chain size, gas and provider bounds are in the fixed source', () => {
  assert.ok(ABI_NAMES.includes('maxLoan') && ABI_NAMES.includes('setMaxLoan'), 'ABI must expose maxLoan and setMaxLoan');
  assert.ok(ABI_NAMES.includes('maxGasPrice') && ABI_NAMES.includes('setMaxGasPrice'), 'ABI must expose maxGasPrice and setMaxGasPrice');
  assert.ok(SRC.includes('mapping(address => uint256) public maxLoan;'), 'maxLoan map must exist');
  assert.ok((SRC.match(/if \(cap == 0\) revert CapUnset\(/g) ?? []).length >= 3, 'all three entry points must refuse an unset cap');
  assert.ok((SRC.match(/revert AboveTradeCap\(/g) ?? []).length >= 3, 'all three entry points must refuse an amount above the cap');
  const setMaxLoan = between(SRC, 'function setMaxLoan(address asset, uint256 cap)', 'emit MaxLoanChanged', 'setMaxLoan body');
  assert.match(setMaxLoan, /if \(msg\.sender != owner\) revert NotOwner\(\);/, 'setMaxLoan must be owner-only');
  assert.match(setMaxLoan, /if \(asset\.code\.length == 0\) revert ProviderHasNoCode\(asset\);/, 'setMaxLoan must refuse a codeless asset');
  const gas = between(SRC, 'function _checkGas() internal view', 'function _now()', '_checkGas body');
  assert.match(gas, /if \(cap == 0\) revert GasCapUnset\(\);/, 'gas cap must refuse zero');
  assert.match(gas, /if \(tx\.gasprice > cap\) revert GasPriceAboveCap\(tx\.gasprice, cap\);/, 'gas cap must refuse a higher gas price');
  assert.match(flat(SRC), /function execute\(Route calldata route\) external nonReentrant onlyKeeper \{ if \(paused\) revert Paused\(\);/, 'execute must be keeper-only and pause-gated');
});

test('audit open item L-3: a settlement shortfall stays an alert and the backstop is still an owner decision', () => {
  assert.match(row('L-3'), /\| Open \|/, 'L-3 must stay open until the owner picks alert-only or halt');
  assert.match(row('L-3'), /backstop after the first shortfall/, 'L-3 must still describe the missing backstop');
  const payout = text('src/payout.ts');
  assert.match(payout, /const SHORTFALL_CHECKS = new Set\(\['debtCovered', 'paidToOwner', 'profitAboveMin'\]\);/, 'shortfall checks must stay classified as alerts');
  assert.match(payout, /shortfall/i, 'payout must record the shortfall rule');
  assert.ok(existsSync(`${ROOT}/tests/payout-outcome.test.ts`), 'shortfall behaviour must keep its unit test');
});

test('audit open item I-1: the vault is immutable with no setter', () => {
  assert.match(SRC, /IBalancerVaultRoute public immutable vault;/, 'vault must be immutable');
  assert.equal((SRC.match(/\bvault = /g) ?? []).length, 1, 'vault must be assigned once in the constructor only');
  assert.ok(!SRC.includes('function setVault('), 'no setter may exist for the vault');
  assert.equal(CFG.constructor.vault.address, read('live-vault').value, 'config vault must equal the live vault() answer');
  assert.match(row('I-1'), /\| Open \(info\) \|/, 'I-1 must stay an info item (any vault change is a new audit)');
});

test('audit open item I-2: rescue stays owner-only and available while paused', () => {
  const token = between(SRC, 'function rescueToken(address token, address to, uint256 amount)', 'function rescueETH', 'rescueToken body');
  assert.match(token, /if \(msg\.sender != owner\) revert NotOwner\(\);/, 'rescueToken must be owner-only');
  assert.ok(!token.includes('if (paused)'), 'rescueToken must stay usable while paused (owner-only, deliberate)');
  const eth = between(SRC, 'function rescueETH(address to, uint256 amount)', 'function ', 'rescueETH body');
  assert.match(eth, /if \(msg\.sender != owner\) revert NotOwner\(\);/, 'rescueETH must be owner-only');
  assert.ok(!eth.includes('if (paused)'), 'rescueETH must stay usable while paused (owner-only, deliberate)');
  assert.match(row('I-2'), /keep `rescueToken` available while paused \(owner-only, deliberate\)/, 'I-2 decision must stay recorded');
});

test('audit open item I-3: the floor setter is owner-only and bounded, and a zero live floor is refused', () => {
  const setter = between(SRC, 'function setMinProfitBps(uint256 minProfitBps_)', 'function setPathAllowed', 'setMinProfitBps body');
  assert.match(setter, /if \(msg\.sender != owner\) revert NotOwner\(\);/, 'setMinProfitBps must be owner-only');
  assert.match(setter, /if \(minProfitBps_ > 10_000\) revert BadBps\(\);/, 'setMinProfitBps must bound the floor at 100%');
  assert.match(SRC, /uint256 bps = minProfitBps;\s+if \(bps == 0 \|\| covered == 0\) return 0;/, 'a zero floor disables the profit check, as documented');
  assert.match(text('src/keeper.ts'), /refusing live: a zero floor/, 'the keeper must refuse to run live on a zero floor');
  assert.match(text('src/min-profit-bps.ts'), /setMinProfitBps\(0\)` is accepted by the setter, but makes the floor zero/, 'the zero-floor risk must stay documented');
  assert.match(row('I-3'), /\| Open \(info\) \|/, 'I-3 must stay open as an owner risk');
});

test('audit open item I-4: the swap deadline is pinned to 120 seconds and checked on chain', () => {
  const prepared = text('src/prepared.ts');
  assert.equal(SWAP_DEADLINE_SECONDS, 120, 'deadline constant must stay 120 seconds');
  assert.equal(swapDeadline(1_000_000), 1_120n, 'swapDeadline must add 120 seconds to the signed second');
  assert.match(prepared, /export const SWAP_DEADLINE_SECONDS = 120;/, 'deadline constant must stay 120 seconds');
  assert.match(prepared, /export function swapDeadline\(nowMs: number\): bigint \{\s+return BigInt\(Math\.floor\(nowMs \/ 1000\) \+ SWAP_DEADLINE_SECONDS\);/, 'swapDeadline must add the pinned constant');
  assert.ok((SRC.match(/revert DeadlineExpired\(\);/g) ?? []).length >= 4, 'every entry and swap path must check the deadline');
  assert.match(row('I-4'), /\| Open \(info\) \|/, 'I-4 must stay recorded as an info item');
});

test('audit open item P-A: both forge suites run inside test:contract and verify', () => {
  const pkg = json<{ scripts: Record<string, string> }>('package.json');
  assert.equal(pkg.scripts['test:contract'], 'bash scripts/test-contract.sh', 'test:contract must run the forge script');
  assert.match(pkg.scripts.verify ?? '', /npm run test:contract/, 'verify must run test:contract');
  assert.match(pkg.scripts.verify ?? '', /npm run test:audit/, 'verify must run test:audit');
  const script = text('scripts/test-contract.sh');
  assert.ok(script.includes('forge test "$@"'), 'product forge suite must run');
  assert.ok(script.includes('FOUNDRY_TEST=tests-audit forge test "$@"'), 'adversarial forge suite must run');
  assert.ok(existsSync(`${ROOT}/contracts/test/FlashLiquidator.fork.t.sol`), 'FlashLiquidator fork suite must exist');
  assert.ok(existsSync(`${ROOT}/tests-audit/FlashLiquidator.audit.t.sol`), 'FlashLiquidator audit suite must exist');
  assert.match(row('P-A'), /\| Open \|/, 'P-A row must stay until the forge run is recorded in the resolution page');
});

test('audit open item P-D: the per-day cap stays keeper-only and the gap stays recorded', () => {
  const caps = text('src/caps.ts');
  assert.match(caps, /if \(state\.repaidUsdToday \+ spend\.debtUsd > policy\.maxDailyRepayUsd\)/, 'daily repayment cap check must exist');
  assert.match(caps, /if \(\(state\.gasUsdToday \?\? 0\) \+ spend\.gasUsd > policy\.maxDailyGasUsd\)/, 'daily gas cap check must exist');
  assert.match(caps, /no override lifts a daily cap/, 'daily cap must stay non-overridable');
  assert.doesNotMatch(SRC, /daily|perDay/i, 'the contract has no per-day cap; if one is added, update P-D and this guard');
  assert.match(row('P-D'), /\| Open \|/, 'P-D must stay open until the owner decides or a day view is added');
});

test('audit open item F2: maxLoan is fixed in source, absent from the live legacy build', () => {
  assert.ok(ABI_NAMES.includes('maxLoan') && ABI_NAMES.includes('setMaxLoan'), 'fixed ABI must hold the cap');
  assert.equal(read('live-max-loan-weth').reverted, true, 'live legacy build has no maxLoan getter');
  assert.equal(read('live-max-loan-usdc').reverted, true, 'live legacy build has no maxLoan getter');
  assert.equal(EV.fixedVersion.sameBytecodeAsLive, false, 'the cap is not on chain yet');
  assert.match(row('F2'), /\| Open \|/, 'F2 must stay open until the fixed bytecode is deployed');
  assert.match(PLAN, /A new deploy is required/, 'the plan must say a new deploy is required');
});

test('audit open item F3: provider size is checked against available liquidity and DssFlash maxFlashLoan', () => {
  const check = between(SRC, 'function _checkProviderSize(uint8 p, address providerAddress, address asset, uint256 amount)', 'function _checkProviderAddress', '_checkProviderSize body');
  assert.match(check, /providerAddress\.staticcall\(abi\.encodeWithSignature\("maxFlashLoan\(address\)", asset\)\)/, 'DssFlash size must come from maxFlashLoan');
  assert.match(check, /IAavePoolRoute\.ReserveData memory reserve = pool\.getReserveData\(asset\);/, 'Aave size must read the reserve');
  assert.match(check, /available = IERC20Route\(asset\)\.balanceOf\(reserve\.aTokenAddress\);/, 'Aave size must use the aToken balance, not the Pool balance');
  assert.match(check, /IAavePoolRoute\(providerAddress\)\.getReserveData\(asset\);/, 'Spark size must read its own reserve');
  assert.match(check, /if \(available == 0\) revert AssetNotOffered\(asset\);/, 'zero availability must revert by name');
  assert.match(check, /if \(amount > available\) revert AmountAboveProviderSize\(amount, available\);/, 'an amount above liquidity must revert by name');
  assert.ok((SRC.match(/_checkProviderSize\(/g) ?? []).length >= 3, 'liquidateRoute and execute must call _checkProviderSize');
  assert.match(row('F3'), /\| Open \|/, 'F3 must stay open until the fix is deployed and verified');
  assert.match(text('docs/audit/contract-faults-2026-12-21.md'), /F3/, 'the fault record must keep F3');
});

test('audit open item F4: Euler is repaid by transfer and read by its own balance', () => {
  assert.match(SRC, /function onFlashLoan\(bytes calldata data\) external \{/, 'Euler callback must exist');
  const eulerStart = SRC.indexOf('function onFlashLoan(bytes calldata data) external {');
  assert.notEqual(eulerStart, -1, 'Euler callback start not found');
  const eulerEnd = SRC.indexOf('\n    }\n', eulerStart);
  assert.notEqual(eulerEnd, -1, 'Euler callback end not found');
  const eulerCb = SRC.slice(eulerStart, eulerEnd);
  assert.match(eulerCb, /if \(msg\.sender != _activeProvider\) revert NotProvider\(msg\.sender\);/, 'Euler callback must be provider-gated');
  assert.match(eulerCb, /if \(q\.provider != PROVIDER_EULER\) revert NotProvider\(msg\.sender\);/, 'Euler callback must check the provider id');
  const pulls = between(SRC, 'function _pulls(uint8 provider)', '\n    }', 'puller table');
  assert.ok(!pulls.includes('PROVIDER_EULER'), 'Euler must not be a puller');
  assert.match(flat(SRC), /if \(_pulls\(q\.provider\)\) \{ _approve\(q\.asset, provider, owed\); \} else \{ _transfer\(q\.asset, provider, owed\); \}/, 'non-pullers must be repaid by transfer');
  assert.equal(read('euler-asset').value, '0xC02aaA39b223FE8D0A0e5C4F27eAD9083C756Cc2', 'Euler evault asset must be WETH');
  assert.match(text('contracts/test/LenderConformanceMainnet.fork.t.sol'), /testForkEulerZeroAndPositive/, 'Euler mainnet conformance test must stay');
  assert.match(row('F4'), /\| Open \|/, 'F4 must stay open until the three remaining pullers are read');
});

test('audit open item F5 and F6: the floor is a minimum only and rounds down', () => {
  const floor = between(SRC, 'function _floor(address asset, uint256 borrowed, uint256 minProfitUsd)', 'function _providerOf', '_floor body');
  assert.match(floor, /return fromBps > fromUsd \? fromBps : fromUsd;/, 'the USD floor must only raise the required profit');
  assert.ok(!/return fromBps < fromUsd/.test(floor), 'the floor must never take the lower number');
  assert.match(SRC, /return \(covered \* bps\) \/ 10_000;/, 'profit floor must round down by truncation');
  assert.ok((SRC.match(/revert NotProfitable\(returned, required\);/g) ?? []).length >= 1, 'route settlement must enforce the required floor');
  assert.ok((SRC.match(/revert NotProfitable\(available, required\);/g) ?? []).length >= 1, 'liquidation settlement must enforce the required floor');
  assert.match(text('docs/AUDIT-FIVE-PROPERTIES.md'), /\| F5 \| Low \|/, 'F5 risk must stay recorded in the five-properties audit');
  assert.match(text('docs/AUDIT-FIVE-PROPERTIES.md'), /\| F6 \| Low \|/, 'F6 risk must stay recorded in the five-properties audit');
  assert.match(row('F5'), /Open \(accepted\)/, 'F5 row must stay accepted');
  assert.match(row('F6'), /Open \(accepted\)/, 'F6 row must stay accepted');
});

test('audit open item F7: the V2 fee comes from the pair, is owner-bounded and adds one wei', () => {
  const fee = between(SRC, 'function _v2Fee(uint8 provider, address pair, uint256 borrowed)', 'function _v3Side', '_v2Fee body');
  assert.match(fee, /uint16 bps = v2FeeBps\[pair\];/, 'fee must read the pair map');
  assert.match(fee, /if \(bps == 0\) bps = provider == PROVIDER_PANCAKE_V2 \? 25 : 30;/, 'defaults must be 30 bps (Uniswap V2) and 25 bps (Pancake V2)');
  assert.match(fee, /revert BadV2Fee\(bps\)/, 'unset fee must revert by name');
  assert.match(fee, /return \(borrowed \* bps\) \/ \(10_000 - bps\) \+ 1;/, 'repayment must round up by one wei');
  const setter = between(SRC, 'function setV2Fee(address pair, uint16 bps)', 'function rescueToken', 'setV2Fee body');
  assert.match(setter, /if \(msg\.sender != owner\) revert NotOwner\(\);/, 'setV2Fee must be owner-only');
  assert.match(setter, /if \(bps == 0 \|\| bps > 1_000\) revert BadV2Fee\(bps\);/, 'setV2Fee must bound the fee');
  assert.match(setter, /if \(pair\.code\.length == 0\) revert ProviderHasNoCode\(pair\);/, 'setV2Fee must refuse a codeless pair');
  assert.match(row('F7'), /\| Open \|/, 'F7 row must stay until deployed');
});

test('audit open item V2-GAP: the live bytecode differs from this source and no deploy is claimed', () => {
  const fixed = EV.fixedVersion;
  assert.equal(fixed.sameBytecodeAsLive, false, 'live bytecode must not equal the fixed source');
  assert.equal(fixed.deployedAddress, null, 'the fixed source has no deployed address');
  assert.equal(read('live-flash-liquidator').codeBytes, 7678, 'live code must stay the 7,678-byte legacy build');
  assert.notEqual(fixed.runtimeCodeHash, fixed.liveCodeHash, 'runtime hashes must differ');
  assert.match(row('V2-GAP'), /\| Open \|/, 'V2-GAP must stay open until the deploy is authorised');
  assert.match(text('docs/MAINNET-DEPLOY.md'), /7,678 bytes/, 'MAINNET-DEPLOY must keep the live legacy size');
  assert.match(PLAN, /A new deploy is required/, 'plan must say the F1-F4 fixes ship only with the next deploy');
});

test('audit docs: every audit record has a status row in the m308 report', () => {
  const reportPath = 'docs/audit/CONTRACT-CONNECTIONS-2026-12-23.md';
  assert.ok(existsSync(`${ROOT}/${reportPath}`), 'the m308 audit report must exist');
  const report = text(reportPath);
  const auditDocs = readdirSync(`${ROOT}/docs/audit`).filter((name) => name.endsWith('.md') && name !== 'CONTRACT-CONNECTIONS-2026-12-23.md');
  const missing = auditDocs.filter((name) => !report.includes(`docs/audit/${name}`));
  assert.deepEqual(missing, [], `the m308 report has no status row for: ${missing.join(', ')}`);
  const topAudit = ['AUDIT-2026-12-06.md', 'AUDIT-CANONICAL-537f581.md', 'AUDIT-CLAIMS.md', 'AUDIT-FIVE-PROPERTIES.md', 'AUDIT-RESOLUTION.md', 'PROFIT-AUDIT-REAL.md', 'PROVIDER-AUDIT.md'];
  const missingTop = topAudit.filter((name) => !report.includes(`docs/${name}`));
  assert.deepEqual(missingTop, [], `the m308 report has no status row for: ${missingTop.join(', ')}`);
});
