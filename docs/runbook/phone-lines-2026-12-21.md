# Phone lines check, 2026-12-21

Read date: 2026-12-21 PT. Base: `origin/main` at `92214c5` merged with the chat
branch at `5412eaa` (`freebuff/5a81bbb1ee2aebaff7c0a30b`). This check is
read-only: no send, no money moved, no key value printed, no live Supabase write.

Rule applied on every row: each value carries its source and its California
(`America/Los_Angeles`) read time. A failed read is marked FAILED and its old
number is not kept.

## 1. The three phone scripts

| Line | npm script (`package.json` line) | Runs | What it does | Source | Read time (America/Los_Angeles) |
| --- | --- | --- | --- | --- | --- |
| 1 | `"phone:sql"` at `package.json:150` | `node scripts/phone-sql.mjs` | Applies `db/log_accountability_v1.sql`, `db/outcome_logs_v1.sql`, `db/shared_runbook_v1.sql` and `db/shared_ledger_v1.sql` to Supabase project `cgahfflzotplqsanetbb` through the Management API. | `package.json:150`; `scripts/phone-sql.mjs:8-9,24` | 2026-12-21 14:03:33 PST |
| 2 | `"phone:jobs"` at `package.json:151` | `node scripts/phone-jobs.mjs` | Runs `npm run -s runbook:sync`, then `job:accountability`, then `job:profit-report` once each and stops on the first failure. | `package.json:151`; `scripts/phone-jobs.mjs:18-22` | 2026-12-21 14:03:33 PST |
| 3 | `"phone:live"` at `package.json:152` | `node --import tsx scripts/phone-live.ts` | Checks env names, validates the key matches `OPERATOR_ADDRESS`, prints the operator ETH balance, refuses below 0.005 ETH, stops old keepers, starts LIVE through `deploy/termux/finish-mainnet.sh` and runs `keeper:alive`. | `package.json:152`; `scripts/phone-live.ts:53-108` | 2026-12-21 14:03:33 PST |

The three one-line phone commands are in `docs/PHONE-LINES.md`
(`docs/PHONE-LINES.md:14`, `docs/PHONE-LINES.md:24`, `docs/PHONE-LINES.md:37`,
read at 2026-12-21 14:03:33 PST):

```bash
cd "$HOME/aave-keeper-base" && npm run -s phone:sql
```

```bash
cd "$HOME/aave-keeper-base" && npm run -s phone:jobs
```

```bash
cd "$HOME/aave-keeper-base" && RPC_URL=https://ethereum-rpc.publicnode.com npm run -s phone:live
```

## 2. Environment names, in lookup order

### Line 1: `phone:sql` (`scripts/phone-sql.mjs`)

| Order | Name | Source (code line) | Required or optional | Read time (America/Los_Angeles) |
| --- | --- | --- | --- | --- |
| 1 | `SUPABASE_ACCESS_TOKEN` | `scripts/phone-sql.mjs:11` — `return (env.SUPABASE_ACCESS_TOKEN ?? '').trim() === '' ? 'SUPABASE_ACCESS_TOKEN' : undefined;` | Required | 2026-12-21 14:03:33 PST |
| 2 | `SUPABASE_MANAGEMENT_URL` | `scripts/phone-sql.mjs:17` — `const base = (process.env.SUPABASE_MANAGEMENT_URL ?? 'https://api.supabase.com').replace(/\/$/, '');` | Optional, default `https://api.supabase.com` | 2026-12-21 14:03:33 PST |

Cannot run without: `SUPABASE_ACCESS_TOKEN`. When it is missing the line prints
`FAILED phone sql: missing SUPABASE_ACCESS_TOKEN` (`scripts/phone-sql.mjs:15`)
and exits 1. Source: `scripts/phone-sql.mjs:15`, read at 2026-12-21 14:03:33 PST.

### Line 2: `phone:jobs` (`scripts/phone-jobs.mjs`)

| Order | Name | Source (code line) | Required or optional | Read time (America/Los_Angeles) |
| --- | --- | --- | --- | --- |
| 1 | `SUPABASE_URL` | `scripts/phone-jobs.mjs:8` — `const URL_NAMES = ['SUPABASE_URL', 'NEXT_PUBLIC_SUPABASE_URL'];` then `scripts/phone-jobs.mjs:11` — `if (!URL_NAMES.some((name) => (env[name] ?? '').trim() !== '')) return 'SUPABASE_URL';` | Required (one of the two) | 2026-12-21 14:03:33 PST |
| 2 | `NEXT_PUBLIC_SUPABASE_URL` | `scripts/phone-jobs.mjs:8` and `scripts/phone-jobs.mjs:11` (same check) | Optional alias of `SUPABASE_URL` | 2026-12-21 14:03:33 PST |
| 3 | `SUPABASE_SERVICE_KEY` | `scripts/phone-jobs.mjs:9` — `const KEY_NAMES = ['SUPABASE_SERVICE_KEY', 'SUPABASE_SERVICE_ROLE_KEY', 'SUPABASE_SECRET_KEY', 'SUPABASE_KEY'];` then `scripts/phone-jobs.mjs:12` — `if (!KEY_NAMES.some((name) => (env[name] ?? '').trim() !== '')) return 'SUPABASE_SERVICE_KEY';` | Required (one of the four) | 2026-12-21 14:03:33 PST |
| 4 | `SUPABASE_SERVICE_ROLE_KEY` | `scripts/phone-jobs.mjs:9` and `scripts/phone-jobs.mjs:12` (same check) | Optional alias | 2026-12-21 14:03:33 PST |
| 5 | `SUPABASE_SECRET_KEY` | `scripts/phone-jobs.mjs:9` and `scripts/phone-jobs.mjs:12` (same check) | Optional alias | 2026-12-21 14:03:33 PST |
| 6 | `SUPABASE_KEY` | `scripts/phone-jobs.mjs:9` and `scripts/phone-jobs.mjs:12` (same check) | Optional alias | 2026-12-21 14:03:33 PST |

Cannot run without: a Supabase URL and a Supabase key. The first missing name
reported is `SUPABASE_URL` (`scripts/phone-jobs.mjs:11`) or
`SUPABASE_SERVICE_KEY` (`scripts/phone-jobs.mjs:12`). The line prints
`FAILED phone jobs: missing <name>` (`scripts/phone-jobs.mjs:17`) and exits 1
before any job starts. Source: `scripts/phone-jobs.mjs:11-12,17`, read at
2026-12-21 14:03:33 PST.

### Line 3: `phone:live` (`scripts/phone-live.ts`)

All seven names are checked together, in this order, by one list:

`scripts/phone-live.ts:14` — `export const LIVE_ENV_NAMES = ['RPC_URL', 'OWNER_ADDRESS', 'OPERATOR_ADDRESS', 'OPERATOR_PRIVATE_KEY', 'KEEPER_WEBHOOK_TOKEN', 'SUPABASE_URL', 'SUPABASE_SERVICE_KEY'] as const;`

`scripts/phone-live.ts:19` — `return LIVE_ENV_NAMES.find((name) => (env[name] ?? '').trim() === '');`

Source: `scripts/phone-live.ts:14,19`, read at 2026-12-21 14:03:33 PST.

| Order | Name | Source (code line) | Required or optional | Read time (America/Los_Angeles) |
| --- | --- | --- | --- | --- |
| 1 | `RPC_URL` | `scripts/phone-live.ts:14` and `scripts/phone-live.ts:19`; read again at `scripts/phone-live.ts:71` — `wei = await readOperatorBalance(process.env.RPC_URL!.trim(), address);` | Required | 2026-12-21 14:03:33 PST |
| 2 | `OWNER_ADDRESS` | `scripts/phone-live.ts:14` and `scripts/phone-live.ts:19` | Required | 2026-12-21 14:03:33 PST |
| 3 | `OPERATOR_ADDRESS` | `scripts/phone-live.ts:14` and `scripts/phone-live.ts:19`; compared at `scripts/phone-live.ts:62` — `if (address.toLowerCase() !== process.env.OPERATOR_ADDRESS!.trim().toLowerCase()) {` | Required | 2026-12-21 14:03:33 PST |
| 4 | `OPERATOR_PRIVATE_KEY` | `scripts/phone-live.ts:14` and `scripts/phone-live.ts:19`; read at `scripts/phone-live.ts:56` — `const key = process.env.OPERATOR_PRIVATE_KEY!.trim();` | Required | 2026-12-21 14:03:33 PST |
| 5 | `KEEPER_WEBHOOK_TOKEN` | `scripts/phone-live.ts:14` and `scripts/phone-live.ts:19` | Required | 2026-12-21 14:03:33 PST |
| 6 | `SUPABASE_URL` | `scripts/phone-live.ts:14` and `scripts/phone-live.ts:19` | Required | 2026-12-21 14:03:33 PST |
| 7 | `SUPABASE_SERVICE_KEY` | `scripts/phone-live.ts:14` and `scripts/phone-live.ts:19` | Required | 2026-12-21 14:03:33 PST |
| 8 | `DRY_RUN` | `scripts/phone-live.ts:50` — `if (offline && process.env.DRY_RUN !== '1') {` | Optional; must be `1` only for `--offline-rehearsal` | 2026-12-21 14:03:33 PST |

Cannot run without: every one of the seven names in the table. The line prints
`FAILED phone live: missing <first name in list order>`
(`scripts/phone-live.ts:54`) and exits 1. `SUPABASE_URL` and
`SUPABASE_SERVICE_KEY` are checked by these exact names only; the aliases from
line 2 are not read here. In the real run the line sets `LIVE=1`,
`DRY_RUN=false` and passes `RPC_URL` to the child scripts
(`scripts/phone-live.ts:97`). Source: `scripts/phone-live.ts:54,97`, read at
2026-12-21 14:03:33 PST.

## 3. Operator balance floor in `phone:live`

| Item | Value | Source | Read time (America/Los_Angeles) |
| --- | --- | --- | --- |
| Floor wei constant | `5_000_000_000_000_000n` wei | `scripts/phone-live.ts:15` — `export const OPERATOR_FLOOR_WEI = 5_000_000_000_000_000n;` | 2026-12-21 14:03:33 PST |
| Floor ETH constant | `'0.005'` ETH | `scripts/phone-live.ts:16` — `export const OPERATOR_FLOOR_ETH = '0.005';` | 2026-12-21 14:03:33 PST |
| Floor value | `0.005` ETH = `5,000,000,000,000,000` wei | `scripts/phone-live.ts:15-16` | 2026-12-21 14:03:33 PST |
| Refusal check | Returns `undefined` at or above the floor; otherwise returns the `FAILED REFUSED` text | `scripts/phone-live.ts:26-29` | 2026-12-21 14:03:33 PST |
| Enforcement and exit code | Prints the balance line, prints the two `FAILED` lines to stderr and exits `1`; no keeper is started and nothing is sent | `scripts/phone-live.ts:77-83` and `scripts/phone-live.ts:82` | 2026-12-21 14:03:33 PST |

When the balance is under the floor it prints two `FAILED` lines to stderr:

1. `FAILED REFUSED: operator ETH balance <eth> ETH (<wei> wei) at <address> is below 0.005 ETH. Nothing was sent. Fund the operator before live start.`
2. `FAILED STOP: operator below 0.005 ETH. No keeper was started and nothing was sent.`

Source and read time for those two lines: `scripts/phone-live.ts:77-83`, read at
2026-12-21 14:03:33 PST.

## 4. Does any line print a private key?

No. None of the three scripts prints `OPERATOR_PRIVATE_KEY` or any secret value.
All line numbers below were read at 2026-12-21 14:03:33 PST.

- `scripts/phone-sql.mjs`: the token is used only in the `authorization` header
  (`scripts/phone-sql.mjs:26`). Error text redacts it with
  `.split(token).join('[redacted]')` (`scripts/phone-sql.mjs:32`,
  `scripts/phone-sql.mjs:36`). No line logs the token.
- `scripts/phone-jobs.mjs`: it reads no secret value. It passes `process.env` to
  child processes (`scripts/phone-jobs.mjs:21`) and prints only step names and
  the final OK line (`scripts/phone-jobs.mjs:20`, `scripts/phone-jobs.mjs:22`,
  `scripts/phone-jobs.mjs:24`).
- `scripts/phone-live.ts`: the key is passed only to `parseKeyAddress` at
  `scripts/phone-live.ts:57`. The catch at `scripts/phone-live.ts:32` returns
  `undefined` and never prints the error text. An invalid key prints the fixed
  line `FAILED phone live: OPERATOR_PRIVATE_KEY is not a valid private key`
  (`scripts/phone-live.ts:59`). A key that controls another address prints only
  the derived address (`scripts/phone-live.ts:63`). The balance read failure
  prints the RPC error text (`scripts/phone-live.ts:73`), not the key.

Sources: `scripts/phone-sql.mjs:26,32,36`, `scripts/phone-jobs.mjs:20-24` and
`scripts/phone-live.ts:32,57,59,63,73`, read at 2026-12-21 14:03:33 PST.

## 5. Operator address and balance on chain 1 now

Fresh read with `viem` against `https://ethereum-rpc.publicnode.com` at the
current head, block `26681625`, at 2026-12-21 14:03:33 PST.

| Item | Value | Source | Read time (America/Los_Angeles) |
| --- | --- | --- | --- |
| Host | `https://ethereum-rpc.publicnode.com` | chain read https://ethereum-rpc.publicnode.com at block 26681625 | 2026-12-21 14:03:33 PST |
| Chain id | `1` | chain read at block 26681625 on https://ethereum-rpc.publicnode.com | 2026-12-21 14:03:33 PST |
| Block | `26681625` | chain read at block 26681625 on https://ethereum-rpc.publicnode.com | 2026-12-21 14:03:33 PST |
| Block time | 2026-12-21 14:03:23 PST (`2026-12-21T22:03:23Z`) | chain read `eth_getBlockByNumber` at block 26681625 on https://ethereum-rpc.publicnode.com | 2026-12-21 14:03:33 PST |
| Contract | `0xeD36Fb8eb38804bf3E9685aeEc9190E36BDeC0Fa` | chain read `eth_call operator()` to 0xeD36Fb8eb38804bf3E9685aeEc9190E36BDeC0Fa at block 26681625 | 2026-12-21 14:03:33 PST |
| `operator()` at that block | `0x7e0E77002DDb8482707086F9e3d97c8F9cd1350f` | chain read `eth_call operator()` to 0xeD36Fb8eb38804bf3E9685aeEc9190E36BDeC0Fa at block 26681625 on https://ethereum-rpc.publicnode.com | 2026-12-21 14:03:33 PST |
| Balance at that block | `6881669985099840` wei = `0.00688166998509984` ETH | chain read `eth_getBalance` at 0x7e0E77002DDb8482707086F9e3d97c8F9cd1350f at block 26681625 on https://ethereum-rpc.publicnode.com | 2026-12-21 14:03:33 PST |
| Floor | `5000000000000000` wei = `0.005` ETH | `scripts/phone-live.ts:15-16` | 2026-12-21 14:03:33 PST |
| Clears the floor? | **Yes**, `6881669985099840` wei is at or above `5000000000000000` wei | chain read `eth_getBalance` at block 26681625 on https://ethereum-rpc.publicnode.com; `scripts/phone-live.ts:15` | 2026-12-21 14:03:33 PST |
| Old block `26679309` archive re-read (the earlier m242 figure) | **FAILED**: `eth_call operator()` returned HTTP 403 from `https://ethereum-rpc.publicnode.com`; the old 2026-12-21 6:19:05 a.m. PST figure is not kept | chain read attempt at block 26679309 on https://ethereum-rpc.publicnode.com | 2026-12-21 14:04:08 PST |

## 6. Required missing settings on the phone now

This workspace has no `SUPABASE_ACCESS_TOKEN`, `SUPABASE_URL` or Supabase key.

| Line | First missing setting in this workspace | Source | Read time (America/Los_Angeles) |
| --- | --- | --- | --- |
| 1 | `SUPABASE_ACCESS_TOKEN` | `scripts/phone-sql.mjs:11,15` | 2026-12-21 14:03:33 PST |
| 2 | `SUPABASE_URL`, then a Supabase key named `SUPABASE_SERVICE_KEY` | `scripts/phone-jobs.mjs:11-12,17` | 2026-12-21 14:03:33 PST |
| 3 | `RPC_URL` is set in the line itself; next missing is `OWNER_ADDRESS`, then `OPERATOR_ADDRESS`, `OPERATOR_PRIVATE_KEY`, `KEEPER_WEBHOOK_TOKEN`, `SUPABASE_URL`, `SUPABASE_SERVICE_KEY` | `scripts/phone-live.ts:14,19,54` | 2026-12-21 14:03:33 PST |

## 7. Checks run

| Command | Exit code | Source | Read time (America/Los_Angeles) |
| --- | --- | --- | --- |
| `npm run check:runbook-sources` on the old file before the fix | 1 | terminal run of node scripts/check-runbook-sources.mjs /tmp/phone-lines-before-m249.md | 2026-12-21 14:06:13 PST |
| `npm run check:runbook-sources` after the fix | 0 | terminal run of npm run check:runbook-sources | 2026-12-21 14:08:42 PST |
| `npm run check:docs` | 0 | terminal run of npm run check:docs | 2026-12-21 14:08:42 PST |
| `npm run check:index` | 0 | terminal run of npm run check:index | 2026-12-21 14:08:42 PST |
| `npm run typecheck` | 0 | terminal run of npm run typecheck | 2026-12-21 14:08:42 PST |
