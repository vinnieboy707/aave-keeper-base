# Readiness gate proof — aave-keeper-base — 2026-12-19

[← docs map](../INDEX.md)

Tested base commit: `c6c2486b240c0676b41ec1f541fb76aaeadea186` on `main`
(source: `git rev-parse f1bf925^` in the fresh clone, read 2026-12-19
04:07:50 PST / 12:07:50 UTC). All times below are California time (PST, UTC-8
on this date) unless UTC is also named. This work was read-only: no transaction
was signed or sent, no money moved, and no private key or secret was read or
printed. Wallet, key and service variables were unset for every run.

## The guard added

`enforceCriticalReadiness(entries, facts)` in `src/readiness.ts` guards three
money-critical rows with raw facts that preflight reads itself:

- `signer key`: fails when no signing source loaded without error.
- `keeper funded`: fails when the loaded signer does not hold at least the
  `MIN_SIGNER_ETH` floor.
- `signer is the contract operator`: fails when the loaded signer address does
  not equal the on-chain `operator()` address.

The guard forces the named row to FAIL if a row claims PASS or SKIP while the
raw fact is false. It also adds a missing critical row as FAIL. `scripts/preflight.ts`
now prints and counts `guardedChecks`, so the printed rows and the verdict use
the guarded list.

The new test in `tests/readiness-gates.test.ts` builds all 40 named checks as
claimed PASS rows and sets each raw fact false in turn. It asserts that the
named row becomes FAIL and that `readinessSummary` returns `FAIL 39/40`, not
PASS. It also checks that preflight applies the guard before printing and
counting, and that the signer operator fact comes from the address comparison.
Source for this paragraph: `src/readiness.ts`, `scripts/preflight.ts` and
`tests/readiness-gates.test.ts`, read 2026-12-19 04:07:50 PST.

## Red proof, then green

Scratch copy: `/tmp/readiness-redproof` (copy of the working tree, not
committed). The guard in `src/readiness.ts` was broken by changing
`if (facts[critical.fact]) continue;` to
`if (true) continue; // red proof: guard disabled in scratch copy`.

| Step | Source and read time | Exit | Exact result |
| --- | --- | ---: | --- |
| Broken guard, red test | `node --import tsx --test --test-name-pattern="readiness 40-check verdict cannot pass" tests/readiness-gates.test.ts` in `/tmp/readiness-redproof`; run window 2026-12-19 04:06:31 to 04:06:32 PST (12:06:31 to 12:06:32 UTC); output `/tmp/readiness-red.log` | 1 | 1 test, 0 pass, 1 fail: `AssertionError [ERR_ASSERTION]: signer key must not PASS when its raw fact is false` |
| Restore guard | Original `src/readiness.ts` copied back into `/tmp/readiness-redproof`; `cmp -s` returned match at 2026-12-19 04:06:32 PST | 0 | `RESTORE_MATCH:yes` |
| Restored guard, green test | Same targeted command in `/tmp/readiness-redproof`; run window 2026-12-19 04:06:32 to 04:06:33 PST (12:06:32 to 12:06:33 UTC); output `/tmp/readiness-green.log` | 0 | 1 test, 1 pass, 0 fail, 0 cancelled, 0 skipped |

The full targeted readiness files also passed before the scratch proof:
`tests/readiness-gates.test.ts`, `tests/readiness-checks.test.ts` and
`tests/readiness.test.ts` returned 90 tests, 90 pass, 0 fail at 2026-12-19
04:05:18 PST (source: `/tmp/readiness-focused.log`).

## Current 35/40 readiness run

Source: `scripts/preflight.ts` against `https://ethereum-rpc.publicnode.com`,
with `CHAIN_ID=1`, `DRY_RUN=true`, the baked mainnet owner, operator and alert
settings from `mainnetPreflightEnv` in `src/finish-plan.mjs`, and secret
variables unset. The run window was 2026-12-19 04:06:43 to 04:06:44 PST
(12:06:43 to 12:06:44 UTC). Source output:
`/tmp/readiness-preflight-current.log`. It exited `1` and printed:

```text
READINESS: FAIL 35/40 (policy a9214d25a13e)
```

The same output had 35 `PASS`, 5 `FAIL` and 0 `SKIP` lines (source: line counts
from `/tmp/readiness-preflight-current.log`, read 2026-12-19 04:07:50 PST). It
also printed one warning line, `WARN  keeper webhook`, because
`KEEPER_WEBHOOK_URL` and `KEEPER_WEBHOOK_TOKEN` are unset; that warning is not
one of the 40 checks and does not change the verdict.

## Every PASS line traced to a real read

All 35 PASS lines below come from the 2026-12-19 04:06:43 to 04:06:44 PST run
of `scripts/preflight.ts` against `https://ethereum-rpc.publicnode.com`
(source: `/tmp/readiness-preflight-current.log`, read 04:06:44 PST). Each row
names the read that produced the value. The read time for every row in this
table is 2026-12-19 04:06:43 to 04:06:44 PST (12:06:43 to 12:06:44 UTC), when
that preflight run read the file, environment or chain endpoint.

| Check # | PASS check | Value printed | Source of the read | California read time |
| ---: | --- | --- | --- | --- |
| 1 | `policy loads` | `digest a9214d25a13e, 24 rules` | Local file `policy.json` read by `loadPolicy()` and hashed by `policyDigest()` in `src/policy.ts` | 2026-12-19 04:06:43–04:06:44 PST |
| 2 | `payout verification required` | `policy.requirePayoutVerification` | Local file `policy.json` field `requirePayoutVerification: true` | 2026-12-19 04:06:43–04:06:44 PST |
| 3 | `tip share is inside its cap` | `2000 <= 8000 bps` | Local file `policy.json` fields `tipShareBps: 2000` and `maxTipShareBps: 8000` | 2026-12-19 04:06:43–04:06:44 PST |
| 4 | `flash funding required` | `live sends must use a flash loan` | Local file `policy.json` field `requireFlashFunding: true` | 2026-12-19 04:06:43–04:06:44 PST |
| 5 | `bonus floor set` | `300 bps` | Local file `policy.json` field `minBonusBps: 300` | 2026-12-19 04:06:43–04:06:44 PST |
| 6 | `gas ceiling set` | `300 USD` | Local file `policy.json` field `maxGasUsd: 300` | 2026-12-19 04:06:43–04:06:44 PST |
| 7 | `alert configuration` | `1 channel(s)` | Process env `ALERT_NTFY_URL` and `ALERT_NTFY_TOPIC`, baked by `mainnetPreflightEnv` in `src/finish-plan.mjs` and counted by `alertConfigFromEnv()` and `alertChannelCount()` in `src/alerts.ts` (values not printed) | 2026-12-19 04:06:43–04:06:44 PST |
| 8 | `sanctions list` | `123 addresses, digest 20466151bbb1` | Local file `data/sanctions.txt` read by `loadSanctions()` and hashed by `sanctionsDigest()` in `src/sanctions.ts` | 2026-12-19 04:06:43–04:06:44 PST |
| 9 | `policy state not halted` | `clear` | Local file `state/policy-state.json` via `loadState()` in `src/policy.ts`; the file is absent, so `freshState()` returned `halted: false` | 2026-12-19 04:06:43–04:06:44 PST |
| 10 | `kill switch clear` | `no STOP file` | Local file `STOP` checked by `killSwitchEngaged()` in `src/policy.ts`; file is absent | 2026-12-19 04:06:43–04:06:44 PST |
| 11 | `secret file permissions` | `.env is owner-only or absent` | File mode check on `.env`, `.env.local` and configured keystore paths by `insecureSecretFiles()` in `src/config.ts`; each file is absent or owner-only | 2026-12-19 04:06:43–04:06:44 PST |
| 12 | `audit chain intact` | `no audit log yet — the keeper writes the first line on its first decision` | Local file `logs/audit.jsonl` via `verifyAuditChain()` and `state/policy-state.json` via `existsSync()` in `scripts/preflight.ts`; both are absent | 2026-12-19 04:06:43–04:06:44 PST |
| 13 | `contract artifact` | `8380 bytecode bytes` | Local file `contracts/build/contracts_FlashLiquidator_sol_FlashLiquidator.bin` read by `readFileSync()` in `scripts/preflight.ts` | 2026-12-19 04:06:43–04:06:44 PST |
| 14 | `payout event in ABI` | `Liquidated event present` | Local file `contracts/build/contracts_FlashLiquidator_sol_FlashLiquidator.abi` parsed by `JSON.parse()` in `scripts/preflight.ts` | 2026-12-19 04:06:43–04:06:44 PST |
| 15 | `keeper ABI matches the compiled artifact` | `19 artifact functions, every one in the keeper ABI` | Local artifact `.abi` compared in both directions with `flashLiquidatorAbi` in `src/abi.ts` by `abiDrift()` and `keeperAbiRow()` | 2026-12-19 04:06:43–04:06:44 PST |
| 16 | `chain is ethereum mainnet` | `chain 1, configured 1` | RPC `eth_chainId` via `client.getChainId()` at `https://ethereum-rpc.publicnode.com` | 2026-12-19 04:06:43–04:06:44 PST |
| 19 | `flash liquidator configured` | `0xeD36Fb8eb38804bf3E9685aeEc9190E36BDeC0Fa (from the chain entry in src/chains.ts)` | Local config fallback to the chain 1 entry in `src/chains.ts` via `loadConfig()` and `flashLiquidatorRow()`; `FLASH_LIQUIDATOR` was unset | 2026-12-19 04:06:43–04:06:44 PST |
| 20 | `roles configured` | `owner 0xbdf5cC5F73e81E5BE2d495f04BAc1A864372407a, operator 0x7e0E77002DDb8482707086F9e3d97c8F9cd1350f` | Process env `OWNER_ADDRESS` and `OPERATOR_ADDRESS` from the baked mainnet env, read by `loadConfig()` and checked by `assessRoles()` in `src/config.ts` | 2026-12-19 04:06:43–04:06:44 PST |
| 21 | `contract not paused` | `unpaused` | RPC `eth_call` to `paused()` at `0xeD36Fb8eb38804bf3E9685aeEc9190E36BDeC0Fa` via `client.readContract()` | 2026-12-19 04:06:43–04:06:44 PST |
| 22 | `contract owner matches OWNER_ADDRESS` | `0xbdf5cC5F73e81E5BE2d495f04BAc1A864372407a` | RPC `eth_call` to `owner()` at the contract, compared with `OWNER_ADDRESS` | 2026-12-19 04:06:43–04:06:44 PST |
| 23 | `contract operator matches OPERATOR_ADDRESS` | `0x7e0E77002DDb8482707086F9e3d97c8F9cd1350f` | RPC `eth_call` to `operator()` at the contract, compared with `OPERATOR_ADDRESS` | 2026-12-19 04:06:43–04:06:44 PST |
| 27 | `per-trade cap is $5,000,000` | `maxDebtToCoverUsd 5000000 <= 5000000` | Local file `policy.json` value compared with `APPROVED_LIMITS` in `src/readiness.ts` by `capCeilings()` | 2026-12-19 04:06:43–04:06:44 PST |
| 28 | `daily repayment cap is $25,000,000` | `maxDailyRepayUsd 25000000 <= 25000000` | Local file `policy.json` value compared with `APPROVED_LIMITS` in `src/readiness.ts` by `capCeilings()` | 2026-12-19 04:06:43–04:06:44 PST |
| 29 | `gas price ceiling is 50 gwei` | `maxGasPriceGwei 50 <= 50` | Local file `policy.json` value compared with `APPROVED_LIMITS` in `src/readiness.ts` by `capCeilings()` | 2026-12-19 04:06:43–04:06:44 PST |
| 30 | `tip ceiling is 15 gwei` | `maxPriorityFeeGwei 15 <= 15` | Local file `policy.json` value compared with `APPROVED_LIMITS` in `src/readiness.ts` by `capCeilings()` | 2026-12-19 04:06:43–04:06:44 PST |
| 31 | `contract code present` | `7678 bytecode bytes at 0xeD36Fb8eb38804bf3E9685aeEc9190E36BDeC0Fa` | RPC `eth_getCode` via `client.getCode()` at `https://ethereum-rpc.publicnode.com` | 2026-12-19 04:06:43–04:06:44 PST |
| 32 | `constructor values match the deploy record` | `owner 0xbdf5cC5F73e81E5BE2d495f04BAc1A864372407a, operator 0x7e0E77002DDb8482707086F9e3d97c8F9cd1350f, vault 0xBA12222222228d8Ba445958a75a0704d566BF2C8, pool 0x87870Bca3F3fD6335C3F4ce8392D69350B4fA4E2, router 0x68b3465833fb72A70ecDF485E0e4C7bD8665Fc45, oracle 0x54586bE62E3c3580375aE3723C145253060Ca0C2, floor 10 bps (keeper default 1 bps, chain value adopted)` | RPC `eth_call` reads of `owner()`, `operator()`, `vault()`, `pool()`, `router()`, `oracle()` and `minProfitBps()` at the contract, compared with config and the chain 1 entry | 2026-12-19 04:06:43–04:06:44 PST |
| 33 | `owner can pay for a pause` | `0.000182879385719561 ETH at 0xbdf5cC5F73e81E5BE2d495f04BAc1A864372407a` | RPC `eth_getBalance` at the owner address via `client.getBalance()`, compared with `0 ETH` by `ownerCanPayRow()` | 2026-12-19 04:06:43–04:06:44 PST |
| 34 | `operator can pay for gas` | `0.00688166998509984 ETH at 0x7e0E77002DDb8482707086F9e3d97c8F9cd1350f` | RPC `eth_getBalance` at the operator address via `client.getBalance()`, compared with `0 ETH` by `operatorCanPayRow()` | 2026-12-19 04:06:43–04:06:44 PST |
| 35 | `liquidate estimateGas from the operator` | `revert from the protocol step (execution reverted), not an authorisation refusal — the operator reaches liquidate` | Raw JSON-RPC `eth_estimateGas` from the contract `operator()` address with encoded `liquidate` calldata; the returned revert data was classified as a protocol revert by `operatorEstimateRow()` | 2026-12-19 04:06:43–04:06:44 PST |
| 36 | `a stranger is refused by liquidate` | `NotOperator for 0x000000000000000000000000000000000000dEaD` | Raw JSON-RPC `eth_call` from `0x000000000000000000000000000000000000dEaD` to `liquidate`; revert data selector matched `NotOperator()` in `strangerRefusalRow()` | 2026-12-19 04:06:43–04:06:44 PST |
| 37 | `cold deploy key removed` | `DEPLOY_KEY is absent — no cold key in the keeper environment` | Process env `DEPLOY_KEY` checked by `scripts/preflight.ts`; it was unset | 2026-12-19 04:06:43–04:06:44 PST |
| 38 | `contract wiring` | `vault 0xBA12222222228d8Ba445958a75a0704d566BF2C8, pool 0x87870Bca3F3fD6335C3F4ce8392D69350B4fA4E2, router 0x68b3465833fb72A70ecDF485E0e4C7bD8665Fc45` | Local config and chain 1 entry in `src/chains.ts` compared with the compiled artifact bytecode by `contractWiringRow()` | 2026-12-19 04:06:43–04:06:44 PST |
| 39 | `dry run by default` | `DRY_RUN=true` | Process env `DRY_RUN=true` read by `loadConfig()` and checked by `dryRunRow()` | 2026-12-19 04:06:43–04:06:44 PST |
| 40 | `gas limit covers measured liquidations` | `2500000 gas vs 2,093,919 measured median` | Local config default `GAS_LIMIT` 2,500,000 in `src/config.ts` (variable was unset), compared with the measured median constant 2,093,919 in `src/readiness.ts` by `gasLimitRow()` | 2026-12-19 04:06:43–04:06:44 PST |

All 35 PASS lines trace to a real file read, process env read, chain RPC read, or
a pure comparison on those read values. No PASS line is a constant claim that
skips its read. The five signer-dependent checks are the only FAIL lines.

## The 5 failing rows and what fixes each

Source for the exact check names, details and current values below:
`scripts/preflight.ts` output `/tmp/readiness-preflight-current.log`, read
2026-12-19 04:06:44 PST, with chain values from
`https://ethereum-rpc.publicnode.com` in the same run window
2026-12-19 04:06:43 to 04:06:44 PST.

| # | Exact check name | Exact FAIL detail | What fixes it |
| ---: | --- | --- | --- |
| 1 | `signer key` | `no signing source: set KEYSTORE_FILE + password (preferred) or PRIVATE_KEY` | On the phone, load the key for the operator address `0x7e0E77002DDb8482707086F9e3d97c8F9cd1350f` (source: on-chain `operator()` read at 2026-12-19 04:06:44 PST from `https://ethereum-rpc.publicnode.com`). Set `KEYSTORE_FILE` plus its password file (preferred) or `PRIVATE_KEY` in `~/.config/aave-keeper/secrets.env`. Do not put the key in the repo or in chat. |
| 2 | `keeper funded` | `cannot check without a signer` | Fix `signer key` first. Then preflight reads the loaded signer ETH balance and passes at or above the `0.005 ETH` floor (`5,000,000,000,000,000` wei). The on-chain operator balance read at 2026-12-19 04:06:44 PST is `0.00688166998509984 ETH` (`6,881,669,985,099,840` wei), source `https://ethereum-rpc.publicnode.com` `eth_getBalance` via `scripts/preflight.ts` line 34, which is above the floor. |
| 3 | `signer is the contract operator` | `no signer` | Load the key whose address is the on-chain `operator()` address `0x7e0E77002DDb8482707086F9e3d97c8F9cd1350f` (source: `https://ethereum-rpc.publicnode.com` `operator()` read at 2026-12-19 04:06:44 PST via `scripts/preflight.ts`). |
| 4 | `keeper authorised` | `no signer` | Load the operator key `0x7e0E77002DDb8482707086F9e3d97c8F9cd1350f`, which equals the on-chain operator and is therefore authorised (source: `https://ethereum-rpc.publicnode.com` `operator()` read at 2026-12-19 04:06:44 PST). |
| 5 | `owner separated from keeper` | `owner 0xbdf5cC5F73e81E5BE2d495f04BAc1A864372407a, keeper none` | Load the operator key `0x7e0E77002DDb8482707086F9e3d97c8F9cd1350f`; it is different from the on-chain owner `0xbdf5cC5F73e81E5BE2d495f04BAc1A864372407a` (source: `https://ethereum-rpc.publicnode.com` `owner()` and `operator()` reads at 2026-12-19 04:06:44 PST via `scripts/preflight.ts`). |

## Change summary

- Code: `src/readiness.ts` adds `CriticalReadinessFacts` and
  `enforceCriticalReadiness()`; `scripts/preflight.ts` computes the raw facts
  and prints and counts the guarded rows.
- Test: `tests/readiness-gates.test.ts` adds the 40-row critical-fact guard
  test; the 90-test readiness run passed 90, 0 failed at 2026-12-19
  04:05:18 PST (source: `/tmp/readiness-focused.log`).
- Proof: this document and the new row in `docs/TEST-RED-PROOFS.md`, whose count
  and `docs/INDEX.md` count were updated to one hundred sixty-six.
- Gate: on the rebased tree, `npm run verify` exited `0` over the window
  2026-12-19 04:21:51 to 04:25:32 PST (12:21:51 to 12:25:32 UTC); source
  `/tmp/readiness-verify-rebased.log`.
- No secret was read or printed, no transaction was signed or sent, and no
  money moved.
