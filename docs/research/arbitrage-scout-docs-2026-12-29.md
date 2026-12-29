# Arbitrage scout radar docs — 2026-12-29

This record logs the official documentation read for every venue, flash lender
and explorer the arbitrage finder covers, with URL and California read time
(PST). A row that could not be read is logged `FAILED` with its reason and is
never shown as zero or empty. The machine-readable copy of these rows is
`src/scout-radar.ts` (`SCOUT_VENUES`, `SCOUT_FLASH_LENDERS`, `SCOUT_APIS`,
`SCOUT_FAILED_DOC_READS`, `UNISWAP_V4_FLASH_ID_GAP`), enforced by
`tests/scout-radar.test.ts` and `validateScoutRegistry()`.

Read-only: no key was read, no transaction was signed, no contract was changed,
no deploy ran.

## 1. Scanner chains

One scanner covers four chains: Ethereum mainnet (1), Base (8453), Arbitrum One
(42161), Solana mainnet. Optimism Velodrome is documented because the 2026-12-28
venue matrix marked it notRead, and is kept outside the four-chain scanner
(`OUTSIDE_SCANNER`).

## 2. Venues: official docs read

| Venue | Chain | Version | Docs URL | Read at (PST) | Result and note |
|---|---|---|---|---|---|
| Uniswap V4 | Ethereum, Base, Arbitrum | V4 PoolManager singleton | https://developers.uniswap.org/docs/protocols/v4/deployments | 2026-12-28 17:26 | READ. PoolManager deployed on Ethereum and Base (addresses in provenance); V4 Quoter address on the deployments page. Pool key is a live fact not in the repo, so V4 stays documented-not-quoted. |
| Uniswap V4 flash accounting | Ethereum, Base | flash accounting | https://developers.uniswap.org/docs/protocols/v4/concepts/flash-accounting | 2026-12-28 17:26 | READ. Unlock callback must resolve every currency delta to zero before unlock returns. No separate V4 flash provider id exists (see section 4). |
| Curve | Ethereum, Arbitrum | StableSwap / CryptoSwap Router NG | https://docs.curve.finance/developer/deployments | 2026-12-28 17:25 | READ. Deployments page lists chain deployments; no WETH/USDC pool route is in the repo (live fact). |
| Balancer V2 | Ethereum, Arbitrum | Balancer V2 Vault | https://docs-v2.balancer.fi/reference/contracts/flash-loans.html | 2026-12-28 17:26 | READ. Flash loans currently charge 0 fees; Vault is the single entry point. Pool id not in the repo (live fact). |
| 1inch | Ethereum, Base, Arbitrum | 1inch Swap API Classic | https://business.1inch.com/portal/documentation/apis/swap | 2026-12-28 17:26 | READ. Classic swaps on chains 1, 8453 and 42161; Solana intent swaps are not Classic. The 1inch key is marked dead in src/api-routes.ts, so no quote key is present. |
| Aerodrome V2 | Base | v2 volatile/stable pools | https://aerodrome.finance/docs | 2026-12-28 17:25 | READ. Base DEX with v2 pools and Slipstream concentrated liquidity; 2026 merge with Velodrome to Aero. V2 pool addresses not in repo (live fact). |
| Aerodrome Slipstream | Base | Slipstream | https://aerodrome.finance/security | 2026-12-24 03:21 | READ (venue matrix read). Quoted in code. |
| Base SushiSwap | Base | SushiSwap V2 | https://docs.sushi.com/amm/introduction | 2026-12-28 17:25 | READ. V2 0.30% fee, V3 concentrated liquidity and custom fee tiers. |
| SushiSwap supported chains | Base, Arbitrum | V2 | https://docs.sushi.com/api/supported-chains | 2026-12-28 17:26 | READ. The supported-chains page names the live aggregator endpoint as the source of truth for supported chains (live fact). |
| Camelot V2 | Arbitrum | AMMv2 | https://docs.camelot.exchange/contracts/arbitrum/one-mainnet | 2026-12-28 17:26 | READ. Arbitrum One AMMv2 factory and router listed; AMMv3 and AMMv4 pages listed. |
| Camelot V3 | Arbitrum | AMMv3 | https://docs.camelot.exchange/contracts/arbitrum/one-mainnet | 2026-12-28 17:26 | READ. Quoted in code. |
| Optimism Velodrome | Optimism | Velodrome V2 / Slipstream | https://velodrome.finance/docs | 2026-12-28 17:26 | READ. Optimism liquidity hub; V2 launched 22 June 2023 with concentrated liquidity and dynamic fees. Outside the four-chain scanner. |
| Solana core | Solana | mainnet | https://solana.com/developers/docs/core | 2026-12-28 17:26 | READ. 5,000 lamports per signature, max 1.4M compute units, atomic transactions. |
| Solana Jupiter | Solana | Jupiter Swap API | https://dev.jup.ag/docs/swap-api/get-quote | 2026-12-28 17:26 | READ. Quote takes inputMint, outputMint, amount and slippageBps; keyless quote URL in src/api-clients.ts. |
| Solana Raydium | Solana | Raydium AMM v4 / CPMM / CLMM | https://docs.raydium.io/ | 2026-12-28 17:26 | READ. Direct Raydium program quote not implemented; Jupiter route legs label Raydium pools. |
| Solana Orca Whirlpool | Solana | Whirlpool | https://docs.orca.so/ | 2026-12-28 17:26 | READ. Direct Whirlpool quote not implemented; Jupiter route legs label Whirlpool pools. |
| Uniswap V3 | Ethereum, Base, Arbitrum | V3 SwapRouter02 + QuoterV2 | https://developers.uniswap.org/docs/get-started/concepts/fees | 2026-12-23 15:36:25 | READ (venue matrix). Quoted in code. |
| PancakeSwap V3 | Ethereum, Base, Arbitrum | V3 | https://developer.pancakeswap.finance/contracts/v3/addresses | 2026-12-24 03:18:00 | READ (venue matrix). Quoted in code. |
| BaseSwap | Base | V2 | https://docs.eco.com/sauce-sdk/reference/protocols/baseswap | 2026-12-24 03:18:00 | READ (venue matrix). Fee number UNKNOWN, not zero. |

### FAILED doc reads

| URL | Read at (PST) | Reason |
|---|---|---|
| https://docs.aerodrome.finance/ | 2026-12-28 17:25 | FAILED: page could not be retrieved from the workspace; used https://aerodrome.finance/docs instead. |
| https://docs.velodrome.finance/ | 2026-12-28 17:25 | FAILED: page could not be retrieved from the workspace; used https://velodrome.finance/docs instead. |

## 3. Flash lenders: all 18 provider ids

Each provider id comes from `contracts/FlashLiquidator.sol` and
`data/canon/arbitrage.json`. Fee, max loan and chains below are the recorded
docs-backed values; an UNKNOWN fee stays `null` and the scanner refuses that
lender with `lender_fee_unknown`.

| Id | Lender | Chains | Fee (bps) | Fee status | Max loan rule | Docs URL | Read at (PST) |
|---|---|---|---|---|---|---|---|
| 1 | Aave V3 Pool (flashLoanSimple) | ethereum, base, arbitrum | 5 | KNOWN | No fixed cap; aToken balance per reserve | https://aave.com/docs/aave-v3/guides/flash-loans | 2026-12-23 15:35:56 |
| 2 | Balancer V2 Vault | ethereum, base, arbitrum | 0 | KNOWN | No fixed cap; Vault token balance | https://docs-v2.balancer.fi/reference/contracts/flash-loans.html | 2026-12-28 17:26 |
| 3 | Morpho Blue | ethereum, base | 0 | KNOWN | No fixed cap; Morpho contract token balance | https://docs.morpho.org/learn/concepts/flashloans/ | 2026-12-23 15:35:57 |
| 4 | Uniswap V3 pool | ethereum, base, arbitrum | null | UNKNOWN | Pool token balance; owner-allowlisted pool | https://developers.uniswap.org/docs/get-started/concepts/fees | 2026-12-23 15:36:25 |
| 5 | Compound V3 Comet | ethereum, base | null | NOT_A_LENDER | No flashLoan function; cannot fund one tx | https://docs.compound.finance/ | 2026-12-23 15:35:57 |
| 6 | Euler V2 EVault | ethereum, base | null | UNKNOWN | Vault asset balance; hook can impose a fee | https://docs.euler.finance/build/evk/interacting-with-vaults | 2026-12-23 15:35:58 |
| 7 | Spark Pool | ethereum | null | UNKNOWN | No fixed cap; aToken balance | https://docs.spark.finance/dev/sparklend/features/flash-loans | 2026-12-23 15:35:57 |
| 8 | Uniswap V2 pair | ethereum, base | 30 | KNOWN | Pair token balance; owner-allowlisted pair | https://docs.uniswap.org/contracts/v2/guides/smart-contract-integration/using-flash-swaps | 2026-12-23 15:35:57 |
| 9 | Equalizer | none | null | UNKNOWN | No confirmed deployment on any chain | https://docs.equalizer.exchange/ | 2026-12-23 15:35:57 |
| 10 | dYdX Solo Margin | ethereum | null | UNKNOWN | Solo markets closing; not lendable | https://docs.dydx.xyz/ | 2026-12-23 15:35:57 |
| 11 | Maker / Sky DssFlash | ethereum | null | UNKNOWN | DAI only; maxFlashLoan(DAI) 500,000,000 DAI live read | https://developers.skyeco.com/protocol/liquidity/dai-flash-mint/ | 2026-12-23 15:35:57 |
| 12 | Aave V3 Pool (batch flashLoan) | ethereum, base, arbitrum | 5 | KNOWN | No fixed cap; aToken balance per reserve | https://aave.com/docs/aave-v3/guides/flash-loans | 2026-12-23 15:35:56 |
| 13 | Balancer V3 Vault | ethereum, base, arbitrum | 0 | KNOWN (gap) | Assets held by Vault; no per-asset cap stated | https://docs.balancer.fi/concepts/vault/flash-loans.html | 2026-12-23 15:35:57 |
| 14 | Uniswap V4 PoolManager | ethereum, base | 0 | KNOWN | Currencies held by PoolManager; pool key allowlisted | https://developers.uniswap.org/docs/protocols/v4/concepts/flash-accounting | 2026-12-23 15:36:25 |
| 15 | PancakeSwap V2 pair | ethereum | 25 | KNOWN | Pair token balance; owner-allowlisted | https://docs.pancakeswap.finance/trade/pancakeswap-exchange/trade | 2026-12-23 15:35:58 |
| 16 | PancakeSwap V3 pool | ethereum | null | UNKNOWN | Pool token balance; owner-allowlisted | https://docs.pancakeswap.finance/trading-tools/building-trading-agents-on-pancakeswap-v3 | 2026-12-23 15:35:58 |
| 17 | DODO pool | ethereum | null | UNKNOWN (gap) | Pool base and quote balances | https://docs.dodoex.io/en/developer/contracts/dodo-v1-v2/guides/flash-loan | 2026-12-23 15:35:58 |
| 18 | Fluid / Instadapp | ethereum | 5 | KNOWN (gap) | Tokens in flashLoan array; route fixed to 9 | https://docs.fluid.instadapp.io/autogenerated-docs/periphery/liquidation/implementations/implementationsV1.sol/interface.InstaFlashInterface.html | 2026-12-23 15:35:58 |

### Recorded lender gaps (kept, never filled with an invented number)

- **Id 13 Balancer V3:** flash-loans page states no numeric fee; the numeric
  0 bps comes from the separate Balancer protocol-fees page read
  2026-12-25 21:01 PST, where flash loan fees are disabled.
- **Id 17 DODO:** the fee is the variable preview transaction fee, not a fixed
  bps; no single number is published, so fee stays UNKNOWN.
- **Id 18 Fluid:** the interface page states no fee number; 5 bps is the live
  route-9 read at 2026-12-25 21:00:51 PST.
- **No Uniswap V4 flash id:** provider ids are exactly 1..18; none is a
  separate Uniswap V4 flash lender. V4 liquidity is reached only as provider 14
  (PoolManager). `UNISWAP_V4_FLASH_ID_GAP.providerId` is `null` and
  `validateScoutRegistry()` fails if any id above 18 claims to be a V4 flash
  lender.
- **Solana has no flash lender in the repo:** Solana combinations are counted
  with `SOLANA_NO_FLASH_LENDER` and blocked with `no_solana_flash_lender`; the
  Solana venue quote is a gap with lender fee UNKNOWN, never zero.

## 4. Explorers and APIs

| API | Env name | Chains | Docs URL | Read at (PST) | Status |
|---|---|---|---|---|---|
| Etherscan V2 | `ETHERSCAN_API_KEY` | ethereum (1), base (8453), arbitrum (42161), 50+ EVM chains | https://docs.etherscan.io/llms.txt | 2026-12-28 17:25 | WIRED: one key works across all supported chains; endpoint `https://api.etherscan.io/v2/api?chainid=...`; client in `src/api-clients.ts`. |
| Etherscan V2 supported chains | `ETHERSCAN_API_KEY` | same | https://docs.etherscan.io/supported-chains.md | 2026-12-28 17:25 | WIRED: chain list linked from the llms index; a per-chain plan refusal is logged FAILED, never zero. |
| Jupiter Swap v1 | none (keyless) | solana | https://dev.jup.ag/docs/swap-api/get-quote | 2026-12-28 17:26 | WIRED: keyless quote; paced under the keyless limit. |
| Solana RPC | `SOL_RPC` | solana | https://solana.com/developers/docs/core | 2026-12-28 17:26 | NEEDS_KEY: missing `SOL_RPC` refuses loudly. |
| 1inch Swap API | `ONEINCH_API` | ethereum, base, arbitrum | https://business.1inch.com/portal/documentation/apis/swap | 2026-12-28 17:26 | NEEDS_KEY: key marked dead in the API-routes layer. |
| CoinMarketCap | `COINMARKETCAP_API_KEY` | EVM chains | https://coinmarketcap.com/api/documentation/v1/ | 2026-12-23 15:35:56 | NEEDS_KEY: falls back to Aave oracle with the reason. |
| CoinDesk Data (CryptoCompare) | `CRYPTOCOMPARE_API_KEY` | EVM chains | https://developers.coindesk.com/documentation/data-api/introduction | 2026-12-23 15:35:56 | NEEDS_KEY. |
| Supabase relay | `SUPABASE_URL`, `SUPABASE_SECRET_KEY` | EVM chains | https://supabase.com/docs/guides/database/overview | 2026-12-23 15:35:56 | NEEDS_KEY: no silent drop. |
| Alert channels | `ALERT_WEBHOOK_URL`, `TELEGRAM_BOT_TOKEN`, `TELEGRAM_CHAT_ID`, `ALERT_NTFY_URL`, `ALERT_NTFY_TOPIC` | all | https://docs.ntfy.sh/publish/ | 2026-12-23 15:35:56 | NEEDS_KEY: delivery status NOT_SENT_NO_DELIVERY_CHANNEL when unset. |
| Balancer pools API | none | ethereum, base, arbitrum | https://api.balancer.fi/pools/1 | 2026-12-25 22:51:56 | FAILED: did not answer from the workspace at 2026-12-25 22:51:56 PST. |

Alchemy and the other connected providers are wired only where their own docs
support the read and the project layer records a key. Alchemy is marked key
dead from the 2026-12-23 2:23 PM PST live test, so it is not used for quotes or
explorer reads; Etherscan V2 is the single EVM explorer key.

## 5. Scanner combination plan

`buildScoutPlan(pairs, lenders)` emits one row per
pair x chain x venue x flash lender x direction (`A->B` and `B->A`). Each
ineligible row keeps a named blocker:

- `lender_not_on_chain`: the lender does not fund that chain;
- `lender_fee_unknown`: the lender fee is UNKNOWN, so true net cannot be proven;
- `no_solana_flash_lender`: Solana has no flash lender in the repo.

`scripts/scout-radar.ts` (`npm run scout:radar`) prints the validated registry,
the full plan counts per chain, fresh live quotes (EVM QuoterV2 on the three
executable pairs and the fresh keyless Jupiter quote on Solana) and runs
`runSystemOnePass` so only strictly positive net after gas, swap fees and flash
fee becomes a candidate. There is no profit floor: the highest net candidate is
taken. Rate limits are respected through `sharedRateBudget` job
`scout-radar` and the first limit error backs off.

## 6. Remaining items that need Chenzo or an outside live fact

Every remaining item needs one of: a key, money, a signature, a decision, or an
outside live fact.

1. Send gate open and a signing key: live submission stays SHADOW with
   `sends:false`; opening it needs Chenzo's key and explicit confirmation.
2. Alert delivery keys (`ALERT_WEBHOOK_URL`, `TELEGRAM_*`, or
   `ALERT_NTFY_URL` + `ALERT_NTFY_TOPIC`).
3. `SOL_RPC` URL for Solana RPC reads; Jupiter quotes are keyless.
4. Price API keys (`COINMARKETCAP_API_KEY`, `CRYPTOCOMPARE_API_KEY`) for extra
   feeds; the Aave oracle fallback works without them.
5. Supabase relay credentials (`SUPABASE_URL`, `SUPABASE_SECRET_KEY`).
6. Live facts: Uniswap V4 PoolKey for WETH/USDC, Curve pool routes, Balancer
   pool ids, Base SushiSwap factory, Aerodrome V2 pairs, Camelot V2 pool fee,
   1inch key status and the BaseSwap fee number.
7. Solana flash lender: the repo has no Solana flash lender; a decision to add
   one is needed before Solana can execute rather than quote a venue gap.
8. A live positive route: at the last read there were 0 positive routes; the
   scanner waits for a live market gap.
