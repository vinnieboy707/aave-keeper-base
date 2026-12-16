# Destination and readiness

This is the answer to "where are we going", and the ordered road to get there.
It is written so that no item can be quietly considered done: every row names the
command or artifact that proves it, and every open row names what it is waiting
for.

## The destination

**An unattended Base-mainnet keeper that, whenever a borrower becomes
liquidatable, either executes the liquidation inside the policy limits or records
precisely why it did not — and whose quiet log always means "nothing to do",
never "something broke".**

Three properties, in order of importance:

1. **Nothing moves outside policy.** Every send is sized, priced, screened and
   capped by `policy.json`, and a send that cannot be verified is a failure.
2. **Nothing fails silently.** Every decision, refusal and outcome is in the
   hash-chained audit log; every fault alerts and halts (see [STRICT.md](STRICT.md)).
3. **Nothing depends on one machine.** The deploy and the gate run from a clean
   checkout in CI; the keeper is restartable from committed code plus secrets.

### Definition of done

| # | Done means | Proof |
| --- | --- | --- |
| 1 | The whole tree passes its gates | `npm run verify` exits 0 |
| 2 | Readiness reports every named check, with no FAIL line, and prints the policy digest | `npm run ready` |
| 3 | A contract is deployed, owned by the cold owner, operator separated | `npm run deploy:contract -- --confirm` prints the address and verifies wiring |
| 4 | The source is public and matches the artifact | `npm run verify:contract -- --address 0x…` |
| 5 | The keeper reads real Base state without signing | `npm run once` |
| 6 | One real liquidation is proven end to end | `Liquidated` event, audit `sent` and `executed`, `payoutVerified`, a row from `npm run records:export` |
| 7 | A human is told, on the channel, for start / send / failure / halt | One alert per event, received |
| 8 | A crash is recorded, halted and alerted | `kill -9` the keeper, restart, observe the halt and the alert |
| 9 | Seven consecutive days with no unrecorded failure | `npm run audit:verify` daily, `npm run records:export` weekly |

Items 1–2 are code. Items 3–9 need funds, a key and a channel.

## Where we are now (verified 12 Dec 2026)

Every number in this table is a read, not an estimate. The contract row and the
balances were re-read on 12 Dec 2026 with `eth_getCode`, `paused()`,
`minProfitBps()`, `owner()`, `operator()` and `getBalance` on
`base-rpc.publicnode.com`; the policy and readiness rows are the output of
`npm run policy:check` and `npm run preflight` on the same day.

| Item | State |
| --- | --- |
| Contract, keeper, policy, audit chain, records export | Built, gated, committed |
| `npm run verify` | **Green** on a host with `forge` — the contract step needs it; see [CI.md](CI.md) for the GitHub side |
| `npm run preflight` | **`READINESS: FAIL 22/29 (9 skipped)`, policy `a708cb9f3c83`** — the FAIL lines are the alert channel, the missing signer and the undeployed contract; the 9 skipped ones need a deploy first |
| Owner `0xbdf5…407a` on Base | `0.004913` ETH — enough to pause or revoke |
| Keeper `0xB2B3…13A0` on Base | `0.011511` ETH, above the `0.005` floor |
| Alert channel | **Not configured** — set it before live; preflight fails until then |
| `DEPLOY_KEY` / `DEPLOY_KEYSTORE_FILE` | Not set — correct after the deploy |
| Contract (live) | v4 `0xb157626af1AFC4438222895540Fad665D97C807d`, deployed 11 Dec 2026 at block 69,192,819 from the source in this tree by the cold owner, **7,678 bytes** on chain (`codeHash` `0x58aae6…5b62`), `minProfitBps` **10**, unpaused, operator `0x7e0E…350f`, **16 packed paths allowed** (read on 2026-12-13) |
| Contract (superseded) | v3, v2 and v1, all **still unpaused**; v2 carried 300 when the profit audits were written, and v1 still holds its 500 bps floor. The addresses of v3 and v2 are in [spec/keeper.spec.json](../spec/keeper.spec.json); v1 is `0x1d8030e69E9f356e1c747D00C70371989D835f12`, **7,385 bytes**, `minProfitBps` 500 — the spec's doc claim pins that one here. Pause all three with `setPaused(true)` so none can be called by mistake |
| Funding decision | **NO-GO** — see [MAINNET-GO-NO-GO.md](MAINNET-GO-NO-GO.md) |

## The tiers, and what each one must satisfy

The tier definitions live in [CRITICALITY.md](CRITICALITY.md) and the inventory in
`criticality.json`; `check:criticality` fails if a file is untiered, if an edge
points the wrong way, or if a module is documented but missing. The checklist is
read top-down: a lower tier is never allowed to excuse a higher one.

### T0 — Custody: signs, sends, or is the on-chain counterparty

| Item | Requirement | State | Evidence |
| --- | --- | --- | --- |
| `contracts/FlashLiquidator.sol` | Balancer flash loan, Aave liquidation, swap leg, one-shot callback binding, oracle-priced profit floor, payout event, immutable owner, revocable operator, pause, rescue | Done | `npm run test:contract` (the Forge suites in `contracts/test/`; the fork suites need `FORK_RPC_URL`) |
| `src/signer.ts` | One signing source per role; keystore owner-only, MAC + address verified, operator match, live separation | Done | `tests/signer.test.ts`; Foundry-exported keystore opens to the same address; mode 644 refused |
| `src/execute.ts`, `src/prepared.ts`, `src/chain.ts` | Build and sign only policy-approved parameters; pre-signed sends re-validated | Done | Unit tests for params, arming, TTL |
| `src/payout.ts` | A send without a `Liquidated` event is a failure | Done | Payout tests, `requirePayoutVerification` |
| `src/abi.ts` | ABI matches the artifact and the source | Done | `preflight` abi checks |

### T1 — Money rules: a deterministic yes/no or amount

| Item | Requirement | State | Evidence |
| --- | --- | --- | --- |
| `policy.json` | Every limit in one digestible file | Done | Digest `a708cb9f3c83`, 23 limits (24 keys with `version`), `npm run policy:check` |
| `src/policy.ts` | Ceilings, daily budget, breaker, cooldown, halt | Done | Policy suite; the halt path is exercised |
| `src/funding.ts` | Floor and buffered deploy cost | Done | Funding tests |
| `src/gas-bid.ts` | Bid cut to policy and to affordability | Done | Gas-bid tests |
| `src/holdings.ts` | Holdings read from the pool, never a hardcoded list | Done | Balance report tests |
| `data/sanctions.txt` | Screening list, refreshed from a source | Done | 123 addresses, digest `20466151bbb1` |
| `strictness.json` | No silent failure in the money path | Done | `npm run check:strict` |

### T2 — Runtime control: detection, scheduling, reporting, delivery

| Item | Requirement | State | Evidence |
| --- | --- | --- | --- |
| `src/keeper.ts` | Poll, watchlist, oracle fast path, sweep, breaker | Done | Unit and dry-run tests |
| `src/borrowers.ts` | Index that refuses to be silently empty | Done | Chunking and refusal tests |
| `src/alerts.ts` | Start, send, failure, halt; validated channels | Done | `keys:check` validates Telegram for real |
| `src/fatal.ts` | Crash → audit → halt → alert → exit | Done | `tests/fatal.test.ts` |
| `src/records.ts` | Every execution joined to its event and price | Done | `tests/records.test.ts`; live tx math verified |
| `src/multichain.ts` | A Base zero is never reported as "no funds" | Done | `tests/multichain.test.ts` |

### T3 — Operator tooling and guards

| Item | Requirement | State | Evidence |
| --- | --- | --- | --- |
| `scripts/preflight.ts` | 29 named checks (a skip is counted apart from a PASS), one exit code, all read-only; a separate `WARN  keeper webhook` line when the phone webhook is missing | Done | last run: `READINESS: FAIL 22/29 (9 skipped)` |
| Keeper phone webhook | `KEEPER_WEBHOOK_URL` and `KEEPER_WEBHOOK_TOKEN`; readiness warns when either is missing | Warn only | `npm run preflight` prints `WARN  keeper webhook  KEEPER_WEBHOOK_URL or KEEPER_WEBHOOK_TOKEN is missing — alerts will not reach the phone`. The warning is not one of the 29 named checks, and a send does not depend on these settings |
| `src/readiness.ts` | Pure cap, wiring and revert rules, tested without a chain | Done | `tests/readiness.test.ts`, 11 tests |
| `scripts/deploy.ts` | Owner-only signer, chain, funding, wiring read-back | Done | Refuses a non-owner key (tested this session) |
| `.github/workflows/verify.yml` | Every push | Done | `npm ci` + `npm run verify` |
| `.github/workflows/deploy.yml` | Deploy from a clean checkout, dry-run by default | Done | YAML validated; gate text exercised locally |
| `scripts/strict-check.mjs` | The strict policy, enforced | Done | `npm run check:strict` |
| `scripts/keys-check.ts`, `balance.ts`, `sweep.ts`, `audit-verify.ts` | Honest operational answers | Done | Run against live RPCs |

### T4 — Reference

| Item | Requirement | State | Evidence |
| --- | --- | --- | --- |
| `docs/` | Normative rules and ingested provider reference, separated | Done | `docs/INDEX.md`, `check:layout` |
| `docs/INCIDENTS.md` | Every defect and its guard | Done | INC-001 … INC-008 |

## The road: open items, in order

Items 1–5 of the original road are done: the contract is deployed and verified,
the owner and the operator are both funded, and preflight names its failures
instead of hiding them (the alert channel, the signer and the undeployed
contract on a fresh host). What is left is not a build step.

| # | Item | Blocked on | Then I run | Unblocks |
| --- | --- | --- | --- | --- |
| 1 | Configure one alert channel (Telegram bot is free) | You | `npm run keys:check`, `npm run preflight` | `alert configuration`, the 40th check |
| 2 | Keep the host alive 24/7 | You | `termux-wake-lock` and a restart loop, or a small VM | Definition of done #9 |
| 3 | Clear the funding NO-GO | Market, or a floor change | [MAINNET-GO-NO-GO.md](MAINNET-GO-NO-GO.md) | A reason to spend gas |
| 4 | One dry pass, then live | You, after 1–3 | `npm run once`, `keeper live` | First real decision |
| 7 | First liquidation, proven end to end | Market | `records:export`, audit read-back | Definition of done #6 |
| 8 | Crash drill | Me, once live | `kill -9`, restart, read the halt and alert | Definition of done #8 |
| 9 | Seven-day clean run | Time | daily `audit:verify`, weekly records | Definition of done #9 |

On mainnet, `keeper live` is the live route and the only command that sets `DRY_RUN=false`.

## What "no blockers, ever" honestly means

Blockers will happen: a wallet runs low, an RPC goes down, a market stays quiet
for days. No policy can prevent that, and any system claiming it would be lying
about the one thing this project refuses to lie about.

What this system does guarantee, and what `strictness.json` enforces:

- every blocker is **detected** by a named check;
- every failure is **recorded** in the audit chain;
- every fault **alerts** on the channel;
- every unrecoverable state **halts** instead of pretending to work;
- every process death **exits non-zero** and leaves a halt behind.

That is the difference between "nothing is wrong" and "nothing has been hidden".
Only the second is achievable, so only the second is promised.
