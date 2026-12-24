# Integrated money capabilities (2026-12-24, m335)

[← docs map](../INDEX.md)

Read-only integration of every money capability that needs no new key and no
contract change, in expected payout order, for
`vinnieboy707/aave-keeper-base` on branch `freebuff/e73c5053e6da8751d72ad928`
(rebased onto `7407c24`, which carries m330, m331, m332, m333, m334, m343-m348,
m327 and m337). This bite changes no money path, no key, no contract and no
deploy gate. Nothing was signed or sent. All times are America/Los_Angeles
(PST, UTC-8) unless marked UTC.

Inputs used: [indicators research](../research/indicators-2026-12-23.md)
(m330, section 12, read 2026-12-23 17:50:49-18:19:50 PST),
[money plan](../plan/money-plan-2026-12-23.md) (m333, read 2026-12-24
06:50 PST), [m334 API routes](m334-api-routes-2026-12-24.md) (m334, read
2026-12-24 06:50 PST), the m332 canon, and the Chainlink reference data
directory `feeds-mainnet.json` (305 feeds, HTTP 200, read 2026-12-24
06:48:19 PST).

## 1. What was integrated

| Order | Capability | Module | Tests | What it does now |
| ---: | --- | --- | --- | --- |
| 1 | Liquidation target scoring (m330) | `src/liquidation-score.ts` | `tests/liquidation-score.test.ts` (16 tests) | 11 weighted indicators summing to 100; the four m330 worked scores reproduce at one decimal; any missing or failed read is UNSCORED with the read and fix, never zero; same-asset pairs score `s_move = 0` and `s_debtcoll = 0`; an unarmed same-block bundle removes 2.4 points above $1,000. |
| 2 | Oracle stale and deviation flags (m331) | `src/mainnet-oracle.mjs`, `src/mainnet-oracle.d.mts` | `tests/mainnet-oracle.test.ts` (14 tests, 4 new) | Adds `heartbeatFromDirectory` and `oracleFeedFlag`; adds sourced 86,400 s heartbeats from the directory for CRV/USD, SNX/USD, ENS/USD, 1INCH/USD and USDtb/USD; STALE, DEVIATING, FAILED and UNKNOWN each carry one fix; a non-collateral UNKNOWN feed is `UNKNOWN_NOT_COLLATERAL` (info), not STALE. |
| 3 | Price feeds from working APIs (m334) | `src/price-usd.ts`, `src/api-routes.ts`, gated in `src/money-router.ts` (`priceGateFromEthUsd`) | `tests/money-router.test.ts`, `tests/money-capabilities.test.ts` | Uses the working route order CoinMarketCap, then CoinDesk Data API (CryptoCompare), then Aave oracle; a failed ETH/USD read becomes a FAILED price gate and no route is ranked; the CLI states the price status from API rows without reading a key value. |
| 4 | Replay and arbitrage routing | `src/money-router.ts` | `tests/money-router.test.ts` (7 tests) | One READY list ranked by expected payout USD, then score, then id: scored liquidation targets, `replayVerdict` replay routes with fresh quotes, and `optimiseArbSize` arbitrage routes; zero line, capped argmax and failed price gate all block; no send. |
| 5 | Alerting | `src/money-alerts.ts` | `tests/money-alerts.test.ts` (9 tests) | Sorted alerts for READY routes, oracle flags, price failure/NOT_READ/fallback and working price API OFF/FAILED; `MoneyAlertGate` suppresses repeats for 300,000 ms and escalates at once; CLI prints alerts and sends only with `--send-alerts` and a configured channel. |

New read-only CLI: `scripts/money-capabilities.ts` (`npm run money:capabilities`,
`-- --json`, `-- --send-alerts`). It resolves the watch path only through
`src/watch-output.mjs`, reads API status through `src/api-routes.ts`, and
prints 8 OPEN items with exact steps and costs. It signs nothing, sends no
transaction and writes no file.

## 2. Scoring model (m330 section 12)

Weights, in rank order: `s_swap` 18, `s_bonus` 14, `s_move` 14, `s_oracle` 10,
`s_mech` 10, `s_debtcoll` 7, `s_conc` 6, `s_comp` 6, `s_dorm` 5, `s_cost` 5,
`s_gov` 5; sum 100. Max usable net rate 6.75%; max 24 h fall ETH 20.734%,
BTC 20.963%, LINK 19.179%, eMode basis uses ETH 20.734% as a labelled proxy.
All rules and clamp bounds are the m330 table values, read 2026-12-23
17:50:49-18:19:50 PST.

Worked scores reproduced by `tests/liquidation-score.test.ts`:

| Target | Slice | Score | Source |
| --- | --- | ---: | --- |
| `0xc70ad21c…` | 1,000 WETH, USDT debt | 77.2 | m330 section 12 worked table, read 2026-12-23 17:50:49-18:19:50 PST |
| `0x5fbfd828…` | 0.5 tBTC, $596.63 net | 71.0 | same |
| `0xca686974…` | 1,000 weETH, eMode 1 | 63.4 | same |
| `0xee282645…` | 1,000 weETH, eMode 26 | 61.8 | same |

Without an armed same-block bundle, entries above $1,000 lose 2.4 points
(`0xc70ad21c…` becomes 74.8), which is the `s_comp` change from 0.4 to 0.

UNSCORED rule: a missing read (NOT READ) or a failed read (FAILED) on any
required input returns `{ status: 'UNSCORED', missing: [...] }` with the field
and one fix, and no partial score. A component rule that explicitly handles a
status is not a missing read: an adapter oracle source that returns FAILED
scores 0.6 when the pool mid is within 50 bps of the Aave oracle and 0.3 when
over 50 bps; an UNKNOWN feed scores 0.5 when its age read is under 300 s and
0.3 otherwise. Dormancy activity unknown scores 0.5 by the m330 rule, not
UNSCORED.

## 3. Oracle stale and deviation flags

Directory read at 2026-12-24 06:48:19 PST (S1-style directory
`feeds-mainnet.json`, 305 feeds, HTTP 200) resolved the five previously
UNKNOWN or unvalidated feeds. Full addresses live in `src/mainnet-oracle.mjs`
and were read from that directory; they are stored here as 8-hex prefixes to
keep the docs address rule.

| Feed | Prefix | Asset | Heartbeat | Deviation threshold | Result |
| --- | --- | --- | ---: | ---: | --- |
| CRV/USD | `0xCd627aA…` | CRV | 86,400 s | 1% | Age 29,334 s at m330 S1 17:57:26 PST is below heartbeat: OK |
| SNX/USD | `0xDC3EA94…` | SNX | 86,400 s | 1% | Age 4,350 s: OK |
| ENS/USD | `0x5C00128…` | ENS | 86,400 s | 2% | Age 26,502 s: OK |
| 1INCH/USD | `0xc929ad75…` | 1INCH | 86,400 s | 1% | Age 29,142 s: OK |
| USDtb/USD | `0x66704DAD…` | USDtb | 86,400 s | 0.5% | Listed; USDtb is not collateral (LT 0, bonus 0) |
| ONE USD (USDtb, USAT) | `0x88025072…`, `0xD9428a91…` | USDtb, USAT | absent | absent | UNKNOWN stays; both have LTV 0, LT 0, bonus 0 and cannot be seized as collateral |

`heartbeatFromDirectory(directory, feed)` is used only when the static table
has no entry; a feed absent from the directory stays UNKNOWN and no heartbeat
is guessed. `oracleFeedFlag(row, { collateral })` returns `flag`, `level`,
`message` and one `fix`: OK (info, no fix), STALE (error), DEVIATING (warn),
FAILED (warn, names the Aave oracle price as a separate non-zero read), UNKNOWN
(warn) and UNKNOWN_NOT_COLLATERAL (info) when `collateral: false`. The 52
exchange-rate adapter sources that revert on `latestRoundData` still report
FAILED; their fix is to read the adapter rate or underlying feed.

## 4. Price feeds, replay and arbitrage routing

`priceGateFromEthUsd(result)` converts the m334 price reader result into the
router gate. `READY` requires a positive finite value and keeps the source
(`coinmarketcap`, `cryptocompare` or `aave-oracle`) and UTC read time; a failed
or non-positive read yields `FAILED` with the code and detail. Every route
(`liquidationRoute`, `replayRoute`, `arbitrageRoute`) checks the price gate
first and returns `FAILED` rule `price` when it fails, because gas USD cannot
be valued.

- Liquidation route: `READY` only when the score is `SCORED` and planned net
  USD is positive; net zero or below is `BLOCKED` rule `zero-line`; a null or
  NaN net is `FAILED` rule `net.not_read`; an `UNSCORED` score maps to
  `UNSCORED` with the missing field names.
- Replay route: calls `replayVerdict` with the fresh quote, policy and state.
  The verdict rules map to `BLOCKED` with the same rule name: `revertedTwice`,
  `attemptLimit`, `backoff`, `staleQuote`, `floor`, `cap`, `reserve`. A fresh
  positive quote is `READY` with the quote net; a failed price read is
  `FAILED`.
- Arbitrage route: accepts an `optimiseArbSize` result. `ok: false` is
  `FAILED` rule `arb.failed`; `verdict: 'capped'` is `BLOCKED` rule
  `arb.capped` (the argmax is at or above a safety cap and is not reported
  optimal); `isArbitrage: false` or net zero/below is `BLOCKED` rule
  `arb.zero-line` with `DOES NOT CLEAR` in the reason; only an uncapped
  optimal positive net is `READY`.

`rankReadyRoutes` keeps only `READY` routes with a positive payout, sorts by
expected payout USD descending, then score descending, then id ascending.
`selectBestRoute` returns the first or null. No route can send; replay and
arbitrage results are read-only candidates.

## 5. Alerting

`buildMoneyAlerts` builds and sorts (`error`, `warn`, `info`; then expected
payout; then key):

| Source | Key | Level | Rule |
| --- | --- | --- | --- |
| READY route | `route:<kind>:<id>` | warn at $1,000 or more, else info | Expected payout and score in the message; one fix per route kind |
| Oracle flag | `oracle:<asset or feed>:<flag>` | from the flag | OK is skipped; UNKNOWN_NOT_COLLATERAL stays info |
| Price | `price:unavailable`, `price:not-read`, `price:fallback` | error, info, info | Only a failed read is an error; the Aave oracle fallback is valid |
| Working price API | `api:<id>:off`, `api:<id>:failed` | info, error | Only `coinmarketcap` and `cryptocompare`; OpenRouter and dead APIs stay quiet |

`MoneyAlertGate(repeatMs = 300_000)` sends the first alert for a key, suppresses
repeats inside the window without resetting the timer, sends again at or after
the window, and sends at once when a level rises (`info` to `warn` to `error`).
A lower level after an error does not fire early. `formatMoneyAlerts` prints
PT time, level, key, message and fix; `no money alerts` when empty.

Delivery is not in the pure module. The CLI calls `src/alerts.ts`
`alertConfigFromEnv` and `sendAlert` only when `--send-alerts` is passed and
`alertChannelCount` is above zero; otherwise it prints `FAILED` and exits 1.
In a one-shot run the in-process gate sends each alert once.

## 6. Live read-only CLI run (2026-12-24 07:05:11 PST)

Command: `npm run money:capabilities` (read-only). Result exit 0. Key facts:

| Field | Result | Read time |
| --- | --- | --- |
| Watch block | 26,674,469, readAt `2026-12-20T22:06:15.727Z`, counts checked 97, read 97, failed 0, withDebt 91, hot 22, belowOne 0 | 2026-12-24 07:05:11 PST |
| Oracle flags | NOT READ: the canonical watch file predates m331 and has no `oracleFeeds`; printed as NOT READ and an info alert `oracle:not-read`, never OK | 2026-12-24 07:05:11 PST |
| Price | NOT_READ source `aave-oracle`: CoinMarketCap and CryptoCompare keys are OFF; the keeper price path falls back to the Aave oracle, which this command did not read | 2026-12-24 07:05:11 PST |
| API routes | 13 total: working READY 0, OFF 3 (`OPENROUTER_API_KEY`, `COINMARKETCAP_API_KEY`, `CRYPTOCOMPARE_API_KEY`), FAILED 0, dead 10 | 2026-12-24 07:05:11 PST |
| Routes | NOT READ in this run: no candidate input was supplied; the router is covered by tests | 2026-12-24 07:05:11 PST |
| Alerts | 3 info: `api:coinmarketcap:off`, `api:cryptocompare:off`, `oracle:not-read`; no error or warn | 2026-12-24 07:05:11 PST |

The watch file is tracked history at block 26,674,469 and was not rewritten
(this bite is read-only). `npm run watch:mainnet` is the fix for the oracle
NOT READ row when a fresh watch is wanted; it was not run here because the
oracle row was already stale history and this task only integrates code.

## 7. OPEN items (need money, a key or a contract change; nothing done)

These are also exported as `OPEN_MONEY_ITEMS` in `src/money-capabilities.ts`
and printed by the CLI. Costs and steps come from the m333 money plan
(read 2026-12-24 06:50 PST) unless another read time is named.

| ID | Needs | Capability | Exact step | Cost | Owner |
| --- | --- | --- | --- | --- | --- |
| `open-signer-key` | key | Live keeper send on Ethereum mainnet | Load the live operator key as `PRIVATE_KEY` (or `KEYSTORE_FILE` plus password) on the phone, remove old signer lines in the three env files, confirm readiness `PASS 40/40`, then run `keeper live`. Never paste the key in chat. | $0.00 | Chenzo (PHONE Line P1) |
| `open-price-keys` | key | Working market price feeds | Save `COINMARKETCAP_API_KEY` and `CRYPTOCOMPARE_API_KEY` in Freebuff Settings -> Project settings -> Secrets, then run `npm run api:routes` and confirm both rows are READY. `OPENROUTER_API_KEY` is optional for the model draft. | $0.00 (CoinMarketCap Basic Free 15,000 credits/month; CryptoCompare free tier live-tested) | Chenzo |
| `open-operator-topup` | money | Operator gas headroom to 0.125 ETH ceiling | Optional: send `0.11811833001490016` ETH to the operator so its balance reaches the 0.125 ETH worst-case one-send ceiling. It holds `0.00688166998509984` ETH ($10.49), above the 0.005 ETH floor ($7.62) by $2.87; the finish target needs 0 wei. | $180.11 (0.11811833001490016 ETH at $1,524.82158048 per ETH) | Chenzo (optional) |
| `open-weeth-pool` | contract | Deeper weETH/WETH 0.05% pool | Set `WEETH_DEEPER_POOL` and send the owner `setPathAllowed(weETH -> WETH 0.05%, true)` transaction from the cold owner key; confirm the allowlist on chain. Extra measured net +$22,584.06 re-sized, +$556.42 at the same size. | $0.014824 owner gas at block 26,666,174 ($0.01 at live spot; 47,090 gas) | Chenzo (cold owner key) |
| `open-min-profit` | contract | Owner floor `setMinProfitBps(1)` | Send the owner `setMinProfitBps(1)` transaction and read `minProfitBps()` back as 1. Live value is 10 and this is not needed for the first win. | $0.01 at live spot; at most $1.00 owner gas ceiling | Chenzo (cold owner key) |
| `open-universal-deploy` | contract | Universal executor on Base and Arbitrum, fixed-source mainnet redeploy | Fund `DEPLOY_KEY` and write a fresh `state/deploy-gate-stage.json` row, approve the deploy, run the universal deploy on each chain, then send the cold-owner setup calls and verify source on each explorer. Base has old history only; Arbitrum has 0 qualifying accounts in the last screen. | $0.14 deploy gas per chain + $7.62 (0.005 ETH) floor per chain; each owner setup call capped at $1.00 | Chenzo |
| `open-alert-channel` | key | Alert delivery to a phone or webhook | Set one channel on the phone: `ALERT_WEBHOOK_URL`, or `TELEGRAM_BOT_TOKEN` with `TELEGRAM_CHAT_ID`, or `ALERT_NTFY_URL` with `ALERT_NTFY_TOPIC`. Then `npm run money:capabilities -- --send-alerts` delivers READY route and stale oracle alerts. Never paste a token in chat. | $0.00 | Chenzo (PHONE) |
| `open-oneinch-route` | key | 1inch Classic Swap alternate swap route | Measure a same-block quote edge against the current two-hop Uniswap V3 path first, then add an `ONEINCH_API` key and make the owner allowlist change the route needs. Do not switch on without a measured edge: the 30 bps non-stable fee already equals the slippage allowance. | $0.00 Dev plan (100,000 calls/month, 60 rpm); x402 $0.00018 per call with $2 minimum; Dev infrastructure fee 10 bps stable and 30 bps non-stable | Chenzo |

Why each stays OPEN: the first three need Chenzo's key, wallet or optional
money; the weETH pool, floor and universal deploy are owner-key contract
transactions; the alert channel is a phone secret; 1inch needs a key plus an
owner allowlist change and has no measured quote edge yet.

Items read-only and not switched on, with no money or key needed: the flash
arbitrage scanner stays blocked because all 60 live rows at 2026-12-22 06:08:02
PST are `DOES NOT CLEAR` (best at $100 is Ethereum -$0.86421467 and Arbitrum
-$0.51513318); the router now requires an uncapped optimal positive net before
any arbitrage route is READY. Solana, the Base old v4 contract, the Arbitrum
old 4-argument executor and the zero-liquidity cbBTC/WETH 1% pool stay
unavailable or blocked as recorded in the m333 money plan. The 52 adapter
oracle checks, peg and basis volatility, per-account last activity,
`0xca686974…` crossing history, the 7 unread watchlist accounts and the two
ONE USD heartbeats remain NOT MEASURED, NOT READ or UNKNOWN as recorded in
m330.

## 8. Test red then green proofs

Each break was made in place, the focused test run, the file restored by exact
edit and the SHA-256 checked identical to the pre-break hash. Full rows are in
[TEST-RED-PROOFS.md](../TEST-RED-PROOFS.md).

| Guard | Break | Red run (exit 1) | Green rerun (exit 0) |
| --- | --- | --- | --- |
| Scoring weights and worked scores | `s_bonus` weight 14 -> 13 | `tests/liquidation-score.test.ts` at 2026-12-24 07:06:33 PST: 16 tests, 10 pass, 6 fail, `99 !== 100`; SHA-256 `f5a78b05…` restored | 2026-12-24 07:06:52 PST: 16 pass, 0 fail |
| Oracle directory heartbeat | CRV/USD 86,400 s -> 3,600 s | `tests/mainnet-oracle.test.ts` at 07:06:33 PST: 14 tests, 13 pass, 1 fail, `3600 !== 86400`; SHA-256 `47a1112d…` restored | 07:06:52 PST: 14 pass, 0 fail |
| Price gate blocks a failed ETH/USD read | `priceGateFailure` returned null for READY or FAILED | `tests/money-router.test.ts` at 07:06:33 PST: 7 tests, 3 pass, 4 fail, price-gate checks got `READY` vs `FAILED` (a simultaneous weight break also showed 76.6 vs 77.2); SHA-256 `967132ad…` restored | 07:06:53 PST: 7 pass, 0 fail |
| Alert gate repeat window | `>=` -> `>` at the 300,000 ms boundary | `tests/money-alerts.test.ts` at 07:06:34 PST: 9 tests, 8 pass, 1 fail, `[]` vs `['oracle:WETH:STALE']`; SHA-256 `c8394bdb…` restored | 07:06:53 PST: 9 pass, 0 fail |
| Non-collateral oracle flag stays info | Forced `collateral: true` for every watch row | `tests/money-capabilities.test.ts` at 07:06:34 PST: 9 tests, 6 pass, 3 fail, `UNKNOWN` vs `UNKNOWN_NOT_COLLATERAL`; SHA-256 `fb9c7d98…` restored | 07:06:53 PST: 9 pass, 0 fail |
| Capped arbitrage is BLOCKED | Bypassed `size.verdict !== 'optimal'` with `&& false` | `tests/money-router.test.ts` at 07:07:03 PST: 7 tests, 6 pass, 1 fail, `'READY' !== 'BLOCKED'`; SHA-256 `967132ad…` restored | 07:07:15 PST: 7 pass, 0 fail |
| OPEN item exact cost survives | WeETH pool cost `$0.014824` -> `$0.0148` | `tests/money-capabilities.test.ts` at 07:07:03 PST: 9 tests, 7 pass, 2 fail, regex `/\$0\.014824/` did not match; SHA-256 `fb9c7d98…` restored | 07:07:15 PST: 9 pass, 0 fail |

Combined focused run after all restores: 55 tests, 55 pass, 0 fail, 0 cancelled,
0 skipped, exit 0.

## 9. Checks

| Check | Exit | PT time | Result |
| --- | ---: | --- | --- |
| `npm run lint` | 0 | 2026-12-24 07:15:10-07:15:43 PST | strict, docs and the lint chain pass |
| `npm test` | 0 | 2026-12-24 07:22:53-07:28:00 PST | 2,744 tests, 2,744 pass, 0 fail, 0 cancelled, 0 skipped; 320 suites; 245 unit files |
| `npm run verify` | 0 | 2026-12-24 07:28:18-07:35:45 PST | full verify chain passes on the final tree |
| `npm run check:stats` | 0 | 2026-12-24 07:36:09-07:36:11 PST | unit 2,744 in 245 files; 5 rules, 0 failed |
| `npm run check:docs` | 0 | 2026-12-24 07:36:11 PST | 112 documents; links, anchors, fences, headings and npm scripts agree |

Limits: no key was set or read and no key value was printed; no send,
signature, contract change or deploy gate call was made; no live chain read
was needed for this bite (the directory HTTP read at 06:48:19 PST and the
canonical watch file read are the only inputs); the router and report
integration are proven with fake or fixture candidate inputs because the live
keeper does not yet feed scores into them; `npm test` in this workspace
requires the compiled contract artifact (`npm run compile:contract`) for the
existing spec and audit tests.

## 10. What needs Chenzo

1. Load the operator key on the phone (OPEN `open-signer-key`, B1/B3/B4/B10,
   $0) so the keeper can become live.
2. Save `COINMARKETCAP_API_KEY` and `CRYPTOCOMPARE_API_KEY` in project Secrets
   (OPEN `open-price-keys`, $0 free tiers) so the price gate can use a working
   market feed instead of only the read-only CLI's NOT_READ state.
3. Choose whether to send the optional operator top-up of
   `0.11811833001490016` ETH ($180.11); it is not needed for the finish target.
4. Decide on the owner calls and deploys: weETH/WETH 0.05% `setPathAllowed`
   ($0.014824), `setMinProfitBps(1)` ($0.01 spot, $1.00 ceiling), and the
   Base/Arbitrum universal deploy plus fixed-source mainnet redeploy ($0.14
   gas + $7.62 floor per chain). None was sent.
5. Set one alert channel on the phone ($0.00) if phone or webhook delivery is
   wanted, and decide on the 1inch Classic Swap key and allowlist change only
   after a measured quote edge.
