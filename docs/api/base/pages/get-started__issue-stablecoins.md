# Issue a Stablecoin

Run a fiat-backed stablecoin on Base with minting, compliance, and reconciliation built into the chain.

Issue a fiat-backed stablecoin on Base with [B20](https://docs.base.org/specifications/b20), Base's native token standard. Minting, redemption, compliance controls, and reconciliation ship with the chain, so there's no custom contract to build or audit, and it's fully ERC-20 compatible.

To hold or move stablecoins from more than one issuer, see [Stablecoins From Different Issuers](https://docs.base.org/specifications/b20/concepts/token-types#51-stablecoins-from-different-issuers).

## Network Status

B20 shipped in the [Beryl upgrade](https://docs.base.org/upgrades/beryl/overview). The B20 Stablecoin and Asset variants are active on Base Mainnet. Before you deploy on any network, confirm the variant is active with [`isActivated`](https://docs.base.org/specifications/b20/reference/interfaces/i-activation-registry/is-activated) on the Activation Registry.

[`createB20`](https://docs.base.org/specifications/b20/reference/interfaces/ib20-factory/create-b20) requires no role or allowlist. Any account can create a stablecoin once the variant is active, and the Factory keeps no access to the token after creation.

## Guides

<CardGroup cols={2}>
  <Card title="Issue Your Stablecoin" icon="coins" href="https://docs.base.org/build-on-base/issue-stablecoins/issue-your-stablecoin">
    Create a fiat-backed token in one call.
  </Card>
  <Card title="Mint Supply" icon="plus" href="https://docs.base.org/build-on-base/issue-stablecoins/mint-supply">
    Issue new tokens as reserves grow.
  </Card>
  <Card title="Burn Supply" icon="fire" href="https://docs.base.org/build-on-base/issue-stablecoins/burn-supply">
    Retire tokens on redemption.
  </Card>
  <Card title="Restrict Who Can Hold It" icon="user-check" href="https://docs.base.org/build-on-base/issue-stablecoins/restrict-who-can-hold">
    Limit transfers to approved accounts.
  </Card>
  <Card title="Block an Account" icon="ban" href="https://docs.base.org/build-on-base/issue-stablecoins/block-an-account">
    Stop one address on a compliance hold.
  </Card>
  <Card title="Recover Funds" icon="arrow-rotate-left" href="https://docs.base.org/build-on-base/issue-stablecoins/recover-funds">
    Reclaim and reissue a blocked balance.
  </Card>
  <Card title="Pause Activity" icon="pause" href="https://docs.base.org/build-on-base/issue-stablecoins/pause-activity">
    Halt transfers, mints, or burns.
  </Card>
  <Card title="Reconcile with Memos" icon="receipt" href="https://docs.base.org/build-on-base/issue-stablecoins/reconcile-with-memos">
    Match onchain activity to your books.
  </Card>
</CardGroup>
