# Failed attempt audit: cbBTC/WETH 1% zero active liquidity (m311, 2026-12-23)

[← docs map](../INDEX.md)

Chenzo's rule: a failed attempt is any attempt that does not make money, and
every failed attempt gets an audit and a codebase change so it cannot happen
again. The fresh $100 cbBTC/WETH 1% round-trip read on Ethereum mainnet made no
money. This is the audit and the codebase change. **No transaction was sent, no
owner parameter changed, no deploy was run, and the pool entry was not deleted.**

## 1. What was attempted

A read-only $100 round-trip on the Ethereum mainnet cbBTC/WETH 1% Uniswap V3
pool: cbBTC -> WETH on the 1% pool and WETH -> cbBTC back, sized to fund the
round trip, with the Aave V3 flash-loan premium and the shared gas + $0.01
floor. No wallet, no key, no sign, no send.

- Pair: `ethereum:cbBTC/WETH 0.05%-1%`, venueB `eth-uniswap-v3-cbbtc-weth-10000`
- Pool: `0xce1790BB9f2327525d5e99B2C2b92EB5a486c6f8` (chain id 1, fee tier 10000 = 1%)
- Size: $100 = `211,947` raw cbBTC = `0.00211947` cbBTC = `$99.99998379793344`
  (Aave oracle cbBTC `$47,181.59907804`; WETH `$1,516.11946971`; flash premium `5` bps)
- Evidence: `data/ethereum-venue-fees-2026-12-21.json` (`round_trip_recheck`,
  `liquidity_recheck`, `pools`, `blocked_pools`) and `docs/audit/floor-and-fee-fixes-2026-12-21.md`.

## 2. The read: block, host, and PT read time

| Read | Host | Block | Block hash | Block time (PT) | Read time (PT) | liquidity() | fee() |
| --- | --- | --- | --- | --- | --- | --- | --- |
| 1 | `mainnet.gateway.tenderly.co` | 26692909 | `0x1062cb5720c32fc61d207b55cac9ef28c2bd04edafcd0e94ddf57be346691f13` | 2026-12-23 03:51:35 PST | 2026-12-23 03:51:46 PST | `0` | `10000` |
| 2 | `eth-mainnet.public.blastapi.io` | 26692913 | `0xc6a228c5f757e9b1e664014a6c8df191df91c63f4459772a4512c0cdacffd0cc` | 2026-12-23 03:52:23 PST | 2026-12-23 03:52:28 PST | `0` | `10000` |

At both blocks the pool's `slot0` sqrtPriceX96 was `138013138542954309105306`
(tick `-265224`) and the balances were dust: `1` raw cbBTC unit and `2` wei
WETH. A retry on `rpc.flashbots.net` returned HTTP 403 `rpc method is not
whitelisted` for `eth_call`, so the second host used was `eth-mainnet.public.blastapi.io`.

## 3. Why it lost

- The pool has **zero active liquidity** (`liquidity()` = 0) at both blocks on
  two different hosts.
- `quoteExactInputSingle` cbBTC -> WETH on the 1% pool (QuoterV2
  `0x61fFE014bA17989E743c5F6cB21bF9697530B21e`) reverted with
  `Unexpected error` on both hosts. No leg 2 and no gas estimate exist.
- Net is **FAILED** (no executable quote), not above zero, and the gap to zero
  is undefined. Best-case fee-only upper bound with zero price impact and zero
  gas: two 1% pool fees `$0.9999998379793344` + `$0.9899998395995411` plus the
  5 bps flash fee `$0.04999999189896672` gives net before gas
  `-$2.039999669477846`, so the loss is at least `$2.04` plus unmeasured gas.

## 4. Every place the codebase allowed or planned the path (inventory)

| Place | What it did | Now |
| --- | --- | --- |
| `src/flash.ts` `SINGLE_HOP` | `cbBTC → WETH, 1%` (fee 10000) in `SWAP_PATHS` and `activeSwapPathLabels`; the Base bytes are the label source for the mainnet twin | Entry kept; `swapPathFor` now refuses an allowlisted path whose hop pool has zero or unreadable `liquidity()` before send, naming pool and block |
| `src/eyes.ts` `ETHEREUM_EYES_PAIRS` | Pair `ethereum:cbBTC/WETH 0.05%-1%` with venueB pool `0xce1790BB…` quoted and ranked on every eyes scan | Entry kept and marked blocked; the shared quote engine refuses zero liquidity before quoting, so the pair is never ranked while empty |
| `src/arbitrage.ts` `createEvmQuoteFn` | Read `fee()` then quoted every venue, with no liquidity check before ranking | Reads `liquidity()` at the pinned block first and returns FAILED with pool and block named on zero or a failed read |
| `src/allow-paths.ts` `FEES` / `planPaths` | `'1%': 10000` and pool-existence check only for the mainnet twin | `planChainPaths` drops any path whose hop pool has zero or failed liquidity when a liquidity read is supplied |
| `src/chain-paths.ts` `readChainPaths` / `planChainPaths` | Built mainnet paths from reserves and pools; a pool with zero liquidity still built and appeared allowed | Reads live `liquidityOf` per hop pool; zero or failed read drops the path with the pool and block named |
| `src/keeper.ts` startup path build | Built the path list and loaded the allowlist from chain | Supplies the live `liquidityOf` reader, so a zero-liquidity path is dropped before the keeper starts |
| `scripts/allow-paths.ts` owner step | Built the list and would allow every built path | Supplies the live `liquidityOf` reader, so the owner step never allows an empty pool |
| `config/chains/ethereum.json` notes; `data/ethereum-venue-fees-2026-12-21.json` pool row | Recorded the venue and its zero liquidity, no blocked mark | Pool entry kept; marked `status: "blocked"` with reason and PT read time; `blocked_pools` row added |
| `spec/keeper.spec.json` `swapPaths` `allowed: true`; `docs/REFERENCE.md`, `docs/PROVIDER-AUDIT.md`, `docs/UNIVERSAL-DEPLOY-PLAN.md`, `docs/ALLOW-PATHS-MAINNET.md`, `docs/audit/CODEBASE-INVENTORY-2026-12-21.md`, `criticality.json` | Recorded the allowed path (on-chain allowance, not liquidity) | Kept as the historical record; the on-chain allowance was not changed; `docs/ALLOW-PATHS-MAINNET.md` now notes the blocked pool and the live guard |

## 5. What the codebase now does differently

New module `src/pool-liquidity.ts`:

- `readPoolLiquidity` reads `liquidity()` at the pinned block. A thrown or
  malformed read is FAILED, never zero and never permission.
- `zeroLiquidityRefusal` returns
  `zero active liquidity in pool <pool> (<label>): liquidity() returned 0 at block <block>; route refused before ranking or send`
  for a zero read and `undefined` for a positive read.
- `liquidityReadFailureRefusal` returns a FAILED read refusal naming the pool
  and block, with `a failed read is not zero`.
- `BLOCKED_POOLS` records the cbBTC/WETH 1% pool as blocked with the reason,
  blocks 26692909 and 26692913, hosts `mainnet.gateway.tenderly.co` and
  `eth-mainnet.public.blastapi.io`, and PT read times `2026-12-23 03:51:46 PST`
  and `2026-12-23 03:52:28 PST`. It is a record, not a static refusal: the guard
  is live, so when a fresh `liquidity()` read is above 0 the route works again
  without a code change.

The guard runs in three places, all before ranking or send:

1. **Before quoting and ranking** (`createEvmQuoteFn` in `src/arbitrage.ts`,
   used by `eyes:scan`, `gap-watch` and `arbitrage-scan`): reads `liquidity()`
   at the pinned block before `fee()` and the quoter. A zero-liquidity venue
   leg is a FAILED quote and `arbOpportunitySource` cannot pick it as `best`.
2. **Before planning** (`readChainPaths`/`planChainPaths` in
   `src/chain-paths.ts`, used by the keeper start and `npm run allow:paths`):
   reads `liquidityOf` for each hop pool and drops the path with the refusal
   line naming the pool and block.
3. **Before send** (`sendSwapPathFor` in `src/flash.ts`, used by `act`/execute
   and the keeper arming path): reads every hop pool's `liquidity()` at the
   current block and refuses the route with the pool and block named. A path the
   opportunity already carries (`opp.swapPath`) is read live too; it skips the
   allowlist resolve, never the guard. A failed block or liquidity read refuses
   too.

Regression tests: `tests/zero-liquidity-guard.test.ts` (8 tests) and
`tests/execute.test.ts` fail if a zero-liquidity pool is quoted, ranked, planned
or sent into again, and check the blocked mark with the PT read time and the
closed measurement claim. Red/green proofs: `docs/TEST-RED-PROOFS.md`.

## 6. What is needed from Chenzo

Nothing to keep the route blocked: the guard is live and the pool entry stays
marked blocked. The contract's on-chain `allowedPath` for cbBTC/WETH 1% was not
changed, so if Chenzo wants it off the contract that is an owner
`setPathAllowed` decision; no owner call was made here. If liquidity returns,
the route works on the next fresh read with no code change.
