# Inventory — every grant, job application, outreach email, funding item and form

Read date: 2026-12-31 (UTC) / 2026-12-31 afternoon PST.
Sources checked fresh: this repo and its branches, /mnt/archil/buffy/work (does not exist in this VM), Google Drive (5 accounts, same files), Gmail drafts (40) and sent mail, Supabase (Chronos and trade-profit-secure).

## Source findings first
- **This branch was empty.** `sales/emails.md`, `emails.json`, `buyers.md` and `README.md` existed only on another chat branch (`freebuff/3fd2c0e4…`). I copied those four files into this branch under `sales/` (read-only copy of the same content) so the audit is reproducible here.
- **The grant tracker and the fill sheets were not found anywhere.** The "7 grants / 3 jobs / 22 of 36 fields" tracker is not in this repo, not in any git branch of the repo, not in Google Drive, not in Gmail, and not in Supabase `workspace_files` (the buffy workspace mirror, 110 files). `/mnt/archil/buffy/work` does not exist. The 7 grants and 3 jobs below are rebuilt from the facts in the request plus fresh research.
- **No grant or job application was submitted on Chenzo's behalf.** No sent mail to any grant, fund, employer or job board; no application emails; no portal submissions found. Gmail sent mail holds only Chronos reports, court filing (23 Dec 2026), loan/lender threads from 2018 and 2024, and old 2016 job replies.
- **Gmail drafts (40 total):** relevant recent ones are the QVeris outreach draft (r757…, 30 Dec 2026), a car lease quote request (r-548…, 20 Dec 2026, no recipient), a Tremendous support reply (Nov 2026), and one empty draft. The other 36 are older and not on Chenzo's behalf.
- **Google Drive:** the "applications" folders (3) hold old Python packages, not applications. Property funding document exists: "Real Loan Opportunities & Spam Audit" (18 Dec 2026, Doc + PDF). Resume exists: `Vincent_Hernandez_Resume.pdf` (4 May 2026) with `[Email] [Phone] [LinkedIn] [GitHub]` placeholders. The "Untitled document" holds live secrets; it was not copied.
- **Supabase:** Chronos project (`cgahfflzotplqsanetbb`) `workspace_files` has no grant/application files; `queue_rows` has no grant or application items. trade-profit-secure has no application tables.

## Counts
- Grants: **7**
- Job applications: **3**
- Outreach emails: **11** (10 Aave Health Feed drafts + 1 QVeris Gmail draft)
- Funding / property items: **5** (4 lender threads + 1 funding audit document)
- Other forms/emails: **1** (car lease quote draft)
- **Total tracked: 27** — all with a deadline, a requirement list and an owner in `applications/tracker.json`.
- Submitted: **0** on Chenzo's behalf by any agent. (The four lender threads were sent by Chenzo himself, and the 23 Dec court filing was sent by Chenzo himself.)

## Inventory table

| # | Name | Type | Link | Deadline (read 2026-12-31) | Status | Where the doc/draft lives | Who submitted |
|---|---|---|---|---|---|---|---|
| 1 | NLnet Restack / CodeSupply | grant | https://nlnet.nl/propose | 2027-01-03 12:00 CET (03:00 PST) | drafted (weak fit) | applications/drafts/nlnet.md | none — Chenzo must submit |
| 2 | 16VC Founder Grants 2027 | grant | https://tally.so/r/gbMxkl | 2027-01-04 (provisional, no time published) | drafted | applications/drafts/16vc.md | none — Chenzo |
| 3 | Sengo Sprint Grant | grant | https://app.bysengo.com/grant | 2027-01-31 23:59 CT | drafted | applications/drafts/sengo.md | none — Chenzo |
| 4 | NSF SBIR (NSF 26-510) | grant | https://seedfund.nsf.gov/ | 2027-03-04 17:00 local (full proposal) | drafted, blocked on entity | applications/drafts/nsf-sbir.md | none — needs LLC + UEI |
| 5 | California STEP Export Voucher R2 | grant | https://step.business.ca.gov/ | 2027-03-12 (time zone not published) | drafted, blocked on entity | applications/drafts/ca-step.md | none — Chenzo |
| 6 | Cloudflare for Startups | grant/credits | https://www.cloudflare.com/lp/startups | rolling | drafted, blocked on business email | applications/drafts/cloudflare.md | none — Chenzo |
| 7 | Exa for Startups | grant/credits | https://exa.ai/startups | rolling | drafted (weak fit) | applications/drafts/exa.md | none — Chenzo |
| 8 | Supabase API Engineer (Remote AMER) | job | https://jobs.ashbyhq.com/supabase/620bcab3-787c-4ffe-bd37-5d45e209925e | rolling (posted 15 Dec 2026) | drafted | applications/drafts/job-supabase-api.md | none — Chenzo |
| 9 | ClickHouse Sr. SWE, Console Core API ($175K–230K) | job | https://jobs.ashbyhq.com/clickhouse/c324f19f-67d6-43ca-97ba-4a76a98a809a | rolling (posted 28 Dec 2026) | drafted | applications/drafts/job-clickhouse-console-api.md | none — Chenzo |
| 10 | Resend Backend Engineer, Trust and Safety ($165K–220K) | job | https://jobs.ashbyhq.com/resend/7da26fc5-1958-43f2-97dd-7df9a8256119 | rolling (posted 30 Dec 2026) | drafted | applications/drafts/job-resend-trust-safety.md | none — Chenzo |
| 11 | KORS outreach | outreach | a@kors.vc | rolling | drafted, not sent | sales/emails.md #1 + applications/drafts/outreach-10-emails.md | none |
| 12 | DeFi Saver outreach | outreach | contact@defisaver.com | rolling | drafted, not sent | sales/emails.md #2 + refined | none |
| 13 | PaladinFi outreach | outreach | support@paladinfi.com | rolling | drafted, not sent | sales/emails.md #3 + refined | none |
| 14 | CryPrice outreach | outreach | support@cryprice.dev | rolling | drafted, not sent | sales/emails.md #4 + refined | none |
| 15 | InRange outreach | outreach | support@inrange.ai | rolling | drafted, not sent | sales/emails.md #5 + refined | none |
| 16 | DeFi Monitor outreach | outreach | contact@defi-monitor.com | rolling | drafted, not sent | sales/emails.md #6 + refined | none |
| 17 | Veynt outreach | outreach | veyntapp@gmail.com | rolling | drafted, not sent | sales/emails.md #7 + refined | none |
| 18 | Block Analitica outreach | outreach | info@blockanalitica.com | rolling | drafted, not sent | sales/emails.md #8 + refined | none |
| 19 | Chainscore Labs outreach | outreach | hello@chainscorelabs.com | rolling | drafted, not sent | sales/emails.md #9 + refined | none |
| 20 | Built Dirty outreach | outreach | contact@builtdirty.com | rolling | drafted, not sent | sales/emails.md #10 + refined | none |
| 21 | QVeris provider listing request | outreach | support@qveris.ai | rolling | drafted, not sent | Gmail draft r7579188951878475990 + applications/drafts/qveris.md | none |
| 22 | Shield Funding application | funding | Gmail thread | rolling (follow-up) | awaiting info (sent by Chenzo) | Drive "Real Loan Opportunities & Spam Audit" | Chenzo (Dec 14 & 16 2026) |
| 23 | CashBackLoans application follow-up | funding | Gmail thread | rolling (lender asked for info) | awaiting info (sent by Chenzo) | same Drive doc | Chenzo (Dec 15–17 2026) |
| 24 | BusinessLoans.com funding options | funding | Gmail thread | rolling | awaiting info (sent by Chenzo) | same Drive doc | Chenzo (Dec 14 & 17 2026) |
| 25 | LendingTree — Good Vibe Ice LLC | funding | Gmail thread | rolling | awaiting info (sent by Chenzo) | same Drive doc | Chenzo (Dec 15 2026) |
| 26 | "Real Loan Opportunities & Spam Audit" document | doc | Drive id 1mIXEofvi0EqPi7A-wUKB1Rt-2D5HJiLefmgJ_5ndVOM | rolling | drafted | Google Drive | not a submission |
| 27 | Car lease quote request — Thurston Auto Plaza | form | Gmail draft r-5482902356849401380 | rolling | drafted, no recipient | Gmail draft | none |

## Tailored resumes (added 2027-01-01)
- `applications/resume/Vincent_Edward_Hernandez_Jr_Resume_ClickHouse_2027-01-01.pdf` — tailored to the ClickHouse Console Core API role.
- `applications/resume/Vincent_Edward_Hernandez_Jr_Resume_Supabase_2027-01-01.pdf` — tailored to the Supabase API Engineer role.
- `applications/resume/Vincent_Edward_Hernandez_Jr_Resume_Resend_2027-01-01.pdf` — tailored to the Resend Trust and Safety role.
- Rebuild any of them with `python3 applications/resume/build_resume.py clickhouse|supabase|resend`.

## Generic interview kit (added 2027-01-01)
- `applications/interview-kit/_template/` — reusable kit for any future role. Copy, fill `question-bank.json`, run `node copilot.mjs --markdown`, then `node scripts/check-interview-kit.mjs applications/interview-kit/<role-slug>`.

## Out of scope but seen
- 23 Dec 2026 email to exparte@mendocino.courts.ca.gov: written opposition to a TRO request, sent by Chenzo. A legal filing, not a grant/job/outreach item. Not audited here.
- Chronos daily reports to vinnieboy707@gmail.com: automated internal reports.

## Send results — 2026-12-31 (California time, PST)

Approval: Chenzo, 15:41 PT: "audit and confirm applications as best as they can get and send."

### Sent or submitted
| Item | Result | Time (PST) | Proof |
|---|---|---|---|
| 16VC Founder Grants 2027 | SUBMITTED | 15:57 | Tally confirmation: "Form submitted — Your Application Has Been Received" |
| QVeris listing request | SENT | 15:47:13 | Gmail message 1a2ce80203d8df86 to support@qveris.ai |
| Shield Funding terms request | SENT | 15:47:13 | Gmail message 1a2ce80210dbdfdc to lenis@shieldfunding.com |
| BusinessLoans.com terms request | SENT | 15:47:13 | Gmail message 1a2ce802068e72aa to megan.turner@businessloans.com and jason.mcgrath@businessloans.com |

Exact text for each send: `applications/sent-log.md`. Transport: connected Gmail (`vinnieboy707@gmail.com`); `RESEND_API_KEY` was not set.

### Not sent (with reason)
| Item | Result | Reason |
|---|---|---|
| Resend — Backend Engineer, Trust and Safety | FAILED | Ashby form filled and submitted twice; "flagged as possible spam". No confirmation. |
| Supabase — API Engineer | Not sent | Needs work authorization, visa sponsorship and passport country. |
| ClickHouse — Console Core API | Not sent | Needs AI consent and visa sponsorship. |
| Sengo Sprint Grant | Not sent | Needs a personal 1-5 answer about childhood exposure to investing/fundraising. Free tier only. |
| 10 Aave Health Feed buyer emails | Not sent | No postal address for CAN-SPAM footer; no Resend key or verified sender domain. |
| NLnet proposal | Not sent | Needs European partner/exception, open-source deliverable, own-words text and AI prompt log. Due 2027-01-03 03:00 PST. |
| NSF SBIR Project Pitch | Not sent | No US for-profit entity with a SAM.gov UEI on record. |
| California STEP | Not sent | No CA entity at least 1 year old, CA SOS number, receipts or export spend. |
| Cloudflare for Startups | Not sent | No business email on an owned domain; no payment method. |
| Exa for Startups | Not sent | No current Exa use. |
| CashBackLoans follow-up | Not sent | Lender withdrew the application on 2026-12-17 (could not verify contact or residence). |
| LendingTree follow-up | Not sent | Only a no-reply address (noreplycc@lendingtree.com). |
| Car lease quote | Not sent | No dealer recipient address. |

### 2027-01-01 follow-up (California time)
- **Sent: nothing.** ClickHouse Ashby form re-checked live on 2027-01-01: Your Location, sponsorship Yes/No and AI consent Yes/No are required (`*`); the form cannot be sent without them. Not submitted.
- **Interview invitation:** none found in Gmail from clickhouse.com or ashbyhq.com.
- **Interview kit added:** `applications/interview-kit/clickhouse-console-api/` (brief, technical topics, 28-answer question bank from real work, local copilot, check `scripts/check-interview-kit.mjs`).

### Grant portal wiring
- GrantSonar MCP (`https://grantsonar.com/api/mcp`) and GrantSights MCP (`https://mcp.grantsights.com/mcp`) were called live and added to `catalog/providers.json` (75 providers). Results: `applications/research/grant-portals-mcp.md`. Catalog check passes.
