# m377 provider map (2026-12-26 23:22 PST)

Read-only audit of every provider and API route that the keeper, the scanners and
the Cloud Brain Worker touch. No key value was read or printed. No source file
was changed; this report is the only file written. All times are
`America/Los_Angeles` (PST).

## 1. Current status, proved in this workspace

| Check | Read time | Result |
| --- | --- | --- |
| `npm run ai:status` | 2026-12-26 23:20:35 PST | **SET 1, MISSING 19**. Only `ETHERSCAN_API_KEY` is set. Missing: `GEMINI_API_KEY`, `SUPABASE_URL`, `SUPABASE_SECRET_KEY`, `SUPABASE_SERVICE_ROLE_KEY`, `UNISWAP_API_KEY`, `CLOUDFLARE_API_TOKEN`, `CLOUDFLARE_ACCOUNT_ID`, `ALERT_NTFY_TOPIC`, `ALERT_NTFY_URL`, `ONEINCH_API`, `KEEPER_WEBHOOK_URL`, `KEEPER_WEBHOOK_TOKEN`, `BRAIN_TOKEN`, `OPENROUTER_API_KEY`, `COINMARKETCAP_API_KEY`, `CRYPTOCOMPARE_API_KEY`, `GROQ_API_KEY`, `TELEGRAM_BOT_TOKEN`, `TELEGRAM_CHAT_ID`. Values never printed. |
| `npm run api:routes` | 2026-12-26 23:20:35 PST | **READY 0, OFF 3, FAILED 10**. The three working-key rows (`OPENROUTER_API_KEY`, `COINMARKETCAP_API_KEY`, `CRYPTOCOMPARE_API_KEY`) are OFF because the keys are missing. The ten dead rows are FAILED with the 2026-12-23 2:23 PM PST reason. |
| `npm run check:api-routes` | 2026-12-26 23:20 PST | **exit 0** — 13 APIs (3 working, 10 dead), PT read times, no key value printed, dead API never READY, CoinDesk Data API endpoint and wiring present. |
| `npm run check:model-fallback` | 2026-12-26 23:20 PST | **exit 0** — five providers in fixed order OpenRouter -> Groq -> Gemini -> Cloudflare -> Pollinations KEYLESS, exact env names, OFF on missing key, one backoff then next on 429/5xx, loud failure logs, Cloud Brain wired. |
| `node --import tsx --test cloud-brain/test/14-providers.test.ts cloud-brain/test/15-api-routes.test.ts` | 2026-12-26 23:20 PST | **16 tests, 16 pass, 0 fail.** |
| `node --import tsx --test tests/oneinch.test.ts tests/solana.test.ts tests/mainnet-oracle.test.ts tests/money-capabilities.test.ts` | 2026-12-26 23:20 PST | **49 tests, 49 pass, 0 fail.** |

Bottom line: the live money path must not depend on a third-party API key to
value collateral or debt. The keeper already uses on-chain reads: Aave oracle
batch (`src/oracle-batch.ts`), pool reserve configuration (`src/market.ts`),
RPC and MultiCall3. The working API keys only price ETH/USD for gas USD and one
optional model draft; they are not the edge. The current workspace has no
working price, quote, model or Cloudflare key, and only Etherscan is set.

## 2. Provider inventory and verdict

Legend: **LIVE-tested** = Chenzo's 2026-12-23 2:23 PM PST live test, **OFF** =
key missing in this workspace, **DEAD** = recorded refused/not wired.

| Provider and exact env names | State here | Where used | Money-path value | Trust limit and verdict |
| --- | --- | --- | --- | --- |
| Etherscan V2 `ETHERSCAN_API_KEY` | **SET** | `scripts/verify-contract.ts`, `scripts/universal-verify.ts`, `scripts/opportunity-radar.ts`, `scripts/aave-health-sweep.ts`, `scripts/aave-history-scan.ts`, `scripts/winning-contracts-scan.mjs`; client functions in `src/api-clients.ts` are test-only | Source verification, tx/log lookup, full-history borrower scan fallback | Not in `src/api-routes.ts` by design (that layer never reads `ETHERSCAN_API_KEY`). Free-tier chains differ from the comment: `docs/audit/m334` records Base 8453 as paid-only; do not assume Base history works. Keep for verification and chain-1 history; never gate a live send on it. |
| OpenRouter `OPENROUTER_API_KEY` | **LIVE-tested, OFF here** | `src/api-routes.ts` (working row, `/api/model/fallback`), `src/model-fallback.ts` (first model provider), `cloud-brain/src/gemini.ts` draft writer | None for liquidation decisions; optional code-fix draft | Read-only model text is untrusted input. Never let it choose size, destination, approval, or send. Keep optional; not a money-path dependency. |
| Groq `GROQ_API_KEY` | **OFF** | `src/model-fallback.ts` second model provider; not in `API_ROUTES` | None for money | Fallback text only; loud failure; no key value printed. Keep as model fallback; do not promote to money route. |
| Google Gemini `GEMINI_API_KEY` | **OFF** | `src/model-fallback.ts` third model provider; `cloud-brain/src/gemini.ts`; still in `REQUIRED_WORKER_SECRETS` in `cloud-brain/src/deploy-check.ts` | None for money | Contradiction: m334 live test says the Google/Gemini API key is dead/refused, but the Worker deploy gate still requires `GEMINI_API_KEY` and the fallback order includes Gemini. Decide one fact: keep it as an optional model provider only after a live probe, or remove it from the required deploy gate through a reviewed change and tests. Never use it in a money decision. |
| Cloudflare Workers AI `CLOUDFLARE_API_TOKEN` + account id | **OFF** | `src/model-fallback.ts` fourth provider and `cloud-brain/src/gemini.ts` use `CLOUDFLARE_ACCOUNT_ID`; `cloud-brain/src/types.ts`, `cloud-brain/src/providers.ts` and `cloud-brain/src/deploy-check.ts` use `CLOUDFLARE_ACC_ID` | None for money; deploy and model status only | **P1 contradiction:** two env names for one account id. `DROP-IN`: `config/ai-resources.json` and `.env.example` name `CLOUDFLARE_ACCOUNT_ID` (model router) while `cloud-brain/README.md`, `cloud-brain/DEPLOY.md`, `docs/CLOUDFLARE.md` and `docs/KEYS.md` name `CLOUDFLARE_ACC_ID` (deploy). Setting one leaves the other layer OFF. Canonicalize or accept an explicit alias in one reader and test both layers. |
| Pollinations (keyless) | **KEYLESS, no env** | `src/model-fallback.ts` last provider, only when `task === 'small-text'` | None | Code refuses it for `code-edit` and `money-decision`. Keep restricted; never wire it to alerts or money. |
| CoinMarketCap `COINMARKETCAP_API_KEY` | **LIVE-tested, OFF here** | `src/api-routes.ts` working row, `/api/price/coinmarketcap`; `src/price-usd.ts` first ETH/USD source; token price reader | ETH/USD for gas USD and swap cost; optional token list | API price is not the Aave oracle price used for collateral; the keeper falls back to Aave oracle when keys are missing. Set the key in project secrets, run `api:routes` and confirm READY; no code change needed. |
| CryptoCompare / CoinDesk Data API `CRYPTOCOMPARE_API_KEY` | **LIVE-tested, OFF here** | `src/api-routes.ts` working row, `/api/price/cryptocompare`; `src/price-usd.ts` second ETH/USD source | Same as CoinMarketCap; fallback before Aave oracle | Uses `https://data-api.coindesk.com` and `x-api-key`; old Min API is forbidden and tested. No code change needed; set the key and confirm READY. |
| 1inch `ONEINCH_API` | **DEAD in shared registry, missing key; contradictory live route in Cloud Brain** | `src/api-routes.ts:230` lists `oneinch` dead with `envName: null`; `src/oneinch.ts` and `scripts/oneinch.ts` read `ONEINCH_API`; `cloud-brain/src/providers.ts:181` serves `/api/price/oneinch` with `ONEINCH_API`; `src/api-clients.ts` has an older duplicate client and its comments say `ONEINCH_API_KEY`; `docs/API-CLIENTS.md` still names the old client and `ONEINCH_API_KEY` | Candidate alternate swap route only after a same-block quote edge is measured | **P1 contradiction and duplicate.** Canonical exact env name in code/tests is `ONEINCH_API`; `ONEINCH_API_KEY` is stale text. Endpoint shapes conflict: `src/oneinch.ts` uses `GET /price/v1.1/{chainId}/{tokens}`, `src/api-clients.ts` uses `POST /price/v1.1/{chainId}` with body `{tokens}`, and Cloud Brain uses `GET /price/v1.1/{chainId}?tokens=`. Do not enable for money until a live key proves the correct shape and a same-block quote beats the on-chain Uniswap path after the 10/30 bps Dev fee and gas. Keep the dead money-path status or mark the Cloud Brain route experimental; do not report both. |
| Uniswap Trading API `UNISWAP_API_KEY` | **OFF** | `cloud-brain/src/providers.ts` `/api/quote/uniswap`; `cloud-brain/src/types.ts`; `cloud-brain/src/deploy-check.ts` optional upload. Keeper swaps use on-chain Uniswap V3 Quoter/router, not this API | Candidate quote comparison only; not the live swap path | No execution code here builds a swap transaction from this quote. Before any route change, compare against the on-chain Quoter at the same block; a Trading API route may not be executable by the current contract allowlist. Keep read-only and unauthenticated risk fixed first. |
| Arbitrum One RPC `ARB_ONE_RPC`, `ARB_ONE_WSS` | **Not shown by `ai:status`; missing in this workspace** | `cloud-brain/src/providers.ts` `/api/chain/arbitrum` only reads `eth_chainId`; `types.ts` and `deploy-check.ts`; not in `config/ai-resources.json` | No live Arbitrum keeper path today | There is no universal Arbitrum deployment, no log fallback host and no qualifying-account evidence in the money plan. Do not fund or deploy Arbitrum until RPC fallback, chain id and a measured opportunity exist. Add the names to `ai-status`/config if kept. |
| Solana `SOL_RPC`, `SOL_WSS` | **Not shown by `ai:status`; missing here** | `src/solana.ts` (read-only Jupiter quote, RPC context, net scan), `scripts/solana-scan.ts`, `cloud-brain/src/providers.ts` `/api/chain/solana` (`getHealth` only) | Read-only quote/health; no liquidation execution | No program, no lending venue, no execution path. Jupiter is keyless and read-only; `getHealth` is not a fill. Keep read-only; do not spend or build execution until a venue and program are chosen and tested. |
| Chainlink directory and feeds `CHAINLINK_REFERENCE_DIRECTORY` (URL, no key), on-chain feeds via RPC | **No API key; on-chain reads need RPC** | `src/mainnet-oracle.mjs`: directory index, sourced heartbeats, `classifyFeed`, `oracleFeedFlag`; `scripts/liquidation-watch.mjs:28,219,275` reads one directory and feeds; `scripts/borrower-buckets-score.mjs:23,186`; `src/money-capabilities.ts` uses flags; `src/api-clients.ts` `readChainlinkFeed` is used by host-latency and older helper paths | Oracle freshness/deviation warning layer; not the live Aave collateral price | Unknown heartbeat stays UNKNOWN; a failed read is FAILED; 52 exchange-rate adapters revert on `latestRoundData` and stay FAILED with a fix. Directory read failure must never become OK. This is a sanity/alert source, not a substitute for `getAssetPrice` in `market.assess`. |
| Supabase `SUPABASE_URL`, `SUPABASE_SECRET_KEY`, `SUPABASE_SERVICE_ROLE_KEY` (plus aliases `SERVICE_ROLE_KEY`, `SUPABASE_SERVICE_KEY`, `SUPABASE_KEY`) | **OFF** in `ai:status` | `cloud-brain` memory/status, `src/supabase.ts`, scripts and ledger reads; `cloud-brain/src/deploy-check.ts` required `SUPABASE_SERVICE_ROLE_KEY` with aliases | Ledger, memory and evidence, not price or execution | Many key aliases are a drift risk; one canonical name per role with explicit alias tests is safer. Read-only SQL unless Chenzo says write. Not needed for a liquidation decision; needed for shared memory and money status. |
| Cloud Brain MCP `BRAIN_TOKEN` | **OFF** | `cloud-brain/src/auth.ts`, `/mcp`, `/_heartbeat`, `/_cron`, `/fix-report` | Control plane only; no signing | Missing token means these routes refuse. Provider routes do not use it today (see finding 3). Keep secret; rotate if it has been shared; never log. |
| Alerts: ntfy `ALERT_NTFY_URL`, `ALERT_NTFY_TOPIC`; Telegram `TELEGRAM_BOT_TOKEN`, `TELEGRAM_CHAT_ID`; keeper webhook `KEEPER_WEBHOOK_URL`, `KEEPER_WEBHOOK_TOKEN` | **OFF** | `src/alerts.ts`, `src/webhook.ts`, `src/finish-plan.mjs`, readiness/gate scripts | Tells Chenzo when the keeper sends, refuses, halts or dies | One configured channel is enough; a half-set channel must refuse. These are not profit sources, but silent failure is a money risk. Set one channel before live. Do not put topics/tokens in docs. |
| Honeycomb relay `RELAY_KEEPER_TOKEN` | **Not shown by `ai:status`; separate Worker secret** | `cloud-brain/src/providers.ts` lists it; `deploy/relay/*` handles webhook/error routes; no Cloud Brain route consumes it | Reporting/relay, no signing | Separate auth boundary; do not reuse the Cloud Brain token. Keep report-only. |
| NodeCloud / NodeCore `NODECLOUD_STAT_API`, `NODECLOUD_KEYS_API`, `NODECORE_API` | **OFF / NOT RECORDED** | Listed in `cloud-brain/src/providers.ts:35-37`, `cloud-brain/src/types.ts`, `cloud-brain/src/deploy-check.ts` optional list; no route consumes them | None | `docs/API-CLIENTS.md` marks NodeCloud and NodeCore **FAILED / NOT RECORDED**; no product shape is known. Do not spend time or keys on them. Remove from optional upload/docs or leave clearly dead. |
| Render `RENDER_API_KEY` | **OFF / no service id** | `cloud-brain/src/providers.ts:49`, `types.ts`, `deploy-check.ts` optional; `docs/API-CLIENTS.md` says FAILED | None | No Render service id or deployment path; rejected. |
| Cloudflare R2 `CLOUDFLARE_ACCESS_KEY_ID`, `CLOUDFLARE_SECRET_ACCESS_KEY`, `CLOUDFLARE_S3_API_ENDPOINT` | **OFF / reserved** | `cloud-brain/src/providers.ts:45-47`, `types.ts`, README marks reserved; no R2 binding or route | Backups only if Cloud Brain needs them | No current route. Do not add keys until a backup job is specified; local `state/` and GitHub/Supabase already hold records. |
| Cloud Brain watch inputs `WATCH_SOURCE_URL`, `WATCH_ACCOUNTS`, `ETH_RPC_URL` | **Not in `ai:status`; unknown/missing** | `cloud-brain/src/deploy-check.ts:72`, `types.ts`; used by watch/cron | Cloud Brain monitoring only | Deploy gate refuses when both watch inputs are missing. Not a provider to develop further until Cloud Brain is actually deployed. |
| Coinbase, MetaMask, Robinhood | **Not present** | No code, env name, route or test anywhere in the repo | None for on-chain liquidation profit | Do not add now. MetaMask is a wallet/key holder, not an edge; putting the operator key in a browser wallet increases risk. Coinbase and Robinhood are custodial/trading venues; they add KYC, counterparty and withdrawal risk and do not help win a liquidation block. Consider only later for read-only balance/off-ramp/accounting after real profit exists and Chenzo chooses a withdrawal path. |

## 3. Gaps that block provider work

1. **Cloudflare account id has two spellings.** `CLOUDFLARE_ACCOUNT_ID` is read
   by `src/model-fallback.ts` and `cloud-brain/src/gemini.ts`;
   `CLOUDFLARE_ACC_ID` is read by `cloud-brain/src/types.ts`,
   `cloud-brain/src/providers.ts`, `cloud-brain/src/deploy-check.ts`, the
   Cloud Brain deploy scripts and docs. One secret cannot satisfy both. Fix one
   canonical reader (accept the other as a documented alias if needed) and add a
   test that shows both Workers AI and deploy read the same value.
2. **1inch has three implementations and two statuses.** `src/api-routes.ts`
   declares it dead; `src/oneinch.ts` is a full read-only client; `src/api-clients.ts`
   duplicates quote/spot/swap and is imported only by tests; Cloud Brain serves
   `/api/price/oneinch`; `docs/API-CLIENTS.md` still describes the old client
   and `ONEINCH_API_KEY`. Freeze money-path work on 1inch and consolidate to one
   client, one endpoint shape and one status. The same check applies to Jupiter:
   `src/api-clients.ts` uses V1 `lite-api.jup.ag/swap/v1/quote` while
   `src/solana.ts` uses the current quote shape; do not keep both as live truth.
3. **Cloud Brain provider routes are before the auth check and share no durable
   rate limit.** `cloud-brain/src/worker.ts:58` calls `handleProviderRoute`
   before `authorize` at line 62. `/api/providers`, `/api/price/oneinch`,
   `/api/quote/uniswap`, `/api/chain/arbitrum`, `/api/chain/solana`,
   `/api/price/coinmarketcap`, `/api/price/cryptocompare` and
   `/api/model/fallback` are publicly callable. They hide key values, but can
   expose which secrets are set and burn paid quotes. `ProviderPacer` in
   `cloud-brain/src/providers.ts:81-100` is an in-memory Map per Worker isolate,
   so the 1 request/second pace is not global. Require `BRAIN_TOKEN` (or a
   separate read token) for paid/provider routes, or explicitly document the
   public ones and add a Durable Object/KV budget before any paid key is set.
4. **Provider status is split across three places.** `src/api-routes.ts` knows
   only 3 working + 10 dead APIs; `src/model-fallback.ts` knows 5 model
   providers; `cloud-brain/src/providers.ts` knows 24 env names; `ai:status`
   reads only `config/ai-resources.json` (so `ARB_ONE_RPC`, `SOL_RPC`,
   `NODECLOUD_*`, `RELAY_KEEPER_TOKEN` and `WATCH_*` are invisible there). A
   single status report should name every provider or mark it unregistered.
5. **Wire only one truth for each chain/price input.** Aave oracle + MultiCall3
   is the live collateral/debt source and needs no API key. CoinMarketCap/CoinDesk
   only price gas and optional token lists. Chainlink is a warning layer. None of
   the model or social/trading providers should enter `src/market.ts` sizing,
   `src/policy.ts`, `src/caps.ts`, or the contract call path.

## 4. Ranked provider action list

| Rank | Priority | Action | Files and tests | Why |
| ---: | --- | --- | --- | --- |
| 1 | **P1 fix** | Resolve the Cloudflare account-id spelling (`CLOUDFLARE_ACCOUNT_ID` vs `CLOUDFLARE_ACC_ID`) with one canonical reader and an explicit alias test; align `config/ai-resources.json`, `.env.example`, `src/model-fallback.ts`, `cloud-brain/src/gemini.ts`, `cloud-brain/src/types.ts`, `cloud-brain/src/providers.ts`, `cloud-brain/src/deploy-check.ts` and the docs. | `tests/model-fallback.test.ts`, `tests/cloudflare-env-names.test.ts`, `cloud-brain/test/02-gemini.test.ts`, `cloud-brain/test/08-deploy-check.test.ts`, `cloud-brain/test/14-providers.test.ts`; docs `CLOUDFLARE.md`, `cloud-brain/README.md`, `cloud-brain/DEPLOY.md`, `docs/KEYS.md` | One key must not silently leave one layer OFF. This is a pure config bug, no money key needed to fix. |
| 2 | **P1 fix** | Make 1inch status unambiguous. Pick `src/oneinch.ts` as the single client or delete it; mark `src/api-clients.ts` legacy/test-only; fix `docs/API-CLIENTS.md` and `ONEINCH_API_KEY` comments; make Cloud Brain `/api/price/oneinch` either refuse on the dead status or call the canonical client with the tested endpoint shape. Do not enable money routing without a same-block quote edge. | `src/api-routes.ts`, `src/oneinch.ts`, `src/api-clients.ts`, `cloud-brain/src/providers.ts`, `scripts/api-routes-check.ts`, `tests/oneinch.test.ts`, `cloud-brain/test/14-providers.test.ts`, `docs/API-CLIENTS.md` | Three implementations and two statuses invite a false READY and wrong fee math. |
| 3 | **P1 security** | Put Cloud Brain provider routes behind `BRAIN_TOKEN` (or a dedicated read token) and add a durable rate budget before any paid quote key is configured. Keep `/status` only if it contains no secret names or values; otherwise gate it too. | `cloud-brain/src/worker.ts`, `cloud-brain/src/providers.ts`, `cloud-brain/test/14-providers.test.ts`, `cloud-brain/test/15-api-routes.test.ts`, `docs/CLOUDFLARE.md` | Paid 1inch/Uniswap calls and provider presence should not be open to the internet; in-memory pacing is per isolate. |
| 4 | **P1 source of truth** | Register the missing provider names in `config/ai-resources.json` / `ai-status` or remove them from the Cloud Brain list: `ARB_ONE_RPC`, `ARB_ONE_WSS`, `SOL_RPC`, `SOL_WSS`, `NODECLOUD_*`, `NODECORE_API`, `RENDER_API_KEY`, `RELAY_KEEPER_TOKEN`, `WATCH_SOURCE_URL`, `WATCH_ACCOUNTS`, `ETH_RPC_URL`, `CLOUDFLARE_ACCESS_KEY_ID`, `CLOUDFLARE_SECRET_ACCESS_KEY`, `CLOUDFLARE_S3_API_ENDPOINT`. Mark NodeCloud/NodeCore/Render/R2 dead with a reason where they remain. | `config/ai-resources.json`, `scripts/ai-status.ts`, `tests/agents-md-numbers.test.ts`, `tests/check-stats.test.ts` or new provider-status test, `cloud-brain/src/deploy-check.ts` | A status command that cannot see a provider cannot prove it is OFF; hidden names are how stale config survives. |
| 5 | **P2 key setup (Chenzo)** | Add `COINMARKETCAP_API_KEY` and `CRYPTOCOMPARE_API_KEY` in project Secrets; optionally `OPENROUTER_API_KEY`. Run `npm run api:routes`; require both price rows READY with positive ETH/USD and PT time. Keep Aave oracle fallback in code. | No code change; `tests/api-routes.test.ts`, `tests/price-usd.test.ts`, `tests/market.test.ts` already cover missing/failed fallback; run `npm run api:routes` and `npm run check:api-routes` | Gives a second ETH/USD source for gas USD, but is not required for collateral pricing and not the edge. |
| 6 | **P2 kill noise** | Remove or keep explicitly dead: `NODECLOUD_STAT_API`, `NODECLOUD_KEYS_API`, `NODECORE_API`, `RENDER_API_KEY`, R2 keys. Do not spend keys or code on them. | `cloud-brain/src/providers.ts`, `cloud-brain/src/types.ts`, `cloud-brain/src/deploy-check.ts`, `docs/API-CLIENTS.md` | No documented product shape, route or service id; `docs/API-CLIENTS.md` already marks them failed/not recorded. |
| 7 | **P2 oracle watch** | Refresh the canonical mainnet watch output so `oracleFeeds` is present; run `npm run watch:mainnet` and inspect `money:capabilities`; keep Chainlink directory failure as UNKNOWN. Never substitute Chainlink for Aave oracle in `market.assess`. | `scripts/liquidation-watch.mjs`, `src/money-capabilities.ts`, `tests/mainnet-oracle.test.ts`, `tests/money-capabilities.test.ts`; runtime command only, no new key | m335 recorded the watch file predated m331 and oracle flags were NOT READ. A read-only sanity layer is useful only when the feed is fresh. |
| 8 | **P3 quote research** | Build one same-block comparator: Uniswap Trading API quote vs on-chain QuoterV2 (`0x61fFE014bA17989E743c5F6cB21bF9697530B21e` on chain 1) and 1inch only if a key is added. Require authenticated route, timeout, price impact, infrastructure fee, gas and exact calldata comparison; reject any route that is not already allowlisted by the contract. | New read-only script + test under `scripts/` and `tests/`; do not change `contracts/`, `src/flash.ts` or `src/market.ts` until a measured edge exists | No quote API is an edge by itself. The live contract only swaps through its allowed on-chain path; an API quote cannot be used unless the route and calldata match. |
| 9 | **P3 chain expansion** | Do not add Arbitrum or Solana money providers now. If Arbitrum is revisited, add at least two RPC hosts with log fallback, confirm the universal contract deployment, and measure qualifying accounts first. If Solana is revisited, choose a real lending venue/program and build a separate tested path; keep `SOL_RPC`/Jupiter read-only until then. | `src/chains.ts`, `config/chains/arbitrum.json`, `src/solana.ts`, `scripts/solana-scan.ts`, `tests/solana.test.ts`, `tests/arbitrum-completeness.test.ts`; no new keys in this task | There is no live Arbitrum/Solana execution path today; spending there cannot help the chain-1 first win. |
| 10 | **Reject now** | Do not add Coinbase, MetaMask or Robinhood code, env names or routes. | None | MetaMask is a wallet/key holder; Coinbase and Robinhood are custodial venues. None wins a liquidation block. Revisit only for read-only accounting/off-ramp after real profit and a Chenzo-chosen withdrawal path. |

## 5. Files inspected

`src/api-routes.ts`, `src/model-fallback.ts`, `src/money-capabilities.ts`,
`src/price-usd.ts`, `src/money-router.ts`, `src/mainnet-oracle.mjs`,
`src/oracle-batch.ts`, `src/oneinch.ts`, `src/api-clients.ts`, `src/solana.ts`,
`cloud-brain/src/providers.ts`, `cloud-brain/src/worker.ts`,
`cloud-brain/src/types.ts`, `cloud-brain/src/gemini.ts`,
`cloud-brain/src/deploy-check.ts`, `cloud-brain/test/14-providers.test.ts`,
`cloud-brain/test/15-api-routes.test.ts`, `scripts/api-routes.ts`,
`scripts/api-routes-check.ts`, `scripts/ai-status.ts`, `scripts/oneinch.ts`,
`scripts/solana-scan.ts`, `config/ai-resources.json`, `.env.example`,
`config/rate-budget.json`, `docs/API-CLIENTS.md`,
`docs/audit/m334-api-routes-2026-12-24.md`,
`docs/audit/m335-integrated-money-capabilities-2026-12-24.md`,
`cloud-brain/README.md`, `cloud-brain/DEPLOY.md`, `docs/CLOUDFLARE.md`,
`docs/KEYS.md`.
