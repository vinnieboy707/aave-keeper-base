# m191 m186 net correction, watch refresh and m181 settlement (2026-12-19)

[← docs map](../INDEX.md)

Verifier: Freebuff (verify agent, m191). Read-only chain work, plus tracked
documentation and the tracked watch output file. No secret, token or key was
read or printed. No transaction was sent and no database row was written. No
money path was changed.

All California times are America/Los_Angeles (PST, UTC-8 on this date). Every
number names its source and read time.

## 1. m186 net correction (docs/profit/nearest-accounts-net-2026-12-19.md)

The m188 check ([m188-nearest-net-verify-2026-12-19.md](m188-nearest-net-verify-2026-12-19.md))
found that the m186 document halved the round-trip swap loss cut to two
decimals (2.09 / 2 = 1.0450 bps and 2.14 / 2 = 1.0700 bps) instead of using
the full-precision loss from its own quote amounts (2.092095 and 2.149093
bps). The document is corrected in this task, at commit `abbefa3`'s successor
in the same series:

| Account | Field | Before (8367585) | After (m191) |
| --- | --- | ---: | ---: |
| `0x19647b0e6f6e3776378dac18047148d324472e02` | Round-trip loss (bps) | 2.09 | 2.092095 |
| `0x19647b0e6f6e3776378dac18047148d324472e02` | One-way swap fee (bps) | 1.0450 | 1.0460475 |
| `0x19647b0e6f6e3776378dac18047148d324472e02` | Forward versus mid (bps) | 1.04 | 1.046105 |
| `0x19647b0e6f6e3776378dac18047148d324472e02` | Swap fee (USD) | $93.20 | $93.30 |
| `0x19647b0e6f6e3776378dac18047148d324472e02` | Net after all fees (USD) | $39,829.23 | **$39,829.14** |
| `0x19647b0e6f6e3776378dac18047148d324472e02` | Above floor (USD) | $39,829.14 | **$39,829.04** |
| `0x08fc17a6a79c74cc6b59868fc503f4f228454e8f` | Round-trip loss (bps) | 2.14 | 2.149093 |
| `0x08fc17a6a79c74cc6b59868fc503f4f228454e8f` | One-way swap fee (bps) | 1.0700 | 1.0745465 |
| `0x08fc17a6a79c74cc6b59868fc503f4f228454e8f` | Forward versus mid (bps) | 1.07 | 1.074609 |
| `0x08fc17a6a79c74cc6b59868fc503f4f228454e8f` | Swap fee (USD) | $154.43 | $155.09 |
| `0x08fc17a6a79c74cc6b59868fc503f4f228454e8f` | Net after all fees (USD) | $64,449.64 | **$64,448.98** |
| `0x08fc17a6a79c74cc6b59868fc503f4f228454e8f` | Above floor (USD) | $64,449.55 | **$64,448.89** |

The block 26,666,546, host, n and read times in the document are unchanged.
The floor ratio sentence is updated to 424,048.9 times and 686,169.1 times
(39829.138589 / 0.093925808 and 64448.983889 / 0.093925808). A dated
correction note in the document names this m191 fix and the m188 proof. The
send-candidate conclusion is unchanged: both accounts clear the $0.093926
floor by more than $64,000.

## 2. Tracked watch output refresh (jobs/watch-mainnet/last.json)

The watch drift test in `tests/watch-mainnet-output.test.ts:215-223` failed on
main because the tracked watch output was at block 26,666,342 while the newest
report in `docs/` quoted block 26,666,546 (m186).

- Command: `npm run watch:mainnet` (script `scripts/liquidation-watch.mjs`,
  read-only, no key).
- Read time: 2026-12-19 12:17:38 PST (2026-12-19T20:17:38.293Z in the file),
  run at 12:17:35 to 12:17:38 PST.
- Block: 26,666,752.
- Counts written: checked 95, read 95, failed 0, withDebt 89, zeroDebt 6,
  hot 23, belowOne 0. Exit code 0.
- Hosts in the file: `https://ethereum-rpc.publicnode.com` and
  `https://mainnet.gateway.tenderly.co`.
- Result: 26,666,752 is above the newest report block 26,666,546, so the drift
  test compares like with like. The run printed 23 hot accounts and 0 failed
  reads.
- The first full `npm test` after the refresh failed one test,
  `tests/doc-constants.test.ts` status page drift, because `docs/STATUS.md`
  still said block 26,666,695. `npm run status:page` was run at 12:32:20 PST
  and rewrote `docs/STATUS.md` to block 26,666,752, read 12:17:38 PST. The
  focused status and watch tests then passed (30 tests, 30 pass, 0 fail).

## 3. m181 unproven claims settlement

The m181 audit ([m181-guard-commit-claims-2026-12-19.md](m181-guard-commit-claims-2026-12-19.md))
left 19 claims UNPROVEN. The concurrent m187 settlement
([m187-unproven-claims-2026-12-19.md](m187-unproven-claims-2026-12-19.md))
landed on main before this rebase: it records 16 claims settled by the
repository and 3 left for Chenzo (M176-12, M177-13, M177-15). This section is
an independent m191 check of the chain-read claims on a different host pair
(blastapi primary, drpc second) plus red-proof reruns, and it does not
contradict m187. Where m187 settled a wording, document or full-suite claim,
the m187 record is the primary proof.

Read setup for the fresh chain reads (source `/tmp/m191-read.mjs` and
`/tmp/m191-result.json`, SHA-256
`d5fbc673a67e374c59a78b9ca6e748894784b89a55cb9ce22060cd4f97404f8e` and
`8c94164e2818eaa7d028a0ea2d0511e2bd65ffdefed8f875a4ef19bcc998613b`, read
2026-12-19 12:27:21 PST):

- Primary host `https://eth-mainnet.public.blastapi.io`, read 2026-12-19
  12:23:13.824 to 12:23:30.643 PST (20:23:13.824 to 20:23:30.643 UTC), 207
  `eth_call` reads, 0 failed.
- Second host `https://eth.drpc.org`, read 2026-12-19 12:23:30.643 to
  12:24:32.328 PST (20:23:30.643 to 20:24:32.328 UTC), 207 `eth_call` reads,
  7 failed on the first sweep with `15 You reached Public endpoint rate
  limit`; the 7 accounts were re-read at 12:25:18 to 12:25:21 PST
  (`/tmp/m191-followup.json`, SHA-256
  `d64c9c8b26ce89ec6493c2908fded67ccdbafd1d2d838d234bf3484d26e24d80`) and all
  7 succeeded. All of the 7 are non-hot (health 1.0554 to 1.0608). No failed
  read is reported as zero.
- Blocks: 26,665,576 (hash
  `0x4627cde63f6430e8d67c301c3818a276b384af71b6146d327fa21b890a025a4a`,
  timestamp 2026-12-19 08:22:11 PST); 26,665,951 (hash
  `0x7e293447c04a60117db5b87c2f5a42659e81beefcb69814fd305e99734edf7f1`,
  timestamp 2026-12-19 09:37:23 PST); and 26,665,624 for the m176 rerun below.
- Contracts: FlashLiquidator `0xeD36Fb8eb38804bf3E9685aeEc9190E36BDeC0Fa`,
  Aave Pool `0x87870Bca3F3fD6335C3F4ce8392D69350B4fA4E2`, oracle
  `0x54586bE62E3c3580375aE3723C145253060Ca0C2`, data provider
  `0x0a16f2FCC0D44FaE41cc54e079281D84A363bECD`.

### 3.1 Settled or proven now

| ID | Disposition | Fresh proof (read 2026-12-19 12:23 to 12:26 PST) |
| --- | --- | --- |
| M172-9 | PROVEN (pinned fields; spot gas limit noted) | Block 26,665,576: 7,678 code bytes; owner `0xbdf5cC5F73e81E5BE2d495f04BAc1A864372407a`; operator `0x7e0E77002DDb8482707086F9e3d97c8F9cd1350f`; paused false; minProfitBps 10; oracle WETH 156071305644 ($1,560.71305644); base fee 138,996,689 wei (0.138996689 gwei, equals the m172 base-fee row). The m172 spot gas 0.139000243 gwei equals this base fee plus a 3,554 wei tip; `eth_gasPrice` cannot be pinned to a past block (current tip read 2,020 wei). Both hosts identical. |
| M176-4 | PROVEN (fresh rerun) | Reran `/tmp/m176-final.mjs` (SHA-256 `edafc04f2376a2ded953c7790c5e81191a02df2a434c357ce7a59d7d883b31da`) at block 26,665,624, hash `0xfe71f2c56bd8303990ee710a362df860e62330eec66733781af0ed6975baa7af`, timestamp 08:31:47 PST. drpc read 12:24:40.480 to 12:24:41.020 PST, 21 calls, 0 failed; blastapi read 12:24:41.020 to 12:24:41.473 PST, 21 calls, 0 failed. Output `/tmp/m176-result.json`, SHA-256 `a0c4156f1e2e4b2e1aef398cb3cf93ff15089eb13e9fe15fe22785a87ea73a7c`. |
| M176-5 | PROVEN | Same rerun, equal raw on drpc and blastapi: pool token0 wstETH, token1 WETH, fee 100, tickSpacing 1, sqrtPriceX96 `88626626049620307751301224352`, tick 2242, liquidity `111678024828620768289929612`; oracle WETH 156071305644, wstETH 195480652902; health words `1000684894931743809` and `1000693067204626983`; debt balances `1098340822366336852772` and `1777377397485679565814` wei; repay and seized raw values as printed in the m176 report. All 9 raw comparisons true. |
| M176-6 | PROVEN | Own pool-state simulation and Quoter V1 (`0xb27308f9F90D607463bb33eA1BeBb41C27CE5AB6`, selector `0xf7729d43`) returned identical raw forward and reverse outputs on both hosts, 8 of 8 raw comparisons true: `0x1964...` forward `576022625871311795228`, reverse `460282902976501604200`; `0x08fc...` forward `932134378996871841418`, reverse `744839309707196551974`. |
| M176-8 | SETTLED BY m187; confirmed here | The m187 settlement corrected the m176 report to the full-precision cells. The old cells $94.13924061641158 and $160.35615243047468 equal seized USD times 6-decimal bps 1.046047 and 1.101092 divided by 10,000; full-precision bps gives $94.1392782773 and $160.3561570886. Both round to $94.14 and $160.36, so the MATCH verdict stands. |
| M176-9 | SETTLED BY m187; confirmed here | The 0.00005 bps and $0.005 tolerance is the m176 report's own acceptance threshold, now labelled report-local in the corrected m176 report. No project document or test defines a tolerance. |
| M176-10 | SETTLED BY m187; confirmed here | Data provider `getReserveConfigurationData(wstETH)` at blocks 26,665,624 and 26,665,951 returns liquidation threshold 8200 bps and liquidation bonus 10600 bps (6.00% bonus, 106% of debt value). At 26,665,951 weETH is 10700 bps and cbETH 10750 bps. The scope statement is recorded in the m176 report under m187. |
| M177-9 | PROVEN | Block 26,665,951, equal on both hosts: 0.01% pool `0x202A6012894Ae5c288eA824cbc8A9bfb26A49b93` fee 100, WETH balance `1583556642169357554781` ($2,429,247.31), weETH `419869425574006564142` ($715,578.32), tick -1043, liquidity `519117980724812657131062`; 0.05% pool `0x7A415B19932c0105c82FDB6b720bb01B0CC2CAe3` fee 500, WETH `3752286378111300887020` ($5,756,176.53), weETH `987587441129299926371` ($1,683,133.19), tick -1042, liquidity `1151854451583096908412940`. Prices: WETH $1,534.0451, weETH $1,704.28776423, wstETH $1,921.40468417, cbETH $1,759.53119492. Contract: paused false, minProfitBps 10, owner and operator as above, swapTargetAllowed(router `0x68b3465833fb72A70ecDF485E0e4C7bD8665Fc45`) true. 9 allowedPath results: wstETH 100 true, 500 false, 3000 false; weETH 100 true, 500 false, 3000 false; cbETH 100 true, 500 true, 3000 false. |
| M177-10 | PROVEN (with drpc rate-limit note) | Primary blastapi at 26,665,951: 95 checked, 95 read, 0 failed, 89 with debt, 23 hot, 0 at or below 1.00. Nearest: `0x1964...` health 1.0006824356581, debt $1,684,908.50; `0x08fc...` health 1.0006906079109, debt $2,726,583.79. The two weETH target accounts: `0xe83f...` health 1.0007710715988, debt $3,408,632.24, weETH 2,106.92 units ($3,590,800.56); `0x47f6...` health 1.0007727568507, debt $1,727,122.28, weETH 1,067.56 units ($1,819,428.34). 19 hot accounts hold weETH; 16 are weETH-only (the other 3 hold wstETH: `0xaaf5...`, `0x2de2...`, `0xca68...`; two weETH-only accounts hold dust wstETH of 8.1e-8 and 1.9e-6 units). The drpc second sweep had 7 rate-limit failures, all non-hot, all re-read on retry with 0 failed. |
| M177-11 | PROVEN (tip is spot, not pinned) | Owner balance `182879385719561` wei = 0.000182879385719561 ETH and nonce 19 at block 26,665,951, equal on both hosts. Static call with the document's exact 330-character calldata from the owner returns `0x`; from the operator and from `0x0000000000000000000000000000000000000001` both revert `0x30cd7471` on both hosts. `eth_estimateGas` returns 47,090 (0xb7f2) on blastapi, drpc and cloudflare-eth (read 12:26:05 to 12:26:06 PST, `/tmp/m191-calldata-check.json`, SHA-256 `0153956d2aed5ab549d2607224c02fcb0caab5f7962a02b8172ae12a71234e15`). Base fee at the block is 215,984,652 wei; the document's max fee 259,185,136 wei equals floor(1.2 x 215,984,652) + 3,554 wei. The 3,554 wei tip was spot and cannot be re-read; the current tip read is 2,020 wei (a max fee of 259,183,602 wei). Note: a 12:25 PST probe with calldata missing its trailing zero padding returned 47,006 on three hosts; with the document's full calldata all three return 47,090. |
| M172-10 | PROVEN for behaviour (rerun) | In a clean `git archive 3ca2ef5` copy at `/tmp/m191-red` (node_modules linked), read 12:26:14 to 12:26:18 PST: baseline 1 pass exit 0; break 1 `src/profit-floor.ts` 0.01 to 0.02 exit 1, actual 0.01, expected 0.02, restored sha256 `a7fc9d75b5911a160ede0c31139727b50452fb3215346e40805eaf2a662bd049` matches the working tree; break 2 AGENTS.md eleven to ten exit 1, actual 10, expected 11; break 3 gap doc floor 0.136423 to 0.136424 exit 1, actual 0.136424, expected 0.136423; green again exit 0. The original 08:28:52 to 08:28:56 PST timestamps stay recorded only; the failure behaviour is now proved. |
| M178-10 | PROVEN for behaviour (rerun) | In a clean `git archive 14017fb` copy at `/tmp/m191-red178`, read 12:27:10 to 12:27:12 PST: `node scripts/index-check.mjs` exit 0 with 85 entries, 14 audit/profit docs; `tests/doc-constants.test.ts` 23 pass, 0 fail; appending a missing INDEX target gives exit 1 (`docs/INDEX.md:112: entry "audit/zz-m191-missing.md" points at a file that does not exist`); an unlisted `docs/audit/zz-m191-unlisted.md` gives exit 1 (`docs/audit/zz-m191-unlisted.md is not listed in docs/INDEX.md`); restored INDEX gives exit 0 again. The original 09:49:46 PST scratch run and its `fd51b0ed...` hash stay recorded only. |

The remaining claims that the m187 settlement records as repository-settled are
not repeated as open here. M172-7 is settled by m187's `AGENTS.md:274` wording
fix ("shared by every repo", matching the cited source); M172-12 and M178-9
are settled by the tracked full reruns in `docs/audit/evidence/`; M176-11 is
settled by the tracked evidence path in `docs/audit/evidence/m187-chain-reads.json`.

### 3.2 Needs Chenzo

| ID | Why the repository cannot settle it | Exact step for Chenzo |
| --- | --- | --- |
| M176-12 | "No secret, token or key was read or printed; no transaction was sent and no database row was written" is a process assertion. The commit diff adds only the report, handoff log and ledger change. | Check the m176 session log or accept the read-only commit diff and report statement as the only evidence. |
| M177-13 | The keeper signer address comes from the phone keystore or key material; this task does not read secrets. The live `operator()` is `0x7e0E77002DDb8482707086F9e3d97c8F9cd1350f` at blocks 26,665,576 and 26,665,951. | On the phone, with the live operator signer loaded, run `CHAIN_ID=1 npm run gate:100` and read the signer and readiness lines; the claim is settled when the signer line shows `0x7e0E77002DDb8482707086F9e3d97c8F9cd1350f`. |
| M177-15 | Same process assertion as M176-12 for the m177 commit; the diff is one documentation file. | Check the m177 session log or accept the read-only commit diff and report statement as the only evidence. |

Summary: all 19 claims are accounted for. The m187 settlement records 16
settled by the repository, and this m191 check independently confirms the
chain-read claims and both red-proof reruns. The 3 claims above are left for
Chenzo. No claim is silently dropped.

## 4. Checks run for m191

Checks and their California times are recorded in the final commit message
and handoff entry: `npm run check:index`, `npm run check:docs`,
`npm run check:strict`, the focused watch drift test, full `npm test`, and
`node .agents/handoff.mjs wrapup --agent freebuff`.

## Limits

- The chain reads repeat the pinned blocks 26,665,576, 26,665,624 and
  26,665,951; no new head block was used for the m181 settlement.
- `eth_gasPrice`, the 3,554 wei tip from the m172 and m177 reads, and the
  m176/m177 historical run totals cannot be pinned to a past block or time.
- The 7 drpc rate-limit failures were retried once and succeeded; the proof
  does not hide the first failures or treat them as zero.
- Only the 19 UNPROVEN rows of m181 were revisited. The 32 PROVEN rows were
  not re-audited.
