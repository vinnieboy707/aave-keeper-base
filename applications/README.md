# Applications — grants, jobs, outreach, funding and forms

Read date: 2026-12-31. Nothing in this folder was submitted. Every draft needs Chenzo's explicit yes and the exact text shown to him first.

## Files
- `inventory.md` — one table of all 27 tracked items: name, link, deadline, status, where it lives, who submitted. Also lists what was checked (repo, Drive, Gmail, Supabase) and what was missing.
- `tracker.json` — machine-readable tracker (source of truth for the check). Every item has a deadline, a requirement list and an owner.
- `tracker.md` — the same table as markdown (generated from tracker.json).
- `for-chenzo.md` — the one list of what only Chenzo can supply or decide.
- `research/<id>.md` — current official requirements for each item, the audit of the existing draft, gaps and score.
- `drafts/<id>.md` — refined draft text for each item.
- `../scripts/check-applications-tracker.mjs` — check that fails if a tracked item has no deadline, no requirement list or no owner.

## Run the check
```
node scripts/check-applications-tracker.mjs
node scripts/check-applications-tracker.mjs --md   # also prints the tracker table
```

## Status summary
- 27 tracked: 7 grants, 3 jobs, 11 outreach emails, 4 funding threads, 1 funding document, 1 car lease form.
- 0 submitted by an agent. 10 outreach emails and the QVeris draft existed before this audit; 16 items had no draft at all (all 7 grants, all 3 jobs, 4 lender inquiries, 1 funding doc audit, 1 car lease).
- The old grant tracker and fill sheets ("22 of 36 fields") were not found in repo, Drive, Gmail or Supabase. Trackers here were rebuilt from the request plus fresh research.

## Rules kept
- No invented facts. Amounts, counts and product facts come from files read this session or official pages read this session.
- Personal answers (work authorization, visa, LinkedIn, phone, LLC) are left blank and flagged, never guessed.
- No email or application sent. Gmail drafts were not edited or sent.
- No secrets copied. The Drive "Untitled document" was not read into this repo.
