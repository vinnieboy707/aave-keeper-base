# Policy and code values mapped to canon

This file is the machine-checked bridge between `policy.json` / keeper code values and the canon. `npm run check:canon` parses both tables, reads the live values from `policy.json` and the named source files, and exits 1 when any policy key or code value has no row here, when a mapped value no longer matches the source, or when a row cites a claim ID absent from [claims.md](claims.md). Operator choices are labelled OPERATOR or POLICY, not vendor claims. The check covers every `policy.json` key and the protocol/API code values listed in the code table; runtime reads such as Aave `closeFactorBps` (5000 on Base; page A05-1 states 50%), the caller-supplied Chainlink `maxAgeSeconds` (page C03-1 states heartbeat/deviation are per feed), and host budget rows outside dRPC are not constants here.

## Policy keys

| Policy key | Value | Canon entry | Basis |
| --- | --- | --- | --- |
| version | 2 | POL-01 | POLICY (policy schema version; policy.json holds 2, not a vendor claim) |
| maxDebtToCoverUsd | 5000000 | POL-02 + A05-1 + A05-2 | OPERATOR (ticket cap; Aave close factor is 50% and full-reserve exception is 0.95 / 2,000 base units) |
| maxDailyRepayUsd | 25000000 | POL-03 + A05-1 | OPERATOR (daily budget; Aave close factor context A05-1) |
| maxDailyGasUsd | 1000 | POL-04 | OPERATOR (no vendor gas cap; V3 Advanced page states no gas/profit rule, A04-2) |
| minProfitOverGasUsd | 0 | POL-05 + A04-2 | OPERATOR (zero line; profitability/gas rule to exceed gas is on A03 V4 page only, which FAILED as V3) |
| maxGasPriceGwei | 50 | POL-06 | OPERATOR (no vendor gas price ceiling) |
| maxPriorityFeeGwei | 15 | POL-07 | OPERATOR (no vendor tip ceiling) |
| maxHealthFactor | 1 | POL-08 + A02-1 | STATED anchor (Aave liquidation eligibility below health factor 1) |
| minHealthFactor | 0.5 | POL-09 | OPERATOR (bad-data floor) |
| maxSlippageBps | 100 | POL-10 | OPERATOR (no vendor slippage cap) |
| minBonusBps | 0 | POL-11 + A06-1 | OPERATOR (loose-profit rule, Chenzo 2027-01-02; no bonus floor; Aave bonus is bps above 100%) |
| maxGasUsd | 300 | POL-12 | OPERATOR (no vendor per-trade gas cap) |
| tipShareBps | 2000 | POL-13 | OPERATOR (internal bid share) |
| maxTipShareBps | 8000 | POL-14 | OPERATOR (internal bid share ceiling) |
| tipEscalationStepBps | 2000 | POL-15 | OPERATOR (internal escalation) |
| maxFlashFeeBps | 10 | POL-16 + A08-1 + L01-1 | POLICY (stop at 10 bps; Aave default 0.05% = 5 bps, Balancer V2 currently 0) |
| requirePayoutVerification | true | POL-17 | OPERATOR (payout reconciliation rule) |
| blockSanctionedBorrowers | true | POL-18 | OPERATOR (sanctions policy; no vendor page) |
| maxConsecutiveFailures | 3 | POL-19 | OPERATOR (breaker rule) |
| cooldownMs | 1000 | POL-20 | OPERATOR (send spacing) |
| allowedDebtAssets | [] | POL-21 | OPERATOR (empty allowlist means any) |
| allowedCollateralAssets | [] | POL-22 | OPERATOR (empty allowlist means any) |
| requireFlashFunding | true | POL-23 | OPERATOR (live direct funding refused) |
| requireOperatorSeparation | true | POL-24 | OPERATOR (signer must be operator, never owner) |
| maxSliceWethUnits | 4000 | POL-25 | OPERATOR (m341 Chenzo yes: WETH pool slice capped near 1,000 to 4,000 WETH) |
| maxSliceWeethUnits | 2000 | POL-26 | OPERATOR (m341 Chenzo yes: weETH pool slice capped near 1,000 to 2,000 weETH) |
| maxSliceDefaultUnits | 1000000 | POL-27 | OPERATOR (m341 cap for other collateral; keeps measured depth as the binding limit) |
| bundleAboveNetUsd | 1000 | POL-28 | OPERATOR (m341 Chenzo yes: entries above 1,000 USD must use the same-block bundle; off or unarmed refuses) |

## Code values

| Code key | Value | Canon entry | Basis |
| --- | --- | --- | --- |
| src/liquidation-math.ts#CLOSE_FACTOR_HF_THRESHOLD | 0.95 | A05-2 | STATED (Aave V3 full reserve debt when HF <= 0.95) |
| src/liquidation-math.ts#SMALL_POSITION_USD | 2000 | A05-2 | STATED (Aave V3 full reserve debt when reserve side < 2,000 base units) |
| src/loan-source.ts#AAVE_V3_PREMIUM_TOTAL | 5 | A08-1 + A05-4 | STATED (0.05% deployment fee = 5 bps; read FLASHLOAN_PREMIUM_TOTAL) |
| src/flash-fee.ts#FLASH_FEE_MAX_AGE_MS | 300000 | CODE-01 + L01-1 | DERIVED (cache; Balancer V2 0 fee is L01-1) |
| src/flash-fee.ts#DEFAULT_MAX_FLASH_FEE_BPS | 10 | POL-16 + A08-1 + L01-1 | POLICY (mirror of maxFlashFeeBps) |
| src/oneinch.ts#ONEINCH_MIN_INTERVAL_MS | 1000 | O04-1 | STATED (free public API 1 request per second) |
| src/oneinch.ts#ONEINCH_CHAINS | [1,8453,42161] | O01-1 | STATED (Ethereum 1, Base 8453, Arbitrum 42161 supported) |
| src/oneinch.ts#ONEINCH_BASE_URL | https://api.1inch.com | O02-2 | STATED (quick start base URL) |
| src/price-usd.ts#ETH_PRICE_SOURCES | ["coinmarketcap","cryptocompare","aave-oracle"] | CODE-02 + M01-1 + X02-1 + A09-1 | DERIVED (order is code design; each source is documented) |
| src/price-usd.ts#DEFAULT_CACHE_MS | 60000 | CODE-03 + X03-1 + M02-1 | DERIVED (vendor examples: CryptoCompare cache 10 s, CMC reset 60 s) |
| src/price-usd.ts#DEFAULT_TIMEOUT_MS | 3000 | CODE-04 | DERIVED (no vendor value) |
| src/money-policies.ts#FIXED_DOC_FEES_BPS['balancer-v2'] | 0 | L01-1 | STATED (Balancer V2 currently 0 fees) |
| src/money-policies.ts#FIXED_DOC_FEES_BPS['aave-v3'] | 5 | A08-1 | STATED (Aave 0.05% = 5 bps) |
| src/money-policies.ts#FIXED_DOC_FEES_BPS['morpho-blue'] | 0 | L03-2 | REPO AUDIT (Morpho page states no fee; repo audit records 0) |
| src/money-policies.ts#FIXED_DOC_FEES_BPS['uniswap-v3'] | 5 | U02B-1 | STATED (v3 standard 0.05% tier = 5 bps) |
| src/min-profit-bps.ts#TARGET_MIN_PROFIT_BPS | 1 | POL-05 | POLICY (owner setMinProfitBps(1) target recorded in docs/POLICY.md) |
| src/chain.ts#HOST_RATE_LIMITS['eth.drpc.org'].steadyPerSec | 2 | CODE-05 + D02-1 | DERIVED (2 RPS budget under documented 25 RPS) |
| src/chain.ts#HOST_RATE_LIMITS['eth.drpc.org'].burst | 3 | CODE-05 + D02-1 | DERIVED (burst budget under documented 25 RPS) |
| src/chain.ts#HOST_RATE_LIMITS['eth.drpc.org'].margin | 1 | CODE-05 + D02-1 | DERIVED (safety margin) |
| src/chain.ts#HOST_RATE_LIMITS['eth.drpc.org'].documented | Free plan 25 requests per second | D02-1 | STATED (dRPC free tier 25 RPS) |
| src/chain.ts#HOST_RATE_LIMITS['base.drpc.org'].steadyPerSec | 2 | CODE-05 + D02-1 | DERIVED (2 RPS budget under documented 25 RPS) |
| src/chain.ts#HOST_RATE_LIMITS['base.drpc.org'].burst | 3 | CODE-05 + D02-1 | DERIVED (burst budget under documented 25 RPS) |
| src/chain.ts#HOST_RATE_LIMITS['base.drpc.org'].margin | 1 | CODE-05 + D02-1 | DERIVED (safety margin) |
| src/chain.ts#HOST_RATE_LIMITS['base.drpc.org'].documented | Free plan 25 requests per second | D02-1 | STATED (dRPC free tier 25 RPS) |
| src/chain.ts#DEFAULT_HOST_BUDGET.steadyPerSec | 0.5 | CODE-06 | DERIVED (conservative default, no published limit) |
| src/chain.ts#DEFAULT_HOST_BUDGET.burst | 2 | CODE-06 | DERIVED (conservative default) |
| src/chain.ts#DEFAULT_HOST_BUDGET.margin | 1 | CODE-06 | DERIVED (safety margin) |
