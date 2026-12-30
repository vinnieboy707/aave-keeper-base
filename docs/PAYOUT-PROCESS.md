# Payout Process End To End

This page follows one dollar from an opportunity to Chenzo's own wallet.

It covers every stage in order.

Each stage names the code, the record, or the hand step.

Every number names its source and the time it was read in California time.

All reads below were taken on 2026-12-30 at 12:03 AM PST.

## What This Document Covers

The keeper finds an unhealthy Aave borrower on Base.

It prices the trade, proposes it, signs it, and sends it.

The live contract pays profit to its immutable `owner()`.

The owner is Chenzo's cold wallet `0xbdf5cC5F73e81E5BE2d495f04BAc1A864372407a` (source: `data/accounts.json`; read 2026-12-30 12:03 AM PST).

The operator signer is `0x7e0E77002DDb8482707086F9e3d97c8F9cd1350f` (source: `data/accounts.json`; read 2026-12-30 12:03 AM PST).

The live contract is `0xb157626af1AFC4438222895540Fad665D97C807d` on Base, chain id `8453` (source: `data/executor-deployment.json`; read 2026-12-30 12:03 AM PST).

Profit counts only after a before-and-after read of that owner wallet proves the gain is his.

The last step is done by hand by Chenzo.

This page names the tool and the exact steps.

## Where Code Docs Reports Disagree

Six gaps were found before this change.

| Gap | What disagreed | Fix in this change |
| --- | --- | --- |
| Profit was booked too early | `src/keeper.ts` posted the reported profit and wrote it to reports even when the owner-wallet check failed | `bookedProfit` in `src/payout.ts` returns zero unless the verdict is ok; the ledger, audit, trade, and report use that number |
| Owner was not pinned | The keeper read `owner()` from the contract but did not compare it with the configured owner | `verifyPayout` now checks `payee` against `expectedOwner`; a mismatch is a structural fault |
| Payout row was not written | `src/payout-report.ts` built rows and `payout:report` read them, but the keeper confirm path never wrote one | `confirm` now builds and appends one row per flash receipt to `state/payout-ledger.jsonl`; a failed write is loud |
| Payout fault rule | `docs/POLICY.md` said any failed check is an execution fault; code and the policy table say only a structural anomaly is a fault | `docs/POLICY.md` now matches the code |
| Where profit lands | `docs/POLICY.md` said the keeper EOA collects profit and `npm run sweep` moves it; the live contract pays the cold owner directly | `docs/POLICY.md` now says the owner receives profit and `npm run sweep` is only for the keeper wallet |
| S6 status text | `src/money-journey.ts` and `docs/MONEY-JOURNEY.md` said the owner balance before and after read was NOT BUILT | The text now names the built keeper reads, `verifyPayout`, and the payout row writer |

## Opportunity Found And Priced

The keeper scans Aave V3 borrowers on Base.

A borrower below health factor `1.00` is priced in `src/market.ts` (source: `policy.json` `maxHealthFactor`; read 2026-12-30 12:03 AM PST).

Gas, slippage, flash fee, and pool fee are subtracted.

The contract also has an owner-set minimum profit rate, `minProfitBps` (source: `docs/POLICY.md`; read 2026-12-30 12:03 AM PST).

The policy `minProfitOverGasUsd` is `0` USD: net must be known, non-negative, and above gas, with no extra cent required (source: `policy.json`; read 2026-12-30 12:03 AM PST).

The flash fee must stay at or below `maxFlashFeeBps` of `10` (source: `policy.json`; read 2026-12-30 12:03 AM PST).

The worst-case gas must stay within `maxGasUsd` of `300` USD and `maxDailyGasUsd` of `1000` USD (source: `policy.json`; read 2026-12-30 12:03 AM PST).

## Proposal And Approval Record

`evaluate()` in `src/policy.ts` is the approval gate.

It refuses in a fixed order and names the rule.

A cap check runs again at the signing boundary in `src/caps.ts`.

Before the transaction is broadcast, the keeper writes a ledger `intent` in `state/ledger.jsonl`.

The intent records the policy profit floor and the worst-case gas.

An intent posts nothing because it is only a proposal.

A proposal with no hash is closed by a `void` entry.

## Execution And Send Path

The keeper signs and sends `liquidate` through `src/execute.ts` and `src/keeper.ts`.

The flash loan, liquidation, swap, and repayment all happen in one transaction.

The contract repays the Balancer Vault first.

It then sends the remaining debt asset to `owner()`.

It emits a `Liquidated` event with the debt covered, collateral seized, flash fee, and profit.

A confirmed receipt closes the intent with an `outcome` entry carrying the transaction hash and the booked profit.

## Fee Accounting From Ledger

The local books are `state/ledger.jsonl`, a hash-chained double-entry ledger in `src/ledger.ts`.

Only an `outcome` posts.

Profit is posted as a debit to `keeper:<SYMBOL>` and a credit to `income:liquidation`.

That posting uses the verified profit from `bookedProfit`, so unproven profit is not counted.

Gas is posted as a debit to `expense:gas` and a credit to `keeper:ETH`.

The keeper also writes `public.fee_ledger` after each confirmed successful trade through `writeSendFeeLedger` in `src/fee-ledger.ts` (source: `docs/REPORTING.md`; read 2026-12-30 12:03 AM PST).

It writes two rows per trade: `kind = 'gas'` and `kind = 'flash_loan_fee'`, under `project = 'block_recovery'` and chain `base` (source: `docs/REPORTING.md`; read 2026-12-30 12:03 AM PST).

Each row is idempotent on `(tx_hash, kind)` (source: `db/public-fee-ledger.sql`; read 2026-12-30 12:03 AM PST).

A failed write logs an error and alerts, and `npm run supabase:sync` retries it (source: `docs/REPORTING.md`; read 2026-12-30 12:03 AM PST).

The audit `trade` line records `gasUsed`, `gasCostWei`, `flashFeeRaw`, `profitRaw`, `debtCoveredRaw`, `debtUsd8`, and `ethUsd8`.

`profitRaw` carries the booked profit, so an unverified payout writes no counted profit.

The contract's `profit` is already net of the flash fee and the swap, because the contract pays `owed` before it forwards `profit`.

So the roll's net is `profit - gas`, and gross is `profit + flash fee` (source: `docs/REPORTING.md`; read 2026-12-30 12:03 AM PST).

## Owner Balance Before After

The keeper reads the contract's `owner()` before the send.

It reads the debt-asset balance of that owner with `balanceOf`.

It reads the same owner and token again after the receipt.

A pre-send read failure refuses the send, so the keeper never sends blind.

An after-read failure is recorded as FAILED with its reason, never as zero or as the before balance.

`verifyPayout` in `src/payout.ts` checks the owner balance grew by at least the reported profit, minus named profit from other confirmed transactions in the same block range.

It also checks the `Liquidated` event exists, the covered debt is positive and not over the request, the flash fee is inside the cap, and the profit clears the floor.

When `OWNER_WALLET` or `OWNER_ADDRESS` is configured, the keeper also checks the payee is that address.

A mismatch fails `ownerIsExpected` and counts as a structural fault.

The verifier writes a `payout` audit line with each check and the booked profit.

A shortfall alerts but does not halt the keeper; a structural fault counts toward the failure breaker (source: `policy.json` `requirePayoutVerification` and `maxConsecutiveFailures` of `3`; read 2026-12-30 12:03 AM PST).

The keeper then builds one payout ledger row with `buildPayoutRow` and appends it to `state/payout-ledger.jsonl` with `writePayoutRow`.

A `PROVEN` row needs both owner reads and every check; otherwise the row is `FAILED` and `provenProfit` is `null`.

Read the rows with `npm run payout:report` or `npm run payout:report -- --json`.

A missing ledger prints zero rows and never a proven profit.

## Cash Out By Hand

No code moves money out of the owner wallet.

These steps need Chenzo's owner key and his decision.

1. Run `npm run payout:report` and confirm at least one `PROVEN` row with the tx hash and the owner wallet address.
2. Open BaseScan at `https://basescan.org/address/0xbdf5cC5F73e81E5BE2d495f04BAc1A864372407a` and read the token balances.
3. For Base only, open the owner wallet in a wallet you control on your own device, for example MetaMask or Rabby, and connect it to Base.
4. Swap the debt asset to USDC on a venue you control, for example Aerodrome or Uniswap on Base. This is an owner transaction and the owner wallet pays its gas in Base ETH.
5. Send the USDC from the owner wallet to the exchange deposit address or bank off-ramp you choose. Stripe and PayPal are not connected; a centralized exchange or bank off-ramp is your choice.
6. For another chain, repeat the same steps on that chain once a `PROVEN` row names an asset and owner wallet there. No other chain has a live deployment in `data/executor-deployment.json` (read 2026-12-30 12:03 AM PST).
7. Record the off-ramp tx hash and bank amount beside the payout ledger row. Until a bank credit is seen, profit is proven on chain only, not in cash.

`npm run sweep` is not the owner cash-out.

It acts on the keeper signer's wallet only and sends to the owner wallet.

It keeps a gas reserve of `0.005` ETH by default (source: `data/accounts.json` `floorEth`; read 2026-12-30 12:03 AM PST).

## Gas Spent Each Send

Gas is paid by the keeper operator signer in ETH, not by the owner wallet.

A revert still burns gas, and the keeper records that spend as a failed attempt and a `failed` ledger outcome.

A confirmed send posts gas as a debit to `expense:gas` and a credit to `keeper:ETH`, using `gasUsed * effectiveGasPrice + extraGasWei`.

The `gas` row in `public.fee_ledger` carries gas USD and the L1 fee USD as exact 8-decimal integer strings.

On Base the attempt record also carries `l1FeeUsd`.

The payout check compares the owner balance delta with the event profit, because owner gas is not part of that delta.

The attempt net subtracts gas and L1 fee before a trade is marked profitable.

## What Remains For Chenzo

1. A first live send and receipt, because no live transaction has happened yet.
2. `OWNER_WALLET` or `OWNER_ADDRESS` set on the keeper host so `ownerIsExpected` pins the payee.
3. The owner key on Chenzo's own device for the manual swap and cash-out.
4. A `PROVEN` payout row in `state/payout-ledger.jsonl`, which needs a live receipt.
5. Supabase keys `SUPABASE_URL` and `SUPABASE_SERVICE_ROLE_KEY` in project Secrets so `public.fee_ledger` writes land live; without them the write alerts and waits for `npm run supabase:sync`.
6. A cash-out destination: exchange account or bank off-ramp.
7. A live owner-wallet balance read to settle any stale report numbers.
