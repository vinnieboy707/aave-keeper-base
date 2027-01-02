# Winning a contested liquidation

## The honest headline

**No keeper wins 100% of contested liquidations, and a system that claims to is
lying to you.** A liquidation is a race for one block against bots whose
transactions the keeper cannot see, on a sequencer with a private mempool.
Winning every one would require owning the block builder.

What can be engineered — and is what this document describes — is a keeper that:

1. **never loses money on a race** (the profit floor is enforced at the worst
   case, before signing),
2. **enters only contests it can afford** (a bid exists or the trade is skipped),
3. **is never the slow one twice** (an armed payload removes the simulation and
   the signature from the trigger path),
4. **escalates once, then stops** (a lost race raises the bid; two losses on one
   position end the chase instead of donating gas),
5. **can prove all four** from the audit chain and the telemetry ledger.

That is a defensible edge. "100%" is not, and it would be the first thing an
auditor took apart.

## The parameters, and where each one lives

| Parameter | Value | Source of truth | What it decides |
| --- | --- | --- | --- |
| Profit floor | net > 0 after gas and swap cost (zero line) | `policy.json` `minProfitOverGasUsd` (= 0) | the trade must clear gas and swap cost; net zero or below is refused |
| Tip share | 2,000 bps of headroom | `tipShareBps` | how much of the surplus above the floor goes to the sequencer |
| Escalation step | 2,000 bps per lost race | `tipEscalationStepBps` | how hard the second attempt bids |
| Tip cap | 8,000 bps | `maxTipShareBps` | the ladder can never spend the floor |
| Priority fee ceiling | 15 gwei | `maxPriorityFeeGwei` | the most a tip may ask for, per gas; the observed shelf is exactly 15.00 |
| Total fee ceiling | 50 gwei | `maxGasPriceGwei` | `maxFeePerGas`, tip included |
| Gas budget per trade | 60 USD | `maxGasUsd` | worst-case gas the trade may consume; a full-limit 15 gwei send is $55.79 |
| Flash fee ceiling | 10 bps | `maxFlashFeeBps` | Aave's premium is 5 bps; Balancer's is 0; both fit |
| Slippage ceiling | 100 bps | `maxSlippageBps` | the swap back to the debt asset |
| Minimum bonus | none (`0` bps) | `minBonusBps` | loose-profit rule (Chenzo, 2027-01-02): no bonus floor; net above zero decides |
| Health-factor band | 0.5 – 1.00 | `minHealthFactor`, `maxHealthFactor` | which positions are worth reading |
| Stop after | 3 consecutive faults | `maxConsecutiveFailures` | the breaker, not the chase |
| Chase stop | 2 races on one position | `src/competition.ts` `MAX_CHASE_ATTEMPTS` | when a position is declared lost |

`MAX_CHASE_ATTEMPTS` is a code constant rather than a policy key on purpose: it
is an operational rule about gas, not a money parameter an operator should be
able to raise in the middle of a contested night.

## The ladder, worked

Headroom is `net / 2`, the gas budget (the floor above zero is removed, so there is no margin to subtract). With a 100 USD net the
headroom is 50 USD. The tip offered is `min(headroom × shareBps, policy ceilings)`:

| Attempt | Share | What it means on 95 USD of headroom | Outcome if lost |
| --- | --- | --- | --- |
| 1 | 2,000 bps (20%) | 19 USD of the surplus offered, capped at 15 gwei | streak +1, position attempts 1 |
| 2 | 4,000 bps (40%) | 38 USD offered, still capped at 15 gwei | position attempts 2 |
| — | — | chase abandoned for that position | races counted, gas not donated |

The ladder is an escalation, not the base bid: the base bid is the shelf — the
decayed p75 of tips landed transactions offered in the last blocks. On Base that
p75 is exactly 15.00 gwei, and a fresh bid is made at it — the ladder does not
add to the shelf, and may exceed it only after a confirmed lost race. A trade whose headroom cannot justify the shelf is clamped to what it can
afford and loses; that clamp is reported as `clampedBy: 'profit'`, and a shelf
above `maxPriorityFeeGwei` is reported as `clampedBy: 'policy'`. Neither is
hidden, because a clamp is a lost race being paid for quietly.

The invariant, pinned by tests: **worst-case gas at `maxFeePerGas` across the
whole gas limit never eats into gas cost** (the zero line; net zero or below is refused). A bid that cannot satisfy
it does not exist, and the trade is skipped with the reason in the audit chain.

## The latency budget

805 ms on the send path against a 2,000 ms Base block. The stage-by-stage table
is in [TIMELINE.md](TIMELINE.md#the-contest-clock); the enforced part is that
`POLL_MS` above 250 or `ARM_TTL_MS` above 5,000 fails `npm run timeline --
--check`.

The three decisions that buy the budget:

- **A hot watchlist.** ~1,000 borrowers cannot be read every tick; the handful
  within `hotHealthFactor` can. The sweep refreshes the set, the tick reads it.
- **A pre-signed payload.** Signing in advance removes the simulation and the
  signature from the trigger path. Safety comes from the read that triggers the
  send (`armedStillValid`), the TTL, and the contract's owner-set, oracle-priced
  profit floor — not from hoping the payload is still right.
- **Confirmation off the tick.** The receipt is awaited in the background, so a
  two-second confirmation never delays the next opportunity.

## What this still cannot do

Named plainly, because a win-rate claim is only as good as its exclusions:

- **Private orderflow.** On Base, Flashblocks and private bundles decide most
  contested races. A public `eth_sendRawTransaction` is structurally slower.
  Submitting through a private relay is the next real gain and is **not
  implemented**.
- **A second RPC.** One provider is one latency profile and one outage. A
  hedged second endpoint is **not implemented**.
- **Tip estimation from recent blocks.** The default tip is operator-set,
  capped by policy. Reading the last N winning tips per market would be better
  and is **not implemented**.
- **Multi-hop routing.** The route is the deepest direct pool, or one hop
  through WETH. A three-hop split is **not implemented**.
- **Being first to notice.** Detection is polling. A mempool or event-driven
  trigger would see the borrow that creates the opportunity sooner, and is
  **not implemented**.

The keeper's actual claim is narrower and stronger: it will not lose money to a
race, it will not be slow twice on the same position, and it will not chase a
position that a faster bot owns. Everything above is a roadmap item with a
price, not a feature.

## What was ingested from the flash-loan guide, and what was refused

Source: *Mastering Flash Loans: A Comprehensive Guide for DeFi Enthusiasts*
(Gate Web3 crypto wiki, 2025-12-10).

**Taken:** the atomicity framing (borrow, act and repay inside one transaction or
nothing happens), the receiver-callback shape (the pool transfers, calls
`executeOperation`, then pulls principal plus premium before the transaction
ends), and the operational lesson that the fee is a live protocol parameter, not
a constant.

**Refused:** the article's "0.09% fee". That is the Aave **V2** number. Aave V3
sets `FLASHLOAN_PREMIUM_TOTAL` to **5 bps (0.05%)** at deployment and governance
can change it, so the correct behaviour is to read the parameter, never to
hardcode either figure. This repository already does the right thing:
`maxFlashFeeBps` is 10, which covers a 5 bps premium with headroom, and the
flash leg is funded by Balancer V2 where the fee is zero.

Also refused: the copy-and-paste receiver template. This project's contract has
its own guards — owner-only payout, an oracle-priced floor, pause, no arbitrary calls — and
a template would replace audited code with unexamined code.

## How to check any of this

```bash
npm run timeline                 # both clocks, the budget, the ladder
npm run timeline -- --check      # fails if anything fires out of order
npm run telemetry                # what each key did, latency, the ramp
npm run replay                   # re-derive a past decision from the audit chain
```
