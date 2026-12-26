## Arbitrage in plain words

Arbitrage is a round trip: swap one token to a second, then swap back, and keep the difference after fees. A trade is only counted when net profit after gas, swap fees, flash fee, slippage and price impact is above zero. (Source: `docs/definitions/arbitrage.md`, read 2026-12-25 22:06 PST.)

## How the code measures it

- `src/arbitrage.ts` defines the net formula and the exclusions.
- `src/arb-size.ts` finds the best trade size with a measured pool depth and flash fee.
- `scripts/arbitrage-scan.ts` (`npm run arb:scan`) scans on the configured chain.
- `src/eyes.ts` and `scripts/eyes-scan.ts` watch the gap and the pool edge.
- `scripts/gap-watch.ts` watches the per-minute gap.
- `scripts/venue-lender-matrix.ts` reads venues and lenders for a chain.

(Source: `docs/definitions/arbitrage.md`, `package.json`, read 2026-12-25 22:06 PST.)

## Research pages

| Topic | File | Source and read time |
| --- | --- | --- |
| Chain integrations and measured gaps | `docs/research/chain-integrations-2026-12-23.md` | Read 2026-12-25 22:06 PST |
| Lender and chain coverage matrix | `docs/research/lender-chain-coverage-matrix-2026-12-25.md` | Read 2026-12-25 22:06 PST |
| Gas and flash lender fees | `docs/research/gas-and-flash-lender-fees-2026-12-25.md` | Read 2026-12-25 22:06 PST |
| Solana arbitrage study | `docs/research/solana-arbitrage-2026-12-24.md` | Read 2026-12-25 22:06 PST |
| Host and API latency | `docs/research/latency-2026-12-23.md` | Read 2026-12-25 22:06 PST |
| Liquidation lifecycle | `docs/research/liquidation-lifecycle-2026-12-25.md` | Read 2026-12-25 22:06 PST |

## A plain limit

The venue matrix records that the top measured gaps were zero or negative after all costs on the dates read. A positive gross gap is not profit. (Source: `docs/research/venue-lender-matrix-2026-12-23.md`, read 2026-12-25 22:06 PST.)
