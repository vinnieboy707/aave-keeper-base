# Pages submitted and pages waiting (2026-12-31, California time)

All times are Pacific Standard Time (PST, UTC-8). No fee was paid and no billing details were entered. The 10 outreach emails were not sent.

## Submitted or live

| Page | Link | Action | Submitted (PST) | Last read (PST) | Result |
|---|---|---|---|---|---|
| chronos-docs pricing and docs page | https://vinnieboy707.github.io/chronos-docs/aave-health/ | New page published to `vinnieboy707/chronos-docs` main; nav link added on the site home page | 2026-12-31 13:39 | 2026-12-31 13:42 | Live, HTTP 200, 8,909 bytes; title "Aave Health Feed — pricing and API docs" |
| chronos-docs home page | https://vinnieboy707.github.io/chronos-docs/ | Added nav link "Aave Health Feed" to the new page | 2026-12-31 13:42 | 2026-12-31 13:44 | Live, HTTP 200, 6,443 bytes, nav link present |
| public-apis PR #11302 | https://github.com/public-apis/public-apis/pull/11302 | Adds Aave Health Feed to Finance (opened earlier today; body updated with pricing/docs link and Base/Arbitrum scope) | 2026-12-30 17:25 | 2026-12-31 13:42 | Open, mergeable, 1 file, 0 comments |
| marcelscruz/public-apis PR #2844 | https://github.com/marcelscruz/public-apis/pull/2844 | Adds Aave Health Feed to Finance (opened earlier today; body updated with pricing/docs link and Base/Arbitrum scope) | 2026-12-30 17:17 | 2026-12-31 13:42 | Open, 1 file, 0 comments |
| public-api-lists PR #1339 | https://github.com/public-api-lists/public-api-lists/pull/1339 | Adds Aave Health Feed to Finance (opened earlier today; body updated with pricing/docs link and Base/Arbitrum scope) | 2026-12-30 17:25 | 2026-12-31 13:42 | Open, 1 file, 0 comments, review requested from k4sud0n |
| APIs.guru issue #5802 | https://github.com/APIs-guru/openapi-directory/issues/5802 | Asks to add the Aave Health Feed OpenAPI description (opened earlier today) | 2026-12-30 17:26 | 2026-12-31 13:42 | Open |
| API.market store (existing) | https://api.market/store/chronos707 | Existing store listing, already submitted before this task | Earlier | 2026-12-31 13:42 | HTTP 200, In Review, revenue $0.00 |

### Notes on the three public-apis forks

- `public-apis/public-apis` PR #11302 comes from `vinnieboy707/public-apis-1` branch `add-aave-health-feed` (head commit 61f07a30). `public-apis-1` is a duplicate fork of the same upstream; do not open a second PR from it to the same repo.
- `vinnieboy707/public-apis` is a fork of `marcelscruz/public-apis`. PR #2844 uses branch `add-aave-health-feed` (head commit 2963024). Risk: `marcelscruz/public-apis` CONTRIBUTING requires a custom domain and rejects shared subdomains such as `workers.dev`; the homepage in this PR is `https://aave-health-api.chronos707.workers.dev/`. A maintainer may reject it unless Chenzo connects a custom domain and updates the link.
- `vinnieboy707/public-api-lists` PR #1339 uses branch `add-aave-health-feed` (head commit 41390279, row at README Finance line ~479). Risk: the repo describes itself as a list of free public APIs and may reject a listing that advertises a paid tier. The row itself shows the free tier and `apiKey` auth.

## Waiting on Chenzo's login, identity, payment details or yes

| Page | Link | What it needs from Chenzo | Exact steps and copy |
|---|---|---|---|
| RapidAPI Hub | https://rapidapi.com/provider | Login, email verification, PayPal for payouts; one Worker gateway change or fixed direct key before paid traffic | `sales/listings/rapidapi.md` |
| Zyla API Hub | https://zylalabs.com/register?type=dev | Login, email verification; pick plan path and approve a Worker daily-limit change (Zyla requires 3 paid plans with rising quotas); gateway test before publishing | `sales/listings/zyla.md` |
| APIs.io | https://apis.io/add/ | Company name and email in the form; free, human review; no account needed | `sales/listings/apis-io.md` and `apis-json.json` |
| Postman API Network | https://www.postman.com/workspace/create?default=public | Postman account or team; publish a public workspace | `sales/listings/postman.md` |
| APITracker | https://apitracker.io/submit | Free basic listing per the site, no account or backlink required; editorial review; submitter identity or email if the form asks | `sales/listings/apitracker.md` |
| Product Hunt | https://www.producthunt.com/posts/new | Personal account with verified email; new accounts wait 1 week or subscribe to the newsletter for immediate access; logo and gallery image; schedule 1-30 days ahead. Do not ask for upvotes. | `sales/community-posts.md` |
| Aave Discord (ecosystem / integration channel) | https://discord.gg/aave | Join with Chenzo's Discord account and post in the ecosystem or integration channel where promotion is allowed. Link is allowed there per the server description; read channel rules first. | `sales/community-posts.md` |
| Reddit (r/DeFiEra and DeFi communities where links are allowed) | https://www.reddit.com/r/DeFiEra/ | Reddit account and subreddit-specific rules. r/defi bans website and social links, so no link post there. r/DeFiEra requires disclosure and risk info. | `sales/community-posts.md` |
| Telegram | Official Aave announcements: https://t.me/Aavesome | Official channel is read-only; no posting. Any other group needs Chenzo's membership and group rules that allow links. Do not DM unsolicited. | `sales/community-posts.md` |
| Custom domain for public-apis lists | None yet | A custom domain for the API if Chenzo wants PR #2844 and future directory PRs to pass the custom-domain rule. `workers.dev` and `github.io` are shared subdomains. | Decide and connect domain; then update PR #2844 homepage |
| Worker gateway change for RapidAPI/Zyla | None | Accept marketplace gateway header or configure a fixed direct key. Do not sell through a marketplace until one test call returns 200. | See gateway warning in `sales/listings/README.md` |

## Not done

- The 10 outreach emails in `sales/emails.md` and `sales/emails.json` were not sent (0 sent).
- No marketplace account was created, no fee was paid, no billing or payout details were entered.
- No Reddit, Discord, Telegram or Product Hunt post was made; those need Chenzo's login and approval of the exact text.
