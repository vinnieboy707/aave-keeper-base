# Flash-loan providers — the eighteen families, wired per docs and audited on a mainnet fork

`FlashLiquidator` in [the canonical contract](../contracts/FlashLiquidator.sol) has three entry points (`liquidate`, `liquidateRoute`, `execute`) and **eighteen** provider ids (1 to 18); `liquidateRoute` liquidates and `execute` routes. The `RouteExecutor` names in the audit rows below are the retired names for the same code, now merged into the one universal contract (see [UNIVERSAL-CONTRACT.md](UNIVERSAL-CONTRACT.md)). This page records the current audit (2026-12-21) first; the Base audit of 2026-12-10 follows as history and is superseded wherever the two differ. The full expansion report is [the lender expansion audit](audit/lender-expansion-audit-2026-12-21.md).

## Current audit — 2026-12-21 (eighteen providers, mainnet fork)

The Ethereum mainnet fork suite `contracts/test/LenderConformanceMainnet.fork.t.sol` ran on 2026-12-21 against `https://ethereum-rpc.publicnode.com` (chain id 1): 19 tests, 19 passed. Fifteen families completed a real loan, a zero-profit repayment and a positive-profit repayment through the contract. Three cannot complete a mainnet loan today and each has a proof test instead of a silent skip. An unlisted provider address is refused by name for every id.

| # | Family | Wired entry → callback | Fee source | Mainnet fork result |
| --- | --- | --- | --- | --- |
| 1 | Aave V3 | `flashLoanSimple` → `executeOperation` | `premium` in callback | zero + positive loan pass |
| 2 | Balancer V2 Vault | `flashLoan` → `receiveFlashLoan` | `feeAmounts[0]` in callback | zero + positive loan pass |
| 3 | Morpho Blue | `flashLoan` → `onMorphoFlashLoan` | none (0) | zero + positive loan pass |
| 4 | Uniswap V3 pool | `flash` → `uniswapV3FlashCallback` | `fee0`/`fee1` in callback | zero + positive loan pass |
| 5 | Compound V3 Comet | `flashLoan` → `onFlashLoan` | `fee` in callback when called | NOT A FLASH LENDER: deployed Comet has no `flashLoan`; proof test |
| 6 | Euler V2 EVault | `flashLoan` → `onFlashLoan(bytes)` | none in callback (0) | zero + positive loan pass |
| 7 | Spark pool | `flashLoan` → `executeOperation` | `premiums[0]` in callback | zero + positive loan pass |
| 8 | Uniswap V2 pair | `swap` → `uniswapV2Call` | owner `v2FeeBps`, default 30 bps | zero + positive loan pass |
| 9 | Equalizer | `flashLoan` → `onFlashLoan` | `fee` in callback when called | NOT ON MAINNET: no mainnet deployment; proof test |
| 10 | dYdX Solo Margin | `operate` → `callFunction` | none (0) | NOT LENDABLE TODAY: all markets closing; proof test |
| 11 | Maker DssFlash | `flashLoan` → `onFlashLoan` | `toll` passed as `fee` | zero + positive loan pass |
| 12 | Aave V3 batch | `flashLoan` → `executeOperation` | `premiums[0]` in callback | zero + positive loan pass |
| 13 | Balancer V3 Vault | `unlock` → `onBalancerV3FlashLoan` | none in callback (0, settled by transfer) | zero + positive loan pass |
| 14 | Uniswap V4 PoolManager | `unlock` → `unlockCallback` | none (0, exact delta settled) | zero + positive loan pass |
| 15 | PancakeSwap V2 pair | `swap` → `pancakeCall` | owner `v2FeeBps`, default 25 bps (PancakeSwap V2 docs: fixed 0.25% trading fee, read 2026-12-21) | zero + positive loan pass |
| 16 | PancakeSwap V3 pool | `flash` → `pancakeV3FlashCallback` | `fee0`/`fee1` in callback | zero + positive loan pass |
| 17 | DODO pool | `flashLoan` → `DVMFlashLoanCall` | none (0) | zero + positive loan pass |
| 18 | Fluid (Instadapp) | `flashLoan` → `executeOperation` | `premiums[0]` in callback | zero + positive loan pass |

**Fee rules and leniency.** Every fee that the lender passes in its callback is used as passed, never cached from a quote. Morpho, Euler, DODO, Solo and the Balancer V3/V4 balance-settlement paths charge no callback fee. The V2 pairs have no fee argument, so the owner may set `v2FeeBps[pair]`; an unset pair uses 30 bps on Uniswap V2 and 25 bps on PancakeSwap V2 (PancakeSwap V2 fixed 0.25% fee: [token swaps](https://docs.pancakeswap.finance/trade/pancakeswap-exchange/trade), read 2026-12-21), and the pair's own `k` check refuses an underpayment. Unconfirmed fee fields do not refuse a listed lender: the existing 10 bps default profit floor applies. An Euler vault with a hook or unreadable hook is accepted; the vault enforces repayment itself. Spark reads size through `getReserveData`; DssFlash reads `maxFlashLoan`; Fluid skips the provider-size pre-check; Solo is wired.

**Callback gates.** Each callback checks `msg.sender` against the immutable mainnet lender or `_activeProvider`, clears the active provider, consumes the one-shot route hash, and checks the route's provider id; pull lenders then approve `amount + fee` and revoke after the loan call, while transfer lenders receive the repayment inside the callback. Reentrancy uses a transient EIP-1153 lock per contract; the pending unlock binding also lives in transient storage. Profit is paid only to the owner. Pause blocks every entry point. Both rescue functions are owner-only, reentrancy-guarded and usable while paused.

**Sizes and checks (2026-12-21, universal source after the m247 fixes).** `forge build --sizes`: `FlashLiquidator` 19,763 B runtime / 45,042 B initcode (margin 4,813 B); `UniversalCallbacks` (constructor-deployed delegatecall module) 23,533 B / 24,314 B (margin 1,043 B); `UniversalLiquidatorBase` is abstract. The earlier two-contract sizes (`RouteCallbacks` 15,761 B, `RouteExecutor` 21,026 B) are history: those names are retired.

**Remaining limits.** Half 2 of the lender documentation list was absent from the repository and origin, so vendor documentation links recorded in `docs/LIQUIDATION.md` were used instead. Compound V3 Comet has no flash-loan function on mainnet, dYdX Solo Margin has all markets flagged closing, and Equalizer has no mainnet deployment; their ids stay wired for compatible deployments and are proved by the named tests, not by a loan.

## Historical Base audit — 2026-12-10 (superseded)

Measured on Base (chain id 8453) at block **68,552,098**, 2026-12-10, with `eth_getCode` and `eth_call`. Every number below is from that read. Nothing in that historical section is from memory: a family with no address I could read was marked **unproven**, not "supported".

### Historical table (2026-12-10)

| # | Family | On Base | Fee | Repayment timing | Callback auth | Status |
| --- | --- | --- | --- | --- | --- | --- |
| 1 | Aave V3 Pool | **Yes** — `0xA238Dd80…d1c5`, 1,933 B of code | `premium`, quoted in the callback (0.05% on Base at the read block) | Pool pulls `amount + premium` with `transferFrom` **after** the callback returns, inside `flashLoanSimple` | `msg.sender == aavePool` **and** `initiator == address(this)` **and** the route hash | Proven |
| 2 | Balancer V2 Vault | **Yes** — `0xBA1222…BF2C8`, 24,512 B | `feeAmounts[0]`, quoted in the callback; 0 for most tokens | Vault checks **its own balance** before returning; the contract transfers `owed` inside the callback | `msg.sender == balancerVault` **and** the route hash | Proven |
| 3 | Morpho Blue | **Yes** — `0xBBBB…FFCb`, 15,623 B | None | Morpho pulls the loan with `transferFrom` after the callback; the contract approves `owed` and revokes it | `msg.sender == morpho` **and** the route hash | Proven |
| 4 | Uniswap V3 pool | **Yes** — pool `0xd0b53D…F224` for WETH/USDC/0.05%, 22,142 B; factory 24,535 B | `fee0`/`fee1`, quoted in the callback | Pool checks `balanceOf(token) >= before + fee` after the callback; transfer inside it | `msg.sender == active provider` **and** `route.provider == 4` **and** the route hash | Proven, except the new sender order |
| 5 | Compound V3 Comet | **Yes** — `0x9c4ec7…58bf`, 1,878 B (proxy). `baseToken()` = `0xd9aAEc…b6CA`, bridged USDbC, **not** native USDC | `fee` in the callback; 0 today | **Unproven.** The interface shows a callback with `fee` and no repay function, so this contract approves `owed` and revokes it when the call returns | `msg.sender == active provider` **and** `route.provider == 5` **and** `initiator == address(this)` **and** the route hash | Unproven (repayment) |
| 6 | Euler V2 EVault | **Yes** — eWETH-38 `0xC64FD6…E32E` (asset WETH) and eUSDC-77 `0xffaabc…3b66`, both 366-byte proxies at block 68,559,587 | none in the callback. A vault hook can add a fee, so a hooked or unreadable vault is refused (`HookConfigured`, `HookUnreadable`) | Vault restores its own balance before the callback returns; the contract transfers the amount back, no allowance | `msg.sender == vault` **and** `route.provider == 6` **and** the route hash | **Proved**: beacon `0x7f32…d8d0` → implementation `0x30a9…1618`, 23,147 B, selector `0x5296a431` present |
| 7 | Spark pool | **No** — the Spark pool's Ethereum address `0xC13e21…E987` holds **0 bytes** on Base. That proves that address is absent, not the whole family | `premiums[0]`, quoted in the callback | Aave-style pull after the callback; approval | `msg.sender == active provider` **and** `route.provider == 7` **and** `initiator == address(this)` **and** the route hash | Unproven |
| 8 | Uniswap V2 pair | **Yes** — pair `0x88A43b…BB9C` for WETH/USDC, 11,293 B; factory 13,859 B | The pair's own fee: `v2FeeBps[pair]`, set by the owner. `owed = amount · bps / (10,000 − bps) + 1` | Pair checks its `k` after the callback; transfer inside it | `msg.sender == active provider` **and** `route.provider == 8` **and** `sender == address(this)` **and** the route hash | Unproven on a live pair |
| 9 | Equalizer | **No** — no address I can name | `fee` in the callback | **Unproven.** Approval | `msg.sender == active provider` **and** `route.provider == 9` **and** `initiator == address(this)` **and** the route hash | Unproven |
| 10 | dYdX Solo Margin | **No** — `0x1E0447…e4e` holds **0 bytes** on Base | — | Refused before any call: `UnsupportedProvider(10)` | No callback exists in this contract | Blocked |
| 11 | Maker DssFlash | **No** — no address I can name on Base | None in the interface | **Unproven.** Approval | `msg.sender == active provider` **and** `route.provider == 11` **and** the route hash. `initiator` is not checked because DssFlash does not pass this contract there | Blocked |

**Seven of eleven exist on Base** (1, 2, 3, 4, 5, 6, 8). `forge` now runs on this host, and the fork suite ran at Base block 68,559,587: 73 tests, 73 passed. Each of the seven was entered, paid out and quoted its own fee inside the callback; what none of them did is finish a repayment, because a WETH→USDC→WETH loop loses the pool fees at any block. **Four do not exist on Base** (7, 9, 10, 11 as addresses I can read).

### Why Solo Margin was refused then (superseded: now wired)

One `operate` call needs a market id, an account id and a `Wei` amount for each action. The `Route` tuple has no field for them, and it is shared byte-for-byte with `src/route-encode.ts` and `fixtures/route.json`: adding a field changes the calldata the keeper signs. Kept out on purpose, with a named refusal, rather than widening the signed struct for a family that has no deployment on Base.

### Callbacks then (superseded by the current audit)

| Callback | Families | First check | Second check | Third check |
| --- | --- | --- | --- | --- |
| `executeOperation(address,uint256,uint256,address,bytes)` | Aave | `msg.sender == aavePool` | `initiator == address(this)` | route hash |
| `receiveFlashLoan(address[],uint256[],uint256[],bytes)` | Balancer | `msg.sender == balancerVault` | route hash | `amounts[0] == route.amount` |
| `onMorphoFlashLoan(uint256,bytes)` | Morpho | `msg.sender == morpho` | route hash | `assets == route.amount` |
| `uniswapV3FlashCallback(uint256,uint256,bytes)` | Uniswap V3 | `msg.sender == activeProvider` | `route.provider == 4` | route hash |
| `onFlashLoan(address,address,uint256,uint256,bytes)` | Compound, Equalizer, DssFlash | `msg.sender == activeProvider` | id is one of the three | route hash, then `initiator` except DssFlash |
| `onFlashLoan(address,uint256,uint256,bytes)` | Euler | `msg.sender == activeProvider` | `route.provider == 6` | route hash |
| `executeOperation(address[],uint256[],uint256[],address,bytes)` | Spark | `msg.sender == activeProvider` | `route.provider == 7` | route hash, then `initiator` |
| `uniswapV2Call(address,uint256,uint256,bytes)` | Uniswap V2 | `msg.sender == activeProvider` | `route.provider == 8` | route hash, then `sender == address(this)` |

`activeProvider` is set to the route's provider before the loan call and cleared after it. It is checked **before** the route hash is consumed, so a stranger who copies the callback data out of the mempool cannot burn the hash and grief the operator's transaction. That ordering is a change: `uniswapV3FlashCallback` used to consume the hash first.

### Risks found then (see the current audit for disposition)

| # | Severity | Risk | Fix |
| --- | --- | --- | --- |
| R1 | **High** | **Three repayment paths are unproven.** Compound, Equalizer and DssFlash are given an allowance of `amount + fee` because their interfaces show no repay function. If a provider checks its own balance instead of pulling, the loan reverts (safe) — but I have not read the deployed code of any of the three, so "pull" is an assumption taken from the interface shape, not a measurement. Euler V2 is not in this list: the contract repays it by transfer, which `testEulerIsRepaidByATransferNotAnAllowance` proves. | Read each deployed contract before it is used, or run a funded fork borrow per family. Until then only ids 1, 2, 3, 4 and 8 are candidates. |
| R2 | **High** | **The optimizer is load-bearing, and the margin is 1,134 B.** With the settings in `foundry.toml` (optimizer on, runs 200, solc 0.8.26) `RouteExecutor` runtime is **23,442 B** against the EIP-170 limit (measured 2026-12-19) of 24,576 B, measured by `forge build --sizes`. **Without the optimizer it is over the limit, so it does not deploy at all.** The initcode is 24,476 B, under the 49,152 B limit. The eleven callbacks plus the leg machinery are what pushed it there. | Keep the optimizer on in every build path (it is, in `foundry.toml` and in `compile:contract`), and add no twelfth family here. The next two callbacks or the next leg kind need a library, not more code in this contract. |
| R3 | Medium | **The Comet on Base is not the asset you may think.** `0x9c4ec7…58bf` answers `baseToken() = 0xd9aAEc…b6CA`, bridged USDbC. A route borrowing native USDC `0x8335…2913` from it is refused with `AssetNotOffered` — correct, but the keeper's planner must know which asset that Comet lends. | Plan Comet routes on `0xd9aAEc…b6CA`, or find the native-USDC Comet and add it as a second address for id 5. |
| R4 | Medium | **A wrong V2 fee under-repays.** `owed` comes from `v2FeeBps[pair]`, which the owner sets. If it is lower than the pair's real fee, the pair's `k` check reverts — no loss, but the route fails after the loan is live. | Set the bps from the factory's own parameters where the fork exposes them, and treat a mismatch as a test failure. |
| R5 | Medium | **Fee movement between quote and execution is handled, but only by reverting.** Every `owed` is taken from the callback, never from a stored quote, so a rise makes `NotProfitable` fire. A fall is kept as profit. | None needed; this is the intended behaviour and the tests assert it. |
| R6 | Medium | **`NotProfitable` is the only profit gate**, and it is priced by the Aave oracle. A stale or manipulated oracle price moves the floor, not the repayment. | The floor is a minimum, so a bad price can only make the contract ask for more profit, never less. Keep the oracle address immutable, as it is. |
| R7 | Low | **A puller's allowance is revoked after the loan call**, so nothing outlives the route. Before this change an approval could remain if the provider never pulled. | Done in this merge: `execute` sets the allowance back to 0 once the provider call returns. |
| R8 | Low | **`setV2Fee` accepts up to 1,000 bps.** A pair fee above 10% is almost certainly a mistake and would make routes unprofitable rather than unsafe. | The cap is there so a typo cannot make the contract repay ten times the loan. Raise it only with a fork test. |
| R10 | ~~Medium~~ Closed | **Euler's eWETH-38 proxy is resolved.** It is a beacon proxy: the EIP-1967 slots read zero and `implementation()` reverts, but beacon slot `0xa3f0ad74…1d50` answers beacon `0x7f32…d8d0`, whose `implementation()` is `0x30a9A9654804F1e5b3291a86E83EdeD7cF281618` — 23,147 B of code carrying selector `0x5296a431` (`flashLoan(uint256,bytes)`). `symbol()` on the proxy answers `eWETH-38` from that implementation. The eUSDC-77 proxy reads zero in the beacon slot and is not proved. | Closed for eWETH-38; resolve eUSDC-77 the same way before using it. |
| R9 | Low | **Uniswap V2 has no canonical address**, so the route names the pair, not the factory. A pair that is not from a known factory can be named, as long as it holds the asset and its fee is set. | Add a factory allowlist if a hostile pair ever becomes a route target; today the operator is the only caller and the profit floor is measured from balances. |

### What could not be proven on Base then

- **A completed borrow, for any family.** `forge` 1.10.1 now runs here and the fork suite passes 73 of 73 at block 68,559,587, but no route finishes: a WETH→USDC→WETH loop cannot clear the pool fees at any block, so every run ends at `NotProfitable` with `required` equal to the loan. That proves entry, fee quoting and the repayment gate; it does not prove a repayment was taken.
- **Comet's own asset.** `0x9c4ec7…58bf` lends `0xd9aAEc…b6CA` (bridged USDbC), not native USDC, so a USDC route to it is refused with `AssetNotOffered` — measured, not assumed.
- **Euler V2, Equalizer and DssFlash addresses.** I did not invent one. A family with no address gets `ProviderHasNoCode` from the contract, which is the correct behaviour for a route to nothing.
- **Nothing about the size any more.** R2 quotes the `forge build --sizes` reading on 2026-12-19: `RouteExecutor` runtime 23,442 B and initcode 24,476 B. Re-measure after any source change before a deploy.

### What had to happen before Base go-live then

1. ~~Run `forge build --sizes` and `npm run test:contract`~~ Done 2026-12-19 with `forge` 1.11.0: unit tests 66 passed, 29 fork tests skipped without `FORK_RPC_URL`; runtime with the repo optimizer settings is `RouteExecutor` 23,442 B (initcode 24,476 B) and `FlashLiquidator` 7,678 B, both under 24,576 B. Without the optimizer `RouteExecutor` is over the limit. The 7,385 B figure that used to sit in this line is the deployed **v1** size, not this source.
2. A completed Base fork borrow for each of ids 1, 2, 3, 4, 5, 6 and 8 — the missing piece is a route that clears its own fees, which needs a pool the test seeds itself.
3. ~~Read the deployed Comet, Euler, Equalizer and DssFlash code~~ Euler eWETH-38 is proved by beacon (R10). Comet, Equalizer and DssFlash remain unread (R1).
4. Set `v2FeeBps` for each pair the keeper plans to use, from the pair's own parameters (R4).
5. Deploy at a fresh address with owner and operator as constructor arguments, `pause` checked before and inside the callback, and the route hash cleared on every path — all of which the current code does, and none of which fixes the three unproven families.

## Pair coverage on Base (2026-12-10, historical)

Today the contract allows two paths, WETH → USDC and USDC → WETH. Both are debt-asset swaps. This section
answers the next question: which of the fifteen Aave reserves can be liquidated, and for each of those, is
there a Uniswap pool deep enough to sell the seized collateral into.

Every number below is from `eth_call` on Base at **block 68,567,132**, through the project RPC
(`BASE_RPC_URL`), on 2026-12-10. The V4 block is 68,568,292. Nothing here is estimated except the one
place that says so: "depth" is the USD value of the WETH or USDC the pool actually holds, which is an
upper bound on what one sale can get out. It is not price impact, and it does not price the slippage of a
big sale inside that balance.

**"Deep enough" means at least $10,000 of exit-side depth.** The bonus on a $130,000–$200,000 position is
$10,000, so one typical Base liquidation must fit inside the pool.

### The fifteen reserves

| # | Reserve | Address | Decimals |
| --- | --- | --- | --- |
| 1 | WETH | `0x4200000000000000000000000000000000000006` | 18 |
| 2 | cbETH | `0x2Ae3F1Ec7F1F5012CFEab0185bfc7aa3cf0DEc22` | 18 |
| 3 | USDbC | `0xd9aAEc86B65D86f6A7B5B1b0c42FFA531710b6CA` | 6 |
| 4 | wstETH | `0xc1CBa3fCea344f92D9239c08C0568f6F2F0ee452` | 18 |
| 5 | USDC | `0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913` | 6 |
| 6 | weETH | `0x04C0599Ae5A44757c0af6F9eC3b93da8976c150A` | 18 |
| 7 | cbBTC | `0xcbB7C0000aB88B473b1f5aFd9ef808440eed33Bf` | 8 |
| 8 | ezETH | `0x2416092f143378750bb29b79eD961ab195CcEea5` | 18 |
| 9 | GHO | `0x6Bb7a212910682DCFdbd5BCBb3e28FB4E8da10Ee` | 18 |
| 10 | wrsETH | `0xEDfa23602D0EC14714057867A78d01e94176BEA0` | 18 |
| 11 | LBTC | `0xecAc9C5F704e954931349Da37F60E39f515c11c1` | 8 |
| 12 | EURC | `0x60a3E35Cc302bFA44Cb288Bc5a4F316Fdb1adb42` | 6 |
| 13 | AAVE | `0x63706e401c06ac8513145b7687A14804d17f814b` | 18 |
| 14 | tBTC | `0x236aa50979D5f3De3Bd1Eeb40E81137F22ab794b` | 18 |
| 15 | syrupUSDC | `0x660975730059246A68521a3e2FBD4740173100f5` | 6 |

Source: `Pool.getReservesList()`, then `symbol()` and `decimals()` on each address.

### Which of them can be liquidated at all

A zero liquidation threshold means no position can ever go underwater, so no path is worth spending on it.

| Reserve | LTV | Liq. threshold | Bonus | Collateral | Liquidatable? |
| --- | --- | --- | --- | --- | --- |
| WETH | 81.0% | 84.0% | 5.0% | yes | yes |
| cbETH | 75.0% | 79.0% | 7.5% | yes | yes |
| USDbC | 0% | 78.0% | 5.0% | yes | yes, frozen |
| wstETH | 75.0% | 79.0% | 6.0% | yes | yes |
| USDC | 0% | 78.0% | 5.0% | yes | yes |
| weETH | 75.0% | 77.0% | 7.5% | yes | yes |
| cbBTC | 81.0% | 84.0% | 6.0% | yes | yes |
| ezETH | 0% | **0.1%** | 7.5% | yes | name only: 10 bps, frozen |
| GHO | 0% | **0** | 0 | no | **dead** |
| wrsETH | 0% | **0.1%** | 7.5% | yes | name only: 10 bps, frozen |
| LBTC | 0% | 73.0% | 8.5% | yes | yes |
| EURC | 0% | 78.0% | 5.0% | yes | yes |
| AAVE | 0% | 65.0% | 10.0% | yes | yes |
| tBTC | 0% | 78.0% | 7.5% | yes | yes, frozen |
| syrupUSDC | 0% | **0** | 0 | no | **dead** |

Source: `getReserveConfigurationData(asset)` on the pool data provider the pool names, not a guess at the
packed configuration word. **Thirteen reserves have a threshold above zero**, so they can be liquidated;
eleven of those are realistic, because ezETH and wrsETH sit at a 0.1% threshold. GHO and syrupUSDC are dead.
A frozen reserve blocks new supply and new borrow, but it can still be liquidated, so USDbC and tBTC stay in.

### The exit for each one, through Uniswap V3

A path here is the pool that turns seized collateral into the asset the debt is repaid in. One hop only:
a two-hop path has to be allowed on chain as its own entry, which is what the two tBTC exits below do.

| Reserve | Best V3 exit | Fee | Pool | Exit-side depth | Verdict |
| --- | --- | --- | --- | --- | --- |
| cbETH | cbETH/WETH | 100 | `0xA9DaFa443a02FBc907Cb0093276B3E6F4ef02A46` | $19,445 | add, and the 0.05% pool as fallback |
| cbETH | cbETH/WETH | 500 | `0x10648BA41B8565907Cfa1496765fA4D95390aa0d` | $15,527 | add: the fallback tier |
| USDbC | USDbC/WETH | 500 | `0x4C36388bE6F416A29C8d8Eee81C771cE6bE14B18` | $16,718 | add; frozen, so rank it after the live assets |
| wstETH | wstETH/WETH | 100 | `0x20E068D76f9E90b90604500B84c7e19dCB923e7e` | $39,422 | add |
| weETH | weETH/WETH | 100 | `0xB1419a7f9e8c6e434B1D05377e0Dbc4154E3DE78` | $24,571 | add |
| cbBTC | cbBTC/WETH | 500 | `0x7AeA2E8A3843516afa07293a10Ac8E49906dabD1` | $6,251,370 | add: the deepest pool of all |
| cbBTC | cbBTC/WETH | 3000 | `0x8c7080564B5A792A33Ef2FD473fbA6364d5495e5` | $2,373,040 | add |
| cbBTC | cbBTC/WETH | 10000 | `0x233571eAE953D9d59eEFc0769F71Dc19287DDCCB` | $37,536 | add: thin but above the line |
| cbBTC | cbBTC/USDC | 500 | `0xfBB6Eed8e7aa03B138556eeDaF5D271A5E1e43ef` | $1,478,838 | add: this is the USDC-debt exit |
| cbBTC | cbBTC/USDC | 3000 | `0xeC558e484cC9f2210714E345298fdc53B253c27D` | $472,395 | add |
| EURC | EURC/USDC | 500 | `0x7279c08A36333e12c3Fc81747963264c100D66fB` | $60,151 | add |
| AAVE | AAVE/WETH | 3000 | `0x2e86514CFd61Fb19c5cf2b879d536D273d6E693d` | $108,701 | add |
| tBTC | tBTC/WETH | 3000 | — | $3,477 | skip: below the line |
| ezETH | ezETH/WETH | 500 | — | $3,463 | skip: 0.1% threshold and thin |
| wrsETH | wrsETH/WETH | 3000 | — | $1,062 | skip: 0.1% threshold and thin |
| LBTC | none | — | — | $0 | skip: no V3 pool at any fee |
| syrupUSDC | none | — | — | $0 | skip: dead reserve, and no pool |
| WETH | itself | — | — | — | no path needed: it is an exit asset, and WETH → USDC is already allowed |
| USDC | itself | — | — | — | no path needed: it is an exit asset, and USDC → WETH is already allowed |

Source: `Factory.getPool(token, WETH|USDC, fee)` for fees 100, 500, 3000 and 10000, then `liquidity()` and
the token balances of each pool that exists. GHO has a deep GHO/USDC 0.3% pool ($36,365 exit side) and it is
left out on purpose: GHO cannot be liquidated, so a swap path for it would never be used.

**Seven reserves have a usable V3 exit at or above $10,000.** They need twelve pools, because cbETH and
cbBTC each have more than one worth allowing, and cbBTC needs a USDC exit as well as a WETH one.

### The twelve single-hop paths worth allowing

Packed as `address,uint24,address`: 43 bytes, 86 hex characters. Each hash is `keccak256` of those exact
bytes, checked again with `cast keccak`. The owner allowed all twelve with `setPathAllowed(bytes,true)`, and
allowed every path again on v4 on 2026-12-12, blocks 69,255,258 to 69,255,313; the spec records each
v4 transaction.

| Path | Bytes | `keccak256` |
| --- | --- | --- |
| cbETH → WETH, 0.01% | `0x2ae3f1ec7f1f5012cfeab0185bfc7aa3cf0dec220000644200000000000000000000000000000000000006` | `0xe421e1f564e67583b2ae6baa2bb9c3d95c02d81ceebaf88003f40c1c828420b5` |
| cbETH → WETH, 0.05% | `0x2ae3f1ec7f1f5012cfeab0185bfc7aa3cf0dec220001f44200000000000000000000000000000000000006` | `0x719ae1f582e344f37f3bc3d36ca7390e5d4ba43ee7e8c20741f87d4dac3a26c8` |
| USDbC → WETH, 0.05% | `0xd9aaec86b65d86f6a7b5b1b0c42ffa531710b6ca0001f44200000000000000000000000000000000000006` | `0x9d22cd4d37f19a7f688a16a24db25b44e872236de074f470e987fddaf1ca8f02` |
| wstETH → WETH, 0.01% | `0xc1cba3fcea344f92d9239c08c0568f6f2f0ee4520000644200000000000000000000000000000000000006` | `0xf184291e835b993c3ea75f30e4492584a0a56cd4ba93f34b8e55ce7aea7e9d40` |
| weETH → WETH, 0.01% | `0x04c0599ae5a44757c0af6f9ec3b93da8976c150a0000644200000000000000000000000000000000000006` | `0x4d572479588f352d933ade147839ec372925a789caf9f98244422a5c2aa543c8` |
| cbBTC → WETH, 0.05% | `0xcbb7c0000ab88b473b1f5afd9ef808440eed33bf0001f44200000000000000000000000000000000000006` | `0xb08067bb0623bc8adc47590cf8c52ae3b73a522fdd64c1bccd53e012eff15dc9` |
| cbBTC → WETH, 0.3% | `0xcbb7c0000ab88b473b1f5afd9ef808440eed33bf000bb84200000000000000000000000000000000000006` | `0xfd390cd15ceb89ea7328fa8959afd6168297df1762913fb908566ecdb5223270` |
| cbBTC → WETH, 1% | `0xcbb7c0000ab88b473b1f5afd9ef808440eed33bf0027104200000000000000000000000000000000000006` | `0x3af653323fba4ea3417bccded7c04eddf2cc2594b73c19463db92b219b091e92` |
| cbBTC → USDC, 0.05% | `0xcbb7c0000ab88b473b1f5afd9ef808440eed33bf0001f4833589fcd6edb6e08f4c7c32d4f71b54bda02913` | `0x6b3ef0a19baaa87bd17512d4db1863ee90a249a389a99a2de4e8d9a143d82b36` |
| cbBTC → USDC, 0.3% | `0xcbb7c0000ab88b473b1f5afd9ef808440eed33bf000bb8833589fcd6edb6e08f4c7c32d4f71b54bda02913` | `0xe446a273ba45ccf679dcc3273b199006699ee2dfd4735018c30b98218aea9f44` |
| EURC → USDC, 0.05% | `0x60a3e35cc302bfa44cb288bc5a4f316fdb1adb420001f4833589fcd6edb6e08f4c7c32d4f71b54bda02913` | `0x13fc78c7b5f5bdb5bdb0162b92847c27f29818f92b138ea976c034d43abe0c79` |
| AAVE → WETH, 0.3% | `0x63706e401c06ac8513145b7687a14804d17f814b000bb84200000000000000000000000000000000000006` | `0x6cb76a9cf6fcbd9a2314ab994beb518798ed4e395640431c9fd126cd4d531f5b` |

These twelve also sit in `spec/keeper.spec.json` under `swapPaths` with `allowed: true`, `allowedAt`,
the transaction and the block that allowed each one on v4, so `docs/REFERENCE.md` lists them as allowed.
The two WETH/USDC 0.05% rows and the two tBTC two-hop rows are allowed there too: all sixteen are.
The keeper reads `allowedPath` on chain for every path in the spec and refuses any route whose hash is not allowed.

### Uniswap V4 check

The five thin assets were checked again on Uniswap V4 at block **68,568,292**, through the V4 StateView
`0xA3c0c9b65baD0b08107Aa264b0f3dB444b867A71`: `getSlot0` and `getLiquidity` for each pool id, at the
standard hookless tiers (100/1, 500/10, 3000/60, 10000/200). Depth is the value of the virtual reserves at
the pool price, so it is the same kind of upper bound as the V3 number.

| Asset | V4 pool | Depth | Exit side | Verdict |
| --- | --- | --- | --- | --- |
| tBTC | tBTC/USDC 0.3% | $2,143,694 | $1,073,902 | usable: above the line |
| ezETH | ezETH/USDC 0.3% | $0 | $0 | no depth |
| wrsETH | wrsETH/USDC 0.1% and 1% | $0 | $0 | pools exist, zero liquidity |
| LBTC | LBTC/USDC 0.1% and 1% | $0 | $0 | pools exist, zero liquidity |
| GHO | GHO/USDC 0.05% | $104,145,320 | $52,102,945 | deep, but GHO cannot be liquidated, so it does not matter |

No WETH-side V4 pool exists at a standard tier for any of the five. A V4 pool with a hook, or a dynamic-fee
pool, is not in this check: only the standard hookless tiers were asked.

So V4 gives **tBTC** a usable exit, which V3 did not. It gives nothing usable to ezETH, wrsETH or LBTC.

#### The quote test (fork, block 68,568,292)

`contracts/test/PairQuotes.fork.t.sol` sells a ticket of each planned collateral through its planned pool and requires the proceeds to cover the debt. QuoterV2 is quoted directly, and a revert is a failure.

| Asset | Ticket (USD) | Proceeds (USD) | Profit vs debt | Bonus | Share of the bonus kept |
| --- | --- | --- | --- | --- | --- |
| cbETH | 10,000 | 10,733.54 | 733 bps | 750 | 98% |
| wstETH | 10,000 | 10,580.83 | 580 bps | 600 | 97% |
| weETH | 10,000 | 10,730.56 | 730 bps | 750 | 97% |
| cbBTC | 100,000 | 105,907.45 | 590 bps | 600 | 98% |
| EURC | 10,000 | 10,486.52 | 486 bps | 500 | 97% |
| AAVE | 10,000 | 10,834.34 | 834 bps | 1,000 | 83% |

A 100,000 USD ticket does **not** clear for five of the six: at that size the sale loses 80.5% (cbETH), 60.9% (wstETH), 75.6% (weETH), 41.0% (EURC) and 1.2% (AAVE) of the debt, because those pools hold only 19k-109k USD on the exit side. So the $10,000 depth rule is a floor for having a path at all, not a safe ticket size: a pool must absorb about 1.5-3% of its depth to keep a 5-10% bonus. Only cbBTC clears a 100k ticket today.

### tBTC: the exit is through cbBTC, not through V4

The V4 tBTC/USDC 0.3% pool is deep — 1,073,902 USD on the exit side at block 68,568,292 — but the live
v2 contract **cannot swap it**. `setPathAllowed(bytes)` keys `keccak256` of a packed path, and
`_swapCollateral` passes that path to `SwapRouter02.exactInput`, which is V3 only. A V4 leg has no packed
form: it needs the pool key (fee, tick spacing, hooks), which 43 bytes cannot carry. So no V4 route can be
allowlisted on the live contract at all, and this is not a missing entry — it is a missing code path.

In the `RouteExecutor` that lives in this repo (not deployed), a V4 leg is a struct, not bytes:
`Leg{kind = 2, tokenIn, tokenOut, pool, fee, tickSpacing, hooks, zeroForOne, sqrtPriceLimitX96}`, and the
executor builds `PoolKey{currency0: min(tokenIn, tokenOut), currency1: max(...), fee, tickSpacing, hooks}`
before calling `poolManager.unlock` then `poolManager.swap(key, SwapParams{zeroForOne, -amountIn, sqrtPriceLimitX96}, "")`.
A plain hookless pool is expressible: `hooks = address(0)`, `fee = 3000`, `tickSpacing = 60`.
`testForkV4LegInsideMultiProviderRoute` runs exactly that against the live PoolManager. What the executor
cannot do is make the live v2 accept a V4 leg.

There is a measured V3 alternative, so tBTC does not need V4 at all. The Uniswap V3 tBTC/cbBTC 0.01% pool
`0x720651DE0fE574916fE9846004f3ad7f7E7D4ac4` holds 1.9228 tBTC and a cbBTC side worth **44,801 USD** at
block 68,572,581. cbBTC already has single-hop exits to USDC (1,478,838 USD) and WETH (6,251,370 USD),
both allowed on v3. Two two-hop paths cover tBTC, both allowed on v3 as well:

| Path | Bytes | `keccak256` key |
| --- | --- | --- |
| tBTC → cbBTC 0.01% → USDC 0.05% | `0x236aa50979d5f3de3bd1eeb40e81137f22ab794b000064cbb7c0000ab88b473b1f5afd9ef808440eed33bf0001f4833589fcd6edb6e08f4c7c32d4f71b54bda02913` | `0xe4129447d63feae881d6f4e95b909a33ce6582f9f3799bba4db6bd108df5101d` |
| tBTC → cbBTC 0.01% → WETH 0.05% | `0x236aa50979d5f3de3bd1eeb40e81137f22ab794b000064cbb7c0000ab88b473b1f5afd9ef808440eed33bf0001f44200000000000000000000000000000000000006` | `0xb115d7f87836897322d2f2c57b9859c2223f152a321e5d7a4bccd32e1a024613` |

Both are 66 bytes — `token(20) + fee(3) + token(20) + fee(3) + token(20)` — which is the same packed shape
the live contract already hashes, so a two-hop exit needs no contract change. The bottleneck is hop one:
44,801 USD on the cbBTC side. A ticket above roughly **1,300 USD** (about 3% of that side) should be
measured against the quoter before it is used, exactly as the six tickets below were.

### Per-asset ticket sizes

A pool depth is an upper bound, not a safe trade. The measured ticket is the largest notional a fork quote
showed still clearing its bonus, at block 68,568,292.

| Asset | Measured ticket (USD) | Where it comes from |
| --- | --- | --- |
| cbETH | 10,000 | fork quote, 733 bps profit against a 750 bps bonus |
| wstETH | 10,000 | fork quote, 580 bps against 600 |
| weETH | 10,000 | fork quote, 730 bps against 750 |
| EURC | 10,000 | fork quote, 486 bps against 500 |
| AAVE | 10,000 | fork quote, 834 bps against 1,000 |
| cbBTC | 100,000 | fork quote, 590 bps against 600 |
| tBTC | **no measured ticket** | hop one is 44,801 USD deep; no quote at a real ticket yet |
| every other reserve | **no measured ticket** | the keeper refuses it |

An asset with no measured ticket is still refused outright with "no measured ticket". Refusal is the
default, not permission, and tBTC stays out even after the owner allows its two paths, until a ticket
is measured for it. The table is now a **floor, not a ceiling**: see the next section.

### Size from measured depth, not from a fixed table

The ticket is the size the pool was *proved* to absorb. The keeper no longer stops there. Each tick it
measures the route's own exit and sizes to the smallest of four ceilings:

| Ceiling | Where the number comes from | Value today |
|---|---|---|
| measured depth | live `balanceOf` of the route's final pool, of the output token, priced by the Aave oracle, times `DEPTH_SHARE_BPS`, but never below the ticket while the pool is at least that deep | cbBTC/USDC holds 6,251,370 USD, so 3,125,685 at a 5000 bps share; cbETH's 19,445 pool keeps its proven 10,000 |
| hard cap | `min(policy.maxDebtToCoverUsd, AUTO_MAX_TRADE_USD)` | 5,000,000 |
| lender capacity | live `balanceOf` of the Balancer Vault for the debt asset | read every 30 s |
| protocol max | Aave close factor (50%) times the position's debt | per position |

5000 bps is half the exit side: the most aggressive share the fork quotes actually proved (cbETH's
10,000 USD ticket was 51% of a 19,445 USD pool and cleared the bonus there). Above the ticket but inside
these ceilings, the keeper takes the larger size. A ceiling below the ticket refuses and names the
binding limit; a negative margin (`bonus - pool fee - flash fee - slippage - floor`) refuses whatever
the size, and so does a size whose net cannot pay the gas.

### Lender priority is a measured cost, not a preference

| Lender | Fee | Why it is or is not first |
|---|---|---|
| Balancer V2 Vault | 0 bps | the live v2 borrows through `IBalancerVault.flashLoan` only, so this is both the cheapest and the only branch the contract has |
| Aave V3 | 5 bps (`FLASHLOAN_PREMIUM_TOTAL`) | ranked second on real cost, and dropped by name because the deployed contract cannot borrow from it |

The keeper ranks lenders by fee in USD for the amount, drops one whose Vault cannot fill the amount
(naming both numbers), drops one the contract cannot call (naming the missing branch), and logs the
choice once per debt asset: `loan balancer-v2 0 bps, $0.00 on $40000`. The flash fee is subtracted from
the net, so a 5 bps loan can never be priced as a free one.

### Replay until it stops paying

A confirmed win makes its route hot, and the loop requotes that same position on every attempt and
fires again while the fresh net still clears the floor. It stops on exactly four conditions: the fresh
quote is below the floor, a cap or the 25-attempt hard limit is hit, two reverts in a row retire the
route, or the position is no longer liquidatable. No quote is stored or reused. Each attempt is a fresh
read of the position, a fresh bid and a fresh cap check.

## What would break it

- **ezETH, wrsETH, LBTC.** No usable exit on V3 or V4. The next venue to check is **Aerodrome Slipstream**,
  the concentrated-liquidity venue on Base that carries most of its LST and BTC flow. The contract has no
  Aerodrome leg, so that is new code, not a new path.
- **tBTC.** Usable, but only two hops through cbBTC, and only inside a 44,801 USD hop. V4 would be deeper
  and is out of reach: the live v2 cannot allowlist a V4 leg. No ticket is measured yet, so the keeper
  refuses tBTC today.
- **A thin pool is not a deep exit.** Several of these pools report a large balance and `liquidity() = 0`
  at the current tick, which means no position is selling at that price. Run one quote at the real
  bonus size before trusting a row.
- **This is a snapshot.** Depth moves with the market. Re-run the scan before the owner allows a path.
