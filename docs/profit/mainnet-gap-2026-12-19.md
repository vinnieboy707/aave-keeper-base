# Mainnet liquidation gap — 19 December 2026

[← docs map](../INDEX.md)

Read-only refresh of the live mainnet picture: the 95 tracked accounts, the
readiness checks, and the exact gap to the first real send. No key was read for
signing, nothing was sent, and nothing was moved.

## What was read, when, and from where

| Read | Source | Block | Time (California) | Time (UTC) |
| --- | --- | --- | --- | --- |
| Health watch over 95 accounts | `https://ethereum-rpc.publicnode.com` | 26,664,058 | 2026-12-19 03:17:48 PST | 2026-12-19 11:17:48 UTC |
| Account detail (reserve mix, rates) | `https://ethereum-rpc.publicnode.com` | 26,664,058 | 2026-12-19 03:20:39 PST | 2026-12-19 11:20:39 UTC |
| Live readiness (40 checks) | `https://ethereum-rpc.publicnode.com` via `scripts/preflight.ts` | 26,664,059 | 2026-12-19 03:18:01–03:18:03 PST | 2026-12-19 11:18:01–11:18:03 UTC |
| Contract path allowlist | `https://ethereum-rpc.publicnode.com` | 26,664,076 | 2026-12-19 03:21:36 PST | 2026-12-19 11:21:36 UTC |

Pool `0x87870Bca3F3fD6335C3F4ce8392D69350B4fA4E2`, data provider
`0x0a16f2FCC0D44FaE41cc54e079281D84A363bECD`, oracle
`0x54586bE62E3c3580375aE3723C145253060Ca0C2`, contract
`0xeD36Fb8eb38804bf3E9685aeEc9190E36BDeC0Fa`.

## 1. Accounts under health 1.02

The watch checked all 95 tracked accounts at block 26,664,058: 95 read, 0 failed,
23 at or under 1.02, and 0 below 1.00. Every hot account holds wstETH, weETH or
cbETH (or a mix) and owes WETH at a variable rate of 1.9809% a year. The
collateral liquidity rate read 0.0000% a year on every held reserve.

- **Health** is `getUserAccountData().healthFactor` from the pool at the block
  above.
- **Debt** is `totalDebtBase / 1e8` in USD from the same call.
- **Hours to the crossing** is carry-only, from the repo formula
  `(health − 1) × 365 × 24 / netAnnual` (`carryDaysTo1` in
  `src/account-predictions.ts`, documented in
  [ACCOUNT-PREDICTIONS.md](../ACCOUNT-PREDICTIONS.md)). `netAnnual` is the
  live weighted WETH borrow cost 1.9809% minus live collateral yield 0.0000%.
  It assumes prices and rates stay still. Price is the real trigger: the
  closest account crosses after a 0.063% collateral price drop, and the
  farthest of the 23 after a 1.95% drop.
- **Bonus at 5%** is the repo's gross estimate, `debt USD × 0.05`
  (`src/webhook.ts` line 236). It is before swap fee, slippage and gas. The
  live collateral bonuses are higher than 5%: wstETH 6.0%, weETH 7.0%, cbETH
  7.5%. Aave's 50% close factor above health 0.95 caps one call at half the
  debt, so the first-call gross bonus at 5% is half the column below.

Source `https://ethereum-rpc.publicnode.com`, block 26,664,058, watch read
2026-12-19 03:17:48 PST (11:17:48 UTC), account detail read 2026-12-19
03:20:39 PST (11:20:39 UTC).

| Account | Health | Debt (USD) | Hours to crossing (carry-only) | Bonus at 5% |
| --- | ---: | ---: | ---: | ---: |
| `0x19647b0e6f6e3776378dac18047148d324472e02` | 1.000630 | $1,725,895.91 | 278.6 | $86,294.80 |
| `0x08fc17a6a79c74cc6b59868fc503f4f228454e8f` | 1.000638 | $2,792,911.19 | 282.1 | $139,645.56 |
| `0xe83f596297dc4ebbd97e7e17843716103cddbdf6` | 1.000742 | $3,491,551.28 | 328.1 | $174,577.56 |
| `0x47f6604c7e2a5ae066b9272dfd693dac5ca65292` | 1.000744 | $1,769,136.59 | 329.0 | $88,456.83 |
| `0x6ddb8eac7ad4f906d6de85a2faa9018eeeb9cadc` | 1.000783 | $1,573,049.30 | 346.3 | $78,652.46 |
| `0x25d84ad48ec789cf91b2d0b288cdbbd1a9819191` | 1.000804 | $1,791,506.26 | 355.5 | $89,575.31 |
| `0x35cc2deae6c2f9f36ab9c3715e86c1733f5d8804` | 1.000807 | $1,722,948.36 | 356.9 | $86,147.42 |
| `0xafbf278e06d2269aba2a4898afbab2ecb2584924` | 1.000811 | $1,280,714.20 | 358.6 | $64,035.71 |
| `0x4998ff53c34e25495c21652be7ce63b0e40b0995` | 1.000813 | $1,640,786.87 | 359.5 | $82,039.34 |
| `0xd37505ca07d60a1d0e7a129efb245bb693034e89` | 1.000850 | $1,912,049.27 | 375.9 | $95,602.46 |
| `0x1b5799899fce13c8ea3e22f1d825dbd22f3f7881` | 1.000885 | $4,016,616.76 | 391.4 | $200,830.84 |
| `0x91cfacede08eceb5c809baf8c8062bd7cc7f0faa` | 1.001142 | $1,002,152.83 | 505.0 | $50,107.64 |
| `0xb9ab2491935fba03920cd66c206aa98a25c501f2` | 1.001183 | $235,824.98 | 523.1 | $11,791.25 |
| `0x1a557354c5b8d7df38ea914209e416dc7065b158` | 1.001332 | $1,867,944.48 | 589.0 | $93,397.22 |
| `0xe264b8fc58aede758399adb3859418bc598cf8ee` | 1.001411 | $787,265.40 | 624.0 | $39,363.27 |
| `0x525fa73b7ae1d048aeeb339fab32f5e6f79e47f2` | 1.001537 | $245,626.73 | 679.7 | $12,281.34 |
| `0xba482cae263659b3226c919b9229a27c76217d7d` | 1.001995 | $299,183.43 | 882.2 | $14,959.17 |
| `0xe37ef305844d71d67b75b2c364b70a802fec9e5d` | 1.011236 | $5,255,431.58 | 4,968.7 | $262,771.58 |
| `0xaaf5feaa9e5694b2b293e67558e2da8ea4b1fb13` | 1.011388 | $8,060,282.19 | 5,035.9 | $403,014.11 |
| `0x2de2ee9153e603a5ca98d6fbfde23e00a44a4a12` | 1.014045 | $7,271,845.35 | 6,210.9 | $363,592.27 |
| `0xbc812f5b591decb7289ca6d6dd569977bceea9e7` | 1.015080 | $4,176,752.24 | 6,668.6 | $208,837.61 |
| `0xca686974913389d42f3c5f61010503daccdb487a` | 1.018752 | $53,362,021.10 | 8,292.4 | $2,668,101.06 |
| `0xee2826453a4fd5afeb7ceffeef3ffa2320081268` | 1.019885 | $16,260,767.73 | 8,793.4 | $813,038.39 |
| **Total (23)** | | **$122,542,264.03** | | **$6,127,113.20** |

The 17 accounts nearest the line (health 1.000630 to 1.001995) carry
$28,155,163.83 of debt and $1,407,758.19 of gross 5% bonus between them. The
closest is `0x19647b0e6f6e3776378dac18047148d324472e02` at health 1.000630:
0.063% of collateral value above the line, or about 278.6 hours of carry.

## 2. Live readiness checks that fail

Live readiness on 2026-12-19 at 03:18:01–03:18:03 PST (11:18:01–11:18:03 UTC),
source `https://ethereum-rpc.publicnode.com` via `scripts/preflight.ts`:
`READINESS: FAIL 35/40 (policy a9214d25a13e)` — 35 pass, 5 fail, 0 skipped.

| Failing row | What the check said, in plain words |
| --- | --- |
| `signer key` | The key the keeper loads belongs to `0xB2B33E9464c060aF8e6B95eaF77FE3954e7E13A0`, but the operator address is `0x7e0E77002DDb8482707086F9e3d97c8F9cd1350f`. Signing with this key would revert every liquidate call. |
| `keeper funded` | Cannot check funding because no valid signer loaded. |
| `roles configured` | The signer `0xB2B33E9464c060aF8e6B95eaF77FE3954e7E13A0` is neither the configured owner nor the configured operator. |
| `signer is the contract operator` | The signing key is `0xB2B33E9464c060aF8e6B95eaF77FE3954e7E13A0`, but `operator()` is `0x7e0E77002DDb8482707086F9e3d97c8F9cd1350f`. Every send would revert `NotOperator`. |
| `keeper authorised` | The signer is neither the owner `0xbdf5cC5F73e81E5BE2d495f04BAc1A864372407a` nor the operator `0x7e0E77002DDb8482707086F9e3d97c8F9cd1350f`. |

All five rows are one fault: the keeper's signer is the old operator key
`0xB2B33E9464c060aF8e6B95eaF77FE3954e7E13A0`, not the live contract's operator
`0x7e0E77002DDb8482707086F9e3d97c8F9cd1350f`. Readiness is read-only and sends
nothing.

One warning also prints and is not one of the 40 checks:

- `WARN  keeper webhook  KEEPER_WEBHOOK_URL or KEEPER_WEBHOOK_TOKEN is missing — alerts will not reach the phone`.

The rows that pass and matter for a send, same read: contract unpaused; contract
owner and operator match the configured roles; owner can pay for a pause
(0.000182879385719561 ETH at `0xbdf5cC5F73e81E5BE2d495f04BAc1A864372407a`);
operator can pay for gas (0.00688166998509984 ETH at
`0x7e0E77002DDb8482707086F9e3d97c8F9cd1350f`); `liquidate` from the operator
reaches the pool (revert from the protocol step, not an authorisation refusal);
a stranger is refused `NotOperator`; floor 10 bps; cold deploy key absent; dry
run by default; gas limit 2,500,000.

Owner funding read at 03:18:01 PST (11:18:01 UTC) from the same host: owner
balance 182879385719561 wei, operator balance 6881669985099840 wei, funding
target **0 wei** (the operator is above the 0.005 ETH floor), owner shortfall
**0 wei**. No funding transaction is needed.

Contract allowlist read at 03:21:36 PST (11:21:36 UTC), block 26,664,076, source
`https://ethereum-rpc.publicnode.com`: `paused` false, `minProfitBps` 10,
`swapTargetAllowed(0x68b3465833fb72A70ecDF485E0e4C7bD8665Fc45)` true. Allowed
paths: weETH→WETH 0.01% true (0.05% and 0.30% false); wstETH→WETH 0.01% true
(0.05% and 0.30% false); cbETH→WETH 0.01% and 0.05% true (0.30% false). Every
collateral type in the 23 hot accounts has at least one allowed exit.

## 3. What would have to be true for the first real send

All of these at once. Each item says who it needs.

1. **The keeper signer is the live operator `0x7e0E…350f`, so readiness is
   PASS 40/40.** Today it is 35/40 with the five signer rows above. **Needs
   Chenzo**: load the key that controls `0x7e0E77002DDb8482707086F9e3d97c8F9cd1350f`
   into the phone's keeper secret store (Step 1 of
   [PHONE-COMPLETE-STEPS.md](../PHONE-COMPLETE-STEPS.md)). The alternative,
   changing `operator()` to the old key's address, is an owner transaction and
   also needs Chenzo; it changes contract state and is not the small step.
2. **The keeper runs live.** `keeper live` refuses until readiness is PASS 40/40
   and the operator holds the 0.005 ETH floor. The docs record the phone keeper
   as DOWN on 17 December ([READINESS.md](../READINESS.md)), and a send has not
   happened yet. **Needs Chenzo** to start it after item 1. Operator funding
   needs nothing: the funding target is 0 wei.
3. **A tracked borrower falls below health 1.00 on a fresh chain read.** This is
   the mandatory acceptance rule. Today 0 of 95 are below 1.00; the nearest is
   1.000630. **Needs the market, not Chenzo.** Carry-only gives 278.6 hours;
   a 0.063% fall in that borrower's collateral price crosses it sooner.
4. **Two of the five confirmation triggers agree:** oracle gap on two pools
   beyond the 10 bps configured threshold; collateral price drop at or beyond
   the account's drop (0.063% for the nearest); rival liquidation on the same
   account; the crossing block at the head; or 24-hour health velocity
   negative. **Code, not Chenzo.**
5. **Every safety gate passes:** fresh quote under 15 minutes, net profit above
   the floor, gas within caps, trade within policy caps, operator funded,
   contract not paused, signer matches operator. The live contract allows the
   swap paths for all three hot collateral types and has a 10 bps floor of debt
   repaid. The keeper's measured safe ticket is $10,000 of debt for wstETH,
   weETH and cbETH (`TICKET_USD` in `src/market.ts`, measured on a Base fork),
   so the first send can be smaller than the six-figure debt. **Code, not
   Chenzo.** The one open warning is the webhook pair; setting it does not block
   a send, but strict mode wants no warning left, and **needs Chenzo** for the
   relay token (Step 3 of the phone steps).
6. **Gas headroom.** The operator holds 0.00688166998509984 ETH, above the
   0.005 ETH floor. One send at the policy ceiling (2,500,000 gas at 50 gwei =
   0.125 ETH) would exceed that balance by 0.11811833001490016 ETH. At the low
   gas seen on 18 December (about 0.1 gwei) a 2.5M-gas send costs about
   0.00025 ETH and fits. **Not a blocker at today's gas; Chenzo tops up only if
   gas rises toward the ceiling.**

## 4. The smallest safe step that comes next

**Chenzo loads the operator key for `0x7e0E77002DDb8482707086F9e3d97c8F9cd1350f`
on the phone, with a hidden prompt and no value in chat or a file, then runs
`keeper status` and requires `READINESS: PASS 40/40` with no FAIL and no WARN.**

That step is read-only: it starts no keeper, signs nothing and sends nothing.
After it passes, `keeper live` can start, and the first real send still waits
for a borrower to fall below 1.00 with two confirmations and every safety gate
green. There is no code change and no contract change in the gap that remains.
