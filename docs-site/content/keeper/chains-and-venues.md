## Which chain is active

| Chain | State | Source |
| --- | --- | --- |
| Ethereum mainnet (1) | Active mainnet path. Phone commands bake chain 1, the contract and the RPC list | `AGENTS.md`, `docs/TERMUX.md`, read 2026-12-25 22:06 PST |
| Base (8453) | Older test path. The Base v4 contract is superseded for the mainnet path | `AGENTS.md`, `README.md`, read 2026-12-25 22:06 PST |
| Arbitrum One (42161) | Per-chain config exists. The universal contract is not deployed there in this task | `config/chains/arbitrum.json`, `docs/UNIVERSAL-CONTRACT.md`, read 2026-12-25 22:06 PST |
| Solana | Read-only scan and prepare-only liquidation interfaces. No sign or send | `src/solana.ts`, `docs/solana/BUILD.md`, read 2026-12-25 22:06 PST |

`CHAIN_ID` accepts 1 or 8453 (Base, the default); any other id refuses. (Source: `AGENTS.md`, read 2026-12-25 22:06 PST.)

## The coverage matrix

The matrix has 23 rows: 18 flash provider rows and 5 chain rows. Each row carries a requirement, a quote, a source URL and a California read time, a code anchor, a test and a status. The table is generated from `data/lender-chain-matrix.json` and checked by `npm run check:matrix`. On 2026-12-25 22:06 PST the verdict was 23 PASS and 0 failed read. (Source: `docs/research/lender-chain-coverage-matrix-2026-12-25.md`, `scripts/matrix-check.mjs`, read 2026-12-25 22:06 PST.)

## Swap venues

The keeper uses on-chain Uniswap V3 Quoter and router calls for allowed paths on Ethereum mainnet and Arbitrum One. The Ethereum allowed-path table has 14 hop rows over 13 unique pools. One path (cbBTC/WETH 1%) is blocked because pool liquidity is 0 at the reads; a live liquidity guard refuses it before ranking. (Source: `AGENTS.md`, `docs/research/chain-integrations-2026-12-23.md`, read 2026-12-25 22:06 PST.)

## Solana, marked honestly

Kamino's Lending program ID `KLend2g3cP87fffoy8q1mQqGKjrxjC8boSyAYavgmjD` is confirmed by three methods: vendor docs, official GitHub source, and a Solana mainnet RPC account read at slot 486,072,727 on 2026-12-25 21:00 PST. (Source: `docs/solana/BUILD.md`, `config/solana/liquidation.json`, read 2026-12-25 22:06 PST.)

Still open, and not guessed:

- Kamino instruction account layout is `UNVERIFIED_S02_HTTP_410` because the docs page returned HTTP 410.
- marginfi and Save program addresses are unconfirmed.
- The Solana path is read-only and prepare-only; it does not sign or send.

(Source: `docs/research/lender-chain-coverage-matrix-2026-12-25.md`, `config/solana/liquidation.json`, read 2026-12-25 22:06 PST.)
