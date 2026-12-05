# Withdraw From a Ledger

Move funds from a ledger back to Base through the Portal contract, keeping the account behind the withdrawal private.

<Tip>
Base Ledgers is in early access. [Request access](https://www.coinbase.com/developer-platform/developer-interest) to run your own ledger, or use [Coinbase Managed](https://docs.cdp.coinbase.com/payments/overview) for a managed service built on it.
</Tip>

Funds leave a ledger through the `Portal` contract on Base. You choose how the Portal validates a withdrawal (from a signature check to full state-transition proofs), and the account behind it stays private, so deposits and withdrawals stay unlinkable. See [Private Transactions](https://docs.base.org/get-started/private-transactions).

## What's Exposed Onchain

| Data | Public? | Why |
| --- | --- | --- |
| Asset | Public | Required to settle on Base. |
| Amount | Public | Required to settle on Base. |
| Sender | Hidden | Not revealed by the ledger Portal. |
| Recipient | Public | Required to settle on Base. |

`withdraw()` is an ordinary Base contract call, so you can batch it with other Base actions in one atomic transaction. They settle together or not at all.

## See Also

<CardGroup cols={2}>
  <Card title="Deposit to a ledger" icon="download" href="https://docs.base.org/build-on-base/ledgers/deposit">
    Move funds from Base into a ledger.
  </Card>
  <Card title="Transfer inside a ledger" icon="arrow-right-arrow-left" href="https://docs.base.org/build-on-base/ledgers/transfer">
    Move value privately between accounts.
  </Card>
</CardGroup>
