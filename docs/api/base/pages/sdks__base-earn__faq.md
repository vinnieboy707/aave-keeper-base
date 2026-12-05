# Base Earn API FAQ

Answers to common questions about choosing a protocol, withdrawals, custody, accounts, API keys, liquidation risk, and Aave v4 in the Base Earn API.

<AccordionGroup>
  <Accordion title="Which protocol should I start with?">
    Morpho is the default integration path in this guide. Morpho Earn and Upshift Earn are available in early access, and Morpho Borrow is coming soon. Choose the approved vault or product for your use case; do not select the first catalog result automatically.
  </Accordion>
  <Accordion title="How does withdrawal differ?">
    Morpho Earn uses `/lend/withdraw` with an asset amount and explicit slippage bound, with no queue or claim step. Upshift uses `/lend/request-withdraw` with shares, then a wait and `/lend/claim`. Read `withdrawalMode` instead of treating every vault alike.
  </Accordion>
  <Accordion title="Is synchronous withdrawal guaranteed or fee-free?">
    No. It depends on liquidity and successful execution. The Base Earn Morpho wrapper charges 0% performance and 0% management fees, but the underlying Steakhouse USDC vault's own curator fee still applies. An absent `assetsAfterFee` field does not mean there are no fees. Upshift's current fee-adjusted valuation is not guaranteed settlement proceeds.
  </Accordion>
  <Accordion title="Does Base hold funds or keys?">
    No. Base Earn builds unsigned calls. The user's wallet signs and submits them, and protocol contracts hold the resulting deposits or collateral.
  </Accordion>
  <Accordion title="Do users need a new account?">
    No. Users keep their existing wallet. Your app supplies their address and handles wallet approval. Register your app's builder code in Base Dashboard.
  </Accordion>
  <Accordion title="Do I need an API key?">
    No. The API needs no API key or account. Read requests, such as `GET /lend/vaults` and `GET /lend/positions`, need no credentials. Write requests need your app's [builder code](https://docs.base.org/specifications/builder-codes/overview) from [Base Dashboard](https://dashboard.base.org?utm_source=docs) in the `builderCode` field; the API rejects requests without it.
  </Accordion>
  <Accordion title="Who manages liquidation risk?">
    Your app should display current collateral, debt and available risk data, and let users add collateral or repay. Base Earn does not monitor or defend positions after execution.
  </Accordion>
  <Accordion title="When does Aave v4 ship?">
    Aave v4 support is coming soon. We have not announced a release date.
  </Accordion>
</AccordionGroup>
