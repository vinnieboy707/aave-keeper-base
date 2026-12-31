// PURPOSE: Cross-chain arbitrage pricing for the scout radar (read-only math).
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
  /** Set when this source is the peer-reviewed or duplicate version of another source. */
  sameWorkAs?: string;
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
  {
    id: 'thorchain-arbitrageurs',
    title: 'THORChain docs, Arbitrageurs',
    url: 'https://docs.thorchain.org/technical-documentation/understanding-thorchain/roles/trading',
    status: 'READ',
    readAtPt: '2026-12-28 22:49 PST',
    note:
      'Pool prices are set by arbitrage, not oracles. A trade closes 40% to 50% of the imbalance, then repeats in a cascade as the price moves; profit lands near the average of the before and after price. Slip example: $1.20 pool to $1.00 external, realized $1.10, 10% vs external. The page states no fee number, so the THORChain venue check keeps fee FAILED and never calls a route profitable.',
  },
  {
    id: 'dexanalytics-cross-chain-tldr',
    title: 'DEX Analytics TLDR, Cross-Chain Arbitrage (Christof Ferreira Torres)',
    url: 'https://dexanalytics.org/research/tldr/cross-chain-arbitrage',
    status: 'READ',
    readAtPt: '2026-12-28 22:49 PST',
    note:
      'TLDR for simulated profitable cross-chain paths on Arbitrum, Base and Optimism in November 2024: 108.9 MB single-chain and 156.7 MB cross-chain result datasets. Public precomputed JSON results are downloadable free from GitHub tivas-g/Torres_Shared_Sequencing_Arbitrage or the linked Drive folder; the raw event pipeline needs an Allium key (recorded gap). One GitHub result file, cross_chain_profitable_paths_5.json, downloaded HTTP 200 at 5,905,114 bytes and parsed to 3,199 records with a raw JSON stream decoder at 2026-12-28 22:50 PST.',
  },
  {
    id: 'kucoin-cross-chain-arbitrage',
    title: 'KuCoin Knowledge Base, What Is Cross-Chain Arbitrage in Crypto',
    url: 'https://www.kucoin.com/knowledge-base/Analysis/what-is-cross-chain-arbitrage-in-crypto',
    status: 'READ',
    readAtPt: '2026-12-28 22:49 PST',
    note:
      'Cost formula: sell price minus buy price, minus gas on both chains, bridge fee and slippage. Says $500 to $1,000 minimum trade size on low-fee chains, and uses a 20-minute bridge example. The $500 low bound is the radar minimum; the $1,000 high bound is the recommended minimum.',
  },
  {
    id: 'acm-pomacs-3771566',
    title: 'ACM POMACS 10.1145/3771566, Cross-Chain Arbitrage: The Next Frontier of MEV in Decentralized Finance',
    url: 'https://dl.acm.org/doi/10.1145/3771566',
    status: 'READ',
    readAtPt: '2026-12-28 22:49 PST',
    sameWorkAs: 'arxiv-2501-17335',
    note:
      'Peer-reviewed POMACS version of arXiv 2501.17335 (same title and same dataset): 242,535 arbitrages, $868.64M volume, September 2023 to August 2024, nine chains, 66.96% pre-positioned inventory at 9 s against 242 s bridge settlement, five largest addresses over half. Treated as the same work as arXiv 2501.17335, not a separate study.',
  },
  {
    id: 'genesis-arbitrage-education',
    title: 'Genesis Arbitrage education index',
    url: 'https://genesisarbitrage.com/en/education',
    status: 'READ',
    readAtPt: '2026-12-28 22:52 PST',
    note:
      'Free course with 7 sections, 25 lessons and a 56-term glossary, from arbitrage basics to cross-chain and CEX-DEX. Index page only; no numeric strategy claim is used from it.',
  },
  {
    id: 'binance-square-arbitrage-ways',
    title: 'Binance Square, What are the common ways of arbitrage?',
    url: 'https://www.binance.com/en/square/post/3564939853210',
    status: 'READ',
    readAtPt: '2026-12-28 22:52 PST',
    note:
      'Two methods: DEX-CEX price gaps and funding-rate gaps. RPC lag, priority fee and gas eat the gap; worked 2 SOL example with a 0.0034 SOL gap and 8-hour 0.17% funding. Listed as future Chenzo items outside EVM flash loans.',
  },
  {
    id: 'spreadscan-cex-dex',
    title: 'SpreadScan CEX-DEX live page',
    url: 'https://spreadscan.com/cex-dex?lang=en',
    status: 'READ',
    readAtPt: '2026-12-28 22:52 PST',
    note:
      'Live CEX vs DEX spread table shape: gross spread, fee-adjusted spread, $10,000 estimate, gas cost per chain. Read showed 8 signals in 24 h with a 43.1-minute average and DEX source temporarily unavailable (table No data yet, snapshot 2026-12-19 18:00 UTC, 30 s refresh). The radar copies the shape and keeps rows empty and FAILED; no CEX feed is invented.',
  },
  {
    id: 'hummingbot-arbitrage-executor',
    title: 'Hummingbot docs, ArbitrageExecutor',
    url: 'https://hummingbot.org/strategies/v2-strategies/executors/arbitrage-executor/',
    status: 'READ',
    readAtPt: '2026-12-28 22:52 PST',
    note:
      'Pre-check: validate the pair, check balances on both venues, execute only above min_profitability after costs. Example 2 markets, order 50 base asset, min_profitability 0.004 (40 bps). Wired as the Hummingbot pre-check before the send gate; the send gate stays SHADOW, open:false and sends:false.',
  },
  {
    id: 'arxiv-2507-08302',
    title: 'arXiv 2507.08302v1, arbitrage block and gas study',
    url: 'https://arxiv.org/html/2507.08302v1',
    status: 'READ',
    readAtPt: '2026-12-28 22:52 PST',
    note:
      'Over 96.5% of blocks have no arbitrage, an opportunity lasts about 1.5 blocks (44.3-block no-arb duration), first mover wins, and 82.971% of arbitrage swaps paid less gas than gross return. Used for the scanner cadence argument and the small-bot edge list.',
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
  {
    id: 'spreadscan-dex-source-down',
    title: 'SpreadScan CEX-DEX live DEX source',
    url: 'https://spreadscan.com/cex-dex?lang=en',
    status: 'FAILED',
    readAtPt: '2026-12-28 22:52 PST',
    note: 'Live table DEX source',
    reason: 'FAILED: DEX source was temporarily unavailable on the page read at 2026-12-28 22:52 PST (table showed No data yet); no spread rows are invented and the table builder returns FAILED.',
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
const THOR_URL = 'https://docs.thorchain.org/technical-documentation/understanding-thorchain/roles/trading';
const DEXANALYTICS_URL = 'https://dexanalytics.org/research/tldr/cross-chain-arbitrage';
const DEXANALYTICS_RAW_URL = 'https://raw.githubusercontent.com/tivas-g/Torres_Shared_Sequencing_Arbitrage/main/results/simulation/cross_chain_profitable_paths/cross_chain_profitable_paths_5.json';
const KUCOIN_URL = 'https://www.kucoin.com/knowledge-base/Analysis/what-is-cross-chain-arbitrage-in-crypto';
const ACM_URL = 'https://dl.acm.org/doi/10.1145/3771566';
const GENESIS_URL = 'https://genesisarbitrage.com/en/education';
const BINANCE_URL = 'https://www.binance.com/en/square/post/3564939853210';
const SPREADSCAN_URL = 'https://spreadscan.com/cex-dex?lang=en';
const HUMMINGBOT_URL = 'https://hummingbot.org/strategies/v2-strategies/executors/arbitrage-executor/';
const ARXIV_2507_URL = 'https://arxiv.org/html/2507.08302v1';
const BATCH2_READ = '2026-12-28 22:49 PST';
const DATASET_READ = '2026-12-28 22:50 PST';
const BATCH3_READ = '2026-12-28 22:52 PST';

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
  claim('thorchain-rebalance-low', 'THORChain arbitrage trade closes this share of the pool imbalance at minimum', '40', 'percent', THOR_URL, BATCH2_READ, 'THORChain Arbitrageurs page: traders rebalance 40% to 50% of the imbalance.'),
  claim('thorchain-rebalance-high', 'THORChain arbitrage trade closes this share of the pool imbalance at maximum', '50', 'percent', THOR_URL, BATCH2_READ, 'THORChain Arbitrageurs page: 40% to 50% of the imbalance.'),
  claim('thorchain-rebalance-mid', 'THORChain cascade midpoint used by the radar', '45', 'percent', THOR_URL, BATCH2_READ, 'Midpoint of the stated 40% to 50% range; the radar accepts fractions in [0.40, 0.50] only.'),
  claim('thorchain-first-step-low', 'First step on a $100 imbalance at the low end', '40', 'USD', THOR_URL, BATCH2_READ, 'Worked example on the page: $40 to $50 closes, $50 to $60 remains.'),
  claim('thorchain-first-step-high', 'First step on a $100 imbalance at the high end', '50', 'USD', THOR_URL, BATCH2_READ, 'Worked example on the page: $50 to $60 remains for the next step.'),
  claim('thorchain-second-step-low', 'Next step on a $100 imbalance at the low end', '25', 'USD', THOR_URL, BATCH2_READ, 'Worked example on the page: next step $25 to $30.'),
  claim('thorchain-second-step-high', 'Next step on a $100 imbalance at the high end', '30', 'USD', THOR_URL, BATCH2_READ, 'Worked example on the page.'),
  claim('thorchain-infinite-share', 'Pool drain claimed on the infinite cascade example', '20', 'percent', THOR_URL, BATCH2_READ, 'Page states infinite steps cannot drain more than 20% of a pool.'),
  claim('thorchain-example-before', 'Worked slip example pool price before', '1.20', 'USD', THOR_URL, BATCH2_READ, 'Page example: pool $1.20, external $1.00.'),
  claim('thorchain-example-after', 'Worked slip example pool price after', '1.00', 'USD', THOR_URL, BATCH2_READ, 'Page example: after the trade the pool price equals external $1.00.'),
  claim('thorchain-example-realized', 'Realized price near the average of before and after', '1.10', 'USD', THOR_URL, BATCH2_READ, '($1.20 + $1.00) / 2 = $1.10; profit lands near the average.'),
  claim('thorchain-example-slip', 'Slip in the worked example against the before price', '833.33', 'bps', THOR_URL, BATCH2_READ, '($1.20 - $1.10) / $1.20 * 10,000 = 833.33 bps.'),
  claim('thorchain-example-profit', 'Profit in the worked example against the external price', '10', 'percent', THOR_URL, BATCH2_READ, '($1.10 - $1.00) / $1.00 = 10% before any pool fee.'),
  claim('dexanalytics-single-mb', 'Single-chain simulated profitable paths dataset size', '108.9', 'MB', DEXANALYTICS_URL, BATCH2_READ, 'TLDR page dataset description.'),
  claim('dexanalytics-cross-mb', 'Cross-chain simulated profitable paths dataset size', '156.7', 'MB', DEXANALYTICS_URL, BATCH2_READ, 'TLDR page dataset description.'),
  claim('dexanalytics-chains', 'Chains covered by the simulated profitable paths dataset', '3', 'chains', DEXANALYTICS_URL, BATCH2_READ, 'Arbitrum, Base and Optimism.'),
  claim('dexanalytics-month', 'Simulation month for the profitable paths dataset', 'Nov 2024', 'month', DEXANALYTICS_URL, BATCH2_READ, 'TLDR page states November 2024.'),
  claim('dexanalytics-github-bytes', 'Bytes in the free GitHub result file cross_chain_profitable_paths_5.json', '5905114', 'bytes', DEXANALYTICS_RAW_URL, DATASET_READ, 'HTTP 200 download from the public GitHub repo at 2026-12-28 22:50 PST; no key required.'),
  claim('dexanalytics-github-records', 'Records parsed from cross_chain_profitable_paths_5.json', '3199', 'records', DEXANALYTICS_RAW_URL, DATASET_READ, 'Parsed with a raw JSON stream decoder (the file is concatenated JSON, not one JSON array).'),
  claim('dexanalytics-github-profit', 'Total simulated profit in cross_chain_profitable_paths_5.json', '103971.63', 'USD', DEXANALYTICS_RAW_URL, DATASET_READ, 'Sum of the parsed simulated profit fields; simulation output, not live profit.'),
  claim('dexanalytics-legs-base', 'Base chain legs in the parsed result file', '3686', 'legs', DEXANALYTICS_RAW_URL, DATASET_READ, 'Parsed chain counts across the 3,199 records.'),
  claim('dexanalytics-legs-arbitrum', 'Arbitrum chain legs in the parsed result file', '5111', 'legs', DEXANALYTICS_RAW_URL, DATASET_READ, 'Parsed chain counts across the 3,199 records.'),
  claim('dexanalytics-legs-optimism', 'Optimism chain legs in the parsed result file', '917', 'legs', DEXANALYTICS_RAW_URL, DATASET_READ, 'Parsed chain counts across the 3,199 records.'),
  claim('kucoin-min-low', 'KuCoin says this is the minimum trade size on low-fee chains (lower bound)', '500', 'USD', KUCOIN_URL, BATCH2_READ, 'Page states $500 to $1,000 minimum on low-fee chains; the radar requires at least $500.'),
  claim('kucoin-min-high', 'KuCoin says this is the minimum trade size on low-fee chains (upper bound)', '1000', 'USD', KUCOIN_URL, BATCH2_READ, 'Page states $500 to $1,000 minimum; the radar names $1,000 as the recommended minimum.'),
  claim('kucoin-bridge-example', 'KuCoin worked bridge example time', '20', 'minutes', KUCOIN_URL, BATCH2_READ, 'Worked example on the page; not a live bridge time.'),
  claim('kucoin-cost-terms', 'KuCoin cost formula terms', '4', 'cost lines', KUCOIN_URL, BATCH2_READ, 'Sell minus buy, minus gas on both chains, bridge fee and slippage.'),
  claim('acm-same-work', 'ACM POMACS 10.1145/3771566 is the peer-reviewed version of', 'arXiv 2501.17335', 'same work', ACM_URL, BATCH2_READ, 'Same title and same one-year dataset; treated as one work, not a second study.'),
  claim('acm-trades', 'Executed arbitrages reported in POMACS', '242535', 'trades', ACM_URL, BATCH2_READ, 'Matches arXiv 2501.17335 abstract.'),
  claim('acm-volume', 'Arbitrage volume reported in POMACS', '868.64', 'million USD', ACM_URL, BATCH2_READ, 'Matches arXiv 2501.17335 abstract.'),
  claim('acm-chains', 'Chains in the POMACS study', '9', 'chains', ACM_URL, BATCH2_READ, 'Matches arXiv 2501.17335.'),
  claim('acm-pages', 'POMACS article page count', '33', 'pages', ACM_URL, BATCH2_READ, 'ACM DL metadata (article 51, volume 9, issue 3).'),
  claim('acm-published', 'POMACS publication date', '2025-12-02', 'date', ACM_URL, BATCH2_READ, 'ACM DL metadata; the underlying dataset period is September 2023 to August 2024.'),
  claim('genesis-sections', 'Genesis Arbitrage education course sections', '7', 'sections', GENESIS_URL, BATCH3_READ, 'Free education index page.'),
  claim('genesis-lessons', 'Genesis Arbitrage education course lessons', '25', 'lessons', GENESIS_URL, BATCH3_READ, 'Free education index page.'),
  claim('genesis-glossary', 'Genesis Arbitrage glossary terms', '56', 'terms', GENESIS_URL, BATCH3_READ, 'Free education index page.'),
  claim('genesis-price', 'Genesis Arbitrage course price', '0', 'USD', GENESIS_URL, BATCH3_READ, 'Index page states the course is free.'),
  claim('binance-methods', 'Arbitrage methods named by Binance Square', '2', 'methods', BINANCE_URL, BATCH3_READ, 'DEX-CEX price gaps and funding-rate gaps.'),
  claim('binance-funding-interval', 'Funding-rate interval in the worked example', '8', 'hours', BINANCE_URL, BATCH3_READ, 'Worked example on the Binance Square post.'),
  claim('binance-funding-rate', 'Funding rate in the worked example', '0.17', 'percent', BINANCE_URL, BATCH3_READ, 'Worked example; not a live funding rate.'),
  claim('binance-sol-size', 'Position size in the worked example', '2', 'SOL', BINANCE_URL, BATCH3_READ, 'Worked example on the Binance Square post.'),
  claim('binance-sol-gap', 'Price gap in the worked example', '0.0034', 'SOL', BINANCE_URL, BATCH3_READ, 'RPC lag, priority fee and gas eat this gap.'),
  claim('spreadscan-signals', 'Signals shown in the last 24 hours on the read', '8', 'signals', SPREADSCAN_URL, BATCH3_READ, 'Page snapshot read while the DEX source was unavailable.'),
  claim('spreadscan-average-minutes', 'Average signal duration on the read', '43.1', 'minutes', SPREADSCAN_URL, BATCH3_READ, 'Page snapshot read while the DEX source was unavailable.'),
  claim('spreadscan-estimate', 'Estimate trade size in the table shape', '10000', 'USD', SPREADSCAN_URL, BATCH3_READ, 'Column Estimate for $10,000.'),
  claim('spreadscan-refresh', 'Page refresh interval', '30', 'seconds', SPREADSCAN_URL, BATCH3_READ, 'Page footnote.'),
  claim('spreadscan-snapshot', 'Table snapshot timestamp on the read', '2026-12-19 18:00 UTC', 'timestamp', SPREADSCAN_URL, BATCH3_READ, 'Table showed No data yet; DEX source temporarily unavailable.'),
  claim('spreadscan-eth-gwei', 'SpreadScan Ethereum gas price sample', '0.07', 'gwei', SPREADSCAN_URL, BATCH3_READ, 'Per-chain gas table on the page; sample, not a live gas read.'),
  claim('spreadscan-eth-swap', 'SpreadScan Ethereum swap cost sample', '0.017', 'USD', SPREADSCAN_URL, BATCH3_READ, 'Per-chain gas table on the page.'),
  claim('spreadscan-bnb-swap', 'SpreadScan BNB Chain swap cost sample', '0.003', 'USD', SPREADSCAN_URL, BATCH3_READ, 'Per-chain gas table on the page (0.05 gwei).'),
  claim('spreadscan-polygon-gwei', 'SpreadScan Polygon gas price sample', '280', 'gwei', SPREADSCAN_URL, BATCH3_READ, 'Per-chain gas table on the page.'),
  claim('spreadscan-polygon-swap', 'SpreadScan Polygon swap cost sample', '0.003', 'USD', SPREADSCAN_URL, BATCH3_READ, 'Per-chain gas table on the page.'),
  claim('spreadscan-arbitrum-gwei', 'SpreadScan Arbitrum gas price sample', '0.02', 'gwei', SPREADSCAN_URL, BATCH3_READ, 'Per-chain gas table on the page.'),
  claim('spreadscan-arbitrum-swap', 'SpreadScan Arbitrum swap cost sample', '0.031', 'USD', SPREADSCAN_URL, BATCH3_READ, 'Per-chain gas table on the page.'),
  claim('spreadscan-optimism-swap', 'SpreadScan Optimism swap cost sample', '0', 'USD', SPREADSCAN_URL, BATCH3_READ, 'Per-chain gas table lists 0.00 gwei and $0.000.'),
  claim('spreadscan-avalanche-swap', 'SpreadScan Avalanche swap cost sample', '0.009', 'USD', SPREADSCAN_URL, BATCH3_READ, 'Per-chain gas table on the page (7.50 gwei).'),
  claim('spreadscan-base-gwei', 'SpreadScan Base gas price sample', '0.01', 'gwei', SPREADSCAN_URL, BATCH3_READ, 'Per-chain gas table on the page.'),
  claim('spreadscan-base-swap', 'SpreadScan Base swap cost sample', '0.002', 'USD', SPREADSCAN_URL, BATCH3_READ, 'Per-chain gas table on the page.'),
  claim('spreadscan-solana-fee', 'SpreadScan Solana cost sample per signature', '0.002', 'USD', SPREADSCAN_URL, BATCH3_READ, 'Per-chain gas table lists 5,000 lamports per signature.'),
  claim('hummingbot-markets', 'Hummingbot ArbitrageExecutor example markets', '2', 'markets', HUMMINGBOT_URL, BATCH3_READ, 'Example config.'),
  claim('hummingbot-order-size', 'Hummingbot ArbitrageExecutor example order size', '50', 'base asset', HUMMINGBOT_URL, BATCH3_READ, 'Example config.'),
  claim('hummingbot-min-profitability', 'Hummingbot min_profitability example', '0.004', 'ratio (40 bps)', HUMMINGBOT_URL, BATCH3_READ, 'Execute only above min_profitability after costs; default precheck floor is 40 bps.'),
  claim('hummingbot-precheck-steps', 'Hummingbot pre-check conditions', '3', 'conditions', HUMMINGBOT_URL, BATCH3_READ, 'Validate pair, check balances on both venues, execute only above min_profitability after costs.'),
  claim('arxiv-2507-empty-blocks', 'Share of blocks with no arbitrage', '96.5', 'percent (over)', ARXIV_2507_URL, BATCH3_READ, 'Paper abstract and block study.'),
  claim('arxiv-2507-lifetime', 'Opportunity lifetime', '1.5', 'blocks (about)', ARXIV_2507_URL, BATCH3_READ, 'Paper states first mover wins and the window lasts about 1.5 blocks.'),
  claim('arxiv-2507-no-arb-duration', 'Mean duration with no arbitrage', '44.3', 'blocks', ARXIV_2507_URL, BATCH3_READ, 'Paper block analysis.'),
  claim('arxiv-2507-gas-below-gross', 'Arbitrage swaps that paid less gas than gross return', '82.971', 'percent', ARXIV_2507_URL, BATCH3_READ, 'Paper gas table.'),
  claim('arxiv-2507-swap-size-below-optimal', 'Swaps with amount below the optimal size', '74.813', 'percent', ARXIV_2507_URL, BATCH3_READ, 'Paper gas and swap analysis.'),
  claim('arxiv-2507-swap-blocks', 'Blocks containing arbitrage swaps', '78980', 'blocks', ARXIV_2507_URL, BATCH3_READ, 'Paper block analysis.'),
  claim('arxiv-2507-arb-blocks', 'Blocks containing arbitrages', '8377', 'blocks', ARXIV_2507_URL, BATCH3_READ, 'Paper block analysis.'),
  claim('arxiv-2507-arb-blocks-no-swaps', 'Arbitrage blocks with no swaps inside them', '42.676', 'percent', ARXIV_2507_URL, BATCH3_READ, 'Paper block analysis.'),
  claim('arxiv-2507-arb-swaps', 'Arbitrage swaps studied', '5614', 'swaps', ARXIV_2507_URL, BATCH3_READ, 'Paper gas table.'),
  claim('arxiv-2507-fee', 'Pool fee tier in the study', '0.3', 'percent', ARXIV_2507_URL, BATCH3_READ, 'Paper study setup.'),
  claim('arxiv-2507-mode-gas', 'Mode gas used by arbitrage swaps', '107176', 'gas', ARXIV_2507_URL, BATCH3_READ, 'Paper gas table.'),
  claim('arxiv-2507-profitable-swaps', 'Profitable arbitrage swaps', '65.657', 'percent', ARXIV_2507_URL, BATCH3_READ, 'Paper gas table.'),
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
/** KuCoin: minimum trade size on low-fee chains is $500 to $1,000. */
export const KUCOIN_MIN_SIZE_USD_LOW = 500;
export const KUCOIN_MIN_SIZE_USD_HIGH = 1000;
export const KUCOIN_COST_FORMULA = 'sell minus buy, minus gas on both chains, minus bridge fee, minus slippage';
export const KUCOIN_MINIMUM_NOTE =
  'KuCoin says $500 to $1,000 minimum on low-fee chains; the radar requires at least $500 and names $1,000 as the recommended minimum.';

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

export interface CrossChainCostLines {
  grossUsd: number;
  gasBothChainsUsd: number;
  bridgeFeeUsd: number;
  dexFeeUsd: number;
  slippageUsd: number;
  netUsd: number;
}

export interface CrossChainPricing {
  breakevenSpreadBps: number;
  marginBps: number;
  multipleOfBreakeven: number | null;
  netUsd: number;
  gasTotalUsd: number;
  totalFeeUsd: number;
  slippageUsd: number;
  costLines: CrossChainCostLines;
  meetsKuCoinMinimum: boolean;
  kuCoinMinimumReason: string;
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
  const dexFeeUsd = (input.sizeUsd * input.dexFeeBps) / 10_000;
  const bridgeFeeUsd = variableFeeUsd - dexFeeUsd + input.bridgeFixedUsd;
  const meetsKuCoinMinimum = input.sizeUsd >= KUCOIN_MIN_SIZE_USD_LOW;
  const kuCoinMinimumReason = meetsKuCoinMinimum
    ? input.sizeUsd >= KUCOIN_MIN_SIZE_USD_HIGH
      ? `size $${input.sizeUsd} clears the KuCoin $500 minimum and the $1,000 recommended minimum`
      : `size $${input.sizeUsd} clears the KuCoin $500 minimum; $1,000 is the recommended minimum on low-fee chains`
    : `size $${input.sizeUsd} is under the KuCoin $${KUCOIN_MIN_SIZE_USD_LOW} minimum on low-fee chains; $${KUCOIN_MIN_SIZE_USD_HIGH.toLocaleString('en-US')} is recommended`;
  const clearsNet = netUsd > 0;
  const clearsMultiple =
    breakevenSpreadBps > 0
      ? input.grossSpreadBps >= BREAKEVEN_MULTIPLE * breakevenSpreadBps
      : grossUsd > 0 && clearsNet;
  const clearsMinimum = meetsKuCoinMinimum;
  const shot = clearsNet && clearsMultiple && clearsMinimum;
  let verdictReason: string;
  if (shot) {
    verdictReason = `SHOT: gross spread ${round(input.grossSpreadBps, 4)} bps is ${multipleOfBreakeven === null ? 'above' : `${round(multipleOfBreakeven, 4)}x`} the ${round(breakevenSpreadBps, 4)} bps breakeven and net is $${round(netUsd, 6)}`;
  } else if (!clearsNet) {
    verdictReason = `NO SHOT: net $${round(netUsd, 6)} is not above zero after bridge, DEX, slippage and gas on both chains (${KUCOIN_COST_FORMULA})`;
  } else if (!clearsMultiple) {
    verdictReason = `NO SHOT: gross spread ${round(input.grossSpreadBps, 4)} bps is under ${BREAKEVEN_MULTIPLE}x the ${round(breakevenSpreadBps, 4)} bps breakeven`;
  } else {
    verdictReason = `NO SHOT: ${kuCoinMinimumReason}`;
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
      costLines: {
        grossUsd: round(grossUsd, 8),
        gasBothChainsUsd: round(gasTotalUsd, 8),
        bridgeFeeUsd: round(bridgeFeeUsd, 8),
        dexFeeUsd: round(dexFeeUsd, 8),
        slippageUsd: round(slippageUsd, 8),
        netUsd: round(netUsd, 8),
      },
      meetsKuCoinMinimum,
      kuCoinMinimumReason,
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

/** Hummingbot pre-check: pair valid, balances on both venues, net above min_profitability. */
export const HUMMINGBOT_MIN_PROFITABILITY_BPS = 40;

export interface HummingbotPrecheckInput {
  pairValid: boolean | undefined | null;
  buyVenueBalanceUsd: number | null | undefined;
  sellVenueBalanceUsd: number | null | undefined;
  tradeSizeUsd: number | null | undefined;
  netUsd: number | null | undefined;
  minProfitabilityBps?: number | null;
}

export interface HummingbotPrecheck {
  ok: boolean;
  pairValid: boolean;
  buyVenueBalanceUsd: number | null;
  sellVenueBalanceUsd: number | null;
  tradeSizeUsd: number | null;
  netUsd: number | null;
  minProfitabilityBps: number;
  netBps: number | null;
  reason: string;
}

/** Fails closed: an invalid pair, a missing or short venue balance, or net at or below min_profitability blocks. */
export function hummingbotPrecheck(input: HummingbotPrecheckInput): HummingbotPrecheck {
  const minProfitabilityBps = input.minProfitabilityBps === undefined ? HUMMINGBOT_MIN_PROFITABILITY_BPS : input.minProfitabilityBps;
  const pairValid = input.pairValid === true;
  const buyBalance = finite(input.buyVenueBalanceUsd) ? input.buyVenueBalanceUsd : null;
  const sellBalance = finite(input.sellVenueBalanceUsd) ? input.sellVenueBalanceUsd : null;
  const size = finite(input.tradeSizeUsd) ? input.tradeSizeUsd : null;
  const net = finite(input.netUsd) ? input.netUsd : null;
  const base = {
    pairValid,
    buyVenueBalanceUsd: buyBalance,
    sellVenueBalanceUsd: sellBalance,
    tradeSizeUsd: size,
    netUsd: net,
    minProfitabilityBps: finite(minProfitabilityBps) ? minProfitabilityBps : HUMMINGBOT_MIN_PROFITABILITY_BPS,
  };
  if (!pairValid) return { ...base, ok: false, netBps: null, reason: 'Hummingbot pre-check FAILED: pair is not valid' };
  if (!finite(minProfitabilityBps) || minProfitabilityBps < 0) {
    return { ...base, ok: false, netBps: null, reason: `Hummingbot pre-check FAILED: min_profitability ${String(minProfitabilityBps)} is missing or negative` };
  }
  if (size === null || size <= 0) return { ...base, ok: false, netBps: null, reason: 'Hummingbot pre-check FAILED: trade size is missing or not positive' };
  if (buyBalance === null || buyBalance < 0) return { ...base, ok: false, netBps: null, reason: 'Hummingbot pre-check FAILED: buy venue balance is missing or not finite' };
  if (sellBalance === null || sellBalance < 0) return { ...base, ok: false, netBps: null, reason: 'Hummingbot pre-check FAILED: sell venue balance is missing or not finite' };
  if (buyBalance < size) return { ...base, ok: false, netBps: null, reason: `Hummingbot pre-check FAILED: buy venue balance $${buyBalance} is under trade size $${size}` };
  if (sellBalance < size) return { ...base, ok: false, netBps: null, reason: `Hummingbot pre-check FAILED: sell venue balance $${sellBalance} is under trade size $${size}` };
  if (net === null) return { ...base, ok: false, netBps: null, reason: 'Hummingbot pre-check FAILED: net after costs is missing' };
  const netBps = (net / size) * 10_000;
  const floorUsd = (size * minProfitabilityBps) / 10_000;
  if (netBps <= minProfitabilityBps) {
    return {
      ...base,
      ok: false,
      netBps: round(netBps, 4),
      reason: `Hummingbot pre-check FAILED: net ${round(netBps, 4)} bps ($${round(net, 6)}) is not above min_profitability ${minProfitabilityBps} bps ($${round(floorUsd, 6)})`,
    };
  }
  return {
    ...base,
    ok: true,
    netBps: round(netBps, 4),
    reason: `Hummingbot pre-check OK: pair valid, both venue balances cover $${size}, net ${round(netBps, 4)} bps is above min_profitability ${minProfitabilityBps} bps`,
  };
}

/** THORChain rebalancing rule and slip math from the Arbitrageurs docs. */
export const THORCHAIN_REBALANCE_LOW = 0.4;
export const THORCHAIN_REBALANCE_HIGH = 0.5;
export const THORCHAIN_REBALANCE_MID = 0.45;
export const THORCHAIN_DEFAULT_STEPS = 6;
export const THORCHAIN_INFINITE_DRAIN_SHARE = 0.2;
export const THORCHAIN_FEE_NOTE =
  'FAILED: the THORChain Arbitrageurs page gives no pool fee number; the venue check computes slip and cascade only and never calls a route profitable without a fee.';

export interface ThorChainSlip {
  beforePriceUsd: number;
  afterPriceUsd: number;
  realizedPriceUsd: number;
  slipBps: number;
  profitVsExternalPct: number;
}

export type ThorChainResult<T> = { ok: true; value: T } | { ok: false; reason: string };

/** Realized price is near the average of before and after; slip is the gap from before. */
export function thorChainSlip(beforePriceUsd: number, afterPriceUsd: number, externalPriceUsd: number): ThorChainResult<ThorChainSlip> {
  if (!finite(beforePriceUsd) || beforePriceUsd <= 0) return { ok: false, reason: `THORChain before price ${String(beforePriceUsd)} must be finite and positive` };
  if (!finite(afterPriceUsd) || afterPriceUsd <= 0) return { ok: false, reason: `THORChain after price ${String(afterPriceUsd)} must be finite and positive` };
  if (!finite(externalPriceUsd) || externalPriceUsd <= 0) return { ok: false, reason: `THORChain external price ${String(externalPriceUsd)} must be finite and positive` };
  const realizedPriceUsd = (beforePriceUsd + afterPriceUsd) / 2;
  const slipBps = (Math.abs(beforePriceUsd - realizedPriceUsd) / beforePriceUsd) * 10_000;
  const profitVsExternalPct = ((realizedPriceUsd - externalPriceUsd) / externalPriceUsd) * 100;
  return {
    ok: true,
    value: {
      beforePriceUsd: round(beforePriceUsd, 8),
      afterPriceUsd: round(afterPriceUsd, 8),
      realizedPriceUsd: round(realizedPriceUsd, 8),
      slipBps: round(slipBps, 4),
      profitVsExternalPct: round(profitVsExternalPct, 6),
    },
  };
}

export interface ThorChainCascadeStep extends ThorChainSlip {
  step: number;
  fractionOfImbalance: number;
}

export interface ThorChainCascade {
  venue: 'THORChain';
  steps: ThorChainCascadeStep[];
  fractionOfImbalance: number;
  feeBps: number | null;
  feeStatus: 'READ' | 'FAILED';
  profitable: boolean;
  reason: string;
  feeNote: string;
}

/** Each step closes 40% to 50% of the remaining imbalance, then repeats in a cascade. */
export function thorChainCascade(input: {
  poolPriceUsd: number;
  externalPriceUsd: number;
  fractionOfImbalance?: number;
  steps?: number;
  feeBps?: number | null;
}): ThorChainResult<ThorChainCascade> {
  const fraction = input.fractionOfImbalance === undefined ? THORCHAIN_REBALANCE_MID : input.fractionOfImbalance;
  const stepCount = input.steps === undefined ? THORCHAIN_DEFAULT_STEPS : input.steps;
  if (!finite(input.poolPriceUsd) || input.poolPriceUsd <= 0) return { ok: false, reason: `THORChain pool price ${String(input.poolPriceUsd)} must be finite and positive` };
  if (!finite(input.externalPriceUsd) || input.externalPriceUsd <= 0) return { ok: false, reason: `THORChain external price ${String(input.externalPriceUsd)} must be finite and positive` };
  if (!finite(fraction) || fraction < THORCHAIN_REBALANCE_LOW || fraction > THORCHAIN_REBALANCE_HIGH) {
    return { ok: false, reason: `THORChain rebalancing rule requires 40% to 50% of the imbalance per trade, got ${String(input.fractionOfImbalance)}` };
  }
  if (!Number.isInteger(stepCount) || stepCount < 1 || stepCount > 100) return { ok: false, reason: `THORChain cascade steps ${String(input.steps)} must be an integer from 1 to 100` };
  const steps: ThorChainCascadeStep[] = [];
  let before = input.poolPriceUsd;
  for (let step = 1; step <= stepCount; step += 1) {
    const after = before + (input.externalPriceUsd - before) * fraction;
    const slip = thorChainSlip(before, after, input.externalPriceUsd);
    if (!slip.ok) return slip;
    steps.push({ step, fractionOfImbalance: fraction, ...slip.value });
    before = after;
  }
  const last = steps[steps.length - 1] as ThorChainCascadeStep;
  const feeRead = finite(input.feeBps) && input.feeBps >= 0;
  const feeBps = feeRead ? (input.feeBps as number) : null;
  const netPct = last.profitVsExternalPct - (feeBps === null ? 0 : feeBps / 100);
  const profitable = feeRead && netPct > 0;
  return {
    ok: true,
    value: {
      venue: 'THORChain',
      steps,
      fractionOfImbalance: fraction,
      feeBps,
      feeStatus: feeRead ? 'READ' : 'FAILED',
      profitable,
      reason: feeRead
        ? `THORChain cascade of ${steps.length} steps closes ${round(fraction * 100, 4)}% of the imbalance per trade; last slip ${last.slipBps} bps, profit vs external ${last.profitVsExternalPct}% before fee ${feeBps} bps`
        : `${THORCHAIN_FEE_NOTE} Last slip ${last.slipBps} bps, gross profit vs external ${last.profitVsExternalPct}%`,
      feeNote: feeRead ? 'fee bps supplied by caller' : THORCHAIN_FEE_NOTE,
    },
  };
}

/** SpreadScan CEX-DEX table shape, gas per chain and live read status. */
export const SPREADSCAN_COLUMNS = [
  'Pair',
  'CEX price',
  'DEX price',
  'Raw spread (gross)',
  'Fee-adjusted spread (after fee)',
  'Estimate for $10,000 (all-in)',
  'Gas cost',
  'Direction',
  'DEX / Chain',
  'Liquidity',
  'Volume 24h',
  '24h Δ',
] as const;

export interface SpreadScanGasRow {
  chain: string;
  gasPrice: number;
  gasPriceUnit: string;
  swapUsd: number;
  transferUsd: number;
}

export const SPREADSCAN_GAS_BY_CHAIN: readonly SpreadScanGasRow[] = [
  { chain: 'Ethereum', gasPrice: 0.07, gasPriceUnit: 'gwei', swapUsd: 0.017, transferUsd: 0.007 },
  { chain: 'BNB Chain', gasPrice: 0.05, gasPriceUnit: 'gwei', swapUsd: 0.003, transferUsd: 0.002 },
  { chain: 'Polygon', gasPrice: 280, gasPriceUnit: 'gwei', swapUsd: 0.003, transferUsd: 0.001 },
  { chain: 'Arbitrum', gasPrice: 0.02, gasPriceUnit: 'gwei', swapUsd: 0.031, transferUsd: 0.025 },
  { chain: 'Optimism', gasPrice: 0, gasPriceUnit: 'gwei', swapUsd: 0, transferUsd: 0 },
  { chain: 'Avalanche', gasPrice: 7.5, gasPriceUnit: 'gwei', swapUsd: 0.009, transferUsd: 0.003 },
  { chain: 'Base', gasPrice: 0.01, gasPriceUnit: 'gwei', swapUsd: 0.002, transferUsd: 0.001 },
  { chain: 'Solana', gasPrice: 5000, gasPriceUnit: 'lamports per signature', swapUsd: 0.002, transferUsd: 0.001 },
];

export const SPREADSCAN_LIVE_STATUS = {
  sourceUrl: SPREADSCAN_URL,
  readAtPt: BATCH3_READ,
  signals24h: 8,
  averageMinutes: 43.1,
  refreshSeconds: 30,
  snapshotUtc: '2026-12-19 18:00 UTC',
  dexSource: 'UNAVAILABLE' as const,
  rows: 0,
  reason: 'FAILED: SpreadScan DEX source was temporarily unavailable on the page read (table showed No data yet); no spread rows are invented.',
};

export interface SpreadScanRow {
  pair: string;
  cexPriceUsd: number;
  dexPriceUsd: number;
  rawSpreadPct: number;
  feeAdjustedSpreadPct: number;
  estimate10kUsd: number;
  gasUsd: number;
  direction: string;
  dexChain: string;
  liquidityUsd: number;
  volume24hUsd: number;
  change24hPct: number;
}

export interface SpreadScanTable {
  status: 'OK' | 'FAILED';
  columns: readonly string[];
  rows: SpreadScanRow[];
  gasByChain: readonly SpreadScanGasRow[];
  live: typeof SPREADSCAN_LIVE_STATUS;
  reason: string;
}

/** Copies the SpreadScan shape; refuses to invent rows while the DEX source is down or a field is missing. */
export function buildSpreadScanTable(input: { dexSourceAvailable?: boolean; rows?: readonly SpreadScanRow[] } = {}): SpreadScanTable {
  const shell = {
    columns: SPREADSCAN_COLUMNS,
    gasByChain: SPREADSCAN_GAS_BY_CHAIN,
    live: SPREADSCAN_LIVE_STATUS,
  };
  if (input.dexSourceAvailable !== true) {
    return { ...shell, status: 'FAILED', rows: [], reason: SPREADSCAN_LIVE_STATUS.reason };
  }
  const rows = input.rows;
  if (rows === undefined || rows.length === 0) {
    return { ...shell, status: 'FAILED', rows: [], reason: 'FAILED: DEX source marked available but no rows were supplied; no spread is invented.' };
  }
  const bad: string[] = [];
  rows.forEach((row, index) => {
    const numbers: ReadonlyArray<readonly [string, number]> = [
      ['cexPriceUsd', row.cexPriceUsd],
      ['dexPriceUsd', row.dexPriceUsd],
      ['rawSpreadPct', row.rawSpreadPct],
      ['feeAdjustedSpreadPct', row.feeAdjustedSpreadPct],
      ['estimate10kUsd', row.estimate10kUsd],
      ['gasUsd', row.gasUsd],
      ['liquidityUsd', row.liquidityUsd],
      ['volume24hUsd', row.volume24hUsd],
      ['change24hPct', row.change24hPct],
    ];
    for (const [name, value] of numbers) if (!finite(value)) bad.push(`row ${index} ${name}`);
    if (row.pair.trim() === '' || row.direction.trim() === '' || row.dexChain.trim() === '') bad.push(`row ${index} label`);
  });
  if (bad.length > 0) {
    return { ...shell, status: 'FAILED', rows: [], reason: `FAILED: SpreadScan row field(s) missing or not finite: ${bad.join(', ')}` };
  }
  return {
    ...shell,
    status: 'OK',
    rows: rows.map((row) => ({ ...row })),
    reason: `SpreadScan shape copied; ${rows.length} row(s) supplied by caller`,
  };
}

/** arXiv 2507.08302 block cadence argument: 96.5% empty, 1.5-block lifetime. */
export const EMPTY_BLOCK_SHARE_PCT = 96.5;
export const OPPORTUNITY_LIFETIME_BLOCKS = 1.5;
export const MEAN_NO_ARB_BLOCKS = 44.3;
export const GAS_BELOW_GROSS_SHARE_PCT = 82.971;
export const SCAN_CADENCE_ASSERTION =
  'Over 96.5% of blocks hold no arbitrage and an opportunity lasts about 1.5 blocks (arXiv 2507.08302), so a poll slower than one lifetime can miss the window; recommended poll is one third of the lifetime.';

export interface ScanCadence {
  chain: string;
  status: 'OK' | 'FAILED';
  blockSeconds: number | null;
  lifetimeBlocks: number;
  lifetimeSeconds: number | null;
  emptyBlockSharePct: number;
  maxPollSeconds: number | null;
  recommendedPollSeconds: number | null;
  reason: string;
}

/** Max poll is one 1.5-block lifetime; recommended poll is 0.5 blocks (one third of the lifetime). */
export function scanCadenceForChain(chain: string, blockSeconds: number | null | undefined): ScanCadence {
  if (!finite(blockSeconds) || blockSeconds <= 0) {
    return {
      chain,
      status: 'FAILED',
      blockSeconds: null,
      lifetimeBlocks: OPPORTUNITY_LIFETIME_BLOCKS,
      lifetimeSeconds: null,
      emptyBlockSharePct: EMPTY_BLOCK_SHARE_PCT,
      maxPollSeconds: null,
      recommendedPollSeconds: null,
      reason: `FAILED: ${chain} block time ${String(blockSeconds)} is missing or not positive; cadence not computed`,
    };
  }
  const lifetimeSeconds = round(blockSeconds * OPPORTUNITY_LIFETIME_BLOCKS, 6);
  return {
    chain,
    status: 'OK',
    blockSeconds,
    lifetimeBlocks: OPPORTUNITY_LIFETIME_BLOCKS,
    lifetimeSeconds,
    emptyBlockSharePct: EMPTY_BLOCK_SHARE_PCT,
    maxPollSeconds: round(blockSeconds * OPPORTUNITY_LIFETIME_BLOCKS, 6),
    recommendedPollSeconds: round(blockSeconds * 0.5, 6),
    reason: `${SCAN_CADENCE_ASSERTION} ${chain} block time ${blockSeconds} s gives a ${lifetimeSeconds} s lifetime; poll at most every ${lifetimeSeconds} s and recommend ${round(blockSeconds * 0.5, 6)} s.`,
  };
}

/** Torres dataset check: precomputed JSON is free; the raw event pipeline needs an Allium key. */
export const CROSS_CHAIN_DATASET_CHECK = {
  dataset: 'Torres_Shared_Sequencing_Arbitrage cross_chain_profitable_paths_5.json',
  githubUrl: 'https://github.com/tivas-g/Torres_Shared_Sequencing_Arbitrage',
  rawFileUrl: DEXANALYTICS_RAW_URL,
  driveFolderUrl: 'https://drive.google.com/drive/folders/1JrzFDDcEy-UCH3ZwxrdbJBWMsFsYf5hM',
  httpStatus: 200,
  bytes: 5905114,
  records: 3199,
  parser: 'raw JSON stream decoder (concatenated objects; plain JSON.parse fails)',
  free: true,
  readAtPt: DATASET_READ,
  rawPipeline: 'NEEDS_KEY: Allium key required for the raw event/simulation pipeline; not in project secrets',
  note: 'Precomputed result files download and parse free from GitHub; the Allium key gap applies to the raw event pipeline only.',
} as const;

/** Live price and gas read for one chain. A failed read has null numbers and a reason. */
export interface CrossChainPriceRead {
  chain: CrossChain;
  asset: string | null;
  referencePriceUsd: number | null;
  buyPriceUsd: number | null;
  sellPriceUsd: number | null;
  dexFeeBps: number | null;
  gasUsd: number | null;
  buyVenueBalanceUsd?: number | null;
  sellVenueBalanceUsd?: number | null;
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
  precheck: HummingbotPrecheck;
  sendGate: { open: boolean; mode: 'SHADOW'; sends: boolean; precheckOk: boolean; reason: string };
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
  sendGate: { open: false; mode: 'SHADOW'; sends: false; precheckPassed: number; reason: string };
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
      precheck: hummingbotPrecheck({ pairValid: false, buyVenueBalanceUsd: null, sellVenueBalanceUsd: null, tradeSizeUsd: input.sizeUsd, netUsd: null }),
      sendGate: { open: false, mode: 'SHADOW', sends: false, precheckOk: false, reason: 'send gate closed: SHADOW keeps sends:false; route is FAILED' },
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
    const precheck = hummingbotPrecheck({
      pairValid: origin.asset === destination.asset && origin.asset === asset,
      buyVenueBalanceUsd: origin.buyVenueBalanceUsd,
      sellVenueBalanceUsd: destination.sellVenueBalanceUsd,
      tradeSizeUsd: input.sizeUsd,
      netUsd: priced.pricing.netUsd,
    });
    const routeShot = priced.pricing.shot && precheck.ok;
    const sendGate = {
      open: false as const,
      mode: 'SHADOW' as const,
      sends: false as const,
      precheckOk: precheck.ok,
      reason: precheck.ok
        ? 'send gate closed: SHADOW keeps sends:false; Hummingbot pre-check passed on this route'
        : `send gate closed: SHADOW keeps sends:false and Hummingbot pre-check FAILED: ${precheck.reason}`,
    };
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
      shot: routeShot,
      verdictReason: priced.pricing.shot && !precheck.ok ? `NO SHOT: ${precheck.reason}` : priced.pricing.verdictReason,
      precheck,
      sendGate,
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
    sendGate: {
      open: false,
      mode: 'SHADOW',
      sends: false,
      precheckPassed: routes.filter((route) => route.precheck.ok).length,
      reason: 'send gate closed: SHADOW keeps sends:false; every route must pass the Hummingbot pre-check before the gate is even considered',
    },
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
  'thorchain-rebalance-low',
  'thorchain-rebalance-high',
  'thorchain-example-realized',
  'dexanalytics-github-records',
  'kucoin-min-low',
  'kucoin-min-high',
  'acm-same-work',
  'genesis-lessons',
  'binance-methods',
  'spreadscan-signals',
  'hummingbot-min-profitability',
  'arxiv-2507-empty-blocks',
  'arxiv-2507-lifetime',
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
  for (const required of [
    'chainflip-pricing',
    '0x-cross-chain-api',
    'arxiv-2501-17335',
    'emergentmind-cross-chain',
    'thorchain-arbitrageurs',
    'dexanalytics-cross-chain-tldr',
    'kucoin-cross-chain-arbitrage',
    'acm-pomacs-3771566',
    'genesis-arbitrage-education',
    'binance-square-arbitrage-ways',
    'spreadscan-cex-dex',
    'hummingbot-arbitrage-executor',
    'arxiv-2507-08302',
  ]) {
    if (!sourceIds.has(required)) problems.push(`required source ${required} is missing`);
  }
  for (const source of sources) {
    if (source.sameWorkAs !== undefined && !sourceIds.has(source.sameWorkAs)) {
      problems.push(`source ${source.id} sameWorkAs points at missing source ${source.sameWorkAs}`);
    }
  }
  const acm = sources.find((source) => source.id === 'acm-pomacs-3771566');
  if (acm !== undefined && acm.sameWorkAs !== 'arxiv-2501-17335') {
    problems.push('ACM POMACS 10.1145/3771566 must be treated as the same work as arXiv 2501.17335');
  }
  if (CROSS_CHAIN_DATASET_CHECK.free !== true || CROSS_CHAIN_DATASET_CHECK.httpStatus !== 200 || CROSS_CHAIN_DATASET_CHECK.bytes !== 5905114 || CROSS_CHAIN_DATASET_CHECK.records !== 3199) {
    problems.push('Torres dataset check must record the free HTTP 200 file (5,905,114 bytes, 3,199 records)');
  }
  if (!CROSS_CHAIN_DATASET_CHECK.rawPipeline.startsWith('NEEDS_KEY:')) problems.push('Torres raw pipeline must record the Allium NEEDS_KEY gap');
  if (SPREADSCAN_GAS_BY_CHAIN.length !== 8) problems.push(`SpreadScan gas table must hold 8 chains, got ${SPREADSCAN_GAS_BY_CHAIN.length}`);
  if (!SPREADSCAN_COLUMNS.includes('Fee-adjusted spread (after fee)') || !SPREADSCAN_LIVE_STATUS.reason.startsWith('FAILED:')) {
    problems.push('SpreadScan shape must carry the after-fee column and a FAILED DEX-source reason');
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

