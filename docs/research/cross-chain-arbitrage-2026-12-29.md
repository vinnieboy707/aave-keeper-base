# Cross-chain arbitrage in the scout radar: sources, claims, pricing and live scan (2026-12-29)

Research and wiring ordered by Chenzo on 2026-12-28 8:56 PM PT. All source read times are California time (PST, UTC-8 on 2026-12-28). Every hard number below is bound to its source URL and read time. A page or figure that failed is marked FAILED with the reason, never zero.

No money was sent, no funds were moved, no key value was printed. The radar stays read-only and `sends:false`; signing or bridging real funds needs Chenzo's yes.

## 1. Sources read

| Id | Source | URL | Read at (PST) | Status | What it gives |
|---|---|---|---|---|---|
| `chainflip-pricing` | Chainflip, "Cross-Chain Arbitrage: Pricing a Profitable Route" | https://chainflip.io/blog/cross-chain-arbitrage-profitable-route-pricing-guide | 2026-12-28 20:56 PST | READ | Breakeven formula, 0.10% flat Chainflip fee, Stargate/Across comparison, $10,000 worked example, 1.5x skip rule, gas and slippage examples |
| `0x-cross-chain-api` | 0x Cross-Chain API introduction | https://docs.0x.org/cross-chain/cross-chain-api/introduction | 2026-12-28 20:56 PST | READ | Quote -> sign origin tx -> bridge -> poll `/status`; chains; multiple bridge providers |
| `arxiv-2501-17335` | "Cross-Chain Arbitrage: The Next Frontier of MEV in Decentralized Finance" | https://arxiv.org/abs/2501.17335 | 2026-12-28 20:56 PST | READ | 242,535 arbitrages, $868.64M volume, nine chains, 5.5x growth, 66.96% inventory at about 9 s vs bridge-based at about 242 s |
| `emergentmind-cross-chain` | Emergent Mind, Cross-Chain Arbitrage | https://www.emergentmind.com/topics/cross-chain-arbitrage | 2026-12-28 20:56 PST | READ | Settlement latency, minimum spread under price risk, inventory vs bridge execution, bridge risk |

Auxiliary documentation read for the bridge clients (also in `src/cross-chain-radar.ts`):

| URL | Read at (PST) | Status / use |
|---|---|---|
| https://docs.0x.org/api-reference/cross-chain-ap-is/cross-chain/cross-chain-get-quotes.md | 2026-12-28 20:59 PST | READ: `/cross-chain/quotes` parameters and defaults |
| https://docs.0x.org/cross-chain/cross-chain-api/key-concepts/understanding-bridging-costs.md | 2026-12-28 20:59 PST | READ: fee fields and bridging cost |
| https://docs.0x.org/cross-chain/cross-chain-api/guides/tracking-cross-chain-swaps.md | 2026-12-28 20:59 PST | READ: `/cross-chain/status` polling |
| https://docs.0x.org/docs/introduction/supported-chains.md | 2026-12-28 20:59 PST | READ: chain list and Solana chain id `999999999991` |
| https://docs.across.to/quickstart | 2026-12-28 20:59 PST | READ: `POST https://api.across.to/v1/quotes` with Bearer key |
| https://docs.across.to/api-reference/requests-and-responses | 2026-12-28 20:59 PST | READ: request/response body and error shape |
| https://docs.0x.org/docs/developer-resources/rate-limits.md | 2026-12-28 21:04 PST | READ: free tier about 5 requests per second shared across endpoints |

### FAILED page reads

| URL | Read at (PST) | Status | Reason |
|---|---|---|---|
| https://docs.0x.org/cross-chain/cross-chain-api/guides/swap-tokens-cross-chain | 2026-12-28 21:04 PST | FAILED | FAILED: HTTP 404; the getQuotes reference page was used instead. |
| https://docs.chainflip.io/swapping/quote-api | 2026-12-28 21:04 PST | FAILED | FAILED: HTTP 404; the quote endpoint came from the official SDK source and was verified live. |
| https://docs.chainflip.io/llms.txt | 2026-12-28 21:04 PST | FAILED | FAILED: HTTP 404; no Chainflip llms.txt is published at this path. |
| https://docs.chainflip.io/protocol/token-economics/swap-fees | 2026-12-28 21:04 PST | FAILED | FAILED: HTTP 404; the fee figure comes from the Chainflip pricing guide and live quotes. |
| https://docs.across.to/api-reference/introduction | 2026-12-28 21:04 PST | FAILED | FAILED: HTTP 404; the Across quickstart and requests-and-responses pages were used instead. |

The official Chainflip SDK `packages/sdk/src/swap/consts.ts` names the default keyless backend `https://chainflip-swap.chainflip.io/`; live probes and the radar use `GET /v2/quote`. No fee is invented: the radar uses only the live quote's fee fields.

## 2. Claims list (hard numbers)

All 36 claims live in `CROSS_CHAIN_CLAIMS` in `src/cross-chain-radar.ts`, each with source URL, PST read time and bound. Summary:

| Id | Claim | Value | Unit |
|---|---|---|---|
| `chainflip-fee` | Chainflip flat swap fee | 0.10 | percent of swap |
| `stargate-fee` | Stargate fee cited by Chainflip | 0.06 | percent |
| `across-fee-example` | Across variable fee cited by Chainflip | 0.06 | percent (about, smaller transfers) |
| `breakeven-example-size` | Worked breakeven trade size | 10000 | USD |
| `breakeven-example-gas` | Worked breakeven gas cost | 5 | USD |
| `breakeven-example-slippage` | Worked breakeven slippage | 0.03 | percent |
| `breakeven-example-result` | Worked breakeven spread | 0.18 | percent (`0.10% + 0.03% + $5/$10,000`) |
| `skip-multiple` | Skip spread under this multiple of breakeven | 1.5 | times breakeven |
| `target-spread` | Spread arbitrageurs typically target | 0.25 | percent or higher |
| `eth-gas-low` | Ethereum mainnet gas low end cited | 2 | USD per transaction |
| `eth-gas-high` | Ethereum mainnet gas high end cited | 15 | USD per transaction |
| `solana-gas` | Solana gas cited | 0.01 | USD per transaction (under) |
| `bsc-gas-low` | BSC gas low end cited | 0.10 | USD per transaction |
| `bsc-gas-high` | BSC gas high end cited | 0.50 | USD per transaction |
| `slippage-small` | Small swap slippage example | 0.02 | percent on $1,000 |
| `slippage-large` | Large swap slippage example | 0.5 | percent or more on $100,000 |
| `tron-volume` | Tron volume in first 30 days | 25 | million USD |
| `chainflip-total-volume` | Chainflip all-time volume cited | 9.5 | billion USD (over) |
| `cbbtc-example-spread` | Worked BTC/cbBTC spread | 0.22 | percent |
| `cbbtc-example-net` | Worked BTC/cbBTC net profit | 40.75 | USD on 1 BTC |
| `0x-default-slippage` | 0x getQuotes default `slippageBps` | 100 | bps |
| `0x-default-max-quotes` | 0x getQuotes default `maxNumQuotes` | 3 | quotes (1-10 allowed) |
| `0x-free-tier-rps` | 0x free tier rate limit | 5 | requests per second (about) |
| `arxiv-trades` | Observed cross-chain arbitrages | 242535 | trades (Sep 2023-Aug 2024, nine chains) |
| `arxiv-volume` | Observed cross-chain arbitrage volume | 868.64 | million USD |
| `arxiv-chains` | Blockchains studied | 9 | blockchains |
| `arxiv-growth` | Growth over study period | 5.5 | times |
| `arxiv-inventory-share` | Trades using pre-positioned inventory | 66.96 | percent |
| `arxiv-bridge-share` | Share not using inventory | 33.04 | percent (100 - 66.96) |
| `arxiv-inventory-settle` | Inventory settlement median | 9 | seconds |
| `arxiv-bridge-settle` | Bridge-based settlement median | 242 | seconds |
| `arxiv-top5-share` | Share by five largest addresses | 50 | percent (more than half) |
| `arxiv-one-address-share` | Daily post-Dencun volume by one address | 40 | percent (almost) |
| `em-bitcoin-settle` | Mean Bitcoin settlement time cited | 41 | minutes |
| `em-bridge-losses` | Bridge losses since mid-2021 cited | 3.2 | billion USD |
| `em-dataset` | Open-source dataset cited | 81000 | transactions (more than) |

## 3. Breakeven and shot rule

`src/cross-chain-radar.ts` implements the Chainflip breakeven formula in bp:

```
breakevenSpreadBps = bridgeFeeBps + dexFeeBps + slippageBps
                   + ((gasOriginUsd + gasDestinationUsd + bridgeFixedUsd) / sizeUsd) * 10,000
netUsd             = sizeUsd * grossSpreadBps / 10,000
                   - sizeUsd * (bridgeFeeBps + dexFeeBps) / 10,000
                   - bridgeFixedUsd - sizeUsd * slippageBps / 10,000
                   - gasOriginUsd - gasDestinationUsd
marginBps          = grossSpreadBps - breakevenSpreadBps
shot               = netUsd > 0 AND grossSpreadBps >= 1.5 * breakevenSpreadBps
```

Test proof of the guide's example: $10,000 trade, 0.10% Chainflip fee, 0.03% slippage, $5 gas gives breakeven 18 bps; 0.25% (25 bps) has positive net $7 but fails the 1.5x rule; 0.27% (27 bps) has net $9 and passes. A missing, non-finite or negative cost term returns FAILED with the term name, never zero. The radar's slippage estimate is the shared scout assumption 30 bps (`CROSS_CHAIN_SLIPPAGE_BPS`, operator assumption, not measured).

## 4. Bridge wiring (own docs only)

| Bridge | Env name | Auth | Quote endpoint | Chains from docs | Rate budget |
|---|---|---|---|---|---|
| 0x Cross-Chain API | `ZEROEX_API_KEY` | `0x-api-key` header | `GET https://api.0x.org/cross-chain/quotes`; status `GET /cross-chain/status` | Ethereum, Base, Arbitrum, Solana | `zeroex-crosschain`, OK, free tier about 5 rps (docs read 2026-12-28 21:04 PST) |
| Across | `ACROSS_API_KEY` | `Authorization: Bearer` | `POST https://api.across.to/v1/quotes` | Ethereum, Base, Arbitrum; Solana unsupported per docs | `across-api`, operator budget 20/min, no numeric vendor limit published, 429 documented |
| Chainflip | none for quotes (public SDK backend) | none | `GET https://chainflip-swap.chainflip.io/v2/quote?srcChain&srcAsset&destChain&destAsset&amount` | Ethereum, Arbitrum, Solana; Base unsupported | `chainflip-swap`, operator budget 12/min, no numeric vendor limit published |

- `src/cross-chain-bridges.ts` holds the clients. Without a key, 0x and Across return `NEEDS_KEY` and send **no request**; the client is already wired and works as soon as the env var exists. Reason strings never include a key value.
- 0x request follows the docs: `originChain`, `destinationChain`, `sellToken`, `buyToken`, `sellAmount`, `originAddress`, `destinationAddress`, `sortQuotesBy=price`, `slippageBps=100`, `maxNumQuotes=3`. The client reads `quotes[0]` fields `quoteId`, `sellAmount`, `buyAmount`, `fees.zeroExFee`, `fees.bridgeNativeFee`, `fees.integratorFees`, `fees.providerAppFee`, internal bridge fee inside `buyAmount`, `estimatedTimeSeconds`, `gasCosts.totalNetworkFee`, and the bridge provider from `steps`. `/status` polls with `originChain`, `originTxHash`, `quoteId`.
- Across request follows the strict body: `origin.{token.{chainId,address},amount,depositor}`, `destination.{token.{chainId,address},recipient}`, `amountType:'exact_input'`. Response reads `destination.amount`, `destination.minAmount`, `fee.totalFee`, `fee.transferFee`, `expectedFillTimeMs`, `gasEstimates`, `orderId`. Errors parse `error.code ?? code`.
- Chainflip reads `egressAmount`, `includedFees` (`INGRESS`, `NETWORK`, `EGRESS`, ...), `estimatedDurationSeconds`, `recommendedLivePriceSlippageTolerancePercent` (used as live price risk bps = percent x 100), `lowLiquidityWarning`. An empty quote array is FAILED; an egress amount outside 1..input is FAILED.
- Fee used for pricing is the live quote's `sellAmount - buyAmount` (0x), `fee.totalFee` or amount difference (Across), and `input - egressAmount` (Chainflip); fixed bridge fee is 0 only when the quote shows none. If a fee cannot be valued in USD, the route is FAILED.

## 5. Live cross-chain scan (2026-12-28 21:25:32 PST / 2026-12-29T05:25:32Z)

Command: `npm run scout:radar`, exit 0, `errors: []`, `sends: false`, `readOnly: true`. Size $500 per route.

Fresh reads:

| Chain | Asset | Reference price USD (Aave oracle) | DEX buy / sell evidence | Gas per swap USD | Source |
|---|---|---|---|---|---|
| Ethereum | WETH | 1581.3768 (WETH/USD 1581.06642398, USDC/USD 0.99980371) | QuoterV2 WETH/USDC 0.05%, fee 5 bps | 0.00708675 (87,191 gas + L1 $0) | eth.drpc.org block 26733871 |
| Base | WETH | 1580.4087 (WETH/USD 1580.14, USDC/USD 0.99983) | QuoterV2 WETH/USDC 0.05%, fee 5 bps | 0.00081953 (L1 $8.9e-7) | base.drpc.org block 76657825 |
| Arbitrum | WETH | 1580.5388 (WETH/USD 1580.2784282, USDC/USD 0.9998) | QuoterV2 WETH/USDC 0.05%, fee 5 bps | 0.05420101 (94,020 gas + L1 fallback $0.05) | arbitrum.drpc.org block 537654285 |
| Solana | SOL/USDC | Jupiter v2 LIVE: 1 SOL -> 60,190,736 USDC (60.190736 USD) | Jupiter keyless `api.jup.ag/swap/v2/order` | not used (no common price pair) | read 2026-12-28 21:25:54 PST |

All three EVM venue quote rows are LIVE (2/2 quote cycles each); Solana Jupiter quote is LIVE; no flash lender exists for Solana.

### Routes tested: 12 directed routes; priced: 2; passed (shot): 0; best net: -$2.25559287

| Route | Status | Bridge | Gross spread bps | Executable gross bps | Bridge fee bps | DEX bps | Slippage bps | Gas both chains USD | Breakeven bps | Margin bps | Net USD | Shot | Execution fits |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| ethereum->arbitrum | OK | chainflip | -5.2993 | -10.0337 | 8.0001 | 10 | 30 | 0.06128776 | 49.2258 | -54.5252 | -2.72625932 | false | INVENTORY |
| arbitrum->ethereum | OK | chainflip | 5.3022 | -10.2788 | 9.1883 | 10 | 30 | 0.06128776 | 50.4140 | -45.1119 | -2.25559287 | false | INVENTORY |
| ethereum->base | FAILED | none | null | null | null | null | 30 | null | null | null | null | false | none |
| base->ethereum | FAILED | none | null | null | null | null | 30 | null | null | null | null | false | none |
| ethereum->solana | FAILED | none | null | null | null | null | 30 | null | null | null | null | false | none |
| solana->ethereum | FAILED | none | null | null | null | null | 30 | null | null | null | null | false | none |
| base->arbitrum | FAILED | none | null | null | null | null | 30 | null | null | null | null | false | none |
| arbitrum->base | FAILED | none | null | null | null | null | 30 | null | null | null | null | false | none |
| base->solana | FAILED | none | null | null | null | null | 30 | null | null | null | null | false | none |
| solana->base | FAILED | none | null | null | null | null | 30 | null | null | null | null | false | none |
| arbitrum->solana | FAILED | none | null | null | null | null | 30 | null | null | null | null | false | none |
| solana->arbitrum | FAILED | none | null | null | null | null | 30 | null | null | null | null | false | none |

No route is called profitable: the best net is negative after all costs and the shot count is 0. Chainflip live quotes obtained (recorded as provider rows, not route quotes where the price leg failed):

| Pair | Asset | Live fee USD | Live fee bps | Estimated seconds | Live price risk bps |
|---|---|---|---|---|---|
| ethereum->arbitrum | ETH | 0.40000426 | 8.0001 | 162.13 | 100 |
| arbitrum->ethereum | ETH | 0.45941289 | 9.1883 | 114.65 | 100 |
| ethereum->solana | USDC | 0.72768014 | 14.5536 | 162.10 | 50 |
| solana->ethereum | USDC | 0.60077105 | 12.0154 | 174.30 | 50 |
| arbitrum->solana | USDC | 0.77226776 | 15.4454 | 108.75 | 100 |
| solana->arbitrum | USDC | 0.64458378 | 12.8917 | 168.43 | 100 |

### Gaps and FAILED reads (36 gap rows)

- 10 of 12 routes are FAILED; 36 bridge/gap rows:
  - 10 `zerox` rows: `NEEDS_KEY` — `ZEROEX_API_KEY` is not set; no request sent.
  - 10 `across` rows: `NEEDS_KEY` — `ACROSS_API_KEY` is not set; no request sent (0x and Across are absent from all 12 routes except the 2 where Chainflip priced; even there both are NEEDS_KEY provider rows).
  - 6 `chainflip` rows: 4 Base-touching routes report "Chainflip docs do not list chain base"; 2 Base-origin routes report "no live origin DEX buy amount on base" only because Base routes had no price pair sized in this run (Chainflip still does not support Base).
- Base-touching EVM routes (ethereum<->base, base<->arbitrum, 4 directed routes): no live bridge quote — 0x NEEDS_KEY, Across NEEDS_KEY, Chainflip does not support Base. Chainflip cannot be used here.
- Solana routes (6 directed routes): FAILED "no common same-asset live price pair across X and solana: SOL/USDC is quoted on Solana only and WETH/USDC on the EVM chains; a bridge quote alone cannot prove a spread." Chainflip live USDC quotes exist for ETH/ARB<->Solana (provider rows above) but without a second same-asset SOL/USDC price on an EVM chain the spread cannot be proven. 0x NEEDS_KEY and Across does not support Solana.
- No page in the four primary sources failed; the five auxiliary 404 pages are recorded above with FAILED reasons.
- Live scan note: two earlier runs hit transient base.drpc.org RPC errors/HTTP 429 (`liquidity()` read and `eth_blockNumber`); the final scan reused the pass's own fresh same-chain QuoterV2 quotes instead of extra Base RPC calls, and Base was LIVE at block 76657825. Those failed attempts are not hidden: the radar records any such read as FAILED with the reason.

## 6. Inventory vs bridge execution

`compareCrossChainExecution()` in `src/cross-chain-radar.ts` states which execution fits each route:

- Bridge fits only when the route is a shot, net is above zero, and margin bps covers the bridge's own live price risk bps. Otherwise inventory fits. If bridge time or live price risk is missing, the comparison is UNKNOWN.
- Measured live bridge time on both priced routes is 162.13 s (ETH->ARB) and 114.65 s (ARB->ETH) against the arXiv 2501.17335 inventory median of about 9 s and bridge median of about 242 s. Both routes fit INVENTORY: the bridge is slower and the margins are negative, so they do not cover the 100 bps live price risk.
- **INVENTORY_FUNDS_NEED:** "Inventory needs funds sitting on each chain (pre-positioned balances on both sides); that is a Chenzo money decision, not something this radar does."
- Where bridge time is known but live price risk is missing (for example a provider that publishes no live tolerance, such as the 0x/Across quote shape), the comparison says UNKNOWN and names the measured time; inventory is named faster only when bridge time exceeds the 9 s median.

## 7. What was wired

- `src/cross-chain-radar.ts`: sources, five FAILED doc reads, 36 claims, bridge registry (0x, Across, Chainflip with docs URLs, env names, chains, fee notes, time source), 12 directed pairs, breakeven pricing, 1.5x shot gate, route report, execution comparison, registry validator.
- `src/cross-chain-bridges.ts`: key-safe 0x quote/status client, Across quote client, Chainflip quote client; no key printing; `NEEDS_KEY` without network when key is absent.
- `scripts/scout-radar.ts`: runs the cross-chain section in the live pass (12 directed routes, three bridges, fresh EVM and Solana reads), adds `crossChain` to the report, keeps `readOnly: true` and `sends: false`, and adds the cross-chain items to `remainingForLive`. The Solana Jupiter quote route was corrected to the v2 host `api.jup.ag` (keyless, live verified) and the job budget now includes `jupiter-v2`.
- `config/rate-budget.json`: hosts `chainflip-swap` (OPERATOR_BUDGET, docCheck), `zeroex-crosschain` (OK, 5 rps free tier docs read 2026-12-28 21:04 PST), `across-api` (OPERATOR_BUDGET, docCheck); `scout-radar` job hosts/calls updated.
- `data/env-canon.json` and `.env.example`: `ACROSS_API_KEY`, `ZEROEX_API_KEY` documented; no values.
- `tests/cross-chain-radar.test.ts`: 12 tests covering sources/claims/FAILED rows, breakeven example, 1.5x gate, missing cost terms, both directions on all pairs, validator mutations, route report/gaps, failed chain reads, inventory comparison, 0x/Across/Chainflip clients and script wiring. Red/green proofs are recorded in `docs/TEST-RED-PROOFS.md` and `docs/KNOWN-ERRORS.md`.

## 8. Remaining items (each needs only one of: Chenzo key, money, signature, decision, or an outside live fact)

| Item | Needs | Detail |
|---|---|---|
| 0x Cross-Chain quotes and `/status` | Chenzo key | Set `ZEROEX_API_KEY` in project secrets. Wired; currently `NEEDS_KEY` with no request sent. Unlocks Base routes and 0x provider rows on all 12 routes. |
| Across quotes | Chenzo key | Set `ACROSS_API_KEY` in project secrets. Wired; currently `NEEDS_KEY` with no request sent. Unlocks Base and EVM routes through Across; Solana remains unsupported per Across docs. |
| Solana chain-pair pricing | Outside live fact | A second same-asset live price leg for SOL/USDC on an EVM chain (or a same-asset Solana/EVM pair) is not in the repo. Until it exists, all 6 Solana routes stay FAILED even though Chainflip USDC bridge quotes are live. |
| Base bridge quotes | Chenzo key + outside live fact | 0x/Across keys unlock Base quotes; Chainflip documents no Base support. |
| Inventory execution | Chenzo money | Needs funds sitting on each chain. The radar only compares and names this; it does not fund or move money. |
| Real bridging/arbitrage execution | Chenzo signature | Signing and bridging real funds need Chenzo's yes. Send gate stays SHADOW, `sends:false`, nothing signed or sent. |
| Positive live route | Outside live fact | The live scan found 0 shots; a profitable route depends on market prices and spreads. |
| Solana flash lender | Chenzo decision | None exists in the repo; Jupiter quote is live but `executable:false`. |
| Other live facts carried by scout radar | Outside live fact | V4 PoolKey, Curve routes, Balancer pool ids, Base SushiSwap factory, Aerodrome V2 pairs, Camelot V2 fee, BaseSwap fee. |
| `SOL_RPC`, alert channel key, Supabase relay credentials | Chenzo key / outside live fact | Carried in `remainingForLive`; Jupiter quotes are keyless. |
