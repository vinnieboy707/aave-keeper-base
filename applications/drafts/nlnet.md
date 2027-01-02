# NLnet — application write-up (DRAFT, not submitted)

Status: DRAFT only. Chenzo must submit at https://nlnet.nl/propose after getting the email security token from token-request@nlnet.nl. Nothing has been sent.

Source read: https://nlnet.nl/propose read 2027-01-01 17:08 PST (live page, deadline "January 3 rd 2027 12:00 CET (noon)" = 2027-01-03 03:00 PST). Funding overview read at https://nlnet.nl/funding.html same time. All field labels, limits and rules below come from those live pages. If a rule here disagrees with the live page on submit day, the live page wins.

Business name used: Good Vibe Ice LLC (Chenzo's most recent LLC). Chenzo is applying as an individual US resident; Good Vibe Ice LLC is named in the organisation field. Change if he prefers to apply as the company.

Fit note (from the live pages, not a guess): NLnet requires all software to be released under a recognised free/open-source licence in its entirety, and EU-funded funds require a strong European dimension (applicants mostly from Horizon Europe-eligible countries). Chenzo is in California. The propose page says: "If you apply for an EU-funded programme but you are not from a Horizon Europe-eligible country, please clarify how your project might satisfy the 'European dimension' requirement in the background question above." This draft addresses that honestly. Fit is weak; Chenzo decides whether to submit.

## Fund selection (form field: "Which of our funds are you applying for?")
Live options on https://nlnet.nl/funding.html (open calls): NGI0 Commons Fund, NGI TALER, NGI Mobifree, NGI Fediversity. (NGI Zero Review is only for projects already funded in the NGI initiative.)
Recommended: NGI0 Commons Fund (broadest open-software/open-data scope). If unsure, the funding page says to submit to the open call. Chenzo to confirm the pick and check the chosen fund's own eligibility page.

## Project overview

### Proposal title
Open liquidation-risk engine: a self-hostable, fail-closed Aave V3 health reader and open feed format

### Project website(s) / repositories
https://aave-health-api.chronos707.workers.dev/ (live API)
GitHub: https://github.com/vinnieboy707 (new open engine repository to be created; Chenzo to paste exact repo URL)

### Summary (max 1000 characters)
Aave V3 borrowers are liquidated when a position's health factor crosses 1.0. Most risk tooling is closed, and a failing RPC node often returns stale or zero health numbers without saying so. We will build an open-source, self-hostable engine that reads Aave V3 account health at one pinned block for a declared watchlist and returns 503 on any failed read, never a stale or zero value. Deliverables: the engine (TypeScript), an open JSON schema for the result, reproducibility tests against fixed blocks, and a public reference instance. All code under an OSI-approved licence.

## Proposed effort

### How much money do you request? (Euros, between 5,000 and 50,000 for a first grant)
EUR 24,000 (Chenzo to confirm or adjust; must stay within 5,000–50,000)

### Budget breakdown (max 4000 characters)
Request: EUR 24,000 over 9 months. Rate: EUR 65 per hour (NLnet cap).

| Task | Hours | Cost |
|---|---|---|
| Engine: pinned-block multicall reader, fail-closed checks | 150 | EUR 9,750 |
| Open result schema, versioning and compatibility tests | 60 | EUR 3,900 |
| Reproducibility harness against fixed blocks and archive nodes | 90 | EUR 5,850 |
| Reference deployment documentation for self-hosting | 40 | EUR 2,600 |
| Security review and public release polish | 30 | EUR 1,950 |
| Total | 370 | EUR 24,050 |

Capped at EUR 24,000. No hardware or travel requested. Hosting and compute are not claimed (not eligible per NLnet).

### Comparison with other efforts (max 4000 characters)
- Aave V3 Pool `getUserAccountData`: the source of truth, but it needs a caller with an RPC node, a watchlist manager and fail-closed logic. This project delivers that missing open layer.
- Aave risk dashboards and alert services (for example KORS, PaladinFi, CryPrice, InRange): closed services. They do not publish a schema or a self-hostable engine. This project does not replace them; it gives an open, auditable reference that can be used to cross-check them.
- General liquidation bots: focused on sending transactions, not on a public, reproducible health format.
- Existing open-source DeFi libraries: many cover contract ABIs and SDK calls. None that we found publish a pinned-block, fail-closed health snapshot format with reproducibility tests. (Chenzo must re-check this claim before submitting.)

### Technical challenges (max 4000 characters)
1. Pinning: reading every account at exactly one block and proving the block in the output.
2. Fail-closed behaviour: distinguishing a failed read from a real zero, and returning 503 on any failed leg.
3. Watchlist size: a multi-account read must fit RPC response and gas limits; batching must not change semantics.
4. Reproducibility: archive-node access is needed to recompute old block snapshots for tests.
5. Schema stability: a plain, versioned JSON format that does not break consumers.

### Ecosystem (max 2000 characters)
Users: liquidation keepers, risk dashboards, alert services, and auditors who want to verify a health number independently. The engine depends on Aave V3 Pool contracts and on archive RPC providers. Engagement: public repository, a reference deployment, issue tracker, and release notes. The developer writes in plain English and will answer issues in public.

## Background

### What makes you the right person? (max 2000 characters)
I am Chenzo (Vincent Hernandez), based in Ukiah, California. I build and run aave-keeper-base, an Aave keeper project, and Aave Health Feed, a live paid REST API that reads Aave V3 account health for 97 Ethereum mainnet accounts with at least USD 100k debt at one pinned block and returns 503 on a failed read. I designed and operate the engine and the API. I work with AI coding tools and will state that use honestly in the AI disclosure.

European dimension: I am a US resident and do not meet the 60% Horizon Europe rule. I ask NLnet to consider this under the exception for projects with unique technical expertise, or to advise on a European collaborator. (Chenzo decides whether to submit this as-is, ask NLnet, or skip this call.)

### Other funding (max 1000 characters)
No grant or public funding to date. The existing API has a paid tier at USD 29 per month for up to 300,000 calls a month; the open engine will be a separate deliverable under an OSI licence.

## Attachments
Not needed. (Max 50 MB total if supplementary material is added.)

## AI disclosure

### Did you use generative AI in writing this proposal?
Yes.

### Which model did you use? What did you use it for? Paste your prompts/interactions and the AI output (max 8000 characters)
Model: Claude (via Freebuff). Purpose: drafting and editing this text from Chenzo's notes.
Chenzo must paste the actual prompts from his session. Do not submit without them.

### Does your project build on an existing codebase that already includes, or expects to gain, a significant amount of code generated by AI?
Yes.

### High-level description of the AI use in your project (max 1000 characters)
AI coding tools are used in development. The delivered engine itself does not call an AI model. All logic is deterministic code and tests.

Note: NLnet's policy says proposals and projects should be made by humans, not AI, and asks for plain text in your own words. Chenzo must rewrite sections 4–10 in his own words before submitting. AI disclosure answers must be his own.

## Contact information

### Your name (or pseudonym)
Vincent Edward Hernandez (Chenzo)

### Email address
vinnieboy707@gmail.com

### OpenPGP key (optional)
(Chenzo to fill, or leave blank)

### Phone number (with country code)
+1 707-367-5616

### Type of applicant
Individual

### Name of organisation
Good Vibe Ice LLC (leave blank if applying as an individual)

### Country
United States

### Security token
Obtained by emailing token-request@nlnet.nl. Paste the token received by email before submit.

## Before submit — Chenzo must decide or fill
1. Whether to submit at all given the weak fit, the European-dimension rule and the open-source requirement.
2. Fund pick (NGI0 Commons Fund vs. open call) and check that fund's eligibility page.
3. Rewrite sections in his own words (NLnet requires the proposer's own text).
4. Real AI disclosure answers and prompt log (paste actual prompts).
5. Confirm the "no other open tool" comparison claim.
6. Exact repository URL for the new open engine.
7. Organisation field: individual vs. Good Vibe Ice LLC.
8. OpenPGP key (optional).

## One short summary
This draft would send a request for EUR 24,000 over 9 months to NLnet (NGI0 Commons Fund or open call) for an open-source, fail-closed Aave V3 health engine, with Chenzo's real contact details and an honest European-dimension gap. It still needs Chenzo's decision to submit, his own-words rewrite, the fund pick, the AI prompt log, the repo URL and the security token. Close date: 2027-01-03 03:00 PST.

## Final audit (2027-01-01 17:30 PST, against live page https://nlnet.nl/propose)

| # | Requirement (from live page) | Limit | Draft answer | Pass/Fail |
|---|---|---|---|---|
| 1 | Fund selection | — | NGI0 Commons Fund (or open call) | Pass (Chenzo confirms pick) |
| 2 | Proposal title | — | Open liquidation-risk engine... | Pass |
| 3 | Project website(s)/repositories | — | live API + GitHub | Pass (repo URL placeholder) |
| 4 | Summary | 1000 chars | 578 chars | Pass |
| 5 | Amount requested | EUR 5,000–50,000 | EUR 24,000 | Pass (Chenzo confirms) |
| 6 | Budget breakdown (tasks, rate, expenses) | 4000 chars | ~1,500 chars | Pass |
| 7 | Compare with other efforts | 4000 chars | ~1,100 chars | Pass |
| 8 | Technical challenges | 4000 chars | ~600 chars | Pass |
| 9 | Ecosystem | 2000 chars | ~450 chars | Pass |
| 10 | Background (experience) | 2000 chars | ~700 chars | Pass (European dimension addressed) |
| 11 | Other funding | 1000 chars | ~230 chars | Pass |
| 12 | Attachments | not needed | none | Pass |
| 13 | AI: used generative AI? | Yes/No | Yes | Pass |
| 14 | AI: model + purpose + prompts | 8000 chars | model + purpose; prompts = placeholder (NEEDS CHENZO) | Fail → needs Chenzo's prompt log |
| 15 | AI: codebase contains AI-generated code? | Yes/No | Yes | Pass |
| 16 | AI: high-level description | 1000 chars | ~210 chars | Pass |
| 17 | Contact: name | — | Vincent Edward Hernandez (Chenzo) | Pass |
| 18 | Contact: email | — | vinnieboy707@gmail.com | Pass |
| 19 | Contact: OpenPGP key | optional | placeholder | Pass (optional) |
| 20 | Contact: phone (with country code) | — | +1 707-367-5616 | Pass |
| 21 | Contact: type of applicant | — | Individual | Pass |
| 22 | Contact: organisation name | — | Good Vibe Ice LLC (or blank) | Pass (Chenzo decides) |
| 23 | Contact: country | — | United States | Pass |
| 24 | Security token | — | placeholder (Chenzo obtains via email) | Fail → needs Chenzo's own email to token-request@nlnet.nl |
| 25 | European dimension (if non-EU) | background | Addressed honestly | Pass (Chenzo decides submit/skip/ask) |

Audit result: 23 pass, 2 fail (AI prompt log, security token). Both fails need only Chenzo's action (paste prompts; send the token-request email himself). No invented facts. Ready for Chenzo's readback and yes.
