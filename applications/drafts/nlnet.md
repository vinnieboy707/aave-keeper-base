# NLnet draft — Restack / CodeSupply call (deadline 3 Jan 2027 12:00 CET = 03:00 PST)

Status: DRAFTED, not submitted. Chenzo must submit at https://nlnet.nl/propose after getting the email security token from token-request@nlnet.nl.

Read this first (plain audit):
- The old NGI Zero Commons Fund is closed. The open call is Restack (open internet stack, no AI projects) or CodeSupply (software supply-chain metadata).
- Restack requires a European dimension: 60% of the grant goes to people from Horizon Europe-eligible countries. Chenzo is in California. The only exception is an "exceptional" project with unique expertise.
- NLnet requires all software to be released under an OSI open-source licence. The paid Aave Health Feed API cannot be the deliverable as it stands.
- NLnet requires AI disclosure and proposals written by humans. This draft is a starting point only. Chenzo must rewrite it in his own words and give the real AI answers.
- Fit score: 1/5. Weak. Do not spend money on attachments. If Chenzo submits, submit as the open-source engine below, or skip this call.

## 1. Fund
Restack (open call). Alternative: CodeSupply if the focus is software packaging metadata (not the case here).

## 2. Proposal title
Open liquidation-risk engine: a self-hostable, fail-closed Aave V3 health reader and open feed format

## 3. Project website(s) / repositories
https://aave-health-api.chronos707.workers.dev/ (live API, paid tier exists)
GitHub: https://github.com/vinnieboy707 (repository for the new open engine to be created)

## 4. Summary (max 1000 characters)
Aave V3 borrowers are liquidated when a position's health factor crosses 1.0. Most risk tooling is closed, and a failing RPC node often returns stale or zero health numbers without saying so. We will build an open-source, self-hostable engine that reads Aave V3 account health at one pinned block for a declared watchlist and returns 503 on any failed read, never a stale or zero value. Deliverables: the engine (TypeScript), an open JSON schema for the result, reproducibility tests against fixed blocks, and a public reference instance. All code under an OSI-approved licence.

(Character count checked below.)

## 5. Amount requested and budget breakdown (max 4000 characters)
Request: EUR 24,000 over 9 months. Rate: EUR 65 per hour (NLnet cap).

| Task | Hours | Cost |
|---|---|---|
| Engine: pinned-block multicall reader, fail-closed checks | 150 | EUR 9,750 |
| Open result schema, versioning and compatibility tests | 60 | EUR 3,900 |
| Reproducibility harness against fixed blocks and archive nodes | 90 | EUR 5,850 |
| Reference deployment documentation for self-hosting | 40 | EUR 2,600 |
| Security review and public release polish | 30 | EUR 1,950 |
| **Total** | **370** | **EUR 24,050** |

Cap the request at EUR 24,000. No hardware or travel requested. Hosting and compute are not claimed (not eligible).

## 6. Comparison with other efforts (max 4000 characters)
- Aave V3 Pool `getUserAccountData`: the source of truth, but it needs a caller with an RPC node, a watchlist manager and fail-closed logic. This project delivers that missing open layer.
- Aave risk dashboards and alert services (for example KORS, PaladinFi, CryPrice, InRange): closed services. They do not publish a schema or a self-hostable engine. This project does not replace them; it gives an open, auditable reference that can be used to cross-check them.
- General liquidation bots: focused on sending transactions, not on a public, reproducible health format.
- Existing open-source DeFi libraries: many cover contract ABIs and SDK calls. None that we found publish a pinned-block, fail-closed health snapshot format with reproducibility tests. (Chenzo must re-check this claim before submitting.)

## 7. Technical challenges (max 4000 characters)
1. Pinning: reading every account at exactly one block and proving the block in the output.
2. Fail-closed behaviour: distinguishing a failed read from a real zero, and returning 503 on any failed leg.
3. Watchlist size: a multi-account read must fit RPC response and gas limits; batching must not change semantics.
4. Reproducibility: archive-node access is needed to recompute old block snapshots for tests.
5. Schema stability: a plain, versioned JSON format that does not break consumers.

## 8. Ecosystem and engagement (max 2000 characters)
Users: liquidation keepers, risk dashboards, alert services, and auditors who want to verify a health number independently. The engine depends on Aave V3 Pool contracts and on archive RPC providers. Engagement: public repository, a reference deployment, issue tracker, and release notes. The developer writes in plain English and will answer issues in public.

## 9. Background (max 2000 characters)
I am Chenzo (Vincent Hernandez), based in Ukiah, California. I build and run aave-keeper-base, an Aave keeper project, and Aave Health Feed, a live paid REST API that reads Aave V3 account health for 97 Ethereum mainnet accounts with at least USD 100k debt at one pinned block and returns 503 on a failed read. I designed and operate the engine and the API. I work with AI coding tools and will state that use honestly in the AI disclosure.

European dimension: I am a US resident. I do not meet the 60% Horizon Europe rule. I ask NLnet to consider this under the exception for projects with unique technical expertise, or to advise on a European collaborator. (Answer only if it is true — Chenzo decides.)

## 10. Other funding (max 1000 characters)
No grant or public funding to date. The existing API has a paid tier at USD 29 per month for up to 300,000 calls a month; the open engine will be a separate deliverable under an OSI licence.

## 11. AI disclosure (form asks Yes/No, model, purpose, prompts max 8000 characters, project AI use max 1000 characters)
Draft answer for Chenzo to confirm or correct:
- Used generative AI in writing this proposal? Yes.
- Model: Claude (via Freebuff). Purpose: drafting and editing this text from Chenzo's notes.
- Prompts: Chenzo must paste the actual prompts from his session. Do not submit without them.
- Does the project build on a codebase with significant AI-generated code? Yes. Chenzo must describe the share honestly.
- High-level description of AI use in the project (max 1000 characters): AI coding tools are used in development. The delivered engine itself does not call an AI model. All logic is deterministic code and tests.

## 12. Contact information
Your name or pseudonym: Chenzo (Vincent Hernandez)
Email: vinnieboy707@gmail.com
Phone with country code: ________ (Chenzo to fill)
Type of applicant: individual
Country of residence: United States

## Before submit — Chenzo must decide
1. Whether to submit at all given the 1/5 fit, the European-dimension rule and the open-source requirement.
2. Whether to ask NLnet about the European-dimension exception, or find a European collaborator.
3. Rewrite sections 4–10 in his own words (NLnet requires the proposer's own text, not AI text).
4. Real AI disclosure answers and prompt log.
5. Phone number, repository URL, and re-check the "no other open tool" claim.
