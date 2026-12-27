# Front-running on Arbitrum: the bid, the round, the clock

Goal, in Chenzo's words: be first. This page states what "first" means on each
chain, what the keeper pays for it, and how it measures whether it got there. It
adds no transaction: the bidder decides, the round gate says when, and nothing
here signs or sends.

## What the two chains actually order

| Chain | Ordering unit | What decides the order | What the keeper does about it |
| --- | --- | --- | --- |
| Arbitrum One | 250 ms block made of **two 125 ms rounds** | Inside a round, transactions are ordered by the EIP-1559 priority fee they carry (Priority Gas Auction). Timeboost was decommissioned on 24 September 2026, so there is no auction slot and no subscription to buy | Computes a deliberate `maxPriorityFeePerGas` per trade, and sends at the start of a round |
| Base | **2 s block**, no public pending pool | The sequencer's own queue. There is no pool of pending transactions to race, so the only race is noticing the state change and being in the block that follows | Uses the block cadence: one unit is one block, and the send must land in the next one |

Two consequences follow, and they are the reason this page exists:

1. On Arbitrum, a higher tip is the only lever. Being first is a price, not a
   permission.
2. On Base, a tip cannot buy the block; noticing sooner and having the calldata
   already built is what buys it. A tip still decides the order *within* the
   block, which is why the shelf in `src/tip-shelf.ts` stayed.

The sizes say which game to play. Measured on Base over 30 days: 4,383 Aave V3
liquidations by 155 keepers, $244,578 of bonus in total, about $55 per event. The
money is in many small wins, so a keeper that pays a large tip for one big hit
loses to one that wins often and cheaply.

## Mainnet writes: Flashbots Protect Fast Mode

Every mainnet transaction the keeper sends goes to one fixed endpoint, never to
the read RPC list:

```text
https://rpc.flashbots.net/fast?blockRange=2
```

| Part of the URL | Why it is there |
| --- | --- |
| `/fast` | Flashbots Protect Fast Mode, so a transaction is not held back outside the fast path |
| `blockRange=2` | explicit two-block protection range; the Protect default is 25 blocks |
| no `canRevert` | off by default: a transaction that would revert does not land and does not cost gas |
| no `hint=calldata` | the calldata hint is not requested |

The write transport is a single endpoint (`src/write-path.ts`, used by
`createWallet` through `createWriteTransport` in `src/chain.ts`). It is never
inside a fallback provider with a public RPC: if Flashbots Protect fails, the
send fails loudly and is not broadcast to the public mempool. Reads stay on the
normal read RPC list; the keeper's armed raw send also goes through the wallet
write transport, not the read client.

Sources read 2026-12-23 22:02 PT:
<https://docs.flashbots.net/flashbots-protect/settings-guide> and
<https://docs.flashbots.net/flashbots-protect/quick-start>. `tests/write-path.test.ts`
fails if the URL loses `blockRange=2`, gains `canRevert` or `hint=calldata`, or
is put in a fallback provider.

## Contract health-factor pre-check

Both liquidation entry points (`liquidate` and `liquidateRoute`) check the
borrower's health factor first, before the pause, deadline, gas cap or any loan
read. `_requireLiquidatable` calls Aave's `getUserAccountData(user)` and reads
the sixth field (`healthFactor`, scaled so `1e18` is 1.00). When the health
factor is `1e18` or above the call reverts at once with
`BorrowerHealthy(user, healthFactor)`, so a lost race on a just-repaired
position costs only the small failed-call gas, not a flash loan or a swap path.
The existing fail-closed scoring rules are unchanged. The tests
`testHealthyBorrowerIsRejectedFirst` and
`testHealthyBorrowerRejectedFirstInLiquidateRoute` prove the order at exactly
1.00, above 1.00, and just below 1.00.

## Arbitrum write path: the priority-fee cap

Arbitrum One orders transactions by Priority Gas Auction (PGA): a standard
EIP-1559 type 2 transaction carries `maxPriorityFeePerGas`, with two 125 ms
rounds per 250 ms block. The Timeboost express lane and its 200 ms delay are
decommissioned, so there is no separate auction slot to buy. Source read
2026-12-23 22:02 PT:
<https://docs.arbitrum.io/how-arbitrum-works/priority-gas-auction/pga>.

`src/arb-priority.ts` holds the write rule. The tip is configurable through
`PRIORITY_FEE_GWEI` (the configured `maxPriorityFeePerGas`) and is also bounded
by `policy.maxPriorityFeeGwei`. The hard cap is the expected net profit after
gas for the attempt: the priority fee over the whole gas limit must be
**strictly below** it, using integer micro-USD arithmetic so an exact
break-even tip is refused. If the cap cannot be met (zero headroom, unpriced
gas, zero cap, or a tip above the configured or policy maximum), the guard
returns a named refusal and `act` throws `send refused (rule): ... not sending`
before anything is signed or broadcast. `tests/arb-priority.test.ts` and the
Arbitrum cases in `tests/execute.test.ts` fail if the priority fee can exceed
the net-profit cap.

## The bidder: the highest tip worth paying

`src/bidder.ts`, command `npm run bid`.

The tip comes out of the profit, so the highest tip worth paying is the one that
leaves exactly the floor behind:

```text
highest tip (wei per gas) = (net profit − floor) / (gas limit × ETH price / 1e18)
tip sent                  = min(ask, highest tip worth paying)
```

The ask is the operator's ladder (`src/competition.ts`), the floor is
gas cost + `policy.minProfitOverGasUsd`, and the ceiling is `policy.maxPriorityFeeGwei`. A tip is
never above the ceiling, because an ask above it is refused rather than quietly
lowered.

| Refusal | When it fires | Why it must refuse |
| --- | --- | --- |
| `route_reverted_twice` | the same route reverted twice since it last filled | a third send is not a race, it is a guess that pays gas |
| `gas_estimate_stale` | the gas estimate is older than `maxGasEstimateAgeMs`, or the gas limit or ETH price cannot price anything | the bid would be priced against a block that is gone |
| `bid_over_ceiling` | the ask is above `policy.maxPriorityFeeGwei` | a deliberate escalation the policy forbids must be reported, not downgraded |
| `gas_unaffordable` | the balance cannot cover the whole gas limit at base fee plus tip | a send that cannot pay its own gas is a failed send |
| `profit_below_floor_after_bid` | no non-negative tip leaves the floor | the trade would spend the money it exists to make |

Each one is exercised by name in `tests/bidder.test.ts`, including a loop over six
profit levels that asserts no bid ever exceeds the ceiling.

Dry run, no chain, no key:

```bash
npm run bid -- --profit 55 --floor 5 --gas 350000 --base-fee-gwei 0.01 --eth-usd 3000 --tip-gwei 0.1
```

## Round awareness: when a send may start

`src/rounds.ts`.

| Question | Arbitrum | Base |
| --- | --- | --- |
| Unit length | 125 ms (`ARBITRUM_ROUND_MS`, two per 250 ms block) | 2 s (`BASE_BLOCK_MS`, from `src/competition.ts`) |
| Round inside the block | `0` or `1`, from the clock | always `0` |
| May a send start? | only with at least `SIGN_BUDGET_MS` (40 ms) left in the round | the same rule against the block |
| A signature signed in one unit and sent in the next | **dropped** | **dropped** |

The drop is the point. A signature carries the bid and the nonce it was priced
with, and a round boundary is exactly the moment the state it was priced against
can change. `crossesBoundary(chain, signedAtMs, sendAtMs)` answers the question
before a send, and the caller throws the signature away instead of sending it
late. `tests/rounds.test.ts` proves the boundary cases: 10→120 stays, 10→130 is
dropped, and a send time before the signature is dropped as well.

On Base there is no round to be late for inside the block, so the unit is the
block. The keeper still drops a signature that would land in the next block,
because a Base block is a new ordering decision, not a continuation of the old one.

## Prepared routes: nothing computed after the trigger

`src/prepared-routes.ts`.

The calldata for every watched position is built while the chain is quiet, so the
trigger only validates it. Validation is a list of named invalidations, in the
order in which a stale answer would be fatal:

| Invalidation | The fact that moved | Tolerance |
| --- | --- | --- |
| `position_gone` | the position is no longer liquidatable | none |
| `nonce_changed` | the account nonce is not the one in the signature | exact |
| `expired` | the route is older than one ordering unit | one round or one block |
| `price_moved` | the oracle price moved | 10 bps |
| `health_changed` | debt or collateral moved, so the amount to repay changed | 25 bps |
| `gas_changed` | the gas estimate moved, or the tip changed | 500 bps, or any tip change |

`tests/prepared-routes.test.ts` takes a current route and removes one fact at a
time, so every row above has a test that fails the route by name.

The ttl is passed in by the caller — `ARBITRUM_ROUND_MS` on Arbitrum, `BASE_BLOCK_MS`
on Base — so this Tier 1 module does not depend on the Tier 2 window code just to
learn how long a round is.

## Latency: measured, not claimed

`src/latency.ts` and `npm run latency`. One sample per send attempt: the moment
the block that carried the trigger arrived, and the moment the endpoint accepted
the raw transaction. Two clocks are used for two jobs — `performance.now()` for
the local pipeline, the wall clock for the network — and a sample whose end
precedes its start is refused by name, never recorded as a negative.

The p95 is compared to the ordering unit, not the p50: the slow twentieth is the
round that is lost.

Measured on this host on 12 December 2026, from a cloud VM in the same region as
neither the sequencer nor the phone:

| Measurement | p50 | p95 | Samples |
| --- | --- | --- | --- |
| Local pipeline (bid, route check, encode, window) | 0.001 ms | 0.008 ms | 300 |
| `base.drpc.org`, `eth_blockNumber` | 41.0 ms | 91.9 ms | 7 |
| `base-rpc.publicnode.com`, `eth_blockNumber` | 116.0 ms | 133.8 ms | 7 |
| `arb1.arbitrum.io/rpc`, `eth_blockNumber` | 112.0 ms | 134.3 ms | 7 |

**Finding, stated plainly: the network is the whole cost, and on this host it does
not fit one Arbitrum round.** The local pipeline is free at this scale — 0.008 ms
at the p95 against a 125 ms round — and one round trip to the Arbitrum public RPC
alone is 134.3 ms at the p95, 9.3 ms over the unit. So the keeper's first round is
lost by network distance, not by its own code, and a same-host endpoint does not
fix it. The fix is a lower-latency path to the Arbitrum sequencer (a paid endpoint
or a host in the region), and then this table is re-measured.

**The phone path cannot meet 125 ms, and this page does not pretend otherwise.**
The numbers above are a cloud VM with a datacentre link, and they say a public host
cannot win a round either: 134.3 ms at the p95 is 9.3 ms over one 125 ms round,
before the keeper has done any work. A phone on mobile data
adds a radio round trip on the order of tens to hundreds of milliseconds before
the request even leaves the carrier. On the phone the keeper can run, record and
report; it cannot win an Arbitrum round. On Base the unit is 2,000 ms and the
phone is inside it, which is why the Base keeper is the one that trades.

`logs/latency.jsonl` keeps every run's percentiles. It is runtime output and is
never committed.

## What a live bid needs from Chenzo

1. **An Arbitrum endpoint he trusts.** A public RPC is measured above and is over
   the round. A paid host with a region close to the sequencer is the only thing
   that changes the finding.
2. **A raised tip ceiling, in `policy.json` plus a test.** The ceiling today is
   `maxPriorityFeeGwei` in `policy.json`; the bidder takes it as an input and
   refuses above it. A higher ceiling is a money rule, so it changes in that file
   and nowhere else.
3. **A funded hot wallet on Arbitrum** with enough ETH for the gas limit at base
   fee plus the tip, because `gas_unaffordable` refuses otherwise.
4. **An explicit go for the first live send.** Nothing in this piece signs. The
   keeper still starts in `DRY_RUN`, and the first live bid is a decision, not a
   default.

## What this piece does not do

- It does not sign, send or deploy. `npm run bid` and `npm run latency` are dry.
- It does not change a money limit. The ceiling and the floor are read from policy.
- It does not promise a win. It prices the attempt, refuses the ones that cannot
  pay, and measures the ones that run.

## Spray position check (2026-12-27)

The small flash-loan spray runner (`src/arb-spray.ts`, `scripts/arb-spray.ts`)
uses the committed latency sweep `data/host-latency-2026-12-23.json` and the
round windows in `src/rounds.ts` before every send. `sprayPositionVerdict`
requires the measured p95 plus the 40 ms sign budget to fit inside the chain's
window: Base `next_block_front` 2,000 ms, Arbitrum `round_front` 125 ms and
Ethereum `private_backrun` 12 s. Missing or failed latency refuses, a closed
window waits and re-quotes, and crossing a window boundary refuses. Live
Ethereum writes use the Flashbots Protect Fast Mode transport in
`src/write-path.ts`. The measured arbitrage answer, the runner rules and the
local fork proof are in [docs/ARBITRAGE.md](ARBITRAGE.md).
