# Phone lines check, 2026-12-21

Read date: 2026-12-21 PT. Head read: `986465e48047af5b42e4f3980fdf33a6a90493e6`
(`freebuff/5a81bbb1ee2aebaff7c0a30b`). This check is read-only: no send, no
money moved, no key value printed, no live Supabase write.

## 1. The three phone scripts

| Line | npm script (`package.json` line) | Runs | What it does |
| --- | --- | --- | --- |
| 1 | `"phone:sql"` at `package.json:149` | `node scripts/phone-sql.mjs` | Applies `db/log_accountability_v1.sql`, `db/outcome_logs_v1.sql`, `db/shared_runbook_v1.sql` and `db/shared_ledger_v1.sql` to Supabase project `cgahfflzotplqsanetbb` through the Management API (`scripts/phone-sql.mjs:8-9`, `:24`). |
| 2 | `"phone:jobs"` at `package.json:150` | `node scripts/phone-jobs.mjs` | Runs `npm run -s runbook:sync`, then `job:accountability`, then `job:profit-report` once each and stops on the first failure (`scripts/phone-jobs.mjs:18-22`). |
| 3 | `"phone:live"` at `package.json:151` | `node --import tsx scripts/phone-live.ts` | Checks env names, validates the key matches `OPERATOR_ADDRESS`, prints the operator ETH balance, refuses below 0.005 ETH, stops old keepers, starts LIVE through `deploy/termux/finish-mainnet.sh` and runs `keeper:alive` (`scripts/phone-live.ts:53-108`). |

The three one-line phone commands are in `docs/PHONE-LINES.md`:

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

| Order | Name | Code line | Required or optional |
| --- | --- | --- | --- |
| 1 | `SUPABASE_ACCESS_TOKEN` | `scripts/phone-sql.mjs:11` — `return (env.SUPABASE_ACCESS_TOKEN ?? '').trim() === '' ? 'SUPABASE_ACCESS_TOKEN' : undefined;` | Required |
| 2 | `SUPABASE_MANAGEMENT_URL` | `scripts/phone-sql.mjs:17` — `const base = (process.env.SUPABASE_MANAGEMENT_URL ?? 'https://api.supabase.com').replace(/\/$/, '');` | Optional, default `https://api.supabase.com` |

Cannot run without: `SUPABASE_ACCESS_TOKEN`. When it is missing the line prints
`FAILED phone sql: missing SUPABASE_ACCESS_TOKEN` (`scripts/phone-sql.mjs:15`)
and exits 1.

### Line 2: `phone:jobs` (`scripts/phone-jobs.mjs`)

| Order | Name | Code line | Required or optional |
| --- | --- | --- | --- |
| 1 | `SUPABASE_URL` | `scripts/phone-jobs.mjs:8` — `const URL_NAMES = ['SUPABASE_URL', 'NEXT_PUBLIC_SUPABASE_URL'];` then `:11` — `if (!URL_NAMES.some((name) => (env[name] ?? '').trim() !== '')) return 'SUPABASE_URL';` | Required (one of the two) |
| 2 | `NEXT_PUBLIC_SUPABASE_URL` | `scripts/phone-jobs.mjs:8` and `:11` (same check) | Optional alias of `SUPABASE_URL` |
| 3 | `SUPABASE_SERVICE_KEY` | `scripts/phone-jobs.mjs:9` — `const KEY_NAMES = ['SUPABASE_SERVICE_KEY', 'SUPABASE_SERVICE_ROLE_KEY', 'SUPABASE_SECRET_KEY', 'SUPABASE_KEY'];` then `:12` — `if (!KEY_NAMES.some((name) => (env[name] ?? '').trim() !== '')) return 'SUPABASE_SERVICE_KEY';` | Required (one of the four) |
| 4 | `SUPABASE_SERVICE_ROLE_KEY` | `scripts/phone-jobs.mjs:9` and `:12` (same check) | Optional alias |
| 5 | `SUPABASE_SECRET_KEY` | `scripts/phone-jobs.mjs:9` and `:12` (same check) | Optional alias |
| 6 | `SUPABASE_KEY` | `scripts/phone-jobs.mjs:9` and `:12` (same check) | Optional alias |

Cannot run without: a Supabase URL and a Supabase key. The first missing name
reported is `SUPABASE_URL` (`scripts/phone-jobs.mjs:11`) or
`SUPABASE_SERVICE_KEY` (`scripts/phone-jobs.mjs:12`). The line prints
`FAILED phone jobs: missing <name>` (`scripts/phone-jobs.mjs:17`) and exits 1
before any job starts.

### Line 3: `phone:live` (`scripts/phone-live.ts`)

All seven names are checked together, in this order, by one list:

`scripts/phone-live.ts:14` — `export const LIVE_ENV_NAMES = ['RPC_URL', 'OWNER_ADDRESS', 'OPERATOR_ADDRESS', 'OPERATOR_PRIVATE_KEY', 'KEEPER_WEBHOOK_TOKEN', 'SUPABASE_URL', 'SUPABASE_SERVICE_KEY'] as const;`

`scripts/phone-live.ts:19` — `return LIVE_ENV_NAMES.find((name) => (env[name] ?? '').trim() === '');`

| Order | Name | Code line | Required or optional |
| --- | --- | --- | --- |
| 1 | `RPC_URL` | `scripts/phone-live.ts:14` and `:19`; read again at `:71` — `wei = await readOperatorBalance(process.env.RPC_URL!.trim(), address);` | Required |
| 2 | `OWNER_ADDRESS` | `scripts/phone-live.ts:14` and `:19` | Required |
| 3 | `OPERATOR_ADDRESS` | `scripts/phone-live.ts:14` and `:19`; compared at `:62` — `if (address.toLowerCase() !== process.env.OPERATOR_ADDRESS!.trim().toLowerCase()) {` | Required |
| 4 | `OPERATOR_PRIVATE_KEY` | `scripts/phone-live.ts:14` and `:19`; read at `:56` — `const key = process.env.OPERATOR_PRIVATE_KEY!.trim();` | Required |
| 5 | `KEEPER_WEBHOOK_TOKEN` | `scripts/phone-live.ts:14` and `:19` | Required |
| 6 | `SUPABASE_URL` | `scripts/phone-live.ts:14` and `:19` | Required |
| 7 | `SUPABASE_SERVICE_KEY` | `scripts/phone-live.ts:14` and `:19` | Required |
| 8 | `DRY_RUN` | `scripts/phone-live.ts:50` — `if (offline && process.env.DRY_RUN !== '1') {` | Optional; must be `1` only for `--offline-rehearsal` |

Cannot run without: every one of the seven names in the table. The line prints
`FAILED phone live: missing <first name in list order>`
(`scripts/phone-live.ts:54`) and exits 1. `SUPABASE_URL` and
`SUPABASE_SERVICE_KEY` are checked by these exact names only; the aliases from
line 2 are not read here. In the real run the line sets `LIVE=1`,
`DRY_RUN=false` and passes `RPC_URL` to the child scripts
(`scripts/phone-live.ts:97`).

## 3. Operator balance floor in `phone:live`

Floor constants:

- `scripts/phone-live.ts:15` — `export const OPERATOR_FLOOR_WEI = 5_000_000_000_000_000n;`
- `scripts/phone-live.ts:16` — `export const OPERATOR_FLOOR_ETH = '0.005';`

Floor value: **0.005 ETH** = **5,000,000,000,000,000 wei**.

The refusal check:

- `scripts/phone-live.ts:26-29` — `export function balanceRefusal(address: string, wei: bigint): string | undefined {` / `if (wei >= OPERATOR_FLOOR_WEI) return undefined;` / `return \`FAILED REFUSED: operator ETH balance ${formatEther(wei)} ETH (${wei} wei) at ${address} is below ${OPERATOR_FLOOR_ETH} ETH. Nothing was sent. Fund the operator before live start.\`;` / `}`

Enforcement:

- `scripts/phone-live.ts:77-83` — prints the balance line, then:
  `console.log(operatorBalanceLine(address, wei));`
  `const refusal = balanceRefusal(address, wei);`
  `if (refusal !== undefined) {`
  `console.error(refusal);`
  `console.error('FAILED STOP: operator below 0.005 ETH. No keeper was started and nothing was sent.');`
  `process.exit(1);`
  `}`

When the balance is under the floor it prints two `FAILED` lines to stderr:

1. `FAILED REFUSED: operator ETH balance <eth> ETH (<wei> wei) at <address> is below 0.005 ETH. Nothing was sent. Fund the operator before live start.`
2. `FAILED STOP: operator below 0.005 ETH. No keeper was started and nothing was sent.`

Exit code: **1** (`process.exit(1)` at `scripts/phone-live.ts:82`). No keeper is
started and nothing is sent.

## 4. Does any line print a private key?

No. None of the three scripts prints `OPERATOR_PRIVATE_KEY` or any secret value.

- `scripts/phone-sql.mjs`: the token is used only in the `authorization` header
  (`:26`). Error text redacts it with `.split(token).join('[redacted]')`
  (`:32`, `:36`). No line logs the token.
- `scripts/phone-jobs.mjs`: it reads no secret value. It passes `process.env` to
  child processes (`:21`) and prints only step names and the final OK line
  (`:20`, `:22`, `:24`).
- `scripts/phone-live.ts`: the key is passed only to `parseKeyAddress` at `:57`.
  The catch at `:32` returns `undefined` and never prints the error text. An
  invalid key prints the fixed line `FAILED phone live: OPERATOR_PRIVATE_KEY is
  not a valid private key` (`:59`). A key that controls another address prints
  only the derived address (`:63`). The balance read failure prints the RPC
  error text (`:73`), not the key.

## 5. Operator address and balance on chain 1 now

Read with `viem` against `https://ethereum-rpc.publicnode.com` (host named),
contract `0xeD36Fb8eb38804bf3E9685aeEc9190E36BDeC0Fa`, chain id 1.

| Item | Value |
| --- | --- |
| Host | `https://ethereum-rpc.publicnode.com` |
| Chain id | 1 |
| Block | `26679309` |
| Read time (America/Los_Angeles) | 2026-12-21 6:19:05 a.m. PST (`2026-12-21T14:19:05Z`) |
| `operator()` at that block | `0x7e0E77002DDb8482707086F9e3d97c8F9cd1350f` |
| Balance at that block | `6881669985099840` wei = `0.00688166998509984` ETH |
| Floor | `5000000000000000` wei = `0.005` ETH |
| Clears the floor? | **Yes**, `6881669985099840` wei is at or above `5000000000000000` wei |

## 6. Required missing settings on the phone now

This workspace has no `SUPABASE_ACCESS_TOKEN`, `SUPABASE_URL` or Supabase key,
so the current first missing setting is:

- Line 1: `SUPABASE_ACCESS_TOKEN`
- Line 2: `SUPABASE_URL` (then a Supabase key named `SUPABASE_SERVICE_KEY`)
- Line 3: the first missing name in `LIVE_ENV_NAMES` order; `RPC_URL` has a
  value in the line itself, then `OWNER_ADDRESS`, `OPERATOR_ADDRESS`,
  `OPERATOR_PRIVATE_KEY`, `KEEPER_WEBHOOK_TOKEN`, `SUPABASE_URL`,
  `SUPABASE_SERVICE_KEY` must come from the phone secret file or the shell.

## 7. Checks run

| Command | Exit code |
| --- | --- |
| `npm run check:docs` | 0 |
| `npm run check:index` | 0 |
| `npm run typecheck` | 0 |
