# Etherscan source verification for the mainnet FlashLiquidator

[← docs map](../INDEX.md)

This page holds the exact material to submit the source of the live Ethereum
mainnet contract to Etherscan. **Nothing has been submitted and no API key was
used, read or stored.**

## Contract and compiler

| Item | Value |
| --- | --- |
| Contract address | `0xeD36Fb8eb38804bf3E9685aeEc9190E36BDeC0Fa` |
| Chain | Ethereum mainnet, chain id `1` |
| Contract name | `contracts/FlashLiquidator.sol:FlashLiquidator` |
| Source | `contracts/FlashLiquidator.sol` |
| Compiler | `v0.8.26+commit.8a97fa7a` |
| Optimizer | enabled, `200` runs |
| EVM version | `cancun` |
| Licence | MIT (`licenseType` `3`) |
| Standard JSON input | [flash-liquidator.standard-input.json](flash-liquidator.standard-input.json) |
| Keyless check | [check-source.mjs](check-source.mjs) |

The compiler version and optimizer settings match `foundry.toml` and the pinned
`solc` package in `package.json`. The Standard JSON input contains the current
`contracts/FlashLiquidator.sol` byte-for-byte and compiles with `0` errors and
`0` warnings. The compiler and source check were read on 2026-12-19 at
02:54:21 PST (10:54:21 UTC) with the local `solc` 0.8.26 package.

## Constructor arguments, in order

Seven arguments, ABI-encoded as 224 bytes (448 hex characters):

| # | Type | Name | Value |
| --- | --- | --- | --- |
| 1 | `address` | `owner` | `0xbdf5cC5F73e81E5BE2d495f04BAc1A864372407a` |
| 2 | `address` | `operator` | `0x7e0E77002DDb8482707086F9e3d97c8F9cd1350f` |
| 3 | `address` | `vault` | `0xBA12222222228d8Ba445958a75a0704d566BF2C8` |
| 4 | `address` | `pool` | `0x87870Bca3F3fD6335C3F4ce8392D69350B4fA4E2` |
| 5 | `address` | `router` | `0x68b3465833fb72A70ecDF485E0e4C7bD8665Fc45` |
| 6 | `address` | `oracle` | `0x54586bE62E3c3580375aE3723C145253060Ca0C2` |
| 7 | `uint256` | `minProfitBps` | `10` |

ABI-encoded constructor arguments:

```text
000000000000000000000000bdf5cc5f73e81e5be2d495f04bac1a864372407a0000000000000000000000007e0e77002ddb8482707086f9e3d97c8f9cd1350f000000000000000000000000ba12222222228d8ba445958a75a0704d566bf2c800000000000000000000000087870bca3f3fd6335c3f4ce8392d69350b4fa4e200000000000000000000000068b3465833fb72a70ecdf485e0e4c7bd8665fc4500000000000000000000000054586be62e3c3580375ae3723c145253060ca0c2000000000000000000000000000000000000000000000000000000000000000a
```

## Etherscan verify command

Run this from the repository root. Replace `YOUR_ETHERSCAN_API_KEY` with an
Etherscan API key and keep the key out of files and the shell history. This
preparation task did not run the command, did not submit anything and used no
key.

```bash
curl -sS -X POST 'https://api.etherscan.io/v2/api?chainid=1&module=contract&action=verifysourcecode' --data-urlencode 'apikey=YOUR_ETHERSCAN_API_KEY' --data-urlencode 'codeformat=solidity-standard-json-input' --data-urlencode 'contractaddress=0xeD36Fb8eb38804bf3E9685aeEc9190E36BDeC0Fa' --data-urlencode 'contractname=contracts/FlashLiquidator.sol:FlashLiquidator' --data-urlencode 'compilerversion=v0.8.26+commit.8a97fa7a' --data-urlencode 'licenseType=3' --data-urlencode 'sourceCode@docs/verification/flash-liquidator.standard-input.json' --data-urlencode 'constructorArguments=000000000000000000000000bdf5cc5f73e81e5be2d495f04bac1a864372407a0000000000000000000000007e0e77002ddb8482707086f9e3d97c8f9cd1350f000000000000000000000000ba12222222228d8ba445958a75a0704d566bf2c800000000000000000000000087870bca3f3fd6335c3f4ce8392d69350b4fa4e200000000000000000000000068b3465833fb72a70ecdf485e0e4c7bd8665fc4500000000000000000000000054586be62e3c3580375ae3723c145253060ca0c2000000000000000000000000000000000000000000000000000000000000000a' --data-urlencode 'constructorArguements=000000000000000000000000bdf5cc5f73e81e5be2d495f04bac1a864372407a0000000000000000000000007e0e77002ddb8482707086f9e3d97c8f9cd1350f000000000000000000000000ba12222222228d8ba445958a75a0704d566bf2c800000000000000000000000087870bca3f3fd6335c3f4ce8392d69350b4fa4e200000000000000000000000068b3465833fb72a70ecdf485e0e4c7bd8665fc4500000000000000000000000054586be62e3c3580375ae3723c145253060ca0c2000000000000000000000000000000000000000000000000000000000000000a'
```

Both `constructorArguments` and the older spelling `constructorArguements` are
sent, as `scripts/verify-contract.ts` does, so either field name is accepted. A
successful reply carries `"status":"1"` and a `guid`.

## One-line check that proves the source matches

After `npm ci`, run this one line from the repository root:

```bash
node docs/verification/check-source.mjs
```

It uses no key, sends nothing and writes nothing. It compiles the exact Standard
JSON input with the pinned `solc` 0.8.26 and proves that:

- the input source equals `contracts/FlashLiquidator.sol` byte-for-byte;
- the compile has `0` errors and `0` warnings;
- the compiled creation bytecode equals the deploy transaction input prefix;
- the seven constructor arguments equal the deploy transaction suffix, in order;
- the compiled runtime with its immutable slots filled equals the live
  `eth_getCode` bytes exactly, including `keccak256`;
- the immutable getters `owner()`, `vault()`, `pool()`, `router()` and
  `oracle()` equal the constructor arguments.

It prints `SOURCE MATCHES LIVE CONTRACT` and exits `0` when every check passes.
Any mismatch prints `SOURCE CHECK FAILED` and exits `1`.

## Evidence

The local compile and chain reads below ran on 2026-12-19 at 02:54:21 PST
(10:54:21 UTC) at chain 1 block 26663940, unless a row names another source or
time. The RPC source was `https://ethereum-rpc.publicnode.com`.

| Item | Value | Source and read time (PST) |
| --- | --- | --- |
| Deploy transaction | `0x8b68b9307ff511e39e0b63005c62fc49baa5706b8d6f08dcd6e9d8a74a982433`, block `26624213`, from `0x7e0E77002DDb8482707086F9e3d97c8F9cd1350f`, to none | publicnode, 2026-12-19 02:54:21 PST |
| Deploy block time | `1797199523` = `2026-12-13T22:05:23Z` = 2026-12-13 14:05:23 PST | publicnode, 2026-12-19 02:54:21 PST |
| Deploy receipt | status `0x1`, block `26624213`, contract `0xed36fb8eb38804bf3e9685aeec9190e36bdecc0fa`, gas used `1785652` | `https://eth.drpc.org` and `https://cloudflare-eth.com`, 2026-12-19 02:49:45 PST |
| Deploy calldata | `8605` bytes = `8381` creation bytes + `224` argument bytes; `0` mismatches against the compiled input and the seven arguments | publicnode and local solc, 2026-12-19 02:54:21 PST |
| Creation bytecode | `8381` bytes, `keccak256` `0x6e795b6566a292157e024ece43be7a1142497fa5baf13e3442ea1067fe11cd49` | local solc, 2026-12-19 02:54:21 PST |
| Compiled runtime | `7678` bytes before immutable fill, `keccak256` `0xe2d1c0c3b0a82ba416cd785765f376ee3278f117dd33786990c8899ffabbe37c` | local solc, 2026-12-19 02:54:21 PST |
| Live runtime | `7678` bytes, `keccak256` `0xd27317611a102d5648e88f5ec59dbea449801357da64578054a886452adcda47`; exact byte match after filling `vault` (4 slots), `pool` (4), `router` (6), `oracle` (1) and `owner` (9) | publicnode, 2026-12-19 02:54:21 PST |
| Live getters | `owner`, `operator`, `vault`, `pool`, `router`, `oracle` match the constructor values; `minProfitBps()` is `10`; `paused()` is `false` | publicnode, 2026-12-19 02:51:54 PST at block 26663928 |
| Compiler check | `solc` `0.8.26+commit.8a97fa7a.Emscripten.clang`, optimizer enabled `200` runs, `cancun`, `0` errors, `0` warnings | local `solc` package, 2026-12-19 02:54:21 PST |

At the receipt read time `https://ethereum-rpc.publicnode.com` and
`https://rpc.flashbots.net` returned `null` for `eth_getTransactionReceipt`;
that failed read is reported here, not treated as a zero or success. The two
other hosts above returned the receipt.

No transaction was sent, no key was read or used, no money moved and no database
row was written.
