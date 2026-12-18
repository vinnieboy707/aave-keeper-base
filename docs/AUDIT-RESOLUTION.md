# Audit resolution — every open finding and who closes it

This page lists every finding that is still open in
[AUDIT-CANONICAL-537f581.md](AUDIT-CANONICAL-537f581.md) and
[AUDIT-FIVE-PROPERTIES.md](AUDIT-FIVE-PROPERTIES.md), with its status, the fix or
the owner needed, and the source line. Closed findings from those pages are not
listed here. P-B is closed by a test and is recorded under Closed findings.
[AUDIT-CLAIMS.md](AUDIT-CLAIMS.md) has none left open: its 78
findings are 73 resolved by doc, 4 by code and 1 by test.

## Canonical contract audit

Source: [AUDIT-CANONICAL-537f581.md](AUDIT-CANONICAL-537f581.md). H-1, L-1 and L-2
are marked closed there and are not listed here.

| ID | Source line | Status | Fix or owner needed |
| --- | --- | --- | --- |
| M-1 | `docs/AUDIT-CANONICAL-537f581.md:244` | Open | Owner decision. The live v4 floor is 10 bps (`spec/keeper.spec.json:54`, `src/config.ts:530`); the audit's 500 bps premise is stale. Raise `MIN_PROFIT_BPS` to 600 bps (or keep the operator role unset and sign liquidations with the owner). The floor is owner state; no redeploy is needed. |
| M-2 | `docs/AUDIT-CANONICAL-537f581.md:245` | Open | Contract change. Add an on-chain bound on size, asset pair, borrower or sanctions. Owner must approve and redeploy. Until then the policy is off-chain only. |
| M-3 | `docs/AUDIT-CANONICAL-537f581.md:246` | Open | Owner decision on the floor, tied to M-1. The live v4 floor is 10 bps (`spec/keeper.spec.json:54`, `src/config.ts:530`), so no reserve bonus class is dead today. A chosen floor at or above a bonus class still makes that class unliquidatable. |
| L-3 | `docs/AUDIT-CANONICAL-537f581.md:249` | Open | Code or policy fix: add a backstop after the first shortfall. Owner must decide the alert-only rule or a halt rule. |
| I-1 | `docs/AUDIT-CANONICAL-537f581.md:250` | Open (info) | Accept the canonical vault as fixed, and treat any change of vault or provider address as a new audit. Owner owns the address check. |
| I-2 | `docs/AUDIT-CANONICAL-537f581.md:251` | Open (info) | Owner decision: keep `rescueToken` available while paused (owner-only, deliberate), or pause-gate it. |
| I-3 | `docs/AUDIT-CANONICAL-537f581.md:252` | Open (info) | Owner risk: the owner can call `setMinProfitBps(0)`. Use a cold owner key and verify the floor on chain. |
| I-4 | `docs/AUDIT-CANONICAL-537f581.md:253` | Open (info) | Off-chain policy in `src/prepared.ts` sets the deadline value. Code owner must pin or enforce that value if it is to be a rule. |

## Five properties audit

Source: [AUDIT-FIVE-PROPERTIES.md](AUDIT-FIVE-PROPERTIES.md).

| ID | Source line | Status | Fix or owner needed |
| --- | --- | --- | --- |
| P-A | `docs/AUDIT-FIVE-PROPERTIES.md:11` | Open | Run the Solidity contract suites on a host with `forge`. Owner needs to provide that run or accept the gap. |
| P-D | `docs/AUDIT-FIVE-PROPERTIES.md:14` | Open | The per-day cap is unproven and lives in `src/caps.ts` only. Owner decision: add a day view to the contract, or accept the keeper-only cap. |
| F2 | `docs/AUDIT-FIVE-PROPERTIES.md:70` | Open | Fixed in code, not deployed. Owner must deploy the contract with `maxLoan[asset]` and verify it on chain. The per-day cap remains P-D. |
| F3 | `docs/AUDIT-FIVE-PROPERTIES.md:72` | Open | Code fix: size against available liquidity, not the provider's token balance, and decode provider reverts in the keeper so a failed route is named. |
| F4 | `docs/AUDIT-FIVE-PROPERTIES.md:71` | Open | Euler V2 is proved by transfer, not allowance (`docs/PROVIDER-AUDIT.md:48`). Read the three remaining allowance-based contracts (Comet, Equalizer, DssFlash), or drop those three paths. Owner decides which. |
| F5 | `docs/AUDIT-FIVE-PROPERTIES.md:73` | Open (accepted) | Keep the oracle immutable and the floor as a minimum. A bad price can only ask for more profit, never less. Owner accepts the residual risk. |
| F6 | `docs/AUDIT-FIVE-PROPERTIES.md:74` | Open (accepted) | Intended: the floor rounds down by up to 1 wei. Recorded, not fixed. No action needed. |
| F7 | `docs/AUDIT-FIVE-PROPERTIES.md:75` | Open | Code fix: set the V2 fee from the pair's own parameters and make a mismatch fail a test. |
| V2-GAP | `docs/AUDIT-FIVE-PROPERTIES.md:87` | Open | The deployed v2 bytecode does not match this source. Redeploy this source and verify it on BaseScan. Owner must authorize the deploy. |

## Closed findings

| ID | Source line | Closed by |
| --- | --- | --- |
| P-B | `docs/AUDIT-FIVE-PROPERTIES.md:42` | Closed by `contracts/test/CloseFactor.fork.t.sol` — `testForkCappedRepayRepaysPrincipalPlusFeeAndDoesNotRevert` takes a real Balancer flash loan, caps the Pool repay, and asserts the Vault is repaid in full. The test is skipped without `FORK_RPC_URL`. |
| L-2 | `docs/AUDIT-CANONICAL-537f581.md:248` | Closed by `src/payout.ts` and `tests/payout-outcome.test.ts`: `debtCovered` is in `SHORTFALL_CHECKS`, so a zero-cover receipt alerts without tripping the breaker; three in a row do not halt the keeper. |

## The gate

`npm run check:docs` reads the findings tables in
`docs/AUDIT-CANONICAL-537f581.md` and `docs/AUDIT-FIVE-PROPERTIES.md`, collects
every finding marked closed, and fails if this page lists one of them as open.
It also reads `## Closed findings` and fails if a closed finding is listed as
open. `tests/doc-constants.test.ts` proves both checks with fixtures and runs
them on this repository.
