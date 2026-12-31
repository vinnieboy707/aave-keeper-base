// PURPOSE: Operator script that runs report for aave-keeper-base.
/**
 * The roll on demand.
 *
 *   npm run report                 the current roll, the lifetime summary and the
 *                                  last completed 100-transaction window
 *   npm run report -- --window 101-200
 *   npm run report -- --json
 *
 * Read-only: it signs nothing, sends nothing and writes no file. Every figure
 * comes from the keeper's audit chain; a value the chain does not hold prints as
 * "not recorded" instead of a guess.
 */
import { existsSync, readFileSync } from 'node:fs';
import { createPublicClient, formatEther, http, type Address } from 'viem';
import { base } from 'viem/chains';
import { privateKeyToAccount } from 'viem/accounts';
import { flashLiquidatorAbi } from '../src/abi.js';
import { loadConfig, type Config } from '../src/config.js';
import { loadPolicy } from '../src/policy.js';
import {
  ROLL_EVERY,
  ROLL_STATE_PATH,
  buildSummary,
  buildWindow,
  group,
  loadRollState,
  readRollData,
  renderSummary,
  renderWindow,
  type RollState,
  type Summary,
  type WindowReport,
} from '../src/roll.js';

function arg(name: string): string | undefined {
  const index = process.argv.indexOf(name);
  return index === -1 ? undefined : process.argv[index + 1];
}

function parseWindow(raw: string | undefined): { from: number; to: number } | undefined {
  if (raw === undefined) return undefined;
  const match = /^(\d+)-(\d+)$/.exec(raw.trim());
  if (match === null) throw new Error(`--window needs a range like 101-200, got "${raw}"`);
  const from = Number(match[1]);
  const to = Number(match[2]);
  if (!Number.isInteger(from) || !Number.isInteger(to) || from < 1 || to < from) {
    throw new Error(`--window needs two positive numbers with the first smaller: "${raw}"`);
  }
  return { from, to };
}

function reason(err: unknown): string {
  return err instanceof Error ? err.message.split('\n')[0] ?? String(err) : String(err);
}

/** The address whose balance pays for gas: the keeper key, else the configured operator. */
function keeperAddress(cfg: Config | undefined): Address | undefined {
  if (cfg?.privateKey !== undefined) {
    try {
      return privateKeyToAccount(cfg.privateKey).address;
    } catch (err) {
      console.log(`wallet         not recorded (the private key is not usable: ${reason(err)})`);
    }
  }
  return cfg?.operatorAddress;
}

interface ChainFacts {
  floorBps?: number;
  balanceWei?: bigint;
  address?: Address;
  errors: { error: string }[];
}

async function chainFacts(cfg: Config | undefined): Promise<ChainFacts> {
  const facts: ChainFacts = { errors: [] };
  const address = keeperAddress(cfg);
  facts.address = address;
  if (cfg === undefined) {
    facts.errors.push({ error: 'configuration could not be loaded' });
    return facts;
  }
  const client = createPublicClient({ chain: base, transport: http(cfg.rpcUrls[0], { timeout: 8_000, retryCount: 1 }) });

  if (cfg.flashLiquidator !== undefined) {
    try {
      const bps = await client.readContract({
        address: cfg.flashLiquidator,
        abi: flashLiquidatorAbi,
        functionName: 'minProfitBps',
      });
      facts.floorBps = Number(bps);
    } catch (err) {
      facts.errors.push({ error: `floor: ${reason(err)}` });
    }
  }

  if (address !== undefined) {
    try {
      facts.balanceWei = await client.getBalance({ address });
    } catch (err) {
      facts.errors.push({ error: `balance: ${reason(err)}` });
    }
  }
  return facts;
}

function lastWindow(data: ReturnType<typeof readRollData>, total: number, floorBps?: number): WindowReport | undefined {
  if (total < ROLL_EVERY) return undefined;
  const to = Math.floor(total / ROLL_EVERY) * ROLL_EVERY;
  return buildWindow(data, { from: to - ROLL_EVERY + 1, to }, floorBps);
}

function stateLine(state: RollState | undefined, total: number): string[] {
  const next = (Math.floor(total / ROLL_EVERY) + 1) * ROLL_EVERY;
  return [
    'roll',
    `  sent           ${total}`,
    `  windows closed ${state === undefined ? 'not recorded' : state.crossed}`,
    `  last reported  ${
      state === undefined || state.reported.length === 0 ? 'none yet' : `window ${Math.max(...state.reported)}`
    }`,
    `  undelivered    ${state === undefined ? 'not recorded' : state.pending.length}`,
    `  next report    ${next} sends (every ${ROLL_EVERY})`,
  ];
}

async function main(): Promise<void> {
  const json = process.argv.includes('--json');
  const windowArg = parseWindow(arg('--window'));
  const auditPath = process.env.AUDIT_LOG ?? 'logs/audit.jsonl';

  if (!existsSync(auditPath)) {
    console.log(`no execution records yet: ${auditPath} does not exist.`);
    console.log('The keeper writes one line per send; the roll starts at the first.');
    return;
  }

  let cfg: Config | undefined;
  try {
    cfg = loadConfig();
  } catch (err) {
    console.log(`configuration: not recorded (${reason(err)})`);
  }

  const policy = loadPolicy();
  const data = readRollData(readFileSync(auditPath, 'utf8').split('\n'));
  const total = data.sends.length;

  let state: RollState | undefined;
  try {
    state = loadRollState(ROLL_STATE_PATH);
  } catch (err) {
    console.log(`roll state: not recorded (${reason(err)})`);
  }

  const facts = await chainFacts(cfg);
  const summary: Summary = buildSummary({
    data,
    policy,
    ...(facts.floorBps === undefined ? {} : { floorBps: facts.floorBps }),
    ...(facts.balanceWei === undefined ? {} : { walletBalanceWei: facts.balanceWei }),
  });
  const report = windowArg === undefined ? lastWindow(data, total, facts.floorBps) : buildWindow(data, windowArg, facts.floorBps);

  if (json) {
    console.log(
      JSON.stringify(
        {
          roll: { sent: total, every: ROLL_EVERY, windowsClosed: state?.crossed ?? null, undelivered: state?.pending.length ?? null },
          summary: {
            sent: summary.sent,
            success: summary.success,
            revert: summary.revert,
            unconfirmed: summary.unconfirmed,
            winRate: summary.winRate ?? null,
            totalNetUsd: summary.totalNetUsd8?.toString() ?? null,
            averageNetUsd: summary.averageNetUsd8?.toString() ?? null,
            bestDay: summary.bestDay === undefined ? null : { day: summary.bestDay.day, netUsd8: summary.bestDay.netUsd8.toString() },
            medianGasUsed: summary.medianGasUsed?.toString() ?? null,
            gasRunwayDays: summary.gasRunwayDays ?? null,
            floorBps: summary.floorBps ?? null,
            walletBalanceWei: summary.walletBalanceWei?.toString() ?? null,
            caps: summary.caps,
          },
          window: report === undefined ? null : { ...report, grossUsd8: report.grossUsd8?.toString() ?? null },
          chainErrors: facts.errors,
        },
        null,
        2,
      ),
    );
    return;
  }

  console.log('report — read-only; nothing is signed or sent\n');
  console.log(stateLine(state, total).join('\n'));
  console.log('');
  console.log('lifetime');
  for (const line of renderSummary(summary).split('\n')) console.log(`  ${line}`);
  console.log('');

  if (report === undefined) {
    console.log('window');
    console.log(`  no block report yet: ${total} of ${ROLL_EVERY} sends towards the first.`);
  } else {
    console.log(`window ${windowArg === undefined ? '— last completed' : ''}`.trim());
    for (const line of renderWindow(report).split('\n')) console.log(`  ${line}`);
  }

  if (facts.errors.length > 0) {
    console.log('');
    console.log('not read from Base');
    for (const item of facts.errors) console.log(`  ${item.error}`);
  }
  console.log('');
  console.log(
    `read it again: npm run report${windowArg === undefined ? '' : ` -- --window ${windowArg.from}-${windowArg.to}`}`,
  );
  console.log(`audit source: ${auditPath} · ${group(BigInt(total))} sends on record`);
  console.log(`wallet balance: ${facts.balanceWei === undefined ? 'not recorded' : `${formatEther(facts.balanceWei)} ETH`}`);
}

await main();
