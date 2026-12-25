# m353 complete audit: completion check that can fail and whole-codebase completeness

[← docs map](../INDEX.md)

Read time: 2026-12-25 07:26:15 PST (2026-12-25 15:26:15 UTC), America/Los_Angeles.
Branch: `freebuff/e28858df085837b27b42784e`. No deploy was run, no transaction
was sent, no key value was printed and `minProfitBps` was not changed.

The standard for this audit is Chenzo's rule, quoted exactly:

> A thing is complete only when it is as complete as it can get. Nothing is left
> that can be done to finish it. If anything can still be completed, it is not
> complete. Before you write complete, done or finished, list every remaining
> item and show for each one that it needs only Chenzo's key, money, signature,
> decision or a live fact outside reach. Do every item that does not need those
> first.

## 1. The check, its rule text and how it is proven able to fail

The rule is in the root [AGENTS.md](../../AGENTS.md) and the handoff kit block
[.agents/AGENTS-BLOCK.md](../../.agents/AGENTS-BLOCK.md) word for word.
`scripts/complete-check.ts` (`npm run check:complete`) enforces it where the repo
records task status:

| Source of a done claim | What the check refuses |
| --- | --- |
| `AGENTS.md` and `.agents/AGENTS-BLOCK.md` | The exact rule text is missing or changed |
| `OPEN-WORK.json` done rows | `next` or a `remaining` entry is not none-like and carries no Chenzo or live-fact gate |
| `handoff/log/*.md` done entries written from `2026-12-25T13:00:00Z` | `next` is not none-like and carries no gate; older entries are immutable legacy history, counted not edited |
| `docs/CHANGELOG.md` sections claiming complete/done/finished | A `Remaining`/`Still open`/`Next` item carries no gate |
| Completion reports under `docs/audit/` (file or title names complete/completeness/completion/done/finished) | An open row or bullet carries no gate; a `Needs` cell must be `chenzo-key`, `chenzo-money`, `chenzo-signature`, `chenzo-decision`, `live-fact` or `none` only with no open item |

The gate matcher runs eight canaries on every run. If a weakened matcher accepts
doable work or misses a gated item, the check fails with `complete-check
weakened: ...` and exits 1. The focused tests are in
`tests/complete-check.test.ts` (9 tests, 253 files total).

Red then green proof (row 322 of [docs/TEST-RED-PROOFS.md](../TEST-RED-PROOFS.md)):

| Step | Result | PT time |
| --- | --- | --- |
| Scratch fixture with a fake done row whose next item is `Fix the docs and add a test` | `tsx scripts/complete-check.ts --root <scratch>` exits 1, prints `complete FAILED: 1 problem(s)` and names the row and item | test run 2026-12-25 05:58 PST |
| Remove the fake row | Same command exits 0 and prints `complete OK:` | test run 2026-12-25 05:58 PST |
| Weakened copy of the check where `gateFor` accepts doable work | Test exits 1 with `complete-check weakened: gate matcher accepted the canary "doable docs fix"` | 2026-12-25 05:58 PST |
| Restore `scripts/complete-check.ts` byte-identical (`sha256` equal) | `tests/complete-check.test.ts` exits 0, 4 pass, 0 fail | 2026-12-25 05:58:49 PST |

## 2. Whole-codebase audit list

Every area below was walked against Chenzo's rule. "Closed" means no doable item
is left; the fix and its guarding test are named in section 3.

| Area | Files read or walked | Outcome |
| --- | --- | --- |
| Completion status records | `AGENTS.md`, `.agents/AGENTS-BLOCK.md`, `OPEN-WORK.json`, `handoff/log/`, `docs/CHANGELOG.md`, `docs/TEST-RED-PROOFS.md`, `docs/KNOWN-ERRORS.md`, `docs/audit/*.md` | New check; 55 done rows with doable or stale next items corrected or gated; new audit prose passes its own check |
| Send and owner scripts | `scripts/set-min-profit-bps.ts`, `scripts/sweep.ts`, `scripts/rescue-tokens.ts`, `scripts/universal-deploy.ts`, `scripts/universal-owner-setup.mjs`, `src/allow-paths.ts` | Closed: all use the shared `ownerCallDryRun`/`ownerSetupDryRun` rule (`DRY_RUN=true` and `--dry-run` beat `--confirm`) |
| Money rules and profit floor | `src/money-policies.ts`, `docs/policies/MONEY-POLICIES.md`, `docs/policies/REGISTER.md`, `docs/MONEY-JOURNEY.md`, `docs/GLOSSARY.md`, `docs/RUNBOOK.md`, `docs/READINESS-BLOCKERS.md`, `docs/SYSTEM-MAP.md`, `docs/verification/first-send-rehearsal.md`, `src/first-send-rehearsal.ts` | Closed: M1 refuses net at or below gas with no extra cent; every stale 0.01 USD floor claim removed |
| Claims against code | `README.md`, `AGENTS.md`, `docs/READINESS.md`, `docs/audit/m335-integrated-money-capabilities-2026-12-24.md`, `docs/PROOF-REGISTER.json`, `docs/PROOF-REGISTER.md`, `scripts/proof-register-check.mjs`, `data/integrity-ledger.json`, `scripts/phone-live.ts` | Closed: Base v4 history, practice-mode DRY_RUN, zero-line floor, minimum profit target and rescue remainder agree with code; proof quotes checked at `source.line`; dead `.md#L` anchors removed; `readOperatorBalance` tested |
| Time rule (PT beside UTC) | `scripts/mainnet-status.mjs`, `scripts/gate-100.mjs`, `scripts/status.ts`, `scripts/borrower-buckets-enrich.mjs`, `scripts/competition.mjs`, `scripts/liquidation-scout.mjs` | Closed: every operator line and scan report prints Pacific time beside UTC; the shared `formatLosAngelesPst` formatter is used |
| m348 arbitrage optimiser | `src/arb-size.ts`, `scripts/arbitrage-scan.ts`, `docs/ARBITRAGE.md`, `docs/definitions/arbitrage.md`, `tests/arb-size.test.ts` | Closed: optimiser wired into the read-only scan at the pinned block; tick-crossing reads `slot0`, `tickSpacing`, `tickBitmap`, `ticks` bound each leg and a crossing size is refused, never used |
| Other repo-wide guards | `strictness.json`, `criticality.json`, `data/stats.json`, `docs/STRICT-STANDARD.md`, `docs/RUNBOOK.md`, `docs/INDEX.md` | Synced and passing; strict reviewed degradations 98; test count 2,835 in 253 files |
| Open `OPEN-WORK.json` rows not claimed done | 66 open rows (including ready Chenzo rows and final-pass backlog) | Not completion claims; no done row lists doable work. Grouped in section 4 with the gate each needs |

## 3. Gaps closed, each with a test that fails if the gap returns

| Gap closed | Fix | Guard test | Proof row |
| --- | --- | --- | --- |
| Done claims could list doable open items | New `scripts/complete-check.ts`, `npm run check:complete` in `verify` and `verify:strict`; exact rule text in `AGENTS.md` and `.agents/AGENTS-BLOCK.md` | `tests/complete-check.test.ts`: rule text, canaries, fake doable rows in ledger/handoff/changelog/audit docs, scratch CLI exit 1 then 0, weakened copy exit 1 | 322 |
| Send scripts did not share the DRY_RUN rule | Five scripts now use `ownerCallDryRun`/`ownerSetupDryRun`; dry message names DRY_RUN | `tests/allow-paths.test.ts :: every owner call script uses the confirm rule, so DRY_RUN=true and --dry-run beat --confirm`; `tests/phone-lines.test.ts` | 323 |
| M1 profit floor code still required an extra cent and docs said 0.01 USD | `checkProfitFloor` uses net above gas only with zero-line reason; stale docs corrected | `tests/money-policies.test.ts :: M1 profit floor refuses negative, unknown, or net not above gas; no extra cent is required` | 324 |
| Proof register could skip the `source.line` quote when a section anchor existed; markdown links used dead `.md#L` anchors | Checker always compares `source.line`; JSON/MD links use valid targets | `tests/proof-register.test.ts :: fails a row with no source, a dead link, a stale quote or a DERIVED row with a quote` | 325 |
| Operator and scan output printed UTC only | `formatWhen`/`formatLosAngelesPst`/`ptTime` print PT beside UTC in six scripts | `tests/mainnet-status.test.ts :: every operator and scan read time prints Pacific time beside UTC and the scan scripts call the shared PT formatter`; `tests/gate-100.test.ts` failed-read regex | 326 |
| m348 optimiser was not wired into the scan and tick-crossing reads were unused | `readArbTickBound` and `readAaveAvailableLiquidity` added; scan reads at the pinned `blockNumber`, reports `optimalSize`, refuses sizes crossing an initialized tick | `tests/arb-size.test.ts :: readArbTickBound uses slot0, tickSpacing, tickBitmap and ticks and bounds a size inside the active range`; `readAaveAvailableLiquidity reads the aToken and its balance at the pinned block and refuses failure`; scan wiring test | 327 |
| `readOperatorBalance` had no test and sat in the integrity debt ledger | Local JSON-RPC stub test covers chain 1 read and non-mainnet refusal; debt entry removed | `tests/phone-live-tonight.test.ts :: readOperatorBalance reads chain 1 and the balance from a local JSON-RPC stub and refuses another chain` | 328 |
| `README.md`, `AGENTS.md`, `docs/READINESS.md`, m335 open row, policy docs and done ledger rows disagreed with code or left doable next items | Claims corrected; 55 done-row next fields normalized or gated; `docs/STRICT-STANDARD.md` completeness section; `strictness.json` 98; stats/criticality 2,835 tests in 253 files | `npm run check:complete`, `npm run check:docs`, `npm run check:stats`, `tests/agents-md-numbers.test.ts`, `tests/complete-check.test.ts` | 322 |

No gap that needs no deploy, owner key or money is left open in a done claim.
The repository now has `npm run check:complete` inside `npm run verify`, so a new
done claim with doable work fails the full gate.

## 4. Remaining items that need Chenzo

Each row is gated by what only Chenzo can do. No item here is a repo change
that can be done without a key, money, signature, decision or live fact outside
reach.

| # | Item | What only Chenzo can do | Needs |
| --- | --- | --- | --- |
| 1 | Deploy the universal contract on Base and Arbitrum (m350, m351, m352) | Give the revised written deploy order, hold the deploy key, fund the deployer and sign the deployment | chenzo-decision, chenzo-key, chenzo-money, chenzo-signature |
| 2 | Set live `minProfitBps` to 1 (owner target) | Sign the owner call from the cold owner key; the repo config and contract reads stay untouched here | chenzo-signature |
| 3 | Clear readiness 40/40 on the phone | Load the operator signer key, fund the operator and owner, set the webhook pair; all five live secret steps are on the phone | chenzo-key, chenzo-money |
| 4 | Move contract ownership to a Safe or multisig and commission the independent audit (R-SEC-1, R-SEC-2) | Choose the signers, sign the ownership transfer and pay for the audit | chenzo-decision, chenzo-signature, chenzo-money |
| 5 | Protected ntfy topic, token, phone alert test and GitHub private vulnerability reporting (R-SEC-4, R-SEC-6, R-SEC-10) | Create the protected topic and token, load the phone secret, enable GitHub private reporting in the account | chenzo-key, chenzo-decision |
| 6 | Cloud Brain deploy, BRAIN_TOKEN, second host and 1inch route (`m335` open-oneinch, `m164`, `m179`) | Provide the Cloudflare and 1inch keys, approve the deploy and the owner allowlist change, provide a second live host | chenzo-key, chenzo-signature, chenzo-decision |
| 7 | Paid Arbitrum host for 480 USD per minute (m345) | Decide to buy and pay for the host | chenzo-money, chenzo-decision |
| 8 | Arbitrage entry points on Base and Arbitrum (m346) | Decide whether to add them and approve the contract work | chenzo-decision |
| 9 | Confirm the Slipstream and PancakeSwap V3 router addresses (m347) | Provide the live confirmed router addresses, a live fact outside reach | live-fact, chenzo-decision |
| 10 | Chronos/Supabase deploy-record tests and the below-1.00 sweep Supabase evidence | Provide a real Supabase deploy or an allowed record change and the Supabase key for the live ledger write | chenzo-key, chenzo-decision |
| 11 | License and terms of use (R-DOC-1, R-DOC-2) | Choose the licence and the terms | chenzo-decision |
| 12 | First-send rehearsal on a real mainnet fork | Provide the `MAINNET_FORK_RPC_URL` key and the phone signer | chenzo-key |
| 13 | Unproven phone-run process claims (m198) | Provide tracked logs or attest the phone runs; a live fact outside reach | live-fact |
| 14 | Executor receiver replacing the phone push path and the live `watch:near` cadence | Decide the architecture, provide `EXECUTOR_WEBHOOK_TOKEN` and a live host schedule | chenzo-decision, chenzo-key |
| 15 | Remaining open `OPEN-WORK.json` backlog rows (66 open, not done claims) | Choose scope and priority, install Foundry on the host, or provide the live host, chain read or key each row names | chenzo-decision |

## 5. Checks, tests and timing

Real unit test count: **2,835 tests in 253 files** (registered count and real
`npm test` pass count; see the check table below for the run time).

| Check | Exit code | PT read time | Result |
| --- | ---: | --- | --- |
| `npm run lint` | 0 | 2026-12-25 07:06:39 PST (run 07:05:23-07:06:39 PST) | eslint, typecheck, config, strict and docs OK; 0 errors |
| `npm test` | 0 | 2026-12-25 06:45:41 PST (run 06:34:07-06:45:41 PST) | 2,835 tests in 253 files; 2,835 pass, 0 fail, 0 cancelled, 0 skipped |
| `npm run verify` | 0 | 2026-12-25 07:00:50 PST (run 06:45:51-07:00:50 PST) | all verify steps OK: lint, typecheck, compile, 2,835 unit tests, relay 15, brain 134, contracts 193, all checks OK |
| `npm run check:stats` | 0 | 2026-12-25 07:06:44 PST | unit 2,835 == 2,835, 253 == 253 files; 5 rules, 0 failed |
| `npm run check:docs` | 0 | 2026-12-25 07:06:45 PST | 114 documents; links, anchors, fences, headings, phone commands, deploy rollbacks and npm scripts agree |
| `npm run check:complete` | 0 | 2026-12-25 07:26:15 PST | rule text present, 175 done rows, 3 new handoff done entries (197 legacy), 3 completion reports, 0 doable open items under a done claim |
| `npm run check:known-errors` | 0 | 2026-12-25 07:06:46 PST | 328 ledger rows, 328 proof rows covered, 0 orphan |
| `npm run check:strict` | 0 | 2026-12-25 07:06:51 PST | 325 source files + 257 test files, 98 reviewed degradations, 0 silent catches |
| `npm run check:vocabulary` | 0 | 2026-12-25 07:26:15 PST | 470 terms, 1,634 files scanned, 3 skipped, 437,023 occurrence lines, 0 orphans |

Commit hash: 3cee739 (full 3cee739be4246c9c5867d79b2046e457e59f7b24) (filled by the doc close commit; the code and
audit commit is the first m353 commit on this branch).
