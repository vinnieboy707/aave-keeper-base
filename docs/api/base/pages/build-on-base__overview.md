# Build on Base

Build financial products on Base by outcome: integrate DeFi, tokenize assets, issue stablecoins, accept payments, or run private transactions.

Build with native Base standards or integrate protocols already deployed on the network. Pick the financial outcome you need, then follow a short guide for the specific action your product performs.

## Solutions

<CardGroup cols={2}>
  <Card title="Integrate DeFi" icon="scale-balanced" href="https://docs.base.org/get-started/integrate-defi">
    Add trading, plus lending, borrowing, and earn products through the Base Earn API.
  </Card>
  <Card title="Tokenize Assets" icon="building-columns" href="https://docs.base.org/get-started/issue-rwa">
    Represent real-world assets with B20 Asset issuance, holder controls, and distributions.
  </Card>
  <Card title="Issue Stablecoins" icon="coins" href="https://docs.base.org/get-started/issue-stablecoins">
    Launch a fiat-backed token with minting, compliance, and reconciliation built in.
  </Card>
  <Card title="Accept Payments" icon="credit-card" href="https://docs.base.org/get-started/accept-payments">
    Build the full payment lifecycle: request, authorize, capture, verify, refund, reconcile, and pay out.
  </Card>
  <Card title="Private Transactions" icon="shield-halved" href="https://docs.base.org/get-started/private-transactions">
    Settle onchain with confidentiality using Base Ledgers.
  </Card>
  <Card title="Test on Vibenet" icon="flask" href="https://docs.base.org/build-on-base/test-on-vibenet">
    Try everything on a disposable, fully-featured test network.
  </Card>
</CardGroup>

## Build for Coinbase Wallet

Coinbase Wallet (formerly the Base App) no longer supports mini apps. It treats every app as a standard web app and opens it in its in-app browser, the same way other self-custody wallets do. Farcaster manifests have no effect.

To make your app work in Coinbase Wallet, build a regular web app that connects to the user's wallet with standard Ethereum libraries such as [wagmi](https://wagmi.sh) and [viem](https://viem.sh). You don't need MiniKit, the Farcaster SDK, or a `farcaster.json` manifest. See [Migrated and Deprecated Products](https://docs.base.org/sdks/migrated-products#minikit-and-mini-apps).

## Build the Foundation

<CardGroup cols={2}>
  <Card title="Chain" icon="link" href="https://docs.base.org/specifications/overview">
    Network details, node operations, and protocol specs.
  </Card>
  <Card title="SDKs & APIs" icon="code" href="https://docs.base.org/base-chain/api-reference/rpc-overview">
    JSON-RPC and SDK reference.
  </Card>
</CardGroup>
