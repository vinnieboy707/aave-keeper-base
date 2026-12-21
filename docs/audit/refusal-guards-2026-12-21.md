# Money send refusal guards audit (2026-12-21)

[← docs map](../INDEX.md)

Reviewer: Freebuff for Chenzo (m244). This is a read-only audit. No transaction
was signed or sent, no key or secret value was read, and no policy, cap or floor
value was changed. The audit was made from branch
`freebuff/e28858df085837b27b42784e` at remote head `defa5ef` plus the claim
commit `078aa71`. The audit file was written 2026-12-21.

The audit covers each requirement as stated: (1) missing or zero profit floor
stops the send, with no fallback to zero or a lower default; (2) missing or zero
cap stops the send, and a size above the cap stops the send; (3) missing signer
key or owner/operator address stops the send before any RPC write call; (4)
missing gas balance or gas floor stops the send; (5) wrong chain id stops the
send; (6) each refusal is loud, with a clear error, a non-zero exit and a log
row; (7) any missing guard is a finding with the smallest fix.

Status keys: **PASS** (guard exists and refuses), **PARTIAL** (some cases pass,
named cases fail), **FAIL** (named case does not refuse), **N/A** (the guard has
no meaning on that path, with the reason given), **NOT TESTED** (guard exists
but no test would fail if it were removed).

## 1. Send path inventory

| ID | Send path | Entry and broadcast call | Default mode | Scope |
| --- | --- | --- | --- | --- |
| A | Keeper live, simulated flash | `src/keeper.ts:2004` `actOn` → `src/execute.ts:95` `act` → `actFlash` → `writeContract` `src/execute.ts:314`; approve `:434`; direct swap `:491` | dry run unless `--live` / `DRY_RUN=false` | real network |
| B | Keeper live, armed pre-signed | `src/keeper.ts:2286` → `preSendPreparedGuard` `:2326` → `sendRawTransaction` `:2344`; signing `src/prepared.ts:264` | dry run unless live | real network |
| C | Keeper live, bundle relay | `src/keeper.ts:1811` `sendBundle` → `guardedSubmit` `:1893`; payment signature `:1861`; relay post after passing preflight | off by default (`BUNDLE_SEND=false`, `src/config.ts:786`) | real network |
| D | Owner sets contract floor | `scripts/set-min-profit-bps.ts:182` `sendTransaction` | dry run; sends only with `--confirm` (`:54`) | real network |
| E | Owner rotates operator | `scripts/set-operator.ts:149` `writeContract` | **sends by default**; `--dry-run` is opt-in (`:55`) | real network |
| F | Owner allows swap paths | `scripts/allow-paths.ts:235` `writeContract` | **sends by default**; `--dry-run` is opt-in (`:62`) | real network |
| G | Owner rescues tokens | `scripts/rescue-tokens.ts:188` `sendTransaction` | dry run unless `--confirm` (`:64`) | real network |
| H | Sweep profits to owner | `scripts/sweep.ts:152` `writeContract`, `:168` `sendTransaction` | dry run unless `--confirm` (`:50`) | real network |
| I | Contract deploy | `scripts/deploy.ts:285` `deployContract` | preflight only; sends only with `--confirm` (`:74`) | real network |
| J | Owner funds operator | `scripts/finish-mainnet.ts:276` `sendTransaction` | dry run unless `LIVE=1`; `DRY_RUN=1` wins (`src/phone-finish.ts:121-124`) | real network |
| K | Phone live launch | `scripts/keeper-command.ts:514` `launchKeeper('live')` after readiness and floor gate `:482-514` | starts dry keeper by default (`src/phone-command.ts:104`) | spawns A/B/C |
| L | Dry-run executor | `scripts/executor.ts:130-135` prints a plan; `src/executor.ts` has no signer or send | plan only | cannot broadcast |
| M | 1inch client | `scripts/oneinch.ts:94-103` reads only | read only | cannot broadcast |
| N | Local fork tools | `scripts/fork-mainnet.ts:396`, `scripts/rehearse-first-send.ts:516` to `127.0.0.1` anvil | local only | cannot move real funds |
| O | Route planner and encoder | `src/route-plan.ts:157`, `src/route-encode.ts:149` | pure build | cannot broadcast |

`src/executor.ts:1-15` and its test `tests/executor.test.ts:187` ("the module
exports nothing that can sign or broadcast") prove path L cannot send.
`tests/oneinch.test.ts:300` proves path M has no sign or send.

## 2. Guard matrix

### A. Keeper live, simulated flash (`src/keeper.ts` → `src/execute.ts`)

| # | Requirement | Result | Evidence |
| --- | --- | --- | --- |
| 1 | Missing/zero profit floor refuses | **PARTIAL** | Missing `minProfitOverGasUsd` fails policy load (`src/policy.ts:130`, `:162`); floor checked in `evaluate` `src/policy.ts:404-414`, `gas-bid.ts:165-176`, `requirePricedBid` `src/execute.ts:74-80`, `:288`, `:376`, `:480`. **FAIL:** zero margin is accepted (`src/policy.ts:162`, `:202-206`) and `minProfitUnits` returns `0n` (`src/prepared.ts:104-105`). **FAIL:** zero contract floor is adopted (`src/keeper.ts:644-656`, `:3105-3109`). See F1, F2 |
| 2 | Missing/zero cap or oversize refuses | **PASS** | Policy minima: `src/policy.ts:159-161`, `:199-201`; size guard `src/market.ts:297-311` called `src/execute.ts:236`; caps at `src/execute.ts:104`, `:293-297`, `:381-385`, `src/caps.ts:92-126` |
| 3 | Missing key or owner/operator refuses before write | **PARTIAL** | Startup refuses live without key (`src/config.ts:695-699`, `src/index.ts:95-105`); live separation requires owner and operator (`src/signer.ts:505-534`, `src/index.ts:100-110`); per-send operator proof `src/bundle-preflight.ts:163-176` called `src/execute.ts:301-316`. **FAIL:** exported `act(..., send=true)` with no wallet returns `undefined` and logs dry run (`src/execute.ts:226-228`, `:346-348`). See F3 |
| 4 | Missing gas balance or gas floor refuses | **PARTIAL** | Balance and cost are required (`src/bundle-preflight.ts:185-200`); no-priced-bid refuses (`src/execute.ts:74-80`); bid reserve in keeper (`src/keeper.ts:2584`, `src/gas-bid.ts:112-127`). **FAIL:** `preSendGuard` calls in `src/execute.ts:301`, `:414`, `:475` pass no `reserveWei`; `MIN_SIGNER_ETH=0` accepted (`src/config.ts:777`). See F5 |
| 5 | Wrong chain id refuses | **PASS** | Startup `src/index.ts:126-127`; per-send `src/bundle-preflight.ts:140-145` called `src/execute.ts:302`, `:414-416`, `:475-478` |
| 6 | Refusal is loud: error, non-zero exit, log row | **PASS with gaps** | Startup throws → fatal handler audits and exits 1 (`src/index.ts:487-499`, `src/fatal.ts:87-120`); skips audited (`src/keeper.ts:2030-2050`, `:2245-2260`); refused attempts filed (`src/keeper.ts:945-970`); pre-send refusal throws `src/bundle-preflight.ts:302-306` and is caught in `src/keeper.ts:2265-2268`. Gap F4 is on path B |
| 7 | Findings | — | F1, F2, F3, F4, F5, F6, F7 |

### B. Keeper live, armed pre-signed (`src/keeper.ts:2286-2379`)

| # | Result | Evidence |
| --- | --- | --- |
| 1 | **PARTIAL** | Same policy and contract-floor gaps as A (F1, F2). The floor is checked before signing: `authorizedLiquidation` `src/caps.ts:175-181`, `signLiquidation` `src/prepared.ts:229-274` |
| 2 | **PASS** | `checkCaps` against signed gas at `src/keeper.ts:2245-2250`; signing boundary `src/caps.ts:175-181`; caps at `src/keeper.ts:2608` |
| 3 | **PASS** | `preSendPreparedGuard` requires contract and operator match (`src/bundle-preflight.ts:325-344`); chain/signature check `src/prepared.ts:243-247`; `FLASH_LIQUIDATOR` missing refused `src/bundle-preflight.ts:328-332` |
| 4 | **PARTIAL** | Operator balance read and reserve enforced before the bid (`src/keeper.ts:2507-2527`, `:2584`, `src/gas-bid.ts:112-127`) and at preflight (`src/bundle-preflight.ts:185-200`). **FAIL:** `preSendPreparedGuard` passes no `reserveWei` (`src/bundle-preflight.ts:334-346`), and `MIN_SIGNER_ETH=0` is accepted (`src/config.ts:777`). See F5 |
| 5 | **PASS** | `src/bundle-preflight.ts:140-145` called via `src/keeper.ts:2327`; signing guard `src/prepared.ts:243-247` |
| 6 | **PARTIAL** | Cap skip audited (`src/keeper.ts:2245-2260`). **FAIL:** rejection of the armed send is caught with only `log.warn` and no audit/attempt row (`src/keeper.ts:2370-2379`), then `broadcast` files no armed attempt row (`src/keeper.ts:2274-2278`). See F4 |
| 7 | Findings | F1, F2, F4, F5, F7 |

### C. Keeper live, bundle relay (`src/keeper.ts:1811-1999`)

| # | Result | Evidence |
| --- | --- | --- |
| 1 | **PARTIAL** | `bundleBid` requires a floor (`src/bundle.ts:181-190`) from `requiredNetProfitUsd` (`src/keeper.ts:1840-1846`). **FAIL:** zero policy margin and zero contract floor as A (F1, F2). Reserved `floorUsd` is not validated at runtime (`src/bundle.ts:181`; F7) |
| 2 | **PARTIAL** | Bid ceiling is a refusal (`src/bundle.ts:160-170`); debt cap checked at `src/keeper.ts:2245-2250`. **FAIL:** the pre-check uses `fee.worstCaseGasUsd + l1Usd` (`src/keeper.ts:2245-2249`) but the bundle spends `prepared.bid.worstCaseGasUsd + bid.bidUsd + paymentGasUsd` (`src/keeper.ts:1983`, `:1997`). See F6 |
| 3 | **PASS** | Wallet required `src/keeper.ts:1850-1851`; preflight contract/operator/nonce/simulation before post `src/keeper.ts:1893-1913`, `src/bundle-preflight.ts:325-360` |
| 4 | **PASS** | `bundleCostWei` + `reserveWei: cfg.minSignerEthWei` in preflight (`src/keeper.ts:1889-1895`, `src/bundle.ts:370-377`, `src/bundle-preflight.ts:185-200`) |
| 5 | **PASS** | `expectedChainId: cfg.chainId` `src/keeper.ts:1894`; chain check `src/bundle-preflight.ts:140-145`; payment chain id `src/keeper.ts:1867` |
| 6 | **PASS** | Refusal writes a `bundle` audit row with code and checks, then throws (`src/keeper.ts:1915-1953`); relay errors are recorded (`src/bundle.ts:300-322`) |
| 7 | Findings | F1, F2, F6, F7 |

### D–K. Script paths that can broadcast

Common helpers for owner scripts: `chainRefusal` `src/allow-paths.ts:165-172`,
`keyRefusals` `:178-196`, `gasRefusal` `:199-208`, `readPinnedFees` and
`readBalanceLoudly` in `src/send-fees.ts`. Common exit path: each script's
`main().catch` prints the error and sets `process.exitCode = 1`.

| Path | 1 floor | 2 cap | 3 key/role | 4 gas/floor | 5 chain | 6 loud | Findings |
| --- | --- | --- | --- | --- | --- | --- | --- |
| D `set-min-profit-bps.ts` | PASS: `setMinProfitBpsCall` refuses 0 (`src/min-profit-bps.ts:52-62`, call `scripts/set-min-profit-bps.ts:140`) | N/A: one fixed owner call, no amount; **no USD gas cap** (F8) | PASS: owner-only resolver `:115-136`, cold owner lock `:134-138` | PASS balance `:164-174`; no named gas floor | PASS `:47-50`, `:67-75`, `:105` | PARTIAL: error + exit 1 `:205-208`; no log row (F9) | F8, F9 |
| E `set-operator.ts` | N/A: role change, not a trade | N/A: one fixed call; **no USD gas cap** (F8). **FAIL: sends by default** `:55`, `:149` (F10) | PASS: owner resolver `:100-112`; new-operator refusals `:122-127`; **wrong action name in key refusal** `:111` (F11) | PASS balance `:130-141`; no named gas floor | PASS `:70-73` | PARTIAL: error + exit 1 `:184-187`; no log row (F9) | F8, F9, F10, F11 |
| F `allow-paths.ts` | N/A: owner allowlist update, not a trade | N/A: one call per pending path; **no USD gas cap** (F8). **FAIL: sends by default** `:62`, `:230-235` (F12) | PASS owner resolver `:168-184`, owner read `:99-103` | PASS total balance `:191`, `:227-228`; no named gas floor | PASS `:81-84` | PARTIAL: error + exit 1 `:267-270`; no log row (F9) | F8, F9, F12 |
| G `rescue-tokens.ts` | N/A: owner rescue to cold owner, not a trade | PASS destination locked `:66-67`, `src/owner-rescue.ts:36-49`; non-zero amount `src/owner-rescue.ts:67-91`; **no USD gas cap** (F8) | PASS owner-only `:86-99`, action name `:102` | PASS balance `:164-173`; no named gas floor | PASS `:75-78` | PARTIAL: error + exit 1 `:225-228`; no log row (F9) | F8, F9 |
| H `sweep.ts` | N/A: moves profits to cold owner, not a trade | PASS destination is owner-only `src/sweep.ts:25-49`; **FAIL: `--keep 0` accepted** `:73` (F13) | PASS keeper signer `:59-66`, owner-only destination | **PARTIAL:** balance vs gas + keep `:137-138`; a zero reserve leaves 0 ETH (F13) | **FAIL:** hardcodes Base `:60`, `:63`, `:148`; ignores `cfg.chainId` (F14) | PARTIAL: error + exit 1 `:186-189`; no log row (F9) | F8, F9, F13, F14 |
| I `deploy.ts` | PASS: constructor floor fixed `DEFAULT_PROFIT_FLOOR_BPS` = 1 (`scripts/deploy.ts:75`, `src/chains.ts:363-381`, readback `scripts/deploy.ts:340-342`) | PASS: cost and chain floor `scripts/deploy.ts:252-278`, `src/chains.ts:392-409` | PASS: deploy key required `:118-125`; owner and operator roles `src/deploy-roles.ts` via `scripts/deploy.ts:135-146`; deployer and contract signer `:174-187` | PASS: balance and gas floor `src/chains.ts:392-409`, read `scripts/deploy.ts:215`, `:263-278` | PASS `src/chains.ts:450-487` (`chainIdRefusal`), `:119-124` | PARTIAL: error + exit 1 `:368-371`; no log row (F9) | F9 |
| J `finish-mainnet.ts` | N/A: owner funds operator gas, not a trade | PASS: cap 0.005 ETH `src/finish-plan.mjs:76-84`, `src/phone-finish.ts:431-449` | PASS: owner key and operator key identity `src/phone-finish.ts:362-400`, `:577-584` | PASS: owner covers send + gas and exact shortfall `src/phone-finish.ts:431-449` | PASS: chain 1 identity before funding `src/phone-finish.ts:210-231`, `:423` | PARTIAL: prints error + exit 1 `scripts/finish-mainnet.ts:373-376`; no log row (F9) | F9 |
| K `keeper-command.ts` live | Delegated to A/B/C startup | Delegated | PASS: readiness PASS 40/40 and operator balance floor before launch `:482-514` | PASS floor `:493-504`, `tests/keeper-command.test.ts:668` | Startup check in keeper `src/index.ts:126-127` | PASS: error + exit 1 `:725-732`; keeper log | none |

### L, M, N, O. Plan-only, read-only and local-only paths

| Path | Can broadcast? | Guards present | Findings |
| --- | --- | --- | --- |
| L `src/executor.ts`, `scripts/executor.ts` | No (`tests/executor.test.ts:187`) | Chain `src/executor.ts:234-241`; amount and cap `:260-268`; destination `:275-285`; headroom and balance `:287-315`; checksum and contract `:214-258`; loud print and exit 1 `scripts/executor.ts:130-135`; no audit row | F15: `maxTradeUsd` missing is not validated (`:260-268`); zero `eth_gasPrice` passes the balance check (`:293-315`); refusals write no log row |
| M `src/oneinch.ts`, `scripts/oneinch.ts` | No (`src/oneinch.ts:208-213`, `tests/oneinch.test.ts:300`) | Blank key refused `:117-125`, `:152-158`; chain allowlist `:128-136`; error and exit 1 `scripts/oneinch.ts:94-103` | none in scope |
| N `scripts/fork-mainnet.ts` | No, local anvil `127.0.0.1` (`:72-73`, `:396`) | Fork URL, chain 1, contract reads, allowed path, receipt, `Liquidated`, owner paid, empty contract, `profit > 0` and `net > 0` (`:64-69`, `:160-165`, `:295-303`, `:403-466`) | F17: net check is `> 0` only, no `gas + policy margin` floor (`:466`) |
| N `scripts/rehearse-first-send.ts` + `src/first-send-rehearsal.ts` | No, local anvil (``src/first-send-rehearsal.ts:200-217``) | Local URL, chain 1, readiness, contract, path, simulation, receipt, `Liquidated`, owner paid, empty contract, profit > 0, margin read and `NET_BELOW_FLOOR` (`:218-350`, `:430-470`) | F18: zero margin accepted (`:451-453`); no log row |
| O `src/route-plan.ts`, `src/route-encode.ts` | No, pure builders | Cost gate `src/route-plan.ts:91-115`; gas cap `:172-179`; provider ranking `:181-189`; no signer or client | F16: missing `floorBps` yields `NaN` and passes the floor gate (`:93-96`); missing `maxGasUsd` passes the cap (`:172-179`); encoder accepts zero `amount`, `minOut`, `minProfitUsd` (`src/route-encode.ts:149-176`) |

## 3. Findings

Each finding names the file and line, why it fails the requirement, and the
smallest fix. None of these values or files was changed by this audit.

| ID | File and line | What fails | Smallest fix |
| --- | --- | --- | --- |
| F1 | `src/policy.ts:162`, `src/policy.ts:202-206`; `src/prepared.ts:104-105`; `src/profit-floor.ts:25-41` | Zero dollar margin is accepted (`minProfitOverGasUsd` minimum is 0), so the floor can equal gas cost and `minProfitUnits` returns `0n`. Requirement 1 says a zero profit floor must stop the send | Require `minProfitOverGasUsd > 0` in `loadPolicy` and in `capFromEnv`; make `minProfitUnits` throw when the live floor is zero. Update the test `tests/execute.test.ts:62` that currently pins zero |
| F2 | `src/config.ts:661-668`; `src/keeper.ts:644-656`, `src/keeper.ts:3105-3109`; `src/market.ts:558-562`; `src/readiness.ts:111-118` | `PROFIT_FLOOR_BPS=0` is accepted, and a chain `minProfitBps()` of 0 is adopted at startup and refresh. Zero disables the on-chain positive-profit check (`src/min-profit-bps.ts:7-14`) | Refuse `bps < 1` in `profitFloorBpsFromEnv` and `setProfitFloor`; in live mode throw when the chain floor is 0 at `src/keeper.ts:644` and `:3105`. Add tests |
| F3 | `src/execute.ts:226-228`, `src/execute.ts:346-348` | `act()` with `send=true` and no wallet returns `undefined` and logs `[dry run]`, so a live refusal looks like a dry run and no error is raised. Requirement 3 says a missing signer key must stop the send loudly | Inside the `wallet === undefined` block add `if (send) throw new Error('send refused (wallet): no signer key, nothing was signed');` and keep the info log for dry run only. Add a test |
| F4 | `src/keeper.ts:2370-2379` (with `src/keeper.ts:2274-2278`) | A rejected armed raw send is caught with only `log.warn` and returns `undefined`; `broadcast` files a refused attempt only for `via === 'simulated'`. Requirement 6 needs a log row for each refusal | In the catch, call `appendAudit({ event: 'refused', rule: 'armed_send', user, reason })` and `fileRefusedAttempt(best, 'armed_send', reason)` before returning `undefined`. Add a ledger test |
| F5 | `src/execute.ts:301-316`, `:414-428`, `:475-484`; `src/bundle-preflight.ts:334-346`; `src/config.ts:777` | The pre-send gas check enforces only balance ≥ gas cost; `reserveWei` is not passed on these calls, and `MIN_SIGNER_ETH=0` is accepted. A send can leave zero ETH and there is no gas floor | Pass `reserveWei: cfg.minSignerEthWei` in those three `preSendGuard` calls and in `preSendPreparedGuard`; refuse `MIN_SIGNER_ETH <= 0` in `loadConfig`. Add tests |
| F6 | `src/keeper.ts:2245-2249` against `src/keeper.ts:1983`, `:1997` | Bundle cap pre-check uses only `fee.worstCaseGasUsd + l1Usd`; the bundle also spends `bid.bidUsd + paymentGasUsd`, so a bundle can pass `maxGasUsd` / `maxDailyGasUsd` and exceed it | In `broadcast` when `cfg.bundleSend`, pass the bundle cost (`prepared.bid.worstCaseGasUsd + bid.bidUsd + paymentGasUsd + l1Usd`) to `checkCaps`, or run `checkCaps` inside `sendBundle` with the same numbers. Add a test |
| F7 | `src/bundle.ts:181` | `bundleBid` compares against `floorUsd` without checking it is finite and non-negative; a runtime `undefined` or `NaN` makes the floor check pass. In-tree caller passes `requiredNetProfitUsd` so it is not reachable today | Add `if (!Number.isFinite(input.floorUsd) || input.floorUsd < 0) return { ok: false, rule: 'below-floor', reason: ... }`. Add a test |
| F8 | `scripts/set-min-profit-bps.ts:164-174`; `scripts/set-operator.ts:130-141`; `scripts/allow-paths.ts:191`, `:227-228`; `scripts/rescue-tokens.ts:164-173` | Owner calls have no USD spend cap; the only ceiling is the signer balance. Requirement 2 asks for a cap on each send path | Refuse when `gasCostAtMaxFee` exceeds a named ceiling (for example `policy.maxGasUsd`, or a fixed owner-call ceiling), with a clear error. Add helper tests |
| F9 | `scripts/set-min-profit-bps.ts:205-208`; `scripts/set-operator.ts:184-187`; `scripts/allow-paths.ts:267-270`; `scripts/rescue-tokens.ts:225-228`; `scripts/sweep.ts:186-189`; `scripts/deploy.ts:368-371`; `scripts/finish-mainnet.ts:373-376`; `scripts/executor.ts:130-135` | Refusals print to stderr and set exit 1, but write no audit or log row. Requirement 6 asks for a log row | Add one `appendAudit({ event: 'refusal', script, error })` call in each `main().catch`, or route through a shared helper. Add a test for the helper |
| F10 | `scripts/set-operator.ts:55`, `:149`; `src/phone-command.ts:81-88`; `scripts/keeper-command.ts:555-567` | `set-operator.ts` sends unless `--dry-run` is given; `DRY_RUN=true` is ignored. `keeper rotate-operator` does not pass `--confirm` and defaults to `dryRun: false`, so it sends by default. `DRY_RUN` stays the default rule is broken here | Make `const dryRun = !process.argv.includes('--confirm') || process.env.DRY_RUN === 'true';` or require `--confirm`, and make `keeper rotate-operator` default to dry unless `--send` is passed. Update tests |
| F11 | `scripts/set-operator.ts:111`; `src/allow-paths.ts:184-187` | `keyRefusals` is called without `action`, so the refusal says `setPathAllowed is owner-only` during an operator rotation | Pass `action: 'setOperator'` and update the expected text in `tests/operator-rotation.test.ts:203` |
| F12 | `scripts/allow-paths.ts:62`, `:230-235`; `src/phone-command.ts:81-88`; `scripts/keeper-command.ts:568-575` | `allow-paths.ts` sends unless `--dry-run` is given; `DRY_RUN=true` is ignored. `keeper allow-paths` defaults to sending | Same fix as F10: require `--confirm` (or honor `DRY_RUN !== 'false'`) and default the keeper command to dry |
| F13 | `scripts/sweep.ts:73`; `src/sweep.ts:86-99` | `--keep 0` or `SWEEP_KEEP_ETH=0` is accepted; `sweepGasRefusal` only needs `balance >= gasCost + keep`, so the reserve can be zero and the keeper can be left with no ETH. The file's own rule is to keep a gas reserve | After parsing, refuse `keepWei <= 0n` with a clear error. Add a test |
| F14 | `scripts/sweep.ts:60`, `:63`, `:148` | Sweep hardcodes Base (`chain: base`) and only checks the RPC is chain 8453; it ignores `cfg.chainId`. With `CHAIN_ID=1` and a Base RPC it would use the chain-1 `cfg.poolAddress` on chain 8453 | Use `chainEntry(cfg.chainId)` and refuse unless `cfg.chainId === 8453 && chainId === cfg.chainId`, or check `chainId !== cfg.chainId`. Add a source test |
| F15 | `src/executor.ts:260-268`, `:293-315`; `scripts/executor.ts:130-135` | Plan-only path: missing `maxTradeUsd` makes `amountUsd8 > undefined` false; zero `eth_gasPrice` makes the balance check pass. No log row on refusal. It cannot broadcast | Refuse when `!Number.isFinite(request.maxTradeUsd) || request.maxTradeUsd <= 0n`; refuse `gasPrice <= 0n`; write an audit row from the script. Add tests |
| F16 | `src/route-plan.ts:93-96`, `:172-179`; `src/route-encode.ts:149-176` | Plan/encoder only: missing `floorBps` gives `NaN` and passes the floor gate; missing `maxGasUsd` passes the gas cap; encoder accepts zero `amount`, `minOut`, `minProfitUsd`. Not called by a broadcast today | Reject non-finite `floorBps` with a named rule; reject non-finite or `<= 0` `maxGasUsd`; reject `amount <= 0n`, `minOut <= 0n`, `minProfitUsd <= 0n` in `singleLegRoute`. Add tests |
| F17 | `scripts/fork-mainnet.ts:466` | Local fork only: profit check is `netProfitUsd <= 0n`, with no comparison to `gas + policy.minProfitOverGasUsd` | Load `loadPolicy().minProfitOverGasUsd` and refuse when `netProfitUsd < gasUsd + margin`. Add a check |
| F18 | `src/first-send-rehearsal.ts:451-453` | Local fork only: zero margin is accepted; only negative margin is refused | Change the guard to `marginUsd8 <= 0n` and add the `FLOOR_POLICY_REFUSED` case |

## 4. Guards and their tests

Every test title below was read in the named file at this head. Where a test
exists for the guard but not for one sub-case, the sub-case is marked NOT TESTED.

| Guard | Test file and test that fails if the guard is removed |
| --- | --- |
| Floor refuses a net below gas + margin | `tests/profit-floor.test.ts:19` "accepts a net equal to gas plus one cent and refuses one cent less"; `:38` "refuses a net below gas + $0.01 and names the gas, margin and floor"; `tests/policy.test.ts:64` "rejects profit below gas cost plus minProfitOverGasUsd"; `tests/gas-bid.test.ts:109` "refuses when net profit is at or below the floor" |
| Floor formula default and bad input | `tests/profit-floor.test.ts:13` "defaults to one cent over gas"; `:54` "refuses invalid inputs instead of treating them as zero"; `:60` "lets MIN_PROFIT_OVER_GAS_USD override the policy margin and refuses a bad value" |
| Owner floor change refuses zero | `tests/min-profit-bps.test.ts:52` "refuses zero, because 0 disables the on-chain positive-profit guard"; `:56` "refuses every value other than 1 bps" |
| Keeper/contract floor mismatch | `tests/config-alias.test.ts:384` "still names a chain that disagrees instead of silently using the default"; `:394` "adopts the chain floor when PROFIT_FLOOR_BPS is unset, before and after the owner lowers it"; `:406` "pins the floor when PROFIT_FLOOR_BPS is set and fails a pinned mismatch" |
| **F1** zero dollar margin refusal | **NOT TESTED**. `tests/execute.test.ts:62` "returns zero when gas and the margin are both zero" currently asserts the opposite |
| **F2** zero contract floor refusal in config or keeper | **NOT TESTED** for config and keeper startup/refresh |
| Caps: size above cap refuses | `tests/caps.test.ts:34` "one cent over the per-transaction cap is refused, and the refusal is overridable"; `:48` "gas above the per-transaction ceiling is refused, and the override lifts it"; `:56` "no override lifts the daily repayment cap"; `:67` "no override lifts the daily gas cap"; `tests/policy.test.ts:58` "rejects repayment above maxDebtToCoverUsd"; `:191` "rejects gas above maxGasUsd even when the trade is profitable" |
| Caps: missing or zero policy field | `tests/policy.test.ts:386` "a malformed policy is rejected instead of defaulted" covers a missing field; zero `maxDebtToCoverUsd` / `maxDailyGasUsd` / `maxGasUsd` separately **NOT TESTED** |
| Signer key missing in live config | `tests/config-private-key.test.ts:198` "still refuses DRY_RUN=false without a key" |
| Owner/operator separation | `tests/signer.test.ts:276` "refuses the owner as the live signer, which is the point of the split"; `:282` "refuses a signer that is neither role"; `:293` "refuses an unset role, and one address for both roles"; `tests/config-private-key.test.ts:165`, `:173`, `:180`; `tests/chains.test.ts:324` "refuses a signer that is not the contract operator, and names both" |
| Operator proved before write | `tests/bundle-preflight.test.ts:73` "refuses a key that is not the operator"; `tests/execute.test.ts:320` "the normal flash send refuses a non-operator signer before writeContract"; `:373` "the raw pre-signed send refuses a non-operator signer" |
| **F3** live send with no wallet refuses | **NOT TESTED** |
| **F4** armed rejection audit row | **NOT TESTED** |
| Gas balance and gas cost before write | `tests/bundle-preflight.test.ts:108` "refuses a signer who cannot pay the gas"; `:138` "refuses a signer who can pay execution gas but not the builder payment and its gas"; `:161` "refuses a signer whose balance minus the bundle cost is under the operator reserve"; `tests/execute.test.ts:258` "direct mode does not send the approve when the signer cannot pay approve gas plus the swap"; `:270` "the direct approve gas refusal names the failed gas check and the full path cost" |
| Keeper reserve and unreadable balance | `tests/keeper-send-ledger.test.ts:863` "an operator balance below the gas reserve refuses the send loudly and writes one refusal attempt row"; `:894` "an unreadable operator balance refuses the send loudly and writes one refusal attempt row"; `tests/gas-bid.test.ts:137` "maxFeePerGas never exceeds the operator balance after keeping the gas reserve" |
| **F5** reserve passed in execute/prepared preflight; zero `MIN_SIGNER_ETH` | **NOT TESTED** |
| Missing priced bid (`requirePricedBid`) | **NOT TESTED** in `tests/execute.test.ts` (no `send=true` case with no bid or zero ETH price) |
| Wrong chain id before write | `tests/bundle-preflight.test.ts:94` "refuses the wrong chain"; `tests/execute.test.ts:311` "the normal flash send refuses a wrong chain id before writeContract"; `:369` "the raw pre-signed send refuses a wrong chain id"; `tests/prepared.test.ts:151` "a chain id mismatch between config and wallet refuses before signing"; `tests/chains.test.ts:450` "refuses an RPC that is not the requested chain" |
| Keeper startup wrong-chain check | **NOT TESTED** directly (`src/index.ts:126-127`) |
| Keeper/contract floor read failure in live startup | **NOT TESTED** directly (`src/keeper.ts:628-634`) |
| Bundle bid cap, floor and fee recipient | `tests/bundle.test.ts:76` "refuses a $50,000 event, because 15% of it is 2.5 ETH"; `:83` "refuses a bid above the 0.001 ETH ceiling"; `:103` "refuses when the profit after the bid is under the floor"; `:248` "accepts a checksummed builder address and refuses zero"; `:269` "the keeper validates the fee recipient before the payment is signed" |
| Bundle gas cap includes builder payment (**F6**) | **NOT TESTED** |
| `bundleBid` invalid floor (**F7**) | **NOT TESTED** |
| Refusal loud: fatal exit and audit | `tests/fatal.test.ts:35` "a fatal error is logged, audited, halted, alerted and exits 1"; `tests/keeper-send-ledger.test.ts:755` "a failed transaction send writes one refusal attempt row and no confirmed trade"; `:954` "a failing attempt ledger writer keeps a refused send refused and logs at error level" |
| Owner scripts chain guard | `tests/allow-paths.test.ts:31` "refuses an RPC that answers as another chain, and names both"; `tests/min-profit-bps.test.ts:76` "refuses any chain id other than 1"; `:284` "refuses CHAIN_ID other than 1 before any RPC call"; `:291` "refuses an RPC answering as another chain"; `tests/operator-rotation.test.ts:246` "refuses an RPC that answers as another chain"; `tests/finish-mainnet.test.ts:475` "refuses a wrong RPC chain id with a plain message and does nothing"; `:1037` "refuses a wrong chain, missing code, wrong owner or wrong operator" |
| Owner scripts key and role guards | `tests/allow-paths.test.ts:40` "refuses a key that is not owner(), and names both addresses"; `:48` "refuses a key that disagrees with OWNER_ADDRESS"; `tests/min-profit-bps.test.ts:90` "refuses an owner that is not the cold owner"; `:314`, `:321` non-cold sender/signer; `:329` "names only owner sources and never reads an operator key"; `tests/operator-rotation.test.ts:198` "refuses an operator key, and says which address it controls"; `:218` "refuses the zero address"; `:224` "refuses a missing address"; `:334` "name only owner sources, and never PRIVATE_KEY or DEPLOY_KEY"; `tests/owner-rescue.test.ts:390` "refuses an operator key before estimating or sending anything"; `:162` "names only owner sources and never reads an operator key" |
| Owner scripts gas balance | `tests/allow-paths.test.ts:61` "refuses a balance below the estimated gas"; `tests/operator-rotation.test.ts:299` "a fee rise above eth_gasPrice is covered by the balance check before any send"; `tests/send-fees.test.ts:69` "a failed or empty balance read refuses loudly and never reads as zero"; `:46` "a failed fee estimate refuses loudly and names the context"; `:53` "a fee estimate with a missing or impossible field refuses loudly" |
| Script wiring for chain/key/gas guards | `tests/operator-rotation.test.ts:272`, `:285`, `:299`, `:317` run the script; `tests/owner-rescue.test.ts:411`, `:432` run the script; `tests/min-profit-bps.test.ts:298-321` cover refusal paths. `scripts/allow-paths.ts` has **no** end-to-end refusal test (only pure helpers and source text at `tests/allow-paths.test.ts:152`); `scripts/sweep.ts` chain/key/`--keep 0` wiring is **NOT TESTED**; `scripts/deploy.ts` `--confirm` send branch has **NOT TESTED** |
| Deploy guards | `tests/chains.test.ts:450` "refuses an RPC that is not the requested chain"; `:455` deployer; `:461` contract signer; `:474` zero constructor; `:493` wrong-chain constructor args; `:506` "refuses a constructor that would lose a role or the floor"; `:519` "refuses a deployer below the chain gas floor"; `:542` "judges the signing wallet, not the cold owner"; `:555` "uses the stricter of the deploy cost and the chain floor"; `:568` "collects every refusal, so one pass shows all five" |
| Finish funding guards | `tests/finish-mainnet.test.ts:490` "refuses a wrong owner or operator address before any send or write"; `:516` "stops on a short owner balance and prints the exact shortfall in wei in dry and live mode"; `:1055` "defaults to dry run, keeps DRY_RUN=1 on top of LIVE=1, and goes live only with LIVE=1"; `:1062` funding formula; `:1378` "refuses a live rerun while a prior funding transaction is pending"; `:1392` "refuses a wrong operator key before any send or write"; `:1405` "refuses a wrong owner key before any send or write" |
| Phone live launch gate | `tests/keeper-command.test.ts:606` "refuses live unless readiness is PASS 40/40 and the operator is funded"; `:668` "refuses a live start below the 0.005 ETH operator floor before any keeper can send" |
| Rescue destination and readback | `tests/owner-rescue.test.ts:61` "defaults to the cold owner and accepts only the cold owner"; `:67` "refuses a redirect to another address before any signature"; `:81` "builds rescueToken only for the cold owner and refuses a zero amount"; `:399` "refuses --to another address with the owner key"; `:432` "sends nothing on a dry run by default" |
| Sweep destination and gas reserve | `tests/sweep.test.ts:54` "bank-level profit sweep refuses the keeper itself as the recipient before signing"; `:69` "bank-level profit sweep sends only to the owner wallet and refuses any other destination"; `:89` "bank-level profit sweep keeps the operator gas reserve before sending ETH"; `:108` "bank-level profit sweep refuses low ETH before signing" |
| **F8** owner call USD cap | **NOT TESTED** |
| **F9** script refusal audit row | **NOT TESTED** |
| **F10, F12** default-send behaviour of set-operator / allow-paths | **NOT TESTED** as a refusal; `tests/operator-rotation.test.ts:272` pins the dry-run bypass only |
| **F11** wrong action name | Test currently passes with the wrong default; no test checks the action name in `set-operator.ts` |
| **F13** `--keep 0` refusal | **NOT TESTED** |
| **F14** sweep chain from config | **NOT TESTED** |
| Plan-only executor | `tests/executor.test.ts:109` "wrong_chain: an RPC on another chain is refused with the id it answered"; `:146` "over_cap: an amount above the 2500 USD per-trade cap is refused"; `:165` "insufficient_gas: a zero balance is refused with wei and USD on both sides"; `:155` "destination_not_allowed: a checksummed address off the allowlist is refused with both"; `:134` "amount_bad: too many decimals or a zero are refused, never rounded"; `:178` "simulation_reverted: the revert text is returned verbatim"; `:187` "the module exports nothing that can sign or broadcast" |
| **F15** executor missing cap or zero gas price | **NOT TESTED** |
| Route planner and encoder | `tests/route-plan.test.ts:77` "the gate refuses when the swap cannot return the floor, before gas"; `:83` "the gate refuses when costs meet or exceed the bonus"; `:131` "gas above the per-trade cap stops planning before any pool is considered"; `tests/route-plan.test.ts:138`, `:162` |
| **F16** missing `floorBps` / `maxGasUsd`, zero encoder values | **NOT TESTED** |
| **F17** fork net floor | **NOT TESTED**; `tests/fork-mainnet.test.ts` checks source text only |
| Local rehearsal floor | `tests/first-send-rehearsal.test.ts:510` "refuses every path after breaking one field in a scratch copy" covers `FLOOR_POLICY_REFUSED` (read failure and negative margin) and `NET_BELOW_FLOOR` |
| **F18** rehearsal zero margin | **NOT TESTED** |

## 5. What is needed from Chenzo

1. **Decide the zero-margin rule (F1, F2).** The current design accepts a zero
   dollar margin and a zero contract `minProfitBps`; the on-chain target is
   already 1 bps (`src/min-profit-bps.ts:52`). This audit did not change them.
   Chenzo to say whether `MIN_PROFIT_OVER_GAS_USD=0` and `PROFIT_FLOOR_BPS=0`
   must be hard refusals in live mode.
2. **Decide the default-send rule for owner calls (F10, F12).** The keeper
   command `rotate-operator` and `allow-paths` currently send unless the operator
   adds `--dry-run`. Chenzo to confirm they should require `--confirm`.
3. **Decide the owner-call spend cap (F8).** No USD cap exists on the owner
   scripts; only the signer balance limits the gas. Chenzo to name the ceiling
   (for example `policy.maxGasUsd` or a fixed owner-call limit).
4. **No key or secret is needed for this audit.** If a live mainnet check is
   wanted later, the `set:min-profit-bps` owner step still waits on the cold
   owner key, as before.
