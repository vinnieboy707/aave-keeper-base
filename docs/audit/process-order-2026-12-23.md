# Whole-repo process order audit (m336)

Read-only audit of the real run order across the repository: deploy path,
readiness ladder of 40 checks, the 100/100 gate and queue ladder, npm scripts
and CI, keeper startup and init, SQL and migration file order, module import
order, and the end-to-end path for Ethereum mainnet, Base, Arbitrum One and
Solana.

Read on 2026-12-23 and 2026-12-24 (America/Los_Angeles). No key was read,
printed or changed. No transaction was sent. No contract, deploy gate or money
path file was edited. The audit read the files listed at each row and ran the
new order check plus the existing checks.

## Result summary

| Area | Real order found | Misorder fixed here | Stays OPEN |
| --- | --- | --- | --- |
| 1. Deploy path | config check -> deploy gate -> dry-run deploy -> confirm deploy (gate again) -> record | none in code; documented | universal deploy floor and gate gap; owner key on `cast` command line |
| 2. Readiness ladder (40) | policy -> environment -> artifact -> chain -> signer -> contract config -> roles -> caps -> deployed contract -> residue/wiring/dry/gas | three failure branches shrank or renamed rows; fixed to keep the 40 names | "queue from 100/100 to 110" target not found in repo |
| 3. Scripts, npm, CI | lint -> typecheck -> compile -> contract checks -> tests -> gates | none needed; guarded | standalone `npm run deploy:contract` without `--confirm` expects an artifact from an earlier build |
| 4. Keeper startup | config -> lock -> signer -> signer separation -> RPC client -> socket prewarm -> chain id -> wallet -> listeners -> keeper loop | none needed; guarded | none |
| 5. SQL and migration files | parent tables and functions before foreign keys, triggers and guards | none needed; guarded | notify_push / fee_ledger are applied outside `phone-sql.mjs` |
| 6. Module imports | 227 TypeScript modules, 0 runtime cycles; 2 type-only back edges | none needed; guarded | none |
| 7. Four chains | see the four matrices below | none needed; guarded | Arbitrum RPC fallback and log fallback; Base-only Aave lender address; Solana read-only by design |

## Area 1 - Deploy path

Real order, step by step:

1. `.github/workflows/deploy.yml:48-72` checks `DEPLOY_KEY`, `DEPLOYER_ADDRESS`,
   `OWNER_ADDRESS`, `OPERATOR_ADDRESS`, refuses equal owner and operator, then
   `npm ci` (`deploy.yml:73-77`).
2. `deploy.yml:76-84` runs `npm run deploy:gate` (five agents; the verify agent
   runs `npm run verify`, which compiles the contract at `package.json` verify
   position 3 before `check:contracts`).
3. `deploy.yml:86-97` runs `npm run deploy:contract` without `--confirm`
   (dry run, signs nothing). `scripts/deploy.ts:93` loads config, `:104-105`
   runs the deploy gate only when `--confirm` is given, `:119` reads the deploy
   signer only after the gate, `:286` sends `wallet.deployContract`.
4. `deploy.yml:99-117` runs `npm run deploy:contract -- --confirm`; the script
   runs `deploy:gate` again at `scripts/deploy.ts:104-105` before
   `resolveSigner('deploy')` at `:119`.
5. `deploy.yml:119-130` records the deployment from `deploy.log`.

Ownership transfer: there is no `transferOwnership` step in the deploy path.
The owner is an immutable constructor argument set at deploy time and checked
in readiness rows 22 and 26. The cold owner's ordered setup after deploy is
`docs/UNIVERSAL-DEPLOY-PLAN.md` and `npm run deploy:universal` (plan only,
offline). This is deliberate, not a missing step.

Fixes: none. The gate, the deploy script and the contract were not edited.

OPEN:

- `scripts/universal-deploy.ts:30` sets `MIN_PROFIT_BPS = 1n`, while
  `scripts/deploy.ts:76` uses `DEFAULT_PROFIT_FLOOR_BPS` (10 bps). The
  universal deploy path also has no `deploy:gate` call. Both touch the deploy
  gate / contract arguments and need Chenzo's decision.
- `scripts/universal-owner-setup.mjs:35` passes `OWNER_PRIVATE_KEY` to `cast`
  as `--private-key` on the command line. That is a key-handling issue, not an
  order issue, and is not edited here (keys are off limits).

## Area 2 - Readiness ladder of 40 and the 100/100 gate

Real order in `scripts/preflight.ts` (row numbers = `docs/READINESS.md`):

| Rows | Group | Files and lines |
| --- | --- | --- |
| 1-6 | policy loads, payout verification, tip share, flash funding, bonus floor, gas ceiling | `preflight.ts:178-179` |
| 7 | alert configuration | `preflight.ts:188` |
| 8 | sanctions list | `preflight.ts:210` |
| 9-12 | policy state not halted, kill switch, secret file permissions, audit chain | `preflight.ts:222-249` |
| 13-15 | contract artifact, payout event in ABI, keeper ABI matches artifact | `preflight.ts:259-266` |
| 16 | chain is ethereum mainnet | `preflight.ts:275` |
| 17-18 | signer key, keeper funded | `preflight.ts:283-294` |
| 19-20 | flash liquidator configured, roles configured | `preflight.ts:356-367` |
| 21-26 | paused, owner, operator, signer is operator, authorised, owner separated | `preflight.ts:422-438` |
| 27-30 | per-trade, daily, gas price, tip approved limits | `preflight.ts:447` |
| 31-36 | contract code, constructor values, owner/operator gas, estimateGas, stranger refused | `preflight.ts:465-586` |
| 37-40 | cold deploy key removed, wiring, dry run by default, gas limit | `preflight.ts:592-610` |

Each tier runs after what it depends on: policy before every policy-derived
row; secret/audit evidence before the artifact; the artifact before the ABI
rows; the chain id read before the signer and contract rows; roles before the
role rows; the deployed contract code before the constructor and entry-point
rows; the deploy key residue check last. The no-contract branch (Base with
`FLASH_LIQUIDATOR` unset) keeps 38 rows with 9 `skip(` calls, pinned by
`tests/readiness-gates.test.ts`.

Misorders fixed (failure paths changed the ladder):

- `scripts/preflight.ts:267-270` artifact read failure used to print one row
  (`contract artifact`) and drop rows 14 and 15. It now calls
  `artifactReadFailureRows` (`src/readiness.ts:555`), which prints all three
  names as FAIL.
- `scripts/preflight.ts:183-185` policy load failure used to print one row
  (`policy loads`) and drop rows 2-6. It now calls `policyLoadFailureRows`
  (`src/readiness.ts:569`), which prints `policy loads` plus the five policy
  limit rows as FAIL.
- `scripts/preflight.ts:450-452` approved-limit read failure used to print a
  row named `policy caps inside the approved limits`, which is not one of the
  40 names. It now calls `policyCapsFailureRows` (`src/readiness.ts:589`),
  which prints the four approved-limit row names from `APPROVED_LIMITS`.

`scripts/gate-100.mjs` and `src/gate-100-core.mjs` (the 100/100 gate, 12
lines) run their checks in dependency order: the count and verdict lines come
from the readiness rows and the chain reads, and a failed chain read marks the
readiness line FAIL rather than passing.

Queue from 100/100 to 110: no tier, gate, script, config value or doc mentions
a queue target of 110. Searches over `src/`, `scripts/`, `jobs/`, `config/`,
`spec/` and `docs/` found only unrelated numbers. The nearest ladders are:

- the readiness 40 and `gate:100` above; and
- `public.queue_rows`, where 100/100 is 1350 done rows. Last read:
  `jobs/queue-progress.json` and `jobs/queue-triage.json` show 1360 done and
  26 open at 2026-12-23 (`docs/audit/open-queue-2026-12-23.md`).

OPEN: what "110" means (a new readiness target, a gate line, or a queue row
count) is not in the repository and needs Chenzo.

## Area 3 - Scripts, npm scripts and CI order

- `package.json` `verify`: `lint:eslint` -> `typecheck` -> `compile:contract`
  -> `check:contracts` -> `check:contract-address` -> `npm test` -> suite
  tests -> config, criticality, strict, controls, caps, security, secrets ->
  ledger and audit verify -> layout, commands, docs -> proof, runbook, boards,
  scripts, error ladders, index, status, constants, liquidation, spec,
  workflows, fleet -> integrity, agent rules, rule tests, stats -> chains,
  active-listening, webhook-routing, cited, canon, process-order. Every step
  that reads the compiled artifact runs after `compile:contract`.
- `package.json` `lint`: `lint:eslint` -> `typecheck` -> `check:config` ->
  `check:strict` -> `check:docs`.
- `package.json` `ready`: `compile:contract` -> `check:config` -> `keys:check`
  -> `preflight`.
- `scripts/chains-config-check.ts` runs in `check:chains`, after the tests.
- `scripts/keeper-command.ts`: `start` runs `ready` then `launchKeeper('live')`;
  live restarts re-check readiness before the keeper process starts.
- `scripts/finish-mainnet.ts` live mode sends the funding transaction before
  writing the operator key and webhook so a failed send writes nothing; this
  is documented in the file. Dry mode prints the plan, then preflight, then
  the dry keeper.
- CI: `.github/workflows/verify.yml` installs dependencies and actionlint
  before `npm run verify`; `.github/workflows/self-heal.yml` has the same
  order. `.github/workflows/deploy.yml` runs the config check before the gate,
  the gate before the dry-run deploy, the dry-run before the confirm deploy,
  and the record step last.

Fixes: none needed. OPEN: a standalone `npm run deploy:contract` (no
`--confirm`) does not run `compile:contract` itself; it expects the artifact
from an earlier build or from `deploy:gate`. The workflow always runs the gate
first, so CI order is correct. The deploy script is not edited here.

## Area 4 - Keeper startup and init order

`src/index.ts`:

1. `:80` `loadConfig()` - env layers, chain id, RPC endpoints, contract address.
2. `:88` `acquireLock` - single-instance lock.
3. `:94` `attachKeeperSigner` - signer key.
4. `:102` `assessLiveSigner` - live signer separation.
5. `:111` `createClient`; `:118` `prewarmRpcSocket`; `:128` `getChainId`.
6. `:133` `createWallet`.
7. `:414` `triggers.start()` - listeners (newHeads and log subscriptions in
   `src/triggers.ts:915-922`).
8. `:426` `runKeeper`.

`runKeeper` in `src/keeper.ts`: `:295` `loadPolicy` -> `:374` sanctions ->
`:379` alerts -> `:391` webhook warning -> `:452` halted refusal -> `:463-466`
head, `BorrowerIndex`, `MarketReader` -> `:692` STARTUP log -> `:870`
`onHealthReady` reporter -> loop (`:1082` heartbeat). A head that arrives
before `:870` is buffered in `pendingHealth` (`src/index.ts:237`), deliberate.
The supervisor checks `state/keeper.lock` and `state/keeper-mode`, then calls
`keeper-cli.sh live` when the marker says live (`deploy/termux/keeper-supervisor.sh`).

Fixes: none. The new check guards this order.

## Area 5 - SQL and migration file order

- `db/schema.sql`: `keeper.audit_lines` (`:16`) is created before
  `keeper.executions` (`:31`) and its foreign key `references
  keeper.audit_lines (seq)` (`:33`). `scripts/db-migrate.ts` applies it in one
  transaction and expects 7 tables (`TABLES = 7`, `:18`), matching the 7
  `create table` statements in `db/schema.sql`.
- `db/shared_ledger_v1.sql`: `public.shared_rules` (`:37`) is created before
  `public.shared_rule_citations` (`:55`) and its foreign key to
  `shared_rules(rule_key)` (`:58`).
- `db/public-notify-push.sql` defines `public.notify_push` (`:26`) and must be
  applied before `db/public-fee-ledger.sql`. The fee-ledger file creates
  `public.tg_notify_fee` (`:51`), then refuses to create the trigger when
  `notify_push` is missing (`:74-76`, message says apply notify-push first),
  then creates the trigger (`:85`).
- `scripts/phone-sql.mjs:9` `SQL_FILES` order:
  `log_accountability_v1.sql`, `outcome_logs_v1.sql`, `shared_runbook_v1.sql`,
  `shared_ledger_v1.sql`. None of the four depends on another in the list;
  `shared_ledger_v1.sql` has its parent table before its foreign key.

Fixes: none needed. The new check guards all of the above. OPEN:
`public-notify-push.sql` and `public-fee-ledger.sql` are applied outside
`phone-sql.mjs`, so their order is enforced by the guard inside
`public-fee-ledger.sql` and by `tests/fee-ledger.test.ts`, not by one runner.

## Area 6 - Module import and dependency order

Scanned every `.ts` file under `src/` and `scripts/` (227 modules) for
relative runtime imports. Result: 0 runtime cycles. Two back edges exist only
as type imports, which are erased at compile time and cannot form a runtime
cycle:

- `src/chain.ts:17` `import type { Config } from './config.js'` (while
  `src/config.ts` imports `./chain.js` at runtime through `src/triggers.ts`).
- `src/webhook.ts:27` `import type { WatchNearAlertPayload } from
  './watch-near-alerts.js'` (while `src/watch-near-alerts.ts:28` imports
  `./webhook.js` at runtime).

No inverted dependency was found. The new check fails on any runtime cycle.

## Four chains - end-to-end order

Each chain follows the same order: config and chain id load -> RPC and
fallback -> watchers and log ranges -> oracle and price source -> target list
-> profit math -> flash lender choice -> signer and nonce -> contract call ->
verification of the result.

### Ethereum mainnet (chain 1)

| Step | Where | State |
| --- | --- | --- |
| config and chain id | `src/chains.ts` chain 1 entry; `src/config.ts:712` | OK |
| RPC and fallback | `src/chains.ts:182` multi-host; `src/config.ts:327-328`; ws twins only for chain 1 (`src/config.ts:341`); `src/borrowers.ts:54` log fallback for chain 1 | OK; public-host `eth_getLogs` rate limits are a host limit, keyed RPC fixes it |
| watchers and log ranges | `src/triggers.ts:915-922` newHeads + oracle/rival logs; first scan `head - cfg.scanBlocks` (`src/keeper.ts:463`); borrow chunk 100 blocks (`src/borrowers.ts:59`) | OK |
| oracle and price source | chain entry oracle and pool (`src/chains.ts`), Chainlink/USD sources (`src/price-usd.ts`) | OK |
| target list | borrower index (`src/keeper.ts:465`) and watchlist (`src/keeper.ts:756`) | OK |
| profit math | same keeper sizing and profit-floor modules for every EVM chain | OK |
| flash lender choice | contract provider ids in `config/chains/ethereum.json` (17) via `liveLoanSources`/contract sources (`src/market.ts:491`) | OK |
| signer and nonce | `resolveSigner` / keeper signer, then pinned send fields; concurrent deploys are serialized by the workflow concurrency group | OK |
| contract call | `scripts/deploy.ts:286` deploy; keeper send through the execution path | OK |
| verification of the result | deploy gate, then preflight 40 rows (`scripts/preflight.ts`) | OK |

### Base (chain 8453)

| Step | Where | State |
| --- | --- | --- |
| config and chain id | `src/chains.ts` chain 8453 entry; `config/chains/base.json` | OK |
| RPC and fallback | `src/chains.ts:149` drpc then publicnode; no ws twin (chain 1 only, `src/config.ts:341`) | OK |
| watchers and log ranges | same trigger runner; borrow chunk 40,000 blocks (`src/borrowers.ts:59`); polling interval 250 ms (`src/chain.ts`) | OK |
| oracle and price source | Base chain entry oracle and pool | OK |
| target list | borrower index and watchlist; watchlist chain refusal guard (`src/keeper.ts:758`) | OK |
| profit math | same modules | OK |
| flash lender choice | `src/loan-source.ts:88` Aave pool constant is the Base pool, `contractSupport: false`; Balancer V2 is the contract-supported lender (`src/loan-source.ts:76`); provider ids in `config/chains/base.json` (10) | OPEN: the Aave fallback address is Base-only; only Balancer is contract-supported today, so there is no live effect. Money path, not edited |
| signer and nonce | same signer path | OK |
| contract call | no Base FlashLiquidator; `FLASH_LIQUIDATOR` unset gives the 38-row branch | OK, not live |
| verification of the result | preflight 38-row branch; Base is not live | OK |

### Arbitrum One (chain 42161)

| Step | Where | State |
| --- | --- | --- |
| config and chain id | `src/chains.ts` chain 42161 entry; `config/chains/arbitrum.json` | OK |
| RPC and fallback | `src/chains.ts:221` has one host, `https://arb1.arbitrum.io/rpc`, which returned HTTP 403 on 2026-12-23 01:24:29 PST (`docs/research/chain-integrations-2026-12-23.md:13`); no second host | OPEN: no fallback host |
| watchers and log ranges | same trigger runner; borrow chunk 40,000 blocks by the non-mainnet branch (`src/borrowers.ts:59`); `BORROW_LOG_FALLBACK_URLS` has no 42161 entry (`src/borrowers.ts:54`); no free log host served Arbitrum logs in the 2026-12-23 session (research doc line 412) | OPEN: log scan has no fallback host |
| oracle and price source | Arbitrum chain entry oracle and pool | OK |
| target list | borrower index and watchlist guarded by chain refusal | OK |
| profit math | same modules | OK |
| flash lender choice | provider ids 1, 2, 4, 12, 13 enabled in `config/chains/arbitrum.json` (5); `src/market.ts:491` also holds the Base-only Aave constant with `contractSupport: false` | OPEN (same Base-only Aave constant as Base) |
| signer and nonce | same signer path | OK |
| contract call | no Arbitrum FlashLiquidator (`src/chains.ts` zero placeholder); only the older RouteExecutor exists | OPEN: no keeper contract |
| verification of the result | preflight refuses without a contract | OK |

Needs Chenzo for Arbitrum: choose a working RPC host (for example
`arbitrum-rpc.publicnode.com` as suggested in the research doc), a keyed log
host or `ARB_ONE_RPC` / `ARB_ONE_WSS` names, and the Morpho / Uniswap V4
candidate addresses before any deploy.

### Solana

| Step | Where | State |
| --- | --- | --- |
| config and chain id | `src/chains.ts:241-271` SOLANA_CHAIN; genesis hash in `config/solana/chain.json` | OK |
| RPC and fallback | `SOL_RPC` is read by exact name; missing `SOL_RPC` refuses with `missing_rpc` before any quote (`src/solana.ts`, `scripts/solana-scan.ts`) | OK, read-only |
| watchers and log ranges | none: no watcher or log scan exists on Solana | not built, by design |
| oracle and price source | Jupiter Swap V2 quote (keyless, rate-limited by `JUPITER_MIN_INTERVAL_MS`) and SOL/USD from leg 1 | OK |
| target list | none: single SOL/USDC size scan | not built, by design |
| profit math | `scanSolanaQuote`: gap minus network fee minus slippage against the floor | OK |
| flash lender choice | none | not built, by design |
| signer and nonce | none: `--send` and `--live` are refused before env load and quote (`scripts/solana-scan.ts`) | OK, read-only |
| contract call | refused; nothing signed or sent | OK, read-only |
| verification of the result | prints verdict, read time and `nothing signed, nothing sent` | OK |

OPEN: a Solana send path does not exist by design; this audit adds none.

## New order check

`scripts/process-order-check.mjs` (`npm run check:process-order`, last step
of `verify`, listed in `tests/script-failure-gate.test.ts` `SAFE_SCRIPTS`)
fails when a dependency is scheduled before the step it needs:

1. `package.json` verify, lint and ready chains.
2. `.github/workflows/deploy.yml`: config check -> deploy gate -> dry-run
   deploy -> confirm deploy -> record.
3. `scripts/deploy.ts`: load config -> deploy gate -> deploy signer -> deploy
   transaction.
4. `scripts/preflight.ts`: the 40 readiness rows in dependency order, the
   three failure-row helpers, and the exact row names they print.
5. `src/index.ts` and `src/keeper.ts`: startup and init order.
6. SQL order: `db/schema.sql`, `db/shared_ledger_v1.sql`,
   `db/public-fee-ledger.sql`, `db/public-notify-push.sql`, and
   `scripts/phone-sql.mjs` `SQL_FILES`.
7. Chain config files for Ethereum mainnet, Base, Arbitrum One and Solana, and
   the chain entries in `src/chains.ts`.
8. Runtime import cycles under `src/` and `scripts/` (type-only imports
   ignored).

Supports `--root` for red proofs. Tests: `tests/process-order.test.ts` (5
tests: green run, verify order red, deploy workflow order red, preflight
artifact failure red, runtime import cycle red).

## Red and green proof

Run on 2026-12-23 in America/Los_Angeles against scratch copies (`--root`),
the working tree clean afterwards:

| Proof | Break | Result |
| --- | --- | --- |
| Red 1, 16:55:25 PST | Swapped `compile:contract` and `check:contracts` in a scratch `package.json` verify chain | exit 1: `FAILED: package.json: verify runs "npm run check:contracts" before "npm run compile:contract" that it depends on` |
| Red 2, 16:55:34 PST | Moved the deploy gate after the dry-run deploy step in a scratch `deploy.yml` | exit 1: `FAILED: .github/workflows/deploy.yml: "dry-run deploy (signs nothing)" (line 84) is scheduled before "five-agent deploy gate (verify, proof, rollback)" (line 97) that it depends on` |
| Red 3, 16:55:34 PST | Replaced the `artifactReadFailureRows` loop in a scratch `scripts/preflight.ts` with the old single `check('contract artifact', ...)` | exit 1: `FAILED: scripts/preflight.ts: failure branch must print every row through artifactReadFailureRows() instead of one short row` |
| Green, 16:55:35 PST | Restored tree | exit 0: `process order OK: package chains (verify, lint, ready), deploy workflow and script, 40 readiness rows, keeper startup, SQL files, 4 chains, 227 TypeScript modules, 0 import cycles` |

## What stays OPEN and needs Chenzo

1. What "the queue from 100/100 to 110" means; no 110 target exists in the
   repo.
2. Arbitrum: RPC fallback host and log host; candidate Morpho / V4 addresses;
   a keeper contract on Arbitrum.
3. Universal deploy: `MIN_PROFIT_BPS = 1n` in `scripts/universal-deploy.ts:30`
   against 10 bps in `scripts/deploy.ts:76`, and no deploy gate call on that
   path.
4. `scripts/universal-owner-setup.mjs:35` passes the owner key on the `cast`
   command line (keys are off limits for this audit).
5. Base-only Aave pool address in `src/loan-source.ts:88`; only Balancer is
   contract-supported, so no live effect today (money path, not edited).
6. Standalone `npm run deploy:contract` without `--confirm` expects an
   artifact from an earlier build (deploy script not edited).

## Checks run on the final tree

| Check | Result |
| --- | --- |
| `npm test` (inside `npm run verify`) | exit 0: 2,567 tests, 2,567 pass, 0 fail, 0 cancelled, 0 skipped, 0 todo, 149 s |
| `npm run verify` | exit 0: 2026-12-24 01:04:41Z to 2026-12-23 17:09:07 PST (17:04:41 to 17:09:07 PST), last step `check:process-order` printed the OK line above |
| `npm run check:stats` | exit 0: 5 rules, 0 failed; unit 2,567 == 2,567 declared, 229 == 229 files |
| `npm run check:docs` | exit 0: 112 documents agree |
| `npm run check:loops` | exit 0: 229 tests wired to src |
| `npm run integrity` | exit 0 |
| `npm run lint` | exit 0 (eslint, typecheck, config, strict, docs) |
| `node scripts/proof-register-check.mjs` | exit 0: 100 rows (8 DERIVED); `docs/TEST-RED-PROOFS.md` 272 rows and INDEX agree |
| `npm run check:index` | exit 0: 231 entries resolve, 89 audit/profit docs listed |
