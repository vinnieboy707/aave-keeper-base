# Readiness blockers: who clears the 5 failing rows

[← docs map](INDEX.md)

Read-only map of the 5 failing rows in the readiness gate. The gate sits at
35 of 40, and these 5 rows block the first real liquidation. No key, secret,
phone command or transaction was used for this read.

A fresh read on 2026-12-21 at 09:57 UTC (policy `a9214d25a13e`, commit
`2b4ff5d`) again returned `READINESS: FAIL 35/40` (exit 1), this time with the
wrong-key variant: the cloud workspace held the old operator `0xB2B3…13A0` as
its signing key, so the five fails were `signer key`, `keeper funded`, `roles
configured`, `signer is the contract operator` and `keeper authorised`. The
cause and the fix are the same single phone step below: load the operator key
for `0x7e0E77002DDb8482707086F9e3d97c8F9cd1350f`. All other rows passed; the
operator holds `0.00688166998509984` ETH. Full output, chain state, the
live-source gap and the estimate-row cap fix are in
[audit/mainnet-readiness-2026-12-21.md](audit/mainnet-readiness-2026-12-21.md).

Source of the live values: `scripts/preflight.ts` from the workspace at commit
`2d47523`, run with `CHAIN_ID=1`, `RPC_URL=https://ethereum-rpc.publicnode.com`,
`DRY_RUN=true`, the baked mainnet owner, operator and alert settings from
`mainnetPreflightEnv` in `src/finish-plan.mjs`, and all secret variables unset
with `env -i`. Read window: 2026-12-20 03:24:29 to 03:24:31 PST
(11:24:29 to 11:24:31 UTC). Exit code: `1`.

Every single command in this map has a 5 minute limit. If a command has not
finished in 5 minutes, press Ctrl+C and read the output before trying again.

## Real readiness output

```text
WARN  keeper webhook  KEEPER_WEBHOOK_URL or KEEPER_WEBHOOK_TOKEN is missing — alerts will not reach the phone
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
PASS  audit chain intact                          161 line(s), hash-linked
PASS  contract artifact                           8380 bytecode bytes
PASS  payout event in ABI                         Liquidated event present
PASS  keeper ABI matches the compiled artifact    19 artifact functions, every one in the keeper ABI
PASS  chain is ethereum mainnet                   chain 1, configured 1
FAIL  signer key                                  no signing source: set KEYSTORE_FILE + password (preferred) or PRIVATE_KEY
FAIL  keeper funded                               cannot check without a signer
PASS  flash liquidator configured                 0xeD36Fb8eb38804bf3E9685aeEc9190E36BDeC0Fa (from the chain entry in src/chains.ts)
PASS  roles configured                            owner 0xbdf5cC5F73e81E5BE2d495f04BAc1A864372407a, operator 0x7e0E77002DDb8482707086F9e3d97c8F9cd1350f
PASS  contract not paused                         unpaused
PASS  contract owner matches OWNER_ADDRESS        0xbdf5cC5F73e81E5BE2d495f04BAc1A864372407a
PASS  contract operator matches OPERATOR_ADDRESS  0x7e0E77002DDb8482707086F9e3d97c8F9cd1350f
FAIL  signer is the contract operator             no signer
FAIL  keeper authorised                           no signer
FAIL  owner separated from keeper                 owner 0xbdf5cC5F73e81E5BE2d495f04BAc1A864372407a, keeper none
PASS  per-trade cap is $5,000,000                 maxDebtToCoverUsd 5000000 <= 5000000
PASS  daily repayment cap is $25,000,000          maxDailyRepayUsd 25000000 <= 25000000
PASS  gas price ceiling is 50 gwei                maxGasPriceGwei 50 <= 50
PASS  tip ceiling is 15 gwei                      maxPriorityFeeGwei 15 <= 15
PASS  contract code present                       7678 bytecode bytes at 0xeD36Fb8eb38804bf3E9685aeEc9190E36BDeC0Fa
PASS  constructor values match the deploy record  owner 0xbdf5cC5F73e81E5BE2d495f04BAc1A864372407a, operator 0x7e0E77002DDb8482707086F9e3d97c8F9cd1350f, vault 0xBA12222222228d8Ba445958a75a0704d566BF2C8, pool 0x87870Bca3F3fD6335C3F4ce8392D69350B4fA4E2, router 0x68b3465833fb72A70ecDF485E0e4C7bD8665Fc45, oracle 0x54586bE62E3c3580375aE3723C145253060Ca0C2, floor 10 bps (keeper default 1 bps, chain value adopted)
PASS  owner can pay for a pause                   0.000182879385719561 ETH at 0xbdf5cC5F73e81E5BE2d495f04BAc1A864372407a
PASS  operator can pay for gas                    0.00688166998509984 ETH at 0x7e0E77002DDb8482707086F9e3d97c8F9cd1350f
PASS  liquidate estimateGas from the operator     revert from the protocol step (execution reverted), not an authorisation refusal — the operator reaches liquidate
PASS  a stranger is refused by liquidate          NotOperator for the burn address 0x0000…dEaD
PASS  cold deploy key removed                     DEPLOY_KEY is absent — no cold key in the keeper environment
PASS  contract wiring                             vault 0xBA12222222228d8Ba445958a75a0704d566BF2C8, pool 0x87870Bca3F3fD6335C3F4ce8392D69350B4fA4E2, router 0x68b3465833fb72A70ecDF485E0e4C7bD8665Fc45
PASS  dry run by default                          DRY_RUN=true
PASS  gas limit covers measured liquidations      2500000 gas vs 2,500,000 policy ceiling; measured medians 1,140,000 (4,081 receipts, 2026-12-07) and 823,671 (n=9, 2026-12-21)

not ready: fix the FAIL lines above. This script never signs or sends.
the whole gate again, one command: `npm run ready`.
READINESS: FAIL 35/40 (policy a9214d25a13e)
```

The stranger address `0x000000000000000000000000000000000000dEaD` in the line `a stranger is refused by liquidate` is an example address, not ours. The
readiness check calls `liquidate` from it with no key to prove the contract
refuses a stranger with `NotOperator`. It is not a keeper key, contract or
dependency, so it is not in `spec/keeper.spec.json`.

The warning `WARN  keeper webhook` is not one of the 40 checks. The summary is
35 PASS, 5 FAIL and 0 SKIP.

## The 5 failing rows and who clears each one

The owner labels mean:

- `CHENZO`: he must do or give something only he can provide.
- `PHONE`: a step on `vdizzle` in Termux.
- `AGENT`: a fix in code in this repository.

| Failing row | Measured value now | What passing looks like | Who clears it | One action that clears it, and machine |
| --- | --- | --- | --- | --- |
| `signer key` | `FAIL  signer key  no signing source: set KEYSTORE_FILE + password (preferred) or PRIVATE_KEY` | `PASS  signer key  loaded from PRIVATE_KEY, address 0x7e0E77002DDb8482707086F9e3d97c8F9cd1350f` (a keystore load prints `loaded from KEYSTORE, address ...`) | **CHENZO** | Give the operator private key for `0x7e0E77002DDb8482707086F9e3d97c8F9cd1350f` at the hidden key prompt on the phone, never in chat or a repo file. Machine: **PHONE**. |
| `keeper funded` | `FAIL  keeper funded  cannot check without a signer`; the same run measured operator balance `0.00688166998509984 ETH` | `PASS  keeper funded  0.00688166998509984 ETH on ethereum (floor 0.005 ETH)` | **PHONE** | Load the operator key with the one-line finish command on the phone; preflight then reads the operator balance and passes. Machine: **PHONE**. |
| `signer is the contract operator` | `FAIL  signer is the contract operator  no signer` | `PASS  signer is the contract operator  operator() = 0x7e0E77002DDb8482707086F9e3d97c8F9cd1350f, the signing key` | **PHONE** | Load the operator key with the one-line finish command on the phone; the loaded signer address becomes the on-chain operator. Machine: **PHONE**. |
| `keeper authorised` | `FAIL  keeper authorised  no signer` | `PASS  keeper authorised  signer is the operator 0x7e0E77002DDb8482707086F9e3d97c8F9cd1350f` | **PHONE** | Load the operator key with the one-line finish command on the phone; the signer becomes the authorised operator. Machine: **PHONE**. |
| `owner separated from keeper` | `FAIL  owner separated from keeper  owner 0xbdf5cC5F73e81E5BE2d495f04BAc1A864372407a, keeper none` | `PASS  owner separated from keeper  owner 0xbdf5cC5F73e81E5BE2d495f04BAc1A864372407a, keeper 0x7e0E77002DDb8482707086F9e3d97c8F9cd1350f` | **PHONE** | Load the operator key with the one-line finish command on the phone; the keeper becomes `0x7e0E77002DDb8482707086F9e3d97c8F9cd1350f`, different from the owner. Machine: **PHONE**. |

Floor 0.005 ETH, operator balance at last read 0.00688166998509984 ETH at 2026-12-20 03:24 PT.

Count of failing rows by owner: **CHENZO 1**, **PHONE 4**, **AGENT 0**.

All 5 rows clear from one phone step after Chenzo gives the operator key. The
operator already holds `0.00688166998509984 ETH` (`6881669985099840` wei), above
the `0.005 ETH` (`5000000000000000` wei) floor. No owner funding transaction is
needed. The readiness code is correct, so no code fix is needed by the agent.

## The one-line command for the 4 PHONE rows

This is the line already in [PHONE-COMPLETE-STEPS.md](PHONE-COMPLETE-STEPS.md)
and [STATUS.md](STATUS.md). It asks for the operator key at the hidden prompt
only when no valid saved key exists, then runs the readiness check. Because the
operator is above the floor, it sends no funding and asks for no owner key.

Machine: PHONE (Termux)
```bash
cd "$HOME/aave-keeper-base" && git pull --ff-only && LIVE=1 RPC_URL=https://ethereum-rpc.publicnode.com bash deploy/termux/finish-mainnet.sh && npm run keeper:alive
```

Limit: 5 minutes for this one command. If it has not finished in 5 minutes,
press Ctrl+C and read the output.

## What to check after the key is loaded

Run these three read-only checks in order. None of them signs or sends.

1. Readiness is 40 of 40. Command: `cd "$HOME/aave-keeper-base" && keeper status`. Expected line: `readiness         : PASS 40/40 (policy a9214d25a13e)`.
2. The live gate is ready. Command: `cd "$HOME/aave-keeper-base" && keeper status`. Expected line: `live mode         : READY — readiness PASS 40/40 and the operator is funded (keeper live checks again before it starts)`. The same output shows `keeper process    : UP — pid <number>` while the keeper runs.
3. The keeper is alive and beating. Command: `cd "$HOME/aave-keeper-base" && npm run keeper:alive`. Expected line: `result            : ALIVE — keeper process pid <number> is up and the heartbeat is fresh (age <number> ms at or below threshold 120000 ms)`.

These are the same read-only commands named in
[PHONE-COMPLETE-STEPS.md](PHONE-COMPLETE-STEPS.md) Step 1 and in its liveness
section.

## Source of the row checks

- `signerKeyRow` in `src/readiness.ts:626`.
- `keeperFundedRow` in `src/readiness.ts:278`, called by `scripts/preflight.ts:305`
  after a signer loads.
- `signerIsOperatorRow`, `keeperAuthorisedRow` and `ownerSeparatedRow` in
  `src/readiness.ts:739`, `:753` and `:774`, called by `scripts/preflight.ts:429`
  to `:431`.

No real phone or laptop run was made for this document. No transaction was
signed or sent, and no secret was read or printed.

## Gas cover for mainnet flash-loan attempts (m221)

Read-only check of how many mainnet flash-loan attempts the operator wallet
`0x7e0E77002DDb8482707086F9e3d97c8F9cd1350f` can pay for with its
`0.00688166998509984 ETH`. No key, secret, phone command or transaction was
used. The reads below are direct JSON-RPC calls from the cloud workspace; the
clock is the workspace clock in UTC, shown here in PST (UTC-8). All times are
2026-12-20. This is a read, not a promise, and gas moves.

### Gas per attempt and the send-path model

- Gas per attempt is the configured gas limit, default `2500000` gas:
  `src/config.ts:750` — `gasLimit: BigInt(Math.max(200_000, Math.floor(num('GAS_LIMIT', 2_500_000)))),`.
- The flash send path sends that limit and charges the whole limit at the bid
  ceiling: `src/execute.ts:261` — `gas: cfg.gasLimit,`; `src/execute.ts:307` —
  `gasCostWei: cfg.gasLimit * priced.maxFeePerGas,`.
- The preflight row accepts that limit against the 2,500,000 policy ceiling and
  cites the measured medians: `src/readiness.ts` — `ok: gasLimit >= 2_500_000n`,
  detail `2500000 gas vs 2,500,000 policy ceiling; measured medians 1,140,000
  (4,081 receipts, 2026-12-07) and 823,671 (n=9, 2026-12-21)`.
- The quote path prices gas from `eth_gasPrice`: `src/market.ts:813` —
  `const priceWei = await this.client.getGasPrice();`; `src/market.ts:816` —
  `const gasUsd = (Number(this.cfg.gasLimit) * Number(priceWei) * ethUsd) / 1e18;`.
- The send path builds the fee ceiling in `src/keeper.ts:2378-2391`:
  `computeFeeBid` gets `gasLimit: cfg.gasLimit`, a fresh base fee
  (`reader.baseFeeWei()` at `src/market.ts:789-798`), `ethUsd`, the policy
  ceilings, `operatorBalanceWei` and `operatorReserveWei: cfg.minSignerEthWei`.
  Its worst-case USD cost is `src/gas-bid.ts:160` —
  `const worstCaseGasUsd = gasUsd(input.gasLimit, maxFeePerGas, input.ethUsd);`.
- The tip shelf comes from `eth_feeHistory` with `rewardPercentiles: [75]` over
  `SHELF_LOOKBACK_BLOCKS = 20` (`src/keeper.ts:2463-2472`, `src/tip-shelf.ts:38`);
  `shelfWei` is nearest-rank p75 (`src/tip-shelf.ts:98-105`). The operator tip
  floor is `PRIORITY_FEE_GWEI = 0.3` gwei (`src/config.ts:761`).

### Fresh mainnet reads

| Host | Call | Value | Read time (PT) |
| --- | --- | --- | --- |
| `https://ethereum-rpc.publicnode.com` | `eth_gasPrice` | 144,667,537 wei = 0.144667537 gwei | 05:16:53 |
| `https://rpc.flashbots.net` | `eth_gasPrice` | 144,666,320 wei = 0.144666320 gwei | 05:16:54 |
| `https://mainnet.gateway.tenderly.co` | `eth_gasPrice` | 144,667,537 wei = 0.144667537 gwei | 05:16:55 |
| `https://eth.drpc.org` | `eth_gasPrice` | FAILED — HTTP 403 Forbidden | 05:16:54 |
| publicnode and flashbots | `eth_feeHistory` (20 blocks, latest, `[75]`) | newest base fee 142,416,235 wei = 0.142416235 gwei; nearest-rank p75 of the 20 tips 150,000,000 wei = 0.15 gwei (min 14,776, max 405,800,235, median 117,876,692 wei); both hosts returned the same values | 05:16:53 to 05:16:54 |
| publicnode and tenderly | latest block 26,671,836, `baseFeePerGas` | 144,167,908 wei = 0.144167908 gwei | 05:17:48 |
| publicnode and flashbots | `eth_getBalance` of the operator | 6,881,669,985,099,840 wei = 0.00688166998509984 ETH | 05:16:53 and 05:16:55 |
| Aave oracle `0x54586bE62E3c3580375aE3723C145253060Ca0C2` on publicnode and tenderly | `getAssetPrice(WETH)` | 156,281,175,064 (8 decimals) = 1,562.81175064 USD per ETH | 05:17:48 |
| `https://api.coinbase.com/v2/prices/ETH-USD/spot` | spot ETH-USD (cross-check) | 1,565.28 USD per ETH | 05:17:48 |

The Aave oracle is the last source in the keeper's own price order
(`src/price-usd.ts`: coinmarketcap, cryptocompare, then the Aave oracle). The
two market sources need keys, so the oracle is the source the keeper uses with
no key. Coinbase is a cross-check only and is not a keeper source.

### Cost per attempt and attempts covered

Gas per attempt 2,500,000 gas. Today's gas price 144,667,537 wei per gas
(publicnode `eth_gasPrice`, 05:16:53 PST; flashbots 144,666,320 wei, 05:16:54
PST). ETH price 1,562.81175064 USD (Aave oracle, 05:17:48 PST). Balance
6,881,669,985,099,840 wei = 0.00688166998509984 ETH.

- Today (1x): 2,500,000 x 144,667,537 wei = 361,668,842,500 wei =
  0.0003616688425 ETH per attempt. In USD: 0.0003616688425 x 1,562.81175064 =
  0.5652 USD. Attempts: 6,881,669,985,099,840 / 361,668,842,500 = 19.03, so
  19 full attempts from the whole balance.
- 2x today's gas (289,335,074 wei = 0.289335074 gwei): 2,500,000 x
  289,335,074 = 723,337,685,000 wei = 0.000723337685 ETH = 1.1304 USD per
  attempt. Attempts: 6,881,669,985,099,840 / 723,337,685,000 = 9.51, so 9 full
  attempts.
- 5x today's gas (723,337,685 wei = 0.723337685 gwei): 2,500,000 x 723,337,685 =
  1,808,344,212,500 wei = 0.0018083442125 ETH = 2.8261 USD per attempt.
  Attempts: 6,881,669,985,099,840 / 1,808,344,212,500 = 3.81, so 3 full
  attempts.
- On the `eth_feeHistory` numbers (base fee 0.142416235 gwei + p75 tip 0.15 gwei
  = 0.292416235 gwei): 2,500,000 x 292,416,235 = 731,040,587,500 wei =
  0.0007310405875 ETH = 1.1425 USD per attempt, 9 full attempts.
- The send path also has a tip floor of 0.3 gwei (`PRIORITY_FEE_GWEI`, default
  from `src/config.ts:761`). At base fee 0.142416235 gwei + 0.3 gwei =
  0.442416235 gwei, one attempt costs 2,500,000 x 442,416,235 =
  1,106,040,587,500 wei = 0.0011060405875 ETH = 1.7285 USD, 6 full attempts.
- Balance after 10 attempts at today's `eth_gasPrice`: 6,881,669,985,099,840 -
  10 x 361,668,842,500 = 6,878,053,296,674,840 wei =
  0.00687805329667484 ETH. The keeper will not make 10 attempts at today's
  gas: it refuses the 6th bid (see the next section). At 2x, 10 attempts would
  cost 7,233,376,850,000 wei (more than the whole balance); at 5x, 10 attempts
  would cost 18,083,442,125,000 wei (more than the whole balance).

### The keeper's floor and reserve rules

- Floor: `MIN_SIGNER_ETH` default 0.005 ETH. `src/finish-plan.mjs:20` —
  `export const MIN_SIGNER_ETH_DEFAULT = '0.005';`; `src/config.ts:733` —
  `minSignerEthWei: parseEther(str('MIN_SIGNER_ETH', MIN_SIGNER_ETH_DEFAULT)),`.
  The `keeper funded` row passes at the floor and fails one wei below
  (`src/readiness.ts:278-284`).
- Reserve: the bid keeps `cfg.minSignerEthWei` back. `src/keeper.ts:2390` —
  `operatorReserveWei: cfg.minSignerEthWei,`. `src/gas-bid.ts:120-132`:

```text
const spendableWei = input.operatorBalanceWei > input.operatorReserveWei
  ? input.operatorBalanceWei - input.operatorReserveWei
  : 0n;
const balanceCapWei = input.gasLimit > 0n ? spendableWei / input.gasLimit : 0n;
if (balanceCapWei === 0n) {
  return {
    ok: false,
    rule: 'feeBudget',
    reason:
      `operator balance ${input.operatorBalanceWei} wei leaves no gas headroom above the ` +
      `${input.operatorReserveWei} wei reserve`,
  };
}
```

- Ceiling: `maxFeePerGas` is the least of the profit cap, the policy cap and the
  balance cap (`src/gas-bid.ts:139-141`). If it is at or below the base fee, the
  bid is refused with `feeCapBelowBaseFee` (`src/gas-bid.ts:142-149`).
- Refusal: when the balance is at or below the floor, the keeper logs
  `send REFUSED (balanceShort)` (`src/keeper.ts:2397-2400`). The pre-send gas
  check also requires the attempt cost plus the reserve
  (`src/bundle-preflight.ts:190-193`).
- Policy ceilings in `policy.json`: `maxGasPriceGwei` 50, `maxPriorityFeeGwei`
  15, `maxGasUsd` 300, `maxDailyGasUsd` 1000, `minProfitOverGasUsd` 0 (the
  positive floor is removed since m321; net after gas and swap cost must be above
  zero).

How much the keeper will spend: the operator holds 6,881,669,985,099,840 wei
and the floor is 5,000,000,000,000,000 wei, so the spendable balance is
1,881,669,985,099,840 wei = 0.00188166998509984 ETH (2.9407 USD at the oracle
price). Before it refuses it can spend at most that amount:

- At today's `eth_gasPrice`, 5 full attempts cost 5 x 361,668,842,500 =
  1,808,344,212,500 wei = 0.0018083442125 ETH, leaving
  5,073,325,772,599,840 wei = 0.00507332577259984 ETH. The 6th bid's balance
  cap is 73,325,772,599,840 / 2,500,000 = 29,330,309 wei per gas =
  0.029330309 gwei, below the base fee 0.142416235 gwei, so the bid is refused
  with `feeCapBelowBaseFee`. That is 5 full attempts, not 19: the other 14
  attempts the whole balance would buy are inside the 0.005 ETH reserve the
  keeper will not spend.
- At 2x gas, spendable covers 2 attempts (2 x 723,337,685,000 =
  1,446,675,370,000 wei = 0.00144667537 ETH). At 5x gas, spendable covers 1
  attempt (0.0018083442125 ETH), leaving 0.00507332577259984 ETH.
- Worst case per signed attempt: the balance cap sets `maxFeePerGas` to at most
  1,881,669,985,099,840 / 2,500,000 = 752,667,994 wei per gas = 0.752667994
  gwei. A fat trade that is not clamped by profit can be signed at that ceiling,
  and the worst-case charge 2,500,000 x 752,667,994 =
  1,881,669,985,000,000 wei = 0.001881669985 ETH is the whole spendable balance,
  leaving 5,000,000,000,099,840 wei = 0.00500000000009984 ETH. So at the
  balance-capped worst case one attempt uses all the headroom above the floor.

This is a read, not a promise, and gas moves.
