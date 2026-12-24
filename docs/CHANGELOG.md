# Changelog

Dated entries for the contract, the keeper and its documentation. One rule: every
entry names its evidence — a commit, a block, a transaction — so a reader can
check the date instead of trusting it. Log lines and attempt records report UTC and the same moment in America/Los_Angeles.

The newest entry also records `spec-version` and `spec-sha256` for
`spec/keeper.spec.json`. `npm run check:spec` fails when the spec changes and the
newest entry does not carry the new values, so a spec edit cannot land silently.

## 2026-12-23 - Aave liquidation target indicators research (m330, spec version 38)

spec-version: 38
spec-sha256: 787ad72accfbc7b9e96411672221adb92e67ab3de678f684b79554a41f798b82

- **What changed.** Added [docs/research/indicators-2026-12-23.md](research/indicators-2026-12-23.md), 19 CITED rows (C31-C49) and the INDEX row; removed the stray `EOF` and `echo done` lines from `docs/CITED.md`. The report ranks 11 indicators plus a scoring model, covers the 12 requested areas, gives every number a source and PT read time (live reads pinned at block 26,697,065, 2026-12-23 17:50:49-18:19:50 PST), and marks failed reads FAILED with the fix. Key results: 69 reserves; 97 watchlist accounts with 20 below HF 1.02 (not 21, and 97 not 95); swap depth is the top indicator because nominal 50% close bonuses are unreachable against pool depth; the near-line 20 earn a 1.00% eMode bonus (0.90% net), not 5%; of 64 Aave oracle sources 6 are OK, 52 FAILED (rate adapters; fix: read the adapter rate) and 6 UNKNOWN (4 resolved by the directory, USDtb/USAT ONE USD remain UNKNOWN); 7,066 governance blocks held 20 logs, all borrow-cap cuts, with no LT, bonus, fee, freeze or pause change. No money path, key, contract or deploy gate changed.
- **Guard and proof.** Red then green with exit codes in scratch copy `/tmp/m330-red2` (rebased tree): removed the new doc -> `node scripts/docs-check.mjs` exit 1 at 2026-12-23 19:00:13 PST (`docs/CHANGELOG.md:16: link target "research/indicators-2026-12-23.md" does not exist` and `docs/INDEX.md:52: link target "research/indicators-2026-12-23.md" does not exist`), restored -> exit 0; then patched the scratch `docs-check.mjs` to include the research doc -> exit 0 (113 documents), added a trailing space and a dead link to the scratch doc -> exit 1 at 19:00:14 PST (`docs/research/indicators-2026-12-23.md:609: trailing whitespace`, `:624: link target "../CITED-missing.md" does not exist`), restored -> exit 0 at 19:00:14 PST. No repo guard code changed; the patch exists only in `/tmp/m330-red2`.
- **Checks and limits.** Rebased onto origin `9e7dc33` (m333) after the first push was rejected; all checks below were re-run on the rebased tree. A pre-rebase run at 18:43-18:45 PST on `57087ba` had 2,577 tests in 230 files. `npm run lint` exit 0 at 18:53:06 PST; `npm test` exit 0: 2,582 tests, 2,582 pass, 0 fail, 0 skipped, 316 suites, 149.4 s, 18:53:10-18:55:40 PST; `npm run verify` exit 0 at 18:55:45-18:59:56 PST (4m11s); `npm run check:stats` exit 0 (5 rules, 0 failed; unit 2,582 tests in 231 files; provenance 31,765 addresses in 153 files); `npm run check:docs` exit 0 (112 documents); `npm run check:cited` exit 0 (16 claims, 49 entries); `npm run check:index` exit 0 (233 entries); `npm run check:spec` exit 0 at 18:53:07 PST. Limits: 7 watchlist accounts with debt and HF 1.11-1.95 were not held-read; 52 adapter freshness checks FAILED; per-account last activity, 30-day peg/basis volatility and `0xca686974…` crossing history are NOT MEASURED; no transaction was simulated. Chenzo decisions are listed in the report (0.05% weETH/WETH allowlist, depth-capped sizing, same-block bundle arming, long-tail probing, oracle gaps, owner floors untouched). No owner sends made.
## 2026-12-23 - audit review and money plan with sourced blocker guard (m333, spec version 38)

spec-version: 38
spec-sha256: 787ad72accfbc7b9e96411672221adb92e67ab3de678f684b79554a41f798b82

- **What changed.** Added `docs/plan/money-plan-2026-12-23.md` on top of rebased `57087ba` (m331, after `cc32a96` m336, after `a63d50b`): every open finding from `docs/AUDIT-RESOLUTION.md` (17 rows), `docs/audit/m326-findings.md` (6 open), `docs/audit/UNGUARDED-FAULTS-2026-12-22.md`, `docs/audit/m325-file-by-file-reference-route-audit-2026-12-23.md`, `docs/audit/process-order-2026-12-23.md` (6 open, 3 readiness failure branches fixed), `docs/audit/m311-cbbtc-weth-1pct-zero-liquidity-2026-12-23.md`, the contract verify plan and the 26 open queue rows, each with status, owner, source and PT read time; a fresh read-only live state at block 26,696,685 read 2026-12-23 16:34:22–16:34:25 PST; the four-step `$0` shortest path to first real liquidation profit with exact blockers (signer key, gas money on the operator, roles, readiness `FAIL 35/40`); a machine-checked blocker register B1–B16; and nine ranked capabilities with cost, expected payout, proof and owner, using all 12 `docs/canon/` files. Added `scripts/money-plan-check.mjs` (`npm run check:money-plan`, last step of `npm run verify`), `tests/money-plan.test.ts`, the RUNBOOK entry, `docs/TEST-RED-PROOFS.md` row and other synced docs. No money path, key, contract or deploy gate changed.
- **Guard and proof.** Red then green with exit codes: replaced B1 source `docs/audit/open-queue-2026-12-23.md` with the missing path `docs/audit/missing-source-2026-12-23.md`; `node scripts/money-plan-check.mjs` exit 1 at 2026-12-23 17:21:03 PST with `money-plan-check: FAIL (1 problem(s))` and `B1: source path does not exist: docs/audit/missing-source-2026-12-23.md`; restored byte-identical (`cmp` 0); same command exit 0 at 17:21:03 PST with `money-plan-check: PASS (16 blockers, sources resolve, PT read times present)`. `tests/money-plan.test.ts` has 4 tests (green plan, missing source path, missing PT read time, no source). Row in `docs/TEST-RED-PROOFS.md` (273 guard proofs).
- **Checks and limits.** `npm run lint` exit 0 at 2026-12-23 17:37:32–17:38:06 PST; `npm test` exit 0 (2,582 tests, 2,582 pass, 0 fail in 231 files, 17:38:09–17:40:29 PST); `npm run verify` exit 0; `npm run check:stats` exit 0 (5 rules, 0 failed; unit 2582==2582 declared, 231==231 files); `npm run check:docs` exit 0 (112 documents). `data/stats.json` and `criticality.json` declare 2,582 unit tests in 231 files. Every figure has a source and PT read time, and figures without a recorded clock time in their own source are sourced from `docs/research/chain-integrations-2026-12-23.md` read at 2026-12-23 01:23–01:27 PST. FAILED canon reads (A03, C07, C07B, U02, U04, O06, O07, X01–X06) are named as FAILED and used for no figure. The plan is read-only: no key read or printed, no transaction signed or sent, no money moved, no contract or deploy gate touched.

## 2026-12-23 - whole-repo process order audit and four-chain order gate (m336, spec version 38)

spec-version: 38
spec-sha256: 787ad72accfbc7b9e96411672221adb92e67ab3de678f684b79554a41f798b82

- **What changed.** Added `scripts/process-order-check.mjs` (`npm run check:process-order`, last step of `npm run verify`), `tests/process-order.test.ts` and `docs/audit/process-order-2026-12-23.md`. Audited the real run order of the deploy path, the 40 readiness checks and the 100/100 ladder, npm scripts and CI, keeper startup, SQL files, module imports and all four chains (Ethereum mainnet, Base, Arbitrum One, Solana) end to end. Fixed three readiness failure branches that dropped or renamed rows: `scripts/preflight.ts` now prints all three artifact rows, six policy rows and the four approved-limit row names through `artifactReadFailureRows`, `policyLoadFailureRows` and `policyCapsFailureRows` (`src/readiness.ts`), so every failure path keeps the 40 check names. No contract, key, money-path or deploy-gate file changed.
- **Guard and proof.** Red then green with exit codes: in scratch copies, swapped `compile:contract` and `check:contracts` in `package.json` -> `node scripts/process-order-check.mjs --root <scratch>` exit 1 at 2026-12-23 16:55:25 PST (`FAILED: package.json: verify runs "npm run check:contracts" before "npm run compile:contract" that it depends on`); moved the deploy gate after the dry-run deploy in `deploy.yml` -> exit 1 at 16:55:34 PST (`dry-run deploy (signs nothing)` line 84 scheduled before `five-agent deploy gate` line 97); replaced the `artifactReadFailureRows` loop in `scripts/preflight.ts` -> exit 1 at 16:55:34 PST; restored tree -> exit 0 at 16:55:35 PST (`process order OK: ... 227 TypeScript modules, 0 import cycles`). `tests/process-order.test.ts`: 5 pass, 0 fail.
- **Checks and limits.** `npm test` exit 0 during `npm run verify` (2,567 tests, 2,567 pass, 0 fail, 0 skipped, 149 s); `npm run verify` exit 0 at 2026-12-24 01:04:41Z to 2026-12-23 17:09:07 PST; `npm run check:stats` exit 0 (5 rules, 0 failed; unit 2,567 tests in 229 files); `npm run check:docs` exit 0 (112 documents); `npm run lint` exit 0; `npm run check:loops` exit 0; `npm run integrity` exit 0. OPEN: no queue target of 110 exists in the repo; Arbitrum RPC and log fallback and no keeper contract; universal deploy `MIN_PROFIT_BPS = 1n` and no deploy gate call; `scripts/universal-owner-setup.mjs` passes the owner key on the `cast` command line; Base-only Aave pool constant in `src/loan-source.ts`; standalone `npm run deploy:contract` expects a built artifact. All details in `docs/audit/process-order-2026-12-23.md`.

## 2026-12-23 - money-route documentation canon and coverage check (m332, spec version 38)

spec-version: 38
spec-sha256: 787ad72accfbc7b9e96411672221adb92e67ab3de678f684b79554a41f798b82

- **What changed.** Added `docs/canon/`: 12 protocol/API files and a consolidated register for 87 URLs fetched 2026-12-23 15:35:56-15:36:28 PST (74 OK, 13 FAILED with reasons), covering Aave V3, Chainlink feeds and heartbeats, Uniswap V2/V3/V4, 1inch, 18 flash lender families, Etherscan V2, dRPC, Alchemy, OpenRouter, CoinMarketCap, CryptoCompare/CoinDesk and Supabase. Each page records URL, PT read time, SHA-256 and claims; failed pages are marked FAILED, never empty. Added `scripts/canon-check.mjs` (`npm run check:canon`, wired into `npm run verify`), `tests/canon.test.ts` and `docs/canon/policies.md` mapping every `policy.json` key and covered code value to a canon claim. Linked from README, INDEX and RUNBOOK; criticality ledger entries added. No money path, key, contract or deploy gate changed.
- **Guard and proof.** Red then green with exit codes: in scratch copy `/tmp/m332-canon-red`, removed the `maxFlashFeeBps` policy row -> `node scripts/canon-check.mjs --root /tmp/m332-canon-red` exit 1 with `policy key "maxFlashFeeBps" has no canon entry (missing from docs/canon/policies.md)`, restored byte-identical (`cmp` 0) -> exit 0; changed `CLOSE_FACTOR_HF_THRESHOLD` 0.95 to 0.90 -> exit 1 with `code value "src/liquidation-math.ts#CLOSE_FACTOR_HF_THRESHOLD" = 0.90 has no canon entry (policies.md maps 0.95)`, restored byte-identical -> exit 0. Row in `docs/TEST-RED-PROOFS.md` (271 guard proofs). `tests/canon.test.ts` has 3 tests (green, policy-row red, code-value red).
- **Checks and limits.** `npm run lint` exit 0 (16:11:17-16:11:52 PST); `npm test` exit 0 at 2026-12-23 16:08:17-16:11:07 PST (169 s; 2,558 tests, 314 suites, 2,558 pass, 0 fail, 0 cancelled, 0 skipped, 0 todo); `npm run verify` exit 0 (16:12:13-16:19:16 PST); `npm run check:stats` exit 0 (5 rules, 0 failed; unit 2558==2558 declared, 228==228 files); `npm run check:docs` exit 0 (112 documents); `npm run check:canon` exit 0 (87 pages: 74 OK, 13 failed; 168 claims; 24 policy keys, 27 code values). `data/stats.json` and `criticality.json` declare 2,558 unit tests in 228 files. Read-only ingestion: no key read, no transaction signed or sent, no money moved, no contract or deploy gate touched. Chainlink C07/C07B returned 429; CryptoCompare/CoinDesk plain fetches failed (empty shells/401) with rendered read_url substitutes noted; A03 redirected to V4 and is FAILED as V3 evidence.

## 2026-12-23 - persist the full Aave history borrower list with digest check (spec version 38)

spec-version: 38
spec-sha256: 787ad72accfbc7b9e96411672221adb92e67ab3de678f684b79554a41f798b82

- **What changed.** The full 91,750-address Aave V3 Ethereum mainnet Borrow borrower list from the 2026-12-23 full-history scan is now committed at `data/discovery/aave-history-borrowers-2026-12-23.txt.gz` (2,037,824 bytes gzip; 3.8 MB uncompressed; uncompressed file SHA-256 `8f883fc2ecd138a6fca0fae5df951c0d615370d8bd3e1361c6f1fe140182f8a7`), outside the gitignored `state/` folder. `scripts/aave-history-scan.ts` writes the borrower list gzip-compressed when the path ends `.gz` and now defaults to this committed path; the manifest records `borrowerListFile` there. A clean clone can use it with `gzip -dc data/discovery/aave-history-borrowers-2026-12-23.txt.gz`. Read-only: no key read, no money moved, no contract or deploy gate touched.
- **Guard and proof.** `tests/aave-history-scan.test.ts` decompresses the committed list and asserts 91,750 sorted unique lowercase addresses and canonical digest `0x2303e8c056ff0e9abcac345f945bb98bad922f126a26cb8ca72374ed350ab388` equal to the manifest `borrowerSetSha256`. Red then green with exit codes: changed the last address final hex digit in the decompressed list and recompressed it; focused test exit 1 with `AssertionError [ERR_ASSERTION]: persisted borrower list digest must equal the manifest borrowerSetSha256`, restored byte-identical (gz SHA-256 `a7afc684…ae77`), exit 0. Row in `docs/TEST-RED-PROOFS.md` (270 guard proofs); audit page: `docs/audit/aave-history-scan-2026-12-23.md`.
- **Checks and limits.** `npm run lint` exit 0; `npm test` exit 0 at 2026-12-23 14:19:34-14:21:43 PST (2,544 tests, 310 suites, 2,544 pass, 0 fail, 0 cancelled, 0 skipped, 0 todo); `npm run verify` and `npm run check:stats` results in the handoff entry for this commit. `data/stats.json` and `criticality.json` declare 2,544 unit tests in 224 files; criticality, layout, integrity, INDEX and proof-count docs synced.

## 2026-12-23 - resumable full-history mainnet Aave Borrow scan (m322, spec version 38)

spec-version: 38
spec-sha256: 787ad72accfbc7b9e96411672221adb92e67ab3de678f684b79554a41f798b82

- **What changed.** No m296 scan spec exists in `docs/`, git history, OPEN-WORK or Supabase; this records the documented read-only full-history Aave V3 Pool Borrow-log scan on Ethereum mainnet (chain 1, Pool `0x87870Bca3F3fD6335C3F4ce8392D69350B4fA4E2`) and finishes it to a pinned head. New `src/aave-history-scan.ts` (pure plan, log validation and borrower extraction, digests, host order, checkpoint validation, resume and chunk scan), `scripts/aave-history-scan.ts` (Etherscan V2 and Tenderly readers, pinned head, atomic checkpoint, borrower journal, manifest) and `tests/aave-history-scan.test.ts` (7 tests); `npm run history:scan` added to `package.json` and `docs/RUNBOOK.md`. Every one of the 209 chunks records its block range, host, UTC and Pacific read time, log count, borrower count and borrower digest in `data/discovery/aave-history-scan-2026-12-23.json`.
- **Scan result.** Blocks `16291127` to `26695631` (10,404,505 blocks, 100.0000%, 0 gaps) in 209 chunks of 50,000 blocks (last chunk 4,505 blocks), pinned head block `26695631` hash `0xf3a2be24633b474174b2cd88e00dd9563bb7963084b9bff2bb02f144172b75d1` at 2026-12-23 13:01:23 PST. Chunks read 13:01:33 to 13:17:38 PST; completion verified 13:18:35 PST. Result: **955,442 Borrow logs**, **91,750 unique onBehalfOf borrowers** (sorted set SHA-256 `0x2303e8c056ff0e9abcac345f945bb98bad922f126a26cb8ca72374ed350ab388`), compared with 943,290 logs and 91,154 borrowers at the 2026-12-20 head 26,674,736 (+12,152 logs, +596 borrowers over the 20,895 added blocks). Hosts: `etherscan-v2` 97 chunks, `tenderly-rpc` 112 chunks. Eight chunks (132, 134, 136, 138, 142, 144, 162, 164) were reported **FAILED** loudly on Etherscan with the page-11 result-window error (blocks with more than 10,000 logs) and retried at once on Tenderly, which answered 10,252 to 16,148 logs each; 8 failed host attempts, 8 retried chunks, **0 failed chunks**, and no failed chunk recorded as zero. Resume was exercised live (chunk 0, then chunk 1 only, then the full run from 2/209); a post-completion rerun exited 0 in 1.3 s with 209/209 done, 0 FAILED, 0 pending and fetched no chunk. Full borrower list stays in gitignored `state/aave-history-scan/borrowers.txt`.
- **Guards and proofs.** A failed chunk must have null host, logCount, borrowerCount and borrowerDigest, with at least two hosts attempted; validation refuses a FAILED chunk with zero or any number. Checkpoint validation refuses a skipped planned index, a repeated index or range and a retry on the same host; resume returns only unfinished chunks. Red then green with exit codes: failed-zero (red exit 1 `0 !== null` at `tests/aave-history-scan.test.ts:122`, green exit 0), resume skip (red exit 1 `checkpoint skips planned chunk index 0 before chunk index 2`, green exit 0) and resume repeat (red exit 1 actual `[0,1,2,3,4]` vs expected `[2,3,4]`, green exit 0), each restored sha256-identical (`e5352cba…ccec`). Rows in `docs/TEST-RED-PROOFS.md` (269 guard proofs). Audit page: `docs/audit/aave-history-scan-2026-12-23.md`.
- **Checks and limits.** `npm run lint` exit 0; `npm test` exit 0 at 2026-12-23 13:44:06-13:46:46 PST (2,544 tests, 310 suites, 2,544 pass, 0 fail, 0 cancelled, 0 skipped, 0 todo; 159.7 s); `npm run verify` and `npm run check:stats` results in the handoff entry for this commit. `data/stats.json` (14 figures) and `criticality.json` declare 2,544 unit tests in 224 files; criticality, layout, integrity, INDEX and the m308 audit status table synced. Read-only: no signer key read, no transaction signed or sent, no money moved, no contract or deploy gate touched.

## 2026-12-23 - doc and test sweep after the floor removal (m328, spec version 38)

spec-version: 38
spec-sha256: 787ad72accfbc7b9e96411672221adb92e67ab3de678f684b79554a41f798b82

- **What changed.** Removed remaining mentions of a local profit floor above zero from docs, comments and tests; kept the on-chain `minProfitBps` owner setting separate. Added `tests/m328-doc-sweep.test.ts` guard. Updated `spec/keeper.spec.json` `minProfitOverGasUsd` to 0.


## 2026-12-23 - file-by-file reference and route audit across four chains (m325, spec version 38)

spec-version: 38
spec-sha256: 2e5ae880b0f2b6357763f28a7016a21f1604797f79df9a8d75cd423ef5686f8e

- **What changed.** Read-only audit of every source file, TypeScript definition, relative import, route and chain reference. Deleted stale `instruments/next-env.d.ts` (broken `.next/dev/types` imports, no references). Corrected six stale line citations in `config/chains/arbitrum.json` and two stale references in `docs/ERROR-LADDERS.md` (plus one in this changelog). Registered the existing `GET /errors` handler in `relayFetch` in `deploy/relay/keeper-webhook.js`, added `deploy/relay/keeper-webhook.d.ts`, and updated `docs/API-CLIENTS.md`. No duplicate source files were found; none was renamed or merged.
- **New guard and proof.** `tests/m325-reference-route-audit.test.ts` (7 tests) scans relative imports, duplicate content, cited files and lines, chain config consistency, the relay dispatcher, documented route dispatch and the live dashboard server routes. Three breaks were restored byte-identical: missing import (`scripts/chains-config-check.ts`, red exit 1 at 2026-12-23 11:08:05 PST, green exit 0 at 11:08:09 PST), duplicate file (`src/abi.ts` copied to `tests/m325-duplicate-copy.tmp.ts`, red exit 1 at 11:08:13 PST, green exit 0 at 11:08:17 PST), and a missing `/errors` route branch (red exit 1 at 11:08:20 PST, green exit 0 at 11:08:24 PST). Rows in `docs/TEST-RED-PROOFS.md` (266 guard proofs).
- **Chains.** Live read at 2026-12-23T19:06:53Z: Ethereum chain 1 block 26,695,063 code 7,678 bytes at `0xeD36Fb8eb38804bf3E9685aeEc9190E36BDeC0Fa` -> PASSED for this audit; Base chain 8453 block 74,312,189 code 7,678 bytes at `0xb157626af1AFC4438222895540Fad665D97C807d` -> FAILED (old v4 contract is history, not live; no universal deploy and no Base send); Arbitrum chain 42161 block 536,061,931 code 13,436 bytes at `0x31837899Aa8e17a5EF802A17e86149216545D076` -> FAILED (keeper entry is zero placeholder, old 4-argument executor, no universal deploy); Solana `getHealth` ok and genesis hash matches -> FAILED (read-only quote/scan only, no program or execution path). Audit page: `docs/audit/m325-file-by-file-reference-route-audit-2026-12-23.md`.
- **Checks and limits.** `npm test` exit 0 at 2026-12-23 11:14:42-11:17:08 PST (2,530 tests, 2,530 pass, 0 fail, 0 cancelled, 0 skipped); `npm run verify` exit 0 at 11:17:20-11:21:44 PST; `npm run lint` exit 0; `npm run check:stats` exit 0 (5 rules, 0 failed). Read-only: no key read or printed, no money moved, no contract or deploy gate changed. `data/stats.json` and `criticality.json` declare 2,530 unit tests in 221 files.

## 2026-12-23 - one-line Chenzo command syntax guard (m320, spec version 38)

spec-version: 38
spec-sha256: 2e5ae880b0f2b6357763f28a7016a21f1604797f79df9a8d75cd423ef5686f8e

- **What changed.** New `tests/chenzo-one-line-commands.test.ts` guards the 7 single-line commands in `docs/audit/open-queue-chenzo-lines-2026-12-23.md`. It extracts the 7 lines into temporary files, runs `bash -n` on each, and fails when a line has a syntax error, a trailing backslash continuation or a heredoc `<<` marker. `scripts/loops-check.ts` names the test as a documentation-survey exemption. The documented commands were never run.
- **Tests and proof.** Three breaks on Line L2, each restored byte-identical: `find` to `for` (syntax error), a trailing backslash, and ` <<EOF`; `node --import tsx --test tests/chenzo-one-line-commands.test.ts` gave exit 1 for each at 2026-12-23 10:18:24 PST and exit 0 at 10:18:25 PST after restore (2 pass, 0 fail; logs `/tmp/m320/red-*.log`, `/tmp/m320/green.log`). Row in `docs/TEST-RED-PROOFS.md` (263 guard proofs).
- **Checks.** `npm test` exit 0 at 2026-12-23 10:29:28-10:32:42 PST (2,523 tests, 2,523 pass, 0 fail, 0 cancelled, 0 skipped); `npm run lint`, `npm run verify` and `npm run check:stats` results in the handoff entry. `data/stats.json` and `criticality.json` declare 2,523 unit tests in 220 files; criticality, integrity, layout and INDEX synced. No key was read or printed, no money moved and no documented line was run.

## 2026-12-23 - remove the profit floor above zero and keep frozen collateral out (m321, spec version 38)

spec-version: 38
spec-sha256: 2e5ae880b0f2b6357763f28a7016a21f1604797f79df9a8d75cd423ef5686f8e

- **What changed.** Chenzo's rule: "he does not want a profit floor, and he wants the bonus as high as possible". The engine's extra profit floor above the zero line is removed for good. `src/profit-floor.ts` `profitFloorVerdict` now passes only when net after gas and swap cost is above zero, with `floorUsd = 0`; `DEFAULT_MIN_PROFIT_OVER_GAS_USD = 0`, `requiredNetProfitUsd` returns 0 and `gasBudgetUsd` gives the fee bid half the net. `policy.json` sets `minProfitOverGasUsd` to 0 and `src/policy.ts` `loadPolicy` refuses any value other than 0 (env override only 0 or unset). `src/prepared.ts` `minProfitUnits` requires the policy margin to be 0 and returns 0n; `src/first-send-rehearsal.ts` refuses a margin other than 0 with `FLOOR_POLICY_REFUSED`; `src/roll.ts` fee ledger uses `floorUsd = 0n`, `profitable = netUsd > 0n`; `src/keeper.ts` fallback refuses `netUsd8 <= 0n`; `src/attempts.ts` `mainnetCurrentFloorGate` defaults to margin 0. Every cap, gas check, allowance check and safety gate stays; an attempt with net at or below zero is still refused as failed. Reason: the zero line is the only threshold; any floor above it drops valid attempts. The superseded m122 rule (Chenzo, 2026-12-17 22:29 PT) stays in history as an operator assumption with no source URL. Frozen collateral stays out: `src/market.ts` `collateralSides` ranks only `isActive && !isFrozen` reserves, because frozen collateral cannot be seized reliably.
- **Tests and proof.** `tests/profit-floor.test.ts` proves the zero line and that a positive margin argument cannot bring a floor above zero back; `tests/policy.test.ts` proves `policy.json` must be 0 and a positive margin cannot return; `tests/market.test.ts` adds `does not rank a frozen collateral reserve, even with the highest bonus (m321)`. Red exit 1 at 2026-12-23 09:54:30 PST (`AssertionError [ERR_ASSERTION]: net above zero must clear even when a positive margin is passed`) and 09:54:31 PST (`AssertionError [ERR_ASSERTION]: a frozen reserve must not be ranked even with a higher bonus`); green exit 0 each at 09:54:32 PST. Rows in `docs/TEST-RED-PROOFS.md` (262 guard proofs).
- **Checks.** `npm run lint` exit 0; `npm test` exit 0 at 2026-12-23 09:59:03-10:01:35 PST (2,521 tests, 2,521 pass, 0 fail, 0 cancelled, 0 skipped); `npm run verify` exit 0; `npm run check:stats` exit 0. `data/stats.json`, `criticality.json`, proof register, policy register, rule-tests, NAMES, INDEX and integrity maps synced. No key, contract, deploy gate, contract floor target or money send touched.

## 2026-12-23 - Base best swap path re-measured at a fresh block (m316, spec version 38)

spec-version: 38
spec-sha256: 2e5ae880b0f2b6357763f28a7016a21f1604797f79df9a8d75cd423ef5686f8e

- **What changed.** Re-measured the two Base swap paths at a fresh read-only block: cbBTC → WETH, 0.05% and cbETH → WETH, 0.01%. No code, test, money path, key, contract or deploy gate changed. Results are in `docs/research/chain-integrations-2026-12-23.md` section 5.3.
- **Read and hosts.** Fresh Base block 74,265,032 (hash `0x4089bfa1ab4fb6224fbf5a16858cf4a11ba059bb45dc49715bc950ec5a097329`, block time 2026-12-23 08:29:42 PST / 16:29:42 UTC). First host `mainnet.base.org` (the second host against the m313 read on `base-rpc.publicnode.com`) FAILED with HTTP 429 on the factory `getPool` read; it is reported FAILED, not zero. Retried once on the other host, `base-rpc.publicnode.com`, read 08:29:42 PST; same block confirmed on `base.drpc.org` at 08:30:11 PST with identical values. At the block: gas price 6,000,000 wei, Aave flash premium 5 bps, oracle WETH $1,500.98451262, cbBTC $46,801.15398458, cbETH $1,721.97931074.
- **New cost per $1,000 with gas 168,616.** cbBTC/WETH 0.05%: `liquidity()` 295,457,018,118,208,608 (earlier 543,152,805,878,339,797, −45.60%), TVL $22,948,827.84 (earlier $23,022,013.96), pool mid $46,791.7627 (−2.01 bps vs oracle), $1.0000 pool fees + $0.0083198107 price impact + $0.50 flash fee + $0.0015185400 gas = $1.5098383508 per $1,000 (earlier recorded as not below $1.50). cbETH/WETH 0.01%: `liquidity()` 36,813,565,243,681,899,040,633 (earlier 53,991,607,711,509,767,230,278, −31.82%), TVL $30,215.46 (earlier $50,717.66, −40.42%), pool mid $1,717.9689 (−23.29 bps vs oracle), $0.20 pool fees + $0.0380933781 price impact + $0.50 flash fee + $0.0015185400 gas = $0.7396119181 per $1,000 (earlier $0.8703, −$0.1307, −15.02%).
- **Checks and limits.** Read-only: no key read or printed, no transaction signed or sent, no money moved. `npm run check:stats`, `npm run lint`, `npm test` and `npm run verify` results are recorded in the handoff entry for this commit.

## 2026-12-23 - collateral bonus order and thin-pool impact guard (m299)

spec-version: 38
spec-sha256: 2e5ae880b0f2b6357763f28a7016a21f1604797f79df9a8d75cd423ef5686f8e

- **What changed.** Chenzo's rule: no profit floor, and the liquidation bonus must be as high as possible, upward of 10% where available. `src/market.ts` `assess` reads each reserve's live `liquidationBonus` from `getReserveConfigurationData` and prices every debt/collateral pair through swap cost, gas, the existing floor and every safety gate and cap. New `rankByBonus` picks the highest bonus that clears those costs (net as tie-break); `src/keeper.ts` `actOn` sorts viable targets with the same function. New `excessDepthImpactBps` in `src/sizing.ts` charges the trade share above `DEPTH_SHARE_BPS` (5,000) as price impact in `sizeTrade`, so a thin pool with a big bonus cannot win when its impact eats the bonus; a trade inside the safe share pays no extra impact and the cbETH 10,000 ticket in a 19,445 pool (51%) still clears its 7.50% bonus.
- **Tests and proof.** `tests/market.test.ts` adds three tests: `picks the higher-bonus collateral that clears costs over a lower-bonus one with a higher net`, `does not pick a thin pool with a big bonus when its price impact eats the bonus`, and `ranks targets by bonus first, and the keeper uses that order`. Red exit 1 each at 2026-12-23 08:34:30 PST with `AssertionError [ERR_ASSERTION]: the highest bonus that clears costs must win over a higher net`, `AssertionError [ERR_ASSERTION]: a thin pool whose price impact eats the bonus must not win`, and `AssertionError [ERR_ASSERTION]: market.ts must export rankByBonus`; green exit 0 each at 08:34:32 PST. Rows in `docs/TEST-RED-PROOFS.md` (260 guard proofs).
- **Live bonus reads (2026-12-23 08:33 PST).** Ethereum mainnet block 26,694,306 on `ethereum-rpc.publicnode.com` (69 reserves): active unfrozen bonuses USDe and sUSDe 8.50%, rETH and ENS 8.00%, AAVE, cbETH, cbBTC, PYUSD, USDS, osETH and tBTC 7.50%, LINK and weETH 7.00%, wstETH and FRAX 6.00%, WETH, WBTC, DAI and EURC 5.00%, USDC and USDT 4.50%; the 10.00% rows UNI, STG, KNC, FXS and eBTC are frozen. Base block 74,266,342 on `base-rpc.publicnode.com` (15 reserves): AAVE 10.00% active and unfrozen, LBTC 8.50%, cbETH and weETH 7.50%, wstETH and cbBTC 6.00%, WETH, USDC and EURC 5.00%.
- **Checks.** `npm test` exit 0 (2,521 pass, 0 fail, 0 cancelled, 0 skipped) at 08:39:21-08:41:32 PST; `npm run lint` exit 0; `npm run verify` exit 0; `npm run check:stats` exit 0. `data/stats.json` and `criticality.json` declare 2,521 unit tests in 219 files; criticality, NAMES, INDEX and integrity maps synced. No key, contract, deploy gate or money send touched.

## 2026-12-23 - relay /errors silent-failure and 5xx step-name guard (m297, spec version 38)

spec-version: 38
spec-sha256: 2e5ae880b0f2b6357763f28a7016a21f1604797f79df9a8d75cd423ef5686f8e

- **What changed.** `deploy/relay/errors-route.js` now names the failing table and step in every 502 text (`read error_log failed: ...`, `read cell_log failed: ...`, `read errors failed: ...`), answers 502 instead of 200 when a 2xx body is empty (`response is empty`) or its body read throws (`response body unreadable`), and keeps the route read-only (GET only, no Supabase write).
- **Tests.** `tests/errors-route.test.ts` adds two offline tests with dummy env strings and a fetch stub (no network, no Supabase call): `never answers 200 on a silent Supabase failure and sends no Supabase write` and `names the failing step in the text of every 5xx answer`. The file now has 10 tests.
- **Red then green proofs.** Red 1 on the pre-fix route: `node --import tsx --test tests/errors-route.test.ts` exit 1 at 2026-12-23 07:41:41 PST, tests 10, pass 8, fail 2, `AssertionError [ERR_ASSERTION]: 2xx with an empty body must not answer 200` (source `/tmp/m297-red-a.log`). Red 2 after dropping the step name from the 5xx text: exit 1 at 2026-12-23 07:42:17 PST, tests 10, pass 7, fail 3, `AssertionError [ERR_ASSERTION]: http 503 from Supabase 5xx text must name the failing step` (source `/tmp/m297-red-b.log`). Restored sha256-identical (`cmp` 0); green exit 0 at 2026-12-23 07:42:05 and 07:42:17 PST, tests 10, pass 10, fail 0. Rows added to `docs/TEST-RED-PROOFS.md` (256 guard proofs).
- **Checks.** `npm test` exit 0 at 2026-12-23 07:49:07-07:51:08 PST (2,518 tests, 2,518 pass, 0 fail, 0 cancelled, 0 skipped). `data/stats.json` and `criticality.json` declare 2,518 unit tests in 219 files; `docs/CRITICALITY.md`, `docs/ERROR-LADDERS.md`, `docs/INDEX.md` and `docs/RUNBOOK.md` are updated.
- **Not done.** No relay deploy was run. No money path, key, contract or Supabase row was touched.

## 2026-12-23 - stats gate counts both real and declared unit tests (m295, spec version 38)

spec-version: 38
spec-sha256: 2e5ae880b0f2b6357763f28a7016a21f1604797f79df9a8d75cd423ef5686f8e

- **What changed.** The task text named an older tree (declared 2,356; real run 2,436). The fetched head `571686b` had already moved to declared 2,515 tests in 219 files after m313 and m314. A real `npm test` on the rebased tree reported 2,515 pass and 0 fail at 06:37:38 PST, equal to `data/stats.json` and `criticality.json`. `scripts/check-stats.mjs` `checkTests` now names both numbers in every count mismatch: `tests: <suite> real count <n> is above/below declared <m> in data/stats.json`, with the file count written the same way, so the error says which number is the real count and which is the declared count. `tests/check-stats.test.ts` adds a guard test that fails when the message drops the real or declared count, and pins the existing real-repository drift guard; both were proven red then green.
- **Real run and numbers.** Added one guard test, then ran `npm test` for real: 2,516 tests, 2,516 pass, 0 fail, 0 cancelled, 0 skipped, exit 0, at 2026-12-23 06:45:42-06:47:50 PST (2026-12-23T14:45:42Z-14:47:50Z), duration 126,990 ms (source `/tmp/m295/npm-test-real.log`). `data/stats.json` now declares `tests.unit.declared` 2,516 and `files` 219; `criticality.json` declares `declares.unit_tests` 2,516 and `declares.unit_files` 219. No number was guessed; a stale source line in `docs/RUNBOOK.md` that still said 2,485 tests in 216 files was corrected to the same real run.
- **Proof (red then green, exit codes).** (1) Message guard: changed `real count` to `count` in `scripts/check-stats.mjs`; focused `--test-name-pattern='names both the real count'` exit 1 at 06:42:28 PST, tests 1, pass 0, fail 1 (`AssertionError: The input did not match /FAIL tests: unit real count 4 is above declared 3 in data/stats.json/`); restored sha256-identical (`cmp` 0), same test exit 0 at 06:42:29 PST, tests 1, pass 1, fail 0. (2) Real-repository drift guard: set `data/stats.json` `tests.unit.declared` to 2517; focused `--test-name-pattern='declare the real unit test count'` exit 1 at 06:42:29 PST, tests 1, pass 0, fail 1 (`data/stats.json tests.unit.declared must equal the real registered unit test count; update it from a real npm test run`, actual 2517, expected 2516); restored (`cmp` 0), same test exit 0 at 06:42:32 PST, tests 1, pass 1, fail 0. Both rows are in `docs/TEST-RED-PROOFS.md` (254 guard proofs).
- **Checks and limits.** Read-only: no money path, key, contract or deploy gate touched. `npm test` exit 0 with 2,516 pass, 0 fail, 0 cancelled, 0 skipped; `npm run check:stats` exit 0 on the final tree; `npm run lint` exit 0; `npm run verify` exit 0. The pre-existing uncommitted m312 deploy-gate work in this checkout was stashed before this task (`git stash`), not committed here.

## 2026-12-23 - open queue: Chenzo copy-paste lines, live proof and BLOCKED rows (m314, spec version 38)

spec-version: 38
spec-sha256: 2e5ae880b0f2b6357763f28a7016a21f1604797f79df9a8d75cd423ef5686f8e

- **What changed.** Re-read live Supabase `public.queue_rows` for project `cgahfflzotplqsanetbb` at 2026-12-23T14:13:27Z / 2026-12-23 06:13:27 PST: done 1360, next 1, queued 25, total 1386, **open 26**, the same 26 row ids as `docs/audit/open-queue-2026-12-23.md`. Every open row's pass text was tested against live state; none is met, so **0 rows were closed with proof** and no database row was written. The result is `docs/audit/open-queue-chenzo-lines-2026-12-23.md`: all 26 row ids and titles, what each needs, the exact line or the proof, and 8 BLOCKED rows with reasons.
- **Lines for Chenzo.** 7 distinct single-line copy-paste commands (2 PHONE Termux, 5 LAPTOP vdizzle terminal) covering 22 rows; the 4 final-loop rows take no line. Phone Line P1 cleans old signer lines in the three phone env files (mode-600 backup, count only) and runs the live finish, status, logs, `keeper:alive`, autostart and `pm2 describe aave-keeper-supervisor`; it writes `OPERATER_OF_KEEPER_PRIVATE_KEY` and `RELAY_KEEPER_TOKEN` at hidden prompts. Phone Line P2 adds `BASE_WS_RPC_URL`, `COINMARKETCAP_API_KEY` and `CRYPTOCOMPARE_API_KEY` to `~/.config/aave-keeper/secrets.env` at hidden prompts. Laptop Line L1 prints wallet names and public addresses from the user secret file without printing any key; L2 lists local git paths and origin remotes; L3 sets `FREEBUFF_COOKIE` or `FREEBUFF_SESSION_TOKEN` at hidden prompts and runs the buffy-workspace chat watcher; L4 sets `FLEET_SEND_URL`, `FLEET_SEND_TOKEN` or `FLEET_SEND_CMD` and runs the fleet watcher; L5 signs in to Azure with a device code and lists subscription and resources. No command contains a key or prints one; every block has no heredoc, no line continuation and no `!`.
- **Live proof.** Chain 1 at block 26693626 (hash `0x335cb6d6ef6de5108f7fda060a760fe27022ce1495e803a2b643f73bb3bbddf2`, block time 2026-12-23T14:16:59Z, read 2026-12-23T14:17:12Z) on `ethereum-rpc.publicnode.com`: operator `0x7e0E77002DDb8482707086F9e3d97c8F9cd1350f` balance 6881669985099840 wei (0.006881669985099840 ETH, at or above the 0.005 ETH finish target, so owner needs 0 wei), nonce 2, contract code 7,678 bytes; owner `0xbdf5cC5F73e81E5BE2d495f04BAc1A864372407a` balance 182879385719561 wei. `public.heartbeats`: 4 rows, 0 keeper rows, newest `chronos-engine@localhost-H8S8` at 2026-12-23T14:13:26.617+00 in mode BOOT, pass 0; `public.watchdog_state` H8S8 `down = false`; `executions`, `chain_trades`, `chain_fills` and `fee_ledger` 0 rows each; `terminal_heartbeats` 444 rows newest 2026-12-20T17:46:58.762+00; `completed_stages` max id 1542. `wss://base-rpc.publicnode.com` returned `eth_chainId` `0x2105` (Base 8453). GitHub read: 24 repos, no property repo; buffy-workspace `jobs/agent-fleet-state.json` is stale at 2026-12-17T04:47:28.890651Z; workspace has no `az`, `kubectl`, `gh`, `pm2`, `keeper` or `cast`, and no fleet, Freebuff, Azure or Supabase environment variables.
- **BLOCKED (8 rows).** `q24` and `q26` need the AAVE-07 Base keeper wallet address and funding amount, which exist nowhere in reachable records and are Chenzo's money. `q27` needs the local property repo path or the private repo name; the only housing candidate is the private archived `FHA-Housing-Simplified-`. `scan-1` needs a signed-in Freebuff credential and a buffy-workspace checkout. `idle-1` and `idle-2` need a chat-capable fleet sender and fresh fleet state. `g-skill-azure-diagnostics-used-a` and `g-skill-azure-kubernetes-used-a` need read-only Azure access and a resource ID or AKS cluster.
- **Checks and limits.** No queue row, completed_stages row or other database row was written; no key was read or printed; no money moved; no transaction was sent. Phone and laptop lines were not run on those devices; the signer cleanup and the wallet-address line were tested against temporary files with a throwaway test key, and the Base websocket was probed live. `npm run check:docs`, `npm run check:index`, `npm run check:spec`, `npm run check:layout`, `npm run check:commands`, `npm run check:criticality`, `npm run check:strict`, `npm run check:stats`, `npm run lint`, `npm test` (2,515 tests in 219 files) and `npm run verify` all exit 0 on the final tree.

## 2026-12-23 - audit after 475d445: carried swap path guarded before send, m311 measurement claim closed, and the Base path money read (m313, spec version 38)

spec-version: 38
spec-sha256: 2e5ae880b0f2b6357763f28a7016a21f1604797f79df9a8d75cd423ef5686f8e

- **What changed.** Audited commits 96b57d9, fe7f746, 50ded06, 58c9cfb and 93a71ba after 475d445 against the code, docs and live Base state. Found two real faults and fixed both. No money moved, no key was read or printed, no transaction was sent, no owner parameter changed, no deploy was run.
- **Fault 1: the pre-send zero-liquidity guard was skipped for a carried swap path.** `src/execute.ts` (`actFlash`) and the arming path in `src/keeper.ts` did `opp.swapPath?.bytes ?? (await swapPathFor(...))`. `src/market.ts` sets `opp.swapPath` on every priced opportunity, so the documented pre-send guard in `swapPathFor` never ran on the normal market route: a pool that drained after the path was chosen would be sent into without a fresh `liquidity()` read. **Fix:** new `sendSwapPathFor` in `src/flash.ts` reads every hop pool's `liquidity()` at a fresh block for a carried path too and refuses with the pool and block named; both call sites use it. `docs/ALLOW-PATHS-MAINNET.md` and `docs/audit/m311-cbbtc-weth-1pct-zero-liquidity-2026-12-23.md` now say the carried path is read live too.
- **Fault 2: the m311 measurement claim stayed open.** `measure-cbbtc-weth-1-pool-round-trip-at-a-fresh-` in `OPEN-WORK.json` stayed `open` with a live claim after fe7f746 recorded the FAILED measurement, 50ded06 blocked the pool and added the guard, and 93a71ba recorded `npm test` 2509 pass 0 fail and `npm run verify` exit 0. **Fix:** closed `done` with `closed`, a proof string and no claim.
- **Tests and red then green proofs.** `tests/execute.test.ts` adds one test that a carried swap path with a zero-liquidity pool is refused before simulation or send; `tests/zero-liquidity-guard.test.ts` adds two tests, one that the pre-send guard checks a carried path in both `src/execute.ts` and `src/keeper.ts`, and one that the m311 measurement item is closed `done` with proof and no claim. All three were proven red then green with exit 1 then 0 and are recorded in `docs/TEST-RED-PROOFS.md` (252 guard proofs on the merged tree; 248 before concurrent commit 0580762 added 4): red execute 05:25:18 PST, red keeper 05:25:27 PST, red m311 claim 05:25:28 PST; logs `/tmp/m313/red1.log` to `/tmp/m313/red3.log` and green logs; files restored sha256-identical (`cmp` 0).
- **Base money read (read-only).** At Base block 74,208,168 (hash `0xfa52a34b7827951a7278ed4a1caac2f28e8c201ae80dadccc2f638713b26920a`, block time 2026-12-23 05:20:09 PST) on `base-rpc.publicnode.com`, read 2026-12-23 05:20:09 PST, confirmed at the same block on `mainnet.base.org` at 05:22:40 PST. Live Base FlashLiquidator `0xb157626af1AFC4438222895540Fad665D97C807d` read `owner` 0xbdf5…407a, `operator` 0x7e0E…350f and `minProfitBps` 10; `allowedPath` is true for 16 of 17 `SWAP_PATHS` and false for weETH → WETH, 0.05%, whose pool reads `liquidity()` 0. Aave V3 Base flash premium is 5 bps; oracle WETH $1,519.25992792, wstETH $1,903.24946882, cbBTC $47,202.77396175. **Most liquidity:** cbBTC → WETH, 0.05%, pool `0x7AeA2E8A3843516afa07293a10Ac8E49906dabD1`, `liquidity()` 543,152,805,878,339,797; pool TVL $23,022,013.96 = 289.30745995 cbBTC × $47,202.77396175 ($13,656,114.64) + 6,164.777433058085084416 WETH × $1,519.25992792 ($9,365,899.32). **Smallest round-trip cost per $1,000:** wstETH → WETH, 0.01%, pool `0x20E068D76f9E90b90604500B84c7e19dCB923e7e`, `liquidity()` 53,991,607,711,509,767,230,278, TVL $50,717.66 (12.127489003514345241 wstETH = $23,081.64 plus 18.190449008667810283 WETH = $27,636.02). Round trip $1,000 = 0.658215214901 WETH, WETH → wstETH → WETH: output 0.658069237791940810 WETH = $999.77822277; pool cost $0.22177717 (two 1 bps pool fees $0.2000 + measured price impact $0.02177717); Aave flash fee 5 bps $0.50; gas 168,616 × 6,429,473 wei = 0.001084112019368 ETH = $0.00164705; total $0.72342422 per $1,000. The second host at the same block gave $0.72331420. The other 0.01% path cbETH → WETH quoted $0.8703 total after $0.1679 price impact; no other allowed path was below $1.50.
- **Checks.** `npm test` exit 0: 2,515 tests, 2,515 pass, 0 fail, 0 cancelled, 0 skipped on the merged tree (2,512 on the m313 tree before concurrent commit 0580762 added 3 close-approach tests). `npm run lint` exit 0. `npm run verify` exit 0. `data/stats.json` and `criticality.json` declare 2,515 unit tests in 219 files; criticality, integrity and layout maps resynced.

## 2026-12-23 - close-approach live ladder read and alert integrity guards (spec version 38)

spec-version: 38
spec-sha256: 2e5ae880b0f2b6357763f28a7016a21f1604797f79df9a8d75cd423ef5686f8e

- **What changed.** Read the close-approach ladder as built (1.01, 1.005, 1.002, 1.001, 1.0005, 1.0001, then every 0.00001 down to 1.0000 at 18 decimals; each alert carries health, debt, block and California time). Ran it against a fresh Ethereum mainnet read of the watchlist and added guards for a fresh alert-integrity fault class: duplicate alerts, incomplete payloads and failed chain reads.
- **Live read.** Watchlist `data/liquidation-scout/watchlist.json` (97 accounts; 95 before two accounts were added on 2026-12-20) read at block `26693234` (`0xfdd3a86839a576153b901587db841240f66e9494e639563ecb825db7eb9c3a39`) on `https://ethereum-rpc.publicnode.com` at 2026-12-23 04:57:27 PST (2026-12-23T12:57:27.397Z): 97 read, 0 failed, 85 with debt, 12 zero debt, 15 accounts fire on a fresh guard. Closest account `0xe83f596297dc4ebbd97e7e17843716103cddbdf6` (watched Aave borrower; not our address) health `1.000828872894627867` (raw `1000828872894627867`), debt `3372533.02887535` USD; steps at or above it `1.01`, `1.005`, `1.002`, `1.001`; next threshold `1.0005` (raw `1000500000000000000`), gap `0.000328872894627867`. Recorded in `docs/CLOSE-APPROACH.md` and `data/address-provenance.json` measurement `ethereum-close-approach-ladder-2026-12-23`.
- **Faults fixed.** (1) `CloseApproachGuard.observe` accepted block `0` and `readTimeMs` stamped a missing time with `Date.now()`; now the block must be at least `1` and a missing or invalid time throws before any step fires. (2) Delivery sent any payload it was given; `closeApproachPayloadFaults` now validates health (18 decimals against its raw word), debt (8 decimals against its raw word), positive block, exact threshold and matching PT and UTC times before the webhook is called, and `deliverCloseApproachAlerts` refuses a faulty payload with `code: invalid_payload`, `attempts: 0` and an error-level `close-approach webhook REFUSED` line. (3) `closeApproachReadingFromRead` now refuses a failed or incomplete read, and `src/keeper.ts` uses it and refuses a read block below `1` before either exact ladder runs.
- **Tests and red then green proofs.** `tests/close-approach.test.ts` adds three tests (11 in the file): a duplicate-alert guard with a deterministic 4,000-reading stress run, missing health/debt/block/time refusal in the guard and in delivery, and a failed-read refusal with keeper wiring. Four breaks each ran the focused test at exit 1 then exit 0 after a sha256-identical restore (`a6f0e04f...`): fired flag ignored (`1.01 fired twice without clearing the reset margin (step 0)`), delivery validation skipped (`a payload missing healthFactor must never reach the webhook 1 !== 0`), missing time defaulted (`Missing expected exception: the guard must refuse a reading with missing time`), failed read turned into a reading (`failed read with no health word must never become a reading`). Rows in `docs/TEST-RED-PROOFS.md` (249 rows in the tree after the zero-liquidity guard rows).
- **Checks.** `npm run lint` exit 0; `npm test` exit 0 (2,512 tests, 2,512 pass, 0 fail, 0 cancelled, 0 skipped); `npm run verify` exit 0. `data/stats.json` and `criticality.json` declare 2,512 unit tests in 219 files.
- **Not done.** No key was read or printed, nothing was signed or sent, and no database row was written. The live read proves the ladder calculation and payload on one block, not delivery to Chenzo's phone: `KEEPER_WEBHOOK_URL` and `KEEPER_WEBHOOK_TOKEN` are unset in this workspace and the keeper is not live.

## 2026-12-23 - audit of c4139d0, aa441c1 and 475d445: deploy gate live-row guards and m310 claim closure (spec version 38)

spec-version: 38
spec-sha256: 2e5ae880b0f2b6357763f28a7016a21f1604797f79df9a8d75cd423ef5686f8e

- **What changed.** Audited commit c4139d0 (the m307/m309 pin guard), aa441c1 (its OPEN-WORK claim) and 475d445 (the deploy gate fail-closed work) against the code, docs and real state. Found four real faults. Fault 1: 475d445 added `stageMismatch` to compare the JSON row with the live `public.completed_stages` row, but no test exercised it, so deleting the comparison left every test green. Fault 2: every failed live Supabase read in `scripts/deploy-gate.ts` (missing URL or key, HTTP refusal, invalid JSON, non-array JSON, non-object row, network failure) exited non-zero without the exact next step, while `docs/POLICY.md`, `docs/RUNBOOK.md`, `docs/MAINNET-DEPLOY.md` and `docs/CRITICALITY.md` say a failed read exits with the exact next step. Fault 3: `.github/workflows/deploy.yml` passed `secrets.SUPABASE_URL` and `secrets.SUPABASE_SERVICE_KEY` to the gate step but not to the `Deploy` step, which runs `npm run deploy:contract -- --confirm` and spawns `npm run deploy:gate`; in CI that inner gate could not read the live row, so every deploy was refused. Fault 4: the m310 item claimed by aa441c1 stayed `state: open` with a live claim and no proof after c4139d0's handoff said m310 is complete. The guard test `tests/audit-m307-m309.test.ts` itself had no fault: its thresholds, raw words and three table comments match `src/close-approach.ts`, `docs/CLOSE-APPROACH.md`, `docs/audit/m309-table-writer-comments-2026-12-23.md` and the recorded live Supabase comments.
- **Fix.** `scripts/deploy-gate.ts` now prints `STAGE_READ_NEXT_STEP` (`check SUPABASE_URL and the Supabase key in the environment, ~/.config/aave-keeper/secrets.env or .env, then rerun npm run deploy:gate.`) on every failed live read. `.github/workflows/deploy.yml` passes `DEPLOY_GATE_STAGE_JSON`, `SUPABASE_URL` and `SUPABASE_SERVICE_KEY` to the `Deploy` step. `OPEN-WORK.json` closes `m310-audit-m307-close-approach-and-m309-table-co` as `done` with `closed`, a proof string and no claim. No money path, key, deploy, contract, threshold or live Supabase write changed.
- **Tests and red then green proofs.** `tests/deploy-gate.test.ts` adds three CLI tests: a live row that differs from the JSON row in evidence, `completed_at` or id must be refused; a failed live read (missing Supabase env, HTTP 503, invalid JSON) must exit non-zero with `then rerun npm run deploy:gate`; and every workflow step that runs the gate must carry the three env lines. `tests/audit-m307-m309.test.ts` adds one test that the m310 item is closed with proof. All four were proven red then green with exit 1 then 0 and are recorded in `docs/TEST-RED-PROOFS.md` (243 guard proofs) and `docs/INDEX.md`: logs `/tmp/m312-red-mismatch.log`, `/tmp/m312-green-mismatch.log`, `/tmp/m312-red-nextstep.log`, `/tmp/m312-green-nextstep.log`, `/tmp/m312-red-workflow.log`, `/tmp/m312-green-workflow.log`, `/tmp/m312-red-claim.log`, `/tmp/m312-green-claim.log`. Red on the pre-fix tree: `a live row with different evidence must fail the gate`, expected `/then rerun npm run deploy:gate/`, `the workflow step "Deploy" runs the gate and must pass SUPABASE_URL`, `the m310 claim must be closed done after c4139d0`.
- **Checks.** `npm test` exit 0: 2,503 tests, 2,503 pass, 0 fail, 0 cancelled, 0 skipped. `npm run lint` exit 0. `npm run verify` exit 0. `data/stats.json` and `criticality.json` declare 2,503 unit tests in 218 files; criticality, integrity and layout maps resynced.
- **Not done.** No live Supabase write, no chain read or send, no key read or printed, no deploy. The four refusals were proven against the repository mock Supabase harness; no live Supabase gate run was made in this audit.

## 2026-12-23 - open queue re-classified from live state and two heartbeat rows closed (spec version 38)

spec-version: 38
spec-sha256: 2e5ae880b0f2b6357763f28a7016a21f1604797f79df9a8d75cd423ef5686f8e

- **What changed.** Read live `public.queue_rows` in Supabase project `cgahfflzotplqsanetbb` at 2026-12-23 11:25 UTC (03:25 PST): 28 open rows (1 `next`, 27 `queued`), matching the 02:05:57 PST record. Re-checked every open row from the repo, the live database or a chain read. Closed two queued rows that were already done and provable: `q07-engine-heartbeat` and `t07` moved to `done` at revisions 7 and 5 with `updated_by = freebuff` after `public.heartbeats` showed the newest real engine row `chronos-engine@localhost-H8S8` at `2026-12-23 11:25:00.555+00` (mode `BOOT`, version 2.15.0, pid 12225, pass 0, age 49.2 s, under the 900 s stale gate) and `public.watchdog_state` showed `chronos-engine@localhost-H8S8` `down = false` since `2026-12-23 09:40:00.091194+00`; inserted `public.completed_stages` ids 1541 and 1542 (stage `queue`, repo `vinnieboy707/aave-keeper-base`). Each closed row's `evidence` carries value, source, `read_utc=2026-12-23T11:25:49Z`, `read_pt=2026-12-23 03:25:49 PST` and its `completed_stages` id. Wrote `docs/audit/open-queue-2026-12-23.md` with one unblocker line for each of the 26 remaining rows, grouped by owner: Chenzo value 8, phone step 9, real trade receipt 5, queue order 4. Added the `docs/INDEX.md` row and the required status row in `docs/audit/CONTRACT-CONNECTIONS-2026-12-23.md`. Refreshed `jobs/queue-progress.json` to done 1360, queued 25, next 1, total 1386, open 26, read 2026-12-23 03:26:34 PST.
- **Live proof.** Fresh read-back at 2026-12-23T11:26:34Z / 2026-12-23 03:26:34 PST: `q07-engine-heartbeat` done revision 7 at `2026-12-23 11:26:25.457667+00`, `t07` done revision 5 at `2026-12-23 11:26:25.558054+00`; `completed_stages` 1541 and 1542 present with value, source, read_utc and read_pt; counts done 1358 to 1360, queued 27 to 25, open 28 to 26. Chain 1 read at 2026-12-23 11:17:56 UTC, block 26692740: operator balance 6881669985099840 wei (above the 0.005 ETH floor), operator nonce 2, readiness FAIL 35/40 in this keyless workspace; `executions`, `chain_trades`, `chain_fills` and `fee_ledger` all 0 rows. No other queue row changed.
- **Not done.** The 26 open rows stay open. No money moved, no key was read or printed, no transaction was sent, the phone was not touched, and the fresh H8S8 row was in mode `BOOT` pass 0 at read time, so no claim is made that the engine completed a pass. Checks `check:docs`, `check:index`, `check:spec`, `check:layout`, `check:stats` and `check:strict` all exit 0 on the final tree.

## 2026-12-23 - deploy gate requires a live completed_stages proof row (spec version 38)

spec-version: 38
spec-sha256: 2e5ae880b0f2b6357763f28a7016a21f1604797f79df9a8d75cd423ef5686f8e

- **What changed.** `scripts/deploy-gate.ts` no longer trusts only the local stage JSON. It reads `state/deploy-gate-stage.json` (or `DEPLOY_GATE_STAGE_JSON`), then makes one read-only PostgREST GET to `public.completed_stages` by id with `SUPABASE_URL` and a Supabase key from the environment, `~/.config/aave-keeper/secrets.env` or `.env`. It refuses when the row id is not in `public.completed_stages`, when the live row fields (stage, piece, source, evidence, repo, completed_at) do not match the JSON, or when the Supabase read or key fails. `src/deploy-gate.ts` adds a 30-minute `completed_at` freshness rule for the proof row (`MAX_COMPLETED_STAGE_AGE_MS`). A missing stage file now prints the exact step: write one fresh `public.completed_stages` row as JSON to `state/deploy-gate-stage.json` (`SELECT row_to_json(s) FROM public.completed_stages s WHERE id = <id>;`), or set `DEPLOY_GATE_STAGE_JSON`, then rerun `npm run deploy:gate`; it never falls back to an empty or guessed row. `.github/workflows/deploy.yml` passes `secrets.SUPABASE_URL` and `secrets.SUPABASE_SERVICE_KEY` to the gate step, and `docs/RUNBOOK.md`, `docs/POLICY.md`, `docs/MAINNET-DEPLOY.md`, `criticality.json`, `docs/CRITICALITY.md`, `docs/NAMES.md` and `data/stats.json` are synced.
- **Faults fixed.** Fault 1: the gate never checked whether the row id existed in `public.completed_stages`, so a hand-written guessed id passed. Fault 2: the gate accepted a `completed_stages` row with `completed_at` older than 30 minutes, so an old proof could pass. Fault 3: the missing-file message named the file but not the exact step to obtain the row, and did not say to rerun the gate. All three are fixed.
- **Tests and red then green proofs.** `tests/deploy-gate.test.ts` adds one pure test and four CLI tests: missing stage file, unreadable JSON, row id not in `public.completed_stages`, and `completed_stages` proof older than 30 minutes. Each red proof broke the guard so the gate passed (`actual: 0`), gave exit 1, 1 test, 0 pass, 1 fail, then restored sha256 matched and the same test gave exit 0, 1 pass, 0 fail: `/tmp/m311-red-missing.log` and `/tmp/m311-green-missing.log`; `/tmp/m311-red-json.log` and `/tmp/m311-green-json.log`; `/tmp/m311-red-missing-row.log` and `/tmp/m311-green-missing-row.log`; `/tmp/m311-red-stale.log` and `/tmp/m311-green-stale.log`. All four rows are in `docs/TEST-RED-PROOFS.md` (239 guard proofs).
- **Checks.** `npm run lint` exit 0. `npm test` exit 0: 2,499 tests, 2,499 pass, 0 fail, 0 cancelled, 0 skipped (`/tmp/m311-npm-test2.log`). `node scripts/check-stats.mjs` exit 0: 5 rules, 0 failed, unit 2499==2499 declared, 218==218 files. `npm run verify` exit 0 (`/tmp/m311-verify.log`). No deploy, no chain send, no key value printed.

## 2026-12-23 - audit of the m307 close-approach ladder and m309 table comments with one pin guard (m310, spec version 38)

spec-version: 38
spec-sha256: 2e5ae880b0f2b6357763f28a7016a21f1604797f79df9a8d75cd423ef5686f8e

- **What changed.** Audited commit `c4c07a7` (m307 close-approach ladder) and commit `58f174e` (m309 table-writer comments and queue rows) against their docs and real state. Found one real fault in m309 and none in m307: the m309 audit doc `docs/audit/m309-table-writer-comments-2026-12-23.md` had no status row in the m308 report `docs/audit/CONTRACT-CONNECTIONS-2026-12-23.md`, so the existing guard `audit docs: every audit record has a status row in the m308 report` (`tests/audit-open-faults.test.ts`) failed at HEAD with `AssertionError [ERR_ASSERTION]: the m308 report has no status row for: m309-table-writer-comments-2026-12-23.md` (focused test exit 1 at `2026-12-23 02:42 AM PST`). Fixed by adding the status row; the existing guard and the new guard both exit 0 at `2026-12-23 02:43 AM PST`. Added `tests/audit-m307-m309.test.ts`, one guard that pins the 16 ladder thresholds and raw 18-decimal words in `src/close-approach.ts` and `docs/CLOSE-APPROACH.md`, the 0.0001 reset margin row and step sentence, the 97-account chain-1 watchlist and Pool, the three exact live `COMMENT ON TABLE` strings in `docs/audit/m309-table-writer-comments-2026-12-23.md`, the status row for that audit doc in `docs/audit/CONTRACT-CONNECTIONS-2026-12-23.md`, and the repo facts that `cloud-brain/src/watch.ts` reads `chain_trade_intents`, `cloud-brain/src/memory.ts` refuses its writes, and no source file writes any of the three tables.
- **Audit evidence.** m307: thresholds, raw words, fire rule (`healthFactorRaw <= thresholdRaw`), reset margin (`healthFactorRaw > thresholdRaw + 100000000000000`) and 8 tests match the doc; the watchlist file has 97 unique valid chain-1 accounts and the same Pool; failed sends log at error level, retry 3 times and count as failed. m309: live Supabase read through the connected app at 2026-12-23 02:10 PST: the three comments match the audit page and `obj_description`/`pg_description` have 1 row each; `chain_trade_intents` has only notify triggers `notify_trade_intent_ins` and `notify_trade_intent_upd` and `tg_notify_trade_intent` calls only `notify_push`; no `pg_proc` source names the three tables; row counts 1/1/14; `completed_stages` 1535-1540 present; the six writer rows are `done` at revision 7 with `updated_by` `freebuff`; queue counts done 1358, next 1, queued 27.
- **Red proof.** At 2026-12-23 02:26 AM PST: threshold `1.0005` changed to `1.0004` in `src/close-approach.ts` gave focused test exit 1 with `AssertionError [ERR_ASSERTION]: the 16 close-approach thresholds must not drift`; `writer: ad-hoc SQL only` changed to `writer: keeper module` in the m309 page gave exit 1 with `AssertionError [ERR_ASSERTION]: the m309 audit page must keep the exact live comment for public.chain_trade_intents`; both restored `cmp` 0, focused test green exit 0. At 2026-12-23 02:43 AM PST: deleting the m309 status row gave guard exit 1 with `AssertionError [ERR_ASSERTION]: the m308 status report must keep a status row for the m309 audit doc`, row restored `cmp` 0, exit 0. Recorded in `docs/TEST-RED-PROOFS.md` (235 proofs) and `docs/INDEX.md` says 235.
- **Not done.** No money moved, no key was read, no deploy or contract change, and no live write to Supabase.

## 2026-12-23 - table writer comments for three live tables and six queue rows closed (m309, spec version 38)

spec-version: 38
spec-sha256: 2e5ae880b0f2b6357763f28a7016a21f1604797f79df9a8d75cd423ef5686f8e

- **What changed.** Under Chenzo approval to act, wrote three live `COMMENT ON TABLE` statements in Supabase project `cgahfflzotplqsanetbb`: `public.chain_trade_intents`, `public.council_superseded` and `public.milestone_rotate_2026_12_12`. Each comment names chain `base`, the writer `ad-hoc SQL only`, and the evidence that no code module, repo file or writer function exists. Repo check: `chain_trade_intents` is only read by `cloud-brain/src/watch.ts` `readMoneyStatus()` and refused for writes by `cloud-brain/src/memory.ts` `assertWritableTable()`; the other two tables have 0 code references. Live trigger check: `chain_trade_intents` has only notify triggers `notify_trade_intent_ins` and `notify_trade_intent_upd` -> `public.tg_notify_trade_intent` (calls `notify_push`, no table write); `council_superseded` and `milestone_rotate_2026_12_12` have no triggers; a `pg_proc` source search found no function naming or writing the three tables. Inserted `public.completed_stages` rows 1535-1540 (stage `queue`, repo `vinnieboy707/aave-keeper-base`, one per queue row) and closed `g-tbl-chain_trade_intents-writer-a` and `-b`, `g-tbl-council_superseded-writer-a` and `-b`, and `g-tbl-milestone_rotate_2026_12_12-writer-a` and `-b` at state `done`, revision 7, `updated_by` `freebuff`, with value, source, `read_utc=2026-12-23T10:04:57Z` and `read_pt=2026-12-23 02:04:57 PST` in evidence. The task text said 8 rows; it named six IDs and the live queue had those six queued writer rows, all now closed. Record: `docs/audit/m309-table-writer-comments-2026-12-23.md`.
- **Live proof.** Comments read back at 2026-12-23T10:04:57Z / 2026-12-23 02:04:57 PST: `obj_description(pg_class)` and the `pg_description` row agree for all three tables, each with 1 description row. `completed_stages` 1535-1540 read back at 2026-12-23T10:05:57Z / 2026-12-23 02:05:57 PST with value, source, read_utc and read_pt present. Queue counts moved from done 1352, next 1, queued 33, total 1386, open 34 to done 1358, next 1, queued 27, total 1386, open 28.
- **Not done.** No money moved, no key was read, no chain send happened, `public.table_labels` was not changed, and no repo code changed.
## 2026-12-23 - Close-approach health webhook ladder for watched mainnet accounts (m307, spec version 38)

spec-version: 38
spec-sha256: 2e5ae880b0f2b6357763f28a7016a21f1604797f79df9a8d75cd423ef5686f8e

- **What changed.** Added `src/close-approach.ts` and wired it in `src/keeper.ts` (`warnHealth`). The exact ladder has 16 thresholds: `1.01`, `1.005`, `1.002`, `1.001`, `1.0005`, `1.0001`, `1.00009`, `1.00008`, `1.00007`, `1.00006`, `1.00005`, `1.00004`, `1.00003`, `1.00002`, `1.00001`, `1.0000`. Health is the raw uint256 `healthFactor` from `getUserAccountData` compared as bigint at 18 decimals; debt is the raw `totalDebtBase` at 8 decimals; no float or rounding formatter is used. Each step fires once when an armed watched mainnet account crosses it downward; a fast drop fires every crossed step in descending order; a step re-arms only above the threshold plus the set margin `0.0001` (raw `100000000000000`). The payload carries `receiver: chenzo`, `alertKind: close_approach`, account, exact 18-decimal health and raw word, debt raw and USD, block, America/Los_Angeles read time, threshold and threshold raw. Delivery uses Chenzo's keeper phone webhook pair (`KEEPER_WEBHOOK_URL` / `KEEPER_WEBHOOK_TOKEN`), never executor variables; a failed send is logged at error level and retried up to 3 times, and a final failure is logged and counted, never swallowed. Docs: `docs/CLOSE-APPROACH.md`, `docs/WEBHOOKS.md`, `docs/INDEX.md`.
- **Proof.** Five red-then-green mutations on `src/close-approach.ts`, restored sha256-identical after each: rounded precision compare exit 1 `a raw health one unit above 1.0001 must not fire 1.0001`; double fire exit 1 `the same reading must not fire 1.0005 twice`; fast-drop skip exit 1 `a fast drop must fire every step crossed, none skipped`; silent failed send exit 1 `each failed attempt must be logged at error level`; no retry exit 1 `a failed send must be retried until the third attempt succeeds`. Each rerun green exit 0. Logs: `/tmp/m307-red-*.log`, `/tmp/m307-green-*.log`; table in `docs/TEST-RED-PROOFS.md` and the m307 handoff entry.
- **Gate.** `npm test` exit 0: 2,493 tests in 307 suites, 2,493 pass, 0 fail, 0 skipped (2026-12-23, log `/tmp/m307-final-test.log`); `npm run lint` exit 0; `npm run verify` exit 0 (includes a second `npm test` run, the contract tests and all checks; log `/tmp/m307-final-verify.log`); `check:stats` 5 rules, 0 failed (unit 2,493 tests in 217 files); `check:docs` 108 documents; `check:spec`, `check:criticality` 622 entries, `check:layout`, `check:strict` exit 0.

## 2026-12-23 - three open decision rows q28 q29 q30 recorded and closed with proof (m308, spec version 38)

spec-version: 38
spec-sha256: 2e5ae880b0f2b6357763f28a7016a21f1604797f79df9a8d75cd423ef5686f8e

- **What changed.** Chenzo gave three decisions on 2026-12-23 and said to act on his behalf. Live `public.queue_rows` rows in project `cgahfflzotplqsanetbb` were updated one at a time and closed: `q28` RentCast paid property API = CANCEL (cost with no income; property work earns nothing; `public.fee_ledger` 0 rows); `q30` dRPC Pro $49 per month ($588 per year) = CANCEL (paid key rejected; keyless public hosts carry every read; payback $0 today because `public.fee_ledger` has 0 rows); `q29` phone backup `restore_stage/nov17_tar` (587 MB) = KEEP, delete only after a copy is saved to Google Drive. Each `UPDATE` matched the old state and revision, set `state='done'`, `revision=revision+1`, `updated_by='freebuff'`, `updated_at=now()`, appended the decision and the proof to `evidence` and replaced `next_action` with the closed text and the exact portal step; `row_hash` was left unchanged as in m232 and m235. New doc `docs/audit/m308-decision-rows-q28-q29-q30-2026-12-23.md` plus its `docs/INDEX.md` row, and `jobs/queue-progress.json` updated.
- **Proof.** Read before the write at 2026-12-23 09:23:48 UTC: q28 revision 5, q29 revision 5, q30 revision 3, all `queued`; `fee_ledger` 0 rows, `executions` 0 rows; done 1349, next 1, queued 36, total 1386. Writes returned rows_affected 1 each: q28 revision 6 at 09:24:56.27364 UTC, q29 revision 6 at 09:24:56.241971 UTC, q30 revision 4 at 09:24:56.966143 UTC. Fresh read-only read-back at 2026-12-23 09:25:05 UTC: all three `done`, `updated_by` `freebuff`, evidence ends with the not-done statement; counts done 1352, next 1, queued 33, open 34; `fee_ledger` 0 rows.
- **Not done.** No cancel happened. This workspace has no RentCast or dRPC login, so neither subscription is cancelled; the exact portal steps are left for Chenzo: RentCast <https://app.rentcast.io/app/account/billing> (API subscription section), dRPC Billing in <https://drpc.org/dashboard>. No file on the phone was read or deleted and no Google Drive copy was made.

## 2026-12-23 - stats gate counts the true unit test count and requires criticality.json to agree (m308, spec version 38)

spec-version: 38
spec-sha256: 2e5ae880b0f2b6357763f28a7016a21f1604797f79df9a8d75cd423ef5686f8e

- **What changed.** `scripts/check-stats.mjs` now counts the unit suite by its real registrations instead of its literal declarations. A new `--collect-unit` mode starts under the repository's tsx loader, stubs `node:test` so test bodies never run, imports `tests/*.test.ts`, and counts every registered `test()`/`it()` (tests generated inside loops included). The gate spawns that mode in a child Node process and compares the count and the file count exactly with `data/stats.json`. On 2026-12-23 the collector counted 2,485 tests in 216 files, equal to a real `npm test` run (2,485 pass, 0 fail, 0 cancelled, 0 skipped, exit 0; `/tmp/m308-npmtest2.log`). The old static counter read 2,362: `tests/script-failure-gate.test.ts` registered 38 loop tests (`SAFE_SCRIPTS`), `tests/vocabulary.test.ts` 39 extra (`inventory.vocabulary` loop), `tests/send-fees.test.ts` 2 extra (3 scripts loop) and `tests/standards-hash.test.ts` 1 extra (2 standards loop), 80 in total. `data/stats.json` `tests.unit` now declares 2,485 tests in 216 files, and `criticality.json` declares the same numbers in the `data/stats.json` entry as `declares.unit_tests: 2485` and `declares.unit_files: 214`. A new fifth gate rule, `criticality`, fails loudly when that declaration is missing or differs from `data/stats.json`, naming both numbers. `docs/RUNBOOK.md` Stats gate, `criticality.json`, `docs/CRITICALITY.md`, `strictness.json` (reviewedDegradations 236 → 237 for the collector's reviewed import-failure catch) and `docs/TEST-RED-PROOFS.md` were updated.
- **Proof.** New tests in `tests/check-stats.test.ts`: (1) `the stats gate counts unit tests registered in a loop, not only literal declarations`: a fixture with 1 literal test plus a 3-iteration loop passes at baseline 4 (exit 0) and a 4-iteration loop fails (exit 1, `tests: unit declared 5 is above the stored baseline 4`); (2) `the stats gate fails loudly when criticality.json declares another unit count or none`: unit tests 5 vs 4, unit files 2 vs 1, missing `declares`, missing `criticality.json` each exit 1 with the named failure; (3) `data/stats.json and criticality.json declare the real unit test count from a fresh registration count`: runs the collector and asserts both files equal it. Red then green with exit codes: stale `data/stats.json` (old 2,362) — `node scripts/check-stats.mjs` exit 1 (`FAIL tests: unit declared 2485 is above the stored baseline 2362`; `FAIL criticality: criticality.json declares unit tests 2485, data/stats.json declares 2362; they must agree`; `0 of 5 rules passed`), guard test 3 exit 1 (`AssertionError: data/stats.json tests.unit.declared must equal the real registered unit test count; update it from a real npm test run`, actual 2362, expected 2485); gate unit count reverted to `countDeclared` — loop test exit 1 (`FAIL tests: unit declared 2 is below baseline 4 (tests)`); `criticality.json` declares 2,446 — gate exit 1 (`FAIL criticality: criticality.json declares unit tests 2446, data/stats.json declares 2485; they must agree`). Each file was restored from a copy and its sha256 matched the pre-mutation value (`stats_sha_restored=yes`, `gate_sha_restored=yes`, `crit_sha_restored=yes`); green reruns: gate exit 0 `stats OK: 5 rules, 0 failed`, focused `tests/check-stats.test.ts` exit 0 (16 tests, 16 pass, 0 fail), loop and mismatch tests exit 0 (2 pass, 0 fail). `strict-check` exit 0 (237 reviewed degradations); `tests/script-failure-gate.test.ts` exit 0 (42 pass, 0 fail).
- **Gate.** `npm run verify` result is recorded in the m308 handoff entry and OPEN-WORK.json. `data/stats.json` unit 216 files, declared 2485; `criticality.json` declares 2485 tests, 216 files; `check:stats` exit 0 (5 rules, 0 failed).

## 2026-12-23 - Contract connections read and open-fault guards (m308, spec version 38)

spec-version: 38
spec-sha256: 2e5ae880b0f2b6357763f28a7016a21f1604797f79df9a8d75cd423ef5686f8e

- **What changed.** New read-only `scripts/contract-connections-read.mjs` (`npm run audit:connections`) read 209 values at pinned Ethereum block 26,691,911 (hash `0x99b5…6d3b`, read 2026-12-23 00:31:31 PST, 0 backoffs, 0 failed reads, 0 unexpected selectors) into `data/contract-connections-2026-12-23.json`. Added `data/mainnet-deployment.json` and the chain-1 code-hash record in `data/stats.json` (check:stats address rule now pins the Base v4 address in `src/config.ts` and the chain-1 address in `src/chains.ts`), 23 new chain-read entries in `data/address-provenance.json` (31,765 addresses), and the m308 report `docs/audit/CONTRACT-CONNECTIONS-2026-12-23.md`. Fixed the 5 open rows of `docs/audit/UNGUARDED-FAULTS-2026-12-22.md`: supabase-gap companion-repo wording, the mainnet code-hash record, the m254 superseded banner, the S11 read-time note, and the deploy-plan constructor labels (`owner_` …). Fixed 22 forge lint warnings in retired `contracts/UniversalExecutor.sol` without suppression. Added 39 guard tests: `tests/contract-connections.test.ts` (23) and `tests/audit-open-faults.test.ts` (16). No transaction was sent and no deploy was run.
- **Proof.** Every one of the 39 new tests was proven red then green by mutation (table in the m308 report; logs in `/tmp/m308-red-*.log` and `/tmp/m308-green-*.log`). `check:stats` exit 0: 5 rules, 0 failed. `forge build` exit 0. `forge test` 115 passed / 0 failed / 34 skipped; `FOUNDRY_TEST=tests-audit forge test` 133 passed / 0 failed / 34 skipped; mainnet lender fork 19 passed / 0 failed / 0 skipped; `npm run fork:mainnet` rehearsal PASSED at block 26,692,048 (one historical `eth_getLogs` read recorded FAILED, archive 403; path reads succeeded); `npm run lint` exit 0; `npm test` and `npm run verify` results are in the handoff entry.
- **Gate.** `npm test` exit 0: 2,485 tests in 307 suites, 2,485 pass, 0 fail, 0 skipped. `npm run verify` exit 0: lint PASS, typecheck PASS, forge product 115 passed / 0 failed / 34 skipped, forge audit 133 passed / 0 failed / 34 skipped, `stats OK: 5 rules, 0 failed`, docs 107, spec, criticality, layout, strict and chains all pass. Real outputs are in the m308 handoff entry and `OPEN-WORK.json`.

## 2026-12-22 - finish-mainnet writes a refusal audit row for every non-zero result (m307, spec version 38)

spec-version: 38
spec-sha256: 2e5ae880b0f2b6357763f28a7016a21f1604797f79df9a8d75cd423ef5686f8e

- **What changed.** `scripts/finish-mainnet.ts` now writes one hash-chained refusal audit row through `recordScriptRefusal('finish-mainnet', ...)` for every non-zero result: an unknown argument (exit 2), a failed `finishEnvRefusal`, every returned `fail()` from `runFinishMainnet` (the last `finish:` line it logged), and thrown errors. If the audit write itself fails, the catch prints `finish: FAILED to write the refusal audit row` together with the original refusal and the process still exits non-zero. Output text, exit codes, keys, caps, floors and send guards are unchanged. `tests/finish-mainnet.test.ts` sets `AUDIT_LOG` under the temp home in `cleanEnv`, and `tests/hidden-prompt-refusal.test.ts` does the same, so test refusals never append to the repository audit log.
- **Proof.** New test `writes one refusal audit row for an env refusal, an unknown argument and a returned fail (m307)` in `tests/finish-mainnet.test.ts`. Red before the fix: `node --import tsx --test --test-name-pattern='writes one refusal audit row for an env refusal' tests/finish-mainnet.test.ts` exit 1, `AssertionError [ERR_ASSERTION]: an env refusal must write one refusal audit row` (0 rows written). Green after the fix: same command exit 0 (1 pass, 0 fail); `tests/finish-mainnet.test.ts` and `tests/hidden-prompt-refusal.test.ts` together exit 0 (47 tests, 47 pass, 0 fail). The test runs the real shell wrapper and node script against a local fake RPC on chain 8453; no real key, network send or money was used. `docs/audit/refusal-guards-fixes-2026-12-21.md` marks the F9 finish-mainnet residual closed; `docs/TEST-RED-PROOFS.md` header is 227 proofs.
- **Gate.** `npm run lint` exit 0; `npm run verify` result is recorded in the m307 handoff entry and OPEN-WORK.json. `data/stats.json` unit files 214, declared 2362.

## 2026-12-22 - allow-paths fails closed on any path check failure (m306, spec version 38)

spec-version: 38
spec-sha256: 2e5ae880b0f2b6357763f28a7016a21f1604797f79df9a8d75cd423ef5686f8e

- **What changed.** `scripts/allow-paths.ts` now exits 1 when `built.failures` is not empty. The new `pathFailuresRefusal` in `src/allow-paths.ts` returns one refusal naming every failed path token and reason; the script prints every failure as `FAILED <token> — <reason>` and throws before any key read, estimate or send. The clean-case text is unchanged. `tests/allow-paths.test.ts` runs the script against a local fake JSON-RPC: a failed path check exits 1 with no key and no transaction, an empty failure list exits 0 with `on-chain readback: 2/2 paths allowed`, and a missing `--confirm` sends nothing even with the owner key and pending paths (the `--confirm` and `DRY_RUN=true` guard stays). `src/gap-watch.ts` keeps `gapWatchNetClearsFloor` internal so the m305 dead-export gate is green; `data/stats.json` unit files 214, declared 2361; `docs/ALLOW-PATHS-MAINNET.md`, criticality, api map, MAP and integrity maps updated. No money path, key, deploy, contract or signing code changed.
- **Proof.** Red run before the fix: `node --import tsx --test tests/allow-paths.test.ts` exit 1, `AssertionError [ERR_ASSERTION]: expected exit 1, got 0` with `FAILED BAD — ... no code on this chain` in the output; the no-key test also failed with `allow-paths failed: no terminal for a hidden prompt`. Red run for the empty-failure test with a temporary clean-path mutation (`if (built.failures.length === 0) throw ...`): `node --import tsx --test --test-name-pattern "exits 0 when built.failures is empty" tests/allow-paths.test.ts` exit 1, `AssertionError [ERR_ASSERTION]: expected exit 0, got 1`. Restored code: focused file exit 0 (28 tests, 28 pass, 0 fail). The failing-path test runs with `--confirm`, no `OWNER_KEY` and the fake RPC, and asserts no `eth_sendRawTransaction`, `eth_estimateGas` or `eth_getBalance` call and no signer line. Missing `--confirm` with the owner key and pending paths sends nothing and the read back refuses with exit 1.
- **Gate.** `npm run lint` exit 0; `npm test` exit 0 (2441 pass, 0 fail, 0 skipped); `npm run verify` result is recorded in the m306 handoff entry and OPEN-WORK.json.

## 2026-12-22 - Hourly crossing watch schedule and history append guards (m303, spec version 38)

spec-version: 38
spec-sha256: 2e5ae880b0f2b6357763f28a7016a21f1604797f79df9a8d75cd423ef5686f8e

- **What changed.** The repo already ships a documented systemd schedule runner (`deploy/systemd/aave-keeper-jobs.timer` and `.service`, `docs/SCHEDULING.md`), so the m293 crossing watch is wired into it with `deploy/systemd/aave-keeper-crossing-watch.service` (`Type=oneshot`, `WorkingDirectory=%h/aave-keeper-base`, `ExecStart=/bin/sh -c 'npm run crossing:watch -- --append-history'`) and `deploy/systemd/aave-keeper-crossing-watch.timer` (`Unit=aave-keeper-crossing-watch.service`, `OnCalendar=hourly`, `Persistent=true`, `WantedBy=timers.target`). The interval is hourly because the history is one health sample per account per hour and the 1-hour window rule joins consecutive samples 55 to 65 minutes apart. Exact one-line command: `npm run crossing:watch -- --append-history`, documented in `docs/SCHEDULING.md` and `docs/aave/CROSSING-RATE-2026-12-22.md`. `src/crossing-watch.ts` adds `appendHourlySample`, which adds exactly one sample per account per run, keeps every prior sample in order, makes an identical repeat of the last block and timestamp a no-op and throws on changed health at the same block, an already recorded block, an older timestamp, a missing account or an unusable health value. `scripts/crossing-watch.ts` accepts `--append-history`, calls the tested append on the pinned current head and writes the history file once. `docs/ROLLBACK.md`, `docs/INDEX.md`, `tests/deploy-units.test.ts`, `tests/rollback-lines.test.ts`, `data/api-map.json`, `docs/MAP.md`, `docs/NAMES.md` and `docs/CRITICALITY.md` synced; `data/stats.json` unit files 214, declared 2356. Read-only: no money path, key, deploy or contract changed.
- **Proof.** Schedule test `the hourly crossing watch schedule entry and the documented command are pinned`: red exit 1 with `OnCalendar=hourly` removed from the timer (`AssertionError`: `the crossing watch timer must run hourly`); red exit 1 with the documented command changed in `docs/SCHEDULING.md` (`AssertionError`: `docs/SCHEDULING.md must document the exact one-line crossing watch command`); restored timer and doc sha256 equal, focused exit 0 (1 pass). Append test `the history file grows by one sample per run with no duplicate or clobbered sample`: red exit 1 when prior samples are clobbered (`AssertionError`: deep-equal actual `[ [ 102, 1795363200000, 1.03 ] ]` against the prior samples); red exit 1 when the new sample is duplicated (`AssertionError`: deep-equal actual `[ [ 100, 1795356000000, 1.05 ], [ 101, 1795359600000, 1.02 ], [ 102, 1795363200000, 1.03 ], [ 102, 1795363200000, 1.03 ] ]`); restored source sha256 `6034fcfa31c7b2d7c7073f0b159fa78eb308d820890c20675a0ef8055a9d22f0` equal, focused exit 0 (1 pass). Focused crossing-watch + deploy-units + rollback-lines exit 0 (26 pass, 0 fail).
- **Gate.** `npm run lint` exit 0; `npm test` exit 0 (2436 pass, 0 fail, 0 skipped); `npm run verify` result is recorded in the m303 handoff entry and OPEN-WORK.json. The timer is not installed in this workspace: Chenzo (or the host with the checkout) needs one action, `systemctl --user enable --now aave-keeper-crossing-watch.timer` after copying the two unit files.

## 2026-12-22 - No silent failures in scripts (m301, spec version 38)

spec-version: 38
spec-sha256: 2e5ae880b0f2b6357763f28a7016a21f1604797f79df9a8d75cd423ef5686f8e

- **What changed.** `tests/helpers/script-run.ts` adds `runScript` and `assertCleanExit`: a script that exits 0 while its output holds a FAILED line, `error:` or `failure(s)` fails. `tests/script-failure-gate.test.ts` proves the helper on a fixture that prints `FAILED` and exits 0, runs 39 safe read-only or dry-run scripts (each asserting exit 0 with no failure line), lists 97 skipped scripts with reasons (network, key, deploy, money, state write, long-running, nested test runner) and checks the list covers every file in `scripts/`. `scripts/arbitrage-scan.ts` now sets exit 1 on a failed route, L1 fee fallback or failed replay pass; `scripts/liquidation-scout.mjs` and `scripts/competition.mjs` set exit 1 when `failures` is non-empty. `scripts/allow-paths.ts` line 148 is left alone and reported because it is an owner send path. `data/stats.json` unit files 214, declared 2354 (rebased onto m299); criticality, layout and integrity maps resynced. No money path, key, deploy, contract or signing code changed.
- **Proof.** Helper red run on a fixture printing `FAILED` and exiting 0: `node --import tsx --input-type=module -e "... assertCleanExit(runScript('/tmp/m301-fixture-failed.mjs'), 'm301 fixture')"` exit 1, `Error: m301 fixture exited 0 but printed 1 failure line(s): FAILED: fixture read failed`. Focused test file exit 0 (42 tests, 42 pass, 0 fail). `npm test` exit 0 (2434 pass, 0 fail, 0 skipped); `npm run verify` exit 0 at 2026-12-22 09:16 AM PST (unit 2434 pass, relay 15 pass, contracts 16 pass, brain 135 pass).
- **Findings.** `scripts/arbitrage-scan.ts` lines 123, 190, 256; `scripts/liquidation-scout.mjs` lines 103, 250; `scripts/competition.mjs` line 88; `scripts/allow-paths.ts` line 148 (left alone, owner send path).

## 2026-12-22 - Crossing watch NEAR LINE flag and hourly sample write guarded (m300, spec version 38)

spec-version: 38
spec-sha256: 2e5ae880b0f2b6357763f28a7016a21f1604797f79df9a8d75cd423ef5686f8e

- **What changed.** `tests/crossing-watch.test.ts` adds two offline guard tests. The first feeds the watch a verified sample below 1.02 and one above 1.02 and proves only the below one gets the NEAR LINE flag and stdout alert. The second proves the watch still writes its hourly sample file: `src/crossing-watch.ts` now exports `writeHourlySamplesFile` (and `HistoryFile`/`HistoryAccountFile` types) with the same JSON body and path the runner used, so `scripts/crossing-watch.ts` calls the tested writer; the test writes injected samples, including a null failed read, to a temp file, reads them back, and proves a failed write to a directory path throws `hourly sample file write FAILED for <path>: ...`. No money path, key, deploy, contract or live read-only behaviour changed.
- **Proof.** Test 1 red: `node --import tsx --test --test-name-pattern "only a verified sample below 1.02" tests/crossing-watch.test.ts` exit 1 with the flag threshold check removed (`AssertionError`: actual `true`, expected `false`) and exit 1 with `NEAR_LINE_HEALTH` changed to 1.01 (`AssertionError`: actual `false`, expected `true`). Test 2 red: same runner with `--test-name-pattern "writes its hourly sample file"` exit 1 with the `writeFileSync` line removed (`AssertionError`: actual `false`, expected `true`) and exit 1 with the catch swallowing the error (`AssertionError`: `Missing expected exception.`). Restored source sha256 equal, focused file exit 0 (9 tests, 9 pass, 0 fail). Two commits: `e544cda` (NEAR LINE flag test, stats declared 2348) and `f0df5bb` (sample writer and test, stats declared 2349).
- **Gate.** `npm run lint` exit 0; `npm test` exit 0 (2391 pass, 0 fail, 0 skipped); `npm run verify` exit 0. Criticality, layout and integrity maps resynced; `data/stats.json` unit files 213, declared 2349.

## 2026-12-22 - keeper status reports failed operator() read (m298, spec version 38)

spec-version: 38
spec-sha256: 2e5ae880b0f2b6357763f28a7016a21f1604797f79df9a8d75cd423ef5686f8e

- **What changed.** `src/phone-command.ts` `formatOperatorStatus` no longer prints `NOT the operator yet` on the `operator expected` line when the `operator()` read failed (`onChain` undefined). It now prints `rotation state unknown — operator() read FAILED`. The `operator now` line still shows `FAILED — <error>`, and no address or rotation state is invented. `tests/keeper-command.test.ts` adds the regression test `marks the rotation state unknown when the operator() read FAILED, not NOT the operator yet`. `data/stats.json` unit files 213, declared 2347; `data/api-map.json` and `docs/MAP.md` resynced.
- **Proof.** Red run with the old line restored: `node --import tsx --test --test-name-pattern='rotation state unknown when the operator' tests/keeper-command.test.ts` exit 1, `AssertionError [ERR_ASSERTION]: The input did not match the regular expression /operator expected : 0x7e0E.*rotation state unknown — operator\(\) read FAILED/` with actual `operator expected : 0x7e0E77002DDb8482707086F9e3d97c8F9cd1350f (rotation target; NOT the operator yet)`. Restored run (sha256 equal): same command exit 0, 1 pass, 0 fail. `docs/audit/UNGUARDED-FAULTS-2026-12-22.md` item 6 marked closed with this fix and proof; item 7 (three check script refusal-path guards) marked closed with the m295 result at head `9baeb27`, verify exit 0.
- **Gate.** `npm test` exit 0 (2389 pass, 0 fail, 0 skipped) and `npm run verify` exit 0 at 2026-12-22 08:23 AM PST.

## 2026-12-22 - Refusal paths of three verify gates guarded (m295, spec version 38)

spec-version: 38
spec-sha256: 2e5ae880b0f2b6357763f28a7016a21f1604797f79df9a8d75cd423ef5686f8e

- **What changed.** Three gates that run in `verify` had no test of their refusal paths: `scripts/security-check.mjs`, `scripts/check-agent-rules.mjs` and `scripts/check-rule-tests.mjs`. Added `tests/security-check.test.ts`, `tests/check-agent-rules.test.ts` and `tests/check-rule-tests.test.ts`. Each builds a temp fixture that breaks the exact rule its gate guards, runs the gate as a real process and asserts exit 1 with the refusal message, then runs the same gate on this repository and asserts exit 0. `scripts/loops-check.ts` lists the three test files as script-gate tests, `criticality.json` adds them at tier 3 with pins to their scripts, and `data/stats.json` records unit files 212 and declared 2337.
- **Proof.** Red fixture runs: security-check exit 1 `1 security hygiene failure(s): - src/key.ts contains something shaped like a private key`; check-agent-rules exit 1 `AGENTS.md:3: points at docs/skills/NOPE.md, which does not exist`; check-rule-tests exit 1 `docs/skills/rule-tests.json: R1: no test`. Green repo runs: all three exit 0 (`security hygiene OK`, `check-agent-rules: ok`, `rule-tests: ok`). Removing each gate's refusal made its new test fail (exit 1); restoring the script (sha256 equal) made it pass (exit 0).
- **Scope.** Test, fixture, wiring, criticality, stats and changelog files only. No money path, key, deploy, contract or `src/` behaviour changed.

## 2026-12-22 - Unguarded doc, page and test-reference faults guarded (m281, spec version 38)

spec-version: 38
spec-sha256: 2e5ae880b0f2b6357763f28a7016a21f1604797f79df9a8d75cd423ef5686f8e

- **Faults fixed.** From my m276 report and the reports in `docs/audit/`, ten faults in a page, a doc and a test reference had no guarding test: five dead `CLOSURE-2026-12-21.md` links in `docs/onboarding.html` (the file is `docs/audit/CLOSURE-2026-12-21.md`), one link to the old-branch `m266-gap-closure-2026-12-22.md`, a test comment naming the missing `docs/audit/m270-gap-closure-2026-12-22.md`, and seven m167 faults in `docs/research/maker-sky-liquidations-2026-12-19.md` (dusty-vault `bark` wording, `take` chost wording, S8 `bark` attribution, S4 `clip` wording, S6 example, S11 7-of-100 chunk claim, and 12 `Debt (DAI)` rows that printed `Art` alone instead of true debt `Art × rate`). The 12 debt values now match the m167 audit table at block 26,664,899.
- **Guards.** Four tests in `tests/doc-constants.test.ts`: relative links in the onboarding page resolve; `docs/audit/*.md` paths named in test files exist; the research doc keeps the six corrected wordings; the 12 debt rows keep the true debt values. `npm test` runs them through the existing `tests/*.test.ts` glob. Each fault was put back and proven red exit 1, restored (sha256 equal) and green exit 0: nine focused runs. `data/stats.json` unit declared 2309 -> 2313.
- **Second pass, fault list extended.** Four more unguarded faults were found and guarded in the same file: UniversalExecutor docs, the onboarding `deploy-universal` card and the `scripts/universal-deploy.ts` header named `npm run deploy:universal` (the FlashLiquidator prepare-only plan) instead of `npm run universal:deploy`; `docs/UNIVERSAL-CONTRACT.md` held stale source size and test counts (2,065 lines / 90,123 bytes, 35 Solidity tests, 23 chains tests against 2,075 / 90,691, 38 and 24); the deploy plan Step 1 call table had no guard against the m243 wrong names; and `scripts/check-runbook-sources.mjs` had no test of its refusal paths. Four new tests in `tests/doc-constants.test.ts`; `data/stats.json` unit declared 2313 -> 2320. Red then green with the focused pattern command: fault 11 exit 1 / 0, fault 12 exit 1 / 0, fault 13 exit 1 / 0, fault 14 exit 1 / 0, each restored with equal sha256. Read time refreshed 2026-12-22 06:02:53 PST.
- **Still unguarded.** Named with reasons in `docs/audit/UNGUARDED-FAULTS-2026-12-22.md`: two references to a companion-repo audit doc, the mainnet code-hash record in `check:stats`, stale rule counts in the dated m254 record, the unconfirmed S11 source register times, and the constructor label underscores in the deploy plan. Read time 2026-12-22 05:26:51 PST. No money path, key, deploy or contract changed.

## 2026-12-22 - Owner onboarding page restored on the active branch with the Solana card (m278, spec version 38)

spec-version: 38
spec-sha256: 2e5ae880b0f2b6357763f28a7016a21f1604797f79df9a8d75cd423ef5686f8e

- **Fault fixed.** The active branch `freebuff/e28858df085837b27b42784e` held a one-card `docs/onboarding.html` and no test read it, while the 24-card page and its card-count guard lived only on `freebuff/5a81bbb1ee2aebaff7c0a30b` at commit `7a770dd`. The 24 cards and the guard tests are now on the active branch as well.
- **Solana card kept.** The m273 card "Set SOL_RPC for the read-only Solana scan" is card 25 with `data-card="sol-rpc"` and `data-gaps="apis-0057"`. It keeps the exact env name `SOL_RPC` (no other spelling is read), the loud refusal when missing, keyless Jupiter Swap V2 at 0.5 rps, no Jupiter key, read times 2026-12-22 PST, no Solana program or send path, and no invented Aave Pool. The task text said the count test should expect 24, but all 24 m272 cards plus the Solana card give 25; the test expects 25. No Solana claim conflicted; the newer Solana card and page text win where the old page had a one-card summary, and `docs/SOLANA.md` and `tests/solana.test.ts` are unchanged.
- **Audit snapshot.** The embedded snapshot is rebuilt from the active branch `data/codebase-inventory-2026-12-21.json`: 77 of 103 gaps open, 36 blocked on Chenzo, 25 owner tasks, and every open gap in rank order. All 18 Chenzo-only open rows, the 10 RouteExecutor rows and the 8 fork-test rows still have a card.
- **Card-count test.** Added "the onboarding page holds exactly 25 owner cards: the 24 m272 cards plus the Solana SOL_RPC card". Red proof: removed the Solana card from the page and ran `node --import tsx --test tests/phone-steps-fixes.test.ts`, exit 1, 13 tests, 11 pass, 2 fail ("must hold exactly 25 owner cards; found 24"). Restored the card: same command exit 0, 13 tests, 13 pass, 0 fail.
- **Stats.** `data/stats.json` unit declared 2286 -> 2294 for the 8 added tests.

## 2026-12-22 - m265: every-address provenance for check:stats, 31,742 chain reads (spec version 38)

spec-version: 38
spec-sha256: 2e5ae880b0f2b6357763f28a7016a21f1604797f79df9a8d75cd423ef5686f8e

- **Provenance.** `data/address-provenance.json` holds a real `eth_getCode` chain read for every Ethereum address in `docs/`, `data/`, `README.md` and `AGENTS.md`. 31,742 unique addresses in 133 files: 31,618 on chain 1, 77 on Base, 47 on Arbitrum One. Blocks pinned 26,684,262 (chain 1), 73,661,290 (Base) and 535,594,742 (Arbitrum One), read 2026-12-21 22:52-22:57 PST. Before m265 only the Base v4 record had a chain read; after m265 all 31,742 do. 15 addresses are marked `known_non_wallet` with a reason (synthetic fixture and example addresses, zero and burn addresses, Camelot V2 router `0xc873...448d`).
- **Gate.** `npm run check:stats` now has four rules; the provenance rule validates every read (chain id, named block, block hash, UTC and California read time, RPC host, method) and scans the scope for any address with no chain read and no `known_non_wallet` mark. New tests in `tests/check-stats.test.ts` prove a fake address in a fixture doc or data file fails with exit 1, its removal passes with exit 0, a marked known non-wallet passes, and malformed records fail. Unit declared count 2,272 -> 2,274.
- **Evidence.** `docs/audit/m265-address-list-2026-12-22.md` lists every address by file with counts and pastes the red (exit 1) and green (exit 0) outputs. No key, no deploy, no send, no money moved.

## 2026-12-21 - m264: arbitrage as a second opportunity source, read-only, with live Base and Arbitrum quotes (spec version 38)

spec-version: 38
spec-sha256: 2e5ae880b0f2b6357763f28a7016a21f1604797f79df9a8d75cd423ef5686f8e

- **Integrated.** New `src/arbitrage.ts` (`arbOpportunitySource`, `evaluateArbDirection`, `computeArbNet`, `arbSendGate`, `runArbReplay`) and read-only `scripts/arbitrage-scan.ts` (`npm run arb:scan`). Copied from `chronos-console` `lib/engine.cjs` lines 11-12, 31-46, 127-140, 152-170 and `lib/costbreak.cjs` lines 25-28 plus its `venues.json` addresses, and from `chronos-arb-contracts` `docs/EXECUTOR.md` lines 23-25, 64-65, 95-109 and `README.md` lines 155-166 (all read 2026-12-22). The Chronos contract, lender selection, cycle search and send code were not copied.
- **Rules.** Net = gap - swap fee on both legs - flash fee - gas - Base L1 fee - slippage (30 bps default). Floor is gas (zero line) through `src/profit-floor.ts`; caps through `src/caps.ts`; stop after 2 consecutive reverts; fresh-quote replay until the floor fails; `DRY_RUN` true by default and `--confirm` required; no executor wired, so a gate-passing send still refuses with the read-only boundary.
- **Live quotes, measured 2026-12-21 07:35 PM PST (`2026-12-22T03:35Z`).** Base block 73,600,709 (`base-rpc.publicnode.com`), $500 in: Uniswap V3 -> Slipstream net -2.35022737 USD (gap -0.27475490, swap fees 0.32293621, flash 0.25, gas 0.00253509, L1 0.00000117, slippage 1.5), floor 0.01253509; Slipstream -> Uniswap V3 net -2.66893771 USD. Arbitrum block 535,551,733 (`arb1.arbitrum.io`), $500 in: Uniswap V3 -> Pancake V3 net -2.85247020 USD (gap -0.79551913, swap fees 0.29997167, flash 0.25, gas 0.00697940, slippage 1.5), floor 0.01697940; Pancake V3 -> Uniswap V3 net -2.56770990 USD. Every quote succeeded; no route cleared the floor. See `docs/ARBITRAGE.md` section 3.
- **Faults and missing pieces F1-F8.** Each row in `docs/ARBITRAGE.md` section 4 has its source, read time, fix and guard test in `tests/arbitrage.test.ts`; F8 records the `wss:` `BASE_RPC_URL` failure at 07:34 PM PST and the HTTP-only fallback. The guard test fails if any row, source, read time or test name is removed.
- **No key, no deploy, no send.** `npm run arb:scan` signed and sent nothing; no secret was read or written.


## 2026-12-21 - m247: contract fault audit, four safe fixes with red/green tests, plan names and new deploy step (spec version 38)

spec-version: 38
spec-sha256: 2e5ae880b0f2b6357763f28a7016a21f1604797f79df9a8d75cd423ef5686f8e

- **Audit report.** `docs/audit/contract-faults-2026-12-21.md` covers the eight areas on `contracts/FlashLiquidator.sol`, the old live mainnet `0xeD36…C0Fa` (7,678 B, keccak `0xd2731761…cda47`) and Arbitrum `0x3183…D076` (13,436 B, keccak `0x85d0ff3d…cb52a`, unverified), read-only at chain 1 block 26,681,063 and Arbitrum block 535,460,175. Linked from `docs/INDEX.md`.
- **F1 fixed (High).** `liquidateRoute` and `execute` revoked a puller's allowance against `_activeProvider`, which every callback had already cleared to zero, so the revoke approved `address(0)` and the allowance stayed open if a puller took less than owed. Both now revoke against `provider = _providerOf(...)`: lines 1645/1654 and 1680/1689 (was 1647 and 1681). Regression from the old `RouteExecutor` at `d50f872` line 967.
- **F2 fixed (Low).** Legacy `liquidate` now refuses `debtToCover == 0` with `BadRoute` at line 1600, as `liquidateRoute` (1630) and `execute` (1666) already did.
- **F3 fixed (Low).** `_floor` (lines 711-720) returns the bps floor at line 713 when `minProfitUsd == 0` without reading the oracle or decimals; it reads them only when the USD floor is set (was `BadPrice` on a zero price even with the USD floor off).
- **F4 fixed (Medium-low, latent).** Solo deposits and approves `amount + 2` wei (`callFunction` line 1092, `_soloFlashLoan` line 1441) for Solo's par rounding; proven against `MockSolo`, not live Solo (mainnet Solo markets are marked not lendable).
- **Tests, red then green.** Five new forge tests: `testLiquidateRouteUnderPullingProviderLeavesNoAllowance`, `testLegacyLiquidateZeroDebtRefused`, `testRouteFloorWithoutUsdDoesNotReadTheOracle` (`UniversalLiquidation.t.sol`); `testUnderPullingProviderLeavesNoAllowanceAfterExecute`, `testSoloRepaymentCarriesTheRoundingHeadroom` (`RouteExecutorProviders.t.sol`). Red on `3e4c32f`: 5 failed (allowance outlived the route x2, call was accepted, BadPrice(), Undercollateralized account). Green after the fixes: 5 passed.
- **Prose and numbers.** Euler hook comment (lines 216-222) and spec row 6 `fee` now say a hooked or unreadable-hook vault is accepted (D1); `docs/REFERENCE.md` regenerated. Spec `universalCodeBytes` 19,763 and `callbackModuleCodeBytes` 23,533; creation code 45,042 B, initcode 45,266 B; `tests/deploy-universal.test.ts` expects the 45,042-byte creation code.
- **Plan (part 1).** `docs/UNIVERSAL-DEPLOY-PLAN.md` had 0 occurrences and 0 history of `UniversalExecutor`, `setLender` and `setAllowedCall`; m247 added the Names (m247 check) note, a `setProviderEnabled` row 1a, and Step 0a (rebuild the new bytecode before any deploy). Noted in section 11 of `docs/audit/universal-deploy-plan-vs-source-2026-12-21.md`.
- **No deploy, no transaction, no key.** The four fixes change the bytecode of `FlashLiquidator` and `UniversalCallbacks`; no constructor argument or ABI changed. The live mainnet `0xeD36…C0Fa` and Arbitrum `0x3183…D076` are unchanged and need no action from this session.

## 2026-12-21 - One universal contract for every EVM chain: 18 lender families, V3/V4 liquidation, per-chain settings, deploy plan (spec version 38)

spec-version: 38
spec-sha256: 89df61bbfcc346eada5f215728a0149f75393f4463b288e9c7b9bc2c722fcb81

- **One source for every EVM chain.** `contracts/FlashLiquidator.sol` (2,065 lines) now holds `UniversalLiquidatorBase` (abstract), `FlashLiquidator` (the deployable front door) and `UniversalCallbacks` (deployed by the constructor, called by `delegatecall`, a direct call reverts `NotSelf`). `RouteExecutorBase`, `RouteCallbacks` and `RouteExecutor` are retired. `UniversalCallbacks` stays a separate deployed contract for one reason: EIP-170. Measured with `forge build --sizes` (optimizer 200 runs, solc 0.8.26): `FlashLiquidator` runtime 19,747 B (initcode 45,009 B, margin 4,829 B), `UniversalCallbacks` runtime 23,516 B (initcode 24,297 B, margin 1,060 B). The 18 lender families that used to live only in the non-deployed route code now fund the liquidator itself.
- **Three entry points, same guards.** All are `nonReentrant onlyKeeper`, refuse while paused, check deadline, gas cap and `maxLoan` before any loan, and pay profit only to the immutable cold owner `0xbdf5cC5F73e81E5BE2d495f04BAc1A864372407a`; `rescueToken`/`rescueETH` work while paused; the 10 bps default rule and lenient lender acceptance are unchanged. `liquidate(Params)` is the legacy live ABI (Balancer V2, packed V3 path). `liquidateRoute(LiquidationRoute)` is new: any enabled provider id 1 to 18 funds it, Aave `liquidationCall` repays the borrower, and seized collateral is swapped back to the debt asset through V3 or V4 legs. `execute(Route)` is the 18-provider route. The constructor keeps the live 7 arguments `(owner_, operator_, vault_, pool_, router_, oracle_, minProfitBps_)`; it deploys the module and seeds `swapTargetAllowed[router] = true`.
- **Per-chain settings at deploy or init, not code.** `configureUniversal(ChainSettings)` is owner-only and one-time (`AlreadyConfigured`): morpho, poolManager, v3Factory, weth, swapFee (must be 100/500/3000/10000), provider ids 1 to 18 (non-empty, else `UnknownProvider`), seeds `swapTargetAllowed[poolManager] = true`; `setProviderEnabled(id, bool)` afterwards; an unconfigured or disabled provider reverts `ProviderNotEnabled` before any loan. New checked files `config/chains/ethereum.json`, `base.json`, `arbitrum.json` (schema `universal-liquidator-chain-config/1`): owner, operator, Aave Pool, Balancer V2 Vault, SwapRouter02, oracle, WETH, USDC, V3 factory, Morpho, V4 PoolManager, swapFee 500, enabled provider ids with 18-row code evidence, `maxGasPriceWei` 50 gwei, `maxLoan` WETH/USDC at the $5,000,000 policy cap from the oracle price, and the WETH/USDC 0.05% pool. Every value carries source, block, RPC and read time: Ethereum block 26,678,256 at 2026-12-21T10:47:52Z (17 ids; 9 absent), Base block 73,298,514 at 10:47:58Z (10 ids), Arbitrum block 535,337,098 at 10:48:02Z (5 ids; morpho and poolManager are labelled candidates and provider 14 stays off). Gate `npm run check:chains` (`scripts/chains-config-check.ts`) checks them offline against `src/chains.ts` and the spec, EIP-55 checksums, the cold owner and hot operator, provider evidence and the BigInt cap formula.
- **The two open liquidation contracts.** UNI-06 (Uniswap V4 inaccessible from the liquidator) is closed: `liquidateRoute` swaps through V4 legs inside the PoolManager `unlockCallback` after `setAllowedV4Pool`; unit tests `testLiquidateRouteV4LegReachesPoolManager` and `testV4LegRefusedWhenKeyNotAllowed`; no live PoolManager fork test was run. COM-05 (Comet has no `flashLoan`) is marked `not-needed` with proof in `docs/LIQUIDATION.md`: no contract can add a flash-loan entry point to Comet, and `testForkCompoundCometHasNoFlashLoan` proves the absence on the mainnet fork. `scripts/liquidation-check.mjs` now accepts `internal` provider constants, the `not-needed` status (with the NOT NEEDED proof required in its open-table row) and prints 48 requirements (47 met, 0 open, 1 not-needed), 18 provider ids.
- **Prepare-only deploy plan.** `scripts/deploy-universal.ts` (`npm run deploy:universal -- --chain ethereum|base|arbitrum`) reads the chain config, the artifact and the spec, refuses on any missing guard input (config file, artifact, a named function, the 7-input constructor, bytecode, spec paths, caps, providers, constructor addresses; Arbitrum candidates until `--accept-candidates`), and prints the constructor call, the ordered owner calls (`configureUniversal`, `setMaxGasPrice`, `setMaxLoan` per asset, `setSwapTarget` confirms, `setAllowedPool`, `setAllowedV4Pool`, the 16 built `setPathAllowed` paths, `setOperator`), the Etherscan verification step and the readiness re-run. Ownership needs no call (`owner` is immutable). It reads no key, signs nothing, sends nothing and calls no RPC. `docs/UNIVERSAL-DEPLOY-PLAN.md` holds the same plan with per-chain values.
- **Spec, ABI, keeper wiring and docs.** Spec version 38: `contract.abi` is the universal artifact (60 functions, 15 events, 45 errors), `providers` has 18 rows, `providerErrors` and the separate router artifact are removed, `numbers.universalCodeBytes` 19,747 and `numbers.callbackModuleCodeBytes` 23,516, six new doc addresses. `src/spec.ts` renders repeated function heading slugs with an `(overload N)` suffix (the two `executeOperation` callbacks). `docs/REFERENCE.md` and `docs/ERRORS.md` regenerated. `src/abi.ts`, `src/readiness.ts` (45 errors), `src/route-encode.ts` (PROVIDER ids 1 to 18; `uniswap-v4` is id 14), `src/prepared.ts` positional tuple helper, `scripts/deploy.ts` single universal artifact (`--route-executor`, `ROUTE_WIRING`, `ROUTE_ARTIFACT` removed), `scripts/ensure-contract-artifact.mjs`, `scripts/fork-mainnet.ts`, `scripts/preflight.ts`, `scripts/rehearse-first-send.ts`, `.github/workflows/deploy.yml` (single universal target) updated. New docs `docs/UNIVERSAL-CONTRACT.md` (inventory of every contract and contract-like file with size and live state, what merged, why `UniversalCallbacks` stays separate, per-chain settings, the built and NOT NEEDED items, what Solana would need as its own program) and `docs/UNIVERSAL-DEPLOY-PLAN.md`; `docs/LIQUIDATION.md`, `docs/INDEX.md`, `docs/RUNBOOK.md`, `contracts/AGENTS.md`, `docs/NAMES.md`, `README.md` map, `docs/PROVIDER-AUDIT.md`, `docs/SECURITY.md`, `docs/SYSTEM-MAP.md`, `docs/MAINNET-DEPLOY.md`, `docs/MAKE-A-TRADE.md`, `docs/POOL-SEARCH.md`, `docs/flash-lender-conformance.md`, `docs/MAINNET-GO-NO-GO.md`, `criticality.json`, `docs/CRITICALITY.md`, `scripts/layout-check.mjs` (root allowlist gains `config`) updated.
- **Tests and red proofs.** New `contracts/test/UniversalLiquidation.t.sol`: 35 tests; new `contracts/test/UniversalLiquidation.fork.t.sol`: 1 mainnet fork test (real Balancer V2 flash loan, real SwapRouter02 V3 swap, profit to the owner). 12 guard mutations each turned their test red and were restored green (35 passed after restore, source sha256 matched); rows in `docs/TEST-RED-PROOFS.md` (226 guard proofs) and the count in `docs/INDEX.md`. New TS tests `tests/chains-config.test.ts` (23 tests) and `tests/deploy-universal.test.ts` (17 tests). Migrated for the tuple ABI and the 18-id provider map: `tests/prepared.test.ts` (19 tests; `liquidateArgs` helper), `tests/debt.test.ts` (Uniswap V4 is provider 14), `tests/keeper-send-ledger.test.ts` (the `simulateContract` mock reads the positional tuple), `tests/operator-rotation.test.ts` and `tests/owner-key.test.ts` (the two plan/deploy scripts name owner calls but hold no owner signer). Migrated contract tests: `contracts/test/{FlashLiquidator,FlashLiquidator.fork,CloseFactor.fork,LenderConformance.fork,LenderConformanceMainnet.fork,Properties,Properties.fork,RouteExecutor.fork,RouteExecutorProviders,RouteExecutorProviders.fork,UniversalLiquidation,UniversalLiquidation.fork}.t.sol` helpers, `tests-audit/FlashLiquidator.audit.t.sol`, `tests/spec-check.test.ts`, `tests/readiness-gates.test.ts`, `tests/route-encode.test.ts`, `tests/contract-artifact.test.ts`.
- **Gates (offline, this commit).** `forge build` exit 0 with warnings as errors; `forge lint` exit 0; `forge test` exit 0: 107 passed, 0 failed, 31 skipped (15 suites); `FOUNDRY_TEST=tests-audit forge test` exit 0: 125 passed, 0 failed, 31 skipped (16 suites). Earlier in this change on the same source: `LenderConformanceMainnet.fork.t.sol` 19 passed with `FORK_RPC_URL=https://ethereum-rpc.publicnode.com`, `UniversalLiquidation.fork.t.sol` 1 passed on the mainnet fork, Base fork suites 2+7+7+3+3+2+16 passed with `PairQuotes.fork.t.sol` 2 passed and 1 failed `testForkEveryPlannedExitQuotesAtLeastTheBonus` (market-dependent quote, file names the contract zero times). `npm run check:liquidation` exit 0 (48 requirements: 47 met, 0 open, 1 not-needed); `npm run check:chains` exit 0 (3 chains); `npm run check:spec` exit 0 (spec-version 38); `npm run check:docs` exit 0; `npm run check:layout` exit 0; `npm run check:workflows` exit 0; `npm run check:contracts` exit 0; `npm run check:strict` exit 0 (211 reviewed degradations: 4 new `// strict:` markers on the two new scripts); `npm run integrity` exit 0 after `npm run integrity:sync`; `npm run criticality:sync` and `criticality OK`. Full gate: `npm run verify` exit 0, unit suite 2054 tests, 2054 pass, 0 fail, 0 skipped (2030 before the rebase onto the upstream 1inch and heartbeat commits); `test:relay` 15 pass; `test:contract` forge offline 107 pass, 31 skipped; `test:red`, `test:review`, `test:audit`, `test:balance`, `test:empty` pass.
- **No deploy, no send, no money move, no key value printed.** The live mainnet `FlashLiquidator` `0xeD36Fb8eb38804bf3E9685aeEc9190E36BDeC0Fa` (7,678 B), the Base history `0xb157626af1AFC4438222895540Fad665D97C807d` and the Arbitrum `RouteExecutor` `0x31837899Aa8e17a5EF802A17e86149216545D076` (13,436 B) are unchanged. The docs gate, `docs:gen`, `layout:sync` and `criticality:sync` were run after the last edit.

## 2026-12-21 - 24/7 hardening: Cloud Brain heartbeat, 10-minute dead-man and no restart cutoff (spec version 37)

spec-version: 37
spec-sha256: dfc3d381a70965b7124cee927ad9263965a5b508697519ac6f0285300bed8c8f

- **Off-host heartbeat.** `src/brain-heartbeat.ts` posts `{at, state}` to Cloud Brain `POST /_heartbeat` with `BRAIN_TOKEN` in the Authorization header, throttled to `BRAIN_HEARTBEAT_MS` (default 120000 ms), non-blocking and non-throwing, with the token scrubbed from every log and status field. The keeper calls it from the same pass that writes its local heartbeat. Tests: `tests/brain-heartbeat.test.ts` red exit 1 (module missing), green 11 pass 0 fail against a fake fetch and fake clock; `tests/import-secrets.test.ts` carries `BRAIN_TOKEN`. No live Cloud Brain POST ran in this workspace.
- **Dead-man window.** Cloud Brain adds a `*/5 * * * *` heartbeat-only cron beside the 15-minute brain tick and the hourly relay check; with the 300000 ms stale limit, an alert lands within 10 minutes of the last beat once the Worker is deployed. `cloud-brain/test/11-cron.test.ts` covers the new schedule. No deploy ran here (no `CLOUDFLARE_TOKEN`).
- **Restart limit.** `deploy/systemd/keeper.service` uses `StartLimitIntervalSec=0` with `Restart=always`, so systemd does not stop restarting after 12 crashes in an hour. `docs/RUNBOOK.md` and `docs/TERMUX.md` state the off-host window and that it alerts but does not restart a dead phone.

## 2026-12-21 - 1inch Business docs ingest, ONEINCH_API and read-only 1inch client (spec version 37)

spec-version: 37
spec-sha256: dfc3d381a70965b7124cee927ad9263965a5b508697519ac6f0285300bed8c8f

- **Docs ingest.** Read-only ingest of the 1inch Business docs under `docs/research/1inch-business-docs-2026-12-21.md` and `docs/research/1inch-claims-2026-12-21.md`: 30 pages ingested, 0 FAILED, 60 claims with value, source URL and America/Los_Angeles read date. Compared chains: Ethereum 1, Base 8453 and Arbitrum One 42161 are supported by Classic Swap, Intent Swap (Fusion), Spot Price, Gas Price and Orderbook. Rate limits and plans are recorded as written, including the difference between the subscriptions table (Free 60 per minute) and the support article and troubleshooting FAQ (1 RPS). No paid call, no send, no key printed.
- **Env name.** `ONEINCH_API` (Chenzo's exact spelling from his secret doc) is in `scripts/import-secrets.mjs`, `.env.example`, `docs/ENV-NAMES-2026-12-21.md`, `docs/KEYS.md`, `docs/NAMES.md`, `criticality.json` and the `AGENTS.md` integration registry. `tests/oneinch.test.ts` fails if the spelling drifts in any of those files or if the client reads another spelling.
- **Read-only client.** `src/oneinch.ts` exposes `oneInchConfigFromEnv`, `createOneInchClient`, `quote` (`GET /swap/v6.1/{chainId}/quote`) and `spotPrices` (`GET /price/v1.1/{chainId}/{tokens}`) on chains 1, 8453 and 42161. Bearer header only, no key in the URL, 1 request per second pacing by default, named `OneInchError` failures with the key scrubbed, and no sign or send path. Tests: `tests/oneinch.test.ts` red exit 1 (module missing) then green 11 pass 0 fail, against a fake fetch and fake clock; `tests/import-secrets.test.ts` carries `ONEINCH_API` and stayed green. No live keyed call ran in this workspace.

## 2026-12-21 - History-scan indicators and winning-contract gaps (spec version 37)

spec-version: 37
spec-sha256: dfc3d381a70965b7124cee927ad9263965a5b508697519ac6f0285300bed8c8f

- **Indicators from saved scans.** `scripts/history-indicators.mjs` reads the saved history scans and writes `data/discovery/history-indicators-2026-12-21.json` in the `public.chain_indicators` shape. Every row has samples from real data; wins, win_pct, revert_pct, median_net_usd and total_net_usd are null with a NOT MEASURED verdict because no keeper win/loss outcome exists in repo data files and Supabase is unreadable without a key. `tests/history-indicators.test.ts` failed with `0 !== null` when `wins: null` was mutated to `0` at 2026-12-21 10:53:28 UTC (test exit 1, 2 failed) and passed 2/2 after restore at 10:53:29 UTC (exit 0).
- **Winning contract scan.** `scripts/winning-contracts-scan.mjs` read LiquidationCall events over two recent Ethereum mainnet windows (100,000 blocks: 150 events, 36 contract winners; 72,001 busy blocks: 6,075 events, 1,812 txs, 170 winners) and saved `data/discovery/winning-contracts-2026-12-21*.json` with ranked winners, sample tx hashes and Etherscan source status. Top winners are unverified on Etherscan; 5 verified winners are compared with `contracts/FlashLiquidator.sol`, and the ranked gaps are batching, coinbase bribe from profit, on-chain retry, multi-provider liquidation funding and multi-router cascade.
- **Docs and fixture.** Added `docs/audit/history-scan-indicators-and-winning-contracts-2026-12-21.md`, its INDEX row, criticality entries and the tracked reconstruction `data/liquidation-scout/watch-near-end-2026-12-20.json` used by the crossing-eta test because the original state file is gitignored and absent. No send, money move, key print, Supabase write or key read.

## 2026-12-21 - Mainnet readiness fresh read, live-source gap and cap-error estimate guard (spec version 37)

spec-version: 37
spec-sha256: dfc3d381a70965b7124cee927ad9263965a5b508697519ac6f0285300bed8c8f

- **Fresh readiness read (chain 1, 2026-12-21 09:57 UTC, policy `a9214d25a13e`).** `npm run preflight` with the baked mainnet settings printed 35 PASS, 5 FAIL and ended `READINESS: FAIL 35/40 (policy a9214d25a13e)`, exit 1. The five fails are one cause: the cloud workspace `PRIVATE_KEY` resolves to the old operator `0xB2B33E9464c060aF8e6B95eaF77FE3954e7E13A0`, not the on-chain operator `0x7e0E77002DDb8482707086F9e3d97c8F9cd1350f`: `signer key`, `keeper funded`, `roles configured`, `signer is the contract operator`, `keeper authorised`. Only Chenzo can load the operator key on the phone; no repo code or config fix clears them. `status:mainnet` exit 0 printed the same five rows at block 26,678,011, 09:58:39 UTC; `npm run ready` exit 1 failed `signer`, `roles` and `FLASH_LIQUIDATOR` for the same signer.
- **Read-only chain state, 2026-12-21.** `0xeD36Fb8eb38804bf3E9685aeEc9190E36BDeC0Fa`: 7,678 bytes, hash `0xd27317611a102d5648e88f5ec59dbea449801357da64578054a886452adcda47`; `paused()` false; owner `0xbdf5cC5F73e81E5BE2d495f04BAc1A864372407a`; operator `0x7e0E77002DDb8482707086F9e3d97c8F9cd1350f`; `minProfitBps()` 10; `pending()` zero; router allowed as swap target; 15 of 16 built mainnet paths allowed, pending `weETH → WETH, 0.05%` (off by default, not a start blocker); profit goes to the immutable owner; admin setters refuse strangers with `NotOwner`; no on-chain `maxLoan` or `maxGasPrice` on the live code. Operator holds `0.00688166998509984` ETH (above the `0.005` floor), owner `0.000182879385719561` ETH.
- **Live source vs new source.** The live contract matches `docs/verification/flash-liquidator.standard-input.json` = git `d50f872` (7,678 bytes, 19 functions), not the new source at HEAD (9,266 bytes, 25 functions; `RouteCallbacks` 15,761 B and `RouteExecutor` 21,026 B not deployed). `node docs/verification/check-source.mjs` exits 1 today because the on-disk source changed; the standard input stays as the live source. A deploy would create a new `FlashLiquidator` with cap gates that start at zero (`GasCapUnset`, `CapUnset` until the owner calls `setMaxGasPrice` and `setMaxLoan` per asset), `rescueETH`, self-only `emitLiquidated`, the transient reentrancy lock, 8 new errors and 2 new events, zero allowed swap paths until the owner re-runs the path step, and separate `RouteExecutor`/`RouteCallbacks` owner setup. No deploy ran.
- **Readiness fix with red then green proof.** `operatorEstimateRow` in `src/readiness.ts` used to pass any contract-defined revert other than `NotOperator`, `Paused` and `DeadlineExpired`; under the new source a dry call refused by `GasCapUnset()`, `GasPriceAboveCap`, `CapUnset` or `AboveTradeCap` would have printed PASS. It now fails and names the contract error. `tests/readiness-checks.test.ts` (check 35) and `tests/readiness-gates.test.ts` add the failing cases: red exit 1, tests 73, pass 71, fail 2; green exit 0, tests 73, pass 73, fail 0. The live old contract still passes the row through Aave `HealthFactorNotBelowThreshold()` (`0x930bb771`), classified `protocol`. `npm run verify` exit 0 (unit suite 1990 tests, 1990 pass, 0 fail; `test:red` passed; `check:spec` OK; integrity drift 0); post-fix `preflight` at 10:22 UTC exit 1 still prints 35/40 with the same five rows and `status:mainnet` exit 0 reads block 26,678,133 with `FAIL 35/40`. `docs/TEST-RED-PROOFS.md` row 214, `docs/audit/mainnet-readiness-2026-12-21.md`, `docs/INDEX.md`, `docs/READINESS.md` row 35 and fresh-read note, `docs/READINESS-BLOCKERS.md` and `AGENTS.md` updated. No key value printed, no send, no money move, no contract change.

## 2026-12-21 - Lender expansion: eighteen flash providers wired per docs (spec version 37)

spec-version: 37
spec-sha256: dfc3d381a70965b7124cee927ad9263965a5b508697519ac6f0285300bed8c8f

- **Eighteen providers, lenient acceptance.** `RouteExecutor` now serves provider ids 1 to 18: Aave V3 simple and batch, Balancer V2 and V3, Morpho Blue, Euler V2, Spark, Uniswap V2/V3/V4, PancakeSwap V2/V3, Compound V3 Comet, Equalizer, dYdX Solo, Maker DssFlash, DODO and Fluid (Instadapp). Each id has its documented entry call, callback and repayment path. Euler hooked or unreadable-hook vaults are accepted, V2 pairs default to 30/25 bps, Spark reads size through `getReserveData`, DssFlash through `maxFlashLoan`, Fluid skips the provider-size pre-check, and Solo is enabled. `scripts/liquidation-check.mjs` and `docs/LIQUIDATION.md` now expect 18 ids and 48 requirements (46 met, 2 open).
- **Mainnet fork proof.** `contracts/test/LenderConformanceMainnet.fork.t.sol` ran on 2026-12-21 with `FORK_RPC_URL=https://ethereum-rpc.publicnode.com`: 19 tests passed. Fifteen families completed real zero-profit and positive-profit loans (ids 1, 2, 3, 4, 6, 7, 8, 11, 12, 13, 14, 15, 16, 17, 18). Proof tests replace silent skips: Compound V3 Comet has no `flashLoan`/`flashFee`/`maxFlashLoan` (open item COM-05), dYdX Solo has every market marked closing, Equalizer has no mainnet deployment, and every id refuses an unlisted provider address. Half 2 of the lender documentation list was absent from the repository and origin; official vendor documentation links recorded in `docs/LIQUIDATION.md` were used, and that gap is recorded in `docs/audit/lender-expansion-audit-2026-12-21.md`.
- **Contract audit and fixes.** The canonical file is split into `RouteExecutorBase`, `RouteCallbacks` and `RouteExecutor` (immutable module delegatecall) plus the standalone `FlashLiquidator`. Guards now cover on-chain and route loan caps, gas caps, owner-only rescue of ETH and tokens while paused, pause at front door and in every callback, transient EIP-1153 reentrancy locks and transient pending-unlock binding, active-provider clearing and missing-callback refusal. Profit goes only to the owner. Each fix has a money test proven red on a temporary mutation and then green after restore; no guard was weakened and no lint suppression was added.
- **Spec and ABI refresh (spec version 37).** `spec/keeper.spec.json` takes the refreshed FlashLiquidator ABI (62 entries) with the six new functions (`emitLiquidated`, `rescueETH`, `setMaxLoan`, `setMaxGasPrice`, `maxLoan`, `maxGasPrice`) and eight new FlashLiquidator errors documented, and `providerErrors` drops the removed `HookConfigured` and `HookUnreadable` while adding the six new executor errors. `src/abi.ts` and `src/readiness.ts` follow the artifact, so `docs/REFERENCE.md` and `docs/ERRORS.md` regenerate with no drift.
- **Checks and sizes.** `forge build --force` exit 0 with 0 warnings under `deny = "warnings"`; `forge lint` exit 0 with 0 warnings; `forge test` 72 passed, 0 failed, 30 skipped; `FOUNDRY_TEST=tests-audit forge test` 90 passed, 0 failed, 30 skipped. `forge build --sizes`: `FlashLiquidator` 9,266 B runtime / 10,010 B initcode, `RouteCallbacks` 15,761 B / 16,751 B, `RouteExecutor` 21,026 B / 39,013 B. `docs/PROVIDER-AUDIT.md`, `docs/audit/lender-expansion-audit-2026-12-21.md`, `docs/INDEX.md`, `contracts/AGENTS.md`, `criticality.json` and generated maps were updated. No deploy, send or money move.

## 2026-12-21 - Secret names read Chenzo's exact spellings (spec version 36)
## 2026-12-22 - Relay GET /errors added to the live Worker source, deploy blocked on missing env names (m262, spec version 36)

spec-version: 36
spec-sha256: 3491e7a6b2e9dd05d675b083791b3dda126db6e789882ba50b1c9d3ac36def74

- **Primary names.** `aave-keeper-base` now reads `OPERATER_OF_KEEPER_PRIVATE_KEY`, `RELAY_KEEPER_TOKEN`, `SUPABASE_SECRET_KEY`, `OWNER_WALLET`, `OWNER_PRIVATE_KEY`, `ETHERSCAN_API_KEY`, `CLOUDFLARE_API_TOKEN`, `CLOUDFLARE_ACC_ID` and `SERVICE_ROLE_KEY` as primary names, keeping old names only as fallbacks where safe. `chronos-console` adds a central alias resolver in `ingest/chronos-console/lib/config.cjs` for `ARB_ONE_RPC`, `ARB_ONE_WSS`, `SOL_RPC`, `SUPABASE_SECRET_KEY` and `SUPABASE_PUBLISHABLE_KEY`, updates edge-function key reads and tooling. Column, table and ABI names are unchanged. No sends, no money, no contract changes, no live Supabase writes, no key printed.
- **Tests.** New `tests/env-names.test.ts` and `cloud-brain/test/14-env-names.test.ts`: red run exit 1 with 5 tests / 1 pass / 4 fail; green run exit 0 with 9 tests / 0 fail. Targeted existing tests passed 158/158. Four pre-existing npm test failures still stand (`tests/rule-gate.test.ts`, `tests/startup.test.ts`, two in `tests/watch-mainnet-output.test.ts`).
- **Docs.** Old-to-new table is `docs/ENV-NAMES-2026-12-21.md`; `docs/INDEX.md` links it. Supabase Parts 2 and 3 remain blocked by the missing workspace Supabase secret.
- **Bulk secret import.** `scripts/import-secrets.mjs` (`npm run secrets:import:all`) loads many keys from one text document into `~/.config/aave-keeper/secrets.env` and `cloudflare.env`, updates existing names in place, appends new ones, keeps file order, writes mode 600, reports names and ADDED/UPDATED/UNCHANGED/IGNORED only, and refuses missing, empty, zero-recognised or invalid values before any write. `tests/import-secrets.test.ts` proved red 0 pass / 7 fail, then green 7 pass. `docs/RUNBOOK.md` gives the PHONE (Termux) one-line command. The four pre-existing `npm test` failures still stand. No sends, no money, no contract changes, no live Supabase writes, no key printed.
- **Live relay source.** `vinnieboy707/honeycomb-mcp-server` `relay-worker/src/index.js` now carries read-only `GET /errors?since=<ISO>` (commit `010c535`). It returns `public.error_log` rows newer than `since`, newest first, with a `public.cell_log` fallback only on a missing table. Every existing route stays in place; the relay gate ran all 16 checks and exited 0.
- **Faults fixed.** m260 read `order=ts.asc` (oldest first); both the reference module and the live route now use `order=ts.desc`. m260 named the bearer secret `RELAY_KEEPER_TOKEN`; the live relay uses `RELAY_TOKEN`, and both the reference module and live route now check `RELAY_TOKEN`. The relay Worker policy now documents its one read-only Supabase key use for `GET /errors`, which sends GET only, writes nothing and redacts the key. Sources and California read time are in [ERROR-LADDERS.md](ERROR-LADDERS.md#m262-live-relay-faults-and-fixes) and [CLOUDFLARE.md](CLOUDFLARE.md).
- **Red and green.** `relay-worker/test/errors-route.test.mjs`: order `ts.asc` red exit 1, auth with `RELAY_KEEPER_TOKEN` red exit 1, restored green exit 0 (18 pass). `tests/errors-route.test.ts`: order `ts.asc` red exit 1, auth with `RELAY_KEEPER_TOKEN` red exit 1, restored green exit 0 (8 pass).
- **Deploy not run.** This workspace has no `CLOUDFLARE_API_TOKEN` and no `RELAY_TOKEN`, so the Worker env could not be read and the deploy did not run. The live Worker answered `404` on `/errors` at 2026-12-21 19:03:49 PST. Chenzo must add `CLOUDFLARE_API_TOKEN` (and `CLOUDFLARE_ACC_ID` if needed) and `RELAY_TOKEN` in project Secrets, and confirm Worker env `SUPABASE_URL` plus a Supabase service key. No secret printed, no deploy, no money moved.

## 2026-12-22 - npm script audit, orphan gates wired and doc script check (m255, spec version 36)

spec-version: 36
spec-sha256: 3491e7a6b2e9dd05d675b083791b3dda126db6e789882ba50b1c9d3ac36def74

- **Orphan gates wired into verify.** `check:swallowed-errors`, `check:proof-register` and `check:runbook-lock` were defined but never run by `npm run verify`; they now run there. `check:posture` stays outside verify because it runs the gate set itself and writes `state/posture.json`; `check:queue-floor` and `solomon` need a Supabase key; `test:mutation` is a slow mutation run, not a verify gate.
- **New doc gate.** `npm run check:doc-scripts` (`scripts/doc-scripts-check.mjs`) fails when a doc names a script through `npm run` and `package.json` does not define it, including fenced blocks and `docs/` subdirectories. `tests/doc-scripts.test.ts` proves it red on a missing name and green on the live docs.
- **Scope.** Read-only audit and safe wiring only. No secret committed, no deploy and no money moved.

## 2026-12-22 - One error path, Solomon live and four severity ladders (m260, spec version 36)

spec-version: 36
spec-sha256: 3491e7a6b2e9dd05d675b083791b3dda126db6e789882ba50b1c9d3ac36def74

- **One error path.** `db/error_log_v1.sql` adds `public.error_log` with one schema; `src/error-log.mjs` is the only writer (`writeError`) and reader (`readErrorsSince`), with `public.cell_log` as the fallback only when `error_log` is missing. No project writes errors only to its own file.
- **Solomon.** `src/solomon.mjs` and `npm run solomon` read new error rows, write a fix lesson to `public.shared_lessons`, upsert `public.known_issues` with `solomon_feedback_ref`, and post to the Tier 1 board (`needs_help`, or `needs_approval` escalated to Tier 2 for critical or money/decision errors).
- **Relay route.** `deploy/relay/errors-route.js` adds read-only `GET /errors?since=<ISO>` with the `RELAY_KEEPER_TOKEN` bearer check and the `cell_log` fallback.
- **Ladders.** `src/ladders.mjs` holds one vocabulary: `error`, `success`, `money` and `decisions`, each from `info` to `solomon_review`, ending in `shared_lessons` and `known_issues`, with source and California read time on every lesson.
- **Gate.** `npm run check:error-ladders` fails on a dropped error row, a closed error with no lesson, a skipped rung, or a local-only error file; it is inside `npm run verify`. Tests: `tests/error-ladders.test.ts` and `tests/errors-route.test.ts`. No secret committed, no deploy and no money moved.

## 2026-12-20 - Cloudflare build: Cron Triggers, Workers KV and Durable Objects (m241, spec version 36)

spec-version: 36
spec-sha256: 3491e7a6b2e9dd05d675b083791b3dda126db6e789882ba50b1c9d3ac36def74

- **Cron Triggers.** `cloud-brain/wrangler.toml` now declares `*/15 * * * *` and `7 * * * *`. `cloud-brain/src/cron.ts` and `cloud-brain/src/heartbeat.ts` run the brain tick, the keeper heartbeat check (missing key, stale beyond 300,000 ms, future beyond 60,000 ms, corrupt value, KV read error and missing binding are each FAILED loudly) and the hourly relay check (only the live 401 refusal is OK; other status or network error is FAILED and alerts). `scheduled()` throws a redacted `FAILED: scheduled cron tick ...` error when the result is not ok, so a failed dependency is loud. Tests in `cloud-brain/test/11-cron.test.ts` use a fake clock: red exit 1, green exit 0 (8 pass).
- **Workers KV.** `KEEPER_KV` binding for namespace `2974d33f0a2046e7b26d4fc2d3991939`; one write path (`POST /_heartbeat` to `writeKeeperHeartbeat`) and one read path (`GET /api/heartbeat` to `readKeeperHeartbeat`) for key `keeper:heartbeat`. Hard throttle: `KV_MIN_WRITE_INTERVAL_MS = 120_000` and `KV_MAX_WRITES_PER_DAY = 720`, with last-write and UTC-day counters in Durable Object storage, updated only after a successful KV put. A faster write is skipped without a KV put; a full-day caller proves 720 writes and 720 throttled skips; a KV error is FAILED loudly, redacted, and does not advance the guard. Tests in `cloud-brain/test/12-heartbeat-kv.test.ts`: red exit 1, green exit 0 (11 pass).
- **Durable Objects.** `BrainState` gains `acquireSendLock`, `releaseSendLock`, `checkSendLock`, `alarm()` and a serialized promise queue; `cloud-brain/src/send-lock.ts` holds TTL 120,000 ms, `setAlarm(expiresAt)` on every acquire or renew, rollback when `setAlarm` fails, a stale takeover, an early alarm that only reschedules, and loud `SEND_LOCK_HELD`, `SEND_LOCK_LOST`, `SEND_LOCK_ALARM_FAILED` and `SEND_LOCK_STORAGE_FAILED` results. `POST /_lock` is bearer-authenticated in `BrainState.fetch`. Tests in `cloud-brain/test/13-send-lock.test.ts`: red exit 1, green exit 0 (7 pass).
- **Mutation and checks.** `cloud-brain/scripts/mutation-check.mjs` has 34 rules (7 new); `npm run brain:verify` exited 0 with 120 brain tests and 34 rules killed. The audit with exit codes, free-plan limits and deploy commands is `docs/audit/cloudflare-build-first-3-2026-12-20.md`. Deploy did not run: `CLOUDFLARE_TOKEN` is not set. No money, no send, no live Supabase write, no secret printed.

## 2026-12-20 - `check:spec` fix and example-address guard (m236, spec version 36)

spec-version: 36
spec-sha256: 3491e7a6b2e9dd05d675b083791b3dda126db6e789882ba50b1c9d3ac36def74

- **What was red.** On a clean worktree of `origin/main` at `e6987bd`, `npm run check:spec` exited 1 at 2026-12-20 09:47:42 PST with one problem: `docs/READINESS-BLOCKERS.md:58 names 0x000000000000000000000000000000000000dEaD, which is not in spec/keeper.spec.json`. The line is real readiness output for `a stranger is refused by liquidate`: `scripts/preflight.ts:84` defines `STRANGER` as that address and line 583 sends a read-only `eth_call` from it, with no key, to prove `liquidate` returns `NotOperator`.
- **The fix.** The spec is unchanged. `docs/READINESS-BLOCKERS.md` keeps the quoted output verbatim and adds one paragraph after the block marking `0x000000000000000000000000000000000000dEaD` as an example address, not ours, and why it is not in the spec. `checkAddresses` in `src/spec.ts` now exempts an unknown address only when a line in the same document names it with `example address` or `not our address`; `tests/spec-check.test.ts` adds the marked pass and unmarked fail cases.
- **Proof and checks.** Before: `check:spec` exit 1. After: exit 0 at 09:51:08 PST. Broken copy with the marker removed: exit 1; unmarked unknown address added: exit 1; old gate with the new tests: 3 fail, exit 1; restored: 29 pass, exit 0. Full clean-worktree check set and every exit code are in `docs/audit/m236-check-spec-fix-2026-12-20.md`. No send, key or live Supabase write was made.

## 2026-12-20 - Queue floor completion for q31 and env-layer check loading (m235, spec version 36)

spec-version: 36
spec-sha256: 3491e7a6b2e9dd05d675b083791b3dda126db6e789882ba50b1c9d3ac36def74

- **q31 live text.** `public.queue_rows` row `q31` in Supabase project `cgahfflzotplqsanetbb` was read at 2026-12-20 09:31:11 PST in state `queued`, with `next_action` saying `operator funded to 0.125 ETH`. Only `next_action` changed, to `operator funded to 0.005 ETH`, and state stayed `queued`. The update returned status 200 and the read-back at 09:34:32 PST matched. This finishes m232.
- **Queue floor check environment.** `scripts/queue-floor-check.mjs` now loads `SUPABASE_URL` or `NEXT_PUBLIC_SUPABASE_URL` and one Supabase key through the repo environment layers: real environment, then `~/.config/aave-keeper/secrets.env`, then `.env`, then `.env.example`. A missing URL or key prints one FAILED line naming every missing name and exits 1. The m233 strict fixes are kept. In this keyless workspace the live read does not run and the check is not green.
- **Live scan and checks.** All 1386 live rows were scanned. Wrong `0.125 ETH` floor rows fell from 1 (`q31`) to 0. Two other numbers are listed and not changed: `q01-keeper-repoint` says `fund operator with 118118330014900160 wei`, and `m101-a04-reconcile` says `gas 0.050618203 gwei` above `MAX_GAS_GWEI 0.05`. `npm run check:docs`, `npm run check:index`, `npm run typecheck` and `npm run check:strict` exited 0; `npm run check:queue-floor` exited 1 with the missing URL and key line. Evidence is in `docs/audit/m235-queue-floor-completion-2026-12-20.md`.

## 2026-12-20 - Attempt fee-ledger wiring for refusals and below-floor sends (m233, spec version 36)

spec-version: 36
spec-sha256: 3491e7a6b2e9dd05d675b083791b3dda126db6e789882ba50b1c9d3ac36def74

- **The change.** `src/keeper.ts` now calls `writeAttemptFeeLedger` (`src/fee-ledger.ts:94`) from the live send path. Before, m226 added the writer and m230 confirmed 0 call sites, so a refused or losing attempt wrote no fee-ledger row. `fileAttemptLedger` and `fileRefusedAttempt` file one `kind: 'other'` row off the keeper flow for every refusal that ends an attempt before a send: no wallet, payee unreadable, payout balance unreadable, simulated cap refusal, send path returned no hash, every `bidFor` refusal callback (base fee or ETH/USD, balance, contest, no profitable bid, caps), an unexpected base fee read failure, and `send_failed`. `persistAttempt` files the row when a sent trade nets below the floor: reverted, unconfirmed, or confirmed below-floor success. The row carries reason, route, size, gas, L1, flash fee, net (0 when no trade happened), floor (gas + L1 + 0.01 USD in 8 decimals), configured chain and UTC time. The confirmed successful path that calls `writeSendFeeLedger` is unchanged.
- **Failure containment.** The write is never awaited on the keeper flow, is tracked in `pending` for a clean stop, and a failed or throwing write is logged at error level as `attempt fee ledger write FAILED` and alerted as `attempt fee ledger write failed`; it never changes the decision. Paths left unwired are named in the audit: the duplicate-tick guard at `best === undefined || sending || inFlight...`, and the stale or rejected pre-signed and bundle fallbacks that continue to the fresh simulated bid.
- **Tests and red proofs.** `tests/keeper-send-ledger.test.ts` uses the scripted fake client and fake Supabase endpoint only. Red then green at 2026-12-20 09:14 PST: removing the payee refusal wiring exited 1 with `AssertionError: the refusal writes one attempt row`, restored green exit 0; removing the `persistAttempt` below-floor wiring exited 1 with `a reverted send writes exactly one attempt row` and `timed out waiting for the loud attempt-ledger failure`, restored green exit 0; replacing the writer with a synchronous throw exited 1 with `simulated ledger throw into keeper flow`, restored green exit 0. Two new tests prove a failing writer keeps a reverted send sent, keeps a refused send refused, and logs and alerts at error level. `tests/fee-ledger.test.ts` adds a direct `buildPublicAttemptFeeLedgerRow` test. No live send, key, RPC or Supabase write was made.
- **Checks and docs.** `node --import tsx --test` over the 15 related test files at 09:15:45 PST exited 0 with 202 pass and 0 fail; `npm run typecheck` exited 0; `npm run check:strict` exited 0; `tests/fee-ledger.test.ts` exited 0 with 7 pass. `docs/SCHEMAS.md` records the new callers and the refusal row id. `docs/INDEX.md` adds the m233 audit row and fixes the RUN-PHONE-LIVE row text so the layout gate sees its `docs/` path; `README.md`, `docs/NAMES.md`, `docs/CRITICALITY.md`, `data/api-map.json` and `docs/MAP.md` were refreshed by the layout, criticality and integrity sync commands. Full check status is in `docs/audit/m233-attempt-ledger-wiring-2026-12-20.md`.

## 2026-12-20 - Terminal pickup box for laptop and phone, with tracked terminal_pickup_v1 migration (m216, spec version 36)

spec-version: 36
spec-sha256: 3491e7a6b2e9dd05d675b083791b3dda126db6e789882ba50b1c9d3ac36def74

- **Pickup box.** `scripts/terminal-pickup.mjs` and `npm run terminal:pickup` run in the laptop terminal or phone Termux. The script reads `~/.config/freebuff-terminal/env` (mode 600, `SUPABASE_URL` and `SUPABASE_SERVICE_ROLE_KEY`), asks once with echo off when missing, writes the file mode 600, re-asks with `--reset-keys`, and never prints the key. It picks the device name `laptop` or `phone-termux` with the same rule as `device:report`, accepts `--device`, and claims one queued command for its own device through `public.terminal_claim`. It waits 3 seconds when no command is queued, runs the command with `bash -c` in the repo folder, has a 120 second timeout that kills the whole child process group and marks `timeout`, writes one `public.terminal_output` row with the exit code, output, `truncated`, the `device:report` block, start, finish and `duration_ms`, and updates the command row to `done`, `timeout` or `failed`. SIGINT stops cleanly after the current command. Long output keeps the first 4000 and last 8000 characters with the marker `...[truncated N characters]...` and sets `truncated` true. A failed run with no output still writes its row, exit code and status. Every printed line starts with `pickup: ` and names the device, command id, first 120 characters of the command and exit code.
- **Safety refusals and heartbeat.** Before running, the script refuses `rm -rf /`, `rm -rf /*`, `rm -rf $HOME`, `mkfs`, `dd` with `of=/dev/`, `shutdown`, `reboot`, `poweroff`, `halt`, `curl` or `wget` piped to `sh` or `bash`, `:(){`, and any command with a private key or text like `BEGIN ... PRIVATE KEY`. Each refusal writes status `refused`, `exit_code` null, one output row saying why, and a line in `~/.config/freebuff-terminal/refusals.log` with the time and first 200 characters. `--dry` claims and prints the command, records it refused with reason `dry run`, and runs nothing. A heartbeat row is written on start and every 60 seconds with the device block and `picked_total`; a failed heartbeat prints a loud `FAILED` line. Any network or Supabase error prints `FAILED` with the reason and retries every 10 seconds.
- **Migration.** The schema was applied to Supabase project `cgahfflzotplqsanetbb` as the tracked migration `terminal_pickup_v1` (version `20261220044907`) and is committed as `db/terminal_pickup_v1.sql`. It creates `public.terminal_commands`, `public.terminal_output`, `public.terminal_heartbeats`, `public.terminal_claim(text)`, and the `public.terminal_latest` view, enables row level security on all three tables with no public policies, and grants execute on the claim function to `service_role` only. Read-only checks after apply showed all four objects present, `terminal_claim` executable by `service_role` and not by `anon` or `authenticated`. No secret was read or printed, no transaction was sent, and no database row was written.
- **Docs and rules.** `docs/TERMINAL-PICKUP.md` gives the laptop and phone start lines with Machine tags, the config file, the three tables and view, the queue insert and `terminal_latest` read, the safety refusals, and the rule that a secret never goes in a command row. `AGENTS.md` adds the rule that every pushed command names its device and no secret is sent through the pickup box. `docs/INDEX.md`, `docs/RUNBOOK.md` and the generated README map, `docs/NAMES.md`, `docs/CRITICALITY.md`, `data/api-map.json` and `docs/MAP.md` are updated.
- **Tests and red then green.** `tests/terminal-pickup.test.ts` has 8 tests using an injected fake fetch and never the real project: deny list refuses every dangerous pattern and runs nothing, a safe command writes real output, truncation keeps head and tail with the marker and flag, timeout kills a long command and marks timeout, config mode 600 and no key printed, failed heartbeat prints FAILED, dry run claims and records refused without running, and device defaults and matching. Red run at 2026-12-20 04:52:32 UTC against the stub script exited 1 with 8 tests, 0 pass, 8 fail, every test failing with `Error: terminal-pickup is not implemented yet` (source `/tmp/m216-red.log`). After implementation at 04:55:07 UTC the same focused tests passed 8 of 8, exit 0 (source `/tmp/m216-green.log`). `docs/TEST-RED-PROOFS.md` now records 213 guard proofs.
- **Checks.** `npm test` exited 0 from 2026-12-20 04:59:14 to 05:02:54 UTC: 1921 tests, 247 suites, 1921 pass, 0 fail, 0 cancelled, 0 skipped (source `/tmp/m216-npmtest.log`). `npm run check:docs` exit 0 (74 documents); `npm run check:index` exit 0 (109 entries, 34 audit/profit documents); `npm run check:commands` exit 0 (161 command blocks in 128 documents, 59 machine-tagged blocks valid, 6 Termux-guarded scripts); `npm run check:strict` exit 0 (216 files plus 157 test files, 205 reviewed degradations); `npm run typecheck` exit 0; `npm run check:layout`, `npm run check:criticality`, `npm run check:loops`, `npm run check:agent-rules`, `npm run check:constants`, `npm run check:status`, `npm run check:spec` and `npm run integrity` exit 0 (0 contradictions, 0 dead exports, 0 drift, 0 untested). No real phone or laptop run was made from this workspace.

## 2026-12-19 - Machine labels for phone and laptop commands, device:report and Termux-only guards (m214, spec version 36)

spec-version: 36
spec-sha256: 3491e7a6b2e9dd05d675b083791b3dda126db6e789882ba50b1c9d3ac36def74

- **Two machines and the rule.** `docs/TERMINALS.md` adds the two-row table for LAPTOP (Ubuntu Terminal: GNOME Terminal on 24.04, Ptyxis on 25.10 and later, bash, apt and npm scripts, `Ctrl+Shift+V` or right-click Paste, no `pkg`, no `termux-api`, no `termux-wake-lock`) and PHONE (Termux: bash, `pkg install -y git nodejs-lts termux-api`, `termux-wake-lock`, home `/data/data/com.termux/files/home`, live keeper). It notes both shells understand `$HOME`, gives the one-line check `[ -n "$TERMUX_VERSION" ] && echo phone-termux || echo linux-terminal`, and links the GNOME Terminal copy-paste page and the Freebuff CLI docs. `AGENTS.md` now requires every terminal command given to Chenzo to name its machine, PHONE or LAPTOP, and forbids a Termux-only command without the PHONE tag. `docs/INDEX.md` and `docs/RUNBOOK.md` name the page and `device:report`.
- **Device report.** `scripts/device-report.mjs` and `npm run device:report` print `DEVICE: phone-termux` when `TERMUX_VERSION` is set or `PREFIX` contains `com.termux`, else `DEVICE: linux-terminal`, then host, user, shell, terminal app from `TERM_PROGRAM`, `TERM` and `XDG_CURRENT_DESKTOP` (`terminal app: unknown` when none is set), node version, repo path, git branch and short commit (`git: none` when unreadable), `keys: PRIVATE_KEY present|missing, KEEPER_WEBHOOK_URL present|missing, KEEPER_WEBHOOK_TOKEN present|missing` read from `~/.config/aave-keeper/secrets.env` and the repo `.env`, and `SUPABASE_URL present|missing`. It never prints a value and exits non-zero with `FAILED` when the repo path or git read fails.
- **Termux-only guards.** All six scripts under `deploy/termux/` (`finish-mainnet.sh`, `install-autostart.sh`, `install-boot.sh`, `install.sh`, `keeper-cli.sh`, `keeper-supervisor.sh`) now start with the Termux check and exit non-zero outside Termux with `This command is for PHONE (Termux) only. This machine is not Termux. See docs/TERMINALS.md.`. `scripts/command-line-check.mjs` checks every `deploy/termux/*.sh` and any npm script that uses `pkg`, `termux-api` or `termux-wake-lock` for the same first guard. The `pkg` and `termux-wake-lock` doc commands in `docs/START-HERE.md`, `docs/REBUILD.md` and `docs/TERMUX.md` carry the same inline guard. Existing finish-mainnet and keeper wrapper tests set `TERMUX_VERSION=1` to model the phone; the readiness flow is unchanged.
- **Machine tags.** Every fenced command block in `docs/START-HERE.md`, `docs/PHONE-COMPLETE-STEPS.md`, `docs/FREEBUFF-CLI.md`, `docs/REBUILD.md` and `docs/TERMUX.md` (59 command blocks) has one of `Machine: PHONE (Termux)`, `Machine: LAPTOP (Ubuntu Terminal)` or `Machine: BOTH (same command on either)` directly above its fence. `docs/START-HERE.md` adds the LAPTOP path with `sudo apt update && sudo apt install -y git nodejs npm`, git clone, `npm ci && npm run build` and read-only `status:mainnet`, with no `pkg`, and says plainly that the live keeper stays on the phone. The command gate and docs gate both fail on a missing tag or on `pkg install`, `termux-api` or `termux-wake-lock` under a tag other than PHONE.
- **Tests and red proofs.** `tests/terminals.test.ts` (7 tests) covers the device detection, the key present/missing lines with a fake value proved absent from stdout and stderr, the repo `.env` read, the git failure exit and `FAILED` line, all six script refusals, the missing-guard check for a fixture script and an npm script, and the missing-tag, wrong-tag and valid-tag doc fixtures. Red proofs on 2026-12-19 PST: (a) at 19:44:53 forced the device check to return false and the focused test exited 1 with `did not match /^DEVICE: phone-termux$/m`, restored sha256 `238c6b8e2232d286b3ae4c4eca325bc5f334e9b97df1ba1fd390ec6aac351923` and passed 1 of 1; (b) at 19:44:54 added a scratch leak of the temp-home secrets file and the focused test exited 1 with `stdout must never print the value fake-private-key-value-111`, restored the same sha256 and passed 1 of 1; (c) at 19:45:08 removed the guard from `deploy/termux/install.sh` and `check:commands` exited 1 with `deploy/termux/install.sh: missing the first Termux-only guard` while the refusal test exited 1 with `install.sh must print the exact Termux-only message`, restored sha256 `cf02771bc8b51362ae90d9054b6d6629ace4d7325e84b1f1a881282389682be5` and both passed; (d1) at 19:45:28 removed the tag above the first `docs/START-HERE.md` block and `check:commands` and `check:docs` exited 1 with `docs/START-HERE.md:11: command block has no Machine tag on the line above`, restored sha256 `864c41cc14c9ffd798af1099ddb980e7cb4d474cfa26e5f032352e6c5408249c` and passed; (d2) at 19:45:29 changed the `docs/REBUILD.md` `pkg` block tag to LAPTOP and both gates exited 1 with `docs/REBUILD.md:23: command block tagged "Machine: LAPTOP (Ubuntu Terminal)" (line 21) uses Termux-only "pkg install"`, restored sha256 `a07cf031a5103267006b2e4383c272d7638e0c4cd7c51abe3ea0d8ce61c93bf6`, and both gates passed.
- **Checks and generated files.** `npm run check:docs` exit 0 (73 documents); `npm run check:index` exit 0 (108 entries, 34 audit/profit docs); `npm run check:commands` exit 0 (159 command blocks in 127 documents, 59 machine-tagged blocks valid, 6 Termux-guarded scripts); `npm run check:strict` exit 0 (213 files plus 156 test files); `npm run typecheck` exit 0; `npm run check:layout`, `npm run check:criticality` and `npm run integrity` exit 0. `npm run status:page` rebuilt `docs/STATUS.md` (166 lines) for the shifted `docs/PHONE-COMPLETE-STEPS.md` proof lines on the rebased tree, and `npm run layout:sync`, `npm run criticality:sync` and `npm run integrity:sync` refreshed `README.md`, `docs/NAMES.md`, `docs/CRITICALITY.md`, `data/api-map.json` and `docs/MAP.md`. Rebasing onto m213 (`22b8b36`, `1e62ff3`) kept both the m213 finish fixes and the m214 machine work; full `npm test` on the final tree from 2026-12-19 19:57:08 to 20:01:03 PST: 1913 tests, 247 suites, 1913 pass, 0 fail. No secret was read or printed, no transaction was sent and no database row was written.

## 2026-12-19 - Linux laptop section for the Freebuff CLI guide, with command-drift guard (m212, spec version 36)

spec-version: 36
spec-sha256: 3491e7a6b2e9dd05d675b083791b3dda126db6e789882ba50b1c9d3ac36def74

- **The section.** `docs/FREEBUFF-CLI.md` now has a "Linux laptop: read-only pull, check and status" section: the one-line pull, conditional install, contract compile and read-only `status:mainnet` command; one line for each part; what a healthy chain read looks like (block and read time; the command prints UTC, so subtract 8 hours for PST); the rules 2, 4 and 7 policy files and `--trust-agents` reading `.agents/mcp.json` for Cloud Brain; what stays on the phone (operator key, PM2, readiness run, live keeper); the five-step self-check line that stops on the first failure and prints `FAILED: <step name>`; four failure fixes; and the Freebuff CLI docs link with `freebuff login` run inside the repo. `docs/INDEX.md` describes the new section.
- **Verified commands.** Every script in the section exists in `package.json`: `check:docs`, `check:index`, `check:commands`, `check:strict`, `test`, `compile:contract` and `status:mainnet`. Read-only `status:mainnet` ran at 2026-12-19 18:34:44 to 18:34:47 PST, exit 0, chain id 1 and block 26668630, read at 2026-12-20 02:34:45 UTC (2026-12-19 18:34:45 PST) from `https://ethereum-rpc.publicnode.com`, with readiness `FAIL 35/40` and five failing rows normal for a laptop with no key. A failed RPC read (`RPC_URL=https://127.0.0.1:1`) at 18:35:01 to 18:35:02 PST printed `FAILED` and exited 1. The alternate host fix line (`https://mainnet.gateway.tenderly.co`) answered at 18:35:02 to 18:35:06 PST with exit 0 and block 26668632.
- **The self-check.** The one-line five-step command exited 0 from 2026-12-19 18:40:41 to 18:44:17 PST: `npm run check:docs`, `npm run check:index`, `npm run check:commands` and `npm run check:strict` exited 0, and `npm test` ran 1901 tests in 247 suites: 1901 pass, 0 fail, 0 cancelled, 0 skipped. A scratch trailing whitespace line at 18:44:25 to 18:44:26 PST made `check:docs` fail; the same line printed `FAILED: check:docs`, stopped before `check:index`, and exited 1; restoring the guide to sha256 `f3ac12416e347d8857411b66e6a6ec486e095128108e11068a340e920fe7a79c` matched.
- **Guard and red proof.** `tests/freebuff-cli.test.ts` now checks the exact laptop status command, the exact self-check line and order, the login and trust lines, the required files and labels, and that every npm script named in the section exists in `package.json`; a fixture removes `check:strict` from the script map and expects the checker to report it. Real red proofs at 18:40:23 PST: removing the `check:commands` step from the guide made the test exit 1 with 4 pass, 1 fail; restoring the guide (sha256 matched) and removing `check:strict` from `package.json` made it exit 1 with 3 pass, 2 fail, including `package.json must keep the check:strict script named in the laptop section`; restoring `package.json` to sha256 `c28a58da70f21f38e613073c224a9d994ce4b459c1301edd63bc70d00dab2b50` matched and the test exited 0 with 5 pass, 0 fail at 18:40:24 PST.

## 2026-12-19 - finish reports saved value state and strips exported DEPLOY_KEY lines (m213, spec version 36)

spec-version: 36
spec-sha256: 3491e7a6b2e9dd05d675b083791b3dda126db6e789882ba50b1c9d3ac36def74

- **Saved value state and webhook URL.** `src/phone-finish.ts` now reports one clear line for each saved value in `~/.config/aave-keeper/secrets.env`: a valid saved operator key, relay token or http or https webhook URL is reused and named by `finish: using saved operator key for 0x7e0E...350f`, `finish: using saved relay token` or `finish: using saved relay webhook URL`. A saved `KEEPER_WEBHOOK_URL` that is present and valid is written back to the secret file instead of the fixed constant. A missing or not valid saved operator key, relay token or non-empty webhook URL is reported as missing or not valid with the reason and replaced with a prompt; a wrong saved key names the wrong address, and a missing webhook URL uses the fixed relay URL with a clear line. The saved-key lines no longer repeat the old `prompting for the operator key.` text.
- **Exported DEPLOY_KEY cleanup.** `extractDeployKeyLines` now matches active `DEPLOY_KEY=...` lines and `export DEPLOY_KEY=...` lines, including spaces around the key and `=`, in the repo `.env`, `~/.config/aave-keeper/secrets.env` and `~/.config/aave-keeper/.env`. Each moved line is kept verbatim in `<file>.deploy-key.bak` at mode 600, stripped from the live file, and the backup is never deleted and stays mode 600 on a second run. A `DEPLOY_KEY` value in the process environment still refuses before any prompt or write and names the parent shell as the source.
- **Red then green.** The new tests failed before the code fix: `tests/finish-mainnet.test.ts` exited 1 at 2026-12-19 19:08:41 PST with 44 tests, 34 pass, 10 fail (including `only the invalid saved webhook URL may be prompted` with `0 !== 1` and `.env must have no active DEPLOY_KEY line` with `true !== false`), and the standalone black-box harness with the real shell wrapper and a local fake RPC exited 1 at 19:10:40 PST with 3 tests, 0 pass, 3 fail. After the fix the same focused tests passed 44 of 44 at 19:14:50 PST and the harness passed 3 of 3 at 19:15:06 PST. Sources `/tmp/m213-red-repo.log`, `/tmp/m213/red.log`, `/tmp/m213-green2-repo.log` and `/tmp/m213/green2.log`.
- **Checks.** `npm test` exited 0 from 2026-12-19 19:25:07 to 19:28:57 PST: 1906 tests, 247 suites, 1906 pass, 0 fail, 0 cancelled, 0 skipped (source `/tmp/m213-npmtest2.log`). `npm run check:docs` exit 0 (72 documents); `npm run check:index` exit 0 (107 entries, 34 audit/profit documents); `npm run check:commands` exit 0 (154 command blocks in 126 documents); `npm run check:strict` exit 0 (205 reviewed degradations); `npm run integrity` exit 0 (0 contradictions, 0 drift, 0 untested); `npm run check:status` exit 0 (166 lines). No real secret was read or printed, no transaction was sent and no database row was written.

## 2026-12-19 - refresh stale watch-mainnet snapshot to block 26,668,493 (m211, spec version 36)

spec-version: 36
spec-sha256: 3491e7a6b2e9dd05d675b083791b3dda126db6e789882ba50b1c9d3ac36def74

- **Which file was stale.** The failing guard was `tests/watch-mainnet-output.test.ts`, "the watch output block is not older than the newest report of it". `jobs/watch-mainnet/last.json` held block `26667857`, read at `2026-12-19T23:59:36.720Z` (2026-12-19 15:59:36 PST), from commit `f44d7fe`. The m207 report `docs/profit/first-liquidation-net-2026-12-19.md:85` measured the same 95-account watchlist at block `26668138`, stamped 2026-12-19 16:55:59 PST, in commit `a009343`. The report is newer and its watchlist read is recorded there (95 checked, 95 read, 0 failed, 22 hot, 0 at or below 1.00). So the committed watch snapshot was stale data; the test was left strict. No test was weakened and no block number was hand-edited.
- **The refresh.** Ran `node scripts/liquidation-watch.mjs` (read-only, no key, no signing) at 2026-12-19 18:07:05 to 18:07:06 PST, exit 0. It wrote `jobs/watch-mainnet/last.json` through `src/watch-output.mjs`: block `26668493` and `readAt` `2026-12-20T02:07:06.735Z` (2026-12-19 18:07:06 PST) at `jobs/watch-mainnet/last.json:12-13`, hosts `https://ethereum-rpc.publicnode.com` and `https://mainnet.gateway.tenderly.co` at lines 15-16, source `scripts/liquidation-watch.mjs`, watchlist `data/liquidation-scout/watchlist.json` at block 26645822. Counts at lines 20-26: 95 checked, 95 read, 0 failed, 89 with debt, 6 zero debt, 22 hot, 0 at or below 1.00; nearest health `1.000663` in the first accounts row (line 31). The refreshed block is 636 blocks newer than the old snapshot and 355 blocks newer than the m207 report block.
- **Status page.** `npm run status:page` at 2026-12-19 18:07:13 PST rebuilt `docs/STATUS.md` (153 lines): newest chain read 2026-12-19 18:07:06 PST at block 26,668,493; watch healthy with 95 checked, 95 read, 0 failed, 22 hot and 0 at or below 1.00; nearest tracked account health 1.000663. `npm run check:status` exit 0.
- **Red then green.** Before the refresh, `node --import tsx --test tests/watch-mainnet-output.test.ts` at 2026-12-19 18:06:53 PST exited 1 with 3 pass, 1 fail: `AssertionError [ERR_ASSERTION]: jobs/watch-mainnet/last.json block 26667857 is older than the newest report block 26668138 at docs/profit/first-liquidation-net-2026-12-19.md:85`. After the refresh and status rebuild, the same test at 2026-12-19 18:07:13 PST exited 0 with 4 pass, 0 fail.
- **Checks.** `npm test` exited 0 from 2026-12-19 18:07:56 to 18:11:50 PST: 1888 tests, 247 suites, 1888 pass, 0 fail, 0 cancelled, 0 skipped. `npm run check:docs` exit 0 (72 documents); `npm run check:index` exit 0 (105 entries, 32 audit/profit docs); `npm run check:commands` exit 0 (147 command blocks in 124 documents); `npm run check:layout` exit 0; `npm run check:criticality` exit 0 (458 entries); `npm run check:status` exit 0 (153 lines). No secret was read or printed, no transaction was sent and no database row was written.

## 2026-12-19 - finish reuses saved operator key and relay token and cleans DEPLOY_KEY files (m208, spec version 36)

spec-version: 36
spec-sha256: 3491e7a6b2e9dd05d675b083791b3dda126db6e789882ba50b1c9d3ac36def74

- **Saved keys and token.** `src/phone-finish.ts` now reads the saved secrets text before the live prompts. When the saved `PRIVATE_KEY` parses and controls operator `0x7e0E77002DDb8482707086F9e3d97c8F9cd1350f` and the saved `KEEPER_WEBHOOK_TOKEN` and `KEEPER_WEBHOOK_URL` are non-empty with a token that has no whitespace, it skips both hidden prompts and prints one plain line for each reused value without printing the value: `finish: using saved operator key for 0x7e0E...350f` and `finish: using saved relay token`. A missing or invalid saved value prompts only for that value; a saved key that controls another address is refused as a saved value and prompts only for the operator key. `RESET_KEYS=1` or `--reset-keys` forces both prompts again. The operator address check, mode 600 write and no-secret-print rule stay in force. `deploy/termux/finish-mainnet.sh` accepts no argument or exactly `--reset-keys` (which exports `RESET_KEYS=1`) and exits 2 for any other argument.
- **DEPLOY_KEY source and cleanup.** The finisher refuses before any prompt, write or send when `DEPLOY_KEY` is set in the parent process environment, naming the exact source: `finish: DEPLOY_KEY is still set in the process environment (source: the parent shell). The finisher did not touch ~/.bashrc or ~/.profile. Remove DEPLOY_KEY from the shell (or run with env -u DEPLOY_KEY) and run again. Nothing was sent and nothing was written.` The finisher never edits `~/.bashrc` or `~/.profile`. When the keys are saved and `DEPLOY_KEY` sits in a keeper env file (the repo `.env`, `~/.config/aave-keeper/secrets.env` or `~/.config/aave-keeper/.env`), `scripts/finish-mainnet.ts` moves each active `DEPLOY_KEY` line to `<file>.deploy-key.bak` at mode 600, strips it from the live file, prints one line naming the source file and backup, never prints the value, and continues. `*.deploy-key.bak` is added to `.gitignore`.
- **Tests and red then green.** `tests/finish-mainnet.test.ts` adds the 8 branch tests for saved key and token reuse, missing operator key, missing relay token, wrong saved key refusal, `RESET_KEYS=1`, DEPLOY_KEY backup and strip, process env DEPLOY_KEY refusal and wrapper arguments, plus 4 direct helper tests. Eight guard breaks ran from 17:24:14 to 17:24:40 PST on 2026-12-19 (log `/tmp/m208-redproof-output.log`): each red run exited 1 and each restore matched the original SHA-256 before the green rerun exited 0. `docs/TEST-RED-PROOFS.md` now records 210 guard proofs and `docs/INDEX.md` links the new audit record [docs/audit/m208-saved-finish-keys-2026-12-19.md](audit/m208-saved-finish-keys-2026-12-19.md). Focused finish and doc tests passed 66 of 66, exit 0 from 17:54:50 to 17:55:21 PST (source `/tmp/m208-final-focused.log`).
- **Docs and generated files.** `docs/PHONE-COMPLETE-STEPS.md` names main tip `163c64a96c08a6c5fba7ac48ceeef16ac3e4516d` beside the unchanged live one-line command, shows the two saved output lines, gives the one-line reset command `cd "$HOME/aave-keeper-base" && git pull --ff-only && RESET_KEYS=1 LIVE=1 RPC_URL=https://ethereum-rpc.publicnode.com bash deploy/termux/finish-mainnet.sh && npm run keeper:alive`, and states the DEPLOY_KEY backup and refusal rules. `scripts/status.mjs`, `docs/STATUS.md` (163 lines), `docs/phone-finish.html` and `tests/doc-constants.test.ts` follow. Three catch reason comments moved `strictness.json` `reviewedDegradations` from 201 to 204. Read-only `npm run watch:mainnet` refreshed `jobs/watch-mainnet/last.json` at 17:35:34 to 17:35:35 PST at block 26668335 (95 checked, 22 at or under 1.02, 0 failed, 0 below 1.00; source `/tmp/m208-watch.log`). `npm run integrity:sync`, `npm run criticality:sync` and `npm run layout:sync` refreshed `data/api-map.json`, `docs/MAP.md`, `docs/CRITICALITY.md` and `docs/NAMES.md`.
- **Checks.** `npm run verify` exited 0 from 17:44:06 to 17:48:10 PST on 2026-12-19 (source `/tmp/m208-verify4.log`): unit 1896 tests, 1896 pass, 0 fail; relay 15 pass, 0 fail; balance 16 pass, 0 fail; strict 212 files plus 154 test files, 0 silent catches, 31 counted test doubles, 204 reviewed degradations; docs 71 documents; index 105 entries, 33 audit/profit docs; status 163 lines; constants 16 claims; criticality 457 entries; spec version 36; integrity 0 contradictions, 0 dead exports, 0 drift, 0 untested; layout OK; security hygiene 7 warnings. The live catalog was not run because `SUPABASE_URL` and `SUPABASE_SECRET_KEY` were not both set. No real secret was read or printed, no transaction was sent and no database row was written.
- **Rebase on m210 and final verify.** After rebasing on m210 commit `13f2678caae6123e5f053c7804506e5a29914648`, the incoming `tests/freebuff-cli.test.ts` failed `check:loops` because it tests repository config and docs and imports no `src` module. It was added to `SCRIPT_GATES` in `scripts/loops-check.ts`, and `npm run integrity:sync` refreshed `data/api-map.json` and `docs/MAP.md`. Final `npm run verify` exited 0 on the rebased tree from 18:11:56 to 18:16:25 PST on 2026-12-19 (source `/tmp/m208-verify-rebased2.log`): unit 1900 tests, 1900 pass, 0 fail; relay 15 pass; balance 16 pass; strict 212 files plus 155 test files, 204 reviewed degradations; loops OK; docs 72 documents; index 106 entries, 33 audit/profit docs; status 163 lines; constants 16 claims; criticality 458 entries; spec version 36; layout OK; integrity 0 contradictions, 0 dead exports, 0 drift, 0 untested. No real secret was read or printed, no transaction was sent and no database row was written.

## 2026-12-19 - Freebuff CLI ready: MCP file, CLI guide and config-gates guard (m210, spec version 36)

spec-version: 36
spec-sha256: 3491e7a6b2e9dd05d675b083791b3dda126db6e789882ba50b1c9d3ac36def74

- **The CLI file.** The Freebuff CLI docs name `.agents/mcp.json` as the project MCP file, not a root `mcp.json`; they were read at 2026-12-19 17:20 PST along with the MCP servers and project rules pages at 17:24 PST. The new `.agents/mcp.json` defines one remote HTTP server, `honeycomb-cloud-brain`, at `https://honeycomb-cloud-brain.chronos707.workers.dev/mcp`, with `Authorization: Bearer $BRAIN_TOKEN` read from the shell. The URL is recorded in `cloud-brain/DEPLOY.md:48-49` and `cloud-brain/README.md:11,22,25`. A read-only GET to `/api/status` and to `/mcp` returned HTTP 404 at 2026-12-19 17:28:07 PST, so the Worker is not deployed yet. No public tunnel URL for the Honeycomb mindstate MCP is recorded in this repository; `docs/skills/CLOUD-RESOURCES.md:42-45` keeps it in the assistant folder, so it is not wired and the guide names the one step that supplies it. The relay is live (GET `/keeper` without a token returned HTTP 401 at 17:28:07 PST) and ntfy is a notification service, so neither is an MCP entry.
- **The guide.** `docs/FREEBUFF-CLI.md` says what the CLI is, what the docs say about `AGENTS.md`, `.agents/config.json`, `.agents/mcp.json`, `--trust-agents`, skills and the absent `doctor` command, the one-line commands (`npm install -g freebuff`, `freebuff login`, `cd "$HOME/aave-keeper-base" && freebuff --trust-agents`, `freebuff --version`), and which integrations are live or missing a URL or a secret. `docs/INDEX.md` links the page. The `.agents/config.json` gates match the real `package.json` scripts, the three tsconfig files and the `finalPass` commands; no drift was found. `AGENTS.md` is the one instruction file at 21,864 characters, under the 64,000 character cap.
- **The guard.** `tests/freebuff-cli.test.ts` fails when `.agents/mcp.json` names a URL that appears in no tracked repository doc (proved with an invented URL fixture), when a gate or `finalPass` command names a missing npm script or tsconfig, when `AGENTS.md` is too long or a `CLAUDE.md` fallback is added, and when `docs/INDEX.md` does not link the guide. `criticality.json` records the test, and the generated README map, `docs/NAMES.md` and `docs/CRITICALITY.md` were rebuilt.
- **Red then green.** At 2026-12-19 17:35:59 PST a scratch edit added a server named `invented-undocumented` with an https URL that appears in no doc to `.agents/mcp.json`; `node --import tsx --test tests/freebuff-cli.test.ts` exited 1 with `AssertionError [ERR_ASSERTION]: every mcp.json URL must be documented in a tracked repo doc` and `fail 1`. Restoring `.agents/mcp.json` to sha256 `9d5e5b9d8fe1bb17f1bbb0503d2344aeeaf5c410b946109af9fceaad98df15c2` matched the original and the same test passed 4 of 4 with exit 0 at 2026-12-19 17:36:00 PST.
- **Checks.** `npm run check:docs` exit 0 (72 documents); `npm run check:index` exit 0 (105 entries, 32 audit/profit docs); `npm run check:commands` exit 0 (147 command blocks in 124 documents); `npm run check:strict` exit 0 (212 source files and 155 test files, 0 silent catches, 31 counted test doubles); `npm run check:agent-rules` exit 0; `npm run check:constants` exit 0 (16 claims); `npm run check:layout` exit 0; `npm run check:criticality` exit 0 (458 entries); `npm run check:spec` exit 0 (spec-version 36); `npm run integrity` exit 0 (0 contradictions, 0 drift); `npm run typecheck` exit 0. Focused tests `tests/freebuff-cli.test.ts`, `tests/doc-constants.test.ts`, `tests/phone-steps-fixes.test.ts`, `tests/agents-md-numbers.test.ts` and `tests/rule-gate.test.ts` passed 44 of 44 with 0 fail at 2026-12-19 17:28 to 17:29 PST. No secret was read or printed, no transaction was sent and no database row was written.

## 2026-12-19 - phone finish dry run proven end to end with liveness check (m206, spec version 36)

spec-version: 36
spec-sha256: 3491e7a6b2e9dd05d675b083791b3dda126db6e789882ba50b1c9d3ac36def74

- **The finish path.** Dry mode in `src/phone-finish.ts` now runs the strict readiness gate and refuses on any `FAIL` row or malformed readiness line before starting anything. On a pass it prints the keeper start plan, starts the keeper in DRY RUN through `scripts/keeper-command.ts start`, runs `npm run keeper:alive` and requires `result : ALIVE` with a real heartbeat age at or below the 120000 ms threshold, stops the dry keeper through `scripts/keeper-command.ts stop`, and prints one finish report line. A failed start, stale or missing heartbeat, or failed stop exits non-zero, stops the dry keeper when needed, and prints a loud line. Live mode also prints the readiness gate, start plan, liveness line after status and log, and the finish report; `scripts/finish-mainnet.ts` wires the real dry start, alive and stop spawns. Dry mode prompts for no key, writes no secret file and sends no transaction; the dry keeper writes only its own lock, heartbeat, state and log files.
- **The one paste line.** `docs/PHONE-COMPLETE-STEPS.md` names main tip `de3e9b01d9743e78964f342fa3c2aa4661885afe` beside the single live line, which has no backslash and no line break and ends with `&& npm run keeper:alive`. `docs/phone-finish.html`, `docs/STATUS.md`, `scripts/status.mjs` and its liveness-ending check were updated. The status page was rebuilt from the source files.
- **The evidence.** The real keyless dry run on mainnet at 2026-12-19 16:47:35 to 16:47:39 PST exited 1 and printed `finish: readiness check refused: readiness is FAIL 35/40 (policy a9214d25a13e) ... The keeper was not started.` with no keeper started. The off-chain green dry run with a fake JSON-RPC server, a 40-row PASS preflight stub, the real shell wrapper, finisher, keeper start and stop, and keeper:alive ran at 16:51:39 to 16:51:46 PST, exited 0, printed the readiness gate, start plan, dry start pid 27874, `keeper:alive` result ALIVE with heartbeat age 697 ms, stop OK, and the finish report; it recorded 0 sends, no secret file and no lock after stop. Source hashes and full output are in [docs/audit/m206-phone-finish-dry-run-proof-2026-12-19.md](audit/m206-phone-finish-dry-run-proof-2026-12-19.md).
- **Red then green.** Changing the dry readiness guard `if (readinessFailure !== undefined)` to `if (false)` in `src/phone-finish.ts` made the focused FAIL 35/40 refusal test exit 1 at 16:52:01 to 16:52:02 PST with `AssertionError [ERR_ASSERTION]: FAIL 35/40 must exit 1` (`0 !== 1`). Restoring the file to sha256 `a63e3006...` matched; the same test passed 1 of 1, exit 0 at 16:52:02 to 16:52:03 PST. `docs/TEST-RED-PROOFS.md` now records 202 guard proofs and `docs/INDEX.md` links the new audit record. No key was read or printed, no transaction was sent and no database row was written.
- **Checks.** `npm run verify` exited 0 from 2026-12-19 17:00:33 to 17:04:40 PST: unit 1884 tests, 1884 pass, 0 fail; relay 15 pass, 0 fail; balance 16 pass, 0 fail; strict OK; integrity and the doc gates green (source `/tmp/m206-verify2.log`). The focused finish and doc tests passed 54 of 54, exit 0 from 16:55:03 to 16:55:28 PST; `check:docs`, `check:index`, `check:commands`, `check:status`, `check:spec`, `check:constants`, `check:integrity` and typecheck all exited 0. `data/api-map.json` and `docs/MAP.md` were refreshed with `npm run integrity:sync`.

## 2026-12-19 - status and phone steps name keeper:alive and the strict readiness gate (m204, spec version 36)

spec-version: 36
spec-sha256: 3491e7a6b2e9dd05d675b083791b3dda126db6e789882ba50b1c9d3ac36def74

- **Phone steps.** `docs/PHONE-COMPLETE-STEPS.md` now says plainly that the start refuses on any `FAIL` row anywhere in the output, even beside a PASS line, and that the readiness line must be exactly `READINESS: PASS 40/40 (policy <12 lowercase hex>)` with nothing after it. It adds a read-only section after Step 4 with the one-line Termux command `cd "$HOME/aave-keeper-base" && npm run keeper:alive`, what it shows (process, last heartbeat, heartbeat age, source and California read time), the stale threshold `120000` ms from `src/self-repair.ts`, the loud `FAILED:` refusal, and a link to the m205 audit.
- **Status page.** `scripts/status.mjs` reads the liveness section and command from the phone steps and the audited commit `eb2268d` from `docs/audit/m205-keeper-alive-audit-2026-12-19.md`. `npm run status:page` rebuilt `docs/STATUS.md` at 150 lines with the keeper liveness check in section 1, the strict start gate in section 2, and the one-line liveness command after the start in section 3. Every proof line reference resolves. No secret is on the page, no transaction was sent and no database row was written.
- **Checks.** `npm run check:status` exit 0 (150 lines), `npm run check:docs` exit 0 (71 documents), `npm run check:index` exit 0 (101 entries, 29 audit/profit docs), `npm run check:commands` exit 0 (141 command blocks), `npm run check:spec` exit 0 (spec-version 36), focused tests `tests/doc-constants.test.ts`, `tests/phone-steps-fixes.test.ts`, `tests/finish-mainnet.test.ts` and `tests/keeper-alive.test.ts` pass with 0 fail.

## 2026-12-19 - strict readiness gate with policy suffix and any FAIL row refusal (m202, spec version 36)

spec-version: 36
spec-sha256: 3491e7a6b2e9dd05d675b083791b3dda126db6e789882ba50b1c9d3ac36def74

- **The gate.** `src/phone-command.ts` now parses preflight output strictly. `parseReadiness` records the policy digest from the READINESS line suffix and a `lineProblem` for trailing text or a malformed suffix, and keeps every `FAIL` row anywhere in the output. `readinessRefusal` refuses a line with a `lineProblem`, refuses any `FAIL` row beside a PASS line, and accepts only the exact full line `READINESS: PASS 40/40 (policy <12 lowercase hex>)` with 0 skipped; the real current line is `READINESS: PASS 40/40 (policy a9214d25a13e)`. A missing policy suffix, trailing text, a `FAIL` row beside PASS, a missing line and empty output each refuse loudly and never start the keeper.
- **Tests.** `tests/finish-mainnet.test.ts` extends the shell and finisher readiness test with cases for `FAIL 35/40`, empty output, a missing READINESS line, a `FAIL` row beside the exact PASS line, trailing text after the exact line, and a missing policy suffix. Each case exits 1, prints `finish: readiness check refused: ... The keeper was not started.`, prints the preflight output, records no keeper live or status call, prints no keeper start and sends no transaction. The positive control with the exact real line `READINESS: PASS 40/40 (policy a9214d25a13e)` is the only case accepted; it records only `live` then `status` and exits 0. `tests/keeper-command.test.ts` also refuses a bare PASS line and a FAIL row beside PASS, and `tests/readiness-gates.test.ts` uses the full policy line for its live gate check.
- **Red then green proof.** Four guard breaks ran in `/tmp/m202-redproof.mjs` on 2026-12-19 15:43:52 to 15:45:46 PST (log `/tmp/m202-red.log`) on `src/phone-command.ts` sha256 `b97aee4c8361fcba6ed7996980d09df18557331fdbf70c994bdbdf76b78d485f`: removing the FAIL-row guard failed `FAIL row beside PASS must exit 1` with the keeper starting live; removing the trailing-text guard failed `trailing text must exit 1`; removing the policy-suffix guard failed `missing policy suffix must exit 1`; removing the missing-line guard failed `empty output must exit 1`. Each red run exited 1 with 22 tests, 21 pass, 1 fail; after restoring the saved source (sha256 matched) `tests/finish-mainnet.test.ts` passed 22 of 22, exit 0. `docs/TEST-RED-PROOFS.md` now carries 201 rows and `docs/INDEX.md` follows.
- **Docs and sync.** `docs/PHONE-COMPLETE-STEPS.md`, `docs/TERMUX.md` and `docs/MAINNET-DEPLOY.md` now name the exact full line and the any-FAIL refusal; `scripts/status.mjs` writes the same rule and `docs/STATUS.md` was rebuilt at 129 lines. `data/api-map.json` and `docs/MAP.md` are synced. No transaction was sent, no secret was read or printed and no database row was written.
- **Checks.** `npm run verify` exited 0 from 2026-12-19 15:50:47 to 15:54:50 PST: 1879 tests pass, 0 fail, 247 suites; `check:docs` 71 documents; `check:index` 99 entries, 27 audit/profit docs; `check:status` 129 lines; `check:constants` 16 claims; `check:layout` OK; `check:criticality` OK; `check:strict` 31 counted test doubles, 201 reviewed degradations; `check:spec` changelog at spec-version 36 (source log `/tmp/m202-verify2.log`). Narrow checks were rerun on the final tree after this entry was added and all exited 0.

## 2026-12-19 - keeper alive check with heartbeat age and loud failures (m199, spec version 36)

spec-version: 36
spec-sha256: 3491e7a6b2e9dd05d675b083791b3dda126db6e789882ba50b1c9d3ac36def74

- **The check.** `npm run keeper:alive` (`node --import tsx scripts/keeper-alive.ts`) is a read-only liveness proof for the phone keeper. It reads the keeper lock (`state/keeper.lock`, or `KEEPER_LOCK_FILE`) and heartbeat (`state/keeper-heartbeat.json`, or `KEEPER_HEARTBEAT_FILE`), checks process liveness with `isProcessAlive` (signal 0) from `src/lock.ts`, and measures heartbeat age against the 120000 ms stale threshold from `src/self-repair.ts` `DEFAULT_REPAIR_CONFIG.restartAfterMs`. Every printed value names its source file and California read time. On success it prints `keeper process : UP — pid ...`, `last heartbeat : ... PST`, `heartbeat age : ... ms (...)`, `heartbeat detail : ...` and `result : ALIVE`, and exits 0. On a missing or damaged lock, missing or damaged heartbeat, dead pid, heartbeat pid mismatch or stale heartbeat it prints a loud `FAILED: ...` line with the reason and `result : FAILED`, exits 1, and omits the age instead of reporting a missing read as zero or none.
- **Tests and red then green proof.** `tests/keeper-alive.test.ts` has 5 tests: alive keeper, dead process, stale heartbeat, unreadable lock and heartbeat (missing and damaged), and heartbeat pid mismatch. Six guard breaks were run in `/tmp/m199-redproof.mjs` on 2026-12-19 15:00:08 to 15:01:38 PST (log `/tmp/m199-red.log`): removing the alive result guard failed the alive test with exit 1 instead of 0, removing the dead guard failed the dead test (exit 0 instead of non-zero), removing the stale guard failed the stale test (exit 0 instead of non-zero), removing the lock-unreadable guard let a missing lock print `keeper process : UP — pid ...`, removing the heartbeat-unreadable guard let a missing heartbeat show `heartbeat age : 0 ms` with pid 1, and removing the pid-mismatch guard let a mismatched heartbeat exit 0. Each red run restored `scripts/keeper-alive.ts` from the saved copy with sha256 `faea7e5ca64e7e3bb9abc37c4da28e138b66d8cc746a92239744a4051b462121` and the focused tests passed 5 of 5, exit 0. `docs/TEST-RED-PROOFS.md` now carries one hundred ninety-seven rows and `docs/INDEX.md` follows.
- **Docs and guards.** `docs/RUNBOOK.md`, `docs/TERMUX.md` and `docs/START-HERE.md` give the one-line phone command and the source, threshold and refusal rules. `criticality.json` and `docs/CRITICALITY.md` record the script and test entries; `docs/NAMES.md`, `README.md`, `docs/REFERENCE.md`, `docs/ERRORS.md`, `data/api-map.json` and `docs/MAP.md` are synced. `npm run keeper:alive` was sampled against temporary lock and heartbeat files with a live pid: exit 0, `keeper process : UP`, heartbeat age 2222 ms, `result : ALIVE`. The existing `state/keeper-heartbeat.json` was not overwritten; no live phone keeper run was performed. No code under `src/` changed; no secret was read or printed, no transaction was sent and no database row was written.
- **Checks.** `npm run verify` exited 0 from 2026-12-19 15:01:55 to 15:06:23 PST: 1879 tests pass, 0 fail, 247 suites; `check:docs` 71 documents; `check:index` 97 entries; `check:status` 128 lines; `check:constants` 16 claims; `check:layout` OK; `check:criticality` OK; `check:strict` 31 counted test doubles, 201 reviewed degradations; `check:spec` changelog at spec-version 36 (source log `/tmp/m199-verify3.log`). Narrow checks were rerun on the final tree after this entry was added and all exited 0.

## 2026-12-19 - status page refreshed with newest watch and profit baseline (m197, spec version 36)

spec-version: 36
spec-sha256: 3491e7a6b2e9dd05d675b083791b3dda126db6e789882ba50b1c9d3ac36def74

- **The refresh.** Read-only `npm run watch:mainnet` ran at 2026-12-19 14:32:09 PST and wrote `jobs/watch-mainnet/last.json` at block 26,667,421 (block 26,667,242 before): 95 checked, 95 read, 0 failed, 23 hot, 0 at or below health 1.00, nearest health 1.000671. `npm run status:page` then rebuilt `docs/STATUS.md` at 128 lines, so the page's newest chain read is 2026-12-19 14:32:09 PST at block 26,667,421.
- **Newest evidence named.** `scripts/status.mjs` now reads `docs/profit/baseline-snapshot-2026-12-19.md` and lists the m196 baseline at block 26,667,356: all 23 hot accounts have a measured net above the floor, total best measured net $1,056,088.79, smallest gap +$5,453.48, read 14:19:11 to 14:23:08 PST, quoted expectations and not money made. The blocked section now says plainly that no money has moved yet: the keeper is not running live and the profit ledger is empty (0 entries), checked 2026-12-19 14:28:04 PST, with proof `docs/profit/baseline-snapshot-2026-12-19.md:13-15`. The page keeps the wording that `0` of `95` tracked accounts are at or below health 1.00 and the one-line finish command in Do this first with the live operator key.
- **Guards and line references.** `tests/doc-constants.test.ts` now fails if the page stops saying no money has moved yet or stops stating 0 of 95 accounts at or below health 1.00. A separate one-off Node scan read every backticked file:line proof reference in `docs/STATUS.md` (28 unique references) and confirmed each file exists and each line or range is inside the file: 28 OK, 0 bad. `check:status` exits 0 and prints `status page OK: docs/STATUS.md matches scripts/status.mjs (128 lines)`. No key, token or secret value is on the page, no transaction was sent, no database row was written and no money path changed.
- **Checks.** `npm run verify` exited 0 from 2026-12-19 14:34:26 to 14:38:34 PST: 1874 tests pass, 0 fail, 246 suites; `check:docs` 71 documents; `check:index` 97 entries; `check:status` 128 lines; `check:constants` 16 claims; `check:layout` OK; `check:criticality` OK; `check:strict` 31 counted test doubles; `check:spec` changelog at spec-version 36 (source log `/tmp/m197-verify.log`).

## 2026-12-19 - finish command live readiness refusal proof with fake preflight output (m194, spec version 36)

spec-version: 36
spec-sha256: 3491e7a6b2e9dd05d675b083791b3dda126db6e789882ba50b1c9d3ac36def74

- **The question.** Chenzo is about to run the phone finish command with the live operator key. Prove `deploy/termux/finish-mainnet.sh` and the Node finisher it calls never start the keeper live unless the readiness output line is `READINESS: PASS 40/40`.
- **The guard and tests.** `tests/finish-mainnet.test.ts` adds a shell and Node finisher test that builds a temporary checkout with the real `deploy/termux/finish-mainnet.sh` and `scripts/finish-mainnet.ts` plus a copied `src`, a fake preflight script with the chosen output, a fake `keeper-command.ts` that records any live or status call, a stubbed hidden input for the test key, and the existing local fake JSON-RPC server. Cases: `READINESS: FAIL 35/40 (policy test)` with a failed row, a missing READINESS line, and empty output. Each case exits 1, prints the loud `finish: readiness check refused: ... The keeper was not started.` line, sends nothing, prints no keeper start, and records no keeper live or status call. A positive control with the exact line `READINESS: PASS 40/40` records only `live` then `status` and returns 0. No key, transaction or database row was read or written.
- **Red then green proof.** At 2026-12-19 13:51:15 to 13:51:24 PST changing `if (readinessFailure !== undefined)` to `if (false)` in `src/phone-finish.ts` made `tests/finish-mainnet.test.ts` exit 1 with 22 tests, 20 pass, 2 fail: the new test failed with `AssertionError [ERR_ASSERTION]: FAIL 35/40 must exit 1: finish: mode LIVE (will send at most 0.005 ETH and write the phone env)` and its output showed the fake keeper starting in LIVE mode with exit 0, and the existing in-process readiness test failed `0 !== 1`. Restored from saved copy (sha256 `8dc383cb...` unchanged); `tests/finish-mainnet.test.ts` passed 22 of 22, exit 0 at 13:51:24 to 13:51:35 PST. The `docs/TEST-RED-PROOFS.md` row count is one hundred ninety-one and `docs/INDEX.md` follows.
- **Docs and read-only refresh.** `docs/PHONE-COMPLETE-STEPS.md` states the refusal outputs and that a refusal starts no keeper process; `criticality.json` and `docs/CRITICALITY.md` record the new test coverage. The rebase on current main included the m193 report at block 26,667,058 while the tracked watch output was at block 26,666,836, so read-only `npm run watch:mainnet` ran from 13:56:20 to 13:56:21 PST and refreshed `jobs/watch-mainnet/last.json` at block 26,667,242: 95 checked, 95 read, 0 failed, 23 hot, 0 at or below 1.00. `npm run status:page` then rebuilt `docs/STATUS.md` at 123 lines.
- **Checks.** `npm run verify` exited 0 from 2026-12-19 13:56:33 to 14:00:05 PST: 1874 tests pass, 0 fail, 246 suites; `check:docs` 71 documents; `check:index` 95 entries; `check:status` 123 lines; `check:constants` 16 claims; `check:layout` OK; `check:strict` 31 counted test doubles; `check:spec` changelog at spec-version 36 (source log `/tmp/m194-verify2.log`). No code under `src/` changed; no transaction sent, no secret read or printed, no database row written, no floor changed.

## 2026-12-19 - keeper refusal proof with WEETH_DEEPER_POOL off and on (m189, spec version 36)

spec-version: 36
spec-sha256: 3491e7a6b2e9dd05d675b083791b3dda126db6e789882ba50b1c9d3ac36def74

- **The question.** With the m185 weETH/WETH 0.05% path and per-account selector behind `WEETH_DEEPER_POOL` (default `false`), the keeper must still refuse safely when health is above 1.00 and when net is below gas cost plus `$0.01`. No code under `src/` changed in this task.
- **First-send rehearsal.** `env -u MAINNET_FORK_RPC_URL npm run rehearse:first-send` exited 1 from 2026-12-19 12:50:10 to 12:50:11 PST with the local-fork-only banner and `REFUSED: FORK_RPC_UNSET` with `MAINNET_FORK_RPC_URL is not set... this is a refusal, not a pass.` No transaction was sent, no key was read and no database row was written. `tests/first-send-rehearsal.test.ts` passed, including its `NO_LIQUIDATABLE_ACCOUNT` and `NET_BELOW_FLOOR` refusal cases.
- **Fake-chain refusal tests added.** `tests/market.test.ts` adds two cases that loop over `weethDeeperPool` `false` and `true` with a fake chain client. For health `1.0001` above 1.00, `MarketReader.assess` returns no opportunity and reads only `getUserAccountData`, and the send gate `evaluate` refuses with rule `maxHealthFactor` and reason `health factor 1.00010 above policy.maxHealthFactor 1`. For net below gas plus `$0.01`, `MarketReader.assess` returns no opportunity and logs `skipping weETH: net ... does not cover $200 of gas plus $0 profit (needs $200)`, and the send gate `evaluate` refuses with rule `minProfitOverGasUsd` and reason `net 1.00 USD below the profit floor 1.01 USD (gas 1.00 USD + minProfitOverGasUsd 0.01 USD)`. The focused refusal files (`tests/market.test.ts`, `tests/first-send-rehearsal.test.ts`, `tests/profit-floor.test.ts`, `tests/prepared.test.ts`, `tests/policy.test.ts`, `tests/caps.test.ts`, `tests/attempt.test.ts`) ran from 12:50:11 to 12:50:16 PST: 158 tests, 158 pass, 0 fail, exit 0.
- **Red then green proof.** At 12:49:56 to 12:49:57 PST changing `src/policy.ts` `if (opp.healthFactor > policy.maxHealthFactor)` to `if (false)` failed `tests/market.test.ts` with exit 1, tests 44, pass 43, fail 1: `flag false: the send gate refuses health above 1.00`. Restored from saved copy (sha256 `99b54d0ab8366409fb364c838e55af0dc48a0c3bb5bd2c035845b455570e2c15` unchanged) and the same file passed 44 tests at 12:49:57 PST. At 12:50:01 to 12:50:02 PST changing `if (!floor.ok)` to `if (false)` failed `tests/market.test.ts` with exit 1, tests 44, pass 43, fail 1: `flag false: the send gate refuses net below the floor`. Restored (sha256 unchanged) and the file passed 44 tests at 12:50:02 PST.
- **Checks.** After the rebase on current main, `npm run verify` exited 0 from 2026-12-19 12:56:16 to 12:59:35 PST: 1873 tests pass, 0 fail, 246 suites; `check:docs` 71 documents; `check:index` 93 entries; `check:status` 123 lines; `check:constants` 16 claims; `check:layout` OK; `check:strict` 31 counted test doubles; `check:spec` changelog at spec-version 36 (source log `/tmp/m189-verify2.log`). The pre-rebase run also exited 0 from 12:51:32 to 12:54:45 PST with 1872 tests. No code under `src/` changed; no transaction sent, no secret read or printed, no database row written, no floor changed.

## 2026-12-19 - status page leads with Do this first (m190, spec version 36)

spec-version: 36
spec-sha256: 3491e7a6b2e9dd05d675b083791b3dda126db6e789882ba50b1c9d3ac36def74

- **The action first.** `docs/STATUS.md` now opens with `## Do this first`: on his phone, in Termux, Chenzo runs the one line in a single `bash` code block. The line is read from `docs/PHONE-COMPLETE-STEPS.md:85` and is the live finish command. It tells him the hidden prompt loads the live operator key for `0x7e0E77002DDb8482707086F9e3d97c8F9cd1350f` as the keeper signer, then checks funding, sets the webhook pair, runs the 40 readiness checks and starts the keeper in live mode. The command is on one line with no heredoc and no backslash continuation. Headline 3, section 2 and section 3 now point to `Do this first`, and the page holds exactly one fenced code block. Every claim keeps its file:line proof and California read time. No key, token or secret value is on the page.
- **Guards.** `scripts/status.mjs` stops with an error when the finish command line contains a backslash, a heredoc or a line break, and when the generated page does not hold exactly one fenced code block. `tests/doc-constants.test.ts` adds `the status page leads with Do this first and one single-line finish command`: it checks the section comes before the headline lines, names the live operator address, holds exactly one `bash` block, and that the exact command is on one line with no backslash continuation and no heredoc. `criticality.json`, `docs/CRITICALITY.md`, `docs/INDEX.md`, `docs/RUNBOOK.md` and `docs/TEST-RED-PROOFS.md` (one hundred eighty-seven rows) are updated.
- **Red then green proof.** At 2026-12-19 12:18:40 to 12:18:41 PST appending a backslash continuation to `docs/PHONE-COMPLETE-STEPS.md:85` made `npm run check:status` exit 1: `status page error: docs/PHONE-COMPLETE-STEPS.md:85 must be one line with no backslash, heredoc or line break`; focused `tests/doc-constants.test.ts` had 24 pass, 3 fail. At 12:18:53 PST renaming the `## Do this first` heading in `docs/STATUS.md` gave 24 pass, 3 fail, including the new test. Restored sha256 matched for all three files; `npm run check:status` printed `status page OK: docs/STATUS.md matches scripts/status.mjs (122 lines)` with exit 0 and the focused suite passed 27 of 27 at 12:18:58 PST. No secret value, key or token was read or printed; no transaction was sent and no database row was written.
- **Watch refresh and checks.** The rebase on main brought the m185, m186, m187, m188 and m191 docs, so read-only `npm run watch:mainnet` ran from 12:34:54 to 12:34:55 PST and refreshed `jobs/watch-mainnet/last.json` at block 26,666,836: 95 checked, 95 read, 0 failed, 23 hot, 0 at or below health 1.00. `npm run status:page` then rebuilt `docs/STATUS.md` at 123 lines. `npm run verify` exited 0 from 2026-12-19 12:39:45 to 12:43:12 PST: 1871 tests pass, 0 fail, 246 suites; `check:docs` 71 documents; `check:index` 93 entries; `check:status` 123 lines; `check:constants` 16 claims; `check:spec` at spec-version 36; layout and criticality OK (source log `/tmp/m190-verify5.log`). No deploy, live wrangler or Cloudflare call, secret read, transaction send or database row write.

## 2026-12-19 - weETH/WETH 0.05% deeper-pool selector behind WEETH_DEEPER_POOL (m185, spec version 36)

spec-version: 36
spec-sha256: 3491e7a6b2e9dd05d675b083791b3dda126db6e789882ba50b1c9d3ac36def74

- **The path and the flag.** `SWAP_PATHS` in `src/flash.ts` adds `weETH → WETH, 0.05%` (fee 500, mainnet hash `0x5296d07cd11429d2b68bb34ec385f534f0ec32268b828a10fb28a208aba50a9e`) after the 0.01% entry. `WEETH_DEEPER_POOL` (`Config.weethDeeperPool`) defaults to `false`; with it off, `activeSwapPathLabels` filters the deeper label out, so path build, allowlist resolution and today's runs are unchanged. `.env.example` documents it commented out.
- **The selector.** `selectWeethPoolPath` applies the e6e67a3 rule: pick `0.05%` only when both nets are finite, the deeper net is at least the floor and strictly above the 0.01% net; on a tie, below the floor or a missing quote stay on `0.01%`. `PathAllowlist.resolve` never returns the deeper label by list order; `resolveDeeper` returns it only when chain `allowedPath` is true; `chooseForAccount` refuses the deeper path and stays on `0.01%` with a named refusal when the chain does not allow it. With the flag on, `MarketReader` prices both pools per account, stores the chosen path on `Opportunity.swapPath`, and `keeper`/`execute` use that path for sizing and send. The path cache key carries `variant`, and `src/venues-base.ts` exempts the mainnet-only deeper label from the committed Base measurement.
- **Spec.** `spec/keeper.spec.json` version 36 adds the `weETH → WETH, 0.05%` row with Base bytes, hash `0x36c38ebdebea725763ce10aae9c5090dfa381311a0af19d502eec7e6b8d1702a`, `allowed: false`, empty allowedAt/tx and block 0, and a mainnet note.
- **Tests (fake chain reads only).** `tests/flash.test.ts` proves the selector picks the allowlisted pool for a losing account (including the four small e6e67a3 accounts), the deeper pool for a gaining account, stays on `0.01%` with the flag off, refuses when the deeper path is not allowed on chain, and ties/floor/NaN stay on `0.01%`. `tests/market.test.ts` proves the same through `MarketReader.assess` with fake pool balances and `allowedPath` reads. `tests/config-alias.test.ts` proves `weethDeeperPool` default false and explicit true turns it on. `tests/venues-base.test.ts` proves the exemption is narrow.
- **Red then green proof.** At 2026-12-19 11:58:24 PST (19:58:24 UTC) changing `selectWeethPoolPath` so the compare was `if (false)` made `tests/flash.test.ts` and `tests/market.test.ts` fail with exit 1 (64 tests, 61 pass, 3 fail: losing account stayed on allowlisted assertion, exported selector tie/floor guard, and market losing account assertion). Restored from saved copy at 11:58:25 PST (sha256 `aa0eba84...` unchanged) and the four focused files passed 97 tests, 0 fail at 11:58:25 to 11:58:27 PST. No transaction sent, no secret read or printed, no database row written, no floor changed.
- **Checks.** `npm run verify` exited 0 from 2026-12-19 12:13:09 to 12:16:54 PST: 1870 tests pass, 0 fail, 246 suites; `check:docs` 71 documents; `check:index` 90 entries; `check:status` 113 lines; `check:constants` 16 claims; `check:layout` OK; `check:strict` 31 counted test doubles; `check:spec` changelog at spec-version 36 (source log `/tmp/m185-verify.log`). The canonical watch output `jobs/watch-mainnet/last.json` was refreshed by the read-only `npm run watch:mainnet` at 2026-12-19 12:06:15 PST (block 26,666,695, 95 checked, 0 failed, 23 hot, 0 below 1.00) because incoming m186 cited a newer watch block than the canonical output; `docs/STATUS.md` was regenerated from it. No transaction sent, no secret read or printed, no database row written, no floor changed.

## 2026-12-19 - plain status page and drift check (m184, spec version 35)

spec-version: 35
spec-sha256: a7bf9fd6b07dd41c24f66055d74d38bb6d5cc26eceb5efe423581e316f45ccdd

- **The page.** `docs/STATUS.md` is a one-page status for Chenzo in plain words: three headline lines, what is ready, what is blocked and who or what unblocks it, the next single copy-paste phone command, and a file:line proof with California read time for each claim.
- **Generated and checked.** `scripts/status.mjs` builds the page from a fixed list of repository files, reads no environment variable, secret file or network, prints no key or token, and stops with an error if a source line moves or its wording changes. `npm run status:page` writes the page; `npm run check:status` (`node scripts/status.mjs --check`) exits 1 when `docs/STATUS.md` differs and runs in `npm run verify` after `check:index`. Three tests in `tests/doc-constants.test.ts` cover a changed copy, the three headline lines and the finish command, and the verify wiring. `criticality.json`, `docs/CRITICALITY.md`, `docs/NAMES.md`, `README.md`, `docs/INDEX.md`, `docs/RUNBOOK.md` and `docs/TEST-RED-PROOFS.md` (one hundred eighty-six rows) are updated.
- **Red then green proof.** At 2026-12-19 11:27:07 to 11:27:08 PST appending a stale line to `docs/STATUS.md` gave exit 1: `status page check failed: docs/STATUS.md differs from what scripts/status.mjs writes at line 114.` The restored file matched sha256 `43876282...` and `npm run check:status` printed `status page OK: docs/STATUS.md matches scripts/status.mjs (112 lines)` with exit 0 at 11:27:08 PST. No secret value, key or token was read or printed; no transaction was sent and no database row was written.
- **Checks.** `npm run verify` exited 0 from 2026-12-19 11:30:49 to 11:34:59 PST: 1862 tests pass, 0 fail, 245 suites; `check:docs` 71 documents; `check:index` 89 entries; `check:status` 112 lines; `check:constants` 16 claims; `check:layout` OK; `check:spec` at spec-version 35 (source log `/tmp/m184-verify2.log`).

## 2026-12-19 - Cloud Brain deploy check token shape guard (m182, spec version 35)

spec-version: 35
spec-sha256: a7bf9fd6b07dd41c24f66055d74d38bb6d5cc26eceb5efe423581e316f45ccdd

- **The gap and fix.** `cloud-brain/scripts/deploy-check.ts` and `cloud-brain/src/deploy-check.ts` checked only that `CLOUDFLARE_TOKEN` was present and not blank, so a wrong but present token passed offline. The new offline guard `cloudflare-api-token-shape` accepts a legacy 40 alphanumeric character token or a scannable `cfut_` or `cfat_` token with 40 alphanumeric characters and 8 hex characters. Any other value is refused with `REFUSED: CLOUDFLARE_TOKEN fails guard cloudflare-api-token-shape`, exits 1 and is never printed. `cloud-brain/scripts/deploy.ts` stops on a malformed token before any network or wrangler call.
- **Tests and red proof.** `cloud-brain/test/08-deploy-check.test.ts` adds two tests for the malformed refusal and the accepted token forms. `cloud-brain/test/09-deploy-script.test.ts` adds two tests for the CLI refusal and for `deploy.ts` refusing before any fake `fetch` or fake `npx` call. `cloud-brain/scripts/mutation-check.mjs` adds one rule (27 total). In the scratch copy `/tmp/m182-redproof`, changing `const malformedToken = !missingToken && !isCloudflareTokenShape(input.token);` to `const malformedToken = false;` in `cloud-brain/src/deploy-check.ts` failed 4 of 25 focused tests at 2026-12-19 10:50:33 to 10:50:34 PST (18:50:33 to 18:50:34 UTC): `malformed CLOUDFLARE_TOKEN fails guard cloudflare-api-token-shape without printing the value` and `the token shape guard accepts legacy and scannable Cloudflare token forms and refuses malformed forms` (`true !== false`), `CLI refuses a malformed CLOUDFLARE_TOKEN with guard cloudflare-api-token-shape and no value` (`0 !== 1`), and `deploy script refuses a malformed token before any network call and names the guard` (guard line missing). The restored file matched sha256 `8227e5073bde8dd6f078f18c3aa7e52eec629f9ed9ac22d41df66437c1083dd2` and the focused tests passed 25 of 25 at 10:50:40 to 10:50:41 PST. `docs/TEST-RED-PROOFS.md` adds one row (one hundred eighty-five total) and `docs/INDEX.md` carries the new count.
- **Checks.** `npm run brain:verify` exited 0 from 10:50:45 to 10:50:58 PST (18:50:45 to 18:50:58 UTC): typecheck clean, 94 tests pass, 0 fail, 27 mutation rules caught (source `/tmp/m182-brain-verify.log`). `cloud-brain/README.md`, `cloud-brain/DEPLOY.md`, `cloud-brain/VERIFY.md`, `docs/RUNBOOK.md` and `docs/POLICY.md` describe the guard. The rebase on main brought m180 (`docs/profit/weeth-pool-selector-2026-12-19.md` at block 26,666,174), so a read-only `npm run watch:mainnet` from 10:55:49 to 10:55:50 PST (18:55:49 to 18:55:50 UTC) checked 95 accounts, read 95, reported 0 failed and refreshed `jobs/watch-mainnet/last.json` at block 26,666,342. No deploy was run, no live wrangler or Cloudflare call was made, no key was read or printed, no transaction was sent and no database row was written. The handoff note records the full `npm run verify` gate result on the rebased tree.

## 2026-12-19 - Cloud Brain deploy output redacts link secrets (m179, spec version 35)

spec-version: 35
spec-sha256: a7bf9fd6b07dd41c24f66055d74d38bb6d5cc26eceb5efe423581e316f45ccdd

- **The gap and fix.** `cloud-brain/scripts/deploy.ts` listed the Cloudflare token, the required Worker secret values and `OPENROUTER_API_KEY` for its output scrub, but not the credential values inside the link env URLs. `secretValues()` now appends `...linkSecrets(process.env)` from `cloud-brain/src/redact.ts`, so a wrangler or Cloudflare error line that echoes a watch or link URL token is masked to `***` before it is printed.
- **Test and red proof.** `cloud-brain/test/09-deploy-script.test.ts` adds `deploy script redacts the watch link from a wrangler error line that echoes it`. It runs `cloud-brain/scripts/deploy.ts` with a temporary fake `npx` that echoes the synthetic watch link on its deploy error stderr, a preloaded fake `fetch` that returns the Worker secret names without a network call, and `CLOUDFLARE_ACCOUNT_ID` set. In the scratch copy `/tmp/m179-redproof`, removing `...linkSecrets(process.env),` from `deploy.ts` made the test fail at 2026-12-19 10:04:38 PST (18:04:38 UTC): exit 1, 14 tests, 13 pass, 1 fail, `AssertionError [ERR_ASSERTION]: deploy script output must not print the watch link whole`. The restored file matched sha256 `8d0275c762b9e3c1ac184d0cabaa924d5d6916766010338108e2ed448bfb3c1b` and the suite passed 14 of 14 at 10:04:40 PST. `docs/TEST-RED-PROOFS.md` adds one row (one hundred eighty-four total) and `docs/INDEX.md` carries the new count.
- **Checks.** `npm run brain:verify` exited 0 from 10:05:24 to 10:05:38 PST (18:05:24 to 18:05:38 UTC): typecheck clean, 90 tests pass, 0 fail, 26 mutation rules caught (source `/tmp/m179-brain-verify.log`). `cloud-brain/README.md` and `cloud-brain/VERIFY.md` carry the new counts. No deploy was run, no live wrangler or Cloudflare call was made, no key was read or printed, no transaction was sent and no database row was written. The handoff note records the full `npm run verify` gate result on the rebased tree.

## 2026-12-19 - docs INDEX audit and profit rows and INDEX coverage check (m178, spec version 35)

spec-version: 35
spec-sha256: a7bf9fd6b07dd41c24f66055d74d38bb6d5cc26eceb5efe423581e316f45ccdd

- **INDEX rows.** `docs/INDEX.md` now lists every 2026-12-19 audit document: m165 deploy-check verification, m167 Maker/Sky research verification, m168 claim audit, m171 Cloud Brain secret-leak verification, m172 AGENTS.md hard number drift, m174 watch-mainnet verification and m176 swap-fee verification. It also lists the three profit documents: `mainnet-gap-2026-12-19.md`, `swap-fee-2026-12-19.md` (m173) and `weeth-005-pool-case-2026-12-19.md` (m177). m175 added no document; its commit made `jobs/watch-mainnet/last.json` the one watch output and added the drift test.
- **INDEX check.** `scripts/index-check.mjs` and `npm run check:index` fail when a `docs/INDEX.md` entry points at a file that does not exist, or when a Markdown document under `docs/audit/` or `docs/profit/` is missing from `docs/INDEX.md`. `npm run verify` runs it after `check:docs`. The script reads only and writes nothing.
- **Tests and proofs.** `tests/doc-constants.test.ts` adds three tests: a missing INDEX target fails, an unlisted audit and profit doc fails, and a complete INDEX plus this repository pass. Scratch red proofs on a copy of the tree showed exit 1 for both failure cases and exit 0 after restore; `docs/TEST-RED-PROOFS.md` adds one row (one hundred eighty-three total). `criticality.json` adds the script at tier 3, and `npm run criticality:sync` and `npm run layout:sync` refreshed the generated docs.
- **Canonical watch refresh.** The rebase on main brought m177 (`ba9ab09`), whose new profit document reports block 26,665,951 and made the m175 watch drift test fail against `jobs/watch-mainnet/last.json` at block 26,665,819. A read-only `npm run watch:mainnet` at 2026-12-19 09:54:03 PST (17:54:03 UTC) checked 95 accounts, 95 read, 0 failed, 23 at or under 1.02 and wrote the canonical file at block 26,666,034 (2026-12-19 09:54:04 PST, 17:54:04 UTC). No key was read, nothing was signed or sent, and no database row was written.

## 2026-12-19 - canonical mainnet watch output and drift guard (m175, spec version 35)

spec-version: 35
spec-sha256: a7bf9fd6b07dd41c24f66055d74d38bb6d5cc26eceb5efe423581e316f45ccdd

- **One watch output path.** `src/watch-output.mjs` defines one path, `WATCH_OUTPUT_PATH = 'jobs/watch-mainnet/last.json'`, and the `watch-mainnet/v1` shape through `resolveWatchOutputPath`, `readWatchOutput`, `writeWatchOutput`, `watchOutputBlock` and `isWatchOutputObject`. `scripts/liquidation-watch.mjs` writes that one file through `writeWatchOutput` on a clean run and names it `jobs/watch-mainnet/last.json`; any failed read exits 1 and leaves the last clean file untouched. A live read-only watch at block 26,665,819 (2026-12-19 09:10:48 PST, 17:10:48 UTC) wrote 95 checked, 95 read, 0 failed, 89 with debt, 6 zero debt, 23 hot and 0 below health 1.00. No key was read, nothing was signed or sent, and no database row was written.
- **The drift guard.** `tests/watch-mainnet-output.test.ts` adds four tests: the watch output path resolves to `jobs/watch-mainnet/last.json` for the writer and every reader; no second watch output file exists in the clone or docs; no watch output JSON is pasted into a proof doc; and the watch output block is not older than the newest report of it. The newest report block found in `docs/` is 26,665,624 in `docs/profit/swap-fee-2026-12-19.md:20`, so the canonical file at 26,665,819 is fresh.
- **Proof and checks.** In the scratch copy `/tmp/m175-redproof`, four breaks each failed 1 test with 3 pass at 09:13:50, 09:14:04, 09:14:05 and 09:14:06 PST: a second copy `other/watch-copy.json`, a docs copy `docs/watch-copy.json`, the canonical JSON pasted into the m174 proof doc, and the canonical block changed to 26,647,758. Restored sha256 matched and the focused suite passed 4 of 4 after each restore. `criticality.json` adds the test at tier 3, the shared module at tier 2 and the canonical output at tier 4; `npm run criticality:sync` and `npm run layout:sync` refreshed `docs/CRITICALITY.md` and `README.md`. `docs/TEST-RED-PROOFS.md` adds one row (one hundred eighty-two total). The handoff note records the full `npm run verify` gate result.

## 2026-12-19 - root AGENTS.md hard number drift guard and webhook count fix (m172, spec version 35)

spec-version: 35
spec-sha256: a7bf9fd6b07dd41c24f66055d74d38bb6d5cc26eceb5efe423581e316f45ccdd

- **The drift guard.** `tests/agents-md-numbers.test.ts` adds one test, `root AGENTS.md hard numbers match the code and the latest measured gas read`. It captures every hard number in root `AGENTS.md` and compares it with the code constants (`src/profit-floor.ts`, `src/chains.ts`, `src/config.ts`, `src/min-profit-bps.ts`, `src/finish-plan.mjs`, `src/phone-command.ts`, `src/rounds.ts`, `src/roll.ts`, `src/webhook.ts`, `src/push-lane.ts`, `src/self-repair.ts`, `src/landing.ts` and the `RefusalCode` union in `src/executor.ts`), `policy.json`, `spec/keeper.spec.json`, `data/executor-deployment.json`, the handoff kit version and the latest measured gas read in `docs/profit/mainnet-gap-2026-12-19.md` section 6. It recomputes gas cost and the dollar floor from the recorded spot gas price, ETH/USD price and gas units, and requires the floor to equal gas cost plus the policy margin to 6 decimals. `criticality.json` adds the test at tier 3 and `npm run criticality:sync` and `npm run layout:sync` refreshed `docs/CRITICALITY.md` and `docs/NAMES.md`.
- **The drift found and fixed.** `AGENTS.md:228` said `ten report-only events`, while `src/webhook.ts:28-40` defines 11 event kinds and `docs/WEBHOOKS.md` says eleven events. The row is now `eleven report-only events`; the same stale count in `criticality.json`, `docs/CRITICALITY.md` and `docs/NAMES.md` is updated through the sync. No other hard number in `AGENTS.md` drifted. The profit floor rule is gas cost plus 0.01 USD in `policy.json` and `src/profit-floor.ts`; the latest recorded measured gas read at block 26,665,344 (2026-12-19 07:35:59 PST, `https://ethereum-rpc.publicnode.com`) gives gas cost $0.126423 and a floor of $0.136423. A fresh read-only chain read at block 26,665,576 (2026-12-19 08:22:13 to 08:22:14 PST) gives gas cost $0.253717 and a floor of $0.263717, and confirms 7,678 bytes, owner, operator, unpaused and `minProfitBps` 10.
- **Red proofs.** In the scratch copy `/tmp/m172-redproof`, three breaks ran at 2026-12-19 08:28:52 to 08:28:54 PST (16:28:52 to 16:28:54 UTC), each exit 1 with 0 pass and 1 fail: changing `DEFAULT_MIN_PROFIT_OVER_GAS_USD` from 0.01 to 0.02 in `src/profit-floor.ts` (`actual 0.01, expected 0.02`), changing `eleven report-only events` back to `ten report-only events` in `AGENTS.md` (`actual 10, expected 11`), and changing the measured gas read floor `$0.136423` to `$0.136424` in `docs/profit/mainnet-gap-2026-12-19.md` (`actual 0.136424, expected 0.136423`). Every restored file matched its original sha256; the focused test was green 1 pass, 0 fail at 08:28:56 PST. `docs/TEST-RED-PROOFS.md` adds one row (one hundred eighty-one total) and `docs/INDEX.md` links the audit report.
- **Docs and checks.** Added `docs/audit/m172-agents-md-number-drift-2026-12-19.md`, which lists every hard number with its value, source and California read time. On the final docs tree `npm run typecheck` exited 0, focused `tests/agents-md-numbers.test.ts`, `tests/profit-floor.test.ts`, `tests/rule-gate.test.ts` and `tests/doc-constants.test.ts` passed 35 tests, 35 pass, 0 fail, and `npm run check:docs` (70 documents), `npm run check:constants` (16 claims in 4 documents), `npm run check:layout`, `npm run check:criticality` (450 entries), `npm run check:rule-tests` and `npm run check:strict` (209 files plus 152 test files, 201 reviewed degradations) all exited 0. After rebasing onto current main (`c0a401b`, which includes the m165 audit doc from `9c0ca7b`), `npm run verify` at 08:42:38 PST failed one R1 case because `docs/audit/m165-deploy-check-verify-2026-12-19.md` line 103 carried a literal synthetic keyed watch URL; the line now names the URL and the query from parts, and the handoff note records the full `npm run verify` gate result on the rebased tree. No deploy was run; no key was read or printed; no transaction was sent and no money moved.

## 2026-12-19 — docs index, Cloud Brain audit links and AGENTS.md policy mirror (m170, spec version 35)

spec-version: 35
spec-sha256: a7bf9fd6b07dd41c24f66055d74d38bb6d5cc26eceb5efe423581e316f45ccdd

- **The docs.** [docs/INDEX.md](INDEX.md) now names `npm run brain:preflight`, [cloud-brain/README.md](../cloud-brain/README.md), [cloud-brain/VERIFY.md](../cloud-brain/VERIFY.md) (the m166 shield fixes and the m164 preflight record) and all four audit documents: [docs/audit/phone-steps-audit-2026-12-19.md](audit/phone-steps-audit-2026-12-19.md), [docs/audit/cloud-brain-guards-2026-12-19.md](audit/cloud-brain-guards-2026-12-19.md), [docs/audit/cloud-brain-guards-recheck-2026-12-19.md](audit/cloud-brain-guards-recheck-2026-12-19.md) (m162 re-check and m166 fix record) and [docs/audit/m161-phone-steps-and-cloud-brain-verify-2026-12-19.md](audit/m161-phone-steps-and-cloud-brain-verify-2026-12-19.md). [cloud-brain/DEPLOY.md](../cloud-brain/DEPLOY.md) step 4 names the preflight and links its verification and audit records; [cloud-brain/README.md](../cloud-brain/README.md), [docs/RUNBOOK.md](RUNBOOK.md) and [docs/POLICY.md](POLICY.md) name `npm run brain:verify`, `npm run brain:preflight` and `npm run brain:deploy` and point at the same records.
- **The policy mirror.** [docs/skills/rule-tests.json](skills/rule-tests.json) adds the m166 R1 keyed endpoint link test and a `policies` entry for the dollar profit floor in the root `AGENTS.md`, with five tests: `tests/profit-floor.test.ts`, `tests/policy.test.ts`, `tests/attempt.test.ts` and `tests/min-profit-bps.test.ts`. [scripts/check-rule-tests.mjs](../scripts/check-rule-tests.mjs) now reads the `## Chenzo safety rules` bullets in the root `AGENTS.md`: every R rule must be in `rules` and every named policy must be quoted in `policies` with at least one test; a policy canary rejects an invented quote, a missing test file and an unmapped AGENTS.md policy. `tests/rule-gate.test.ts` adds the test `every safety policy in root AGENTS.md names a test in docs/skills/rule-tests.json`.
- **The missing test.** The dollar profit floor in the root `AGENTS.md` names the `MIN_PROFIT_OVER_GAS_USD` environment override; no test exercised it before. `tests/profit-floor.test.ts` adds `lets MIN_PROFIT_OVER_GAS_USD override the policy margin and refuses a bad value`, covering the override, the negative-value refusal and the default when unset.
- **Red proofs.** In the scratch copy `work/m170-scratch`, five breaks ran at 2026-12-19 07:40:44–07:40:48 PST (15:40:44–15:40:48Z): removing the override (exit 1, expected 0.05), dropping gas from the floor formula (exit 1), removing the `dollar-profit-floor` policy entry from the mirror (rule-gate test exit 1 and `check-rule-tests.mjs` exit 1), and adding an unmapped safety policy to `AGENTS.md` (`check-rule-tests.mjs` exit 1). Every file restored to its original sha256; the scratch baseline passed 14 focused tests and `check-rule-tests.mjs` exited 0. `docs/TEST-RED-PROOFS.md` adds three rows (one hundred eighty total).
- **Checks.** Ran on the final tree at 2026-12-19 07:45:14–07:45:16 PST (15:45:14–15:45:16Z): `npm run check:docs` exit 0 (70 documents), `npm run check:strict` exit 0 (209 files plus 151 test files, 0 silent catches, 201 reviewed degradations), `node scripts/check-rule-tests.mjs` exit 0 (6 rules, 1 AGENTS.md policy, 5 policy tests, 29 rule tests mapped) and `node scripts/check-agent-rules.mjs` exit 0. `npm test` exited 0 from 2026-12-19 07:41:36 to 07:44:45 PST (15:41:36 to 15:44:45Z; source `/tmp/m170-npmtest.log`): 1846 tests, 245 suites, 1846 pass, 0 fail, 0 cancelled, 0 skipped. No deploy was run; no key was read or printed; no transaction was sent and no money moved.

## 2026-12-19 — Cloud Brain shield: link secrets and deploy test watch link (m166, spec version 35)

spec-version: 35
spec-sha256: a7bf9fd6b07dd41c24f66055d74d38bb6d5cc26eceb5efe423581e316f45ccdd

- **The link secrets.** `cloud-brain/src/redact.ts` adds `LINK_SECRET_ENV_NAMES` (`ETH_RPC_URL`, `WATCH_SOURCE_URL`, `NTFY_URL`, `SUPABASE_URL`) and `linkSecrets(env)` to extract the credential values inside those env URLs. `baseSecrets` now appends them to the named secret env values, and `redactHost` uses the same list. A bare key echoed by an RPC error, relay snapshot source, ntfy body, status page or memory row is masked to `***`; a full URL in text still becomes its host only. `cloud-brain/scripts/self-heal.ts` passes `linkSecrets(env)` in `redactCliOutput` and its final report so a bare watch or RPC token is also scrubbed there.
- **The deploy-script watch link.** `cloud-brain/test/09-deploy-script.test.ts` builds its watch link from parts (`https:` + host + path + `token` + value) so no full keyed URL literal is in a tracked file and the R1 rule passes. `assertNoValues` now also refuses `https://`, the watch host link and `?token=` in deploy check output; a new test proves the link has a token query and never prints from the pure check or CLI.
- **The tests and red proofs.** Added a bare-key RPC-error test and a four-link-env redaction test in `cloud-brain/test/07-watch-alerts-tick.test.ts`, a self-heal bare-token test in `cloud-brain/test/06-self-heal.test.ts`, and an R1 keyed-link red/green test in `tests/rule-gate.test.ts`. `cloud-brain/scripts/mutation-check.mjs` adds one rule (26 total) and updates the self-heal find pattern. In the scratch copy `/tmp/m166-redproof` the new bare-key and link-secret tests failed at 2026-12-19 07:07:18 PST (15:07:18Z) with `AssertionError: bare RPC error leaked the key` and `AssertionError: bare link secret leaked rpc-link-sentinel-3f7c1a9e`; breaking the R1 keyed-link shape regex failed the new link test at 07:07:58–07:07:59 PST with `actual: 0, expected: 1` and restored sha256 matched. Green in the scratch copy: 16 tests, 16 pass, 0 fail at 07:09:08–07:09:10 PST. `docs/TEST-RED-PROOFS.md` adds two rows (one hundred seventy-seven total).
- **Checks.** `npm run brain:verify` exited 0 from 2026-12-19 07:09:38 to 07:09:49 PST (15:09:38 to 15:09:49Z; typecheck clean, 89 tests pass, 0 fail, 26 mutation rules caught; source `/tmp/m166-brain-verify.log`). `npm run check:strict` exited 0. `npm test` exited 0 from 07:10:51 to 07:14:51 PST (15:10:51 to 15:14:51Z; 1844 tests, 1844 pass, 0 fail, 0 cancelled, 0 skipped; source `/tmp/m166-npmtest.log`). `npm run verify` exited 0 from 07:10:51 to 07:15:57 PST (15:10:51 to 15:15:57Z; unit 1844 pass, relay 15 pass, balance 16 pass, strict 209 files + 151 test files with 201 reviewed degradations, fleet PASS 8 of 8; source `/tmp/m166-verify.log`). `cloud-brain/README.md` and `cloud-brain/VERIFY.md` carry the new counts. A final `npm run verify` after the doc edits exited 0 from 07:18:48 to 07:22:34 PST (15:18:48 to 15:22:34Z; source `/tmp/m166-verify-final.log`; unit 1844 pass, relay 15 pass, balance 16 pass, strict 201 reviewed degradations, fleet PASS 8 of 8). No deploy was run; no key was read or printed; no transaction was sent and no money moved.

## 2026-12-19 — Cloud Brain read-only preflight and top-level deploy link (m164, spec version 35)

spec-version: 35
spec-sha256: a7bf9fd6b07dd41c24f66055d74d38bb6d5cc26eceb5efe423581e316f45ccdd

- **The preflight.** Added `cloud-brain/scripts/preflight.ts` (`npm run brain:preflight`) and its pure core `cloud-brain/src/preflight.ts`. It makes one read-only GET to Supabase `public.brain_memory` to check that the table exists, then lists every missing secret name among `CLOUDFLARE_TOKEN`, `BRAIN_TOKEN`, `GEMINI_API_KEY`, `GITHUB_TOKEN`, `SUPABASE_SERVICE_ROLE_KEY` and the watch source (`WATCH_SOURCE_URL` or `WATCH_ACCOUNTS`). It writes nothing and prints names only, never values. A missing table is reported as `MISSING`; a failed read (HTTP error, network error or missing key) is reported as `FAILED`, never as missing or empty.
- **The tests.** `cloud-brain/test/10-preflight.test.ts` adds 13 tests: table missing, each of the five secret names missing, watch source missing, all present, failed table read (with no value leak), read-only GET with `WATCH_ACCOUNTS`, and three CLI tests. `cloud-brain/scripts/mutation-check.mjs` adds 4 rules (25 total). Each new test was proved red in the scratch copy `work/m164-scratch` before green.
- **The docs.** [docs/INDEX.md](INDEX.md) adds a top-level row linking [cloud-brain/DEPLOY.md](../cloud-brain/DEPLOY.md); the root README adds the same link in English and Spanish. `cloud-brain/DEPLOY.md`, `cloud-brain/README.md`, `cloud-brain/VERIFY.md` and `docs/RUNBOOK.md` name the preflight command. No key was read or printed, no transaction was sent and no money moved.

## 2026-12-19 — phone steps audit fixes (m160, spec version 35)

spec-version: 35
spec-sha256: a7bf9fd6b07dd41c24f66055d74d38bb6d5cc26eceb5efe423581e316f45ccdd

- **The fixes.** Fixed the findings in [docs/audit/phone-steps-audit-2026-12-19.md](audit/phone-steps-audit-2026-12-19.md). Every phone doc (`docs/PHONE-COMPLETE-STEPS.md`, `docs/RUNBOOK.md`, `docs/MAINNET-DEPLOY.md`, `docs/TERMUX.md`, `docs/phone-finish.html`) now shows `bash deploy/termux/install.sh` before any `keeper` command and points at the tracked `docs/PHONE-COMPLETE-STEPS.md`, so no scratch copy is missing. `scripts/gate-100.mjs` now prints the exit code and the first error line from the verify output when `full verify` fails, using `verifyFailureReason` in `src/gate-100-core.mjs`, and its banner no longer claims it reads no key and writes no file: it says the gate sends nothing on chain, that full verify writes build and test artifacts and that `scripts/preflight.ts` may read a loaded signer in memory. The gate docs in `docs/PHONE-COMPLETE-STEPS.md` and `docs/RUNBOOK.md` say the same and name the Foundry (`forge`) prerequisite before `gate:100`. `docs/RUNBOOK.md` now shows the full `finish:mainnet` commands with `RPC_URL` (`DRY_RUN=1` and `LIVE=1`), says `The keeper has not sent a liquidation transaction on chain 1 yet.`, says `Four files in deploy/termux/`, describes the supervisor restart as `keeper live` when `state/keeper-mode` is `live`, otherwise `keeper start`, and gives the rehearsal prerequisites (run after Step 1 with the operator key loaded and readiness `PASS 40/40`, with Foundry `anvil` installed). The `OPEN-WORK.json` item `ready-chenzo-r-main-1-fund-the-operator-to-cover` now names the `0.005` ETH (`5000000000000000` wei) target and states the operator already holds `6881669985099840` wei above it at 2026-12-19 04:32:37 PST, so no funding send is needed.
- **The gate repair.** While repairing `gate:100`, `npm run check:loops` failed on `scripts/deploy-check.ts is named by package.json but does not exist` because `cloud-brain/scripts/deploy-check.ts` is a nested path and the old loop-gate regex checked only its trailing `scripts/...` part. `scripts/loops-check.ts` now checks the full path including nested directories and still fails loudly on a missing script; `tests/loops-check.test.ts` proves both on a complete fixture and failed in the scratch copy `/tmp/loops-check-redproof` when the old regex was restored (2 tests failed, exit 1, restored sha256 matched, green 2 pass, 0 fail at 2026-12-19 06:04:47 PST).
- **The rule-gate fixture.** `npm run verify` also failed `tests/rule-gate.test.ts` R1 on the tracked `cloud-brain/test/09-deploy-script.test.ts` fixture, whose literal `WATCH_SOURCE_URL` had a keyed endpoint shape (`?token=watch-secret-1234`). The fixture now builds the same watch token at runtime, so the test still covers a tokened URL and the R1 scan passes; in the git-tracked scratch copy `/tmp/rule-gate-redproof` the old literal made `tests/rule-gate.test.ts` fail with `cloud-brain/test/09-deploy-script.test.ts: a keyed endpoint URL` (1 test failed, exit 1, restored sha256 matched, green 5 pass, 0 fail at 2026-12-19 06:11:03 PST).
- **The tests and red proofs.** `tests/gate-100.test.ts` adds the `verifyFailureReason` unit test and a failing-fake-npm CLI test that checks the first error line and the honest banner; `tests/phone-steps-fixes.test.ts` pins the phone doc prerequisite order, the tracked guide pointer, the gate docs honesty and Foundry prerequisite, the RUNBOOK fixes and the `OPEN-WORK.json` R-MAIN-1 target. Seven scratch-copy red proofs ran in `/tmp/phone-steps-redproof` from 05:59 to 06:00 PST (13:59 to 14:00 UTC): each break failed its named test with exit 1, each restored sha256 matched, and the combined focused run passed 17 tests, 0 fail, exit 0 at 2026-12-19 06:00:04 PST (14:00:04 UTC). `docs/TEST-RED-PROOFS.md` adds nine rows (one hundred seventy-five total); `docs/audit/phone-steps-audit-2026-12-19.md` records the fix record; `criticality.json`, `docs/CRITICALITY.md`, `docs/MAP.md`, `docs/NAMES.md`, `data/api-map.json` and `README.md` were refreshed by the sync scripts. No key was read or printed, no transaction was sent and no money moved.

## 2026-12-19 — readiness gate critical-fact guard and red proof (spec version 35)

spec-version: 35
spec-sha256: a7bf9fd6b07dd41c24f66055d74d38bb6d5cc26eceb5efe423581e316f45ccdd

- **The guard.** Added `enforceCriticalReadiness(entries, facts)` in `src/readiness.ts` and wired it into `scripts/preflight.ts` before printing and counting the 40 checks. The guard forces `signer key`, `keeper funded` and `signer is the contract operator` to FAIL when the raw signer, balance or on-chain operator fact is false, even if a row claims PASS or SKIP, and adds a missing critical row as FAIL. `tests/readiness-gates.test.ts` now builds all 40 checks as claimed PASS rows and proves each false raw fact forces `FAIL 39/40`. The readiness test files passed 90 tests, 90 pass, 0 fail at 2026-12-19 04:05:18 PST (source: `/tmp/readiness-focused.log`).
- **The red proof.** In the scratch copy `/tmp/readiness-redproof`, changing `if (facts[critical.fact]) continue;` to `if (true) continue;` in `src/readiness.ts` made the targeted test exit `1` from 04:06:31 to 04:06:32 PST (`AssertionError [ERR_ASSERTION]: signer key must not PASS when its raw fact is false`; source `/tmp/readiness-red.log`). Restoring the original file matched (`RESTORE_MATCH:yes`) and the same test exited `0` at 04:06:32 to 04:06:33 PST, 1 pass, 0 fail (source `/tmp/readiness-green.log`).
- **The current 35/40 trace.** A fresh read-only `scripts/preflight.ts` run against `https://ethereum-rpc.publicnode.com` with the mainnet env and secret variables unset exited `1` at 2026-12-19 04:06:43 to 04:06:44 PST (12:06:43 to 12:06:44 UTC), with 35 `PASS`, 5 `FAIL`, 0 `SKIP` and `READINESS: FAIL 35/40 (policy a9214d25a13e)` (source `/tmp/readiness-preflight-current.log`). Every PASS line traces to a file, environment or RPC read; the five FAIL rows are `signer key`, `keeper funded`, `signer is the contract operator`, `keeper authorised` and `owner separated from keeper`, all fixed by loading the operator key `0x7e0E77002DDb8482707086F9e3d97c8F9cd1350f` on the phone. The full trace and table are in [docs/verification/readiness-gate-proof-2026-12-19.md](verification/readiness-gate-proof-2026-12-19.md).
- **The gate.** On the rebased tree, `npm run verify` exited `0` over the window 2026-12-19 04:21:51 to 04:25:32 PST (12:21:51 to 12:25:32 UTC; source `/tmp/readiness-verify-rebased.log`).
- **The docs.** `docs/verification/readiness-gate-proof-2026-12-19.md`, the new `docs/TEST-RED-PROOFS.md` row (one hundred sixty-six total), `docs/INDEX.md`, `docs/MAP.md`, `data/api-map.json`, `controls.json`, `docs/CONTROLS.md`, `docs/NAMES.md` and this entry. No key was read or printed, no transaction was sent and no money moved.

## 2026-12-19 — first-send rehearsal on a local mainnet fork (spec version 35)

spec-version: 35
spec-sha256: a7bf9fd6b07dd41c24f66055d74d38bb6d5cc26eceb5efe423581e316f45ccdd

- **The result.** `MAINNET_FORK_RPC_URL` was unset at 2026-12-19 11:58:37 UTC (03:58:37 PST). `npm run rehearse:first-send` exited `1` from 11:58:37 to 11:58:38 UTC (03:58:37 to 03:58:38 PST), printed the local-mainnet-fork banner and `REFUSED: FORK_RPC_UNSET — MAINNET_FORK_RPC_URL is not set. ... this is a refusal, not a pass.` No anvil fork started, no liquidation was simulated, no transaction was sent on mainnet or on a fork, no key was read and no database row was written. Source: shell environment check and captured command output on the branch based on `c6c2486`.
- **The code.** `scripts/rehearse-first-send.ts` starts a local anvil fork of Ethereum mainnet on `MAINNET_FORK_PORT` (default `8548`), runs `scripts/preflight.ts` with the phone signer environment and requires `READINESS: PASS 40/40` with 0 skipped from `parseReadiness`/`readinessRefusal`, verifies chain 1, code, owner `0xbdf5cC5F73e81E5BE2d495f04BAc1A864372407a`, operator `0x7e0E77002DDb8482707086F9e3d97c8F9cd1350f` and unpaused state on the live FlashLiquidator `0xeD36Fb8eb38804bf3E9685aeEc9190E36BDeC0Fa`, prepares one liquidation from the watchlist, simulates it with `eth_call` from the operator, sends it only to the local fork as the impersonated operator, and reads the receipt, `Liquidated` event, owner token delta, contract balance, oracle prices and gas cost. `src/first-send-rehearsal.ts` holds the pure refusal rules and orchestration, including the exact USD8 floor (gas cost plus the policy margin, $0.01) and net check; it prints the no-mainnet-send banner, gas cost, bonus, floor and net, and returns exit 1 on every refusal. `package.json` adds `rehearse:first-send`, `docs/RUNBOOK.md` names it and links this proof, and `criticality.json`, `docs/CRITICALITY.md`, `docs/MAP.md`, `docs/NAMES.md`, `data/api-map.json` and `README.md` were refreshed by the sync scripts; `strictness.json` moves `reviewedDegradations` from `185` to `201` for the new refusal catches and reviewed fallbacks in `src/first-send-rehearsal.ts` and `scripts/rehearse-first-send.ts`.
- **The tests.** `tests/first-send-rehearsal.test.ts` ran at 12:01:34 to 12:01:37 UTC (04:01:34 to 04:01:37 PST): 4 tests, 4 pass, 0 fail, duration 2394 ms, exit 0. It proves the pass path and every refusal path (`FORK_RPC_UNSET`, `FORK_RPC_INVALID`, `FORK_BLOCK_INVALID`, `FORK_START_FAILED`, `FORK_NOT_LOCAL`, `READINESS_REFUSED`, `FORK_READ_FAILED`, `FORK_CHAIN_REFUSED`, `CONTRACT_MISSING`, `CONTRACT_STATE_REFUSED`, `NO_LIQUIDATABLE_ACCOUNT`, `NO_SWAP_PATH`, `PATH_NOT_ALLOWED`, `SIMULATION_REVERTED`, `LIQUIDATION_REVERTED`, `NO_LIQUIDATED_EVENT`, `OWNER_NOT_PAID`, `CONTRACT_BALANCE_NOT_EMPTY`, `PROFIT_NOT_POSITIVE`, `BONUS_NOT_POSITIVE`, `FLOOR_POLICY_REFUSED`, `NET_BELOW_FLOOR`) by copying a valid input to a scratch file first, breaking one field, and requiring exit 1, the named code, no pass and no later stage; a subprocess run with `MAINNET_FORK_RPC_URL` deleted proves `REFUSED: FORK_RPC_UNSET` and exit 1. `docs/verification/first-send-rehearsal.md` records the result, the read times and the fork test plan. A real anvil fork run is not yet done because no fork RPC is configured. `npm run verify` exited `0` from 12:04:35 to 12:10:52 UTC (04:04:35 to 04:10:52 PST): unit `1833` pass, relay `15` pass, balance `16` pass, Forge contract `66` pass, audit `80` pass, strict OK with `0` problems, fleet PASS `8`/`8`; an earlier run ended at 12:04:07 UTC (04:04:07 PST) with exit `1` only on a stale `data/api-map.json`, fixed by `npm run integrity:sync`.

## 2026-12-19 — post-merge Cloud Brain gate proof (spec version 35)

spec-version: 35
spec-sha256: a7bf9fd6b07dd41c24f66055d74d38bb6d5cc26eceb5efe423581e316f45ccdd

- **The proof.** Tested `main` head `bd5d2fd558810d5d643a8a3747a46ed0f1b3ce92` on 2026-12-19 from 11:25:30 UTC (03:25:30 PST), with Cloud Brain merge commits `411efa0` and `4c12d0b` in the history. `npm ci` exited `0` (`43` packages added, `44` audited, `0` vulnerabilities, one `esbuild@0.28.2` install-scripts warning), `npm run brain:verify` exited `0` from 11:26:09 to 11:26:21 UTC (03:26:09 to 03:26:21 PST; typecheck clean, `44` tests pass, `0` fail, `14` mutation rules all caught), `npm run verify` first exited `1` at 11:30:09 UTC (03:30:09 PST) on two failing tests, and after the fixes `npm run verify` exited `0` from 11:31:48 to 11:36:07 UTC (03:31:48 to 03:36:07 PST; unit `1829` pass, relay `15` pass, balance `16` pass, Forge contract `66` pass, audit `80` pass, strict `0` problems, fleet `PASS 8 FAIL 0 of 8`). `npm run build` exited `0` from 11:31:50 to 11:32:03 UTC (03:31:50 to 03:32:03 PST). `npm run gate:100` exited `1` from 11:36:39 to 11:40:16 UTC (03:36:39 to 03:40:16 PST) with `PASS 11 FAIL 1 of 12 lines`; the one `FAIL` line is `readiness 40-check: FAIL 35/40` at 11:36:42 UTC (03:36:42 PST), source `https://ethereum-rpc.publicnode.com` via `scripts/preflight.ts`, with failing rows `signer key`, `keeper funded`, `signer is the contract operator`, `keeper authorised` and `owner separated from keeper` because this workspace has no keeper signer configured. The full result is in [docs/verification/post-merge-gate-2026-12-19.md](verification/post-merge-gate-2026-12-19.md). No key was read or printed, no transaction was sent and no money moved.
- **The fixes.** The merged Cloud Brain tree broke three repository gates: `.github/workflows/self-heal.yml` had no `timeout-minutes` and hardcoded `runs-on: ubuntu-latest` (workflow gate, 2 violations), `docs/RUNBOOK.md` did not name the five new scripts `brain:deploy`, `brain:mutation`, `brain:test`, `brain:typecheck` and `brain:verify` (docs gate, 5 problems), and `criticality.json` had no tier for `.github/workflows/self-heal.yml` (criticality gate, untiered file). The workflow now uses `runs-on: ${{ vars.CI_RUNNER || 'ubuntu-latest' }}` with `timeout-minutes: 20`; the runbook has a `Cloud Brain checks` section naming all five scripts; `criticality.json` adds the workflow at tier 3 and `criticality:sync` and `layout:sync` refreshed `docs/CRITICALITY.md` and `README.md`. Red proof: `tests/workflows-check.test.ts` (exit 1, 2 violations) and `tests/doc-constants.test.ts` (exit 1, 5 problems) failed before the fixes at 11:30:56 to 11:30:58 UTC (03:30:56 to 03:30:58 PST); green rerun at 11:41:31 to 11:41:34 UTC (03:41:31 to 03:41:34 PST) passed `6/6` and `20/20`, and `npm run check:criticality` exited `0`.
- **The docs.** `docs/verification/post-merge-gate-2026-12-19.md`, `.github/workflows/self-heal.yml`, `docs/RUNBOOK.md`, `criticality.json`, `docs/CRITICALITY.md`, `README.md` and this entry. No send, no money moved, no key, no DB write.

## 2026-12-19 — clean-clone gate result for 45b25db (spec version 35)

spec-version: 35
spec-sha256: a7bf9fd6b07dd41c24f66055d74d38bb6d5cc26eceb5efe423581e316f45ccdd

- **The check.** A fresh clone of `main` at `45b25dbf0772cf4ab5061974071a86dc7d89068b` was tested read-only on 2026-12-19 from 03:03:12 to 03:09:53 PST (11:03:12 to 11:09:53 UTC). `npm ci` exited `0` at 03:03:23 PST (`43` packages added, `44` audited, `0` vulnerabilities, one install-scripts warning for `esbuild@0.28.2`), `npm run verify` exited `0` at 03:06:57 PST with no `FAIL` line, and `npm run gate:100` exited `1` at 03:09:53 PST with `PASS 11 FAIL 1 of 12 lines`. The one `FAIL` line is `readiness 40-check`: `FAIL 35/40` at 03:07:14 PST, source `https://ethereum-rpc.publicnode.com` via `scripts/preflight.ts`, with failing rows `signer key`, `keeper funded`, `signer is the contract operator`, `keeper authorised` and `owner separated from keeper`. A matching mainnet-environment `scripts/preflight.ts` run exited `1` and printed `READINESS: FAIL 35/40 (policy a9214d25a13e)` at 03:11:49 PST; all five rows fail because the clean clone holds no signer key. This is not a non-money code bug, so no code was changed. The full result is in [docs/verification/gate-result-latest.md](verification/gate-result-latest.md). No key was read or printed, no transaction was sent and no money moved.
- **The docs.** `docs/verification/gate-result-latest.md` and this entry.

## 2026-12-19 — Etherscan source verification input for the mainnet FlashLiquidator (m148, spec version 35)

spec-version: 35
spec-sha256: a7bf9fd6b07dd41c24f66055d74d38bb6d5cc26eceb5efe423581e316f45ccdd

- **The change.** Added [docs/verification/ETHERSCAN.md](verification/ETHERSCAN.md), [docs/verification/flash-liquidator.standard-input.json](verification/flash-liquidator.standard-input.json) and [docs/verification/check-source.mjs](verification/check-source.mjs) for the live mainnet FlashLiquidator at `0xeD36Fb8eb38804bf3E9685aeEc9190E36BDeC0Fa` on chain id 1. The Standard JSON input is generated from `contracts/FlashLiquidator.sol` and compiles with local solc `v0.8.26+commit.8a97fa7a`, optimizer enabled 200 runs and `cancun` with 0 errors and 0 warnings. The doc states the seven constructor arguments in order (`owner`, `operator`, `vault`, `pool`, `router`, `oracle`, `minProfitBps` 10), the 448-character ABI-encoded arguments, the exact Etherscan V2 `verifysourcecode` command with the `YOUR_ETHERSCAN_API_KEY` placeholder, and the one-line keyless check `node docs/verification/check-source.mjs`. No key was read or used, nothing was submitted, no transaction was sent and no database row was written.
- **The proof.** On 2026-12-19 at 02:54:21 PST (10:54:21 UTC), publicnode chain 1 at block 26663940, the deploy transaction `0x8b68b9307ff511e39e0b63005c62fc49baa5706b8d6f08dcd6e9d8a74a982433` calldata is 8,605 bytes = 8,381 creation bytes + 224 argument bytes and equals the compiled input plus the seven arguments exactly. The compiled runtime with immutables filled (`vault` 4 slots, `pool` 4, `router` 6, `oracle` 1, `owner` 9) equals the live `eth_getCode` byte-for-byte: 7,678 bytes, `keccak256` `0xd27317611a102d5648e88f5ec59dbea449801357da64578054a886452adcda47`; creation bytecode hash `0x6e795b6566a292157e024ece43be7a1142497fa5baf13e3442ea1067fe11cd49`. The deploy receipt read at 02:49:45 PST from `https://eth.drpc.org` and `https://cloudflare-eth.com` is status `0x1`, block 26624213, contract address matches, gas used `1785652`; publicnode and flashbots returned `null` for the receipt and that failed read is recorded. The keyless check exits 0 on the committed file and exits 1 when one source character is changed.
- **The docs.** `docs/verification/ETHERSCAN.md`, `docs/verification/flash-liquidator.standard-input.json`, `docs/verification/check-source.mjs`, `docs/MAINNET-DEPLOY.md` (source verification row now points to the input and doc) and this entry. No send, no money moved, no key, no DB write.

## 2026-12-18 — mainnet finish target 0.005 ETH and owner pays only send plus gas (m137, spec version 35)

spec-version: 35
spec-sha256: a7bf9fd6b07dd41c24f66055d74d38bb6d5cc26eceb5efe423581e316f45ccdd

- **The change.** The phone mainnet finish target is now the keeper signer gas floor, `0.005` ETH (`MIN_SIGNER_ETH` default), not `0.125` ETH. `src/finish-plan.mjs` exports `MIN_SIGNER_ETH_DEFAULT = '0.005'`, `FINISH_TARGET_ETH = MIN_SIGNER_ETH_DEFAULT`, `FINISH_TARGET_WEI = 5_000_000_000_000_000n` and `FINISH_MAX_SEND_WEI = FINISH_TARGET_WEI`; `src/config.ts` (`MIN_SIGNER_ETH` default) and `src/phone-command.ts` (`signerFloorWei`) import the same default. `planFunding` now computes `sendWei` first, then `gasWei = sendWei === 0n ? 0n : transferGas * gasPrice` and `requiredOwnerWei = sendWei === 0n ? 0n : sendWei + gasWei`. When the operator already holds the target (today `6881669985099840` wei against `5000000000000000` wei), the owner needs `0` wei and no funding transaction is sent. When a send is needed, the owner must hold only that send plus `21,000` gas times the gas price, and any shortfall stops on the exact `finish: STOP —` line naming the send plus gas wei; every refusal stays loud and safe. `scripts/mainnet-status.mjs` prints the zero-send target line and requires the operator balance read before planning, so a failed read is `FAILED`, never zero. The baked STOP line and docs now name `0.005` ETH (`5000000000000000` wei), and the mainnet status sample is the clean read-only run on 2026-12-18 at 23:08:45–23:08:47 UTC, block `26660425`: owner `182879385719561` wei, operator `6881669985099840` wei, owner needs `0` wei, shortfall `0` wei, readiness `FAIL 35/40` with no signer key loaded. No send, no key, no money moved, no DB write.
- **The code and docs.** `src/finish-plan.mjs`, `src/finish-plan.d.mts`, `src/phone-finish.ts`, `src/phone-command.ts`, `src/config.ts`, `scripts/mainnet-status.mjs`, `src/gate-100-core.mjs`, `scripts/gate-100.mjs`, `tests/finish-mainnet.test.ts`, `tests/mainnet-status.test.ts`, `tests/gate-100.test.ts`, `tests/doc-constants.test.ts`, `tests/readiness-gates.test.ts`, `spec/keeper.spec.json` (`numbers.finishTargetWei`, version 35), `docs/PHONE-COMPLETE-STEPS.md`, `docs/phone-finish.html`, `docs/READINESS.md`, `docs/RUNBOOK.md`, `docs/INDEX.md`, `README.md`, `AGENTS.md`, `criticality.json`, `docs/TEST-RED-PROOFS.md` and the generated docs carry the change. `docs/TEST-RED-PROOFS.md` adds three rows (one hundred sixty-five total with the seven m125 rows from `64e8124`) for finish-target drift, the owner check charging the full target, and the owner check dropping transfer gas. The phone's local uncommitted patch to `src/finish-plan.mjs` and `src/phone-finish.ts` is superseded by this commit; drop it with `git checkout -- src/finish-plan.mjs src/phone-finish.ts` before `git pull --ff-only`.
- **The tests.** `tests/finish-mainnet.test.ts` pins the `0.005` ETH target to `MIN_SIGNER_ETH_DEFAULT` and `signerFloorWei`, pins the config and phone-command sources to the shared default, checks zero owner requirement when the operator holds the target (using the current on-chain balances), checks the actual send plus gas owner requirement, and checks the STOP line carry both send and gas. Other pinned tests cover status, gate, docs constants and readiness.
- **Evidence.** Focused tests on 18 December 2026: `tests/finish-mainnet.test.ts`, `tests/mainnet-status.test.ts`, `tests/gate-100.test.ts`, `tests/doc-constants.test.ts`, `tests/readiness-gates.test.ts` and `tests/config-alias.test.ts` 109 pass, 0 fail; `tests/finish-mainnet.test.ts` alone 21 pass, 0 fail. Red proofs: setting `FINISH_TARGET_WEI` back to `125000000000000000n` failed 6 tests (`actual: 125000000000000000n, expected: 5000000000000000n` and `actual: 118118330014900160n, expected: 0n`); setting `requiredOwnerWei = targetWei + gasWei` failed 4 tests (`actual: 5420000000000000n, expected: 4420000000000000n`); setting `requiredOwnerWei = sendWei` failed 3 tests (`actual: 4000000000000000n, expected: 4420000000000000n`); all restored green. Unit suite: 1829 tests, 1829 pass, 0 fail. `npm run check:strict` reports 207 files (src + scripts, .ts and .mjs) + 148 test files, 0 silent catches, 0 silent fallbacks, 0 un-awaited promises, 0 dropped emit results, 0 suppressions, 0 task markers, 0 untyped escapes, 31 counted test doubles, 185 reviewed degradations. `npm run verify` exits 0. Real read-only dry run and clean no-signer status at 2026-12-18 23:08:45–23:08:47 UTC (`https://ethereum-rpc.publicnode.com`, chain 1, block 26660425): dry run exit 0, owner needs `0` wei, send `0` wei, no STOP; status exit 0, readiness `FAIL 35/40` (signer key, keeper funded, signer is the contract operator, keeper authorised, owner separated from keeper). No send, no key, no DB write.

## 2026-12-18 — owner floor default 1 bps and preflight adoption (m136, spec version 34)

spec-version: 34
spec-sha256: d1305e9556087a3c6e027b82de89ae12a8207617174280dc8e8ace593c58fd60

- **The change.** Closed the owner floor coupling from m128. `DEFAULT_PROFIT_FLOOR_BPS` in `src/config.ts` is now `TARGET_MIN_PROFIT_BPS` (1 bps), the owner target from m122 and the lowest non-zero value, so the deploy floor, the owner script and the repo default are one constant. `scripts/preflight.ts` now calls `profitFloorWiring` in `src/readiness.ts`, the same rule as the keeper: when `PROFIT_FLOOR_BPS` is unset it adopts the chain's `minProfitBps` (10 on 2026-12-18 until Chenzo's cold owner key sends `setMinProfitBps(1)`), and when `PROFIT_FLOOR_BPS` is set it pins the value and a mismatch fails the constructor row. After the owner change neither preflight nor the keeper needs an env edit. `src/market.ts` refusal text now says to delete the pinned value to adopt the chain; `src/spec.ts`, `spec/keeper.spec.json`, `.env.example`, `docs/GLOSSARY.md`, `docs/POLICY.md`, `docs/RUNBOOK-OPS.md`, `docs/MAKE-A-TRADE.md`, `docs/GETTING-STARTED.md`, `docs/TERMUX.md`, generated `docs/REFERENCE.md`, `docs/NAMES.md`, `docs/MAP.md` and `data/api-map.json` state the same rule. No send, no deploy, no key, no money moved, no DB write.
- **The tests.** `tests/config-alias.test.ts` pins the 1 bps default to `TARGET_MIN_PROFIT_BPS`, pins `spec/keeper.spec.json`'s `profitFloorDefaultBps` to the code constant, and tests the preflight rule for chain 10 and chain 1 with the env unset, a pinned match and a pinned mismatch, plus the static wiring to `profitFloorWiring`.
- **Evidence.** Red proofs on 18 December 2026: changing `DEFAULT_PROFIT_FLOOR_BPS` to `10` failed 4 tests in `tests/config-alias.test.ts` (`'10' !== '1'`, exit 1); changing `profitFloorWiring` to compare the default when env is unset failed 1 test (`the current chain value 10 must not fail preflight`, exit 1); changing `spec/keeper.spec.json` `profitFloorDefaultBps` to `10` failed 1 test (`spec/keeper.spec.json must state the same default as src/config.ts`, exit 1). All restored green. Focused `tests/config-alias.test.ts` 25 pass and `tests/readiness-checks.test.ts` 44 pass (69 pass, 0 fail). `npm run check:strict` reports 0 silent catches, 0 silent fallbacks, 0 un-awaited promises, 0 dropped emit results, 0 suppressions, 0 task markers, 0 untyped escapes, 31 counted test doubles, 171 reviewed degradations; unit suite 1794 tests, 1794 pass, 0 fail; `npm run verify` exits 0. No send, key, deploy or live setting change.

## 2026-12-18 — clean mainnet Borrow log scan with a host cooldown breaker (m124, spec version 33)

spec-version: 33
spec-sha256: b6a0e973455188c7069289e238851ea26d663f68120c46f322e95ec5ff4950b1

- **The change.** Chenzo restarted the phone keeper at 05:13:58 PT on 2026-12-18 and the live log showed two ERROR lines per 100-block Borrow chunk: `ethereum-rpc.publicnode.com` answered HTTP 403 (invalid parameters or archive token required) and `rpc.flashbots.net` answered HTTP 429 over rate limit, with the full request body printed, before `mainnet.gateway.tenderly.co` answered. `src/borrowers.ts` now skips `rpc.flashbots.net` for Borrow log ranges (it stays in the HTTP read list), parses an HTTP 403 or 429 into a host cooldown of 300 seconds after one concise ERROR line with host, status, cooldown, range and error detail, and drops the request body. A cooled host is skipped on later chunks instead of being called on every chunk; a host refused only for the chunk size is not cooled, so the range split still retries it. If every host is in cooldown the scan fails closed without splitting and keeps the cursor on the first unread block; the next refresh after the cooldown retries that block. A scan that completes logs `scanned <from>..<to> for Borrow events in <ms> ms` at debug. Live read-only check at 13:29Z / 05:29 PST: a 5000-block scan from block 26,652,539 to 26,657,539 read 51 chunks in 5810 ms and added 243 borrowers with 0 error lines; a 10-chunk scan from 26,245,256 to 26,246,255 logged one publicnode 403 cooldown line and one tenderly 429 cooldown line, completed via cloudflare-eth.com in 1922 ms and added 56 borrowers. No send, no key change, no live setting change.
- **The code and docs.** `src/borrowers.ts` carries the breaker, concise failure line and flashbots skip; `tests/borrowers.test.ts` expands to 11 tests; `scripts/mutation-check.mjs` adds 6 mutations (108 total); `criticality.json`, `docs/KEYS.md`, `docs/TEST-RED-PROOFS.md` and the generated docs carry the change.
- **Evidence.** Red proofs on 18 December 2026: disabling the cooldown check in `src/borrowers.ts` failed `tests/borrowers.test.ts` (1 test failed, exit 1); disabling the flashbots skip failed 1 test (exit 1); disabling the all-hosts-cooling guard failed 2 tests (exit 1). All restored green: `tests/borrowers.test.ts` 11 pass, 0 fail. `npm run test:mutation` exits 0 with 107 mutations, every one caught; `npm run check:strict` reports 0 silent catches, 0 silent fallbacks, 0 un-awaited promises, 0 dropped emit results, 0 suppressions, 0 task markers, 0 untyped escapes, 31 counted test doubles, 171 reviewed degradations; unit suite 1790 tests, 1790 pass, 0 fail; `npm run verify` exits 0.

## 2026-12-18 — six-link debt loop check with one alert on any break (q22/t22, spec version 33)

spec-version: 33
spec-sha256: b6a0e973455188c7069289e238851ea26d663f68120c46f322e95ec5ff4950b1

- **The change.** Queue rows `q22-debt-loop` and `t22` code side: `src/debt-loop.ts` holds the six-link debt loop check — borrower health before and after (below 1.00 then improved), fresh positive oracle price, successful liquidation call with our contract as liquidator and covered debt at or below requested, allowed swap path with at least one swap and output at or above minimum, owner credit at or above expected profit, and gas spent matching gas used times effective gas price within cap with net profit above the floor. Every link needs its own source and UTC read time; the report prints value, source, UTC and Pacific time per link. `scripts/debt-loop.ts` (`npm run debt-loop`) reads one evidence file from `state/debt-loop.json` or a path argument, prints PASS or FAIL per link, sends one error alert through every configured alert channel on any break, prints `ALERT NOT SENT` when none is configured, and exits 1; a missing file fails loudly. The check reads no key, sends no transaction and writes no file. No live receipt exists yet, so `q22-debt-loop` and `t22` stay queued waiting on the first real send.
- **The code and docs.** `src/debt-loop.ts`, `scripts/debt-loop.ts`, `tests/debt-loop.test.ts`, `package.json` (`debt-loop`), `criticality.json`, `docs/DEBT-LOOP.md`, `docs/RUNBOOK.md`, `docs/POLICY.md`, `docs/TEST-RED-PROOFS.md`, `docs/INDEX.md` and the generated docs.
- **Evidence.** Six red proofs on 18 December 2026, one per link: disabling the healthy-borrower check, stale-price check, missing-event check, allowed-path check, short-credit check and gas-cap check each failed `tests/debt-loop.test.ts` (1 test failed, exit 1); all restored green (10 pass, 0 fail). No send, key, deploy or live change.

## 2026-12-18 — colored phone terminal logs, keeper help and guided hints (spec version 33)

spec-version: 33
spec-sha256: b6a0e973455188c7069289e238851ea26d663f68120c46f322e95ec5ff4950b1

- **The change.** The phone keeper output is readable on a small screen: color by level (info cyan, success green, warn yellow, error red), dim PT-first timestamps with seconds, aligned `label : value` fields, terminal-only section headers (`STARTUP`, `READINESS`, `GATES`, `SENDS`, `ERRORS`) and a `Hint:` next step on `keeper status`, `keeper logs`, `keeper guide` and `keeper help`. `keeper guide` is a new subcommand: an interactive numbered menu in a terminal (type a number, `q` quits) and the full guide in a pipe. `keeper help` lists every keeper command and daily check (`npm run ready`, `gate:100`, `replay`, `report`, `status:mainnet`, `once`, `verify`) with one-line plain words plus hints for readiness failure, stale lock, stopped keeper, live block, low operator balance, wrong operator, no log and no-color mode. Color is used only when the output stream is a TTY and NO_COLOR, FORCE_COLOR=0, TERM=dumb and CI are absent; pipes, log files and CI get plain text. `keeper logs` styles stored lines at display time and redacts secrets before printing; log files keep the exact `[utc | PT] LEVEL message {meta}` shape. `log.success` is additive and `liquidation confirmed` uses it. No key, password, send, contract change or install.
- **The code and docs.** `src/terminal-style.ts`, `src/keeper-help.ts`, `src/logger.ts`, `src/keeper.ts`, `src/index.ts`, `src/phone-command.ts` (`guide` subcommand), `scripts/keeper-command.ts`, `tests/terminal-style.test.ts`, `tests/keeper-help.test.ts`, `tests/logger.test.ts`, `tests/keeper-command.test.ts`, `criticality.json`, `docs/TERMUX.md`, `docs/RUNBOOK.md`, `docs/CHANGELOG.md`, `docs/TEST-RED-PROOFS.md`, `docs/INDEX.md` and the generated docs.
- **Evidence.** Red proofs on 18 December 2026: ignoring NO_COLOR in `src/terminal-style.ts` failed `tests/terminal-style.test.ts` (1 test failed, exit 1); making a stale lock miss its hint in `src/keeper-help.ts` failed `tests/keeper-help.test.ts` (1 test failed, exit 1); both restored green. `tests/terminal-style.test.ts` 10 pass, `tests/keeper-help.test.ts` 8 pass, `tests/logger.test.ts` 12 pass, `tests/keeper-command.test.ts` 44 pass; the fresh-pull sample is recorded in the task report. No send, key, deploy or live change.

## 2026-12-18 — one deploy process gate with five agents, proof and rollback (m123, spec version 33)

spec-version: 33
spec-sha256: b6a0e973455188c7069289e238851ea26d663f68120c46f322e95ec5ff4950b1

- **The change.** Queue rows `dep-1`, `q21-deploy-process` and `t21` pass line: the deploy gate requires `npm run verify` exit 0, a real-state proof, a `public.completed_stages` row, an exact rollback line and five agent passes. `src/deploy-gate.ts` holds the pure rules; `scripts/deploy-gate.ts` (`npm run deploy:gate`) starts five agents on every run: `124e55c4` verify, `e1d2386b` real-state-proof, `bd229a74` completed-stage, `c0b40c0e` rollback-line and `76c1c65c` deploy-process. The proof is a read-only RPC read of `eth_chainId` and `eth_blockNumber` with source, value, UTC and California read time; it refuses a wrong chain, stale proof, missing field or missing agent report. The stage agent reads a `public.completed_stages` row from `DEPLOY_GATE_STAGE_JSON` or `state/deploy-gate-stage.json`; the rollback agent requires exact backticked commands in `docs/ROLLBACK.md` for `scripts/deploy.ts` and `.github/workflows/deploy.yml`; the process agent requires the workflow and `scripts/deploy.ts --confirm` to call the same gate. `scripts/deploy.ts --confirm` now runs `npm run deploy:gate` before it reads the deploy key; `.github/workflows/deploy.yml` runs `npm run deploy:gate` as the first deploy step. The gate reads no key, sends no transaction and changes no chain state. No contract change, no deploy, no send.
- **The code and docs.** `src/deploy-gate.ts`, `scripts/deploy-gate.ts`, `tests/deploy-gate.test.ts`, `scripts/deploy.ts`, `.github/workflows/deploy.yml`, `package.json` (`deploy:gate`), `scripts/mutation-check.mjs` (100 mutations), `criticality.json`, `docs/CHANGELOG.md`, `docs/POLICY.md`, `docs/RUNBOOK.md`, `docs/TEST-RED-PROOFS.md` and `docs/INDEX.md` carry the change; the generated docs are refreshed by the repository sync scripts.
- **Evidence.** Red proofs on 18 December 2026: disabling the missing verify exit 0 check in `src/deploy-gate.ts` failed `tests/deploy-gate.test.ts` (1 test failed, exit 1); disabling the missing rollback row check failed `tests/deploy-gate.test.ts` (1 test failed, exit 1); both restored green (13 pass, 0 fail). `tests/deploy-gate.test.ts` passes 13 tests, including a CLI run against a mock RPC and fake npm that exits 0 only when verify exits 0. `npm run check:strict` and `npm run verify` exit 0; `npm run test:mutation` exits 0 with 100 mutations caught. No send, key, deploy or live change.

## 2026-12-18 — dollar profit floor: gas cost plus one cent (m122, spec version 33)

spec-version: 33
spec-sha256: b6a0e973455188c7069289e238851ea26d663f68120c46f322e95ec5ff4950b1

- **The change.** Chenzo, 2026-12-17 22:29 PT: "Sety floor as low as possible just to cover gas and make 1 cent". The keeper floor is now the dollar rule `netUsd >= gasCostUsd + minProfitOverGasUsd`: net after gas and the L1 fee must be at least gas cost plus `0.01` USD. `src/profit-floor.ts` holds the one formula and all checks call it: policy evaluate (rule `minProfitOverGasUsd`), sizing, fee bid, tip share, bundle, payout via `minProfitUnits`, contest and replay. `policy.json` sets `minProfitOverGasUsd: 0.01`; `MIN_PROFIT_OVER_GAS_USD` overrides it; the old `minNetProfitUsd` setting is gone. Contract side, prepared only: `contracts/FlashLiquidator.sol` accepts `setMinProfitBps(0)` but makes `_profitFloor` zero, so a zero-profit route passes; `setMinProfitBps(1)` keeps the positive-profit check and is the safe target. `src/min-profit-bps.ts` enforces that target and the owner lock; `scripts/set-min-profit-bps.ts` (`CHAIN_ID=1 npm run set:min-profit-bps -- --confirm`, dry run by default) refuses any sender that is not cold owner `0xbdf5cC5F73e81E5BE2d495f04BAc1A864372407a`, requires chain 1, checks the checksummed contract, prints the plan and gas cost first, and reads `minProfitBps()` back as 1. No deploy, no live send, no contract write has happened; the live mainnet contract still reads `minProfitBps = 10` and waits on Chenzo's cold owner key.
- **The code and docs.** `src/profit-floor.ts`, `src/min-profit-bps.ts`, `scripts/set-min-profit-bps.ts`, `src/policy.ts`, `src/sizing.ts`, `src/gas-bid.ts`, `src/bundle.ts` (through the floor passed by the keeper), `src/prepared.ts`, `src/payout.ts`, `src/market.ts`, `src/competition.ts`, `src/replay.ts`, `src/replay-loop.ts`, `src/keeper.ts`, `src/roll.ts`, `src/price-hook.ts`, `src/integrity.ts`, the policy/analysis scripts and `.env.example` carry the change; `tests/profit-floor.test.ts`, `tests/min-profit-bps.test.ts`, `tests/policy.test.ts`, `tests/gas-bid.test.ts`, `tests/sizing.test.ts`, `tests/execute.test.ts` and the affected suites carry the tests; `scripts/mutation-check.mjs` adds 8 mutations (98 total); `package.json` adds `set:min-profit-bps`; `spec/keeper.spec.json` moves to version 33; `controls.json`, `criticality.json`, `data/doc-claims.json` and the generated docs follow; `AGENTS.md`, `docs/POLICY.md`, `docs/RUNBOOK.md`, `docs/COMPETITION.md`, `docs/FRONT-RUNNING.md`, `docs/PRICE-HOOK.md`, `docs/REPORTING.md`, `docs/VOCABULARY.md`, `docs/GLOSSARY.md`, `docs/SECURITY.md` and `docs/PROFIT-AUDIT-REAL.md` carry the rule and its source; `docs/TEST-RED-PROOFS.md` adds rows 131 and 132 (one hundred thirty-two total).
- **Evidence.** Focused tests on 18 December 2026: `tests/profit-floor.test.ts` 6 pass, `tests/min-profit-bps.test.ts` 17 pass, `tests/policy.test.ts` 37 pass; affected suites (`policy`, `gas-bid`, `limits`, `competition`, `execute`, `replay`, `replay-loop`, `roll`, `prepared`, `min-profit-bps`, `owner-key`, `operator-rotation`, `sizing`, `price-hook`) pass. Red proofs: dropping the margin in `requiredNetProfitUsd` failed 3 policy tests including the floor-above-gas-plus-cent test; disabling the floor condition in `profitFloorVerdict` failed 5 policy tests including the net-below-gas-plus-cent test; both restored green. `npm run test:mutation` exits 0 with 98 mutations, every one caught; `npm run check:strict` reports 0 silent catches, 0 silent fallbacks, 0 un-awaited promises, 0 dropped emit results, 0 suppressions, 0 task markers, 0 untyped escapes, 29 counted test doubles, 169 reviewed degradations; unit suite 1713 tests, 1713 pass, 0 fail; `npm run verify` exits 0. No send, key or live setting change; the live mainnet contract still reads `minProfitBps = 10` and waits on Chenzo's cold owner key.

## 2026-12-18 — owner-only rescue script, Base build records and future ETH plan (m108, spec version 32)

spec-version: 32
spec-sha256: 81db2dd71625a45500e56a8ea4ac086a58e2a602c6844382b90341178dd0f308

- **The change.** Closed the code-side cash-out gaps from bd m107 and e1d m114 without deploying or changing any live contract. `scripts/rescue-tokens.ts` (`npm run rescue:tokens`, dry run by default, `--confirm` to send) is owner-only: it reads the Aave pool's `getReservesList()`, reads each reserve's symbol, decimals and `balanceOf(contract)`, and calls `rescueToken(token, cold owner 0xbdf5cC5F73e81E5BE2d495f04BAc1A864372407a, balance)` for each non-zero balance with pinned EIP-1559 fees. `src/owner-rescue.ts` locks the recipient to the cold owner, refuses any other recipient and a zero amount, and checks after every receipt that the contract balance is zero and the cold owner gained the amount; the script never reads `PRIVATE_KEY`, `DEPLOY_KEY` or the keeper keystore. Base v4 is now recorded as an older hash-only build whose code hash `0x58aae663…` differs from the current source at commit `30aec62` (`contracts/FlashLiquidator.sol` last changed in `d50f872`), whose compiled hash is `0xe2d1c0c3…`; Base v2 is recorded as unverified because its on-chain hash `0x56b94b1c…` matches none of the 11 committed revisions `d50f872` back to `b45ba7b`. Reads were taken on Base at block 71,913,681 (2026-12-18T05:51:51Z). Native ETH rescue remains absent on the current contract (G2); the written plan only for a future contract version with owner-only ETH sweep and rescue locked to the cold owner is in `docs/RESCUE.md`. The Base v1-v3 old operator pause/zero-transfer runbook for Chenzo is recorded there and was not executed. No contract change, no deploy, no send, no key change.
- **The code and docs.** `src/owner-rescue.ts`, `scripts/rescue-tokens.ts`, `src/allow-paths.ts` (optional action name for the owner-key refusal), `tests/owner-rescue.test.ts`, `tests/owner-key.test.ts` and `tests/operator-rotation.test.ts` carry the code and tests; `scripts/mutation-check.mjs` adds 5 mutations (90 total); `package.json` adds `rescue:tokens`; `spec/keeper.spec.json` moves to version 32 and records Base v4/v2 status, the rescue script and the current source hash; `data/executor-deployment.json` updates the v4 record and adds the v2 record; `docs/RESCUE.md`, `docs/INDEX.md`, `docs/RUNBOOK.md`, `docs/MAINNET-DEPLOY.md`, `docs/LIQUIDATION.md` and `scripts/contract-address-check.mjs` carry the docs and the recorded-runbook allowlist; `docs/TEST-RED-PROOFS.md` adds rows 126 to 130 (one hundred thirty total); generated and criticality files follow.
- **Evidence.** Focused tests: `tests/owner-rescue.test.ts` 12 pass; `tests/owner-key.test.ts` and `tests/operator-rotation.test.ts` 26 pass. Break proofs on 18 December 2026: disabling the destination guard failed the redirect tests; changing the encoded recipient to the token failed the calldata test; removing the zero-balance skip failed 3 tests; disabling the contract-leftover check failed 1; disabling the short-owner-gain check failed 1. All restored green. `npm run test:mutation` exits 0 with 90 mutations, every one caught. `npm run check:strict` reports `0 silent catches, 0 silent fallbacks, 0 un-awaited promises, 0 dropped emit results, 0 suppressions, 0 task markers, 0 untyped escapes, 29 counted test doubles, 169 reviewed degradations`. Unit suite: 1687 tests, 1687 pass, 0 fail. `npm run verify` exits 0. No send, key or live setting change.

## 2026-12-18 — failed-attempt and every-cycle watch report gaps (m113, spec version 31)

spec-version: 31
spec-sha256: 1f8fa1f80f4117b1e6deff912a50fb4507249bc8d0b0aee638103f7ad87c7cf0

- **The change.** Closed the m105 verification gaps in the failed-attempt and watch-check rules. Both dry-run paths in `src/execute.ts` now read the L1 fee for the simulated payload, record it instead of hardcoded zero, compute net USD after L1, and write every attempt record; a dry-run attempt with net after L1 at or below zero is recorded as `FAILED` with an audit cause and change rather than throwing before a write. `src/market.ts` now subtracts the L1 fee from the quoted `netUsd`. The keeper now writes the whole `state/watch-check.json` report on every cycle: the full sweep, the hot pass, a push-lane-served pass, an empty hot list, and an all-reads-failed pass (which writes readiness as `FAILED`). Health, debt, net and readiness carry the read time of the pass that produced them, and no send runs on a failed check. No contract change, no address or amount change, no cap change, no key change, no send and no live change.
- **The code and docs.** `src/execute.ts`, `src/market.ts` and `src/keeper.ts` carry the code; `tests/execute.test.ts` adds 2 runtime dry-run tests, `tests/market.test.ts` adds 1 L1 net test, and `tests/keeper-send-ledger.test.ts` adds 3 watch-report runtime tests plus the sweep-report and live simulated attempt record checks; `scripts/mutation-check.mjs` adds 7 mutations (85 total); `docs/POLICY.md` and `docs/INDEX.md` describe the dry-run/attempt/L1 rules and the every-cycle watch report; `docs/TEST-RED-PROOFS.md` adds rows 119 to 125 (one hundred twenty-five total); `strictness.json` and `docs/STRICT.md` count 169 reviewed degradations; `criticality.json` and generated files follow.
- **Evidence.** Focused tests: `tests/execute.test.ts` 25 pass, `tests/market.test.ts` 39 pass, `tests/keeper-send-ledger.test.ts` 14 pass, `tests/watch-check.test.ts` 6 pass, `tests/attempt.test.ts` 8 pass (92 pass, 0 fail). Break proofs on 18 December 2026: forcing the dry-run failed branch false failed 1 test with the failed-attempt audit refusal; hardcoding the dry-run L1 fee to 0 failed 1; removing the L1 subtraction in market failed 1; disabling each of the sweep, empty-hot-list, all-reads-failed and push-served report calls failed its keeper-send-ledger test. All restored green. `npm run test:mutation` exits 0 with 85 mutations, every one caught. `npm run check:strict` reports `0 silent catches, 0 silent fallbacks, 0 un-awaited promises, 0 dropped emit results, 0 suppressions, 0 task markers, 0 untyped escapes, 29 counted test doubles, 169 reviewed degradations`. Unit suite: 1675 tests, 1675 pass, 0 fail. `npm run verify` exits 0. No send, no key and no live setting change.

## 2026-12-18 — continuous replay of a winning trade (m104, spec version 31)

spec-version: 31
spec-sha256: 1f8fa1f80f4117b1e6deff912a50fb4507249bc8d0b0aee638103f7ad87c7cf0

- **The change.** A successful flash-loan attempt now promotes its exact chain, venue, route and debt size and runs the same trade again immediately, with a fresh quote on every loop and every policy gate rechecked each time. The loop stops and records one reason when net profit drops to zero or below (the zero line) or the policy floor, a trade/gas/daily gas/daily repay cap or the operator reserve is hit, two reverts happen in a row, a fresh quote fails, a quote id or read time is reused, the fresh quote changes chain, venue, route or size, the attempt hard limit is spent, or a send fails. Mainnet (chain 1) is first; Base (8453) and Arbitrum (42161) follow only when mainnet is not eligible. Every replay attempt goes through the normal send path and writes its own attempt record; no loop reuses an earlier quote. All log lines and attempt records now report UTC and the same moment in America/Los_Angeles, e.g. `2026-12-18T04:03:00.000Z` and `2026-12-17 08:03 PM PST`. No contract change, no address or amount change, no cap change, no send, no key and no live change.
- **The code and docs.** `src/clock.ts`, `src/replay-loop.ts`, `src/replay.ts`, `src/keeper.ts`, `src/logger.ts` and `src/attempts.ts` carry the code; `tests/clock.test.ts`, `tests/replay-loop.test.ts`, `tests/replay.test.ts`, `tests/logger.test.ts` and `tests/attempt.test.ts` add or update the tests; `scripts/mutation-check.mjs` adds 7 mutations (78 total); `docs/POLICY.md` and `docs/INDEX.md` describe the replay loop and dual time in UTC and California local time; `docs/TEST-RED-PROOFS.md` adds rows 112 to 118 (one hundred eighteen total); `criticality.json` and generated files follow.
- **Evidence.** Focused tests: `tests/replay-loop.test.ts` 14 pass, `tests/replay.test.ts` 16 pass, `tests/clock.test.ts` 3 pass, `tests/attempt.test.ts` 8 pass, `tests/logger.test.ts` 8 pass; keeper-related suites 56 pass. Break proofs on 18 December 2026: disabling the zero-line floor in `src/replay.ts` failed 3 loop tests; disabling the stale-quote guard in `src/replay-loop.ts` failed 1; disabling the two-revert guard failed 1; disabling the reserve guard in `src/replay.ts` failed 1; reversing chain priority in `src/replay.ts` failed 1; changing the clock zone to UTC failed 2; omitting the California quote time in `src/attempts.ts` failed 1. All restored green. `npm run test:mutation` exits 0 with 78 mutations, every one caught. Unit suite: 1659 tests, 1659 pass, 0 fail. `npm run check:strict` reports `0 silent catches, 0 silent fallbacks, 0 un-awaited promises, 0 dropped emit results, 0 suppressions, 0 task markers, 0 untyped escapes, 29 counted test doubles, 164 reviewed degradations`. `npm run verify` exits 0. Readiness: FAIL 35/40 with failing rows signer key, keeper funded, signer is the contract operator, keeper authorised and owner separated from keeper; the operator holds 6881669985099840 wei against the 125000000000000000 wei target, short by 118118330014900160 wei, and no phone key is loaded. `gate:100`: PASS 10 FAIL 2 of 12 lines (operator balance and readiness 40-check). No send, no key and no live setting change.

## 2026-12-18 — failed-attempt loop and fresh watch checks (m98, spec version 31)

spec-version: 31
spec-sha256: 1f8fa1f80f4117b1e6deff912a50fb4507249bc8d0b0aee638103f7ad87c7cf0

- **The change.** Added the failed-attempt rule and the fresh watch-check rule. `src/attempts.ts` holds the attempt record, the shared quote context and `writeAttempt()`, used by every real or dry-run send path: the direct path and simulated flash path in `src/execute.ts`, and the live direct, simulated, raw pre-signed and bundle paths in `src/keeper.ts`. Every attempt records route, chain, size, block, quote time, entry and exit amounts, price impact, swap fee, flash fee, gas, L1 fee, net USD, tx or simulation id, and outcome. The outcome is computed from net USD: positive is `SUCCESS`; zero or below is `FAILED` even when the transaction or code worked. A `FAILED` attempt is refused at write time without an audit cause and a code or policy change; a supported failed attempt writes the `attempt` and `attempt-audit` lines. A profitable attempt is `SUCCESS` even if the caller passes `FAILED`. `src/watch-check.ts` holds `WatchCheckWriter` and `checkWatch()`: block, prices, gas, health, debt, net and readiness each carry a UTC read time, and the whole `state/watch-check.json` report is rewritten on every check. A number read before the check started, a missing field, a non-UTC time, or a read time reused from the previous check refuses the whole check. The keeper hot pass reads all seven numbers fresh, writes the report, and sends nothing when the check fails; the failure is logged, audited as `watch_check_failed` and alerted. No contract change, no address or amount change, no send, no key and no live change.
- **The code and docs.** `src/attempts.ts`, `src/watch-check.ts`, `src/execute.ts`, `src/keeper.ts` and `src/market.ts` (fresh price and gas reads, `swapFeeBps`) carry the code; `tests/attempt.test.ts` and `tests/watch-check.test.ts` add 14 tests; `scripts/mutation-check.mjs` adds 4 mutations (71 total); `docs/POLICY.md` and `docs/INDEX.md` describe the failed-attempt loop, the fresh watch check and the two new runtime records; `docs/TEST-RED-PROOFS.md` adds rows 108 to 111 (one hundred eleven total); `criticality.json`, `docs/CRITICALITY.md`, `data/api-map.json`, `docs/MAP.md`, `docs/NAMES.md` and `README.md` follow.
- **Evidence.** Focused tests: `tests/attempt.test.ts` 8 pass, 0 fail; `tests/watch-check.test.ts` 6 pass, 0 fail. Break proofs on 18 December 2026: disabling the failed-attempt audit check in `src/attempts.ts` failed 3 tests with `AssertionError [ERR_ASSERTION]: Missing expected exception.`; forcing `attemptOutcome` to `SUCCESS` failed 5 tests with the same assertion; disabling the reused-read-time guard in `src/watch-check.ts` failed 1 test with the same assertion; disabling the before-start guard failed 1 test with the same assertion. All four restored green. `npm run test:mutation` exits 0 with 71 mutations, every one caught. Unit suite: 1637 tests, 1637 pass, 0 fail. `npm run check:strict` reports `0 silent catches, 0 silent fallbacks, 0 un-awaited promises, 0 dropped emit results, 0 suppressions, 0 task markers, 0 untyped escapes, 29 counted test doubles, 166 reviewed degradations`. `npm run verify` exits 0. No send, no key and no live setting change.

## 2026-12-18 — six money-risk gaps and two stale proof mutations (m85, spec version 31)

spec-version: 31
spec-sha256: 1f8fa1f80f4117b1e6deff912a50fb4507249bc8d0b0aee638103f7ad87c7cf0

- **The change.** Closed the six money-risk gaps from audit bd m79. (1) The bundle builder payment and its 21,000 gas now count in the daily gas budget, the outcome ledger and the preflight reserve check, so the signer must keep `minSignerEthWei` after the whole bundle cost. (2) A simulated Base send now charges the measured L1 fee to `gasUsdToday` and the outcome ledger, not only to the bid. (3) The direct-mode approve now pins `gas`, `maxFeePerGas` and `maxPriorityFeePerGas` from the bid. (4) A funding rerun refuses while a prior funding transaction is pending. (5) Payout verification subtracts profit from other confirmed transactions in the same balance delta, so an overlapping send cannot use another user's profit. (6) A bundle nonce claim is released after its target block passes. Also fixed the two stale mutation patterns in `scripts/mutation-check.mjs` for the `profitCapWei < policyCapWei` clamp and `alertConfigurationRow({ channels: alertChannelCount(alerts) })`. No contract change, no address or amount change, no send, no key and no live change.
- **The code and docs.** `src/keeper.ts`, `src/execute.ts`, `src/bundle.ts`, `src/bundle-preflight.ts`, `src/l1-fee.ts`, `src/payout.ts`, `src/phone-finish.ts`, `scripts/finish-mainnet.ts` and `scripts/mutation-check.mjs` carry the fixes; `tests/bundle-preflight.test.ts`, `tests/bundle.test.ts`, `tests/execute.test.ts`, `tests/finish-mainnet.test.ts`, `tests/payout.test.ts` and `tests/keeper-send-ledger.test.ts` add the break-proof tests; `docs/TEST-RED-PROOFS.md` adds rows 102 to 107 (one hundred seven total); `docs/INDEX.md` follows.
- **Evidence.** Targeted tests: 114 pass, 0 fail. Break proofs on 18 December 2026: each fix was reverted and its test failed, then restored green. `npm run test:mutation` exits 0 with 67 mutations, every one caught. `npm run check:strict` reports `0 silent catches, 0 silent fallbacks, 0 un-awaited promises, 0 dropped emit results, 29 counted test doubles, 166 reviewed degradations`. Unit suite: 1623 tests, 1623 pass, 0 fail. `npm run verify` exits 0. No send, no key, no live setting change.

## 2026-12-18 — zero-cover payout is a shortfall, not a halt (L-2, spec version 31)

spec-version: 31
spec-sha256: 1f8fa1f80f4117b1e6deff912a50fb4507249bc8d0b0aee638103f7ad87c7cf0

- **The change.** Closed audit finding L-2. `src/payout.ts` treated a `debtCovered == 0` check as a structural fault, so three zero-cover receipts in a row would trip the failure breaker and halt the keeper. `debtCovered` is now in `SHORTFALL_CHECKS`, next to `paidToOwner` and `profitAboveMin`: a zero-cover receipt still alerts, but it does not count as an execution fault. No contract change, no address or amount change, no send, no key and no live change.
- **The code and docs.** `src/payout.ts` adds `debtCovered` to `SHORTFALL_CHECKS` and states the zero-cover rule in the comment; `tests/payout-outcome.test.ts` adds `a zero-cover receipt alerts but is not an execution fault` and `three zero-cover receipts in a row do not halt the keeper` (7 tests); `src/gate-100-core.mjs`, `scripts/gate-100.mjs`, `tests/gate-100.test.ts`, `tests/readiness-gates.test.ts` and `tests/doc-constants.test.ts` accept the proof count word `One hundred one`; `docs/AUDIT-CANONICAL-537f581.md` and `docs/AUDIT-RESOLUTION.md` mark L-2 closed; `docs/TEST-RED-PROOFS.md` adds row 101 (one hundred one total); `docs/INDEX.md`, `docs/MAP.md` and `data/api-map.json` follow.
- **Evidence.** Focused tests `tests/payout-outcome.test.ts` and `tests/gate-100.test.ts`: 17 pass, 0 fail. Break proof on 18 December 2026: removed `'debtCovered'` from `SHORTFALL_CHECKS` in `src/payout.ts`; `tests/payout-outcome.test.ts` failed with `AssertionError [ERR_ASSERTION]: Expected values to be strictly equal:` / `true !== false` (2 tests failed, 5 pass, exit 1); restored green 7 pass, 0 fail. `npm run check:strict` reports `0 silent catches, 0 silent fallbacks, 0 un-awaited promises, 0 dropped emit results, 29 counted test doubles, 166 reviewed degradations`. Unit suite: 1614 tests, 1614 pass, 0 fail. `npm run verify` exits 0. No send, no key, no live setting change.

## 2026-12-18 — phone finish docs match the readiness and finish code (spec version 31)

spec-version: 31
spec-sha256: 1f8fa1f80f4117b1e6deff912a50fb4507249bc8d0b0aee638103f7ad87c7cf0

- **The change.** Closed the phone-instruction audit finding m74. `docs/PHONE-COMPLETE-STEPS.md`, `docs/phone-finish.html` and `docs/READINESS.md` stated stale 16:20:50 and 20:21:50 UTC amounts, mixed the no-signer and wrong-key five-row readiness sets, and blurred the 0.005 ETH `MIN_SIGNER_ETH` readiness/live floor with the 0.125 ETH finish target. The page listed its steps in a different order from the four manual steps and from the finish command prompt order. The docs now use one exact read on 2026-12-18 at 02:17:40–02:17:41 UTC, chain 1, block 26,654,194: owner balance `182879385719561` wei, operator balance `6881669985099840` wei, gas price `54364064` wei, gas reserve `1141645344000` wei, owner needs `125001141645344000` wei, owner shortfall `124818262259624439` wei, operator shortfall to 0.125 ETH `118118330014900160` wei, and the five failing rows `signer key`, `keeper funded`, `signer is the contract operator`, `keeper authorised`, `owner separated from keeper`. They state that loading the operator key clears all five rows and gives `PASS 40/40` because the operator balance is above the 0.005 ETH floor, and that 0.125 ETH is the finish target and one-send worst-case cost. The page now mirrors the four manual steps and their exact single-line commands, and both pages state the finish command prompt order: operator key, then relay keeper token, then owner key (keystore password or hidden owner key fallback, and no owner key when the operator already holds 0.125 ETH). No address, role, allowance or amount changed in code. No send, no key and no live change.
- **The code and docs.** `docs/PHONE-COMPLETE-STEPS.md`, `docs/phone-finish.html` and `docs/READINESS.md` carry the refreshed values and the floor rule; `tests/doc-constants.test.ts` adds `phone finish docs and page match the readiness and finish code constants`, which checks both pages against `FINISH_*`, `signerFloorWei`, `planFunding` and the readiness row helpers, plus the prompt order in `src/phone-finish.ts` (20 tests); `src/gate-100-core.mjs`, `scripts/gate-100.mjs`, `tests/gate-100.test.ts` and `tests/readiness-gates.test.ts` accept the proof count word `One hundred`; `docs/TEST-RED-PROOFS.md` adds row 100 (one hundred total); `docs/INDEX.md`, `criticality.json` and the generated files follow.
- **Evidence.** Targeted tests `tests/doc-constants.test.ts`, `tests/finish-mainnet.test.ts`, `tests/mainnet-status.test.ts`, `tests/gate-100.test.ts` and `tests/readiness-gates.test.ts`: 82 pass, 0 fail. Break proof on 18 December 2026: changed `124818262259624439` to `1` in the Step 2 status box in `docs/phone-finish.html`; `tests/doc-constants.test.ts` failed with `AssertionError [ERR_ASSERTION]: docs/phone-finish.html must state the exact sample number 124818262259624439` (1 test failed, 19 pass, exit 1); restored green 20 pass, 0 fail. `npm run check:strict` reports `0 silent catches, 0 silent fallbacks, 0 un-awaited promises, 0 dropped emit results, 29 counted test doubles, 166 reviewed degradations`. Unit suite: 1612 tests, 1612 pass, 0 fail. `npm run verify` exits 0. No send, no key, no live setting change.

## 2026-12-18 — owner and deploy sends pin the fee they checked (G7, spec version 31)

spec-version: 31
spec-sha256: 1f8fa1f80f4117b1e6deff912a50fb4507249bc8d0b0aee638103f7ad87c7cf0

- **The change.** Closed bank-audit gap G7, the last open money-audit gap. `scripts/set-operator.ts` and `scripts/allow-paths.ts` checked a fee and then sent with gas only, and `scripts/deploy.ts` priced gas with `eth_gasPrice`, so a fee rise could make the send fail or underpay. `src/send-fees.ts` now holds one shared rule: read the fee with `estimateFeesPerGas` through `readPinnedFees`, read the signer balance through `readBalanceLoudly`, price the gas at the pinned `maxFeePerGas` with `gasCostAtMaxFee`, and spread the exact `maxFeePerGas` and `maxPriorityFeePerGas` into the send with `pinnedSendFields`. A failed fee estimate, a missing fee field or a failed balance read refuses loudly with the context named. No address, role, allowance or amount changed. No send, no key and no live change.
- **The code and docs.** `src/send-fees.ts` adds `pinnedSendFields`, `feeFieldsRefusal`, `readPinnedFees`, `readBalanceLoudly` and `gasCostAtMaxFee`; the three scripts use them and pass the pinned fields to `writeContract` and `deployContract`; `tests/send-fees.test.ts` adds the fee-rise refusal, loud failed estimate and balance read, and per-script send-field guards (8 tests); `tests/operator-rotation.test.ts` adds the fee-rise refusal and signed fee-field tests (16 tests); `tests/chains.test.ts` follows the new deploy fee output (34 tests); `docs/POLICY.md`, `docs/MAINNET-DEPLOY.md`, `docs/OPERATOR-ROTATION.md` and `docs/ALLOW-PATHS-MAINNET.md` describe the pinned fee rule; `docs/TEST-RED-PROOFS.md` adds row 99 (ninety-nine total); `docs/INDEX.md`, `criticality.json` and the generated files follow.
- **Evidence.** Focused tests `tests/send-fees.test.ts`, `tests/operator-rotation.test.ts`, `tests/chains.test.ts` and `tests/allow-paths.test.ts`: 74 pass, 0 fail. Break proofs on 18 December 2026: `gasCostAtMaxFee` returned `input.gas * 1_000_000_000n`; 2 tests failed with `AssertionError [ERR_ASSERTION]: The input did not match the regular expression /refusing to sign: the owner holds 2000000000000000 wei, but the 120000000001000000 wei of estimated gas/` and `AssertionError [ERR_ASSERTION]: Expected values to be strictly equal:` (22 pass, 2 fail, exit 1). Disabled the missing-field refusal with `if (false) {` and made the failed balance read return `0n`; 2 tests failed with `AssertionError [ERR_ASSERTION]: The input did not match the regular expression /the deploy fee estimate has no positive maxFeePerGas/` and `AssertionError [ERR_ASSERTION]: Missing expected rejection.` (6 pass, 2 fail, exit 1). Removed `...pinnedSendFields(fees)` from the sends; source guards failed for `scripts/set-operator.ts` and `scripts/allow-paths.ts` (6 pass, 2 fail, exit 1) and for `scripts/deploy.ts` (7 pass, 1 fail, exit 1). Restored green: 74 pass, 0 fail. `npm run check:strict` reports `0 silent catches, 0 silent fallbacks, 0 un-awaited promises, 0 dropped emit results, 29 counted test doubles, 166 reviewed degradations`. `npm run verify` exits 0. No send, no key, no live setting change.

## 2026-12-18 — the direct approve waits for the gas and balance check (spec version 31)

spec-version: 31
spec-sha256: 1f8fa1f80f4117b1e6deff912a50fb4507249bc8d0b0aee638103f7ad87c7cf0

- **The change.** Closed bank-audit gap G6. In direct mode the approve was sent before the gas check, so a wallet that could pay the swap but not approve plus swap could send approve, fail the swap check and leave a stray approval. `src/execute.ts` now runs the L1 fee, the caps check and the gas and balance check before the approve: the approve guard uses `cfg.gasLimit * priced.maxFeePerGas * 2n`, the approve gas plus the swap gas, and refuses with `send refused (gas): the signer holds ... under ... wei this attempt can cost` before any approve is signed. The approve amount and spender are unchanged. The happy path still sends approve then the swap. No send, no key and no live change.
- **The code and docs.** `src/execute.ts` moves the L1 fee and caps check ahead of the approve and passes the full two-transaction gas cost to the approve pre-send guard; `tests/execute.test.ts` adds the balance refusal test, the gas-refusal message test and the approve-then-swap order test (22 tests); `docs/POLICY.md` describes the direct approve rule; `docs/TEST-RED-PROOFS.md` adds row 98 (ninety-eight total); `docs/INDEX.md`, `criticality.json` and `docs/CRITICALITY.md` follow.
- **Evidence.** Focused tests `tests/execute.test.ts`, `tests/price-hook.test.ts` and `tests/l1-fee.test.ts`: 49 pass, 0 fail. Break proofs on 18 December 2026 in `src/execute.ts`: changed the approve guard gas to one transaction only; 2 refusal tests failed with `AssertionError [ERR_ASSERTION]: Missing expected rejection.` (20 pass, 2 fail, exit 1) while the happy path stayed green. Disabled the approve guard with `if (false && allowance < opp.debtToCover)`; 4 tests failed with `AssertionError [ERR_ASSERTION]: Missing expected rejection.` and `AssertionError [ERR_ASSERTION]: Expected values to be strictly equal:` (order test: `['liquidationCall']` vs `['approve', 'liquidationCall']`; 18 pass, 4 fail, exit 1). Restored green: `tests/execute.test.ts` 22 pass, 0 fail. `npm run check:strict` reports `0 silent catches, 0 silent fallbacks, 0 un-awaited promises, 0 dropped emit results, 29 counted test doubles, 166 reviewed degradations`. `npm run verify` exits 0. No send, no key, no live setting change.

## 2026-12-18 — the L1 fee uses the configured chain id, not Base always (spec version 31)

spec-version: 31
spec-sha256: 1f8fa1f80f4117b1e6deff912a50fb4507249bc8d0b0aee638103f7ad87c7cf0

- **The change.** Closed the m50 finding: `src/l1-fee.ts` always built a Base payload and read the Base GasPriceOracle, whatever chain the keeper ran on. `readL1FeeUsd` now takes the chain id, and `representativePayload` builds the payload with that chain id (default Base 8453). On Ethereum mainnet (chain 1) `readL1FeeUsd` returns `source: 'measured'`, `wei: 0n`, `usd: 0` and makes no oracle or RPC read; on Base (8453) it keeps the measured oracle read and the positive fallback. `src/execute.ts` passes `cfg.chainId` from the flash and direct call sites, and `src/keeper.ts` passes `cfg.chainId` on the armed path. No send, no key and no live change.
- **The code and docs.** `src/l1-fee.ts` adds the optional payload `chainId` and the chain id parameter on `readL1FeeUsd`; `src/execute.ts` and `src/keeper.ts` pass `cfg.chainId`; `tests/l1-fee.test.ts` adds `ethereum mainnet does not call the Base L1 oracle and charges zero`, the explicit Base 8453 oracle read, and the payload decode tests for chain id 1 and 8453 (9 tests); `docs/POLICY.md` describes the chain rule; `docs/TEST-RED-PROOFS.md` adds row 97 (ninety-seven total); `docs/INDEX.md`, `criticality.json` and `docs/CRITICALITY.md` follow.
- **Evidence.** Focused tests `tests/l1-fee.test.ts`: 9 pass, 0 fail. Focused tests `tests/l1-fee.test.ts`, `tests/execute.test.ts` and `tests/price-hook.test.ts`: 46 pass, 0 fail. Break proof on 18 December 2026: replaced `if (chainId === 1) return { source: 'measured', wei: 0n, usd: 0 };` with `if (false) return ...` in `src/l1-fee.ts`; the mainnet test failed with `AssertionError [ERR_ASSERTION]: Expected values to be strictly equal:` (measured wei 1000000000000n vs 0n; 1 test failed, 8 pass, exit 1); restored green 9 pass, 0 fail. `npm run check:strict` reports `0 silent catches, 0 silent fallbacks, 0 un-awaited promises, 0 dropped emit results, 29 counted test doubles, 166 reviewed degradations`. `npm run verify` exits 0. No send, no key, no live setting change.

## 2026-12-18 — every send runs a fresh pre-send check (spec version 31)

spec-version: 31
spec-sha256: 1f8fa1f80f4117b1e6deff912a50fb4507249bc8d0b0aee638103f7ad87c7cf0

- **The change.** Closed bank-audit gap G5. `src/execute.ts` simulated and wrote without a fresh chain read, and the raw pre-signed send in `src/keeper.ts` sent the signed payload after TTL, health, debt and path checks only. `src/bundle-preflight.ts` now holds one shared fresh pre-send check: `preSendPreflight` returns a record and `preSendGuard` throws `send refused (code): reason` before any signature is broadcast. It reads the chain id, contract code, on-chain operator, pending nonce, signer balance and a fresh simulation. Every `writeContract` in `src/execute.ts` runs `preSendGuard` first and signs with the freshly read nonce; the raw pre-signed send runs `preSendPreparedGuard` before `sendRawTransaction`; the bundle path reuses `preSendPreflight` with `keeperPreSendReads`. The operator check is skipped only on the direct path, which has no operator role and is refused live by `policy.requireFlashFunding: true`. The sent audit line now carries the send time so the fee row time matches it. No send, no key and no live change.
- **The code and docs.** `src/bundle-preflight.ts` adds `keeperPreSendReads`, `preSendPreflight`, `preSendGuard` and `preSendPreparedGuard`; `src/execute.ts` guards all three writes; `src/keeper.ts` uses the shared check for the bundle and raw paths; `src/policy.ts` lets `appendAudit` take the send timestamp; `tests/execute.test.ts` adds refusal tests for a wrong chain id, a non-operator signer, a nonce mismatch and a simulation revert on both the normal flash send and the raw pre-signed send, plus the source-order guards; `tests/bundle-preflight.test.ts`, `tests/price-hook.test.ts`, `tests/keeper-send-ledger.test.ts` and `tests/keeper-webhook-wiring.test.ts` follow; `strictness.json` drops `reviewedDegradations` from `168` to `166`; `docs/POLICY.md` and `docs/BUNDLE-SEND.md` describe the shared check; `docs/TEST-RED-PROOFS.md` adds rows 95 and 96 (ninety-six total); `docs/INDEX.md`, `criticality.json` and `docs/CRITICALITY.md` follow.
- **Evidence.** Focused tests `tests/bundle-preflight.test.ts`, `tests/execute.test.ts`, `tests/keeper-send-ledger.test.ts`, `tests/keeper-webhook-wiring.test.ts`, `tests/integrity.test.ts` and `tests/strict-check.test.ts`: 69 pass, 0 fail. Break proofs on 18 December 2026: replaced `if (!record.ok) {` with `if (false) {` in `preSendGuard`; 9 tests failed with `AssertionError [ERR_ASSERTION]: Missing expected rejection.` (24 pass, 9 fail, exit 1); made `preSendPreparedGuard` return an ok record before its checks; 4 raw pre-signed refusal tests failed with `AssertionError [ERR_ASSERTION]: Missing expected rejection.` (15 pass, 4 fail, exit 1); restored green 33 pass, 0 fail in `tests/execute.test.ts` and `tests/bundle-preflight.test.ts`. `npm run check:strict` reports `0 silent catches, 0 silent fallbacks, 0 un-awaited promises, 0 dropped emit results, 29 counted test doubles, 166 reviewed degradations`. `npm run verify` exits 0. No send, no key, no live setting change.

## 2026-12-17 — bundle cost includes the builder payment and the payment address is checked (spec version 31)

spec-version: 31
spec-sha256: 1f8fa1f80f4117b1e6deff912a50fb4507249bc8d0b0aee638103f7ad87c7cf0

- **The change.** Closed bank-audit gaps G3 and G4. G3: the bundle preflight gas check compared the signer balance with `gasBid * maxFeePerGas` only, so it passed when the signer could pay execution gas but not the builder payment (`bid.bidWei`) plus the 21,000 gas of the payment transaction. `src/bundle.ts` now has `bundleCostWei`, and `src/keeper.ts` passes `bid.bidWei + (gasBid + 21_000) * maxFeePerGas` as `gasCostWei`. G4: the payment went to `parent.miner` with no validation. `src/bundle.ts` now has `resolveFeeRecipient`, which checks `parent.miner` with `isAddress` and `getAddress` and refuses the zero address; `src/keeper.ts` runs it right after the parent block read, before the nonce claim, any signature or any relay contact, and uses the checksummed address for the payment and the audit rows. No send, no key and no live change.
- **The code and docs.** `src/bundle.ts` adds `BUNDLE_PAYMENT_GAS`, `bundleCostWei` and `resolveFeeRecipient`; `src/keeper.ts` validates the fee recipient before signing and passes the full bundle cost; `tests/bundle.test.ts` adds the bundle cost test and the fee-recipient refusal tests for zero and malformed addresses (plus the keeper source-order guard); `tests/bundle-preflight.test.ts` adds the test where execution gas fits but the full bundle cost does not (33 tests across the two files); `docs/BUNDLE-SEND.md` describes both checks; `docs/TEST-RED-PROOFS.md` adds rows 93 and 94 (ninety-four total); `docs/INDEX.md`, `criticality.json` and `docs/CRITICALITY.md` follow.
- **Evidence.** Focused tests `tests/bundle.test.ts` and `tests/bundle-preflight.test.ts`: 33 pass, 0 fail. Break proofs on 17 December 2026: made `bundleCostWei` return execution gas only; two tests failed with `AssertionError [ERR_ASSERTION]: Expected values to be strictly equal: + 13000000000000000n - 14420000000000000n` (31 pass, 2 fail, exit 1); restored green. Made `resolveFeeRecipient` return `{ ok: true, address: input.miner as Address }` with no validation; two tests failed with `AssertionError [ERR_ASSERTION]: Expected values to be strictly equal:` (lowercase vs checksum address) and `AssertionError [ERR_ASSERTION]: "0x1234" must be refused` / `true !== false` (31 pass, 2 fail, exit 1); restored green 33 pass, 0 fail. `npm run check:strict` reports `0 silent catches, 0 silent fallbacks, 0 un-awaited promises, 0 dropped emit results, 168 reviewed degradations`. `npm run verify` exits 0. No send, no key, no live setting change.

## 2026-12-17 — profit sweep prices gas and checks every receipt before signing (spec version 31)

spec-version: 31
spec-sha256: 1f8fa1f80f4117b1e6deff912a50fb4507249bc8d0b0aee638103f7ad87c7cf0

- **The change.** Closed bank-audit gap G2. `scripts/sweep.ts` sent token transfers and the ETH send without reading fees, estimating gas or checking receipt status, so gas came out of the 0.005 ETH reserve kept by `planSweep`, and token transfers could still run when ETH was zero or too low. The script now estimates gas for every token transfer and for the ETH send, reads `maxFeePerGas` and `maxPriorityFeePerGas` from `estimateFeesPerGas`, and refuses before building the signing client unless the ETH balance covers all estimated gas plus the reserve. Gas is taken out of the excess above the reserve, so the reserve stays. Each send passes the fixed fee fields and its gas estimate, and every receipt is checked with `assertSweepReceiptConfirmed`, which throws a plain error naming the transfer, status, hash and block on a failed receipt and stops the sweep. The final line no longer claims every transfer was confirmed unconditionally; it reports success only after every receipt returned `success`. No send, no key and no live change.
- **The code and docs.** `src/sweep.ts` adds `sweepGasRefusal`, `sweepEthSendWei` and `assertSweepReceiptConfirmed`; `scripts/sweep.ts` estimates gas, reads fees, refuses low ETH, passes fixed fee fields and checks receipt status; `tests/sweep.test.ts` adds a low-ETH refusal test and a failed-receipt throw test (9 tests total); `docs/POLICY.md` describes the gas check; `docs/TEST-RED-PROOFS.md` adds row 92 (ninety-two total); `docs/INDEX.md`, `criticality.json` and `docs/CRITICALITY.md` follow.
- **Evidence.** Focused test `tests/sweep.test.ts`: 9 pass, 0 fail. Break proof on 17 December 2026: made `sweepGasRefusal` return `undefined` always and `assertSweepReceiptConfirmed` return before the status check; two tests failed with `AssertionError [ERR_ASSERTION]: ETH that does not cover gas plus the reserve must be refused` and `AssertionError [ERR_ASSERTION]: Missing expected exception.` (7 pass, 2 fail, exit 1); restored green 9 pass, 0 fail. `npm run check:strict` reports `0 silent catches, 0 silent fallbacks, 0 un-awaited promises, 0 dropped emit results, 168 reviewed degradations`. `npm run verify` exits 0. No send, no key, no live setting change.

## 2026-12-17 — pre-signed payload signs the configured chain id and refuses a wallet mismatch (spec version 31)

spec-version: 31
spec-sha256: 1f8fa1f80f4117b1e6deff912a50fb4507249bc8d0b0aee638103f7ad87c7cf0

- **The change.** Closed bank-audit gap G1. `src/prepared.ts` signed every pre-signed liquidation with a hardcoded Base chain id `8453` (`BASE_CHAIN_ID`), even when the keeper was configured for Ethereum mainnet (chain id 1). `signLiquidation` now signs `cfg.chainId`, and `BASE_CHAIN_ID` is removed from the module. Before signing, it compares the config chain id with the signing wallet's chain id and throws a plain `chain id mismatch` error if they differ, so a payload cannot be signed for a chain the wallet was not built for. `src/keeper.ts` already passes `cfg` into `signLiquidation`, so the live armed path uses the configured chain with no other call-site change. `docs/POLICY.md` states the chain rule. No send, no key and no live change.
- **The code and docs.** `src/prepared.ts` uses `cfg.chainId` and adds the mismatch guard; `tests/prepared.test.ts` adds a mainnet config test (parsed transaction chain id is 1) and a mismatch refusal test (Base wallet with mainnet config refuses before signing), with Base tests unchanged; `docs/TEST-RED-PROOFS.md` adds row 91 (ninety-one total); `docs/INDEX.md`, `criticality.json` and `docs/CRITICALITY.md` follow.
- **Evidence.** Focused test `tests/prepared.test.ts`: 18 pass, 0 fail. Break proof on 17 December 2026: restoring `chainId: 8453` and disabling the mismatch guard failed two tests with `AssertionError [ERR_ASSERTION]: Expected values to be strictly equal: 8453 !== 1` and `AssertionError [ERR_ASSERTION]: Missing expected rejection.` (2 tests failed, exit 1); restored green 18 pass, 0 fail. `npm run check:strict` reports `0 silent catches, 0 silent fallbacks, 0 un-awaited promises, 0 dropped emit results, 168 reviewed degradations`. `npm run verify` exits 0. No send, no key, no live setting change.

## 2026-12-17 — strict-check closes two holes and five marker-only sites become loud (spec version 31)

spec-version: 31
spec-sha256: 1f8fa1f80f4117b1e6deff912a50fb4507249bc8d0b0aee638103f7ad87c7cf0

- **The change.** `scripts/strict-check.mjs` now catches two holes a verifier demonstrated on the previous head. A bare promise-returning call statement such as `replayPass();`, with no `await`, `.catch` or `// strict:` marker, fails under `unawaitedPromises`. An assigned shared-log `emit` result such as `const stopped = await emit(...); void stopped;`, whose `ok` is never checked anywhere in the file, fails under `droppedEmitResults`. The checker resolves promise-returning names from async or `Promise`-annotated declarations in the same file and named imports from local relative modules, so `replayPass` in `src/keeper.ts` and `emit` results in `src/index.ts` are covered. The five marker-only operational-script sites now write a loud record instead of carrying a `// strict:` marker: `scripts/headstart.ts` warns on an unreadable journal line, `scripts/live-analysis.ts` warns before its display-only `18` decimals and `?` symbol fallbacks (now in `tokenDecimals` and `tokenSymbol`), `scripts/make-a-trade.ts` warns on a failed archive block read, and `scripts/verify-contract.ts` warns when the local solcjs version cannot be read. No send, no key and no live change.
- **The code and docs.** `scripts/strict-check.mjs` adds the two checks; `tests/strict-check.test.ts` adds two red-proof guard tests (9 tests total); the five scripts above replace markers with `console.warn` or `log.warn`; `strictness.json` drops `reviewedDegradations` from `173` to `168`; `docs/STRICT.md` describes both new rules and the new count; `docs/TEST-RED-PROOFS.md` adds rows 89 and 90 (ninety total); `docs/INDEX.md` and `criticality.json` follow.
- **Evidence.** Focused test `tests/strict-check.test.ts`: 9 pass, 0 fail. Break proofs on 17 December 2026: disabling the bare-promise branch failed `a bare promise call without await or a marker fails, and awaiting it passes` with `AssertionError [ERR_ASSERTION]: strict OK: ...` / `0 !== 1` (1 test failed, exit 1); disabling the assigned-emit branch failed `an assigned emit result with no ok check fails, and a checked one passes` with the same `strict OK: ...` / `0 !== 1` (1 test failed, exit 1). Real-tree mutation checks: changing `await replayPass();` to `replayPass();` in `src/keeper.ts` failed strict-check with `src/keeper.ts:2804 bare promise call replayPass() drops its failure`; replacing the stopped-row `ok` check in `src/index.ts` with `void stopped;` failed strict-check with `src/index.ts:437 emit result is assigned to stopped but ok is never checked`. `npm run check:strict` reports `0 silent catches, 0 silent fallbacks, 0 un-awaited promises, 0 dropped emit results, 168 reviewed degradations`. `npm run verify` exits 0. No send, no key, no live setting change.

## 2026-12-17 — every failure path has a loud outcome and a guard proof (spec version 31)

spec-version: 31
spec-sha256: 1f8fa1f80f4117b1e6deff912a50fb4507249bc8d0b0aee638103f7ad87c7cf0

- **The change.** Checked the seven failure paths in `src/`: RPC read failure, gas or balance short, simulation revert, webhook send failure, Supabase emit failure, signer or config failure, and preflight refusal. Each one has a loud outcome: an alert through the alert or webhook path, a ladder retry that records the final failure, or a refusal with a non-zero exit and a plain message. Three silent refusals were fixed in `src/keeper.ts`. An unreadable contract owner now logs `send REFUSED (payee)`, writes a refused `payee` audit row and sends a `balance_problem` webhook event with subject `contract owner`. A failed operator balance read now logs at error level and sends a `balance_problem` webhook event with subject `operator balance`. An operator balance with no gas headroom above `MIN_SIGNER_ETH` now logs `send REFUSED (balanceShort)`, writes a refused `balanceShort` audit row and sends a `balance_problem` webhook event. All three still refuse the send, never reach the three-strike breaker and write no fee-ledger row. `docs/WEBHOOKS.md`, `docs/POLICY.md` and `docs/START-HERE.md` describe the new events and the one state that still sends no alert (no opportunities). No send, no key and no live change.
- **The code.** `src/keeper.ts` adds the payee, operator balance read and balanceShort refusals' audit and webhook calls; `tests/keeper-send-ledger.test.ts` adds three fake-only runKeeper tests, one per refusal; `tests/keeper-webhook-wiring.test.ts` updates the call count to sixteen and adds the guard test `every failure path keeps its loud outcome: alert, ladder record, or non-zero refusal`; `docs/TEST-RED-PROOFS.md` adds one row (eighty-eight total); `docs/INDEX.md` and `criticality.json` follow.
- **Evidence.** Focused tests `tests/keeper-webhook-wiring.test.ts` and `tests/keeper-send-ledger.test.ts`: 15 pass, 0 fail. Break proof: removing the contract-owner `notifyKeeper(webhook, { kind: 'balance_problem', ... })` line failed the guard test with `AssertionError [ERR_ASSERTION]: The expression evaluated to a falsy value: assert.ok(keeper.includes("kind: 'balance_problem', subject: 'contract owner'"))` (2 tests failed, exit 1); restored green 6 pass, 0 fail. `npm run check:strict` reports 0 silent catches, 0 silent fallbacks, 0 un-awaited promises and 0 dropped emit results. `npm run verify` exits 0. No send, no key, no live setting change.

## 2026-12-17 — three proof rows corrected and swallowed-failure list at zero (spec version 31)

spec-version: 31
spec-sha256: 1f8fa1f80f4117b1e6deff912a50fb4507249bc8d0b0aee638103f7ad87c7cf0

- **The change.** Three rows in `docs/TEST-RED-PROOFS.md` (rows 58, 62 and 64) were stale. Row 58 named a removed "manual only" fee-ledger test and an old error line. Row 62 quoted an old assertion line. Row 64 quoted an old WEBHOOKS assertion line. Each row now names the test that exists and passes in the file, the break applied, and the red line the test printed when run. The rows keep their positions and the total stays eighty-seven. The remaining swallowed-failure sites from the 23 the audit found: all were already fixed in commit `36eec89`; `npm run check:strict` reports 0 silent catches, 0 silent fallbacks, 0 un-awaited promises and 0 dropped emit results, and a scan of every `emit` call, catch handler and `void` promise chain found no unrecorded site. No code change was needed for this part. No send, no key and no live change.
- **The code.** `docs/TEST-RED-PROOFS.md` rows 58, 62 and 64 updated; `docs/CHANGELOG.md` adds this entry. No source or test file changed.
- **Evidence.** Break proofs run on 17 December 2026: (1) replaced `await writePublicFeeLedger(cfg, feeLedger)` in `scripts/supabase-sync.ts` with a success object; `tests/fee-ledger.test.ts` failed 1 test with `AssertionError [ERR_ASSERTION]: the manual supabase sync must still call writePublicFeeLedger as the idempotent retry` (4 tests, 3 pass, 1 fail; restored green 4 pass, 0 fail). (2) replaced `await writeSendFeeLedger(send, trade, { chain: chainEntry(cfg.chainId).name })` in `src/keeper.ts` with a success object; `tests/fee-ledger.test.ts` failed 1 test with `AssertionError [ERR_ASSERTION]: the keeper send path must call writeSendFeeLedger with the configured chain for a confirmed trade` (4 tests, 3 pass, 1 fail; restored green 4 pass, 0 fail). (3) changed the auth sentence in `docs/WEBHOOKS.md`; `tests/readiness-gates.test.ts` failed 1 test with `AssertionError [ERR_ASSERTION]: docs/WEBHOOKS.md must say the keeper sends only the bearer header` (28 tests, 27 pass, 1 fail; restored green 28 pass, 0 fail). `npm run check:strict` reports 0 of each finding with 173 reviewed degradations. `npm run verify` exits 0. No send, no key, no live setting change.

## 2026-12-17 — strict check judges catch handler text and un-awaited promises (spec version 31)

spec-version: 31
spec-sha256: 1f8fa1f80f4117b1e6deff912a50fb4507249bc8d0b0aee638103f7ad87c7cf0

- **The change.** `scripts/strict-check.mjs` judged a catch by a 13-line window around the keyword, so a log three lines above or a marker ten lines below let a silent handler pass. The check now parses each file with the TypeScript parser and tests only the handler text: the brace-balanced `catch` block or the `.catch(...)` callback body, plus a `// strict:` comment attached to that handler (inside it, on its ending line, or directly above it). A second rule rejects a catch handler that returns a silent fallback (`0`, `0n`, `''`, `undefined` or `false`) with no record or marker, a `void` promise call with no `.catch` record or marker, and an `emit` result dropped without checking `ok` or writing a marker. `strictness.json` adds `silentFallbacks`, `unawaitedPromises` and `droppedEmitResults`, all `0`, and moves `reviewedDegradations` from `135` to `173`. The tightened check found 52 sites in `src/` and `scripts/`: 26 unrecorded catch handlers, 7 silent fallback returns, 13 un-awaited promise calls and 6 dropped emit results. All 52 are fixed: the first named sites were `scripts/headstart.ts:131-133` and `scripts/db-migrate.ts:50`; the keeper now checks the shared-log `emit` result and logs a failed row, logs a failed replay pass, un-awaited trigger and startup promises have `.catch` records, and reviewed fallbacks carry an attached `// strict: <reason>`. No send, no key and no live change.
- **The code.** `scripts/strict-check.mjs` adds the parser-based handler extraction and the three new rules; `strictness.json`, `criticality.json` and the generated maps are updated. `tests/strict-check.test.ts` proves on temporary fixtures that a silent catch fails, that a nearby log outside the handler no longer excuses it, that an attached marker passes and is counted, and that a silent fallback, an un-awaited promise and a dropped emit result each fail while a recorded or checked form passes. `docs/STRICT.md` documents the new rules; `docs/TEST-RED-PROOFS.md` adds one proof row (eighty-seven total).
- **Evidence.** Focused test `tests/strict-check.test.ts`: 7 pass, 0 fail. Break proof: loosening `checkHandler` to a 600-character window failed the nearby-log test with `0 !== 1` (1 test failed, exit 1); restored green 7 pass, 0 fail. `npm run check:strict` reports `0 silent catches, 0 silent fallbacks, 0 un-awaited promises, 0 dropped emit results, 173 reviewed degradations`. `npm run verify` exits 0. No send, no key, no live setting change.

## 2026-12-17 — readiness alert row in the status and gate preflight env (spec version 31)

spec-version: 31
spec-sha256: 1f8fa1f80f4117b1e6deff912a50fb4507249bc8d0b0aee638103f7ad87c7cf0

- **The change.** The read-only commands `npm run status:mainnet` and `npm run gate:100` ran `scripts/preflight.ts` without the baked mainnet alert channel that `keeper status`, `keeper start` and `keeper live` pass through `MAINNET_KEEPER_ENV`. On a host without `ALERT_NTFY_URL` and `ALERT_NTFY_TOPIC` this made the readiness row `alert configuration` FAIL in those two commands while the phone path passed it, so the readiness line showed FAIL 34/40 with six failing rows instead of the phone's five. The baked alert constants and one `mainnetPreflightEnv(env, rpcUrl)` helper now live in `src/finish-plan.mjs`; both scripts call it and `src/phone-command.ts` takes the same two constants from it. The helper also sets the baked chain 1, dry-run, owner and operator values, and its values win over the caller's copy. `status:mainnet` now reports `FAIL 35/40` with failing rows `signer key`, `keeper funded`, `roles configured`, `signer is the contract operator`, `keeper authorised`, the same list `keeper status` gives. No send, no key and no phone env change.
- **The code.** `src/finish-plan.mjs` and `src/finish-plan.d.mts` add `FINISH_ALERT_NTFY_URL`, `FINISH_ALERT_NTFY_TOPIC` and `mainnetPreflightEnv`; `scripts/mainnet-status.mjs` and `scripts/gate-100.mjs` use it; `src/phone-command.ts` uses the shared constants. `tests/readiness-checks.test.ts` proves the baked env passes the `alert configuration` row, that the baked channel wins over a caller value, and that both scripts call the helper; `tests/keeper-command.test.ts` pins the shared alert constants. `docs/PHONE-COMPLETE-STEPS.md` updates the status sample and names the baked env; `docs/READINESS.md` notes it on check 7. `docs/TEST-RED-PROOFS.md` adds one proof row (eighty-six total).
- **Evidence.** Focused tests: `tests/readiness-checks.test.ts`, `tests/keeper-command.test.ts`, `tests/gate-100.test.ts`, `tests/mainnet-status.test.ts` 103 pass, 0 fail. Break proof: removing the two alert lines from `mainnetPreflightEnv` failed `tests/readiness-checks.test.ts` with exit 1; restored green (44 pass, 0 fail). `status:mainnet` read at 20:21:50 UTC, block 26,652,420: readiness FAIL 35/40 with the five phone rows. `npm run verify` exits 0. No send, no key, no live setting change.

## 2026-12-17 — deploy path rollback lines and docs/ROLLBACK.md (spec version 31)

spec-version: 31
spec-sha256: 1f8fa1f80f4117b1e6deff912a50fb4507249bc8d0b0aee638103f7ad87c7cf0

- **The change.** Added `docs/ROLLBACK.md` with one exact rollback command for every deploy path in the repo: `.github/workflows/deploy.yml`, `scripts/deploy.ts`, the phone scripts under `deploy/termux/` (`finish-mainnet.sh`, `scripts/finish-mainnet.ts`, `install.sh`, `install-autostart.sh`, `install-boot.sh`, `keeper-supervisor.sh`, `keeper-cli.sh`), the five `deploy/systemd/` units, `scripts/db-migrate.ts`, `scripts/db-sync.ts` and `scripts/supabase-sync.ts`. The contract deploy rollback is the owner pause plus operator revoke; the finish rollback stops the live keeper and removes the written secret file; the phone install rollbacks remove the shim, boot script and PM2 supervisor; the database rollbacks use exact `psql` commands. The page records the Cloudflare relay as referenced but not deployed from this repo (live Worker source is in `honeycomb-mcp-server`, current version `79c87355`). Contract deploy already had rollback lines in `docs/MAINNET-DEPLOY.md` and `docs/POLICY.md` proven by `tests/doc-constants.test.ts`; the other paths had none. `docs/INDEX.md` links the page.
- **The code.** `src/rollback-lines.mjs` parses the table and requires a non-empty exact command in backticks for each deploy path; `tests/rollback-lines.test.ts` proves a missing row and an empty command fail on fixtures and that the shipped page covers every required path and every file under `deploy/termux/` and `deploy/systemd/`. `docs/TEST-RED-PROOFS.md` adds one proof row (eighty-five total).
- **Evidence.** Focused test 6 pass, 0 fail. Break proof: removing the `deploy/termux/install-boot.sh` row failed 2 tests with exit 1; restored green. `npm run verify` exits 0. No send, no key, no live deploy.

## 2026-12-17 — five-agent fleet limits check (spec version 31)

spec-version: 31
spec-sha256: 1f8fa1f80f4117b1e6deff912a50fb4507249bc8d0b0aee638103f7ad87c7cf0

- **The change.** Added `scripts/fleet-check.mjs` and `npm run check:fleet`, wired into `npm run verify`. It reads `FLEET_STATE_FILE` (default `state/fleet-state.json`) and checks the five-agent fleet limits: 5 agents, at most 40 messages per rolling hour, at most 8 per agent per rolling hour, at most 1 send per rolling minute in rotation 124e55c4, e1d2386b, bd229a74, c0b40c0e, 76c1c65c (membership and order), at most 5 chats running, and an immediate queue of at most 2 agents while at least 3 stay on the main queue. A missing state file is a fresh state and passes with zero counts; a broken or unreadable state file prints FAILED and exits non-zero. Each line prints the exact count, source and UTC read time; read-only with no send, no key and no write. `docs/RUNBOOK.md` has the limit table and names the script; `docs/TEST-RED-PROOFS.md` adds one proof row (eighty-four total).
- **The code.** `src/fleet-limits.mjs` holds the pure rules with a `.d.mts` declaration; malformed fields and timestamps are violations, never zero. `tests/fleet-limits.test.ts` covers each cap with a failing and a passing case, the fresh and broken state file paths, the no-send/key/write source guard and the npm and runbook wiring.
- **Evidence.** Focused `tests/fleet-limits.test.ts`: 12 pass, 0 fail. Fresh state run: PASS 8 FAIL 0 of 8 lines, exit 0. Break proof: setting `maxSendsPerMinute` to 5 failed 2 tests with exit 1; restored green. `npm run verify` exits 0 on this tree. No send, no key, no write.

## 2026-12-17 — 100/100 mainnet gate command (spec version 31)

spec-version: 31
spec-sha256: 1f8fa1f80f4117b1e6deff912a50fb4507249bc8d0b0aee638103f7ad87c7cf0

- **The change.** Added `scripts/gate-100.mjs` and `npm run gate:100`. The command is read-only: it sends nothing, reads no key and writes no file. It prints twelve local gate lines as PASS or FAIL with the exact value, source and UTC read time: chain id, contract code bytes, owner address match, operator address match, signer env check from `SIGNER_ADDRESS` or `OPERATOR_ADDRESS` (`NOT LOADED` when unset, not a failure), operator balance against the 0.125 ETH target with the exact wei shortfall, readiness 40-check count with each failing row named from the existing `scripts/preflight.ts`, full `npm run verify` exit code, strict problems count from `scripts/strict-check.mjs`, proof header count against proof rows and the index count, webhook env pair (`NOT LOADED` when both unset, partial pair fails), and whether the rollback section exists in `docs/MAINNET-DEPLOY.md` and `docs/POLICY.md`. It ends with `SUMMARY: PASS n FAIL m of 12 lines` and exits non-zero if any line fails. Any failed read prints `FAILED` with the reason and never prints zero. `docs/PHONE-COMPLETE-STEPS.md` carries the one-line command; `docs/RUNBOOK.md` names the npm script.
- **The code.** `src/gate-100-core.mjs` holds the pure rules with no rounding and no zero default on an unreadable value. `scripts/gate-100.mjs` reuses `scripts/mainnet-status.mjs` for the RPC reads and readiness parser and `src/finish-plan.mjs` for the chain, contract, owner, operator and 0.125 ETH target. `tests/gate-100.test.ts` covers every pure rule, the FAILED and non-zero path against a fake RPC and fake npm with no zero balance, the no-send/key/write source guard, reuse of the preflight and the docs wiring. `docs/TEST-RED-PROOFS.md` adds three proof rows (eighty-three total).
- **Evidence.** Real read-only run at 18:27:34–18:29:46 UTC against `https://ethereum-rpc.publicnode.com`: chain 1, contract code 7678 bytes, owner and operator match, signer NOT LOADED, operator balance `6881669985099840` wei is below `125000000000000000` wei with shortfall `118118330014900160` wei, readiness FAIL 34/40 with rows alert configuration, signer key, keeper funded, roles configured, signer is the contract operator, keeper authorised, full verify exit code 0, strict 0 problems, proof count 83 header and 83 rows and index 83, webhook NOT LOADED, rollback present, summary `PASS 10 FAIL 2 of 12 lines`. `npm run verify` exits 0 on this tree. No send, no key read, no write.

## 2026-12-17 — zero flash liquidator address fails readiness from env or config (spec version 31)

spec-version: 31
spec-sha256: 1f8fa1f80f4117b1e6deff912a50fb4507249bc8d0b0aee638103f7ad87c7cf0

- **The change.** `src/readiness.ts` `flashLiquidatorRow` trims the address and treats the all-zero address from any layer, env or config, as a loud FAIL naming its source. `scripts/preflight.ts` passes the resolved readiness contract and source into that row, so an Arbitrum chain-entry zero placeholder is reported as the zero placeholder from `src/chains.ts`, not as unset or SKIPPED. A real non-zero address still passes. `docs/READINESS.md` row 19 states that the zero placeholder fails from any source.
- **The tests.** `tests/readiness-gates.test.ts` covers env zero through `loadConfig`, chain-entry config zero through `preflight`, and a real non-zero address through `loadConfig` and the pure row. `docs/TEST-RED-PROOFS.md` adds one proof row (eighty total).
- **Evidence.** Focused tests pass; `npm run verify` exits 0 on this tree. No deploy, no contract, no send, no key.

## 2026-12-17 — read-only mainnet status command (spec version 31)

spec-version: 31
spec-sha256: 1f8fa1f80f4117b1e6deff912a50fb4507249bc8d0b0aee638103f7ad87c7cf0

- **The change.** Added `scripts/mainnet-status.mjs` and `npm run status:mainnet`. The command prints chain id and block, the contract owner and exact owner balance in wei, the contract operator, operator balance in wei and nonce, the 0.125 ETH plus gas target and exact owner shortfall in wei, and the readiness pass and fail counts with each failing row name. Every value line names the source URL and UTC read time; a paid RPC URL shows only scheme and host. The funding arithmetic lives once in `src/finish-plan.mjs`, shared by `src/phone-finish.ts` and the status command. It never signs, sends or writes; any failed read prints `FAILED` with the reason and exits non-zero. `docs/PHONE-COMPLETE-STEPS.md` carries the one-line command and the sample output labelled with the 18:01:30–18:01:32 UTC read time; `docs/RUNBOOK.md` names the npm script.
- **The code.** `tests/mainnet-status.test.ts` pins the recorded 16:20:50 UTC inputs through the shared helper, the FAILED and non-zero path on a fake RPC, the no-send, no-key and no-write source guard, the documented command and sample, and the npm and runbook wiring. `docs/TEST-RED-PROOFS.md` adds four proof rows (seventy-nine total).
- **Evidence.** Real read-only run at 18:01:30–18:01:32 UTC against `https://ethereum-rpc.publicnode.com`: chain 1, block 26,651,721, owner shortfall `124823112542831439` wei, readiness FAIL 34/40, exit 0. `npm run verify` exits 0 on this tree. No send and no write; readiness ran the read-only preflight.

## 2026-12-17 — Arbitrum One readiness and deploy refusals for the zero placeholder (spec version 31)

spec-version: 31
spec-sha256: 1f8fa1f80f4117b1e6deff912a50fb4507249bc8d0b0aee638103f7ad87c7cf0

- **The change.** `src/readiness.ts` treats the zero FlashLiquidator placeholder as a FAIL in `flash liquidator configured` and `contract code present` instead of a pass or skip. `scripts/preflight.ts` runs the contract rows for a chain entry whose FlashLiquidator is the zero placeholder, so Arbitrum One (chain 42161) reports `FAIL contract code present` with the arbitrum zero-placeholder reason rather than `SKIP`. `src/chains.ts` adds `deployEntryRefusal`, and `scripts/deploy.ts` calls it before the signer check; the deploy workflow gate refuses chain 42161 until a real deployed contract is recorded. Unknown chain ids still refuse through `chainEntry` with the known chains named.
- **The tests.** `tests/readiness-checks.test.ts` and `tests/readiness-gates.test.ts` prove the Arbitrum zero placeholder readiness row is FAIL (not skipped, not passed), the deploy workflow gate refuses chain 42161 before the key check, and an unknown chain id 9999 is refused with the known chains. `tests/chains.test.ts` proves `deployEntryRefusal` refuses the placeholder and accepts a real contract. `docs/TEST-RED-PROOFS.md` adds three proof rows.
- **Evidence.** Focused tests pass; `npm run verify` exits 0 on this tree. No deploy, no contract, no send, no key.

## 2026-12-17 — offline phone finish page (spec version 31)

spec-version: 31
spec-sha256: 1f8fa1f80f4117b1e6deff912a50fb4507249bc8d0b0aee638103f7ad87c7cf0

- **The change.** Added `docs/phone-finish.html`, a self-contained offline page that walks through the four remaining steps in order: fund the owner to at least 0.125 ETH plus gas, load the operator key for `0x7e0E77002DDb8482707086F9e3d97c8F9cd1350f`, have the owner keystore password ready, and have the relay keeper token ready. Each step has a plain title, status box, expandable How section and a copy button for a one-line command. The funding step shows the exact dry-run shortfall recorded at 16:20:50 UTC, `124851237569625439` wei, and says the live command prints the current number. The page links the owner address on Etherscan, `docs/PHONE-COMPLETE-STEPS.md` and `docs/READINESS.md`, makes no network calls, reads no keys and does not track. `docs/PHONE-COMPLETE-STEPS.md` links the page.
- **The code.** `tests/doc-constants.test.ts` pins the four ordered steps, titles, status boxes, How sections, copy buttons, one-line commands, links, owner and operator addresses, shortfall, no multi-line command blocks and no network or tracking code. `docs/TEST-RED-PROOFS.md` adds one proof row (seventy-two total).
- **Evidence.** `npm run verify` exits 0 on this tree. No send, no key and no live transaction.

## 2026-12-17 — Arbitrum One chain entry with official addresses (spec version 31)

spec-version: 31
spec-sha256: 1f8fa1f80f4117b1e6deff912a50fb4507249bc8d0b0aee638103f7ad87c7cf0

- **The change.** `src/chains.ts` adds `ARBITRUM_CHAIN_ID = 42161` and the Arbitrum One entry: Aave V3 Pool `0x794a61358D6845594F94dc1DB02A252b5b4814aD`, AaveProtocolDataProvider `0x243Aa95cAC2a25651eda86e80bEe66114413c43b`, AaveOracle `0xb56c2F0B653B2e0b10C9b928C8580Ac5Df02C7C7`, WETH `0x82aF49447D8a07e3bd95BD0d56f35241523fBab1`, native USDC `0xaf88d065e77c8cC2239327C5EDb3A432268e5831`, Balancer V2 Vault `0xBA12222222228d8Ba445958a75a0704d566BF2C8`, Uniswap V3 SwapRouter02 `0x68b3465833fb72A70ecDF485E0e4C7bD8665Fc45` and factory `0x1F98431c8aD98523631AE4a59f267346ea31F984`, and the official public RPC `https://arb1.arbitrum.io/rpc`. Sources read 2026-12-17 16:24 UTC: Aave address book `https://raw.githubusercontent.com/aave-dao/aave-address-book/main/src/AaveV3Arbitrum.sol` and `https://assets.aave.com/address-book/releases/latest/modules/AaveV3Arbitrum.json`; Arbitrum docs `https://docs.arbitrum.io/arbitrum-essentials/reference/contract-addresses` and `https://docs.arbitrum.io/for-devs/dev-tools-and-resources/chain-info`; Uniswap docs `https://docs.uniswap.org/contracts/v3/reference/deployments/arbitrum-deployments`; Balancer deployments `https://raw.githubusercontent.com/balancer/balancer-deployments/master/addresses/arbitrum.json`. No FlashLiquidator is deployed on Arbitrum One yet; the entry uses the zero address as an explicit placeholder and `verifyChainEntry` refuses it until a deploy is recorded. Existing Base and Ethereum entries are unchanged.
- **The code.** `checksumRefusal` and `assertChecksummedEntry` in `src/chains.ts` refuse any non-EIP-55 address; `chainEntry` and `chainEntries` call the guard. `tests/chains.test.ts` checks every address in every entry with `getAddress`, resolves chain 42161, refuses an unknown chain id and a wrong checksum, and refuses a wrong RPC chain id for Arbitrum. `docs/TEST-RED-PROOFS.md` adds one proof row. `spec/keeper.spec.json` moves to spec version 31 and records the five Arbitrum addresses in `docAddresses`; `docs/REFERENCE.md` and `docs/ERRORS.md` are regenerated.
- **Evidence.** Focused `tests/chains.test.ts` passes; `npm run verify` exits 0 on this tree. No deploy, no contract, no send, no key.

## 2026-12-17 — dry-run proof of the phone finish command against Ethereum mainnet (spec version 30)

spec-version: 30
spec-sha256: 15303439aa6db93b5e32cf7d20bbcec21a3efeaf515606ebc6f922f49ff49cb5

- **The change.** Ran `deploy/termux/finish-mainnet.sh` with `DRY_RUN=1` against `https://ethereum-rpc.publicnode.com` at 16:20:50 UTC, read-only, with the operator key and webhook env unset. It read chain 1, the contract code (7,678 bytes), owner and operator, the real balances and gas price, printed the exact shortfall in wei on a `finish: STOP —` line, exited 1 and sent nothing. `docs/PHONE-COMPLETE-STEPS.md` now carries this output in a "What you should see today" block.
- **The code.** The shortfall refusal in `src/phone-finish.ts` now starts with `STOP —`; `tests/finish-mainnet.test.ts` pins the output format (address, exact wei shortfall, arithmetic and STOP line) for the script and the documented block. `docs/TEST-RED-PROOFS.md` adds one proof row (seventy total).
- **Evidence.** `npm run verify` exits 0 on this tree. No send, no key and no live transaction.

## 2026-12-17 — keeper send path fee-ledger end-to-end test and true chain (spec version 30)

spec-version: 30
spec-sha256: 15303439aa6db93b5e32cf7d20bbcec21a3efeaf515606ebc6f922f49ff49cb5

- **The change.** `tests/keeper-send-ledger.test.ts` drives `runKeeper` with a scripted chain client, a fake transaction sender and a fake Supabase endpoint (no network, no keys, no sends). It proves that a confirmed send writes the fee-ledger rows once with the transaction hash, exact fee amounts and send time; a failed or reverted send writes none; a missing `SUPABASE_URL` or service key logs an error and sends an alert with no zero row; and a retry of the same hash does not duplicate a row. The fee-ledger row now carries the configured chain name `chainEntry(cfg.chainId).name` instead of a hardcoded `base` (`src/roll.ts`, `src/fee-ledger.ts`, `src/keeper.ts`, `scripts/supabase-sync.ts` uses `CHAIN_ID`).
- **The code.** `tests/fee-ledger.test.ts` and `tests/roll.test.ts` pin the configured chain name; `docs/SCHEMAS.md` and `docs/REPORTING.md` state it; `docs/TEST-RED-PROOFS.md` adds one proof row for the loud-failure branch.
- **Evidence.** Focused test passes; `npm run verify` exits 0 on this tree. No send, no key and no live transaction.

## 2026-12-17 — one-line phone finish command with safety checks (spec version 30)

spec-version: 30
spec-sha256: 15303439aa6db93b5e32cf7d20bbcec21a3efeaf515606ebc6f922f49ff49cb5

- **The change.** `deploy/termux/finish-mainnet.sh` is the one-line phone command to check and finish the four steps in `docs/PHONE-COMPLETE-STEPS.md`. It refuses a wrong chain id, wrong owner or operator address, and a short owner balance (printing the exact shortfall in wei) before any prompt, write or send. Without `LIVE=1` it stays read-only; `DRY_RUN=1` wins over `LIVE=1`. In live mode it validates the hidden operator key, relay keeper token and owner key before sending only the shortfall to 0.125 ETH (at most 0.125 ETH), writes `PRIVATE_KEY` and the `KEEPER_WEBHOOK_URL` / `KEEPER_WEBHOOK_TOKEN` pair to the phone secret file at mode 600, prints every readiness row and refuses below `PASS 40/40`, then starts and verifies `keeper live`. Keys, passwords and tokens are never printed or logged. `scripts/finish-mainnet.ts` is the real wiring and `src/phone-finish.ts` holds the rules; `npm run finish:mainnet` runs the same finisher.
- **The code.** `tests/finish-mainnet.test.ts` proves dry-run read-only behavior, wrong chain, wrong owner and operator addresses, exact wei shortfall in dry and live mode, missing `RPC_URL`, the 0.125 ETH send cap, secret env merge and redaction, live step order, funded-operator skip, wrong-key refusal and readiness refusal against a local fake RPC. `docs/TEST-RED-PROOFS.md` adds one proof row; `criticality.json`, `docs/PHONE-COMPLETE-STEPS.md`, `docs/RUNBOOK.md`, `docs/INDEX.md` and `AGENTS.md` are updated.
- **Evidence.** `npm run verify` exits 0 on this tree. No send, no key and no live transaction were used.

## 2026-12-17 — phone command one-line gate for docs (spec version 30)

spec-version: 30
spec-sha256: 15303439aa6db93b5e32cf7d20bbcec21a3efeaf515606ebc6f922f49ff49cb5

- **The change.** `scripts/command-line-check.mjs` fails when a fenced command block in `README.md`, `AGENTS.md` or `docs/` holds a trailing backslash continuation, a heredoc `<<` or a `!` that breaks a Termux paste. It prints `file:line` for each break. `scripts/docs-check.mjs` calls the same check and `npm run verify` runs `npm run check:commands`. `docs/RUNBOOK-OPS.md` rewrites the owner/operator/deploy-key assertion without `!` so the new rule is green on the current tree.
- **The code.** `tests/doc-constants.test.ts` proves the gate both ways: a trailing backslash, a heredoc and a `!` each fail with the doc path and line, a one-line command block passes, a `text` output block is ignored, and this repository passes. `docs/RUNBOOK.md` names the new script; `docs/TEST-RED-PROOFS.md` adds one proof row.
- **Evidence.** `npm run verify` exits 0 on this tree. No send, no key and no live transaction.

## 2026-12-17 — stale Base live claims and unset-contract readiness text corrected (spec version 30)

spec-version: 30
spec-sha256: 15303439aa6db93b5e32cf7d20bbcec21a3efeaf515606ebc6f922f49ff49cb5

- **The change.** `docs/READINESS.md` now says chain 1 with `FLASH_LIQUIDATOR` unset still prints 40 check rows from the chain entry contract; the 38-row branch is only the no-contract case. `docs/WEBHOOKS.md` now states `KEEPER_WEBHOOK_TOKEN` on the keeper, `RELAY_TOKEN` in the reference module and `KEEPER_TOKEN` in the live Worker, with the keeper sending `Authorization: Bearer` only. `docs/LIQUIDATION.md`, `docs/MAINNET-GO-NO-GO.md` and the generated `docs/REFERENCE.md` now state that the Ethereum mainnet contract is deployed, readiness is FAIL 35/40 and Base is not live. `spec/keeper.spec.json` version 30 records the mainnet deployment and the non-live Base v4 history; `src/spec.ts` renders each deployment's own chain id.
- **The code.** `tests/readiness-gates.test.ts` checks the corrected readiness count claim, the webhook env and bearer auth claims, and the stale Base live claims; `docs/REFERENCE.md` and `docs/ERRORS.md` were regenerated by `npm run docs:gen`.
- **Evidence.** Focused tests pass; `npm run verify` exits 0 on this tree. No send, no key and no live transaction.

## 2026-12-17 — enterprise docs audit and readiness row tests (spec version 29)

spec-version: 29
spec-sha256: d38c6c139ff991f21a7915216a180258e1fa3e38f52469bd1d0316bd0a0cc745

- **The change.** `README.md` now names Ethereum mainnet chain 1 as the active path and replaces the stale 16 December state with the 17 December reads; `docs/READINESS.md` records the fresh 05:43–05:45 UTC chain reads and the live relay probe; `docs/WEBHOOKS.md` states the keeper sends only the bearer token; `docs/SCHEMAS.md` documents every `keeper` table and `public.fee_ledger` column; `docs/INDEX.md` fixes the proof count and event count.
- **The code.** `src/readiness.ts` holds three pure rows (`chainMainnetRow`, `operatorEstimateRow`, `strangerRefusalRow`) used by `scripts/preflight.ts`, and `tests/readiness-gates.test.ts` adds direct tests for the operator estimateGas row, the stranger refusal row, the unset-`DRY_RUN` default, `FLASH_LIQUIDATOR` set/unset/chain-entry default, the ethereum mainnet chain row, the schema doc, and the README/webhook/INDEX claims. Each new test has a proof row.
- **Evidence.** `npm run verify` exits 0 on this tree; no send, no key and no live transaction.

## 2026-12-17 — health_warning prints the gap to 1.00 in bps (spec version 29)

spec-version: 29
spec-sha256: d38c6c139ff991f21a7915216a180258e1fa3e38f52469bd1d0316bd0a0cc745

- **The change.** `healthWarningFields` in `src/webhook.ts` adds the gap to 1.00 in basis points to the `health_warning` detail, from the same 10-decimal health value (`801ad3a`, proof row in `0477c26`). Both `health_warning` descriptions in `docs/WEBHOOKS.md` say so, pinned by a doc test (`0316aeb`).
- **Evidence.** Focused `tests/doc-constants.test.ts` passes. No send, no key and no live run.

## 2026-12-17 — health_warning prints health with 10 decimals (spec version 29)

spec-version: 29
spec-sha256: d38c6c139ff991f21a7915216a180258e1fa3e38f52469bd1d0316bd0a0cc745

- **The change.** `healthWarningFields` in `src/webhook.ts` prints the health value with 10 decimals (`bf6b083`). `docs/WEBHOOKS.md` says so in both `health_warning` descriptions (`7096f66`), and a doc test in `tests/webhook.test.ts` fails if that wording is removed (`eecfa25`).
- **Evidence.** Focused `tests/doc-constants.test.ts` passes. No send, no key and no live run.

## 2026-12-16 — gas caps raised for a normal mainnet liquidation (spec version 29)

spec-version: 29
spec-sha256: d38c6c139ff991f21a7915216a180258e1fa3e38f52469bd1d0316bd0a0cc745

- **The change.** `policy.json` raises `maxGasUsd` 60 → 300 and `maxDailyGasUsd` 300 → 1000 so a $1M+ liquidation at 50 gwei and ETH $1,900 ($237.50 worst-case gas) passes the per-trade cap. `tests/limits.test.ts` pins the new numbers and proves that liquidation passes; `docs/POLICY.md`, `spec/keeper.spec.json` and `docs/REFERENCE.md` follow.
- **Evidence.** `npm run verify` exits 0. No send, no key and no live run.

## 2026-12-16 — phone persistence files and the first self-repair action (spec version 29)

spec-version: 29
spec-sha256: 837cb41a491392b242eae0501feb124c6df5b14e97698b7b5c2cdaa7cdbc169f

- **Phone persistence.** `deploy/termux/install-autostart.sh` installs the boot script, wake lock, keeper supervisor and PM2 save/resurrect. `deploy/termux/install-boot.sh` writes `~/.termux/boot/start-keeper.sh`. `deploy/termux/keeper-supervisor.sh` checks `state/keeper.lock` every 10 seconds and runs `keeper start` when the keeper pid is absent. [docs/RUNBOOK.md](RUNBOOK.md#always-on-phone-termux) now records all three files and the install line; [docs/TERMUX.md](TERMUX.md#6-keep-it-running-247-free-best-effort) has the phone steps.
- **Self-repair.** `src/keeper-repair.ts` adds `restartKeeperWhenDown`: it does nothing when the keeper is alive (`keeper_alive`) and runs `keeper start` when it is down. A failed start returns `keeper start failed`. `tests/keeper-repair.test.ts` pins the live, restart and failed-start paths.
- **Docs check.** `scripts/docs-check.mjs` now fails when `docs/RUNBOOK.md` stops naming `deploy/termux/install-autostart.sh`, `deploy/termux/keeper-supervisor.sh`, `deploy/termux/install-boot.sh` or `src/keeper-repair.ts`.
- **Evidence.** `npm run verify` exits 0. No send, no key and no live run.

## 2026-12-16 — mainnet pass reads cut to 7 cold and 2 warm (spec version 29)

spec-version: 29
spec-sha256: 837cb41a491392b242eae0501feb124c6df5b14e97698b7b5c2cdaa7cdbc169f

- **The change.** A mainnet pass with 64 hot accounts and one unhealthy account over 69 reserves (55 liquidatable, 14 dead) cost 263 reads cold and 120 warm, counted at 16:31 UTC with a scripted fake client calling `MarketReader.accountData` 64 times plus `assess` once. `src/oracle-batch.ts` now exposes `readMulticall3`; `src/market.ts` batches account health (`accountDataBatch`), reserve metadata (`reserveMetas`) and reserve positions (`reservePositions`) through Multicall3, and `priceUsd` reuses the batched oracle answer before a single-asset read. `src/keeper.ts` `collect` groups account reads by block pin and passes the known account into `screen`/`assess`. The same pass now costs 7 reads cold and 2 warm, counted at 16:38 UTC with the same scripted client. The baked phone env keeps `WS_RPC_URL=wss://eth.drpc.org` and the HTTP list `eth.drpc.org, rpc.flashbots.net, ethereum-rpc.publicnode.com`; `POLL_MS` and `ORACLE_POLL_MS` are 12000 so the timer path does not poll faster than a 12-second block, and the push floor, head read and shelf refresh use `max(Base floor, cfg.pollMs)`.
- **Tests.** `tests/market.test.ts` adds `the read budget per mainnet pass`, which fails if the cold or warm pass exceeds 24 RPC reads, and updates the fake Multicall3 decoder for account, price, metadata and position rows. `tests/keeper-command.test.ts` pins the baked WS host and 12000 ms polls.
- **Evidence.** `npm run verify` exits 0. No send, no key and no live run.

## 2026-12-16 — baked mainnet operator follows the on-chain rotation (spec version 29)

spec-version: 29
spec-sha256: 837cb41a491392b242eae0501feb124c6df5b14e97698b7b5c2cdaa7cdbc169f

- **The change.** The owner rotated the mainnet FlashLiquidator `operator()` to `0x7e0E77002DDb8482707086F9e3d97c8F9cd1350f` in tx `0xd7aa7d01ef7e26aa02c3c3743e1a1138f58191420f513fda3865ddfc1b1dc2c5`, and the phone keeper now signs as `0x7e0E`. `MAINNET_KEEPER_ENV.OPERATOR_ADDRESS` in `src/phone-command.ts` now bakes `0x7e0E77002DDb8482707086F9e3d97c8F9cd1350f`; `data/accounts.json`, `docs/TERMUX.md`, `docs/MAINNET-DEPLOY.md`, `docs/OPERATOR-ROTATION.md`, `src/playbooks.ts` and `spec/keeper.spec.json` record the new operator. The old `0xB2B33E9464c060aF8e6B95eaF77FE3954e7E13A0` remains only as history and in refusal tests.
- **Tests.** `tests/keeper-command.test.ts` pins the baked operator to the on-chain operator and `ROTATION_OPERATOR`, checks `data/accounts.json` matches, and proves `formatOperatorStatus` reports `MISMATCH` for the old on-chain value and `MATCH` for the new one. `tests/verify-contract.test.ts` updates the constructor encoding to the new operator; `tests/chains.test.ts` keeps the old operator only in the refusal test.
- **Evidence.** `npm run verify` exits 0. No send, no key and no live run.

## 2026-12-16 — the WebSocket startup race never halts the keeper (spec version 28)

spec-version: 28
spec-sha256: 443efa6a611e21277e9479300f8e458340e52b19601321e2460f65812452ed43

- **The defect.** The phone halted at 15:00 UTC with `policy state is halted: uncaughtException: Sent before connected.` The WebSocket transport in `src/chain.ts` is first, and the first read could send while the socket was still CONNECTING. Node throws `Sent before connected.` from that send, and the fatal handler treated it as a crash, persisted a halt and exited.
- **The fix.** `src/index.ts` now awaits `prewarmRpcSocket(cfg.wsRpcUrl)` before `getChainId()`, so startup waits for the socket to open; a timeout or refused socket logs a warning and the HTTP endpoints carry startup. `guardedWebSocket` in `src/chain.ts` converts `Sent before connected.` into a normal transport failure so viem reaches the HTTP fallback. The trigger and price sockets expose `isOpen()` and never send while CONNECTING; a failed send is logged and reconnects. `src/fatal.ts` records a `socket-race` audit row and logs the race, but never halts, alerts or exits; other uncaught errors still halt and exit. `socketSendBeforeOpen` walks the error cause chain and lives in `src/chain.ts` so the transport does not depend on the fatal handler.
- **Tests.** `tests/fatal.test.ts` proves the race does not halt, alert or exit and that the next real fatal still does. `tests/rpc-sockets.test.ts` proves prewarm waits, falls back on timeout/refusal, and that `src/index.ts` waits before the first read with the guarded transport before HTTP. `tests/push-lane.test.ts` proves a CONNECTING trigger socket is never sent to and the send error cannot escape. `tests/price-hook.test.ts` proves the same for the price socket.
- **Evidence.** Focused tests pass; `npm run verify` exits 0. No live run, no send and no key was used.

## 2026-12-16 — the phone `keeper` command and the owner keystore (spec version 27)

spec-version: 27
spec-sha256: a33a204a56c83cecf412fa7cca804a3c2de357787aad91121d7c582fa8776ca4

- **The problem.** Every mainnet step needed a long pasted env line and a hidden owner-key prompt, and Termux pastes kept breaking with bracketed-paste markers, garbled lines and wrong keys.
- **The command.** `deploy/termux/install.sh` writes a mode 700 shim at `$PREFIX/bin/keeper` (fallback `$HOME/.local/bin/keeper`) that runs `deploy/termux/keeper-cli.sh` from the checkout. `scripts/keeper-command.ts` and `src/phone-command.ts` provide `keeper status`, `start`, `stop`, `live`, `rotate-operator`, `allow-paths`, `save-owner-keystore` and `logs`. The measured chain-1 settings are baked in; `keeper start` always uses `DRY_RUN=true`, and `keeper live` refuses unless the readiness line is `PASS 40/40` and the operator balance is at or above the 0.005 ETH floor. `keeper rotate-operator` runs the existing `scripts/set-operator.ts` step for `0x7e0E77002DDb8482707086F9e3d97c8F9cd1350f`; `keeper allow-paths` runs `scripts/allow-paths.ts`.
- **Owner key input.** `src/hidden-input.ts` reads with echo off and removes bracketed-paste markers, CSI/OSC sequences and control characters, refusing outside a TTY. Both owner scripts now use it. `keeper save-owner-keystore` checks the key controls `0xbdf5cC5F73e81E5BE2d495f04BAc1A864372407a` and writes a standard v3 encrypted JSON keystore at `~/.config/aave-keeper/owner-keystore.json` (folder 700, file 600) with `scrypt` N=32768 through `encryptKeystore` in `src/signer.ts`; it refuses a wrong key, a short or mismatched password, an existing file without `--replace`, and any symlink. Later owner steps prefer that keystore and ask only for its password. The key and password are never printed, logged, put on a command line, or written in plain text.
- **Tests.** `tests/keeper-command.test.ts` pins the exact baked env, the parser refusals, split paste-marker filtering and the non-TTY refusal, v3 keystore round trip/modes/symlink and existing-file refusals, the credential planner, readiness parsing and every live-gate refusal, operator status lines, lock and log helpers, the real installer under temporary HOME/PREFIX, and source guards for the owner scripts. `tests/signer.test.ts`, `tests/owner-key.test.ts` and `tests/operator-rotation.test.ts` remain green.
- **Evidence.** In the workspace on 2026-12-16 `keeper status` read chain 1 at block 26,643,639: process DOWN, commit a7b0ebf, owner `0xbdf5…407a`, operator on chain and in the baked start env `0xB2B3…13A0` (MATCH), expected rotation target `0x7e0E…350f` (NOT the operator yet), readiness `FAIL 39/40` with only `keeper funded` failing (0.000357754849609657 ETH against the 0.005 ETH floor, short 0.004642245150390343 ETH), and live mode BLOCKED. `keeper start` started a detached mainnet dry run (`DRY_RUN=true`, pid 30395), logged `pathsInList:15`, `pathsAllowed:15`, `pathsRefused:0`, and `keeper logs dry` showed the last 30 lines. SIGTERM arrived while startup was still sweeping; the keeper finished the pass and stopped 37 s later, so `keeper stop` now waits up to 2 minutes and does not force-kill. A second dry-run start/stop after that change printed `keeper stopped (pid 2598)`, exited 0, and left no lock. No live run and no transaction occurred; `npm run verify` exits 0.

## 2026-12-16 — a stopped keeper closes its WebSocket RPC socket and exits (spec version 26)

spec-version: 26
spec-sha256: 80346875361bc412e362d67c59199d6abd8ff6bda98b3baeded3752739b83925

- **The defect.** Restarting the keeper on the phone after a fix printed `another keeper (pid 5164) holds state/keeper.lock` and crashed. On a mainnet dry run at 13:00:43Z on 2026-12-16 the keeper logged `SIGTERM received — finishing this pass, then stopping` and `keeper stopped`, then stayed alive, kept a TCP socket open to `ethereum-rpc.publicnode.com`, and left its pid in `state/keeper.lock` for 60 s or more. viem's `webSocket` transport holds an open socket and a ref'd 30 s keep-alive interval, and nothing closed it on stop: the process could not exit, so the exit handler never released the lock.
- **The fix.** `closeRpcSockets(url)` in `src/chain.ts` closes every cached viem socket client for the configured `WS_RPC_URL`, and only that URL; an HTTP-only keeper opens nothing. `src/index.ts` calls it on the clean stop path after `runKeeper` returns and the final `stopped` row is written, so both `--once` and SIGTERM reach it. The exit handler then releases `state/keeper.lock`.
- **Tests.** `tests/rpc-sockets.test.ts` pins that every client cached for the configured URL is closed while another URL is untouched, that no URL closes nothing, and that `src/index.ts` calls `closeRpcSockets(cfg.wsRpcUrl)` after `runKeeper`.
- **Evidence.** Mainnet dry run started 13:12:11Z with `CHAIN_ID=1 DRY_RUN=true` and `WS_RPC_URL=wss://ethereum-rpc.publicnode.com`: 18 passes, no sends, 6 Supply logs decoded to their `onBehalfOf` accounts, no `eth/usd` missing-key warnings, no `pool log refused`. SIGTERM at 13:13:24Z: `keeper stopped {"passes":18}`; the process exited within 6 s and `state/keeper.lock` was gone. Targeted `tests/rpc-sockets.test.ts` passes 3/3; `npm run verify` exits 0.

## 2026-12-16 — missing ETH/USD market keys are quiet while the Aave oracle answers (spec version 25)

spec-version: 25
spec-sha256: 912af137fa13e02ed858aa55a8e6f3629cb934acbec654db142f1c5022a55e60

- **The defect.** A mainnet dry run with no market keys logged `WARN eth/usd: coinmarketcap: no key (set COINMARKETCAP_API_KEY to use this source)` and `WARN eth/usd: cryptocompare: HTTP 401` every cache window, then used the Aave oracle. CryptoCompare's public endpoint now refuses a keyless request: `https://min-api.cryptocompare.com/data/price?fsym=ETH&tsyms=USD` answered HTTP 401 `API key required` on 2026-12-16.
- **The fix.** Both market sources need a key. A missing key now skips the request instead of warning or spending an HTTP call, and the Aave oracle answers with no key. A keyed source that fails still logs a warning when a fallback answers. When every source fails, the error still names both missing keys and their environment variables, and the refusal never returns a zero price.
- **Tests.** `tests/price-usd.test.ts` pins zero market calls and no warning line with no keys while the oracle answers, both missing-key details on total failure, and keeps the order, cache, refusal and key-scrub checks unchanged.
- **Evidence.** Targeted `tests/price-usd.test.ts` passes; `npm run verify` exits 0.

## 2026-12-16 — mainnet Supply logs decode, repair probes the right chain, heartbeat starts before the first sweep (spec version 24)

spec-version: 24
spec-sha256: 0a6d22bcd495c520cae3e9bf270f537099e3f7b0e473086eecc13f7e64d4897d

- **The defect.** A mainnet dry run at block 26,642,418 logged `triggers: pool log refused (undecodable: undecodable): Supply could not be decoded: Number "500000000000000000n" is not in safe integer range`, and pushed the zero address for a Supply log whose amount happened to fit. The ABI in `src/push-lane.ts` had `user` indexed and `referralCode` unindexed; the Aave V3 Pool emits `reserve`, `onBehalfOf` and `referralCode` as topics and `user`, `amount` as data. `tests/push-lane.test.ts` now uses that real shape with the 500,000,000,000,000,000 amount.
- **The heartbeat.** The keeper wrote `state/keeper-heartbeat.json` only after the first full sweep finished, which took about two minutes on mainnet, so `npm run repair` reported `heartbeat absent` for a live keeper. The keeper now writes `beat(0)` before `await sweep()`; `tests/self-repair.test.ts` pins the order.
- **The repair probe.** `scripts/repair.ts` built `RpcPool` with its Base defaults, so a chain 1 run printed `probe answered by base.drpc.org` and judged the wrong chain. It now uses `resolveRpcEndpoints` and `chainEntry` for `CHAIN_ID`; `RpcPool` takes an explicit `urls` list, pinned in `tests/rpc-pool.test.ts`.
- **Evidence.** The raw mainnet logs at block 26,642,418 now decode both Supply logs to their `onBehalfOf` accounts, and Withdraw to its user. With `CHAIN_ID=1 RPC_URL=https://rpc.flashbots.net,https://eth.drpc.org`, `npm run repair` printed `rpc probe answered by rpc.flashbots.net at block 0x1968838`. Targeted tests (`push-lane`, `rpc-pool`, `self-repair`) pass 68/68. `npm run verify` exits 0.

## 2026-12-16 — keys:check fails over across the RPC list (spec version 23)

spec-version: 23
spec-sha256: 3667d7497910595b9c13fc8ef8eb01e90c75886c0e2f409756eabd8195c2bcd7

- **The defect.** The signer balance and `FLASH_LIQUIDATOR` reads in `keys:check` used only the first RPC endpoint, so one public endpoint hiccup showed `FAIL FLASH_LIQUIDATOR RPC Request failed.` even when the other endpoints answered. A balance read error was also reported as an invalid key.
- **The fix.** Both rows now try each endpoint in `cfg.rpcUrls` in order with one shared client helper. A key that cannot be parsed is still its own failure, and a balance that no endpoint can read says so. A source test in `tests/readiness-gates.test.ts` forbids a single-endpoint client.
- **Evidence.** With the first endpoint set to `http://127.0.0.1:1`, `keys:check` still printed `OK signer` and `OK FLASH_LIQUIDATOR` from the next endpoint. `npm run verify` exits 0.

## 2026-12-16 — a keeper key is not treated as an unconfigured deploy key (spec version 22)

spec-version: 22
spec-sha256: 25d3f33e7f0e0ad9ac599230a4286295fcbff4610e71c859bd3fdc024f1218a3

- **The defect.** `keys:check` resolved the deploy signer through the keeper-key fallback, then failed the `deploy key` row with `DEPLOYER_ADDRESS (unset)` on a keeper host that holds only `PRIVATE_KEY`. That blocked `npm run ready` on the phone after the operator key was restored.
- **The fix.** `deployKeyConfigured(env)` in `src/signer.ts` reports whether `DEPLOY_KEY`, `DEPLOY_KEYSTORE_FILE` or `DEPLOYER_ADDRESS` is set. When none is set, `keys:check` skips the deploy key row; a configured deploy key is still checked against `DEPLOYER_ADDRESS`. Two unit tests in `tests/signer.test.ts` cover it.
- **Evidence.** With the operator `PRIVATE_KEY` set and no deploy names, `keys:check` prints `OK signer 0xB2B33E9464c060aF8e6B95eaF77FE3954e7E13A0` and `SKIP deploy key`, then `all configured keys valid`. `npm run verify` exits 0.

## 2026-12-16 — ready builds the contract artifact on a fresh clone (spec version 21)

spec-version: 21
spec-sha256: 02b37fee60961cb85dbfc1242cd84b2434508816ce0dc5642cda12792b2e85ec

- **The defect.** `npm run ready` did not build `contracts/build`, which git does not track, so a fresh clone failed `contract artifact` and `contract wiring` before any chain check. The phone readiness run showed both FAIL lines on a clean clone.
- **The fix.** The `ready` script now runs `npm run compile:contract` before `check:config`, `keys:check` and `preflight`. A test in `tests/readiness-gates.test.ts` pins the order.
- **Evidence.** With `contracts/build` removed, clean-env chain 1 `npm run ready` compiled the artifact and printed `PASS contract artifact` and `PASS contract wiring`. `npm run verify` exits 0.

## 2026-12-16 — status and key-check messages follow the configured chain (spec version 20)

spec-version: 20
spec-sha256: bca7f07fcdd9abac723e9043145d028c85fbcae3fb3375c5b0558709407e69b5

- **`status` read Base only.** `scripts/status.ts` pinned `chain: base`, judged the RPC against 8453, and skipped the signer balance and contract-role reads on chain 1, so a mainnet setup showed no role line and the wrong chain message. It now uses `chainEntry(chainIdHint).viemChain`, prints the configured chain name, and reads balance and roles on chain 1.
- **Misleading skip lines.** `scripts/keys-check.ts` said a missing signer was "dry run only" (ethereum mainnet refuses to start without the operator key) and said no alert channel was configured without naming `ALERT_NTFY_*`. Both lines now state the real rule.
- **Evidence.** `tests/readiness-gates.test.ts` guards the chain in `status.ts` as well as `keys-check.ts`; a clean-env chain 1 `npm run status` now prints `1 ethereum mainnet`, the signer balance and `operator` role. `npm run verify` exits 0.

## 2026-12-16 — mainnet readiness checks read chain 1 (spec version 19)

spec-version: 19
spec-sha256: 08b8e79294f5b45f2eec118bacc03d42058158907c4f5068c049e961248d0a0c

- **The defect on a clean clone.** `.env.example` set `RPC_URL=` to the Base endpoint list as an active line. The loader fills unset names from `.env.example`, so `CHAIN_ID=1` without an explicit `RPC_URL` dialled Base endpoints and `npm run ready` failed. The line is now a comment: chain 1 uses the mainnet entry in `src/chains.ts`, and Base keeps its built-in default in `src/config.ts`. `tests/config-alias.test.ts` now loads the real `.env.example` on chain 1; `tests/rpc-endpoints.test.ts` pins the commented line.
- **`keys:check` follows `CHAIN_ID`.** `scripts/keys-check.ts` pinned `chain: base` and expected chain 8453 for the RPC, signer and contract rows, so a mainnet run showed every Base endpoint and failed `FLASH_LIQUIDATOR`. It now builds its client from `chainEntry(cfg.chainId).viemChain` and expects `cfg.chainId`; `tests/readiness-gates.test.ts` guards it.
- **Mainnet commands.** `docs/MAINNET-DEPLOY.md` now sets `RPC_URL` and `WS_RPC_URL` explicitly on the readiness, dry and live lines, and runs `mkdir -p logs` before the log redirect. A clean-env chain 1 `keys:check` now prints `chain 1` on all three endpoints and `FLASH_LIQUIDATOR` ok.

## 2026-12-16 — mainnet readiness: ABI parity, ntfy in preflight, and the operator read (spec version 18)

spec-version: 18
spec-sha256: 29ccb720c5228772f5512e6fd12acab01f93ecda1cebf2cf2e206ddc1e89d903

- **Keeper ABI.** `src/abi.ts` was missing four functions that the compiled FlashLiquidator artifact has: `receiveFlashLoan`, `setPathAllowed`, `setSwapTarget`, `swapTargetAllowed`. `npm run preflight` reported the drift. The ABI now lists all 19 artifact functions, and `tests/readiness-gates.test.ts` compares the two.
- **Preflight alert count.** Preflight counted only webhook and Telegram, so an ntfy channel set through `ALERT_NTFY_URL` and `ALERT_NTFY_TOPIC` showed as `no alert channel configured`. It now uses `alertChannelCount` from `src/alerts.ts`; a source test and two mutations cover the check.
- **Mainnet operator read.** On 2026-12-16 at block 26,641,587 the mainnet FlashLiquidator `0xeD36…C0Fa` answered `operator() = 0xB2B33E9464c060aF8e6B95eaF77FE3954e7E13A0`, matching the preflight signer, not the deployer `0x7e0E…350f` recorded on 2026-12-13. `docs/MAINNET-DEPLOY.md` and the spec doc addresses now state the current read.
- **Preflight now.** With the roles and the ntfy channel set: `READINESS: FAIL 39/40`; only `keeper funded` fails (`0.000357754849609657` ETH at the operator against the `0.005` ETH floor, short `0.004642245150390343`). `npm run allow:paths -- --dry-run` reads 15 allowed and 0 pending paths; `npm run verify:chains -- ethereum` passes.
- **Gate.** `npm run verify` exits 0; `npm run test:mutation` kills 67 of 67.

## 2026-12-16 — the mainnet data provider and bytes32 token symbols are read correctly (spec version 17)

spec-version: 17
spec-sha256: 54290748fd1b4b2534c554ef44741d6686f76103474356aac5b8ddea92519a81

- **The defect.** The chain 1 entry named the Aave PoolAddressesProvider as `DATA_PROVIDER`, but the keeper calls `getUserReserveData` and `getReserveConfigurationData` on it. Those reads revert on the provider, so every mainnet quote and every price-hook holdings read failed. The provider names the real AaveProtocolDataProvider through `getPoolDataProvider()`; that address is now in the chain 1 entry and in `docs/MAINNET-DEPLOY.md`.
- **The guard.** `verifyChainEntry` reads the PoolAddressesProvider from the oracle, then requires its `getPoolDataProvider()` to equal `DATA_PROVIDER`. It no longer calls `getPool()` on the data provider: Base's data provider has no such function either. A wrong data provider stops `npm run verify:chains` and starts nothing.
- **Bytes32 symbols.** Mainnet reserve MKR answers `symbol()` as a right-padded bytes32, not a string. The path builder refused to start on chain 1 because the string decode threw. `readTokenSymbol` now tries the string form first and falls back to bytes32 only when that read fails; a token that answers neither still fails. Both the keeper and the allowlist tool read through it.
- **Spec.** `docAddresses` adds the mainnet AaveProtocolDataProvider and corrects the PoolAddressesProvider entry.

## 2026-12-13 — the triggers push into the keeper's hot list

- One hot list (`src/hot-list.ts`) owns every hot entry. The sweep, the head read
  and the oracle read write to it, and the keeper's fast pass reads it, with the
  block each entry was read at and the millisecond this host saw it.
- A crossing at or below `ARM_HEALTH_FACTOR` enters in the head's block and wakes
  the keeper; its next pass reads that account at that block. An oracle move
  re-reads the watched accounts at the log's block the same way.
- A rival `LiquidationCall` at block N removes the entry and blocks a push at
  block N or earlier. A trigger entry older than `ARM_TTL_MS` is not used.
- A failed socket, multicall or log read is logged FAILED and the keeper keeps
  its timer schedule; it is never a hot list of zero that looks loaded.
- `USDbC → WETH, 0.05%` is recorded as Base only: USDbC is not a reserve on
  chain 1, so it is dropped there and must not be added as a mainnet path.

Evidence: `tests/hot-list.test.ts` (13 tests) and `tests/triggers.test.ts`; the
send-path rule reads both trigger sources and fails on a send.
spec-version: 16
spec-sha256: d04009bce996a3e595ec82b09ee3bf8de5612886705a298c47f287ce9989ce06

## 2026-12-13 — the keeper can run on Ethereum mainnet, and refuses the wrong chain or the wrong key (spec version 16)

spec-version: 16
spec-sha256: 757c501ebb0866b1f9903e1b4b537d544ce908164ba9fecc360f2280ac9dfd75

- **What changed.** `src/config.ts` reads `CHAIN_ID` (8453 default, 1 for Ethereum mainnet), takes every address default from that
  chain's entry, and routes `FLASH_LIQUIDATOR` per chain. The Ethereum entry in `src/chains.ts` now carries the whole wiring the
  keeper loads: Aave Pool `0x87870Bca3F3fD6335C3F4ce8392D69350B4fA4E2`, PoolAddressesProvider `0x2f39d218133AFaB8F2B819B1066c7E434Ad94E9e`,
  AaveOracle `0x54586bE62E3c3580375aE3723C145253060Ca0C2`, Balancer Vault `0xBA12222222228d8Ba445958a75a0704d566BF2C8`,
  SwapRouter02 `0x68b3465833fb72A70ecDF485E0e4C7bD8665Fc45`, Uniswap V3 factory `0x1F98431c8aD98523631AE4a59f267346ea31F984`, and
  the mainnet FlashLiquidator `0xeD36Fb8eb38804bf3E9685aeEc9190E36BDeC0Fa`.
- **Two refusals.** `contractChainRefusal` stops a `FLASH_LIQUIDATOR` that belongs to the other chain and names both chains;
  `operatorRefusal` stops a signing key that is not the contract's `operator()`, read from the contract, and names both addresses.
  `src/index.ts` applies the operator guard on chain 1 before the first pass, and `npm run preflight` reports it as a line.
- **The address proof.** `npm run verify:chains -- ethereum` on 2026-12-13 read each address and passed: the pool lists USDC; the
  provider answers `getPool()` = the pool; the vault reports a fee collector; the router answers `WETH9()` = WETH; the factory answers
  `feeAmountTickSpacing(500)` = 10; the oracle prices USDC at 99996907 (0.99996907 USD, inside the 0.50-2.00 band); and the contract
  reports owner `0xbdf5cC5F73e81E5BE2d495f04BAc1A864372407a`, operator `0x7e0E77002DDb8482707086F9e3d97c8F9cd1350f`, wired to this
  pool, vault, router and oracle.
- **The live contract.** Ethereum mainnet `0xeD36Fb8eb38804bf3E9685aeEc9190E36BDeC0Fa`, deployed 2026-12-13 at block 26,624,213 by
  the phone operator, 7,678 bytes, owner the cold wallet, not paused. Base keeps `0xb157626af1AFC4438222895540Fad665D97C807d`.
- **Spec.** Three addresses join `docAddresses`: the mainnet provider, the mainnet factory and the mainnet contract.

## 2026-12-13 — the mainnet signer is the phone operator, and a contract cannot sign (spec version 15)

spec-version: 15
spec-sha256: c0b755368e371b8b28f7e1f7510ef6337e03ce9a67256adc807ba3e4d610a884

- **The defect.** `docs/MAINNET-DEPLOY.md` named `0xc873fEcbd354f5A56E00E710B90EF4201db2448d` as the deployer. That address
  is the Camelot V2 router on Arbitrum (14,739 bytes of code there). On chain 1 it has no code, nonce 0, and 1.793440925 ETH
  that nobody can sign for. The documented deploy could never be signed.
- **The fix.** The signer is the phone operator `0x7e0E77002DDb8482707086F9e3d97c8F9cd1350f`, which is also the operator
  constructor argument; the owner stays the cold `0xbdf5cC5F73e81E5BE2d495f04BAc1A864372407a`. The Ethereum gas floor is
  0.005 ETH, the same as Base, because the phone holds 0.00672103 ETH and the deploy costs 0.000091537146 ETH at 0.0778 gwei.
- **The new guard.** `contractSignerRefusal` in `src/chains.ts` refuses a signing address that has code on the deploy chain,
  and `npm run test:mutation` deletes it and requires `tests/chains.test.ts` to go red.
- **The gas floor decision.** The owner approved the Ethereum floor at 0.005 ETH on 2026-12-13, and the value stays. It is a gas
  budget, not a safety line: the deploy costs 0.000091537146 ETH at 0.0778 gwei, twice that is 0.000183074292 ETH, and 0.005 ETH is
  about 55 times the measured cost. The phone's 0.00672103 ETH clears it, and the deploy passes while the gas price stays below
  about 2.8 gwei. `tests/chains.test.ts` pins the value and the 50-times coverage, so a later change to the number fails the suite
  and has to be taken as a new decision.
- **Evidence.** All three wallets read on chain 1 at block 26,623,887: the phone has no code, 0.00672103 ETH, nonce 0; the
  owner has no code, 0.000280073 ETH, nonce 2; the router address has no code and nonce 0. The preflight was run end to end
  against a mock chain-1 RPC in `tests/chains.test.ts` and printed `estimated cost : 0.000091537146 ETH`.

## 2026-12-13 — the mainnet deploy addresses enter the spec (spec version 14)

spec-version: 14
spec-sha256: 3a7b4b9333fcb11c9b720fa8d4b10cc199d64d16258a47697aba1b40b5ed5be8

- **What changed.** Six Ethereum mainnet addresses join `docAddresses`, each with the read that identified it, so
  [docs/MAINNET-DEPLOY.md](MAINNET-DEPLOY.md) can name them: the Aave V3 Pool (`getReservesList()` includes USDC),
  its AaveOracle (`ADDRESSES_PROVIDER()` → provider whose `getPool()` and `getPriceOracle()` name the pool and the
  oracle), SwapRouter02 (`WETH9()`), WETH (`symbol()`/`decimals()`), USDC, and the funded deployer
  `0xc873fEcbd354f5A56E00E710B90EF4201db2448d`. The owner `0xbdf5…407a` and operator `0xB2B3…13A0` were already
  known from the v4 deployment record.
- **Why in the spec.** `npm run check:spec` refuses any address in a document that the spec does not know. Adding
  them here is what makes the page quotable rather than a list of untracked literals.
- **Evidence.** Read on 2026-12-13 against `https://ethereum-rpc.publicnode.com` (chain id 1) by
  `npm run verify:chains -- ethereum`, which re-reads every one of them. The deploy gas was measured on the same
  day at block 26,623,749: 1,176,570 gas.

## 2026-12-13 — the dev-only `tmp` advisories are closed by one override (spec version 13)

spec-version: 13
spec-sha256: fa999a77b166ec8bdac1629180a22a3bbba6f66faa90c9561a7311f19948a9d6

- **Both Dependabot alerts were the same package.** `tmp` 0.0.33 reached the tree only through
  `solc` 0.8.26. Alert #1 is the low symlink `dir` write (GHSA-52f5-9888-hmc6) and alert #2 is the
  high `prefix`/`postfix` traversal (GHSA-ph9p-34f9-6g65). The same audit also names
  GHSA-7c78-jf6q-g5cm, which affects 0.2.6 only.
- **Fix:** `package.json` carries `"overrides": { "tmp": "0.2.7" }` and the lockfile resolves
  `tmp` 0.2.7. `npm audit` prints `found 0 vulnerabilities`. `solc` stays at 0.8.26.
- **Evidence:** after the bump `npm run compile:contract` emits the same bytecode as before —
  `FlashLiquidator.bin` sha256 `c6db6423f2d2292699314ca32e8f8a41e02cead294bb223951028be49b07b2b7`
  and `RouteExecutor.bin` sha256
  `71b24be9c3748494c6f4091eb3b933ad4d25f738ea74afdc39d19c50ed4cd7e2`. `tmp` is reachable only
  from `solc/smtsolver.js`, which the compile path does not use, and from nowhere in the keeper
  or the contract.

## 2026-12-13 — all sixteen swap paths are allowed, and no row waits to be (spec version 13)

spec-version: 13
spec-sha256: fa999a77b166ec8bdac1629180a22a3bbba6f66faa90c9561a7311f19948a9d6

- **The table matched neither contract.** The twelve single-hop exits and the two tBTC two-hop
  exits were marked `planned`, and the two WETH/USDC 0.05% rows carried `allowed: true` on v2
  evidence. v4 `0xb157626af1AFC4438222895540Fad665D97C807d` answers `true` for all sixteen, so
  every `swapPaths` row is `allowed: true` with the block, the time and the transaction of the
  `PathAllowedChanged` event that allowed it. `docs/REFERENCE.md` is regenerated from the spec.
- **Evidence:** `eth_getLogs` for `PathAllowedChanged` on v4 from block 69,180,000 to 69,820,666
  returned 16 events on 16 distinct keys, every one `true`, at blocks 69,255,258 to 69,255,322
  (2026-12-12 02:10 UTC). A read-only `allowedPath(bytes32)` call for each row agreed with its
  event, and the v4 code is 7,678 bytes.
- **`planned` is gone.** No path is waiting to be allowed, so `AllowedPath` no longer carries the
  flag, the spec no longer carries the key, and the generator prints `yes` or `no` only.
- **The close-factor deploy section is gone from the runbook.** v4 is that deployment: it carries
  this tree's source and settles a capped repay, so a section that says the live contract is older
  is now false. `RUNBOOK.md` keeps the first-time deploy and the owner's allow step.

## 2026-12-13 — the live contract is v4, and every page names one address (spec version 12)

spec-version: 12
spec-sha256: b4e01b91d057dc8ff5e10a55a6e3dffeedf4c54bcf3d7f43aba8a711b3ded614

- **Settled: v4 `0xb157626af1AFC4438222895540Fad665D97C807d` is the live
  contract.** The cold owner `0xbdf5…407a` deployed this tree's source at block
  69,192,819 (2026-12-11T22:42:19Z, transaction
  `0xdeeb20be86804988d16790f11cd956bd6ba38d1b94cce98db5beba581ec6efd4`). The
  source in this tree compiles to 7,678 bytes, the on-chain code is 7,678 bytes,
  and `keccak256(code)` is
  `0x58aae663e3433e03a6c1f783e821d8e8d7cf8478a40599af7e875e01bb1a5b62`, the
  `codeHash` in `data/executor-deployment.json`. Reads on 2026-12-13: `owner()`
  `0xbdf5…407a`, `operator()` `0x7e0E…350f`, `minProfitBps()` 10, `paused()` false,
  `swapTargetAllowed(SwapRouter02)` true, and 16 allowed paths from
  `PathAllowedChanged`.
- **v3 is superseded.** `0xe6d017…0e2ee` carries the previous source (7,638 bytes)
  and the previous operator `0xB2B3…13A0`. It, v2 and v1 are still unpaused. Every
  page that called v3 live now names v4: `README.md`, `REFERENCE.md`,
  `LIQUIDATION.md`, `READINESS.md`, `MAINNET-GO-NO-GO.md`, `GETTING-STARTED.md`,
  `TERMUX.md`, `MAKE-A-TRADE.md`, `PROFIT-OPTIONS.md`, `PROFIT-AUDIT-REAL.md`,
  `EDGE-MEASUREMENT.md`, `AGENTS.md` and the two code comments that repeated it.
- **The allowed-path count moved from 14 to 16.** The log is the measurement: 16
  events on 16 distinct `keccak256(path)` keys, all true, from the v4 deployment
  block. `allowedPath` still answers false for the two WETH/USDC 0.05% paths that
  only v2 allowed.
- **Docs only.** No transaction was sent, no owner setting was changed, and no
  keeper code path moved. The spec, its two generated pages and the pages above
  are the whole diff.

## 2026-12-11 — a capped repay settles, and a signed path is re-read before it is sent (spec version 11)

spec-version: 11
spec-sha256: 4cd4c34102fed64b4cacf6d6d7bcb459bd8567f3089d2ec42b9d9bbf1d9d1408

- **AAV-07 is closed in the contract.** A close factor makes Aave repay less than
  `debtToCover`, so the flash loan left part of its principal owed and the swap
  minimum, priced on the whole principal, could not be cleared. `_settle` now
  counts the unspent part of the loan (`debtToCover - covered`, taken from the
  amounts Aave returned, not from a balance) as available to repay the Vault, prices
  the route's minimum as `owed + floor - unspent`, and reverts with
  `RepayShortfall(available, required)` when the unspent loan plus the swap cannot
  cover `owed`. The `NotProfitable` refusal is unchanged and still runs on the same
  `available` figure. Sizing already capped at the close factor in
  `src/market.ts` — `capDebt` — and borrows exactly `debtToCover`.
- **The pre-signed payload re-reads the allowlist.** A path can be revoked inside
  the payload's 120 s TTL, and the old check only ran when the payload was built.
  `PreparedLiquidation` now carries `swapPathHash`, and the keeper reads
  `allowedPath(hash)` on the contract immediately before the armed send
  (`armedPathAllowed`). A revoked path drops the payload with the rule
  `path-revoked`; a read that fails is also a drop, because an unproven allowlist is
  not a yes.
- **Fork proof:** `contracts/test/CloseFactor.fork.t.sol` takes a real 10 WETH flash
  loan from the live Balancer Vault, has a Pool stub cap the repay at 50% the way
  the close factor does, and shows the loan repaid in full from the 5 unspent plus
  the swap, the floor paid to the owner, and the named shortfall when the route
  returns 0.01 WETH less than its minimum. A larger loan is the Vault saying no:
  it holds ~22.7 WETH at this block (`BAL#528`).
- **A new deployment is needed.** The source in this tree compiles to 7,678 bytes of
  runtime (was 7,638 live), so the live v3 contract does not carry this branch.
  Nothing was deployed and no owner setting was touched.
- **The old cap test was replaced.** `testCloseFactorCapLeavesThePrincipalOwedAndReverts`
  asserted the router's `0x08c379a0` string: it measured the defect. It is replaced
  by `testCloseFactorCapRepaysPrincipalAndFeeFromTheUnspentLoan` and
  `testCappedPositionWhoseSwapCannotCoverPrincipalAndFeeRevertsWithTheNamedReason`.

## 2026-12-11 — the flash fee and the L1 fee are read, priced and budgeted (spec version 10)

spec-version: 10
spec-sha256: 8f41bdce72254a63179bf5945ffeb33d002cee0bbaa8e24e4be42133a63c9be1

- **Balancer's flash fee was a constant 0 in `src/loan-source.ts`.** The Vault
  charges `feeAmounts[0]` and governance can move the percentage, so the keeper now
  reads `getProtocolFeesCollector()` on the Vault and
  `getFlashLoanFeePercentage()` on the collector (`src/flash-fee.ts`), converts the
  WAD to whole bps, and carries it into `sizeTrade` and the margin. A fee above
  `policy.maxFlashFeeBps` refuses the trade with the two numbers; a failed or
  impossible read prices the borrow at that stop and warns once, never at zero.
- **Base's L1 data fee was outside the gas budget.** It is read at send time from
  the GasPriceOracle predeploy for a representative payload (`src/l1-fee.ts`), added
  to the worst-case gas in `checkCaps`, and charged to the daily gas budget in
  `recordSend`. The armed path prices the exact serialized transaction; a failed
  read charges the documented fallback and says so.
- **The send path returns what it spent.** `act` returns the hash plus the gas this
  send must be charged for, and `sendAndCharge` hands that number to the charge
  callback, so the budget includes the L1 fee. The three `sendAndCharge` cases in
  `tests/execute.test.ts` changed shape with the signature; their assertions are the
  same ones, unchanged in meaning.
- **Fork proof:** `contracts/test/FeeReads.fork.t.sol` reads the live Vault and the
  real oracle on Base: the collector answers with a fee inside the stop, the oracle
  prices the representative payload, and the liquidator the fees are for has code.
- **`strictness.json` counts 14 test doubles, was 12.** The two new readers each
  need a fake client, and the register is where a new cast is reviewed.

## 2026-12-11 — an audit of the money path, the gates and the documents (spec version 10)

spec-version: 10
spec-sha256: 8f41bdce72254a63179bf5945ffeb33d002cee0bbaa8e24e4be42133a63c9be1

- **The exit-depth cache was keyed by the debt asset, not the route.** Every
  collateral paying out into the same debt asset shared one measurement, so a
  cbETH position could be priced with cbBTC's 6.25M pool and sized into a 19,445
  USD one. The key is `path.hash`; `tests/market.test.ts` "measures each route
  separately" re-routes the same pair to a thinner pool and reads the second
  measurement.
- **The attempt guard refused the size the sizer had just chosen.**
  `Opportunity.depthLimitUsd` carried half the exit side while the sizer raises
  its ceiling to the measured ticket on a pool between one and two tickets deep.
  It now carries the ceiling the sizer applied.
- **`refuseAboveTicket` was dead code that capped a seize at the ticket.** Nothing
  in the send path called it, and the sizer trades above the ticket by design, so
  it and its three assertions are removed.
- **A pair was dropped in silence when the collateral could not cover the seize.**
  It is now `seizeFitsCollateral`, with the reason and both numbers said once per
  pair.
- **Direct funding approved `maxUint256` to the Pool before the liquidation was
  simulated.** It approves exactly the repayment, so a failed liquidation leaves an
  approval the size of one trade.
- **Nine preflight checks reported PASS without running.** With no
  `FLASH_LIQUIDATOR` there is nothing to read, so they now report SKIPPED, and
  `readinessSummary` counts skips outside the numerator. `READINESS: 39/40` where
  nine of the 39 never touched the chain was a claim the run did not make.
- **The revert table had 14 of the contract's 18 errors.** `PathNotAllowed`,
  `SwapTargetNotAllowed`, `NothingSeized` and `BadRoute` were decoded as "the
  protocol refused the position", so a swap path the owner removed passed the
  preflight line. The table is now pinned to the source by a test that parses every
  `error` declaration above `contract RouteExecutor`.
- **Two checks named "ABI matches" compared a file with itself.** One asserted the
  bytecode file was non-empty, the other that it existed. `abiDrift` now compares
  the compiled artifact with the keeper's ABI in both directions, and the second
  check is gone.
- **`APPROVED_LIMITS` said $2,500 while `policy.json` enforced $5,000,000**, so
  `npm run ready` had failed on the shipped policy since a8740ec. The ceiling is
  the stale side: the raise was a deliberate trade for measured-depth sizing
  (docs/PROVIDER-AUDIT.md). It now matches, and a test pins the ceilings to
  `policy.json` so the next raise is a build failure until it is approved here.
- **The audit file, the alert channel and the halt reason wrote credentials.** The
  logger redacted, and those three writers did not: a keyed RPC URL in a viem error
  reached `logs/audit.jsonl`, the webhook body and `state/policy-state.json`.
  Redaction now happens in `appendAudit` (before hashing, so the chain still
  verifies), in `buildAlertText`/`sendAlert`, and once in `handleFatal`. A bigint in
  an alert's meta also threw before the fetch and lost the alert; bigints are now
  rendered as strings.
- **Redaction missed the two endpoints that keep their key in a path segment.**
  QuickNode (`*.quiknode.pro/<token>`) and Ankr (`rpc.ankr.com/<chain>/<key>`) are
  named patterns. A block-explorer transaction hash is still left alone.
- **The documents the code contradicts, corrected.** `docs/POLICY.md` and the spec
  now state the enforced $5,000,000 / $25,000,000; the spec's Morpho provider said
  it checks its balance where the contract approves and Morpho pulls; the DssFlash
  row said `amount` where the code approves `amount + fee`; `addressesNote` now
  records the v3 read; docs/PROVIDER-AUDIT.md row 3 and R1 listed Euler as an
  allowance payer and Morpho as a balance checker; docs/GLOSSARY.md's present-tense
  table published four settings that no longer exist; docs/LIQUIDATION.md BAL-06
  cited Balancer's error-codes page for a requirement it does not state; and
  `scripts/deploy.ts` and `scripts/preflight.ts` described v1 and v2 as live.
- **Checked and left alone:** the close-factor branch that allows the whole reserve
  when either side is under 2,000 USD base units reads `>= 2,000` for the 50%
  branch, which is Aave's "is worth less than 2,000" rule. `refuseOversized`,
  `capDebt`, `minProfitUnits` and the shrink margin all floor in the safe direction.

## 2026-12-11 — one liquidation document per lender requirement, and v3 recorded (spec version 9)

spec-version: 9
spec-sha256: 2378969cbaadecfdbd578b72cfc4f4164d8b74d7a0de11eb6a68d261b3f0b838

- **`docs/LIQUIDATION.md`** is the one page for every flash lender this system can
  use: Aave's `liquidationCall` and close factor, the Balancer V2 Vault, Aave's
  `flashLoanSimple`, Morpho Blue, Euler V2, Compound V3 Comet and Uniswap V3
  SwapRouter02. Every row names the vendor document and its link, the requirement in
  one sentence, the code anchor, the named test, and whether it is met or open.
- **`npm run check:liquidation` is in `verify`.** It fails when an anchor, a named
  test, a lender group, a provider id, a vendor link or the live address drifts.
- **v3 is the live contract**: `0xe6d017c30898077a86fd299ed09e27a48070e2ee`, block
  68,916,874, transaction `0x38d4e7a4611dd2d3b7474a9142ab1fda86a33541b062a999487cd3caf8049c2e`,
  7,638 bytes, floor 10 bps, unpaused, verified on Basescan. Fourteen packed paths
  are allowed, read from `PathAllowedChanged`; the hand-over note said 15, and the
  log is the measurement.
- **Eight new Solidity tests** prove the lender rules that had no offline proof:
  `testPoolPullsExactlyTheDebtCoveredAndKeepsNoAllowance`,
  `testLiquidationAsksForTheUnderlyingNotTheAToken`,
  `testCloseFactorCapLeavesThePrincipalOwedAndReverts`,
  `testAaveFlashIsPulledForAmountPlusPremium`,
  `testEulerIsRepaidByATransferNotAnAllowance`,
  `testRefusesAnEulerVaultThatCarriesAHook`,
  `testRefusesAnEulerVaultWhoseHookCannotBeRead`,
  `testCometIsRepaidByTheERC3156PullAndReturnsTheHash`.
- **The fork suite's Euler test was wrong and is replaced.** It claimed the executor
  has no `onFlashLoan(bytes)` callback, and it does. The new test reads the
  callback's refusal from the executor and the absence from the liquidator's own
  dispatcher, so each contract is described as it is.
- **Two open items are recorded, not hidden:** the close-factor cap that leaves the
  Balancer principal owed (AAV-07), and the V3-only live contract, which cannot
  express a Uniswap V4 route (UNI-06).

## 2026-12-10 — the lender conformance pass, and v2's shape back in the source (spec version 8)

spec-version: 8
spec-sha256: 1b746308e67842f05df25d29b42335f1b494304ee3d642e470a552e1fa0c7e0a

- **The contract source is the v2 shape that is live on Base.** `FlashLiquidator`
  gains the owner's `allowedPath` list (`setPathAllowed`), a seeded
  `swapTargetAllowed` list (`setSwapTarget`), and a profit floor measured on the
  debt the Pool actually repaid. `liquidate` refuses any packed path whose hash
  is not allowed, so the operator no longer decides where the seized collateral
  goes, and the floor no longer comes from a price.
- **`minProfitBps` is 10 on chain.** Two reads on 2026-12-10 (blocks 68,666,672
  and 68,673,779) returned 10; the 10 Dec conformance audit recorded 300 from an
  earlier read. The spec and the readiness page now carry the chain's number, and
  the audit keeps its own as a record.
- **The Balancer callback checks the loan it asked for**: one amount, one fee,
  and `amounts[0] == debtToCover`, else `BadRoute`; zero collateral stops with
  `NothingSeized` before the swap.
- **`RouteExecutor` fixes from the lender review.** Morpho is repaid with an
  allowance because Morpho pulls with `transferFrom` after the callback; a V4
  swap's unused input is taken back so a partial fill cannot leave
  `CurrencyNotSettled`; a V3 pool is checked through `factory()` instead of
  trusting the route; and pools and targets must be owner-allowed
  (`setAllowedPool`, `setAllowedV4Pool`, `setSwapTarget`).
- Evidence: [flash-lender-conformance.md](flash-lender-conformance.md) records
  each provider rule, the verdict, the line and the test.
- New errors: `PathNotAllowed`, `SwapTargetNotAllowed`, `NothingSeized`,
  `BadRoute`; `PoolNotAllowed`, `PoolKeyNotAllowed`, `TargetNotAllowed`.

## 2026-12-10 — tBTC's exit is two hops through cbBTC, and the keeper has per-asset tickets (spec version 7)

spec-version: 7
spec-sha256: 14f18f6334c1456dda6ff710b4fe27e9db59f6713287c8261153dc5f70512c02

- **tBTC is addable without a contract change, but not through V4.** The V4 tBTC/USDC 0.3% pool is the
  deepest non-stable exit (1,073,902 USD on the exit side at block 68,568,292), and the live v2 cannot
  use it: `setPathAllowed(bytes)` keys `keccak256` of a packed path and `_swapCollateral` calls
  `SwapRouter02.exactInput`, which is V3 only. A V4 leg has no packed form, so it cannot be allowlisted
  at all. The measured V3 way round is the tBTC/cbBTC 0.01% pool `0x720651DE0fE574916fE9846004f3ad7f7E7D4ac4`
  (1.9228 tBTC, cbBTC side worth 44,801 USD at block 68,572,581), then cbBTC to USDC or WETH on paths
  already planned. Two 66-byte two-hop paths are recorded as planned: hashes
  `0xe4129447d63feae881d6f4e95b909a33ce6582f9f3799bba4db6bd108df5101d` (to USDC) and
  `0xb115d7f87836897322d2f2c57b9859c2223f152a321e5d7a4bccd32e1a024613` (to WETH).
- **The keeper will still refuse tBTC.** It has no measured ticket, and an unmeasured asset is refused,
  not allowed. A ticket above about 1,300 USD must be quoted first, because hop one holds only 44,801 USD.
- **Per-asset tickets are recorded in the docs and enforced in the keeper**: 10,000 USD for cbETH, wstETH,
  weETH, EURC and AAVE, 100,000 USD for cbBTC, and "no measured ticket" for everything else. The keeper
  clamps an attempt down to the ticket and refuses an unmeasured asset by name.

## 2026-12-10 — Pair coverage on Base: twelve planned paths, none allowed yet (spec version 6)

spec-version: 6
spec-sha256: 4b58536f85ffd67f6e566cda237f48b44b0f63f7a5f2f7c7c06836f946d3e619

- **The pair coverage scan is recorded.** `docs/PROVIDER-AUDIT.md` has a new section, "Pair coverage on
  Base": the fifteen Aave reserves at block 68,567,132, each one's LTV, liquidation threshold and bonus,
  the Uniswap V3 exit for each liquidatable reserve with its depth in USD, the twelve paths worth
  allowlisting with packed bytes and `keccak256`, the Uniswap V4 check at block 68,568,292, and what would
  break each row.
- **Thirteen of fifteen reserves can be liquidated** (eleven realistically: ezETH and wrsETH sit at a 0.1%
  threshold). GHO and syrupUSDC have a zero threshold, so they are dead. Seven reserves have a usable V3
  exit of at least $10,000: cbETH, USDbC, wstETH, weETH, cbBTC, EURC and AAVE.
- **Twelve paths are in the spec as planned, not allowed.** Each `swapPaths` row carries `allowed: false`,
  `allowedAt: "planned, not yet allowed on chain"` and `planned: true`, and `docs/REFERENCE.md` prints them
  as `no (planned)`. The two live paths are unchanged. The owner still has to send `setPathAllowed` for
  each one before the keeper may use it.
- **A doc claim now ties the keeper to the spec list.** `docClaims` requires
  `docs/PROVIDER-AUDIT.md` to keep the sentence that the keeper reads `allowedPath` on chain for every path
  in the spec and refuses any route whose hash is not allowed, so the spec and the keeper's gate cannot
  drift apart silently.
- **Uniswap V4 gives tBTC a usable exit and nothing to ezETH, wrsETH or LBTC.** Aerodrome Slipstream is the
  next venue named for those three.

## 2026-12-10 — The suites ran: 73 of 73 on a Base fork, and Euler's proxy is resolved (spec version 5)

spec-version: 5
spec-sha256: 3c956243bde9a47edb52d0c2e3bd4c3c462c163e81b5228657057d2a1f3f3cbc

- **`forge` runs here.** Installed without root (`curl -L https://foundry.paradigm.xyz | bash`,
  then `foundryup`) at `~/.foundry/bin`, version **1.10.1**, commit `7c15a1dd`.
- **Sizes, with the repo's optimizer settings** (`solc` 0.8.26, optimizer on, 200 runs):
  `RouteExecutor` 21,428 B runtime / 22,351 B init, margin 3,148 B;
  `FlashLiquidator` 7,385 B / 8,049 B, margin 17,191 B. Nothing deployable is
  over 24,576 B. With the optimizer **off** `RouteExecutor` is 34,667 B, over the
  limit by 10,091 B, and `FlashLiquidator` is 11,951 B — so the optimizer is
  required for `RouteExecutor`, not optional.
- **Suites.** `forge test`: 45 passed, 0 failed, 22 skipped (fork suites skip
  without a URL). `forge test --fork-url https://base-rpc.publicnode.com
  --fork-block-number 68559587`: **73 passed, 0 failed, 0 skipped**.
- **Eleven tests were wrong, not the contract.** Offline suites called `execute`
  from the test contract while the operator was a constant, so they hit
  `NotOperator` before the check they named; the mock lender wrapped a callback
  revert in `Error("callback failed")`, hiding `Paused`; the fork suites never set
  `maxLoan`, so the new cap refused them with `CapUnset`; one fork test used id 9
  for `UnknownProvider`, but 9 is Equalizer; one assumed the Aave pool holds WETH
  when the aToken does; and the V3 test borrowed from, then swapped through, the
  same pool, which reverts `LOK` because a V3 flash locks its pool. All fixed in
  the tests, with the reason recorded next to each.
- **A V3 flash locks its own pool.** That is a real route constraint, now
  documented: a route financed by a V3 pool must swap through another tier.
- **Euler's proxy is resolved.** eWETH-38 is a **beacon proxy**: the EIP-1967
  slots read zero and `implementation()` reverts, but beacon slot
  `0xa3f0ad74e5423aebfd80d3ef4346578335a9a72aeaee59ff6cb3582b35133d50` answers
  beacon `0x7f321498a801a191a93c840750ed637149ddf8d0`, whose `implementation()`
  is `0x30a9A9654804F1e5b3291a86E83EdeD7cF281618`: 23,147 B of code, carrying
  selector `0x5296a431` = `flashLoan(uint256,bytes)`. Row 6 moves from unproven
  to proved. eUSDC-77 reads zero in that slot and stays unproven.
- **Still unproven: a completed repayment.** Every fork borrow ends at
  `NotProfitable` because a WETH→USDC→WETH loop cannot clear the pool fees at any
  block. Entry, fee quoting, refusal by name and the repayment gate are proved;
  the repayment being taken is not.

## 2026-12-10 — Euler's callback was wrong, and the cap is in the contract (spec version 5)

- **Euler's callback was wrong, and is fixed.** I had implemented `onFlashLoan(
  address token, uint256 amount, uint256 fee, bytes data)` returning bytes32.
  Euler V2's EVault calls `onFlashLoan(bytes data)`: one argument, no fee, no
  return value, and the entry point is `flashLoan(uint256 amount, bytes data)`
  with no token argument. The callback, the entry call and the repayment path
  (a transfer, not an allowance) are all corrected, with a test that any other
  caller is refused by name.
- **Euler is on Base.** eWETH-38 at 0xC64FD6138f980a5587412dAC75E04363046aE32E
  (asset WETH) and eUSDC-77 at 0xffaabc0bfbcec0355129e7653c6f1923ec533b66 are
  366-byte proxies. `hookConfig()` answers two zero words, so no hook is set.
  A vault with a hook, or one whose hook cannot be read, is refused.
- **The per-trade cap is now on chain.** `maxLoan[asset]`, owner-set, checked in
  `execute` after the size check: `AboveTradeCap` above it, `CapUnset` when the
  owner never set one. The keeper's caps in `src/caps.ts` no longer stand alone.
- **Spark, Solo and DssFlash stay out**, each row saying why: SparkLend is not on
  Base (Spark Savings is a deposit product), and Solo and DssFlash are
  Ethereum-only.

Not deployed. The cap and the Euler fix wait for Chenzo.

Evidence: Base block 68,559,587 for the Euler proxies, their asset() and
hookConfig(); docs.euler.finance/build/evk/interacting-with-vaults for the
callback shape, read 2026-12-10.
spec-version: 5
spec-sha256: 250cc80bee50271298eab511acabb7b541d38ee1d72ca360019a07f7c3e3cecd

## 2026-12-10 — the five properties, and the v2 gap closed as a search (spec version 4)

- **The v2 gap: not found, and said so.** The deployed v2 is unverified on
  Basescan, and `git log --all -S setPathAllowed` plus `git grep setPathAllowed`
  over every reachable commit return only two documents. No `src/` file holds a
  `setPathAllowed`, `allowedPath` or `collateralValue` ABI. The spec's unmeasured
  entry now records that search instead of the bare gap. No ABI was written from
  memory.
- **Five properties, each with a named test.** [AUDIT-FIVE-PROPERTIES.md](
  AUDIT-FIVE-PROPERTIES.md) covers rounding, repayment, callback auth, controls
  and invariants. One part ran: `tests/provider-math.test.ts` proves V2 repayment
  is never a wei short and the floor rounds down by at most a wei. The Solidity
  tests are written and **not run**: this host has no `forge`.
- **The worst finding, F2.** `RouteExecutor` has no spending cap. The per-trade
  and per-day caps live in `src/caps.ts`, on the keeper, so the operator key can
  borrow up to the provider's whole balance. At block 68,556,106 that is
  49,378.57 USDC and 22.2248 WETH in the Balancer Vault. Fix: an owner-set
  `maxLoan[asset]` checked in `execute`.
- **The Balancer ceiling is a recorded claim**, with its block and its numbers.

Evidence: Base block 68,556,106 for the balances; Basescan and the two git
searches for the v2 gap, both read 2026-12-10.
spec-version: 4
spec-sha256: ad2f4dedd8565d196565ba012e679e1a9a113f8fbe964e2a250ae7f950fa5031

## 2026-12-10 — the eleven providers in the spec (spec version 3)

- **Providers in the spec.** All eleven flash-loan families are now spec data:
  id, entry point, callback and its argument shape, fee model, repayment timing,
  the auth check that guards the callback, and a Base address with its measured
  code size — or an explicit "not on Base" line. Both are rendered into
  [REFERENCE.md](REFERENCE.md); neither can be blank. The code sizes were read at
  Base block 68,552,098.
- **The executor's refusals in the error list.** [ERRORS.md](ERRORS.md) now
  carries all 28 errors `RouteExecutor` raises, held to that contract's artifact
  the same way the liquidator's 14 are held to theirs.
- **Two recorded claims.** The Balancer V2 flash-loan rules (sorted tokens,
  `amounts + feeAmounts` due by the end of the callback, `feeAmounts` never
  assumed zero) and the 3 November 2025 v2 drain (over $100M, nine chains, Stable
  Math rounding direction, v3 unaffected) are in the spec with their sources and
  read dates, and are rendered as a table.
- **New gate rules.** `check:spec` fails when a provider row loses its address or
  its "not on Base" line, when a row has both, when the executor's artifact and
  its documented errors differ, or when a recorded claim has no source or date.
- **The v2 ABI is still not in this tree.** v2's source is not here, so no v2
  artifact can be built on this host and the ABI in the spec is still v1's. That
  gap is stated in the spec's unmeasured list, not papered over.

Evidence: chain reads at Base block 68,552,098 on 2026-12-10; the two external
claims cite docs-v2.balancer.fi and blog.trailofbits.com with their read dates.
spec-version: 3
spec-sha256: e4874dab47bb221f9d79cc12fe6454e259baa659f971b4c033fa31ec19b4757c

## 2026-12-10 — eleven flash-loan families in one executor (spec version 2)

- **One contract, eleven ids.** `RouteExecutor` in the canonical file now takes
  Aave V3 (1), Balancer V2 (2), Morpho Blue (3), a Uniswap V3 pool (4),
  Compound V3 Comet (5), an Euler V2 vault (6), Spark (7), a Uniswap V2 pair (8),
  Equalizer (9), dYdX Solo Margin (10) and Maker DssFlash (11) through the same
  `execute(route)`. Ids 1 to 4 keep their values, so a route encoded before this
  change still decodes.
- **One callback per family**, each with its own `msg.sender` check. A new
  `_activeProvider` is set before the loan call and cleared after it, and every
  callback checks it **before** the route hash is consumed, so a stranger who
  copies the calldata cannot burn the hash. `uniswapV3FlashCallback` used to
  consume the hash first; it no longer does.
- **A provider id can only reach its own address.** Ids 1 to 3 are immutable and
  refuse a route that names another address (`ProviderMismatch`). Every other id
  calls the address the route names, and that address must hold code
  (`ProviderHasNoCode`). Solo is refused by name (`UnsupportedProvider`): its
  `operate` call needs a market id the `Route` tuple has no field for.
- **Repayment is two styles, and the code says which.** Pullers (Aave, Spark,
  Comet, Euler, Equalizer, DssFlash) get an allowance of exactly what is owed and
  it is revoked when the loan call returns; checkers (Balancer, Morpho, both
  Uniswap families) want the tokens already in the contract.
- **The audit.** [PROVIDER-AUDIT.md](PROVIDER-AUDIT.md) has the eleven-row table:
  who exists on Base and at what code size, the fee model, the repayment timing,
  the auth check per family, and the status. Six exist on Base; four are unproven
  or absent; one is blocked. Nine risks are listed with severity and fix.
- **Tests.** `contracts/test/RouteExecutorProviders.t.sol` (offline refusals) and
  `RouteExecutorProviders.fork.t.sol` (the six Base addresses). **Neither has been
  run**: this host has no `forge`.

Evidence: chain reads at Base block 68,552,098 on 2026-12-10; `RouteExecutor`
compiled with solc 0.8.26, optimizer on, runs 200: runtime 20,744 bytes, creation
21,660 bytes. Without the optimizer the runtime is 33,404 bytes, over the
24,576-byte EIP-170 limit, so the optimizer setting is part of the contract's
liveness, not a preference.
spec-version: 2
spec-sha256: 3f89f8c899749fd014fd5d39448e128269aed48d7510fee55892f095a636aaa5

## 2026-12-10 — documentation as a contract (spec version 1)

- **One spec.** `spec/keeper.spec.json` is now the single source for the ABI, the
  live and superseded addresses, the numbers that matter, every error and every
  event. Its ABI half is copied from the compiled artifact, not retyped.
- **Generated pages.** `docs/REFERENCE.md` and `docs/ERRORS.md` are written from
  the spec by `scripts/docs-gen.ts`. The old hand-written A–Z name index moved to
  [NAMES.md](NAMES.md) and is still generated by `scripts/layout-check.mjs`.
- **Drift gate.** `npm run check:spec` fails when the spec ABI is not the
  artifact's, when either generated page is stale, when a document names an
  address the spec does not know, when a recorded claim no longer reads as the
  spec says, or when the spec changed without this entry.
- **Guides.** [GETTING-STARTED.md](GETTING-STARTED.md) is the ten-minute path from
  a fresh clone to a dry run.
- The live contract named throughout is v2,
  `0x931aD295eB52c2FBA8d54119849B07A2BC01E083`.

Evidence: this commit; chain reads of 2026-12-10 recorded in the spec.
spec-version: 1
spec-sha256: 86a977a6a6378a24e1ad7a72f875a581f63772398535410ccdcbb7445b123494

## 2026-12-10 — the conformance audit

- The profit floor became one number: `DEFAULT_PROFIT_FLOOR_BPS` in
  `src/config.ts`, and the keeper refuses to start when the contract disagrees.
- The keeper's skip rule was corrected for v2's unit: the floor is a share of the
  debt repaid, not of the seized collateral.
- `FLASH_LIQUIDATOR` is resolved from every layer at once; two different values
  are a startup refusal that names each copy.
- A test hashes `swapPathFor()`'s own output against the two allowed path keys.
- Twelve documentation claims were corrected or scoped to v1.
- The findings, file and line for each are in [CONFORMANCE.md](CONFORMANCE.md).

Evidence: commit `80c0a3f`, 2026-12-10 10:50:59Z.

## 2026-12-10 — both swap paths allowed on v2

The owner called `setPathAllowed` for WETH → USDC and USDC → WETH at the 0.05% fee
tier. Before this, every liquidation reverted `PathNotAllowed`: the contract is
fail-closed by design.

Evidence: block 68,505,729, tx
`0x2a8b7f980803ceae8881482b6e4e48c65008604259ab118d89670190e486bbc2`
(WETH → USDC, 08:32:01Z) and block 68,505,738, tx
`0xbe71bb8109764077acfe3b1149bb3018e784efff647f614eda2a66f371fcf1c5`
(USDC → WETH, 08:32:03Z).

## 2026-12-10 — v2 deployed

`0x931aD295eB52c2FBA8d54119849B07A2BC01E083`, 7,880 bytes of runtime code,
`minProfitBps` 300, owner `0xbdf5…407a`, operator `0xB2B3…13A0`. v2 prices the
floor as a share of the debt repaid and gates the swap on an owner-set allowlist
of paths.

Evidence: block 68,445,086, 05:09:52Z; `eth_getCode` and the getters re-read on
2026-12-10 and recorded in `spec/keeper.spec.json`.

## 2026-12-10 — the mainnet verdict, and the measurement

- `1e45581` — the GO / NO-GO document was written from chain reads: cost per send,
  seven-day opportunities, break-even win rate. Verdict: no-go on the money case,
  not on the code.
- `1162274` — a phone page and a rebuild page were added.
- `e0e7481` — the 30-day measurement of where a trade can happen: the floor, the
  speed and the venue.

Evidence: commit dates 2026-12-10; the numbers are in
[MAINNET-GO-NO-GO.md](MAINNET-GO-NO-GO.md) and [MAKE-A-TRADE.md](MAKE-A-TRADE.md).

## 2026-12-09 — v1 deployed

`0x1d8030e69E9f356e1c747D00C70371989D835f12`, 7,385 bytes, `minProfitBps` 500 of
the seized collateral's value. It is superseded and **still unpaused** as of
2026-12-10; the owner should pause it so it cannot be called by mistake.

Evidence: block 68,077,215, 08:43:38Z, deploy tx
`0x4f612bfe982cbc82f1f4675690247750bc9fc8dab450920b240321c165cec09a`.

## 2026-12-09 — the Termux setup written down, and the roll

- `cbe6a81` — the Termux setup that keeps failing: the exact folder, the secret
  file, the commands. See [TERMUX.md](TERMUX.md).
- `03bb2ae` — a roll report every 100 executions, built from the records only.

Evidence: commit dates 2026-12-09.

## 2026-12-07 — routes across venues

`66d4776` let a planned route borrow from the cheapest lender and cross venues.
The keeper now plans a route instead of assuming one pool.

Evidence: commit date 2026-12-07.

## Before 2026-12-07

The repository history before this date covers the keeper's policies, gates,
tests and audits; `git log --before=2026-12-07` lists it. Those changes were not
backfilled here because the dates in this file must be checkable, and a commit
subject is a thinner record than a block or a deploy.
