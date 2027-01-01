# Applications — grants, jobs, outreach, funding and forms

Updated 2026-12-31 (California time). Chenzo approved sending at 15:41 PT: "audit and confirm applications as best as they can get and send."

## Sent or submitted on 2026-12-31
- **16VC Founder Grants 2027** — submitted via Tally at 15:57 PST (confirmation received).
- **QVeris** listing request — sent to support@qveris.ai at 15:47:13 PST (Gmail message 1a2ce80203d8df86).
- **Shield Funding** terms request — sent to lenis@shieldfunding.com at 15:47:13 PST (Gmail message 1a2ce80210dbdfdc).
- **BusinessLoans.com** terms request — sent to megan.turner@businessloans.com and jason.mcgrath@businessloans.com at 15:47:13 PST (Gmail message 1a2ce802068e72aa).
- Exact text and time for every send: `sent-log.md`.
- `RESEND_API_KEY` and `FROM_EMAIL` were not in the environment and no verified sending domain existed. The three emails went from Chenzo's connected Gmail account. The ten buyer emails were not sent because they also need a real postal address in the CAN-SPAM footer.

## Failed or blocked
- **Resend job** — Ashby form filled and submitted twice; Ashby refused with "flagged as possible spam". No confirmation.
- **Supabase / ClickHouse jobs** — blocked on work authorization, visa sponsorship, passport country, ClickHouse AI consent.
- **Sengo** — blocked on a required personal 1-5 question. Free $1,000 tier only.
- **CashBackLoans** — lender withdrew the application on 2026-12-17. No follow-up sent.
- **LendingTree** — only a no-reply address. Not sent.
- **NLnet, NSF SBIR, CA STEP, Cloudflare, Exa** — blocked on facts only Chenzo can give (European partner and AI prompt log, SAM.gov UEI, CA entity documents, business email on an owned domain, real Exa use).
- **10 buyer emails** — blocked on a postal address and a verified sender.

## Files
- `inventory.md` — one table of all 27 tracked items plus the 2026-12-31 send results.
- `tracker.json` — machine-readable tracker (source of truth for the check). Every item has a deadline, a requirement list and an owner.
- `tracker.md` — the same table as markdown (generated from tracker.json).
- `for-chenzo.md` — the short list of what only Chenzo can supply or decide.
- `sent-log.md` — exact text, time in California time and message ID for every send; loud record of every failure and refusal.
- `resume/Vincent_Edward_Hernandez_Jr_Resume_2026-12-31.pdf` — rebuilt resume with phone, email, LinkedIn and GitHub filled in; no placeholders.
- `research/<id>.md` — current official requirements for each item, the audit of the existing draft, gaps and score.
- `research/grant-portals-mcp.md` — live GrantSonar and GrantSights MCP search results with California time.
- `drafts/<id>.md` — refined draft text for each item.
- `../scripts/check-applications-tracker.mjs` — fails if a tracked item has no deadline, no requirement list or no owner.
- `../catalog/providers.json` — data API and MCP catalog, now 75 providers including `grantsonar-mcp` and `grantsights-mcp`. Check: `node scripts/check-catalog.js`.

## Run the checks
```
node scripts/check-applications-tracker.mjs
node scripts/check-applications-tracker.mjs --md   # also prints the tracker table
node scripts/check-catalog.js
```

## Status summary
- 27 tracked: 7 grants, 3 jobs, 11 outreach emails, 4 funding threads, 1 funding document, 1 car lease form.
- 4 submitted (16VC, QVeris, Shield Funding, BusinessLoans.com). 0 others submitted.
- Tracker counts: submitted=4 (16VC, QVeris, Shield Funding, BusinessLoans.com), drafted=21 (includes Supabase and ClickHouse, which are blocked), awaiting info=2 (Sengo, CashBackLoans).
- The old grant tracker and fill sheets ("22 of 36 fields") were not found in repo, Drive, Gmail or Supabase. Trackers here were rebuilt from the request plus fresh research.

## Rules kept
- No invented facts. Amounts, counts and product facts come from files read this session or official pages read this session. The API.market claim was checked on the live product page before sending.
- Personal answers (work authorization, visa, ClickHouse AI consent, Sengo 1-5 question, postal address, LLC choice) were left unanswered and flagged, never guessed.
- No secrets copied. The Drive "Untitled document" was not read into this repo.
