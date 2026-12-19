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
- Cron trigger `*/15 * * * *` calls the Durable Object `_cron` handler.

## Worker secrets (set in Cloudflare, never in files or chat)

| Secret | Purpose |
| --- | --- |
| `BRAIN_TOKEN` | Bearer token for `/mcp`. Required; missing gives 503 `BRAIN_TOKEN_MISSING`. |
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

Run `schema/brain_memory.sql` once in Supabase project
`cgahfflzotplqsanetbb`. Only `brain_memory` is writable in code. Writes to
`chain_trade_intents`, `fee_ledger`, `council_proposals` and `queue_rows` throw
`MONEY_TABLE_WRITE_REFUSED`.

## Checks

```bash
npm run brain:verify     # typecheck + 40 tests + mutation check
```

`brain:mutation` breaks each rule in `src/` and requires its test to fail.

## Deploy

```bash
cd cloud-brain
npx wrangler deploy
```

Needs `CLOUDFLARE_TOKEN` and the Worker secrets above. The Gemini key must be
added by Chenzo as a Worker secret.
