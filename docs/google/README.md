# Google Drive / Docs ingest

Source: the Google Drive account `googledrive_sitch-puna` (the other connected
account, `googledrive_hearse-clot`, returns `403 ACCESS_TOKEN_SCOPE_INSUFFICIENT`
for file listing, so nothing could be read from it).

## What was pulled

| File | Origin | Size | What it is |
| --- | --- | --- | --- |
| `honeycomb-cloud-mcp-master.txt` | Google Doc `18Xv18DtjZNkQtzqB3LtngrdKsgDqKJ9bDP0X_toh3TY` | 335 KB, 4,715 lines | "MASTER — Honeycomb Cloud MCP Server Mind State and Runbook", which combines 35 documents written 7–8 Aug 2026 |

The master is the complete set, not a sample: it holds every one of the 35
originals in full, oldest first, each followed by a diff against the previous
copy of the same kind. The series is 28 Mind State specs (v2.0.0 → v22.0.0),
5 short "archived version" notes (v1.0.0, v2.1.0, v3.0.0, v3.5.0, v4.0.0) and 2
Master Operational Runbooks (v4.0.0, v15.0.0). There is no v7.0.0 in Drive, and
v4.0.0 of the spec exists twice (the second adds the one-command bootstrap).

Export: Drive `files.export` as `text/plain`, fetched to disk directly so the
content never had to pass through a tool response (the plain-text call truncates
at this size).

## What it says, and what it means here

It is the architecture knowledge base for a **Honeycomb MCP server** — a
multi-transport Model Context Protocol server with a "hexagonal" set of cells,
one per project. Cell Alpha is `ArbiBot`, a cross-DEX/CEX flash-loan arbitrage
fleet on Ethereum mainnet (React/Vite front end, Express + Postgres, ethers v6,
`ArbitrageFlashLoan.sol`). It mentions Aave/Balancer only as flash-loan sources
for that arb bot.

It contains **nothing about this keeper**: no mention of liquidation, Base,
`FlashLiquidator`, health factors, or the Aave Pool. Searching the whole master
returns 0 hits for "liquidat" and 3 incidental hits for "aave" (both inside the
ArbiBot cell description). Treat it as background on a different system, not as
a spec for this one.

## Not retrieved

`liquidation-keeper-scanner.js` (Drive id `1U9QH1Kq8cNHaVS7fTWYNHBAWX54agXnE`)
could not be downloaded. Two freshly issued signed URLs both answered
`403 SignatureDoesNotMatch` from the storage host, so no bytes were obtained and
no copy is kept — a 2.7 KB XML error body was written on the first attempt and
deleted rather than left in the tree pretending to be source. If you want it,
re-share the file or copy its contents into a Google Doc and it can be exported
the same way the master was.

## Secrets check

The master states no keys or passwords were found in any of the 35 originals.
That is consistent with what is here: no private key, mnemonic or API token is
present, and none was written anywhere by this ingest.
