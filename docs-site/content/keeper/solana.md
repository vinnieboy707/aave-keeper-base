## What exists

The Solana path is read-only and prepare-only. It reads a quote and a chain scan, and it builds a prepared liquidation plan. It does not sign or send a transaction. (Source: `docs/solana/BUILD.md`, `src/solana.ts`, `src/solana-liquidation.ts`, read 2026-12-25 22:06 PST.)

| Command | What it does | Source |
| --- | --- | --- |
| `npm run sol:scan` | Read-only Solana scan; keyless quote is not a fill, stale quotes are refused | `package.json`, `AGENTS.md`, read 2026-12-25 22:06 PST |
| `npm run check:chains` | Checks chain configs, including the Solana settings | `package.json`, read 2026-12-25 22:06 PST |

## Kamino program address

The Kamino Lending program ID is `KLend2g3cP87fffoy8q1mQqGKjrxjC8boSyAYavgmjD`. Three different methods confirm it:

1. Vendor docs at `https://docs.kamino.com/build/resources/program-addresses`, read 2026-12-25 21:01 PST.
2. Official GitHub source `declare_id!`, read 2026-12-25 21:01 PST.
3. Solana mainnet RPC `getAccountInfo` at slot 486,072,727 on 2026-12-25 21:00:51 PST: executable account owned by the BPF loader.

(Source: `docs/solana/BUILD.md`, `config/solana/liquidation.json`, read 2026-12-25 22:06 PST.)

## Still open, marked FAILED-READ

- **Kamino instruction account layout:** `UNVERIFIED_S02_HTTP_410`. The S02 page returned HTTP 410. No layout is guessed.
- **marginfi program address:** unconfirmed.
- **Save program address:** unconfirmed.

These stay open in `config/solana/liquidation.json` and are not matrix fee rows. (Source: `docs/research/lender-chain-coverage-matrix-2026-12-25.md`, read 2026-12-25 22:06 PST.)

## The guard

`src/solana-liquidation.ts` exposes `hasConfirmedProgramId` and refuses a venue with `venue_program_address_unconfirmed`. A venue with no confirmed program address cannot be planned. (Source: `src/solana-liquidation.ts`, `src/solana.ts`, read 2026-12-25 22:06 PST.)
