# Aave Health Feed sales pack (2026-12-31)

Product: https://aave-health-api.chronos707.workers.dev/ — $29/month for up to 300,000 calls a month (10,000 a day), free tier 100 calls a day. Product page updated facts: 97 accounts on Ethereum mainnet only; Base and Arbitrum One had 0 qualifying accounts at the December 20, 2026 scan.

Pricing and docs page: https://vinnieboy707.github.io/chronos-docs/aave-health/ (live, 200 on 2026-12-31 at 13:42 PST).

Posted and waiting pages: `pages-submitted.md`. Product Hunt and community steps: `community-posts.md`.

## What is in this folder

- `listings/` — ready listing packs for RapidAPI, Zyla API Hub, APIs.io, Postman API Network and APITracker, plus a local copy of the OpenAPI file. Nothing was submitted; each needs Chenzo's login or identity.
- `buyers.md` — 10 verified potential buyers with links, contact routes and read time in California time, plus 2 backups.
- `emails.md` — 10 outreach drafts for Chenzo's approval. 0 sent.
- `emails.json` — the same drafts in machine-readable form.
- `send-resend.mjs` — dry-run by default; sends through Resend only with `--send`, `RESEND_API_KEY` and `FROM_EMAIL`, and checks the sending domain is verified first.

## What is blocked

1. **Listings**: every marketplace needs Chenzo's account. RapidAPI also needs PayPal for payouts. Zyla needs three paid plans with rising quotas, which the current Worker daily cap (10,000/day) cannot serve without a change. RapidAPI/Zyla gateway headers need one Worker change or a fixed direct key.
2. **Email**: `RESEND_API_KEY` was not in the environment and not in the Drive "Untitled document". `RENDER_API_KEY` is not a Resend key. No key was stored in any file. No verified sending domain could be checked.
3. **Approval**: every draft needs Chenzo's yes on the exact text before sending.

## Security note

The Google Drive "Untitled document" checked for the Resend key contains live wallet private keys and many API keys. None of those values were copied here. Move them out of the shared doc and rotate them.
