# NSF SBIR (NSF 26-510) — Project Pitch draft

Status: DRAFTED, BLOCKED. Not submitted.
Deadline: full proposal 4 Mar 2027, 5:00 p.m. submitting organization's local time. A Project Pitch must be accepted first. Pitch should go in early January 2027 to leave time.
Eligibility blocker: NSF only accepts a US for-profit small business (fewer than 500 employees, at least 51% owned and controlled by US citizens or permanent residents) with a SAM.gov UEI. Individuals cannot apply. No verified LLC or UEI exists in this audit.

Fit: 2/5. NSF funds deep-tech research with commercial potential. A trading or API business is a weak fit unless the proposal is about a real technical research problem. This draft frames the fail-closed, pinned-block risk-read problem, built on the live Aave Health Feed work. Chenzo should decide if this is worth the effort.

Warning: a Federal Register notice of 17 Dec 2026 proposes replacing the four Pitch questions with nine questions (250–500 words each, 3,000 words total) before the 4 Mar 2027 cycle. Re-check https://seedfund.nsf.gov/project-pitch before writing.

## Pitch question 1 — The Technology Innovation (max 3,500 characters)
This project develops a fail-closed, pinned-block on-chain account-risk engine for lending protocols, starting with Aave V3. The technical innovation is a read method that returns a complete, verifiable risk snapshot for a declared watchlist of accounts at exactly one block and refuses to return any number when a leg fails. Today, risk tooling reads each account through separate calls and commonly reports zero or a stale value when a read fails, and it rarely proves which block the answer came from.

The proposed engine will (1) resolve a watchlist into batched contract calls that fit RPC and response limits without changing read semantics, (2) attach the pinned block number and read status to every account, (3) return a typed failure (HTTP 503) on any failed leg instead of a partial or zero value, and (4) provide a reproducibility harness that recomputes snapshots from archive nodes and fixed blocks. The output is a versioned, open JSON schema for a health snapshot: health factor, total debt, total collateral, liquidation threshold and nominal liquidation bonus.

The work builds on a live reference implementation that already computes these values for 97 Aave V3 accounts on Ethereum mainnet at one pinned block and returns 503 on failed reads. The research part is proving the method across changing watchlists, batching limits, failing RPC legs and archive reprovisioning, and defining measurable correctness conditions for fail-closed risk data.

## Pitch question 2 — The Technical Objectives and Challenges (max 3,500 characters)
Objectives:
1. Define correctness conditions for a fail-closed watchlist snapshot: every requested account present; one block number; a read status per leg; no value on failure.
2. Design batching that reads many accounts in one pinned-block pass within RPC response and gas limits, with identical results to single-account reads.
3. Build an automated test suite that deliberately fails individual legs (timeout, malformed response, node disagreement) and proves the engine returns 503 and never a zero.
4. Build a reproducibility harness: recompute a stored snapshot from an archive node at the same block and compare field by field.
5. Publish a versioned, open schema and a self-hostable reference deployment.

Challenges:
- RPC failure modes are not uniform: a timeout, an empty return and a valid zero are different events and must be classified correctly.
- Multi-account calls must remain within node limits; splitting a batch must not change results.
- Archive-node access is needed to prove old snapshots; archive access is slow and rate-limited.
- Rates change with protocol conditions; the engine must fail closed when any input is missing rather than substitute a default.
- Chain coverage: the method must be defined before it is extended beyond one chain.

Success measures: zero stale-or-zero outputs across the failure-injection suite; bit-identical results between single and batched reads; reproducible snapshots at fixed historical blocks; a public schema with compatibility tests.

## Pitch question 3 — The Market Opportunity (max 1,750 characters)
Lenders liquidate positions when health falls below 1.0. Keepers, alert services, risk desks and dashboards all need account health, and many of them cross-check it from a second source because a single read can fail silently. The current live API serves a 97-account Ethereum mainnet watchlist with a free tier of 100 calls a day and a paid plan at USD 29 a month for up to 300,000 calls a month. Other lending protocols and chains use the same account-health model. A proven open method and schema could become the reference format for independent health checks, sold as a hosted API and supported as an open-source engine.

## Pitch question 4 — The Company and Team (max 1,750 characters)
(Do not submit this section until the entity is real and verified.)
Chenzo (Vincent Edward Hernandez) is a solo founder and systems builder in Ukiah, California. He built and operates aave-keeper-base (an Aave keeper), Chronos (an Arbitrum arbitrage engine that records verified profit only from transaction receipts), and Aave Health Feed (the live API at the base of this pitch). He designed the engine, the API and its fail-closed read rule. Education: independent study in software engineering, AI systems and applied data infrastructure. Company: ________ (legal entity, state, ownership percentages, UEI). All R&D is performed in the United States.

## Before submit — Chenzo must decide
1. Does a verified US for-profit LLC exist (Good Vibe Ice LLC or a new one)? Get a SAM.gov UEI first.
2. Is the NSF fit worth the effort (15-page proposal later)? If not, stop here.
3. Update the pitch if NSF adopts the nine-question format.
