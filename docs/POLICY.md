# Policy and Verification

Every live action passes through one gate: `evaluate()` in `src/policy.ts`. If a
value is missing, malformed, or over a limit, the keeper refuses. Nothing here
defaults silently — a policy file that cannot be fully parsed is fatal.

## Parameters (`policy.json`)

| Parameter | Meaning | Default |
|---|---|---|
| `maxDebtToCoverUsd` | Largest single repayment the keeper may make | `5000000` |
| `maxDailyRepayUsd` | Cumulative repayment allowed per UTC day | `25000000` |
| `maxDailyGasUsd` | Cumulative worst-case gas allowed per UTC day | `1000` |
| `minProfitOverGasUsd` | Removed floor above the zero line (m321). Must be 0; net zero or below after gas and swap cost is refused | `0` |
| `maxGasPriceGwei` | Gas ceiling; above it the keeper waits | `50` |
| `maxPriorityFeeGwei` | Ceiling on the priority fee (tip) the keeper bids | `15` |
| `maxHealthFactor` | Only act at or below this health factor; above 1.00 the position is not liquidatable yet | `1` |
| `minHealthFactor` | Below this, the reading is treated as bad data | `0.5` |
| `maxSlippageBps` | Cap on the configured slippage assumption | `100` |
| `minBonusBps` | Removed bonus floor (loose-profit rule, Chenzo 2027-01-02). Must be 0; no bonus floor may refuse a trade netting above zero | `0` |
| `maxGasUsd` | Refuse a trade whose gas cost exceeds this many USD | `300` |
| `tipShareBps` | Starting share of the profit headroom spent on the tip | `2000` |
| `maxTipShareBps` | Ceiling on that share after escalation | `8000` |
| `tipEscalationStepBps` | Share added per consecutive lost race | `2000` |
| `maxFlashFeeBps` | Refuse a flash fee above this | `10` |
| `requirePayoutVerification` | A structural payout anomaly (no event, over-requested debt, fee above cap) is an execution fault; a shortfall alerts and never halts, because the transaction is already final and halting only forfeits the next win | `true` |
| `blockSanctionedBorrowers` | Refuse borrowers on the OFAC list; fail-closed | `true` |
| `maxConsecutiveFailures` | Execution failures before halting | `3` |
| `cooldownMs` | Minimum spacing between live sends | `1000` |
| `allowedDebtAssets` | Allowlist of debt assets (empty = any) | `[]` |
| `allowedCollateralAssets` | Allowlist of collateral assets (empty = any) | `[]` |
| `requireFlashFunding` | Refuse live direct funding | `true` |
| `requireOperatorSeparation` | Live signing must use the operator, never the owner | `true` |
| `maxSliceWethUnits` | Largest WETH collateral slice per pool, in WETH units (m341 depth-capped sizing) | `4000` |
| `maxSliceWeethUnits` | Largest weETH collateral slice per pool, in weETH units (m341 depth-capped sizing) | `2000` |
| `maxSliceDefaultUnits` | Largest slice in collateral units for assets other than WETH and weETH (m341) | `1000000` |
| `bundleAboveNetUsd` | Entries with net above this USD amount must use the same-block bundle; off or unarmed refuses the entry (m341) | `1000` |

### The dollar profit floor (Chenzo, 2026-12-17 22:29 PT)

Status (m248, 2026-12-21): **operator assumption**. No source URL or stored
message exists for the instruction, so no link is cited; the rule is recorded in
this repository only and dated 2026-12-17 22:29 PT.

Chenzo's instruction, 2026-12-17 22:29 PT: "Sety floor as low as possible just to
cover gas and make 1 cent".

The keeper's floor is the zero line, not a rate of the debt (m321, Chenzo,
2026-12-23). Chenzo: "he does not want a profit floor, and he wants the bonus as
high as possible". Net after gas, the L1 fee, slippage, pool fee and flash fee
must be **above zero**. Net zero or below is a failed attempt and is refused
with rule `minProfitOverGasUsd` (or `profitFloor` in the bidder); the extra
dollar margin above that line is removed. `minProfitOverGasUsd` in
`policy.json` is `0`, only `0` is accepted, and `MIN_PROFIT_OVER_GAS_USD` may
only be `0` or unset; a positive value is refused at policy load.
`src/profit-floor.ts` holds the one formula and every check calls it:
`policy.evaluate`, `src/sizing.ts`, `src/gas-bid.ts` (fee bid and tip share),
`src/bundle.ts` (through the floor the keeper passes), `src/prepared.ts` /
`src/payout.ts` (`minProfitUnits` returns zero extra units), and the replay and
contest floors. Every cap, gas check, allowance check and safety gate stays.

**Frozen reserves stay out (m321, Chenzo, 2026-12-23).** Frozen collateral
cannot be seized reliably, so the keeper ranks only active, unfrozen collateral
read from `getReserveConfigurationData`. A collateral reserve with
`isFrozen = true` or `isActive = false` is skipped, even if its liquidation
bonus is higher.

The earlier m122 dollar floor is kept only as history: it was an
**operator assumption**. No source URL or stored
message exists for it. m321 removed that extra floor above zero.

The contract still has its own owner-set rate, `minProfitBps`, as a second guard.
On 2026-12-18 the live mainnet FlashLiquidator
`0xeD36Fb8eb38804bf3E9685aeEc9190E36BDeC0Fa` reported `minProfitBps = 10` on 2026-12-18; the m355 live read on 2026-12-25 11:54 PST at block 26,709,586 is `1`.
The contract source (`contracts/FlashLiquidator.sol`) accepts
`setMinProfitBps(0)` but makes `_profitFloor` return 0, so a route that only
repays the loan (profit 0) passes. **`setMinProfitBps(1)` is the safe target**: it
is the lowest non-zero value and keeps the on-chain positive-profit check; the
1 bps target is an operator assumption recorded in this repository only and dated
2026-12-17 22:29 PT, with no source URL (checked 2026-12-21);
`RepayShortfall` still forbids a loss. The owner-only script
`scripts/set-min-profit-bps.ts` enforces this plan:

```bash
CHAIN_ID=1 npm run set:min-profit-bps -- --confirm
```

It refuses any sender that is not the cold owner
`0xbdf5cC5F73e81E5BE2d495f04BAc1A864372407a`, requires chain id 1, verifies the
contract address and checksum, prints the exact `setMinProfitBps(1)` plan and
gas cost before sending, and reads `minProfitBps()` back as 1 after the receipt.
Without `--confirm` it is a dry run and sends nothing. This repository has not
sent that transaction; it waits on Chenzo's cold owner key.

The repo default `DEFAULT_PROFIT_FLOOR_BPS` is the same 1 bps number. The keeper
and preflight adopt the contract's live `minProfitBps` when `PROFIT_FLOOR_BPS`
is unset, so the owner change needs no env edit; when `PROFIT_FLOOR_BPS` is set,
it pins the value and a mismatch fails readiness and refuses a live start.

The size ceiling is no longer the $2,500 ticket this page used to list. The keeper
sizes a trade from the measured exit depth (see `src/sizing.ts`), and the per-trade
cap is the operator's backstop above that measurement, not the number that decides
the trade. `tests/policy.test.ts` reads this table and `policy.json` together, so the
two cannot drift again.

`maxFlashFeeBps` is the stop on a flash fee, not a preference: the keeper reads
Balancer's live fee from the Vault's collector (`src/flash-fee.ts`) and refuses
the trade when it is above that number, because the swap must return `owed + fee`
and a fee priced at 0 would make that return too small. When the read fails the
borrow is priced at the stop until it succeeds, never at zero.

The daily gas budget counts both fees a Base transaction pays: the execution gas
at the bid's ceiling, and the L1 data fee read at the GasPriceOracle predeploy
(`src/l1-fee.ts`). Without the second one a day could come in one L1 fee over
`maxDailyGasUsd` per send. On Base (chain 8453) the oracle is read. On Ethereum
mainnet (chain 1) there is no OP-stack L1 data fee: the reading is a measured
zero (wei 0, USD 0) and the Base oracle is never called. `src/execute.ts` and
`src/keeper.ts` pass `cfg.chainId`, and the representative payload carries the
same chain id.

`maxDebtToCoverUsd` may not exceed `maxDailyRepayUsd`. `maxPriorityFeeGwei` may
not exceed `maxGasPriceGwei`: a tip above the total per-gas ceiling could never
be expressed as a valid EIP-1559 transaction. `minHealthFactor` may not exceed
`maxHealthFactor`, and `maxDailyGasUsd` may not be below `maxGasUsd` — either
would be a policy that refuses every trade while looking conservative.

The health-factor band is a data check as well as a risk check. Above
`maxHealthFactor` the position is not liquidatable yet; below `minHealthFactor`
the reading is more likely a broken price or decimal than a market, so the keeper
refuses it instead of sizing a real trade from it.

`maxHealthFactor` is `1.00`, the same line the price hook alerts on (health at or
below `1.00`). An account the hook calls optimal is therefore eligible for the
send gate, while every other rule below still applies and a health factor above
`1.00` is refused with `maxHealthFactor`.

### The raised caps (7 December 2026; gas caps raised again 16 December 2026)

`maxPriorityFeeGwei` went 1.5 → 15, `maxGasUsd` 25 → 60 and `maxDailyGasUsd`
100 → 300. The numbers come from the measurement in
[EDGE-MEASUREMENT.md](EDGE-MEASUREMENT.md), not from optimism: the p75 winning
tip on Base is exactly **15.00 gwei**, and 84.4 % of wins (58.2 % of bonus value)
clear at or below it. A full-limit send at that tip costs
`2,500,000 × 15 gwei = 0.0375 ETH ≈ $55.79` at ETH $1,487.68, so the old `$60`
admitted it with $4.21 of margin; `$25` refused it by construction.

On 16 December 2026 the gas caps went `maxGasUsd` 60 → 300 and
`maxDailyGasUsd` 300 → 1000. A full-limit send at 50 gwei costs
`2,500,000 × 50 gwei = 0.125 ETH ≈ $237.50` at ETH $1,900, so `$300` admits it
and the daily budget covers three such sends.

These caps change **which slice the keeper competes for, not the size of the
prize**. They do not make the strategy profitable: the honest verdict in
[PROFIT-AUDIT-REAL.md](PROFIT-AUDIT-REAL.md) is still no-go, because 58.4 % of
events are locked out by the 5 % contract floor and the measured detect-to-
broadcast latency was ~14.5 blocks. A keeper that can afford the 15 gwei bid but
arrives four seconds late is still second.

### Gas ceiling calibration

The ceiling is a sanity backstop against pathological congestion, not the
profitability gate. Profitability is enforced by the zero line (net above zero
after gas and swap cost) and by the contract's owner-set, oracle-priced floor,
because `netUsd` already subtracts gas at the live price and the full gas limit.

The original `0.5` gwei value was calibrated against quiet Base conditions. The
only Aave V3 liquidation on Base in the 60,000 blocks measured cleared in block
`65,866,719` at **15.0055 gwei**, and still netted **$27.41** after gas
(`995,990 × 15.0055 gwei ≈ $23.20`), slippage and the 4.47% effective bonus. A
0.5 gwei ceiling would have skipped it. `50` gwei admits that regime with margin
while still refusing absurd prices; at 50 gwei the gas cost on a full `$2,500`
repayment is ~$93, so the zero line still rejects trades whose net after gas is zero or below.

Re-check this number whenever Base congestion changes: the ceiling should sit
above observed liquidation gas, and the dollar profit floor should do the filtering.

## Collateral bonus order (Chenzo, 2026-12-23)

Chenzo's rule: no profit floor, and the liquidation bonus must be as high as possible, upward of 10% where available. When a borrower has more than one collateral, `assess` in `src/market.ts` reads each reserve's live liquidation bonus from `getReserveConfigurationData`, prices every debt/collateral pair through swap cost, gas, the existing floor and every safety gate and cap, then picks the highest bonus that still clears those costs (`rankByBonus`, bonus first, net as tie-break). The keeper's `actOn` sorts its viable targets with the same `rankByBonus`. The configured `minBonusBps` is `0` (no bonus floor; see the loose-profit rule below), while `maxSlippageBps`, `maxGasUsd`, close factor, hard cap and lender capacity are unchanged; `minProfitOverGasUsd` is 0 and only active unfrozen collateral is ranked (m321).

A thin pool must not win on a big bonus. The measured-depth rule trusts a trade up to `DEPTH_SHARE_BPS` (5,000 = 50%) of the route's exit side. When a pool sits between the ticket and twice the ticket, the sizer raises the ceiling to the ticket, so the trade takes more than that safe share. `excessDepthImpactBps` in `src/sizing.ts` charges the excess share in bps of the trade as price impact; `sizeTrade` subtracts it from the bonus, so a trade of 83% of the pool on a 50% safe share pays 3,333 bps of impact and a 10% bonus is refused. A pool whose trade is inside the safe share pays no extra impact, and the cbETH 10,000 ticket in a 19,445 pool (51%) still clears its 7.50% bonus.

Live bonus read on 2026-12-23 at 08:33 PST: Ethereum mainnet block 26,694,306 on `ethereum-rpc.publicnode.com` (all active and unfrozen rows): USDe and sUSDe 8.50%, rETH and ENS 8.00%, AAVE, cbETH, cbBTC, PYUSD, USDS, osETH and LINK 7.00-7.50%, weETH 7.00%, wstETH 6.00%, WETH, DAI and EURC 5.00%, USDC and USDT 4.50%. The 10.00% rows (UNI, STG, KNC, FXS, eBTC) are frozen. Base block 74,266,342 on `base-rpc.publicnode.com`: AAVE 10.00% (active, not frozen), LBTC 8.50%, cbETH and weETH 7.50%, wstETH and cbBTC 6.00%, WETH, USDC and EURC 5.00%.

## Enforcement order

The order is the order of the `if` statements in `evaluate()`, and each name in
code font is the exact value of `decision.rule` for that refusal:

1. `halted` — the breaker tripped on an earlier pass.
2. `sanctionsUnavailable` — screening is on and no list was loaded.
3. `sanctionedBorrower` — the borrower is on the list.
4. `requireFlashFunding` — live, and funding would be direct.
5. `unaffordableDirect` — live and direct, and the wallet cannot pay the debt asset.
6. `debtAssetNotAllowed`, then `collateralNotAllowed` — the two allowlists.
7. `minHealthFactor` — the reading is more likely broken data than a market.
8. `maxHealthFactor` — not liquidatable yet.
9. `maxGasUsd` — the estimated gas for this trade is too high.
10. `maxDebtToCoverUsd` — this repayment is larger than one send may be.
11. `maxDailyRepayUsd` — the day's repay budget would be exceeded.
12. `maxDailyGasUsd` — the day's gas budget would be exceeded.
13. `minProfitOverGasUsd` — net after gas and swap cost is zero or below (the floor above zero is removed; the rule code stays).
14. `maxGasPriceGwei` — the chain is too expensive right now.
15. `maxSlippageBps` — the slippage assumption is wider than the cap.
16. `cooldownMs` — too soon after the last send.

There is no `minBonusBps` refusal in `evaluate()` (loose-profit rule, Chenzo,
2027-01-02): a positive `minBonusBps` is refused at policy load instead.

## Loose-profit rule (Chenzo, 2027-01-02)

Chenzo: "Any trade that nets above zero is taken. Small wins count." Every gate,
threshold or minimum size that stopped a send while the net after gas and swap
cost was still above zero is removed:

- `policy.minBonusBps` is `0`. Any positive value is refused at policy load
  (`policy.minBonusBps must be 0`), and `evaluate()` no longer refuses on the
  bonus size. A thin-bonus trade with net above zero is taken.
- `sizeTrade()` in `src/sizing.ts` no longer refuses a size below the measured
  ticket. A size below the ticket is taken whenever its net is above zero; the
  zero-line check still refuses net zero or below. A missing ticket (`ticketUsd`
  0, no measurement) is still refused.
- The on-chain `minProfitBps` is 1 bps (owner set on Base and Arbitrum). It is
  the lowest non-zero value; only an owner call can lower it to 0.

The safety locks stay: gas floor, per-trade and daily wallet caps, gas price
ceiling, fresh quote per attempt, same-transaction repayment, sanctions and
allowlists, and the zero line (`netUsd > 0`). Readiness row 5 (`bonus floor
set`) passes when `minBonusBps` is 0.

Three checks run outside `evaluate()`, because each needs a live read at send time
or a signature:

- a profitable fee bid exists (`src/gas-bid.ts`) — `profitFloor`, `feeBudget`,
  `feeCapBelowBaseFee`, and the two clamp names `clampedBy: 'policy'` and
  `clampedBy: 'profit'`;
- the payout reconciles after the receipt (`src/payout.ts`) — see below;
- live startup: the signer is the operator and the owner is a different address
  (`requireOperatorSeparation`), checked before the loop starts.

The first failing rule is reported verbatim in the log and the audit trail.

## Fee bidding

Every live send carries explicit EIP-1559 fees. viem is never left to choose
them: its default tip is the RPC's `eth_maxPriorityFeePerGas`, which answered
`0.001` gwei while the 9 liquidations actually winning Base blocks
66,176,414–66,176,501 paid `0.002–1.085510207` gwei (median `0.217605928`),
read 2026-12-21 11:24:46 PST in `data/base-gas-tips-2026-12-21.json`. A default
tip loses those races on price alone, so `PRIORITY_FEE_GWEI` defaults to `0.3`.

`computeFeeBid()` builds the bid from four inputs and three ceilings:

```text
budgetUsd    = netUsd / 2
profitCap    = budgetUsd / ethUsd / gasLimit          // wei per gas
balanceCap   = (operatorBalanceWei − MIN_SIGNER_ETH) / gasLimit
maxFeePerGas = min(profitCap, policy.maxGasPriceGwei, balanceCap)
shelfTip     = decayed p75 of landed tips, never below PRIORITY_FEE_GWEI
tip          = min(max(shelfTip, PRIORITY_FEE_GWEI), policy.maxPriorityFeeGwei,
                   maxFeePerGas − baseFee)
```

`maxFeePerGas` is inclusive of the tip and is the worst case actually signed:
if the transaction burns the entire `GAS_LIMIT` at that price, the trade still
leaves a net above zero; there is no margin above the zero line (m321). That is the invariant the tests pin,
across a grid of profit, margin, ETH price, base fee and gas limit. A bid that cannot honour it is
refused (`profitFloor`, `feeBudget`, `feeCapBelowBaseFee`), and a refusal is a
skip, never a failure — it must not reach the three-strike breaker. A balance
below the gas reserve is still a skip, but it is loud: `bidFor` writes a
`balanceShort` refused audit row, logs `send REFUSED (balanceShort)` and sends
the `balance_problem` webhook event.

The bid is built per send from a freshly read base fee, because Base seals a
block every 200ms and any cached fee describes a block that has already passed.
A clamp is logged as a warning: it means the operator's tip is unreachable under the policy cap, the trade is too thin to pay the market, or the operator balance cannot cover the full gas limit with the gas reserve kept. Being clamped to the profit budget or balance is not free — it is the race being lost quietly.

What the tip does not do: it cannot move a transaction into a block that is
already being built. Only the priority fee within the reachable block is
biddable, and on Base the OP Stack sequencer mempool is private, so the bid is
always blind.

## The tip shelf, and giving up after two blocks

The tip is not a constant and not the operator's floor. `src/tip-shelf.ts` reads
the last twenty blocks, takes each landed transaction's effective offer
(`min(maxPriorityFeePerGas, maxFeePerGas − baseFee)`), and bids the 75th
percentile of those offers — the shelf. p75 rather than the mean because the
distribution is bimodal (a long tail near zero, then a hard cluster at 15 gwei);
the mean describes the tail and loses the cluster, while p75 sits at the
cluster's floor, the cheapest bid that is still in the contested auction.

On a fresh opportunity the bid **is** the shelf: the keeper does not add the
share-based ladder on top of it, because paying above the observed clearing price
buys the same block for more. The ladder may raise the bid above the shelf only
after a confirmed race loss — the one piece of evidence that the shelf was too
low — and even then `computeFeeBid` cuts it to the profit floor and
`maxPriorityFeeGwei`.

Every sample decays on its own clock: its excess over `PRIORITY_FEE_GWEI`
halves every minute without a refresh. So a quiet chain is priced quietly (a
minute after the last contested block the bid is already halving), and a failed
refresh fades the estimate toward the operator's floor instead of freezing it at
the last busy price. The result is still cut by `computeFeeBid` against the
profit floor and `maxPriorityFeeGwei`, so a shelf the trade cannot afford is a
clamp, never an overpay. The shelf is refreshed every six seconds off the tick
path; it is never read on the send path.

A bid gets **two blocks** (`src/landing.ts`). A liquidation is a race for one
block; a transaction still unmined after two has priced a position that has
since been re-read and a base fee that has moved. The keeper stops chasing that
position and records a `stale-bid` audit line instead of re-bidding — Base's
sequencer mempool is private, so a same-nonce replacement cannot be shown to
have displaced the original, and two live bids for one opportunity could both
land. Only one bid per borrower may be outstanding at a time: while one is
unresolved, `actOn` will not send and `armNext` will not sign for that borrower.

## Profit, gas and sweeping

`liquidate` forwards profit to the contract's immutable `owner` in the **debt
asset**. On the live contract the owner is the cold wallet `0xbdf5…407a`, not the
keeper signer, so profit lands in the owner wallet directly while the keeper EOA's
ETH pays for gas. `npm run sweep` acts on the keeper signer's wallet only: it
prints every non-zero reserve balance there plus the ETH above a gas reserve
(default 0.005, `SWEEP_KEEP_ETH` or `--keep`), and sends nothing without
`--confirm`. It is not the owner-wallet cash-out; that step is done by hand by
the owner (see [PAYOUT-PROCESS.md](PAYOUT-PROCESS.md)).

```bash
npm run sweep -- --to 0xYourWallet                # preview
npm run sweep -- --to 0xYourWallet --confirm      # send
```

It walks `Pool.getReservesList()` rather than a hardcoded list, so a new reserve
that becomes profit is included without a code change. It sends only to the owner
wallet `0xbdf5cC5F73e81E5BE2d495f04BAc1A864372407a` and refuses any other
destination, including the keeper itself, before a transaction is built. Before
signing, it estimates the gas of every token transfer and of the ETH send, reads
the fee with `estimateFeesPerGas`, and refuses unless the ETH balance covers the
estimated gas plus the reserve it promised to keep. The gas cost comes out of the
ETH above the reserve, so the reserve stays. Each send passes the fixed
`maxFeePerGas` and `maxPriorityFeePerGas` fields and checks its receipt status; a
failed receipt throws a plain error and stops the sweep, so the script reports
done only after every transfer returned a success receipt. Compare the destination
balance to verify arrival.

## Owner and deploy scripts pin the fee

The owner and deploy scripts that send a transaction read the fee with
`estimateFeesPerGas` before anything is signed. The signer balance must cover
gas times the pinned `maxFeePerGas`, and the send carries that exact
`maxFeePerGas` and `maxPriorityFeePerGas`, so a fee rise between the check and
the send cannot fail the send or underpay it. A failed fee estimate, a missing
fee field or a failed balance read refuses loudly with the context named. This
applies to `scripts/set-operator.ts`, `scripts/allow-paths.ts` and
`scripts/deploy.ts`, through `src/send-fees.ts`. No address, role, allowance or
amount is changed by this rule.

## Owner-call spend ceiling

`OWNER_GAS_CEILING_USD` (default `1.00` USD) is the one named spend ceiling for
owner calls in `scripts/set-min-profit-bps.ts`, `scripts/set-operator.ts`,
`scripts/allow-paths.ts`, `scripts/rescue-tokens.ts` and `scripts/sweep.ts`. It is
marked **DERIVED**: the default is a review choice, not a measured chain value,
and Chenzo can change it in the env. Each script prices the estimated call cost
at the pinned max fee in USD from the chain's oracle and refuses when the cost
is above the ceiling or when the ETH price cannot be read. A non-finite or
non-positive `OWNER_GAS_CEILING_USD` is refused loudly. Owner scripts also
require `--confirm` to send; without it they are a dry run, and `DRY_RUN=true`
wins over `--confirm`.

## Minimum signer balance

`MIN_SIGNER_ETH` (default `0.005`) is the gas budget the keeper must hold. It is
enforced in three places so "funded" cannot mean "greater than zero":

- `npm run preflight` fails with the shortfall when the signer is below it.
- `npm run deploy:contract` requires the larger of `2 × estimated cost`, the
  floor, and the chain's own deploy floor (`0.005` ETH on Ethereum mainnet,
  `src/chains.ts`), and refuses rather than leaving a deployed contract nobody
  can call. The balance judged is the **signing** wallet's, never the cold
  owner's: the owner pays no gas. The one exception is a deploy from a key that
  is not the keeper: there it needs `2 × estimated cost` only, because the
  keeper's gas budget is not that key's problem (`deployRequirement` in
  `src/funding.ts`).
- `src/funding.ts` holds the arithmetic (`bufferedCost`, `requiredBalance`,
  `deployRequirement`, `assessFunding`), unit-tested so a spent balance cannot be
  counted twice.

### What the floor buys (measured, not assumed)

Measured on Base at head `66,233,879` (base fee `0.0066` gwei, tip `0.3` gwei):

| Send | Gas | Cost |
|---|---|---|
| One full-limit liquidation (`GAS_LIMIT=2,500,000`) | 2.5M | **0.000766 ETH** |
| Deploy (`~800,000` gas) | 0.8M | **0.000245 ETH** |
| Same send at `2` gwei congestion | 2.5M | 0.00575 ETH |
| Same send at the `15` gwei spike seen in block `65,866,719` | 2.5M | 0.03825 ETH |

So the `0.005` default is "about six quiet sends, or one busy one" — a working
gas budget, not a number picked to look round. Lowering it is legitimate when you
accept that many fewer sends between top-ups; raising it is legitimate when you
intend to run through congestion. What is not legitimate is calling a balance
"funded" because it is greater than zero: at a 15 gwei spike one send costs 0.038
ETH, and an account with 0.001 ETH cannot bid at all.

When preflight fails on funding it names the case, not just the shortfall. The
three cases are distinct because the fix differs: **no ETH and no reserve
tokens** (nothing arrived at that address or that chain), **no ETH but reserve
tokens** (the money arrived in a form that cannot pay gas — send or swap ETH,
do not send more of the same token), and **some ETH below the floor** (top up).
The wording comes from `describeFundingFailure()` in `src/balance-report.ts`, the
same module `npm run balance` uses, so the two commands cannot describe one
wallet differently.

Working capital is deliberately **zero**: the flash loan repays the debt and the
seized collateral covers the loan plus the fee inside one transaction, so ETH is
only ever spent on gas. That is why a few thousandths of an ETH is a complete
funding position rather than a down payment.

See [`INCIDENTS.md`](INCIDENTS.md) for the failure that produced this rule.

## Sanctions screening

`blockSanctionedBorrowers` screens the borrower's address against OFAC's
designated digital-currency addresses before any other market rule. The list is
the free [0xB10C mirror](https://github.com/0xB10C/ofac-sanctioned-digital-currency-addresses)
of the ETH list, committed as `data/sanctions.txt` and refreshed with
`npm run sanctions:refresh` (atomic write, refuses to write an empty list).
Etherscan's metadata export cannot be used here: it is Enterprise-only and
answers `NOTOK-Access not allowed` on a free key. The parser does accept that
export's shape (`"0x…";"nametag";…`), so if you obtain such a CSV from Etherscan
or another feed, it can be screened without a conversion step. Only the address
field is used; labels and reputation are ignored, because the decision is
permissionless and depends on the address alone.

Screening is **fail-closed**: with the policy on, a missing or empty list stops
the keeper at startup, and `evaluate()` refuses with `sanctionsUnavailable` if no
screening function was supplied. The list's digest is written to the startup log
and the audit trail, so a run can be tied to the exact list it screened with.
The arming path also skips listed borrowers, so no signature is ever prepared for
one. Dry runs are screened too.

## Bidding up, and the close factor

The tip is not a fixed number. `tipFromShare()` offers `tipShareBps` of the
profit headroom — what the trade can spend before it reaches
the zero line (the gas budget is half the net) — and every consecutive lost race adds
`tipEscalationStepBps` to that share, up to `maxTipShareBps`. A lost race is the
only feedback the keeper gets, because the sequencer mempool is private. The
share is still cut by `computeFeeBid` against the policy cap and the floor, so
escalation can never turn a win into a loss.

Sizing takes the whole reserve debt whenever Aave allows it
(`maxLiquidatableDebt`): below a health factor of `0.95`, or when either the
reserve debt or its collateral is under 2,000 base units, the 50% close factor
does not apply. Every debt/collateral pair is priced and the best net wins.

## Payout verification

A successful transaction proves the flash loan was repaid: Balancer checks its
own balance inside the same call and reverts otherwise. It does not prove the
profit arrived. So every flash send records the owner's debt-asset balance
before broadcasting, and on the receipt:

1. decodes the contract's `Liquidated` event for this user and contract;
2. checks the debt actually covered is positive and no larger than requested
   (Aave may cap it, never inflate it);
3. checks the flash fee is inside `maxFlashFeeBps`;
4. checks the profit is at least the policy floor the keeper expected;
5. checks the owner's balance grew by at least the reported profit.

Each check is written to the audit trail as a `payout` line. A **structural**
failure (no event, more debt covered than requested, a fee above the cap, or a
payee that is not the configured owner) counts as an execution fault:
`maxConsecutiveFailures` of them halt the keeper. A **shortfall** (`paidToOwner`
or `profitAboveMin`) alerts and never halts, because the transaction is already
final and halting only forfeits the next win. Profit is booked only when the
verdict is ok; an unverified receipt books no profit. A send is refused outright
if the pre-send balance cannot be read, because it could not be reconciled later.
Every flash receipt also appends one row to `state/payout-ledger.jsonl`; read it
with `npm run payout:report` (see [PAYOUT-PROCESS.md](PAYOUT-PROCESS.md)).

## Pre-send check

Every send path runs the shared fresh pre-send check right before a signature can be broadcast: every `writeContract` in `src/execute.ts` (flash and direct) and the raw pre-signed send before `sendRawTransaction` in `src/keeper.ts`. The check reads the chain fresh and requires:

- the chain id equals `cfg.chainId`;
- contract code exists at the configured contract, and the payload target is that contract;
- the signer is the on-chain `operator()` of the configured contract;
- the signer pending nonce equals the nonce the send will use (a missing read is refused);
- the signer balance covers the gas cost (the full bundle cost on the bundle path);
- the simulation succeeds (`eth_call` of the signed call).

A failure throws `send refused (code): reason` before any signature is broadcast. The bundle path reuses the same preflight (`preSendPreflight`) and records one `bundle` audit event on refusal. Direct funding has no operator role in the Pool, so only the direct path skips the operator check; live direct funding is refused by `policy.requireFlashFunding: true`.

On the direct path the gas and balance check runs before the approve. The signer must cover the approve gas plus the swap gas, both at `cfg.gasLimit` and the bid's max fee, and the L1 fee and the caps are checked before the approve too. A shortfall refuses with `send refused (gas): ...` and no approve is sent, so no stray allowance is left behind.

## Pre-signed sends

Live flash sends are signed ahead of the trigger. While a position sits in
`[1.0, ARM_HEALTH_FACTOR)` — the arming band, default `1.02` — the keeper builds
the same `liquidate` call it would send and signs it locally, off the tick path.
When the health factor crosses, `hotPass` already holds the signature: it checks
it against the read that decided to act and calls `eth_sendRawTransaction`
directly, so the simulation and the signing are no longer on the critical path.

Why the payload cannot turn into a bad trade:

- Aave caps the amount instead of rejecting it. `LiquidationLogic` computes
  `actualDebtToLiquidate = params.debtToCover > maxLiquidatableDebt ?
  maxLiquidatableDebt : params.debtToCover`, and variable debt only grows with
  interest, so a signed amount does not go stale upward.
- The profit floor is owner-set contract state, priced from the Aave oracle as a
  percentage of the seized collateral. A payload cannot lower it, so a position
  that recovered, or a route that went thin, reverts instead of losing money. A
  revert still costs gas, which is why the guards are checked and why the TTL is
  short.
- `maxFeePerGas` is signed too, so the payload is only mineable while the base
  fee stays under it. It is re-signed every `ARM_TTL_MS` (default `1200`).
- A payload is dropped when it is older than the TTL, when the position is no
  longer below 1, or when the repayable debt shrank because the borrower repaid;
  the simulated path sends instead.
- Before `eth_sendRawTransaction`, the payload runs the shared pre-send check:
  fresh chain id, contract code, operator, pending nonce, balance for gas and a
  fresh simulation. Any failure refuses loudly with `send refused (code):
  reason` and the payload is not broadcast.

Only one signature is held at a time: a signed transaction consumes a nonce, so
two of them could never both land. `ARMED_SENDS=false` disables the fast path.
The signature costs no gas — an unused one is simply discarded — but an
unnecessary large diff inside the arming band. That is the price of removing two
round trips from the race.

## Early health warnings

The keeper sends one `health_warning` webhook event per account per band when
health drops below the hot band (`HOT_HEALTH_FACTOR`, default `1.05`) or the arm
band (`ARM_HEALTH_FACTOR`, default `1.02`). Health at or above the band resets
the guard. The warning reports only and never blocks a send.

## Failed attempts and fresh watch checks

A failed attempt is any attempt that does not make money: net USD is zero or
below after all fees, gas, the L1 fee and slippage. This is true even when the
transaction or the code worked. A failed attempt is not enough on its own: every
failed attempt gets a complete audit of why it failed and a code or policy
change made because of it.

Every real or dry-run send path writes one attempt record to
`state/attempts.jsonl`: the direct path, the simulated flash path and the bundle
path. The record carries the route, chain, size, block, quote time, entry and
exit amounts, price impact, swap fee, flash fee, gas, L1 fee, net USD, the
transaction hash or simulation id, and the outcome. `writeAttempt()` in
`src/attempts.ts` sets the outcome from net USD itself: positive net is
`SUCCESS`; zero or below is `FAILED`. A caller cannot mark a losing attempt as a
success.

A `FAILED` record is refused at write time unless it carries both an exact
cause and the code or policy change made because of it. The refusal happens
before the attempt line or the audit line is written. When the writer accepts a
failed attempt it writes the `attempt` line and an `attempt-audit` line to the
audit chain. A profitable attempt is recorded as `SUCCESS` and carries no
failure audit.

Every dry-run attempt is recorded too. Both dry-run paths in `src/execute.ts`
read the L1 fee for the payload they simulate, subtract it from net USD, and
write the attempt record even when net USD is zero or below; a failed dry-run
attempt carries the same audit cause and change as a failed live attempt. In
`src/market.ts` the quoted net USD also subtracts the L1 fee, so the policy gate
and the attempt record see the net after L1, not before it.

Every watch check recomputes and rewrites every number it reports: block,
prices, gas, health, debt, net and readiness. Each number carries its own UTC
read time, with health, debt, net and readiness stamped when those values were
read or decided. `WatchCheckWriter` in `src/watch-check.ts` refuses the whole
check when a number was read before the check started, when a read time is not
UTC, or when a field reuses a read time from the previous check. The keeper
writes the whole `state/watch-check.json` report on every cycle: the full
sweep, the hot pass, a push-lane-served pass, an empty hot list, and an
all-reads-failed pass (which writes readiness as `FAILED`). A failed check is
logged, put in the audit chain as `watch_check_failed`, and alerted, and no send
is made on a stale or failed check.

## Continuous replay of a winning trade

When a live attempt succeeds (net USD above zero and every policy gate passes),
its exact chain, venue, route and debt size are promoted. The keeper then runs
the same trade again immediately, with a fresh quote for every loop. Nothing
from the winning quote is reused: the position, prices, reserve scan, flash fee,
gas, base fee, bid, caps and every policy gate are read and checked again for
each loop, including the worst-case net after gas.

The loop stops at the first fact that says the trade no longer pays or may not
be sent. Every stop is recorded as a `replay-stop` audit event and a log line
with the route, chain, venue, size, loop number, reason, detail and the dual
time. The stop reasons are:

- `policy_floor` — net profit is zero or below after gas and swap cost (the zero line; the floor above zero is removed);
- `trade_cap` — worst-case repayment would exceed `maxDebtToCoverUsd`;
- `gas_cap` — worst-case gas would exceed `maxGasUsd`;
- `daily_gas_cap` — worst-case gas would exceed the day's remaining gas budget;
- `daily_repay_cap` — repayment would exceed the day's remaining repay budget;
- `reserve` — the operator balance cannot cover the gas cost plus
  `MIN_SIGNER_ETH`;
- `two_reverts` — two reverts in a row on the same route retire it; no third
  send is made (one revert waits `REPLAY_BACKOFF_MS`);
- `quote_failed` — a fresh quote or fresh read failed;
- `stale_quote` — the same quote id is reused or a read time is older than the
  previous loop's;
- `chain_changed`, `venue_changed`, `route_changed`, `size_changed` — the fresh
  quote is not the exact trade that won;
- `attempt_limit` — the hard cap of 25 attempts on the route is spent;
- `attempt_failed` — the send or confirmed attempt reported failure, or a
  success reported zero or negative net USD;
- `policy_gate` — any other `evaluate()` gate refused the fresh quote.

Mainnet (chain 1) is first. Base (8453) and Arbitrum (42161) follow only when
mainnet is not eligible. `REPLAY_CHAIN_PRIORITY` and `chooseReplayChain()` in
`src/replay.ts` hold this order, and `ReplayBook.active()` sorts active routes
by that chain order and then by win time. Each replay attempt goes through the
normal send path and writes its own attempt record.

## Dual time: UTC and California local time

Every log line and every attempt record reports the same instant twice: the UTC
ISO time and the local time in `America/Los_Angeles`, for example
`2026-12-18T04:03:00.000Z` and `2026-12-17 08:03 PM PST`. `src/clock.ts` holds
`losAngelesTime()` and `dualTime()`. The logger prints
`[UTC ISO | California time] LEVEL message`. An attempt record carries
`quoteTime` and `quoteTimeLosAngeles`, plus `recordedAt` and
`recordedAtLosAngeles`. A replay start audit line carries `quoteTime`,
`quoteTimeLosAngeles`, `atUtc` and `atLosAngeles`; a `replay-stop` line carries
`atUtc` and `atLosAngeles`. No timestamp is reported in one zone alone.

## Persisted state

`state/policy-state.json` holds the UTC day, repaid amount, consecutive
failures, lost races, last send time and the halted flag. The daily budget is
charged only once a transaction is broadcast, never on a simulation-time
failure, so losing races cannot drain the day. A new UTC day resets only
`repaidUsdToday`.

A halted state survives restarts on purpose. To resume, fix the cause, then
delete `state/policy-state.json` — that is a deliberate human act.

## Audit trail

`logs/audit.jsonl` is append-only, one JSON object per line. The events the
keeper writes are `start`, `candidate`, `skip` (with the rule that rejected it),
`send`, `sent`, `executed`, `payout`, `stale-bid`, `failure`, `halted`,
`kill-switch`, `stop`, `attempt`, `attempt-audit`, `attempt_write_failed`,
`watch_check_failed`, `replay` and `replay-stop`. Each `start` records the
policy digest, so any line can be tied to the exact policy in force.

`candidate` and `skip` lines are rate-limited per position, decision and rule
(`DECISION_LOG_REPEAT_MS`, default 5 minutes). The hot tick re-reads a
liquidatable position twice a second; without this one position wrote ~172,800
lines a day. A change of rule, a change of position, or a position going healthy
and unhealthy again is logged immediately. `logs/audit.jsonl` carries the same
rate limit, so the trail stays readable.

If the audit file cannot be written, the keeper fails. An unauditable execution
is not allowed.

## Kill switch

Create a file named `STOP` in the project root (or `KILL_SWITCH_FILE`) and the
keeper halts before its next pass. Remove it to resume. `npm run policy:check`
shows whether it is engaged.

## Automation

| Command | What it does |
|---|---|
| `npm run verify` | the whole gate: types for `src`, `scripts` and `tests`, the contract build, unit tests, forge tests, then every check in the verify chain in `package.json` |
| `npm run brain:verify` | Cloud Brain typecheck, tests and mutation check (`npm run brain:typecheck` + `npm run brain:test` + `npm run brain:mutation`); see [RUNBOOK.md](RUNBOOK.md#cloud-brain-checks) |
| `npm run brain:preflight` | Cloud Brain read-only check: Supabase `public.brain_memory` exists and every missing secret name is listed by name only; see [cloud-brain/DEPLOY.md](../cloud-brain/DEPLOY.md) |
| `npm run brain:deploy` | Cloud Brain deploy check followed by the Worker deploy and `/api/status` check; refuses loudly on a missing name, a missing watch source or a malformed `CLOUDFLARE_TOKEN` (guard `cloudflare-api-token-shape`) |
| `npm test` | unit tests only (`tests/`) |
| `npm run test:red` | runs a deliberately failing test and requires a failure |
| `npm run test:mutation` | breaks each invariant on purpose and requires its test to fail |
| `npm run test:empty` | fails on any zero-byte file |
| `npm run preflight` | deployment readiness: policy, artifact, chain, signer, wiring. Never signs |
| `npm run policy:check` | prints the effective policy, state and kill switch |
| `npm run deploy:gate` | one deploy process gate: five agents for verify exit 0, real-state proof, live completed_stages row verified in Supabase, rollback line and deploy wiring; read-only on chain, reads no deploy key |
| `npm run debt-loop` | six-link debt loop check over one confirmed liquidation receipt; prints value, source, UTC and PT per link, alerts on any break and exits 1; read-only |
| `npm run deploy:contract` | mainnet preflight; adds `-- --confirm` to send (runs the deploy gate first) |
| `npm run once` | one mainnet sweep in dry-run |

`.github/workflows/verify.yml` runs `npm run verify` on every push.

## Deploying the flash liquidator

### One command before deploying

```bash
npm run env:init    # once: creates .env and the mode-600 user secrets file; writes no secret
npm run ready       # config keys -> optional keys (RPC, alerts, explorer) -> preflight
```

`npm run ready` is the gate: it exits `0` only when `check:config`, `keys:check`
and `preflight` all pass. It never signs or sends, so it is safe to run before
every attempt. If it fails on funding, the line now says which case it is rather
than only how much is missing — see "What the floor buys" above.

### Steps

0. `npm run preflight` — every line must pass. It checks the policy loads, the
   payout event is in the artifact, the RPC is chain 8453, the signer exists and
   is funded, and the keeper is still in dry run. It never signs.
   Rollback: none needed; this step is read-only and changes nothing.
1. `npm run compile:contract`
   Rollback: delete `contracts/build` and re-run `npm run compile:contract`; no chain state changes.
2. `npm run deploy:contract` — prints deployer, balance, gas estimate and cost,
   and refuses if the balance is below 2× the estimate.
   Rollback: none needed; this preflight reads and estimates and sends nothing.
3. `npm run deploy:gate` — starts five agents and requires all five passes: `npm run verify` exits 0, a fresh real-state proof, a fresh `public.completed_stages` row that exists in Supabase and is no more than 30 minutes old, an exact rollback line in `docs/ROLLBACK.md`, and one deploy process wiring. Write the completed stage row JSON to `state/deploy-gate-stage.json` (SQL: `SELECT row_to_json(s) FROM public.completed_stages s WHERE id = <id>;`) or set `DEPLOY_GATE_STAGE_JSON` first; the gate verifies the row id with a read-only Supabase GET using `SUPABASE_URL` and a Supabase key. It reads no deploy key and sends nothing; any missing file, bad JSON, unknown row id, stale proof or failed read exits non-zero with the exact next step.
   Rollback: none needed; this gate is read-only and changes nothing.
4. `npm run deploy:contract -- --confirm` — runs the same deploy gate first, deploys, then verifies that code exists at the address and that `owner()` is the deployer.
   Rollback: pause with `setPaused(true)` from the owner wallet, then revoke the operator with `setOperator(0)`; see [MAINNET-DEPLOY.md](MAINNET-DEPLOY.md#rollback).
5. Put the printed `FLASH_LIQUIDATOR=` line in `.env`.
   Rollback: remove or restore the `FLASH_LIQUIDATOR=` line in `.env`; the deployed contract is unchanged.
6. `npm run once` — the dry run now simulates the full flash call.
   Rollback: keep `DRY_RUN=true` and restore the previous `FLASH_LIQUIDATOR=` line; no transaction was sent.
7. Set an alert channel, or a missed payout will be found only in the log.
   Rollback: unset the alert channel variables; the keeper keeps its dry-run default.
8. Only then start the live keeper with `keeper live`; it runs readiness and sets `DRY_RUN=false` only when the gate passes.
   Rollback: stop the keeper with `keeper stop`, then use the pause and revoke steps in [MAINNET-DEPLOY.md](MAINNET-DEPLOY.md#rollback).

The deploy script verifies `owner()`, `vault()`, `pool()` and `router()` after
mining, so a deployment wired to the wrong protocol is rejected instead of used.

The owner and the operator are constructor arguments, and only those two may call
`liquidate`. The deploy key is neither by default: it may be the keeper key on the
keeper host (it then holds the operator role) or a deploy-only key, and the owner
is a cold address whose key never reaches the host. The constructor refuses a zero
owner and refuses the two roles naming the same address.

## What verification does not prove

- Unit tests cover policy, path encoding and profit-floor maths. They do not
  execute the Solidity contract.
- The contract is audited by inspection only; it has not been through an
  external audit.
- The flash path is simulated, not observed settling on chain, until a
  deployment exists and a real liquidation is executed with it.
- The pre-signed path has never been broadcast on mainnet: its calldata, chain
  id, nonce, fees and signer are decoded and recovered in tests, but no node has
  accepted one of these raw transactions yet. The payload signs the configured
  `CHAIN_ID` (1 on mainnet, 8453 on Base), and a signing wallet built for another
  chain is refused before a signature is made.

## Power doctrine in the money rules

The 48 Laws of Power are adopted as lawful operating strategy in
[doctrine/POWER_48.md](doctrine/POWER_48.md). The boundary in that file — no
deception of counterparties, no breaking contracts, securities or tax law, no fake
claims to buyers or lenders, no harm to third parties — sits above every law and
every rule here. Where a law maps to an existing money rule, the mapping is fixed:

| Law | Money rule it binds | Where it is enforced |
| --- | --- | --- |
| 3, 16 | Strategy, keys and unexecuted trade intent stay private; alerts redact secrets | `src/prepared.ts`, `src/alerts.ts`, `docs/KEYS.md` |
| 5, 9, 46 | A payout counts only after the receipt and the owner balance confirm it; limits and gaps are stated honestly | `src/payout.ts`, `src/policy.ts`, `docs/SECURITY.md` |
| 15, 26, 42 | Custody is split so a hot key cannot redirect funds; a defect is closed at the root | `contracts/FlashLiquidator.sol`, `src/signer.ts`, `docs/INCIDENTS.md` |
| 23, 28, 29, 35, 47 | Concentrate on the measured edge, act inside policy, plan the exit, honour timing and stop at the cap | `policy.json`, `src/gas-bid.ts`, `src/policy.ts` |
| 31, 40 | Default-deny allowlists; the full flash fee, gas, slippage and tax cost are counted before a trade | `policy.json` (`allowedDebtAssets`, `allowedCollateralAssets`, `maxFlashFeeBps`), `src/policy.ts` |
| 18, 20, 48 | No single RPC, channel, venue or machine is load-bearing; live state is re-read before a claim | `src/chain.ts`, `src/multichain.ts`, `src/holdings.ts` |
| 10, 19 | Counterparties are screened and address, chain and signer are verified before commitment | `src/sanctions.ts`, `src/signer.ts`, `scripts/deploy.ts` |

The `D-04` control in `controls.json` pins this doctrine to this repository;
`tests/power48.test.ts` fails if the doctrine file loses a law or this section stops
citing it, and `tests/command-deck.test.ts` fails if the dashboard loses a source or a
California read time.
