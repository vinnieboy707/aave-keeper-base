## Health factor first

Aave gives each loan a health factor. At or below 1.00 the loan can be liquidated. The keeper reads health, debt and collateral, then ranks accounts. It only acts when the expected reward is above all costs. (Source: `README.md`, `docs/POLICY.md`, read 2026-12-25 22:06 PST.)

## The route in one transaction

1. **Find the account.** The keeper reads accounts and prices. A failed read is reported as `FAILED`, never as zero.
2. **Check the rules.** Policy caps, health range, gas ceiling, profit floor, sanctions and route liquidity all run before a send.
3. **Fund with a flash loan.** The contract supports provider ids 1 to 18 in `contracts/FlashLiquidator.sol`. A provider must be enabled in the chain config and pass `policy.json` `maxFlashFeeBps`.
4. **Liquidate.** Aave `liquidationCall` repays part of the borrower's debt on the debt asset and seizes collateral.
5. **Swap the collateral.** The universal route swaps the seized collateral back to the debt asset through V3 or V4 legs.
6. **Repay and pay out.** The flash loan is repaid in the same transaction. Profit goes only to the cold owner. The contract checks that the payout arrived.

(Source: `docs/UNIVERSAL-CONTRACT.md`, `docs/research/liquidation-lifecycle-2026-12-25.md`, `README.md`, read 2026-12-25 22:06 PST.)

## Three entry points

| Entry point | What it does | Source |
| --- | --- | --- |
| `liquidate(Params)` | Legacy entry kept for the live mainnet ABI. Balancer V2 funds it and SwapRouter02 swaps one allowed V3 path | `docs/UNIVERSAL-CONTRACT.md`, read 2026-12-25 22:06 PST |
| `liquidateRoute(LiquidationRoute)` | Universal liquidation: any enabled provider 1 to 18 funds it, Aave repays the borrower, and V3 or V4 legs swap the collateral | `docs/UNIVERSAL-CONTRACT.md`, read 2026-12-25 22:06 PST |
| `execute(Route)` | Funding-and-swap route for the same 18 providers | `docs/UNIVERSAL-CONTRACT.md`, read 2026-12-25 22:06 PST |

All three are non-reentrant, keeper-only, refuse while paused, check the deadline, the gas cap and the per-asset loan cap, and pay profit only to the cold owner. (Source: `docs/UNIVERSAL-CONTRACT.md`, read 2026-12-25 22:06 PST.)

## What can stop a liquidation

- Policy refuses it and records the rule name.
- Gas is above the ceiling or the operator balance is below amount plus gas.
- A required read failed.
- The contract is paused or a cap is hit.
- The flash provider is disabled or its fee is above the cap.
- A pool on the swap route has no liquidity; the live liquidity guard refuses the route before ranking, planning and send.

(Source: `docs/POLICY.md`, `docs/ERRORS.md`, `docs/research/lender-chain-coverage-matrix-2026-12-25.md`, read 2026-12-25 22:06 PST.)

## Profit floor

Net profit after gas and swap cost must be above zero. Zero or below is refused with rule `minProfitOverGasUsd`. The earlier flat one-cent floor is superseded. The contract also enforces `minProfitBps`, live 1 on mainnet (read 2026-12-25 11:54 PST at block 26,709,586). (Source: `AGENTS.md`, `docs/POLICY.md`, `src/profit-floor.ts`, read 2026-12-25 22:06 PST.)
