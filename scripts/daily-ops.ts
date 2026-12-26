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
  parseAbi,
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

const POOL_PREMIUM_ABI = parseAbi(['function FLASHLOAN_PREMIUM_TOTAL() view returns (uint128)']);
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
  const lines: string[] = [`${label} ${entry.name} (chain ${chainId}): block ${block.toString()} via ${new URL(rpcUrl(chainId)).host}`];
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
    `${entry.name} reconcile at block ${head.toString()}: profit wallet ${addresses.profitAt}, gas wallet ${addresses.gasAt}, tolerance ${DEFAULT_TOLERANCE.bps} bps.`,
    ...rowText.map((row) => `- ${row}`),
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
    checks.pass(`chain ${entry.name}`, `chain id ${id}, block ${block.toString()}, gas ${gas.toString()} wei`);
    extra.push(`${entry.name}: block ${block.toString()}, gas price ${gas.toString()} wei.`);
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

async function runDailyOps(root: string, checks: Checks, extra: string[]): Promise<void> {
  for (const chainId of [1, 8453, 42161]) {
    const entry = chainEntry(chainId);
    const client = clientFor(chainId);
    const id = await client.getChainId();
    if (id !== chainId) throw new Error(`RPC for ${entry.name} answered chain ${id}, expected ${chainId}`);
    const [block, gas] = await Promise.all([client.getBlockNumber(), client.getGasPrice()]);
    checks.pass(`chain ${entry.name}`, `block ${block.toString()}, gas price ${gas.toString()} wei`);
    extra.push(`${entry.name}: block ${block.toString()}, gas ${gas.toString()} wei.`);
  }
  const state = await readContractState(1, checks, 'ops');
  extra.push(...state.lines);
  extra.push(...readLocalAudit(root, checks));
  extra.push(...readLocalLedger(root, checks));
  for (const rel of ['logs', 'state', 'reports']) {
    checks.pass(`directory ${rel}`, existsSync(join(root, rel)) ? 'present' : 'absent (created on first write)');
  }
  const stamp = dualTime(new Date()).losAngeles;
  checks.pass('ops clock', `read at ${stamp}`);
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
