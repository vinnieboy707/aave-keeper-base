// PURPOSE: Operator script that runs daily ops for aave-keeper-base.
/**
 * Scheduled read-only operations commands:
 *
 *   npm run daily:audit         00:00 PT  -> reports/audit-YYYY-MM-DD.md
 *   npm run daily:profit-scan   03:00 PT  -> reports/profit-scan-YYYY-MM-DD.md
 *   npm run daily:ops           04:00 PT  -> reports/daily-ops-YYYY-MM-DD.md
 *   npm run daily:reconcile     06:00 PT  -> reports/reconcile-YYYY-MM-DD.md
 *   npm run weekly:zip          Mon 00:05 -> reports/weekly/<year>-week-<NN>.{zip,md}
 *   npm run weekly:scan         Mon 01:00 -> reports/weekly-scan-YYYY-MM-DD.md
 *   npm run monthly:audit       1st 02:00 -> reports/monthly-audit-YYYY-MM.md
 *
 * Nothing here signs, sends, moves money or prints a key. Every command writes
 * one report, proves the file exists and is non-empty, and exits 1 on a failed
 * check. Running twice in one day overwrites the same report path safely.
 *
 * Optional flags: --date YYYY-MM-DD (Pacific report date), --root DIR (test
 * workspace), --week-end YYYY-MM-DD (weekly:zip), --month YYYY-MM (monthly:audit).
 */
import { existsSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import {
  createPublicClient,
  formatEther,
  formatUnits,
  http,
  keccak256,
  parseAbi,
  toBytes,
  type Address,
  type PublicClient,
} from 'viem';
import { flashLiquidatorAbi, oracleAbi } from '../src/abi.js';
import { ARB_EXECUTABLE_PAIRS } from '../src/arbitrage.js';
import { chainEntry, type ChainEntry } from '../src/chains.js';
import { dualTime } from '../src/clock.js';
import {
  assertReportExists,
  collectWeeklyInputs,
  completedWeekForRunDate,
  createWeeklyArchive,
  dailyReportRelativePath,
  dayOfWeek,
  parseDateStamp,
  pacificDate,
  weekForDate,
  writeReportAtomic,
  type DailyReportKind,
} from '../src/daily-ops.js';
import { CUSTODY_ACCOUNT, LEDGER_PATH, ledgerBalances, verifyLedger } from '../src/ledger.js';
import { loadPolicy } from '../src/policy.js';
import {
  parseJsonLines,
  profitRowFromAttempt,
  rowsSinceConsolidation,
  summarizeProfit,
  type AttemptProfitSource,
  type ProfitLedgerRow,
} from '../src/profit-track.js';
import { readReserveHoldings } from '../src/holdings.js';
import { compareBooks, custodyAddresses, DEFAULT_TOLERANCE, type BalanceLine } from '../src/reconcile.js';
import { FINISH_OPERATOR, FINISH_OWNER } from '../src/finish-plan.mjs';
import { readHeartbeat, heartbeatAgeMs, heartbeatPath } from '../src/heartbeat.js';
import { isProcessAlive } from '../src/lock.js';
import { DEFAULT_REPAIR_CONFIG } from '../src/self-repair.js';
import { readErrorsSince } from '../src/error-log.mjs';

const UNCLASSIFIED_SEVERITY = 'unknown';

const POOL_PREMIUM_ABI = parseAbi(['function FLASHLOAN_PREMIUM_TOTAL() view returns (uint128)']);
const POOL_ACCOUNT_ABI = parseAbi([
  'function getUserAccountData(address user) view returns (uint256 totalCollateralBase, uint256 totalDebtBase, uint256 availableBorrowsBase, uint256 currentLiquidationThreshold, uint256 ltv, uint256 healthFactor)',
]);
const BORROW_TOPIC = keccak256(toBytes('Borrow(address,address,address,uint256,uint8,uint256,uint16)'));
const LIQUIDATION_TOPIC = keccak256(toBytes('LiquidationCall(address,address,address,uint256,uint256,address,bool)'));
/** Borrow-log and LiquidationCall scan windows per chain (blocks) and chunk sizes; chunk sizes match config/scout-targets.json. */
const LIQUIDATION_SCAN: Record<number, { blocks: number; chunk: number; window: string; logUrl: string }> = {
  1: { blocks: 10_000, chunk: 10_000, window: 'about 1.4 days', logUrl: 'https://ethereum-rpc.publicnode.com' },
  8453: { blocks: 86_400, chunk: 40_000, window: 'about 2 days', logUrl: 'https://base-rpc.publicnode.com' },
  42161: { blocks: 15_000, chunk: 5_000, window: 'about 1 hour', logUrl: 'https://arb1.arbitrum.io/rpc' },
};
const V3_POOL_ABI = parseAbi([
  'function fee() view returns (uint24)',
  'function liquidity() view returns (uint128)',
  'function slot0() view returns (uint160 sqrtPriceX96, int24 tick, uint16, uint16, uint16, uint8, bool)',
]);
const ERC20_ABI = parseAbi(['function balanceOf(address) view returns (uint256)']);

const RPC_ENV: Record<number, { env: string; fallback: string }> = {
  1: { env: 'ETHEREUM_RPC_URL', fallback: 'https://ethereum-rpc.publicnode.com' },
  8453: { env: 'BASE_RPC_URL', fallback: 'https://base-rpc.publicnode.com' },
  42161: { env: 'ARBITRUM_RPC_URL', fallback: 'https://arb1.arbitrum.io/rpc' },
};

interface Check {
  name: string;
  ok: boolean;
  detail: string;
}

class Checks {
  readonly list: Check[] = [];

  pass(name: string, detail: string): void {
    this.list.push({ name, ok: true, detail });
  }

  fail(name: string, detail: string): void {
    this.list.push({ name, ok: false, detail });
  }

  get ok(): boolean {
    return this.list.length > 0 && this.list.every((check) => check.ok);
  }
}

function argValue(argv: readonly string[], flag: string): string | undefined {
  const index = argv.indexOf(flag);
  return index >= 0 ? argv[index + 1] : undefined;
}

function shortError(err: unknown): string {
  if (!(err instanceof Error)) return String(err);
  return err.message.split('\n')[0] ?? err.name;
}

function usableHttp(value: string | undefined): string | undefined {
  if (value === undefined || value.trim() === '' || !URL.canParse(value)) return undefined;
  const parsed = new URL(value);
  return parsed.protocol === 'https:' || parsed.protocol === 'http:' ? value : undefined;
}

function rpcUrl(chainId: number): string {
  const row = RPC_ENV[chainId];
  if (row === undefined) throw new Error(`no RPC default for chain ${chainId}`);
  return usableHttp(process.env[row.env]) ?? row.fallback;
}

function clientFor(chainId: number): PublicClient {
  const entry = chainEntry(chainId);
  return createPublicClient({
    chain: entry.viemChain,
    transport: http(rpcUrl(chainId), { timeout: 30_000, retryCount: 1 }),
  }) as PublicClient;
}

function renderReport(title: string, subtitle: string, checks: Checks, extra: readonly string[], generatedAt: Date): string {
  const stamp = dualTime(generatedAt);
  const lines: string[] = [
    `# ${title}`,
    '',
    `- ${subtitle}`,
    `- Generated: ${stamp.losAngeles} (${stamp.utc})`,
    `- Result: ${checks.ok ? 'PASS' : 'FAIL'}`,
    '',
    '## Checks',
    '',
    '| Check | Result | Detail |',
    '| --- | --- | --- |',
  ];
  for (const check of checks.list) {
    lines.push(`| ${check.name.replace(/\|/g, '\\|')} | ${check.ok ? 'PASS' : 'FAIL'} | ${check.detail.replace(/\|/g, '\\|').replace(/\n/g, ' ')} |`);
  }
  if (extra.length > 0) {
    lines.push('', '## Details', '', ...extra);
  }
  lines.push('', 'Read-only: nothing was signed, sent or moved.', '');
  return lines.join('\n');
}

function readLocalAudit(root: string, checks: Checks): string[] {
  const path = join(root, 'logs/audit.jsonl');
  if (!existsSync(path)) {
    checks.pass('audit log', 'logs/audit.jsonl is absent; no local audit entries yet');
    return ['Audit log: absent (no entries yet).'];
  }
  const text = readFileSync(path, 'utf8');
  const rows = text.split('\n').filter((line) => line.trim() !== '');
  const bad: number[] = [];
  const counts = new Map<string, number>();
  let last = '';
  rows.forEach((line, index) => {
    try {
      const parsed: unknown = JSON.parse(line);
      if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) {
        bad.push(index + 1);
        return;
      }
      const row = parsed as Record<string, unknown>;
      const event = typeof row.event === 'string' ? row.event : 'unknown';
      counts.set(event, (counts.get(event) ?? 0) + 1);
      if (typeof row.ts === 'string') last = row.ts;
    } catch {
      // strict: unreadable audit line is recorded in bad[] and fails the check below, never skipped quietly
      bad.push(index + 1);
    }
  });
  if (bad.length > 0) {
    checks.fail('audit log', `logs/audit.jsonl has unreadable line(s) ${bad.join(', ')}`);
  } else {
    checks.pass('audit log', `${rows.length} line(s), ${counts.size} event kind(s)${last === '' ? '' : `, last ${last}`}`);
  }
  const summary = [...counts.entries()]
    .sort((a, b) => a[0].localeCompare(b[0]))
    .map(([event, count]) => `${event}=${count}`)
    .join(', ');
  return [`Audit log: ${rows.length} line(s)${summary === '' ? '' : ` (${summary})`}; last timestamp ${last || 'none'}.`];
}

function readLocalLedger(root: string, checks: Checks): string[] {
  const ledgerPath = join(root, LEDGER_PATH);
  if (!existsSync(ledgerPath)) {
    checks.pass('ledger', `${LEDGER_PATH} is absent; not opened yet`);
    return ['Ledger: absent (not opened yet).'];
  }
  const result = verifyLedger(ledgerPath);
  if (!result.ok) {
    checks.fail('ledger', `ledger BROKEN at ${LEDGER_PATH}: ${result.reason ?? 'unknown reason'}`);
    return [`Ledger: BROKEN (${result.reason ?? 'unknown reason'}).`];
  }
  checks.pass('ledger', `${result.lines} line(s), hash chain intact`);
  return [`Ledger: ${result.lines} line(s), hash chain intact.`];
}

async function readContractState(
  chainId: number,
  checks: Checks,
  label: string,
): Promise<{ entry: ChainEntry; block: bigint; lines: string[]; owner?: Address; operator?: Address }> {
  const entry = chainEntry(chainId);
  const client = clientFor(chainId);
  const chainIdRead = await client.getChainId();
  if (chainIdRead !== chainId) throw new Error(`RPC for ${entry.name} answered chain ${chainIdRead}, expected ${chainId}`);
  const block = await client.getBlockNumber();
  const readAt = dualTime(new Date()).losAngeles;
  const lines: string[] = [`${label} ${entry.name} (chain ${chainId}): block ${block.toString()} via ${new URL(rpcUrl(chainId)).host} (read ${readAt})`];
  const address = entry.flashLiquidator;
  if (address.toLowerCase() === '0x0000000000000000000000000000000000000000') {
    checks.fail(`${label} contract`, `${entry.name}: FlashLiquidator is the zero placeholder in src/chains.ts`);
    return { entry, block, lines };
  }
  const code = await client.getCode({ address, blockNumber: block });
  const bytes = code === undefined ? 0 : (code.length - 2) / 2;
  if (bytes === 0) {
    checks.fail(`${label} contract`, `${entry.name}: no code at ${address} at block ${block}`);
    return { entry, block, lines };
  }
  const [owner, operator, paused, minProfitBps] = await Promise.all([
    client.readContract({ address, abi: flashLiquidatorAbi, functionName: 'owner', blockNumber: block }) as Promise<Address>,
    client.readContract({ address, abi: flashLiquidatorAbi, functionName: 'operator', blockNumber: block }) as Promise<Address>,
    client.readContract({ address, abi: flashLiquidatorAbi, functionName: 'paused', blockNumber: block }) as Promise<boolean>,
    client.readContract({ address, abi: flashLiquidatorAbi, functionName: 'minProfitBps', blockNumber: block }) as Promise<bigint>,
  ]);
  const zero = '0x0000000000000000000000000000000000000000';
  const problems: string[] = [];
  if (owner.toLowerCase() === zero) problems.push('owner is zero');
  if (operator.toLowerCase() === zero) problems.push('operator is zero');
  if (owner.toLowerCase() === operator.toLowerCase()) problems.push('owner equals operator');
  if (paused) problems.push('contract is paused');
  if (problems.length > 0) {
    checks.fail(`${label} contract`, `${entry.name} ${address}: ${problems.join('; ')}`);
  } else {
    checks.pass(`${label} contract`, `${entry.name} ${address}: ${bytes} B, owner ${owner}, operator ${operator}, paused false, minProfitBps ${minProfitBps.toString()}`);
  }
  lines.push(
    `${entry.name} contract ${address}: code ${bytes} B, owner ${owner}, operator ${operator}, paused ${paused}, minProfitBps ${minProfitBps.toString()}.`,
  );
  return { entry, block, lines, owner, operator };
}

function readProfitSummary(root: string): { source: string; rows: ProfitLedgerRow[]; lines: string[]; bad: number[] } {
  const profitPath = join(root, 'state/profit-track.jsonl');
  const attemptsPath = join(root, 'state/attempts.jsonl');
  const text = (value: unknown): string => (typeof value === 'string' ? value : '');
  const num = (value: unknown): number => (typeof value === 'number' && Number.isFinite(value) ? value : Number.NaN);
  if (existsSync(profitPath)) {
    const parsed = parseJsonLines(readFileSync(profitPath, 'utf8'));
    if (parsed.badLines.length > 0) return { source: profitPath, rows: [], lines: [], bad: parsed.badLines };
    const rows = rowsSinceConsolidation(parsed.rows);
    const summary = summarizeProfit(rows);
    return {
      source: 'state/profit-track.jsonl',
      rows,
      bad: [],
      lines: [
        `Profit source: state/profit-track.jsonl (${rows.length} row(s) since consolidation).`,
        `Attempts: ${summary.attempts}; wins: ${summary.wins}; losses: ${summary.losses}; net USD: ${summary.netUsd.toFixed(6)}; break-even: ${summary.breakEven ? 'yes' : `no, need ${summary.breakEvenUsd.toFixed(6)} USD`}.`,
      ],
    };
  }
  if (existsSync(attemptsPath)) {
    const parsed = parseJsonLines(readFileSync(attemptsPath, 'utf8'));
    if (parsed.badLines.length > 0) return { source: attemptsPath, rows: [], lines: [], bad: parsed.badLines };
    const rows = parsed.rows
      .filter((row) => typeof row.id === 'string' && typeof row.recordedAtLosAngeles === 'string')
      .map((row) => {
        const source: AttemptProfitSource = {
          id: text(row.id),
          chain: num(row.chain),
          route: text(row.route),
          size: text(row.size),
          entryAmount: text(row.entryAmount),
          exitAmount: text(row.exitAmount),
          swapFeeUsd: num(row.swapFeeUsd),
          flashFeeUsd: num(row.flashFeeUsd),
          gasUsd: num(row.gasUsd),
          l1FeeUsd: num(row.l1FeeUsd),
          netUsd: num(row.netUsd),
          recordedAtLosAngeles: text(row.recordedAtLosAngeles),
        };
        if (typeof row.expectedNetUsd === 'number' && Number.isFinite(row.expectedNetUsd)) {
          source.expectedNetUsd = row.expectedNetUsd;
        }
        return profitRowFromAttempt(source);
      });
    const summary = summarizeProfit(rows);
    return {
      source: 'state/attempts.jsonl',
      rows,
      bad: [],
      lines: [
        `Profit source: state/attempts.jsonl (${rows.length} attempt row(s)).`,
        `Attempts: ${summary.attempts}; wins: ${summary.wins}; losses: ${summary.losses}; net USD: ${summary.netUsd.toFixed(6)}; break-even: ${summary.breakEven ? 'yes' : `no, need ${summary.breakEvenUsd.toFixed(6)} USD`}.`,
      ],
    };
  }
  return {
    source: 'no profit ledger yet',
    rows: [],
    bad: [],
    lines: ['Profit source: no state/profit-track.jsonl or state/attempts.jsonl yet.', 'Attempts: 0; wins: 0; losses: 0; net USD: 0.000000; break-even: no attempts recorded yet.'],
  };
}

async function walletHoldingLines(entry: ChainEntry, owner: Address, operator: Address, block: bigint): Promise<string[]> {
  const client = clientFor(entry.chainId);
  const [ownerEth, operatorEth, ownerWeth, operatorWeth, ownerUsdc, operatorUsdc] = await Promise.all([
    client.getBalance({ address: owner, blockNumber: block }),
    client.getBalance({ address: operator, blockNumber: block }),
    client.readContract({ address: entry.weth, abi: ERC20_ABI, functionName: 'balanceOf', args: [owner], blockNumber: block }),
    client.readContract({ address: entry.weth, abi: ERC20_ABI, functionName: 'balanceOf', args: [operator], blockNumber: block }),
    client.readContract({ address: entry.usdc, abi: ERC20_ABI, functionName: 'balanceOf', args: [owner], blockNumber: block }),
    client.readContract({ address: entry.usdc, abi: ERC20_ABI, functionName: 'balanceOf', args: [operator], blockNumber: block }),
  ]);
  return [
    `${entry.name} block ${block.toString()} wallet balances: owner ETH ${formatEther(ownerEth)}, WETH ${formatEther(ownerWeth)}, USDC ${formatUnits(ownerUsdc, 6)}; operator ETH ${formatEther(operatorEth)}, WETH ${formatEther(operatorWeth)}, USDC ${formatUnits(operatorUsdc, 6)}.`,
  ];
}

async function reconcileChain(root: string, chainId: number, checks: Checks, lines: string[]): Promise<void> {
  const entry = chainEntry(chainId);
  const client = clientFor(chainId);
  const chainIdRead = await client.getChainId();
  if (chainIdRead !== chainId) throw new Error(`RPC for ${entry.name} answered chain ${chainIdRead}, expected ${chainId}`);
  const head = await client.getBlockNumber();
  const readAt = dualTime(new Date()).losAngeles;
  const host = new URL(rpcUrl(chainId)).host;
  const address = entry.flashLiquidator;
  if (address.toLowerCase() === '0x0000000000000000000000000000000000000000') {
    checks.fail(`reconcile ${entry.name}`, `no FlashLiquidator recorded (zero placeholder); cannot identify profit and gas wallets`);
    return;
  }
  const [owner, operator] = await Promise.all([
    client.readContract({ address, abi: flashLiquidatorAbi, functionName: 'owner', blockNumber: head }) as Promise<Address>,
    client.readContract({ address, abi: flashLiquidatorAbi, functionName: 'operator', blockNumber: head }) as Promise<Address>,
  ]);
  const addresses = custodyAddresses({ owner, signer: operator });
  if (addresses === undefined) throw new Error('no operator address to reconcile');
  const [ethBalance, profitHoldings] = await Promise.all([
    client.getBalance({ address: addresses.gasAt, blockNumber: head }),
    readReserveHoldings(client, entry.pool, addresses.profitAt),
  ]);
  const tokens = [...profitHoldings.tokens];
  if (!addresses.same) {
    const gasHoldings = await readReserveHoldings(client, entry.pool, addresses.gasAt);
    for (const token of gasHoldings.tokens) {
      const existing = tokens.find((line) => line.symbol === token.symbol);
      if (existing === undefined) tokens.push(token);
      else existing.amount += token.amount;
    }
  }
  const decimals = new Map<string, number>([['ETH', 18]]);
  const chain: BalanceLine[] = [{ currency: 'ETH', amount: ethBalance, decimals: 18 }];
  for (const token of tokens) {
    decimals.set(token.symbol, token.decimals);
    chain.push({ currency: token.symbol, amount: token.amount, decimals: token.decimals });
  }
  const books: BalanceLine[] = [];
  for (const [key, amount] of ledgerBalances(join(root, LEDGER_PATH))) {
    const [account, currency] = key.split('|');
    if (account === undefined || currency === undefined) continue;
    if (account !== CUSTODY_ACCOUNT && !account.startsWith(`${CUSTODY_ACCOUNT}:`)) continue;
    books.push({ currency, amount, decimals: decimals.get(currency) ?? 18 });
  }
  const result = compareBooks(books, chain, DEFAULT_TOLERANCE);
  const rowText = [...new Set([...books.map((line) => line.currency), ...chain.map((line) => line.currency)])]
    .sort()
    .map((currency) => {
      const fmt = (value: bigint): string =>
        currency === 'ETH' ? formatEther(value) : formatUnits(value, decimals.get(currency) ?? 18);
      const chainAmount = chain.find((line) => line.currency === currency)?.amount ?? 0n;
      const bookAmount = books.find((line) => line.currency === currency)?.amount ?? 0n;
      return `${currency}: chain ${fmt(chainAmount)} books ${fmt(bookAmount)}`;
    });
  lines.push(
    `${entry.name} reconcile at block ${head.toString()} (read ${readAt}, ${host}; source FlashLiquidator ${address} owner/operator and Aave V3 Pool ${entry.pool} reserve holdings): profit wallet ${addresses.profitAt}, gas wallet ${addresses.gasAt}, tolerance ${DEFAULT_TOLERANCE.bps} bps.`,
    ...rowText.map((row) => `- ${row} (chain read at block ${head.toString()} via ${host}, read ${readAt}; books from ${LEDGER_PATH})`),
  );
  if (result.ok) {
    checks.pass(`reconcile ${entry.name}`, `${result.checked} currenc${result.checked === 1 ? 'y' : 'ies'} agree within tolerance at block ${head}`);
  } else {
    checks.fail(
      `reconcile ${entry.name}`,
      `${result.discrepancies.length} discrepancy(ies): ${result.discrepancies.map((row) => `${row.currency} ${row.kind}`).join(', ')}`,
    );
  }
}

async function runDailyAudit(root: string, checks: Checks, extra: string[]): Promise<void> {
  const policy = loadPolicy(resolve(root, 'policy.json'));
  checks.pass('policy', `policy.json v${policy.version}, maxDebtToCoverUsd ${policy.maxDebtToCoverUsd}, DRY_RUN default stays true`);
  for (const chainId of [1, 8453, 42161]) {
    const file = join(root, `config/chains/${chainId === 1 ? 'ethereum' : chainId === 8453 ? 'base' : 'arbitrum'}.json`);
    const parsed: unknown = JSON.parse(readFileSync(file, 'utf8'));
    if (typeof parsed !== 'object' || parsed === null) throw new Error(`${file} is not a JSON object`);
    checks.pass(`chain config ${chainId}`, `${file} parses`);
  }
  for (const script of ['daily:audit', 'daily:profit-scan', 'daily:ops', 'daily:reconcile', 'weekly:zip', 'weekly:scan', 'monthly:audit']) {
    const pkg = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8')) as { scripts?: Record<string, string> };
    if (pkg.scripts?.[script] === undefined) checks.fail('package script', `missing npm script ${script}`);
  }
  if (checks.list.every((check) => check.name !== 'package script')) checks.pass('package scripts', 'all scheduled operation commands are present in package.json');
  extra.push(...readLocalAudit(root, checks), ...readLocalLedger(root, checks));
  for (const chainId of [1, 8453, 42161]) {
    const entry = chainEntry(chainId);
    const client = clientFor(chainId);
    const id = await client.getChainId();
    if (id !== chainId) throw new Error(`RPC for ${entry.name} answered chain ${id}, expected ${chainId}`);
    const block = await client.getBlockNumber();
    const gas = await client.getGasPrice();
    const readAt = dualTime(new Date()).losAngeles;
    const host = new URL(rpcUrl(chainId)).host;
    checks.pass(`chain ${entry.name}`, `chain id ${id}, block ${block.toString()}, gas ${gas.toString()} wei`);
    extra.push(`${entry.name}: block ${block.toString()}, gas price ${gas.toString()} wei (read ${readAt} via ${host}).`);
  }
  const state = await readContractState(1, checks, 'audit');
  extra.push(...state.lines);
}

async function runDailyProfitScan(root: string, checks: Checks, extra: string[]): Promise<void> {
  const profit = readProfitSummary(root);
  if (profit.bad.length > 0) {
    checks.fail('profit ledger', `${profit.source} has unreadable line(s) ${profit.bad.join(', ')}`);
  } else {
    checks.pass('profit ledger', `${profit.source}: ${profit.rows.length} row(s)`);
  }
  extra.push(...profit.lines);
  extra.push(...readLocalAudit(root, checks));
  const state = await readContractState(1, checks, 'profit-scan');
  extra.push(...state.lines);
  if (state.owner !== undefined && state.operator !== undefined) {
    extra.push(...(await walletHoldingLines(state.entry, state.owner, state.operator, state.block)));
    checks.pass('profit wallets', 'mainnet owner and operator ETH/WETH/USDC balances read');
  }
}

interface EndpointProbe {
  url: string;
  host: string;
  role: 'primary' | 'fallback';
  ok: boolean;
  ms: number;
  chainId?: number;
  block?: bigint;
  error?: string;
}

async function probeEndpoint(chainId: number, url: string, role: 'primary' | 'fallback'): Promise<EndpointProbe> {
  const entry = chainEntry(chainId);
  const client = createPublicClient({
    chain: entry.viemChain,
    transport: http(url, { timeout: 15_000, retryCount: 0 }),
  }) as PublicClient;
  const started = Date.now();
  try {
    const id = await client.getChainId();
    const block = await client.getBlockNumber();
    const ms = Date.now() - started;
    if (id !== chainId) return { url, host: new URL(url).host, role, ok: false, ms, error: `chain ${id}, expected ${chainId}` };
    return { url, host: new URL(url).host, role, ok: true, ms, chainId: id, block };
  } catch (err) {
    return { url, host: new URL(url).host, role, ok: false, ms: Date.now() - started, error: shortError(err) };
  }
}

/** Working client per chain, chosen from the live probe result. */
function clientForUrl(chainId: number, url: string): PublicClient {
  const entry = chainEntry(chainId);
  return createPublicClient({
    chain: entry.viemChain,
    transport: http(url, { timeout: 30_000, retryCount: 1 }),
  }) as PublicClient;
}

/** Build one contract call per address and read account data through a Multicall3 batch. */
async function readAccountHealth(
  client: PublicClient,
  pool: Address,
  addresses: readonly Address[],
  block: bigint,
): Promise<{ rows: Map<string, { debtUsd: number; healthFactor: number }>; failed: string[] }> {
  const rows = new Map<string, { debtUsd: number; healthFactor: number }>();
  const failed: string[] = [];
  for (let index = 0; index < addresses.length; index += 200) {
    const batch = addresses.slice(index, index + 200);
    const contracts = batch.map((address) => ({
      address: pool,
      abi: POOL_ACCOUNT_ABI,
      functionName: 'getUserAccountData' as const,
      args: [address] as const,
    }));
    try {
      const results = await client.multicall({ contracts, allowFailure: true, blockNumber: block });
      results.forEach((result, offset) => {
        const address = batch[offset];
        if (address === undefined) return;
        if (result.status === 'success') {
          const figures = result.result;
          rows.set(address.toLowerCase(), {
            debtUsd: Number(figures[1]) / 1e8,
            healthFactor: figures[5] === 2n ** 256n - 1n ? Number.POSITIVE_INFINITY : Number(figures[5]) / 1e18,
          });
        } else {
          failed.push(`${address}: ${shortError(result.error)}`);
        }
      });
    } catch (err) {
      // strict: per-address read failure is recorded in failed[] and returned to the caller
      for (const address of batch) failed.push(`${address}: ${shortError(err)}`);
    }
  }
  return { rows, failed };
}

async function scanLiquidatableTargets(
  chainId: number,
  client: PublicClient,
  checks: Checks,
  extra: string[],
): Promise<void> {
  const entry = chainEntry(chainId);
  const scan = LIQUIDATION_SCAN[chainId];
  if (scan === undefined) throw new Error(`no liquidation scan window for chain ${chainId}`);
  const head = await client.getBlockNumber();
  const from = head > BigInt(scan.blocks) ? head - BigInt(scan.blocks) + 1n : 0n;
  const borrowers = new Set<string>();
  const liquidated = new Set<string>();
  const logClient = clientForUrl(chainId, scan.logUrl);
  let chunk = scan.chunk;
  let logRead = false;
  let lastLogError = '';
  for (;;) {
    const chunks: Array<{ from: bigint; to: bigint }> = [];
    for (let cursor = from; cursor <= head; cursor += BigInt(chunk)) {
      const to = cursor + BigInt(chunk) - 1n > head ? head : cursor + BigInt(chunk) - 1n;
      chunks.push({ from: cursor, to });
    }
    try {
      for (const range of chunks) {
        const borrowLogs = await logClient.request({
          method: 'eth_getLogs',
          params: [{ address: entry.pool, fromBlock: `0x${range.from.toString(16)}`, toBlock: `0x${range.to.toString(16)}`, topics: [BORROW_TOPIC] }],
        }) as Array<{ topics?: string[] }>;
        for (const log of borrowLogs) {
          const topic = log.topics?.[2];
          if (typeof topic === 'string' && topic.length >= 66) borrowers.add(`0x${topic.slice(26)}`.toLowerCase());
        }
        const liqLogs = await logClient.request({
          method: 'eth_getLogs',
          params: [{ address: entry.pool, fromBlock: `0x${range.from.toString(16)}`, toBlock: `0x${range.to.toString(16)}`, topics: [LIQUIDATION_TOPIC] }],
        }) as Array<{ topics?: string[] }>;
        for (const log of liqLogs) {
          const topic = log.topics?.[3];
          if (typeof topic === 'string' && topic.length >= 66) liquidated.add(`0x${topic.slice(26)}`.toLowerCase());
        }
      }
      logRead = true;
      break;
    } catch (err) {
      lastLogError = shortError(err);
      if (chunk <= 500) throw err;
      chunk = Math.max(500, Math.floor(chunk / 2));
    }
  }
  if (!logRead) throw new Error(`eth_getLogs failed on ${scan.logUrl}: ${lastLogError}`);
  const addressList = [...borrowers].sort() as Address[];
  const { rows, failed } = await readAccountHealth(client, entry.pool, addressList, head);
  const below: Array<{ address: string; debtUsd: number; healthFactor: number; partlyLiquidated: boolean }> = [];
  let debtTotal = 0;
  for (const [address, row] of rows) {
    if (row.debtUsd > 0 && row.healthFactor <= 1) {
      const partly = liquidated.has(address);
      below.push({ address, debtUsd: row.debtUsd, healthFactor: row.healthFactor, partlyLiquidated: partly });
      debtTotal += row.debtUsd;
    }
  }
  below.sort((a, b) => a.healthFactor - b.healthFactor);
  const firstTime = below.filter((row) => !row.partlyLiquidated).length;
  const partly = below.length - firstTime;
  const readAt = dualTime(new Date()).losAngeles;
  const detail = `${below.length} account(s) at health 1.00 or below with debt (first-time ${firstTime}, partly liquidated in window ${partly}); ${borrowers.size} borrower(s) from Borrow logs; window ${scan.window} blocks ${from.toString()}..${head.toString()}; block ${head.toString()}; failed reads ${failed.length}`;
  if (failed.length > 0) checks.fail(`liquidatable ${entry.name}`, detail);
  else checks.pass(`liquidatable ${entry.name}`, detail);
  extra.push(
    `${entry.name} liquidatable scan at block ${head.toString()} (read ${readAt}): ${detail}. Source: Aave V3 Pool ${entry.pool} Borrow and LiquidationCall logs on ${new URL(scan.logUrl).host} plus getUserAccountData on ${new URL(rpcUrl(chainId)).host}. A liquidation is counted as partly liquidated when a LiquidationCall log for it exists in the same window; accounts not seen there are first-time within the window. Total debt of below-line accounts $${debtTotal.toFixed(2)}.`,
  );
  for (const row of below.slice(0, 10)) {
    extra.push(`- ${row.address.slice(0, 8)}…${row.address.slice(-6)} health ${row.healthFactor.toFixed(6)} debt $${row.debtUsd.toFixed(2)} ${row.partlyLiquidated ? 'partly liquidated' : 'first-time'} (block ${head.toString()}, read ${readAt})`);
  }
  if (below.length > 10) extra.push(`- ... ${below.length - 10} more below-line account(s) in the scanner output; full list not written by this read-only report.`);
}

function countSanctionedAddresses(root: string, checks: Checks, extra: string[]): void {
  const file = join(root, 'data/sanctions.txt');
  if (!existsSync(file)) {
    checks.fail('sanctions refresh', `FAILED ${file} is absent`);
    return;
  }
  const text = readFileSync(file, 'utf8');
  const lines = text.split('\n');
  const addresses = lines.filter((line) => /^0x[0-9a-fA-F]{40}$/.test(line.trim())).length;
  const fetched = /^# fetched:\s*(.+)$/m.exec(text)?.[1]?.trim() ?? 'unknown';
  const headerCount = /^# addresses:\s*(\d+)$/m.exec(text)?.[1];
  const readAt = dualTime(new Date()).losAngeles;
  if (addresses === 0) {
    checks.fail('sanctions refresh', `FAILED ${file} holds 0 addresses`);
    return;
  }
  checks.pass('sanctions refresh', `${addresses} address(es), header count ${headerCount ?? 'missing'}, fetched ${fetched}`);
  extra.push(`Sanctions list: ${addresses} address(es) in data/sanctions.txt, header count ${headerCount ?? 'missing'}, fetched ${fetched} (source data/sanctions.txt, read ${readAt}).`);
}

function checkSecretsAndKeys(root: string, checks: Checks, extra: string[]): void {
  const readAt = dualTime(new Date()).losAngeles;
  const canonFile = join(root, 'data/env-canon.json');
  let required: string[] = [];
  if (existsSync(canonFile)) {
    const parsed = JSON.parse(readFileSync(canonFile, 'utf8')) as { entries?: Array<{ name?: string; required?: boolean }> };
    required = (parsed.entries ?? []).filter((entry) => entry.required === true && typeof entry.name === 'string').map((entry) => entry.name as string);
  }
  const requiredMissing = required.filter((name) => (process.env[name] ?? '').trim() === '');
  const keyNames = [
    'ETHERSCAN_API_KEY', 'PRIVATE_KEY', 'KEYSTORE_FILE', 'GITHUB_TOKEN', 'SUPABASE_URL', 'SUPABASE_SECRET_KEY',
    'SUPABASE_SERVICE_PRIVATE', 'SUPABASE_SERVICE_ROLE_KEY', 'ONEINCH_API', 'UNISWAP_API_KEY', 'ALERT_NTFY_URL', 'ALERT_NTFY_TOPIC', 'ALERT_WEBHOOK_URL',
    'TELEGRAM_BOT_TOKEN', 'TELEGRAM_CHAT_ID', 'OPENROUTER_API_KEY', 'GROQ_API_KEY', 'GEMINI_API_KEY', 'CLOUDFLARE_API_TOKEN',
    'CLOUDFLARE_ACCOUNT_ID', 'COINMARKETCAP_API_KEY', 'CRYPTOCOMPARE_API_KEY', 'KEEPER_WEBHOOK_URL', 'KEEPER_WEBHOOK_TOKEN',
    'BRAIN_TOKEN', 'SOL_RPC',
  ];
  const keysSet = keyNames.filter((name) => (process.env[name] ?? '').trim() !== '');
  const keysMissing = keyNames.filter((name) => (process.env[name] ?? '').trim() === '');
  if (!existsSync(canonFile)) {
    checks.fail('secrets and keys', 'FAILED data/env-canon.json is absent; env names cannot be checked');
    return;
  }
  checks.pass(
    'secrets and keys',
    `required env names set ${required.length - requiredMissing.length}/${required.length}; key names set ${keysSet.length}/${keyNames.length}; missing key names: ${keysMissing.join(', ')} (names only, no value read or printed)`,
  );
  extra.push(
    `Secrets and keys check (read ${readAt}): data/env-canon.json lists ${required.length} required env names; set ${required.length - requiredMissing.length}, missing with no env value ${requiredMissing.length}${requiredMissing.length > 0 ? ` (${requiredMissing.join(', ')})` : ''}. Key env names SET: ${keysSet.join(', ') || 'none'}. Key env names MISSING: ${keysMissing.join(', ') || 'none'}. Presence only; no secret value was read, printed or changed.`,
  );
}

async function checkSolomonRollup(checks: Checks, extra: string[]): Promise<void> {
  const now = new Date();
  const readAt = dualTime(now).losAngeles;
  const since = new Date(now.getTime() - 24 * 3600 * 1000).toISOString();
  const hasUrl = ['SUPABASE_URL', 'NEXT_PUBLIC_SUPABASE_URL'].some((name) => (process.env[name] ?? '').trim() !== '');
  const hasKey = ['SUPABASE_SECRET_KEY', 'SUPABASE_SERVICE_PRIVATE', 'SERVICE_ROLE_KEY', 'SUPABASE_SERVICE_ROLE_KEY', 'SUPABASE_SERVICE_KEY', 'SUPABASE_KEY'].some((name) => (process.env[name] ?? '').trim() !== '');
  if (!hasUrl || !hasKey) {
    const reason = !hasUrl ? 'SUPABASE_URL is not set' : 'a Supabase key (SUPABASE_SECRET_KEY or SUPABASE_SERVICE_ROLE_KEY) is not set';
    checks.fail('solomon error rollup', `FAILED ${reason}; public.error_log could not be read at ${readAt}`);
    extra.push(`Solomon error roll-up: FAILED — ${reason}; public.error_log (fallback public.cell_log) was not read, so no error count is reported (read ${readAt}).`);
    return;
  }
  try {
    const read = await readErrorsSince(since, { env: process.env });
    if (!read.ok) {
      checks.fail('solomon error rollup', `FAILED ${read.reason}`);
      extra.push(`Solomon error roll-up: FAILED — ${read.reason} (read ${readAt}).`);
      return;
    }
    const bySeverity: Record<string, number> = {};
    for (const row of read.rows) {
      const severity = typeof row.severity === 'string' && row.severity !== '' ? row.severity : UNCLASSIFIED_SEVERITY;
      bySeverity[severity] = (bySeverity[severity] ?? 0) + 1;
    }
    const summary = Object.entries(bySeverity).sort((a, b) => a[0].localeCompare(b[0])).map(([k, v]) => `${k}=${v}`).join(', ');
    checks.pass('solomon error rollup', `${read.rows.length} new error row(s) since ${since} from public.${read.table}${summary === '' ? '' : ` (${summary})`}`);
    extra.push(`Solomon error roll-up: ${read.rows.length} new error row(s) in public.${read.table} since ${since}${summary === '' ? '' : ` (${summary})`}; read ${readAt}.`);
  } catch (err) {
    checks.fail('solomon error rollup', `FAILED ${shortError(err)}`);
    extra.push(`Solomon error roll-up: FAILED — ${shortError(err)}; public.error_log could not be read at ${readAt}.`);
  }
}

function checkMissingReports(root: string, checks: Checks, extra: string[]): void {
  const now = new Date();
  const readAt = dualTime(now).losAngeles;
  const today = pacificDate(now.toISOString());
  const expected: Array<[string, string]> = [
    ['daily:audit', `reports/audit-${today}.md`],
    ['daily:profit-scan', `reports/profit-scan-${today}.md`],
    ['daily:ops', `reports/daily-ops-${today}.md`],
    ['daily:reconcile', `reports/reconcile-${today}.md`],
  ];
  const missing: string[] = [];
  const present: string[] = [];
  for (const [kind, rel] of expected) {
    const path = join(root, rel);
    if (kind === 'daily:ops' && !existsSync(path)) {
      present.push(`${kind} (${rel}, written by this run)`);
      continue;
    }
    if (!existsSync(path)) missing.push(`${kind} (${rel})`);
    else if (readFileSync(path, 'utf8').trim().length === 0) missing.push(`${kind} (${rel}, empty)`);
    else present.push(`${kind} (${rel})`);
  }
  const detail = `Pacific date ${today}: present ${present.length}/${expected.length}${missing.length > 0 ? `; missing: ${missing.join(', ')}` : ''}`;
  if (missing.length > 0) checks.fail('missing reports last 24h', detail);
  else checks.pass('missing reports last 24h', detail);
  extra.push(`Missing-report guard for ${today} (read ${readAt}): ${detail}. Expected daily reports from config/ops-schedule.json; daily:reconcile is due at 06:00 PST.`);
}

async function runDailyOps(root: string, checks: Checks, extra: string[]): Promise<void> {
  const started = new Date();
  const readAt = dualTime(started).losAngeles;
  const workingClients = new Map<number, { client: PublicClient; host: string; block: bigint; gas: bigint }>();

  // RPC health and latency per chain, then chain head and gas price.
  for (const chainId of [1, 8453, 42161]) {
    const entry = chainEntry(chainId);
    const row = RPC_ENV[chainId];
    if (row === undefined) continue;
    const rawPrimary = (process.env[row.env] ?? '').trim();
    const primary = usableHttp(rawPrimary);
    const fallback = row.fallback;
    const probes: EndpointProbe[] = [];
    if (rawPrimary !== '' && primary === undefined) {
      const scheme = URL.canParse(rawPrimary) ? new URL(rawPrimary).protocol : 'unparseable';
      probes.push({ url: '', host: '(not shown)', role: 'primary', ok: false, ms: 0, error: `${row.env} is set but is not an http(s) URL (scheme ${scheme}); not probed for HTTP reads` });
    }
    if (primary !== undefined) probes.push(await probeEndpoint(chainId, primary, 'primary'));
    if (fallback !== primary) probes.push(await probeEndpoint(chainId, fallback, 'fallback'));
    const okProbe = probes.find((probe) => probe.ok);
    const probeText = probes
      .map((probe) => `${probe.role} ${probe.host} ${probe.ok ? `OK ${probe.ms} ms block ${String(probe.block)}` : `FAILED ${probe.ms} ms (${probe.error ?? 'unknown'})`}`)
      .join('; ');
    if (okProbe === undefined) {
      checks.fail(`rpc ${entry.name}`, `all endpoints FAILED: ${probeText}`);
      extra.push(`${entry.name} RPC health at ${readAt}: FAILED — ${probeText}.`);
      continue;
    }
    checks.pass(`rpc ${entry.name}`, probeText);
    extra.push(`${entry.name} RPC health at ${readAt}: ${probeText}; using ${okProbe.host}.`);
    const client = clientForUrl(chainId, okProbe.url);
    try {
      const [block, gas] = await Promise.all([client.getBlockNumber(), client.getGasPrice()]);
      checks.pass(`chain ${entry.name}`, `block ${block.toString()}, gas price ${gas.toString()} wei`);
      extra.push(`${entry.name}: block ${block.toString()}, gas ${gas.toString()} wei at ${readAt} via ${okProbe.host}.`);
      workingClients.set(chainId, { client, host: okProbe.host, block, gas });
    } catch (err) {
      checks.fail(`chain ${entry.name}`, `FAILED ${shortError(err)}`);
    }
  }

  // Keeper health and keeper log count.
  try {
    const lockFile = join(root, process.env.KEEPER_LOCK_FILE?.trim() || 'state/keeper.lock');
    const hbFile = join(root, heartbeatPath(process.env));
    const failures: string[] = [];
    let lockPid: number | undefined;
    if (!existsSync(lockFile)) {
      failures.push(`keeper process state is UNKNOWN — ${lockFile} is missing`);
    } else {
      const pid = Number(readFileSync(lockFile, 'utf8').trim().split(/\s+/)[0]);
      if (!Number.isInteger(pid) || pid <= 0) failures.push(`${lockFile} holds no positive pid`);
      else if (!isProcessAlive(pid)) failures.push(`pid ${pid} from ${lockFile} is not alive`);
      else lockPid = pid;
    }
    const beat = readHeartbeat(hbFile);
    if (beat === undefined) {
      failures.push(`${hbFile} is missing or not a valid heartbeat`);
    } else {
      const age = heartbeatAgeMs(beat, started.getTime());
      if (lockPid !== undefined && beat.pid !== lockPid) failures.push(`heartbeat pid ${beat.pid} does not match lock pid ${lockPid}`);
      if (age > DEFAULT_REPAIR_CONFIG.restartAfterMs) failures.push(`heartbeat age ${age} ms is above threshold ${DEFAULT_REPAIR_CONFIG.restartAfterMs} ms`);
    }
    if (failures.length === 0) {
      const detail = `ALIVE — pid ${String(lockPid)}, heartbeat age ${String(beat === undefined ? 'unknown' : heartbeatAgeMs(beat, started.getTime()))} ms`;
      checks.pass('keeper health', detail);
      extra.push(`Keeper health (read ${readAt}): ${detail}. Sources: state/keeper.lock and ${heartbeatPath(process.env)}; threshold src/self-repair.ts DEFAULT_REPAIR_CONFIG.restartAfterMs.`);
    } else {
      checks.fail('keeper health', `FAILED ${failures.join('; ')}`);
      extra.push(`Keeper health (read ${readAt}): FAILED — ${failures.join('; ')}. Sources: state/keeper.lock and ${heartbeatPath(process.env)}; threshold src/self-repair.ts DEFAULT_REPAIR_CONFIG.restartAfterMs (${DEFAULT_REPAIR_CONFIG.restartAfterMs} ms).`);
    }
  } catch (err) {
    checks.fail('keeper health', `FAILED ${shortError(err)}`);
    extra.push(`Keeper health (read ${readAt}): FAILED — ${shortError(err)}.`);
  }
  try {
    const logFiles = ['logs/keeper-dry.log', 'logs/keeper-live.log'];
    const found: string[] = [];
    for (const rel of logFiles) {
      const path = join(root, rel);
      if (!existsSync(path)) continue;
      const lines = readFileSync(path, 'utf8').split('\n').filter((line) => line.trim() !== '').length;
      found.push(`${rel} ${lines} line(s)`);
    }
    if (found.length === 0) {
      checks.fail('keeper log count', `FAILED logs/keeper-dry.log and logs/keeper-live.log are absent at ${readAt}`);
      extra.push(`Keeper log count (read ${readAt}): FAILED — logs/keeper-dry.log and logs/keeper-live.log are absent; a missing file is not reported as zero lines.`);
    } else {
      checks.pass('keeper log count', found.join('; '));
      extra.push(`Keeper log count (read ${readAt}): ${found.join('; ')}.`);
    }
  } catch (err) {
    checks.fail('keeper log count', `FAILED ${shortError(err)}`);
  }

  // Mainnet contract state (existing check).
  try {
    const state = await readContractState(1, checks, 'ops');
    extra.push(...state.lines);
  } catch (err) {
    checks.fail('ops contract', `FAILED ${shortError(err)}`);
  }

  // Nonce and gas in every wallet on each chain (owner and operator ETH, WETH, USDC).
  for (const chainId of [1, 8453, 42161]) {
    const entry = chainEntry(chainId);
    const active = workingClients.get(chainId);
    if (active === undefined) {
      checks.fail(`wallet gas ${entry.name}`, 'FAILED no working RPC client');
      checks.fail(`nonce ${entry.name}`, 'FAILED no working RPC client');
      continue;
    }
    const { client, host, block } = active;
    let owner: Address = FINISH_OWNER;
    let operator: Address = FINISH_OPERATOR;
    try {
      if (entry.flashLiquidator.toLowerCase() !== '0x0000000000000000000000000000000000000000') {
        const code = await client.getCode({ address: entry.flashLiquidator, blockNumber: block });
        if (code !== undefined && code !== '0x') {
          owner = await client.readContract({ address: entry.flashLiquidator, abi: flashLiquidatorAbi, functionName: 'owner', blockNumber: block }) as Address;
          operator = await client.readContract({ address: entry.flashLiquidator, abi: flashLiquidatorAbi, functionName: 'operator', blockNumber: block }) as Address;
        }
      }
    } catch (err) {
      // strict: owner/operator read failure is recorded in extra[] for the report
      extra.push(`${entry.name} contract owner/operator read FAILED (${shortError(err)}); using named cold owner and operator constants from src/finish-plan.mjs.`);
    }
    try {
      const [ownerEth, operatorEth, ownerWeth, operatorWeth, ownerUsdc, operatorUsdc, nonce] = await Promise.all([
        client.getBalance({ address: owner, blockNumber: block }),
        client.getBalance({ address: operator, blockNumber: block }),
        client.readContract({ address: entry.weth, abi: ERC20_ABI, functionName: 'balanceOf', args: [owner], blockNumber: block }),
        client.readContract({ address: entry.weth, abi: ERC20_ABI, functionName: 'balanceOf', args: [operator], blockNumber: block }),
        client.readContract({ address: entry.usdc, abi: ERC20_ABI, functionName: 'balanceOf', args: [owner], blockNumber: block }),
        client.readContract({ address: entry.usdc, abi: ERC20_ABI, functionName: 'balanceOf', args: [operator], blockNumber: block }),
        client.getTransactionCount({ address: operator, blockNumber: block }),
      ]);
      const detail = `block ${block.toString()} via ${host}: owner ${owner} ETH ${formatEther(ownerEth)}, WETH ${formatEther(ownerWeth)}, USDC ${formatUnits(ownerUsdc, 6)}; operator ${operator} ETH ${formatEther(operatorEth)}, WETH ${formatEther(operatorWeth)}, USDC ${formatUnits(operatorUsdc, 6)}`;
      checks.pass(`wallet gas ${entry.name}`, detail);
      checks.pass(`nonce ${entry.name}`, `operator ${operator} nonce ${nonce.toString()} at block ${block.toString()}`);
      extra.push(`${entry.name} wallets at block ${block.toString()} (read ${readAt}, ${host}): owner ETH ${formatEther(ownerEth)}, WETH ${formatEther(ownerWeth)}, USDC ${formatUnits(ownerUsdc, 6)}; operator ETH ${formatEther(operatorEth)}, WETH ${formatEther(operatorWeth)}, USDC ${formatUnits(operatorUsdc, 6)}. Operator nonce ${nonce.toString()}.`);
    } catch (err) {
      checks.fail(`wallet gas ${entry.name}`, `FAILED ${shortError(err)}`);
      checks.fail(`nonce ${entry.name}`, `FAILED ${shortError(err)}`);
      extra.push(`${entry.name} wallets/nonce (read ${readAt}): FAILED — ${shortError(err)}.`);
    }
  }

  checkSecretsAndKeys(root, checks, extra);
  countSanctionedAddresses(root, checks, extra);
  checkMissingReports(root, checks, extra);
  await checkSolomonRollup(checks, extra);

  // Liquidatable target scan on all three chains.
  for (const chainId of [1, 8453, 42161]) {
    const entry = chainEntry(chainId);
    const active = workingClients.get(chainId);
    if (active === undefined) {
      checks.fail(`liquidatable ${entry.name}`, 'FAILED no working RPC client');
      continue;
    }
    try {
      await scanLiquidatableTargets(chainId, active.client, checks, extra);
    } catch (err) {
      checks.fail(`liquidatable ${entry.name}`, `FAILED ${shortError(err)}`);
      extra.push(`${entry.name} liquidatable scan (read ${readAt}): FAILED — ${shortError(err)}.`);
    }
  }
  const sweepFile = join(root, 'data/discovery/aave-health-sweep-2026-12-25.json');
  if (existsSync(sweepFile)) {
    try {
      const sweep = JSON.parse(readFileSync(sweepFile, 'utf8')) as { counts?: Record<string, unknown>; pinnedHead?: { block?: string; readAtPt?: string } };
      extra.push(
        `Mainnet full-history below-1.00 reference from data/discovery/aave-health-sweep-2026-12-25.json: belowOne ${String(sweep.counts?.belowOne)}, never liquidated ${String(sweep.counts?.belowOneNeverLiquidated)}, liquidated before ${String(sweep.counts?.belowOneLiquidatedBefore)}, debt USD ${String(sweep.counts?.belowOneDebtUsd)}; pinned block ${String(sweep.pinnedHead?.block)}, read ${String(sweep.pinnedHead?.readAtPt)}. This is a committed snapshot, not today's read.`,
      );
    } catch (err) {
      // strict: reference file parse failure is recorded in extra[] for the report
      extra.push(`Mainnet full-history reference file FAILED to parse: ${shortError(err)}.`);
    }
  }

  extra.push(...readLocalAudit(root, checks));
  extra.push(...readLocalLedger(root, checks));
  for (const rel of ['logs', 'state', 'reports']) {
    checks.pass(`directory ${rel}`, existsSync(join(root, rel)) ? 'present' : 'absent (created on first write)');
  }
  checks.pass('ops clock', `read at ${readAt}`);
}

async function runDailyReconcile(root: string, checks: Checks, extra: string[]): Promise<void> {
  extra.push(...readLocalLedger(root, checks));
  for (const chainId of [1, 8453]) {
    await reconcileChain(root, chainId, checks, extra);
  }
  const arb = chainEntry(42161).flashLiquidator;
  if (arb.toLowerCase() === '0x0000000000000000000000000000000000000000') {
    extra.push('Arbitrum: no FlashLiquidator recorded (zero placeholder); reconciliation skipped with the reason named.');
  } else {
    await reconcileChain(root, 42161, checks, extra);
  }
}

async function runWeeklyScan(root: string, checks: Checks, extra: string[], date: string): Promise<void> {
  const profit = readProfitSummary(root);
  if (profit.bad.length > 0) checks.fail('profit ledger', `${profit.source} has unreadable line(s) ${profit.bad.join(', ')}`);
  else checks.pass('profit ledger', `${profit.source}: ${profit.rows.length} row(s)`);
  extra.push(...profit.lines);
  const week = completedWeekForRunDate(date);
  const collected = collectWeeklyInputs(root, week);
  if (collected.missing.length > 0) {
    const dates = [...new Set(collected.missing.map((item) => item.date))].sort();
    checks.fail('weekly reports', `missing ${collected.missing.length} daily report(s) for week ${week.label}: ${dates.join(', ')}`);
  } else {
    checks.pass('weekly reports', `all 21 daily reports present for ${week.label} (${week.monday} to ${week.sunday})`);
  }
  for (const pair of ARB_EXECUTABLE_PAIRS) {
    const entry = chainEntry(pair.chainId);
    const client = clientFor(pair.chainId);
    const id = await client.getChainId();
    if (id !== pair.chainId) throw new Error(`RPC for ${entry.name} answered chain ${id}, expected ${pair.chainId}`);
    const block = await client.getBlockNumber();
    const [gas, premium, basePrice, poolA, poolB] = await Promise.all([
      client.getGasPrice(),
      client.readContract({ address: pair.aavePool, abi: POOL_PREMIUM_ABI, functionName: 'FLASHLOAN_PREMIUM_TOTAL', blockNumber: block }),
      client.readContract({ address: pair.oracle, abi: oracleAbi, functionName: 'getAssetPrice', args: [pair.base], blockNumber: block }),
      Promise.all([
        client.readContract({ address: pair.venueA.pool, abi: V3_POOL_ABI, functionName: 'slot0', blockNumber: block }),
        client.readContract({ address: pair.venueA.pool, abi: V3_POOL_ABI, functionName: 'liquidity', blockNumber: block }),
        client.readContract({ address: pair.venueA.pool, abi: V3_POOL_ABI, functionName: 'fee', blockNumber: block }),
      ]),
      Promise.all([
        client.readContract({ address: pair.venueB.pool, abi: V3_POOL_ABI, functionName: 'slot0', blockNumber: block }),
        client.readContract({ address: pair.venueB.pool, abi: V3_POOL_ABI, functionName: 'liquidity', blockNumber: block }),
        client.readContract({ address: pair.venueB.pool, abi: V3_POOL_ABI, functionName: 'fee', blockNumber: block }),
      ]),
    ]);
    const sqrtA = Number(poolA[0][0]) / 2 ** 96;
    const sqrtB = Number(poolB[0][0]) / 2 ** 96;
    const rawRatio = (sqrtA * sqrtA) / (sqrtB * sqrtB);
    const spotGapBps = Math.abs(rawRatio - 1) * 10_000;
    const roundTripBps = Number(poolA[2]) / 100 + Number(poolB[2]) / 100 + Number(premium);
    const clears = spotGapBps > roundTripBps;
    checks.pass(
      `scan ${pair.chainName}`,
      `block ${block.toString()}, gas ${gas.toString()} wei, flash fee ${Number(premium)} bps, WETH $${(Number(basePrice) / 1e8).toFixed(2)}`,
    );
    extra.push(
      `${pair.chainName} WETH/USDC at block ${block.toString()}: 0.05% pool liquidity ${poolA[1].toString()}, 0.30% pool liquidity ${poolB[1].toString()}, spot gap ${spotGapBps.toFixed(2)} bps, round-trip fee + flash ${roundTripBps.toFixed(2)} bps, spot gap clears fees before impact: ${clears ? 'yes' : 'no'} (read-only observation, not a profit claim).`,
    );
  }
}

async function runMonthlyAudit(root: string, checks: Checks, extra: string[], month: string): Promise<void> {
  const match = /^(\d{4})-(\d{2})$/.exec(month);
  if (match === null) throw new Error(`month must be YYYY-MM, got ${month}`);
  const year = Number(match[1]);
  const monthNumber = Number(match[2]);
  if (monthNumber < 1 || monthNumber > 12) throw new Error(`month ${month} is not a real month`);
  const daysInMonth = new Date(Date.UTC(year, monthNumber, 0)).getUTCDate();
  const dates = Array.from({ length: daysInMonth }, (_, index) => `${month}-${String(index + 1).padStart(2, '0')}`);
  for (const kind of ['audit', 'profit-scan', 'reconcile', 'daily-ops'] as const satisfies readonly DailyReportKind[]) {
    const missing = dates.filter((date) => !existsSync(join(root, dailyReportRelativePath(kind, date))));
    if (missing.length > 0) checks.fail(`monthly ${kind}`, `${missing.length} missing date(s): ${missing.join(', ')}`);
    else checks.pass(`monthly ${kind}`, `all ${dates.length} report(s) present for ${month}`);
  }
  const sundays = dates.filter((date) => dayOfWeek(date) === 0);
  const missingWeeks: string[] = [];
  for (const sunday of sundays) {
    const week = weekForDate(sunday);
    if (!existsSync(join(root, `reports/weekly/${week.label}.zip`)) || !existsSync(join(root, `reports/weekly/${week.label}.md`))) {
      missingWeeks.push(week.label);
    }
  }
  if (missingWeeks.length > 0) checks.fail('monthly weekly archives', `missing weekly zip/md: ${missingWeeks.join(', ')}`);
  else checks.pass('monthly weekly archives', `${sundays.length} week(s) present`);
  await runDailyAudit(root, checks, extra);
}

function previousMonth(date: string): string {
  const { year, month } = parseDateStamp(date);
  return month === 1 ? `${year - 1}-12` : `${year}-${String(month - 1).padStart(2, '0')}`;
}

async function main(): Promise<void> {
  const command = process.argv[2];
  if (command === undefined) throw new Error('usage: tsx scripts/daily-ops.ts <audit|profit-scan|ops|reconcile|weekly-zip|weekly-scan|monthly-audit>');
  const argv = process.argv.slice(3);
  const root = resolve(argValue(argv, '--root') ?? process.cwd());
  const dateArg = argValue(argv, '--date');
  const date = dateArg === undefined ? pacificDate() : dateArg.trim();
  parseDateStamp(date);
  const generatedAt = new Date();
  const checks = new Checks();
  const extra: string[] = [];
  let relPath: string;
  let title: string;
  let subtitle: string;

  if (command === 'weekly-zip') {
    const weekEndArg = argValue(argv, '--week-end');
    const week = weekEndArg === undefined ? completedWeekForRunDate(date) : weekForDate(weekEndArg.trim());
    relPath = `reports/weekly/${week.label}.md`;
    try {
      const result = createWeeklyArchive(root, week, generatedAt);
      if (!result.ok) {
        console.error(result.reason);
        for (const item of result.missing) console.error(`  MISSING ${item.date} ${item.kind}: ${item.relPath}`);
        assertReportExists(result.markdownPath);
        process.exitCode = 1;
        return;
      }
      console.log(`weekly zip OK: ${result.zipPath} (${result.zipBytes} bytes, ${result.files.length} files); summary ${result.markdownPath}`);
      assertReportExists(result.zipPath);
      assertReportExists(result.markdownPath);
      return;
    } catch (err) {
      const reason = shortError(err);
      writeReportAtomic(
        root,
        relPath,
        `# Weekly operations archive: ${week.label}\n\n- Week: ${week.monday} to ${week.sunday}\n- Generated: ${dualTime(generatedAt).losAngeles} (${generatedAt.toISOString()})\n- Status: FAILED\n- Reason: ${reason}\n\nNo ZIP was written.\n`,
      );
      console.error(`weekly zip ${week.label} FAILED: ${reason}`);
      process.exitCode = 1;
      return;
    }
  }

  relPath = '';
  title = '';
  subtitle = '';
  try {
    if (command === 'audit') {
      relPath = dailyReportRelativePath('audit', date);
      title = 'Daily audit';
      subtitle = `Report date: ${date} (Pacific)`;
      await runDailyAudit(root, checks, extra);
    } else if (command === 'profit-scan') {
      relPath = dailyReportRelativePath('profit-scan', date);
      title = 'Daily profit scan';
      subtitle = `Report date: ${date} (Pacific)`;
      await runDailyProfitScan(root, checks, extra);
    } else if (command === 'ops') {
      relPath = dailyReportRelativePath('daily-ops', date);
      title = 'Daily operations snapshot';
      subtitle = `Report date: ${date} (Pacific)`;
      await runDailyOps(root, checks, extra);
    } else if (command === 'reconcile') {
      relPath = dailyReportRelativePath('reconcile', date);
      title = 'Daily reconciliation';
      subtitle = `Report date: ${date} (Pacific)`;
      await runDailyReconcile(root, checks, extra);
    } else if (command === 'weekly-scan') {
      relPath = `reports/weekly-scan-${date}.md`;
      title = 'Weekly market scan';
      subtitle = `Run date: ${date} (Pacific); reports the Monday-to-Sunday week that just ended`;
      await runWeeklyScan(root, checks, extra, date);
    } else if (command === 'monthly-audit') {
      const month = argValue(argv, '--month') ?? previousMonth(date);
      relPath = `reports/monthly-audit-${month}.md`;
      title = 'Monthly audit';
      subtitle = `Audit month: ${month} (Pacific)`;
      await runMonthlyAudit(root, checks, extra, month);
    } else {
      throw new Error(`unknown daily-ops command ${JSON.stringify(command)}`);
    }
  } catch (err) {
    checks.fail('command', shortError(err));
    if (relPath === '') throw err;
  }

  const report = renderReport(title, subtitle, checks, extra, generatedAt);
  const written = writeReportAtomic(root, relPath, report);
  assertReportExists(written.path);
  console.log(`${title}: ${checks.ok ? 'PASS' : 'FAIL'} -> ${written.path} (${written.bytes} bytes)`);
  if (!checks.ok) {
    for (const check of checks.list.filter((item) => !item.ok)) console.error(`FAILED ${check.name}: ${check.detail}`);
    process.exitCode = 1;
  }
}

main().catch((err: unknown) => {
  console.error(`daily-ops FAILED: ${shortError(err)}`);
  process.exitCode = 1;
});
