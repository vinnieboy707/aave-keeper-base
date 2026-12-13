[← docs map](INDEX.md)

# Runbook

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
npm run audit:verify     # the trail from the last run still links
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
DRY_RUN=false npm run dev          # live loop (requires KEYSTORE_FILE or PRIVATE_KEY, plus FLASH_LIQUIDATOR)
touch STOP                         # graceful stop: the keeper checks this file each tick
rm STOP                            # only after the incident is understood
```

One keeper per key. Two processes with the same key race each other, waste gas,
and make the audit trail ambiguous.

## Deploy (first time)

```bash
# 1. Build and prove
npm run verify                     # includes the contract suite
npm run test:fork                  # mainnet liquidation; add FORK_RPC_URL for Base

# 2. Preflight and inspect (sends nothing)
#    Keystore of the FUNDED DEPLOYER (preferred; the file stays where it is):
DEPLOY_KEYSTORE_FILE=<deployer keystore> DEPLOY_KEYSTORE_PASSWORD_FILE=<deployer password> \
  DEPLOYER_ADDRESS=<funded deployer> OWNER_ADDRESS=<cold owner> OPERATOR_ADDRESS=<hot keeper> \
  npm run deploy:contract

# 3. Deploy from the funded deployer key
DEPLOY_KEYSTORE_FILE=<deployer keystore> DEPLOY_KEYSTORE_PASSWORD_FILE=<deployer password> \
  DEPLOYER_ADDRESS=<funded deployer> OWNER_ADDRESS=<cold owner> OPERATOR_ADDRESS=<hot keeper> \
  npm run deploy:contract -- --confirm

#    Raw fallback: use DEPLOY_KEY=<deployer key> instead of the two keystore variables.

# 4. The owner authorises the keeper, on the owner's device
cast send <contract> "setOperator(address)" <hot keeper> --rpc-url <rpc> --keystore <owner keystore>

# 5. Record and verify
#    put FLASH_LIQUIDATOR=<address> in .env / Secrets, then:
npm run keys:check
npm run verify:contract
```

The deploy signs with `DEPLOYER_ADDRESS`, the funded wallet, and never with the
cold owner: the owner is a constructor argument, so the deployer pays gas and
owns nothing. The script refuses to start if the signer is not the configured
deployer, and refuses to report success if the contract is paused, if the on-chain
owner is not `OWNER_ADDRESS`, or if the wiring getters do not match. It cannot set
the operator, because `setOperator` is owner-only — the owner does that in step 4.

## Deploy from CI (GitHub Actions)

`.github/workflows/deploy.yml` runs the same gate and the same script, from a
checkout of the commit you dispatch, so a deployment does not depend on one
machine or on an open chat session.

Configure once, in the repository:

| Kind | Name | Value |
| --- | --- | --- |
| Secret | `DEPLOY_KEY` | the funded deployer key; read only by `deploy:contract`, owns nothing |
| Secret | `RPC_URL` (optional) | a Base RPC; defaults to `https://base-rpc.publicnode.com` |
| Variable | `DEPLOYER_ADDRESS` | the funded deployer address the signer must equal |
| Variable | `OWNER_ADDRESS` | the cold owner, passed to the constructor |
| Variable | `OPERATOR_ADDRESS` | the hot keeper address the owner authorises afterwards |
| Environment | `base-mainnet` | add required reviewers to gate the signature |

The job stops before installing anything if `DEPLOY_KEY`, `DEPLOYER_ADDRESS`,
`OWNER_ADDRESS` or `OPERATOR_ADDRESS` is missing, or if owner and operator are
the same address — the script's own checks then run unchanged: the signer must be
`DEPLOYER_ADDRESS`, the chain must be the one requested, and the **signer's**
balance must cover the buffered deploy cost and the chain gas floor.

Run it from **Actions → deploy → Run workflow**:

- `confirm: dry-run` (the default) runs `npm run verify`, then the deploy gate,
  and prints the deployer, gas, cost and requirement. Nothing is signed.
- `confirm: deploy` does exactly the same, then sends with `-- --confirm` and
  writes the new address to the run summary.

This route is why the cold key need not touch the keeper host: `DEPLOY_KEY`
stays in the repository's secrets. It must still never be added to the keeper's
environment. The workflow takes `DEPLOY_KEY` only; a keystore file is not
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
| Preflight `policy state not halted` | Read `state/policy-state.json` | Fix the cause the halt names, then clear `halted` deliberately | The halt reason and the audit lines that led to it |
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
