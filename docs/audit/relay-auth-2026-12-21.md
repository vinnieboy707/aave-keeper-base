# Relay auth verification: honeycomb-relay.chronos707.workers.dev (m246, 2026-12-21)

Read-only check of the live relay auth behaviour at
`https://honeycomb-relay.chronos707.workers.dev`. No deploy, no secret change
and no token value was printed. Calls were made one at a time with a 2 second
pause between calls.

| Item | Value |
| --- | --- |
| Target | `https://honeycomb-relay.chronos707.workers.dev` |
| Repo base | `09b428e` (`fix(m247): FlashLiquidator fault fixes F1-F4 ...`), the newest remote head after fetch |
| Read time | 2026-12-21 (UTC) |
| Secret check | `KEEPER_WEBHOOK_TOKEN` in this chat's project environment and `.env.local` names: **MISSING** |

## Live probe results

| # | Request | Token state | Status code | Body | Verdict |
| --- | --- | --- | --- | --- | --- |
| 1 | `GET /health` | no token | `200` | `{"ok":true}` | PASS |
| 2 | `GET /keeper` | no token | `401` | `{"ok":false,"error":"bad or missing token"}` | PASS |
| 3 | `GET /keeper` | wrong token (`Authorization: Bearer wrong-token-probe-not-real`) | `401` | `{"ok":false,"error":"bad or missing token"}` | PASS |
| 4 | `GET /keeper` | real `KEEPER_WEBHOOK_TOKEN` | not sent | not applicable | SKIPPED, secret MISSING |

Step 4 was skipped on purpose. `KEEPER_WEBHOOK_TOKEN` is not set in this chat's
project. No value was guessed and none was printed.

All three live calls completed with HTTP responses. No call failed.

## Repo worker routes that answer without a token

The only Worker entry in this repository is `cloud-brain/src/worker.ts` (Cloud
Brain). The live relay routes `/`, `/health` and `/keeper` come from
`honeycomb-mcp-server/relay-worker/src/index.js`, which is outside this tree.
`/health` is not in the repo Worker.

Routes in the repo Worker that answer without a caller token, besides `/health`:

| Route | File and line | What it does | Token check |
| --- | --- | --- | --- |
| `GET /` and `GET /status` | `cloud-brain/src/worker.ts:62` | HTML status page | none |
| `GET /api/status` | `cloud-brain/src/worker.ts:67` | JSON status summary | none |
| `GET /api/heartbeat` | `cloud-brain/src/worker.ts:89` | Reads the keeper heartbeat from `KEEPER_KV` | none |
| Unknown path | `cloud-brain/src/worker.ts:128` | Loud `404 NOT_FOUND` JSON refusal | none |

Routes in the repo Worker that require `BRAIN_TOKEN`:

| Route | File and line |
| --- | --- |
| `POST /mcp` | `cloud-brain/src/worker.ts:56-57` |
| `POST /_heartbeat` | `cloud-brain/src/worker.ts:71-72` |
| `POST /_cron` | `cloud-brain/src/worker.ts:94-95` |
| `POST /fix-report` | `cloud-brain/src/worker.ts:111-112` |
| `POST /_lock` | `cloud-brain/src/worker.ts:182` and `188` |

Relay reference module in this repo, `deploy/relay/keeper-webhook.js`:

| Route | File and line | Behaviour |
| --- | --- | --- |
| `/keeper`, non-POST method | `deploy/relay/keeper-webhook.js:190` | Answers `405 method not allowed` before the token check |
| `/keeper`, POST | `deploy/relay/keeper-webhook.js:192-194` | Requires `RELAY_KEEPER_TOKEN`; missing or wrong token is `401 bad or missing token` |

Note: the live relay answered `GET /keeper` without a token with `401`, not
`405`. The live Worker source is external, so the live route checks the token
before the method. The repo reference module returns `405` for non-POST first.

## What still needs Chenzo

| Item | Why it is needed |
| --- | --- |
| `RELAY_KEEPER_TOKEN` as a project secret | Step 4 (positive token check) was skipped because the secret is MISSING. m252 settled the single correct name as `RELAY_KEEPER_TOKEN` for the relay Worker secret and the phone keeper (old keeper fallback: `KEEPER_WEBHOOK_TOKEN`). |
| `CLOUDFLARE_API_TOKEN` as a project secret | `npm run brain:deploy` stays blocked. The deploy is still pending. Never paste the value in chat. |
| `CLOUDFLARE_ACC_ID` as a project secret | Needed by the checked deploy when the token covers more than one Cloudflare account. |
| Confirm the live relay Worker secret | m252 settled the single name as `RELAY_KEEPER_TOKEN` and aligned the repo reference module, keeper primary name and docs. The live Worker source is outside this repository (`honeycomb-mcp-server`); Chenzo must confirm or set the Cloudflare Worker secret `RELAY_KEEPER_TOKEN`. No value was read or changed. |

## Limits

- Step 4 could not be checked without the real token. The positive path of the
  live relay is therefore unverified here.
- The live relay source is external to this repo. The repo route list covers
  only the code in this tree.
- Only `/health` and `/keeper` were probed. The relay `/` route and any other
  live path were not probed.
