## One file holds the money rules

`policy.json` is the written policy. The code reads it, and every send must pass it. Values below come from `policy.json` read 2026-12-25 22:06 PST.

| Rule | Value | Plain meaning |
| --- | --- | --- |
| `maxDebtToCoverUsd` | 5,000,000 | Largest debt one attempt may cover, in USD |
| `maxDailyRepayUsd` | 25,000,000 | Daily total repaid, in USD |
| `maxDailyGasUsd` | 1,000 | Daily gas limit, in USD |
| `minProfitOverGasUsd` | 0 | Net after gas and swap cost must be above zero |
| `maxGasPriceGwei` | 50 | Gas price ceiling, in gwei |
| `maxPriorityFeeGwei` | 15 | Priority fee ceiling, in gwei |
| `maxHealthFactor` | 1.00 | Accounts above this health are not targets |
| `minHealthFactor` | 0.5 | Accounts below this health are not targets |
| `maxSlippageBps` | 100 | Slippage ceiling, in basis points |
| `minBonusBps` | 300 | Minimum liquidation bonus, in basis points |
| `maxGasUsd` | 300 | Gas cost ceiling for one attempt, in USD |
| `tipShareBps` | 2000 | Share of net profit offered as a tip |
| `maxTipShareBps` | 8000 | Hard ceiling on the tip share |
| `tipEscalationStepBps` | 2000 | Step when the tip is raised |
| `maxFlashFeeBps` | 10 | Flash loan fee ceiling |
| `requirePayoutVerification` | true | Check that the payout arrived |
| `blockSanctionedBorrowers` | true | Refuse listed borrowers |
| `maxConsecutiveFailures` | 3 | Failure count that trips a breaker |
| `cooldownMs` | 1000 | Wait after a failure |
| `requireFlashFunding` | true | A loan must fund the attempt |
| `requireOperatorSeparation` | true | Owner and operator stay different |
| `maxSliceWethUnits` | 4000 | Largest WETH slice |
| `maxSliceWeethUnits` | 2000 | Largest weETH slice |
| `maxSliceDefaultUnits` | 1000000 | Largest slice for other assets |
| `bundleAboveNetUsd` | 1000 | Use the pre-signed bundle path above this net |

## The profit floor

The contract floor target is 1 bps via `setMinProfitBps(1)`. The owner-only script is `CHAIN_ID=1 npm run set:min-profit-bps -- --confirm`; it checks the sender, chain and contract checksum and prints the plan first. No owner send was made in the m321 change. (Source: `AGENTS.md`, `docs/POLICY.md`, read 2026-12-25 22:06 PST.)

A normal route leaves the contract with no money. A remainder can sit after an under-pull or direct transfer; only the owner can rescue it with `rescueToken` or `rescueETH`. (Source: `README.md`, `docs/UNIVERSAL-CONTRACT.md`, `docs/RESCUE.md`, read 2026-12-25 22:06 PST.)

## Owner-call spend ceiling

`OWNER_GAS_CEILING_USD` defaults to `1.00` USD. An owner call whose estimated gas cost is above the ceiling is refused. A missing ETH price is refused too. (Source: `AGENTS.md`, `docs/POLICY.md`, read 2026-12-25 22:06 PST.)

## Where the rules are enforced

- `src/policy.ts` loads and checks the policy; `policy:check` tests it.
- `src/profit-floor.ts` is the one profit formula used by policy, sizing, fee bid, tip share, bundle, payout and replay.
- `src/caps.ts`, `src/ledger.ts` and `src/reconcile.ts` hold the double-entry ledger, caps at the signing boundary and reconciliation.
- The contract enforces the gas cap, loan cap, pause and `minProfitBps`.

(Source: `AGENTS.md`, `docs/MONEY-HANDLING-STANDARD.md`, read 2026-12-25 22:06 PST.)

## Do not edit rules in prose

Money limits change in `policy.json` plus a test, never in a message. The policy digest is printed by every gate. (Source: `AGENTS.md`, read 2026-12-25 22:06 PST.)
