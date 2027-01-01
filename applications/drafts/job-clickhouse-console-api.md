# ClickHouse — Sr. Software Engineer, Console Core API — draft application

Status: DRAFTED, NOT SUBMITTED (confirmed again 2027-01-01: the live Ashby form marks Location, sponsorship Yes/No and AI consent Yes/No as required `*`; the URL field is optional; no interview invitation found in Gmail). Interview kit: `applications/interview-kit/clickhouse-console-api/`. Apply at https://jobs.ashbyhq.com/clickhouse/c324f19f-67d6-43ca-97ba-4a76a98a809a (Ashby). Posted 28 Dec 2026. Pay USD 175K–230K. Remote: US, France, Germany, Ireland, Italy, Portugal, Spain, Sweden, UK.
Privacy notice: https://clickhouse.com/legal/applicant-privacy-notice

Fit: 2/5. Weak on the stated bar: 6+ years backend engineering on large distributed systems under high traffic. The resume shows one role since 2024. Do not claim years Chenzo cannot show.

## Form fields (fill from Chenzo's own data)
- Resume upload: applications/resume/Vincent_Edward_Hernandez_Jr_Resume_ClickHouse_2027-01-01.pdf (tailored to this role; phone, email, LinkedIn and GitHub filled in; no placeholders)
- Name: Vincent Edward Hernandez (Chenzo)
- Email: vinnieboy707@gmail.com
- LinkedIn profile, personal website, or GitHub URL: ________ (GitHub https://github.com/vinnieboy707 is available; LinkedIn/website from Chenzo)
- Your Location: Ukiah, California, United States (ready)
- Do you require sponsorship by an employer for your right to work in your current location? ________ (REQUIRED field; Chenzo, yes/no — he is in the US and the role allows US)
- AI consent: "By selecting Yes, I am consenting to the use of AI for evaluating my candidacy." ________ (REQUIRED field; Chenzo's personal choice, yes or no)
- Voluntary US EEO (gender, race, veteran status): Chenzo may decline each.

## Short cover text (paste in the application notes if there is a box)
I am applying for the Console Core API role. I work in TypeScript/Node.js and build public APIs that have to fail the right way. My live API (Aave Health Feed, on Cloudflare Workers) reads Aave V3 account health for a 97-account Ethereum mainnet watchlist at one pinned block and returns 503 instead of stale or zero data. I designed its two versioned endpoints, its API-key auth and its OpenAPI spec, and I wrote its fail-closed tests. I also run an Arbitrum arbitrage engine and a Supabase Postgres ledger with queues, events and audit rows. I use AI coding tools daily and I am honest about what they wrote.

I have not yet worked on a large multi-tenant control plane at ClickHouse scale. I learn fast, I write RFC-style notes before I change shared behaviour, and I am glad to be tested on API versioning, compatibility and failure containment.

## What I would bring to Console Core API (matching their posted needs)
- API contracts: versioned endpoints, an OpenAPI file, explicit error codes (503 on failed reads, no silent zeros).
- Fail-closed thinking: a failed read must not look like a valid zero; the same rule applies to authorization and long-running operations.
- Operations: receipt-verified profit accounting, fail-closed gates (gas ceiling, profit floor, price-impact cap) and receipts for every state change.
- AI use: coding tools are part of my workflow; I disclose them.

## Before submit — Chenzo must decide
1. AI consent Yes/No (personal).
2. Sponsorship Yes/No; LinkedIn or personal website URL.
3. Finish the resume with real dates and no placeholders.
4. The 6+ years bar is not met on paper; send only if comfortable.
