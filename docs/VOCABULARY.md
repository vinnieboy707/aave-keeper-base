# VOCABULARY — the index of words this system is allowed to use

This file is **normative**. It is the list of the words that carry money, state or evidence, one definition each, plus
the words this project does **not** own. Where a comment, a log line, a table cell or another document uses one of these
words differently, that use is the bug, not this file.

Its companion is [GLOSSARY.md](GLOSSARY.md): this file says **which** words exist and what each one means in one
sentence, and the glossary gives the long explanation, the formula and the failure mode. If the two disagree, both are
wrong until they agree in one commit.

Three rules govern every entry.

1. **One word, one meaning.** A second meaning is a defect even when it is convenient.
2. **A number carries its scope.** `net` alone means nothing; `net (per route, at block N)` is a fact. A quantity that
   does not name its unit and its scope may not be printed.
3. **A word from another system is imported, not guessed.** A word in §5 belongs to Chronos. Using it here with a
   different meaning is how two dashboards disagree while both are "right".

The second column of the index is the **canonical form**: the spelling the code and the UI must use. A synonym in the
banned column is refused by review, not by a parser; §6 says what is checked by machine.

---

## 1. Index — the money words

| # | Word | Canonical form | Definition | Anchor |
|---|---|---|---|---|
| 1 | collateral | `collateral` | Assets supplied to a lending market that secure an outstanding debt; encumbered, not freely withdrawable | `src/market.ts` |
| 2 | debt | `debt` | The outstanding borrowed amount in the borrowed asset, variable plus stable per reserve | `src/market.ts` |
| 3 | scaled balance | `scaledBalance`, `index` | Storage amount times the index; the product is what is owed, the raw slot is not | `getUserReserveData` |
| 4 | health factor | `healthFactor`, `HF` | The ratio that decides whether a liquidation is permitted, in 18 decimals; below `1e18` any caller may liquidate | `src/market.ts` |
| 5 | close factor | `closeFactorBps` | The largest share of one borrower's debt that one liquidation may repay, in basis points | `policy.json` |
| 6 | liquidation bonus | `liquidationBonusBps` | The discount at which the liquidator buys collateral, as a premium over repaid debt, in basis points | `src/market.ts` |
| 7 | reserve | `reserve` | One asset market inside the pool: its own interest model, risk parameters and tokens | `getReservesList()` |
| 8 | `liquidationCall` | `liquidationCall` | The Aave V3 entry point that repays debt and seizes collateral in one transaction | `contracts/FlashLiquidator.sol` |
| 9 | `debtToCover` | `debtToCover` | The exact amount of debt asset repaid, in that asset's decimals, never in USD | `src/executor.ts` |
| 10 | collateral seizure | `seized`, `receiveAToken` | The collateral handed to the liquidator; the boolean chooses the underlying asset or the aToken | `src/executor.ts` |
| 11 | flash loan | `flashLoan` | An uncollateralised loan repaid in the same transaction; it turns capital into a fee | `src/flash-fee.ts` |
| 12 | flash premium | `flashPremiumUsd`, `flashFeeBps` | The fee the flash lender keeps, read live, never assumed to be zero | `src/flash-fee.ts` |
| 13 | oracle price | `oraclePrice` | The price the protocol itself uses, in the pool's base currency, from the protocol oracle | `src/market.ts` |
| 14 | base currency unit | `baseCurrencyUnit` | The fixed-point scale of the pool's accounting currency (`1e8` on the USD pools used here) | `src/market.ts` |
| 15 | dust | `dust` | A size whose bonus is less than the fully-loaded cost of acting on it; economic, not numeric | `policy.minProfitOverGasUsd` (net >= gas (zero line)) |
| 16 | slippage | `slippageBps` | Loss between the expected and realised execution price, in basis points, from the trade's own market | `SLIPPAGE_BPS` |
| 17 | price impact | `priceImpactBps` | The part of slippage caused by the trade itself moving the pool, in basis points | `MAX_SLIPPAGE_BPS` |
| 18 | notional | `notional` | The face amount before any cost is netted off | `src/execute.ts` |
| 19 | exposure | `exposure` | Capital at risk at this instant, whether or not profit is expected | `src/ledger.ts` |
| 20 | gross | `grossBonusUsd` | Revenue before gas, slippage and fees; never called profit | `src/market.ts` |
| 21 | net | `netUsd` (per route) | Revenue after every named cost; a net figure always names its scope | `src/policy.ts` |
| 22 | realised | `realisedUsd` | Settled in cash, from a receipt, not a mark on an open position | `src/ledger.ts` |
| 23 | unrealised | `unrealisedUsd` | A mark on a position that is still open; not banked | `src/roll.ts` |
| 24 | break-even | `breakEvenBonusBps` | The bonus that exactly covers gas, slippage and failed attempts | `docs/POLICY.md` |
| 25 | drawdown | `drawdownUsd` | Peak-to-trough decline of realised capital, in the window named beside it | `src/roll.ts` |
| 26 | reconciliation | `reconcile`, `reconciled` | Proving a recorded balance against a chain read at a stated block | `npm run reconcile` |
| 27 | working capital | `workingCapitalUsd` | Funds the keeper must already hold to repay debt; the binding constraint on size | `policy.json` |

## 2. Index — the execution words

| # | Word | Canonical form | Definition | Anchor |
|---|---|---|---|---|
| 28 | keeper | `keeper` | The process that watches for a permitted condition and submits the transaction that captures it | `src/keeper.ts` |
| 29 | send / attempt | `send`, `attempt` | One transaction the keeper signs; an attempt that never got a hash is not a send | `src/execute.ts` |
| 30 | simulation | `simulation` | Running the call against current state without publishing it | `src/executor.ts` |
| 31 | revert | `revert`, `revertReason` | A transaction that failed, rolled back and still cost gas | `src/fatal.ts` |
| 32 | receipt | `receipt` | The post-inclusion record; `status = success` is the only proof execution happened | `src/ledger.ts` |
| 33 | settled | `settled` | Receipt exists, `status` is `success`, and its block is known | `docs/VOCABULARY.md` §3 |
| 34 | nonce | `nonce` | The per-account sequence number; a stuck transaction blocks every later one | `src/signer.ts` |
| 35 | gas limit | `gasLimit` | The maximum compute one transaction may use; a safety bound, not an estimate | `GAS_LIMIT` |
| 36 | base fee | `baseFee` | The L2 fee every transaction pays to the protocol; not a bid, identical for every competitor | `docs/POLICY.md` |
| 37 | priority fee | `priorityFee` | The only part of the fee that orders transactions inside one block; the bid | `src/bidder.ts` |
| 38 | block tag | `blockTag` | Which block a read is evaluated at: `latest`, `safe`, `finalized` or a number | `src/market.ts` |
| 39 | MEV | `mev` | Value taken by reordering or inserting transactions around others | `docs/COMPETITION.md` |
| 40 | searcher | `searcher` | An actor that competes for that value; this system is one when it sends | `docs/FRONT-RUNNING.md` |
| 41 | atomicity | `atomic` | All state changes commit or none do; the property a flash loan depends on | `contracts/` |
| 42 | idempotency | `idempotencyKey` | A repeated operation does not repeat its effect; the key is the transaction hash | `src/ledger.ts` |

## 3. Index — the money-system words

| # | Word | Canonical form | Definition | Anchor |
|---|---|---|---|---|
| 43 | invariant | `invariant` | A property that must hold at every observable moment and halts the system when violated | `src/policy.ts` |
| 44 | circuit breaker | `breaker` | An automatic stop triggered by a measured condition, turning unbounded loss into bounded loss | `src/policy.ts` |
| 45 | kill switch | `STOP`, `killSwitch` | The operator's global stop, independent of the subsystem that failed | `STOP` file |
| 46 | fail loud | `failLoud` | Refuse, name the exact fix, exit non-zero; never substitute a value | `src/fatal.ts` |
| 47 | fail closed | `failClosed` | An unverifiable precondition refuses the action | `src/executor.ts` |
| 48 | fail safe | `failSafe` | Reach a state that cannot lose money even if function is lost | `src/executor.ts` |
| 49 | silent failure | `silentFailure` | A failure that looks like success; the canonical case is an RPC outage reading as "0 liquidatable" | `docs/STRICT.md` |
| 50 | degraded mode | `degraded` | Deliberately reduced function, stated in the logs, never inferred | `src/self-repair.ts` |
| 51 | retry with backoff | `backoff` | Retry after growing, randomised delays, with a budget; exhaustion is a failure | `src/rpc-pool.ts` |
| 52 | timeout | `timeoutMs` | The maximum wait before a dependency is treated as failed | `src/rpc-pool.ts` |
| 53 | blast radius | `blastRadius` | The assets and systems one failure can reach, bounded by one key, one cap, one purpose | `docs/SECURITY.md` |
| 54 | least privilege | `leastPrivilege` | Each component holds only the permission its function needs | `docs/KEYS.md` |
| 55 | segregation of duties | `segregation` | No single actor both initiates and approves a movement of funds | `docs/MONEY-HANDLING-STANDARD.md` |
| 56 | policy as code | `policy` | Limits as executable rules evaluated per action, not documented intentions | `policy.json` |
| 57 | immutable audit trail | `auditTrail` | An append-only, hash-chained record of actions, inputs, signer and outcome | `logs/audit.jsonl` |
| 58 | seal | `seal` | The recorded hashes of the tree; verifying recomputes them, and a mismatch is a hard failure | `data/api-map.json` |
| 59 | drift | `drift` | Divergence between declared and actual state, found by comparison, never assumed away | `npm run integrity` |
| 60 | failLoud | `failLoud` | The canonical spelling of §46 in code and in the shared vocabulary | `src/fatal.ts` |
| 61 | arbitrage | `arbitrage` | A same-transaction, same-chain round trip funded by a flash loan that buys and sells the same or a provably equivalent asset across venues and has net strictly above zero after all eight required cost terms; cross-chain moves, overnight inventory, liquidation bonuses and unpriced legs are not arbitrage | `docs/definitions/arbitrage.md` |
| 62 | price discrepancy | `priceDiscrepancyBps` | The difference in basis points between the highest and lowest live same-chain venue price for one canonical pair, before any fee or cost; a discrepancy alone is not profit | `src/arb-heartbeat.ts` |
| 63 | price heartbeat | `arbHeartbeat` | One all-venue, all-pair, all-chain price probe at a pinned block or slot that returns every price and compares every same-chain pair; a failed read is FAILED and never zero | `src/arb-heartbeat.ts` |
| 64 | venue | `venue` | One quotable pool or aggregator on one chain with its quoter, pool address and measured fee, named by a stable `venueId` | `src/arbitrage.ts` |
| 65 | executable route | `executableRoute` | A same-chain two-leg route whose both legs the canonical FlashLiquidator.execute(Route) accepts (same router and factory, both pools allowlisted); a quote-only pair is not an executable route | `contracts/FlashLiquidator.sol` |
| 66 | block heartbeat candidate | `CANDIDATE_NOT_PROVEN` | A same-chain token cycle found from configured pairs that still needs a quote on every leg and an eight-term net above zero before it is an opportunity; it is a candidate only | `src/block-heartbeat.ts` |
| 67 | insufficient venues | `INSUFFICIENT_VENUES` | Heartbeat route status for a pair with fewer than two quotable venues, so no price gap is computed and no profit is claimed | `src/arb-heartbeat.ts` |
| 68 | profitable route | `PROFITABLE` | Heartbeat route status for a quoted route whose net after all eight required cost terms is strictly above zero; the plan stays unsigned | `src/arb-heartbeat.ts` |
| 69 | agent fleet gate | `check:agent-fleet` | The read-only gate that validates the eight-agent fleet config, all-open queues, wiring, store and stale open messages | `scripts/agent-fleet.ts` |

| 70 | complete | `complete` | A project, component or item is complete only when its full check was run on the current code, exited 0, and showed every test passed, strict lint clean, strict TypeScript clean and strict Python clean (each where the project uses that language or tool); a check that was not run, was skipped, or did not exit 0 means not complete, and a code change after the check makes the claim out of date until the check is run again. | `scripts/complete-check.ts` |

---

## 4. Words this file shares with Chronos

These words exist in both projects, with **one** meaning. A change to one of them is a two-repository change: the same
commit series must state the old meaning, the new one, and every call site that moved.

| Word | Same meaning in both | Where Chronos defines it |
|---|---|---|
| seal | hashes of the tree, recomputed and compared, mismatch is hard failure | `VOCABULARY.md` §14 |
| drift | declared state against actual state, found by comparison | `npm run integrity` (both trees) |
| invariant | a checked property that halts when violated | §18 there, §43 here |
| settled | receipt exists, status is success, block known | §21 there, §33 here |
| reconciled | a realised figure recomputed from the receipt alone, both parts finite | §22 there, §26 here |
| drawdown | realised loss in a named window, never an expected one | §23 there, §25 here |
| fail loud | refuse, name the fix, exit non-zero | §24 `failLoud` there, §46 here |
| strict mode | the audit's own standard, measured at one commit, never declared | §27 there, `docs/STRICT.md` here |
| kill switch | operator stop that survives the failed subsystem | §45 here |

## 5. Words Chronos uses that this project must not redefine

Chronos is the second system in this pair. These words are its words. They appear in this project's documents only
inside a sentence that names Chronos, and they never describe this keeper's own state.

| Word | Means in Chronos | Do not use it here for |
|---|---|---|
| gap | a measured price discrepancy on one route at one block, in bps, before the flash premium | the liquidation bonus, or a missed position |
| candidate / opportunity | a screened route before approval / after approval | a borrower who can be liquidated |
| blocker | the one highest-priority reason a candidate was not approved, from seven names | an error, a revert reason, or a problem |
| scan / cycle / episode | one pass / one route within a pass / one run in one mode | this keeper's loop, a sweep, or a process run |
| mode (SHADOW / LIVE / held) | the console's sending state | `DRY_RUN`; this keeper's dry run is `DRY_RUN` |
| stage vs step | `stage N of 7` (can this console make money) and `Step N of 8` (launch progress) | this project's readiness or its ramp steps |
| unresolved | open with no remedy recorded; not-run counts as unresolved | a pending transaction |
| shipReady | a release claim true only when four proofs are re-run at that commit | a green `npm run verify` |
| state (of a market) | the pool's own storage at a block | a borrower's health |
| approved | a candidate that passed every gate, eligible to be simulated and, in LIVE, sent | a borrower who is liquidatable |
| executable / sendable | a venue with an adapter in the deployed contract / a leg that is executable, within the leg limit, approved and gas-ready | this keeper's readiness for a send |
| routeReady | this route is quotable at the current block; never a bare ready | a borrower's health factor above 1 |
| confirmed | a person typed YES at a prompt; no automation sets it | a settled transaction |
| problem / alert / incident | a failing health check / one notification about it / an open escalation for a person | a revert, a warning, or a halt |

## 6. What is checked, and what is not

Checked by machine:

- `npm run check:docs` — every link and anchor in this file resolves, and every `npm run` name exists.
- `npm run check:constants` — a documented number that also lives in `policy.json` must agree with it.
- `npm run integrity` — every function named in the anchor column exists, and the map's hashes match the tree; a doc
  constant that drifts fails there too.
- The Chronos side enforces its own list with `test/vocabulary.test.cjs`; the shared rows in §4 are the contract between
  the two files.

Not checked by machine, and therefore by review: whether a sentence uses a word in a second meaning. The rule is §1,
and the reviewer's question is the one this file exists to make answerable — **which word, and which definition?**

## Changing a definition

A definition changes the way code changes: one commit, the old meaning, the new meaning, and every call site migrated in
the same commit. A definition that changes while its call sites do not is the defect this file exists to prevent.
