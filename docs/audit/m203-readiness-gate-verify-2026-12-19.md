# m203 readiness gate second-method verify (2026-12-19)

[← docs map](../INDEX.md)

Verifier: Freebuff (verify agent, m203). Read-only check in scratch copies. No
secret, token or key was read or printed. No transaction was sent and no
database row was written. The repository runtime state and any live phone file
were not touched.

All California times are America/Los_Angeles (PST, UTC-8 on this date). Every
value names its source and read time. A failed read is named FAILED, never zero
or none.

## 1. Scope and method

- Verified commit: `39397cb3b3799bd2715a055b3c9e7d3b363a2c9b`
  (`feat: require exact readiness line and refuse any FAIL row (m202)`),
  committed 2026-12-19 15:55:39 PST. Its `src/phone-command.ts` diff is the
  guard under test.
- Repository tip at read time: `f44d7fe1e4396262c34b3df1c4d1c4d5cd9dbe12` on
  main, read 2026-12-19 16:17 PST. `git status --short` was empty before the
  m203 work started.
- File hashes at read time, source `sha256sum` in the workspace, read
  2026-12-19 16:18 PST:
  - `src/phone-command.ts`:
    `b97aee4c8361fcba6ed7996980d09df18557331fdbf70c994bdbdf76b78d485f`.
  - `src/phone-finish.ts`:
    `8dc383cb72201bcfa91f94fd3d12d75d7af85c8b70b2e960ca1732da269110e0`.
  - `scripts/finish-mainnet.ts`:
    `2f6cc620dbfcfd734eef3fcf50f836480af76d5ad9047d7ed63aaa7fb5fb1a7f`.
  - `deploy/termux/finish-mainnet.sh`:
    `a10086bc389f904003408a95bb029148f256bcccdaddde64658f779df695c4d9`.
  - `scripts/preflight.ts`:
    `1f67b6cd0f1fa1b2508972dd7ca754df67db769506707ac8fea14d7e4b367338`.
  - `src/readiness.ts`:
    `b8ff4694b74248b80a11a5364975e82e75c056c122d8dffe35723c494cf2d35f`.
- Scratch copies, made with `git archive f44d7fe` and a symlink to the
  workspace `node_modules` only, so they hold tracked files and no `.env` or
  `state`:
  - `/tmp/m203/current`: the current tree, used for the green run.
  - `/tmp/m203/revert`: `src/phone-command.ts` replaced by
    `git show 39397cb3^:src/phone-command.ts` (the pre-m202 parser), SHA-256
    `f696ffc083be42b1b9e4e3f4b06cb38c516bc0e1fca51a21b8a69fe145ba0e95`.
    Red proof A.
  - `/tmp/m203/finishred`: current tree with the readiness refusal branch in
    `src/phone-finish.ts` changed from `if (readinessFailure !== undefined) {`
    to `if (false) {`, SHA-256
    `b6d696ec3c008d4f18673bf0a9e9568bb15287fa1fdb6c9529d9672e00277211`.
    Red proof B.
  - `/tmp/m203/restored`: the current source copied back after the red runs,
    SHA-256 of `src/phone-command.ts` matched
    `b97aee4c8361fcba6ed7996980d09df18557331fdbf70c994bdbdf76b78d485f` and
    SHA-256 of `src/phone-finish.ts` matched
    `8dc383cb72201bcfa91f94fd3d12d75d7af85c8b70b2e960ca1732da269110e0`.
- Second method, not the new tests in the repository: two standalone Node
  harnesses written for this audit. Node is v24.22.1 (`node --version`, read
  2026-12-19 16:18 PST).
  - `/tmp/m203/parser-harness.mjs`, SHA-256
    `c700a5a2a3c1170290e8a81bda6032d4c20baf44196eaca9c555c298ba1d6d33`.
    It imports `parseReadiness` and `readinessRefusal` from
    `./src/phone-command.js`, feeds each of the five outputs, and records the
    full parse result, the verdict (ACCEPTED or REFUSED) and the exit code
    the live gate would give (0 for accepted, 1 for refused).
  - `/tmp/m203/finish-harness.mjs`, SHA-256
    `7b3c3987b975ccec2bfefc05a8b399cd0b31376fb33a2378a870f64cfb18878e`.
    It calls the real `runFinishMainnet` from `./src/phone-finish.js` with
    stubbed dependencies in live mode (`LIVE=1`), a synthetic key and token,
    a fixed identity and balance set that needs zero funding, and the same
    five preflight outputs. It records the returned exit code, whether the
    refusal line printed, whether `runKeeperLive` or `runKeeperStatus` or
    `sendFunding` was called, and the last log line. No real file is written
    and no network call is made because every side effect goes through the
    stubs.
- Harness run window: 2026-12-19 16:17:29 to 16:17:34 PST (2026-12-20
  00:17:29 to 00:17:34 UTC), one run per JSON file. Raw results under
  `/tmp/m203` with these SHA-256 values (`sha256sum`, read 2026-12-19 16:17
  PST):
  - `parser-green.json` and `parser-restored.json`:
    `11323fdffe5baedf92a961ee334a21b95a0f34b91d94bea66d258d79f070ed67`.
  - `finish-green.json` and `finish-restored.json`:
    `5ee7aa196df29038929cdad9fc4c7c0c335bd62e88a57f6008ee12822f31c0ce`.
  - `parser-redA.json`:
    `f49aff25c75ba0797c598cf4990a4b893cec3106d8ab78bf174c84e3da69641b`.
  - `finish-redA.json`:
    `8495a8e77c945038c6343820cf670778103f8cbca80f55fd2810e0a0e2d650bf`.
  - `finish-redB.json`:
    `b0534c47f53f638593b47f5fde11022f693a9ebaf25945f55638aa6e9f6f2639`.

The five cases use these exact inputs:

1. A FAIL row beside a PASS 40/40 line:
   `PASS  signer key  0x0000000000000000000000000000000000000000` then
   `FAIL  keeper funded  0.1 ETH short` then
   `READINESS: PASS 40/40 (policy a9214d25a13e)`.
2. The correct line with extra trailing text:
   `READINESS: PASS 40/40 (policy a9214d25a13e) extra`.
3. The correct line with no policy suffix: `READINESS: PASS 40/40`.
4. Empty output: the empty string.
5. The exact real line alone, with only its normal trailing newline:
   `READINESS: PASS 40/40 (policy a9214d25a13e)`.

## 2. Code read

Read in the workspace at `f44d7fe` on 2026-12-19 16:16 to 16:18 PST:

- `scripts/preflight.ts:635-636` builds the summary line as
  `READINESS: <state> <passed>/<total>` plus an optional skipped suffix and
  an optional ` (policy <digest>)` suffix. The digest is 12 lowercase hex
  when present. This is the real line the gate expects.
- `src/phone-command.ts:281` defines `READINESS_PREFIX`, which requires the
  exact spacing and accepts an optional skipped suffix and an optional 12
  lowercase hex policy suffix. `src/phone-command.ts:282` defines
  `READINESS_LINE`, the same pattern anchored with `$` so no trailing text
  can pass.
- `src/phone-command.ts:291-339` is `parseReadiness`. Every trimmed line that
  starts with `READINESS:` sets `line` and is parsed (`:301-323`). A line that
  fails the prefix regex gives `state` UNKNOWN and a `lineProblem` (`:307-314`).
  A line that matches the prefix but fails `READINESS_LINE` gets a
  `lineProblem` for trailing text or a malformed policy (`:320-323`). The
  `FAIL` row regex at `:326-334` matches `FAIL` alone or `FAIL` followed by
  any text, so a row formatted with two spaces, one space or no detail is
  captured. `WARN` rows stay in `warnings` and do not change the verdict.
- `src/phone-command.ts:354-378` is `readinessRefusal`. In order: no line
  gives the UNKNOWN refusal (`:355`); a `lineProblem` gives the invalid-line
  refusal (`:359-361`); any failed row beside `state PASS` gives the
  FAIL-row refusal (`:362-364`); any state other than PASS 40/40 with zero
  skipped gives the shortfall refusal (`:365-372`); a missing policy suffix
  gives the missing-suffix refusal (`:373-375`); otherwise it returns
  undefined, which is the only acceptance.
- `src/phone-finish.ts:30` imports both functions. `src/phone-finish.ts:429`
  calls `parseReadiness(preflight.output)`, `:430` calls `readinessRefusal`,
  and `:431-433` refuses with
  `fail('readiness check refused: ... The keeper was not started.')`. The
  `fail` helper logs `finish: <message>` through `deps.log` and returns 1.
  `runKeeperLive` is only called after this branch at `:435`.
- `scripts/finish-mainnet.ts:267` wires `runPreflight` to
  `scripts/preflight.ts`, `:271` wires `log` to `console.log`, and `:274`
  sets `process.exitCode = code` when `runFinishMainnet` returns non-zero.
  `deploy/termux/finish-mainnet.sh:29` runs
  `exec node --import tsx scripts/finish-mainnet.ts`, so the script exit code
  is the `runFinishMainnet` return code.

## 3. Case summary, green run

Result source: `/tmp/m203/parser-green.json` and `/tmp/m203/finish-green.json`,
read 2026-12-19 16:17 PST.

| Case | Input | Parser verdict | Parser exit code | Finish return code | Keeper live called | Loud refusal line printed |
| --- | --- | --- | ---: | ---: | --- | --- |
| 1 | FAIL row beside PASS 40/40 | **REFUSED** | 1 | 1 | no | yes |
| 2 | correct line plus trailing text | **REFUSED** | 1 | 1 | no | yes |
| 3 | correct line, no policy suffix | **REFUSED** | 1 | 1 | no | yes |
| 4 | empty output | **REFUSED** | 1 | 1 | no | yes |
| 5 | exact real line alone | **ACCEPTED** | 0 | 0 | yes | no refusal; step 4 success line |

Only case 5 is accepted. For cases 1 to 4 the finish harness also recorded
`keeperStatusCalled: false` and `sendFundingCalled: false`. For case 5 it
recorded `keeperLiveCalled: true`, `keeperStatusCalled: true` and the step 4
success line as its last log line. The exact line is in the case 5 fenced
block below.

### Case 1 exact parser refusal and finish line

```text
parser: readiness claims PASS but 1 FAIL row(s) appear in the output (failed: keeper funded): PASS 40/40 (policy a9214d25a13e)
finish exit code: 1
finish: readiness check refused: readiness claims PASS but 1 FAIL row(s) appear in the output (failed: keeper funded): PASS 40/40 (policy a9214d25a13e). The keeper was not started.
```

### Case 2 exact parser refusal and finish line

```text
parser: readiness line is invalid: PASS 40/40 (policy a9214d25a13e) extra; there is trailing text or a malformed policy suffix; require READINESS: PASS 40/40 (policy <12 lowercase hex>) with no trailing text
finish exit code: 1
finish: readiness check refused: readiness line is invalid: PASS 40/40 (policy a9214d25a13e) extra; there is trailing text or a malformed policy suffix; require READINESS: PASS 40/40 (policy <12 lowercase hex>) with no trailing text. The keeper was not started.
```

### Case 3 exact parser refusal and finish line

```text
parser: readiness line is missing the required policy suffix: got PASS 40/40, expected READINESS: PASS 40/40 (policy <12 lowercase hex>)
finish exit code: 1
finish: readiness check refused: readiness line is missing the required policy suffix: got PASS 40/40, expected READINESS: PASS 40/40 (policy <12 lowercase hex>). The keeper was not started.
```

### Case 4 exact parser refusal and finish line

```text
parser: readiness is UNKNOWN — no READINESS line was printed
finish exit code: 1
finish: readiness check refused: readiness is UNKNOWN — no READINESS line was printed. The keeper was not started.
```

### Case 5 exact accepted result

```text
parser: no refusal, state PASS, passed 40, total 40, skipped 0, policy a9214d25a13e, lineProblem undefined, failed []
finish exit code: 0
finish: step 4 — keeper is UP, readiness PASS 40/40 and the log shows LIVE. All four steps are complete.
```

## 4. Red then green proof

### 4.1 Red proof A: revert `src/phone-command.ts` to before 39397cb3

`/tmp/m203/revert/src/phone-command.ts` is
`git show 39397cb3^:src/phone-command.ts`, SHA-256
`f696ffc083be42b1b9e4e3f4b06cb38c516bc0e1fca51a21b8a69fe145ba0e95`.
The old parser accepted the `READINESS:` line with a prefix regex and did not
check trailing text, the policy suffix or failed rows beside PASS. The result
JSON is `/tmp/m203/parser-redA.json` and `/tmp/m203/finish-redA.json`, read
2026-12-19 16:17 PST:

| Case | Old parser verdict | Old parser exit code | Old finish return code | Keeper live called | Result |
| --- | --- | ---: | ---: | --- | --- |
| 1 | **ACCEPTED** | 0 | 0 | yes | wrongly accepted |
| 2 | **ACCEPTED** | 0 | 0 | yes | wrongly accepted |
| 3 | **ACCEPTED** | 0 | 0 | yes | wrongly accepted |
| 4 | REFUSED | 1 | 1 | no | still refused |
| 5 | ACCEPTED | 0 | 0 | yes | correctly accepted |

The old parser accepted cases 1, 2, 3 and 5. For cases 1, 2 and 3 the finish
harness returned 0, printed the step 4 success line and called
`runKeeperLive`, so the keeper live start was wrongly allowed.

Case 4 was not accepted by the reverted parser. The old code at
`src/phone-command.ts` (before 39397cb3) already returned the UNKNOWN refusal
when no READINESS line was printed. That no-line guard came from the earlier
m194 work, not from commit 39397cb3. The literal request to see cases 1 to 4
wrongly accepted is therefore not met by Red proof A for case 4 alone. Red
proof B below removes the finish gate call itself and shows case 4 wrongly
accepted, together with cases 1 to 3.

### 4.2 Red proof B: disable the readiness refusal branch in `src/phone-finish.ts`

In `/tmp/m203/finishred`, the branch at `src/phone-finish.ts:431` was changed
from `if (readinessFailure !== undefined) {` to `if (false) {`; file SHA-256
`b6d696ec3c008d4f18673bf0a9e9568bb15287fa1fdb6c9529d9672e00277211`.
The result JSON is `/tmp/m203/finish-redB.json`, read 2026-12-19 16:17 PST:

| Case | Finish return code | Refusal line printed | Keeper live called | Keeper status called | Result |
| --- | ---: | --- | --- | --- | --- |
| 1 | 0 | no | yes | yes | wrongly accepted |
| 2 | 0 | no | yes | yes | wrongly accepted |
| 3 | 0 | no | yes | yes | wrongly accepted |
| 4 | 0 | no | yes | yes | wrongly accepted |
| 5 | 0 | no | yes | yes | correctly accepted |

Every case returned 0 with the step 4 success line, including cases 1 to 4.
This proves the finish path gate is real and is the only reason cases 1 to 4
do not start the keeper.

### 4.3 Restore and rerun

The current `src/phone-command.ts` and `src/phone-finish.ts` were copied back
into `/tmp/m203/restored`. SHA-256 values matched the current tree
(`b97aee4c...` and `8dc383cb...`). Rerun results in
`/tmp/m203/parser-restored.json` and `/tmp/m203/finish-restored.json` matched
the green JSON byte for byte: cases 1 to 4 returned exit code 1 with the loud
refusal line and no keeper live call, and case 5 returned 0 and started the
keeper live. Hashes matched: parser `11323fdf...` and finish `5ee7aa19...`.

## 5. Requirements against the evidence

| Requirement | Evidence | Verdict |
| --- | --- | --- |
| FAIL row beside PASS 40/40 is refused | Green parser and finish case 1 refuse with the FAIL-row message; old parser and finish (Red A) accept it, and the gate-off copy (Red B) accepts it | **REFUSED, PASS** |
| Correct line with trailing text is refused | Green case 2 refuses as an invalid line; Red A and Red B accept it | **REFUSED, PASS** |
| Correct line with no policy suffix is refused | Green case 3 refuses as missing the policy suffix; Red A and Red B accept it | **REFUSED, PASS** |
| Empty output is refused | Green case 4 refuses as UNKNOWN; pre-m202 parser also refused it; Red B with the finish gate call disabled accepts it | **REFUSED, PASS** |
| Exact real line alone is the only accepted case | Green case 5 is the only ACCEPTED case, return code 0, keeper live and status called, step 4 success line printed | **ACCEPTED, PASS** |
| Live finish path calls this parser | `src/phone-finish.ts:429-433` imports and calls `parseReadiness` and `readinessRefusal`, and the finish harness ran `runFinishMainnet` itself | **PASS** |
| Live finish path exits non-zero on refusal | `runFinishMainnet` returned 1 for cases 1 to 4; `scripts/finish-mainnet.ts:274` maps a non-zero return to `process.exitCode`; `deploy/termux/finish-mainnet.sh:29` execs the script | **PASS** |
| Refusal line prints loudly | The last log line of each refused case starts `finish: readiness check refused:` and ends `. The keeper was not started.` It names the failed row or invalid line and the exact expected format | **PASS** |

## 6. Findings and limits

- No defect found in the m202 readiness guard or in the finish path wiring.
- Finding on the requested red proof wording: reverting commit 39397cb3 alone
  makes cases 1 to 3 wrongly accepted, not case 4, because empty output was
  already refused before this commit. To show cases 1 to 4 all wrongly
  accepted, the finish gate call must also be removed (Red proof B). Both
  results are recorded above and neither is hidden.
- Note on case 1 input: the FAIL row is the realistic preflight row
  `FAIL  keeper funded  0.1 ETH short`. The m202 parser matches any trimmed
  line starting with `FAIL` alone or with text after it, so the more
  permissive old regex is not the only reason this case is now caught; the
  new refusal check at `src/phone-command.ts:362-364` is what refuses a FAIL
  row beside a PASS line.
- Limit 1: the finish harness calls `runFinishMainnet` with stubbed
  dependencies. It does not run the real phone shell command, a real RPC, a
  real hidden prompt, or a real transaction. The exit code handoff from
  `runFinishMainnet` to the process is checked by reading
  `scripts/finish-mainnet.ts:274` and `deploy/termux/finish-mainnet.sh:29`.
- Limit 2: only the five requested inputs were exercised in this harness.
  Other malformed variants, such as a non-hex policy digest or extra
  whitespace inside the line, were not enumerated; the anchored regex at
  `src/phone-command.ts:281-282` and the evidence in the m202 red proof name
  those guards.
- Limit 3: the harness supplies a synthetic key and token. They are test
  values only, are redacted from the captured logs and are not a real secret.
- Limit 4: all runs happened on this Linux host under Node v24.22.1, not on
  the phone.

## 7. Checks run for this report

Run in the workspace on 2026-12-19 16:19:24 to 16:19:25 PST after the report
and INDEX row were written:

- `npm run check:docs` exit 0: `docs OK: 71 documents, links, anchors,
  fences, headings, phone commands, deploy rollbacks and npm scripts agree`.
- `npm run check:index` exit 0: `docs index OK: 102 entry(ies) resolve, 30
  audit/profit doc(s) listed`.
- `npm run check:commands` exit 0: `phone commands OK: 140 command block(s) in
  121 document(s); every line is single-line with no heredoc or !`.
- `git diff --check` exit 0.
- A read of this report outside fenced code blocks found 0 em dash or en dash
  lines in the prose. Exact command output inside the fenced blocks keeps the
  em dash that the code prints.
