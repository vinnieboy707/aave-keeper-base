# Solana — read-only chain stage

[← docs map](INDEX.md)

Solana is at the same read-only stage as Base and Arbitrum: there is a chain
entry, a config file, a keyless quote, live RPC reads, a network fee rule, a net
formula, the shared gas (zero line) verdict and tests. There is no Solana
program, no Aave market on Solana and no send path.

- Claims and sources: [docs/solana/README.md](solana/README.md)
- Chain entry: `SOLANA_CHAIN`, `NON_EVM_CHAINS` and `solanaChainEntry()` in
  `src/chains.ts` (outside `ENTRIES`, so EVM guards never see a Solana record)
- Config: `config/solana/chain.json` (schema `non-evm-chain-config/1`)
- Module: `src/solana.ts`
- Scanner: `scripts/solana-scan.ts` (`npm run sol:scan`)
- Rule tests: `tests/solana.test.ts` (11 tests)
- Owner task page: [docs/onboarding.html](onboarding.html)

## 1. Chain entry and config

| Field | Value | Source and read time (California) |
| --- | --- | --- |
| family | `solana` (non-EVM) | 2026-12-22 02:30 PST |
| chain-id style identifier | `5eykt4UsFv8P8NJdTREpY1vzqKqZKvdpKuc147dw2N9d` (mainnet-beta genesis hash) | live `getGenesisHash` at 2026-12-22 02:31:21 PST |
| cluster | `mainnet-beta` | <https://solana.com/docs/references/clusters.md>, 2026-12-22 02:30 PST |
| native token | `SOL`, 9 decimals, base unit `lamports`, 1,000,000,000 lamports per SOL | <https://solana.com/docs/core/accounts.md>, 2026-12-22 02:34 PST |
| RPC env name | `SOL_RPC` (exact; no other spelling is read) | `src/solana.ts` |
| RPC URL default in docs | `https://api.mainnet.solana.com` | <https://solana.com/docs/references/clusters.md>, 2026-12-22 02:30 PST |
| Jupiter quote host | `api.jup.ag`; quote URL `https://api.jup.ag/swap/v2/order` | <https://developers.jup.ag/docs/swap>, 2026-12-22 02:30 PST |
| Keyless Jupiter pace | 0.5 requests per second = 2,000 ms between calls | <https://developers.jup.ag/docs/portal/rate-limits.md>, 2026-12-22 02:30 PST |

The EVM chain-id type stays `number`: `chainEntries()` still returns only Base
(8453), Ethereum (1) and Arbitrum (42161), and `config/chains/` still holds only
those three files. The smallest extension is the separate non-EVM list
`NON_EVM_CHAINS`, which uses a string genesis hash. A test pins the EVM ids,
order, pools and Arbitrum pair ids so an EVM change would fail.

## 2. Read-only rule set in `src/solana.ts`

| Rule | Behavior | Test |
| --- | --- | --- |
| Chain entry exists | `SOLANA_CHAIN` and `config/solana/chain.json` agree on chain id, native token, `SOL_RPC` and `api.jup.ag`; EVM entries unchanged | `lists Solana beside the EVM chains and leaves every EVM chain entry unchanged` |
| `SOL_RPC` mandatory | Missing, blank, `SOL_RPC_URL`, `sol_rpc` or a non-http scheme refuses loudly with `SOL_RPC` in the message; no zero result | `fails loudly and names SOL_RPC when the RPC env is missing or blank, never reporting zero` and the CLI test |
| Quote failure loud | HTTP error, non-JSON or missing `inAmount`/`outAmount`/`router`/`feeBps` returns `status: FAILED` with the reason and no amount | `reports a Jupiter quote failure as FAILED and never as a zero, and the scan says DOES NOT CLEAR` |
| RPC context | `getHealth` must be `"ok"`, `getGenesisHash` must equal the configured genesis hash, `getSlot` at `finalized`, and `getRecentPrioritizationFees` must return at least one sample | `reads health, genesis hash, slot and priority fees and refuses a wrong genesis hash` |
| Network fee | 5,000 lamports base fee (one signature) + priority fee `ceil(max recent micro-lamports/CU * 1,400,000 / 1,000,000)`; labeled an upper bound | `computes the network fee from the 5,000 lamport base fee plus the max-CU priority-fee upper bound` |
| Net formula | net = USD gap (SOL out minus SOL in) - network fee USD - slippage allowance; Jupiter `outAmount` already deducts AMM and platform fees, so the quoted `feeBps` is shown and not subtracted twice | `computes net as the USD gap minus the network fee and the slippage allowance` |
| Floor | Shared `src/profit-floor.ts`: net must be above zero after network fee and slippage (the m321 zero line, no extra USD floor); at or below it prints `DOES NOT CLEAR`, above it `CLEARS` | `refuses a round-trip route whose net is zero or below (m321 zero line)` and `clears the zero line only when a measured route nets above zero after costs` |
| No send | No sign, send, wallet or signing key code; the CLI refuses `--send` and `--live`; it prints the RPC host, never the `SOL_RPC` value | `contains no sign or send capability and never prints the SOL_RPC value` |

A failed read or quote is reported as `FAILED` and never as a zero. The scanner
has no default RPC URL: when `SOL_RPC` is missing it fails with the exact name
`SOL_RPC`. The quote host comes from the chain entry, not from a key.

## 3. What the scan does

`npm run sol:scan` reads two Jupiter Swap V2 quote-only orders (SOL -> USDC,
then USDC -> SOL with the exact leg 1 output), reads the Solana RPC health,
genesis hash, slot and recent priority fees, computes the SOL USD price from
leg 1, and prints:

- the chain id and native token;
- the RPC host, genesis hash and slot (never the RPC URL value);
- the two route legs with the Jupiter router, `routePlan` legs when present,
  the quoted `feeBps` and price impact;
- the network fee parts and the upper-bound label;
- the gap, network fee, slippage allowance and net in USD;
- `CLEARS` or `DOES NOT CLEAR` against the shared gas (zero line).

Commands:

```bash
npm run sol:scan
npm run sol:scan -- --size-sol 1 --slippage-bps 30 --json
npm run sol:scan -- --send
npm test -- tests/solana.test.ts
```

`--send` and `--live` are refused: this build has no send path.

## 4. Red then green proofs

Run date: 2026-12-22. Red proof for the missing module: `node --import tsx --test
tests/solana.test.ts` exited `1` at 2026-12-22 02:36:19 PST (`ERR_MODULE_NOT_FOUND`
for `src/solana.js`). Green proof: the same command exited `0` at 2026-12-22
02:39:08 PST (11 tests, 11 pass, 0 fail).

Each rule was then broken on purpose, run, and restored (`cmp` confirmed each
restore). Command: `node --import tsx --test --test-name-pattern=<name>
tests/solana.test.ts`.

| Rule | Break | Red exit | Green exit |
| --- | --- | ---: | ---: |
| Chain entry and config | changed `config/solana/chain.json` `chainId` to `wrong-genesis` | 1 | 0 |
| `SOL_RPC` mandatory | disabled the blank/missing `SOL_RPC` refusal branch | 1 | 0 |
| Jupiter failure reported FAILED | replaced the HTTP 429 reason with `generic failure` | 1 | 0 |
| Floor refuses below gas (zero line) | forced `verdict: 'CLEARS'` and `floorCleared: true` | 1 | 0 |

## 5. What is not built and the next piece

- No Aave V3 market on Solana exists in the official Aave deployment list read
  2026-12-22 02:30 PST; Aave App lets users deposit USDC/USDT from Solana into
  Aave App balances, which is not a Solana lending market.
- No Solana program, no liquidation path, no swap execution, no signing and no
  key. Nothing in this change moved money.
- No Solana borrowing positions or health factor reader exists here.
- Next piece: choose a Solana lending venue with a real program and build a
  separate read-only position and liquidation-math module, then a quote and
  simulation path. That needs a venue choice and a program audit before any
  send path. The read-only quote, chain entry, config and scanner are complete.
- Chenzo must provide: set `SOL_RPC` (exact name) to a Solana mainnet HTTP RPC
  URL in the project secrets or `~/.config/aave-keeper/secrets.env` so
  `npm run sol:scan` can run live. Quotes work keyless; no Jupiter key is asked
  for.
