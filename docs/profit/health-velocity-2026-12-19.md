# Health velocity of the 23 hot accounts toward 1.00 - 19 December 2026

[← docs map](../INDEX.md)

Read-only health velocity measurement (m201) at one pinned block for the 23 hot
tracked accounts (health at or under 1.02). It measures how fast each account
moves toward health factor 1.00, using the tracked watch history and fresh
chain reads at 13 mainnet blocks spanning 24.073 hours. No key was read for
signing, no transaction was sent, no database row was written, and no code,
flag, swap path or test was changed.

## Answer in brief

- **No account is at or below health 1.00.** At head block 26,667,731
  (2026-12-19 15:34:11 PST, 23:34:11 UTC) the read returned 95 of 95 tracked
  accounts, 0 failed, 23 hot at or under 1.02 and 0 at or below 1.00. Source
  `https://cloudflare-eth.com`, read 2026-12-19 15:34:20 to 15:36:03 PST
  (23:34:20 to 23:36:03 UTC).
- **5 of 23 accounts are falling over the 6.013 hour window. 18 of 23 are not
  falling and have no ETA.** Over that window the 16 accounts with weETH as
  their best exit gained 1.324e-06 to 1.326e-06 health per hour, and 2 mixed
  accounts gained 2.406e-07 to 3.046e-07 per hour. Their health rose because
  collateral value gained slightly more than WETH debt cost. See "Not falling"
  below.
- **Three earliest crossings**, from the measured 6.013 hour change per hour,
  if prices and rates stay still:

| Order | Account | Health now | Change per hour | ETA (hours) | ETA California time | ETA UTC |
| --- | --- | ---: | ---: | ---: | --- | --- |
| 1 | `0x19647b0e6f6e3776378dac18047148d324472e02` | 1.000669062 | -2.249e-06 | 297.5 | 2027-01-01 01:04 PST | 2027-01-01 09:04 UTC |
| 2 | `0x08fc17a6a79c74cc6b59868fc503f4f228454e8f` | 1.000677234 | -2.249e-06 | 301.1 | 2027-01-01 04:42 PST | 2027-01-01 12:42 UTC |
| 3 | `0x91cfacede08eceb5c809baf8c8062bd7cc7f0faa` | 1.001181558 | -2.250e-06 | 525.1 | 2027-01-10 12:41 PST | 2027-01-10 20:41 UTC |

- **The other two falling accounts:** `0xe37ef305844d71d67b75b2c364b70a802fec9e5d`
  has ETA 4,961.1 hours (2027-07-14 08:42 PDT, 16:42 UTC) and
  `0xaaf5feaa9e5694b2b293e67558e2da8ea4b1fb13` has ETA 35,730.9 hours
  (2031-01-16 10:27 PST, 18:27 UTC).
- **The tracked watch history agrees on direction.** The 8 committed versions
  of `jobs/watch-mainnet/last.json` from 2026-12-19 09:10:48 to 14:32:09 PST
  (17:10:48 to 22:32:09 UTC) span 5.356 hours and show the same 5 accounts
  falling and the same 18 not falling.

## What was read, n, window, source and time

Head block 26,667,731 was stamped 2026-12-19 15:34:11 PST (23:34:11 UTC),
hash `0x8377966c9daedfcb1be84ae6ef3166565367fce13a6404097b19f380aef66134`.
The probe ran from 2026-12-19 15:34:20.815 to 15:36:03.934 PST
(23:34:20.815 to 23:36:03.934 UTC). Every time below is California time (PST =
UTC-8 in December and January; PDT = UTC-7 in July 2027) and UTC.

| Read | n | Window | Source | Blocks | Time (California) | Time (UTC) |
| --- | --- | --- | --- | --- | --- | --- |
| Fresh `getUserAccountData().healthFactor` for all 95 tracked accounts at 13 blocks | 13 blocks x 95 = 1,235 reads, 0 failed | 2026-12-18 15:29:47 PST to 2026-12-19 15:34:11 PST (24.073 h) | `https://cloudflare-eth.com` | 26,660,531 to 26,667,731 | 2026-12-19 15:34:20 to 15:36:03 PST | 2026-12-19 23:34:20 to 23:36:03 UTC |
| Cross-check of the 23 hot accounts at 3 blocks | 3 blocks x 23 = 69 reads, 0 failed, 0 mismatches | same window | `https://mainnet.gateway.tenderly.co` | 26,660,531, 26,664,131, 26,667,731 | 2026-12-19 15:34:20 to 15:36:03 PST | 2026-12-19 23:34:20 to 23:36:03 UTC |
| Cross-check of the 23 hot accounts at head | 23 reads, 0 failed, 0 mismatches | head block | `https://eth.drpc.org` | 26,667,731 | 2026-12-19 15:35 PST | 2026-12-19 23:35 UTC |
| Cross-check of the 23 hot accounts at head | 23 reads, 0 failed, 0 mismatches | head block | `https://ethereum-rpc.publicnode.com` | 26,667,731 | 2026-12-19 15:35 PST | 2026-12-19 23:35 UTC |
| Tracked watch history: committed `jobs/watch-mainnet/last.json` snapshots | 8 snapshots x 95 accounts = 760 recorded reads; each snapshot reports 95 checked, 95 read, 0 failed, 23 hot, 0 below 1.00 | 2026-12-19 09:10:48 to 14:32:09 PST (5.356 h) | local git history of `jobs/watch-mainnet/last.json` (commits 87f085a, 14017fb, 1ced8b4, 7760a42, 516586d, 8a05044, 8f34921, dd54215) | 26,665,819 to 26,667,421 | read times 09:10:48 to 14:32:09 PST | 17:10:48 to 22:32:09 UTC |

`https://ethereum-rpc.publicnode.com` and `https://ethereum.publicnode.com`
refused archive state calls older than the head block with HTTP 403, code
-32602, "Archive requests require a personal token. Get one at:
https://www.allnodes.com/publicnode". Publicnode was therefore used only at the
head block. All 13 historical blocks were read on `https://cloudflare-eth.com`
with tenderly and drpc cross-checks. No value in this document is a zero for a
failed read.

The 13 sample blocks were spaced 600 blocks apart (about 2 hours). All 95
accounts were read at every block; the 23 accounts at or under 1.02 at head
were the same 23 hot accounts at every sample.

| Block | Timestamp (California) | Timestamp (UTC) |
| ---: | --- | --- |
| 26,660,531 | 2026-12-18 15:29:47 PST | 2026-12-18 23:29:47 UTC |
| 26,661,131 | 2026-12-18 17:29:47 PST | 2026-12-19 01:29:47 UTC |
| 26,661,731 | 2026-12-18 19:30:47 PST | 2026-12-19 03:30:47 UTC |
| 26,662,331 | 2026-12-18 21:30:59 PST | 2026-12-19 05:30:59 UTC |
| 26,662,931 | 2026-12-18 23:31:11 PST | 2026-12-19 07:31:11 UTC |
| 26,663,531 | 2026-12-19 01:31:59 PST | 2026-12-19 09:31:59 UTC |
| 26,664,131 | 2026-12-19 03:32:23 PST | 2026-12-19 11:32:23 UTC |
| 26,664,731 | 2026-12-19 05:32:59 PST | 2026-12-19 13:32:59 UTC |
| 26,665,331 | 2026-12-19 07:33:11 PST | 2026-12-19 15:33:11 UTC |
| 26,665,931 | 2026-12-19 09:33:23 PST | 2026-12-19 17:33:23 UTC |
| 26,666,531 | 2026-12-19 11:33:23 PST | 2026-12-19 19:33:23 UTC |
| 26,667,131 | 2026-12-19 13:33:59 PST | 2026-12-19 21:33:59 UTC |
| 26,667,731 | 2026-12-19 15:34:11 PST | 2026-12-19 23:34:11 UTC |

## Basis of the estimate

Health is `getUserAccountData().healthFactor` from Aave pool
`0x87870Bca3F3fD6335C3F4ce8392D69350B4fA4E2`, read as the raw 1e18-scaled
integer and shown to 9 decimals.

- **Primary window: 6.013 hours.** Block 26,665,931 at 2026-12-19 17:33:23 UTC
  (09:33:23 PST) to head block 26,667,731 at 23:34:11 UTC (15:34:11 PST).
- **Change per hour** = (health at head - health at block 26,665,931) / 6.013.
  The arithmetic uses the raw integers, then the result is rounded for display.
- **Falling** means the change per hour is negative. **ETA hours** = (1.00 -
  health now) / |change per hour|. The ETA time is the head block time plus
  the ETA hours, converted to California time and UTC.
- **Where the change per hour is zero or positive, the account is not falling
  and no ETA is given.**
- **The estimate is linear.** It assumes the measured 6.013 hour change per
  hour continues, with no further collateral price move and no change in the
  WETH borrow rate. It is not a price forecast.
- **The 24.073 hour window is context only.** It shows that collateral price
  moves dominate health. For example, 24 hours earlier health was 1.038681 for
  `0x19647b0e6f6e3776378dac18047148d324472e02`, 1.022556 for
  `0x08fc17a6a79c74cc6b59868fc503f4f228454e8f`, 1.083403 for
  `0xaaf5feaa9e5694b2b293e67558e2da8ea4b1fb13` and 1.021619 for
  `0x2de2ee9153e603a5ca98d6fbfde23e00a44a4a12`. A single price move can
  change health far more than one day of carry. The ETA uses the 6.013 hour
  window, not the 24 hour slope.
- **Tracked watch column:** change per hour from the first to the last
  committed watch snapshot, (health at block 26,667,421 - health at block
  26,665,819) / 5.356. Watch JSON stores 6 decimals, so this column has coarse
  rounding and is used as a direction check only.

## Health velocity for the 23 hot accounts

All values at head block 26,667,731, source `https://cloudflare-eth.com`,
cross-checked on tenderly, drpc and publicnode with 0 mismatches, read
2026-12-19 15:34:20 to 15:36:03 PST (23:34:20 to 23:36:03 UTC). Health 6.013
hours ago is the read at block 26,665,931 (2026-12-19 17:33:23 UTC). "Tracked
watch" is the change per hour over the 5.356 hour committed watch window
(17:10:48 to 22:32:09 UTC). ETA is given only for falling accounts.

| Account | Health now | Health 6.013 h ago | Change per hour (6.013 h) | Tracked watch change per hour (5.356 h) | ETA to 1.00 (hours) | ETA California time | ETA UTC | Status |
| --- | ---: | ---: | ---: | ---: | ---: | --- | --- | --- |
| `0x19647b0e6f6e3776378dac18047148d324472e02` | 1.000669062 | 1.000682586 | -2.249e-06 | -2.241e-06 | 297.5 | 2027-01-01 01:04 PST | 2027-01-01 09:04 UTC | falling |
| `0x08fc17a6a79c74cc6b59868fc503f4f228454e8f` | 1.000677234 | 1.000690758 | -2.249e-06 | -2.241e-06 | 301.1 | 2027-01-01 04:42 PST | 2027-01-01 12:42 UTC | falling |
| `0xe83f596297dc4ebbd97e7e17843716103cddbdf6` | 1.000779183 | 1.000771222 | +1.324e-06 | +1.680e-06 | none | none | none | not falling |
| `0x47f6604c7e2a5ae066b9272dfd693dac5ca65292` | 1.000780868 | 1.000772907 | +1.324e-06 | +1.867e-06 | none | none | none | not falling |
| `0x6ddb8eac7ad4f906d6de85a2faa9018eeeb9cadc` | 1.000820084 | 1.000812122 | +1.324e-06 | +1.867e-06 | none | none | none | not falling |
| `0x25d84ad48ec789cf91b2d0b288cdbbd1a9819191` | 1.000841158 | 1.000833196 | +1.324e-06 | +1.680e-06 | none | none | none | not falling |
| `0x35cc2deae6c2f9f36ab9c3715e86c1733f5d8804` | 1.000844597 | 1.000836635 | +1.324e-06 | +1.680e-06 | none | none | none | not falling |
| `0xafbf278e06d2269aba2a4898afbab2ecb2584924` | 1.000848136 | 1.000840174 | +1.324e-06 | +1.680e-06 | none | none | none | not falling |
| `0x4998ff53c34e25495c21652be7ce63b0e40b0995` | 1.000850318 | 1.000842356 | +1.324e-06 | +1.680e-06 | none | none | none | not falling |
| `0xd37505ca07d60a1d0e7a129efb245bb693034e89` | 1.000887060 | 1.000879098 | +1.324e-06 | +1.867e-06 | none | none | none | not falling |
| `0x1b5799899fce13c8ea3e22f1d825dbd22f3f7881` | 1.000922469 | 1.000914506 | +1.324e-06 | +1.680e-06 | none | none | none | not falling |
| `0x91cfacede08eceb5c809baf8c8062bd7cc7f0faa` | 1.001181558 | 1.001195089 | -2.250e-06 | -2.241e-06 | 525.1 | 2027-01-10 12:41 PST | 2027-01-10 20:41 UTC | falling |
| `0xb9ab2491935fba03920cd66c206aa98a25c501f2` | 1.001220402 | 1.001212437 | +1.325e-06 | +1.680e-06 | none | none | none | not falling |
| `0x1a557354c5b8d7df38ea914209e416dc7065b158` | 1.001369343 | 1.001361377 | +1.325e-06 | +1.680e-06 | none | none | none | not falling |
| `0xe264b8fc58aede758399adb3859418bc598cf8ee` | 1.001448752 | 1.001440785 | +1.325e-06 | +1.867e-06 | none | none | none | not falling |
| `0x525fa73b7ae1d048aeeb339fab32f5e6f79e47f2` | 1.001574462 | 1.001566494 | +1.325e-06 | +1.680e-06 | none | none | none | not falling |
| `0xba482cae263659b3226c919b9229a27c76217d7d` | 1.002031918 | 1.002023947 | +1.326e-06 | +1.867e-06 | none | none | none | not falling |
| `0xe37ef305844d71d67b75b2c364b70a802fec9e5d` | 1.011275520 | 1.011289187 | -2.273e-06 | -2.427e-06 | 4,961.1 | 2027-07-14 08:42 PDT | 2027-07-14 16:42 UTC | falling |
| `0xaaf5feaa9e5694b2b293e67558e2da8ea4b1fb13` | 1.011426331 | 1.011428254 | -3.198e-07 | -1.867e-07 | 35,730.9 | 2031-01-16 10:27 PST | 2031-01-16 18:27 UTC | falling |
| `0x2de2ee9153e603a5ca98d6fbfde23e00a44a4a12` | 1.014083202 | 1.014081370 | +3.046e-07 | +5.601e-07 | none | none | none | not falling |
| `0xbc812f5b591decb7289ca6d6dd569977bceea9e7` | 1.015117433 | 1.015109357 | +1.343e-06 | +1.680e-06 | none | none | none | not falling |
| `0xca686974913389d42f3c5f61010503daccdb487a` | 1.018790661 | 1.018789215 | +2.406e-07 | +5.601e-07 | none | none | none | not falling |
| `0xee2826453a4fd5afeb7ceffeef3ffa2320081268` | 1.019922812 | 1.019914698 | +1.349e-06 | +1.867e-06 | none | none | none | not falling |

## Not falling: the 18 accounts with no ETA

Eighteen of the 23 hot accounts are **not falling** over the measured 6.013
hour window. Their health rose, with a change per hour between +2.406e-07 and
+1.349e-06. The document gives no ETA for them and does not invent one.

The cause is visible in the same reads. Over the 6.013 hour window, total debt
and total collateral in USD both rose about 1.897% for every account, tracking
the ETH/USD move; health is a ratio, so that common move cancels. The 16
accounts with weETH as their best exit at the baseline snapshot rose 1.324e-06
to 1.326e-06 per hour: weETH gained about 0.0008% against WETH, a little more
than the WETH borrow cost of about 0.0014% over 6.013 hours. The 7 wstETH-led
accounts moved down or near flat: 5 fell between -3.198e-07 and -2.273e-06 per
hour, and 2 mixed accounts (`0x2de2ee91...4a12` and `0xca686974...487a`) rose
+3.046e-07 and +2.406e-07 per hour because their weETH share offset the carry.

The committed watch history shows the same split. Between 12:17:38 and
12:34:55 PST the weETH-led accounts gained about 0.000020 health in one step,
which is why their 5.356 hour tracked change is positive. After that step, in
the last 2 hours before head, all 23 accounts drift down at about -2.25e-06 to
-2.29e-06 per hour from borrow carry alone. That 2 hour drift is shorter than
the 6 hour window and is not used for an ETA here.

## Tracked watch history used

`jobs/watch-mainnet/last.json` is the canonical watch output. Eight committed
versions exist in the git history of this branch and main. Each reports 95
checked, 95 read, 0 failed, 89 with debt, 6 zero debt, 23 hot and 0 at or below
health 1.00.

| Block | Read time (California) | Read time (UTC) | Commit |
| ---: | --- | --- | --- |
| 26,665,819 | 2026-12-19 09:10:48 PST | 2026-12-19 17:10:48 UTC | 87f085a |
| 26,666,034 | 2026-12-19 09:54:04 PST | 2026-12-19 17:54:04 UTC | 14017fb |
| 26,666,342 | 2026-12-19 10:55:50 PST | 2026-12-19 18:55:50 UTC | 1ced8b4 |
| 26,666,695 | 2026-12-19 12:06:15 PST | 2026-12-19 20:06:15 UTC | 7760a42 |
| 26,666,752 | 2026-12-19 12:17:38 PST | 2026-12-19 20:17:38 UTC | 516586d |
| 26,666,836 | 2026-12-19 12:34:55 PST | 2026-12-19 20:34:55 UTC | 8a05044 |
| 26,667,242 | 2026-12-19 13:56:21 PST | 2026-12-19 21:56:21 UTC | 8f34921 |
| 26,667,421 | 2026-12-19 14:32:09 PST | 2026-12-19 22:32:09 UTC | dd54215 |

## What this means for the first real send

No account is liquidatable at block 26,667,731: 0 of 95 tracked accounts is at
or below health 1.00, and the lowest health is 1.000669062 at
`0x19647b0e6f6e3776378dac18047148d324472e02`. The three earliest linear ETAs
are 297.5, 301.1 and 525.1 hours away if prices and rates stay still, and a
collateral price fall can bring a crossing much sooner than those ETAs. The
previous readiness read in [mainnet-gap-2026-12-19.md](mainnet-gap-2026-12-19.md)
at block 26,664,059 (2026-12-19 03:18:01 to 03:18:03 PST) still applies:
`READINESS: FAIL 35/40`, because the keeper signer is the old operator while
the live operator is `0x7e0E77002DDb8482707086F9e3d97c8F9cd1350f`. Readiness
was not re-run here because preflight loads the signer secret and this task
does not read secrets.

What is needed from Chenzo:

- Load the live operator key for
  `0x7e0E77002DDb8482707086F9e3d97c8F9cd1350f` on the phone with a hidden
  prompt and run `keeper status` until `READINESS: PASS 40/40` with no FAIL
  and no WARN. Do not put the key in chat or a file.
- Keep the watch running and wait for a fresh read with a tracked borrower at
  or below health 1.00 and every safety gate green. No transaction was sent in
  this run and no money moved.
