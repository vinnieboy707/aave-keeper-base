# Cloudflare 10 products: research and build plan for Chenzo

**Status: PLAN ONLY. Nothing in this document is built, deployed or changed. Wait for Chenzo's approval before any build step.**
**Research date and time zone: 2026-12-20, 11:21 to 11:28 PST (America/Los_Angeles).** Each number below states the exact time its sources were read.

## Scope and method

- Read-only research. No money moved, no key read, no deploy, no live Supabase write, no code change.
- Only official Cloudflare sources are listed: `developers.cloudflare.com` docs pages (fetched as Markdown through each section's `llms.txt` index and the `.well-known/search` endpoint), plus the official Cloudflare pricing pages at `www.cloudflare.com/plans/`.
- Five sources per number, listed at the end of each number with the page title and full URL. Limits and prices below come from those listed pages. Where a page does not state a number, this document says "not stated".
- Live read-only probes at 2026-12-20 11:25:07 PST: `GET https://honeycomb-relay.chronos707.workers.dev/keeper` without a token returned HTTP `401` with body `{"ok":false,"error":"bad or missing token"}` (relay is live). `GET https://honeycomb-cloud-brain.chronos707.workers.dev/api/status` returned HTTP `404` with `error code: 1042` (Cloud Brain is not serving at that hostname at that time).
- Repo facts come from the current tree after merging `main` at `5511eae` (which contains `7ddbb29`). The repo files that answer "what exists today" are `cloud-brain/wrangler.toml`, `cloud-brain/src/worker.ts`, `cloud-brain/src/gemini.ts`, `cloud-brain/README.md`, `docs/WEBHOOKS.md`, `docs/FREEBUFF-CLI.md` and `docs/skills/CLOUD-RESOURCES.md`.
- No secret value appears below. Secret names only. The KV namespace ID is an identifier already published in `docs/skills/CLOUD-RESOURCES.md`.

## The system this plan is for

| Piece | What it is today |
| --- | --- |
| Mainnet keeper | Runs live on the laptop `vdizzle`, commit `7ddbb29`, mainnet chain 1, operator `0x7e0E77002DDb8482707086F9e3d97c8F9cd1350f`, owner `0xbdf5cC5F73e81E5BE2d495f04BAc1A864372407a` |
| Cloudflare relay Worker | `https://honeycomb-relay.chronos707.workers.dev` (`POST /keeper` live, Worker version `79c87355` per `docs/WEBHOOKS.md`; hourly cron recorded in `docs/skills/CLOUD-RESOURCES.md`) |
| Cloud Brain Worker | `https://honeycomb-cloud-brain.chronos707.workers.dev` (source in `cloud-brain/`; not serving at 11:25:07 PST) |
| Shared ledger and queue | Supabase project `cgahfflzotplqsanetbb`; 1386-row queue |
| Mindstate MCP server | Honeycomb MCP on `vdizzle` port 8080; public tunnel URL kept in Chenzo's assistant folder (not in the repo) |
| Cloud Brain fallback today | Gemini first, then OpenRouter (`cloud-brain/src/gemini.ts`, `cloud-brain/README.md`) |

## 1. Cloudflare Tunnels (cloudflared)

**Read time: 2026-12-20, 11:22 PST.**

- **What it does, in one sentence:** `cloudflared` runs on `vdizzle` and makes an outbound-only link to Cloudflare, so people and Workers can reach the mindstate server on port 8080 through a public hostname with no open inbound port.
- **Free plan limits:** "Available on all plans" (https://developers.cloudflare.com/tunnel/). Each tunnel keeps four outbound connections to at least two Cloudflare data centers; up to 25 replicas (100 connections) per tunnel (https://developers.cloudflare.com/tunnel/configuration/). The Zero Trust Free plan has a 50-user limit (https://www.cloudflare.com/plans/sase-zero-trust/). A domain on Cloudflare is required to publish an application (https://developers.cloudflare.com/tunnel/get-started/). A free cap on the number of tunnels is not stated on these pages.
- **Paid price if free tier is passed:** Zero Trust Pay-as-you-go is $7 per user per month with no user limit; Contract is custom annual price per user (https://www.cloudflare.com/plans/sase-zero-trust/). The tunnel ("Application Connector Software") is included on all three Zero Trust plans (same URL).
- **Benefit to Chenzo's system:** Today the mindstate MCP on `vdizzle:8080` is reached through a tunnel URL kept in the assistant folder, but the repo itself records no tunnel hostname and `.agents/mcp.json` lists only `honeycomb-cloud-brain` (`docs/FREEBUFF-CLI.md:138`, `docs/skills/CLOUD-RESOURCES.md:42-45`). A managed tunnel with an Access wall (number 9) lets the assistant and Workers reach mindstate from anywhere while the laptop stays closed to inbound traffic, and it lets the keeper's own host be reached without opening a router port.
- **Money:** No direct revenue; value is remote access to the mindstate server and a safe base for any future Worker-to-laptop call. Cost added: $0 on the free plan; no per-tunnel price is stated.
- **How close:** Partly there. A public tunnel URL exists in Chenzo's assistant folder and the repo says so, but the URL is not recorded in this tree and the repo's MCP config does not wire mindstate. **Smallest next step:** in the Cloudflare dashboard go to Networking > Tunnels and point one public hostname at `http://localhost:8080` (or run the existing tunnel on `vdizzle`), then put that URL into the private `~/.agents/mcp.json` outside the repo. No code change in this repo.

**Sources (5):**

1. Cloudflare Tunnel — https://developers.cloudflare.com/tunnel/
2. Get started — https://developers.cloudflare.com/tunnel/get-started/
3. Configuration (replicas and high availability) — https://developers.cloudflare.com/tunnel/configuration/
4. Cloudflare Tunnel for Zero Trust (Cloudflare One docs) — https://developers.cloudflare.com/cloudflare-one/networks/connectors/cloudflare-tunnel/
5. Cloudflare SASE / Zero Trust Pricing — https://www.cloudflare.com/plans/sase-zero-trust/

## 2. Workers KV

**Read time: 2026-12-20, 11:22 PST.**

- **What it does, in one sentence:** Workers KV is a global key-value store that a Worker can read and write, so one small key can hold the keeper's latest heartbeat and last-known state for any Worker or dashboard to read.
- **Free plan limits:** 100,000 reads per day, 1,000 writes per day, 1,000 deletes per day, 1,000 list requests per day, 1 GB stored per account and per namespace, 1,000 namespaces per account; 1 write per second to the same key; key size 512 bytes; value size 25 MiB; key metadata 1024 bytes (https://developers.cloudflare.com/kv/platform/limits/ and https://developers.cloudflare.com/kv/platform/pricing/). Daily limits reset at 00:00 UTC; exceeding any one fails further operations of that type with an error (https://developers.cloudflare.com/kv/platform/pricing/).
- **Paid price if free tier is passed:** Workers Paid plan minimum $5 per month per account (https://developers.cloudflare.com/workers/platform/pricing/). On Paid: 10 million reads per month included then $0.50 per million; 1 million writes per month included then $5.00 per million; 1 million deletes per month then $5.00 per million; 1 million list requests per month then $5.00 per million; 1 GB stored included then $0.50 per GB-month; first 1,000 namespaces included then $0.10 per namespace per month (https://developers.cloudflare.com/kv/platform/pricing/).
- **Benefit to Chenzo's system:** The keeper already writes `state/keeper-heartbeat.json` locally at most every 5 seconds and has a 6-hour "keeper alive" alert (docs/WEBHOOKS.md). A KV key such as `keeper:heartbeat` and `keeper:last_state` gives the relay or Cloud Brain a cheap, global place to read the last heartbeat without touching Supabase. The free write budget matters: a 5-second write is 17,280 writes per day and exceeds the 1,000/day free writes. A 2-minute cadence is 720 writes per day and fits; a 60-second cadence is 1,440 per day and does not fit.
- **Money:** No direct revenue; value is detecting a stale or dead keeper between the 6-hour alive alerts, which protects trading uptime. Cost added: $0 inside the free limits above; a Worker write loop faster than about 72 seconds per write will hit the 1,000/day free cap or push the account to Workers Paid $5/month plus $5.00 per million extra writes.
- **How close:** Partly there. Namespace `2974d33f0a2046e7b26d4fc2d3991939` already exists on the account (`docs/skills/CLOUD-RESOURCES.md:38-40`), but `cloud-brain/wrangler.toml` has no KV binding and no repo code reads or writes KV. **Smallest next step:** add a `[[kv_namespaces]]` binding for that namespace to `cloud-brain/wrangler.toml`, then add one heartbeat write and one read path with a test before any deploy.

**Sources (5):**

1. Cloudflare Workers KV — https://developers.cloudflare.com/kv/
2. Limits — https://developers.cloudflare.com/kv/platform/limits/
3. Pricing — https://developers.cloudflare.com/kv/platform/pricing/
4. How KV works — https://developers.cloudflare.com/kv/concepts/how-kv-works/
5. Get started — https://developers.cloudflare.com/kv/get-started/

## 3. Cron Triggers

**Read time: 2026-12-20, 11:22 PST.**

- **What it does, in one sentence:** A Cron Trigger runs a Worker's `scheduled()` handler on a fixed UTC schedule, like an alarm clock in the cloud, so heartbeat checks and the hourly relay do not depend on the laptop being awake.
- **Free plan limits:** 5 Cron Triggers per account on Workers Free (paid: 1,000) (https://developers.cloudflare.com/workers/platform/limits/). Workers Free allows 100,000 requests per day and 10 milliseconds of CPU time per invocation (https://developers.cloudflare.com/workers/platform/limits/ and https://developers.cloudflare.com/workers/platform/pricing/). Scheduled invocations have a 15-minute wall-time limit (https://developers.cloudflare.com/queues/platform/limits/, wall-time table). Cron Triggers execute on UTC time and changes can take up to 15 minutes to propagate (https://developers.cloudflare.com/workers/configuration/cron-triggers/).
- **Paid price if free tier is passed:** Workers Paid minimum $5 per month per account; then 10 million requests per month included and $0.30 per additional million, 30 million CPU milliseconds included and $0.02 per additional million CPU milliseconds; max 5 minutes CPU per invocation (default 30 seconds) and max 15 minutes CPU per Cron Trigger invocation for intervals of 1 hour or more (https://developers.cloudflare.com/workers/platform/pricing/).
- **Benefit to Chenzo's system:** The relay already has an hourly cron recorded in `docs/skills/CLOUD-RESOURCES.md`, and the Cloud Brain Worker already declares `crons = ["*/15 * * * *"]` in `cloud-brain/wrangler.toml` with a `scheduled()` handler in `cloud-brain/src/worker.ts`. That is 96 ticks per day, well inside 100,000 requests per day. A scheduled tick can read the KV heartbeat (number 2), alert when the keeper beat is stale, and run the hourly relay check while `vdizzle` sleeps. It does not and must not sign or send anything.
- **Money:** No direct revenue; value is catching a stopped keeper and missed hourly work without relying on the laptop, which protects liquidation uptime. Cost added: $0 on Workers Free at 96 ticks per day and 10 ms CPU per tick; starts costing only if the account passes 100,000 requests per day (or 5 cron triggers) and moves to Workers Paid at $5/month.
- **How close:** Already live for the relay's hourly cron; the Cloud Brain cron is written in the repo but the Worker is not serving (`GET /api/status` returned 404 at 11:25:07 PST). The repo also records deploy blockers for Cloud Brain: `CLOUDFLARE_TOKEN` in project secrets, Worker secrets `BRAIN_TOKEN`, `GEMINI_API_KEY`, `GITHUB_TOKEN`, `SUPABASE_SERVICE_ROLE_KEY`, and a watch source (`WATCH_SOURCE_URL` or `WATCH_ACCOUNTS`) (`cloud-brain/README.md`). **Smallest next step:** run `npm run brain:preflight` (read-only) to list the missing secret names and check the Supabase `brain_memory` table, then clear the named blockers in a later approved step.

**Sources (5):**

1. Cron Triggers — https://developers.cloudflare.com/workers/configuration/cron-triggers/
2. Scheduled Handler — https://developers.cloudflare.com/workers/runtime-apis/handlers/scheduled/
3. Workers limits — https://developers.cloudflare.com/workers/platform/limits/
4. Workers pricing — https://developers.cloudflare.com/workers/platform/pricing/
5. Cron Trigger example — https://developers.cloudflare.com/workers/examples/cron-trigger/

## 4. Durable Objects

**Read time: 2026-12-20, 11:23 PST.**

- **What it does, in one sentence:** A Durable Object is one always-addressable Worker instance with its own storage and alarms, so it can hold a single lock or coordinator record that every caller must pass through, one at a time.
- **Free plan limits:** Durable Objects are available on Workers Free with the SQLite storage backend only. Free: 100,000 requests per day, 13,000 GB-seconds of duration per day, 5 million SQL rows read per day, 100,000 SQL rows written per day, 5 GB total SQL stored data; 100 Durable Object classes per account (https://developers.cloudflare.com/durable-objects/platform/pricing/ and https://developers.cloudflare.com/durable-objects/platform/limits/). Limits reset at 00:00 UTC; exceeding one can fail further operations with an error (https://developers.cloudflare.com/durable-objects/platform/pricing/). Each `setAlarm()` counts as one row written; one alarm can be scheduled per object at a time, alarms have at-least-once execution with up to 6 retries using exponential backoff from 2 seconds (https://developers.cloudflare.com/durable-objects/api/alarms/ and pricing page).
- **Paid price if free tier is passed:** Workers Paid plan minimum $5 per month per account. On Paid: 1 million requests per month included then $0.15 per million; 400,000 GB-seconds per month included then $12.50 per million GB-seconds; SQL rows read first 25 billion per month included then $0.001 per million rows; SQL rows written first 50 million per month included then $1.00 per million rows; SQL storage 5 GB-month included then $0.20 per GB-month (https://developers.cloudflare.com/durable-objects/platform/pricing/). Key-value-backed objects are Workers Paid only and not available to new free-plan classes (same URL).
- **Benefit to Chenzo's system:** The Cloud Brain Worker already declares one Durable Object, `BrainState`, on `cloud-brain/wrangler.toml` (`[[durable_objects.bindings]] name = "BRAIN"`), with a SQLite migration. It has no alarm and no lock today. A keeper coordinator object can hold a "send in progress / last send" lock and a scheduled alarm, so two paths (for example a price hook and a sweep) cannot both believe they own the same send, and the coordinator can wake itself without a Cron Trigger. This is the closest product here to protecting the first real send.
- **Money:** No direct revenue; value is preventing double sends and race conditions in the keeper's money path, which protects capital and uptime. Cost added: $0 on the free allowances; the current 96-tick-per-day style usage is far below 100,000 requests per day and 100,000 rows written per day.
- **How close:** Partly there. The class `BrainState` and the binding exist in `cloud-brain/wrangler.toml` and `cloud-brain/src/worker.ts:84`, but the Worker is not serving (404 at 11:25:07 PST), there is no `alarm()` handler and no `setAlarm()` call in `cloud-brain/src`. **Smallest next step:** add an `alarm()` handler and `setAlarm()` lock methods to `BrainState` in `cloud-brain/src/worker.ts` with one test in `cloud-brain/test/`, then deploy only after Chenzo's approval and the Cloud Brain secret blockers are cleared.

**Sources (5):**

1. Cloudflare Durable Objects — https://developers.cloudflare.com/durable-objects/
2. Pricing — https://developers.cloudflare.com/durable-objects/platform/pricing/
3. Limits — https://developers.cloudflare.com/durable-objects/platform/limits/
4. Alarms — https://developers.cloudflare.com/durable-objects/api/alarms/
5. Get started — https://developers.cloudflare.com/durable-objects/get-started/

## 5. Workers AI

**Read time: 2026-12-20, 11:23 PST.**

- **What it does, in one sentence:** Workers AI runs hosted AI models on Cloudflare's network from a Worker binding, so a Worker can ask a model a question without calling Gemini or OpenRouter.
- **Free plan limits:** 10,000 Neurons per day at no charge (resets daily at 00:00 UTC); on Workers Free, usage above that is not available and the account must upgrade to Workers Paid (https://developers.cloudflare.com/workers-ai/platform/pricing/). Default rate limits by task: text generation 300 requests per minute unless the model requires Workers Paid, text embeddings 3,000 per minute, summarization 1,500 per minute, automatic speech recognition 720 per minute (https://developers.cloudflare.com/workers-ai/platform/limits/). Some models (listed on the pricing page, for example `@cf/deepseek-ai/deepseek-v4-flash-0731` and `@cf/moonshotai/kimi-k2.6`) require a paid billing method (https://developers.cloudflare.com/workers-ai/platform/pricing/). The catalog lists 50+ open-source models (https://developers.cloudflare.com/workers-ai/).
- **Paid price if free tier is passed:** Workers Paid plan minimum $5 per month, then $0.011 per 1,000 Neurons above the 10,000 Neurons per day free allocation (https://developers.cloudflare.com/workers-ai/platform/pricing/). Example listed prices: `@cf/meta/llama-3.1-8b-instruct-fp8-fast` at $0.045 per million input tokens and $0.384 per million output tokens; `@cf/meta/llama-3.3-70b-instruct-fp8-fast` at $0.293 per million input tokens and $2.253 per million output tokens (same URL).
- **Benefit to Chenzo's system:** Cloud Brain today uses Gemini first and OpenRouter second (`cloud-brain/src/gemini.ts`, `cloud-brain/README.md`), and the account already has Workers AI available (`docs/skills/CLOUD-RESOURCES.md`). Adding a Workers AI call as the third fallback keeps the brain's self-heal writer and status tools answering when both external providers rate-limit or reject a key. It does not touch the keeper's send path.
- **Money:** No direct revenue; value is keeping the Cloud Brain fix-writer and analysis available when Gemini and OpenRouter are rate limited. Cost added: $0 inside 10,000 Neurons per day; above that the account needs Workers Paid ($5/month) and $0.011 per 1,000 Neurons, with listed model token rates.
- **How close:** Not started. No `[ai]` binding in `cloud-brain/wrangler.toml`, no Workers AI call in `cloud-brain/src`. **Smallest next step:** add the `[ai] binding = "AI"` block to `cloud-brain/wrangler.toml` and call it in `cloud-brain/src/gemini.ts` only after the Gemini and OpenRouter paths fail, with a test that proves the fallback order.

**Sources (5):**

1. Cloudflare Workers AI — https://developers.cloudflare.com/workers-ai/
2. Pricing — https://developers.cloudflare.com/workers-ai/platform/pricing/
3. Limits — https://developers.cloudflare.com/workers-ai/platform/limits/
4. Models — https://developers.cloudflare.com/workers-ai/models/
5. Get started — https://developers.cloudflare.com/workers-ai/get-started/

## 6. R2 with the S3 API

**Read time: 2026-12-20, 11:24 PST.**

- **What it does, in one sentence:** R2 is object storage with an S3-compatible API and no egress charge, so the keeper can copy its logs and audit trail to off-host storage with ordinary S3 tools.
- **Free plan limits:** 10 GB-month storage per month, 1 million Class A operations per month, 10 million Class B operations per month, and free egress; the free tier applies to Standard storage only, not Infrequent Access (https://developers.cloudflare.com/r2/pricing/). Object size limit is 5 TiB less 5 GiB (4.995 TiB); upload size 5 GiB per request (4.995 GiB); first 100,000 buckets included (https://developers.cloudflare.com/r2/platform/limits/ and pricing page).
- **Paid price if free tier is passed:** Standard storage $0.015 per GB-month today for existing pay-as-you-go subscriptions; the page states a change: new pay-as-you-go subscriptions on or after January 1, 2027 pay $0.0185 per GB-month, and existing subscriptions keep $0.015 until March 15, 2027 then move to $0.0185. Class A operations $4.50 per million requests; Class B operations $0.36 per million requests; egress free; buckets beyond 100,000 at $0.10 per bucket per month (https://developers.cloudflare.com/r2/pricing/). Infrequent Access storage is $0.01 per GB-month with $9.00 per million Class A, $0.90 per million Class B and $0.01 per GB data retrieval (same URL).
- **Benefit to Chenzo's system:** The repo keeps `logs/audit.jsonl` as a hash-chained trail and `docs/INDEX.md` says "Ship copies of logs/ off the host" because the chain cannot prove the file still exists. R2 gives that off-host copy with no egress bill, and can also hold the 1386-row queue exports and brain state snapshots. Chenzo already created R2 keys, so the account side is ready; the repo has no R2 binding or S3 upload code yet.
- **Money:** No direct revenue; value is audit evidence that survives loss of `vdizzle`, plus cheap off-host storage for ledger and queue exports. Cost added: $0 inside 10 GB-month and the operation allowances; above that the Standard rates on https://developers.cloudflare.com/r2/pricing/ apply (for example $0.0185 per GB-month for new subscriptions from January 1, 2027).
- **How close:** Partly there. R2 is available on the account (`docs/skills/CLOUD-RESOURCES.md`), and Chenzo created R2 keys; no bucket binding, script or upload exists in this repo. **Smallest next step:** create the bucket in the Cloudflare dashboard and add an upload path for `logs/audit.jsonl`, for example a script that uses the S3 API with the existing R2 keys kept in the secret store, with a read-back check.

**Sources (5):**

1. Cloudflare R2 — https://developers.cloudflare.com/r2/
2. Pricing — https://developers.cloudflare.com/r2/pricing/
3. Limits — https://developers.cloudflare.com/r2/platform/limits/
4. S3 API — https://developers.cloudflare.com/r2/api/s3/api/
5. Get started with S3 — https://developers.cloudflare.com/r2/get-started/s3/

## 7. Browser Rendering (Browser Run)

**Read time: 2026-12-20, 11:24 PST.**

- **What it does, in one sentence:** Browser Run (formerly Browser Rendering) runs headless Chrome on Cloudflare's network and can open a page, run scripts and return Markdown, HTML, links or a screenshot, which helps read sites that have no API.
- **Free plan limits:** Workers Free: 10 minutes of browser hours per day, 3 concurrent browsers per account (Browser Sessions only), 1 new browser instance every 20 seconds, 60-second browser timeout, Quick Actions total requests 1 every 10 seconds; `/crawl` is 5 jobs per day with at most 100 pages per crawl (https://developers.cloudflare.com/browser-run/limits/). Default inactive session timeout is one minute and can be raised to 20 minutes with `keep_alive` (same URL).
- **Paid price if free tier is passed:** Workers Paid plan minimum $5 per month. Browser hours: 10 hours per month included, then $0.09 per additional hour; concurrent browsers (Browser Sessions only): 10 averaged monthly included, then $2.00 per additional browser (https://developers.cloudflare.com/browser-run/pricing/). Paid limits: 200 concurrent browsers per account, 3 new instances per second, 30 Quick Actions requests per second (https://developers.cloudflare.com/browser-run/limits/).
- **Benefit to Chenzo's system:** A possible new data source (dealer stock, county records), but none of the live pieces needs it today: the mainnet keeper reads Aave and Uniswap on chain, the relay pushes ntfy alerts, Cloud Brain reads the watch list and Supabase, and mindstate is an MCP server. The 10-minute-per-day free allowance is small for scheduled scraping. **Plain answer: skip for now.** It does not help the keeper, relay, Cloud Brain, ledger queue or mindstate.
- **Money:** No direct revenue; no dollar figure is stated on Cloudflare pages for what scraped data would earn. It adds cost if used beyond 10 minutes per day (then Workers Paid plus $0.09 per hour above 10 hours per month).
- **How close:** Not started. No Browser Run binding or code in this repo. **Smallest next step (only if Chenzo later approves a scraping use):** add a Browser Run binding to a separate Worker's Wrangler config and call the `/markdown` Quick Action for one page, keeping under 10 minutes per day.

**Sources (5):**

1. Browser Run — https://developers.cloudflare.com/browser-run/
2. Pricing — https://developers.cloudflare.com/browser-run/pricing/
3. Limits — https://developers.cloudflare.com/browser-run/limits/
4. Get started — https://developers.cloudflare.com/browser-run/get-started/
5. Deploy a Browser Run Worker — https://developers.cloudflare.com/browser-run/how-to/deploy-worker/

## 8. Email Workers and Email Routing

**Read time: 2026-12-20, 11:24 PST.**

- **What it does, in one sentence:** Email Routing receives mail on a domain and hands each message to a Worker, and a Worker with the `send_email` binding can send mail, which gives alerts a second channel beside ntfy.
- **Free plan limits:** Phone-like limits on the docs pages: Workers Free supports Email Routing (inbound) with unlimited inbound emails, and Email Sending only to verified destination addresses; routing rules 200 per domain, destination addresses 200 per account (shared across all domains), domains per zone 30, message size 25 MiB, up to 100 reply `References` entries (https://developers.cloudflare.com/email-service/platform/pricing/ and https://developers.cloudflare.com/email-service/platform/limits/). Workers that handle incoming email count toward the standard Workers CPU and memory limits; on Workers Free, complex handlers can fail with `EXCEEDED_CPU` (https://developers.cloudflare.com/email-service/platform/limits/). Daily sending limits for non-verified recipients start conservatively and scale with account standing; sends to verified destination addresses do not count toward the daily sending limit (same URL).
- **Paid price if free tier is passed:** Email Routing inbound is unlimited on both Workers Free and Workers Paid; Email Sending on Workers Paid includes 3,000 outbound emails per month then $0.35 per 1,000 emails, and sending to any recipient requires Workers Paid (https://developers.cloudflare.com/email-service/platform/pricing/). Email Routing Workers are billed under Workers pricing, minimum $5 per month for Workers Paid (same URL; https://developers.cloudflare.com/workers/platform/pricing/).
- **Benefit to Chenzo's system:** Alerts already go from the keeper to the relay and then to the host ntfy topic (`ALERT_NTFY_TOPIC`); `src/alerts.ts` also supports a webhook and Telegram (`docs/WEBHOOKS.md`, repo README). Email would add a third channel but does not improve trading or fill a current gap. **Plain answer: skip for now** unless Chenzo wants an email copy of alerts as backup.
- **Money:** No direct revenue; value is a backup alert channel. Cost added: $0 for inbound routing and verified-address sends; outbound to arbitrary recipients needs Workers Paid and then $0.35 per 1,000 emails after 3,000 per month.
- **How close:** Not started. No email routing rule, Worker handler or `send_email` binding exists in this repo. **Smallest next step (only if approved):** in the Cloudflare dashboard enable Email Routing for the domain, add one verified destination address, and route one address to a Worker that forwards to it.

**Sources (5):**

1. Cloudflare Email Service — https://developers.cloudflare.com/email-service/
2. Limits — https://developers.cloudflare.com/email-service/platform/limits/
3. Pricing — https://developers.cloudflare.com/email-service/platform/pricing/
4. Email handler (Workers API, route emails) — https://developers.cloudflare.com/email-service/api/route-emails/email-handler/
5. Email Sending Workers API — https://developers.cloudflare.com/email-service/api/send-emails/workers-api/

## 9. Zero Trust Access with service tokens

**Read time: 2026-12-20, 11:24 PST.**

- **What it does, in one sentence:** Cloudflare Access puts a login or token check in front of a tunnel hostname, and a service token (Client ID plus Client Secret) lets an automated client pass that check without a person at a keyboard.
- **Free plan limits:** Zero Trust Free plan is $0 with a 50-user limit (https://www.cloudflare.com/plans/sase-zero-trust/). Default account limits include 500 applications, 1,000 service tokens, 1,000 rules per application, 1,000 email addresses per rule, 50 identity providers and 500 reusable policies; custom applications per account are 50 on Zero Trust Free (https://developers.cloudflare.com/cloudflare-one/account-limits/). A service token has a selected duration and the secret is shown only once (https://developers.cloudflare.com/cloudflare-one/access-controls/service-credentials/service-tokens/).
- **Paid price if free tier is passed:** Zero Trust Pay-as-you-go is $7 per user per month with no user limit; Contract is custom annual price per user (https://www.cloudflare.com/plans/sase-zero-trust/). Access and the application connector are included on all three plans; log retention is up to 24 hours on Free, up to 30 days on Pay-as-you-go (same URL).
- **Benefit to Chenzo's system:** A tunnel that exposes the mindstate MCP on `vdizzle:8080` should not be open to the whole Internet. An Access application with a Service Auth policy in front of that hostname means only callers holding the service token (Client ID and Client Secret in headers `CF-Access-Client-Id` and `CF-Access-Client-Secret`) can reach it, while the keeper's relay and Cloud Brain stay reachable through their own existing token checks. It protects the assistant's path to Honeycomb state with no cost.
- **Money:** No direct revenue; value is stopping anyone else from reaching the mindstate server and its data once the tunnel is published, which protects the system that feeds the keeper. Cost added: $0 for one user and one service token on Zero Trust Free; there is no stated charge for service tokens within the plan.
- **How close:** Not started. No Access application, policy or service token exists in this repo, and the tunnel URL is kept outside the repo in the assistant folder. **Smallest next step:** after the tunnel hostname exists, create an Access application for it in Zero Trust > Access controls with a Service Auth policy and one service token; keep the Client Secret in the secret store, never in a file.

**Sources (5):**

1. Access controls — https://developers.cloudflare.com/cloudflare-one/access-controls/
2. Service tokens — https://developers.cloudflare.com/cloudflare-one/access-controls/service-credentials/service-tokens/
3. Access policies — https://developers.cloudflare.com/cloudflare-one/access-controls/policies/
4. HTTP applications — https://developers.cloudflare.com/cloudflare-one/access-controls/applications/http-apps/
5. Account limits — https://developers.cloudflare.com/cloudflare-one/account-limits/

## 10. Queues and Workflows

**Read time: 2026-12-20, 11:24 PST.**

- **What it does, in one sentence:** Queues holds messages and retries delivery to a Worker until it succeeds (with an optional dead-letter queue), and Workflows runs multi-step jobs that can retry, wait and keep state across steps.
- **Free plan limits:** Queues on Workers Free: 10,000 standard operations per day, 10,000 queues per account, message retention 24 hours (non-configurable); message size 128 KB, up to 100 retries, batch size up to 100 messages, per-queue throughput 5,000 messages per second, backlog 25 GB, consumer wall time 15 minutes (https://developers.cloudflare.com/queues/platform/pricing/ and https://developers.cloudflare.com/queues/platform/limits/). Each 64 KB chunk written, read or deleted counts as one operation; one message normally costs 3 operations (write, read, delete) (https://developers.cloudflare.com/queues/platform/pricing/). Workflows on Workers Free: 100,000 requests per day (shared with Workers requests), 10 milliseconds CPU per invocation, 1 GB-month storage, 3,000 steps per day (https://developers.cloudflare.com/workflows/reference/pricing/). Workflows instance state is retained 3 days on Free and 7 days on Paid by default (same URL).
- **Paid price if free tier is passed:** Queues on Workers Paid: 1,000,000 operations per month included then $0.40 per million operations; first 10,000 queues included then $0.10 per additional queue per month; retention 4 days default up to 14 days; Workers Paid minimum $5 per month per account (https://developers.cloudflare.com/queues/platform/pricing/ and https://developers.cloudflare.com/workers/platform/pricing/). Workflows on Workers Paid: 10 million requests per month included then $0.30 per additional million; 30 million CPU milliseconds included then $0.02 per additional million; 1 GB-month storage included then $0.20 per GB-month; 500,000 steps per month included then $0.80 per additional 100,000 steps; Workflows step and storage billing applies starting August 10, 2026 per the page note (https://developers.cloudflare.com/workflows/reference/pricing/). A 128 KB message counts as two 64 KB chunks (https://developers.cloudflare.com/queues/platform/pricing/).
- **Benefit to Chenzo's system:** Today the relay pushes to ntfy; a failed push answers `502` and the keeper logs it (`docs/WEBHOOKS.md:113-116`), with no retry store. A Queue could hold alert payloads and retry delivery, and a Workflow could run a multi-step scan with waits and retries. The keeper itself must stay local on `vdizzle`; these products only help the alert and scan side. It is useful for "never lose an alert", not for the send path.
- **Money:** No direct revenue; value is not losing an alert or scan when a push or API call fails, which indirectly protects reaction time to a liquidation. Cost added: $0 inside 10,000 operations per day (about 3,333 messages) and 3,000 Workflow steps per day; beyond that Workers Paid $5/month plus the per-million and per-step prices above.
- **How close:** Not started. No Queue producer or consumer, no `dead_letter_queue`, no Workflow class in this repo; the relay is a single Worker outside this tree. **Smallest next step:** design one Queue for failed relay alerts and add a consumer binding plus dead-letter queue in the relay Worker's Wrangler config (the live relay source is `honeycomb-mcp-server/relay-worker/src/index.js` per `docs/WEBHOOKS.md`).

**Sources (5):**

1. Cloudflare Queues — https://developers.cloudflare.com/queues/
2. Queues pricing — https://developers.cloudflare.com/queues/platform/pricing/
3. Queues limits — https://developers.cloudflare.com/queues/platform/limits/
4. Workflows pricing — https://developers.cloudflare.com/workflows/reference/pricing/
5. Workflows limits — https://developers.cloudflare.com/workflows/reference/limits/

## Table of all 10

| # | Product | Benefit in one line | Money | Effort (h) and reason | Current state | Priority rank |
| --- | --- | --- | --- | --- | --- | --- |
| 1 | Cloudflare Tunnels (cloudflared) | Reach the mindstate server on `vdizzle:8080` through a public hostname with no open port | No direct revenue; value is remote access to mindstate | 2 h: tunnel URL exists in the assistant folder, needs one hostname and a private MCP entry | Partly there | 6 |
| 2 | Workers KV | Store keeper heartbeat and last state in one global key | No direct revenue; value is detecting a stale keeper between 6-hour alerts | 1 h: namespace exists, needs one binding and one read/write path with a write cadence that fits 1,000 writes/day | Partly there | 2 |
| 3 | Cron Triggers | Run scheduled Worker checks (heartbeat and hourly relay) from the cloud | No direct revenue; value is catching a stopped keeper while the laptop sleeps | 0.5 h: schedule and `scheduled()` handler already exist; only deploy blockers remain | Relay cron live; Cloud Brain cron written, Worker not serving | 1 |
| 4 | Durable Objects | One coordinator object with alarms and a lock for the keeper path | No direct revenue; value is preventing double sends in the money path | 3 h: class and binding exist; alarm handler, lock logic and tests are missing | Partly there | 3 |
| 5 | Workers AI | Free model fallback when Gemini and OpenRouter are rate limited | No direct revenue; value is keeping Cloud Brain fix-writer available | 2 h: add binding and a third fallback call after OpenRouter | Not started | 4 |
| 6 | R2 with the S3 API | Off-host copy of audit logs and queue exports, no egress charge | No direct revenue; value is audit evidence surviving laptop loss | 2 h: account ready and keys created; needs bucket, upload and read-back check | Partly there | 5 |
| 7 | Browser Rendering (Browser Run) | Headless Chrome for sites with no API | No direct revenue; no stated dollar value; not tied to a live piece | 6 h: new Worker plus per-site scraping rules, and 10 minutes/day is small | Not started | 10 (skip) |
| 8 | Email Workers and Email Routing | Second alert channel beside ntfy | No direct revenue; value is backup alerts only | 3 h: domain routing, verified address, Worker handler; ntfy already works | Not started | 9 (skip for now) |
| 9 | Zero Trust Access with service tokens | Login or service-token wall in front of the tunnel | No direct revenue; value is protecting the exposed mindstate server | 1.5 h: one Access application, one Service Auth policy and one token | Not started | 7 |
| 10 | Queues and Workflows | Retry failed alerts and scans without losing them | No direct revenue; value is not losing a failed alert or scan | 4 h: new queue, consumer, dead-letter queue and tests; relay source lives outside this repo | Not started | 8 |

## Recommended build order (profit first, free plan)

The keeper is the only live money path, and the Cloud Brain Worker is the cheapest shared place to add cloud checks because its Durable Object class, SQLite migration and 15-minute cron already exist in `cloud-brain/wrangler.toml` and `cloud-brain/src/worker.ts`. The first three are all on that one Worker and need no new paid Cloudflare product.

### First: number 3, Cron Triggers

- **Why:** It is the smallest step to cloud-side uptime checking. The schedule (`*/15 * * * *`) and `scheduled()` handler already exist, 96 ticks/day is far inside the free 100,000 requests/day and the 5-cron-trigger cap, and it turns on the Cloud Brain checks that watch the live keeper. The relay's hourly cron is already live.
- **Smallest first step:** run the read-only preflight, which lists missing secret names and checks the Supabase `brain_memory` table: `npm run brain:preflight`.
- **Files it would touch after approval:** `cloud-brain/wrangler.toml` (schedule already present, no change needed for the first tick) and `cloud-brain/src/worker.ts` (scheduled handler already present). Any deploy runs through `npm run brain:deploy` after Chenzo supplies the missing secrets, and is not part of this plan.

### Second: number 2, Workers KV

- **Why:** A single heartbeat key is the read side that makes the Cron Trigger useful: the cloud can see the last keeper beat and last state without querying Supabase. The namespace already exists (`2974d33f0a2046e7b26d4fc2d3991939`), and it costs $0 while writes stay under 1,000/day.
- **Smallest first step:** add the KV binding for namespace `2974d33f0a2046e7b26d4fc2d3991939` to `cloud-brain/wrangler.toml`, then add a heartbeat write (no faster than one write every 2 minutes, 720/day) and a read check with a test in `cloud-brain/test/`.
- **Files it would touch:** `cloud-brain/wrangler.toml`, `cloud-brain/src/worker.ts`, `cloud-brain/src/` (new heartbeat module), and a new test under `cloud-brain/test/`.

### Third: number 4, Durable Objects

- **Why:** This is the one product in the list that can guard the money path against two send decisions running at once. The `BrainState` Durable Object class and SQLite migration already exist; only the lock and alarm are missing. It stays on the free tier at this volume and it protects the first real send, which is the profit-first concern.
- **Smallest first step:** add an `alarm()` handler and `setAlarm()` lock methods to `BrainState` in `cloud-brain/src/worker.ts` with one test proving two callers cannot hold the same lock.
- **Files it would touch:** `cloud-brain/src/worker.ts`, `cloud-brain/src/brain.ts`, and a new test under `cloud-brain/test/`. The binding and migration are already in `cloud-brain/wrangler.toml`.

### Then, in order

1. Number 5, Workers AI: cheap third fallback for Cloud Brain after Gemini and OpenRouter.
2. Number 6, R2: off-host audit copy once Chenzo confirms the bucket name.
3. Number 1, Cloudflare Tunnels: one managed hostname for mindstate port 8080.
4. Number 9, Zero Trust Access: put the service-token wall in front of that hostname in the same sitting as number 1.
5. Number 10, Queues and Workflows: retry failed relay alerts, after the relay source is brought into a Wrangler config in this tree.
6. Number 8, Email: skip unless Chenzo wants a backup alert channel.
7. Number 7, Browser Rendering: skip; it serves no live piece and the free tier is 10 minutes per day.

## What the first 3 cost at $0, and when they start costing

| First 3 | $0 allowance (source) | When it starts costing | First charge |
| --- | --- | --- | --- |
| 3. Cron Triggers | Workers Free: 100,000 requests/day, 10 ms CPU per invocation, 5 Cron Triggers per account; 15-minute wall time per scheduled invocation (https://developers.cloudflare.com/workers/platform/limits/, https://developers.cloudflare.com/workers/platform/pricing/, https://developers.cloudflare.com/queues/platform/limits/) | Above 100,000 requests/day, CPU above 10 ms per invocation, or more than 5 cron triggers, or a 1-hour-or-longer cron that needs more CPU | Workers Paid $5/month minimum; then $0.30 per additional million requests and $0.02 per additional million CPU milliseconds (https://developers.cloudflare.com/workers/platform/pricing/). The planned 96 ticks/day do not approach this |
| 2. Workers KV | Free: 100,000 reads/day, 1,000 writes/day, 1,000 deletes/day, 1,000 list requests/day, 1 GB stored; one write per second to the same key (https://developers.cloudflare.com/kv/platform/limits/, https://developers.cloudflare.com/kv/platform/pricing/) | When a write schedule passes 1,000 writes/day, or storage passes 1 GB, or reads pass 100,000/day. A 5-second heartbeat is 17,280 writes/day and breaks the free cap; a 2-minute heartbeat is 720 writes/day and fits (https://developers.cloudflare.com/kv/platform/pricing/: daily limits reset at 00:00 UTC and further operations of that type fail with an error) | Workers Paid $5/month minimum; then $5.00 per million writes, $0.50 per million reads, $0.50 per GB-month storage above the included amounts (https://developers.cloudflare.com/kv/platform/pricing/) |
| 4. Durable Objects | Free (SQLite backend only): 100,000 requests/day, 13,000 GB-s duration/day, 5 million rows read/day, 100,000 rows written/day, 5 GB stored (https://developers.cloudflare.com/durable-objects/platform/pricing/) | Above those daily amounts, or when a non-SQLite key-value backend is needed, or when a paid feature is required. `setAlarm()` counts as one row written (same URL) | Workers Paid $5/month minimum; then $0.15 per million requests, $12.50 per million GB-s, $0.001 per million rows read above the included 25 billion, $1.00 per million rows written above the included 50 million, $0.20 per GB-month storage above 5 GB-month (https://developers.cloudflare.com/durable-objects/platform/pricing/) |

**Bottom line on money:** None of the 10 products earns money directly. The first three protect the live keeper's uptime and the safety of the first real send, which is where any keeper revenue would come from. All three run at $0 on the current traffic estimates; the only realistic free-tier trap is a KV heartbeat written more often than once every 2 minutes.

## Verification and limits of this plan

- Every limit and price above is copied from the listed Cloudflare page read on 2026-12-20 between 11:21 and 11:28 PST; pages can change after that date.
- The only live reads were two read-only `GET` probes at 11:25:07 PST (relay `401`, Cloud Brain `404`). No key was used, no write was made, nothing was deployed.
- Effort hours are estimates from the listed repo state, not measurements. They are not promises.
- Nothing in this document was built. Build order and the first three steps wait for Chenzo's approval.
