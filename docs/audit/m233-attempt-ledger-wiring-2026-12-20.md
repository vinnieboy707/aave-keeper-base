# m233 attempt fee-ledger wiring (2026-12-20)

[← docs map](../INDEX.md)

Reviewer: Freebuff for Chenzo (m233). This change sits on the keeper send path.
No live send was made, no key was read, no real RPC was contacted and no test
could broadcast. Every test uses a scripted chain client, a fake transaction
writer and a fake Supabase endpoint. All California times are
America/Los_Angeles (PST, UTC-8 on this date).

Source files were read at 2026-12-20 09:12-09:19 PST (17:12-17:19 UTC).

## 1. Why this change exists

m226 (commit `213f12d`) added `writeAttemptFeeLedger` at `src/fee-ledger.ts:94`.
m230 (commit `9adafe4`) found 0 call sites in `src/` and `scripts/`. The keeper
called only `writeSendFeeLedger` on the confirmed success path, so a refused or
losing attempt wrote no fee-ledger row.

After this change the confirmed success path is unchanged. It still builds the
two `gas` and `flash_loan_fee` rows through `fileFeeLedger` at
`src/keeper.ts:1662`:

```text
src/keeper.ts
  1649    const trade = appendTrade({
  1650      hash,
  1651      opp,
  1652      status: 'success',
  1653      receipt,
  1654      profitRaw: payoutProfit,
  1655      flashFeeRaw: payoutFlashFee,
  1656      ethUsd8: confirmedEthUsd8,
  1657    });
  1658    if (trade === undefined) {
  1659      log.error(`fee ledger rows NOT written for ${hash}: the trade audit line could not be recorded`);
  1660      notify('error', 'fee ledger write failed', { hash, error: 'trade audit line missing' });
  1661    } else {
  1662      fileFeeLedger(
  1663        { seq: sentSeq, ts: new Date(sentAt).toISOString(), hash, user: opp.user },
  1664        trade,
  1665      );
  1666    }
```

`fileFeeLedger` calls `writeSendFeeLedger` at `src/keeper.ts:803` (it was line
796 before the 7-line import change). No line of that path changed.

## 2. Refusal and early-return paths between the decision to send and the send

The decision is made in `actOn` at `src/keeper.ts:1927`. The paths below are
after `best` is chosen at line 2030 and before a transaction is broadcast, plus
the below-floor confirmation path.

| Path | Line | Reason it returns | Wired |
| --- | --- | --- | --- |
| live mode has no wallet | 2019-2027 | `live mode without a wallet — nothing can be sent` | yes, rule `wallet` |
| duplicate tick while sending, in flight or outstanding | 2031 | no single reason; a second attempt for the same borrower does not start | no, named in section 6 |
| contract owner unreadable (payee) | 2038-2045 | `the contract owner could not be read, so the payout cannot be checked; refusing to send blind` | yes, rule `payee` |
| payout balance read failed | 2065-2073 | `cannot read the payout balance before sending, refusing to send: <message>` | yes, rule `balance` |
| balance remained undefined | 2075 | follows the same failed read; no second row | covered by line 2070 |
| `checkCaps` refusal inside `broadcast` on the simulated path | 2181-2186 | `spend.reason` and `spend.rule` | yes when `via === 'simulated'` |
| send path returned no hash on the simulated path | 2196-2201 | `not broadcast: the send path returned without a hash` | yes when `via === 'simulated'` |
| pre-signed payload stale or unusable | 2212-2306 | `pre-signed transaction unusable (<rule>): <reason>` | no, it falls through to a fresh bid at line 2309 |
| pre-signed send rejected | 2293-2302 | `pre-signed send rejected, falling back to simulation: <message>` | no, it falls back to the simulated path |
| bundle send refused inside the pre-signed send | 2241 | `sendBundle` throws; caught at 2293 and falls back | no, it falls back |
| `bidFor` refusal callback: base fee or ETH/USD unreadable | 2426 | rule `eth_usd_unavailable` or `base_fee` | yes, callback at 2312 |
| `bidFor` refusal callback: no wallet | 2431 | rule `wallet` | yes, callback at 2312 |
| `bidFor` refusal callback: operator balance unreadable | 2443 | rule `balance` | yes, callback at 2312 |
| `bidFor` refusal callback: contest refused | 2467 | rule `contest`, `tip.reason` | yes, callback at 2312 |
| `bidFor` refusal callback: no profitable bid | 2511 | `result.rule` and `result.reason` (for example `feeBudget`) | yes, callback at 2312 |
| `bidFor` refusal callback: `checkCaps` refused the bid | 2533 | `spend.rule` and `spend.reason` | yes, callback at 2312 |
| `bidFor` threw unexpectedly | 2315-2324 | `cannot read the base fee, not sending: <message>` | yes, rule `base_fee` |
| `bid === undefined` | 2325 | the callback already filed the reason | covered by callback at 2312 |
| `sent === undefined` after simulated broadcast | 2340-2344 | the simulated refusal was already filed at 2183 or 2199 | covered at source |
| send threw: simulation revert, pre-send guard, caps or wallet error | 2385-2390 | first line of the error | yes, rule `send_failed` |
| send made, receipt unconfirmed | 1372-1400 | `failure ?? 'receipt unavailable'`, net 0 | yes, id is the tx hash |
| send made, transaction reverted | 1402-1422 | `reverted in block <n>`, net is minus gas and L1 | yes, id is the tx hash |
| send made, confirmed trade nets below the floor | 1472-1497 and 1318-1337 | zero or below reason, or `net USD <x> is below the profit floor ...` | yes, id is the tx hash |

Pasted lines for the wired refusal sites:

```text
src/keeper.ts
  2019    if (wallet === undefined) {
  2020      const reason = 'live mode without a wallet — nothing can be sent';
  2021      log.warn(reason);
  2022      const first = viable[0];
  2023      if (first !== undefined) {
  2024        fileRefusedAttempt(first, 'wallet', reason);
  2025        hook?.(first, 'wallet', reason);
  2026      }
  2027      return emitted;
  2028    }
  2030    const best = viable[0];
  2031    if (best === undefined || sending || inFlight.has(best.user) || outstanding.has(best.user)) return emitted;
  2037    const payee = mode === 'flash' ? await payeeAddress() : undefined;
  2038    if (mode === 'flash' && payee === undefined) {
  2039      const reason = 'the contract owner could not be read, so the payout cannot be checked; refusing to send blind';
  2040      log.error(`send REFUSED (payee): ${reason}`);
  2041      appendAudit({ event: 'refused', rule: 'payee', user: best.user, reason });
  2042      notifyKeeper(webhook, { kind: 'balance_problem', subject: 'contract owner', detail: reason });
  2043      fileRefusedAttempt(best, 'payee', reason);
  2044      hook?.(best, 'payee', reason);
  2045      return emitted;
  2046    }
  2065        .catch((err: unknown) => {
  2066          const message = err instanceof Error ? (err.message.split('\n')[0] ?? String(err)) : String(err);
  2067          const reason = `cannot read the payout balance before sending, refusing to send: ${message}`;
  2068          log.warn(reason);
  2069          notifyKeeper(webhook, { kind: 'balance_problem', subject: 'payout balance', detail: message });
  2070          fileRefusedAttempt(best, 'balance', reason);
  2071          hook?.(best, 'balance', message);
  2072          return undefined;
  2073        });
  2075    if (balanceBefore === undefined) return emitted;
```

```text
src/keeper.ts
  2181          // The armed path falls back to a fresh simulated bid below, so only
  2182          // the simulated path's cap refusal ends the attempt here.
  2183          if (via === 'simulated') fileRefusedAttempt(best, spend.rule, spend.reason);
  2184          hook?.(best, spend.rule, spend.reason);
  2185          return undefined;
  2186        }
  2187        const id = propose(fee);
  2188        let sent: ActResult | undefined;
  2189        try {
  2190          sent = await sendAndCharge(() => send(l1Usd, l1Wei), charge(fee, via));
  2191        } catch (err) {
  2192          const message = err instanceof Error ? (err.message.split('\n')[0] ?? 'unknown') : String(err);
  2193          discard(id, `send failed: ${message}`);
  2194          throw err;
  2195        }
  2196        if (sent === undefined) {
  2197          const reason = 'not broadcast: the send path returned without a hash';
  2198          discard(id, reason);
  2199          if (via === 'simulated') fileRefusedAttempt(best, 'not_broadcast', reason);
  2200          return undefined;
  2201        }
```

```text
src/keeper.ts
  2312        const bid = await bidFor(best, false, (rule, reason) => {
  2313          fileRefusedAttempt(best, rule, reason);
  2314          hook?.(best, rule, reason);
  2315        }).catch(
  2316          (err: unknown) => {
  2317            const message = err instanceof Error ? (err.message.split('\n')[0] ?? String(err)) : String(err);
  2318            const reason = `cannot read the base fee, not sending: ${message}`;
  2319            log.warn(reason);
  2320            fileRefusedAttempt(best, 'base_fee', reason);
  2321            hook?.(best, 'base_fee', message);
  2322            return undefined;
  2323          },
  2324        );
  2325        if (bid === undefined) return emitted;
```

```text
src/keeper.ts
  2385    } catch (err) {
  2386      const message = err instanceof Error ? (err.message.split('\n')[0] ?? '') : String(err);
  2387      fileRefusedAttempt(best, 'send_failed', message === '' ? 'send failed without a message' : message);
  2388      hook?.(best, 'send_failed', message);
  2389      await punishOrForgive(best.user, message);
  2390    } finally {
```

Paths that fall back and do not end the attempt, pasted for the record:

```text
src/keeper.ts
  2226        if (!path.ok) log.info(`pre-signed payload dropped: ${path.reason}`);
  2293          ).catch((err: unknown) => {
  2294            // A rejected raw transaction (nonce taken, protocol error) must not
  2295            // block the normal path.
  2296            log.warn(
  2297              `pre-signed send rejected, falling back to simulation: ${
  2298                err instanceof Error ? err.message.split('\n')[0] : String(err)
  2299              }`,
  2300            );
  2301            return undefined;
  2302          });
  2303        } else {
  2304          log.info(`pre-signed transaction unusable (${verdict.rule}): ${verdict.reason}`);
  2305        }
  2306        armed = undefined;
  2307      }
  2309      if (sent === undefined) {
```

## 3. The below-floor send path and the row fields

`persistAttempt` at `src/keeper.ts:1292` now files one attempt row when the
8-decimal net is below the 8-decimal floor. The floor is the repo rule at
`src/roll.ts:511-516`: `floorUsd = gasUsd + l1FeeUsd + 0.01 USD in 8 decimals`,
and a below-floor row needs a non-empty reason.

```text
src/keeper.ts
  1318      const gasUsd8 = toUsd8Int(input.gasUsd);
  1319      const l1FeeUsd8 = toUsd8Int(input.l1FeeUsd);
  1320      const netUsd8 = toUsd8Int(input.netUsd);
  1321      const marginUsd8 = BigInt(Math.round(DEFAULT_MIN_PROFIT_OVER_GAS_USD * 100_000_000));
  1322      const floorUsd8 = gasUsd8 + l1FeeUsd8 + marginUsd8;
  1323      if (netUsd8 < floorUsd8) {
  1324        const fallbackReason =
  1325          `net USD ${input.netUsd.toFixed(4)} is below the profit floor USD ${(Number(floorUsd8) / 1e8).toFixed(4)} after gas and L1 fee`;
  1326        fileAttemptLedger({
  1327          id: hash,
  1328          route: routeKey(opp.user, opp.debtAsset.address, opp.collateralAsset.address),
  1329          sizeUsd: toUsd8Int(opp.debtToCoverUsd),
  1330          gasUsd: gasUsd8,
  1331          l1FeeUsd: l1FeeUsd8,
  1332          flashFeeUsd: toUsd8Int(attemptContext.flashFeeUsd),
  1333          netUsd: netUsd8,
  1334          reason: input.reason === undefined || input.reason.trim() === '' ? fallbackReason : input.reason,
  1335          ts: new Date(sentAt).toISOString(),
  1336        });
  1337      }
```

For every row, `fileAttemptLedger` at `src/keeper.ts:830` passes the configured
chain `chainEntry(cfg.chainId).name` to `writeAttemptFeeLedger`. The writer
(`src/fee-ledger.ts:94`) builds one `kind: 'other'` row through
`buildPublicAttemptFeeLedgerRow` (`src/roll.ts:507`). The row carries:

| Field | Source for a refusal | Source for a below-floor send |
| --- | --- | --- |
| `ts` | refusal UTC ISO time (`fileRefusedAttempt`, line 872) | `sentAt` UTC ISO time (line 1335) |
| `chain` | `chainEntry(cfg.chainId).name` (line 834) | same |
| `tx_hash` and `trade_hash` | `refused:<rule>:<user>:<ms>:<seq>` (line 875) | the transaction hash |
| `detail.route` | `routeKey(user, debt, collateral)` (line 876) | same (line 1328) |
| `detail.size_usd` | `opp.debtToCoverUsd` in 8 decimals | same |
| `detail.gas_usd` | `opp.gasUsd` estimate in 8 decimals | actual `input.gasUsd` in 8 decimals |
| `detail.l1_fee_usd` | `opp.l1FeeUsd ?? 0` in 8 decimals | actual `input.l1FeeUsd` in 8 decimals |
| `detail.flash_fee_usd` | `debtToCoverUsd * flashFeeBps / 10000` in 8 decimals | `attemptContext.flashFeeUsd` in 8 decimals |
| `detail.net_usd` | `0`, because no trade happened | actual net in 8 decimals (negative on a revert) |
| `detail.floor_usd` | `gas + l1 + 1000000` by `src/roll.ts:511-513` | same with the actual gas and L1 |
| `detail.reason` | `refused (<rule>): <reason>` (line 882) | `persistAttempt` reason, or the fallback at line 1324 |
| `detail.outcome` | `FAILED` and `profitable: false` because net 0 is below the floor | `FAILED` when below the floor |

## 4. A ledger failure never changes the decision

`fileAttemptLedger` (`src/keeper.ts:830-862`) never awaits the write on the
keeper flow. The job runs in an async block, catches a rejected write and logs
`attempt fee ledger write FAILED for <id>: <reason>; run npm run supabase:sync
to retry` at error level, then sends an error alert named `attempt fee ledger
write failed`. The job is added to `pending` so a clean stop waits for it.
`fileRefusedAttempt` (`src/keeper.ts:870-890`) also catches a synchronous throw
while building the row and logs the same error level. No catch is silent.

The tests that prove this use `tests/keeper-send-ledger.test.ts` with
`feeWriteFails: true`. The fake Supabase endpoint returns HTTP 500
`fee ledger refused by fake`; the fake client never reaches a real RPC or the
live Supabase project.

- `a failing attempt ledger writer does not stop or change the send decision`
  (line 915): reverted send, writer refused. One transaction is still sent,
  the trade is still recorded as `revert`, the error is logged with the hash and
  `fee_ledger insert failed (0/1, http 500): fee ledger refused by fake`, and an
  error alert is raised.
- `a failing attempt ledger writer keeps a refused send refused and logs at
  error level` (line 944): unreadable contract owner, writer refused. Zero
  transactions are sent, the `payee` refusal is still in the audit chain, and
  the attempt write failure is logged at error level with an error alert.

## 5. Red then green proofs

Keeper file before the proofs: SHA-256
`5c9cde6b00db51d8d9be80dc0f7de73a44e16136fbd7037f9f2137681aa915e0`.
Every red proof changed `src/keeper.ts` in place, ran the focused test, then
restored the backup and checked the same SHA-256 before running green.

### Guard 1: a refusal writes a row

Break: removed ``fileRefusedAttempt(best, 'payee', reason);`` from the payee
refusal at 2026-12-20 09:14:02 PST. Command:
`node --import tsx --test --test-name-pattern="unreadable contract owner" tests/keeper-send-ledger.test.ts`.

```text
✖ an unreadable contract owner refuses the send loudly and writes one refusal attempt row (162.793109ms)
ℹ tests 1
ℹ pass 0
ℹ fail 1
✖ failing tests:
  AssertionError [ERR_ASSERTION]: the refusal writes one attempt row
RED1_EXIT=1
```

Restore: same command at 09:14:02 PST.

```text
✔ an unreadable contract owner refuses the send loudly and writes one refusal attempt row (91.581823ms)
ℹ tests 1
ℹ pass 1
ℹ fail 0
GREEN1_EXIT=0
```

### Guard 2: a below-floor send writes a row and a failing writer logs loudly

Break: removed the `persistAttempt` block at lines 1318-1337 from
`src/keeper.ts` at 2026-12-20 09:14:14 PST. Command:
`node --import tsx --test --test-name-pattern="below-floor attempt row|does not stop or change the send decision" tests/keeper-send-ledger.test.ts`.

```text
✖ a reverted send writes one below-floor attempt row and no confirmed fee row (160.381331ms)
✖ a failing attempt ledger writer does not stop or change the send decision (2014.971822ms)
ℹ tests 2
ℹ pass 0
ℹ fail 2
  AssertionError [ERR_ASSERTION]: a reverted send writes exactly one attempt row
  Error: timed out waiting for the loud attempt-ledger failure
RED2_EXIT=1
```

Restore: same command at 09:14:15 PST.

```text
✔ a reverted send writes one below-floor attempt row and no confirmed fee row (90.408274ms)
✔ a failing attempt ledger writer does not stop or change the send decision (766.662874ms)
ℹ tests 2
ℹ pass 2
ℹ fail 0
GREEN2_EXIT=0
```

### Guard 3: a writer throw is contained and cannot change the decision

Break: replaced the `fileAttemptLedger` body with a synchronous throw
`simulated ledger throw into keeper flow for <id>` at 2026-12-20 09:14:30 PST.
Command:
`node --import tsx --test --test-name-pattern="does not stop or change the send decision" tests/keeper-send-ledger.test.ts`.

```text
✖ a failing attempt ledger writer does not stop or change the send decision (129.424592ms)
ℹ tests 1
ℹ pass 0
ℹ fail 1
  Error: simulated ledger throw into keeper flow for 0xabababababababababababababababababababababababababababababababab
RED3_EXIT=1
```

Restore: same command at 09:14:32 PST.

```text
✔ a failing attempt ledger writer does not stop or change the send decision (852.260154ms)
ℹ tests 1
ℹ pass 1
ℹ fail 0
GREEN3_EXIT=0
```

After the restores `sha256sum src/keeper.ts` matched the backup:
`5c9cde6b00db51d8d9be80dc0f7de73a44e16136fbd7037f9f2137681aa915e0`.

## 6. Paths left unwired and why

- `src/keeper.ts:2031`, `best === undefined || sending || inFlight...`: this is
  a duplicate-tick suppression, not a new attempt. There is no single refusal
  reason and no attempt started, so no row is written. Named here as required.
- `src/keeper.ts:2212-2306`: a stale or rejected pre-signed payload and a bundle
  refusal fall back to the fresh simulated bid at line 2309. They are not an
  end of the attempt. The bundle refusal is already recorded in the audit chain
  as `bundle` with `accepted: false` (`src/keeper.ts` `appendAudit`), and the
  final simulated refusal is filed at its own site. When the fallback also
  fails, the outer `send_failed` path files the row.
- Replay and arming pre-checks (`replayPass` and `armNext` before they reach
  `actOn`) are before the send decision and record their own `replay-stop`
  audit events. They are outside the refusal-to-send window in this task.
- The confirmed successful path that clears the floor is untouched and still
  writes only the two confirmed trade rows through `fileFeeLedger`.

## 7. Tests and checks

Every new or updated test uses the scripted fake client in
`tests/keeper-send-ledger.test.ts`; `fakeFetch` refuses unexpected URLs and the
only fee endpoint is the fake `https://project.example.test`. The writer tests
in `tests/fee-ledger.test.ts` use PGlite and a blocked global `fetch`. No test
sent a transaction, read a key or reached a live RPC or Supabase project.

- Related test set at 2026-12-20 09:15:45 PST:
  `node --import tsx --test tests/keeper-send-ledger.test.ts tests/fee-ledger.test.ts tests/attempt.test.ts tests/execute.test.ts tests/roll.test.ts tests/profit-floor.test.ts tests/debt-keeper.test.ts tests/keeper-webhook-wiring.test.ts tests/ledger.test.ts tests/keeper-command.test.ts tests/keeper-alive.test.ts tests/keeper-help.test.ts tests/keeper-repair.test.ts tests/hidden-prompt-refusal.test.ts tests/rollback-lines.test.ts`
  exited 0: 202 tests, 202 pass, 0 fail, 18 suites.
- `tests/fee-ledger.test.ts` after adding the direct
  `buildPublicAttemptFeeLedgerRow` test at 09:19:01 PST: 7 tests, 7 pass,
  exit 0.
- `npm run typecheck` at 09:16:02 PST: exit 0.
- `npm run check:strict` at 09:13:26 PST: exit 0, 214 files plus 158 test
  files, 0 silent catches, 0 unverified promises, 0 suppressions, 31 test
  doubles, 205 reviewed degradations.
- Repo checks on the working tree before the final doc sync at 09:17-09:18 PST,
  each run with `npm run <name>`:
  - exit 0: `check:docs`, `check:index`, `check:commands`, `check:constants`,
    `check:status`, `check:rule-tests`, `check:loops`, `check:config`,
    `check:controls`, `check:caps`, `check:secrets`, `ledger:verify`,
    `audit:verify`, `check:liquidation`, `check:workflows`, `check:fleet`,
    `timeline -- --check`, `compile:contract`, `check:contract-address`.
  - `check:criticality` and `check:layout` reported stale generated files
    (`docs/CRITICALITY.md`, `docs/NAMES.md`, `README.md` module map). They were
    refreshed with `npm run criticality:sync` and `npm run layout:sync`.
  - `integrity` reported `src/roll.ts#buildPublicAttemptFeeLedgerRow` as new and
    untested by a direct call; the direct builder test was added in
    `tests/fee-ledger.test.ts`, and `npm run integrity:sync` refreshes
    `data/api-map.json` and `docs/MAP.md`.
  - `check:layout`, `check:agent-rules`, `check:security` and `check:contracts`
    also reported the four untracked sibling directories in this workspace
    (`buffy-workspace/`, `chronos-console/`, `honeycomb-mcp-server/`, `repo/`).
    Those are not part of this tree and were not touched or staged.
  - `check:spec` reported one drift in `docs/READINESS-BLOCKERS.md:58` for
    `0x000000000000000000000000000000000000dEaD`, which is not in
    `spec/keeper.spec.json`. This is outside the m233 change and was not
    edited.

Final working-tree checks at 2026-12-20 09:22:42 PST, after the doc sync:

- related test set over the same 15 files: 203 tests, 203 pass, 0 fail,
  18 suites, exit 0.
- `npm run typecheck`: exit 0.
- `npm run check:docs`: exit 0 (77 documents).
- `npm run check:index`: exit 0 (123 entries, 45 audit/profit docs).
- `npm run check:strict`: exit 0 (214 files plus 158 test files, 205 reviewed
  degradations).
- `npm run check:criticality`: exit 0.
- `npm run integrity`: exit 0 (0 contradictions, 0 dead exports, 0 drift,
  0 untested, live catalog not run).
- exit 0: `check:commands`, `check:constants`, `check:status`,
  `check:rule-tests`, `check:loops`, `check:config`, `check:controls`,
  `check:caps`, `check:secrets`, `ledger:verify`, `audit:verify`,
  `check:liquidation`, `check:workflows`, `check:fleet`,
  `check:contract-address`, `timeline -- --check`, `git diff --check`.
- Working-tree exit 1 caused by the four untracked sibling directories, not by
  any tracked m233 file: `check:layout` (4 unexpected top-level entries),
  `check:agent-rules` (25 failures in sibling AGENTS files), `check:security`
  (a sibling chronos-console test file) and `check:contracts` (a sibling
  `repo/tests-audit` file). None of those paths is tracked and none was
  staged.
- `check:spec`: exit 1, `docs/READINESS-BLOCKERS.md:58 names
  0x000000000000000000000000000000000000dEaD, which is not in
  spec/keeper.spec.json`. The same line and the same 0 matches in the spec are
  on `origin/main` at `e9715cf`, so this drift predates m233 and was not
  edited.

Clean-worktree check at 2026-12-20 09:23:13 PST: a detached worktree of
`origin/main` at `e9715cf` plus only the tracked m233 files above (no sibling
directories), with `node_modules` and `contracts/build` linked read-only.

- exit 0: `check:docs`, `check:index`, `check:strict`, `check:criticality`,
  `check:layout` (`layout OK: root allowlisted, scripts reachable and
  resolvable, docs linked, README map fresh, names index fresh`),
  `check:commands`, `check:constants`, `check:status`, `integrity`,
  `check:agent-rules` (`ok — 5 rule file(s), 3 money folder(s)`),
  `check:security` (`security hygiene OK` with the 7 existing `package.json`
  caret-range warnings, exit 0) and `check:contracts`.
- `check:spec`: exit 1, the same pre-existing `docs/READINESS-BLOCKERS.md:58`
  address not in `spec/keeper.spec.json`. It is unchanged from `origin/main`.

After rebasing onto `origin/main` at `5fe70dd` (m232, which added
`scripts/queue-floor-check.mjs` and `check:queue-floor`) at 2026-12-20
09:26:28 PST, the same 15-file related test set passed 203 of 203, exit 0,
and `npm run typecheck` exited 0. `check:docs` exited 0 (77 documents),
`check:index` exited 0 (124 entries, 46 audit/profit docs), `integrity` exited
0 and `check:commands` exited 0 (169 blocks in 143 documents). Working-tree
exit 1 remained for `check:layout` (4 untracked sibling directories),
`check:agent-rules` (25 sibling failures), `check:security` (sibling
chronos-console file) and `check:contracts` (sibling `repo/tests-audit` file),
and for `check:spec` (the same pre-existing READINESS-BLOCKERS line).

`check:strict` on the fresh rebase first exited 1 with two violations in
m232's new script: `scripts/queue-floor-check.mjs:124 catch records nothing`
and `scripts/queue-floor-check.mjs:222 bare promise call main() drops its
failure`. That script was added on `origin/main` and was not part of the m233
change. Both were fixed without a suppression: the parse-failure catch now
logs with `console.error`, and the entrypoint calls `main().catch(...)` to log
and set exit code 1. `check:strict` then exited 0 with 205 reviewed
degradations unchanged. `check:queue-floor` is a live read only check; it
exited 1 with `FAILED: no Supabase key` because this workspace has no
Supabase key, as intended for a live queue read.

## 8. Files changed

- `src/keeper.ts`: import, `toUsd8Int`, `fileAttemptLedger`,
  `fileRefusedAttempt`, wiring at the refusal sites and in `persistAttempt`.
- `tests/keeper-send-ledger.test.ts`: union fee row type, `feeWriteFails`
  option, updated refusal, revert and failed-send tests, and two new failing
  writer tests.
- `tests/fee-ledger.test.ts`: import and direct test for
  `buildPublicAttemptFeeLedgerRow`; import regex updated to the two writers.
- `docs/SCHEMAS.md`: the attempt writer is now called from the keeper send
  path and its row id and failure behaviour are recorded.
- `docs/INDEX.md`: this row.
- `docs/CHANGELOG.md`: the m233 entry.
- Generated docs refreshed by the repo sync commands: `README.md`, `docs/NAMES.md`,
  `docs/CRITICALITY.md`, `data/api-map.json`, `docs/MAP.md`.
- `OPEN-WORK.json`: the m233 claim.
- `scripts/queue-floor-check.mjs`: two strict-gate repairs for m232 code on
  the new base (parse catch log and `main().catch`), no behavior change to the
  queue read or its pass text check.

File hashes at 09:19:26 PST: `src/keeper.ts`
`5c9cde6b00db51d8d9be80dc0f7de73a44e16136fbd7037f9f2137681aa915e0`;
`tests/keeper-send-ledger.test.ts`
`c9452bc9d3048c365bee997696eff50d72b3470fedb19aec6e84f1cee014a108`;
`tests/fee-ledger.test.ts`
`d3a3c7522eb5f4c8784c07512ce27eeb4b50ad69d67443d2a6c0d3899af419f2`.
`src/fee-ledger.ts` (`0c084f2a...`) and `src/roll.ts` (`e745d2f6...`) were not
changed by m233.
