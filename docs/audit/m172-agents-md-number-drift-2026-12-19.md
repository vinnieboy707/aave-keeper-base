# m172: root AGENTS.md hard number drift check

[← docs map](../INDEX.md)

Read-only drift check of the root [AGENTS.md](../../AGENTS.md) against the code
and the latest measured gas read, with one new guard test and one corrected
document number. No key was read or printed, no transaction was sent, no
database row was written, and no floor value or money path was changed.

## Scope and read context

| Item | Value |
| --- | --- |
| Repository | `vinnieboy707/aave-keeper-base`, branch `main` |
| Main at task start | `97494e8` (`chore: claim m168 audit of m161 and m164 proof docs`); fast-forwarded from `23cc743` onto current main |
| m172 claim commit | `e7f28a5` (`chore: claim m172 AGENTS.md hard number drift check`), pushed |
| File reads and code checks | 2026-12-19 08:19:41 to 08:28:56 PST (16:19:41 to 16:28:56 UTC) |
| Fresh chain read | 2026-12-19 08:22:13 to 08:22:14 PST (16:22:13 to 16:22:14 UTC), block 26,665,576 |
| Latest recorded measured gas read | [docs/profit/mainnet-gap-2026-12-19.md](../profit/mainnet-gap-2026-12-19.md) section 6, block 26,665,344, read 2026-12-19 07:35:59 PST (15:35:59 UTC), source `https://ethereum-rpc.publicnode.com` |
| New guard test | `tests/agents-md-numbers.test.ts`, one test: `root AGENTS.md hard numbers match the code and the latest measured gas read` |

No full watch URL, token, key or secret appears in this report. The fresh chain
read was a read-only JSON-RPC call with no key, no signer and no send.

## Profit floor rule

The rule in `AGENTS.md` line 66 is: net after gas must be at least gas cost plus
`minProfitOverGasUsd`, which defaults to 0.01 USD in `policy.json` and is
overridable with `MIN_PROFIT_OVER_GAS_USD`.

- `policy.json:6` has `minProfitOverGasUsd: 0.01`; `src/profit-floor.ts:17` has
  `DEFAULT_MIN_PROFIT_OVER_GAS_USD = 0.01`; `src/policy.ts:202-207` applies the
  `MIN_PROFIT_OVER_GAS_USD` override and refuses a negative or non numeric value.
- `src/profit-floor.ts:35-42` computes `requiredNetProfitUsd(gasCostUsd,
  minProfitOverGasUsd) = gasCostUsd + minProfitOverGasUsd`.
  `profitFloorVerdict` accepts a net equal to gas + 0.01 and refuses gas + 0.0099
  at the same gas cost.
- `src/min-profit-bps.ts:29-50` sets `TARGET_MIN_PROFIT_BPS = 1` and builds only
  `setMinProfitBps(1)`; 0 is refused by the owner step because it disables the
  on-chain positive-profit check. `src/config.ts:529` sets
  `DEFAULT_PROFIT_FLOOR_BPS = TARGET_MIN_PROFIT_BPS`.
- The nine modules named by the floor sentence all import the one formula from
  `src/profit-floor.ts`: `src/policy.ts:7`, `src/sizing.ts:34`,
  `src/gas-bid.ts:25`, `src/competition.ts:28`, `src/prepared.ts:37`,
  `src/attempts.ts:14`, `src/replay.ts:42`, `src/keeper.ts:33` and
  `src/market.ts:18`.

## Latest measured gas read (recorded)

Source: [docs/profit/mainnet-gap-2026-12-19.md](../profit/mainnet-gap-2026-12-19.md)
section 6, source `https://ethereum-rpc.publicnode.com`, block 26,665,344, read
2026-12-19 07:35:59 PST (15:35:59 UTC). The file was read at 08:23 PST on
2026-12-19.

| Value | Recorded | Recomputed or source | Result |
| --- | ---: | --- | --- |
| Gas price, spot `eth_gasPrice` (n=1) | 0.069202411 gwei | authored gas price line 381 | PASS |
| Base fee sample, 20 blocks (21 entries, blocks 26,665,325 to 26,665,344) | median 0.077792790 gwei, min 0.069202401 gwei, max 0.085895079 gwei | same block read, line 382-383 | PASS |
| ETH/USD, Aave oracle WETH price (n=1) | $1,562.04929688 | Aave oracle via publicnode, line 384 | PASS |
| Gas used by one mainnet repay | 1,169,527 gas | recorded `m100_mainnet_result.json` simulation at block 26,654,592, read 2026-12-17 19:37:14 PST, line 355 | PASS |
| Gas cost of one repay | $0.126423 | 1,169,527 × 0.069202411 gwei × $1,562.04929688 = $0.1264230355, rounded to 6 decimals $0.126423, lines 387-388 | PASS |
| Dollar floor (gas + $0.01) | $0.136423 | $0.1264230355 + $0.01 = $0.1364230355, rounded to 6 decimals $0.136423, lines 392-393 | PASS |
| Readiness gas constant cost (for comparison) | $0.226348 | 2,093,919 gas (`src/readiness.ts:873`) × 0.069202411 gwei × $1,562.04929688 = $0.2263475713, rounded to 6 decimals $0.226348 | PASS |

The measured floor is gas cost plus exactly one cent to 6 decimals. No account
is allowed to pay today because 0 of 95 tracked accounts is at or below health
1.00 in that read; the floor itself is not the blocker.

## Fresh read-only confirmation

Source: `https://ethereum-rpc.publicnode.com`, read 2026-12-19 08:22:13 to
08:22:14 PST (16:22:13 to 16:22:14 UTC), chain id 1, block 26,665,576. This is a
second, independent check of the contract facts in `AGENTS.md` and of the floor
at the current gas price. No key was loaded.

| Value | Fresh read | Source of expected value | Result |
| --- | ---: | --- | --- |
| Runtime code at mainnet contract | 7,678 bytes | `AGENTS.md:96`, `spec/keeper.spec.json` mainnet `codeBytes` 7678 | PASS |
| `owner()` | `0xbdf5cC5F73e81E5BE2d495f04BAc1A864372407a` | `AGENTS.md:95` cold owner suffix/prefix, `src/min-profit-bps.ts:20` | PASS |
| `operator()` | `0x7e0E77002DDb8482707086F9e3d97c8F9cd1350f` | `AGENTS.md:95`, `src/phone-command.ts:34` | PASS |
| `paused()` | false | `AGENTS.md:96` unpaused | PASS |
| `minProfitBps()` | 10 | `AGENTS.md:96`, `spec/keeper.spec.json` mainnet `floorBps` 10 | PASS |
| Gas price, spot `eth_gasPrice` | 0.139000243 gwei | read at block 26,665,576 | PASS |
| Base fee at block 26,665,576 | 0.138996689 gwei | same block | PASS |
| ETH/USD, Aave oracle WETH price (8 decimals 156071305644) | $1,560.71305644 | oracle `0x54586bE62E3c3580375aE3723C145253060Ca0C2` via publicnode | PASS |
| Gas cost at 1,169,527 gas | $0.253717 | 1,169,527 × 0.139000243 gwei × $1,560.71305644 = $0.2537165957, rounded to 6 decimals $0.253717 | PASS |
| Dollar floor at this gas | $0.263717 | $0.2537165957 + $0.01 = $0.2637165957, rounded to 6 decimals $0.263717 | PASS |

The fresh read still shows the rule as gas cost plus one cent. The floor moved
from $0.136423 to $0.263717 only because the spot gas price rose from
0.069202411 gwei to 0.139000243 gwei; the one cent margin did not change.

## Every hard number in root AGENTS.md

Table rows cite the file and line read on 2026-12-19 between 08:19:41 and
08:28:56 PST. `AGENTS.md` was read at 08:19:41 PST. Source code and data files
were read between 08:20 and 08:23 PST. The fresh chain values are from the
08:22:13 to 08:22:14 PST read above. The recorded gas values are from the
07:35:59 PST read above, checked at 08:23 PST.

| # | Number in AGENTS.md | AGENTS.md line | Source (file and line, or read) | Value at source | Result |
| ---: | --- | ---: | --- | --- | --- |
| 1 | Handoff kit 1.2.1 | 3 | `.agents/handoff.mjs:30` `KIT_VERSION = '1.2.1'` | 1.2.1 | PASS |
| 2 | m122 decision time 2026-12-17 22:29 PT | 64 | `src/profit-floor.ts:5`, `src/min-profit-bps.ts:17` comments | 2026-12-17 22:29 PT | PASS |
| 3 | Make 1 cent | 65 | `policy.json:6` 0.01, `src/profit-floor.ts:17` 0.01 | 1 cent = 0.01 USD | PASS |
| 4 | `minProfitOverGasUsd` defaults to 0.01 USD | 67 | `policy.json:6` 0.01; `src/profit-floor.ts:17` 0.01 | 0.01 | PASS |
| 5 | Env override `MIN_PROFIT_OVER_GAS_USD` | 67-68 | `src/policy.ts:202-207` | name and override exist | PASS |
| 6 | `setMinProfitBps(1)` (1 bps) | 70 | `src/min-profit-bps.ts:29,41-50`; `src/config.ts:529` | 1 bps | PASS |
| 7 | 0 disables the on-chain positive-profit check | 70-71 | `src/min-profit-bps.ts:10-12,48` | setter accepts 0, owner step refuses 0, comment says 0 disables the guard | PASS |
| 8 | One formula used by policy, sizing, fee bid, tip share, bundle, payout and replay | 68-69 | 9 imports listed in the Profit floor rule section | `src/profit-floor.ts` imported by all nine modules | PASS |
| 9 | Chain id **1** | 88, 90, 94 | `src/chains.ts:33` `ETHEREUM_CHAIN_ID = 1` | 1 | PASS |
| 10 | Chain id 8453, Base default, and 1 accepted | 88 | `src/chains.ts:32,33`; `src/config.ts:599-600` | 8453, 1, Base default | PASS |
| 11 | Mainnet contract `0xeD36Fb8eb38804bf3E9685aeEc9190E36BDeC0Fa` | 89, 94 | `src/chains.ts:168`, `src/finish-plan.mjs:9`, `src/min-profit-bps.ts:26`, `spec/keeper.spec.json:61`, fresh read | same | PASS |
| 12 | Older Base v4 contract `0xb157626af1AFC4438222895540Fad665D97C807d` | 89 | `src/chains.ts:144`, `src/config.ts:181`, `data/executor-deployment.json:3`, `spec/keeper.spec.json:48` | same | PASS |
| 13 | Mainnet phone RPC `https://ethereum-rpc.publicnode.com` first, then `https://rpc.flashbots.net` | 90 | `src/phone-command.ts:22` `MAINNET_KEEPER_ENV.RPC_URL` | same two URLs in order | PASS |
| 14 | Head socket `wss://eth.drpc.org` | 90 | `src/phone-command.ts:23` `WS_RPC_URL` | `wss://eth.drpc.org` | PASS |
| 15 | Chain 1 defaults list Tenderly, dRPC, Flashbots, publicnode, Blocktailor | 90 | `src/chains.ts:177-178` `rpcUrl` | `mainnet.gateway.tenderly.co`, `eth.drpc.org`, `rpc.flashbots.net`, `ethereum-rpc.publicnode.com`, `eth.blocktailor.com` in that order | PASS |
| 16 | No explicit `WS_RPC_URL` derives the head socket from the first entry | 90 | `src/config.ts:274-292` `resolveRpcEndpoints`; test derived value | `wss://mainnet.gateway.tenderly.co` from Tenderly first | PASS |
| 17 | Base default lists Blockmachine, dRPC, Tatum, Blockreq, Tenderly, publicnode, Daybreak | 90 | `src/config.ts:169-170,235` `DEFAULT_RPC_URL` | 7 hosts in that order | PASS |
| 18 | Four facts never to get wrong | 84 | `AGENTS.md:86-91` table | 4 rows: Chain, Contract, RPC, Secrets | PASS |
| 19 | Deployed 2026-12-13 at block 26,624,213 | 94 | `src/chains.ts:166` comment; `spec/keeper.spec.json:64-65`; `docs/verification/check-source.mjs:23` `DEPLOY_BLOCK = 26624213n` | 2026-12-13, block 26,624,213 | PASS |
| 20 | Cold owner `0xbdf5…407a` | 95 | `src/finish-plan.mjs:10`; `src/min-profit-bps.ts:20`; `src/phone-command.ts:27`; fresh `owner()` | `0xbdf5cC5F73e81E5BE2d495f04BAc1A864372407a` | PASS |
| 21 | Operator `0x7e0E77002DDb8482707086F9e3d97c8F9cd1350f` | 95 | `src/phone-command.ts:28,34`; `src/finish-plan.mjs:11`; fresh `operator()` | same | PASS |
| 22 | 7,678 bytes | 96 | `spec/keeper.spec.json:67` `codeBytes` 7678; `data/executor-deployment.json:5` `codeBytes` 7678; fresh `eth_getCode` 7,678 bytes | 7,678 | PASS |
| 23 | Unpaused | 96 | `spec/keeper.spec.json:71` note; fresh `paused()` false | unpaused | PASS |
| 24 | `minProfitBps` 10 | 96 | `spec/keeper.spec.json:68` mainnet `floorBps` 10; fresh `minProfitBps()` 10 | 10 | PASS |
| 25 | Owner floor target 1 bps | 97 | `src/min-profit-bps.ts:29`; `src/config.ts:529` | 1 bps | PASS |
| 26 | Eight resolve loop steps | 161 | `AGENTS.md:163-186` numbered list; test counts 8 | 8 | PASS |
| 27 | TypeScript strictness, 3 configs | 198 | `tsconfig.json`, `tsconfig.scripts.json`, `tsconfig.tests.json`; test counts 3 | 3 | PASS |
| 28 | Advanced troubleshooting, five phases | 203 | `docs/TROUBLESHOOTING.md` Phase 1 to Phase 5 headings; test counts 5 | 5 | PASS |
| 29 | One batched oracle price read | 209 | `src/oracle-batch.ts:8-12,56,94,141`; one Multicall3 `eth_call`, `calls: 1` | one request | PASS |
| 30 | Tip shelf from one `eth_feeHistory` | 210 | `src/tip-shelf.ts:243,256,307`; one request | one request | PASS |
| 31 | Two-block landing | 214 | `src/landing.ts:27-28` `LANDING_BLOCK_LIMIT = 2` | 2 blocks | PASS |
| 32 | Report every 100 executions | 216 | `src/roll.ts:25` `ROLL_EVERY = 100` | 100 | PASS |
| 33 | Dry-run executor: one plan, eight refusals | 221 | `src/executor.ts:31-40` `RefusalCode` union, test counts 8 members | 8 named refusals; top comment groups them into 7 numbered steps because `amount_bad` and `over_cap` share step 4 | PASS |
| 34 | Self-repair: five rules | 223 | `src/self-repair.ts:30-39` `REPAIR_RULES` 5 entries | 5 | PASS |
| 35 | Round awareness: 125 ms on Arbitrum | 227 | `src/rounds.ts:25-32` 250 ms / 2 = 125 ms | 125 ms | PASS |
| 36 | Round awareness: one block on Base | 227 | `src/rounds.ts:57-58` returns `BASE_BLOCK_MS`; `src/competition.ts:31` `BASE_BLOCK_MS = 2_000`; test checks one block | one block | PASS |
| 37 | Keeper webhook: ten report-only events | 228 | `src/webhook.ts:28-40` `KEEPER_EVENT_KINDS` has 11 entries; `docs/WEBHOOKS.md:82` says eleven events; the event table has 11 rows | 11 | FAIL then fixed: `AGENTS.md:228` changed to eleven; `criticality.json:1103`, `docs/CRITICALITY.md:204` and `docs/NAMES.md:582` updated by sync | 
| 38 | Push lane: one socket | 230 | `src/triggers.ts:800,1014` one subscription, one topic filter; test checks `one socket` | 1 socket | PASS |
| 39 | Push lane: five Pool events | 230 | `src/push-lane.ts:32` `POOL_EVENTS` 5 entries | 5 | PASS |
| 40 | Phone finish: 0.005 ETH (`MIN_SIGNER_ETH` floor) | 234 | `src/finish-plan.mjs:20-22` `'0.005'`, 5,000,000,000,000,000 wei; `src/phone-command.ts:135-140` `signerFloorWei`; `src/config.ts:723`; `src/chains.ts:183` | 0.005 ETH | PASS |
| 41 | Safety rule ids R1, R3, R2, R4, R7 | 56-63 | `docs/skills/rule-tests.json` rules; `tests/rule-gate.test.ts` AGENTS policy mirror | each id mapped | PASS |
| 42 | Two honest exits and no third | 260 | `AGENTS.md:260-265` prose only, no code constant | two exits | PASS (prose rule) |
| 43 | Shared by all six repos | 274 | `docs/skills/CLOUD-RESOURCES.md` title says one list for every repo; no code constant or count in this repository | six repos | PASS (external scope statement) |

Prose counts without a code constant that were read and left unchanged: "once
per clone" (line 9), "take one item and only one" (line 15), "one handoff entry"
(line 21), "one command, one exit code" (line 104), "one H1 first" (line 241),
"one item" in the definition of done, and the per-commit handoff rules. They are
operating instructions, not constants with a code owner, so the drift test does
not compare them.

## The drift test

`tests/agents-md-numbers.test.ts` reads `AGENTS.md`, `policy.json`,
`spec/keeper.spec.json`, `data/executor-deployment.json`, the gas read section
of [docs/profit/mainnet-gap-2026-12-19.md](../profit/mainnet-gap-2026-12-19.md),
and the code constants above. It fails when either side moves:

- a changed code constant, for example `DEFAULT_MIN_PROFIT_OVER_GAS_USD` or a
  contract address, no longer matches the number captured from `AGENTS.md`;
- a changed document number, for example the webhook event count or a cost line
  in the measured gas read, no longer matches the code or the recomputed
  arithmetic.

The profit floor part recomputes gas cost and floor from the recorded spot gas
price, ETH/USD price, and gas units, then requires the floor to equal gas cost
plus the policy margin to 6 decimals. It also checks that the policy margin,
`DEFAULT_MIN_PROFIT_OVER_GAS_USD`, `DEFAULT_PROFIT_FLOOR_BPS`,
`TARGET_MIN_PROFIT_BPS`, and the AGENTS.md 0.01 / 1 cent / 1 bps numbers agree.

The test was added to `criticality.json` with tier 3 and kind `test`, and
`npm run criticality:sync` and `npm run layout:sync` refreshed
`docs/CRITICALITY.md` and `docs/NAMES.md`.

## Red proofs

All three breaks ran in the scratch copy `/tmp/m172-redproof` (working tree
copy, `node_modules` symlinked, no git history needed). Before each break the
focused baseline passed 1 test, 1 pass, 0 fail. Every file was restored and its
sha256 matched the working tree.

| Drift side | Break | Time (California) | Red output | Restore |
| --- | --- | --- | --- | --- |
| Code constant | Changed `DEFAULT_MIN_PROFIT_OVER_GAS_USD = 0.01;` to `= 0.02;` in scratch `src/profit-floor.ts` | 2026-12-19 08:28:52 PST | exit 1, 0 pass, 1 fail, `AssertionError: Expected values to be strictly equal: actual 0.01, expected 0.02` | sha256 matched; green 1 pass, 0 fail at 08:28:56 PST |
| AGENTS.md number | Changed `eleven report-only events` back to `ten report-only events` in scratch `AGENTS.md` | 2026-12-19 08:28:53 PST | exit 1, 0 pass, 1 fail, `AssertionError: Expected values to be strictly equal: actual 10, expected 11` | sha256 matched; green 1 pass, 0 fail at 08:28:56 PST |
| Measured gas read number | Changed section 6 floor `**$0.136423**` to `**$0.136424**` in scratch `docs/profit/mainnet-gap-2026-12-19.md` | 2026-12-19 08:28:54 PST | exit 1, 0 pass, 1 fail, `AssertionError: Expected values to be strictly equal: actual 0.136424, expected 0.136423` | sha256 matched; green 1 pass, 0 fail at 08:28:56 PST |

## Result

- Profit floor rule: PASS. The code uses gas cost plus 0.01 USD, the policy
  default is 0.01 USD, the owner target is 1 bps, and the latest measured gas
  read ($0.126423 gas cost, $0.136423 floor) matches the rule to 6 decimals.
- Every hard number in root `AGENTS.md`: 42 rows pass, 1 row failed and was
  fixed (webhook event count 10 to 11). The final tree has all checked numbers
  in agreement.
- The fresh chain read at 08:22:13 to 08:22:14 PST confirms the contract facts
  (7,678 bytes, owner, operator, unpaused, `minProfitBps` 10) and the floor
  rule at the current gas price (gas $0.253717, floor $0.263717).
- No money path or floor value was changed. The only code change is the new
  drift test; the only corrected number is the webhook event count in
  `AGENTS.md` and the sync-generated copies of the same sentence.

## Rebase note: unrelated R1 failure from the m165 audit doc

Rebasing on current main put the commit `c0a401b` (m168) and `9c0ca7b` (m165)
under this work. The full `npm run verify` at 2026-12-19 08:42:38 PST ran 1847
unit tests with 1846 pass and 1 fail: `tests/rule-gate.test.ts` R1 reported
`docs/audit/m165-deploy-check-verify-2026-12-19.md: a keyed endpoint URL`.
Line 103 of that m165 document carried a literal synthetic watch link with a
`token=` query value. This is not an `AGENTS.md` number and the value is not a
real secret, but R1 refuses the literal shape in any tracked file. Line 103 was
changed to name the URL, the query key and the synthetic token separately from
parts. No hard number in `AGENTS.md`, no code and no money path was changed by
this fix. The full verify rerun on the rebased tree is recorded in the handoff
note.
