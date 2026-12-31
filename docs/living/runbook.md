<!-- living-doc: doc=runbook edition=7060e71d7e77 commit=78bf7e67 date=2026-12-31 build_lock=d90a3c153b63 date_pt="2026-12-31 15:18:12 PST" -->
# Official build-locked runbook

Purpose: One official runbook for this build: vocabulary, policies, rate limits, APIs, MCP servers, webhooks, cited resources and file lineage in plain words.

Edition: commit 78bf7e67 | date 2026-12-31 | edition 7060e71d7e77

## What this runbook is

**What this means:** This page is the official runbook for this exact build. Read it top to bottom and you can see what the system knows, what rules it follows, which outside services it calls and who receives each alert.

Build lock code digest: `d90a3c153b63adfa0443a377288cf84e7a15565372b26ca4034462a3b89790eb`. The commit hash and the California build time are in the line-1 header of this file and in `docs/living/runbook.lock.json`. If code or config changes without regenerating this runbook, `npm run living:check` fails loudly on the build lock.

Every table below is generated from files in this repository. Nothing here is typed by hand. Each outside source is cited as `[R###]` and opens a row on `resources.md`; each file has one row on `lineage.md`.

## 1. Vocabulary

**What this means:** Here is every defined word in the project, what it means in plain words, and the file that defines it. Use this list when a term in another section is new to you.

Source: `docs/canon/vocabulary-2026-12-23.md` (519 terms).

| ID | Term | Category | Plain meaning | Source |
| --- | --- | --- | --- | --- |
| V001 | `ABI` | code-identifier | The 4-byte identifier of a function and the encoding schema of its arguments. A wrong selector calls a different function; a wrong ABI decodes correct data into wrong numbers. | docs/GLOSSARY.md "Function selector / ABI" |
| V002 | `ADDED` | status-value | Runbook import report label: the key name was new and written to the secret file. | src status/state/outcome literals; db/*.sql check constraints; src/ladders.mjs rungs |
| V003 | `ALARM_FAILED` | status-value | Keeper status value: the alarm send failed and was reported loudly. | src status/state/outcome literals; db/*.sql check constraints; src/ladders.mjs rungs |
| V004 | `ALIVE` | status-value | Process status value: the keeper heartbeat is present and within its age limit. | src status/state/outcome literals; db/*.sql check constraints; src/ladders.mjs rungs |
| V005 | `AMOUNT_CAP` | gate-code | amount above the cap. | docs/standards/DEFINITIONS.md §B line 24 |
| V006 | `Accrued interest` | code-identifier | Interest that has been earned by the protocol since the last index update, realised on any interaction. It changes the *size* of the debt at the moment of liquidation, so `debtToCover` must be computed from a fresh read, not from a cached one. | docs/GLOSSARY.md "Accrued interest" |
| V007 | `America/Los_Angeles` | pt-time | The IANA zone name for Pacific Time used by the time formatters. | src/ladders.mjs pacificTime; docs/standards/DEFINITIONS.md; read-time tables |
| V008 | `ApiError` | error-kind | Error class for a failed API route read or refusal with its HTTP status. | src/api-clients.ts:24 |
| V009 | `BLOCKED` | status-value | Status value: a gate or dependency refused progress and the item waits. | src status/state/outcome literals; db/*.sql check constraints; src/ladders.mjs rungs |
| V010 | `BUILT` | status-value | Status value: the artifact was built. | src status/state/outcome literals; db/*.sql check constraints; src/ladders.mjs rungs |
| V011 | `BootEnvError` | error-kind | Error class thrown at boot when a required environment name is missing or empty; carries the names only. | src/env-canon.ts:108 |
| V012 | `Borrow` | event-name | Aave Pool log/event name: a borrower drew debt from a reserve. | src/webhook.ts KEEPER_EVENT_KINDS; deploy/relay/keeper-webhook.js EVENT_KINDS; src/push-lane.ts POOL_EVENTS; scripts/repair.ts MONEY_EVENTS |
| V013 | `CHAIN_ID` | gate-code | wrong chain. | docs/standards/DEFINITIONS.md §B line 24 |
| V014 | `CHECKSUM` | gate-code | address fails checksum or is not in the record. | docs/standards/DEFINITIONS.md §B line 24 |
| V015 | `California time` | pt-time | Plain-words name for Pacific Time used in reports and definitions. | src/ladders.mjs pacificTime; docs/standards/DEFINITIONS.md; read-time tables |
| V016 | `DEST` | gate-code | destination is not the named contract or wallet. | docs/standards/DEFINITIONS.md §B line 24 |
| V017 | `DRY_RUN` | code-identifier | Practice mode, default true: reads and logs but sends no transaction. | data/codebase-inventory-2026-12-21.json vocabulary[17] |
| V018 | `ERROR` | status-value | Status value: a read or step ended in an error; never treated as zero. | src status/state/outcome literals; db/*.sql check constraints; src/ladders.mjs rungs |
| V019 | `FAIL` | report-label | Report label: the check failed or the readiness hand refused. | src/readiness.ts; src/phone-command.ts READINESS line; docs/RUNBOOK.md |
| V020 | `FAILED` | report-label | Report label and status: the read, step or report did not succeed; never zero or none. | src/readiness.ts; src/phone-command.ts READINESS line; docs/RUNBOOK.md |
| V021 | `FAILED_ADAPTER` | status-value | Venue status value: the adapter read failed and the venue is not usable for this route. | src status/state/outcome literals; db/*.sql check constraints; src/ladders.mjs rungs |
| V022 | `FALLING` | status-value | Health watch status value: the account health fell over the measured window. | src status/state/outcome literals; db/*.sql check constraints; src/ladders.mjs rungs |
| V023 | `Fail open` | code-identifier | Continuing without the failed control. Never acceptable for authorisation, balance checks or reconciliation. | docs/GLOSSARY.md "Fail open" |
| V024 | `FlashLiquidator` | code-identifier | The on-chain contract that performs one liquidation: borrows from Balancer V2, repays Aave, swaps collateral, pays profit to the owner. | data/codebase-inventory-2026-12-21.json vocabulary[1] |
| V025 | `GAS` | gate-code | gas above the ceiling, or the balance cannot pay it. | docs/standards/DEFINITIONS.md §B line 24 |
| V026 | `GDPR` | code-identifier | Collecting only the personal data a function needs, for a stated purpose, with a retention limit. Relevant the moment wallet addresses are joined to identities: an address is pseudonymous, a name attached to it is personal data, and the lawful basis must exist before the join, not after. | docs/GLOSSARY.md "Data minimisation / GDPR / CCPA" |
| V027 | `HF` | code-identifier | The ratio that decides whether a liquidation is permitted, in 18 decimals; below `1e18` any caller may liquidate | docs/VOCABULARY.md §1 row 4 anchor `src/market.ts`; docs/GLOSSARY.md "Health factor (HF)"; data/codebase-inventory-2026-12-21.json vocabulary[8] |
| V028 | `IGNORED` | status-value | Status value: the input was recognised and deliberately not used. | src status/state/outcome literals; db/*.sql check constraints; src/ladders.mjs rungs |
| V029 | `INTEGRATED` | status-value | Capability status value: the feature is wired into the keeper path. | src status/state/outcome literals; db/*.sql check constraints; src/ladders.mjs rungs |
| V030 | `Isolation mode` | code-identifier | Risk modes restricting which assets a borrower may use as collateral or borrow. They change what is liquidatable even when HF looks normal, which is why the protocol's own `getUserAccountData` must be the source of truth rather than a locally reconstructed model. | docs/GLOSSARY.md "Isolation mode / siloed borrowing" |
| V031 | `KEYLESS` | status-value | Provider status value: the API works without a key. | src status/state/outcome literals; db/*.sql check constraints; src/ladders.mjs rungs |
| V032 | `LIMIT` | status-value | Status value: a cap or rate limit stopped the action. | src status/state/outcome literals; db/*.sql check constraints; src/ladders.mjs rungs |
| V033 | `LIVE` | status-value | Status value: the entry is deployed and active; also the sending mode with DRY_RUN=false. | src status/state/outcome literals; db/*.sql check constraints; src/ladders.mjs rungs |
| V034 | `LOCKED` | status-value | Status value: the lock file is held by a live process. | src status/state/outcome literals; db/*.sql check constraints; src/ladders.mjs rungs |
| V035 | `LOCK_LOST` | status-value | Status value: the keeper no longer holds its lock file. | src status/state/outcome literals; db/*.sql check constraints; src/ladders.mjs rungs |
| V036 | `LTV` | code-identifier | The maximum fraction of an asset's value that may be borrowed against it at origination, in basis points. LTV governs *new* borrowing. It is not the number that decides liquidation. | docs/GLOSSARY.md "LTV (loan-to-value)" |
| V037 | `LiquidationCall` | event-name | Aave Pool log/event name emitted for each liquidation. | src/webhook.ts KEEPER_EVENT_KINDS; deploy/relay/keeper-webhook.js EVENT_KINDS; src/push-lane.ts POOL_EVENTS; scripts/repair.ts MONEY_EVENTS |
| V038 | `MIN_SIGNER_ETH` | code-identifier | 0.005 ETH floor the bid will not spend below; finish target is also 0.005 ETH. | data/codebase-inventory-2026-12-21.json vocabulary[38] |
| V039 | `MISSING_VALUE` | gate-code | a value the check needs is not set. | docs/standards/DEFINITIONS.md §B line 24 |
| V040 | `MTTR` | code-identifier | Mean time to detect and to recover. Detection is the term that actually protects capital; a fast recovery from an undetected failure is worthless. | docs/GLOSSARY.md "MTTD / MTTR" |
| V041 | `NONCE` | gate-code | not the next nonce the chain expects. | docs/standards/DEFINITIONS.md §B line 24 |
| V042 | `NONE_ONCHAIN` | status-value | Read status value: the chain holds no such record or value. | src status/state/outcome literals; db/*.sql check constraints; src/ladders.mjs rungs |
| V043 | `NOT BUILT` | status-value | Capability status value: the feature has no implementation yet. | src status/state/outcome literals; db/*.sql check constraints; src/ladders.mjs rungs |
| V044 | `NOT_A_LENDER` | status-value | Venue status value: the protocol is not a flash lender. | src status/state/outcome literals; db/*.sql check constraints; src/ladders.mjs rungs |
| V045 | `NOT_READ` | status-value | Read status value: the value was not read; it is unknown, never zero. | src status/state/outcome literals; db/*.sql check constraints; src/ladders.mjs rungs |
| V046 | `NO_CAP` | gate-code | no cap recorded, so no amount is safe. | docs/standards/DEFINITIONS.md §B line 24 |
| V047 | `NO_VOTE` | gate-code | the vote did not pass. | docs/standards/DEFINITIONS.md §B line 24 |
| V048 | `OFF` | status-value | Status value: the feature or flag is disabled. | src status/state/outcome literals; db/*.sql check constraints; src/ladders.mjs rungs |
| V049 | `OK` | report-label | Report label and status: the check or read succeeded. | src/readiness.ts; src/phone-command.ts READINESS line; docs/RUNBOOK.md |
| V050 | `OneInchError` | error-kind | Error class for a failed or refused 1inch read. | src/oneinch.ts:59 |
| V051 | `PARTIAL` | status-value | Status value: only part of the feature or coverage exists. | src status/state/outcome literals; db/*.sql check constraints; src/ladders.mjs rungs |
| V052 | `PASS` | report-label | Report label: the check or readiness hand passed. | src/readiness.ts; src/phone-command.ts READINESS line; docs/RUNBOOK.md |
| V053 | `PDT` | pt-time | Pacific Daylight Time, the Pacific Time abbreviation used by read times during daylight saving. | src/ladders.mjs pacificTime; docs/standards/DEFINITIONS.md; read-time tables |
| V054 | `PST` | pt-time | Pacific Standard Time, the Pacific Time abbreviation used by read times outside daylight saving. | src/ladders.mjs pacificTime; docs/standards/DEFINITIONS.md; read-time tables |
| V055 | `PT` | pt-time | Pacific Time wording used beside a read time in this repository. | src/ladders.mjs pacificTime; docs/standards/DEFINITIONS.md; read-time tables |
| V056 | `Pacific` | pt-time | Short name for Pacific Time used in the read-time tables. | src/ladders.mjs pacificTime; docs/standards/DEFINITIONS.md; read-time tables |
| V057 | `Postmortem` | code-identifier | A written account of what failed, the timeline, the root cause and the control that would have caught it. Its output is a changed system, not a changed person. | docs/GLOSSARY.md "Postmortem (blameless)" |
| V058 | `READINESS` | code-identifier | Exact text READINESS: PASS 40/40 (policy <12 hex>) with nothing after it; the start gate is strict. | data/codebase-inventory-2026-12-21.json vocabulary[23]; src/readiness.ts; src/phone-command.ts READINESS line; docs/RUNBOOK.md |
| V059 | `READINESS:` | report-label | Exact report label with its colon printed by preflight before the PASS or FAIL verdict and check counts. | src/readiness.ts; src/phone-command.ts READINESS line; docs/RUNBOOK.md |
| V060 | `READY` | status-value | Status value: the component or venue is available for the named use. | src status/state/outcome literals; db/*.sql check constraints; src/ladders.mjs rungs |
| V061 | `READ_FAILED` | gate-code | the read failed, so the check did not run. | docs/standards/DEFINITIONS.md §B line 24 |
| V062 | `READ_ON_CHAIN` | status-value | Read status value: the value was read from the chain at the recorded block. | src status/state/outcome literals; db/*.sql check constraints; src/ladders.mjs rungs |
| V063 | `REFUSED` | status-value | Status value: a guard refused the action before it was signed or sent. | src status/state/outcome literals; db/*.sql check constraints; src/ladders.mjs rungs |
| V064 | `Repay` | event-name | Aave Pool log/event name: a borrower repaid debt. | src/webhook.ts KEEPER_EVENT_KINDS; deploy/relay/keeper-webhook.js EVENT_KINDS; src/push-lane.ts POOL_EVENTS; scripts/repair.ts MONEY_EVENTS |
| V065 | `RouteExecutor` | code-identifier | The multi-provider, multi-leg executor contract in the same Solidity file. It borrows from 11 lender families and swaps through up to four V3/V4 legs. Live on Arbitrum at the recorded address not wired into the keeper config. | data/codebase-inventory-2026-12-21.json vocabulary[2] |
| V066 | `RpcBudgetError` | error-kind | Error class thrown when a host request budget is exhausted. | src/chain.ts:330 |
| V067 | `RpcPoolError` | error-kind | Error class for an RPC pool read or endpoint fitness failure. | src/rpc-pool.ts:204 |
| V068 | `RpcRevertError` | error-kind | Error class for a read that reverted with revert data. | src/rpc-pool.ts:196 |
| V069 | `SCORED` | status-value | Liquidation score status value: every component was read and a score was produced. | src status/state/outcome literals; db/*.sql check constraints; src/ladders.mjs rungs |
| V070 | `SIM_REVERT` | gate-code | the simulation reverted. | docs/standards/DEFINITIONS.md §B line 24 |
| V071 | `SKIP` | report-label | Report label: the check did not run and is excluded from the passing count. | src/readiness.ts; src/phone-command.ts READINESS line; docs/RUNBOOK.md |
| V072 | `SKIPPED` | status-value | Status value: the check did not run and is excluded from the passing count. | src status/state/outcome literals; db/*.sql check constraints; src/ladders.mjs rungs |
| V073 | `SLO` | code-identifier | Indicator (measured quality), objective (target), agreement (external promise), and the permitted shortfall. Example SLI: fraction of borrower reads that succeed. SLO: 99.9% per pass. Error budget: the 0.1% that may fail before the system stops treating itself as healthy. | docs/GLOSSARY.md "SLI / SLO / SLA / error budget" |
| V074 | `STALE_QUOTE` | gate-code | quote older than its limit. | docs/standards/DEFINITIONS.md §B line 24 |
| V075 | `STOP` | code-identifier | The operator's global stop, independent of the subsystem that failed | docs/VOCABULARY.md §3 row 45 anchor `STOP` file; docs/GLOSSARY.md "Kill switch"; data/codebase-inventory-2026-12-21.json vocabulary[35] |
| V076 | `STORAGE_FAILED` | status-value | Status value: a storage read or write failed and was reported. | src status/state/outcome literals; db/*.sql check constraints; src/ladders.mjs rungs |
| V077 | `SUCCESS` | status-value | Status value: the transaction receipt reports success. | src status/state/outcome literals; db/*.sql check constraints; src/ladders.mjs rungs |
| V078 | `SolanaError` | error-kind | Error class for a failed Solana read. | src/solana.ts:47 |
| V079 | `Stale price` | code-identifier | A feed that has not updated within its heartbeat, or whose value diverges from the market. Aave can gate liquidations on a price-oracle sentinel; a stale feed can make a position look liquidatable while the call still reverts. A repeated revert with unchanged inputs is an oracle condition, not a bug in the caller. | docs/GLOSSARY.md "Stale price / oracle deviation" |
| V080 | `StatusError` | error-kind | Error class for a status or HTTP response that is not the expected value. | scripts/status.mjs:39 |
| V081 | `Supply` | event-name | Aave Pool log/event name: a supplier deposited a reserve asset. | src/webhook.ts KEEPER_EVENT_KINDS; deploy/relay/keeper-webhook.js EVENT_KINDS; src/push-lane.ts POOL_EVENTS; scripts/repair.ts MONEY_EVENTS |
| V082 | `UNCHANGED` | status-value | Runbook import report label: the existing key value already matched. | src status/state/outcome literals; db/*.sql check constraints; src/ladders.mjs rungs |
| V083 | `UNKNOWN` | report-label | Report label and status: the state was not read or cannot be decided; never a pass. | src/readiness.ts; src/phone-command.ts READINESS line; docs/RUNBOOK.md |
| V084 | `UNSCORED` | status-value | Liquidation score status value: at least one component read is missing, so no score was given. | src status/state/outcome literals; db/*.sql check constraints; src/ladders.mjs rungs |
| V508 | `UNSUPPORTED` | status-value | Lender scan capacity status value: the chain has no supported balance read for that token, so capacity was not read and is never zero. | scripts/lender-pair-scan.ts; src/lender-rules.ts |
| V509 | `SENT` | status-value | Alert delivery status value: the alert was delivered through the configured alert channel. | src/system-one.ts; docs/CHANGELOG.md |
| V510 | `NOT_SENT_NO_DELIVERY_CHANNEL` | status-value | Alert delivery status value: no alert channel is configured, so the alert was built and recorded but not sent. | src/system-one.ts; docs/CHANGELOG.md |
| V085 | `UNVERIFIED` | status-value | Status value: the result exists but a second check has not confirmed it. | src status/state/outcome literals; db/*.sql check constraints; src/ladders.mjs rungs |
| V086 | `UPDATED` | status-value | Runbook import report label: the existing key value was replaced. | src status/state/outcome literals; db/*.sql check constraints; src/ladders.mjs rungs |
| V087 | `UTC` | pt-time | Coordinated Universal Time, recorded beside the Pacific read time for chain times and gates. | src/ladders.mjs pacificTime; docs/standards/DEFINITIONS.md; read-time tables |
| V088 | `VERIFIED` | status-value | Status value: a second, independent check confirmed the result. | src status/state/outcome literals; db/*.sql check constraints; src/ladders.mjs rungs |
| V089 | `WARN` | report-label | Report label: the check passed with a warning that needs attention. | src/readiness.ts; src/phone-command.ts READINESS line; docs/RUNBOOK.md |
| V090 | `WIN` | status-value | Outcome ladder value: a recorded success that ends with a lesson. | src status/state/outcome literals; db/*.sql check constraints; src/ladders.mjs rungs |
| V091 | `Withdraw` | event-name | Aave Pool log/event name: a supplier withdrew a reserve asset. | src/webhook.ts KEEPER_EVENT_KINDS; deploy/relay/keeper-webhook.js EVENT_KINDS; src/push-lane.ts POOL_EVENTS; scripts/repair.ts MONEY_EVENTS |
| V092 | `Worker cron` | code-identifier | Cloud Brain schedules */15 and 7 * * * *; relay /keeper has no timer and is request-driven. | data/codebase-inventory-2026-12-21.json vocabulary[36] |
| V093 | `accepted` | status-value | Agent board status: a tier agent took the item and started work. | src status/state/outcome literals; db/*.sql check constraints; src/ladders.mjs rungs |
| V094 | `acknowledged` | status-value | Findings status: a person saw the open finding. | src status/state/outcome literals; db/*.sql check constraints; src/ladders.mjs rungs |
| V095 | `acquired` | status-value | Status value: the asset or quote was obtained. | src status/state/outcome literals; db/*.sql check constraints; src/ladders.mjs rungs |
| V096 | `action_ref` | column-name | SQL column name used in the committed schema: public.shared_rule_citations text not null at db/shared_ledger_v1.sql:55. | db/shared_ledger_v1.sql:55 |
| V097 | `allowance` | shared-vocabulary | ERC-20 permission for the pool to transfer the liquidator's tokens. Without sufficient allowance the call reverts on transfer. An infinite approval removes a future transaction but permanently grants the spender access to that token balance; a per-liquidation approval costs one extra transaction and one extra failure point. Both are defensible; unconsidered is not. | docs/GLOSSARY.md "Allowance / approve" |
| V098 | `allowedPath` | code-identifier | Owner-set list of packed Uniswap V3 swap paths the contract may call. Key is keccak256 of path bytes. | data/codebase-inventory-2026-12-21.json vocabulary[19] |
| V099 | `allowlist` | shared-vocabulary | Owner-set list of packed Uniswap V3 swap paths the contract may call. Key is keccak256 of path bytes. | data/codebase-inventory-2026-12-21.json vocabulary[19] |
| V100 | `applied` | status-value | Tuning or decision status: the approved change was written and is in force. | src status/state/outcome literals; db/*.sql check constraints; src/ladders.mjs rungs |
| V101 | `applied_at` | column-name | SQL column name used in the committed schema: keeper.adjustments timestamptz at db/schema.sql:109. | db/schema.sql:109 |
| V102 | `applied_by` | column-name | SQL column name used in the committed schema: keeper.adjustments text at db/schema.sql:109. | db/schema.sql:109 |
| V103 | `approved` | status-value | Decision status: a reviewer accepted the item with a written reason. | src status/state/outcome literals; db/*.sql check constraints; src/ladders.mjs rungs |
| V104 | `armed` | event-name | Money event value: the keeper armed a prepared send. | src/webhook.ts KEEPER_EVENT_KINDS; deploy/relay/keeper-webhook.js EVENT_KINDS; src/push-lane.ts POOL_EVENTS; scripts/repair.ts MONEY_EVENTS |
| V105 | `at` | column-name | SQL column name used in the committed schema: public.terminal_heartbeats timestamptz not null default now() at db/terminal_pickup_v1.sql:37. | db/terminal_pickup_v1.sql:37 |
| V106 | `atomic` | shared-vocabulary | All state changes commit or none do; the property a flash loan depends on | docs/VOCABULARY.md §2 row 41 anchor `contracts/`; docs/GLOSSARY.md "Atomicity" |
| V107 | `attempt` | shared-vocabulary | One transaction the keeper signs; an attempt that never got a hash is not a send | docs/VOCABULARY.md §2 row 29 anchor `src/execute.ts`; data/codebase-inventory-2026-12-21.json vocabulary[29] |
| V108 | `audit chain` | shared-vocabulary | Hash-chained record of decisions and outcomes; verified by npm run audit:verify. | data/codebase-inventory-2026-12-21.json vocabulary[27] |
| V109 | `auditTrail` | code-identifier | An append-only, hash-chained record of actions, inputs, signer and outcome | docs/VOCABULARY.md §3 row 57 anchor `logs/audit.jsonl`; docs/GLOSSARY.md "Immutable audit trail" |
| V110 | `backoff` | shared-vocabulary | Retry after growing, randomised delays, with a budget; exhaustion is a failure | docs/VOCABULARY.md §3 row 51 anchor `src/rpc-pool.ts`; docs/GLOSSARY.md "Retry with backoff and jitter" |
| V111 | `backpressure` | shared-vocabulary | Slowing intake when downstream capacity is exceeded, instead of queueing until collapse. For a keeper: fewer borrowers per pass, not a growing backlog of stale reads. | docs/GLOSSARY.md "Backpressure" |
| V112 | `balance_problem` | event-name | Webhook event: the operator balance is below the send floor. | src/webhook.ts KEEPER_EVENT_KINDS; deploy/relay/keeper-webhook.js EVENT_KINDS; src/push-lane.ts POOL_EVENTS; scripts/repair.ts MONEY_EVENTS |
| V113 | `baseCurrencyUnit` | code-identifier | The fixed-point scale of the pool's accounting currency (`1e8` on the USD pools used here) | docs/VOCABULARY.md §1 row 14 anchor `src/market.ts`; docs/GLOSSARY.md "Base currency unit" |
| V114 | `baseFee` | code-identifier | The L2 fee every transaction pays to the protocol; not a bid, identical for every competitor | docs/VOCABULARY.md §2 row 36 anchor `docs/POLICY.md`; docs/GLOSSARY.md "Gas price / base fee / priority fee" |
| V115 | `blastRadius` | code-identifier | The assets and systems one failure can reach, bounded by one key, one cap, one purpose | docs/VOCABULARY.md §3 row 53 anchor `docs/SECURITY.md`; docs/GLOSSARY.md "Blast radius" |
| V116 | `block` | column-name | SQL column name used in the committed schema: keeper.executions bigint not null check (block >= 0) at db/schema.sql:31. | db/schema.sql:31 |
| V117 | `blockTag` | code-identifier | Which block a read is evaluated at: `latest`, `safe`, `finalized` or a number | docs/VOCABULARY.md §2 row 38 anchor `src/market.ts`; docs/GLOSSARY.md "Block tag" |
| V118 | `blocked` | status-value | Status value: a dependency or gate stops the item. | src status/state/outcome literals; db/*.sql check constraints; src/ladders.mjs rungs |
| V119 | `borrower` | column-name | SQL column name used in the committed schema: keeper.executions text not null check (borrower ~ '^0x[0-9a-f]{40}$') at db/schema.sql:31. | db/schema.sql:31 |
| V120 | `breakEvenBonusBps` | code-identifier | The bonus that exactly covers gas, slippage and failed attempts | docs/VOCABULARY.md §1 row 24 anchor `docs/POLICY.md`; docs/GLOSSARY.md "Break-even" |
| V121 | `breaker` | shared-vocabulary | An automatic stop triggered by a measured condition, turning unbounded loss into bounded loss | docs/VOCABULARY.md §3 row 44 anchor `src/policy.ts`; docs/GLOSSARY.md "Circuit breaker" |
| V122 | `canary` | shared-vocabulary | Running a change on a small, bounded slice before full deployment. For money systems the slice is capital, not traffic. | docs/GLOSSARY.md "Canary" |
| V123 | `captured_at` | column-name | SQL column name used in the committed schema: keeper.policy_snapshots timestamptz not null default now() at db/schema.sql:76. | db/schema.sql:76 |
| V124 | `cause` | column-name | SQL column name used in the committed schema: public.shared_lessons text not null check (length(trim(cause)) > 0) at db/shared_ledger_v1.sql:25; public.shared_rules text not null at db/shared_ledger_v1.sql:37. | db/shared_ledger_v1.sql:25, db/shared_ledger_v1.sql:37 |
| V125 | `chain` | column-name | SQL column name used in the committed schema: public.money_ledger text not null at db/outcome_logs_v1.sql:18; public.fee_ledger text not null at db/public-fee-ledger.sql:25. | db/outcome_logs_v1.sql:18, db/public-fee-ledger.sql:25 |
| V126 | `check:active-listening` | gate-code | Gate command check:active-listening: node scripts/active-listening-check.mjs. | package.json scripts.check:active-listening |
| V127 | `check:agent-boards` | gate-code | Gate command check:agent-boards: node scripts/check-agent-boards.mjs. | package.json scripts.check:agent-boards |
| V128 | `check:agent-rules` | gate-code | Gate command check:agent-rules: node scripts/check-agent-rules.mjs. | package.json scripts.check:agent-rules |
| V129 | `check:api-routes` | gate-code | Gate command check:api-routes: tsx scripts/api-routes-check.ts. | package.json scripts.check:api-routes |
| V130 | `check:canon` | gate-code | Gate command check:canon: node scripts/canon-check.mjs. | package.json scripts.check:canon |
| V131 | `check:caps` | gate-code | Gate command check:caps: tsx scripts/caps-check.ts. | package.json scripts.check:caps |
| V132 | `check:chains` | gate-code | Gate command check:chains: tsx scripts/chains-config-check.ts. | package.json scripts.check:chains |
| V133 | `check:cited` | gate-code | Gate command check:cited: node scripts/cited-check.mjs. | package.json scripts.check:cited |
| V134 | `check:commands` | gate-code | Gate command check:commands: node scripts/command-line-check.mjs. | package.json scripts.check:commands |
| V135 | `check:config` | gate-code | Gate command check:config: node scripts/config-keys-check.mjs. | package.json scripts.check:config |
| V136 | `check:constants` | gate-code | Gate command check:constants: node scripts/doc-constants-check.mjs. | package.json scripts.check:constants |
| V137 | `check:contract-address` | gate-code | Gate command check:contract-address: node scripts/contract-address-check.mjs. | package.json scripts.check:contract-address |
| V138 | `check:contracts` | gate-code | Gate command check:contracts: node scripts/contracts-check.mjs. | package.json scripts.check:contracts |
| V139 | `check:controls` | gate-code | Gate command check:controls: node scripts/controls-check.mjs. | package.json scripts.check:controls |
| V140 | `check:criticality` | gate-code | Gate command check:criticality: node scripts/criticality-check.mjs. | package.json scripts.check:criticality |
| V141 | `check:doc-scripts` | gate-code | Gate command check:doc-scripts: node scripts/doc-scripts-check.mjs. | package.json scripts.check:doc-scripts |
| V142 | `check:docs` | gate-code | Gate command check:docs: node scripts/docs-check.mjs. | package.json scripts.check:docs |
| V143 | `check:env-canon` | gate-code | Gate command check:env-canon: tsx scripts/env-canon-check.ts. | package.json scripts.check:env-canon |
| V144 | `check:error-ladders` | gate-code | Gate command check:error-ladders: node scripts/check-error-ladders.mjs. | package.json scripts.check:error-ladders |
| V145 | `check:fleet` | gate-code | Gate command check:fleet: node scripts/fleet-check.mjs. | package.json scripts.check:fleet |
| V146 | `check:index` | gate-code | Gate command check:index: node scripts/index-check.mjs. | package.json scripts.check:index |
| V147 | `check:known-errors` | gate-code | Gate command check:known-errors: tsx scripts/known-errors-check.ts. | package.json scripts.check:known-errors |
| V148 | `check:layout` | gate-code | Gate command check:layout: node scripts/layout-check.mjs. | package.json scripts.check:layout |
| V149 | `check:liquidation` | gate-code | Gate command check:liquidation: node scripts/liquidation-check.mjs. | package.json scripts.check:liquidation |
| V150 | `check:loops` | gate-code | Gate command check:loops: tsx scripts/loops-check.ts. | package.json scripts.check:loops |
| V151 | `check:model-fallback` | gate-code | Gate command check:model-fallback: tsx scripts/model-fallback-check.ts. | package.json scripts.check:model-fallback |
| V152 | `check:money-plan` | gate-code | Gate command check:money-plan: node scripts/money-plan-check.mjs. | package.json scripts.check:money-plan |
| V153 | `check:posture` | gate-code | Gate command check:posture: node scripts/posture.mjs. | package.json scripts.check:posture |
| V154 | `check:process-order` | gate-code | Gate command check:process-order: node scripts/process-order-check.mjs. | package.json scripts.check:process-order |
| V155 | `check:profit-track` | gate-code | Gate command check:profit-track: tsx scripts/profit-track-check.ts. | package.json scripts.check:profit-track |
| V156 | `check:proof-register` | gate-code | Gate command check:proof-register: node scripts/proof-register-check.mjs. | package.json scripts.check:proof-register |
| V157 | `check:queue-floor` | gate-code | Gate command check:queue-floor: node scripts/queue-floor-check.mjs. | package.json scripts.check:queue-floor |
| V158 | `check:rule-tests` | gate-code | Gate command check:rule-tests: node scripts/check-rule-tests.mjs. | package.json scripts.check:rule-tests |
| V159 | `check:runbook-lock` | gate-code | Gate command check:runbook-lock: node scripts/runbook-lock-check.mjs. | package.json scripts.check:runbook-lock |
| V160 | `check:runbook-sources` | gate-code | Gate command check:runbook-sources: node scripts/check-runbook-sources.mjs. | package.json scripts.check:runbook-sources |
| V161 | `check:secrets` | gate-code | Gate command check:secrets: tsx scripts/secrets-check.ts. | package.json scripts.check:secrets |
| V162 | `check:security` | gate-code | Gate command check:security: node scripts/security-check.mjs. | package.json scripts.check:security |
| V163 | `check:spec` | gate-code | Gate command check:spec: tsx scripts/spec-check.ts. | package.json scripts.check:spec |
| V164 | `check:stats` | gate-code | Gate command check:stats: node scripts/check-stats.mjs. | package.json scripts.check:stats |
| V165 | `check:status` | gate-code | Gate command check:status: node scripts/status.mjs --check. | package.json scripts.check:status |
| V166 | `check:strict` | gate-code | Gate command check:strict: node scripts/strict-check.mjs. | package.json scripts.check:strict |
| V167 | `check:strict-standard` | gate-code | Gate command check:strict-standard: tsx scripts/strict-standard-check.ts. | package.json scripts.check:strict-standard |
| V168 | `check:swallowed-errors` | gate-code | Gate command check:swallowed-errors: node scripts/check-swallowed-errors.mjs. | package.json scripts.check:swallowed-errors |
| V169 | `check:webhook-routing` | gate-code | Gate command check:webhook-routing: node scripts/webhook-routing-check.mjs. | package.json scripts.check:webhook-routing |
| V170 | `check:workflows` | gate-code | Gate command check:workflows: node scripts/workflows-check.mjs. | package.json scripts.check:workflows |
| V171 | `closeFactorBps` | code-identifier | The largest share of one borrower's debt that one liquidation may repay, in basis points | docs/VOCABULARY.md §1 row 5 anchor `policy.json`; docs/GLOSSARY.md "Close factor"; data/codebase-inventory-2026-12-21.json vocabulary[9] |
| V172 | `closed` | status-value | Status value: the finding, error or alert is finished. | src status/state/outcome literals; db/*.sql check constraints; src/ladders.mjs rungs |
| V173 | `code` | column-name | SQL column name used in the committed schema: keeper.findings text not null check (code ~ '^[a-z][a-z0-9_]{2,60}$') at db/schema.sql:93. | db/schema.sql:93 |
| V174 | `cold owner` | shared-vocabulary | Safe wallet that receives profit and controls pause, operator, floor and rescue. Immutable in the contract. | data/codebase-inventory-2026-12-21.json vocabulary[14] |
| V175 | `collateral` | shared-vocabulary | Assets supplied to a lending market that secure an outstanding debt; encumbered, not freely withdrawable | docs/VOCABULARY.md §1 row 1 anchor `src/market.ts`; docs/GLOSSARY.md "Collateral" |
| V176 | `command` | column-name | SQL column name used in the committed schema: public.terminal_commands text not null at db/terminal_pickup_v1.sql:12. | db/terminal_pickup_v1.sql:12 |
| V177 | `command_id` | column-name | SQL column name used in the committed schema: public.terminal_output bigint not null references public.terminal_commands(id) on delete cascade at db/terminal_pickup_v1.sql:24. | db/terminal_pickup_v1.sql:24 |
| V178 | `confirmed` | status-value | Status value: the transaction has a successful receipt or the matching human answer was given. | src status/state/outcome literals; db/*.sql check constraints; src/ladders.mjs rungs; src/webhook.ts KEEPER_EVENT_KINDS; deploy/relay/keeper-webhook.js EVENT_KINDS; src/push-lane.ts POOL_EVENTS; scripts/repair.ts MONEY_EVENTS |
| V179 | `consecutive_failures` | column-name | SQL column name used in the committed schema: keeper.policy_snapshots integer not null check (consecutive_failures >= 0) at db/schema.sql:76. | db/schema.sql:76 |
| V180 | `content` | column-name | SQL column name used in the committed schema: public.shared_runbook text not null at db/shared_runbook_v1.sql:4. | db/shared_runbook_v1.sql:4 |
| V181 | `cost basis` | shared-vocabulary | The price at which an asset was acquired, used to compute realised PnL. For seized collateral, cost basis is the debt repaid per unit seized, including the liquidation bonus. | docs/GLOSSARY.md "Cost basis" |
| V182 | `created_at` | column-name | SQL column name used in the committed schema: public.success_log timestamptz not null default now() at db/outcome_logs_v1.sql:4; public.money_ledger timestamptz not null default now() at db/outcome_logs_v1.sql:18; keeper.audit_archives timestamptz not null default now() at db/schema.sql:59; public.terminal_commands timestamptz not null default now() at db/terminal_pickup_v1.sql:12. | db/outcome_logs_v1.sql:4, db/outcome_logs_v1.sql:18, db/schema.sql:59, db/terminal_pickup_v1.sql:12 |
| V183 | `critical` | log-level | Error severity used by the error log and ladders: the condition needs a person now. | src/loop.ts LoopSeverity; src/ladders.mjs; db/error_log_v1.sql severity check; log level literals in src/ |
| V184 | `day` | column-name | SQL column name used in the committed schema: keeper.policy_snapshots date not null at db/schema.sql:76. | db/schema.sql:76 |
| V185 | `debt` | shared-vocabulary | The outstanding borrowed amount in the borrowed asset, variable plus stable per reserve | docs/VOCABULARY.md §1 row 2 anchor `src/market.ts`; docs/GLOSSARY.md "Debt" |
| V186 | `debtToCover` | code-identifier | The exact amount of debt asset repaid, in that asset's decimals, never in USD | docs/VOCABULARY.md §1 row 9 anchor `src/executor.ts`; docs/GLOSSARY.md "debtToCover" |
| V187 | `debug` | log-level | Lowest log level: diagnostic detail kept for local debugging. | src/loop.ts LoopSeverity; src/ladders.mjs; db/error_log_v1.sql severity check; log level literals in src/ |
| V188 | `deductible` | column-name | SQL column name used in the committed schema: public.fee_ledger boolean not null default true at db/public-fee-ledger.sql:25. | db/public-fee-ledger.sql:25 |
| V189 | `degraded` | shared-vocabulary | Deliberately reduced function, stated in the logs, never inferred | docs/VOCABULARY.md §3 row 50 anchor `src/self-repair.ts`; docs/GLOSSARY.md "Degraded mode" |
| V190 | `detail` | column-name | SQL column name used in the committed schema: public.error_log jsonb not null default '{}'::jsonb at db/error_log_v1.sql:7; public.cell_log jsonb not null default '{}'::jsonb at db/error_log_v1.sql:31; public.known_issues jsonb not null default '{}'::jsonb at db/log_accountability_v1.sql:5; public.success_log jsonb not null default '{}'::jsonb at db/outcome_logs_v1.sql:4; public.money_ledger jsonb not null default '{}'::jsonb at db/outcome_logs_v1.sql:18; public.fee_ledger jsonb not null default '{}'::jsonb at db/public-fee-ledger.sql:25; keeper.findings jsonb not null default '{}'::jsonb at db/schema.sql:93. | db/error_log_v1.sql:7, db/error_log_v1.sql:31, db/log_accountability_v1.sql:5, db/outcome_logs_v1.sql:4, db/outcome_logs_v1.sql:18, db/public-fee-ledger.sql:25 |
| V191 | `device` | column-name | SQL column name used in the committed schema: public.terminal_commands text not null default 'laptop' at db/terminal_pickup_v1.sql:12; public.terminal_output text not null at db/terminal_pickup_v1.sql:24; public.terminal_heartbeats text not null at db/terminal_pickup_v1.sql:37. | db/terminal_pickup_v1.sql:12, db/terminal_pickup_v1.sql:24, db/terminal_pickup_v1.sql:37 |
| V192 | `device_block` | column-name | SQL column name used in the committed schema: public.terminal_output text at db/terminal_pickup_v1.sql:24; public.terminal_heartbeats text not null at db/terminal_pickup_v1.sql:37. | db/terminal_pickup_v1.sql:24, db/terminal_pickup_v1.sql:37 |
| V193 | `dislocated` | status-value | Spread state: the measured spread is above the dislocation threshold. | src status/state/outcome literals; db/*.sql check constraints; src/ladders.mjs rungs |
| V194 | `done` | status-value | Status value: the step or scan finished. | src status/state/outcome literals; db/*.sql check constraints; src/ladders.mjs rungs |
| V195 | `drawdownUsd` | code-identifier | Peak-to-trough decline of realised capital, in the window named beside it | docs/VOCABULARY.md §1 row 25 anchor `src/roll.ts`; docs/GLOSSARY.md "Drawdown" |
| V196 | `drift` | shared-vocabulary | Divergence between declared and actual state, found by comparison, never assumed away | docs/VOCABULARY.md §3 row 59 anchor `npm run integrity`; docs/GLOSSARY.md "Drift" |
| V197 | `dropped` | status-value | Status value: the event or request was discarded, for example by dedupe. | src status/state/outcome literals; db/*.sql check constraints; src/ladders.mjs rungs |
| V198 | `dry run` | shared-vocabulary | Practice mode, default true: reads and logs but sends no transaction. | data/codebase-inventory-2026-12-21.json vocabulary[17] |
| V199 | `duplicate` | status-value | Refusal status value: the same event was already seen inside its window. | src status/state/outcome literals; db/*.sql check constraints; src/ladders.mjs rungs |
| V200 | `duration_ms` | column-name | SQL column name used in the committed schema: public.terminal_output integer at db/terminal_pickup_v1.sql:24. | db/terminal_pickup_v1.sql:24 |
| V201 | `dust` | shared-vocabulary | A size whose bonus is less than the fully-loaded cost of acting on it; economic, not numeric | docs/VOCABULARY.md §1 row 15 anchor `policy.minProfitOverGasUsd` (net >= gas (zero line)); docs/GLOSSARY.md "Dust" |
| V202 | `eMode` | code-identifier | A category that raises LTV and liquidation thresholds for correlated assets (e.g. stablecoins against each other). Health factor already accounts for it; a keeper that recomputes thresholds manually will disagree with the protocol and misjudge the position. | docs/GLOSSARY.md "eMode (efficiency mode)" |
| V203 | `error` | log-level | Log severity: the action failed and was reported. | src/loop.ts LoopSeverity; src/ladders.mjs; db/error_log_v1.sql severity check; log level literals in src/ |
| V204 | `event` | column-name | SQL column name used in the committed schema: keeper.audit_lines jsonb not null at db/schema.sql:16. | db/schema.sql:16 |
| V205 | `exists` | status-value | Status value: the target record or file is already present. | src status/state/outcome literals; db/*.sql check constraints; src/ladders.mjs rungs |
| V206 | `exit_code` | column-name | SQL column name used in the committed schema: public.terminal_commands integer at db/terminal_pickup_v1.sql:12; public.terminal_output integer at db/terminal_pickup_v1.sql:24. | db/terminal_pickup_v1.sql:12, db/terminal_pickup_v1.sql:24 |
| V207 | `expected` | status-value | Ledger state value: the outcome is booked but not yet pending or confirmed. | src status/state/outcome literals; db/*.sql check constraints; src/ladders.mjs rungs |
| V208 | `expected value` | shared-vocabulary | Probability-weighted outcome across win, loss and revert. A strategy that wins 20% of races with a 10× payout can be superior to one that wins 90% with 1.02×, and only EV distinguishes them. | docs/GLOSSARY.md "Expected value" |
| V209 | `exposure` | shared-vocabulary | Capital at risk at this instant, whether or not profit is expected | docs/VOCABULARY.md §1 row 19 anchor `src/ledger.ts`; docs/GLOSSARY.md "Exposure" |
| V210 | `fail` | status-value | Status value: the check or integrity leg failed. | src status/state/outcome literals; db/*.sql check constraints; src/ladders.mjs rungs |
| V211 | `failClosed` | code-identifier | An unverifiable precondition refuses the action | docs/VOCABULARY.md §3 row 47 anchor `src/executor.ts`; docs/GLOSSARY.md "Fail closed" |
| V212 | `failLoud` | code-identifier | Refuse, name the exact fix, exit non-zero; never substitute a value | docs/VOCABULARY.md §3 row 46 anchor `src/fatal.ts`; docs/VOCABULARY.md §3 row 60 anchor `src/fatal.ts`; docs/GLOSSARY.md "Fail loud" |
| V213 | `failSafe` | code-identifier | Reach a state that cannot lose money even if function is lost | docs/VOCABULARY.md §3 row 48 anchor `src/executor.ts`; docs/GLOSSARY.md "Fail safe" |
| V214 | `failed` | status-value | Status value: the action did not succeed. | src status/state/outcome literals; db/*.sql check constraints; src/ladders.mjs rungs |
| V215 | `failed_reads` | column-name | SQL column name used in the committed schema: public.vp_reports jsonb not null default '[]'::jsonb at db/log_accountability_v1.sql:24. | db/log_accountability_v1.sql:24 |
| V216 | `failover` | shared-vocabulary | The gateway to chain state. Public endpoints throttle `eth_getLogs` and `eth_call`, and a throttled read is indistinguishable from a healthy one unless the error is surfaced. Failover across providers, plus shrinking the request, is the correct response to a 429 — retrying the same oversized request is not. *(this system: `RPC_URL` accepts a list and fails over; `src/borrowers.ts` halves a refused log range.)* | docs/GLOSSARY.md "RPC / provider / rate limit (HTTP 429) / failover" |
| V217 | `failure` | status-value | Status value: the step ended in a failure. | src status/state/outcome literals; db/*.sql check constraints; src/ladders.mjs rungs |
| V218 | `fallback` | status-value | Status value: the primary path was unavailable and the named fallback answered. | src status/state/outcome literals; db/*.sql check constraints; src/ladders.mjs rungs |
| V219 | `false negative` | shared-vocabulary | A real condition the system failed to detect: a liquidatable position missed because its read errored. In a keeper, false negatives are the primary loss mode; false positives only cost gas. | docs/GLOSSARY.md "False negative (monitoring)" |
| V220 | `fatal` | log-level | Highest log severity: the process cannot continue safely. | src/loop.ts LoopSeverity; src/ladders.mjs; db/error_log_v1.sql severity check; log level literals in src/ |
| V221 | `fault` | status-value | Status value: the condition is a fault on this host, not a market event. | src status/state/outcome literals; db/*.sql check constraints; src/ladders.mjs rungs |
| V222 | `fee drag` | shared-vocabulary | Cumulative transaction costs as a share of gross revenue. High-frequency strategies die of fee drag long before they die of bad calls. | docs/GLOSSARY.md "Fee drag / gas drag" |
| V223 | `fees_usd` | column-name | SQL column name used in the committed schema: public.money_ledger numeric(20,6) not null check (fees_usd >= 0) at db/outcome_logs_v1.sql:18. | db/outcome_logs_v1.sql:18 |
| V224 | `finality` | shared-vocabulary | A block is probabilistic until finalised. A reorg can remove a transaction that appeared successful, so value moved on one confirmation is not settled value. L2s have their own finality schedule relative to L1. | docs/GLOSSARY.md "Confirmations / finality / reorg" |
| V225 | `finished_at` | column-name | SQL column name used in the committed schema: public.terminal_commands timestamptz at db/terminal_pickup_v1.sql:12; public.terminal_output timestamptz not null at db/terminal_pickup_v1.sql:24. | db/terminal_pickup_v1.sql:12, db/terminal_pickup_v1.sql:24 |
| V226 | `first_seen` | column-name | SQL column name used in the committed schema: public.known_issues timestamptz not null default now() at db/log_accountability_v1.sql:5. | db/log_accountability_v1.sql:5 |
| V227 | `first_seq` | column-name | SQL column name used in the committed schema: keeper.audit_archives bigint not null at db/schema.sql:59. | db/schema.sql:59 |
| V228 | `fix_ref` | column-name | SQL column name used in the committed schema: public.known_issues text at db/log_accountability_v1.sql:5. | db/log_accountability_v1.sql:5 |
| V229 | `fixed` | status-value | Accountability status: the cause is corrected and a fix reference is recorded. | src status/state/outcome literals; db/*.sql check constraints; src/ladders.mjs rungs |
| V230 | `fixed_at` | column-name | SQL column name used in the committed schema: public.known_issues timestamptz at db/log_accountability_v1.sql:5. | db/log_accountability_v1.sql:5 |
| V231 | `fixing` | status-value | Accountability status: a person is working on the cause. | src status/state/outcome literals; db/*.sql check constraints; src/ladders.mjs rungs |
| V232 | `flash lender` | shared-vocabulary | A protocol that lends money for one transaction and must be repaid in the same transaction. The code wires 11 provider ids. | data/codebase-inventory-2026-12-21.json vocabulary[3] |
| V233 | `flashFeeBps` | code-identifier | The fee the flash lender keeps, read live, never assumed to be zero | docs/VOCABULARY.md §1 row 12 anchor `src/flash-fee.ts` |
| V234 | `flashLoan` | code-identifier | An uncollateralised loan repaid in the same transaction; it turns capital into a fee | docs/VOCABULARY.md §1 row 11 anchor `src/flash-fee.ts`; docs/GLOSSARY.md "Flash loan"; data/codebase-inventory-2026-12-21.json vocabulary[4] |
| V235 | `flashPremiumUsd` | code-identifier | The fee the flash lender keeps, read live, never assumed to be zero | docs/VOCABULARY.md §1 row 12 anchor `src/flash-fee.ts` |
| V236 | `from_value` | column-name | SQL column name used in the committed schema: keeper.adjustments numeric not null at db/schema.sql:109. | db/schema.sql:109 |
| V237 | `gasLimit` | code-identifier | The maximum compute one transaction may use; a safety bound, not an estimate | docs/VOCABULARY.md §2 row 35 anchor `GAS_LIMIT`; docs/GLOSSARY.md "Gas limit" |
| V238 | `gas_problem` | event-name | Webhook event: gas or the gas ceiling blocks a send. | src/webhook.ts KEEPER_EVENT_KINDS; deploy/relay/keeper-webhook.js EVENT_KINDS; src/push-lane.ts POOL_EVENTS; scripts/repair.ts MONEY_EVENTS |
| V239 | `gas_usd` | column-name | SQL column name used in the committed schema: public.money_ledger numeric(20,6) not null check (gas_usd >= 0) at db/outcome_logs_v1.sql:18. | db/outcome_logs_v1.sql:18 |
| V240 | `gas_usd_today` | column-name | SQL column name used in the committed schema: keeper.policy_snapshots numeric(20, 8) not null check (gas_usd_today >= 0) at db/schema.sql:76. | db/schema.sql:76 |
| V241 | `gas_used` | column-name | SQL column name used in the committed schema: keeper.executions numeric(38, 0) not null check (gas_used >= 0) at db/schema.sql:31. | db/schema.sql:31 |
| V242 | `grossBonusUsd` | code-identifier | Revenue before gas, slippage and fees; never called profit | docs/VOCABULARY.md §1 row 20 anchor `src/market.ts`; docs/GLOSSARY.md "Gross vs net PnL" |
| V243 | `gross_usd` | column-name | SQL column name used in the committed schema: public.money_ledger numeric(20,6) not null at db/outcome_logs_v1.sql:18. | db/outcome_logs_v1.sql:18 |
| V244 | `halted` | column-name | SQL column name used in the committed schema: keeper.policy_snapshots boolean not null at db/schema.sql:76. | db/schema.sql:76 |
| V245 | `hash` | column-name | SQL column name used in the committed schema: keeper.audit_lines text not null unique check (hash ~ '^[0-9a-f]{64}$') at db/schema.sql:16; public.shared_runbook text not null at db/shared_runbook_v1.sql:4. | db/schema.sql:16, db/shared_runbook_v1.sql:4 |
| V246 | `healthFactor` | code-identifier | The ratio that decides whether a liquidation is permitted, in 18 decimals; below `1e18` any caller may liquidate | docs/VOCABULARY.md §1 row 4 anchor `src/market.ts`; docs/GLOSSARY.md "Health factor (HF)"; data/codebase-inventory-2026-12-21.json vocabulary[8] |
| V247 | `health_read_failed` | event-name | Webhook event: the account health read failed; the state is unknown, never quiet. | src/webhook.ts KEEPER_EVENT_KINDS; deploy/relay/keeper-webhook.js EVENT_KINDS; src/push-lane.ts POOL_EVENTS; scripts/repair.ts MONEY_EVENTS |
| V248 | `health_warning` | event-name | Webhook event: a watched account health entered the warning band; pushed at high priority. | src/webhook.ts KEEPER_EVENT_KINDS; deploy/relay/keeper-webhook.js EVENT_KINDS; src/push-lane.ts POOL_EVENTS; scripts/repair.ts MONEY_EVENTS |
| V249 | `held` | status-value | Status value: the action or item is paused on a named blocker. | src status/state/outcome literals; db/*.sql check constraints; src/ladders.mjs rungs |
| V250 | `hit` | status-value | Status value: the measured value reached the named threshold. | src status/state/outcome literals; db/*.sql check constraints; src/ladders.mjs rungs |
| V251 | `hot account` | shared-vocabulary | Tracked borrower accounts; hot means near the liquidation line (HOT_HEALTH_FACTOR default 1.05). | data/codebase-inventory-2026-12-21.json vocabulary[30] |
| V252 | `hot-cold` | shared-vocabulary | Keeping operational funds (hot, online, signing) separate from reserves (cold, offline). The hot wallet holds only what the next few operations need, so a key compromise has a bounded cost. | docs/GLOSSARY.md "Treasury segregation / hot-cold split" |
| V253 | `id` | column-name | SQL column name used in the committed schema: public.fee_ledger bigint not null default nextval('public.fee_ledger_id_seq'::regclass) at db/public-fee-ledger.sql:25; keeper.ingest_cursor smallint primary key default 1 check (id = 1) at db/schema.sql:49. | db/public-fee-ledger.sql:25, db/schema.sql:49 |
| V254 | `idempotencyKey` | code-identifier | A repeated operation does not repeat its effect; the key is the transaction hash | docs/VOCABULARY.md §2 row 42 anchor `src/ledger.ts`; docs/GLOSSARY.md "Idempotency"; docs/GLOSSARY.md "Idempotency key" |
| V255 | `ignored` | status-value | Status value: the row or event was seen and not acted on. | src status/state/outcome literals; db/*.sql check constraints; src/ladders.mjs rungs |
| V256 | `index` | shared-vocabulary | Storage amount times the index; the product is what is owed, the raw slot is not | docs/VOCABULARY.md §1 row 3 anchor `getUserReserveData`; docs/GLOSSARY.md "Scaled balance / index" |
| V257 | `indicator_key` | column-name | SQL column name used in the committed schema: public.shared_indicators text primary key at db/shared_ledger_v1.sql:47. | db/shared_ledger_v1.sql:47 |
| V258 | `info` | log-level | Log severity: normal information, no action required. | src/loop.ts LoopSeverity; src/ladders.mjs; db/error_log_v1.sql severity check; log level literals in src/ |
| V259 | `ingested_at` | column-name | SQL column name used in the committed schema: keeper.audit_lines timestamptz not null default now() at db/schema.sql:16; keeper.executions timestamptz not null default now() at db/schema.sql:31. | db/schema.sql:16, db/schema.sql:31 |
| V260 | `insolvency` | shared-vocabulary | The state where collateral value no longer covers the debt at the liquidation threshold, so even full seizure leaves the protocol short. Bad debt is a protocol-level loss, not a keeper opportunity: the liquidator is still paid the bonus on whatever is seizable, but the residual debt is written off. A keeper's capital is at risk if it repays debt whose collateral cannot be seized. | docs/GLOSSARY.md "Deficit / bad debt / insolvency" |
| V261 | `invariant` | shared-vocabulary | A property that must hold at every observable moment and halts the system when violated | docs/VOCABULARY.md §3 row 43 anchor `src/policy.ts`; docs/GLOSSARY.md "Invariant" |
| V262 | `keeper` | shared-vocabulary | The process that watches for a permitted condition and submits the transaction that captures it | docs/VOCABULARY.md §2 row 28 anchor `src/keeper.ts`; docs/GLOSSARY.md "Keeper"; data/codebase-inventory-2026-12-21.json vocabulary[0] |
| V263 | `keeper.adjustments` | table-name | Postgres table keeper.adjustments in db/schema.sql: columns proposed_at, source, knob, from_value, to_value, rationale, status, applied_at, applied_by. | db/schema.sql:109 |
| V264 | `keeper.audit_archives` | table-name | Postgres table keeper.audit_archives in db/schema.sql: columns first_seq, last_seq, line_count, sha256, created_at. | db/schema.sql:59 |
| V265 | `keeper.audit_lines` | table-name | Postgres table keeper.audit_lines in db/schema.sql: columns seq, ts, prev, hash, event, ingested_at. | db/schema.sql:16 |
| V266 | `keeper.executions` | table-name | Postgres table keeper.executions in db/schema.sql: columns tx_hash, seq, ts, block, borrower, gas_used, payout_verified, profit_raw, ingested_at. | db/schema.sql:31 |
| V267 | `keeper.findings` | table-name | Postgres table keeper.findings in db/schema.sql: columns observed_at, code, severity, subject, detail, status. | db/schema.sql:93 |
| V268 | `keeper.ingest_cursor` | table-name | Postgres table keeper.ingest_cursor in db/schema.sql: columns id, last_seq, last_hash, updated_at. | db/schema.sql:49 |
| V269 | `keeper.lock` | shared-vocabulary | Local file lock holding the keeper pid so two keepers cannot run on one key. | data/codebase-inventory-2026-12-21.json vocabulary[24] |
| V270 | `keeper.policy_snapshots` | table-name | Postgres table keeper.policy_snapshots in db/schema.sql: columns captured_at, day, repaid_usd_today, gas_usd_today, consecutive_failures, race_losses, halted, last_send_at. | db/schema.sql:76 |
| V271 | `keeper_down` | event-name | Webhook event: the keeper heartbeat stopped. | src/webhook.ts KEEPER_EVENT_KINDS; deploy/relay/keeper-webhook.js EVENT_KINDS; src/push-lane.ts POOL_EVENTS; scripts/repair.ts MONEY_EVENTS |
| V272 | `keeper_restart` | event-name | Webhook event: the keeper restarted after a stop. | src/webhook.ts KEEPER_EVENT_KINDS; deploy/relay/keeper-webhook.js EVENT_KINDS; src/push-lane.ts POOL_EVENTS; scripts/repair.ts MONEY_EVENTS |
| V273 | `killSwitch` | code-identifier | The operator's global stop, independent of the subsystem that failed | docs/VOCABULARY.md §3 row 45 anchor `STOP` file; docs/GLOSSARY.md "Kill switch"; data/codebase-inventory-2026-12-21.json vocabulary[35] |
| V274 | `kind` | column-name | SQL column name used in the committed schema: public.error_log text not null check (kind ~ '^[a-z][a-z0-9_]{0,62}$') at db/error_log_v1.sql:7; public.cell_log text not null at db/error_log_v1.sql:31; public.success_log text not null check (kind in ('win', 'sent_trade', 'passed_check', 'deploy', 'config_change')) at db/outcome_logs_v1.sql:4; public.fee_ledger text not null at db/public-fee-ledger.sql:25; public.project_events text not null at db/shared_ledger_v1.sql:4. | db/error_log_v1.sql:7, db/error_log_v1.sql:31, db/outcome_logs_v1.sql:4, db/public-fee-ledger.sql:25, db/shared_ledger_v1.sql:4 |
| V275 | `knob` | column-name | SQL column name used in the committed schema: keeper.adjustments text not null check (knob ~ '^[A-Z][A-Z0-9_]{2,40}$') at db/schema.sql:109. | db/schema.sql:109 |
| V276 | `last_hash` | column-name | SQL column name used in the committed schema: keeper.ingest_cursor text not null check (last_hash ~ '^[0-9a-f]{64}$') at db/schema.sql:49. | db/schema.sql:49 |
| V277 | `last_seen` | column-name | SQL column name used in the committed schema: public.known_issues timestamptz not null default now() at db/log_accountability_v1.sql:5. | db/log_accountability_v1.sql:5 |
| V278 | `last_send_at` | column-name | SQL column name used in the committed schema: keeper.policy_snapshots timestamptz at db/schema.sql:76. | db/schema.sql:76 |
| V279 | `last_seq` | column-name | SQL column name used in the committed schema: keeper.ingest_cursor bigint not null check (last_seq >= 0) at db/schema.sql:49; keeper.audit_archives bigint not null at db/schema.sql:59. | db/schema.sql:49, db/schema.sql:59 |
| V280 | `leastPrivilege` | code-identifier | Each component holds only the permission its function needs | docs/VOCABULARY.md §3 row 54 anchor `docs/KEYS.md`; docs/GLOSSARY.md "Least privilege" |
| V281 | `ledger` | shared-vocabulary | Double-entry books over the keeper own funds, verified by ledger:verify. | data/codebase-inventory-2026-12-21.json vocabulary[28] |
| V282 | `lender` | column-name | SQL column name used in the committed schema: public.money_ledger text not null at db/outcome_logs_v1.sql:18. | db/outcome_logs_v1.sql:18 |
| V283 | `lesson` | column-name | SQL column name used in the committed schema: public.shared_lessons text not null check (length(trim(lesson)) > 0) at db/shared_ledger_v1.sql:25; public.shared_rules text not null at db/shared_ledger_v1.sql:37. | db/shared_ledger_v1.sql:25, db/shared_ledger_v1.sql:37 |
| V284 | `line_count` | column-name | SQL column name used in the committed schema: keeper.audit_archives integer not null check (line_count >= 0) at db/schema.sql:59. | db/schema.sql:59 |
| V285 | `liquidationBonusBps` | code-identifier | The discount at which the liquidator buys collateral, as a premium over repaid debt, in basis points | docs/VOCABULARY.md §1 row 6 anchor `src/market.ts`; docs/GLOSSARY.md "Liquidation bonus"; data/codebase-inventory-2026-12-21.json vocabulary[10] |
| V286 | `liquidationCall` | code-identifier | The Aave V3 entry point that repays debt and seizes collateral in one transaction | docs/VOCABULARY.md §1 row 8 anchor `contracts/FlashLiquidator.sol`; docs/GLOSSARY.md "liquidationCall"; data/codebase-inventory-2026-12-21.json vocabulary[6] |
| V287 | `liquidationThreshold` | code-identifier | The fraction of collateral value below which a position is considered unsafe, in basis points. This, not LTV, is the divisor in the health factor. A position can be non-borrowable and still healthy, or borrowable and already liquidatable. | docs/GLOSSARY.md "Liquidation threshold" |
| V288 | `liquidation_found` | event-name | Webhook event: the keeper found a liquidatable account; report only. | src/webhook.ts KEEPER_EVENT_KINDS; deploy/relay/keeper-webhook.js EVENT_KINDS; src/push-lane.ts POOL_EVENTS; scripts/repair.ts MONEY_EVENTS |
| V289 | `liquidation_sent` | event-name | Webhook event: the keeper signed and sent a liquidation attempt. | src/webhook.ts KEEPER_EVENT_KINDS; deploy/relay/keeper-webhook.js EVENT_KINDS; src/push-lane.ts POOL_EVENTS; scripts/repair.ts MONEY_EVENTS |
| V290 | `liquidator` | shared-vocabulary | The party that repays debt and takes collateral plus bonus. | data/codebase-inventory-2026-12-21.json vocabulary[7] |
| V291 | `live mode` | shared-vocabulary | Real mode with DRY_RUN=false, allowed only after readiness PASS 40/40 and operator funding. | data/codebase-inventory-2026-12-21.json vocabulary[18] |
| V292 | `liveness` | shared-vocabulary | Respectively: the process is running; it can serve traffic; it is functioning. A keeper that is alive but unable to read chain state is *not* ready, and must report that. | docs/GLOSSARY.md "Liveness / readiness / health check" |
| V293 | `loss` | status-value | Outcome ladder value: a failed or losing outcome recorded with its lesson. | src status/state/outcome literals; db/*.sql check constraints; src/ladders.mjs rungs |
| V294 | `mev` | shared-vocabulary | Value taken by reordering or inserting transactions around others | docs/VOCABULARY.md §2 row 39 anchor `docs/COMPETITION.md`; docs/GLOSSARY.md "MEV / searcher / frontrun / backrun / sandwich" |
| V295 | `milestone` | status-value | Success ladder rung: a measured success large enough to record as a milestone. | src status/state/outcome literals; db/*.sql check constraints; src/ladders.mjs rungs |
| V296 | `minProfitBps` | code-identifier | On-chain minimum profit floor in basis points of the debt the Pool repaid. Mainnet contract reads 10 bps; owner target is 1 bps via setMinProfitBps(1). | data/codebase-inventory-2026-12-21.json vocabulary[11] |
| V297 | `minProfitOverGasUsd` | code-identifier | True dollar floor: net after gas must be at least gas cost plus 0.01 USD. Default 0.01, env MIN_PROFIT_OVER_GAS_USD. | data/codebase-inventory-2026-12-21.json vocabulary[12] |
| V298 | `missed` | status-value | Status value: an expected event or target was not met. | src status/state/outcome literals; db/*.sql check constraints; src/ladders.mjs rungs |
| V299 | `missing` | status-value | Status value: a required file, key or value is absent. | src status/state/outcome literals; db/*.sql check constraints; src/ladders.mjs rungs |
| V300 | `multicall` | shared-vocabulary | Bundling many reads into one RPC request (or one on-chain `Multicall3` call). It reduces round trips and rate-limit exposure; it does not make the reads atomic with respect to each other, so a batch can return values from the same block yet still be internally inconsistent if a price changes mid-block. | docs/GLOSSARY.md "Multicall / batching" |
| V301 | `native_amount` | column-name | SQL column name used in the committed schema: public.fee_ledger numeric not null at db/public-fee-ledger.sql:25. | db/public-fee-ledger.sql:25 |
| V302 | `native_symbol` | column-name | SQL column name used in the committed schema: public.fee_ledger text not null at db/public-fee-ledger.sql:25. | db/public-fee-ledger.sql:25 |
| V303 | `needs_approval` | status-value | Agent board status: the item waits for Tier 2 approval with a written reason. | src status/state/outcome literals; db/*.sql check constraints; src/ladders.mjs rungs |
| V304 | `needs_help` | status-value | Agent board status: the item is blocked and names the exact question. | src status/state/outcome literals; db/*.sql check constraints; src/ladders.mjs rungs |
| V305 | `netUsd` | code-identifier | Revenue after every named cost; a net figure always names its scope | docs/VOCABULARY.md §1 row 21 anchor `src/policy.ts`; docs/GLOSSARY.md "Gross vs net PnL" |
| V306 | `net_usd` | column-name | SQL column name used in the committed schema: public.money_ledger numeric(20,6) not null at db/outcome_logs_v1.sql:18. | db/outcome_logs_v1.sql:18 |
| V307 | `new` | status-value | Error log status: the row was written and no person has seen it yet. | src status/state/outcome literals; db/*.sql check constraints; src/ladders.mjs rungs |
| V308 | `new_issues` | column-name | SQL column name used in the committed schema: public.vp_reports jsonb not null default '[]'::jsonb at db/log_accountability_v1.sql:24. | db/log_accountability_v1.sql:24 |
| V309 | `no` | status-value | Report or decision label: the answer is negative. | src status/state/outcome literals; db/*.sql check constraints; src/ladders.mjs rungs |
| V310 | `noise` | status-value | Spread state: the measured spread is below the noise floor. | src status/state/outcome literals; db/*.sql check constraints; src/ladders.mjs rungs |
| V311 | `nonce` | shared-vocabulary | The per-account sequence number; a stuck transaction blocks every later one | docs/VOCABULARY.md §2 row 34 anchor `src/signer.ts`; docs/GLOSSARY.md "Nonce" |
| V312 | `notable` | status-value | Success ladder rung: a measured success above the ordinary line. | src status/state/outcome literals; db/*.sql check constraints; src/ladders.mjs rungs |
| V313 | `note` | column-name | SQL column name used in the committed schema: public.terminal_commands text at db/terminal_pickup_v1.sql:12. | db/terminal_pickup_v1.sql:12 |
| V314 | `notional` | shared-vocabulary | The face amount before any cost is netted off | docs/VOCABULARY.md §1 row 18 anchor `src/execute.ts`; docs/GLOSSARY.md "Notional" |
| V315 | `observed_at` | column-name | SQL column name used in the committed schema: keeper.findings timestamptz not null default now() at db/schema.sql:93. | db/schema.sql:93 |
| V316 | `ok` | status-value | Status value: the read or step succeeded. | src status/state/outcome literals; db/*.sql check constraints; src/ladders.mjs rungs |
| V317 | `open` | status-value | Status value: the finding, alert or item is still open. | src status/state/outcome literals; db/*.sql check constraints; src/ladders.mjs rungs |
| V318 | `open_issues` | column-name | SQL column name used in the committed schema: public.vp_reports jsonb not null at db/log_accountability_v1.sql:24. | db/log_accountability_v1.sql:24 |
| V319 | `operator` | shared-vocabulary | Hot wallet allowed to start liquidations and pay gas; cannot redirect profit or change owner settings. | data/codebase-inventory-2026-12-21.json vocabulary[15] |
| V320 | `operator separation` | shared-vocabulary | Rule that owner and operator must be different keys/addresses. | data/codebase-inventory-2026-12-21.json vocabulary[16] |
| V321 | `optimal_range` | event-name | Webhook event: a price entered the optimal swap range; report only. | src/webhook.ts KEEPER_EVENT_KINDS; deploy/relay/keeper-webhook.js EVENT_KINDS; src/push-lane.ts POOL_EVENTS; scripts/repair.ts MONEY_EVENTS |
| V322 | `oraclePrice` | code-identifier | The price the protocol itself uses, in the pool's base currency, from the protocol oracle | docs/VOCABULARY.md §1 row 13 anchor `src/market.ts`; docs/GLOSSARY.md "Oracle price" |
| V323 | `outcome` | column-name | SQL column name used in the committed schema: public.shared_lessons text not null check (outcome in ('win', 'loss')) at db/shared_ledger_v1.sql:25. | db/shared_ledger_v1.sql:25 |
| V324 | `output` | column-name | SQL column name used in the committed schema: public.terminal_output text not null at db/terminal_pickup_v1.sql:24. | db/terminal_pickup_v1.sql:24 |
| V325 | `owner` | shared-vocabulary | Safe wallet that receives profit and controls pause, operator, floor and rescue. Immutable in the contract. | data/codebase-inventory-2026-12-21.json vocabulary[14] |
| V326 | `owner rescue` | shared-vocabulary | Owner-only ERC-20 rescueToken call with recipient locked to the cold owner; no native ETH rescue surface. | data/codebase-inventory-2026-12-21.json vocabulary[39] |
| V327 | `packed path` | shared-vocabulary | Encoded V3 path bytes token(20)+fee(3)+token(20) per hop; 43 bytes for one hop, 66 bytes for two hops. | data/codebase-inventory-2026-12-21.json vocabulary[21] |
| V328 | `pass` | status-value | Status value: the check or integrity leg passed. | src status/state/outcome literals; db/*.sql check constraints; src/ladders.mjs rungs |
| V329 | `payload` | column-name | SQL column name used in the committed schema: public.project_events jsonb not null default '{}'::jsonb at db/shared_ledger_v1.sql:4; public.shared_lessons jsonb not null default '{}'::jsonb at db/shared_ledger_v1.sql:25. | db/shared_ledger_v1.sql:4, db/shared_ledger_v1.sql:25 |
| V330 | `payout` | event-name | Money event value: the owner payout leg was recorded. | src/webhook.ts KEEPER_EVENT_KINDS; deploy/relay/keeper-webhook.js EVENT_KINDS; src/push-lane.ts POOL_EVENTS; scripts/repair.ts MONEY_EVENTS |
| V331 | `payout_verified` | column-name | SQL column name used in the committed schema: keeper.executions boolean at db/schema.sql:31. | db/schema.sql:31 |
| V332 | `pending` | status-value | Status value: the transaction or action is not yet confirmed. | src status/state/outcome literals; db/*.sql check constraints; src/ladders.mjs rungs |
| V333 | `picked_at` | column-name | SQL column name used in the committed schema: public.terminal_commands timestamptz at db/terminal_pickup_v1.sql:12. | db/terminal_pickup_v1.sql:12 |
| V334 | `picked_total` | column-name | SQL column name used in the committed schema: public.terminal_heartbeats bigint not null default 0 at db/terminal_pickup_v1.sql:37. | db/terminal_pickup_v1.sql:37 |
| V335 | `policy` | shared-vocabulary | Limits as executable rules evaluated per action, not documented intentions | docs/VOCABULARY.md §3 row 56 anchor `policy.json`; docs/GLOSSARY.md "Policy as code"; data/codebase-inventory-2026-12-21.json vocabulary[13] |
| V336 | `policy state` | shared-vocabulary | Daily spend, failure breaker and cooldown state kept across restarts. | data/codebase-inventory-2026-12-21.json vocabulary[26] |
| V337 | `posted` | status-value | Status value: the row or message was written. | src status/state/outcome literals; db/*.sql check constraints; src/ladders.mjs rungs |
| V338 | `prepared` | event-name | Money event value: calldata was prepared for a send. | src/webhook.ts KEEPER_EVENT_KINDS; deploy/relay/keeper-webhook.js EVENT_KINDS; src/push-lane.ts POOL_EVENTS; scripts/repair.ts MONEY_EVENTS |
| V339 | `prev` | column-name | SQL column name used in the committed schema: keeper.audit_lines text not null check (prev ~ '^[0-9a-f]{64}$') at db/schema.sql:16. | db/schema.sql:16 |
| V340 | `priceImpactBps` | code-identifier | The part of slippage caused by the trade itself moving the pool, in basis points | docs/VOCABULARY.md §1 row 17 anchor `MAX_SLIPPAGE_BPS`; docs/GLOSSARY.md "Slippage / price impact" |
| V341 | `price_source` | column-name | SQL column name used in the committed schema: public.fee_ledger text at db/public-fee-ledger.sql:25. | db/public-fee-ledger.sql:25 |
| V342 | `priorityFee` | code-identifier | The only part of the fee that orders transactions inside one block; the bid | docs/VOCABULARY.md §2 row 37 anchor `src/bidder.ts`; docs/GLOSSARY.md "Gas price / base fee / priority fee" |
| V343 | `profit_raw` | column-name | SQL column name used in the committed schema: keeper.executions numeric(78, 0) at db/schema.sql:31. | db/schema.sql:31 |
| V344 | `project` | column-name | SQL column name used in the committed schema: public.error_log text not null check (length(trim(project)) > 0) at db/error_log_v1.sql:7; public.cell_log text not null at db/error_log_v1.sql:31; public.fee_ledger text not null at db/public-fee-ledger.sql:25; public.shared_project_registry text primary key at db/shared_ledger_v1.sql:17; public.shared_lessons text not null at db/shared_ledger_v1.sql:25; public.shared_rule_citations text not null at db/shared_ledger_v1.sql:55; public.shared_runbook text not null default 'aave-keeper-base' at db/shared_runbook_v1.sql:4. | db/error_log_v1.sql:7, db/error_log_v1.sql:31, db/public-fee-ledger.sql:25, db/shared_ledger_v1.sql:17, db/shared_ledger_v1.sql:25, db/shared_ledger_v1.sql:55 |
| V345 | `proof` | column-name | SQL column name used in the committed schema: public.known_issues text at db/log_accountability_v1.sql:5; public.success_log text not null at db/outcome_logs_v1.sql:4. | db/log_accountability_v1.sql:5, db/outcome_logs_v1.sql:4 |
| V346 | `proposed` | status-value | Tuning or decision status: a change is awaiting review. | src status/state/outcome literals; db/*.sql check constraints; src/ladders.mjs rungs |
| V347 | `proposed_at` | column-name | SQL column name used in the committed schema: keeper.adjustments timestamptz not null default now() at db/schema.sql:109. | db/schema.sql:109 |
| V348 | `protocol fee` | shared-vocabulary | The portion of the bonus retained by the protocol treasury rather than the liquidator. On Aave V3 the liquidator keeps the full configured bonus; on other venues a protocol cut applies. Ignoring it overstates profit. | docs/GLOSSARY.md "Liquidation penalty / protocol fee" |
| V349 | `provider id` | shared-vocabulary | Number 1 to 11 naming the flash lender inside RouteExecutor: 1 Aave, 2 Balancer, 3 Morpho, 4 Uniswap V3, 5 Compound, 6 Euler, 7 Spark, 8 Uniswap V2, 9 Equalizer, 10 Solo (refused), 11 DssFlash. | data/codebase-inventory-2026-12-21.json vocabulary[5] |
| V350 | `public.cell_log` | table-name | Postgres table public.cell_log in db/error_log_v1.sql: columns ts, project, kind, severity, subject, detail, source, read_at_pt, status, signature, solomon_feedback_ref. | db/error_log_v1.sql:31 |
| V351 | `public.error_log` | table-name | Postgres table public.error_log in db/error_log_v1.sql: columns ts, project, kind, severity, subject, detail, source, read_at_pt, status, signature, solomon_feedback_ref. | db/error_log_v1.sql:7 |
| V352 | `public.fee_ledger` | table-name | Postgres table public.fee_ledger in db/public-fee-ledger.sql: columns id, project, chain, kind, tx_hash, trade_hash, native_amount, native_symbol, usd_at_time, price_source, tax_year, deductible, detail, ts. | db/public-fee-ledger.sql:25 |
| V353 | `public.known_issues` | table-name | Postgres table public.known_issues in db/log_accountability_v1.sql: columns signature, source, severity, status, title, detail, first_seen, last_seen, fixed_at, fix_ref, proof, solomon_feedback_ref. | db/log_accountability_v1.sql:5 |
| V354 | `public.money_ledger` | table-name | Postgres table public.money_ledger in db/outcome_logs_v1.sql: columns chain, route, lender, size_usd, gross_usd, fees_usd, gas_usd, net_usd, tx_hash, state, read_at_pt, detail, created_at. | db/outcome_logs_v1.sql:18 |
| V355 | `public.project_events` | table-name | Postgres table public.project_events in db/shared_ledger_v1.sql: columns source_project, kind, payload, ts. | db/shared_ledger_v1.sql:4 |
| V356 | `public.shared_indicators` | table-name | Postgres table public.shared_indicators in db/shared_ledger_v1.sql: columns indicator_key, value, source, read_at_pt, updated_at. | db/shared_ledger_v1.sql:47 |
| V357 | `public.shared_lessons` | table-name | Postgres table public.shared_lessons in db/shared_ledger_v1.sql: columns project, outcome, cause, lesson, payload, source, read_at_pt, ts. | db/shared_ledger_v1.sql:25 |
| V358 | `public.shared_project_registry` | table-name | Postgres table public.shared_project_registry in db/shared_ledger_v1.sql: columns project, role, writes, reads, status. | db/shared_ledger_v1.sql:17 |
| V359 | `public.shared_rule_citations` | table-name | Postgres table public.shared_rule_citations in db/shared_ledger_v1.sql: columns project, rule_key, read_at_pt, action_ref, ts. | db/shared_ledger_v1.sql:55 |
| V360 | `public.shared_rules` | table-name | Postgres table public.shared_rules in db/shared_ledger_v1.sql: columns rule_key, rule, version, cause, lesson, source_event_id, updated_at. | db/shared_ledger_v1.sql:37 |
| V361 | `public.shared_runbook` | table-name | Postgres table public.shared_runbook in db/shared_runbook_v1.sql: columns project, version, section, content, hash, source, read_at_pt, updated_at. | db/shared_runbook_v1.sql:4 |
| V362 | `public.success_log` | table-name | Postgres table public.success_log in db/outcome_logs_v1.sql: columns kind, what, proof, source, read_at_pt, detail, created_at. | db/outcome_logs_v1.sql:4 |
| V363 | `public.terminal_commands` | table-name | Postgres table public.terminal_commands in db/terminal_pickup_v1.sql: columns device, command, note, status, created_at, picked_at, finished_at, exit_code. | db/terminal_pickup_v1.sql:12 |
| V364 | `public.terminal_heartbeats` | table-name | Postgres table public.terminal_heartbeats in db/terminal_pickup_v1.sql: columns device, at, device_block, picked_total. | db/terminal_pickup_v1.sql:37 |
| V365 | `public.terminal_output` | table-name | Postgres table public.terminal_output in db/terminal_pickup_v1.sql: columns command_id, device, exit_code, output, truncated, device_block, started_at, finished_at, duration_ms. | db/terminal_pickup_v1.sql:24 |
| V366 | `public.vp_reports` | table-name | Postgres table public.vp_reports in db/log_accountability_v1.sql: columns report_key, read_at, source, status, open_issues, new_issues, failed_reads, solomon_link, summary. | db/log_accountability_v1.sql:24 |
| V367 | `push lane` | shared-vocabulary | One websocket with five Aave Pool events and a blind rule so a dead socket is never read as a quiet market. | data/codebase-inventory-2026-12-21.json vocabulary[32] |
| V368 | `queued` | status-value | Terminal command status: the command waits for its device. | src status/state/outcome literals; db/*.sql check constraints; src/ladders.mjs rungs |
| V369 | `race_losses` | column-name | SQL column name used in the committed schema: keeper.policy_snapshots integer not null check (race_losses >= 0) at db/schema.sql:76. | db/schema.sql:76 |
| V370 | `rationale` | column-name | SQL column name used in the committed schema: keeper.adjustments text not null check (length(rationale) between 10 and 500) at db/schema.sql:109. | db/schema.sql:109 |
| V371 | `read_at` | column-name | SQL column name used in the committed schema: public.vp_reports timestamptz not null at db/log_accountability_v1.sql:24. | db/log_accountability_v1.sql:24 |
| V372 | `read_at_pt` | column-name | SQL column name used in the committed schema: public.error_log text not null at db/error_log_v1.sql:7; public.cell_log text not null at db/error_log_v1.sql:31; public.success_log text not null at db/outcome_logs_v1.sql:4; public.money_ledger text not null at db/outcome_logs_v1.sql:18; public.shared_lessons text not null at db/shared_ledger_v1.sql:25; public.shared_indicators text not null at db/shared_ledger_v1.sql:47; public.shared_rule_citations text not null at db/shared_ledger_v1.sql:55; public.shared_runbook text not null at db/shared_runbook_v1.sql:4. | db/error_log_v1.sql:7, db/error_log_v1.sql:31, db/outcome_logs_v1.sql:4, db/outcome_logs_v1.sql:18, db/shared_ledger_v1.sql:25, db/shared_ledger_v1.sql:47 |
| V373 | `readiness line` | shared-vocabulary | Exact text READINESS: PASS 40/40 (policy <12 hex>) with nothing after it; the start gate is strict. | data/codebase-inventory-2026-12-21.json vocabulary[23] |
| V374 | `readiness row` | shared-vocabulary | One of 40 PASS/FAIL/SKIP checks printed by preflight; live start requires no FAIL row and the exact PASS 40/40 line. | data/codebase-inventory-2026-12-21.json vocabulary[22] |
| V375 | `reads` | column-name | SQL column name used in the committed schema: public.shared_project_registry text[] not null default '{}' at db/shared_ledger_v1.sql:17. | db/shared_ledger_v1.sql:17 |
| V376 | `realisedUsd` | code-identifier | Settled in cash, from a receipt, not a mark on an open position | docs/VOCABULARY.md §1 row 22 anchor `src/ledger.ts`; docs/GLOSSARY.md "Realised vs unrealised PnL" |
| V377 | `receipt` | shared-vocabulary | The post-inclusion record; `status = success` is the only proof execution happened | docs/VOCABULARY.md §2 row 32 anchor `src/ledger.ts`; docs/GLOSSARY.md "Receipt / status / logs" |
| V378 | `receiveAToken` | code-identifier | The collateral handed to the liquidator; the boolean chooses the underlying asset or the aToken | docs/VOCABULARY.md §1 row 10 anchor `src/executor.ts`; docs/GLOSSARY.md "Collateral seizure / receiveAToken" |
| V379 | `reconcile` | shared-vocabulary | Proving a recorded balance against a chain read at a stated block | docs/VOCABULARY.md §1 row 26 anchor `npm run reconcile`; docs/GLOSSARY.md "Reconciliation" |
| V380 | `reconciled` | shared-vocabulary | Proving a recorded balance against a chain read at a stated block | docs/VOCABULARY.md §1 row 26 anchor `npm run reconcile` |
| V381 | `refused` | status-value | Status value: a guard refused the action. | src status/state/outcome literals; db/*.sql check constraints; src/ladders.mjs rungs |
| V382 | `rejected` | status-value | Decision status: a reviewer refused the item with a written reason. | src status/state/outcome literals; db/*.sql check constraints; src/ladders.mjs rungs |
| V383 | `relay token` | shared-vocabulary | Bearer shared secret between keeper webhook sender and Cloudflare relay route. | data/codebase-inventory-2026-12-21.json vocabulary[37] |
| V384 | `released` | status-value | Status value: a lock or hold was released. | src status/state/outcome literals; db/*.sql check constraints; src/ladders.mjs rungs |
| V385 | `renewed` | status-value | Status value: a lease or approval was renewed. | src status/state/outcome literals; db/*.sql check constraints; src/ladders.mjs rungs |
| V386 | `repaid_usd_today` | column-name | SQL column name used in the committed schema: keeper.policy_snapshots numeric(20, 8) not null check (repaid_usd_today >= 0) at db/schema.sql:76. | db/schema.sql:76 |
| V387 | `report_key` | column-name | SQL column name used in the committed schema: public.vp_reports text not null unique at db/log_accountability_v1.sql:24. | db/log_accountability_v1.sql:24 |
| V388 | `reserve` | shared-vocabulary | One asset market inside the pool: its own interest model, risk parameters and tokens | docs/VOCABULARY.md §1 row 7 anchor `getReservesList()`; docs/GLOSSARY.md "Reserve" |
| V389 | `reserveFactor` | code-identifier | The share of borrower interest routed to the protocol treasury. It reduces supplier yield, not liquidator revenue, and is not part of keeper PnL. | docs/GLOSSARY.md "Reserve factor" |
| V390 | `resolved` | status-value | Findings status: the finding was fixed and closed. | src status/state/outcome literals; db/*.sql check constraints; src/ladders.mjs rungs |
| V391 | `revert` | shared-vocabulary | A transaction that failed, rolled back and still cost gas | docs/VOCABULARY.md §2 row 31 anchor `src/fatal.ts`; docs/GLOSSARY.md "Revert / revert reason / custom error" |
| V392 | `revertReason` | code-identifier | A transaction that failed, rolled back and still cost gas | docs/VOCABULARY.md §2 row 31 anchor `src/fatal.ts`; docs/GLOSSARY.md "Revert / revert reason / custom error" |
| V393 | `reviewed` | status-value | Decision ladder rung: a person or examiner reviewed the pending change. | src status/state/outcome literals; db/*.sql check constraints; src/ladders.mjs rungs |
| V394 | `risk-adjusted` | shared-vocabulary | Return divided by the risk taken to earn it. Two keepers with the same monthly PnL are not equivalent if one required 20× the capital. | docs/GLOSSARY.md "Risk-adjusted return" |
| V395 | `role` | column-name | SQL column name used in the committed schema: public.shared_project_registry text not null at db/shared_ledger_v1.sql:17. | db/shared_ledger_v1.sql:17 |
| V396 | `rollback` | shared-vocabulary | Restoring the previous known-good state. On-chain, transfers are not reversible; rollback applies to *system* state (config, code, caps), which is why code and configuration must be versioned like money. | docs/GLOSSARY.md "Rollback" |
| V397 | `route` | column-name | SQL column name used in the committed schema: public.money_ledger text not null at db/outcome_logs_v1.sql:18. | db/outcome_logs_v1.sql:18 |
| V398 | `rule` | column-name | SQL column name used in the committed schema: public.shared_rules text not null at db/shared_ledger_v1.sql:37. | db/shared_ledger_v1.sql:37 |
| V399 | `rule_key` | column-name | SQL column name used in the committed schema: public.shared_rules text primary key at db/shared_ledger_v1.sql:37; public.shared_rule_citations text not null references public.shared_rules(rule_key) at db/shared_ledger_v1.sql:55. | db/shared_ledger_v1.sql:37, db/shared_ledger_v1.sql:55 |
| V400 | `running` | status-value | Status value: the command or process is running. | src status/state/outcome literals; db/*.sql check constraints; src/ladders.mjs rungs |
| V401 | `scaledBalance` | code-identifier | Storage amount times the index; the product is what is owed, the raw slot is not | docs/VOCABULARY.md §1 row 3 anchor `getUserReserveData`; docs/GLOSSARY.md "Scaled balance / index" |
| V402 | `seal` | shared-vocabulary | The recorded hashes of the tree; verifying recomputes them, and a mismatch is a hard failure | docs/VOCABULARY.md §3 row 58 anchor `data/api-map.json` |
| V403 | `searcher` | shared-vocabulary | An actor that competes for that value; this system is one when it sends | docs/VOCABULARY.md §2 row 40 anchor `docs/FRONT-RUNNING.md`; docs/GLOSSARY.md "MEV / searcher / frontrun / backrun / sandwich" |
| V404 | `section` | column-name | SQL column name used in the committed schema: public.shared_runbook text not null at db/shared_runbook_v1.sql:4. | db/shared_runbook_v1.sql:4 |
| V405 | `seen` | status-value | Error log status: a person saw the row. | src status/state/outcome literals; db/*.sql check constraints; src/ladders.mjs rungs |
| V406 | `segregation` | shared-vocabulary | No single actor both initiates and approves a movement of funds | docs/VOCABULARY.md §3 row 55 anchor `docs/MONEY-HANDLING-STANDARD.md`; docs/GLOSSARY.md "Segregation of duties" |
| V407 | `seized` | shared-vocabulary | The collateral handed to the liquidator; the boolean chooses the underlying asset or the aToken | docs/VOCABULARY.md §1 row 10 anchor `src/executor.ts`; docs/GLOSSARY.md "Collateral seizure / receiveAToken" |
| V408 | `self-repair` | shared-vocabulary | Five rules that watch the keeper health and act only with named evidence and off switches. | data/codebase-inventory-2026-12-21.json vocabulary[33] |
| V409 | `send` | shared-vocabulary | One transaction the keeper signs; an attempt that never got a hash is not a send | docs/VOCABULARY.md §2 row 29 anchor `src/execute.ts` |
| V410 | `send_refused` | event-name | Webhook event: the keeper refused a send before signing. | src/webhook.ts KEEPER_EVENT_KINDS; deploy/relay/keeper-webhook.js EVENT_KINDS; src/push-lane.ts POOL_EVENTS; scripts/repair.ts MONEY_EVENTS |
| V411 | `sent` | status-value | Status value: the action was sent to the network. | src status/state/outcome literals; db/*.sql check constraints; src/ladders.mjs rungs |
| V412 | `seq` | column-name | SQL column name used in the committed schema: keeper.audit_lines bigint primary key at db/schema.sql:16; keeper.executions bigint not null references keeper.audit_lines (seq) on delete restrict at db/schema.sql:31. | db/schema.sql:16, db/schema.sql:31 |
| V413 | `settled` | shared-vocabulary | Receipt exists, `status` is `success`, and its block is known | docs/VOCABULARY.md §2 row 33 anchor `docs/VOCABULARY.md` §3 |
| V414 | `severity` | column-name | SQL column name used in the committed schema: public.error_log text not null check (severity in ('info', 'warn', 'error', 'critical')) at db/error_log_v1.sql:7; public.cell_log text not null check (severity in ('info', 'warn', 'error', 'critical')) at db/error_log_v1.sql:31; public.known_issues text not null check (severity in ('info', 'warn', 'error', 'critical')) at db/log_accountability_v1.sql:5; keeper.findings text not null check (severity in ('info', 'warn', 'error', 'critical')) at db/schema.sql:93. | db/error_log_v1.sql:7, db/error_log_v1.sql:31, db/log_accountability_v1.sql:5, db/schema.sql:93 |
| V415 | `sha256` | column-name | SQL column name used in the committed schema: keeper.audit_archives text not null unique check (sha256 ~ '^[0-9a-f]{64}$') at db/schema.sql:59. | db/schema.sql:59 |
| V416 | `signature` | column-name | SQL column name used in the committed schema: public.error_log text not null at db/error_log_v1.sql:7; public.cell_log text not null at db/error_log_v1.sql:31; public.known_issues text not null unique at db/log_accountability_v1.sql:5. | db/error_log_v1.sql:7, db/error_log_v1.sql:31, db/log_accountability_v1.sql:5 |
| V417 | `signer` | shared-vocabulary | The key that authorises value movement. A signer in a process environment variable is a development posture; production requires a hardware or managed key with an auditable access policy. | docs/GLOSSARY.md "Signer / HSM / KMS" |
| V418 | `silentFailure` | code-identifier | A failure that looks like success; the canonical case is an RPC outage reading as "0 liquidatable" | docs/VOCABULARY.md §3 row 49 anchor `docs/STRICT.md`; docs/GLOSSARY.md "Silent failure" |
| V419 | `simulation` | shared-vocabulary | Running the call against current state without publishing it | docs/VOCABULARY.md §2 row 30 anchor `src/executor.ts`; docs/GLOSSARY.md "Transaction simulation" |
| V420 | `size_usd` | column-name | SQL column name used in the committed schema: public.money_ledger numeric(20,6) not null check (size_usd >= 0) at db/outcome_logs_v1.sql:18. | db/outcome_logs_v1.sql:18 |
| V421 | `skipped` | status-value | Status value: the step did not run. | src status/state/outcome literals; db/*.sql check constraints; src/ladders.mjs rungs |
| V422 | `slippageBps` | code-identifier | Loss between the expected and realised execution price, in basis points, from the trade's own market | docs/VOCABULARY.md §1 row 16 anchor `SLIPPAGE_BPS`; docs/GLOSSARY.md "Slippage / price impact" |
| V423 | `solomon_feedback_ref` | column-name | SQL column name used in the committed schema: public.error_log text at db/error_log_v1.sql:7; public.cell_log text at db/error_log_v1.sql:31; public.known_issues text at db/log_accountability_v1.sql:5. | db/error_log_v1.sql:7, db/error_log_v1.sql:31, db/log_accountability_v1.sql:5 |
| V424 | `solomon_link` | column-name | SQL column name used in the committed schema: public.vp_reports jsonb not null default '{}'::jsonb at db/log_accountability_v1.sql:24. | db/log_accountability_v1.sql:24 |
| V425 | `solomon_review` | status-value | Ladder rung and end state: the item reached the Solomon review step. | src status/state/outcome literals; db/*.sql check constraints; src/ladders.mjs rungs |
| V426 | `source` | column-name | SQL column name used in the committed schema: public.error_log text not null check (length(trim(source)) > 0) at db/error_log_v1.sql:7; public.cell_log text not null at db/error_log_v1.sql:31; public.known_issues text not null at db/log_accountability_v1.sql:5; public.vp_reports text not null at db/log_accountability_v1.sql:24; public.success_log text not null at db/outcome_logs_v1.sql:4; keeper.adjustments text not null check (source in ('monitor', 'ai', 'operator')) at db/schema.sql:109; public.shared_lessons text not null at db/shared_ledger_v1.sql:25; public.shared_indicators text not null at db/shared_ledger_v1.sql:47; and 1 more declarations. | db/error_log_v1.sql:7, db/error_log_v1.sql:31, db/log_accountability_v1.sql:5, db/log_accountability_v1.sql:24, db/outcome_logs_v1.sql:4, db/schema.sql:109 |
| V427 | `source_event_id` | column-name | SQL column name used in the committed schema: public.shared_rules bigint at db/shared_ledger_v1.sql:37. | db/shared_ledger_v1.sql:37 |
| V428 | `source_project` | column-name | SQL column name used in the committed schema: public.project_events text not null at db/shared_ledger_v1.sql:4. | db/shared_ledger_v1.sql:4 |
| V429 | `stale` | status-value | Status value: the read or value is older than its freshness limit. | src status/state/outcome literals; db/*.sql check constraints; src/ladders.mjs rungs |
| V430 | `stale-venue` | status-value | Spread state: the venue spread has not updated inside its limit. | src status/state/outcome literals; db/*.sql check constraints; src/ladders.mjs rungs |
| V431 | `started_at` | column-name | SQL column name used in the committed schema: public.terminal_output timestamptz not null at db/terminal_pickup_v1.sql:24. | db/terminal_pickup_v1.sql:24 |
| V432 | `state` | column-name | SQL column name used in the committed schema: public.money_ledger text not null check (state in ('expected', 'pending', 'confirmed', 'failed')) at db/outcome_logs_v1.sql:18. | db/outcome_logs_v1.sql:18 |
| V433 | `status` | column-name | SQL column name used in the committed schema: public.error_log text not null default 'new' check (status in ('new', 'seen', 'closed')) at db/error_log_v1.sql:7; public.cell_log text not null default 'new' at db/error_log_v1.sql:31; public.known_issues text not null default 'open' check (status in ('open', 'fixing', 'fixed', 'verified')) at db/log_accountability_v1.sql:5; public.vp_reports text not null check (status in ('PASS', 'FAILED')) at db/log_accountability_v1.sql:24; keeper.findings text not null default 'open' check (status in ('open', 'acknowledged', 'resolved')) at db/schema.sql:93; keeper.adjustments text not null default 'proposed' check (status in ('proposed', 'approved', 'rejected', 'applied')) at db/schema.sql:109; public.shared_project_registry text not null check (status in ('LIVE', 'PARTIAL', 'NOT BUILT', 'FAILED')) at db/shared_ledger_v1.sql:17; public.terminal_commands text not null default 'queued' check (status in ('queued','running','done','refused','timeout','failed')) at db/terminal_pickup_v1.sql:12. | db/error_log_v1.sql:7, db/error_log_v1.sql:31, db/log_accountability_v1.sql:5, db/log_accountability_v1.sql:24, db/schema.sql:93, db/schema.sql:109 |
| V434 | `subject` | column-name | SQL column name used in the committed schema: public.error_log text not null check (length(trim(subject)) > 0) at db/error_log_v1.sql:7; public.cell_log text not null at db/error_log_v1.sql:31; keeper.findings text not null check (length(subject) between 1 and 120) at db/schema.sql:93. | db/error_log_v1.sql:7, db/error_log_v1.sql:31, db/schema.sql:93 |
| V435 | `success` | status-value | Status value: the transaction receipt reports success. | src status/state/outcome literals; db/*.sql check constraints; src/ladders.mjs rungs |
| V436 | `summary` | column-name | SQL column name used in the committed schema: public.vp_reports jsonb not null default '{}'::jsonb at db/log_accountability_v1.sql:24. | db/log_accountability_v1.sql:24 |
| V437 | `swap pause` | shared-vocabulary | Brake file state/swap-pause.json; while present the keeper selects no route and takes no loan. | data/codebase-inventory-2026-12-21.json vocabulary[34] |
| V438 | `swapTargetAllowed` | code-identifier | Owner-set list of contracts the swap may call (the router is seeded allowed). | data/codebase-inventory-2026-12-21.json vocabulary[20] |
| V439 | `tax_year` | column-name | SQL column name used in the committed schema: public.fee_ledger integer at db/public-fee-ledger.sql:25. | db/public-fee-ledger.sql:25 |
| V440 | `timeout` | status-value | Status value: the wait limit expired and the action is treated as failed. | src status/state/outcome literals; db/*.sql check constraints; src/ladders.mjs rungs |
| V441 | `timeoutMs` | code-identifier | The maximum wait before a dependency is treated as failed | docs/VOCABULARY.md §3 row 52 anchor `src/rpc-pool.ts`; docs/GLOSSARY.md "Timeout" |
| V442 | `tip shelf` | shared-vocabulary | Priority fee bidding computed from a 20-block fee history shelf plus policy and balance caps. | data/codebase-inventory-2026-12-21.json vocabulary[25] |
| V443 | `title` | column-name | SQL column name used in the committed schema: public.known_issues text not null at db/log_accountability_v1.sql:5. | db/log_accountability_v1.sql:5 |
| V444 | `to_value` | column-name | SQL column name used in the committed schema: keeper.adjustments numeric not null at db/schema.sql:109. | db/schema.sql:109 |
| V445 | `topic0` | shared-vocabulary | Logs are the chain's write-only audit trail. `topic0` identifies the event signature; indexed parameters are filtered directly in the request, non-indexed ones must be decoded from data. Borrower discovery depends on the `Borrow` event's indexed `onBehalfOf`. *(this system: `src/abi.ts`, `src/borrowers.ts`.)* | docs/GLOSSARY.md "Event log / topic0 / indexed parameter" |
| V446 | `trade_hash` | column-name | SQL column name used in the committed schema: public.fee_ledger text at db/public-fee-ledger.sql:25. | db/public-fee-ledger.sql:25 |
| V447 | `trigger` | shared-vocabulary | One of four head triggers: socket head, multicall read, oracle move, rival liquidation. | data/codebase-inventory-2026-12-21.json vocabulary[31] |
| V448 | `truncated` | column-name | SQL column name used in the committed schema: public.terminal_output boolean not null default false at db/terminal_pickup_v1.sql:24. | db/terminal_pickup_v1.sql:24 |
| V449 | `ts` | column-name | SQL column name used in the committed schema: public.error_log timestamptz not null default now() at db/error_log_v1.sql:7; public.cell_log timestamptz not null default now() at db/error_log_v1.sql:31; public.fee_ledger timestamptz not null default now() at db/public-fee-ledger.sql:25; keeper.audit_lines timestamptz not null at db/schema.sql:16; keeper.executions timestamptz not null at db/schema.sql:31; public.project_events timestamptz not null default now() at db/shared_ledger_v1.sql:4; public.shared_lessons timestamptz not null default now() at db/shared_ledger_v1.sql:25; public.shared_rule_citations timestamptz not null default now() at db/shared_ledger_v1.sql:55. | db/error_log_v1.sql:7, db/error_log_v1.sql:31, db/public-fee-ledger.sql:25, db/schema.sql:16, db/schema.sql:31, db/shared_ledger_v1.sql:4 |
| V450 | `tx_hash` | column-name | SQL column name used in the committed schema: public.money_ledger text not null at db/outcome_logs_v1.sql:18; public.fee_ledger text at db/public-fee-ledger.sql:25; keeper.executions text primary key check (tx_hash ~ '^0x[0-9a-f]{64}$') at db/schema.sql:31. | db/outcome_logs_v1.sql:18, db/public-fee-ledger.sql:25, db/schema.sql:31 |
| V451 | `unconfirmed` | status-value | Status value: the transaction or result is not yet confirmed. | src status/state/outcome literals; db/*.sql check constraints; src/ladders.mjs rungs |
| V452 | `unrealisedUsd` | code-identifier | A mark on a position that is still open; not banked | docs/VOCABULARY.md §1 row 23 anchor `src/roll.ts`; docs/GLOSSARY.md "Realised vs unrealised PnL" |
| V453 | `updated_at` | column-name | SQL column name used in the committed schema: keeper.ingest_cursor timestamptz not null default now() at db/schema.sql:49; public.shared_rules timestamptz not null default now() at db/shared_ledger_v1.sql:37; public.shared_indicators timestamptz not null default now() at db/shared_ledger_v1.sql:47; public.shared_runbook timestamptz not null default now() at db/shared_runbook_v1.sql:4. | db/schema.sql:49, db/shared_ledger_v1.sql:37, db/shared_ledger_v1.sql:47, db/shared_runbook_v1.sql:4 |
| V454 | `usd_at_time` | column-name | SQL column name used in the committed schema: public.fee_ledger numeric at db/public-fee-ledger.sql:25. | db/public-fee-ledger.sql:25 |
| V455 | `value` | column-name | SQL column name used in the committed schema: public.shared_indicators jsonb not null at db/shared_ledger_v1.sql:47. | db/shared_ledger_v1.sql:47 |
| V456 | `verified` | status-value | Accountability status: a second check confirmed the fix. | src status/state/outcome literals; db/*.sql check constraints; src/ladders.mjs rungs |
| V457 | `version` | column-name | SQL column name used in the committed schema: public.shared_rules integer not null default 1 at db/shared_ledger_v1.sql:37; public.shared_runbook text not null at db/shared_runbook_v1.sql:4. | db/shared_ledger_v1.sql:37, db/shared_runbook_v1.sql:4 |
| V458 | `void` | status-value | Ledger kind or status value: the entry was cancelled and carries no value. | src status/state/outcome literals; db/*.sql check constraints; src/ladders.mjs rungs |
| V459 | `warming` | status-value | Spread state: too few samples exist to measure the venue spread. | src status/state/outcome literals; db/*.sql check constraints; src/ladders.mjs rungs |
| V460 | `warn` | log-level | Log severity: a non-fatal condition that needs attention. | src/loop.ts LoopSeverity; src/ladders.mjs; db/error_log_v1.sql severity check; log level literals in src/ |
| V461 | `watchlist` | shared-vocabulary | Tracked borrower accounts; hot means near the liquidation line (HOT_HEALTH_FACTOR default 1.05). | data/codebase-inventory-2026-12-21.json vocabulary[30] |
| V462 | `what` | column-name | SQL column name used in the committed schema: public.success_log text not null at db/outcome_logs_v1.sql:4. | db/outcome_logs_v1.sql:4 |
| V463 | `win` | status-value | Outcome ladder value: a recorded success. | src status/state/outcome literals; db/*.sql check constraints; src/ladders.mjs rungs |
| V464 | `workingCapitalUsd` | code-identifier | Funds the keeper must already hold to repay debt; the binding constraint on size | docs/VOCABULARY.md §1 row 27 anchor `policy.json`; docs/GLOSSARY.md "Working capital" |
| V465 | `writes` | column-name | SQL column name used in the committed schema: public.shared_project_registry text[] not null default '{}' at db/shared_ledger_v1.sql:17. | db/shared_ledger_v1.sql:17 |
| V466 | `written` | status-value | Status value: the record or file was written. | src status/state/outcome literals; db/*.sql check constraints; src/ladders.mjs rungs |
| V467 | `check:vocabulary` | gate-code | npm script that runs the vocabulary canon check: fails on an undefined used term, an unused definition or an out-of-date occurrence line; prints the term count and each orphan. | package.json scripts |
| V468 | `PLANNED` | status-value | Solana liquidation plan status: the instruction order and repayment amount are planned and checked, not signed or sent. | src/solana-liquidation.ts |
| V469 | `REFUSED_TICK_CROSSING` | status-value | Arbitrage size status: the optimal size crosses an initialized tick on a swap leg, so the size is refused and not used. | scripts/arbitrage-scan.ts |
| V470 | `check:complete` | gate-code | npm script that runs the completion check: fails when a done claim still lists a doable open item or the rule text is missing. | package.json scripts |
| V471 | `check:matrix` | gate-code | npm script that runs the lender and chain coverage matrix drift check: fails when a provider id, chain config, code anchor, test, policy value, read time or generated table disagrees. | package.json scripts |
| V472 | `RpcDeathLoopError` | error-kind | Error class thrown when an RPC host fallback repeats a failed host or bounces and the death-loop detector stops the router. | src/chain.ts |
| V473 | `check:dive` | gate-code | npm script that runs the offline Aave V3 dive board checks: trigger math, LPS bps, token decimals, zero-debt listing, failed-read handling and gap marks. | package.json scripts |
| V474 | `NO_SOURCE` | status-value | Dive board oracle feed status value: the Aave oracle source is the zero address, so no source exists. | src/dive-board.mjs; scripts/dive-board.mjs; scripts/dive-board-check.mjs |
| V475 | `NOT_AGGREGATOR` | status-value | Dive board oracle feed status value: latestRoundData reverted, so the source is an exchange-rate adapter, not a Chainlink AggregatorV3 feed. | src/dive-board.mjs; scripts/dive-board.mjs; scripts/dive-board-check.mjs |
| V476 | `PENDING` | status-value | Dive board oracle feed status value: the source address resolved and its Chainlink round is queued for reading. | src/dive-board.mjs; scripts/dive-board.mjs; scripts/dive-board-check.mjs |
| V477 | `with-debt` | status-value | Dive board account status value: the account has debt above zero and is evaluated for liquidation. | src/dive-board.mjs; scripts/dive-board.mjs; scripts/dive-board-check.mjs |
| V478 | `zero-debt` | status-value | Dive board account status value: the account has no debt and stays listed, never dropped. | src/dive-board.mjs; scripts/dive-board.mjs; scripts/dive-board-check.mjs |
| V479 | `check:site` | gate-code | Gate command check:site: node scripts/docs-site-check.mjs. | package.json scripts.check:site |
| V480 | `alert` | log-level | Log level used by the opportunity radar for an actionable alert record. | src/opportunity-radar.ts |
| V481 | `near_miss` | log-level | Log level used by the opportunity radar for a near-miss record. | scripts/opportunity-radar.ts |
| V482 | `NOT_WIRED` | status-value | Radar venue status value: the venue is known but no live quote or integration is wired. | scripts/opportunity-radar.ts |
| V483 | `NOT_FALLING` | status-value | Radar gap trend status value: the gap is not moving toward the trigger. | src/opportunity-radar.ts |
| V484 | `check:definitions` | gate-code | The definition workflow and schema coverage gate: fails when a workflow, schema or GitHub workflow entry has no doc section, guard test or documented SQL object. | package.json scripts.check:definitions |
| V485 | `check:rate-budget` | gate-code | The shared rate budget gate: validates the host limit table, planned schedule, headroom and radar cost offline and fails on any mismatch or guessed missing limit. | package.json scripts.check:rate-budget |
| V486 | `check:self-maintain` | gate-code | The self-maintain gate: validates job homes, npm scripts, required docs, status page headings and margins and heartbeat windows offline. | package.json scripts.check:self-maintain |
| V487 | `LIMIT_FAILED` | status-value | Rate budget display status for a host whose documented numeric limit is FAILED, so no call is sent and the budget is zero. | scripts/rate-budget.ts |
| V488 | `arbitrage` | shared-vocabulary | A same-transaction, same-chain round trip funded by a flash loan that buys and sells the same or a provably equivalent asset across venues and has net strictly above zero after all eight required cost terms; cross-chain moves, overnight inventory, liquidation bonuses and unpriced legs are not arbitrage. | docs/VOCABULARY.md row 61 anchor `docs/definitions/arbitrage.md`; docs/GLOSSARY.md "Arbitrage" |
| V489 | `priceDiscrepancyBps` | shared-vocabulary | The difference in basis points between the highest and lowest live same-chain venue price for one canonical pair, before any fee or cost; a discrepancy alone is not profit. | docs/VOCABULARY.md row 62 anchor `src/arb-heartbeat.ts`; docs/GLOSSARY.md "Price discrepancy" |
| V490 | `arbHeartbeat` | shared-vocabulary | One all-venue, all-pair, all-chain price probe at a pinned block or slot that returns every price and compares every same-chain pair; a failed read is FAILED and never zero. | docs/VOCABULARY.md row 63 anchor `src/arb-heartbeat.ts`; docs/GLOSSARY.md "Price heartbeat" |
| V491 | `venue` | shared-vocabulary | One quotable pool or aggregator on one chain with its quoter, pool address and measured fee, named by a stable `venueId`. | docs/VOCABULARY.md row 64 anchor `src/arbitrage.ts`; docs/GLOSSARY.md "Venue" |
| V492 | `executableRoute` | shared-vocabulary | A same-chain two-leg route whose both legs the canonical FlashLiquidator.execute(Route) accepts (same router and factory, both pools allowlisted); a quote-only pair is not an executable route. | docs/VOCABULARY.md row 65 anchor `contracts/FlashLiquidator.sol`; docs/GLOSSARY.md "Executable route" |
| V493 | `CANDIDATE_NOT_PROVEN` | status-value | A same-chain token cycle found from configured pairs that still needs a quote on every leg and an eight-term net above zero before it is an opportunity; candidate only. | scripts/arb-heartbeat.ts; src/block-heartbeat.ts |
| V494 | `INSUFFICIENT_VENUES` | status-value | Heartbeat route status for a pair with fewer than two quotable venues, so no price gap is computed and no profit is claimed. | src/arb-heartbeat.ts |
| V495 | `PROFITABLE` | status-value | Heartbeat route status for a quoted route whose net after all eight required cost terms is strictly above zero; the plan stays unsigned. | src/arb-heartbeat.ts |
| V496 | `check:agent-fleet` | gate-code | npm script that runs the read-only agent fleet check: eight agents, all-open queues, webhook wiring, store validity and no stale open message. | package.json scripts |
| V497 | `KNOWN` | status-value | Fee basis status value: the lender document or live read states the numeric fee. | src/revert-taxonomy.ts feeBasis; data/flash-lender-charts.json |
| V498 | `check:flash-charts` | gate-code | npm script that checks the 18 flash-lender chart rows, UNKNOWN fee refusals, combine rules, source URLs, California read times, canon claims and generated page. | package.json scripts |
| V499 | `alive` | status-value | Runner health status value: window net is positive, losses stay below the hurting share and the wallet can pay gas for one more attempt. | src/runner-health.ts; docs/REVERT-TAXONOMY.md |
| V500 | `hurting` | status-value | Runner health status value: window net is not positive or losses reach the hurting share, while the wallet can still pay gas. | src/runner-health.ts; docs/REVERT-TAXONOMY.md |
| V501 | `dead` | status-value | Runner health status value: wallet is zero or cannot pay gas for one more attempt; the runner stops and reports to Chenzo. | src/runner-health.ts; docs/REVERT-TAXONOMY.md |
| V502 | `CONNECTED_AGENT_ONLY` | status-value | Integration status value: connected to the agent account and usable through agent tools only; no keeper runtime key or code. | src/integrations.ts |
| V503 | `CONNECTED_AND_USED` | status-value | Integration status value: connected and already used by keeper code for read-only proof. | src/integrations.ts |
| V504 | `CONNECTED_NEEDS_KEY` | status-value | Integration status value: connected and coded, but the required env name is absent so the call refuses loudly. | src/integrations.ts |
| V505 | `CONNECTED_NEW_CLIENT` | status-value | Integration status value: connected and a read-only client was wired in m377. | src/integrations.ts |
| V506 | `DEAD_REFUSED` | status-value | Integration status value: connected but the key was refused in the 2026-12-23 live test; no key value is read. | src/integrations.ts |
| V507 | `NOT_CONNECTED` | status-value | Integration status value: the service is not in the connected list and has no code, account or env name. | src/integrations.ts |
| V511 | `READ` | status-value | Scout radar documentation status value: the official docs URL was read and logged with its California read time. | src/scout-radar.ts; docs/research/arbitrage-scout-docs-2026-12-29.md |
| V512 | `NO_FLASH_ID` | status-value | Scout radar gap status value: no flash provider id exists for this venue and none is invented. | src/scout-radar.ts; docs/research/arbitrage-scout-docs-2026-12-29.md |
| V513 | `WIRED` | status-value | Scout radar API status value: the explorer or API client or route is written in the codebase. | src/scout-radar.ts; docs/research/arbitrage-scout-docs-2026-12-29.md |
| V514 | `NEEDS_KEY` | status-value | Scout radar API status value: the client or feed is coded and refuses loudly until its named env key is set. | src/scout-radar.ts; docs/research/arbitrage-scout-docs-2026-12-29.md |
| V515 | `MEASURED` | status-value | Per-chain playbook net status: the venue matrix measured a finite net for this chain and size. | src/arbitrage-playbooks.ts; docs/CHAIN-PLAYBOOKS.md |
| V516 | `OUTSIDE_SCANNER` | status-value | Per-chain playbook status: the chain is outside the four-chain scanner and has no measured net. | src/arbitrage-playbooks.ts; docs/CHAIN-PLAYBOOKS.md |
| V517 | `check:living` | gate-code | npm script that runs the read-only living-docs drift check and exits 1 on drift, stale edition marker, missing purpose line or missing doc. | package.json scripts |
| V518 | `living:gen` | gate-code | npm script that regenerates every file under docs/living/ and refreshes the commit, date and edition header. | package.json scripts |
| V519 | `living:check` | gate-code | npm script that runs the read-only living-docs check without writing. | package.json scripts |

## 2. Policies

**What this means:** These are the rules the system must obey and the checks that enforce each rule. A rule without a source or enforcement file would fail the living check.

Policy file: `policy.json` (28 keys). Control file: `controls.json` version 1 (70 controls).

| Policy key | Value | Source |
| --- | --- | --- |
| `allowedCollateralAssets` | [] | `policy.json` key `allowedCollateralAssets` |
| `allowedDebtAssets` | [] | `policy.json` key `allowedDebtAssets` |
| `blockSanctionedBorrowers` | true | `policy.json` key `blockSanctionedBorrowers` |
| `bundleAboveNetUsd` | 1000 | `policy.json` key `bundleAboveNetUsd` |
| `cooldownMs` | 1000 | `policy.json` key `cooldownMs` |
| `maxConsecutiveFailures` | 3 | `policy.json` key `maxConsecutiveFailures` |
| `maxDailyGasUsd` | 1000 | `policy.json` key `maxDailyGasUsd` |
| `maxDailyRepayUsd` | 25000000 | `policy.json` key `maxDailyRepayUsd` |
| `maxDebtToCoverUsd` | 5000000 | `policy.json` key `maxDebtToCoverUsd` |
| `maxFlashFeeBps` | 10 | `policy.json` key `maxFlashFeeBps` |
| `maxGasPriceGwei` | 50 | `policy.json` key `maxGasPriceGwei` |
| `maxGasUsd` | 300 | `policy.json` key `maxGasUsd` |
| `maxHealthFactor` | 1 | `policy.json` key `maxHealthFactor` |
| `maxPriorityFeeGwei` | 15 | `policy.json` key `maxPriorityFeeGwei` |
| `maxSliceDefaultUnits` | 1000000 | `policy.json` key `maxSliceDefaultUnits` |
| `maxSliceWeethUnits` | 2000 | `policy.json` key `maxSliceWeethUnits` |
| `maxSliceWethUnits` | 4000 | `policy.json` key `maxSliceWethUnits` |
| `maxSlippageBps` | 100 | `policy.json` key `maxSlippageBps` |
| `maxTipShareBps` | 8000 | `policy.json` key `maxTipShareBps` |
| `minBonusBps` | 300 | `policy.json` key `minBonusBps` |
| `minHealthFactor` | 0.5 | `policy.json` key `minHealthFactor` |
| `minProfitOverGasUsd` | 0 | `policy.json` key `minProfitOverGasUsd` |
| `requireFlashFunding` | true | `policy.json` key `requireFlashFunding` |
| `requireOperatorSeparation` | true | `policy.json` key `requireOperatorSeparation` |
| `requirePayoutVerification` | true | `policy.json` key `requirePayoutVerification` |
| `tipEscalationStepBps` | 2000 | `policy.json` key `tipEscalationStepBps` |
| `tipShareBps` | 2000 | `policy.json` key `tipShareBps` |
| `version` | 2 | `policy.json` key `version` |

| Control | Rule | Source | Enforced in |
| --- | --- | --- | --- |
| P-01 | A single repayment may not exceed maxDebtToCoverUsd. | `controls.json` row P-01 (1) | src/policy.ts:rule: 'maxDebtToCoverUsd' |
| P-02 | Cumulative repayment per UTC day may not exceed maxDailyRepayUsd. | `controls.json` row P-02 (1) | src/policy.ts:rule: 'maxDailyRepayUsd' |
| P-03 | Cumulative worst-case gas per UTC day may not exceed maxDailyGasUsd. | `controls.json` row P-03 (1) | src/policy.ts:rule: 'maxDailyGasUsd' |
| P-04 | A trade whose net after gas is below gas cost plus minProfitOverGasUsd is refused. | `controls.json` row P-04 (1) | src/policy.ts:MIN_PROFIT_OVER_GAS_RULE |
| P-05 | Gas above maxGasPriceGwei is refused even when the trade is profitable. | `controls.json` row P-05 (1) | src/policy.ts:rule: 'maxGasPriceGwei' |
| P-06 | The priority fee bid is cut to maxPriorityFeeGwei before signing. | `controls.json` row P-06 (1) | src/gas-bid.ts:maxPriorityFeeGwei |
| P-07 | Only positions at or below maxHealthFactor are acted on. | `controls.json` row P-07 (1) | src/policy.ts:rule: 'maxHealthFactor' |
| P-08 | A health factor below minHealthFactor is treated as suspect data, not an opportunity. | `controls.json` row P-08 (1) | src/policy.ts:rule: 'minHealthFactor' |
| P-09 | Slippage above maxSlippageBps is refused. | `controls.json` row P-09 (1) | src/policy.ts:rule: 'maxSlippageBps' |
| P-10 | A collateral bonus below minBonusBps is refused. | `controls.json` row P-10 (1) | src/policy.ts:rule: 'minBonusBps' |
| P-11 | Estimated gas above maxGasUsd is refused. | `controls.json` row P-11 (1) | src/policy.ts:rule: 'maxGasUsd' |
| P-12 | The initial tip is tipShareBps of the profit headroom, never the whole trade. | `controls.json` row P-12 (2) | src/keeper.ts:tipShareBps |
| P-13 | Escalation stops at maxTipShareBps, so a bidding war cannot spend the floor. | `controls.json` row P-13 (2) | src/keeper.ts:maxTipShareBps |
| P-14 | A lost race adds only tipEscalationStepBps to the tip share. | `controls.json` row P-14 (2) | src/keeper.ts:tipEscalationStepBps |
| P-15 | A flash fee above maxFlashFeeBps fails payout verification. | `controls.json` row P-15 (1) | src/payout.ts:maxFlashFeeBps |
| P-16 | Payouts are reconciled against the contract's own owner(), so a separated operator is never mistaken for the payee; with requirePayoutVerification on a structural anomaly (missing event, over-requested debt, fee above cap) is an execution fault, while a shortfall only alerts. | `controls.json` row P-16 (2) | src/keeper.ts:requirePayoutVerification |
| P-17 | A sanctioned borrower is refused, and a missing list fails closed. | `controls.json` row P-17 (1) | src/policy.ts:rule: 'sanctionsUnavailable' |
| P-18 | maxConsecutiveFailures execution faults halt the keeper and persist. | `controls.json` row P-18 (2) | src/policy.ts:consecutiveFailures >= policy.maxConsecutiveFailures |
| P-19 | Sends are spaced by at least cooldownMs. | `controls.json` row P-19 (2) | src/policy.ts:rule: 'cooldownMs' |
| P-20 | A debt asset outside allowedDebtAssets is refused. | `controls.json` row P-20 (1) | src/policy.ts:rule: 'debtAssetNotAllowed' |
| P-21 | A collateral asset outside allowedCollateralAssets is refused. | `controls.json` row P-21 (1) | src/policy.ts:rule: 'collateralNotAllowed' |
| P-22 | Live mode refuses direct funding while requireFlashFunding is on. | `controls.json` row P-22 (1) | src/policy.ts:rule: 'requireFlashFunding' |
| P-23 | Live signing requires the operator key and an owner at a different address. | `controls.json` row P-23 (0) | src/signer.ts:requireOperatorSeparation |
| P-24 | The policy file version and every parameter are validated; nothing defaults. | `controls.json` row P-24 (1) | src/policy.ts:readNumber(source, 'version' |
| K-01 | One role has exactly one signing source; a raw key plus a keystore is refused. | `controls.json` row K-01 (0) | src/signer.ts:two signing sources is ambiguous |
| K-02 | A keystore or password file readable by another local user is refused. | `controls.json` row K-02 (0) | src/signer.ts:assertOwnerOnly |
| K-03 | A keystore is opened only with the right password; the MAC is checked before use. | `controls.json` row K-03 (0) | src/signer.ts:MAC mismatch |
| K-04 | A keystore whose declared address differs from the decrypted key is refused. | `controls.json` row K-04 (0) | src/signer.ts:declares address |
| K-05 | The keeper key must be OPERATOR_ADDRESS before a wallet is built. | `controls.json` row K-05 (0) | src/signer.ts:attachKeeperSigner |
| K-06 | Startup refuses a live signer that is not the configured operator. | `controls.json` row K-06 (2) | src/index.ts:assessLiveSigner |
| K-07 | A deploy that would put the hot key in charge is refused before any transaction is built: OWNER_ADDRESS or OPERATOR_ADDRESS unset, the two naming one address, or keeper key material named as the owner; after mining, owner() and operator() are read back and must equal the two addresses exactly. | `controls.json` row K-07 (0) | src/deploy-roles.ts:keeper key material |
| K-08 | The deploy refuses an RPC that does not answer as the CHAIN_ID it was asked for. | `controls.json` row K-08 (0) | src/chains.ts:refusing to deploy: the RPC answers as chain |
| K-09 | After mining, owner, vault, pool, router and paused are read back from chain. | `controls.json` row K-09 (0) | scripts/deploy.ts:wiring mismatch |
| K-10 | A cold deploy key left in the environment after deployment fails preflight. | `controls.json` row K-10 (3) | src/config.ts:assessDeployKeyResidue |
| K-12 | A deploy whose signing key is not DEPLOYER_ADDRESS is refused before any estimate, so an empty or wrong key is named rather than reported as a gas revert. | `controls.json` row K-12 (0) | src/chains.ts:is not the configured deployer |
| K-15 | A deploy whose signing address has code on the deploy chain is refused: a contract address has no private key and can never sign. | `controls.json` row K-15 (0) | src/chains.ts:has ${(code.length - 2) / 2} bytes of code |
| K-13 | Every constructor argument must be this chain's own address, the configured owner and operator, and the configured profit floor; a Base address on a chain-1 deploy is refused. | `controls.json` row K-13 (0) | src/chains.ts:constructor ${name} is  |
| K-14 | The deploy gas floor is judged on the signing wallet's balance, never the cold owner's, which is printed and never used for the decision. The chain-1 floor is 0.005 ETH, approved by the owner on 2026-12-13 and pinned by that test: the deploy costs 0.000091537146 ETH at 0.0778 gwei, so the floor covers about 55x (at least 50x) a fee spike. | `controls.json` row K-14 (0) | src/chains.ts:the signing wallet |
| K-16 | A contract address that belongs to another chain is refused by name, without guessing: FLASH_LIQUIDATOR must be the contract of the chain this process runs on. | `controls.json` row K-16 (0) | src/chains.ts:is the FlashLiquidator on  |
| K-17 | The keeper refuses to start unless the signing key is the contract's operator(), read from the contract and never from OPERATOR_ADDRESS, and the refusal names both addresses. | `controls.json` row K-17 (0) | src/chains.ts:names ${input.contractOperator} as operator() |
| K-11 | A secret file another user can read is a hard failure, not a warning. | `controls.json` row K-11 (3) | src/config.ts:insecureSecretFiles |
| R-01 | A missing DRY_RUN means dry: live sending requires an explicit false. | `controls.json` row R-01 (2) | src/config.ts:const dryRun = |
| R-02 | The keeper refuses to start when the RPC does not answer as the CHAIN_ID it is configured for: Base 8453 or Ethereum mainnet 1. | `controls.json` row R-02 (2) | src/index.ts:expected ${cfg.chainId} |
| R-03 | The STOP kill switch halts the keeper before its next pass. | `controls.json` row R-03 (2) | src/policy.ts:killSwitchEngaged |
| R-04 | Every audit line is hash-linked and a broken chain is reported at the first break. | `controls.json` row R-04 (4) | src/policy.ts:verifyAuditChain |
| R-05 | A halt survives restarts until a human clears the state file. | `controls.json` row R-05 (2) | src/policy.ts:haltReason |
| R-06 | An uncaught crash is audited, halted, alerted and exits non-zero. | `controls.json` row R-06 (2) | src/fatal.ts:installFatalHandlers |
| R-07 | A half-configured alert channel is refused rather than silently dropping messages. | `controls.json` row R-07 (2) | src/alerts.ts:validateAlerts |
| T-01 | Every catch records, rethrows or states why; suppressions, TODOs, any and casts fail the build. | `controls.json` row T-01 (3) | scripts/strict-check.mjs:strictness.json |
| T-02 | Every file is tiered; Tier 0/1 has test evidence; dependencies may not point downhill. | `controls.json` row T-02 (3) | scripts/criticality-check.mjs:illegal dependency |
| T-03 | The root is allowlisted, every script is reachable, every doc is linked, the map is fresh. | `controls.json` row T-03 (3) | scripts/layout-check.mjs:unexpected top-level entry |
| T-04 | Lockfile integrity, secret permissions, ignore rules and pasted keys are checked. | `controls.json` row T-04 (3) | scripts/security-check.mjs:security hygiene |
| T-05 | Readiness is a finite list of named checks, each PASS, FAIL or SKIPPED (a check that could not run), with the three critical signer rows guarded before readinessSummary counts them, one exit code. | `controls.json` row T-05 (3) | scripts/preflight.ts:readinessSummary(guardedChecks) |
| T-06 | Every policy key, strictness key and environment variable is covered by a control in this register. | `controls.json` row T-06 (3) | scripts/controls-check.mjs:controls.json |
| T-11 | Every liquidation lender requirement names a live vendor document, a code anchor, a named test and a status, and every open row has an open item with its safe behaviour. | `controls.json` row T-11 (3) | scripts/liquidation-check.mjs:const rows = tableBetween(doc, 'requirements'); |
| T-07 | The whole tree runs the gates together and a failure anywhere fails verify. | `controls.json` row T-07 (3) | package.json:check:controls |
| D-01 | Every start line records the policy digest, so an audit line names the rules in force. | `controls.json` row D-01 (4) | src/policy.ts:policyDigest |
| D-02 | Readiness is written as a definition of done with a proof per row. | `controls.json` row D-02 (4) | docs/READINESS.md:Definition of done |
| D-03 | The sanctions list has a digest recorded at startup, tying a run to the list it screened. | `controls.json` row D-03 (4) | src/sanctions.ts:sanctionsDigest |
| T-08 | An authorized adjustment outside its declared bound is refused, and no money parameter is adjustable. | `controls.json` row T-08 (2) | src/tuning.ts:money parameters are never adjustable |
| T-09 | Telemetry records a key by lane and label, refuses a credential-shaped value, and a write failure never aborts the caller. | `controls.json` row T-09 (3) | src/telemetry.ts:assertNoSecretLeak |
| T-10 | A step that can spend money cannot run without an explicit confirmation, and activation state is written atomically. | `controls.json` row T-10 (3) | src/activation.ts:spends: true |
| LEDGER-BALANCED | A transaction whose debits do not equal its credits in each currency is refused before it is written. | `controls.json` row LEDGER-BALANCED (1) | src/ledger.ts:export function assertBalanced |
| CAPS-CHECK | A repayment or gas cost over a per-transaction cap is refused, and a daily cap cannot be overridden at all. | `controls.json` row CAPS-CHECK (1) | src/caps.ts:export function checkCaps |
| CAPS-SIGN | A liquidation cannot be signed without passing the cap gate: signing accepts only the value that gate builds. | `controls.json` row CAPS-SIGN (1) | src/prepared.ts:authorized: AuthorizedLiquidation |
| LEDGER-ORDER | Every movement is written as an intent before it is sent and as an outcome, with the transaction hash, after; an outcome without an intent is refused. | `controls.json` row LEDGER-ORDER (4) | src/ledger.ts:outcome ${draft.id} has no intent |
| LEDGER-APPEND | The ledger is append-only and hash-chained; an edited, deleted or reordered line fails verification by line number. | `controls.json` row LEDGER-APPEND (4) | src/ledger.ts:export function verifyLedger |
| RECONCILE | The books are compared with a live Base reading and a difference beyond the stated tolerance fails the command. | `controls.json` row RECONCILE (4) | src/reconcile.ts:export function compareBooks |
| P-SLICE | A collateral pool slice may not exceed the policy units cap (WETH 4000, weETH 2000, other 1000000), converted to debt USD with the oracle price and bonus; sizeTrade binds slice-cap and refuses a slice above the cap or below the ticket. | `controls.json` row P-SLICE (1) | src/sizing.ts:binding: 'slice-cap' as const |
| P-BUNDLE-GATE | An entry with net above bundleAboveNetUsd (1000 USD) must use the same-block bundle; BUNDLE_SEND off or no pre-signed payload armed refuses the entry with rule bundleRequired and never falls back to the plain send. | `controls.json` row P-BUNDLE-GATE (1) | src/bundle.ts:export function bundleEntryGate |

## 3. Rate-limiting map

**What this means:** This table shows every outside service host, how many calls are allowed in a time window, where that number comes from, which files make the calls and whether the system tracks live usage against the limit.

| Host | Limit | Window | Source | Caller files | Live tracking status |
| --- | --- | --- | --- | --- | --- |
| `base.drpc.org` | 25 calls per second | 1 s | [R033] read at 2026-12-23 15:35:58 PST | `src/arbitrage-playbooks.ts`, `src/chain.ts`, `src/chains.ts`, `src/config.ts` | OK; OK live probe 2026-12-23 03:54 PST |
| `eth.drpc.org` | 25 calls per second | 1 s | [R033] read at 2026-12-23 15:35:58 PST | `src/aave-health-sweep.ts`, `src/borrowers.ts`, `src/chain.ts`, `src/chains.ts` | OK; OK live probe 2026-12-23 |
| `arbitrum.drpc.org` | 25 calls per second | 1 s | [R033] read at 2026-12-23 15:35:58 PST | `src/price-ping.ts`, `scripts/scout-radar.ts`, `scripts/system-one.ts`, `scripts/venue-matrix.ts` | OK; FAILED eth_getLogs HTTP 403 2026-12-23; eth_call reads in live use |
| `mainnet.gateway.tenderly.co` | 5 calls per second (eth_call) | 1 s | [R031] read at 2026-12-20 | `src/aave-health-sweep.ts`, `src/borrowers.ts`, `src/chain.ts`, `src/chains.ts` | OK; OK live probe 2026-12-23 |
| `gateway.tenderly.co` | 5 calls per second (eth_call) | 1 s | [R031] read at 2026-12-20 | `src/aave-health-sweep.ts`, `src/borrowers.ts`, `src/chain.ts`, `src/chains.ts` | OK; OK live probe 2026-12-23 |
| `rpc.flashbots.net` | 200 eth_call calls per 5 minutes | 300 s | [R027] read at 2026-12-20 | `src/borrowers.ts`, `src/chain.ts`, `src/chains.ts`, `src/phone-command.ts` | OK; OK live probe 2026-12-23 |
| `eth.blocktailor.com` | 60 calls per minute | 60 s | [R047] read at 2026-12-20 | `src/chain.ts`, `src/chains.ts`, `scripts/host-latency.mjs`, `scripts/venue-lender-matrix.ts` | OK; OK live probe 2026-12-23 |
| `base-mainnet.gateway.tatum.io` | 5 calls per minute | 60 s | [R030] read at 2026-12-20 | `src/chain.ts`, `src/config.ts`, `scripts/host-latency.mjs` | OK; OK live probe 2026-12-23 |
| `rpc-base.blockmachine.io` | 60 request units per minute | 60 s | [R005] read at 2026-12-20 | `src/chain.ts`, `src/config.ts`, `scripts/host-latency.mjs`, `scripts/venue-lender-matrix.ts` | OK; OK live probe 2026-12-23 |
| `base-rpc.blockreq.com` | 10 calls per second | 1 s | [R006] read at 2026-12-20 | `src/chain.ts`, `scripts/host-latency.mjs`, `scripts/venue-matrix.ts` | OK; LIMIT ERROR HTTP 429 in 2026-12-23 sweep; backed off |
| `ethereum-rpc.publicnode.com` | 12 calls per minute (operator budget, not a vendor limit) | 60 s | [R048] read at 2026-12-26 16:12 PST | `src/aave-health-sweep.ts`, `src/arbitrage.ts`, `src/borrowers.ts`, `src/chain.ts` | OPERATOR_BUDGET; OK live probe 2026-12-23; operator budget set because vendor publishes no numeric limit |
| `base-rpc.publicnode.com` | 12 calls per minute (operator budget, not a vendor limit) | 60 s | [R048] read at 2026-12-26 16:12 PST | `src/arbitrage-playbooks.ts`, `src/arbitrage.ts`, `src/borrowers.ts`, `src/chain.ts` | OPERATOR_BUDGET; OK live probe 2026-12-23; operator budget set because vendor publishes no numeric limit |
| `arbitrum-one-rpc.publicnode.com` | 12 calls per minute (operator budget, not a vendor limit) | 60 s | [R048] read at 2026-12-26 16:12 PST | `src/chain.ts`, `src/chains.ts`, `src/multichain.ts`, `scripts/arb-heartbeat.ts` | OPERATOR_BUDGET; OK live probe 2026-12-23; operator budget set because vendor publishes no numeric limit |
| `arbitrum-rpc.publicnode.com` | 12 calls per minute (operator budget, not a vendor limit) | 60 s | [R048] read at 2026-12-26 16:12 PST | `src/chain.ts`, `src/chains.ts`, `scripts/host-latency.mjs`, `scripts/venue-lender-matrix.ts` | OPERATOR_BUDGET; OK live probe 2026-12-23; operator budget set because vendor publishes no numeric limit |
| `optimism-rpc.publicnode.com` | 12 calls per minute (operator budget, not a vendor limit) | 60 s | [R048] read at 2026-12-26 16:12 PST | `src/multichain.ts`, `scripts/host-latency.mjs` | OPERATOR_BUDGET; OK live probe 2026-12-23; operator budget set because vendor publishes no numeric limit |
| `polygon-bor-rpc.publicnode.com` | 12 calls per minute (operator budget, not a vendor limit) | 60 s | [R048] read at 2026-12-26 16:12 PST | `src/multichain.ts`, `scripts/host-latency.mjs` | OPERATOR_BUDGET; OK live probe 2026-12-23; operator budget set because vendor publishes no numeric limit |
| `bsc-rpc.publicnode.com` | 12 calls per minute (operator budget, not a vendor limit) | 60 s | [R048] read at 2026-12-26 16:12 PST | `src/multichain.ts`, `scripts/host-latency.mjs` | OPERATOR_BUDGET; OK live probe 2026-12-23; operator budget set because vendor publishes no numeric limit |
| `api.mainnet.solana.com` | 40 calls per 10 seconds to one method | 10 s | [R042] read at 2026-12-26 12:42:33 PST | `src/chains.ts`, `src/price-ping.ts`, `scripts/arb-heartbeat.ts`, `scripts/host-latency.mjs` | OK; OK live probe 2026-12-23 |
| `api.mainnet-beta.solana.com` | 40 calls per 10 seconds to one method | 10 s | [R042] read at 2026-12-26 12:42:33 PST | `scripts/host-latency.mjs`, `scripts/venue-lender-matrix.ts` | OK; OK live probe 2026-12-23 |
| `arb1.arbitrum.io` | 12 calls per minute (operator budget, not a vendor limit) | 60 s | [R023] read at 2026-12-26 16:12 PST | `src/arbitrage.ts`, `src/chain.ts`, `src/chains.ts`, `src/flash.ts` | OPERATOR_BUDGET; OK live probe 2026-12-23 |
| `mainnet.base.org` | 12 calls per minute (operator budget, not a vendor limit) | 60 s | [R024] read at 2026-12-26 16:12 PST | `src/chains.ts`, `src/config.ts`, `scripts/feed.ts`, `scripts/host-latency.mjs` | OPERATOR_BUDGET; OK live probe 2026-12-23; returned HTTP 429 on 2026-12-23 in a separate read |
| `1rpc.io/base` | 200 calls per day (default usage quota per user) | 86400 s | [R021] read at 2026-12-26 16:12 PST | `src/chains.ts`, `scripts/host-latency.mjs` | OK; FAILED HTTP 403 live probe 2026-12-23 |
| `1rpc.io/eth` | 200 calls per day (default usage quota per user) | 86400 s | [R021] read at 2026-12-26 16:12 PST | `src/chains.ts`, `scripts/competition.mjs`, `scripts/host-latency.mjs` | OK; FAILED HTTP 403 live probe 2026-12-23 |
| `base.meowrpc.com` | 12 calls per minute (operator budget, not a vendor limit) | 60 s | [R036] read at 2026-12-26 16:12 PST | `src/chains.ts`, `scripts/host-latency.mjs` | OPERATOR_BUDGET; LIMIT ERROR HTTP 429 live probe 2026-12-23 |
| `base.daybreak-rpc.network` | 12 calls per minute (operator budget, not a vendor limit) | 60 s | [R013] read at 2026-12-26 16:12 PST | `src/chain.ts`, `src/config.ts`, `scripts/host-latency.mjs`, `scripts/venue-lender-matrix.ts` | OPERATOR_BUDGET; OK live probe 2026-12-23 |
| `eth-mainnet.public.blastapi.io` | 12 calls per minute (operator budget, not a vendor limit) | 60 s | [R004] read at 2026-12-26 16:12 PST | `src/pool-liquidity.ts`, `scripts/borrower-buckets-enrich.mjs`, `scripts/borrower-buckets-quotes.mjs`, `scripts/borrower-buckets-scan.mjs` | OPERATOR_BUDGET; OK live probe 2026-12-23 |
| `cloudflare-eth.com` | 12 calls per minute (operator budget, not a vendor limit) | 60 s | [R015] read at 2026-12-26 16:12 PST | `src/borrowers.ts`, `scripts/host-latency.mjs` | OPERATOR_BUDGET; OK live probe 2026-12-23 |
| `relay.flashbots.net` | 10000 requests per second per IP | 1 s | [R026] read at 2026-12-26 16:12 PST | `src/bundle.ts`, `scripts/host-latency.mjs` | OK; OK live probe 2026-12-23; write path, no send |
| `rpc.titanbuilder.xyz` | 50 requests per second | 1 s | [R032] read at 2026-12-26 16:12 PST | `src/bundle.ts`, `scripts/host-latency.mjs` | OK; OK live probe 2026-12-23; write path, no send |
| `eth-mainnet.g.alchemy.com` | 300 compute units per second | 1 s | [R046] read at 2026-12-23 15:35:58 PST | `scripts/rate-budget.ts` | OK; FAILED HTTP 429 live probe 2026-12-23 on arb-mainnet.g.alchemy.com; no usable key in workspace |
| `api.etherscan.io` | 3 calls per second | 1 s | [R025] read at 2026-12-23 15:35:58 PST | `src/aave-health-sweep.ts`, `src/aave-history-scan.ts`, `src/api-clients.ts`, `src/scout-radar.ts` | OK; OK live probe 2026-12-23; ETHERSCAN_API_KEY set |
| `basescan.org` | not called (link only) | 60 s | [R003] read at 2026-12-26 16:12 PST | `src/playbooks.ts`, `scripts/verify-contract.ts` | NOT_CALLED; LINK ONLY |
| `arbiscan.io` | not called (link only) | 60 s | [R002] read at 2026-12-26 16:12 PST | no caller file found by host, key or host id | NOT_CALLED; LINK ONLY |
| `api.1inch.com` | 1 calls per second (free public API) | 1 s | [R007] read at 2026-12-23 15:35:57 PST | `src/api-clients.ts`, `src/api-routes.ts`, `src/money-capabilities.ts`, `src/oneinch.ts` | OK; OFF: ONEINCH_API key not set; live test 2026-12-23 refused the old key |
| `trade-api.gateway.uniswap.org` | 6 calls per second | 1 s | [R019] read at 2026-12-26 12:42:33 PST | `src/integrations.ts`, `scripts/daily-ops.ts`, `scripts/host-latency.mjs`, `scripts/import-secrets.mjs` | OK; OFF: UNISWAP_API_KEY not set in this workspace |
| `lite-api.jup.ag` | 30 calls per minute (keyless) | 60 s | [R018] read at 2026-12-26 12:42:33 PST | `src/api-clients.ts`, `src/scout-radar.ts`, `scripts/host-latency.mjs`, `scripts/venue-lender-matrix.ts` | OK; OK live probe 2026-12-23; no key needed |
| `api.jup.ag` | 30 calls per minute (keyless) | 60 s | [R018] read at 2026-12-26 12:42:33 PST | `src/api-clients.ts`, `src/chains.ts`, `src/scout-radar.ts`, `scripts/host-latency.mjs` | OK; OK live probe 2026-12-23 keyless; higher tiers need a key |
| `pro-api.coinmarketcap.com` | 50 requests per minute | 60 s | [R009] read at 2026-12-23 15:35:58 PST | `src/api-routes.ts`, `src/money-alerts.ts`, `src/money-capabilities.ts`, `src/price-usd.ts` | OK; OFF: COINMARKETCAP_API_KEY not set in this workspace |
| `data-api.coindesk.com` | 12 calls per minute (operator budget, not a vendor limit) | 60 s | [R017] read at 2026-12-26 16:12 PST | `src/api-routes.ts`, `src/money-alerts.ts`, `src/money-capabilities.ts`, `src/price-usd.ts` | OPERATOR_BUDGET; OFF: CRYPTOCOMPARE_API_KEY not set in this workspace |
| `reference-data-directory.vercel.app` | 12 calls per minute (operator budget, not a vendor limit) | 60 s | [R041] read at 2026-12-26 16:12 PST | `src/mainnet-oracle.mjs`, `scripts/host-latency.mjs` | OPERATOR_BUDGET; OK live probe 2026-12-23 |
| `api.balancer.fi` | 12 calls per minute (operator budget, not a vendor limit) | 60 s | [R034] read at 2026-12-26 16:12 PST | `src/scout-radar.ts`, `scripts/host-latency.mjs` | OPERATOR_BUDGET; FAILED fetch failed live probe 2026-12-23 |
| `cgahfflzotplqsanetbb.supabase.co` | 60 calls per minute (operator budget, not a vendor limit) | 60 s | [R043] read at 2026-12-26 16:12 PST | `src/integrity.ts`, `src/supabase.ts`, `src/system-one.ts`, `scripts/host-latency.mjs` | OPERATOR_BUDGET; OFF: SUPABASE_URL and SUPABASE_SECRET_KEY not set in this workspace |
| `api.supabase.com` | 120 requests per minute per endpoint | 60 s | [R044] read at 2026-12-23 15:35:59 PST | `scripts/phone-sql.mjs` | OK; OFF: management token not set in this workspace |
| `api.cloudflare.com` | 1200 requests per 5 minutes per user | 300 s | [R014] read at 2026-12-26 16:12 PST | `src/model-fallback.ts`, `scripts/daily-ops.ts`, `scripts/host-latency.mjs`, `scripts/import-secrets.mjs` | OK; OFF: CLOUDFLARE_API_TOKEN not set in this workspace |
| `honeycomb-relay.chronos707.workers.dev` | 100000 requests per day (Workers Free plan; no general per-second limit) | 86400 s | [R016] read at 2026-12-26 16:12 PST | `src/gate-100-core.mjs`, `src/phone-finish.ts`, `src/system-one.ts`, `src/watch-near-alerts.ts` | OK; REACHABLE: /keeper returned HTTP 401 live probe 2026-12-26; token not set |
| `honeycomb-cloud-brain.chronos707.workers.dev` | 100000 requests per day (Workers Free plan; no general per-second limit) | 86400 s | [R016] read at 2026-12-26 16:12 PST | `src/brain-heartbeat.ts`, `src/keeper.ts`, `scripts/api-routes-check.ts`, `scripts/daily-ops.ts` | OK; FAILED HTTP 404 /api/status live probe 2026-12-26 |
| `openrouter.ai` | 20 requests per minute | 60 s | [R038] read at 2026-12-23 15:35:58 PST | `src/api-routes.ts`, `src/model-fallback.ts`, `src/money-capabilities.ts`, `scripts/api-routes-check.ts` | OK; OFF: OPENROUTER_API_KEY not set in this workspace |
| `api.groq.com` | 12 calls per minute (operator budget, not a vendor limit) | 60 s | [R010] read at 2026-12-26 16:12 PST | `src/model-fallback.ts`, `scripts/daily-ops.ts`, `scripts/import-secrets.mjs`, `scripts/model-fallback-check.ts` | OPERATOR_BUDGET; OFF: GROQ_API_KEY not set in this workspace |
| `generativelanguage.googleapis.com` | 12 calls per minute (operator budget, not a vendor limit) | 60 s | [R001] read at 2026-12-26 16:12 PST | `src/integrations.ts`, `src/model-fallback.ts`, `scripts/api-routes-check.ts`, `scripts/daily-ops.ts` | OPERATOR_BUDGET; OFF: GEMINI_API_KEY not set in this workspace |
| `api.openai.com` | 12 calls per minute (operator budget, not a vendor limit) | 60 s | [R039] read at 2026-12-26 16:12 PST | `scripts/host-latency.mjs`, `scripts/ops-monitor.ts` | OPERATOR_BUDGET; OFF: OPENAI_API_KEY not set in this workspace |
| `text.pollinations.ai` | 1 requests per 45 seconds per IP (anonymous free text) | 45 s | [R035] read at 2026-12-26 16:12 PST | `src/model-fallback.ts`, `scripts/model-fallback-check.ts`, `cloud-brain/src/gemini.ts` | OK; OK live probe 2026-12-23 keyless |
| `api.telegram.org` | 30 messages per second | 1 s | [R011] read at 2026-12-26 14:40 PST | `src/alerts.ts`, `src/keeper.ts`, `src/money-capabilities.ts`, `src/playbooks.ts` | OK; OFF: TELEGRAM_BOT_TOKEN and TELEGRAM_CHAT_ID not set in this workspace |
| `ntfy.sh` | 1 request per 5 seconds per visitor (refill rate) | 5 s | [R029] read at 2026-12-26 16:12 PST | `src/alerts.ts`, `src/scout-radar.ts`, `src/watch-near-alerts.ts`, `scripts/host-latency.mjs` | OK; OK live probe 2026-12-23 keyless |
| `api.github.com` | 5000 requests per hour (authenticated) | 3600 s | [R028] read at 2026-12-26 12:42:33 PST | `src/integrations.ts`, `scripts/api-routes-check.ts`, `scripts/daily-ops.ts`, `scripts/living-docs.ts` | OK; GITHUB_TOKEN set; public repo reads OK 2026-12-26 |
| `api.g.alchemy.com` | 300 requests per hour (free Prices API) | 3600 s | [R045] read at 2026-12-23 15:36:28 PST | `src/integrations.ts`, `scripts/api-routes-check.ts`, `scripts/host-latency.mjs`, `scripts/rate-budget.ts` | OK; FAILED dead: Alchemy key refused live test 2026-12-23 |
| `chainflip-swap.chainflip.io` | 12 calls per minute (operator budget, not a vendor limit) | 60 s | [R008] read at 2026-12-28 20:56 PST | `src/cross-chain-bridges.ts`, `src/cross-chain-radar.ts`, `scripts/scout-radar.ts` | OPERATOR_BUDGET; OK live probe 2026-12-28 21:00 PST: keyless GET /v2/quote returned 200 for ETH and USDC routes; Base returned 400 and SOL cross-chain returned 400 |
| `api.0x.org` | 5 requests per second (about, free tier) | 1 s | [R020] read at 2026-12-28 21:04 PST | `src/cross-chain-bridges.ts`, `src/cross-chain-radar.ts`, `scripts/scout-radar.ts` | OK; NEEDS_KEY: ZEROEX_API_KEY absent 2026-12-28 21:05 PST; no request sent |
| `api.across.to` | 20 calls per minute (operator budget, not a vendor limit) | 60 s | [R022] read at 2026-12-28 20:59 PST | `src/cross-chain-bridges.ts`, `src/cross-chain-radar.ts`, `scripts/scout-radar.ts` | OPERATOR_BUDGET; NEEDS_KEY: ACROSS_API_KEY absent 2026-12-28 21:05 PST; no request sent |

## 4. API map

**What this means:** Here is every outside API and every HTTP endpoint the system calls or serves, with the file that calls it and where the definition lives.

| API | Endpoint | Status | Caller files | Source |
| --- | --- | --- | --- | --- |
| OpenRouter | [R037] `openrouter.ai/api/v1/chat/completions` | working; key `OPENROUTER_API_KEY` | `cloud-brain/src/gemini.ts draftPatch fallback writer (m327)` | `src/api-routes.ts` entry `openrouter` |
| CoinMarketCap | [R040] `pro-api.coinmarketcap.com/v1/cryptocurrency/quotes/latest?symbol=ETH&convert=USD` | working; key `COINMARKETCAP_API_KEY` | `src/price-usd.ts -> src/market.ts swap cost USD; scripts/arbitrage-scan.ts and scripts/eyes-scan.ts arbitrage net` | `src/api-routes.ts` entry `coinmarketcap` |
| CryptoCompare (CoinDesk Data API) | [R012] `data-api.coindesk.com/index/cc/v1/latest/tick?market=ccix&instruments=ETH-USD` | working; key `CRYPTOCOMPARE_API_KEY` | `src/price-usd.ts -> src/market.ts swap cost USD; scripts/arbitrage-scan.ts and scripts/eyes-scan.ts arbitrage net` | `src/api-routes.ts` entry `cryptocompare` |
| Etherscan (old key file) | none recorded (dead: the Etherscan key in the old key file is invalid (live test 2026-12-23 2:23 PM PT). This layer never reads an old key file; the separate project Secrets Etherscan key is unchanged.) | dead; key none | `none` | `src/api-routes.ts` entry `etherscan-old-key-file` |
| BscScan | none recorded (dead: the plan does not cover the BscScan chain (live test 2026-12-23 2:23 PM PT).) | dead; key none | `none` | `src/api-routes.ts` entry `bscscan` |
| SnowScan | none recorded (dead: the plan does not cover the SnowScan chain (live test 2026-12-23 2:23 PM PT).) | dead; key none | `none` | `src/api-routes.ts` entry `snowscan` |
| Google | none recorded (dead: refused in the live test 2026-12-23 2:23 PM PT; Google is not a working key.) | dead; key none | `none` | `src/api-routes.ts` entry `google` |
| Circle | none recorded (dead: refused in the live test 2026-12-23 2:23 PM PT.) | dead; key none | `none` | `src/api-routes.ts` entry `circle` |
| Alchemy | none recorded (dead: refused in the live test 2026-12-23 2:23 PM PT.) | dead; key none | `none` | `src/api-routes.ts` entry `alchemy` |
| CoinGecko | none recorded (dead: refused in the live test 2026-12-23 2:23 PM PT.) | dead; key none | `none` | `src/api-routes.ts` entry `coingecko` |
| 1inch | none recorded (dead: refused in the live test 2026-12-23 2:23 PM PT; this layer reads no 1inch key.) | dead; key none | `none` | `src/api-routes.ts` entry `oneinch` |
| The Graph | none recorded (dead: refused in the live test 2026-12-23 2:23 PM PT.) | dead; key none | `none` | `src/api-routes.ts` entry `the-graph` |
| Messari | none recorded (dead: refused in the live test 2026-12-23 2:23 PM PT.) | dead; key none | `none` | `src/api-routes.ts` entry `messari` |

### HTTP routes served by the system

| Route | Method | Auth | Caller file | Source |
| --- | --- | --- | --- | --- |
| `/mcp` | GET/POST | Bearer BRAIN_TOKEN | `cloud-brain/src/worker.ts` | `cloud-brain/src/worker.ts` |
| `/` | GET | none | `cloud-brain/src/worker.ts` | `cloud-brain/src/worker.ts` |
| `/status` | GET | none | `cloud-brain/src/worker.ts` | `cloud-brain/src/worker.ts` |
| `/api/status` | GET | none | `cloud-brain/src/worker.ts` | `cloud-brain/src/worker.ts` |
| `/_heartbeat` | POST | Bearer BRAIN_TOKEN | `cloud-brain/src/worker.ts` | `cloud-brain/src/worker.ts` |
| `/api/heartbeat` | GET | none | `cloud-brain/src/worker.ts` | `cloud-brain/src/worker.ts` |
| `/_cron` | POST | Bearer BRAIN_TOKEN | `cloud-brain/src/worker.ts` | `cloud-brain/src/worker.ts` |
| `/fix-report` | POST | Bearer BRAIN_TOKEN | `cloud-brain/src/worker.ts` | `cloud-brain/src/worker.ts` |
| `/_lock` | POST | Bearer BRAIN_TOKEN | `cloud-brain/src/worker.ts (Durable Object)` | `cloud-brain/src/worker.ts` |
| `/api/providers` | GET | none | `cloud-brain/src/providers.ts` | `cloud-brain/src/providers.ts` |
| `/api/price/oneinch` | GET | none | `cloud-brain/src/providers.ts` | `cloud-brain/src/providers.ts` |
| `/api/quote/uniswap` | GET/POST per handler | none | `cloud-brain/src/providers.ts` | `cloud-brain/src/providers.ts` |
| `/api/chain/arbitrum` | GET | none | `cloud-brain/src/providers.ts` | `cloud-brain/src/providers.ts` |
| `/api/chain/solana` | GET | none | `cloud-brain/src/providers.ts` | `cloud-brain/src/providers.ts` |
| `/api/price/coinmarketcap` | GET | none | `cloud-brain/src/providers.ts` | `cloud-brain/src/providers.ts` |
| `/api/price/cryptocompare` | GET | none | `cloud-brain/src/providers.ts` | `cloud-brain/src/providers.ts` |
| `/api/model/fallback` | GET | none | `cloud-brain/src/providers.ts` | `cloud-brain/src/providers.ts` |
| `/keeper` | POST | Bearer RELAY_KEEPER_TOKEN | `deploy/relay/keeper-webhook.js` | `deploy/relay/keeper-webhook.js` |
| `/status` | GET | none | `deploy/relay/keeper-webhook.js` | `deploy/relay/keeper-webhook.js` |
| `/errors` | GET | Bearer RELAY_TOKEN | `deploy/relay/errors-route.js` | `deploy/relay/keeper-webhook.js` |
| `/price` | POST | Bearer RELAY_KEEPER_TOKEN | `deploy/relay/price-webhook.js` | `deploy/relay/keeper-webhook.js` |
| `/agent` | POST | Bearer RELAY_KEEPER_TOKEN | `deploy/relay/agent-webhook.js` | `deploy/relay/keeper-webhook.js` |
| `/login` | GET | none or login form | `scripts/serve.ts` | `deploy/relay/keeper-webhook.js` |
| `/login` | POST | none or login form | `scripts/serve.ts` | `deploy/relay/keeper-webhook.js` |
| `/logout` | POST | session cookie after /login | `scripts/serve.ts` | `deploy/relay/keeper-webhook.js` |
| `/` | GET | session cookie after /login | `scripts/serve.ts` | `deploy/relay/keeper-webhook.js` |
| `/api/status` | GET | session cookie after /login | `scripts/serve.ts` | `deploy/relay/keeper-webhook.js` |
| `/api/overview` | GET | session cookie after /login | `scripts/serve.ts` | `deploy/relay/keeper-webhook.js` |
| `/api/journal` | GET | session cookie after /login | `scripts/serve.ts` | `deploy/relay/keeper-webhook.js` |
| `/healthz` | GET | none or login form | `scripts/serve.ts` | `deploy/relay/keeper-webhook.js` |

## 5. MCP list

**What this means:** An MCP server lets another agent ask this project for facts or actions. This table names each server, how to reach it, its tools, what proves who is calling, and the files that hold the definition and the caller.

| Server | Transport and endpoint | Tools | Auth | Source | Caller file |
| --- | --- | --- | --- | --- | --- |
| `honeycomb-cloud-brain` | HTTP POST `honeycomb-cloud-brain.chronos707.workers.dev/mcp` (MCP protocol 2025-03-26); default base `honeycomb-cloud-brain.chronos707.workers.dev` | `brain_status`, `read_repo_file`, `read_money_status`, `draft_patch`, `self_heal`, `run_checks`, `foresight_tick`, `ingest_watch`, `record_fix`, `remember`, `memory_list`, `send_alert` | Bearer token in env `BRAIN_TOKEN` | `cloud-brain/src/mcp.ts`; `cloud-brain/src/tools.ts` (`listTools`); `cloud-brain/src/worker.ts` | `src/brain-heartbeat.ts`; `cloud-brain/src/worker.ts` |
| `honeycomb-mindstate` | HTTP on the owner machine (`vdizzle`) port 8080 through a private tunnel; public URL is not recorded in this repository | not listed in this repository | private MCP client config on the owner machine; no shared token file in this repository | `docs/FREEBUFF-CLI.md`; `docs/skills/CLOUD-RESOURCES.md` | `~/.agents/mcp.json` on the owner machine (outside this repository) |

## 6. Webhook map

**What this means:** A webhook is a message one program sends to another. This table shows who sends each message, where it lands, which named agent picks it up and what that agent does next.

| Webhook / event | Sender | Receiver URL | Named agent that responds | What it does next |
| --- | --- | --- | --- | --- |
| `liquidation_found` | keeper | `honeycomb-relay.chronos707.workers.dev/keeper` | `executor` | executor agent: Take a proven route, re-check every guard and gas term, prepare the unsigned contract call, and hand a live send only to the guarded signer path. |
| `optimal_range` | keeper | `honeycomb-relay.chronos707.workers.dev/keeper` | `chenzo` | Phone alert through ntfy; Chenzo reads it and decides the next step. |
| `health_warning` | keeper | `honeycomb-relay.chronos707.workers.dev/keeper` | `executor` | executor agent: Take a proven route, re-check every guard and gas term, prepare the unsigned contract call, and hand a live send only to the guarded signer path. |
| `liquidation_sent` | executor | `honeycomb-relay.chronos707.workers.dev/keeper` | `chenzo` | Phone alert through ntfy; Chenzo reads it and decides the next step. |
| `send_refused` | executor | `honeycomb-relay.chronos707.workers.dev/keeper` | `chenzo` | Phone alert through ntfy; Chenzo reads it and decides the next step. |
| `revert` | executor | `honeycomb-relay.chronos707.workers.dev/keeper` | `chenzo` | Phone alert through ntfy; Chenzo reads it and decides the next step. |
| `gas_problem` | keeper | `honeycomb-relay.chronos707.workers.dev/keeper` | `chenzo` | Phone alert through ntfy; Chenzo reads it and decides the next step. |
| `balance_problem` | keeper | `honeycomb-relay.chronos707.workers.dev/keeper` | `chenzo` | Phone alert through ntfy; Chenzo reads it and decides the next step. |
| `health_read_failed` | keeper | `honeycomb-relay.chronos707.workers.dev/keeper` | `chenzo` | Phone alert through ntfy; Chenzo reads it and decides the next step. |
| `keeper_down` | keeper | `honeycomb-relay.chronos707.workers.dev/keeper` | `chenzo` | Phone alert through ntfy; Chenzo reads it and decides the next step. |
| `keeper_restart` | keeper | `honeycomb-relay.chronos707.workers.dev/keeper` | `chenzo` | Phone alert through ntfy; Chenzo reads it and decides the next step. |
| `close_approach` | keeper | `honeycomb-relay.chronos707.workers.dev/keeper` | `chenzo` | Phone alert through ntfy; Chenzo reads it and decides the next step. |
| `status` | relay | `honeycomb-relay.chronos707.workers.dev/status` | `chenzo` | Phone alert through ntfy; Chenzo reads it and decides the next step. |
| `errors` | relay | `honeycomb-relay.chronos707.workers.dev/errors` | `chenzo` | Phone alert through ntfy; Chenzo reads it and decides the next step. |
| `agent.message` | agent reporter (report-only) | `honeycomb-relay.chronos707.workers.dev/agent` | `scout, heartbeat, solomon, executor, keeper, relay, accountant, watchdog` | Find liquidatable borrowers, venue targets and price pairs on every chain and publish the readings it finds. \| Run the all-chain, all-venue price probe when a block arrives, compare same-chain prices, find two-leg and multihop routes, and prepare unsigned plans for profitable routes. \| Read failures, write fix lessons and known issues, and post the exact question or approval request to the agent boards. \| Take a proven route, re-check every guard and gas term, prepare the unsigned contract call, and hand a live send only to the guarded signer path. \| Watch blocks, oracle prices, account health and liquidations, and use the guarded keeper path for every send. \| Receive report-only webhooks, log each event, route it to every named agent queue and report a failed delivery loudly. \| Keep the ledger, profit record, break-even and reports tied to real receipts and complete periods. \| Check listener heartbeats, unread queues, stale jobs and liveness, and raise a loud failure when a part is silent. |
| `block.heartbeat` | agent reporter (report-only) | `honeycomb-relay.chronos707.workers.dev/agent` | `scout, heartbeat, executor, keeper, watchdog` | Find liquidatable borrowers, venue targets and price pairs on every chain and publish the readings it finds. \| Run the all-chain, all-venue price probe when a block arrives, compare same-chain prices, find two-leg and multihop routes, and prepare unsigned plans for profitable routes. \| Take a proven route, re-check every guard and gas term, prepare the unsigned contract call, and hand a live send only to the guarded signer path. \| Watch blocks, oracle prices, account health and liquidations, and use the guarded keeper path for every send. \| Check listener heartbeats, unread queues, stale jobs and liveness, and raise a loud failure when a part is silent. |
| `arb.opportunity` | agent reporter (report-only) | `honeycomb-relay.chronos707.workers.dev/agent` | `heartbeat, executor, keeper, accountant` | Run the all-chain, all-venue price probe when a block arrives, compare same-chain prices, find two-leg and multihop routes, and prepare unsigned plans for profitable routes. \| Take a proven route, re-check every guard and gas term, prepare the unsigned contract call, and hand a live send only to the guarded signer path. \| Watch blocks, oracle prices, account health and liquidations, and use the guarded keeper path for every send. \| Keep the ledger, profit record, break-even and reports tied to real receipts and complete periods. |
| `arb.failure` | agent reporter (report-only) | `honeycomb-relay.chronos707.workers.dev/agent` | `heartbeat, solomon, watchdog` | Run the all-chain, all-venue price probe when a block arrives, compare same-chain prices, find two-leg and multihop routes, and prepare unsigned plans for profitable routes. \| Read failures, write fix lessons and known issues, and post the exact question or approval request to the agent boards. \| Check listener heartbeats, unread queues, stale jobs and liveness, and raise a loud failure when a part is silent. |
| `queue.unread` | agent reporter (report-only) | `honeycomb-relay.chronos707.workers.dev/agent` | `relay, watchdog` | Receive report-only webhooks, log each event, route it to every named agent queue and report a failed delivery loudly. \| Check listener heartbeats, unread queues, stale jobs and liveness, and raise a loud failure when a part is silent. |
| `error.recorded` | agent reporter (report-only) | `honeycomb-relay.chronos707.workers.dev/agent` | `solomon, watchdog` | Read failures, write fix lessons and known issues, and post the exact question or approval request to the agent boards. \| Check listener heartbeats, unread queues, stale jobs and liveness, and raise a loud failure when a part is silent. |
| `keeper heartbeat (POST /_heartbeat)` | keeper host | `honeycomb-cloud-brain Worker /_heartbeat (cloud-brain/wrangler.toml)` | `watchdog` | Check listener heartbeats, unread queues, stale jobs and liveness, and raise a loud failure when a part is silent. The cron check alerts through ntfy when the heartbeat is stale. |

## 7. Cited resources

**What this means:** Every outside source used in this runbook is in one table on `resources.md` with its direct link, what it supports and when it was read in California time. Every claim in this runbook links to that table by row number.

Resources page: [resources.md](resources.md) (48 rows). Source files for citations: `config/rate-budget.json` and `src/api-routes.ts`.

| Resource | Supports | Read time |
| --- | --- | --- |
| [R001](resources.md) | Model fallback provider 3 | 2026-12-26 16:12 PST |
| [R002](resources.md) | Explorer link family for Arbitrum; no API call made to this host | 2026-12-26 16:12 PST |
| [R003](resources.md) | Links in playbooks and deploy verification only; no API call | 2026-12-26 16:12 PST |
| [R004](resources.md) | Ethereum borrower bucket script RPC | 2026-12-26 16:12 PST |
| [R005](resources.md) | Base read-only fallback RPC | 2026-12-20 PT |
| [R006](resources.md) | Base read-only fallback RPC | 2026-12-20 PT |
| [R007](resources.md) | 1inch Classic Swap quote, spot price and swap calldata reads | 2026-12-23 15:35:57 PST |
| [R008](resources.md) | Chainflip keyless swap backend quote API in src/cross-chain-bridges.ts | 2026-12-28 20:56 PST |
| [R009](resources.md) | ETH/USD price source 1 | 2026-12-23 15:35:58 PST |
| [R010](resources.md) | Model fallback provider 2 | 2026-12-26 16:12 PST |
| [R011](resources.md) | Alert delivery to Telegram | 2026-12-26 14:40 PST |
| [R012](resources.md) | CryptoCompare (CoinDesk Data API) live test and price read (src/price-usd.ts -> src/market.ts swap cost USD; scripts/arbitrage-scan.ts and scripts/eyes-scan.ts arbitrage net) | 2026-12-23 02:23 PM PST |
| [R013](resources.md) | Base free MEV-rebate fallback RPC | 2026-12-26 16:12 PST |
| [R014](resources.md) | Cloudflare Workers, KV and AI API calls | 2026-12-26 16:12 PST |
| [R015](resources.md) | Ethereum fallback RPC in borrower reads | 2026-12-26 16:12 PST |
| [R016](resources.md) | Cloudflare relay health and error routes; Cloud Brain Worker status and API routes | 2026-12-26 16:12 PST |
| [R017](resources.md) | ETH/USD price source 2 (CoinDesk Data API, formerly CryptoCompare) | 2026-12-26 16:12 PST |
| [R018](resources.md) | Solana quote API V1 in src/api-clients.ts; Jupiter Solana order quote API V2 | 2026-12-26 12:42:33 PST |
| [R019](resources.md) | Uniswap Trading API quote and swap calldata reads | 2026-12-26 12:42:33 PST |
| [R020](resources.md) | 0x Cross-Chain API quotes and status in src/cross-chain-bridges.ts | 2026-12-28 21:04 PST |
| [R021](resources.md) | Base read-only fallback RPC; Ethereum read-only fallback RPC | 2026-12-26 16:12 PST |
| [R022](resources.md) | Across /v1/quotes in src/cross-chain-bridges.ts | 2026-12-28 20:59 PST |
| [R023](resources.md) | Arbitrum One official public RPC | 2026-12-26 16:12 PST |
| [R024](resources.md) | Base official read-only RPC | 2026-12-26 16:12 PST |
| [R025](resources.md) | Etherscan V2 source, transaction and log reads for Ethereum mainnet; also the Basescan and Arbiscan API family | 2026-12-23 15:35:58 PST |
| [R026](resources.md) | Mainnet bundle submission relay (write path) | 2026-12-26 16:12 PST |
| [R027](resources.md) | Ethereum read RPC and mainnet write path (read host) | 2026-12-20 PT |
| [R028](resources.md) | Repository, CI run and commit reads; raw.githubusercontent.com file reads | 2026-12-26 12:42:33 PST |
| [R029](resources.md) | Alert delivery to ntfy topic | 2026-12-26 16:12 PST |
| [R030](resources.md) | Base read-only fallback RPC | 2026-12-20 PT |
| [R031](resources.md) | Ethereum log and health fallback RPC; Base read and fallback RPC | 2026-12-20 PT |
| [R032](resources.md) | Mainnet bundle submission relay (write path) | 2026-12-26 16:12 PST |
| [R033](resources.md) | Base contract reads, quotes and fallback RPC; Ethereum contract reads, logs and fallback RPC; Arbitrum One read RPC | 2026-12-23 15:35:58 PST |
| [R034](resources.md) | Balancer V3 pool data read | 2026-12-26 16:12 PST |
| [R035](resources.md) | Keyless model fallback provider 5 | 2026-12-26 16:12 PST |
| [R036](resources.md) | Base read-only fallback RPC | 2026-12-26 16:12 PST |
| [R037](resources.md) | OpenRouter live test and price read (cloud-brain/src/gemini.ts draftPatch fallback writer (m327)) | 2026-12-23 02:23 PM PST |
| [R038](resources.md) | Free model fallback writer API | 2026-12-23 15:35:58 PST |
| [R039](resources.md) | Optional model provider probe only | 2026-12-26 16:12 PST |
| [R040](resources.md) | CoinMarketCap live test and price read (src/price-usd.ts -> src/market.ts swap cost USD; scripts/arbitrage-scan.ts and scripts/eyes-scan.ts arbitrage net) | 2026-12-23 02:23 PM PST |
| [R041](resources.md) | Chainlink feed directory JSON read | 2026-12-26 16:12 PST |
| [R042](resources.md) | Solana RPC probe and account reads; Older Solana RPC host name for the same cluster | 2026-12-26 12:42:33 PST |
| [R043](resources.md) | Supabase project REST reads and writes for the shared ledger | 2026-12-26 16:12 PST |
| [R044](resources.md) | Supabase Management API SQL and project reads | 2026-12-23 15:35:59 PST |
| [R045](resources.md) | Alchemy Prices API (dead key in live test) | 2026-12-23 15:36:28 PST |
| [R046](resources.md) | Ethereum and Arbitrum keyed RPC when RPC_URL or BASE_RPC_URL uses Alchemy | 2026-12-23 15:35:58 PST |
| [R047](resources.md) | Ethereum archive read fallback RPC | 2026-12-20 PT |
| [R048](resources.md) | Ethereum reads, logs and fallback RPC; Base reads, logs and fallback RPC; Arbitrum One fallback RPC; Optimism probe only; Polygon probe only; BNB Chain probe only | 2026-12-26 16:12 PST |

## 8. File lineage

**What this means:** This table explains every file in the repository in four parts: why it exists, who asked for that purpose, what it does and where its information comes from. The full table is on `lineage.md`.

File lineage page: [lineage.md](lineage.md) (1436 file rows).

| Folder | Files with a lineage row |
| --- | --- |
| `.agents` | 5 |
| `.claude` | 1 |
| `.eslint` | 4 |
| `.githooks` | 4 |
| `.github` | 3 |
| `.verify` | 1 |
| `(root)` | 22 |
| `cloud-brain` | 50 |
| `config` | 11 |
| `contracts` | 19 |
| `data` | 52 |
| `db` | 9 |
| `deploy` | 26 |
| `docs` | 388 |
| `docs-site` | 56 |
| `fixtures` | 16 |
| `handoff` | 2 |
| `incomplete-contract-pieces` | 4 |
| `jobs` | 8 |
| `reports` | 13 |
| `schedules` | 1 |
| `scripts` | 202 |
| `solana` | 2 |
| `spec` | 1 |
| `src` | 227 |
| `tests` | 307 |
| `tests-audit` | 1 |
| `tests-red` | 1 |

## 9. Index of all living docs

**What this means:** Use the index page to open any living doc or jump to any section of this runbook.

Index page: [index.md](index.md).
