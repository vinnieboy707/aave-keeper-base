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

## 5. Top 10 hot accounts by expected net profit after gas and fees

Read-only ranking at a fresh block. No key was read for signing, nothing was
sent, and nothing was moved. Pool
`0x87870Bca3F3fD6335C3F4ce8392D69350B4fA4E2`, data provider
`0x0a16f2FCC0D44FaE41cc54e079281D84A363bECD`, oracle
`0x54586bE62E3c3580375aE3723C145253060Ca0C2`, contract
`0xeD36Fb8eb38804bf3E9685aeEc9190E36BDeC0Fa`, Balancer V2 Vault
`0xBA12222222228d8Ba445958a75a0704d566BF2C8`, Uniswap V3 factory
`0x1F98431c8aD98523631AE4a59f267346ea31F984`, WETH
`0xC02aaA39b223FE8D0A0e5C4F27eAD9083C756Cc2`.

### What was read, n, window, source and time

Every input used below, with its sample size `n`, its window, its source and
its read time in California time (PST = UTC−8) and UTC.

| Read | n | Window | Source | Block | Time (California) | Time (UTC) |
| --- | --- | --- | --- | --- | --- | --- |
| 95-account watch (`scripts/liquidation-watch.mjs`) | 95 checked, 95 read, 0 failed, 23 at or under 1.02, 0 below 1.00 | one block | `https://ethereum-rpc.publicnode.com` | 26,664,667 | 2026-12-19 05:20:21 PST | 2026-12-19 13:20:21 UTC |
| Account detail (health, debt, collateral and debt mix, rates, bonus) | 23 hot accounts, 4 reserves each, 0 failed | block 26,664,678 | `https://ethereum-rpc.publicnode.com` | 26,664,678 | 2026-12-19 05:22:30 PST | 2026-12-19 13:22:30 UTC |
| Gas price (spot `eth_gasPrice`) | 1 | head block | `https://ethereum-rpc.publicnode.com` | 26,664,678 | 2026-12-19 05:22:30 PST | 2026-12-19 13:22:30 UTC |
| Base fee sample (`eth_feeHistory`, 20 blocks) | 20 | blocks 26,664,659–26,664,678 (about 4 minutes) | `https://ethereum-rpc.publicnode.com` | 26,664,659–26,664,678 | 2026-12-19 05:22:30 PST | 2026-12-19 13:22:30 UTC |
| ETH/USD (Aave oracle WETH price) | 1 | head block | oracle via `https://ethereum-rpc.publicnode.com` | 26,664,678 | 2026-12-19 05:22:30 PST | 2026-12-19 13:22:30 UTC |
| Balancer flash fee | 1 | head block | Vault collector via `https://ethereum-rpc.publicnode.com` | 26,664,678 | 2026-12-19 05:22:30 PST | 2026-12-19 13:22:30 UTC |
| Contract state and mainnet path allowlist | 1 | head block | contract via `https://ethereum-rpc.publicnode.com` | 26,664,678 | 2026-12-19 05:22:30 PST | 2026-12-19 13:22:30 UTC |
| Live exit pool depth (WETH side, 3 pools) | 1 per pool | head block | Uniswap V3 factory and `balanceOf` via `https://ethereum-rpc.publicnode.com` | 26,664,678 | 2026-12-19 05:22:30 PST | 2026-12-19 13:22:30 UTC |
| Balancer Vault WETH capacity | 1 | head block | WETH `balanceOf(Vault)` via `https://ethereum-rpc.publicnode.com` | 26,664,678 | 2026-12-19 05:22:30 PST | 2026-12-19 13:22:30 UTC |
| Gas used by one mainnet repay | 1 simulated repay | one call at block 26,654,592 | `https://cloudflare-eth.com`, recorded in `m100_mainnet_result.json` (`gas_price.gas_units` 1,169,527) | 26,654,592 | 2026-12-17 19:37:14 PST | 2026-12-18 03:37:14 UTC |
| Jobs data: prior watch | 95 checked, 92 with debt, 3 zero debt, 23 hot, 0 below, 0 failed | one block | `https://ethereum-rpc.publicnode.com`, `jobs/watch-mainnet/last.json` | 26,647,758 | 2026-12-16 20:46:13 PST | 2026-12-17 04:46:13 UTC |
| Jobs data: prior exact health and debt | 23 rows | one block | `https://ethereum-rpc.publicnode.com`, `jobs/watch-mainnet/exact.json` | 26,646,363 | 2026-12-16 16:06:39 PST | 2026-12-17 00:06:39 UTC |
| Jobs data: prior account deep read | 95 accounts, 69 reserves | one block | `https://ethereum-rpc.publicnode.com`, `jobs/research/accounts-deep.json` | 26,647,681 | 2026-12-16 20:31:01 PST | 2026-12-17 04:31:01 UTC |

The watchlist is fixed: 95 borrowers with debt of at least $100,000 and health
under 1.10 at the scout block 26,645,822 (2026-12-16 14:17:35 PST), rebuilt
only by `npm run scout:mainnet`. Jobs data at block 26,647,758 had 23 hot
accounts, nearest health 1.000666 (`0xe83f…bdf6`), and 0 below 1.00. The fresh
watch at block 26,664,667 has the same count: 23 hot, nearest 1.000692, 0 below
1.00. 21 of the 23 addresses are the same at both reads; `0x08fc…4e8f` and
`0x2de2…4a12` entered the hot list, and `0xe2d6…7a88` and `0xb49e…049b` left it.

Values used:

- **Gas price:** spot 0.046754557 gwei (n=1 at block 26,664,678). The 20-block
  base fee sample has median 0.045814385 gwei, min 0.042834181 gwei, max
  0.047986565 gwei (n=20, blocks 26,664,659–26,664,678). Spot is used.
- **ETH/USD:** $1,562.54 (Aave oracle WETH price, n=1 at block 26,664,678).
- **Gas cost of one repay:** 1,169,527 gas × 0.046754557 gwei × $1,562.54 =
  **$0.085441**. The repo's readiness constant is a higher 2,093,919 gas
  (`src/readiness.ts`); its n and window are not recorded in the repo, and at
  today's gas price and ETH price it gives $0.152973. The ranked table uses the
  measured mainnet repay (n=1) so every number has a named n, window, source
  and time; both are cents.
- **Dollar floor:** gas + $0.01 = **$0.095441** (policy `minProfitOverGasUsd`
  0.01 in `policy.json`; `src/profit-floor.ts`). Expected net after gas must be
  at least this floor. The same number applies to every account.
- **Flash fee:** 0 bps (Balancer V2 collector read 0 at block 26,664,678;
  policy stop `maxFlashFeeBps` 10 bps).
- **Pool fee:** 1 bp. The contract allows the 0.01% WETH pool for wstETH
  (fee 100 true; 500 and 3000 false), weETH (100 true; 500 and 3000 false) and
  cbETH (100 and 500 true; 3000 false). The keeper resolves the 0.01% path
  first for each; the top 10 use wstETH or weETH, both 1 bp.
- **Slippage reserve:** 30 bps, the keeper's configured assumption
  (`SLIPPAGE_BPS` default 30 in `src/config.ts` and `.env.example`). The policy
  cap `maxSlippageBps` is 100 bps; at 100 bps the margin falls from 469 bps to
  399 bps and every account still clears the floor by a wide margin.
- **Bonus:** 5% (500 bps) as asked, applied to the debt repaid. This is
  conservative: live liquidation bonuses read at block 26,664,678 are wstETH
  6.00% (10,600 bps), weETH 7.00% (10,700 bps), cbETH 7.50% (10,750 bps).
- **Contract floor:** `minProfitBps` read 10 at block 26,664,678; the swap must
  leave at least 10 bps of the debt repaid. The 469 bps margin clears it.
- **Margin after fees before gas:** 500 − 1 (pool) − 0 (flash) − 30 (slippage)
  = **469 bps** (4.69% of the debt repaid). **Expected net = repay × 4.69% −
  $0.085441.**
- **Size of the first call (the repay):** the smallest of Aave's 50% close
  factor above health 0.95 (`CLOSE_FACTOR_BPS` 5,000 in `src/config.ts`;
  `maxLiquidatableDebt` in `src/liquidation-math.ts`), the $5,000,000 policy
  per-trade cap, the live exit-depth ceiling, the Balancer Vault's WETH
  capacity, and the seized collateral fitting the position at a 5% bonus. The
  depth ceiling is the keeper's rule in `src/market.ts` and `src/sizing.ts`:
  50% of the WETH side of the allowed 0.01% pool, but never below the $10,000
  measured ticket while the pool holds at least the ticket.
  - wstETH/WETH 0.01% pool `0x109830a1AAaD605BbF02a9dFA7B0B92EC2FB7dAa`:
    WETH side $3,150,616.71 → depth ceiling **$1,575,308.36**.
  - weETH/WETH 0.01% pool `0x202A6012894Ae5c288eA824cbc8A9bfb26A49b93`:
    WETH side $2,457,601.12 → depth ceiling **$1,228,800.56**.
  - cbETH/WETH 0.01% pool `0x177622E79aCECe98C39F6E12fa78aC7Fc8a8bf62`:
    WETH side $14,188.40 → ceiling $10,000 (ticket). The allowed cbETH/WETH
    0.05% pool `0x840DEEef2f115Cf50DA625F7368C24af6fE74410` holds $74,250.07 of
    WETH → ceiling $37,125.04 at 5 bps. No top-10 account uses cbETH;
    `0xca68…487a` holds cbETH but its wstETH path pays more.
  - Balancer Vault WETH capacity: 1,240.39180963020783579 WETH =
    **$1,938,161.82** (above both wstETH and weETH depth ceilings, so it does
    not bind in the top 10).
  - Close factor binds for `0x08fc…4e8f` (50% of $2,777,203.58 = $1,388,601.79)
    and `0xd375…4e89` (50% of $1,901,295.72 = $950,647.86). Depth binds for
    the other eight.

### Ranked top 10

Ranked by expected net after fees and gas. Ties share a rank value and are
ordered by lowest health (nearest to crossing). All account values are from
the block 26,664,678 detail read (n=23 hot accounts, 4 reserves each, 0
failed; 95-account watch n=95, 0 failed; source
`https://ethereum-rpc.publicnode.com`; read 2026-12-19 05:20:21–05:22:30 PST,
13:20:21–13:22:30 UTC). Gas is $0.085441 and the floor is gas + $0.01 =
$0.095441 for every row (inputs above, each with its own n, window, source and
time).

| # | Account | Health | Debt (USD) | 5% bonus, full debt (USD) | First-call repay (USD) | Binds | Gas (USD) | Expected net (USD) | Floor gas + $0.01 (USD) |
| --- | --- | ---: | ---: | ---: | ---: | --- | ---: | ---: | ---: |
| 1 | `0xe37ef305844d71d67b75b2c364b70a802fec9e5d` | 1.011299 | $5,225,874.50 | $261,293.73 | $1,575,308.36 | wstETH depth | $0.0854 | $73,881.88 | $0.0954 |
| 2 | `0xaaf5feaa9e5694b2b293e67558e2da8ea4b1fb13` | 1.011426 | $8,014,950.35 | $400,747.52 | $1,575,308.36 | wstETH depth | $0.0854 | $73,881.88 | $0.0954 |
| 3 | `0x2de2ee9153e603a5ca98d6fbfde23e00a44a4a12` | 1.014075 | $7,230,947.77 | $361,547.39 | $1,575,308.36 | wstETH depth | $0.0854 | $73,881.88 | $0.0954 |
| 4 | `0xca686974913389d42f3c5f61010503daccdb487a` | 1.018780 | $53,061,907.74 | $2,653,095.39 | $1,575,308.36 | wstETH depth | $0.0854 | $73,881.88 | $0.0954 |
| 5 | `0x08fc17a6a79c74cc6b59868fc503f4f228454e8f` | 1.000700 | $2,777,203.58 | $138,860.18 | $1,388,601.79 | 50% close factor | $0.0854 | $65,125.34 | $0.0954 |
| 6 | `0xe83f596297dc4ebbd97e7e17843716103cddbdf6` | 1.000759 | $3,471,914.45 | $173,595.72 | $1,228,800.56 | weETH depth | $0.0854 | $57,630.66 | $0.0954 |
| 7 | `0x1b5799899fce13c8ea3e22f1d825dbd22f3f7881` | 1.000902 | $3,994,026.90 | $199,701.35 | $1,228,800.56 | weETH depth | $0.0854 | $57,630.66 | $0.0954 |
| 8 | `0xbc812f5b591decb7289ca6d6dd569977bceea9e7` | 1.015097 | $4,153,261.76 | $207,663.09 | $1,228,800.56 | weETH depth | $0.0854 | $57,630.66 | $0.0954 |
| 9 | `0xee2826453a4fd5afeb7ceffeef3ffa2320081268` | 1.019902 | $16,169,315.54 | $808,465.78 | $1,228,800.56 | weETH depth | $0.0854 | $57,630.66 | $0.0954 |
| 10 | `0xd37505ca07d60a1d0e7a129efb245bb693034e89` | 1.000867 | $1,901,295.72 | $95,064.79 | $950,647.86 | 50% close factor | $0.0854 | $44,585.30 | $0.0954 |

Across all 23 hot accounts, total debt is $121,853,074.04 and the gross 5%
bonus on full debt is $6,092,653.70 (n=23 at block 26,664,678). Every one of
the 23 would clear the floor at its first-call size: the smallest expected net
is $5,498.91 (`0xb9ab…01f2`, repay $117,249.34, 50% of its $234,498.68 debt),
which is 57,616× the $0.095441 floor. The nearest account
`0x19647b0e6f6e3776378dac18047148d324472e02` at health 1.000692 ranks 14th:
repay $858,094.65, expected net $40,244.55. Rank 11 is `0x1a55…b158` at
$43,556.86, so the top-10 cut is clear.

### Can any account pay above the floor today?

**No account can pay anything today. 0 of 95 tracked accounts is below health
1.00; the nearest is 1.000692.** Under the acceptance rule, health at or below
1.00 on a fresh chain read is mandatory, so no liquidation call is allowed
today. Profit is not the blocker: if any of the 23 hot accounts crossed, its
first call would clear the $0.095441 floor by a wide margin — the top 10 range
from $44,585.30 to $73,881.88 expected net, and the smallest of the 23 is
$5,498.91. At the worst-case 100 bps slippage cap the margin is 399 bps and the
top account still nets $62,854.72. The live blockers remain the ones in section
3: Chenzo loads the live operator key so readiness is PASS 40/40 (section 2's
03:18:01–03:18:03 PST read stands at FAIL 35/40; readiness was not re-read for
this section), and a tracked borrower falls below 1.00 on a fresh read.

## 6. Fresh refresh at block 26,665,344 — nothing moved

Read-only refresh of the same numbers from live chain. No key was read for
signing, nothing was sent, and nothing was moved. Pool
`0x87870Bca3F3fD6335C3F4ce8392D69350B4fA4E2`, data provider
`0x0a16f2FCC0D44FaE41cc54e079281D84A363bECD`, oracle
`0x54586bE62E3c3580375aE3723C145253060Ca0C2`, contract
`0xeD36Fb8eb38804bf3E9685aeEc9190E36BDeC0Fa`, Balancer V2 Vault
`0xBA12222222228d8Ba445958a75a0704d566BF2C8`, Uniswap V3 factory
`0x1F98431c8aD98523631AE4a59f267346ea31F984`, WETH
`0xC02aaA39b223FE8D0A0e5C4F27eAD9083C756Cc2`.

### What was read, n, window, source and time

Every input used in this section, with its sample size `n`, its window, its
source and its read time in California time (PST = UTC−8) and UTC. Head block
26,665,344 was stamped 2026-12-19 07:35:47 PST (15:35:47 UTC).

| Read | n | Window | Source | Block | Time (California) | Time (UTC) |
| --- | --- | --- | --- | --- | --- | --- |
| 95-account watch (`watchlist.json`, 95 borrowers) | 95 checked, 95 read, 0 failed, 23 at or under 1.02, 0 at or below 1.00 | one block | `https://ethereum-rpc.publicnode.com` | 26,665,344 | 2026-12-19 07:35:59 PST | 2026-12-19 15:35:59 UTC |
| Account detail (collateral and debt mix, liquidity rate) | 23 hot accounts, 4 reserves each (92 calls), 0 failed | block 26,665,344 | `https://ethereum-rpc.publicnode.com` | 26,665,344 | 2026-12-19 07:35:59 PST | 2026-12-19 15:35:59 UTC |
| Gas price (spot `eth_gasPrice`) | 1 | head block | `https://ethereum-rpc.publicnode.com` | 26,665,344 | 2026-12-19 07:35:59 PST | 2026-12-19 15:35:59 UTC |
| Base fee sample (`eth_feeHistory`, 20 blocks) | 21 base-fee entries | blocks 26,665,325–26,665,344 (about 4 minutes) | `https://ethereum-rpc.publicnode.com` | 26,665,325–26,665,344 | 2026-12-19 07:35:59 PST | 2026-12-19 15:35:59 UTC |
| ETH/USD (Aave oracle WETH price) | 1 | head block | oracle via `https://ethereum-rpc.publicnode.com` | 26,665,344 | 2026-12-19 07:35:59 PST | 2026-12-19 15:35:59 UTC |
| Reserve config and collateral bonus (wstETH, weETH, cbETH) | 3 reserves | head block | data provider via `https://ethereum-rpc.publicnode.com` | 26,665,344 | 2026-12-19 07:35:59 PST | 2026-12-19 15:35:59 UTC |
| Balancer flash fee | 1 | head block | Vault collector via `https://ethereum-rpc.publicnode.com` | 26,665,344 | 2026-12-19 07:35:59 PST | 2026-12-19 15:35:59 UTC |
| Contract state and mainnet path allowlist | 1 | head block | contract via `https://ethereum-rpc.publicnode.com` | 26,665,344 | 2026-12-19 07:35:59 PST | 2026-12-19 15:35:59 UTC |
| Live exit pool depth (WETH side, 3 assets × 3 fee tiers) | 9 pools, WETH and collateral side each | head block | Uniswap V3 factory and `balanceOf` via `https://ethereum-rpc.publicnode.com` | 26,665,344 | 2026-12-19 07:35:59 PST | 2026-12-19 15:35:59 UTC |
| Balancer Vault WETH capacity | 1 | head block | WETH `balanceOf(Vault)` via `https://ethereum-rpc.publicnode.com` | 26,665,344 | 2026-12-19 07:35:59 PST | 2026-12-19 15:35:59 UTC |
| Gas used by one mainnet repay | 1 simulated repay | one call at block 26,654,592 | `https://cloudflare-eth.com`, recorded in `m100_mainnet_result.json` (`gas_price.gas_units` 1,169,527) | 26,654,592 | 2026-12-17 19:37:14 PST | 2026-12-18 03:37:14 UTC |

### Nothing moved: health and the 1.00 line

At block 26,665,344, source `https://ethereum-rpc.publicnode.com`, read
2026-12-19 07:35:59 PST (15:35:59 UTC): **95 of 95 accounts read, 0 failed.
0 accounts are at or below health 1.00. 23 are at or under 1.02**, and they are
the same 23 addresses as at block 26,664,678 in section 5; no account entered
or left the hot list. The nearest is
`0x19647b0e6f6e3776378dac18047148d324472e02` at health **1.000687** (was
1.000692 at 05:22:30 PST, a fall of 0.000005). It sits 0.069% of collateral
value above the line (`1 − 1 / health`). Every hot account owes WETH at a
variable rate and holds wstETH, weETH or cbETH (or a mix); `0xca68…487a` holds
all three. Collateral liquidity rate reads 0.0000% a year on every held
reserve. Health is `getUserAccountData().healthFactor`; debt is
`totalDebtBase / 1e8` in USD, from the same calls.

**No account can pay today: 0 of 95 is at or below health 1.00.** Nothing
moved in the acceptance rule.

### Gas cost and profit floor

All from block 26,665,344, source `https://ethereum-rpc.publicnode.com`, read
2026-12-19 07:35:59 PST (15:35:59 UTC), except the measured gas units (row in
the table above).

- **Gas price:** spot 0.069202411 gwei (n=1). The 20-block base fee sample
  (21 entries, blocks 26,665,325–26,665,344) has median 0.077792790 gwei, min
  0.069202401 gwei, max 0.085895079 gwei. Spot is used.
- **ETH/USD:** $1,562.04929688 (Aave oracle WETH price, n=1). Collateral
  prices: wstETH $1,956.48018167, weETH $1,735.36246593, cbETH $1,791.52195627
  (n=1 each at the same block).
- **Gas cost of one repay:** 1,169,527 gas × 0.069202411 gwei ×
  $1,562.04929688 = **$0.126423**. The repo's readiness constant is a higher
  2,093,919 gas (`src/readiness.ts`); at today's gas price and ETH price it
  gives $0.226348. Both are cents; the measured repay (n=1) is used in the
  ranked table so every number has a named n, window, source and time.
- **Dollar floor:** gas + $0.01 = **$0.136423** (policy `minProfitOverGasUsd`
  0.01 in `policy.json`; `src/profit-floor.ts`). The same number applied to every account when read.
  m321 removed that extra floor on 2026-12-23; the current floor is the zero
  line, net after gas above zero.
- **Flash fee:** 0 bps (collector `0xce88686553686DA562CE7Cea497CE749DA109f9F`
  read 0; policy stop `maxFlashFeeBps` 10 bps).
- **Pool fee:** 1 bp on the allowed 0.01% pools.
- **Slippage reserve:** 30 bps (`SLIPPAGE_BPS` default 30 in `src/config.ts`).
  The policy cap `maxSlippageBps` is 100 bps.
- **Bonus:** 5% (500 bps) as asked, applied to the debt repaid. Live
  liquidation bonuses read at the same block: wstETH 6.00%, weETH 7.00%,
  cbETH 7.50%.
- **Contract floor:** `minProfitBps` read 10; the 469 bps margin clears it.
- **Margin after fees before gas:** 500 − 1 (pool) − 0 (flash) − 30 (slippage)
  = **469 bps** (4.69% of the debt repaid). **Expected net = repay × 4.69% −
  $0.126423.**

### Contract, allowlist and exit depth at this block

Contract read at block 26,665,344, source `https://ethereum-rpc.publicnode.com`,
2026-12-19 07:35:59 PST (15:35:59 UTC): `paused` false, `minProfitBps` 10,
owner `0xbdf5cC5F73e81E5BE2d495f04BAc1A864372407a`, operator
`0x7e0E77002DDb8482707086F9e3d97c8F9cd1350f` (both unchanged from section 5),
`swapTargetAllowed(0x68b3465833fb72A70ecDF485E0e4C7bD8665Fc45)` true. Allowed
paths: wstETH→WETH 0.01% true (0.05% and 0.30% false); weETH→WETH 0.01% true
(0.05% and 0.30% false); cbETH→WETH 0.01% and 0.05% true (0.30% false), the
same 9 results as section 5.

Exit depth read at block 26,665,344, source `https://ethereum-rpc.publicnode.com`,
2026-12-19 07:35:59 PST (15:35:59 UTC):

- wstETH/WETH 0.01% pool `0x109830a1AAaD605BbF02a9dFA7B0B92EC2FB7dAa`:
  WETH side $3,120,912.87 → depth ceiling **$1,560,456.43**.
- weETH/WETH 0.01% pool `0x202A6012894Ae5c288eA824cbc8A9bfb26A49b93`:
  WETH side $2,476,709.73 → depth ceiling **$1,238,354.87**.
- cbETH/WETH 0.01% pool `0x177622E79aCECe98C39F6E12fa78aC7Fc8a8bf62`:
  WETH side $14,183.94 → ceiling $10,000 (ticket). The allowed cbETH/WETH 0.05%
  pool `0x840DEEef2f115Cf50DA625F7368C24af6fE74410` holds $74,203.67 of WETH →
  ceiling $37,101.83 at 5 bps. No top-10 account uses cbETH; `0xca68…487a`
  holds cbETH but its best path is wstETH (0.01%).
- Balancer Vault WETH capacity: 1,240.489110908484796306 WETH =
  **$1,937,705.14** (above both wstETH and weETH depth ceilings; it does not
  bind in the top 10).
- The first call is the smallest of Aave's 50% close factor above health 0.95
  (`CLOSE_FACTOR_BPS` 5,000 in `src/config.ts`), the $5,000,000 policy per-trade
  cap (`maxDebtToCoverUsd`), the live exit-depth ceiling, the Balancer Vault's
  WETH capacity, and the seized collateral fitting the position at a 5% bonus.
  Close factor binds for `0x08fc…4e8f` (50% of $2,776,345.29 = $1,388,172.65)
  and `0xd375…4e89` (50% of $1,900,708.13 = $950,354.06). Depth binds for the
  other eight. Collateral fit binds for none.

### Ranked top 10

Ranked by expected net after fees and gas. Ties share a rank value and are
ordered by lowest health. All account values are from the block 26,665,344
detail read (n=23 hot accounts, 4 reserves each, 0 failed; 95-account watch
n=95, 0 failed; source `https://ethereum-rpc.publicnode.com`; read
2026-12-19 07:35:59 PST, 15:35:59 UTC). Gas is $0.126423 and the floor is gas
+ $0.01 = $0.136423 for every row (inputs above, each with its own n, window,
source and time).

| # | Account | Health | Debt (USD) | 5% bonus, full debt (USD) | First-call repay (USD) | Binds | Gas (USD) | Expected net (USD) | Floor gas + $0.01 (USD) |
| --- | --- | ---: | ---: | ---: | ---: | --- | ---: | ---: | ---: |
| 1 | `0xe37ef305844d71d67b75b2c364b70a802fec9e5d` | 1.011294 | $5,224,259.46 | $261,212.97 | $1,560,456.43 | wstETH depth | $0.1264 | $73,185.28 | $0.1364 |
| 1 | `0xaaf5feaa9e5694b2b293e67558e2da8ea4b1fb13` | 1.011421 | $8,012,473.35 | $400,623.67 | $1,560,456.43 | wstETH depth | $0.1264 | $73,185.28 | $0.1364 |
| 1 | `0x2de2ee9153e603a5ca98d6fbfde23e00a44a4a12` | 1.014070 | $7,228,713.06 | $361,435.65 | $1,560,456.43 | wstETH depth | $0.1264 | $73,185.28 | $0.1364 |
| 1 | `0xca686974913389d42f3c5f61010503daccdb487a` | 1.018775 | $53,045,509.07 | $2,652,275.45 | $1,560,456.43 | wstETH depth | $0.1264 | $73,185.28 | $0.1364 |
| 5 | `0x08fc17a6a79c74cc6b59868fc503f4f228454e8f` | 1.000695 | $2,776,345.29 | $138,817.26 | $1,388,172.65 | 50% close factor | $0.1264 | $65,105.17 | $0.1364 |
| 6 | `0xe83f596297dc4ebbd97e7e17843716103cddbdf6` | 1.000754 | $3,470,841.46 | $173,542.07 | $1,238,354.87 | weETH depth | $0.1264 | $58,078.72 | $0.1364 |
| 6 | `0x1b5799899fce13c8ea3e22f1d825dbd22f3f7881` | 1.000897 | $3,992,792.56 | $199,639.63 | $1,238,354.87 | weETH depth | $0.1264 | $58,078.72 | $0.1364 |
| 6 | `0xbc812f5b591decb7289ca6d6dd569977bceea9e7` | 1.015092 | $4,151,978.21 | $207,598.91 | $1,238,354.87 | weETH depth | $0.1264 | $58,078.72 | $0.1364 |
| 6 | `0xee2826453a4fd5afeb7ceffeef3ffa2320081268` | 1.019897 | $16,164,318.45 | $808,215.92 | $1,238,354.87 | weETH depth | $0.1264 | $58,078.72 | $0.1364 |
| 10 | `0xd37505ca07d60a1d0e7a129efb245bb693034e89` | 1.000862 | $1,900,708.13 | $95,035.41 | $950,354.06 | 50% close factor | $0.1264 | $44,571.48 | $0.1364 |

Across all 23 hot accounts, total debt is $121,815,415.60 and the gross 5%
bonus on full debt is $6,090,770.78 (n=23 at block 26,665,344). Every one of
the 23 would clear the floor at its first-call size: the smallest expected net
is $5,497.17 (`0xb9ab…01f2`, repay $117,213.10, 50% of its $234,426.21 debt),
which is 40,295× the $0.136423 floor. The nearest account
`0x19647b0e6f6e3776378dac18047148d324472e02` at health 1.000687 ranks 14th:
repay $857,829.46, expected net $40,232.08. Rank 11 is `0x1a55…b158` at
$43,543.36, so the top-10 cut is clear.

### What moved since section 5

Both columns below are read-only chain reads from
`https://ethereum-rpc.publicnode.com` at the same blocks and times named in
section 5 (block 26,664,678, 2026-12-19 05:22:30 PST / 13:22:30 UTC) and this
section (block 26,665,344, 2026-12-19 07:35:59 PST / 15:35:59 UTC).

| Value | Section 5 (block 26,664,678) | Section 6 (block 26,665,344) | Change |
| --- | ---: | ---: | ---: |
| Block | 26,664,678 | 26,665,344 | +666 |
| Accounts at or under health 1.02 | 23 | 23 | 0 (same addresses) |
| Accounts at or below health 1.00 | 0 | 0 | 0 |
| Nearest health | 1.000692 | 1.000687 | −0.000005 |
| Gas price, spot (gwei) | 0.046754557 | 0.069202411 | +0.022447854 |
| ETH/USD | $1,562.54 | $1,562.05 | −$0.49 |
| Gas cost of one repay | $0.085441 | $0.126423 | +$0.040982 |
| Profit floor (gas + $0.01) | $0.095441 | $0.136423 | +$0.040982 |
| Top expected net | $73,881.88 | $73,185.28 | −$696.60 |
| Rank 10 expected net | $44,585.30 | $44,571.48 | −$13.82 |
| Total debt, 23 hot accounts | $121,853,074.04 | $121,815,415.60 | −$37,658.44 |
| Total 5% bonus, 23 hot accounts | $6,092,653.70 | $6,090,770.78 | −$1,882.92 |

**Plainly: nothing moved.** The hot list is the same 23 addresses, 0 of 95
accounts is at or below health 1.00, and the nearest account is the same one,
0.000005 lower. The only changes are two hours of carry drift and a gas price
rise from 0.047 to 0.069 gwei: the floor rose from $0.095441 to $0.136423, and
every hot account still clears it by four orders of magnitude. No liquidation
call is allowed today under the health-at-or-below-1.00 rule. Readiness was
not re-read for this section; the live blockers stand as in section 3.
