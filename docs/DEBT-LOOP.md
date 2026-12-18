# Debt loop check

One confirmed liquidation must close six links, not just land a transaction.
`npm run debt-loop` checks all six from one evidence file and alerts on any
break. It reads no key, sends no transaction and writes no file.

## The six links

| Link | What must hold | Evidence |
|---|---|---|
| `borrowerHealth` | Health factor was below 1.00 before the call and improved after it | Aave Pool `getUserAccountData(user)` before and after |
| `oraclePrice` | Price is positive and fresh within the stated age | Aave oracle read with source and UTC time |
| `liquidationCall` | Receipt success, `LiquidationCall` event found, our contract called it and debt covered is above zero and at or below the requested debt | Transaction receipt log and requested amount |
| `swapPath` | Path is allowed, at least one swap landed and collateral out is at least the minimum out | Receipt swap events and allowed path read |
| `ownerCredit` | Owner balance rose by at least the expected profit | Owner asset balance before and after the receipt |
| `gasSpent` | Gas cost equals gas used times effective gas price, stays within the cap, and net profit is above the floor | Receipt gas fields and the `Liquidated` profit |

Each link must carry its own `source` and `readUtc` (UTC ISO). The report prints
value, source, UTC time and Pacific time for every link. A missing source, a
missing or non-UTC time, a stale oracle price or a missing receipt fails the
check.

## Evidence file

Write the six link reads for one confirmed transaction to
`state/debt-loop.json` (or pass another path, or set `DEBT_LOOP_FILE`):

```json
{
  "txHash": "0x...",
  "block": 26656001,
  "evaluatedAtUtc": "2026-12-18T12:00:00.000Z",
  "borrowerHealth": { "user": "0x...", "healthBefore": 0.94, "healthAfter": 1.08, "source": "Aave Pool getUserAccountData(user)", "readUtc": "2026-12-18T11:59:59.000Z" },
  "oraclePrice": { "asset": "WETH", "priceUsd": 3120.5, "maxAgeSeconds": 300, "source": "AaveOracle.getAssetPrice(WETH)", "readUtc": "2026-12-18T11:59:58.000Z" },
  "liquidationCall": { "status": "success", "eventFound": true, "liquidator": "0x...", "contract": "0x...", "debtCoveredRaw": "500000000000000000", "requestedDebtRaw": "600000000000000000", "source": "receipt LiquidationCall log on Aave Pool", "readUtc": "2026-12-18T11:59:57.000Z" },
  "swapPath": { "allowed": true, "swaps": 2, "collateralOutRaw": "1000000000000000000", "minOutRaw": "900000000000000000", "source": "receipt Uniswap V3 Swap logs and allowed path read", "readUtc": "2026-12-18T11:59:56.000Z" },
  "ownerCredit": { "owner": "0x...", "asset": "WETH", "balanceBeforeRaw": "1000000000000000000", "balanceAfterRaw": "1005000000000000000", "expectedProfitRaw": "4000000000000000", "source": "WETH.balanceOf(owner) before and after receipt", "readUtc": "2026-12-18T11:59:55.000Z" },
  "gasSpent": { "gasUsed": "350000", "effectiveGasPriceWei": "20000000000", "gasCostWei": "7000000000000000", "gasCapWei": "20000000000000000", "netProfitRaw": "4000000000000000", "minProfitRaw": "1000000000000000", "source": "receipt gasUsed, effectiveGasPrice and Liquidated profit", "readUtc": "2026-12-18T11:59:54.000Z" }
}
```

## Run and alert

```bash
npm run debt-loop
```

The command prints one PASS or FAIL line per link with `source`, `read_utc` and
`read_pt`, then one summary line. All six passing links exit 0. Any failed link
prints its reason, raises one error alert through every configured alert channel
(`ALERT_WEBHOOK_URL`, Telegram or ntfy), prints `ALERT NOT SENT` when no channel
is configured, and exits 1. A missing evidence file also exits 1 with the exact
path to write.

## Current state

The check and its per-link failure tests exist; no confirmed liquidation
receipt exists yet. The first real send writes `state/debt-loop.json` from the
receipt, and the check stays red until all six links pass on that receipt.
