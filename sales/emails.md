# Outreach drafts — approval needed

Status: 10 drafts, 0 sent. `RESEND_API_KEY` was not in the environment and not in the Google Drive "Untitled document" checked on 2026-12-31. No sending domain could be checked. Chenzo must approve this exact text and provide a key plus a verified sender before any send.

Rules kept: no secrets in this file; no guessed emails; one link per email (the product page); plain text; no hype; no claims beyond what the product page and docs say.

To send after approval:
1. Export `RESEND_API_KEY` and `FROM_EMAIL` (a sender on a domain verified in Resend) in the shell. Do not save them in a file.
2. Run `node sales/send-resend.mjs` for a dry run.
3. Run `node sales/send-resend.mjs --send`. The script checks the domain is verified in Resend before sending.
4. The same drafts are in `sales/emails.json` for the script.

---

## 1. KORS — a@kors.vc
Subject: Aave V3 mainnet health feed for KORS

Hi Antony and team,

I am Chenzo. I run aave-keeper-base, an Aave keeper project, and I built a small paid API that returns live Aave V3 account health.

Each call reads one pinned Ethereum block and returns health factor, total debt, total collateral, liquidation threshold and the nominal 5% liquidation bonus for 97 mainnet accounts with at least $100k debt. A failed read returns 503, never a stale or zero number.

I saw KORS runs its own liquidations, including Aave V3 on Ethereum mainnet. This feed is point-in-time, not block-speed, so it may fit as a cross-check.

The free tier is 100 calls a day, no card. The paid plan is $29 a month for up to 300,000 calls a month (10,000 a day).

Docs and a free key: https://aave-health-api.chronos707.workers.dev/

Would a free test key be useful?

Chenzo

---

## 2. DeFi Saver — contact@defisaver.com
Subject: Aave V3 health data for liquidation protection checks

Hi DeFi Saver team,

I am Chenzo. I run aave-keeper-base, an Aave keeper project, and I built a small paid API that returns live Aave V3 account health.

Each call reads one pinned Ethereum block and returns health factor, total debt, total collateral, liquidation threshold and the nominal 5% liquidation bonus for 97 mainnet accounts with at least $100k debt. A failed read returns 503, never a stale or zero number.

I saw DeFi Saver automates Aave v3 liquidation protection. Health checks near the threshold need a reliable second source, and this feed covers mainnet accounts above $100k debt. It is point-in-time, not a streaming feed.

The free tier is 100 calls a day, no card. The paid plan is $29 a month for up to 300,000 calls a month (10,000 a day).

Docs and a free key: https://aave-health-api.chronos707.workers.dev/

Would a test key help your team check it?

Chenzo

---

## 3. PaladinFi — support@paladinfi.com
Subject: Aave V3 mainnet health feed for PaladinFi

Hi PaladinFi team,

I am Chenzo. I run aave-keeper-base, an Aave keeper project, and I built a small paid API that returns live Aave V3 account health.

Each call reads one pinned Ethereum block and returns health factor, total debt, total collateral, liquidation threshold and the nominal 5% liquidation bonus for 97 mainnet accounts with at least $100k debt. A failed read returns 503, never a stale or zero number.

I saw PaladinFi sends Aave V3 health alerts across 7 chains. This feed covers Ethereum mainnet only, so it may fit as a second source for mainnet accounts.

The free tier is 100 calls a day, no card. The paid plan is $29 a month for up to 300,000 calls a month (10,000 a day).

Docs and a free key: https://aave-health-api.chronos707.workers.dev/

Would a free test key be useful?

Chenzo

---

## 4. CryPrice — support@cryprice.dev
Subject: Aave V3 mainnet watchlist feed for CryPrice

Hi CryPrice team,

I am Chenzo. I run aave-keeper-base, an Aave keeper project, and I built a small paid API that returns live Aave V3 account health.

Each call reads one pinned Ethereum block and returns health factor, total debt, total collateral, liquidation threshold and the nominal 5% liquidation bonus for 97 mainnet accounts with at least $100k debt. A failed read returns 503, never a stale or zero number.

I saw CryPrice shows Aave V3 health factor and liquidation proximity in a read-only dashboard. This feed is mainnet-only and returns a whole watchlist in one call, so it may fit as a second source for those accounts.

The free tier is 100 calls a day, no card. The paid plan is $29 a month for up to 300,000 calls a month (10,000 a day).

Docs and a free key: https://aave-health-api.chronos707.workers.dev/

Would a test key help you compare it with your current reads?

Chenzo

---

## 5. InRange — support@inrange.ai
Subject: Aave V3 mainnet health feed for InRange dashboards

Hi InRange team,

I am Chenzo. I run aave-keeper-base, an Aave keeper project, and I built a small paid API that returns live Aave V3 account health.

Each call reads one pinned Ethereum block and returns health factor, total debt, total collateral, liquidation threshold and the nominal 5% liquidation bonus for 97 mainnet accounts with at least $100k debt. A failed read returns 503, never a stale or zero number.

I saw InRange builds Aave health dashboards and risk alerts for funds. This feed is a small mainnet watchlist, not a full portfolio service, so it may fit as an extra data source.

The free tier is 100 calls a day, no card. The paid plan is $29 a month for up to 300,000 calls a month (10,000 a day).

Docs and a free key: https://aave-health-api.chronos707.workers.dev/

Would a test key help your team see if it fits?

Chenzo

---

## 6. DeFi Monitor — contact@defi-monitor.com
Subject: Aave V3 mainnet health feed for DeFi Monitor

Hi DeFi Monitor team,

I am Chenzo. I run aave-keeper-base, an Aave keeper project, and I built a small paid API that returns live Aave V3 account health.

Each call reads one pinned Ethereum block and returns health factor, total debt, total collateral, liquidation threshold and the nominal 5% liquidation bonus for 97 mainnet accounts with at least $100k debt. A failed read returns 503, never a stale or zero number.

I saw DeFi Monitor tracks Aave V3 health factor alerts and a live liquidation feed. This feed gives a pinned-block snapshot of 97 mainnet accounts in one call, so it may fit as another check alongside your alerts.

The free tier is 100 calls a day, no card. The paid plan is $29 a month for up to 300,000 calls a month (10,000 a day).

Docs and a free key: https://aave-health-api.chronos707.workers.dev/

Would a free test key be useful?

Chenzo

---

## 7. Veynt — veyntapp@gmail.com
Subject: Aave V3 mainnet health feed for Veynt

Hi Veynt team,

I am Chenzo. I run aave-keeper-base, an Aave keeper project, and I built a small paid API that returns live Aave V3 account health.

Each call reads one pinned Ethereum block and returns health factor, total debt, total collateral, liquidation threshold and the nominal 5% liquidation bonus for 97 mainnet accounts with at least $100k debt. A failed read returns 503, never a stale or zero number.

I saw Veynt alerts borrowers when Aave, Spark or Morpho positions get close to liquidation. This feed covers Ethereum mainnet Aave V3 only, so it may fit as a second check for those accounts.

The free tier is 100 calls a day, no card. The paid plan is $29 a month for up to 300,000 calls a month (10,000 a day).

Docs and a free key: https://aave-health-api.chronos707.workers.dev/

Would a test key help you compare it with your own reads?

Chenzo

---

## 8. Block Analitica — info@blockanalitica.com
Subject: Aave V3 mainnet watchlist data for Block Analitica

Hi Block Analitica team,

I am Chenzo. I run aave-keeper-base, an Aave keeper project, and I built a small paid API that returns live Aave V3 account health.

Each call reads one pinned Ethereum block and returns health factor, total debt, total collateral, liquidation threshold and the nominal 5% liquidation bonus for 97 mainnet accounts with at least $100k debt. A failed read returns 503, never a stale or zero number.

I saw Block Analitica builds DeFi risk dashboards and lists Aave among the protocols it covers. This feed is a narrow 97-account mainnet watchlist, not a full risk suite, so it may fit as a supplementary data input.

The free tier is 100 calls a day, no card. The paid plan is $29 a month for up to 300,000 calls a month (10,000 a day).

Docs and a free key: https://aave-health-api.chronos707.workers.dev/

Would a test key help your team check whether it fits?

Chenzo

---

## 9. Chainscore Labs — hello@chainscorelabs.com
Subject: Aave V3 health feed for Chainscore liquidation bots

Hi Chainscore Labs team,

I am Chenzo. I run aave-keeper-base, an Aave keeper project, and I built a small paid API that returns live Aave V3 account health.

Each call reads one pinned Ethereum block and returns health factor, total debt, total collateral, liquidation threshold and the nominal 5% liquidation bonus for 97 mainnet accounts with at least $100k debt. A failed read returns 503, never a stale or zero number.

I saw Chainscore Labs builds Aave V3 liquidation bots with real-time health factor monitors. This feed is a point-in-time snapshot, not a streaming source, so it may fit for backstops, client demos or cross-checks.

The free tier is 100 calls a day, no card. The paid plan is $29 a month for up to 300,000 calls a month (10,000 a day).

Docs and a free key: https://aave-health-api.chronos707.workers.dev/

Would a free test key be useful for a client build?

Chenzo

---

## 10. Built Dirty — contact@builtdirty.com
Subject: Aave V3 mainnet health feed for Built Dirty

Hi Built Dirty team,

I am Chenzo. I run aave-keeper-base, an Aave keeper project, and I built a small paid API that returns live Aave V3 account health.

Each call reads one pinned Ethereum block and returns health factor, total debt, total collateral, liquidation threshold and the nominal 5% liquidation bonus for 97 mainnet accounts with at least $100k debt. A failed read returns 503, never a stale or zero number.

I saw Built Dirty runs a live Aave V3 liquidator and publishes a free health factor monitor. This feed is mainnet-only and returns a pinned-block watchlist, so it may fit as a second check for your bots or playbook readers.

The free tier is 100 calls a day, no card. The paid plan is $29 a month for up to 300,000 calls a month (10,000 a day).

Docs and a free key: https://aave-health-api.chronos707.workers.dev/

Would a test key help you see if it fits?

Chenzo
