# Readiness blockers: who clears the 5 failing rows

[← docs map](INDEX.md)

Read-only map of the 5 failing rows in the readiness gate. The gate sits at
35 of 40, and these 5 rows block the first real liquidation. No key, secret,
phone command or transaction was used for this read.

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
PASS  a stranger is refused by liquidate          NotOperator for 0x000000000000000000000000000000000000dEaD
PASS  cold deploy key removed                     DEPLOY_KEY is absent — no cold key in the keeper environment
PASS  contract wiring                             vault 0xBA12222222228d8Ba445958a75a0704d566BF2C8, pool 0x87870Bca3F3fD6335C3F4ce8392D69350B4fA4E2, router 0x68b3465833fb72A70ecDF485E0e4C7bD8665Fc45
PASS  dry run by default                          DRY_RUN=true
PASS  gas limit covers measured liquidations      2500000 gas vs 2,093,919 measured median

not ready: fix the FAIL lines above. This script never signs or sends.
the whole gate again, one command: `npm run ready`.
READINESS: FAIL 35/40 (policy a9214d25a13e)
```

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
