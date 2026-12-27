# m377 consolidation and deduplication map

Read-only audit of `src/`, `scripts/`, `tests/`, `docs/`, `config/`, `data/` and
`spec/` on 2026-12-26 PST. No source file was edited, no test gate was weakened
and no transaction or deploy was touched. This map separates real money-path
duplication from harmless naming collisions and repeated documentation.

## Executive summary

| Priority | Finding | Real risk | First action |
| --- | --- | --- | --- |
| P0 | Live phone path is the old keeper, not the guardrailed continuous runner | The live path can bypass the m373/m374 runner guards; two runners claim to be the keeper | Make one execution core; make the live entry call the guarded cycle or pin the same guards in `src/keeper.ts` |
| P0 | Parallel money-policy and money-journey models disagree with the live code | Tests and plans can call a rule enforced when the live path uses another rule | Retire or generate `src/money-policies.ts` and `src/money-journey.ts` from the live modules |
| P0 | Active deployment and chain constants are copied across six places | Two files describe a different "active" contract and chain constants have the same names for different chains | One generated deployment/chain registry, one equality test |
| P1 | Two 1inch clients and two OpenRouter default models | Divergent pacing, redaction, fees and model status | Keep `src/oneinch.ts` and `src/model-fallback.ts`; remove or re-export the old copies |
| P1 | Two fork harnesses and three "executor" modules | Rehearsal and send paths drift; an operator can confuse dry-run Base executor with live chain-1 sender | Extract a shared fork helper; rename or document one executor owner |
| P1 | Five alert dedupe gates and two alert text builders | Duplicate messages, suppressed alerts, or an unredacted text path | One shared dedupe key and text sanitizer; keep transports separate |
| P1 | Four `formatScaled` copies and several PT formatters | Health and evidence text can drift at rounding boundaries | One shared JS-safe formatting module for scripts and one TS helper for `src/` |
| P2 | Repeated docs and status snapshots | `money-plan`, `READINESS`, `GO-NO-GO` and `money-journey` disagree on live floor and S6 status | Name one live status source, mark dated snapshots as historical, add equality checks |
| P2 | Many small helper copies in scripts | Maintenance cost, no current money loss | Merge only after the P0/P1 items |

## 1. Real money-path duplication

### 1.1 Two send runners — the live phone path bypasses the guarded runner

**Files and lines**

- `scripts/keeper-command.ts:364` starts `src/index.ts` for `keeper start` and
  `keeper live`; it holds `state/keeper.lock` (`scripts/keeper-command.ts:72`).
- `src/index.ts:16` imports `runKeeper`; `src/index.ts:433` calls it.
- `src/keeper.ts:20,2189,2405,2574` calls `act` and `sendAndCharge` directly.
- `src/continuous-runner.ts:19-29` imports the ten fire guardrails; `:329`
  `runContinuousCycle`; `:689` `runContinuousRunner`.
- `scripts/continuous-runner.ts:285` is the only caller of `runContinuousRunner`;
  it uses `state/runner/runner.lock` (`scripts/continuous-runner.ts:36-40`).
- `scripts/active-listening-check.mjs:63-75,127-140` requires the guardrail and
  lock tokens in `src/continuous-runner.ts` and `scripts/continuous-runner.ts`,
  not in `src/keeper.ts` or `src/index.ts`.
- `deploy/termux/keeper-supervisor.sh:52` watches `src/index.ts` and
  `dist/index.js`, so the supervised phone process is the old keeper.

**Why this is duplicate work**

There are two complete execution stacks:

1. Radar and queue: `src/opportunity-radar.ts` -> `src/opportunity-queue.ts`
   -> `src/executor-double-tap.ts` -> `src/continuous-runner.ts`
   (`scripts/continuous-runner.ts` is the CLI). The m374 fire guardrails live
   here.
2. Direct market: `src/market.ts` -> `src/keeper.ts` -> `src/execute.ts`
   (`src/index.ts` is the CLI). This is the phone live path.

They use different locks (`state/keeper.lock` vs `state/runner/runner.lock`),
different state files and different guardrail wiring. A change to one runner
does not protect the other. This is the most important consolidation item.

**Safe merge order**

1. Add a static gate that traces the live spawn path
   `scripts/keeper-command.ts -> src/index.ts -> src/keeper.ts` and requires the
   fire-guardrail imports and tests on that path. Prove it red by removing one
   import from a scratch copy.
2. Decide the one execution core. Preferred: make the live entry call
   `runContinuousRunner`/the guarded cycle, or have `src/keeper.ts` call the same
   `fire-guardrails.ts` evaluators at every send decision. Do not keep two copies
   of the rules.
3. Unify the lock and state names only after the chosen path is pinned by an
   integration test; migration of `state/runner/state.json` and
   `state/keeper-heartbeat.json` must be explicit.
4. Keep `src/continuous-runner.ts` unit tests and add a live-path parity test that
   fails if any of the ten guardrail functions is absent from the live path.

### 1.2 Parallel policy and journey models disagree with live code

**Files and lines**

- `src/money-policies.ts` is not imported by any `src/` module. Its only
  importer is `tests/money-policies.test.ts`.
  - `checkProfitFloor` at `:62` duplicates `src/profit-floor.ts` and
    `src/policy.ts` floor logic.
  - `checkCaps` at `:154` uses different cap names and no per-transaction
    override: `maxLoanPerAssetUsd`, `maxGasUsd`, `maxDailySpendUsd`. The live
    cap gate is `src/caps.ts:70 checkCaps` with `maxDebtToCoverUsd`,
    `maxDailyRepayUsd`, `maxDailyGasUsd` and the non-overridable daily caps.
  - `LENDER_ORDER` at `:175` and `FIXED_DOC_FEES_BPS` at `:180` hard-code
    lender order and fees (for example `uniswap-v3: 5`) while the live lender
    data is in `src/loan-source.ts`, `src/flash-fee.ts` and
    `data/flash-lender-charts.json`.
- `src/money-journey.ts` is also only imported by `tests/money-journey.test.ts`.
  Its S6 row at `:27` says `owner balance before and after NOT BUILT`, but
  `src/end-to-end.ts:31` has `readOwnerBalanceBeforeAndAfter` and `:43` has
  `proveOwnerProfit`, tested in `tests/end-to-end.test.ts:17-33`.
- `src/money-journey.ts:25-28` names `src/execute.ts` and
  `contracts/UniversalExecutor.sol`, while the guarded execution path is
  `src/continuous-runner.ts` and `src/executor-double-tap.ts`.

**Risk:** a green `money-policies` or `money-journey` test can describe a rule
that the live keeper does not use. The stale S6 row also understates the built
owner-proof code.

**Safe action**

- Keep `src/caps.ts` and `src/profit-floor.ts` as the only live rule modules.
- Convert `src/money-policies.ts` to a thin re-export/alias or delete it after
  moving any assertion worth keeping into `tests/caps.test.ts`,
  `tests/policy.test.ts` and `tests/profit-floor.test.ts`.
- Replace the hard-coded `LENDER_ORDER`/`FIXED_DOC_FEES_BPS` with values read
  from `src/flash-lender-charts.ts` and `src/loan-source.ts`, or mark it as
  historical and remove the test dependency.
- Make `MONEY_JOURNEY` generated or assert each stage's named file and test
  exist, and change S6's status/text from `NOT BUILT` to the real
  `PARTIAL`/present wording. Pin that with a test that fails on stale text.

### 1.3 Active deployment and protocol constants drift

**Files and lines**

- `data/executor-deployment.json:2-4` records Base v4
  `0xb157626af1AFC4438222895540Fad665D97C807d` as `chainId: 8453`, old hash.
- `data/mainnet-deployment.json:2-4` records chain 1
  `0xeD36Fb8eb38804bf3E9685aeEc9190E36BDeC0Fa`.
- `spec/keeper.spec.json:9` puts the mainnet active note in `addressesNote`;
  `:45-61` has the Base v4 deployment first in `deployments`; the same spec has
  duplicate address entries at `:4665` and `:4669`.
- `config/chains/ethereum.json`, `config/chains/base.json`,
  `config/chains/arbitrum.json` and `src/chains.ts:138,168,204` plus
  `src/chains.ts:110-220` copy the same pools, oracles and routers.
- `src/loan-source.ts:47-49` exports `BALANCER_V2_VAULT` and a Base-only
  `AAVE_V3_POOL` (`0xA238...`), while `src/aave-health-sweep.ts:33` and
  `src/aave-history-scan.ts:20` use the mainnet pool (`0x8787...`) under the
  same `AAVE_V3_POOL` name. `src/flash-fee.ts:27` defines `BALANCER_V2_VAULT`
  a second time.
- `src/liquidation-math.ts:35` and `src/reliquidation-focus.ts:33` define
  `CLOSE_FACTOR_HF_THRESHOLD = 0.95` separately.
- `src/triggers.ts:53`, `src/oracle-batch.ts:31` and
  `src/aave-health-sweep.ts:34` each define `MULTICALL3`.
- `HEALTH_ONE_RAW` is copied in `src/dive-board.mjs:63`,
  `src/crossing-eta.ts:12`, `src/aave-health-sweep.ts:36`,
  `src/price-shock.ts:15` and `scripts/borrower-buckets-lib.mjs:18`.
- `src/api-routes.ts:80-81` and `src/model-fallback.ts:63-65` both define
  `OPENROUTER_ENDPOINT` and `OPENROUTER_DEFAULT_MODEL`, but with different
  defaults (`google/gemini-2.0-flash-exp:free` vs `openrouter/free`).
- `src/aave-health-sweep.ts` and `src/aave-history-scan.ts` duplicate
  `AAVE_V3_DEPLOYMENT_BLOCK`, `SECOND_HOST_MAX_RANGE`, `arg`, `wholeArg`,
  `hostOrderForChunk` and `writeJsonAtomic`.

**Risk:** an operator or script can read the old Base deployment as active;
same-named constants on different chains invite a wrong-chain read; protocol
thresholds can drift between discovery and sizing.

**Safe action**

1. Create one active-deployment registry keyed by chain id with contract, code
   hash, block, read time, owner and operator. Derive the spec deployment list,
   checks and docs status from it.
2. Move shared chain/protocol constants into `src/chains.ts` or a small
   `src/protocol-constants.ts`; rename chain-specific pool constants
   (`BASE_AAVE_POOL`, `MAINNET_AAVE_POOL`) so the name cannot lie.
3. Point `api-routes.ts` at `model-fallback.ts` for OpenRouter endpoint/model,
   or document why the health probe uses a different model and pin both in
   `check:api-routes` and `check:model-fallback`.
4. Use `src/health-exact.ts` or a single shared `.mjs` helper for raw health
   scaling; add one rounding-boundary test for the shared helper.

### 1.4 Two 1inch clients

**Files and lines**

- `src/api-clients.ts:64` `oneInchQuote`, `:91` `oneInchSpotPrice`, `:126`
  `oneInchSwap`; tests only at `tests/api-clients.test.ts`.
- `src/oneinch.ts:183` `createOneInchClient` with its own pacing
  (`ONEINCH_MIN_INTERVAL_MS:47`), error codes (`:52-67`) and `ONEINCH_API`
  loader (`:135`); used by `scripts/oneinch.ts` and `tests/oneinch.test.ts`.
- `src/api-routes.ts:94` lists 1inch in the dead API ids; `cloud-brain/src/providers.ts:493`
  has a third `/api/price/oneinch` route using `ONEINCH_API`.

**Risk:** different redaction, pacing and error handling for the same provider;
a future route change can enable the wrong client.

**Safe action:** keep `src/oneinch.ts` as the single 1inch client; make the old
functions in `src/api-clients.ts` re-export or delete them with their tests
moved. Keep the Cloud Brain route as a thin HTTP wrapper that calls the same
parsing rules or document it as a separate read-only probe.

### 1.5 Two fork harnesses and three executor names

**Files and lines**

- `src/executor.ts:1-10,220` is a Base dry-run `planExecution`; its callers are
  `scripts/executor.ts:128` and `scripts/fork-mainnet.ts:522`.
- `src/execute.ts:28,51,100` is the live chain-1 send path (`fundingMode`,
  `sendAndCharge`, `act`), used by `src/keeper.ts:20`.
- `src/executor-double-tap.ts:1-20,56` is the guarded double-tap dry-run and
  submit path used by `src/continuous-runner.ts`.
- `scripts/fork-mainnet.ts:108,114,120` and `scripts/rehearse-first-send.ts:101,124,134`
  each define their own `foundryBinary`, `stopAnvil` and `startFork`.
  `src/first-send-rehearsal.ts:352` holds the mainnet rehearsal state machine,
  while `scripts/rehearse-first-send.ts:487-605` supplies its fork and
  simulation callbacks. `scripts/test-fork.mjs` runs both suites.

**Risk:** the two fork harnesses can drift in start timeout, block pinning or
failure reporting. The three "executor" modules are mistaken for one another by
operators and docs.

**Safe action:** extract a shared `scripts/lib/fork-harness` helper for
`foundryBinary`/`startFork`/`stopAnvil`; keep the Base `planExecution` module but
rename it or add an ownership header; put one diagram and one canonical entry
in the runbook. Add a `check:docs` or layout test that the three names map to
their distinct purposes.

### 1.6 Alert formatting and five dedupe gates

**Files and lines**

- `src/alerts.ts:79,184,222,335`: `ALERT_REPEAT_MS` 300000,
  `buildAlertText` (redacts via `sanitizeMeta`), `AlertEscalator`, `sendAlert`.
- `src/opportunity-radar.ts:52` has a separate `buildAlertText` with no
  redaction; `:370` `dedupeAlerts`; `scripts/opportunity-radar.ts:575` records
  alerts as `NOT_SENT_NO_DELIVERY_CHANNEL`.
- `src/money-alerts.ts:60,199` has a second 300000 ms gate (`MoneyAlertGate`).
- `src/webhook.ts:198,286,321-325` has a third dedupe key and window.
- `src/notices.ts:140` has a fourth `shouldSend` window.
- `src/alerts.ts:162` `sanitizeMeta` and `src/logger.ts:32 redactSecrets`
  are the only redaction path for `sendAlert`; the radar text builder is not
  routed through it.

**Risk:** two builders can produce different text for the same event; five
dedupe states can send duplicates or suppress a real escalation; a radar text
path can leak a URL or key if it is ever sent directly.

**Safe action:** keep the transport functions separate, but have one shared
`alertKey()` and one `sanitizeAlertText()` module used by all builders and
gates. Add tests that feed a key-bearing URL through every builder and assert
it is masked, and a table test for each dedupe window.

### 1.7 Formatting, heartbeat and redaction helpers

**Files and lines**

- `formatScaled`: `src/health-exact.ts:47`, `src/dive-board.mjs:79`,
  `src/watch-near-core.mjs:19`, `scripts/borrower-buckets-lib.mjs:29`.
- `formatLosAngelesPst`: `src/watch-near-core.mjs:175` and
  `scripts/borrower-buckets-lib.mjs:241`.
- `pacificTime`: `src/ladders.mjs:48`, `src/site-telemetry.ts:98`,
  `src/outcome-logs.ts:47`, `src/money-journey.ts:100`.
- `redactSecrets`: `src/logger.ts:32`, `src/phone-finish.ts:264`,
  `src/site-pages.ts:205` (private copy); `redactUrl` is copied in
  `src/alerts.ts:140` and `scripts/feed.ts:38`.
- `writeHeartbeat` is exported by `src/heartbeat.ts:35` (single JSON object at
  `state/keeper-heartbeat.json`, line 18) and by `src/self-maintain.ts:101`
  (JSONL at `state/heartbeats.jsonl`, line 27). These are **not** the same
  file; only the name collides.

**Risk:** high for redaction; medium for health rounding; low for heartbeat name
collision. Do not merge the two heartbeat schemas without a data migration.

**Safe action:** one redaction module imported by logger, alerts, phone-finish
and site-pages; one shared JS formatter for `.mjs` scripts with a test at
health 1.00 and 0.95 boundaries; leave heartbeat files separate and rename one
writer for clarity.

## 2. Configuration, permissions and registry drift

| Area | Files and lines | Finding |
| --- | --- | --- |
| Contract defaults | `src/config.ts` defaults, `src/chains.ts`, `config/chains/*.json`, `spec/keeper.spec.json` | Same pool/router/oracle appear in several files; `check:chains`, `check:spec` and `check:stat` cover parts, but no single generated source |
| Deploy records | `data/executor-deployment.json`, `data/mainnet-deployment.json`, `data/deploy-reads-2026-12-24.json`, `data/contract-connections-2026-12-23.json` | Two records with different "active" contracts; Base v4 is still first in `executor-deployment.json` |
| Provider registry | `src/api-routes.ts`, `src/model-fallback.ts`, `config/ai-resources.json`, `cloud-brain/src/providers.ts` | Model order and keys have gates; 1inch and OpenRouter endpoints are duplicated in code |
| Owner/operator | `src/min-profit-bps.ts:23`, `scripts/chains-config-check.ts:38` | `COLD_OWNER` copied in code and checker; owner rotation would require two edits |
| Permit boundaries | `src/caps.ts`, `src/policy.ts`, `policy.json` | Correctly central, except the dead `src/money-policies.ts` copy |
| Chain constants | `src/loan-source.ts:49`, `src/aave-health-sweep.ts:33`, `src/aave-history-scan.ts:20` | Same export name for Base vs mainnet pools |

**Safe action:** make `check:chains` fail when any `config/chains/*.json`
address differs from `src/chains.ts` or the spec; make `check:contract-address`
warn on any deployment record whose chain id is not the active chain; move
`COLD_OWNER` to one module.

## 3. Documentation and status duplication

| Document | Lines | Staleness / overlap |
| --- | --- | --- |
| `docs/plan/money-plan-2026-12-23.md` | `:18,31,85,217` say `minProfitBps` 10; `:36,213,238` say readiness `FAIL 35/40`; `:240` shortest path is the old `keeper` path | Predates m355 live read of 1 bps (`docs/READINESS.md:58`), m373 runner, m374 fire guardrails and m375 fee/dust rules. Still linked as normative in `docs/INDEX.md:16` |
| `docs/READINESS.md` | `:58` says live 1 bps; `:68-86` mixes 17 Dec and 21 Dec snapshots | One page contains multiple dates; it is the right live-status page but needs a dated "current" block and an archived history block |
| `docs/MAINNET-GO-NO-GO.md` | Whole document dated 10 December 2026; measurements are Base; `:9` still says readiness `FAIL 35/40` | Linked as normative in `docs/INDEX.md:196`; still says Base is the live test and uses old Base economics. Needs a dated historical banner or replacement by a current chain-1 decision |
| `docs/READINESS-BLOCKERS.md`, `docs/plan/money-plan-2026-12-23.md`, `docs/audit/open-queue-2026-12-23.md`, `docs/audit/open-queue-chenzo-lines-2026-12-23.md` | All list the same five signer blockers and 26 queue rows | Four copies of the blocker list; `money-plan-check` only checks the plan table, not agreement with the other three |
| `docs/audit/m203-readiness-gate-verify-2026-12-19.md`, `docs/audit/mainnet-readiness-2026-12-21.md`, `docs/READINESS.md` | Repeated readiness counts and policy digest | Historical audits are useful; do not delete them. Add a single machine-readable current status plus "superseded by" links |
| `src/money-journey.ts:27` vs `src/end-to-end.ts:31-43` | S6 says NOT BUILT while owner proof code and tests exist | Documentation-as-code duplicate; fix or generate |
| `README.md:148-152,347` | Old 17 December snapshot says `minProfitBps` 10 | It is labeled as a dated snapshot; keep it historical but add one line pointing to the current status page and 1 bps read |

**Safe action:** choose `docs/READINESS.md` as the single current status page
with a timestamp; make `docs/plan/money-plan`, `MAINNET-GO-NO-GO` and
`READINESS-BLOCKERS` either dated historical pages with a "superseded" banner or
generated summaries that import the same live status JSON. Do not bulk-delete
audit history.

## 4. Harmless or intentional overlap (do not merge blindly)

| Item | Why keep separate |
| --- | --- |
| `src/heartbeat.ts` vs `src/self-maintain.ts` `writeHeartbeat` | Different paths and formats (`state/keeper-heartbeat.json` object vs `state/heartbeats.jsonl` JSONL). Only rename one function |
| `src/opportunity-radar.ts` core vs `scripts/opportunity-radar.ts` CLI | Pure core vs I/O shell; keep split |
| `src/money-router.ts` vs `src/money-capabilities.ts` vs `src/money-alerts.ts` | Router computes status, capabilities build the manifest, alerts format/deliver; keep separation but route all text through the shared sanitizer |
| `src/policy.ts evaluate` vs `src/activation.ts evaluate` | Different inputs/meaning (trade policy vs activation view); keep names or rename for clarity |
| `src/executor.ts` Base dry-run vs `src/execute.ts` live send | Different chains and purposes; keep but rename/document to stop operator confusion |
| Dated audit/evidence files under `docs/audit/` | Historical records; archive, do not rewrite or delete |

## 5. Prioritized cleanup plan with gates

### Phase 0 — protect the live path (no behaviour loosening)

1. Add a test that fails if the `scripts/keeper-command.ts` live entry no
   longer imports the same fire-guardrail evaluators as
   `src/continuous-runner.ts`; prove red/green.
2. Decide the one execution core and wire it. Keep the ten guardrails and
   `tests/fire-guardrails.test.ts` unchanged until both runners pass parity.
3. Run `npm run check:active-listening`, `npm run check:agent-rules`,
   `npm run check:rule-tests`, `npm run typecheck`, `npm run check:criticality`.

### Phase 1 — remove parallel money models

1. Replace/retire `src/money-policies.ts`; move its useful assertions into
   `tests/caps.test.ts`, `tests/policy.test.ts`, `tests/profit-floor.test.ts`.
2. Fix `src/money-journey.ts` S6 and generate its status from real stage checks;
   add a test that rejects `NOT BUILT` when `src/end-to-end.ts` exports the
   stage function and its test passes.
3. Run `npm test -- tests/money-policies.test.ts tests/money-journey.test.ts
   tests/end-to-end.test.ts` indirectly through the full `npm test` rule, plus
   `npm run check:docs`, `check:criticality`, `check:stats`.

### Phase 2 — one registry and one helper layer

1. Consolidate active deployment, chain addresses, `COLD_OWNER`, protocol
   constants, Multicall3 and health raw scaling.
2. Consolidate 1inch and OpenRouter defaults.
3. Extract shared redaction and alert key/text helpers; add security tests for
   URL/token masking on every builder.
4. Run `npm run check:chains`, `check:spec`, `check:contract-address`,
   `check:security`, `check:secrets`, `check:stats`, `integrity`.

### Phase 3 — shared fork harness and naming cleanup

1. Extract `scripts/lib/fork-harness` used by `fork-mainnet.ts` and
   `rehearse-first-send.ts`; keep their scenario callbacks separate.
2. Rename or header-document the three executor modules and update the runbook.
3. Run `tests/fork-mainnet.test.ts`, `tests/first-send-rehearsal.test.ts`,
   `npm run check:docs`, `npm run check:layout`, `npm run check:commands`.

### Phase 4 — docs status and historical banners

1. Add one current-status JSON/Markdown source and make the dated plan and
   go/no-go pages point at it.
2. Add a small check that the current floor (`minProfitBps`), readiness and
   active contract agree across `READINESS.md`, `money-plan`, `GO-NO-GO` and
   `spec/keeper.spec.json`.
3. Run `npm run check:money-plan`, `check:docs`, `check:spec`, `check:index`,
   `check:vocabulary`, `npm run verify` if time allows.

## 6. Top candidates to fix first

1. **`src/index.ts`/`src/keeper.ts` vs `src/continuous-runner.ts`** — one live
   execution core; this is the only P0 that can send money without the newest
   guards.
2. **`src/money-policies.ts` / `src/money-journey.ts`** — remove the parallel
   rule model so green tests mean the live rules are green.
3. **`data/executor-deployment.json` / `data/mainnet-deployment.json` /
   `spec/keeper.spec.json` / `src/chains.ts`** — one active deployment registry.
4. **`src/api-clients.ts` vs `src/oneinch.ts` and the two OpenRouter defaults**
   — one client and one model default per provider.
5. **Alert builders and dedupe gates** — one sanitizer and one key, separate
   transports.

No source files were changed by this audit. Everything above is a proposal with
file-level evidence; the only artifact added is this map.
