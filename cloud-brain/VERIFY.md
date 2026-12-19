# Cloud Brain verification record

Latest verify read time: 2026-12-19T18:50:58Z / 2026-12-19 10:50:58 PST (America/Los_Angeles).

This record covers m182: `cloud-brain/src/deploy-check.ts` now checks the offline
shape of `CLOUDFLARE_TOKEN` with guard `cloudflare-api-token-shape` before any
network call. A legacy 40 alphanumeric character token or a `cfut_` or `cfat_`
token with 40 alphanumeric characters and 8 hex characters passes. Any other
value is refused with the guard name and the value is never printed.
`cloud-brain/scripts/deploy.ts` stops before any network or wrangler call on a
malformed token. No deploy was run. No live wrangler or Cloudflare call was
made. No key was read or printed. No transaction was sent. No database row was
written.

## `npm run brain:verify` (exit 0)

Ran 2026-12-19T18:50:45Z to 2026-12-19T18:50:58Z (10:50:45 to 10:50:58 PST).
Source: `/tmp/m182-brain-verify.log`.

- `brain:typecheck`: `tsc --noEmit -p cloud-brain/tsconfig.json`, no errors.
- `brain:test`: 94 tests, 94 pass, 0 fail, 0 skipped, 0 cancelled.
- `brain:mutation`: 27 rules, every one caught by its test.

Focused tests: `cloud-brain/test/08-deploy-check.test.ts` and
`cloud-brain/test/09-deploy-script.test.ts` 25 tests, 25 pass, 0 fail, exit 0
at 2026-12-19 10:50:41 PST. Source: `/tmp/m182-green.log`.

## Scratch red proof (scratch copy `/tmp/m182-redproof`, restored green)

At 2026-12-19 10:50:33 to 10:50:34 PST (18:50:33 to 18:50:34 UTC), changing
`const malformedToken = !missingToken && !isCloudflareTokenShape(input.token);`
to `const malformedToken = false;` in `cloud-brain/src/deploy-check.ts` made the
focused tests fail: 25 tests, 21 pass, 4 fail, exit 1. The four failures were
`malformed CLOUDFLARE_TOKEN fails guard cloudflare-api-token-shape without printing the value`
(`true !== false`), `the token shape guard accepts legacy and scannable Cloudflare token forms and refuses malformed forms`
(`true !== false`), `CLI refuses a malformed CLOUDFLARE_TOKEN with guard cloudflare-api-token-shape and no value`
(`0 !== 1`), and `deploy script refuses a malformed token before any network call and names the guard`
(guard line missing). The restored file matched sha256
`8227e5073bde8dd6f078f18c3aa7e52eec629f9ed9ac22d41df66437c1083dd2` and the
focused tests passed 25 of 25 at 10:50:40 to 10:50:41 PST. Source:
`/tmp/m182-red.log` and `/tmp/m182-green.log`.

The full `npm run verify` gate result on the final tree is in the m182 handoff
note.

## Earlier m179 record (unchanged by m182)

Latest verify read time for m179: 2026-12-19T18:05:38Z / 2026-12-19 10:05:38 PST (America/Los_Angeles).

`cloud-brain/scripts/deploy.ts` adds `linkSecrets(process.env)` to its output
redaction list, so a wrangler or Cloudflare error line that echoes a watch or
link URL token is masked. `cloud-brain/test/09-deploy-script.test.ts` adds the
fake `npx` and fake `fetch` error-echo test. No deploy was run. No live wrangler
or Cloudflare call was made. No key was read or printed. No database row was
written.

Ran 2026-12-19T18:05:24Z to 2026-12-19T18:05:38Z (10:05:24 to 10:05:38 PST).
Source: `/tmp/m179-brain-verify.log`.

- `brain:typecheck`: `tsc --noEmit -p cloud-brain/tsconfig.json`, no errors.
- `brain:test`: 90 tests, 90 pass, 0 fail, 0 skipped, 0 cancelled.
- `brain:mutation`: 26 rules, every one caught by its test.

Focused test: `cloud-brain/test/09-deploy-script.test.ts` 14 tests, 14 pass,
0 fail, exit 0 at 2026-12-19 10:04:40 PST after the scratch red proof at
10:04:38 PST (`AssertionError [ERR_ASSERTION]: deploy script output must not print the watch link whole`,
14 tests, 13 pass, 1 fail, exit 1; restored sha256 matched).

The full `npm run verify` gate result on the final tree is in the m179 handoff
note.

## Earlier m166 record (unchanged by m179 and m182)

Ran 2026-12-19T15:09:38Z to 2026-12-19T15:09:49Z (07:09:38 to 07:09:49 PST).

- `brain:typecheck`: `tsc --noEmit -p cloud-brain/tsconfig.json`, no errors.
- `brain:test`: 89 tests, 89 pass, 0 fail, 0 skipped, 0 cancelled.
- `brain:mutation`: 26 rules, every one caught by its test.

```
cloud-brain mutation check OK: 26 rules, every one caught by its test
```

Focused tests before that run: `cloud-brain/test/06-self-heal.test.ts`,
`cloud-brain/test/07-watch-alerts-tick.test.ts`,
`cloud-brain/test/09-deploy-script.test.ts` and `tests/rule-gate.test.ts`
exited 0 with 37 tests, 37 pass, 0 fail from 2026-12-19T15:08:54Z to
15:08:56Z (07:08:54 to 07:08:56 PST).

## `npm test` (exit 0)

Ran 2026-12-19T15:10:51Z to 2026-12-19T15:14:51Z (07:10:51 to 07:14:51 PST).
Source: `/tmp/m166-npmtest.log`.

```
ℹ tests 1844
ℹ pass 1844
ℹ fail 0
ℹ cancelled 0
ℹ skipped 0
duration_ms 240363.762992
```

## `npm run verify` (exit 0)

Ran 2026-12-19T15:10:51Z to 2026-12-19T15:15:57Z (07:10:51 to 07:15:57 PST).
Source: `/tmp/m166-verify.log`.

- Unit tests: 1844 pass, 0 fail.
- Relay tests: 15 pass, 0 fail. Balance tests: 16 pass, 0 fail.
- `check:strict`: `strict OK: 209 files (src + scripts, .ts and .mjs) + 151 test files, 0 silent catches, 0 silent fallbacks, 0 un-awaited promises, 0 dropped emit results, 0 suppressions, 0 task markers, 0 untyped escapes, 31 counted test doubles, 201 reviewed degradations, fatal handlers installed`.
- `check:fleet`: `SUMMARY: PASS 8 FAIL 0 of 8 lines` at 15:15:53 UTC (07:15:53 PST).
- Every other gate in the chain passed before exit 0.
- Final verify on the docs-updated tree: exit 0 from 2026-12-19T15:18:48Z to 15:22:34Z (07:18:48 to 07:22:34 PST; source `/tmp/m166-verify-final.log`), unit 1844 pass, relay 15 pass, balance 16 pass, strict 209 files + 151 test files with 201 reviewed degradations, fleet PASS 8 of 8.

## Scratch red proofs (scratch copy `/tmp/m166-redproof`, restored green)

- Bare-key RPC-error and link-secret tests were red against the old
  `baseSecrets` at 2026-12-19T15:07:18Z (07:07:18 PST): 10 tests, 8 pass,
  2 fail, exit 1. Failures:
  `AssertionError: bare RPC error leaked the key` and
  `AssertionError: bare link secret leaked rpc-link-sentinel-3f7c1a9e`.
- R1 keyed endpoint link check was red in the tracked scratch copy at
  2026-12-19T15:07:58Z to 15:07:59Z (07:07:58 to 07:07:59 PST) when `token`
  was removed from the R1 keyed-link shape regex: 6 tests, 5 pass, 1 fail,
  exit 1, `AssertionError: a literal keyed endpoint URL must be refused by R1`,
  `actual: 0, expected: 1`. The file was restored and its sha256 matched.
- Green in the scratch copy after the fix: `cloud-brain/test/07-watch-alerts-tick.test.ts`
  and `tests/rule-gate.test.ts` exited 0 with 16 tests, 16 pass, 0 fail from
  2026-12-19T15:09:08Z to 15:09:10Z (07:09:08 to 07:09:10 PST). The scratch
  copy was removed after the run.

## Earlier m164 record (unchanged by m166)

`npm run brain:verify` exited 0 at 2026-12-19T14:48:04Z to 14:48:15Z
(06:48:04 to 06:48:15 PST): 85 tests, 25 mutation rules. `npm test` 1843 pass
and `npm run verify` exit 0 ran at 06:37 to 06:46 PST. The m164 preflight
record and 12 scratch red proofs are unchanged; the m164 change was the
read-only preflight in `cloud-brain/scripts/preflight.ts` and the top-level
deploy doc link.

## Earlier m158 record (unchanged by m164 and m166)

`npm run brain:verify` exit 0 at 2026-12-19T13:39:07Z to 13:39:14Z
(05:39:07 to 05:39:14 PST): 72 tests, 21 mutation rules. Scratch red proofs for
`cloud-brain/test/09-deploy-script.test.ts` (12 tests) ran at
2026-12-19T13:38:49Z / 05:38:49 PST; baseline 12 pass, each break failed, restored
12 pass. Earlier dry run at 2026-12-19T11:22:46Z / 03:22:46 PST with
`CI=true WRANGLER_SEND_METRICS=false` showed the Worker bindings
(`env.BRAIN`, `GITHUB_REPO`, `SUPABASE_URL`, `NTFY_TOPIC`, `NTFY_URL`).
