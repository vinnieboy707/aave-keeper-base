# The pre-signed bundle send path

[← docs map](INDEX.md)

A liquidation on Ethereum mainnet is won by paying the builder, not by tipping.
This page says what the code does, what each relay sees, and how to turn it on.

## Why

From `docs/COMPETITION-MAINNET.md` and the stored read-only receipt scan
`data/bundle-gas-mainnet-2026-12-21.json` (20 events and 14 unique winning
transactions, window blocks 26,408,300–26,624,300, read 2026-12-21 11:24:47 PST):

- The crossing and the win share one block in 10 of 20 events.
- 7 of 20 winners paid no priority fee. 3 of those paid 0.075–0.131 ETH straight
  to the block's fee recipient.
- Titan built 10 of 14 measured blocks.
- The 14 unique winning transactions have median gas used 622,971 (median per
  event 1,198,285) and maximum 7,691,214. Our bid floor was a flat 2,500,000.

## The five steps

1. **Arm.** When a hot account is inside the arming band, the keeper builds the
   liquidation call, estimates its gas for that route, and signs it. The
   signature is held with the block it was priced against. The nonce is read
   once, and the payment transaction uses the next one.
2. **Guard.** The gas bid is `max(estimate × 1.2, 650,000)`; the 650,000 floor
   is the unique-transaction median 622,971 rounded up to the next 50,000. An
   estimate that is absent, zero, or at or above the measured bound refuses the
   attempt. The bound is 9,229,457 gas: the observed maximum 7,691,214 plus 20%
   headroom (`ceil(7,691,214 × 12,000 / 10,000)`), all from
   `data/bundle-gas-mainnet-2026-12-21.json`. The signed gas is the padded number,
   never the flat 2,500,000. Before any signature, the parent block's fee recipient must be a valid address
   (`isAddress` and `getAddress`) and must not be zero; a malformed or zero
   recipient refuses the attempt.
3. **Bid.** The payment is 15% of the expected net profit, hard-capped at
   0.001 ETH. A bid above the cap is refused, not clamped, and a bid that leaves
   less than the contract's floor is refused too.
4. **Submit.** The liquidation and the payment are sent as one bundle to
   Flashbots and to Titan, in parallel, for the next block only. One relay
   failing is recorded as `FAILED` and does not stop the other.
5. **Record.** An audit line carries the target block, the nonce, the digest,
   the gas bid, the payment, the fee recipient, and each relay's answer. A
   receipt that lands fills in the block and the gas used. A bundle that no relay
   took releases the nonce and the keeper falls back to its own send.

## The checks before the post

The bundle path does not go through `act()`, so it runs the same shared fresh pre-send check (`preSendPreflight` in `src/bundle-preflight.ts`) that `src/execute.ts` runs before every `writeContract` and `src/keeper.ts` runs before the raw pre-signed `sendRawTransaction`, cheapest first, and posts nothing until every one passes:

| Check | Refusal code | What fails it |
| --- | --- | --- |
| Chain | `chain` | The RPC answers another chain, or the chain id cannot be read |
| Contract | `contract` | The payload is addressed to another address |
| Contract code | `contract-code` | `eth_getCode` is empty |
| Operator | `operator` | The signing key is not `operator()` |
| Nonce | `nonce` | The signed nonce is not the next one the chain reports |
| Gas | `gas` | The signer cannot pay the builder payment plus gas for both transactions |
| Simulation | `simulate` | `eth_call` of the signed call reverts at the target block |
| Lender capacity | `lender_capacity` | The chosen flash lender's live debt-asset balance is below the trade size when re-read after the simulation |

The gas check covers the whole bundle cost: the builder payment value plus
`(gasBid + 21,000) × maxFeePerGas` for the liquidation and the payment. A
signer who can pay execution gas alone is refused.

The lender-capacity check runs last, after the simulation, and re-reads only the
chosen lender's own live debt-asset balance before signing or posting. On the
normal and raw pre-signed sends the same helper throws
`send refused (code): reason` before any signature is broadcast. The direct
path skips the operator and lender-capacity checks because direct funding has no
operator role and takes no flash loan; live direct funding is refused by
`policy.requireFlashFunding: true`.

Each refusal writes one `bundle` audit event with the code, the block, the nonce,
the reason, the milliseconds of every check, the total, the slowest check, and
`accepted: false`. The relay is never contacted: the post is a callback that only
a passing record reaches.

The budget is 200 ms for the checks. A run over it sets `overBudget` and names the
slowest step, so a slow RPC is visible instead of being hidden in the total.

## What each relay sees

Both relays get the same JSON-RPC body (`eth_sendBundle`), the same signed
liquidation, and the same signed payment:

- the signed liquidation transaction, targeting the contract from the chain entry;
- the signed payment, a plain transfer to the fee recipient of the last block,
  with the bid as its value and no priority fee; the recipient is validated and
  checksummed, and zero or malformed values are refused before signing;
- `blockNumber`: the next block only. No `revertingTxHashes`, no simulation
  request, no account and no key.

Flashbots and Titan are permissionless: neither needs an account, a header or a
signature of its own.

## When a relay refuses

| Answer | Meaning | What the keeper does |
| --- | --- | --- |
| `accepted` | The relay took the bytes | Waits for the receipt, like any send |
| `refused` with a message | The relay answered with an error | Records the message, tries the other relay |
| `FAILED` | The post threw (timeout, DNS, HTTP error) | Records `FAILED`, tries the other relay |
| no relay accepted | Every relay answered refused or `FAILED` | Releases the nonce, uses the normal send path |

`accepted` is not a fill. Only the receipt says the block included it, and only
the receipt's `gasUsed` and the block's builder go in the record.

## The one key

`BUNDLE_SEND` is `false` by default. Turning it on arms the relay path for a live
keeper. With it off, every attempt uses the existing send path unchanged.

The numbers, all overridable: `BUNDLE_PROFIT_SHARE_BPS` (1500),
`BUNDLE_MAX_BID_WEI` (1000000000000000), `BUNDLE_GAS_BOUND` (9229457,
measured bound from `data/bundle-gas-mainnet-2026-12-21.json`), and
`BUNDLE_ABOVE_NET_USD` (1000, m341).

**m341 entry gate (Chenzo yes, 2026-12-24).** An entry whose net is above
`BUNDLE_ABOVE_NET_USD` (or `policy.bundleAboveNetUsd`, 1000) must use the
same-block bundle. The gate in `src/bundle.ts` (`bundleEntryGate`) runs in
`actOn` before the armed fast path and before any broadcast. With
`BUNDLE_SEND=false` or no pre-signed payload armed, the entry is refused with
rule `bundleRequired`: a skip audit line, a refused attempt and an alert, and no
plain send. Entries at or below the threshold are unchanged. See
`docs/audit/m341-chenzo-yes-2026-12-24.md`.

## The fork rehearsal

Two rehearsals, for two different questions.

`npm run fork:mainnet` asks whether the money path works against the deployed
contract: it forks mainnet, picks a real account from the watchlist, moves that
position under 1.00 with interest only, sends `liquidate` as the contract's own
operator, and reads the `Liquidated` event back. It prints the gas, the flash fee,
the slippage, the gross bonus and the owner's profit, then proves the send gate
refuses a wrong chain id, a destination not on the record, and an amount above
the balance. No key is read or printed: the operator is impersonated on the fork.
A run with no fork URL exits 1, so it can never be reported as a pass.

```bash
cd ~/aave-keeper-base && MAINNET_FORK_RPC_URL=https://ethereum-rpc.publicnode.com npm run fork:mainnet
```

The keeper rehearsal points the keeper at a local fork and turns the bundle path
on. No key is in the command, and the relays are the public permissionless ones,
so a rehearsal posts to them: keep it to a fork you control and expect the bundle
to be built and refused or dropped there.

```bash
cd ~/aave-keeper-base && BUNDLE_SEND=true CHAIN_ID=1 RPC_URL=http://127.0.0.1:8545 npm run keeper -- --once
```

## The phone command

```bash
cd ~/aave-keeper-base && git pull && BUNDLE_SEND=true CHAIN_ID=1 RPC_URL=https://ethereum-rpc.publicnode.com WS_RPC_URL=wss://ethereum-rpc.publicnode.com npm run keeper
```

## Never

- Turn it on with a key that is not the operator: the operator check runs first.
- Expect a bundle to be a fill. It is a submission, and the record says so.
- Raise the ceiling without a policy change and a test.
