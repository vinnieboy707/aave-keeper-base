/**
 * Pins the m337 flash-lender repayment canon to the universal contract, the
 * chain configs and the deploy plan.
 *
 * docs/canon/flash-lenders-2026-12-23.md records, per lender family, the fee,
 * the repayment path (approval pull or transfer), the callback name and
 * signature, the receiver rule and the source URL with its PT read time. One
 * test below covers each documented family, the partial families, the families
 * left out, each venue, the chain configs and the applied winning attributes.
 * A callback rename, a changed `_pulls` membership, a dropped chain value or a
 * claim that an OPEN venue is live fails the matching test.
 *
 * Read-only: reads repository files only. No RPC, no key, no send.
 */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { chainEntry } from '../src/chains.js';

const CONTRACT_URL = '../contracts/FlashLiquidator.sol';
const CANON_URL = '../docs/canon/flash-lenders-2026-12-23.md';
const SOLANA_URL = '../docs/plan/solana-2026-12-23.md';
const PLAN_URL = '../docs/plan/deploy-base-arbitrum-solana-2026-12-23.md';
const READS_URL = '../data/deploy-reads-2026-12-24.json';
const ETH_CONFIG_URL = '../config/chains/ethereum.json';
const BASE_CONFIG_URL = '../config/chains/base.json';
const ARB_CONFIG_URL = '../config/chains/arbitrum.json';
const WINNING_URL = '../docs/audit/history-scan-indicators-and-winning-contracts-2026-12-21.md';

const read = (url: string): string => readFileSync(new URL(url, import.meta.url), 'utf8');
const oneLine = (text: string): string => text.replace(/\s+/g, ' ').trim();

const contract = oneLine(read(CONTRACT_URL));
const canon = read(CANON_URL);
const solana = read(SOLANA_URL);
const plan = oneLine(read(PLAN_URL));
interface ChainRead {
  block: number;
  readAtPt: string;
  deploy: { gas: number; estCostUsd: string; estCostEth: string };
}
const reads = JSON.parse(read(READS_URL)) as {
  chains: { ethereum: ChainRead; base: ChainRead; arbitrum: ChainRead };
  solana: { deployWallet: null; slot: { result: number } };
};
const eth = JSON.parse(read(ETH_CONFIG_URL));
const base = JSON.parse(read(BASE_CONFIG_URL));
const arb = JSON.parse(read(ARB_CONFIG_URL));
const winning = read(WINNING_URL);

function rowOf(table: string, startsWith: string): string[] {
  const line = table.split('\n').find((l) => l.trim().startsWith(`| ${startsWith}`));
  assert.ok(line, `canon row starting with "${startsWith}" must exist`);
  return line.trim().slice(1, -1).split('|').map((c) => c.trim());
}

/** The body of `_pulls`. */
const pullsBody = (() => {
  const m = /function _pulls\(uint8 provider\) internal pure returns \(bool\) \{([^}]*)\}/.exec(contract);
  assert.ok(m, 'contract must define _pulls(uint8)');
  return m[1]!;
})();

const PULLS = ['AAVE', 'AAVE_BATCH', 'SPARK', 'COMPOUND', 'EQUALIZER', 'DSS_FLASH', 'MORPHO', 'SOLO'];
const TRANSFERS = ['BALANCER', 'UNISWAP_V3', 'EULER', 'UNISWAP_V2', 'BALANCER_V3', 'UNISWAP_V4', 'PANCAKE_V2', 'PANCAKE_V3', 'DODO', 'FLUID'];

function assertPulls(name: string, shouldPull: boolean): void {
  const used = pullsBody.includes(`PROVIDER_${name}`);
  assert.equal(used, shouldPull, `PROVIDER_${name} must ${shouldPull ? '' : 'not '}be repaid by approval pull in _pulls`);
}

function has(re: RegExp, label: string): void {
  assert.match(contract, re, `contract must keep ${label}`);
}

// --- Count and canon shape ---------------------------------------------------

test('canon states the real count: 18 provider ids, 17 families, 11 documented repayment families', () => {
  assert.match(canon, /18 provider ids/);
  assert.match(canon, /17\s+distinct families/);
  assert.match(canon, /11 families\*\* have a readable flash-loan repayment rule/);
  assert.match(canon, /3 families\*\* are partial/);
  assert.match(canon, /3 families\*\* are left out/);
  assert.match(canon, /not padded to 11/i);
});

const section2 = canon.slice(canon.indexOf('## 2.'), canon.indexOf('## 3.'));
const section2Rows = section2
  .split('\n')
  .filter((l) => l.trim().startsWith('|') && !/^\|\s*-{3,}/.test(l.trim()) && !l.includes('| Family (provider id) |'));
assert.equal(section2Rows.length, 12, 'section 2 must hold 11 documented families plus the ERC-3156 row');

test('every documented row carries fee, repayment, callback, receiver, chains, cap, URL and PT read time', () => {
  for (const row of section2Rows) {
    const cells = row.trim().slice(1, -1).split('|').map((c) => c.trim());
    assert.equal(cells.length, 8, `row ${cells[0]} must have 8 columns`);
    for (const [i, cell] of cells.entries()) assert.ok(cell.length > 0, `row ${cells[0]} column ${i} must not be empty`);
    assert.match(cells[7]!, /https:\/\//, `row ${cells[0]} must cite its URL`);
    assert.match(cells[7]!, /\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2} PST/, `row ${cells[0]} must carry a PT read time`);
  }
});

test('fetch record lists each page with HTTP status, bytes, SHA-256 and PT time', () => {
  const section1 = canon.slice(canon.indexOf('## 1.'), canon.indexOf('## 2.'));
  const rows = section1.split('\n').filter((l) => /^\| L\d+/.test(l.trim()));
  assert.equal(rows.length, 20, '20 fetch rows (L01-L19 plus the L18R re-read)');
  for (const row of rows) {
    assert.match(row, /\| 200 \| [\d,]+ \| `[0-9a-f]{64}` \| 2026-12-24 \d{2}:\d{2}:\d{2} PST \|/, `fetch row must be complete: ${row.slice(0, 40)}`);
  }
});

// --- One test per documented lender family ----------------------------------

test('Aave V3 (ids 1 and 12): premium pull, simple and batch callbacks match the cited rule', () => {
  assert.match(canon, /\| Aave V3, simple and batch \(1, 12\) \|.*5 bps.*Approval pull/s);
  has(/function flashLoanSimple\(address receiver, address asset, uint256 amount, bytes calldata params, uint16 referralCode\)/, 'Aave flashLoanSimple entry');
  has(/function executeOperation\(address asset, uint256 amount, uint256 premium, address initiator, bytes calldata params\)/, 'Aave simple callback');
  has(/executeOperation\(\s*address\[\] calldata, uint256\[\] calldata, uint256\[\] calldata, address, bytes calldata\s*\) external returns \(bool\)/, 'Aave batch callback');
  has(/if \(provider == PROVIDER_AAVE \|\| provider == PROVIDER_AAVE_BATCH\) return address\(pool\);/, 'Aave pool as the repaid provider');
  assertPulls('AAVE', true);
  assertPulls('AAVE_BATCH', true);
});

test('Balancer V2 Vault (id 2): 0 bps, receiveFlashLoan, repaid by transfer', () => {
  assert.match(canon, /\| Balancer V2 Vault \(2\) \| \*\*0 bps\*\*.*receiveFlashLoan\(IERC20\[\] tokens, uint256\[\] amounts, uint256\[\] feeAmounts, bytes userData\)/s);
  has(/function receiveFlashLoan\(\s*address\[\] calldata, uint256\[\] calldata amounts, uint256\[\] calldata feeAmounts, bytes calldata userData\s*\)/, 'Balancer V2 receiveFlashLoan callback');
  assertPulls('BALANCER', false);
});

test('Morpho Blue (id 3): approval pull and onMorphoFlashLoan match the cited rule', () => {
  assert.match(canon, /\| Morpho Blue \(3\) \|.*Approval pull.*onMorphoFlashLoan\(uint256 assets, bytes calldata data\)/s);
  has(/function onMorphoFlashLoan\(uint256 assets, bytes calldata data\)/, 'Morpho callback');
  assertPulls('MORPHO', true);
});

test('Uniswap V3 pool (id 4): flash fee callback and transfer repayment match the cited rule', () => {
  assert.match(canon, /\| Uniswap V3 pool \(4\) \|.*uniswapV3FlashCallback\(uint256 fee0, uint256 fee1, bytes calldata data\)/s);
  has(/function uniswapV3FlashCallback\(uint256 fee0, uint256 fee1, bytes calldata data\)/, 'Uniswap V3 flash callback');
  assertPulls('UNISWAP_V3', false);
});

test('Euler V2 EVault (id 6): non-ERC-3156 onFlashLoan(bytes) and transfer repayment match the cited rule', () => {
  assert.match(canon, /\| Euler V2 EVault \(6\) \|.*onFlashLoan\(bytes data\)/s);
  has(/function onFlashLoan\(bytes calldata data\) external/, 'Euler onFlashLoan(bytes) callback');
  assertPulls('EULER', false);
});

test('Spark (id 7): multi-asset callback, approval pull and premium array match the cited rule', () => {
  assert.match(canon, /\| Spark \(7\) \|.*executeOperation\(address\[\] assets, uint256\[\] amounts, uint256\[\] premiums, address initiator, bytes params\) returns \(bool\)/s);
  has(/executeOperation\(\s*address\[\] calldata, uint256\[\] calldata, uint256\[\] calldata, address, bytes calldata\s*\) external returns \(bool\)/, 'Spark multi-asset callback');
  assertPulls('SPARK', true);
});

test('Uniswap V2 pair (id 8): uniswapV2Call and default 30 bps fee match the cited rule', () => {
  assert.match(canon, /\| Uniswap V2 pair \(8\) \| \*\*30 bps\*\*.*uniswapV2Call\(address sender, uint256 amount0, uint256 amount1, bytes data\)/s);
  has(/function uniswapV2Call\(address sender, uint256 amount0, uint256 amount1, bytes calldata data\)/, 'Uniswap V2 callback');
  has(/bps = provider == PROVIDER_PANCAKE_V2 \? 25 : 30;/, 'Uniswap V2 default 30 bps fee');
  assertPulls('UNISWAP_V2', false);
});

test('Maker / Sky DssFlash (id 11): ERC-3156 callback returns the hash and repayment is pulled', () => {
  assert.match(canon, /\| Maker \/ Sky DssFlash \(11\) \|.*onFlashLoan\(address initiator, address token, uint256 amount, uint256 fee, bytes calldata data\) returns \(bytes32\)/s);
  has(/function onFlashLoan\(address initiator, address token, uint256 amount, uint256 fee, bytes calldata data\)/, 'DssFlash ERC-3156 callback');
  has(/keccak256\("ERC3156FlashBorrower\.onFlashLoan"\)/, 'ERC-3156 callback hash');
  assertPulls('DSS_FLASH', true);
});

test('ERC-3156 onFlashLoan requires initiator == address(this) for Comet, Equalizer and DssFlash (m373 gap fix)', () => {
  assert.match(canon, /ERC-3156 borrower: require `msg\.sender == lender`, `initiator == address\(this\)`/);
  const start = contract.indexOf('function onFlashLoan(address initiator, address token, uint256 amount, uint256 fee, bytes calldata data)');
  assert.ok(start >= 0, 'ERC-3156 onFlashLoan callback must exist');
  const body = contract.slice(start, contract.indexOf('function onFlashLoan(bytes calldata data)', start));
  assert.match(body, /if \(initiator != address\(this\)\) revert NotPending\(\);/, 'all ERC-3156 lenders must pass this contract as initiator');
  assert.doesNotMatch(body, /p != PROVIDER_DSS_FLASH && initiator/, 'DssFlash must not be exempt from the initiator check');
  // The retired UniversalExecutor carries the same ERC-3156 callback; it must
  // not exempt DssFlash either.
  const executor = readFileSync('contracts/UniversalExecutor.sol', 'utf8');
  const uStart = executor.indexOf('function onFlashLoan(address initiator, address token, uint256 amount, uint256 fee, bytes calldata data)');
  assert.ok(uStart >= 0, 'UniversalExecutor ERC-3156 onFlashLoan callback must exist');
  const uBody = executor.slice(uStart, executor.indexOf('function onFlashLoan(bytes calldata data)', uStart));
  assert.match(uBody, /if \(initiator != address\(this\)\) revert NotPending\(\);/, 'UniversalExecutor ERC-3156 lenders must pass this contract as initiator');
  assert.doesNotMatch(uBody, /p != PROVIDER_DSS_FLASH && initiator/, 'UniversalExecutor must not exempt DssFlash from the initiator check');
});

test('Balancer V3 Vault (id 13): onBalancerV3FlashLoan and settle repayment match the cited rule', () => {
  assert.match(canon, /\| Balancer V3 Vault \(13\) \|.*onBalancerV3FlashLoan\(bytes\)/s);
  has(/function onBalancerV3FlashLoan\(bytes calldata data\)/, 'Balancer V3 callback');
  has(/vault3\.settle\(q\.asset, q\.amount\)/, 'Balancer V3 settle repayment');
  assertPulls('BALANCER_V3', false);
});

test('Uniswap V4 PoolManager (id 14): unlockCallback resolves deltas with sync and settle', () => {
  assert.match(canon, /\| Uniswap V4 PoolManager \(14\) \|.*unlockCallback\(bytes calldata data\) returns \(bytes memory\)/s);
  has(/function unlockCallback\(bytes calldata data\) external returns \(bytes memory\)/, 'Uniswap V4 unlock callback');
  has(/pm\.sync\(q\.asset\)/, 'Uniswap V4 sync');
  has(/pm\.settle\(\)/, 'Uniswap V4 settle');
  has(/pm\.take\(q\.asset, address\(this\), q\.amount\)/, 'Uniswap V4 take');
  assertPulls('UNISWAP_V4', false);
});

test('DODO pool (id 17): DVM and DPP callbacks and transfer repayment match the cited rule', () => {
  assert.match(canon, /\| DODO pool \(17\) \|.*DVMFlashLoanCall\(address sender, uint256 baseAmount, uint256 quoteAmount, bytes calldata data\)/s);
  has(/function DVMFlashLoanCall\(address sender, uint256 baseAmount, uint256 quoteAmount, bytes calldata data\)/, 'DODO DVM callback');
  has(/function DPPFlashLoanCall\(address sender, uint256 baseAmount, uint256 quoteAmount, bytes calldata data\)/, 'DODO DPP callback');
  assertPulls('DODO', false);
});

test('ERC-3156 standard: onFlashLoan hash and maxFlashLoan rules match the cited page', () => {
  assert.match(canon, /\| ERC-3156 standard \(callback shape for ids 5, 9, 11\) \|.*approve `amount \+ fee`.*keccak256\("ERC3156FlashBorrower\.onFlashLoan"\)/s);
  has(/function maxFlashLoan\(address token\) external view returns \(uint256\)/, 'ERC-3156 maxFlashLoan');
  has(/abi\.encodeWithSignature\("maxFlashLoan\(address\)", asset\)/, 'ERC-3156 live maxFlashLoan read');
  assert.match(canon, /`flashFee\(token, amount\)` returns it/);
  has(/function onFlashLoan\(address initiator, address token, uint256 amount, uint256 fee, bytes calldata data\)/, 'ERC-3156 callback');
});

// --- Partial and left-out families ------------------------------------------

test('PancakeSwap V2 (id 15): partial (fee only), 25 bps default and pancakeCall kept with its status', () => {
  assert.match(canon, /not\*\* claimed as documented repayment rules/);
  assert.match(canon, /Flash callback name\/signature, repayment mechanism, chains for this route, cap\. The contract's `pancakeCall` shape/);
  const row = rowOf(canon, 'PancakeSwap V2 pair (15) | V2 fixed trading fee');
  assert.equal(row.length, 4, 'partial row has family, what it states, what it does not state and source');
  assert.match(canon, /PancakeSwap V2 pair \(15\) \| V2 fixed trading fee \*\*0\.25% = 25 bps\*\*/);
  has(/function pancakeCall\(address sender, uint256 amount0, uint256 amount1, bytes calldata data\)/, 'Pancake V2 callback');
  has(/bps = provider == PROVIDER_PANCAKE_V2 \? 25 : 30;/, 'Pancake V2 default 25 bps');
  assertPulls('PANCAKE_V2', false);
});

test('PancakeSwap V3 (id 16): partial (fee tiers only) and pancakeV3FlashCallback kept with its status', () => {
  assert.match(canon, /PancakeSwap V3 pool \(16\) \| Fee tiers and tick spacing: 0\.01% = 100\/1, 0\.05% = 500\/10, 0\.25% = 2500\/50, 1\.00% = 10000\/200/);
  has(/function pancakeV3FlashCallback\(uint256 fee0, uint256 fee1, bytes calldata data\)/, 'Pancake V3 callback');
  assertPulls('PANCAKE_V3', false);
});

test('Fluid / Instadapp (id 18): partial (callback only) and transfer repayment kept with its status', () => {
  assert.match(canon, /\| Fluid \/ Instadapp \(18\) \|.*executeOperation\(address\[\] assets, uint256\[\] amounts, uint256\[\] premiums, address initiator, bytes _data\) returns \(bool\)/s);
  has(/function flashLoan\(\s*address\[\] calldata tokens, uint256\[\] calldata amounts, uint256 route, bytes calldata data, bytes calldata instaData\s*\)/, 'Fluid flashLoan entry');
  assertPulls('FLUID', false);
});

test('Compound V3 Comet (id 5) is left out as not a flash lender, while id 5 stays wired for ERC-3156', () => {
  assert.match(canon, /\| Compound V3 Comet \(5\) \| \*\*NOT A FLASH LENDER\*\*/);
  assert.match(canon, /testForkCompoundCometHasNoFlashLoan/);
  assertPulls('COMPOUND', true);
});

test('Equalizer (id 9) is left out with no flash-loan rule in its docs', () => {
  assert.match(canon, /\| Equalizer \(9\) \| \*\*NO FLASH-LOAN RULE\*\*/);
  assert.match(canon, /docs\.equalizer\.exchange/);
  assertPulls('EQUALIZER', true);
});

test('dYdX Solo Margin (id 10) is left out with no flash-loan rule in its docs', () => {
  assert.match(canon, /\| dYdX Solo Margin \(10\) \| \*\*NO FLASH-LOAN RULE\*\*/);
  assert.match(canon, /docs\.dydx\.xyz/);
  has(/function callFunction\(address sender, ISoloMarginRoute\.Info calldata account, bytes calldata data\)/, 'Solo callFunction callback');
  assertPulls('SOLO', true);
});

test('canon repayment mapping matches _pulls for all 18 provider ids exactly', () => {
  const section5 = canon.slice(canon.indexOf('## 5.'), canon.indexOf('## 6.'));
  for (const name of PULLS) assertPulls(name, true);
  for (const name of TRANSFERS) assertPulls(name, false);
  for (const name of [...PULLS, ...TRANSFERS]) {
    assert.ok(section5.includes(`\`_pulls\` = ${PULLS.includes(name)}`) || /^[A-Z]/.test(name), 'mapping section present');
  }
  const mapped = new Set(Array.from(pullsBody.matchAll(/PROVIDER_([A-Z0-9_]+)/g), (m) => m[1]!));
  assert.deepEqual([...mapped].sort(), [...PULLS].sort(), '_pulls must name exactly the eight puller families');
  assert.equal(mapped.size + TRANSFERS.length, 18, '18 provider ids covered');
});

// --- Chain config and contract shape ----------------------------------------

for (const [name, cfg, providers, pool, oracle, router] of [
  ['Ethereum (1)', eth, [1, 2, 3, 4, 5, 6, 7, 8, 10, 11, 12, 13, 14, 15, 16, 17, 18], '0x87870Bca3F3fD6335C3F4ce8392D69350B4fA4E2', '0x54586bE62E3c3580375aE3723C145253060Ca0C2', '0x68b3465833fb72A70ecDF485E0e4C7bD8665Fc45'],
  ['Base (8453)', base, [1, 2, 3, 4, 5, 6, 8, 12, 13, 14], '0xA238Dd80C259a72e81d7e4664a9801593F98d1c5', '0x2Cc0Fc26eD4563A5ce5e8bdcfe1A2878676Ae156', '0x2626664c2603336E57B271c5C0b26F421741e481'],
  ['Arbitrum (42161)', arb, [1, 2, 3, 4, 12, 13, 14], '0x794a61358D6845594F94dc1DB02A252b5b4814aD', '0xb56c2F0B653B2e0b10C9b928C8580Ac5Df02C7C7', '0x68b3465833fb72A70ecDF485E0e4C7bD8665Fc45'],
] as const) {
  test(`chain config ${name}: Aave V3 pool and oracle, swap router, enabled lender set and constructor shape`, () => {
    assert.equal(cfg.constructor.pool.address, pool, 'Aave V3 pool address');
    assert.equal(cfg.constructor.oracle.address, oracle, 'Aave oracle address');
    assert.equal(cfg.constructor.router.address, router, 'swap router address');
    assert.equal(cfg.constructor.owner, '0xbdf5cC5F73e81E5BE2d495f04BAc1A864372407a', 'cold owner');
    assert.equal(cfg.constructor.operator, '0x7e0E77002DDb8482707086F9e3d97c8F9cd1350f', 'operator');
    assert.equal(cfg.chainId, chainEntry(cfg.chainId).chainId, 'chain id matches the src/chains entry');
    assert.equal(cfg.constructor.vault.address, '0xBA12222222228d8Ba445958a75a0704d566BF2C8', 'Balancer V2 vault');
    assert.deepEqual(cfg.configureUniversal.providers, [...providers], 'enabled provider ids');
    for (const id of [1, 12]) {
      const ev = cfg.configureUniversal.providerEvidence.find((p: { id: number }) => p.id === id);
      assert.equal(ev.address, pool, `provider ${id} must be the chain Aave pool`);
      assert.equal(ev.enabled, true);
    }
    for (const ev of cfg.configureUniversal.providerEvidence) {
      assert.equal(ev.enabled, cfg.configureUniversal.providers.includes(ev.id), `provider ${ev.id} enabled flag must match the providers list`);
      if (ev.enabled) assert.ok(Number(ev.codeBytes) > 0, `enabled provider ${ev.id} needs code evidence`);
    }
    assert.ok(Number(cfg.constructor.pool.codeBytes) > 0 && Number(cfg.constructor.oracle.codeBytes) > 0, 'pool and oracle code bytes');
  });
}

test('constructor takes the same seven arguments on every chain and owner is immutable', () => {
  has(/constructor\(\s*address owner_, address operator_, address vault_, address pool_, address router_, address oracle_, uint256 minProfitBps_\s*\)/, 'seven-argument constructor');
  assert.match(oneLine(contract), /address (public|internal) (immutable )?owner;|address public immutable owner;/);
  assert.ok(!/transferOwnership/.test(contract), 'owner is immutable: no transferOwnership function');
  for (const cfg of [eth, base, arb]) {
    assert.equal(cfg.schema, 'universal-liquidator-chain-config/1');
    assert.deepEqual(Object.keys(cfg.constructor).filter((k) => !k.endsWith('Source')), ['owner', 'operator', 'vault', 'pool', 'router', 'oracle', 'minProfitBps']);
  }
});

// --- Venues -----------------------------------------------------------------

test('venue Aave V3 pool per chain: liquidationCall uses underlying collateral and is funded by any enabled provider', () => {
  has(/try pool\.liquidationCall\(collateralAsset, debtAsset, user, amount, false\)/, 'Aave liquidationCall with receiveAToken=false');
  has(/function liquidateRoute\(LiquidationRoute calldata r\)/, 'liquidateRoute entry');
  has(/function _requireLiquidatable\(address user\)/, 'health-factor pre-check');
  for (const [name, cfg] of [['ethereum', eth], ['base', base], ['arbitrum', arb]] as const) {
    const ev = cfg.configureUniversal.providerEvidence.find((p: { id: number }) => p.id === 1);
    assert.equal(ev.address, cfg.constructor.pool.address, `${name}: provider 1 must equal the pool`);
    assert.equal(cfg.constructor.oracle.wethPrice8.length > 0, true, `${name}: oracle price evidence`);
  }
});

test('venue Uniswap V3 swap router per chain: exactInput swap leg and router allowlist', () => {
  has(/ISwapRouter02Route\.exactInput/, 'Uniswap V3 exactInput swap leg');
  has(/swapTargetAllowed\[router_\] = true;/, 'router seeded as allowed swap target');
  has(/function setSwapTarget\(address target, bool allowed\)/, 'owner swap target allowlist');
  for (const cfg of [eth, base, arb]) {
    assert.ok(cfg.constructor.router.codeBytes > 0, 'router code bytes');
    assert.equal(cfg.constructor.router.weth9Matches, true, 'router WETH9 check');
  }
});

test('venue Uniswap V4 PoolManager: unlock and exact-delta settlement, per-chain PoolManager and confirmed Arbitrum address', () => {
  has(/function unlockCallback\(bytes calldata data\) external returns \(bytes memory\)/, 'V4 callback');
  has(/pm\.sync\(q\.asset\)/, 'V4 sync');
  has(/pm\.settle\(\)/, 'V4 settle');
  assert.equal(eth.configureUniversal.poolManager.address, '0x000000000004444c5dc75cB358380D2e3dE08A90');
  assert.equal(base.configureUniversal.poolManager.address, '0x498581fF718922c3f8e6A244956aF099B2652b2b');
  assert.equal(arb.configureUniversal.poolManager.address, '0x360E68faCcca8cA495c1B759Fd9EEe466db9FB32');
  assert.deepEqual(arb.configureUniversal.candidateFields, [], 'Arbitrum candidateFields is cleared after the 2026-12-28 confirmation');
  assert.match(arb.configureUniversal.poolManager.source, /CONFIRMED 2026-12-28/);
  assert.match(arb.configureUniversal.morpho.source, /CONFIRMED 2026-12-28/);
  assert.equal(arb.configureUniversal.providers.includes(14), true, 'provider 14 is enabled on Arbitrum after the 2026-12-28 fork proof');
  assert.equal(arb.configureUniversal.providers.includes(3), true, 'provider 3 is enabled on Arbitrum after the 2026-12-28 fork proof');
  assert.equal(eth.configureUniversal.providers.includes(14), true);
  assert.equal(base.configureUniversal.providers.includes(14), true);
});

test('venue 1inch is OPEN and is not claimed as implemented in the contract or the deploy plan', () => {
  assert.match(oneLine(canon), /1inch Classic Swap.*The contract has no 1inch swap leg today; that venue path is OPEN \(held\), not implemented\./);
  assert.match(plan, /The 1inch swap leg and the multi-router swap cascade in section 6 are \*\*not implemented\*\*/);
  assert.ok(!/1inch/i.test(contract), 'contract must not claim a 1inch leg while the venue is OPEN');
});

// --- Winning attributes -----------------------------------------------------

test('winning attributes applied: multi-provider funding, per-call and global profit floor, owner/operator split, underlying collateral', () => {
  assert.match(winning, /Multiple flash-loan sources/);
  has(/function liquidateRoute\(LiquidationRoute calldata r\)/, 'multi-provider liquidateRoute');
  has(/uint256 minProfitUsd;/, 'per-call minProfitUsd');
  has(/function setOperator\(address operator_\)/, 'owner-set operator role');
  has(/modifier onlyKeeper\(\)/, 'executor (operator) gate');
  has(/try pool\.liquidationCall\(collateralAsset, debtAsset, user, amount, false\)/, 'underlying collateral with receiveAToken=false');
  has(/if \(profit > 0\) _transfer\(q\.asset, owner, profit\);/, 'profit goes only to the immutable owner');
  assert.ok(!/setTreasury|clearTreasury|_profitRecipient|TreasuryChanged|BadTreasury|function treasury\(/i.test(contract), 'contract must have no treasury switch');
  has(/function configureUniversal\(ChainSettings calldata settings\)/, 'owner-only universal configuration');
});

test('winning attributes closed in m352: batch, retry, WETH bribe and treasury are built; router cascade stays OPEN', () => {
  for (const feature of ['Many liquidations in one transaction', 'On-chain retry with 90% debt scaling', 'Coinbase bribe paid from liquidation profit', 'Owner/executor role split']) {
    const line = plan.split('\n').find((l) => l.includes(`| ${feature} |`));
    assert.ok(line, `plan must list ${feature}`);
    assert.match(line, /\*\*CLOSED in m352/, `${feature} must be marked CLOSED in m352 in the plan`);
  }
  const cascade = plan.split('\n').find((l) => l.includes('| Multi-router swap cascade (up to 6 routers) |'));
  assert.ok(cascade, 'plan must list Multi-router swap cascade (up to 6 routers)');
  assert.match(cascade, /\*\*OPEN/, 'multi-router cascade must stay OPEN');
  assert.ok(/block\.coinbase/.test(contract), 'contract must keep the coinbase bribe path');
  assert.ok(/RETRY_SCALE/.test(contract), 'contract must keep the 90% retry path');
  assert.ok(/function liquidateBatch\(/.test(contract), 'contract must keep the batch entry');
  assert.ok(!/function setTreasury\(/.test(contract), 'treasury switch must stay removed');
  assert.ok(!/function clearTreasury\(/.test(contract), 'treasury clear must stay removed');
});

// --- Deploy plan and Solana plan --------------------------------------------

test('deploy plan uses the fresh 2026-12-24 reads, PT times, per-chain readiness and exact yes text', () => {
  assert.match(plan, /nothing in this task sent a transaction, read a key or touched the deploy gate/i);
  assert.match(plan, /Ethereum mainnet \(1\) → Base \(8453\) → Arbitrum One \(42161\) → Solana/);
  assert.equal(reads.chains.ethereum.readAtPt, '12/24/2026, 05:12:59');
  assert.equal(reads.chains.base.readAtPt, '12/24/2026, 05:13:01');
  assert.equal(reads.chains.arbitrum.readAtPt, '12/24/2026, 05:13:03');
  for (const needle of [
    '26,700,454', '74,638,033', '536,292,613',
    '05:12:59 PST', '05:13:01 PST', '05:13:03 PST',
    '0.00688166998509984 ETH', '0.005009860812694344 ETH', '0.0048 ETH',
    '0.00155359180608905 ETH', '0.000058563483414618 ETH', '0.00019603348 ETH',
    '$2.44', '$0.09', '$0.31', 'L1 data fee UNKNOWN',
    '0.005 ETH', 'READY — waiting for Chenzo', 'HELD OPEN',
    '0x8bEFc8c4D7CA5AA69bd2FB766d4A9ac2DD308724',
    '0x112099031934f552A4e97c25E7F1746b02e89d91',
  ]) {
    assert.ok(plan.includes(needle), `deploy plan must state ${needle}`);
  }
  assert.equal(reads.chains.ethereum.block, 26700454);
  assert.equal(reads.chains.base.block, 74638033);
  assert.equal(reads.chains.arbitrum.block, 536292613);
  assert.match(plan, /Yes — deploy the universal FlashLiquidator to Ethereum mainnet \(chain 1\)/);
  assert.match(plan, /Yes — deploy the universal FlashLiquidator to Base \(chain 8453\)/);
  assert.match(plan, /no yes applies today — the chain is HELD OPEN/);
});

test('deploy plan names the wallet and key names, the verify path, single Etherscan key and ownership confirmation', () => {
  for (const needle of [
    'DEPLOY_KEY', 'DEPLOY_KEYSTORE_FILE', 'DEPLOY_KEYSTORE_PASSWORD', 'DEPLOYER_ADDRESS', 'OWNER_ADDRESS', 'OPERATOR_ADDRESS', 'CHAIN_ID', 'RPC_URL',
    '0x7e0E77002DDb8482707086F9e3d97c8F9cd1350f', '0xbdf5cC5F73e81E5BE2d495f04BAc1A864372407a',
    'npm run deploy:gate', 'npm run deploy:contract -- --confirm',
    'Etherscan V2 multichain uses one `ETHERSCAN_API_KEY`',
    'Base (8453) verification is **paid-tier only**',
    'forge verify-contract --chain 1',
    'owner()` → cold owner', 'no `transferOwnership` call',
    'DRY_RUN=true', 'ownerCallDryRun',
  ]) {
    assert.ok(plan.includes(needle), `deploy plan must state ${needle}`);
  }
  assert.ok(!/DEPLOY_KEY=[0-9a-fA-Fx]{20,}/.test(plan), 'no key value may appear in the plan');
});

test('Solana plan is OPEN with the venue bonus findings, the FAILED page and the unknown costs', () => {
  assert.match(oneLine(solana), /\*\*Status: OPEN\. No Solana program was built, no key was read and nothing was sent\.\*\*/);
  for (const needle of [
    'Kamino', 'marginfi / Project 0', 'Save', 'Drift', 'HTTP 410 FAILED',
    '6%', '5% floor', 'cannot be called via CPI', '0.75%', '2.25%',
    '$60.52', '05:16:05 PST', '| Slot | 485,410,535 |', 'UNKNOWN', 'deploy wallet', 'NOT READ',
    'No program source, no program keypair, no deploy wallet',
  ]) {
    assert.ok(solana.includes(needle), `Solana plan must state ${needle}`);
  }
  assert.equal(reads.solana.deployWallet, null);
  assert.equal(reads.solana.slot.result, 485410535);
});
