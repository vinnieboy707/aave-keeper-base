# Cloud Brain verification record

Latest verify read time: 2026-12-19T14:48:15Z / 2026-12-19 06:48:15 PST (America/Los_Angeles).

This record covers the m164 read-only preflight in
`cloud-brain/scripts/preflight.ts` and the top-level deploy doc link. No deploy
was run. No key was read or printed. No write was made.

## `npm run brain:verify` (exit 0)

Ran 2026-12-19T14:48:04Z to 2026-12-19T14:48:15Z (06:48:04 to 06:48:15 PST).

- `brain:typecheck`: `tsc --noEmit -p cloud-brain/tsconfig.json`, no errors.
- `brain:test`: 85 tests, 85 pass, 0 fail, 0 skipped, 0 cancelled.
- `brain:mutation`: 25 rules, every one caught by its test.

```
cloud-brain mutation check OK: 25 rules, every one caught by its test
```

## `npm test` (exit 0)

Ran 2026-12-19T14:37:02Z to 2026-12-19T14:40:09Z (06:37:02 to 06:40:09 PST).

```
ℹ tests 1843
ℹ pass 1843
ℹ fail 0
```

## `npm run verify` (exit 0)

Ran 2026-12-19T14:42:10Z to 2026-12-19T14:45:58Z (06:42:10 to 06:45:58 PST).

- `check:layout`: `layout OK: root allowlisted, scripts reachable and resolvable, docs linked, README map fresh, names index fresh`.
- `check:docs`: `docs OK: 70 documents, links, anchors, fences, headings, phone commands, deploy rollbacks and npm scripts agree`.
- `check:security`: `security hygiene OK: lockfile integrity, secret permissions, ignore rules, no pasted keys, 7 warning(s)`.
- `check:spec`, `check:workflows`, `integrity`, `check:agent-rules`, `check:rule-tests` and every other gate in the chain passed before exit 0.

## Scratch red proofs (scratch copy `work/m164-scratch`, restored green)

Read time: 2026-12-19T14:36:49Z to 2026-12-19T14:36:56Z (06:36:49 to 06:36:56 PST).
Test file: `cloud-brain/test/10-preflight.test.ts` (13 tests).
Baseline in scratch copy: exit 0, 13 pass, 0 fail. Each break below exited 1; the
file was restored after each break. After restore: exit 0, 13 pass, 0 fail.

| Break in scratch copy | Result | Tests that failed |
| --- | --- | --- |
| table 404 / PGRST205 treated as existing | exit 1, 11 pass, 2 fail | table missing test; CLI table missing test |
| `CLOUDFLARE_TOKEN` missing ignored | exit 1, 12 pass, 1 fail | `CLOUDFLARE_TOKEN` missing test |
| `BRAIN_TOKEN` missing ignored | exit 1, 11 pass, 2 fail | `BRAIN_TOKEN` missing test; CLI missing names test |
| `GEMINI_API_KEY` missing ignored | exit 1, 11 pass, 2 fail | `GEMINI_API_KEY` missing test; CLI missing names test |
| `GITHUB_TOKEN` missing ignored | exit 1, 12 pass, 1 fail | `GITHUB_TOKEN` missing test |
| `SUPABASE_SERVICE_ROLE_KEY` missing ignored | exit 1, 11 pass, 2 fail | `SUPABASE_SERVICE_ROLE_KEY` missing test; CLI missing names test |
| watch source missing ignored | exit 1, 11 pass, 2 fail | watch source missing test; CLI missing names test |
| all-present pass forced false | exit 1, 10 pass, 3 fail | all present test; read-only GET test; CLI all present test |
| failed table read treated as pass | exit 1, 12 pass, 1 fail | failed table read test |
| table request changed from GET to POST | exit 1, 10 pass, 3 fail | all present test; read-only GET test; CLI all present test |
| CLI exits 0 on failure | exit 1, 11 pass, 2 fail | CLI missing names test; CLI table missing test |
| CLI exits 1 on success | exit 1, 12 pass, 1 fail | CLI all present test |

## `cloud-brain/scripts/preflight.ts` in this shell (names only)

Read time: 2026-12-19T14:42:16Z / 2026-12-19 06:42:16 PST. Exit 1, no network
call because `SUPABASE_SERVICE_ROLE_KEY` is unset:

```
FAILED: cannot check Supabase brain_memory because SUPABASE_SERVICE_ROLE_KEY is not set.
MISSING: CLOUDFLARE_TOKEN is not set.
MISSING: BRAIN_TOKEN is not set.
MISSING: GEMINI_API_KEY is not set.
MISSING: SUPABASE_SERVICE_ROLE_KEY is not set.
MISSING: WATCH_SOURCE_URL or WATCH_ACCOUNTS is not set.
PREFLIGHT FAILED: fix every line above, then run npm run brain:preflight again. No write was made and no value was printed.
```

No value was printed. `GITHUB_TOKEN` was set in this shell, so it did not appear.

## Environment check (names only, values not printed)

Checked 2026-12-19T14:42:16Z / 2026-12-19 06:42:16 PST.

| Name | State |
| --- | --- |
| `CLOUDFLARE_TOKEN` | unset |
| `CLOUDFLARE_API_TOKEN` | unset |
| `CLOUDFLARE_ACCOUNT_ID` | unset |
| `BRAIN_TOKEN` | unset |
| `GEMINI_API_KEY` | unset |
| `GITHUB_TOKEN` | set |
| `SUPABASE_SERVICE_ROLE_KEY` | unset |
| `OPENROUTER_API_KEY` | unset |
| `WATCH_SOURCE_URL` | unset |
| `WATCH_ACCOUNTS` | unset |

Deploy is blocked until Chenzo saves `CLOUDFLARE_TOKEN`, the required Worker
secrets (`BRAIN_TOKEN`, `GEMINI_API_KEY`, `GITHUB_TOKEN`,
`SUPABASE_SERVICE_ROLE_KEY`) and the watch source (`WATCH_SOURCE_URL` or
`WATCH_ACCOUNTS`) in the block recovery project secrets, and runs
`cloud-brain/schema/brain_memory.sql` once in Supabase project
`cgahfflzotplqsanetbb`. The click order and links are in
[`DEPLOY.md`](DEPLOY.md). Run `npm run brain:preflight` first; it checks the
table and lists every missing name.

## Earlier m158 record (unchanged by m164)

`npm run brain:verify` exit 0 at 2026-12-19T13:39:07Z to 13:39:14Z
(05:39:07 to 05:39:14 PST): 72 tests, 21 mutation rules. Scratch red proofs for
`cloud-brain/test/09-deploy-script.test.ts` (12 tests) ran at
2026-12-19T13:38:49Z / 05:38:49 PST; baseline 12 pass, each break failed, restored
12 pass. Earlier dry run at 2026-12-19T11:22:46Z / 03:22:46 PST with
`CI=true WRANGLER_SEND_METRICS=false` showed the Worker bindings
(`env.BRAIN`, `GITHUB_REPO`, `SUPABASE_URL`, `NTFY_TOPIC`, `NTFY_URL`).
