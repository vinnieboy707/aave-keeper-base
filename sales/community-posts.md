# Product Hunt, Reddit, Discord and Telegram: exact steps and copy

Status on 2026-12-31 (PST): prepared, not posted. Every item below needs Chenzo's login and his yes on the exact text. All copy uses the same facts: 97 accounts on Ethereum mainnet; 0 qualifying accounts on Base and Arbitrum One at the December 20, 2026 scan; free tier 100 calls a day; paid $29/month for up to 300,000 calls a month; failed reads return 503.

Pricing and docs page to link in every post: https://vinnieboy707.github.io/chronos-docs/aave-health/

## Product Hunt

Needs: a personal Product Hunt account (company accounts cannot post), verified email. New accounts wait about 1 week, or subscribe to the Product Hunt newsletter for immediate posting access. Product Hunt says not to ask for upvotes.

Steps:

1. Log in at https://www.producthunt.com/ and confirm the email is verified.
2. Open https://www.producthunt.com/posts/new.
3. Choose the product role (Maker) and fill the fields below.
4. Upload the logo from the repo asset URL in the APIs.guru issue (or a square PNG/JPEG of the same mark) and at least one gallery image.
5. Add at least one launch tag, for example `Developer Tools`, `API`, `Crypto`, `DeFi`.
6. Paste the first comment below.
7. Schedule the launch 1-30 days ahead and review the preview. Do not ask for upvotes anywhere.

Fields:

- Name (40 characters max): `Aave Health Feed`
- Tagline (60 characters max): `Live Aave V3 health for 97 mainnet borrowers`
- Website: `https://aave-health-api.chronos707.workers.dev/`
- Pricing and docs link (in description or first comment): `https://vinnieboy707.github.io/chronos-docs/aave-health/`
- Description (500 characters max, 493 characters):

> Live Aave V3 account health for a 97-account Ethereum mainnet watchlist. Each call reads the Aave V3 Pool at one pinned block and returns health factor, debt, collateral, liquidation threshold and the nominal 5% liquidation bonus. Free tier: 100 calls a day, no card. Paid: $29/month for 300,000 calls a month. Failed reads return 503, never stale or zero. Ethereum mainnet only; Base and Arbitrum One had 0 qualifying accounts at the December 20, 2026 scan. Market data, not financial advice.

First comment:

> Hi Product Hunt. I built Aave Health Feed for liquidator bots, risk monitors and DeFi dashboards that need one clean read of Aave V3 account health without running their own watcher.
>
> What you get: GET /v1/health for every watched account with debt (lowest health first), and GET /v1/health/{address} for one account. Each response is read at one pinned block and returns exact fixed-point values, the block number and read times in UTC and California time.
>
> Pricing is simple: free key at POST /v1/keys/free gives 100 calls a day with no card. Paid is $29 a month for up to 300,000 calls a month.
>
> Scope today is Ethereum mainnet only: 97 accounts with at least $100,000 of debt and health factor at or below 1.10 at the last scout run. Base and Arbitrum One had 0 qualifying accounts at the December 20, 2026 scan, so I do not claim coverage there.
>
> Pricing and docs: https://vinnieboy707.github.io/chronos-docs/aave-health/
> API reference: https://aave-health-api.chronos707.workers.dev/docs
>
> This is market data, not financial advice. Health is a point-in-time read at one block. I am happy to answer questions on the data fields, limits or watchlist rule.

## Reddit

Rules checked on 2026-12-31:

- r/defi: requires the protocol name in the title, risk discussion and a recent audit link, and bans website and social links. Not suitable for this API promotion; do not post a link there.
- r/DeFiEra: self-promotion is allowed if affiliation is disclosed, the project name is clear, risks are stated and the post gives useful information. Read the subreddit rules again before posting; add audit status truthfully if asked. This draft does not claim an audit.
- Other DeFi or liquidation subreddits (for example r/ethdev, r/ethfinance, r/Aave, r/algotrading): read the live rules and moderator policy first. Post only where self-promotion and links are allowed, and use the same disclosure.

Suggested title for r/DeFiEra (or another link-friendly DeFi subreddit):

> I built an Aave V3 health feed for liquidator bots and risk monitors: 97 Ethereum mainnet borrowers, free tier 100 calls/day

Body:

> Disclosure: I run Chronos707, the team behind this API. I am sharing it because it may be useful to people building liquidation bots or Aave risk dashboards.
>
> What it does: Aave Health Feed returns live Aave V3 account health for a fixed 97-account Ethereum mainnet watchlist. Accounts had at least $100,000 of debt and a health factor at or below 1.10 at the last scout run. Each call reads the Aave V3 Pool through Multicall3 at one pinned block and returns health factor, total debt, total collateral, liquidation threshold and the nominal 5% liquidation bonus, plus the block number and read time.
>
> Endpoints:
> - GET /v1/health returns every watched account with debt, lowest health first.
> - GET /v1/health/{address} returns one watched account. Addresses outside the watchlist return 404 and cost no call.
> - POST /v1/keys/free gives a free key: 100 calls a day, no card.
>
> Pricing: $29 a month for up to 300,000 calls a month (10,000 a day). All traffic is capped at 100,000 metered calls a day. Limits reset at 00:00 UTC.
>
> Risks and limits: this is market data, not financial advice. Health is a point-in-time read at one block, not a prediction. The bonus is the nominal 5% watch bonus, not a per-collateral quote. A failed chain read returns HTTP 503 and no numbers; the API never returns stale or zero values as fresh. Audit status: [state the true status here before posting; this draft does not claim an audit].
>
> Scope: Ethereum mainnet only. Base and Arbitrum One had 0 qualifying accounts at the December 20, 2026 scan, so there is no Base or Arbitrum coverage today.
>
> Pricing and docs: https://vinnieboy707.github.io/chronos-docs/aave-health/
> API reference: https://aave-health-api.chronos707.workers.dev/docs
>
> Feedback on fields or watchlist coverage is welcome.

## Aave Discord

Server: Aave Community, https://discord.gg/aave (about 30k members). The server description says to promote an integration in the ecosystem channel. Channel names and rules can change; read the rules and pick the ecosystem or integration channel where promotion is allowed. Do not post the same message in several channels or DM members.

Steps:

1. Join with Chenzo's Discord account at https://discord.gg/aave.
2. Read the server rules and the channel topic. Confirm the ecosystem or integration channel allows project links.
3. Post the short message below once in that channel. Answer questions there; do not mass-DM.

Message:

> Hi all. I built Aave Health Feed, a small API for liquidator bots and risk dashboards. It returns live Aave V3 account health for a 97-account Ethereum mainnet watchlist at one pinned block: health factor, debt, collateral, liquidation threshold and nominal 5% liquidation bonus. There is a free tier (100 calls a day, no card) and a paid plan at $29/month for up to 300,000 calls a month. Ethereum mainnet only; Base and Arbitrum One had 0 qualifying accounts at the December 20, 2026 scan. Pricing and docs: https://vinnieboy707.github.io/chronos-docs/aave-health/ . Market data only, not financial advice. Happy to take feedback on what fields would help.

## Telegram

- Official Aave announcements channel: https://t.me/Aavesome. It is read-only; there is no posting there. Do not claim it as a posting target.
- Other DeFi, Aave or liquidation Telegram groups: post only if Chenzo is already a member and the group rules allow links and promotion. Do not DM people unsolicited.
- Message to use only where links are allowed:

> Aave Health Feed: live Aave V3 account health for a 97-account Ethereum mainnet watchlist at one pinned block, with health factor, debt, collateral, liquidation threshold and nominal 5% liquidation bonus. Free tier 100 calls a day, no card; paid $29/month for up to 300,000 calls a month. Ethereum mainnet only; Base and Arbitrum One had 0 qualifying accounts at the December 20, 2026 scan. Pricing and docs: https://vinnieboy707.github.io/chronos-docs/aave-health/ . Market data only, not financial advice.

## Before any post

- Chenzo must approve the exact text and post from his own account.
- Re-read the current rules on the day of posting; community rules change.
- Never put a real API key in a post, image or example.
- Do not ask for upvotes, do not spam multiple channels, and stop if a moderator says no.
