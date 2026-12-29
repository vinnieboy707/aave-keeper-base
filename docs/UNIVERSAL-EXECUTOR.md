# Universal Executor

`contracts/UniversalExecutor.sol` is the one send target for a whole liquidation
or arbitrage plan on a chain. The same source is prepared for Ethereum mainnet
(1), Base (8453) and Arbitrum One (42161). This task did not deploy it and moved
no money.

## What the contract does

- **One entry call.** `executePlan(Plan)` runs the complete plan in one
  transaction. A plan names the lender, borrowed debt asset, amount, minimum
  output, minimum profit in USD, deadline, optional Aave liquidation and up to
  six swap legs.
- **Lender registry.** The owner registers each lender address and fee with
  `setLender(provider, lender, feeBps)`. A plan with `provider = 0` asks
  `chooseLender(asset, amount)` to pick the cheapest registered lender that holds
  enough of the asset. Aave availability is read from the reserve aToken
  balance. Provider ids and request/repay shapes follow the audited families:
  Aave V3, Balancer V2, Morpho Blue, Uniswap V3 flash, Compound V3, Euler V2,
  Spark, Uniswap V2, Equalizer and DssFlash. Solo Margin (id 10) is refused.
- **Liquidation.** An active liquidation spends the borrowed debt asset through
  `IAavePool.liquidationCall`, receives the collateral, and lets the swap legs
  turn that collateral back into the debt asset.
- **Swap routing and arbitrage.** Each leg is an exact-input Uniswap V3 path
  through SwapRouter02 `multicall`. A route that starts and ends in the borrowed
  asset is an arbitrage cycle; a liquidation plan starts at the collateral and
  ends at the debt asset.
- **Target and selector allowlist.** Every external call checks
  `allowedCall[target][selector]`. The router `multicall` selector is seeded at
  deployment. The owner must call `setAllowedCall(aavePool,
  liquidationCall.selector, true)` before a liquidation plan can run. A missing
  entry reverts with `CallNotAllowed`.
- **Repayment and profit.** The contract repays principal plus the fee quoted in
  the callback in the same transaction, sends any remainder to the owner, and
  refuses with `NotProfitable` when the final asset amount misses `minOut` or the
  oracle-priced USD floor.
- **No silent failure.** Every refusal is a named custom error and reverts the
  whole transaction. A callback is bound to the pending plan hash and the active
  lender address.

## Deploy and verify preparation

Preflight only; this command sends nothing:

```bash
CHAIN_ID=1 npm run universal:deploy
```

Deploy after the owner approves and the signer is funded with the deploy key set
outside the repository:

```bash
CHAIN_ID=1 npm run universal:deploy -- --confirm
```

Verify after deploy:

```bash
CHAIN_ID=1 npm run verify:universal -- --address <deployed address>
```

One-line phone command for the same preflight (no key needed):

```bash
cd "$HOME/aave-keeper-base" && git pull --ff-only && npm run compile:contract && CHAIN_ID=1 npm run universal:deploy
```

After a deploy the owner still calls `setLender`, `setAllowedCall`, and
`setMaxLoan`. The phone step is listed in the needs-Chenzo list because it needs
the funded deploy key and the owner key.

## Test proof

`contracts/test/UniversalExecutor.t.sol` is a local mock proof:

- `testLiquidationAndSwapInOneCall` passes: 100 debt borrowed, 100 debt spent on
  liquidation, 200 collateral swapped to 180 debt, 100 repaid, 80 profit to owner.
- `testRefusesLiquidationWhenSelectorNotAllowed` passes: a plan reverts when the
  owner has not allowed the Aave liquidation selector.
- `testAutoChoiceUsesRegistry` passes: `chooseLender` picks the registered Aave
  lender and its 5 bps fee.

`contracts/test/UniversalExecutor.fork.t.sol` is the read-only fork proof for the
same source. It ran green on 2026-12-28 05:21 PST with public RPC endpoints
(3 passed):

| Chain | Fork env | Result |
| --- | --- | --- |
| Ethereum mainnet (1) | `FORK_RPC_URL_MAINNET` | PASS |
| Base (8453) | `FORK_RPC_URL_BASE` | PASS |
| Arbitrum One (42161) | `FORK_RPC_URL_ARBITRUM` | PASS |

Run the fork proof with:

```bash
export PATH="$HOME/.foundry/bin:$PATH" && forge test --match-path contracts/test/UniversalExecutor.fork.t.sol
```

The ERC-3156 `onFlashLoan` callback requires `initiator == address(this)` for
Comet, Equalizer and DssFlash, the same rule as `FlashLiquidator`; its red proof
is in the claim-to-test table in [UNIVERSAL-CONTRACT.md](UNIVERSAL-CONTRACT.md).
Without a fork RPC variable the three fork cases skip with a loud skip, never a
pass. The local mock suite runs without a network:

```bash
export PATH="$HOME/.foundry/bin:$PATH" && forge test --match-path contracts/test/UniversalExecutor.t.sol
```

## Limits

- The contract is prepared and tested on forks; it is not deployed.
- Only Uniswap V3 swap legs are compiled into this contract. Uniswap V4 is wired
  as a flash-loan provider (id 14) on the canonical `FlashLiquidator` with unit
  and fork proofs, but it is not a swap leg in this contract.
- The fork proof deploys the contract on the fork and checks registry choice
  against live Aave reserves. It does not execute a real liquidation on a fork.
