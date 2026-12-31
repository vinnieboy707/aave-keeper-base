# Mainnet GO / NO-GO — 10 December 2026

**NO-GO for funding a 24/7 live keeper today.** The code is ready to run and the
contract is correct on chain; the money case is not there yet. The numbers below
are read from Base, not estimated. This page keeps the 10 December 2026 verdict;
the live contract state was re-read on 2026-12-30 at 5:43-5:45 PM PST and is
recorded here.

The deployed mainnet contract is **`0xeD36Fb8eb38804bf3E9685aeEc9190E36BDeC0Fa`**
(deployed 2026-12-13 at block 26,624,213 from the source in this tree). Live read
2026-12-30 5:43 PM PST at block 26,747,065: 7,678 bytes, unpaused,
`minProfitBps = 1`, owner `0xbdf5…407a`, operator `0x7e0E…350f`. Readiness on the
audit host is `FAIL 39/40` (alert channel only) on 2026-12-30 5:45 PM PST, so no
live send has happened.

Base and Arbitrum One are live with the universal contract
`0x112099031934f552A4e97c25E7F1746b02e89d91`: Base read at block 77,455,269 and
Arbitrum One at block 538,219,903, both 2026-12-30 5:43 PM PST, 22,702 bytes,
unpaused, `minProfitBps = 1`, owner `0xbdf5…407a`, operator `0x7e0E…350f`.
Readiness on the audit host: Base `FAIL 38/40` (alert channel and operator short
`0.000052843336145266` ETH of the 0.005 ETH floor), Arbitrum One `FAIL 39/40`
(alert channel only), 2026-12-30 5:45 PM PST.

The older Base history: its v4 contract
`0xb157626af1AFC4438222895540Fad665D97C807d` is 7,678 bytes,
unpaused, `minProfitBps = 1` (m355 live read 2026-12-25 11:54 PST), owner `0xbdf5…407a`, operator `0x7e0E…350f` (chain
read 13 Dec 2026; deployed 11 Dec 2026 at block 69,192,819 from the source in this
tree). It superseded v3 `0xe6d017c30898077a86fd299ed09e27a48070e2ee`
(block 68,916,874), which superseded v2
`0x931aD295eB52c2FBA8d54119849B07A2BC01E083` (block 68,445,086). The
measurements below were taken on v1, `0x1d8030e6…5f12`, and are kept because the
cost and opportunity figures did not change with the contract; every statement
about the *floor* is re-stated for the live contract in the note under the table.

## What was measured now, for free

| Quantity | Value | Method |
| --- | --- | --- |
| Chain | 8453 | `eth_chainId` on `base-rpc.publicnode.com` |
| Base fee / gas price | 0.005 / 0.006 gwei | `eth_getBlockByNumber`, `eth_gasPrice` |
| ETH price | $1,483.71 | Aave oracle `getAssetPrice(WETH)` |
| Contract code | Mainnet 7,678 bytes; Base and Arbitrum universal 22,702 bytes; all unpaused, floor **1 bps of debt repaid** (live reads 2026-12-30 5:43 PM PST at Ethereum block 26,747,065, Base block 77,455,269 and Arbitrum block 538,219,903; earlier reads 10; Base v4 history: 7,678 bytes, 1 bps, unpaused; v3: 7,638 bytes, 10 bps, unpaused; v2: 7,880 bytes, 10 bps, unpaused; v1: 7,385 bytes, 500 bps of seized value, unpaused) | `eth_getCode`, `paused()`, `minProfitBps()` |
| Owner | `0xbdf5…407a`, 0.00494 ETH ($7.33) | `getBalance` |
| Operator of the live contract | `0x7e0E…350f` | `operator()` |
| Operator of v3 and v2 | `0xB2B3…13A0`, 0.01153 ETH ($17.11) | `getBalance` |
| `liquidate` from the operator | reaches the pool, no authorisation revert | `eth_estimateGas`, read-only |
| `liquidate` from a stranger | `NotOperator` | `eth_call`, read-only |

## Cost of one attempt, at today's gas

| Send | Gas | Cost |
| --- | --- | --- |
| Full liquidation at the config tip (0.3 gwei) | 2,500,000 | 0.000763 ETH = **$1.13** |
| Full liquidation at the winning shelf (15 gwei) | 2,500,000 | 0.037513 ETH = **$55.65** |
| Failed attempt at the config tip | 400,000 | 0.000122 ETH = **$0.18** |
| Failed attempt at the winning shelf | 400,000 | 0.006002 ETH = **$8.90** |

## Expected profit against that cost

The audit of 7 December measured 4,413 Aave V3 Base liquidations in 29.6 days and
a median eligible net of **$38.42** per win with gas at $7.12. Today the same send
costs $1.13, so by arithmetic, not by a new measurement, the same win nets about
**$44**. That is the whole of the good news: it is a cost change, and the reason
the audit said no is not cost.

| Attempts | Win rate needed to break even |
| --- | --- |
| At 0.3 gwei tip, $1.13 a send, $44 a win | **2.5%** |
| At the 15 gwei shelf, $8.90 for a failed 400k send | **23%** |
| Measured | **0 wins in 1,200 sweeps** |

A win rate of zero makes expected value negative at any gas price:
`EV = 0 × $44 − attempts × $1.13 < 0`. Lower gas makes losing cheaper; it does
not make it winning.

## Opportunities in the last 7 days

Owner-measured counts: **Aave V3 Base 1, Morpho Blue Base 4, Compound III Base 40
events and 0 liquidations**.

| Venue | Per month | Reachable by this contract | Ceiling at $2,500 cap |
| --- | --- | --- | --- |
| Aave V3 Base | ~4.3 | **yes** | ~$189/month at $44 a win, if every one is won |
| Morpho Blue Base | ~17 | **no** — the universal `FlashLiquidator` (formerly `RouteExecutor`) is not deployed | $0 |
| Compound III Base | 40 events, 0 liquidations | **no** — no path in the code | $0 |

The 7-day count of 1 on Aave is not the same number as the audit's 149 events a
day, and both are right: the audit counted every liquidation on the pool, most of
them taken by 157 other bots in the first block. One is what was left for a keeper
that arrives about fourteen blocks late. That gap is the finding.

## What would change the verdict

1. **A measurement that shows this keeper first, once.** `early` or `same-block`
   on at least one small event per 24 hours. The run at `logs/headstart-summary.json`
   ended with `events: 0` and `coverage: catching-up`, so it is not evidence
   either way — it read 4,244 blocks short of the head.
2. ~~**The floor lowered from 500 to about 100 bps.**~~ **Done, differently.** v2
   moved the floor to a share of the *debt repaid* and v3 carries it at **10 bps**
   (chain read 12 Dec 2026; v2 was deployed at 300 and now holds 10). A 5% bonus is
   5% of the debt, so the class v1 rejected by construction (58.4% of events) clears
   that floor with about 490 bps to spare. The 16.7% figure above is a v1
   measurement; the reachable share on v2 and v3 is not yet re-measured, and that
   measurement — not another floor change — is what is missing.
3. **A send path inside one 200 ms block.** The measured detect-to-broadcast path
   is about 2.9 s. The address that took 44.1% of all bonus paid 15 gwei on half
   its wins.
4. **One alert channel.** Preflight fails without it, and a live keeper that
   cannot tell you it halted is not ready.

## The free tiers this system touches

| Service | Status | Limit that matters |
| --- | --- | --- |
| RPC, `base-rpc.publicnode.com` | free at this volume | 2,000-block log windows; 2,136 refusals in 28 h measured. No key, no card |
| Verification, Basescan form | free, done 9 Dec 2026 | One-off; not part of the runtime |
| Alerts, Telegram bot or webhook | free | **not configured yet** — the one failing preflight line |
| Hosting / 24-7 | **not free** | Termux with a wake lock is best effort and dies with the phone |
| Storage, local `logs/` and `state/` | free | The phone's disk; a few MB a day |
| Storage, Supabase mirror | free tier, optional | Project pauses when unused; the keeper never imports it |
| GitHub Actions | blocked at account level | Not a host, and cannot start a run for this account |
