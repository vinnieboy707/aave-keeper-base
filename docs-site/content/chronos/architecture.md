## Purpose

Chronos borrows a token with a flash loan, swaps it through a loop of pools, and repays the loan in the same transaction. It runs on Arbitrum One only (chain 42161). Every price, amount, fee and balance it acts on is read from the chain or from your settings. The only simulations are the ones that choose routes and the shadow test of your contract's exact call. (Source: `ingest/chronos-console/docs/ARCHITECTURE.md` at commit `9d41edd`, read 2026-12-25 22:06 PST.)

## The parts

| Part | What it does | Source module |
| --- | --- | --- |
| Discovery | Validates venues on-chain, finds pools among Aave reserves and discovered tokens, caches the pool list | `lib/live.cjs`, `lib/chain.cjs`, `lib/tokens.cjs` |
| Cycle finder | Turns pool prices into marginal rates and walks loops of 2 to `SCAN_MAX_LEGS` legs (4 by default). Drops loops that cannot beat the flash fee | `lib/cycles.cjs` |
| Scan | Quotes surviving loops, flips direction and borrow token, optimises size, measures price impact, applies guardrails and builds the contract call | `lib/scan.cjs`, `lib/engine.cjs` |
| Engine | Runs a full scan every interval; between scans the fast lane re-checks moving loops on new blocks | `lib/daemon.cjs` |
| Shadow and live | Simulates every approved route as the contract's exact call. Switches to LIVE only when promotion rules hold; drops back to SHADOW on losses | `lib/shadow.cjs`, `lib/mode.cjs`, `lib/executor.cjs` |
| Company | The VP and seven departments assess state every cycle and send your daily report and three immediate alerts | `lib/company.cjs` |
| Self-healing | Turns detected problems into incidents, tries researched fixes in order, and escalates with steps | `lib/resolver.cjs`, `lib/remedy.cjs`, `lib/assist.cjs` |
| Websocket stream | Reads new blocks and watched-pool Swap events from every configured websocket | `lib/blockfeed.cjs` |
| Portal | Supabase and Firebase portal for heartbeats, runs, executions, balances, approvals and releases | server and sync code |
| Contract | Flash-loan executor with owner withdrawal, operator list, router allowlist, max-loan cap and pause | `contract/ChronosFlashArb*.sol` |

(Source: `ingest/chronos-console/docs/ARCHITECTURE.md`, read 2026-12-25 22:06 PST.)

## Trust boundaries

- **Device to RPC:** chain id 42161 is checked on every connection. URLs are secrets and never logged.
- **Engine to Cloud KMS:** the signing key never leaves the HSM; the engine holds only its resource name.
- **Device to Supabase:** an Ed25519 key per device, owner approval, a 60-second signature window and allowlisted tables and columns.
- **Portal to you:** Supabase sign-in and row-level security make every table owner-only.
- **Releases to devices:** only approved devices; archive sha256 is checked before install; publishing needs an allowed device.

(Source: `ingest/chronos-console/docs/ARCHITECTURE.md`, read 2026-12-25 22:06 PST.)

## Integrity

`tooling/integrity.mjs` checks contradictions, the seal, schema agreement, coverage and a ratchet on dead exports and untested functions. `chronos verify` checks the code against its seal. (Source: `README.md`, read 2026-12-25 22:06 PST.)
