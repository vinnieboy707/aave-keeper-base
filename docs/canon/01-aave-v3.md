# Aave V3 documentation canon

Fetched for task m332 on 2026-12-23 between 15:35:56 and 15:36:28 PST (America/Los_Angeles). Rendered substitute reads were made at 15:42:47 PST. Raw vendor HTML is not committed; the SHA-256 is of the raw response body. Every failed page is marked FAILED with its reason; see [not-fetched.md](not-fetched.md) and the consolidated [claims.md](claims.md).

## A01 — https://aave.com/docs/llms.txt

- Requested URL: <https://aave.com/docs/llms.txt>
- Status: OK (HTTP 200)
- Read at: 2026-12-23 15:35:56 PST (America/Los_Angeles)
- Raw response: 18997 bytes, SHA-256 `b7045308a0dc51ec35016468e4bda214cbc3f70b17eec57649a31cd6a1a6e7fe`
- Claims:
  - `A01-1` (NOT STATED): Index of Aave docs covering V3 and V4; no fee, cap, close factor, bonus or rate-limit number on this index

## A02 — https://aave.com/docs/aave-v3/overview

- Requested URL: <https://aave.com/docs/aave-v3/overview>
- Status: OK (HTTP 200)
- Read at: 2026-12-23 15:35:56 PST (America/Los_Angeles)
- Raw response: 284125 bytes, SHA-256 `fed34a2a86812a4dcbb04088a1d1c943de64cfeea4aa3d5cecebad67273a8d58`
- Claims:
  - `A02-1` (STATED): Positions become eligible for liquidation when Health Factor falls below 1

## A03 — https://aave.com/docs/aave-v3/concepts/liquidations

- Requested URL: <https://aave.com/docs/aave-v3/concepts/liquidations>
- Final URL after redirect: <https://aave.com/docs/aave-v4/positions/liquidations>
- Status: FAILED — Requested Aave V3 liquidations URL redirected to Aave V4 (https://aave.com/docs/aave-v4/positions/liquidations); wrong version served, not used as V3
- Read at: 2026-12-23 15:35:56 PST (America/Los_Angeles)
- Raw response: 693073 bytes, SHA-256 `63aec202fdd1af074b9e866cfc2d321ded70200f1713eb0a0dcaf2ba13e86d27`
- Claims:
  - `A03-1` (FAILED): FAILED — Requested Aave V3 liquidations URL redirected to Aave V4 (https://aave.com/docs/aave-v4/positions/liquidations); wrong version served, not used as V3

## A04 — https://aave.com/docs/aave-v3/markets/advanced

- Requested URL: <https://aave.com/docs/aave-v3/markets/advanced>
- Status: OK (HTTP 200)
- Read at: 2026-12-23 15:35:56 PST (America/Los_Angeles)
- Raw response: 685204 bytes, SHA-256 `2cd45ebeabcb325bf8e4d13450192db3ab5d6f388a529fe0dad6fbfe16982be2`
- Claims:
  - `A04-1` (STATED): Liquidation guide: find target with health factor below 1.0 and choose collateral asset including the liquidation bonus
  - `A04-2` (NOT STATED): No gas-cost or profitability rule is stated in the fetched V3 Advanced page text

## A05 — https://aave.com/docs/aave-v3/smart-contracts/pool

- Requested URL: <https://aave.com/docs/aave-v3/smart-contracts/pool>
- Status: OK (HTTP 200)
- Read at: 2026-12-23 15:35:56 PST (America/Los_Angeles)
- Raw response: 844636 bytes, SHA-256 `406c8f1a93ec8dd4070e12943a33d70cc70ec89529c136cd75ad8c01407979da`
- Claims:
  - `A05-1` (STATED): Liquidators can repay up to 50% of the user total debt (default close factor 50%, equal to 5000 bps)
  - `A05-2` (STATED): Full reserve debt can be liquidated when health factor is at or below 0.95, or when the user collateral or debt in the reserve is worth less than 2,000 base currency units (USD on most markets)
  - `A05-3` (STATED): liquidationCall requires Health Factor below 1; debtToCover may be type(uint256).max for the highest liquidation allowed by the close factor; liquidator approves the Pool for the underlying ERC-20
  - `A05-4` (STATED): FLASHLOAN_PREMIUM_TOTAL returns the percent of total flash-loan premium paid by the borrower; this page sentence says the whole premium is accrued to the treasury (compare A08 split wording)

## A06 — https://aave.com/docs/aave-v3/smart-contracts/pool-configurator

- Requested URL: <https://aave.com/docs/aave-v3/smart-contracts/pool-configurator>
- Status: OK (HTTP 200)
- Read at: 2026-12-23 15:35:56 PST (America/Los_Angeles)
- Raw response: 493206 bytes, SHA-256 `d770ed0b2ddd267b2f13e1cbbbe244ac2b320fb97f7b46490e84722d26c8c93d`
- Claims:
  - `A06-1` (STATED): Pool configurator values are expressed in bps; 10000 means 100.00%; liquidation bonus is always above 100%; 105% means the liquidator receives a 5% bonus

## A07 — https://aave.com/docs/aave-v3/concepts/reserve

- Requested URL: <https://aave.com/docs/aave-v3/concepts/reserve>
- Status: OK (HTTP 200)
- Read at: 2026-12-23 15:35:56 PST (America/Los_Angeles)
- Raw response: 245463 bytes, SHA-256 `4d0a70cb0202ddcb3e18b5e3cceb3cdae5f7feabe5bedba2a1c7495c22ec588e`
- Claims:
  - `A07-1` (NOT STATED): Aave V3 Reserves page fetched; no numeric fee, cap, bonus or rate value in the extracted text

## A08 — https://aave.com/docs/aave-v3/guides/flash-loans

- Requested URL: <https://aave.com/docs/aave-v3/guides/flash-loans>
- Status: OK (HTTP 200)
- Read at: 2026-12-23 15:35:56 PST (America/Los_Angeles)
- Raw response: 288913 bytes, SHA-256 `fa3cc9d015e3d646d755051fb7a5b8a76359645bf5f951b4833a4e34085ae8fb`
- Claims:
  - `A08-1` (STATED): Flash loan fee is set to 0.05% (5 bps) at deployment and can be changed by governance vote; read FLASHLOAN_PREMIUM_TOTAL for the current value
  - `A08-2` (STATED): FLASHLOAN_PREMIUM_TO_PROTOCOL is set to 0 at initialization; total fee splits into LPs (total minus protocol) and protocol
  - `A08-3` (STATED): Receiver implements IFlashLoanSimpleReceiver or IFlashLoanReceiver and returns amount + fee in executeOperation; Pool pulls amount + fee by transferFrom

## A09 — https://aave.com/docs/aave-v3/smart-contracts/oracles

- Requested URL: <https://aave.com/docs/aave-v3/smart-contracts/oracles>
- Status: OK (HTTP 200)
- Read at: 2026-12-23 15:35:56 PST (America/Los_Angeles)
- Raw response: 321070 bytes, SHA-256 `4d881aa671b3a47fe3aaa2b9f4dfd86ecbe2cd1d045739d4eafa1b9ca9f72d81`
- Claims:
  - `A09-1` (STATED): Oracle prices are scaled by BASE_CURRENCY_UNIT; 8 decimals on USD markets
  - `A09-2` (STATED): Aave V3.7 removed the Price Oracle Sentinel and sequencer oracle: borrows succeed when standard checks pass, and liquidations proceed whenever Health Factor is below 1 and the liquidation grace period has elapsed

## A10 — https://aave.com/docs/resources/parameters

- Requested URL: <https://aave.com/docs/resources/parameters>
- Final URL after redirect: <https://aave.com/docs/reference/parameters>
- Status: OK (HTTP 200)
- Read at: 2026-12-23 15:35:56 PST (America/Los_Angeles)
- Raw response: 468356 bytes, SHA-256 `e1fe4eda0bc9c1423125e0c92da2e68b1b5e0b02646e9a236e93e7ad802a2cc2`
- Claims:
  - `A10-1` (STATED): Protocol Parameters page covers Aave V4 and V3 tabs; fetched default table shows live Aave V4 Ethereum rows, for example AAVE Main collateral factor 76%, max liquidation bonus 8.33%, liquidation fee 10%; values are live and reserve-specific, not a fixed close factor
