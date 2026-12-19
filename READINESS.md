# Readiness to 100% — aave-keeper-base

Generated 2026-12-19T04:31:26Z by Claude (claude-cloud) on commit 7eabc2312df73af3c5d3b060d829baeb29e80524.
Every result below carries the time it was checked.

This page is the list of every task between today and 100 out of 100: mainnet ready, production ready, enterprise
grade, hardened. It does not replace `docs/READINESS.md` (the nine-row definition of done and the last chain reads) or
`FINAL.md` on `claude/final-kit-1.1.0` (the target). It scores the repository against both and lists what is left.

How it was checked: every command ran on claude-cloud, Node v22.24.0, in a scratch worktree of the commit above, inside
a network namespace with no outside network (`unshare -n`), so nothing could reach an RPC, the relay, Supabase or any
paid service. No key or `.env` value was read, nothing was signed, sent, deployed or written to a database. Chain
state quoted below is the last read recorded in `docs/READINESS.md` (2026-12-17); it was not re-read tonight.

Which chain: the README (`README.md`, "What is this?") says the active path is **Ethereum mainnet, chain 1**, with the
contract `0xeD36Fb8eb38804bf3E9685aeEc9190E36BDeC0Fa`; Base (chain 8453) is the older path whose V4 contract is
superseded. The repository name and some documents still say Base (task R-DOC-4).

## Score now: 47 / 100

| Area | Score | Evidence (checked) |
| --- | --- | --- |
| Security and keys | 11 / 20 | Owner-only admin and the operator/owner split hold in `contracts/FlashLiquidator.sol` (read 04:28Z); `check:security` and `check:secrets` exit 0 (04:29:58Z). Against: single-EOA owner, no independent audit, no fuzzing, the signer key resolves to the old operator (`docs/READINESS.md`, 2026-12-17), the repository is **public** with private vulnerability reporting **off** and the alert topic name in code (04:31:23Z). |
| Correctness and tests | 10 / 20 | Typecheck and lint exit 0 (04:29:22Z, 04:29:40Z); all four planted money-path bugs go red in their own test files (04:29:00Z–04:29:01Z). Against: the unit suite is red (2, 17, 17 cancelled in three runs, 04:27:32Z–04:27:43Z), one relay mutant survives, the Foundry suites run nowhere, 119 of 696 public functions say nothing (04:24:58Z), coverage unmeasured. |
| Mainnet / contracts | 5 / 15 | Contract deployed, unpaused, roles split (`docs/READINESS.md`, read 2026-12-17). Against: readiness `FAIL 35/40`, keeper DOWN, operator short 0.118 ETH of the worst-case send, on-chain `minProfitBps` 10 vs target 1, funding verdict NO-GO (`docs/MAINNET-GO-NO-GO.md`), no proven live liquidation, two contract comments differ from the code (Function check). |
| Operations and reliability | 7 / 15 | systemd units, Termux supervisor, single-instance lock, fatal handler with halt file, runbooks, rollback and incident pages exist (listed 04:30Z). Against: keeper DOWN, one machine (phone), no backup/restore procedure for `state/` and the audit chain, crash and 7-day rows unproven. |
| Release and CI | 3 / 10 | CI workflow exists (`.github/workflows/verify.yml`). Against: every CI run fails to start, "account is locked due to a billing issue" (runs of 04:22Z, read 04:28Z); `release-check 0.0.0 --no-gates` fails 7 rows (04:24:59Z); no tag; final pass not passing. |
| Observability | 6 / 10 | Alerts (ntfy, Discord, webhook), heartbeat, dashboard, telemetry and a hash-chained audit log exist (`src/alerts.ts`, `src/heartbeat.ts`, `src/policy.ts:616`). Against: keeper webhook pair not set (2026-12-17), alert row 7 unproven, no off-host dead-man alert proven. |
| Docs and compliance | 5 / 10 | 70 documents, `check:docs` and `check:layout` exit 0 (04:29:59Z); `SECURITY.md`, `CONTRIBUTING.md`, `RELEASING.md` present. Against: no `LICENSE`, no terms, 122 doc references point at nothing (04:25:16Z), chain naming inconsistent. |

## Function check

Kit counts (`final-pass x --agent claude --dry --only … --list`, offline):

- functions (04:24:58Z, re-run offline 04:27:23Z): 696 public functions; **119 say nothing**, **9 no test calls**,
  **40 functions the docs name do not exist** — of those 40, at least 33 are kit false positives (Solidity `error`
  declarations such as the `NotOwner` error declared at `contracts/FlashLiquidator.sol:94-127`; the SQL function `public.tg_notify_fee` defined
  at `db/public-fee-ledger.sql:51`; external ABI methods `getChainId`, `implementation`, `baseToken`) — R-COR-5.
- files (04:25:16Z): 11 files state no purpose, 45 files named by no test, **122** doc references point at nothing
  (the ledger item says 131; 9 were fixed since).
- tools (04:25:06Z, re-run offline 04:26:18Z): 8 of 8 tools pass when healthy and break when their input is broken.
- `audit --all` (04:24:58Z): ALL CHECKS PASS (560 files, no conflicts, no syntax errors, no silent errors).
- tests: not run tonight by the kit (`--only tests` is slow). PR #4's body (final pass of 2026-12-19, about 02:43Z,
  offline): unit suite red before planting (17 cancelled on Node 22.24.0); relay suite catches 2 of 3 mutants (67%,
  needs 80%), planted bug caught, canary red.

Critical path, read by hand:

| Function | File:line | What it says | What it does | Verdict | Checked |
| --- | --- | --- | --- | --- | --- |
| `liquidate` | contracts/FlashLiquidator.sol:233 | Entry point; requests the flash loan | Owner or operator only, refuses when paused or past the deadline, binds `keccak256(abi.encode(p))` into `pending`, calls the Balancer Vault, clears `pending` | matches; Foundry tests exist (`contracts/test/FlashLiquidator.t.sol`) but run nowhere (forge not installed, CI locked) | 04:28Z |
| `receiveFlashLoan` | contracts/FlashLiquidator.sol:311 | Vault callback; three guards: Vault, one-shot hash, pause | Exactly those three, then checks one amount equal to `debtToCover`; the token array is not compared (the hash binds `debtAsset`) | matches | 04:28Z |
| `_settle` | contracts/FlashLiquidator.sol:360 | Repays the loan, then pays the owner | Swap min-out = owed + floor − unspent; reverts `RepayShortfall` / `NotProfitable`; repays the Vault, sends the rest to the immutable `owner` | matches | 04:28Z |
| `minProfitBps` / `setMinProfitBps` | contracts/FlashLiquidator.sol:177, 275 | "basis points of the debt the Pool actually covered" | `_profitFloor` takes bps of the **debt actually covered**, in debt-asset units; the `oracle` immutable is never read and `BadPrice`/`BadDecimals` are never thrown | **matches** since 2026-12-19T04:50:48Z (R-COR-9 fixed the comments; `tests/min-profit-bps.test.ts` pins comment and formula); the unused `oracle` and never-thrown errors wait on Chenzo's decision | 04:50:Z |
| `rescueToken` | contracts/FlashLiquidator.sol:300 | Owner-only return of stranded tokens | Owner-only, refuses the zero address, transfers, emits `Rescued` | matches | 04:28Z |
| `checkCaps` | src/caps.ts:70 | The one cap decision, pure | Refuses NaN/negative, per-trade caps (overridable), daily repay and gas caps (never overridable) | matches; plant "daily cap ignores this spend" → `tests/caps.test.ts` 3 fail | 04:29:00Z |
| `profitFloorVerdict` | src/profit-floor.ts:65 | Refuses net under gas + margin | `net + 1e-9 < gas + minProfitOverGasUsd` → refuse | matches; plant "floor forgets gas" → `tests/profit-floor.test.ts` 4 fail | 04:29:01Z |
| `maxLiquidatableDebt` | src/liquidation-math.ts:52 | Aave's real close-factor cap | Whole reserve debt when small or HF ≤ 0.95, else 50% of total debt as a share of this reserve | matches; plant "HF test flipped" → `tests/liquidation-math.test.ts` 4 fail | 04:29:01Z |
| `sendAndCharge` | src/execute.ts:45 | (its comment sits above `interface ActResult`, line 27) charge only if a hash came back | Returns undefined without charging when `send()` returns undefined | matches; the kit counts it as "says nothing" because the comment is misplaced — R-COR-3 | 04:28Z |
| `handleFatal` | src/fatal.ts:63 | Audit line, then alert, then halt and exit 1 | As said; the alert wait uses an `unref`'d timer (line 45), which is what the cancelled tests trip on | matches | 04:28Z |
| `tokenOk` + `keeperWebhook` | deploy/relay/keeper-webhook.js:103, 186 | Bearer token check; the route | 405 non-POST, 503 no `RELAY_TOKEN`, 401 bad token, then body, KV, rate limit | matches; plant "accepts a bad token" → 3 fail; the `env && env.RELAY` → `env \|\| env.RELAY` mutant at line 206 survives and is **equivalent** (line 192 already returned 503 for a missing env) — R-COR-1 | 04:29:01Z |
| `killSwitchEngaged` | src/policy.ts:658 | Kill switch | `existsSync(file)` | matches; named in 3 test files | 04:28Z |
| `verifyPayout` | src/payout.ts:133 | Checks the receipt's `Liquidated` event | Event present, covered > 0, covered ≤ requested, then further checks | matches; named in 2 test files | 04:28Z |

## Every task to 100%

Owners: Chenzo only for keys, money, deploys, accounts, legal, licence and billing. Existing ledger items are referenced
by id, not repeated as new items.

### Security and keys (20)

- [ ] **R-SEC-1** Move the contract owner from a single EOA to a multisig or HSM-backed owner before it receives real profit · why: one stolen owner key takes every profit and every admin switch · verify: owner address has code (a Safe) and `docs/KEYS.md` names the signers · owner: Chenzo · checked 2026-12-19T04:28Z: `owner` is an immutable single address (`contracts/FlashLiquidator.sol:168`); owner is changeable only by redeploy, so this is a redeploy decision
- [ ] **R-SEC-2** Commission an independent security audit of `FlashLiquidator` and `RouteExecutor` (`contracts/FlashLiquidator.sol`, 1,434 lines, two contracts) · why: no third party has read the code that holds the money path · verify: report under `docs/`, every finding closed or accepted in writing · owner: Chenzo · checked 2026-12-19T04:28Z: `docs/STANDARDS.md` lists it open
- [ ] **R-SEC-3** Add invariant fuzzing (Echidna or Medusa: repayment, min-out, roles) and a symbolic check of the payout arithmetic (Halmos) to the gate · why: unit tests only cover the cases someone thought of · verify: the property suite runs in `npm run verify` and exits 0 · owner: Claude · checked 2026-12-19T04:28Z: `contracts/test/Properties.t.sol` exists; no fuzzer configured
- [ ] **R-SEC-4** Point the keeper's signer at the on-chain operator `0x7e0E…350f` (or `setOperator` to the key the phone holds) · why: readiness fails "signer key" and "signer is the contract operator" · verify: `npm run ready` shows both rows PASS · owner: Chenzo · checked 2026-12-19T04:31Z: last read (2026-12-17) says the signer resolves to the old operator `0xB2B3…13A0`
- [x] **R-SEC-5** Read the ntfy server, topic and an access token from the environment instead of `src/finish-plan.mjs:13-14`, and fail closed when unset · why: the repository is public, so anyone can read the alert topic name and read or forge the keeper's alerts · verify: `grep -rn "chenzo-keeper-" src scripts docs` prints nothing and a test proves a missing topic refuses to start live mode · owner: Claude · checked 2026-12-19T04:57:51Z: `node --import tsx --test tests/alert-topic-env.test.ts` → 5 of 5 fail on main (04:52:26Z), 5 of 5 pass after; `mainnetAlertEnv` reads `ALERT_NTFY_URL`, `ALERT_NTFY_TOPIC`, `ALERT_NTFY_TOKEN` (Bearer) with no default, a half-set channel throws naming the missing name, no channel fails `alert configuration` and live mode; direct-call probe agrees (0 channels / refused / 1 channel). The grep still finds two copies kept byte-identical with outside sources (`docs/skills/CLOUD-RESOURCES.md`, `docs/standards/DEFINITIONS.md`); they move to R-SEC-6 with `db/public-notify-push.sql` (the live Supabase function) and its test fixture
- [ ] **R-SEC-6** Create a protected ntfy topic (or self-hosted server) with an access token and set the names R-SEC-5 reads (`ALERT_NTFY_URL`, `ALERT_NTFY_TOPIC`, `ALERT_NTFY_TOKEN`) on each host, the relay secret `NTFY_TOPIC`, and the Supabase `public-notify-push` function; then replace the old topic in the shared copies (`docs/skills/CLOUD-RESOURCES.md` in honeycomb, honeycomb-mcp-server, chronos-console and here; the root `DEFINITIONS.md` standard) and in `db/public-notify-push.sql` with the setting's name · why: the code change alone does not move the alerts, and the old topic stays readable in git history, so it must be retired, not only removed · verify: `keeper status` passes "alert configuration" with the new topic · owner: Chenzo (topic, token, hosts, relay, Supabase deploy), agents (the copies after he says the topic changed) · checked 2026-12-19T04:57:51Z: not done; merge R-SEC-5 only after the names are set on each phone, or `keeper status` shows alert configuration FAIL and `keeper live` refuses
- [ ] **R-SEC-7** Make `release-check`'s secret scan stop flagging `tests/hub-ingest-fake.test.ts:369` (a test that asserts a generated file starts with a PEM header; no key is committed) by building that header string from parts · why: a false positive blocks every release and trains people to ignore the scan · verify: `node .agents/handoff.mjs release-check 0.0.0 --no-gates` shows `✓ no secrets tracked` · owner: Freebuff · checked 2026-12-19T04:24:59Z: row fails
- [ ] **R-SEC-8** Pin the 7 caret-range dependencies `check:security` warns about, or record why the lockfile pin is enough, and add Dependabot or Renovate · why: manual updates miss advisories · verify: `npm run check:security` prints 0 WARN and `ls .github` shows a Dependabot (or Renovate) config · owner: Claude · checked 2026-12-19T04:30:29Z: 7 warnings, no update bot
- [ ] **R-SEC-9** Run the `dependency-audit` gate (`npm audit --audit-level=high`) on a workspace with registry access and record the result · why: not run tonight (offline by rule) · verify: exit 0, result in the handoff note · owner: Freebuff · checked 2026-12-19T04:31Z: not run
- [ ] **R-SEC-10** Turn on GitHub private vulnerability reporting (or publish another private contact) · why: `SECURITY.md` sends reporters to a channel that is off · verify: `gh api repos/vinnieboy707/aave-keeper-base/private-vulnerability-reporting` returns `{"enabled":true}` · owner: Chenzo · checked 2026-12-19T04:31:23Z: `{"enabled":false}`

### Correctness and tests (20)

- [ ] **R-COR-0** Make the unit suite green on Node 22.24.0 — ledger items `unit-suite-cancelled-tests-under-node-22-24-unre` and `final-pass-unit-suite-is-red-before-anything-is-` · why: a red baseline means no canary, plant or mutant result can be trusted · verify: `npm test` prints `fail 0` and `cancelled 0` three runs in a row · owner: Freebuff · checked 2026-12-19T04:27:43Z: still true — the four named files alone gave 2, 17 and 17 cancelled in three offline runs (fail 0)
- [x] **R-COR-1** Replace `env && env.RELAY ? env.RELAY : null` at `deploy/relay/keeper-webhook.js:206` with `env.RELAY` (env is proven present by the 503 "RELAY_TOKEN is not set" answer above it), so the KV binding is decided in one check, and pin that check with tests · why: the 80% kill gate cannot pass while an unkillable mutant is sampled · verify: `final-pass x --agent claude --dry --only tests` relay row ✓ · owner: Claude (claimed from Freebuff's list 2026-12-19, item was unheld) · checked 2026-12-19T04:50:14Z: `npm run -s test:relay` → 21 pass 0 fail; kit relay sample (same seed and pick as `.agents/handoff.mjs`) 1/3 killed on main → 3/3 after; the line-206 mutant survived on main with the new tests (equivalent) and its site is gone; all 65 automatic mutants: 51 killed, the 14 left (response `ok` flags, `same()` edge cases, `topicOf`/catch `&&` guards) are a follow-up · the full `--only tests` run was not made here (its unit row waits on R-COR-0)
- [ ] **R-COR-2** Run the Foundry suites (`forge test`, `FOUNDRY_TEST=tests-audit forge test`, the fork tests with an RPC Chenzo names) and record the counts in `FINAL.md` — after `gate-verify-npm-run-verify-exits-1-on-this-works` installs Foundry · why: the only tests of the deployed contract run nowhere · verify: both commands exit 0, counts recorded · owner: Claude · checked 2026-12-19T04:28Z: 11 files in `contracts/test`, 1 in `tests-audit`; forge not installed; CI locked
- [ ] **R-COR-3** Give the 119 undocumented public functions a one-line comment (and move `sendAndCharge`'s comment from above `interface ActResult`, `src/execute.ts:27`, to the function) · why: a function that says nothing cannot be checked against what it does · verify: `final-pass x --agent claude --dry --only functions --list` shows 0 "function says nothing" · owner: Freebuff · checked 2026-12-19T04:24:58Z: 119
- [ ] **R-COR-4** Call the 9 untested public functions from a test (6 in `scripts/mainnet-status.mjs`, `tokenOk` and `pushPhone` directly, the fixture) or list them in `finalPass.untested` with a reason · why: untested public code · verify: functions pass shows 0 "no test calls" · owner: Freebuff · checked 2026-12-19T04:24:58Z: 9
- [ ] **R-COR-5** Fix the kit's "function the docs name does not exist" check: recognise Solidity `error`/`event` declarations, SQL `create function`, and an allowlist for external ABI names · why: 33+ of 40 reports are false, which hides real ones · verify: functions pass lists only real missing names · owner: Claude · checked 2026-12-19T04:24:58Z: the `NotOwner` error is reported missing though declared at `contracts/FlashLiquidator.sol:95`
- [ ] **R-COR-6** Measure coverage (`node --test --experimental-test-coverage` or c8) and add a floor to `npm run verify` · why: coverage is unmeasured (`docs/STANDARDS.md`) · verify: verify fails when coverage drops below the recorded floor · owner: Claude · checked 2026-12-19T04:30Z: no coverage tool in `package.json`
- [ ] **R-COR-7** Bring `npx tsc -p tsconfig.final.json` (final branch) to 0 errors · why: the strictest build is part of the definition of finished · verify: exit 0 on `claude/final-kit-1.1.0` · owner: Freebuff · checked 2026-12-19T04:31Z: 925 errors as recorded in `FINAL.md` (2026-12-18), not re-run tonight
- [ ] **R-COR-8** Decide whether `exactOptionalPropertyTypes` and `noPropertyAccessFromIndexSignature` belong in the final target (declined on main in `docs/STRICT.md`; 920 of the 925 errors) · why: R-COR-7 cannot finish without the decision · verify: decision written in `FINAL.md` · owner: Chenzo · checked 2026-12-19T04:31Z: open
- [ ] **R-COR-9** Fix the two `minProfitBps` NatSpec comments (`contracts/FlashLiquidator.sol:174-175, 270-271`) to say "basis points of the debt covered", and decide whether the unused `oracle` immutable and the never-thrown `BadPrice`/`BadDecimals` stay for the next deployment · why: the owner sets the floor from that comment; the comment describes a different floor · verify: comments match `_profitFloor` (line 392); a Foundry test pins floor = covered × bps / 10,000 · owner: Claude (comments), Chenzo (the decision) · checked 2026-12-19T04:50:48Z: comments fixed (both NatSpec lines plus the header's flow step 3 and safety note, which said the same oracle-priced floor); `node --import tsx --test --test-name-pattern="minProfitBps comments" tests/min-profit-bps.test.ts` → 3 of 5 fail on main, 5 of 5 pass after; solc 0.8.26 compile of main vs this source: ABI and runtime code without metadata identical for FlashLiquidator (7625 bytes) and RouteExecutor (23389 bytes), only the metadata hash differs; the Foundry suite already pins `(DEBT_TO_COVER * MIN_PROFIT_BPS) / 10_000` but forge is not installed here, so it was not run · **waits on Chenzo**: keep or drop `oracle`, `BadPrice`, `BadDecimals` at the next deployment
- [ ] **R-COR-10** After R-COR-0, run the full unit final pass (canaries for 149 files, 3 plants, mutants) and close what it finds · why: green alone does not prove each test can fail · verify: `final-pass x --agent claude --dry --only tests` unit row ✓ · owner: Claude · checked 2026-12-19T04:29:01Z: the 3 unit plants go red by hand; the kit run waits on R-COR-0
- [ ] **R-COR-11** Close the file proofs — ledger items `final-pass-11-code-files-do-not-state-their-purp` and `final-pass-45-code-files-are-named-by-no-test` · verify: `--only files` shows 0 and 0 · owner: Freebuff · checked 2026-12-19T04:25:16Z: 11 and 45

### Mainnet / contracts (15)

- [ ] **R-MAIN-1** Fund the operator `0x7e0E…350f` to at least the 0.125 ETH worst-case send · why: readiness fails "keeper funded" · verify: `npm run ready` row PASS · owner: Chenzo · checked 2026-12-19T04:31Z: last read 0.00688 ETH, short 0.118 ETH (2026-12-17)
- [ ] **R-MAIN-2** Configure roles and authorise the keeper so readiness reads 40/40 · why: live mode is blocked at `FAIL 35/40` · verify: `npm run ready` prints `READINESS: PASS 40/40` · owner: Chenzo · checked 2026-12-19T04:31Z: FAIL 35/40 (2026-12-17)
- [ ] **R-MAIN-3** Send `setMinProfitBps(1)` from the cold owner · why: on-chain floor is 10 bps against the target of 1 (`AGENTS.md`) · verify: `minProfitBps()` reads 1 in `npm run status:mainnet` · owner: Chenzo · checked 2026-12-19T04:31Z: 10 (2026-12-17)
- [ ] **R-MAIN-4** Publish the verified source for `0xeD36…0Fa` (`npm run verify:contract`, needs an explorer API key) · why: definition-of-done row 4 · verify: the explorer shows "verified" and the artifact hash matches · owner: Chenzo · checked 2026-12-19T04:31Z: `docs/STANDARDS.md` says Partial
- [ ] **R-MAIN-5** Re-read the contract state (code hash, owner, operator, paused, `minProfitBps`, balances) on a workspace allowed to use an RPC and refresh `docs/READINESS.md` · why: tonight's numbers are two days old by rule (no RPC here) · verify: `npm run status:mainnet` output committed with its time · owner: Freebuff · checked 2026-12-19T04:31Z: last read 2026-12-17
- [ ] **R-MAIN-6** Write the finality policy for chain 1 (confirmations before a payout counts as settled) and enforce it in the keeper · why: `docs/STANDARDS.md` still describes Base L2 finality; a reorg after a recorded payout is unmodelled · verify: a test proves the payout is recorded only after N confirmations · owner: Claude · checked 2026-12-19T04:31Z: open
- [ ] **R-MAIN-7** Tag the deployed commit and record it beside the address · why: no release tag or deployed commit hash · verify: `git tag` lists it and `docs/READINESS.md` rows 3–4 name it · owner: Claude · checked 2026-12-19T04:30Z: no tags
- [ ] **R-MAIN-8** Turn the funding verdict to GO (`docs/MAINNET-GO-NO-GO.md`, dated 2026-12-10, NO-GO) with today's opportunity data · why: definition of finished requires GO · verify: the page reads GO with a dated measurement · owner: Chenzo · checked 2026-12-19T04:31Z: NO-GO
- [ ] **R-MAIN-9** Prove one live liquidation end to end (`Liquidated` event, audit `sent`/`executed`, `payoutVerified`, a `records:export` row) · why: definition-of-done row 6 · verify: the transaction hash and export row in `docs/READINESS.md` · owner: Chenzo · checked 2026-12-19T04:31Z: none yet

### Operations and reliability (15)

- [ ] **R-OPS-1** Start the keeper under its supervisor once R-MAIN-1/2 pass · why: keeper DOWN · verify: `keeper status` shows the process and a fresh heartbeat · owner: Chenzo · checked 2026-12-19T04:31Z: DOWN (2026-12-17)
- [ ] **R-OPS-2** Write and drill a backup and restore of `state/` (policy state, audit hash chain, halt file) and the Supabase mirror · why: no backup or restore procedure found (`grep -ril backup docs` hits only NAMES, RUNBOOK, CRITICALITY in passing) · verify: restore into a scratch directory, then `npm run audit:verify` passes on the copy · owner: Claude · checked 2026-12-19T04:30Z: none
- [ ] **R-OPS-3** Provide a standby host so the keeper does not depend on one phone (the "nothing depends on one machine" property) · why: one device · verify: a failover drill in `docs/RUNBOOK-OPS.md` with times · owner: Chenzo · checked 2026-12-19T04:31Z: phone only
- [ ] **R-OPS-4** Prove the crash row in dry-run: a forced fatal writes the audit line, the halt file and an alert · why: definition-of-done row 8 · verify: the three artifacts and the alert time recorded · owner: Claude · checked 2026-12-19T04:28Z: `handleFatal` does this in code and tests; not proven on a host
- [ ] **R-OPS-5** Run seven consecutive days with no unrecorded failure (`npm run audit:verify` daily, `records:export` weekly) · why: definition-of-done row 9 · verify: seven dated audit-verify results · owner: Chenzo · checked 2026-12-19T04:31Z: not started

### Release and CI (10)

- [ ] **R-REL-1** Clear the GitHub Actions billing lock · why: every CI run fails before it starts, so nothing is checked on push · verify: the next `verify` run on PR #4 reaches its steps · owner: Chenzo · checked 2026-12-19T04:28:05Z: "The job was not started because your account is locked due to a billing issue"
- [ ] **R-REL-2** Make `npm run verify` exit 0 — ledger item `gate-verify-npm-run-verify-exits-1-on-this-works` (needs R-COR-0 and Foundry) · verify: exit 0 · owner: Freebuff · checked 2026-12-19T04:31Z: open
- [ ] **R-REL-3** Make every `release-check` row pass for the first version: changelog section, version file, handed-off commits (`75ee8eca`, `64e8124d` predate the hooks: set `protocolStart` after them or record why), the final-pass record · why: 7 rows fail · verify: `node .agents/handoff.mjs release-check <version>` prints ALL CHECKS PASS · owner: Claude · checked 2026-12-19T04:24:59Z: 7 fail
- [ ] **R-REL-4** Add `DRY_RUN` to the claude-cloud workspace env names (baseline drift) · why: `start` reports drift on every session · verify: `node .agents/handoff.mjs start` prints no drift line · owner: Claude · checked 2026-12-19T04:24:47Z: drift
- [ ] **R-REL-5** Merge PR #4 (kit 1.2.0) into main · why: the final pass and these checks live only on the branch · verify: `git log origin/main` contains `7eabc23` · owner: Chenzo · checked 2026-12-19T04:28Z: open, mergeable_state unstable (CI locked)

### Observability (10)

- [ ] **R-OBS-1** Set the keeper webhook pair on each host · why: `keeper status` warns it is missing · verify: no warning line · owner: Chenzo · checked 2026-12-19T04:31Z: not set (2026-12-17)
- [ ] **R-OBS-2** Prove the alert channel for start, send, failure and halt · why: definition-of-done row 7 · verify: four received alerts with times · owner: Chenzo · checked 2026-12-19T04:31Z: unproven
- [ ] **R-OBS-3** Add and prove an off-host dead-man alert (the relay or a scheduled check alerts when the heartbeat stops) · why: a dead phone cannot report its own death · verify: stop a dry-run keeper; an alert arrives within the stated window · owner: Claude · checked 2026-12-19T04:30Z: heartbeat exists on-host; off-host watcher not proven

### Docs and compliance (10)

- [ ] **R-DOC-1** Choose and add a `LICENSE` · why: release-check row, and the repository is public · verify: release-check `✓ file LICENSE` · owner: Chenzo · checked 2026-12-19T04:24:59Z: missing
- [ ] **R-DOC-2** Decide on terms of use and a risk disclaimer if the keeper is sold, licensed or shown to investors · why: packaging for acquirers needs them · verify: the file exists and README links it · owner: Chenzo · checked 2026-12-19T04:31Z: none
- [ ] **R-DOC-3** Fix or reword the dead doc references — ledger item `final-pass-131-doc-references-point-at-nothing` · verify: `--only files` shows 0 · owner: Freebuff · checked 2026-12-19T04:25:16Z: 122 left
- [ ] **R-DOC-4** Make the chain consistent everywhere: README says chain 1 active, Base superseded; `docs/STANDARDS.md` (Base default, Base finality), `docs/MAINNET-GO-NO-GO.md` (Base measurements) and the repository name say Base · why: a reader cannot tell which chain is live · verify: `grep -rn "Base, default" docs` prints nothing and each page names chain 1 as active · owner: Freebuff · checked 2026-12-19T04:31Z: inconsistent

## Already true

- 2026-12-19T04:24:58Z `node .agents/handoff.mjs audit --all`: ALL CHECKS PASS (560 files).
- 2026-12-19T04:25:06Z all 8 kit tools break as they should; re-run with no network at 04:26:18Z, same result, no outside connection attempted (traced).
- 2026-12-19T04:29:22Z `npm run typecheck` exit 0; 04:29:40Z `npm run lint` exit 0 (strict OK: 207 files + 148 test files, 0 silent catches).
- 2026-12-19T04:29:58Z `check:security` exit 0 (7 warnings, R-SEC-8) and `check:secrets` exit 0 (`.env` ignored and untracked).
- 2026-12-19T04:29:59Z `check:workflows`, `check:layout`, `check:docs` exit 0 (workflows checked with built-in rules; actionlint is not installed here).
- 2026-12-19T04:28:59Z–04:29:01Z healthy suites: caps 14/14, profit-floor 6/6, liquidation-math 10/10, relay 15/15; each planted money-path bug turns its own file red.
- 2026-12-19T04:28Z contract roles read from source: owner immutable and the only admin; operator may only call `liquidate`; profit goes only to `owner`; swap paths and targets are owner-allowlisted; callback is Vault-only and one-shot.

---
Note on network: during the first kit run (04:24:57Z–04:25:16Z) the sandbox proxy refused connections to four public
Base RPC hosts. The same kit runs repeated inside a no-network namespace under `strace` made no outside connection, so
those attempts came from another process on the shared machine, not from these checks.
