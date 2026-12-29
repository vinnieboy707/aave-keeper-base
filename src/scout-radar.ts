/**
 * Arbitrage scout radar registry: every chain, swap venue, flash lender and
 * explorer the finder covers, each backed by its own official document read
 * and logged with URL and California read time, or logged FAILED with reason.
 *
 * Read-only by construction. This module never signs, never reads a key and
 * never sends a transaction. It defines:
 *
 * 1. the four scanner chains (Ethereum, Base, Arbitrum, Solana) plus the
 *    Optimism Velodrome venue that is documented but outside the four-chain
 *    scanner;
 * 2. every venue the codebase can quote or simulate, including every venue
 *    the 2026-12-28 venue matrix marked notRead (Uniswap V4, Curve,
 *    Balancer V2, 1inch, Aerodrome V2, Base SushiSwap, Camelot V2, Optimism
 *    Velodrome and Solana);
 * 3. all 18 flash provider ids (1..18) with fee, max-loan rule, chains and the
 *    recorded gaps (Balancer V3 id 13 docs page has no number, DODO id 17
 *    variable preview fee, Fluid id 18 docs page has no number, and no
 *    Uniswap V4 flash id exists and none is invented);
 * 4. the explorers and APIs the code reads (Etherscan V2 with one
 *    ETHERSCAN_API_KEY across 50+ EVM chains, Jupiter, 1inch, Solana RPC,
 *    Supabase relay and alert channels), with the exact env name and docs;
 * 5. a validator that fails loudly on a missing doc, a missing read time, an
 *    invented V4 flash id, a missing provider id or an unsupported chain; and
 * 6. the combination plan: every pair x venue x flash lender x direction on
 *    every chain, with the blocker code for each combination that cannot run.
 */
import type { ScoutLender, ScoutPair } from './system-one.js';

/** The chains inside the one scanner, in priority order. */
export const SCOUT_SCAN_CHAINS = ['ethereum', 'base', 'arbitrum', 'solana'] as const;
export type ScoutScanChain = (typeof SCOUT_SCAN_CHAINS)[number];

/** Chains named by the registry, including the documented Optimism venue. */
export const SCOUT_REGISTRY_CHAINS = ['ethereum', 'base', 'arbitrum', 'solana', 'optimism'] as const;
export type ScoutRegistryChain = (typeof SCOUT_REGISTRY_CHAINS)[number];

export type ScoutDocStatus = 'READ' | 'FAILED';

/** Document reads that failed and are logged as FAILED with the reason, never as empty. */
export const SCOUT_FAILED_DOC_READS: readonly ScoutDocRef[] = [
  {
    url: 'https://docs.aerodrome.finance/',
    status: 'FAILED',
    readAtPt: '2026-12-28 17:25 PST',
    note: 'Aerodrome docs index',
    reason: 'FAILED: the page could not be retrieved from the workspace; used the readable official https://aerodrome.finance/docs instead.',
  },
  {
    url: 'https://docs.velodrome.finance/',
    status: 'FAILED',
    readAtPt: '2026-12-28 17:25 PST',
    note: 'Velodrome docs index',
    reason: 'FAILED: the page could not be retrieved from the workspace; used the readable official https://velodrome.finance/docs instead.',
  },
];

/** One official documentation read: URL, result and California read time. */
export interface ScoutDocRef {
  url: string;
  status: ScoutDocStatus;
  readAtPt: string;
  note: string;
  reason?: string;
}

export type VenueQuoteStatus = 'QUOTED_IN_CODE' | 'DOCUMENTED_NOT_QUOTED' | 'OUTSIDE_SCANNER';

/** One swap venue on one chain with its own document read. */
export interface ScoutVenue {
  id: string;
  name: string;
  chain: ScoutRegistryChain;
  version: string;
  family: 'evm' | 'solana';
  quoteStatus: VenueQuoteStatus;
  quoteMethod: string;
  docs: ScoutDocRef;
  note: string;
}

const READ_SUSHI = { url: 'https://docs.sushi.com/amm/introduction', status: 'READ', readAtPt: '2026-12-28 17:25 PST', note: 'Sushi AMM docs list V2 0.30% fee, V3 concentrated liquidity and custom fee tiers.' } as const;
const READ_SUSHI_CHAINS = { url: 'https://docs.sushi.com/api/supported-chains', status: 'READ', readAtPt: '2026-12-28 17:26 PST', note: 'Sushi supported-chains page says the live aggregator endpoint is the source of truth for swap, quote and price support.' } as const;
const READ_V4_FLASH = { url: 'https://developers.uniswap.org/docs/protocols/v4/concepts/flash-accounting', status: 'READ', readAtPt: '2026-12-28 17:26 PST', note: 'Flash accounting unlock callback resolves every currency delta to zero before unlock returns.' } as const;
const READ_V4_DEPLOY = { url: 'https://developers.uniswap.org/docs/protocols/v4/deployments', status: 'READ', readAtPt: '2026-12-28 17:26 PST', note: 'PoolManager 0x000000000004444c5dc75cB358380D2e3dE08A90 on Ethereum, 0x498581fF718922c3f8e6A244956aF099B2652b2b on Base, V4 Quoter 0x99bd42B2B22e531f283b7F8a86dFf631EB16A9D1 on Ethereum, Universal Router 0x66a9893cc07d91d95644aedd05d03f95e1dba8af.' } as const;
const READ_CURVE = { url: 'https://docs.curve.finance/developer/deployments', status: 'READ', readAtPt: '2026-12-28 17:25 PST', note: 'Curve contract deployments page lists chain deployments and addresses.' } as const;
const READ_BALANCER_V2 = { url: 'https://docs-v2.balancer.fi/reference/contracts/flash-loans.html', status: 'READ', readAtPt: '2026-12-28 17:26 PST', note: 'Balancer V2 flash loans currently charge 0 fees; Vault is the single entry point.' } as const;
const READ_ONEINCH = { url: 'https://business.1inch.com/portal/documentation/apis/swap', status: 'READ', readAtPt: '2026-12-28 17:26 PST', note: '1inch Swap API supports Classic swaps on chains 1, 8453 and 42161 and Solana intent swaps.' } as const;
const READ_UNISWAP_V3 = { url: 'https://developers.uniswap.org/docs/get-started/concepts/fees', status: 'READ', readAtPt: '2026-12-23 15:36:25 PST', note: 'V3 fee tiers and pool fee rules (venue matrix canonical read).' } as const;
const READ_PANCAKE_V3 = { url: 'https://developer.pancakeswap.finance/contracts/v3/addresses', status: 'READ', readAtPt: '2026-12-24 03:18:00 PST', note: 'PancakeSwap V3 addresses read for the venue matrix.' } as const;
const READ_AERODROME = { url: 'https://aerodrome.finance/docs', status: 'READ', readAtPt: '2026-12-28 17:25 PST', note: 'Aerodrome docs: Base DEX, v2 pools and Slipstream concentrated liquidity; 2026 merge with Velodrome to Aero.' } as const;
const READ_AERODROME_SECURITY = { url: 'https://aerodrome.finance/security', status: 'READ', readAtPt: '2026-12-24 03:21:00 PST', note: 'Aerodrome security page read for the venue matrix.' } as const;
const READ_BASESWAP = { url: 'https://docs.eco.com/sauce-sdk/reference/protocols/baseswap', status: 'READ', readAtPt: '2026-12-24 03:18:00 PST', note: 'BaseSwap V2 venue note read for the venue matrix.' } as const;
const READ_CAMELOT = { url: 'https://docs.camelot.exchange/contracts/arbitrum/one-mainnet', status: 'READ', readAtPt: '2026-12-28 17:26 PST', note: 'Camelot Arbitrum One: AMMv2 factory 0x6EcCab422D763aC031210895C81787E87B43A652 and router 0xc873fEcbd354f5A56E00E710B90EF4201db2448d; AMMv3 and AMMv4 pages listed.' } as const;
const READ_VELODROME = { url: 'https://velodrome.finance/docs', status: 'READ', readAtPt: '2026-12-28 17:26 PST', note: 'Velodrome docs: Optimism liquidity hub, V2 launched 22 June 2023 with concentrated liquidity and dynamic fees.' } as const;
const READ_SOLANA = { url: 'https://solana.com/developers/docs/core', status: 'READ', readAtPt: '2026-12-28 17:26 PST', note: 'Solana core docs: 5,000 lamports per signature, max 1.4M compute units, atomic transactions.' } as const;
const READ_JUPITER = { url: 'https://dev.jup.ag/docs/swap-api/get-quote', status: 'READ', readAtPt: '2026-12-28 17:26 PST', note: 'Jupiter Quote API takes inputMint, outputMint, amount and slippageBps; routes across Solana DEX liquidity.' } as const;
const READ_RAYDIUM = { url: 'https://docs.raydium.io/', status: 'READ', readAtPt: '2026-12-28 17:26 PST', note: 'Raydium docs cover AMM v4, CPMM and CLMM programs on Solana.' } as const;
const READ_ORCA = { url: 'https://docs.orca.so/', status: 'READ', readAtPt: '2026-12-28 17:26 PST', note: 'Orca docs cover Whirlpools concentrated liquidity on Solana.' } as const;

function venue(
  id: string,
  name: string,
  chain: ScoutRegistryChain,
  version: string,
  family: 'evm' | 'solana',
  quoteStatus: VenueQuoteStatus,
  quoteMethod: string,
  docs: ScoutDocRef,
  note: string,
): ScoutVenue {
  return { id, name, chain, version, family, quoteStatus, quoteMethod, docs, note };
}

/** Every swap venue in scope, including every venue the matrix marked notRead. */
export const SCOUT_VENUES: readonly ScoutVenue[] = [
  venue('ethereum-uniswap-v3', 'Uniswap V3', 'ethereum', 'V3 SwapRouter02 + QuoterV2', 'evm', 'QUOTED_IN_CODE', 'QuoterV2 quoteExactInputSingle / quoteExactOutputSingle at the pinned block', READ_UNISWAP_V3, 'Quoted live by scripts/venue-matrix.ts and src/arbitrage.ts.'),
  venue('ethereum-uniswap-v4', 'Uniswap V4', 'ethereum', 'V4 PoolManager singleton', 'evm', 'DOCUMENTED_NOT_QUOTED', 'V4 Quoter quoteExactInputSingle needs a PoolKey; V4 Quoter 0x99bd42B2B22e531f283b7F8a86dFf631EB16A9D1 is documented, WETH/USDC pool key not read', READ_V4_DEPLOY, 'Venue matrix notRead: no confirmed PoolKey in the repo. Docs read now; live quote still blocked on the pool key (live fact).'),
  venue('ethereum-curve', 'Curve', 'ethereum', 'StableSwap / CryptoSwap Router NG', 'evm', 'DOCUMENTED_NOT_QUOTED', 'Router NG get_dy(route, i, j, dx) or pool get_dy(i, j, dx)', READ_CURVE, 'Venue matrix notRead: no confirmed WETH/USDC pool address or route in the repo (live fact).'),
  venue('ethereum-balancer-v2', 'Balancer V2', 'ethereum', 'Balancer V2 Vault', 'evm', 'DOCUMENTED_NOT_QUOTED', 'Vault.queryBatchSwap(swapType, swaps, assets, funds)', READ_BALANCER_V2, 'Venue matrix notRead: no confirmed WETH/USDC pool id in the repo (live fact). Vault is also flash lender id 2.'),
  venue('ethereum-1inch', '1inch', 'ethereum', '1inch Swap API Classic', 'evm', 'DOCUMENTED_NOT_QUOTED', 'GET /swap/v6.1/{chainId}/quote via src/api-clients.ts; key marked dead in src/api-routes.ts', READ_ONEINCH, 'Venue matrix notRead: the 1inch API key is marked dead in the src/api-routes.ts layer; no quote key is present.'),
  venue('ethereum-pancakeswap-v3', 'PancakeSwap V3', 'ethereum', 'V3 SmartRouter + QuoterV2', 'evm', 'QUOTED_IN_CODE', 'QuoterV2 quoteExactInputSingle / quoteExactOutputSingle at the pinned block', READ_PANCAKE_V3, 'Quoted live by scripts/venue-matrix.ts.'),
  venue('ethereum-sushiswap', 'SushiSwap', 'ethereum', 'SushiSwap V2 constant product', 'evm', 'QUOTED_IN_CODE', 'Router getAmountsOut / getAmountsIn on the pair, or pool reserves math', READ_SUSHI, 'Quoted live by scripts/venue-matrix.ts; 0.30% V2 fee.'),
  venue('base-uniswap-v3', 'Uniswap V3', 'base', 'V3 SwapRouter02 + QuoterV2', 'evm', 'QUOTED_IN_CODE', 'QuoterV2 quoteExactInputSingle / quoteExactOutputSingle at the pinned block', READ_UNISWAP_V3, 'Quoted live by scripts/venue-matrix.ts and src/arbitrage.ts.'),
  venue('base-uniswap-v4', 'Uniswap V4', 'base', 'V4 PoolManager singleton', 'evm', 'DOCUMENTED_NOT_QUOTED', 'V4 Quoter quoteExactInputSingle needs a PoolKey; pool key not read', READ_V4_DEPLOY, 'Venue matrix notRead: PoolManager code read, no confirmed PoolKey in the repo (live fact).'),
  venue('base-aerodrome-v2', 'Aerodrome V2', 'base', 'Aerodrome v2 volatile/stable pools', 'evm', 'DOCUMENTED_NOT_QUOTED', 'Router getAmountsOut / pair reserves math; V2 pool addresses not in the repo', READ_AERODROME, 'Venue matrix marked the V2 venue notRead; docs read now. Slipstream is the quoted Aerodrome venue.'),
  venue('base-aerodrome-slipstream', 'Aerodrome Slipstream', 'base', 'Slipstream concentrated liquidity', 'evm', 'QUOTED_IN_CODE', 'Slipstream Quoter quoteExactInputSingle / quoteExactOutputSingle with tickSpacing', READ_AERODROME_SECURITY, 'Quoted live by scripts/venue-matrix.ts and src/arbitrage.ts.'),
  venue('base-pancakeswap-v3', 'PancakeSwap V3', 'base', 'V3 SmartRouter + QuoterV2', 'evm', 'QUOTED_IN_CODE', 'QuoterV2 quoteExactInputSingle / quoteExactOutputSingle at the pinned block', READ_PANCAKE_V3, 'Quoted live by scripts/venue-matrix.ts.'),
  venue('base-baseswap', 'BaseSwap', 'base', 'BaseSwap V2 constant product', 'evm', 'DOCUMENTED_NOT_QUOTED', 'Router getAmountsOut / getAmountsIn; fee number not stated on an official page', READ_BASESWAP, 'Fee UNKNOWN (not zero): official numeric fee not read.'),
  venue('base-sushiswap', 'SushiSwap', 'base', 'SushiSwap V2 constant product', 'evm', 'DOCUMENTED_NOT_QUOTED', 'Router getAmountsOut / getAmountsIn on the pair', READ_SUSHI_CHAINS, 'Venue matrix notRead for Base SushiSwap; docs read now. Sushi supported-chains page says the live endpoint is the source of truth (live fact).'),
  venue('arbitrum-uniswap-v3', 'Uniswap V3', 'arbitrum', 'V3 SwapRouter02 + QuoterV2', 'evm', 'QUOTED_IN_CODE', 'QuoterV2 quoteExactInputSingle / quoteExactOutputSingle at the pinned block', READ_UNISWAP_V3, 'Quoted live by scripts/venue-matrix.ts and src/arbitrage.ts.'),
  venue('arbitrum-uniswap-v4', 'Uniswap V4', 'arbitrum', 'V4 PoolManager singleton', 'evm', 'DOCUMENTED_NOT_QUOTED', 'V4 Quoter quoteExactInputSingle needs a PoolKey; Arbitrum PoolManager is a candidate only', READ_V4_FLASH, 'Venue matrix notRead: Arbitrum PoolManager candidate unconfirmed in config/scout-targets.json (live fact).'),
  venue('arbitrum-pancakeswap-v3', 'PancakeSwap V3', 'arbitrum', 'V3 SmartRouter + QuoterV2', 'evm', 'QUOTED_IN_CODE', 'QuoterV2 quoteExactInputSingle / quoteExactOutputSingle at the pinned block', READ_PANCAKE_V3, 'Quoted live by scripts/venue-matrix.ts.'),
  venue('arbitrum-camelot-v2', 'Camelot V2', 'arbitrum', 'Camelot AMMv2', 'evm', 'DOCUMENTED_NOT_QUOTED', 'Router 0xc873fEcbd354f5A56E00E710B90EF4201db2448d getAmountsOut; pool fee not fixed in docs', READ_CAMELOT, 'Venue matrix notRead for Camelot V2; docs read now.'),
  venue('arbitrum-camelot-v3', 'Camelot V3', 'arbitrum', 'Camelot AMMv3 concentrated liquidity', 'evm', 'QUOTED_IN_CODE', 'Camelot V3 Quoter quoteExactInputSingle at the pinned block', READ_CAMELOT, 'Quoted by scripts/venue-matrix.ts (Camelot V3 pool rows).'),
  venue('arbitrum-balancer-v2', 'Balancer V2', 'arbitrum', 'Balancer V2 Vault', 'evm', 'DOCUMENTED_NOT_QUOTED', 'Vault.queryBatchSwap; pool id not in the repo', READ_BALANCER_V2, 'Documented; no confirmed Arbitrum WETH/USDC pool id in the repo (live fact).'),
  venue('arbitrum-curve', 'Curve', 'arbitrum', 'Curve StableSwap / CryptoSwap Router NG', 'evm', 'DOCUMENTED_NOT_QUOTED', 'Router NG get_dy(route, i, j, dx); pool route not in the repo', READ_CURVE, 'Documented; no confirmed Arbitrum pool route in the repo (live fact).'),
  venue('arbitrum-sushiswap', 'SushiSwap', 'arbitrum', 'SushiSwap V2 constant product', 'evm', 'QUOTED_IN_CODE', 'Router getAmountsOut / getAmountsIn on the pair', READ_SUSHI_CHAINS, 'SushiSwap V2 rows read in scripts/venue-matrix.ts for Arbitrum.'),
  venue('optimism-velodrome', 'Velodrome', 'optimism', 'Velodrome V2 / Slipstream', 'evm', 'OUTSIDE_SCANNER', 'Optimism is not one of the four scanner chains; documented only', READ_VELODROME, 'Venue matrix notRead for Optimism Velodrome; docs read now; outside the four-chain scanner by request scope.'),
  venue('solana-jupiter', 'Jupiter Swap', 'solana', 'Jupiter Swap API v1/v2 aggregator', 'solana', 'QUOTED_IN_CODE', 'GET https://lite-api.jup.ag/swap/v1/quote with inputMint, outputMint, amount, slippageBps', READ_JUPITER, `${READ_SOLANA.note} Quoted live by src/solana.ts scanSolanaQuote and src/api-clients.ts jupiterQuote.`),
  venue('solana-raydium', 'Raydium', 'solana', 'Raydium AMM v4 / CPMM / CLMM', 'solana', 'DOCUMENTED_NOT_QUOTED', 'Jupiter routePlan legs labelled Raydium when dexes=Raydium; direct Raydium program quote not implemented', READ_RAYDIUM, 'Solana research N02 names Raydium pools; direct AMM account layout not implemented (gap).'),
  venue('solana-orca-whirlpool', 'Orca Whirlpool', 'solana', 'Orca Whirlpool concentrated liquidity', 'solana', 'DOCUMENTED_NOT_QUOTED', 'Jupiter routePlan legs labelled Whirlpool when dexes=Whirlpool; direct Whirlpool quote not implemented', READ_ORCA, 'Solana research N02 names Orca pools; direct Whirlpool account layout not implemented (gap).'),
];

/** Recorded V4 flash gap: no Uniswap V4 flash provider id exists. */
export const UNISWAP_V4_FLASH_ID_GAP = {
  venue: 'uniswap-v4',
  providerId: null,
  status: 'NO_FLASH_ID',
  detail:
    'contracts/FlashLiquidator.sol defines flash provider ids 1 to 18; none is a Uniswap V4 flash lender id and none is invented. Uniswap V4 PoolManager flash accounting is reachable only as loan provider 14, not as a separate flash id.',
  source: 'contracts/FlashLiquidator.sol provider constants and data/flash-lender-charts.json',
  readAtPt: '2026-12-28 17:26 PST',
} as const;

export type LenderFeeStatus = 'KNOWN' | 'UNKNOWN' | 'NOT_A_LENDER';

/** One flash lender row, docs-backed, with fee, max-loan rule, chains and gap. */
export interface ScoutFlashLender {
  providerId: number;
  name: string;
  chains: readonly ScoutRegistryChain[];
  docUrl: string;
  docReadAtPt: string;
  feeBps: number | null;
  feeStatus: LenderFeeStatus;
  feeDetail: string;
  maxLoan: string;
  maxLoanSource: string;
  canFundOneTx: boolean;
  gap?: string;
}

const AAVE_DOC = 'https://aave.com/docs/aave-v3/guides/flash-loans';
const BALANCER_V2_DOC = 'https://docs-v2.balancer.fi/reference/contracts/flash-loans.html';
const MORPHO_DOC = 'https://docs.morpho.org/learn/concepts/flashloans/';
const UNI_V3_DOC = 'https://developers.uniswap.org/docs/get-started/concepts/fees';
const COMPOUND_DOC = 'https://docs.compound.finance/';
const EULER_DOC = 'https://docs.euler.finance/build/evk/interacting-with-vaults';
const SPARK_DOC = 'https://docs.spark.finance/dev/sparklend/features/flash-loans';
const UNI_V2_DOC = 'https://docs.uniswap.org/contracts/v2/guides/smart-contract-integration/using-flash-swaps';
const EQUALIZER_DOC = 'https://docs.equalizer.exchange/';
const DYDX_DOC = 'https://docs.dydx.xyz/';
const SKY_DOC = 'https://developers.skyeco.com/protocol/liquidity/dai-flash-mint/';
const BALANCER_V3_DOC = 'https://docs.balancer.fi/concepts/vault/flash-loans.html';
const V4_DOC = 'https://developers.uniswap.org/docs/protocols/v4/concepts/flash-accounting';
const PANCAKE_V2_DOC = 'https://docs.pancakeswap.finance/trade/pancakeswap-exchange/trade';
const PANCAKE_V3_DOC = 'https://docs.pancakeswap.finance/trading-tools/building-trading-agents-on-pancakeswap-v3';
const DODO_DOC = 'https://docs.dodoex.io/en/developer/contracts/dodo-v1-v2/guides/flash-loan';
const FLUID_DOC = 'https://docs.fluid.instadapp.io/autogenerated-docs/periphery/liquidation/implementations/implementationsV1.sol/interface.InstaFlashInterface.html';

const READ_AT = '2026-12-23 15:35:56 PST';

/** All 18 provider ids from contracts/FlashLiquidator.sol, each docs-backed. */
export const SCOUT_FLASH_LENDERS: readonly ScoutFlashLender[] = [
  {
    providerId: 1, name: 'Aave V3 Pool (flashLoanSimple)', chains: ['ethereum', 'base', 'arbitrum'], docUrl: AAVE_DOC, docReadAtPt: READ_AT,
    feeBps: 5, feeStatus: 'KNOWN', feeDetail: '0.05% (5 bps) at deployment; governance can change FLASHLOAN_PREMIUM_TOTAL (live read 5 bps on chains 1, 8453, 42161 at 2026-12-25 11:40 PST).',
    maxLoan: 'No fixed cap stated; live available liquidity is the aToken balance of the asset (matrix reads WETH/USDC at pinned blocks).', maxLoanSource: 'data/canon/arbitrage.json provider 1 and docs/canon/flash-lenders-2026-12-23.md P01', canFundOneTx: true,
  },
  {
    providerId: 2, name: 'Balancer V2 Vault', chains: ['ethereum', 'base', 'arbitrum'], docUrl: BALANCER_V2_DOC, docReadAtPt: '2026-12-28 17:26 PST',
    feeBps: 0, feeStatus: 'KNOWN', feeDetail: 'Docs say currently 0 fees for flash loans; live collector getFlashLoanFeePercentage 0 on three chains at 2026-12-25 11:40 PST.',
    maxLoan: 'No fixed cap stated; Vault token balance is the upper bound, not a per-pool cap.', maxLoanSource: 'docs-v2.balancer.fi flash-loans page and data/lender-chain-matrix.json P02', canFundOneTx: true,
  },
  {
    providerId: 3, name: 'Morpho Blue', chains: ['ethereum', 'base'], docUrl: MORPHO_DOC, docReadAtPt: '2026-12-23 15:35:57 PST',
    feeBps: 0, feeStatus: 'KNOWN', feeDetail: 'Morpho docs state flashFee is zero (read 2026-12-25 21:01 PST).',
    maxLoan: 'No fixed cap stated; Morpho contract token balance is the upper bound.', maxLoanSource: 'data/lender-chain-matrix.json P03 feeReads and docs/canon/flash-lenders-2026-12-23.md', canFundOneTx: true,
  },
  {
    providerId: 4, name: 'Uniswap V3 pool', chains: ['ethereum', 'base', 'arbitrum'], docUrl: UNI_V3_DOC, docReadAtPt: '2026-12-23 15:36:25 PST',
    feeBps: null, feeStatus: 'UNKNOWN', feeDetail: 'UNKNOWN from docs: read pool.fee() live (500 fee tier = 5 bps); refuse until read.',
    maxLoan: 'Pool token balance at the pinned block; the pool must be owner-allowlisted and come from the configured V3 factory.', maxLoanSource: 'data/lender-chain-matrix.json P04 and src/lender-rules.ts', canFundOneTx: true,
  },
  {
    providerId: 5, name: 'Compound V3 Comet', chains: ['ethereum', 'base'], docUrl: COMPOUND_DOC, docReadAtPt: '2026-12-23 15:35:57 PST',
    feeBps: null, feeStatus: 'NOT_A_LENDER', feeDetail: 'NOT A FLASH LENDER: no flashLoan function; no numeric flash fee exists.',
    maxLoan: 'Not applicable: Compound III Comet cannot fund a one-transaction swap-then-repay.', maxLoanSource: 'data/lender-chain-matrix.json P05', canFundOneTx: false,
  },
  {
    providerId: 6, name: 'Euler V2 EVault', chains: ['ethereum', 'base'], docUrl: EULER_DOC, docReadAtPt: '2026-12-23 15:35:58 PST',
    feeBps: null, feeStatus: 'UNKNOWN', feeDetail: 'UNKNOWN from docs: normally 0 bps built-in but a configured hook can impose a fee; read hookConfig() live and refuse until read.',
    maxLoan: 'Vault asset balance; the vault holds only its configured asset.', maxLoanSource: 'data/lender-chain-matrix.json P06 and data/canon/arbitrage.json provider 6', canFundOneTx: true,
  },
  {
    providerId: 7, name: 'Spark Pool', chains: ['ethereum'], docUrl: SPARK_DOC, docReadAtPt: '2026-12-23 15:35:57 PST',
    feeBps: null, feeStatus: 'UNKNOWN', feeDetail: 'UNKNOWN from docs: governance-set bps read from FLASHLOAN_PREMIUM_TOTAL(); live read 0 bps at 2026-12-25 11:40 PST; always read live.',
    maxLoan: 'No fixed cap stated; aToken balance of the reserve.', maxLoanSource: 'data/lender-chain-matrix.json P07', canFundOneTx: true,
  },
  {
    providerId: 8, name: 'Uniswap V2 pair', chains: ['ethereum', 'base'], docUrl: UNI_V2_DOC, docReadAtPt: '2026-12-23 15:35:57 PST',
    feeBps: 30, feeStatus: 'KNOWN', feeDetail: '0.3% (30 bps) LP fee on the flash swap; direct repayment about 30.09 bps.',
    maxLoan: 'Pair token balance at the pinned block; pair must be owner-allowlisted.', maxLoanSource: 'data/lender-chain-matrix.json P08 and U05-1', canFundOneTx: true,
  },
  {
    providerId: 9, name: 'Equalizer', chains: [], docUrl: EQUALIZER_DOC, docReadAtPt: '2026-12-23 15:35:57 PST',
    feeBps: null, feeStatus: 'UNKNOWN', feeDetail: 'UNKNOWN: docs state no flash-loan fee or facility; no verified deployment on any chain.',
    maxLoan: 'Not read: no confirmed deployment on any chain.', maxLoanSource: 'data/lender-chain-matrix.json P09', canFundOneTx: false,
  },
  {
    providerId: 10, name: 'dYdX Solo Margin', chains: ['ethereum'], docUrl: DYDX_DOC, docReadAtPt: '2026-12-23 15:35:57 PST',
    feeBps: null, feeStatus: 'UNKNOWN', feeDetail: 'UNKNOWN: docs cover v4 only and state no Solo flash-loan fee; Solo markets are closing and not lendable.',
    maxLoan: 'Not lendable: Solo markets are closing; proof test only.', maxLoanSource: 'data/lender-chain-matrix.json P10', canFundOneTx: false,
  },
  {
    providerId: 11, name: 'Maker / Sky DssFlash', chains: ['ethereum'], docUrl: SKY_DOC, docReadAtPt: '2026-12-23 15:35:57 PST',
    feeBps: null, feeStatus: 'UNKNOWN', feeDetail: 'UNKNOWN: minting fee is toll in wad; live flashFee(DAI, 1e18) read 0 wei at 2026-12-25 11:40 PST; read live per amount.',
    maxLoan: 'DAI only; maxFlashLoan(DAI) = 500,000,000 DAI at 2026-12-25 11:40 PST.', maxLoanSource: 'data/lender-chain-matrix.json P11', canFundOneTx: true,
  },
  {
    providerId: 12, name: 'Aave V3 Pool (batch flashLoan)', chains: ['ethereum', 'base', 'arbitrum'], docUrl: AAVE_DOC, docReadAtPt: READ_AT,
    feeBps: 5, feeStatus: 'KNOWN', feeDetail: 'Same Pool as provider 1: 5 bps at deployment; live 5 bps on three chains at 2026-12-25 11:40 PST.',
    maxLoan: 'No fixed cap stated; aToken balance per reserve.', maxLoanSource: 'data/lender-chain-matrix.json P12', canFundOneTx: true,
  },
  {
    providerId: 13, name: 'Balancer V3 Vault', chains: ['ethereum', 'base', 'arbitrum'], docUrl: BALANCER_V3_DOC, docReadAtPt: '2026-12-23 15:35:57 PST',
    feeBps: 0, feeStatus: 'KNOWN', feeDetail: '0 bps: flash-loans page states no number; Balancer protocol-fees page states flash loan fees are currently disabled (read 2026-12-25 21:01 PST).',
    maxLoan: 'Assets held by the Vault; no per-asset cap stated; Vault code present on three chains.', maxLoanSource: 'data/lender-chain-matrix.json P13 feeReads', canFundOneTx: true,
    gap: 'Flash-loans page has no numeric fee; numeric value came from the separate protocol-fees page read 2026-12-25 21:01 PST.',
  },
  {
    providerId: 14, name: 'Uniswap V4 PoolManager', chains: ['ethereum', 'base'], docUrl: V4_DOC, docReadAtPt: '2026-12-23 15:36:25 PST',
    feeBps: 0, feeStatus: 'KNOWN', feeDetail: '0 bps: v4 flash accounting is free flash loans (Uniswap v4 Core Audit, read 2026-12-25 21:01 PST); swap-leg LP fee is dynamic per pool 0% to 100%.',
    maxLoan: 'Currencies held by PoolManager; pool key must be owner-allowlisted; Arbitrum PoolManager is a candidate only.', maxLoanSource: 'data/lender-chain-matrix.json P14', canFundOneTx: true,
  },
  {
    providerId: 15, name: 'PancakeSwap V2 pair', chains: ['ethereum'], docUrl: PANCAKE_V2_DOC, docReadAtPt: '2026-12-23 15:35:58 PST',
    feeBps: 25, feeStatus: 'KNOWN', feeDetail: 'Fixed 0.25% (25 bps) trading fee: 0.17% LP, 0.0225% treasury, 0.0575% CAKE buyback.',
    maxLoan: 'Pair token balance; pair must be owner-allowlisted.', maxLoanSource: 'data/lender-chain-matrix.json P15 and L13-1', canFundOneTx: true,
  },
  {
    providerId: 16, name: 'PancakeSwap V3 pool', chains: ['ethereum'], docUrl: PANCAKE_V3_DOC, docReadAtPt: '2026-12-23 15:35:58 PST',
    feeBps: null, feeStatus: 'UNKNOWN', feeDetail: 'UNKNOWN from docs: fee tiers 100/500/2500/10000; read pool.fee() live and refuse until read.',
    maxLoan: 'Pool token balance; pool must be owner-allowlisted.', maxLoanSource: 'data/lender-chain-matrix.json P16', canFundOneTx: true,
  },
  {
    providerId: 17, name: 'DODO pool', chains: ['ethereum'], docUrl: DODO_DOC, docReadAtPt: '2026-12-23 15:35:58 PST',
    feeBps: null, feeStatus: 'UNKNOWN', feeDetail: 'UNKNOWN numeric bps: docs use the preview transaction fee as the flash-loan fee and charge no other fees; read preview fee live and refuse until read.',
    maxLoan: 'Pool base and quote token balances at the pinned block; enabled on Ethereum only.', maxLoanSource: 'data/lender-chain-matrix.json P17', canFundOneTx: true,
    gap: 'Fee is a variable preview transaction fee, not a fixed bps; no single number is published.',
  },
  {
    providerId: 18, name: 'Fluid / Instadapp', chains: ['ethereum'], docUrl: FLUID_DOC, docReadAtPt: '2026-12-23 15:35:58 PST',
    feeBps: 5, feeStatus: 'KNOWN', feeDetail: '5 bps for route 9: interface page states no number; live InstaFeeBPS() = 5 and calculateFeeBPS(9, contract) = 5 at 2026-12-25 21:00:51 PST.',
    maxLoan: 'Tokens in the flashLoan tokens array; aggregator token balance; route fixed to 9.', maxLoanSource: 'data/lender-chain-matrix.json P18 feeReads', canFundOneTx: true,
    gap: 'Docs page states no fee number; 5 bps is the live route-9 read at 2026-12-25 21:00:51 PST.',
  },
];

export type ScoutApiKind = 'explorer' | 'price-api' | 'relay' | 'venue-api' | 'solana-rpc';
export type ScoutApiStatus = 'WIRED' | 'NEEDS_KEY' | 'FAILED' | 'NOT_WIRED';

/** One explorer or API the code reads, with exact env name and docs read. */
export interface ScoutApiSource {
  id: string;
  kind: ScoutApiKind;
  envNames: readonly string[];
  docUrl: string;
  docReadAtPt: string;
  chains: readonly string[];
  status: ScoutApiStatus;
  detail: string;
}

export const SCOUT_APIS: readonly ScoutApiSource[] = [
  {
    id: 'etherscan-v2', kind: 'explorer', envNames: ['ETHERSCAN_API_KEY'],
    docUrl: 'https://docs.etherscan.io/llms.txt', docReadAtPt: '2026-12-28 17:25 PST',
    chains: ['ethereum', 'base', 'arbitrum'], status: 'WIRED',
    detail: 'Etherscan V2: one free API key works across all supported chains (docs: 50+ chains); endpoint https://api.etherscan.io/v2/api?chainid={1|8453|42161}&module=...; client in src/api-clients.ts etherscanV2/etherscanSource/etherscanTxList/etherscanLogs.',
  },
  {
    id: 'etherscan-v2-supported-chains', kind: 'explorer', envNames: ['ETHERSCAN_API_KEY'],
    docUrl: 'https://docs.etherscan.io/supported-chains.md', docReadAtPt: '2026-12-28 17:25 PST',
    chains: ['ethereum', 'base', 'arbitrum'], status: 'WIRED',
    detail: 'Supported chain list linked from https://docs.etherscan.io/llms.txt; Base (8453) and Arbitrum (42161) are covered by the same key; a plan may still refuse a specific chain and that refusal is recorded FAILED, never zero.',
  },
  {
    id: 'jupiter-swap-v1', kind: 'venue-api', envNames: [], docUrl: 'https://dev.jup.ag/docs/swap-api/get-quote', docReadAtPt: '2026-12-28 17:26 PST',
    chains: ['solana'], status: 'WIRED',
    detail: 'Keyless quote endpoint https://lite-api.jup.ag/swap/v1/quote via src/api-clients.ts jupiterQuote and src/solana.ts jupiterOrderQuote; paced at 2,000 ms under the keyless limit.',
  },
  {
    id: 'solana-rpc', kind: 'solana-rpc', envNames: ['SOL_RPC'], docUrl: 'https://solana.com/developers/docs/core', docReadAtPt: '2026-12-28 17:26 PST',
    chains: ['solana'], status: 'NEEDS_KEY',
    detail: 'Solana mainnet HTTP RPC URL in SOL_RPC; missing SOL_RPC refuses loudly. The public mainnet endpoint is recorded in config/rate-budget.json.',
  },
  {
    id: 'oneinch-swap', kind: 'venue-api', envNames: ['ONEINCH_API'], docUrl: 'https://business.1inch.com/portal/documentation/apis/swap', docReadAtPt: '2026-12-28 17:26 PST',
    chains: ['ethereum', 'base', 'arbitrum'], status: 'NEEDS_KEY',
    detail: 'Read-only client in src/api-clients.ts; the src/api-routes.ts layer marks the 1inch key dead; no key value is read or printed.',
  },
  {
    id: 'coinmarketcap', kind: 'price-api', envNames: ['COINMARKETCAP_API_KEY'], docUrl: 'https://coinmarketcap.com/api/documentation/v1/', docReadAtPt: '2026-12-23 15:35:56 PST',
    chains: ['ethereum', 'base', 'arbitrum'], status: 'NEEDS_KEY',
    detail: 'ETH/USD for gas and net (src/price-usd.ts); missing key falls back to the Aave oracle and says why.',
  },
  {
    id: 'cryptocompare', kind: 'price-api', envNames: ['CRYPTOCOMPARE_API_KEY'], docUrl: 'https://developers.coindesk.com/documentation/data-api/introduction', docReadAtPt: '2026-12-23 15:35:56 PST',
    chains: ['ethereum', 'base', 'arbitrum'], status: 'NEEDS_KEY',
    detail: 'CoinDesk Data API, formerly CryptoCompare (src/price-usd.ts).',
  },
  {
    id: 'supabase-relay', kind: 'relay', envNames: ['SUPABASE_URL', 'SUPABASE_SECRET_KEY'], docUrl: 'https://supabase.com/docs/guides/database/overview', docReadAtPt: '2026-12-23 15:35:56 PST',
    chains: ['ethereum', 'base', 'arbitrum'], status: 'NEEDS_KEY',
    detail: 'Webhook/ledger relay (src/supabase.ts); missing URL or key is NEEDS_KEY, never a silent drop.',
  },
  {
    id: 'alert-channels', kind: 'relay', envNames: ['ALERT_WEBHOOK_URL', 'TELEGRAM_BOT_TOKEN', 'TELEGRAM_CHAT_ID', 'ALERT_NTFY_URL', 'ALERT_NTFY_TOPIC'], docUrl: 'https://docs.ntfy.sh/publish/', docReadAtPt: '2026-12-23 15:35:56 PST',
    chains: ['ethereum', 'base', 'arbitrum', 'solana'], status: 'NEEDS_KEY',
    detail: 'Alert delivery (src/alerts.ts); no channel gives delivery status NOT_SENT_NO_DELIVERY_CHANNEL.',
  },
  {
    id: 'balancer-pools-api', kind: 'venue-api', envNames: [], docUrl: 'https://api.balancer.fi/pools/1', docReadAtPt: '2026-12-25 22:51:56 PST',
    chains: ['ethereum', 'base', 'arbitrum'], status: 'FAILED',
    detail: 'FAILED: api.balancer.fi/pools/1 did not answer from the workspace at 2026-12-25 22:51:56 PST (network or DNS blocked); pool ids are a live fact and are not invented.',
  },
];

const PT_STAMP = /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}(:\d{2})? PST$/;
const HTTPS = /^https:\/\/\S+$/;

export interface ScoutRegistryValidation {
  ok: boolean;
  problems: string[];
  counts: {
    chains: number;
    scannerChains: number;
    venues: number;
    quotedVenues: number;
    documentedNotQuoted: number;
    lenders: number;
    apis: number;
    v4FlashIds: number;
  };
}

const REQUIRED_VENUE_IDS = [
  'ethereum-uniswap-v4',
  'ethereum-curve',
  'ethereum-balancer-v2',
  'ethereum-1inch',
  'base-aerodrome-v2',
  'base-sushiswap',
  'arbitrum-camelot-v2',
  'optimism-velodrome',
  'solana-jupiter',
  'solana-raydium',
  'solana-orca-whirlpool',
] as const;

/**
 * Fails loudly on a missing official doc, a missing or malformed California
 * read time, a FAILED doc without a reason, a missing required venue, a
 * missing provider id, an invented V4 flash id, or an explorer without the
 * single ETHERSCAN_API_KEY env name. No network call and no key read.
 */
export function validateScoutRegistry(
  venues: readonly ScoutVenue[] = SCOUT_VENUES,
  lenders: readonly ScoutFlashLender[] = SCOUT_FLASH_LENDERS,
  apis: readonly ScoutApiSource[] = SCOUT_APIS,
): ScoutRegistryValidation {
  const problems: string[] = [];
  const venueIds = new Set<string>();
  for (const item of venues) {
    if (venueIds.has(item.id)) problems.push(`venue id ${item.id} is duplicated`);
    venueIds.add(item.id);
    if (!SCOUT_REGISTRY_CHAINS.includes(item.chain)) problems.push(`venue ${item.id} names unknown chain ${item.chain}`);
    if (!HTTPS.test(item.docs.url)) problems.push(`venue ${item.id} docs URL must be https: ${item.docs.url}`);
    if (!PT_STAMP.test(item.docs.readAtPt)) problems.push(`venue ${item.id} docs readAtPt must be a California PST time: ${JSON.stringify(item.docs.readAtPt)}`);
    if (item.docs.status === 'READ' && item.docs.note.trim() === '') problems.push(`venue ${item.id} is READ but has no note`);
    if (item.docs.status === 'FAILED' && (item.docs.reason ?? '').trim() === '') problems.push(`venue ${item.id} is FAILED without a reason`);
    if (item.chain === 'optimism' && item.quoteStatus !== 'OUTSIDE_SCANNER') problems.push(`venue ${item.id} on optimism must stay OUTSIDE_SCANNER`);
    if (item.family === 'solana' && item.chain !== 'solana') problems.push(`venue ${item.id} is solana family on chain ${item.chain}`);
  }
  for (const chain of SCOUT_SCAN_CHAINS) {
    if (!venues.some((item) => item.chain === chain)) problems.push(`scanner chain ${chain} has no venue row`);
  }
  for (const id of REQUIRED_VENUE_IDS) {
    if (!venueIds.has(id)) problems.push(`required venue ${id} is missing from the registry`);
  }
  const ids = lenders.map((item) => item.providerId).sort((a, b) => a - b);
  const expected = Array.from({ length: 18 }, (_, index) => index + 1);
  if (JSON.stringify(ids) !== JSON.stringify(expected)) {
    problems.push(`lender ids must be exactly 1..18, got ${JSON.stringify(ids)}`);
  }
  for (const lender of lenders) {
    if (!HTTPS.test(lender.docUrl)) problems.push(`lender ${lender.providerId} doc URL must be https: ${lender.docUrl}`);
    if (!PT_STAMP.test(lender.docReadAtPt)) problems.push(`lender ${lender.providerId} docReadAtPt must be a California PST time: ${JSON.stringify(lender.docReadAtPt)}`);
    if (lender.feeStatus === 'UNKNOWN' && lender.feeBps !== null) problems.push(`lender ${lender.providerId} fee is UNKNOWN but carries bps ${lender.feeBps}`);
    if (lender.feeStatus === 'KNOWN' && (lender.feeBps === null || !Number.isFinite(lender.feeBps) || lender.feeBps < 0)) {
      problems.push(`lender ${lender.providerId} fee is KNOWN without a numeric bps`);
    }
    if (lender.feeStatus === 'NOT_A_LENDER' && lender.canFundOneTx) problems.push(`lender ${lender.providerId} is NOT_A_LENDER but claims it can fund one transaction`);
    if (lender.maxLoan.trim() === '') problems.push(`lender ${lender.providerId} has no max-loan rule`);
    if (lender.feeDetail.trim() === '') problems.push(`lender ${lender.providerId} has no fee detail`);
    for (const chain of lender.chains) {
      if (!SCOUT_REGISTRY_CHAINS.includes(chain)) problems.push(`lender ${lender.providerId} names unknown chain ${chain}`);
    }
  }
  for (const gapId of [13, 17, 18]) {
    const lender = lenders.find((item) => item.providerId === gapId);
    if (lender === undefined || (lender.gap ?? '').trim() === '') problems.push(`gap lender ${gapId} must keep its recorded gap note`);
  }
  if (UNISWAP_V4_FLASH_ID_GAP.providerId !== null) problems.push('Uniswap V4 must not have an invented flash id');
  if (lenders.some((item) => /v4/i.test(item.name) && item.providerId > 18)) problems.push('no flash id outside 1..18 may claim a Uniswap V4 flash lender');
  const etherscan = apis.find((item) => item.id === 'etherscan-v2');
  if (etherscan === undefined) {
    problems.push('Etherscan V2 API row is missing');
  } else {
    if (JSON.stringify(etherscan.envNames) !== JSON.stringify(['ETHERSCAN_API_KEY'])) {
      problems.push(`Etherscan V2 must read only ETHERSCAN_API_KEY, got ${JSON.stringify(etherscan.envNames)}`);
    }
    if (!etherscan.docUrl.startsWith('https://docs.etherscan.io/')) problems.push('Etherscan V2 doc URL must be on docs.etherscan.io');
    if (!PT_STAMP.test(etherscan.docReadAtPt)) problems.push('Etherscan V2 doc read time must be a California PST time');
  }
  for (const api of apis) {
    if (!HTTPS.test(api.docUrl) && api.status !== 'FAILED') problems.push(`API ${api.id} doc URL must be https: ${api.docUrl}`);
    if (!PT_STAMP.test(api.docReadAtPt)) problems.push(`API ${api.id} docReadAtPt must be a California PST time: ${JSON.stringify(api.docReadAtPt)}`);
  }
  for (const failed of SCOUT_FAILED_DOC_READS) {
    if (failed.status !== 'FAILED') problems.push(`failed doc row ${failed.url} must have status FAILED`);
    if ((failed.reason ?? '').trim() === '') problems.push(`failed doc row ${failed.url} must give the failure reason`);
    if (!PT_STAMP.test(failed.readAtPt)) problems.push(`failed doc row ${failed.url} must carry a California PST read time`);
  }
  return {
    ok: problems.length === 0,
    problems,
    counts: {
      chains: SCOUT_REGISTRY_CHAINS.length,
      scannerChains: SCOUT_SCAN_CHAINS.length,
      venues: venues.length,
      quotedVenues: venues.filter((item) => item.quoteStatus === 'QUOTED_IN_CODE').length,
      documentedNotQuoted: venues.filter((item) => item.quoteStatus === 'DOCUMENTED_NOT_QUOTED').length,
      lenders: lenders.length,
      apis: apis.length,
      v4FlashIds: lenders.filter((item) => /v4/i.test(item.name) && item.providerId > 18).length,
    },
  };
}

/** A flash lender row the scanner can use (fits src/system-one.ts ScoutLender). */
export function scoutLenderRows(lenders: readonly ScoutFlashLender[] = SCOUT_FLASH_LENDERS): ScoutLender[] {
  return lenders.map((lender) => ({
    id: `provider-${lender.providerId}`,
    name: lender.name,
    chains: [...lender.chains],
    feeBps: lender.feeBps,
  }));
}

/** Synthetic Solana lender so Solana combinations are counted and refused loudly. */
export const SOLANA_NO_FLASH_LENDER: ScoutLender = {
  id: 'solana-no-flash-lender',
  name: 'Solana flash lender (none integrated)',
  chains: ['solana'],
  feeBps: null,
};

export type ScoutDirection = 'A->B' | 'B->A';

/** One pair x venue x lender x direction combination on one chain. */
export interface ScoutPlanRow {
  key: string;
  chain: ScoutScanChain;
  pairId: string;
  venue: string;
  lenderId: string;
  direction: ScoutDirection;
  eligible: boolean;
  blocker?: 'lender_not_on_chain' | 'lender_fee_unknown';
}

export interface ScoutPlanBlocker {
  key: string;
  chain: ScoutScanChain;
  code: 'lender_not_on_chain' | 'lender_fee_unknown' | 'no_solana_flash_lender';
  reason: string;
}

export interface ScoutPlan {
  total: number;
  eligible: number;
  byChain: Record<ScoutScanChain, number>;
  rows: ScoutPlanRow[];
  blockers: ScoutPlanBlocker[];
}

/**
 * Every pair x flash lender x venue x both directions on every chain. A loss
 * one way is kept as the opposite direction row. Each ineligible row carries
 * its named blocker; nothing is silently dropped.
 */
export function buildScoutPlan(pairs: readonly ScoutPair[], lenders: readonly ScoutLender[]): ScoutPlan {
  const rows: ScoutPlanRow[] = [];
  const blockers: ScoutPlanBlocker[] = [];
  const byChain: Record<ScoutScanChain, number> = { ethereum: 0, base: 0, arbitrum: 0, solana: 0 };
  for (const pair of pairs) {
    if (!SCOUT_SCAN_CHAINS.includes(pair.chain as ScoutScanChain)) continue;
    const chain = pair.chain as ScoutScanChain;
    for (const lender of lenders) {
      const onChain = lender.chains.includes(chain);
      const feeKnown = lender.feeBps !== null && Number.isFinite(lender.feeBps) && lender.feeBps >= 0;
      for (const venue of pair.venues) {
        for (const direction of ['A->B', 'B->A'] as const) {
          const key = `${chain}:${pair.id}:${venue}:${lender.id}:${direction}`;
          const row: ScoutPlanRow = {
            key,
            chain,
            pairId: pair.id,
            venue,
            lenderId: lender.id,
            direction,
            eligible: onChain && feeKnown,
            ...(!onChain ? { blocker: 'lender_not_on_chain' as const } : !feeKnown ? { blocker: 'lender_fee_unknown' as const } : {}),
          };
          rows.push(row);
          byChain[chain] += 1;
          if (!onChain) {
            blockers.push({ key, chain, code: 'lender_not_on_chain', reason: `${lender.name} does not fund ${chain}` });
          } else if (!feeKnown) {
            const code = chain === 'solana' && lender.id === SOLANA_NO_FLASH_LENDER.id ? 'no_solana_flash_lender' : 'lender_fee_unknown';
            blockers.push({
              key,
              chain,
              code,
              reason:
                code === 'no_solana_flash_lender'
                  ? 'no Solana flash lender exists in the repo; the Solana quote is a venue gap with lender fee UNKNOWN, never zero'
                  : `${lender.name} has no known fee; true net cannot be proven`,
            });
          }
        }
      }
    }
  }
  return {
    total: rows.length,
    eligible: rows.filter((row) => row.eligible).length,
    byChain,
    rows,
    blockers,
  };
}

/** Venice the four scanner chains plus the documented venues that need a live fact. */
export function unquotedVenueGaps(venues: readonly ScoutVenue[] = SCOUT_VENUES): { id: string; chain: string; why: string }[] {
  return venues
    .filter((item) => item.quoteStatus !== 'QUOTED_IN_CODE')
    .map((item) => ({ id: item.id, chain: item.chain, why: item.note }));
}
