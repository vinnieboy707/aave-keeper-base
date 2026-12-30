# Connected integrations scan and wiring (m377)

[Back to docs map](INDEX.md)

Read time: 2026-12-26 23:46–23:52 PST (America/Los_Angeles). Branch:
`freebuff/780d37b7760d397ace379007`, repo `vinnieboy707/aave-keeper-base` on
`main` at `80fb7ca`. No key value was printed in this pass. No money moved, no
contract changed, no deploy ran. Connected app status checked 2026-12-26 23:32 PT.

## 1. Environment names: PRESENT and ABSENT (by name only)

Read from the process environment at 2026-12-26 23:47 PST. Only names are
listed; no value was read into this document or printed.

| Integration env name | State | Used for |
| --- | --- | --- |
| `GITHUB_TOKEN` | **PRESENT** | GitHub read-only file client (`src/integrations.ts`) and the push command |
| `ETHERSCAN_API_KEY` | **PRESENT** | Etherscan V2 source, tx and log reads (`src/api-clients.ts`) |
| `BASE_RPC_URL`, `RPC_URL` | **PRESENT** | RPC reads on the active chain (`src/chains.ts`, `src/config.ts`) |
| `BASE_WSS_URL`, `ARBITRUM_WSS_URL`, `DRPC_ARB_WSS_URL` | **PRESENT** | WebSocket head watches (`src/chains.ts`) |
| `NODECLOUD_KEYS_API`, `NODECLOUD_STAT_API`, `NODECORE_API_KEY` | **PRESENT** | Named in `cloud-brain/src/providers.ts`; no product shape is known, still FAILED/NOT RECORDED |
| `PRIVATE_KEY` | **PRESENT** | Signer key name; never printed and never used in this task |
| `ALCHEMY_API_KEY` | **ABSENT** | Dead in `src/api-routes.ts` from the 2026-12-23 2:23 PM PST live test |
| `GEMINI_API_KEY` | **ABSENT** | Optional third model provider; loud refusal in `src/integrations.ts` |
| `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY` | **ABSENT** | Shared ledger, memory and council trade approval; loud refusal in `src/supabase.ts` and `src/integrations.ts` |
| `UNISWAP_API_KEY` | **ABSENT** | Read-only Cloud Brain quote route; loud refusal in `src/integrations.ts` |
| `OPENROUTER_API_KEY`, `COINMARKETCAP_API_KEY`, `CRYPTOCOMPARE_API_KEY` | **ABSENT** | Model fallback and ETH/USD price routes (`src/api-routes.ts`, 2026-12-26 23:20 PST read) |
| `ALERT_NTFY_URL`, `ALERT_NTFY_TOPIC`, `ALERT_NTFY_TOKEN`, `TELEGRAM_BOT_TOKEN`, `TELEGRAM_CHAT_ID`, `ALERT_WEBHOOK_URL` | **ABSENT** | Alert delivery; one channel is needed before a live start |
| `GROQ_API_KEY`, `CLOUDFLARE_API_TOKEN`, `CLOUDFLARE_ACCOUNT_ID`, `ONEINCH_API` | **ABSENT** | Optional model, Worker and 1inch routes |

The `integrations:status` command (`scripts/integrations-status.ts`) prints this
same table live and never prints a value. Chenzo's project Secrets are set on
his side; this workspace sees only the names above and he was not asked for a key.

## 2. Per-integration documentation canon

Each connected integration has one file under `docs/integrations/` with the
official URL, the HTTP status, the byte count, the SHA-256 of the fetched page
and the California read time on every claim. Failed pages are logged as FAILED.

| Integration | Env names | Status | Doc file | Page result |
| --- | --- | --- | --- | --- |
| GitHub | `GITHUB_TOKEN` | CONNECTED_NEW_CLIENT | [github.md](integrations/github.md) | HTTP 200, 2026-12-26 23:49:00 PST |
| GitLab | none | CONNECTED_AGENT_ONLY | [gitlab.md](integrations/gitlab.md) | HTTP 200, 2026-12-26 23:49:02 PST |
| Gmail | none | CONNECTED_AGENT_ONLY | [gmail.md](integrations/gmail.md) | HTTP 200, 2026-12-26 23:49:07 PST |
| Google Calendar | none | CONNECTED_AGENT_ONLY | [google-calendar.md](integrations/google-calendar.md) | HTTP 200, 2026-12-26 23:49:03 PST |
| Google Docs | none | CONNECTED_AGENT_ONLY | [google-docs.md](integrations/google-docs.md) | guide URL HTTP 404 FAILED at 23:49:05 PST; reference HTTP 200 at 23:49:14 PST |
| Google Drive | none | CONNECTED_AGENT_ONLY | [google-drive.md](integrations/google-drive.md) | HTTP 200, 2026-12-26 23:49:03 PST |
| Google Analytics | none | CONNECTED_AGENT_ONLY | [google-analytics.md](integrations/google-analytics.md) | HTTP 200, 2026-12-26 23:49:06 PST |
| Google Super | none | CONNECTED_AGENT_ONLY | [google-super.md](integrations/google-super.md) | Workspace page HTTP 200 at 23:49:05 PST; no product named Google Super found |
| Alchemy | `ALCHEMY_API_KEY` | DEAD_REFUSED | [alchemy.md](integrations/alchemy.md) | HTTP 200, 2026-12-26 23:49:00 PST; key dead from live test |
| Etherscan V2 | `ETHERSCAN_API_KEY` | CONNECTED_AND_USED | [etherscan.md](integrations/etherscan.md) | HTTP 200, 2026-12-26 23:49:07 PST |
| Gemini | `GEMINI_API_KEY` | CONNECTED_NEEDS_KEY | [gemini.md](integrations/gemini.md) | HTTP 200, 2026-12-26 23:49:01 PST |
| Supabase | `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY` | CONNECTED_NEEDS_KEY | [supabase.md](integrations/supabase.md) | HTTP 200, 2026-12-26 23:49:05 PST |
| Uniswap API | `UNISWAP_API_KEY` | CONNECTED_NEEDS_KEY | [uniswap-api.md](integrations/uniswap-api.md) | two 404 URLs FAILED at 23:49:04 and 23:49:15 PST; overview HTTP 200 at 23:49:26 PST |
| Anthropic Administrator | none | CONNECTED_AGENT_ONLY | [anthropic.md](integrations/anthropic.md) | HTTP 200, 2026-12-26 23:49:02 PST |
| Stripe | none | NOT_CONNECTED | [stripe.md](integrations/stripe.md) | HTTP 200, 2026-12-26 23:49:06 PST |
| PayPal | none | NOT_CONNECTED | [paypal.md](integrations/paypal.md) | HTTP 200, 2026-12-26 23:49:04 PST |

Failed pages in this pass, all FAILED with reason:

- `https://developers.google.com/workspace/docs/api/guides` — HTTP 404 at 2026-12-26 23:49:05 PST; the reference page was fetched instead.
- `https://developers.google.com/docs/api/guides` — HTTP 404 at 2026-12-26 23:49:14 PST.
- `https://docs.uniswap.org/contracts/v4/guides/trading-api` — HTTP 404 at 2026-12-26 23:49:04 PST.
- `https://developers.uniswap.org/docs/api/trading-api` — HTTP 404 at 2026-12-26 23:49:15 PST.
- `https://developers.uniswap.org/docs/trading-api/overview` — HTTP 404 at 2026-12-26 23:49:26 PST.
- `https://developers.google.com/workspace` returned HTTP 200 but is the Workspace landing page, not a product page named Google Super.

## 3. Codebase scan: where the repo already calls an outside service

Scanned `src/`, `scripts/`, `cloud-brain/`, `deploy/relay/` and `docs/` at
2026-12-26 23:47 PST.

| Outside service | Where the repo names or calls it | Match against the connected list |
| --- | --- | --- |
| GitHub REST API | Push command, `docs/skills/CLOUD-RESOURCES.md`; new client `src/integrations.ts` | GitHub, connected, token present; newly wired read client |
| GitLab | nowhere in code | GitLab, connected app, unused |
| Gmail API | nowhere in code; alerts use `src/alerts.ts` | Gmail, connected app, unused |
| Google Calendar API | nowhere in code; local `schedules/` | Calendar, connected app, unused |
| Google Docs API | nowhere in code | Docs, connected app, unused |
| Google Drive API | nowhere in code | Drive, connected app, unused |
| Google Analytics Data API | nowhere in code | Analytics, connected app, unused |
| Google Workspace ("Google Super") | nowhere in code | Google Super, connected app, unused |
| Alchemy | `src/api-routes.ts` dead row, `docs/canon/08-alchemy.md`, `src/config.ts` RPC fallback names | Alchemy, connected app, key dead |
| Etherscan V2 | `src/api-clients.ts`, `scripts/verify-contract.ts`, `scripts/opportunity-radar.ts`, `scripts/aave-history-scan.ts`, `scripts/winning-contracts-scan.mjs` | Etherscan, connected, used |
| Gemini | `src/model-fallback.ts`, `src/api-routes.ts`, `cloud-brain/src/gemini.ts` | Gemini, connected, code exists, key absent |
| Supabase PostgREST | `src/supabase.ts`, `cloud-brain/`, `db/`, `scripts/supabase-sync.ts` | Supabase, connected, code exists, key absent |
| Uniswap Trading API | `cloud-brain/src/providers.ts` `/api/quote/uniswap`, `docs/KEYS.md` | Uniswap API, connected, code exists, key absent; keeper swaps use on-chain Quoter |
| Anthropic API | nowhere in code | Anthropic Administrator, connected app, unused |
| Stripe, PayPal | nowhere in code | NOT connected; no capability now |
| RPC hosts (dRPC, publicnode, Tenderly, Flashbots, Blast, Blockmachine, Tatum, Daybreak, Blocktailor) | `src/chains.ts`, `src/config.ts`, `src/rpc-pool.ts` | Not on the connected app list; public hosts work keyless, keys are dead or not needed |
| 1inch API | `src/oneinch.ts`, `cloud-brain/src/providers.ts` | Named but no connected app and key absent; dead in `src/api-routes.ts` |
| Chainlink feeds and directory | `src/mainnet-oracle.mjs`, `src/api-clients.ts` | Named; keyless on-chain reads; not a connected app |
| Cloud Brain, Cloudflare relay, Workers AI, KV, R2 | `cloud-brain/`, `deploy/relay/`, `src/api-routes.ts` | Named; Cloudflare key absent; relay works on its own Worker secret |
| ntfy, Telegram, webhook alerts | `src/alerts.ts`, `src/webhook.ts` | Named; no channel secret present |
| Jupiter and Solana RPC | `src/solana.ts`, `src/api-clients.ts` | Named; keyless quote, `SOL_RPC` absent |
| Render, NodeCloud, NodeCore, BscScan, SnowScan, CoinGecko, The Graph, Messari, Circle | `src/api-routes.ts`, `cloud-brain/src/providers.ts`, `docs/API-CLIENTS.md` | Named but not connected or dead; no capability added |

### Gaps ranked by money impact

| Rank | Integration | Gap | Money impact | Exact API and file it would go in |
| ---: | --- | --- | --- | --- |
| 1 | Supabase | Connected, code exists, key names ABSENT. The live council approval gate refuses every live send with `S3_COUNCIL_CONFIG`. | Blocks every live send. | PostgREST `https://<project_ref>.supabase.co/rest/v1/` with `Accept-Profile: keeper`, already in `src/supabase.ts`; no new code needed, only config. |
| 2 | Gemini / model keys | Connected, key absent. No model draft; not on the money decision path. | None directly; lowers audit note quality only. | `https://generativelanguage.googleapis.com` with `x-goog-api-key`, already in `src/model-fallback.ts` and `cloud-brain/src/gemini.ts`. |
| 3 | Etherscan V2 | Connected, used for reads; free tier does not verify Base source. | Read-only proof; no profit change. | `https://api.etherscan.io/v2/api` with `chainid`, already in `src/api-clients.ts`. |
| 4 | Uniswap API | Connected, key absent; read-only quote route only. | Quote comparison; zero until a same-block quote beats the on-chain path. | `https://trade-api.gateway.uniswap.org/v1/quote`, Cloud Brain `cloud-brain/src/providers.ts`; refusal helper in `src/integrations.ts`. |
| 5 | GitHub | Connected, token present, no keeper client until now. | None directly; audit and docs freshness. | `https://api.github.com/repos/{owner}/{repo}/contents/{path}`, new `githubReadFile` in `src/integrations.ts`. |
| 6 | Alchemy | Connected but key refused on 2026-12-23 2:23 PM PST. | None; public RPC hosts already carry reads. | `src/api-routes.ts` dead row; no re-test without a new key. |
| 7 | Google apps (Drive, Docs, Gmail, Calendar, Analytics, Super), GitLab, Anthropic | Connected to the agent account only; no keeper runtime key and no money role. | None; requirements, records and ops only. | Agent tools only; no runtime code. |
| 8 | Stripe, PayPal | Not connected. | None until real profit exists and Chenzo chooses a cash-out path. | No code; manual cash-out steps in section 5. |

## 4. What was wired in this pass

| Capability | File | Test | Needs a new key? |
| --- | --- | --- | --- |
| Integration registry: all 15 connected integrations plus Stripe and PayPal, with status, exact env names, capability, money impact, implemented path, doc file and what needs Chenzo | `src/integrations.ts` | `tests/integrations.test.ts` | No |
| Env-name status by exact name only: PRESENT or ABSENT, never a value | `src/integrations.ts` (`envNameStatus`, `integrationKeyReport`) | `tests/integrations.test.ts` | No |
| Loud refusal naming the exact missing env name, never a value | `src/integrations.ts` (`requireEnvName`) | `tests/integrations.test.ts` | No |
| GitHub read-only file client using `GITHUB_TOKEN` (present), loud FAILED on HTTP, network or non-file body, token scrubbed from errors | `src/integrations.ts` (`githubReadFile`) | `tests/integrations.test.ts` | No, token present |
| Live read-only status command | `scripts/integrations-status.ts` (`integrations:status`) | `tests/integrations.test.ts` pins the module; command named in `docs/RUNBOOK.md` | No |
| Payout ledger row and proof: profit counts only when owner balance before and after the send prove it arrived; a failed read is FAILED, never zero | `src/payout-report.ts` | `tests/payout-report.test.ts` | No |
| Payout report with asset, fee, tx hash, before and after balance and proven profit | `src/payout-report.ts` (`formatPayoutReport`), `scripts/payout-report.ts` (`payout:report`) | `tests/payout-report.test.ts` | No |
| Supabase, Gemini, Uniswap API missing keys: existing code refuses loudly; refusal is now pinned by a test | `src/integrations.ts`, `src/supabase.ts`, `src/model-fallback.ts` | `tests/integrations.test.ts` | Yes, Chenzo key |

## 5. End-to-end loop: discovery to payout proof

| Stage | Code owner | Status in this pass |
| --- | --- | --- |
| Discovery to radar | `src/aave-history-scan.ts`, `src/opportunity-radar.ts`, `src/borrowers.ts` | Existing; no live watch run in this task |
| Radar to fresh quotes | `src/market.ts`, `src/oracle-batch.ts`, `src/fire-guardrails.ts` (`evaluatePriceFreshness`) | Existing; two reads from different blocks, 4000 ms max age, 100 bps max gap |
| Approval gate | `src/index.ts` `councilGate`, `src/fire-guardrails.ts` (`evaluateMoneyMove`), `src/policy.ts`, `src/caps.ts` | Existing; Supabase names ABSENT so a live send refuses with `S3_COUNCIL_CONFIG` |
| Guarded send | `src/keeper.ts`, `src/execute.ts`, `src/bundle-preflight.ts`, `scripts/continuous-runner.ts` | Existing; live signer key and alert channel are outside this workspace; no send was made |
| Same-tx repayment | `src/payout.ts` (`verifyPayout`: `event`, `debtCovered`, `notOverRequested`, `flashFee`), `src/flash.ts` | Existing; proven offline by tests, no live receipt exists |
| Profit paid to owner wallet | `src/payout.ts` (`paidToOwner` check), `src/keeper.ts` balance snapshot | Existing; owner balance before and after are read on the send path |
| Payout proof and ledger row | `src/payout-report.ts` (`buildPayoutRow`, `writePayoutRow`, `readPayoutRows`) | **Wired in this task**; `src/keeper.ts` `confirm` writes one row per flash receipt; profit is `null` and proof `FAILED` unless both owner balance reads and every payout check pass |
| Payout report | `scripts/payout-report.ts` (`payout:report`) | **New in this task**; prints asset, fee, tx hash, before and after balance, proven profit and read time |
| Manual cash-out | steps below | Needs Chenzo; no code touches a bank, exchange or payment provider |

### Payout proof rule

1. Decode the `Liquidated` event for the live contract and the liquidated user.
2. Read the owner wallet balance of the debt asset before the send and after the receipt.
3. Run `verifyPayout`: event present, debt covered above zero and not over requested, flash fee within the cap, profit at or above the floor, owner increase covers the event profit (minus named other profit).
4. Write one payout ledger row. `PROVEN` needs both reads and every check; otherwise `FAILED` with the reason, `provenProfit` null.
5. `payout:report` prints the rows. No live row exists yet because no live send has happened.

### Chenzo's manual steps to move profit out to cash

These steps need his signer key and his decision. Nothing in the repo does them.

1. Run `payout:report` and confirm at least one `PROVEN` row with the tx hash and the owner wallet address.
2. Read the owner wallet balance on chain and decide the amount to move. The cold owner key stays off chat and off the cloud.
3. To keep profit in a stablecoin, swap the debt asset to USDC through a venue the owner controls. This is an owner transaction, not the keeper contract.
4. Send the stablecoin from the owner wallet to the exchange or payment account Chenzo chooses (Stripe or PayPal are not connected; a centralized exchange deposit address or a bank off-ramp is his choice).
5. Record the off-ramp tx hash and bank amount beside the payout ledger row. Until a bank credit is seen, profit is proven on chain only, not in cash.

## 6. Integrations we have (connected apps)

1. GitHub (`GITHUB_TOKEN` PRESENT; read client wired)
2. GitLab (agent app)
3. Gmail (agent app)
4. Google Calendar (agent app)
5. Google Docs (agent app)
6. Google Drive (agent app, working account googledrive_monont-penner)
7. Google Analytics (agent app)
8. Google Super (agent app; Workspace page only)
9. Alchemy (connected, key dead from live test)
10. Etherscan V2 (`ETHERSCAN_API_KEY` PRESENT; used for reads)
11. Gemini (`GEMINI_API_KEY` ABSENT; code exists)
12. Supabase (`SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY` ABSENT; code exists)
13. Uniswap API (`UNISWAP_API_KEY` ABSENT; Cloud Brain quote route)
14. Anthropic Administrator (agent app)
15. Google Workspace umbrella used by the Google apps above

Not connected: Stripe, PayPal.

## 7. Capabilities still to integrate (need Chenzo or a live fact)

1. Supabase live council approval rows and ledger mirror: needs `SUPABASE_URL` and `SUPABASE_SERVICE_ROLE_KEY` in project Secrets and a passed council trade proposal.
2. Gemini live model probe: needs `GEMINI_API_KEY` and a decision whether the refused Google key stays in the Cloud Brain required list.
3. Uniswap live quote comparison: needs `UNISWAP_API_KEY` and a same-block quote against the on-chain Quoter.
4. Working price feeds (CoinMarketCap, CryptoCompare) and OpenRouter draft: keys ABSENT; Aave oracle fallback stays.
5. Alchemy RPC re-test: needs a new key and a fresh live test.
6. Alert delivery channel: needs a phone or webhook secret.
7. Google apps, GitLab, Anthropic runtime automation: no money role; needs a clear decision and OAuth or key before any code.
8. Stripe or PayPal cash-out: not connected; needs Chenzo's account and decision.
9. First live send, receipt and PROVEN payout row: needs Chenzo's signer key on the phone, his specific yes and a live opportunity that clears every gate.

## 8. Integration table

| Integration | Status | What it can do for us | Money impact | Where implemented | What still needs Chenzo |
| --- | --- | --- | --- | --- | --- |
| GitHub | Connected, new read client | Read repo files for docs and audit trails | None directly | `src/integrations.ts` (`githubReadFile`), `scripts/integrations-status.ts` | Nothing for read-only use |
| GitLab | Connected, agent only | Read projects, issues and pipelines | None | `docs/integrations/gitlab.md`; agent tool only | A decision and a key before code |
| Gmail | Connected, agent only | Read alert and exchange mail | None directly | `docs/integrations/gmail.md`; alerts in `src/alerts.ts` | OAuth decision before code |
| Google Calendar | Connected, agent only | Read events and deadlines | None | `docs/integrations/google-calendar.md`; local schedules | OAuth decision before code |
| Google Docs | Connected, agent only | Read shared requirement docs | None | `docs/integrations/google-docs.md`; agent tool only | Nothing for read-only use |
| Google Drive | Connected, agent only | Read shared archive (googledrive_monont-penner) | None | `docs/integrations/google-drive.md`; agent tool only | Reconnect only if the account changes |
| Google Analytics | Connected, agent only | Read site traffic | None | `docs/integrations/google-analytics.md`; agent tool only | Property id and key decision |
| Google Super | Connected, agent only | Workspace umbrella | None | `docs/integrations/google-super.md`; agent tool only | Name the exact capability wanted |
| Alchemy | Connected, key dead | RPC fallback if a new key works | None while dead | `src/api-routes.ts` dead row; `src/integrations.ts` registry | New key and fresh live test |
| Etherscan V2 | Connected, used | Source, tx and log reads; history fallback | Read-only proof | `src/api-clients.ts`; `scripts/verify-contract.ts`; registry | Paid plan only for Base source verify |
| Gemini | Connected, key absent | Optional model fallback and draft text | None for money decisions | `src/model-fallback.ts`; `cloud-brain/src/gemini.ts`; loud refusal in `src/integrations.ts` | Save `GEMINI_API_KEY` and decide its required-gate status |
| Supabase | Connected, key absent | Shared ledger, memory, council approval | Blocks every live send without config | `src/supabase.ts`; `src/integrations.ts`; `cloud-brain` | Save names and pass a council proposal; no write without his word |
| Uniswap API | Connected, key absent | Read-only quote and approval check | Quote comparison only | `cloud-brain/src/providers.ts`; loud refusal in `src/integrations.ts` | Save `UNISWAP_API_KEY` and measure a same-block quote |
| Anthropic Administrator | Connected, agent only | Read org users, keys and usage | None | `docs/integrations/anthropic.md`; agent tool only | A decision and a key before code |
| Stripe | Not connected | Payment acceptance and bank payout | Cash-out path only | Documented; no code | Connect and choose a payout account |
| PayPal | Not connected | Payment acceptance and bank payout | Cash-out path only | Documented; no code | Connect and choose a payout account |
| Payout proof and report | New code, no live receipt | Prove owner balance before and after, ledger row, report | Counts profit only when proven | `src/payout-report.ts`; `scripts/payout-report.ts`; `tests/payout-report.test.ts`; [PAYOUT-REPORT.md](PAYOUT-REPORT.md) | A real send, receipt and PROVEN row |
