# Independent security audit — `FlashLiquidator`

**Auditor posture:** adversarial. The code was assumed wrong until a test proved it right.
**Date:** 2026-12-07
**Target commit:** working tree of this repository (`contracts/FlashLiquidator.sol`, 253 lines)
**Intended deployment:** Base mainnet (chain id 8453), Balancer V2 Vault
`0xBA12…B2C8`, Aave V3 Pool `0xA238…d1c5`, Uniswap V3 SwapRouter02 `0x2626…e481`.

**Nothing was changed in production source, nothing was deployed, signed or funded, and
`DRY_RUN` was not touched.** The only files this audit adds are this document and the
exploit suite in `docs/security-audit/` (kept out of `contracts/test/` so the repository's
own `check:criticality` inventory stays green; see §8 for the two-command reproduction).

---

## 1. Verdict

**Do not deploy this with real money in its current form.** The contract's central
security claim — *"a stolen operator key can waste its own gas but cannot redirect a
cent"* (`contracts/FlashLiquidator.sol:58-66`, `README.md`, `docs/SECURITY.md:24-25`) — is
false. Two independent mechanisms break it, and one of them needs no key at all:

* `receiveFlashLoan` authenticates **the Vault** but never authenticates **the initiator**.
  Balancer's `flashLoan` is permissionless and forwards `userData` verbatim, so *anyone*
  can drive this contract: the owner's pause is bypassed, operator revocation is bypassed,
  and the caller chooses the swap path that the seized collateral is sold into.
* Even through the front door, `liquidate` accepts any `swapPath` and any `minProfit`, and
  the on-chain floor is `owed + minProfit` — the break-even plus whatever the caller
  chose. A stolen operator key signs `minProfit = 0` and a path into a Uniswap V3 pool it
  seeded, and keeps the whole liquidation bonus.

No principal is at risk: the Aave debt is repaid inside the transaction and Balancer's
balance check enforces repayment. What is at risk is (a) the entire profit of every
liquidation, (b) the emergency stop, and (c) any token stranded in the contract, which a
stranger can drain for 1 wei.

Reproduce everything with `forge test --match-path 'contracts/test/FlashLiquidator.audit.t.sol'`
after copying the suite in (§8). All seven exploit tests pass.

---

## 2. Scope and method

Read in full:

| Area | Files |
| --- | --- |
| Contract | `contracts/FlashLiquidator.sol` (all 253 lines), both existing suites |
| Signing path | `src/prepared.ts`, `src/execute.ts`, `src/signer.ts`, `src/gas-bid.ts`, `scripts/deploy.ts` |
| Sizing / policy | `src/policy.ts`, `src/policy.json`, `src/market.ts`, `src/liquidation-math.ts`, `src/flash.ts` |
| Payout | `src/payout.ts`, `src/keeper.ts` (send + confirm paths) |
| Pricing | `src/oracle-feed.ts` |

Executed:

* `forge test` — baseline: **11 passed, 0 failed, 2 skipped** (the two fork tests skip
  without `FORK_RPC_URL`).
* `forge test --match-path 'contracts/test/FlashLiquidator.audit.t.sol'` — **7 passed,
  0 failed**. Each test is an attempted exploit, not a confirmation.
* External facts checked from primary sources: Balancer V2 `FlashLoans.sol`
  (`flashLoan` is `external override nonReentrant whenNotPaused`; *"The `userData` field is
  ignored by the Vault, and forwarded as-is to recipient"*), Aave V3 `LiquidationLogic`
  (`debtToCover` is capped at `maxLiquidatableDebt`, never rejected), Aave V3 Pool docs
  (*"`debtToCover` can be set to `type(uint256).max` and the protocol will proceed with the
  highest possible liquidation allowed by the close factor"*), and the Base market's 15
  reserves.

Not executed, and therefore **not** claimed as verified:

* The live-Base fork suite (no `FORK_RPC_URL` on this host) — so no test against a real
  unhealthy position, real Vault and real router in one transaction.
* The TypeScript unit suite (project dependencies are not installed). Finding **H-3** is a
  composition of an executed Foundry assertion and cited source lines, not a run of the
  keeper; it is labelled as such.
* Any deployment, signature or funding. None occurred.

Threat model used: the operator key is hot and is assumed stealable; any address on Base
can send transactions; the owner key is cold but is a single key on a single host until
proven otherwise; Balancer, Aave and the Uniswap router/factory behave as deployed.

---

## 3. Findings at a glance

| ID | Severity | Finding | Location |
| --- | --- | --- | --- |
| **H-1** | **High** | Callback authenticates the Vault but not the initiator: anyone can drive the contract, bypassing the pause and operator revocation and choosing the swap path | `FlashLiquidator.sol:169-215` (guard at `:175`) |
| **H-2** | **High** | Swap path and profit floor are caller-supplied with no on-chain price reference, so the operator can sell the seizure into a pool it owns and keep the bonus | `FlashLiquidator.sol:190-199` |
| **H-3** | **High** | Payout verification reads the **operator's** balance while the contract pays the **owner**, so every liquidation under the required role separation is reported as an unverified payout and halts the keeper | `src/keeper.ts:292-300, 451-460` vs `FlashLiquidator.sol:209` |
| **M-1** | Medium | Stranded tokens are not protected by `rescueToken`: any collateral held by the contract can be sold to an attacker's pool for as little as 1 wei | `FlashLiquidator.sol:188-200` |
| **M-2** | Medium | No deadline and no oracle-anchored slippage bound on the swap; the sandwich budget is the bonus itself | `FlashLiquidator.sol:191-199` |
| **M-3** | Medium | The swap path is not validated against the seized/owed assets: the router pulls the path's *first* token, not necessarily the collateral | `FlashLiquidator.sol:190-198` |
| **M-4** | Medium | Residual Aave allowance after a capped liquidation is never cleared | `FlashLiquidator.sol:181` |
| **L-1** | Low | Whole-balance swap makes `collateralSeized` in the event overstate what Aave delivered | `FlashLiquidator.sol:188` |
| **L-2** | Low | Single immutable owner with no timelock/multisig enforcement; `rescueToken` can move any token; no transfer/renounce path | `FlashLiquidator.sol:128, 159-166` |
| **L-3** | Low | No policy is enforced on-chain: any user, any asset pair, any `debtToCover`, any `minProfit` | `FlashLiquidator.sol:133-141` |
| **L-4** | Low | `covered`/`profit` measurement is wrong for a self-collateral pair and includes pre-existing dust | `FlashLiquidator.sol:208, 236-239` |
| **L-5** | Low | `minProfitUnits` rounds the on-chain floor down relative to the intended USD floor | `src/prepared.ts:72-76` |
| **I-1** | Info | Base Aave assets are standard ERC-20s; no FoT/rebasing in the live set; no-return-data tokens are handled correctly | `FlashLiquidator.sol:242-252` |
| **I-2** | Info | No reentrancy guard, but no storage state is written in the callback; Balancer and Aave guards hold | `FlashLiquidator.sol:169-215` |
| **I-3** | Info | `Liquidated` cannot distinguish a keeper call from a hijacked call; no event for the swap | `FlashLiquidator.sol:86-94, 211` |
| **I-4** | Info | Direct mode grants the hot wallet's infinite allowance to the Aave Pool | `src/execute.ts:163` |

---

## 3.1 Resolution status

Five commits, one per numbered item, each proved by a test that failed before the change and
passed after it. Nothing in this table was deployed, signed or funded; `DRY_RUN` stays true.
The exploit tests were not weakened: where a fix made an exploit impossible, the test now
asserts the *refusal* (same fixture, same attacker, same call), and the original attack
still exists as a comment explaining what it used to prove.

| ID | Status | Fix | Proving test |
| --- | --- | --- | --- |
| **H-1** | **Closed** (`e1d987f`) | `liquidate` sets a one-shot `keccak256(abi.encode(p))` plus expected asset/amount; the callback requires the Vault caller, exactly one matching loan, the same hash, not paused, and clears the pending state before any external call. A second callback in the same transaction is refused. | `testAUDIT_HijackedLoanIsRejected`, `testAUDIT_PausedContractCannotBeDrivenThroughTheVault`, `testAUDIT_RevokedOperatorCannotDriveTheContractThroughTheVault`, `testFIX1_SecondCallbackInTheSameTransactionIsRejected`, `testFIX1_TamperedLoanIsRejected`, `testFIX1_CallbackRefusesWhilePaused` |
| **H-2** | **Closed** (`62b7780`) | `minOut` is `max(loan + fee + minProfit, oracle value − maxSlippageBps)`, where the oracle is Aave's (`getAssetPrice`, 8-decimal sources) and `maxSlippageBps` is fixed in the constructor at deploy, capped at 2000. The path must start at the collateral and end at the debt asset, `minProfit > 0`, and a zero/implausible oracle price is refused. The pool is no longer the caller's choice: the floor is not. | `testAUDIT_StolenOperatorCannotDumpIntoItsOwnPool`, `testAUDIT_MinProfitFloorIsBackedByTheOracleFloor`, `testFIX2_OracleFloorIsTheBindingBound`, `testFIX2_ZeroProfitFloorIsRejected`, `testFIX2_ZeroOraclePriceIsRefused` |
| **H-3** | **Closed** (`db0afb0`) | The keeper reads `owner()` from the contract once and uses it on both sides of the send; if it cannot be read, it does not send. A shortfall alerts; only a structural anomaly trips the breaker. | `tests/payout-outcome.test.ts` (5 tests, incl. "three shortfalls in a row do not halt the keeper") |
| **M-1** | **Closed** (`69de310`) | The swap sells `after − before` around `liquidationCall`, so stranded tokens are neither sold nor counted; `rescueToken` (owner-only) remains the only way to move them. | `testAUDIT_StrandedCollateralCannotBeDrainedByAStranger`, `testFIX4_OnlyTheSeizureIsSold`, `testAUDIT_DustCollateralIsNotSwapped` |
| **M-2** | **Closed** (`78af432`, `62b7780`) | `Params.deadline` is bound into the initiation hash, checked in `liquidate` and again before the swap, and handed to `router.multicall(deadline, [exactInput])`; the keeper signs `now + 120s`. The slippage bound is a price (H-2), not break-even. | `testFIX5_ExpiredDeadlineIsRefused`, `testFIX5_DeadlineIsHandedToTheRouter` |
| **M-3** | **Closed** (`62b7780`) | `_checkPath` accepts only a 43- or 66-byte path whose first token is the collateral and whose last is the debt asset. | `testFIX2_PathEndpointsAreEnforced` |
| **M-4** | **Closed** (`69de310`) | `_approve(debt, pool, 0)` after the pull, whatever Aave took; the router allowance is zeroed after the swap too. | `testAUDIT_PoolAllowanceIsClearedAfterCappedLiquidation`, `testFIX4_NoAllowanceOutlivesTheLiquidation` |
| **L-1** | **Closed** (`69de310`) | `collateralSeized` in the event is the measured delta. | `testAUDIT_DustCollateralIsNotSwapped` |
| **L-2** | **Open** | Item 6: the owner key is still a single immutable EOA with no timelock. See §9. | — |
| **L-3** | **Partially closed** (`62b7780`) | On-chain, the caller can no longer invent the economics: the floor comes from the oracle, the path endpoints are fixed, and `minProfit > 0`. What is still missing is an on-chain asset allowlist and a hard `debtToCover` ceiling, so a stolen operator key can still choose *which* position to attack (and pay gas to fail). | `testFIX2_*` (economics), §9 (allowlist) |
| **L-4** | **Mostly closed** (`69de310`) | Dust no longer enters `covered`/`profit` because both are measured as deltas. The self-collateral edge (collateral == debt) is still unmeasured and still unreachable through the policy's asset set. | `testFIX4_OnlyTheSeizureIsSold` |
| **L-5** | **Closed** (`62b7780`) | `minProfitUnits` rounds up by one base unit. | `tests/prepared.test.ts` ("rounds the floor up `+1`") |
| **I-1** | Accepted | No change: the live Base set has no fee-on-transfer or rebasing assets. | — |
| **I-2** | Accepted | No change: the pending state is cleared before external calls, and Balancer/Aave guards hold. Item 1 made the callback's own guard explicit. | `testFIX1_SecondCallbackInTheSameTransactionIsRejected` |
| **I-3** | Accepted | The event now reports the true seizure, but there is still no `Swapped` event. Deliberate: the transaction is atomic and the swap's output is visible in the balance. | — |
| **I-4** | Accepted | Direct mode still grants the hot wallet's approval to the Aave Pool. It is a documented mode, gated by `requireFlashFunding`, and the gas saving is the only reason it exists. | — |

---

## 4. Findings in detail

### H-1 — The flash-loan callback authenticates the Vault, not the initiator *(High)*

**Where:** `contracts/FlashLiquidator.sol:169-215`, guard on line `175`;
access control that it does not cover on lines `133-135`.

```solidity
function receiveFlashLoan(address[] calldata, uint256[] calldata amounts, ...) external {
    if (msg.sender != address(vault)) revert NotVault();   // 175 — the only guard
    Params memory p = abi.decode(userData, (Params));       // 177 — fully attacker-supplied
```

**Why the guard is not enough.** `IVault.flashLoan(recipient, tokens, amounts, userData)` is
public and unrestricted (`FlashLoans.sol`: `external override nonReentrant whenNotPaused`),
it accepts **any recipient**, and it forwards **`userData` verbatim** to that recipient. The
Vault's only post-condition is that it is repaid. So `msg.sender == vault` proves *a loan
exists*, not *this contract asked for it*.

The contract therefore has two entry points with different rules:

| Entry | Guard | Honours `paused` | Honours operator revocation |
| --- | --- | --- | --- |
| `liquidate` (`:133`) | `msg.sender == owner \|\| operator` | yes (`:135`) | yes |
| `receiveFlashLoan` (`:169`) via `Vault.flashLoan` | `msg.sender == vault` | **no** | **no** |

**Failure scenario.** A stranger calls
`vault.flashLoan(FlashLiquidator, [USDC], [250_000e6], abi.encode(params))` with any
`params` it likes. The Vault lends it the USDC, calls the contract, and the contract:
approves the Pool for `p.debtToCover`, liquidates `p.user`, sells the seizure down
`p.swapPath` with `amountOutMinimum = owed + p.minProfit`, repays the Vault and pays the
remainder to the owner. The stranger's cost is gas (and the capital that its own pool must
supply for the swap leg). Consequences:

1. **The pause is advisory.** After an incident, `setPaused(true)` stops the keeper but not
   the contract. This is the control `docs/SECURITY.md:41` and the runbook lean on.
2. **Revocation is advisory.** `setOperator(address(0))` removes a compromised key from
   `liquidate`; the compromised key (or anyone) still reaches the callback.
3. **The caller chooses where the collateral is sold** — the mechanism of **H-2**, now
   available to *anyone*, not just the operator.

**Money at risk.** Per event, the whole liquidation profit: at `policy.json`'s
`maxDebtToCoverUsd: 2500` and Base's 5% USDC/EURC liquidation bonus that is ≈ $125 gross
before gas. Nothing can be taken from the owner's wallet or the contract's repayment
obligation: `owed` is enforced by the Vault's balance check in the same transaction, so the
attacker cannot leave the loan unpaid — it can only take the margin.

**Proof (passing):**

* `testAUDIT_PausedContractStillLiquidatesThroughTheVault` — sets `paused = true`, shows
  `liquidate` reverts, then executes a full liquidation through `Vault.flashLoan` and asserts
  `pool.called() == true`.
* `testAUDIT_RevokedOperatorStillDrivesTheContractThroughTheVault` — the same for a revoked
  operator.
* `testAUDIT_StrangerLiquidatesIntoOwnPoolAndTakesTheWholeBonus` — an unprivileged contract
  with no role at all liquidates a borrower and takes the bonus (§H-2).

**Why it is not worse than High.** The Balancer Vault is `nonReentrant`, so a callback
cannot nest another loan and compound this into a drain of anything else; `owed` is always
repaid; and the contract holds no principal between transactions. If the owner ever leaves
tokens in the contract, this finding becomes direct theft — see **M-1**, which is exactly
that.

---

### H-2 — The operator can choose where the seizure is sold, so it can take the bonus *(High)*

**Where:** `contracts/FlashLiquidator.sol:190-199`.

```solidity
_approve(p.collateralAsset, address(router), seized);
router.exactInput(ExactInputParams({
    path: p.swapPath, recipient: address(this), amountIn: seized,
    amountOutMinimum: required      // = amounts[0] + feeAmounts[0] + p.minProfit
}));
```

Two independent degrees of freedom are supplied by the signer and checked by nothing:
`swapPath` (which pool, at what price) and `minProfit` (how much of the value the owner
insists on keeping). SwapRouter02 does not check that a pool is deep, fairly priced, or the
best route — it computes the canonical pool address from `(tokenA, tokenB, fee)` and swaps
against it. Creating such a pool and seeding it at an extreme price is permissionless.

**Failure scenario (operator key stolen, front door, no H-1 needed).** The thief waits for
an unhealthy position, or creates one, signs

```
debtToCover = 250_000e6   (USDC)
minProfit   = 0
swapPath    = collateral → USDC, fee tier of a pool the thief created and seeded 1:1000
```

The contract seizes, say, $2,625 of collateral, the router sells all of it into the thief's
pool for the $2,500 needed to repay the loan (the pool pays exactly `required`), the Vault is
made whole, the owner is paid **0**, and the thief's pool keeps $2,625 of collateral for
$2,500 of USDC. The thief's gain is the whole bonus; the owner's loss is the whole profit.
With `minProfit` set to a realistic floor the thief takes everything above the floor:
`testAUDIT_MinProfitFloorOnlyProtectsTheFloorNotTheBonus` shows the owner receiving exactly
the floor and the attacker's pool keeping the rest.

This is not a mis-configuration of the *route builder*: `src/flash.ts:swapPathFor` picks the
deepest canonical tier and is fine. The vulnerability is that the contract accepts a route
from its caller at all, with no independent price reference and no floor of its own.

**Money at risk.** Same as H-1: the entire expected profit per liquidation (≈ $125 at the
current cap), repeatable for every liquidation the contract can be made to run. It also
turns the contract into a public "sell my seizure at your price" endpoint, which is worse
than losing a race.

**Proof (passing):**
`testAUDIT_StrangerLiquidatesIntoOwnPoolAndTakesTheWholeBonus` (110 collateral bought for
100 debt; owner paid 0; asserts `router.lastAmountIn() == seized` and
`router.lastTokenIn() == collateral`), and
`testAUDIT_MinProfitFloorOnlyProtectsTheFloorNotTheBonus`.

**Note on severity.** There is no principal at risk, which is why this is High and not
Critical. But it invalidates the documented key-separation guarantee entirely: the operator
role is described as "can only liquidate", and liquidating *is* the value-transfer primitive
here.

---

### H-3 — Payout verification compares the wrong address, so the keeper halts under the required role split *(High)*

**Where:** `src/keeper.ts:292-300` (post-receipt read) and `src/keeper.ts:451-460`
(pre-send read) both read `balanceOf(wallet.account.address)`. The contract pays
`owner` (`contracts/FlashLiquidator.sol:209`), and `policy.requireOperatorSeparation` forces
`signer != owner` (`src/signer.ts:347-380`). So the two addresses are different by
configuration, and `src/payout.ts:140-145` computes `increase = after - before` from readings
taken on the operator, so `increase` is `0` for every successful liquidation.

**Failure scenario.** Live mode with the documented, required separation
(`requireOperatorSeparation: true`, owner cold, keeper = operator):

1. A liquidation succeeds. The owner is paid, the Vault is repaid, the transaction is
   final. The keeper is correct so far.
2. `verifyPayout` returns `{ ok: false, reason: 'paidToOwner: owner balance +0 vs profit …' }`.
   The audit line records a *successful* trade as a failed control. The alert fires
   ("payout could not be verified").
3. `policy.requirePayoutVerification` is `true`, so `recordFailure` runs; after
   `maxConsecutiveFailures: 3` the keeper sets `halted: true` and `evaluate()` refuses every
   later opportunity (`src/policy.ts:255-261`). **Three profitable liquidations stop the
   keeper permanently** until someone clears the state file.
4. With `requirePayoutVerification: false`, the failure is silent and the one control that
   proves "the profit reached the owner" never actually runs — a control that always passes
   or always fails is not a control.

The inverse error is also live: because `increase` is measured on an address that receives
unrelated inflows (gas top-ups, sweeps, other tokens), a genuine profit shortfall can be
masked by an unrelated deposit on the same address.

**Money at risk.** No funds move to an attacker. The risk is operational: the keeper halts
after three successes, and the repository's headline reconciliation guarantee
(`README.md`, `src/payout.ts:1-14`) is not in force in the only configuration the policy
permits.

**Proof.** On-chain half, executed: the existing `testOperatorLiquidatesAndProfitGoesToOwner`
asserts the operator's balance is unchanged (`debt.balanceOf(address(keeper)) == 0`) while
the owner gains the profit, and my `testAUDIT_*` runs reproduce the same routing. Off-chain
half, from source: `balanceOf(wallet.account.address)` on both sides with
`owner != operator`. I did not run the TypeScript keeper (dependencies not installed), so
this is a code-composition finding, not an executed one — but the arithmetic leaves no room.

---

### M-1 — Stranded tokens are stealable, not merely rescuable *(Medium)*

**Where:** `contracts/FlashLiquidator.sol:188-200` — `seized` is the **whole** collateral
balance (`balanceOf(this)`), and `amountOutMinimum` is anchored to the **loan**
(`owed + minProfit`), not to the collateral being sold.

**Failure scenario.** Any collateral sitting in the contract (the case `rescueToken` exists
for) can be sold for a rounding error: a stranger opens a **1 wei** loan through the Vault
with `p.debtToCover = 1`, the Aave call seizes 1 wei, `seized` becomes `dust + 1`, and
`required` is 1 wei. A pool paying 1 wei for the whole balance satisfies `amountOutMinimum`
exactly. After the call the balance check is `1 >= 1`, `profit = 0`, and the attacker's pool
holds the dust.

**Money at risk.** Every token balance in the contract, at 1 wei of cost. The header
comment's claim that `rescueToken` "exists only for dust sent by mistake" is wrong: the dust
is *first-come-first-served*, and the owner is not first.

**Proof (passing):** `testAUDIT_StrangerDrainsStrandedCollateralThroughThePublicCallback` —
50e18 of stranded collateral, a 1 wei loan, asserts the contract's collateral balance is 0
and the attacker's pool holds all of it for 1 wei.

---

### M-2 — No deadline, and the slippage bound is break-even rather than a price *(Medium)*

**Where:** `contracts/FlashLiquidator.sol:191-199`. `ISwapRouter02.ExactInputParams` has no
deadline field by design (`:33-38`); SwapRouter02 only enforces one when called through
`multicall(deadline, …)`, which this contract never uses. Nor is there a `deadline`
parameter anywhere in `Params`.

**Failure scenario.** `amountOutMinimum = owed + minProfit` measures the *trade*, not the
*market*. Everything between fair value and that floor is free money for anyone who can
influence the pool:

* A sandwich around the swap can move the price down to just above `minOut` and capture
  `fairOutput − minOut`, i.e. the bonus minus the floor, per liquidation.
* A transaction signed at T can be included at T+N with no expiry; only `minOut` and Aave's
  own liquidatability check stand between a stale payload and a bad fill (correctly, the
  economics still revert rather than lose money).

**Money at risk.** Up to the whole bonus minus `minProfit` (≈ $120 per event at current
limits). Bounded by the floor, so the loss is margin, not principal.

**Honest caveat.** Base is a single-sequencer chain and does not currently expose a public
mempool, so classic third-party sandwiching is materially harder than on Ethereum mainnet.
This is a *reduced*, not eliminated, exposure: the sequencer and any party with ordering
visibility inside a block can still do it, and the code gives them a budget equal to the
bonus.

**Fix direction (not applied):** add `deadline` to `Params`, call the router through
`multicall(deadline, [exactInput…])`, and derive `minOut` from an independent reference
(Aave oracle price for the collateral, minus a policy-capped slippage) rather than from
`owed`.

---

### M-3 — The path's endpoints are not validated against the seized and owed assets *(Medium)*

**Where:** `contracts/FlashLiquidator.sol:190-198`. The contract approves
`p.collateralAsset` for `seized`, but `SwapRouter02.exactInput` pulls the token encoded as
the **first hop of `p.swapPath`**, and pays whatever the path ends in. Neither endpoint is
checked against `p.collateralAsset` / `p.debtAsset`.

**Failure scenario.** A wrong or truncated path (operator bug, or a stale route cached by
`src/flash.ts` for 5 minutes) either reverts (gas loss) or pulls a *different* token the
contract happens to hold — the collateral approval then sits unused, and the swap sells the
wrong asset. Today the blast radius is small only because the contract holds nothing between
transactions; combined with **M-1** it is not small.

**Money at risk.** At most the contract's incidental balances; in normal operation, gas.

---

### M-4 — Residual allowance to the Aave Pool is never cleared *(Medium)*

**Where:** `contracts/FlashLiquidator.sol:181` approves `p.debtToCover`; Aave caps the pull
at `maxLiquidatableDebt` and returns successfully. Nothing resets the approval afterwards.

**Failure scenario.** A capped liquidation leaves `allowance == requested − covered`
standing forever (proved: 40e18 remains of a 100e18 approval when Aave caps at 60e18 —
`testAUDIT_PoolAllowanceLeftStandingAfterCappedLiquidation`). On Base today this is not
directly siphonable: the Aave Pool only pulls from `msg.sender`, never from an arbitrary
holder of an allowance. The concrete damage is:

* any future debt asset with USDT-style semantics (`approve` reverts on a non-zero →
  non-zero change) makes the **second** liquidation of that reserve revert forever — a
  permanent denial of service on that reserve;
* a standing allowance is exactly the precondition that turns any future Aave-side bug or
  new entry point into a drain of whatever the contract holds;
* it contradicts the contract's own fund-handling claim.

**Money at risk.** None today on the live Base reserve set; a hard DoS if such a reserve is
added.

---

### L-1 — The event overstates `collateralSeized` when dust exists *(Low)*

`seized` is `balanceOf(this)` (`:188`), so any pre-existing collateral is counted as seized
and reported. Proved by `testAUDIT_DustCollateralIsSwappedAndCountedAsSeized`: Aave delivers
110, the router is handed 115, and the event says 115. The operator's reconciliation
(`src/payout.ts`) therefore cannot be trusted to describe what Aave actually paid.

### L-2 — Ownership is immutable, un-timelocked and single-key *(Low)*

`owner` is set to `msg.sender` in the constructor (`:128`) and has no transfer, no
renounce, and no pending-owner handshake. Consequences: a lost owner key permanently freezes
`setOperator` and `rescueToken` and leaves the current operator unrevokable; a stolen owner
key can `rescueToken` *any* token to *any* address (`:159-166`) with no delay, and
`scripts/deploy.ts` accepts any key as the owner (it only checks it against
`OWNER_ADDRESS` when that variable is set, never that it is a multisig). That is a
deliberate centralization, but it should be stated as "the owner is trusted absolutely and
instantly", not as "profit goes to a cold key".

### L-3 — No policy is enforced on-chain *(Low)*

`liquidate` accepts any `user`, any asset pair, any `debtToCover` and any `minProfit`
(`:133-141`). Every money rule — USD cap, bonus floor, asset allowlist, sanctions — lives in
`src/policy.ts`, in a process holding the hot key. The contract is a general-purpose
liquidation proxy. Combined with **H-2** this is what makes a stolen key worth stealing;
combined with **H-1** the only on-chain brake, `paused`, is not reliable.

### L-4 — `covered`/`profit` measurement edge cases *(Low)*

`covered` is `balanceBefore − balanceAfter` on the debt asset (`:236-239`); if
`collateralAsset == debtAsset`, the received collateral cancels part of the repayment and
`covered` is under-reported, which `src/payout.ts:111-116` would then compare against the
request. `profit` (`:208`) includes any pre-existing debt-asset dust, so it over-attributes
earnings. No Base reserve is self-collateralized, so both are unreachable today.

### L-5 — The on-chain floor is rounded down *(Low)*

`src/prepared.ts:72-76`: `bps = ceil(minNetProfitUsd / debtToCoverUsd * 10_000)` then
`minProfit = floor(debtToCover * bps / 10_000)`. The double rounding can place the signed
floor up to 1 base unit below the intended USD floor, and returns `0` when
`debtToCoverUsd <= 0`. Given that this number *is* the entire economic guarantee on-chain
(H-2), it should round up and be floored at a non-zero value when the policy minimum is
non-zero.

### I-1 — Token edge cases *(Informational — sound for the live set)*

The Base market carries 15 reserves (cbBTC, USDC, WETH, cbETH, weETH, wrsETH, wstETH, EURC,
GHO, LBTC, AAVE, USDbC, tBTC, syrupUSDC, ezETH); five are borrowable. Checked against the
contract:

* **Fee-on-transfer** — none in the set. A FoT *debt* asset would make the Vault's repayment
  check fail (revert, no loss); a FoT *collateral* is handled correctly because `seized` is a
  `balanceOf` reading, not the nominal amount.
* **Rebasing** — none. cbETH/wstETH/weETH/wrsETH are non-rebasing wrappers; balance-delta
  measurement is therefore exact.
* **No bool return** — handled: `_approve`/`_transfer` accept empty return data and only
  reject an explicit `false` (`:242-252`). This is correct, and is the one place the code
  goes out of its way for non-standard tokens.
* **Blacklists** — USDC and EURC can freeze the *contract's* address. That reverts the whole
  liquidation (gas only, no loss) and bricks that reserve for this contract permanently;
  `rescueToken` cannot help if the token refuses to move. This is inherent to the asset, not
  a code defect, but it belongs in the runbook.
* **Allowance semantics** — see **M-4**.

### I-2 — Reentrancy *(Informational — sound as written)*

There is no `nonReentrant` and no reentrancy lock of any kind, and the audit did attempt to
break it:

* the callback writes **no contract storage** before, during or after its external calls;
  the only "state" it touches is token allowances, which are re-read from balances;
* a malicious collateral or debt token can reenter only as itself: `receiveFlashLoan`
  requires `msg.sender == vault` (the token is not the Vault), and `liquidate` requires the
  owner or operator (the token is neither);
* Balancer's `flashLoan` is `nonReentrant`, so a callback cannot open a nested loan — which
  is what keeps **H-1** from compounding into a nested drain;
* Aave's own accounting is updated inside `liquidationCall` before it hands over collateral,
  and the contract measures the result afterwards, so a reentrant read would see post-state.

**Verdict: no exploitable reentrancy path found.** Adding a guard would be defence in depth,
not a fix for a live bug. The one thing it would buy is safety against a future refactor
that introduces state — which, given **H-1** is the natural refactor (`pendingLoan` flag),
is worth doing at the same time.

### I-3 — Events and observability *(Informational)*

`Liquidated` carries every measured number (covered, seized, fee, profit) and is emitted
after the transfers — good. What an operator cannot reconstruct:

* **who initiated the call.** The event has no initiator field, and `liquidate`'s caller is
  not recorded. A hijacked liquidation (**H-1**) emits an event identical to a keeper
  liquidation, so the audit chain cannot tell theft of the bonus from a normal trade.
* **the swap.** No event for route, amount in/out or price — so a value-extracting path
  (**H-2**) is invisible except through the collateral/profit numbers.
* **a skipped swap.** `seized == 0` takes a different branch (`:189`) with no log.
* **the wiring.** No constructor event with `vault`, `pool`, `router`, `owner`; those are
  read back by `scripts/deploy.ts`, which is fine, but the chain has no record at deploy
  time.

`OperatorChanged`, `PausedChanged` and `Rescued` are correct and indexed.

### I-4 — Direct mode leaves an infinite allowance *(Informational)*

`src/execute.ts:163` approves `maxUint256` from the hot wallet to the Aave Pool. With
`policy.requireFlashFunding: true` live direct mode is refused, so this is unreachable in the
intended configuration; if the policy is relaxed, a stolen keeper wallet hands the Pool an
unlimited allowance on its own balance.

---

## 5. Coverage: the nine required checks, stated explicitly

| # | Check | Verdict |
| --- | --- | --- |
| 1 | **Callback integrity** — caller is the Vault; loan initiated by this contract in this tx; asset and amount are the expected ones; not triggerable out of context | **FAILS on three of four.** Caller *is* verified (`:175`, dedicated `NotVault`, proven by the existing `testCallbackRejectsNonVault`, and my tests confirm the error selector rather than an incidental revert). **Initiation is not verified at all** — no flag, no hash, no nonce (**H-1**). **Asset and amount are not verified**: `tokens[]` is discarded (`:170`) and `amounts[0]` is never compared to `p.debtToCover`; the only reason a mismatched asset cannot steal funds is that Balancer's own repayment check reverts. **Out-of-context trigger is trivially possible** — `vault.flashLoan` is permissionless. |
| 2 | **Reentrancy** across callback / `liquidationCall` / swap, cross-function and cross-contract, state-before-calls | **Sound as written.** No storage is written before any external call; the callback is reachable only as the Vault; `liquidate` only as owner/operator; the Vault is `nonReentrant`; Aave updates before transferring. See I-2 for the reasoning and for why a guard is still worth adding with the H-1 fix. |
| 3 | **Access control** — owner, operator, privileged functions; stolen operator; renounce/transfer; compromised owner | **Partly sound.** `setOperator`, `setPaused`, `rescueToken` are owner-only and the existing suite proves it (`testRoleChangesAreOwnerOnly`, `testRescueTokenIsOwnerOnly`), and revocation is immediate (`testOwnerCanRevokeOperator`). A stolen operator key **can do more than liquidate**: it chooses `swapPath` and `minProfit` and therefore takes the bonus (**H-2**). Ownership cannot be renounced (good) or transferred (a lost key freezes the roles — L-2). A compromised owner can drain any token via `rescueToken` with no delay (L-2). And the pause is not a real stop (**H-1**). |
| 4 | **Fund handling** — leftover approvals, whole-balance swap vs capped, dust, value left behind | **FAILS.** Residual Aave allowance is never cleared (**M-4**, proved). The swap is **whole-balance**, not capped at the seizure (**L-1**, proved), and `minOut` is anchored to the loan, so stranded collateral can be sold for 1 wei by anyone (**M-1**, proved). No debt asset or collateral is retained after a successful call in the happy path — that part is correct and covered by `testProfitRoutedToOwnerAndLoanRepaid`. |
| 5 | **Oracle and pricing** — trusted sources, manipulation, slippage bounds, deadlines | **Partly fails.** The only price source is the Aave oracle, i.e. the same numbers the protocol liquidates on — the right choice; a manipulated Aave price can at worst create a bad *opportunity*, and `minOut` still stops the trade from losing money. But the swap's bound is `owed + minProfit`, not a price, and there is **no deadline at all** (`ExactInputParams`, `:33-38`) — **M-2**. The DEX price is never read, so the route's fairness is unverified on-chain — **H-2**. Off-chain, `src/flash.ts` selects the deepest canonical tier, which is sound because a V3 pool address is derived from the factory (a fake pool cannot be substituted), but depth is not price. |
| 6 | **Arithmetic and limits** — rounding on bonus and cap, overflow, cap before or after sizing | **Sound.** Solidity 0.8.26 with no `unchecked` blocks: overflow/underflow revert. The cap is applied **after** sizing (`src/market.ts:268` sizes, `src/policy.ts:346` caps), which is the correct order — a cap applied before sizing would let the trade exceed it on a close-factor adjustment. Rounding is conservative in the right direction: `maxLiquidatableDebt` floors the repayable share and `sizeLiquidation` floors the seized estimate (`src/liquidation-math.ts`), so the keeper never asks for more than the protocol allows. The one exception is the on-chain profit floor, which rounds **down** (L-5). |
| 7 | **Token edge cases** on the assets actually used on Base | **Sound for the live set; see I-1.** No FoT or rebasing asset in the 15 reserves; no-return-data tokens handled; USDC/EURC blacklists are an inherent asset risk (revert, gas only); USDT-style allowance semantics are the future risk behind **M-4**. |
| 8 | **Griefing and MEV** — forced reverts, front-running, sandwiching | **Partly fails.** The liquidation race itself is normal and unfixable (a third party can always liquidate first; the keeper loses gas). What the code adds is a *budget* for a sandwich: the gap between fair value and `minOut` is the bonus (**M-2**). A stranger can also force a revert cheaply by moving the pool below `minOut` — gas only. The serious griefing path is **H-1**: an attacker can make the contract act at a moment the owner has paused it. |
| 9 | **Events and observability** | **Partly.** Every money number is emitted and measured in-transaction; the initiator, the route and a skipped swap are not (**I-3**), so the audit chain cannot distinguish a hijacked liquidation from a keeper one, nor detect a value-extracting route. |

---

## 6. Priority fix list (shortest path to deployable)

Applied, one commit per item, each with its red→green evidence in the commit message:

| Item | Commit |
| --- | --- |
| 1 — bind the callback to an initiation | `e1d987f` |
| 2 — oracle-derived economics, path endpoints, `minProfit > 0` | `62b7780` |
| 3 — `owner()` on both sides, shortfall alerts | `db0afb0` |
| 4 — delta swap, cleared allowances | `69de310` |
| 5 — deadline through `multicall` | `78af432` |
| 6 — multisig/timelock and asset allowlist | **not started — see §9** |

The list below is the original recommendation, kept as written:

1. **Bind the callback to an initiation (fixes H-1).** In `liquidate`, set a one-shot
   `bytes32 pending = keccak256(abi.encode(p))` (and `require(pending == 0)`); in
   `receiveFlashLoan`, `require(pending == keccak256(userData))`, delete it before the
   external calls, and also `require(!paused)`. That single change restores the pause, makes
   revocation real, and closes the "anyone chooses the route" path.
2. **Forbid caller-chosen economics (fixes H-2).** Compute `minOut` on-chain from an
   owner-set collateral/debt oracle ratio and a policy-capped slippage; stop accepting
   `minProfit`/`swapPath` as free parameters (store the route per asset pair, or require
   `swapPath` endpoints to equal the seized and owed assets). Ensure `minProfit >= 1` when
   the policy floor is non-zero.
3. **Fix the payout read (fixes H-3).** Read the contract's `owner()` (or `OWNER_ADDRESS`)
   on both sides of the send, and treat a shortfall as an alert rather than an immediate
   halt until the first clean run.
4. **Swap the delta, not the balance; clear approvals (fixes M-1, M-4, L-1).** Measure
   collateral before and after `liquidationCall`, sell only the delta, and approve `0` after
   each pull.
5. **Add a deadline and validate the path (fixes M-2, M-3).** `multicall(deadline, …)` with
   a `deadline` in `Params`, and `require` the encoded path starts at
   `collateralAsset` and ends at `debtAsset`.
6. **Then, and only then:** owner as a multisig with a timelocked `setOperator`/`rescueToken`
   (L-2), and an on-chain asset allowlist plus a hard `debtToCover` cap so the hot key cannot
   invent a trade the policy never saw (L-3).

---

## 7. Answers to the mandatory closing questions

*At the time of the audit:*

* **Worst finding, one line:** `receiveFlashLoan` proves the Vault called it and nothing
  else, so anyone can drive the contract — the pause and operator revocation are advisory,
  and the caller picks the pool the seized collateral is dumped into.
* **Would I deploy this with your real money today:** **No.** Not because principal is
  exposed — the loan is repaid or the transaction reverts — but because the profit of every
  liquidation can be taken by any stranger (H-1/H-2), the emergency stop does not stop
  (H-1), stranded tokens are first-come-first-served (M-1), and the keeper halts itself
  after three successes in the only configuration the policy allows (H-3).

### 7.1 After the fix pass

* **Worst remaining exposure, one line:** a single immutable owner key. Every high and
  medium finding above is closed, but the key that can pause, revoke and rescue is still one
  EOA with no timelock (§9).
* **Is principal at risk:** no. The loan is still repaid or the whole transaction reverts;
  the callback is now bound to an initiation, and the swap cannot be filled below an
  oracle-derived floor on a route that does not start at the seizure and end at the debt.
* **Is the profit safe from a stranger:** yes. Without a pending initiation there is nothing
  to hijack, and with one the callback is executing a call the operator just made; the
  attacker's only lever was the route and the floor, and both are no longer caller-chosen.
* **Is the keeper still able to stop itself:** no. Three *shortfalls* no longer halt it; only
  a structural anomaly (a receipt that does not describe the transaction) does.
* **Would I deploy this with your real money today:** still **no**, and the reason is no
  longer a code defect — see §9.

---

## 8. Reproducing the exploit suite

The suite lives at `contracts/test/FlashLiquidator.audit.t.sol` and is listed in
`criticality.json` (tier 3, pinned to `contracts/FlashLiquidator.sol`), so it runs with
`npm run test:contract` and is part of every gate from now on:

```bash
forge test --match-path 'contracts/test/FlashLiquidator.audit.t.sol' -vv
```

Result on this host after the fix pass (forge 1.10.1, solc 0.8.26, `foundry.toml` unchanged):

```
Ran 3 test suites: 30 tests passed, 0 failed, 2 skipped (32 total)
contracts/test/FlashLiquidator.audit.t.sol     19 passed
contracts/test/FlashLiquidator.t.sol           11 passed
contracts/test/FlashLiquidator.fork.t.sol       0 passed, 2 skipped (needs FORK_RPC_URL)
```

The suite began as 7 exploits against the audited baseline and is now 19 tests: the six
original attacks that a fix made impossible were **inverted rather than deleted** — same
fixture, same attacker, same call, now asserting the refusal — plus the `testFIX1…testFIX5`
tests written with each fix. The baseline contract suite is untouched at 11 passing tests,
and the unit suite is 272 passing tests including the 5 new payout-rule tests.

| Was | Now |
| --- | --- |
| `testAUDIT_PausedContractStillLiquidatesThroughTheVault` | `testAUDIT_PausedContractCannotBeDrivenThroughTheVault` |
| `testAUDIT_RevokedOperatorStillDrivesTheContractThroughTheVault` | `testAUDIT_RevokedOperatorCannotDriveTheContractThroughTheVault` |
| `testAUDIT_StrangerDrainsStrandedCollateralThroughThePublicCallback` | `testAUDIT_StrandedCollateralCannotBeDrainedByAStranger` |
| `testAUDIT_StrangerLiquidatesIntoOwnPoolAndTakesTheWholeBonus` | `testAUDIT_StolenOperatorCannotDumpIntoItsOwnPool` |
| `testAUDIT_MinProfitFloorOnlyProtectsTheFloorNotTheBonus` | `testAUDIT_MinProfitFloorIsBackedByTheOracleFloor` |
| `testAUDIT_PoolAllowanceLeftStandingAfterCappedLiquidation` | `testAUDIT_PoolAllowanceIsClearedAfterCappedLiquidation` |
| `testAUDIT_DustCollateralIsSwappedAndCountedAsSeized` | `testAUDIT_DustCollateralIsNotSwapped` | The mocks model protocol
behaviour that matters to the findings: the Vault is permissionless and forwards `userData`
verbatim, the Pool **caps** rather than reverts, and the router pulls the path's first token
and enforces `amountOutMinimum` (it does not verify price or depth — as on the real
SwapRouter02, where a path can name any canonical factory pool, including one an attacker
created and seeded).

---

## 9. What is still open, and what a single-operator contract cannot fix

Two items are deliberately left for a follow-up, and one class of risk cannot be fixed in
this contract at all.

### 9.1 Multisig and timelock for the owner (L-2) — outstanding

`owner` is immutable, is never renounced, and is the only address that can `setOperator`,
`setPaused` and `rescueToken`. Today that is one EOA. What that leaves open:

* A stolen owner key can pause the keeper permanently, hand the operator role to itself, and
  take every token the contract is holding at that moment (including tokens a third party
  sent by mistake). There is no timelock to observe and no second signature to stop it.
* A timelock does not prevent that theft; it makes it *visible* first, which is the only
  response window a contract like this can offer. A multisig raises the cost of the key
  being stolen in the first place.
* What it blocks: deploying with an owner key that is worth more than the profit stream. It
  is also the gate for any future upgrade path, because the contract has none.

### 9.2 On-chain asset allowlist and debt ceiling (L-3) — outstanding

`policy.json` is the real limit on which assets, how much debt and how many trades, and it
is enforced only off-chain. The chain now refuses caller-chosen economics (oracle floor,
path endpoints, `minProfit > 0`), so a stolen operator key cannot take profit — but it can
still pick targets, burn gas, and liquidate a borrower the operator should have refused.

* What it blocks: a second, on-chain line of defence that does not depend on the keeper
  process being honest. Until then the operator key is trusted to choose *who* and *what*,
  just not *how much it gets paid*.

### 9.3 What a single-operator, non-audited contract cannot protect against

The findings above are closed in code. The following are not findings and are not fixed by
any patch in this repository:

1. **The owner key.** It is the contract's only authority and it is a single key. Whoever
   holds it can pause, revoke, rescue and re-role. No code in this repository changes that;
   only a multisig plus a timelock, deployed and used, does.
2. **The operator key.** The loss is bounded — a stolen operator can start a real
   liquidation, but the swap clears an oracle floor on a validated route and the profit goes
   to the owner. It cannot drain, redirect, pause or upgrade. It can waste gas and pick
   targets.
3. **The oracle.** The floor is Aave's `getAssetPrice` for the collateral and debt assets.
   A stale, mis-registered or manipulated oracle price moves the floor with it; the 2000 bps
   ceiling bounds the gap between the *floor* and the trade, not the oracle's own error.
4. **The counterparties.** Aave governance and risk-parameter changes, a Balancer Vault
   upgrade, a SwapRouter02 replacement, and issuer blacklists (USDC, EURC) are outside the
   contract. So is sequencer downtime on Base, which can leave a signed payload unusable
   until its deadline expires — which is the behaviour asked for, not a bug.
5. **MEV.** Losing a race is a gas cost, not a loss, and the loop is designed for that. A
   validator can still order a competitor ahead of a real liquidation; the deadline bounds
   how long a stale payload can be exploited, and the floor bounds the price it can be
   filled at, but it cannot stop someone else winning the race.
6. **The off-chain keeper.** The hot key on disk, the signer process, the RPC endpoint and
   the `DRY_RUN` flag are all outside the contract. The audit chain (`audit:verify`,
   `audit:seal`) proves the log was not edited by the keeper; it cannot prove the keeper was
   not compromised while writing it.
7. **No formal audit.** This is one reviewer's manual pass, with a Foundry suite against
   mocks and an optional fork suite that needs an RPC. There is no formal verification, no
   independent second opinion, and no economic review of Base Aave's parameters. "No findings
   left open in this document" is not the same claim as "audited".

That is the honest boundary: the contract is now safe against a stranger and against a stolen
operator key, and it is not safe against its own owner key being stolen, nor is it audited.
