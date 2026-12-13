# The pre-signed bundle send path

[← docs map](INDEX.md)

A liquidation on Ethereum mainnet is won by paying the builder, not by tipping.
This page says what the code does, what each relay sees, and how to turn it on.

## Why

From `docs/FRONTRUN.md` and `docs/COMPETITION-MAINNET.md`, measured over 20
events to 2026-12-13:

- The crossing and the win share one block in 10 of 20 events.
- 7 of 20 winners paid no priority fee. 3 of those paid 0.075–0.131 ETH straight
  to the block's fee recipient.
- Titan built 10 of 14 measured blocks.
- The winners' median gas used is 622,971. Our bid floor was a flat 2,500,000.

## The five steps

1. **Arm.** When a hot account is inside the arming band, the keeper builds the
   liquidation call, estimates its gas for that route, and signs it. The
   signature is held with the block it was priced against. The nonce is read
   once, and the payment transaction uses the next one.
2. **Guard.** The gas bid is `max(estimate × 1.2, 650,000)`. An estimate that is
   absent, zero, or at or above the measured bound refuses the attempt. The
   signed gas is the padded number, never the flat 2,500,000.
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

## What each relay sees

Both relays get the same JSON-RPC body (`eth_sendBundle`), the same signed
liquidation, and the same signed payment:

- the signed liquidation transaction, targeting the contract from the chain entry;
- the signed payment, a plain transfer to the fee recipient of the last block,
  with the bid as its value and no priority fee;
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
`BUNDLE_MAX_BID_WEI` (1000000000000000), `BUNDLE_GAS_BOUND` (2500000).

## The phone command

```bash
cd ~/aave-keeper-base && git pull && BUNDLE_SEND=true CHAIN_ID=1 RPC_URL=https://ethereum-rpc.publicnode.com WS_RPC_URL=wss://ethereum-rpc.publicnode.com npm run keeper
```

## Never

- Turn it on with a key that is not the operator: the operator check runs first.
- Expect a bundle to be a fill. It is a submission, and the record says so.
- Raise the ceiling without a policy change and a test.
