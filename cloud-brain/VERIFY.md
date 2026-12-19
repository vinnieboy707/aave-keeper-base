# Cloud Brain verification record

Latest verify read time: 2026-12-19T13:39:14Z / 2026-12-19 05:39:14 PST (America/Los_Angeles).

This record covers the m158 one-step deploy check in `cloud-brain/scripts/deploy-check.ts`
and the watch source refusal. No deploy was run. No key was read or printed.

## `npm run brain:verify` (exit 0)

Ran 2026-12-19T13:39:07Z to 2026-12-19T13:39:14Z (05:39:07 to 05:39:14 PST).

- `brain:typecheck`: `tsc --noEmit -p cloud-brain/tsconfig.json`, no errors.
- `brain:test`: 72 tests, 72 pass, 0 fail, 0 skipped, 0 cancelled.
- `brain:mutation`: 21 rules, every one caught by its test.

```
cloud-brain mutation check OK: 21 rules, every one caught by its test
```

## Repository gates (exit 0)

Same read window 2026-12-19T13:39:07Z to 13:39:14Z (05:39:07 to 05:39:14 PST).

- `npm run check:layout`: `layout OK: root allowlisted, scripts reachable and resolvable, docs linked, README map fresh, names index fresh`.
- `npm run check:docs`: `docs OK: 70 documents, links, anchors, fences, headings, phone commands, deploy rollbacks and npm scripts agree`.
- `npm run check:security`: `security hygiene OK: lockfile integrity, secret permissions, ignore rules, no pasted keys, 7 warning(s)`.

## Scratch red proofs (scratch copy `work/m158-scratch`, restored green)

Read time: 2026-12-19T13:38:49Z / 2026-12-19 05:38:49 PST.
Test file: `cloud-brain/test/09-deploy-script.test.ts` (12 tests).
Baseline in scratch copy: exit 0, 12 pass. Each break below exited 1; the file was
restored after each break.

| Break in scratch copy | Result | Tests that failed |
| --- | --- | --- |
| `missingToken` forced false | exit 1, 9 pass, 3 fail | `CLOUDFLARE_TOKEN` unset; whitespace values; every missing name |
| missing Worker secret push disabled | exit 1, 5 pass, 7 fail | `BRAIN_TOKEN`, `GEMINI_API_KEY`, `GITHUB_TOKEN`, `SUPABASE_SERVICE_ROLE_KEY` unset; whitespace values; every missing name; CLI exit 1 |
| `missingWatchSource` forced false | exit 1, 8 pass, 4 fail | watch source unset; whitespace values; every missing name; CLI exit 1 |
| CLI `process.exit(check.exitCode)` changed to `process.exit(0)` | exit 1, 11 pass, 1 fail | CLI exits 1 test |
| refusal line prints `Object.values(env)` | exit 1, 6 pass, 6 fail | four Worker secret refusals, every missing name, CLI exit 1 (value leak assertions) |

After restore: exit 0, 12 pass, 0 fail.

## `cloud-brain/scripts/deploy-check.ts` in this shell (names only)

Read time: 2026-12-19T13:39:07Z / 2026-12-19 05:39:07 PST. Exit 1, no network call:

```
REFUSED: CLOUDFLARE_TOKEN is not set.
REFUSED: BRAIN_TOKEN is not set.
REFUSED: GEMINI_API_KEY is not set.
REFUSED: SUPABASE_SERVICE_ROLE_KEY is not set.
REFUSED: watch source is not set: set WATCH_SOURCE_URL or WATCH_ACCOUNTS.
REFUSED: deploy stopped before any network call. Fix the missing names in project secrets, then run npm run brain:deploy again.
```

No value was printed. `GITHUB_TOKEN` was set in this shell, so it did not appear.

## Environment check (names only, values not printed)

Checked 2026-12-19T13:39:07Z / 2026-12-19 05:39:07 PST.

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
[`DEPLOY.md`](DEPLOY.md).

## Earlier dry run (unchanged by m158)

Ran 2026-12-19T11:22:46Z / 2026-12-19 03:22:46 PST with
`CI=true WRANGLER_SEND_METRICS=false`.

```
 ⛅️ wrangler 4.176.0
────────────────────
Total Upload: 66.84 KiB / gzip: 17.71 KiB
Your Worker has access to the following bindings:
Binding                                                            Resource
env.BRAIN (BrainState)                                             Durable Object
env.GITHUB_REPO ("vinnieboy707/aave-keeper-base")                  Environment Variable
env.SUPABASE_URL ("https://cgahfflzotplqsanetbb.supabase...")      Environment Variable
env.NTFY_TOPIC ("chenzo-keeper-7f3a91bd")                          Environment Variable
env.NTFY_URL ("https://ntfy.sh")                                   Environment Variable

--dry-run: exiting now.
```
