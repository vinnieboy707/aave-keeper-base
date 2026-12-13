# Runbook

[← docs map](INDEX.md)

Procedures, not background. Background is in [SECURITY.md](SECURITY.md) and
[POLICY.md](POLICY.md). Every command here is read-only unless the step says it
sends a transaction.

## Roles

| Role | Key | May | Must never |
| --- | --- | --- | --- |
| Owner | Cold / multisig | Receive profit, set or revoke the operator, pause, rescue dust | Run continuously on a networked host |
| Operator | Hot keeper key | Liquidate | Hold the owner key, or be the owner address |
| Watcher | Anyone | Read the chain, verify the audit chain, raise alerts | Sign |

If `npm run preflight` reports `owner separated from keeper` as FAIL, the roles
are collapsed into one key and the security model in `SECURITY.md` does not
apply. Fix that before any live send.

## Before every session

```bash
npm run ready            # config, keys, policy, sanctions, funding, roles, audit chain
npm run audit:verify -- --require   # the trail from the last run still links and is still there
npm run balance          # signer ETH and every pool reserve it holds
```

`npm run ready` exits non-zero on the first real problem and prints which line
failed. It never signs or sends.

## Records export

```bash
npm run records:export                          # logs/records-<stamp>.csv
npm run records:export -- --json                # same data on stdout
npm run records:export -- --from-block 66000000 --to-block 66300000
```

Read-only: signs nothing, sends nothing. It joins every `executed` audit line to
its `LiquidationCall` and the oracle price at that block, and writes collateral,
debt, gas and profit per liquidation with exact 8-decimal USD. Rows that cannot
be read are kept with the reason in the `note` column. Values are the protocol
oracle at that block, not an exchange statement — see [COMPLIANCE.md](COMPLIANCE.md).

## Start, stop, restart

```bash
npm run once                       # one dry pass, exits
npm run dev                        # dry loop
DRY_RUN=false npm run dev          # live loop: key, FLASH_LIQUIDATOR and an alert channel, or it refuses to start
touch STOP                         # graceful stop: the keeper checks this file each tick
rm STOP                            # only after the incident is understood
```

One keeper per key. Two processes with the same key race each other, waste gas,
and make the audit trail ambiguous.

## Always-on (systemd)

Three units in `deploy/systemd/` keep the system running without a terminal. The
files hold no secret: every key, endpoint and limit is read from
`/etc/keeper/keeper.env`.

| Unit | Runs | Restart | Stop |
| --- | --- | --- | --- |
| `keeper.service` | the compiled keeper, the same entry point as `npm start` | `always`, 10 s | SIGTERM, 60 s to finish the tick |
| `keeper-headstart.service` | the measurement through `scripts/headstart-go.mjs` | `on-failure`, 30 s | SIGTERM pauses the chunk, saves the checkpoint and releases the lock |
| `keeper-dashboard.service` | the read-only dashboard (`scripts/serve.ts`), token-gated | `always`, 10 s | SIGTERM |

```bash
# 1. Checkout and dependencies. tsx is a devDependency and the measurement and
#    dashboard run TypeScript through it, so install devDependencies too.
sudo install -d -o keeper -g keeper -m 750 /srv/keeper /etc/keeper
sudo -u keeper git clone <repo> /srv/keeper
cd /srv/keeper && sudo -u keeper npm ci && sudo -u keeper npm run build
sudo -u keeper npm run verify

# 2. One root-owned environment file. systemd reads it, not the keeper user, so
#    600 root is enough; preflight still refuses a readable .env in the checkout.
sudo install -m 600 -o root -g root /dev/null /etc/keeper/keeper.env
sudoedit /etc/keeper/keeper.env     # BASE_RPC_URL, DRY_RUN, DASH_TOKEN, limits

# 3. Units.
sudo install -m 644 deploy/systemd/keeper.service deploy/systemd/keeper-headstart.service \
  deploy/systemd/keeper-dashboard.service /etc/systemd/system/
sudo systemctl daemon-reload
sudo systemctl enable --now keeper.service keeper-headstart.service keeper-dashboard.service
```

Check it in this order, and keep the output with the run:

```bash
systemctl is-active keeper.service keeper-headstart.service keeper-dashboard.service
journalctl -u keeper.service -n 50 --no-pager
npm run status                       # the measurement's cursor, counters and skew
npm run audit:verify -- --require    # the chain still links and is still there
curl -s -o /dev/null -w '%{http_code}\n' http://127.0.0.1:8787/   # 303 to the login page
```

The keeper takes `state/keeper.lock` at start and refuses to run beside another
keeper: the daily caps live in a state file each process holds in memory, so a
second process is a second budget and a second nonce stream, not a second pair
of eyes. A lock whose pid no longer exists is taken over on the next start, so a
SIGKILL never needs a file deleted by hand. While it runs live it also alerts the
channel every six hours with the pass count, the watchlist size and the day's
repaid total — silence then means dead, not quiet. Live mode refuses to start at
all when no channel is configured, because a halt or a failed send would
otherwise be written to a journal nobody is reading.

### What a restart does to the measurement

The unit starts the wrapper, never `scripts/headstart.ts` directly, because the
window is 72 hours and a process lifetime is not. Measured on 6 Dec 2026 by
killing the wrapper and its chunk with SIGKILL at sweep 1 and starting the unit
again:

- `logs/headstart-state.json` kept `startedAt` exactly (`1796585885865`), so the
  end stayed anchored to the original start;
- the restart logged `resuming measurement: 72.0 h left of 72.0 h`, reclaimed the
  lock the dead pid left behind, and counted sweep 2 with an advanced cursor;
- `finishedAt` stayed `null` and `logs/headstart-summary.json` kept counting.

A wrapper that dies without a signal leaves a stale lock; the next chunk detects
the dead pid, says so, and removes it. A chunk that makes no progress stops the
unit instead of looping, which is why the unit is `on-failure`: exit 0 means the
window is over, and a failure means someone should read `npm run status`.

To move the measurement to another host: `systemctl stop keeper-headstart.service`
(which pauses cleanly), copy `logs/headstart-state.json` and `logs/headstart.jsonl`
to the same paths on the new host, set the same `BASE_RPC_URL`, and start the unit
there. The clock does not restart; the gap is written into the journal as a
`resume` line with its length, so the window stays checkable for holes.

These units need a host that stays up. They are not for the build sandbox: a
checkout that is archived and restored has no systemd and no running processes,
and the measurement's elapsed time lives only in the two files above.

## Deploy (first time)

The deployment is signed on this host by the keeper key. The owner is a
constructor argument and is a cold wallet on a phone, so the key that signs the
deploy holds the operator role and never the owner role. There is no owner key on
this host to protect, because there is no owner key here at all.

```bash
# 1. Build and prove
npm run verify                     # includes the contract suite
FORK_RPC_URL=https://base-rpc.publicnode.com npm run test:fork

# 2. Name both roles. OWNER_ADDRESS is the phone wallet's address — a string, never
#    a private key in this environment. OPERATOR_ADDRESS is the key that lives here.
OWNER_ADDRESS=<cold owner address>      # the phone wallet
OPERATOR_ADDRESS=<hot keeper address>   # KEYSTORE_FILE / PRIVATE_KEY on this host

# 3. Preflight and inspect (sends nothing)
npm run deploy:contract

# 4. Deploy, signed by the keeper key
npm run deploy:contract -- --confirm

# 5. Record and verify
#    put FLASH_LIQUIDATOR=<address> in .env / Secrets, then:
npm run keys:check
npm run verify:contract
```

The deploy refuses to build a transaction when `OWNER_ADDRESS` or
`OPERATOR_ADDRESS` is unset, when the two name the same address, or when keeper key
material on this host is named as the owner. After mining it reads `owner()` and
`operator()` back and throws unless they are exactly `OWNER_ADDRESS` and
`OPERATOR_ADDRESS`. It also refuses to report success if the contract is paused, if
the wiring getters do not match the constructor arguments, or if the profit floor is
not the one it shipped.

The deploy key is the keeper key, so it ends up as the operator: it can liquidate
and cannot pause, rescue, set the operator or change the floor. Confirm all of that
on chain before funding anything — [RUNBOOK-OPS.md](RUNBOOK-OPS.md) section 0 has
the rules and the one-line check.

For a replacement of the existing contract, see
[Deploy the close-factor fix](#deploy-the-close-factor-fix).

## Deploy the close-factor fix

The source in this tree no longer matches the live contract. The live v3
`0xe6d017c30898077a86fd299ed09e27a48070e2ee` carries 7,638 bytes and cannot settle
a close-factor-capped repay. The source here carries `_settle` and
`RepayShortfall`, and builds to **7,678 bytes**, so this fix needs a new
deployment. Nothing in this section runs on its own: the owner decides, and every
sending command waits for the owner.

### 1. Freeze the commit

```bash
git status --short          # must print nothing
npm run verify              # must exit 0
FORK_RPC_URL=https://base-rpc.publicnode.com npm run test:fork   # must exit 0
```

Deploy from that commit only. A source that moved after the gate is a different
contract with the same name.

### 2. The constructor arguments, exactly

| Position | Name | Value |
| --- | --- | --- |
| 1 | `owner_` | `0xbdf5cC5F73e81E5BE2d495f04BAc1A864372407a` (cold owner) |
| 2 | `operator_` | `0xB2B33E9464c060aF8e6B95eaF77FE3954e7E13A0` (hot keeper) |
| 3 | `vault_` | `0xBA12222222228d8Ba445958a75a0704d566BF2C8` (Balancer V2 Vault) |
| 4 | `pool_` | `0xA238Dd80C259a72e81d7e4664a9801593F98d1c5` (Aave V3 Pool) |
| 5 | `router_` | `0x2626664c2603336E57B271c5C0b26F421741e481` (SwapRouter02) |
| 6 | `oracle_` | `0x2Cc0Fc26eD4563A5ce5e8bdcfe1A2878676Ae156` (AaveOracle) |
| 7 | `minProfitBps_` | `10` |

The script takes the Vault from its own constant and the other three from
`POOL_ADDRESS`, `SWAP_ROUTER` and `ORACLE`; the floor is
`DEFAULT_PROFIT_FLOOR_BPS` in `src/config.ts`, which is 10. `PROFIT_FLOOR_BPS` does
not change the deployment. If an env layer overrides a pool, router or oracle
address, the tuple changes: read the printed constructor block before you sign.

```bash
OWNER_ADDRESS=0xbdf5cC5F73e81E5BE2d495f04BAc1A864372407a \
OPERATOR_ADDRESS=0xB2B33E9464c060aF8e6B95eaF77FE3954e7E13A0 \
npm run deploy:contract
```

That command sends nothing. It prints the deployer, the seven arguments, the gas
and the cost, and stops.

### 3. The 14 allowed paths

A new contract starts with **no allowed swap path**. The constructor seeds only
`swapTargetAllowed[router]`. A keeper switched before the paths exist builds no
route, and every signed payload is dropped. So the list is recorded first.

The two WETH/USDC 0.05% paths are **not** allowed on v3. The other fourteen are:
twelve one-hop exits and two tBTC two-hop exits. Run this read-only check against
the live contract and keep the output with the deploy record.

```bash
RPC=https://base-rpc.publicnode.com
OLD=0xe6d017c30898077a86fd299ed09e27a48070e2ee

PATHS=$(cat <<'EOF'
true  cbETH-WETH-0.01  0x2ae3f1ec7f1f5012cfeab0185bfc7aa3cf0dec220000644200000000000000000000000000000000000006
true  cbETH-WETH-0.05  0x2ae3f1ec7f1f5012cfeab0185bfc7aa3cf0dec220001f44200000000000000000000000000000000000006
true  USDbC-WETH-0.05  0xd9aaec86b65d86f6a7b5b1b0c42ffa531710b6ca0001f44200000000000000000000000000000000000006
true  wstETH-WETH-0.01 0xc1cba3fcea344f92d9239c08c0568f6f2f0ee4520000644200000000000000000000000000000000000006
true  weETH-WETH-0.01  0x04c0599ae5a44757c0af6f9ec3b93da8976c150a0000644200000000000000000000000000000000000006
true  cbBTC-WETH-0.05  0xcbb7c0000ab88b473b1f5afd9ef808440eed33bf0001f44200000000000000000000000000000000000006
true  cbBTC-WETH-0.3   0xcbb7c0000ab88b473b1f5afd9ef808440eed33bf000bb84200000000000000000000000000000000000006
true  cbBTC-WETH-1     0xcbb7c0000ab88b473b1f5afd9ef808440eed33bf0027104200000000000000000000000000000000000006
true  cbBTC-USDC-0.05  0xcbb7c0000ab88b473b1f5afd9ef808440eed33bf0001f4833589fcd6edb6e08f4c7c32d4f71b54bda02913
true  cbBTC-USDC-0.3   0xcbb7c0000ab88b473b1f5afd9ef808440eed33bf000bb8833589fcd6edb6e08f4c7c32d4f71b54bda02913
true  EURC-USDC-0.05   0x60a3e35cc302bfa44cb288bc5a4f316fdb1adb420001f4833589fcd6edb6e08f4c7c32d4f71b54bda02913
true  AAVE-WETH-0.3    0x63706e401c06ac8513145b7687a14804d17f814b000bb84200000000000000000000000000000000000006
true  tBTC-cbBTC-USDC  0x236aa50979d5f3de3bd1eeb40e81137f22ab794b000064cbb7c0000ab88b473b1f5afd9ef808440eed33bf0001f4833589fcd6edb6e08f4c7c32d4f71b54bda02913
true  tBTC-cbBTC-WETH  0x236aa50979d5f3de3bd1eeb40e81137f22ab794b000064cbb7c0000ab88b473b1f5afd9ef808440eed33bf0001f44200000000000000000000000000000000000006
false WETH-USDC-0.05   0x42000000000000000000000000000000000000060001f4833589fcd6edb6e08f4c7c32d4f71b54bda02913
false USDC-WETH-0.05   0x833589fcd6edb6e08f4c7c32d4f71b54bda029130001f44200000000000000000000000000000000000006
EOF
)

check_paths() {
  local address=$1 fails=0 want label path got
  while read -r want label path; do
    got=$(cast call "$address" 'allowedPath(bytes32)(bool)' "$(cast keccak "$path")" --rpc-url "$RPC")
    if [ "$got" = "$want" ]; then
      echo "ok   $label $got"
    else
      echo "FAIL $label $got, expected $want"
      fails=$((fails + 1))
    fi
  done <<< "$PATHS"
  [ "$fails" -eq 0 ]
}

check_paths "$OLD"     # 14 true, 2 false; exit 0
```

If that check fails, stop. The live contract is not the one this runbook
describes, and its path set must be read and recorded before anything else.

### 4. Deploy

This is the only sending step, and it is the owner's call.

```bash
OWNER_ADDRESS=0xbdf5cC5F73e81E5BE2d495f04BAc1A864372407a \
OPERATOR_ADDRESS=0xB2B33E9464c060aF8e6B95eaF77FE3954e7E13A0 \
npm run deploy:contract -- --confirm
```

Record the address it prints, the block and the transaction hash. It refuses to
report success unless `owner()` and `operator()` read back exactly, the four
wiring getters match, the floor is 10 and `paused()` is false.

### 5. Read-back, before the switch

The deploy prints most of this. Read it again from the chain, because the point of
a read-back is that it does not depend on the script that wrote it.

```bash
NEW=0x<the address from step 4>
cast codesize "$NEW" --rpc-url "$RPC"                                          # 7678
cast call "$NEW" 'owner()(address)' --rpc-url "$RPC"                          # 0xbdf5...407a
cast call "$NEW" 'operator()(address)' --rpc-url "$RPC"                       # 0xB2B3...13A0
cast call "$NEW" 'minProfitBps()(uint256)' --rpc-url "$RPC"                   # 10
cast call "$NEW" 'paused()(bool)' --rpc-url "$RPC"                            # false
cast call "$NEW" 'vault()(address)' --rpc-url "$RPC"                          # 0xBA12...BF2C8
cast call "$NEW" 'pool()(address)' --rpc-url "$RPC"                           # 0xA238...d1c5
cast call "$NEW" 'router()(address)' --rpc-url "$RPC"                         # 0x2626...e481
cast call "$NEW" 'oracle()(address)' --rpc-url "$RPC"                         # 0x2Cc0...Ae156
cast call "$NEW" 'swapTargetAllowed(address)(bool)' 0x2626664c2603336E57B271c5C0b26F421741e481 --rpc-url "$RPC"  # true
check_paths "$NEW"                                                            # all 16 false, exit 1
```

The last line must fail: a fresh contract allows no path. `codesize` must be
7,678. A different size means a different source; do not switch to it.

`npm run verify:contract -- --address "$NEW"` publishes the source to Basescan
with these seven constructor arguments. It needs `BASESCAN_API_KEY`. A free key
is refused for chain 8453 by name, and the error gives the website route.

### 6. Allow the 14 paths (owner)

The owner sends one `setPathAllowed(path, true)` for each of the 14 `true` rows.
The keeper cannot use a path the contract refuses, and the contract refuses every
path until this runs.

```bash
printf '%s\n' "$PATHS" | while read -r want label path; do
  [ "$want" = true ] || continue
  cast send "$NEW" 'setPathAllowed(bytes,bool)' "$path" true --rpc-url "$RPC" --ledger
  echo "allowed $label"
done

check_paths "$NEW"     # 14 true, 2 false; exit 0
```

Sign with the owner wallet (Ledger or the owner keystore), never with the keeper
key on this host. Then re-run the check: it must pass.

### 7. Switch the keeper

One address, one layer. The keeper reads `FLASH_LIQUIDATOR` from four layers and
throws when two of them disagree, so edit the one that is in use and delete every
copy. A PM2 saved environment counts as a copy: `pm2 delete`, then `pm2 start`
reads the file again.

```bash
# .env, mode 600 — the new address
FLASH_LIQUIDATOR=0x<the address from step 4>
PROFIT_FLOOR_BPS=10
```

```bash
npm run check:config
npm run keys:check      # FLASH_LIQUIDATOR has code; signer is the operator; unpaused
npm run preflight      # roles, wiring, floor, owner separated from keeper
npm run status         # prints the contract it would call
```

Expect one known FAIL if the alert channel is still unset. Any other FAIL stops
the switch. Then restart the keeper and read the start line:

```bash
sudo systemctl restart keeper.service
journalctl -u keeper.service -n 20 --no-pager
```

The line must name the new address: `flash loan via 0x<new> (FLASH_LIQUIDATOR from
...)`. A restart drops every armed payload: the signature lives in memory and was
built against the old address. The new build also re-reads `allowedPath` right
before an armed send and drops a payload whose path the owner revoked, with
`pre-signed payload dropped: ...` and the rule `path-revoked`.

### 8. Rollback and close-out

- **Rollback:** put the old address back in `FLASH_LIQUIDATOR`, restart, and run
  `npm run status`. The old contract is unchanged.
- **After 24 hours with no fault**, pause the old contract from the owner wallet:
  `cast send 0xe6d017c30898077a86fd299ed09e27a48070e2ee 'setPaused(bool)' true
  --rpc-url "$RPC" --ledger`. Until then, keep it unpaused as the fallback.
- **Do not** run two keepers with the same key against two contracts. One key, one
  contract, one process.

## Deploy from CI (GitHub Actions)

`.github/workflows/deploy.yml` runs the same gate and the same script, from a
checkout of the commit you dispatch, so a deployment does not depend on one
machine or on an open chat session.

Configure once, in the repository:

| Kind | Name | Value |
| --- | --- | --- |
| Secret | `DEPLOY_KEY` | any funded key; a deploy-only key here keeps even the keeper key out of the signature |
| Secret | `RPC_URL` (optional) | a Base RPC; defaults to `https://base-rpc.publicnode.com` |
| Variable | `OWNER_ADDRESS` | the cold owner address, passed to the constructor |
| Variable | `OPERATOR_ADDRESS` | the hot keeper address to authorise |
| Environment | `base-mainnet` | add required reviewers to gate the signature |

The job stops before installing anything if `DEPLOY_KEY`, `OWNER_ADDRESS` or
`OPERATOR_ADDRESS` is missing, or if owner and operator are the same address; the
script's own checks then run unchanged: the chain must be 8453, both roles must be
set and different, and the balance must cover the buffered deploy cost.

Run it from **Actions → deploy → Run workflow**:

- `confirm: dry-run` (the default) runs `npm run verify`, then the deploy gate,
  and prints the deployer, gas, cost and requirement. Nothing is signed.
- `confirm: deploy` does exactly the same, then sends with `-- --confirm` and
  writes the new address to the run summary.

This route lets a deploy-only key stand at the signature instead of the keeper
key: `DEPLOY_KEY` stays in the repository's secrets, and the owner key never exists
anywhere but the phone. It must still never be added to the keeper's environment. The workflow takes `DEPLOY_KEY` only; a keystore file is not
injected into Actions, so a keystore deploy is the local route above. Record the address the run prints as `FLASH_LIQUIDATOR`, then run
`npm run verify:contract` and `npm run ready`.

## Pause and unpause (owner only)

```bash
cast send $FLASH_LIQUIDATOR "setPaused(bool)" true  --rpc-url $RPC_URL --private-key <owner key>
cast send $FLASH_LIQUIDATOR "setPaused(bool)" false --rpc-url $RPC_URL --private-key <owner key>
```

Pause stops the owner and the operator alike. `npm run keys:check` and
`preflight` both fail while paused, so an unrecorded pause cannot be forgotten.

## Rotate the keeper key (no redeploy)

```bash
# 1. New hot key in .env / Secrets (mode 600)
# 2. Owner authorises it
cast send $FLASH_LIQUIDATOR "setOperator(address)" <new keeper address> --rpc-url $RPC_URL --private-key <owner key>
# 3. Prove it
npm run keys:check            # signer must be owner or operator, unpaused
npm run preflight
```

The owner address is immutable. Rotating the **owner** means deploying a new
contract; plan that as a migration, not a key rotation.

## Top up the signer

The floor is `MIN_SIGNER_ETH` (default `0.005`). One full-limit send measured
`0.000766` ETH at head 66 million, so the floor is roughly six sends plus deploy.
Below the floor the keeper refuses to start rather than stranding itself after
one send.

## Incident response

| Symptom | First action | Then | Evidence to keep |
| --- | --- | --- | --- |
| `audit:verify` reports BROKEN | Stop the keeper (`touch STOP`) | Copy the whole `logs/` directory off-host before anything else | The file, its digest, the reported line number |
| `audit:verify -- --require` reports MISSING | Treat it as deleted evidence, not a fresh start | Find the file and its backups before the keeper writes again; never let an empty chain stand in for a lost one | The path, where it should have been, and who or what touched the directory |
| Preflight `policy state not halted` | Read `state/policy-state.json` | Fix the cause the halt names, then clear `halted` deliberately | The halt reason and the audit lines that led to it |
| `review:idle` reports `audit_silent` | Check the keeper process and its journal, not the loop | Restart deliberately and read the `start` line it writes | The gap between the last audit line and now |
| `STOP` file present unexpectedly | Treat as an incident, not a hiccup | Find who created it and when | Shell history, file mtime |
| Contract paused and nobody paused it | Owner: pause is already safe | Rotate the operator key, then unpause deliberately | The `PausedChanged` transaction |
| Lost-race storm (many loss lines) | Nothing: losses are not faults | Check the tip and gas ceiling against the observed range | Audit lines; do not raise limits without a measurement |
| Payout unverified | The keeper treats this as a fault and counts it | Check the `Liquidated` event and the owner balance delta yourself | The transaction hash and both balances |
| Suspected key compromise | Owner: `setPaused(true)` | `setOperator(0)`, sweep what you can, rotate the key, then unpause | All transactions, timestamps, and the audit chain |
| RPC failing or lying | Failover endpoint is automatic | Run `npm run keys:check` for latency and chain id per endpoint | Endpoint list and measured latency |

## Change control

| Change | Minimum before it lands |
| --- | --- |
| Anything in Tier 0 (custody) | `npm run verify`, `npm run test:fork` with a real RPC, a preflight run, and a second pair of eyes |
| `policy.json` | Record the new digest from `npm run preflight`; review the diff as a money change |
| A new Tier 1 module | A test that imports it, or `check:criticality` fails |
| A new script | A `package.json` entry, or `check:layout` fails |
| A new document | A link from `README.md` or `docs/INDEX.md`, or `check:layout` fails |
| Dependencies | Lockfile entry with an integrity hash; `check:security` enforces it |

## Never

- Delete the audit log to make `audit:verify` pass. Seal it: `npm run audit:seal`.
- Paste a key into chat, a commit, a command line, or a document.
- Run the keeper as the owner key on a networked host.
- Raise a limit because a trade was missed. Measure first, then change the policy.

## Records mirror (Postgres)

The keeper writes `logs/audit.jsonl` and never opens a database. The mirror is a
second copy for filing and for the day the host is gone, and it is written only
after the local chain verifies, so a copy can never be more trustworthy than the
original.

1. Set `DATABASE_URL` (Supabase → Project Settings → Database → Connection
   string → URI) in Settings → Project settings → Secrets, plus
   `DATABASE_SSL=verify`.
2. `npm run db:migrate` prints the target and applies nothing.
   `npm run db:migrate -- --confirm` applies `db/schema.sql` in one transaction.
   It is idempotent and creates only the `keeper` schema.
3. `npm run db:check` verifies the chain and prints how many lines the mirror is
   missing; it writes nothing.
4. `npm run db:sync` mirrors them in one transaction. `-- --archive` also stores
   a byte-exact copy of the file, one row per digest, for off-host retention.
5. Run `db:check` on a schedule. A gap that keeps growing is an alert, not a
   quiet backlog.

Refusals are the point: a broken chain, a local file the mirror has never seen,
or a seq already mirrored under a different hash all exit non-zero and write
nothing. Reconcile by hand; never delete the mirror to make the check pass.

## Monitor and adjust

The keeper never reads Postgres. Monitoring reads the mirror, writes findings, and
proposes; only a human command can change a knob.

1. `npm run db:sync` (or `db:check` for a read-only pass) keeps the mirror current.
   Each sync also appends a row to `keeper.policy_snapshots`, so a failure streak
   or a shrinking gas budget is visible before it halts the keeper.
2. `npm run ops:monitor` stores deterministic findings: `sync_missing`,
   `sync_stale`, `audit_silent`, `keeper_halted`, `failure_streak`, `gas_budget`,
   `payout_unverified`, `no_execution`, `skip_dominance`, `table_unmonitored`.
   The last one fires when the schema gains a table this monitor does not cover,
   so "every table is watched" is enforced, not remembered. One open row per
   code+subject; re-reporting refreshes it. Resolving one is deliberate —
   a resolved finding is never reopened silently.
3. `npm run ops:monitor -- --ai` additionally asks the configured model
   (`AI_BASE_URL`, `AI_MODEL`, `AI_API_KEY`) for adjustment proposals. It answers
   with a JSON list; anything that is not JSON, names an unknown knob, exceeds a
   bound, or has no rationale is refused whole and nothing is stored.
4. `npm run ops:apply -- --id N` prints the change and writes nothing.
   `npm run ops:apply -- --id N --confirm` re-checks the bound, merges into
   `state/tuning.json` (mode 600, atomic rename), marks the row applied, and
   appends a `tuning` line to the audit chain.
5. Restart the keeper. The start line and its audit record name every knob in
   force; `defaults` means the file was absent.

Only the five knobs in `src/tuning.ts` exist: poll interval, sweep interval, hot
tier health factor, hot tier size and arm TTL. A money parameter has no name in
that file, so no row, file or model answer can reach `policy.json`. Changing a
limit is a policy change: edit `policy.json`, run `npm run verify`, and re-read the
digest in the next start line.

## Idle review loop

The keeper writes to `logs/`; nobody is reading them at 03:00. `npm run review:idle`
is the reviewer that runs unattended. It is a shell loop on the host, not an agent:
it spawns no agent and calls no model, and it prints to stdout so whoever starts
it owns the record.

Each pass (default 300 s) runs `npm run audit:verify -- --require`,
`npm run check:loops`, `npm run timeline -- --check` and `npm run telemetry`.
A gate that passes prints one line; `telemetry` streams its board, because the
board is the reason the pass is worth reading; a failing gate prints its whole
output and stops neither the pass nor the loop, so one bad minute cannot blind
the next. A `STOP` file is reported as a finding, not silently passed over.
`--require` does the same for a vanished audit log: an absent file verifies
vacuously, and on a host that should have a trail its absence is a finding.
When the chain does verify, its newest line must also be recent: a pass whose
last audit line is more than 12 hours old reports `audit_silent`, the same
threshold `npm run ops:monitor` uses, because an intact chain proves what was
written, not that the keeper is still writing. A log with no line at all is a
finding too: there is no recorded run, and `--require` fails it as EMPTY.
`--once` runs a single pass and exits non-zero if any gate failed, which is the
form a timer or CI should use.
`npm run test:review` drives the script with a stub `npm` on `PATH` and pins its
arguments, the gate set and its exit codes, including SIGTERM during a pass.

| Need | Command |
| --- | --- |
| Review continuously in a terminal | `npm run review:idle` |
| One pass, exit status only | `npm run review:idle -- --once` |
| Keep a file while reviewing by hand | `npm run review:idle -- --once \| tee -a logs/review.log` |
| Host without systemd (cron) | `*/5 * * * * cd /srv/keeper && npm run review:idle -- --once >> logs/review.log 2>&1` |

### systemd timer (the unattended form)

`deploy/systemd/keeper-review.timer` starts `keeper-review.service` five minutes
after each pass finishes (`OnUnitInactiveSec`, measured from deactivation, not
from the start), so a slow pass delays the next one instead of shortening the
gap or stacking a second copy behind it. The service runs one pass; output goes
to journald. A pass still running at `TimeoutStartSec=300` is killed with
SIGTERM and the loop exits 143 rather than 0: a timed-out pass is a finding, not
a clean one.

```bash
sudo install -m 644 deploy/systemd/keeper-review.service deploy/systemd/keeper-review.timer /etc/systemd/system/
sudo systemctl daemon-reload
sudo systemctl enable --now keeper-review.timer
systemctl list-timers keeper-review.timer
journalctl -u keeper-review.service -n 50 --no-pager
```

Three values are host-specific: `User=`, `WorkingDirectory=` and the `PATH` in
`Environment=` (a keeper whose npm comes from nvm, volta or `/opt` must add that
bin directory, or `ExecStart` fails with 203/EXEC). `Documentation=` carries the
same `/srv/keeper` path. The sandbox is deliberately mild
(`ProtectSystem=full`, `PrivateTmp`, `NoNewPrivileges`) because npm and tsx write
their own caches; a stricter mount namespace failed to start when the cache
directories it needed did not exist yet.

What it cannot do: restart the keeper, send an alert, or judge a decision. It
reports what the gates already know, so a finding that needs a human still needs
one — the loop only guarantees it is written down where the next session looks.
