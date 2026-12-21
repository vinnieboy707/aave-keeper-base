# Mainnet readiness read, 2026-12-21

[← docs map](../INDEX.md)

Read-only proof of the mainnet liquidation keeper in `aave-keeper-base`, on
branch `freebuff/e28858df085837b27b42784e` from base commit `2b4ff5d`, plus one
readiness code fix. No key value is printed, no transaction was signed or sent,
no deploy ran, no money moved and no contract changed. Times are UTC with
America/Los_Angeles (PST, UTC-8) where useful.

## 1. Fresh readiness check

Machine: BOTH (same command on either)

```bash
CHAIN_ID=1 RPC_URL=https://ethereum-rpc.publicnode.com DRY_RUN=true OWNER_ADDRESS=0xbdf5cC5F73e81E5BE2d495f04BAc1A864372407a OPERATOR_ADDRESS=0x7e0E77002DDb8482707086F9e3d97c8F9cd1350f ALERT_NTFY_URL=https://ntfy.sh ALERT_NTFY_TOPIC=chenzo-keeper-7f3a91bd npm run preflight
```

- Run: 2026-12-21 09:57 UTC (01:57 PST), Node v24.22.1, policy digest
  `a9214d25a13e` (24 rules). Exit code: `1`.
- Environment: the cloud workspace had its Freebuff project secret
  `PRIVATE_KEY` set, and it resolves to the old operator
  `0xB2B33E9464c060aF8e6B95eaF77FE3954e7E13A0`, not to the on-chain operator.
  The untracked `.env.local` also holds an old operator key and is not read by
  `loadEnvLayers()`; the process environment was the source. No key value was
  printed. No signer for `0x7e0E…350f` exists in the cloud workspace.
- Output (`/tmp/preflight.out`):

```text
WARN  keeper webhook  KEEPER_WEBHOOK_URL or KEEPER_WEBHOOK_TOKEN is missing (accepted token names: RELAY_KEEPER_TOKEN or KEEPER_WEBHOOK_TOKEN) — alerts will not reach the phone
PASS  policy loads                                digest a9214d25a13e, 24 rules
PASS  payout verification required                policy.requirePayoutVerification
PASS  tip share is inside its cap                 2000 <= 8000 bps
PASS  flash funding required                      live sends must use a flash loan
PASS  bonus floor set                             300 bps
PASS  gas ceiling set                             300 USD
PASS  alert configuration                         1 channel(s)
PASS  sanctions list                              123 addresses, digest 20466151bbb1
PASS  policy state not halted                     clear
PASS  kill switch clear                           no STOP file
PASS  secret file permissions                     .env is owner-only or absent
PASS  audit chain intact                          no audit log yet — the keeper writes the first line on its first decision
PASS  contract artifact                           10009 bytecode bytes
PASS  payout event in ABI                         Liquidated event present
PASS  keeper ABI matches the compiled artifact    25 artifact functions, every one in the keeper ABI
PASS  chain is ethereum mainnet                   chain 1, configured 1
FAIL  signer key                                  the keeper key resolves to 0xB2B33E9464c060aF8e6B95eaF77FE3954e7E13A0, but OPERATOR_ADDRESS is 0x7e0E77002DDb8482707086F9e3d97c8F9cd1350f. Fix the keystore/address pair; signing as an address the operator role does not hold would revert every liquidate call.
FAIL  keeper funded                               cannot check without a signer
PASS  flash liquidator configured                 0xeD36Fb8eb38804bf3E9685aeEc9190E36BDeC0Fa (from the chain entry in src/chains.ts)
FAIL  roles configured                            signer 0xB2B33E9464c060aF8e6B95eaF77FE3954e7E13A0 is neither the configured owner nor the configured operator
PASS  contract not paused                         unpaused
PASS  contract owner matches OWNER_ADDRESS        0xbdf5cC5F73e81E5BE2d495f04BAc1A864372407a
PASS  contract operator matches OPERATOR_ADDRESS  0x7e0E77002DDb8482707086F9e3d97c8F9cd1350f
FAIL  signer is the contract operator             the signing key is 0xB2B33E9464c060aF8e6B95eaF77FE3954e7E13A0, but operator() is 0x7e0E77002DDb8482707086F9e3d97c8F9cd1350f — every send would revert NotOperator
FAIL  keeper authorised                           signer 0xB2B33E9464c060aF8e6B95eaF77FE3954e7E13A0 is neither owner 0xbdf5cC5F73e81E5BE2d495f04BAc1A864372407a nor operator 0x7e0E77002DDb8482707086F9e3d97c8F9cd1350f
PASS  owner separated from keeper                 owner 0xbdf5cC5F73e81E5BE2d495f04BAc1A864372407a, keeper 0xB2B33E9464c060aF8e6B95eaF77FE3954e7E13A0
PASS  per-trade cap is $5,000,000                 maxDebtToCoverUsd 5000000 <= 5000000
PASS  daily repayment cap is $25,000,000          maxDailyRepayUsd 25000000 <= 25000000
PASS  gas price ceiling is 50 gwei                maxGasPriceGwei 50 <= 50
PASS  tip ceiling is 15 gwei                      maxPriorityFeeGwei 15 <= 15
PASS  contract code present                       7678 bytecode bytes at 0xeD36Fb8eb38804bf3E9685aeEc9190E36BDeC0Fa
PASS  constructor values match the deploy record  owner 0xbdf5cC5F73e81E5BE2d495f04BAc1A864372407a, operator 0x7e0E77002DDb8482707086F9e3d97c8F9cd1350f, vault 0xBA12222222228d8Ba445958a75a0704d566BF2C8, pool 0x87870Bca3F3fD6335C3F4ce8392D69350B4fA4E2, router 0x68b3465833fb72A70ecDF485E0e4C7bD8665Fc45, oracle 0x54586bE62E3c3580375aE3723C145253060Ca0C2, floor 10 bps (keeper default 1 bps, chain value adopted)
PASS  owner can pay for a pause                   0.000182879385719561 ETH at 0xbdf5cC5F73e81E5BE2d495f04BAc1A864372407a
PASS  operator can pay for gas                    0.00688166998509984 ETH at 0x7e0E77002DDb8482707086F9e3d97c8F9cd1350f
PASS  liquidate estimateGas from the operator     revert from the protocol step (execution reverted), not an authorisation refusal — the operator reaches liquidate
PASS  a stranger is refused by liquidate          NotOperator for 0x000000000000000000000000000000000000dEaD
PASS  cold deploy key removed                     DEPLOY_KEY is absent — no cold key in the keeper environment
PASS  contract wiring                             vault 0xBA12222222228d8Ba445958a75a0704d566BF2C8, pool 0x87870Bca3F3fD6335C3F4ce8392D69350B4fA4E2, router 0x68b3465833fb72A70ecDF485E0e4C7bD8665Fc45
PASS  dry run by default                          DRY_RUN=true
PASS  gas limit covers measured liquidations      2500000 gas vs 2,093,919 measured median

not ready: fix the FAIL lines above. This script never signs or sends.
the whole gate again, one command: `npm run ready`.
READINESS: FAIL 35/40 (policy a9214d25a13e)
```

The stranger address `0x000000000000000000000000000000000000dEaD` in the
`a stranger is refused by liquidate` line is the preflight probe: an example
address, not our address.

Count: **35 PASS, 5 FAIL, 0 SKIP.** The `WARN` line is not one of the 40 checks.

Two other prints of the same result:

- `RPC_URL=https://ethereum-rpc.publicnode.com node scripts/mainnet-status.mjs`
  exit `0`: block 26,678,011 read at 09:58:37 UTC, `owner` and `operator` as
  above, owner funding target 0 wei, `owner shortfall 0 wei`, and
  `readiness: FAIL 35/40 — pass 35, fail 5 — failing rows: signer key, keeper
  funded, roles configured, signer is the contract operator, keeper
  authorised` read at 09:58:39 UTC.
- `npm run ready` exit `1` (09:58 UTC): `keys:check` fails `signer`, `roles`
  and `FLASH_LIQUIDATOR` for the same wrong signer and ends with
  `3 key problem(s).`; RPC chain 1 answered in 185 ms, the Etherscan API key
  was accepted, the ntfy test message returned HTTP 200, and the deployment
  key check was SKIP.

## 2. The five failing rows and who clears them

All five come from one cause: the only signing key in the cloud workspace is
the old operator `0xB2B3…13A0`, not the on-chain operator `0x7e0E…350f`. That
key is a secret that lives only on Chenzo's phone.

| Row | Printed reason | Who clears it |
| --- | --- | --- |
| `signer key` | The keeper key resolves to `0xB2B3E9464c060aF8e6B95eaF77FE3954e7E13A0`, but `OPERATOR_ADDRESS` is `0x7e0E77002DDb8482707086F9e3d97c8F9cd1350f`; signing as an address the operator role does not hold would revert every `liquidate` call | Chenzo only: phone secret (load the key for `0x7e0E…350f`) |
| `keeper funded` | cannot check without a signer | Chenzo only: follows from `signer key`; the real operator already holds `0.00688166998509984` ETH, above the `0.005` ETH floor |
| `roles configured` | signer `0xB2B3…13A0` is neither the configured owner nor the configured operator | Chenzo only: follows from `signer key` |
| `signer is the contract operator` | the signing key is `0xB2B3E9464c060aF8e6B95eaF77FE3954e7E13A0`, but `operator()` is `0x7e0E77002DDb8482707086F9e3d97c8F9cd1350f`; every send would revert `NotOperator` | Chenzo only: follows from `signer key` |
| `keeper authorised` | signer `0xB2B3…13A0` is neither owner `0xbdf5…407a` nor operator `0x7e0E…350f` | Chenzo only: follows from `signer key` |

There is no code or config change in this repository that clears any of the
five. When the phone loads the operator key for `0x7e0E…350f`, the same row
rules give five PASS lines: `signer key` resolves and equals
`OPERATOR_ADDRESS`; `keeper funded` reads `0.00688166998509984` ETH against
the `0.005` ETH floor; `roles configured`, `signer is the contract operator`
and `keeper authorised` all compare equal; `owner separated from keeper` stays
PASS because the owner `0xbdf5…407a` is a different address.

Other findings from the same run, none of them a readiness FAIL row:

- `WARN keeper webhook`: `KEEPER_WEBHOOK_URL` / `KEEPER_WEBHOOK_TOKEN` (or
  `RELAY_KEEPER_TOKEN`) are missing in the cloud workspace. The phone finish
  script prompts for the relay token and stores it. This is a warning and not
  one of the 40 checks.
- `CHAIN_ID=1 RPC_URL=https://ethereum-rpc.publicnode.com OWNER_ADDRESS=… OPERATOR_ADDRESS=… npm run allow:paths -- --check`
  exit `1` at 10:01 UTC: `16 valid on ethereum, 1 dropped` (`USDbC → WETH,
  0.05%` has no mainnet reserve), `allowlist now: 15 allowed, 1 pending`,
  `pending  weETH → WETH, 0.05%`, `on-chain readback: 15/16 paths allowed`.
  This is not a start blocker: with the default `WEETH_DEEPER_POOL` off the
  keeper builds only the 15 active paths and all 15 are allowed. The pending
  path is the off-by-default deeper pool and is an optional owner transaction.

## 3. Code fix: a contract-defined refusal must fail the estimate row

- **Defect.** `classifyLiquidateRevert` in `src/readiness.ts` returns `contract`
  for any revert selector in `LIQUIDATOR_ERRORS` other than `NotOperator`,
  `Paused` and `DeadlineExpired`. `operatorEstimateRow` had no `contract`
  branch and fell through to PASS "revert from the protocol step". The new
  source adds on-chain gates that revert with such selectors: `GasCapUnset()`,
  `GasPriceAboveCap(uint256,uint256)`, `CapUnset(address)` and
  `AboveTradeCap(uint256,uint256)`. With the new contract deployed, a dry call
  stopped by an unset cap would have printed PASS while every send reverted.
- **Fix.** `operatorEstimateRow` now returns `ok: false` for `kind ===
  'contract'` with the line `the contract refused the call with <ErrorName>
  (<message>) — liquidations stay blocked until this contract gate is
  cleared`. Protocol reverts still pass. The live old contract is unchanged by
  this: its dry call reverts with Aave `HealthFactorNotBelowThreshold()`
  (`0x930bb771`), an unknown-to-the-liquidator selector, so the row still
  classifies it `protocol` and prints PASS today.
- **Tests added.** `tests/readiness-checks.test.ts` (check 35: all four new cap
  signatures fail and the detail names the error) and `tests/readiness-gates.test.ts`
  (`GasCapUnset()` fails the estimate row).
- **Red proof** (2026-12-21 10:10 UTC): `node --import tsx --test
  tests/readiness-checks.test.ts tests/readiness-gates.test.ts` exit `1`,
  tests 73, pass 71, fail 2:
  `AssertionError [ERR_ASSERTION]: GasCapUnset() must fail the estimate row`
  and `AssertionError [ERR_ASSERTION]: a contract cap refusal must fail the
  estimate row` (log `/tmp/red-estimate.log`).
- **Green rerun** (2026-12-21 10:11 UTC): same command exit `0`, tests 73,
  pass 73, fail 0 (log `/tmp/green-estimate.log`). Row 214 in
  [TEST-RED-PROOFS.md](../TEST-RED-PROOFS.md).
- **Checks and post-fix read.** `npm run verify` exit `0` (unit suite 1990
  tests, 1990 pass, 0 fail; relay 15 pass; contract 16 pass; `test:red`
  passed; `check:spec` OK; integrity drift 0). After the fix, `preflight` at
  2026-12-21 10:22 UTC exit `1` again printed 35 PASS and the same five FAIL
  rows, and `status:mainnet` exit `0` at 10:22:48 UTC read block 26,678,133
  with `readiness: FAIL 35/40` (10:22:51 UTC): the live old contract still
  reverts with a protocol error, so the fix changes nothing until a new
  contract is deployed.

## 4. On-chain state (read only, 2026-12-21)

Contract `0xeD36Fb8eb38804bf3E9685aeEc9190E36BDeC0Fa` on chain 1, read through
`https://ethereum-rpc.publicnode.com` at blocks 26,678,011 to 26,678,062.

| Item | Value | Read |
| --- | --- | --- |
| Runtime code | 7,678 bytes, `keccak256` `0xd27317611a102d5648e88f5ec59dbea449801357da64578054a886452adcda47` | 10:08:32 UTC |
| `paused()` | `false` | block 26,678,061 |
| `owner()` | `0xbdf5cC5F73e81E5BE2d495f04BAc1A864372407a` | block 26,678,061 |
| `operator()` | `0x7e0E77002DDb8482707086F9e3d97c8F9cd1350f` | block 26,678,061 |
| Operator ETH / nonce; owner ETH | `0.00688166998509984` ETH, nonce 2; `0.000182879385719561` ETH | 09:58:37 UTC |
| `minProfitBps()` | `10` (profit floor on chain is 10 bps of the debt covered) | block 26,678,061 |
| `pending()` | zero address (`0x0000000000000000000000000000000000000000`) | block 26,678,061 |
| `vault()` / `pool()` / `router()` / `oracle()` | `0xBA12222222228d8Ba445958a75a0704d566BF2C8` / `0x87870Bca3F3fD6335C3F4ce8392D69350B4fA4E2` / `0x68b3465833fb72A70ecDF485E0e4C7bD8665Fc45` / `0x54586bE62E3c3580375aE3723C145253060Ca0C2` | block 26,678,061 |
| `swapTargetAllowed(router)` | `true` | block 26,678,061 |
| Swap path allowlist | 15 of the 16 built mainnet paths allowed; pending `weETH → WETH, 0.05%` (deeper pool, off by default) | 10:01 UTC |
| Profit recipient | the immutable `owner()` `0xbdf5cC5F73e81E5BE2d495f04BAc1A864372407a`; the live `_settle` path transfers profit to `owner` and to no other address | live source, `/tmp/deployed-source.sol` line 385 |
| On-chain caps on the live contract | `minProfitBps` 10 plus the owner allowlists (paths, swap targets, operator, pause); there is **no** on-chain `maxLoan` or `maxGasPrice` on the live code | probes at block 26,678,061 to 26,678,062 |
| Off-chain policy caps (rows 27 to 30) | per-trade `$5,000,000`; daily repay `$25,000,000`; gas price `50` gwei; tip `15` gwei; all PASS | 09:57 UTC |
| Admin functions on the live contract | `setOperator`, `setPaused`, `setMinProfitBps`, `setPathAllowed`, `setSwapTarget`, `rescueToken` exist; a stranger call reverts `NotOwner` (`0x30cd7471`) | block 26,678,061 |

Calls to `maxGasPrice()`, `maxLoan(asset)`, `setMaxLoan`, `setMaxGasPrice`,
`rescueETH` and `emitLiquidated` on the live contract revert with empty data:
the live contract does not have them.

`0x0000000000000000000000000000000000000000` above is the zero address: an
example address, not our address.

## 5. Live contract vs the new source in this tree

- The live contract matches `docs/verification/flash-liquidator.standard-input.json`,
  which is the source of git commit `d50f872` (2026-12-11). A scratch copy of
  `docs/verification/check-source.mjs` with only the on-disk equality line
  removed printed `SOURCE MATCHES LIVE CONTRACT`: runtime 7,678 bytes, hash
  `0xd273…a47`, creation transaction
  `0x8b68b9307ff511e39e0b63005c62fc49baa5706b8d6f08dcd6e9d8a74a982433`, block
  26,624,213, and the immutables vault, pool, router, oracle and owner match.
- The unmodified `node docs/verification/check-source.mjs` exits `1` today:
  `SOURCE CHECK FAILED: docs/verification/flash-liquidator.standard-input.json
  source does not equal contracts/FlashLiquidator.sol on disk`. The standard
  input stays as the live source; it must not be overwritten with the new
  source.
- The new source at HEAD compiles to a larger contract:

| Contract | Runtime bytes | Initcode bytes | Functions |
| --- | --- | --- | --- |
| Live `FlashLiquidator` (`d50f872`) | 7,678 | — | 19 |
| New `FlashLiquidator` (HEAD) | 9,266 | 10,010 | 25 |
| `RouteCallbacks` (new, not deployed) | 15,761 | 16,751 | 57 |
| `RouteExecutor` (new, not deployed) | 21,026 | 39,013 | 70 |

The live contract lacks the new on-chain caps, `rescueETH`, the self-only
`emitLiquidated` event relay, the EIP-1153 transient reentrancy lock, the eight
new errors (`NotSelf`, `Reentrancy`, `CapUnset`, `AboveTradeCap`, `GasCapUnset`,
`GasPriceAboveCap`, `EthTransferFailed`, `NothingToRescue`) and the two new
events (`MaxLoanChanged`, `MaxGasPriceChanged`). `RouteExecutor` and
`RouteCallbacks` have no deployment on chain 1 and no address in the spec.

## 6. What a deploy of the new source would change (not done)

A deploy is Chenzo's decision and has not run. It would change:

1. **A new `FlashLiquidator` address** (no proxy). Same constructor pattern:
   owner, operator, vault, pool, router, oracle and the floor. The old
   contract stays on chain at `0xeD36Fb8eb38804bf3E9685aeEc9190E36BDeC0Fa`.
2. **Two new on-chain caps that start at zero.** `maxGasPrice` is unset until
   the owner calls `setMaxGasPrice`, and every `liquidate` reverts
   `GasCapUnset()` until then. `maxLoan[debtAsset]` is zero until the owner
   calls `setMaxLoan` for each debt asset, and `liquidate` reverts
   `CapUnset(asset)` until then. After that `GasPriceAboveCap` and
   `AboveTradeCap` enforce the caps on chain.
3. **New code on the contract:** `maxLoan`, `maxGasPrice`, `setMaxLoan`,
   `setMaxGasPrice`, `rescueETH` (owner-only forced-ETH rescue), self-only
   `emitLiquidated`, the transient reentrancy lock on `liquidate`,
   `rescueToken` and `rescueETH`, the eight errors and two events above.
4. **Allowlists reset.** The deploy seeds the router as an allowed swap target
   and zero swap paths, so the owner must re-run the path step for the 16 built
   mainnet paths before the keeper can swap.
5. **18-lender route contracts.** `RouteExecutor` and `RouteCallbacks` deploy
   separately and need their own owner setup (`setMaxLoan`, `setAllowedPool`,
   `setAllowedV4Pool`, `setV2Fee`). The keeper's send path today calls
   `FlashLiquidator.liquidate` only.
6. **Repo follow-up after a deploy:** update the chain 1 `flashLiquidator` in
   `src/chains.ts` and the constants that follow it, regenerate the spec and
   generated docs, verify the new source on Etherscan, and run the readiness
   check again.

## 7. What Chenzo must do

Each command is one line on the phone.

1. Load the operator key for `0x7e0E…350f` at the hidden prompt, run readiness
   and start the keeper live. No funding transaction is sent: the operator
   holds `0.00688166998509984` ETH, above the `0.005` ETH floor.
   Machine: PHONE (Termux)

   ```bash
   cd "$HOME/aave-keeper-base" && git pull --ff-only && LIVE=1 RPC_URL=https://ethereum-rpc.publicnode.com bash deploy/termux/finish-mainnet.sh && npm run keeper:alive
   ```

2. Read the status and expect `READINESS: PASS 40/40`.
   Machine: PHONE (Termux)

   ```bash
   cd "$HOME/aave-keeper-base" && RPC_URL=https://ethereum-rpc.publicnode.com npm run status:mainnet
   ```

3. Optional, only on his yes (owner transaction): allow the deeper
   `weETH → WETH, 0.05%` path if he wants to turn on `WEETH_DEEPER_POOL`.
   Machine: PHONE (Termux)

   ```bash
   cd "$HOME/aave-keeper-base" && keeper allow-paths
   ```

4. Optional, only on his yes (owner transaction): lower the on-chain floor
   from 10 bps to the 1 bps target. Machine: PHONE (Termux)

   ```bash
   cd "$HOME/aave-keeper-base" && CHAIN_ID=1 RPC_URL=https://ethereum-rpc.publicnode.com npm run set:min-profit-bps -- --confirm
   ```

5. The deploy of the new source (section 6) waits for his explicit yes. No
   deploy command has run.
