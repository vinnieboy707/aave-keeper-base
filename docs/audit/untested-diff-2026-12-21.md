# Untested diff audit, m251, 2026-12-21

Read-only audit of changes after commit `09b428e` on the two remote heads. No source file was changed.

## Heads and read time

| Item | Value |
| --- | --- |
| Base commit | `09b428e1cf05e01b87aa967530262167fcf89bdc` (2026-12-21 20:30:32 UTC, fix(m247)) |
| Newest remote `main` | `92214c5ae0142e2d8a07877d7fb4b4bd07768c91` (2026-12-21 11:32:20 UTC) |
| Newest remote chat branch `freebuff/e28858df085837b27b42784e` | `c6fd2bfe69bd1c6ec53166ab96d08974298d7f2e` (2026-12-21 22:28:33 UTC) |
| California read time | 2026-12-21 14:53:19 PST (America/Los_Angeles) |
| Workspace branch note | The workspace checkout is `freebuff/e28858df085837b27b42784e`. Remote `origin` has no branch `freebuff/0d44c86a6fd16bd9f364749f`. |

## Important divergence note

`09b428e` is an ancestor of the chat branch but NOT of `origin/main`. The merge-base of `09b428e` and `origin/main` is `7b1ad127199cfb201b82d0accecce1fc8f809942` (2026-12-20 22:08:35 UTC).

- Chat branch diff `09b428e..c6fd2bf`: 8 commits, 28 files.
- Main new work since the merge-base, `7b1ad12..92214c5`: 5 commits, 50 files. Main is behind the branch line: it lacks the 38 commits between `7b1ad12` and `09b428e`.
- Literal `git diff 09b428e origin/main`: 320 files = the 50 main files plus the reversal of those 38 branch-line commits. Section 3 lists all 320 names. The reversal files are not new main changes and no main test can fail when they are "reverted", because main's tree is the pre-change tree for them.

## 1. Chat branch `09b428e..c6fd2bf`

Legend: TESTED means a named test or gate fails when that change is reverted. Gate means a verify check (not a unit test) fails.

| # | File | Change | Status | Test that fails if reverted |
| --- | --- | --- | --- | --- |
| B1 | AGENTS.md | Operator-assumption wording, source register rows for venue re-read and per-chain/placeholder deploy floors | TESTED | tests/floor-fee-sources.test.ts: "F1/F2 owner instructions are marked operator assumptions and no source URL is invented"; "U5 Arbitrum deploy floor is an explicit PLACEHOLDER with the fill steps"; "AGENTS.md source register carries every new value with source, block/window and California read time" |
| B2 | CHANGELOG.md | Added m248 bullet | TESTED | tests/m253-audit-closure.test.ts: "B2 CHANGELOG.md keeps the m248 closure bullet naming F1/F2, per-chain floor, placeholder and re-read" |
| B3 | OPEN-WORK.json | Claim/close rows for m245b and m250 | TESTED | tests/m253-audit-closure.test.ts: "B3 OPEN-WORK.json keeps the m245b claim/progress rows and the m250 closed row" |
| B4 | config/chains/arbitrum.json | Arbitrum deploy floor placeholder note | TESTED | tests/floor-fee-sources.test.ts: "U5 Arbitrum deploy floor is an explicit PLACEHOLDER with the fill steps"; "U10 Arbitrum venue fee scan covers the allowed-path hops with block, host, date and pool address" |
| B5 | config/chains/ethereum.json | cbBTC/WETH 1% pool second-read note | TESTED | tests/floor-fee-sources.test.ts: "U9 Ethereum venue fee scan covers the allowed-path hops with block, host, date and pool address" |
| B6 | data/api-map.json | Regenerated map | TESTED (gate) | npm run integrity (tests/integrity.test.ts "this repository" drift check) |
| B7 | data/ethereum-venue-fees-2026-12-21.json | Added `liquidity_recheck` block | TESTED | tests/floor-fee-sources.test.ts: "U9 Ethereum venue fee scan covers the allowed-path hops with block, host, date and pool address" |
| B8 | docs/GLOSSARY.md | Operator-assumption wording | TESTED | tests/floor-fee-sources.test.ts: "F1/F2 owner instructions are marked operator assumptions and no source URL is invented" |
| B9 | docs/INDEX.md | Row for docs/audit/clean-clone-verify-2026-12-21.md | TESTED (gate) | npm run check:index |
| B10 | docs/MAP.md | Regenerated map page | TESTED (gate) | npm run integrity |
| B11 | docs/POLICY.md | Operator-assumption wording for m122 floor | TESTED | tests/floor-fee-sources.test.ts: "F1/F2 owner instructions are marked operator assumptions and no source URL is invented" |
| B12 | docs/audit/clean-clone-verify-2026-12-21.md | New m250 clean-clone record | TESTED | tests/m253-audit-closure.test.ts: "B12 docs/audit/clean-clone-verify-2026-12-21.md keeps the recorded heads, test count and check:stats failure" |
| B13 | docs/audit/floor-and-fee-fixes-2026-12-21.md | Added m248 fix rows and wording | TESTED | tests/floor-fee-sources.test.ts: U4, U5, U9 and F1/F2 tests read and assert its phrases |
| B14 | docs/audit/floor-and-fee-numbers-vs-source-2026-12-21.md | F1/F2 closed as operator assumptions | TESTED | tests/floor-fee-sources.test.ts: "F1/F2 owner instructions are marked operator assumptions and no source URL is invented" |
| B15 | handoff/log/20261221T213318868Z-freebuff-freebuff-cloud-baa995.md | New handoff entry | TESTED | tests/m253-audit-closure.test.ts: "B15-B18 handoff log entries exist with agent, device, item, did and next fields" |
| B16 | handoff/log/20261221T213648222Z-freebuff-freebuff-cloud-0a8b37.md | New handoff entry | TESTED | tests/m253-audit-closure.test.ts: "B15-B18 handoff log entries exist with agent, device, item, did and next fields" |
| B17 | handoff/log/20261221T213844886Z-freebuff-freebuff-cloud-33a56a.md | New handoff entry | TESTED | tests/m253-audit-closure.test.ts: "B15-B18 handoff log entries exist with agent, device, item, did and next fields" |
| B18 | handoff/log/20261221T214055347Z-freebuff-freebuff-cloud-a00193.md | New handoff entry | TESTED | tests/m253-audit-closure.test.ts: "B15-B18 handoff log entries exist with agent, device, item, did and next fields" |
| B19 | handoff/log/20261221T214250621Z-freebuff-freebuff-cloud-a930f8.md | New handoff entry | TESTED | tests/m261-audit-closure.test.ts: "B19 handoff log 20261221T214250621Z exists with agent, device, item and did fields" |
| B20 | handoff/log/20261221T215630343Z-freebuff-freebuff-cloud-bfad40.md | New handoff entry | TESTED | tests/m261-audit-closure.test.ts: "B20 handoff log 20261221T215630343Z exists with agent, device, item and did fields" |
| B21 | handoff/log/20261221T222539224Z-freebuff-freebuff-cloud-19abf8.md | New handoff entry | TESTED | tests/m261-audit-closure.test.ts: "B21 handoff log 20261221T222539224Z exists with agent, device, item and did fields" |
| B22 | handoff/log/20261221T222833698Z-freebuff-freebuff-cloud-606214.md | New handoff entry | TESTED | tests/m261-audit-closure.test.ts: "B22 handoff log 20261221T222833698Z exists with agent, device, item, done and verify fields" |
| B23 | scripts/chains-config-check.ts | New exported `deployFloorLabelProblems` function | TESTED | tests/floor-fee-sources.test.ts: "U4 Base deploy floor is per-chain and never reported as shared" (calls the function with good and bad input) |
| B24 | scripts/chains-config-check.ts | `main()` now appends `deployFloorLabelProblems(...)` to `problems` | TESTED | tests/chains-config.test.ts: "CLI main() exits 1 and names the shared-floor problem, and exits 0 on the clean tree" |
| B25 | src/chains.ts | Per-chain Base/Ethereum labels and Arbitrum placeholder/fill comments | TESTED | tests/floor-fee-sources.test.ts: "U4 Base deploy floor is per-chain and never reported as shared"; "U5 Arbitrum deploy floor is an explicit PLACEHOLDER with the fill steps" |
| B26 | src/flash.ts | Comment only: cbBTC/WETH 1% pool re-read | TESTED | tests/floor-fee-sources.test.ts: "U9 Ethereum venue fee scan covers the allowed-path hops with block, host, date and pool address" (asserts block, host and date in src/flash.ts) |
| B27 | src/min-profit-bps.ts | Comment only: operator assumption, no source URL | TESTED | tests/floor-fee-sources.test.ts: "F1/F2 owner instructions are marked operator assumptions and no source URL is invented" |
| B28 | src/profit-floor.ts | Comment only: operator assumption, no source URL | TESTED | tests/floor-fee-sources.test.ts: "F1/F2 owner instructions are marked operator assumptions and no source URL is invented" |
| B29 | tests/floor-fee-sources.test.ts | New/updated U4, U5, U9, F1/F2 tests | TESTED | Same test file: reverting it restores the old U4/U5 assertions that expect the removed "Shared ... floor" wording, and those assertions fail on the new src/chains.ts |

Branch totals: 28 files, 29 rows, 29 TESTED, 0 UNTESTED.

## 2. Main new work `7b1ad12..92214c5`

| # | File | Change | Status | Test that fails if reverted |
| --- | --- | --- | --- | --- |
| M1 | .env.example | New Cloudflare/provider env names block | TESTED | tests/cloudflare-env-names.test.ts: "every env name list and secret checklist carries every canonical spelling"; "old Cloudflare and relay spellings are gone from the live code and env template" |
| M2 | CHANGELOG.md | Added Cloudflare refresh bullet | TESTED | tests/m257-audit-closure.test.ts: "M2 CHANGELOG.md keeps the Cloudflare API refresh bullet naming ONEINCH_API and the four read-only routes" |
| M3 | OPEN-WORK.json | Cloudflare and inventory claim/close rows | TESTED | tests/m257-audit-closure.test.ts: "M3 OPEN-WORK.json keeps the Cloudflare refresh and inventory rows with their status" |
| M4 | README.md | Tier counts and Cloudflare token name in deploy blockers | TESTED (gate) | npm run check:status (scripts/status.mjs reads the exact README line; a missing line throws) and check:criticality for tier counts |
| M5 | cloud-brain/DEPLOY.md | Canonical secret names | TESTED | tests/cloudflare-env-names.test.ts: "every env name list and secret checklist carries every canonical spelling" |
| M6 | cloud-brain/README.md | Canonical secret names and provider routes | TESTED | tests/cloudflare-env-names.test.ts: "every env name list and secret checklist carries every canonical spelling"; "old Cloudflare and relay spellings are gone from the live code and env template" |
| M7 | cloud-brain/scripts/deploy-check.ts | CLOUDFLARE_API_TOKEN name | TESTED | cloud-brain/test/09-deploy-script.test.ts: "deploy check refuses loudly when CLOUDFLARE_API_TOKEN is unset" |
| M8 | cloud-brain/scripts/deploy.ts | CLOUDFLARE_API_TOKEN/ACC_ID names and extra secret values | TESTED | cloud-brain/test/09-deploy-script.test.ts: "deploy script refuses a malformed token before any network call and names the guard"; "deploy script redacts the watch link from a wrangler error line that echoes it" |
| M9 | cloud-brain/scripts/preflight.ts | Canonical secret names and redaction list | TESTED | cloud-brain/test/10-preflight.test.ts: "preflight lists CLOUDFLARE_API_TOKEN by name only when it is missing"; "preflight CLI exits 1 and lists every missing name without values" |
| M10 | cloud-brain/src/deploy-check.ts | CLOUDFLARE_API_TOKEN/ACC_ID constants and refusals | TESTED | cloud-brain/test/08-deploy-check.test.ts: "missing CLOUDFLARE_API_TOKEN refuses loudly and names the variable only" |
| M11 | cloud-brain/src/preflight.ts | Canonical env name list | TESTED | cloud-brain/test/10-preflight.test.ts: "preflight lists CLOUDFLARE_API_TOKEN by name only when it is missing" |
| M12 | cloud-brain/src/providers.ts | New read-only paced provider routes | TESTED | cloud-brain/test/14-providers.test.ts: "provider env names keep ONEINCH_API first and the documented pacing stays under every limit"; "the pacer sleeps the remaining interval before the second call to one provider"; "a missing secret is a loud 503 that names the missing env variable only"; "GET /api/providers reports names and presence only, never values"; "the 1inch route sends bearer auth, returns the price payload and redacts an echoed key"; "the Uniswap route is a quote read only and uses the x-api-key header"; "the arbitrum route reads eth_chainId, expects 42161 and never echoes the keyed URL or key"; "the solana route reads getHealth and fails loudly on a non-ok health answer" |
| M13 | cloud-brain/src/redact.ts | `SECRET_NAME` now matches the word `API` | TESTED | cloud-brain/test/14-providers.test.ts: "the 1inch route sends bearer auth, returns the price payload and redacts an echoed key" (reverting removes ONEINCH_API from secret values and the echoed key leaks) |
| M14 | cloud-brain/src/redact.ts | `LINK_SECRET_ENV_NAMES` adds ARB_ONE_RPC, ARB_ONE_WSS, SOL_RPC, SOL_WSS, CLOUDFLARE_S3_API_ENDPOINT | TESTED | cloud-brain/test/07-watch-alerts-tick.test.ts: "bare link secrets from ARB_ONE_RPC, ARB_ONE_WSS, SOL_RPC, SOL_WSS and CLOUDFLARE_S3_API_ENDPOINT are masked and links keep host only" (runs in npm run verify via npm run brain:test) |
| M15 | cloud-brain/src/types.ts | New Env fields | TESTED | tests/cloudflare-env-names.test.ts: "the Worker Env type names every canonical variable with no drift" |
| M16 | cloud-brain/src/worker.ts | Provider routes wired into handleBrainRequest | TESTED | cloud-brain/test/14-providers.test.ts: "the provider routes are reachable through handleBrainRequest" |
| M17 | cloud-brain/test/08-deploy-check.test.ts | Test updated to CLOUDFLARE_API_TOKEN | TESTED | Same tests: old CLOUDFLARE_TOKEN expectations fail against the new code |
| M18 | cloud-brain/test/09-deploy-script.test.ts | Test updated to CLOUDFLARE_API_TOKEN | TESTED | Same tests: old CLOUDFLARE_TOKEN expectations fail against the new code |
| M19 | cloud-brain/test/10-preflight.test.ts | Preflight test updated to canonical names | TESTED | Same tests: old name expectations fail against the new code |
| M20 | cloud-brain/test/14-providers.test.ts | New provider test file | TESTED | tests/m257-audit-closure.test.ts: "M20 cloud-brain/test/14-providers.test.ts keeps all nine provider test names and brain:test is in verify" |
| M21 | cloud-brain/wrangler.toml | Canonical secret names | TESTED | tests/cloudflare-env-names.test.ts: "every env name list and secret checklist carries every canonical spelling" |
| M22 | criticality.json | Tier rows for new test and inventory data | TESTED (gate) | npm run check:criticality |
| M23 | data/api-map.json | Regenerated map | TESTED (gate) | npm run integrity |
| M24 | data/codebase-inventory-2026-12-21.json | New inventory data file | TESTED | tests/m257-audit-closure.test.ts: "M24 data/codebase-inventory-2026-12-21.json parses, names base commit 7b1ad12 and its counts match the doc summary" |
| M25 | deploy/relay/keeper-webhook.js | Token env renamed to RELAY_KEEPER_TOKEN | TESTED | npm run test:relay, deploy/relay/keeper-webhook.test.mjs: "a relay with no token answers 503 and pushes nothing" and the other token tests |
| M26 | deploy/relay/keeper-webhook.test.mjs | Test updated to RELAY_KEEPER_TOKEN | TESTED | Same relay test: old RELAY_TOKEN fixture fails against the new code |
| M27 | docs/CLOUDFLARE.md | New Cloudflare reference page | TESTED | tests/cloudflare-env-names.test.ts: "the Cloudflare doc lists the Worker routes, bindings, deploy command and secret commands"; "every env name list and secret checklist carries every canonical spelling" |
| M28 | docs/CONTROLS.md | Regenerated env-var count 115 to 132 | TESTED (gate) | npm run check:controls |
| M29 | docs/CRITICALITY.md | Regenerated tiers | TESTED (gate) | npm run check:criticality |
| M30 | docs/FREEBUFF-CLI.md | Cloud Brain blocker names CLOUDFLARE_API_TOKEN/ACC_ID | TESTED | tests/m257-audit-closure.test.ts: "M30 docs/FREEBUFF-CLI.md names CLOUDFLARE_API_TOKEN and CLOUDFLARE_ACC_ID and no old Cloudflare names" |
| M31 | docs/INDEX.md | Rows for CLOUDFLARE.md and CODEBASE-INVENTORY | TESTED (gate) | npm run check:index |
| M32 | docs/KEYS.md | Canonical secret names and provider list | TESTED | tests/cloudflare-env-names.test.ts: "every env name list and secret checklist carries every canonical spelling"; "old Cloudflare and relay spellings are gone from the live code and env template" |
| M33 | docs/NAMES.md | Regenerated reference table | TESTED (gate) | npm run check:layout |
| M34 | docs/RUNBOOK.md | CLOUDFLARE_API_TOKEN prose line | TESTED | tests/m257-audit-closure.test.ts: "M34 docs/RUNBOOK.md names CLOUDFLARE_API_TOKEN with the shape guard and no old Cloudflare names" |
| M35 | docs/STATUS.md | Regenerated status page | TESTED (gate) | npm run check:status |
| M36 | docs/WEBHOOKS.md | RELAY_KEEPER_TOKEN wording | TESTED | tests/readiness-gates.test.ts: "the WEBHOOKS auth wording matches src/webhook.ts and names the right env vars" |
| M37 | docs/audit/CODEBASE-INVENTORY-2026-12-21.md | New inventory audit page | TESTED | tests/m257-audit-closure.test.ts: "M37 docs/audit/CODEBASE-INVENTORY-2026-12-21.md links the JSON inventory and lists the named gaps" |
| M38 | docs/audit/m228-disk-cleanup-2026-12-20.md | Quoted command rewritten without `$1=="!!"` | TESTED | tests/m257-audit-closure.test.ts: "M38 docs/audit/m228-disk-cleanup-2026-12-20.md keeps the rewritten printf form without the old $1==\"!!\" test" |
| M39 | docs/skills/CLOUD-RESOURCES.md | Canonical provider/Cloudflare names | TESTED | tests/cloudflare-env-names.test.ts: "every env name list and secret checklist carries every canonical spelling" |
| M40 | handoff/log/20261221T110558537Z-freebuff-freebuff-cloud-6686c1.md | New handoff entry | TESTED | tests/m257-audit-closure.test.ts: "M40-M41 handoff log entries exist with agent, device, item, did and next fields" |
| M41 | handoff/log/20261221T112201226Z-freebuff-freebuff-cloud-493c3d.md | New handoff entry | TESTED | tests/m257-audit-closure.test.ts: "M40-M41 handoff log entries exist with agent, device, item, did and next fields" |
| M42 | handoff/log/20261221T112317765Z-freebuff-freebuff-cloud-4eff84.md | New handoff entry | TESTED | tests/m261-audit-closure.test.ts: "M42 handoff log 20261221T112317765Z exists with agent, device, item and did fields" |
| M43 | handoff/log/20261221T112641434Z-freebuff-freebuff-cloud-b97709.md | New handoff entry | TESTED | tests/m261-audit-closure.test.ts: "M43 handoff log 20261221T112641434Z exists with agent, device, item and did fields" |
| M44 | handoff/log/20261221T112801436Z-freebuff-freebuff-cloud-a2e938.md | New handoff entry | TESTED | tests/m261-audit-closure.test.ts: "M44 handoff log 20261221T112801436Z exists with agent, device, item, done and verify fields" |
| M45 | scripts/controls-check.mjs | Env corpus now also scans cloud-brain/src and cloud-brain/scripts | TESTED | tests/controls-check.test.ts: "controls-check env scan accepts an env name that only cloud-brain/src reads" (runs the gate on a temp tree; removing the cloud-brain scan makes it exit 1) |
| M46 | scripts/loops-check.ts | Adds cloudflare-env-names.test.ts to SCRIPT_GATES | TESTED (gate) | npm run check:loops (without the exemption the test file breaks the dependency law) |
| M47 | scripts/status.mjs | Renders CLOUDFLARE_API_TOKEN and CLOUDFLARE_ACC_ID | TESTED (gate) | npm run check:status (rendered page would differ from docs/STATUS.md) |
| M48 | tests/cloudflare-env-names.test.ts | New drift test file | TESTED | tests/m261-audit-closure.test.ts: "M48 tests/cloudflare-env-names.test.ts keeps all six drift tests and npm test runs tests/*.test.ts" |
| M49 | tests/readiness-gates.test.ts | WEBHOOKS assertion uses RELAY_KEEPER_TOKEN | TESTED | tests/readiness-gates.test.ts: "the WEBHOOKS auth wording matches src/webhook.ts and names the right env vars" (reverting the assertion fails against the updated docs/WEBHOOKS.md) |
| M50 | tests/startup.test.ts | Fake clock advances by reconnect delay | TESTED | tests/startup.test.ts: describe "a socket that keeps dropping backs off", test "grows the delay 1 s, 2 s, 4 s instead of restarting at 1 s on every open" (without the clock advance the host-pool cooldown blocks the asserted 1/2/4 s delays) |
| M51 | tests/watch-mainnet-output.test.ts | Newest-report scan skips docs/audit/ | TESTED | tests/watch-mainnet-output.test.ts: "the watch output block is not older than the newest report of it" (without the skip, the Base block quoted in docs/audit/CODEBASE-INVENTORY-2026-12-21.md becomes the newest report) |

Main totals: 50 files, 51 rows, 51 TESTED, 0 UNTESTED.

Note: `npm run verify` now calls `npm run brain:test` after `npm test` (m253), so the cloud-brain tests in `cloud-brain/test/*.test.ts` run in the main gate. `brain:verify` still adds `brain:typecheck` and `brain:mutation` on top.

## 3. Count

| Set | Files | Rows | TESTED | UNTESTED |
| --- | --- | --- | --- | --- |
| Chat branch `09b428e..c6fd2bf` | 28 | 29 | 29 | 0 |
| Main new work `7b1ad12..92214c5` | 50 | 51 | 51 | 0 |
| Total audited | 78 | 80 | 80 | 0 |

m253 closed 10 of the 28 UNTESTED rows (B2, B3, B12, B15, B16, B17, B18, B24, M14, M45). Each new test was proven red (exit 1) with the change reverted, then green (exit 0) with the change restored.

m257 closed 10 more rows (M2, M3, M20, M24, M30, M34, M37, M38, M40, M41) with `tests/m257-audit-closure.test.ts`. Each row was proven red (exit 1) with the change reverted, then green (exit 0) with the change restored.

m261 closed the last 8 rows (B19, B20, B21, B22, M42, M43, M44, M48) with `tests/m261-audit-closure.test.ts`. Each row was proven red (exit 1) with the change reverted, then green (exit 0) with the change restored. The audit now stands at 80 TESTED and 0 UNTESTED.

Literal `09b428e..origin/main` has 320 changed files. The extra 270 files are listed in section 5; they are the reversal of 38 branch-line commits that main does not have, not new changes on main.

## 4. UNTESTED items: smallest test and where it would live

Chat branch:

- B2 CHANGELOG.md: assert CHANGELOG.md has one bullet naming the m248 F1/F2, per-chain deploy floor, placeholder and cbBTC/WETH re-read rows; live in tests/floor-fee-sources.test.ts.
- B3 OPEN-WORK.json: assert the m245b and m250 items exist with the close/claim status shown by the ledger; live in tests/phone-steps-fixes.test.ts (it already parses OPEN-WORK.json).
- B12 docs/audit/clean-clone-verify-2026-12-21.md: assert the page names commit 0a9926f, main 92214c5, 2105 pass, 0 fail and check:stats exit 1; live in tests/doc-constants.test.ts.
- B15 to B22 handoff logs (8 files): assert that each of the 8 item log entries exists under handoff/log/ with Agent, Device, Work-Item and Handoff fields; live in a new tests/handoff-log.test.ts (no handoff log test exists now).
- B24 scripts/chains-config-check.ts main() wiring: copy the tree to a temp dir, edit src/chains.ts to say "Shared 0.005 ETH deploy gas floor", run `tsx scripts/chains-config-check.ts` and assert exit 1 with the shared-floor message; live in tests/chains-config.test.ts (or tests/floor-fee-sources.test.ts).

Main:

- M2 CHANGELOG.md: assert the Cloudflare refresh bullet names ONEINCH_API and the four read-only routes; live in tests/cloudflare-env-names.test.ts.
- M3 OPEN-WORK.json: assert the Cloudflare and inventory item rows exist with their status; live in tests/phone-steps-fixes.test.ts.
- M14 cloud-brain/src/redact.ts LINK_SECRET_ENV_NAMES: call `redactText` with an env holding ARB_ONE_RPC, ARB_ONE_WSS, SOL_RPC, SOL_WSS and CLOUDFLARE_S3_API_ENDPOINT, put the bare path tokens in the text, and assert none is echoed; live in cloud-brain/test/07-watch-alerts-tick.test.ts next to the existing link-secret redaction test.
- M20 cloud-brain/test/14-providers.test.ts: assert the file exists and `npm run brain:test` includes its test names (or add brain:test to the verify chain); live in tests/doc-constants.test.ts or a new gate test.
- M24 data/codebase-inventory-2026-12-21.json: assert the file parses, names base commit 7b1ad12 and its recorded counts match the doc summary; live in tests/doc-constants.test.ts.
- M30 docs/FREEBUFF-CLI.md: add the file to the old-spelling list and assert it names CLOUDFLARE_API_TOKEN and CLOUDFLARE_ACC_ID and not CLOUDFLARE_TOKEN; live in tests/cloudflare-env-names.test.ts.
- M34 docs/RUNBOOK.md: tell what: add the file to the old-spelling list and assert it names CLOUDFLARE_API_TOKEN and not CLOUDFLARE_TOKEN; live in tests/cloudflare-env-names.test.ts.
- M37 docs/audit/CODEBASE-INVENTORY-2026-12-21.md: assert the page exists, links the JSON inventory and lists the named gaps; live in tests/doc-constants.test.ts.
- M38 docs/audit/m228-disk-cleanup-2026-12-20.md: tell what: assert the quoted command does not contain `$1=="!!"` and keeps the printf form; live in tests/doc-constants.test.ts.
- M40 to M44 handoff logs (5 files): assert each of the 5 main item log entries exists with the required handoff fields; live in a new tests/handoff-log.test.ts.
- M45 scripts/controls-check.mjs: run controls-check on a temp tree with a fake env name in cloud-brain/src and assert it exits non-zero naming it; live in a new tests/controls-check.test.ts (no test covers this gate now).
- M48 tests/cloudflare-env-names.test.ts: assert the file exists and `npm test` lists its 6 test names; live in a test-count/rule-tests gate (scripts/check-rule-tests.mjs) or tests/doc-constants.test.ts.

## 5. Literal `git diff 09b428e origin/main` file list (320 files)

The 270 files outside the 50 above are the reversal of branch-line work that main lacks. They are not new main changes.

```text
M	.agents/handoff.mjs
M	.env.example
D	.eslint/rules/no-empty-catch.js
D	.eslint/rules/no-floating-promise.js
D	.eslint/rules/no-swallowed-promise.js
D	.eslint/rules/package.json
D	.eslintrc.cjs
M	.github/workflows/deploy.yml
D	.verify/verify.mjs
M	AGENTS.md
M	CHANGELOG.md
M	OPEN-WORK.json
M	README.md
M	cloud-brain/DEPLOY.md
M	cloud-brain/README.md
M	cloud-brain/scripts/deploy-check.ts
M	cloud-brain/scripts/deploy.ts
M	cloud-brain/scripts/preflight.ts
M	cloud-brain/src/brain.ts
M	cloud-brain/src/cron.ts
M	cloud-brain/src/deploy-check.ts
M	cloud-brain/src/memory.ts
M	cloud-brain/src/preflight.ts
A	cloud-brain/src/providers.ts
M	cloud-brain/src/redact.ts
M	cloud-brain/src/types.ts
M	cloud-brain/src/watch.ts
M	cloud-brain/src/worker.ts
M	cloud-brain/test/08-deploy-check.test.ts
M	cloud-brain/test/09-deploy-script.test.ts
M	cloud-brain/test/10-preflight.test.ts
M	cloud-brain/test/11-cron.test.ts
D	cloud-brain/test/14-env-names.test.ts
A	cloud-brain/test/14-providers.test.ts
M	cloud-brain/wrangler.toml
D	config/chains/arbitrum.json
D	config/chains/base.json
D	config/chains/ethereum.json
M	contracts/AGENTS.md
M	contracts/FlashLiquidator.sol
M	contracts/test/CloseFactor.fork.t.sol
M	contracts/test/FlashLiquidator.t.sol
M	contracts/test/LenderConformance.fork.t.sol
D	contracts/test/LenderConformanceMainnet.fork.t.sol
M	contracts/test/PairQuotes.fork.t.sol
M	contracts/test/Properties.fork.t.sol
M	contracts/test/Properties.t.sol
M	contracts/test/RouteExecutor.fork.t.sol
M	contracts/test/RouteExecutorProviders.fork.t.sol
M	contracts/test/RouteExecutorProviders.t.sol
D	contracts/test/UniversalLiquidation.fork.t.sol
D	contracts/test/UniversalLiquidation.t.sol
M	controls.json
M	criticality.json
M	data/api-map.json
D	data/arbitrum-venue-fees-2026-12-21.json
D	data/base-gas-tips-2026-12-21.json
D	data/bundle-gas-mainnet-2026-12-21.json
A	data/codebase-inventory-2026-12-21.json
D	data/discovery/aave-full-mainnet-2026-12-20.json
D	data/discovery/crossing-eta-2026-12-20.json
D	data/discovery/history-indicators-2026-12-21.json
D	data/discovery/price-shock-2026-12-20.json
D	data/discovery/winning-contracts-2026-12-21-busy.json
D	data/discovery/winning-contracts-2026-12-21.json
D	data/ethereum-venue-fees-2026-12-21.json
D	data/liquidation-scout/watch-near-end-2026-12-20.json
D	data/liquidation-scout/watch-near.json
M	deploy/relay/keeper-webhook.js
M	deploy/relay/keeper-webhook.test.mjs
M	deploy/systemd/keeper.service
M	docs/ALLOW-PATHS-MAINNET.md
M	docs/BUNDLE-SEND.md
M	docs/CHANGELOG.md
A	docs/CLOUDFLARE.md
M	docs/CONTROLS.md
M	docs/CRITICALITY.md
D	docs/ENV-NAMES-2026-12-21.md
M	docs/ERRORS.md
M	docs/FREEBUFF-CLI.md
M	docs/GLOSSARY.md
M	docs/INDEX.md
M	docs/KEYS.md
M	docs/LIQUIDATION.md
M	docs/MAINNET-DEPLOY.md
M	docs/MAINNET-GO-NO-GO.md
M	docs/MAKE-A-TRADE.md
M	docs/MAP.md
M	docs/NAMES.md
M	docs/OPERATOR-ROTATION.md
M	docs/POLICY.md
M	docs/POOL-SEARCH.md
M	docs/PROFIT-OPTIONS.md
M	docs/PROVIDER-AUDIT.md
M	docs/READINESS-BLOCKERS.md
M	docs/READINESS.md
M	docs/REFERENCE.md
M	docs/RUNBOOK.md
M	docs/SECURITY.md
M	docs/STANDARDS.md
M	docs/STATUS.md
M	docs/SYSTEM-MAP.md
M	docs/TERMUX.md
M	docs/TEST-RED-PROOFS.md
D	docs/UNIVERSAL-CONTRACT.md
D	docs/UNIVERSAL-DEPLOY-PLAN.md
D	docs/WATCH-NEAR.md
M	docs/WEBHOOKS.md
A	docs/audit/CODEBASE-INVENTORY-2026-12-21.md
D	docs/audit/contract-faults-2026-12-21.md
D	docs/audit/crossing-eta-2026-12-20.md
D	docs/audit/discovery-aave-full-mainnet-2026-12-20.md
D	docs/audit/floor-and-fee-fixes-2026-12-21.md
D	docs/audit/floor-and-fee-numbers-vs-source-2026-12-21.md
D	docs/audit/history-scan-indicators-and-winning-contracts-2026-12-21.md
D	docs/audit/lender-expansion-audit-2026-12-21.md
M	docs/audit/m228-disk-cleanup-2026-12-20.md
D	docs/audit/mainnet-readiness-2026-12-21.md
D	docs/audit/price-shock-2026-12-20.md
D	docs/audit/refusal-guards-2026-12-21.md
D	docs/audit/refusal-guards-fixes-2026-12-21.md
D	docs/audit/targets-below-1-2026-12-20.md
D	docs/audit/universal-deploy-plan-vs-source-2026-12-21.md
D	docs/drpc-2026-12-20.md
M	docs/flash-lender-conformance.md
M	docs/flash-lenders-2026-12-20.md
M	docs/profit/weeth-pool-selector-2026-12-19.md
D	docs/research/01-dropstab-6-use-cases-2026-12-20.md
D	docs/research/02-world-smart-contract-guide-2026-12-20.md
D	docs/research/03-wells-fargo-smart-contracts-2026-12-20.md
D	docs/research/04-arxiv-v2e-2026-12-20.md
D	docs/research/05-georgetown-smart-contracts-2017-2026-12-20.md
D	docs/research/06-cambridge-handbook-smart-contracts-2026-12-20.md
D	docs/research/07-101blockchains-use-cases-2026-12-20.md
D	docs/research/08-wisdomtree-smart-contracts-2026-12-20.md
D	docs/research/09-quora-crypto-smart-contract-income-2026-12-20.md
D	docs/research/10-investopedia-crypto-passive-income-2026-12-20.md
D	docs/research/1inch-business-docs-2026-12-21.md
D	docs/research/1inch-claims-2026-12-21.md
D	docs/research/README-2026-12-20.md
M	docs/skills/CLOUD-RESOURCES.md
M	docs/skills/rule-tests.json
D	docs/supabase-gap-2026-12-20.md
M	foundry.toml
D	handoff/log/20261221T001037050Z-freebuff-freebuff-cloud-a2428c.md
D	handoff/log/20261221T003204516Z-freebuff-freebuff-cloud-c498b5.md
D	handoff/log/20261221T004453158Z-freebuff-freebuff-cloud-4f2d03.md
D	handoff/log/20261221T005825058Z-freebuff-freebuff-cloud-98688e.md
D	handoff/log/20261221T011242623Z-freebuff-freebuff-cloud-ba4571.md
D	handoff/log/20261221T014303254Z-freebuff-freebuff-cloud-b017fd.md
D	handoff/log/20261221T015535173Z-freebuff-freebuff-cloud-3e927e.md
D	handoff/log/20261221T021001351Z-freebuff-freebuff-cloud-d6bc18.md
D	handoff/log/20261221T030836326Z-freebuff-freebuff-cloud-814272.md
D	handoff/log/20261221T034126444Z-freebuff-freebuff-cloud-6470a8.md
D	handoff/log/20261221T034633280Z-freebuff-freebuff-cloud-90aa04.md
D	handoff/log/20261221T035111572Z-freebuff-freebuff-cloud-8f5d0a.md
D	handoff/log/20261221T053410041Z-freebuff-freebuff-cloud-2e6afa.md
D	handoff/log/20261221T053510015Z-freebuff-freebuff-cloud-ad5571.md
D	handoff/log/20261221T090151578Z-freebuff-freebuff-cloud-150522.md
D	handoff/log/20261221T091350061Z-freebuff-freebuff-cloud-52f8f0.md
D	handoff/log/20261221T101021237Z-freebuff-freebuff-cloud-34b5a8.md
D	handoff/log/20261221T101757235Z-freebuff-freebuff-cloud-772fbc.md
D	handoff/log/20261221T102332634Z-freebuff-freebuff-cloud-aa1722.md
D	handoff/log/20261221T104222023Z-freebuff-freebuff-cloud-9e7d52.md
D	handoff/log/20261221T110327099Z-freebuff-freebuff-cloud-721cb9.md
A	handoff/log/20261221T110558537Z-freebuff-freebuff-cloud-6686c1.md
D	handoff/log/20261221T111540905Z-freebuff-freebuff-cloud-a8f004.md
A	handoff/log/20261221T112201226Z-freebuff-freebuff-cloud-493c3d.md
A	handoff/log/20261221T112317765Z-freebuff-freebuff-cloud-4eff84.md
A	handoff/log/20261221T112641434Z-freebuff-freebuff-cloud-b97709.md
A	handoff/log/20261221T112801436Z-freebuff-freebuff-cloud-a2e938.md
D	handoff/log/20261221T123457086Z-freebuff-freebuff-cloud-043fd3.md
D	handoff/log/20261221T124255105Z-freebuff-freebuff-cloud-181f63.md
D	handoff/log/20261221T170744311Z-freebuff-freebuff-cloud-19d41e.md
D	handoff/log/20261221T171220886Z-freebuff-freebuff-cloud-972d44.md
D	handoff/log/20261221T173356949Z-freebuff-freebuff-cloud-b938d5.md
D	handoff/log/20261221T174241639Z-freebuff-freebuff-cloud-707222.md
D	handoff/log/20261221T180308401Z-freebuff-freebuff-cloud-4e7ff1.md
D	handoff/log/20261221T184928882Z-freebuff-freebuff-cloud-9196b9.md
D	handoff/log/20261221T190559082Z-freebuff-freebuff-cloud-4815c2.md
D	handoff/log/20261221T190608257Z-freebuff-freebuff-cloud-59de32.md
D	handoff/log/20261221T192543880Z-freebuff-freebuff-cloud-3c3c27.md
D	handoff/log/20261221T193537283Z-freebuff-freebuff-cloud-0f6726.md
D	handoff/log/20261221T195907437Z-freebuff-freebuff-cloud-26095c.md
D	handoff/log/20261221T200023617Z-freebuff-freebuff-cloud-17b005.md
D	handoff/log/20261221T201711768Z-freebuff-freebuff-cloud-1121d2.md
D	handoff/log/20261221T203032801Z-freebuff-freebuff-cloud-cf3c75.md
M	package-lock.json
M	package.json
M	scripts/allow-paths.ts
M	scripts/balance.ts
M	scripts/bidder.ts
D	scripts/chains-config-check.ts
M	scripts/check-agent-rules.mjs
M	scripts/check-rule-tests.mjs
M	scripts/controls-check.mjs
M	scripts/criticality-check.mjs
D	scripts/crossing-eta.ts
D	scripts/deploy-universal.ts
M	scripts/deploy.ts
M	scripts/device-report.mjs
M	scripts/docs-check.mjs
M	scripts/ensure-contract-artifact.mjs
M	scripts/executor.ts
M	scripts/finish-mainnet.ts
M	scripts/fork-mainnet.ts
M	scripts/gate-100.mjs
D	scripts/history-indicators.mjs
D	scripts/import-secrets.mjs
M	scripts/keeper-command.ts
M	scripts/keys-check.ts
M	scripts/layout-check.mjs
M	scripts/liquidation-check.mjs
M	scripts/loops-check.ts
M	scripts/mainnet-status.mjs
D	scripts/oneinch.ts
M	scripts/preflight.ts
D	scripts/price-shock.ts
M	scripts/queue-floor-check.mjs
M	scripts/reconcile.ts
M	scripts/rehearse-first-send.ts
M	scripts/repair.ts
M	scripts/rescue-tokens.ts
M	scripts/set-min-profit-bps.ts
M	scripts/set-operator.ts
M	scripts/spec-check.ts
M	scripts/status.mjs
M	scripts/status.ts
M	scripts/strict-check.mjs
M	scripts/sweep.ts
M	scripts/terminal-pickup.mjs
M	scripts/verify-contract.ts
D	scripts/watch-near-alerts.ts
D	scripts/watch-near.mjs
D	scripts/winning-contracts-scan.mjs
M	spec/keeper.spec.json
M	src/abi.ts
M	src/allow-paths.ts
D	src/brain-heartbeat.ts
M	src/bundle-preflight.ts
M	src/bundle.ts
M	src/chain.ts
M	src/chains.ts
M	src/config.ts
D	src/crossing-eta.ts
M	src/execute.ts
M	src/executor.ts
M	src/first-send-rehearsal.ts
M	src/flash.ts
M	src/gas-bid.ts
M	src/gate-100-core.mjs
M	src/health-exact.ts
M	src/index.ts
M	src/integrity.ts
M	src/keeper.ts
M	src/loop.ts
M	src/market.ts
D	src/oneinch.ts
M	src/phone-command.ts
M	src/phone-finish.ts
M	src/policy.ts
M	src/prepared.ts
D	src/price-shock.ts
M	src/readiness.ts
M	src/route-encode.ts
M	src/route-plan.ts
M	src/signer.ts
M	src/spec.ts
M	src/supabase.ts
M	src/sweep.ts
D	src/watch-near-alerts.ts
D	src/watch-near-core.d.mts
D	src/watch-near-core.mjs
M	src/webhook.ts
M	strictness.json
M	tests-audit/FlashLiquidator.audit.t.sol
M	tests/allow-paths.test.ts
D	tests/brain-heartbeat.test.ts
M	tests/bundle.test.ts
D	tests/chains-config.test.ts
A	tests/cloudflare-env-names.test.ts
M	tests/contract-artifact.test.ts
D	tests/core-refusal-guards.test.ts
D	tests/crossing-eta.test.ts
M	tests/debt.test.ts
D	tests/deploy-universal.test.ts
D	tests/env-names.test.ts
M	tests/execute.test.ts
M	tests/executor.test.ts
M	tests/first-send-rehearsal.test.ts
D	tests/floor-fee-sources.test.ts
M	tests/fork-mainnet.test.ts
D	tests/history-indicators-module.d.ts
D	tests/history-indicators.test.ts
D	tests/import-secrets.test.ts
M	tests/keeper-command.test.ts
M	tests/keeper-send-ledger.test.ts
M	tests/market.test.ts
M	tests/min-profit-bps.test.ts
D	tests/oneinch.test.ts
M	tests/operator-rotation.test.ts
M	tests/owner-key.test.ts
M	tests/owner-rescue.test.ts
M	tests/prepared.test.ts
D	tests/price-shock.test.ts
M	tests/profit-floor.test.ts
M	tests/readiness-checks.test.ts
M	tests/readiness-gates.test.ts
M	tests/route-encode.test.ts
M	tests/route-plan.test.ts
M	tests/spec-check.test.ts
M	tests/startup.test.ts
D	tests/supabase-gap.test.ts
M	tests/sweep.test.ts
M	tests/terminal-pickup.test.ts
D	tests/verify-gate.test.ts
M	tests/watch-mainnet-output.test.ts
D	tests/watch-near-alerts.test.ts
D	tests/watch-near.test.ts
M	tsconfig.json
```
