# Aave V3 liquidation keeper — Base mainnet

Liquidates unhealthy Aave V3 positions on Base using a Balancer V2 flash loan, so
the keeper needs no working capital: the debt asset is borrowed, the position is
liquidated, the seized collateral is swapped back on Uniswap V3, the loan and its
fee are repaid, and the profit is forwarded to an immutable cold **owner** in the
same transaction. A revocable hot **operator** can start liquidations but can
never receive or move funds.

> **Status: dry-run process alive, not deployed, not live.** 273 unit tests pass;
> every gate passes except the Forge contract suite (Forge is not installed on
> this host). The operator `0x7e0E…350f` holds `0.004947` ETH on Base, short
> `0.0000528` ETH of the `0.005` floor; nothing was sent. The owner `0xbdf5…407a`
> holds `0.000252` ETH. The keeper runs with `DRY_RUN=true`; nothing here has
> traded real money yet.

## Quickstart

```bash
npm run env:init          # .env at mode 600, from .env.example, never overwrites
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
| Which code is custody-critical and what it may depend on | [docs/CRITICALITY.md](docs/CRITICALITY.md) | `check:criticality` |
| Keys, roles, separation and rotation | [docs/KEYS.md](docs/KEYS.md) | `keys:check`, `preflight` |
| Operational procedures and incident response | [docs/RUNBOOK.md](docs/RUNBOOK.md) | Preflight role, pause and audit checks |
| Every defect found and the guard that prevents it | [docs/INCIDENTS.md](docs/INCIDENTS.md) | The guards listed in each entry |
| Which controls are permanent, which are deferred, and the trigger that ends each deferral | [docs/COMPLIANCE.md](docs/COMPLIANCE.md) | `tests/compliance.test.ts` |
| No silent errors: the rules, the fatal path, and what the policy does not claim | [docs/STRICT.md](docs/STRICT.md) | `check:strict`, `tests/fatal.test.ts` |
| Every automated control, its code anchor, its evidence and its failure outcome | [docs/CONTROLS.md](docs/CONTROLS.md) | `check:controls`, `controls.json` |
| Destination, definition of done, tiered checklist and the open road | [docs/READINESS.md](docs/READINESS.md) | `npm run ready`, `preflight` |
| Vocabulary used across code and docs | [docs/GLOSSARY.md](docs/GLOSSARY.md) | — |
| Documentation map, normative vs ingested | [docs/INDEX.md](docs/INDEX.md) | `check:layout` |

## Gates

| Command | What it proves | Time |
| --- | --- | --- |
| `npm run verify` | Types, contract build, 273 unit tests, 11 contract tests, red/empty/config/criticality/strict/controls/security/layout/audit checks | ~45 s |
| `npm run ready` | The deployment gate: config, keys, policy, sanctions, funding, contract roles, pause, audit chain | ~10 s |
| `npm run test:fork` | Live-Base: real Balancer flash loan and live protocol wiring (prints SKIPPED, never PASS, without `FORK_RPC_URL`) | ~5 s |
| `npm run audit:verify` | Every audit line links to the one before it | instant |
| `npm run audit:repair` | Seals a broken chain whole, anchors its digest, and starts a verifiable new chain | instant |
| `npm run policy:check` | `policy.json` parses against the `Policy` type; prints its digest | instant |

## Repository map

Generated from `criticality.json` by `npm run layout:sync`. Do not hand-edit;
`check:layout` fails when it drifts.

<!-- repo-map:start -->
| Tier | Name | Members |
| --- | --- | --- |
| 0 | Custody | `contracts/FlashLiquidator.sol`, `src/abi.ts`, `src/chain.ts`, `src/execute.ts`, `src/prepared.ts`, `src/payout.ts`, `src/signer.ts` |
| 1 | Money rules | `src/config.ts`, `src/policy.ts`, `src/gas-bid.ts`, `src/funding.ts`, `src/flash.ts`, `src/liquidation-math.ts`, `src/market.ts`, `src/sanctions.ts`, `src/sweep.ts`, `src/logger.ts`, `policy.json`, `data/sanctions.txt`, `controls.json` |
| 2 | Runtime control | `src/keeper.ts`, `src/borrowers.ts`, `src/oracle-feed.ts`, `src/outcomes.ts`, `src/decisions.ts`, `src/index.ts`, `src/alerts.ts`, `src/holdings.ts`, `src/balance-report.ts`, `src/multichain.ts`, `src/fatal.ts`, `strictness.json`, `src/records.ts` |
| 3 | Operator tooling and guards | 64 entries — see [docs/CRITICALITY.md](docs/CRITICALITY.md) |
| 4 | Reference | 5 entries — see [docs/CRITICALITY.md](docs/CRITICALITY.md) |
<!-- repo-map:end -->

## Directories

| Path | What lives there | Rule |
| --- | --- | --- |
| `src/` | The keeper. 28 modules, tiered 0–2 | Money code may only depend on money code |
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

1. **Funding on Base** — the operator `0x7e0E…350f` holds
   `0.004947156663854734` ETH on Base, short `0.000052843336145266` ETH of the
   `0.005` floor. The owner `0xbdf5…407a` holds `0.000252325025834744` ETH on
   Base. No gas money was sent to any wallet.
2. **Owner key** — the owner (`0xbdf5…407a`) is immutable and must sign the
   deploy. `DEPLOY_KEY` and `DEPLOY_KEYSTORE_FILE` are not set. Provide the
   keystore as `DEPLOY_KEYSTORE_FILE` + `DEPLOY_KEYSTORE_PASSWORD_FILE`
   (preferred), or `DEPLOY_KEY`, where the deploy runs; the keystore does not
   need to reach this host.
3. **Alerts** — no `ALERT_WEBHOOK_URL` or `TELEGRAM_*` channel is configured in
   this workspace.
4. **Deployment** — no `FLASH_LIQUIDATOR` yet (see [docs/RUNBOOK.md](docs/RUNBOOK.md)).
   Prepared deploy: chain 8453, gas 1,174,576 at 0.006 gwei, cost
   `0.000007047456` ETH, bytecode sha256
   `6949db5329f941244460e39888c2bf8e0f22df03270deae767d59918f37bbc47`.
5. **Phone-side audit log** — the 1,568-line phone audit log is not in this
   workspace; the local chain is 0 lines before the keeper start and verifies.
   `npm run audit:repair` seals a broken chain without deleting evidence.

`npm run balance` prints every chain for both addresses, not just Base, so a
zero is never reported without saying where the money actually is.
