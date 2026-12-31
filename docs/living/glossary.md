<!-- living-doc: doc=glossary edition=78e2c12e88a8 commit=78bf7e67 date=2026-12-31 -->
# Glossary and vocabulary

Purpose: List every defined term from docs/GLOSSARY.md with its short definition so code, docs and reports share one vocabulary.

Edition: commit 78bf7e67 | date 2026-12-31 | edition 78e2c12e88a8

Full vocabulary: [docs/GLOSSARY.md](../GLOSSARY.md) (87 defined terms in this extract).

| Term | Definition |
| --- | --- |
| **Collateral** | Assets supplied to a lending market that secure an outstanding debt. |
| **Debt** | The outstanding borrowed amount, denominated in the borrowed asset. Aave |
| **Scaled balance / index** | Debt and aToken balances are stored as "scaled" amounts |
| **Accrued interest** | Interest that has been earned by the protocol since the last |
| **LTV (loan-to-value)** | The maximum fraction of an asset's value that may be |
| **Liquidation threshold** | The fraction of collateral value below which a position |
| **Health factor (HF)** | The single number that decides whether a liquidation is |
| **Close factor** | The maximum share of a borrower's debt a single liquidation may |
| **Liquidation bonus** | The discount at which a liquidator acquires the borrower's |
| **Liquidation penalty / protocol fee** | The portion of the bonus retained by the |
| **Collateral seizure / `receiveAToken`** | On liquidation the liquidator chooses to |
| **Reserve** | A single asset market inside the pool: its own interest model, risk |
| **Reserve factor** | The share of borrower interest routed to the protocol treasury. |
| **eMode (efficiency mode)** | A category that raises LTV and liquidation thresholds |
| **Isolation mode / siloed borrowing** | Risk modes restricting which assets a |
| **Oracle price** | The price the protocol itself uses for collateral and debt |
| **Base currency unit** | The fixed-point scale of the pool's accounting currency. |
| **Stale price / oracle deviation** | A feed that has not updated within its heartbeat, |
| **Deficit / bad debt / insolvency** | The state where collateral value no longer |
| **Dust** | A position or balance too small to be worth the gas to act on. Dust is |
| **Flash loan** | An uncollateralised loan that must be repaid within the same |
| **Keeper** | An autonomous process that watches a protocol for a condition it is |
| **`liquidationCall`** | The Aave V3 entry point: |
| **`debtToCover`** | The exact amount of debt asset the liquidator repays. Must be |
| **Allowance / `approve`** | ERC-20 permission for the pool to transfer the |
| **Nonce** | The per-account sequence number. A stuck transaction blocks every later |
| **Gas limit** | The maximum compute a transaction may consume. Too low reverts after |
| **Gas price / base fee / priority fee** | On Base nothing is burned. The L2 base fee |
| **Transaction simulation** | Executing the call against current state without |
| **Revert / revert reason / custom error** | A transaction that fails and rolls back |
| **Receipt / status / logs** | The post-inclusion record. `status = success` is the |
| **Confirmations / finality / reorg** | A block is probabilistic until finalised. A |
| **Atomicity** | All state changes in a transaction commit or none do. This is what |
| **Idempotency** | The property that repeating an operation does not repeat its |
| **Working capital** | Funds the keeper must already hold to repay debt. It is the |
| **Slippage / price impact** | The difference between expected and realised execution |
| **MEV / searcher / frontrun / backrun / sandwich** | Value extracted by reordering or |
| **Block tag** | Which block a read is evaluated against: `latest`, `safe`, `finalized`, |
| **Multicall / batching** | Bundling many reads into one RPC request (or one on-chain |
| **RPC / provider / rate limit (HTTP 429) / failover** | The gateway to chain state. |
| **Event log / topic0 / indexed parameter** | Logs are the chain's write-only audit |
| **Function selector / ABI** | The 4-byte identifier of a function and the encoding |
| **Notional** | The face amount a position is denominated in, before netting. A $13k |
| **Exposure** | The capital at risk at any instant. For a keeper: debt repaid plus gas |
| **Gross vs net PnL** | Gross is revenue before costs; net is after gas, slippage, fees |
| **Realised vs unrealised PnL** | Realised is settled in cash; unrealised is a mark on |
| **Cost basis** | The price at which an asset was acquired, used to compute realised |
| **Break-even** | The minimum bonus that covers gas, slippage and failed-attempt cost. |
| **Drawdown** | The peak-to-trough decline in capital. A strategy with positive |
| **Risk-adjusted return** | Return divided by the risk taken to earn it. Two keepers |
| **Reconciliation** | Proving that recorded balances match on-chain reality. Every |
| **Treasury segregation / hot-cold split** | Keeping operational funds (hot, online, |
| **Signer / HSM / KMS** | The key that authorises value movement. A signer in a |
| **Fee drag / gas drag** | Cumulative transaction costs as a share of gross revenue. |
| **Expected value** | Probability-weighted outcome across win, loss and revert. A |
| **Fail loud** | A failure must produce a signal proportional to its consequence: |
| **Fail closed** | When a control cannot verify a precondition, it refuses the action. |
| **Fail safe** | Reaching a state that cannot lose money (e.g. abandoning a |
| **Fail open** | Continuing without the failed control. Never acceptable for |
| **Silent failure** | A failure that produces the same observable state as success. |
| **False negative (monitoring)** | A real condition the system failed to detect: |
| **Invariant** | A property that must hold at every observable moment, e.g. "recorded |
| **Circuit breaker** | An automatic stop triggered by a measured condition: consecutive |
| **Kill switch** | A human-authorised global stop that supersedes all automation. It |
| **Blast radius** | The set of assets and systems a single failure can affect. Bounded |
| **Degraded mode** | Deliberately reduced functionality when a dependency is impaired |
| **Backpressure** | Slowing intake when downstream capacity is exceeded, instead of |
| **Retry with backoff and jitter** | Repeating a failed operation after increasing |
| **Timeout** | The maximum time to wait for a dependency before treating it as failed. |
| **Liveness / readiness / health check** | Respectively: the process is running; it can |
| **SLI / SLO / SLA / error budget** | Indicator (measured quality), objective (target), |
| **MTTD / MTTR** | Mean time to detect and to recover. Detection is the term that |
| **Postmortem (blameless)** | A written account of what failed, the timeline, the root |
| **Rollback** | Restoring the previous known-good state. On-chain, transfers are not |
| **Canary** | Running a change on a small, bounded slice before full deployment. For |
| **Drift** | Divergence between declared and actual state: config differs from the |
| **Idempotency key** | A stable identifier that makes a repeated write a no-op. For |
| **Least privilege** | Every component holds only the permissions its function requires. |
| **Segregation of duties** | No single actor can both initiate and approve a movement |
| **Policy as code** | Limits expressed as executable rules (caps, allowlists, |
| **Immutable audit trail** | An append-only record of every action, its inputs, its |
| **Data minimisation / GDPR / CCPA** | Collecting only the personal data a function |
| **Arbitrage** | A same-transaction, same-chain round trip funded by a flash loan |
| **Price discrepancy** | The basis-point difference between the highest and lowest |
| **Price heartbeat** | One probe of every configured venue and pair on every chain |
| **Venue** | One quotable pool, aggregator or protocol on one chain, identified by |
| **Executable route** | A same-transaction two-leg route on one chain whose legs |
