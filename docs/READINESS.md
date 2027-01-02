# Destination and readiness

This is the answer to "where are we going", and the ordered road to get there.
It is written so that no item can be quietly considered done: every row names the
command or artifact that proves it, and every open row names what it is waiting
for.

The active path is the **mainnet phone keeper on chain 1 (ethereum mainnet)**,
run through the `keeper` command in [TERMUX.md](TERMUX.md). Its readiness check is
the 40 named checks that `scripts/preflight.ts` prints for chain 1 with the baked
phone settings. This page describes that path, not the old Base test path.

## The destination

**An unattended ethereum-mainnet keeper that, whenever a borrower becomes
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
| 5 | The keeper reads real ethereum mainnet state without signing | `npm run once` |
| 6 | One real liquidation is proven end to end | `Liquidated` event, audit `sent` and `executed`, `payoutVerified`, a row from `npm run records:export` |
| 7 | A human is told, on the channel, for start / send / failure / halt | One alert per event, received |
| 8 | A crash is recorded, halted and alerted | `kill -9` the keeper, restart, observe the halt and the alert |
| 9 | Seven consecutive days with no unrecorded failure | `npm run audit:verify` daily, `npm run records:export` weekly |

Items 1–2 are code. Items 3–9 need funds, a key and a channel.

## Where we are now (read on chain 1, 2026-12-17)

Every state below is a read, not an estimate. The phone reads come from
`keeper status` on 2026-12-17 at 04:47 UTC on chain 1, block 26,647,764. A direct
read-only gate read on `https://ethereum-rpc.publicnode.com` on 2026-12-17 at
05:43–05:45 UTC returned chain 1 at blocks 26,648,042–26,648,050. No key was used
to sign and nothing was sent.

| Fresh gate read (source: `https://ethereum-rpc.publicnode.com`, 2026-12-17) | Value |
| --- | --- |
| Block and time | block 26,648,042, 05:43:23 UTC |
| Runtime code | 7,678 bytes; `keccak256(code)` = `0xd27317611a102d5648e88f5ec59dbea449801357da64578054a886452adcda47` |
| `owner()` / `operator()` | `0xbdf5cC5F73e81E5BE2d495f04BAc1A864372407a` / `0x7e0E77002DDb8482707086F9e3d97c8F9cd1350f` |
| `paused()` / `minProfitBps()` | `false` / `1` (m355 live read 2026-12-25 11:54 PST at block 26,709,586; was 10 at the earlier read) |
| `pool()` / `vault()` / `router()` / `oracle()` | `0x87870Bca3F3fD6335C3F4ce8392D69350B4fA4E2` / `0xBA12222222228d8Ba445958a75a0704d566BF2C8` / `0x68b3465833fb72A70ecDF485E0e4C7bD8665Fc45` / `0x54586bE62E3c3580375aE3723C145253060Ca0C2` |
| Operator ETH / owner ETH | `0.00688166998509984` ETH / `0.000182879385719561` ETH |
| Oracle USDC price / watchlist borrower health | `0.99981187` USD (05:44:58 UTC, block 26,648,050); a watchlist borrower health factor `1.000676577139229537` at the same block |
| Relay webhook route | live: GET and POST without a token answered `401 {"ok":false,"error":"bad or missing token"}`, 05:56:39 UTC |

| Item | State |
| --- | --- |
| Network | Chain 1 (ethereum mainnet) — the mainnet phone path |
| Keeper process | **DOWN** — no keeper process |
| Readiness | `READINESS: FAIL 35/40 (policy a0ec54052d81)` |
| Live mode | **BLOCKED** — readiness is FAIL 35/40, failed: `signer key`, `keeper funded`, `roles configured`, `signer is the contract operator`, `keeper authorised` |
| Signer key | Resolves to the old operator `0xB2B3…13A0`, not the on-chain operator `0x7e0E…350f` |
| Operator `0x7e0E…350f` balance | `0.00688166998509984` ETH — above the `0.005` ETH finish target and `MIN_SIGNER_ETH` floor, so owner funding is `0` wei and no funding transaction is sent; short `0.11811833001490016` ETH of the 0.125 ETH worst-case one-send cost (2,500,000 gas at 50 gwei) |
| Contract (mainnet path) | `0xeD36Fb8eb38804bf3E9685aeEc9190E36BDeC0Fa` — 7,678 bytes, unpaused, `minProfitBps` 1 (m355 live read 2026-12-25 11:54 PST), owner `0xbdf5cC5F73e81E5BE2d495f04BAc1A864372407a`, operator `0x7e0E77002DDb8482707086F9e3d97c8F9cd1350f`, code hash `0xd27317611a102d5648e88f5ec59dbea449801357da64578054a886452adcda47` (fresh read 05:43:23 UTC) |
| Alert channel | Each host sets `ALERT_NTFY_URL`, `ALERT_NTFY_TOPIC` and optional `ALERT_NTFY_TOKEN` (`mainnetAlertEnv` in `src/finish-plan.mjs`); no topic is baked. `keeper start`, `status:mainnet` and `gate:100` pass `alert configuration` only when the host channel is set; a half-set channel refuses |
| Keeper webhook pair | **Not set** — `KEEPER_WEBHOOK_URL` and `KEEPER_WEBHOOK_TOKEN` are missing; this is a warning, not one of the 40 checks, and `keeper status` prints it below the readiness line |
| Fast path and priority list | Wired — 8 lowest-health accounts in `PRIORITY_ACCOUNTS`, startup check, head reads, hot list and oracle polling |
| Contract (superseded, Base v4) | `0xb157626af1AFC4438222895540Fad665D97C807d`, deployed 11 Dec 2026 at block 69,192,819, 7,678 bytes, `minProfitBps` 10, operator `0x7e0E…350f` |
| Contract (superseded v1) | `0x1d8030e69E9f356e1c747D00C70371989D835f12`, 7,385 bytes, `minProfitBps` 500 — still unpaused; do not point the keeper at it |
| Funding decision | **NO-GO** — see [MAINNET-GO-NO-GO.md](MAINNET-GO-NO-GO.md) |

Fresh read, 2026-12-21: `READINESS: FAIL 35/40 (policy a9214d25a13e)` at
09:57 UTC. The five fails are the wrong-key variant of the signer rows: the run
resolved the signing key to the old operator `0xB2B33E9464c060aF8e6B95eaF77FE3954e7E13A0`,
not to `0x7e0E77002DDb8482707086F9e3d97c8F9cd1350f`: `signer key`, `keeper funded`,
`roles configured`, `signer is the contract operator`, `keeper authorised`. Chain
reads at 09:58 UTC (block 26,678,011) show `owner()` and `operator()` unchanged,
`paused()` false, `minProfitBps()` 1 (m355 live read 2026-12-25 11:54 PST), code 7,678 bytes with hash
`0xd27317611a102d5648e88f5ec59dbea449801357da64578054a886452adcda47`, operator
`0.00688166998509984` ETH and owner `0.000182879385719561` ETH. The 15 active
swap paths are allowed; the off-by-default deeper `weETH → WETH, 0.05%` path is
pending. Row 35 now fails on a contract-defined revert such as `GasCapUnset()`.
The full output, the live-source gap and the deploy delta are in
[audit/mainnet-readiness-2026-12-21.md](audit/mainnet-readiness-2026-12-21.md).

## The 40 named checks (chain 1 mainnet)

These are the exact check names that `keeper status` runs through
`scripts/preflight.ts` with the baked chain 1 settings and a deployed contract.
A skipped check counts apart from a PASS. The mainnet live gate requires
`READINESS: PASS 40/40` with no skip.

| # | Check | What it proves |
| --- | --- | --- |
| 1 | `policy loads` | `policy.json` parses and prints its digest |
| 2 | `payout verification required` | A send without a `Liquidated` event is a failure |
| 3 | `tip share is inside its cap` | The tip share is at or below its policy cap |
| 4 | `flash funding required` | Live sends must use a flash loan |
| 5 | `bonus floor set` | No bonus floor is set (`minBonusBps` 0, loose-profit rule); a positive floor fails |
| 6 | `gas ceiling set` | The gas ceiling in USD is above zero |
| 7 | `alert configuration` | At least one alert channel is configured; `keeper status`, `status:mainnet` and `gate:100` pass the baked mainnet ntfy pair to preflight |
| 8 | `sanctions list` | The screening list is present and hashed |
| 9 | `policy state not halted` | The policy state is not halted |
| 10 | `kill switch clear` | No `STOP` file is present |
| 11 | `secret file permissions` | Secret files are owner-only or absent |
| 12 | `audit chain intact` | The audit log is hash-linked and not missing |
| 13 | `contract artifact` | The compiled bytecode artifact exists |
| 14 | `payout event in ABI` | The `Liquidated` event is in the artifact ABI |
| 15 | `keeper ABI matches the compiled artifact` | The keeper ABI and the artifact agree both ways |
| 16 | `chain is ethereum mainnet` | The RPC answers chain 1 |
| 17 | `signer key` | The keeper signer loads from a named source |
| 18 | `keeper funded` | The signer holds at least the 0.005 ETH floor |
| 19 | `flash liquidator configured` | `FLASH_LIQUIDATOR` is set and is not the zero placeholder from any source |
| 20 | `roles configured` | Owner, operator and signer roles are valid and separated |
| 21 | `contract not paused` | The contract is unpaused on chain 1 |
| 22 | `contract owner matches OWNER_ADDRESS` | On-chain owner equals the configured owner |
| 23 | `contract operator matches OPERATOR_ADDRESS` | On-chain operator equals the configured operator |
| 24 | `signer is the contract operator` | The signing key is `operator()` on chain |
| 25 | `keeper authorised` | The signer is the owner or the operator |
| 26 | `owner separated from keeper` | The owner is a different address from the keeper |
| 27 | `per-trade cap is $5,000,000` | The per-trade cap is inside the approved limit |
| 28 | `daily repayment cap is $25,000,000` | The daily repayment cap is inside the approved limit |
| 29 | `gas price ceiling is 50 gwei` | The gas price ceiling is inside the approved limit |
| 30 | `tip ceiling is 15 gwei` | The tip ceiling is inside the approved limit |
| 31 | `contract code present` | The contract has bytecode at the configured address |
| 32 | `constructor values match the deploy record` | Owner, operator, vault, pool, router, oracle and floor match |
| 33 | `owner can pay for a pause` | The cold owner holds ETH for an emergency pause |
| 34 | `operator can pay for gas` | The operator holds ETH for gas |
| 35 | `liquidate estimateGas from the operator` | A dry call from the operator passes the authorisation guards and contract gates; a contract-defined refusal (a cap included) fails the row and names the error |
| 36 | `a stranger is refused by liquidate` | A random address reverts `NotOperator` |
| 37 | `cold deploy key removed` | `DEPLOY_KEY` is not left on the keeper host |
| 38 | `contract wiring` | Pool and vault match chain 1 |
| 39 | `dry run by default` | The config is in dry-run mode unless live is explicit |
| 40 | `gas limit covers measured liquidations` | The gas limit covers the 2,500,000 policy ceiling; measured medians are 1,140,000 (4,081 receipts, 2026-12-07) and 823,671 (n=9, 2026-12-21) |

With chain 1 and `FLASH_LIQUIDATOR` unset, preflight still lists 40 check rows:
`src/config.ts` falls back to the chain entry contract
`0xeD36Fb8eb38804bf3E9685aeEc9190E36BDeC0Fa` in `src/chains.ts`, so the contract
rows run. The 38-row branch is used only when no contract is configured, for
example on Base with `FLASH_LIQUIDATOR` unset: it adds `deploy key is the
deployer`, drops `contract owner matches OWNER_ADDRESS`, `contract operator
matches OPERATOR_ADDRESS` and `signer is the contract operator`, and marks nine rows SKIPPED, among them `contract not paused`, `keeper authorised` and `owner
separated from keeper`. The mainnet phone path always has the contract, so the count is 40.

## The four remaining blockers

Between now and a first automatic mainnet send, in order. Only rows 1 and 4 are
blockers; row 2 needs no action and row 3 is a warning only.

| # | Blocker | Plain fix | Command that shows it |
| --- | --- | --- | --- |
| 1 | With no signer key, the five failing rows are `signer key`, `keeper funded`, `signer is the contract operator`, `keeper authorised` and `owner separated from keeper` (35/40). With a wrong key loaded (the old operator `0xB2B3…13A0`), `roles configured` replaces `owner separated from keeper` in the five failing rows. The current operator is `0x7e0E77002DDb8482707086F9e3d97c8F9cd1350f`. | Load the key for `0x7e0E…350f` on the phone as `KEYSTORE_FILE` plus its password, or as `PRIVATE_KEY` in `~/.config/aave-keeper/secrets.env`. Never paste the key in chat or a file in this tree. | `keeper status` — all five checks must pass and readiness is `PASS 40/40` |
| 2 | Operator balance is `6881669985099840` wei (`0.00688166998509984` ETH), above the `5000000000000000` wei (`0.005` ETH) finish target and the `MIN_SIGNER_ETH` floor. The finish command needs no owner funding: `sendWei` is `0`, owner requirement is `0`, and no transaction is sent. A full send at the worst-case cost (`2,500,000` gas at `50` gwei = `0.125` ETH) is still above the current balance, but that is not the finish target. | No action needed for funding. The owner needs `0` wei. | `npm run status:mainnet` or `keeper status` — the operator balance line and `keeper funded` |
| 3 | The keeper webhook pair is not set on the phone: `KEEPER_WEBHOOK_URL` and `KEEPER_WEBHOOK_TOKEN` are missing. | Set both names in the phone secret file `~/.config/aave-keeper/secrets.env`. This is a warning only and does not block a send. | `keeper status` — prints `warning: keeper webhook` under readiness until both are set (`npm run preflight` prints `WARN  keeper webhook`) |
| 4 | The keeper is not running live. | After 1–3 pass, run `keeper live` on the phone. It refuses unless readiness is `PASS 40/40` with no skip and the operator is at or above the 0.005 ETH floor, then starts `DRY_RUN=false`. | `keeper status` — `live mode: READY` |

The policy worst case for gas is in [POLICY.md](POLICY.md):
`2,500,000 × 50 gwei = 0.125 ETH`, inside the `maxGasUsd` and `maxDailyGasUsd`
caps. The 0.005 ETH signer floor is the minimum for `keeper live`. The finish
target is the same 0.005 ETH floor; the 0.125 ETH figure is what one full send
at the policy ceiling can cost.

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
| `src/abi.ts` | ABI matches the artifact and the source | Done | `preflight` ABI checks |

### T1 — Money rules: a deterministic yes/no or amount

| Item | Requirement | State | Evidence |
| --- | --- | --- | --- |
| `policy.json` | Every limit in one digestible file | Done | `npm run policy:check` |
| `src/policy.ts` | Ceilings, daily budget, breaker, cooldown, halt | Done | Policy suite; the halt path is exercised |
| `src/funding.ts` | Floor and buffered deploy cost | Done | Funding tests |
| `src/gas-bid.ts` | Bid cut to policy and to affordability | Done | Gas-bid tests |
| `src/holdings.ts` | Holdings read from the pool, never a hardcoded list | Done | Balance report tests |
| `data/sanctions.txt` | Screening list, refreshed from a source | Done | Sanctions digest in `preflight` |
| `strictness.json` | No silent failure in the money path | Done | `npm run check:strict` |

### T2 — Runtime control: detection, scheduling, reporting, delivery

| Item | Requirement | State | Evidence |
| --- | --- | --- | --- |
| `src/keeper.ts` | Poll, watchlist, oracle fast path, sweep, breaker | Done | Unit and dry-run tests |
| `src/borrowers.ts` | Index that refuses to be silently empty | Done | Chunking and refusal tests |
| `src/alerts.ts` | Start, send, failure, halt; validated channels | Done | `npm run keys:check` validates Telegram for real |
| `src/fatal.ts` | Crash → audit → halt → alert → exit | Done | `tests/fatal.test.ts` |
| `src/records.ts` | Every execution joined to its event and price | Done | `tests/records.test.ts`; live tx math verified |
| `src/multichain.ts` | A chain 1 zero is never reported as "no funds" | Done | `tests/multichain.test.ts` |

### T3 — Operator tooling and guards

| Item | Requirement | State | Evidence |
| --- | --- | --- | --- |
| `scripts/preflight.ts` | 40 named checks on chain 1 (a skip is counted apart from a PASS), one exit code, all read-only; a separate `WARN  keeper webhook` line when the phone webhook is missing | Done | last run: `READINESS: FAIL 35/40 (policy a0ec54052d81)` |
| `scripts/keeper-command.ts`, `src/phone-command.ts` | `keeper status`, `keeper start`, `keeper stop`, `keeper live` on chain 1 with baked settings; live requires `PASS 40/40` and the operator floor | Done | `tests/keeper-command.test.ts` |
| Keeper phone webhook | `KEEPER_WEBHOOK_URL` and `KEEPER_WEBHOOK_TOKEN`; readiness warns when either is missing | Warn only | `keeper status` prints `warning: keeper webhook  KEEPER_WEBHOOK_URL or KEEPER_WEBHOOK_TOKEN is missing — alerts will not reach the phone` under readiness, and `npm run preflight` prints the same line with `WARN`. The warning is not one of the 40 named checks, and a send does not depend on these settings |
| `src/readiness.ts` | Pure row rules for all 40 readiness checks, plus cap, wiring, keeper funding, payout-event, contract-read-failure and revert rules, tested without a chain | Done | `tests/readiness.test.ts`, 17 tests; `tests/readiness-checks.test.ts`, 41 direct tests |
| `scripts/deploy.ts` | Owner-only signer, chain, funding, wiring read-back | Done | Refuses a non-owner key (tested) |
| `.github/workflows/verify.yml` | Every push | Done | `npm ci` + `npm run verify` |
| `.github/workflows/deploy.yml` | Deploy from a clean checkout, dry-run by default | Done | YAML validated; gate text exercised locally |
| `scripts/strict-check.mjs` | The strict policy, enforced | Done | `npm run check:strict` |
| `scripts/keys-check.ts`, `balance.ts`, `sweep.ts`, `audit-verify.ts` | Honest operational answers | Done | Run against live RPCs |

### T4 — Reference

| Item | Requirement | State | Evidence |
| --- | --- | --- | --- |
| `docs/` | Normative rules and ingested provider reference, separated | Done | `docs/INDEX.md`, `check:layout` |
| `docs/INCIDENTS.md` | Every defect and its guard | Done | INC-001 … INC-008 |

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
