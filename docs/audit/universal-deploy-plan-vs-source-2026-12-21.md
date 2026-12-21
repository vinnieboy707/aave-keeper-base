# m243 universal deploy plan vs source audit (2026-12-21)

[← docs map](../INDEX.md)

Reviewer: Freebuff for Chenzo (m243). This is a read-only audit. No contract was
deployed, no transaction was signed or sent, and no key or secret was read. The
source tree is branch `freebuff/e28858df085837b27b42784e` at commit `f10e48f`,
plus the claim commit `be60ec2`. The audit file was written 2026-12-21 from
17:07Z (09:07 PST).

## 1. What was compared

| Item | File |
| --- | --- |
| Plan under test | `docs/UNIVERSAL-DEPLOY-PLAN.md` (160 lines) |
| Canonical source | `contracts/FlashLiquidator.sol` (2,067 lines): `UniversalLiquidatorBase` at line 332, `UniversalCallbacks` at line 848, `FlashLiquidator` at line 1520 |
| Compiled ABI | `contracts/build/contracts_FlashLiquidator_sol_FlashLiquidator.abi` (121 entries, one line) and `.bin` (90,018 hex characters = 45,009 bytes) |
| Typed ABI | `src/abi.ts` (`flashLiquidatorAbi`, lines 30-106) |
| Spec | `spec/keeper.spec.json` (spec version 38; `contract.abi` = same 121 entries; `npm run check:spec` exit 0) |
| Chain settings | `config/chains/ethereum.json`, `config/chains/base.json`, `config/chains/arbitrum.json` |
| Plan tool | `scripts/deploy-universal.ts` |

Live reads were read-only JSON-RPC calls (`eth_blockNumber`, `eth_getCode`,
`eth_call` for `symbol()` and `decimals()`): Ethereum block 26,680,136, Base
block 73,411,523 and Arbitrum block 535,419,101, read 2026-12-21 17:02Z to
17:04Z. Public hosts: `ethereum-rpc.publicnode.com`, `base-rpc.publicnode.com`,
`arb1.arbitrum.io`.

One read failed: a batched request to `https://base.drpc.org` returned HTTP 400.
The Base read was repeated one call at a time on `https://base-rpc.publicnode.com`
and succeeded. No Base row below comes from the failed call.

## 2. Result per check

| Check | Result | One-line reason |
| --- | --- | --- |
| 1. Constructor arguments | **PASS** | 7 arguments, same number, order and types (`contracts/FlashLiquidator.sol:612-619`, `:1525-1532`; plan lines 49-57) |
| 2. Owner transfer step | **FAILED as worded** | There is no owner-transfer function in the source; `owner` is immutable (`contracts/FlashLiquidator.sol:470`, set at `:627`). The plan says there is no call (lines 44-45, 83) |
| 3. The three named setup calls | **FAILED as worded** | `setLender` and `setAllowedCall` do not exist anywhere in the repo (0 matches). `setMaxLoan(address,uint256)` exists at `contracts/FlashLiquidator.sol:1734`, is owner-only at `:1735`, and the plan values pass |
| 4. Addresses per chain | **PASS** | 54 plan values match the three config files; all code addresses have code on the right chain in live reads; the two Arbitrum candidates are flagged in the plan (section 6) |
| 5. ABI and interfaces | **PASS** | Artifact ABI, `src/abi.ts`, spec and generated reference agree with every plan call; the brief's names are absent from all of them too (section 7) |

## 3. Check 1 — constructor arguments: PASS

Source: `UniversalLiquidatorBase` constructor at `contracts/FlashLiquidator.sol:612-635`.
`FlashLiquidator` has its own constructor at `:1525-1538` with the same 7 arguments
in the same order; it forwards them to the base at `:1534` and deploys
`UniversalCallbacks` at `:1536`.

| Pos | Plan row (line) and label | ABI input name and type (`FlashLiquidator.sol` line) | Plan value, chain 1 / 8453 / 42161 |
| --- | --- | --- | --- |
| 1 | line 51, `owner` | `owner_`, `address` (`:613`) | `0xbdf5…407a` / same / same |
| 2 | line 52, `operator` | `operator_`, `address` (`:614`) | `0x7e0E…350f` / same / same |
| 3 | line 53, `vault` | `vault_`, `address` (`:615`) | `0xBA12…F2C8` / same / same |
| 4 | line 54, `pool` | `pool_`, `address` (`:616`) | chain-specific (section 6) |
| 5 | line 55, `router` | `router_`, `address` (`:617`) | chain-specific (section 6) |
| 6 | line 56, `oracle` | `oracle_`, `address` (`:618`) | chain-specific (section 6) |
| 7 | line 57, `minProfitBps` | `minProfitBps_`, `uint256` (`:619`) | `10` / `10` / `10` |

Checks on the plan values against the constructor body:

- Non-zero owner, operator, vault, pool, router and oracle: `:621` and `:623-625`.
  The plan uses no zero address.
- Operator differs from owner: `:622` (`BadRoles`). `0xbdf5…407a` is not `0x7e0E…350f`.
- `minProfitBps` at most 10,000: `:626` (`BadBps`). Plan value 10 passes.
- The constructor seeds `swapTargetAllowed[router_] = true` at `:634`. This matches
  plan line 46-47 and the "confirm" wording at plan line 78.

Number (7), order and types match the source and the artifact ABI constructor
(`[('owner_','address'),('operator_','address'),('vault_','address'),('pool_','address'),('router_','address'),('oracle_','address'),('minProfitBps_','uint256')]`).
The plan's encoded-initcode figure at line 59 is right: 45,009 bytes of creation
code (`contracts/build/contracts_FlashLiquidator_sol_FlashLiquidator.bin`, 90,018
hex characters) plus 7 static words of 32 bytes = 224 bytes, total 45,233 bytes.

One naming difference, no functional effect: the plan writes `owner`, `operator`,
`vault`, `pool`, `router`, `oracle`, `minProfitBps` (lines 51-57), while the source
(`:613-619`) and ABI input names carry a trailing underscore (`owner_`, ...). The
ABI encodes by position and type, so encoding is identical. See M5 in section 8.

## 4. Check 2 — owner transfer step: FAILED as worded (no transfer function exists)

The brief asks for the owner transfer function, the function that sends ownership
to the cold wallet `0xbdf5cC5F73e81E5BE2d495f04BAc1A864372407a`, and proof that it
is callable only by the current owner. **No such function exists.**

- `owner` is declared `address public immutable owner;` at
  `contracts/FlashLiquidator.sol:470`. The comment at `:467-469` says it is
  immutable and can never be transferred.
- It is assigned once, in the constructor, at `:627` (`owner = owner_;`).
- `transferOwnership`, `setOwner`, `renounceOwnership` and `pendingOwner` have 0
  matches in `contracts/FlashLiquidator.sol` and 0 entries in the 121-entry
  artifact ABI.
- The cold wallet is the constructor `owner` value on all three chains: plan line
  51, `config/chains/{ethereum,base,arbitrum}.json` `constructor.owner`, and the
  spec constructor inputs (`spec/keeper.spec.json` `contract.constructor.inputs`).
- The plan says this correctly: line 44-45 ("there is no ownership transfer step
  and the deployer owns nothing") and line 83 ("No call: `owner` is immutable and
  is the cold owner from the constructor. There is no `transferOwnership`.").

"Callable only by the current owner" was checked for every admin function, and
it holds. Each one starts with `if (msg.sender != owner) revert NotOwner();`
(error `NotOwner` at `contracts/FlashLiquidator.sol:334`):

| Function | Function line | Owner check line |
| --- | --- | --- |
| `configureUniversal` | 1544 | 1545 |
| `setProviderEnabled` | 1583 | 1584 |
| `setOperator` | 1691 | 1692 |
| `setPaused` | 1702 | 1703 |
| `setMinProfitBps` | 1709 | 1710 |
| `setPathAllowed` | 1717 | 1718 |
| `setSwapTarget` | 1726 | 1727 |
| `setMaxLoan` | 1734 | 1735 |
| `setMaxGasPrice` | 1743 | 1744 |
| `setAllowedPool` | 1750 | 1751 |
| `setAllowedV4Pool` | 1757 | 1758 |
| `setV2Fee` | 1770 | 1771 |
| `rescueToken` | 1778 | 1779 |
| `rescueETH` | 1786 | 1787 |

A wrong caller on any of these reverts `NotOwner()` (`:334`). Note the three
liquidation entry points `liquidate` (`:1593`), `liquidateRoute` (`:1622`) and
`execute` (`:1655`) use `onlyKeeper` (`:637-640`), which allows the owner **or**
the operator; they are not owner-only. A stranger is refused there with
`NotOperator()` (`:335`).

## 5. Check 3 — setup calls: FAILED as worded for two names; `setMaxLoan` verified

The brief names three calls: `setLender`, `setAllowedCall` and `setMaxLoan`.

| Brief name | In `contracts/FlashLiquidator.sol` | In artifact ABI | In `src/abi.ts` / spec | In the plan |
| --- | --- | --- | --- | --- |
| `setLender` | 0 matches | absent | absent | absent |
| `setAllowedCall` | 0 matches | absent | absent | absent |
| `setMaxLoan` | `:1734` | present `(address,uint256)` | present (`src/abi.ts:74`) | lines 77, 95, 96 |

The plan uses the real names. The nearest real calls to the two missing names are:

- For a lender setting: `setProviderEnabled(uint8 provider, bool enabled)` at
  `contracts/FlashLiquidator.sol:1583-1590`, owner-only at `:1584`, provider id must
  be 1 to 18 (`:1585`); and the one-time `configureUniversal(ChainSettings)` at
  `:1544-1580`, which enables the listed provider ids (`:1574-1578`).
- For an allowed call or target: `setSwapTarget(address target, bool allowed)` at
  `:1726-1731`; `setAllowedPool(address pool_, bool allowed)` at `:1750-1754`;
  `setAllowedV4Pool(bytes32 keyHash, bool allowed)` at `:1757-1760`;
  `setPathAllowed(bytes calldata path, bool allowed)` at `:1717-1723`; and
  `setV2Fee(address pair, uint16 bps)` at `:1770-1775`.

### `setMaxLoan(address asset, uint256 cap)` — PASS

- Exists with the argued types at `contracts/FlashLiquidator.sol:1734`.
- Owner-only at `:1735` (`NotOwner()` at `:334`).
- `asset == address(0)` reverts `ZeroAddress()` at `:1736`; an asset with no code
  reverts `ProviderHasNoCode(asset)` at `:1737`.
- Any `uint256` cap is accepted. A cap of 0 means "not set": `liquidate` reverts
  `CapUnset` at `:1598`, `liquidateRoute` at `:1635` and `execute` at `:1667`; debt
  above the cap reverts `AboveTradeCap` at `:1599` (`liquidate`), `:1636`
  (`liquidateRoute`) and `:1668` (`execute`).
- Plan values (lines 95-96): WETH caps `3359366181663773132595`,
  `3348593849993210660336`, `3348513020141723623516`; USDC caps `5000700098013`,
  `5000793976059`, `5000555761767`. All are positive and below 2^256. The WETH and
  USDC addresses in those rows have code on their chain (section 6).

### Every call in the plan's owner setup table (plan lines 75-83)

| Order | Call (plan line) | Source | Owner check | Value limits in source | Plan values inside? | Wrong caller |
| --- | --- | --- | --- | --- | --- | --- |
| 1 | `configureUniversal(ChainSettings)` (75) | `:1544-1580`; struct `:580-587` (`morpho` address, `poolManager` address, `v3Factory` address, `weth` address, `swapFee` uint24, `providers` uint8[]) | `:1545` | One-time: `AlreadyConfigured` `:1546-1548`. Non-zero `morpho`, `poolManager`, `v3Factory`, `weth`: `:1549-1552`. `swapFee` in {100, 500, 3000, 10000}: `:1553-1556`. `providers` non-empty `:1557`; each id 1 to 18 `:1558-1565`. Seeds `swapTargetAllowed[poolManager]` `:1573`; enables each id `:1574-1578` | Yes: `swapFee` 500 on all three chains; ids 1-8 and 10-18 (17) on chain 1, 1-6, 8, 12-14 (10) on Base, 1, 2, 4, 12, 13 (5) on Arbitrum; all four addresses non-zero on every chain | `NotOwner()` `:334` |
| 2 | `setMaxGasPrice(uint256)` (76) | `:1743-1747` | `:1744` | Any `uint256`. Zero is allowed but makes every entry revert `GasCapUnset()` (`_checkGas` `:667-672`, revert `:669`) | Yes: `50000000000` (50 gwei) on all three chains | `NotOwner()` |
| 3 | `setMaxLoan(address,uint256)` (77) | `:1734-1741` | `:1735` | Non-zero asset with code `:1736-1737`; any cap; zero clears and entries revert `CapUnset` `:1598`, `:1635`, `:1667` | Yes (section 5 above) | `NotOwner()` |
| 4 | `setSwapTarget(address,bool)` (78) | `:1726-1731` | `:1727` | Zero target refused `:1728`. Constructor already seeds the router `:634`; `configureUniversal` seeds the PoolManager `:1573` | Yes: `router` and `poolManager` are non-zero on every chain | `NotOwner()` |
| 5 | `setAllowedPool(address,bool)` (79) | `:1750-1754` | `:1751` | Zero pool refused `:1752`; any other address accepted | Yes: one WETH/USDC 0.05% pool per chain, non-zero | `NotOwner()` |
| 6 | `setAllowedV4Pool(bytes32,bool)` (80) | `:1757-1760` | `:1758` | Any `bytes32` key hash | Yes: none today; the plan says so. A V4 leg still reverts `PoolKeyNotAllowed(keyHash)` at `:1996` (error `:381`) until the owner allows its key | `NotOwner()` |
| 7 | `setPathAllowed(bytes,bool)` (81) | `:1717-1723` | `:1718` | Any `bytes`; stores `allowedPath[keccak256(path)]` `:1720` | Yes: the 16 path hashes at plan lines 111-126 equal the 16 `allowed: true` rows of `spec/keeper.spec.json` `swapPaths` (16 of 16 match); the 17th label is marked not allowed at plan line 128 | `NotOwner()` |
| 8 | `setOperator(address)` (82) | `:1691-1699` | `:1692` | Non-zero sets the operator; zero revokes it (`:1693-1697`). The setter does not check `operator_ != owner`, while the constructor does at `:622` | Yes: `0x7e0E77002DDb8482707086F9e3d97c8F9cd1350f` is non-zero and differs from the owner | `NotOwner()` |

Claim check on plan lines 67-71: until `configureUniversal` runs, `execute` and
`liquidateRoute` refuse an unenabled provider with `ProviderNotEnabled(provider)`:
`_validateProvider` at `contracts/FlashLiquidator.sol:1933-1935` (error `:385`),
called from `liquidateRoute` at `:1630` and from `execute` through
`_validateRoute` at `:1927-1930` / `:1663`. Until caps are set, both revert
`CapUnset(asset)` (`:1635`, `:1667`). Every entry reverts `GasCapUnset()` while
`maxGasPrice` is zero (`:669`). Legacy `liquidate` has no provider-enabled check
(`:1593-1601`), needs `_checkGas()` (`:1596`) and `maxLoan[p.debtAsset]`
(`:1597-1599`), and calls the Balancer vault directly (`:1612`). All four
statements in the plan are correct.

## 6. Check 4 — addresses: PASS

### 6.1 Plan against the repo records

A script compared every value in the plan's two tables (lines 51-57 and 89-97,
including `same` cells) with `config/chains/{ethereum,base,arbitrum}.json`:
54 comparisons, 0 mismatches. The 16 path hashes at plan lines 111-126 match the
16 `allowed: true` rows of `spec/keeper.spec.json` `swapPaths` (0 mismatches).
`npm run check:chains` exits 0 on the three config files.

### 6.2 Plan against the live chains (read-only)

Each row is `eth_getCode(address, "latest")`; code size in bytes. Read 2026-12-21
17:02Z to 17:04Z.

| Role | Ethereum (1), block 26,680,136 | Base (8453), block 73,411,523 | Arbitrum (42161), block 535,419,101 |
| --- | --- | --- | --- |
| `owner` | `0xbdf5…407a`: 0 B (key, expected) | same address, same value | same address, same value |
| `operator` | `0x7e0E…350f`: 0 B (key, expected) | same address, same value | same address, same value |
| `vault` (Balancer V2) | `0xBA12…F2C8`: 24,512 | `0xBA12…F2C8`: 24,512 | `0xBA12…F2C8`: 24,512 |
| `pool` (Aave V3) | `0x8787…A4E2`: 2,400 | `0xA238…d1c5`: 1,933 | `0x794a…814aD`: 2,400 |
| `router` (SwapRouter02) | `0x68b3…5Fc45`: 24,497 | `0x2626…e481`: 24,497 | `0x68b3…5Fc45`: 24,497 |
| `oracle` | `0x5458…a0C2`: 3,405 | `0x2Cc0…e156`: 2,766 | `0xb56c…C7C7`: 3,405 |
| `morpho` | `0xBBBB…FFCb`: 15,623 | `0xBBBB…FFCb`: 15,623 | `0x6c24…8F5e`: 15,582 (**candidate**) |
| `poolManager` (V4) | `0x0000…8A90`: 24,009 | `0x4985…2b2b`: 24,009 | `0x360E…FB32`: 24,009 (**candidate**) |
| `v3Factory` | `0x1F98…F984`: 24,535 | `0x3312…FDfD`: 24,535 | `0x1F98…F984`: 24,535 |
| `weth` | `0xC02a…6Cc2`: 3,124; `decimals()` 18; `symbol()` WETH | `0x4200…0006`: 2,041; `decimals()` 18 | `0x82aF…Bab1`: 2,092; `decimals()` 18; `symbol()` WETH |
| `usdc` | `0xA0b8…eB48`: 2,186; `decimals()` 6; `symbol()` USDC | `0x8335…2913`: 1,852; `decimals()` 6 | `0xaf88…5831`: 1,852; `decimals()` 6; `symbol()` USDC |
| `setAllowedPool` V3 pool | `0x88e6…5640`: 22,142 | `0xd0b5…F224`: 22,142 | `0xC696…E8D0`: 22,142 |

Full addresses are in the plan rows and in `config/chains/*.json`; the four
shortened rows above are the same checksummed addresses.

Findings on chains:

- Every contract address in the plan has code on the chain its column names.
- No address is placed on a wrong chain. Some addresses are the same on two or
  three chains and each one has the expected code on each chain: `vault` on all
  three; `router` on Ethereum and Arbitrum; `v3Factory` on Ethereum and Arbitrum;
  `morpho` on Ethereum and Base; `owner` and `operator` on all three.
- A scan for one chain's address under a different role on another chain found
  none.
- Base symbols for WETH and USDC were not printed by the read script (the decode
  kept padding zeros); the Base `decimals()` reads (18 and 6) and code sizes match.
  The symbol check passed on Ethereum and Arbitrum. This is a read-output limit,
  not a mismatch.

### 6.3 The two Arbitrum candidates

The plan marks two Arbitrum values as candidates (plan lines 89-90): `morpho`
`0x6c247b1F6182318877311737BaC0844bAa518F5e` and `poolManager`
`0x360E68faCcca8cA495c1B759Fd9EEe466db9FB32`. Both have code on Arbitrum in the
live read (15,582 B and 24,009 B). Their source is the constructor words of the
old Arbitrum `RouteExecutor` deployment input, not an official address book
(`config/chains/arbitrum.json:282`; `docs/audit/contract-verify-plan-2026-12-20.md:142-143`).
`config/chains/arbitrum.json` lists `candidateFields: ["morpho", "poolManager"]`
at lines 70-73, and `scripts/deploy-universal.ts:107-111` refuses a plan for
Arbitrum until `--accept-candidates` is passed on purpose. They need Chenzo's yes
before any Arbitrum deploy (section 9).

## 7. Check 5 — ABI and interfaces: PASS

| ABI or interface | What it says about the plan calls | Agrees with the plan? |
| --- | --- | --- |
| `contracts/build/contracts_FlashLiquidator_sol_FlashLiquidator.abi` (121 entries, line 1) | Constructor inputs `owner_`, `operator_`, `vault_`, `pool_`, `router_`, `oracle_` (address each), `minProfitBps_` (uint256). Functions: `configureUniversal((address,address,address,address,uint24,uint8[]))`, `setMaxGasPrice(uint256)`, `setMaxLoan(address,uint256)`, `setSwapTarget(address,bool)`, `setAllowedPool(address,bool)`, `setAllowedV4Pool(bytes32,bool)`, `setPathAllowed(bytes,bool)`, `setOperator(address)`, `setPaused(bool)`, `setMinProfitBps(uint256)`, `setV2Fee(address,uint16)`, `setProviderEnabled(uint8,bool)`, `rescueToken(address,address,uint256)`, `rescueETH(address,uint256)`, `v4KeyHash((uint8,address,address,address,uint24,int24,address,bool,uint160))`, getters `owner()`, `operator()`, `minProfitBps()`, `paused()`, `maxLoan(address)`, `maxGasPrice()`, `allowedPool(address)`, `allowedV4Pool(bytes32)`, `allowedPath(bytes32)`, `swapTargetAllowed(address)`. No `setLender`, no `setAllowedCall`, no `transferOwnership`, no `setOwner` | Yes. Every signature the plan names is present with the same types; none of the three brief names is present |
| `src/abi.ts` `flashLiquidatorAbi` (lines 30-106) | 60 functions and 15 events; plan calls at lines 41 (`configureUniversal`), 59 (`owner`), 57 (`operator`), 71 (`setAllowedPool`), 72 (`setAllowedV4Pool`), 73 (`setMaxGasPrice`), 74 (`setMaxLoan`), 76 (`setOperator`), 77 (`setPathAllowed`), 79 (`setProviderEnabled`), 80 (`setSwapTarget`), 81 (`setV2Fee`); getters at 57 (`operator`) and 59 (`owner`) | Yes. Function set equals the artifact's 60 functions and event set equals its 15 events. Note: `src/abi.ts` has no `constructor` entry; nothing encodes the constructor from it. `scripts/deploy-universal.ts:64-74` encodes the constructor from the artifact ABI, and `:78-88` checks the 9 plan function names against the artifact |
| `spec/keeper.spec.json` `contract` | `constructor.inputs` has the 7 names with descriptions and `minProfitBps_` "Must be at most 10000"; `contract.abi` equals the artifact (check:spec message: "ABI matches the artifact (121 entries), 58 functions and 45 errors documented"); no `setLender`, `setAllowedCall` or `transferOwnership` | Yes |
| `docs/REFERENCE.md` (generated from the spec) | Line 29 constructor description says seven values and no `transferOwnership`; `configureUniversal(Params settings)` at lines 211-215; `setAllowedPool` 744-748; `setAllowedV4Pool` 764-768; `setMaxGasPrice` 784-788; `setMaxLoan` 803-807; `setOperator` 842-846; `setPathAllowed` 861-865; `setProviderEnabled` 900-904 | Yes |
| `incomplete-contract-pieces/` (quarantined earlier design) | 0 matches for `setLender`, `setAllowedCall`, `setMaxLoan`, `configureUniversal` | Not part of the build or the plan |

`npm run check:spec` was run on this tree and exited 0 with the message
`spec OK: ABI matches the artifact (121 entries), 58 functions and 45 errors documented, 5 deployments, 12 doc claims, 18 providers (10 on Base, 8 not), 3 recorded claims, changelog at spec-version 38`.

## 8. Mismatches found, with file and line

These are the mismatches between the task wording and the actual source and plan.
No mismatch was found between the plan and the source in constructor arguments,
owner-only checks, setup call types, value limits, chain addresses or ABI.

| # | Mismatch | File and line proof | What the plan does |
| --- | --- | --- | --- |
| M1 | The brief names the source "UniversalExecutor". No contract, file, ABI entry or doc in the repo has that name (0 matches). | Canonical contract: `contracts/FlashLiquidator.sol:1520` (`contract FlashLiquidator`); abstract base `:332` (`UniversalLiquidatorBase`); callback module `:848` (`UniversalCallbacks`). Plan title at `docs/UNIVERSAL-DEPLOY-PLAN.md:3` names `contracts/FlashLiquidator.sol` | Plan uses the real contract `FlashLiquidator` |
| M2 | Check 2 asks for the owner transfer function. No owner-transfer function exists; ownership cannot be transferred. | `contracts/FlashLiquidator.sol:470` (`address public immutable owner;`), `:627` (`owner = owner_;`); 0 matches for `transferOwnership`, `setOwner`, `renounceOwnership`, `pendingOwner` in the source and ABI | Plan `docs/UNIVERSAL-DEPLOY-PLAN.md:44-45` and `:83` says there is no transfer call and the owner is the cold wallet from the constructor. The cold wallet `0xbdf5…407a` is plan line 51 |
| M3 | The brief names `setLender`. No function of that name exists (0 matches in source, ABI, `src/abi.ts`, spec, plan). | Nearest real functions: `contracts/FlashLiquidator.sol:1583` (`setProviderEnabled(uint8,bool)`, owner check `:1584`, id range `:1585`) and `:1544` (`configureUniversal`, enables ids at `:1574-1578`). Plan line 75 uses `configureUniversal`; `setProviderEnabled` is not in the plan table | Plan does not call `setLender` |
| M4 | The brief names `setAllowedCall`. No function of that name exists (0 matches in source, ABI, `src/abi.ts`, spec, plan). | Nearest real functions in `contracts/FlashLiquidator.sol`: `setSwapTarget(address,bool)` `:1726` (owner check `:1727`), `setAllowedPool(address,bool)` `:1750` (`:1751`), `setAllowedV4Pool(bytes32,bool)` `:1757` (`:1758`), `setPathAllowed(bytes,bool)` `:1717` (`:1718`), `setV2Fee(address,uint16)` `:1770` (`:1771`) | Plan lines 78-81 use `setSwapTarget`, `setAllowedPool`, `setAllowedV4Pool`, `setPathAllowed` |
| M5 | Constructor argument labels in the plan drop the trailing underscore used by the source and ABI input names. Position, type and order are the same; encoding is unchanged. | Plan `docs/UNIVERSAL-DEPLOY-PLAN.md:51-57` (`owner`, `operator`, `vault`, `pool`, `router`, `oracle`, `minProfitBps`) against `contracts/FlashLiquidator.sol:613-619` (`owner_`, `operator_`, `vault_`, `pool_`, `router_`, `oracle_`, `minProfitBps_`) and the artifact constructor inputs | Low-severity naming difference only; the plan tool encodes from the artifact ABI (`scripts/deploy-universal.ts:64-74`) |

Observations that are not plan mismatches:

- `setOperator` at `contracts/FlashLiquidator.sol:1691-1699` is owner-only (`:1692`)
  and accepts a new operator or zero (which revokes the operator). Unlike the
  constructor at `:622` (`operator_ == owner_` reverts `BadRoles`), it does not
  refuse `operator_ == owner`. The plan value `0x7e0E77002DDb8482707086F9e3d97c8F9cd1350f`
  (plan line 82) is not the owner (`0xbdf5cC5F73e81E5BE2d495f04BAc1A864372407a`,
  plan line 51), so the plan does not hit this.
- Plan line 80 says no V4 pool key is set today and V4 legs stay refused with
  `PoolKeyNotAllowed(keyHash)`. That matches `contracts/FlashLiquidator.sol:1996`
  (error declared `:381`); no `setAllowedV4Pool` row is in the plan's chain value
  table, so the statement holds.

## 9. The two Arbitrum candidates that still need Chenzo's yes

Both are in `docs/UNIVERSAL-DEPLOY-PLAN.md` lines 89-90 with the "candidate" mark,
and in `config/chains/arbitrum.json` (addresses at lines 45 and 49;
`candidateFields` at lines 70-73; note at line 282). Arbitrum provider 14
(Uniswap V4) is left off in the plan's provider list (plan line 94) until the
PoolManager is confirmed.

| Candidate | Address | Role | Live code on Arbitrum | Why it needs a yes |
| --- | --- | --- | --- | --- |
| Morpho Blue | `0x6c247b1F6182318877311737BaC0844bAa518F5e` | Lender, provider id 3; `configureUniversal.morpho` | 15,582 B | Taken from the old Arbitrum `RouteExecutor` constructor input, not an official address list |
| Uniswap V4 PoolManager | `0x360E68faCcca8cA495c1B759Fd9EEe466db9FB32` | Swap venue for V4 legs; `configureUniversal.poolManager`; provider id 14 stays disabled until confirmed | 24,009 B | Same source: old Arbitrum `RouteExecutor` constructor input |

`npm run deploy:universal -- --chain arbitrum` refuses until Chenzo confirms both
and `--accept-candidates` is passed (`scripts/deploy-universal.ts:107-111`). No
deploy or send was made for this audit.

## 10. Limits of this audit

- No transaction was simulated against the live chain and no setter was called;
  owner-only refusal is proven from the source guard `if (msg.sender != owner)
  revert NotOwner();` on each setter, not from a live call.
- The live reads prove that each address has code on its chain and that WETH/USDC
  decimals are 18/6. They do not prove the contract at each address is the named
  protocol; the source, block, RPC and read time for each address are recorded in
  `config/chains/*.json` and checked by `npm run check:chains`.
- The Base symbol read did not print (decode kept padding zeros); Base decimals
  and code sizes were read. The failed `base.drpc.org` batch (HTTP 400) is named
  in section 1.
- The ABI comparison used the compiled artifact already in `contracts/build`;
  `npm run check:spec` exits 0, and the artifact is built from
  `contracts/FlashLiquidator.sol` by `npm run compile:contract`.

## 11. m247 follow-up (2026-12-21): three wrong names from the m243 brief

m247 asked for three wrong names to be corrected in `docs/UNIVERSAL-DEPLOY-PLAN.md`:
`UniversalExecutor` → `FlashLiquidator`, `setLender` → `setProviderEnabled`,
`setAllowedCall` → `setSwapTarget` and `setAllowedPool`.

Check on the m247 tree (`fa47547` and later), read-only:

| Wrong name | Occurrences in `docs/UNIVERSAL-DEPLOY-PLAN.md` | Git history of the plan (`git log -S <name> -- docs/UNIVERSAL-DEPLOY-PLAN.md`) | Real name now named in the plan |
| --- | --- | --- | --- |
| `UniversalExecutor` | 0 | 0 commits | `FlashLiquidator` (already at plan lines 3 and 142) |
| `setLender` | 0 | 0 commits | `setProviderEnabled(uint8 providerId, bool enabled)` (source `contracts/FlashLiquidator.sol:1583`) |
| `setAllowedCall` | 0 | 0 commits | `setSwapTarget(address,bool)` (`:1726`) and `setAllowedPool(address,bool)` (`:1750`) |

So there was no wrong name in the plan text to replace, and no real call was
removed. To make the three real names explicit in the plan, m247 added only:

- a **Names (m247 check)** paragraph after the opening paragraph, naming
  `FlashLiquidator`, `setProviderEnabled`, `setSwapTarget` and `setAllowedPool`;
- a row **1a** in the Step 1 table for `setProviderEnabled(uint8 providerId, bool enabled)`
  (optional; no call today because `configureUniversal` enables the listed ids).
  This supersedes the M3 sentence above that `setProviderEnabled` is not in the
  plan table.

Every setup call the plan already listed is kept unchanged, and no contract
code changed for this part.
