# Status for Chenzo

This one page says what is ready, what is blocked, and what to do next.
It is written by `scripts/status.mjs` from files in this repository. Do
not edit it by hand. Rebuild it with `npm run status:page`. The check
`npm run check:status` fails when this page differs from what the script
writes, and it runs inside `npm run verify`. All times are California time
(America/Los_Angeles, PST, UTC-8 on 19 December 2026).

The newest chain read on this page is at 2026-12-20 14:06:15 PST, block 26,674,469
(`jobs/watch-mainnet/last.json:12-13`).

## Do this first

On your phone, in Termux, run this one line and press Enter. It loads the live
operator key for `0x7e0E77002DDb8482707086F9e3d97c8F9cd1350f` as the keeper signer from the saved
`~/.config/aave-keeper/secrets.env` when it is valid, otherwise at the
hidden prompt. It reuses a valid saved relay token and webhook URL too,
reports a saved value that is not valid and replaces it with a prompt, and
uses the fixed relay URL when the saved URL is missing. Then it checks funding, runs the 40
readiness checks, starts the keeper in live mode, and ends with the liveness
check `npm run keeper:alive`.

```bash
cd "$HOME/aave-keeper-base" && git pull --ff-only && LIVE=1 RPC_URL=https://ethereum-rpc.publicnode.com bash deploy/termux/finish-mainnet.sh && npm run keeper:alive
```

Proof: `docs/PHONE-COMPLETE-STEPS.md:38` (the one-line finish command), `docs/PHONE-COMPLETE-STEPS.md:310` (Step 1 loads the operator key for `0x7e0E77002DDb8482707086F9e3d97c8F9cd1350f`), `docs/PHONE-COMPLETE-STEPS.md:122` (the command); `docs/profit/mainnet-gap-2026-12-19.md:91` (the readiness signer failure and live operator address, read at block 26,664,059, 2026-12-19 03:18:01 to 03:18:03 PST).

## The three headline lines

1. **Ready:** the mainnet contract is live, the operator wallet is funded, and the code passes its checks.
   Proof: `docs/audit/m183-clean-clone-verify-2026-12-19.md:54` (clean clone verify, 2026-12-19 11:05:55 to 11:08:45 PST); `docs/profit/mainnet-gap-2026-12-19.md:120` (contract read at block 26,664,076, 2026-12-19 03:21:36 PST); `docs/profit/mainnet-gap-2026-12-19.md:115-118` (funding read 2026-12-19 03:18:01 PST).
2. **Blocked:** the keeper passes 35 of 40 checks and is not running, and the Cloud Brain deploy waits on your secrets and its memory table.
   Proof: `docs/profit/mainnet-gap-2026-12-19.md:87` and `docs/profit/mainnet-gap-2026-12-19.md:138-142` (readiness read at block 26,664,059, 2026-12-19 03:18:01 to 03:18:03 PST); `cloud-brain/README.md:102-114` (repository files).
3. **Your next step:** on the phone, in Termux, run the one line in Do this first at the top of this page.
   Proof: `docs/PHONE-COMPLETE-STEPS.md:38` and `docs/PHONE-COMPLETE-STEPS.md:122` (repository file).

## 1. What is ready now

- **The code passes its checks on commit `1ced8b4`.** A clean clone ran
  `npm run verify` and exited 0 from 11:05:55 to 11:08:45 PST on
  2026-12-19. Proof: `docs/audit/m183-clean-clone-verify-2026-12-19.md:18` and `docs/audit/m183-clean-clone-verify-2026-12-19.md:54`.
- **The contract is live on Ethereum mainnet.** Contract `0xeD36Fb8eb38804bf3E9685aeEc9190E36BDeC0Fa`
  is not paused, and its minimum profit floor is
  10 bps (0.1% of the debt repaid). Every collateral type held by
  the 23 hot accounts has at least one allowed swap exit. Read at block
  26,664,076 at 2026-12-19 03:21:36 PST from
  `https://ethereum-rpc.publicnode.com`. Proof: `docs/profit/mainnet-gap-2026-12-19.md:21`, `docs/profit/mainnet-gap-2026-12-19.md:16` and `docs/profit/mainnet-gap-2026-12-19.md:125`.
- **The operator wallet `0x7e0E77002DDb8482707086F9e3d97c8F9cd1350f` is funded.** It holds
  `6881669985099840` wei (`0.00688166998509984` ETH), above the
  `0.005` ETH floor needed to start live. The owner needs to send
  `0` wei today (shortfall `0` wei), so no funding
  transaction is needed. Read at 2026-12-19 03:18:01 PST. Proof: `docs/profit/mainnet-gap-2026-12-19.md:115-118`.
- **The watch is healthy.** At block 26,674,469 the watch checked
  `97` tracked accounts: `97` read, `0` failed,
  `22` hot (health at or under 1.02), and `0` at or below health 1.00.
  Read at 2026-12-20 14:06:15 PST. Proof: `jobs/watch-mainnet/last.json:12-13` and `jobs/watch-mainnet/last.json:20-26`.
- **The keeper liveness check is ready.** `npm run keeper:alive` reads the
  keeper lock and heartbeat files and shows the process, the last heartbeat
  and its age, each with its source and California read time. When it cannot
  read them, or the process is dead or the heartbeat is stale, it prints
  `FAILED` with a reason and exits 1. Audited at commit `eb2268d`.
  Proof: `docs/PHONE-COMPLETE-STEPS.md:417-424` (the one-line liveness check); `docs/audit/m205-keeper-alive-audit-2026-12-19.md:16` (audit commit) and `docs/audit/m205-keeper-alive-audit-2026-12-19.md:244` (required guarantees).
- **The newest profit baseline is at block 26,667,356.** All 23 hot accounts
  have a measured net above the floor: total best measured net $1,056,088.79,
  smallest gap +$5,453.48. These are quoted expectations, not money made.
  Read from 14:19:11 to 14:23:08 PST. Proof: `docs/profit/baseline-snapshot-2026-12-19.md:1` and `docs/profit/baseline-snapshot-2026-12-19.md:23`.

## 2. What is blocked, and who or what unblocks it

- **Keeper readiness: the phone passes only 35 of 40 checks.**
  5 signer checks fail because the loaded key is the old operator
  `0xB2B33E9464c060aF8e6B95eaF77FE3954e7E13A0`, not the live operator `0x7e0E77002DDb8482707086F9e3d97c8F9cd1350f`.
  **The start gate is strict:** it refuses any `FAIL` row anywhere in the output,
  even beside a PASS line, and any readiness line other than exactly
  `READINESS: PASS 40/40 (policy <12 lowercase hex>)` with nothing after it.
  **Who unblocks it:** Chenzo loads the key for `0x7e0E77002DDb8482707086F9e3d97c8F9cd1350f` on the phone
  (Step 1 of the phone steps; the one line in Do this first reuses it from the
  saved file when valid, otherwise asks for it at the hidden prompt).
  Proof: `docs/profit/mainnet-gap-2026-12-19.md:87` and `docs/profit/mainnet-gap-2026-12-19.md:91` (readiness read at block 26,664,059, 2026-12-19 03:18:01 to 03:18:03 PST); `docs/PHONE-COMPLETE-STEPS.md:310` and `docs/PHONE-COMPLETE-STEPS.md:223-231` (strict readiness refusal).
- **The keeper is not running live, and no money has moved yet.** The docs
  record the phone keeper as DOWN on 17 December. The profit ledger is
  empty (0 entries), checked 2026-12-19 14:28:04 PST.
  **Who unblocks it:** Chenzo starts it after the key is loaded. The
  finish command in Do this first starts it in live mode.
  Proof: `docs/profit/mainnet-gap-2026-12-19.md:138-142` (report read 2026-12-19 03:18:01 to 03:18:03 PST); `docs/profit/baseline-snapshot-2026-12-19.md:13-15` (ledger checked 2026-12-19 14:28:04 PST); `docs/PHONE-COMPLETE-STEPS.md:38`.
- **The keeper webhook pair is not set.** Alerts will not reach the phone.
  This is a warning only and does not block a send.
  **Who unblocks it:** Chenzo sets the relay keeper token on the phone
  (Step 3 of the phone steps; the one line in Do this first reuses it once saved and
  asks only when it is missing).
  Proof: `docs/profit/mainnet-gap-2026-12-19.md:104` (readiness read 2026-12-19 03:18:01 to 03:18:03 PST); `docs/PHONE-COMPLETE-STEPS.md:376`.
- **No account can be liquidated today.** `0` of `97` tracked accounts are at or below
  health 1.00. The nearest tracked account is at health `1.000682`.
  **What unblocks it:** the market, not Chenzo. The keeper waits for a
  borrower to fall below 1.00 with two confirmations and every safety gate
  green.
  Proof: `jobs/watch-mainnet/last.json:12-13`, `jobs/watch-mainnet/last.json:31` and `jobs/watch-mainnet/last.json:20-26` (read at 2026-12-20 14:06:15 PST); `docs/profit/mainnet-gap-2026-12-19.md:143-146` (report read 2026-12-19 03:18:01 to 03:18:03 PST).
- **The Cloud Brain worker deploy is waiting on Chenzo.** It needs the memory
  table and its secrets before deploy: run `cloud-brain/schema/brain_memory.sql`
  in the Supabase SQL editor, save `CLOUDFLARE_API_TOKEN`, `CLOUDFLARE_ACC_ID`, `BRAIN_TOKEN`,
  `GEMINI_API_KEY`, `GITHUB_TOKEN`, `SUPABASE_SERVICE_ROLE_KEY` and a watch
  source (`WATCH_SOURCE_URL` or `WATCH_ACCOUNTS`) in the block recovery project
  secrets, then run `npm run brain:preflight` and `npm run brain:deploy` from
  a clean `main` clone.
  Proof: `cloud-brain/README.md:102-114` and `cloud-brain/DEPLOY.md:11-44` (repository files); `cloud-brain/DEPLOY.md:34` (preflight step).
- **The deeper weETH/WETH 0.05% pool is an extra profit option, not a blocker.**
  The contract does not allow that path yet, and the keeper flag
  WEETH_DEEPER_POOL is off by default, so live picks cannot use it. The first
  send does not need it, because every hot account already has an allowed
  exit.
  **Who unblocks it:** Chenzo sends the owner transaction with the owner key,
  then turns on WEETH_DEEPER_POOL after the path is allowed.
  Proof: `docs/profit/weeth-pool-selector-2026-12-19.md:351` and `docs/profit/weeth-pool-selector-2026-12-19.md:359` (read at block 26,666,174, 2026-12-19 10:22:11 to 10:23:22 PST); `docs/profit/mainnet-gap-2026-12-19.md:125` (report read 2026-12-19 03:21:36 PST).

## 3. The next thing you must do yourself

The one line is in Do this first at the top of this page. On the phone, in
Termux, from the project folder, paste it and press Enter. It is the live
finish command. It runs all four phone steps: load the operator key, check
funding, set the webhook pair, run the 40 checks, start the keeper in
live mode, and end with `npm run keeper:alive`.

What it does: it checks chain 1, the contract, the owner, the operator and
the balance first. It first reuses the saved operator key for
`0x7e0E77002DDb8482707086F9e3d97c8F9cd1350f`, the saved relay token and the saved webhook URL from
`~/.config/aave-keeper/secrets.env` when each value is valid, and asks only for a
missing or invalid value without showing what you type. A missing webhook URL uses
the fixed relay URL. To ask for both prompts again,
put `RESET_KEYS=1` before `LIVE=1` in the same line. Because the operator
already holds more than `0.005` ETH, it asks for no
owner key and sends no funding. It then writes the phone secret file, runs
readiness, refuses to start unless no `FAIL` row appears and the line is
exactly `READINESS: PASS 40/40 (policy <12 lowercase hex>)`, starts
`keeper live`, checks liveness with `npm run keeper:alive`, then prints the
finish report. The one line ends with `npm run keeper:alive`. It never
prints or logs a key, password or token. When a `DEPLOY_KEY` or `export DEPLOY_KEY`
line sits in a keeper env file it moves that line to a mode 600 `.deploy-key.bak`
backup and continues; the backup is never deleted and stays mode 600. When
`DEPLOY_KEY` is set in the parent shell it refuses and names
that source, without touching `~/.bashrc` or `~/.profile`.

The start gate is strict. It refuses any `FAIL` row anywhere in the output,
even when the readiness line says PASS 40/40. The readiness line must be
exactly `READINESS: PASS 40/40 (policy <12 lowercase hex>)` with nothing after
it. A wrong count, a skipped check, a missing policy suffix or trailing text
stops the start.

After the keeper starts, the live finish line already ends with this check. You can also run it alone: `cd "$HOME/aave-keeper-base" && npm run keeper:alive`.
It is read-only. It shows the keeper process, the last heartbeat and its
age, each with its source and California read time. When it cannot read the
lock or heartbeat file, or the process is dead or the heartbeat is stale, it
prints `FAILED` with a reason and exits 1.

Proof: `docs/PHONE-COMPLETE-STEPS.md:122` (the command), `docs/PHONE-COMPLETE-STEPS.md:181-238` (checks, prompts, readiness and live start), `docs/PHONE-COMPLETE-STEPS.md:223-231` (strict readiness refusal), `docs/PHONE-COMPLETE-STEPS.md:376` (Step 3); `docs/PHONE-COMPLETE-STEPS.md:417` and `docs/PHONE-COMPLETE-STEPS.md:424` (one-line liveness check); `docs/audit/m205-keeper-alive-audit-2026-12-19.md:16` and `docs/audit/m205-keeper-alive-audit-2026-12-19.md:244` (m205 audit at commit eb2268d); `docs/profit/mainnet-gap-2026-12-19.md:115-118` (funding read 2026-12-19 03:18:01 PST).

## 4. How this page stays current

`scripts/status.mjs` reads only a fixed list of files in this repository.
It does not read environment variables, secret files or the network, and
it never prints a key or token. `npm run status:page` rewrites this page.
`npm run check:status` exits 1 when this page differs from what the script
writes, and it runs inside `npm run verify`. If a source line moves or its
wording changes, the script stops with an error instead of writing a wrong
line reference.
