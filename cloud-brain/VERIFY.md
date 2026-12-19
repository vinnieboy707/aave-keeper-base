# Cloud Brain verification record

Latest verify read time: 2026-12-19T13:18:47Z / 2026-12-19 05:18:47 PST (America/Los_Angeles).

This record covers the guard fixes in commit `477990b`. The deploy dry-run and
environment table lower on this page were recorded earlier on the same day
(2026-12-19T11:22:33Z–11:22:46Z / 03:22:33–03:22:46 PST); no deploy was run for
the guard fixes.

## `npm run brain:verify` (exit 0)

- `brain:typecheck`: `tsc --noEmit -p cloud-brain/tsconfig.json`, no errors.
- `brain:test`: 57 tests, 57 pass, 0 fail, 0 skipped, 0 cancelled.
- `brain:mutation`: 19 rules, every one caught by its test.
  Every mutation was killed by the test named in `scripts/mutation-check.mjs`.

```
cloud-brain mutation check OK: 19 rules, every one caught by its test
```

## `npx --yes wrangler@4 deploy --dry-run --config cloud-brain/wrangler.toml --outdir .dry-run` (exit 0)

Ran 2026-12-19T11:22:46Z / 2026-12-19 03:22:46 PST with
`CI=true WRANGLER_SEND_METRICS=false`. No upload, no key needed.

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

## Environment check (names only, values not printed)

Checked 2026-12-19T11:22:33Z / 2026-12-19 03:22:33 PST.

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

Deploy is blocked until Chenzo saves `CLOUDFLARE_TOKEN` and the required Worker
secrets (`BRAIN_TOKEN`, `GEMINI_API_KEY`, `GITHUB_TOKEN`,
`SUPABASE_SERVICE_ROLE_KEY`) in the block recovery project secrets or on the
Worker. `cloud-brain/schema/brain_memory.sql` must be run once in Supabase
project `cgahfflzotplqsanetbb`, and the watch source must be set
(`WATCH_SOURCE_URL` or `WATCH_ACCOUNTS` with optional `ETH_RPC_URL`).

Source: commands above run on the clean-clone tree at read time.
