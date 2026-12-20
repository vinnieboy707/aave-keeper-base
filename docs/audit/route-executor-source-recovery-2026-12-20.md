# RouteExecutor source recovery 2026-12-20: candidates and bytecode comparison

[← docs map](../INDEX.md)

Read-only source recovery for the Arbitrum One `RouteExecutor` at
`0x31837899Aa8e17a5EF802A17e86149216545D076`. No contract was deployed, no
transaction was sent, no explorer submission was made, no key or secret was read
or printed, no money moved and no live Supabase write was made. All times are
America/Los_Angeles (PST, UTC-8 on this date).

## 1. Fixed values from the verify plan

The values below are copied unchanged from
[the contract verify plan](contract-verify-plan-2026-12-20.md). They were not
recomputed or changed.

| Item | Value |
| --- | --- |
| Chain | Arbitrum One (42161) |
| Contract address | `0x31837899Aa8e17a5EF802A17e86149216545D076` |
| Deployed runtime bytes | `13436` |
| Deployed runtime keccak256 | `0x85d0ff3d545150cfd515f21e6e40fb569f313688687534cbbd6ef81deb7cb52a` |
| Compiler in live metadata | solc `0.8.24` (tail `64736f6c63430008180033`) |
| Deploy transaction | `0x393f3a92b97cfeeea8ae3f94897dda361eb91de6bf5d295ea4769ef42fe5ef67` |
| Deployer and live `owner()` | `0xbdf5cC5F73e81E5BE2d495f04BAc1A864372407a` |
| Deploy block and nonce | `527701563` (`0x1f74163b`), nonce `819` (`0x333`) |
| Deploy input | `14020` bytes = `13892` creation bytes + `128` constructor argument bytes |
| Constructor arguments | four ABI address words (128 bytes): `0x794a61358D6845594F94dc1DB02A252b5b4814aD`, `0xBA12222222228d8Ba445958a75a0704d566BF2C8`, `0x6c247b1F6182318877311737BaC0844bAa518F5e`, `0x360E68faCcca8cA495c1B759Fd9EEe466db9FB32` |

A fresh read-only `eth_getCode` at `latest` from
`https://arbitrum-one-rpc.publicnode.com` returned `13436` bytes and the same
keccak256 `0x85d0ff3d545150cfd515f21e6e40fb569f313688687534cbbd6ef81deb7cb52a`.
A read-only `eth_getTransactionByHash` for the deploy transaction returned the
same deployer, block, nonce and `14020`-byte input; the block timestamp is
`2026-11-26T10:30:11.000Z`.

The first repo commit that contains any `FlashLiquidator.sol` is `b45ba7b`,
dated `2026-12-05`. The Arbitrum deploy is dated `2026-11-26`, nine days before
the first contract commit in this repository.

## 2. Candidate search

### 2.1 Local git history

`git log --all -S RouteExecutor` and the file history of
`contracts/FlashLiquidator.sol` were checked across all branches. Six commits
contain a `contract RouteExecutor` source definition, all in
`contracts/FlashLiquidator.sol` with `pragma solidity ^0.8.24;`:

| Commit | Date | Constructor arguments in repo ABI |
| --- | --- | --- |
| `66d4776` | 2026-12-07 | 10 |
| `b6d20ea` | 2026-12-10 | 10 |
| `d2fd66a` | 2026-12-10 | 10 |
| `1567840` | 2026-12-10 | 10 |
| `d50f872` | 2026-12-11 | 10 |
| `1255b43` | 2026-12-19 | 10 |

No `contract RouteExecutor` exists with a four-argument constructor in the
repository history. The only solc `0.8.24` version with a four-argument
constructor is `32667e8` (`contract FlashLiquidator`, constructor
`(address vault_, address pool_, address router_, address owner_)`). Its runtime
is `5007` bytes, not `13436`, and its fourth argument is `owner_`, not the live
fourth address. Other solc `0.8.24` versions contain only `FlashLiquidator` with
3, 5, 7 or 10 constructor arguments.

### 2.2 GitHub repository check

`GET https://api.github.com/repos/vinnieboy707/chronos-arb-contracts` returned
HTTP `404` with body `{"message":"Not Found","documentation_url":"https://docs.github.com/rest/repos/repos#get-a-repository","status":"404"}`.
The recursive tree fetch for the same repository returned HTTP `404` with the
same `Not Found` error. This fetch is **FAILED**: the repository is not publicly
readable under that name. The public repository list for user `vinnieboy707`
also has no repository named `chronos-arb-contracts`, and no `RouteExecutor` or
equivalent executor source was returned by the API check.

## 3. Compilation and bytecode comparison

Each candidate was compiled from its git blob with `solc-js` version
`0.8.24+commit.e11b9ed9`, `evmVersion: "cancun"`, optimizer enabled, runs `200`
and `10000`, once with default metadata and once with
`metadata.bytecodeHash: "none"`. For each setting, the compiled runtime was
compared byte-for-byte with the live `13436`-byte runtime, both raw and after
metadata stripping (the final 2-byte CBOR length and the CBOR body removed).
Live runtime is `13436` bytes raw and `13383` bytes metadata-stripped.

`NO` means no exact match. `First diff` is the 0-based byte offset of the first
difference; every candidate and every setting differs at byte offset `2`
(live `0x608080604052...`; candidates `0x6080604052...`). Metadata stripping
also differs at offset `2` for every candidate.

| Commit | Date | File | Pragma | Contract | Ctor args | 200/default | 10000/default | 200/no-meta | 10000/no-meta | Match | First diff |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| `b20a393` | 2026-12-05 | `contracts/FlashLiquidator.sol` | `pragma solidity ^0.8.24;` | `FlashLiquidator` | 3 | 5007 | 6233 | 4966 | 6192 | NO | 2 |
| `b45ba7b` | 2026-12-05 | `contracts/FlashLiquidator.sol` | `pragma solidity ^0.8.24;` | `FlashLiquidator` | 3 | 5007 | 6233 | 4966 | 6192 | NO | 2 |
| `cca0ed2` | 2026-12-06 | `contracts/FlashLiquidator.sol` | `pragma solidity ^0.8.24;` | `FlashLiquidator` | 5 | 6711 | 8427 | 6670 | 8386 | NO | 2 |
| `5712962` | 2026-12-06 | `contracts/FlashLiquidator.sol` | `pragma solidity ^0.8.24;` | `FlashLiquidator` | 5 | 6770 | 8524 | 6729 | 8483 | NO | 2 |
| `66d4776` | 2026-12-07 | `contracts/FlashLiquidator.sol` | `pragma solidity ^0.8.24;` | `FlashLiquidator` | 7 | 7364 | 9056 | 7323 | 9015 | NO | 2 |
| `490ef54` | 2026-12-07 | `contracts/FlashLiquidator.sol` | `pragma solidity ^0.8.24;` | `FlashLiquidator` | 7 | 7364 | 9056 | 7323 | 9015 | NO | 2 |
| `c5dce35` | 2026-12-07 | `contracts/FlashLiquidator.sol` | `pragma solidity ^0.8.24;` | `FlashLiquidator` | 5 | 7364 | 9056 | 7323 | 9015 | NO | 2 |
| `537f581` | 2026-12-07 | `contracts/FlashLiquidator.sol` | `pragma solidity ^0.8.24;` | `FlashLiquidator` | 5 | 7312 | 9004 | 7271 | 8963 | NO | 2 |
| `bcb908e` | 2026-12-07 | `contracts/FlashLiquidator.sol` | `pragma solidity ^0.8.24;` | `FlashLiquidator` | 5 | 7312 | 9004 | 7271 | 8963 | NO | 2 |
| `78af432` | 2026-12-07 | `contracts/FlashLiquidator.sol` | `pragma solidity ^0.8.24;` | `FlashLiquidator` | 5 | 8144 | 10192 | 8103 | 10151 | NO | 2 |
| `69de310` | 2026-12-07 | `contracts/FlashLiquidator.sol` | `pragma solidity ^0.8.24;` | `FlashLiquidator` | 5 | 7511 | 9553 | 7470 | 9512 | NO | 2 |
| `62b7780` | 2026-12-07 | `contracts/FlashLiquidator.sol` | `pragma solidity ^0.8.24;` | `FlashLiquidator` | 5 | 7270 | 9274 | 7229 | 9233 | NO | 2 |
| `e1d987f` | 2026-12-07 | `contracts/FlashLiquidator.sol` | `pragma solidity ^0.8.24;` | `FlashLiquidator` | 3 | 5787 | 7363 | 5746 | 7322 | NO | 2 |
| `66d4776` | 2026-12-07 | `contracts/FlashLiquidator.sol` | `pragma solidity ^0.8.24;` | `RouteExecutor` | 10 | 15745 | 17983 | 15704 | 17942 | NO | 2 |
| `1567840` | 2026-12-10 | `contracts/FlashLiquidator.sol` | `pragma solidity ^0.8.24;` | `FlashLiquidator` | 7 | 7624 | 9465 | 7583 | 9424 | NO | 2 |
| `b6d20ea` | 2026-12-10 | `contracts/FlashLiquidator.sol` | `pragma solidity ^0.8.24;` | `FlashLiquidator` | 7 | 7364 | 9056 | 7323 | 9015 | NO | 2 |
| `d2fd66a` | 2026-12-10 | `contracts/FlashLiquidator.sol` | `pragma solidity ^0.8.24;` | `FlashLiquidator` | 7 | 7364 | 9056 | 7323 | 9015 | NO | 2 |
| `b6d20ea` | 2026-12-10 | `contracts/FlashLiquidator.sol` | `pragma solidity ^0.8.24;` | `RouteExecutor` | 10 | 20693 | 23377 | 20652 | 23336 | NO | 2 |
| `d2fd66a` | 2026-12-10 | `contracts/FlashLiquidator.sol` | `pragma solidity ^0.8.24;` | `RouteExecutor` | 10 | 21377 | 24232 | 21336 | 24191 | NO | 2 |
| `1567840` | 2026-12-10 | `contracts/FlashLiquidator.sol` | `pragma solidity ^0.8.24;` | `RouteExecutor` | 10 | 23392 | 26630 | 23351 | 26589 | NO | 2 |
| `d50f872` | 2026-12-11 | `contracts/FlashLiquidator.sol` | `pragma solidity ^0.8.24;` | `FlashLiquidator` | 7 | 7664 | 9530 | 7623 | 9489 | NO | 2 |
| `d50f872` | 2026-12-11 | `contracts/FlashLiquidator.sol` | `pragma solidity ^0.8.24;` | `RouteExecutor` | 10 | 23392 | 26630 | 23351 | 26589 | NO | 2 |
| `32667e8` | 2026-12-13 | `contracts/FlashLiquidator.sol` | `pragma solidity ^0.8.24;` | `FlashLiquidator` | 4 | 5007 | 6233 | 4966 | 6192 | NO | 2 |
| `1255b43` | 2026-12-19 | `contracts/FlashLiquidator.sol` | `pragma solidity ^0.8.24;` | `FlashLiquidator` | 7 | 7664 | 9530 | 7623 | 9489 | NO | 2 |
| `1255b43` | 2026-12-19 | `contracts/FlashLiquidator.sol` | `pragma solidity ^0.8.24;` | `RouteExecutor` | 10 | 23392 | 26630 | 23351 | 26589 | NO | 2 |

**Exact match: NO for every candidate.** No candidate build has the live
`13436`-byte runtime, and every candidate differs at byte offset `2` before any
metadata, immutable or constructor-argument comparison.

## 4. Result and the gap

**We cannot verify the Arbitrum `RouteExecutor` source today.** No candidate in
this repository history or the checked GitHub API source matches the deployed
runtime bytecode.

What is still missing:

- The exact solc `0.8.24` source of a contract with runtime length `13436` and a
  four-argument constructor, compiled with the original optimizer settings.
- The original build input or build folder from the deploy on `2026-11-26`,
  which is before the first `FlashLiquidator.sol` commit in this repo
  (`2026-12-05`).
- A publicly readable `vinnieboy707/chronos-arb-contracts` repository: the
  GitHub API returns `404 Not Found` for that name.

No valid `forge verify-contract` command can be given for
`0x31837899Aa8e17a5EF802A17e86149216545D076` today. The current
`contracts/FlashLiquidator.sol:RouteExecutor` is a ten-argument, `23,392`-byte
solc `0.8.24` runtime build and does not match; do not submit it.

Cheapest way to close the gap:

1. Ask Chenzo for the original build folder or source file used by the deployer
   `0xbdf5cC5F73e81E5BE2d495f04BAc1A864372407a` on `2026-11-26` (solc
   `0.8.24`, four-argument constructor).
2. If the build folder is not available, recover it from the deployer's machine
   or the original project folder used before the contract was added to this
   repository on `2026-12-05`.
3. Once the source and build settings are available, compile it with solc
   `0.8.24`, compare its runtime to the fixed `13436`-byte runtime above, and
   only then build the final `forge verify-contract` command.

## 5. Checks and record

This document was added and its row was added to `docs/INDEX.md`. The checked
commands were `npm run check:docs`, `npm run check:index` and
`npm run typecheck`; their exit codes are recorded in the handoff message and
must be all `0` for this record to be valid.
