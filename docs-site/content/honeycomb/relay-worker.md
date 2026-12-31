## What the relay is

The Cloudflare relay Worker is in `relay-worker/` in the honeycomb-mcp-server repository. It receives keeper webhook events, de-duplicates them, applies a flood limit and pushes alerts to a phone topic. It never signs or sends a chain transaction. (Source: `vinnieboy707/honeycomb-mcp-server` `README.md`, `docs/WEBHOOKS-RELAY.md`, `relay-worker/README.md`, read 2026-12-25 22:06 PST.)

The keeper side in aave-keeper-base is documented in `docs/WEBHOOKS.md`: 11 report-only events, a token check, de-duplication and a flood limit. (Source: `docs/WEBHOOKS.md` in aave-keeper-base, read 2026-12-25 22:06 PST.)

## Routes and crons

The relay Worker has its own gate, rules, cron schedule, KV key map and deploy steps. A live unauthenticated probe on 2026-12-30 17:46-17:53 PST confirmed `GET /health` returns HTTP 200 and `GET /keeper`, `POST /keeper`, `GET /keeper/history`, and `GET /notes` are live and auth-gated (HTTP 401 without token), while `GET /errors`, `GET/POST /price`, and `GET/POST /agent` still return HTTP 404 until the owner deploys the updated Worker. (Source: `docs/SHARED-LEDGER.md`, `docs/WEBHOOKS.md`, live relay probe 2026-12-30 17:46-17:53 PST.)

The worker's generated route list and wrangler bindings are in `relay-worker/README.md` and `relay-worker/wrangler.toml`. Deploy and rollback steps are in `docs/DEPLOY.md`, `docs/RELAY-DEPLOY-ROLLBACK.md` and `relay-worker/POLICY.md`. (Source: `honeycomb-mcp-server` `docs/INDEX.md`, read 2026-12-25 22:06 PST.)

## Keeper webhook details

`docs/WEBHOOKS-RELAY.md` covers keeper webhook event kinds, HMAC, de-duplication, retries, history, replay and pause. The relay policy file names the gates before a deploy. (Source: `honeycomb-mcp-server` `docs/INDEX.md`, read 2026-12-25 22:06 PST.)

## Trade intents

`docs/TRADE-INTENT-EXECUTOR.md` covers the read-only trade intent rules and caps. There is no sign or send path in that document. (Source: `honeycomb-mcp-server` `docs/INDEX.md`, read 2026-12-25 22:06 PST.)

## Deploy and rollback

The one-line deploy command is in `docs/RELAY-LIVE-VS-MAIN.md`, with a `--dry-run` mode in `docs/DEPLOY.md`. This docs task did not deploy the relay, did not use a token and did not call any relay route. (Source: `honeycomb-mcp-server` `docs/INDEX.md`, `README.md`, read 2026-12-25 22:06 PST.)
