# Contract verify plan 2026-12-20: live bytecode match and explorer commands

[← docs map](../INDEX.md)

Part 3 of the contract audit: read-only preparation for source verification. No
command below was submitted to Etherscan or Arbiscan, no contract was deployed,
no transaction was sent, no money moved, no key or secret was read or printed,
and no live Supabase write was made. All times are America/Los_Angeles (PST,
UTC-8 on this date).

Repository state at read time: `main` at commit `932fc36`. Foundry is
`forge 1.11.0`. The repo pins one compiler and optimizer setting:
`foundry.toml` has `solc = "0.8.26"`, `optimizer = true`,
`optimizer_runs = 200`; `package.json` pins `solc` `0.8.26`;
`scripts/verify-contract.ts` and `docs/verification/flash-liquidator.standard-input.json`
use optimizer enabled `200` runs and `evmVersion: "cancun"`. No other compiler
version or optimizer setting is pinned, so no other build was made. `forge
build --root .` exited `0` (warnings only) and produced
`contracts/out/FlashLiquidator.sol/FlashLiquidator.json` and
`contracts/out/FlashLiquidator.sol/RouteExecutor.json`.

## 1. Live runtime bytecode

Both contracts were read with `eth_getCode` at `latest` on PublicNode JSON-RPC
on 2026-12-20 at 13:50:14 PST (2026-12-20T21:50:14Z). Mainnet was also read at
block `26674370` at 13:46:27 PST and at block `26674377` at 13:47:57 PST; all
three mainnet reads returned the same 7,678 bytes and the same hash.

| Contract | Chain | Address | Host | Block | Runtime bytes | Runtime keccak256 | Read time (PST) |
| --- | --- | --- | --- | --- | --- | --- | --- |
| `FlashLiquidator` | Ethereum mainnet (1) | `0xeD36Fb8eb38804bf3E9685aeEc9190E36BDeC0Fa` | `https://ethereum-rpc.publicnode.com` | `26674389` | `7678` | `0xd27317611a102d5648e88f5ec59dbea449801357da64578054a886452adcda47` | 2026-12-20 13:50:14 PST |
| `RouteExecutor` | Arbitrum One (42161) | `0x31837899Aa8e17a5EF802A17e86149216545D076` | `https://arbitrum-one-rpc.publicnode.com` | `535178009` | `13436` | `0x85d0ff3d545150cfd515f21e6e40fb569f313688687534cbbd6ef81deb7cb52a` | 2026-12-20 13:50:14 PST |

## 2. Build and bytecode comparison

Compiler and optimizer for both local builds: `solc` `0.8.26`, optimizer
enabled, `200` runs, `cancun`, created by `forge build --root .` under the
pinned `foundry.toml`. The comparison is byte-for-byte on the deployed runtime
(`deployedBytecode.object` from the forge artifact). Metadata is stripped by
reading the final 2-byte CBOR length and removing that length plus the 2 length
bytes; both contracts carry 53 metadata bytes.

| Contract | Live bytes | Local build | Local bytes | Local keccak256 | Raw match | First diff offset | Metadata-stripped match | First diff offset (stripped) | Verdict |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| `FlashLiquidator` | `7678` | forge `FlashLiquidator` runtime, solc `0.8.26`, optimizer `200` | `7678` | `0xe2d1c0c3b0a82ba416cd785765f376ee3278f117dd33786990c8899ffabbe37c` | NO | `326` | NO | `326` | NO on raw bytes because the forge artifact leaves immutable slots zeroed; YES after filling the immutable slots from the constructor arguments (exact 7,678-byte match including metadata, `keccak256` `0xd27317611a102d5648e88f5ec59dbea449801357da64578054a886452adcda47`). Proven by `node docs/verification/check-source.mjs`, which printed `SOURCE MATCHES LIVE CONTRACT` and exited `0`. |
| `RouteExecutor` | `13436` | forge `RouteExecutor` runtime, solc `0.8.26`, optimizer `200` | `23442` | `0x8e5ebb0c47034a39af3797ee5ee6590dee9b89a08f5bacc855fc5a32ff19952e` | NO | `2` | NO | `2` | NO local build matches the live contract. |

### 2.1 `FlashLiquidator` detail

- Raw first difference is byte offset `326` (0-based): live bytes have
  `0x87870bca...` (the `pool` immutable address) where the forge artifact has
  `0x00000000...`. The raw build length is equal (`7678` bytes), and the
  metadata tail is equal (`53` bytes), so the only raw differences are in
  immutable slots.
- Stripping metadata does not change the first difference: offset `326`,
  stripped length `7625` on both sides.
- Immutable references in the forge artifact: `owner` (9 slots), `vault` (4),
  `pool` (4), `router` (6), `oracle` (1). After filling those slots from the
  seven constructor arguments, the full runtime equals the live runtime
  byte-for-byte, including metadata. The creation bytecode is `8381` bytes and
  the deploy transaction input is `8605` bytes = `8381` creation + `224`
  argument bytes, matching exactly.
- `node docs/verification/check-source.mjs` recompiled the exact Standard JSON
  input with pinned solc `0.8.26`, compared the creation prefix and runtime
  against a fresh live read, and printed `SOURCE MATCHES LIVE CONTRACT` with
  exit `0`. This is the verifier-ready match.

### 2.2 `RouteExecutor` detail

- The live contract is `13436` bytes. The current repo `RouteExecutor` build is
  `23442` bytes, a difference of `10006` bytes. Raw comparison fails at byte
  offset `2`: live starts `0x608080604052600436101561001357...`; the current
  build starts `0x608060405234801561000f575f80fd5b50600436106102ff...`.
- Stripping metadata still fails at byte offset `2` (`13383` live bytes versus
  `23389` compiled bytes). No metadata-only or immutable-only difference can
  explain this.
- The live metadata tail ends `64736f6c63430008180033`, which names solc
  `0.8.24`; the repo pins solc `0.8.26`. The live deploy transaction input is
  `14020` bytes and carries only `128` bytes of constructor arguments (four ABI
  words, `14020 - 128 = 13892` creation bytes), while the current repo build's
  creation bytecode is `24476` bytes and its constructor ABI takes ten
  arguments (`320` bytes).
- Plain verdict: **the live Arbitrum `RouteExecutor` is not the contract in
  current `contracts/FlashLiquidator.sol`.** It appears to be an older,
  smaller four-argument build compiled with solc `0.8.24`. A verifier given the
  current repo source would reject it. Do not publish current repo source for
  `0x31837899Aa8e17a5EF802A17e86149216545D076`. The actual older source is not
  present in this repo's pinned build.

## 3. Deploy transactions and constructor arguments

### 3.1 Mainnet `FlashLiquidator`

| Item | Value |
| --- | --- |
| Deploy transaction | `0x8b68b9307ff511e39e0b63005c62fc49baa5706b8d6f08dcd6e9d8a74a982433` |
| Sender (`from`) | `0x7e0E77002DDb8482707086F9e3d97c8F9cd1350f` |
| Block | `26624213` (`0x19640d5`) |
| Nonce | `0` |
| To | none (contract creation) |
| Receipt | status `0x1`, contract address `0xed36fb8eb38804bf3e9685aeec9190e36bdec0fa`, block `26624213`; read from `https://eth.drpc.org` |
| Input | `8605` bytes = `8381` creation + `224` constructor arguments |

Decoded with the repo ABI (`constructor(address,address,address,address,address,address,uint256)`):

| # | Name | Type | Value |
| --- | --- | --- | --- |
| 1 | `owner_` | `address` | `0xbdf5cC5F73e81E5BE2d495f04BAc1A864372407a` |
| 2 | `operator_` | `address` | `0x7e0E77002DDb8482707086F9e3d97c8F9cd1350f` |
| 3 | `vault_` | `address` | `0xBA12222222228d8Ba445958a75a0704d566BF2C8` |
| 4 | `pool_` | `address` | `0x87870Bca3F3fD6335C3F4ce8392D69350B4fA4E2` |
| 5 | `router_` | `address` | `0x68b3465833fb72A70ecDF485E0e4C7bD8665Fc45` |
| 6 | `oracle_` | `address` | `0x54586bE62E3c3580375aE3723C145253060Ca0C2` |
| 7 | `minProfitBps_` | `uint256` | `10` |

ABI-encoded constructor arguments (224 bytes, matches the deploy transaction tail byte-for-byte):

```text
000000000000000000000000bdf5cc5f73e81e5be2d495f04bac1a864372407a0000000000000000000000007e0e77002ddb8482707086f9e3d97c8f9cd1350f000000000000000000000000ba12222222228d8ba445958a75a0704d566bf2c800000000000000000000000087870bca3f3fd6335c3f4ce8392d69350b4fa4e200000000000000000000000068b3465833fb72a70ecdf485e0e4c7bd8665fc4500000000000000000000000054586be62e3c3580375ae3723c145253060ca0c2000000000000000000000000000000000000000000000000000000000000000a
```

### 3.2 Arbitrum `RouteExecutor`

| Item | Value |
| --- | --- |
| Deploy transaction | `0x393f3a92b97cfeeea8ae3f94897dda361eb91de6bf5d295ea4769ef42fe5ef67` |
| Sender (`from`) | `0xbdf5cC5F73e81E5BE2d495f04BAc1A864372407a` |
| Block | `527701563` (`0x1f74163b`) |
| Nonce | `819` (`0x333`) |
| To | none (contract creation) |
| Receipt | status `0x1`, contract address `0x31837899aa8e17a5ef802a17e86149216545d076`, block `527701563`; read from `https://arb1.arbitrum.io/rpc` |
| Input | `14020` bytes; last `128` bytes are four ABI words (constructor arguments); `13892` bytes are creation bytecode |

Recovered constructor arguments from the deployment input. The live transaction
has four address words, in input order:

| # | Raw ABI word | Address |
| --- | --- | --- |
| 1 | `0x000000000000000000000000794a61358d6845594f94dc1db02a252b5b4814ad` | `0x794a61358D6845594F94dc1DB02A252b5b4814aD` |
| 2 | `0x000000000000000000000000ba12222222228d8ba445958a75a0704d566bf2c8` | `0xBA12222222228d8Ba445958a75a0704d566BF2C8` |
| 3 | `0x0000000000000000000000006c247b1f6182318877311737bac0844baa518f5e` | `0x6c247b1F6182318877311737BaC0844bAa518F5e` |
| 4 | `0x000000000000000000000000360e68faccca8ca495c1b759fd9eee466db9fb32` | `0x360E68faCcca8cA495c1B759Fd9EEe466db9FB32` |

Repo ABI decode result: **FAILED / does not match.** The current repo
`RouteExecutor` constructor takes ten arguments in this order:
`owner_`, `operator_`, `aavePool_`, `balancerVault_`, `morpho_`, `poolManager_`,
`v3Factory_`, `router_`, `oracle_`, `minProfitBps_` (320 ABI-encoded bytes).
The deploy input has only 128 argument bytes, so decoding the last 320 bytes
with the repo ABI fails with out-of-bounds position `191`; the four live words
are therefore not the repo constructor's arguments. A live read of `owner()`
returns `0xbdf5cC5F73e81E5BE2d495f04BAc1A864372407a` (the deploy sender and
owner), while `operator()`, `aavePool()`, `balancerVault()`, `morpho()`,
`poolManager()`, `v3Factory()`, `router()`, `oracle()` and `minProfitBps()` all
revert on the live contract. The four recovered words are the complete live
constructor arguments and are listed exactly as they appear in the input; no
repo-ABI names can be assigned to them without the missing older source.

ABI encoding of the four recovered address words (128 bytes):

```text
000000000000000000000000794a61358d6845594f94dc1db02a252b5b4814ad000000000000000000000000ba12222222228d8ba445958a75a0704d566bf2c80000000000000000000000006c247b1f6182318877311737bac0844baa518f5e000000000000000000000000360e68faccca8ca495c1b759fd9eee466db9fb32
```

## 4. Exact verify commands (preparation only; not run)

Both commands are in `forge verify-contract` form and require an Etherscan V2
API key in the environment variable `ETHERSCAN_API_KEY`. The key is not printed
and was not used. Neither command was run. Do not run the Arbitrum command: its
bytecode does not match and the verifier would reject it.

### 4.1 Mainnet `FlashLiquidator` (source match after immutable fill: YES)

```bash
forge verify-contract --chain 1 --verifier etherscan --etherscan-api-key "$ETHERSCAN_API_KEY" --compiler-version 0.8.26 --optimizer-runs 200 --evm-version cancun --constructor-args 0x000000000000000000000000bdf5cc5f73e81e5be2d495f04bac1a864372407a0000000000000000000000007e0e77002ddb8482707086f9e3d97c8f9cd1350f000000000000000000000000ba12222222228d8ba445958a75a0704d566bf2c800000000000000000000000087870bca3f3fd6335c3f4ce8392d69350b4fa4e200000000000000000000000068b3465833fb72a70ecdf485e0e4c7bd8665fc4500000000000000000000000054586be62e3c3580375ae3723c145253060ca0c2000000000000000000000000000000000000000000000000000000000000000a 0xeD36Fb8eb38804bf3E9685aeEc9190E36BDeC0Fa contracts/FlashLiquidator.sol:FlashLiquidator
```

| Field | Value |
| --- | --- |
| Explorer | Etherscan V2, Ethereum mainnet, chain `1` |
| Contract | `contracts/FlashLiquidator.sol:FlashLiquidator` |
| Compiler | `0.8.26` |
| Optimizer | enabled, `200` runs |
| EVM version | `cancun` |
| Constructor args | seven arguments above, 224 bytes |
| Bytecode match result | Raw artifact NO at offset `326` (immutable slots); exact match YES after immutable fill, `keccak256` `0xd27317611a102d5648e88f5ec59dbea449801357da64578054a886452adcda47`. The verifier applies the constructor arguments to the creation bytecode, which is the matching path. |

### 4.2 Arbitrum `RouteExecutor` (bytecode match: NO; do not run)

```bash
forge verify-contract --chain 42161 --verifier etherscan --etherscan-api-key "$ETHERSCAN_API_KEY" --compiler-version 0.8.26 --optimizer-runs 200 --evm-version cancun --constructor-args 0x000000000000000000000000794a61358d6845594f94dc1db02a252b5b4814ad000000000000000000000000ba12222222228d8ba445958a75a0704d566bf2c80000000000000000000000006c247b1f6182318877311737bac0844baa518f5e000000000000000000000000360e68faccca8ca495c1b759fd9eee466db9fb32 0x31837899Aa8e17a5EF802A17e86149216545D076 contracts/FlashLiquidator.sol:RouteExecutor
```

| Field | Value |
| --- | --- |
| Explorer | Etherscan V2, Arbitrum One, chain `42161` |
| Contract | `contracts/FlashLiquidator.sol:RouteExecutor` |
| Compiler | `0.8.26` |
| Optimizer | enabled, `200` runs |
| EVM version | `cancun` |
| Constructor args | four recovered address words above, 128 bytes; repo ABI expects ten arguments (320 bytes) and does not decode this input |
| Bytecode match result | NO. Live runtime `13436` bytes, `keccak256` `0x85d0ff3d545150cfd515f21e6e40fb569f313688687534cbbd6ef81deb7cb52a`; current repo build `23442` bytes, `keccak256` `0x8e5ebb0c47034a39af3797ee5ee6590dee9b89a08f5bacc855fc5a32ff19952e`; first diff offset `2` with metadata stripped or unstripped. The verifier would reject this source. Do not run or publish. |

## 5. Limits

- The Arbitrum `RouteExecutor` source that matches the live contract is not in
  the current repo tree and was not recovered. Verification of that address
  needs the original older source and its four-argument constructor; current
  repo source must not be published for it.
- No explorer submit, deploy, send, key read or live Supabase write was made.
- `forge build` and `check-source.mjs` are local/keyless checks. They prove the
  bytecode comparison above, not an explorer acceptance.
