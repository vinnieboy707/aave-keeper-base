# m181 guard commit claim audit (2026-12-19)

[← docs map](../INDEX.md)

Audit of the four commits on 2026-12-19 that changed guards or their records:
`3ca2ef5` (root AGENTS.md number guard, m172), `4d13ab6` (swap-fee verify, m176),
`ba9ab09` (weETH/WETH 0.05% pool case, m177) and `14017fb` (docs INDEX check,
m178). Each claim was checked against the repository: code, tests, generated
checks and the report itself. A report sentence alone was not accepted as proof.

No key, token or secret was read or printed. No transaction was sent and no
database row was written. No code or test was changed by this audit.

## Read context

All repository, document, git and command reads in this audit were made on
2026-12-19 between 10:15 and 10:45 PST (18:15 to 18:45 UTC). The commit author
times below are from `git show --format='%H %cI'`.

| Commit | Subject | Commit time (PST) | Commit time (UTC) |
| --- | --- | --- | --- |
| `3ca2ef55b0c466459740600026aed22edaf3a7f0` | test: guard root AGENTS.md hard numbers and fix webhook count (m172) | 2026-12-19 08:49:27 PST | 2026-12-19T16:49:27Z |
| `4d13ab6c2c3e46802d2e1207c789885ccd4bd9e5` | docs: add m176 swap-fee verification proof | 2026-12-19 09:29:04 PST | 2026-12-19T17:29:04Z |
| `ba9ab09db413e91edd217c95d7c25d5f9b39ceee` | docs: case for deeper weETH/WETH 0.05% pool, owner tx gas and payback (m177) | 2026-12-19 09:48:00 PST | 2026-12-19T17:48:00Z |
| `14017fb075f7b7e3e0f743554f28e102f6eee26d` | docs: index 2026-12-19 audit and profit docs and add INDEX check (m178) | 2026-12-19 09:57:30 PST | 2026-12-19T17:57:30Z |

Method:

- Read the four commits with `git show`, the report or handoff log each commit
  carries, the cited code and test files, and the cited data files.
- Recomputed every arithmetic claim that can be recomputed from the numbers the
  report prints.
- Ran the covering focused tests and checks, including a clean archive copy of
  HEAD for checks that scan the working tree, so untracked sibling directories
  in this workspace do not distort the result.
- A claim is **PROVEN** when a named file and line in this repository support it,
  or when an arithmetic result follows from the inputs the report states.
- A claim is **UNPROVEN** when the repository cannot support it on its own. Most
  unproven claims are live chain reads, scratch red runs, handoff-run totals or
  process assertions. The needed proof is named for each one.

## Result count

| Commit | Claims | Proven | Unproven |
| --- | ---: | ---: | ---: |
| `3ca2ef5` (m172) | 13 | 9 | 4 |
| `4d13ab6` (m176) | 12 | 4 | 8 |
| `ba9ab09` (m177) | 15 | 10 | 5 |
| `14017fb` (m178) | 11 | 9 | 2 |
| **Total** | **51** | **32** | **19** |

## 1. Commit 3ca2ef5 (m172, root AGENTS.md number guard)

Sources: the commit diff, `docs/audit/m172-agents-md-number-drift-2026-12-19.md`,
`handoff/log/20261219T164859670Z-freebuff-freebuff-cloud-c3187c.md`, and the
files cited below. All read in the audit window above.

| ID | Claim | Proof in the repository, or UNPROVEN | Result |
| --- | --- | --- | --- |
| M172-1 | A new test file pins every hard number in root AGENTS.md to the code constants, policy, spec, deployment data, handoff kit and recorded gas read. | `tests/agents-md-numbers.test.ts:1-259`; one test at line 66. Ran `node --import tsx --test tests/agents-md-numbers.test.ts` at 10:27 PST: 1 test, 1 pass, 0 fail, exit 0. | PROVEN |
| M172-2 | The webhook count was fixed from ten to eleven in AGENTS.md, with the sync-generated copies. | `AGENTS.md:228` says eleven; `src/webhook.ts:28-40` has 11 entries in `KEEPER_EVENT_KINDS`; `docs/WEBHOOKS.md:70-80` has 11 event rows; commit diff changes AGENTS.md:228. At commit `3ca2ef5`, `criticality.json:1103`, `docs/CRITICALITY.md:204` and `docs/NAMES.md:582` all say eleven. | PROVEN |
| M172-3 | The profit floor is gas cost plus 0.01 USD in policy, with the `MIN_PROFIT_OVER_GAS_USD` override, and the owner target is `setMinProfitBps(1)` (1 bps), with 0 refused because it disables the on-chain guard. | `policy.json:6`; `src/profit-floor.ts:17,35-42`; `src/policy.ts:202-207`; `src/min-profit-bps.ts:10-12,29-50`; `src/config.ts:529`; `AGENTS.md:64-71`. | PROVEN |
| M172-4 | The one profit-floor formula is imported by all nine named modules. | `src/policy.ts:7`, `src/sizing.ts:34`, `src/gas-bid.ts:25`, `src/competition.ts:28`, `src/prepared.ts:37`, `src/attempts.ts:14`, `src/replay.ts:42`, `src/keeper.ts:33`, `src/market.ts:18` all import from `./profit-floor.js`. | PROVEN |
| M172-5 | The latest recorded gas read in section 6 of the gap doc yields $0.126423 gas cost, $0.136423 floor and $0.226348 readiness cost. | `docs/profit/mainnet-gap-2026-12-19.md:325,355,381-393`. Recomputed: 1,169,527 × 0.069202411 gwei × $1,562.04929688 = $0.126423035456; plus $0.01 = $0.136423035456; readiness 2,093,919 × 0.069202411 gwei × $1,562.04929688 = $0.226347571266, printed $0.226348. All agree to 6 decimals. | PROVEN |
| M172-6 | Rows 1 to 42 of the report's hard-number table match the code, data or document at the cited line. | Table in `docs/audit/m172-agents-md-number-drift-2026-12-19.md:103-144`, checked against the cited constants (for example `src/chains.ts:33,144,168,177-178`, `src/config.ts:529,599-600`, `src/phone-command.ts:22-28,34,135-140`, `src/finish-plan.mjs:9-11,20-22`, `src/landing.ts:28`, `src/roll.ts:25`, `src/push-lane.ts:32`, `src/executor.ts:31-38`, `src/self-repair.ts:33-39`, `src/rounds.ts:26-32`, `spec/keeper.spec.json:60-72`, `data/executor-deployment.json:3-5`). Two citation offsets do not change the values: row 34 cites `src/self-repair.ts:30-39` while `REPAIR_RULES` is at 33-39; row 38 cites `src/triggers.ts:800,1014`, while the phrase `one socket` is at `src/triggers.ts:434,597` and line 800 is the one-subscription comment. | PROVEN |
| M172-7 | Root AGENTS.md says the cloud resources are shared by all six repos, and the cited source supports six. | `AGENTS.md:274` says six. The cited source `docs/skills/CLOUD-RESOURCES.md:1-3` says `One list for every repo` and names no count of six. Proof needed: add the six-repo list to `docs/skills/CLOUD-RESOURCES.md` or cite a source that names six, or change AGENTS.md to `every repo`. | UNPROVEN |
| M172-8 | The fresh read arithmetic at block 26,665,576 is $0.253717 gas cost and $0.263717 floor. | Report `docs/audit/m172-agents-md-number-drift-2026-12-19.md:86-87`. Recomputed from its stated inputs: 1,169,527 × 0.139000243 gwei × $1,560.71305644 = $0.253716595714, rounded $0.253717; plus $0.01 = $0.263717. | PROVEN |
| M172-9 | The fresh chain read at block 26,665,576 returned 7,678 bytes, owner `0xbdf5...407a`, operator `0x7e0E...350f`, `paused` false, `minProfitBps` 10, gas price 0.139000243 gwei and WETH price $1,560.71305644. | UNPROVEN. The repository records the same contract facts at `spec/keeper.spec.json:60-72`, `src/chains.ts:166-168` and `src/phone-command.ts:20-30`, but no tracked artifact holds this block read or its block hash. Proof needed: an archive-node re-read at block 26,665,576 with the block hash, or the raw RPC output committed with its read time. | UNPROVEN |
| M172-10 | The three scratch red proofs at 08:28:52 to 08:28:54 PST, the sha256 restore and the 08:28:56 PST green rerun happened as printed. | UNPROVEN from the repository. It is recorded only in `docs/audit/m172-agents-md-number-drift-2026-12-19.md:177-188` and `docs/TEST-RED-PROOFS.md:189`. The test file shows the guarded comparisons exist at `tests/agents-md-numbers.test.ts:84-259` and passes now, but the historical runs in `/tmp/m172-redproof` are not tracked. Proof needed: rerun the three breaks in a clean checkout of `3ca2ef5` and record the output and hashes. | UNPROVEN |
| M172-11 | The unrelated R1 failure from the m165 keyed URL was fixed by changing line 103 to separate host/path from query pair. | The `3ca2ef5` diff changes `docs/audit/m165-deploy-check-verify-2026-12-19.md` line 103; current line 103 holds no literal keyed URL; `tests/rule-gate.test.ts` ran 7 tests, 7 pass, exit 0 at 10:39 PST. Report lines 205-217. | PROVEN |
| M172-12 | The rebased full `npm run verify` exited 0 at 08:48:05 PST with 1847 unit passes, 0 fails, and all named checks exit 0. | UNPROVEN from the repository. It is recorded only in `handoff/log/20261219T164859670Z-freebuff-freebuff-cloud-c3187c.md:6` and report lines 205-217. Proof needed: rerun `npm run verify` in a clean checkout of `3ca2ef5`, or keep the test log as a tracked artifact. | UNPROVEN |
| M172-13 | The only code change is the new drift test and no money path, floor value or code constant changed. | `git show --stat 3ca2ef5` adds `tests/agents-md-numbers.test.ts`; the other edited files are `AGENTS.md`, `README.md`, `criticality.json`, `docs/CHANGELOG.md`, `docs/CRITICALITY.md`, `docs/INDEX.md`, `docs/NAMES.md`, `docs/TEST-RED-PROOFS.md`, the m165 audit doc, the handoff log and `OPEN-WORK.json`. No file under `src/`, `scripts/`, `contracts/` or `policy.json` is changed. | PROVEN |

## 2. Commit 4d13ab6 (m176, swap-fee verification proof)

Sources: `docs/audit/m176-swap-fee-verify-2026-12-19.md`, the checked document
`docs/profit/swap-fee-2026-12-19.md`, `OPEN-WORK.json` m176 proof, and
`handoff/log/20261219T172856560Z-freebuff-freebuff-cloud-ed0ea8.md`.

| ID | Claim | Proof in the repository, or UNPROVEN | Result |
| --- | --- | --- | --- |
| M176-1 | The checked document is `docs/profit/swap-fee-2026-12-19.md` at `d4aece0`, that commit created it, no later commit changed it at `3c9d2c0`, and its SHA-256 is `019ad160...b2d3fd`. | `docs/audit/m176-swap-fee-verify-2026-12-19.md:10-27`; current `sha256sum docs/profit/swap-fee-2026-12-19.md` gives `019ad160bdb7556f216c54a49c9247c91b07b69b423592c57d52237205b2d3fd`; `git log --oneline -- docs/profit/swap-fee-2026-12-19.md` lists only `d4aece0`; `git diff d4aece0 3c9d2c0 -- docs/profit/swap-fee-2026-12-19.md` is empty (0 lines). | PROVEN |
| M176-2 | The two nearest accounts are `0x1964...2e02` (rank 14) and `0x08fc...4e8f` (rank 5), and the document prints their values as 1.0460 bps / $94.14 and 1.1011 bps / $160.36 at health 1.000684 and 1.000693. | `docs/profit/swap-fee-2026-12-19.md:36,148,157`; report table `docs/audit/m176-swap-fee-verify-2026-12-19.md:28-40`. | PROVEN |
| M176-3 | The document defines seized collateral as repay × 1.05 at oracle prices, first-call repay as 50% of debt above health 0.95, round-trip loss bps as (in minus back) / in × 10000, one-way fee as half that, and swap fee USD as seized USD × one-way bps / 10000. | `docs/profit/swap-fee-2026-12-19.md:81-94,127-129`; report `docs/audit/m176-swap-fee-verify-2026-12-19.md:42-52`. | PROVEN |
| M176-4 | The read at block 26,665,624 with hash `0xfe71f2c5...` on eth.drpc.org and blastapi made 21 calls per host, 0 failed, at 09:24:53 PST. | UNPROVEN from the repository. Report lines 55-82 name live hosts and `/tmp/m176-final.mjs`, `/tmp/m176-v3sim.mjs`, `/tmp/m176-result.json`, none of which is tracked. Proof needed: archive RPC re-read with the block hash, raw call counts and the saved result file. | UNPROVEN |
| M176-5 | The pool state and chain inputs at block 26,665,624 (tokens, fee 100, tickSpacing 1, sqrtPriceX96, tick 2242, liquidity, Aave oracle prices, getUserAccountData health and debt, debt-token balances, 50% repay and seized collateral) were read equal on both hosts. | UNPROVEN from the repository. Only the report records them at lines 83-118; the arithmetic for seized USD does follow from its printed amounts: 460.37921867514467 × $1,954.80652902 = $899,952.3024912991 and 745.003373162795 × $1,954.80652902 = $1,456,337.458000555. Proof needed: raw RPC output at the pinned block and block hash. | UNPROVEN |
| M176-6 | The own pool-state simulation and the Quoter V1 cross-check returned the printed raw amounts, ticks and 8 of 8 raw comparisons equal on both hosts; Quoter V1 selector is `0xf7729d43`. | UNPROVEN for the live outputs; report lines 75-81 and 120-140 are the only record. The selector is proven mathematically: `toFunctionSelector('quoteExactInputSingle(address,address,uint24,uint256,uint160)')` returns `0xf7729d43`. Proof for the outputs: save the raw Quotes and simulation output with the block hash. | UNPROVEN |
| M176-7 | From the stated raw amounts the one-way fee is 1.046047 bps for `0x1964...` and 1.101092 bps for `0x08fc...`, and both round to the document's printed fee and USD at doc precision. | Recomputed from report lines 120-140: (460379218675144646309 minus 460282902976501604200) / 460379218675144646309 × 10000 = 2.092094836952 bps, half = 1.046047418476 bps, rounds to 1.0460. Same method gives 2.202184063971 / 2 = 1.101092031986, rounds to 1.1011. Seized USD times each full-precision rate / 10000 gives 94.1392782773 and 160.3561570886, which round to $94.14 and $160.36. | PROVEN (given the stated raw amounts, which are M176-6) |
| M176-8 | The derived USD is $94.13924061641158 and $160.35615243047468, with gaps -$0.000759 and -$0.003848, described as unrounded values and gaps. | UNPROVEN as stated; the printed USD and gaps use the 6-decimal rounded bps, not the unrounded bps. 899,952.3024912991 × 1.046047 / 10000 = 94.13924061641158 and 1,456,337.458000555 × 1.101092 / 10000 = 160.35615243047468, while full-precision bps gives 94.1392782773 (gap -$0.000722) and 160.3561570886 (gap -$0.003843). Report lines 131-133, 151-153. The rounding verdict does not change. Proof needed: show the rounding step or print the full-precision USD and gap. | UNPROVEN |
| M176-9 | The gap tolerance of 0.00005 bps and 0.005 USD is the acceptance rule for MATCH. | UNPROVEN as a repository standard. `docs/audit/m176-swap-fee-verify-2026-12-19.md:144-146` states it as the report's own tolerance; no project document or test names it. Proof needed: cite a project tolerance source, or keep it labelled as a report-local threshold. | UNPROVEN |
| M176-10 | The live wstETH liquidation bonus is 6.00%, and the other 21 rows of the swap-fee document were not recomputed. | UNPROVEN from the repository. The 6.00% value is printed in `docs/profit/swap-fee-2026-12-19.md:123` (another document's read), and the non-recompute is a process statement at report lines 165-173. Proof needed: chain reserve-config read and a scope statement in the handoff log. | UNPROVEN |
| M176-11 | The verifier read the file from `/workspace/chats/998b87db2f5c8c9cca6b0ce4/m167-verify-aave` and the values came from `/tmp/m176-result.json`. | UNPROVEN from the repository; those paths are outside this tree and not tracked. Report lines 12-27 and 63-65. Proof needed: commit the script and output, or name an in-tree evidence path. | UNPROVEN |
| M176-12 | No secret, token or key was read or printed; no transaction was sent and no database row was written. | UNPROVEN from the repository; report lines 3-5 are a process assertion. Proof needed: command audit or execution log; the commit diff itself adds only the report, the handoff log and OPEN-WORK changes. | UNPROVEN |

## 3. Commit ba9ab09 (m177, weETH/WETH 0.05% pool case)

Source document: `docs/profit/weeth-005-pool-case-2026-12-19.md` (329 lines added
in the commit; no other file changed).

| ID | Claim | Proof in the repository, or UNPROVEN | Result |
| --- | --- | --- | --- |
| M177-1 | The commit adds the 329-line case document and no other file. | `git show --stat ba9ab09` shows one file, `docs/profit/weeth-005-pool-case-2026-12-19.md`, 329 insertions. | PROVEN |
| M177-2 | `SWAP_PATHS` in `src/flash.ts` has 16 paths, includes `weETH → WETH, 0.01%` with fee 100, has no `weETH → WETH, 0.05%` entry, and the spec and tests hold the 16-path table. | `src/flash.ts:91-110` (single-hop list including line 98) and `src/flash.ts:160` (`SWAP_PATHS`); `spec/keeper.spec.json:1246` `swapPaths` has 16 labels; `tests/flash.test.ts:202-214` pins `SWAP_PATHS` length and order to the spec; document lines 251-253 and 302. | PROVEN |
| M177-3 | The owner transaction call is `setPathAllowed(bytes,bool)`, selector `0x24b4bc43`; the path bytes encode weETH/WETH fee 500; its keccak256 is `0x5296d07c...0a9e`; `NotOwner()` selector is `0x30cd7471`; the contract is owner-only. | `contracts/FlashLiquidator.sol:283-284` (`setPathAllowed` and `if (msg.sender != owner) revert NotOwner();`); computed with viem: `setPathAllowed(bytes,bool)` = `0x24b4bc43`, `NotOwner()` = `0x30cd7471`, keccak256 of the printed path = `0x5296d07cd11429d2b68bb34ec385f534f0ec32268b828a10fb28a208aba50a9e`. Note: the document line 220 cites `contracts/FlashLiquidator.sol line 283` for the revert; the function starts at 283 and the revert is at 284. | PROVEN |
| M177-4 | Mainnet paths are built from the labels in `src/chain-paths.ts`, and `PathAllowlist.resolve` returns the first allowed path in list order. | `src/chain-paths.ts:105-122` builds paths from `input.labels`; `src/flash.ts:207-232` (`load` keeps allowed paths in path order; `resolve` uses `this.loaded.find`). | PROVEN |
| M177-5 | Config and policy constants used by the case: `DEPTH_SHARE_BPS` default 5,000, `SLIPPAGE_BPS` default 30, $5,000,000 policy per-trade cap, $10,000 ticket, and the `sizeTrade` / `exitDepthUsd` functions. | `src/config.ts:725,737`; `policy.json:3`; `src/market.ts:199-205` `TICKET_USD`; `src/market.ts:23,1053,1432`; document lines 121-128 and 164. | PROVEN |
| M177-6 | Owner scripts price gas with `gasCostAtMaxFee`; the pinned max-fee cost is $0.018723 and the spot cost is $0.015603. | `src/send-fees.ts:90` exports `gasCostAtMaxFee`; arithmetic from document lines 259-273: 47,090 × 0.259185136 gwei × $1,534.0451 = 0.018723063482 ETH = $0.018723, and 47,090 × 0.215988206 gwei × $1,534.0451 = $0.015603 (ratio to pinned 0.83336). | PROVEN (arithmetic; inputs are M177-11) |
| M177-7 | Payback is 0.0000008334 days (0.07 s) for +$22,465.59, 0.00003383 days (2.92 s) for +$553.50, and 0.00010699 days (9.24 s) for +$175.00, and spot figures scale by 0.8334. | Recomputed from the printed $0.018723: 0.018723 / 22465.59 = 8.3340789e-7 days, 0.072006 s; / 553.50 = 0.0000338266 days, 2.9226 s; / 175 = 0.0001069886 days, 9.2438 s; spot/pinned = 0.015603 / 0.018723 = 0.83336. Document lines 279-296. | PROVEN (given the printed inputs) |
| M177-8 | The extra-net table is arithmetically consistent: +$553.50, +$22,465.59 and +$175.00 equal row differences, and bonus/slippage/swap-fee cells follow the stated formulas. | Document lines 171-205. Recomputed examples: $1,214,623.65 × 5% = $60,731.18; × 30 bps = $3,643.87; $1,214,623.65 × 1.05 × 16.16 bps / 10000 = $2,060.97; net $60,731.18 - $3,643.87 - $2,060.97 - $0.387506 = $55,025.95. Differences: $55,579.45 - $55,025.95 = $553.50; $77,491.54 - $55,025.95 = $22,465.59; $39,693.85 - $39,518.85 = $175.00. | PROVEN (arithmetic; quotes are M177-9) |
| M177-9 | Live chain state at block 26,665,951: both pool addresses, balances, ticks, liquidity, `allowedPath` true/false results, contract `paused`, `minProfitBps`, `owner()`, `operator()`, `swapTargetAllowed`, and 9 path results, all equal on publicnode and cloudflare-eth. | UNPROVEN from the repository. Document lines 74-120 and 218-250 are the only record; only the 0.01% pool address appears elsewhere in earlier docs (`docs/profit/swap-fee-2026-12-19.md:62`) and the 0.05% pool address appears in `docs/profit/swap-fee-2026-12-19.md:71`. The code and spec contain no 0.05% path. Proof needed: archive RPC reads at block 26,665,951 with block hash and both providers' raw outputs. | UNPROVEN |
| M177-10 | The 95-account watch at block 26,665,951 had 95 read, 0 failed, 23 hot, 0 at or below health 1.00; the two nearest accounts, the 19 weETH accounts and the 16 weETH-only accounts have the printed health, debt and weETH values. | UNPROVEN from the repository. Document lines 25, 43, 65-72 and 319-329; the only tracked watch output is `jobs/watch-mainnet/last.json` at block 26,666,034 (95 checked, 95 read, 0 failed, 23 hot, 0 below one), a different block and no per-account detail. Proof needed: the watch output and per-account reads at block 26,665,951 with watchlist hash and host. | UNPROVEN |
| M177-11 | Owner nonce 19, owner balance 0.000182879385719561 ETH, `eth_estimateGas` 47,090, max fee 0.259185136 gwei, tip 0.000003554 gwei, static `eth_call` from owner returns `0x` and from operator/random address reverts `0x30cd7471`, both providers agree. | UNPROVEN from the repository. Document lines 222-250 and 259-276 are the only record. The selector math for `0x30cd7471` is proven in M177-3, and the arithmetic in M177-6 follows from these inputs. Proof needed: archive RPC calls and raw outputs at block 26,665,951. | UNPROVEN |
| M177-12 | The operator key cannot send this owner transaction; the owner key is required. | `contracts/FlashLiquidator.sol:283-284` refuses any `msg.sender != owner`; `src/min-profit-bps.ts:20` gives the cold owner address matching document line 222 and `src/finish-plan.mjs:10`. The live static-call evidence is M177-11. | PROVEN (code-level; live call is M177-11) |
| M177-13 | The keeper signer is not the live operator (one of the standing blockers in the closing section). | UNPROVEN from the repository. Document lines 319-329 refer to section 3 of `mainnet-gap-2026-12-19.md`; that is another document's read, not proof. Proof needed: a chain read of `operator()` and the configured signer address, or a fresh readiness record committed with the read time. | UNPROVEN |
| M177-14 | No money path was changed; the commit is read-only documentation. | `git show --stat ba9ab09` shows only `docs/profit/weeth-005-pool-case-2026-12-19.md` changed; no code, contract, policy or config file changed. | PROVEN |
| M177-15 | No key was read for signing; no transaction was sent and no database row was written. | UNPROVEN from the repository; document lines 12-14 are a process assertion. Proof needed: execution log or command audit; the commit diff confirms only a documentation file changed. | UNPROVEN |

## 4. Commit 14017fb (m178, docs INDEX and check)

Sources: commit diff, `handoff/log/20261219T175730700Z-freebuff-freebuff-cloud-147d7d.md`,
`OPEN-WORK.json` m178 proof, `docs/audit` and `docs/profit` trees, and the
checks below.

| ID | Claim | Proof in the repository, or UNPROVEN | Result |
| --- | --- | --- | --- |
| M178-1 | `docs/INDEX.md` now lists every 2026-12-19 audit and profit document named in the handoff log (m165, m167, m171, m172, m174, m176, mainnet-gap, swap-fee m173, weeth-005 m177), and the check reports 85 entries resolving and 14 audit/profit docs listed. | `docs/INDEX.md:52-61`; `node scripts/index-check.mjs` exit 0 at 10:34 PST: `docs index OK: 85 entry(ies) resolve, 14 audit/profit doc(s) listed`; `docs/audit` has 11 `.md` files and `docs/profit` has 3 at commit `14017fb`, all listed. After this m181 report and the later m180 profit doc are added the current main tree reports 16 audit/profit docs and 87 resolving entries, and the check passes. | PROVEN |
| M178-2 | `scripts/index-check.mjs` fails an INDEX entry that points at a missing or non-file target, fails a `docs/audit` or `docs/profit` Markdown doc missing from INDEX, skips fenced blocks and external/anchor targets, and only reads. | `scripts/index-check.mjs:1-83` (failure paths at 41-46 and 68-72, watched directories at 17, reads only, no write calls). | PROVEN |
| M178-3 | `npm run check:index` exists and is wired into `npm run verify` after `check:docs`. | `package.json:61` defines `check:index`; `package.json:29` runs `npm run check:docs && npm run check:index && npm run check:constants`; `docs/NAMES.md:146`. | PROVEN |
| M178-4 | Three tests were added in `tests/doc-constants.test.ts` for missing target, unlisted audit/profit docs, and complete INDEX, and the file passes 23 tests. | Tests at `tests/doc-constants.test.ts:322-347`; helper `indexRepository` and `runIndex` at 304-320; ran `node --import tsx --test tests/doc-constants.test.ts` at 10:27 PST: 23 tests, 23 pass, 0 fail, exit 0. | PROVEN |
| M178-5 | `scripts/index-check.mjs` has a tier 3 criticality entry, and generated docs were synced. | `criticality.json:654-659` (tier 3); `docs/CRITICALITY.md:277`; `docs/NAMES.md:146`; `README.md:411` tier 3 count 301; `docs/CHANGELOG.md:26`. | PROVEN |
| M178-6 | One red-proof row was added to `docs/TEST-RED-PROOFS.md` and the header count was updated. | `docs/TEST-RED-PROOFS.md:193` is the INDEX target/coverage proof row; the header count at `docs/TEST-RED-PROOFS.md:3` reads `One hundred eighty-four` at current HEAD because m179 added a later row (the m178 diff changed 182 to 183); `tests/doc-constants.test.ts` header-count test passed inside the 23-pass run. | PROVEN |
| M178-7 | The read-only watch refreshed `jobs/watch-mainnet/last.json` to block 26,666,034, 95 checked, 95 read, 0 failed, and this cleared the m175 drift test that m177 made stale. | `jobs/watch-mainnet/last.json` has `block` `26666034`, `readAt` `2026-12-19T17:54:04.444Z`, counts `{checked:95, read:95, failed:0, withDebt:89, zeroDebt:6, hot:23, belowOne:0}`; at commit `ba9ab09`, `git show ba9ab09:jobs/watch-mainnet/last.json` has block `26665819`. The m177 document line 25 reports block 26,665,951: the old block is 132 below it, and the refreshed block is 83 above it. The test compares `block >= newest.block` at `tests/watch-mainnet-output.test.ts:215-223` using `newestWatchReport` at 132-156. Ran the test in a clean archive copy at 10:34 PST: 4 tests, 4 pass, 0 fail, exit 0. In this chat workspace the same test fails only because pre-existing untracked sibling directories hold duplicate watch files (`buffy-workspace/...`); that is an environment artifact, not a commit defect. | PROVEN |
| M178-8 | The handoff verify checks exited 0 with the printed outputs: 70 documents, strict 210 files plus 153 test files, criticality inventory complete, layout OK, index 85 entries and 14 audit/profit docs. | Clean archive copy of HEAD, commands run at 10:34 PST: `npm run check:docs` exit 0 (`docs OK: 70 documents...`), `check:strict` exit 0 (`strict OK: 210 files ... + 153 test files`), `check:criticality` exit 0 (`criticality OK...`), `check:layout` exit 0 (`layout OK...`), `check:index` exit 0 (`85 entry(ies) resolve, 14 audit/profit doc(s) listed`). Matches handoff log line 6. | PROVEN |
| M178-9 | The full `npm test` at 09:54:21 to 09:57:16 PST passed 1854 tests in 245 suites, 1854 pass, 0 fail. | UNPROVEN from the repository. Only `handoff/log/20261219T175730700Z-freebuff-freebuff-cloud-147d7d.md:6` records it; later commits changed the test count. Proof needed: rerun `npm test` in a clean checkout of `14017fb`, or keep the test log as a tracked artifact. | UNPROVEN |
| M178-10 | The scratch red proof in `work/m178-scratch` failed with exit 1 at 09:49:46 PST for a missing INDEX target and for each unlisted doc, restored sha256 `fd51b0ed...`, and then passed focused tests 23/23. | UNPROVEN for the historical runs, times and hashes. It is recorded at `handoff/log/20261219T175730700Z-freebuff-freebuff-cloud-147d7d.md:7` and `docs/TEST-RED-PROOFS.md:193`; the scratch directory is not tracked. The failure behaviour is proven by the tests in M178-4 and the script in M178-2; proof of the recorded run needs a rerun in a clean checkout or a tracked log. | UNPROVEN |
| M178-11 | The commit changed 14 files, 546 insertions and 382 deletions, including `jobs/watch-mainnet/last.json`, `scripts/index-check.mjs`, `tests/doc-constants.test.ts` and the synced docs. | `git show --shortstat --format='%H %cI' 14017fb` reports 14 files changed, 546 insertions, 382 deletions; `git show --name-only 14017fb` lists exactly those files. | PROVEN |

## Findings that need attention

1. **m176 USD and gap use a rounded intermediate.** The report's derived USD
   cells `$94.13924061641158` and `$160.35615243047468` and gaps
   `-$0.000759` and `-$0.003848` are reproduced only by using the 6-decimal
   rounded bps (1.046047 and 1.101092) in the USD formula. Full-precision bps
   gives `$94.1392782773` and `$160.3561570886`, gaps `-$0.000722` and
   `-$0.003843`. Both sets round to the document's $94.14 and $160.36, so the
   MATCH verdict stands. Proof needed: state the rounding step or use the
   full-precision values in the table. Source:
   `docs/audit/m176-swap-fee-verify-2026-12-19.md:129-163`, read 10:27 PST.
2. **m172 row 43 relies on a count its cited file does not contain.**
   `AGENTS.md:274` says all six repos; `docs/skills/CLOUD-RESOURCES.md:1-3`
   says only `One list for every repo`. Proof needed: add the six-repo list or
   change the AGENTS.md wording.
3. **Two minor line-citation offsets in m172.**
   `src/self-repair.ts:30-39` should start at 33 for `REPAIR_RULES`; the row 38
   citation `src/triggers.ts:800,1014` supports the one-subscription comment at
   800 but the `one socket` phrase the test checks is at 434 and 597. The
   claims' values are still proven.
4. **One line-citation offset in m177.**
   The document cites `contracts/FlashLiquidator.sol line 283` for the
   `NotOwner()` revert; line 283 is the function declaration and line 284 is the
   revert. The code and claim are proven.
5. **Live chain reads and scratch runs are not repository evidence.**
   The 19 unproven claims are mostly specific block reads (m172 block
   26,665,576; m176 block 26,665,624 and hosts; m177 block 26,665,951 and both
   providers) and scratch red or verify runs. Their data is plausible and some
   arithmetic is internally consistent, but the repository holds only the
   reports' word. A tracked raw output with block hash, host, read time, call
   count and failure count would settle each one.
6. **m178's m175 stale-test explanation is proven by the test itself, but the
   workspaces differ.** The clean archive copy passes all four watch-output
   tests; the chat workspace fails the duplicate-watch-file test because
   untracked sibling directories contain `last.json` and `watch-mainnet` files.
   That failure is not caused by commit `14017fb`.

## Checks run in this audit

All checks were run on 2026-12-19 between 10:24 and 10:45 PST. No check was
piped through `head` or `tail` to hide its exit status; exit statuses below are
the commands' own.

| Command | Result | Time (PST) |
| --- | --- | --- |
| `node --import tsx --test tests/agents-md-numbers.test.ts` | exit 0, 1 test, 1 pass, 0 fail | 10:27 |
| `node --import tsx --test tests/doc-constants.test.ts` | exit 0, 23 tests, 23 pass, 0 fail | 10:27 |
| `node --import tsx --test tests/rule-gate.test.ts` | exit 0, 7 tests, 7 pass, 0 fail | 10:39 |
| `node --import tsx --test tests/flash.test.ts tests/chain-paths.test.ts tests/watch-mainnet-output.test.ts` in this workspace | exit 1: watch-mainnet-output duplicate-file check found untracked sibling `buffy-workspace/...` files; flash and chain-paths passed | 10:30 |
| same three test files in clean `git archive HEAD` copy | exit 0, 4 tests in watch-mainnet-output, 4 pass, 0 fail; flash and chain-paths also exit 0 | 10:31 |
| `node scripts/index-check.mjs` | exit 0, `docs index OK: 85 entry(ies) resolve, 14 audit/profit doc(s) listed` (before adding this report) | 10:34 |
| clean archive: `check:docs`, `check:strict`, `check:criticality`, `check:layout`, `check:index` | each exit 0; outputs as in M178-8 | 10:34 |
| clean archive of HEAD plus this report and INDEX row: `node scripts/index-check.mjs` and `node --import tsx --test tests/doc-constants.test.ts` | index exit 0, `docs index OK: 86 entry(ies) resolve, 15 audit/profit doc(s) listed`; tests exit 0, 23 pass, 0 fail | 10:44 |
| after rebase onto `e6e67a3` (m180 added one profit doc): `node scripts/index-check.mjs`, `npm run check:docs`, and `tests/doc-constants.test.ts tests/agents-md-numbers.test.ts tests/rule-gate.test.ts` | index exit 0, `docs index OK: 87 entry(ies) resolve, 16 audit/profit doc(s) listed`; docs exit 0, 70 documents; tests exit 0, 31 pass, 0 fail | 10:48 |

## Limits

- No live RPC read, transaction, database write or deploy was done by this
  audit. Claims that depend on live chain state or external hosts are marked
  UNPROVEN and left as they are.
- Only the four named commits and the documents they add or change were
  audited. Later commits (m175, m179, m180) are mentioned only where they affect
  a claim, such as the watch output block, the TEST-RED-PROOFS header count or
  the current INDEX doc count.
- The arithmetic checks use the numbers the reports print. They prove internal
  consistency, not that the printed chain inputs are true.
