# m123 audit — gas + $0.01 profit floor (aave-keeper-base)

**Verdict: FAIL**

- Audit window: 2026-12-18 06:32–06:37 UTC = 2026-12-17 22:32–22:37 PST.
- Fresh remote head of `vinnieboy707/aave-keeper-base` `main`: `00952ba0e741c399046def8c39d295300b28cdfe`, committed `2026-12-18T06:11:55Z` = `2026-12-17 22:11:55 PST`, message `m108: add owner-only rescue and record Base source status`.
- Remote head read: `git ls-remote https://github.com/vinnieboy707/aave-keeper-base.git HEAD refs/heads/main` at `2026-12-18T06:36:58Z` = `2026-12-17 22:36:58 PST`, exit 0. Both refs returned `00952ba0e741c399046def8c39d295300b28cdfe`. A second `git ls-remote` at `2026-12-18T06:38:02Z` = `2026-12-17 22:38:02 PST` returned the same head.
- No m122 commit exists on remote at read time. `git fetch --all` and `git log --all` in the fresh clone `/tmp/audit-m123/aave` show `00952ba` as the newest commit on every branch. The next commit back is `30aec6227a0524c4a2eb390a38765ac0f9aa9722` (`m113`, `2026-12-18T05:27:04Z`).
- The owner rule was set at 2026-12-17 22:29 PST. The head commit time is 22:11:55 PST, 17 minutes before the rule. The requested floor change is not in the tree at this head.

## 1. Keeper-side floor uses gas cost + $0.01, from one place, named, with a clear unit — FAIL

- Shipped floor is **$5**, not $0.01: `policy.json:6` has `"minNetProfitUsd": 5` (unit: USD). The gate is `src/policy.ts:393`: `if (opp.netUsd < policy.minNetProfitUsd)` with rule `minNetProfitUsd` and reason `net X USD below policy.minNetProfitUsd 5`.
- `netUsd` already subtracts gas and L1 fee: `src/market.ts:1478` computes `netUsd = (debtToCoverUsd * marginBps) / 10000 - gasUsd - l1FeeUsd`. So the current rule is "net after gas ≥ $5", not "gas cost + $0.01".
- The only other keeper floor is in bps: `src/config.ts:530` `export const DEFAULT_PROFIT_FLOOR_BPS = 10` (setting `PROFIT_FLOOR_BPS`), compared with the chain value at `src/keeper.ts:534-590` and `src/keeper.ts:2859-2874`. `src/prepared.ts:97-101` converts `policy.minNetProfitUsd` into debt units for payout reconciliation.
- There are two floor numbers in two units ($5 USD in `policy.json`, 10 bps in `src/config.ts`), not one place, and no code anywhere defines a gas + $0.01 floor. `grep -rnE '\b0\.01\b|cent|CENT' src scripts policy.json spec tests` finds no floor value of $0.01.

## 2. Net at or below $0.01 is refused, loudly — FAIL

- Current behaviour at 1 cent, shipped policy: refused only because the floor is $5. Probe `/tmp/audit-m123/probe.ts` (`node --import tsx /tmp/audit-m123/probe.ts`, exit 0) returned for floor 5 and net 0.01: `{"allowed":false,"rule":"minNetProfitUsd","reason":"net 0.01 USD below policy.minNetProfitUsd 5"}`. Net 0.02, 0.5 and 4.99 are refused for the same $5 reason.
- If only the setting is changed to 0.01, the gate does not refuse at or below $0.01: the probe returned `allowed: true` with no rule for net 0.01, 0.0100001, 0.02, 0.5 and 4.99. Cause: `src/policy.ts:393` uses strict `<`, so `net == minNetProfitUsd` passes. The requirement says "at or below $0.01 is refused", so equality must refuse too.
- Refusals in the policy gate carry a stable rule code and a text reason (`src/policy.ts:393-399`), and `src/gas-bid.ts:98-104` refuses when `netUsd - minNetProfitUsd <= 0` with rule `profitFloor`. So the refusal style is loud, but the rule and threshold are the old $5 rule, not the new gas + $0.01 rule.

## 3. On-chain minProfitBps is still 10; no hidden mismatch — PASS for the chain value, FAIL for the new floor

On-chain read (`/tmp/audit-m123/chain.mjs`, `node`, exit 0, RPC `https://ethereum-rpc.publicnode.com`):

- Contract `0xeD36Fb8eb38804bf3E9685aeEc9190E36BDeC0Fa`, block `26655472`, block timestamp `1797575651`.
- Read time `2026-12-18T06:34:26.504Z` = `2026-12-17 22:34:26 PST`.
- `minProfitBps()` = **`10`**.
- `owner()` = `0xbdf5cC5F73e81E5BE2d495f04BAc1A864372407a` (the cold owner).
- `operator()` = `0x7e0E77002DDb8482707086F9e3d97c8F9cd1350f`.
- `paused()` = `false`; gas price `0.044764853 gwei`.

Mismatch handling in the current tree:

- The keeper reads `minProfitBps()` from the contract (`src/keeper.ts:534-541`).
- If `PROFIT_FLOOR_BPS` is pinned and disagrees, a live keeper throws at start (`src/keeper.ts:580-584`: `refusing to start: ...`); a dry run logs `log.warn` with the mismatch (`src/keeper.ts:581`). Read failure on a live keeper throws and refuses to sign (`src/keeper.ts:558-565`); a dry run logs a warning and continues unfiltered (`src/keeper.ts:566`).
- On refresh, a pinned mismatch logs `log.warn` and uses the stricter value (`src/keeper.ts:2864-2870`); a refresh read failure logs `log.warn` and keeps the old value (`src/keeper.ts:2871-2875`).
- If `PROFIT_FLOOR_BPS` is unset, the keeper adopts the chain value with `log.info` (`src/keeper.ts:573-579`). That is not treated as a mismatch; chain is the record.
- **Gap for this task:** there is no comparison between a gas + $0.01 USD floor and the chain `minProfitBps` value, because the new floor does not exist. The existing mismatch guard covers only the bps floor. So the new-floor mismatch rule is not met.

## 4. Owner-only setMinProfitBps script/tx, guards, not sent — FAIL

- No script or tx helper for `setMinProfitBps` exists at head. `grep -rn setMinProfitBps` (excluding `.git` and `node_modules`) finds only: `src/abi.ts:37` ABI entry, `contracts/FlashLiquidator.sol:273` and `:888` owner-only setter (both `if (msg.sender != owner) revert NotOwner()`), `tests/owner-key.test.ts:113` and `tests/operator-rotation.test.ts:349` regex scans of owner-only calls, docs/spec references, and `incomplete-contract-pieces/` notes.
- Owner scripts at head are only `set:operator`, `allow:paths` and `rescue:tokens` (`package.json:101-103`; `scripts/set-operator.ts`, `scripts/allow-paths.ts`, `scripts/rescue-tokens.ts`). None sets the profit floor. `scripts/set-operator.ts` and `scripts/allow-paths.ts` do check chain id and contract code, but those are different calls; there is no cold-owner-only guard, chain-id-1 check or contract-address check for a floor setter.
- **No contract write observed.** Fresh reads at block `26655472` (`2026-12-17 22:34:26 PST`) show `minProfitBps` still `10`, owner still the cold owner, `paused` false. A log query (`/tmp/audit-m123/logs.mjs`, exit 0) over blocks `26650479` to `26655479` (5,000 blocks) at `2026-12-18T06:35:43Z` = `2026-12-17 22:35:43 PST` found **0 logs** from the contract, including 0 `MinProfitBpsChanged(uint256)` events (topic `0xad600f140442ad5348f212417971132620a422108859409cf386b67f7b1072d8`). Owner nonce is `19`, owner balance `182879385719561` wei = `0.000182879385719561 ETH`, operator nonce `2`. This shows no recent write; it cannot prove no write in the full chain history.

## 5. Tests and a red proof exist and fail when the rule breaks — FAIL

- No test covers a gas + $0.01 floor or refusing net at or below $0.01. The existing floor test is `tests/policy.test.ts:64-68` (`rejects profit below minNetProfitUsd`), using `policy.minNetProfitUsd - 0.01`, i.e. $4.99 against the $5 floor.
- Ran `node --import tsx --test tests/policy.test.ts` in the fresh clone: **35 pass, 0 fail, exit 0**. It passes on the old $5 floor.
- `docs/TEST-RED-PROOFS.md` header says "One hundred thirty guard proofs"; grep for `minNetProfit`, `profit floor`, `one cent` or `0.01` finds only the weETH/WETH 0.01% pool row and the owner/deploy fee-row text, not a floor proof. `tests-red/` holds only `failing.test.ts` for `scripts/red-check.mjs` (a generic red-check fixture), not a floor mutation proof.
- The probe above shows that simply lowering `minNetProfitUsd` to 0.01 would leave net exactly 0.01 allowed, so a test for "at or below $0.01 is refused" would fail against the current comparison.

## Check summary

| # | Requirement | Verdict |
| --- | --- | --- |
| 1 | Gas + $0.01 floor from one named place with clear unit | FAIL — `minNetProfitUsd` is $5 (`policy.json:6`); no $0.01 floor exists; separate 10 bps floor in `src/config.ts:530` |
| 2 | Refuse net ≤ $0.01 and make the refusal loud | FAIL — $5 floor refuses 1 cent for the wrong reason; with floor 0.01, `src/policy.ts:393` strict `<` allows net 0.01 (probe) |
| 3 | Chain `minProfitBps` is 10; do not hide mismatch | Chain value PASS: 10 at block 26655472, 22:34:26 PST. New-floor mismatch rule FAIL: no new floor and no USD-vs-chain comparison in code |
| 4 | Owner-only `setMinProfitBps` script/tx with owner, chain-id-1 and contract checks, not sent | FAIL — no script exists; no write observed (minProfitBps 10, 0 contract logs in 5,000 blocks, owner nonce 19) |
| 5 | Tests and red proof fail when the rule breaks | FAIL — tests cover $5 floor only (`tests/policy.test.ts:64-68`); no floor red proof in `docs/TEST-RED-PROOFS.md` |

**Overall: FAIL.** The m122 change is not present at fresh remote head `00952ba0e741c399046def8c39d295300b28cdfe`. No repo code was edited, no key was read, no transaction was sent and no contract was changed during this audit.
