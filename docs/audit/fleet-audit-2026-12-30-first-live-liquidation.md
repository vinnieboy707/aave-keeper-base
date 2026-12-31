# Fleet audit: what blocks the first paying live liquidation

Read time: 2026-12-30 5:31-5:52 PM PST (2026-12-31 01:31-01:52Z).
Auditor: Freebuff, AUDIT agent on Chenzo's five-agent fleet (job: "deploy all subagents").
Repository: `vinnieboy707/aave-keeper-base`, `origin/main` head `9f5c3dd2` (fetched 2026-12-30 5:33 PM PST).
Scope: read-only. No key value was read, printed or derived. No transaction was signed or sent. No contract or keeper code was changed. No deploy.

Note on the "Make the system profitable: first live trade" thread (`thread:cloud:e044be0a-5dd8-4a46-9807-e32a0ccc1fce`): this workspace cannot read that chat. This audit covers its committed work on `origin/main` (`src/system-one.ts`, `src/scout-radar.ts`, `src/replay-loop.ts`, the `2026-12-30` scout and System 1 entries in `docs/CHANGELOG.md`, and `data/venue-matrix-2026-12-28.json`).

## 1. Real chain state (direct read-only RPC)

Source: `eth_getCode`, `owner()`, `operator()`, `paused()`, `minProfitBps()`, `eth_getBalance` via viem from this host on 2026-12-30 5:43-5:45 PM PST (2026-12-31T01:43-01:45Z).

| Chain | RPC host | Block | Runtime bytes | `owner()` | `operator()` | `paused()` | `minProfitBps()` | Operator ETH | Owner ETH |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| Ethereum mainnet (1) | `https://ethereum-rpc.publicnode.com` | 26,747,065 | 7,678 | `0xbdf5cC5F73e81E5BE2d495f04BAc1A864372407a` | `0x7e0E77002DDb8482707086F9e3d97c8F9cd1350f` | false | 1 | 0.005 | 0.000226121147801572 |
| Base (8453) | `https://base-rpc.publicnode.com` | 77,455,269 | 22,702 | same | same | false | 1 | 0.004947156663854734 | 0.000252325025834744 |
| Arbitrum One (42161) | `https://arb1.arbitrum.io/rpc` | 538,219,903 | 22,702 | same | same | false | 1 | 0.006591062895006516 | 0.000085934331587949 |

Pool, vault, router and oracle on every chain match the matching entry in `src/chains.ts` and the `config/chains/*.json` wiring.

Consequences:

- Mainnet is the old 7,678-byte build. Base and Arbitrum are the 22,702-byte universal build. `src/chains.ts` records the same split (Ethereum `flashLiquidatorCodeHash` `0xd273…da47`; Base `0x7fbf…725c`; Arbitrum `0xf44f…6815`).
- `minProfitBps` is 1 on all three live contracts. Several docs still say 10 (see section 4, G7).
- The Base operator is below the 0.005 ETH `MIN_SIGNER_ETH` floor by `0.000052843336145266` ETH. The mainnet and Arbitrum operators are above it.

## 2. Readiness on this host

Command: `CHAIN_ID=<id> <chain RPC override> npx tsx scripts/preflight.ts`, read 2026-12-30 5:45 PM PST (2026-12-31T01:45Z). This script never signs or sends.

| Chain | Result | Failing rows |
| --- | --- | --- |
| Ethereum mainnet (1) | `READINESS: FAIL 39/40 (policy f6ed518f4fd5)` | `alert configuration: no alert channel configured` |
| Base (8453) | `READINESS: FAIL 38/40 (policy f6ed518f4fd5)` | `alert configuration`; `keeper funded` short `0.000052843336145266` ETH of the 0.005 ETH floor |
| Arbitrum (42161) | `READINESS: FAIL 39/40 (policy f6ed518f4fd5)` | `alert configuration` |

The signer key on this host loads as `0x7e0E77002DDb8482707086F9e3d97c8F9cd1350f` (`PASS signer key`, `PASS signer is the contract operator`) on all three chains.

Host RPC defect, not a chain defect: `.env.local` sets `RPC_URL` to an Arbitrum Alchemy host with no monthly capacity. Without the RPC override, `CHAIN_ID=1` preflight sent chain-1 reads to that host, got HTTP 429 "Monthly capacity limit exceeded", and printed `READINESS: FAIL 25/40`. The same host also printed `WARN keeper webhook` on every chain (not one of the 40 checks).

`keeper live` requires the exact line `READINESS: PASS 40/40 (policy <12 lowercase hex>)` and an operator at or above the floor (`src/phone-command.ts:331, 341, 393, 422`; `src/phone-command.ts:422-434`). With the results above, `keeper live` refuses on all three chains.

## 3. Gaps that block the first paying live liquidation

Ordered by what stops the money first.

### G1 - No measured positive route after costs (outside live fact)

Every committed live route scan is negative after cost.

- `docs/CHANGELOG.md:38`: live `scout:radar` run: "950 planned combinations, 288 scanned, 108 eligible plan rows... 3 EVM quote sets LIVE, Solana Jupiter LIVE, 0 positive routes, 0 errors, send gate closed `sends:false`".
- `docs/CHANGELOG.md:32`: "12 routes tested, 2 priced ... 0 passed shots ... No route called profitable."
- `docs/CHANGELOG.md:72`: best nets `-$0.44170276` at $100 and `-$0.96766467` executable; "No live transaction was sent."
- `data/venue-matrix-2026-12-28.json` (generated `2026-12-27 18:02:49 PST`): `rankings["100"].clearsZero = 0` with best net `-$0.305912`; `rankings["1000"].clearsZero = 0` best `-$3.152318`; `rankings["10000"].clearsZero = 0` best `-$32.059901`.
- `docs/plan/m377-end-to-end-blueprint.md:25` records the historical audit: 0 wins in 720 sweeps, ~14.5 blocks detect-to-broadcast, and the current-contract reachable share was not re-measured after the floor change; line 120 ranks the sender split as finding 1.

A first paying liquidation needs a live route whose net after gas, swap, flash and protocol fees is above zero. None is recorded. This needs an outside live fact (a positive opportunity), or a decision to widen pairs, venues or chains.

### G2 - The live send path does not enforce the ten fire guardrails; the path that does cannot send (code blocker, fleet can fix)

- `src/keeper.ts` has no import of `src/fire-guardrails.ts` (code search over `src/`: only `src/continuous-runner.ts:29` imports it).
- `scripts/continuous-runner.ts:305` sets `submit: undefined`; the runner reads static quote/dry-run files and cannot broadcast.
- `src/keeper.ts:2288-2291` calls the council gate, but not the ten fire rules (wallet floor, 150 USD operator gas ceiling, loss streak, size discipline, two-block quote freshness, allowlist, Chenzo gate, kill switch, alive/hurting/dead, failure record).
- `docs/plan/m377-end-to-end-blueprint.md:120` (top finding 1) and lines 47-50 describe the same split.

So a live keeper sign would not pass the fire guardrails, and the runner that passes them has no sender. This is a source-level gap, not a Chenzo gate.

### G3 - System 1 send gate is closed in SHADOW (decision plus code)

- `src/system-one.ts:1133-1177` (`systemOneSendGate`): closed unless `allowOpen === true`, `DRY_RUN` is exactly `false`, `--confirm-send` is present and a keeper key env name exists. Default returns `open: false`, `mode: 'SHADOW'`, `sends: false`.
- `scripts/system-one.ts:141-142` wires the sender through that gate.
- `docs/CHANGELOG.md:40` states the gate stays closed by default and SHADOW returns `sends:false`.

Opening it is a Chenzo decision (and the G1 live fact must exist first).

### G4 - The live council gate refuses: Supabase key name mismatch, and no passed council trade row (Chenzo key/decision)

- `src/index.ts:453-470` (`councilGate`): every live send calls `readCouncilTradeApproval(supabaseConfig(), { chain, kind: 'trade', targetContract })`; on any error it returns `{ ok: false, code: 'S3_COUNCIL_CONFIG' }`.
- `src/supabase.ts:31` (`SECRET_NAMES`) accepts only `SUPABASE_SECRET_KEY`, `SERVICE_ROLE_KEY`, `SUPABASE_SERVICE_ROLE_KEY`, `SUPABASE_SERVICE_KEY` or `SUPABASE_KEY`.
- This workspace has env names `SUPABASE_URL` and `SUPABASE_SERVICE_PRIVATE` only. `SUPABASE_SERVICE_PRIVATE` is not in `SECRET_NAMES`, so `supabaseConfig()` throws "no Supabase key" and the council gate returns `S3_COUNCIL_CONFIG`. The key value was not printed.
- `src/supabase.ts:291` (`readCouncilTradeApproval`) requires a `state=passed`, `superseded_by=null`, `kind=trade` row for the chain whose `target_contract` equals the keeper contract, plus valid votes (`src/supabase.ts:317-344`). No such passed row is recorded anywhere in the tree or logs. `docs/plan/m377-end-to-end-blueprint.md:113` lists this as a Chenzo requirement.

Even a fully green readiness will refuse every live send until the Supabase key is under an accepted name and a passed, unsuperseded council trade proposal targets the contract on that chain (or the policy is changed by decision).

### G5 - Readiness gate: alert channel unset everywhere, Base operator short 0.00005284 ETH (Chenzo env/money)

- Alert configuration fails on all three chains (section 2). `docs/READINESS-BLOCKERS.md`, `docs/READINESS.md:153-162` and `docs/plan/m377-end-to-end-blueprint.md:113` name `ALERT_NTFY_URL` and `ALERT_NTFY_TOPIC` (or Telegram) as the Chenzo step. No alert env names exist on this host.
- Base operator balance `0.004947156663854734` ETH, short `0.000052843336145266` ETH of the 0.005 ETH floor (`keeper funded` row, section 2). A top-up needs Chenzo's money.
- Mainnet operator is exactly at 0.005 ETH, which is the floor but far below the policy worst case (2,500,000 gas at 50 gwei = 0.125 ETH, `docs/READINESS.md:191-196`). At current mainnet gas a normal send costs far less, but the worst-case ceiling is not covered.

### G6 - `origin/main` is red: 3 unit tests fail from the HEAD commit (code/docs drift, fleet can fix)

Read 2026-12-30 5:48-5:50 PM PST.

- `npm run integrity` exits 1 with 2 stale items: `data/api-map.json` and `docs/MAP.md` "do not match the code; run npm run integrity:sync".
- `npm run check:vocabulary` exits 1: "vocabulary FAILED: 516 terms, 293 problem(s), 291 orphan(s), out-of-date=291", e.g. line-number shifts in `docs/CHANGELOG.md` and new `OPEN-WORK.json` lines.
- Focused test run `node --import tsx --test tests/integrity.test.ts tests/script-failure-gate.test.ts`: 78 tests, 75 pass, 3 fail, exit 1. The 3 failures are `tests/integrity.test.ts` "has no contradiction, no drift, and a map that matches the code", and `tests/script-failure-gate.test.ts` "scripts/integrity.ts exits 0 without a failure line" and "scripts/vocabulary-canon-check.ts exits 0 without a failure line".
- Full `npm test` earlier in this session (before I removed an untracked `verify.log` at the root that was not in git) reported 3345 tests, 3341 pass, 4 fail, cancelled 0. The fourth failure was `scripts/layout-check.mjs exits 0` because of that untracked `verify.log`; after removing it, `npm run check:layout` exits 0.
- Cause: commit `9f5c3dd2` changed `src/readiness.ts` (new `BorrowerHealthy` branch in `operatorEstimateRow`, lines 272-282), `docs/CHANGELOG.md` and `OPEN-WORK.json` without running `integrity:sync` or resyncing the vocabulary canon. Commit `48ee423f` had resynced the canon before that.

`npm run verify` stops at `npm test` because of these failures, so the definition-of-done row 1 (`docs/READINESS.md:31`) is not met by the current `origin/main`.

### G7 - Readiness and contract claims are stale, contradictory, and pinned by tests (docs, fleet can fix)

Real state in section 1 vs the documents:

1. `README.md:25` and `README.md:151` say "The active path is Ethereum mainnet (chain 1)". `README.md:156` and `README.md:351` report `READINESS: FAIL 35/40` as current. `docs/READINESS.md:8` says "The active path is the **mainnet phone keeper on chain 1**"; `docs/READINESS.md:69` says "Live mode BLOCKED - readiness is FAIL 35/40".
2. `docs/READINESS.md:153-162` ("The four remaining blockers") still opens with a 35/40 signer-key story. On this host the signer key passes on all three chains and mainnet reads 39/40 (alert only). The block also says row 2 (operator funding) needs no action, which is true on mainnet (0.005 ETH) but false on Base (short 0.00005284 ETH).
3. `docs/MAINNET-GO-NO-GO.md:1,3` is dated 10 December 2026 and opens "**NO-GO for funding a 24/7 live keeper today.**"; line 9 says "**Base is not live**". `src/spec.ts:242` and the generated `docs/REFERENCE.md:5` say "Base is not live". Base has a live 22,702-byte universal contract (section 1).
4. `spec/keeper.spec.json:9` says mainnet "readiness is FAIL 35/40 on 2026-12-17"; line 62 says `"state": "live on chain 1; readiness FAIL 35/40 (2026-12-17)"`; line 71 repeats the five signer fails. Line 9 also says Base/Arbitrum universal are live (same file, same line), so the file contradicts itself.
5. `READINESS.md:3` is a generated snapshot from "2026-12-19T04:31:26Z" (score 47/100). Line 23 says "the signer key resolves to the old operator"; line 25 says `FAIL 35/40`, `minProfitBps 10 vs target 1`, operator short 0.118 ETH, and "two contract comments differ from the code". Those are not the 2026-12-30 state (minProfitBps is 1 on all three; Base/Arbitrum are 22,702 bytes; this host's signer is the operator).
6. `docs/UNIVERSAL-CONTRACT.md:44` says "minProfitBps setting (1 bps on Ethereum, 10 on Base and Arbitrum...)"; live Base and Arbitrum read 1.
7. `docs/policies/REGISTER.md:79` says "Mainnet contract reads 10 bps; owner target is 1 bps"; `docs/plan/money-plan-2026-12-23.md:217` says the owner floor is 10. Both contradict the live `minProfitBps() = 1` (block 26,747,065). `docs/PROOF-REGISTER.json:656` already says 1.
8. Tests lock some stale claims: `tests/readiness-gates.test.ts:870` requires `35/40` in the deployed-contract docs; line 873 requires `docs/MAINNET-GO-NO-GO.md` to contain "Base is not live"; `tests/doc-constants.test.ts:770` requires `FAIL 35/40` on the page. Fixing the docs also needs those pins updated with a red-then-green proof.
9. Mainnet live bytecode (7,678 bytes, `0xd273…da47`) does not match the repository universal source (`contracts/FlashLiquidator.sol`, 2,269 lines, compiled bytecode 48,885 bytes per `npm run preflight` "contract artifact 48885 bytecode bytes"; runtime 22,702 bytes on Base/Arbitrum). The mainnet source match is open (`docs/audit/mainnet-readiness-2026-12-21.md`). So any live send that uses universal-only features (18 lenders, universal zero-cover check) cannot be used on mainnet today.

### G8 - No live receipt, no ledger movement, no profit proof (outside live fact)

- `logs/audit.jsonl` read 2026-12-30 5:42 PM PST: 153 lines, every event is `"event": "refusal"` with `"script": "deploy"`; no `send`, `executed`, `payout`, `trade`, `money` or `fill` event exists.
- `state/ledger.jsonl` is absent (read 5:42 PM PST).
- `reports/reconcile-2026-12-30.md` (read 2026-12-30 06:08 AM PST): result NOT MATCHED; 10 `missing-from-books` gap lines across 6 wallet-chain pairs; `public.fee_ledger` 0 rows; every non-zero chain balance is unrecorded; all audit lines at that time were 115 refusals from `deploy`.
- `docs/READINESS.md:38` (definition-of-done row 6) requires a `Liquidated` event, audit `sent` and `executed`, `payoutVerified`, and a `records:export` row. None exists.
- The payout path (`src/payout.ts`) is only proven offline.

### G9 - Host RPC env sends chain-1 reads to an Arbitrum host (host config, Chenzo can fix)

- This workspace's `.env.local` has `RPC_URL` set to an Arbitrum Alchemy endpoint (value not printed) and `BASE_RPC_URL` set to `base-rpc.publicnode.com`.
- With `CHAIN_ID=1` and no override, `src/config.ts` `resolveRpcEndpoints` reads `RPC_URL` for chain 1, so preflight read chain 1 against the Arbitrum host, got HTTP 429 monthly capacity exceeded, and returned `READINESS: FAIL 25/40` (2026-12-30 5:44 PM PST).
- This is separate from the repo code path. On the phone, the secret file must set the chain-1 RPC to a working host (or leave it unset to use `src/chains.ts` defaults).

### G10 - The `keeper funded` failure message is false for a balance above the send cost but below the floor (code, fleet can fix)

- `src/balance-report.ts:112` returns: `holds <balance> ETH, below the <floor> ETH floor — one full-limit send costs ~<cost> ETH, so this balance cannot pay for a normal send`.
- The same file's comment (`src/balance-report.ts:83-87`) says the opposite for this case: "some ETH below the floor: it can pay for part of a send, so top up rather than start over".
- On Base the live row read 2026-12-30 5:45 PM PST: balance `0.004947156663854734` ETH, floor `0.005` ETH, `cost ~0.000766` ETH, and the line said "cannot pay for a normal send" even though the balance is about 6.4x that cost. The operator can pay for about six normal sends; the floor is the only failure.

## 4. What needs only Chenzo

Each remaining item and why it cannot be closed by a repo change:

| Item | Needs | Evidence |
| --- | --- | --- |
| Alert channel on the host that runs the keeper | Chenzo key/env (`ALERT_NTFY_URL`, `ALERT_NTFY_TOPIC`, optional token, or Telegram) | Section 2; `docs/READINESS.md:153-162`; `docs/plan/m377-end-to-end-blueprint.md:113` |
| Base operator top-up of `0.000052843336145266` ETH | Chenzo money (a Base ETH send) | Section 1 and 2; `keeper funded` row |
| Council gate: Supabase key under an accepted name, and a passed, unsuperseded council trade proposal for the chosen chain and target contract | Chenzo key and a council decision/row | `src/supabase.ts:31,291`; `src/index.ts:453-470`; section 3 G4 |
| Opening the live send gate (`allowOpen`, `DRY_RUN=false`, `--confirm-send`, keeper key, and the fire-guardrail sender wiring) | Chenzo decision plus key; fleet can do the wiring first | `src/system-one.ts:1133-1177`; section 3 G2, G3 |
| Choice of chain and contract for the first live send: mainnet old 7,678-byte build vs Base/Arbitrum universal 22,702-byte build | Chenzo decision (and a deploy if mainnet universal is wanted) | Section 1; `src/chains.ts`; `docs/plan/m377-end-to-end-blueprint.md:70-74` |
| A positive live route after all costs | Outside live fact (a market opportunity) or a decision to widen pairs/venues/chains | Section 3 G1; `data/venue-matrix-2026-12-28.json` |
| First signed send (`DRY_RUN=false`) | Chenzo key and one specific yes | `docs/plan/m377-end-to-end-blueprint.md:70-76`; no send in `logs/audit.jsonl` |
| Owner custody (single EOA, no multisig/timelock) and universal deploy decision | Chenzo decision | `docs/plan/m377-end-to-end-blueprint.md:113`; `READINESS.md:23` |
| Owner-side `setMinProfitBps` is already 1 on all three chains, so no owner send is needed for the floor | No action | Section 1 |
| Chain-1 host RPC value (`RPC_URL` must not be the Arbitrum host) | Chenzo env on the host that runs chain 1 | Section 3 G9 |

Everything else below can be done by an agent with no key, no money and no send:

- Run `npm run integrity:sync` and resync the vocabulary canon so `npm run verify` is green on `origin/main` (G6).
- Update the stale READINESS/GO-NO-GO/REGISTER/UNIVERSAL-CONTRACT text and the test pins (G7), with red-then-green proof.
- Wire the ten fire guardrails into the single live send path and make `scripts/continuous-runner.ts` wrapper-only or give it the real sender (G2).
- Fix the misleading `keeper funded` message in `src/balance-report.ts:112` and add a boundary test (G10).

## 5. Commands run and results

All read-only except removing an untracked leftover log (`verify.log`) that was not in git and no key read.

| Command | Exit | Result | Read time (PST) |
| --- | --- | --- | --- |
| `git fetch --all --prune` | 0 | `origin/main` advanced to `9f5c3dd2` | 2026-12-30 5:33 PM |
| `npm run typecheck` | 0 | passes | 2026-12-30 5:34 PM |
| `npm run check:config` | 0 | 55 fields, 320 files, no unknown reads | 2026-12-30 5:34 PM |
| `npm run check:security` | 0 | OK, 9 warnings (caret ranges; `git ls-files` could not run) | 2026-12-30 5:35 PM |
| `npm test` (with untracked `verify.log` present) | 1 | tests 3345, pass 3341, fail 4, cancelled 0 | 2026-12-30 5:37-5:41 PM |
| `npm run check:layout` after removing untracked `verify.log` | 0 | layout OK | 2026-12-30 5:48 PM |
| `npm run integrity` | 1 | 2 stale: `data/api-map.json`, `docs/MAP.md` | 2026-12-30 5:48 PM |
| `npm run check:vocabulary` | 1 | 516 terms, 293 problems, 291 out-of-date | 2026-12-30 5:48 PM |
| `npm run check:stats` | 0 | 5 rules, 0 failed; 3345 tests, 301 files | 2026-12-30 5:48 PM |
| `npm run check:criticality` | 0 | 898 entries, 352 src edges | 2026-12-30 5:48 PM |
| `npm run check:docs` | 0 | 137 documents OK | 2026-12-30 5:49 PM |
| `npm run check:complete` | 0 | 219 done rows, 0 doable open under a done claim | 2026-12-30 5:49 PM |
| `node --import tsx --test tests/integrity.test.ts tests/script-failure-gate.test.ts` | 1 | 78 tests, 75 pass, 3 fail | 2026-12-30 5:49 PM |
| `CHAIN_ID=1 RPC_URL=https://ethereum-rpc.publicnode.com npx tsx scripts/preflight.ts` | 1 | `READINESS: FAIL 39/40` (alert only) | 2026-12-30 5:45 PM |
| `CHAIN_ID=8453 BASE_RPC_URL=https://base-rpc.publicnode.com npx tsx scripts/preflight.ts` | 1 | `READINESS: FAIL 38/40` (alert + Base operator short 0.00005284 ETH) | 2026-12-30 5:45 PM |
| `CHAIN_ID=42161 RPC_URL=https://arb1.arbitrum.io/rpc npx tsx scripts/preflight.ts` | 1 | `READINESS: FAIL 39/40` (alert only) | 2026-12-30 5:45 PM |
| Direct viem chain reads (section 1) | 0 | Ethereum/Base/Arbitrum values as tabled | 2026-12-30 5:43-5:45 PM |

No money moved. No transaction was signed or sent. No contract, keeper source, secret or key value was changed or printed. The only file changes are this audit report and its link in `docs/INDEX.md`, plus the handoff claim/note this repository requires.
