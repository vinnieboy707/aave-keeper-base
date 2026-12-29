/**
 * Cross-chain arbitrage pricing for the scout radar (read-only math).
 *
 * Built from four sources read 2026-12-28 20:56 PST: the Chainflip breakeven
 * guide, the 0x Cross-Chain API docs, arXiv 2501.17335 and the Emergent Mind
 * topic page. The breakeven rule is:
 *
 *   breakeven spread % = protocol/bridge fee % + expected slippage %
 *                        + (gas on both chains + fixed bridge fee) / trade size
 *
 * A route is a shot only when its net is above zero after every cost and its
 * gross spread is at least 1.5 times the breakeven spread. Every bridge fee
 * comes from that bridge's own docs or a live quote; a missing fee, quote,
 * price or gas term is FAILED with its reason and is never treated as zero.
 * Inventory-based execution is compared with bridge-based execution using the
 * measured bridge time and the live price risk; inventory needs funds sitting
 * on each chain, which is a Chenzo decision and never something this module
 * does. This module never reads a key, signs or sends.
 */

/** The four chains the cross-chain scanner covers, in fixed order. */
export const CROSS_CHAIN_CHAINS = ['ethereum', 'base', 'arbitrum', 'solana'] as const;
export type CrossChain = (typeof CROSS_CHAIN_CHAINS)[number];

/** Chain ids used in API requests; Solana's id is the 0x chain-id mapping. */
export const CROSS_CHAIN_CHAIN_IDS: Record<CrossChain, number> = {
  ethereum: 1,
  base: 8453,
  arbitrum: 42161,
  solana: 999999999991,
};

/** Chainflip SDK chain names from the official docs. */
export const CROSS_CHAIN_CHAINFLIP_NAMES: Record<CrossChain, string> = {
  ethereum: 'Ethereum',
  base: 'Base',
  arbitrum: 'Arbitrum',
  solana: 'Solana',
};

export type CrossChainDocStatus = 'READ' | 'FAILED';

/** One of the four primary sources, with URL and California read time. */
export interface CrossChainSource {
  id: string;
  title: string;
  url: string;
  status: CrossChainDocStatus;
  readAtPt: string;
  note: string;
  reason?: string;
}

const SOURCE_READ_AT = '2026-12-28 20:56 PST';

/** The four sources Chenzo sent, all read 2026-12-28 20:56 PST. */
export const CROSS_CHAIN_SOURCES: readonly CrossChainSource[] = [
  {
    id: 'chainflip-pricing',
    title: 'Chainflip, Cross-Chain Arbitrage: Pricing a Profitable Route',
    url: 'https://chainflip.io/blog/cross-chain-arbitrage-profitable-route-pricing-guide',
    status: 'READ',
    readAtPt: SOURCE_READ_AT,
    note:
      'Breakeven formula, flat 0.10% Chainflip fee, Stargate 0.06%, Across about 0.06% variable, $10,000 / $5 gas / 0.03% slippage = 0.18% breakeven example, and the rule to pass when the spread is under 1.5x breakeven.',
  },
  {
    id: '0x-cross-chain-api',
    title: '0x Cross-Chain API docs, Introduction',
    url: 'https://docs.0x.org/cross-chain/cross-chain-api/introduction',
    status: 'READ',
    readAtPt: SOURCE_READ_AT,
    note:
      'Flow: GET /quotes or /quotes/stream, sign and submit the origin transaction, the bridge delivers in seconds to minutes, then poll /status with the origin tx hash and quoteId. Covers EVM, Solana, HyperCore, Tron and Bitcoin and queries multiple bridge providers.',
  },
  {
    id: 'arxiv-2501-17335',
    title: 'arXiv 2501.17335, Cross-Chain Arbitrage: The Next Frontier of MEV in Decentralized Finance',
    url: 'https://arxiv.org/abs/2501.17335',
    status: 'READ',
    readAtPt: SOURCE_READ_AT,
    note:
      'One year (September 2023 to August 2024) across nine blockchains: 242,535 executed arbitrages, 868.64 million USD volume, 5.5x growth, 66.96% pre-positioned inventory settling in 9 s against bridge-based 242 s; opportunity frequency, bridging time and token depreciation decide inventory versus bridge execution.',
  },
  {
    id: 'emergentmind-cross-chain',
    title: 'Emergent Mind, Cross-Chain Arbitrage: Protocols & Strategies',
    url: 'https://www.emergentmind.com/topics/cross-chain-arbitrage',
    status: 'READ',
    readAtPt: SOURCE_READ_AT,
    note:
      'Settlement latency, the minimum spread (arbitrage bound) needed under price risk, inventory-based against bridge-based execution with the 9 s / 242 s table and 66.96% / 33.04% share, bridge security losses of $3.2B since mid-2021, and the mean 41-minute Bitcoin settlement time.',
  },
];

/** Auxiliary pages that failed to read, with the reason. A failure is never empty. */
export const CROSS_CHAIN_FAILED_DOC_READS: readonly CrossChainSource[] = [
  {
    id: '0x-swap-guide-404',
    title: '0x Cross-Chain swap guide (guessed URL)',
    url: 'https://docs.0x.org/cross-chain/cross-chain-api/guides/swap-tokens-cross-chain',
    status: 'FAILED',
    readAtPt: '2026-12-28 20:58 PST',
    note: 'Auxiliary page',
    reason: 'FAILED: HTTP 404; the getQuotes and getStatus API reference pages were used instead.',
  },
  {
    id: 'chainflip-quote-api-404',
    title: 'Chainflip docs, /swapping/quote-api (guessed URL)',
    url: 'https://docs.chainflip.io/swapping/quote-api',
    status: 'FAILED',
    readAtPt: '2026-12-28 20:58 PST',
    note: 'Auxiliary page',
    reason: 'FAILED: HTTP 404; the Chainflip broker quote docs and the official SDK consts.ts backend URL were used instead.',
  },
  {
    id: 'chainflip-llms-404',
    title: 'Chainflip docs llms.txt',
    url: 'https://docs.chainflip.io/llms.txt',
    status: 'FAILED',
    readAtPt: '2026-12-28 20:58 PST',
    note: 'Auxiliary index page',
    reason: 'FAILED: HTTP 404; the Chainflip broker docs index and JavaScript SDK functions page were used instead.',
  },
  {
    id: 'chainflip-swap-fees-404',
    title: 'Chainflip protocol swap-fees page (guessed URL)',
    url: 'https://docs.chainflip.io/protocol/token-economics/swap-fees',
    status: 'FAILED',
    readAtPt: '2026-12-28 20:58 PST',
    note: 'Auxiliary fee page',
    reason: 'FAILED: HTTP 404; the fee number comes from the Chainflip blog read 2026-12-28 20:56 PST and the live quote includedFees.',
  },
  {
    id: 'across-api-intro-404',
    title: 'Across API reference introduction (guessed URL)',
    url: 'https://docs.across.to/api-reference/introduction',
    status: 'FAILED',
    readAtPt: '2026-12-28 20:59 PST',
    note: 'Auxiliary page',
    reason: 'FAILED: HTTP 404; the Across quickstart and POST /v1/quotes reference page were used instead.',
  },
];

/** One hard number from a source, with its URL and California read time. */
export interface CrossChainClaim {
  id: string;
  claim: string;
  value: string;
  unit: string;
  sourceUrl: string;
  readAtPt: string;
  bound: string;
}

const CF_URL = 'https://chainflip.io/blog/cross-chain-arbitrage-profitable-route-pricing-guide';
const ZEROX_URL = 'https://docs.0x.org/cross-chain/cross-chain-api/introduction';
const ZEROX_QUOTES_URL = 'https://docs.0x.org/api-reference/cross-chain-ap-is/cross-chain/cross-chain-get-quotes.md';
const ZEROX_COSTS_URL = 'https://docs.0x.org/cross-chain/cross-chain-api/key-concepts/understanding-bridging-costs.md';
const ARXIV_URL = 'https://arxiv.org/abs/2501.17335';
const EM_URL = 'https://www.emergentmind.com/topics/cross-chain-arbitrage';
const DOC_READ = '2026-12-28 20:56 PST';
const DOC_READ_AUX = '2026-12-28 20:59 PST';

function claim(
  id: string,
  text: string,
  value: string,
  unit: string,
  sourceUrl: string,
  readAtPt: string,
  bound: string,
): CrossChainClaim {
  return { id, claim: text, value, unit, sourceUrl, readAtPt, bound };
}

/** Every hard number Chenzo asked to record, each bound to its source and read time. */
export const CROSS_CHAIN_CLAIMS: readonly CrossChainClaim[] = [
  claim('chainflip-fee', 'Chainflip charges a flat swap fee', '0.10', 'percent of swap', CF_URL, DOC_READ, 'Flat fee stated in the Chainflip pricing guide; live quotes show the fee in includedFees.'),
  claim('stargate-fee', 'Stargate fee cited by Chainflip', '0.06', 'percent', CF_URL, DOC_READ, 'Comparison figure from the Chainflip guide, not a live Stargate quote.'),
  claim('across-fee-example', 'Across variable fee cited by Chainflip', '0.06', 'percent (about, on smaller transfers)', CF_URL, DOC_READ, 'Third-party example; the radar uses only the live Across quote fee.'),
  claim('breakeven-example-size', 'Worked breakeven trade size', '10000', 'USD', CF_URL, DOC_READ, 'Example trade size in the Chainflip guide.'),
  claim('breakeven-example-gas', 'Worked breakeven gas cost', '5', 'USD', CF_URL, DOC_READ, 'Example gas cost in the Chainflip guide.'),
  claim('breakeven-example-slippage', 'Worked breakeven slippage', '0.03', 'percent', CF_URL, DOC_READ, 'Expected slippage in the Chainflip guide example.'),
  claim('breakeven-example-result', 'Worked breakeven spread', '0.18', 'percent', CF_URL, DOC_READ, '0.10% + 0.03% + ($5 / $10,000) = 0.18%.'),
  claim('skip-multiple', 'Pass when spread is under this multiple of breakeven', '1.5', 'times breakeven', CF_URL, DOC_READ, 'Chainflip guide rule for execution variance.'),
  claim('target-spread', 'Spread arbitrageurs typically target', '0.25', 'percent or higher', CF_URL, DOC_READ, 'Chainflip guide guidance, not a threshold used by the radar.'),
  claim('eth-gas-low', 'Ethereum mainnet gas low end cited', '2', 'USD per transaction', CF_URL, DOC_READ, 'Range cited in the Chainflip guide; live gas is read per scan.'),
  claim('eth-gas-high', 'Ethereum mainnet gas high end cited', '15', 'USD per transaction', CF_URL, DOC_READ, 'Range cited in the Chainflip guide.'),
  claim('solana-gas', 'Solana gas cited', '0.01', 'USD per transaction (under)', CF_URL, DOC_READ, 'Cited in the Chainflip guide; not used in place of a live quote.'),
  claim('bsc-gas-low', 'BSC gas low end cited', '0.10', 'USD per transaction', CF_URL, DOC_READ, 'Range cited in the Chainflip guide.'),
  claim('bsc-gas-high', 'BSC gas high end cited', '0.50', 'USD per transaction', CF_URL, DOC_READ, 'Range cited in the Chainflip guide.'),
  claim('slippage-small', 'Slippage example for a small swap', '0.02', 'percent on a $1,000 swap', CF_URL, DOC_READ, 'Example in the Chainflip guide.'),
  claim('slippage-large', 'Slippage example for a large swap', '0.5', 'percent or more on a $100,000 swap', CF_URL, DOC_READ, 'Example in the Chainflip guide.'),
  claim('tron-volume', 'Tron volume in first 30 days', '25', 'million USD', CF_URL, DOC_READ, 'Cited in the Chainflip guide.'),
  claim('chainflip-total-volume', 'Chainflip all-time volume cited', '9.5', 'billion USD (over)', CF_URL, DOC_READ, 'Cited in the Chainflip guide.'),
  claim('cbbtc-example-spread', 'Worked BTC/cbBTC spread', '0.22', 'percent', CF_URL, DOC_READ, '$67,500 native BTC vs $67,650 cbBTC.'),
  claim('cbbtc-example-net', 'Worked BTC/cbBTC net profit', '40.75', 'USD on 1 BTC', CF_URL, DOC_READ, '$150 gross minus $67.50 protocol fee, $33.75 slippage and about $8 gas.'),
  claim('0x-default-slippage', '0x getQuotes default slippageBps', '100', 'bps', ZEROX_QUOTES_URL, DOC_READ_AUX, 'Docs: slippageBps optional, default 100.'),
  claim('0x-default-max-quotes', '0x getQuotes default maxNumQuotes', '3', 'quotes', ZEROX_QUOTES_URL, DOC_READ_AUX, 'Between 1 and 10 per docs.'),
  claim('0x-free-tier-rps', '0x free tier rate limit', '5', 'requests per second (about)', 'https://docs.0x.org/docs/developer-resources/rate-limits.md', '2026-12-28 21:04 PST', 'Stated for the free tier, shared across endpoints.'),
  claim('arxiv-trades', 'Executed cross-chain arbitrages observed', '242535', 'trades', ARXIV_URL, DOC_READ, 'One year, September 2023 to August 2024, nine blockchains.'),
  claim('arxiv-volume', 'Observed cross-chain arbitrage volume', '868.64', 'million USD', ARXIV_URL, DOC_READ, 'Abstract value.'),
  claim('arxiv-chains', 'Blockchains studied', '9', 'blockchains', ARXIV_URL, DOC_READ, 'Abstract value.'),
  claim('arxiv-growth', 'Growth over the study period', '5.5', 'times', ARXIV_URL, DOC_READ, 'Abstract value.'),
  claim('arxiv-inventory-share', 'Trades using pre-positioned inventory', '66.96', 'percent', ARXIV_URL, DOC_READ, 'Abstract value.'),
  claim('arxiv-bridge-share', 'Share not using inventory (bridge-based)', '33.04', 'percent', EM_URL, DOC_READ, 'Derived in the Emergent Mind table as 100 - 66.96.'),
  claim('arxiv-inventory-settle', 'Pre-positioned inventory settlement time', '9', 'seconds', ARXIV_URL, DOC_READ, 'Abstract value; median in the Emergent Mind table.'),
  claim('arxiv-bridge-settle', 'Bridge-based arbitrage settlement time', '242', 'seconds', ARXIV_URL, DOC_READ, 'Abstract value; median in the Emergent Mind table.'),
  claim('arxiv-top5-share', 'Share executed by the five largest addresses', '50', 'percent (more than half)', ARXIV_URL, DOC_READ, 'Abstract statement.'),
  claim('arxiv-one-address-share', 'Daily post-Dencun volume captured by one address', '40', 'percent (almost)', ARXIV_URL, DOC_READ, 'Abstract statement.'),
  claim('em-bitcoin-settle', 'Mean Bitcoin transaction settlement time cited', '41', 'minutes', EM_URL, DOC_READ, 'From Hautsch et al. 2018 as cited on the Emergent Mind page.'),
  claim('em-bridge-losses', 'Bridge losses since mid-2021 cited', '3.2', 'billion USD', EM_URL, DOC_READ, 'Cited from XChainWatcher on the Emergent Mind page.'),
  claim('em-dataset', 'Open-source cross-chain transaction dataset cited', '81000', 'transactions (more than)', EM_URL, DOC_READ, 'Cited on the Emergent Mind page.'),
];

export type CrossChainBridgeId = 'zerox' | 'across' | 'chainflip';

/** One bridge provider and its own docs, env names and supported chains. */
export interface CrossChainBridge {
  id: CrossChainBridgeId;
  name: string;
  docsUrl: string;
  docsReadAtPt: string;
  envNames: readonly string[];
  keyStatus: 'NO_KEY_REQUIRED' | 'NEEDS_KEY' | 'WIRED';
  quoteEndpoint: string;
  statusEndpoint?: string;
  authHeader?: string;
  chains: readonly CrossChain[];
  assets: readonly string[];
  feeSourceUrl: string;
  feeSourceReadAtPt: string;
  feeNote: string;
  timeSource: string;
}

export const CROSS_CHAIN_BRIDGES: readonly CrossChainBridge[] = [
  {
    id: 'zerox',
    name: '0x Cross-Chain API',
    docsUrl: ZEROX_URL,
    docsReadAtPt: DOC_READ,
    envNames: ['ZEROEX_API_KEY'],
    keyStatus: 'NEEDS_KEY',
    quoteEndpoint: 'https://api.0x.org/cross-chain/quotes',
    statusEndpoint: 'https://api.0x.org/cross-chain/status',
    authHeader: '0x-api-key',
    chains: ['ethereum', 'base', 'arbitrum', 'solana'],
    assets: ['WETH', 'USDC', 'SOL'],
    feeSourceUrl: ZEROX_COSTS_URL,
    feeSourceReadAtPt: DOC_READ_AUX,
    feeNote:
      '0x quotes fees.zeroExFee, fees.integratorFees, fees.bridgeNativeFee and internal bridge fees inside buyAmount; the live quote is the only fee source and no fee is invented.',
    timeSource: 'Live quote estimatedTimeSeconds from getQuotes; docs say seconds to minutes.',
  },
  {
    id: 'across',
    name: 'Across API',
    docsUrl: 'https://docs.across.to/introduction/quickstart',
    docsReadAtPt: '2026-12-28 21:00 PST',
    envNames: ['ACROSS_API_KEY'],
    keyStatus: 'NEEDS_KEY',
    quoteEndpoint: 'https://api.across.to/v1/quotes',
    statusEndpoint: 'https://api.across.to/v1/transfers/{orderId}',
    authHeader: 'Authorization: Bearer ACROSS_API_KEY',
    chains: ['ethereum', 'base', 'arbitrum'],
    assets: ['WETH', 'USDC'],
    feeSourceUrl: 'https://docs.across.to/api-reference/v1/quotes/post',
    feeSourceReadAtPt: '2026-12-28 21:00 PST',
    feeNote:
      'Across fees come from the live quote fee.totalFee and fee.transferFee; the documented fee page publishes no fixed percent, so no percent is invented and the guide 0.06% example is not used as a fee.',
    timeSource: 'Live quote expectedFillTimeMs; docs speed page says typically 1-4 minutes for a fast fill.',
  },
  {
    id: 'chainflip',
    name: 'Chainflip swap backend (SDK default)',
    docsUrl: 'https://docs.chainflip.io/brokers/javascript-sdk/functions',
    docsReadAtPt: '2026-12-28 20:59 PST',
    envNames: [],
    keyStatus: 'NO_KEY_REQUIRED',
    quoteEndpoint: 'https://chainflip-swap.chainflip.io/v2/quote',
    chains: ['ethereum', 'arbitrum', 'solana'],
    assets: ['ETH on Ethereum and Arbitrum', 'USDC on Ethereum, Arbitrum and Solana', 'SOL on Solana'],
    feeSourceUrl: CF_URL,
    feeSourceReadAtPt: DOC_READ,
    feeNote:
      'Chainflip charges a flat 0.10% swap fee per its pricing guide; the live quote includedFees and egressAmount are the fee used and no fee is invented.',
    timeSource: 'Live quote estimatedDurationSeconds and estimatedDurationsSeconds.',
  },
];

/** The 1.5x breakeven multiple from the Chainflip guide. */
export const BREAKEVEN_MULTIPLE = 1.5;
/** Inventory median settlement from arXiv 2501.17335. */
export const INVENTORY_SETTLE_SECONDS = 9;
/** Bridge-based median settlement from arXiv 2501.17335. */
export const BRIDGE_SETTLE_SECONDS = 242;
/** Operator slippage assumption shared with the scout radar. */
export const CROSS_CHAIN_SLIPPAGE_BPS = 30;
export const CROSS_CHAIN_SLIPPAGE_SOURCE = 'scout-radar SLIPPAGE_BPS 30 (operator assumption, not a measured value)';
/** Inventory needs real balances on each chain; the radar never moves or funds them. */
export const INVENTORY_FUNDS_NEED =
  'Inventory needs funds sitting on each chain (pre-positioned balances on both sides); that is a Chenzo money decision, not something this radar does.';

/** Every ordered chain pair, both directions, across all four chains (12 routes). */
export function crossChainDirectedPairs(
  chains: readonly CrossChain[] = CROSS_CHAIN_CHAINS,
): { from: CrossChain; to: CrossChain; key: string }[] {
  const pairs: { from: CrossChain; to: CrossChain; key: string }[] = [];
  for (const from of chains) {
    for (const to of chains) {
      if (from === to) continue;
      pairs.push({ from, to, key: `${from}->${to}` });
    }
  }
  return pairs;
}

/** All cost terms for one cross-chain route. A missing term is FAILED, never zero. */
export interface CrossChainCosts {
  sizeUsd: number;
  grossSpreadBps: number;
  bridgeFeeBps: number;
  bridgeFixedUsd: number;
  dexFeeBps: number;
  slippageBps: number;
  gasOriginUsd: number;
  gasDestinationUsd: number;
}

export interface CrossChainPricing {
  breakevenSpreadBps: number;
  marginBps: number;
  multipleOfBreakeven: number | null;
  netUsd: number;
  gasTotalUsd: number;
  totalFeeUsd: number;
  slippageUsd: number;
  shot: boolean;
  verdictReason: string;
}

export type CrossChainPriceResult =
  | { ok: true; pricing: CrossChainPricing }
  | { ok: false; reason: string };

function finite(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value);
}

function round(value: number, decimals = 6): number {
  const factor = 10 ** decimals;
  return Math.round(value * factor) / factor;
}

/**
 * Prices one cross-chain route with the Chainflip breakeven formula:
 * breakeven spread bps = bridge fee bps + DEX fee bps + slippage bps
 *   + (gas on both chains + fixed bridge fee) / size * 10,000.
 * Net is the gross spread minus every cost term. A shot needs net above zero
 * and gross spread at least 1.5 times breakeven. A missing, non-finite or
 * negative cost returns FAILED with the reason and never a zero.
 */
export function priceCrossChainRoute(input: CrossChainCosts): CrossChainPriceResult {
  const terms: ReadonlyArray<readonly [keyof CrossChainCosts, number]> = [
    ['sizeUsd', input.sizeUsd],
    ['grossSpreadBps', input.grossSpreadBps],
    ['bridgeFeeBps', input.bridgeFeeBps],
    ['bridgeFixedUsd', input.bridgeFixedUsd],
    ['dexFeeBps', input.dexFeeBps],
    ['slippageBps', input.slippageBps],
    ['gasOriginUsd', input.gasOriginUsd],
    ['gasDestinationUsd', input.gasDestinationUsd],
  ];
  const missing = terms.filter(([, value]) => !finite(value)).map(([name]) => name);
  if (missing.length > 0) return { ok: false, reason: `cross-chain cost term(s) missing or not finite: ${missing.join(', ')}` };
  if (input.sizeUsd <= 0) return { ok: false, reason: `trade size ${input.sizeUsd} must be above zero` };
  const nonNegative: ReadonlyArray<readonly [keyof CrossChainCosts, number]> = [
    ['bridgeFeeBps', input.bridgeFeeBps],
    ['bridgeFixedUsd', input.bridgeFixedUsd],
    ['dexFeeBps', input.dexFeeBps],
    ['slippageBps', input.slippageBps],
    ['gasOriginUsd', input.gasOriginUsd],
    ['gasDestinationUsd', input.gasDestinationUsd],
  ];
  const negative = nonNegative.filter(([, value]) => value < 0).map(([name]) => name);
  if (negative.length > 0) return { ok: false, reason: `cross-chain cost term(s) negative: ${negative.join(', ')}` };

  const gasTotalUsd = input.gasOriginUsd + input.gasDestinationUsd;
  const variableFeeUsd = (input.sizeUsd * (input.bridgeFeeBps + input.dexFeeBps)) / 10_000;
  const slippageUsd = (input.sizeUsd * input.slippageBps) / 10_000;
  const totalFeeUsd = variableFeeUsd + input.bridgeFixedUsd;
  const grossUsd = (input.sizeUsd * input.grossSpreadBps) / 10_000;
  const breakevenSpreadBps =
    input.bridgeFeeBps +
    input.dexFeeBps +
    input.slippageBps +
    ((gasTotalUsd + input.bridgeFixedUsd) / input.sizeUsd) * 10_000;
  const marginBps = input.grossSpreadBps - breakevenSpreadBps;
  const netUsd = grossUsd - variableFeeUsd - input.bridgeFixedUsd - slippageUsd - gasTotalUsd;
  const multipleOfBreakeven = breakevenSpreadBps > 0 ? input.grossSpreadBps / breakevenSpreadBps : null;
  const clearsNet = netUsd > 0;
  const clearsMultiple =
    breakevenSpreadBps > 0
      ? input.grossSpreadBps >= BREAKEVEN_MULTIPLE * breakevenSpreadBps
      : grossUsd > 0 && clearsNet;
  const shot = clearsNet && clearsMultiple;
  let verdictReason: string;
  if (shot) {
    verdictReason = `SHOT: gross spread ${round(input.grossSpreadBps, 4)} bps is ${multipleOfBreakeven === null ? 'above' : `${round(multipleOfBreakeven, 4)}x`} the ${round(breakevenSpreadBps, 4)} bps breakeven and net is $${round(netUsd, 6)}`;
  } else if (!clearsNet) {
    verdictReason = `NO SHOT: net $${round(netUsd, 6)} is not above zero after bridge, DEX, slippage and gas on both chains`;
  } else {
    verdictReason = `NO SHOT: gross spread ${round(input.grossSpreadBps, 4)} bps is under ${BREAKEVEN_MULTIPLE}x the ${round(breakevenSpreadBps, 4)} bps breakeven`;
  }
  return {
    ok: true,
    pricing: {
      breakevenSpreadBps: round(breakevenSpreadBps, 4),
      marginBps: round(marginBps, 4),
      multipleOfBreakeven: multipleOfBreakeven === null ? null : round(multipleOfBreakeven, 4),
      netUsd: round(netUsd, 8),
      gasTotalUsd: round(gasTotalUsd, 8),
      totalFeeUsd: round(totalFeeUsd, 8),
      slippageUsd: round(slippageUsd, 8),
      shot,
      verdictReason,
    },
  };
}

export interface CrossChainExecutionInput {
  bridgeSeconds: number | null;
  livePriceRiskBps: number | null;
  marginBps: number | null;
  netUsd: number | null;
  shot: boolean;
}

export interface CrossChainExecutionComparison {
  fits: 'BRIDGE' | 'INVENTORY' | 'UNKNOWN';
  faster: 'INVENTORY' | 'UNKNOWN';
  reason: string;
  inventoryNeed: string;
}

/**
 * Compares inventory-based and bridge-based execution from the measured
 * bridge time and the bridge's own live price-risk tolerance. Bridge-based
 * fits only when the route is a shot and its margin covers the live price
 * risk; otherwise inventory fits (faster at 9 s median but needs funds sitting
 * on each chain, a Chenzo decision). Missing time or price risk is UNKNOWN.
 */
export function compareCrossChainExecution(input: CrossChainExecutionInput): CrossChainExecutionComparison {
  const inventoryNeed = INVENTORY_FUNDS_NEED;
  if (!finite(input.bridgeSeconds) || input.bridgeSeconds <= 0) {
    return {
      fits: 'UNKNOWN',
      faster: 'UNKNOWN',
      reason: 'cannot compare execution: measured bridge time is FAILED or missing; inventory needs funds sitting on each chain',
      inventoryNeed,
    };
  }
  if (!finite(input.livePriceRiskBps) || input.livePriceRiskBps < 0) {
    return {
      fits: 'UNKNOWN',
      faster: input.bridgeSeconds > INVENTORY_SETTLE_SECONDS ? 'INVENTORY' : 'UNKNOWN',
      reason: `cannot compare execution: live price risk is FAILED or missing; measured bridge time is ${input.bridgeSeconds} s against the ${INVENTORY_SETTLE_SECONDS} s inventory median; inventory needs funds sitting on each chain`,
      inventoryNeed,
    };
  }
  if (!finite(input.marginBps) || !finite(input.netUsd)) {
    return {
      fits: 'UNKNOWN',
      faster: input.bridgeSeconds > INVENTORY_SETTLE_SECONDS ? 'INVENTORY' : 'UNKNOWN',
      reason: `cannot compare execution: route margin or net is FAILED or missing; measured bridge time is ${input.bridgeSeconds} s and live price risk is ${input.livePriceRiskBps} bps`,
      inventoryNeed,
    };
  }
  const faster: 'INVENTORY' | 'UNKNOWN' = input.bridgeSeconds > INVENTORY_SETTLE_SECONDS ? 'INVENTORY' : 'UNKNOWN';
  if (input.shot && input.netUsd > 0 && input.marginBps >= input.livePriceRiskBps) {
    return {
      fits: 'BRIDGE',
      faster,
      reason: `BRIDGE fits: measured bridge time ${input.bridgeSeconds} s and live price risk ${input.livePriceRiskBps} bps are inside the ${round(input.marginBps, 4)} bps margin with positive net; inventory is faster at ${INVENTORY_SETTLE_SECONDS} s median (arXiv 2501.17335) but needs funds sitting on each chain`,
      inventoryNeed,
    };
  }
  return {
    fits: 'INVENTORY',
    faster,
    reason: `INVENTORY fits: measured bridge time ${input.bridgeSeconds} s is slower than the ${INVENTORY_SETTLE_SECONDS} s inventory median (arXiv 2501.17335 bridge-based median ${BRIDGE_SETTLE_SECONDS} s), and the ${round(input.marginBps, 4)} bps margin does not cover the ${input.livePriceRiskBps} bps live price risk with a shot route; inventory needs funds sitting on each chain`,
    inventoryNeed,
  };
}

/** Live price and gas read for one chain. A failed read has null numbers and a reason. */
export interface CrossChainPriceRead {
  chain: CrossChain;
  asset: string | null;
  referencePriceUsd: number | null;
  buyPriceUsd: number | null;
  sellPriceUsd: number | null;
  dexFeeBps: number | null;
  gasUsd: number | null;
  readAtUtc: string | null;
  detail: string;
}

/** One bridge provider's quote attempt for one directed chain pair. */
export interface CrossChainBridgeQuoteRow {
  bridge: CrossChainBridgeId;
  from: CrossChain;
  to: CrossChain;
  asset: string;
  ok: boolean;
  feeBps: number | null;
  bridgeFixedUsd: number | null;
  feeUsd: number | null;
  estimatedSeconds: number | null;
  livePriceRiskBps: number | null;
  reason?: string;
  readAtUtc?: string;
}

export interface CrossChainRouteInput {
  sizeUsd: number;
  reads: readonly CrossChainPriceRead[];
  bridgeQuotes: readonly CrossChainBridgeQuoteRow[];
  slippageBps?: number;
  readAtPt: string;
}

export interface CrossChainRouteProvider {
  bridge: CrossChainBridgeId;
  ok: boolean;
  feeBps: number | null;
  estimatedSeconds: number | null;
  livePriceRiskBps: number | null;
  reason?: string;
}

/** One directed chain pair x bridge result with every cost term and the shot verdict. */
export interface CrossChainRoute {
  key: string;
  from: CrossChain;
  to: CrossChain;
  asset: string | null;
  status: 'OK' | 'FAILED';
  reason?: string;
  grossSpreadBps: number | null;
  executableGrossBps: number | null;
  bridge: CrossChainBridgeId | null;
  bridgeFeeUsd: number | null;
  bridgeFeeBps: number | null;
  bridgeFixedUsd: number | null;
  dexFeeBps: number | null;
  slippageBps: number;
  gasOriginUsd: number | null;
  gasDestinationUsd: number | null;
  gasTotalUsd: number | null;
  netUsd: number | null;
  breakevenSpreadBps: number | null;
  marginBps: number | null;
  multipleOfBreakeven: number | null;
  shot: boolean;
  verdictReason: string;
  execution: CrossChainExecutionComparison | null;
  providers: CrossChainRouteProvider[];
}

export interface CrossChainGap {
  route: string;
  bridge: string;
  reason: string;
}

export interface CrossChainRouteReport {
  readAtPt: string;
  sizeUsd: number;
  routesTested: number;
  priced: number;
  passed: number;
  best: { key: string; netUsd: number; grossSpreadBps: number; breakevenSpreadBps: number; marginBps: number; shot: boolean } | null;
  gaps: CrossChainGap[];
  executionNote: string;
  routes: CrossChainRoute[];
}

function commonAsset(from: CrossChain, to: CrossChain): string | null {
  if (from !== 'solana' && to !== 'solana') return 'WETH';
  return null;
}

/**
 * Builds both directions of every chain pair, prices each one with the
 * breakeven formula, names every bridge provider row and every gap, and picks
 * the best net route. A route with no common live price pair, a failed chain
 * read or no live bridge quote is FAILED with the reason, never zero.
 */
export function buildCrossChainRouteReport(input: CrossChainRouteInput): CrossChainRouteReport {
  const slippageBps = finite(input.slippageBps) && input.slippageBps >= 0 ? input.slippageBps : CROSS_CHAIN_SLIPPAGE_BPS;
  const reads = new Map<CrossChain, CrossChainPriceRead>(input.reads.map((read) => [read.chain, read]));
  const routes: CrossChainRoute[] = [];
  const gaps: CrossChainGap[] = [];
  for (const { from, to, key } of crossChainDirectedPairs()) {
    const asset = commonAsset(from, to);
    const providers = input.bridgeQuotes
      .filter((row) => row.from === from && row.to === to)
      .map((row) => ({
        bridge: row.bridge,
        ok: row.ok,
        feeBps: row.feeBps,
        estimatedSeconds: row.estimatedSeconds,
        livePriceRiskBps: row.livePriceRiskBps,
        ...(row.reason === undefined ? {} : { reason: row.reason }),
      }));
    const base: CrossChainRoute = {
      key,
      from,
      to,
      asset,
      status: 'FAILED',
      grossSpreadBps: null,
      executableGrossBps: null,
      bridge: null,
      bridgeFeeUsd: null,
      bridgeFeeBps: null,
      bridgeFixedUsd: null,
      dexFeeBps: null,
      slippageBps,
      gasOriginUsd: null,
      gasDestinationUsd: null,
      gasTotalUsd: null,
      netUsd: null,
      breakevenSpreadBps: null,
      marginBps: null,
      multipleOfBreakeven: null,
      shot: false,
      verdictReason: 'FAILED',
      execution: null,
      providers,
    };
    const fail = (reason: string): void => {
      const route = { ...base, reason, verdictReason: `FAILED: ${reason}` };
      routes.push(route);
      gaps.push({ route: key, bridge: 'all', reason });
      for (const row of input.bridgeQuotes.filter((item) => item.from === from && item.to === to && !item.ok)) {
        gaps.push({ route: key, bridge: row.bridge, reason: row.reason ?? 'bridge quote FAILED without a reason' });
      }
    };
    if (asset === null) {
      fail(
        `no common same-asset live price pair across ${from} and ${to}: SOL/USDC is quoted on Solana only and WETH/USDC on the EVM chains; a bridge quote alone cannot prove a spread`,
      );
      continue;
    }
    const origin = reads.get(from);
    const destination = reads.get(to);
    if (origin === undefined || origin.referencePriceUsd === null || origin.dexFeeBps === null || origin.gasUsd === null) {
      fail(`origin chain ${from} read FAILED: ${origin?.detail ?? 'no live price read'}`);
      continue;
    }
    if (
      destination === undefined ||
      destination.referencePriceUsd === null ||
      destination.dexFeeBps === null ||
      destination.gasUsd === null
    ) {
      fail(`destination chain ${to} read FAILED: ${destination?.detail ?? 'no live price read'}`);
      continue;
    }
    if (origin.referencePriceUsd <= 0 || destination.referencePriceUsd <= 0) {
      fail(`reference price for ${asset} is not positive on ${from} or ${to}`);
      continue;
    }
    const okQuotes = input.bridgeQuotes
      .filter((row) => row.from === from && row.to === to && row.ok)
      .sort((a, b) => (a.feeUsd ?? Number.POSITIVE_INFINITY) - (b.feeUsd ?? Number.POSITIVE_INFINITY));
    const quote = okQuotes[0];
    if (quote === undefined) {
      const why = providers.length > 0
        ? providers.map((row) => `${row.bridge}: ${row.reason ?? 'no live quote'}`).join('; ')
        : 'no bridge provider row for this pair';
      fail(`no live bridge quote for ${from}->${to}: ${why}`);
      continue;
    }
    if (!finite(quote.feeBps) || quote.feeBps < 0) {
      fail(`live ${quote.bridge} quote for ${from}->${to} has no usable fee bps`);
      continue;
    }
    const grossSpreadBps = ((destination.referencePriceUsd / origin.referencePriceUsd) - 1) * 10_000;
    const executableGrossBps =
      origin.buyPriceUsd !== null && destination.sellPriceUsd !== null && origin.buyPriceUsd > 0 && destination.sellPriceUsd > 0
        ? ((destination.sellPriceUsd / origin.buyPriceUsd) - 1) * 10_000
        : null;
    const bridgeFixedUsd = quote.bridgeFixedUsd ?? 0;
    const priced = priceCrossChainRoute({
      sizeUsd: input.sizeUsd,
      grossSpreadBps,
      bridgeFeeBps: quote.feeBps,
      bridgeFixedUsd,
      dexFeeBps: origin.dexFeeBps + destination.dexFeeBps,
      slippageBps,
      gasOriginUsd: origin.gasUsd,
      gasDestinationUsd: destination.gasUsd,
    });
    if (!priced.ok) {
      fail(priced.reason);
      continue;
    }
    const execution = compareCrossChainExecution({
      bridgeSeconds: quote.estimatedSeconds,
      livePriceRiskBps: quote.livePriceRiskBps,
      marginBps: priced.pricing.marginBps,
      netUsd: priced.pricing.netUsd,
      shot: priced.pricing.shot,
    });
    routes.push({
      ...base,
      status: 'OK',
      grossSpreadBps: round(grossSpreadBps, 4),
      executableGrossBps: executableGrossBps === null ? null : round(executableGrossBps, 4),
      bridge: quote.bridge,
      bridgeFeeUsd: quote.feeUsd,
      bridgeFeeBps: quote.feeBps,
      bridgeFixedUsd,
      dexFeeBps: origin.dexFeeBps + destination.dexFeeBps,
      gasOriginUsd: origin.gasUsd,
      gasDestinationUsd: destination.gasUsd,
      gasTotalUsd: priced.pricing.gasTotalUsd,
      netUsd: priced.pricing.netUsd,
      breakevenSpreadBps: priced.pricing.breakevenSpreadBps,
      marginBps: priced.pricing.marginBps,
      multipleOfBreakeven: priced.pricing.multipleOfBreakeven,
      shot: priced.pricing.shot,
      verdictReason: priced.pricing.verdictReason,
      execution,
    });
  }
  const pricedRoutes = routes.filter((route) => route.status === 'OK' && route.netUsd !== null);
  let bestRoute: CrossChainRoute | null = null;
  for (const route of pricedRoutes) {
    if (bestRoute === null || (route.netUsd ?? Number.NEGATIVE_INFINITY) > (bestRoute.netUsd ?? Number.NEGATIVE_INFINITY)) bestRoute = route;
  }
  return {
    readAtPt: input.readAtPt,
    sizeUsd: input.sizeUsd,
    routesTested: routes.length,
    priced: pricedRoutes.length,
    passed: routes.filter((route) => route.shot).length,
    best:
      bestRoute === null
        ? null
        : {
            key: bestRoute.key,
            netUsd: bestRoute.netUsd ?? 0,
            grossSpreadBps: bestRoute.grossSpreadBps ?? 0,
            breakevenSpreadBps: bestRoute.breakevenSpreadBps ?? 0,
            marginBps: bestRoute.marginBps ?? 0,
            shot: bestRoute.shot,
          },
    gaps,
    executionNote: INVENTORY_FUNDS_NEED,
    routes,
  };
}

/** Required claim ids the validator must find. */
export const REQUIRED_CROSS_CHAIN_CLAIMS = [
  'chainflip-fee',
  'stargate-fee',
  'across-fee-example',
  'breakeven-example-result',
  'skip-multiple',
  'arxiv-trades',
  'arxiv-volume',
  'arxiv-inventory-share',
  'arxiv-inventory-settle',
  'arxiv-bridge-settle',
] as const;

export interface CrossChainRegistryValidation {
  ok: boolean;
  problems: string[];
  counts: {
    sources: number;
    failedDocs: number;
    claims: number;
    bridges: number;
    directedRoutes: number;
  };
}

const PT_STAMP = /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}(:\d{2})? PST$/;
const HTTPS = /^https:\/\/\S+$/;

/**
 * Fails loud on a source without an https URL or California read time, a
 * FAILED page without a reason, a claim without a value/source/time, a
 * required claim missing, a bridge with the wrong env name or endpoint, a
 * Chainflip Base claim, an Across Solana claim, or a missing directed route.
 */
export function validateCrossChainRegistry(input: {
  sources?: readonly CrossChainSource[];
  failedDocs?: readonly CrossChainSource[];
  claims?: readonly CrossChainClaim[];
  bridges?: readonly CrossChainBridge[];
} = {}): CrossChainRegistryValidation {
  const sources = input.sources ?? CROSS_CHAIN_SOURCES;
  const failedDocs = input.failedDocs ?? CROSS_CHAIN_FAILED_DOC_READS;
  const claims = input.claims ?? CROSS_CHAIN_CLAIMS;
  const bridges = input.bridges ?? CROSS_CHAIN_BRIDGES;
  const problems: string[] = [];
  const sourceIds = new Set<string>();
  for (const source of sources) {
    if (sourceIds.has(source.id)) problems.push(`source id ${source.id} is duplicated`);
    sourceIds.add(source.id);
    if (!HTTPS.test(source.url)) problems.push(`source ${source.id} URL must be https: ${source.url}`);
    if (!PT_STAMP.test(source.readAtPt)) problems.push(`source ${source.id} readAtPt must be a California PST time: ${JSON.stringify(source.readAtPt)}`);
    if (source.status === 'READ' && source.note.trim() === '') problems.push(`source ${source.id} is READ but has no note`);
    if (source.status === 'FAILED' && !(source.reason ?? '').startsWith('FAILED:')) {
      problems.push(`source ${source.id} is FAILED without a FAILED: reason`);
    }
  }
  for (const required of ['chainflip-pricing', '0x-cross-chain-api', 'arxiv-2501-17335', 'emergentmind-cross-chain']) {
    if (!sourceIds.has(required)) problems.push(`required source ${required} is missing`);
  }
  for (const doc of failedDocs) {
    if (doc.status !== 'FAILED') problems.push(`failed doc row ${doc.url} must have status FAILED`);
    if (!(doc.reason ?? '').startsWith('FAILED:')) problems.push(`failed doc row ${doc.url} must give a FAILED: reason`);
    if (!PT_STAMP.test(doc.readAtPt)) problems.push(`failed doc row ${doc.url} must carry a California PST read time`);
    if (!HTTPS.test(doc.url)) problems.push(`failed doc row ${doc.url} URL must be https`);
  }
  const claimIds = new Set<string>();
  for (const item of claims) {
    if (claimIds.has(item.id)) problems.push(`claim id ${item.id} is duplicated`);
    claimIds.add(item.id);
    if (item.claim.trim() === '' || item.value.trim() === '' || item.unit.trim() === '') problems.push(`claim ${item.id} must carry a claim, a value and a unit`);
    if (!HTTPS.test(item.sourceUrl)) problems.push(`claim ${item.id} source URL must be https`);
    if (!PT_STAMP.test(item.readAtPt)) problems.push(`claim ${item.id} readAtPt must be a California PST time`);
    if (item.bound.trim() === '') problems.push(`claim ${item.id} must carry its bound or note`);
  }
  for (const required of REQUIRED_CROSS_CHAIN_CLAIMS) {
    if (!claimIds.has(required)) problems.push(`required claim ${required} is missing`);
  }
  const bridgeIds = new Set<string>();
  for (const bridge of bridges) {
    if (bridgeIds.has(bridge.id)) problems.push(`bridge id ${bridge.id} is duplicated`);
    bridgeIds.add(bridge.id);
    if (!HTTPS.test(bridge.docsUrl)) problems.push(`bridge ${bridge.id} docs URL must be https`);
    if (!PT_STAMP.test(bridge.docsReadAtPt)) problems.push(`bridge ${bridge.id} docs readAtPt must be a California PST time`);
    if (!HTTPS.test(bridge.quoteEndpoint)) problems.push(`bridge ${bridge.id} quote endpoint must be https`);
    if (!HTTPS.test(bridge.feeSourceUrl)) problems.push(`bridge ${bridge.id} fee source URL must be https`);
    if (!PT_STAMP.test(bridge.feeSourceReadAtPt)) problems.push(`bridge ${bridge.id} fee source readAtPt must be a California PST time`);
    if (bridge.feeNote.trim() === '') problems.push(`bridge ${bridge.id} has no fee note`);
    if (bridge.timeSource.trim() === '') problems.push(`bridge ${bridge.id} has no time source`);
    if (bridge.chains.length === 0) problems.push(`bridge ${bridge.id} names no supported chain`);
    for (const chain of bridge.chains) {
      if (!CROSS_CHAIN_CHAINS.includes(chain)) problems.push(`bridge ${bridge.id} names unknown chain ${chain}`);
    }
    if (bridge.keyStatus === 'NEEDS_KEY' && bridge.envNames.length === 0) problems.push(`bridge ${bridge.id} is NEEDS_KEY without an env name`);
    if (bridge.keyStatus === 'NO_KEY_REQUIRED' && bridge.envNames.length > 0) problems.push(`bridge ${bridge.id} is NO_KEY_REQUIRED but names env ${bridge.envNames.join(', ')}`);
  }
  const zeroEx = bridges.find((bridge) => bridge.id === 'zerox');
  if (zeroEx === undefined) problems.push('0x bridge row is missing');
  else {
    if (JSON.stringify(zeroEx.envNames) !== JSON.stringify(['ZEROEX_API_KEY'])) problems.push(`0x bridge must read only ZEROEX_API_KEY, got ${JSON.stringify(zeroEx.envNames)}`);
    if (zeroEx.quoteEndpoint !== 'https://api.0x.org/cross-chain/quotes') problems.push('0x quote endpoint must be https://api.0x.org/cross-chain/quotes per docs');
    if (zeroEx.statusEndpoint !== 'https://api.0x.org/cross-chain/status') problems.push('0x status endpoint must be https://api.0x.org/cross-chain/status per docs');
    for (const chain of CROSS_CHAIN_CHAINS) {
      if (!zeroEx.chains.includes(chain)) problems.push(`0x bridge must cover ${chain} per docs`);
    }
  }
  const across = bridges.find((bridge) => bridge.id === 'across');
  if (across === undefined) problems.push('Across bridge row is missing');
  else {
    if (JSON.stringify(across.envNames) !== JSON.stringify(['ACROSS_API_KEY'])) problems.push(`Across bridge must read only ACROSS_API_KEY, got ${JSON.stringify(across.envNames)}`);
    if (across.quoteEndpoint !== 'https://api.across.to/v1/quotes') problems.push('Across quote endpoint must be https://api.across.to/v1/quotes per docs');
    if (across.chains.includes('solana')) problems.push('Across docs mark Solana unsupported; the bridge row must not claim solana');
  }
  const chainflip = bridges.find((bridge) => bridge.id === 'chainflip');
  if (chainflip === undefined) problems.push('Chainflip bridge row is missing');
  else {
    if (chainflip.envNames.length !== 0) problems.push('Chainflip public quote backend is keyless; envNames must be empty');
    if (!chainflip.quoteEndpoint.startsWith('https://chainflip-swap.chainflip.io/')) problems.push('Chainflip endpoint must be the official SDK backend host');
    if (chainflip.chains.includes('base')) problems.push('Chainflip docs do not list Base; the bridge row must not claim base');
  }
  const pairs = crossChainDirectedPairs();
  if (pairs.length !== 12) problems.push(`directed route table must hold 12 routes, got ${pairs.length}`);
  if (new Set(pairs.map((pair) => pair.key)).size !== pairs.length) problems.push('directed route keys are duplicated');
  return {
    ok: problems.length === 0,
    problems,
    counts: {
      sources: sources.length,
      failedDocs: failedDocs.length,
      claims: claims.length,
      bridges: bridges.length,
      directedRoutes: pairs.length,
    },
  };
}

