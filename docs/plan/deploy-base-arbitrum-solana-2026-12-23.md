# Deploy plan: Ethereum, Base, Arbitrum, Solana (m337)

[← docs map](../INDEX.md) · [universal deploy plan](../UNIVERSAL-DEPLOY-PLAN.md) · [lender canon](../canon/flash-lenders-2026-12-23.md) · [Solana plan](solana-2026-12-23.md)

**Plan only. Nothing in this task sent a transaction, read a key or touched the
deploy gate.** One contract file is deployed to each EVM chain, one chain at a
time, in this order: **Ethereum mainnet (1) → Base (8453) → Arbitrum One (42161)
→ Solana**. Each chain sends only after its own build, tests, fresh balance
read, dollar gas cost and Chenzo's yes on that chain's exact amount. A chain
that fails a check is held and reported OPEN.

## 1. Contract file and addresses

| Item | Value |
| --- | --- |
| Contract file | `contracts/FlashLiquidator.sol` (one file; contains `FlashLiquidator` and the constructor-deployed `UniversalCallbacks`) |
| Artifact | `contracts/build/contracts_FlashLiquidator_sol_FlashLiquidator.{abi,bin}` (built by `npm run compile:contract`) |
| Per-chain difference | `config/chains/ethereum.json`, `config/chains/base.json`, `config/chains/arbitrum.json` (constructor args and `configureUniversal`); **no copy of the contract file** |
| Sizes (solc 0.8.26, optimizer 200) | runtime **20,110 B** (margin 4,466 B under EIP-170); forge creation **45,396 B**; solcjs creation **45,396 B**; initcode with 7 constructor args **45,620 B**; `UniversalCallbacks` runtime 23,533 B / creation 24,314 B |
| Live contract being replaced | Ethereum `0xeD36Fb8eb38804bf3E9685aeEc9190E36BDeC0Fa` (old 7,678 B Balancer-only FlashLiquidator; still live, fresh read 2026-12-30 03:20:37 PST at block 26,742,780); Base is now the live universal `0x112099031934f552A4e97c25E7F1746b02e89d91` (22,702 B, fresh read 2026-12-30 03:20:37 PST at block 77,196,308; old `0xb157626af1AFC4438222895540Fad665D97C807d` is history); Arbitrum is now the live universal `0xeD36Fb8eb38804bf3E9685aeEc9190E36BDeC0Fa` (22,702 B, fresh read 2026-12-30 03:20:37 PST at block 538,034,518; old `0x31837899Aa8e17a5EF802A17e86149216545D076` RouteExecutor is history) |
| Predicted new address at the read-time nonce | Ethereum (nonce 2): `0x8bEFc8c4D7CA5AA69bd2FB766d4A9ac2DD308724` (still a prediction; no mainnet deploy has happened); Base (nonce 1): `0x112099031934f552A4e97c25E7F1746b02e89d91` (now the live Base address read on chain); Arbitrum (nonce 0): `0xeD36Fb8eb38804bf3E9685aeEc9190E36BDeC0Fa` (now the live Arbitrum address read on chain; same address as chain 1, different code hash) |

## 2. Wallet and key names

| Role | Address | Key / env name |
| --- | --- | --- |
| Deployer (signs the deploy, pays gas; also the keeper operator) | `0x7e0E77002DDb8482707086F9e3d97c8F9cd1350f` | `DEPLOY_KEY` (raw 32-byte key) **or** `DEPLOY_KEYSTORE_FILE` with `DEPLOY_KEYSTORE_PASSWORD` or `DEPLOY_KEYSTORE_PASSWORD_FILE`; one source only. Never both. Also `DEPLOYER_ADDRESS=0x7e0E…350f` |
| Cold owner (constructor `owner_`, immutable; receives profit; alone may pause or rotate) | `0xbdf5cC5F73e81E5BE2d495f04BAc1A864372407a` | No key on the deploy host; never signs the deploy; no balance needed. `OWNER_ADDRESS=0xbdf5…407a` |
| Operator (constructor `operator_`) | `0x7e0E77002DDb8482707086F9e3d97c8F9cd1350f` | `OPERATOR_ADDRESS=0x7e0E…350f` |
| Chain and RPC | — | `CHAIN_ID` (1, 8453 or 42161) and `RPC_URL` |

No key value is stored in this repository or printed by any command. The deploy
key is removed from the host after the deploy (`DEPLOY_KEY` must not remain set).
`.env.local` holds `PRIVATE_KEY` for the keeper, not for the deploy; do not rely
on it.

## 3. Fresh balance, gas and cost reads (2026-12-24)

Source: `data/deploy-reads-2026-12-24.json`. Read-only JSON-RPC at the named
host and block; WETH/USD from the chain's Aave oracle (`latestAnswer` ÷ 1e8).
Gas is the `eth_estimateGas` of the deploy transaction with the 45,620-byte
initcode. **The Ethereum estimate is higher than the 2026-12-13 measured
1,176,570 gas** (different estimate method and buffer); it is the number the
script uses. Arbitrum's L1 data fee is **UNKNOWN and not included**.

| Chain | Block | RPC host | Read at (PT) | Gas price | WETH/USD (oracle) | Operator balance (deployer) | Owner balance | Deploy gas | Deploy cost (native) | Deploy cost (USD) | Floor for guard 6 | Operator vs floor |
| --- | ---: | --- | --- | ---: | ---: | --- | --- | ---: | ---: | ---: | --- | --- |
| Ethereum (1) | 26,700,454 | `https://eth.drpc.org` | 2026-12-24 05:12:59 PST | 0.159339775 gwei | $1,568.44 | 0.00688166998509984 ETH (nonce 2, $10.79) | 0.000176715260154035 ETH ($0.28) | 9,750,182 | 0.00155359180608905 ETH | **$2.44** (2.4367) | 0.005 ETH ($7.84) | **PASS** (2× cost 0.003107 ETH < floor) |
| Base (8453) | 74,638,033 | `https://base.drpc.org` | 2026-12-24 05:13:01 PST | 0.006006399 gwei | $1,565.72 | 0.005009860812694344 ETH (nonce 1, $7.84) | 0.001361236485031348 ETH ($2.13) | 9,750,182 | 0.000058563483414618 ETH | **$0.09** (0.0917) | 0.005 ETH ($7.83) | **PASS, thin**: only 0.00000986 ETH ≈ $0.015 above the floor |
| Arbitrum (42161) | 536,292,613 | `https://arb1.arbitrum.io/rpc` | 2026-12-24 05:13:03 PST | 0.02 gwei | $1,567.34 | 0.0048 ETH (nonce 0, $7.52) | 0.000105706366398474 ETH ($0.17) | 9,801,674 | 0.00019603348 ETH + L1 data fee UNKNOWN | **$0.31** (0.3073), excl. L1 fee | 0.005 ETH ($7.84) | **FAIL — HELD OPEN**: 0.0002 ETH ($0.31) below the floor |

Solana: `https://api.mainnet.solana.com` 05:13:05 PST, `getHealth` ok, slot
485,410,535, genesis `5eykt4UsFv8P8NJdTREpY1vzqKqZKvdpKuc147dw2N9d`; **no Solana
wallet exists, balance NOT READ** (never zero). 1 SOL = $60.52 (Jupiter Swap V2
quote, 05:16:05 PST). See [solana-2026-12-23.md](solana-2026-12-23.md).

Guard 6 in `scripts/deploy.ts` requires the signer balance to be at least
`max(2 × deploy cost, chain floor)`; the floor is 0.005 ETH on every chain and
is a placeholder on Arbitrum copied from the Ethereum floor
(`config/chains/arbitrum.json` note).

## 4. Per-chain readiness

| Chain | Build + tests | Fresh balance read | Dollar gas cost | Guard 6 | Unfinished items | Status |
| --- | --- | --- | --- | --- | --- | --- |
| Ethereum (1) | pass (see section 7) | 05:12:59 PST | $2.44 | PASS | 1inch swap leg and multi-router swap cascade are OPEN (section 6); batch entry, on-chain retry, WETH contract bribe and owner/operator split are built; the treasury switch is removed and profit pays only the immutable owner | **READY — waiting for Chenzo's yes on this exact amount** |
| Base (8453) | pass | 05:13:01 PST | $0.09 | PASS, thin margin ($0.015) | same feature list: 1inch and multi-router cascade OPEN; m352 additions deploy only with the next deploy | **READY — waiting for yes; re-read balance before send because the margin is thin** |
| Arbitrum (42161) | pass | 05:13:03 PST | $0.31 + L1 fee UNKNOWN | **FAIL** (0.0048 < 0.005 ETH floor) | balance short; candidate fields `morpho` and `poolManager` unconfirmed (`npm run deploy:universal -- --chain arbitrum` refuses without `--accept-candidates`); provider 14 off; L1 data fee unread; same feature list: 1inch and multi-router cascade OPEN; m352 additions deploy only with the next deploy; live Arbitrum FlashLiquidator `0xeD36Fb8eb38804bf3E9685aeEc9190E36BDeC0Fa` fresh read 2026-12-30 03:20:37 PST at block 538,034,518: 22,702 B, code hash `0xf44f099e913b3453b1ef3e83542684c4c107dbbb61cc898a2e04d63d3bf36815`, `minProfitBps` 1, operator `0x7e0E77002DDb8482707086F9e3d97c8F9cd1350f` | **HELD OPEN** |
| Solana | no program, no toolchain | wallet NOT READ | **UNKNOWN** | n/a | real venue path only partly proven (Kamino instruction page HTTP 410 FAILED) | **HELD OPEN** |

## 5. Exact deploy commands

Run from the repository root. The key values come from the host secret store
(never from a file in this repo and never printed). `--confirm` runs
`npm run deploy:gate` first and refuses if the gate exits non-zero. Without
`--confirm` the script is a preflight and sends nothing. Build first:
`npm run compile:contract` (exit 0) and `forge build --force` (exit 0).

### Ethereum mainnet (chain 1) — first

```bash
export PATH="$HOME/.foundry/bin:$PATH"
export CHAIN_ID=1
export RPC_URL=https://eth.drpc.org
export DEPLOYER_ADDRESS=0x7e0E77002DDb8482707086F9e3d97c8F9cd1350f
export OWNER_ADDRESS=0xbdf5cC5F73e81E5BE2d495f04BAc1A864372407a
export OPERATOR_ADDRESS=0x7e0E77002DDb8482707086F9e3d97c8F9cd1350f
# key: export DEPLOY_KEY=... (or DEPLOY_KEYSTORE_FILE + DEPLOY_KEYSTORE_PASSWORD[_FILE]); never echo it

npm run deploy:universal                     # offline plan check, reads no key
npm run deploy:contract                      # preflight only, sends nothing
npm run deploy:contract -- --confirm         # runs deploy:gate, then sends
unset DEPLOY_KEY                             # remove the key from the host after the deploy
```

`deploy:gate` needs `state/deploy-gate-stage.json` (a fresh row from
`public.completed_stages`, id present in the table, proof younger than 30
minutes) and `SUPABASE_URL` plus a Supabase service key; `npm run verify` must
exit 0. A missing stage row fails closed.

### Base (chain 8453) — second, only after Ethereum is recorded

```bash
export CHAIN_ID=8453
export RPC_URL=https://base.drpc.org
# same DEPLOYER_ADDRESS / OWNER_ADDRESS / OPERATOR_ADDRESS / key names as above
npm run deploy:universal -- --chain base
npm run deploy:contract -- --confirm
```

### Arbitrum One (chain 42161) — third, **HELD OPEN until released**

```bash
export CHAIN_ID=42161
export RPC_URL=https://arb1.arbitrum.io/rpc
# same addresses and key names
npm run deploy:universal -- --chain arbitrum   # refuses today: candidate fields morpho, poolManager
npm run deploy:contract -- --confirm           # script guard 6 refuses today: balance 0.0048 < 0.005 ETH floor
```

Fresh read 2026-12-30 03:20:37 PST at Arbitrum block 538,034,518 on
`arb1.arbitrum.io`: the live Arbitrum `FlashLiquidator`
`0xeD36Fb8eb38804bf3E9685aeEc9190E36BDeC0Fa` is 22,702 bytes, code hash
`0xf44f099e913b3453b1ef3e83542684c4c107dbbb61cc898a2e04d63d3bf36815`, `minProfitBps` 1,
operator `0x7e0E77002DDb8482707086F9e3d97c8F9cd1350f`, owner
`0xbdf5cC5F73e81E5BE2d495f04BAc1A864372407a`, not paused. The chain stays HELD
OPEN: the deployer balance read, candidate acceptance and L1 data fee are still
open items, and no candidate is accepted here.

Release conditions for Arbitrum: (a) the deployer balance is topped up above
the floor and a fresh read is taken with PT time; (b) `morpho`
`0x6c247b1F6182318877311737BaC0844bAa518F5e` and `poolManager`
`0x360E68faCcca8cA495c1B759Fd9EEe466db9FB32` are confirmed on chain (or
`--accept-candidates` is passed on purpose and provider 14 stays off); (c) the
arbitrum L1 data fee is read or accepted as UNKNOWN; (d) Chenzo's yes on the new
exact amount; (e) the recorded live address stays `0xeD36Fb8eb38804bf3E9685aeEc9190E36BDeC0Fa`
(22,702 bytes, fresh read 2026-12-30 03:20:37 PST at block 538,034,518).

### Owner setup after each deploy

Follow [UNIVERSAL-DEPLOY-PLAN.md](../UNIVERSAL-DEPLOY-PLAN.md) step 1 in order:
`configureUniversal` (once), `setMaxGasPrice(50000000000)`, `setMaxLoan(WETH)`
and `setMaxLoan(USDC)`, `setSwapTarget` confirms, `setAllowedPool` (the
WETH/USDC 0.05% pool), `setAllowedV4Pool` (none today), `setPathAllowed` (the 16
built paths), `setOperator` confirm. Owner commands (`scripts/set-operator.ts`,
`scripts/set-min-profit-bps.ts`, `scripts/allow-paths.ts`,
`scripts/rescue-tokens.ts`) are dry runs unless `--confirm` is passed, and
`DRY_RUN=true` (or `1`/`yes`/`on`) forces a dry run even with `--confirm`
(`ownerCallDryRun` in `src/allow-paths.ts`). Owner-only functions:
`withdraw`/`rescueToken`/`rescueETH` (rescue goes to the owner), pause, role
rotation and every setter. The operator can only call the liquidation entries.

## 6. Winning attributes (source: docs/audit/history-scan-indicators-and-winning-contracts-2026-12-21.md)

Read time of the source: 2026-12-21 02:16:07 and 02:26:14 PST. The contract is
one universal source, so each row applies to every EVM chain.

| Winning attribute from the research (section 4 table) | In `contracts/FlashLiquidator.sol` today? | Where |
| --- | --- | --- |
| Many liquidations in one transaction | **CLOSED in m352** — `liquidateBatch` runs up to 16 routes atomically in one transaction | `liquidateBatch`, `_liquidateBatch` |
| On-chain retry with 90% debt scaling | **CLOSED in m352** — `_attemptLiquidation` retries up to 4 attempts scaling by 9/10 on an Aave revert | `_attemptLiquidation` |
| Coinbase bribe paid from liquidation profit | **CLOSED in m352 for WETH profit** — owner-only `setCoinbaseBribeBps`, max 20%, default off, checked transfer to `block.coinbase`; keeper-only bundle payment stays (capped 0.001 ETH / 15%, `src/bundle.ts`) | `setCoinbaseBribeBps`, settlement |
| Multi-router swap cascade (up to 6 routers) | **OPEN (not built)**; multi-leg V3/V4 route exists, no router cascade | research short-list item 5 |
| Multiple flash-loan sources | **APPLIED** — `liquidateRoute` can be funded by the enabled provider ids (Ethereum 17, Base 10, Arbitrum 5); `liquidate` keeps the Balancer V2 path | `liquidateRoute`, `configureUniversal`, canon section 5 |
| Per-call and global profit floor in the debt asset | **APPLIED** — per-call `minProfit` in `liquidateRoute`/`execute` plus global `minProfitBps` | `liquidateRoute`, `minProfitBps` |
| Owner/executor role split | **CLOSED in m352; treasury switch removed 2026-12-27** — owner/operator split kept; profit now pays only the immutable owner, applied to both settlement paths | `owner`, `operator` (no treasury switch) |
| Underlying collateral, not aToken | **APPLIED** — `liquidationCall(..., false)` | `_liquidateAndMeasure` |
| Private orderflow and same-block entry | **APPLIED off-chain** — Flashbots/Titan bundle path in `src/bundle.ts` | keeper |

## 7. Tests, refusal proofs and checks

- Unit, refusal and ownership/executor tests: `tests/chains.test.ts` (deploy
  guards 1–6), `tests/deploy-universal.test.ts`, `tests/executor.test.ts`,
  `tests/contract-connections.test.ts`, `tests/flash-lender-repayment-rules.test.ts`
  (one test per lender repayment rule, per venue and one per applied winning
  attribute; fails when a callback name, a `_pulls` rule or a provider callback
  in the contract stops matching the cited canon).
- Solidity tests: `contracts/test/UniversalLiquidation.t.sol` (owner-only
  rescue/withdraw, operator role, pause, `onlyOperator`), lender and fork suites
  under `contracts/test/` when a fork RPC is set (`ETH_RPC_URL`); the fork RPC
  hosts answer now (section 3), the mainnet fork tests are run by `forge test`
  with `--fork-url` when enabled.
- Red→green proofs for the new tests are recorded in
  [TEST-RED-PROOFS.md](../TEST-RED-PROOFS.md); each breaks the guarded thing,
  records the red exit code, restores the file and records the green exit code.
- Checks recorded for this task: `npm run lint`, `npm test`, `npm run verify`,
  `npm run check:stats`, `npm run check:docs`, `forge build --force`,
  `forge lint` (exit codes and PT times in the m337 CHANGELOG entry).

## 8. Verify on the explorer and confirm ownership

Etherscan V2 multichain uses one `ETHERSCAN_API_KEY` for every chain. Read the
key from the environment; never paste it into a file or a command line you
keep. Etherscan's Base (8453) verification is **paid-tier only**; Ethereum (1)
and Arbitrum (61) are free (canon 06-etherscan E04-1, E02-1).

1. Read the deployed code back and compare its keccak256 with the compiled
   runtime artifact before recording the address.
2. Foundry verification (solc 0.8.26, optimizer 200, file
   `contracts/FlashLiquidator.sol:FlashLiquidator`, constructor args for the
   chain from section 3 / `config/chains/<chain>.json`):

```bash
export ETHERSCAN_API_KEY=...   # from the secret store, never printed
export PATH="$HOME/.foundry/bin:$PATH"
# Ethereum (one line; replace <deployed> with the receipt address)
forge verify-contract --chain 1 <deployed> contracts/FlashLiquidator.sol:FlashLiquidator --constructor-args $(cast abi-encode "c(address,address,address,address,address,address,uint256)" 0xbdf5cC5F73e81E5BE2d495f04BAc1A864372407a 0x7e0E77002DDb8482707086F9e3d97c8F9cd1350f 0xBA12222222228d8Ba445958a75a0704d566BF2C8 0x87870Bca3F3fD6335C3F4ce8392D69350B4fA4E2 0x68b3465833fb72A70ecDF485E0e4C7bD8665Fc45 0x54586bE62E3c3580375aE3723C145253060Ca0C2 10)
# Base: same with --chain 8453 and the Base pool/router/oracle from config/chains/base.json
# Arbitrum: same with --chain 42161 and the Arbitrum values from config/chains/arbitrum.json
```

Etherscan V2 HTTP form (alternative; `chainid=1|8453|42161`, `contractname=contracts/FlashLiquidator.sol:FlashLiquidator`, `codeformat=solidity-standard-json-input`,
`compilerversion=v0.8.26+commit.8a97fa7a`): `POST https://api.etherscan.io/v2/api?chainid=<id>&module=contract&action=verifysourcecode`.
The existing `docs/verification/ETHERSCAN.md` example encodes the old mainnet
constructor args; use the chain's current config args, not that literal.

3. Ownership confirmation (no transfer step): `owner` is constructor-immutable
   and is the cold owner `0xbdf5cC5F73e81E5BE2d495f04BAc1A864372407a`. Read
   `owner()` → cold owner; `operator()` → `0x7e0E77002DDb8482707086F9e3d97c8F9cd1350f`;
   `minProfitBps()` → 10; `paused()` → false; each `maxLoan[asset]`,
   `maxGasPrice()`, `allowedPool`, `allowedPath`, `swapTargetAllowed` as set;
   `configureUniversal` called a second time reverts `AlreadyConfigured`. There
   is **no `transferOwnership` call**.

## 9. Exact yes text Chenzo must give

Ethereum mainnet:

> Yes — deploy the universal FlashLiquidator to Ethereum mainnet (chain 1) from
> 0x7e0E77002DDb8482707086F9e3d97c8F9cd1350f. Gas 9,750,182 at 0.159339775 gwei;
> cost 0.00155359180608905 ETH ($2.44); deployer balance 0.00688166998509984 ETH
> ($10.79), floor 0.005 ETH; read 2026-12-24 05:12:59 PST, block 26,700,454.
> I accept the OPEN items listed for this chain and confirm the deploy only.

Base:

> Yes — deploy the universal FlashLiquidator to Base (chain 8453) from
> 0x7e0E77002DDb8482707086F9e3d97c8F9cd1350f. Gas 9,750,182 at 0.006006399 gwei;
> cost 0.000058563483414618 ETH ($0.09); deployer balance 0.005009860812694344 ETH
> ($7.84), floor 0.005 ETH; read 2026-12-24 05:13:01 PST, block 74,638,033.
> I accept the OPEN items listed for this chain and confirm the deploy only.

Arbitrum: **no yes applies today — the chain is HELD OPEN.** Fresh read
2026-12-30 03:20:37 PST at block 538,034,518: the live `FlashLiquidator`
`0xeD36Fb8eb38804bf3E9685aeEc9190E36BDeC0Fa` is 22,702 bytes, code hash
`0xf44f099e913b3453b1ef3e83542684c4c107dbbb61cc898a2e04d63d3bf36815`, `minProfitBps` 1,
operator `0x7e0E77002DDb8482707086F9e3d97c8F9cd1350f`. The balance top-up, candidate
confirmation and L1 fee decision remain open; when they are done and a fresh read
exists, the yes text is the same shape with the new block, gas, cost and balance.

Solana: **no yes applies today — OPEN, no program exists.**

## 10. Limits

- No deploy, no key read, no transaction was made for this plan.
- The fresh reads are point-in-time at the named blocks; balances and gas
  change. Re-read before any send. The 2026-12-23 14:15 PST values were not
  reused; the fresh operator and owner balances matched them, which confirms
  they were not stale.
- The Ethereum gas estimate (9,750,182) is an RPC estimate and is high against
  the measured 1,176,570 from 2026-12-13; the plan reports both and uses the
  estimate for the dollar figure.
- Arbitrum L1 data fee is UNKNOWN; the $0.31 figure excludes it.
- The 1inch swap leg and the multi-router swap cascade in section 6 are **not
  implemented**. The other winning features are built in the m352 source and
  ship only with the next deploy; the plan does not claim the contract covers
  every venue until they are deployed and tested.
