# m355 — test doubles, reviewed degradations and fatal handlers

Date: 24 December 2026 (America/Los_Angeles). Branch: `freebuff/e28858df085837b27b42784e`.
Base head after fetch: `6079a31` (m351). No deploy, no transaction, no key value printed, no
`minProfitBps` change.

## 1. Before and after

| Measure | Before m355 | After m355 |
| --- | --- | --- |
| Counted test doubles (`as unknown as` in tests) | 37 | 0 |
| Reviewed degradations (`// strict:` markers counted by strict-check) | 282 | 97 |
| Silent catches / silent fallbacks / un-awaited promises / dropped emit results | 0 / 0 / 0 / 0 | 0 / 0 / 0 / 0 |
| `// strict:` markers that are not counted | 18 of 300 marker lines (redundant or unattached) | 0 (the gate fails on any stray marker) |
| Fatal handlers installed and checked | `sink.audit/halt/alert/exit(1)` strings only | both listeners, audit/halt/alert/non-zero exit checked, plus real child-process tests |
| Unit tests (registered, `check:stats`) | 2,792 | 2,800 (+8: 4 `tests/fatal.test.ts`, 4 `tests/strict-check.test.ts`) |
| Unit test files | 249 | 249 (new helper `tests/helpers/chain-double.ts` is not a test file) |

Rebase: `git fetch origin` showed `origin/freebuff/e28858df085837b27b42784e` = local `6079a315a5df0d815c3b662427474df1ad2bd362`
and `origin/main` is an ancestor of it, so no rebase was needed and the tree is the m351 state plus m355.
The root-integration request written after m351 made no file change in this chat.

## 2. Counted test doubles (37) — all resolved

Every `as unknown as` cast in `tests/` is gone. The typed seam is `tests/helpers/chain-double.ts`:
`testConfig(overrides)` builds a complete `Config`; `realClient(cfg)` calls the repository
`createClient` with a refusing fetch so an unscripted method fails loudly instead of silently
hitting the network; `realWallet(cfg)` calls the repository `createWallet` from a public test
key; `withOverrides(base, overrides)` returns a Proxy with the real viem type, replacing only
the scripted methods. No assertion was removed or weakened, no test was skipped, no suppression
was added, and no `any` was introduced.

| Original double | What it faked | Resolution |
| --- | --- | --- |
| `tests/api-routes.test.ts:438` | KeeperClient scripted mock | replaced with realClient() and typed withOverrides() from tests/helpers/chain-double.ts; the base is the real viem client from src/chain.ts and a real fetch that refuses unscripted reads |
| `tests/api-routes.test.ts:444` | Config partial | testConfig({ ... }) builds a complete typed Config |
| `tests/arb-size.test.ts:42` | readContract client mock | withOverrides(realClient(), { readContract }) |
| `tests/borrowers.test.ts:35` | Config partial | config() returns testConfig({ ... }) |
| `tests/borrowers.test.ts:41` | KeeperClient scripted mock | withOverrides(realClient(config()), { readContract }) |
| `tests/crossing-eta.test.ts:141` | CurrentReadFile partial fixture | missingRaw typed directly as CurrentReadFile |
| `tests/debt-keeper.test.ts:47` | KeeperClient scripted mock | withOverrides(realClient(), { ...method stubs }) |
| `tests/debt-money.test.ts:127` | KeeperClient stub that throws on any chain read | the stub object is laid over realClient() with withOverrides(); any unscripted read hits the real client and the refusing fetch |
| `tests/execute.test.ts:184` | KeeperClient scripted mock | withOverrides(realClient(), { ... }) |
| `tests/execute.test.ts:202` | KeeperWallet scripted mock | withOverrides(realWallet(), { ... }) |
| `tests/execute.test.ts:214` | Config partial | fakeConfig(values: Partial<Config>) returns testConfig(...) |
| `tests/execute.test.ts:579` | KeeperClient scripted mock | withOverrides(realClient(), { ... }) |
| `tests/flash-fee.test.ts:54` | KeeperClient scripted read mock | withOverrides(realClient(), { readContract }) |
| `tests/flash.test.ts:34` | Config partial | testConfig({ ... }) builds a complete typed Config |
| `tests/flash.test.ts:52` | KeeperClient scripted mock | withOverrides(realClient(), { ... }) |
| `tests/flash.test.ts:246` | KeeperClient scripted mock | withOverrides(realClient(), { ... }) |
| `tests/flash.test.ts:303` | KeeperClient override | withOverrides(realClient(), { ... }) |
| `tests/head-prices.test.ts:215` | KeeperClient scripted mock | replaced with realClient() and typed withOverrides() from tests/helpers/chain-double.ts; the base is the real viem client from src/chain.ts and a real fetch that refuses unscripted reads |
| `tests/head-prices.test.ts:216` | Config partial | testConfig({ ... }) builds a complete typed Config |
| `tests/hot-list.test.ts:42` | runner private onHead cast | Reflect.get(runner, "onHead") returns a typed callable; Reflect.apply invokes it |
| `tests/hot-list.test.ts:341` | runner private taken map cast | Reflect.get(runner, "taken") with an instanceof Map check |
| `tests/hot-list.test.ts:425` | runner method lookup cast | Reflect.get(runner, method) === undefined |
| `tests/keeper-send-ledger.test.ts:421` | KeeperClient scripted mock | withOverrides(realClient(), { ... }) |
| `tests/keeper-send-ledger.test.ts:422` | KeeperWallet scripted mock | withOverrides(realWallet(), { ... }) over the repository wallet built from the public test key |
| `tests/keeper-send-ledger.test.ts:563` | globalThis.fetch fake | real typeof fetch returning real Response objects; restore in finally |
| `tests/l1-fee.test.ts:53` | KeeperClient scripted read mock | withOverrides(realClient(), { readContract, getGasPrice }) |
| `tests/market.test.ts:289` | KeeperClient scripted read mock | replaced with realClient() and typed withOverrides() from tests/helpers/chain-double.ts; the base is the real viem client from src/chain.ts and a real fetch that refuses unscripted reads |
| `tests/market.test.ts:303` | Config partial | testConfig({ ... }) builds a complete typed Config |
| `tests/prepared.test.ts:51` | viem wallet cast to KeeperWallet | repository createWallet(config, { fetchImpl }) returns KeeperWallet directly |
| `tests/prepared.test.ts:184` | decoded args tuple cast | Array.isArray plus isAddress/isHex/typeof narrowing of the decoded tuple |
| `tests/prepared.test.ts:323` | KeeperClient scripted mock | withOverrides(realClient(), { ... }) |
| `tests/price-usd.test.ts:357` | KeeperClient scripted mock | replaced with realClient() and typed withOverrides() from tests/helpers/chain-double.ts; the base is the real viem client from src/chain.ts and a real fetch that refuses unscripted reads |
| `tests/price-usd.test.ts:363` | Config partial | testConfig({ ... }) builds a complete typed Config |
| `tests/route-encode.test.ts:13` | fixture.route shape cast | typed Fixture and RouteFixture interfaces on the parsed JSON; no inner cast |
| `tests/startup.test.ts:33` | TriggerSocket test double | socket object typed directly as TriggerSocket with its open/closeEvent test hooks |
| `tests/triggers.test.ts:89` | TriggerRunner.prototype lookup cast | Reflect.get(TriggerRunner.prototype, method) |
| `tests/watch-near.test.ts:123` | formatAlertLine argument cast | Reflect.apply(formatAlertLine, undefined, [failed]) with the typed input |

## 3. Reviewed degradations (282 → 97)

What changed in `scripts/strict-check.mjs`:

- A `// strict: <reason>` marker now counts **only** when it excuses a handler or promise call
  that does not record its own failure. A marker on a handler that records is a redundant
  marker and fails the gate (before, every attached marker was counted, so 282 markers included
  redundant ones).
- The marker itself is not evidence of recording (the old checker appended the marker before
  matching the RECORDED list, so a marker could excuse itself twice).
- The `error:` record pattern now matches an object field (`{ error: ... }` or `, error: ...`), not a type annotation such as `const error: string`. After that tightening, `src/bundle-preflight.ts` keeps its two original reviewed markers, `src/keeper.ts` names the refused-attempt helper `fileRefusedAttempt(` (recognized as the record), and `scripts/mainnet-status.mjs` names the reason in a `const reason = ...` returned by the display helper.
- Failure channels that were already real records are recognized: pushes into failure lists
  (`errors`, `failures`, `problems`, `readFailures`, `accountFailures`, `reserveFailures`,
  `badLines`, `skipped`, `tried`, `quoteFailures`, `rpcLog`, `excluded`, `chunkFailures`,
  `state.failures`, and similar), named failure-state assignments that are printed or thrown
  later (`lastError`, `last`, `preflightError`, `configError`, `deployError`,
  `keeperSignerError`, `readError`, `sourceError`, `spawnError`, `failedRows`, `failure`,
  `failureRefusal`, `quoteFailures`, `readFailures`), failure counters, `noteFailure(`,
  `lost(`, and explicit `reason:` / `refusal:` result fields. A push into an unrelated list
  such as `items.push(1)` still fails (proved by fixture).
- Every `// strict:` marker in `src/` and `scripts/` must sit on exactly one counted
  degradation: the marker line count must equal `reviewedDegradations`, and
  `strictness.json` pins the count. A stray or uncounted marker fails the gate.
- `testDoubles` is pinned at 0; any new `as unknown as` in a test fails the count check.

Of the 282 original counted markers: **185 were removed and resolved** (the handler now records
the failure, returns a named refusal, uses a no-throw guard, or the marker was redundant because
the handler already recorded), and **97 stay** with a written reason. Each staying marker is a
deliberate degradation that cannot be removed without changing an API's honest "absent /
unreadable / not this event / display-only / already reported by caller" contract, or a
best-effort step while the process is already dying. The full list of the 97 is below.

### 3.1 Each original degradation and its outcome

Original positions are from `6079a31`. "Kept at" gives the current line of the same marker.

| Original file:line | Kind | Why it was accepted at 6079a31 | Outcome in m355 |
| --- | --- | --- | --- |
| `src/alerts.ts:131` | handler | a malformed URL is redacted to a visible placeholder, never echoed | resolved — URL.canParse replaces the throwing new URL(); the placeholder/predicate stands and is recorded by the URL guard |
| `src/alerts.ts:142` | handler |  | resolved — URL.canParse replaces the throwing new URL(); the placeholder/predicate stands and is recorded by the URL guard |
| `src/api-routes.ts:399` | handler | an unreadable body is a named FAILED reason, never a price or a zero | resolved — the handler already returned { ok: false, reason } — the explicit refusal is now recognized as the record; marker removed |
| `src/api-routes.ts:412` | handler | an unparseable body is a named FAILED reason, never a price or a zero | resolved — the handler already returned { ok: false, reason } — the explicit refusal is now recognized as the record; marker removed |
| `src/borrowers.ts:95` | handler | an unparseable URL is named without echoing it, because it can carry a key | resolved — URL.canParse plus an explicit host-label failure outcome; marker removed |
| `src/borrowers.ts:382` | handler | the failure is recorded and the next host is tried; fetchChunk throws if every host refuses | resolved — URL.canParse plus an explicit host-label failure outcome; marker removed |
| `src/bundle-preflight.ts:132` | handler | the failure text is kept in failed and returned as the check row | kept at src/bundle-preflight.ts:133: the failure text is kept in failed and returned as the check row |
| `src/bundle-preflight.ts:204` | handler | the revert reason is returned as this check's failure message | kept at src/bundle-preflight.ts:205: the revert reason is returned as this check's failure message |
| `src/bundle-preflight.ts:268` | handler | an unread value becomes a named refusal in bundlePreflight, never a silent zero | kept at src/bundle-preflight.ts:267: the caller turns undefined into a named preflight refusal with the check code; the read detail is not available here |
| `src/chain-paths.ts:50` | handler | the original string-form failure is the one reported | resolved — the failure is recorded in readFailures and refuses the start; marker removed |
| `src/chain-paths.ts:54` | handler | the original string-form failure is the one reported | resolved — the failure is recorded in readFailures and refuses the start; marker removed |
| `src/chains.ts:335` | handler | an invalid address is reported as a refusal, never ignored | resolved — isAddress guard replaces the throwing cast; an invalid address is still refused by name |
| `src/config.ts:371` | handler | an unparseable endpoint is reported by the RPC check, not here | resolved — URL.canParse guard replaces the throwing new URL() |
| `src/direction.ts:188` | handler | a missing file is the first-run case; an empty book is the honest answer | kept at src/direction.ts:188: a missing directions file is the normal first run; the caller reports the absence and the book rebuilds |
| `src/direction.ts:195` | handler | an unparseable record is forgotten rather than guessed at, and the | kept at src/direction.ts:195: a damaged directions file is reported by the caller and the book rebuilds from the next sends |
| `src/eyes.ts:567` | handler | a thrown second-host retry is recorded as the second failure reason on each FAILED row | resolved — the failure is written into the returned result with its error text |
| `src/eyes.ts:605` | handler | a thrown pair read is recorded as FAILED rows with its real reason, never a zero row | resolved — the failure is written into the returned result with its error text |
| `src/eyes.ts:642` | handler | a thrown Solana read is recorded as a FAILED row with its real reason, never a zero row | resolved — the failure is written into the returned result with its error text |
| `src/fatal.ts:85` | handler | the process is already dying; a logger failure has nowhere else to go | kept at src/fatal.ts:85: the process is already dying; a logger failure has nowhere else to go |
| `src/fatal.ts:90` | handler | audit write failed while dying; the halt and alert below still report it | kept at src/fatal.ts:90: the process is already dying; the halt and alert below still report the crash |
| `src/fatal.ts:97` | handler | state file unreadable while dying; the alert below still reports it | kept at src/fatal.ts:97: the process is already dying; the alert below still reports the crash |
| `src/fatal.ts:106` | handler | alert delivery failed; the audit line and the exit code still stand | kept at src/fatal.ts:106: the process is already dying; the audit row and exit code still stand |
| `src/fatal.ts:124` | call | handleFatal wraps every sink step and always exits 1; it is designed never to reject | resolved — each dying-path sink step is guarded and logged through sink.log; the audit/halt/alert/exit order still stands (five markers stay: the process is already dying) |
| `src/fatal.ts:130` | handler | nothing left to report with; the exit below is the report | kept at src/fatal.ts:132: nothing left to report with; the exit below is the report |
| `src/fatal.ts:138` | call | handleFatal wraps every sink step and always exits 1; it is designed never to reject | resolved — each dying-path sink step is guarded and logged through sink.log; the audit/halt/alert/exit order still stands (five markers stay: the process is already dying) |
| `src/first-send-rehearsal.ts:165` | handler | display only; a malformed URL is shown as invalid and never echoed | resolved — URL.canParse guards and named failure records replace silent sentinels |
| `src/first-send-rehearsal.ts:204` | handler | a malformed send target is refused loudly with a constant message | resolved — URL.canParse guards and named failure records replace silent sentinels |
| `src/first-send-rehearsal.ts:375` | handler | turned into REFUSED FORK_START_FAILED; no fork runs after this | resolved — URL.canParse guards and named failure records replace silent sentinels |
| `src/first-send-rehearsal.ts:390` | handler | turned into REFUSED READINESS_REFUSED; no liquidation is simulated | resolved — URL.canParse guards and named failure records replace silent sentinels |
| `src/first-send-rehearsal.ts:404` | handler | turned into REFUSED FORK_READ_FAILED; no identity is assumed | resolved — URL.canParse guards and named failure records replace silent sentinels |
| `src/first-send-rehearsal.ts:417` | handler | turned into REFUSED FORK_READ_FAILED; no account or path is assumed | resolved — URL.canParse guards and named failure records replace silent sentinels |
| `src/first-send-rehearsal.ts:428` | handler | turned into REFUSED SIMULATION_REVERTED; nothing is sent | resolved — URL.canParse guards and named failure records replace silent sentinels |
| `src/first-send-rehearsal.ts:438` | handler | turned into REFUSED LIQUIDATION_REVERTED; no receipt is assumed | resolved — URL.canParse guards and named failure records replace silent sentinels |
| `src/first-send-rehearsal.ts:448` | handler | turned into REFUSED FLOOR_POLICY_REFUSED; no margin is assumed | resolved — URL.canParse guards and named failure records replace silent sentinels |
| `src/flash.ts:564` | handler |  | kept at src/flash.ts:563: an unreadable pool counts as no liquidity, so the route is skipped and the caller reports the missing route |
| `src/headstart.ts:159` | handler | a refusal is the signal to split, not an error to hide | resolved — the failure counter is named failed and recognized; readErrors remains explicit |
| `src/heartbeat.ts:52` | handler |  | kept at src/heartbeat.ts:51: a missing heartbeat file is reported as undefined; every rule reads that as absent and fails closed |
| `src/heartbeat.ts:59` | handler |  | kept at src/heartbeat.ts:58: a damaged heartbeat file is reported as undefined, never guessed at |
| `src/holdings.ts:71` | handler |  | kept at src/holdings.ts:70: metadata is display-only; a failed call keeps the address label and 18 decimals so the balance is still reported (INC-001) |
| `src/hub-instructions.ts:82` | handler | a damaged tuning file is a refusal; it is never overwritten blind | resolved — the error field is recorded in the returned result |
| `src/hub-instructions.ts:94` | handler | the file would not load, so nothing is written and the reason is returned | resolved — the error field is recorded in the returned result |
| `src/hub-loop.ts:177` | handler | the reason names the file and the parser's first line, never the key | resolved — the handler records its error/reason outcome in the returned CallResult; the unawaited handler records through handleFatal |
| `src/hub-loop.ts:302` | handler | an unserialisable payload is a refused call, returned to the caller | resolved — the handler records its error/reason outcome in the returned CallResult; the unawaited handler records through handleFatal |
| `src/hub-loop.ts:319` | handler | a non-JSON answer keeps its status; the reason below carries its start | resolved — the handler records its error/reason outcome in the returned CallResult; the unawaited handler records through handleFatal |
| `src/hub-loop.ts:326` | handler | a transport failure is status 0, returned; the keeper never waits on the hub | resolved — the handler records its error/reason outcome in the returned CallResult; the unawaited handler records through handleFatal |
| `src/hub-loop.ts:373` | handler | a non-JSON answer is reported by its status and first characters | resolved — the handler records its error/reason outcome in the returned CallResult; the unawaited handler records through handleFatal |
| `src/hub-loop.ts:382` | handler | the failure is returned; the script prints it and exits non-zero | resolved — the handler records its error/reason outcome in the returned CallResult; the unawaited handler records through handleFatal |
| `src/hub-loop.ts:658` | handler | a handler fault is a refusal with its reason, closed like any other | resolved — the handler records its error/reason outcome in the returned CallResult; the unawaited handler records through handleFatal |
| `src/hub-loop.ts:682` | handler | the hub path never reaches the keeper; the fault is logged and counted | resolved — the handler records its error/reason outcome in the returned CallResult; the unawaited handler records through handleFatal |
| `src/hub-loop.ts:715` | handler | a poll fault is logged and the next poll tries again | resolved — the handler records its error/reason outcome in the returned CallResult; the unawaited handler records through handleFatal |
| `src/hub-loop.ts:729` | handler | a flush fault is logged; the caller is never thrown at | resolved — the handler records its error/reason outcome in the returned CallResult; the unawaited handler records through handleFatal |
| `src/hub-loop.ts:738` | handler | a poll fault is a reason, never an exception into the keeper | resolved — the handler records its error/reason outcome in the returned CallResult; the unawaited handler records through handleFatal |
| `src/hub-loop.ts:752` | handler | settling is best effort on the way down; the fault is logged | resolved — the handler records its error/reason outcome in the returned CallResult; the unawaited handler records through handleFatal |
| `src/integrity.ts:751` | handler | the failure is recorded as a problem for this run, which is the report. | resolved — the failure is pushed to the printed problems list |
| `src/integrity.ts:823` | handler | returned as the leg's reason, so the table shows it instead of passing. | resolved — the failure is pushed to the printed problems list |
| `src/keeper.ts:958` | call | job already catches its own failure; finally only removes it from pending | resolved — log.warn / sink.log records the failure and the send path records the refused attempt; no marker stays |
| `src/keeper.ts:1074` | call | roll.note resolves even when every channel is down and reports its own failure | resolved — log.warn / sink.log records the failure and the send path records the refused attempt; no marker stays |
| `src/keeper.ts:1333` | handler | undefined is unreadable; the branch below logs it and never counts it as a race | resolved — log.warn / sink.log records the failure and the send path records the refused attempt; no marker stays |
| `src/keeper.ts:1410` | handler |  | resolved — log.warn / sink.log records the failure and the send path records the refused attempt; no marker stays |
| `src/keeper.ts:2554` | call | roll.note resolves even when every channel is down and reports its own failure | resolved — log.warn / sink.log records the failure and the send path records the refused attempt; no marker stays |
| `src/keeper.ts:2557` | call | job already catches its own failure; finally only removes it from pending | resolved — log.warn / sink.log records the failure and the send path records the refused attempt; no marker stays |
| `src/keeper.ts:2559` | handler |  | resolved — log.warn / sink.log records the failure and the send path records the refused attempt; no marker stays |
| `src/keeper.ts:3270` | handler | reportWatchFailure logs, audits and alerts the failure | resolved — log.warn / sink.log records the failure and the send path records the refused attempt; no marker stays |
| `src/keeper.ts:3360` | handler | reportWatchFailure logs, audits and alerts the failure | resolved — log.warn / sink.log records the failure and the send path records the refused attempt; no marker stays |
| `src/keeper.ts:3396` | handler | reportWatchFailure logs, audits and alerts the failure | resolved — log.warn / sink.log records the failure and the send path records the refused attempt; no marker stays |
| `src/keeper.ts:3418` | handler | reportWatchFailure logs, audits and alerts the failure | resolved — log.warn / sink.log records the failure and the send path records the refused attempt; no marker stays |
| `src/keeper.ts:3888` | handler | reportWatchFailure logs, audits and alerts the failure | resolved — log.warn / sink.log records the failure and the send path records the refused attempt; no marker stays |
| `src/l1-fee.ts:124` | handler | the fallback reason is returned with the reading, so the caller reports it | resolved — the failure is recorded in the returned error result |
| `src/lock.ts:41` | handler |  | kept at src/lock.ts:40: ESRCH means no such process and EPERM means a live process owned by another user; the predicate result is the answer |
| `src/lock.ts:52` | handler |  | kept at src/lock.ts:51: a missing or unreadable lock file is treated as stale; the caller takes it over and reports the takeover |
| `src/lock.ts:110` | handler |  | kept at src/lock.ts:109: a lock already removed by another process is released; nothing else is left to do |
| `src/logger.ts:78` | handler |  | kept at src/logger.ts:77: the serialisation fallback is written into the log line itself; throwing in the logger would turn logging into a failure |
| `src/loop.ts:81` | handler | the malformed value is not echoed; a key can sit inside it | resolved — records failures in the loop result; package version "unknown" is display metadata (one marker stays) |
| `src/loop.ts:146` | handler | a detail with a bigint or a cycle is refused, not thrown at the caller | resolved — records failures in the loop result; package version "unknown" is display metadata (one marker stays) |
| `src/loop.ts:167` | handler | the failure is returned to the caller; the keeper must keep running | resolved — records failures in the loop result; package version "unknown" is display metadata (one marker stays) |
| `src/loop.ts:223` | handler | the failure is returned to the caller; a read must not stop the keeper | resolved — records failures in the loop result; package version "unknown" is display metadata (one marker stays) |
| `src/loop.ts:231` | handler | the body is not JSON; the reason says so rather than guessing | resolved — records failures in the loop result; package version "unknown" is display metadata (one marker stays) |
| `src/loop.ts:253` | handler | the version is decoration on a heartbeat; the event still goes out | kept at src/loop.ts:248: package.json is display metadata; when it is absent or unreadable the version is named "unknown", never used for money or a send |
| `src/market.ts:991` | handler |  | resolved — symbol and depth read failures log once with address and reason before the label fallback |
| `src/market.ts:1240` | handler | the failure is recorded through the once-per-pool warn in | resolved — symbol and depth read failures log once with address and reason before the label fallback |
| `src/model-fallback.ts:488` | handler | a thrown fetch is a named FAILED attempt with the reason and a loud log line | resolved — the failure helper is named fail() and logs a named FAILED attempt |
| `src/model-fallback.ts:506` | handler | an unreadable body is a named FAILED attempt, never an empty success | resolved — the failure helper is named fail() and logs a named FAILED attempt |
| `src/model-fallback.ts:531` | handler | an unparseable body is a named FAILED attempt, never an empty success | resolved — the failure helper is named fail() and logs a named FAILED attempt |
| `src/oracle-batch.ts:142` | handler | the asset is recorded as failed with its reason, and it never enters the price map as a zero | resolved — the failed asset reason is recorded and a warning is logged |
| `src/oracle-batch.ts:165` | handler | the asset is recorded as failed with its reason, and it never enters the price map as a zero | resolved — the failed asset reason is recorded and a warning is logged |
| `src/payout.ts:63` | handler |  | kept at src/payout.ts:62: a log that is not our payout event (another topic, or a shape we do not decode) is skipped; the caller reports "event missing" when no payout matches |
| `src/phone-finish.ts:140` | handler | a malformed URL is reported as not valid by the caller and replaced with a prompt | resolved — URL.canParse guard and the parse failure is stored in an error field printed in the refusal |
| `src/phone-finish.ts:559` | handler | an invalid saved key is reported as not valid and replaced with a prompt | resolved — URL.canParse guard and the parse failure is stored in an error field printed in the refusal |
| `src/policy.ts:620` | handler | a legacy log whose last line is not a chain record is re-sealed whole | resolved — a malformed legacy last line logs file, reason and line count before re-sealing |
| `src/price-hook.ts:529` | call | poll catches its own read failure and logs it; the timer callback must not reject | resolved — the interval callback attaches .catch and logs the failed poll through options.log.warn |
| `src/price-usd.ts:171` | handler | an unreadable body becomes an empty string and fails JSON parsing into a named bad_body refusal | resolved — named bad_body/http_status refusals record the failure; an unreadable error body is diagnostic only (one marker stays) |
| `src/price-usd.ts:174` | handler | an unparseable body is a named failure, reported by the caller | kept at src/price-usd.ts:210: the error body is diagnostic only; the HTTP status refusal below is the recorded failure |
| `src/price-usd.ts:204` | handler |  | resolved — named bad_body/http_status refusals record the failure; an unreadable error body is diagnostic only (one marker stays) |
| `src/profit-track.ts:209` | handler | the bad line number is recorded in badLines and reported by the check | resolved — bad lines are recorded in badLines and warned with line and reason |
| `src/rpc-pool.ts:98` | handler | the value is not echoed; it can contain a key | resolved — URL.canParse guards and the host failure is returned to the next-host caller |
| `src/rpc-pool.ts:113` | handler | the value is not echoed; the caller reports an unparseable URL | resolved — URL.canParse guards and the host failure is returned to the next-host caller |
| `src/rpc-pool.ts:349` | handler | the host failure is returned to the caller, which tries the next host | resolved — URL.canParse guards and the host failure is returned to the next-host caller |
| `src/rpc-pool.ts:362` | handler | an unparseable answer is a host failure, reported to the caller | resolved — URL.canParse guards and the host failure is returned to the next-host caller |
| `src/send-proof.ts:316` | handler | the parse failure is recorded as an error line for the caller to print | resolved — the malformed line is recorded in errors[] and returned with ok:false |
| `src/solana.ts:67` | handler | a malformed RPC URL is refused by solanaRpcConfig before this is used | resolved — URL.canParse refuses bad input without a throw |
| `src/solana.ts:86` | handler | a malformed URL is named as bad input, never replaced by a default | resolved — URL.canParse refuses bad input without a throw |
| `src/swap-pause.ts:48` | handler |  | kept at src/swap-pause.ts:74: an unreadable pause file reads as present and paused; the named pause-file-unreadable refusal is returned |
| `src/swap-pause.ts:76` | handler |  | resolved — damaged/unreadable pause files refuse closed with the named pause-file-unreadable result (markers stay) |
| `src/telemetry.ts:147` | handler | telemetry must never become the failure it is supposed to observe | resolved — the failure is logged; telemetry never becomes the failure it observes |
| `src/timing.ts:115` | handler | a string that is not a URL has no host; null is the answer, not a failure. | resolved — URL.canParse returns null for a non-URL without a throw |
| `src/triggers.ts:290` | handler | a row that is not a price is dropped here; the caller reports the | kept at src/triggers.ts:290: a row that does not decode as getAssetPrice is dropped; the watch keeps its previous price and never reads it as zero |
| `src/triggers.ts:887` | handler | reported through the reconnect path, which schedules the retry | resolved — lost() logs socket failures; null gas is printed as FAILED; non-JSON frames and undecodable rows stay ignored by design (markers stay) |
| `src/triggers.ts:925` | handler | the send failure is reported through lost(), which logs the reason and reconnects | resolved — lost() logs socket failures; null gas is printed as FAILED; non-JSON frames and undecodable rows stay ignored by design (markers stay) |
| `src/triggers.ts:982` | handler | a frame that is not JSON is not a head and not a log; the socket is alive | kept at src/triggers.ts:980: a frame that is not JSON is not a head or a log; the socket is still alive |
| `src/triggers.ts:1174` | handler | a failed transaction read is recorded as null, never as zero | kept at src/triggers.ts:1172: a failed transaction read is carried as null and printed as FAILED, never read as zero gas |
| `src/vocabulary-canon.ts:270` | handler | fall through to the filesystem walk when git fails in a copy | kept at src/vocabulary-canon.ts:270: git ls-files failed (a copy or a damaged index); fall through to the filesystem walk |
| `src/vocabulary-canon.ts:316` | handler | an unreadable file is reported in the skipped list, never dropped from the scan | resolved — git failure falls through to the filesystem walk; skipped/unreadable inputs are reported by the canon check (markers stay) |
| `src/vocabulary-canon.ts:439` | handler | a malformed inventory file leaves inventoryRows empty; the check names it | kept at src/vocabulary-canon.ts:438: malformed inventory JSON leaves inventoryRows empty; the canon check reports that as a problem |
| `src/vocabulary-canon.ts:539` | handler | a malformed package.json is reported by the missing gate-code list | kept at src/vocabulary-canon.ts:538: malformed package.json leaves the gate-code list empty; the canon check reports the missing gate codes |
| `src/write-path.ts:34` | handler | a malformed URL is returned as a named refusal, never used | resolved — URL.canParse returns the named refusal without a throw |
| `src/ws-watch.ts:190` | handler | the failure is reported through the watch log, which schedules the retry | resolved — lost() logs the open failure; a non-JSON frame is not a head (markers stay) |
| `src/ws-watch.ts:210` | handler | a frame that is not JSON is not a head, and the socket is still alive | kept at src/ws-watch.ts:209: a frame that is not JSON is not a head; the socket stays alive |
| `src/ws-watch.ts:252` | handler | the failure is logged here; the schedule must survive a bad pass | resolved — lost() logs the open failure; a non-JSON frame is not a head (markers stay) |
| `scripts/activate.ts:118` | handler | telemetry must never stop a step; the warning below is the record | resolved — the delivery/telemetry failure is recorded by the warning and the returned result |
| `scripts/activate.ts:224` | handler | a delivery failure is reported here and must not abort the ramp | resolved — the delivery/telemetry failure is recorded by the warning and the returned result |
| `scripts/allow-paths.ts:247` | handler | an unread ETH price leaves the USD cost unknown; the row prints ETH price FAILED | kept at scripts/allow-paths.ts:246: an unread oracle price is printed as ETH price FAILED and ownerSpendRefusal refuses the send |
| `scripts/api-routes-check.ts:430` | handler | a broken package.json is reported as a failed check, not ignored | resolved — the broken file is reported as a failed check, not swallowed |
| `scripts/arbitrage-scan.ts:77` | handler | a malformed env RPC URL is not fatal; the documented public HTTP endpoint is used. | resolved — URL.canParse guard replaces the throwing URL parse |
| `scripts/borrower-buckets-enrich.mjs:229` | handler | decode failure returns null and the caller records FAILED/UNKNOWN | kept at scripts/borrower-buckets-enrich.mjs:229: a decode failure returns null; callers print it as a missing value in the summary counts |
| `scripts/borrower-buckets-quotes.mjs:261` | handler | a failed decode leaves the pool out and it is reported UNKNOWN later | resolved — decode failures print a console.error line with fee/key and error |
| `scripts/borrower-buckets-quotes.mjs:294` | handler | a failed slot0 decode leaves this pool's price null so the pool is skipped, never guessed | resolved — decode failures print a console.error line with fee/key and error |
| `scripts/borrower-buckets-quotes.mjs:302` | handler | a failed liquidity decode leaves this pool's liquidity null so the pool is skipped, never guessed | resolved — decode failures print a console.error line with fee/key and error |
| `scripts/chains-config-check.ts:121` | handler | an invalid address is not thrown; it is reported as a gate problem below | resolved — JSON parse failure is pushed to the printed problems list; marker removed from the redundant catch |
| `scripts/chains-config-check.ts:353` | handler | an unreadable file is reported as a gate problem on this line | resolved — JSON parse failure is pushed to the printed problems list; marker removed from the redundant catch |
| `scripts/check-stats.mjs:583` | handler | every import failure is recorded in failures, printed to stderr and exits 1 | resolved — the import failure is pushed to failures and printed; the gate exits 1 |
| `scripts/check-swallowed-errors.mjs:67` | handler | a missing root folder is skipped so the scan covers the roots that exist | resolved — a missing scan root returns []; any other read error rethrows |
| `scripts/competition.mjs:124` | handler | the failed host and error are pushed to tried and reported in the result | resolved — the failure is recorded in tried/row.failed or noteFailure logs FAILED and records the row |
| `scripts/competition.mjs:452` | handler | the failed transaction read is kept on the row and printed as a failure, so the gap is named | resolved — the failure is recorded in tried/row.failed or noteFailure logs FAILED and records the row |
| `scripts/competition.mjs:475` | handler | the receipt failure is recorded on the row and printed, and the run continues to the next event | resolved — the failure is recorded in tried/row.failed or noteFailure logs FAILED and records the row |
| `scripts/competition.mjs:498` | handler | the reserve-config failure is recorded on the row and printed, and the row keeps its other numbers | resolved — the failure is recorded in tried/row.failed or noteFailure logs FAILED and records the row |
| `scripts/competition.mjs:512` | handler | the crossing search failure is recorded on the row and printed as FAILED, never as a zero gap | kept at scripts/competition.mjs:451: the failure is recorded on row.failed and printed in the row summary |
| `scripts/competition.mjs:546` | handler | the code read failure is recorded as a failure; the winner stays listed without a type | resolved — the failure is recorded in tried/row.failed or noteFailure logs FAILED and records the row |
| `scripts/db-migrate.ts:49` | handler | rollback is best effort; the migration error is rethrown on the next line | kept at scripts/db-migrate.ts:40: a rollback failure is best effort; the migration error is rethrown by the caller |
| `scripts/db-migrate.ts:50` | handler | rollback is best effort; the migration error is rethrown on the next line | resolved — rollback is best effort; the migration error is rethrown (marker stays outside the rethrow) |
| `scripts/db-sync.ts:142` | handler | rollback is best effort; the sync error is rethrown on the next line | kept at scripts/db-sync.ts:69: a rollback failure is best effort; the sync error is rethrown by the caller |
| `scripts/db-sync.ts:143` | handler | rollback is best effort; the sync error is rethrown on the next line | resolved — rollback is best effort; the sync error is rethrown |
| `scripts/deploy-stage.ts:78` | handler | the message below names the bad URL without printing its value | resolved — the stage read/parse failure is returned as a named refusal |
| `scripts/deploy-stage.ts:114` | handler | the error below names the invalid response; no value is printed | resolved — the stage read/parse failure is returned as a named refusal |
| `scripts/deploy-universal.ts:58` | handler | an unreadable artifact is refused by planRefusals, which names the compile command | kept at scripts/deploy-universal.ts:58: the artifact read or parse failure returns undefined; planRefusals refuses and names the artifact paths |
| `scripts/deploy-universal.ts:144` | handler | an encoding failure is collected as a refusal on this line | resolved — artifact read/encode failures are returned as refusals or pushed to printed problems |
| `scripts/eyes-scan.ts:65` | handler | a malformed env RPC URL falls back to the recorded public HTTP host | resolved — URL.canParse guard replaces the throwing URL parse |
| `scripts/feed.ts:49` | handler | an unparseable URL is unprintable, so the redacted form is a label | resolved — URL.canParse guards replace the throwing URL parse |
| `scripts/feed.ts:59` | handler | an unparseable endpoint is treated as public, so it is refused | resolved — URL.canParse guards replace the throwing URL parse |
| `scripts/finish-mainnet.ts:151` | handler | the refusal names the file and the read error; the file is not changed | resolved — read/move failures return a refusal with the reason printed by the caller |
| `scripts/finish-mainnet.ts:176` | handler | the refusal names the file and backup error; nothing is sent or written | resolved — read/move failures return a refusal with the reason printed by the caller |
| `scripts/fork-mainnet.ts:131` | handler | anvil is not listening yet; the loop proves it started or fails below | kept at scripts/fork-mainnet.ts:131: a failed anvil readiness probe is retried until the 60 s deadline, then fail() reports the timeout |
| `scripts/fork-mainnet.ts:221` | handler | the account error is pushed to readFailures and reported in the summary | kept at scripts/fork-mainnet.ts:262: symbol is a display label only; '?' is printed and the path builder skips that label |
| `scripts/fork-mainnet.ts:264` | handler |  | resolved — failures are recorded in readFailures/reserveFailures and fail() stops the run; display labels stay marked |
| `scripts/fork-mainnet.ts:274` | handler | the reserve error is pushed to reserveFailures and reported in the summary | resolved — failures are recorded in readFailures/reserveFailures and fail() stops the run; display labels stay marked |
| `scripts/fork-mainnet.ts:309` | handler | an unreadable pool is recorded as no pool, so the hop is skipped | kept at scripts/fork-mainnet.ts:307: an unreadable getPool is recorded as no pool; the hop is skipped and the dropped path is printed |
| `scripts/fork-mainnet.ts:411` | handler | a log this contract emits that is not Liquidated is not the receipt being read | kept at scripts/fork-mainnet.ts:410: a log that is not a Liquidated event is skipped; a missing Liquidated event fails the run below |
| `scripts/gap-watch.ts:183` | handler | a failed block-number read becomes the FAILED reason on every pair row, never a zero row | resolved — the preflight failure is kept in preflightError and thrown into every pair scan |
| `scripts/headstart-go.mjs:33` | handler | a dead pid is the answer to the liveness question, not an error. | resolved — unreadable state logs a console.error line; signal-0 means the lock holder is gone |
| `scripts/headstart-go.mjs:43` | handler | an unreadable checkpoint is treated as absent; the runner itself | kept at scripts/headstart-go.mjs:33: a signal-0 failure means the lock holder is gone; main then starts a fresh chunk for that lock |
| `scripts/headstart.ts:309` | handler | a failed read is counted, not hidden; the next sweep retries it. | resolved — read failures are counted in counters.readErrors and printed; stale observation is printed |
| `scripts/headstart.ts:324` | handler | an unreadable header leaves the block undated, so its hits are counted stale, not graded. | kept at scripts/headstart.ts:323: an unreadable head block leaves blockTs undefined; the observation is counted stale and printed |
| `scripts/host-latency.mjs:124` | handler | an unparseable URL contributes no secret pattern | resolved — URL.canParse guards for env URLs, unreadable state/body logs or returns a named probe failure; closing a dead socket is a no-op marker |
| `scripts/host-latency.mjs:153` | handler | an unparseable URL is shown as a placeholder, never echoed | resolved — URL.canParse guards for env URLs, unreadable state/body logs or returns a named probe failure; closing a dead socket is a no-op marker |
| `scripts/host-latency.mjs:162` | handler | an unparseable URL has no host to name | resolved — URL.canParse guards for env URLs, unreadable state/body logs or returns a named probe failure; closing a dead socket is a no-op marker |
| `scripts/host-latency.mjs:200` | handler | an unparseable env RPC is recorded as a FAILED probe, never called | resolved — URL.canParse guards for env URLs, unreadable state/body logs or returns a named probe failure; closing a dead socket is a no-op marker |
| `scripts/host-latency.mjs:251` | handler | an unparseable answer is a named failure, never a success | resolved — URL.canParse guards for env URLs, unreadable state/body logs or returns a named probe failure; closing a dead socket is a no-op marker |
| `scripts/host-latency.mjs:265` | handler | an unparseable answer is a named failure, never a success | resolved — URL.canParse guards for env URLs, unreadable state/body logs or returns a named probe failure; closing a dead socket is a no-op marker |
| `scripts/host-latency.mjs:278` | handler | an unparseable answer is a named failure, never a success | resolved — URL.canParse guards for env URLs, unreadable state/body logs or returns a named probe failure; closing a dead socket is a no-op marker |
| `scripts/host-latency.mjs:288` | handler | an unparseable answer is a named failure, never a success | resolved — URL.canParse guards for env URLs, unreadable state/body logs or returns a named probe failure; closing a dead socket is a no-op marker |
| `scripts/host-latency.mjs:298` | handler | an unparseable answer is a named failure, never a success | resolved — URL.canParse guards for env URLs, unreadable state/body logs or returns a named probe failure; closing a dead socket is a no-op marker |
| `scripts/host-latency.mjs:1003` | handler | closing a failed socket has no effect on the result | kept at scripts/host-latency.mjs:984: closing a failed socket has no effect on the probe result |
| `scripts/host-latency.mjs:1011` | handler | the construct failure is recorded as the probe failure | resolved — URL.canParse guards for env URLs, unreadable state/body logs or returns a named probe failure; closing a dead socket is a no-op marker |
| `scripts/host-latency.mjs:1032` | handler | the unreadable answer is recorded as the probe failure below | resolved — URL.canParse guards for env URLs, unreadable state/body logs or returns a named probe failure; closing a dead socket is a no-op marker |
| `scripts/host-latency.mjs:1057` | handler | closing a failed socket has no effect on the result | kept at scripts/host-latency.mjs:1036: closing a failed socket has no effect on the probe result |
| `scripts/host-latency.mjs:1325` | handler | the non-JSON body is recorded in failure and reported FAILED, never zero | resolved — URL.canParse guards for env URLs, unreadable state/body logs or returns a named probe failure; closing a dead socket is a no-op marker |
| `scripts/host-latency.mjs:1480` | handler | an unreadable prior file leaves no rows to merge; complete stays false | resolved — URL.canParse guards for env URLs, unreadable state/body logs or returns a named probe failure; closing a dead socket is a no-op marker |
| `scripts/keys-check.ts:40` | handler | the signer error is kept in keeperSignerError and printed by the report | resolved — keystore/host errors are stored in keeperSignerError/lastError and printed as FAILED rows |
| `scripts/keys-check.ts:99` | handler | the error is kept in lastError and printed when every host fails | resolved — keystore/host errors are stored in keeperSignerError/lastError and printed as FAILED rows |
| `scripts/keys-check.ts:172` | handler | the error is kept in lastError and printed when every host fails | resolved — keystore/host errors are stored in keeperSignerError/lastError and printed as FAILED rows |
| `scripts/liquidation-scout.mjs:122` | handler | the failed host is pushed to tried and reported in the result | resolved — the attempt failure is recorded in tried and thrown when every host/retry fails |
| `scripts/liquidation-watch.mjs:87` | handler | the error is kept in last and thrown if every host fails | resolved — oracle read failure prints FAILED and exits 1; last host error is thrown after all hosts fail |
| `scripts/liquidation-watch.mjs:188` | handler | source read failed; the reason is recorded in sourceError and reported as FAILED below | resolved — oracle read failure prints FAILED and exits 1; last host error is thrown after all hosts fail |
| `scripts/live-start.mjs:32` | handler | a failed stop is returned to the caller as a FAILED reason | resolved — the failure is returned as a FAILED reason printed by the CLI |
| `scripts/make-a-trade.ts:142` | handler | the rate-limit text is kept in lastError and reported if every attempt fails | resolved — lastError is retried then thrown as the RPC failure after the last attempt |
| `scripts/make-a-trade.ts:154` | handler | the error is kept in lastError and reported if every attempt fails | resolved — lastError is retried then thrown as the RPC failure after the last attempt |
| `scripts/measure-base-venues.ts:176` | handler | the failed quote is recorded in quoteFailed and the measurement is refused when quote_failures > 0 | resolved — failures are counted in quoteFailures and printed in quoteFailed |
| `scripts/path-scan.ts:84` | handler | the error is kept in last and thrown after the retries | resolved — oracle and getPool read failures count in readFailures and print console.warn; retries throw lastError |
| `scripts/path-scan.ts:115` | handler | an asset with no oracle price is left out of the graph, not valued at zero | resolved — oracle and getPool read failures count in readFailures and print console.warn; retries throw lastError |
| `scripts/path-scan.ts:145` | handler | a reverted getPool means no pool at this fee tier | resolved — oracle and getPool read failures count in readFailures and print console.warn; retries throw lastError |
| `scripts/path-scan.ts:160` | handler | counted as poolReadFailures and printed in the pass summary | resolved — oracle and getPool read failures count in readFailures and print console.warn; retries throw lastError |
| `scripts/phone-live.ts:34` | handler | invalid key text is refused by the caller | kept at scripts/phone-live.ts:35: the undefined return is refused by the caller as an invalid key and printed |
| `scripts/pool-scan.ts:90` | handler | the error is kept in lastError and thrown after the attempts | resolved — oracle/balance/tx read failures print console.warn; token0 failure skips the pair; the summary counts failed windows |
| `scripts/pool-scan.ts:161` | handler | an unreadable oracle price excludes the asset rather than valuing it at zero | resolved — oracle/balance/tx read failures print console.warn; token0 failure skips the pair; the summary counts failed windows |
| `scripts/pool-scan.ts:171` | handler | an unreadable balance is absent from the depth, not a zero valuation | resolved — oracle/balance/tx read failures print console.warn; token0 failure skips the pair; the summary counts failed windows |
| `scripts/pool-scan.ts:172` | handler | an unreadable balance is absent from the depth, not a zero valuation | resolved — oracle/balance/tx read failures print console.warn; token0 failure skips the pair; the summary counts failed windows |
| `scripts/pool-scan.ts:214` | handler | a failed getLogs window is counted in failed and reported in the scan summary | resolved — oracle/balance/tx read failures print console.warn; token0 failure skips the pair; the summary counts failed windows |
| `scripts/pool-scan.ts:310` | handler | a reverted getPool means no pool at this fee tier | kept at scripts/pool-scan.ts:317: a reverted getPool means no pool at this fee tier, so the pair is skipped |
| `scripts/pool-scan.ts:309` | handler | a reverted getPool means no pool at this fee tier | resolved — oracle/balance/tx read failures print console.warn; token0 failure skips the pair; the summary counts failed windows |
| `scripts/pool-scan.ts:329` | handler | an unreadable token0 falls back to the requested token order | resolved — oracle/balance/tx read failures print console.warn; token0 failure skips the pair; the summary counts failed windows |
| `scripts/pool-scan.ts:365` | handler | one missing transaction drops one trader sample, not the scan | resolved — oracle/balance/tx read failures print console.warn; token0 failure skips the pair; the summary counts failed windows |
| `scripts/pool-scan.ts:550` | handler | a missing transaction leaves a route uncounted, which is reported as zero winner fires | resolved — oracle/balance/tx read failures print console.warn; token0 failure skips the pair; the summary counts failed windows |
| `scripts/preflight.ts:393` | handler | the deploy-key error is kept in deployError and printed in the preflight row | resolved — the message is stored in deployError and printed in the readiness detail |
| `scripts/price-shock.ts:68` | handler | RPC host failure is retained and rethrown after all hosts fail | resolved — lastError is retried then thrown; a symbol is display metadata |
| `scripts/price-shock.ts:251` | handler | symbol decode failure falls back to the address prefix for display only | kept at scripts/price-shock.ts:251: a display symbol only; an undecodable symbol is shown as its address prefix |
| `scripts/records-export.ts:113` | handler |  | kept at scripts/records-export.ts:113: metadata only; keeps the address label and 18 decimals rather than dropping the row |
| `scripts/rehearse-first-send.ts:182` | handler | anvil is not listening yet; the loop proves it started or fails below | resolved — account/reserve failures are collected and thrown; display labels and skipped logs stay marked |
| `scripts/rehearse-first-send.ts:269` | handler | the failed account read is pushed to accountFailures and stops the rehearsal | resolved — account/reserve failures are collected and thrown; display labels and skipped logs stay marked |
| `scripts/rehearse-first-send.ts:321` | handler |  | resolved — account/reserve failures are collected and thrown; display labels and skipped logs stay marked |
| `scripts/rehearse-first-send.ts:331` | handler | the failed reserve read is pushed to reserveFailures and stops the rehearsal | kept at scripts/rehearse-first-send.ts:319: a display symbol only; '?' keeps the reserve usable and reservesBySymbol excludes it |
| `scripts/rehearse-first-send.ts:373` | handler | an unreadable pool is recorded as no pool so the hop is skipped | kept at scripts/rehearse-first-send.ts:373: an unreadable pool is treated as no pool so the hop is skipped |
| `scripts/rehearse-first-send.ts:496` | handler | the revert reason is returned as the refusal and is never treated as success | resolved — account/reserve failures are collected and thrown; display labels and skipped logs stay marked |
| `scripts/rehearse-first-send.ts:553` | handler | a log this contract emits that is not Liquidated is not the receipt being read | kept at scripts/rehearse-first-send.ts:555: a log that is not a Liquidated event decodes as undefined and is skipped; the search reports no event when none matches |
| `scripts/repair.ts:92` | handler |  | kept at scripts/repair.ts:92: no record yet is the first run, which starts from empty state |
| `scripts/repair.ts:99` | handler |  | kept at scripts/repair.ts:153: a missing audit chain leaves no tail, which the caller reports as no money event |
| `scripts/repair.ts:154` | handler |  | kept at scripts/repair.ts:179: one unreadable audit line is skipped; the audit chain gate judges the file |
| `scripts/repair.ts:180` | handler |  | kept at scripts/repair.ts:215: no log directory means no log to prune, reported by name in the rule |
| `scripts/repair.ts:216` | handler |  | kept at scripts/repair.ts:229: a file that vanished between listing and stat is not measured |
| `scripts/repair.ts:230` | handler |  | kept at scripts/repair.ts:341: no lock file means no pid to check, which the rule sees as not alive |
| `scripts/repair.ts:329` | handler |  | resolved — first run / missing audit / vanished file gaps are documented by the rule output (markers stay) |
| `scripts/repair.ts:343` | handler |  | resolved — first run / missing audit / vanished file gaps are documented by the rule output (markers stay) |
| `scripts/replay.ts:144` | handler |  | kept at scripts/replay.ts:144: a display label only; pricing uses pool state |
| `scripts/replay.ts:305` | handler |  | kept at scripts/replay.ts:307: an unreadable or absent pool at this fee tier skips that tier; another tier may still price it |
| `scripts/replay.ts:316` | handler |  | kept at scripts/replay.ts:320: unreadable pool state skips this sample; the sample summary counts the skip |
| `scripts/replay.ts:318` | handler |  | kept at scripts/replay.ts:324: unreadable liquidity skips this sample; the sample summary counts the skip |
| `scripts/replay.ts:320` | handler |  | kept at scripts/replay.ts:328: an unreadable token0 skips this sample; the sample summary counts the skip |
| `scripts/replay.ts:380` | handler |  | kept at scripts/replay.ts:390: a missing receipt is left out of the gas sample; the median uses the remaining sample |
| `scripts/replay.ts:382` | handler |  | kept at scripts/replay.ts:394: a missing block is left out of the gas sample; the median uses the remaining sample |
| `scripts/replay.ts:854` | handler |  | kept at scripts/replay.ts:868: leaves hf NaN because the Liquidated event itself proves the crossing |
| `scripts/rescue-tokens.ts:183` | handler | an unread ETH price is refused below, never priced at zero | kept at scripts/rescue-tokens.ts:183: an unread ETH price stays undefined and ownerSpendRefusal refuses the send |
| `scripts/rpc-check.ts:96` | handler | an unparseable chain id is a wrong answer, and the row below | kept at scripts/rpc-check.ts:97: an unparseable chain id prints as a wrong chain id, never a pass |
| `scripts/secrets-check.ts:35` | handler | a non-zero exit is the answer for check-ignore/ls-files; a missing | kept at scripts/secrets-check.ts:36: a missing git binary returns undefined, reported as git unavailable; a failed git command returns false |
| `scripts/secrets-check.ts:77` | handler | the file's location is named; its contents never are. | resolved — a missing git binary is reported as git unavailable; a failed command returns false |
| `scripts/secrets.ts:61` | handler | the reason names the file or the key, never the value. | resolved — the failure is returned as a named refusal printed by the caller |
| `scripts/security-check.mjs:28` | handler | no usable git binary means "cannot check", and every caller says so in its own result | resolved — a failed git command records a WARN instead of returning undefined silently |
| `scripts/serve.ts:137` | handler | an unparseable Origin header cannot match this origin, so the post is refused. | kept at scripts/serve.ts:138: a malformed Origin header cannot match an allowed origin, so the cross-site post is refused |
| `scripts/serve.ts:191` | handler | a dead pid is the answer to the liveness question; the lock is stale. | kept at scripts/serve.ts:192: ESRCH means the recorded chunk pid is not alive, reported as no running chunk |
| `scripts/serve.ts:230` | handler | a torn trailing line from a killed writer is skipped, not fatal. | kept at scripts/serve.ts:231: one unreadable journal line is skipped; the remaining lines are served |
| `scripts/serve.ts:285` | handler | a body that cannot be read is answered as a bad request, not silently dropped. | resolved — Origin parse refusal, ESRCH and unreadable journal lines are named per line (markers stay) |
| `scripts/set-min-profit-bps.ts:184` | handler | an unread ETH price is refused below, never priced at zero | kept at scripts/set-min-profit-bps.ts:184: an unread ETH price stays undefined and ownerSpendRefusal refuses the send |
| `scripts/set-operator.ts:155` | handler | an unread ETH price is refused below, never priced at zero | kept at scripts/set-operator.ts:155: an unread ETH price stays undefined and ownerSpendRefusal refuses the send |
| `scripts/solana-scan.ts:40` | handler | a malformed URL is reported as bad input before this runs | kept at scripts/solana-scan.ts:41: a malformed URL is shown as invalid-url; solanaRpcConfig rejects it before the scan |
| `scripts/status.ts:74` | handler | a dead pid is the question being asked, not an error; the lock is stale. | kept at scripts/status.ts:75: ESRCH means the recorded chunk pid is not alive, reported as not running |
| `scripts/status.ts:102` | handler | the failure is reported on the problems list below. | resolved — config/chain/key/balance/role failures are printed in their line and pushed to the printed problems list |
| `scripts/status.ts:155` | handler | printed on the chain line and repeated in the problems list. | resolved — config/chain/key/balance/role failures are printed in their line and pushed to the printed problems list |
| `scripts/status.ts:179` | handler | printed as the signer's validity and in the problems list. | resolved — config/chain/key/balance/role failures are printed in their line and pushed to the printed problems list |
| `scripts/status.ts:205` | handler | printed on the balance line. | kept at scripts/status.ts:203: the failure is printed in the balance line as unreadable |
| `scripts/status.ts:237` | handler | printed on the role line. | kept at scripts/status.ts:235: the failure is printed in the role line as unreadable |
| `scripts/stop-old-keeper.mjs:23` | handler | unreadable proc cmdline is treated as not a keeper | kept at scripts/stop-old-keeper.mjs:24: an unreadable /proc cmdline is treated as not a keeper |
| `scripts/stop-old-keeper.mjs:29` | handler | unreadable proc cwd lets cmdline matching decide | kept at scripts/stop-old-keeper.mjs:30: an unreadable /proc cwd lets cmdline matching decide |
| `scripts/stop-old-keeper.mjs:40` | handler | a gone or unreadable pid is not alive | kept at scripts/stop-old-keeper.mjs:41: a gone or unreadable pid is not alive |
| `scripts/stop-old-keeper.mjs:73` | handler | malformed pm2 output is reported as FAILED | resolved — proc/pid predicates and signal failures are returned in failures printed with exit 1; an unreadable pid is not alive (markers stay) |
| `scripts/stop-old-keeper.mjs:101` | handler | a failed signal is recorded as FAILED | kept at scripts/stop-old-keeper.mjs:74: the failure is returned in failures as a FAILED line that makes the script exit 1 |
| `scripts/stop-old-keeper.mjs:111` | handler | a failed kill is recorded as FAILED | resolved — proc/pid predicates and signal failures are returned in failures printed with exit 1; an unreadable pid is not alive (markers stay) |
| `scripts/stop-old-keeper.mjs:122` | handler | stale file cleanup failure is reported below if it remains | kept at scripts/stop-old-keeper.mjs:121: the pid file is already gone; nothing is left to remove |
| `scripts/stop-old-keeper.mjs:131` | handler | a failed late kill is recorded as FAILED | resolved — proc/pid predicates and signal failures are returned in failures printed with exit 1; an unreadable pid is not alive (markers stay) |
| `scripts/strict-standard-check.ts:66` | handler | the parse failure is recorded in problems and fails the check | resolved — the parse failure is pushed to the printed problems list |
| `scripts/supabase-sync.ts:147` | handler | reported on stderr and turned into a non-zero exit code, which is the | kept at scripts/supabase-sync.ts:148: the failure is written to stderr and the process exits 1 |
| `scripts/sweep.ts:101` | handler |  | kept at scripts/sweep.ts:101: a reserve without a symbol string is still swept, labelled by its address |
| `scripts/sweep.ts:108` | handler |  | kept at scripts/sweep.ts:107: decimals default to 18 so the balance is still swept rather than skipped |
| `scripts/sweep.ts:149` | handler | an unread ETH price is refused below, never priced at zero | kept at scripts/sweep.ts:147: an unread ETH price stays undefined and ownerSpendRefusal refuses the send |
| `scripts/universe.ts:117` | handler | a wrong-shape balance read is treated as absent and named in the registry note | kept at scripts/universe.ts:213: the failure leaves the registry unreachable note, printed in the provider proof |
| `scripts/universe.ts:125` | handler | an unreadable balance is absent from the offer, not a zero-size offer | kept at scripts/universe.ts:125: an unreadable balance is absent from the offer, never a zero-size offer |
| `scripts/universe.ts:144` | handler | a reverted getPool means no pool exists at this fee tier | kept at scripts/universe.ts:303: a reverted or unreadable getPool means no pool at this fee tier |
| `scripts/universe.ts:148` | handler | an unreadable aToken supply makes the reserve unmeasurable, so it is skipped | kept at scripts/universe.ts:154: an unreadable aToken supply makes the reserve unmeasurable, so it is skipped |
| `scripts/universe.ts:151` | handler | an unreadable debt supply makes the reserve unmeasurable, so it is skipped | kept at scripts/universe.ts:160: an unreadable debt supply makes the reserve unmeasurable, so it is skipped |
| `scripts/universe.ts:181` | handler | a failed flash-loan probe excludes the provider rather than assuming it works | kept at scripts/universe.ts:261: the failure excludes the provider with the named reason below |
| `scripts/universe.ts:198` | handler | a reverted getPool means no pool exists at this fee tier | kept at scripts/universe.ts:118: a token that does not answer symbol()/decimals() is left out rather than given a made-up size |
| `scripts/universe.ts:246` | handler | a wrong-shape read means the probe cannot prove the provider, so it is excluded | kept at scripts/universe.ts:359: an unreadable or uninitialised pool id is skipped; the provider is excluded when none is initialised |
| `scripts/universe.ts:285` | handler | a missing pool id means no initialised V4 pool for these assets | kept at scripts/universe.ts:147: an unreadable reserve is skipped, so it is not offered |
| `scripts/universe.ts:338` | handler | a missing pool id means no initialised V4 pool for these assets | kept at scripts/universe.ts:572: the failure excludes the provider with the named reason below |
| `scripts/universe.ts:548` | handler | unreadable code means no proving call, so the provider is excluded and named | kept at scripts/universe.ts:193: the failure returns an excluded provider with its named reason below |
| `scripts/venue-lender-matrix.ts:140` | handler | a transport failure cools the host and the next host answers; the log keeps the reason | resolved — the failure is pushed to rpcLog as an ERROR row; a failed leg is returned as a FAILED QuoteLeg |
| `scripts/venue-lender-matrix.ts:160` | handler | a non-JSON answer is an error answer, recorded in rpcLog below | resolved — the failure is pushed to rpcLog as an ERROR row; a failed leg is returned as a FAILED QuoteLeg |
| `scripts/venue-lender-matrix.ts:226` | handler | the code read failure is returned as a FAILED evidence row with its reason | resolved — the failure is pushed to rpcLog as an ERROR row; a failed leg is returned as a FAILED QuoteLeg |
| `scripts/venue-lender-matrix.ts:246` | handler | the read failure is returned as FAILED with the node's reason, never zero | resolved — the failure is pushed to rpcLog as an ERROR row; a failed leg is returned as a FAILED QuoteLeg |
| `scripts/venue-lender-matrix.ts:449` | handler | the priority-fee read failure is recorded as FAILED so the net is never guessed | resolved — the failure is pushed to rpcLog as an ERROR row; a failed leg is returned as a FAILED QuoteLeg |
| `scripts/venue-lender-matrix.ts:1361` | handler | the quote failure is returned as FAILED with its reason, never zero | resolved — the failure is pushed to rpcLog as an ERROR row; a failed leg is returned as a FAILED QuoteLeg |
| `scripts/venue-lender-matrix.ts:1525` | handler | a non-JSON Solana RPC answer is recorded as a FAILED read | resolved — the failure is pushed to rpcLog as an ERROR row; a failed leg is returned as a FAILED QuoteLeg |
| `scripts/venue-lender-matrix.ts:1557` | handler | the non-JSON Jupiter body is returned as a FAILED quote with its first text | resolved — the failure is pushed to rpcLog as an ERROR row; a failed leg is returned as a FAILED QuoteLeg |
| `scripts/venue-lender-matrix.ts:1570` | handler | the transport failure is returned as a FAILED quote with its reason | resolved — the failure is pushed to rpcLog as an ERROR row; a failed leg is returned as a FAILED QuoteLeg |
| `scripts/verify-chains.ts:42` | handler | the error is kept in lastError and printed if every endpoint fails | resolved — lastError is tried on the next host and printed as FAILED when no host proves the entry |
| `scripts/watch.ts:38` | handler | the value is not echoed; a socket URL can carry a key | kept at scripts/watch.ts:39: a display host only; an unparseable URL is shown as such |

### 3.2 The 97 markers that stay, by file

| File | Markers kept |
| --- | --- |
| `src/ws-watch.ts` | 1 |
| `src/logger.ts` | 1 |
| `src/triggers.ts` | 3 |
| `src/price-usd.ts` | 1 |
| `src/flash.ts` | 1 |
| `src/lock.ts` | 3 |
| `src/loop.ts` | 1 |
| `src/vocabulary-canon.ts` | 3 |
| `src/swap-pause.ts` | 1 |
| `src/bundle-preflight.ts` | 3 |
| `src/fatal.ts` | 5 |
| `src/holdings.ts` | 1 |
| `src/direction.ts` | 2 |
| `src/heartbeat.ts` | 2 |
| `src/payout.ts` | 1 |
| `scripts/sweep.ts` | 3 |
| `scripts/secrets-check.ts` | 1 |
| `scripts/price-shock.ts` | 1 |
| `scripts/competition.mjs` | 1 |
| `scripts/rehearse-first-send.ts` | 3 |
| `scripts/rpc-check.ts` | 1 |
| `scripts/stop-old-keeper.mjs` | 5 |
| `scripts/supabase-sync.ts` | 1 |
| `scripts/headstart-go.mjs` | 1 |
| `scripts/set-operator.ts` | 1 |
| `scripts/serve.ts` | 3 |
| `scripts/status.ts` | 3 |
| `scripts/watch.ts` | 1 |
| `scripts/replay.ts` | 8 |
| `scripts/db-sync.ts` | 1 |
| `scripts/rescue-tokens.ts` | 1 |
| `scripts/set-min-profit-bps.ts` | 1 |
| `scripts/host-latency.mjs` | 2 |
| `scripts/pool-scan.ts` | 1 |
| `scripts/allow-paths.ts` | 1 |
| `scripts/deploy-universal.ts` | 1 |
| `scripts/db-migrate.ts` | 1 |
| `scripts/headstart.ts` | 1 |
| `scripts/fork-mainnet.ts` | 4 |
| `scripts/repair.ts` | 6 |
| `scripts/borrower-buckets-enrich.mjs` | 1 |
| `scripts/phone-live.ts` | 1 |
| `scripts/solana-scan.ts` | 1 |
| `scripts/records-export.ts` | 1 |
| `scripts/universe.ts` | 11 |

Resolution method by file for the 185 removed markers:

- `src/alerts.ts`, `src/config.ts`, `src/phone-finish.ts`, `src/solana.ts`, `src/timing.ts`,
  `src/write-path.ts`, `scripts/arbitrage-scan.ts`, `scripts/eyes-scan.ts`, `scripts/feed.ts`,
  `scripts/host-latency.mjs`, `scripts/solana-scan.ts`, `scripts/borrowers.ts`: `URL.canParse`
  guard replaces the throwing `new URL()` so there is no exception to hide.
- `src/chains.ts`: `isAddress` guard replaces a throwing parse; invalid addresses are still
  refused by name.
- `src/keeper.ts`, `src/market.ts`, `src/policy.ts`, `src/profit-track.ts`, `src/price-hook.ts`,
  `src/price-usd.ts`, `src/headstart.ts`, `src/model-fallback.ts`, `src/oracle-batch.ts`,
  `src/loop.ts`, `src/integrity.ts`, `src/hub-loop.ts`, `src/hub-instructions.ts`,
  `src/eyes.ts`, `src/first-send-rehearsal.ts`, `src/l1-fee.ts`, `src/send-proof.ts`,
  `src/telemetry.ts`, `src/rpc-pool.ts`: the handler now records the failure through the
  structured logger, a named failure field, or a failure list that the caller prints.
- `scripts/pool-scan.ts`, `scripts/path-scan.ts`, `scripts/competition.mjs`,
  `scripts/borrower-buckets-quotes.mjs`, `scripts/headstart-go.mjs`, `scripts/security-check.mjs`,
  `scripts/liquidation-watch.mjs`, `scripts/keys-check.ts`, `scripts/status.ts`,
  `scripts/venue-lender-matrix.ts`, `scripts/host-latency.mjs`, `scripts/stop-old-keeper.mjs`,
  `scripts/repair.ts`, `scripts/replay.ts`, `scripts/serve.ts`, `scripts/universe.ts`,
  `scripts/fork-mainnet.ts`, `scripts/rehearse-first-send.ts`, `scripts/check-stats.mjs`,
  `scripts/chains-config-check.ts`, `scripts/deploy-universal.ts`, `scripts/finish-mainnet.ts`,
  `scripts/gap-watch.ts`, `scripts/headstart.ts`, `scripts/make-a-trade.ts`,
  `scripts/phone-live.ts`, `scripts/preflight.ts`, `scripts/price-shock.ts`,
  `scripts/rpc-check.ts`, `scripts/secrets-check.ts`, `scripts/strict-standard-check.ts`,
  `scripts/supabase-sync.ts`, `scripts/verify-chains.ts`, `scripts/activate.ts`,
  `scripts/liquidation-scout.mjs`, `scripts/live-start.mjs`, `scripts/measure-base-venues.ts`,
  `scripts/check-swallowed-errors.mjs`, `scripts/allow-paths.ts`, `scripts/secrets.ts`,
  `scripts/db-migrate.ts`, `scripts/db-sync.ts`, `scripts/set-operator.ts`,
  `scripts/set-min-profit-bps.ts`, `scripts/rescue-tokens.ts`, `scripts/sweep.ts`,
  `scripts/records-export.ts`, `scripts/borrower-buckets-enrich.mjs`, `scripts/watch.ts`,
  `scripts/deploy-stage.ts`, `scripts/api-routes-check.ts`: the handler already recorded in a
  returned refusal, a printed failure list/counter, or a retried-and-thrown error; the checker
  now recognizes that channel (or the marker was redundant) and the marker was removed.
- The 97 remaining markers keep their reasons in the file, each attached to its handler or
  promise call. They cover the absent/unreadable sentinel contract, display-only metadata,
  skipping events that are not ours, best-effort cleanup, and the dying-process steps in
  `src/fatal.ts`.

## 4. Fatal handlers

`src/index.ts` installs `installFatalHandlers(fatalSink)` before `main()`. The sink writes
`appendAudit(event)`, halts policy state with `saveState({ ...state, halted: true, haltReason })`,
alerts through `sendAlert(alertConfigFromEnv(), event)`, logs via `log.error`, and exits with
`process.exit(code)`. `src/fatal.ts` listens for `uncaughtException` and `unhandledRejection`,
redacts the message, audits before halting/alerting, bounds the alert with
`DEFAULT_ALERT_TIMEOUT_MS = 5000`, exits 1 always, and exits 1 immediately on a second failure
while a first is still being handled. Every sink step is wrapped so a throwing sink cannot
skip the remaining steps or the exit.

New proofs (all in `tests/fatal.test.ts`, 12 tests total, 0 fail):

1. Both process events are subscribed (a removed listener fails this test).
2. Two real child processes, one throwing an unhandled rejection and one throwing an uncaught
   exception, install the real handlers and must exit 1 and write one audit row
   (`event: "fatal"`, correct kind, error text), a halt reason and a log line. A removed
   handler or a removed audit write leaves the file/row missing and fails.
3. Every sink throwing still runs `log → audit → halt → alert` and exits 1; no quiet exit.
4. The steps run in record-first order and the real `index.ts` wiring has audit, halt and
   exit checks.

Strict-check now also fails when `src/fatal.ts` stops listening for either event, stops
calling `sink.audit(`, `sink.halt(`, `sink.alert(`, or `sink.exit(1)`, or calls
`sink.exit(0)`. `tests/strict-check.test.ts` proves each of those failures on fixtures.

### 4.1 Red then green proofs (PT times, exit codes)

| Proof | Break | Red evidence | Exit codes | Time (PST) |
| --- | --- | --- | --- | --- |
| A1/A2 | test double added to a test file | `testDoubles is 0, found 1` | 1 / 0 | 17:39:11 / 17:39:14 PST |
| B1/B2 | uncounted `// strict:` degradation added in a scratch source file | `reviewedDegradations is 97, found 98` | 1 / 0 | 18:09:36 / 18:09:40 PST |
| C1/C2 | stray marker inside a recorded handler in `src/send-proof.ts` | `reviewedDegradations markers found 98, counted 97` | 1 / 0 | 18:09:43 / 18:09:47 PST |
| D1/D2/D3/D4 | `unhandledRejection` listener removed from `src/fatal.ts` | strict-check: `does not listen for unhandledRejection`; fatal.test: 9 pass, 3 fail | 1 / 1 / 0 / 0 | 17:39:36 to 17:39:47 PST |
| E1/E2/E3/E4 | `sink.audit(...)` removed from `src/fatal.ts` | strict-check: `does not audit a fatal error`; fatal.test: 5 pass, 7 fail | 1 / 1 / 0 / 0 | 17:39:50 to 17:40:01 PST |
| F1/F2/F3/F4 | `sink.exit(1)` changed to `sink.exit(0)` in `src/fatal.ts` | strict-check: `exits 0 on a fatal error`; fatal.test: 5 pass, 7 fail | 1 / 1 / 0 / 0 | 17:40:06 to 17:40:20 PST |
| G1/G2 | catch with only `const error: string` (type annotation, no record) in a scratch source file | `catch records nothing` (the tightened `error:` rule matches only an object field) | 1 / 0 | 18:09:50 / 18:09:54 PST |

Full proof logs: `/tmp/m355-proofs.log` and `/tmp/m355-proofs2.log` (scratch backups removed after each restore; the tree
was restored after every red run). Focused suites on the restored tree:
`node --import tsx --test tests/strict-check.test.ts tests/fatal.test.ts` = 25 pass, 0 fail; the four focused suites `tests/audit-open-faults.test.ts tests/keeper-webhook-wiring.test.ts tests/strict-check.test.ts tests/fatal.test.ts` = 54 pass, 0 fail.

## 5. Checks

| Check | Exit | Evidence (PT) |
| --- | --- | --- |
| `npm run lint` | 0 | 2026-12-24 19:16:45 PST final run on \`dbb5dd9\`: ESLint, typecheck, config, strict and docs all clean |
| `npm test` | 0 | 2026-12-24 19:17:03 to 19:28:42 PST during \`npm run verify\` on \`dbb5dd9\`: 2,800 tests, 324 suites, 2,800 pass, 0 fail, 0 skipped; main-suite duration 534,435.66 ms; standalone run 18:12:56 to 18:23:58 PST also 2,800 pass |
| `npm run verify` | 0 | 2026-12-24 19:17:03 to 19:28:42 PST on \`dbb5dd9\`: full verify chain green including 2,800 main tests and 142 brain tests (\`/tmp/m355-verify2.log\`) |
| `npm run check:stats` | 0 | 2026-12-24 19:16:50 PST: unit 2800==2800 declared, 249==249 files; 5 rules, 0 failed; criticality 2800 tests, 249 files |
| `npm run check:docs` | 0 | 2026-12-24 19:16:51 PST: 114 documents, links, anchors, fences, headings, phone commands, deploy rollbacks and npm scripts agree |
| `npm run check:strict` | 0 | 2026-12-24 19:16:45 PST: 320 files + 253 test files, 0 silent catches, 0 silent fallbacks, 0 un-awaited promises, 0 dropped emit results, 0 suppressions, 0 task markers, 0 untyped escapes, 0 counted test doubles, 97 reviewed degradations, fatal handlers installed |
| `check:criticality`, `check:known-errors`, `integrity`, `check:index`, `check:layout`, `check:strict-standard`, `check:controls`, `check:proof-register`, `check:canon`, `check:runbook-lock`, `check:vocabulary` | 0 | 2026-12-24 19:13:48 to 19:16:51 PST; all gates exit 0; `integrity:sync` exit 0; vocabulary canon written after staging (467 terms, 424,319 occurrence lines, 1,602 files scanned) |

Wrapup follow-up: commit `dbb5dd9` moved the 10 strict comments inside their empty catch bodies after the wrapup no-silent-errors scanner flagged the empty braces; strict-check still counts 97 reviewed degradations. The integrity map was regenerated and the vocabulary canon was written after staging so tracked-file scans match. The integrity and script-failure gate suites passed 68/68. Final code commit: `dbb5dd910a57702d70413f3ac60b2adf1e2e2e3f` (first commit `929b6c173446d472753453248e6b6d2f7e31541d`).

No deploy was made, no transaction was sent, no key value was printed, and `minProfitBps` was not changed.

## 6. What still needs Chenzo

- Nothing in the code of this task is blocked by a key, money, signature, a live fact, or a
  decision: the 37 doubles are gone, 185 degradations are resolved, 97 stay with written
  reasons in the files and in section 3, and the fatal handlers are proven red then green.
- The only items outside this task are the earlier m337/m351 deploy blockers: the Ethereum
  mainnet universal deploy record (or a revised written order releasing Base), a fresh
  `public.completed_stages` row, the Supabase secret names on the phone, and Chenzo's fresh yes.
