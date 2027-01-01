# Vocabulary — Enterprise-Grade Definitions for On-Chain Money Handling

Every term below is defined the way it has to be understood when real funds are at
stake: what it *is*, what it *does to money*, and what breaks when it is wrong.

Two rules govern this document.

1. **A number is either measured or declared, never implied.** Every quantity must
   trace to (a) a chain read, (b) an operator-set configuration with explicit units,
   or (c) arithmetic over (a) and (b). A number with none of those three is a
   placeholder, and a placeholder in a money path is a defect.
2. **A failure must be louder than a success.** Silence is indistinguishable from
   "nothing to do", and "nothing to do" is the most expensive lie a financial system
   can tell. See §5.

Terms marked **(this system)** are implemented in `src/`, with the file named.

---

## 1. Position Mathematics

**Collateral** — Assets supplied to a lending market that secure an outstanding debt.
Collateral is not a balance the borrower can freely withdraw; it is encumbered up to
the borrowed amount. In Aave, supplied assets are represented by aTokens that accrue
interest, and only count toward borrowing power when the reserve is enabled as
collateral by that user.

**Debt** — The outstanding borrowed amount, denominated in the borrowed asset. Aave
tracks two modes: **variable-rate debt** (rate resets with market utilisation) and
**stable-rate debt** (fixed at borrow time, capped in aggregate). Both count against
solvency. Total debt is `variableDebt + stableDebt` per reserve, summed across
reserves in the pool's base currency. *(this system: `src/market.ts` sums both.)*

**Scaled balance / index** — Debt and aToken balances are stored as "scaled" amounts
multiplied by a monotonically increasing index. The stored number is not the amount
owed; the product is. Reading the raw storage slot and treating it as principal
understates debt by the accrued interest and is a common source of wrong
liquidations. Always read the resolved balance. *(this system: reads
`getUserReserveData`, which returns resolved balances.)*

**Accrued interest** — Interest that has been earned by the protocol since the last
index update, realised on any interaction. It changes the *size* of the debt at the
moment of liquidation, so `debtToCover` must be computed from a fresh read, not from
a cached one.

**LTV (loan-to-value)** — The maximum fraction of an asset's value that may be
borrowed against it at origination, in basis points. LTV governs *new* borrowing. It
is not the number that decides liquidation.

**Liquidation threshold** — The fraction of collateral value below which a position
is considered unsafe, in basis points. This, not LTV, is the divisor in the health
factor. A position can be non-borrowable and still healthy, or borrowable and already
liquidatable.

**Health factor (HF)** — The single number that decides whether a liquidation is
permitted:

```text
HF = Σ (collateral_i × price_i × liquidationThreshold_i) / Σ (debt_j × price_j)
```

Returned by `getUserAccountData` as an 18-decimal integer. `HF ≥ 1e18` means no
liquidation may occur and `liquidationCall` reverts. `HF < 1e18` means any caller may
liquidate. HF is a *ratio*, not a probability: HF = 0.999 is not "almost safe", it is
already in violation, and the position can be seized in the next block. *(this
system: `src/market.ts`, `accountData()`.)*

**Close factor** — The maximum share of a borrower's debt a single liquidation may
repay, in basis points. Aave's standard is 5000 bps (50%); positions below HF 0.95
permit 100% in v3.1+. Repaying less than the maximum is allowed but economically
wasteful; repaying more reverts. *(this system: `CLOSE_FACTOR_BPS`, default 5000.)*

**Liquidation bonus** — The discount at which a liquidator acquires the borrower's
collateral, expressed as a premium over the repaid debt: 10 500 bps means the
liquidator receives 5% more collateral value than debt repaid. This bonus *is* the
gross revenue of a keeper. It is per-reserve and must be read from
`getReserveConfigurationData`, never assumed: stable pairs pay ~4.5–5%, volatile
collateral pays 7.5–10%. *(this system: `src/market.ts`, `reserveMeta()`.)*

**Liquidation penalty / protocol fee** — The portion of the bonus retained by the
protocol treasury rather than the liquidator. On Aave V3 the liquidator keeps the
full configured bonus; on other venues a protocol cut applies. Ignoring it
overstates profit.

**Collateral seizure / `receiveAToken`** — On liquidation the liquidator chooses to
receive either the underlying collateral asset (`false`) or the interest-bearing
aToken (`true`). Receiving the underlying requires the pool to have liquid underlying
liquidity at that instant; receiving aTokens avoids that constraint and can be
redeemed later. *(this system: passes `false`; that choice depends on pool liquidity
at execution time and is the first thing to revisit if liquidations revert with
insufficient-liquidity errors.)*

**Reserve** — A single asset market inside the pool: its own interest model, risk
parameters, aToken, debt tokens and oracle feed. Risk parameters are per-reserve, so
"the pool's liquidation bonus" does not exist; there is only a bonus per reserve.
*(this system: discovers the full reserve set via `getReservesList()`.)*

**Reserve factor** — The share of borrower interest routed to the protocol treasury.
It reduces supplier yield, not liquidator revenue, and is not part of keeper PnL.

**eMode (efficiency mode)** — A category that raises LTV and liquidation thresholds
for correlated assets (e.g. stablecoins against each other). Health factor already
accounts for it; a keeper that recomputes thresholds manually will disagree with the
protocol and misjudge the position.

**Isolation mode / siloed borrowing** — Risk modes restricting which assets a
borrower may use as collateral or borrow. They change what is liquidatable even when
HF looks normal, which is why the protocol's own `getUserAccountData` must be the
source of truth rather than a locally reconstructed model.

**Oracle price** — The price the protocol itself uses for collateral and debt
valuation, in the pool's base currency. A keeper must price positions with the
protocol oracle; using an exchange price means computing a different health factor
than the one that will decide the revert. *(this system: `AaveOracle.getAssetPrice`,
8-decimal USD.)*

**Base currency unit** — The fixed-point scale of the pool's accounting currency.
On Aave V3 USD pools it is `1e8`. Treating the value as `1e18` understates every USD
figure by ten orders of magnitude.

**Stale price / oracle deviation** — A feed that has not updated within its heartbeat,
or whose value diverges from the market. Aave can gate liquidations on a price-oracle
sentinel; a stale feed can make a position look liquidatable while the call still
reverts. A repeated revert with unchanged inputs is an oracle condition, not a bug in
the caller.

**Deficit / bad debt / insolvency** — The state where collateral value no longer
covers the debt at the liquidation threshold, so even full seizure leaves the protocol
short. Bad debt is a protocol-level loss, not a keeper opportunity: the liquidator is
still paid the bonus on whatever is seizable, but the residual debt is written off.
A keeper's capital is at risk if it repays debt whose collateral cannot be seized.

**Dust** — A position or balance too small to be worth the gas to act on. Dust is
defined economically, not numerically: it is any amount whose liquidation bonus is
less than the fully-loaded cost of the transaction. *(this system: the `policy.minProfitOverGasUsd`
gate: net after gas must be above zero — `minProfitOverGasUsd` is 0 since m321 — not an
arbitrary balance threshold.)*

**Flash loan** — An uncollateralised loan that must be repaid within the same
transaction, used to fund liquidations without working capital. It converts a capital
requirement into a fee. *(this system: every live send is flash-funded. The policy
refuses direct funding — `requireFlashFunding` in `policy.json`, enforced in
`evaluate()` as the `requireFlashFunding` rule. Balancer V2 is the zero-fee lender
and the fee is read live in `src/flash-fee.ts`, never assumed.)*

---

## 2. Execution

**Keeper** — An autonomous process that watches a protocol for a condition it is
permitted to act on and submits the transaction that captures the reward. A keeper is
paid for *being correct first*, so its economics are latency, correctness and cost —
in that order.

**`liquidationCall`** — The Aave V3 entry point:

```solidity
liquidationCall(
  address collateralAsset,  // collateral to seize
  address debtAsset,        // debt to repay
  address user,             // borrower
  uint256 debtToCover,      // units of debtAsset, not USD
  bool    receiveAToken     // deliver aTokens instead of underlying
)
```

Every argument is validated on-chain. `debtToCover` is in the debt asset's own
decimals; passing a USD figure or the wrong decimals either reverts or repays a
nonsensical amount. *(this system: `src/keeper.ts`, `executeLiquidation()`.)*

**`debtToCover`** — The exact amount of debt asset the liquidator repays. Must be
≤ the borrower's debt and ≤ close-factor limit. It determines collateral seized:
`seized = debtToCover × debtPrice / collateralPrice × (1 + bonus)`.

**Allowance / `approve`** — ERC-20 permission for the pool to transfer the
liquidator's tokens. Without sufficient allowance the call reverts on transfer. An
infinite approval removes a future transaction but permanently grants the spender
access to that token balance; a per-liquidation approval costs one extra transaction
and one extra failure point. Both are defensible; unconsidered is not.

**Nonce** — The per-account sequence number. A stuck transaction blocks every later
one from that key, which is why an execution wallet must never be shared with manual
activity.

**Gas limit** — The maximum compute a transaction may consume. Too low reverts after
paying for the work done; too high only raises the deposit requirement. It is a safety
bound, not an estimate. *(this system: `GAS_LIMIT`, also used to price gas in the
profit estimate.)*

**Gas price / base fee / priority fee** — On Base nothing is burned. The L2 base fee
accrues to `BaseFeeVault`, the priority fee to `SequencerFeeVault` (the block's
coinbase), and the L1 security fee to `L1FeeVault`. So the base fee is a protocol tax,
identical for every competitor, and only the **priority fee** is a bid — one that
orders transactions *inside* a single 200 ms block. Base snapshots its txpool when a
block starts building, so a transaction arriving mid-block waits for the next one
"whatever priority fee it pays": latency decides *which* block, the bid only decides
your place in it. The L1 security fee scales with calldata size and is never biddable.
Check receipts: `gasPrice × gasLimit` alone underestimates cost on an L2.

**Transaction simulation** — Executing the call against current state without
publishing it (`eth_call` / `eth_estimateGas`). Simulation proves the call *as
constructed* would succeed at that block; it does not reserve the state, and anything
can change before inclusion. It eliminates argument and parameter errors, not
competition. *(this system: simulates before every live send.)*

**Revert / revert reason / custom error** — A transaction that fails and rolls back
all state changes, costing gas. Custom errors (e.g. `HealthFactorNotBelowThreshold`)
are decodable; a bare revert with no data means the failure must be diagnosed from
context. A revert is information, never noise.

**Receipt / status / logs** — The post-inclusion record. `status = success` is the
only proof execution happened; a submitted hash proves nothing, and a "pending"
transaction can still fail. Any state change a system records about itself must be
derived from a receipt. *(this system: waits for the receipt and throws on non-success.)*

**Confirmations / finality / reorg** — A block is probabilistic until finalised. A
reorg can remove a transaction that appeared successful, so value moved on one
confirmation is not settled value. L2s have their own finality schedule relative to
L1.

**Atomicity** — All state changes in a transaction commit or none do. This is what
makes flash-loan liquidations safe and what makes partial liquidation impossible:
either the debt is repaid and collateral seized, or nothing moved.

**Idempotency** — The property that repeating an operation does not repeat its
effect. On-chain, a liquidation is naturally idempotent because the second attempt
reverts on already-healthy state; off-chain bookkeeping is not, and must be keyed by
transaction hash. *(this system: an idempotency key is the tx hash; the ledger never
records an action without one.)*

**Working capital** — Funds the keeper must already hold to repay debt. It is the
binding constraint on position size, and the reason `policy.maxDebtToCoverUsd` exists:
a keeper that cannot fund a $50k liquidation must not attempt one. *(this system:
`policy.maxDebtToCoverUsd` of $5,000,000, the measured Balancer capacity and a
per-asset balance check.)*

**Slippage / price impact** — The difference between expected and realised execution
price, from market movement and from the trade's own effect on the pool. For a keeper
it appears when converting seized collateral back to the debt asset. It is a cost, and
must be budgeted, not hoped away. *(this system: `SLIPPAGE_BPS`, subtracted from gross
bonus.)*

**MEV / searcher / frontrun / backrun / sandwich** — Value extracted by reordering or
inserting transactions around others. A sandwich brackets a victim's swap to move its
price. For liquidations, competing keepers race to be first; the loser pays gas for a
revert or simply gets nothing. Private orderflow and priority fees are the standard
mitigations.

**Block tag** — Which block a read is evaluated against: `latest`, `safe`, `finalized`,
or an explicit number. `latest` is fastest and least stable; `finalized` cannot be
reorged. Execution decisions need `latest`; accounting and reconciliation should use a
finalised tag.

**Multicall / batching** — Bundling many reads into one RPC request (or one on-chain
`Multicall3` call). It reduces round trips and rate-limit exposure; it does not make
the reads atomic with respect to each other, so a batch can return values from the
same block yet still be internally inconsistent if a price changes mid-block.

**RPC / provider / rate limit (HTTP 429) / failover** — The gateway to chain state.
Public endpoints throttle `eth_getLogs` and `eth_call`, and a throttled read is
indistinguishable from a healthy one unless the error is surfaced. Failover across
providers, plus shrinking the request, is the correct response to a 429 — retrying the
same oversized request is not. *(this system: `RPC_URL` accepts a list and fails over;
`src/borrowers.ts` halves a refused log range.)*

**Event log / topic0 / indexed parameter** — Logs are the chain's write-only audit
trail. `topic0` identifies the event signature; indexed parameters are filtered
directly in the request, non-indexed ones must be decoded from data. Borrower
discovery depends on the `Borrow` event's indexed `onBehalfOf`. *(this system:
`src/abi.ts`, `src/borrowers.ts`.)*

**Function selector / ABI** — The 4-byte identifier of a function and the encoding
schema of its arguments. A wrong selector calls a different function; a wrong ABI
decodes correct data into wrong numbers.

---

## 3. Money, Accounting and Risk

**Notional** — The face amount a position is denominated in, before netting. A $13k
repayment is notional; the bonus earned on it is not.

**Exposure** — The capital at risk at any instant. For a keeper: debt repaid plus gas
paid, until the seized collateral is sold. Exposure exists even when expected profit
is positive.

**Gross vs net PnL** — Gross is revenue before costs; net is after gas, slippage, fees
and failed-transaction cost. Only net pays for anything. Quoting gross bonus as
"profit" is the most common false claim in liquidation tooling.

**Realised vs unrealised PnL** — Realised is settled in cash; unrealised is a mark on
an open position. A keeper that seizes collateral has an unrealised position until it
sells it; the bonus is not banked at seizure.

**Cost basis** — The price at which an asset was acquired, used to compute realised
PnL. For seized collateral, cost basis is the debt repaid per unit seized, including
the liquidation bonus.

**Break-even** — The minimum bonus that covers gas, slippage and failed-attempt cost.
Below it, a "successful" liquidation loses money.

**Drawdown** — The peak-to-trough decline in capital. A strategy with positive
expected value can still be un survivable if its drawdown exceeds available capital.

**Risk-adjusted return** — Return divided by the risk taken to earn it. Two keepers
with the same monthly PnL are not equivalent if one required 20× the capital.

**Reconciliation** — Proving that recorded balances match on-chain reality. Every
internal ledger must be reconcilable to a block height; an unreconciled balance is an
unknown, and an unknown balance is a stop condition, not a rounding error.

**Treasury segregation / hot-cold split** — Keeping operational funds (hot, online,
signing) separate from reserves (cold, offline). The hot wallet holds only what the
next few operations need, so a key compromise has a bounded cost.

**Signer / HSM / KMS** — The key that authorises value movement. A signer in a
process environment variable is a development posture; production requires a hardware
or managed key with an auditable access policy.

**Fee drag / gas drag** — Cumulative transaction costs as a share of gross revenue.
High-frequency strategies die of fee drag long before they die of bad calls.

**Expected value** — Probability-weighted outcome across win, loss and revert. A
strategy that wins 20% of races with a 10× payout can be superior to one that wins
90% with 1.02×, and only EV distinguishes them.

---

## 4. Numbers: Measured, Declared, Derived

A financial system must be able to answer "where did this number come from?" for every
number it prints. The permitted provenances are exactly three.

| Provenance | Meaning | Example in this system |
|---|---|---|
| **Measured** | Read from chain or a receipt this run | health factor, debt balance, oracle price, liquidation bonus, gas price |
| **Declared** | Operator configuration, with units in the name | `GAS_LIMIT=2500000`, `SLIPPAGE_BPS=30`, `PROFIT_FLOOR_BPS=1` |
| **Derived** | Arithmetic over measured and declared values, reproducible by hand | `netUsd = grossBonus − gas − slippage` |

Anything else is a **placeholder**, and placeholders are forbidden in money paths.
Specifically:

- No hardcoded gas cost. (`$0.04` in a profit formula is a placeholder; it is wrong
  the moment the L1 data fee moves.)
- No hardcoded liquidation bonus. (`5%` is a property of a specific reserve at a
  specific time, not of Aave.)
- No placeholder addresses. An address that is not a real counterparty must not be
  defaulted into a config.
- No synthetic prices, mock RPC, seeded balances, or fixture data in the running
  system.

A declared value is a *hypothesis under test*, and must be labelled as such. A
measured value is a *fact about the world*. Conflating them is how systems report
profits that never existed.

**Current declared values and their justification**

| Setting | Value | Why this value |
|---|---|---|
| `CLOSE_FACTOR_BPS` | 5000 | Aave's protocol maximum for HF ≥ 0.95 |
| `SLIPPAGE_BPS` | 30 | Operator assumption dated 2026-12-21 (not a measured figure): 30 bps is set aside for taker cost on the deep Base majors; raise for thin collateral |
| `GAS_LIMIT` | 2500000 | Policy ceiling, not a measured median. Measured medians: 1,140,000 gas (4,081 Base receipts, blocks 54,050,000–67,079,583, read 2026-12-07, `docs/PROFIT-AUDIT-REAL.md:117`) and 823,671 gas (9 Base liquidations, blocks 66,176,414–66,176,501, read 2026-12-21 11:24:46 PST, `data/base-gas-tips-2026-12-21.json`) |
| `PROFIT_FLOOR_BPS` | 1 | The owner's 1 bps target and repo default; operator assumption dated 2026-12-17 22:29 PT with no source URL (recorded in this repository only); leave it unset and the keeper and preflight adopt the contract's `minProfitBps`; set it to pin and a mismatch refuses to start |
| `policy.minProfitOverGasUsd` | 0 | The profit floor above zero is removed (m321, Chenzo, 2026-12-23): net after gas and swap cost must be above zero; a positive value is refused at policy load |
| `policy.maxDebtToCoverUsd` | 5000000 | Ceiling above the measured depth; the trade is sized by the measurement, not this |
| `policy.maxGasPriceGwei` | 50 | Base congestion ceiling; above it the keeper waits |

---

## 5. Failure Vocabulary

**Fail loud** — A failure must produce a signal proportional to its consequence:
a typed error, a non-zero exit code, a log at error level, and a stop if the process
can no longer be trusted. The test of "loud" is whether an operator who is not
watching would still find out.

**Fail closed** — When a control cannot verify a precondition, it refuses the action.
The default state of a money system is *stopped*, not *guessing*.

**Fail safe** — Reaching a state that cannot lose money (e.g. abandoning a
transaction before signing) even if functionality is lost.

**Fail open** — Continuing without the failed control. Never acceptable for
authorisation, balance checks or reconciliation.

**Silent failure** — A failure that produces the same observable state as success.
The canonical example: an RPC outage yields zero borrowers, and the bot reports
"0 liquidatable" — identical to a quiet market. Silent failure is more dangerous than
an outage because an outage is noticed.

**False negative (monitoring)** — A real condition the system failed to detect:
a liquidatable position missed because its read errored. In a keeper, false negatives
are the primary loss mode; false positives only cost gas.

**Invariant** — A property that must hold at every observable moment, e.g. "recorded
debt never increases without a matching borrow event" or "the hot wallet balance never
exceeds the operational cap". Invariants are checked, not assumed, and a violated
invariant halts the system.

**Circuit breaker** — An automatic stop triggered by a measured condition: consecutive
failures, gas above ceiling, loss above threshold, oracle divergence. It converts
unbounded loss into bounded loss.

**Kill switch** — A human-authorised global stop that supersedes all automation. It
must work while the system is degraded, which means it cannot depend on the same
subsystem that failed.

**Blast radius** — The set of assets and systems a single failure can affect. Bounded
by segregation: one key, one token balance, one cap, one purpose.

**Degraded mode** — Deliberately reduced functionality when a dependency is impaired
(read-only, no new positions, tightened caps). It must be explicit in logs and
metrics, not inferred.

**Backpressure** — Slowing intake when downstream capacity is exceeded, instead of
queueing until collapse. For a keeper: fewer borrowers per pass, not a growing
backlog of stale reads.

**Retry with backoff and jitter** — Repeating a failed operation after increasing
delays, randomised to avoid synchronised retry storms. Bounded: a retry budget must
exist, and exhaustion is a failure, not a loop.

**Timeout** — The maximum time to wait for a dependency before treating it as failed.
A missing timeout is an unbounded hang, and an unbounded hang is a silent failure with
extra steps.

**Liveness / readiness / health check** — Respectively: the process is running; it can
serve traffic; it is functioning. A keeper that is alive but unable to read chain
state is *not* ready, and must report that.

**SLI / SLO / SLA / error budget** — Indicator (measured quality), objective (target),
agreement (external promise), and the permitted shortfall. Example SLI: fraction of
borrower reads that succeed. SLO: 99.9% per pass. Error budget: the 0.1% that may
fail before the system stops treating itself as healthy.

**MTTD / MTTR** — Mean time to detect and to recover. Detection is the term that
actually protects capital; a fast recovery from an undetected failure is worthless.

**Postmortem (blameless)** — A written account of what failed, the timeline, the root
cause and the control that would have caught it. Its output is a changed system, not a
changed person.

**Rollback** — Restoring the previous known-good state. On-chain, transfers are not
reversible; rollback applies to *system* state (config, code, caps), which is why code
and configuration must be versioned like money.

**Canary** — Running a change on a small, bounded slice before full deployment. For
money systems the slice is capital, not traffic.

**Drift** — Divergence between declared and actual state: config differs from the
running process, or recorded balance differs from chain. Drift is detected by
reconciliation, never by assumption.

**Idempotency key** — A stable identifier that makes a repeated write a no-op. For
on-chain bookkeeping it is the transaction hash; without one, a retry double-counts.

**Least privilege** — Every component holds only the permissions its function requires.
The keeper key can liquidate; it cannot withdraw to arbitrary addresses it was not
configured for.

**Segregation of duties** — No single actor can both initiate and approve a movement
of funds. In automation, this is encoded as separate keys with separate caps.

**Policy as code** — Limits expressed as executable rules (caps, allowlists,
thresholds) evaluated on every action, rather than as documented intentions.

**Immutable audit trail** — An append-only record of every action, its inputs, its
signer and its outcome. Tamper-evident by construction (hash chain or on-chain
anchor), retained beyond the life of the process that wrote it.

**Data minimisation / GDPR / CCPA** — Collecting only the personal data a function
needs, for a stated purpose, with a retention limit. Relevant the moment wallet
addresses are joined to identities: an address is pseudonymous, a name attached to it
is personal data, and the lawful basis must exist before the join, not after.

## 5a. Arbitrage and Price Heartbeat

**Arbitrage** — A same-transaction, same-chain round trip funded by a flash loan
that buys an asset (or a provably equivalent asset) on one venue and sells it on
another, where net USD is strictly above zero after all eight required cost terms:
gross output, input, flash-lender fee, both swap-leg fees, the L2/L1 data fee, the
base fee and the priority-fee bid. Cross-chain moves, overnight inventory,
liquidation bonuses and unpriced or failed legs are not arbitrage. The normative
definition and machine record are [docs/definitions/arbitrage.md](definitions/arbitrage.md)
and `data/canon/arbitrage.json`.

**Price discrepancy** — The basis-point difference between the highest and lowest
live same-chain venue price for one canonical pair at one pinned read. It is a
signal, not profit: profit requires the full round-trip net after every fee, gas,
L1 data fee and priority-fee bid to be above zero.

**Price heartbeat** — One probe of every configured venue and pair on every chain
at a pinned block or slot. It returns every price with its source and Pacific read
time, compares every same-chain pair, marks failed reads FAILED (never zero), and
prepares unsigned `FlashLiquidator.execute(Route)` calldata for every profitable
executable route. It never signs or sends by itself.

**Venue** — One quotable pool, aggregator or protocol on one chain, identified by
`venueId` with its quoter, pool address and measured fee.

**Executable route** — A same-transaction two-leg route on one chain whose legs
the canonical `FlashLiquidator.execute(Route)` accepts: both are V3 legs on the
chain's one router and factory and both pools are allowlisted. A pair that needs
another router or factory is quote-only, not an executable route.

---

## 6. Governance Vocabulary Adopted From the APEX Suite

The APEX Validation & Compliance Suite supplies a consistent vocabulary
for enterprise control. These terms are adopted here with one deliberate change:
where the suite prescribes mocked infrastructure, synthetic market data or
digital-twin simulation, this system substitutes *real mainnet reads with explicit
failure*, because simulated inputs cannot certify a system that spends real money.

| Term | Adopted meaning here |
|---|---|
| Fail closed | Unverifiable precondition ⇒ refuse the action |
| Kill switch | Operator stop that survives degraded dependencies |
| Blast radius | Bounded by one key, one cap, one purpose |
| Invariant | Checked at runtime; violation halts |
| Reconciliation | Internal ledger provable against a block height |
| Least privilege | Keeper key can liquidate, not withdraw |
| Segregation of duties | Separate signing authority from spending authority |
| Policy as code | Caps and allowlists enforced per action |
| Immutable audit trail | Append-only, hash-anchored, retained |
| Continuous certification | Health is recalculated every pass, never assumed permanent |

**Rejected from the suite, and why:** mock RPC endpoints, seeded databases, synthetic
websocket streams, historical replay as evidence, and digital-twin fidelity claims.
Each is a legitimate *test* technique and an illegitimate *production* input. A
system certified on synthetic data has certified its fixtures, not its money path.

---

## 7. Power doctrine vocabulary (lawful operating strategy)

These terms carry the 48 Laws of Power into the codebase as lawful business
strategy. The full doctrine, with one rule, one guardrail, one application and one
check per law, is [doctrine/POWER_48.md](doctrine/POWER_48.md). Every term below is
bounded by the lawful boundary in that file: no deception of counterparties, no
breaking contracts, securities or tax law, no fake claims to buyers or lenders, and
no harm to third parties.

| Term | Meaning here | Anchor in this repo |
| --- | --- | --- |
| Lawful boundary | The six rules above every power law; it wins when a law could be read as manipulation | `docs/doctrine/POWER_48.md` — "The lawful boundary" |
| Conceal intentions | Keep keys, strategy and unexecuted trade intent private; never lie about a material fact | `src/prepared.ts`, `src/alerts.ts`, `docs/KEYS.md` (Law 3) |
| Option control | Default-deny allowlists and caps; counterparts keep real choices and a clear exit | `policy.json`, `src/policy.ts` (Law 31) |
| Concentration of force | One measured edge, one best route, one next action at a time; never past a cap | `src/gas-bid.ts`, `src/market.ts` (Law 23) |
| Timing window | Act inside the reachable block and before a real deadline; wait when gas is over the ceiling | `src/gas-bid.ts`, `src/prepared.ts` (Law 35) |
| Endgame | The written definition of done and exit, including the stop and the payout path | `docs/READINESS.md`, `policy.json` (Law 29) |
| Spotless reputation | Only receipts and tests prove a result; a failed read is FAILED, never zero | `src/payout.ts`, `src/policy.ts` audit chain (Laws 5, 9, 46) |
| Boldness inside policy | Act decisively when the gate passes; refuse outside it | `src/execute.ts`, `src/prepared.ts` (Law 28) |
| Formlessness | No single venue, channel, RPC or machine is a hardcoded dependency | `src/chain.ts`, `src/multichain.ts`, `src/holdings.ts` (Laws 18, 48) |
| Root-cause closure | Fix the defect and revoke the exposure; never target a person | `docs/INCIDENTS.md`, `contracts/FlashLiquidator.sol` (Laws 15, 42) |
| Cost of a free lunch | Every grant, free tier and flash fee is priced with its strings and full cost | `policy.json`, `docs/POLICY.md` (Law 40) |

---

## 7. Status and Evidence Words

**Complete** — A project, component or item is complete only when its full check was run on the current code, exited 0, and showed every test passed, strict lint clean, strict TypeScript clean and strict Python clean (each where the project uses that language or tool); a check that was not run, was skipped, or did not exit 0 means not complete, and a code change after the check makes the claim out of date until the check is run again.
