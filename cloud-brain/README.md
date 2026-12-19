# Honeycomb Cloud Brain

Always-on Cloudflare Worker MCP server with Durable Object state and one shared
Supabase memory table. It is a sibling Worker to `honeycomb-relay`; the relay
is not touched.

## What it does

| Piece | Where |
| --- | --- |
| MCP core at `/mcp` with bearer auth and loud refusals | `src/auth.ts`, `src/mcp.ts`, `src/tools.ts` |
| Rate-limit fallback writer (Gemini first, then OpenRouter) | `src/gemini.ts` |
| Self-healing fixer (reproduce red, patch, prove green, commit branch) | `src/self-heal.ts`, `scripts/self-heal.ts`, `.github/workflows/self-heal.yml` |
| Foresight engine (predict health 1.00 crossing time, score it) | `src/foresight.ts` |
| Shadow profit ledger (bonus minus gas minus flip, missed profit) | `src/shadow.ts` |
| Shared memory `brain_memory`, de-duplicated; money tables read-only | `src/memory.ts`, `schema/brain_memory.sql` |
| Cron self-wake every 15 minutes + ntfy alerts | `wrangler.toml`, `src/alerts.ts`, `src/worker.ts` |
| Live status page | `GET /` or `GET /status` (`src/status.ts`) |

## API

- `POST /mcp` with `Authorization: Bearer <BRAIN_TOKEN>`: JSON-RPC 2.0 MCP
  (`initialize`, `tools/list`, `tools/call`).
- `GET /` and `GET /status`: public HTML status page.
- `GET /api/status`: JSON status summary.
- `POST /fix-report` (bearer `BRAIN_TOKEN`): record a self-heal fix.
- `POST /_cron` (bearer `BRAIN_TOKEN`): cron tick. Missing secret gives 503
  `BRAIN_TOKEN_MISSING`; missing or wrong bearer gives 401.
- Cron trigger `*/15 * * * *` calls the Durable Object `_cron` handler with
  `BRAIN_TOKEN`.
- Sources and upstream error text are redacted before storage, return, ntfy or
  status output; source fields keep the host only.

## Worker secrets (set in Cloudflare, never in files or chat)

| Secret | Purpose |
| --- | --- |
| `BRAIN_TOKEN` | Bearer token for `/mcp`, `/fix-report` and `/_cron`. Required; missing gives 503 `BRAIN_TOKEN_MISSING`. |
| `GEMINI_API_KEY` | Fallback fix writer. Missing gives 503 `GEMINI_API_KEY_MISSING`. |
| `GITHUB_TOKEN` | Repo reads, workflow dispatch. Missing gives 503 `GITHUB_TOKEN_MISSING`. |
| `SUPABASE_SERVICE_ROLE_KEY` | Shared `brain_memory` writes and read-only money status. Missing is reported as FAILED, local rows are kept. |
| `OPENROUTER_API_KEY` | Optional second fallback provider. |

Vars in `wrangler.toml`: `GITHUB_REPO`, `SUPABASE_URL`, `NTFY_TOPIC`
(`chenzo-keeper-7f3a91bd`), `NTFY_URL`. Watch source: set `WATCH_SOURCE_URL`
(the 95-account watch JSON) or `WATCH_ACCOUNTS` (addresses read from Aave V3
mainnet via `ETH_RPC_URL`). With neither set, every tick reports FAILED, never
zero accounts.

## Shared memory

Run `cloud-brain/schema/brain_memory.sql` once in Supabase project
`cgahfflzotplqsanetbb` (SQL editor). Only `brain_memory` is writable in code.
Writes to `chain_trade_intents`, `fee_ledger`, `council_proposals` and
`queue_rows` throw `MONEY_TABLE_WRITE_REFUSED`.

## Deploy blockers (all must be set before deploy)

1. `CLOUDFLARE_TOKEN` saved in the block recovery project secrets
   (Settings -> Project settings -> Secrets). The checked deploy refuses
   loudly when it is missing or fails the offline `cloudflare-api-token-shape`
   guard.
2. Worker secrets: `GEMINI_API_KEY`, `BRAIN_TOKEN`, `GITHUB_TOKEN`,
   `SUPABASE_SERVICE_ROLE_KEY`. Each must be in the project secrets (the
   deploy uploads it over stdin) or already on the Worker.
   `OPENROUTER_API_KEY` is optional.
3. `cloud-brain/schema/brain_memory.sql` run once in Supabase project
   `cgahfflzotplqsanetbb`.
4. Watch source: set `WATCH_SOURCE_URL` (the 95-account watch JSON) or
   `WATCH_ACCOUNTS` (addresses read from Aave V3 mainnet via `ETH_RPC_URL`,
   default `https://ethereum-rpc.publicnode.com`). With neither set, every
   tick reports FAILED, never zero accounts. The checked deploy refuses
   loudly when it is missing.

The exact click order and links are in [`DEPLOY.md`](DEPLOY.md).

## Preflight (read-only)

```bash
npm run brain:preflight
```

`cloud-brain/scripts/preflight.ts` makes one read-only GET to Supabase table
`public.brain_memory` to check that it exists, and lists every missing secret
name. It prints names only, never values, and writes nothing. A missing table is
reported as `MISSING`; a failed read is reported as `FAILED`, never as missing
or empty. The preflight and shield proofs are in [VERIFY.md](VERIFY.md); the
audit records are [docs/audit/cloud-brain-guards-2026-12-19.md](../docs/audit/cloud-brain-guards-2026-12-19.md),
[docs/audit/cloud-brain-guards-recheck-2026-12-19.md](../docs/audit/cloud-brain-guards-recheck-2026-12-19.md)
and [docs/audit/m161-phone-steps-and-cloud-brain-verify-2026-12-19.md](../docs/audit/m161-phone-steps-and-cloud-brain-verify-2026-12-19.md).

## Checks

```bash
npm run brain:verify     # typecheck + 94 tests + mutation check (27 rules)
npx --yes wrangler@4 deploy --dry-run --config cloud-brain/wrangler.toml --outdir .dry-run
```

`brain:mutation` breaks each rule in `src/` and requires its test to fail.
The latest output is recorded in [`VERIFY.md`](VERIFY.md).

## Deploy

```bash
npm run brain:deploy
```

`npm run brain:deploy` first runs `cloud-brain/scripts/deploy-check.ts`. The
check refuses loudly with exit 1 and one `REFUSED: <NAME> is not set.` line for
each unset name among `CLOUDFLARE_TOKEN`, `GEMINI_API_KEY`, `BRAIN_TOKEN`,
`GITHUB_TOKEN`, `SUPABASE_SERVICE_ROLE_KEY` and the watch source
(`WATCH_SOURCE_URL` or `WATCH_ACCOUNTS`). It also checks the offline shape of
`CLOUDFLARE_TOKEN` with guard `cloudflare-api-token-shape`: 40 alphanumeric
characters, or `cfut_` or `cfat_` followed by 40 alphanumeric characters and
8 hex characters. Any other token is refused before any network call and the
value is never printed. It makes no network call and prints names only, never
values. Run `npm run brain:preflight` first to check the Supabase table and list
every missing name.

The checked deploy then refuses loudly when `CLOUDFLARE_TOKEN` is missing or
malformed or when a required Worker secret (`BRAIN_TOKEN`, `GEMINI_API_KEY`, `GITHUB_TOKEN`,
`SUPABASE_SERVICE_ROLE_KEY`) or watch source is missing both in the project
environment and on the Worker. It uploads secrets from the environment over
stdin, deploys, checks the Worker secret names and watch source again and
checks `/api/status`. It never prints a key: all output is scrubbed before it is
shown.

The exact button order and links are in [`DEPLOY.md`](DEPLOY.md).

The Gemini key must be added by Chenzo as a Worker secret or as a project
secret before the deploy can pass its secret check.
