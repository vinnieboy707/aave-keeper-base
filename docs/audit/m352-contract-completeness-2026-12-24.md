# m352 — contract completeness for every chain (24 December 2026)

[← docs map](../INDEX.md) · [universal contract](../UNIVERSAL-CONTRACT.md) · [red proofs](../TEST-RED-PROOFS.md) · [known errors](../KNOWN-ERRORS.md) · [Solana build steps](../solana/BUILD.md)

Task m352: make every `aave-keeper-base` contract as complete as it can get
across Ethereum mainnet, Base, Arbitrum One, Solana and the universal deployer,
following Chenzo's rule: complete means nothing remains except an item that
needs Chenzo's key, money, signature, decision or a live fact outside reach.

Constraints kept: **no deploy, no transaction sent, no key value printed,
`minProfitBps` not changed**. Rebase: at claim the branch head was `f89f6af`
(m355), `git rev-list --left-right --count f89f6af...origin/main` gave 307
ahead, 0 behind; `origin/main` was an ancestor, so no rebase was needed.

## 1. Completeness table per chain

| Chain / contract | Complete before m352 | Closed in m352 | Still open and why | State |
| --- | --- | --- | --- | --- |
| Ethereum mainnet `FlashLiquidator` `0xeD36Fb8eb38804bf3E9685aeEc9190E36BDeC0Fa` | 18 flash providers, `liquidate`, `liquidateRoute`, `execute`, V3/V4 legs, owner/operator, pause, `rescueToken`, `rescueETH`, gas/loan caps, 10 bps default; live code is the old 7,678 B build | Source additions in the same one-file universal contract: `liquidateBatch` (max 16, atomic), 90% on-chain retry (4 attempts), owner treasury with `clearTreasury`, WETH-profit Coinbase bribe (owner-only max 20%, default off), safe receive for unwrap; tests red then green | Live deploy of the new source needs Chenzo key/money/yes; `minProfitBps` live/config 10 needs owner signature for 1 bps; weETH/WETH 0.05% allowlist owner tx pending; non-WETH bribe and multi-router cascade need an owner decision (see section 4) | Source complete for no-key work; live contract unchanged |
| Base (8453) | Config with 10 enabled providers, constructor, caps, pools; old Base contract `0xb157626af1AFC4438222895540Fad665D97C807d` is not live | Same universal source additions apply; deploy plan artifact checks the new functions | Base deploy runs only after the mainnet universal deploy is recorded; needs Chenzo deploy key/yes | Config and source ready; not deployed |
| Arbitrum One (42161) | Config with 5 enabled read providers `[1, 2, 4, 12, 13]`, caps, pools, candidate fields `morpho`, `poolManager` | Added Arbitrum completeness test (config, candidates, deploy plan) and forge test `testArbitrumProviderSetConfiguresAndAaveRepaysSameTx` proving the five-provider set configures and Aave flash repayment is same-transaction | Candidate `morpho` and `poolManager` addresses need Chenzo confirmation; provider 14 stays disabled; deployer balance 0.0048 ETH is below the 0.005 ETH floor; L1 data fee UNKNOWN; old `RouteExecutor` replaced only at next deploy | Config + tests ready; **HELD OPEN** |
| Solana | Chain entry, read-only scan, no program source | Added `config/solana/liquidation.json` (Kamino/marginfi/Save, all program IDs `null`), `src/solana-liquidation.ts` interfaces and same-transaction repayment proof model, `solana/program/src/lib.rs` fail-closed interface skeleton + `Cargo.toml`, [build steps](../solana/BUILD.md), 7 tests | Venue program addresses, Kamino account layout (S02 HTTP 410 FAILED), Save layout, marginfi funding decision, liquidator program keypair/wallet, Rust/Solana/Anchor toolchain, rent/fees; all listed below or in the build page | Interfaces + tests ready; **HELD OPEN**, not compiled |
| Universal deployer `scripts/deploy-universal.ts` | Prepare-only plan for Ethereum/Base/Arbitrum, constructor args, owner calls, verify steps, candidate refusal | Artifact ABI guard now requires `liquidateBatch`, `setTreasury`, `clearTreasury`, `setCoinbaseBribeBps`; plan prints the optional defaults | Deploy itself needs Chenzo key, fresh balance, gas and yes; live source verification needs an Etherscan key | Prepare-only plan complete; nothing sent |

## 2. Audit gaps with file and line

Line numbers are from the m352 source tree after edits.

| Requirement | File:line | Finding | Status |
| --- | --- | --- | --- |
| Many liquidations per transaction | `contracts/FlashLiquidator.sol:1705-1734` | Winning liquidators batch; no batch entry existed | **CLOSED**: `liquidateBatch` at :1724, recursive `_liquidateBatch` at :1730, `MAX_BATCH = 16`; whole batch reverts on one failed route |
| Aave revert retry | `contracts/FlashLiquidator.sol:1390-1421` | No retry when Aave rejects the requested close (for example close-factor cap) | **CLOSED**: `_attemptLiquidation` at :1402 scales by 9/10 up to 4 attempts, emits an attempt event per try |
| Treasury recipient | `contracts/FlashLiquidator.sol:519,691,1820,1828` | Profit always went to immutable owner; no treasury role | **CLOSED**: storage :519, `_profitRecipient` :691 (zero means owner), owner-only `setTreasury` :1820 and `clearTreasury` :1828; both settlement paths pay it (:1330, :1380) |
| Coinbase bribe from profit | `contracts/FlashLiquidator.sol:521,1370-1381,1835` | No builder/coinbase bribe from realized profit | **CLOSED for WETH profit**: owner-only `setCoinbaseBribeBps` :1835 capped at 2,000 bps, default 0; settlement unwraps WETH and pays `block.coinbase` via `transfer`; safe `receive` at :1926 supports unwrap |
| Pause, owner-only controls, sweep | `contracts/FlashLiquidator.sol:679,1843,1919,1929` | Checked: `onlyKeeper` :679, owner-only `setPaused` :1843, `rescueToken` :1919, `rescueETH` :1929 | Complete; paused does not block rescue; no gap |
| 18 flash lenders and same-tx repayment | `contracts/FlashLiquidator.sol` provider dispatcher; `docs/canon/flash-lenders-2026-12-23.md` | 18 provider ids (17 families); 11 families with a readable repayment rule, 3 partial, 3 left out; Aave ids 1 and 12, Balancer V2/V3, Morpho, V3/V4, ERC-3156, DODO, Euler, Spark, Solo, DssFlash are implemented; fork conformance suites exist | Complete in source; mocks require repayment before a flash call returns; Arbitrum provider-set proof added |
| Highest per-asset Aave bonus (above 10% where available) | Aave Pool call in `contracts/FlashLiquidator.sol:1412`; m330 research | Contract passes through Aave's per-reserve bonus; m330 found highest nominal 10.00% (5 frozen UNI/STG/KNC/FXS/eBTC; no watched holder) and 11,000 bps exists on 5 reserves with no watched collateral | No code cap on bonus; no gap. Any new above-10% collateral needs an owner-selected watch/path, a live fact |
| No profit floor; 1 bps target on mainnet | `contracts/FlashLiquidator.sol:1850`; `config/chains/ethereum.json:40` | Contract floor is owner-set; live/config value is 10 bps; owner target is 1 bps | **OPEN — needs Chenzo owner signature**; not touched here |
| weETH/WETH 0.05% and depth-capped slices | m341 decisions; `src/mainnet-allowlist.ts` | Owner tx for 0.05% path is prepared but not sent; slice caps are keeper settings | **OPEN — needs Chenzo signature** for the allowlist; keeper code already has caps |
| Swap paths and collateral/debt pairs | `contracts/FlashLiquidator.sol:511` immutable router, allowlist setters; `spec/keeper.spec.json` | V3/V4 legs, packed paths and V4 keys are owner-allowlisted; contract supports any allowed path | Complete in contract; enabling new paths needs Chenzo owner tx |
| Multi-router cascade | `contracts/FlashLiquidator.sol:511` | The router is immutable; a cascade over several routers is not in this source | **OPEN — needs Chenzo decision**: adding a router set/refactor would exceed the current creation-code margin (501 B under EIP-3860); owner must decide whether to fund that refactor instead of deploying this build |
| Non-WETH coinbase bribe | `contracts/FlashLiquidator.sol:1370` | Bribe is paid only when profit asset is WETH; non-WETH profit needs an extra swap path | **OPEN — needs Chenzo decision**: accept WETH-only bribe or add an owner-approved debt-to-WETH swap leg |
| Live mainnet source verification and deploy | `data/contract-connections-2026-12-23.json`; `docs/verification/` | Live contract is the old 7,678 B build; new source is 22,681 B runtime, 48,670 B initcode; verification input prepared | **OPEN — needs Chenzo key/money/signature** |
| Arbitrum candidate venues | `config/chains/arbitrum.json:74-80`; candidates at configureUniversal | 5 enabled providers have chain reads; `morpho` and `poolManager` are marked candidates; provider 14 disabled | **OPEN — needs Chenzo confirmation of venue/pool addresses**; deploy also needs balance above floor and L1 fee read |
| Solana venues and program | `config/solana/liquidation.json`; `solana/program/src/lib.rs`; `docs/solana/BUILD.md` | Kamino bonus and permissionless proven; marginfi 6% premium but flash loans not CPI-callable; Save 5% stated; program IDs and instruction layouts not in repo | **OPEN — needs Chenzo confirmed venue/program addresses, funding decision and deploy wallet** |
| Universal deployer artifact guard | `scripts/deploy-universal.ts` | Required-functions list did not check the new completeness functions | **CLOSED**: four new function names added; plan notes treasury/bribe defaults and batch cap |

## 3. Gaps closed with red then green proofs

All commands ran in this workspace; foundry is at `$HOME/.foundry/bin`. Full
forge test: see section 5. Each mutation was restored byte-identical before the
green rerun (verified by `git diff` on `config/chains/arbitrum.json` and source
restores).

| Closed gap | Guard test | Red mutation and result | Green result (PT) |
| --- | --- | --- | --- |
| Batch liquidation | `contracts/test/UniversalLiquidation.t.sol`: `testLiquidateBatchTwoRoutesPaysOwnerTwice`, `testLiquidateBatchIsAtomicOnSecondRouteFailure`, `testLiquidateBatchRefusesEmptyAndOversize` | Removed `_liquidateRoute(routes[index]);`: forge exit 1 at 2026-12-24 19:59:50 PST, `[FAIL: two liquidation profits]`, `[FAIL: call was accepted]` (2 failed) | forge exit 0 at 20:00:00 PST, 2 passed, 0 failed |
| 90% retry | `testLiquidationRetriesWithNinetyPercentWhenPoolRejectsFullDebt`, `testLiquidationStopsAfterFourFailedAttempts` | Changed scale 9/10 to 8/10: forge exit 1 at 20:00:10 PST, `[FAIL: retry scaled debt to 90 percent]` | forge exit 0 at 20:00:23 PST, 1 passed, 0 failed |
| Treasury | `testTreasuryReceivesProfitAndClearRestoresOwner`, `testTreasuryControlsAreOwnerOnlyAndRejectZero` | Made `_profitRecipient` always return owner: forge exit 1 at 20:00:36 PST, `[FAIL: treasury receives liquidation profit]` | forge exit 0 at 20:00:48 PST, 1 passed, 0 failed |
| WETH Coinbase bribe | `testCoinbaseBribePaidFromWethLiquidationProfit`, `testCoinbaseBribeCappedAndIgnoredForNonWethProfit` | Flipped `q.asset == weth` to `!=`: forge exit 1 at 20:01:00 PST, `[FAIL: coinbase receives 10 percent of WETH profit]`, `[FAIL: INSUFFICIENT_BALANCE]` (2 failed) | forge exit 0 at 20:01:11 PST, 2 passed, 0 failed |
| Solana same-transaction proof model | `tests/solana-liquidation.test.ts` (7 tests) | Flipped `if (!input.sameTransaction)` to `if (input.sameTransaction)`: node test exit 1 at 20:01:12 PST, `ℹ fail 3`, `different_transaction` assertion failed | node test exit 0 at 20:01:12 PST, 6 passed, 0 failed; after the refusal-mapping test was added, rerun at 20:12 PST: 7 passed, 0 failed |
| Arbitrum config / provider set | `tests/arbitrum-completeness.test.ts` (3 tests) | Removed provider 13 from `config/chains/arbitrum.json`: node test exit 1 at 20:01:18 PST, `ℹ pass 1`, `ℹ fail 2` | node test exit 0 at 20:01:19 PST, 3 passed, 0 failed |
| Arbitrum five-provider Aave same-tx repayment | `contracts/test/UniversalLiquidation.t.sol`: `testArbitrumProviderSetConfiguresAndAaveRepaysSameTx` | Guarded by the forge suite; a flash loan that does not repay reverts the mock provider (`NOT_REPAID`) and the repayment assertion fails | forge exit 0 in the full 127-test run at 2026-12-24 20:54:25 PST (49-test suite passes) |

The full forge suite count after the additions is recorded in section 5.

## 4. Items still open and what each needs

These are the only remaining items. Every one needs Chenzo's key, money,
signature, decision, or a live fact that is not available in this sandbox.

| # | Item | Why it cannot be closed here | What Chenzo must do |
| --- | --- | --- | --- |
| 1 | Deploy the new universal contract on Ethereum mainnet, then Base | Deploying signs sends and spends money; no key is available or allowed here | Give deploy yes, fund the deployer, sign/send |
| 2 | Verify the new mainnet source on Etherscan | Explorer API key is Chenzo's secret; no key printed | Set the Etherscan API key and approve the verify command |
| 3 | Set mainnet `minProfitBps` from 10 to 1 | Owner-only signature; the task forbids touching it | Sign `setMinProfitBps(1)` with the cold owner |
| 4 | Allowlist weETH/WETH 0.05% path on mainnet | Owner-only `setPathAllowed`; owner tx prepared but not sent | Sign the prepared calldata |
| 5 | Confirm Arbitrum venue/pool addresses (`morpho`, `poolManager`) and re-enable provider 14 only if read on chain | Candidate addresses are not confirmed deployments in the repo; deployer balance is 0.0048 ETH below the 0.005 ETH floor and L1 data fee is UNKNOWN | Confirm the two addresses, decide on provider 14, fund above floor and approve Arbitrum deploy |
| 6 | Confirm Solana venue program addresses and Kamino/Save instruction layouts, decide funding (marginfi flash loans are not CPI-callable), provide program keypair/deploy wallet and toolchain | Addresses/layouts are live facts not present; S02 returned HTTP 410 FAILED; no Solana toolchain or wallet exists here | Confirm addresses/layouts or allow a live IDL read; decide funding; provide deploy wallet and deploy yes |
| 7 | Decide on non-WETH Coinbase bribe and multi-router cascade | Both are product/owner decisions about extra swap paths or a larger refactor; WETH-only bribe is implemented and the current build fits under EIP-3860 by 482 B | Choose whether to keep WETH-only bribe and the immutable router, or fund a follow-up refactor |
| 8 | Replace older live contracts: old Base `0xb157…807d` and Arbitrum `0x3183…D076` are not this source | Only a deploy can replace them | Fund and approve the later chain deploys after Ethereum/Base order is met |

## 5. Contract sizes, tests and checks

Sizes from `forge build --sizes` (optimizer on, 200 runs, solc 0.8.26), read
2026-12-25 03:57 UTC / 2026-12-24 19:57 PST after the last contract edit:

| Contract | Runtime B | EIP-170 limit | Runtime margin B | Initcode B | EIP-3860 limit | Initcode margin B |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| `FlashLiquidator` | 22,681 | 24,576 | 1,895 | 48,670 | 49,152 | 482 |
| `UniversalCallbacks` | 24,220 | 24,576 | 356 | 24,992 | n/a (deployed by constructor, not initcode transaction) | n/a |
| `UniversalExecutor` (retired, not deployed) | 18,675 | 24,576 | 5,901 | 19,358 | 49,152 | 29,794 |

Size sources and PT read times: `forge build --sizes` run 2026-12-24 19:57 PST
(2026-12-24 20:28 PST, after the `liquidateRoute` health pre-check line);
runtime hash `0x90ada114…a402`, creation hash `0x0f715705…2ece` recorded in
`data/contract-connections-2026-12-23.json`.

Test counts:

- Forge `contracts/test`: baseline 117 passed, 0 failed, 34 skipped (17 suites),
  read 2026-12-24 19:36 PST. After m352, full `forge test` exited 0 at
  2026-12-24 20:54:25 PST: **127 passed, 0 failed, 34 skipped** (17 suites, 161
  total tests); `UniversalLiquidation.t.sol` alone is 49 passed, 0 failed
  (23.60 ms suite time).
- Unit `tests/`: 2,800 in 249 files before m352; +10 tests in 2 new files
  (`tests/solana-liquidation.test.ts` 7, `tests/arbitrum-completeness.test.ts`
  3) = **2,810 tests in 251 files**, counted by `check:stats` and the real
  `npm test` run.
- Audit `tests-audit`: 18 declarations unchanged; its 10 `FlashLiquidator`
  address casts changed to `payable(...)` only to compile with `receive`.

Sources and PT read times for the numbers above:

| Number | Value | Source | PT read time |
| --- | --- | --- | --- |
| Mainnet live contract | 7,678 B, old build, owner `0xbdf5…407a`, operator `0x7e0E…350f`, minProfitBps 10, paused false | `data/contract-connections-2026-12-23.json`, read at block 26,691,911 via ethereum-rpc.publicnode.com | 2026-12-23 00:31:31 PST |
| Live mainnet block | 26,691,911 | same record | 2026-12-23 00:31:31 PST |
| Config minProfitBps | 10 (owner target 1 bps) | `config/chains/ethereum.json:40`, live read block 26,678,256 | live read 2026-12-21 10:47:52 UTC = 02:47:52 PST |
| Mainnet reserves / near-line accounts / bonus | 69 reserves; 97 watchlist, 20 HF<1.02; highest nominal 10.00% on 5 frozen reserves with no watched holder; 11,000 bps on 5 reserves; 20 near-line net 0.90% | `docs/research/indicators-2026-12-23.md` (S1/S2), block 26,697,065 | 2026-12-23 17:50:49-18:01:45 PST |
| weETH 0.05% path, slice caps, bundle threshold | path bytes/hash; WETH 4000, weETH 2000, bundle above $1,000 | `docs/audit/m341-chenzo-yes-2026-12-24.md`, `src/mainnet-allowlist.ts`, `policy.json` | 2026-12-24 10:38:11-10:38:21 PST (doc read 20:02 PST) |
| Arbitrum providers and balance | `[1,2,4,12,13]`, candidates `morpho`/`poolManager`, 0.0048 ETH < 0.005 floor, L1 fee UNKNOWN, block 535,337,098 for provider reads | `config/chains/arbitrum.json`, `docs/plan/deploy-base-arbitrum-solana-2026-12-23.md` | provider read 2026-12-21 10:48:02 UTC; balance/plan read 2026-12-24 05:13:03 PST |
| Solana venues and fees | Kamino dynamic bonus, marginfi 6% (5% floor) not CPI-callable, Save 5%, SOL $60.52, base fee 5,000 lamports, slot 485,410,535 | `docs/plan/solana-2026-12-23.md`, `config/solana/liquidation.json`, `docs/solana/README.md` | 2026-12-24 05:06:56-05:07:00 PST; fee/SOL reads 2026-12-22 02:30-02:35 PST and 05:16:05 PST |

Check exit codes (all run in this workspace; full logs are in the commit record):

| Check | Exit | PT time | Result |
| --- | ---: | --- | --- |
| `npm run compile:contract` | 0 | 2026-12-24 20:27:12 PST | ABI 142 entries, 71 functions, 19 events |
| `forge build --sizes` | 0 | 2026-12-24 20:27:32 PST | sizes above; `deny = "warnings"`, zero warnings |
| `forge test` (all contracts/test) | 0 | 2026-12-24 20:54:25 PST | **127 passed, 0 failed, 34 skipped** (17 suites, 161 total); `UniversalLiquidation.t.sol` 49 passed |
| `npm run lint` | 0 | 2026-12-24 20:55:46 PST | ESLint clean; docs check OK (114 documents) |
| `npm test` | 0 | 2026-12-24 20:44:56-20:53:55 PST | **2,810 tests, 2,810 pass, 0 fail, 0 skipped, 328 suites**; duration 538.8 s; 251 files |
| `npm run verify` | 0 | 2026-12-24 20:56:39-21:09:45 PST | full verify exit 0: lint, typecheck, compile, contract checks, npm test (2,810 pass), forge, relay, balance, review, audit, red, empty, brain and every gate through strict-standard |
| `npm run check:stats` | 0 | 2026-12-24 20:55:50 PST | 2,810 tests / 251 files, 5 rules, 0 failed |
| `npm run check:docs` | 0 | 2026-12-24 20:56:12 PST | 114 documents; links, anchors, fences, headings, phone commands, deploy rollbacks and npm scripts agree |

No deploy was run, no transaction was sent, no key value was printed, and
`minProfitBps` was not changed.
