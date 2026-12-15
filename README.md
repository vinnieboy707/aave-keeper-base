# Aave V3 liquidation keeper — Base mainnet

## Start here — two commands

```bash
npm run status         # what is configured, which chain, what is left, what to run next
npm run headstart:go   # the 72-hour dry-run measurement, in resumable chunks
```

**Secrets, filled once.** `npm run env:init` writes
`~/.config/aave-keeper/secrets.env` at mode 600 and the project `.env`. Fill the
user file once and every clone reads it automatically — real environment
variables win, then the user file, then `.env`, then the defaults in
`.env.example`. `npm run secrets:import -- <file>` merges keys exported from
another machine, by key name only.

`npm run status` is the answer to "something looks wrong": it names the
environment variable every setting came from, the chain and latency of the
resolved RPC, the signer's validity, balance and role, how much of the 72 hours is
gone, and the exact command to run next. It is read-only and needs no flags.

`npm run headstart:go` runs the head-start measurement in four-hour chunks and
resumes the same 72-hour clock after each one, so it does not need a host that
stays up. `DRY_RUN=true` is enforced and nothing is signed.

Liquidates unhealthy Aave V3 positions on Base using a Balancer V2 flash loan, so
the keeper needs no working capital: the debt asset is borrowed, the position is
liquidated, the seized collateral is swapped back on Uniswap V3, the loan and its
fee are repaid, and the profit is forwarded to an immutable cold **owner** in the
same transaction. A revocable hot **operator** can start liquidations but can
never receive or move funds.

**The only deployable Solidity file here is `contracts/FlashLiquidator.sol`**, and it
holds both `FlashLiquidator` and `RouteExecutor` — `contracts/test/` holds test
doubles and `incomplete-contract-pieces/` holds superseded attempts, both reference
only, and `scripts/contracts-check.mjs` fails the build if a `.sol` appears anywhere
else. **The live contract is v4,
`0xb157626af1AFC4438222895540Fad665D97C807d`**, deployed 11 Dec 2026 at block
69,192,819 from this source by the cold owner: same seven constructor arguments, a
profit floor on net profit in bps of the debt repaid, and an owner-set allowlist of
swap paths (`allowedPath`). v4 is the only contract address this README names. v1,
v2 and v3 are superseded; their addresses, blocks and transactions are recorded in
`spec/keeper.spec.json`.

> **Status: v4 deployed and unpaused, keeper not yet running live.** On chain
> today: v4 is 7,678 bytes, `minProfitBps()` is 10, `paused()` is false, and 16
> packed paths are allowed — read from `PathAllowedChanged`, not from a list; the
> two WETH/USDC 0.05% paths that v2 allowed are not among them. Read on 13 Dec
> 2026: `codeHash` `0x58aae6…5b62`, the hash in
> `data/executor-deployment.json`. v3, v2 and v1 are **still unpaused** (addresses
> in `spec/keeper.spec.json`), and v1 still holds its 500 bps floor, so pause all
> three before the keeper points anywhere near them. Every lender requirement,
> its document, its code and its test are in [docs/LIQUIDATION.md](docs/LIQUIDATION.md).
> `npm run typecheck` and every static gate pass, and the unit suite is
> green (`node --import tsx --test tests/*.test.ts`; the count is whatever that
> command reports, never a number copied into this file). `npm run verify`
> was **not** run end to end here: it includes the Forge suites and this host has no
> `forge`. Nothing here has traded real money yet. `DRY_RUN=true` is the default.
> `npm run ready` still stops on funding, the deploy key and the alert channel — no
> alert channel is configured, and a live keeper without one is refused at startup
> by design.

## Quickstart

```bash
npm run env:init          # user secrets file + .env at mode 600, never overwrites
npm run ready             # config, keys, policy, sanctions, funding, roles, audit chain
npm run once              # one dry pass; nothing is signed
```

Live operation needs `KEYSTORE_FILE` (preferred, encrypted at rest) or
`PRIVATE_KEY` for the operator key, a deployed
`FLASH_LIQUIDATOR`, and `DRY_RUN=false`. Read [docs/RUNBOOK.md](docs/RUNBOOK.md)
before the first live send.

## What is enforced, and where to read it

| Concern | Document | Enforced by |
| --- | --- | --- |
| Threats, controls, evidence, honest non-goals | [docs/SECURITY.md](docs/SECURITY.md) | `check:security`, contract and fork tests |
| Every money rule and the measured gas floor | [docs/POLICY.md](docs/POLICY.md) | `policy.json` digest, 30+ policy tests |
| The flash universe and the pool competition board | [docs/POOL-SEARCH.md](docs/POOL-SEARCH.md) | `npm run universe`, `npm run pools`, `npm run paths` |
| How a liquidation becomes money, and where it stops | [docs/SYSTEM-MAP.md](docs/SYSTEM-MAP.md) | every policy field, verified address and refusal, in one place |
| A report every 100 executions, readable on demand | [docs/REPORTING.md](docs/REPORTING.md) | `npm run report`, `tests/roll.test.ts` |
| The shared event log and the instruction feed | [docs/LOOP.md](docs/LOOP.md) | `npm run loop`, `tests/loop.test.ts` |
| The keeper's own health: five repair rules, what each refuses, and the off switches | [docs/SELF-REPAIR.md](docs/SELF-REPAIR.md) | `npm run repair`, `tests/self-repair.test.ts` |
| What GitHub actually did, and why CI is not evidence yet | [docs/CI.md](docs/CI.md) | `check:workflows`, `tests/workflows-check.test.ts` |
| Where each documented number actually lives | [docs/AUDIT-CLAIMS.md](docs/AUDIT-CLAIMS.md) | `check:constants`, `tests/doc-constants.test.ts` |
| How to be first: the bid, the 125 ms round, the clock | [docs/FRONT-RUNNING.md](docs/FRONT-RUNNING.md) | `tests/bidder.test.ts`, `tests/rounds.test.ts`, `npm run latency` |
| Setting up on a phone, and the folder mistake that breaks it | [docs/TERMUX.md](docs/TERMUX.md) | `pwd`, `npm run` inside the project folder |
| Which code is custody-critical and what it may depend on | [docs/CRITICALITY.md](docs/CRITICALITY.md) | `check:criticality` |
| Every input, output and caller, and where the system contradicts itself | [docs/MAP.md](docs/MAP.md) | `npm run integrity`, `tests/integrity.test.ts` |
| Keys, roles, separation and rotation | [docs/KEYS.md](docs/KEYS.md) | `keys:check`, `preflight` |
| The Ethereum mainnet deploy and keeper: the read-verified addresses, the exact commands, the guards, the measured gas and the rollback. The keeper runs on chain 1 with `CHAIN_ID=1`, and nothing has run there yet | [docs/MAINNET-DEPLOY.md](docs/MAINNET-DEPLOY.md) | `npm run verify:chains`, `tests/chains.test.ts`, `test:mutation` |
| Operational procedures, always-on units and incident response | [docs/RUNBOOK.md](docs/RUNBOOK.md) | Preflight role, pause and audit checks |
| Every defect found and the guard that prevents it | [docs/INCIDENTS.md](docs/INCIDENTS.md) | The guards listed in each entry |
| Which controls are permanent, which are deferred, and the trigger that ends each deferral | [docs/COMPLIANCE.md](docs/COMPLIANCE.md) | `tests/compliance.test.ts` |
| No silent errors: the rules, the fatal path, and what the policy does not claim | [docs/STRICT.md](docs/STRICT.md) | `check:strict`, `tests/fatal.test.ts` |
| The activation ramp, telemetry and the failure playbooks | [docs/ACTIVATION.md](docs/ACTIVATION.md) | `activate`, `telemetry`, `guide` |
| The external standards audited against, and the honest gaps | [docs/STANDARDS.md](docs/STANDARDS.md) | Reviewed per deploy; gaps listed with what closes each |
| The timeline, its ordering laws and the send-path budget | [docs/TIMELINE.md](docs/TIMELINE.md) | `timeline`, `check:loops` |
| The measurement's three clocks, timing policy and timing audit | [docs/TIMING.md](docs/TIMING.md) | `check:strict`, `tests/timing.test.ts` |
| The device-only dashboard server and its access model | [docs/SERVER.md](docs/SERVER.md) | `npm run serve`, `tests/access.test.ts` |
| What winning a contested liquidation costs, and the stop rule | [docs/COMPETITION.md](docs/COMPETITION.md) | `timeline` |
| Every automated control, its code anchor, its evidence and its failure outcome | [docs/CONTROLS.md](docs/CONTROLS.md) | `check:controls`, `controls.json` |
| Every function, argument, event and error, with the addresses and the numbers | [docs/REFERENCE.md](docs/REFERENCE.md) | `check:spec` over `spec/keeper.spec.json` |
| Every revert reason and the one action that fixes it | [docs/ERRORS.md](docs/ERRORS.md) | `check:spec` |
| What changed, when, and the evidence for the date | [docs/CHANGELOG.md](docs/CHANGELOG.md) | `check:spec` (spec version and digest) |
| Every flash-lender rule, the doc URL, the verdict, the line and the test | [docs/flash-lender-conformance.md](docs/flash-lender-conformance.md) | `npm run test:contract`, `npm run test:fork` |
| Fresh clone to a dry run in ten minutes | [docs/GETTING-STARTED.md](docs/GETTING-STARTED.md) | `docs-check` |
| Every name the system uses, A–Z, and the API call budget | [docs/NAMES.md](docs/NAMES.md) | `check:layout` |
| One page for the phone: what it does, how to start it, what each alert means, how to stop it | [docs/START-HERE.md](docs/START-HERE.md) | `docs-check` |
| Rebuild from nothing after a wipe, and the one file to save | [docs/REBUILD.md](docs/REBUILD.md) | `docs-check` |
| Destination, definition of done, tiered checklist and the open road | [docs/READINESS.md](docs/READINESS.md) | `npm run ready`, `preflight` |
| Vocabulary used across code and docs | [docs/GLOSSARY.md](docs/GLOSSARY.md) | — |
| The first-party audit: findings, fixes and accepted risks | [docs/AUDIT-2026-12-06.md](docs/AUDIT-2026-12-06.md) | `npm run verify`, `npm run test:fork` |
| The attacker's audit of the contract that ships at `537f581`: eight questions, the findings, and what must change before real money | [docs/AUDIT-CANONICAL-537f581.md](docs/AUDIT-CANONICAL-537f581.md) | `tests-audit/` (`FOUNDRY_TEST=tests-audit forge test`), `check:contracts` |
| Three profit tracks measured on Base, and the one to pursue | [docs/PROFIT-OPTIONS.md](docs/PROFIT-OPTIONS.md) | Read-only chain measurements, 6 Dec 2026 |
| Where a trade can actually happen: the floor, the speed and the venue, measured over 30 days, with one recommendation | [docs/MAKE-A-TRADE.md](docs/MAKE-A-TRADE.md) | `npm run make:trade` |
| Where the first real dollar is: every Aave V3 mainnet borrower with debt, ranked by health factor, with the block and the hosts it was read from (read-only) | [docs/LIQUIDATION-SCOUT.md](docs/LIQUIDATION-SCOUT.md) | `npm run scout:mainnet` |
| The readiness verdict for 10 Dec 2026: measured cost per send, the 7-day opportunities, the break-even win rate and the free tiers | [docs/MAINNET-GO-NO-GO.md](docs/MAINNET-GO-NO-GO.md) | `npm run preflight`, oracle and gas reads |
| Every revenue claim re-derived from 30 days of Base liquidations, with the verdict | [docs/PROFIT-AUDIT-REAL.md](docs/PROFIT-AUDIT-REAL.md) | `eth_getLogs`, receipts, quoter reads, 7 Dec 2026 |
| The reconciled edge measurement: the 15 gwei shelf, latency wins versus gas-bought wins, and the 16.7 % that clear cap and floor | [docs/EDGE-MEASUREMENT.md](docs/EDGE-MEASUREMENT.md) | `eth_getLogs` from two providers, receipts, 4–7 Dec 2026 |
| The money-handling standard: clause-cited controls, applicability, authorisation and what stays manual | [docs/MONEY-HANDLING-STANDARD.md](docs/MONEY-HANDLING-STANDARD.md) | `check:caps`, `ledger:verify`, `reconcile` |
| Operating the 72-hour measurement on `vdizzle`: symptoms, pause/resume, the decision point, phone alerts | [docs/RUNBOOK-OPS.md](docs/RUNBOOK-OPS.md) | `headstart:go`, `journalctl --user -u keeper-headstart` |
| Documentation map, normative vs ingested | [docs/INDEX.md](docs/INDEX.md) | `check:layout` |
| How every change is gated, resolved and audited | [AGENTS.md](AGENTS.md) | `check:docs`, the gate table above |
| Diagnosing a failure the gates did not catch | [docs/TROUBLESHOOTING.md](docs/TROUBLESHOOTING.md) | `check:docs`; worked example in `tests/deploy-units.test.ts` |

## Gates

| Command | What it proves | Time |
| --- | --- | --- |
| `npm run verify` | Types, contract build, the unit suite, 19 contract tests, 13 exploit tests from `tests-audit/`, red/empty/config/criticality/strict/controls/caps/security/secrets/ledger/loops/timeline/layout/docs/audit checks | ~60 s |
| `npm run check:spec` | The spec's ABI is the compiled artifact's, both generated pages are current, every doc address is in the spec, every recorded claim still holds, and the changelog records this spec's version and digest. Offline | instant |
| `npm run lint` | Static checks only: types, every config read, the no-silent-error rules, and the documentation lint | ~10 s |
| `npm run build` | Emits the runnable keeper to `dist/` (what `npm start` runs) | ~5 s |
| `npm run ready` | The deployment gate: config, keys, policy, sanctions, funding, contract roles, pause, audit chain | ~10 s |
| `npm run test:fork` | Live-Base: real Balancer flash loan and live protocol wiring (prints SKIPPED, never PASS, without `FORK_RPC_URL`) | ~5 s |
| `npm run audit:verify` | Every audit line links to the one before it; `-- --require` fails when the log is missing or has no line | instant |
| `npm run policy:check` | `policy.json` parses against the `Policy` type; prints its digest | instant |

## Repository map

Generated from `criticality.json` by `npm run layout:sync`. Do not hand-edit;
`check:layout` fails when it drifts.

<!-- repo-map:start -->
| Tier | Name | Members |
| --- | --- | --- |
| 0 | Custody | `contracts/FlashLiquidator.sol`, `src/abi.ts`, `src/chain.ts`, `src/execute.ts`, `src/executor.ts`, `src/payout.ts`, `src/prepared.ts`, `src/signer.ts` |
| 1 | Money rules | `controls.json`, `data/sanctions.txt`, `src/chains.ts`, `policy.json`, `spec/keeper.spec.json`, `src/push-lane.ts`, `src/oracle-batch.ts`, `src/price-usd.ts`, `src/bidder.ts`, `src/caps.ts`, `src/config.ts`, `src/direction.ts`, `src/dislocation.ts`, `src/event-feed.ts`, `src/flash-fee.ts`, `src/flash-universe.ts`, `src/flash.ts`, `src/funding.ts`, `src/gas-bid.ts`, `src/l1-fee.ts`, `src/landing.ts`, `src/ledger.ts`, `src/liquidation-math.ts`, `src/loan-source.ts`, `src/logger.ts`, `src/market.ts`, `src/policy.ts`, `src/pool-board.ts`, `src/pool-book.ts`, `src/prepared-routes.ts`, `src/reconcile.ts`, `src/replay.ts`, `src/route-encode.ts`, `src/route-plan.ts`, `src/sanctions.ts`, `src/secrets.ts`, `src/sizing.ts`, `src/swap-pause.ts`, `src/sweep.ts`, `src/tip-shelf.ts`, `src/tuning.ts`, `src/v3-math.ts`, `src/allow-paths.ts`, `src/chain-paths.ts`, `src/bundle-preflight.ts`, `src/bundle.ts`, `src/hot-list.ts`, `src/triggers.ts` |
| 2 | Runtime control | `docs/AUDIT-FIVE-PROPERTIES.md`, `docs/PROVIDER-AUDIT.md`, `src/access.ts`, `src/alerts.ts`, `src/webhook.ts`, `src/balance-report.ts`, `src/borrowers.ts`, `src/competition.ts`, `src/decisions.ts`, `src/fatal.ts`, `src/heartbeat.ts`, `src/holdings.ts`, `src/index.ts`, `src/keeper.ts`, `src/latency.ts`, `src/limit.ts`, `src/lock.ts`, `src/loop.ts`, `src/hub-loop.ts`, `src/hub-instructions.ts`, `src/multichain.ts`, `src/notices.ts`, `src/oracle-feed.ts`, `src/outcomes.ts`, `src/records.ts`, `src/roll.ts`, `src/rounds.ts`, `src/rpc-pool.ts`, `src/self-repair.ts`, `src/supabase.ts`, `src/telemetry.ts`, `src/ws-watch.ts`, `strictness.json`, `src/accuracy.ts`, `src/path-cache-file.ts` |
| 3 | Operator tooling and guards | 241 entries — see [docs/CRITICALITY.md](docs/CRITICALITY.md) |
| 4 | Reference | 39 entries — see [docs/CRITICALITY.md](docs/CRITICALITY.md) |
<!-- repo-map:end -->

## Directories

| Path | What lives there | Rule |
| --- | --- | --- |
| `src/` | The keeper. 39 modules, tiered 0–2 | Money code may only depend on money code |
| `contracts/` | `FlashLiquidator.sol` and its suites (mock + live fork) | Owner-only rescue and roles; no funds held between transactions |
| `scripts/` | Operator tooling and gates. Never imported by `src/` | Every script is reachable from `package.json` |
| `tests/` | Unit tests for `src/` | Every Tier 0/1 module is pinned by one |
| `tests-red/` | A deliberately failing test used by `check:red` | Fixture, not a suite |
| `data/` | The committed OFAC screening list | Refreshed by `npm run sanctions:refresh` |
| `docs/` | Normative documents plus ingested provider reference | Normative vs reference, see [docs/INDEX.md](docs/INDEX.md) |
| `logs/`, `state/` | Audit chain and budget state. Git-ignored | Ship off-host; never edit |

## Rules this repository holds itself to

- Money never moves without a policy decision, a profit floor inside the signed
  calldata, and a payout verification against the owner's balance.
- A hot key that is stolen can waste its own gas. It cannot redirect a cent.
- A check that cannot run reports SKIPPED, not PASS.
- A failing gate names the file, the line or the command that failed.
- Nothing is deleted to make a check pass; evidence is sealed, not erased.

## Current blockers

1. **Funding on Base** — the owner holds **0 ETH on Base** and the keeper holds
   `0.000700368` ETH, below the `0.005` floor. The funds that do exist are on
   other chains and cannot pay Base gas:
   keeper `0.002385938` ETH on Arbitrum + `0.000357755` on Ethereum;
   owner `0.000730573` on Arbitrum + `0.000280073` on Ethereum. The deploy floor
   and the keeper floor are each `MIN_SIGNER_ETH=0.005`.
2. **Owner address** — the owner (`0xbdf5…407a`) is a constructor argument and
   immutable, and its key never needs to exist on any host: set `OWNER_ADDRESS` to
   it and deploy with the key that is already here. The deploy is signed by the
   keeper key, which becomes the operator and never the owner.
3. **Alerts** — no `ALERT_WEBHOOK_URL` or `TELEGRAM_*` channel is configured.
4. **One contract address, in one place** — `FLASH_LIQUIDATOR` must name v2
   (`0x931aD…E083`) in exactly one layer. A copy left in a shell, in PM2's saved
   environment, or in the user secrets file that says v1 is now a **startup
   refusal** that prints every copy, not a silent win for the wrong layer. See
   [docs/CONFORMANCE.md](docs/CONFORMANCE.md).

`npm run balance` prints every chain for both addresses, not just Base, so a
zero is never reported without saying where the money actually is.
