# Audit resolution — every open finding and who closes it

This page lists every finding that is still open in
[AUDIT-CANONICAL-537f581.md](AUDIT-CANONICAL-537f581.md) and
[AUDIT-FIVE-PROPERTIES.md](AUDIT-FIVE-PROPERTIES.md), with its status, the fix or
the owner needed, and the source line. Closed findings from those pages are not
listed here. [AUDIT-CLAIMS.md](AUDIT-CLAIMS.md) has none left open: its 78
findings are 73 resolved by doc, 4 by code and 1 by test.

## Canonical contract audit

Source: [AUDIT-CANONICAL-537f581.md](AUDIT-CANONICAL-537f581.md). H-1 and L-1
are marked closed there and are not listed here.

| ID | Source line | Status | Fix or owner needed |
| --- | --- | --- | --- |
| M-1 | `docs/AUDIT-CANONICAL-537f581.md:244` | Open | Owner decision. Raise `MIN_PROFIT_BPS` to 600 bps (or keep the operator role unset and sign liquidations with the owner). The floor is owner state; no redeploy is needed. |
| M-2 | `docs/AUDIT-CANONICAL-537f581.md:245` | Open | Contract change. Add an on-chain bound on size, asset pair, borrower or sanctions. Owner must approve and redeploy. Until then the policy is off-chain only. |
| M-3 | `docs/AUDIT-CANONICAL-537f581.md:246` | Open | Owner decision on the floor, tied to M-1. The chosen floor decides which reserve bonus classes can ever be liquidated. |
| L-2 | `docs/AUDIT-CANONICAL-537f581.md:248` | Open | Code fix in `src/payout.ts`: classify `debtCovered == 0` so three zero-cover receipts do not halt the keeper. Needs a test that pins the new class. |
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
| P-B | `docs/AUDIT-FIVE-PROPERTIES.md:42` | Open | Completed repayment is unproven. Add a fork pool the test seeds at a controlled price, or a mock lender that pays out and asserts repayment. |
| P-D | `docs/AUDIT-FIVE-PROPERTIES.md:14` | Open | The per-day cap is unproven and lives in `src/caps.ts` only. Owner decision: add a day view to the contract, or accept the keeper-only cap. |
| F2 | `docs/AUDIT-FIVE-PROPERTIES.md:70` | Open | Fixed in code, not deployed. Owner must deploy the contract with `maxLoan[asset]` and verify it on chain. The per-day cap remains P-D. |
| F3 | `docs/AUDIT-FIVE-PROPERTIES.md:72` | Open | Code fix: size against available liquidity, not the provider's token balance, and decode provider reverts in the keeper so a failed route is named. |
| F4 | `docs/AUDIT-FIVE-PROPERTIES.md:71` | Open | Read each of the four allowance-based contracts (Comet, Euler, Equalizer, DssFlash), or drop those four paths. Owner decides which. |
| F5 | `docs/AUDIT-FIVE-PROPERTIES.md:73` | Open (accepted) | Keep the oracle immutable and the floor as a minimum. A bad price can only ask for more profit, never less. Owner accepts the residual risk. |
| F6 | `docs/AUDIT-FIVE-PROPERTIES.md:74` | Open (accepted) | Intended: the floor rounds down by up to 1 wei. Recorded, not fixed. No action needed. |
| F7 | `docs/AUDIT-FIVE-PROPERTIES.md:75` | Open | Code fix: set the V2 fee from the pair's own parameters and make a mismatch fail a test. |
| V2-GAP | `docs/AUDIT-FIVE-PROPERTIES.md:87` | Open | The deployed v2 bytecode does not match this source. Redeploy this source and verify it on BaseScan. Owner must authorize the deploy. |

## The gate

`npm run check:docs` reads the findings tables in
`docs/AUDIT-CANONICAL-537f581.md` and `docs/AUDIT-FIVE-PROPERTIES.md`, collects
every finding marked closed, and fails if this page lists one of them in its
tables. `tests/doc-constants.test.ts` proves the check with fixtures and runs it
on this repository.
