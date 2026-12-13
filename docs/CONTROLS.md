# Controls, and the gate that keeps them true

This is the machine-readable answer to "what is actually automated, and what
proves it". Every row is a control in [`controls.json`](../controls.json); every
control names the exact code anchor that enforces it, the test or gate that
proves it, and what happens when it fires.

`npm run check:controls` fails the build when any of these stop being true:

- a control's anchor has disappeared from the file that is supposed to enforce it;
- its test or gate does not exist, or a Tier 0/1 test does not import the module;
- a key in `policy.json` has no control, or a control names a key that is not there;
- a `strictness.json` rule is not read by the strict checker;
- a variable documented in `.env.example` is read by no code;
- a trait or a tier is empty;
- this table is stale.

The table below is generated. Do not hand-edit it; `npm run controls:sync`
rewrites it, and the gate fails on drift.

<!-- controls:start -->
**58 controls · T0 15 · T1 17 · T2 13 · T3 9 · T4 4 · policy keys 24/24 · env vars 52 referenced · strictness keys 15 enforced**

| ID | Tier | Control | Enforced in | Evidence | On failure |
| --- | --- | --- | --- | --- | --- |
| K-01 | T0 | One role has exactly one signing source; a raw key plus a keystore is refused. | `src/signer.ts` — `two signing sources is ambiguous` | `tests/signer.test.ts` | refuse-start |
| K-02 | T0 | A keystore or password file readable by another local user is refused. | `src/signer.ts` — `assertOwnerOnly` | `tests/signer.test.ts` | refuse-start |
| K-03 | T0 | A keystore is opened only with the right password; the MAC is checked before use. | `src/signer.ts` — `MAC mismatch` | `tests/signer.test.ts` | refuse-start |
| K-04 | T0 | A keystore whose declared address differs from the decrypted key is refused. | `src/signer.ts` — `declares address` | `tests/signer.test.ts` | refuse-start |
| K-05 | T0 | The keeper key must be OPERATOR_ADDRESS before a wallet is built. | `src/signer.ts` — `attachKeeperSigner` | `tests/signer.test.ts` | refuse-start |
| K-07 | T0 | A deploy that does not name the funded DEPLOYER_ADDRESS is refused, and the cold owner is never the signing key. | `scripts/deploy.ts` — `DEPLOYER_ADDRESS is not set` | `npm run deploy:contract` | refuse |
| K-08 | T0 | The deploy refuses an RPC whose chain id is not the CHAIN_ID it was given. | `scripts/deploy.ts` — `chainIdRefusal(rpcChainId, cfg.chainId)` | `npm run deploy:contract` | refuse |
| K-09 | T0 | After mining, owner, vault, pool, router and paused are read back from chain. | `scripts/deploy.ts` — `wiring mismatch` | `npm run deploy:contract` | refuse |
| K-12 | T0 | A deploy with a zero constructor address is refused before any send. | `src/chains.ts` — `zeroAddressRefusal` | `tests/chains.test.ts` | refuse |
| K-13 | T0 | A deploy whose constructor arguments are not the chain entry's own addresses is refused: the Base-addresses-on-chain-1 case. | `src/chains.ts` — `constructorRefusal` | `tests/chains.test.ts` | refuse |
| K-14 | T0 | A deploy from a balance below the chain's gas floor is refused; the floor is the stricter of the deploy cost and the chain minimum, and it is judged on the signing wallet, never the owner's. | `src/chains.ts` — `gasFloorRefusal` | `tests/chains.test.ts` | refuse |
| K-15 | T0 | Every chain address is identified by an on-chain read before it is used; a wrong answer is a failure, not a warning. | `src/chains.ts` — `verifyChainEntry` | `npm run verify:chains` | refuse |
| K-16 | T0 | The contract owner is the constructor's fourth argument, so the deploying key pays gas and owns nothing. | `contracts/FlashLiquidator.sol` — `owner = owner_;` | `npm run test:contract` | failure |
| K-17 | T0 | The owner address passed to the constructor must be OWNER_ADDRESS, or the deploy is refused. | `src/chains.ts` — `constructorRefusal` | `tests/chains.test.ts` | refuse |
| P-23 | T0 | Live signing requires the operator key and an owner at a different address. | `src/signer.ts` — `requireOperatorSeparation` | `tests/signer.test.ts` | refuse-start |
| P-01 | T1 | A single repayment may not exceed maxDebtToCoverUsd. | `src/policy.ts` — `rule: 'maxDebtToCoverUsd'` | `tests/policy.test.ts` | refuse |
| P-02 | T1 | Cumulative repayment per UTC day may not exceed maxDailyRepayUsd. | `src/policy.ts` — `rule: 'maxDailyRepayUsd'` | `tests/policy.test.ts` | refuse |
| P-03 | T1 | Cumulative worst-case gas per UTC day may not exceed maxDailyGasUsd. | `src/policy.ts` — `rule: 'maxDailyGasUsd'` | `tests/policy.test.ts` | refuse |
| P-04 | T1 | A trade below minNetProfitUsd is refused. | `src/policy.ts` — `rule: 'minNetProfitUsd'` | `tests/policy.test.ts` | refuse |
| P-05 | T1 | Gas above maxGasPriceGwei is refused even when the trade is profitable. | `src/policy.ts` — `rule: 'maxGasPriceGwei'` | `tests/policy.test.ts` | refuse |
| P-06 | T1 | The priority fee bid is cut to maxPriorityFeeGwei before signing. | `src/gas-bid.ts` — `maxPriorityFeeGwei` | `tests/gas-bid.test.ts` | refuse |
| P-07 | T1 | Only positions at or below maxHealthFactor are acted on. | `src/policy.ts` — `rule: 'maxHealthFactor'` | `tests/policy.test.ts` | refuse |
| P-08 | T1 | A health factor below minHealthFactor is treated as suspect data, not an opportunity. | `src/policy.ts` — `rule: 'minHealthFactor'` | `tests/policy.test.ts` | refuse |
| P-09 | T1 | Slippage above maxSlippageBps is refused. | `src/policy.ts` — `rule: 'maxSlippageBps'` | `tests/policy.test.ts` | refuse |
| P-10 | T1 | A collateral bonus below minBonusBps is refused. | `src/policy.ts` — `rule: 'minBonusBps'` | `tests/policy.test.ts` | refuse |
| P-11 | T1 | Estimated gas above maxGasUsd is refused. | `src/policy.ts` — `rule: 'maxGasUsd'` | `tests/policy.test.ts` | refuse |
| P-15 | T1 | A flash fee above maxFlashFeeBps fails payout verification. | `src/payout.ts` — `maxFlashFeeBps` | `tests/payout.test.ts` | failure |
| P-17 | T1 | A sanctioned borrower is refused, and a missing list fails closed. | `src/policy.ts` — `rule: 'sanctionsUnavailable'` | `tests/policy.test.ts` | refuse |
| P-20 | T1 | A debt asset outside allowedDebtAssets is refused. | `src/policy.ts` — `rule: 'debtAssetNotAllowed'` | `tests/policy.test.ts` | refuse |
| P-21 | T1 | A collateral asset outside allowedCollateralAssets is refused. | `src/policy.ts` — `rule: 'collateralNotAllowed'` | `tests/policy.test.ts` | refuse |
| P-22 | T1 | Live mode refuses direct funding while requireFlashFunding is on. | `src/policy.ts` — `rule: 'requireFlashFunding'` | `tests/policy.test.ts` | refuse-start |
| P-24 | T1 | The policy file version and every parameter are validated; nothing defaults. | `src/policy.ts` — `readNumber(source, 'version'` | `tests/policy.test.ts` | refuse-start |
| K-06 | T2 | Startup refuses a live signer that is not the configured operator. | `src/index.ts` — `assessLiveSigner` | `tests/signer.test.ts` | refuse-start |
| P-12 | T2 | The initial tip is tipShareBps of the profit headroom, never the whole trade. | `src/keeper.ts` — `tipShareBps` | `tests/gas-bid.test.ts` | refuse |
| P-13 | T2 | Escalation stops at maxTipShareBps, so a bidding war cannot spend the floor. | `src/keeper.ts` — `maxTipShareBps` | `tests/gas-bid.test.ts` | refuse |
| P-14 | T2 | A lost race adds only tipEscalationStepBps to the tip share. | `src/keeper.ts` — `tipEscalationStepBps` | `tests/gas-bid.test.ts` | refuse |
| P-16 | T2 | With requirePayoutVerification on, an unverifiable payout is an execution fault. | `src/keeper.ts` — `requirePayoutVerification` | `npm run preflight` | halt |
| P-18 | T2 | maxConsecutiveFailures execution faults halt the keeper and persist. | `src/policy.ts` — `consecutiveFailures >= policy.maxConsecutiveFailures` | `tests/policy.test.ts` | halt |
| P-19 | T2 | Sends are spaced by at least cooldownMs. | `src/policy.ts` — `rule: 'cooldownMs'` | `tests/policy.test.ts` | refuse |
| R-01 | T2 | A missing DRY_RUN means dry: live sending requires an explicit false. | `src/config.ts` — `const dryRun =` | `tests/config-private-key.test.ts` | refuse-start |
| R-02 | T2 | The keeper refuses to start when the RPC is not the chain its config names. | `src/index.ts` — `refusing to run: RPC is chain` | `npm run preflight` | refuse-start |
| R-03 | T2 | The STOP kill switch halts the keeper before its next pass. | `src/policy.ts` — `killSwitchEngaged` | `tests/policy.test.ts` | halt |
| R-05 | T2 | A halt survives restarts until a human clears the state file. | `src/policy.ts` — `haltReason` | `tests/policy.test.ts` | halt |
| R-06 | T2 | An uncaught crash is audited, halted, alerted and exits non-zero. | `src/fatal.ts` — `installFatalHandlers` | `tests/fatal.test.ts` | alert |
| R-07 | T2 | A half-configured alert channel is refused rather than silently dropping messages. | `src/alerts.ts` — `validateAlerts` | `tests/alerts.test.ts` | refuse-start |
| K-10 | T3 | A cold deploy key left in the environment after deployment fails preflight. | `src/config.ts` — `assessDeployKeyResidue` | `tests/config-private-key.test.ts` | refuse-start |
| K-11 | T3 | A secret file another user can read is a hard failure, not a warning. | `src/config.ts` — `insecureSecretFiles` | `tests/config-private-key.test.ts` | refuse-start |
| T-01 | T3 | Every catch records, rethrows or states why; suppressions, TODOs, any and casts fail the build. | `scripts/strict-check.mjs` — `strictness.json` | `npm run check:strict` | exit-nonzero |
| T-02 | T3 | Every file is tiered; Tier 0/1 has test evidence; dependencies may not point downhill. | `scripts/criticality-check.mjs` — `illegal dependency` | `npm run check:criticality` | exit-nonzero |
| T-03 | T3 | The root is allowlisted, every script is reachable, every doc is linked, the map is fresh. | `scripts/layout-check.mjs` — `unexpected top-level entry` | `npm run check:layout` | exit-nonzero |
| T-04 | T3 | Lockfile integrity, secret permissions, ignore rules and pasted keys are checked. | `scripts/security-check.mjs` — `security hygiene` | `npm run check:security` | exit-nonzero |
| T-05 | T3 | Readiness is a finite list of named checks, each PASS or FAIL, one exit code. | `scripts/preflight.ts` — `checks.length - failed.length` | `npm run preflight` | exit-nonzero |
| T-06 | T3 | Every policy key, strictness key and environment variable is covered by a control in this register. | `scripts/controls-check.mjs` — `controls.json` | `npm run check:controls` | exit-nonzero |
| T-07 | T3 | The whole tree runs the gates together and a failure anywhere fails verify. | `package.json` — `check:controls` | `npm run verify` | exit-nonzero |
| D-01 | T4 | Every start line records the policy digest, so an audit line names the rules in force. | `src/policy.ts` — `policyDigest` | `tests/policy.test.ts` | record |
| D-02 | T4 | Readiness is written as a definition of done with a proof per row. | `docs/READINESS.md` — `Definition of done` | `npm run ready` | record |
| D-03 | T4 | The sanctions list has a digest recorded at startup, tying a run to the list it screened. | `src/sanctions.ts` — `sanctionsDigest` | `tests/sanctions.test.ts` | record |
| R-04 | T4 | Every audit line is hash-linked and a broken chain is reported at the first break. | `src/policy.ts` — `verifyAuditChain` | `tests/audit-chain.test.ts` | refuse-start |

<!-- controls:end -->

## How to add a control

1. Add the parameter to `policy.json`, `loadPolicy()` and the enforcement point.
   A parameter that is loaded but never read is a lie, and `check:controls`
   will reject it.
2. Add a test that exercises the refusal, not just the happy path.
3. Add one entry to `controls.json`: trait, tier, statement, `policy` keys,
   `enforcedIn` as `path:unique-anchor`, `evidence` as a test path or
   `npm run <gate>`, and the outcome.
4. Run `npm run controls:sync`, then `npm run verify`.

Tier 0 controls are custody: anything that decrypts a key, builds calldata,
signs, sends or reconciles money. Tier 1 is a deterministic money rule. The
tiers are defined in [CRITICALITY.md](CRITICALITY.md), and a control may not
claim a lower tier than the code it pins.
