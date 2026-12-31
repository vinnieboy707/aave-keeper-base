<!-- living-doc: doc=policies edition=552cb541cf30 commit=78bf7e67 date=2026-12-31 -->
# Policies — every limit and control

Purpose: List every key and value in policy.json and every control row from controls.json so the safety rules are visible in one place.

Edition: commit 78bf7e67 | date 2026-12-31 | edition 552cb541cf30

## policy.json

**What this means:** This section records facts read from this build so a reader can check them without opening code.

| Key | Value |
| --- | --- |
| `version` | `2` |
| `maxDebtToCoverUsd` | `5000000` |
| `maxDailyRepayUsd` | `25000000` |
| `maxDailyGasUsd` | `1000` |
| `minProfitOverGasUsd` | `0` |
| `maxGasPriceGwei` | `50` |
| `maxPriorityFeeGwei` | `15` |
| `maxHealthFactor` | `1` |
| `minHealthFactor` | `0.5` |
| `maxSlippageBps` | `100` |
| `minBonusBps` | `300` |
| `maxGasUsd` | `300` |
| `tipShareBps` | `2000` |
| `maxTipShareBps` | `8000` |
| `tipEscalationStepBps` | `2000` |
| `maxFlashFeeBps` | `10` |
| `requirePayoutVerification` | `true` |
| `blockSanctionedBorrowers` | `true` |
| `maxConsecutiveFailures` | `3` |
| `cooldownMs` | `1000` |
| `allowedDebtAssets` | `[]` |
| `allowedCollateralAssets` | `[]` |
| `requireFlashFunding` | `true` |
| `requireOperatorSeparation` | `true` |
| `maxSliceWethUnits` | `4000` |
| `maxSliceWeethUnits` | `2000` |
| `maxSliceDefaultUnits` | `1000000` |
| `bundleAboveNetUsd` | `1000` |

## controls.json

**What this means:** This section records facts read from this build so a reader can check them without opening code.

Version 1; 70 controls. Source: [controls.json](../../controls.json).

| Control | Trait | Statement |
| --- | --- | --- |
| `P-01` | money | A single repayment may not exceed maxDebtToCoverUsd. |
| `P-02` | money | Cumulative repayment per UTC day may not exceed maxDailyRepayUsd. |
| `P-03` | money | Cumulative worst-case gas per UTC day may not exceed maxDailyGasUsd. |
| `P-04` | money | A trade whose net after gas is below gas cost plus minProfitOverGasUsd is refused. |
| `P-05` | money | Gas above maxGasPriceGwei is refused even when the trade is profitable. |
| `P-06` | money | The priority fee bid is cut to maxPriorityFeeGwei before signing. |
| `P-07` | money | Only positions at or below maxHealthFactor are acted on. |
| `P-08` | money | A health factor below minHealthFactor is treated as suspect data, not an opportunity. |
| `P-09` | money | Slippage above maxSlippageBps is refused. |
| `P-10` | money | A collateral bonus below minBonusBps is refused. |
| `P-11` | money | Estimated gas above maxGasUsd is refused. |
| `P-12` | runtime | The initial tip is tipShareBps of the profit headroom, never the whole trade. |
| `P-13` | runtime | Escalation stops at maxTipShareBps, so a bidding war cannot spend the floor. |
| `P-14` | runtime | A lost race adds only tipEscalationStepBps to the tip share. |
| `P-15` | money | A flash fee above maxFlashFeeBps fails payout verification. |
| `P-16` | runtime | Payouts are reconciled against the contract's own owner(), so a separated operator is never mistaken for the payee; with requirePayoutVerification on a structural anomaly (missing event, over-requested debt, fee above cap) is an execution fault, while a shortfall only alerts. |
| `P-17` | money | A sanctioned borrower is refused, and a missing list fails closed. |
| `P-18` | runtime | maxConsecutiveFailures execution faults halt the keeper and persist. |
| `P-19` | runtime | Sends are spaced by at least cooldownMs. |
| `P-20` | money | A debt asset outside allowedDebtAssets is refused. |
| `P-21` | money | A collateral asset outside allowedCollateralAssets is refused. |
| `P-22` | money | Live mode refuses direct funding while requireFlashFunding is on. |
| `P-23` | custody | Live signing requires the operator key and an owner at a different address. |
| `P-24` | money | The policy file version and every parameter are validated; nothing defaults. |
| `K-01` | custody | One role has exactly one signing source; a raw key plus a keystore is refused. |
| `K-02` | custody | A keystore or password file readable by another local user is refused. |
| `K-03` | custody | A keystore is opened only with the right password; the MAC is checked before use. |
| `K-04` | custody | A keystore whose declared address differs from the decrypted key is refused. |
| `K-05` | custody | The keeper key must be OPERATOR_ADDRESS before a wallet is built. |
| `K-06` | runtime | Startup refuses a live signer that is not the configured operator. |
| `K-07` | custody | A deploy that would put the hot key in charge is refused before any transaction is built: OWNER_ADDRESS or OPERATOR_ADDRESS unset, the two naming one address, or keeper key material named as the owner; after mining, owner() and operator() are read back and must equal the two addresses exactly. |
| `K-08` | custody | The deploy refuses an RPC that does not answer as the CHAIN_ID it was asked for. |
| `K-09` | custody | After mining, owner, vault, pool, router and paused are read back from chain. |
| `K-10` | tooling | A cold deploy key left in the environment after deployment fails preflight. |
| `K-12` | custody | A deploy whose signing key is not DEPLOYER_ADDRESS is refused before any estimate, so an empty or wrong key is named rather than reported as a gas revert. |
| `K-15` | custody | A deploy whose signing address has code on the deploy chain is refused: a contract address has no private key and can never sign. |
| `K-13` | custody | Every constructor argument must be this chain's own address, the configured owner and operator, and the configured profit floor; a Base address on a chain-1 deploy is refused. |
| `K-14` | custody | The deploy gas floor is judged on the signing wallet's balance, never the cold owner's, which is printed and never used for the decision. The chain-1 floor is 0.005 ETH, approved by the owner on 2026-12-13 and pinned by that test: the deploy costs 0.000091537146 ETH at 0.0778 gwei, so the floor covers about 55x (at least 50x) a fee spike. |
| `K-16` | custody | A contract address that belongs to another chain is refused by name, without guessing: FLASH_LIQUIDATOR must be the contract of the chain this process runs on. |
| `K-17` | custody | The keeper refuses to start unless the signing key is the contract's operator(), read from the contract and never from OPERATOR_ADDRESS, and the refusal names both addresses. |
| `K-11` | tooling | A secret file another user can read is a hard failure, not a warning. |
| `R-01` | runtime | A missing DRY_RUN means dry: live sending requires an explicit false. |
| `R-02` | runtime | The keeper refuses to start when the RPC does not answer as the CHAIN_ID it is configured for: Base 8453 or Ethereum mainnet 1. |
| `R-03` | runtime | The STOP kill switch halts the keeper before its next pass. |
| `R-04` | record | Every audit line is hash-linked and a broken chain is reported at the first break. |
| `R-05` | runtime | A halt survives restarts until a human clears the state file. |
| `R-06` | runtime | An uncaught crash is audited, halted, alerted and exits non-zero. |
| `R-07` | runtime | A half-configured alert channel is refused rather than silently dropping messages. |
| `T-01` | tooling | Every catch records, rethrows or states why; suppressions, TODOs, any and casts fail the build. |
| `T-02` | tooling | Every file is tiered; Tier 0/1 has test evidence; dependencies may not point downhill. |
| `T-03` | tooling | The root is allowlisted, every script is reachable, every doc is linked, the map is fresh. |
| `T-04` | tooling | Lockfile integrity, secret permissions, ignore rules and pasted keys are checked. |
| `T-05` | tooling | Readiness is a finite list of named checks, each PASS, FAIL or SKIPPED (a check that could not run), with the three critical signer rows guarded before readinessSummary counts them, one exit code. |
| `T-06` | tooling | Every policy key, strictness key and environment variable is covered by a control in this register. |
| `T-11` | tooling | Every liquidation lender requirement names a live vendor document, a code anchor, a named test and a status, and every open row has an open item with its safe behaviour. |
| `T-07` | tooling | The whole tree runs the gates together and a failure anywhere fails verify. |
| `D-01` | record | Every start line records the policy digest, so an audit line names the rules in force. |
| `D-02` | record | Readiness is written as a definition of done with a proof per row. |
| `D-03` | record | The sanctions list has a digest recorded at startup, tying a run to the list it screened. |
| `T-08` | runtime | An authorized adjustment outside its declared bound is refused, and no money parameter is adjustable. |
| `T-09` | tooling | Telemetry records a key by lane and label, refuses a credential-shaped value, and a write failure never aborts the caller. |
| `T-10` | tooling | A step that can spend money cannot run without an explicit confirmation, and activation state is written atomically. |
| `LEDGER-BALANCED` | money | A transaction whose debits do not equal its credits in each currency is refused before it is written. |
| `CAPS-CHECK` | money | A repayment or gas cost over a per-transaction cap is refused, and a daily cap cannot be overridden at all. |
| `CAPS-SIGN` | money | A liquidation cannot be signed without passing the cap gate: signing accepts only the value that gate builds. |
| `LEDGER-ORDER` | record | Every movement is written as an intent before it is sent and as an outcome, with the transaction hash, after; an outcome without an intent is refused. |
| `LEDGER-APPEND` | record | The ledger is append-only and hash-chained; an edited, deleted or reordered line fails verification by line number. |
| `RECONCILE` | record | The books are compared with a live Base reading and a difference beyond the stated tolerance fails the command. |
| `P-SLICE` | money | A collateral pool slice may not exceed the policy units cap (WETH 4000, weETH 2000, other 1000000), converted to debt USD with the oracle price and bonus; sizeTrade binds slice-cap and refuses a slice above the cap or below the ticket. |
| `P-BUNDLE-GATE` | money | An entry with net above bundleAboveNetUsd (1000 USD) must use the same-block bundle; BUNDLE_SEND off or no pre-signed payload armed refuses the entry with rule bundleRequired and never falls back to the plain send. |

A policy rule that refuses names the rule in the log and alert. Never widen a cap, lower a floor, remove a pause or add an allowlist address without the owner decision recorded in `docs/POLICY.md` and `AGENTS.md`.
