# Crossing watch: 30-day 1-hour fall rate for the 25 reliquidation focus accounts, 2026-12-22

Read-only: no signing, no send, no key, no Supabase writes. Follows `docs/aave/RELIQUIDATION-FOCUS-2026-12-22.md` (m286); the focus list is its 25 rows at block 26686469 (2026-12-22 06:14:39 PST).

## Read facts

| Item | Value | Source and time |
| --- | --- | --- |
| Head block | 26686680 (`0x70379ca659362f0dd26dca982d6f754f3e073f170e1964d2ca652cfdcdf8b25f`) | `https://eth.drpc.org`; block time 2026-12-22 06:56:35 PST (2026-12-22T14:56:35.000Z) |
| Read time (California) | 2026-12-22 06:56:46 PST | 2026-12-22T14:56:46.730Z |
| History window (last 30 days) | 2026-11-22T14:51:59.000Z to 2026-12-22T14:51:59.000Z (2026-11-22 06:51:59 PST to 2026-12-22 06:51:59 PST) | 720 hourly windows (721 samples per account, 18025 samples expected in total) |
| History method | Multicall3 aggregate3 of 25 getUserAccountData calls per hourly block, viem decode | archive hosts `https://eth.drpc.org`, `https://mainnet.gateway.tenderly.co`, `https://eth-mainnet.public.blastapi.io` |
| History samples recorded | 18025 of 18025 (17469 usable, 556 without usable health) | `data/discovery/crossing-history-2026-12-22.json` |
| History read failures | none | failed samples stay null and break their windows |
| First current read (method A) | Multicall3 aggregate3 of 25 getUserAccountData calls, viem decode | `https://eth.drpc.org`, one eth_call carrying 25 getUserAccountData calls, at block 26686680 |
| Second current read (method B) | direct eth_call getUserAccountData, raw 6-word decode | `https://ethereum-rpc.publicnode.com`, 25 eth_calls, one per account, at block 26686680 |

| Rule | Value |
| --- | --- |
| NEAR LINE threshold | health below 1.02, only with two agreeing reads |
| Agree limit between the two reads | 0.001 in health; a larger gap is UNVERIFIED, never averaged, never alerted |
| Fall threshold | 0.005 health points within one 1-hour window (1e-12 rounding tolerance) |
| 1-hour window | two consecutive hourly samples whose timestamps are 55 to 65 minutes apart, both with usable health |
| Rate | windows with a fall of 0.005 or more / windows counted x 100; no window counted is NO DATA, never 0 percent |
| One-send bonus | 5% liquidation bonus x 50% close factor x debt = 2.5% of debt (`src/liquidation-math.ts`); nominal 5% of full debt is shown beside it |

## 30-day crossing rate, all 25 focus accounts

| Rank | Address | Windows counted | Windows with fall >= 0.005 | Rate | Biggest fall in one hour | Samples valid / recorded | Status |
| ---: | --- | ---: | ---: | ---: | ---: | ---: | --- |
| 1 | `0xc70ad21c69cbf3631637f2796a42e94c42013810` | 720 | 187 | 25.97% | 0.074863 | 721 / 721 | OK (720 of 720 hourly windows) |
| 2 | `0xee2826453a4fd5afeb7ceffeef3ffa2320081268` | 720 | 1 | 0.14% | 0.119942 | 721 / 721 | OK (720 of 720 hourly windows) |
| 3 | `0x2bd72f8fb377337c9cc16da4dd2dd274537ffb82` | 720 | 184 | 25.56% | 0.087762 | 721 / 721 | OK (720 of 720 hourly windows) |
| 4 | `0x2269ce2753e2967dd5322a56188c3d24435b3588` | 720 | 188 | 26.11% | 0.074460 | 721 / 721 | OK (720 of 720 hourly windows) |
| 5 | `0x34d1231f15da58762a84ead35242896e7fec4ac1` | 720 | 189 | 26.25% | 0.058991 | 721 / 721 | OK (720 of 720 hourly windows) |
| 6 | `0xc3fe8b63ea05e8e27b3f3358d646915d7ed931e4` | 720 | 188 | 26.11% | 0.070205 | 721 / 721 | OK (720 of 720 hourly windows) |
| 7 | `0xa5a1f624e58269f4e0891ad3202c10bd307c3b5d` | 370 | 86 | 23.24% | 0.066713 | 371 / 721 | OK (370 of 720 hourly windows) |
| 8 | `0xf183d5af0552e4a3da385e89c87a46bb09d348ea` | 720 | 181 | 25.14% | 0.631875 | 721 / 721 | OK (720 of 720 hourly windows) |
| 9 | `0x79792c512d1029a640c86f20c9d30ef3643d4d38` | 720 | 0 | 0.00% | 0.001019 | 721 / 721 | OK (720 of 720 hourly windows) |
| 10 | `0x3313495b01228b95ae6b0103ce9e4161a32202bf` | 720 | 5 | 0.69% | 0.009403 | 721 / 721 | OK (720 of 720 hourly windows) |
| 11 | `0xeea0c0e6f8e327bb02231c8ff996b21797d13202` | 720 | 186 | 25.83% | 0.076496 | 721 / 721 | OK (720 of 720 hourly windows) |
| 12 | `0xb09daaff1539630a422c676e3456149cceddc09f` | 720 | 1 | 0.14% | 0.005878 | 721 / 721 | OK (720 of 720 hourly windows) |
| 13 | `0xed1ab35b1d885b561b516dfefbe925b7aa93ad99` | 720 | 185 | 25.69% | 0.159740 | 721 / 721 | OK (720 of 720 hourly windows) |
| 14 | `0x63458fb697d5195b0c2c13f1271c71f564884772` | 720 | 137 | 19.03% | 0.682050 | 721 / 721 | OK (720 of 720 hourly windows) |
| 15 | `0x18c7f129039e2722484024c404e21982a49f4e49` | 720 | 142 | 19.72% | 0.111724 | 721 / 721 | OK (720 of 720 hourly windows) |
| 16 | `0x1ded480959ac0ccc36757e26d10f83df44eae808` | 720 | 4 | 0.56% | 0.021830 | 721 / 721 | OK (720 of 720 hourly windows) |
| 17 | `0x38e3c92a543ed6c87eaed33bcba04b9d30291220` | 720 | 187 | 25.97% | 0.078086 | 721 / 721 | OK (720 of 720 hourly windows) |
| 18 | `0x9ff679ef5e663a223c5ef07fd191e9e7eda90de5` | 514 | 70 | 13.62% | 0.238066 | 515 / 721 | OK (514 of 720 hourly windows) |
| 19 | `0x3ca0d0337063d3973f706988401aaab5fe770a80` | 720 | 190 | 26.39% | 0.179718 | 721 / 721 | OK (720 of 720 hourly windows) |
| 20 | `0x6dc28076d3a1b2f27ba9d0489307ff72fca8bdd4` | 720 | 178 | 24.72% | 0.068615 | 721 / 721 | OK (720 of 720 hourly windows) |
| 21 | `0xacf3e66f755bafb3e9fab16907c666ae87f1561f` | 720 | 0 | 0.00% | 0.000001 | 721 / 721 | OK (720 of 720 hourly windows) |
| 22 | `0xe4d85925f3fb0e4a70606f00bcb9bc5e25f0b083` | 720 | 0 | 0.00% | 0.000002 | 721 / 721 | OK (720 of 720 hourly windows) |
| 23 | `0x590a071c877576529fd37088c76dedaac362a8ed` | 720 | 1 | 0.14% | 0.053047 | 721 / 721 | OK (720 of 720 hourly windows) |
| 24 | `0x360b9df71da3b4271c04d61e4c038e3784158ab7` | 720 | 0 | 0.00% | 0.000002 | 721 / 721 | OK (720 of 720 hourly windows) |
| 25 | `0x5fbfd8282398446029e7a58987becf73e9a2f6cc` | 720 | 186 | 25.83% | 0.052296 | 721 / 721 | OK (720 of 720 hourly windows) |

## Short list: measured fall of 0.005 or more in one hour

**21 of 25** focus accounts have at least one recorded 1-hour fall of 0.005 or more in the last 30 days. Debt, health now and bonus come from the fresh verified reads at block 26686680.

| Rank | Address | Windows with fall >= 0.005 (of counted) | Biggest fall in one hour | Debt USD | Health now | Expected 5% bonus USD (one send) | Nominal 5% of full debt USD |
| ---: | --- | ---: | ---: | ---: | ---: | ---: | ---: |
| 19 | `0x3ca0d0337063d3973f706988401aaab5fe770a80` | 190 (of 720) | 0.179718 | $140,488.17 | 1.070197 | $3,512.20 | $7,024.41 |
| 5 | `0x34d1231f15da58762a84ead35242896e7fec4ac1` | 189 (of 720) | 0.058991 | $12,596,354.35 | 1.074912 | $314,908.86 | $629,817.72 |
| 4 | `0x2269ce2753e2967dd5322a56188c3d24435b3588` | 188 (of 720) | 0.074460 | $12,841,842.39 | 1.075344 | $321,046.06 | $642,092.12 |
| 6 | `0xc3fe8b63ea05e8e27b3f3358d646915d7ed931e4` | 188 (of 720) | 0.070205 | $11,834,431.78 | 1.074929 | $295,860.79 | $591,721.59 |
| 17 | `0x38e3c92a543ed6c87eaed33bcba04b9d30291220` | 187 (of 720) | 0.078086 | $241,561.78 | 1.129426 | $6,039.04 | $12,078.09 |
| 1 | `0xc70ad21c69cbf3631637f2796a42e94c42013810` | 187 (of 720) | 0.074863 | $62,926,815.70 | 1.075195 | $1,573,170.39 | $3,146,340.78 |
| 11 | `0xeea0c0e6f8e327bb02231c8ff996b21797d13202` | 186 (of 720) | 0.076496 | $363,003.38 | 1.044788 | $9,075.08 | $18,150.17 |
| 25 | `0x5fbfd8282398446029e7a58987becf73e9a2f6cc` | 186 (of 720) | 0.052296 | $383,085.21 | 1.142902 | $9,577.13 | $19,154.26 |
| 13 | `0xed1ab35b1d885b561b516dfefbe925b7aa93ad99` | 185 (of 720) | 0.159740 | $261,753.93 | 1.060867 | $6,543.85 | $13,087.70 |
| 3 | `0x2bd72f8fb377337c9cc16da4dd2dd274537ffb82` | 184 (of 720) | 0.087762 | $25,399,511.98 | 1.075042 | $634,987.80 | $1,269,975.60 |
| 8 | `0xf183d5af0552e4a3da385e89c87a46bb09d348ea` | 181 (of 720) | 0.631875 | $1,338,796.21 | 1.059833 | $33,469.91 | $66,939.81 |
| 20 | `0x6dc28076d3a1b2f27ba9d0489307ff72fca8bdd4` | 178 (of 720) | 0.068615 | $84,257.01 | 1.044312 | $2,106.43 | $4,212.85 |
| 15 | `0x18c7f129039e2722484024c404e21982a49f4e49` | 142 (of 720) | 0.111724 | $147,980.09 | 1.066274 | $3,699.50 | $7,399.00 |
| 14 | `0x63458fb697d5195b0c2c13f1271c71f564884772` | 137 (of 720) | 0.682050 | $159,744.60 | 1.192356 | $3,993.61 | $7,987.23 |
| 7 | `0xa5a1f624e58269f4e0891ad3202c10bd307c3b5d` | 86 (of 370) | 0.066713 | $6,006,433.84 | 1.075208 | $150,160.85 | $300,321.69 |
| 18 | `0x9ff679ef5e663a223c5ef07fd191e9e7eda90de5` | 70 (of 514) | 0.238066 | $146,031.23 | 1.184961 | $3,650.78 | $7,301.56 |
| 10 | `0x3313495b01228b95ae6b0103ce9e4161a32202bf` | 5 (of 720) | 0.009403 | $680,436.37 | 1.019600 | $17,010.91 | $34,021.82 |
| 16 | `0x1ded480959ac0ccc36757e26d10f83df44eae808` | 4 (of 720) | 0.021830 | $112,706.67 | 1.061174 | $2,817.67 | $5,635.33 |
| 2 | `0xee2826453a4fd5afeb7ceffeef3ffa2320081268` | 1 (of 720) | 0.119942 | $15,230,554.82 | 1.019965 | $380,763.87 | $761,527.74 |
| 23 | `0x590a071c877576529fd37088c76dedaac362a8ed` | 1 (of 720) | 0.053047 | $54,447.50 | 1.159634 | $1,361.19 | $2,722.38 |
| 12 | `0xb09daaff1539630a422c676e3456149cceddc09f` | 1 (of 720) | 0.005878 | $297,549.54 | 1.053404 | $7,438.74 | $14,877.48 |

**Most frequent faller:** rank 19 `0x3ca0d0337063d3973f706988401aaab5fe770a80` fell by 0.005 or more in 190 of 720 counted hours (rate 26.39%), biggest 1-hour fall 0.179718.

## NEAR LINE alerts

2 focus account(s) are NEAR LINE (two agreeing reads, health below 1.02). Each line below is the exact stdout line emitted by `npm run crossing:watch`; no line is emitted for an account without two agreeing reads.

```text
NEAR LINE 0xee2826453a4fd5afeb7ceffeef3ffa2320081268 health 1.019965 debt $15,230,554.82 bonus $380,763.87 (one send)
NEAR LINE 0x3313495b01228b95ae6b0103ce9e4161a32202bf health 1.019600 debt $680,436.37 bonus $17,010.91 (one send)
```

## Schedule: hourly history append

The history file keeps growing with one appended sample per account per hour. The shipped systemd units are `deploy/systemd/aave-keeper-crossing-watch.service` and `deploy/systemd/aave-keeper-crossing-watch.timer`; the timer runs `OnCalendar=hourly` with `Persistent=true`. The interval is hourly because the history is an hourly sample per account and the 1-hour window rule connects consecutive samples 55 to 65 minutes apart.

Exact one-line command from the repository root:

```bash
npm run crossing:watch -- --append-history
```

Enable it on the phone or laptop that holds the checkout (this workspace did not install the timer):

```bash
mkdir -p ~/.config/systemd/user
cp deploy/systemd/aave-keeper-crossing-watch.service deploy/systemd/aave-keeper-crossing-watch.timer ~/.config/systemd/user/
systemctl --user daemon-reload
systemctl --user enable --now aave-keeper-crossing-watch.timer
```

This schedule is not live yet. It needs one action from Chenzo: enable `aave-keeper-crossing-watch.timer` on the host with the checkout. Each run reads the current head and the 25 focus accounts (read-only, no key), appends one sample per account, keeps every prior sample, and refuses a duplicate or older sample with a loud error.

## Counts

| Item | Value |
| --- | ---: |
| Focus accounts | 25 |
| Accounts with a measured rate (OK) | 25 |
| Accounts with NO DATA | 0 |
| Short list accounts (fall >= 0.005 in one hour) | 21 |
| NEAR LINE accounts alerted | 2 |
| Current reads VERIFIED | 25 |
| Current reads UNVERIFIED or FAILED | 0 |
| 1-hour windows counted (all accounts) | 17444 |
| Windows with fall >= 0.005 (all accounts) | 2676 |
| Other read failures and notes | none |

## Limits

- History is one health read per hourly target block (721 samples per account over 30 days), so a fall and recovery inside one hour between samples is not seen. A missing or failed sample breaks every window that touches it; those windows are not counted. A sample whose health factor is at the maximum uint value (no debt) is no usable health, never zero.
- The rate is the measured frequency over the last 30 days, not a forecast. Health moves with collateral prices and interest.
- Debt, health now and bonus come from the two current reads at one pinned block; the 30-day history is not re-verified by a second method.
- The expected bonus assumes a crossing near 0.99 health with a 50% close factor and a 5% liquidation bonus; reserve bonuses and the small-position close-factor exception (under $2,000) vary, and swap cost, slippage and flash fee are not deducted.
- Read-only: no sign, no send, no key, no Supabase write.
