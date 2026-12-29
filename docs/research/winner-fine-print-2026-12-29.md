# Winner fine print: what the top public-source contracts do

[← docs map](../INDEX.md)

Read-only research, 2026-12-29, 00:10–00:45 PST. No deploy, no sign, no send, no key. Every address below is shortened; the full address is printed only by the read-only scripts, never committed here.

The reader needs no arbitrage knowledge. A liquidation bot repays part of a borrower's debt on Aave and receives collateral at a discount. An arbitrage bot buys a token on one pool and sells it on another in one transaction. Both win only when the profit after all fees and gas is positive.

## The short answer

The biggest on-chain winners on all three chains are mostly **not verified**. The contracts that take the most liquidations and the most swaps are usually small private bots or operator wallets with no public source. The public-source contracts that win are mostly:

1. one real liquidation bot, `FlashLiquidatorV8` on Ethereum mainnet;
2. one owner-operated call executor, `Executor` on Ethereum mainnet;
3. safe and smart-wallet proxies that hold an operator's funds or call a bot;
4. shared routers, settler contracts and aggregators that many bots call.

So the copy step is small on purpose. We copied **two concrete safety rules** that are proven in the one verified winner that is actually a liquidation bot. We did not copy any large router or aggregator body. The full gap list and the rejected items are below.

## How the contracts were chosen

### Sources and read times

| Chain | What was measured | Window | Source host | Read time (PST) |
| --- | --- | --- | --- | --- |
| Ethereum mainnet | Aave V3 `LiquidationCall` winner ranking, busy window | blocks 26,508,000–26,580,000; 6,075 events; 170 winners | mainnet.gateway.tenderly.co, eth.drpc.org, ethereum-rpc.publicnode.com (existing `data/discovery/winning-contracts-2026-12-21-busy.json`) | 2026-12-21 02:26 |
| Ethereum mainnet | Last 20 `LiquidationCall` events with winner type | blocks 26,689,719–26,727,247 | existing `docs/COMPETITION-MAINNET.md` | 2026-12-28 09:08 UTC window end; page read 2026-12-29 00:15 |
| Base | Aave V3 `LiquidationCall` winner count, 30 days | blocks 63,749,594–76,709,593; 3,882 events; 2,949 unique winners | base-rpc.publicnode.com | 2026-12-29 00:20 |
| Base | Uniswap V3 WETH/USDC 0.05% pool direct-swap sender count | 432,000 blocks (one day); 17,476 swap events; 332 senders | base-rpc.publicnode.com | 2026-12-29 00:24 |
| Arbitrum One | Aave V3 `LiquidationCall` winner count, 30 days | blocks 527,322,182–537,690,181; 5,650 events; 4,202 unique winners | arb1.arbitrum.io | 2026-12-29 00:20 |
| Arbitrum One | Uniswap V3 WETH/USDC 0.05% pool direct-swap sender count | 345,600 blocks (one day); 16,166 swap events; 174 senders | arb1.arbitrum.io | 2026-12-29 00:27 |
| Ethereum mainnet | Uniswap V3 WETH/USDC 0.05% pool direct-swap sender count | 7,200 blocks (one day); 6,134 swap events; 509 senders | Etherscan V2 logs (chain 1) | 2026-12-29 00:32 |
| All three | Verified source of the selected public contracts | live verified source | Etherscan V2 `getsourcecode` (one key, in project Secrets). Sourcify was tried first and returned no match for these winners | 2026-12-29 00:35–00:38 |

**How a winner was selected.** For liquidations, the winner is the `liquidator` field of the Pool's `LiquidationCall` event. For arbitrage, a direct pool swapper is the `sender` field of the Uniswap V3 `Swap` event. That catches bots that call a pool directly; it does not catch bots that only call a router. We counted events, then looked up source on Etherscan V2. A contract was eligible only when the explorer returned a non-empty contract name and source. We then took the highest-ranked eligible contracts, up to eight per chain. The pool is one WETH/USDC pool, so the arbitrage count is a sample, not all arbitrage on the chain.

### Ethereum mainnet: five public-source winners

| Rank by measured wins | Contract | Measured result | Why chosen | License |
| ---: | --- | --- | --- | --- |
| 1 among verified liquidators | `FlashLiquidatorV8` `0xb9711e…8320a5a` | 1 liquidation, $38.42 seized; one Aave flow in the busy window | The only verified contract that is itself a liquidation bot in the top 170 winners | MIT |
| 2 | `Executor` `0x1633ae…3aa5d41` | 1 liquidation, $614,401.52 seized | Verified winner and a real owner-operated batch executor | MIT |
| 3 | `ERC1967Proxy` `0xad213a…b2d3221` | 46 liquidations; implementation `0xc86186…f7e7e7` is unverified | Top verified proxy by wins; useful only as a proxy pattern | MIT |
| 4 | `EthereumVaultConnector` `0x0c9a3d…519ee383` | 1 liquidation | Verified winner; it is vault infrastructure, not a bot | MIT/GPL-2.0-or-later |
| 5 | `Multicall3` `0xca11bd…76ca11` | 1 event | Verified batch utility used by a winner; not a strategy | MIT |

The top winners by wins (`0xd1c6ac…`, `0x2f58c3…`, `0x2ae6a0…`, `0x00acd5…`, `0x5ec72d…`, `0xdaac88…`, `0x9de5fd…`, `0x39a4fd…`) all had **no verified source**. The last-20 table shows the same: 12 of 13 winners were operator wallets with no code; the one winning contract, `0xf5b304…13d02e`, is unverified. See FAILED reads.

### Base: seven public-source contracts

| Rank by measured wins | Contract | Measured result | Why chosen | License |
| ---: | --- | --- | --- | --- |
| liquidation 4 | `SafeProxy` `0x9113b7…626d0e` | 11 liquidations in 30 days | Top verified liquidation winner on Base; operator wallet proxy | LGPL-3.0-only |
| liquidation 5 | `CoinbaseSmartWallet` `0x05ddd9…7deabbb0` | 9 liquidations | Verified smart-wallet winner | MIT (plus GPL-3.0 library) |
| liquidation 14 | `GnosisSafeProxy` `0xcff13b…4b33df` | 5 liquidations | Verified safe proxy winner | LGPL-3.0-only |
| swap sender 2 | `SwapRouter02` `0x262666…741e481` | 2,658 direct swaps in one day | Top verified public router sender | GPL-2.0-or-later (plus MIT) |
| swap sender 3 | `UniversalRouter` `0x6ff569…99b43` | 1,606 direct swaps | Top verified public router sender | Mixed AGPL/BUSL/GPL/MIT |
| swap sender 8 | `BaseSettler` `0x7130a5…57abd47d` | 525 direct swaps | Top verified public settler sender | MIT |
| swap sender 10 | `TransparentUpgradeableProxy` `0xd8ba9d…94a4e2` | 435 swaps; implementation `0xdc7974…ef394` is unverified | Top verified proxy sender; logic itself is FAILED | MIT |

The top three Base liquidation winners (`0x4ada5d…`, `0x8915ea…`, `0x120cc2…`) and the top Base direct swapper `0x0d596a…` (2,882 swaps in one day) had **no verified source**. The 30-day arbitration scan was attempted first and hit the five-minute command limit; the one-day snapshot kept the same ranking method and is labelled as one day, not 30 days. See FAILED reads.

### Arbitrum One: eight public-source contracts

| Rank by measured wins | Contract | Measured result | Why chosen | License |
| ---: | --- | --- | --- | --- |
| liquidation 5 | `GnosisSafeProxy` `0x671e4f…f64cfa` | 17 liquidations in 30 days | Top verified liquidation winner on Arbitrum | LGPL-3.0-only |
| liquidation 10 | `AccountImplementation` `0x6e3082…944381` | 7 liquidations | Verified account implementation used by a winner | AGPL-3.0-or-later/MIT |
| liquidation 15 | `SafeProxy` `0x6c1f10…e7affd` | 5 liquidations | Verified safe proxy winner | LGPL-3.0-only |
| swap sender 5 | `SwapRouter02` `0x68b346…65fc45` | 524 direct swaps in one day | Top verified router sender | GPL-2.0-or-later/MIT |
| swap sender 8 | `UniversalRouter` `0x2d0141…c4fe65` | 383 direct swaps | Top verified router sender | Mixed AGPL/BUSL/GPL/MIT |
| swap sender 12 | `ArbitrumSettler` `0x2a5db3…d685e6` | 229 direct swaps | Top verified settler sender | MIT |
| swap sender 23 | `AggregationRouterV6` `0x111111…42a65` | 35 direct swaps | Top verified aggregator sender | MIT |

We also read `AugustusV6` `0x6a000f…001068` (18 direct swaps, mixed ISC/MIT) and the smaller verified `SafeProxy` `0xb59459…b8c2c9` (4 liquidations). They are not in the copied set. The top Arbitrum liquidation winner `0x965fdc…` (382 events) and top swappers `0x93c30e…` (6,417 swaps) and `0x96daa0…` (3,312 swaps) had **no verified source**. See FAILED reads.

### Public docs check

| Contract family | Public documentation read? | Result |
| --- | --- | --- |
| `FlashLiquidatorV8`, `Executor` | No public docs URL is linked from the verified metadata and no project site was found | **FAILED**: docs not found; source and comments read in full |
| Safe proxies / Safe account | Safe documentation existed but the page text was not read in this run | **FAILED**: docs read not done; proxy source read in full |
| Coinbase Smart Wallet | No docs page read in this run | **FAILED**: docs read not done; source read in full |
| Uniswap SwapRouter02 / UniversalRouter | No docs page read in this run | **FAILED**: docs read not done; source read in full |
| BaseSettler / ArbitrumSettler | No docs page read in this run | **FAILED**: docs read not done; source read in full |
| 1inch AggregationRouterV6 | No docs page read in this run | **FAILED**: docs read not done; source read in full |

Every license above is the SPDX identifier printed in the verified source header. We do not claim a docs fact from memory. The fine print below comes only from the verified source, its comments and the measured chain data.

## Fine print by contract

**How to read the columns.** "Anyone" means no caller check. "Owner" is the address that controls the contract. "Reverts" means the transaction is undone and the only cost is gas. "Floor" is the minimum profit the contract lets through.

### Ethereum mainnet

| Contract | Who can call / entry point | Targets, lenders, pools | Slippage, floor, gas and tip | Payout and tokens | Fallback, pause, owner, upgrade | Plain-word traps |
| --- | --- | --- | --- | --- | --- | --- |
| `FlashLiquidatorV8` | `flashLoanLiquidateWithRetry` by `executor` or `owner`; paused check; reentrancy lock. Callback only by Aave pool with `initiator == this` and an active flash lock. | Caller supplies borrower, debt asset and collateral asset. Only Aave V3 `flashLoanSimple`, one pool fixed at deploy. No on-chain scanning; the off-chain bot chooses the target. No other lender. | Route payload has no `minOut` field; the bot supplies it. Profit floor is `max(minProfitWei, minProfitForOpp)` in debt-asset units, checked before and after the bribe. No gas-price cap and no deadline in the contract. Builder bribe is any ETH amount the bot asks for; it is funded by swapping part of profit to WETH, or taken directly if debt is WETH; `wethGot >= bribe` and net profit still above floor or it reverts. | Profit goes to `treasury` (set by owner; starts as the deployer). Owner can withdraw any token and all ETH to treasury. Approval is zero-first, amount, then reset to zero. `receive` accepts ETH for WETH unwrap. | Route cascade over up to 6 whitelisted routers: first route that raises debt-token balance wins; all fail reverts. Liquidation retries 3 times at 90% debt. Pause by admin or owner, unpause by owner only. Owner is mutable storage; admin and executor are mutable; no proxy upgrade. | **Owner can change treasury to any address and withdraw all funds.** **Default treasury is the deployer.** Route payload is trusted except for router whitelist and output token, so a bad payload can lose value. Bribe has no contract cap beyond the floor. No per-call deadline. |
| `Executor` | `exec_606BaXt(bytes[])` by immutable `OWNER` only. `call_g0oyU7o`, `callWithPlaceholders`, `transfer` only by the contract itself. Fallback only by the expected callback address in transient context. | Owner supplies every call target. No lender or pool is named. No on-chain target search. | No slippage or profit floor. No gas rule. `transfer(address(0), amount)` sends native ETH to the current block coinbase, capped at the contract balance. | Arbitrary calls and ETH transfers chosen by the owner. No token code of its own. | Reverts on failed inner call; placeholder staticcalls must succeed. No pause, no upgrade, immutable owner. | **The owner can make it call any address and move all ETH.** Full trust in one key. No outside user can call it, so it is not a public drain. |
| `ERC1967Proxy` | Every call falls through by `delegatecall` to the implementation. Admin functions live in the transparent proxy; the admin cannot fall through. | Implementation is `0xc86186…f7e7e7`, **unverified**. Target logic is FAILED. | Proxy has none. Limits are whatever the unverified implementation sets. | Proxy holds all funds and storage. | Admin can upgrade the implementation. No pause in the proxy. | **Upgradeable proxy with an unverified implementation can be changed by its admin.** Do not copy. |
| `EthereumVaultConnector` | Account owners and enabled controllers call `batch`, `call`, `execute` and related entry points; each account is checked by its own authority rules. | Ethereum Vault Connector infrastructure for Euler-style vaults. It is not a liquidation bot. It calls vault accounts, not Aave. | No swap slippage or profit floor in the connector. No builder tip. | Moves account balances by authenticated calls; no fee to a third party in the read path. | Account-level permissions and checks; not a single owner pause for the whole system. No proxy upgrade in this source. | Reuse is not worth it: mixed GPL/MIT source and a large permission system. It happened to be the caller contract in one winning transaction; it is not the strategy. |
| `Multicall3` | `aggregate`, `aggregate3`, `blockAndAggregate` and similar; anyone. | Caller supplies the call list. No lender or pool. | No slippage, floor, gas or tip rule. | Calls arbitrary targets; returns data; no custody. | Any inner call that fails reverts that call, or the whole batch depending on function. No owner, no pause, no upgrade. | Generic batch helper. Not a liquidation or arbitrage strategy. No hidden fee, but no protection either: the caller must set every limit. |

### Base

| Contract | Who can call / entry point | Targets, lenders, pools | Slippage, floor, gas and tip | Payout and tokens | Fallback, pause, owner, upgrade | Plain-word traps |
| --- | --- | --- | --- | --- | --- | --- |
| `SafeProxy` | Every call delegates to the singleton. `masterCopy()` returns the singleton. | The singleton `0x29fcb4…00c762` holds the owner/threshold logic. The proxy itself has no target search. | None in the proxy. | Holds funds for the Safe; no payout rule in the proxy. | Singleton address is fixed in the proxy; no pause in the proxy; `fallback` reverts if delegatecall fails. | The proxy trusts the singleton completely. Logic is not in this file. LGPL-3.0. |
| `CoinbaseSmartWallet` | `validateUserOp` only EntryPoint; `execute` and `executeBatch` only EntryPoint or an owner; `executeWithoutChainIdValidation` only EntryPoint and only owner-management/upgrade selectors; `initialize` only once. | Owner chooses all call targets. No lender or pool. | No slippage, floor, gas or tip. ERC-4337 EntryPoint pays gas through the account. | Owner can move tokens and call any target. | UUPS upgrade by owner; replayable batch checks the new implementation has code. No pause. Owner list can add/remove owners. | **Owner can upgrade and call any target.** Cross-chain replay is allowed only for owner/upgrade calls, not arbitrary calls. MIT. |
| `GnosisSafeProxy` | Every call delegates to the singleton; Safe's own guards enforce threshold/signatures. | The singleton follows the Safe version; proxy has no target search. | None in the proxy. | Holds Safe funds. | Singleton fixed at deploy; fallback reverts on failure; no pause in the proxy. | Same as the other Safe proxy. LGPL-3.0. |
| `SwapRouter02` | `exactInput`, `exactInputSingle`, `exactOutput`, V2 swaps, `multicall`, permit helpers; anyone. | Uniswap V2/V3 pools only. No lending. | `amountOutMinimum` per exact-input call must be met or it reverts. **`exactInput` and `exactInputSingle` have no deadline field; the deadline is only enforced through `multicall`.** No profit floor. No tip. | Output goes to the caller's chosen recipient. Permit helpers approve the router; no custody after the call. | Stateless; no owner, no pause, no upgrade. | **A swap sent without `multicall(deadline, ...)` has no deadline.** A zero `amountOutMinimum` accepts any output. GPL-2.0-or-later. Do not copy code into a closed tree. |
| `UniversalRouter` | `execute(commands, inputs)` payable; anyone. `Dispatcher` decodes each command and calls the matching module; self-reentry only through an internal dispatcher call. | Uniswap V2/V3/V4 pools, Permit2, payments, position manager. No lending. | Each swap input carries its own `amountOutMinimum`; caller sets deadline/validation command where the command requires it. No profit floor. No tip. | Output recipient is in the input. Permit2 pulls from the caller; no custody after the call. | No owner, no pause, no upgrade. Invalid command or failed inner call reverts. | **Large arbitrary command surface.** A wrong command, recipient or missing min-out loses funds. Mixed AGPL/BUSL/GPL/MIT licenses make reuse unsafe. |
| `BaseSettler` | `execute(AllowedSlippage, actions, affiliate)` and `executeWithPermit`; taker-submitted path. Permit2 or AllowanceHolder pulls the sell token. Actions select the venue. | Many venues: Uniswap V3/V4, Uniswap V2, Velodrome, Balancer V3, RFQ, Bebop, Dodo, Maverick, Curve on other chains. No lending. | Caller supplies `AllowedSlippage` (`recipient`, `buyToken`, `minAmountOut`) and each action's `amountOutMin`. `NATIVE_CHECK` checks deadline and `msg.value`; `CHECK_SLIPPAGE` transfers only up to the limit. Fee `ppm` is encoded in the action. No profit floor. No tip. | Output goes to the recipient in `AllowedSlippage`; `_checkRecipient` restricts recipient in the base contract. No leftover custody. | No owner or pause on this taker-submitted contract; restricted targets (Permit2, AllowanceHolder, Bebop) are blocked as arbitrary actions. Reverts on invalid action. | Very large surface and custom calldata; supports many forks. MIT, but we did not copy the body. |
| `TransparentUpgradeableProxy` | Fallback delegates to implementation; admin functions in the proxy. | Implementation `0xdc7974…ef394` is **unverified**. | None in the proxy; limits are in the unverified implementation. | Holds funds. | Admin can upgrade. No pause in the proxy. | **Unverified implementation behind an upgradeable proxy.** Do not copy. |

### Arbitrum One

| Contract | Who can call / entry point | Targets, lenders, pools | Slippage, floor, gas and tip | Payout and tokens | Fallback, pause, owner, upgrade | Plain-word traps |
| --- | --- | --- | --- | --- | --- | --- |
| `GnosisSafeProxy` | Every call delegates to the singleton. | Safe singleton logic; no target search in the proxy. | None in the proxy. | Holds Safe funds. | Singleton fixed; no pause in the proxy. | Same proxy trust model. LGPL-3.0. |
| `AccountImplementation` | `send` and `execute` only when `AccountGuard.canCallAndWhitelisted` allows the caller **and** the target is whitelisted; `receive` accepts ETH and emits `FundsRecived`. | Target must be on the guard's execute/send whitelist. No lender. | No slippage, profit floor, gas or tip. | Owner/operator sends calls with `msg.value`; `execute` is a delegatecall with 5,000 gas held back. | `owner()` is read from `AccountGuard.owners`. Guard owner controls whitelist; factory sets owner once; owner can transfer account ownership. Receive accepts ETH from anyone. | **Delegatecall to whitelisted targets with 5,000 gas withheld.** A bad whitelist is dangerous. AGPL-3.0-or-later; no copy. |
| `SafeProxy` | Every call delegates to the singleton. | Safe logic; no proxy target search. | None in the proxy. | Holds Safe funds. | Singleton fixed; no pause in the proxy. | Same proxy trust model. LGPL-3.0. |
| `SwapRouter02` | Same as Base SwapRouter02: exact input/output, V2 swaps, multicall, permit helpers; anyone. | Uniswap V2/V3 pools. | `amountOutMinimum` enforced; no deadline except through `multicall`. No profit floor or tip. | Caller-chosen recipient; no custody after call. | Stateless; no owner, pause or upgrade. | **No deadline outside `multicall`; zero min-out is allowed.** GPL-2.0-or-later. |
| `UniversalRouter` | `execute(commands, inputs)`; anyone. | Uniswap V2/V3/V4 pools, Permit2, payments. | Per-swap `amountOutMinimum`; no profit floor or tip. | Caller-chosen recipient; no custody. | No owner, pause or upgrade; reverts on bad command. | Large command surface; mixed licenses. |
| `ArbitrumSettler` | Same Settler `execute`/`executeWithPermit` path; taker-submitted. | Many venues (Uniswap V3/V4, V2, Velodrome, Balancer V3, RFQ, Bebop, Dodo, Maverick, Curve). No lending. | `AllowedSlippage` plus action `minAmountOut`; `NATIVE_CHECK` deadline; `ppm` fee in action. No profit floor or tip. | Recipient in slippage struct; restricted targets blocked. | No owner or pause; invalid action reverts. | Large custom surface; MIT. |
| `AggregationRouterV6` | `swap`, `unoswap`, `uniswapV3Swap`, `clipperSwap`, `fillOrder` and related; anyone while unpaused. | Many DEXs and limit orders; no lending. | `minReturnAmount` is required in `swap` (zero reverts `ZeroMinReturn`); `goodUntil` on Clipper orders; each function has its own min-return check. No builder tip. | Output to destinationAddress or msg.sender. | Owner can pause/unpause and `rescueFunds`; Ownable; no proxy upgrade. WETH-only ETH receive on the order mixin; direct EOA ETH deposits rejected in `EthReceiver`. | **Owner can pause and rescue funds.** Zero min-return is refused in `swap`, but callers must still set every limit. MIT. |

## Gap list against our code

Our `contracts/FlashLiquidator.sol` already has most of the safety rules the winners show. The table names what they have, what we have, and the decision.

| Rule or trick | Winner evidence | Our code before this change | Gap and action |
| --- | --- | --- | --- |
| Zero-first token approval | `FlashLiquidatorV8` `_safeApprove`: approve 0, then amount; USDT-strict | `_approve` did one direct approve | **Copied.** Changed to a compact zero-first loop; creation stays at 48,674 B and initcode at 48,898 B, under EIP-3860. Added `tests/research-fine-print.test.ts`. |
| Builder tip cannot eat the floor | `FlashLiquidatorV8`: re-computes net profit after bribe and reverts below floor | Bribe taken after pre-bribe floor check; no re-check | **Copied.** Added post-bribe `if (profit < floor) revert NotProfitable(...)`. Added test. Combined source size stayed under EIP-3860. |
| On-chain retry at 90% | `FlashLiquidatorV8`: 3 tries at 90% | 4 tries at 90% | Already better; no change. |
| Route cascade over several routers | `FlashLiquidatorV8`: up to 6 whitelisted routers, first successful output wins | One immutable router plus owner allowlist and multi-leg routes | Not copied: a router set is a large refactor and the current creation code has little room under EIP-3860. Needs Chenzo decision and a funded audit. |
| Per-opportunity profit floor | `FlashLiquidatorV8`: `minProfitForOpp` stacked on global floor | `minProfit` in liquidation route plus global `minProfitBps` | Already present; no change. |
| Retry stops with a named revert | `FlashLiquidatorV8`: `TryLiquidateFailedAfterRetries` | `_attemptLiquidation` bounded loop | Already present; no change. |
| Routing only to whitelisted routers | `FlashLiquidatorV8` checks every route router | Owner allowlist for path/pool/target; router is immutable | Already stronger (fixed router); no change. |
| Multiple flash lenders | Top unverified winners embed Balancer, Aave, Uni V4, DssFlash | Universal contract already has 18 provider ids | Already ahead of the verified winner; no change. |
| Batch many liquidations | Top unverified winners; our source | `liquidateBatch` max 16 atomic | Already present; no change. |
| Strict minimum output on swaps | `SwapRouter02`, `UniversalRouter`, `Settler`, `AggregationRouterV6` | Every V3/V4 leg has `minOut`; packed path has `amountOutMinimum` | Already present; no change. |
| Deadline on swaps | `SwapRouter02` only through multicall; `Settler` `NATIVE_CHECK`; both require explicit deadline | Deadline is a route field and is checked before liquidation and before V3 swap | Already present and stricter; no change. |
| Deadline gap in `SwapRouter02` | `exactInput`/`exactInputSingle` have no deadline | N/A, we call through `multicall(deadline, ...)` | Avoided by copying the multicall deadline rule, already in our contract. |
| Arbitrary call executor | `Executor` lets owner call any target | Our contract only calls allowlisted pools/routers/providers; no arbitrary call | **Do not copy.** Owner can drain an arbitrary executor; we keep the allowlist. |
| Upgradeable proxy | `ERC1967Proxy`, `TransparentUpgradeableProxy` | No proxy; immutable owner, no upgrade | **Do not copy.** Adds admin key risk. |
| Safe/multisig owner | `SafeProxy` winners | Cold owner address, no proxy | Owner should be a Safe (operational choice, needs Chenzo). Not a contract change. |
| `receive()` accepts ETH from anyone | `FlashLiquidatorV8` accepts ETH for WETH unwrap | `receive()` accepts ETH; `rescueETH` owner-only | Kept; a stray deposit is owner-rescuable, not a drain. |
| Owner can withdraw all tokens | `FlashLiquidatorV8` `withdraw`/`withdrawAll`/`withdrawAllEth` to treasury | `rescueToken`/`rescueETH` owner-only to chosen address | Kept, and our tests pin owner-only rescue while paused. |
| Default treasury is deployer | `FlashLiquidatorV8` constructor | Our treasury defaults to zero, which means immutable owner | We are safer; no change. |
| Token fee-on-transfer handling | `UniversalRouter`/`Settler` support fee-on-transfer pools with flags | Our contract measures balance deltas, which handles incoming fee-on-transfer but `minOut` assumptions still need care | No copy; a live path must be measured before enabling. |
| Partner/aggregator fees | `AugustusV6` takes up to 200 bps partner fee and keeps a surplus share; `AggregationRouterV6` owner can rescue | Our contract has no partner fee; only owner-set builder tip 0–2000 bps, off by default | We do not copy hidden fees. Keep our explicit, capped, off-by-default tip. |

## What was copied

Two rules, written fresh, with a guard test each:

1. **Zero-first approval** in `contracts/FlashLiquidator.sol` `_approve`: a compact two-pass loop calls `approve(spender, 0)` first, then `approve(spender, amount)`; it stops after the 0 pass when the amount is 0. The raw 68-byte call keeps the rule inside the EIP-3860 initcode limit (creation 48,674 B, runtime 22,591 B, initcode 48,898 B, 254 B below 49,152 B). Source rule: verified `FlashLiquidatorV8` `_safeApprove` (MIT). Red proof: removing the zero-first pass made `tests/research-fine-print.test.ts` fail (exit 1). Green proof: with the rule in place the same test passes (exit 0).
2. **Post-bribe floor check** in `_settleLiquidationPlan`: keep the floor, subtract the builder tip from profit, then refuse if profit is below the floor. Source rule: verified `FlashLiquidatorV8` V8 net-profit check (MIT). Red proof: removing the post-bribe `if (profit < floor)` line made the same test fail (exit 1). Green proof: with the line in place it passes (exit 0).

We did not copy any source text. We read the source and wrote our own small rules. We did not change any live contract, deploy, sign, send or move money. `minProfitBps` is untouched.

## What was rejected and why

| Rejected item | Source | Reason |
| --- | --- | --- |
| Arbitrary-call owner executor | `Executor` | Owner can move all funds and call anything; our allowlist is safer. |
| Upgradeable proxies | `ERC1967Proxy`, `TransparentUpgradeableProxy` | Admin can swap the implementation; both implementations here are unverified. |
| Router-cascade refactor | `FlashLiquidatorV8` | Creation code is near the EIP-3860 limit; a router set needs a funded refactor and Chenzo decision, not a blind copy. |
| 200 bps partner fee and surplus share | `AugustusV6` | Hidden fee surface; our policy forbids unexplained fees and keeps builder tip off by default. |
| AGPL/BUSL/GPL router code | `UniversalRouter`, `SwapRouter02`, `AccountImplementation` | Copyleft or source-available licenses are not safe to paste into this MIT tree. We already have our own path and allowance logic. |
| Safe and smart-wallet code | `SafeProxy`, `CoinbaseSmartWallet` | Those are operator wallets, not strategies. The useful lesson is "use a multisig owner", which is an operational decision. |
| Account whitelist delegatecall | `AccountImplementation` | Delegatecall trusts the whitelist; AGPL license; not needed. |
| Aggregator/settler bodies | `BaseSettler`, `ArbitrumSettler`, `AggregationRouterV6` | Too large and broad for our single-path contract; our allowlist already gives the needed min-out and deadline rules. |
| Unverified top winners | `0xd1c6ac…`, `0x2f58c3…`, `0x4ada5d…`, `0x965fdc…`, `0x0d596a…`, `0x93c30e…` and others | No public source. We recorded them as FAILED and left them out of the copy step. |

## FAILED reads

| Item | Reason | What was used instead |
| --- | --- | --- |
| Top Ethereum liquidation winners by wins (`0xd1c6ac…`, `0x2f58c3…`, `0x2ae6a0…`, `0x00acd5…`, `0x5ec72d…`, `0xdaac88…`, `0x9de5fd…`, `0x39a4fd…`) | Etherscan returned no contract name and no source; not verified | Highest verified winners in the same busy window |
| Last-20 Ethereum winning contract `0xf5b304…13d02e` | No verified source | Marked as contract, not read |
| Top Base liquidation winners `0x4ada5d…`, `0x8915ea…`, `0x120cc2…` | No verified source | Highest verified winners |
| Top Base direct swapper `0x0d596a…` (2,882 swaps) and `0x09983f…` (1,391 swaps) | No verified source | Verified router/settler senders |
| Top Arbitrum liquidation winner `0x965fdc…` (382) | No verified source | Highest verified winners |
| Top Arbitrum direct swappers `0x93c30e…` (6,417) and `0x96daa0…` (3,312) | No verified source | Verified router/settler senders |
| Base and Arbitrum 30-day arbitrage sender counts | The 30-day raw log read hit the five-minute command limit; the one-day count completed | One-day count, clearly labelled one day; ranking method unchanged |
| Implementation source for `ERC1967Proxy` `0xc86186…f7e7e7` and `TransparentUpgradeableProxy` `0xdc7974…ef394` | Explorer returned no verified source for the implementation | Marked FAILED; proxy only read |
| Sourcify lookup for the chosen winners | Sourcify returned no match | Etherscan V2 verified source used |
| Public documentation for the chosen contracts | Not linked from metadata; pages not read in this run | Source and comments only; no docs claim made |
| Profit ranking for the direct swappers | A `Swap` event has no profit field; profit needs per-transaction balance tracing, not done here | Ranked by swap count; profit is **FAILED** and not claimed |

## Checks and remaining items

The adopted-rule guard test is `tests/research-fine-print.test.ts`. The red/green proofs and the full `npm run verify` exit code are recorded in the final answer and in `data/stats.json`.

What remains is only what needs one of these:

- **Key / signature / money:** no live send, no deploy, no builder payment, no owner transaction. The contract is source only; the deployed addresses did not change.
- **Money:** funding a new deploy or a builder bribe. This work spends nothing.
- **Decision:** whether to refactor the router into a cascade, use a Safe as owner, or enable any private submission or builder tip. All stay off by default.
- **Live fact outside reach:** public source for the top unverified winners, exact Arbitrum verification of the old RouteExecutor, a real 30-day arbitrage scan on Base/Arbitrum within one run, and a real fork run with Foundry (`forge` is not installed here).

No item above can be closed by more code in this sandbox.
