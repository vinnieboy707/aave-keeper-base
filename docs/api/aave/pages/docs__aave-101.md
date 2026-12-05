# Aave 101

Aave is a _liquidity protocol_: a decentralized system of smart contracts for supplying and borrowing digital assets.

Built on a supply-and-borrow model, it enables users to supply liquidity and, in return, allows other participants to borrow against supplied collateral. The protocol is deployed across multiple blockchain networks, ensuring accessibility and interoperability across ecosystems.

> [!NOTE]
> [Aave V3](/aave-v3/overview) is the stable, widely used version of the
> protocol. [Aave V4](/aave-v4) is the next evolution of its architecture.

## Self-Custody

A defining characteristic of a decentralized liquidity protocol is its non-custodial design, which ensures users always retain control of their assets. All operations are handled by permissionless smart contracts that autonomously enforce the protocol’s rules.

- **User Control:** Direct interaction using a self-custodial wallet without intermediaries.
- **Transparency:** All rules, like collateral requirements and interest rates, are embedded in open-source smart contracts.
- **Trustless Execution:** Operations are executed automatically without relying on a central party.

## How Aave Works

### Collateral

In decentralized finance (DeFi), lending is secured by _collateral_, the digital assets a borrower locks in the protocol to secure a loan. Unlike traditional finance, which relies on credit scores, DeFi uses _over-collateralization_. This requires borrowers to supply assets of greater value than the amount they wish to borrow.

This model is essential for a trustless system. It protects suppliers' funds and maintains protocol solvency by ensuring there are always sufficient funds to cover the debt, even if the value of the collateral decreases.

### Lending and Borrowing

The Aave protocol functions as a two-sided market. Users can participate as suppliers, borrowers, or both.

| Role          | Action                                  | Outcome                                                |
| ------------- | --------------------------------------- | ------------------------------------------------------ |
| **Suppliers** | Supply assets to shared liquidity.      | Earn passive interest.                                 |
| **Borrowers** | Lock collateral to borrow other assets. | Access borrowing capacity against supplied collateral. |

### Interest Rates

Interest rates adjust based on how much liquidity is in use (utilization). Aave uses a utilization curve with a “kink” at a target level: below the target, borrow rates increase gradually; above it, they increase more sharply to protect liquidity. Supplier rates are funded by borrower interest and also rise as utilization increases.

### Liquidations

Liquidations keep the protocol solvent by correcting risky positions. When a position becomes unhealthy, a liquidator can repay a portion of the debt and receive collateral with a liquidation bonus. This reduces the user’s debt and improves the position’s health; if needed, additional liquidations can occur until the position is safe again.

## Decentralized Governance

The protocol is governed by AAVE token holders through a decentralized governance framework. This community-driven model allows participants to propose, vote on, and enact changes that shape the protocol’s evolution, such as adjusting risk parameters or introducing new assets and features. Governance ensures that the protocol remains adaptable and aligned with the needs of its users without centralized oversight.

## Ecosystem and Extensions

Beyond its core liquidity markets, Aave includes complementary features and extensions:

- [Token swaps](/aave-v4/tools/swaps) with AaveKit
- Native components like the [GHO stablecoin](ecosystem/gho)

Together, these components reflect the broader potential of DeFi to deliver open, transparent, and accessible financial infrastructure to anyone connected to a blockchain network.

---

## Next Steps

  <IconCard
    href="/aave-v4"
    icon="AaveV4Icon"
    title="Aave V4"
    description="The Hub and Spoke model"
  />
  <IconCard
    href="/aave-v3/overview"
    icon="AaveV3Icon"
    title="Aave V3"
    description="Pools, reserves and markets"
  />
