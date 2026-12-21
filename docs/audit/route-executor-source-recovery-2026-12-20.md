# RouteExecutor source recovery 2026-12-20: authenticated GitHub search and bytecode comparison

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
`2026-11-26T10:30:11.000Z`. The first 13,892 bytes of that input match the
published `2.9.30` creation bytecode exactly (below).

The first repo commit that contains any `FlashLiquidator.sol` is `b45ba7b`,
dated `2026-12-05`. The Arbitrum deploy is dated `2026-11-26`, nine days before
the first contract commit in this repository. The earliest contract source in
`vinnieboy707/chronos-arb-contracts` is dated `2026-12-07`.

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

### 2.2 Authenticated GitHub search: `vinnieboy707/chronos-arb-contracts`

The earlier unauthenticated request returned HTTP `404 Not Found`. With the
authenticated GitHub API (`Authorization` header from the project secret), the
same endpoint returned HTTP `200`:

| API result | Value |
| --- | --- |
| Repository | `vinnieboy707/chronos-arb-contracts` |
| Visibility | private |
| Default branch | `main` |
| Latest push | `2026-12-19T17:29:36Z` |
| Branches | 7 |
| Unique commits across all branches | 28 |
| Earliest commit | `fd87260` (2026-12-07, Initial commit) |
| Latest commit | `5add953` (2026-12-19, merge of PR 3) |

Branches returned by the authenticated API:

| Branch | Head |
| --- | --- |
| `main` | `5add953795858df0b1cb971240e7e107f5a07f75` |
| `claude/executor-v4` | `3f46b769c21a2b30c892d60dd5b93490f87e79bf` |
| `claude/v4-audit-fixes` | `010d14a65b57dc7ba0de4a79ffdb8bb1631ad38a` |
| `deploy/two-key-procedure` | `ab694228d69c0837fd15f1bff017e4704d4b7888` |
| `lenders/all-arbitrum` | `484ebfe41fb8195496b9085f0ebe6eae136ebee7` |
| `chore/no-gaps-2026-12-13` | `14b70300930fea58437a127a45ad5b9fc3c2213f` |
| `race/allowlist-pancake-dromos` | `3b01dff9c5187a8cac686047da1eff61c36c9f08` |

Every branch commit tree was read. All 35 unique non-library Solidity blobs
were read and scanned: **0 contain `RouteExecutor`**. No file or symbol named
`RouteExecutor` exists in the repository. The executor source files are:

| Path | Unique blob(s) | Pragma | Contract | Constructor |
| --- | --- | --- | --- | --- |
| `drive-original/ChronosFlashArb.sol` | `bf0fe250` | `pragma solidity 0.8.24;` | `ChronosFlashArb` | `(address pool)` (1 address) |
| `src/ChronosFlashArbV4.sol` | 7 blobs: `4219a9b9`, `1b521938`, `ba89fc6a`, `0fd7bb4d`, `8d3a78b7`, `ed4fdaf3`, `09d72bad` | `pragma solidity 0.8.24;` | `ChronosFlashArbV4` | `(address aavePool, address balancerVault, address morpho, address v4PoolManager, address initialOwner, address initialOperator)` (6 addresses) |

`docs/EXECUTOR.md` on `main` identifies the live executor at
`0x31837899Aa8e17a5EF802A17e86149216545D076` as **`ChronosFlashArbV2`** and says
the source lives in `chronos-console` at
`ingest/chronos-console/contract/ChronosFlashArbV2.sol`. That repository was
then checked through the same authenticated API.

### 2.3 Linked executor source: `vinnieboy707/chronos-console`

`vinnieboy707/chronos-console` is public (`private: false`) with default branch
`main`. The live contract source path has these commits:

| Commit | Date | Message | V2 source bytes | V2 source sha256 |
| --- | --- | --- | --- | --- |
| `fec570901ddb79c94ccab3670dbf29b490dce95b` | 2026-11-27 | Chronos 2.9.21 + API pacer: sealed console, handoff, tooling | `25297` | `27f8b20fb22d4c9874f01f0f1ed6482bf1d50568b5b7100619a249a296fd7701` |
| `1bb7dca589ba6fd3a41293dbe4d04807c4ec2d71` | 2026-11-30 | Ask the V2 pair for its own output instead of trusting a factory fee | `26172` | `0014456d739da9b5918c5c7db44f01aaad5537091ce0d20338cccc9388ca06af` |

The artifact `ingest/chronos-console/contract/ChronosFlashArbV2.json` at
`0a3fee8b4d67dbb94a22f40cd9e41fe279bfce4c` (2.9.29) and at
`07e8047d1faa009febd2ea424c1ac8619a5d08ad` (2.9.31) records the pre-pair-fix
build: `deployedSizeBytes` `13436`, `sourceSha256`
`27f8b20fb22d4c9874f01f0f1ed6482bf1d50568b5b7100619a249a296fd7701`,
`openzeppelinContracts` `5.4.0`, `settings` optimizer enabled `200` runs,
`viaIR` true, `evmVersion` `paris`, and `bytecodeSha256`
`64d71629e869b62031f22cce6386c713cddcdedc391833638de4c323d9345c58`.
Commit `4527de8af377a00750c5aff55b97a2e4ccc858aa` (2026-12-04) records that the
deployed runtime is the `2.9.30` build and that the later pair-fee fix
(`2.9.36`) is `197` bytes larger.

The published `2.9.30` creation bytecode is `13892` bytes. It equals the first
`13892` bytes of the live deploy transaction input exactly
(`artifact_prefix_match = true`, first difference none). The remaining `128`
bytes of the transaction input are the four constructor address words in the
fixed table above, in the order `(aavePool, balancerVault, morpho,
v4PoolManager)`. The live runtime metadata tail is:

```text
a26469706673582212203fd2f18535f79e40fe9a7d0a1338cfe77f6fe0f3fc47bd9defacaef425c522b564736f6c63430008180033
```

That tail equals the published `2.9.30` artifact metadata tail.

## 3. Compilation and bytecode comparison

### 3.1 Local repo history candidates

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

**Exact match: NO for every local candidate.** No candidate build has the live
`13436`-byte runtime, and every candidate differs at byte offset `2` before any
metadata, immutable or constructor-argument comparison.

### 3.2 GitHub `ChronosFlashArbV2.sol` candidates

The two V2 source versions were compiled with `solc-js` version
`0.8.24+commit.e11b9ed9`, OpenZeppelin Contracts `5.4.0`, `viaIR: true`,
`evmVersion: "paris"`, optimizer enabled at runs `200` and `10000`, with default
metadata and with `metadata.bytecodeHash: "none"`. The `2.9.30` settings come
from the published artifact (`optimizer 200`, `viaIR true`, `paris`). The four
constructor words above were used to fill the 14 immutable references emitted
by solc: `POOL` at 3 runs, `VAULT` at 5 runs, `MORPHO` at 3 runs and `V4` at 3
runs.

`Raw first diff` and `Stripped first diff` compare the compile directly with the
live runtime before immutable fill. `After immutables first diff` compares the
runtime with all four constructor addresses filled in. `After immutables
stripped` compares only the code after metadata removal.

| Source | Runs | Metadata | Runtime bytes | Raw match | Raw first diff | Stripped first diff | After immutables first diff | After immutables stripped | Verdict |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| `2.9.30` pre-fix (`0a3fee8`/`07e8047`, sha256 `27f8...`) | 200 | default | `13436` | NO | `827` | `827` | `13393` | YES | NO on full raw bytes; only code matches after immutable fill, metadata digest differs |
| `2.9.30` pre-fix | 10000 | default | `15232` | NO | `36` | `36` | `36` | NO | NO |
| `2.9.30` pre-fix | 200 | no-meta | `13395` | NO | `827` | `827` | `13383` | YES | NO on full raw bytes; metadata body is absent |
| `2.9.30` pre-fix | 10000 | no-meta | `15191` | NO | `36` | `36` | `36` | NO | NO |
| `2.9.36` pair-fix (`1bb7dca`/`4527de8`, sha256 `0014...`) | 200 | default | `13633` | NO | `36` | `36` | `36` | NO | NO |
| `2.9.36` pair-fix | 10000 | default | `15457` | NO | `36` | `36` | `36` | NO | NO |
| `2.9.36` pair-fix | 200 | no-meta | `13592` | NO | `36` | `36` | `36` | NO | NO |
| `2.9.36` pair-fix | 10000 | no-meta | `15416` | NO | `36` | `36` | `36` | NO | NO |

For the `2.9.30` source at runs `200` with default metadata, the compiled
runtime has `13436` bytes and the same executable code as live after the 14
immutable slots are filled. The full raw bytecode still differs at byte offset
`13393` inside the metadata tail; the compiled metadata digest is not the live
digest. The compiled runtime after immutable fill has keccak256
`0x520975c5b6482c7ec7e1d876f2b65215bc4f6f6c078dd8ed5bab5bcce6e89bd2`, while
live is `0x85d0ff3d545150cfd515f21e6e40fb569f313688687534cbbd6ef81deb7cb52a`.
Tested source keys (`ChronosFlashArbV2.sol`, `contract/ChronosFlashArbV2.sol`,
`contracts/v2/ChronosFlashArbV2.sol`, `ingest/chronos-console/contract/ChronosFlashArbV2.sol`,
and `src/ChronosFlashArbV2.sol`) all gave the same executable code and a
different metadata digest.

The published `2.9.30` creation artifact itself is stronger than the fresh
compile: its creation bytecode is `13892` bytes and matches the first `13892`
bytes of the deploy transaction input exactly, including its metadata tail.
That proves the on-chain creation bytecode is the published `2.9.30` build.

### 3.3 Other GitHub executor candidates

`drive-original/ChronosFlashArb.sol` and the current `src/ChronosFlashArbV4.sol`
were compiled with `solc-js` `0.8.24`, OpenZeppelin `5.4.0`, `viaIR: true`,
`evmVersion: "cancun"`.

| Source | Runs | Metadata | Runtime bytes | Constructor args | Match | First diff |
| --- | --- | --- | --- | --- | --- | --- |
| `chronos-arb-contracts` `drive-original/ChronosFlashArb.sol` (`bf0fe250`) | 200 | default | `5948` | 1 address | NO | `13` |
| `drive-original/ChronosFlashArb.sol` | 10000 | default | `6987` | 1 address | NO | `13` |
| `drive-original/ChronosFlashArb.sol` | 200 | no-meta | `5907` | 1 address | NO | `13` |
| `drive-original/ChronosFlashArb.sol` | 10000 | no-meta | `6946` | 1 address | NO | `13` |
| `chronos-arb-contracts` `src/ChronosFlashArbV4.sol` main (`09d72bad`) | 200 | default | `24907` | 6 addresses | NO | `2` |

The other six unique `ChronosFlashArbV4` blobs in the commit history
(`4219a9b9`, `1b521938`, `ba89fc6a`, `0fd7bb4d`, `8d3a78b7`, `ed4fdaf3`) all
have the same six-address constructor and are not four-argument `13436`-byte
candidates. No GitHub candidate except `ChronosFlashArbV2` has a four-argument
constructor.

## 4. Result and the gap

**The live Arbitrum `RouteExecutor` source is identified as
`ChronosFlashArbV2.sol` in `vinnieboy707/chronos-console`, from the `2.9.30`
build.** The `RouteExecutor` name itself does not exist in the private
`vinnieboy707/chronos-arb-contracts` repository; that repository contains only
`ChronosFlashArb` (1 constructor argument) and `ChronosFlashArbV4` (6
constructor arguments).

What matches today:

- The published `2.9.30` artifact's creation bytecode (`13892` bytes) matches the
  live deploy transaction input prefix byte-for-byte, including metadata.
- The `2.9.30` source compiles to `13436` bytes; after filling the 14 immutable
  slots from the four live constructor words, all code bytes match live
  (`metadata` stripped). The source version is pre-pair-fix; the later `2.9.36`
  pair-fix source is `13633` bytes and does not match.
- The four live constructor arguments are exactly
  `(aavePool, balancerVault, morpho, v4PoolManager)`.

What is still missing:

- A fresh source compile that reproduces the live metadata digest, and therefore
  the exact full runtime keccak256
  `0x85d0ff3d545150cfd515f21e6e40fb569f313688687534cbbd6ef81deb7cb52a`. The
  current fresh compile matches all non-metadata code after immutable fill but
  has a different metadata tail at byte `13393` for every tested source path.
- The original `2.9.30` standard JSON input (source path and any remappings used
  for OpenZeppelin imports) if Arbiscan requires the exact metadata hash. The
  published `chronos-console-2.9.30.tgz` build input or the deployer machine
  would close this gap.

No final `forge verify-contract` command should be run yet. A candidate command,
once the exact metadata input is confirmed, would use
`ingest/chronos-console/contract/ChronosFlashArbV2.sol:ChronosFlashArbV2`,
compiler `0.8.24`, optimizer runs `200`, `viaIR`, `evmVersion` `paris`, and the
four constructor addresses above. Do not submit the current
`contracts/FlashLiquidator.sol:RouteExecutor`: it is a ten-argument, `23,392`-byte
`0.8.24` build and does not match.

## 5. Checks and record

This document was updated and its row was updated in `docs/INDEX.md`. The
checked commands were `npm run check:docs`, `npm run check:index` and
`npm run typecheck`; their exit codes are recorded in the handoff message and
must be all `0` for this record to be valid.
