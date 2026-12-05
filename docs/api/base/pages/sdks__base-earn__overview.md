# Base Earn API

Earn and borrow on Base with the wallet you already use. Get unsigned transactions for Morpho and Upshift, then have the user's wallet sign and submit them.

Base Earn lets your app offer yield and collateral-backed borrowing on Base without changing wallet providers. Your app requests unsigned transactions; the user's wallet approves and submits them.

<Note>
The Base Earn API is in developer preview. Morpho Earn and Upshift Earn are available in early access. Morpho Borrow and Aave v4 are coming soon.
</Note>

## Supported Protocols

| Protocol | Availability | What users can do |
| --- | --- | --- |
| [Morpho](https://morpho.org/) Earn | Early access | Earn yield on USDC through the steakUSDC vault. |
| [Morpho](https://morpho.org/) Borrow | Coming soon | Borrow against supported collateral. |
| [Upshift](https://www.upshift.finance/) | Early access | Earn yield on cbXRP through a curated vault. |
| Aave v4 | Coming soon | Borrow against supported collateral. |

Yield is variable and funds are exposed to protocol risk. Withdrawals depend on liquidity and protocol conditions. Borrowing also carries liquidation risk.

For Earn, discovery, position reads, and deposits use the same endpoints for Morpho and Upshift. Read each vault's `withdrawalMode` to choose the exit flow: `synchronous` (Morpho) has no queue or claim step, and `queued` (Upshift) uses a request followed by a claim.

## Quick Start

```text Base URL
https://api.base.org
```

Append the endpoint path to this URL. For example, list vaults with `GET https://api.base.org/earn/v1/lend/vaults?network=base`.

You need a connected wallet on Base, the required tokens and gas, and a vault selected from the catalog. Read token decimals and identifiers from discovery. Response examples use illustrative values and abbreviated calldata; never submit them as transactions.

<Tabs>
  <Tab title="Start with Morpho Earn">
    <Steps>
      <Step title="Get a builder code">
        Get a [builder code](https://docs.base.org/specifications/builder-codes/overview) from your project in [Base Dashboard](https://dashboard.base.org?utm_source=docs).
      </Step>
      <Step title="List vaults">
        Call [`GET /earn/v1/lend/vaults?network=base`](https://docs.base.org/sdks/base-earn/api-reference/list-vaults). Select an approved row with `provider: "morpho"` and `withdrawalMode: "synchronous"`.
      </Step>
      <Step title="Deposit">
        Build a deposit with [`POST /earn/v1/lend/deposit`](https://docs.base.org/sdks/base-earn/api-reference/deposit), using `assets` in atomic units and the discovered `vaultId`. Execute every returned call in order.
      </Step>
      <Step title="Read positions">
        Read [`GET /earn/v1/lend/positions?address=...`](https://docs.base.org/sdks/base-earn/api-reference/list-positions) after confirmation.
      </Step>
      <Step title="Withdraw">
        To exit, use [`POST /earn/v1/lend/withdraw`](https://docs.base.org/sdks/base-earn/api-reference/withdraw) with an asset amount and explicit `maxSlippageBps`. There is no queue or claim step.
      </Step>
    </Steps>
    For [Morpho Borrow](https://docs.base.org/sdks/base-earn/morpho-borrow), start with market selection and the borrow walkthrough. Borrow uses separate product and market-asset identifiers; a lend `vaultId` is not a borrow product ID.
  </Tab>
  <Tab title="Integrate Upshift's queued exit">
    <Steps>
      <Step title="List vaults">
        Discover the Upshift vault with [`GET /earn/v1/lend/vaults?network=base`](https://docs.base.org/sdks/base-earn/api-reference/list-vaults).
      </Step>
      <Step title="Deposit">
        Deposit an asset amount with [`POST /earn/v1/lend/deposit`](https://docs.base.org/sdks/base-earn/api-reference/deposit).
      </Step>
      <Step title="Request a withdrawal">
        Read the wallet's shares, then call [`POST /earn/v1/lend/request-withdraw`](https://docs.base.org/sdks/base-earn/api-reference/request-withdraw) with `shares`, not assets.
      </Step>
      <Step title="Check the redemption">
        Execute the request, persist the confirmed UTC claim date, and poll [`GET /earn/v1/lend/redemptions`](https://docs.base.org/sdks/base-earn/api-reference/get-redemption).
      </Step>
      <Step title="Claim">
        When claimable, build and execute [`POST /earn/v1/lend/claim`](https://docs.base.org/sdks/base-earn/api-reference/claim).
      </Step>
    </Steps>
    Do not send an Upshift vault to `/earn/v1/lend/withdraw`.
  </Tab>
</Tabs>

Aave v4 is not part of the Morpho release. See [Coming Soon: Aave v4](#coming-soon-aave-v4) for scope and integration status.

## Endpoints

Paths are relative to `https://api.base.org`. `GET` endpoints take query parameters; `POST` endpoints take a JSON body.

| Endpoint | Required parameters | Providers |
| --- | --- | --- |
| <span style={{ whiteSpace: "nowrap" }}>`GET /earn/v1/lend/vaults`</span><br />[List vaults](https://docs.base.org/sdks/base-earn/api-reference/list-vaults). | `network=base` | All |
| <span style={{ whiteSpace: "nowrap" }}>`GET /earn/v1/lend/vaults/{vaultId}`</span><br />[Get one vault, with share price and totals](https://docs.base.org/sdks/base-earn/api-reference/get-vault). | `vaultId` (path) | All |
| <span style={{ whiteSpace: "nowrap" }}>`GET /earn/v1/lend/positions`</span><br />[List an address's positions](https://docs.base.org/sdks/base-earn/api-reference/list-positions). | `address` | All |
| <span style={{ whiteSpace: "nowrap" }}>`GET /earn/v1/lend/vaults/{vaultId}/positions/{address}`</span><br />[Get one position, with claimable rewards](https://docs.base.org/sdks/base-earn/api-reference/get-position). | `vaultId`, `address` (path) | All |
| <span style={{ whiteSpace: "nowrap" }}>`GET /earn/v1/lend/vaults/{vaultId}/earnings/{address}`</span><br />[Get a position's earnings](https://docs.base.org/sdks/base-earn/api-reference/get-earnings). | `vaultId`, `address` (path); optional `period` | All |
| <span style={{ whiteSpace: "nowrap" }}>`POST /earn/v1/lend/deposit`</span><br />[Build a deposit](https://docs.base.org/sdks/base-earn/api-reference/deposit). | `address`, `vaultId`, `assets`, `builderCode` | All |
| <span style={{ whiteSpace: "nowrap" }}>`POST /earn/v1/lend/withdraw`</span><br />[Build a synchronous withdrawal](https://docs.base.org/sdks/base-earn/api-reference/withdraw). | `address`, `vaultId`, `assets`, `maxSlippageBps`, `builderCode` | Morpho |
| <span style={{ whiteSpace: "nowrap" }}>`POST /earn/v1/lend/request-withdraw`</span><br />[Queue shares for redemption](https://docs.base.org/sdks/base-earn/api-reference/request-withdraw). | `address`, `vaultId`, `shares`, `builderCode` | Upshift |
| <span style={{ whiteSpace: "nowrap" }}>`GET /earn/v1/lend/redemptions`</span><br />[Check a queued redemption](https://docs.base.org/sdks/base-earn/api-reference/get-redemption). | `address`, `vaultId`, `claimDate` | Upshift |
| <span style={{ whiteSpace: "nowrap" }}>`POST /earn/v1/lend/claim`</span><br />[Claim a matured redemption](https://docs.base.org/sdks/base-earn/api-reference/claim). | `address`, `vaultId`, `claimDate`, `builderCode` | Upshift |
| <span style={{ whiteSpace: "nowrap" }}>`POST /earn/v1/borrow/morpho/transact`</span><br />[Borrow, optionally adding collateral](https://docs.base.org/sdks/base-earn/api-reference/borrow). Coming soon. | `address`, `productId`, `debtMarketAssetId`, `netAmount`, `builderCode` | Morpho |

## Coming Soon: Aave v4

Aave v4 borrowing support is coming soon. Users will be able to supply supported collateral, borrow, manage debt and repay through Base Earn.

Supported markets and API details will be announced at release. Aave v4 is not included in the Morpho launch.

## Next Steps

<CardGroup cols={2}>
  <Card title="Call the API" icon="code" href="https://docs.base.org/sdks/base-earn/call-the-api">
    Set up a backend helper for calling the API.
  </Card>
  <Card title="Concepts" icon="book-open" href="https://docs.base.org/sdks/base-earn/concepts">
    Providers, withdrawal modes, atomic units, and queued withdrawals.
  </Card>
  <Card title="Morpho Borrow" icon="hand-holding-dollar" href="https://docs.base.org/sdks/base-earn/morpho-borrow">
    Market selection, origination fees, and the borrow walkthrough.
  </Card>
  <Card title="Execute Calls in a Wallet" icon="wallet" href="https://docs.base.org/sdks/base-earn/execute-calls">
    Verify and send the returned batch with viem.
  </Card>
  <Card title="End-to-End Lend Examples" icon="route" href="https://docs.base.org/sdks/base-earn/lend-example">
    Morpho and Upshift walkthroughs, plus testing guidance.
  </Card>
</CardGroup>

## Related Documentation

- [EIP-5792: wallet call batches](https://eips.ethereum.org/EIPS/eip-5792).
- [Morpho vault integration concepts](https://docs.cdp.coinbase.com/get-started/demo-apps/app-examples/morpho-integration). This example uses CDP wallets; its endpoints are separate from Base Earn.
- [Morpho documentation](https://docs.morpho.org/). Protocol concepts, borrowing mechanics and liquidation risk.
