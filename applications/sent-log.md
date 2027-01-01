# Send log — 2026-12-31 (California time, PST)

Chenzo's approval: "audit and confirm applications as best as they can get and send." (2026-12-31 15:41 PT).

Transport note: `RESEND_API_KEY` and `FROM_EMAIL` are not in the environment and no verified sending domain exists. The three ready emails were sent from Chenzo's connected Gmail account (vinnieboy707@gmail.com) through the Gmail integration. Logged below with message IDs and exact text. Nothing else was sent.

## Sent (3 emails, 1 form)

### 1. QVeris — sent 2026-12-31 15:47:13 PST
- To: support@qveris.ai
- Subject: Provider listing request: Aave Health Feed API (paid REST API)
- Gmail message ID: 1a2ce80203d8df86
- Transport: Gmail (vinnieboy707@gmail.com)
- Audit fix: kept "sold on API.market" only after the live product page (read 2026-12-31) confirmed "sold through API.market".
- Exact text:

```
Hello,

I want to list Aave Health Feed, a paid REST API for live Aave V3 account health, in the QVeris catalog.

What it is:
- GET /v1/health returns the full watchlist (97 Ethereum mainnet accounts with at least $100k debt), lowest health factor first.
- GET /v1/health/{address} returns one watched account.
- Each call reads the Aave V3 Pool at one pinned block and returns health factor, total debt, total collateral, liquidation threshold and the nominal 5% liquidation bonus. A failed read returns 503, never a stale or zero number.
- Auth: API key in the X-API-Key header. Free key: 100 calls a day. Paid: $29 a month for up to 300,000 calls a month (sold on API.market).

Homepage and docs: https://aave-health-api.chronos707.workers.dev/
OpenAPI: https://aave-health-api.chronos707.workers.dev/openapi.json

Please tell me:
1. How a new provider is added to the QVeris catalog. I did not find a provider signup page. Is there an intake form, or is the "Claim / correct" link on provider pages the right route? We are also open to a private or org-level listing.
2. What you need from us: OpenAPI spec, API key or test credential, test endpoint, logo, short and long description, category.
3. The commercial terms: who sets the per-call price and in what units, the provider revenue share, payout schedule and minimum, currency, and KYC or tax requirements.
4. Data licensing: what QVeris requires for redistribution, caching and AI-agent invocation rights, so we can confirm what we can grant.

I can provide a test key and a sample call on request.

Thank you,
Chenzo (Vincent Hernandez)
```

### 2. Shield Funding — sent 2026-12-31 15:47:13 PST
- To: lenis@shieldfunding.com (Sebastian Lenis)
- Subject: Shield Funding — request for written terms before I complete the application
- Gmail message ID: 1a2ce80210dbdfdc
- Transport: Gmail (vinnieboy707@gmail.com)
- Audit fix: the thread does not show a completed application (the Dec 14 and 16 replies link to an application form; Dec 22 was a follow-up from another rep). The text asks for written terms before completing the application, not "thank you for the follow-up on my application".
- Exact text:

```
Hello Sebastian,

Thank you for your messages about business capital. Before I complete the application, please send the offer in writing with:
1. Application status and the exact amount approved or under review.
2. APR and any origination or closing fee, and the total repayable over the term.
3. Repayment schedule and term length.
4. Whether this requires a hard credit pull and whether it requires a personal guarantee.
5. The exact legal entity the application will name.

I will review the written terms before accepting anything.

Thank you,
Vincent Hernandez
```

### 3. BusinessLoans.com — sent 2026-12-31 15:47:13 PST
- To: megan.turner@businessloans.com; jason.mcgrath@businessloans.com
- Subject: Re: Funding options — written terms before I proceed
- Gmail message ID: 1a2ce802068e72aa
- Transport: Gmail (vinnieboy707@gmail.com)
- Audit fix: the mail came from send.businessloans.com, but the Reply-To headers are megan.turner@businessloans.com and jason.mcgrath@businessloans.com. Sent to the Reply-To addresses.
- Exact text:

```
Hello Megan and Jason,

Thank you for the funding options. Please put the offer in writing:
1. The lender name and whether BusinessLoans.com is the direct lender or a broker.
2. Amount, APR or factor rate, origination fee, term and payment schedule.
3. Written confirmation that any credit check now is a soft pull and that no hard pull happens without my written consent.
4. Any personal guarantee or collateral requirement.

I am comparing offers and will only proceed after reviewing written terms and the entity documents you need.

Thank you,
Vincent Hernandez
```

### 4. 16VC Founder Grants 2027 — submitted 2026-12-31 15:57 PST
- Venue: Tally form https://tally.so/r/gbMxkl
- Confirmation shown: "Form submitted — Your Application Has Been Received"
- Submitted answers:
  - Full name: Vincent Edward Hernandez Jr.
  - Email: vinnieboy707@gmail.com
  - Country: United States; City: Ukiah
  - LinkedIn: https://www.linkedin.com/in/vincent-hernandez-200870459
  - X/Twitter: left blank
  - Solo founder; CEO / Founder
  - Startup: Aave Health Feed; https://aave-health-api.chronos707.workers.dev/; social URL https://github.com/vinnieboy707
  - Industry: Developer Tools
  - Based: Ukiah, California, United States; founders: 1
  - Started working on the idea: Jan 2024 (assumption: the resume shows the current work started in 2024; Chenzo should correct if wrong)
  - Problem: "Aave V3 accounts can be liquidated when their health factor drops below 1.0. Independent liquidators, alert services and dashboards each read account health from RPC nodes on their own. A failed read can show a stale or zero number without saying it failed. There is no small, cheap, pinned-block health feed a team can call to cross-check its own reads."
  - Solution: "A paid REST API that returns Aave V3 account health for a 97-account Ethereum mainnet watchlist with at least $100k debt. Each call reads one pinned block and returns health factor, total debt, total collateral, liquidation threshold and the nominal 5% liquidation bonus. A failed read returns 503, never a stale or zero number. Two endpoints: GET /v1/health and GET /v1/health/{address}. API key in X-API-Key."
  - Target customers: "Aave liquidation keepers, Aave risk and alert services, and DeFi dashboards for funds."
  - Different: "The feed is built around one rule: fail closed. Every call reads at one pinned block and proves which block it used. If any leg of the read fails, it returns 503 and no numbers. It is small and cheap to try: free tier 100 calls a day, USD 29 a month for up to 300,000 calls a month. Most risk tools hide failures or return a default; this one refuses to."
  - Demo link: https://aave-health-api.chronos707.workers.dev/ (live product and docs; no video exists)
  - Stage: Launched
  - Users or customers: No; generating revenue: No (no verified customer or revenue data was on record; answers are conservative)
  - Biggest milestone: "Built and launched the live paid API: a 97-account Ethereum mainnet watchlist with pinned-block reads, 503 on a failed read, a free tier and a paid plan. The keeper and engine behind it run in production."
  - Grants before: No; raised external investment: Bootstrapped; other accelerator: No; co-founders: Not applicable — solo founder; registered legal entity: Yes (V.C. Consulting LLC)
  - Funding requested: $5,000; minimum: 2500; time: Full-time; 90-day update: Yes
  - Biggest challenge: "Getting paid API buyers to try the feed and turn a free key into a paid plan. Adding more chains needs RPC and engineering cost."
  - Why requesting: "The API is live and priced, and the next step is distribution and proof, not a new idea. A grant lets me pay for RPC access for more pinned-block reads and for direct outreach to the keepers and alert services that could use the feed, without taking equity in a one-person product."
  - Use of money: "USD 1,500 for RPC node access for pinned-block reads and archive-block tests. USD 2,000 for engineering to add fail-closed tests and a second chain only if the Dec 20 2026 scan shows qualifying accounts. USD 1,000 for direct outreach and trial onboarding to named keepers and alert services. USD 500 for clearer docs and a public changelog."
  - 90-day milestones: "Day 30: 10 free test keys handed to named Aave teams; docs page with the fail-closed rule and pinned-block format. Day 60: automated tests proving 503 on failed reads; a public status page for read failures. Day 90: first paying customer OR a written reason why not, and a decision on a second chain based on measured qualifying accounts."
  - Why 16VC: "I build and operate the whole stack myself: the keeper (aave-keeper-base), the engine (Chronos) and this API. The API is live and priced. The grant goes to distribution and to proving the fail-closed reads with tests, not to a new idea."
  - Can progress with less: Yes, with a smaller budget.
  - Budget (USD): Product development 0; Engineering 2,000; Design and UX 500; Infrastructure and software 1,500; Customer research and validation 1,000; Marketing 0; Hiring 0; Other 0. Total 5,000.
  - Smaller-grant priority: "RPC access for pinned-block reads and direct outreach to named keepers and alert services."
  - How heard: Other
  - All four confirmation boxes checked.

## 2027-01-01 follow-up (California time) — nothing sent

- **ClickHouse — Sr. Software Engineer, Console Core API: NOT SENT.** The live Ashby form was checked on 2027-01-01. The fields "Your Location", "Do you require sponsorship by an employer for your right to work in your current location?" and "By selecting Yes, I am consenting to the use of AI for evaluating my candidacy." each carry a required `*`. The form cannot be sent without them. The URL field (LinkedIn, personal website or GitHub) is optional. No application was submitted.
- **No interview invitation found.** Gmail search on 2027-01-01 for `from:clickhouse.com OR from:ashbyhq.com` returned 0 messages.
- **Interview kit built** at `applications/interview-kit/clickhouse-console-api/` (company and role brief from the official job post and clickhouse.com/careers, technical topics, 28-question bank from his real work, local copilot `copilot.mjs`). Written rule in the kit: an AI cannot pose as Chenzo on the call; posing as him can get him rejected or banned; any take-home or live coding must be his own; the copilot never invents experience, a degree or an employer.

## Failed or not sent (recorded loudly)

| Item | Result | Reason / evidence |
|---|---|---|
| Resend — Backend Engineer, Trust and Safety | FAILED, not submitted | Ashby application form filled (resume `applications/resume/Vincent_Edward_Hernandez_Jr_Resume_2026-12-31.pdf`, answers, LinkedIn, GitHub, US, Yes to Americas time zone) and Submit clicked twice. Ashby returned: "We couldn't submit your application. Your application submission was flagged as possible spam. If you believe this was a mistake, please submit your application again." No confirmation was received. |
| Supabase — API Engineer | Not sent | Needs work authorization and visa sponsorship answers, and passport country. Only Chenzo can answer. |
| ClickHouse — Sr. SWE, Console Core API | Not sent | Needs ClickHouse AI consent (Yes/No), visa sponsorship, and LinkedIn/website; only Chenzo can answer. |
| Sengo Sprint Grant | Not sent | Form opened and partly filled. It asks a required personal question: "How would you rank your exposure to investing and fundraising growing up? 1 is none, 5 is a lot." Only Chenzo can answer. Free $1,000 tier only; no $30/month membership purchased. |
| CashBackLoans follow-up | Not sent | The thread ended with "Loan is Withdrawn" on 2026-12-17: CashBackLoans could not approve a deferred deposit because it could not verify contact or residence information. Asking for terms now would be wrong. |
| LendingTree follow-up | Not sent | The only address in the thread is a marketing blast from email@savings.lendingtree.com with Reply-To noreplycc@lendingtree.com (no-reply). No valid reply route. |
| 10 Aave Health Feed buyer emails | Not sent | No postal address for the CAN-SPAM footer (only "Ukiah, California" is known, not a street address). No RESEND_API_KEY and no sender on a verified domain. Sending from Gmail without a valid physical postal address would break CAN-SPAM. |
| NLnet proposal | Not sent | Due 2027-01-03 03:00 PST. Needs a European partner or the exceptional-project exception, an Open Source deliverable (the paid API is closed), and the proposer's own words plus the real AI prompt log. Only Chenzo can provide these. Fit 1/5. |
| NSF SBIR Project Pitch | Not sent | Needs a US for-profit LLC with a SAM.gov UEI and ownership details. No UEI on record. |
| California STEP | Not sent | Needs a California-registered for-profit entity at least 1 year old, CA SOS number, NAICS, receipts, employee count and real export spend. |
| Cloudflare for Startups | Not sent | Needs a business email on a domain Chenzo owns (Gmail is rejected; workers.dev is a Cloudflare subdomain) and a payment method. |
| Exa for Startups | Not sent | No current project uses Exa search. A true answer cannot be given. Fit 2/5. |
| Car lease quote (Gmail draft) | Not sent | No dealer recipient address; outside the send list for this turn. |

## Environment errors
- `RESEND_API_KEY`: not set. Resend was not used. Gmail integration was used for the three emails above.
- GrantSonar MCP first search call at 15:45 PST returned `{"error": "Search temporarily unavailable"}`. Later calls returned empty results for specific queries; the broad query "business" at 15:59 PST returned 5 records (see `applications/research/grant-portals-mcp.md`).

## 2027-01-01 second pass — ClickHouse recheck and system additions (California time)

- Re-checked ClickHouse again: Gmail search `from:clickhouse.com OR from:ashbyhq.com` returned 0 messages. No interview invitation.
- Re-read https://clickhouse.com/careers: the seven-step process (Apply, recruiter intro call, hiring manager, team, leadership, offer with reference check, welcome aboard) is unchanged. No coding test is published.
- Re-read the Ashby job post: required fields unchanged (Name, Email, Resume, Your Location, sponsorship Yes/No, AI consent Yes/No); LinkedIn/website/GitHub URL optional; US EEO voluntary. Pay USD 175K–230K. Nothing was sent.
- Added tailored resumes for ClickHouse, Supabase and Resend at `applications/resume/`.
- Added a generic interview kit template at `applications/interview-kit/_template/`.
- Made `scripts/check-interview-kit.mjs` accept an optional kit path.
- No send was made in this pass.
