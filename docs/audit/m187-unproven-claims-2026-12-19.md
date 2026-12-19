# m187 settlement of the 19 unproven m181 claims (2026-12-19)

[← docs map](../INDEX.md)

The m181 audit
([m181-guard-commit-claims-2026-12-19.md](m181-guard-commit-claims-2026-12-19.md))
left 19 of its 51 guard-commit claims UNPROVEN. This report works through each
one. Where the repository can hold the proof, the proof is added now: archived
block reads with raw outputs, clean-checkout reruns of red and green tests, and
two document corrections. Where only Chenzo can settle the claim, the exact
step is named.

No secret, token or key was read or printed. No transaction was sent and no
database row was written. No code, test, contract or policy file was changed
by this task.

## Read context

All repository, document, chain and command reads in this report were made on
2026-12-19 between 11:45 and 12:20 PST (19:45 to 20:20 UTC). All California
times are America/Los_Angeles (PST, UTC-8 on this date).

| Read or rerun | Window (PST) | Window (UTC) | Evidence |
| --- | --- | --- | --- |
| Archive re-read at block 26,665,576 | 11:53:31 PST | 19:53:31Z | `docs/audit/evidence/m187-chain-reads.json:2-125` |
| Archive re-read at block 26,665,624 | 11:53:34 PST | 19:53:34Z | `docs/audit/evidence/m187-chain-reads.json:126-632` |
| Archive re-read at block 26,665,951, state | 11:53:41 PST | 19:53:41Z | `docs/audit/evidence/m187-chain-reads.json:633-1928` |
| Archive re-read at block 26,665,951, 95 accounts | 11:58:26 PST | 19:58:26Z | `docs/audit/evidence/m187-chain-reads.json:1929-4472` |
| m172 red proof rerun | 12:03 PST | 20:03Z | `docs/audit/evidence/m187-m172-red-proof.txt:1-135` |
| m178 red proof rerun | 12:03 PST | 20:03Z | `docs/audit/evidence/m187-m178-red-proof.txt:1-61` |
| m178 full `npm test` at `14017fb` | 12:07:05 to 12:10:04 PST | 20:07:05 to 20:10:04Z | `docs/audit/evidence/m187-m178-npm-test.txt:2483-2491` |
| m172 full `npm test` at `3ca2ef5` | 12:10:39 to 12:13:31 PST | 20:10:39 to 20:13:31Z | `docs/audit/evidence/m187-m172-npm-test.txt:2476-2484` |
| m172 full `npm run verify` at `3ca2ef5` | 12:13:46 to 12:18:30 PST | 20:13:46 to 20:18:30Z | `docs/audit/evidence/m187-m172-verify.txt:3160` |

Method:

- Re-read every pinned block on public archive hosts with the block hash
  checked. `https://ethereum-rpc.publicnode.com` refused the archive reads with
  error `-32602` "Archive requests require a personal token", so the second and
  third hosts were `https://cloudflare-eth.com`, `https://eth.drpc.org` and
  `https://eth-mainnet.public.blastapi.io`. Each host's raw response is stored.
- Rerun the m172 and m178 red proofs in clean checkouts of their exact commits
  (`3ca2ef5`, `14017fb`) with `git archive` or `git worktree`, and record every
  command, exit code and sha256. Rerun the two full suites in git worktrees so
  `git ls-files` works.
- A claim is **SETTLED BY REPO** when a tracked file and line now proves it, or
  when a tracked rerun at the same commit matches it. A claim is **LEFT FOR
  CHENZO** when it needs a live signer key, a live read only he can run, or an
  attestation about a past agent session that the repository cannot hold.
- Historic wall-clock times of past runs (for example "at 08:48:05 PST") are
  not replayed. The reruns below have their own PST and UTC times and prove the
  result at the same commit.

## Result count

| Commit | Unproven in m181 | Settled by repo | Left for Chenzo |
| --- | ---: | ---: | ---: |
| `3ca2ef5` (m172) | 4 | 4 | 0 |
| `4d13ab6` (m176) | 8 | 7 | 1 |
| `ba9ab09` (m177) | 5 | 3 | 2 |
| `14017fb` (m178) | 2 | 2 | 0 |
| **Total** | **19** | **16** | **3** |

## 1. Claims settled by the repository (16)

| ID | Original unproven claim | Proof now in the repository | Result |
| --- | --- | --- | --- |
| M172-7 | Root `AGENTS.md` says the cloud resources are shared by all six repos, and the cited source supports six. | `AGENTS.md:274` now reads "shared by every repo", matching `docs/skills/CLOUD-RESOURCES.md:3` ("One list for every repo"). The unsupported count of six is removed. `tests/agents-md-numbers.test.ts` still passes: 1 test, 1 pass, exit 0 at 12:20 PST. | SETTLED BY REPO |
| M172-9 | The fresh read at block 26,665,576 returned 7,678 bytes, owner, operator, paused false, `minProfitBps` 10, gas 0.139000243 gwei and WETH $1,560.71305644. | `docs/audit/evidence/m187-chain-reads.json:2-125` holds the raw reads on cloudflare, drpc and blastapi at 11:53:31 PST; all three hosts equal. Block hash `0x4627cde6...a025a4a` at line 9; base fee `138996689` at line 12; code `7678` bytes at line 16; owner `0xbdf5...407a` at line 18; operator `0x7e0E...350f` at line 23; `paused` false at line 28; `minProfitBps` `10` at line 33; WETH price `156071305644` at line 38; base fee plus 3,554 wei tip equals `139000243` at line 120. The tip is not block-pinned; the base fee and all block state are pinned. M172-8 already proves the floor arithmetic from these inputs. | SETTLED BY REPO |
| M172-10 | The three scratch red proofs, the sha256 restore and the green rerun happened as printed. | `docs/audit/evidence/m187-m172-red-proof.txt` reruns them in a clean archive of `3ca2ef5` at 12:03 PST: baseline 1 pass exit 0 at line 14; break 1 code constant 0.01 to 0.02 exit 1 at line 50; break 2 `AGENTS.md` eleven to ten exit 1 at line 84; break 3 gas floor 0.136423 to 0.136424 exit 1 at line 120; restore sha256 lines 16-18 equal lines 132-134; green rerun 1 pass exit 0 at line 135. The assertion values match the original report. | SETTLED BY REPO |
| M172-12 | The rebased full `npm run verify` exited 0 with 1847 unit passes, 0 fails, and all named checks exit 0. | `docs/audit/evidence/m187-m172-verify.txt` in a git worktree of `3ca2ef5` at 12:13:46 to 12:18:30 PST: exit 0 at line 3160; unit 1847 tests, 1847 pass, 0 fail at lines 2502-2505; relay 15 pass at lines 2529-2532; balance 16 pass at lines 2874-2877; criticality OK line 2993; strict OK 209 files plus 152 test files line 2998; layout OK line 3085; docs OK 70 documents line 3095. The historic 08:48:05 PST time is not replayed; the same commit and counts pass now. | SETTLED BY REPO |
| M176-4 | The read at block 26,665,624 with hash `0xfe71f2c5...` on drpc and blastapi made 21 calls per host, 0 failed, at 09:24:53 PST. | `docs/audit/evidence/m187-chain-reads.json:126-632` re-reads block 26,665,624 at 11:53:34 PST on drpc, blastapi and cloudflare; all three hosts have hash `0xfe71f2c56bd8303990ee710a362df860e62330eec66733781af0ed6975baa7af` and identical raw values. The new run made 20 calls per host, 0 failed (`totalCalls` 60, `totalFailures` 0 in the same section). The 09:24:53 PST time and 21-call count are historic; the pinned block state is now tracked. | SETTLED BY REPO |
| M176-5 | The pool state and chain inputs at block 26,665,624 were read equal on both hosts. | `docs/audit/evidence/m187-chain-reads.json:126-632` holds decoded and raw values for `token0`, `token1`, fee `100`, tickSpacing `1`, `sqrtPriceX96` `88626626049620307751301224352`, tick `2242`, liquidity `111678024828620768289929612`, oracle WETH `156071305644` and wstETH `195480652902`, both `getUserAccountData` results, both debt balances and the four Quoter V1 results. The three hosts are raw-equal. Derived lines 616-617 reproduce seized `460379218675144646309` and `745003373162794970816`; lines 618-619 reproduce `$899,952.3024912990` and `$1,456,337.4580005552`. | SETTLED BY REPO |
| M176-6 | The own pool-state simulation and the Quoter V1 cross-check returned the printed raw amounts and 8 of 8 raw comparisons equal; selector is `0xf7729d43`. | `docs/audit/evidence/m187-chain-reads.json:247-274` (drpc), and the same fields on blastapi and cloudflare inside lines 126-632, hold the four Quoter V1 outputs: forward `576022625871311795228`, reverse `460282902976501604200`, forward `932134378996871841418`, reverse `744839309707196551974`. All equal the simulation table in `docs/audit/m176-swap-fee-verify-2026-12-19.md:126-127` on all three hosts, which is 12 of 12 comparisons now. The selector was proven in m181. The original own-simulation script is not tracked; the tracked Quoter V1 outputs prove the amounts. | SETTLED BY REPO |
| M176-8 | The derived USD is `$94.13924061641158` and `$160.35615243047468`, with gaps `-$0.000759` and `-$0.003848`, described as unrounded. | Corrected in `docs/audit/m176-swap-fee-verify-2026-12-19.md:131-139` to full-precision bps `1.046047418476` and `1.101092031986`, USD `$94.1392782773` and `$160.3561570886`, with the rounding step stated. Side-by-side rows at lines 160 and 162 now show gaps `-$0.000722` and `-$0.003843`. Raw inputs and derived values are in `m187-chain-reads.json:616-629`. The MATCH verdict is unchanged. | SETTLED BY REPO |
| M176-9 | The gap tolerance of 0.00005 bps and 0.005 USD is the acceptance rule for MATCH. | `docs/audit/m176-swap-fee-verify-2026-12-19.md:150-153` now states that the tolerance is a report-local threshold, not a project standard, and that no project document or test names it. No project standard was found in this tree. The claim is settled as report-local. | SETTLED BY REPO |
| M176-10 | The live wstETH liquidation bonus is 6.00%, and the other 21 rows were not recomputed. | `docs/audit/evidence/m187-chain-reads.json:126-632` reads `getReserveConfigurationData(wstETH)` at block 26,665,624 as `10600` (6.00%) on all three hosts; derived field `liquidationBonusWstETH` at line 630. The scope statement is in `docs/audit/m176-swap-fee-verify-2026-12-19.md:191-192` and `:203-204`. | SETTLED BY REPO |
| M176-11 | The verifier read from `/workspace/chats/998b87db...` and the values came from `/tmp/m176-result.json`. | Those outside-tree paths cannot be tracked. The values they carried are now in `docs/audit/evidence/m187-chain-reads.json:126-632`, and the replacement is stated at `docs/audit/m176-swap-fee-verify-2026-12-19.md:193-195`. The historical path claim itself is replaced by an in-tree evidence path. | SETTLED BY REPO |
| M177-9 | Live chain state at block 26,665,951 was equal on publicnode and cloudflare-eth: both pool addresses, balances, ticks, liquidity, `allowedPath`, contract roles and 9 path results. | `docs/audit/evidence/m187-chain-reads.json:633-1928` holds identical cloudflare and drpc values for block 26,665,951: contract lines 648-673, all 9 `allowedPath` results lines 674-700 and 1797-1815, oracle prices and reserve bonuses, factory pools with ticks and liquidity. Derived pools at lines 1821-1919 confirm weETH 0.01% pool `0x202A...49b93` tick `-1043` and liquidity `519117980724812657131062`, and weETH 0.05% pool `0x7A415...2CAe3` tick `-1042` and liquidity `1151854451583096908412940`, plus WETH USD `2429247.31` and `5756176.53`. Publicnode refused archive reads, so cloudflare and drpc were the two compared hosts. | SETTLED BY REPO |
| M177-10 | The 95-account watch at block 26,665,951 had 95 read, 0 failed, 23 hot, 0 at or below 1.00, and the printed values for the nearest and weETH accounts. | `docs/audit/evidence/m187-chain-reads.json:1929-4472` holds the watch on cloudflare and drpc: counts at lines 1936-1945 and 3219-3228 are `checked` 95, `read` 95, `failed` 0, `hot` 23, `belowOne` 0 on both hosts. Nearest rows at lines 1947-1978 match `1.000682` / `$842,454.25` and `1.000690` / `$1,363,291.89`. Targets at lines 1979-2040 match `0xe83f...` health `1.000771` debt `$3,408,632.24` collateral `$3,590,800.56` units `2106.92`, and `0x47f6...` health `1.000772` debt `$1,727,122.28` collateral `$1,819,428.34` units `1067.56`. Holders are 19; non-dust weETH-only holders are 16 at line 3185, with the dust definition at line 3184. | SETTLED BY REPO |
| M177-11 | Owner nonce 19, balance 0.000182879385719561 ETH, `eth_estimateGas` 47,090, max fee 0.259185136 gwei, tip 0.000003554 gwei, and static calls owner `0x` plus operator and random revert `0x30cd7471`. | `docs/audit/evidence/m187-chain-reads.json:1706-1713` records base fee `215984652` wei, base plus 3,554 wei tip `215988206` (the report spot gas), max fee from `base * 1.2 + tip` = `259185136` (the report max fee), nonce 19, balance `182879385719561` wei, gas `47090`. Owner balance and cost are at lines 1808-1811. Static calls at lines 1130-1140 and 1638-1648 are `0x` from owner and revert `0x30cd7471` from operator and random on both hosts. The tip is a provider value at read time, not block-pinned; the max-fee and spot-gas arithmetic follows from the pinned base fee plus that stated tip. | SETTLED BY REPO |
| M178-9 | The full `npm test` at 09:54:21 to 09:57:16 PST passed 1854 tests in 245 suites, 1854 pass, 0 fail. | `docs/audit/evidence/m187-m178-npm-test.txt:2483-2491` reruns `npm test` in a git worktree of `14017fb` at 12:07:05 to 12:10:04 PST: 1854 tests, 245 suites, 1854 pass, 0 fail, exit 0. The historic time is not replayed; the same commit and counts pass now. | SETTLED BY REPO |
| M178-10 | The scratch red proof failed with exit 1 for a missing INDEX target and for each unlisted doc, restored sha256 `fd51b0ed...`, and then passed focused tests 23/23. | `docs/audit/evidence/m187-m178-red-proof.txt` reruns it in a clean archive of `14017fb` at 12:03 PST: baseline index exit 0 line 6; missing target exit 1 line 12; unlisted audit doc exit 1 line 18; unlisted profit doc exit 1 line 23; restored index exit 0 line 28; `docs/INDEX.md` sha256 `fd51b0eda1f694a994c3e89aa59057377dee0c6a0c6ab8c91698621d79e29be9` before and after; focused `tests/doc-constants.test.ts` 23 tests, 23 pass, 0 fail, exit 0 at lines 53-61. | SETTLED BY REPO |

## 2. Claims left for Chenzo (3)

| ID | Original unproven claim | Why the repo cannot settle it | Exact step for Chenzo |
| --- | --- | --- | --- |
| M176-12 | The m176 verifier did not read or print a secret, send a transaction or write a database row. | This is a past-agent process assertion. The commit diff can show only document files changed, not what the process read or did. | Check the m176 verifier session log (or ask the verifier to attest) that the commands were read-only and touched no secret, no transaction and no database row. If no log exists, confirm that you accept `git show --stat 4d13ab6` plus the report statement as the only evidence. |
| M177-13 | The keeper signer is not the live operator. | The signer address needs the phone's operator key or its configured address. Reading or printing that secret is forbidden here, and `docs/profit/mainnet-gap-2026-12-19.md:91-98` is another document's read, not proof. The on-chain operator is proven at `m187-chain-reads.json:663`: `0x7e0E77002DDb8482707086F9e3d97c8F9cd1350f`. | On the phone, with the live operator signer loaded, run `CHAIN_ID=1 npm run gate:100` and read the `signer check` and `readiness 40-check` lines. It settles the claim when the signer line shows `0x7e0E77002DDb8482707086F9e3d97c8F9cd1350f` matching `operator()`; if it still shows `0xB2B33E9464c060aF8e6B95eaF77FE3954e7E13A0`, load the live operator key and rerun until the signer row passes. |
| M177-15 | The m177 verifier read no key for signing, sent no transaction and wrote no database row. | This is a past-agent process assertion; `git show --stat ba9ab09` shows only a documentation file changed, not what the process read or did. | Check the m177 verifier session log (or ask the verifier to attest) that no signing key was loaded and no transaction or database row was made. If no log exists, confirm that you accept `git show --stat ba9ab09` plus the report statement as the only evidence. |

## 3. Findings from the settlement

1. **All 16 repository-settleable claims matched.** Every re-read value at blocks
   26,665,576, 26,665,624 and 26,665,951 equal the reports at all hosts, and
   both reruns match their commits. No value mismatch was found.
2. **m176 arithmetic is corrected.** The old USD and gap cells used the
   6-decimal rounded bps. `docs/audit/m176-swap-fee-verify-2026-12-19.md:131-136`
   now gives the full-precision values and states the rounding step; the
   tolerance at lines 150-153 is labelled report-local. The MATCH verdict and
   both rounded USD values stand.
3. **m172 six-repo wording is fixed.** `AGENTS.md:274` now says "every repo",
   matching `docs/skills/CLOUD-RESOURCES.md:3`. The historical m172 report row
   43 remains as written at that commit.
4. **m177 "16 weETH-only" has a dust condition.** The raw reads find 19 hot
   accounts with weETH and 16 weETH-only accounts only if two accounts with
   wstETH worth under $0.01 are treated as weETH-only: `0xe264...f8ee` holds
   `80773747318` wei wstETH (about `$0.000155`) and `0x525f...47f2` holds
   `1882224975968` wei wstETH (about `$0.003617`). The three meaningful dual
   holders are `0xaaf5...fb13`, `0x2de2...4a12` and `0xca68...487a`, matching
   the m177 document at line 68. The dust detail is recorded at
   `m187-chain-reads.json:3184-3185`. The claim is true under the dollar-dust
   reading; a strict "any wstETH wei above zero" reading gives 14.
5. **Publicnode archive reads failed and are reported FAILED.** On
   2026-12-19 11:53 to 11:58 PST, `https://ethereum-rpc.publicnode.com`
   answered `-32602` "Archive requests require a personal token" for state at
   these historical blocks. The re-reads therefore used cloudflare-eth, drpc
   and blastapi. Each value is equal across at least two hosts.
6. **m177 gas arithmetic is exact.** Base fee `215984652` wei plus the 3,554
   wei tip gives the report's spot gas `215988206` wei; `floor(base * 1.2) +
   3,554` gives the report's max fee `259185136` wei. The owner cost at
   `47090` gas is `$0.018723063481969407` pinned and `$0.015602595714804747`
   at spot, matching m177's `$0.018723` and `$0.015603`
   (`m187-chain-reads.json:1706-1713`, `:1808-1811`).
7. **Historic times and call counts are not replayed.** The reruns and
   re-reads have their own PST and UTC times in the table above. The original
   m176 timestamp and 21-call count, the m172 verify time and the m178 test
   window are historical; the same commits and results are proven now.
8. **Two process assertions and one signer-key claim remain open.** M176-12,
   M177-13 and M177-15 are in section 2 with exact steps.

## 4. Changes made by m187

| File | Change |
| --- | --- |
| `AGENTS.md:274` | "shared by all six repos" changed to "shared by every repo" to match the cited source. |
| `docs/audit/m176-swap-fee-verify-2026-12-19.md:131-136` | Full-precision one-way bps, USD and rounding note replacing the rounded intermediate. |
| `docs/audit/m176-swap-fee-verify-2026-12-19.md:150-156` | Gap tolerance labelled report-local; full-precision note added. |
| `docs/audit/m176-swap-fee-verify-2026-12-19.md:160,162` | Side-by-side USD and gaps updated to `-$0.000722` and `-$0.003843`. |
| `docs/audit/m176-swap-fee-verify-2026-12-19.md:174-195` | m187 archive re-read section with hosts, bonus, scope and tracked evidence path. |
| `docs/audit/m187-unproven-claims-2026-12-19.md` | This report. |
| `docs/audit/evidence/` | Six tracked evidence files: one JSON chain-read file and five rerun logs. |
| `docs/INDEX.md` | Row for this report. |

No code or test file was changed. The evidence files are:

| File | SHA-256 |
| --- | --- |
| `docs/audit/evidence/m187-chain-reads.json` | `7718d251918acce7a13abf82013e0d3108432357d1d757b31563b3646f908cec` |
| `docs/audit/evidence/m187-m172-npm-test.txt` | `5053bb7e7709270ade8de8971a08083ec8d111a11beab32fc00206ba623a0cfa` |
| `docs/audit/evidence/m187-m172-red-proof.txt` | `7773cfebd3f1ef2d7d7e391d28ff8a659d8e4a3f61994bc55214819ca42ec3a6` |
| `docs/audit/evidence/m187-m172-verify.txt` | `330ccf3ac16bf67637bfe2601848d2e736d0b1440fddd7f1ab9b7805473e4299` |
| `docs/audit/evidence/m187-m178-npm-test.txt` | `81f5f2948702ff6b632f9ce3473a4fb6ae06bcf8cf3e2a05e519c96710333803` |
| `docs/audit/evidence/m187-m178-red-proof.txt` | `461e7872f6db4b79f0fa9e32795ec299ab432dee4894867963624feb6eaf4652` |

## 5. Checks run

| Command | Result | Time (PST) |
| --- | --- | --- |
| `npm test` at `3ca2ef5` in a git worktree | exit 0, 1847 tests, 1847 pass, 0 fail | 12:10 to 12:13 |
| `npm run verify` at `3ca2ef5` in a git worktree | exit 0, unit 1847 pass, relay 15 pass, balance 16 pass, strict 209 files plus 152 test files, docs 70 documents, all checks exit 0 | 12:13 to 12:18 |
| `npm test` at `14017fb` in a git worktree | exit 0, 1854 tests, 245 suites, 1854 pass, 0 fail | 12:07 to 12:10 |
| m172 red proof at `3ca2ef5` | baseline exit 0; 3 breaks each exit 1; restore sha256 matched; green exit 0 | 12:03 |
| m178 red proof at `14017fb` | baseline exit 0; 3 breaks each exit 1; restore sha256 matched; `doc-constants` 23 pass exit 0 | 12:03 |
| Final tree checks after this report, the INDEX row, the AGENTS wording change and the m176 correction | recorded below | 12:20 |

Final tree checks in a clean worktree copy at 12:22 PST: `node scripts/index-check.mjs` exit 0 with 91 entries and 19 audit/profit docs (after rebase onto origin/main with the concurrent m188 audit doc, the same check on main reports 92 entries and 20 audit/profit docs, exit 0); `node scripts/docs-check.mjs` exit 0 with 71 documents; `node scripts/layout-check.mjs` exit 0 (this chat workspace fails layout only because of pre-existing untracked sibling directories, as m181 recorded); `node scripts/strict-check.mjs` exit 0 with 211 source files plus 153 test files; `node scripts/doc-constants-check.mjs` exit 0 with 16 claims in 4 documents; `node --import tsx --test tests/agents-md-numbers.test.ts tests/doc-constants.test.ts tests/rule-gate.test.ts` exit 0 with 34 tests, 34 pass, 0 fail.

## Limits

- No live read needed a secret, so no secret was touched. No signer key was
  loaded, no transaction was sent and no database row was written.
- The archive re-reads are at the pinned historic blocks, not at the head.
  Publicnode refused archive reads, so the second host is drpc or blastapi
  instead of publicnode.
- The m176 own-simulation script is still outside the tree; the tracked raw
  outputs are the Quoter V1 calls and pool state, not that script.
- Three claims remain open because they need Chenzo's signer key, his log, or
  his attestation. They are listed in section 2.
