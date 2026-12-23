# The eyes — one read-only cross-chain gap scanner

[← docs map](INDEX.md)

`npm run eyes:scan` reads every venue the repo already knows on Ethereum
mainnet, Base, Arbitrum and Solana at one block per EVM chain and one slot on
Solana. It prints one table of every real gap, ranked by net after all costs,
with `CLEARS` or `DOES NOT CLEAR` against the shared gas (zero line).

The scanner is read-only: it has no sign path, no send path, no wallet and no
key. It never prints a key value. A failed leg read prints `FAILED` and its
reason for that row, never a zero or a guess.

- Module: `src/eyes.ts`
- Scanner: `scripts/eyes-scan.ts` (`npm run eyes:scan`)
- Shared EVM quote engine: `createEvmQuoteFn` in `src/arbitrage.ts` (also used
  by `npm run arb:scan`; there is no second EVM quote engine)
- Solana quote: `scanSolanaQuote` in `src/solana.ts` (no second Solana quote)
- Rule tests: `tests/eyes.test.ts` (10 tests)

## 1. Run it

```bash
npm run eyes:scan
npm run eyes:scan -- --chain base
npm run eyes:scan -- --size-usd 500 --size-sol 1 --slippage-bps 30
npm run eyes:scan -- --json
```

| Flag | Default | Meaning |
| --- | --- | --- |
| `--chain` | `all` | `all`, `ethereum`, `base`, `arbitrum` or `solana` |
| `--size-usd` | `500` | Notional USD size probed on each EVM pair |
| `--size-sol` | `1` | SOL size probed on Solana |
| `--slippage-bps` | `30` | Slippage allowance in basis points |
| `--json` | off | Print the rows and report as JSON |
| `--send`, `--live` | refused | Exit 1 with a read-only refusal; nothing is signed or sent |

Exit code is `0` only when there is at least one row and every row was read.
Exit code is `1` when there are no rows or any row is `FAILED`.

Environment: `ETHEREUM_RPC_URL` (or `RPC_URL`), `BASE_RPC_URL`,
`ARBITRUM_RPC_URL` and `SOL_RPC`. A chain with no env URL uses the recorded
public host in the pair list. A missing or failing `SOL_RPC` makes the Solana
row `FAILED` with the reason naming `SOL_RPC`, and the exit code is 1.

## 2. What is read

| Chain | Venues | Source of addresses |
| --- | --- | --- |
| Ethereum mainnet | Four two-venue pairs (cbBTC/WETH 0.05%-0.3%, cbBTC/WETH 0.05%-1%, cbBTC/USDC 0.05%-0.3%, cbETH/WETH 0.01%-0.05%) and six single-venue rows (WETH/USDC 0.05%, EURC/USDC 0.05%, AAVE/WETH 0.3%, tBTC/cbBTC 0.01%, wstETH/WETH 0.01%, weETH/WETH 0.01%) | Recorded pools in `data/ethereum-venue-fees-2026-12-21.json`, tokens and Aave pool in `config/chains/ethereum.json`, Uniswap V3 QuoterV2 recorded with the venue fees. No venue is invented. A single recorded venue cannot form a gap, so its row is `FAILED` with the reason. |
| Base | Every pair in `ARB_PAIRS` on Base | `data/base-venues.json` via `src/arbitrage.ts` |
| Arbitrum | Every pair in `ARB_PAIRS` on Arbitrum | `data/arbitrum-venue-fees-2026-12-21.json` via `src/arbitrage.ts` |
| Solana | SOL -> USDC -> SOL | Keyless Jupiter Swap V2 quote via `src/solana.ts` |

Each EVM pair is read at one pinned block: Aave oracle prices, Aave
`FLASHLOAN_PREMIUM_TOTAL`, gas price, the Base L1 fee from the GasPriceOracle,
and both venue quotes through `createEvmQuoteFn`. Quote calls are paced (250 ms
between calls) and hosts are spread by chain. Solana uses the Jupiter keyless
pace from `src/solana.ts`.

## 3. Table columns

`Route`, `Size probed`, `Raw gap`, `Swap fees`, `Flash fee`, `Gas`, `L1 fee`,
`Slippage allowance`, `Net`, `Floor`, `Verdict`, `Source`, `Read (California)`.

- Net = raw gap minus swap fees on both legs, flash fee, gas, L1 fee and
  slippage allowance.
- The verdict uses the shared floor `profitFloorVerdict` from
  `src/profit-floor.ts`: net must be above gas (zero line).
- On Solana, swap fees are included in each Jupiter `outAmount` and printed as
  `included in Jupiter outAmount`; there is no Solana flash-loan path, so the
  flash fee is `not applicable`; L1 fee is `not applicable on Solana`; the
  network fee upper bound is the gas column.
- A `FAILED` row prints `FAILED` in every numeric column and the reason in the
  source column. It has no net, no floor and no verdict other than `FAILED`.
- A single-venue pair is a `SKIPPED` row with the reason `needs two venues`. It
  prints `SKIPPED` in every numeric column, is not a loss, never prints zero and
  never makes the exit code 1.
- A quote that fails on the primary host is retried once on the second recorded
  host at the same block. If it fails on both, the row is `FAILED` with the
  revert reason and both host names. Exit is 1 only for a `FAILED` row or no rows.

## 4. Rule tests and red then green proof

`tests/eyes.test.ts` covers each rule offline with injected scans. Rule proofs
were run one rule at a time: break the rule, run the focused test to see exit
1, restore the source, run it again to see exit 0.

All 10 tests were green at 2026-12-22 05:33 PST after the restores, and each
broken copy was compared with `cmp` before the green run.

| Rule | Test | Proof (red -> green) |
| --- | --- | --- |
| Ranked table, highest net first, CLEARS or DOES NOT CLEAR from the shared floor (floor verdict forced to CLEARS) | `one ranked table of real gaps` | exit 1 -> exit 0 |
| A failed leg read prints FAILED and never zero or a guess (FAILED cell changed to `0.00000000`) | `a failed leg read prints FAILED` | exit 1 -> exit 0 |
| Solana row fees, notes and shared verdict (swap fee note removed) | `Solana net row shows Jupiter fee as included` | exit 1 -> exit 0 |
| Every recorded venue on all four chains is covered; shared quote code reused; no sign or send (Base and Arbitrum pairs removed) | `the eyes pair set covers every venue` | exit 1 -> exit 0 |
| A thrown chain read becomes a FAILED row, other rows stay, exit 1 (catch rethrows) | `runEyesScan turns a thrown chain read into FAILED rows` | exit 1 -> exit 0 |
| A chain reported OK with no block number is reported FAILED, never OK (block guard disabled) | `a chain reported OK with no block number is reported FAILED, never OK` | exit 1 -> exit 0 |
| A single-venue pair is SKIPPED with `needs two venues`, never FAILED or zero (single row forced back to FAILED) | `a single-venue pair is SKIPPED with needs two venues and never FAILED or zero` | exit 1 -> exit 0 |
| A quote that reverts on both hosts is FAILED with the revert reason and both hosts named (combined reason removed) | `a quote that reverts on both hosts is FAILED with the revert reason and both hosts named` | exit 1 -> exit 0 |
| The shared EVM quote callback reads fee and quote, paces calls, fails with a reason on a bad quoter result (not broken; proof of call coverage) | `the shared EVM quote callback reads fee and quote` | covered, green exit 0 |
| Docs, runbook and changelog name the scanner and its rules (index link broken) | `eyes docs, runbook and changelog name the scanner` | exit 1 -> exit 0 |

## 5. Live smoke run

A read-only `npm run eyes:scan -- --chain base` ran at 2026-12-22 04:24 PST
against the recorded public Base host and read block data at one pinned block:
2 rows measured, 2 `DOES NOT CLEAR`, 0 `FAILED`, exit 0. Nets were
-2.43528153 USD and -2.58268074 USD against the 0.01254806 and 0.01247358 USD
floors. That live run showed viem returns a pool `uint24` fee as a JS number;
the shared quote callback accepts a number or a bigint and a test covers it.

## 6. Live proof on Ethereum, Arbitrum and Solana (m282)

All three runs were read-only: no sign, no send, no key. Read times are
America/Los_Angeles. No chain showed a net above its profit floor.

### Ethereum mainnet

- Command: `ETHEREUM_RPC_URL=https://ethereum-rpc.publicnode.com npm run eyes:scan -- --chain ethereum --json`
- Exit code: `1` (6 rows measured OK, 8 rows FAILED)
- Block: `26686188` (one block for every Ethereum row)
- Host: `ethereum-rpc.publicnode.com`; read at `2026-12-22 05:18 AM PST` (`2026-12-22T13:18:24.297Z`)
- Source: live `npm run eyes:scan` JSON output; recorded Ethereum venues in `data/ethereum-venue-fees-2026-12-21.json` and `config/chains/ethereum.json`
- Best net after all fees: `-4.28159239 USD`, route `ethereum:cbETH/WETH 0.01%-0.05% eth-uniswap-v3-cbeth-weth-100->eth-uniswap-v3-cbeth-weth-500`, size `$500`, floor `0.12065144 USD`, verdict `DOES NOT CLEAR`
- The 8 FAILED rows: 6 single-venue rows (no second recorded venue) and 2 rows for `cbBTC/WETH 0.05%-1%` at block `26686188` (the 1% pool quote reverted). They print FAILED with the reason, never zero.
- Note: the first try without `ETHEREUM_RPC_URL` used `RPC_URL`, which is an Arbitrum Alchemy host, and failed with `RPC Request failed.` The passing command sets `ETHEREUM_RPC_URL` to the recorded public Ethereum host.

### Arbitrum

- Command: `ARBITRUM_RPC_URL=https://arbitrum-one-rpc.publicnode.com npm run eyes:scan -- --chain arbitrum --json`
- Exit code: `0` (2 rows measured OK, 0 FAILED)
- Block: `535676171` (one block for every Arbitrum row)
- Host: `arbitrum-one-rpc.publicnode.com`; read at `2026-12-22 05:18 AM PST` (`2026-12-22T13:18:27.653Z`)
- Source: live `npm run eyes:scan` JSON output; recorded Arbitrum venues in `src/arbitrage.ts` from `docs/PAIR-ALIGNMENT.md` and `docs/runbook/CHAINS-VENUES-PAIRS.md`
- Best net after all fees: `-2.65024950 USD`, route `arbitrum:WETH/USDC arb-pancake-v3-weth-usdc-500->arb-uniswap-v3-weth-usdc-500`, size `$500`, floor `0.01779936 USD`, verdict `DOES NOT CLEAR`
- Note: the first try used the recorded `arb1.arbitrum.io/rpc` host and failed with `HTTP request failed.` The passing command sets `ARBITRUM_RPC_URL` to the recorded public Arbitrum host.

### Solana

- Command: `npm run eyes:scan -- --chain solana --json`
- Exit code: `1` (1 row FAILED, 0 measured)
- Block or slot: none read; status `FAILED` and no net, never zero
- Host: none read; the scan stopped before any Solana RPC call
- Source: live `npm run eyes:scan` JSON output; read at `2026-12-22 05:17 AM PST` (`2026-12-22T13:17:40.147Z`)
- Exact failure: `FAILED: solana missing_rpc: SOL_RPC is not set; set SOL_RPC to a Solana mainnet HTTP RPC URL in the project secrets or ~/.config/aave-keeper/secrets.env`
- The one thing Chenzo must set: `SOL_RPC` to a Solana mainnet HTTP RPC URL (project secrets or `~/.config/aave-keeper/secrets.env`).

## 7. m284 fix: single-venue SKIPPED and second-host retry

### The 8 FAILED rows from the m282 mainnet run at block 26686188

Six were single-venue rows that should never have been scored:
`WETH/USDC 0.05%`, `EURC/USDC 0.05%`, `AAVE/WETH 0.3%`, `tBTC/cbBTC 0.01%`,
`wstETH/WETH 0.01%` and `weETH/WETH 0.01%`. Each has one recorded venue, so no
gap exists. They are now `SKIPPED` with the reason `needs two venues`.

Two were real quote failures at block 26686188: the two directions of
`ethereum:cbBTC/WETH 0.05%-1%` (1% pool), where `quoteExactInputSingle` reverted
on the 1% pool venue. They are retried once on a second host and stay `FAILED`
with the revert reason and both hosts named when the second try also reverts.

### Fresh mainnet run after the fix

- Command: `ETHEREUM_RPC_URL=https://ethereum-rpc.publicnode.com npm run eyes:scan -- --chain ethereum --json`
- Exit code: `1`
- Row counts: `ok 6`, `skipped 6`, `failed 2`
- Blocks: `26686271` and `26686272` (fresh block; four pairs read at one pinned block each)
- Hosts: primary `ethereum-rpc.publicnode.com`, retry host `eth.drpc.org`; read at `2026-12-22 05:35 AM PST` (`2026-12-22T13:35:10.200Z`)
- Best net after all fees: `-4.32805359 USD`, route `ethereum:cbETH/WETH 0.01%-0.05% eth-uniswap-v3-cbeth-weth-100->eth-uniswap-v3-cbeth-weth-500`, size `$500`, floor `0.16711264 USD`, verdict `DOES NOT CLEAR`
- No row showed net above its floor.
- The 2 FAILED rows are the two directions of `ethereum:cbBTC/WETH 0.05%-1%` at block `26686272`. Each reason names both hosts and the revert reason: `Details: execution reverted: Unexpected error`.

### Fresh cbBTC/WETH 1% round-trip recheck (2026-12-23)

Read-only, no sign, no send, no key. Source: `data/ethereum-venue-fees-2026-12-21.json` `round_trip_recheck` and `docs/audit/floor-and-fee-fixes-2026-12-21.md`.

- Read 1: `mainnet.gateway.tenderly.co`, block `26692909` (`0x1062cb5720c32fc61d207b55cac9ef28c2bd04edafcd0e94ddf57be346691f13`), block time `2026-12-23 03:51:35 PST`, read `2026-12-23 03:51:46 PST`.
- Read 2 (second host): `eth-mainnet.public.blastapi.io`, block `26692913` (`0xc6a228c5f757e9b1e664014a6c8df191df91c63f4459772a4512c0cdacffd0cc`), block time `2026-12-23 03:52:23 PST`, read `2026-12-23 03:52:28 PST`. A retry on `rpc.flashbots.net` returned HTTP 403 `rpc method is not whitelisted` for `eth_call`.
- The recorded cbBTC/WETH 1% pool in `data/ethereum-venue-fees-2026-12-21.json` at both blocks: `liquidity()` = `0`, `fee()` = `10000`, `slot0` sqrtPriceX96 `138013138542954309105306`, tick `-265224`, cbBTC balance `1` raw unit, WETH balance `2` wei. Aave oracle cbBTC `$47,181.59907804`, WETH `$1,516.11946971`; Aave V3 flash premium `5` bps; gas price `104,361,821` wei (read 1) and `102,025,522` wei (read 2).
- Size `$100` = `211,947` raw cbBTC = `0.00211947` cbBTC = `$99.99998379793344`. Quote `quoteExactInputSingle` cbBTC → WETH on the 1% pool: **FAILED**, revert `Unexpected error`, on both hosts. No leg 2 and no gas estimate exist.
- **Net: FAILED (no executable quote); not above zero.** The route cannot pay today because the pool has zero active liquidity. Fee-only upper bound with zero price impact and zero gas: two 1% pool fees = `$0.9999998379793344` + `$0.9899998395995411`, flash fee 5 bps = `$0.04999999189896672`, net before gas = `-$2.039999669477846`; the gap to zero is at least `$2.04` plus gas.

### Blocked zero-liquidity pool (2026-12-23)

The recorded cbBTC/WETH 1% pool in `data/ethereum-venue-fees-2026-12-21.json` is
marked blocked: `liquidity()` returned 0 at block 26692909 on
`mainnet.gateway.tenderly.co` (read 2026-12-23 03:51:46 PST) and block 26692913
on `eth-mainnet.public.blastapi.io` (read 2026-12-23 03:52:28 PST), and the $100
quote reverted `Unexpected error`. The pair entry stays in `ETHEREUM_EYES_PAIRS`
(not deleted). The shared quote engine now reads `liquidity()` at the pinned
block before quoting (see `src/pool-liquidity.ts`), so the route is a FAILED
quote and is never ranked while the pool is empty; a fresh read above 0 lets it
return by itself. Full audit: `docs/audit/m311-cbbtc-weth-1pct-zero-liquidity-2026-12-23.md`.

## 8. Not covered

- No live run is stored in tests. A live Solana `npm run eyes:scan` needs
  `SOL_RPC`; the Solana row fails loudly without `SOL_RPC`.
- Ethereum has no recorded second venue for the four single-venue tokens, so
  those rows stay `FAILED` until a second recorded venue exists.
- The scanner does not sign, send, approve or move money.
