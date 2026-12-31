<!-- living-doc: doc=webhooks edition=2652eac5fce2 commit=78bf7e67 date=2026-12-31 -->
# Webhooks — senders, receivers, events, payloads and who it alerts

Purpose: List each webhook sender, receiver, event name, payload shape and who gets alerted, read from the keeper, relay and Cloud Brain code.

Edition: commit 78bf7e67 | date 2026-12-31 | edition 2652eac5fce2

## Keeper to relay (`POST /keeper`)

**What this means:** This section records facts read from this build so a reader can check them without opening code.

- Sender: `src/webhook.ts` on the keeper host (`notifyKeeper`, `createKeeperWebhook`, `webhookConfigFromEnv`).
- Receiver: relay Worker route `/keeper` in `deploy/relay/keeper-webhook.js`.
- Auth: `Authorization: Bearer <token>`; token from `RELAY_KEEPER_TOKEN` or `KEEPER_WEBHOOK_TOKEN`; URL from `KEEPER_WEBHOOK_URL`.
- Event names accepted by sender and receiver:

| Event | Loud on relay |
| --- | --- |
| `liquidation_found` | no |
| `optimal_range` | yes |
| `health_warning` | yes |
| `liquidation_sent` | yes |
| `send_refused` | yes |
| `revert` | yes |
| `gas_problem` | yes |
| `balance_problem` | yes |
| `health_read_failed` | yes |
| `keeper_down` | yes |
| `keeper_restart` | no |

- Receiver event list: `liquidation_found`, `optimal_range`, `health_warning`, `liquidation_sent`, `send_refused`, `revert`, `gas_problem`, `balance_problem`, `health_read_failed`, `keeper_down`, `keeper_restart`.
- Payload: JSON object with `event` (one of the names above), optional `text`, optional `key`, and optional extra fields. Sender event fields are `kind` mapped to `event`, `subject`, `detail`, and optional `health` fields spread into the body. Any action field (`action`, `send`, `sign`, `calldata`, `tx`, `privateKey`, `mnemonic`, `secret`, `allowance`, `approve`, and others in both files) is refused with HTTP 400, never stripped and sent.
- Limits: sender dedupe 600,000 ms, max 20 per hour, timeout 2,500 ms, message max 300 characters; relay dedupe 1 hour, max 60 per hour, text max 400 characters.
- Who it alerts: relay pushes to ntfy at `https://ntfy.sh/<NTFY_TOPIC>` when `NTFY_TOPIC` is set; loud events use high priority and tag `rotating_light`. Missing topic returns `pushed: off`, never a silent success.

## Relay inbound webhooks

**What this means:** This section records facts read from this build so a reader can check them without opening code.

| Route | Sender / purpose | Events | Payload | Alerts |
| --- | --- | --- | --- | --- |
| `POST /keeper` | keeper (`src/webhook.ts`) to phone | see event table above | `{event, text, key}` plus harmless detail fields | ntfy push to `NTFY_TOPIC` |
| `POST /agent` | agent webhook receiver (report-only) | `agent.message`, `block.heartbeat`, `arb.opportunity`, `arb.failure`, `queue.unread`, `error.recorded` | validated agent.message envelope; action fields refused | none (returns recipients; logs/sends nothing) |
| `POST /price` | price event receiver (report-only) | source in `aave-oracle`, `chainlink`, `venue-pool`, `price-api`, `supabase-relay` | {source, chain, block, readAtUtc, prices[] positive integers}; zero price refused | none |
| `GET /errors` | read-only error query (`?since=<ISO>`) | none (query route) | returns rows from `public.error_log` (fallback `public.cell_log`) | none |
| `GET /status` | health check | none | `{ok, service, route, readOnly, routes}` | none |

## Cloud Brain alerts and heartbeat webhook

**What this means:** This section records facts read from this build so a reader can check them without opening code.

- Cloud Brain outbound alerts: `cloud-brain/src/alerts.ts` (`sendNtfy`) posts to `${NTFY_URL}/${NTFY_TOPIC}`. Defaults: `https://ntfy.sh` and topic from `cloud-brain/wrangler.toml` (`NTFY_TOPIC`). A failed POST is FAILED or REFUSED loudly.
- Keeper heartbeat receiver: `POST /_heartbeat` in `cloud-brain/src/worker.ts` (auth `Bearer BRAIN_TOKEN`) writes the keeper heartbeat to KV; cron checks it every 5 minutes and alerts through ntfy when stale (dead-man alert within 10 minutes).
- Who it alerts: the phone topic `chenzo-keeper-7f3a91bd` by default (topic name only, no token).
