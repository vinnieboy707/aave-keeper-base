# m377 end-to-end money blueprint: discrepancy to owner wallet

Read time: 2026-12-26 23:19–23:22 PST. Scope: read-only map; no key read, no transaction signed, sent or deployed. This file is the blueprint for one safe, profitable path. It names each stage, the code that owns it, the exact gap, and whether the evidence is proven or unproven.

## 1. Current live facts (fresh or named read)

Fresh read at Ethereum block **26720144**, 2026-12-26 23:21:11 PST, `https://ethereum-rpc.publicnode.com`:

| Item | Live value |
| --- | --- |
| Live contract `0xeD36Fb8eb38804bf3E9685aeEc9190E36BDeC0Fa` | 7,678 bytes; the older single-path build, not the universal source |
| `owner()` | `0xbdf5cC5F73e81E5BE2d495f04BAc1A864372407a` |
| `operator()` | `0x7e0E77002DDb8482707086F9e3d97c8F9cd1350f` |
| `paused()` / `minProfitBps()` / `pending()` | `false` / `1` / `0x0` |
| Operator ETH | `0.00688166998509984` ETH |
| Workspace env names (`npm run ai:status`, 2026-12-26 23:19 PST) | 1 set: `ETHERSCAN_API_KEY`; 19 missing, including `SUPABASE_URL`, `SUPABASE_SECRET_KEY`, alert names, model names and `UNISWAP_API_KEY` |

Recorded evidence (not re-measured fresh in this pass):

| Evidence | Value | Source and read time |
| --- | --- | --- |
| Readiness | `FAIL 35/40`; five signer rows fail in a keyless workspace; 0 executions, 0 trades, 0 fills, 0 fee rows | `docs/plan/money-plan-2026-12-23.md`, 2026-12-23 03:17:56 PST |
| Historical profit audit | NO-GO at $10 on Base: 0 wins in 720 sweeps, 0 observations, ~14.5 blocks detect-to-broadcast, 1.3–8.1% eligible after filters, 5–22% win rate needed to pay losing gas | `docs/PROFIT-AUDIT-REAL.md`, 2026-12-07 |
| Current-contract reachable share | Not re-measured after the floor moved from 5% of seized value to 1 bps of covered debt | `docs/PROFIT-AUDIT-REAL.md` limits and verdict |
| Latest dust snapshot | 71 accounts below 1.00 with total debt `$32.4697` and nominal 5% bonus `$0.706095`; focus rank 1 health `1.075197`, 282 h linear to 1.00 | `docs/plan/money-plan-2026-12-23.md`, 2026-12-22 reads |
| Contract audit | Live mainnet is old 7,678-byte build; F2/F3/F4/F7 fixes and universal 18-lender code are not deployed; no timelock/multisig over owner | `docs/audit/m355-contract-deep-audit-2026-12-25.md`, 2026-12-25 11:39–11:54 PST |
| History indicators | No keeper win/revert/net outcome rows; `null` and `NOT MEASURED` where the sample lacks outcomes | `docs/audit/history-scan-indicators-and-winning-contracts-2026-12-21.md`, 2026-12-21 02:35:45 PST |

**Honest verdict:** gas is not the missing piece. The operator has `0.00688` ETH, and the live blockers are the missing signer/approval/alerts, two disconnected send paths, unmeasured win rate and latency, and an unproven edge on the current contract. Do not deploy or spend more until stage 2 and stage 3 below pass.

## 2. End-to-end map: every stage, its gap and evidence status

| # | Stage | Code that owns it | What it does | Exact gap / failure mode | Evidence status |
| --- | --- | --- | --- | --- | --- |
| 1 | **Watchlist and event detection** | `src/borrowers.ts`, `src/triggers.ts`, `src/ws-watch.ts`, `src/keeper.ts` (`BorrowerIndex`, `runKeeper`) | Seeds borrowers, watches Pool events and health changes, builds hot list. | The old 72-hour run saw 0 observations because the free RPC failed 2,136 times and its cursor drifted 4.8 h behind head; watchlist was only 200 addresses. Full scan has 91,750 borrowers, but the live path does not prove it sees a liquidation before the winner. | **Proven gap:** `docs/PROFIT-AUDIT-REAL.md` §3, 2026-12-07. **Unproven:** current live detection latency and coverage. |
| 2 | **Price and health truth** | `src/market.ts` (`MarketReader.assess`, `accountDataBatch`, `oracle-batch.ts`), `src/oracle-feed.ts`, `src/mainnet-oracle.mjs`, `src/liquidation-math.ts` | Reads Aave health, oracle prices, reserve bonus, protocol fee and dust guard; sizes the close. | Oracle and DEX disagreed by 76.4 bps (WETH→USDC) and 113.6 bps (cbETH→WETH→USDC) on 7 December, larger than the 30 bps slippage assumption; the profit model can price a swap the market will not fill. Current reserve oracle vs executable Quoter basis is not continuously measured. | **Proven historical gap:** `docs/PROFIT-AUDIT-REAL.md` §2, read 2026-12-07. **Applied, proven by tests:** protocol-fee netting and dust guard in `src/market.ts`, 2026-12-26 22:53–23:00 PST. |
| 3 | **Opportunity selection and net after all costs** | `src/market.ts`, `src/sizing.ts`, `src/policy.ts`, `src/profit-floor.ts`, `src/opportunity-radar.ts`, `src/opportunity-queue.ts` | Ranks pairs, applies bonus floor, size caps, gas, flash fee, swap fee, slippage, protocol fee, L1 fee and zero profit line. | `market.ts` estimates swap cost from route fee, impact and configured slippage; it does not force a fresh executable DEX quote before the send decision. The policy zero line is net above zero, not a measured positive edge. Current 71-account snapshot is dust below gas, and current-contract reachable share is unmeasured. | **Applied/proven:** protocol fee, dust, profit floor, caps. **Unproven:** positive edge on live blocks. |
| 4 | **Two independent guardrail stacks** | Live: `src/keeper.ts`, `src/index.ts`, `src/execute.ts`, `src/prepared.ts`; offline: `src/continuous-runner.ts`, `scripts/continuous-runner.ts`, `src/fire-guardrails.ts` | Live path has `act`, simulation, caps, pre-send guard, pre-signed bundle path. Continuous runner has the ten new fire rules and JSON quote/dry-run inputs. | **Critical split:** `src/keeper.ts` does not import `src/fire-guardrails.ts`. The ten m374 fire rules (wallet floor, 150 USD operator gas ceiling, loss streak, size discipline, two-block freshness, allowlist, Chenzo gate, kill switch, alive/hurting/dead, failure records) run only in `continuous-runner.ts`, whose `submit` is `undefined` and whose quotes/dry-run are JSON files. A live keeper send therefore does not pass the new fire gate; the runner that does pass it cannot send. | **Proven from source:** `grep` shows no `fire-guardrails` import in `src/keeper.ts`; `scripts/continuous-runner.ts` sets `submit: undefined` and reads `--quotes`/`--dry-run` JSON. |
| 5 | **Approval gates before signing** | `src/index.ts` `councilGate`, `src/policy.ts`, `src/caps.ts`, `src/allow-paths.ts`, `src/bundle-preflight.ts` | Council vote, policy, caps, owner allowlist, chain/checksum/balance/nonce/simulation checks. | The live `councilGate` calls `readCouncilTradeApproval(supabaseConfig(), ...)`; with `SUPABASE_URL` and `SUPABASE_SECRET_KEY` missing, every live send is refused with `S3_COUNCIL_CONFIG`. The live path has no Chenzo per-send gate like `continuous-runner.ts` (`chenzoConfirmed`). A live keeper also refuses to start without an alert channel. | **Proven:** `src/index.ts` lines 455–470; `ai:status` shows Supabase and alert names missing at 23:19 PST. |
| 6 | **Sign and broadcast** | `src/execute.ts` (`act`, `actFlash`, `actDirect`), `src/keeper.ts` (`actOn`, `broadcast`, `sendBundle`), `src/prepared.ts` (`signLiquidation`), `src/wallet`/chain client | Simulates exact calldata, checks caps and nonce, signs and sends via wallet or Flashbots bundle path. | Readiness is 35/40 and the signer key is not loaded in this workspace; operator role check cannot pass. A pre-signed payload is valid only until `armTtlMs` and only while the route stays allowed; a rejected pre-signed send falls back to a fresh simulation, so the real latency path is still unmeasured against the block. `scripts/executor-double-tap.ts` also has no live sender. | **Proven gap:** keyless readiness and operator mismatch in `docs/READINESS.md`; no first transaction hash. |
| 7 | **On-chain liquidation and swap** | Live old `FlashLiquidator`; repo universal `contracts/FlashLiquidator.sol`; `contracts/UniversalExecutor.sol`; `src/abi.ts` | Flash loan, `liquidationCall`, swap collateral, repay, send profit to immutable owner in the debt asset. | Live mainnet is the old 7,678-byte build, not the universal source. The old build lacks the universal zero-cover check and 18-lender support, and its NatSpec floor description is stale. The universal contract is not deployed anywhere; Base/Arbitrum old deployments are not wired to this path. No timelock/multisig controls the owner. | **Proven:** live read 2026-12-26 23:21 PST (7,678 bytes); `docs/audit/m355-contract-deep-audit-2026-12-25.md` §5, §9. |
| 8 | **Receipt, payout and reconciliation** | `src/payout.ts` (`verifyPayout`), `src/attempts.ts`, `src/keeper.ts` payout snapshot, `src/ledger.ts`, `src/reconcile.ts`, `src/webhook.ts`, `src/records.ts` | Confirms same-transaction repayment, `Liquidated` event, positive owner credit; writes attempts and fee ledger. | The payout path is implemented and tested offline, but no live `Liquidated` receipt exists. Supabase ledger rows, owner credit and the `records:export` chain have never seen a real execution. Internal-only agreement is not proof. | **Unproven:** 0 executions, 0 trades, 0 fills, 0 fee rows at 2026-12-23 read; no live receipt in history. |
| 9 | **Learning loop and profit measurement** | `src/roll.ts`, `src/profit-track.ts`, `src/outcome-logs.ts`, `src/continuous-runner.ts`, `scripts/profit-report.ts`, `docs/audit/history-scan-indicators-and-winning-contracts-2026-12-21.md` | Reports every 100 sends, profit per attempt, rollups and lessons. | No live attempts means no measured win/loss, no 30-day realized profit, no measured break-even. History indicators explicitly record `NOT MEASURED` for win/revert/net traits. | **Proven gap:** `docs/audit/history-scan-indicators-and-winning-contracts-2026-12-21.md` line 59. |

## 3. Ranked fail-closed blueprint

Order matters. Stop at the first failed exit criterion. No step below requires a new wallet or exchange account.

### Stage 0 — One path, one gate (no money; highest priority)

1. Choose **one** live send path. Recommendation: make the live path the single owner of send decisions (`src/keeper.ts` + `src/execute.ts`), or make `continuous-runner.ts` drive real quotes, real dry runs and the real sender. Do not keep two paths where one has the fire rules and the other has the sender.
2. Add the ten fire-guardrail evaluators to the live send path before any signature: wallet floor, per-attempt/daily gas with the 150 USD operator ceiling, loss streak/pair blacklist, size discipline, two-block quote freshness, allowlist/fork/owner check, Chenzo gate, kill switch, alive/hurting/dead, failure record. The live path currently fails this check by source inspection.
3. Make `scripts/executor-double-tap.ts` and `scripts/continuous-runner.ts` explicitly wrapper-only or archive them; never let a second module claim to be the sender unless it calls the same single send function.
4. Exit criterion: a source test fails if the live path can sign without the fire evaluators, and only one module contains a broadcast call. This is the first thing to implement.

### Stage 1 — Prove the path before money touches it (no send; no edge claim)

1. Re-measure the current contract on the live chain: collect recent mainnet `LiquidationCall` events and replay the current `assess` sizing, protocol fee, dust, close factor and floor against each event at or before the winning block. Record first-on-event coverage, not just "profitable if we arrived".
2. Fix the RPC/log gap that made the earlier measurement blind: paid or redundant RPC for logs, pinned blocks, explicit `FAILED` reasons, no cursor drift. Do not call a `FAILED` read zero.
3. Measure the current oracle-to-DEX basis and executable Quoter output for each allowed path at the sizes the sizer selects. Replace the 30 bps assumption with a live pre-sign executable quote, or refuse when the quote is missing, stale or worse than the oracle by more than the configured bound.
4. Measure true latency from event observation to signed broadcast on the target host, with p50/p90 blocks. Target: inside the crossing block; the old measured 14.5 blocks is a hard fail.
5. Exit criterion: at least one completed 72-hour window with first-on-event observations, positive net after the fresh executable quote plus protocol fee, swap cost, L1 cost and gas; zero observations means stop, not deploy.

### Stage 2 — Make the contract path match the proven path (only after Stage 1 passes)

1. Keep the live mainnet contract until a specific, measured reason requires the universal deploy. If the universal deploy is chosen: audit report open, owner action plan, checksum/chain id checks, source verification plan, and a cold owner key or multisig/timelock requirement. The current owner is a single address with no timelock; state that as an accepted risk or fix it before any deploy.
2. If the old live build is kept, every live send must accept its limits: no universal retry, no 18-lender selection, no zero-cover check. Add off-chain checks so no zero-cover or unsupported route can be signed.
3. Confirm Base/Arbitrum are not promised until each chain has a verified deployed contract, live wiring and a measured edge. Solana stays read-only until a lender, program and execution path exist.

### Stage 3 — First live attempt, only on Chenzo's specific yes

1. Complete the operator setup on the phone: operator key for `0x7e0E...350f` only, never in chat. Verify `operator()` read matches the signer and readiness reaches `PASS 40/40`.
2. Set the alert channel (`ALERT_NTFY_URL`/`ALERT_NTFY_TOPIC` or Telegram) and the read-only Supabase credentials plus a passed, unsuperseded council trade proposal targeting the contract. These are separate gates; missing any one refuses live by design.
3. Fund only if the wallet floor test says the operator cannot pay one attempt. At the fresh read the operator has `0.00688166998509984` ETH; the old note says above the 0.005 ETH floor. Do not top up for a bid you have not measured; the old audit shows the winning bot's median gas is far above $10, so a funded wallet does not create an edge.
4. Run a dry run, then a tiny capped live attempt only after the exact send is approved. Record the transaction hash, receipt, `Liquidated` event, owner balance before/after, gas actually paid, and net profit. A failed attempt still consumes gas and must be written as a failure with the rule and cost.

### Stage 4 — Make profit repeatable and visible

1. Run at least 30 days of real attempts with receipt proof; report wins, losses, gas burned, actual net, break-even and each rule that refused. Do not claim a win rate before outcomes exist.
2. Add read-only dashboard/edge endpoints for keeper health, latest receipt, owner credit, provider status and failure records. Edge functions must be report-only or signature-gated; none may sign or move funds.
3. Develop providers only where they answer a money question: executable quotes, independent price/oracle reads, RPC failover, flash-lender fees, alert delivery. Mark dead or unauthenticated providers OFF, never READY.
4. Keep one double-entry ledger and reconcile with chain balances; internal rows alone prove nothing.

## 4. Refusals that must exist before gas is spent

Every line below must print the check name, value read, pass/refuse. Any missing read is a refusal, not a zero.

| Gate | Refuse when | Current owner / status |
| --- | --- | --- |
| Chain id and contract checksum | RPC chain is not 1; contract not exact checksum | `src/executor.ts`, `src/bundle-preflight.ts`, `src/execute.ts`; tested offline |
| Signer role | Signer is not live `operator()`, or owner == operator | `src/readiness.ts`; blocked in this workspace |
| Wallet floor and gas caps | Wallet cannot pay one attempt; attempt or day gas over 150 USD ceiling or policy caps | **Gap:** fire evaluators not on live keeper path |
| Council approval | Missing Supabase config, unreadable row, missing or superseded trade proposal | `src/index.ts`; current env lacks Supabase |
| Alert channel | Live start with no alert destination | `src/keeper.ts`; current env missing |
| Quote freshness | Same block, older than 4000 ms, nets disagree >100 bps, any cost missing | `src/fire-guardrails.ts` only in runner; **gap on live path** |
| Executable swap result | Quoter/quote worse than oracle bound, stale or failing; protocol fee not netted; dust would remain | `src/market.ts`, `src/liquidation-math.ts`; **gap: live executable quote bound not yet proven** |
| Size/depth/lender | Size above pool depth share, lender capacity, slice cap or hard cap | `src/market.ts`, `src/sizing.ts`; tested offline |
| Profit floor | Net after gas, L1, flash, swap, slippage and protocol fee <= 0 | `src/profit-floor.ts`, `src/market.ts`; tested offline |
| Pre-send simulation | `eth_call`, balance, nonce, deadline or path allowlist check fails | `src/execute.ts`, `src/keeper.ts`, `src/bundle-preflight.ts` |
| Kill switch / loss streak | STOP, host failure, rate limit, stale heartbeat, 3 reverts or second cold trip | **Gap:** `src/fire-guardrails.ts` only in runner |
| Payout proof | No `Liquidated` event, no owner balance credit, or repayment shortfall | `src/payout.ts`; tested offline, **no live receipt yet** |

## 5. What is not the problem

- **Gas money is not the missing piece.** The operator holds `0.00688166998509984` ETH at block 26720144, above the recorded 0.005 ETH floor. The historical loss came from paying gas for attempts with no proven edge, not from having zero gas.
- **Coinbase, MetaMask and Robinhood do not create edge.** They are custody, banking or price sources. Do not add them as signers. If Chenzo wants them later, add them read-only for balance/profit display after the first receipt; they are not on the critical path.
- **More provider keys do not create edge.** Only `ETHERSCAN_API_KEY` is set in this workspace; model, alert, Supabase and Uniswap names are missing. A provider must answer a measured money question.

## 6. What needs Chenzo (and only this)

1. **Phone operator key:** load the key for `0x7e0E...350f` on the phone as `PRIVATE_KEY` or keystore; never paste it in chat. Then confirm readiness `PASS 40/40` and operator role match.
2. **Alert channel:** set `ALERT_NTFY_URL` and `ALERT_NTFY_TOPIC` (or Telegram) on the host.
3. **Supabase read credentials plus a passed council trade proposal** for the keeper contract, or explicitly change the council gate policy for the first live send. Do not bypass it silently.
4. **One specific live send approval** after Stage 1 passes; the key and the yes are separate.
5. **Decision on universal deploy and owner custody:** current owner is a single EOA with no timelock/multisig; accept that risk in writing or set up multisig/timelock before any deploy. No deploy is on the shortest path to a first win.
6. **Steady profit target in dollars per week** so the measurement has a stop/go threshold.

## 7. Top 10 findings

1. The live sender (`src/keeper.ts`/`src/execute.ts`) does not enforce the ten fire guardrails; the path that does (`continuous-runner.ts`) has `submit: undefined` and reads static quote JSON. This is the first defect to fix.
2. Live readiness is recorded `FAIL 35/40`; no signer key and no alert channel in this workspace.
3. The live council gate requires Supabase config and a passed trade proposal; Supabase names are missing, so a live send is refused even if the key is loaded.
4. There is no live receipt: 0 executions, 0 trades, 0 fills, 0 fee rows; payout verification is only tested offline.
5. The measured economic edge is unproven and historically negative: 0 wins in 720 sweeps, 0 observations, ~14.5 blocks latency, and current-contract reachable share has not been re-measured.
6. The 30 bps slippage assumption is below the measured 76.4–113.6 bps oracle-to-DEX basis; the pre-sign executable quote is the missing economic guard.
7. Latest dust snapshot: 71 accounts below 1.00 with only `$0.706095` total nominal bonus; focus rank 1 is far from the line. Current market may have nothing worth gas.
8. The live contract is the old 7,678-byte build; universal fixes and 18-lender support are not deployed, and owner custody has no timelock/multisig.
9. The system has duplicate sender concepts (`keeper.ts`, `executor-double-tap.ts`, `continuous-runner.ts`, `executor.ts` dry-run); consolidation is required before trusting any gate.
10. Gas is not the blocker, and Coinbase/MetaMask/Robinhood are not the blocker. The missing pieces are one enforced path, proof of first-on-event edge, executable quotes and a real receipt.
