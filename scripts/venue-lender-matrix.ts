/**
 * m346: the venue and flash-lender matrix on every chain.
 *
 * Read-only. Reads chain state at one pinned block per chain from the fastest
 * healthy host measured in m345 (state/latency.json): eth.drpc.org,
 * base.drpc.org, arb1.arbitrum.io and api.mainnet.solana.com. Every host is
 * paced under its documented limit; the first limit answer cools that host for
 * 6 s and moves to the next host in the measured order. No key value is read
 * or printed, no transaction is signed or sent, and nothing is deployed.
 *
 * Writes data/discovery/venue-lender-matrix-2026-12-23.json. A failed read or
 * quote is FAILED with its reason and fix, never zero.
 */
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { decodeFunctionResult, encodeFunctionData, parseAbi, type Abi } from 'viem';

const OUT_PATH = 'data/discovery/venue-lender-matrix-2026-12-23.json';
const CANON_PATH = 'data/canon/arbitrage.json';
const STARTED_PT = pt(new Date());

type EvmChain = 'ethereum' | 'base' | 'arbitrum';
type ChainKey = EvmChain | 'solana';

function pt(d: Date): string {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'America/Los_Angeles',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hourCycle: 'h23',
  }).formatToParts(d);
  const get = (type: string): string => parts.find((p) => p.type === type)?.value ?? '00';
  return `${get('year')}-${get('month')}-${get('day')} ${get('hour')}:${get('minute')}:${get('second')} PST`;
}

function round(value: number, decimals = 6): number {
  const f = 10 ** decimals;
  return Math.round(value * f) / f;
}

function msg(err: unknown): string {
  return err instanceof Error ? err.message : String(err);
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

// ---------------------------------------------------------------------------
// Paced JSON-RPC hosts in the m345 measured order.
// ---------------------------------------------------------------------------
interface HostState {
  name: string;
  url: string;
  paceMs: number;
  nextAt: number;
  cooldownUntil: number;
}

function host(name: string, url: string, paceMs: number): HostState {
  return { name, url, paceMs, nextAt: 0, cooldownUntil: 0 };
}

const HOSTS: Record<EvmChain, HostState[]> = {
  ethereum: [
    host('eth.drpc.org', 'https://eth.drpc.org', 500),
    host('rpc.flashbots.net', 'https://rpc.flashbots.net', 5000),
    host('mainnet.gateway.tenderly.co', 'https://mainnet.gateway.tenderly.co', 1000),
    host('ethereum-rpc.publicnode.com', 'https://ethereum-rpc.publicnode.com', 2000),
    host('eth.blocktailor.com', 'https://eth.blocktailor.com', 1000),
  ],
  base: [
    host('base.drpc.org', 'https://base.drpc.org', 500),
    host('gateway.tenderly.co', 'https://gateway.tenderly.co/public/base', 1000),
    host('base-rpc.publicnode.com', 'https://base-rpc.publicnode.com', 2000),
    host('base.daybreak-rpc.network', 'https://base.daybreak-rpc.network', 4000),
    host('rpc-base.blockmachine.io', 'https://rpc-base.blockmachine.io', 1000),
  ],
  arbitrum: [
    host('arb1.arbitrum.io', 'https://arb1.arbitrum.io/rpc', 2000),
    host('arbitrum-one-rpc.publicnode.com', 'https://arbitrum-one-rpc.publicnode.com', 2000),
    host('arbitrum-rpc.publicnode.com', 'https://arbitrum-rpc.publicnode.com', 2000),
  ],
};

const hostCursor: Record<EvmChain, number> = { ethereum: 0, base: 0, arbitrum: 0 };

interface RpcLogRow {
  chain: string;
  host: string;
  method: string;
  status: 'OK' | 'LIMIT' | 'ERROR';
  readAtPt: string;
  note?: string;
}

const rpcLog: RpcLogRow[] = [];
const limits: { chain: string; host: string; method: string; readAtPt: string; note: string }[] = [];

const LIMIT_RE = /rate.?limit|too many requests|capacity limit|quota|compute units.*exceed|limit exceeded|invalid jwt|unauthorized|exceeded/i;

interface RpcOk {
  result: unknown;
  host: string;
  readAtPt: string;
}

async function rpc(chain: EvmChain, method: string, params: unknown[]): Promise<RpcOk> {
  const hosts = HOSTS[chain];
  for (let attempt = 0; attempt < hosts.length * 12; attempt += 1) {
    const state = hosts[hostCursor[chain] % hosts.length];
    if (state === undefined) break;
    if (state.cooldownUntil > Date.now()) {
      const ready = hosts.filter((h) => h.cooldownUntil <= Date.now());
      if (ready.length === 0) {
        const soonest = Math.min(...hosts.map((h) => h.cooldownUntil));
        const waitMs = Math.max(0, Math.min(soonest - Date.now(), 7000));
        if (waitMs > 0) await sleep(waitMs);
      }
      hostCursor[chain] += 1;
      continue;
    }
    const wait = state.nextAt - Date.now();
    if (wait > 0) await sleep(wait);
    state.nextAt = Date.now() + state.paceMs;
    let response: Response;
    let text: string;
    try {
      response = await fetch(state.url, {
        method: 'POST',
        headers: { 'content-type': 'application/json', accept: 'application/json' },
        body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }),
        signal: AbortSignal.timeout(20_000),
      });
      text = await response.text();
    } catch (err) {
      // strict: a transport failure cools the host and the next host answers; the log keeps the reason
      const at = pt(new Date());
      rpcLog.push({ chain, host: state.name, method, status: 'ERROR', readAtPt: at, note: msg(err).slice(0, 180) });
      state.cooldownUntil = Date.now() + 2000;
      hostCursor[chain] += 1;
      continue;
    }
    const at = pt(new Date());
    if (response.status === 429 || LIMIT_RE.test(text.slice(0, 600))) {
      const note = `HTTP ${response.status}: ${text.replace(/\s+/g, ' ').slice(0, 140)}`;
      rpcLog.push({ chain, host: state.name, method, status: 'LIMIT', readAtPt: at, note });
      limits.push({ chain, host: state.name, method, readAtPt: at, note });
      state.cooldownUntil = Date.now() + 6000;
      hostCursor[chain] += 1;
      continue;
    }
    let parsed: { result?: unknown; error?: { message?: string } } | null = null;
    try {
      parsed = JSON.parse(text) as { result?: unknown; error?: { message?: string } };
    } catch (err) {
      // strict: a non-JSON answer is an error answer, recorded in rpcLog below
      rpcLog.push({ chain, host: state.name, method, status: 'ERROR', readAtPt: at, note: `non-JSON: ${msg(err).slice(0, 120)}` });
      parsed = null;
    }
    if (parsed !== null && parsed.error !== undefined) {
      const message = parsed.error.message ?? 'JSON-RPC error';
      if (LIMIT_RE.test(message)) {
        rpcLog.push({ chain, host: state.name, method, status: 'LIMIT', readAtPt: at, note: message.slice(0, 140) });
        limits.push({ chain, host: state.name, method, readAtPt: at, note: message.slice(0, 140) });
        state.cooldownUntil = Date.now() + 6000;
        hostCursor[chain] += 1;
        continue;
      }
      if (/archive requests require|archive.*token|unknown state|missing trie node|state.*not available/i.test(message)) {
        rpcLog.push({ chain, host: state.name, method, status: 'ERROR', readAtPt: at, note: `no archive state: ${message.slice(0, 100)}` });
        state.cooldownUntil = Date.now() + 600_000;
        hostCursor[chain] += 1;
        continue;
      }
      if (/execution aborted|timeout/i.test(message)) {
        rpcLog.push({ chain, host: state.name, method, status: 'ERROR', readAtPt: at, note: `node timeout: ${message.slice(0, 120)}` });
        state.cooldownUntil = Date.now() + 1500;
        hostCursor[chain] += 1;
        continue;
      }
      rpcLog.push({ chain, host: state.name, method, status: 'ERROR', readAtPt: at, note: message.slice(0, 140) });
      throw new Error(`${method} reverted or refused: ${message}`);
    }
    if (!response.ok || parsed === null) {
      rpcLog.push({ chain, host: state.name, method, status: 'ERROR', readAtPt: at, note: `HTTP ${response.status}` });
      state.cooldownUntil = Date.now() + 2000;
      hostCursor[chain] += 1;
      continue;
    }
    rpcLog.push({ chain, host: state.name, method, status: 'OK', readAtPt: at });
    return { result: parsed.result ?? null, host: state.name, readAtPt: at };
  }
  throw new Error(`RPC ${chain} ${method} FAILED on every configured host; every host hit a limit or transport error`);
}

interface ReadOk {
  ok: true;
  value: unknown;
  host: string;
  readAtPt: string;
  block: number;
}

interface ReadFail {
  ok: false;
  error: string;
  readAtPt: string;
  block: number;
}

type ReadResult = ReadOk | ReadFail;

const ZERO = 0n;

async function getCode(chain: EvmChain, address: string, block: number): Promise<ReadResult> {
  try {
    const r = await rpc(chain, 'eth_getCode', [address, `0x${block.toString(16)}`]);
    const code = String(r.result);
    if (!/^0x[0-9a-fA-F]*$/.test(code)) throw new Error('eth_getCode returned a non-hex answer');
    return { ok: true, value: (code.length - 2) / 2, host: r.host, readAtPt: r.readAtPt, block };
  } catch (err) {
    // strict: the code read failure is returned as a FAILED evidence row with its reason
    return { ok: false, error: msg(err), readAtPt: pt(new Date()), block };
  }
}

async function ethCall(
  chain: EvmChain,
  to: string,
  abi: Abi,
  fn: string,
  args: readonly unknown[],
  block: number,
): Promise<ReadResult> {
  try {
    const data = encodeFunctionData({ abi, functionName: fn, args });
    const r = await rpc(chain, 'eth_call', [{ to, data }, `0x${block.toString(16)}`]);
    const raw = String(r.result);
    const value = decodeFunctionResult({ abi, functionName: fn, data: raw as `0x${string}` });
    return { ok: true, value, host: r.host, readAtPt: r.readAtPt, block };
  } catch (err) {
    // strict: the read failure is returned as FAILED with the node's reason, never zero
    return { ok: false, error: msg(err), readAtPt: pt(new Date()), block };
  }
}

const ERC20_ABI = parseAbi([
  'function balanceOf(address) view returns (uint256)',
  'function decimals() view returns (uint8)',
  'function symbol() view returns (string)',
]);
const AAVE_ABI = parseAbi([
  'function FLASHLOAN_PREMIUM_TOTAL() view returns (uint128)',
  'function getReserveData(address asset) view returns (uint256 configuration, uint128 liquidityIndex, uint128 currentLiquidityRate, uint128 variableBorrowIndex, uint128 currentVariableBorrowRate, uint128 currentStableBorrowRate, uint40 lastUpdateTimestamp, uint16 id, address aTokenAddress, address stableDebtTokenAddress, address variableDebtTokenAddress, address interestRateStrategyAddress, uint128 accruedToTreasury, uint128 unbacked, uint128 isolationModeTotalDebt)',
]);
const BALANCER_V2_ABI = parseAbi(['function getProtocolFeesCollector() view returns (address)']);
const BALANCER_COLLECTOR_ABI = parseAbi(['function getFlashLoanFeePercentage() view returns (uint256)']);
const DssFlash_ABI = parseAbi([
  'function maxFlashLoan(address token) view returns (uint256)',
  'function flashFee(address token, uint256 amount) view returns (uint256)',
]);
const POOL_FEE_ABI = parseAbi(['function fee() view returns (uint24)']);
const FACTORY_ABI = parseAbi([
  'function getPool(address tokenA, address tokenB, uint24 fee) view returns (address)',
  'function getPair(address tokenA, address tokenB) view returns (address)',
  'function poolByPair(address tokenA, address tokenB) view returns (address)',
]);
const SLIPSTREAM_FACTORY_ABI = parseAbi([
  'function getPool(address tokenA, address tokenB, int24 tickSpacing) view returns (address)',
  'function getPair(address tokenA, address tokenB) view returns (address)',
]);
const ORACLE_ABI = parseAbi(['function getAssetPrice(address asset) view returns (uint256)']);
const QUOTER_V2_ABI = parseAbi([
  'function quoteExactInputSingle((address tokenIn,address tokenOut,uint256 amountIn,uint24 fee,uint160 sqrtPriceLimitX96) params) returns (uint256 amountOut,uint160 sqrtPriceX96After,uint32 initializedTicksCrossed,uint256 gasEstimate)',
  'function quoteExactOutputSingle((address tokenIn,address tokenOut,uint256 amountOut,uint24 fee,uint160 sqrtPriceLimitX96) params) returns (uint256 amountIn,uint160 sqrtPriceX96After,uint32 initializedTicksCrossed,uint256 gasEstimate)',
]);
const SLIPSTREAM_ABI = parseAbi([
  'function quoteExactInputSingle((address tokenIn,address tokenOut,uint256 amountIn,int24 tickSpacing,uint160 sqrtPriceLimitX96) params) returns (uint256 amountOut,uint160 sqrtPriceX96After,uint32 initializedTicksCrossed,uint256 gasEstimate)',
  'function quoteExactOutputSingle((address tokenIn,address tokenOut,uint256 amountOut,int24 tickSpacing,uint160 sqrtPriceLimitX96) params) returns (uint256 amountIn,uint160 sqrtPriceX96After,uint32 initializedTicksCrossed,uint256 gasEstimate)',
]);

const TOKENS: Record<EvmChain, { weth: string; usdc: string }> = {
  ethereum: { weth: '0xC02aaA39b223FE8D0A0e5C4F27eAD9083C756Cc2', usdc: '0xA0b86991c6218b36c1d19D4a2e9Eb0cE3606eB48' },
  base: { weth: '0x4200000000000000000000000000000000000006', usdc: '0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913' },
  arbitrum: { weth: '0x82aF49447D8a07e3bd95BD0d56f35241523fBab1', usdc: '0xaf88d065e77c8cC2239327C5EDb3A432268e5831' },
};
const DAI_ETH = '0x6B175474E89094C44Da98b954EedeAC495271d0F';
const ORACLES: Record<EvmChain, string> = {
  ethereum: '0x54586bE62E3c3580375aE3723C145253060Ca0C2',
  base: '0x2Cc0Fc26eD4563A5ce5e8bdcfe1A2878676Ae156',
  arbitrum: '0xb56c2F0B653B2e0b10C9b928C8580Ac5Df02C7C7',
};
const AAVE_POOLS: Record<EvmChain, string> = {
  ethereum: '0x87870Bca3F3fD6335C3F4ce8392D69350B4fA4E2',
  base: '0xA238Dd80C259a72e81d7e4664a9801593F98d1c5',
  arbitrum: '0x794a61358D6845594F94dc1DB02A252b5b4814aD',
};
const BALANCER_V2 = '0xBA12222222228d8Ba445958a75a0704d566BF2C8';
const DAI_DECIMALS = 18;

function asBig(value: unknown): bigint {
  if (typeof value === 'bigint') return value;
  if (typeof value === 'number' || typeof value === 'string') return BigInt(value);
  if (Array.isArray(value) && value.length > 0) {
    const first = value[0];
    if (typeof first === 'bigint') return first;
  }
  throw new Error(`cannot read ${JSON.stringify(value)} as a bigint`);
}

function formatUnits(raw: bigint, decimals: number): string {
  const negative = raw < 0n;
  const abs = negative ? -raw : raw;
  const base = 10n ** BigInt(decimals);
  const whole = abs / base;
  const frac = (abs % base).toString().padStart(decimals, '0').replace(/0+$/, '');
  const body = frac === '' ? whole.toString() : `${whole.toString()}.${frac}`;
  return negative ? `-${body}` : body;
}

// ---------------------------------------------------------------------------
// Inputs from the m347 canon.
// ---------------------------------------------------------------------------
interface CanonFee {
  kind: string;
  bps: number | null;
  formula?: string;
  canonClaim: string;
  canonText: string;
  docUrl: string;
  docReadAtPt: string;
  supportingClaims?: string[];
  liveReads?: { chain?: string; method: string; raw: string | null; unit: string; bps?: number; readAtPt: string; error?: string }[];
}

interface CanonLender {
  providerId: number;
  name: string;
  entry: string;
  callback: string;
  fee: CanonFee;
  canFundOneTx: boolean;
  canFundNote: string;
  evidence?: Record<string, { address?: string; codeBytes?: number }>;
  chainsUnknown?: Record<string, string>;
}

interface CanonData {
  lenders: CanonLender[];
}

const CANON = JSON.parse(readFileSync(CANON_PATH, 'utf8')) as CanonData;

const failures: {
  chain: string;
  subject: string;
  reason: string;
  fix: string;
  readAtPt: string;
}[] = [];

function fail(chain: string, subject: string, reason: string, fix: string, readAtPt: string): void {
  failures.push({ chain, subject, reason, fix, readAtPt });
}

// Candidate addresses that the canon marks UNKNOWN (read to report code bytes,
// but the status stays UNKNOWN until the owner confirms them).
const UNKNOWN_CANDIDATES: Record<string, Record<number, { address: string; note: string }>> = {
  arbitrum: {
    3: { address: '0x6c247b1F6182318877311737BaC0844bAa518F5e', note: 'Morpho Blue candidate from the live Arbitrum RouteExecutor constructor input; unconfirmed' },
    14: { address: '0x360E68faCcca8cA495c1B759Fd9EEe466db9FB32', note: 'Uniswap V4 PoolManager candidate; unconfirmed, provider 14 disabled on Arbitrum' },
    16: { address: '0x7fCDC35463E3770c2fB992716Cd070B63540b947', note: 'PancakeSwap V3 WETH/USDC pool exists; provider 16 is disabled on Arbitrum, so UNKNOWN as a lender' },
  },
};

// ---------------------------------------------------------------------------
// Chain metadata.
// ---------------------------------------------------------------------------
interface ChainRow {
  id: ChainKey;
  name: string;
  family: 'evm' | 'solana';
  chainId: number | null;
  block?: number;
  blockHash?: string;
  baseFeeWei?: string;
  baseFeeGwei?: number;
  slot?: number;
  genesisHash?: string;
  host: string;
  url: string;
  paceMs: number;
  readAtPt: string;
  wethUsd?: number;
  usdcUsd?: number;
  solUsd?: number;
  oracle?: { address: string; method: string; readAtPt: string; host: string; block: number; wethPrice8: string; usdcPrice8: string };
  priorityFee?: { status: 'OK' | 'FAILED'; wei?: string; gwei?: number; lamportsPerCu?: number; cuLimit?: number; lamports?: number; method: string; readAtPt: string; host: string; error?: string };
  baseFeeNote?: string;
}

const CHAIN_READ_AT: Record<EvmChain, { host: string; url: string; paceMs: number }> = {
  ethereum: { host: 'eth.drpc.org', url: 'https://eth.drpc.org', paceMs: 500 },
  base: { host: 'base.drpc.org', url: 'https://base.drpc.org', paceMs: 500 },
  arbitrum: { host: 'arb1.arbitrum.io', url: 'https://arb1.arbitrum.io/rpc', paceMs: 2000 },
};

const PINS: Record<EvmChain, { block: number; blockHash: string; baseFeeWei: string; readAtPt: string; wethUsd: number; usdcUsd: number; priorityWei: string; priorityReadAtPt: string }> = {
  ethereum: { block: 0, blockHash: '', baseFeeWei: '0', readAtPt: '', wethUsd: 0, usdcUsd: 0, priorityWei: '0', priorityReadAtPt: '' },
  base: { block: 0, blockHash: '', baseFeeWei: '0', readAtPt: '', wethUsd: 0, usdcUsd: 0, priorityWei: '0', priorityReadAtPt: '' },
  arbitrum: { block: 0, blockHash: '', baseFeeWei: '0', readAtPt: '', wethUsd: 0, usdcUsd: 0, priorityWei: '0', priorityReadAtPt: '' },
};

const chains: ChainRow[] = [];

async function readChainMeta(chain: EvmChain): Promise<void> {
  const first = await rpc(chain, 'eth_blockNumber', []);
  const block = Number(BigInt(String(first.result)));
  PINS[chain].block = block;
  PINS[chain].readAtPt = first.readAtPt;
  const blockRes = await rpc(chain, 'eth_getBlockByNumber', [`0x${block.toString(16)}`, false]);
  const header = blockRes.result as { hash?: string; baseFeePerGas?: string } | null;
  if (header === null || typeof header.hash !== 'string' || typeof header.baseFeePerGas !== 'string') {
    throw new Error(`${chain}: eth_getBlockByNumber returned no hash or baseFeePerGas`);
  }
  PINS[chain].blockHash = header.hash;
  PINS[chain].baseFeeWei = BigInt(header.baseFeePerGas).toString();
  const wethUsdRes = await ethCall(chain, ORACLES[chain], ORACLE_ABI, 'getAssetPrice', [TOKENS[chain].weth], block);
  const usdcUsdRes = await ethCall(chain, ORACLES[chain], ORACLE_ABI, 'getAssetPrice', [TOKENS[chain].usdc], block);
  if (!wethUsdRes.ok || !usdcUsdRes.ok) {
    throw new Error(`${chain}: oracle getAssetPrice FAILED: ${!wethUsdRes.ok ? wethUsdRes.error : ''} ${!usdcUsdRes.ok ? usdcUsdRes.error : ''}`);
  }
  const wethPrice8 = asBig(wethUsdRes.value).toString();
  const usdcPrice8 = asBig(usdcUsdRes.value).toString();
  PINS[chain].wethUsd = Number(wethPrice8) / 1e8;
  PINS[chain].usdcUsd = Number(usdcPrice8) / 1e8;
  let priorityFee: ChainRow['priorityFee'];
  try {
    const p = await rpc(chain, 'eth_maxPriorityFeePerGas', []);
    const wei = BigInt(String(p.result)).toString();
    PINS[chain].priorityWei = wei;
    PINS[chain].priorityReadAtPt = p.readAtPt;
    priorityFee = { status: 'OK', wei, gwei: Number(wei) / 1e9, method: 'eth_maxPriorityFeePerGas', readAtPt: p.readAtPt, host: p.host };
  } catch (err) {
    // strict: the priority-fee read failure is recorded as FAILED so the net is never guessed
    priorityFee = { status: 'FAILED', method: 'eth_maxPriorityFeePerGas', readAtPt: pt(new Date()), host: CHAIN_READ_AT[chain].host, error: msg(err) };
    fail(chain, 'priorityFee', msg(err), 'Re-read eth_maxPriorityFeePerGas from the next host; no net is reported while it is missing', pt(new Date()));
  }
  chains.push({
    id: chain,
    name: chain === 'ethereum' ? 'Ethereum mainnet' : chain === 'base' ? 'Base' : 'Arbitrum One',
    family: 'evm',
    chainId: chain === 'ethereum' ? 1 : chain === 'base' ? 8453 : 42161,
    block,
    blockHash: PINS[chain].blockHash,
    baseFeeWei: PINS[chain].baseFeeWei,
    baseFeeGwei: Number(PINS[chain].baseFeeWei) / 1e9,
    host: CHAIN_READ_AT[chain].host,
    url: CHAIN_READ_AT[chain].url,
    paceMs: CHAIN_READ_AT[chain].paceMs,
    readAtPt: PINS[chain].readAtPt,
    wethUsd: PINS[chain].wethUsd,
    usdcUsd: PINS[chain].usdcUsd,
    oracle: { address: ORACLES[chain], method: 'getAssetPrice(WETH) and getAssetPrice(USDC)', readAtPt: wethUsdRes.readAtPt, host: wethUsdRes.host, block, wethPrice8, usdcPrice8 },
    priorityFee,
  });
}

// ---------------------------------------------------------------------------
// Lenders.
// ---------------------------------------------------------------------------
interface CapRead {
  symbol: string;
  contract: string;
  method: string;
  raw: string;
  decimals: number;
  formatted: string;
  readAtPt: string;
  host: string;
  block: number;
  status: 'OK' | 'FAILED';
  error?: string;
}

interface LenderChainRow {
  status: 'LIVE' | 'UNKNOWN' | 'FAILED';
  address: string | null;
  codeBytes: number | null;
  readAtPt: string;
  host: string | null;
  block: number | null;
  reason?: string;
  fee: {
    status: 'LIVE' | 'CITED' | 'UNKNOWN' | 'FAILED' | 'NOT_A_LENDER';
    bps: number | null;
    text: string;
    method?: string;
    raw?: string;
    readAtPt?: string;
    host?: string;
    block?: number;
    canonClaim: string;
    docUrl: string;
    docReadAtPt: string;
    error?: string;
  };
  cap: {
    status: 'OK' | 'FAILED' | 'NOT_A_LENDER' | 'NOT_READ';
    reads: CapRead[];
    note: string;
  };
}

interface LenderRow {
  providerId: number;
  name: string;
  entry: string;
  callback: string;
  canonClaim: string;
  canonText: string;
  docUrl: string;
  docReadAtPt: string;
  canFundOneTx: boolean;
  canFundNote: string;
  chains: Record<ChainKey, LenderChainRow>;
}

const lenders: LenderRow[] = [];

async function readBalance(chain: EvmChain, token: string, holder: string, symbol: string, decimals: number, block: number): Promise<CapRead> {
  const r = await ethCall(chain, token, ERC20_ABI, 'balanceOf', [holder], block);
  if (!r.ok) {
    return { symbol, contract: holder, method: `balanceOf(${symbol}) on ${holder}`, raw: '', decimals, formatted: '', readAtPt: r.readAtPt, host: CHAIN_READ_AT[chain].host, block, status: 'FAILED', error: r.error };
  }
  const raw = asBig(r.value);
  return { symbol, contract: holder, method: `IERC20(${symbol}).balanceOf(${holder})`, raw: raw.toString(), decimals, formatted: formatUnits(raw, decimals), readAtPt: r.readAtPt, host: r.host, block, status: 'OK' };
}

function citedText(l: CanonLender): string {
  return `${l.fee.formula ?? l.fee.canonText} (${l.fee.canonClaim}, read ${l.fee.docReadAtPt})`;
}

interface BalancerFeeRead {
  ok: boolean;
  bps: number | null;
  raw: string | null;
  collector: string | null;
  method: string;
  host: string | null;
  readAtPt: string;
  error?: string;
}

async function readBalancerFee(chain: EvmChain, block: number): Promise<BalancerFeeRead> {
  const method = 'getProtocolFeesCollector(); collector.getFlashLoanFeePercentage()';
  const c = await ethCall(chain, BALANCER_V2, BALANCER_V2_ABI, 'getProtocolFeesCollector', [], block);
  if (!c.ok) {
    return { ok: false, bps: null, raw: null, collector: null, method, host: null, readAtPt: c.readAtPt, error: `getProtocolFeesCollector FAILED: ${c.error}` };
  }
  const collector = String(c.value);
  if (!/^0x[0-9a-fA-F]{40}$/.test(collector) || /^0x0{40}$/.test(collector)) {
    return { ok: false, bps: null, raw: null, collector: null, method, host: c.host, readAtPt: c.readAtPt, error: `getProtocolFeesCollector returned ${collector}` };
  }
  const f = await ethCall(chain, collector, BALANCER_COLLECTOR_ABI, 'getFlashLoanFeePercentage', [], block);
  if (!f.ok) {
    return { ok: false, bps: null, raw: null, collector, method, host: null, readAtPt: f.readAtPt, error: `collector.getFlashLoanFeePercentage FAILED: ${f.error}` };
  }
  const raw = asBig(f.value);
  return { ok: true, bps: Number((raw * 10_000n) / 10n ** 18n), raw: raw.toString(), collector, method, host: f.host, readAtPt: f.readAtPt };
}

async function readLenderChain(l: CanonLender, chain: ChainKey, block: number): Promise<LenderChainRow> {
  const baseFee = {
    canonClaim: l.fee.canonClaim,
    docUrl: l.fee.docUrl,
    docReadAtPt: l.fee.docReadAtPt,
  };
  const notLender = !l.canFundOneTx;
  if (chain === 'solana') {
    return {
      status: 'UNKNOWN',
      address: null,
      codeBytes: null,
      readAtPt: STARTED_PT,
      host: null,
      block: null,
      reason: 'No Solana flash lender is integrated in the repo; Aave is not deployed on Solana',
      fee: { status: 'UNKNOWN', bps: null, text: 'No Solana flash lender exists in the repo; no fee to read', ...baseFee },
      cap: { status: 'NOT_READ', reads: [], note: 'No Solana flash lender exists in the repo' },
    };
  }
  const known = l.evidence?.[chain]?.address ?? null;
  const candidate = UNKNOWN_CANDIDATES[chain]?.[l.providerId];
  const address = known ?? candidate?.address ?? null;
  if (address === null) {
    return {
      status: 'UNKNOWN',
      address: null,
      codeBytes: null,
      readAtPt: pt(new Date()),
      host: null,
      block,
      reason: `No verified ${chain} address for this lender in data/canon/arbitrage.json; not assumed on-chain`,
      fee: {
        status: notLender ? 'NOT_A_LENDER' : 'UNKNOWN',
        bps: null,
        text: notLender ? citedText(l) : `${citedText(l)}; no live read because the lender is not confirmed on ${chain}`,
        ...baseFee,
      },
      cap: { status: 'NOT_READ', reads: [], note: `Not read: lender is not confirmed on ${chain}` },
    };
  }
  const code = await getCode(chain, address, block);
  if (!code.ok) {
    fail(chain, `lender ${l.providerId} ${l.name}`, `eth_getCode FAILED: ${code.error}`, 'Re-read eth_getCode from the next measured host at the same pinned block', code.readAtPt);
    return {
      status: 'FAILED',
      address,
      codeBytes: null,
      readAtPt: code.readAtPt,
      host: null,
      block,
      reason: `eth_getCode FAILED: ${code.error}`,
      fee: { status: 'FAILED', bps: null, text: citedText(l), error: code.error, ...baseFee },
      cap: { status: 'FAILED', reads: [], note: 'Code read FAILED; cap not read' },
    };
  }
  const codeBytes = Number(code.value);
  if (codeBytes === 0) {
    if (candidate !== undefined) {
      return {
        status: 'UNKNOWN',
        address,
        codeBytes: 0,
        readAtPt: code.readAtPt,
        host: code.host,
        block,
        reason: `${candidate.note}; address ${address} returned 0 code bytes at block ${block}, so it is not a contract on ${chain}`,
        fee: { status: notLender ? 'NOT_A_LENDER' : 'UNKNOWN', bps: null, text: citedText(l), ...baseFee },
        cap: { status: 'NOT_READ', reads: [], note: 'No code at the candidate address' },
      };
    }
    return {
      status: 'UNKNOWN',
      address,
      codeBytes: 0,
      readAtPt: code.readAtPt,
      host: code.host,
      block,
      reason: `Address ${address} returned 0 code bytes at block ${block}; the lender is not deployed on ${chain}`,
      fee: { status: notLender ? 'NOT_A_LENDER' : 'UNKNOWN', bps: null, text: citedText(l), ...baseFee },
      cap: { status: 'NOT_READ', reads: [], note: 'No code at the lender address on this chain' },
    };
  }
  if (known === null && candidate !== undefined) {
    return {
      status: 'UNKNOWN',
      address,
      codeBytes,
      readAtPt: code.readAtPt,
      host: code.host,
      block,
      reason: `${candidate.note}; code exists (${codeBytes} B) but the lender is UNKNOWN until confirmed (provider disabled on ${chain})`,
      fee: { status: notLender ? 'NOT_A_LENDER' : 'UNKNOWN', bps: null, text: citedText(l), ...baseFee },
      cap: { status: 'NOT_READ', reads: [], note: 'Candidate contract only; cap not read while status is UNKNOWN' },
    };
  }

  // Live lender. Read fee and caps.
  const row: LenderChainRow = {
    status: 'LIVE',
    address,
    codeBytes,
    readAtPt: code.readAtPt,
    host: code.host,
    block,
    fee: { status: 'UNKNOWN', bps: null, text: citedText(l), ...baseFee },
    cap: { status: 'NOT_READ', reads: [], note: '' },
  };
  const id = l.providerId;
  const fee = row.fee;
  if (notLender) {
    fee.status = 'NOT_A_LENDER';
    row.cap = { status: 'NOT_A_LENDER', reads: [], note: l.canFundNote };
    return row;
  }
  if (id === 1 || id === 7 || id === 12) {
    const pool = id === 7 ? address : AAVE_POOLS[chain];
    const premium = await ethCall(chain, pool, AAVE_ABI, 'FLASHLOAN_PREMIUM_TOTAL', [], block);
    if (premium.ok) {
      const raw = asBig(premium.value);
      fee.status = 'LIVE';
      fee.bps = Number(raw);
      fee.method = 'FLASHLOAN_PREMIUM_TOTAL()';
      fee.raw = raw.toString();
      fee.readAtPt = premium.readAtPt;
      fee.host = premium.host;
      fee.block = block;
      fee.text = `${citedText(l)}; live read ${raw.toString()} bps at block ${block}`;
    } else {
      fee.status = 'FAILED';
      fee.error = premium.error;
      fee.text = `${citedText(l)}; live FLASHLOAN_PREMIUM_TOTAL FAILED: ${premium.error}`;
      fail(chain, `lender ${id} fee`, `FLASHLOAN_PREMIUM_TOTAL FAILED: ${premium.error}`, 'Re-read from the next measured host at the same pinned block', premium.readAtPt);
    }
    // cap: aToken balance for WETH and USDC
    const reads: CapRead[] = [];
    for (const [symbol, token, decimals] of [['WETH', TOKENS[chain].weth, 18], ['USDC', TOKENS[chain].usdc, 6]] as const) {
      const reserve = await ethCall(chain, pool, AAVE_ABI, 'getReserveData', [token], block);
      if (!reserve.ok) {
        reads.push({ symbol, contract: pool, method: `getReserveData(${symbol}).aTokenAddress`, raw: '', decimals, formatted: '', readAtPt: reserve.readAtPt, host: CHAIN_READ_AT[chain].host, block, status: 'FAILED', error: reserve.error });
        fail(chain, `lender ${id} cap ${symbol}`, `getReserveData FAILED: ${reserve.error}`, 'Re-read getReserveData from the next measured host', reserve.readAtPt);
        continue;
      }
      const tuple = reserve.value as readonly unknown[];
      const aToken = String(tuple[8]);
      const bal = await readBalance(chain, token, aToken, symbol, decimals, block);
      bal.contract = aToken;
      bal.method = `IERC20(${symbol}).balanceOf(aToken ${aToken}) from getReserveData(${symbol})`;
      if (bal.status === 'FAILED') fail(chain, `lender ${id} cap ${symbol}`, bal.error ?? 'balanceOf FAILED', 'Re-read the aToken balance from the next measured host', bal.readAtPt);
      reads.push(bal);
    }
    const capOk = reads.every((r) => r.status === 'OK');
    row.cap = { status: capOk ? 'OK' : 'FAILED', reads, note: 'Available liquidity = aToken balance of WETH and USDC at the pinned block' };
    return row;
  }
  if (id === 2) {
    const f = await readBalancerFee(chain, block);
    if (f.ok && f.raw !== null) {
      fee.status = 'LIVE';
      fee.bps = f.bps;
      fee.method = f.method;
      fee.raw = f.raw;
      fee.readAtPt = f.readAtPt;
      fee.host = f.host ?? undefined;
      fee.block = block;
      fee.text = `${citedText(l)}; live read ${f.raw} wad = ${f.bps} bps via collector ${f.collector} at block ${block}`;
    } else {
      fee.status = 'FAILED';
      fee.error = f.error;
      fee.text = `${citedText(l)}; live collector getFlashLoanFeePercentage FAILED: ${f.error}`;
      fail(chain, 'lender 2 fee', `collector getFlashLoanFeePercentage FAILED: ${f.error}`, 'Re-read getProtocolFeesCollector() then collector.getFlashLoanFeePercentage() from the next measured host', f.readAtPt);
    }
  } else if (id === 4 || id === 16) {
    const f = await ethCall(chain, address, POOL_FEE_ABI, 'fee', [], block);
    if (f.ok) {
      const raw = asBig(f.value);
      fee.status = 'LIVE';
      fee.bps = Number(raw) / 100;
      fee.method = 'pool.fee()';
      fee.raw = raw.toString();
      fee.readAtPt = f.readAtPt;
      fee.host = f.host;
      fee.block = block;
      fee.text = `${citedText(l)}; live pool.fee() = ${raw.toString()} = ${fee.bps} bps at block ${block}`;
    } else {
      fee.status = 'FAILED';
      fee.error = f.error;
      fee.text = `${citedText(l)}; live pool.fee() FAILED: ${f.error}`;
      fail(chain, `lender ${id} fee`, `pool.fee() FAILED: ${f.error}`, 'Re-read pool.fee() from the next measured host', f.readAtPt);
    }
  } else if (id === 8 || id === 15) {
    fee.status = 'CITED';
    fee.bps = id === 8 ? 30 : 25;
    fee.text = `${citedText(l)}; fixed LP fee read from the cited docs, no live fee view on the pair (flash fee = the LP fee)`;
  } else if (id === 11) {
    const f = await ethCall(chain, address, DssFlash_ABI, 'flashFee', [DAI_ETH, 10n ** 18n], block);
    if (f.ok) {
      const raw = asBig(f.value);
      fee.status = 'LIVE';
      fee.bps = raw === ZERO ? 0 : Number(raw) / 1e14;
      fee.method = 'flashFee(DAI, 1e18)';
      fee.raw = raw.toString();
      fee.readAtPt = f.readAtPt;
      fee.host = f.host;
      fee.block = block;
      fee.text = `${citedText(l)}; live flashFee(DAI, 1e18) = ${raw.toString()} wei = ${fee.bps} bps at block ${block}`;
    } else {
      fee.status = 'FAILED';
      fee.error = f.error;
      fee.text = `${citedText(l)}; live flashFee(DAI, 1e18) FAILED: ${f.error}`;
      fail(chain, 'lender 11 fee', `flashFee FAILED: ${f.error}`, 'Re-read flashFee(DAI, 1e18) from the next measured host', f.readAtPt);
    }
  } else {
    fee.status = 'UNKNOWN';
    fee.bps = null;
    fee.text = `${citedText(l)}; numeric fee UNKNOWN (no fixed number stated by the cited docs; repo audit records 0 bps in the callback)`;
  }

  // caps
  if (id === 11) {
    const m = await ethCall(chain, address, DssFlash_ABI, 'maxFlashLoan', [DAI_ETH], block);
    if (m.ok) {
      const raw = asBig(m.value);
      row.cap = {
        status: 'OK',
        reads: [{ symbol: 'DAI', contract: address, method: 'maxFlashLoan(DAI)', raw: raw.toString(), decimals: DAI_DECIMALS, formatted: formatUnits(raw, DAI_DECIMALS), readAtPt: m.readAtPt, host: m.host, block, status: 'OK' }],
        note: 'ERC-3156 maxFlashLoan(DAI): the cap is DAI only; no WETH or USDC flash loan from DssFlash',
      };
    } else {
      row.cap = { status: 'FAILED', reads: [], note: `maxFlashLoan(DAI) FAILED: ${m.error}` };
      fail(chain, 'lender 11 cap', `maxFlashLoan(DAI) FAILED: ${m.error}`, 'Re-read maxFlashLoan from the next measured host', m.readAtPt);
    }
    return row;
  }
  const reads: CapRead[] = [];
  for (const [symbol, token, decimals] of [['WETH', TOKENS[chain].weth, 18], ['USDC', TOKENS[chain].usdc, 6]] as const) {
    const bal = await readBalance(chain, token, address, symbol, decimals, block);
    if (bal.status === 'FAILED') fail(chain, `lender ${id} cap ${symbol}`, bal.error ?? 'balanceOf FAILED', 'Re-read the token balance from the next measured host', bal.readAtPt);
    reads.push(bal);
  }
  row.cap = {
    status: reads.every((r) => r.status === 'OK') ? 'OK' : 'FAILED',
    reads,
    note: id === 2 || id === 13 || id === 14
      ? 'Contract token balance at the pinned block: an upper bound on what the contract holds, not a per-pool or per-asset flash cap'
      : 'Contract token balance at the pinned block (available to lend, upper bound)',
  };
  return row;
}

async function readLenders(): Promise<void> {
  const sorted = [...CANON.lenders].sort((a, b) => a.providerId - b.providerId);
  for (const l of sorted) {
    const chainsRow = {} as Record<ChainKey, LenderChainRow>;
    for (const chain of ['ethereum', 'base', 'arbitrum'] as const) {
      chainsRow[chain] = await readLenderChain(l, chain, PINS[chain].block);
    }
    chainsRow.solana = await readLenderChain(l, 'solana', 0);
    lenders.push({
      providerId: l.providerId,
      name: l.name,
      entry: l.entry,
      callback: l.callback,
      canonClaim: l.fee.canonClaim,
      canonText: l.fee.canonText,
      docUrl: l.fee.docUrl,
      docReadAtPt: l.fee.docReadAtPt,
      canFundOneTx: l.canFundOneTx,
      canFundNote: l.canFundNote,
      chains: chainsRow,
    });
  }
}

// ---------------------------------------------------------------------------
// Venues.
// ---------------------------------------------------------------------------
type Reach = 'REACHABLE_TODAY' | 'NEEDS_WORK' | 'NO';

interface VenueAddress {
  status: 'READ_ON_CHAIN' | 'UNKNOWN' | 'NONE' | 'NONE_ONCHAIN';
  address: string | null;
  codeBytes: number | null;
  readAtPt: string;
  host: string | null;
  reason?: string;
}

interface SupportingRead {
  role: string;
  address: string;
  codeBytes: number;
  readAtPt: string;
  host: string;
  note?: string;
}

interface VenueRow {
  id: string;
  chain: ChainKey;
  chainId: number | null;
  name: string;
  version: string;
  family: 'evm' | 'solana';
  router: VenueAddress;
  factory: VenueAddress;
  supporting: SupportingRead[];
  feeTiers: string;
  quoteMethod: string;
  liveReach: { status: Reach; text: string };
  whatNeededToReach: string;
  docs: { url: string; readAtPt: string }[];
  block: number | null;
  slot?: number;
  host: string;
  readAtPt: string;
}

interface VenueSpec {
  id: string;
  chain: ChainKey;
  name: string;
  version: string;
  router?: string;
  routerNone?: string;
  factory?: string;
  factoryNone?: string;
  supporting?: { role: string; address: string }[];
  lookup?: { kind: 'getPool-v3' | 'getPool-cl' | 'getPair' | 'poolByPair'; to: string; args: (string | number)[]; role: string; feeTier?: number };
  poolAddress?: string;
  feeTiers: string;
  quoteMethod: string;
  reach: Reach;
  reachText: string;
  needed: string;
  docs?: { url: string; readAtPt: string }[];
}

const LIVE_MAINNET = '0xeD36Fb8eb38804bf3E9685aeEc9190E36BDeC0Fa';
const DEX_DOCS = {
  aerodrome: { url: 'https://aerodrome.finance/security', readAtPt: '2026-12-24 03:21:00 PST' },
  curve: { url: 'https://docs.curve.finance/developer/deployments', readAtPt: '2026-12-24 03:17:00 PST' },
  pancake: { url: 'https://developer.pancakeswap.finance/contracts/v3/addresses', readAtPt: '2026-12-24 03:18:00 PST' },
  camelot: { url: 'https://docs.camelot.exchange/contracts/arbitrum/one-mainnet', readAtPt: '2026-12-24 03:16:00 PST' },
  ramses: { url: 'https://www.ramses.xyz/docs/contract-addresses', readAtPt: '2026-12-24 03:17:00 PST' },
  baseswap: { url: 'https://docs.eco.com/sauce-sdk/reference/protocols/baseswap', readAtPt: '2026-12-24 03:18:00 PST' },
  sushi: { url: 'https://docs.uniswap.org/contracts/v2/reference/smart-contracts/router-02', readAtPt: '2026-12-24 03:18:00 PST' },
  solanaFees: { url: 'https://solana.com/developers/docs/core/fees', readAtPt: '2026-12-24 03:22:00 PST' },
  jupiter: { url: 'https://lite-api.jup.ag/swap/v1/quote', readAtPt: '2026-12-24 03:23:00 PST' },
};

const VENUE_SPECS: VenueSpec[] = [
  // Ethereum mainnet
  {
    id: 'ethereum-uniswap-v3', chain: 'ethereum', name: 'Uniswap V3', version: 'V3 (SwapRouter02, QuoterV2, factory, pools)',
    router: '0x68b3465833fb72A70ecDF485E0e4C7bD8665Fc45', factory: '0x1F98431c8aD98523631AE4a59f267346ea31F984',
    supporting: [{ role: 'QuoterV2', address: '0x61fFE014bA17989E743c5F6cB21bF9697530B21e' }],
    lookup: { kind: 'getPool-v3', to: '0x1F98431c8aD98523631AE4a59f267346ea31F984', args: [TOKENS.ethereum.weth, TOKENS.ethereum.usdc, 500], role: 'WETH/USDC 0.05% pool (factory.getPool(500))' },
    poolAddress: '0x88e6A0c2dDD26FEEb64F039a2c41296FcB3f5640',
    feeTiers: '0.01% (100), 0.05% (500), 0.30% (3000), 1% (10000); live pool.fee() read below',
    quoteMethod: 'QuoterV2 quoteExactInputSingle / quoteExactOutputSingle at the pinned block',
    reach: 'REACHABLE_TODAY', reachText: `Swap leg only: live mainnet FlashLiquidator ${LIVE_MAINNET} answers swapTargetAllowed(SwapRouter02)=true and swaps a V3 packed path inside legacy liquidate(); there is no arbitrage entry point`,
    needed: 'Add an arbitrage entry point; the V3 swap leg through SwapRouter02 can be reused under the existing owner allowlist',
  },
  {
    id: 'ethereum-uniswap-v4', chain: 'ethereum', name: 'Uniswap V4', version: 'V4 (PoolManager singleton, flash accounting)',
    router: '0x000000000004444c5dc75cB358380D2e3dE08A90', factoryNone: 'Uniswap V4 has no factory: the PoolManager singleton holds every pool, keyed by (currency0, currency1, fee, tickSpacing, hooks)',
    supporting: [{ role: 'PositionManager', address: '0xbD216513d74C8cf14cf4747E6AaA6420FF64ee9e' }],
    feeTiers: 'Dynamic: 0% to 100% in 0.0001% steps, set per pool (U04B-1, read 2026-12-23 15:36:25 PST); the WETH/USDC pool key was not read',
    quoteMethod: 'V4 Quoter quoteExactInputSingle with a PoolKey; the repo names no PoolManager swap leg and the V4 Quoter candidate 0x52F0E24D1c21C8A0cB1e5a5dD6198556BF2bB91C read 0 code bytes at the pinned block, so no V4 quote is reported',
    reach: 'NEEDS_WORK', reachText: 'No: swapTargetAllowed(PoolManager)=false on the live FlashLiquidator and the universal V4 leg is not deployed',
    needed: 'Universal FlashLiquidator deploy and owner allowlist for the PoolManager; add a confirmed V4 Quoter and a WETH/USDC PoolKey',
  },
  {
    id: 'ethereum-curve', chain: 'ethereum', name: 'Curve', version: 'Curve StableSwap / CryptoSwap with Router NG',
    router: '0x16C6521Dff6baB339122a0FE25a9116693265353', factory: '0x0c0e5f2fF0ff18a3be9b835635039256dC4B4963',
    supporting: [{ role: 'StableSwap NG factory', address: '0x6A8cbed756804B16E05E741eDaBd5cB544AE21bf' }],
    feeTiers: 'Pool-specific; each pool stores its own fee (not a fixed tier table); the WETH/USDC pool address is not named in the repo, so no pool fee was read',
    quoteMethod: 'Curve Router NG get_dy(route, i, j, dx) or pool get_dy(i, j, dx); no Curve pool was quoted for WETH/USDC',
    reach: 'NEEDS_WORK', reachText: 'No: live contract allows only SwapRouter02, has no Curve leg and has no arbitrage entry point',
    needed: 'New contract with an arbitrage entry point, owner allowlist for the Curve Router, and a confirmed WETH/USDC pool',
    docs: [DEX_DOCS.curve],
  },
  {
    id: 'ethereum-balancer', chain: 'ethereum', name: 'Balancer V2', version: 'Balancer V2 Vault',
    router: BALANCER_V2, factoryNone: 'Balancer V2 has no single factory: pools are deployed by per-type factories and registered in the Vault; the Vault is the only swap entry point',
    feeTiers: 'Per-pool swapFeePercentage (Vault.getPoolTokens / pool.getSwapFeePercentage); the WETH/USDC pool id was not read, so no Balancer quote is reported',
    quoteMethod: 'Vault.queryBatchSwap(swapType, swaps, assets, funds) or pool.querySwap; not quoted here',
    reach: 'NEEDS_WORK', reachText: 'No: the live mainnet FlashLiquidator uses the Vault only as flash lender (provider 2), never as a swap target; swapTargetAllowed(Vault) is not set and no arbitrage entry point exists',
    needed: 'New contract with an arbitrage entry point and owner allowlist for the Vault as swap target; confirm the WETH/USDC pool id',
  },
  {
    id: 'ethereum-pancakeswap-v3', chain: 'ethereum', name: 'PancakeSwap V3', version: 'V3 (SmartRouter, factory, QuoterV2, pools)',
    router: '0x13f4EA83D0bd40E75C8222255bc855a974568Dd4', factory: '0x0BFbCF9fa4f9C56B0F40a671Ad40E0805A091865',
    supporting: [{ role: 'QuoterV2', address: '0xB048Bbc1Ee6b733FFfCFb9e9CeF7375518e25997' }],
    lookup: { kind: 'getPool-v3', to: '0x0BFbCF9fa4f9C56B0F40a671Ad40E0805A091865', args: [TOKENS.ethereum.weth, TOKENS.ethereum.usdc, 500], role: 'WETH/USDC 0.05% pool (factory.getPool(500))' },
    poolAddress: '0x1ac1A8FEaAEa1900C4166dEeed0C11cC10669D36',
    feeTiers: '0.01% (100), 0.05% (500), 0.25% (2500), 1% (10000) (L14-1, read 2026-12-23 15:35:58 PST); live WETH/USDC 0.05% pool.fee() read below',
    quoteMethod: 'PancakeSwap QuoterV2 quoteExactInputSingle / quoteExactOutputSingle at the pinned block',
    reach: 'NEEDS_WORK', reachText: 'No: live FlashLiquidator allows only SwapRouter02 and swaps V3 routes through that router only; no PancakeSwap leg and no arbitrage entry point',
    needed: 'New contract with an arbitrage entry point and owner allowlist for the PancakeSwap SmartRouter',
    docs: [DEX_DOCS.pancake],
  },
  {
    id: 'ethereum-sushiswap', chain: 'ethereum', name: 'SushiSwap', version: 'SushiSwap V2 (constant product)',
    router: '0xd9e1cE17f2641f24aE83637ab66a2cca9C378B9F', factory: '0xC0AEe478e3658e2610c5F7A4A2E1777cE9e4f2Ac',
    lookup: { kind: 'getPair', to: '0xC0AEe478e3658e2610c5F7A4A2E1777cE9e4f2Ac', args: [TOKENS.ethereum.weth, TOKENS.ethereum.usdc], role: 'WETH/USDC pair (factory.getPair)' },
    feeTiers: 'V2 0.30% LP fee (30 bps) on every pair (U05-1, read 2026-12-23 15:35:57 PST)',
    quoteMethod: 'Router getAmountsOut / getAmountsIn on the WETH/USDC pair; not quoted for the top pair because the pair fee and gas estimate come from the V2 path (the two quoted venues are the QuoterV2 venues)',
    reach: 'NEEDS_WORK', reachText: 'No: no SushiSwap leg in the live contract and no arbitrage entry point',
    needed: 'New contract with an arbitrage entry point and owner allowlist for the SushiSwap router',
    docs: [DEX_DOCS.sushi],
  },
  // Base
  {
    id: 'base-aerodrome-slipstream', chain: 'base', name: 'Aerodrome Slipstream', version: 'Slipstream concentrated liquidity (PoolFactory, SwapRouter, QuoterV2)',
    router: '0xBE6D8f0d05cC4be24d5167a3eF062215bE6D18a5', factory: '0x5e7BB104d84c7CB9B682AaC2F3d509f5F406809A',
    supporting: [{ role: 'QuoterV2', address: '0x254cF9E1E6e233aa1AC962CB9B05b2cfeAaE15b0' }],
    lookup: { kind: 'getPool-cl', to: '0x5e7BB104d84c7CB9B682AaC2F3d509f5F406809A', args: [TOKENS.base.weth, TOKENS.base.usdc, 100], role: 'WETH/USDC tickSpacing 100 pool (factory.getPool)' },
    poolAddress: '0xb2cc224c1c9fee385f8ad6a55b4d94e92359dc59',
    feeTiers: 'Keyed by tickSpacing (100 used here); pool.fee() is dynamic and read live below',
    quoteMethod: 'Slipstream Quoter quoteExactInputSingle / quoteExactOutputSingle with tickSpacing 100 at the pinned block',
    reach: 'NEEDS_WORK', reachText: 'No: Base has no live keeper contract (the Base v4 pin is history); the universal contract is not deployed',
    needed: 'Deploy the universal FlashLiquidator on Base and allow the Slipstream SwapRouter',
    docs: [DEX_DOCS.aerodrome],
  },
  {
    id: 'base-uniswap-v3', chain: 'base', name: 'Uniswap V3', version: 'V3 (SwapRouter02, QuoterV2, factory, pools)',
    router: '0x2626664c2603336E57B271c5C0b26F421741e481', factory: '0x33128a8fC17869897dcE68Ed026d694621f6FDfD',
    supporting: [{ role: 'QuoterV2', address: '0x3d4e44Eb1374240CE5F1B871ab261CD16335B76a' }],
    lookup: { kind: 'getPool-v3', to: '0x33128a8fC17869897dcE68Ed026d694621f6FDfD', args: [TOKENS.base.weth, TOKENS.base.usdc, 500], role: 'WETH/USDC 0.05% pool (factory.getPool(500))' },
    poolAddress: '0xd0b53D9277642d899DF5C87A3966A349A798F224',
    feeTiers: '0.01% (100), 0.05% (500), 0.30% (3000), 1% (10000); live pool.fee() read below',
    quoteMethod: 'QuoterV2 quoteExactInputSingle / quoteExactOutputSingle at the pinned block',
    reach: 'NEEDS_WORK', reachText: 'No: Base has no live keeper contract; a new contract must be deployed before any Base leg can run',
    needed: 'Deploy the universal FlashLiquidator on Base and allow SwapRouter02',
  },
  {
    id: 'base-pancakeswap-v3', chain: 'base', name: 'PancakeSwap V3', version: 'V3 (SmartRouter, factory, QuoterV2, pools)',
    router: '0x678Aa4bF4E210cf2166753e054d5b7c31cc7fa86', factory: '0x0BFbCF9fa4f9C56B0F40a671Ad40E0805A091865',
    supporting: [{ role: 'QuoterV2', address: '0xB048Bbc1Ee6b733FFfCFb9e9CeF7375518e25997' }],
    lookup: { kind: 'getPool-v3', to: '0x0BFbCF9fa4f9C56B0F40a671Ad40E0805A091865', args: [TOKENS.base.weth, TOKENS.base.usdc, 500], role: 'WETH/USDC 0.05% pool (factory.getPool(500))' },
    poolAddress: '0xB775272E537cc670C65DC852908aD47015244EaF',
    feeTiers: '0.01% (100), 0.05% (500), 0.25% (2500), 1% (10000) (L14-1); live WETH/USDC 0.05% pool.fee() read below',
    quoteMethod: 'PancakeSwap QuoterV2 quoteExactInputSingle / quoteExactOutputSingle; not quoted for the top pair (the two quoted venues are Uniswap V3 and Slipstream)',
    reach: 'NEEDS_WORK', reachText: 'No: Base has no live keeper contract and no PancakeSwap leg',
    needed: 'Deploy the universal FlashLiquidator on Base and allow the PancakeSwap SmartRouter',
    docs: [DEX_DOCS.pancake],
  },
  {
    id: 'base-baseswap', chain: 'base', name: 'BaseSwap', version: 'BaseSwap V2 (constant product, PancakeRouter fork)',
    router: '0x327Df1E6de05895d2ab08513aaDD9313Fe505d86', factory: '0xFDa619b6d20975be80A10332cD39b9a4b0FAa8BB',
    lookup: { kind: 'getPair', to: '0xFDa619b6d20975be80A10332cD39b9a4b0FAa8BB', args: [TOKENS.base.weth, TOKENS.base.usdc], role: 'WETH/USDC pair (factory.getPair)' },
    feeTiers: 'V2 constant product; a 0.25% trading fee is reported by a third-party dashboard (Dune) and no official docs page with a number was read: numeric fee UNKNOWN, not quoted',
    quoteMethod: 'Router getAmountsOut / getAmountsIn on the WETH/USDC pair; not quoted here',
    reach: 'NEEDS_WORK', reachText: 'No: Base has no live keeper contract and no BaseSwap leg',
    needed: 'Deploy the universal FlashLiquidator on Base and allow the BaseSwap router',
    docs: [DEX_DOCS.baseswap],
  },
  // Arbitrum One
  {
    id: 'arbitrum-uniswap-v3', chain: 'arbitrum', name: 'Uniswap V3', version: 'V3 (SwapRouter02, QuoterV2, factory, pools)',
    router: '0x68b3465833fb72A70ecDF485E0e4C7bD8665Fc45', factory: '0x1F98431c8aD98523631AE4a59f267346ea31F984',
    supporting: [{ role: 'QuoterV2', address: '0x61fFE014bA17989E743c5F6cB21bF9697530B21e' }],
    lookup: { kind: 'getPool-v3', to: '0x1F98431c8aD98523631AE4a59f267346ea31F984', args: [TOKENS.arbitrum.weth, TOKENS.arbitrum.usdc, 500], role: 'WETH/USDC 0.05% pool (factory.getPool(500))' },
    poolAddress: '0xC6962004f452bE9203591991D15f6b388e09E8D0',
    feeTiers: '0.01% (100), 0.05% (500), 0.30% (3000), 1% (10000); live pool.fee() read below',
    quoteMethod: 'QuoterV2 quoteExactInputSingle / quoteExactOutputSingle at the pinned block',
    reach: 'NEEDS_WORK', reachText: 'No: the old RouteExecutor 0x31837899Aa8e17a5EF802A17e86149216545D076 is deployed but is not wired to the keeper send path, is the older 4-argument contract and has no arbitrage entry point; the universal contract is not deployed',
    needed: 'Deploy the universal FlashLiquidator on Arbitrum and allow SwapRouter02',
  },
  {
    id: 'arbitrum-camelot-v2', chain: 'arbitrum', name: 'Camelot V2', version: 'Camelot V2 (constant product, directional fees)',
    router: '0xc873fEcbd354f5A56E00E710B90EF4201db2448d', factory: '0x6EcCab422D763aC031210895C81787E87B43A652',
    lookup: { kind: 'getPair', to: '0x6EcCab422D763aC031210895C81787E87B43A652', args: [TOKENS.arbitrum.weth, TOKENS.arbitrum.usdc], role: 'WETH/USDC pair (factory.getPair)' },
    feeTiers: 'V2 directional fee per pair; numeric fee not read (no fee() read issued): UNKNOWN; not quoted',
    quoteMethod: 'Router getAmountsOut / getAmountsIn on the WETH/USDC pair; not quoted here',
    reach: 'NEEDS_WORK', reachText: 'No: no live contract supports a Camelot leg and the universal contract is not deployed on Arbitrum',
    needed: 'Deploy the universal FlashLiquidator on Arbitrum and allow the Camelot V2 router',
    docs: [DEX_DOCS.camelot],
  },
  {
    id: 'arbitrum-camelot-v3', chain: 'arbitrum', name: 'Camelot V3', version: 'Camelot V3 (Algebra concentrated liquidity, dynamic fees)',
    router: '0x1F721E2E82F6676FCE4eA07A5958cF098D339e18', factory: '0x1a3c9B1d2F0529D97f2afC5136Cc23e58f1FD35B',
    supporting: [{ role: 'Quoter', address: '0x0Fc73040b26E9bC8514fA028D998E73A254Fa76E' }],
    lookup: { kind: 'poolByPair', to: '0x1a3c9B1d2F0529D97f2afC5136Cc23e58f1FD35B', args: [TOKENS.arbitrum.weth, TOKENS.arbitrum.usdc], role: 'WETH/USDC pool (factory.poolByPair)' },
    feeTiers: 'Dynamic fees set by the Algebra fee plugin per pool; no fixed tier and no pool fee read: UNKNOWN; not quoted',
    quoteMethod: 'Camelot V3 Quoter quoteExactInputSingle(tokenIn, tokenOut, amountIn, limitSqrtPrice); not quoted here',
    reach: 'NEEDS_WORK', reachText: 'No: no live contract supports a Camelot V3 leg and the universal contract is not deployed on Arbitrum',
    needed: 'Deploy the universal FlashLiquidator on Arbitrum and allow the Camelot V3 SwapRouter',
    docs: [DEX_DOCS.camelot],
  },
  {
    id: 'arbitrum-ramses', chain: 'arbitrum', name: 'Ramses', version: 'Ramses V2 Classic (Solidly-style stable and volatile pools)',
    router: '0xAAA87963EFeB6f7E0a2711F397663105Acb1805e', factory: '0xAAA20D08e59F6561f242b08513D36266C5A29415',
    lookup: { kind: 'getPair', to: '0xAAA20D08e59F6561f242b08513D36266C5A29415', args: [TOKENS.arbitrum.weth, TOKENS.arbitrum.usdc], role: 'WETH/USDC pair (factory.getPair)' },
    feeTiers: 'V2 stable and volatile pools with pair-specific fees; numeric fee not read: UNKNOWN; not quoted',
    quoteMethod: 'Router getAmountsOut / getAmountsIn on the WETH/USDC pair; not quoted here',
    reach: 'NEEDS_WORK', reachText: 'No: no live contract supports a Ramses leg and the universal contract is not deployed on Arbitrum',
    needed: 'Deploy the universal FlashLiquidator on Arbitrum and allow the Ramses router',
    docs: [DEX_DOCS.ramses],
  },
  {
    id: 'arbitrum-curve', chain: 'arbitrum', name: 'Curve', version: 'Curve StableSwap / CryptoSwap with Router NG',
    router: '0x2191718CD32d02B8E60BAdFFeA33E4B5DD9A0A0D', factory: '0xbC0797015fcFc47d9C1856639CaE50D0e69FbEE8',
    supporting: [{ role: 'StableSwap NG factory', address: '0x9AF14D26075f142eb3F292D5065EB3faa646167b' }],
    feeTiers: 'Pool-specific; the WETH/USDC pool address is not named in the repo, so no pool fee was read',
    quoteMethod: 'Curve Router NG get_dy(route, i, j, dx) or pool get_dy(i, j, dx); not quoted here',
    reach: 'NEEDS_WORK', reachText: 'No: no live contract supports a Curve leg and the universal contract is not deployed on Arbitrum',
    needed: 'Deploy the universal FlashLiquidator on Arbitrum, allow the Curve Router and confirm a WETH/USDC pool',
    docs: [DEX_DOCS.curve],
  },
  {
    id: 'arbitrum-balancer', chain: 'arbitrum', name: 'Balancer V2', version: 'Balancer V2 Vault',
    router: BALANCER_V2, factoryNone: 'Balancer V2 has no single factory: pools are registered in the Vault, which is the only swap entry point',
    feeTiers: 'Per-pool swapFeePercentage; the WETH/USDC pool id was not read, so no Balancer quote is reported',
    quoteMethod: 'Vault.queryBatchSwap(swapType, swaps, assets, funds); not quoted here',
    reach: 'NEEDS_WORK', reachText: 'No: the universal contract is not deployed and no swap leg through the Vault exists today',
    needed: 'Deploy the universal FlashLiquidator on Arbitrum and allow the Vault as swap target; confirm the WETH/USDC pool id',
  },
  // Solana
  {
    id: 'solana-raydium', chain: 'solana', name: 'Raydium', version: 'Raydium AMM V4 (Solana)',
    routerNone: 'Solana has no router contract; Jupiter routes the swap off-chain and the route names the Raydium AMM account',
    factoryNone: 'Solana has no factory contract; pools are program accounts',
    feeTiers: 'Pool-specific AMM fee embedded in the Jupiter quote; Jupiter Swap V1 does not report it (UNKNOWN)',
    quoteMethod: 'Jupiter Swap V1 GET /swap/v1/quote with dexes=Raydium; routePlan label Raydium',
    reach: 'NO', reachText: 'No: no Solana program, no Solana flash lender, no live contract and no send path; Aave is not deployed on Solana',
    needed: 'Write and deploy a Solana program and source a Solana flash lender',
    docs: [DEX_DOCS.jupiter, DEX_DOCS.solanaFees],
  },
  {
    id: 'solana-orca-whirlpool', chain: 'solana', name: 'Orca Whirlpool', version: 'Orca Whirlpool (Solana)',
    routerNone: 'Solana has no router contract; Jupiter routes the swap off-chain and the route names the Whirlpool pool account',
    factoryNone: 'Solana has no factory contract; pools are program accounts',
    feeTiers: 'Pool-specific Whirlpool fee embedded in the Jupiter quote; Jupiter Swap V1 does not report it (UNKNOWN)',
    quoteMethod: 'Jupiter Swap V1 GET /swap/v1/quote with dexes=Whirlpool; routePlan label Whirlpool',
    reach: 'NO', reachText: 'No: no Solana program, no Solana flash lender and no live contract',
    needed: 'Write and deploy a Solana program and source a Solana flash lender',
    docs: [DEX_DOCS.jupiter, DEX_DOCS.solanaFees],
  },
  {
    id: 'solana-meteora', chain: 'solana', name: 'Meteora', version: 'Meteora DLMM (Solana)',
    routerNone: 'Solana has no router contract; Jupiter routes the swap off-chain and the route names the Meteora DLMM pool account',
    factoryNone: 'Solana has no factory contract; pools are program accounts',
    feeTiers: 'Pool-specific DLMM fee embedded in the Jupiter quote; Jupiter Swap V1 does not report it (UNKNOWN)',
    quoteMethod: 'Jupiter Swap V1 GET /swap/v1/quote with dexes=Meteora DLMM; routePlan label Meteora DLMM',
    reach: 'NO', reachText: 'No: no Solana program, no Solana flash lender and no live contract',
    needed: 'Write and deploy a Solana program and source a Solana flash lender',
    docs: [DEX_DOCS.jupiter, DEX_DOCS.solanaFees],
  },
  {
    id: 'solana-phoenix', chain: 'solana', name: 'Phoenix', version: 'Phoenix (Solana)',
    routerNone: 'Solana has no router contract; Jupiter routes the swap off-chain and a route would name the Phoenix market',
    factoryNone: 'Solana has no factory contract; markets are accounts',
    feeTiers: 'UNKNOWN: Jupiter Swap V1 with dexes=Phoenix returned HTTP 400 NO_ROUTES_FOUND at 1 SOL and the label may differ',
    quoteMethod: 'Jupiter Swap V1 GET /swap/v1/quote with dexes=Phoenix; no route found (FAILED quote, recorded below)',
    reach: 'NO', reachText: 'No: no route through Phoenix was found and there is no Solana program, flash lender or live contract',
    needed: 'Confirm the Jupiter venue key for Phoenix, then write and deploy a Solana program and source a flash lender',
    docs: [DEX_DOCS.jupiter],
  },
];

const venues: VenueRow[] = [];
const POOL_LOOKUPS: Record<string, string> = {};

async function readVenue(spec: VenueSpec): Promise<void> {
  const isEvm = spec.chain !== 'solana';
  const chain = spec.chain === 'solana' ? null : spec.chain;
  const block = chain === null ? null : PINS[chain].block;
  const host = chain === null ? 'api.mainnet.solana.com' : CHAIN_READ_AT[chain].host;
  const readAt = chain === null ? STARTED_PT : PINS[chain].readAtPt;
  const supporting: SupportingRead[] = [];
  if (!isEvm || chain === null || block === null) {
    // Solana: no router/factory contract addresses on chain.
    venues.push({
      id: spec.id, chain: 'solana', chainId: null, name: spec.name, version: spec.version, family: 'solana',
      router: { status: 'NONE_ONCHAIN', address: null, codeBytes: null, readAtPt: readAt, host, reason: spec.routerNone },
      factory: { status: 'NONE_ONCHAIN', address: null, codeBytes: null, readAtPt: readAt, host, reason: spec.factoryNone },
      supporting: [], feeTiers: spec.feeTiers, quoteMethod: spec.quoteMethod,
      liveReach: { status: spec.reach, text: spec.reachText }, whatNeededToReach: spec.needed,
      docs: spec.docs ?? [], block: null, host, readAtPt: readAt,
    });
    return;
  }
  const readAddr = async (address: string, role?: string): Promise<VenueAddress> => {
    const r = await getCode(chain, address, block);
    if (!r.ok) {
      fail(chain, `${spec.id} ${role ?? 'router'} ${address}`, `eth_getCode FAILED: ${r.error}`, 'Re-read eth_getCode from the next measured host at the same pinned block', r.readAtPt);
      return { status: 'UNKNOWN', address: null, codeBytes: null, readAtPt: r.readAtPt, host: null, reason: `eth_getCode FAILED: ${r.error}` };
    }
    const codeBytes = Number(r.value);
    if (codeBytes <= 0) {
      fail(chain, `${spec.id} ${role ?? 'router'} ${address}`, `address returned 0 code bytes at block ${block}`, 'Confirm the address against the venue docs and re-read; UNKNOWN until then', r.readAtPt);
      return { status: 'UNKNOWN', address, codeBytes: 0, readAtPt: r.readAtPt, host: r.host, reason: `0 code bytes at block ${block}` };
    }
    return { status: 'READ_ON_CHAIN', address, codeBytes, readAtPt: r.readAtPt, host: r.host };
  };
  const router = spec.router !== undefined ? await readAddr(spec.router, 'router') : { status: spec.routerNone !== undefined ? 'NONE' as const : 'UNKNOWN' as const, address: null, codeBytes: null, readAtPt: readAt, host, reason: spec.routerNone ?? 'no router recorded' };
  const factory = spec.factory !== undefined ? await readAddr(spec.factory, 'factory') : { status: spec.factoryNone !== undefined ? 'NONE' as const : 'UNKNOWN' as const, address: null, codeBytes: null, readAtPt: readAt, host, reason: spec.factoryNone ?? 'no factory recorded' };
  for (const s of spec.supporting ?? []) {
    const r = await readAddr(s.address, s.role);
    if (r.status === 'READ_ON_CHAIN' && r.address !== null && r.codeBytes !== null) {
      supporting.push({ role: s.role, address: r.address, codeBytes: r.codeBytes, readAtPt: r.readAtPt, host: r.host ?? host });
    }
  }
  if (spec.lookup !== undefined) {
    const { kind, to, args, role } = spec.lookup;
    const abi = kind === 'getPool-cl' ? SLIPSTREAM_FACTORY_ABI : FACTORY_ABI;
    const fn = kind === 'getPool-v3' || kind === 'getPool-cl' ? 'getPool' : kind === 'getPair' ? 'getPair' : 'poolByPair';
    const r = await ethCall(chain, to, abi, fn, args, block);
    if (!r.ok) {
      fail(chain, `${spec.id} ${role}`, `${fn} FAILED: ${r.error}`, 'Re-read the factory lookup from the next measured host; the pool address stays UNKNOWN', r.readAtPt);
      supporting.push({ role: `${role} — lookup FAILED: ${r.error}`, address: to, codeBytes: 0, readAtPt: r.readAtPt, host, note: 'lookup failed' });
    } else {
      const pool = String(r.value);
      const zero = /^0x0{40}$/.test(pool);
      if (zero) {
        fail(chain, `${spec.id} ${role}`, `${fn} returned the zero address at block ${block}`, 'Confirm the pool fee tier or pair on the venue docs; no pool for this pair at that key', r.readAtPt);
        supporting.push({ role: `${role} — zero address from ${fn}`, address: to, codeBytes: 0, readAtPt: r.readAtPt, host, note: 'zero address' });
      } else {
        const code = await getCode(chain, pool, block);
        if (code.ok && Number(code.value) > 0) {
          supporting.push({ role, address: pool, codeBytes: Number(code.value), readAtPt: code.readAtPt, host: code.host, note: `returned by ${fn}(${args.join(', ')}) at block ${block}` });
          POOL_LOOKUPS[spec.id] = pool;
        } else {
          const why = code.ok ? `0 code bytes at block ${block}` : `eth_getCode FAILED: ${code.error}`;
          fail(chain, `${spec.id} ${role}`, `${fn} returned ${pool} but ${why}`, 'Re-read the pool code from the next measured host; do not quote a pool without code', code.readAtPt);
        }
      }
    }
  }
  venues.push({
    id: spec.id, chain: spec.chain, chainId: spec.chain === 'ethereum' ? 1 : spec.chain === 'base' ? 8453 : 42161,
    name: spec.name, version: spec.version, family: 'evm', router, factory, supporting,
    feeTiers: spec.feeTiers, quoteMethod: spec.quoteMethod,
    liveReach: { status: spec.reach, text: spec.reachText }, whatNeededToReach: spec.needed,
    docs: spec.docs ?? [], block, host, readAtPt: readAt,
  });
}

async function readVenues(): Promise<void> {
  for (const spec of VENUE_SPECS) await readVenue(spec);
}

// ---------------------------------------------------------------------------
// Reachability grid: one row per venue, one column per lender (18 providers).
// ---------------------------------------------------------------------------
function reachCell(chain: ChainKey, venue: VenueRow, lender: LenderRow): { status: 'reachable today' | 'needs work' | 'no'; reason: string } {
  const lc = lender.chains[chain];
  if (chain === 'solana') {
    return { status: 'no', reason: `Solana: ${lc.reason ?? 'no Solana flash lender'}; venue ${venue.name} also needs a new Solana program` };
  }
  if (lc.status !== 'LIVE') {
    return { status: 'no', reason: `${lender.name} is ${lc.status} on ${chain}: ${lc.reason ?? 'no on-chain lender evidence'}` };
  }
  if (!lender.canFundOneTx) {
    return { status: 'no', reason: `${lender.name} cannot fund a one-transaction swap-then-repay: ${lender.canFundNote}` };
  }
  if (chain === 'ethereum' && venue.id === 'ethereum-uniswap-v3' && lender.providerId === 2) {
    return { status: 'reachable today', reason: `Live mainnet FlashLiquidator ${LIVE_MAINNET} allows SwapRouter02 (V3 packed path) and uses Balancer V2 (provider 2) as flash lender; swap leg only inside legacy liquidate(), no arbitrage entry point` };
  }
  if (chain === 'ethereum') {
    return { status: 'needs work', reason: `Lender LIVE (${lc.codeBytes} B, one-tx callback); ${venue.id === 'ethereum-uniswap-v3' ? 'SwapRouter02 is allowed, but the live contract uses only Balancer V2 and has no arbitrage entry point' : `venue router ${venue.router.address ?? 'UNKNOWN'} needs owner allowlist`}; needs a new arbitrage entry point` };
  }
  return { status: 'needs work', reason: `Lender LIVE (${lc.codeBytes} B, one-tx callback); venue ${venue.name} has on-chain code; ${chain} has no deployed universal contract, so it needs the universal deploy and the router allowlist` };
}

// ---------------------------------------------------------------------------
// Quotes at one pinned block per chain.
// ---------------------------------------------------------------------------
interface QuoteLeg {
  venueId: string;
  venueName: string;
  side: 'sell' | 'buy';
  status: 'OK' | 'FAILED';
  tokenIn: string;
  tokenOut: string;
  amountIn: string | null;
  amountOut: string | null;
  gasEstimate: string | null;
  feeBps: number | null;
  readAtPt: string;
  host: string;
  block: number | null;
  routeLabels?: string[];
  reason?: string;
}

interface QuoteCycle {
  id: string;
  chain: ChainKey;
  pair: string;
  sizeId: string;
  sizeValueUsd: number | null;
  direction: string;
  startToken: string;
  endToken: string;
  legs: QuoteLeg[];
  status: 'OK' | 'OK_NO_LENDER' | 'FAILED';
  grossGapUsd: number | null;
  grossGapBps: number | null;
  venueFeeBpsBoth: number | null;
  venueFeeNote: string;
  lender: string;
  lenderFeeBps: number | null;
  lenderFeeUsd: number | null;
  networkFeeUsd: number | null;
  priorityFeeUsd: number | null;
  gasUnits: string | null;
  netUsd: number | null;
  netBps: number | null;
  note: string;
}

interface QuoteVenueSpec {
  id: string;
  name: string;
  kind: 'uniswap-v3' | 'pancake-v3' | 'slipstream' | 'jupiter-v1';
  quoter?: string;
  feeTier?: number;
  tickSpacing?: number;
  pool?: string;
  dex?: string;
}

interface ChainQuote {
  chain: ChainKey;
  pair: string;
  block: number | null;
  slot?: number;
  host: string;
  readAtPt: string;
  price: { wethUsd?: number; usdcUsd?: number; solUsd?: number; source: string; readAtPt: string };
  sizes: { id: string; valueUsd: number; note: string }[];
  venues: { id: string; name: string; feeBps: number | null; feeStatus: string; feeRaw?: string; feeReadAtPt?: string; feeHost?: string }[];
  cycles: QuoteCycle[];
  top3: { rank: number; cycleId: string; netBps: number; netUsd: number; grossGapBps: number; direction: string; sizeId: string }[];
  summary: { ok: number; failed: number; positive: number; zeroOrNegative: number; text: string };
}

function quoterFeeBps(venue: QuoteVenueSpec, chain: EvmChain, block: number): Promise<{ feeBps: number | null; feeRaw?: string; readAtPt?: string; host?: string; error?: string }> {
  if (venue.pool === undefined) return Promise.resolve({ feeBps: null });
  return ethCall(chain, venue.pool, POOL_FEE_ABI, 'fee', [], block).then((r) => {
    if (!r.ok) return { feeBps: null, error: r.error, readAtPt: r.readAtPt, host: CHAIN_READ_AT[chain].host };
    const raw = asBig(r.value);
    return { feeBps: Number(raw) / 100, feeRaw: raw.toString(), readAtPt: r.readAtPt, host: r.host };
  });
}

const QUOTER_ABI: Abi = QUOTER_V2_ABI;
const SLIP_ABI: Abi = SLIPSTREAM_ABI;

async function quoteEvmLeg(
  chain: EvmChain,
  venue: QuoteVenueSpec,
  side: 'sell' | 'buy',
  mode: 'exact-in' | 'exact-out',
  tokenIn: string,
  tokenOut: string,
  amount: bigint,
  block: number,
): Promise<QuoteLeg> {
  const at = pt(new Date());
  try {
    if (venue.quoter === undefined || venue.pool === undefined) throw new Error('venue quoter or pool is UNKNOWN');
    const slip = venue.kind === 'slipstream';
    const abi = slip ? SLIP_ABI : QUOTER_ABI;
    const fn = mode === 'exact-in' ? 'quoteExactInputSingle' : 'quoteExactOutputSingle';
    const key = mode === 'exact-in' ? 'amountIn' : 'amountOut';
    const params = slip
      ? { tokenIn, tokenOut, [key]: amount, tickSpacing: venue.tickSpacing ?? 0, sqrtPriceLimitX96: 0n }
      : { tokenIn, tokenOut, [key]: amount, fee: venue.feeTier ?? 0, sqrtPriceLimitX96: 0n };
    const r = await ethCall(chain, venue.quoter, abi, fn, [params], block);
    if (!r.ok) throw new Error(r.error);
    const tuple = r.value as readonly unknown[];
    const amountSide = asBig(tuple[0]);
    const gas = asBig(tuple[3]);
    if (amountSide <= ZERO) throw new Error(`quoter returned ${amountSide.toString()}`);
    if (mode === 'exact-in') {
      return { venueId: venue.id, venueName: venue.name, side, status: 'OK', tokenIn, tokenOut, amountIn: amount.toString(), amountOut: amountSide.toString(), gasEstimate: gas.toString(), feeBps: null, readAtPt: r.readAtPt, host: r.host, block };
    }
    return { venueId: venue.id, venueName: venue.name, side, status: 'OK', tokenIn, tokenOut, amountIn: amountSide.toString(), amountOut: amount.toString(), gasEstimate: gas.toString(), feeBps: null, readAtPt: r.readAtPt, host: r.host, block };
  } catch (err) {
    // strict: the quote failure is returned as FAILED with its reason, never zero
    return { venueId: venue.id, venueName: venue.name, side, status: 'FAILED', tokenIn, tokenOut, amountIn: mode === 'exact-in' ? amount.toString() : null, amountOut: mode === 'exact-out' ? amount.toString() : null, gasEstimate: null, feeBps: null, readAtPt: at, host: CHAIN_READ_AT[chain].host, block, reason: msg(err) };
  }
}

function evmCycleBase(chain: EvmChain, venueA: { id: string; name: string }, venueB: { id: string; name: string }, sizeId: string, sizeValueUsd: number, startToken: string, endToken: string, direction: string, legs: QuoteLeg[]): QuoteCycle {
  return {
    id: `${chain}:${sizeId}:${venueA.id}->${venueB.id}`,
    chain, pair: 'WETH/USDC', sizeId, sizeValueUsd, direction, startToken, endToken, legs,
    status: 'FAILED', grossGapUsd: null, grossGapBps: null, venueFeeBpsBoth: null,
    venueFeeNote: 'Venue fees are embedded in the live quoted outputs and shown for the record; they are not subtracted a second time',
    lender: 'Balancer V2 Vault (provider 2), live getFlashLoanFeePercentage',
    lenderFeeBps: null, lenderFeeUsd: null, networkFeeUsd: null, priorityFeeUsd: null, gasUnits: null, netUsd: null, netBps: null,
    note: '',
  };
}

function finishEvmCycle(
  cycle: QuoteCycle,
  chain: EvmChain,
  legA: QuoteLeg,
  legB: QuoteLeg,
  grossGapUsdc: number,
  sizeValueUsd: number,
  feeBpsA: number,
  feeBpsB: number,
  lenderFeeBps: number,
): void {
  const usdcUsd = PINS[chain].usdcUsd;
  const grossGapUsd = round(grossGapUsdc * usdcUsd, 6);
  const grossGapBps = round((grossGapUsd / sizeValueUsd) * 10_000, 4);
  const gasUnits = BigInt(legA.gasEstimate ?? '0') + BigInt(legB.gasEstimate ?? '0');
  const baseFeeWei = BigInt(PINS[chain].baseFeeWei);
  const priorityWei = BigInt(PINS[chain].priorityWei);
  const ethUsd = PINS[chain].wethUsd;
  const networkFeeUsd = round((Number(gasUnits) * Number(baseFeeWei) / 1e18) * ethUsd, 6);
  const priorityFeeUsd = round((Number(gasUnits) * Number(priorityWei) / 1e18) * ethUsd, 6);
  const lenderFeeUsd = round((sizeValueUsd * lenderFeeBps) / 10_000, 6);
  const netUsd = round(grossGapUsd - lenderFeeUsd - networkFeeUsd - priorityFeeUsd, 6);
  const netBps = round((netUsd / sizeValueUsd) * 10_000, 4);
  cycle.status = 'OK';
  cycle.grossGapUsd = grossGapUsd;
  cycle.grossGapBps = grossGapBps;
  cycle.venueFeeBpsBoth = feeBpsA + feeBpsB;
  cycle.lenderFeeBps = lenderFeeBps;
  cycle.lenderFeeUsd = lenderFeeUsd;
  cycle.networkFeeUsd = networkFeeUsd;
  cycle.priorityFeeUsd = priorityFeeUsd;
  cycle.gasUnits = gasUnits.toString();
  cycle.netUsd = netUsd;
  cycle.netBps = netBps;
  cycle.note = `Gross gap from the two live quotes (includes both pool fees and price impact); net = gross - lender fee (${lenderFeeBps} bps) - network fee (gas ${gasUnits.toString()} x base fee) - priority fee (gas x eth_maxPriorityFeePerGas). L1 data fee not included.`;
}

async function runEvmQuotes(chain: EvmChain, venueA: QuoteVenueSpec, venueB: QuoteVenueSpec): Promise<ChainQuote> {
  const block = PINS[chain].block;
  const weth = TOKENS[chain].weth;
  const usdc = TOKENS[chain].usdc;
  const readAt = PINS[chain].readAtPt;
  const fees: Record<string, { feeBps: number | null; feeRaw?: string; readAtPt?: string; host?: string; error?: string }> = {};
  for (const v of [venueA, venueB]) {
    const f = await quoterFeeBps(v, chain, block);
    fees[v.id] = f;
    if (f.feeBps === null) fail(chain, `quote venue ${v.name} pool fee`, `pool fee() FAILED: ${f.error ?? 'no pool'}`, 'Re-read pool fee() from the next measured host; no cycle runs until the fee is known', f.readAtPt ?? readAt);
  }
  const feeA = fees[venueA.id]?.feeBps ?? null;
  const feeB = fees[venueB.id]?.feeBps ?? null;
  // Live Balancer V2 fee, the lender used for the net.
  const bal = await readBalancerFee(chain, block);
  const lenderFeeBps = bal.ok ? bal.bps : null;
  if (lenderFeeBps === null) fail(chain, 'quote lender fee', `Balancer V2 collector getFlashLoanFeePercentage FAILED: ${bal.error ?? 'unknown'}`, 'Re-read getProtocolFeesCollector() then collector.getFlashLoanFeePercentage(); no net is reported while the lender fee is UNKNOWN', bal.readAtPt);

  const cycles: QuoteCycle[] = [];
  const size1 = { id: '1 WETH', valueUsd: round(1 * PINS[chain].wethUsd, 2) };
  const size10 = { id: '$10,000 USDC', valueUsd: round(10_000 * PINS[chain].usdcUsd, 2) };
  const sizes = [size1, size10];
  const orderedPairs: [QuoteVenueSpec, QuoteVenueSpec][] = [[venueA, venueB], [venueB, venueA]];
  for (const [sellV, buyV] of orderedPairs) {
    // Size 1 WETH: start WETH, sell WETH for USDC on sellV, buy back exactly 1 WETH on buyV.
    const sellLeg = await quoteEvmLeg(chain, sellV, 'sell', 'exact-in', weth, usdc, 10n ** 18n, block);
    const buyLeg = await quoteEvmLeg(chain, buyV, 'buy', 'exact-out', usdc, weth, 10n ** 18n, block);
    sellLeg.feeBps = sellV.id === venueA.id ? feeA : feeB;
    buyLeg.feeBps = buyV.id === venueA.id ? feeA : feeB;
    const c1 = evmCycleBase(chain, sellV, buyV, '1 WETH', size1.valueUsd, 'WETH', 'WETH', `sell 1 WETH on ${sellV.name}, buy 1 WETH back on ${buyV.name}`, [sellLeg, buyLeg]);
    if (sellLeg.status === 'OK' && buyLeg.status === 'OK' && sellLeg.amountOut !== null && buyLeg.amountIn !== null && feeA !== null && feeB !== null && lenderFeeBps !== null) {
      finishEvmCycle(c1, chain, sellLeg, buyLeg, (Number(BigInt(sellLeg.amountOut)) - Number(BigInt(buyLeg.amountIn))) / 1e6, size1.valueUsd, sellV.id === venueA.id ? feeA : feeB, buyV.id === venueA.id ? feeA : feeB, lenderFeeBps);
    } else {
      c1.note = `FAILED: ${[sellLeg, buyLeg].filter((l) => l.status === 'FAILED').map((l) => `${l.venueName} ${l.side}: ${l.reason ?? 'unknown'}`).join('; ') || 'missing fee or lender fee'}`;
    }
    cycles.push(c1);
    // Size $10,000: start USDC, buy WETH on buyV with 10,000 USDC, sell the WETH received on sellV.
    const buy10 = await quoteEvmLeg(chain, buyV, 'buy', 'exact-in', usdc, weth, 10_000n * 10n ** 6n, block);
    let sell10: QuoteLeg;
    if (buy10.status === 'OK' && buy10.amountOut !== null) {
      sell10 = await quoteEvmLeg(chain, sellV, 'sell', 'exact-in', weth, usdc, BigInt(buy10.amountOut), block);
    } else {
      sell10 = { venueId: sellV.id, venueName: sellV.name, side: 'sell', status: 'FAILED', tokenIn: weth, tokenOut: usdc, amountIn: null, amountOut: null, gasEstimate: null, feeBps: null, readAtPt: pt(new Date()), host: CHAIN_READ_AT[chain].host, block, reason: 'buy leg FAILED, so the sell leg was not quoted' };
    }
    buy10.feeBps = buyV.id === venueA.id ? feeA : feeB;
    sell10.feeBps = sellV.id === venueA.id ? feeA : feeB;
    const c2 = evmCycleBase(chain, sellV, buyV, '$10,000 USDC', size10.valueUsd, 'USDC', 'USDC', `buy $10,000 of WETH on ${buyV.name}, sell on ${sellV.name}`, [buy10, sell10]);
    if (buy10.status === 'OK' && sell10.status === 'OK' && sell10.amountOut !== null && feeA !== null && feeB !== null && lenderFeeBps !== null) {
      finishEvmCycle(c2, chain, buy10, sell10, (Number(BigInt(sell10.amountOut)) - 10_000 * 1e6) / 1e6, size10.valueUsd, buyV.id === venueA.id ? feeA : feeB, sellV.id === venueA.id ? feeA : feeB, lenderFeeBps);
    } else {
      c2.note = `FAILED: ${[buy10, sell10].filter((l) => l.status === 'FAILED').map((l) => `${l.venueName} ${l.side}: ${l.reason ?? 'unknown'}`).join('; ') || 'missing fee or lender fee'}`;
    }
    cycles.push(c2);
  }
  const ok = cycles.filter((c) => c.status === 'OK' && c.netBps !== null && c.netUsd !== null);
  const failed = cycles.filter((c) => c.status === 'FAILED');
  const positive = ok.filter((c) => (c.netUsd ?? 0) > 0).length;
  for (const c of failed) fail(chain, `quote ${c.id}`, c.note, 'Check the quoter and pool at the pinned block; FAILED stays FAILED and is never shown as zero', c.legs[0]?.readAtPt ?? readAt);
  const ranked = [...ok].sort((a, b) => (b.netBps ?? -Infinity) - (a.netBps ?? -Infinity) || (b.netUsd ?? 0) - (a.netUsd ?? 0));
  const top3 = ranked.slice(0, 3).map((c, i) => ({ rank: i + 1, cycleId: c.id, netBps: c.netBps ?? 0, netUsd: c.netUsd ?? 0, grossGapBps: c.grossGapBps ?? 0, direction: c.direction, sizeId: c.sizeId }));
  const best = ranked[0];
  const summaryText = ok.length === 0
    ? 'No cycle produced a usable quote on this chain; every cycle is FAILED with its reason.'
    : `${ok.length} of ${cycles.length} cycles quoted OK (${failed.length} FAILED). Positive net: ${positive}; zero or negative net: ${ok.length - positive}. Best net ${best?.netBps ?? 0} bps (${best?.netUsd ?? 0} USD) for ${best?.id ?? 'none'}.`;
  return {
    chain, pair: 'WETH/USDC', block, host: CHAIN_READ_AT[chain].host, readAtPt: readAt,
    price: {
      wethUsd: PINS[chain].wethUsd, usdcUsd: PINS[chain].usdcUsd,
      source: `Aave V3 oracle ${ORACLES[chain]} getAssetPrice(WETH/ USDC) at block ${block}`,
      readAtPt: chains.find((c) => c.id === chain)?.oracle?.readAtPt ?? readAt,
    },
    sizes: sizes.map((s) => ({ id: s.id, valueUsd: s.valueUsd, note: s.id === '1 WETH' ? '1 WETH exact amount on both legs; value from the Aave oracle WETH/USD read' : '$10,000 USDC exact amount on the buy leg; value from the Aave oracle USDC/USD read' })),
    venues: [venueA, venueB].map((v) => ({ id: v.id, name: v.name, feeBps: fees[v.id]?.feeBps ?? null, feeStatus: fees[v.id]?.feeBps !== null && fees[v.id]?.feeBps !== undefined ? 'LIVE' : 'FAILED', feeRaw: fees[v.id]?.feeRaw, feeReadAtPt: fees[v.id]?.readAtPt, feeHost: fees[v.id]?.host })),
    cycles, top3, summary: { ok: ok.length, failed: failed.length, positive, zeroOrNegative: ok.length - positive, text: summaryText },
  };
}

// ---------------------------------------------------------------------------
// Solana quotes through Jupiter Swap V1 (keyless), restricted per venue.
// ---------------------------------------------------------------------------
const SOL_MINT = 'So11111111111111111111111111111111111111112';
const SOL_USDC_MINT = 'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v';
const SOL_RPC = 'https://api.mainnet-beta.solana.com';

interface SolQuoteResult {
  ok: boolean;
  outAmount?: string;
  routeLabels?: string[];
  ammKeys?: string[];
  contextSlot?: number;
  platformFee?: unknown;
  error?: string;
  readAtPt: string;
  httpStatus: number;
}

const solLog: { method: string; readAtPt: string; note: string }[] = [];

async function solRpc(method: string, params: unknown[]): Promise<{ result: unknown; readAtPt: string }> {
  const response = await fetch(SOL_RPC, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }), signal: AbortSignal.timeout(20_000) });
  const text = await response.text();
  const at = pt(new Date());
  if (response.status === 429 || LIMIT_RE.test(text.slice(0, 400))) {
    limits.push({ chain: 'solana', host: 'api.mainnet-beta.solana.com', method, readAtPt: at, note: `HTTP ${response.status}` });
    throw new Error(`Solana RPC limit: HTTP ${response.status}`);
  }
  let parsed: { result?: unknown; error?: { message?: string } } | null = null;
  try {
    parsed = JSON.parse(text) as { result?: unknown; error?: { message?: string } };
  } catch (err) {
    // strict: a non-JSON Solana RPC answer is recorded as a FAILED read
    solLog.push({ method, readAtPt: at, note: `non-JSON: ${msg(err).slice(0, 100)}` });
    throw new Error('Solana RPC returned non-JSON');
  }
  if (!response.ok || parsed === null || parsed.error !== undefined) {
    throw new Error(parsed?.error?.message ?? `HTTP ${response.status}`);
  }
  solLog.push({ method, readAtPt: at, note: 'OK' });
  return { result: parsed.result ?? null, readAtPt: at };
}

async function jupQuote(dex: string, inputMint: string, outputMint: string, amount: string): Promise<SolQuoteResult> {
  const url = new URL('https://lite-api.jup.ag/swap/v1/quote');
  url.searchParams.set('inputMint', inputMint);
  url.searchParams.set('outputMint', outputMint);
  url.searchParams.set('amount', amount);
  url.searchParams.set('slippageBps', '50');
  if (dex !== '') url.searchParams.set('dexes', dex);
  await sleep(1200);
  const at = pt(new Date());
  try {
    const response = await fetch(url, { signal: AbortSignal.timeout(20_000) });
    const text = await response.text();
    if (response.status === 429 || LIMIT_RE.test(text.slice(0, 400))) {
      limits.push({ chain: 'solana', host: 'lite-api.jup.ag', method: `quote dexes=${dex}`, readAtPt: at, note: `HTTP ${response.status}` });
      await sleep(5000);
      return { ok: false, error: `HTTP ${response.status}: limit error; backed off 5000 ms`, readAtPt: at, httpStatus: response.status };
    }
    let body: { outAmount?: string; routePlan?: { swapInfo?: { label?: string; ammKey?: string } }[]; contextSlot?: number; platformFee?: unknown; error?: string; errorCode?: string } = {};
    try {
      body = JSON.parse(text) as typeof body;
    } catch (err) {
      // strict: the non-JSON Jupiter body is returned as a FAILED quote with its first text
      return { ok: false, error: `non-JSON answer (HTTP ${response.status}): ${msg(err)}; body starts ${text.slice(0, 80)}`, readAtPt: at, httpStatus: response.status };
    }
    if (!response.ok || typeof body.outAmount !== 'string' || body.outAmount === '') {
      return { ok: false, error: `HTTP ${response.status}: ${body.error ?? body.errorCode ?? text.slice(0, 120)}`, readAtPt: at, httpStatus: response.status };
    }
    const routePlan = Array.isArray(body.routePlan) ? body.routePlan : [];
    return {
      ok: true, outAmount: body.outAmount, routeLabels: routePlan.map((p) => p.swapInfo?.label ?? 'unknown'),
      ammKeys: routePlan.map((p) => p.swapInfo?.ammKey ?? ''), contextSlot: body.contextSlot,
      platformFee: body.platformFee ?? null, readAtPt: at, httpStatus: response.status,
    };
  } catch (err) {
    // strict: the transport failure is returned as a FAILED quote with its reason
    return { ok: false, error: msg(err), readAtPt: at, httpStatus: 0 };
  }
}

function solLeg(venue: { id: string; name: string; dex: string }, side: 'sell' | 'buy', tokenIn: string, tokenOut: string, amount: string, res: SolQuoteResult): QuoteLeg {
  const out = res.ok ? res.outAmount ?? null : null;
  return {
    venueId: venue.id, venueName: venue.name, side, status: res.ok ? 'OK' : 'FAILED',
    tokenIn, tokenOut,
    amountIn: res.ok ? amount : amount,
    amountOut: out,
    gasEstimate: null, feeBps: null,
    readAtPt: res.readAtPt, host: 'lite-api.jup.ag', block: null,
    routeLabels: res.routeLabels, reason: res.ok ? undefined : res.error,
  };
}

async function runSolanaQuotes(): Promise<ChainQuote> {
  // Fresh slot read on the official RPC (paced by the single call).
  const slotRes = await solRpc('getSlot', []);
  const slot = Number(slotRes.result);
  const slotAt = slotRes.readAtPt;
  // SOL/USD reference: Jupiter all-route 1 SOL -> USDC.
  const priceQuote = await jupQuote('', SOL_MINT, SOL_USDC_MINT, '1000000000');
  if (!priceQuote.ok || priceQuote.outAmount === undefined) throw new Error(`Solana SOL price quote FAILED: ${priceQuote.error ?? 'unknown'}`);
  const solUsd = Number(priceQuote.outAmount) / 1e6;
  // Priority fee samples.
  const prio = await solRpc('getRecentPrioritizationFees', []);
  const samples = Array.isArray(prio.result) ? (prio.result as { prioritizationFee?: number }[]).map((r) => Number(r.prioritizationFee ?? NaN)).filter((n) => Number.isFinite(n)) : [];
  const sortedP = [...samples].sort((a, b) => a - b);
  const medianPrio = sortedP.length === 0 ? null : sortedP[Math.floor(sortedP.length / 2)] ?? null;
  const CU_LIMIT = 200_000;
  const priorityFeeLamports = medianPrio === null ? null : Math.ceil((medianPrio * CU_LIMIT) / 1_000_000);
  const BASE_FEE_LAMPORTS = 5000;
  const networkFeeUsd = round((BASE_FEE_LAMPORTS * solUsd) / 1e9, 6);
  const priorityFeeUsd = priorityFeeLamports === null ? null : round((priorityFeeLamports * solUsd) / 1e9, 6);

  const ray = { id: 'solana-raydium', name: 'Raydium', dex: 'Raydium' };
  const whirl = { id: 'solana-orca-whirlpool', name: 'Orca Whirlpool', dex: 'Whirlpool' };
  const meteora = { id: 'solana-meteora', name: 'Meteora', dex: 'Meteora DLMM' };
  // Phoenix and Meteora route probes recorded for the venue evidence.
  const phoenixProbe = await jupQuote('Phoenix', SOL_MINT, SOL_USDC_MINT, '1000000000');
  if (!phoenixProbe.ok) fail('solana', 'venue solana-phoenix', phoenixProbe.error ?? 'no route', 'Confirm the Jupiter dex key for Phoenix or use another venue; FAILED is kept, never zero', phoenixProbe.readAtPt);
  const meteoraProbe = await jupQuote(meteora.dex, SOL_MINT, SOL_USDC_MINT, '1000000000');
  if (!meteoraProbe.ok) fail('solana', 'venue solana-meteora', meteoraProbe.error ?? 'no route', 'Confirm the Jupiter dex key for Meteora; FAILED is kept, never zero', meteoraProbe.readAtPt);

  const cycles: QuoteCycle[] = [];
  const size1 = { id: '1 SOL', valueUsd: round(solUsd, 4), note: '1 SOL (native unit; Solana has no WETH pair) valued at the Jupiter all-route SOL/USDC quote' };
  const size10 = { id: '$10,000 USDC', valueUsd: 10_000, note: '$10,000 USDC at $1.00 par (no Solana oracle read); USDC has 6 decimals' };
  const sizes = [size1, size10];
  const solPairs: [typeof ray, typeof whirl][] = [[ray, whirl], [whirl, ray]];
  for (const [sellV, buyV] of solPairs) {
    // 1 SOL: sell 1 SOL on sellV for USDC, then buy SOL on buyV with all the USDC proceeds.
    const sell1 = await jupQuote(sellV.dex, SOL_MINT, SOL_USDC_MINT, '1000000000');
    const legSell1 = solLeg(sellV, 'sell', 'SOL', 'USDC', '1000000000', sell1);
    let legBuy1: QuoteLeg;
    if (sell1.ok && sell1.outAmount !== undefined) {
      const buy1 = await jupQuote(buyV.dex, SOL_USDC_MINT, SOL_MINT, sell1.outAmount);
      legBuy1 = solLeg(buyV, 'buy', 'USDC', 'SOL', sell1.outAmount, buy1);
    } else {
      legBuy1 = { venueId: buyV.id, venueName: buyV.name, side: 'buy', status: 'FAILED', tokenIn: 'USDC', tokenOut: 'SOL', amountIn: null, amountOut: null, gasEstimate: null, feeBps: null, readAtPt: pt(new Date()), host: 'lite-api.jup.ag', block: null, reason: 'sell leg FAILED, so the buy leg was not quoted' };
    }
    const c1: QuoteCycle = {
      id: `solana:1 SOL:${sellV.id}->${buyV.id}`, chain: 'solana', pair: 'SOL/USDC', sizeId: '1 SOL', sizeValueUsd: size1.valueUsd,
      direction: `sell 1 SOL on ${sellV.name} through Jupiter, buy SOL back on ${buyV.name} through Jupiter`, startToken: 'SOL', endToken: 'SOL', legs: [legSell1, legBuy1],
      status: 'FAILED', grossGapUsd: null, grossGapBps: null, venueFeeBpsBoth: null,
      venueFeeNote: 'AMM pool fees and Jupiter platform fee are embedded in the quoted outputs; Jupiter Swap V1 reports platformFee=null and no AMM fee bps, so venue fee bps is UNKNOWN',
      lender: 'NONE — no Solana flash lender exists in the repo', lenderFeeBps: null, lenderFeeUsd: null,
      networkFeeUsd: null, priorityFeeUsd: null, gasUnits: null, netUsd: null, netBps: null, note: '',
    };
    if (legSell1.status === 'OK' && legBuy1.status === 'OK' && legSell1.amountOut !== null && legBuy1.amountOut !== null && priorityFeeUsd !== null) {
      const solBack = Number(BigInt(legBuy1.amountOut)) / 1e9;
      const grossGapUsd = round((solBack - 1) * solUsd, 6);
      const grossGapBps = round((grossGapUsd / size1.valueUsd) * 10_000, 4);
      const netUsd = round(grossGapUsd - networkFeeUsd - priorityFeeUsd, 6);
      c1.status = 'OK_NO_LENDER';
      c1.grossGapUsd = grossGapUsd;
      c1.grossGapBps = grossGapBps;
      c1.networkFeeUsd = networkFeeUsd;
      c1.priorityFeeUsd = priorityFeeUsd;
      c1.netUsd = netUsd;
      c1.netBps = round((netUsd / size1.valueUsd) * 10_000, 4);
      c1.note = 'No Solana flash lender exists: net = gross - network fee (5,000 lamports) - priority fee (median recent prioritization fee x 200,000 CU reference), before any lender fee and not executable today.';
    } else {
      c1.note = `FAILED: ${[legSell1, legBuy1].filter((l) => l.status === 'FAILED').map((l) => `${l.venueName} ${l.side}: ${l.reason ?? 'unknown'}`).join('; ') || 'priority fee read FAILED'}`;
    }
    cycles.push(c1);
    // $10,000: buy SOL on buyV with 10,000 USDC, sell the SOL received on sellV.
    const buy10 = await jupQuote(buyV.dex, SOL_USDC_MINT, SOL_MINT, '10000000000');
    const legBuy10 = solLeg(buyV, 'buy', 'USDC', 'SOL', '10000000000', buy10);
    let legSell10: QuoteLeg;
    if (buy10.ok && buy10.outAmount !== undefined) {
      const sell10 = await jupQuote(sellV.dex, SOL_MINT, SOL_USDC_MINT, buy10.outAmount);
      legSell10 = solLeg(sellV, 'sell', 'SOL', 'USDC', buy10.outAmount, sell10);
    } else {
      legSell10 = { venueId: sellV.id, venueName: sellV.name, side: 'sell', status: 'FAILED', tokenIn: 'SOL', tokenOut: 'USDC', amountIn: null, amountOut: null, gasEstimate: null, feeBps: null, readAtPt: pt(new Date()), host: 'lite-api.jup.ag', block: null, reason: 'buy leg FAILED, so the sell leg was not quoted' };
    }
    const c2: QuoteCycle = {
      id: `solana:$10,000 USDC:${buyV.id}->${sellV.id}`, chain: 'solana', pair: 'SOL/USDC', sizeId: '$10,000 USDC', sizeValueUsd: size10.valueUsd,
      direction: `buy $10,000 of SOL on ${buyV.name} through Jupiter, sell on ${sellV.name} through Jupiter`, startToken: 'USDC', endToken: 'USDC', legs: [legBuy10, legSell10],
      status: 'FAILED', grossGapUsd: null, grossGapBps: null, venueFeeBpsBoth: null,
      venueFeeNote: 'AMM pool fees and Jupiter platform fee are embedded in the quoted outputs; Jupiter Swap V1 reports platformFee=null and no AMM fee bps, so venue fee bps is UNKNOWN',
      lender: 'NONE — no Solana flash lender exists in the repo', lenderFeeBps: null, lenderFeeUsd: null,
      networkFeeUsd: null, priorityFeeUsd: null, gasUnits: null, netUsd: null, netBps: null, note: '',
    };
    if (legBuy10.status === 'OK' && legSell10.status === 'OK' && legSell10.amountOut !== null && priorityFeeUsd !== null) {
      const grossGapUsd = round((Number(BigInt(legSell10.amountOut)) - 10_000 * 1e6) / 1e6, 6);
      const grossGapBps = round((grossGapUsd / 10_000) * 10_000, 4);
      const netUsd = round(grossGapUsd - networkFeeUsd - priorityFeeUsd, 6);
      c2.status = 'OK_NO_LENDER';
      c2.grossGapUsd = grossGapUsd;
      c2.grossGapBps = grossGapBps;
      c2.networkFeeUsd = networkFeeUsd;
      c2.priorityFeeUsd = priorityFeeUsd;
      c2.netUsd = netUsd;
      c2.netBps = round((netUsd / 10_000) * 10_000, 4);
      c2.note = 'No Solana flash lender exists: net = gross - network fee (5,000 lamports) - priority fee (median recent prioritization fee x 200,000 CU reference), before any lender fee and not executable today.';
    } else {
      c2.note = `FAILED: ${[legBuy10, legSell10].filter((l) => l.status === 'FAILED').map((l) => `${l.venueName} ${l.side}: ${l.reason ?? 'unknown'}`).join('; ') || 'priority fee read FAILED'}`;
    }
    cycles.push(c2);
  }
  const ok = cycles.filter((c) => (c.status === 'OK' || c.status === 'OK_NO_LENDER') && c.netBps !== null && c.netUsd !== null);
  const failed = cycles.filter((c) => c.status === 'FAILED');
  for (const c of failed) fail('solana', `quote ${c.id}`, c.note, 'Re-check the Jupiter quote and venue key; FAILED stays FAILED and is never shown as zero', c.legs[0]?.readAtPt ?? slotAt);
  const positive = ok.filter((c) => (c.netUsd ?? 0) > 0).length;
  const ranked = [...ok].sort((a, b) => (b.netBps ?? -Infinity) - (a.netBps ?? -Infinity) || (b.netUsd ?? 0) - (a.netUsd ?? 0));
  const top3 = ranked.slice(0, 3).map((c, i) => ({ rank: i + 1, cycleId: c.id, netBps: c.netBps ?? 0, netUsd: c.netUsd ?? 0, grossGapBps: c.grossGapBps ?? 0, direction: c.direction, sizeId: c.sizeId }));
  const best = ranked[0];
  const summaryText = ok.length === 0
    ? 'No Solana cycle produced a usable quote; every cycle is FAILED with its reason.'
    : `${ok.length} of ${cycles.length} cycles quoted OK (${failed.length} FAILED). Positive net before any lender fee: ${positive}; zero or negative: ${ok.length - positive}. Best net ${best?.netBps ?? 0} bps (${best?.netUsd ?? 0} USD) for ${best?.id ?? 'none'}. There is no Solana flash lender, so none of these is executable today.`;
  return {
    chain: 'solana', pair: 'SOL/USDC', block: null, slot, host: 'api.mainnet-beta.solana.com + lite-api.jup.ag', readAtPt: slotAt,
    price: { solUsd, source: `Jupiter Swap V1 all-route quote 1 SOL -> ${priceQuote.outAmount ?? 'n/a'} USDC units (dexes unset)` , readAtPt: priceQuote.readAtPt },
    sizes: sizes.map((s) => ({ id: s.id, valueUsd: s.valueUsd, note: s.note })),
    venues: [
      { id: ray.id, name: ray.name, feeBps: null, feeStatus: 'UNKNOWN (Jupiter V1 does not report it; embedded in quote)', feeHost: 'lite-api.jup.ag', feeReadAtPt: priceQuote.readAtPt },
      { id: whirl.id, name: whirl.name, feeBps: null, feeStatus: 'UNKNOWN (Jupiter V1 does not report it; embedded in quote)', feeHost: 'lite-api.jup.ag', feeReadAtPt: priceQuote.readAtPt },
    ],
    cycles, top3, summary: { ok: ok.length, failed: failed.length, positive, zeroOrNegative: ok.length - positive, text: summaryText },
  };
}

// ---------------------------------------------------------------------------
// Main.
// ---------------------------------------------------------------------------
async function main(): Promise<void> {
  for (const chain of ['ethereum', 'base', 'arbitrum'] as const) await readChainMeta(chain);
  // Solana chain row.
  const slotRes = await solRpc('getSlot', []);
  const slot = Number(slotRes.result);
  const genesisRes = await solRpc('getGenesisHash', []);
  const genesisHash = String(genesisRes.result);
  const prioRes = await solRpc('getRecentPrioritizationFees', []);
  const prioSamples = Array.isArray(prioRes.result) ? (prioRes.result as { prioritizationFee?: number }[]).map((r) => Number(r.prioritizationFee ?? NaN)).filter((n) => Number.isFinite(n)) : [];
  const sortedPrio = [...prioSamples].sort((a, b) => a - b);
  const medianPrio = sortedPrio.length === 0 ? null : sortedPrio[Math.floor(sortedPrio.length / 2)] ?? null;
  const solPrice = await jupQuote('', SOL_MINT, SOL_USDC_MINT, '1000000000');
  chains.push({
    id: 'solana', name: 'Solana mainnet-beta', family: 'solana', chainId: null, slot, genesisHash,
    host: 'api.mainnet-beta.solana.com', url: SOL_RPC, paceMs: 500, readAtPt: slotRes.readAtPt,
    solUsd: solPrice.ok && solPrice.outAmount !== undefined ? Number(solPrice.outAmount) / 1e6 : undefined,
    priorityFee: {
      status: medianPrio === null ? 'FAILED' : 'OK', lamportsPerCu: medianPrio ?? undefined, cuLimit: 200_000,
      lamports: medianPrio === null ? undefined : Math.ceil((medianPrio * 200_000) / 1_000_000),
      method: 'getRecentPrioritizationFees median x 200,000 CU reference (DERIVED CU limit)', readAtPt: prioRes.readAtPt, host: 'api.mainnet-beta.solana.com',
      error: medianPrio === null ? 'no prioritization fee samples returned' : undefined,
    },
  });

  await readLenders();
  await readVenues();

  // Reachability grid.
  const CHAIN_IDS: ChainKey[] = ['ethereum', 'base', 'arbitrum', 'solana'];
  const grid: { chain: ChainKey; venueId: string; venue: string; cells: Record<string, { status: string; reason: string }> }[] = [];
  for (const chain of CHAIN_IDS) {
    for (const venue of venues.filter((v) => v.chain === chain)) {
      const cells: Record<string, { status: string; reason: string }> = {};
      for (const lender of lenders) {
        cells[String(lender.providerId)] = reachCell(chain, venue, lender);
      }
      grid.push({ chain, venueId: venue.id, venue: venue.name, cells });
    }
  }

  // Quotes.
  const quoteVenues: Record<'ethereum' | 'base' | 'arbitrum', [QuoteVenueSpec, QuoteVenueSpec]> = {
    ethereum: [
      { id: 'ethereum-uniswap-v3', name: 'Uniswap V3', kind: 'uniswap-v3', quoter: '0x61fFE014bA17989E743c5F6cB21bF9697530B21e', feeTier: 500, pool: POOL_LOOKUPS['ethereum-uniswap-v3'] ?? '0x88e6A0c2dDD26FEEb64F039a2c41296FcB3f5640' },
      { id: 'ethereum-pancakeswap-v3', name: 'PancakeSwap V3', kind: 'pancake-v3', quoter: '0xB048Bbc1Ee6b733FFfCFb9e9CeF7375518e25997', feeTier: 500, pool: POOL_LOOKUPS['ethereum-pancakeswap-v3'] ?? '0x1ac1A8FEaAEa1900C4166dEeed0C11cC10669D36' },
    ],
    base: [
      { id: 'base-uniswap-v3', name: 'Uniswap V3', kind: 'uniswap-v3', quoter: '0x3d4e44Eb1374240CE5F1B871ab261CD16335B76a', feeTier: 500, pool: POOL_LOOKUPS['base-uniswap-v3'] ?? '0xd0b53D9277642d899DF5C87A3966A349A798F224' },
      { id: 'base-aerodrome-slipstream', name: 'Aerodrome Slipstream', kind: 'slipstream', quoter: '0x254cF9E1E6e233aa1AC962CB9B05b2cfeAaE15b0', tickSpacing: 100, pool: POOL_LOOKUPS['base-aerodrome-slipstream'] ?? '0xb2cc224c1c9fee385f8ad6a55b4d94e92359dc59' },
    ],
    arbitrum: [
      { id: 'arbitrum-uniswap-v3', name: 'Uniswap V3', kind: 'uniswap-v3', quoter: '0x61fFE014bA17989E743c5F6cB21bF9697530B21e', feeTier: 500, pool: POOL_LOOKUPS['arbitrum-uniswap-v3'] ?? '0xC6962004f452bE9203591991D15f6b388e09E8D0' },
      { id: 'arbitrum-pancakeswap-v3', name: 'PancakeSwap V3', kind: 'pancake-v3', quoter: '0xB048Bbc1Ee6b733FFfCFb9e9CeF7375518e25997', feeTier: 100, pool: POOL_LOOKUPS['arbitrum-pancakeswap-v3'] ?? '0x7fCDC35463E3770c2fB992716Cd070B63540b947' },
    ],
  };
  const quotes: ChainQuote[] = [];
  for (const chain of ['ethereum', 'base', 'arbitrum'] as const) {
    const pair = quoteVenues[chain];
    quotes.push(await runEvmQuotes(chain, pair[0], pair[1]));
  }
  quotes.push(await runSolanaQuotes());

  const output = {
    version: 1,
    task: 'm346',
    what: 'Venue and flash-lender matrix on Ethereum mainnet, Base, Arbitrum One and Solana: per-chain lender table (code, fee, cap, one-tx swap-then-repay), venue table (router, factory, fee tiers, quote method, live-contract reach), reachability grid (venue x lender), and measured two-venue round-trip quotes at 1 WETH / 1 SOL and $10,000 at one pinned block per chain.',
    rules: {
      readOnly: true,
      keysPrinted: 0,
      deploy: false,
      send: false,
      pacedUnderHostLimit: true,
      firstLimitErrorBacksOff: '6 s cooldown, then the next host in the m345 measured order answers',
      failedNeverZero: true,
      liveReadHosts: 'Fastest healthy host per chain from m345: eth.drpc.org (Ethereum), base.drpc.org (Base), arb1.arbitrum.io (Arbitrum One), api.mainnet-beta.solana.com + lite-api.jup.ag (Solana)',
      netFormula: 'net_usd = gross_gap_usd - lender_fee_usd - network_fee_usd - priority_fee_usd; venue pool fees are already inside the quoted outputs and are shown for the record; L1 data fee is not included here (UNKNOWN)',
      ranking: 'top 3 measured gaps per chain are ranked by net bps after lender fee, network fee and priority fee (ties by net USD)',
    },
    startedAtPt: STARTED_PT,
    finishedAtPt: pt(new Date()),
    links: {
      definition: 'docs/definitions/arbitrage.md',
      canon: 'data/canon/arbitrage.json',
      latency: 'docs/research/latency-2026-12-23.md',
      report: 'docs/research/venue-lender-matrix-2026-12-23.md',
      claims: 'docs/canon/claims.md',
    },
    chains,
    lenders,
    venues,
    reachability: {
      statuses: ['reachable today', 'needs work', 'no'],
      grid,
    },
    quotes,
    failures,
    hostLimitsHit: limits,
    hostCalls: { total: rpcLog.length, ok: rpcLog.filter((r) => r.status === 'OK').length, error: rpcLog.filter((r) => r.status === 'ERROR').length, limit: rpcLog.filter((r) => r.status === 'LIMIT').length, solana: solLog.length },
  };
  mkdirSync(dirname(OUT_PATH), { recursive: true });
  writeFileSync(OUT_PATH, `${JSON.stringify(output, null, 2)}\n`);
  console.log(`[matrix] wrote ${OUT_PATH}`);
  console.log(`[matrix] chains ${chains.length}, lenders ${lenders.length} x ${CHAIN_IDS.length} chains, venues ${venues.length}, grid rows ${grid.length}, cycles ${quotes.reduce((n, q) => n + q.cycles.length, 0)}, failures ${failures.length}, limits ${limits.length}`);
  for (const q of quotes) console.log(`[matrix] ${q.chain}: ${q.summary.text}`);
}

main().catch((err: unknown) => {
  console.error(`[matrix] FAILED: ${msg(err)}`);
  process.exit(1);
});
