# Aave V3 Reserves

A _reserve_ is an instance of a token within an Aave [liquidity
pool](./liquidity-pool). Each reserve is governed by a set of parameters that
manage risk and optimize liquidity. These parameters can vary across different
markets, even for the same underlying token, allowing Aave to adapt to various
network and pool conditions.

## Key Reserve Parameters

1. **Loan-to-Value (LTV)**: The maximum amount that can be borrowed relative to the collateral’s value. For example, a 75% LTV allows borrowing 75% of the collateral’s value. An asset with an LTV of 0% cannot be enabled as collateral.
2. **Liquidation Threshold**: The collateral ratio at which a position can be liquidated. When debt exceeds collateral value times this threshold (Health Factor below 1), liquidators can repay part of the debt.
3. **Borrowing Enabled**: Determines whether liquidity of a reserve can be borrowed.
4. **Caps**: Supply and Borrow caps limit the total amount of a token that can be supplied and borrowed from a reserve. These caps are crucial for maintaining liquidity and preventing overexposure during volatile market conditions.
5. **Interest Rate Model**: Interest rates in Aave adjust dynamically based on the utilization of the liquidity pool. As more liquidity is borrowed, interest rates rise to reflect the reduced availability of assets, so that enough liquidity remains for withdrawals and liquidations. The rates are controlled by parameters that set the base rate and slopes for utilization.

## Dynamic Parameters and Governance

The parameters for each reserve are not fixed; they vary between markets and can change over time as Aave Governance monitors market conditions and adjusts settings accordingly. For example, the same underlying token, such as WETH, might have different LTVs or interest rates in Ethereum versus Polygon markets. These adjustments are made to optimize liquidity and risk management for each market. Governance proposals allow the community to vote on changes, such as raising borrow caps or adjusting LTVs, enabling reserves to remain aligned with current market dynamics.
