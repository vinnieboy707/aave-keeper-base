## Read-only research commands

These commands read chain data and print findings. None signs or sends. (Source: `ingest/chronos-console/docs/COMMANDS.md` at commit `9d41edd`, read 2026-12-25 22:06 PST.)

| Command | What it reads | Source |
| --- | --- | --- |
| `chronos markets` | dYdX v4 perpetuals from the public indexer | `COMMANDS.md`, read 2026-12-25 22:06 PST |
| `chronos basis` | dYdX perp against Arbitrum spot: basis, funding, open interest | `COMMANDS.md`, read 2026-12-25 22:06 PST |
| `chronos sol scan\|watch\|policy` | Solana SOL/USDC and SOL/USDT round trips, fees apart from the gap | `COMMANDS.md`, read 2026-12-25 22:06 PST |
| `chronos history` | Old-block study, anomalies and winner contracts | `COMMANDS.md`, read 2026-12-25 22:06 PST |
| `chronos study --sizes` | Expected and realized net by trade size from receipts | `COMMANDS.md`, read 2026-12-25 22:06 PST |
| `chronos study --winners` | Top arbitrage contracts and reachability, with GO or NO-GO | `COMMANDS.md`, read 2026-12-25 22:06 PST |
| `chronos research [h]` | What arbitrage landed on Arbitrum in the last hours | `COMMANDS.md`, read 2026-12-25 22:06 PST |
| `chronos liquidations` | Every Aave liquidation on Arbitrum and Base and what winners kept | `COMMANDS.md`, read 2026-12-25 22:06 PST |
| `chronos uniswapx` | Whether UniswapX orders on Arbitrum are worth filling | `COMMANDS.md`, read 2026-12-25 22:06 PST |
| `chronos oneinch` | 1inch routable sources against `venues.json` | `COMMANDS.md`, read 2026-12-25 22:06 PST |
| `chronos explorers` | Every block explorer per chain and which agree | `COMMANDS.md`, read 2026-12-25 22:06 PST |
| `chronos balances` | ETH and main tokens of owner, executor and contract across chains | `COMMANDS.md`, read 2026-12-25 22:06 PST |
| `chronos gas 0xTX…` | Measured gas from real transactions | `COMMANDS.md`, read 2026-12-25 22:06 PST |
| `chronos audit` | Checks pool addresses in the registry on-chain | `COMMANDS.md`, read 2026-12-25 22:06 PST |
| `chronos provenance` | Compiles the shipped contract artifact and compares it with the deployment | `COMMANDS.md`, read 2026-12-25 22:06 PST |

## Go or no-go

The winner and UniswapX studies print **GO** or **NO-GO**. A GO is a reason to look closer, not a promise of profit. Every result carries its own measured numbers. (Source: `ingest/chronos-console/docs/COMMANDS.md`, `README.md`, read 2026-12-25 22:06 PST.)

## The one recorded result

The last recorded scan at block 528,862,023 found 423 markets, 197 usable, 448 to 460 routes quoted, 12 sized, and **0 cleared the profit floor**. (Source: `README.md` at commit `9d41edd`, read 2026-12-25 22:06 PST.)

## Limits

`chronos oneinch` is never called by a scan, a quote or a send. `chronos basis` ranks where to look; it cannot size or send. The Solana commands are read-only. (Source: `ingest/chronos-console/docs/COMMANDS.md`, read 2026-12-25 22:06 PST.)
