# Cloud Brain verification record

Read time: 2026-12-19T11:22:33Z / 2026-12-19 03:22:33 PST (America/Los_Angeles).
Commands ran in a clean clone of `vinnieboy707/aave-keeper-base` main with the
Cloud Brain commits applied, after `npm ci --no-audit --no-fund`.

## `npm run brain:verify` (exit 0)

- `brain:typecheck`: `tsc --noEmit -p cloud-brain/tsconfig.json`, no errors.
- `brain:test`: 44 tests, 44 pass, 0 fail, 0 skipped, 0 cancelled.
- `brain:mutation`: 14 rules, every one caught by its test.
  Every mutation was killed by the test named in `scripts/mutation-check.mjs`.

```
cloud-brain mutation check OK: 14 rules, every one caught by its test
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
