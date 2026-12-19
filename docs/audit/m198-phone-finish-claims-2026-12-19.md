# m198 phone-finish claim audit (2026-12-19)

[← docs map](../INDEX.md)

Audit of today's phone-finish commits `0a2f9db` (status page first action,
m190), `b6e8d99` (keeper refusal records, m189) and `8f34921` (finish command
live readiness refusal test, m194), together with their handoff logs, CHANGELOG
entries, OPEN-WORK proof fields, TEST-RED-PROOFS rows and the current
`docs/STATUS.md`. Each claim was checked against the repository. A report
sentence alone was not accepted as proof of a past run or a process assertion.

No key, token or secret was read or printed. No transaction was sent and no
database row was written. No code or test was changed by this audit.

## Read context

All repository, document, git and command reads in this audit were made on
2026-12-19 between 14:45 and 14:53 PST (22:45 to 22:53 UTC). Current-branch
line numbers are from `HEAD` `d24f517` (claim commit on top of `9d9b730`), read
in that window. Commit times are from `git show -s --format='%h %H %cI'`, read
at 14:52 PST.

| Commit | Subject | Commit time (PST) | Commit time (UTC) |
| --- | --- | --- | --- |
| `0a2f9db8314d088cdea1c30cb190a2638e6f71a1` | docs: record final m190 verify numbers after rebase | 2026-12-19 12:43:42 PST | 2026-12-19T20:43:42Z |
| `b6e8d990b89fd9e1f0e8f1ecc8e2c3778cb9b04e` | docs: record post-rebase m189 verify numbers | 2026-12-19 13:00:14 PST | 2026-12-19T21:00:14Z |
| `8f34921dba89ed70077e869b5124ed95da91740f` | test: prove finish command refuses any readiness output except PASS 40/40 (m194) | 2026-12-19 14:01:55 PST | 2026-12-19T22:01:55Z |

`b6e8d99` is the m189 docs commit. The refusal test code it records landed in
its parent `6b73beb` (20:55:58 UTC, 12:55:58 PST). Both commits are audited
here as the m189 refusal-test work. `0a2f9db` is the m190 docs commit; the
status page code and test landed in its parent `8a05044` (20:30:01 UTC,
12:30:01 PST). Both are audited here as the m190 status-page work.

Method:

- Read the three commits with `git show`, the six handoff logs they name, the
  current CHANGELOG entries, the TEST-RED-PROOFS rows and the OPEN-WORK entries.
- Read the code and test files that the claims name, then ran the narrow tests:
  `tests/finish-mainnet.test.ts` (22 pass, exit 0), `tests/market.test.ts`
  (44 pass, exit 0), `tests/first-send-rehearsal.test.ts` (4 pass, exit 0) and
  `tests/doc-constants.test.ts` together with the first two files (93 pass
  total, exit 0), all between 14:47 and 14:52 PST.
- Checked current file hashes with `sha256sum`, and historical watch files and
  line counts with `git show <commit>:<path>`.
- Extracted every backticked `file:line` or `file:line-line` reference from
  `docs/STATUS.md` at `0a2f9db`, `8f34921` and `HEAD`, and checked that the
  file exists at that commit and the line or range is inside it.
- A claim is **PROVEN** when a named file and line at the named commit or at
  `HEAD` support it, or when the named command was rerun now and matched. A
  claim is **UNPROVEN** when the repository holds only a past report sentence,
  a scratch run, a live phone or chain state, or a process assertion. What
  proof would settle each unproven claim is named in its row.

## The two strict checks

### 1. The claim that the finish command refuses to start unless the line is exactly `READINESS: PASS 40/40`

**Result: UNPROVEN as written, and the code is less strict than the sentence.**

The sentence appears in `docs/STATUS.md:115`, `docs/PHONE-COMPLETE-STEPS.md:109-110`,
`docs/CHANGELOG.md:26`, the test title at `tests/finish-mainnet.test.ts:469`,
`handoff/log/20261219T220155605Z-freebuff-freebuff-cloud-c5b3d7.md:3,7` and
`OPEN-WORK.json:806`. It is also the work item title at `OPEN-WORK.json:789`.

The code does not compare the line exactly:

- `src/phone-command.ts:292` parses with the prefix regex
  `^READINESS:\s+(PASS|FAIL)\s+(\d+)\/(\d+)(?:\s+\((\d+)\s+skipped\))?`
  with no end anchor. Any trailing text is ignored.
- `src/phone-command.ts:329-340` (`readinessRefusal`) accepts when the parsed
  state is `PASS`, `passed === 40`, `total === 40` and `skipped === 0`. It does
  not compare `readiness.line` to a literal and does not require `failed` to be
  empty.
- `src/phone-finish.ts:427-434` calls `parseReadiness` then `readinessRefusal`.
  That is the whole finish readiness gate.
- The real preflight prints a policy suffix when a digest is available:
  `scripts/preflight.ts:634-637` builds
  `READINESS: <state> <pass>/<total> (policy <digest>)`. A successful real line
  is therefore `READINESS: PASS 40/40 (policy a9214d25a13e)`, not the bare
  string the docs call exact. The existing in-process positive fixture already
  uses the suffix form at `tests/finish-mainnet.test.ts:856`.
- The new test at `tests/finish-mainnet.test.ts:469-592` covers only three
  negative cases (`FAIL 35/40`, missing line, empty output) and one bare
  positive control. It does not test the policy-suffix form, trailing text or a
  `FAIL` row beside a `PASS 40/40` line.

Probe run at 14:47 PST (22:47 UTC) with `node --import tsx` importing
`parseReadiness` and `readinessRefusal` from `src/phone-command.ts`: the output
below is from that run.

| Input | Parsed result | `readinessRefusal` |
| --- | --- | --- |
| `READINESS: PASS 40/40` | PASS 40/40, 0 skipped | undefined (accepted) |
| `READINESS: PASS 40/40 (policy a9214d25a13e)` | PASS 40/40, 0 skipped | undefined (accepted) |
| `READINESS: PASS 40/40 trailing junk` | PASS 40/40, 0 skipped | undefined (accepted) |
| `READINESS: PASS 40/40 (1 skipped)` | PASS 40/40, 1 skipped | refused |
| `FAIL  keeper funded  0.1 ETH short` then `READINESS: PASS 40/40` | PASS 40/40, 1 failed row parsed | undefined (accepted) |

So the command refuses `FAIL 35/40`, a 39/40 line, a skipped PASS line and a
missing line, and it does require a `PASS 40/40` line. It does not require the
line to be exactly equal to `READINESS: PASS 40/40`, and it ignores parsed
`FAIL` rows when a 40/40 PASS line is present.

**Proof that would settle it:** change the docs, test title and handoff wording
to the rule the code enforces (a `READINESS` line with state `PASS`, count
40/40, zero skipped, policy suffix allowed, and no `FAIL` row), and add tests
for the policy suffix, trailing text and a `FAIL` row beside the PASS line; or,
if the literal exact match is intended, anchor the parser to the full line and
update the preflight format and the positive fixture at line 856, then rerun
the shell test and record the output. The current test and code do not settle
the word "exactly".

### 2. The claim that the status page proof references all resolve

**Result: PROVEN for resolution; the stronger claim that each cited line proves its sentence has two gaps.**

The m197 handoff and report claim 28 unique proof references resolve with 0 bad
(`handoff/log/20261219T223951776Z-freebuff-freebuff-cloud-9b711b.md:7`;
`docs/CHANGELOG.md:18`). Our scan at 14:50 PST (22:50 UTC) found:

| Revision of `docs/STATUS.md` | Unique backticked `file:line` references | In-range and file exists | Missing or out of range |
| --- | ---: | ---: | ---: |
| `0a2f9db` (123 lines) | 25 | 25 | 0 |
| `8f34921` (123 lines) | 25 | 25 | 0 |
| `HEAD` `d24f517` (128 lines) | 28 | 28 | 0 |

The script that writes the page refuses a missing file, a missing source line
or a line past the end (`scripts/status.mjs:42,53-70`), so the 28 references at
`HEAD` are all structurally valid. Resolution is not the same as proof:

- `docs/STATUS.md:45` cites `docs/profit/mainnet-gap-2026-12-19.md:21`, `:16`
  and `:125` for the sentence that the contract is not paused, has
  `minProfitBps` 10 and has an allowed exit for every collateral. Those cited
  lines give the contract address, the read metadata and the allowed-exit
  statement; the paused and 10 bps facts are at
  `docs/profit/mainnet-gap-2026-12-19.md:121`, which is not cited. The raw
  tracked reads prove the same state at block 26,665,951 at
  `docs/audit/evidence/m187-chain-reads.json:648-656`.
- `docs/STATUS.md:58` cites `docs/profit/baseline-snapshot-2026-12-19.md:1`
  and `:23` for the baseline numbers and read window. Line 1 is the document
  title. Line 23 starts the first bullet; the net total is at line 25, the
  smallest gap at line 30, and the read window at lines 65, 150 and 172. The
  cited lines resolve, but line 1 alone proves no number.
- `docs/STATUS.md:39` is proven only for old commit `1ced8b4`, not for current
  `main`; see S3 below.

**Proof that would settle the content claim:** change the two proof citations
to `docs/profit/mainnet-gap-2026-12-19.md:120-125` (or cite the raw
`m187-chain-reads.json:648-656`) and to
`docs/profit/baseline-snapshot-2026-12-19.md:23-30,65,150`, then rebuild the
page with `npm run status:page`. The resolution claim itself already passes.

## Result count

| Scope | Claims | Proven | Unproven |
| --- | ---: | ---: | ---: |
| `0a2f9db` and m190 reports | 8 | 5 | 3 |
| `b6e8d99` (with `6b73beb`) and m189 reports | 10 | 5 | 5 |
| `8f34921` and m194 reports | 12 | 7 | 5 |
| Current `docs/STATUS.md` | 13 | 7 | 6 |
| **Total** | **43** | **24** | **19** |

## 1. Commit 0a2f9db and m190 reports (status page first action)

Sources: the commit diff, `handoff/log/20261219T203001475Z-freebuff-freebuff-cloud-ad01bc.md`,
`handoff/log/20261219T203911152Z-freebuff-freebuff-cloud-86d9f9.md`,
`handoff/log/20261219T204342164Z-freebuff-freebuff-cloud-277d40.md`,
`docs/CHANGELOG.md:43-51`, `docs/TEST-RED-PROOFS.md:197`,
`OPEN-WORK.json:696-718`, and the files named below. All read in the audit
window.

| ID | Claim | Proof in the repository, or UNPROVEN | Result |
| --- | --- | --- | --- |
| M190-1 | `0a2f9db` fixes the m190 CHANGELOG verify window and `check:index` count after the second rebase and changes only `OPEN-WORK.json`, `docs/CHANGELOG.md` and a handoff log. | `git show --stat 0a2f9db` lists exactly those three files; `docs/CHANGELOG.md:51` now reads 12:39:45 to 12:43:12 PST and 93 index entries; `OPEN-WORK.json:712-718`; `handoff/log/20261219T204342164Z-freebuff-freebuff-cloud-277d40.md:3-7`. | PROVEN |
| M190-2 | `docs/STATUS.md` opens with `## Do this first` before the headline lines, holds exactly one bash block with the exact one-line live finish command, names `0x7e0E77002DDb8482707086F9e3d97c8F9cd1350f`, has no backslash or heredoc, and holds one fenced block; headline 3, section 2 and section 3 point to it. | `docs/STATUS.md:13-33,62-73,104-108,118`; `scripts/status.mjs:191-196,254-265,376`; `tests/doc-constants.test.ts:395-416`; focused tests passed (93 total, exit 0) at 14:48 to 14:51 PST; `git show 0a2f9db:docs/STATUS.md` line count (read through `wc -l`) printed 123 at 14:49 PST; `docs/CHANGELOG.md:48-49`. | PROVEN |
| M190-3 | The status generator stops on a backslash, heredoc, line break or wrong finish command, and on a page that does not hold exactly one fenced code block. | `scripts/status.mjs:191-196,376`; tests at `tests/doc-constants.test.ts:435-480`; `tests/doc-constants.test.ts` passed in the combined 93-test run at 14:48 to 14:51 PST; `docs/TEST-RED-PROOFS.md:197`. | PROVEN |
| M190-4 | The m190 report claim that every claim keeps its file:line proof holds for reference resolution at `0a2f9db` and at current `HEAD`. | Scan at 14:50 PST: 25 unique references at `0a2f9db` all resolve, 25 of 25; 28 of 28 at `HEAD`; `scripts/status.mjs:42,53-70`; `docs/CHANGELOG.md:48`. Content limits are in strict check 2. | PROVEN |
| M190-5 | The m190 watch refresh ran at 12:34:54 to 12:34:55 PST and wrote `jobs/watch-mainnet/last.json` at block 26,666,836 with 95 checked, 95 read, 0 failed, 23 hot and 0 at or below 1.00; `docs/STATUS.md` was rebuilt at 123 lines. | `git show 0a2f9db:jobs/watch-mainnet/last.json` read at 14:49 PST: block `26666836` at lines 12-13, `readAt` `2026-12-19T20:34:55.155Z`, counts at lines 20-26; `git show 0a2f9db:jobs/watch-mainnet/last.json` and the `docs/STATUS.md` line count at that commit (read through `wc -l`) give 123 lines; `docs/CHANGELOG.md:51`. | PROVEN |
| M190-6 | `npm run verify` exited 0 at 12:39:45 to 12:43:12 PST with 1871 tests, 0 fail, 246 suites; `check:docs` 71, `check:index` 93, `check:status` 123, `check:constants` 16, spec 36; all post-edit checks exit 0. | **UNPROVEN** historical run. Recorded only in `docs/CHANGELOG.md:51`, `handoff/log/20261219T203911152Z-freebuff-freebuff-cloud-86d9f9.md:6`, `handoff/log/20261219T204342164Z-freebuff-freebuff-cloud-277d40.md:6` and `OPEN-WORK.json:718`; the cited `/tmp/m190-verify5.log` is not tracked. Proof needed: rerun `npm run verify` and the named checks in a clean checkout of `0a2f9db`, or commit the log. | UNPROVEN |
| M190-7 | The red then green proof at 12:18:40 to 12:18:58 PST: a backslash continuation and a renamed heading each gave exit 1 and 3 failures; restored files matched sha256; focused tests passed 27 of 27. | **UNPROVEN** historical run. Recorded only in `docs/CHANGELOG.md:50`, `docs/TEST-RED-PROOFS.md:197` and `handoff/log/20261219T203001475Z-freebuff-freebuff-cloud-ad01bc.md:6-7`. The guards and tests now exist and pass (`tests/doc-constants.test.ts:395-416,435-480`), but the scratch `work/m190` runs and hashes are not tracked. Proof needed: rerun the two breaks in a clean checkout of `8a05044` or `0a2f9db` and record output and hashes. | UNPROVEN |
| M190-8 | No secret value, key or token was read or printed; no transaction was sent; no database row was written; no deploy, live wrangler or Cloudflare call was made. | **UNPROVEN** process assertion. It is stated at `docs/CHANGELOG.md:50-51`, `handoff/log/20261219T203001475Z-freebuff-freebuff-cloud-ad01bc.md:7` and `OPEN-WORK.json:718`. The commit diff shows only docs, data, test and status files changed, which does not prove what the process read or called. Proof needed: session command log, execution audit or Chenzo's acceptance of the diff. | UNPROVEN |

## 2. Commit b6e8d99 (with 6b73beb) and m189 reports (refusal tests)

Sources: the commit diffs, `handoff/log/20261219T205513986Z-freebuff-freebuff-cloud-b4294f.md`,
`handoff/log/20261219T205958230Z-freebuff-freebuff-cloud-56c122.md`,
`docs/CHANGELOG.md:32-41`, `docs/TEST-RED-PROOFS.md:198-199`,
`OPEN-WORK.json:741-764`, and the files named below.

| ID | Claim | Proof in the repository, or UNPROVEN | Result |
| --- | --- | --- | --- |
| M189-1 | `b6e8d99` records the post-rebase m189 verify numbers after resolving conflicts with m190 and m191 and changes only `OPEN-WORK.json`, `docs/CHANGELOG.md` and a handoff log. | `git show --stat b6e8d99` lists those three files; `docs/CHANGELOG.md:41`; `handoff/log/20261219T205958230Z-freebuff-freebuff-cloud-56c122.md:3-6`; `OPEN-WORK.json:759-764`. | PROVEN |
| M189-2 | Two fake-chain refusal cases in `tests/market.test.ts` loop over `weethDeeperPool` false and true. For health 1.0001 above 1.00, `MarketReader.assess` returns no opportunity and reads only `getUserAccountData`, and `evaluate` refuses with rule `maxHealthFactor` and the named reason. For net below gas plus `$0.01`, `assess` returns no opportunity and logs the skipping-weETH line, and `evaluate` refuses with rule `minProfitOverGasUsd` and the named reason. | `tests/market.test.ts:1180-1215` (health case, loop at 1205) and `tests/market.test.ts:1217-1281` (net case, loop at 1242); `src/policy.ts:352-356` (`maxHealthFactor`) and `src/policy.ts:407-414` (`floor.ok`); ran `node --import tsx --test tests/market.test.ts` at 14:49 PST: 44 tests, 44 pass, 0 fail, exit 0; `docs/CHANGELOG.md:39`. | PROVEN |
| M189-3 | The first-send rehearsal refuses `FORK_RPC_UNSET` when `MAINNET_FORK_RPC_URL` is unset and never reports it as a pass; the rehearsal test includes `NO_LIQUIDATABLE_ACCOUNT` and `NET_BELOW_FLOOR` refusal cases. | `tests/first-send-rehearsal.test.ts:220-224,338-342,362-366,460-465,550-565`; ran `node --import tsx --test tests/first-send-rehearsal.test.ts` at 14:50 PST: 4 tests, 4 pass, 0 fail, exit 0; `docs/CHANGELOG.md:38`. | PROVEN |
| M189-4 | The exact rehearsal run at 12:50:10 to 12:50:11 PST exited 1 with `REFUSED: FORK_RPC_UNSET`, sent no transaction, read no key and wrote no database row. | **UNPROVEN** historical run and process assertion. Recorded only in `docs/CHANGELOG.md:38`, `handoff/log/20261219T205513986Z-freebuff-freebuff-cloud-b4294f.md:7` and `OPEN-WORK.json:764`. The refusal behavior is proven at M189-3, but the wall-clock run and the no-key/no-send/no-DB assertions have no tracked log. Proof needed: rerun `env -u MAINNET_FORK_RPC_URL npm run rehearse:first-send` in a clean checkout of `b6e8d99` and capture the command log, or commit the original log. | UNPROVEN |
| M189-5 | The seven focused refusal files (`tests/market.test.ts`, `tests/first-send-rehearsal.test.ts`, `tests/profit-floor.test.ts`, `tests/prepared.test.ts`, `tests/policy.test.ts`, `tests/caps.test.ts`, `tests/attempt.test.ts`) ran at 12:50:11 to 12:50:16 PST: 158 tests, 158 pass, 0 fail, exit 0. | **UNPROVEN** historical total. Recorded only in `docs/CHANGELOG.md:39`, `handoff/log/20261219T205513986Z-freebuff-freebuff-cloud-b4294f.md:6-7` and `OPEN-WORK.json:756,764`. Three of the files ran now (finish, market, rehearsal) with 70 tests total, which does not reproduce the 158 count. Proof needed: rerun all seven files in a clean checkout of `b6e8d99` and record the summary, or commit the log. | UNPROVEN |
| M189-6 | `src/policy.ts` is restored to the stated sha256 and the market test passes 44 tests now. | `sha256sum src/policy.ts` at 14:49 PST printed `99b54d0ab8366409fb364c838e55af0dc48a0c3bb5bd2c035845b455570e2c15`, matching `docs/CHANGELOG.md:40`; `tests/market.test.ts` ran 44 pass at 14:49 PST. This proves current state, not the historical restore moment. | PROVEN |
| M189-7 | The red proof at 12:49:56 to 12:50:02 PST: setting the health comparison or the floor comparison to `if (false)` gave exit 1, 44 tests, 43 pass, 1 fail with the printed assertion messages; the file was restored from a saved copy and passed 44 tests each time. | **UNPROVEN** historical run. Recorded only in `docs/CHANGELOG.md:40`, `docs/TEST-RED-PROOFS.md:198-199`, `handoff/log/20261219T205513986Z-freebuff-freebuff-cloud-b4294f.md:7` and `OPEN-WORK.json:764`. The guards are now present at `src/policy.ts:352-356,407-414`, and current hash and tests match M189-6, but the two temporary mutations and times are not tracked. Proof needed: rerun both mutations in a clean checkout of `6b73beb` or `b6e8d99` and record output and hashes. | UNPROVEN |
| M189-8 | After rebase, `npm run verify` exited 0 at 12:56:16 to 12:59:35 PST with 1873 tests, 0 fail, 246 suites; checks: docs 71, index 93, status 123, constants 16, layout OK, strict 31, spec 36; the pre-rebase run exited 0 at 12:51:32 to 12:54:45 PST with 1872 tests. | **UNPROVEN** historical runs. Recorded only in `docs/CHANGELOG.md:41`, `handoff/log/20261219T205958230Z-freebuff-freebuff-cloud-56c122.md:6`, `handoff/log/20261219T205513986Z-freebuff-freebuff-cloud-b4294f.md:6` and `OPEN-WORK.json:764`; the cited `/tmp/m189-verify.log` and `/tmp/m189-verify2.log` are not tracked. Proof needed: rerun `npm run verify` in a clean checkout of `b6e8d99`, or commit the log. | UNPROVEN |
| M189-9 | No code under `src/` changed in m189 and no floor changed. | `git show --stat b6e8d99` changes only `OPEN-WORK.json`, `docs/CHANGELOG.md` and the handoff log; `git show --stat 6b73beb` changes `tests/market.test.ts`, `OPEN-WORK.json`, `criticality.json`, `docs/CHANGELOG.md`, `docs/CRITICALITY.md`, `docs/INDEX.md`, `docs/TEST-RED-PROOFS.md` and a handoff log; no `src/`, `policy.json` or contract file is in either diff; `src/policy.ts` hash matches M189-6. | PROVEN |
| M189-10 | No transaction was sent, no secret was read or printed, and no database row was written during m189. | **UNPROVEN** process assertion. Stated at `docs/CHANGELOG.md:38,41`, `handoff/log/20261219T205513986Z-freebuff-freebuff-cloud-b4294f.md:7` and `OPEN-WORK.json:764`. Proof needed: session command log, execution audit or Chenzo's acceptance of the diff plus the report statement. | UNPROVEN |

## 3. Commit 8f34921 and m194 reports (live readiness refusal test)

Sources: the commit diff, `handoff/log/20261219T220111965Z-freebuff-freebuff-cloud-dea76c.md`,
`handoff/log/20261219T220155605Z-freebuff-freebuff-cloud-c5b3d7.md`,
`docs/CHANGELOG.md:21-30`, `docs/TEST-RED-PROOFS.md:200`,
`OPEN-WORK.json:788-806`, and the files named below.

| ID | Claim | Proof in the repository, or UNPROVEN | Result |
| --- | --- | --- | --- |
| M194-1 | `tests/finish-mainnet.test.ts` adds a shell and Node finisher test that builds a temporary checkout with the real `deploy/termux/finish-mainnet.sh` and `scripts/finish-mainnet.ts` plus a copied `src`, a fake preflight, a fake `keeper-command.ts` marker, a stubbed hidden input and the local fake RPC. Cases `FAIL 35/40`, missing `READINESS` line and empty output each exit 1, print the loud refusal, send nothing, print no keeper start and record no keeper live or status call; the bare `READINESS: PASS 40/40` positive control records `live` then `status` and returns 0. | `tests/finish-mainnet.test.ts:469-592` (temp checkout 476-486, fake preflight 507-516, fake keeper marker 517-531, cases 544-566, assertions 568-579, positive control 582-586); ran `node --import tsx --test tests/finish-mainnet.test.ts` at 14:49 PST: 22 tests, 22 pass, 0 fail, exit 0; `docs/CHANGELOG.md:27`. | PROVEN |
| M194-2 | For the three tested negative cases (`FAIL 35/40`, missing line, empty output), the readiness gate refuses and does not start the keeper. | `src/phone-command.ts:282-320` (`parseReadiness`), `src/phone-command.ts:329-340` (`readinessRefusal`), `src/phone-finish.ts:427-435` (gate before `runKeeperLive`); test at `tests/finish-mainnet.test.ts:469-592` passes 22 of 22. | PROVEN |
| M194-3 | The finish command refuses to start unless the readiness output line is exactly `READINESS: PASS 40/40`; "only the exact PASS 40/40 line may start the keeper". | **UNPROVEN as written.** The parser at `src/phone-command.ts:292` is a prefix match with no end anchor, and `readinessRefusal` at `src/phone-command.ts:329-337` checks state/count/skipped only, not line equality or the parsed `failed` list. Probe at 14:47 PST: `READINESS: PASS 40/40 trailing junk` and `FAIL  keeper funded  0.1 ETH short` followed by `READINESS: PASS 40/40` are both accepted. Real preflight always prints a policy suffix (`scripts/preflight.ts:634-637`), and the existing in-process fixture uses `READINESS: PASS 40/40 (policy test)` at `tests/finish-mainnet.test.ts:856`. The new test covers only three negative cases and a bare positive. Proof needed: correct the wording to "PASS 40/40, zero skipped, policy suffix allowed, no FAIL row" and add tests for the suffix, trailing text and a FAIL row beside the PASS line, or anchor the parser and update preflight and the fixture, then record the test run. See strict check 1. | UNPROVEN |
| M194-4 | `docs/PHONE-COMPLETE-STEPS.md` states the refusal cases and that a refusal starts no keeper process; `criticality.json` and `docs/CRITICALITY.md` record the new test coverage. | `docs/PHONE-COMPLETE-STEPS.md:109-117`; `docs/CRITICALITY.md:406`; `criticality.json:3355,3424`; changed in `8f34921` diff. The three listed cases are proven by M194-1 and M194-2; the exact-line sentence has the M194-3 gap. | PROVEN |
| M194-5 | `docs/STATUS.md` was rebuilt at 123 lines at `8f34921`, with Step 1 and Step 3 references shifted to 187 and 247; its proof references resolve. | `git show 8f34921:docs/STATUS.md` line count (read through `wc -l`) printed 123 at 14:49 PST; scan at 14:50 PST: 25 unique references, 25 resolve, 0 bad; changed in `8f34921` diff; `docs/CHANGELOG.md:29`. | PROVEN |
| M194-6 | The read-only watch refreshed `jobs/watch-mainnet/last.json` at block 26,667,242 at 13:56:20 to 13:56:21 PST, with 95 checked, 95 read, 0 failed, 23 hot and 0 at or below 1.00. | `git show 8f34921:jobs/watch-mainnet/last.json` read at 14:49 PST: lines 12-13 give block `26667242` and `readAt` `2026-12-19T21:56:21.180Z` (13:56:21 PST); lines 20-26 give the counts; `docs/CHANGELOG.md:29` now matches. | PROVEN |
| M194-7 | The `8f34921` CHANGELOG text says the watch moved from block 26,668,836 and refreshed at block 26,672,242. | **UNPROVEN and contradicted at that commit.** `git show 8f34921:jobs/watch-mainnet/last.json` lines 12-13 give block `26667242`, not `2667242`, and `git show 8f34921:docs/CHANGELOG.md` printed `26,672,242` for both before and after. `5d6f3e3` corrected both numbers to `26,668,836` and `26,667,242`; current `docs/CHANGELOG.md:29` is correct. This is a historical record defect, now fixed in the doc. Proof that settles the fix: current `docs/CHANGELOG.md:29` plus `5d6f3e3` diff. | UNPROVEN (defect corrected later) |
| M194-8 | `src/phone-finish.ts` matches the stated restored sha256 and the finish test passes 22 tests now. | `sha256sum src/phone-finish.ts` at 14:49 PST printed `8dc383cb72201bcfa91f94fd3d12d75d7af85c8b70b2e960ca1732da269110e0`, matching `docs/CHANGELOG.md:28`; `tests/finish-mainnet.test.ts` ran 22 pass at 14:49 PST. | PROVEN |
| M194-9 | The red then green proof at 13:51:15 to 13:51:35 PST: changing `if (readinessFailure !== undefined)` to `if (false)` gave 22 tests, 20 pass, 2 fail and the printed assertion; restored file matched sha256; test passed 22 of 22. | **UNPROVEN** historical run. Recorded only in `docs/CHANGELOG.md:28`, `docs/TEST-RED-PROOFS.md:200`, `handoff/log/20261219T220155605Z-freebuff-freebuff-cloud-c5b3d7.md:6-7` and `OPEN-WORK.json:806`. Current hash and green test are proven at M194-8, but the temporary mutation, wall-clock run and restore are not tracked. Proof needed: rerun the mutation in a clean checkout of `8f34921` and record output and hashes. | UNPROVEN |
| M194-10 | `npm run verify` exited 0 at 13:56:33 to 14:00:05 PST with 1874 tests, 0 fail, 246 suites; checks: docs 71, index 95, status 123, constants 16, layout OK, strict 31, spec 36. | **UNPROVEN** historical run. Recorded only in `docs/CHANGELOG.md:30`, `handoff/log/20261219T220155605Z-freebuff-freebuff-cloud-c5b3d7.md:6` and `docs/TEST-RED-PROOFS.md:200`; the cited `/tmp/m194-verify2.log` is not tracked. Proof needed: rerun `npm run verify` in a clean checkout of `8f34921`, or commit the log. | UNPROVEN |
| M194-11 | No code under `src/` changed and no floor changed in `8f34921`. | `git show --stat 8f34921` changes `OPEN-WORK.json`, `criticality.json`, `docs/CHANGELOG.md`, `docs/CRITICALITY.md`, `docs/INDEX.md`, `docs/PHONE-COMPLETE-STEPS.md`, `docs/STATUS.md`, `docs/TEST-RED-PROOFS.md`, a handoff log, `jobs/watch-mainnet/last.json` and `tests/finish-mainnet.test.ts`; no `src/`, `policy.json` or contract file; `src/phone-finish.ts` hash matches M194-8. | PROVEN |
| M194-12 | No key, transaction or database row was read or written; no secret read or printed; no database row written. | **UNPROVEN** process assertion. Stated at `docs/CHANGELOG.md:27,30`, `handoff/log/20261219T220155605Z-freebuff-freebuff-cloud-c5b3d7.md:7` and `OPEN-WORK.json:806`. The test uses fake keys and a fake RPC, but the process claim over the whole session has no tracked log. Proof needed: session command log, execution audit or Chenzo's acceptance of the diff plus the report statement. | UNPROVEN |

## 4. Current `docs/STATUS.md` (128 lines at `d24f517`)

Sources: `docs/STATUS.md` and the proof files cited in it, all read at 14:45 to
14:53 PST. This page was last rebuilt by m197 (`dd54215`), after the three
audited commits.

| ID | Claim | Proof in the repository, or UNPROVEN | Result |
| --- | --- | --- | --- |
| S1 | Newest chain read is 2026-12-19 14:32:09 PST at block 26,667,421; the watch checked 95, read 95, failed 0, 23 hot and 0 at or below 1.00; nearest health is 1.000671; no account can be liquidated at that read. | `jobs/watch-mainnet/last.json:12-13` (block, readAt), `:20-26` (counts), `:31` (healthFactor 1.000671); `node` check at 14:51 PST confirmed the minimum health across all accounts is 1.000671; `docs/STATUS.md:10-11,51-54,79-84`; `docs/CHANGELOG.md:14`. | PROVEN |
| S2 | The Do this first section shows the exact one-line live finish command, which loads the live operator key for `0x7e0E77002DDb8482707086F9e3d97c8F9cd1350f` at the hidden prompt, checks funding, sets the webhook pair, runs the 40 readiness checks and starts the keeper in live mode. | `docs/STATUS.md:15-24`; `deploy/termux/finish-mainnet.sh:29` calls `scripts/finish-mainnet.ts`; `scripts/finish-mainnet.ts:255-274` wires `runFinishMainnet` to the hidden prompts, chain checks, preflight, live and status; `src/phone-finish.ts:255-455`; `tests/doc-constants.test.ts:395-416`; `tests/finish-mainnet.test.ts:469-592` passed 22 of 22. | PROVEN |
| S3 | The code passes its checks on commit `1ced8b4`: a clean clone ran `npm run verify` and exited 0 from 11:05:55 to 11:08:45 PST on 2026-12-19. | **UNPROVEN** historical run. `docs/STATUS.md:37-39` cites `docs/audit/m183-clean-clone-verify-2026-12-19.md:18,54`; that report records the run and names `/tmp/m183b-verify.log`, but the log is not tracked. Also, `1ced8b4` is not current main (`HEAD` is `d24f517`), so this does not prove current code. Proof needed: commit the verify log for a clean clone of `1ced8b4`, and add a clean-clone verify record for current main. | UNPROVEN |
| S4 | Contract `0xeD36Fb8eb38804bf3E9685aeEc9190E36BDeC0Fa` is live, not paused, has `minProfitBps` 10, and every collateral type held by the 23 hot accounts has at least one allowed swap exit; read at block 26,664,076 at 03:21:36 PST from publicnode. | State is PROVEN by tracked raw archive reads at block 26,665,951: `docs/audit/evidence/m187-chain-reads.json:648-656` (`paused` false, `minProfitBps` 10), `:1797-1806` (allowed exits for weETH, wstETH and cbETH), and `docs/profit/mainnet-gap-2026-12-19.md:120-125`. The exact 03:21:36 PST read at block 26,664,076 is report-only in `docs/profit/mainnet-gap-2026-12-19.md`; the page cites `:21`, `:16`, `:125` and omits `:121` where paused and 10 bps appear. See strict check 2. | PROVEN (state; citation gap) |
| S5 | Operator `0x7e0E77002DDb8482707086F9e3d97c8F9cd1350f` holds `6881669985099840` wei (`0.00688166998509984` ETH), above the `0.005` ETH floor, owner needs `0` wei, read at 2026-12-19 03:18:01 PST. | **UNPROVEN** live chain read from the repository. `docs/STATUS.md:46-50` cites `docs/profit/mainnet-gap-2026-12-19.md:115-118`, which states the read; no raw RPC output or archived evidence with block hash is tracked for this balance at that block. The arithmetic from those inputs is internally consistent with `src/finish-plan.mjs`, but the input is only the report. Proof needed: tracked raw `eth_getBalance` at the pinned block, or a fresh archive read with host, block hash and read time, or Chenzo's live phone run. | UNPROVEN |
| S6 | Keeper readiness on the phone passes only 35 of 40 checks: 5 signer checks fail because the loaded key is old operator `0xB2B33E9464c060aF8e6B95eaF77FE3954e7E13A0`, not live operator `0x7e0E77002DDb8482707086F9e3d97c8F9cd1350f`; Chenzo loads the key in Step 1. | **UNPROVEN** live phone state. `docs/STATUS.md:62-67` cites `docs/profit/mainnet-gap-2026-12-19.md:87,91` (readiness read at block 26,664,059) and `docs/PHONE-COMPLETE-STEPS.md:187` (Step 1 heading). No readiness output log or phone state is tracked; the repo cannot read the phone key. The on-chain operator address itself is proven at `docs/audit/evidence/m187-chain-reads.json:663-666`, but the loaded signer and 35/40 result are not. Proof needed: Chenzo runs `keeper status` or the finish command on the phone and commits the output, or attests the result. | UNPROVEN |
| S7 | The keeper is not running live and no money has moved yet; docs record the phone keeper as DOWN on 17 December; the profit ledger is empty (0 entries), checked 2026-12-19 14:28:04 PST. | **UNPROVEN** live runtime state. `docs/STATUS.md:68-73` cites `docs/profit/mainnet-gap-2026-12-19.md:138-142`, `docs/profit/baseline-snapshot-2026-12-19.md:13-15` and `docs/PHONE-COMPLETE-STEPS.md:37`. Those are document statements; `state/ledger.jsonl` is untracked runtime state and was not observed in this audit. Proof needed: a tracked `keeper status` or heartbeat output showing DOWN, a ledger entry count or hash with read time, or Chenzo confirms on the phone. | UNPROVEN |
| S8 | The keeper webhook pair is not set; alerts will not reach the phone; this is a warning only and does not block a send; Chenzo sets the relay keeper token in Step 3. | **UNPROVEN** live phone state. `docs/STATUS.md:75-78` cites `docs/profit/mainnet-gap-2026-12-19.md:104` and `docs/PHONE-COMPLETE-STEPS.md:247` (Step 3 heading). The warning line is documented in `docs/PHONE-COMPLETE-STEPS.md:104`-area text and the readiness read report, but no tracked phone readiness output proves the pair is absent now. Proof needed: readiness output on the phone showing the warning, or Chenzo confirms after Step 3. | UNPROVEN |
| S9 | The Cloud Brain worker deploy is waiting on Chenzo: it needs the memory table and secrets before deploy; run the schema, save the named secrets and run `brain:preflight` then `brain:deploy`. | **UNPROVEN** live deploy state; repository requirements are documented. `docs/STATUS.md:85-92` cites `cloud-brain/README.md:57-69`, `cloud-brain/DEPLOY.md:11-42` and `:32`; those files list the blockers and steps, but no deployment status or secret state is tracked. Proof needed: a Cloudflare deployment status or worker log, or Chenzo confirms the deploy has not run. | UNPROVEN |
| S10 | The deeper weETH/WETH 0.05% pool is an extra option, not a blocker; the contract does not allow that path yet and `WEETH_DEEPER_POOL` is off by default; every hot account has an allowed exit. | `src/config.ts:700` sets `weethDeeperPool` default `false`; `docs/audit/evidence/m187-chain-reads.json:1797-1806` shows `weETH -> WETH, fee 500` false and an allowed 0.01% exit for weETH, wstETH and cbETH at block 26,665,951; `docs/profit/weeth-pool-selector-2026-12-19.md:350,358`; `docs/profit/mainnet-gap-2026-12-19.md:125`. The page's exact read at block 26,666,174 is report-only, but the tracked raw read proves the path state at 26,665,951. | PROVEN |
| S11 | The finish command checks chain 1, contract, owner, operator and balance first; asks for the operator key and relay keeper token without echo; writes the phone secret file; runs readiness; starts `keeper live`; never prints or logs a key, password or token. | `scripts/finish-mainnet.ts:255-274`; `src/phone-finish.ts:183-238` (identity/balance checks), `:339` (hidden operator prompt), `:359` (hidden token prompt), `:404-424` (secret writes), `:427-455` (readiness, live, status, log), `:181-194` and `:258` (redaction); `tests/finish-mainnet.test.ts:469-592` exercises the flow and redacts fake secrets; `tests/finish-mainnet.test.ts:916-925` asserts no fake secret appears in output; focused test passed 22 of 22. The "operator already holds more than 0.005 ETH" live input is S5; the exact-line readiness wording is M194-3. | PROVEN |
| S12 | `scripts/status.mjs` reads only a fixed list of repository files, not environment variables, secret files or the network; it never prints a key or token; `npm run status:page` rewrites the page; `npm run check:status` exits 1 when the page differs and runs inside `npm run verify`; a moved source line stops the script instead of writing a wrong reference. | `scripts/status.mjs:15-16` (no env/secret/network claim), `:38-70` (`StatusError`, `lineOf`, line-past-end refusal), `:413-435` (diff exit 1 and OK line), `:364-365` (text); `tests/doc-constants.test.ts:392` asserts no `process.env` or `fetch` in the script; `package.json:29,62` wires `check:status` into `verify`; status tests passed in the combined 93-test run at 14:48 to 14:51 PST. | PROVEN |
| S13 | Every proof reference in the current status page resolves. | Scan at 14:50 PST: 28 unique backticked `file:line` or range references, 28 file/range resolutions, 0 bad; `scripts/status.mjs:42,53-70`; `docs/CHANGELOG.md:18` and `handoff/log/20261219T223951776Z-freebuff-freebuff-cloud-9b711b.md:7` claim 28 OK and match the scan. Resolution is proven; content proof has the two gaps in strict check 2. | PROVEN |

## Unproven claims and what would settle them

The 19 unproven claims fall into four groups:

| Group | IDs | What would settle it |
| --- | --- | --- |
| Past verify or focused-run totals and times | M190-6, M189-5, M189-8, M194-10 | Rerun the named command in a clean checkout of the named commit and commit the command log with start/end PST, exit code and test counts, or commit the original `/tmp/*-verify*.log` file for that commit. |
| Past red and green proofs | M190-7, M189-7, M194-9 | Rerun the named temporary mutation in a clean checkout of the named commit, capture the failing assertion, restore and compare sha256, then run the green test; or commit the original command log. |
| Past first run and process assertions | M189-4, M189-10, M190-8, M194-12 | A session command log or execution audit showing no secret read or print, no send and no database write, or Chenzo's written acceptance of the diff plus the report statement as the only evidence. |
| Live chain, phone or deploy state and the exact readiness wording | S3, S5, S6, S7, S8, S9, M194-3 | For live state: a tracked raw RPC or phone output with source and read time (or Chenzo's phone run for S6, S7, S8). For S3: a clean-clone verify log at current main. For M194-3: correct the docs and add the missing tests, or make the parser exact and update the real preflight format and fixtures. |

## Findings

1. **The readiness wording is stronger than the guard.** The docs and test
   title say "exactly `READINESS: PASS 40/40`", but `src/phone-command.ts:292`
   is a prefix match and `readinessRefusal` at 329-337 ignores trailing text,
   a policy suffix and parsed FAIL rows when a 40/40 PASS line is present.
   The real preflight line always carries a policy suffix when a digest exists
   (`scripts/preflight.ts:634-637`). An exact-match change would break the real
   successful output, so the safer fix is to correct the wording and add the
   missing cases: policy suffix accepted, trailing text refused or documented,
   and a FAIL row beside PASS refused.
2. **All 28 status proof references resolve, but two citations do not carry
   the full sentence.** `docs/STATUS.md:45` omits `:121` for paused and 10 bps;
   `docs/STATUS.md:58` cites the title line `:1` and the first line `:23` of a
   multi-line bullet for numbers on lines 25-30 and read time on lines 65, 150
   and 172. Fix the citations and rebuild the page.
3. **The old clean-clone verify proof is for an old commit.** `docs/STATUS.md:37-39`
   cites a clean clone of `1ced8b4`, while current main is `d24f517` (before
   this report, `9d9b730`). Add a current clean-clone verify record or narrow
   the sentence to the named old commit.
4. **The m194 CHANGELOG had a block typo at commit time.** `8f34921` wrote
   26,672,242 for both before and after blocks while its own
   `jobs/watch-mainnet/last.json` held 26,667,242. `5d6f3e3` fixed both numbers
   to 26,668,836 and 26,667,242; current `docs/CHANGELOG.md:29` is correct.
5. **Test coverage is narrower than the titles.** The new shell test proves
   three negative cases and one bare positive line. It does not cover the
   policy-suffix format that real preflight prints, trailing junk, or a FAIL
   row beside a PASS line. Those three cases should be added before the test
   title says "any readiness output except PASS 40/40".
6. **Process assertions remain process assertions.** No-secret, no-send and
   no-database-write statements cannot be proven by a source diff. They remain
   unproven until a command log or Chenzo's attestation exists, as with the
   m187 process claims.

## Checks run in this audit

All commands ran on 2026-12-19 between 14:47 and 14:52 PST (22:47 to 22:52
UTC). The checks were focused; no full `npm run verify` was run by this audit.

| Command or probe | Result | Time (PST) |
| --- | --- | --- |
| `node --import tsx --test tests/finish-mainnet.test.ts` | exit 0, 22 tests, 22 pass, 0 fail | 14:49 |
| `node --import tsx --test tests/market.test.ts` | exit 0, 44 tests, 44 pass, 0 fail | 14:49 |
| `node --import tsx --test tests/first-send-rehearsal.test.ts` | exit 0, 4 tests, 4 pass, 0 fail | 14:50 |
| `node --import tsx --test tests/finish-mainnet.test.ts tests/market.test.ts tests/doc-constants.test.ts` | exit 0, 93 tests, 93 pass, 0 fail | 14:51 |
| `parseReadiness` and `readinessRefusal` probe (seven inputs) | exact, policy suffix, trailing junk and FAIL-row-plus-PASS accepted; skipped line refused; last READINESS line wins | 14:47 |
| status proof reference scan at `0a2f9db`, `8f34921`, `HEAD` | 25/25 OK at `0a2f9db`; 25/25 OK at `8f34921`; 28/28 OK at `HEAD`; 0 bad | 14:50 |
| `sha256sum src/policy.ts src/phone-finish.ts` | `99b54d0a...` and `8dc383cb...`, matching the recorded restored hashes | 14:49 |
| `git show 0a2f9db:jobs/watch-mainnet/last.json` and `git show 8f34921:jobs/watch-mainnet/last.json` | block 26,666,836 and block 26,667,242 with the recorded counts | 14:49 |
| `git show 8f34921:docs/STATUS.md` and `git show 0a2f9db:docs/STATUS.md` line counts (read through `wc -l`) | 123 lines each | 14:49 |

## Limits

- No live RPC read, phone read, transaction, database write or deploy was done
  by this audit. Live chain, phone and deployment claims are marked UNPROVEN
  where the repository holds only a report sentence.
- No signer key, password, token or secret was loaded or printed. The fake
  keys in `tests/finish-mainnet.test.ts` are test fixtures from the repo.
- The audit covers the three named commits, their reports and the current
  `docs/STATUS.md`. Older historical reports are cited only where the audited
  claims depend on them, for example m183 for S3 and m187 evidence for S4.
- The red, pre-rebase verify and process history were not rerun. Those claims
  stay UNPROVEN with the settling proof named above.
