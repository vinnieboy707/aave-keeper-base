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
**72 controls · T0 15 · T1 22 · T2 14 · T3 12 · T4 9 · policy keys 28/28 · env vars 147 referenced · strictness keys 20 enforced**

| ID | Tier | Control | Enforced in | Evidence | On failure |
| --- | --- | --- | --- | --- | --- |
| K-01 | T0 | One role has exactly one signing source; a raw key plus a keystore is refused. | `src/signer.ts` — `two signing sources is ambiguous` | `tests/signer.test.ts` | refuse-start |
| K-02 | T0 | A keystore or password file readable by another local user is refused. | `src/signer.ts` — `assertOwnerOnly` | `tests/signer.test.ts` | refuse-start |
| K-03 | T0 | A keystore is opened only with the right password; the MAC is checked before use. | `src/signer.ts` — `MAC mismatch` | `tests/signer.test.ts` | refuse-start |
| K-04 | T0 | A keystore whose declared address differs from the decrypted key is refused. | `src/signer.ts` — `declares address` | `tests/signer.test.ts` | refuse-start |
| K-05 | T0 | The keeper key must be OPERATOR_ADDRESS before a wallet is built. | `src/signer.ts` — `attachKeeperSigner` | `tests/signer.test.ts` | refuse-start |
| K-07 | T0 | A deploy that would put the hot key in charge is refused before any transaction is built: OWNER_ADDRESS or OPERATOR_ADDRESS unset, the two naming one address, or keeper key material named as the owner; after mining, owner() and operator() are read back and must equal the two addresses exactly. | `src/deploy-roles.ts` — `keeper key material` | `tests/deploy-roles.test.ts` | refuse |
| K-08 | T0 | The deploy refuses an RPC that does not answer as the CHAIN_ID it was asked for. | `src/chains.ts` — `refusing to deploy: the RPC answers as chain` | `npm run deploy:contract` | refuse |
| K-09 | T0 | After mining, owner, vault, pool, router and paused are read back from chain. | `scripts/deploy.ts` — `wiring mismatch` | `npm run deploy:contract` | refuse |
| K-12 | T0 | A deploy whose signing key is not DEPLOYER_ADDRESS is refused before any estimate, so an empty or wrong key is named rather than reported as a gas revert. | `src/chains.ts` — `is not the configured deployer` | `tests/chains.test.ts` | refuse |
| K-13 | T0 | Every constructor argument must be this chain's own address, the configured owner and operator, and the configured profit floor; a Base address on a chain-1 deploy is refused. | `src/chains.ts` — `constructor ${name} is ` | `tests/chains.test.ts` | refuse |
| K-14 | T0 | The deploy gas floor is judged on the signing wallet's balance, never the cold owner's, which is printed and never used for the decision. The chain-1 floor is 0.005 ETH, approved by the owner on 2026-12-13 and pinned by that test: the deploy costs 0.000091537146 ETH at 0.0778 gwei, so the floor covers about 55x (at least 50x) a fee spike. | `src/chains.ts` — `the signing wallet` | `tests/chains.test.ts` | refuse |
| K-15 | T0 | A deploy whose signing address has code on the deploy chain is refused: a contract address has no private key and can never sign. | `src/chains.ts` — `has ${(code.length - 2) / 2} bytes of code` | `tests/chains.test.ts` | refuse |
| K-16 | T0 | A contract address that belongs to another chain is refused by name, without guessing: FLASH_LIQUIDATOR must be the contract of the chain this process runs on. | `src/chains.ts` — `is the FlashLiquidator on ` | `tests/chains.test.ts` | refuse-start |
| K-17 | T0 | The keeper refuses to start unless the signing key is the contract's operator(), read from the contract and never from OPERATOR_ADDRESS, and the refusal names both addresses. | `src/chains.ts` — `names ${input.contractOperator} as operator()` | `tests/chains.test.ts` | refuse-start |
| P-23 | T0 | Live signing requires the operator key and an owner at a different address. | `src/signer.ts` — `requireOperatorSeparation` | `tests/signer.test.ts` | refuse-start |
| CAPS-CHECK | T1 | A repayment or gas cost over a per-transaction cap is refused, and a daily cap cannot be overridden at all. | `src/caps.ts` — `export function checkCaps` | `tests/caps.test.ts` | refuse |
| CAPS-SIGN | T1 | A liquidation cannot be signed without passing the cap gate: signing accepts only the value that gate builds. | `src/prepared.ts` — `authorized: AuthorizedLiquidation` | `npm run check:caps` | refuse |
| LEDGER-BALANCED | T1 | A transaction whose debits do not equal its credits in each currency is refused before it is written. | `src/ledger.ts` — `export function assertBalanced` | `tests/ledger.test.ts` | refuse |
| P-01 | T1 | A single repayment may not exceed maxDebtToCoverUsd. | `src/policy.ts` — `rule: 'maxDebtToCoverUsd'` | `tests/policy.test.ts` | refuse |
| P-02 | T1 | Cumulative repayment per UTC day may not exceed maxDailyRepayUsd. | `src/policy.ts` — `rule: 'maxDailyRepayUsd'` | `tests/policy.test.ts` | refuse |
| P-03 | T1 | Cumulative worst-case gas per UTC day may not exceed maxDailyGasUsd. | `src/policy.ts` — `rule: 'maxDailyGasUsd'` | `tests/policy.test.ts` | refuse |
| P-04 | T1 | A trade whose net after gas is below gas cost plus minProfitOverGasUsd is refused. | `src/policy.ts` — `MIN_PROFIT_OVER_GAS_RULE` | `tests/policy.test.ts` | refuse |
| P-05 | T1 | Gas above maxGasPriceGwei is refused even when the trade is profitable. | `src/policy.ts` — `rule: 'maxGasPriceGwei'` | `tests/policy.test.ts` | refuse |
| P-06 | T1 | The priority fee bid is cut to maxPriorityFeeGwei before signing. | `src/gas-bid.ts` — `maxPriorityFeeGwei` | `tests/gas-bid.test.ts` | refuse |
| P-07 | T1 | Only positions at or below maxHealthFactor are acted on. | `src/policy.ts` — `rule: 'maxHealthFactor'` | `tests/policy.test.ts` | refuse |
| P-08 | T1 | A health factor below minHealthFactor is treated as suspect data, not an opportunity. | `src/policy.ts` — `rule: 'minHealthFactor'` | `tests/policy.test.ts` | refuse |
| P-09 | T1 | Slippage above maxSlippageBps is refused. | `src/policy.ts` — `rule: 'maxSlippageBps'` | `tests/policy.test.ts` | refuse |
| P-10 | T1 | Loose-profit rule (Chenzo, 2027-01-02): no bonus floor may refuse a trade netting above zero; minBonusBps must be 0 at policy load. | `src/policy.ts` — `policy.minBonusBps must be 0` | `tests/policy.test.ts` | refuse |
| P-11 | T1 | Estimated gas above maxGasUsd is refused. | `src/policy.ts` — `rule: 'maxGasUsd'` | `tests/policy.test.ts` | refuse |
| P-15 | T1 | A flash fee above maxFlashFeeBps fails payout verification. | `src/payout.ts` — `maxFlashFeeBps` | `tests/payout.test.ts` | failure |
| P-17 | T1 | A sanctioned borrower is refused, and a missing list fails closed. | `src/policy.ts` — `rule: 'sanctionsUnavailable'` | `tests/policy.test.ts` | refuse |
| P-20 | T1 | A debt asset outside allowedDebtAssets is refused. | `src/policy.ts` — `rule: 'debtAssetNotAllowed'` | `tests/policy.test.ts` | refuse |
| P-21 | T1 | A collateral asset outside allowedCollateralAssets is refused. | `src/policy.ts` — `rule: 'collateralNotAllowed'` | `tests/policy.test.ts` | refuse |
| P-22 | T1 | Live mode refuses direct funding while requireFlashFunding is on. | `src/policy.ts` — `rule: 'requireFlashFunding'` | `tests/policy.test.ts` | refuse-start |
| P-24 | T1 | The policy file version and every parameter are validated; nothing defaults. | `src/policy.ts` — `readNumber(source, 'version'` | `tests/policy.test.ts` | refuse-start |
| P-BUNDLE-GATE | T1 | An entry with net above bundleAboveNetUsd (1000 USD) must use the same-block bundle; BUNDLE_SEND off or no pre-signed payload armed refuses the entry with rule bundleRequired and never falls back to the plain send. | `src/bundle.ts` — `export function bundleEntryGate` | `tests/m341-decisions.test.ts` | refuse |
| P-SLICE | T1 | A collateral pool slice may not exceed the policy units cap (WETH 4000, weETH 2000, other 1000000), converted to debt USD with the oracle price and bonus; sizeTrade binds slice-cap, refuses a slice above the cap and takes a slice below the ticket when net is above zero (loose-profit rule). | `src/sizing.ts` — `binding: 'slice-cap' as const` | `tests/m341-decisions.test.ts` | refuse |
| K-06 | T2 | Startup refuses a live signer that is not the configured operator. | `src/index.ts` — `assessLiveSigner` | `tests/signer.test.ts` | refuse-start |
| P-12 | T2 | The initial tip is tipShareBps of the profit headroom, never the whole trade. | `src/keeper.ts` — `tipShareBps` | `tests/gas-bid.test.ts` | refuse |
| P-13 | T2 | Escalation stops at maxTipShareBps, so a bidding war cannot spend the floor. | `src/keeper.ts` — `maxTipShareBps` | `tests/gas-bid.test.ts` | refuse |
| P-14 | T2 | A lost race adds only tipEscalationStepBps to the tip share. | `src/keeper.ts` — `tipEscalationStepBps` | `tests/gas-bid.test.ts` | refuse |
| P-16 | T2 | Payouts are reconciled against the contract's own owner(), so a separated operator is never mistaken for the payee; with requirePayoutVerification on a structural anomaly (missing event, over-requested debt, fee above cap) is an execution fault, while a shortfall only alerts. | `src/keeper.ts` — `requirePayoutVerification` | `tests/payout-outcome.test.ts` | halt |
| P-18 | T2 | maxConsecutiveFailures execution faults halt the keeper and persist. | `src/policy.ts` — `consecutiveFailures >= policy.maxConsecutiveFailures` | `tests/policy.test.ts` | halt |
| P-19 | T2 | Sends are spaced by at least cooldownMs. | `src/policy.ts` — `rule: 'cooldownMs'` | `tests/policy.test.ts` | refuse |
| R-01 | T2 | A missing DRY_RUN means dry: live sending requires an explicit false. | `src/config.ts` — `const dryRun =` | `tests/config-private-key.test.ts` | refuse-start |
| R-02 | T2 | The keeper refuses to start when the RPC does not answer as the CHAIN_ID it is configured for: Base 8453 or Ethereum mainnet 1. | `src/index.ts` — `expected ${cfg.chainId}` | `npm run preflight` | refuse-start |
| R-03 | T2 | The STOP kill switch halts the keeper before its next pass. | `src/policy.ts` — `killSwitchEngaged` | `tests/policy.test.ts` | halt |
| R-05 | T2 | A halt survives restarts until a human clears the state file. | `src/policy.ts` — `haltReason` | `tests/policy.test.ts` | halt |
| R-06 | T2 | An uncaught crash is audited, halted, alerted and exits non-zero. | `src/fatal.ts` — `installFatalHandlers` | `tests/fatal.test.ts` | alert |
| R-07 | T2 | A half-configured alert channel is refused rather than silently dropping messages. | `src/alerts.ts` — `validateAlerts` | `tests/alerts.test.ts` | refuse-start |
| T-08 | T2 | An authorized adjustment outside its declared bound is refused, and no money parameter is adjustable. | `src/tuning.ts` — `money parameters are never adjustable` | `tests/tuning.test.ts` | refuse |
| K-10 | T3 | A cold deploy key left in the environment after deployment fails preflight. | `src/config.ts` — `assessDeployKeyResidue` | `tests/config-private-key.test.ts` | refuse-start |
| K-11 | T3 | A secret file another user can read is a hard failure, not a warning. | `src/config.ts` — `insecureSecretFiles` | `tests/config-private-key.test.ts` | refuse-start |
| T-01 | T3 | Every catch records, rethrows or states why; suppressions, TODOs, any and casts fail the build. | `scripts/strict-check.mjs` — `strictness.json` | `npm run check:strict` | exit-nonzero |
| T-02 | T3 | Every file is tiered; Tier 0/1 has test evidence; dependencies may not point downhill. | `scripts/criticality-check.mjs` — `illegal dependency` | `npm run check:criticality` | exit-nonzero |
| T-03 | T3 | The root is allowlisted, every script is reachable, every doc is linked, the map is fresh. | `scripts/layout-check.mjs` — `unexpected top-level entry` | `npm run check:layout` | exit-nonzero |
| T-04 | T3 | Lockfile integrity, secret permissions, ignore rules and pasted keys are checked. | `scripts/security-check.mjs` — `security hygiene` | `npm run check:security` | exit-nonzero |
| T-05 | T3 | Readiness is a finite list of named checks, each PASS, FAIL or SKIPPED (a check that could not run), with the three critical signer rows guarded before readinessSummary counts them, one exit code. | `scripts/preflight.ts` — `readinessSummary(guardedChecks)` | `npm run preflight` | exit-nonzero |
| T-06 | T3 | Every policy key, strictness key and environment variable is covered by a control in this register. | `scripts/controls-check.mjs` — `controls.json` | `npm run check:controls` | exit-nonzero |
| T-07 | T3 | The whole tree runs the gates together and a failure anywhere fails verify. | `package.json` — `check:controls` | `npm run verify` | exit-nonzero |
| T-09 | T3 | Telemetry records a key by lane and label, refuses a credential-shaped value, and a write failure never aborts the caller. | `src/telemetry.ts` — `assertNoSecretLeak` | `tests/telemetry.test.ts` | refuse |
| T-10 | T3 | A step that can spend money cannot run without an explicit confirmation, and activation state is written atomically. | `src/activation.ts` — `spends: true` | `tests/activation.test.ts` | refuse |
| T-11 | T3 | Every liquidation lender requirement names a live vendor document, a code anchor, a named test and a status, and every open row has an open item with its safe behaviour. | `scripts/liquidation-check.mjs` — `const rows = tableBetween(doc, 'requirements');` | `npm run check:liquidation` | exit-nonzero |
| D-01 | T4 | Every start line records the policy digest, so an audit line names the rules in force. | `src/policy.ts` — `policyDigest` | `tests/policy.test.ts` | record |
| D-02 | T4 | Readiness is written as a definition of done with a proof per row. | `docs/READINESS.md` — `Definition of done` | `npm run ready` | record |
| D-03 | T4 | The sanctions list has a digest recorded at startup, tying a run to the list it screened. | `src/sanctions.ts` — `sanctionsDigest` | `tests/sanctions.test.ts` | record |
| D-04 | T4 | The 48 Laws of Power are kept as a lawful operating doctrine, each with a rule, guardrail, application and check, and each cited by the vocabulary and policy. | `docs/doctrine/POWER_48.md` — `The lawful boundary` | `tests/power48.test.ts` | record |
| D-05 | T4 | The dashboard reads live state, names the source and California read time of every row, and shows a failed read as FAILED, never as zero. | `scripts/dashboard-refresh.mjs` — `A failed read is recorded as FAILED` | `tests/command-deck.test.ts` | record |
| LEDGER-APPEND | T4 | The ledger is append-only and hash-chained; an edited, deleted or reordered line fails verification by line number. | `src/ledger.ts` — `export function verifyLedger` | `npm run ledger:verify` | exit-nonzero |
| LEDGER-ORDER | T4 | Every movement is written as an intent before it is sent and as an outcome, with the transaction hash, after; an outcome without an intent is refused. | `src/ledger.ts` — `outcome ${draft.id} has no intent` | `tests/ledger.test.ts` | refuse |
| R-04 | T4 | Every audit line is hash-linked and a broken chain is reported at the first break. | `src/policy.ts` — `verifyAuditChain` | `tests/audit-chain.test.ts` | refuse-start |
| RECONCILE | T4 | The books are compared with a live Base reading and a difference beyond the stated tolerance fails the command. | `src/reconcile.ts` — `export function compareBooks` | `tests/reconcile.test.ts` | exit-nonzero |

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
