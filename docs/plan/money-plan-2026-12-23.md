# Money plan and audit review (2026-12-23, m333)

[← docs map](../INDEX.md)

Read-only plan and audit review for `vinnieboy707/aave-keeper-base` on branch
`freebuff/e28858df085837b27b42784e`. Rebase first: local branch is rebased
onto `57087ba` (m331), after `cc32a96` (m336) and `a63d50b` (the canon
commit). This plan changes no
money path, no key, no contract and no deploy gate. All times are
`America/Los_Angeles` (PST, UTC-8 on this date) unless marked UTC.

Code read as it stands: `1c2aeac` (remove profit floor above zero, keep frozen
collateral out), `c958a2a` (m324 remove replay floor above zero), `5d12d23`
and `c38900f` (m328/m329 doc sweep), `ebe70f0` (m325 file-by-file and route
audit), `1a28c20` (m322 history scan), `a63d50b` (m332 canon), `cc32a96`
(m336 process order audit and readiness failure-row fix), `57087ba`
(m331 read-only Chainlink oracle indicator). The off-chain
profit floor is now the zero line; the on-chain `minProfitBps` is 10 bps at
the live read below.

## 1. Live state today

Fresh read-only chain reads were made for this plan. No key was read or
printed, no transaction was signed or sent, and no row was written.

| Item | Live value | Source | PT read time |
| --- | --- | --- | --- |
| Ethereum chain 1 | `eth_chainId` 1; block 26,696,685; hash `0xffe2983235221a40b26babb682e485a904dae6cf2c05a9b336031e9b1371a930`; block time 2026-12-24T00:34:11Z | `https://ethereum-rpc.publicnode.com` | 2026-12-23 16:34:22–16:34:24 PST |
| Operator | `0x7e0E77002DDb8482707086F9e3d97c8F9cd1350f`; balance `6881669985099840` wei = `0.00688166998509984` ETH; nonce 2 | `https://ethereum-rpc.publicnode.com` | 2026-12-23 16:34:22–16:34:24 PST |
| Owner | `0xbdf5cC5F73e81E5BE2d495f04BAc1A864372407a`; balance `182879385719561` wei = `0.000182879385719561` ETH | `https://ethereum-rpc.publicnode.com` | 2026-12-23 16:34:22–16:34:24 PST |
| Live contract | `0xeD36Fb8eb38804bf3E9685aeEc9190E36BDeC0Fa`; code 7,678 bytes; owner() and operator() match the config; `paused()` false; `minProfitBps()` 10 | `https://ethereum-rpc.publicnode.com` | 2026-12-23 16:34:22–16:34:24 PST |
| Prices and gas | Aave oracle WETH `$1,524.82158048`; USDC `$0.99976898`; spot gas price `76,688,290` wei = `0.07668829` gwei | `https://ethereum-rpc.publicnode.com` | 2026-12-23 16:34:22–16:34:24 PST |
| Base chain 8453 | block 74,410,448; code 7,678 bytes at old v4 contract `0xb157626af1AFC4438222895540Fad665D97C807d` | `https://base.drpc.org` | 2026-12-23 16:34:25 PST |
| Arbitrum chain 42161 | block 536,131,736; code 13,436 bytes at old 4-argument executor `0x31837899Aa8e17a5EF802A17e86149216545D076` | `https://arb1.arbitrum.io/rpc` | 2026-12-23 16:34:25 PST |
| Solana mainnet-beta | `getHealth` = `ok`; read-only scan only, no execution path | `https://api.mainnet.solana.com` | 2026-12-23 16:34:25 PST |
| Readiness | `FAIL 35/40`; five signer rows fail in a keyless workspace; 0 executions, 0 trades, 0 fills, 0 fee rows | `docs/audit/open-queue-2026-12-23.md` | 2026-12-23 03:17:56 PST |
| Keeper liveness | 0 heartbeat rows match keeper; no keeper status UP | `docs/audit/open-queue-chenzo-lines-2026-12-23.md` | 2026-12-23 06:13:27 PST |
| Liquidatable accounts | 71 accounts below health 1.00; total debt `$32.4697`; largest `$14.1219`; nominal 5% bonus `$0.706095`; 4,345 above 1.00 | `docs/aave/RELIQUIDATION-TARGETS-2026-12-22.md` | 2026-12-22 05:26:29 PST |
| Focus list | 25 verified partly-liquidated accounts; rank 1 debt `$62,926,600.97`; health `1.075197`; 282 h linear to 1.00; expected 5% bonus `$1,573,165.02`; net after `$51.63` gas `$1,573,113.39` before protocol fee, swap cost and slippage | `docs/aave/RELIQUIDATION-FOCUS-2026-12-22.md` | 2026-12-22 06:14:39 PST |
| Full borrower scan | 955,442 Borrow logs; 91,750 unique borrowers; 209 of 209 chunks; 0 failed chunks; 100.0000% coverage | `docs/audit/aave-history-scan-2026-12-23.md` | 2026-12-23 13:01:33–13:17:38 PST |
| Docs canon | 87 URLs; 74 OK; 13 FAILED; read 2026-12-23 15:35:56–15:36:28 PST; rendered 15:42:47 PST | `docs/canon/00-index.md` | 2026-12-23 15:42:47 PST |

### Dollar figures derived from the live read

Every figure below is computed from the live fields above at the WETH price
`$1,524.82158048` and gas price `0.07668829` gwei, read 2026-12-23
16:34:22–16:34:24 PST from `https://ethereum-rpc.publicnode.com`.

| Cost | Arithmetic | USD |
| --- | --- | ---: |
| Operator balance | `0.00688166998509984` ETH × `$1,524.82158048` | `$10.49` |
| Owner balance | `0.000182879385719561` ETH × `$1,524.82158048` | `$0.28` |
| Floor (`MIN_SIGNER_ETH`) | `0.005` ETH (`docs/READINESS.md`) × `$1,524.82158048` | `$7.62` |
| Above the floor | `$10.49 − $7.62` | `$2.87` |
| Worst-case one send | `2,500,000` gas × `50` gwei = `0.125` ETH × `$1,524.82158048` | `$190.60` |
| Gap to worst-case send | `0.11811833001490016` ETH × `$1,524.82158048` | `$180.11` |
| Our measured repay gas at spot | `1,169,527` gas × `0.07668829` gwei × `$1,524.82158048` | `$0.14` |
| Same gas at 30 gwei | `1,169,527` gas × `30` gwei = `0.03508581` ETH × `$1,524.82158048` | `$53.50` |
| Competitor median unique-tx gas at spot | `622,971` gas × `0.07668829` gwei × `$1,524.82158048` | `$0.07` |
| Policy worst case at spot | `2,500,000` gas × `0.07668829` gwei × `$1,524.82158048` | `$0.29` |
| Policy worst case at 15 gwei tip | `2,500,000` gas × `15` gwei = `0.0375` ETH × `$1,524.82158048` | `$57.18` |
| Owner call at spot | `47,090` gas × `0.07668829` gwei × `$1,524.82158048` | `$0.01` |
| Redeploy at spot | `1,176,570` gas × `0.07668829` gwei × `$1,524.82158048` | `$0.14` |

Sources for the non-live inputs: `622,971` gas is the median of 14 unique
winning transactions in `data/bundle-gas-mainnet-2026-12-21.json`, read
2026-12-21 11:24:47 PST (20 events median is `1,198,285` gas); `1,169,527`
gas is the simulated mainnet repay in `docs/profit/mainnet-gap-2026-12-19.md`
at block 26,654,592, read 2026-12-17 19:37:14 PST; `47,090` gas is the owner
`eth_estimateGas` in `docs/profit/weeth-005-pool-case-2026-12-19.md`, read
2026-12-19 09:37:31–09:38:46 PST; `1,176,570` gas is the mainnet deploy
gas bound in the `AGENTS.md` floor register, priced at the live gas price and
ETH price read 2026-12-23 16:34:22–16:34:24 PST.

## 2. Audit review: every open finding, status and owner

### 2.1 `docs/AUDIT-RESOLUTION.md` open rows (17)

Read time for the status of these rows: `docs/audit/CONTRACT-CONNECTIONS-2026-12-23.md`,
read 2026-12-23 00:31:31 PST; live contract state read 2026-12-23
16:34:22–16:34:24 PST. Owner is listed as the decision maker.

| ID | Finding | Status | Owner | Source |
| --- | --- | --- | --- | --- |
| M-1 | Owner floor decision; audit premise 500 bps is stale, live floor 10 bps | Open | Chenzo | `docs/AUDIT-RESOLUTION.md`; `docs/audit/CONTRACT-CONNECTIONS-2026-12-23.md` |
| M-2 | Contract change: on-chain bound on size, pair, borrower or sanctions | Open | Chenzo | `docs/AUDIT-RESOLUTION.md`; `docs/audit/CONTRACT-CONNECTIONS-2026-12-23.md` |
| M-3 | Tied to M-1: floor at or above a bonus class kills that class | Open | Chenzo | `docs/AUDIT-RESOLUTION.md`; `docs/audit/CONTRACT-CONNECTIONS-2026-12-23.md` |
| L-3 | Backstop after first shortfall: alert-only or halt | Open | Chenzo | `docs/AUDIT-RESOLUTION.md`; `docs/audit/CONTRACT-CONNECTIONS-2026-12-23.md` |
| I-1 | Info: canonical vault fixed; owner owns the address check | Open (info) | Chenzo | `docs/AUDIT-RESOLUTION.md`; `docs/audit/CONTRACT-CONNECTIONS-2026-12-23.md` |
| I-2 | Info: keep `rescueToken` while paused or pause-gate it | Open (info) | Chenzo | `docs/AUDIT-RESOLUTION.md`; `docs/audit/CONTRACT-CONNECTIONS-2026-12-23.md` |
| I-3 | Info: owner can call `setMinProfitBps(0)`; use cold owner key | Open (info) | Chenzo | `docs/AUDIT-RESOLUTION.md`; `docs/audit/CONTRACT-CONNECTIONS-2026-12-23.md` |
| I-4 | Info: off-chain deadline in `src/prepared.ts` | Open (info), pinned by test | Code owner | `docs/AUDIT-RESOLUTION.md`; `tests/audit-open-faults.test.ts` |
| P-A | Forge suites run; record the run on the resolution page | Open | Chenzo | `docs/AUDIT-RESOLUTION.md`; `docs/audit/CONTRACT-CONNECTIONS-2026-12-23.md` |
| P-D | Per-day cap enforced in `src/caps.ts` only; add day view or accept | Open | Chenzo | `docs/AUDIT-RESOLUTION.md`; `docs/audit/CONTRACT-CONNECTIONS-2026-12-23.md` |
| F2 | `maxLoan[asset]` fixed in source, not deployed | Open | Chenzo | `docs/AUDIT-RESOLUTION.md`; `docs/audit/CONTRACT-CONNECTIONS-2026-12-23.md` |
| F3 | Repay size against liquidity fixed in source, not deployed | Open | Chenzo | `docs/AUDIT-RESOLUTION.md`; `docs/audit/CONTRACT-CONNECTIONS-2026-12-23.md` |
| F4 | Euler transfer-only guard; decide Comet, Equalizer, DssFlash or drop | Open | Chenzo | `docs/AUDIT-RESOLUTION.md`; `docs/audit/CONTRACT-CONNECTIONS-2026-12-23.md` |
| F5 | Oracle immutable and floor is a minimum; accepted risk | Open (accepted) | Chenzo | `docs/AUDIT-RESOLUTION.md`; `docs/audit/CONTRACT-CONNECTIONS-2026-12-23.md` |
| F6 | Floor rounds down by at most 1 wei; accepted | Open (accepted) | Chenzo | `docs/AUDIT-RESOLUTION.md`; `docs/audit/CONTRACT-CONNECTIONS-2026-12-23.md` |
| F7 | V2 fee from pair parameters fixed in source, not deployed | Open | Chenzo | `docs/AUDIT-RESOLUTION.md`; `docs/audit/CONTRACT-CONNECTIONS-2026-12-23.md` |
| V2-GAP | Deployed Base v2 bytecode does not match source; redeploy and verify | Open | Chenzo | `docs/AUDIT-RESOLUTION.md`; `docs/audit/CONTRACT-CONNECTIONS-2026-12-23.md` |

### 2.2 m326 findings with OPEN status (6)

Applied findings 1–10 are closed in the m326 report. Source and PT read
times: `docs/audit/m326-findings.md` and `docs/CITED.md`, sources read
2026-12-23 01:23–01:27 PST (C1) and 2026-12-20 03:24 PST (C16/C17).

| ID | Finding | Status | Owner | Source |
| --- | --- | --- | --- | --- |
| m326-O1 | Load operator key for `0x7e0E…350f` on the phone | Open | Chenzo (PHONE) | `docs/audit/m326-findings.md` |
| m326-O2 | Approve universal deploy on Base and Arbitrum | Open | Chenzo | `docs/audit/m326-findings.md` |
| m326-O3 | Confirm Arbitrum Morpho and V4 PoolManager candidates | Open | Chenzo | `docs/audit/m326-findings.md` |
| m326-O4 | Set `SOL_RPC` for the Solana read-only scan | Open | Chenzo | `docs/audit/m326-findings.md` |
| m326-O5 | Owner action for `minProfitBps` 1 on Ethereum mainnet | Open | Chenzo | `docs/audit/m326-findings.md` |
| m326-O6 | Decide steady profit target in dollars per week | Open | Chenzo | `docs/audit/m326-findings.md` |

### 2.3 `UNGUARDED-FAULTS-2026-12-22.md` open and unguarded rows

Read time: `docs/audit/UNGUARDED-FAULTS-2026-12-22.md`, 2026-12-22
05:26:51 PST, refreshed 06:02:53 PST. The second and fifth rows below are now
guarded in later commits, as recorded in `docs/audit/CONTRACT-CONNECTIONS-2026-12-23.md`
(read 2026-12-23 00:31:31 PST); the rest stay as stated.

| Row | Open finding | Status | Owner | Source |
| --- | --- | --- | --- | --- |
| U-1 | `docs/supabase-gap-2026-12-20.md` names a missing companion audit path | Open, not guarded; companion repo owns it | Code owner | `docs/audit/UNGUARDED-FAULTS-2026-12-22.md` |
| U-2 | Address rule held only a Base v4 code-hash record | Guarded now: mainnet record added and pinned | Code owner | `docs/audit/CONTRACT-CONNECTIONS-2026-12-23.md` |
| U-3 | m254 snapshot says 3 rules and 1 address record | Superseded snapshot; no edit to history | None | `docs/audit/UNGUARDED-FAULTS-2026-12-22.md` |
| U-4 | S11 source register read times unconfirmed | Open, historical; no second clock evidence | Chenzo (accept or re-read) | `docs/audit/UNGUARDED-FAULTS-2026-12-22.md` |
| U-5 | Constructor labels dropped trailing underscore | Guarded now: corrected to ABI names | Code owner | `docs/audit/CONTRACT-CONNECTIONS-2026-12-23.md` |

Closed in the same file and not open: m298 operator read-failure wording and
m295/m293 gate tests; both carry red and green proofs.

### 2.4 m325 reference and route audit

Read time: `docs/audit/m325-file-by-file-reference-route-audit-2026-12-23.md`,
live reads 2026-12-23 11:06:53 PST.

| Finding | Status | Owner | Source |
| --- | --- | --- | --- |
| 67 backticked repository-looking path mentions in historical audits and notes point at files not in this tree | Reported, left unchanged | Code owner (optional doc sweep) | `docs/audit/m325-file-by-file-reference-route-audit-2026-12-23.md` Appendix B |
| 7 missing audit-document mentions counted by the m325 check | Reported, not repeated in current docs | Code owner | `docs/audit/m325-file-by-file-reference-route-audit-2026-12-23.md` |
| Ethereum mainnet (1) | PASSED for reference, config, RPC and route wiring; read-only | None | `docs/audit/m325-file-by-file-reference-route-audit-2026-12-23.md` |
| Base (8453) | FAILED: old v4 contract only, no universal deploy, no Base send | Chenzo | `docs/audit/m325-file-by-file-reference-route-audit-2026-12-23.md` |
| Arbitrum One (42161) | FAILED: zero placeholder in keeper entry, old 4-argument executor, no universal deploy | Chenzo | `docs/audit/m325-file-by-file-reference-route-audit-2026-12-23.md` |
| Solana mainnet-beta | FAILED: read-only quote and scan only; no program or execution path | Chenzo | `docs/audit/m325-file-by-file-reference-route-audit-2026-12-23.md` |

### 2.5 Other open audit findings and queue rows

| Finding | Status | Owner | Source and PT read time |
| --- | --- | --- | --- |
| m311 cbBTC/WETH 1% pool has `liquidity()` 0 at blocks 26,692,909 and 26,692,913; net is FAILED, not zero | Open, path marked blocked; zero-liquidity guard added | Chenzo (remove path or keep blocked) | `docs/audit/m311-cbbtc-weth-1pct-zero-liquidity-2026-12-23.md`, 2026-12-23 03:51:46 and 03:52:28 PST |
| Contract verify C1: Arbitrum `RouteExecutor` bytecode matches no committed source; verify commands not run | Open | Chenzo (redeploy and verify) | `docs/audit/contract-verify-plan-2026-12-20.md`, 2026-12-20 13:50:14 PST |
| Live mainnet contract is the old 7,678-byte source; fixed F2/F3/F4/F7 source is not deployed | Open | Chenzo | `docs/audit/mainnet-readiness-2026-12-21.md`, 2026-12-21 01:57 PST; live read 2026-12-23 16:34:22–16:34:24 PST |
| 26 open queue rows; 0 closed with proof in the latest read | Open (26) | Chenzo, receipt wait, or queue order | `docs/audit/open-queue-chenzo-lines-2026-12-23.md`, 2026-12-23 06:13:27–06:17:12 PST |
| Full Aave history scan | Complete: 209 chunks, 0 failed, 91,750 borrowers | None (data only) | `docs/audit/aave-history-scan-2026-12-23.md`, 2026-12-23 13:17:38 PST |
| No open finding in `docs/audit/CONTRACT-CONNECTIONS-2026-12-23.md` for guards; section 10 lists only owner decisions and the deploy action | Open owner decisions | Chenzo | `docs/audit/CONTRACT-CONNECTIONS-2026-12-23.md`, 2026-12-23 00:31:31 PST |

The 26 open queue rows, grouped by their one blocker
(`docs/audit/open-queue-chenzo-lines-2026-12-23.md`, read 2026-12-23
06:13:27–06:17:12 PST):

| Bucket | Rows | Status | Owner |
| --- | --- | --- | --- |
| Phone keeper line P1 | `q01-keeper-repoint`, `q01e-1`, `q01e-2`, `q02-keeper-live`, `q02a-1`, `q02a-2`, `q02b-1`, `q17-keeper-watchdog`, `q31` | Open; needs key load, clean env lines, readiness 40/40 and live UP | Chenzo (PHONE) |
| Phone keys line P2 | `q24` | Open; needs three env names and the AAVE-07 wallet | Chenzo (PHONE) |
| Laptop wallet names | `q26` | Open; blocked, no AAVE-07 wallet address or amount | Chenzo (LAPTOP) |
| Laptop repo remote | `q27` | Open; blocked, property repo path or name not given | Chenzo (LAPTOP) |
| Laptop chat watcher | `scan-1` | Open; blocked, no credential or watcher here | Chenzo (LAPTOP) |
| Laptop fleet watcher | `idle-1`, `idle-2` | Open; blocked, no sender and stale state | Chenzo (LAPTOP) |
| Laptop Azure | `g-skill-azure-diagnostics-used-a`, `g-skill-azure-kubernetes-used-a` | Open; blocked, no Azure access, cluster or log bundle | Chenzo (LAPTOP) |
| Receipt wait | `q02b-2`, `q18-first-live-send`, `q22-debt-loop`, `m103-replay-first-live`, `t22` | Open; needs the first real liquidation receipt | Market and Chenzo (PHONE) |
| Queue order | `post-1`, `post-2`, `post-3`, `post-4` | Open; blocked until the queue is empty | Queue order |

### 2.6 Failed reads in the canon

No figure in this plan uses a FAILED page. The canon records plain-fetch
FAILED pages `A03`, `C07`, `C07B`, `U02`, `U04`, `O06`, `O07`, `X01`–`X06`
and rendered reads at 15:42:47 PST for the CoinDesk and CryptoCompare pages;
all are listed with reasons in `docs/canon/00-index.md` and
`docs/canon/not-fetched.md` (read 2026-12-23 15:42:47 PST). A failed read is
recorded as FAILED, never as zero.

### 2.7 m336 process order audit (6 open, 3 readiness failure branches fixed)

Source: `docs/audit/process-order-2026-12-23.md`, read 2026-12-23
17:09:07 PST; m336 final-tree checks read at 2026-12-23 17:04:41–17:09:07 PST.
Fixed in m336: three readiness failure branches that dropped or renamed rows
(artifact 3, policy 6, caps 4) now print all 40 row names; no contract, key,
money-path or deploy-gate file changed.

| Finding | Status | Owner | Source and PT read time |
| --- | --- | --- | --- |
| Queue target from 100/100 to 110 does not exist in the repo | Open | Chenzo | `docs/audit/process-order-2026-12-23.md`, 2026-12-23 17:09:07 PST |
| Arbitrum has one RPC host, no log fallback host, and no keeper contract | Open | Chenzo | `docs/audit/process-order-2026-12-23.md`, 2026-12-23 17:09:07 PST |
| Universal deploy sets `MIN_PROFIT_BPS = 1n` against 10 bps in `scripts/deploy.ts`, and that path has no deploy gate call | Open | Chenzo | `docs/audit/process-order-2026-12-23.md`, 2026-12-23 17:09:07 PST |
| `scripts/universal-owner-setup.mjs` passes the owner key to `cast` on the command line | Open | Chenzo | `docs/audit/process-order-2026-12-23.md`, 2026-12-23 17:09:07 PST |
| Base-only Aave pool constant in `src/loan-source.ts`; only Balancer is contract-supported today | Open, no live effect | Chenzo | `docs/audit/process-order-2026-12-23.md`, 2026-12-23 17:09:07 PST |
| Standalone `npm run deploy:contract` without `--confirm` expects an artifact from an earlier build | Open | Chenzo | `docs/audit/process-order-2026-12-23.md`, 2026-12-23 17:09:07 PST |

## 3. Blocker register

Every blocker on the shortest path or named in the money section is below.
A blocker with no source or no PT read time fails `npm run check:money-plan`.

| ID | Blocker | Exact state | Source | Read at (PT) | Owner | On shortest path |
| --- | --- | --- | --- | --- | --- | --- |
| B1 | signer key | Workspace has no signer key for the live operator `0x7e0E77002DDb8482707086F9e3d97c8F9cd1350f`; five signer rows fail in a keyless workspace. Phone must load the operator key as `PRIVATE_KEY` or `KEYSTORE_FILE` plus password and remove old signer lines in three env files. Never paste a key in chat. | `docs/audit/open-queue-2026-12-23.md`; `docs/READINESS-BLOCKERS.md` | 2026-12-23 03:17:56 PST | Chenzo (PHONE Line P1) | yes |
| B2 | gas money on the operator | Operator holds `0.00688166998509984` ETH = `$10.49`; above the `0.005` ETH floor (`$7.62`) by `$2.87`; below the `0.125` ETH worst-case one-send ceiling (`$190.60`) by `0.11811833001490016` ETH (`$180.11`). Finish target needs `0` wei from the owner. Top-up is optional and is Chenzo's money. | `https://ethereum-rpc.publicnode.com`; `docs/READINESS.md`; `docs/POLICY.md` | 2026-12-23 16:34:22–16:34:24 PST | Chenzo (optional top-up only) | yes |
| B3 | roles | On chain `owner()` is `0xbdf5cC5F73e81E5BE2d495f04BAc1A864372407a`, `operator()` is `0x7e0E77002DDb8482707086F9e3d97c8F9cd1350f`, owner is separated from the keeper, and `paused()` is false. The signer must be that operator; role rows pass once B1 is fixed. | `https://ethereum-rpc.publicnode.com`; `docs/audit/open-queue-2026-12-23.md` | 2026-12-23 16:34:22–16:34:24 PST | Chenzo (PHONE Line P1) | yes |
| B4 | readiness score out of 40 | Recorded `READINESS: FAIL 35/40`; failed rows in the keyless workspace are `signer key`, `keeper funded`, `signer is the contract operator`, `keeper authorised` and `owner separated from keeper`. `keeper live` refuses unless readiness is `PASS 40/40` with no skip and the operator is at or above the `0.005` ETH floor. | `docs/audit/open-queue-2026-12-23.md`; `docs/READINESS.md` | 2026-12-23 03:17:56 PST | Chenzo (PHONE Line P1) then keeper | yes |
| B5 | liquidatable account supply | 0 of 95 watched accounts at or below 1.00 at the 19 December read (read 2026-12-19 05:20:21 PST); 71 below 1.00 on 22 December but total debt `$32.4697` and nominal 5% bonus `$0.706095`, which is dust below gas; 4,345 above 1.00 (read 2026-12-22 05:26:29 PST). Rank 1 focus account has health `1.075197` and 282 h linear to 1.00 (read 2026-12-22 06:14:39 PST). | `docs/aave/RELIQUIDATION-TARGETS-2026-12-22.md`; `docs/aave/RELIQUIDATION-FOCUS-2026-12-22.md`; `docs/profit/mainnet-gap-2026-12-19.md` | 2026-12-19 05:20:21 PST; 2026-12-22 05:26:29 PST; 2026-12-22 06:14:39 PST | Market and wait | yes |
| B6 | competition and latency | 150 liquidations in the last 100,000 blocks with 36 unique winners, all 36 contracts; busy window 6,075 events and 168 of 742 blocks over 10 liquidations; 10 of 20 detailed events were won in the crossing block and the median gap above `$10` was 0 blocks. Our off-chain path must arrive in the crossing block or lose. | `docs/audit/history-scan-indicators-and-winning-contracts-2026-12-21.md`; `docs/COMPETITION-MAINNET.md` | 2026-12-21 02:16:07–02:26:14 PST | Market; code path read-only | yes |
| B7 | universal deploy on Base and Arbitrum | Base has the old v4 contract only (7,678 bytes); Arbitrum has the old 4-argument executor (13,436 bytes) and its bytecode matches no committed source; Arbitrum has one RPC host and no log fallback host; no universal deploy on either chain and no Base or Arbitrum send. | `https://base.drpc.org`; `https://arb1.arbitrum.io/rpc`; `docs/audit/CONTRACT-CONNECTIONS-2026-12-23.md`; `docs/audit/process-order-2026-12-23.md` | 2026-12-23 16:34:25 PST | Chenzo | no |
| B8 | owner floor `minProfitBps` 10 | Live `minProfitBps()` is 10; the owner target is 1 bps; the `setMinProfitBps(1)` owner call has not been sent. m207 opportunities clear 10 bps at `$4,091.86` or more, so this is not needed for the first win. | `https://ethereum-rpc.publicnode.com`; `docs/audit/CONTRACT-CONNECTIONS-2026-12-23.md`; `docs/profit/first-liquidation-net-2026-12-19.md` | 2026-12-23 16:34:22–16:34:24 PST; 2026-12-23 00:31:31 PST; 2026-12-19 16:56:10–17:00:04 PST | Chenzo | no |
| B9 | deeper weETH/WETH 0.05% pool allowlist | `WEETH_DEEPER_POOL` is off and the 0.05% path is not allowed on chain; the owner `setPathAllowed` call has not been sent. The extra net is measured in capability 2. | `docs/profit/weeth-pool-selector-2026-12-19.md` | 2026-12-19 10:22:11–10:23:22 PST | Chenzo | no |
| B10 | keeper not live | 0 heartbeat rows match keeper; keeper status is not UP; phone autostart is not installed. | `docs/audit/open-queue-chenzo-lines-2026-12-23.md` | 2026-12-23 06:13:27–06:17:12 PST | Chenzo (PHONE Line P1) | yes |
| B11 | webhook pair missing | `KEEPER_WEBHOOK_URL` and `KEEPER_WEBHOOK_TOKEN` are unset on the phone; this prints a WARN line and is not one of the 40 readiness checks. | `docs/audit/open-queue-chenzo-lines-2026-12-23.md`; `docs/READINESS.md` | 2026-12-23 06:17:12 PST | Chenzo | no |
| B12 | no first receipt | 0 executions, 0 trades, 0 fills, 0 fee rows; operator nonce 2; `state/debt-loop.json` absent. A first block of 0 rows proves nothing about the source tree. | `docs/audit/open-queue-chenzo-lines-2026-12-23.md`; `docs/CITED.md` | 2026-12-23 06:13:27–06:17:12 PST | Market and Chenzo | yes |
| B13 | Solana execution | `getHealth` is `ok` but there is no Aave market, no Solana program and no execution path; the repository has read-only quote and scan code only. | `docs/audit/m325-file-by-file-reference-route-audit-2026-12-23.md`; `https://api.mainnet.solana.com` | 2026-12-23 11:06:53 PST | Chenzo | no |
| B14 | Arbitrum lending market confirmation | Arbitrum Morpho and V4 PoolManager candidates are not confirmed by the owner; no live path exists. | `docs/CITED.md` | 2026-12-23 01:23–01:27 PST | Chenzo | no |
| B15 | deploy key and stage state | Deploy prerequisites not in the repo: funded deployer key as `DEPLOY_KEY` in `~/.config/aave-keeper/secrets.env` and a fresh `completed_stages` row in `state/deploy-gate-stage.json`; owner setup calls not sent. | `docs/audit/CONTRACT-CONNECTIONS-2026-12-23.md` | 2026-12-23 00:31:31 PST | Chenzo | no |
| B16 | universal deploy path safety | `scripts/universal-deploy.ts` sets `MIN_PROFIT_BPS = 1n` against 10 bps in `scripts/deploy.ts`, and that path has no deploy gate call; `scripts/universal-owner-setup.mjs` passes `OWNER_PRIVATE_KEY` to `cast` as `--private-key` on the command line; no owner send made. | `docs/audit/process-order-2026-12-23.md` | 2026-12-23 17:09:07 PST | Chenzo | no |

## 4. Shortest path from today to first real liquidation profit

The shortest path is four steps and spends `$0.00` of new cash. The operator
already holds `$10.49`, which covers the `$7.62` floor and about 77 median
sends at the live spot gas price (`$10.49 / $0.14` for our measured repay
gas). Every step before the first win costs `$0.00`. The only non-zero cash
choice is the optional top-up to the `0.125` ETH worst-case ceiling; it is
not needed for the finish target and is not on the shortest path.

| Step | Action and exact blocker | Cash from $0 | Cumulative | Payback | Needs Chenzo |
| --- | --- | ---: | ---: | --- | --- |
| 0. Today | State is read-only: nonce 2, 0 sends, 0 rows, readiness `FAIL 35/40`; operator has `$10.49`; gas at spot is `$0.14` for our measured 1,169,527-gas repay. | `$0.00` | `$0.00` | n/a | n/a |
| 1. Load the signer key on the phone | Run Line P1: load operator key, clean old signer lines in three env files, restart. Closes B1, B3; B4 turns to PASS only after the key is present. | `$0.00` | `$0.00` | n/a | Yes (PHONE Line P1) |
| 2. Prove readiness 40/40 and start live | `keeper status` shows `PASS 40/40` and live mode; `keeper live` starts with `DRY_RUN=false`; install phone autostart. Closes B4 and B10. Keeper refuses until B4 is 40/40 and B2 floor is met. | `$0.00` | `$0.00` | n/a | Yes (PHONE Line P1) |
| 3. Gas is already funded | Operator balance `$10.49` is above the `$0.005` ETH floor (`$7.62`) by `$2.87`. One median competitor-sized send costs `$0.07` at spot; our measured repay gas costs `$0.14`; policy worst case at spot is `$0.29`. No top-up needed. Optional top-up to `0.125` ETH ceiling costs `$180.11`; that is Chenzo's money and not required. | `$0.00` (optional `$180.11`) | `$0.00` (optional `$180.11`) | Any win above `$0.14` repays one measured send; the optional ceiling is repaid `21.47×` to `56.94×` by the m207 net range below. | Only for the optional top-up |
| 4. Wait for a health factor below 1.00 and send | Keeper watches chain 1 and submits when a target pays above gas. B5 says the current 71 accounts are dust (`$0.706095` nominal bonus) and the best focus account is 282 h linear away; B6 says the race is won in the crossing block. First win payout from m207, net after gas and above the floor: A `$6,667.01`, B `$10,852.79`, C `$9,128.69`; with 30 bps slippage: A `$4,091.86`, B `$6,685.59`, C at depth cap `$5,393.60`. | `$0.00` cash; gas comes from the existing `$10.49` (`$0.14` at spot for 1,169,527 gas; `$0.07` at 622,971 gas) | `$0.00` (optional `$180.11`) | First win net `$4,091.86` to `$10,852.79` repays the `$0.14` send 29,920× to 79,356×, or the `$190.60` ceiling 21.47× to 56.94×. Total cash from `$0` stays `$0.00` at spot. | Yes on the phone; market supplies the event |

Sources for step 0–4 figures: live read `https://ethereum-rpc.publicnode.com`
at 2026-12-23 16:34:22–16:34:24 PST; readiness and queue
`docs/audit/open-queue-2026-12-23.md` at 2026-12-23 03:17:56 PST; m207
`docs/profit/first-liquidation-net-2026-12-19.md` at 2026-12-19
16:56:10–17:00:04 PST (block 26,668,138, ETH `$1,563.02`); focus and targets
2026-12-22 05:26:29 and 06:14:39 PST; competition
`docs/audit/history-scan-indicators-and-winning-contracts-2026-12-21.md` at
2026-12-21 02:16:07–02:26:14 PST.

Payback arithmetic: `$4,091.8634968351075 / $0.136760201377` = 29,920×;
`$10,852.787853928012 / $0.136760201377` = 79,356×; against the `$190.60269756`
ceiling: `$4,091.8634968351075 / $190.60269756` = 21.47× and
`$10,852.787853928012 / $190.60269756` = 56.94×. The `$0.136760201377` is
`1,169,527` gas × `0.07668829` gwei × `$1,524.82158048`.

### What is not on the shortest path

- Owner floor call B8 (`setMinProfitBps(1)`): cost is at most the `$1.00`
  owner gas ceiling in `AGENTS.md`; one owner call at spot is `$0.01`; it is
  not needed because m207 clears 10 bps by `$4,091.86` or more (read
  2026-12-19 16:56:10–17:00:04 PST).
- Deeper pool allowlist B9: owner call cost `$0.014824` at block 26,666,174
  (read 2026-12-19 10:22:11–10:23:22 PST); not needed for the first win.
- Universal deploy on Base and Arbitrum B7/B15: `1,176,570` deploy gas at the
  live spot gas price = `$0.14` (gas units from the `AGENTS.md` floor register;
  gas price and ETH price read 2026-12-23 16:34:22–16:34:24 PST); one `0.005`
  ETH floor per chain = `$7.62` at the same read; not needed for the first
  chain-1 win.
- Webhook warning B11, Solana B13, and Arbitrum market confirmation B14: none
  blocks a chain-1 send.

## 5. Ranked capabilities the codebase could switch on

Ranked by expected net value per unit of new cash, highest first. Cost uses
the live spot gas price read 2026-12-23 16:34:22–16:34:24 PST unless stated.
A capability marked "do not switch on" is listed because the code could run
it; the measurement says no.

| Rank | Capability and switch | Cost | Expected payout | Proof needed | Needs Chenzo |
| ---: | --- | --- | --- | --- | --- |
| 1 | Live chain 1 Aave V3 keeper (`keeper live`; legacy FlashLiquidator, Balancer V2 flash path) | `$0.00` setup; one measured send `$0.14` at spot (`1,169,527` gas); worst-case send `$0.29` at spot or `$190.60` at 50 gwei | m207 net after gas and above floor at block 26,668,138 (read 2026-12-19 16:56:10–17:00:04 PST): A `$6,667.01`, B `$10,852.79`, C `$9,128.69`; with 30 bps slippage `$4,091.86`, `$6,685.59`, cap `$5,393.60`. Focus rank 1 gross expected bonus `$1,573,165.02`, net after `$51.63` gas `$1,573,113.39` before protocol fee, swap cost and slippage (read 2026-12-22 06:14:39 PST). | A real `Liquidated` receipt on chain 1 with tx hash, gas paid, net above zero line, `payoutVerified`, and a Supabase `executions` row plus `chain_trades` and `chain_fills` (currently 0 each, read 2026-12-23 06:13:27 PST). | Yes: signer key on phone, Line P1, readiness 40/40, keeper live (B1, B4, B10). |
| 2 | Deeper weETH/WETH 0.05% pool: set `WEETH_DEEPER_POOL` and owner `setPathAllowed` | Owner call `47,090` gas: `$0.014824` at block 26,666,174 max fee `0.204128493` gwei (read 2026-12-19 10:22:11–10:23:22 PST), or `$0.01` at live spot | Extra net on the large weETH account: `+$22,584.06` re-sized to the 0.05% pool, `+$556.42` at the same size; 4 small accounts lose `$39` to `$55` (read 2026-12-19 10:22:11–10:23:22 PST). | Owner tx receipt for `setPathAllowed(weETH -> WETH 0.05%, true)`; on-chain allowlist read back; an actual liquidation receipt showing the deeper pool route and extra net. | Yes: cold owner key and owner tx (B9). |
| 3 | Reliquidation focus and crossing watch: top 25 partly-liquidated accounts plus history borrower set (91,750 addresses) | `$0.00` new cash; data is committed; RPC free tiers (see canon 07/08 below) | Focus rank 25 rows are worth gas; rank 1 gross expected 5% bonus `$1,573,165.02`, net after `$51.63` gas `$1,573,113.39` before fee, swap and slippage, 282 h linear to 1.00 (read 2026-12-22 06:14:39 PST). The 71 accounts below 1.00 today pay only `$0.706095` nominal total bonus, below gas (read 2026-12-22 05:26:29 PST). | Two agreeing fresh reads that show a target below 1.00, a first-on-event watch log, and a real receipt from the keeper. | No for the data; yes for the phone keeper to act (Line P1). |
| 4 | Owner floor reduction: `setMinProfitBps(1)` | At most the `$1.00` owner gas ceiling in `AGENTS.md`; `$0.01` at live spot | Unlocks targets whose net is 1–10 bps of debt; zero incremental at m207 where all rows clear 10 bps by `$4,091.86` or more (read 2026-12-19 16:56:10–17:00:04 PST). | Owner tx receipt and `minProfitBps()` read back equal to 1; not needed for the first win. | Yes: cold owner key (B8). |
| 5 | Universal 18-lender executor deploy on Base and Arbitrum (and fixed-source redeploy on mainnet) | `1,176,570` deploy gas at live spot = `$0.14` (`AGENTS.md` floor register gas units; gas price and ETH price read 2026-12-23 16:34:22–16:34:24 PST); `0.005` ETH floor per chain = `$7.62` at the same read; each owner setup call capped at `$1.00` in `AGENTS.md` (`$0.01`–`$0.14` at spot) | Base: `4,413` liquidations in `29.6` days; `3,429` under `$2,500` paid `$106,333` bonus (`$3,592.33`/day gross, computed); computed net at `$2,500` debt `$103.73`, at median `$620` debt `$25.71`; competitor median winner gas `$75.51` (`docs/research/chain-integrations-2026-12-23.md`, read 2026-12-23 01:23–01:27 PST). Arbitrum discovery: 0 qualifying in 10,000 blocks (Base and Arbitrum screen, read 2026-12-20 13:33:14–13:33:26 PST). | Deploy tx and verified source on each explorer; owner setup receipts; one real `Liquidated` receipt per chain; Base and Arbitrum chain status change from FAILED to PASSED. | Yes: approve deploy, `DEPLOY_KEY`, stage row, cold owner setup calls (B7, B14, B15, B16). |
| 6 | Zero-fee lender routing in the universal executor (Balancer V2, Morpho, Spark, Sky, Euler, ERC-3156) | `$0.00` extra once the universal contract is deployed; no owner call for the live legacy Balancer V2 path because it is already 0 bps | On a `$1,245,031.81643708` repay, avoiding the Aave V3 5 bps flash premium saves at most `$622.52` (`$1,245,031.81643708 × 0.0005`; read 2026-12-19 16:56:10–17:00:04 PST). Live mainnet already uses Balancer V2 0 bps, so the incremental mainnet saving is `$0`. | Fork repayment proof per lender with `transfer`-only vs allowance path, exact premium read from `flashFee`/`FLASHLOAN_PREMIUM_TOTAL`, and a receipt naming the lender. | Yes only after deploy; the Balancer V2 live path needs no owner call. |
| 7 | Priority tip and bid up to the 15 gwei ceiling | At 15 gwei: `2,500,000` gas = `0.0375` ETH = `$57.18`; competitor median unique-tx gas `622,971` = `$14.25` (live gas and ETH prices read 2026-12-23 16:34:22–16:34:24 PST; gas units from `data/bundle-gas-mainnet-2026-12-21.json` read 2026-12-21 11:24:47 PST) | Needed to beat the race: Base competitor median winner gas is `$75.51` (`docs/research/chain-integrations-2026-12-23.md`, read 2026-12-23 01:23–01:27 PST); mainnet busy-window scan found 168 of 742 blocks with more than 10 liquidations (`docs/audit/history-scan-indicators-and-winning-contracts-2026-12-21.md`, read 2026-12-21 02:16:07–02:26:14 PST). | A winning receipt with a non-zero tip and net profit above the zero line; a log showing the bid stayed inside `maxGasPriceGwei` 50 and `maxGasUsd` 60. | Yes for any policy cap change; the current ceiling is already in state. |
| 8 | 1inch Classic Swap as alternate swap route (`ONEINCH_API`) | Free Dev plan: 100,000 calls/month, 60 rpm; x402: `$0.00018` per call, `$2` minimum deposit; infrastructure fee Dev 10 bps stable and 30 bps non-stable (canon 04, read 2026-12-23 15:35:57 PST) | Unmeasured against the current two-hop Uniswap V3 path; 30 bps non-stable infrastructure fee is already at the 30 bps slippage allowance, so do not switch on without a measured quote edge. | Same-block side-by-side quote against the current route; contract path allowlist change receipt if the route differs; a real receipt. | Yes: the current live contract only swaps through its allowed Uniswap path; a contract or owner allowlist change is needed. |
| 9 | Flash arbitrage scanner (`arbitrage.ts`, `eyes.ts`) | `$0` inventory; gas per attempt; no executable route today | Do not switch on: all 60 rows across 5 sizes and 2 chains are `DOES NOT CLEAR`; best at `$100` is Ethereum `-$0.86421467` and Arbitrum `-$0.51513318`; gross gap is already negative before costs (read 2026-12-22 06:08:02 PST, sweep generated 06:07 AM PST). | No proof can pay while the best quoted route is negative; a fresh sweep at a later block must first show a positive row. | No; code is read-only. |

### What counts as a capability that is not available

- Solana: no Aave market, no program, no execution path; read-only scan only
  (`docs/audit/m325-file-by-file-reference-route-audit-2026-12-23.md`, read
  2026-12-23 11:06:53 PST).
- Base old v4 contract and Arbitrum old 4-argument executor: history, not a
  live send path; do not publish or use old bytecode (same source; live reads
  2026-12-23 16:34:25 PST).
- cbBTC/WETH 1% pool: zero active liquidity, net FAILED; the code now refuses
  it before send (`docs/audit/m311-cbbtc-weth-1pct-zero-liquidity-2026-12-23.md`,
  read 2026-12-23 03:51:46 and 03:52:28 PST).
- Aave V3 flash premium is a live variable: canon value 5 bps (A08-1) and the
  22 December sweep read `FLASHLOAN_PREMIUM_TOTAL()` = 5 bps on Ethereum and
  Arbitrum (`docs/EYES-SIZE-SWEEP-2026-12-22.md`, read 2026-12-22 06:08:02
  PST). Always read it before a route.

## 6. Canon used for lenders, venues and services

All canon pages were fetched 2026-12-23 15:35:56–15:36:28 PST; rendered
pages were read 2026-12-23 15:42:47 PST. Every claim id below is in
`docs/canon/claims.md` and every URL is in `docs/canon/00-index.md`.

| Family or service | Canon file | What the canon states for this plan | Needs owner or key |
| --- | --- | --- | --- |
| Aave V3 | [01-aave-v3.md](../canon/01-aave-v3.md) | Flash fee 0.05% = 5 bps at deployment, read `FLASHLOAN_PREMIUM_TOTAL` for current value (A08-1); close factor 50%, full debt at health at or below 0.95 or side under 2,000 units (A05-1, A05-2); A03 FAILED (redirected to V4). | No for reads; owner for on-chain floor. |
| Chainlink | [02-chainlink.md](../canon/02-chainlink.md) | C07 and C07B FAILED (HTTP 429); no ETH/USD feed row from plain fetch. Prices in this plan use the on-chain Aave oracle, not Chainlink. | No. |
| Uniswap | [03-uniswap.md](../canon/03-uniswap.md) | V2 fixed 0.30%; V3 0.05%, 0.30% and 1%; V4 any fee 0%–100% in 0.0001% steps (U02B-1); V2 flash swap 0.30% (U05-2); V3 flash fee NOT STATED (U01-2); U02 and U04 FAILED. | Owner for path allowlist changes. |
| 1inch | [04-oneinch.md](../canon/04-oneinch.md) | Classic Swap on Ethereum, Base, Arbitrum (O01-1); Dev free 100,000 calls/month and 60 rpm (O08-1); x402 `$0.00018` per call, `$2` minimum (O08-3); Dev infrastructure fee 10 bps stable and 30 bps non-stable (O05-1). | Yes for key and route change. |
| Flash lenders | [05-flash-lenders.md](../canon/05-flash-lenders.md) | Balancer V2 0 fees (L01-1); Morpho fee NOT STATED, repo audit 0 bps (L03-2); Compound III has no `flashLoan` and is not a flash lender (L04-1); Euler fee NOT STATED and hook can set a fee (L05-2, L06-1); Spark fee governance-set, waived only with `FLASH_BORROWER_ROLE` on multi-asset and never on simple (L08-1); Equalizer no mainnet deployment and fee NOT STATED (L09-1); dYdX not lendable and fee NOT STATED (L11-1); Sky DssFlash charges a governance `toll`, no number in canon (L12-1); PancakeSwap tiers 0.01/0.05/0.25/1% on V3, 0.25% on V2 (L13-1, L14-1); DODO uses preview tx fee, no number (L15-1); Fluid fee no number (L16-1, L17-1); ERC-3156 fee optional (L18-1). | Yes for the universal deploy; no for the live Balancer V2 path. |
| Etherscan | [06-etherscan.md](../canon/06-etherscan.md) | Free 3 calls/s and 100,000 calls/day on selected chains; Base 8453 and several other chains are paid tier only (E04-1, E05-1). | No for Ethereum; paid plan for Base if needed. |
| dRPC | [07-drpc.md](../canon/07-drpc.md) | Free `$0`: 50M CU per 30 days, 25 RPS; Pay as You Go `$6` per 1M requests; Pro `$49`/month, 163M CU, 300 RPS (D02-1, D03-1). | No for free tier. |
| Alchemy | [08-alchemy.md](../canon/08-alchemy.md) | Free 30M CU/month, 300 CU/s, 5 apps; Pay as You Go `$0.525` per 1M CU (G04-1); `eth_getLogs` 60 CU and `eth_call` 26 CU in the EVM table (G03-1). | No for free tier. |
| OpenRouter | [09-openrouter.md](../canon/09-openrouter.md) | Free 50 requests/day; 1,000/day with at least 10 credits (R03-1); pricing Standard platform fee 5.5% (R04-1). Not a money route. | No. |
| CoinMarketCap | [10-coinmarketcap.md](../canon/10-coinmarketcap.md) | Basic Free 15,000 credits/month and 50 requests/minute (M03-1); paid plans `$29` to `$699`/month. Not used for a figure in this plan. | API key needed for any call. |
| CryptoCompare and CoinDesk | [11-cryptocompare.md](../canon/11-cryptocompare.md) | All six plain fetches FAILED (X01–X06); rendered pages read 2026-12-23 15:42:47 PST. No figure from these pages is used. | No. |
| Supabase | [12-supabase.md](../canon/12-supabase.md) | Free `$0`: 500 MB database, 5 GB egress, 2 active projects; Pro `$25`/month (S03-1, S03-2). The keeper writes executions and fee rows here. | Existing project; no new cash. |
| Policies and index | [policies.md](../canon/policies.md), [00-index.md](../canon/00-index.md), [not-fetched.md](../canon/not-fetched.md) | Every policy key and covered code value maps to a claim; 87 URLs, 74 OK and 13 FAILED. | No. |

## 7. What needs Chenzo

1. **Now, phone:** run Line P1 in
   `docs/audit/open-queue-chenzo-lines-2026-12-23.md` (read 2026-12-23
   06:13:27–06:17:12 PST): load the live operator key, clean old signer lines
   in the three env files, confirm readiness `PASS 40/40`, start `keeper live`,
   install phone autostart. This closes B1, B3, B4 and B10 with `$0.00` new
   cash.
2. **Optional, only if Chenzo wants the worst-case ceiling:** send up to
   `0.11811833001490016` ETH (`$180.11` at the live read) to the operator so it
   reaches `0.125` ETH (`$190.60`). The finish target needs `0` wei (B2).
3. **Decision, no send yet:** accept the wait for a health factor below 1.00
   (B5), or decide whether to approve the Base/Arbitrum universal deploy and
   the fixed-source mainnet redeploy (B7, B15). Measure any new chain before
   funding it; Arbitrum shows 0 qualifying accounts in the last screen (read
   2026-12-20 13:33:14 PST).
4. **Owner calls when Chenzo chooses them:** `setMinProfitBps(1)` (B8),
   deeper weETH/WETH 0.05% `setPathAllowed` (B9), any change to a gas or bid
   cap in `docs/POLICY.md`, and the owner setup calls after a universal
   deploy. Each call is owner-key work; never paste the key in chat.
5. **Values and scope:** confirm Arbitrum Morpho and V4 PoolManager candidates
   (B14), decide the Solana scope (B13), and choose the steady profit target
   per week (`docs/audit/m326-findings.md`, open item 6, read 2026-12-23
   01:23–01:27 PST).
6. **Queue rows outside the money path:** `q24` three env names, `q26` AAVE-07
   wallet funding, `q27` property repo, `scan-1`, `idle-1`, `idle-2`, and the
   two Azure skill rows need Chenzo's laptop lines or values
   (`docs/audit/open-queue-chenzo-lines-2026-12-23.md`, read 2026-12-23
   06:13:27–06:17:12 PST). They do not block the first chain-1 win.
7. **m336 open items:** define what the "queue from 100/100 to 110" target
   means; choose an Arbitrum RPC fallback and log host and candidate Morpho /
   V4 addresses; decide the universal deploy floor (1 vs 10 bps) and gate call;
   remove the owner key from the `cast` command line; decide the Base-only Aave
   pool constant; and accept or fix the standalone `deploy:contract` artifact
   build (`docs/audit/process-order-2026-12-23.md`, read 2026-12-23
   17:09:07 PST; B16 for the deploy path safety items).

## 8. Check and proof

`scripts/money-plan-check.mjs` reads this file, finds the `## 3. Blocker
register` table, and fails if any blocker row has no source, cites a local
source path that does not exist, has no PT read time or lacks an owner. It
also requires the four named blockers: signer key, gas money on the
operator, roles and readiness score out of 40. It supports `--root` for the
red and green proof in `tests/money-plan.test.ts`. The npm entry is
`npm run check:money-plan` and it is part of `npm run verify`.
