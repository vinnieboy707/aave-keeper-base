# Audit of the canonical contract at 537f581

This document audits `contracts/FlashLiquidator.sol` at commit `537f581`: the one
file `npm run compile:contract` builds and `scripts/deploy.ts` reads its artifact
from. The earlier audit
([SECURITY-AUDIT-INDEPENDENT.md](https://github.com/vinnieboy707/aave-keeper-base/blob/freebuff/f0d97a7bf7a5eb0781a35384/docs/SECURITY-AUDIT-INDEPENDENT.md))
describes the parallel design that now sits quarantined under
`incomplete-contract-pieces/audited-parallel-design/`. Its findings do not carry
over, and neither does its clean bill of health: this is a first read of a
different file.

The attacker model is stated, not assumed: the deployer's private key is unknown,
the operator key is stolen, and the attacker may call every external function and
deploy its own pool, router, vault and token doubles.

Five changes from this read were applied afterwards and are marked **closed**
below: the router allowance is zeroed after the swap (L-1), the exploit suite now
runs inside `npm run verify`, `scripts/deploy.ts` refuses to build a deployment
from one key, the operator's cut is written up as a decision with measured numbers
instead of a warning, and the constructor now takes `owner_` and `operator_` as
arguments (H-1) so the deployment can be signed on the keeper host by the hot key
without making that key the owner. No value moves on any of those paths; the
economics are unchanged. Nothing is deployed and no key has signed anything.

The contract as audited had `owner = msg.sender; operator = msg.sender`. Its
replacement is audited here on the same rules: the roles are set once in the
constructor, refuse a zero owner and refuse the two roles naming one address, and
nothing else about the contract changed.

## Scope and method

Read in full: `contracts/FlashLiquidator.sol` (360 lines), plus the three off-chain
files that judge it, `scripts/deploy.ts`, `src/keeper.ts` (the confirm path) and
`src/payout.ts`, and `src/prepared.ts` (what signs the payload).

The exploit suite lives at `tests-audit/FlashLiquidator.audit.t.sol`, outside
`contracts/` on purpose, and runs with:

```bash
FOUNDRY_TEST=tests-audit forge test
```

13 tests, all passing at this commit — run again against the constructor change,
including the callback-binding and pause tests, since a third party can now be the
payee. `scripts/test-contract.sh` runs them as a
second `forge test` after the product suite, so `npm run verify` now fails when one
of them fails; `scripts/contracts-check.mjs` still counts the directory separately
from the canonical contract, from `contracts/test/` and from the quarantine, and
foundry still builds only `contracts/`, so the suite is never part of the canonical
build or the deploy path. The doubles are attacker-shaped
on purpose: a permissionless Vault, a lender that caps instead of reverting
(Aave's behaviour), a router that keeps the difference, a router that pulls less
than it was approved for, and a router that ignores `amountOutMinimum`.

Not proven by any of it: real Balancer, Aave and SwapRouter02 behaviour (the fork
suite in `contracts/test/` speaks to that wiring and needs `FORK_RPC_URL`), gas
costs, and anything off-chain that is not in the four files above.

## The eight questions, answered

### 1. Flash-loan callback binding

**Sound, with one unbound edge.** Only `liquidate` sets `pending` (`L190`), and only
the owner or operator may call it (`L183`). The callback requires
`msg.sender == vault` (`L248`) and `keccak256(userData) == pending` (`L249`), then
zeroes `pending` (`L250`) before any external call, so a token or router that
re-enters finds nothing to replay.

A second initiation cannot interleave inside one transaction: `vault.flashLoan` is
synchronous within `liquidate`, `pending` is a single slot, and Balancer's
`flashLoan` is `nonReentrant`. `testAudit_PayloadIsOneShot` has the Vault call the
callback twice inside one genuine initiation and the second call is refused;
`testAudit_StrangerCannotDriveTheCallback` reaches the callback with no initiation
and gets `NotPending`; `testAudit_ReentryFromTheSwapIsRefused` shows the router
cannot pass the caller check.

The mismatched-asset/amount case is the edge: the callback ignores `tokens`
entirely and takes `owed` from `amounts[0] + feeAmounts[0]`, not from the payload
(`L258`). The hash binds *what to liquidate*, not *what was lent*. Unobservable
with the canonical Balancer Vault, which lends exactly what it was asked
(`L194`-`L198`), and a live gap the day that address means anything else. Finding
I-1.

### 2. Pause and revocation

**Sound for every path that can move value.** `paused` is checked at the front door
(`L184`) and again in the callback (`L252`), after the hash is consumed but before
any spend, so a pause mined between the loan request and the callback still
stops it: `testAudit_PausedIsCheckedInTheCallbackToo`. The only functions that
touch a token are `liquidate`/`receiveFlashLoan` (gated) and `rescueToken`
(`L231`, owner-only, *not* pause-gated — I-2). The owner can still sweep dust while
paused, which is deliberate but makes the sentence "the pause stops every path that
can move value" untrue as written.

Revocation is real: `setOperator(address(0))` leaves `liquidate` reachable only by
the owner, there is no other function the operator can reach, and the contract holds
no allowance between calls. `testAudit_RevokedOperatorCannotMoveValue` liquidates
with the hot key, revokes it, and the same key is refused.

### 3. Payout and accounting

**The balance is read for the payee the contract pays, and no path reports profit
nobody received.** The contract pays `owner`, the immutable address (`L141`,
`L280`). The keeper does not assume the signer is the payee: `payeeAddress()` reads
`owner()` from the contract, and the send is refused outright when that read fails
(`src/keeper.ts`). `paidToOwner` compares the wallet's delta across the send with
the event's `profit`.

Profit is transferred before it is logged (`L278`-`L282`), and a failed transfer
reverts the whole liquidation, so an event with a `profit` always means a transfer
in the same call. Two nuances: the contract's `balance` includes any dust of the
debt asset already sitting in it, so dust is counted, paid and reported as profit;
and a fee-on-transfer debt token would make the wallet delta smaller than the
reported profit, which reads as a shortfall.

The halt-after-three cannot fire on a good run. `payoutOutcome` marks only
`paidToOwner` and `profitAboveMin` as shortfalls — alert, never fault — so a run of
profitable trades cannot halt the keeper even if the wallet delta under-reads. The
one structural check that can fire on a *successful* liquidation is
`debtCovered > 0`, so three zero-cover receipts in a row would halt it: L-2.

### 4. Prices and slippage

**The floor is the oracle's opinion of the seized value, owner-scaled, and the
deadline is enforced on the swap as executed.** `_profitFloor` (`L285`-`L299`) is
`minProfitBps` of the seized collateral's Aave-oracle value, converted into debt
units with both tokens' decimals. It is not the Aave bonus and not a fixed number;
`scripts/deploy.ts` ships 500 bps.

Because the floor is denominated in the oracle's price it moves with the oracle: a
lower collateral price lowers the floor in debt terms, and only a zero price is
refused (`BadPrice`). It is a bps-of-seized rule, not a guarantee in absolute value
— but it is measured on-chain from a balance, so a dishonest route cannot lower it:
`testAudit_DishonestRouteIsCaughtByTheBalanceCheck` has a router ignore
`amountOutMinimum` and the contract still reverts `NotProfitable`.

The deadline is checked at the front door (`L187`), again immediately before the
swap (`L311`), and passed to `router.multicall(deadline, ...)` (`L324`), which is
the only place SwapRouter02 enforces one (`ExactInputParams` has no deadline).
`testAudit_DeadlineIsEnforcedAndPassedThrough` pins both the pass-through and the
expiry. The *value* is caller-supplied (`swapDeadline(nowMs)` = now + 120 s in
`src/prepared.ts`), so the policy is off-chain even though the enforcement is not.

The caller chooses `swapPath` and nothing else: the vault, pool and router are
immutable constructor arguments. That is the design, and it is also finding M-1 —
the route is where everything above the floor goes.

### 5. Approvals and stranded value

**Both approvals are cleared, and the router one is now cleared explicitly.**
`debtAsset → pool` is set for `debtToCover` and zeroed after the liquidation call
(`L266`, `L274`). `collateralAsset → router` is set for the seized amount and was
left live after the swap (L-1, closed): `_swapCollateral` now revokes it
immediately after `router.multicall`.

With the canonical SwapRouter02 the pull is exactly `amountIn`, so the allowance is
usually consumed by the token itself — which is why the zeroing needs a test with
teeth. `testRouterAllowanceIsZeroWhenTheRouteUnderPulls` (product suite) and
`testAudit_RouterAllowanceIsZeroedAfterTheSwap` run a route that pulls half of what
it was approved for, and both fail if the revoke is removed. Nothing could spend
the residual allowance but the router itself, and `rescueToken` needs no allowance,
so this was an invariant with a hole in it rather than a live theft.

Balances that can be left behind: collateral dust (an under-pulling route, or a
zero `seized`, where `_swapCollateral` returns early at `L306`), and anything sent
to the contract by mistake. The debt asset is never stranded because a shortfall
reverts the whole call. All of it is owner-recoverable and none of it is a
stranger's: `testAudit_StrangerCannotTakeStrandedTokens`.

### 6. Arithmetic and caps

**Rounding favours the operator by dust; the cap is applied after sizing and
reverts the trade; the policy caps are not on chain.**

`_profitFloor` truncates at each conversion (collateral value, then bps, then debt
units), so the floor can be a few units lower than intended — never higher, and
never in the owner's favour. `testAudit_FloorExceedsACheapLiquidationBonus` and the
hostile-route test pin the arithmetic boundaries.

Aave caps `debtToCover` instead of reverting, so the contract approves the request,
measures what was actually covered and seized, zeroes the approval, and sizes the
swap from `seized` — correct. But `owed` is the full loan: a heavily capped cover
shrinks the proceeds while the repayment stays the same, the floor check fails, and
the liquidation reverts. Gas only, never value.

A crafted `debtToCover` is not refused on chain — not for size, not for asset pair,
not for borrower, not for sanctions. `testAudit_NoOnChainCapOnDebtToCover` pushes a
1,000,000-token cover through the front door. Aave's close factor is the only bound.
Finding M-2.

### 7. Access control as it stands

Two roles: `owner` (immutable, `L141`) sets the operator, the pause, the floor and
the rescue, and receives every profit; `operator` (`L143`) can only call
`liquidate`. Both are constructor arguments (`L167`-`L186`), which is the change
that makes this section's answer different from the audited original: the key that
signs the deployment holds no role unless it is named as one.

A compromised operator key can start liquidations of any size on any borrower
(M-2) and can route the swap through a pool it controls, keeping everything above
the floor (M-1). At the shipped 500 bps floor and a 750 bps Aave bonus that is 2.125
of every 7.5 of bonus — 28% of the bonus, 2.1% of the debt covered, on every
liquidation, silently. It cannot change the recipient, the floor, the pause or the
operator slot, and cannot withdraw anything.

A compromised owner key is everything, including `rescueToken` on any token and
`setMinProfitBps(0)` (I-3).

The audited constructor set both roles to `msg.sender`, so deploying from the
keeper's hot laptop made that key the immutable profit recipient and the only admin,
forever, inside the same process that signs every liquidation — H-1. With the owner
and operator as arguments, the deploy key holds no role by default: on the keeper
host it is named as `operator_`, so it may liquidate and can never move a cent, and
the owner is a cold wallet whose key never reaches that host. What remains is the
mirror image: `owner` still has no setter, so losing the owner key is unrecoverable,
and the owner can call `setOperator` to name itself — a one-key arrangement is now a
decision the owner can still make, not one the deployer stumbles into.

### 8. What the deadline and payout ports introduced

The deadline commit (`bcb908e`) added a field to `Params`, so every pre-signed
payload and its hash changed; replaced a bare `exactInput` with
`multicall(deadline, [exactInput])`, which requires a router that has
`multicall(uint256, bytes[])` (SwapRouter02 does; SwapRouter v1 does not, and a v1
router would now revert); added a second check immediately before the swap; and
made a 120-second off-chain value the payload's whole life. An old payload signed
without a deadline can no longer be replayed, which is the point.

The payout commit (`6c64242`) made the keeper read `owner()` instead of assuming
the signer, added `paidToOwner` and `profitAboveMin`, split a shortfall from a
structural fault so a shortfall alerts without halting (L-3), and made a failed
owner read refuse the send rather than send blind. The halt-after-three can no
longer fire on profitable trades.

What it did not fix is what it looks like it fixed: verifying that the owner
received the floor cannot distinguish an honest route from one that keeps
everything above it, because both pay exactly the floor. The port made the payout
verifiable without making it sufficient (M-1).

## Findings

| ID | Severity | Finding | Pinned by |
| --- | --- | --- | --- |
| H-1 | High, **closed** | `owner = msg.sender` with no transfer made the deploy key the permanent owner; `owner_` and `operator_` are now constructor arguments, a zero owner and equal roles are refused, and the deploy reads both back | `testOwnerIsTheConstructorArgument`, `testZeroOwnerIsRefused`, `testOwnerCannotBeTheOperator`, `testDeployKeyHasNoAdminRightsWhenItIsNotTheOwner` |
| M-1 | Medium | A stolen operator keeps the whole bonus above the floor; nothing on chain or off chain can tell that from an honest route | `testAudit_HostileRouteKeepsEverythingAboveTheFloor` |
| M-2 | Medium | No on-chain cap on size, asset pair, borrower or sanctions: the policy is off-chain only | `testAudit_NoOnChainCapOnDebtToCover` |
| M-3 | Medium (liveness) | A floor at or above the bonus makes that reserve permanently unliquidatable | `testAudit_FloorExceedsACheapLiquidationBonus` |
| L-1 | Low, **closed** | The router allowance was never zeroed and survived a route that under-pulls; `_swapCollateral` now revokes it after the swap | `testRouterAllowanceIsZeroWhenTheRouteUnderPulls`, `testAudit_RouterAllowanceIsZeroedAfterTheSwap` |
| L-2 | Low | `debtCovered == 0` is classified as a structural fault, so three in a row halt the keeper | `src/payout.ts` read |
| L-3 | Low | A repeated shortfall now only alerts; there is no backstop after the first | `src/payout.ts` read |
| I-1 | Info | The callback binds the payload, not the loan: `tokens` is ignored and `owed` comes from the callback arguments | code read, `L242`-`L258` |
| I-2 | Info | `rescueToken` is not pause-gated (owner-only) | code read, `L231` |
| I-3 | Info | The owner can set the profit floor to zero | code read, `L222` |
| I-4 | Info | The deadline's value is off-chain policy; the contract only enforces it | `src/prepared.ts` read |

### H-1 — the deploy key was the permanent owner (closed)

The audited constructor set both roles to `msg.sender` and there is no
`transferOwnership`, so deploying on the keeper host — the only host there is —
made the hot key the profit recipient, the only admin and the only holder of
`rescueToken`, with no on-chain remedy. Requiring the deploy signer to be
`OWNER_ADDRESS` did not fix that: it only meant the owner key had to exist on the
host.

The constructor now takes `owner_` and `operator_`, refuses `owner_ == address(0)`
and `operator_ == owner_`, and `scripts/deploy.ts` passes `OWNER_ADDRESS` and
`OPERATOR_ADDRESS`, refuses keeper key material named as the owner, and then reads
both functions back and throws unless they are exactly what was asked for. Four
product tests pin the behaviour: the owner comes from the argument, a zero owner is
refused, one key in both roles is refused, and the deploy key can pause nothing,
rescue nothing, change no role and liquidate nothing. The deploy key on the keeper
host is the operator by design; it is never the owner.

What this does not buy: the owner key still has no recovery path, and the operator
slot is still the owner's to hand out — including back to itself.

### M-1 — the floor is not the bonus, and the difference is the operator's

`_execute` requires `owed + floor(seized)` and pays `balance - owed` to the owner.
The operator chooses `swapPath`, so it chooses how much of the collateral's value
comes back: exactly the floor is enough. `testAudit_HostileRouteKeepsEverythingAboveTheFloor`
shows the owner receiving exactly the floor and the route keeping the remaining
2.125 of a 7.5 bonus.

This is the finding to weigh, because it is silent. The keeper's own verification
compares the owner's delta with the event's profit and the policy floor; a
floor-level profit passes every check. There is no number anywhere in the repo that
would look wrong. The only bound on the operator's cut is `MIN_PROFIT_BPS`, which
is 500 — a tenth of the collateral value at best, and a fifth of a 750 bps bonus.

### M-2 — the policy is not on chain

`liquidate` takes the asset pair, the borrower and the size as given. The contract
checks roles, pause and deadline, and nothing else. A stolen operator can cover
1,000,000 tokens in one call if Aave's close factor allows it, on any borrower,
including one the sanctions screen would refuse. The profit still goes to the
owner, so this is a compliance and gas exposure rather than a theft — but the
sanctions rule the policy calls permanent has no on-chain anchor at all.

### M-3 — a small bonus is a dead reserve

With `minProfitBps = 500`, a reserve whose liquidation bonus is at or below ~5.26%
can never be liquidated by this contract: `required = debt + 5% of seized` exceeds
what the swap returns, so the call reverts every time. That is a liveness property,
not a loss, and it is invisible in the keeper's logs as anything other than a
failed simulation. It also means the parameter that bounds the operator's cut
(M-1) is the same parameter that decides which reserves are reachable at all.

## The operator's cut: the decision

The floor is the only on-chain bound on what a stolen operator keeps, and it is a
slice of *seized value* while the bonus is a slice of *debt*. Those are not the same
number, and the gap is the operator's pay. Setting the floor therefore trades one
risk against another, and the measured data says where the exchange rate is.

Measured on Base over 29.6 days (`PROFIT-AUDIT-REAL.md`: 4,413 liquidation events,
Aave's own reserve configuration for each bonus rate, Uniswap quotes for the swap
cost, 7 December 2026):

| Collateral bonus | Max profit (% of debt) | Floor 500 bps leaves | Measured all-in swap cost | Events | Reachable at 500 bps |
| --- | --- | --- | --- | --- | --- |
| 5.0% (WETH, USDC, USDbC, EURC) | 4.76% of seized | −25 bps | 76 bps | 2,579 (58.4%) | never |
| 6.0% (cbBTC, wstETH) | 5.66% of seized | +70 bps | 76 bps | 1,654 (37.5%) | not at measured cost |
| 7.5% (cbETH, weETH, ezETH, tBTC) | 6.98% of seized | +212 bps | 76 bps | 180 (4.1%) | yes, 136 bps net |
| 8.5–10% (LBTC, AAVE) | 7.83–9.09% of seized | +308/+450 bps | 76 bps | in the 180 | yes |

Two facts follow, and neither is obvious from the code.

The 5% class — 58.4% of everything that happens — can never clear a 5% floor. The
floor is already refusing most of the market, before any swap cost.

The operator's cut is not the same percentage on every reserve. At floor 500 bps:

| Bonus class | Operator keeps, per unit debt | Share of the bonus |
| --- | --- | --- |
| 6.0% | 0.70% | 11.7% |
| 7.5% | 2.125% | **28.3%** |
| 10.0% | 4.50% | 45.0% |

So the headline number is the 7.5% class, the one class that actually pays today:
28.3% of the bonus. Moving the floor moves that number, and the same move decides
which reserves the contract can touch at all:

| Floor | Operator keeps at 7.5% | Margin left after 76 bps of cost | 6.0% class | 5.0% class |
| --- | --- | --- | --- | --- |
| 500 bps (shipped) | 2.125% (28.3% of bonus) | 136 bps | −6 bps: not worth taking | impossible |
| 550 bps | 1.588% (21.2%) | 83 bps | impossible | impossible |
| **600 bps** | **1.050% (14.0%)** | **29 bps** | impossible | impossible |
| 650 bps | 0.513% (6.8%) | −25 bps: refused | impossible | impossible |
| 690 bps | 0.083% (1.1%) | −68 bps: refused | impossible | impossible |
| 700 bps | 0 (the floor exceeds the bonus) | contract cannot liquidate | impossible | impossible |

**Recommendation: 600 bps.** It halves the operator's cut on the only class that
pays today, from 28.3% of the bonus to 14.0%, and still leaves 29 bps of net margin
against the measured 76 bps swap cost — enough for the trade to clear, not enough
to survive a day when the route costs more than 105 bps.

What it gives up: the 6.0% class (1,654 events, 37.5%) becomes formally impossible
rather than merely unprofitable. At the measured cost that class was already losing
6 bps, so the forfeited attempts were mostly gas, not income; but that verdict rests
on one snapshot of swap cost and one day's basis, and a cheaper route or a wider
bonus brings those events back at 550 rather than 600.

What no threshold buys: 650 bps is the point where the cut is 6.8% and the trade is
already under water at measured cost, and 700 makes the contract unable to liquidate
anything at all. There is no floor that both closes the operator's cut and keeps the
business, because the bonus, the floor and the swap cost all come out of the same
margin. The complete answer is 600 bps **and** an operator key that is not a hot
key on a host you do not control — the floor bounds the damage, the key decides
whether there is damage.

The floor is owner state (`setMinProfitBps`), so this costs one transaction and no
redeploy. `scripts/deploy.ts` still ships 500; changing the shipped default is a
decision about revenue, not a fix, so it is left to the owner.

## What the 13 tests pin

| Test | Question | Result |
| --- | --- | --- |
| `testAudit_StrangerCannotDriveTheCallback` | 1 | refused, `NotPending` |
| `testAudit_PayloadIsOneShot` | 1 | a second callback inside one initiation is refused |
| `testAudit_ReentryFromTheSwapIsRefused` | 1 | the router fails the caller check |
| `testAudit_PausedIsCheckedInTheCallbackToo` | 2 | a paused contract refuses the callback |
| `testAudit_RevokedOperatorCannotMoveValue` | 2 | the hot key liquidates, is revoked, then cannot |
| `testAudit_ProfitIsPaidNotJustReported` | 3 | profit arrives and the contract keeps nothing |
| `testAudit_DeadlineIsEnforcedAndPassedThrough` | 4 | the router receives it and an expired payload is refused |
| `testAudit_DishonestRouteIsCaughtByTheBalanceCheck` | 4 | a route that ignores the minimum is caught |
| `testAudit_FloorExceedsACheapLiquidationBonus` | 4, 6 | a 5% bonus on a 5% floor is refused, atomically |
| `testAudit_HostileRouteKeepsEverythingAboveTheFloor` | 4, 7 | the owner gets exactly the floor, the route keeps the rest |
| `testAudit_StrangerCannotTakeStrandedTokens` | 5 | rescue is owner-only |
| `testAudit_RouterAllowanceIsZeroedAfterTheSwap` | 5 | the router allowance is revoked, even when the route under-pulls |
| `testAudit_NoOnChainCapOnDebtToCover` | 6 | a 1,000,000-token cover runs |

## Verdict

### The worst finding

A stolen operator key is paid on every liquidation, and nothing in this repository
can tell that it happened. The floor bounds the loss at roughly a fifth of the
bonus, the event reports the floor as profit, the keeper's verification agrees, and
the owner's balance grew — so the one signal that would matter is the one nobody
records: the difference between the bonus and the floor. M-1 is the finding; M-2 is
what makes it bigger, because the same stolen key chooses the size and the borrower
too.

### Is a single-owner-EOA deployment acceptable now

The deployment is no longer a single-owner EOA, and as a cold-owner-plus-hot-
operator deployment it is acceptable: the owner is a constructor argument, the key
that signs on the keeper host becomes the operator, and both facts are read back
after mining. What is still not acceptable is letting the deploy key *be* the owner
— the script refuses it, the constructor refuses the same key for both roles, and
the on-chain check in `RUNBOOK-OPS.md` section 0 is there because a script's own
assertion is not evidence.

### The shortest list before real money

1. Deploy from the keeper host with the keeper key, `OWNER_ADDRESS` set to the cold
   phone wallet, and prove on chain that `owner()` is that address, `operator()` is
   the keeper key, and the deploy key is not the owner. H-1 is closed in code; this
   is the check that it stayed closed.
2. Raise `MIN_PROFIT_BPS` until the operator has nothing worth stealing — or leave
   `operator` unset and keep liquidations owner-signed — because the floor is the
   only thing standing between M-1 and the whole bonus.
3. Put size, asset pair and borrower under an on-chain bound, or accept in writing
   that the permanent sanctions rule is enforced only off chain (M-2).
4. Decide the floor (see "The operator's cut" above): 600 bps halves the cut and
   keeps the only reachable class profitable, at the cost of the 6% class. Whatever
   is chosen, treat any change of vault or router address as a new audit (I-1).

Applied from this read: the router allowance is zeroed (L-1), the exploit suite is
part of `npm run verify`, `scripts/deploy.ts` refuses to build a deployment from one
key, and the constructor takes the owner and operator as arguments (H-1). Still open: the floor decision above (M-1), any on-chain bound on size,
pair, borrower or sanctions (M-2), the dead 5% class (M-3), and the two payout
classification rules (L-2, L-3).

Nothing was deployed and no key signed anything. `DRY_RUN` stays true.
