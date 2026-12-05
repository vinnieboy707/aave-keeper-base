# Transaction Ordering

How transactions are ordered on Base, including block building with 200ms blocks and validity transactions.

## Overview
This section describes how transactions are ordered on the Base networks.

## Block Building

Base builds a complete canonical block every 200ms. Each block has its own hash, state root, and receipts. Blocks are built by `base-reth-node`, and transactions within each block are ordered by priority fee. See [200ms Native Blocks](https://docs.base.org/upgrades/denim/200ms-blocks) for the protocol design.

When a block starts building, the builder takes a snapshot of the transaction pool, and it builds the block only from transactions in that snapshot. This applies to standard transactions and validity transactions alike. A transaction that reaches the sequencer after a block has started building waits for the next block: it becomes eligible for the first block that starts building after it arrives, where it is ordered by priority fee. A transaction can't join the block that is already being built, whatever priority fee it pays.

### Early Broadcast

The sequencer seals and gossips each block to the network as soon as it finishes building, with the 150ms seal deadline kept as a fallback if the sequencer doesn't receive the build-ready signal in time. Because the builder snapshots the transaction pool at build start, it knows when the block is complete and doesn't need to wait for late transactions. Early Broadcast is a sequencer configuration change, not a hardfork, and it does not change block contents or timestamps.

#### Block Timeline

For a single block `B` that starts building at time `T`:

| Time | Event |
| --- | --- |
| `T` | Block `B` starts building and the builder snapshots the transaction pool. Only transactions known before `T` are eligible for `B`. |
| `~T+120ms` | Typical arrival of block `B` at a well-connected node. |
| `T+150ms` | Fallback seal deadline if the sequencer has not received the build-ready signal. |
| `T+200ms` | Block `B`'s header timestamp (`timestampMs`) and the build start and pool snapshot for block `B+1`. |

#### Before and After Early Broadcast

| Behavior | Block `B` arrival | Earliest block for a reaction |
| --- | --- | --- |
| Fixed-cutoff broadcast (before) | `~T+230ms` to `T+250ms` | `B+2` (`B+1` already started building at `T+200ms`) |
| Early Broadcast (current) | `~T+120ms` at a well-connected node | `B+1` (`~80ms` window before `T+200ms`) |

This mainly benefits latency-sensitive participants, such as market makers and searchers, who react to state changes in the previous block.

#### Why Blocks Arrive Before Their Header Timestamp

A block's header timestamp (`timestamp` and `timestampMs`) records its scheduled seal time (`T+200ms`), not when the block started building (`T`). Because Early Broadcast gossips block `B` as soon as it is built, nodes routinely receive the block before its header timestamp.

#### Timing Your Transactions

To land in block `B+1`, your transaction must reach the block builder before the `B+1` pool snapshot at `T+200ms`, not just leave your client before that time. The submission path adds network and processing hops before the builder, and public-internet routing to the edge accounts for most of that latency. Sending a transaction right before the snapshot often misses `B+1`, so leave headroom for your submission path. See [Mempool Visibility](#mempool-visibility) for submission-path considerations and [Connect to Base](https://docs.base.org/get-started/connect-to-base) for endpoint details.

#### Early Broadcast FAQ

<AccordionGroup>
  <Accordion title="Why Does a Block Arrive Before Its Header Timestamp?">
A block's timestamp marks its scheduled seal time (`T+200ms`), not when it started building (`T`). With Early Broadcast, the sequencer gossips block `B` as soon as it is built, before `T+200ms`. Receiving a block earlier than its header timestamp is expected behavior, not clock skew.
  </Accordion>

  <Accordion title="How Does the Builder Know a Block Is Done Early When Transactions Are Ordered by Priority Fee?">
The builder snapshots the transaction pool at build start (`T`) and only considers transactions known before `T` for block `B`. Because later transactions cannot join `B`, there is nothing left to wait for once those transactions finish executing.
  </Accordion>

  <Accordion title="If a Transaction Arrives at T+1ms, When Is It Considered?">
It is considered for block `B+1`, which starts building at `T+200ms` (with header timestamp `T+400ms`).
  </Accordion>

  <Accordion title="Can a Transaction Join a Block Mid-Build?">
No. Validity transactions have never been able to join a block mid-build. Standard transactions briefly could for a few days after Denim activated, which was a bug fixed when Early Broadcast went live. Both standard and validity transactions now follow the same build-start snapshot rule.
  </Accordion>

  <Accordion title="Why Does Early Broadcast Matter?">
Block `B` typically arrives at a well-connected node around `T+120ms` instead of `T+230ms` to `T+250ms`. That leaves roughly `80ms` before `T+200ms` to react and land a transaction in `B+1`. Without Early Broadcast, a reaction could realistically only land in `B+2`.
  </Accordion>

  <Accordion title="Who Is Early Broadcast For?">
Mostly market makers and searchers (often the same teams) reacting to state changes in the previous block.
  </Accordion>

  <Accordion title="Are There Infrastructure Tips Beyond Running in us-east-1?">
Around `T+120ms` is the current floor for a single-hop connection to the broadcast nodes. Further latency reductions come from Base-side improvements.
  </Accordion>

  <Accordion title="Why Does a Transaction Sent Shortly Before the Snapshot Often Miss the Next Block?">
A transaction must reach the builder before the pool snapshot, not just leave your client before it. The submission path has hops before the builder, and public-internet routing to the edge accounts for most of that latency. Leave enough headroom for your submission path when targeting `B+1`.
  </Accordion>
</AccordionGroup>

## Validity Transactions

A [validity transaction](https://docs.base.org/specifications/build-transaction/validity-transactions) competes for inclusion only after every predicate matches. A matching predicate does not reserve block space.

## Mempool Visibility

Base has no public peer-to-peer mempool. Base nodes do not gossip pending transactions to their peers. A node that is not the sequencer forwards the transactions it receives to the sequencer instead of sharing them with other nodes. This stops peer-to-peer propagation, but the node you submit to still sees your transaction.

This limits who can see a pending transaction. It does not guarantee protection from front-running or back-running:

- **Your submission path can see it.** The RPC provider, wallet, or relayer you submit through receives your transaction before the sequencer does. Some share or sell that order flow to searchers.
- **Node transaction-pool methods can list it.** A Base node that serves the `txpool` RPC methods, such as `txpool_content`, returns the pending transactions it holds to anyone who can call it. The public endpoints `https://mainnet.base.org` and `https://sepolia.base.org` do not serve the `txpool` namespace (see [Connect to Base](https://docs.base.org/get-started/connect-to-base)), but other RPC providers and self-run nodes can enable it.
- **Ordering is by priority fee.** Anyone who sees your transaction before it is included can set the priority fee on their own transaction to try to place it ahead of or behind yours.
- **Transactions are not encrypted.** The sequencer sees every transaction in plaintext and orders it using the rules on this page.

To limit who sees your pending transactions, submit them through an RPC endpoint you trust.

## Source Code

The components that implement these ordering rules, including the block builder and the transaction pool, are open source. See [Open-Source Sequencer Components](https://docs.base.org/specifications/security/reliability-and-liveness#open-source-sequencer-components).
