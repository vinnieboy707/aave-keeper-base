# Allowing the swap paths on mainnet

[← docs map](INDEX.md)

The contract accepts a swap only on a path the owner has allowed. On chain 1 the
keeper read `allowedPath` sixteen times and got `false` sixteen times at that
read, so every real liquidation would have reverted at the swap. This step turns
them on. m185 added a seventeenth label, `weETH → WETH, 0.05%`, behind the
off-by-default `WEETH_DEEPER_POOL` flag; it is also listed here when built.

It signs with the **owner key**, which is why it is not run for you: that key
lives on Chenzo's phone.

**m341 (Chenzo yes, 2026-12-24).** The weETH/WETH 0.05% mainnet path is
approved. The exact owner transaction is prepared, not sent, in
`src/mainnet-allowlist.ts` and shown in
`docs/audit/m341-chenzo-yes-2026-12-24.md`: chain 1, target
`0xeD36Fb8eb38804bf3E9685aeEc9190E36BDeC0Fa`, owner
`0xbdf5cC5F73e81E5BE2d495f04BAc1A864372407a`, function
`setPathAllowed(path, true)`, path bytes
`0xcd5fe23c85820f7b72d0926fc9b05b43e359b7ee0001f4c02aaa39b223fe8d0a0e5c4f27ead9083c756cc2`,
hash `0x5296d07cd11429d2b68bb34ec385f534f0ec32268b828a10fb28a208aba50a9e`. The
Base `spec/keeper.spec.json` row stays `allowed: false` and its mainnet note
stays pending until the owner sends the transaction.

## Blocked pool: cbBTC/WETH 1% (2026-12-23)

The cbBTC/WETH 1% mainnet path is **blocked**, not deleted: the recorded
cbBTC/WETH 1% pool in `data/ethereum-venue-fees-2026-12-21.json` read `liquidity()` = 0 at block
26692909 on `mainnet.gateway.tenderly.co` (read 2026-12-23 03:51:46 PST) and
block 26692913 on `eth-mainnet.public.blastapi.io` (read 2026-12-23 03:52:28
PST), and its $100 quote reverted `Unexpected error`. The path label stays in
`SWAP_PATHS`. The owner step and the keeper now read live pool liquidity before
planning, and `sendSwapPathFor`/`swapPathFor` read it again before send,
including a path the opportunity already carries; zero or a failed read drops
the path with the pool and block named (see `src/pool-liquidity.ts`). The route
returns by itself when a fresh `liquidity()` read is above 0. Audit:
`docs/audit/m311-cbbtc-weth-1pct-zero-liquidity-2026-12-23.md`.

## What runs, and in what order

1. **The chain.** `CHAIN_ID` picks the chain entry (`8453` or `1`). The RPC must
   answer as that id or the step refuses, naming both.
2. **The contract.** The address comes from the chain entry's
   `flashLiquidator`; it must have code.
3. **The owner.** `owner()` is read from the contract.
4. **The reserves.** On chain 1, `getReservesList()` on the Aave pool gives the
   token addresses. For each one the step reads `symbol()` and `decimals()` and
   refuses a token with no code. No address is copied from a document.
5. **The paths.** Each of the keeper's seventeen `SWAP_PATHS` labels (sixteen
   plus the m185 mainnet-only `weETH → WETH, 0.05%` entry) names its symbols;
   the chain read supplies the addresses. A symbol with no mainnet reserve is
   dropped with its reason, and a fee tier with no live Uniswap V3 pool is
   dropped with its reason. A token read that fails prints `FAILED <token> —
   <reason>` for every failure, then the step exits 1 before any key read or
   send. No partial path list is sent.
6. **The pending set.** `allowedPath(keccak256(path))` is read for every path.
   A path already allowed is not sent again.
7. **The key.** From `OWNER_KEY`, then the owner keystore
   (`OWNER_KEYSTORE_FILE`, default `~/.config/aave-keeper/owner-keystore.json`
   written once by `keeper save-owner-keystore`), then a hidden prompt. The
   key must be `owner()`, and must agree with `OWNER_ADDRESS` when that is set.
8. **The gas.** Every pending send is estimated, the fee is read with
   `estimateFeesPerGas`, the total gas is priced at the pinned `maxFeePerGas`,
   and the owner's balance must cover it. A failed fee estimate, a missing fee
   field or a failed balance read refuses loudly.
9. **The sends.** One `setPathAllowed(path, true)` per pending path, each
   carrying the pinned `maxFeePerGas` and `maxPriorityFeePerGas`, each receipt
   checked.
10. **The read back.** Every path is read again from the contract. A refused
    path is a failure, not a note.

`--dry-run` stops after step 8 and prints what it would send. Sending needs
`--confirm`; without it the step is a dry run, and `DRY_RUN=true` wins over
`--confirm`.

## The keeper builds the same list

The keeper does not use the Base `SWAP_PATHS` addresses on another chain. At
startup it builds this chain's paths through `src/chain-paths.ts`: the pool's
reserve list supplies the token addresses, each token is checked for code and read
for `symbol()`/`decimals()`, and each hop must have a live Uniswap V3 pool at its
fee tier. `npm run allow:paths` calls the same function, so the two produce
identical bytes and hashes.

The build is kept in memory for the process and in `state/swap-paths.json` for
the next process, keyed by chain, contract and block with a six-hour expiry. The
start logs `swap path build {"source":"file"}` when the file was used and
`{"source":"fresh"}` when the keeper rebuilt. A stale, future, mismatched or
broken file is refused with the reason and the keeper rebuilds; it never starts
from an empty plan.

A path that can be built but is not allowed on the contract now stops the keeper
with the path named, instead of starting and taking nothing.

## One Base path, dropped on purpose

`USDbC → WETH, 0.05%` is Base only. USDbC is not a reserve on chain 1, so the
step drops it with that reason every time. Do not add it as a mainnet path: the
token does not exist there to be verified.

## The owner key, and only the owner key

`setPathAllowed` is owner-only. This step reads the owner key from `OWNER_KEY`,
then the owner keystore (`OWNER_KEYSTORE_FILE` plus its password; the default is
`~/.config/aave-keeper/owner-keystore.json` from `keeper save-owner-keystore`),
then a hidden prompt. It never reads `PRIVATE_KEY`, `DEPLOY_KEY`, the keeper
keystore or the deploy keystore: an operator key cannot do this job, so trying
one is a refusal that looks like a bug. The bug at 23:40 on 13 Dec 2026 was that
fallback.

The hidden prompt reads with echo off and removes Termux bracketed-paste markers
and control characters, so a pasted key arrives clean. `keeper allow-paths`
prepares the key first: if the saved keystore exists it asks only for its
password; if no key is available it asks for the key at the same safe prompt.

The address is compared with `owner()` before anything is signed, and with
`OWNER_ADDRESS` when that is set. The step prints where the key came from —
`OWNER_KEY`, `the keystore` or `the hidden prompt` — and never the key.

## The two phone commands

`keeper allow-paths` runs on chain 1 with the baked mainnet env.

Dry run: read, verify, estimate, sign nothing.

```bash
keeper allow-paths --dry-run
```

The real run. It needs `--confirm`: the owner key comes from the saved owner
keystore (password prompt), `OWNER_KEY` in the phone environment, or the hidden
prompt. It is in neither line.

```bash
keeper allow-paths --confirm
```

## What each refusal means

| Refusal | Meaning | Fix |
| --- | --- | --- |
| `the RPC reports chain N, expected M` | Wrong endpoint | Set `RPC_URL` for the chain in `CHAIN_ID` |
| `no contract code at 0x…` | Wrong address for this chain | Check `FLASH_LIQUIDATOR` against the chain entry |
| `the key … but the contract owner is …` | The key is not the owner | Use the owner key |
| `but OWNER_ADDRESS is …` | The key and the configured owner disagree | Set `OWNER_ADDRESS` or use the right key |
| `holds N wei, but M wei of estimated gas` | The owner cannot pay at the pinned `maxFeePerGas` | Fund the owner |
| `fee estimate failed` or `balance read failed` | The fee or balance read did not answer | Fix the RPC and re-run; nothing was signed |
| `has no code on this chain` | A reserve address answered no code | A failed read; the step exits 1 and nothing is signed or sent |
| `N path check(s) FAILED` | One or more token reads failed while building the paths | Fix the RPC or the token and re-run; the step exits 1 before any key read or send |
| `no live Uniswap V3 pool` | The fee tier does not exist | The path is dropped, not sent |
| `N of M path(s) are still refused` | The chain did not take the send | Read the line above and re-run |

## What it costs

The step sends one transaction per pending path. The dry run prints the total
gas, the fee it used, and the cost in ETH and in dollars from the chain's own
Aave oracle. Nothing here is a fixed rate.

## Never

- Put the owner key in a command line, a file in this tree, or this page.
- Run it with a key that is not `owner()`.
- Call the step done from the receipts: only the read back decides.
