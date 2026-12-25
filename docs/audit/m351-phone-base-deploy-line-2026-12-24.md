# m351 phone one-line Base deploy: command, gates and guard proof

[← docs map](../INDEX.md) · [m337 deploy plan](../plan/deploy-base-arbitrum-solana-2026-12-23.md) · [m350 Base attempt](m350-base-deploy-2026-12-24.md) · [universal deploy plan](../UNIVERSAL-DEPLOY-PLAN.md)

**Outcome: NOT SENT.** No transaction was signed or broadcast. No key value was
read into this workspace or printed. The deploy runs on Chenzo's phone (Termux),
where the operator key already lives in `~/.config/aave-keeper/secrets.env`.

## 1. Deliverable 1: the one phone line for Base

Machine: PHONE (Termux)
```bash
cd "$HOME/aave-keeper-base" && git fetch origin freebuff/e28858df085837b27b42784e && git checkout freebuff/e28858df085837b27b42784e && git pull --ff-only origin freebuff/e28858df085837b27b42784e && bash deploy/termux/deploy-base.sh
```

One line, no heredoc, no backslash continuation, no `!`. On the phone it goes to
the repo folder, pulls branch `freebuff/e28858df085837b27b42784e`, and runs
`deploy/termux/deploy-base.sh`. The wrapper:

1. refuses on any machine that is not Termux with the exact phone-only message;
2. refuses any argument;
3. requires `node`, `node_modules/tsx` and the phone secret file;
4. pins `CHAIN_ID=8453`, `BASE_RPC_URL`/`RPC_URL=https://base.drpc.org`, the
   configured `DEPLOYER_ADDRESS` `0x7e0E77002DDb8482707086F9e3d97c8F9cd1350f`,
   `OWNER_ADDRESS` `0xbdf5cC5F73e81E5BE2d495f04BAc1A864372407a`,
   `OPERATOR_ADDRESS` `0x7e0E77002DDb8482707086F9e3d97c8F9cd1350f` and
   `DEPLOY_MAX_USD=1.00`; it removes any shell `DEPLOY_KEY`,
   `DEPLOY_KEYSTORE_*` and `DEPLOY_GATE_STAGE_JSON`;
5. runs `node --import tsx scripts/deploy-stage.ts --latest` to write
   `state/deploy-gate-stage.json` from the newest real `public.completed_stages`
   row (mode 600); a missing, failed or stale row refuses before npm runs;
6. runs `npm run -s deploy:universal -- --chain base` (offline plan, sends
   nothing);
7. runs `npm run -s deploy:contract -- --confirm`. `--confirm` is hard-coded in
   the wrapper, `scripts/deploy.ts` runs `npm run deploy:gate` first, and
   `DRY_RUN=true` in the shell still forces a dry run.

`scripts/deploy.ts` reads the operator key from the phone secret file through
`loadEnvLayers()` (`PRIVATE_KEY`, or `KEYSTORE_FILE` with its password; guard 2
requires the key to control `0x7e0E77002DDb8482707086F9e3d97c8F9cd1350f`). It
prints the fresh signer balance, gas price (max fee and tip), WETH/USD from the
chain Aave oracle, the estimated cost in ETH and dollars, and after the receipt
the `deployed` and `contract address` lines. It refuses with the reason when the
balance read fails, the balance is below the 0.005 ETH floor, the oracle read
fails or returns zero, or the dollar cost is above `DEPLOY_MAX_USD`.

## 2. Deliverable 2: the gates and what must be true first

### The m337 plan order: Ethereum mainnet first

The m337 plan headers Base `second, only after Ethereum is recorded`. A
`public.completed_stages` row cannot replace that deploy: a completed-stage row
is evidence that a stage completed, and writing one for an Ethereum deploy that
did not happen would be an invented stage row. The order is met by sending the
Ethereum mainnet deploy from the same phone key first and recording its receipt,
or by a revised written order from Chenzo that releases Base before Ethereum.
The phone one-liner for the Ethereum mainnet step (same phone secret file, same
operator key, no `DEPLOY_MAX_USD` unless Chenzo sets an approved ceiling) is:

Machine: PHONE (Termux)
```bash
cd "$HOME/aave-keeper-base" && CHAIN_ID=1 RPC_URL=https://eth.drpc.org DEPLOYER_ADDRESS=0x7e0E77002DDb8482707086F9e3d97c8F9cd1350f OWNER_ADDRESS=0xbdf5cC5F73e81E5BE2d495f04BAc1A864372407a OPERATOR_ADDRESS=0x7e0E77002DDb8482707086F9e3d97c8F9cd1350f npm run -s deploy:contract -- --confirm
```

It still needs a fresh `public.completed_stages` row before the gate can pass;
write that row first from the owner process, then run the line. After the
Ethereum receipt, record it as the stage row and write the local proof for the
Base gate from that real row:

Machine: PHONE (Termux)
```bash
cd "$HOME/aave-keeper-base" && npm run -s deploy:stage -- --id <real completed_stages id>
```

### The deploy gate approval row

`npm run deploy:gate` (run by `scripts/deploy.ts --confirm` before the key is
read) passes only when all five agents pass: `npm run verify` exits 0, a fresh
read-only chain proof answers on `CHAIN_ID`, a fresh real
`public.completed_stages` row is verified in Supabase, every deploy path has a
rollback line in `docs/ROLLBACK.md`, and the workflow and script use the one
gate. The stage row is read from `state/deploy-gate-stage.json` or
`DEPLOY_GATE_STAGE_JSON`; its fields must match the live row and its
`completed_at` must be no more than 30 minutes old. The Base wrapper refreshes
that file from the newest real row at run time with `deploy:stage -- --latest`
and refuses a stale or missing row before npm runs. `npm run verify` runs the
contract suite, so `forge` (Foundry) must be installed on the phone.

### Env names on the phone

In `~/.config/aave-keeper/secrets.env` (mode 600, never printed):

| Name | Needed for | Value / rule |
| --- | --- | --- |
| `PRIVATE_KEY` | deploy signer and keeper operator | the operator key for `0x7e0E77002DDb8482707086F9e3d97c8F9cd1350f`; or use `KEYSTORE_FILE` with `KEYSTORE_PASSWORD` or `KEYSTORE_PASSWORD_FILE` instead |
| `SUPABASE_URL` | deploy gate and `deploy:stage` | the Supabase project URL |
| one of `SUPABASE_SECRET_KEY`, `SERVICE_ROLE_KEY`, `SUPABASE_SERVICE_ROLE_KEY`, `SUPABASE_SERVICE_KEY`, `SUPABASE_KEY` | deploy gate and `deploy:stage` | a Supabase key that can read `public.completed_stages` |
| `ETHERSCAN_API_KEY` | verification after the deploy | present by name only; Base (8453) API verification is paid-tier, the free route is the Basescan website form |

The wrapper supplies `CHAIN_ID`, `BASE_RPC_URL`, `RPC_URL`, `DEPLOYER_ADDRESS`,
`OWNER_ADDRESS`, `OPERATOR_ADDRESS` and `DEPLOY_MAX_USD` itself. `DEPLOY_KEY`
and `DEPLOY_KEYSTORE_*` are not needed on the phone and are removed from the
shell by the wrapper. Also true before the send: Chenzo's fresh yes on the exact
send-time amount, a funded operator above the 0.005 ETH floor, and `npm ci` run
in the checkout.

## 3. Deliverable 3: the phone path check, red then green

`scripts/deploy.ts` now reads `getAssetPrice(WETH)` from the chain Aave oracle
and prints `gas price`, `WETH/USD`, `estimated cost USD` and `cost ceiling`; a
failed or zero oracle read refuses, and a cost above `DEPLOY_MAX_USD` refuses
before anything is built. It prints `contract address` with `deployed`.

The behavioural test in `tests/chains.test.ts`
`phone deploy path: deploy-base.sh always passes --confirm, refreshes the stage
row, refuses a stale row, a short balance, a cost over the ceiling and a failed
fresh balance read` runs the real `deploy/termux/deploy-base.sh` against a mock
Base RPC, a mock `public.completed_stages` endpoint and a fake npm whose
`deploy:contract` branch forwards exactly the arguments the wrapper passed to
`scripts/deploy.ts`. It checks: the Termux refusal, the missing secret file
refusal, a stale stage row refusal before npm, a cost over `$1.00` refusal, a
0.004 ETH balance refusal, a failed second signer balance read at the signing
boundary refusal with no send, and the green run: `deploy:gate` called before
the key read, stage file mode 600 from row 9001, exactly one
`eth_sendRawTransaction`, `signer balance`, `gas price`, `estimated cost USD`
and `fresh balance` printed, the contract address printed, and no key value
printed.

| Proof | Break | Red result | Green result |
| --- | --- | --- | --- |
| Wrapper without `--confirm` | Scratch copy `deploy/termux/.m351-deploy-base-mutant.sh` with `-- --confirm` removed from the `deploy:contract` line | `DEPLOY_BASE_WRAPPER=deploy/termux/.m351-deploy-base-mutant.sh node --import tsx --test --test-name-pattern 'phone deploy path' tests/chains.test.ts` exit **1** at 2026-12-24 14:16:46 PST: a refusal case exited 0 because no gate or send ran | Real wrapper exit **0** at 2026-12-24 14:17:07 PST, 1 test, 1 pass, 0 fail |
| No fresh balance read at the signing boundary | Scratch copy `scripts/.m351-deploy-mutant.ts` with the `freshSignerBalance` `readBalanceLoudly` block replaced by `signerBalance` | `DEPLOY_SCRIPT_PATH=scripts/.m351-deploy-mutant.ts node --import tsx --test --test-name-pattern 'phone deploy path' tests/chains.test.ts` exit **1** at 2026-12-24 14:16:54 PST: the failed fresh balance read case returned 0 instead of refusing | Real script exit **0** at 2026-12-24 14:17:07 PST, 1 test, 1 pass, 0 fail |

Both scratch copies were deleted after the proof; neither remains. Hashes after
the restore: `scripts/deploy.ts` sha256
`df6eaeacaea9e6f3a8df06007ad6e0ba43de8ae0574b3e1a5bc8b9338b15791e`,
`deploy/termux/deploy-base.sh` sha256
`1fe9d9fdd06c624a9084d66c3c178e2e105494a397b37c1f73438c6faf1fffa9`,
`scripts/deploy-stage.ts` sha256
`53a79a3ac17902cc8cab5224463bf247b9530fc6a159787fb7a5f87749e198af`.

## 4. Checks on the final tree (2026-12-24 PT)

| Check | Exit | PT time | Result |
| --- | ---: | --- | --- |
| `npm run lint` | 0 | 15:06:21-15:07:34 PST | eslint, typecheck, config, strict and docs pass |
| `npm test` | 0 | 15:36:42-15:44:31 PST at commit `a38611c` | 2,792 tests, 324 suites, 2,792 pass, 0 fail, 0 skipped, duration 468,644.41 ms |
| `npm run verify` | 0 | 15:48:47-15:58:17 PST at commit `a38611c` | full chain passes; npm test inside verify 2,792 tests, 324 suites, 2,792 pass, 0 fail, duration 443,319.16 ms |
| `npm run check:stats` | 0 | 15:07:34 PST | unit 2,792 == 2,792, 249 files, 5 rules 0 failed |
| `npm run check:docs` | 0 | 15:07:38 PST | 114 documents, links, anchors, fences, phone commands, rollbacks and npm scripts agree |
| `npm run check:known-errors` | 0 | 15:08 PST | 300 rows, each naming an existing test |
| `npm run check:vocabulary` | 0 | 15:36 PST after the canon resync | 467 terms, 1,597 files scanned, 0 orphans |
| `npm run check:criticality`, `check:layout`, `check:env-canon`, `integrity`, `check:runbook-lock`, `check:proof-register`, `check:strict-standard`, `check:controls` | 0 | 15:08 PST | registers synced: 282 reviewed degradations, 70 controls, env canon with `DEPLOY_MAX_USD`, proof row 300 |

The first full `npm test` at commit `1800c4b` failed one test, `scripts/vocabulary-canon-check.ts exits 0 without a failure line`: the m351 handoff note added `OPEN-WORK.json` and handoff log lines after the last vocabulary canon write. Commit `a38611c` rewrote `docs/canon/vocabulary-2026-12-23.md` from the tracked tree; `npm test` and `npm run verify` then passed on `a38611c`. Any later commit changes only this page, `OPEN-WORK.json`, the handoff log and the canon.

## 5. What Chenzo must do first

Record the Ethereum mainnet universal deploy first, as the m337 plan orders, or
give a revised written order that releases Base before Ethereum. Then make sure
the phone secret file holds the operator key and the Supabase names, record a
fresh `public.completed_stages` row, and give a fresh yes on the send-time
amount before the Base line is pasted.

## 6. Limits

Nothing was run on the phone, no phone secret file was read, and no key value
was printed or written. The wrapper and guard were exercised only against local
mock RPC and mock Supabase servers. The $1.00 ceiling is the wrapper's
`DEPLOY_MAX_USD` value; `scripts/deploy.ts` refuses above it only when that name
is set.
