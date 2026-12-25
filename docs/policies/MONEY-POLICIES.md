# Money policies, lender rules and host limits

Read date: 2026-12-21 PT. Code: `src/money-policies.ts`. Tests:
`tests/money-policies.test.ts`. Red-then-green proof:
`docs/policies/RED-PROOF-MONEY.md`. Register rows: `docs/policies/REGISTER.md`.

## Policies M1 to M10

| ID | Plain rule | Parameter | Guarding test | File |
| --- | --- | --- | --- | --- |
| M1 | Profit floor is removed (m321): net must be known, non-negative, and above gas (zero or below is refused). No extra cent above gas. Never a negative or unknown net. | `minProfitOverGasUsd` = 0 (a positive value is refused at policy load) | `M1 profit floor refuses negative, unknown, or net not above gas; no extra cent is required` | `src/money-policies.ts` `checkProfitFloor` |
| M2 | Fresh quote: a quote older than the max age is stale; stale means skip and log. | max age in ms from the quote source | `M2 fresh quote skips and logs a stale quote` | `src/money-policies.ts` `checkFreshQuote` |
| M3 | No attempt without a proven payout path to the owner address, with source and read time. | owner address | `M3 no attempt without a proven payout path to the owner` | `src/money-policies.ts` `checkPayoutPath` |
| M4 | Rank by highest real net; pick the lender with the highest real net. Within one cent, speed is the tiebreak. | tie window 0.01 USD | `M4 ranks by highest real net and uses speed only inside one cent`, `M4 picks the lender with the highest real net and keeps the backup next` | `src/money-policies.ts` `rankQuotes`, `pickLender` |
| M5 | Replay winners with fresh quotes until net is under the floor, a cap is hit, or two reverts. | two reverts | `M5 replay stops on under-floor net, cap hit or two reverts` | `src/money-policies.ts` `replayDecision` |
| M6 | Every failed or missed attempt gets a cause, a logged cost and a code change. | n/a | `M6 every failed or missed attempt needs cause, cost, log and code change` | `src/money-policies.ts` `checkFailedAttempt` |
| M7 | Every money number carries source and read time; a failed read never becomes a number. | n/a | `M7 money number needs source and read time and never turns a failed read into a number` | `src/money-policies.ts` `checkMoneyNumber` |
| M8 | Nothing is built or run unless it serves a money journey stage S1 to S7. The rest is out of scope. | S1 to S7 | `M8 only a money journey stage is in scope and the rest is listed out of scope` | `src/money-policies.ts` `classifyScope` |
| M9 | Caps for max loan per asset, max gas and daily spend; stop on breach. | `maxDebtToCoverUsd`, `maxGasUsd`, `maxDailyRepayUsd`/`maxDailyGasUsd` | `M9 caps stop on loan, gas and daily spend breach` | `src/money-policies.ts` `checkCaps` |
| M10 | Profit counts only after S6 passes, including the owner balance before and after. | n/a | `M10 profit counts only after S6 passes with an owner balance delta` | `src/money-policies.ts` `countProfit` |

## Out of scope for M8

Anything that does not serve S1 to S7 is out of scope: marketing pages, social
posts, leaderboards, mascots, a council UI, dashboards that do not move or prove
money, and chains or venues that no S2 route uses. `classifyScope` returns
`OUT OF SCOPE` for an item with no S1 to S7 stage.

## Lender ranking and speed rules

- Precomputed lender order per asset: `LENDER_ORDER` in `src/money-policies.ts`.
  For each asset the order is fixed before a trade is sized.
- Pick the lender with the highest real net; the next lender in the ranked list
  is the backup. `pickLender` returns `{ lender, backup }`.
- Fixed document fees are hard-coded in `FIXED_DOC_FEES_BPS`, not guessed per
  trade.
- One tx per attempt (`ONE_TX_PER_ATTEMPT = true`).
- Net first. Speed is the tiebreak only when two nets are inside one cent
  (`0.01 USD`).
- Timings must be recorded from block seen to tx sent and tx sent to tx mined.
  A failed read of a timing is FAILED, never zero.

## Webhook and host limits

Limit values come only from the named source and read date. Where the source
does not state a number, this table says so and does not invent one.

| Webhook or host | Limit | Source and date | Budget with headroom | Calls per minute | Live status |
| --- | --- | --- | --- | --- | --- |
| Etherscan V2 API (`api.etherscan.io/v2/api`) | Free: 3 calls/second, 100,000 calls/day; blocked at daily limit until reset | https://docs.etherscan.io/rate-limits, read 2026-12-21 PT | 100,000/day minus current usage; daily usage not read here, so headroom is unknown | 180/min (3/s x 60) | NOT VERIFIED: no `ETHERSCAN_API_KEY` in this workspace |
| Base public RPC (`base-rpc.publicnode.com`) | No numeric limit stated in `docs/skills/CLOUD-RESOURCES.md` | `docs/skills/CLOUD-RESOURCES.md` "Chain reads", read 2026-12-21 PT | Unknown, no number in source | Not stated | NOT VERIFIED live in this pass |
| Arbitrum public RPC | No numeric limit stated; "the public RPC" | `docs/skills/CLOUD-RESOURCES.md`, read 2026-12-21 PT | Unknown, no number in source | Not stated | NOT VERIFIED live in this pass |
| dRPC paid key | Rejected by dRPC; never build a check on it | `docs/skills/CLOUD-RESOURCES.md`, read 2026-12-21 PT | Zero: do not use | 0 | NOT LIVE |
| Cloudflare relay (`honeycomb-relay.chronos707.workers.dev`) | No numeric rate limit stated in source; hourly cron | `docs/skills/CLOUD-RESOURCES.md` "Cloudflare", read 2026-12-21 PT | Unknown, no token here | Not stated | NOT VERIFIED: no `CLOUDFLARE_TOKEN` |
| ntfy (`chenzo-keeper-7f3a91bd`) | No numeric limit stated; one message per event | `docs/skills/CLOUD-RESOURCES.md` "ntfy", read 2026-12-21 PT | Unknown, no number in source | Not stated | NOT VERIFIED live in this pass |
| GitHub API | No numeric limit stated; Actions never runs on this account | `docs/skills/CLOUD-RESOURCES.md` "GitHub API", read 2026-12-21 PT | Unknown, no number in source | Not stated | NOT VERIFIED: no API call made |
| Jupiter quote API (`lite-api.jup.ag`) | Free and no key; quote is not a fill; stale quote refused | `docs/skills/CLOUD-RESOURCES.md` "Jupiter", read 2026-12-21 PT | Unknown, no number in source | Not stated | NOT VERIFIED live in this pass |
