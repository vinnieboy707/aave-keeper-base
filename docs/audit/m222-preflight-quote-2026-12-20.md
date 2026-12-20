# m222 preflight quote check (2026-12-20)

[← docs map](../INDEX.md)

Read-only check for Chenzo. A fresh clone of `main` ran the real preflight
with no signer set. No key, secret, phone command, transaction or money was
used. Only this file and its `docs/INDEX.md` row were added to the repository.

All California times are America/Los_Angeles (PST, UTC-8 on this date).

## 1. Method and sources

- Fresh clone: `aave-keeper-base` branch `main` at commit
  `8ebb0a43ab0cce998fac4989ea3b30802b3dfb4c`
  (`docs: record m220 finish script key safety review (a-f)`), cloned into
  `/tmp/m222-scratch.Hj8VSN/repo` on 2026-12-20. `git status --short` was
  empty after the clone.
- Dependencies: `npm ci --no-audit --no-fund` exited 0.
- Contract artifact: `npm run compile:contract` exited 0 in the scratch clone
  only, so `contracts/build` existed for the artifact check. No tracked file
  changed.
- Preflight command, run from the scratch clone root with no signer variables
  in the environment:

  ```bash
  env -i PATH="$PATH" HOME="$HOME" CHAIN_ID=1 RPC_URL=https://ethereum-rpc.publicnode.com DRY_RUN=true OWNER_ADDRESS=0xbdf5cC5F73e81E5BE2d495f04BAc1A864372407a OPERATOR_ADDRESS=0x7e0E77002DDb8482707086F9e3d97c8F9cd1350f ALERT_NTFY_URL=https://ntfy.sh ALERT_NTFY_TOPIC=chenzo-keeper-7f3a91bd npm run preflight
  ```

  `PRIVATE_KEY`, `KEYSTORE_FILE`, `KEYSTORE_PASSWORD`, `DEPLOY_KEY` and the
  webhook variables were unset. The fresh clone had no `.env` file.
- Run window: 2026-12-20 05:21:08 to 05:21:10 PST (13:21:08 to 13:21:10 UTC).
  Exit code: `1`.
- Output file: `/tmp/m222-preflight-output.log`, 49 lines, SHA-256
  `83b2ace82785d79b9c2366b1edc48a9a0d3f7baaac15087426a7af0a3833bfba`.
  Node v24.22.1 (`node --version`).
- Source hashes at this run, from `sha256sum` in the scratch clone:
  - `scripts/preflight.ts`:
    `1f67b6cd0f1fa1b2508972dd7ca754df67db769506707ac8fea14d7e4b367338`.
  - `src/readiness.ts`:
    `b8ff4694b74248b80a11a5364975e82e75c056c122d8dffe35723c494cf2d35f`.
  - `src/signer.ts` source names: `PRIVATE_KEY` at line 120 and `KEYSTORE` at
    line 112.
  - `docs/READINESS-BLOCKERS.md`:
    `379aa7db6db63eb019bcf5b2c3a29413c799fb5c7171e873304250a0c801e020`.
- The clean clone has no audit log yet, so its `audit chain intact` line says
  `no audit log yet` where the old workspace read in
  `docs/READINESS-BLOCKERS.md` shows `161 line(s), hash-linked`. This does not
  change any of the five failing rows or the 35/40 summary.

## 2. Full preflight output

```text

> aave-keeper-base@0.3.0 preflight
> tsx scripts/preflight.ts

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
PASS  audit chain intact                          no audit log yet — the keeper writes the first line on its first decision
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

## 3. Summary line

```text
READINESS: FAIL 35/40 (policy a9214d25a13e)
```

Count: 35 PASS, 5 FAIL, 0 SKIP. The warning is not one of the 40 checks.

## 4. The five pairs

The no-signer run prints a FAIL line for each row. It cannot print a PASS line
for these rows, because no signer is set. Each pair below uses two checks:

- The printed FAIL line matches the `Measured value now` line in
  `docs/READINESS-BLOCKERS.md`. The terminal pads row names to a fixed width;
  only that alignment padding is ignored in the comparison.
- The doc's `What passing looks like` line matches the row text in
  `src/readiness.ts` and the live values from this run. This is source proof,
  not a printed PASS line.

### Pair 1: `signer key`

Failing line, exactly as printed:

```text
FAIL  signer key                                  no signing source: set KEYSTORE_FILE + password (preferred) or PRIVATE_KEY
```

`docs/READINESS-BLOCKERS.md` "What passing looks like":

`PASS  signer key  loaded from PRIVATE_KEY, address 0x7e0E77002DDb8482707086F9e3d97c8F9cd1350f` (a keystore load prints `loaded from KEYSTORE, address ...`)

Verdict: **MATCH**. `signerKeyRow` at `src/readiness.ts:626` builds
`loaded from ${source}, address ${address}`. `signerPlan` at `src/signer.ts`
sets the keeper source to `PRIVATE_KEY` at line 120 and `KEYSTORE` at line 112.
The operator address is `0x7e0E77002DDb8482707086F9e3d97c8F9cd1350f`.

### Pair 2: `keeper funded`

Failing line, exactly as printed:

```text
FAIL  keeper funded                               cannot check without a signer
```

`docs/READINESS-BLOCKERS.md` "What passing looks like":

`PASS  keeper funded  0.00688166998509984 ETH on ethereum (floor 0.005 ETH)`

Verdict: **MATCH**. `keeperFundedRow` at `src/readiness.ts:278` builds
`${balance} ETH on ${chainName} (floor ${floor} ETH)`. `preflight.ts` passes
`entry.name`, which is `ethereum` at `src/chains.ts:154`. This run measured
operator balance `0.00688166998509984 ETH` and the floor is `0.005 ETH`.

### Pair 3: `signer is the contract operator`

Failing line, exactly as printed:

```text
FAIL  signer is the contract operator             no signer
```

`docs/READINESS-BLOCKERS.md` "What passing looks like":

`PASS  signer is the contract operator  operator() = 0x7e0E77002DDb8482707086F9e3d97c8F9cd1350f, the signing key`

Verdict: **MATCH**. `signerIsOperatorRow` at `src/readiness.ts:739` builds
`operator() = ${operator}, the signing key`. This run read the on-chain
operator as `0x7e0E77002DDb8482707086F9e3d97c8F9cd1350f`.

### Pair 4: `keeper authorised`

Failing line, exactly as printed:

```text
FAIL  keeper authorised                           no signer
```

`docs/READINESS-BLOCKERS.md` "What passing looks like":

`PASS  keeper authorised  signer is the operator 0x7e0E77002DDb8482707086F9e3d97c8F9cd1350f`

Verdict: **MATCH**. `keeperAuthorisedRow` at `src/readiness.ts:753` builds
`signer is the operator ${operator}`. This run read the on-chain operator as
`0x7e0E77002DDb8482707086F9e3d97c8F9cd1350f`.

### Pair 5: `owner separated from keeper`

Failing line, exactly as printed:

```text
FAIL  owner separated from keeper                 owner 0xbdf5cC5F73e81E5BE2d495f04BAc1A864372407a, keeper none
```

`docs/READINESS-BLOCKERS.md` "What passing looks like":

`PASS  owner separated from keeper  owner 0xbdf5cC5F73e81E5BE2d495f04BAc1A864372407a, keeper 0x7e0E77002DDb8482707086F9e3d97c8F9cd1350f`

Verdict: **MATCH**. `ownerSeparatedRow` at `src/readiness.ts:774` builds
`owner ${owner}, keeper ${signer ?? 'none'}`. This run read the owner as
`0xbdf5cC5F73e81E5BE2d495f04BAc1A864372407a` and the operator as
`0x7e0E77002DDb8482707086F9e3d97c8F9cd1350f`.

### Five-pair result

| Pair | Row | Verdict |
| --- | --- | --- |
| 1 | `signer key` | **MATCH** |
| 2 | `keeper funded` | **MATCH** |
| 3 | `signer is the contract operator` | **MATCH** |
| 4 | `keeper authorised` | **MATCH** |
| 5 | `owner separated from keeper` | **MATCH** |

Five MATCH, 0 MISMATCH. No doc or code replacement text is needed for these
five rows.

Limit: this run did not print a PASS line for these rows. The PASS text is
checked against the source row builders and the live values from this run. To
see the PASS lines printed, Chenzo must load the operator key on the phone and
run the post-key checks in `docs/READINESS-BLOCKERS.md`.
