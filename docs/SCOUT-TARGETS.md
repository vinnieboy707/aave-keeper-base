# Scout target registry — where each chain's opportunity scanner looks (m363)

Read-only inspection and fix of the part of `aave-keeper-base` that decides **where**
to look for liquidations. No key was read or printed, no transaction was signed or
sent, no contract changed and no deploy ran. Full confirmed addresses, evidence
strings, failed attempts and candidates are in [`config/scout-targets.json`](../config/scout-targets.json);
`src/scout-targets.mjs` loads and checks that file for every scanner.

## What was inspected

- `scripts/liquidation-scout.mjs` (Borrow-event borrower discovery, health ranking, watchlist writer)
- `scripts/liquidation-watch.mjs` (fixed-watchlist health and oracle watch)
- `src/borrowers.ts` (keeper Borrow-log index: chunk size, fallback hosts, unknown-chain default)
- `scripts/universe.ts`, `scripts/pool-scan.ts`, `scripts/path-scan.ts` (Base flash-universe, pool and path scanners)
- `src/solana.ts`, `scripts/solana-scan.ts`, `config/solana/liquidation.json` (Solana mints, Jupiter URL, genesis hash, venue programs)
- `src/chains.ts` and `spec/keeper.spec.json` (keeper chain entries and the Base data provider they name)

Before this change the scout and watch scripts hardcoded the Ethereum mainnet Pool,
oracle, data provider and hosts; `src/borrowers.ts` gave any chain other than
Ethereum the Base 40,000-block Borrow window; Base scanners hardcoded their Aave,
Balancer, Morpho, Compound, Euler and Uniswap addresses; and `src/chains.ts` named
a stale Base data provider.

## The registry

`config/scout-targets.json` (`schema: scout-targets/1`) has one entry for each
chain. Every EVM address is `CONFIRMED` only with its own `chainId`, a positive
`block`, a `method`, a `source` and a California `readAtPt` (PST). A place that is
not confirmed is `FAILED-READ` with a reason, a fix step, a PST failure time and a
null address/program id. The loader refuses: a Solana/EVM mix-up, wrong-chain
evidence, a chain-specific Aave address copied from another chain, zero or invalid
addresses, missing evidence, FAILED-READ carrying a guess, a `CONFIRMED` required
place that is not confirmed, and unknown chains.

### Ethereum mainnet — chain 1, block 26,712,823 (read 2026-12-25 22:46:08 PST)

Host read: `https://ethereum-rpc.publicnode.com`.

| Place | Address (short; full in registry) | Status | Source read |
| --- | --- | --- | --- |
| Aave V3 Pool | `0x87870B…4fA4E2` | CONFIRMED | `eth_getCode` and `getReservesList()` includes USDC; block 26,712,823 |
| Aave data provider | `0x0a16f2…3bECD` | CONFIRMED | PoolAddressesProvider `0x2f39d2…94E9e` `getPoolDataProvider()`; 7,435 bytes |
| Aave oracle | `0x54586b…Ca0C2` | CONFIRMED | provider links pool/oracle; USDC price 99981016 (8 dp) |
| WETH / USDC | `0xC02aaA…6Cc2` / `0xA0b869…6eB48` | CONFIRMED | token reads |
| Uniswap V3 factory / router | `0x1F9843…1F984` / `0x68b346…65Fc45` | CONFIRMED | fee tick spacing 1/10/60/200; router `WETH9()` matches WETH |
| Uniswap V4 PoolManager | `0x000000…8A90` | CONFIRMED | 24,009 bytes and vendor deployment page |
| Balancer V2 Vault | `0xBA1222…F2C8` | CONFIRMED | code and fee collector read |
| Fee tiers | units 100/500/3000/10000 | CONFIRMED | factory `feeAmountTickSpacing` = 1/10/60/200 |
| Borrow log window | start 10,000 / keeper 100 / min 500 blocks; fallback Tenderly, Cloudflare | CONFIRMED | measured ranges recorded in `src/borrowers.ts` and scout header |
| Balancer pools API | `https://api.balancer.fi/pools/1` | FAILED-READ | workspace request at 2026-12-25 22:51:56 PST returned no HTTP response |

### Base — chain 8453, block 75,385,979 (read 2026-12-25 22:46:12 PST)

Host read: `https://base-rpc.publicnode.com`.

| Place | Address (short; full in registry) | Status | Source read |
| --- | --- | --- | --- |
| Aave V3 Pool | `0xA238Dd…8d1c5` | CONFIRMED | 15 reserves, USDC present; block 75,385,979 |
| Aave data provider | `0x0F4373…0C73A` | CONFIRMED | provider `0xe20fCB…d64D` `getPoolDataProvider()` at block 75,386,093; 7,435 bytes; answers `getReserveTokensAddresses(USDC)` |
| Aave oracle | `0x2Cc0Fc…Ae156` | CONFIRMED | USDC price 99985288 |
| WETH / USDC | `0x420000…0006` / `0x833589…A02913` | CONFIRMED | token reads |
| Uniswap V3 factory / router / QuoterV2 | `0x33128a…6FDfD` / `0x262666…41e481` / `0x3d4e44…35B76a` | CONFIRMED | fee spacing; router WETH9; QuoterV2 8,273 bytes at block 75,389,256 (vendor deployments page) |
| Uniswap V4 PoolManager | `0x498581…52b2b` | CONFIRMED | 24,009 bytes and vendor deployment page |
| Balancer Vault / collector | `0xBA1222…F2C8` / `0xce8868…109f9F` | CONFIRMED | code reads at block 75,387,250 |
| Morpho Blue / Compound Comet | `0xBBBBBB…FFCb` / `0x9c4ec7…9fF58bf` | CONFIRMED | code reads at block 75,387,250 |
| Euler eWETH / eUSDC / Uniswap V2 factory | `0xC64FD6…aE32E` / `0xffaabc…33b66` / `0x8909Dc…18eC6` | CONFIRMED | code reads at block 75,387,250 |
| Fee tiers / block time | 100/500/3000/10000 / 2 s | CONFIRMED | factory tick spacing read |
| Borrow log window | start 40,000 / keeper 40,000 / min 500 blocks | CONFIRMED | Base publicnode 40,000-block measurement in `src/borrowers.ts`; live Base scan note in `docs/audit/discovery-aave-base-arbitrum-2026-12-20.md` |
| Balancer pools API | `https://api.balancer.fi/pools/8453` | FAILED-READ | workspace request at 2026-12-25 22:51:56 PST returned no HTTP response |

**Gap fixed on Base:** the live PoolAddressesProvider returned
`0x0F43…0C73A` as its data provider at block 75,386,093; the tree named the older
`0x2d8A…38Ac` in `src/chains.ts`, `scripts/make-a-trade.ts` and
`spec/keeper.spec.json`. Those now use the live address; spec version becomes 39,
`docs/REFERENCE.md` is regenerated, `docs/SYSTEM-MAP.md` and
`data/address-provenance.json` are updated, and the old address stays only in
historical records. The Base scanners (`universe`, `pool-scan`, `path-scan`) now
read every address, fee tier and block time from the Base registry entry.

### Arbitrum One — chain 42161, block 536,800,115 (read 2026-12-25 22:46:14 PST)

Host read: `https://arbitrum-one-rpc.publicnode.com`.

| Place | Address (short; full in registry) | Status | Source read |
| --- | --- | --- | --- |
| Aave V3 Pool | `0x794a61…814aD` | CONFIRMED | 21 reserves, USDC present |
| Aave data provider | `0x243Aa9…3c43b` | CONFIRMED | provider `0xa97684…B3CDb` `getPoolDataProvider()`; 7,435 bytes |
| Aave oracle | `0xb56c2F…2C7C7` | CONFIRMED | USDC price 99987851 |
| WETH / USDC | `0x82aF49…3fBab1` / `0xaf88d0…8e5831` | CONFIRMED | token reads |
| Uniswap V3 factory / router | `0x1F9843…1F984` / `0x68b346…65Fc45` | CONFIRMED | fee spacing; router WETH9 matches Arbitrum WETH |
| Balancer V2 Vault | `0xBA1222…F2C8` | CONFIRMED | code and fee collector read |
| Uniswap V4 PoolManager | `0x360E68…9FB32` | CONFIRMED | 24,009 bytes at block 537,512,492 (2026-12-28 10:05:02 PST); official Uniswap v4 deployments page and `deployments.json` list it for Arbitrum One; provider 14 enabled in `config/chains/arbitrum.json` on 2026-12-28 after the Arbitrum fork proof |
| Fee tiers | 100/500/3000/10000 | CONFIRMED | factory tick spacing 1/10/60/200 |
| Borrow log window | start 5,000 / keeper 5,000 / min 100 blocks; hosts arb1, publicnode, publicnode | CONFIRMED | live Borrow-topic range test at head 536,801,009 on 2026-12-25 22:50:57 PST: `arb1.arbitrum.io/rpc` answered 5,000 blocks (9 logs); publicnode and drpc refused 500+ blocks |
| Balancer pools API | `https://api.balancer.fi/pools/42161` | FAILED-READ | workspace request at 2026-12-25 22:51:56 PST returned no HTTP response |

**Gap fixed on Arbitrum:** the keeper had no Arbitrum Borrow-log window and fell
into the Base default; the scout and watch had no Arbitrum path. Arbitrum now has
its own registry entry, `scout:arbitrum`, `watch:arbitrum`, its own watchlist and
cache files, a 5,000-block window on `arb1.arbitrum.io/rpc` with 100-block
halving, and the v4 PoolManager confirmed on 2026-12-28 against the official
Uniswap deployments (provider 14 enabled in the chain config on 2026-12-28 after the Arbitrum fork proof).

### Solana — genesis `5eykt4UsFv8P8NJdTREpY1vzqKqZKvdpKuc147dw2N9d` (slot 486,103,370; read 2026-12-25 22:51:21 PST)

Solana has no Aave V3 Pool and no EVM fields; its registry entry is refused by the
EVM loader. Host: `https://api.mainnet.solana.com` (`SOL_RPC` env name).

| Place | Value | Status | Source read |
| --- | --- | --- | --- |
| RPC / genesis | `https://api.mainnet.solana.com`, genesis above | CONFIRMED | `getGenesisHash`, `getSlot` at slot 486,103,370 |
| Jupiter quote API | `https://api.jup.ag/swap/v2/order` | CONFIRMED | official Swap V2 docs read 2026-12-22 02:30 PST |
| SOL mint | `So11111111111111111111111111111111111111112` | CONFIRMED | Jupiter quote example plus `getAccountInfo` (owner Tokenkeg, 82 B) at slot 486,103,370 |
| USDC mint | `EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v` | CONFIRMED | Jupiter quote example plus `getAccountInfo` (owner Tokenkeg, 82 B) at slot 486,103,370 |
| Kamino Lend program | `KLend2g3cP87fffoy8q1mQqGKjrxjC8boSyAYavgmjD` | CONFIRMED | official docs and GitHub plus `getAccountInfo` executable, owner BPFLoaderUpgrade, 36 B, slot 486,103,370 |
| marginfi / Project 0 | none | FAILED-READ | vendor docs give no mainnet program id; config holds null |
| Save (formerly Solend) | none | FAILED-READ | vendor docs give no mainnet program id; config holds null |

**Gap fixed on Solana:** `src/solana.ts` now reads the mints, decimals, Jupiter URL
and genesis hash from the Solana registry entry instead of its own literals; the
config/Solana test pins the registry's venues and programs to
`config/solana/liquidation.json` (Kamino confirmed, marginfi and Save null). This
was a quote scanner only: no Solana transaction was built, signed or sent.

## Fixes by chain, in one line each

- **Ethereum mainnet:** scout and watch now read the registry for pool, oracle, data provider, hosts, block time, log window and output paths; mainnet output paths stay unchanged.
- **Base:** stale data provider replaced by the live one across keeper entry, trade script, spec and docs; universe, pool-scan and path-scan read the Base registry entry; borrower window from the registry.
- **Arbitrum One:** first real Arbitrum scout/watch path, own Borrow window and hosts, own watchlist and cache, v4 PoolManager kept FAILED-READ and refused.
- **Solana:** tokens, Jupiter URL and genesis read from the registry; Kamino confirmed; marginfi and Save kept FAILED-READ; no EVM fields.

## Guards and proofs

`tests/scout-targets.test.ts` has six tests: all four chains with own-chain
evidence and PST times; wrong-chain/copied address refusal; unconfirmed value
used as confirmed refusal; scanners read the registry with no hardcoded
cross-chain target; keeper entries and Borrow windows agree with the registry;
Solana tokens, Jupiter URL and venue programs agree with the Solana config. Each
guard was broken, run red (exit 1), restored and run green (exit 0); rows 350-355
of [TEST-RED-PROOFS.md](TEST-RED-PROOFS.md) and KE-350 to KE-355 of
[KNOWN-ERRORS.md](KNOWN-ERRORS.md) record the runs.

## What is still open, and why

Every remaining item needs Chenzo or a live fact outside this workspace:

1. **Arbitrum Uniswap V4 PoolManager** (`0x360E68…9FB32`): 24,009 bytes of code
   exist at the candidate address, but no vendor page read in this session
   confirms it as canonical. Fix step: read the Uniswap v4 deployment docs for
   Arbitrum One (or a vendor executable read); if confirmed, set the registry
   entry to `CONFIRMED` with chain 42161, block, source and PST time. Until then
   the scout does not use Uniswap v4 on Arbitrum.
2. **marginfi / Project 0 and Save (Solana) venue programs**: neither vendor doc
   read gives a mainnet program address. Fix step: Chenzo supplies the program
   addresses; confirm each with official docs/GitHub and a Solana `getAccountInfo`
   read showing `executable: true`, then set the registry venue to `CONFIRMED`.
3. **Balancer pools API** for chains 1, 8453 and 42161: `api.balancer.fi` did not
   answer from this workspace (curl HTTP 000 on 2026-12-25 22:51:56 PST). Fix
   step: run `npm run universe` from a host that can reach the API, confirm HTTP
   200 and a pool list, then set the API source to `CONFIRMED` with URL, read time
   and n. The universe script already falls back to the Vault balance method and
   labels the result as registry-unreachable, never as a confirmed API list.
4. **No live Base or Arbitrum scout run was executed here**: the code paths and
   read-only RPC targets are ready, but a live run is a chain action outside this
   offline inspection. The first allowed run is `npm run scout:base` or
   `npm run scout:arbitrum` (read-only, no key); no key, money or signature is
   needed for that run. Live `eth_chainId` assertions and per-chain watchlists
   fail closed if an RPC answers with another chain.
