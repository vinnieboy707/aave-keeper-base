## Gas in plain words

Every transaction pays gas to the network. Gas is a small fee for the computer work a transaction uses. The keeper protects the money with a gas price ceiling, a daily gas limit and a per-attempt gas ceiling. It also checks that the operator wallet holds enough ETH for the attempt. (Source: `policy.json`, `docs/POLICY.md`, `docs/research/gas-and-flash-lender-fees-2026-12-25.md`, read 2026-12-25 22:06 PST.)

## Flash loans

A flash loan is money borrowed and paid back in the same transaction. The contract supports 18 provider rows in `data/lender-chain-matrix.json` (17 distinct families). A provider is used only when the chain config enables it and the quoted fee is within `maxFlashFeeBps` (10 bps). (Source: `data/lender-chain-matrix.json`, `docs/research/lender-chain-coverage-matrix-2026-12-25.md`, read 2026-12-25 22:06 PST.)

| ID | Provider | Enabled chains | Fee read | Status |
| --- | --- | --- | --- | --- |
| 1 | Aave V3 Pool (`flashLoanSimple`) | Ethereum, Base, Arbitrum | Live premium 5 bps on all three at 2026-12-25 11:40 PST | PASS |
| 2 | Balancer V2 Vault | Ethereum, Base, Arbitrum | Doc quote: 0 fees; live collector 0 at 2026-12-25 11:40 PST | PASS |
| 3 | Morpho Blue | Ethereum, Base | 0 bps: doc quote `flashFee` is zero and live `eth_getCode` read 2026-12-25 21:00:51 PST | PASS |
| 4 | Uniswap V3 pool | Ethereum, Base, Arbitrum | Documented and code-anchored | PASS |
| 5 | Compound V3 Comet | Ethereum, Base | Documented and code-anchored | PASS |
| 6 | Euler V2 EVault | Ethereum, Base | 0 bps built-in; hook-dependent, doc quote and live code read 2026-12-25 21:00:51 PST | PASS |
| 7 | Spark Pool | Ethereum | Documented and code-anchored | PASS |
| 8 | Uniswap V2 pair | Ethereum, Base | Documented and code-anchored | PASS |
| 9 | Equalizer | None enabled | NOT STATED: no published numeric fee found | PASS (fee not stated) |
| 10 | dYdX Solo Margin | Ethereum | NOT STATED: no published numeric fee found | PASS (fee not stated) |
| 11 | Maker / Sky DssFlash | Ethereum | Documented and code-anchored | PASS |
| 12 | Aave V3 Pool (batch `flashLoan`) | Ethereum, Base, Arbitrum | Same Aave source; premium waived only for approved borrowers on batch | PASS |
| 13 | Balancer V3 Vault | Ethereum, Base, Arbitrum | 0 bps; doc quote and live code read 2026-12-25 21:00:51 PST | PASS |
| 14 | Uniswap V4 PoolManager | Ethereum, Base | 0 bps; doc quote and live code read 2026-12-25 21:00:51 PST | PASS |
| 15 | PancakeSwap V2 pair | Ethereum | Documented and code-anchored | PASS |
| 16 | PancakeSwap V3 pool | Ethereum | Documented and code-anchored | PASS |
| 17 | DODO pool | Ethereum | Variable preview transaction fee; no fixed bps published. Read 2026-12-25 21:01 PST | PASS (variable) |
| 18 | Fluid / Instadapp | Ethereum | 5 bps on route 9; live `InstaFeeBPS()` and `calculateFeeBPS(9, live)` read 2026-12-25 21:00:51 PST | PASS |

Full quotes, URLs, blocks and code anchors are in `docs/research/lender-chain-coverage-matrix-2026-12-25.md` and `data/lender-chain-matrix.json` (read 2026-12-25 22:06 PST).

## What is open

- DODO's preview fee depends on pool state, so no fixed number is recorded.
- Equalizer and dYdX have no published numeric flash fee in the sources read.
- The matrix has 23 PASS rows and 0 failed read rows. It does not claim a live trade was profitable.

(Source: `docs/research/lender-chain-coverage-matrix-2026-12-25.md`, read 2026-12-25 22:06 PST.)

## Tips and priority fee

The keeper has a tip shelf built from one `eth_feeHistory` read, and gives up after two blocks if a send does not land. On Arbitrum it uses a priority-fee bid with five refusals. On mainnet it writes through Flashbots Protect. (Source: `docs/FRONT-RUNNING.md`, `docs/POLICY.md`, read 2026-12-25 22:06 PST.)
