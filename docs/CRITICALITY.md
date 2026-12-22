# Code criticality ledger

Every file in this repo is assigned to one of five tiers by **what breaks if it
is wrong**. The table below is generated from `criticality.json` by
`npm run criticality:sync`; `npm run check:criticality` (part of `npm run
verify`) fails when the code, the ledger and this page disagree.

A tier is not a label. Each one carries a verification floor and a dependency
rule that the checker enforces, so "this is important" has to survive contact
with the build.

## Why tiers instead of a list of important files

A flat list of "important files" answers the wrong question. The questions that
actually decide whether this keeper loses money are:

1. **What can move value?** Those files may not depend on anything that is only
   lightly verified.
2. **What decides whether to move it?** Those need a test per rule, because a
   rule that is not tested is a rule that will drift.
3. **What is allowed to break without costing money?** Those can be lighter, and
   saying so is what keeps the first two tiers small enough to review.

So the tiers are ordered by **blast radius**, and the dependency rule is what
stops a Tier 0 module from quietly resting on Tier 2 plumbing. This is the same
idea as a safety-integrity level (SIL) split in industrial control: the
classification is only worth anything if it constrains the architecture.

## The five tiers

| Tier | Name | What belongs | Harm if wrong | Verification floor |
| --- | --- | --- | --- | --- |
| 0 | Custody | Signs, sends or broadcasts; builds calldata that moves value; verifies money arrived; the contract itself | Irreversible loss of ETH, the flash loan, or the profit | Forge test for the contract, a unit test for every pure rule, full `verify`, `preflight` before a live send |
| 1 | Money rules | Deterministic yes/no or amount: policy, bid, funding floor, sizing, pricing, screening, sweep math, the parameters | A trade the rules meant to refuse, an overpaid bid, a losing size | Every module pinned by a test that imports it; pure where possible; the shipped `policy.json` is parsed by tests |
| 2 | Runtime control | Loop, borrower indexing, price-change detection, throttling, alerts, balance reporting, entry point | A missed position, a halted keeper, a hidden failure, a misleading report | Unit tests for pure logic; indirect coverage where it feeds a money path |
| 3 | Operator tooling and guards | Scripts, checks, CI, build config. Never imported by `src/` | A deploy or a check that lies about readiness; no funds move from here alone | Must run green in `verify`/`ready`; may not be imported by `src/` |
| 4 | Reference | Ingested provider docs and written records. Never executed | A decision made from a stale document | Read only; no runtime authority |

Two things are deliberately **not** tiers: tests and `policy.json`. Tests are
evidence attached to a tier (a pin), and `policy.json` is a Tier 1 money input.
Neither is "less important code"; they are different kinds of thing.

## Law 1 — dependency direction

A module may only depend on modules at its own tier or a more critical one, and
a Tier 0/1 module may **not** depend on Tier 2/3 at all:

| Importer tier | May depend on |
| --- | --- |
| 0 Custody | Tier 0, Tier 1 |
| 1 Money rules | Tier 0, Tier 1 |
| 2 Runtime control | Tier 0, Tier 1, Tier 2 |
| 3 Tooling | anything |
| 4 Reference | nothing (not executable) |

The reason for the stricter rule at the top: if a send path called into Tier 2
plumbing, that plumbing would silently become money-critical while being held to
a lower floor. The rule forces the promotion to be explicit — you move the file
to Tier 1 and it inherits the evidence requirement.

**This repo passes with zero exemptions.** If you add a dependency that needs
one, the checker fails and names the edge; the fix is to promote the dependency
or remove the edge, not to add a waiver.

## Law 2 — evidence, checked both ways

A Tier 0 or Tier 1 module must be **pinned**: some test file in the ledger lists
it in `pins` and actually imports it. The checker also rejects the reverse — a
test that claims to pin a module it never imports. That is what stops the ledger
from being a table of good intentions.

Consequence for new work: if you add a Tier 1 module, you add a test in the same
change or `verify` fails. If you only add a test, you must pin what it proves.

## Law 3 — purity is a claim that is checked

Modules marked `"pure": true` are asserted to have no env, filesystem, network
or console access. Purity means one unit test can prove the whole guarantee, so
it is worth claiming only when true. The checker greps for the banned calls.

## The inventory (generated)

<!-- criticality:tiers:start -->
### Tier 0 — Custody (12)

| Module | Kind | Responsibility | Tests | Known gap |
| --- | --- | --- | --- | --- |
| `contracts/FlashLiquidator.sol` | contract | Balancer V2 flash-funded Aave V3 liquidation with separated duties: the owner and operator are constructor arguments (a zero owner or one key in both roles is refused), the flash-loan callback is bound to the call that requested it, the owner receives profit under an oracle-priced floor the caller cannot lower, both approvals are revoked after use, a revocable hot operator can liquidate but not redirect, and the owner controls the pause and dust rescue. Also carries RouteExecutor: eleven flash-loan families (Aave, Balancer, Morpho, a Uniswap V3 pool, Compound Comet, Euler, Spark, a Uniswap V2 pair, Equalizer, Solo, DssFlash) through one entry point and one callback per family, each with its own sender check, a one-shot route hash, a provider-code check, a size check and up to four V3/V4 legs. | `CloseFactor.fork.t.sol`<br>`FeeReads.fork.t.sol`<br>`FlashLiquidator.fork.t.sol`<br>`FlashLiquidator.t.sol`<br>`LenderConformance.fork.t.sol`<br>`LenderConformanceMainnet.fork.t.sol`<br>`Properties.fork.t.sol`<br>`Properties.t.sol`<br>`RouteExecutor.fork.t.sol`<br>`RouteExecutorProviders.fork.t.sol`<br>`RouteExecutorProviders.t.sol`<br>`UniversalLiquidation.fork.t.sol`<br>`UniversalLiquidation.t.sol`<br>`FlashLiquidator.audit.t.sol`<br>`provider-math.test.ts` | No fork test of a full liquidation against a live unhealthy position: the close-factor branch is fork-proven with a real Vault loan and a Pool stub, because the live Pool has no liquidatable position to hand a test. The fork suite needs FORK_RPC_URL and an archive-capable endpoint. |
| `contracts/UniversalExecutor.sol` | contract | Universal route executor contract prepared for all chains; preflight and verify only until an owner approves a deploy. | `UniversalExecutor.fork.t.sol`<br>`UniversalExecutor.t.sol` | — |
| `src/abi.ts` | code | Every ABI and event the keeper encodes or decodes: pool, data provider, oracle, ERC-20, FlashLiquidator (liquidate, roles, pause, rescue), Uniswap factory and pool, and the Borrow event. | `fork-mainnet.test.ts`<br>`keeper-send-ledger.test.ts`<br>`oracle-batch.test.ts`<br>`prepared.test.ts` | No assertion that the ABI matches the deployed bytecode; deploy verifies the wiring getters only. |
| `src/chain.ts` | code | Builds the public client and the signing wallet for the chain CHAIN_ID names: Base polls every 250 ms, Ethereum mainnet every 4 s, and both keep endpoint failover. The chain comes from chainEntry(cfg.chainId), so no client can be built for a chain the config did not choose. Closes the viem WebSocket socket on a clean stop so the process exits and releases its lock. | `debt-keeper.test.ts`<br>`debt-money.test.ts`<br>`keeper-send-ledger.test.ts`<br>`prepared.test.ts`<br>`rpc-sockets.test.ts` | The live network latency order and websocket failover to HTTP are not exercised from this workspace. |
| `src/execute.ts` | code | Flash and direct execution paths: builds the call, simulates, runs the shared fresh pre-send guard right before every writeContract (fresh chain id, contract code, operator, pending nonce, balance for gas and simulation), sends with the guarded nonce, charges the daily budget only when a transaction hash exists, and passes cfg.chainId to the L1 fee reading and representative payload. On the direct path the L1 fee, caps and the gas and balance check for approve gas plus swap gas run before the approve is sent. | `debt-money.test.ts`<br>`execute.test.ts` | No end-to-end simulation against a real unhealthy position. |
| `src/executor.ts` | code | Builds one ERC-20 transfer and proves it: EIP-55 checksum, chain 8453, code hash against the deployment record, decimal-string amount and USD cap, allowlisted recipient, worst-case gas against the balance, then eth_call from the sender. Returns a plan with its own sha256, or the first named refusal. | `executor.test.ts` | The simulation is eth_call only: state that changes between the call and a real send is not covered, and no plan has been signed yet by design. |
| `src/min-profit-bps.ts` | code | Owner floor-change rules: builds only setMinProfitBps(1) calldata and refuses 0, requires chain 1, the checksummed mainnet FlashLiquidator and the cold owner, and requires the readback to equal 1. | `min-profit-bps.test.ts` | The script's confirmed send path waits on the cold owner key and is not exercised live; only the refusal paths run against the mock chain. |
| `src/owner-rescue.ts` | code | Owner ERC-20 rescue rules: the destination is locked to the cold owner, any other recipient is refused, rescueToken calldata is built only as rescueToken(token, cold owner, full balance), zero balances are skipped, and post-receipt readback rejects tokens left in the contract or a short cold-owner gain. | `owner-rescue.test.ts` | The on-chain contract still accepts any recipient; the cold-owner lock is enforced by this repo script, not by the deployed bytecode. |
| `src/payout.ts` | code | Decodes the Liquidated event and verifies the owner actually received the profit the contract reported; the verification rules are pure. | `payout-outcome.test.ts`<br>`payout.test.ts` | The owner balance-delta read in keeper.ts is not unit-tested; only the event-side verification is. |
| `src/prepared.ts` | code | Pre-signs the flash liquidation within a short TTL for the configured chain id, refuses a signing wallet built for another chain, leaves the profit floor to the contract so the payload cannot lower it, re-checks validity against the deciding read, and broadcasts the raw transaction. | `keeper-send-ledger.test.ts`<br>`prepared.test.ts` | None known. |
| `src/profit-floor.ts` | code | One dollar profit-floor formula: net after gas must be at least gas cost plus minProfitOverGasUsd (default 0.01 USD over gas, Chenzo 2026-12-17 22:29 PT); gasBudgetUsd gives the fee bid half the money left above the margin; profitFloorVerdict names the refusal. | `agents-md-numbers.test.ts`<br>`profit-floor.test.ts` | The contract still enforces minProfitBps 10 until the cold owner sends setMinProfitBps(1). |
| `src/signer.ts` | code | The single seam that decides which key signs: raw env key or encrypted v3 keystore, owner-only file checks, scrypt/PBKDF2 decryption, MAC and address verification, operator-address match, the live operator-separation law, and the one-way v3 encryption used to save the owner keystore without the plain key. | `env-names.test.ts`<br>`keeper-command.test.ts`<br>`owner-key.test.ts`<br>`signer.test.ts` | Decryption runs in the keeper process, so the key is in memory while it signs. A KMS/HSM signer is the next step for meaningful capital. |

### Tier 1 — Money rules (58)

| Module | Kind | Responsibility | Tests | Known gap |
| --- | --- | --- | --- | --- |
| `controls.json` | data | The control register: every policy key, key-safety rule and gate mapped to its enforcing anchor, its evidence and its failure outcome. | — | The register proves a control is wired and pinned; it cannot prove the test exercises every edge of the rule. |
| `data/sanctions.txt` | data | Committed OFAC ETH address list used by the fail-closed screen. | — | Staleness is not enforced: there is no maximum-age check on the list. |
| `policy.json` | data | The deployed risk parameters: limits, budget, gas ceilings, allowlists and the flash requirement. | `register-policy.test.ts` | The digest is printed but not pinned to a release tag. |
| `spec/keeper.spec.json` | data | The one machine-readable spec: the contract ABI from the compiled artifact, the live and superseded addresses, the numbers that matter, and the cause and fix of every error. docs/REFERENCE.md and docs/ERRORS.md are generated from it. | `PairQuotes.fork.t.sol` | — |
| `src/allow-paths.ts` | module | The owner allowlist step's decisions: parse a keeper path label into symbols and fees, plan the chain's list from its own reserves and live Uniswap pools, refuse a token with no code or decimals, refuse a wrong chain, a key that is not owner() or that disagrees with OWNER_ADDRESS, a balance below the estimated gas, and a read back that is one path short. | `allow-paths.test.ts`<br>`min-profit-bps.test.ts`<br>`operator-rotation.test.ts`<br>`owner-key.test.ts`<br>`owner-rescue.test.ts` | It decides; the script does the reads and the sends. On Base the keeper's bytes are the plan, so the symbol mapping matters only where a chain has its own reserves. |
| `src/attempts.ts` | module | The attempt record and failed-attempt rule used by every real and dry-run send path: one line per attempt with route, chain, size, block, quote time, amounts, fees, net USD, id and outcome. Outcome is set from net USD: positive is SUCCESS, zero or below is FAILED even when the transaction worked. A FAILED attempt is refused at write time without an audit cause and a code or policy change; a supported failed attempt writes the attempt and attempt-audit lines. Also holds the m111, m116 and m125 mainnet attempt gates; the m125 gate uses the live dollar floor net >= gas + L1 + minProfitOverGasUsd and one guard per batch-5 attempt. | `attempt.test.ts` | Live attempt writing is covered by source guards and the writer tests; no live mainnet send has exercised it. |
| `src/bidder.ts` | code | The tip for one trade: the highest priority fee the profit can pay and still leave the floor, capped by policy.maxPriorityFeeGwei, with five named refusals. | `bidder.test.ts` | The ask comes from the operator's ladder; the bidder proves it is affordable and legal, not that it is enough to win. |
| `src/bundle-preflight.ts` | module | The shared fresh pre-send check used before every writeContract in execute.ts, before sendRawTransaction for the raw pre-signed send, and as the bundle preflight: chain id, contract from the chain entry, contract code, operator role, pending nonce, full cost (bundle payment plus gas on the bundle path) and an eth_call of the signed call at the target block, each timed, with one refusal record, a loud send refused (code): reason throw and a guarded submit that cannot post on a refusal. | `bundle-preflight.test.ts` | The reads and the simulation are injected; it measures the checks, not the network time of a live relay. |
| `src/bundle.ts` | module | The pre-signed bundle decisions: per-route gas padded by 20% over a 650,000 floor and refused above the measured bound, a bid of 15% of the net capped at 0.001 ETH and refused when the remainder is under the floor, the full bundle cost (builder payment plus gas for both transactions), the builder payment address check (isAddress, getAddress, zero refused), one-block validity, one nonce one submission, a timed relay post that throws on HTTP or JSON failure, and a parallel relay submission that records FAILED without blocking the other relay. | `bundle.test.ts`<br>`floor-fee-sources.test.ts` | The signer is injected; the bundle module cannot sign. The relay post needs a network to reach a live relay. |
| `src/caps.ts` | code | The spend caps at the signing boundary, and the only constructor of an authorised liquidation. | `caps.test.ts`<br>`limits.test.ts` | — |
| `src/chain-paths.ts` | module | The one builder for a chain's swap paths: symbols from the keeper's labels, addresses from the pool's reserve list, each token checked for code and read for symbol and decimals, each hop checked for a live Uniswap V3 pool, dropped paths with one reason line, and a start refusal that names any buildable path the contract has not allowed. | `chain-paths.test.ts` | The chain reads are injected; it holds no RPC and no key. |
| `src/chains.ts` | code | One entry per chain (Base, Ethereum mainnet, Arbitrum One) with the nine addresses the keeper and the deploy load, the ten refusals (chain id, deployer, contract signer, zero address, constructor arguments, gas floor judged on the signer, a contract from another chain, a signer that is not the contract's operator, an EIP-55 checksum mismatch, and a chain entry whose FlashLiquidator is still the zero placeholder), and the on-chain verification that identifies and wires each address. | `agents-md-numbers.test.ts`<br>`chains.test.ts`<br>`fork-mainnet.test.ts`<br>`keeper-send-ledger.test.ts`<br>`rpc-endpoints.test.ts` | The guards are pure functions with tests; the live half is prove-one-run-at-a-time by npm run verify:chains, which needs an RPC. The Arbitrum entry has no FlashLiquidator deployment yet, so its zero placeholder is refused by verifyChainEntry until a deploy is recorded. |
| `src/clock.ts` | code | Formats every reported instant twice: UTC ISO and the same moment in America/Los_Angeles, for example 2026-12-18T04:03:00.000Z and 2026-12-17 08:03 PM PST. Invalid dates throw instead of printing a wrong time. | `clock.test.ts` | The zone database is the host Intl data; a host without time zone data would throw rather than guess. |
| `src/config.ts` | code | Loads .env, resolves CHAIN_ID (8453 default, 1 for Ethereum mainnet), takes every address default from that chain's entry, routes FLASH_LIQUIDATOR per chain and refuses one that belongs to the other chain, validates and bounds every parameter, normalizes PRIVATE_KEY, detects world-readable secret files, and exposes the typed Config. | `config-alias.test.ts`<br>`config-private-key.test.ts`<br>`contract-address.test.ts`<br>`core-refusal-guards.test.ts`<br>`debt-keeper.test.ts`<br>`debt-money.test.ts`<br>`debt-reads.test.ts`<br>`env-names.test.ts`<br>`hidden-prompt-refusal.test.ts`<br>`keeper-send-ledger.test.ts`<br>`prepared.test.ts`<br>`rpc-endpoints.test.ts`<br>`startup.test.ts` | Numeric bounds for gas limit, slippage and poll intervals have no per-field tests. |
| `src/debt-loop.ts` | code | Pure six-link debt loop check for one confirmed liquidation: borrower health before below 1.00 and after improved, fresh positive oracle price, successful liquidation call with our contract as liquidator and covered debt at or below requested, allowed swap path with at least one swap and output at or above minimum, owner credit at or above expected profit, and gas cost matching gas used times effective gas price within cap with net profit above floor. Each link requires source and UTC read time; a failure raises one alert. | `debt-loop.test.ts` | The check evaluates an evidence file; collection of the six live reads from a confirmed receipt is manual until the first live send exists. |
| `src/direction.ts` | code | Which way round a route pays: per-direction wins, misses and recent nets, persisted in state/directions.json, pruned by age, size and sample window, and used to stop trying a direction that has never won. | `direction.test.ts` | The record is not shared between hosts, by design: a second keeper starts with an empty book. |
| `src/dislocation.ts` | code | Spread z-score per pair against its own rolling mean and standard deviation, with named states (warming, stale-venue, noise, dislocated), a cost-gated verdict, and the pool book's activity signal. | `dislocation.test.ts` | The sample contained no known winner, so the winner-firing claim is untested rather than disproven. |
| `src/event-feed.ts` | code | Per-pool subscription feed feeding the rolling book, with per-pool exponential reconnect, named stale/degraded states and a one-line health report. | `event-feed.test.ts` | The transport is injected; the viem subscription in scripts/feed.ts is exercised only against a live endpoint. |
| `src/finish-plan.mjs` | code | The one shared mainnet finish plan: chain 1, contract, owner and operator constants, the baked mainnet alert channel, the 0.005 ETH target shared with the MIN_SIGNER_ETH default, the 21,000 transfer gas, the mainnetPreflightEnv used by gate:100 and status:mainnet so readiness reads the phone alert and role settings, and the planFunding arithmetic: sendWei first, zero gas and zero owner requirement when the operator already holds the target, and sendWei + 21,000 gas times the gas price otherwise with the exact owner shortfall and capped send. Imported by src/phone-finish.ts, src/phone-command.ts, scripts/mainnet-status.mjs and scripts/gate-100.mjs; plain ESM so node can load it without a TypeScript loader. | `mainnet-status.test.ts`<br>`phone-steps-fixes.test.ts` | Pure arithmetic only; the chain reads and gas price come from the caller. |
| `src/flash-fee.ts` | code | Reads Balancer's live flash fee: Vault getProtocolFeesCollector, then getFlashLoanFeePercentage in WAD, parsed to whole bps with every impossible value refused. | `flash-fee.test.ts` | The reading is cached for 5 minutes, so a governance change is priced within one cache window. |
| `src/flash-universe.ts` | code | The flash-loan search space: providers, fees, every lendable asset with its available size, persistence, digest, and selection by size then fee with named rejections. | `flash-universe.test.ts` | The universe is only as fresh as its discovery block; no test compares it against a live chain. |
| `src/flash.ts` | code | Uniswap V3 packed path encoding, the swap-path table and allowlist, and the per-account weETH/WETH deeper-pool selector; with a short liquidity cache. | `flash.test.ts`<br>`prepared.test.ts` | Live chain reads are not exercised; the selector and allowlist tests use fake chain reads. |
| `src/funding.ts` | code | bufferedCost / requiredBalance / assessFunding: how much ETH must exist before a send or a deploy. | `funding.test.ts` | None known. |
| `src/gas-bid.ts` | code | EIP-1559 bid: the worst-case cost of the whole gas limit must clear gas cost plus minProfitOverGasUsd; share-based tip with lost-race escalation bounded by the policy cap. | `gas-bid.test.ts`<br>`limits.test.ts`<br>`prepared.test.ts` | Escalation is unit-tested, not measured against live lost races. |
| `src/health-exact.ts` | module | Exact bigint health-factor thresholds and webhook payloads: health is computed from Aave base-currency words, scaled to the collateral token's decimals read from decimals(), and compared with bigint thresholds 1.05, 1.02 and 1.00. Payloads carry every decimal up to 18 and the watchlist entry builder covers every watched account. | `health-exact.test.ts`<br>`watch-near-alerts.test.ts` | Context reads (collateral token, debt asset, token decimals) come from the caller; this module is pure bigint arithmetic and formatting. |
| `src/hot-list.ts` | module | One owner for the keeper's hot list: every entry carries the block it was read at and the millisecond it was seen, a trigger entry is usable for the arm TTL, a sweep entry for one sweep interval, a rival's take at block N blocks a push at N or earlier, and a crossing is a health factor at or below the arm threshold. | `hot-list.test.ts` | It holds no chain state itself: freshness and rival takes are inputs from the caller. |
| `src/l1-fee.ts` | code | Prices Base's L1 data fee for a representative EIP-1559 payload at the GasPriceOracle predeploy, with a positive, logged fallback. Takes the chain id: chain 1 (Ethereum mainnet) returns a measured zero without calling the Base oracle, and the representative payload carries the same chain id (1 or 8453). | `l1-fee.test.ts` | The simulated send path prices a representative payload, not the exact signed bytes; the armed path prices the exact serialized transaction. |
| `src/landing.ts` | code | How long a bid may sit: two blocks, then the opportunity is abandoned rather than replaced, with a lagging head treated as pending rather than stale. A pure auto-replace guard refuses a used nonce and allows a stuck replacement only when policy allows. | `landing.test.ts` | The window is unit-tested; the keeper's outstanding-bid guard is exercised through the scripted client only, never against a live chain. |
| `src/ledger.ts` | code | Append-only double-entry ledger: refuses an unbalanced transaction, requires an intent before an outcome, hash-chains every line. | `debt-money.test.ts`<br>`ledger.test.ts` | No automated off-host sealing; retention is an operator procedure. |
| `src/liquidation-math.ts` | code | maxLiquidatableDebt (close factor with the small-position and 0.95 exceptions) and sizeLiquidation bonus/seize arithmetic in token units. | `liquidation-math.test.ts` | None known. |
| `src/loan-source.ts` | registry | Ranks flash-loan lenders by real cost in USD, so the 0 bps Balancer loan is chosen ahead of the 5 bps Aave loan, and names why a cheaper one cannot fill or cannot be called. | `loan-source.test.ts` | — |
| `src/logger.ts` | code | Single-line structured logging on the send path, debug gate, never-throwing metadata serialization, USD formatting, secret redaction, and terminal-only level colors and section headers that keep the plain log file format when output is not a TTY. | `debt-reads.test.ts`<br>`logger.test.ts`<br>`redaction.test.ts`<br>`terminal-style.test.ts` | Log volume and wall-clock cost under load are not measured. |
| `src/market.ts` | code | Reads account data, reserve configuration and oracle prices; prices every debt/collateral pair, selects the per-account weETH/WETH path when enabled, and returns the most profitable opportunity. | `execute.test.ts`<br>`market.test.ts`<br>`policy.test.ts`<br>`prepared.test.ts`<br>`price-usd.test.ts` | Caching windows and live RPC behaviour are exercised only through the scripted client. |
| `src/oracle-batch.ts` | code | Every reserve's Aave oracle price in one Multicall3 aggregate3 eth_call at one block, replacing one getAssetPrice per reserve: 15 calls on Base and 68 on chain 1 become one. A failed inner call is absent from the map with its reason, never a zero price, and a failed multicall falls back to the individual calls with one warn line naming the count and the block. | `oracle-batch.test.ts` | Multicall3 is proven live on chain 1 and Base (one manual read of each, 14 Dec 2026), not by CI. |
| `src/phone-command.ts` | code | The phone command's rules: the baked mainnet env and rotation target, command parser, readiness parser, liveRefusal (readiness PASS 40/40 and a funded operator), operator status lines, owner credential planner, v3 owner keystore writer with mode 600/700 and symlink/existing refusals, lock pid and keeper command-line checks, and log tail. | `keeper-command.test.ts` | The real TTY prompts and a mainnet owner rotation need the phone and owner key; the writer and refusals are tested offline. |
| `src/phone-finish.ts` | code | The one-paste phone finish rules: baked chain 1, contract, owner and operator constants; RPC_URL env refusal; dry-run default with explicit LIVE=1; chain, code and role-address refusal; owner balance gate for only the actual send plus transfer gas (zero from the owner when the operator already holds the 0.005 ETH target) with exact wei shortfall and the 0.005 ETH send cap; secret env merge that removes old keeper keystore names and writes the webhook pair; secret redaction; and the live order: fund, write the operator key and webhook pair, readiness PASS 40/40, keeper live and status/log verification. | `finish-mainnet.test.ts`<br>`hidden-prompt-refusal.test.ts`<br>`mainnet-status.test.ts` | The real hidden TTY prompts and a live mainnet send need the phone and real keys; the shell wrapper is exercised against a local fake RPC in dry and refusal paths. |
| `src/policy.ts` | code | Machine-enforced risk limits, daily budget, cooldown, breaker, kill switch, state persistence, the policy digest, and a hash-chained audit trail with a verifier. | `audit-chain.test.ts`<br>`compliance.test.ts`<br>`core-refusal-guards.test.ts`<br>`debt-money.test.ts`<br>`execute.test.ts`<br>`gas-bid.test.ts`<br>`limits.test.ts`<br>`outcomes.test.ts`<br>`policy.test.ts`<br>`prepared.test.ts`<br>`redaction.test.ts` | The chain proves tampering, not prevention: an attacker with write access can delete the whole file. Keep the sealed copies on separate storage. |
| `src/pool-board.ts` | code | Competition scoring: swaps/hour, trader diversity, staleness, depth, neighbour fee and winner contact into a 0-100 neglect score, with contested/illiquid exclusions, ranking and log-return divergence. | `pool-board.test.ts` | Weights are policy judgement, not fitted to outcomes; the score is not back-tested against realised wins. |
| `src/pool-book.ts` | code | A bounded rolling book per pool (1m/5m/1h/24h): swaps, volume, imbalance, price velocity, volatility, and blocks since the last $100 swap, with stream gaps and disappearing venues reported as gaps. | `pool-book.test.ts` | Timestamps come from block numbers, not headers; the book is only as fresh as the stream feeding it. |
| `src/prepared-routes.ts` | code | Calldata built before the trigger, plus the six named invalidations that throw it away: position gone, nonce, expiry, price, health, gas. | `prepared-routes.test.ts` | Tolerances are constants; a market that moves inside them between the check and the send is not covered. |
| `src/price-usd.ts` | code | The one ETH/USD price: CoinMarketCap, then CryptoCompare, then the Aave oracle, each read cached for sixty seconds and returned with its source and read time. A market source with no key is skipped quietly and the oracle answers without one. Tier 1 because every gas figure in dollars is built from it and src/caps.ts compares those figures against the operator's caps: a wrong price here spends real money. | `price-usd.test.ts` | Both market sources are proven against a stub fetch; no live keyed read runs in this workspace, so the two HTTP shapes are checked by the fixtures and by one manual session, not by CI. |
| `src/push-lane.ts` | code | The push lane's vocabulary and judgement: the five Aave Pool events with their topic filter, the decoder that refuses a log it cannot name, the silence limits, and the rule that a blind watch is a FAILED pass and never a quiet market. Tier 1 because src/triggers.ts (Tier 1) reads the chain through it: a decoded Borrow is an account the keeper will read, so the decoder is part of the decision, not plumbing. | `push-lane.test.ts` | The decoder is proven against synthetic logs; the five signatures are checked by reading the pool's own ABI only when a live socket delivers one. |
| `src/reconcile.ts` | code | Compares the books with a chain reading under a stated tolerance. | `reconcile.test.ts` | — |
| `src/replay-loop.ts` | code | The continuous replay engine: repeats one exact chain, venue, route and size with a fresh quote every loop; checks the policy floor, 30 bps floor, all caps, operator reserve, quote freshness and route identity; stops on a failed quote, stale quote, changed shape, two reverts in a row or the attempt limit; records a stop reason with dual UTC and California time. | `replay-loop.test.ts` | The keeper's live replay pass is event-driven and exercised through scripted tests, not a live chain; the pure loop engine is proven in isolation. |
| `src/replay.ts` | code | Decides whether a route that just won may fire again: replays only on a fresh quote that clears the policy floor and 30 bps floor, all caps and the operator reserve, rejects a reused quote, pauses 2 s after one revert, retires after two, uses mainnet-first chain priority and keeps at most eight routes. | `replay-loop.test.ts`<br>`replay.test.ts` | The pass that drives it in src/keeper.ts is exercised through the scripted client only; no test runs two ticks against a live chain. |
| `src/route-encode.ts` | code | Encodes the exact RouteExecutor calldata the keeper signs: provider id, asset, amount, legs, and the two route-level bounds. Shared fixture with the Solidity fork test. | `debt.test.ts`<br>`route-encode.test.ts` | Only single-leg routes are emitted; multi-hop plans are not yet produced by the keeper. |
| `src/route-plan.ts` | code | The cost gate in bps of debt and the provider x pool route planner: floor-unreachable, cost-above-bonus, gas cap, and a named rule for every rejected route. | `route-plan.test.ts` | The plan is not executed by the contract: provider selection is a plan until the contract supports more than one flash source. |
| `src/sanctions.ts` | code | Parses the OFAC ETH list, fails closed when it is missing or empty, and computes a digest of the screening set. | `sanctions.test.ts` | Refreshing against the live 0xB10C list is manual (`npm run sanctions:refresh`). |
| `src/secrets.ts` | code | One resolver for where a setting comes from: real environment, then the user-level secrets file ($XDG_CONFIG_HOME/aave-keeper/secrets.env, default ~/.config), then the project .env, then the .env.example defaults. Parses KEY=VALUE without printing values, records the winning layer for status, creates both files at mode 600 and repairs loose modes, and merges an exported file into the user file with a mode-600 backup. | `debt-reads.test.ts`<br>`secrets.test.ts` | No test drives `npm run status` end to end; the layer labels are exercised through secretLayer. |
| `src/send-fees.ts` | code | Fee pinning for the owner and deploy scripts: read an estimateFeesPerGas result loudly (a failed read or missing field refuses), read the signer balance loudly, price the gas at the pinned maxFeePerGas, and return the exact maxFeePerGas and maxPriorityFeePerGas a send must carry. | `send-fees.test.ts` | The source guards prove the three scripts wire the helper; only set-operator is driven end to end against a mock chain. |
| `src/sizing.ts` | registry | Sizes one trade from measured exit depth, the measured ticket floor, the hard cap and the lender's capacity, and names the binding limit when it refuses. | `sizing.test.ts` | — |
| `src/swap-pause.ts` | code | The local swap pause as a rule: no file means run, a file means paused, and a file that cannot be read means still paused. It has no write, remove or resume path, so the keeper can never end a pause on its own. | `keeper-repair.test.ts`<br>`swap-pause.test.ts` | The keeper-level proof is structural: the guard returns before any route work, but no test drives a full keeper pass against a chain. |
| `src/sweep.ts` | code | Sweep rules: the owner-only destination refusal, which non-zero tokens to move, how much ETH to keep as the gas reserve, the gas-plus-reserve refusal, and the receipt-status check. | `sweep.test.ts` | Token discovery over RPC in scripts/sweep.ts is untested; the gas refusal and receipt check are pinned by pure helper tests and source-order guards. |
| `src/terminal-style.ts` | code | Pure terminal styling for the phone keeper: TTY and NO_COLOR/CI detection, level colors, aligned fields, PT timestamps, section headers and log-line parsing, with plain text unchanged when color is off. | `terminal-style.test.ts` | A real phone terminal palette was not viewed in Termux; the ANSI codes are the standard 8-color set and the sample runs under a pseudo-TTY are the only terminal check. |
| `src/tip-shelf.ts` | code | The tip shelf: the landed tip at the p75 of the last twenty blocks, either from one eth_feeHistory request (the keeper's path) or from the block bodies it replaced, with each sample's excess over the operator floor halving every minute and the refresh off the send path. | `tip-shelf.test.ts` | The two paths weight the percentile differently (gas-weighted per block against per transaction pooled), measured on Base at block 70,223,126 as 0.005000 against 0.005629 gwei; no test compares the live shelf against the tips the keeper actually lands at. |
| `src/triggers.ts` | module | The four head triggers: a websocket head with reconnect backoff and its arrival time, one Multicall3 aggregate3 read of the watched accounts at that head, the oracle's price log filtered to the accounts that hold the moved asset, and a rival's LiquidationCall which marks the account taken and writes the missed-opportunity record. The read time in milliseconds is measured around the call. | `head-prices.test.ts`<br>`hot-list.test.ts`<br>`push-lane.test.ts`<br>`socket-url.test.ts`<br>`startup.test.ts`<br>`triggers.test.ts` | It holds no key and sends nothing: it decides what to look at and when. Feeding a crossing into the keeper's own hot list is not wired yet, so the reports measure the gap rather than close it. |
| `src/tuning.ts` | code | The bounded operational knob allowlist. Money parameters have no name here, so no file, row or prompt can reach one. | `tuning.test.ts` | A bound that is too wide is a judgement call the test cannot make. |
| `src/v3-math.ts` | code | Exact Uniswap V3 exact-input quote from sqrtPriceX96 and in-range liquidity, with price limits and a path composer. | `v3-math.test.ts` | Assumes the trade stays inside the current tick range; crossing is refused, not modelled. |

### Tier 2 — Runtime control (51)

| Module | Kind | Responsibility | Tests | Known gap |
| --- | --- | --- | --- | --- |
| `docs/AUDIT-FIVE-PROPERTIES.md` | doc | The five properties with a named test each, every division and its rounding direction, the Origin 2-wei lesson, the control table, and the risks with severity and fix. | — | — |
| `docs/PROVIDER-AUDIT.md` | doc | The eleven flash-loan families in RouteExecutor: exists on Base with the measured code size, fee model, repayment timing, callback auth check, and status per family, then every risk with severity and fix. | — | The four unproven repayment paths and the runtime bytecode size cannot be checked on this host: no forge, no funded fork borrow. |
| `src/access.ts` | module | Device-only dashboard access policy: token parsing, constant-time digest comparison, private-bind classification, session cookies and the failed-login limiter. Pure; no filesystem or network access. | `access.test.ts`<br>`debt.test.ts` | — |
| `src/account-predictions.ts` | module | Cross-sectional account risk score and tiers from current watch data, the seven ordered indicators with bad-read and single-pool refusal, the 24-hour velocity rule, and the multi-trigger acceptance rule that refuses loudly with every failed gate code. | `account-predictions.test.ts` | The score is cross-sectional and not a price forecast; current watchlist rows use the snapshot median netAnnual because that file has no netAnnual field. |
| `src/accountability.ts` | code | Log accountability: known-issue merge with no mute or dedupe suppression, fix proof requirements, VP report listing every open issue, and failed reads reported as FAILED. | `accountability.test.ts` | — |
| `src/accuracy.ts` | code | R8 accuracy and persistence: a read is a value with its source and read time or FAILED, the four-rung ladder inside the caps, two independent sources for a money number, and a send attempted once. | `accuracy.test.ts` | No existing read path calls it yet, and the 20 s and 40 s timeouts are passed to the call but not proven by a wait. |
| `src/alerts.ts` | code | Alert delivery, channel validation and key redaction. | `alerts.test.ts`<br>`redaction.test.ts` | Live delivery is only checked by keys:check, not by a test. |
| `src/balance-report.ts` | code | Report contract for balances and funding diagnosis: status line, token lines and the no-ETH/tokens-only distinction. | `balance-report.test.ts` | None known. |
| `src/borrowers.ts` | code | Rebuilds the borrower set from Borrow logs in 100-block mainnet chunks (40,000 on Base) with configured-host and measured public-host fallback, skips rpc.flashbots.net for log ranges, cools a host that answers 403 or 429 for 5 minutes after one concise line with no request body, splits ranges refused for size, and fails closed when every host refuses or is cooling. | `borrowers.test.ts` | None known. |
| `src/brain-heartbeat.ts` | code | Off-host keeper liveness writer for Cloud Brain: posts { at, state } to POST /_heartbeat with Authorization: Bearer BRAIN_TOKEN, throttled to BRAIN_HEARTBEAT_MS, non-blocking and non-throwing, with the token never in a URL or log. | `brain-heartbeat.test.ts` | No live POST to Cloud Brain runs in this workspace; the Worker route is proven by cloud-brain tests and the heartbeat client by a fake fetch. |
| `src/competition.ts` | module | The contest policy: latency budget, tip ladder, chase stop. Decides how much of the headroom a race may cost. | `competition.test.ts`<br>`timeline.test.ts` | Budgets are policy targets, not measurements of this host's RPC latency. |
| `src/crossing-eta.ts` | module | Read-only crossing ETA arithmetic: parses full-precision health, computes the health gap to 1.00, debt growth per window and block-time interpolation, and formats the figures in the documented units. Pure functions, no RPC writes and no sends. | `crossing-eta.test.ts` | ETAs are linear projections from the observed window, not guarantees; a repayment, supply change or price move resets them. |
| `src/decisions.ts` | code | Per-position, per-rule log throttle so a hot tick cannot flood the audit trail. | `decisions.test.ts` | None known. |
| `src/fatal.ts` | code | Process-level failure path: log, audit, halt, alert and exit non-zero on an uncaught error, with a bounded alert wait. | `debt.test.ts`<br>`fatal.test.ts`<br>`redaction.test.ts` | — |
| `src/fee-ledger.ts` | code | Automatic public.fee_ledger write for one confirmed keeper trade: builds the gas and flash-loan-fee rows under the configured chain name, posts them through writePublicFeeLedger, and returns a loud failure result instead of throwing into the send path. | `fee-ledger.test.ts` | A live PostgREST outage and a real chain send are not exercised; the send path runs with scripted fakes only. |
| `src/heartbeat.ts` | code | The keeper's own liveness record: an atomic JSON heartbeat (pid, time, pass) written each pass and read by self-repair, so a quiet market is not mistaken for a dead process. | `rule-gate.test.ts`<br>`self-repair.test.ts` | A clock that jumps forward on the host reads as a stale heartbeat; the pid check is what stops a wrong restart. |
| `src/holdings.ts` | code | Reads every pool reserve balance for an address through getReservesList. | `debt-money.test.ts` | Needs an RPC; only its report side is covered, by the balance CLI test. |
| `src/hub-instructions.ts` | code | Acts on the two hub instructions the keeper takes: halt writes the STOP kill switch (control R-03) and tune goes through the TUNABLES allowlist into the tuning file, loaded at the next restart. Every other action is closed refused with the reason. | `hub-ingest-fake.test.ts`<br>`hub-loop.test.ts` | A tune takes effect only after the operator restarts the keeper, as with npm run ops:apply. |
| `src/hub-loop.ts` | code | The keeper's side of the Chronos project loop: each KeeperEvent and a per-pass heartbeat as a project_events row, signed with this host's Ed25519 device key over <ts>.<body> and sent to the hub's ingest function in batches from a bounded queue; the open instructions read back from the decisions function and closed. Off unless HUB_INGEST_URL and HUB_DEVICE_KEY_FILE are set. | `hub-ingest-fake.test.ts`<br>`hub-loop.test.ts` | The live hub is proved by npm run hub:check from the keeper host, not by a test. |
| `src/index.ts` | code | CLI entry: flags, live/dry mode selection, client and wallet wiring, the chain check against CHAIN_ID, and on Ethereum mainnet the operator() read that refuses any key the contract does not name. | `header-claims.test.ts` | Flag parsing has no test. |
| `src/keeper-help.ts` | code | The phone keeper guide in pure text: every keeper command and daily npm check with a one-line description, situation hints for readiness, stale lock, stopped keeper, live block and color, the guided menu choices, and the next-step hint for status and logs. | `keeper-help.test.ts` | The interactive menu loop itself runs only in a real TTY; the tests cover the pure menu text and the piped keeper guide output. |
| `src/keeper-repair.ts` | code | Self-repair actions so far: restart a down keeper with keeper start, a pure RPC selector that returns the next host in speed order after two failures, pause swaps when sends are unsafe, prune old keeper log lines when the log is over its size limit, and resend a dead alert channel once with a failure log. | `keeper-repair.test.ts` | The caller supplies the command runner and pause file path; the phone start command itself is exercised by the Termux tests. |
| `src/keeper.ts` | code | The control loop: full sweep, hot watchlist, pre-arm, policy gate, send, payout verification, automatic fee-ledger write after a confirmed trade, budget and state updates, alerts, periodic sweep. The bundle path runs the shared preSendPreflight and the raw pre-signed path runs preSendPreparedGuard before sendRawTransaction. The armed-path L1 fee read passes cfg.chainId so mainnet returns zero without the Base oracle. | `debt-keeper.test.ts`<br>`keeper-send-ledger.test.ts` | The loop is covered with scripted fakes and through its parts; no live chain or relay send runs here. |
| `src/latency.ts` | code | One latency sample per send attempt, p50 and p95, and the verdict against the ordering unit. | `latency.test.ts` | Samples are only as good as the wall clock at both ends; a step during a send is refused, not corrected. |
| `src/limit.ts` | module | Bounded-concurrency helper shared by the keeper, the replay tool and the head-start runner: at most N calls in flight, results in input order. | `debt.test.ts` | — |
| `src/lock.ts` | code | One keeper per host: an exclusive pid lock so two processes cannot each hold a full daily budget and sign against one key. | `lock.test.ts` | A pid is only unique per boot namespace; a lock file copied to another host by hand would read as stale. |
| `src/loop.ts` | code | Writes one row per heartbeat, fill, revert and stop to public.project_events, and reads the open rows of public.project_instructions for block_recovery; returns named failures, never throws, and never prints the key. | `loop.test.ts`<br>`secret-names.test.ts` | No test hits the live project, so the server's schema and row-level rules are pinned only by this client's shape. |
| `src/money-journey.ts` | code | Money journey stages and stage-change or missed-opportunity alerts. | `money-journey.test.ts` | — |
| `src/money-policies.ts` | code | The machine-readable money policy register rows and their guarded checks. | `money-policies.test.ts` | — |
| `src/multichain.ts` | code | Reads native balances across the chains an operator might have funded and turns a Base zero into a statement about where the money actually is. | `debt-money.test.ts`<br>`multichain.test.ts` | Only native balances are scanned off-Base; ERC-20 holdings are read on Base only. Endpoints are public and unauthenticated. |
| `src/notices.ts` | code | Lifecycle notices for idle, stable, resolved and blocked states, with throttle windows. | `activation-state.test.ts`<br>`notices.test.ts` | Delivery is the caller's job; this module only composes and throttles. |
| `src/oneinch.ts` | code | Read-only 1inch Business client: Classic Swap quote (/swap/v6.1/{chainId}/quote) and Spot Price (/price/v1.1/{chainId}/{tokens}) on chains 1, 8453 and 42161, paced at 1 request per second, Bearer header only, loud named failures with the key scrubbed. Never signs or sends. | `oneinch.test.ts` | No live keyed call runs in this workspace; the HTTP shapes are proven against a fake fetch and the documented endpoints, not a live 1inch response. |
| `src/oracle-feed.ts` | code | Price baseline and bps moves for the fast path; missing data never looks like a crash. | `head-prices.test.ts`<br>`oracle-feed.test.ts` | The Multicall3 read path is not covered, only detectPriceMoves. |
| `src/outcome-logs.ts` | code | Success log and money ledger row builders with strict proof fields, USD micro arithmetic and Pacific read times; failed writes are FAILED, never zero. | `outcome-logs.test.ts` | — |
| `src/outcomes.ts` | code | isOurFault: a failed attempt counts against the keeper only when the position is still liquidatable afterwards. | `outcomes.test.ts` | None known. |
| `src/path-cache-file.ts` | module | The swap path build on disk between processes: keyed by chain, contract and block, written through a temporary file, and refused when it is stale, from the future, for another chain, contract or block, of another version, unparseable, or empty. | `path-cache-file.test.ts` | It holds no RPC and no key; a refused entry means the keeper rebuilds. |
| `src/price-hook.ts` | module | The price hook: maps the mainnet watchlist's reserves to the accounts that hold them, watches price sources over a websocket with an HTTP polling fallback, recomputes health on a price tick, names the optimal range (health at or below 1.00, debt, a route, and quoted net at or above the keeper floor), alerts once per account per 12 h and hands the account to the keeper's existing send path. | `price-hook.test.ts` | It holds no key and signs nothing; the send path and its guards stay in src/keeper.ts and src/execute.ts. The live mainnet socket and the 12 h guard against a real chain are not exercised from this workspace. |
| `src/price-shock.ts` | module | Read-only collateral price-shock arithmetic: computes the collateral price move to reach health 1.00 from exact debt, collateral and oracle values, and selects the big near accounts for the report. Pure functions, no sends. | `price-shock.test.ts` | The shock uses the nominal debt * 0.05 bonus and oracle prices; it is a distance to liquidation, not a profit estimate. |
| `src/records.ts` | code | Turns the audit trail into filing rows: parses executed lines, computes USD in 8-decimal integers, renders CSV without dropping a row. | `records-export.test.ts` | Cost-basis lots are not computed; USD is the oracle at the execution block, not a realised sale price. |
| `src/roll.ts` | code | The roll: reads the audit chain, builds a 100-transaction window with exact integer USD, renders the lifetime summary, queues an undelivered report for retry, and maps complete successful trades into public.fee_ledger rows for one trade and for the full audit file under the configured chain name. | `debt-reads.test.ts`<br>`debt.test.ts`<br>`fee-ledger.test.ts`<br>`keeper-send-ledger.test.ts`<br>`roll.test.ts` | The record rate is measured from the send timestamps; a keeper that sends in one burst reports one day. |
| `src/rounds.ts` | code | Ordering windows: 125 ms rounds inside a 250 ms Arbitrum block, the 2 s Base block, whether a send may start, and whether a signature crossed a boundary. | `rounds.test.ts` | The boundaries come from the local clock; a host whose clock drifts against the sequencer is not detected here. |
| `src/rpc-pool.ts` | code | One RPC client that never batches: a fixed host order with a keyed BASE_RPC_URL first, dRPC for reads, publicnode for logs and as the fallback, a per-host method allowlist for the paid-only logs and debug methods, and the host that answered recorded on every result. | `rpc-pool.test.ts` | The host order is static: a host that is up but slow is not demoted between runs. |
| `src/self-repair.ts` | code | The keeper's own health as five rules: restart the keeper, switch RPC host, pause swaps, resend a dead alert channel, prune a log. Each has one measured trip condition, one action, a master and a per-rule off switch, and a named refusal for every reason it must not act. Pure: it takes an observation and returns decisions, and it cannot sign, send or change a contract value. | `debt-money.test.ts`<br>`rule-gate.test.ts`<br>`self-repair.test.ts` | The swap-pause flag is written but the keeper does not read it yet; the restart needs KEEPER_UNIT, and the on-chain pause needs the owner key. |
| `src/supabase.ts` | code | Talks to Supabase over PostgREST and Storage: the keeper schema profile, append-only inserts, batching, retry, the public fee-ledger writer with a throwing failure path, and error text that never carries the service key. | `env-names.test.ts`<br>`fee-ledger.test.ts`<br>`supabase.test.ts` | No test hits a live project; the endpoint shape is pinned, the server's behaviour is not. |
| `src/telemetry.ts` | code | Records which key did what, at what latency, and refuses a credential-shaped value. | `telemetry.test.ts` | No RPC-level instrumentation; usage is recorded at the boundaries, not per eth_call. |
| `src/watch-check.ts` | module | The watch check report: block, prices, gas, health, debt, net and readiness, each with a UTC read time. The writer rewrites the whole report and refuses a number read before the check started, a non-UTC time, a missing field or a read time reused from the previous check. checkWatch runs every reader once per check and stamps each answer after its read. | `watch-check.test.ts` | The writer proves the freshness rule; the hot-pass wiring is covered by source guards and no live socket run has exercised the report. |
| `src/watch-near-alerts.ts` | module | Formats watch-near crossing-speed and dive alert payloads from exact health states, with thresholds, dedupe keys and the executor relay envelope. Pure formatting, no delivery and no sends. | `watch-near-alerts.test.ts` | Delivery and execution are outside this module; it trusts the caller's fresh watch state. |
| `src/watch-output.mjs` | code | The one canonical mainnet watch output path and shape: jobs/watch-mainnet/last.json, resolveWatchOutputPath, readWatchOutput, writeWatchOutput, watchOutputBlock and isWatchOutputObject. Imported by scripts/liquidation-watch.mjs and tests/watch-mainnet-output.test.ts so the writer and every reader resolve one path. | `watch-mainnet-output.test.ts` | The shape guard cannot detect every possible hand edit of the JSON fields inside a valid watch output; the drift test covers location, pasted copies and block freshness. |
| `src/webhook.ts` | code | The keeper's outbound webhook: eleven report-only event kinds, the one-line phone text, an hourly dedupe key, an hourly flood limit, a short timeout, and a fire-and-forget call form the loop cannot be held by. | `env-names.test.ts`<br>`keeper-webhook-wiring.test.ts`<br>`webhook.test.ts` | Delivery to the live relay is checked by docs/WEBHOOKS.md and the curl in it, not by a test that needs RELAY_TOKEN. |
| `src/ws-watch.ts` | code | The live watch: subscribes to new heads when a socket URL is set, runs the same injected pass on every head, reconnects with growing backoff, reports a closed socket once per minute, keeps the HTTPS poll running underneath, and tags every hit with the transport that produced it. | `ws-watch.test.ts` | The socket is never used for the read: heads only trigger the pass, which still goes over HTTPS, so socket latency is not measured. |
| `strictness.json` | config | Strict-mode policy numbers: zero silent catches, suppressions, TODOs and untyped escapes, plus the reviewed-degradation count. | — | — |

### Tier 3 — Operator tooling and guards (414)

| Module | Kind | Responsibility | Tests | Known gap |
| --- | --- | --- | --- | --- |
| `.env.example` | tooling | The complete variable surface, with no secrets. | — | — |
| `.github/workflows/deploy.yml` | tooling | Manual deploy on Ethereum mainnet (chain 1): defaults CHAIN_ID to 1 and RPC_URL to https://ethereum-rpc.publicnode.com to match the phone mainnet path, gates the run in the ethereum-mainnet environment, runs npm run deploy:gate (five agents: verify exit 0, real-state proof, completed_stages row, rollback line, deploy wiring), then the deploy gate dry run and deploy:contract with whichever deploy key is in secrets; refuses to start without DEPLOY_KEY and both role addresses, which are passed to the constructor. | — | — |
| `.github/workflows/self-heal.yml` | tooling | Manual self-heal workflow: reproduces the named failing check, lets the fallback model patch it, proves the check green, commits a branch and uploads the report. It runs through vars.CI_RUNNER with a 20-minute timeout and holds no keeper money path. | — | — |
| `.github/workflows/verify.yml` | tooling | CI: npm ci and npm run verify on every push and pull request. | — | — |
| `contracts/test/CloseFactor.fork.t.sol` | test | Fork proof of the close-factor branch: a real 10 WETH flash loan from the live Balancer Vault, a Pool stub that takes half of debtToCover the way the close factor does, and a router stub that pro-rates the swap minimum, showing the loan repaid in full from the unspent part plus the swap, and the named RepayShortfall when the route under-delivers. Needs FORK_RPC_URL. | — | — |
| `contracts/test/FeeReads.fork.t.sol` | test | Fork proof of the two live reads and the contract they serve: the Vault's collector answers with a fee inside the policy stop, the GasPriceOracle prices the representative payload, and FlashLiquidator has code at the recorded address. Needs FORK_RPC_URL. | — | — |
| `contracts/test/FlashLiquidator.fork.t.sol` | test | Live-Base fork suite: real Balancer flash loan, live protocol code and ABI checks. | — | — |
| `contracts/test/FlashLiquidator.t.sol` | test | Forge suite for the custody contract. | — | — |
| `contracts/test/LenderConformance.fork.t.sol` | test | Lender conformance suite: one test per flash-lender rule (Balancer, Aave, Morpho, Euler, Uniswap V3 and V4), each built to fail when the rule is broken. Needs FORK_RPC_URL. | — | — |
| `contracts/test/LenderConformanceMainnet.fork.t.sol` | test | Ethereum mainnet fork suite for all eighteen provider ids: real zero-profit and positive-profit loans for the fifteen lendable families, proof tests for Comet without flashLoan, Solo markets closing and Equalizer not on mainnet, and unlisted-address refusal for every id. Needs FORK_RPC_URL. | — | — |
| `contracts/test/PairQuotes.fork.t.sol` | test | Base-fork quote test: for cbETH, wstETH, weETH, cbBTC, EURC and AAVE, sell the bonus-sized ticket through the allowlisted pool, assert the proceeds cover the debt and fail loudly when they do not, and assert a tenth-size quote is no worse by more than 50 bps. Needs FORK_RPC_URL. | — | — |
| `contracts/test/Properties.fork.t.sol` | test | Fork property tests: the floor sits at or below the exact value, each of the four Base providers quotes its fee in the callback, an amount above the provider's balance is refused by name, and the balance never ends below pre-loan. Needs FORK_RPC_URL. | — | — |
| `contracts/test/Properties.t.sol` | test | Offline property tests: the V3 callback refuses a stranger with NotProvider (the ordering regression), no callback runs without a live route, and a pause that lands mid-loan is caught inside the callback. | — | — |
| `contracts/test/RouteExecutor.fork.t.sol` | test | Fork suite for the route executor: two-leg crossing tiers, three-hop, V4 leg, Balancer baseline, one refusal per guard, and the shared fixture. | — | — |
| `contracts/test/RouteExecutorProviders.fork.t.sol` | test | Base fork suite for the six provider families that exist on Base: code present at each measured address, the absent families reading as code-less, and the size check against the Comet's real balance. Skipped without FORK_RPC_URL. | — | — |
| `contracts/test/RouteExecutorProviders.t.sol` | test | Offline suite for the eleven flash-loan ids: unknown and unsupported ids, a provider address with no code, an immutable provider that cannot be re-pointed, every callback refusing a stranger, a replayed callback, the size check, and the V2 fee setter. | — | — |
| `contracts/test/UniversalExecutor.fork.t.sol` | test | Fork suite for UniversalExecutor. | — | — |
| `contracts/test/UniversalExecutor.t.sol` | test | Offline foundry suite for UniversalExecutor. | — | — |
| `contracts/test/UniversalLiquidation.fork.t.sol` | test | Mainnet fork proof for the universal contract: real Balancer V2 flash loan funds a mock Aave pool liquidation, the real Uniswap V3 USDC/WETH 0.05% pool swaps via SwapRouter02, and profit reaches the cold owner. | — | — |
| `contracts/test/UniversalLiquidation.t.sol` | test | 35-test offline suite for the universal contract: legacy liquidate and liquidateRoute and execute, Balancer V2 and Aave loans, V3 and V4 legs, 10 bps and minProfit floors, RepayShortfall, caps, gas cap, deadline, pause on every entry, rescue while paused, reentrancy lock, provider gating, configure-once and settings rules, callback authentication, size margin. | — | — |
| `criticality.json` | tooling | The tier ledger itself: every file, its tier, responsibility, evidence pins and known gaps. | — | — |
| `data/agent-boards.json` | data | The one committed tiered agent board store: three linked boards with their overseers, rows, Tier 2 decisions and refusal closures. | — | — |
| `data/api-map.json` | data | The generated machine map: modules, functions, inputs, returned keys, calls, writes, refusals, callers and the sha256 of every mapped file. Regenerated only by npm run integrity:sync. | — | A hand edit is caught as stale, never trusted; the map is evidence about the code, not authority over it. |
| `data/arbitrum-venue-fees-2026-12-21.json` | data | Read-only Arbitrum per-pool fee() scan for allowed-path hops at block 535,448,941 (arb1.arbitrum.io, read 2026-12-21 11:21:54 PST): 5 hop rows, 4 unique pools, every fee matches its label; 10 hops dropped because cbETH, USDbC, cbBTC, EURC and tBTC/cbBTC are not Aave reserves. | — | Only the hops with Aave reserves on Arbitrum are read; no allowed path was widened or narrowed. |
| `data/base-gas-tips-2026-12-21.json` | data | Read-only Base liquidation gas and priority-fee scan for blocks 66,176,414-66,176,501 (9 transactions, base-rpc.publicnode.com, read 2026-12-21 11:24:46 PST): gas median 823,671, priority-fee min 0.002, max 1.085510207, median 0.217605928 gwei. | — | Point-in-time scan of 9 liquidations in one 88-block window. |
| `data/base-venues.json` | data | Measured Base venue coverage for the keeper: Aave V3 reserves with liquidation bonus and price, Uniswap V3 pools on every SWAP_PATHS hop with liquidity samples and a real QuoterV2 quote, plus n, block window, RPC source and UTC/PT read time. | — | Point-in-time measurement at Base blocks 71990082-71990090; it is not a live quote and reads no private key. |
| `data/bundle-gas-mainnet-2026-12-21.json` | data | Read-only mainnet receipt scan of the 20 recorded winning events and 14 unique transactions in blocks 26,408,300-26,624,300 (read 2026-12-21 11:24:47 PST, mainnet.gateway.tenderly.co): gasUsed per transaction, per-event and per-tx medians 1,198,285 and 622,971, max 7,691,214, 20% headroom bound 9,229,457. | — | Point-in-time receipt read; it proves gas used by these winners, not future blocks. |
| `data/doc-claims.json` | data | The register of documented constants: for each claim, the page, the pattern that finds the documented value, and the one source that owns the truth. | — | Only the constants a person enrolled are covered. A number nobody registered is still a copy with no owner. |
| `data/error-ladder-records.json` | data | Local error-ladder record document read by the error-ladder gate: errors, records, lessons and known_issues arrays; empty until a writer fills it. | — | — |
| `data/ethereum-venue-fees-2026-12-21.json` | data | Read-only Ethereum per-pool fee() scan for allowed-path hops at block 26,680,818 (ethereum-rpc.publicnode.com, read 2026-12-21 11:21:53 PST): 14 hop rows, 13 unique pools, every fee matches its label; USDbC/WETH dropped because USDbC is not an Aave reserve. | — | Fee tiers only; one allowed path (cbBTC/WETH 1%) reads a pool with zero liquidity at this block. |
| `data/executor-deployment.json` | data | The deployment record the executor checks: chain, contract, the keccak256 of the deployed bytecode, its size, and the one allowlisted recipient. | — | The code hash was pinned from a live eth_getCode read, so it proves the code has not changed since the pin, not that it was built from this source. |
| `data/integrity-ledger.json` | data | The declared debt: the dead exports and untested functions that existed when the check was added. A name that is not here fails npm run integrity; a name that is fixed must be removed. | — | It records names, not reasons: an entry is debt acknowledged, never a claim that the function is safe. |
| `data/stats.json` | data | Committed baseline for the stats gate (npm run check:stats). Holds eight stored figures with value, n, window, source pointer and bound; baseline test file and declared test counts for unit, brain and relay suites; one contract address record with chain id, block, read time and code hash. | — | Counts are declared test cases and files in the tree, not a rerun of the suites; the gate fails on any fall below this baseline. |
| `db/error_log_v1.sql` | schema | One error table schema: public.error_log with the shared public.cell_log fallback columns, RLS and service-role grants only. | — | — |
| `db/public-fee-ledger.sql` | schema | The committed DDL for Supabase public.fee_ledger (project cgahfflzotplqsanetbb), read live on 17 December 2026: columns, constraints, indexes, sequence, RLS, the committed public.tg_notify_fee function and its notify_fee_ins trigger. | — | Rebuilds need db/public-notify-push.sql applied first, and the live trigger's notification still runs through pg_net to the shared ntfy topic. |
| `db/public-notify-push.sql` | schema | The committed SQL for shared Honeycomb public.notify_push(text, text, text), read live on 17 December 2026: it posts the fee-ledger notification through net.http_post from pg_net and fails loudly when net.http_post is missing. | — | The committed function uses the shared ntfy topic; the real network delivery from Supabase is not exercised from this workspace. |
| `db/schema.sql` | schema | The committed Postgres schema for the records mirror: chain lines, executions, cursor and byte-exact archives, with RLS on and anon revoked. | — | Applied by a human or CI; the keeper never loads it. |
| `db/terminal_pickup_v1.sql` | schema | Tracked migration terminal_pickup_v1 for Supabase project cgahfflzotplqsanetbb: public.terminal_commands, public.terminal_output, public.terminal_heartbeats, public.terminal_claim(text) granted to service_role only, public.terminal_latest view, row level security on with no public policies, and service_role grants. | — | Applied through the Supabase migration tool; no database row was written by the tests. |
| `deploy/relay/errors-route.js` | code | Read-only Cloudflare relay route GET /errors?since= returning new error rows from public.error_log with public.cell_log fallback and RELAY_KEEPER_TOKEN bearer check. | `errors-route.test.ts` | — |
| `deploy/termux/finish-mainnet.sh` | script | The single-line phone wrapper for scripts/finish-mainnet.ts: finds the checkout from its own path, refuses arguments, checks node and node_modules/tsx, and execs the finisher with no secret on the command line. | — | Needs the phone checkout, node and installed dependencies. |
| `foundry.toml` | tooling | Foundry build configuration for the contract suite. | — | — |
| `package.json` | tooling | Scripts and dependency pins; the entry point for every check. | `freebuff-cli.test.ts`<br>`verify-gate.test.ts` | — |
| `scripts/activate.ts` | script | Executes the ramp: retries, playbooks, isolation and telemetry. | — | — |
| `scripts/agent-board.mjs` | tooling | The one writer for data/agent-boards.json: open, start (accepted), needs-help (exact question), escalate, decide (Tier 2 reviewer), act (main VP after approval) and close-refusal (main VP only). Validates before writing; no key, no network, no money path. | — | — |
| `scripts/AGENTS.md` | docs | The agent contract for scripts/: R1 and R3, with the files that sign, send, read a key or report keeper health. | — | — |
| `scripts/allow-paths.ts` | tooling | Owner-only step for Base or chain 1: picks the chain from CHAIN_ID, builds the chain's path list from the pool's own reserves and live Uniswap pools, refuses a token with no code, a key that is not owner(), a failed or missing fee estimate, a failed balance read, a balance below the gas priced at maxFeePerGas, then sends setPathAllowed for each pending path with the pinned maxFeePerGas and maxPriorityFeePerGas and reads every path back. Prints the gas, the cost in ETH and USD, and each dropped path with its reason. | — | The sends need the owner key where it runs, and the key is never in the command. Re-run after any path is added to SWAP_PATHS. |
| `scripts/audit-seal.ts` | tooling | Seals a pre-chain audit log by digest, preserving the old file, and starts a linked chain. | — | — |
| `scripts/audit-verify.ts` | tooling | Verifies the hash chain of the audit log and names the first broken line. | — | — |
| `scripts/balance.ts` | tooling | Reports ETH and every pool reserve for one or more addresses. | — | — |
| `scripts/bidder.ts` | tooling | The dry run of the bidder: one route on the command line, the bid or the named refusal, and the ordering round it would land in. No chain, no key. | — | It takes the route's numbers from flags, so it proves the decision, not the measurement behind the numbers. |
| `scripts/caps-check.ts` | tooling | Proves offline that an over-cap liquidation cannot be authorised without the explicit override, and that no override lifts a daily cap. | — | — |
| `scripts/chains-config-check.ts` | tooling | Gate for config/chains/{ethereum,base,arbitrum}.json: every value sourced, every address EIP-55 checksummed, owner and operator equal the spec, addresses equal src/chains.ts, provider ids 1 to 18 match their code evidence, caps equal the oracle-priced USD formula, swap fee 500. Offline; writes nothing. | `chains-config.test.ts`<br>`deploy-universal.test.ts` | — |
| `scripts/check-agent-boards.mjs` | guard | Fails when a tier link is missing, a tier has no overseer in the store or root AGENTS.md, a lower tier can skip a Tier 2 approval, a decision has no written reason or wrong reviewer, a refusal is closed by anyone other than the main VP, or a row lacks agent, task, status, message and at. | — | — |
| `scripts/check-agent-rules.mjs` | tooling | Fails when a root or folder AGENTS.md is missing, a pointer does not land, a rule id in docs/skills/TRIGGERS.md has no rule file, or a chain id or address in a doc disagrees with data/executor-deployment.json, src/chains.ts or src/config.ts. | — | — |
| `scripts/check-error-ladders.mjs` | guard | Fails when an error row is dropped, a closed error has no lesson, a ladder rung is skipped, a lesson lacks source or California time, or a project writes errors only to its own error file. | — | — |
| `scripts/check-rule-tests.mjs` | tooling | Fails when a rule this repo carries has no entry in docs/skills/rule-tests.json, when a named test file or test name does not exist, or when its own canary is accepted. | — | — |
| `scripts/check-runbook-sources.mjs` | tooling | Fails when any table row in docs/runbook/phone-lines-2026-12-21.md has no source or no California read time. | — | — |
| `scripts/check-stats.mjs` | guard | The stats gate: checks every stored figure keeps n, window, source and bound and matches its source file value; checks unit, brain and relay test counts and files did not fall below data/stats.json; checks the stored contract address keeps its chain read and matches data/executor-deployment.json and src/config.ts. Read-only, offline. | `check-stats.test.ts` | — |
| `scripts/check-swallowed-errors.mjs` | guard | Fails on an empty catch or silent fallback with no action and no strict reason. | — | — |
| `scripts/command-line-check.mjs` | guard | Fails when a fenced command block in README.md, AGENTS.md or docs/ holds a trailing backslash continuation, a heredoc << or a ! that breaks a Termux paste, when a command block in the five machine-tagged docs has no Machine tag on the line above its fence or puts pkg install, termux-api or termux-wake-lock under a tag other than PHONE, and when a deploy/termux script or Termux-only npm script lacks the first Termux-only guard; scripts/docs-check.mjs calls it and npm run verify runs check:commands. | `terminals.test.ts` | — |
| `scripts/competition.mjs` | script | Read-only mainnet competition bar: the last LiquidationCall events on the Aave V3 pool, the winning transaction and its tip, the reserve configuration, and the block where each borrower's health factor first crossed 1.00, with the log chunk size, the hosts and every failed read named. | — | It reads events, configuration and historical account data on one pool on one chain, and holds no key. A health factor is a step function, so the walk back is a search and the gap it reports is bounded by the 30-day window. |
| `scripts/config-keys-check.mjs` | tooling | Fails when code reads a cfg field the Config interface does not declare. | — | — |
| `scripts/contract-address-check.mjs` | guard | Fails when src/, scripts/ or contracts/ names the superseded v3 contract, or when the deployment record and the config pin disagree with the live v4 address. History in docs/CHANGELOG.md, docs/AUDIT-* and spec/keeper.spec.json is not scanned. | — | It reads text. A wrong address built from parts, or one read at run time from the environment, is not its business; the executor record check covers that. |
| `scripts/contracts-check.mjs` | tooling | Contract organization gate: exactly one canonical .sol, test doubles confined to contracts/test, everything else quarantined with its own header, and both build/deploy pointers named. | — | — |
| `scripts/controls-check.mjs` | tooling | Enforces controls.json: anchors still exist, evidence exists and imports its module for Tier 0/1, every policy and strictness key is covered, every documented env var is read, and the table is fresh. | `controls-check.test.ts` | — |
| `scripts/criticality-check.mjs` | tooling | Enforces this ledger and regenerates the tier inventory and connection matrix in docs/CRITICALITY.md. | — | — |
| `scripts/crossing-eta.ts` | script | Read-only CLI that reads the saved full-history discovery JSON and writes data/discovery/crossing-eta-2026-12-20.json with window counts, top 25, top 5 bonus and big accounts. Never signs or sends. | — | It reads a saved snapshot, not the live chain; the ETA is only as fresh as that snapshot. |
| `scripts/db-migrate.ts` | script | Applies db/schema.sql in one transaction, dry-run unless --confirm, then verifies the four tables exist. | — | Needs DATABASE_URL, so the offline gate cannot execute it. |
| `scripts/db-sync.ts` | script | Verifies the local hash chain, compares the remote cursor, then mirrors new lines and executions in one transaction, refusing divergence. | — | Needs a database; the offline gate tests its rules and SQL, not the pg driver against Supabase. |
| `scripts/debt-loop.ts` | script | Six-link debt loop CLI: reads one confirmed liquidation evidence file (state/debt-loop.json or a path argument), prints PASS or FAIL per link with value, source, UTC and PT time, sends one error alert through every configured channel on a break, prints ALERT NOT SENT when no channel is configured, exits 1 on any break or missing/invalid file; reads no key, sends no transaction and writes no file. | — | A real external alert channel and a real confirmed liquidation receipt are not tested; the local webhook server stands in for the channel and the fixture stands in for the receipt. |
| `scripts/deploy-gate.ts` | tooling | The one deploy process gate CLI: starts five agents on every run (verify, real-state RPC proof, completed_stages row, rollback lines and deploy wiring), prints one PASS or FAIL line per agent with value, source and UTC plus PT read time, runs read-only with no key read or send, and exits non-zero if any rule fails. | — | The completed_stages row comes from DEPLOY_GATE_STAGE_JSON or state/deploy-gate-stage.json, written from public.completed_stages before deploy; the CI route needs vars.DEPLOY_GATE_STAGE_JSON and has no runner yet. |
| `scripts/deploy-universal.ts` | tooling | Prepare-only deploy plan for the universal FlashLiquidator: reads the chain config, artifact and spec, refuses on any missing guard input, prints the constructor call, the ordered owner setup calls, explorer verification and the readiness re-run. Reads no key, signs nothing, sends nothing, calls no RPC. | `deploy-universal.test.ts` | — |
| `scripts/deploy.ts` | tooling | Deploys FlashLiquidator to the chain CHAIN_ID names, from the funded DEPLOYER_ADDRESS, with owner_, operator_, the chain entry's Vault, Pool, SwapRouter and oracle, and the owner-set profit floor; refuses a chain entry whose FlashLiquidator is still the zero placeholder before the signer check, a wrong chain, a signer that is not DEPLOYER_ADDRESS, a zero or foreign constructor argument, a failed or missing fee estimate, a failed balance read, and a signer below twice the gas cost at maxFeePerGas or the chain gas floor; sends the deploy with the pinned maxFeePerGas and maxPriorityFeePerGas; reads owner()/operator() back and throws unless they match exactly; verifies wiring, floor and pause state before reporting success. The same script served both chains: Base at block 69,192,819 and Ethereum mainnet at block 26,624,213. | — | — |
| `scripts/device-report.mjs` | tooling | One command, no arguments: prints DEVICE phone-termux or linux-terminal, host, user, shell, terminal app, node version, repo path, git branch and short commit, whether PRIVATE_KEY, KEEPER_WEBHOOK_URL, KEEPER_WEBHOOK_TOKEN and SUPABASE_URL are present or missing in ~/.config/aave-keeper/secrets.env and the repo .env without printing a value, and exits non-zero with FAILED when the repo path or git read fails. | `terminals.test.ts` | It reports presence only, never whether a saved value is valid. |
| `scripts/doc-constants-check.mjs` | tooling | Reads data/doc-claims.json and fails when a documented value differs from policy.json or from the file that owns it, or when a claim no longer appears in its page. | `doc-constants.test.ts` | Text sources are matched literally, so a reworded page can satisfy a row by containing the value for the wrong reason. |
| `scripts/doc-scripts-check.mjs` | guard | Fails when README.md, AGENTS.md or any Markdown file under docs/ names a script through `npm run` and package.json does not define it, including fenced code blocks and docs/ subdirectories; allows npm flags before the script name. | — | — |
| `scripts/docs-check.mjs` | tooling | Documentation lint inside verify: one H1, no skipped heading levels, closed fences with a language, every relative link and anchor resolving, https-only external links, no CRLF or trailing whitespace, every documented npm command naming a real script, every deploy step in docs/POLICY.md naming a rollback line, and every fenced command block being a single-line phone command with no trailing backslash, heredoc << or !. | `terminals.test.ts` | — |
| `scripts/docs-gen.ts` | tooling | The generator command: refresh the spec's ABI from the compiled artifact, then write docs/REFERENCE.md and docs/ERRORS.md, or report them stale with --check. | — | — |
| `scripts/empty-check.mjs` | tooling | Fails on any zero-byte file in the repo. | — | — |
| `scripts/ensure-contract-artifact.mjs` | tooling | The pretest hook: builds contracts/build with npm run compile:contract when the artifact the unit suite reads is missing, does nothing when it is there, and exits 1 with one line naming the missing file and the command when the build cannot produce it. It never skips a test. | — | It checks that the artifact exists, not what the compiler wrote: solc's own output is proven by check:contracts and the contract suites inside npm run verify. |
| `scripts/executor.ts` | tooling | Reads the deployment record, the token decimals and the oracle prices, runs the dry-run plan against Base, prints every number, and writes out/executor-plan.json. No key, no signature, no broadcast. | — | It is an operator command with no automated run against Base; the refusals are pinned by tests/executor.test.ts on a stub RPC. |
| `scripts/feed.ts` | tooling | Streams swaps for the divergent pools from the board, with credential redaction and a refusal of public endpoints. | — | — |
| `scripts/finish-mainnet.ts` | script | The one-line finish command real wiring: explicit RPC_URL validation, chain, code, owner and operator reads, owner balance and gas price, hidden operator key, owner keystore password or owner key, and webhook token prompts, the owner-to-operator funding transaction with receipt and balance check, mode-600 user secret write, readiness preflight printing every row, keeper live, status and live log verification. | — | The real hidden TTY prompts, mainnet send and keeper start need the phone and keys; the pure rules, the shell refusal paths and the live readiness refusal with fake preflight output are tested offline. |
| `scripts/fleet-check.mjs` | script | Read-only fleet-limits check: reads FLEET_STATE_FILE (default state/fleet-state.json), treats a missing file as a fresh state, prints one PASS/FAIL line per limit with exact counts, source and UTC read time, and exits non-zero on any violation or unreadable state file. No sends, no keys, no writes. | — | The real fleet state file lives on the host; the check reads it and never writes it. |
| `scripts/fork-mainnet.ts` | tooling | The mainnet money-path rehearsal: forks mainnet with anvil, reads the deployed contract's state, picks an account from the watchlist, moves it under 1.00 with interest only, sends liquidate as the contract's own operator, reads the Liquidated event and the owner's balance back, and proves the send gate refuses a wrong chain, a destination not on the record and an amount above the balance. No key is read, held or printed. | — | It proves one position on a fork: a funded response or a different collateral pair is a new run, not a covered case. Interest, not a price, is what moves the position under the line. |
| `scripts/gate-100.mjs` | script | The 100/100 gate: twelve local lines for chain id, contract code, owner address, operator address, signer env check, operator balance against 0.005 ETH with exact wei shortfall, readiness 40-check count from existing scripts/preflight.ts with each failing row named, full verify exit code with the first error line when verify fails, strict problems count, proof header and index count against proof rows, webhook env pair and the docs rollback section. Every line shows exact value, source and UTC read time; the gate sends nothing on chain, but full verify writes build and test artifacts and preflight may read a loaded signer in memory; any failed line exits non-zero. | — | The real run needs an RPC URL that answers and runs npm run verify as a subprocess, so one gate run includes the full verify time. The readiness line runs scripts/preflight.ts, which may read a loaded signer in memory and resolves the configured signer address without printing it. The banner states the writes and signer read instead of calling the gate read-only. |
| `scripts/guide.ts` | script | The interactive walkthrough: links, typed confirmations, recorded completion. | — | — |
| `scripts/headstart-go.mjs` | tooling | Runs the head-start measurement as one command in four-hour chunks, resuming the same 72-hour clock each time and refusing to double-run by checking the runner's pid lock. Read-only: the runner it starts refuses to run unless DRY_RUN is on. | — | — |
| `scripts/headstart.ts` | tooling | Measures the keeper's detection head start: records the first block at which a watchlisted position priced as liquidatable and compares it with each on-chain liquidation's block, writing an append-only journal, a checkpoint and a verdict summary for the 72-hour test in docs/PROFIT-OPTIONS.md. The checkpoint holds the cursor, watchlist, borrower index, observations and counters so `--resume` continues the saved clock after a restart. Read-only, refuses to start unless DRY_RUN is on. | — | — |
| `scripts/history-indicators.mjs` | script | Offline script that reads saved history-scan JSON files and writes data/discovery/history-indicators-2026-12-21.json in the public.chain_indicators column shape; missing outcomes stay null with a NOT MEASURED verdict that names the reason. No network, key, send or Supabase write. | `history-indicators.test.ts` | It reads saved snapshots only; no keeper win/loss outcome exists in the readable data and gas price is absent from the saved JSON. |
| `scripts/hub.ts` | script | npm run hub:enroll makes the device key once (mode 600, never printed) and enrolls it, printing the device id, the pairing code and the owner's loop_device_assign line; npm run hub:check writes one signed mock status row and reads the instructions, to prove the device live. | — | It cannot approve the device: only the owner can, in the hub. |
| `scripts/import-secrets.mjs` | tooling | `npm run secrets:import:all`: loads many recognised names from one plain text or .env document into ~/.config/aave-keeper/secrets.env and cloudflare.env, keeps existing order, updates in place or appends, writes mode 600, reports ADDED/UPDATED/UNCHANGED/IGNORED by name only, masks values in error output, and refuses a missing, empty, zero-recognised or invalid-value file before any write. | `import-secrets.test.ts` | No live phone secret document was imported; tests use temporary fake values. |
| `scripts/index-check.mjs` | tooling | Fails when a docs/INDEX.md entry points at a file that does not exist, or when a Markdown document under docs/audit/ or docs/profit/ is missing from docs/INDEX.md; runs as npm run check:index inside npm run verify. | — | — |
| `scripts/integrity.ts` | guard | The one command: builds the map, runs the four checks, prints the one table, regenerates the map and page with --write, and refuses to record a ledger while a contradiction is open. | — | It judges the tree it is run in; it cannot see a database it has no read-only connection to. |
| `scripts/jobs.ts` | script | Scheduled accountability and profit-report jobs. | — | — |
| `scripts/keeper-alive.ts` | script | Read-only keeper alive check: reads state/keeper.lock and state/keeper-heartbeat.json (KEEPER_LOCK_FILE and KEEPER_HEARTBEAT_FILE override), prints process UP or FAILED, last heartbeat California time, heartbeat age with the threshold from src/self-repair.ts and the source and read time of every value, and exits 1 with a loud FAILED line on an unreadable file, dead process, mismatched pid or stale heartbeat; never reports a missing read as zero or none, and signs nothing and writes nothing. | `keeper-alive.test.ts` | The live read uses signal 0 on the lock pid and does not inspect the process command line; a PID reused by another process would read as alive. The phone run with the real keeper is not exercised here; the tests use a live test process and temporary files. |
| `scripts/keeper-command.ts` | script | The phone command: status (process, chain and block, commit, operator now vs expected, readiness and live blockers, styled fields and a next-step hint), start/stop of the mainnet dry run with the baked env, live gated on READINESS PASS 40/40 and the signer floor, owner rotation and allowlist through the existing scripts with the saved keystore or hidden input, save-owner-keystore, styled logs tail with redaction, help and the interactive guide. | — | The hidden TTY prompts and a live start need a phone terminal; the tests prove the filter, the planner and the source guards offline. |
| `scripts/keys-check.ts` | tooling | Validates every configured key without printing any of them, including that the signer is the contract operator or owner and the contract is unpaused. | — | — |
| `scripts/latency.ts` | tooling | Measures the local pipeline with the monotonic clock and the endpoint round trip with the wall clock, prints p50 and p95, compares them to the ordering unit, and appends to logs/latency.jsonl. | — | The endpoint sample is small and public; it is a floor for the network, not a promise about a paid path. |
| `scripts/layout-check.mjs` | tooling | Organization gate: root allowlist, script reachability, broken script references, doc links, README map freshness. | — | — |
| `scripts/ledger-open.ts` | tooling | Writes the one opening entry, balanced against equity, from the live Base balance. | — | — |
| `scripts/ledger-verify.ts` | tooling | Verifies the ledger hash chain and prints the posted balances. | — | — |
| `scripts/liquidation-check.mjs` | tooling | Holds docs/LIQUIDATION.md to its own claims: every lender requirement's vendor link, code anchor, named test and status, every open item, every provider id, and the live address in the spec. | — | — |
| `scripts/liquidation-scout.mjs` | script | Read-only Aave V3 Ethereum mainnet scout: Borrow logs for the last 30 days, one getUserAccountData call per unique onBehalfOf in Multicall3 batches, ranked by health factor, with the block, the hosts, the bands and every failed read named. | — | It reads one pool on one chain and holds no key. A position whose debt is small enough that gas beats the bonus is listed but not worth taking, and the page says so. |
| `scripts/liquidation-watch.mjs` | script | Read-only watch over the fixed set in data/liquidation-scout/watchlist.json: one getUserAccountData multicall per 200 accounts at the head block, printing only the accounts at or under health factor 1.02, lowest first, with debt, block and read time. A clean run writes the one canonical output jobs/watch-mainnet/last.json through src/watch-output.mjs with every debt account, zero-debt addresses and counts; a failed read exits 1 and leaves the last clean file untouched. | — | It checks the set the last scout wrote, so an account that falls below $100,000 of debt, or that borrowed after the last scout run, is not in it until the scout runs again. A quiet run prints nothing at all. |
| `scripts/live-analysis.ts` | tooling | Read-only ad-hoc analysis against Base mainnet. | — | — |
| `scripts/live-start.mjs` | script | Live start plan and old-keeper stop: refuses missing secrets by name, starts mainnet LIVE and proves keeper:alive; no key value printed. | `phone-lines.test.ts` | — |
| `scripts/loop.ts` | tooling | Reads the open instructions for block_recovery and prints them; with --write it inserts one heartbeat and one test row of each kind and reads them back. Writes nothing when the key is absent. | — | It cannot prove the live tables from here; that needs the URL and a key in the environment. |
| `scripts/loops-check.ts` | guard | Fails the build when a module, script, test, doc, step or playbook sits outside a two-way reference. Package.json script paths may be nested (for example cloud-brain/scripts/deploy-check.ts) and are checked at their full path so a missing nested script fails loudly. | — | Reference-shaped checks: it proves a link exists, not that it is correct. |
| `scripts/mainnet-status.mjs` | script | Read-only mainnet status: chain id and block, contract owner and exact wei balance, contract operator, wei balance and nonce, the 0.005 ETH finish target with the exact owner requirement (only the send plus gas, zero when the operator holds the target) and shortfall via src/finish-plan.mjs, and the readiness pass and fail counts with each failing row name. Every value line names the source URL and UTC read time; no send, key or write call; any failed read prints FAILED and exits non-zero. | — | The readiness line runs scripts/preflight.ts, which resolves the configured signer address; the status script prints no key and writes nothing. The live run needs an RPC URL that answers. |
| `scripts/make-a-trade.ts` | tooling | Measures where a trade can happen: every Aave V3 Base LiquidationCall in 30 days, priced with the pool's own liquidation bonus and capped at $2,500, bucketed by profit floor; whether each position was still liquidatable 1, 2 and 15 blocks later; and the venues the deployed contract can call. Read-only, free endpoint, no key. | — | — |
| `scripts/measure-base-venues.ts` | tooling | Read-only Base measurement: eth_getCode and eth_call on the Aave V3 pool, oracle and data provider for reserve configuration, on the Uniswap V3 factory for pools on each SWAP_PATHS hop, and on QuoterV2 for one quote per pool over a 3-sample block window; writes data/base-venues.json. Signs nothing. | — | Reads one RPC host and one block window; the file is evidence, not a continuous feed. |
| `scripts/mutation-check.mjs` | tooling | Proves selected mutations are caught by the suite. | — | — |
| `scripts/oneinch.ts` | script | Read-only 1inch check CLI (npm run oneinch:check): one Classic Swap quote or one Spot Price read on chains 1, 8453 or 42161 through src/oneinch.ts, with named handling for every OneInchError code. Never signs, never sends, never prints ONEINCH_API. | — | No live keyed call runs in this workspace; the CLI needs ONEINCH_API before it can run. |
| `scripts/ops-apply.ts` | script | Applies one human-confirmed proposal to state/tuning.json, re-validates the bound, marks it applied and audits it. | — | Requires the operator to restart the keeper for the change to load. |
| `scripts/ops-monitor.ts` | script | Reads the mirror, stores deterministic findings, and (with --ai) stores validated proposals. It can write no keeper input. | — | Needs DATABASE_URL; the AI call needs a key and is not exercised by the offline gate. |
| `scripts/path-scan.ts` | tooling | Prices every cycle, filters impossible hops, confirms with QuoterV2 and can rescan until a profitable route appears. | — | — |
| `scripts/phone-jobs.mjs` | script | Phone line 2: mirrors the runbook and runs accountability and profit-report once; missing URL or key stops with FAILED. | — | — |
| `scripts/phone-live.ts` | script | Phone line 3: checks secrets by name, reads the operator ETH balance, refuses below 0.005 ETH, stops the old keeper, starts LIVE and proves keeper:alive. | — | — |
| `scripts/phone-sql.mjs` | script | Phone line 1: applies the four SQL files to Supabase project cgahfflzotplqsanetbb through the Management API; missing token stops with FAILED. | — | — |
| `scripts/policy-check.ts` | tooling | Validates policy.json against the Policy type and prints its digest. | — | — |
| `scripts/pool-scan.ts` | tooling | Scans Uniswap V3 pools over a window, measures competition, ranks quiet pools and evaluates the cost gate. | — | — |
| `scripts/posture.mjs` | tooling | Posture drift monitor: runs every gate, records the peak score in state/posture.json and refuses on any drop. | — | — |
| `scripts/preflight.ts` | tooling | The readiness gate for the chain CHAIN_ID names: config, policy, sanctions, secret permissions, audit chain, RPC, funding, contract roles, operator() against the signing key, pause state and key separation. A chain entry whose FlashLiquidator is still the zero placeholder runs the contract rows and reports the contract row as a loud FAIL, never SKIPPED. | — | — |
| `scripts/price-shock.ts` | script | Read-only CLI that reads the saved discovery JSON and pinned-block reserve data to write data/discovery/price-shock-2026-12-20.json with price-shock sizes for big near accounts. Never signs or sends. | — | The calculation is at one pinned block and uses nominal bonus; it does not execute or quote a liquidation. |
| `scripts/proof-register-check.mjs` | tooling | Checks the proof register rows for a source, a live link, a matching quote and no quote on a DERIVED row. | `proof-register.test.ts` | — |
| `scripts/queue-floor-check.mjs` | script | Read-only queue pass-text floor check: reads every row in public.queue_rows over PostgREST GET, extracts pass-text ETH gas and funding amounts, compares them with FINISH_TARGET_WEI (0.005 ETH) from src/finish-plan.mjs, prints FAILED and exits 1 on a missing key, refused read, malformed response, empty result or mismatch, and prints no key value. | — | The live read needs a Supabase key; no key is stored in the repo, and the check never writes. |
| `scripts/reconcile.ts` | tooling | Reads real Base balances and fails when the books differ beyond the stated tolerance. | — | — |
| `scripts/records-export.ts` | script | Joins executed audit lines to their LiquidationCall and oracle price at that block and writes a CSV. Read-only. | — | — |
| `scripts/red-check.mjs` | tooling | Proves a deliberately broken test is reported as failing. | — | — |
| `scripts/rehearse-first-send.ts` | script | Real wiring for the first-send rehearsal: starts a local anvil fork of Ethereum mainnet at the upstream head or MAINNET_FORK_BLOCK on MAINNET_FORK_PORT (default 8548), runs scripts/preflight.ts with the phone credential variables and mainnetPreflightEnv against the local fork, reads chain id, block, code, owner, operator and paused on the live FlashLiquidator 0xeD36Fb8eb38804bf3E9685aeEc9190E36BDeC0Fa, picks a liquidatable watchlist account, builds and checks the allowed swap path, accrues interest with evm_setNextBlockTimestamp and evm_mine, simulates liquidate with eth_call from the operator, then sends that call only to the local fork as the impersonated operator, reads the Liquidated event, owner token delta, contract balance, Aave oracle prices and gas cost, and returns the shared orchestration exit code. It sends nothing on mainnet and prints a banner saying so. | — | The real run needs MAINNET_FORK_RPC_URL, the phone signer variables loaded by the operator, a watchlist position that can be moved under 1.00 by interest alone and an allowed Uniswap path on the fork; the fork is a local process and no mainnet transaction is sent. |
| `scripts/repair.ts` | tooling | The repair pass: measures the heartbeat, the pid, the audit tail, one RPC probe and the alert channels, then prints what it would do or performs it with --execute, writing an audit line and one shared-log row per action. A dead alert resend goes through resendDeadAlertChannel so it retries once and writes the failure to the keeper log. | — | Needs KEEPER_UNIT for a real restart and an alert credential for a resend; the swap flag has no consumer in the keeper yet. |
| `scripts/replay.ts` | tooling | Replays liquidations to measure gas and price outcomes. | — | — |
| `scripts/report.ts` | script | Reads the roll and the lifetime summary on demand; reads the floor and the operator balance from Base. | — | Exit code is 0 even when the RPC cannot be read; the field prints not recorded. |
| `scripts/rescue-tokens.ts` | tooling | Owner-only ERC-20 rescue command: reads the Aave reserve list and each reserve balance, locks the recipient to the cold owner, refuses non-owner keys and other recipients, prices every call with pinned fees, checks receipts, and reads contract and owner balances back after each send. | — | Requires the owner key on the host where it runs; the key is never in the command. Native ETH cannot be rescued by the current contract. |
| `scripts/review-idle.sh` | script | The unattended reviewer: one read-only pass over audit:verify --require, an audit-silence finding past 12 h, check:loops, timeline --check and telemetry, every 300 s or once; a SIGTERM mid-pass exits 143 instead of 0. | — | Reports what the gates already know: it cannot restart the keeper, alert a human, or judge a decision. |
| `scripts/rpc-check.ts` | tooling | Probes every default RPC endpoint in src/config.ts and src/chains.ts for eth_chainId and a real 100-block eth_getLogs over that chain's Aave Pool, prints name, latency, chain id and PASS or FAIL, and exits 1 when a log-path endpoint fails or a reads-only host is back in a list. A network check, so it is not in npm test or npm run verify. | — | Latency is one sample from the host that runs it; a public endpoint can throttle after the check passes, which is why the keeper keeps a failover list. |
| `scripts/runbook-lock-check.mjs` | tooling | Runbook v1.0 lock check: missing section, count or token drift, removed gate or claim without proof fails. | `runbook-lock.test.ts` | — |
| `scripts/runbook-sync.mjs` | tooling | Mirrors docs/runbook sections into public.shared_runbook; missing secret or failed write is FAILED loudly. | — | — |
| `scripts/sanctions-refresh.ts` | tooling | Fetches the 0xB10C OFAC list and rewrites data/sanctions.txt. | — | — |
| `scripts/secrets-check.ts` | tooling | The secrets layer gate in verify: .gitignore covers .env, .env.local and secrets.env; the project .env files are untracked; the user-level file is mode 600, untracked, and ignored if xdg points inside the checkout. | — | — |
| `scripts/secrets.ts` | tooling | `npm run env:init` and `npm run secrets:import -- <path>`: creates the project .env and the user-level file at mode 600, and merges an exported file into the user file. Prints paths, modes and key names, never a value. | — | — |
| `scripts/security-check.mjs` | tooling | Offline hygiene gate: lockfile integrity, secret file permissions, ignore rules, pasted keys, tracked build output. | — | — |
| `scripts/serve.ts` | tooling | Read-only dashboard server over the head-start checkpoint, summary and journal: token login, HttpOnly session cookie, loopback/private bind enforcement and three JSON endpoints. No write route exists. | — | — |
| `scripts/set-min-profit-bps.ts` | tooling | Owner-only command for CHAIN_ID=1 setMinProfitBps(1): checks the raw env contract checksum, chain 1, contract code, owner and current floor, signs only with owner key sources, prints the full plan and gas cost, sends only with --confirm, and reads minProfitBps() back as 1. | — | Requires Chenzo's cold owner key on the host where it runs; the key is never in the command. No transaction has been sent. |
| `scripts/set-operator.ts` | script | Owner-only operator rotation: reads the chain, owner(), operator() and code, refuses a wrong chain or contract, a non-owner key, the owner or zero address as the new operator, a contract operator with no code, a failed or missing fee estimate, a failed balance read and a balance below the gas priced at maxFeePerGas, sends setOperator with the pinned maxFeePerGas and maxPriorityFeePerGas, reads operator() back, and prints the new operator's balance and the attempts it buys. | — | It signs nothing without the owner key at a hidden prompt; the dry run proves the reads and the pricing only. |
| `scripts/solomon.mjs` | tooling | Operator command for one Solomon pass: reads new errors since a timestamp, writes lessons and known_issues rows, posts to agent boards, no key printed and no money path. | — | — |
| `scripts/spec-check.ts` | tooling | The drift gate: prints every problem the rules find and exits non-zero. Offline; never imports production code into a send path. | — | — |
| `scripts/status.mjs` | tooling | Generates the one-page status at docs/STATUS.md from repository files and line references, leading with a Do this first section that holds the one-line finish command on one line, with no environment, secret file or network read; refuses a command with a backslash, heredoc or line break and a page without exactly one fenced code block; with --check it fails when docs/STATUS.md differs from what the script writes, and runs as npm run check:status inside npm run verify. | — | — |
| `scripts/status.ts` | tooling | One read-only answer to "what is going on?": the resolved RPC, its chain and latency, which env var each setting came from, the signer's validity, balance and role, the head-start checkpoint and what is left of it, whether a chunk is running, and the exact command to run next. No flags, no writes, nothing signed. | — | — |
| `scripts/stop-old-keeper.mjs` | script | Stops old keeper pm2 apps, pid files and raw keeper processes before a live start; survivors are FAILED; no secret read or printed. | `phone-live-tonight.test.ts` | — |
| `scripts/strict-check.mjs` | tooling | Enforces strictness.json against the source inside npm run verify — catch handler text only with an attached // strict: marker, no silent fallback returns, no un-awaited promise results including bare promise call statements, and no dropped or unchecked assigned emit results. | `strict-check.test.ts` | — |
| `scripts/supabase-sync.ts` | code | Mirrors the verified audit chain, executions, fee-ledger rows, cursor and policy snapshot into Supabase over https, with fee rows under the chain CHAIN_ID names (default 8453); archives the audit file to Storage with --archive. | — | The script itself has no automated run against a project and is not called by the keeper send path - it is a manual operator command. |
| `scripts/sweep.ts` | tooling | Sends the sweep plan computed by src/sweep.ts after estimating gas for every transfer, refusing when ETH does not cover gas plus the reserve, passing fixed fee fields and checking every receipt status. | — | — |
| `scripts/telemetry.ts` | script | The live board: key usage, ramp state and the audit tail. | — | — |
| `scripts/terminal-pickup.mjs` | tooling | Terminal pickup box for the laptop and phone: reads ~/.config/freebuff-terminal/env or asks once with echo off, claims one queued public.terminal_commands row for its device through public.terminal_claim, refuses dangerous commands and private keys before running, runs bash -c with a 120 second timeout in its own process group, writes public.terminal_output, updates the command row, writes public.terminal_heartbeats on start and every 60 seconds, truncates long output with a marker, and retries network errors every 10 seconds with FAILED printed. | `terminal-pickup.test.ts` | No real laptop or phone run was made in this workspace; tests use an injected fetch and a runner stub or harmless commands. |
| `scripts/test-audit-verify.sh` | guard | Pins the audit verifier's exit contract: a missing log is empty by default, a failure under --require, a broken chain always fails, and an unknown argument is a caller error. | — | Runs the real script on temporary logs, so it proves the status callers see, not the chain attacks (tests/audit-chain.test.ts). |
| `scripts/test-contract.sh` | tooling | Runs the forge suite. | — | — |
| `scripts/test-fork.mjs` | tooling | Runs the live-Base fork suite; prints SKIPPED (never PASS) when no RPC is configured. | — | — |
| `scripts/test-review-idle.sh` | guard | Pins the idle review loop's arguments, gate set, exit codes and TERM handling with a stub npm, so a future edit cannot silently break the timer. | — | Stubs npm, so it tests the loop, not the four gates. |
| `scripts/time-chain-paths.ts` | tooling | Read-only timing harness for readChainPaths: runs the chain-path build N times against the configured RPC and prints per-run milliseconds, median, block, path, dropped and failure counts. Signs nothing. | — | Wall time includes RPC latency, so comparisons use the same host and run count. |
| `scripts/timeline.ts` | tooling | Prints both clocks, the configured budget and the ladder; --check fails on disorder. | — | Reads policy.json; it does not contact the chain. |
| `scripts/universal-deploy.ts` | script | Universal executor deploy command with preflight and owner-approval gates. | — | — |
| `scripts/universal-owner-setup.mjs` | script | Universal executor owner setup planner: setLender, setAllowedCall and setMaxLoan; no send in plan mode. | — | — |
| `scripts/universal-verify.ts` | script | Verifies a deployed UniversalExecutor address and its wiring. | — | — |
| `scripts/universe.ts` | tooling | Discovers every flash provider on Base with a proving call, its fee and its lendable assets with sizes, and persists the universe. | — | — |
| `scripts/verify-chains.ts` | tooling | Reads each chain entry's addresses on chain: the pool lists USDC, the router is wired to this chain's WETH, the oracle's provider names this pool, and WETH and USDC answer their symbols and decimals. Reads only. | — | — |
| `scripts/verify-contract.ts` | tooling | Submits the deployed contract to Basescan and confirms verification. | `verify-contract.test.ts` | — |
| `scripts/watch-near-alerts.ts` | script | Read-only CLI that reads the watch-near state and emits crossing-speed and dive alert records for the executor relay, dry-run by default and writing only local state. Never signs or sends a transaction. | — | Relay delivery and executor action happen outside this script; a stopped watcher leaves the state stale. |
| `scripts/watch-near.mjs` | script | Read-only near-line watch CLI: reads the fixed account set in data/liquidation-scout/watch-near.json, resolves exact bigint health at the head block with bounded RPC reads, writes state/watch-near/last.json and prints the crossing speed and dive list. Never sends and never changes contracts. | — | The account set is a snapshot from one block; runtime state under state/ is not committed, and a failed read leaves the prior state in place. |
| `scripts/watch.ts` | tooling | Runs the live watch for a fixed window: socket heads over WSS when a URL is set, the poll floor always, a gas-fundability pass on each head, and a summary of heads, hits and the host that answered. | — | Its pass is the executor's gas check, not the keeper's liquidation scan; wiring the watch into the keeper is a separate change. |
| `scripts/winning-contracts-scan.mjs` | script | Read-only Aave V3 Ethereum mainnet LiquidationCall scan on public RPC hosts with paced host rotation and backoff: ranks liquidator contracts by event count and collateral seized, reads transaction and block data and Etherscan verified source for contract winners, and writes data/discovery/winning-contracts-2026-12-21*.json. Never signs, sends or prints a key. | — | The top winners by wins and seized are unverified on Etherscan, so feature comparison for them uses events and bytecode; collateral USD is valued at the pinned head block oracle price, not each event block. |
| `scripts/workflows-check.mjs` | tooling | Lints the GitHub workflow files: no YAML anchors or aliases, no tab indentation, every job has a runner and a timeout, every action is pinned, and actionlint runs when installed. A workflow GitHub cannot parse starts no jobs at all, so this is the gate that makes that visible. | `workflows-check.test.ts` | — |
| `src/activation-state.ts` | code | Atomic persistence of step results and sent notices. | `activation-state.test.ts` | Single writer assumed; two concurrent runners would race on the rename. |
| `src/activation.ts` | code | The 16-step activation graph, its states, the ramp gauge and the resume point. | `activation.test.ts`<br>`loops-check.test.ts`<br>`playbooks.test.ts`<br>`timeline.test.ts` | Estimates are wall-clock judgements, not measurements. |
| `src/agent-boards.mjs` | code | Pure rules for the tiered agent boards: row schema, statuses, tier links, overseer roles, Tier 2 approval with a written reason, no skipped approval, and main VP-only refusal closure. | `agent-boards.test.ts` | — |
| `src/api-clients.ts` | code | API client registry and provider capability records used by the read-only status and mapping tools. | `api-clients.test.ts` | — |
| `src/dashboard.ts` | module | The dashboard and login pages as pure strings: self-contained HTML, inline CSS and browser JS with escaping, no external resource and no camera/microphone/location API. Tested rather than trusted. | `dashboard.test.ts` | — |
| `src/db.ts` | code | Maps the audit chain to mirror rows, refuses divergence, and holds the SQL that the sync and its schema test share. | `db-schema.test.ts`<br>`db.test.ts` | It never opens a connection, so it cannot prove the operator's DATABASE_URL reaches Supabase. |
| `src/dburl.ts` | code | One place that decides which Postgres a tool talks to, and never prints the credentials. | `debt.test.ts` | It validates shape, not reachability. |
| `src/deploy-gate.ts` | tooling | Pure rules for the one deploy process gate: requires verify exit 0, a fresh real-state proof with chain, block, source, value and UTC plus PT read time, a completed_stages row, an exact rollback command for every deploy path in docs/ROLLBACK.md, and all five agent passes (verify, real-state-proof, completed-stage, rollback-line, deploy-process). A missing or failed report is a refusal. | `deploy-gate.test.ts` | Pure rules only; the CLI runs verify, the read-only RPC proof, the stage file read and the wiring checks. |
| `src/deploy-roles.ts` | module | The role half of a deployment as pure rules: the refusals before a transaction is built (unset roles, one key in both, keeper key material named as the owner) and the read-back that owner() and operator() are exactly the addresses asked for. | `deploy-roles.test.ts` | — |
| `src/doc-scripts.mjs` | module | Pure rule for the doc script reference gate: finds every `npm run` or `npm run-script` reference whose script package.json does not define, allows npm flags before the script name and ignores prose where a closing backtick follows `npm run`. | `doc-scripts.test.ts` | — |
| `src/end-to-end.ts` | code | End-to-end owner-profit and council-vote checks used by the owner proof. | `end-to-end.test.ts` | — |
| `src/error-log.d.mts` | code | Type declarations for the one error path module. | — | — |
| `src/error-log.mjs` | code | One error path: build, write and read error rows against public.error_log with the public.cell_log fallback and one schema. | `error-ladders.test.ts` | — |
| `src/first-send-rehearsal.ts` | tooling | Pure rules and orchestration for the first-send rehearsal: prints the local-fork-only banner, refuses with FORK_RPC_UNSET when MAINNET_FORK_RPC_URL is unset and with FORK_RPC_INVALID, FORK_BLOCK_INVALID, FORK_START_FAILED or FORK_NOT_LOCAL on bad fork input; requires READINESS: PASS 40/40 with 0 skipped from the shared parser; checks fork chain 1, contract code, owner, operator and paused state; requires a liquidatable watched account, an allowed swap path and a positive close-factor debt; refuses a reverted eth_call or liquidation, a missing Liquidated event, an owner not paid the event profit, a non-empty contract or a non-positive profit or bonus; and checks the exact USD8 floor (gas cost plus the policy margin, $0.01) against net profit after gas. A refusal is never a pass and a failed read is never zero. | `first-send-rehearsal.test.ts` | The fork and chain reads are injected; the real anvil fork, preflight subprocess and contract reads live in scripts/rehearse-first-send.ts. |
| `src/fleet-limits.mjs` | tooling | Pure rules for the five-agent fleet limits: 5 agents, at most 40 messages per rolling hour, at most 8 per agent per rolling hour, at most 1 send per rolling minute in rotation 124e55c4, e1d2386b, bd229a74, c0b40c0e, 76c1c65c, at most 5 chats running, and an immediate queue of at most 2 agents while at least 3 stay on the main queue. A fresh state passes with zero counts; a malformed field or timestamp is a violation, never zero. | `fleet-limits.test.ts` | Pure rules only; the CLI reads the state file and the fleet itself is outside this repo. |
| `src/gate-100-core.mjs` | tooling | Pure rules for the 100/100 gate: strict problem count parsing without defaulting an unreadable output to zero, first real error line extraction from failed npm run verify output with never an empty reason, proof header word and row count comparison, webhook env pair check with no token printing, signer env address check with NOT LOADED when unset, owner and operator address match, exact operator balance against the 0.005 ETH target with no rounding, and PASS/FAIL summary with non-zero exit when any line fails. | `gate-100.test.ts` | Pure rules only; the CLI wires the chain reads, preflight, verify and strict subprocesses. |
| `src/headstart.ts` | tooling | The head-start measurement's pure rules: ranks borrowers by health factor for the watchlist and grades each liquidation against the earliest observation (early, same-block, missed, not-watched). No money path, no chain access. | `deploy-units.test.ts`<br>`headstart-catchup.test.ts`<br>`headstart-state.test.ts`<br>`headstart.test.ts` | — |
| `src/hidden-input.ts` | module | Hidden secret input for Termux: echo-off prompt with bracketed-paste, CSI and OSC removal, backspace and Ctrl+C handling, and a refusal outside a TTY, so the value never contains a paste marker or control character. | `hidden-prompt-refusal.test.ts`<br>`keeper-command.test.ts` | The real TTY raw-mode path needs a phone terminal; tests exercise the parser and the source guards only. |
| `src/integrity.ts` | code | The whole-system map: every exported function's declared inputs, returned keys, calls, writes and refusals, and the four checks that read it (contradiction, seal, live catalog, coverage). The schema reader refuses loudly when a schema change leaves tables unreadable instead of falling back to empty. | `debt.test.ts`<br>`integrity.test.ts` | Reads TypeScript by syntax, not by type checker: a value returned through a variable is marked partial and skipped by the field rule rather than guessed. The live catalog leg reads information_schema through PostgREST with SUPABASE_URL and SUPABASE_SECRET_KEY (the key on the apikey header) and is reported not run when either is absent. |
| `src/ladders.d.mts` | code | Type declarations for the shared severity ladder module. | — | — |
| `src/ladders.mjs` | code | One shared severity vocabulary for error, success, money and decision ladders from info to solomon_review, trail validation with no skipped rung, lesson row builder and end tables shared_lessons and known_issues. | `error-ladders.test.ts` | — |
| `src/operator-rotation.ts` | module | The operator rotation's guards: no address, the zero address and the owner are refused before signing, a contract operator must have code, the read back must equal the requested address, and the new operator's balance is counted in attempts. | `operator-rotation.test.ts` | It holds no chain read; the script reads owner(), operator(), code and balances. |
| `src/ops.ts` | code | Deterministic findings over the mirror, and the only shape an AI proposal may take. | `ops.test.ts` | The rules are thresholds, not forecasts; the AI path is untested against a live model. |
| `src/path-finder.ts` | code | Enumerates every simple directed cycle up to a hop cap, deduplicating rotations but not directions. | `path-finder.test.ts` | No edge-count cap beyond the overall limit; a dense graph could still be slow. |
| `src/playbooks.ts` | code | The failure catalogue: meaning, automatic response, human steps, links and retry policy. | `loops-check.test.ts`<br>`playbooks.test.ts` | Classification is phrase matching; a novel message lands in unknown by design. |
| `src/posture.ts` | code | Posture evaluation: initial state, score and refuse-if-lower rules plus the self-repair ladder. | `posture.test.ts` | — |
| `src/readiness.ts` | module | The pure rules preflight applies to a deployed contract: the approved cap ceilings, the keeper funded balance floor, the payout-event row, all six contract-read failure rows, the seven constructor values compared with the config, the zero FlashLiquidator placeholder refused as a FAIL in the configured and contract-code rows, and what a revert from liquidate means, so an authorisation refusal cannot be read as a normal protocol revert. | `core-refusal-guards.test.ts`<br>`readiness-checks.test.ts`<br>`readiness-gates.test.ts`<br>`readiness.test.ts` | Decisions only; the chain reads that feed them live in scripts/preflight.ts, and nothing in src/ imports this module. |
| `src/rollback-lines.mjs` | tooling | Pure parser for docs/ROLLBACK.md: reads deploy path rows, requires a non-empty exact rollback command in backticks for each deploy path, and reports a missing row or missing command as a named problem. | `rollback-lines.test.ts` | Checks that a command is written in the page; it does not run the rollback commands or check live chain state. |
| `src/shared-ledger.ts` | code | Shared ledger map and learning bus for project cgahfflzotplqsanetbb: project writes and reads, lesson validation, rule aggregation and citation before acting. | `shared-ledger.test.ts` | — |
| `src/solomon.d.mts` | code | Type declarations for the Solomon module. | — | — |
| `src/solomon.mjs` | code | Solomon pass: reads new error rows, writes fix lessons to shared_lessons, fills known_issues.solomon_feedback_ref and posts needs_help or needs_approval to the agent boards. | `error-ladders.test.ts` | — |
| `src/spec.ts` | module | Renders the spec into the API reference and the error list, and holds the drift rules: ABI equality, a Base address or a not-on-Base line for each of the eleven providers, the executor's errors against its artifact, recorded claims with sources, generated freshness, known addresses, doc claims and the changelog digest. | `chains-config.test.ts`<br>`contract-artifact.test.ts`<br>`debt-reads.test.ts`<br>`deploy-universal.test.ts`<br>`spec-check.test.ts` | Decisions only. The chain proof that a live address holds the code is `npm run verify:contract`, which needs an RPC and is not part of the offline gate. |
| `src/timeline.ts` | tooling | The ordering laws between the project clock and the contest clock; a checker, not a send-path module. | `timeline.test.ts` | Checks the plan and the send path, not the network. |
| `src/timing.ts` | module | Timing and location policy for the head-start measurement: monotonic-vs-wall-clock rules, chain-clock skew, observation staleness, millisecond head start and endpoint host. Pure; no chain or filesystem access. | `debt.test.ts`<br>`timing.test.ts` | — |
| `src/venues-base.ts` | module | Loads and validates data/base-venues.json for the keeper: refuses a measurement with no read time, no source, wrong chain, no block window, zero reserves/pools/quotes, a failed quote, zero measured liquidity, or any SWAP_PATHS label not covered. | `venues-base.test.ts` | Offline validation of a committed measurement; it does not fetch from chain. |
| `tests-audit/FlashLiquidator.audit.t.sol` | test | Adversarial suite for the canonical contract at 537f581, written as an attacker with the operator key stolen: callback binding and one-shot payloads, pause and revocation, payout and accounting, the profit floor against a hostile route, the router allowance after a swap that under-pulls, the missing on-chain cap, the deadline and a lying route. Run by scripts/test-contract.sh inside npm run verify; never built by npm run compile:contract and never deployed. | — | — |
| `tests-red/failing.test.ts` | fixture | Deliberately failing test that proves check:red reports failures as failures. Never run by npm test. | — | — |
| `tests/access.test.ts` | test | Access policy: missing/short/repeated/placeholder tokens refused, exact constant-time matching, private-bind allowlist, cookie flags and the attempt limiter. | — | — |
| `tests/account-predictions.test.ts` | test | Pins the 92 snapshot scores and tiers, tier boundaries, carry-days formula, readWatchData on current watch data, the exact seven-indicator order and bad-read/single-pool/short-window refusals, and the acceptance rule including every refusal code. | — | — |
| `tests/accountability.test.ts` | test | Pins known-issue merge, fix proof rules, VP report completeness and FAILED reads. | — | — |
| `tests/accuracy.test.ts` | test | Pins the R8 ladder, the FAILED reading, the caps, the two-source money check and the send-once guard. | — | — |
| `tests/activation-state.test.ts` | test | Pins atomic persistence, refusal of a damaged file and notice capping. | — | — |
| `tests/activation.test.ts` | test | Pins the activation graph, isolation of failures and the gauges. | — | — |
| `tests/agent-boards.test.ts` | test | Pins the tiered agent board rules: three linked boards and overseers, missing link and overseer red cases, skipped approval red cases, the Tier 1 -> Tier 2 -> Tier 3 workflow, main VP-only refusal closure, CLI writes, and the gate red then green. | — | — |
| `tests/agents-md-numbers.test.ts` | test | Pins every hard number in root AGENTS.md to the code constant and the latest measured gas read: the gas plus one cent floor, chain ids, contract and role addresses, deploy block and byte size, RPC order, event, rule, refusal, round, roll and landing counts, and the measured gas floor arithmetic. | — | — |
| `tests/ai-register.test.ts` | test | Pins one AI-register row per AI component in the inventory with implementation, source, tool and status. | — | — |
| `tests/alerts.test.ts` | test | Alert redaction, channel detection and text shape. | — | — |
| `tests/allow-paths.test.ts` | test | One test per refusal in the allowlist step: wrong chain, key not the owner, key disagreeing with OWNER_ADDRESS, balance below the gas estimate, a reserve with no code or decimals, a Base-only symbol dropped, a fee tier with no pool, a two-hop path with one dead hop, the read back one short, and that the script uses no hardcoded chain. | — | Offline: reserves, pools and balances are values, so it proves the decisions and not the live reads. |
| `tests/api-clients.test.ts` | test | Pins the API client registry and provider capability records. | — | — |
| `tests/attempt.test.ts` | test | Proves the failed-attempt rule: no audit, no change and empty cause are refused before any write, zero or below net is FAILED, a profitable attempt is SUCCESS, a supported failed attempt writes the attempt and attempt-audit records, the quote context carries every attempt field, and direct, simulated and bundle paths use the writer. | — | Offline: the attempt file and audit sink are injected, so it proves the writer and the source wiring, not a live send. |
| `tests/audit-chain.test.ts` | test | Audit chain detects edits, deletions, reordering; legacy logs are sealed without losing bytes. | — | — |
| `tests/balance-report.test.ts` | test | Balance report contract, including a spawned CLI that must fail. | — | — |
| `tests/bidder.test.ts` | test | Pins the five refusals, the profit clamp, and the ceiling as a hard edge across six profit levels. | — | — |
| `tests/borrowers.test.ts` | test | Proves mainnet Borrow scans use 100-block chunks, fall back across hosts on refusal or rate limit with one concise host cooldown line, redact a keyed URL, cool a 403 or 429 host for five minutes with no request body logged, skip rpc.flashbots.net for log ranges, split size-refused ranges without dropping blocks, fail closed when every host refuses or is cooling and retry from the first unread block, keep reading every chunk after the borrower cap, and include the measured mainnet fallback hosts. | — | — |
| `tests/brain-heartbeat.test.ts` | test | Offline tests for the Cloud Brain heartbeat writer: env name, URL and interval validation, authenticated request shape, throttle, coalescing, counted failures, token scrubbing and no money path. | — | — |
| `tests/bundle-preflight.test.ts` | test | One test per pre-post guard: a non-operator key, another contract, no code, the wrong chain, a stale nonce, an unpaid signer, a signer who can pay execution gas but not the builder payment plus its gas, and a simulated revert are each refused with the relay never called, plus the shared preSendPreflight and preSendGuard pass and refusal tests, the timing record, the budget flag and the composition with the keeper. | — | Offline: the clock is a counter and the reads are values, so the overhead is the code's own. |
| `tests/bundle.test.ts` | test | One test per bundle guard: reused block refused, bid above the ceiling refused, profit after bid under the floor refused, the full bundle cost includes the payment and its gas, the payment address refuses zero and malformed values before signing, the same nonce not submitted twice, a relay HTTP error throws loudly, the relay call carries a timeout, a relay FAILED is recorded without blocking the other, and no signer inside the bundle module. | — | Offline: the relay is a function and the clock is an argument, so it does not test a live relay. |
| `tests/caps.test.ts` | test | Pins every cap branch, including that no override lifts a daily cap. | — | — |
| `tests/chain-paths.test.ts` | test | Chain-derived paths: chain 1 builds mainnet token addresses and never the Base WETH, a path with no pool is dropped with its reason, a Base-only symbol is dropped with its reason, a buildable but unallowed path stops the start with the path named, and the keeper and the allowlist tool produce identical hashes from one builder. | — | Offline: the reserves and pools are values, so it proves the builder and not a live chain read. |
| `tests/chains-config.test.ts` | test | Proves the chain config gate passes the three real files and refuses each bad input: wrong chain id, another chain's pool, router or WETH, wrong owner or operator, non-10 bps floor, bad fee, empty or duplicate provider ids, enabled provider without code, switched-on candidate, wrong cap value, unexisting pool, unchecksummed address, empty source, missing or stray file. | — | — |
| `tests/chains.test.ts` | test | Proves the deploy guards, the EIP-55 checksum guard, the Arbitrum One chain entry resolution, the zero placeholder deploy refusal and wrong-chain refusal, and the chain-entry verification, with a scripted transport so no network is needed. | — | — |
| `tests/check-stats.test.ts` | test | Pins the stats gate and its wiring: fails when check:stats is missing from package.json, verify does not run it or the runbook omits it; proves the gate passes on this repository and fails on a figure missing n, window, source or bound, a value that differs from its source, a dropped test count, an address record without its chain read, and a missing or empty baseline. | — | — |
| `tests/clock.test.ts` | test | Pins the UTC and America/Los_Angeles dual time example in PST, the summer PDT clock and the invalid-date refusal. | — | — |
| `tests/cloudflare-env-names.test.ts` | test | Pins the Cloudflare API env names to Chenzo's document: ONEINCH_API first and every required spelling in the Worker Env, env template, Cloudflare docs and secret checklists; fails when a name drifts or an old Cloudflare or relay spelling returns, checks the provider module exports the canonical list in order, and checks the Cloudflare doc lists the routes, bindings, deploy command and per-secret commands. | — | — |
| `tests/competition.test.ts` | test | Pins the latency budget, the tip ladder and the per-position stop. | — | — |
| `tests/compliance.test.ts` | test | Fails if a permanent switch is turned off or the staging document stops naming it. | — | — |
| `tests/config-alias.test.ts` | test | Accepted spellings and precedence for RPC_URL, BASE_RPC_URL, RPC_URLS, the websocket names and the Basescan names, including the warning that names what was ignored and the placeholder rule. | — | — |
| `tests/config-private-key.test.ts` | test | PRIVATE_KEY normalization and the DRY_RUN gate. | — | — |
| `tests/contract-address.test.ts` | test | Pins the address src/config.ts exports to the contract in data/executor-deployment.json, as the same checksummed string. | — | — |
| `tests/contract-artifact.test.ts` | test | Proves the pretest step on a fixture: a missing artifact is built, a present one is not recompiled, a failed build and an exit-0 build that writes nothing both exit 1 with one line naming the file and npm run compile:contract, and the guard covers exactly the files scripts/deploy.ts and tests/spec-check.test.ts read. It runs the step as a child process, so its only import is the artifact paths it compares against. | — | — |
| `tests/controls-check.test.ts` | test | Pins the controls env corpus scan: a fixture env name read only by cloud-brain/src passes while the scan includes cloud-brain, so removing the cloud-brain scan fails the test. | — | — |
| `tests/core-refusal-guards.test.ts` | test | Pins the m244 audit fixes F1-F7: zero margin, zero floor, MIN_SIGNER_ETH zero, and the bundle cap check. | — | — |
| `tests/crossing-eta.test.ts` | test | Covers crossing ETA parsing, gap and debt-growth arithmetic, block-time interpolation, formatting and the saved crossing-eta snapshot shape. | — | — |
| `tests/dashboard.test.ts` | test | Page absence: no external script, style, font or URL, no device-capture API, no token echo, semantic main/skip-link/aria-live markup and read-only endpoints only. | — | — |
| `tests/db-schema.test.ts` | test | Pins db/schema.sql and the shared statements by running them against a real Postgres engine (PGlite): append-only conflicts, the foreign key, the single-row cursor and the digest-unique archive. | — | — |
| `tests/db.test.ts` | test | Pins the mirror mapping, chunking, archive digest and the three divergence refusals. | — | — |
| `tests/debt-keeper.test.ts` | test | Proves runKeeper refuses to start on a halted state and on a live run with no alert channel, both before the first chain read, and that the Base client it builds polls every 250 ms. | — | — |
| `tests/debt-loop.test.ts` | test | Pins the six-link debt loop check and CLI: each link failure, missing source/time/receipt, report value/source/UTC/PT lines, CLI exit codes, alert delivery and the npm script/source guards. | — | — |
| `tests/debt-money.test.ts` | test | Calls the money-path helpers that had no test: the ledger accounts and file, the policy digest and success counter, the funding mode, the wallet refusal, the reserve reader (including a failed metadata call), the native balance reader on an unreachable endpoint, and two alert-resend refusals. | — | — |
| `tests/debt-reads.test.ts` | test | Calls the reads and the formatting that had no test: the roll state and audit text, the rendered summary, sleep, the env file loader, the layered secret file reader and the generated spec pages. | — | — |
| `tests/debt.test.ts` | test | Calls the functions the integrity check found untested, in the order the debt was ranked: the money path and its refusals first, then the reads that decide where a tool connects, then formatting, then the live catalog query, header and its not-run path. | — | — |
| `tests/decisions.test.ts` | test | Decision throttle windows and audit volume. | — | — |
| `tests/deploy-gate.test.ts` | test | Proves the deploy gate passes only with verify exit 0, fresh real-state proof, a completed_stages row, exact rollback lines and five agent passes; fails on missing verify exit 0, missing rollback line, fewer than five agents and any failed agent; runs the CLI against a mock RPC and fake npm; and pins package, workflow and deploy.ts wiring. | — | — |
| `tests/deploy-roles.test.ts` | test | Pins the deploy role rules and the post-deploy read-back, including that a stored owner which differs from OWNER_ADDRESS fails. | — | — |
| `tests/deploy-units.test.ts` | test | The always-on deployment contract: the keeper runs the compiled entry point npm start runs, the measurement restarts the chunking wrapper that keeps the 72-hour clock, no unit carries a secret, writes stay inside logs/ and state/, every unit restarts and stops on SIGTERM, and a restart 30 hours in leaves 42. | — | — |
| `tests/deploy-universal.test.ts` | test | Proves the prepare-only deploy plan prints the ordered owner calls and the 16 built paths, accepts candidates only with --accept-candidates, and refuses when a guard input is missing: config file, artifact, a named function, the 7-argument constructor, bytecode, spec paths, caps, providers, constructor addresses. | — | — |
| `tests/direction.test.ts` | test | Pins direction learning, the suppression threshold, ranking by net rather than gross, and pruning. | — | — |
| `tests/dislocation.test.ts` | test | Pins the z-score states, the cost-gated verdict and the book signal's refusals. | — | — |
| `tests/doc-constants.test.ts` | test | Pins the doc-constant guard on three fixtures and on this repository: drift fails, agreement passes, a vanished claim fails. The register itself is read by the guard, so the guard is what this test pins. | — | — |
| `tests/doc-scripts.test.ts` | test | Pins the doc script reference gate: a missing npm script in a line or fence fails, npm flags and defined scripts pass, the gate goes red on a fixture and green on the live docs, and the orphan gates and new gate are wired into package.json, verify, RUNBOOK and the test register. | — | — |
| `tests/end-to-end.test.ts` | test | Pins the owner-proof, council-vote and balance read checks. | — | — |
| `tests/env-names.test.ts` | test | Locks the accepted aliases and primary-before-fallback precedence for Supabase, webhook, keeper and owner keys and addresses, including envFirst blank handling. | — | — |
| `tests/error-ladders.test.ts` | test | Tests for the one error path, cell_log fallback, four ladders, skipped rung, dropped error row, closed error lesson, Solomon writes and board posts, and the error-ladder gate. | — | — |
| `tests/errors-route.test.ts` | test | Tests for the relay errors route: auth, since validation, error_log read, cell_log fallback, redaction and failures. | — | — |
| `tests/event-feed.test.ts` | test | Pins reconnect, staleness, gaps and the health line. | — | — |
| `tests/execute.test.ts` | test | Funding mode and send/charge semantics, plus the fresh pre-send refusal tests before writeContract and sendRawTransaction: wrong chain id, non-operator signer, nonce mismatch and simulation revert on both the normal flash send and the raw pre-signed send, the direct approve gas refusal when the signer cannot pay approve plus swap gas, the approve-then-swap order, and the source-order guards. | — | — |
| `tests/executor.test.ts` | test | Pins the eight refusal codes, the ordering of the checks, the plan's own sha256, and the absence of any signing or broadcasting surface. | — | — |
| `tests/external-docs.test.ts` | test | Pins the external-doc records, Etherscan URLs and KEY facts, and keeps absent provider rows FAILED. | — | — |
| `tests/fatal.test.ts` | test | Pins the fatal path: recording order, alert timeout, startup failures that do not halt, and a second-failure exit. | — | — |
| `tests/fee-ledger.test.ts` | test | Pins the committed public.notify_push and public.fee_ledger SQL against the live catalog using PGlite, proves a missing notify function fails loudly, proves fee inserts fire the trigger through notify_push to net.http_post and store their rows, proves the keeper send path calls the automatic fee-ledger writer for a confirmed trade, and keeps the manual supabase sync as the idempotent retry. | — | — |
| `tests/finish-mainnet.test.ts` | test | Proves the finish script rules: one-line documented command, shell wrapper syntax and refusals, dry-run read-only plan, wrong chain and address refusals, exact wei shortfall stop before prompts, missing RPC_URL env refusal, 0.005 ETH send cap, zero owner requirement when the operator already holds the target, actual send plus gas owner requirement, target/signer-floor sharing, secret env merge and redaction, live step order, readiness refusal and keeper live/status/log verification against fake dependencies, and a live refusal through deploy/termux/finish-mainnet.sh and scripts/finish-mainnet.ts for fake FAIL 35/40, missing readiness line and empty output with a positive exact PASS 40/40 control. | — | Offline: the real hidden TTY prompts and a live mainnet transaction are not run. |
| `tests/first-send-rehearsal.test.ts` | test | Proves the first-send rehearsal end to end with a fake fork: pins the live contract, owner, operator and chain; checks the banner, gas cost, bonus, floor and net on the pass path; breaks one field at a time in a scratch copy for every refusal code (FORK_RPC_UNSET, FORK_RPC_INVALID, FORK_BLOCK_INVALID, FORK_START_FAILED, FORK_NOT_LOCAL, READINESS_REFUSED, FORK_READ_FAILED, FORK_CHAIN_REFUSED, CONTRACT_MISSING, CONTRACT_STATE_REFUSED, NO_LIQUIDATABLE_ACCOUNT, NO_SWAP_PATH, PATH_NOT_ALLOWED, SIMULATION_REVERTED, LIQUIDATION_REVERTED, NO_LIQUIDATED_EVENT, OWNER_NOT_PAID, CONTRACT_BALANCE_NOT_EMPTY, PROFIT_NOT_POSITIVE, BONUS_NOT_POSITIVE, FLOOR_POLICY_REFUSED, NET_BELOW_FLOOR) and requires exit 1, no pass and no later stage; and spawns the script with MAINNET_FORK_RPC_URL deleted to prove FORK_RPC_UNSET on stdout/stderr with exit 1. | — | — |
| `tests/flash-fee.test.ts` | test | The Balancer fee reader: WAD parsing, live reads, a zero collector, and every failure mode that must not become zero. | — | — |
| `tests/flash-universe.test.ts` | test | Pins the universe shape, selection order and named provider rejections. | — | — |
| `tests/flash.test.ts` | test | Uniswap path encoding, the swap-path table, and the weETH/WETH deeper-pool selector on fake chain reads. | — | — |
| `tests/fleet-limits.test.ts` | test | Proves every fleet cap fails when broken (over 5 agents, over 40 messages per hour, over 8 per agent, 5 sends in one minute, out-of-rotation send, over 5 running chats, over 2 immediate with under 3 main), a fresh state passes, a broken state file prints FAILED and exits non-zero, the check has no send, key or write call, and npm run check:fleet is wired into npm run verify and named in docs/RUNBOOK.md. | — | — |
| `tests/floor-fee-sources.test.ts` | test | m245b source guard: pins every changed floor, fee, gas and slippage value to its stored read-only scan (n, window, block, host, California read time), the code constant, the docs citation, the corrected minProfitBps sources and the 1inch read-only no-fee statement. | — | — |
| `tests/fork-mainnet.test.ts` | test | Proves the mainnet rehearsal's front door: with no MAINNET_FORK_RPC_URL it exits 1 and names the variable and the command, never a pass; npm run test:fork names both forks; the contract and the pool it targets are the chain entry's; and its receipt checks (profit, owner delta, empty contract, success status, allowed path) cannot be removed unnoticed. | — | — |
| `tests/freebuff-cli.test.ts` | test | Pins the Freebuff CLI readiness: .agents/mcp.json parses with env-referenced headers and every URL in it is documented in a tracked repo doc (an invented URL fails the same checker), .agents/config.json gates and finalPass commands match the real package.json scripts and tsconfigs, AGENTS.md is the one instruction file under the 64,000 character cap with no CLAUDE.md fallback, and docs/INDEX.md links docs/FREEBUFF-CLI.md. | — | — |
| `tests/funding.test.ts` | test | Buffered cost, required balance and shortfall arithmetic. | — | — |
| `tests/gas-bid.test.ts` | test | Fee bid ceilings, tip share, escalation and the profit floor. | — | — |
| `tests/gate-100.test.ts` | test | Proves the gate pure rules including first error line extraction from failed verify output, the FAILED and non-zero failed-read path against a fake RPC and fake npm with no zero balance, the first verify error line and honest banner on a failed verify, the no-send/key/write source guard, the reuse of scripts/preflight.ts with the baked mainnet preflight env, and the npm and phone docs wiring. | — | — |
| `tests/head-prices.test.ts` | test | One block, one call: the accounts and the 15 reserve prices ride one Multicall3, an empty watchlist still reads prices, a failed or zero price row is dropped rather than stored as zero, the price watch takes a reading without touching the RPC, and the keeper uses the head prices with a read only as the fallback. | — | — |
| `tests/header-claims.test.ts` | test | Pins a header on every source file and fails when a header cites a missing repo path. | — | — |
| `tests/headstart-catchup.test.ts` | test | Pins windowed log backfill: a refusing endpoint, single-block failures, the cursor never passing unfetched history, the pass budget and blind-window reporting. | — | — |
| `tests/headstart-state.test.ts` | test | Resume behaviour: same clock on resume, --hours measured from the saved start, a completed run refuses to restart, clean starts on a missing or corrupt file, and a state round trip that keeps the cursor and block numbers exact. | — | — |
| `tests/headstart.test.ts` | test | The measurement's two decisions: health-factor watchlist ranking and the early/same-block/missed/not-watched verdicts. | — | — |
| `tests/health-exact.test.ts` | test | Pins exact equality at 1.05, 1.02 and 1.00 (one unit below and above do not fire), full 18- and 6-decimal payload strings, the one-entry-per-watchlist-account count (97), required watchlist fields, count floor and duplicate address refusal, top-level webhook body fields, Los Angeles time, and the source scan forbidding Number() and toFixed() in the trigger path. | — | — |
| `tests/hidden-prompt-refusal.test.ts` | test | Proves the hidden prompt on a real pseudo-terminal: the real deploy/termux/finish-mainnet.sh and scripts/finish-mainnet.ts run under util-linux script against a local fake JSON-RPC server and a temporary HOME, the malformed fake key 0xnotakey123 is typed after the prompt appears, the run exits 1 with the exact parser refusal line, the typed value never appears in the captured terminal output, no secret file is written and no transaction is sent; a second case pins the same refusal in privateKeyFromEnv. | — | Offline with a local fake RPC server and a fake malformed key; no real key, no funded key, no mainnet send and no Termux phone run. |
| `tests/history-indicators.test.ts` | test | Proves a missing outcome stays null and renders NOT MEASURED, never zero, and that the real saved data output matches the chain_indicators column shape with every outcome column null. | — | — |
| `tests/hot-list.test.ts` | test | One test per behaviour of the hot list: a crossing enters in the head block and wakes the keeper, a rival's take is not retried, an entry past the arm TTL is not used, a failed multicall is FAILED and wakes nobody, and the trigger sources contain no send. | — | Offline: the RPC, the socket and the clock are fakes, so the milliseconds measure the handoff, not the network. |
| `tests/hub-ingest-fake.test.ts` | test | Runs the real signing and HTTP code against a local stand-in for the hub's release, ingest and decisions functions that verifies each Ed25519 signature over the canonical string as chronos-console auth.ts:11-26 does. | — | — |
| `tests/hub-loop.test.ts` | test | Pins the hub publisher's contract: shadow for a dry run, the kind map, the route limits, off-unless-configured, the key file mode, never blocking, the bounded queue, the pauses, the halt and tune handler and the keeper wiring. | — | — |
| `tests/import-secrets.test.ts` | test | Pins the bulk secret import: both env files and mapping, default ~/keys.txt, mode 600 create and repair, order preservation, update in place and no second-run duplicate, two pairs on one line, quoted value stripping, refusal of whitespace or inner quotes with masked errors, IGNORED names and lines, and refusal of missing, empty or zero-recognised input without any write. | — | — |
| `tests/integrity.test.ts` | test | Proves the checker fails on a caller reading a missing key, a column the schema lacks, a broken schema reader, a dead export, a stale map, a doc constant drift and an import that is not a call, then requires this repository to have no contradiction and no drift. | — | — |
| `tests/keeper-alive.test.ts` | test | Proves npm run keeper:alive prints UP, the last heartbeat time, the heartbeat age, the self-repair threshold and the source of every value for an alive keeper, exits non-zero with a loud FAILED line for a dead process, a stale heartbeat, an unreadable lock or heartbeat (missing and damaged) and a heartbeat pid mismatch, and never prints zero or none for a missing read. | — | — |
| `tests/keeper-command.test.ts` | test | The phone keeper command's rules: the baked mainnet env, command parser refusals, hidden-input paste-marker filter, v3 keystore round trip/modes/refusals and credential planner, readiness parsing and the live gate, operator status lines, lock and log helpers, the real installer shim under a temp HOME/PREFIX, and source guards for the owner scripts. | — | Offline: the phone TTY prompt and a live start are not exercised. |
| `tests/keeper-help.test.ts` | test | Pins the help command list, daily checks, situation hints, status and logs hints, and the guided menu in plain and colored modes. | — | — |
| `tests/keeper-repair.test.ts` | test | Pins the self-repair actions: restart a down keeper, choose the next RPC host on two failures, pause swaps on each unsafe flag with persistence across a safe check or restart, prune an oversized keeper log without losing the newest lines, and retry a failed alert send with a channel-named log line. | — | — |
| `tests/keeper-send-ledger.test.ts` | test | End-to-end keeper send path with fakes only: a confirmed chain 1 send writes the gas and flash-loan-fee fee-ledger rows once with chain ethereum, the tx hash, exact fee amounts and the real send time; a failed or reverted send writes no row; a missing Supabase URL or service key logs an error and sends an alert with no zero row; a same-hash retry does not duplicate a row. | — | Fakes only: no live RPC, relay or Supabase request runs. |
| `tests/keeper-webhook-wiring.test.ts` | test | The wiring in src/keeper.ts: eleven event kinds with sixteen notifyKeeper calls, none awaited, ALERT_WEBHOOK_URL kept as the fallback when the relay fails, a call that returns while the send is still pending and reports the failure afterwards, and a guard proof that every failure path keeps its loud outcome. | — | — |
| `tests/l1-fee.test.ts` | test | The L1 fee: representative payload chain ids 1 and 8453, the mainnet measured zero with zero Base oracle reads, a measured Base read, positive fallback, and the daily-budget arithmetic it changes. | — | — |
| `tests/landing.test.ts` | test | Pins the two-block landing window, the lagging-head exemption, and the unsafe auto-replace refusal. | — | — |
| `tests/latency.test.ts` | test | Pins the latency sample, its two refusals, the percentiles and the p95 threshold. | — | — |
| `tests/ledger.test.ts` | test | Pins the unbalanced refusal, the intent-before-outcome order and tamper detection. | — | — |
| `tests/limits.test.ts` | test | The gate with the raised caps: the reviewed numbers, five maximum-cost trades stopping exactly at the daily ceiling, the per-trade cap at signing, and the raised tip clamped to the profit floor. | — | — |
| `tests/liquidation-math.test.ts` | test | Close factor, small position, bonus and seize arithmetic. | — | — |
| `tests/loan-source.test.ts` | test | Pins the lender ranking, the capacity refusal and the no-supported-lender case. | — | — |
| `tests/lock.test.ts` | test | Pins the second-keeper refusal, the stale-lock takeover and the rule that a release never deletes a newer owner's lock. | — | — |
| `tests/logger.test.ts` | test | Log line shape, routing, debug gate and never-throwing metadata. | — | — |
| `tests/loop.test.ts` | test | Pins the shared-log request shape, the configuration order, the failure contract and the key redaction. | — | — |
| `tests/loops-check.test.ts` | test | Runs scripts/loops-check.ts on a complete fixture: a nested script path named by package.json (cloud-brain/scripts/deploy-check.ts) passes without a false missing-script error, and a missing nested script path fails loudly with its full path. | — | — |
| `tests/m253-audit-closure.test.ts` | test | m253 closure guard: pins m251 audit rows B2 (CHANGELOG m248 bullet), B3 (OPEN-WORK m245b and m250 rows), B12 (clean-clone record numbers) and B15-B18 (m245b handoff log entries). | — | — |
| `tests/m257-audit-closure.test.ts` | test | m257 closure guard: pins m251 audit rows M2 (Cloudflare CHANGELOG bullet), M3 (OPEN-WORK Cloudflare and inventory rows), M20 (provider test file names and brain:test wiring), M24 (inventory JSON counts), M30 (FREEBUFF-CLI Cloudflare names), M34 (RUNBOOK Cloudflare name), M37 (inventory audit page), M38 (m228 rewritten command), M40-M41 (inventory and Cloudflare handoff logs). | — | — |
| `tests/m261-audit-closure.test.ts` | test | m261 closure guard: pins m251 audit rows B19-B22 and M42-M44 (handoff log entries with agent, device, item, did and where present done and verify fields) and M48 (Cloudflare env drift test file with all six test names and npm test wiring). | — | — |
| `tests/mainnet-status.test.ts` | test | Proves the shared funding helper matches the finish command on the recorded 16:20:50 UTC inputs, a failed RPC read prints FAILED and exits non-zero without a zero balance, the status script has no send, key or write call and only names read-only RPC methods, and docs/PHONE-COMPLETE-STEPS.md carries the one-line command and labelled sample output. | — | — |
| `tests/market.test.ts` | test | Opportunity pricing on a scripted client: close factor, bonus, seize cap, best pair, per-account weETH/WETH pool choice, and health and profit-floor refusals with WEETH_DEEPER_POOL off and on. | — | — |
| `tests/min-profit-bps.test.ts` | test | Proves setMinProfitBps(1) is the only target, refuses zero, chain 1 and the contract checksum, refuses non-cold senders, and checks the readback equals 1. | — | — |
| `tests/money-journey.test.ts` | test | Pins money journey stages and alerts. | — | — |
| `tests/money-policies.test.ts` | test | Pins the money policy register rows and guarded checks. | — | — |
| `tests/multichain.test.ts` | test | Prevents a Base-only read from being reported as no funds at all. | — | — |
| `tests/notices.test.ts` | test | Pins notice wording, levels and throttling. | — | — |
| `tests/oneinch.test.ts` | test | Offline tests for the read-only 1inch client: env-name spelling, chain allowlist, pacing, quote and spot-price requests, loud failures and no key leak. | — | — |
| `tests/operator-rotation.test.ts` | test | One test per rotation guard: a non-owner key refused, the owner as the new operator refused, the zero address refused, a missing address refused, a contract operator with no code refused, the wrong chain refused, a read back that does not match a failure, the funding count, a fee rise refused before the send, the signed transaction carrying the pinned maxFeePerGas and tip, and no owner-only script reading an operator key. | — | Offline: no RPC and no send, so it proves the decisions and not a live rotation. |
| `tests/ops.test.ts` | test | Pins the finding rules and the proposal parser, including the refusal of a money limit. | — | — |
| `tests/oracle-batch.test.ts` | test | Proves the batched oracle read: one aggregate3 at one block returns the same six prices as the six separate calls, a dead multicall falls back to those calls and counts them, an inner revert is FAILED and never zero, an empty asset list reads nothing, and the inner calldata is the selector plus the address word. | — | — |
| `tests/oracle-feed.test.ts` | test | Price-move detection and missing-data semantics. | — | — |
| `tests/outcome-logs.test.ts` | test | Pins success and money row validation, USD micro arithmetic, profit report cadence and FAILED writes. | — | — |
| `tests/outcomes.test.ts` | test | Which failures count as ours. | — | — |
| `tests/owner-key.test.ts` | test | The owner key rule: an owner-only step finds no key when only PRIVATE_KEY or DEPLOY_KEY is set, resolves OWNER_KEY or the owner keystore and says which, refuses two sources, refuses a key that is not owner() or disagrees with OWNER_ADDRESS, prints the source and never the key, and proves the allowlist script reads no operator key. | — | The hidden prompt needs a terminal; the tests prove the resolver returns no key without one, not the typed path. |
| `tests/owner-rescue.test.ts` | test | Proves the rescue destination is the cold owner, refuses redirects and non-owner keys, builds rescueToken(token, cold owner, balance), reads back zero contract balance and the cold-owner gain, and drives the real script against a mock chain. | — | — |
| `tests/path-cache-file.test.ts` | test | The file cache: one build round-trips with the same bytes and hash, a missing file is a reason and not an error, a stale entry is refused with its age, a future stamp is refused, another contract, chain or block is refused, another version and broken JSON are refused, an empty file is refused, and the keeper reads, writes and logs where the paths came from. | — | Offline: real times are passed in, so it proves the rule and not a clock. |
| `tests/path-finder.test.ts` | test | Pins cycle enumeration, deduplication, direction and the hop cap. | — | — |
| `tests/payout-outcome.test.ts` | test | What a failed payout verification means: a shortfall alerts without halting, a structural anomaly is a fault. | — | — |
| `tests/payout.test.ts` | test | Payout event decoding and verification rules. | — | — |
| `tests/phone-lines.test.ts` | test | Pins the live start plan, old keeper stop, and owner plan refusal rules. | — | — |
| `tests/phone-live-tonight.test.ts` | test | Pins the phone live guards: stale keeper stop, pm2 cleanup, secret refusal and balance floor. | — | — |
| `tests/phone-steps-fixes.test.ts` | test | Pins the phone steps audit fixes: bash deploy/termux/install.sh before any keeper command in every phone doc, the pointer to the tracked docs/PHONE-COMPLETE-STEPS.md, the honest gate:100 description with its write, signer-read and Foundry prerequisites, the corrected RUNBOOK commands and statements, and the 0.005 ETH OPEN-WORK R-MAIN-1 target. | — | — |
| `tests/playbooks.test.ts` | test | Pins the catalogue's completeness, classification and retry safety. | — | — |
| `tests/policy.test.ts` | test | Every money rule, the breaker, the budget and the shipped policy. | — | — |
| `tests/pool-board.test.ts` | test | Pins the competition score, exclusions, ranking and divergence. | — | — |
| `tests/pool-book.test.ts` | test | Pins the rolling book: windows, gaps, disappearing venues, bounds and persistence. | — | — |
| `tests/posture.test.ts` | test | Pins posture score evaluation and the refuse-if-lower rule, and checks swallowed errors. | — | — |
| `tests/prepared-routes.test.ts` | test | Pins each prepared-route invalidation by name, and the order in which they are checked. | — | — |
| `tests/prepared.test.ts` | test | Pre-signed calldata, configured chain id with a wallet mismatch refusal, signature recovery and TTL invalidation. | — | — |
| `tests/price-hook.test.ts` | test | The price hook guards: the optimal range condition, one alert per crossing, the loud 12 h hold, the loud HTTP polling fallback, FAILED reads that are never zero, and the wrong-chain, wrong-operator and failed-simulation refusals. | — | — |
| `tests/price-shock.test.ts` | test | Covers collateral price-shock arithmetic, health parsing, big-account selection and the saved price-shock snapshot shape. | — | — |
| `tests/price-usd.test.ts` | test | ETH in dollars: the three sources in order, a 500 from the first falling through to the second, missing keys skipped without a warning when the oracle answers and named when every source fails, all three failing to one named refusal and never a zero, a zero or a string answer refused, the sixty-second cache with no second HTTP call, both keys scrubbed from every log line and from the thrown message, and the keeper wiring scanned from the source so a second path to the price cannot appear. | — | — |
| `tests/profit-floor.test.ts` | test | Proves the default one-cent margin over gas, the exact gas + $0.01 boundary, refusal of a net below gas + $0.01 or a floor above gas + $0.01, the fee gas budget and fail-closed invalid inputs. | — | — |
| `tests/proof-register.test.ts` | test | Pins proof register validation: source, link, quote, derived marking and row counts. | — | — |
| `tests/provider-math.test.ts` | test | Executed integer-maths tests: V2 repayment is at or above the pair's ceiling and never short, and the profit floor rounds down by at most one wei. | — | — |
| `tests/push-lane.test.ts` | test | The push lane: five pool events on one topic filter, the debt owner rather than the caller, refusals by name, one socket fanned out, heartbeat and silence, head coalescing under backpressure, and a blind watch that can never be read as a quiet one. The keeper wiring is scanned from the source, so this test does not import it. | — | — |
| `tests/readiness-checks.test.ts` | test | Pins every one of the 40 named readiness checks with pure inputs: each row rule fails when its check breaks and passes when it is right, the Arbitrum zero placeholder contract row is a loud FAIL rather than a skip or pass, and preflight prints every check through its row builder. | — | — |
| `tests/readiness-gates.test.ts` | test | Pins the readiness gates: revert table against the contract source, skipped checks outside the pass count, ABI drift both ways, approved ceilings against policy.json, Arbitrum readiness refusing the zero placeholder loudly, the deploy workflow chain check refusing chain 42161 until a real contract is recorded, and an unknown chain id refused with the known chains named. | — | — |
| `tests/readiness.test.ts` | test | Pins the cap ceilings, the case-insensitive wiring compare, the unset-expectation rule, the keeper funded floor and shortfall row, the payout-event row that must not say present on failure, the six contract-read failure rows, the preflight calls to those pure rules, and every revert class, including that a node returning no revert data is never a pass. | — | — |
| `tests/reconcile.test.ts` | test | Pins the tolerance, the dust floor and each discrepancy kind. | — | — |
| `tests/records-export.test.ts` | test | Pins the export parsing, exact USD math, CSV shape and LiquidationCall decoding. | — | — |
| `tests/redaction.test.ts` | test | Credentials out of every sink: the chained audit file, alert text and meta, the fatal halt reason, and the QuickNode and Ankr path tokens. | — | — |
| `tests/register-policy.test.ts` | test | Pins every policy.json parameter once in the register with a real guarding test. | — | — |
| `tests/replay-loop.test.ts` | test | Pins the continuous replay loop: repeat while profitable with a fresh quote every pass and an attempt record per send, stop on every floor, cap, reserve, revert, quote failure, stale quote, changed shape and attempt limit, never send after two reverts, and carry dual UTC and California time. | — | — |
| `tests/replay.test.ts` | test | Pins every reason replay must stop: policy and 30 bps floors, caps, reserve, stale quote, mainnet-first chain priority, two reverts, the attempt hard limit and the backoff window. | — | — |
| `tests/roll.test.ts` | test | Pins the roll boundary, one-report-per-window, retry on failure, the plain zero-send sentence, and the public fee-ledger row shape and loud write failure. | — | — |
| `tests/rollback-lines.test.ts` | test | Proves a deploy path with no rollback row or no exact command fails, every required deploy path and every file under deploy/termux and deploy/systemd has a row in docs/ROLLBACK.md, docs/INDEX.md links the page, and the referenced relay gap is recorded. | — | — |
| `tests/rounds.test.ts` | test | Pins the 250/125 ms Arbitrum structure, the Base block unit, the send window and the boundary drop. | — | — |
| `tests/route-encode.test.ts` | test | Pins the shared route fixture and the provider-id mapping. | — | — |
| `tests/route-plan.test.ts` | test | Pins the cost gate boundaries and the route planner's named rejections. | — | — |
| `tests/rpc-endpoints.test.ts` | test | Pins the measured Base and mainnet endpoint order, refuses any reads-only endpoint in a default list, keeps npm run rpc:check out of the build gate, and requires the .env.example copy to carry every endpoint with its measured latency and date. | — | — |
| `tests/rpc-pool.test.ts` | test | Pins the single-request law, the host order, the paid-method allowlist, the fallback rules and the host recording. | — | — |
| `tests/rpc-sockets.test.ts` | test | Clean stop closes the WebSocket RPC socket: every cached client for the configured URL is closed and another URL is untouched, no URL closes nothing, and src/index.ts calls closeRpcSockets after runKeeper returns. | — | Offline: the cache is a fake map, so it proves the close rule and not a live viem socket. |
| `tests/rule-gate.test.ts` | test | Pins the rule sub-cases that had no test: a secret-shaped string in a tracked file, a multi-line or !-bearing phone command in the docs, and a missing, damaged or stale heartbeat. | — | — |
| `tests/runbook-lock.test.ts` | test | Pins the runbook v1.0 lock: sections, counts, tokens, gates and failed Supabase sync reporting. | — | — |
| `tests/sanctions.test.ts` | test | OFAC list parsing, fail-closed behaviour and the digest. | — | — |
| `tests/secret-names.test.ts` | test | Pins accepted Supabase key names and the single ETHERSCAN_API_KEY rule. | — | — |
| `tests/secrets.test.ts` | test | The layered resolver: precedence across environment, user file, project .env and .env.example, blank and placeholder handling, the XDG path, the commented template, mode 600 on create and repair, duplicate collapse, and an import whose summary carries names and counts but no values. | — | — |
| `tests/self-repair.test.ts` | test | Pins every rule's fire case and its refusals, the off switches, the empty-observation law, the absence of a value-moving surface, the heartbeat file, and the repair flow retrying a dead alert channel through resendDeadAlertChannel. | — | — |
| `tests/send-fees.test.ts` | test | Pins the shared fee pinning: a fee rise is covered by the balance check, a failed estimate or balance read refuses loudly, and the three owner and deploy scripts send the pinned maxFeePerGas and maxPriorityFeePerGas. | — | — |
| `tests/shared-ledger.test.ts` | test | Pins the shared ledger map, write/read contract, lesson validation, rule aggregation and citation rule. | — | — |
| `tests/signer.test.ts` | test | Pins the keystore decryptor, file-permission rules, signing-source precedence and live role separation. | — | — |
| `tests/sizing.test.ts` | test | Pins the size maths: ticket as a floor, depth and hard cap binding, negative margin and gas refusal. | — | — |
| `tests/socket-url.test.ts` | test | A websocket endpoint must use ws:// or wss://: https and http are refused with the scheme named, an empty URL and a scheme-less host are refused, and the runner builds no socket for an https URL and logs the cause. | — | Offline: it proves the guard and the runner's refusal, not a live endpoint's behaviour. |
| `tests/spec-check.test.ts` | test | Proves the drift gate fails on a doctored ABI, a hand-edited page, an invented address, a moved number and a stale changelog digest, and passes on the real tree. | — | — |
| `tests/standards-hash.test.ts` | test | Pins the SHA-256 of the byte-for-byte copies of the root POLICIES.md and DEFINITIONS.md under docs/standards/; a changed copy fails the guard. | — | — |
| `tests/startup.test.ts` | test | The two chain-1 start failures: a socket that keeps dropping must back off 1 s, 2 s, 4 s instead of restarting at 1 s, the Borrow-log window must be 5,000 blocks on chain 1 and a Base day on 8453, and the documented keeper script must exist. | — | Offline: the socket and the timers are fakes, so it proves the schedule and not a live endpoint. |
| `tests/strict-check.test.ts` | test | Proves the strict-mode gate judges a catch handler on its own text only (a nearby log or marker no longer excuses a silent handler), rejects silent fallback returns, un-awaited promises (including bare promise calls), dropped emit results and assigned emit results with no ok check without a record or an attached // strict: marker, and that the shipped tree passes with zero of each. | — | — |
| `tests/supabase-gap.test.ts` | test | Guards the read-only Supabase gap survey: the missing key is stated plainly, every expected table says NOT QUERIED and never zero, and every repo table and edge function is listed. | — | — |
| `tests/supabase.test.ts` | test | Pins the PostgREST request shape, batching, retry policy, partial-failure honesty and key redaction. | — | — |
| `tests/swap-pause.test.ts` | test | Pins the pause rule (present, absent, malformed), the keeper's use of it before the send path, and the absence of any unpause surface. | — | — |
| `tests/sweep.test.ts` | test | Sweep plan arithmetic, gas reserve, gas refusal and failed receipt. | — | — |
| `tests/telemetry.test.ts` | test | Pins the secret refusal, the total decode and the latency summary. | — | — |
| `tests/terminal-pickup.test.ts` | test | Pins the terminal pickup box with an injected fake Supabase fetch: deny list refuses each dangerous pattern and runs nothing, a safe command writes real output, truncation keeps head and tail with the marker and flag, timeout kills a long command and marks timeout, config is written mode 600 with no key printed, a failed heartbeat prints FAILED, dry run claims and records refused without running, and device defaults to laptop or phone-termux and claims only its own commands. | — | — |
| `tests/terminal-style.test.ts` | test | Pins terminal color gating, PT timestamps, aligned fields, log-line parsing, level colors and secret redaction before display. | — | — |
| `tests/terminals.test.ts` | test | Pins the machine labels: device:report prints phone-termux or linux-terminal, shows present or missing for key names with no value printed, says FAILED and exits non-zero when git cannot be read; every deploy/termux script refuses outside Termux with the exact message; the command gate fails when a deploy/termux script or npm script lacks the guard; and the docs gate fails when a command block in the five listed docs has no Machine tag or puts pkg install or termux-wake-lock under a tag other than PHONE. | — | — |
| `tests/timeline.test.ts` | test | Pins the ordering laws, the phase sequence and the send-path coverage. | — | — |
| `tests/timing.test.ts` | test | Timing policy: skew in both directions, stale-block rejection, millisecond head start with negative leads suppressed, checkpoint compatibility with pre-timing state files. | — | — |
| `tests/tip-shelf.test.ts` | test | Pins the shelf derivation, the decay toward the operator floor and the bounded book. | — | — |
| `tests/triggers.test.ts` | test | Pins the four trigger laws: no send path in the module, one Multicall3 call per head, a failed read reported as FAILED and never as zero, real millisecond timings, the oracle's asset filter, the rival record with a null gas price when its read fails, and each switch falling back to polling. | — | It runs against a fake socket and a fake RPC, so it proves the decisions and not the hosts. |
| `tests/tuning.test.ts` | test | Pins the knob bounds and proves a money parameter cannot be addressed. | — | — |
| `tests/user-journey.test.ts` | test | Pins the user journey table shape and Etherscan key rule. | — | — |
| `tests/v3-math.test.ts` | test | Pins the V3 quote math against invariants and a live QuoterV2 result. | — | — |
| `tests/venues-base.test.ts` | test | Base venue measurement guard: loads the committed file, and proves refusal when read_utc, window, n/source, a quote, liquidity or one keeper path is missing. | — | Offline: the fault cases are copies of the real file with one field broken. |
| `tests/verify-contract.test.ts` | test | Pins the Etherscan V2 submit request and the seven constructor arguments: the query-versus-body split, the exact 448-character hex, the loud failure when owner or operator is missing, and the single free-plan refusal that sends no retry. | — | — |
| `tests/verify-gate.test.ts` | test | Proves npm run verify fails at the lint gate when ESLint reports one warning, and stops before typecheck. | — | — |
| `tests/vocabulary.test.ts` | test | Pins the 40 inventory vocabulary rows with evidence that exists. | — | — |
| `tests/watch-check.test.ts` | test | Proves the watch check freshness rule: all seven numbers rewrite with UTC read times, a reused read time or a read before the check starts is refused with the report untouched, missing and non-UTC fields are refused, checkWatch rereads every number, and a leftover report is replaced whole. | — | Offline: the clock is a counter and the report file is temporary, so it proves the freshness guard and not a live watch loop. |
| `tests/watch-mainnet-output.test.ts` | test | Guards the one canonical mainnet watch output jobs/watch-mainnet/last.json: the path resolver and writer and reader use one path, no second watch output file or docs copy exists in the clone, no watch output JSON is pasted into a proof doc, and the output block is not older than the newest report of it. | — | — |
| `tests/watch-near-alerts.test.ts` | test | Covers watch-near crossing-speed and dive alert payload rules: thresholds, dedupe keys, relay envelope and the saved alert fixture. | — | — |
| `tests/watch-near.test.ts` | test | Covers the near-line watch core: account-set parsing, exact bigint health ladder, speed and dive alert selection, state schema and the relay feed. | — | — |
| `tests/webhook.test.ts` | test | The keeper webhook path: report-only refusals, one short phone line per event kind, dedupe, the flood limit, a failed send that is logged and never thrown, a hanging relay that times out, and the absence of any signing call in the module. | — | — |
| `tests/workflows-check.test.ts` | test | Pins the workflow gate's script rule with a fixture that must fail and a control that must pass, then runs the gate on this repository. | — | — |
| `tests/ws-watch.test.ts` | test | Pins the watch's backoff, the close-line window, the poll floor, the transport tag and the no-batch subscription. | — | — |
| `tsconfig.json` | tooling | TypeScript build configuration. | — | — |

### Tier 4 — Reference (53)

| Module | Kind | Responsibility | Tests | Known gap |
| --- | --- | --- | --- | --- |
| `data/accounts.json` | data | The public owner and operator addresses the reports link to, and the gas floor they are measured against. | — | Addresses change only by a deliberate edit; the reports print whatever is here. |
| `data/codebase-inventory-2026-12-21.json` | data | The 2026-12-21 read-only codebase inventory and ranked gap list: command results with real exit codes, file counts and recorded gaps at base commit 7b1ad12. | — | — |
| `data/discovery/aave-full-mainnet-2026-12-20.json` | data | Saved read-only full-history Aave mainnet discovery snapshot at block 26,674,736: 28,411 borrowers with debt, health, debt USD, bonus USD, watchlist flag, sources and host read times. | — | It is one block's photograph; every health factor moves with interest and prices after the read. |
| `data/discovery/crossing-eta-2026-12-20.json` | data | Saved read-only crossing ETA calculation output at the pinned 2026-12-20 block: window, thresholds, counts, top 25, top 5 bonus and big accounts. | — | Linear projections from a saved snapshot, not live predictions or proof of future crossings. |
| `data/discovery/history-indicators-2026-12-21.json` | data | Computed chain_indicators-shaped table from the saved history scans: samples per trait bucket, null outcome columns and NOT MEASURED verdicts with reasons, plus source counts and read times. | — | No keeper win/loss outcomes exist in the readable data, so no win_pct, revert_pct or net USD is measured. |
| `data/discovery/price-shock-2026-12-20.json` | data | Saved read-only price-shock calculation output at the pinned 2026-12-20 block: assumptions, sources, block, pool, data provider, oracle, Multicall3, hosts and per-account shock sizes. | — | A single-block calculation using oracle prices and nominal bonus; it is not a liquidation quote or profit estimate. |
| `data/discovery/winning-contracts-2026-12-21-busy.json` | data | Busy 72,001-block Ethereum mainnet LiquidationCall scan: 6,075 events, 1,812 transactions, 170 winners (166 contracts), ranked by wins and seized USD with sample tx hashes and verified source text for the 5 verified contracts. | — | Read-only snapshot at one head block; top winners are unverified on Etherscan and collateral USD uses the head-block oracle price. |
| `data/discovery/winning-contracts-2026-12-21.json` | data | Recent 100,000-block Ethereum mainnet LiquidationCall scan: 150 events, 83 transactions, 36 contract winners, ranked by wins and seized USD with sample tx hashes and Etherscan source status. | — | Read-only snapshot at one head block; top winners are unverified on Etherscan and collateral USD uses the head-block oracle price. |
| `data/liquidation-scout/cache-mainnet.json` | data | The scout cache: the borrower set with the block it was built at, and the last account rows. A re-run extends the Borrow scan from that block, and reuses the rows only when the head has not moved. | — | A cache is evidence about a past read, never authority. A hand edit would make the next report claim a block it did not read. |
| `data/liquidation-scout/mainnet.json` | data | The full scout table: every borrower with debt, its health factor, debt, collateral and liquidation threshold at one block, plus the bands, the hosts, the read time and the failures. | — | It is a photograph of one block. Interest moves every health factor every block, so a row is only true at the block it names. |
| `data/liquidation-scout/watch-near-end-2026-12-20.json` | data | Tracked reconstruction of the gitignored second watch-near read at block 26675253 from the saved crossing-eta rows, used by the crossing-eta test. | — | Reconstructed from the saved calculation output; the original gitignored state file was not committed. |
| `data/liquidation-scout/watch-near.json` | data | Saved near-line watch account set at block 26,674,736: schema watch-near-set/v1, chain, pool, block hash, read time, counts and 2,593 accounts with health, debt and collateral metadata for the read-only watch-near CLI. | — | A snapshot of one block; accounts that fall near the line later or that were not in the scout cut are not in it until it is rebuilt. |
| `data/liquidation-scout/watchlist.json` | data | The fixed set watch:mainnet checks: every borrower with debt of at least $100,000 and health under 1.10 at the block the scout read, with its block and read time. | — | It is a photograph of one block, written by the scout and never by the watch. Interest moves every health factor every block, so the watch re-reads each account and trusts only its own read. |
| `data/prediction-config.json` | data | The prediction config: score method and weights 0.55/0.25/0.20, tier thresholds 1.01/1.02/1.05, the seven ordered indicators, ignored inputs, two-pool oracle gap, 24-hour velocity, trigger levels 1.05/1.02/1.00 and the acceptance thresholds. | — | It records the 2026-12-17 study and weights; a new study must update it and the pinned tests together. |
| `data/winners.txt` | data | Addresses that won Aave V3 liquidations in the measured window; used to drop pools they trade in. Evidence, not a rule. | — | — |
| `docs/**` | reference | The written records: the audit, the profit memo, policy, keys, runbook, incidents, controls, readiness, reference and this ledger. The vendor corpora that used to sit here were removed in the slimming pass; nothing under docs/ is read at runtime. | — | — |
| `docs/ACCOUNT-PREDICTIONS.md` | doc | What the prediction score and tiers mean, the ordered indicators and ignored inputs, the acceptance rule, and where alerts and triggers receive them. | — | The evidence study paths are job artifacts outside this tree; the committed config and tests are the runtime authority. |
| `docs/ALLOW-PATHS-MAINNET.md` | doc | The owner allowlist step on mainnet: the ten steps in order, the two phone commands, every refusal with its fix, and why the read back decides. | — | The gas figure is what the dry run prints, not a stored number, and it moves with the base fee. |
| `docs/AUDIT-CANONICAL-537f581.md` | doc | The attacker's audit of the contract that ships: the eight questions answered one by one, the findings, the exploit suite that pins them, and what must change before real money. | — | — |
| `docs/AUDIT-CLAIMS.md` | doc | The claim audit of 12 Dec 2026: 420 claims checked, every finding with its source, its action and its test, and the four items that could not be resolved here. | — | — |
| `docs/BUNDLE-SEND.md` | doc | What the bundle path does step by step, what each relay sees, what each relay answer means, and the one key and command that arm it. | — | The measured facts are from the competition research; nothing on the page is a live relay result. |
| `docs/CHANGELOG.md` | doc | Dated entries for the contract, the keeper and the docs, each naming its evidence, with the spec version and digest that npm run check:spec enforces. | — | — |
| `docs/COMPLIANCE.md` | doc | States which controls are permanent, what the audit trail does and does not record, and the triggers that end each deferred business-layer item. | — | — |
| `docs/ERRORS.md` | doc | Every revert reason, the condition that raises it and the one action that resolves it, generated from the spec. | — | — |
| `docs/FRONT-RUNNING.md` | doc | How ordering works on Arbitrum and Base, the bid and its five refusals, round awareness, prepared routes, the measured latency and its finding, and what a live bid needs. | — | — |
| `docs/GETTING-STARTED.md` | doc | Fresh clone to a dry run in ten minutes, with the exact commands and the two-place address refusal a new reader hits first. | — | — |
| `docs/MAINNET-DEPLOY.md` | doc | The Ethereum mainnet deploy: the six addresses with the read that identified each, the exact command and the deployer keystore it expects, the five guards, the measured gas at a named block, what the deploy leaves behind, and the owner-signed rollback. | — | — |
| `docs/MAKE-A-TRADE.md` | doc | The measurement behind the floor, speed and venue questions, the winnable count per floor, and the one recommendation ranked by dollars per month. | — | — |
| `docs/MONEY-HANDLING-STANDARD.md` | doc | The money-handling standard: clause-cited controls, applicability, authorisation and incident recording. | — | — |
| `docs/NAMES.md` | doc | The A-Z name index, generated from the tree by scripts/layout-check.mjs: every env var, policy key, config field, script, module, endpoint and document. | — | — |
| `docs/OPERATOR-ROTATION.md` | doc | What the operator role is, why the rotation needs the owner key, the two commands, every refusal, and the half-fix rule. | — | The balance a new operator needs is printed by the run, not stored here. |
| `docs/POOL-SEARCH.md` | doc | The flash universe, the pool competition board and the cost gate: what was measured, what it excludes, and what is not yet executable. | — | — |
| `docs/READINESS.md` | doc | The destination, the definition of done, the tiered checklist and the ordered open road. | — | — |
| `docs/REBUILD.md` | doc | Rebuilding the keeper after a wipe, one pasted line per step, plus the one artifact that must be saved (the secrets file) and what can be rebuilt. | — | — |
| `docs/REFERENCE.md` | doc | The API reference, generated from spec/keeper.spec.json: every function with its inputs, outputs, reverts and events, the constructor, the addresses and the numbers. | — | — |
| `docs/REPORTING.md` | doc | The report contract: what counts as an execution, every field's source, the skip groups and the retry queue. | — | — |
| `docs/RESCUE.md` | doc | Owner rescue script usage and refusals, the current native ETH gap, the Base v4 hash-only and Base v2 unverified source record, the plan only for a future contract version with owner-only ETH sweep and rescue locked to the cold owner, and the recorded Base v1-v3 pause/zero-transfer runbook for Chenzo. | — | The future contract plan is not implemented and the Base v1-v3 runbook was not executed. |
| `docs/RUNBOOK-OPS.md` | doc | Operating the 72-hour head-start measurement on vdizzle: symptom-to-command table, safe pause and resume, the decision point and the phone alerts. | — | — |
| `docs/SELF-REPAIR.md` | doc | Each of the five rules with its trigger, action, off switch and test name, every refusal code, the measurement sources, the state files, and the four blocked items. | — | — |
| `docs/STANDARDS.md` | doc | The nine external sources read on 6 Dec 2026 mapped requirement by requirement to this tree: the BSSC matrix, the guidance sources, the gaps and what closes each, and the measured live scan. | — | — |
| `docs/START-HERE.md` | doc | The one page for the phone: three sentences on what the keeper does, the single start line, the alert table with the real message text and the action per row, the one state that sends no alert, how to stop and how to check it is alive. | — | — |
| `docs/STRICT.md` | doc | Defines no-silent-error, the rules and their enforcement, the fatal path, and what the policy does not claim. | — | — |
| `docs/SYSTEM-MAP.md` | doc | The system map: the money flow, measured profit indicators, every policy field with its enforcement point, the verified API addresses and the named refusals. | — | — |
| `docs/TERMINALS.md` | doc | The two machines: laptop Ubuntu Terminal and phone Termux, their apps, shells, install tools, paste keys, Termux-only tools, how to tell which one you are in, the machine tag rule and npm run device:report. | `terminals.test.ts` | — |
| `docs/TERMUX.md` | doc | Termux setup: packages, the exact project folder, the user secret file and the command order, plus the home-folder error that produces a missing script. | — | — |
| `docs/TRIGGERS-KEEPER.md` | doc | What each head trigger does, what one head costs in RPC calls, what happens when each one fails, and the switch that turns it off. | — | The per-head costs are the call shapes the code makes, not a measurement on a live mainnet host. |
| `fixtures/route.json` | data | Canonical encoding of one two-leg route, read by the TypeScript encoder test and the Solidity fork test so drift fails a test. | — | — |
| `incomplete-contract-pieces/audited-parallel-design/FlashLiquidator.audit.t.sol` | test | Adversarial suite for the quarantined contract beside it: reference only, not compiled and not run. | — | — |
| `incomplete-contract-pieces/audited-parallel-design/FlashLiquidator.sol` | contract | Superseded liquidator from the audited parallel branch: reference only, never built, never deployed. | `FlashLiquidator.audit.t.sol` | — |
| `incomplete-contract-pieces/audited-parallel-design/README.md` | reference | Index of the superseded parallel design and why it is not the canonical contract. | — | — |
| `incomplete-contract-pieces/README.md` | reference | The quarantine rule: what may live outside the canonical contract, and the gate that enforces it. | — | — |
| `jobs/watch-mainnet/last.json` | data | The one canonical mainnet watch output written by scripts/liquidation-watch.mjs: schema watch-mainnet/v1, block, read time, hosts, counts, every account with debt, zero-debt addresses and hot flags, with no failed read hidden. | — | It is a photograph of one block and is rewritten by the next clean watch run; a run with failed reads does not overwrite it. |
| `README.md` | reference | Front door: status, quickstart, gates, generated module map, directory rules and the current blockers. | — | — |

<!-- criticality:tiers:end -->

## The connections (generated)

Every import edge in `src/`, with the tier on each side, plus fan-in: a module
many others import carries their failures, and the Tier 0/1 column shows which
of those importers are money-critical.

<!-- criticality:matrix:start -->
Every import edge inside `src/`, with the tier on each side. All of these pass the rule above.

| From | T | → | To | T | Verdict |
| --- | --- | --- | --- | --- | --- |
| `src/activation-state.ts` | 3 | → | `src/activation.ts` | 3 | same tier |
| `src/activation-state.ts` | 3 | → | `src/notices.ts` | 2 | Tier 3 consumes money code |
| `src/alerts.ts` | 2 | → | `src/logger.ts` | 1 | Tier 2 consumes money code |
| `src/allow-paths.ts` | 1 | → | `src/logger.ts` | 1 | same tier |
| `src/allow-paths.ts` | 1 | → | `src/policy.ts` | 1 | same tier |
| `src/attempts.ts` | 1 | → | `src/clock.ts` | 1 | same tier |
| `src/attempts.ts` | 1 | → | `src/policy.ts` | 1 | same tier |
| `src/attempts.ts` | 1 | → | `src/profit-floor.ts` | 0 | Tier 1 consumes money code |
| `src/bidder.ts` | 1 | → | `src/gas-bid.ts` | 1 | same tier |
| `src/borrowers.ts` | 2 | → | `src/abi.ts` | 0 | Tier 2 consumes money code |
| `src/borrowers.ts` | 2 | → | `src/chain.ts` | 0 | Tier 2 consumes money code |
| `src/borrowers.ts` | 2 | → | `src/chains.ts` | 1 | Tier 2 consumes money code |
| `src/borrowers.ts` | 2 | → | `src/config.ts` | 1 | Tier 2 consumes money code |
| `src/borrowers.ts` | 2 | → | `src/logger.ts` | 1 | Tier 2 consumes money code |
| `src/brain-heartbeat.ts` | 2 | → | `src/logger.ts` | 1 | Tier 2 consumes money code |
| `src/bundle-preflight.ts` | 1 | → | `src/abi.ts` | 0 | Tier 1 consumes money code |
| `src/bundle-preflight.ts` | 1 | → | `src/chain.ts` | 0 | Tier 1 consumes money code |
| `src/caps.ts` | 1 | → | `src/market.ts` | 1 | same tier |
| `src/caps.ts` | 1 | → | `src/policy.ts` | 1 | same tier |
| `src/chain-paths.ts` | 1 | → | `src/allow-paths.ts` | 1 | same tier |
| `src/chain-paths.ts` | 1 | → | `src/flash.ts` | 1 | same tier |
| `src/chain.ts` | 0 | → | `src/chains.ts` | 1 | Tier 1 is load-bearing for Tier 0 |
| `src/chain.ts` | 0 | → | `src/config.ts` | 1 | Tier 1 is load-bearing for Tier 0 |
| `src/chain.ts` | 0 | → | `src/logger.ts` | 1 | Tier 1 is load-bearing for Tier 0 |
| `src/chains.ts` | 1 | → | `src/abi.ts` | 0 | Tier 1 consumes money code |
| `src/competition.ts` | 2 | → | `src/gas-bid.ts` | 1 | Tier 2 consumes money code |
| `src/competition.ts` | 2 | → | `src/policy.ts` | 1 | Tier 2 consumes money code |
| `src/competition.ts` | 2 | → | `src/profit-floor.ts` | 0 | Tier 2 consumes money code |
| `src/config.ts` | 1 | → | `src/chains.ts` | 1 | same tier |
| `src/config.ts` | 1 | → | `src/finish-plan.mjs` | 1 | same tier |
| `src/config.ts` | 1 | → | `src/logger.ts` | 1 | same tier |
| `src/config.ts` | 1 | → | `src/min-profit-bps.ts` | 0 | Tier 1 consumes money code |
| `src/config.ts` | 1 | → | `src/secrets.ts` | 1 | same tier |
| `src/config.ts` | 1 | → | `src/triggers.ts` | 1 | same tier |
| `src/config.ts` | 1 | → | `src/tuning.ts` | 1 | same tier |
| `src/crossing-eta.ts` | 2 | → | `src/health-exact.ts` | 1 | Tier 2 consumes money code |
| `src/db.ts` | 3 | → | `src/records.ts` | 2 | Tier 3 consumes money code |
| `src/debt-loop.ts` | 1 | → | `src/terminal-style.ts` | 1 | same tier |
| `src/deploy-gate.ts` | 3 | → | `src/rollback-lines.mjs` | 3 | same tier |
| `src/dislocation.ts` | 1 | → | `src/pool-book.ts` | 1 | same tier |
| `src/event-feed.ts` | 1 | → | `src/dislocation.ts` | 1 | same tier |
| `src/event-feed.ts` | 1 | → | `src/pool-book.ts` | 1 | same tier |
| `src/execute.ts` | 0 | → | `src/abi.ts` | 0 | same tier |
| `src/execute.ts` | 0 | → | `src/attempts.ts` | 1 | Tier 1 is load-bearing for Tier 0 |
| `src/execute.ts` | 0 | → | `src/bundle-preflight.ts` | 1 | Tier 1 is load-bearing for Tier 0 |
| `src/execute.ts` | 0 | → | `src/caps.ts` | 1 | Tier 1 is load-bearing for Tier 0 |
| `src/execute.ts` | 0 | → | `src/chain.ts` | 0 | same tier |
| `src/execute.ts` | 0 | → | `src/config.ts` | 1 | Tier 1 is load-bearing for Tier 0 |
| `src/execute.ts` | 0 | → | `src/flash.ts` | 1 | Tier 1 is load-bearing for Tier 0 |
| `src/execute.ts` | 0 | → | `src/gas-bid.ts` | 1 | Tier 1 is load-bearing for Tier 0 |
| `src/execute.ts` | 0 | → | `src/l1-fee.ts` | 1 | Tier 1 is load-bearing for Tier 0 |
| `src/execute.ts` | 0 | → | `src/logger.ts` | 1 | Tier 1 is load-bearing for Tier 0 |
| `src/execute.ts` | 0 | → | `src/market.ts` | 1 | Tier 1 is load-bearing for Tier 0 |
| `src/execute.ts` | 0 | → | `src/prepared.ts` | 0 | same tier |
| `src/fatal.ts` | 2 | → | `src/chain.ts` | 0 | Tier 2 consumes money code |
| `src/fatal.ts` | 2 | → | `src/logger.ts` | 1 | Tier 2 consumes money code |
| `src/fee-ledger.ts` | 2 | → | `src/roll.ts` | 2 | same tier |
| `src/fee-ledger.ts` | 2 | → | `src/supabase.ts` | 2 | same tier |
| `src/first-send-rehearsal.ts` | 3 | → | `src/finish-plan.mjs` | 1 | Tier 3 consumes money code |
| `src/first-send-rehearsal.ts` | 3 | → | `src/phone-command.ts` | 1 | Tier 3 consumes money code |
| `src/flash-fee.ts` | 1 | → | `src/chain.ts` | 0 | Tier 1 consumes money code |
| `src/flash.ts` | 1 | → | `src/abi.ts` | 0 | Tier 1 consumes money code |
| `src/flash.ts` | 1 | → | `src/chain.ts` | 0 | Tier 1 consumes money code |
| `src/flash.ts` | 1 | → | `src/config.ts` | 1 | same tier |
| `src/gas-bid.ts` | 1 | → | `src/policy.ts` | 1 | same tier |
| `src/gas-bid.ts` | 1 | → | `src/profit-floor.ts` | 0 | Tier 1 consumes money code |
| `src/headstart.ts` | 3 | → | `src/timing.ts` | 3 | same tier |
| `src/holdings.ts` | 2 | → | `src/balance-report.ts` | 2 | same tier |
| `src/hot-list.ts` | 1 | → | `src/health-exact.ts` | 1 | same tier |
| `src/hub-instructions.ts` | 2 | → | `src/hub-loop.ts` | 2 | same tier |
| `src/hub-instructions.ts` | 2 | → | `src/policy.ts` | 1 | Tier 2 consumes money code |
| `src/hub-instructions.ts` | 2 | → | `src/tuning.ts` | 1 | Tier 2 consumes money code |
| `src/hub-loop.ts` | 2 | → | `src/logger.ts` | 1 | Tier 2 consumes money code |
| `src/hub-loop.ts` | 2 | → | `src/webhook.ts` | 2 | same tier |
| `src/index.ts` | 2 | → | `src/abi.ts` | 0 | Tier 2 consumes money code |
| `src/index.ts` | 2 | → | `src/account-predictions.ts` | 2 | same tier |
| `src/index.ts` | 2 | → | `src/alerts.ts` | 2 | same tier |
| `src/index.ts` | 2 | → | `src/chain.ts` | 0 | Tier 2 consumes money code |
| `src/index.ts` | 2 | → | `src/chains.ts` | 1 | Tier 2 consumes money code |
| `src/index.ts` | 2 | → | `src/config.ts` | 1 | Tier 2 consumes money code |
| `src/index.ts` | 2 | → | `src/execute.ts` | 0 | Tier 2 consumes money code |
| `src/index.ts` | 2 | → | `src/fatal.ts` | 2 | same tier |
| `src/index.ts` | 2 | → | `src/hot-list.ts` | 1 | Tier 2 consumes money code |
| `src/index.ts` | 2 | → | `src/keeper.ts` | 2 | same tier |
| `src/index.ts` | 2 | → | `src/lock.ts` | 2 | same tier |
| `src/index.ts` | 2 | → | `src/logger.ts` | 1 | Tier 2 consumes money code |
| `src/index.ts` | 2 | → | `src/loop.ts` | 2 | same tier |
| `src/index.ts` | 2 | → | `src/policy.ts` | 1 | Tier 2 consumes money code |
| `src/index.ts` | 2 | → | `src/signer.ts` | 0 | Tier 2 consumes money code |
| `src/index.ts` | 2 | → | `src/triggers.ts` | 1 | Tier 2 consumes money code |
| `src/keeper-help.ts` | 2 | → | `src/terminal-style.ts` | 1 | Tier 2 consumes money code |
| `src/keeper-repair.ts` | 2 | → | `src/config.ts` | 1 | Tier 2 consumes money code |
| `src/keeper-repair.ts` | 2 | → | `src/logger.ts` | 1 | Tier 2 consumes money code |
| `src/keeper-repair.ts` | 2 | → | `src/swap-pause.ts` | 1 | Tier 2 consumes money code |
| `src/keeper.ts` | 2 | → | `src/abi.ts` | 0 | Tier 2 consumes money code |
| `src/keeper.ts` | 2 | → | `src/account-predictions.ts` | 2 | same tier |
| `src/keeper.ts` | 2 | → | `src/alerts.ts` | 2 | same tier |
| `src/keeper.ts` | 2 | → | `src/attempts.ts` | 1 | Tier 2 consumes money code |
| `src/keeper.ts` | 2 | → | `src/borrowers.ts` | 2 | same tier |
| `src/keeper.ts` | 2 | → | `src/brain-heartbeat.ts` | 2 | same tier |
| `src/keeper.ts` | 2 | → | `src/bundle-preflight.ts` | 1 | Tier 2 consumes money code |
| `src/keeper.ts` | 2 | → | `src/bundle.ts` | 1 | Tier 2 consumes money code |
| `src/keeper.ts` | 2 | → | `src/caps.ts` | 1 | Tier 2 consumes money code |
| `src/keeper.ts` | 2 | → | `src/chain-paths.ts` | 1 | Tier 2 consumes money code |
| `src/keeper.ts` | 2 | → | `src/chain.ts` | 0 | Tier 2 consumes money code |
| `src/keeper.ts` | 2 | → | `src/chains.ts` | 1 | Tier 2 consumes money code |
| `src/keeper.ts` | 2 | → | `src/clock.ts` | 1 | Tier 2 consumes money code |
| `src/keeper.ts` | 2 | → | `src/competition.ts` | 2 | same tier |
| `src/keeper.ts` | 2 | → | `src/config.ts` | 1 | Tier 2 consumes money code |
| `src/keeper.ts` | 2 | → | `src/decisions.ts` | 2 | same tier |
| `src/keeper.ts` | 2 | → | `src/direction.ts` | 1 | Tier 2 consumes money code |
| `src/keeper.ts` | 2 | → | `src/execute.ts` | 0 | Tier 2 consumes money code |
| `src/keeper.ts` | 2 | → | `src/fee-ledger.ts` | 2 | same tier |
| `src/keeper.ts` | 2 | → | `src/flash.ts` | 1 | Tier 2 consumes money code |
| `src/keeper.ts` | 2 | → | `src/gas-bid.ts` | 1 | Tier 2 consumes money code |
| `src/keeper.ts` | 2 | → | `src/health-exact.ts` | 1 | Tier 2 consumes money code |
| `src/keeper.ts` | 2 | → | `src/heartbeat.ts` | 2 | same tier |
| `src/keeper.ts` | 2 | → | `src/hot-list.ts` | 1 | Tier 2 consumes money code |
| `src/keeper.ts` | 2 | → | `src/hub-instructions.ts` | 2 | same tier |
| `src/keeper.ts` | 2 | → | `src/hub-loop.ts` | 2 | same tier |
| `src/keeper.ts` | 2 | → | `src/l1-fee.ts` | 1 | Tier 2 consumes money code |
| `src/keeper.ts` | 2 | → | `src/landing.ts` | 1 | Tier 2 consumes money code |
| `src/keeper.ts` | 2 | → | `src/ledger.ts` | 1 | Tier 2 consumes money code |
| `src/keeper.ts` | 2 | → | `src/limit.ts` | 2 | same tier |
| `src/keeper.ts` | 2 | → | `src/logger.ts` | 1 | Tier 2 consumes money code |
| `src/keeper.ts` | 2 | → | `src/loop.ts` | 2 | same tier |
| `src/keeper.ts` | 2 | → | `src/market.ts` | 1 | Tier 2 consumes money code |
| `src/keeper.ts` | 2 | → | `src/oracle-feed.ts` | 2 | same tier |
| `src/keeper.ts` | 2 | → | `src/outcomes.ts` | 2 | same tier |
| `src/keeper.ts` | 2 | → | `src/path-cache-file.ts` | 2 | same tier |
| `src/keeper.ts` | 2 | → | `src/payout.ts` | 0 | Tier 2 consumes money code |
| `src/keeper.ts` | 2 | → | `src/policy.ts` | 1 | Tier 2 consumes money code |
| `src/keeper.ts` | 2 | → | `src/prepared.ts` | 0 | Tier 2 consumes money code |
| `src/keeper.ts` | 2 | → | `src/price-hook.ts` | 2 | same tier |
| `src/keeper.ts` | 2 | → | `src/price-usd.ts` | 1 | Tier 2 consumes money code |
| `src/keeper.ts` | 2 | → | `src/profit-floor.ts` | 0 | Tier 2 consumes money code |
| `src/keeper.ts` | 2 | → | `src/push-lane.ts` | 1 | Tier 2 consumes money code |
| `src/keeper.ts` | 2 | → | `src/replay-loop.ts` | 1 | Tier 2 consumes money code |
| `src/keeper.ts` | 2 | → | `src/replay.ts` | 1 | Tier 2 consumes money code |
| `src/keeper.ts` | 2 | → | `src/roll.ts` | 2 | same tier |
| `src/keeper.ts` | 2 | → | `src/sanctions.ts` | 1 | Tier 2 consumes money code |
| `src/keeper.ts` | 2 | → | `src/swap-pause.ts` | 1 | Tier 2 consumes money code |
| `src/keeper.ts` | 2 | → | `src/tip-shelf.ts` | 1 | Tier 2 consumes money code |
| `src/keeper.ts` | 2 | → | `src/watch-check.ts` | 2 | same tier |
| `src/keeper.ts` | 2 | → | `src/webhook.ts` | 2 | same tier |
| `src/l1-fee.ts` | 1 | → | `src/chain.ts` | 0 | Tier 1 consumes money code |
| `src/latency.ts` | 2 | → | `src/rounds.ts` | 2 | same tier |
| `src/logger.ts` | 1 | → | `src/clock.ts` | 1 | same tier |
| `src/logger.ts` | 1 | → | `src/terminal-style.ts` | 1 | same tier |
| `src/market.ts` | 1 | → | `src/abi.ts` | 0 | Tier 1 consumes money code |
| `src/market.ts` | 1 | → | `src/chain.ts` | 0 | Tier 1 consumes money code |
| `src/market.ts` | 1 | → | `src/config.ts` | 1 | same tier |
| `src/market.ts` | 1 | → | `src/direction.ts` | 1 | same tier |
| `src/market.ts` | 1 | → | `src/flash-fee.ts` | 1 | same tier |
| `src/market.ts` | 1 | → | `src/flash.ts` | 1 | same tier |
| `src/market.ts` | 1 | → | `src/health-exact.ts` | 1 | same tier |
| `src/market.ts` | 1 | → | `src/l1-fee.ts` | 1 | same tier |
| `src/market.ts` | 1 | → | `src/liquidation-math.ts` | 1 | same tier |
| `src/market.ts` | 1 | → | `src/loan-source.ts` | 1 | same tier |
| `src/market.ts` | 1 | → | `src/logger.ts` | 1 | same tier |
| `src/market.ts` | 1 | → | `src/oracle-batch.ts` | 1 | same tier |
| `src/market.ts` | 1 | → | `src/price-usd.ts` | 1 | same tier |
| `src/market.ts` | 1 | → | `src/profit-floor.ts` | 0 | Tier 1 consumes money code |
| `src/market.ts` | 1 | → | `src/sizing.ts` | 1 | same tier |
| `src/ops.ts` | 3 | → | `src/tuning.ts` | 1 | Tier 3 consumes money code |
| `src/oracle-batch.ts` | 1 | → | `src/abi.ts` | 0 | Tier 1 consumes money code |
| `src/oracle-batch.ts` | 1 | → | `src/chain.ts` | 0 | Tier 1 consumes money code |
| `src/oracle-batch.ts` | 1 | → | `src/logger.ts` | 1 | same tier |
| `src/oracle-feed.ts` | 2 | → | `src/abi.ts` | 0 | Tier 2 consumes money code |
| `src/oracle-feed.ts` | 2 | → | `src/chain.ts` | 0 | Tier 2 consumes money code |
| `src/oracle-feed.ts` | 2 | → | `src/config.ts` | 1 | Tier 2 consumes money code |
| `src/outcomes.ts` | 2 | → | `src/market.ts` | 1 | Tier 2 consumes money code |
| `src/path-cache-file.ts` | 2 | → | `src/chain-paths.ts` | 1 | Tier 2 consumes money code |
| `src/payout.ts` | 0 | → | `src/abi.ts` | 0 | same tier |
| `src/phone-command.ts` | 1 | → | `src/finish-plan.mjs` | 1 | same tier |
| `src/phone-command.ts` | 1 | → | `src/secrets.ts` | 1 | same tier |
| `src/phone-command.ts` | 1 | → | `src/signer.ts` | 0 | Tier 1 consumes money code |
| `src/phone-finish.ts` | 1 | → | `src/finish-plan.mjs` | 1 | same tier |
| `src/phone-finish.ts` | 1 | → | `src/phone-command.ts` | 1 | same tier |
| `src/phone-finish.ts` | 1 | → | `src/secrets.ts` | 1 | same tier |
| `src/policy.ts` | 1 | → | `src/logger.ts` | 1 | same tier |
| `src/policy.ts` | 1 | → | `src/market.ts` | 1 | same tier |
| `src/policy.ts` | 1 | → | `src/profit-floor.ts` | 0 | Tier 1 consumes money code |
| `src/prepared.ts` | 0 | → | `src/abi.ts` | 0 | same tier |
| `src/prepared.ts` | 0 | → | `src/caps.ts` | 1 | Tier 1 is load-bearing for Tier 0 |
| `src/prepared.ts` | 0 | → | `src/chain.ts` | 0 | same tier |
| `src/prepared.ts` | 0 | → | `src/config.ts` | 1 | Tier 1 is load-bearing for Tier 0 |
| `src/prepared.ts` | 0 | → | `src/gas-bid.ts` | 1 | Tier 1 is load-bearing for Tier 0 |
| `src/prepared.ts` | 0 | → | `src/market.ts` | 1 | Tier 1 is load-bearing for Tier 0 |
| `src/prepared.ts` | 0 | → | `src/policy.ts` | 1 | Tier 1 is load-bearing for Tier 0 |
| `src/prepared.ts` | 0 | → | `src/profit-floor.ts` | 0 | same tier |
| `src/price-hook.ts` | 2 | → | `src/chain.ts` | 0 | Tier 2 consumes money code |
| `src/price-hook.ts` | 2 | → | `src/limit.ts` | 2 | same tier |
| `src/price-hook.ts` | 2 | → | `src/logger.ts` | 1 | Tier 2 consumes money code |
| `src/price-hook.ts` | 2 | → | `src/market.ts` | 1 | Tier 2 consumes money code |
| `src/price-hook.ts` | 2 | → | `src/oracle-feed.ts` | 2 | same tier |
| `src/price-hook.ts` | 2 | → | `src/triggers.ts` | 1 | Tier 2 consumes money code |
| `src/price-shock.ts` | 2 | → | `src/crossing-eta.ts` | 2 | same tier |
| `src/price-shock.ts` | 2 | → | `src/health-exact.ts` | 1 | Tier 2 consumes money code |
| `src/price-usd.ts` | 1 | → | `src/logger.ts` | 1 | same tier |
| `src/readiness.ts` | 3 | → | `src/config.ts` | 1 | Tier 3 consumes money code |
| `src/readiness.ts` | 3 | → | `src/funding.ts` | 1 | Tier 3 consumes money code |
| `src/replay-loop.ts` | 1 | → | `src/clock.ts` | 1 | same tier |
| `src/replay-loop.ts` | 1 | → | `src/gas-bid.ts` | 1 | same tier |
| `src/replay-loop.ts` | 1 | → | `src/market.ts` | 1 | same tier |
| `src/replay-loop.ts` | 1 | → | `src/policy.ts` | 1 | same tier |
| `src/replay-loop.ts` | 1 | → | `src/replay.ts` | 1 | same tier |
| `src/replay.ts` | 1 | → | `src/caps.ts` | 1 | same tier |
| `src/replay.ts` | 1 | → | `src/policy.ts` | 1 | same tier |
| `src/replay.ts` | 1 | → | `src/profit-floor.ts` | 0 | Tier 1 consumes money code |
| `src/roll.ts` | 2 | → | `src/logger.ts` | 1 | Tier 2 consumes money code |
| `src/roll.ts` | 2 | → | `src/policy.ts` | 1 | Tier 2 consumes money code |
| `src/roll.ts` | 2 | → | `src/profit-floor.ts` | 0 | Tier 2 consumes money code |
| `src/rounds.ts` | 2 | → | `src/competition.ts` | 2 | same tier |
| `src/route-encode.ts` | 1 | → | `src/flash-universe.ts` | 1 | same tier |
| `src/route-plan.ts` | 1 | → | `src/flash-universe.ts` | 1 | same tier |
| `src/route-plan.ts` | 1 | → | `src/pool-board.ts` | 1 | same tier |
| `src/route-plan.ts` | 1 | → | `src/route-encode.ts` | 1 | same tier |
| `src/self-repair.ts` | 2 | → | `src/keeper-repair.ts` | 2 | same tier |
| `src/signer.ts` | 0 | → | `src/config.ts` | 1 | Tier 1 is load-bearing for Tier 0 |
| `src/sizing.ts` | 1 | → | `src/profit-floor.ts` | 0 | Tier 1 consumes money code |
| `src/supabase.ts` | 2 | → | `src/roll.ts` | 2 | same tier |
| `src/timeline.ts` | 3 | → | `src/activation.ts` | 3 | same tier |
| `src/timeline.ts` | 3 | → | `src/competition.ts` | 2 | Tier 3 consumes money code |
| `src/timeline.ts` | 3 | → | `src/playbooks.ts` | 3 | same tier |
| `src/triggers.ts` | 1 | → | `src/abi.ts` | 0 | Tier 1 consumes money code |
| `src/triggers.ts` | 1 | → | `src/chain.ts` | 0 | Tier 1 consumes money code |
| `src/triggers.ts` | 1 | → | `src/health-exact.ts` | 1 | same tier |
| `src/triggers.ts` | 1 | → | `src/hot-list.ts` | 1 | same tier |
| `src/triggers.ts` | 1 | → | `src/push-lane.ts` | 1 | same tier |
| `src/venues-base.ts` | 3 | → | `src/flash.ts` | 1 | Tier 3 consumes money code |
| `src/watch-near-alerts.ts` | 2 | → | `src/health-exact.ts` | 1 | Tier 2 consumes money code |
| `src/watch-near-alerts.ts` | 2 | → | `src/webhook.ts` | 2 | same tier |
| `src/webhook.ts` | 2 | → | `src/health-exact.ts` | 1 | Tier 2 consumes money code |
| `src/webhook.ts` | 2 | → | `src/logger.ts` | 1 | Tier 2 consumes money code |
| `src/webhook.ts` | 2 | → | `src/watch-near-alerts.ts` | 2 | same tier |

Fan-in: a module many others depend on carries their failures. Tier 0/1 importers are listed

| Module | Tier | Imported by | From Tier 0/1 |
| --- | --- | --- | --- |
| `src/logger.ts` | 1 | 19 | `src/allow-paths.ts`<br>`src/chain.ts`<br>`src/config.ts`<br>`src/execute.ts`<br>`src/market.ts`<br>`src/oracle-batch.ts`<br>`src/policy.ts`<br>`src/price-usd.ts` |
| `src/chain.ts` | 0 | 15 | `src/bundle-preflight.ts`<br>`src/execute.ts`<br>`src/flash-fee.ts`<br>`src/flash.ts`<br>`src/l1-fee.ts`<br>`src/market.ts`<br>`src/oracle-batch.ts`<br>`src/prepared.ts`<br>`src/triggers.ts` |
| `src/abi.ts` | 0 | 13 | `src/bundle-preflight.ts`<br>`src/chains.ts`<br>`src/execute.ts`<br>`src/flash.ts`<br>`src/market.ts`<br>`src/oracle-batch.ts`<br>`src/payout.ts`<br>`src/prepared.ts`<br>`src/triggers.ts` |
| `src/config.ts` | 1 | 12 | `src/chain.ts`<br>`src/execute.ts`<br>`src/flash.ts`<br>`src/market.ts`<br>`src/prepared.ts`<br>`src/signer.ts` |
| `src/policy.ts` | 1 | 12 | `src/allow-paths.ts`<br>`src/attempts.ts`<br>`src/caps.ts`<br>`src/gas-bid.ts`<br>`src/prepared.ts`<br>`src/replay-loop.ts`<br>`src/replay.ts` |
| `src/profit-floor.ts` | 0 | 10 | `src/attempts.ts`<br>`src/gas-bid.ts`<br>`src/market.ts`<br>`src/policy.ts`<br>`src/prepared.ts`<br>`src/replay.ts`<br>`src/sizing.ts` |
| `src/health-exact.ts` | 1 | 8 | `src/hot-list.ts`<br>`src/market.ts`<br>`src/triggers.ts` |
| `src/market.ts` | 1 | 8 | `src/caps.ts`<br>`src/execute.ts`<br>`src/policy.ts`<br>`src/prepared.ts`<br>`src/replay-loop.ts` |
| `src/gas-bid.ts` | 1 | 6 | `src/bidder.ts`<br>`src/execute.ts`<br>`src/prepared.ts`<br>`src/replay-loop.ts` |
| `src/chains.ts` | 1 | 5 | `src/chain.ts`<br>`src/config.ts` |
| `src/flash.ts` | 1 | 5 | `src/chain-paths.ts`<br>`src/execute.ts`<br>`src/market.ts` |
| `src/caps.ts` | 1 | 4 | `src/execute.ts`<br>`src/prepared.ts`<br>`src/replay.ts` |
| `src/clock.ts` | 1 | 4 | `src/attempts.ts`<br>`src/logger.ts`<br>`src/replay-loop.ts` |
| `src/finish-plan.mjs` | 1 | 4 | `src/config.ts`<br>`src/phone-command.ts`<br>`src/phone-finish.ts` |
| `src/competition.ts` | 2 | 3 | — |
| `src/hot-list.ts` | 1 | 3 | `src/triggers.ts` |
| `src/l1-fee.ts` | 1 | 3 | `src/execute.ts`<br>`src/market.ts` |
| `src/roll.ts` | 2 | 3 | — |
| `src/secrets.ts` | 1 | 3 | `src/config.ts`<br>`src/phone-command.ts`<br>`src/phone-finish.ts` |
| `src/terminal-style.ts` | 1 | 3 | `src/debt-loop.ts`<br>`src/logger.ts` |
| `src/triggers.ts` | 1 | 3 | `src/config.ts` |
| `src/tuning.ts` | 1 | 3 | `src/config.ts` |
| `src/webhook.ts` | 2 | 3 | — |
| `src/account-predictions.ts` | 2 | 2 | — |
| `src/activation.ts` | 3 | 2 | — |
| `src/alerts.ts` | 2 | 2 | — |
| `src/attempts.ts` | 1 | 2 | `src/execute.ts` |
| `src/bundle-preflight.ts` | 1 | 2 | `src/execute.ts` |
| `src/chain-paths.ts` | 1 | 2 | — |
| `src/direction.ts` | 1 | 2 | `src/market.ts` |
| `src/execute.ts` | 0 | 2 | — |
| `src/flash-universe.ts` | 1 | 2 | `src/route-encode.ts`<br>`src/route-plan.ts` |
| `src/hub-loop.ts` | 2 | 2 | — |
| `src/limit.ts` | 2 | 2 | — |
| `src/loop.ts` | 2 | 2 | — |
| `src/oracle-feed.ts` | 2 | 2 | — |
| `src/phone-command.ts` | 1 | 2 | `src/phone-finish.ts` |
| `src/pool-book.ts` | 1 | 2 | `src/dislocation.ts`<br>`src/event-feed.ts` |
| `src/prepared.ts` | 0 | 2 | `src/execute.ts` |
| `src/price-usd.ts` | 1 | 2 | `src/market.ts` |
| `src/push-lane.ts` | 1 | 2 | `src/triggers.ts` |
| `src/replay.ts` | 1 | 2 | `src/replay-loop.ts` |
| `src/signer.ts` | 0 | 2 | `src/phone-command.ts` |
| `src/swap-pause.ts` | 1 | 2 | — |
| `src/allow-paths.ts` | 1 | 1 | `src/chain-paths.ts` |
| `src/balance-report.ts` | 2 | 1 | — |
| `src/borrowers.ts` | 2 | 1 | — |
| `src/brain-heartbeat.ts` | 2 | 1 | — |
| `src/bundle.ts` | 1 | 1 | — |
| `src/crossing-eta.ts` | 2 | 1 | — |
| `src/decisions.ts` | 2 | 1 | — |
| `src/dislocation.ts` | 1 | 1 | `src/event-feed.ts` |
| `src/fatal.ts` | 2 | 1 | — |
| `src/fee-ledger.ts` | 2 | 1 | — |
| `src/flash-fee.ts` | 1 | 1 | `src/market.ts` |
| `src/funding.ts` | 1 | 1 | — |
| `src/heartbeat.ts` | 2 | 1 | — |
| `src/hub-instructions.ts` | 2 | 1 | — |
| `src/keeper-repair.ts` | 2 | 1 | — |
| `src/keeper.ts` | 2 | 1 | — |
| `src/landing.ts` | 1 | 1 | — |
| `src/ledger.ts` | 1 | 1 | — |
| `src/liquidation-math.ts` | 1 | 1 | `src/market.ts` |
| `src/loan-source.ts` | 1 | 1 | `src/market.ts` |
| `src/lock.ts` | 2 | 1 | — |
| `src/min-profit-bps.ts` | 0 | 1 | `src/config.ts` |
| `src/notices.ts` | 2 | 1 | — |
| `src/oracle-batch.ts` | 1 | 1 | `src/market.ts` |
| `src/outcomes.ts` | 2 | 1 | — |
| `src/path-cache-file.ts` | 2 | 1 | — |
| `src/payout.ts` | 0 | 1 | — |
| `src/playbooks.ts` | 3 | 1 | — |
| `src/pool-board.ts` | 1 | 1 | `src/route-plan.ts` |
| `src/price-hook.ts` | 2 | 1 | — |
| `src/records.ts` | 2 | 1 | — |
| `src/replay-loop.ts` | 1 | 1 | — |
| `src/rollback-lines.mjs` | 3 | 1 | — |
| `src/rounds.ts` | 2 | 1 | — |
| `src/route-encode.ts` | 1 | 1 | `src/route-plan.ts` |
| `src/sanctions.ts` | 1 | 1 | — |
| `src/sizing.ts` | 1 | 1 | `src/market.ts` |
| `src/supabase.ts` | 2 | 1 | — |
| `src/timing.ts` | 3 | 1 | — |
| `src/tip-shelf.ts` | 1 | 1 | — |
| `src/watch-check.ts` | 2 | 1 | — |
| `src/watch-near-alerts.ts` | 2 | 1 | — |
<!-- criticality:matrix:end -->

## How to change a tier

1. Edit `criticality.json`: the entry's `tier`, its `role`, `harm`, `tested` and
   `gaps`.
2. Run `npm run criticality:sync` to regenerate the two blocks above.
3. Run `npm run verify`. If the new tier breaks the dependency law, the checker
   prints the offending edge.
4. Moving a module **up** (toward 0) needs a test that imports it. Moving one
   **down** is a claim that its failure cannot cost money — say why in `gaps`.

## Limits

- The tiers describe **code paths**, not runtime frequency. A Tier 2 loop bug
  that stops every send is still a total failure; the tier says nothing about
  how often the code runs.
- Evidence is a pin, not a proof. `gaps` is the honest column: read it before
  trusting a tier. The forge suite is now backed by two live-Base fork tests
  (real Balancer flash loan, live protocol wiring), but there is still no fork
  test of a full liquidation against a live unhealthy position.
- The threat model is in `docs/SECURITY.md`. The contract separates a cold
  `owner` from a hot `operator`; that limits a keeper-key compromise to wasted
  gas, not theft. It cannot protect a compromised **owner** key — that needs a
  multisig or HSM, which is a deployment decision, not code.
- `keeper.ts` has no test that drives `runKeeper` itself. Its parts are covered;
  the wiring between them is not. It is Tier 2 for that reason, and that is a
  judgement you can challenge.
- Tier 4 exists so that reference material is *classified*, not so that it is
  verified. Docs can be wrong; they can also be the reason a bug was believed.
