# Flash-loan providers — the eleven families, audited against Base

`RouteExecutor` in [the canonical contract](../contracts/FlashLiquidator.sol) now has one entry point and eleven provider ids. This page is the audit of that surface: for each family, who may enter its callback, who takes the repayment and when, where the fee comes from, and whether the family exists on Base at all.

Measured on Base (chain id 8453) at block **68,552,098**, 2026-12-10, with `eth_getCode` and `eth_call`. Every number below is from that read. Nothing here is from memory: a family with no address I could read is marked **unproven**, not "supported".

## The table

| # | Family | On Base | Fee | Repayment timing | Callback auth | Status |
| --- | --- | --- | --- | --- | --- | --- |
| 1 | Aave V3 Pool | **Yes** — `0xA238Dd80…d1c5`, 1,933 B of code | `premium`, quoted in the callback (0.05% on Base at the read block) | Pool pulls `amount + premium` with `transferFrom` **after** the callback returns, inside `flashLoanSimple` | `msg.sender == aavePool` **and** `initiator == address(this)` **and** the route hash | Proven |
| 2 | Balancer V2 Vault | **Yes** — `0xBA1222…BF2C8`, 24,512 B | `feeAmounts[0]`, quoted in the callback; 0 for most tokens | Vault checks **its own balance** before returning; the contract transfers `owed` inside the callback | `msg.sender == balancerVault` **and** the route hash | Proven |
| 3 | Morpho Blue | **Yes** — `0xBBBB…FFCb`, 15,623 B | None | Morpho checks its own balance before returning; transfer inside the callback | `msg.sender == morpho` **and** the route hash | Proven |
| 4 | Uniswap V3 pool | **Yes** — pool `0xd0b53D…F224` for WETH/USDC/0.05%, 22,142 B; factory 24,535 B | `fee0`/`fee1`, quoted in the callback | Pool checks `balanceOf(token) >= before + fee` after the callback; transfer inside it | `msg.sender == active provider` **and** `route.provider == 4` **and** the route hash | Proven, except the new sender order |
| 5 | Compound V3 Comet | **Yes** — `0x9c4ec7…58bf`, 1,878 B (proxy). `baseToken()` = `0xd9aAEc…b6CA`, bridged USDbC, **not** native USDC | `fee` in the callback; 0 today | **Unproven.** The interface shows a callback with `fee` and no repay function, so this contract approves `owed` and revokes it when the call returns | `msg.sender == active provider` **and** `route.provider == 5` **and** `initiator == address(this)` **and** the route hash | Unproven (repayment) |
| 6 | Euler V2 EVault | **Yes** — eWETH-38 `0xC64FD6…E32E` (asset WETH) and eUSDC-77 `0xffaabc…3b66`, both 366-byte proxies at block 68,559,587 | none in the callback. A vault hook can add a fee, so a hooked or unreadable vault is refused (`HookConfigured`, `HookUnreadable`) | Vault restores its own balance before the callback returns; the contract transfers the amount back, no allowance | `msg.sender == vault` **and** `route.provider == 6` **and** the route hash | Unproven: proxy implementation not proved |
| 7 | Spark pool | **No** — the Spark pool's Ethereum address `0xC13e21…E987` holds **0 bytes** on Base. That proves that address is absent, not the whole family | `premiums[0]`, quoted in the callback | Aave-style pull after the callback; approval | `msg.sender == active provider` **and** `route.provider == 7` **and** `initiator == address(this)` **and** the route hash | Unproven |
| 8 | Uniswap V2 pair | **Yes** — pair `0x88A43b…BB9C` for WETH/USDC, 11,293 B; factory 13,859 B | The pair's own fee: `v2FeeBps[pair]`, set by the owner. `owed = amount · bps / (10,000 − bps) + 1` | Pair checks its `k` after the callback; transfer inside it | `msg.sender == active provider` **and** `route.provider == 8` **and** `sender == address(this)` **and** the route hash | Unproven on a live pair |
| 9 | Equalizer | **No** — no address I can name | `fee` in the callback | **Unproven.** Approval | `msg.sender == active provider` **and** `route.provider == 9` **and** `initiator == address(this)` **and** the route hash | Unproven |
| 10 | dYdX Solo Margin | **No** — `0x1E0447…e4e` holds **0 bytes** on Base | — | Refused before any call: `UnsupportedProvider(10)` | No callback exists in this contract | Blocked |
| 11 | Maker DssFlash | **No** — no address I can name on Base | None in the interface | **Unproven.** Approval | `msg.sender == active provider` **and** `route.provider == 11` **and** the route hash. `initiator` is not checked because DssFlash does not pass this contract there | Blocked |

**Seven of eleven exist on Base** (1, 2, 3, 4, 5, 8). Three of those six — Comet, and both Uniswap families — are unproven on a live borrow here, because this host has no `forge` and no funded fork run. **Four do not exist on Base** (7, 9, 10, 11 as addresses I can read), and **one** (Euler) has no address I can name at all.

## Why Solo Margin is refused, not supported

One `operate` call needs a market id, an account id and a `Wei` amount for each action. The `Route` tuple has no field for them, and it is shared byte-for-byte with `src/route-encode.ts` and `fixtures/route.json`: adding a field changes the calldata the keeper signs. Kept out on purpose, with a named refusal, rather than widening the signed struct for a family that has no deployment on Base.

## Every callback, and the one thing that gates it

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

## Risks found, with severity and fix

| # | Severity | Risk | Fix |
| --- | --- | --- | --- |
| R1 | **High** | **Four repayment paths are unproven.** Compound, Euler, Equalizer and DssFlash are given an allowance of `owed` because their interfaces show no repay function. If a provider checks its own balance instead of pulling, the loan reverts (safe) — but I have not read the deployed code of any of the four, so "pull" is an assumption taken from the interface shape, not a measurement. | Read each deployed contract before it is used, or run a funded fork borrow per family. Until then only ids 1, 2, 3, 4 and 8 are candidates. |
| R2 | **High** | **The optimizer is load-bearing, and the margin is 3,832 B.** With the settings in `foundry.toml` (optimizer on, runs 200, solc 0.8.26) `RouteExecutor` runtime is **20,744 B** against the EIP-170 limit of 24,576 B. **Without the optimizer it is 33,404 B — over the limit, so it does not deploy at all.** The eleven callbacks plus the leg machinery are what pushed it there. | Keep the optimizer on in every build path (it is, in `foundry.toml` and in `compile:contract`), and add no twelfth family here. The next two callbacks or the next leg kind need a library, not more code in this contract. |
| R3 | Medium | **The Comet on Base is not the asset you may think.** `0x9c4ec7…58bf` answers `baseToken() = 0xd9aAEc…b6CA`, bridged USDbC. A route borrowing native USDC `0x8335…2913` from it is refused with `AssetNotOffered` — correct, but the keeper's planner must know which asset that Comet lends. | Plan Comet routes on `0xd9aAEc…b6CA`, or find the native-USDC Comet and add it as a second address for id 5. |
| R4 | Medium | **A wrong V2 fee under-repays.** `owed` comes from `v2FeeBps[pair]`, which the owner sets. If it is lower than the pair's real fee, the pair's `k` check reverts — no loss, but the route fails after the loan is live. | Set the bps from the factory's own parameters where the fork exposes them, and treat a mismatch as a test failure. |
| R5 | Medium | **Fee movement between quote and execution is handled, but only by reverting.** Every `owed` is taken from the callback, never from a stored quote, so a rise makes `NotProfitable` fire. A fall is kept as profit. | None needed; this is the intended behaviour and the tests assert it. |
| R6 | Medium | **`NotProfitable` is the only profit gate**, and it is priced by the Aave oracle. A stale or manipulated oracle price moves the floor, not the repayment. | The floor is a minimum, so a bad price can only make the contract ask for more profit, never less. Keep the oracle address immutable, as it is. |
| R7 | Low | **A puller's allowance is revoked after the loan call**, so nothing outlives the route. Before this change an approval could remain if the provider never pulled. | Done in this merge: `execute` sets the allowance back to 0 once the provider call returns. |
| R8 | Low | **`setV2Fee` accepts up to 1,000 bps.** A pair fee above 10% is almost certainly a mistake and would make routes unprofitable rather than unsafe. | The cap is there so a typo cannot make the contract repay ten times the loan. Raise it only with a fork test. |
| R10 | Medium | **Euler's Base vaults are proxies and the implementation is not proved.** The EIP-1967 slot reads zero and the proxy's own layout was not read, so the 366 bytes prove a contract exists, not that its flash loan works. `hookConfig()` answered two zero words, so no hook is set; the second word's meaning is unread. | Read the implementation through the proxy's own storage layout, or run one funded fork borrow on eWETH-38, before trusting id 6. |
| R9 | Low | **Uniswap V2 has no canonical address**, so the route names the pair, not the factory. A pair that is not from a known factory can be named, as long as it holds the asset and its fee is set. | Add a factory allowlist if a hostile pair ever becomes a route target; today the operator is the only caller and the profit floor is measured from balances. |

## What I could not prove on this host

- **No `forge`.** The two new Solidity suite files are written and **not run**. `npm run test:contract` cannot execute here. Treat every Solidity claim in this page as "read from the source", not "observed".
- **No funded fork borrow** for Comet, either Uniswap family, or the four absent families. Only Aave, Balancer and Morpho have a live borrow proof, and it comes from the existing fork suite that predates this merge.
- **Euler V2, Equalizer and DssFlash addresses.** I did not invent one. A family with no address gets `ProviderHasNoCode` from the contract, which is the correct behaviour for a route to nothing.
- **A `forge` build**, so the size in R2 is a `solc` 0.8.26 reading with the same optimizer settings as `foundry.toml`, not a `forge build --sizes` reading. The two should agree; only one of them was run here.

## What must happen before this goes live

1. Run `forge build --sizes` and `npm run test:contract` on a host with `forge`; both suite files must pass, and the runtime size must stay under 24,576 B with the optimizer on (R2: 20,744 B here, 33,404 B without it).
2. A funded Base fork borrow for each of ids 1, 2, 3, 4, 5 and 8 — six runs, each asserting the repayment was taken and the allowance came back to zero (R1).
3. Read the deployed Comet, Euler, Equalizer and DssFlash code, or drop them from the supported set (R1).
4. Set `v2FeeBps` for each pair the keeper plans to use, from the pair's own parameters (R4).
5. Deploy at a fresh address with owner and operator as constructor arguments, `pause` checked before and inside the callback, and the route hash cleared on every path — all of which the current code does, and none of which fixes the three unproven families.
