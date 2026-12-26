## What this is

Chronos-Console is a read-only-first arbitrage engine for Arbitrum One. It borrows a token with a flash loan, swaps it around a loop of pools, and repays the loan in the same transaction. Any surplus stays with your contract. It runs on Arbitrum One only (chain 42161). Current console version: **2.17.0**. (Source: `README.md`, `ingest/chronos-console/docs/ARCHITECTURE.md`, repository commit `9d41edd`, read 2026-12-25 22:06 PST.)

The engine finds loops across 12 Arbitrum venues, quotes them through each venue's own quoter, sizes them against measured price impact, and counts profit only from receipts of your own contract, net of gas paid. (Source: `README.md` at commit `9d41edd`, read 2026-12-25 22:06 PST.)

## What is true now

| Fact | State | Source and read time |
| --- | --- | --- |
| Contract on Arbitrum One | `0x31837899aa8e17a5ef802a17e86149216545d076`, deployed 2026-11-26 at block 527701563 | `README.md`, read 2026-12-25 22:06 PST |
| Is the contract active? | Deployed but **inert**. It is an older build than the sealed artifact (14,020 B against 14,089 B), and the console holds no key for the on-chain operator | `README.md`, `MAINNET-STATE.md`, read 2026-12-25 22:06 PST |
| Audit and source | Never audited; source not verified on Arbiscan | `README.md`, read 2026-12-25 22:06 PST |
| Site | One-page site is live, served from `site/index.html` | `README.md`, read 2026-12-25 22:06 PST |
| Last recorded scan | Block 528,862,023: 423 markets, 197 usable, 0 cleared the profit floor | `README.md`, read 2026-12-25 22:06 PST |
| Grants | Two applications drafted, neither submitted | `README.md`, read 2026-12-25 22:06 PST |

## The one rule about sending

Sends happen in only three places: the engine in LIVE mode (signed by your cloud HSM key), and `chronos deploy` and `chronos payout` (signed by your owner key, after you type `YES`). Every other command is read-only. (Source: `ingest/chronos-console/docs/COMMANDS.md` at commit `9d41edd`, read 2026-12-25 22:06 PST.)

## What to read next

- **Start here:** install and setup, then the complete command list.
- **How it works:** the engine parts, venues and nodes, money policy, security, the company view and the server API.
- **Run it:** daily operations, testing and releases, chain research, contract deployment.
- **Reference:** settings, and the honest list of open items.
