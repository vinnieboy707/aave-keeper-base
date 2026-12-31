// PURPOSE: Operator script that runs bidder for aave-keeper-base.
/**
 * The bid, printed. No chain, no signature, no send.
 *
 *   npm run bid -- --profit 55 --gas 350000 --base-fee-gwei 0.01 --eth-usd 3000 --tip-gwei 0.1
 *
 * This is the dry side of `src/bidder.ts`: it turns one route's numbers into the
 * tip the trade may pay, or into the named refusal that stops it, and shows the
 * ordering round the send would be in. Everything it needs is on the command
 * line, so it runs with no RPC, no key and no network.
 *
 * Exit 0 means a bid was produced. Exit 1 means the bidder refused, and the line
 * says which rule fired.
 */
import { computeBid, type BidRefusal } from '../src/bidder.js';
import { roundAt, sendWindow, type Chain } from '../src/rounds.js';

const GWEI = 1e9;

interface Args {
  chain: Chain;
  profitUsd: number;
  floorUsd: number;
  gasLimit: bigint;
  baseFeeGwei: number;
  ethUsd: number;
  tipGwei: number;
  ceilingGwei: number;
  gasAgeMs: number;
  maxGasAgeMs: number;
  balanceEth: number;
  reverts: number;
  json: boolean;
}

function fail(message: string): never {
  console.error(message);
  process.exit(1);
}

function number(flags: Map<string, string>, name: string, fallback: number): number {
  const raw = flags.get(name);
  if (raw === undefined) return fallback;
  const value = Number(raw);
  if (!Number.isFinite(value)) fail(`--${name} must be a number, got ${raw}`);
  return value;
}

function parse(argv: readonly string[]): Args {
  const known = new Set([
    'chain',
    'profit',
    'floor',
    'gas',
    'base-fee-gwei',
    'eth-usd',
    'tip-gwei',
    'ceiling-gwei',
    'gas-age-ms',
    'max-gas-age-ms',
    'balance-eth',
    'reverts',
    'json',
  ]);
  const flags = new Map<string, string>();
  for (let index = 0; index < argv.length; index += 1) {
    const token = argv[index] ?? '';
    if (!token.startsWith('--')) fail(`unexpected argument ${token}`);
    const name = token.slice(2);
    if (!known.has(name)) fail(`unknown argument --${name}`);
    if (name === 'json') {
      flags.set(name, 'true');
      continue;
    }
    const value = argv[index + 1];
    if (value === undefined) fail(`--${name} needs a value`);
    flags.set(name, value);
    index += 1;
  }

  const chain = (flags.get('chain') ?? 'arbitrum') as Chain;
  if (chain !== 'arbitrum' && chain !== 'base') fail('--chain must be arbitrum or base');

  return {
    chain,
    profitUsd: number(flags, 'profit', 55),
    floorUsd: number(flags, 'floor', 5),
    gasLimit: BigInt(Math.round(number(flags, 'gas', 350_000))),
    baseFeeGwei: number(flags, 'base-fee-gwei', 0.01),
    ethUsd: number(flags, 'eth-usd', 3_000),
    tipGwei: number(flags, 'tip-gwei', 0.1),
    ceilingGwei: number(flags, 'ceiling-gwei', 15),
    gasAgeMs: number(flags, 'gas-age-ms', 200),
    maxGasAgeMs: number(flags, 'max-gas-age-ms', 1_000),
    balanceEth: number(flags, 'balance-eth', 0.01),
    reverts: number(flags, 'reverts', 0),
    json: flags.get('json') === 'true',
  };
}

const args = parse(process.argv.slice(2));
const nowMs = Date.now();

const outcome = computeBid({
  netProfitUsd: args.profitUsd,
  floorUsd: args.floorUsd,
  gasLimit: args.gasLimit,
  baseFeeWei: BigInt(Math.round(args.baseFeeGwei * GWEI)),
  ethUsd: args.ethUsd,
  desiredTipWei: BigInt(Math.round(args.tipGwei * GWEI)),
  ceilingTipWei: BigInt(Math.round(args.ceilingGwei * GWEI)),
  gasEstimateAgeMs: args.gasAgeMs,
  maxGasEstimateAgeMs: args.maxGasAgeMs,
  balanceWei: BigInt(Math.round(args.balanceEth * 1e18)),
  routeReverts: args.reverts,
});

const window = roundAt(args.chain, nowMs);
const gate = sendWindow(args.chain, nowMs);

if (args.json) {
  console.log(JSON.stringify({ outcome, window, gate }, (_key, value) => (typeof value === 'bigint' ? value.toString() : value), 2));
}

if (!outcome.ok) {
  const refusal: BidRefusal = outcome.refusal;
  if (!args.json) console.error(`REFUSED ${refusal}: ${outcome.reason}`);
  process.exit(1);
}

if (!args.json) {
  console.log(`BID ${outcome.bid.tipGwei} gwei on ${args.chain} (${outcome.bid.tipWei} wei per gas)`);
  console.log(`  worst case gas ${outcome.bid.worstCaseGasUsd.toFixed(4)} USD, leaving ${outcome.bid.netAfterBidUsd.toFixed(4)} USD over a ${args.floorUsd} USD floor`);
  console.log(`  highest worth paying ${Number(outcome.bid.highestWorthPayingWei) / GWEI} gwei, ${outcome.bid.clampedByProfit ? 'clamped by the profit' : 'the ask was affordable'}`);
  console.log(`  ${args.chain} unit ${window.unitMs} ms, round ${window.round}, ${window.remainingMs} ms left: ${gate.open ? 'open' : gate.reason}`);
  console.log('  dry run: nothing was signed and nothing was sent');
}
