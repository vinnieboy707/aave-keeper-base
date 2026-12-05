# SDKs & APIs

SDKs, APIs, and command-line tools for identity verification, local development, and direct Base chain access.

Choose the SDK, API, or command-line tool that matches what your application needs. Base provides identity verification APIs, local development tooling, and direct chain APIs.

<CardGroup cols={2}>
  <Card title="Base Chain API" icon="server" href="https://docs.base.org/base-chain/api-reference/rpc-overview">
    JSON-RPC, WebSocket subscriptions, and Debug tracing against Base nodes.
  </Card>
  <Card title="Base Earn API" icon="piggy-bank" href="https://docs.base.org/sdks/base-earn/overview">
    Earn and borrow on Base from any wallet with unsigned, ready-to-sign transactions.
  </Card>
  <Card title="Base Verify API" icon="user-check" href="https://docs.base.org/sdks/base-verify/overview">
    Prove verified account ownership and enforce Sybil-resistant eligibility policies.
  </Card>
  <Card title="Foundry for Base" icon="terminal" href="https://docs.base.org/sdks/base-anvil">
    Build and test Base-native contracts locally with Foundry v1.8.4 or later.
  </Card>
</CardGroup>

## Which Surface Do I Need?

| You want to… | Use |
| --- | --- |
| Let users earn yield or borrow from their own wallet | [Base Earn API](https://docs.base.org/sdks/base-earn/overview) |
| Verify account ownership or enforce an identity policy | [Base Verify API](https://docs.base.org/sdks/base-verify/overview) |
| Build and test Base-native contracts locally | [Foundry for Base](https://docs.base.org/sdks/base-anvil) |
| Read balances, blocks, logs, or send raw transactions | [Ethereum JSON-RPC](https://docs.base.org/base-chain/api-reference/rpc-overview) |
| Stream new blocks and logs | [eth_subscribe](https://docs.base.org/base-chain/api-reference/ethereum-json-rpc-api/eth_subscribe) |
| Migrate a Flashblocks integration | [Migrate From Flashblocks](https://docs.base.org/upgrades/denim/migrate-from-flashblocks) |
| Trace a transaction or block | [Debug API](https://docs.base.org/base-chain/api-reference/debug-api/debug_traceTransaction) |

<Card title="Migrated and Deprecated Products" icon="arrow-up-right-from-square" href="https://docs.base.org/sdks/migrated-products">
  Find where OnchainKit, MiniKit and mini apps, the Base Account SDK, Base MCP, and other retired, moved, or renamed products went.
</Card>

<Card title="Build a Use Case Instead" icon="rocket" href="https://docs.base.org/build-on-base/overview">
  If you'd rather start from an outcome — integrate DeFi, tokenize assets, issue stablecoins, or accept payments — start with Build on Base.
</Card>
