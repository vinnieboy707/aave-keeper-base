// PURPOSE: Operator script that runs arb spray for aave-keeper-base.
/**
 * Rapid small flash-loan spray runner (npm run arb:spray).
 *
 * Detects one executable same-router WETH/USDC edge on Ethereum, Base or
 * Arbitrum, then runs the spray policy in src/arb-spray.ts: $100 default size,
 * up to 100 attempts in one burst, a fresh quote for every attempt, and after a
 * success it keeps repeating the same direction at the host-safe quote pace
 * until the net stops clearing the floor, a policy cap refuses it, the burst
 * cap is reached, or two reverts happen in a row.
 *
 * Dry run is the default. A send needs DRY_RUN=false AND --confirm, the
 * operator key matching the contract's operator(), live contract readiness, a
 * simulation, pinned fees under the contract gas cap, and the ordering position
 * check against the committed latency sweep.
 *
 *   npm run arb:spray -- --chain ethereum --size-usd 100 --burst 100
 *   DRY_RUN=false npm run arb:spray -- --chain ethereum --size-usd 100 --burst 100 --confirm
 *
 * Nothing signs or sends in a dry run. A failed quote prints FAILED with its
 * reason; it is never zero. No key is printed.
 */
import { appendFileSync, mkdirSync, readFileSync } from 'node:fs';
import {
  createPublicClient,
  createWalletClient,
  http,
  parseAbi,
  zeroAddress,
  type Address,
  type Chain,
  type Hex,
  type PublicClient,
  type Transport,
} from 'viem';
import { privateKeyToAccount } from 'viem/accounts';
import { arbitrum, base, mainnet } from 'viem/chains';
import {
  arbExecutablePairForChain,
  arbFloorVerdict,
  arbOpportunitySource,
  arbSendGate,
  createEvmQuoteFn,
  encodeArbExecuteRoute,
  evaluateArbDirection,
  type ArbDirectionFailed,
  type ArbDirectionOk,
  type ArbExecutablePair,
} from '../src/arbitrage.js';
import {
  buildSprayRoute,
  formatSprayAttempt,
  formatSprayStreak,
  measuredP95FromSweep,
  runArbSpray,
  sprayAttemptRecord,
  sprayOptions,
  sprayPositionVerdict,
  SPRAY_DEFAULT_BURST,
  SPRAY_DEFAULT_SIZE_USD,
  SPRAY_DEFAULT_SLIPPAGE_BPS,
  type HostLatencySweep,
  type MeasuredP95,
  type SprayChain,
  type SprayQuote,
} from '../src/arb-spray.js';
import { chainEntry } from '../src/chains.js';
import { loadState, loadPolicy } from '../src/policy.js';
import { redactSecrets } from '../src/logger.js';
import { readL1FeeUsd, representativePayload } from '../src/l1-fee.js';
import { loadEnvLayers } from '../src/secrets.js';
import { resolveSigner } from '../src/signer.js';
import { pinnedSendFields, readPinnedFees } from '../src/send-fees.js';
import { mainnetWriteTransport } from '../src/write-path.js';
import { flashLiquidatorAbi } from '../src/abi.js';

const LATENCY_SWEEP_FILE = 'data/host-latency-2026-12-23.json';
const ATTEMPT_LOG_FILE = 'state/arb-spray/attempts.jsonl';
const PACE_MS = 250;
const oracleAbi = parseAbi(['function getAssetPrice(address asset) view returns (uint256)']);
const poolPremiumAbi = parseAbi(['function FLASHLOAN_PREMIUM_TOTAL() view returns (uint128)']);

type SprayClient = PublicClient<Transport, Chain>;

interface ParsedArgs {
  chain: SprayChain;
  sizeUsd: number;
  burst: number;
  slippageBps: number;
  rpcUrl?: string;
  contract?: Address;
}

interface MarketRead {
  blockNumber: bigint;
  gasPriceWei: bigint;
  baseUsd: number;
  quoteUsd: number;
  flashFeeBps: number;
  l1FeeUsd: number;
  amountIn: bigint;
  amountInUsd: number;
}

interface Readiness {
  ready: boolean;
  reason: string;
  operator: Address;
  minProfitBps: bigint;
  maxGasPrice: bigint;
  maxLoan: bigint;
  paused: boolean;
  providerEnabled: boolean;
  allowedPoolA: boolean;
  allowedPoolB: boolean;
}

function positionRefusalDetail(code: string): string {
  switch (code) {
    case 'invalid_time':
      return 'invalid time input; the ordering position is unproven';
    case 'latency_too_slow':
      return 'measured p95 plus the sign budget does not fit the ordering unit';
    case 'latency_unknown':
      return 'no measured p95 latency for this host; refusing the position';
    case 'signature_crossed':
      return 'the signature would cross the block or round boundary; refusing to send';
    case 'window_closed':
      return 'the current ordering window is closed';
    default:
      return `unrecognised position refusal ${code}`;
  }
}

function firstLine(error: unknown): string {
  if (!(error instanceof Error)) return String(error);
  return error.message.split(/\r?\n/)[0] ?? error.name;
}

function argValue(argv: readonly string[], flag: string): string | undefined {
  const index = argv.indexOf(flag);
  if (index < 0) return undefined;
  const value = argv[index + 1];
  if (value === undefined || value.startsWith('--')) throw new Error(`${flag} needs a value`);
  return value;
}

function chainIdOf(chain: SprayChain): 1 | 8453 | 42161 {
  if (chain === 'ethereum') return 1;
  if (chain === 'base') return 8453;
  return 42161;
}

function viemChainOf(chain: SprayChain): Chain {
  if (chain === 'ethereum') return mainnet;
  if (chain === 'base') return base;
  return arbitrum;
}

function isLoopbackHost(hostname: string): boolean {
  const host = hostname.toLowerCase();
  return host === '127.0.0.1' || host === 'localhost' || host === '::1' || host === '[::1]';
}

function parseArgs(argv: readonly string[]): ParsedArgs {
  const valueFlags = new Set(['--chain', '--size-usd', '--burst', '--slippage-bps', '--rpc-url', '--contract']);
  const switchFlags = new Set(['--confirm', '--dry-run']);
  for (let index = 0; index < argv.length; index += 1) {
    const token = argv[index];
    if (token === undefined) continue;
    if (switchFlags.has(token)) continue;
    if (valueFlags.has(token)) {
      const value = argv[index + 1];
      if (value === undefined || value.startsWith('--')) throw new Error(`${token} needs a value`);
      index += 1;
      continue;
    }
    if (!token.startsWith('--')) throw new Error(`unexpected positional argument ${token}`);
    throw new Error(`unknown option ${token}`);
  }
  const rawChain = (argValue(argv, '--chain') ?? '').toLowerCase();
  if (rawChain !== 'ethereum' && rawChain !== 'base' && rawChain !== 'arbitrum') {
    throw new Error(`--chain must be ethereum, base or arbitrum; got ${JSON.stringify(argValue(argv, '--chain') ?? '')}`);
  }
  const sizeRaw = argValue(argv, '--size-usd');
  const burstRaw = argValue(argv, '--burst');
  const slipRaw = argValue(argv, '--slippage-bps');
  const parsed = sprayOptions({
    sizeUsd: sizeRaw === undefined ? SPRAY_DEFAULT_SIZE_USD : Number(sizeRaw),
    burst: burstRaw === undefined ? SPRAY_DEFAULT_BURST : Number(burstRaw),
    slippageBps: slipRaw === undefined ? SPRAY_DEFAULT_SLIPPAGE_BPS : Number(slipRaw),
  });
  if (!parsed.ok) throw new Error(parsed.reason);
  const rpcUrl = argValue(argv, '--rpc-url');
  const contractRaw = argValue(argv, '--contract');
  if (contractRaw !== undefined && !/^0x[0-9a-fA-F]{40}$/.test(contractRaw)) {
    throw new Error(`--contract must be a 20-byte hex address, got ${contractRaw}`);
  }
  return {
    chain: rawChain,
    sizeUsd: parsed.options.sizeUsd,
    burst: parsed.options.burst,
    slippageBps: parsed.options.slippageBps,
    ...(rpcUrl === undefined ? {} : { rpcUrl }),
    ...(contractRaw === undefined ? {} : { contract: contractRaw as Address }),
  };
}

function rpcUrlFor(args: ParsedArgs, pair: ArbExecutablePair): string {
  const fromEnv =
    args.chain === 'ethereum'
      ? process.env.ETHEREUM_RPC_URL
      : args.chain === 'base'
        ? process.env.BASE_RPC_URL
        : process.env.ARBITRUM_RPC_URL;
  const raw = args.rpcUrl ?? (fromEnv?.trim() || `https://${pair.rpcHost}`);
  if (!URL.canParse(raw)) throw new Error(`RPC URL is not valid: ${raw}`);
  const url = new URL(raw);
  if (url.protocol !== 'https:' && url.protocol !== 'http:') {
    throw new Error(`RPC URL must use http or https, got ${url.protocol}`);
  }
  const loopback = isLoopbackHost(url.hostname);
  const forkLoopback = ['1', 'true'].includes(process.env.ARB_SPRAY_FORK_LOOPBACK?.trim().toLowerCase() ?? '');
  if (url.protocol === 'http:' && !(loopback && forkLoopback)) {
    throw new Error('plain http RPC is allowed only for a local loopback fork with ARB_SPRAY_FORK_LOOPBACK=true');
  }
  if (url.protocol === 'https:' && loopback) {
    throw new Error('a loopback RPC host must use http, not https');
  }
  return raw;
}

function latencyFor(rpcHost: string, loopback: boolean): MeasuredP95 | undefined {
  if (loopback) {
    const forkLoopback = ['1', 'true'].includes(process.env.ARB_SPRAY_FORK_LOOPBACK?.trim().toLowerCase() ?? '');
    if (!forkLoopback) return undefined;
    return {
      p95Ms: 1,
      n: 1,
      readAtPt: 'local anvil fork',
      source: `${rpcHost} local anvil loopback, explicit fork-only 1 ms latency (ARB_SPRAY_FORK_LOOPBACK=true)`,
    };
  }
  const sweep = JSON.parse(readFileSync(LATENCY_SWEEP_FILE, 'utf8')) as HostLatencySweep;
  return measuredP95FromSweep(sweep, rpcHost);
}

async function readMarket(client: SprayClient, pair: ArbExecutablePair, rpcHost: string, sizeUsd: number): Promise<MarketRead> {
  const blockNumber = await client.getBlockNumber();
  const gasPriceWei = await client.getGasPrice();
  const [baseRaw, quoteRaw, premium] = await Promise.all([
    client.readContract({ address: pair.oracle, abi: oracleAbi, functionName: 'getAssetPrice', args: [pair.base], blockNumber }),
    client.readContract({ address: pair.oracle, abi: oracleAbi, functionName: 'getAssetPrice', args: [pair.quote], blockNumber }),
    client.readContract({ address: pair.aavePool, abi: poolPremiumAbi, functionName: 'FLASHLOAN_PREMIUM_TOTAL', blockNumber }),
  ]);
  const baseUsd = Number(baseRaw) / 1e8;
  const quoteUsd = Number(quoteRaw) / 1e8;
  if (!Number.isFinite(baseUsd) || baseUsd <= 0 || !Number.isFinite(quoteUsd) || quoteUsd <= 0) {
    throw new Error(`Aave oracle returned a non-positive price at ${rpcHost} block ${blockNumber}`);
  }
  const flashFeeBps = Number(premium);
  if (!Number.isFinite(flashFeeBps) || flashFeeBps < 0) {
    throw new Error(`FLASHLOAN_PREMIUM_TOTAL returned ${String(premium)}`);
  }
  let l1FeeUsd = 0;
  if (pair.chainId === 8453) {
    const payload = representativePayload({
      to: pair.venueA.pool,
      data: '0x',
      gas: 400_000n,
      maxFeePerGas: gasPriceWei,
      maxPriorityFeePerGas: 0n,
      chainId: 8453,
    });
    const l1 = await readL1FeeUsd(client, payload, baseUsd, 8453);
    if (l1.source !== 'measured') {
      throw new Error(`Base L1 fee read FAILED: ${l1.reason ?? 'unknown'}`);
    }
    l1FeeUsd = l1.usd;
  }
  const amountIn = (BigInt(Math.round(sizeUsd * 1e8)) * 10n ** BigInt(pair.baseDecimals)) / baseRaw;
  if (amountIn <= 0n) throw new Error('size is too small to buy one base unit');
  const amountInUsd = (Number(amountIn) / 10 ** pair.baseDecimals) * baseUsd;
  return { blockNumber, gasPriceWei, baseUsd, quoteUsd, flashFeeBps, l1FeeUsd, amountIn, amountInUsd };
}

async function quoteDirection(
  client: SprayClient,
  pair: ArbExecutablePair,
  rpcHost: string,
  market: MarketRead,
  slippageBps: number,
  fromVenueId: string,
  toVenueId: string,
): Promise<ArbDirectionOk | ArbDirectionFailed> {
  const from = fromVenueId === pair.venueA.id ? pair.venueA : pair.venueB;
  const to = toVenueId === pair.venueA.id ? pair.venueA : pair.venueB;
  const quote = createEvmQuoteFn({ client, rpcHost, blockNumber: market.blockNumber, paceMs: PACE_MS });
  return evaluateArbDirection({
    pair,
    from,
    to,
    amountIn: market.amountIn,
    amountInUsd: market.amountInUsd,
    prices: { baseUsd: market.baseUsd, quoteUsd: market.quoteUsd },
    quote,
    flashFeeBps: market.flashFeeBps,
    gasPriceWei: market.gasPriceWei,
    ethUsd: market.baseUsd,
    l1FeeUsd: market.l1FeeUsd,
    slippageBps,
  });
}

async function readReadiness(
  client: SprayClient,
  target: Address,
  pair: ArbExecutablePair,
  amountIn: bigint,
  gasPriceWei: bigint,
): Promise<Readiness> {
  const code = await client.getCode({ address: target });
  if (code === undefined || code === '0x') {
    return {
      ready: false,
      reason: `no code at ${target}`,
      operator: zeroAddress,
      minProfitBps: 0n,
      maxGasPrice: 0n,
      maxLoan: 0n,
      paused: false,
      providerEnabled: false,
      allowedPoolA: false,
      allowedPoolB: false,
    };
  }
  const [operator, minProfitBps, maxGasPrice, maxLoan, paused, providerEnabled, allowedPoolA, allowedPoolB] = await Promise.all([
    client.readContract({ address: target, abi: flashLiquidatorAbi, functionName: 'operator' }),
    client.readContract({ address: target, abi: flashLiquidatorAbi, functionName: 'minProfitBps' }),
    client.readContract({ address: target, abi: flashLiquidatorAbi, functionName: 'maxGasPrice' }),
    client.readContract({ address: target, abi: flashLiquidatorAbi, functionName: 'maxLoan', args: [pair.base] }),
    client.readContract({ address: target, abi: flashLiquidatorAbi, functionName: 'paused' }),
    client.readContract({ address: target, abi: flashLiquidatorAbi, functionName: 'providerEnabled', args: [1] }),
    client.readContract({ address: target, abi: flashLiquidatorAbi, functionName: 'allowedPool', args: [pair.venueA.pool] }),
    client.readContract({ address: target, abi: flashLiquidatorAbi, functionName: 'allowedPool', args: [pair.venueB.pool] }),
  ]);
  const problems: string[] = [];
  if (operator === zeroAddress) problems.push('operator() is zero');
  if (minProfitBps > 10_000n) problems.push(`minProfitBps ${minProfitBps} is above 10,000`);
  if (maxGasPrice === 0n) problems.push('maxGasPrice is 0 (GasCapUnset)');
  else if (maxGasPrice < gasPriceWei) problems.push(`maxGasPrice ${maxGasPrice} is below this block gas price ${gasPriceWei}`);
  if (maxLoan === 0n) problems.push('maxLoan(base) is 0 (CapUnset)');
  else if (maxLoan < amountIn) problems.push(`maxLoan(base) ${maxLoan} is below the $100 loan ${amountIn}`);
  if (paused) problems.push('paused() is true');
  if (!providerEnabled) problems.push('providerEnabled(1 Aave) is false');
  if (!allowedPoolA) problems.push(`allowedPool(${pair.venueA.pool}) is false`);
  if (!allowedPoolB) problems.push(`allowedPool(${pair.venueB.pool}) is false`);
  return {
    ready: problems.length === 0,
    reason: problems.length === 0 ? 'contract answers and the owner setup is in place' : problems.join('; '),
    operator,
    minProfitBps,
    maxGasPrice,
    maxLoan,
    paused,
    providerEnabled,
    allowedPoolA,
    allowedPoolB,
  };
}

async function main(): Promise<void> {
  loadEnvLayers();
  const argv = process.argv.slice(2);
  const args = parseArgs(argv);
  const chainId = chainIdOf(args.chain);
  const pair = arbExecutablePairForChain(chainId);
  if (pair === undefined) throw new Error(`no executable arbitrage pair is configured for ${args.chain}`);
  const entry = chainEntry(chainId);
  const target = args.contract ?? entry.flashLiquidator;
  const rpcUrl = rpcUrlFor(args, pair);
  const rpcHost = new URL(rpcUrl).host;
  const loopback = isLoopbackHost(new URL(rpcUrl).hostname);
  const chain = viemChainOf(args.chain);
  const client = createPublicClient({ chain, transport: http(rpcUrl, { timeout: 30_000, retryCount: 1 }) });
  const gate = arbSendGate({ argv, env: process.env });
  const policy = loadPolicy();
  const state = loadState();
  const latency = latencyFor(rpcHost, loopback);

  console.log('--- arbitrage spray (small flash loan) ---');
  console.log(`chain ${args.chain} (${chainId}) pair ${pair.id}`);
  console.log(`rpc ${rpcHost} · contract ${target}${args.contract === undefined ? '' : ' (override)'}`);
  console.log(`size $${args.sizeUsd} · burst cap ${args.burst} · slippage ${args.slippageBps} bps · quote pace ${PACE_MS} ms per leg (shared createEvmQuoteFn)`);
  console.log(`send gate: ${gate.allowed ? 'ALLOWED (live send)' : `HELD (${gate.reason})`}`);

  const position = sprayPositionVerdict({
    chain: args.chain,
    rpcHost,
    nowMs: Date.now(),
    ...(latency === undefined ? {} : { p95Ms: latency.p95Ms, p95Source: latency.source }),
  });
  console.log(
    `ordering position: ${position.ok ? `OK ${position.position}` : `REFUSED ${position.code} (${positionRefusalDetail(position.code)})`} · ${position.reason}`,
  );

  const initialMarket = await readMarket(client, pair, rpcHost, args.sizeUsd);
  const quote = createEvmQuoteFn({ client, rpcHost, blockNumber: initialMarket.blockNumber, paceMs: PACE_MS });
  const scan = await arbOpportunitySource({
    pair,
    amountIn: initialMarket.amountIn,
    amountInUsd: initialMarket.amountInUsd,
    prices: { baseUsd: initialMarket.baseUsd, quoteUsd: initialMarket.quoteUsd },
    quote,
    flashFeeBps: initialMarket.flashFeeBps,
    gasPriceWei: initialMarket.gasPriceWei,
    ethUsd: initialMarket.baseUsd,
    l1FeeUsd: initialMarket.l1FeeUsd,
    slippageBps: args.slippageBps,
  });
  console.log(`scan block ${initialMarket.blockNumber} · flash fee ${initialMarket.flashFeeBps} bps · gas price ${initialMarket.gasPriceWei} wei · L1 fee $${initialMarket.l1FeeUsd}`);
  for (const route of scan.routes) {
    if (route.status === 'FAILED') {
      console.log(`  FAILED ${route.direction}: ${route.reason}`);
    } else {
      console.log(
        `  ${route.direction}: gap $${route.net.gapUsd} - swap $${route.net.swapFeeUsd} - flash $${route.net.flashFeeUsd} - gas $${route.net.gasUsd} - L1 $${route.net.l1FeeUsd} - slip $${route.net.slippageUsd} = net $${route.net.netUsd}`,
      );
    }
  }
  if (scan.status === 'FAILED' || scan.best === undefined) {
    console.error('FAILED: every direction had a failed live quote; no spray started and no zero was assumed');
    process.exitCode = 1;
    return;
  }
  const best = scan.best;
  if (!best.floor.ok) {
    console.log(`NO EDGE: best net $${best.net.netUsd} is below the floor $${best.floorUsd}; no spray started, nothing signed or sent`);
    return;
  }

  const fromVenueId = best.leg1.venueId;
  const toVenueId = best.leg2.venueId;
  const edgeId = `${pair.id}|${fromVenueId}->${toVenueId}`;
  console.log(`EDGE ${edgeId} · net $${best.net.netUsd} >= floor $${best.floorUsd}`);

  const readiness = await readReadiness(client, target, pair, initialMarket.amountIn, initialMarket.gasPriceWei);
  console.log(`contract readiness: ${readiness.ready ? 'READY' : 'NOT READY'} · ${readiness.reason}`);
  if (!readiness.ready) {
    console.error('FAILED: contract readiness refused; no spray send can run');
    process.exitCode = 1;
    return;
  }

  const signer = gate.allowed ? resolveSigner('keeper') : undefined;
  if (gate.allowed) {
    if (signer === undefined) {
      console.error('FAILED: the send gate is open but no operator key is configured; nothing was signed or sent');
      process.exitCode = 1;
      return;
    }
    if (signer.address.toLowerCase() !== readiness.operator.toLowerCase()) {
      console.error(
        `FAILED: signer ${signer.address} (source ${signer.source}) is not the contract operator ${readiness.operator}; nothing was signed or sent`,
      );
      process.exitCode = 1;
      return;
    }
    console.log(`signer ${signer.address} matches operator() (source ${signer.source}); no key printed`);
  }

  const wallet =
    signer === undefined
      ? undefined
      : createWalletClient({
          account: privateKeyToAccount(signer.privateKey),
          chain,
          transport:
            args.chain === 'ethereum' && !loopback
              ? mainnetWriteTransport(30_000)
              : http(rpcUrl, { timeout: 30_000, retryCount: 1 }),
        });
  let quoteSeq = 0;

  const result = await runArbSpray({
    edgeId,
    chain: args.chain,
    rpcHost,
    policy,
    state: () => state,
    gate,
    latency: latency === undefined ? {} : { p95Ms: latency.p95Ms, source: latency.source },
    options: { sizeUsd: args.sizeUsd, burst: args.burst, slippageBps: args.slippageBps },
    freshQuote: async (): Promise<SprayQuote> => {
      try {
        const market = await readMarket(client, pair, rpcHost, args.sizeUsd);
        const fresh = await quoteDirection(client, pair, rpcHost, market, args.slippageBps, fromVenueId, toVenueId);
        quoteSeq += 1;
        if (fresh.status === 'FAILED') {
          return { ok: false, reason: `fresh quote FAILED on leg ${fresh.leg ?? '?'}: ${fresh.reason}` };
        }
        const expectedOut = BigInt(fresh.leg2.amountOut);
        const expectedOutUsd = Math.round((Number(expectedOut) / 10 ** pair.baseDecimals) * market.baseUsd * 1e8) / 1e8;
        return {
          ok: true,
          edgeId,
          quoteId: `${market.blockNumber.toString()}-${quoteSeq}-${Date.now()}`,
          block: market.blockNumber.toString(),
          readAtMs: Date.now(),
          amountIn: market.amountIn,
          amountInUsd: Math.round(market.amountInUsd * 1e8) / 1e8,
          expectedOut,
          expectedOutUsd,
          netUsd: fresh.net.netUsd,
          gasUsd: fresh.net.gasUsd,
          worstCaseGasUsd: Math.round((fresh.net.gasUsd + fresh.net.l1FeeUsd) * 1e8) / 1e8,
          flashFeeBps: market.flashFeeBps,
        };
      } catch (error) {
        return { ok: false, reason: firstLine(error) };
      }
    },
    send: async (freshQuote) => {
      if (wallet === undefined || signer === undefined) throw new Error('no signer wallet is available');
      const built = buildSprayRoute({
        pair,
        fromVenueId,
        quote: freshQuote,
        contractMinProfitBps: readiness.minProfitBps,
        deadline: BigInt(Math.floor(Date.now() / 1000) + 300),
        slippageBps: args.slippageBps,
      });
      if (!built.ok) throw new Error(`route builder refused: ${built.reason}`);
      const data: Hex = encodeArbExecuteRoute(built.route);
      const head = await client.getBlockNumber();
      const gasPrice = await client.getGasPrice();
      const reread = await readReadiness(client, target, pair, freshQuote.amountIn, gasPrice);
      if (!reread.ready) throw new Error(`pre-send readiness refused at block ${head}: ${reread.reason}`);
      if (reread.operator.toLowerCase() !== signer.address.toLowerCase()) {
        throw new Error(`pre-send operator changed to ${reread.operator}; signer is ${signer.address}`);
      }
      const floorCheck = arbFloorVerdict({
        netUsd: freshQuote.netUsd,
        gasUsd: freshQuote.gasUsd,
        minProfitOverGasUsd: policy.minProfitOverGasUsd,
      });
      if (!floorCheck.ok) throw new Error(`pre-send quote no longer clears the floor: ${floorCheck.reason}`);
      const simulation = await client.call({ account: wallet.account, to: target, data });
      if (simulation.data !== undefined && simulation.data !== '0x') {
        throw new Error(`pre-send simulation returned unexpected data ${simulation.data.slice(0, 18)}...`);
      }
      const fees = await readPinnedFees({ context: 'arb spray', estimate: () => client.estimateFeesPerGas() });
      if (fees.maxFeePerGas > reread.maxGasPrice) {
        throw new Error(`pinned maxFeePerGas ${fees.maxFeePerGas} is above the contract maxGasPrice ${reread.maxGasPrice}`);
      }
      const gas = await client.estimateGas({ account: wallet.account, to: target, data });
      const cost = gas * fees.maxFeePerGas;
      const balance = await client.getBalance({ address: signer.address });
      if (balance < cost) {
        throw new Error(`signer ${signer.address} holds ${balance} wei, below the ${cost} wei worst-case gas cost`);
      }
      let hash: Hex;
      try {
        hash = await wallet.sendTransaction({ to: target, data, gas, ...pinnedSendFields(fees) });
      } catch (error) {
        throw new Error(`send failed before broadcast: ${firstLine(error)}`);
      }
      const receipt = await client.waitForTransactionReceipt({ hash });
      if (receipt.status !== 'success') {
        console.log(`SEND REVERT tx=${hash} block=${receipt.blockNumber} gasUsed=${receipt.gasUsed}`);
        return 'revert';
      }
      console.log(`SEND SUCCESS tx=${hash} block=${receipt.blockNumber} gasUsed=${receipt.gasUsed}`);
      return 'success';
    },
  });

  for (const attempt of result.trail) {
    console.log(formatSprayAttempt(attempt));
    try {
      mkdirSync('state/arb-spray', { recursive: true });
      appendFileSync(ATTEMPT_LOG_FILE, `${JSON.stringify(sprayAttemptRecord(args.chain, edgeId, attempt))}\n`);
    } catch (error) {
      console.error(`FAILED could not write attempt log ${ATTEMPT_LOG_FILE}: ${firstLine(error)}`);
      process.exitCode = 1;
    }
  }
  console.log(
    `spray stop=${result.stop} attempts=${result.attempts} successes=${result.successes} reverts=${result.reverts} quotes=${result.quotes} waits=${result.waits} at ${result.atLosAngeles} (${result.atUtc})`,
  );
  console.log(`detail: ${result.detail}`);
  console.log(formatSprayStreak(result));
  if (result.stop === 'send_blocked' && !gate.allowed) {
    console.log('NO SEND: the spray stopped at the signing gate; nothing was signed or sent');
    return;
  }
  if (['quote_failed', 'stale_quote', 'edge_changed', 'position_refused', 'send_failed', 'invalid_options'].includes(result.stop)) {
    process.exitCode = 1;
  }
}

main().catch((error: unknown) => {
  console.error(`arb spray FAILED: ${redactSecrets(firstLine(error))}`);
  process.exitCode = 1;
});
