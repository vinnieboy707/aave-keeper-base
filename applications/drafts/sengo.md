# Sengo Sprint Grant — draft answers

Status: NOT SUBMITTED on 2026-12-31. Form opened and partly filled; blocked on a required personal question: "How would you rank your exposure to investing and fundraising growing up? 1 is none, 5 is a lot." Free $1,000 tier only; no $30/month membership bought. Apply at https://app.bysengo.com/grant.
Deadline: 31 Jan 2027, 11:59 p.m. Central Time. Winners: 25 Feb 2027.
Award: USD 1,000 (free to apply). USD 3,000 only for paid Sengo Founder members (USD 30/month). One award of each size.
Fit: 3/5. Low effort, low amount. Worth the free tier if Chenzo wants a small non-dilutive check. Geographic filters for this round are not published.

## Step 1 — details
- Name: Vincent Edward Hernandez (Chenzo)
- Email: vinnieboy707@gmail.com

## Step 2 — answers (short, plain, 3–5 sentences each)

**Describe your business.**
Aave Health Feed is a paid REST API that returns live Aave V3 account health for a 97-account Ethereum mainnet watchlist with at least USD 100k debt. Each call reads one pinned block and returns health factor, total debt, total collateral, liquidation threshold and the nominal 5% liquidation bonus. A failed read returns 503, never a stale or zero number. It is live now, with a free tier of 100 calls a day and a paid plan at USD 29 a month for up to 300,000 calls a month.

**Your stage.**
Launched and selling. I built the engine and the API myself and run the keeper project behind it, aave-keeper-base.

**Why did you start?**
I run an Aave keeper. I kept needing a cheap, repeatable way to check account health across many accounts at one block without trusting a single RPC read. Others who watch Aave positions or build liquidation tools need the same thing, so I turned the engine into an API.

**What problem do you solve?**
Aave accounts get liquidated when health drops below 1.0. Teams watching hundreds of accounts each read RPC nodes on their own, and a failed read often looks like a zero. The feed gives one pinned-block answer with a clear failure code so a team can cross-check its own reads.

**Your sprint or milestone and how the grant gets you there.**
The 30-day sprint is distribution: hand free test keys to named Aave keepers and alert teams and get written feedback on whether the pinned-block feed fits their checks. USD 1,000 pays for RPC access and outreach time so I can run that sprint without pausing the paid API.

**How will you use the money?**
- RPC node access for pinned-block and archive-block reads: USD 600.
- Outreach and onboarding of named test teams: USD 400.
No salaries, no ads.

**Biggest funding barrier.**
The product is live but has no revenue yet, so I fund infrastructure myself and cannot pay for the RPC and outreach needed to reach the first buyers. A small non-dilutive grant closes that gap without giving up equity in a one-person product.

## Step 3 — choose the grant
- Free USD 1,000 tier: recommended. No purchase needed.
- USD 3,000 tier: needs the paid Founder membership (USD 30/month). Chenzo's choice.

## Before submit — Chenzo must decide
1. Free tier only, or pay USD 30/month to be considered for USD 3,000.
2. Any revenue figure to add, only if real.
3. Check the first eligibility step of the form for country and entity filters.
