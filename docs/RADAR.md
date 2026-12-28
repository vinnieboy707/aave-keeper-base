# Opportunity radar — read-only wide scan

[← docs map](INDEX.md)

The opportunity radar is the wide, read-only view the keeper was missing. It
watches liquidations ahead of the 1.00 line, routes and price gaps across the
venues the repo knows, every chain, venue, explorer and RPC host, all 18
approved flash-lender provider ids, and it says plainly what it cannot see. A
failed read is `FAILED` and an alert record; it is never zero and never silence.

- Library and alert rules: `src/opportunity-radar.ts`
- Registry: `config/opportunity-radar.json`
- Runner: `scripts/opportunity-radar.ts` (`npm run radar:scan`)
- Alert rules tests: `tests/opportunity-radar.test.ts` (14 tests)
- Snapshot read 2026-12-26 11:06:26 PST: `data/radar/snapshot-2026-12-26.json`
- Alert records: `data/radar/alerts-2026-12-26.jsonl` (1,260 records)
- Near-miss records: `data/radar/near-misses-2026-12-26.jsonl` (35 records)
- History append (gitignored): `state/radar/history.jsonl`

Read-only: the radar does not sign, send, or move money, does not change a
contract and does not print a key or a keyed URL. Cost is $0; the only paid
sources found are named below for Chenzo's money decision.

## What the radar sees now

Counts from the 2026-12-26 snapshot:

| Item | Seen | Not seen / failed | Source and read time |
| --- | ---: | --- | --- |
| Chains | 4 of 8 (`ethereum`, `base`, `arbitrum`, `solana`) | 4 not wired (`optimism`, `polygon`, `bnb`, `avalanche`); 0 FAILED | live RPC probes 2026-12-26 11:06 PST plus config |
| Venues | 16 of 18 rows (4 covered with live quotes, 12 partial) | 2 not wired (`velodrome`, `oneinch`); 0 FAILED | `config/opportunity-radar.json`, venue-lender matrix 2026-12-24 03:52-03:56 PST |
| Pairs with live quotes | 4 (`ethereum:WETH/USDC`, `base:WETH/USDC`, `arbitrum:WETH/USDC`, `solana:SOL/USDC`) | only 2 quote sizes in the committed snapshot; new pairs need paced live quotes | venue-lender matrix 2026-12-24 |
| Routes quoted | 16 cycles (12 EVM + 4 Solana) | 0 positive net after every fee; best Base `-15.53 bps` (`-2.42 USD`), Ethereum `-512.06 bps`, Arbitrum `-174.95 bps`, Solana `-11.80 bps` | venue-lender matrix 2026-12-24 |
| Base Uniswap V3 pool rows known | 15 | depth by size only for WETH/USDC at 2 sizes | `data/base-venues.json` 2026-12-18 |
| Mainnet Aave V3 borrowers discovered from logs | 91,154 addresses from 943,290 Borrow events | full history not refreshed after 2026-12-20 16:07:17 PST | `aave-full-mainnet-2026-12-20.json` |
| Mainnet accounts with debt now | 28,411 (9,291 over $10k) | only the health sweep below covers all 91,750 addresses | 2026-12-20 16:07:17 PST |
| Mainnet addresses health-swept | 91,750, 0 failed | 1,206 below 1.00 (`$40.44` total debt, mostly dust) | `aave-health-sweep-2026-12-25.json` read 2026-12-25 00:54:27 to 01:02:01 PST |
| Base accounts seen | 14 in a 2,000-block Borrow window | full borrower set NOT discovered; Etherscan free refuses Base | audit 2026-12-20 13:33:19 PST |
| Arbitrum accounts seen | 25 in a 10,000-block Borrow window | full borrower set NOT discovered | audit 2026-12-20 13:33:35 PST |
| Approved lender ids | 18 | 15 can borrow today (one-tx callback + live chain); 9 have a numeric fee for true-net math; 9 have UNKNOWN numeric fee | venue-lender matrix 2026-12-24 03:52-03:54 PST |
| Watchlist accounts | 97 (84 with debt), top 25 closest listed | only watchlist accounts above 1.00; not every near-line mainnet borrower | dive-board 2026-12-25 19:31:07 PST |

## Part 1 — liquidations ahead of time

- **Full mainnet borrower discovery** is present from chain logs and reads every
  account's Aave V3 state (`getUserAccountData`, raw BigInt at 18 decimals).
- **Base and Arbitrum full discovery are not complete.** The committed scans
  cover short Borrow windows only. Etherscan V2's free plan refuses Base
  (`Free API access is not supported for this chain`); Arbitrum free log reads
  are limited to a 5,000-block window on `arb1.arbitrum.io/rpc`. This is marked
  `FAILED` in the snapshot with the reason, not padded.
- **Per-borrower history**: health sweep (2026-12-25) and crossing history
  (2026-12-22) keep health over time; `crossing-eta-2026-12-20` holds real
  health change over a 36.5-minute window and gives time to 1.00. A flat or
  failed account has no ETA; a failed sample is `FAILED`.
- **Two separate lists** below 1.00: 1,138 first-time never-liquidated accounts
  (`$7.30289090` debt) and 68 previously liquidated accounts still owing debt
  (`$33.14122520` debt), from 35,306 LiquidationCall logs and 14,523 liquidated
  accounts. Above 1.00 on the 97-account watchlist: 47 first-time near-line
  accounts and 0 previously-liquidated near-line accounts.
- **Closest to 1.00 with real health change** (dive-board 2026-12-25 19:31:07
  PST; weETH collateral, nearest gap is the percent market move to the Aave
  trigger): `0xe83f59...` health 1.000858, debt `$3,491,329.08`, gap `-0.026447%`;
  `0x47f660...` health 1.000860, debt `$1,769,024.00`, gap `-0.026279%`;
  `0x6ddb8e...` health 1.000899, debt `$1,572,949.19`, gap `-0.022360%`.
  `crossing-eta` top25 carries real change and ETA from 2026-12-20 (outside
  24h; kept as history, not counted as a last-24h alert).
- **Collateral oracle vs market gap**, alerted at `[5, 10, 25, 50, 100, 250, 500]`
  bps, not only at 1.00. From dive-board 2026-12-25 19:31:07 PST: 7 crossed a
  level (`weETH -11.21 bps`, `wstETH -7.52`, `sUSDe -19.42`, `cbETH -21.14`,
  `AAVE +45.72`, `cbBTC -10.25`, `osETH +1726.01`); 5 stayed below the first
  level as near misses (`WETH -0.40`, `USDe +4.28`, `WBTC -0.53`, `USDT +4.00`,
  `USDC +0.40`); `syrupUSDT` is `FAILED` (missing price) and recorded as a
  failed-read alert.

## Part 2 — routes, gaps and true net

- **Watched pairs now**: `WETH/USDC` on Ethereum, Base and Arbitrum, and
  `SOL/USDC` on Solana, quoted through the venue-lender matrix. Each pair has
  4 cycles at 2 sizes (`1 WETH`/`$10,000 USDC`, or `1 SOL`/`$1,000 SOL`), 16
  route cycles recorded in total.
- **Every fee**: cycle net is gross gap minus venue fees embedded in the live
  quote, minus the lender fee and network fee. `trueNetByLender` recomputes true
  net for all 18 lender ids; a lender with UNKNOWN fee produces `FAILED`, never
  zero. Solana has no flash lender wired and is recorded `FAILED` for true net.
- **Venue coverage**: Uniswap V3 has live cycles on 3 chains; Aerodrome
  Slipstream and PancakeSwap V3 have live cycles; Uniswap V2, Uniswap V4,
  SushiSwap, Curve, Balancer V2, Balancer V3, Camelot, Morpho, Euler, Fluid,
  Spark, Compound and DODO have contract or factory reads only; Velodrome and
  1inch are not wired. The 15 Base pool rows cover WETH/USDC, cbETH, wstETH,
  weETH, cbBTC, EURC, AAVE and tBTC paths.
- **No positive net was found.** Best cycles: Base `-15.5261 bps`
  (`-$2.420267`, Uniswap V3 vs Aerodrome), Ethereum `-512.0565 bps`
  (`-$79.93`), Arbitrum `-174.952 bps` (`-$27.30`), Solana `-11.7973 bps`
  (`-$0.071`). These are real quotes, not an edge claim.
- **Gap forming history**: only one committed route snapshot timestamp exists
  (2026-12-24), so forming-gap history has n=1 and the radar does not invent a
  move. Every scan appends to `state/radar/history.jsonl`; once two scans exist
  the `route_gap_forming` rule compares them.
- **Cross-chain gaps**: not measured, no bridge quote exists in the committed
  data, and the snapshot says so. Bridge cost is not counted because no
  cross-chain route is claimed.

## Part 3 — chains, venues, explorers and RPC hosts

| Chain | Wired | What reads it | Can see | Cannot see |
| --- | --- | --- | --- | --- |
| Ethereum mainnet (1) | yes | Etherscan V2, Tenderly, publicnode, drpc | 91,154 borrowers, 28,411 with debt, 91,750 health sweeps, 35,306 liquidation logs, oracle gaps, WETH/USDC cycles | continuous sub-minute refresh; only 4 venue families have live quotes |
| Base (8453) | yes, partial | publicnode, drpc, Tenderly, Aave pool | Aave state, 14 users in a 2,000-block window, 15 pool rows, WETH/USDC cycles | full borrower history; Etherscan free refuses Base; most venue families unquoted |
| Arbitrum One (42161) | yes, partial | arb1.arbitrum.io, publicnode, Aave pool | Aave state, 25 users in a 10,000-block window, WETH/USDC cycles | full borrower history; free log window 5,000 blocks |
| Solana | yes, partial | Solana RPC, Jupiter | SOL/USDC cycles on 4 venues, SOL price | no Aave, no flash lender, no full borrower discovery, no Helius/Solscan key |
| Optimism (10) | no | RPC probe only | RPC answers | no chain config, pool address, log reader or Velodrome reader |
| Polygon (137) | no | RPC probe only | RPC answers | no chain config, pool address or route reader |
| BNB Chain (56) | no | RPC probe only | RPC answers | no chain config, Pancake venue reader or pool address |
| Avalanche C-Chain (43114) | no | none | nothing | no recorded free RPC endpoint, pool config or reader |

**Explorers and data sources**: Etherscan V2 with the single
`ETHERSCAN_API_KEY` answered OK live on chain 1 at 2026-12-26 11:06 PST; free
plan is 3 calls/s (paced 500 ms) and refuses Base without a paid plan. Chain
explorers (Basescan, Arbiscan, Optimism Etherscan, Polygonscan, BscScan,
Snowtrace), Solscan and Helius are listed with purpose, status and missing key;
the 2026-12-23 host sweep is the recorded prior state. Every RPC host in the
config was probed once live on 2026-12-26 with 400 ms spacing: all 11 recorded
hosts answered OK, 0 rate limits, 0 failed probes. `base.drpc.org` answered OK
today but hit an HTTP 429 public rate limit once on 2026-12-24 03:54:15 PST,
recorded in the snapshot.

## Part 4 — all 18 approved flash-lender ids

Approved ids: 18. **Borrowable today: 15 of 18** (one-transaction callback and
at least one LIVE chain). **True net ready: 9 of 18** (numeric fee known for
true-net math). **Docs integrated: 9 of 18** (numeric fee recorded from live
read or vendor docs). Fee UNKNOWN and true net `FAILED`: 9 ids (Morpho Blue 3,
Compound V3 5, Euler V2 6, Equalizer 9, dYdX Solo Margin 10, Balancer V3 13,
Uniswap V4 14, DODO 17, Fluid 18). Not borrowable (no one-tx callback): ids 5,
9 and 10.

Lender rows in the snapshot carry entry function, callback, live chain list,
fee in bps with source URL and California read time, available WETH/USDC
liquidity from the 2026-12-24 live read, docs URL and read time, integration
status and doc integration status. A fee that is not stated is written
`UNKNOWN` and its true net is `FAILED`; no value is copied from memory.

## Part 5 — out of reach, alerts and cost

Every item in `outOfReach` and `needsChenzo` in
`data/radar/snapshot-2026-12-26.json` is one of these:

1. **Alert delivery needs Chenzo's secret.** `ALERT_NTFY_URL`,
   `ALERT_NTFY_TOPIC`, `ALERT_WEBHOOK_URL` and Telegram variables are not set.
   The radar records every alert and near miss locally and sent nothing; each
   record says `NOT_SENT_NO_DELIVERY_CHANNEL`.
2. **Etherscan V2 paid plan is a Chenzo money decision** for Base and faster
   multi-chain logs. The free key is present and worked on chain 1 today.
3. **Base and Arbitrum full historical borrower discovery** need either that
   paid plan or approval for a long paced free log scan; the current windows
   are short and marked `FAILED`.
4. **Unwired chains** (Optimism, Polygon, BNB Chain, Avalanche) need Chenzo's
   priority decision and a recorded free Avalanche endpoint; no paid key is
   needed for the first three probes.
5. **1inch and Solana keys** (`ONEINCH_API` dead/refused, `HELIUS_API_KEY` and
   `SOLSCAN_API_KEY` unset) need a key or a source choice.
6. **Lender fee facts** for the 9 `UNKNOWN` ids need a contract read or vendor
   confirmation; true net stays `FAILED` until then.
7. **Full route and pair coverage at all five sizes** needs paced live quote
   scans per venue; the current committed quotes are 4 pairs at 2 sizes.
8. **Scheduling every 15 minutes** needs a runner decision; this run is a
   snapshot plus 12 paced live probes.
9. **Route capture** needs an executor entry point; the live contract has
   liquidation only, no arbitrage entry point.

**Alert rules and tests**: 14 tests in `tests/opportunity-radar.test.ts` cover
every new rule: oracle gap level and direction, gap below level no alert,
missing/zero price `FAILED`, first-time near line, previously-liquidated near
line, below line plus zero-debt/far refusal, true net after every lender fee,
positive-net alert and zero-net no alert, gap forming toward profit and gap
moving away no alert, failed read loud alert, dedupe, time to 1.00 from real
change, alert text fields, lender count and coverage summarise. The test file
was run red before implementation (`RED_EXIT=1`, 14 failures because the module
did not exist) and green after (`GREEN_EXIT=0`, 14 pass).

**First real alerts it would have fired in the last 24 hours** (backcast from
committed reads at 2026-12-25 00:53-01:02 PST and 19:31:07 PST; no message was
actually sent):

- 1,206 below-line alerts: 1,138 first-time never-liquidated accounts and 68
  previously-liquidated accounts still owing debt (top debt samples are dust;
  the meaningful accounts are in the near-line list).
- 47 near-line first-time alerts above 1.00 on the 97-account watchlist, led by
  example address, not ours — `0xe83f596297dc4ebbd97e7e17843716103cddbdf6` (health 1.000858, debt
  `$3,491,329.08`, weETH, nearest trigger gap `-0.026447%`, read 2026-12-25
  19:31:07 PST).
- 7 oracle-vs-market gap alerts: `weETH -11.21 bps` at the 10 bps level,
  `wstETH -7.52` at 5 bps, `sUSDe -19.42` at 10 bps, `cbETH -21.14` at 10 bps,
  `AAVE +45.72` at 25 bps, `cbBTC -10.25` at 10 bps, `osETH +1726.01` at
  500 bps, plus `syrupUSDT FAILED` for missing price. Read 2026-12-25
  19:31:07 PST.
- 35 near misses recorded: 30 watchlist accounts between 1.05 and 1.10 and 5
  oracle gaps below the first 5 bps level.
- 0 positive-net route alerts: no route was positive in the committed quotes
  (2026-12-24, outside the 24-hour window); route forming has n=1 and no move is
  invented.

**Cost of one scan**: 12 live requests in 5.5 seconds, 0 rate limits, $0 (this
runner). A full mainnet health sweep from the committed record cost 367 health
chunks + 209 liquidation chunks in 8 minutes 36 seconds (2026-12-25 00:53:25 to
01:02:01 PST). The snapshot stores both numbers and the paid sources that would
need Chenzo's money. Requests are paced per host (400 ms live probe, 300 ms
mainnet health, 500 ms base, 2,000 ms arbitrum) and every failed read is
recorded as `FAILED`.


## System 1 pipeline (price feeds -> scout -> executor -> replay -> alerts)

- Library: `src/system-one.ts`; runner: `scripts/system-one.ts` (`npm run system:one`); tests: `tests/system-one.test.ts` (13 tests).
- **Price feeds.** `buildPriceFeedStatus` records each source as LIVE, CONFIGURED, NEEDS_KEY, FAILED or NOT_WIRED: Aave V3 oracle all-price ping on Ethereum, Base and Arbitrum; Chainlink AggregatorV3 `latestRoundData` ETH/USD on Ethereum; venue QuoterV2 reads on the three executable WETH/USDC pairs; CoinMarketCap and CoinDesk price APIs (keys); Supabase relay (credentials); alert channels and keeper webhook; inbound price webhook validator (`readPriceWebhook`, no relay route wired).
- **Scout.** `scanAllRoutes` walks every pair x venue x enabled lender on the chain, both directions, from the live loan-source list, and keeps only a fresh quote at the trigger block and time with a strictly positive net after gas, L1 fee, swap fees and the chosen lender's fee. Every failed combination keeps a named rejection (`stale_quote`, `quote_failed`, `costs_missing`, `net_not_positive`, `lender_fee_unknown`, `lender_not_on_chain`).
- **Executor gate.** `checkLenderRequirements` checks live balance/capacity, fee, chain-correct pool, path allowlist, initiator, same-tx repayment, contract bytecode hash and owner payout. `runSystemOnePass` refuses loudly with the first failing reason code and never calls the sender.
- **Replay and alerts.** `runSystemOnePass` verifies the receipt repaid the lender and paid owner `0xbdf5cC5F73e81E5BE2d495f04BAc1A864372407a`, alerts the send, then runs `runReplayLoop` with a fresh quote per pass until the gap closes, a cap is hit or two reverts happen. `deliverSystemOneAlerts` sends route/send/refusal/replay-stop alerts or reports `NOT_SENT_NO_DELIVERY_CHANNEL`.
- **Live read-only pass 2026-12-28 12:16 PST.** LIVE: Aave oracle Ethereum block 26731147, Base 76493219, Arbitrum 537540233; Chainlink ETH/USD 1549.52781488 (age 841s); venue quotes Ethereum block 26731148, Base 76493259, Arbitrum 537540283. Scanned 112 combinations, 0 positive net, 0 errors. NEEDS_KEY: CoinMarketCap, CryptoCompare, Supabase, alert channels, keeper webhook. NOT_WIRED: inbound price webhook relay route. Alert delivery: NOT_SENT_NO_DELIVERY_CHANNEL.
- **Remaining before a live send.** Code work not done in this read-only pass: wire a live sender into `runSystemOnePass.submit`, wire tx-receipt log proof, and wire replay into the runner. Chenzo inputs needed: open send gate with keeper key, alert channel key, price API keys (`COINMARKETCAP_API_KEY`, `CRYPTOCOMPARE_API_KEY`), Supabase relay credentials, and a positive live route.
