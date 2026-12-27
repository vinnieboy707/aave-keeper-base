# Block heartbeat research: block rates, price updates and the usable window

Date: 2026-12-27. Scope: what happens on each chain when a block arrives, when
prices and AMM quotes change, and how much time an off-chain heartbeat has to
find, prove, dry-run and prepare a flash-loan plan before the next block.

## Sources (read 2026-12-27)

- Ethereum blocks and 12-second slots: https://ethereum.org/developers/docs/blocks
- Base 200 ms blocks: https://docs.base.org/upgrades/denim/200ms-blocks
- Base transaction ordering: https://docs.base.org/specifications/transactions/transaction-ordering
- Arbitrum block numbers and time: https://docs.arbitrum.io/arbitrum-essentials/arbitrum-vs-ethereum/block-numbers-and-time
- Arbitrum sequencer: https://docs.arbitrum.io/how-arbitrum-works/deep-dives/sequencer
- Arbitrum troubleshooting: https://docs.arbitrum.io/for-devs/troubleshooting-building
- Solana reduced slot times: https://solana.com/en/upgrades/reduced-slot-times
- Solana getBlockTime (estimated, may be null): https://solana.com/developers/docs/rpc/http/getblocktime
- Chainlink data feeds overview: https://docs.chain.link/data-feeds/overview
- Flashbots bundles: https://docs.flashbots.net/flashbots-auction/advanced/understanding-bundles

These are research readings, not a guarantee of inclusion. No live heartbeat
sweep was run in this workspace because no live signer is present and a live
probe was not part of this change.

## Chain cadence and block meaning

| Chain | Nominal block or slot rate | What a block number means | Source |
| --- | --- | --- | --- |
| Ethereum | 12 s slots | L1 execution block | ethereum.org |
| Base | 200 ms blocks | Base L2 block | docs.base.org |
| Arbitrum One | ~250 ms nominal L2 blocks | Solidity `block.number` is the L1 block; `block.timestamp` is L2 time | docs.arbitrum.io |
| Solana | ~200 ms target slots | slot, not block height; empty slots are possible; `getBlockTime` is estimated and can be null | solana.com |

Consequences:

- The chains cannot share one tick. Each chain polls on its own cadence with a
  unique stagger offset under the fastest cadence (Base 0 ms, Arbitrum 50 ms,
  Solana 100 ms, Ethereum 150 ms) so the first polls and the resulting triggers
  spread out instead of all firing on one timer.
- One new block on **any** watched chain triggers **one all-chain sweep**,
  because the other chains' prices may also be stale or changed and a sweep is
  cheap relative to missing a discrepancy.
- While a sweep is running, newer heads are **coalesced** into the next sweep.
  A repeated block number on the same chain is a **duplicate** and is ignored.
- Arbitrum `block.number` must not be used as the L2 clock. Pin reads by block
  where the RPC supports it and use `block.timestamp` for L2 time.

## When prices change

- **AMM prices change on every swap transaction inside a block.** A pool's
  reserves and price move when a swap executes, so a discrepancy can appear and
  close inside one block. There is no separate "price posted per block".
- **Oracle feeds do not update on every block.** Chainlink and similar feeds
  update on their own deviation and heartbeat triggers, so an oracle price may be
  unchanged across many blocks while the AMM price has moved. A discrepancy can
  be an oracle-versus-AMM gap or a venue-versus-venue gap.
- A route proven at block N can be gone by block N+1. Therefore the heartbeat
  must record the block, quote every leg at the same pinned block, and treat the
  plan as expired the moment the block moves.
- The all-chain sweep re-reads every configured venue and pair, prints every
  price with source and read time, compares same-chain prices, and prepares an
  unsigned plan for every profitable route. A failed read is `FAILED`, never
  zero. Large reads are parallelized across pairs so one slow pair does not hold
  the rest of the sweep.

## Time window and off-chain compute

The usable window is the time until the next block is ordered on the chain where
the flash loan will execute. It is **not** a fixed number and there is no
universal inclusion latency. As a working guardrail:

| Chain | Nominal window | Chosen off-chain budget | Why |
| --- | --- | --- | --- |
| Ethereum | up to ~12 s | 1000 ms | 12 s slot leaves room for RPC reads and a bundle or transaction submission. |
| Base | ~200 ms | 60 ms | Sub-second blocks; computation must finish well inside one block. |
| Arbitrum | ~250 ms nominal | 80 ms | L2 ordering is frequent and `block.number` is L1; do not wait on an L1 tick. |
| Solana | ~200 ms target slot | 60 ms | Fast slots, empty slots possible; quote and build inside one slot and retry on the next. |

The budget covers **off-chain computation only** (comparison, net calculation,
route checks, encoding). RPC reads, network time and transaction inclusion are
outside it and must be measured separately. The scheduler records `computeMs`
from trigger to finish and marks a sweep `withinBudget` or over budget.

Repeating the heartbeat every block is the correct way to chase an opportunity to
extinction: each sweep re-quotes the same pinned block and only emits a plan
while the eight-term net is above zero. A plan is unsigned and `--send`/`--live`
remains refused without a live signer and `DRY_RUN=false`.

## What was implemented on 2026-12-27

- `src/block-heartbeat.ts`: `CHAIN_BLOCK_PROFILES`, `nextPollDelayMs`,
  `heartbeatBudgetMs`, `withinComputeBudget`, `BlockHeartbeatGate` (all-chain
  sweep, coalescing, dedupe, compute timing, snapshot), and
  `discoverTokenCycles` (same-chain 3-4 hop token cycle candidates).
- `scripts/arb-heartbeat.ts`: parallel pair probing and `--watch-blocks` using
  the gate and staggered per-chain polling; one new block on any chain triggers
  one all-chain sweep; each sweep appends to `state/block-heartbeat/sweeps.jsonl`
  and prints every price, comparison and plan; `--max-sweeps` is available for a
  bounded run; `--send` with `--watch-blocks` is refused.
- `tests/block-heartbeat.test.ts`: cadence and stagger, budget red/green,
  duplicate and coalesce behavior, next-sweep handoff, and multihop candidate
  discovery from the real configured pairs.
- Multihop candidates: the configured Ethereum pairs produce a 3-hop
  `WETH -> USDC -> cbBTC -> WETH` candidate. It is reported as
  `CANDIDATE_NOT_PROVEN` because no per-leg quote engine for 3-hop routes or
  allowed multihop pools is wired yet. It is not counted as profit and no plan
  is prepared for it.

## What remains open and needs work or live facts

1. **Multihop proof and execution.** Add per-leg quotes for the 3-hop candidate,
   an eight-term net over every leg, allowed pools on the executor, and a
   multileg `execute(Route)` plan. Until then the candidate line is a candidate
   only.
2. **Live block watch.** `--watch-blocks` uses public/default RPC reads and the
   Solana `getSlot`; it was not run live here. Keyed RPC hosts and rate limits
   must be checked on the phone host before a long run.
3. **Live webhook delivery.** `deploy/relay/agent-webhook.js` is a tested
   reference receiver; the Cloudflare Worker deploy and live `/agent` token are
   not in this workspace, so live delivery is not verified.
4. **Live send.** No signer is wired in this build, the deployed contracts are
   not ready for `execute(Route)`, and `DRY_RUN` stays the default. The heartbeat
   prepares unsigned plans only.
5. **Wire queue posting from the watch loop.** Each sweep currently appends to
   its own JSONL log and prints; posting a sweep summary into the `heartbeat`
   queue needs a host-side hook so it does not spawn a new process per block.
