# Documentation map

Every document here is normative: it describes what this system does and
must be true. If code and a document disagree, one of them is a bug.

**The only deployable contract is `contracts/FlashLiquidator.sol`; everything else
(`contracts/test/`, `incomplete-contract-pieces/`) is reference only.**

| Document | Kind | What it answers |
| --- | --- | --- |
| [SECURITY.md](SECURITY.md) | Normative | Threat-to-control matrix, evidence per control, and the honest "not covered" list |
| [POLICY.md](POLICY.md) | Normative | Every money rule, the measured gas floor, and the one-command deploy gate |
| [TERMUX.md](TERMUX.md) | Normative | Termux install, the exact project folder, the secret file and the commands, with the home-folder error named |
| [PHONE-COMPLETE-STEPS.md](PHONE-COMPLETE-STEPS.md) | Normative | The one-line finish command and the four ordered phone steps to finish the mainnet keeper: operator key, 0.005 ETH finish target with zero owner funding when the operator holds it, webhook pair, live start, with the fresh readiness snapshot |
| [REPORTING.md](REPORTING.md) | Normative | The roll: one report per 100 executions, its fields, its sources and its delivery retry |
| [cloud-brain/DEPLOY.md](../cloud-brain/DEPLOY.md) | Normative | The Cloud Brain one-step deploy: the exact button order, the two links, every required secret name, the read-only `npm run brain:preflight` check, and links to the audit records |
| [cloud-brain/README.md](../cloud-brain/README.md) | Normative | The Cloud Brain Worker: required secrets, deploy blockers, the read-only preflight, the deploy check and the test counts |
| [cloud-brain/VERIFY.md](../cloud-brain/VERIFY.md) | Normative | The Cloud Brain verification record: the m182 token shape guard, m179 link redaction and earlier m166 shield and m164 preflight records, with test counts, mutation rules and scratch red proofs |
| [SCHEMAS.md](SCHEMAS.md) | Normative | Every Supabase table, column, key, index, view and retention rule for the keeper mirror and `public.fee_ledger`, with its source |
| [LOOP.md](LOOP.md) | Normative | The shared event log and instruction feed: the rows this keeper writes, when, and what it reads back |
| [SELF-REPAIR.md](SELF-REPAIR.md) | Normative | The keeper's own health as five rules: each trigger, action, off switch and test name, every refusal, and the four blocked items |
| [CI.md](CI.md) | Normative | What GitHub actually did: zero successful runs ever, a job created that no runner takes, the self-hosted runner install, and the gate that needs no GitHub |
| [FRONT-RUNNING.md](FRONT-RUNNING.md) | Normative | How to be first: the Arbitrum priority-fee bid and its five refusals, the 125 ms rounds, prepared calldata, and the measured latency with its phone finding |
| [AUDIT-CLAIMS.md](AUDIT-CLAIMS.md) | Normative | The claim audit: every documented limit, refusal and count with its source, its action and the test that proves it, plus what could not be resolved |
| [docs/AUDIT-RESOLUTION.md](AUDIT-RESOLUTION.md) | Normative | Every open finding from the canonical and five-properties audits with its status, the fix or owner needed, and the source line; AUDIT-CLAIMS.md has none left open |
| [docs/TEST-RED-PROOFS.md](TEST-RED-PROOFS.md) | Normative | One hundred ninety-seven guard proofs: the break, the red test line, the restore and the green rerun |
| [SYSTEM-MAP.md](SYSTEM-MAP.md) | Normative | Every subsystem, measured profit indicator, policy field, verified address and refusal in one map |
| [POOL-SEARCH.md](POOL-SEARCH.md) | Normative | Every flash provider on Base with its assets and sizes, the pool neglect ranking, and the cost gate in bps |
| [PROVIDER-AUDIT.md](PROVIDER-AUDIT.md) | Normative | The eleven flash-loan families in `RouteExecutor`: on Base or not, fee, repayment timing, callback auth, and every risk with severity |
| [AUDIT-FIVE-PROPERTIES.md](AUDIT-FIVE-PROPERTIES.md) | Normative | Rounding, repayment, callback auth, controls and invariants: the named test for each, what ran, and every unproven row |
| [CRITICALITY.md](CRITICALITY.md) | Normative | The five tiers, the dependency law, the generated inventory and connection matrix |
| [MAP.md](MAP.md) | Generated | Every module and exported function: declared inputs, returned keys, calls, writes, refusals, callers and whether a test calls it; the map the integrity check reads |
| [KEYS.md](KEYS.md) | Normative | What each key is for, key separation, rotation, and what a free Etherscan key can do |
| [docs/OPERATOR-ROTATION.md](OPERATOR-ROTATION.md) | Normative | What an operator rotation is, why it needs the owner key, the command, every refusal, and the balance a new operator needs |
| [docs/RESCUE.md](RESCUE.md) | Normative | The owner-only ERC-20 rescue script, the current ETH-rescue gap, the future contract plan, the Base v4/v2 source status, and the Base v1-v3 pause/zero-transfer runbook recorded for Chenzo |
| [docs/BUNDLE-SEND.md](BUNDLE-SEND.md) | Normative | The pre-signed bundle path: arm, gas rule, bid, submission to Flashbots and Titan, every relay answer, and the one key that arms it |
| [docs/ALLOW-PATHS-MAINNET.md](ALLOW-PATHS-MAINNET.md) | Normative | The owner step that allows the swap paths on mainnet: what runs in what order, the two phone commands, every refusal and its fix |
| [docs/TRIGGERS-KEEPER.md](TRIGGERS-KEEPER.md) | Normative | The four head triggers: what each does, one head's RPC cost, what happens when each fails, and its switch |
| [docs/ACCOUNT-PREDICTIONS.md](ACCOUNT-PREDICTIONS.md) | Normative | The cross-sectional risk score and tiers, the seven ordered indicators, the ignored inputs, and the multi-trigger acceptance rule |
| [docs/DEBT-LOOP.md](DEBT-LOOP.md) | Normative | The six-link debt loop check: what each link proves, the evidence file, the command and the alert on any break |
| [RUNBOOK.md](RUNBOOK.md) | Normative | The procedures: deploy, start, pause, rotate, top up, respond to an incident |
| [RUNBOOK-OPS.md](RUNBOOK-OPS.md) | Normative | Operating the 72-hour measurement on the `keeper-headstart` user unit: healthy state, symptom table, safe pause and resume, the decision point |
| [TROUBLESHOOTING.md](TROUBLESHOOTING.md) | Normative | The five-phase diagnostic method for a green gate and a wrong behaviour, and the instruments it uses |
| [INCIDENTS.md](INCIDENTS.md) | Normative | Every defect found in production or by a gate, its cause, its fix and its guard |
| [COMPLIANCE.md](COMPLIANCE.md) | Normative | Which controls are permanent, which are deferred, and the trigger that ends each deferral |
| [STRICT.md](STRICT.md) | Normative | What "no silent error" means, the rules that enforce it, the fatal path, and its limits |
| [CONTROLS.md](CONTROLS.md) | Normative | Every automated control, the code anchor that enforces it, its evidence, and its failure outcome |
| [docs/audit/phone-steps-audit-2026-12-19.md](audit/phone-steps-audit-2026-12-19.md) | Normative | The phone-steps audit: the missing scratch file, the failing commands, the exact fixes and the fix record |
| [docs/audit/cloud-brain-guards-2026-12-19.md](audit/cloud-brain-guards-2026-12-19.md) | Normative | The Cloud Brain money and key guard audit: every write path, the leak attempts, findings 1-4 and the fix record |
| [docs/audit/cloud-brain-guards-recheck-2026-12-19.md](audit/cloud-brain-guards-recheck-2026-12-19.md) | Normative | The m162 Cloud Brain guard re-check and the m166 fix record: second-method red proofs, the bare-token leak probe and the R1 rule-gate failure and fix |
| [docs/audit/m161-phone-steps-and-cloud-brain-verify-2026-12-19.md](audit/m161-phone-steps-and-cloud-brain-verify-2026-12-19.md) | Normative | The m161 verification proof: the phone-doc scan, the gate:100 failure line, the RUNBOOK fixes, 19 scratch red proofs and the Cloud Brain deploy-check CLI checks |
| [docs/audit/m165-deploy-check-verify-2026-12-19.md](audit/m165-deploy-check-verify-2026-12-19.md) | Normative | The m165 independent verification of the Cloud Brain deploy-check: commit and file hashes, money-table, missing-secret, token and watch-link refusal attempts, CLI leak scans and 9 scratch guard breaks |
| [docs/audit/m167-maker-sky-research-verify-2026-12-19.md](audit/m167-maker-sky-research-verify-2026-12-19.md) | Normative | The m167 independent verification of the Maker/Sky liquidation research: file hashes, source reads, recomputed figures, failed reads and limits |
| [docs/audit/m168-m161-m164-claim-audit-2026-12-19.md](audit/m168-m161-m164-claim-audit-2026-12-19.md) | Normative | The m168 claim audit: re-run of every cited m161 and m164 command, hash and red proof, and the one overstated m161 B5 claim |
| [docs/audit/m171-cloud-brain-secret-leak-verify-2026-12-19.md](audit/m171-cloud-brain-secret-leak-verify-2026-12-19.md) | Normative | The m171 second-method verification of the m166 Cloud Brain link-secret fixes: leak probes for error text, logs, a database row and an ntfy alert, the deploy-script watch-link check and its residual echo gap, and the red/green proof of each new m166 test |
| [docs/audit/m172-agents-md-number-drift-2026-12-19.md](audit/m172-agents-md-number-drift-2026-12-19.md) | Normative | The m172 root AGENTS.md hard number drift check: the profit floor rule, the latest measured gas read, every hard number with its source and California read time, the corrected webhook count and the drift test red proofs |
| [docs/audit/m174-watch-mainnet-verify-2026-12-19.md](audit/m174-watch-mainnet-verify-2026-12-19.md) | Normative | The m174 watch-mainnet second-method check: the missing canonical watch file at block 26,665,623 named FAILED, an independent recompute at that block, the side-by-side comparison and the host failures seen |
| [docs/audit/m176-swap-fee-verify-2026-12-19.md](audit/m176-swap-fee-verify-2026-12-19.md) | Normative | The m176 swap-fee second-method check: the document and path hashes, an independent recompute of the round-trip swap fee for the two nearest accounts, the side-by-side comparison and the limits |
| [docs/audit/m181-guard-commit-claims-2026-12-19.md](audit/m181-guard-commit-claims-2026-12-19.md) | Normative | The m181 audit of the four guard commits 3ca2ef5, 4d13ab6, ba9ab09 and 14017fb: each claim with its file and line proof, the 32 proven and 19 unproven claims, the m176 rounding error, the m172 six-repo gap, and what proof would settle each unproven claim |
| [docs/audit/m187-unproven-claims-2026-12-19.md](audit/m187-unproven-claims-2026-12-19.md) | Normative | The m187 settlement of the 19 unproven m181 claims: archive re-reads at blocks 26,665,576, 26,665,624 and 26,665,951 with raw outputs, reruns of the m172 and m178 red proofs and full test and verify runs, the m176 rounding and tolerance corrections, the m172 six-repo wording fix, the 16 claims settled by the repo and the 3 left for Chenzo with exact steps |
| [docs/audit/m183-clean-clone-verify-2026-12-19.md](audit/m183-clean-clone-verify-2026-12-19.md) | Normative | The m183 clean-clone verification at main commit 1ced8b4: a fresh clone with no node_modules, no build output, no state and a fresh npm cache, the California start and end times and exit codes for npm run verify, npm run brain:verify and npm run check:index, the test counts, the compiler warnings and the application WARN lines from tests |
| [docs/audit/m188-nearest-net-verify-2026-12-19.md](audit/m188-nearest-net-verify-2026-12-19.md) | Normative | The m188 second-method check of the nearest-accounts net doc at block 26,666,546: blastapi and drpc reads, pool-state simulation and Quoter V1 instead of QuoterV2, the side-by-side net comparison per account and the gap cause from the one-way swap fee rounding |
| [docs/audit/m191-m186-fix-and-m181-settlement-2026-12-19.md](audit/m191-m186-fix-and-m181-settlement-2026-12-19.md) | Normative | The m191 fix of the m186 net values, the fresh tracked watch output at block 26,666,752, and the disposition of all 19 m181 unproven claims with fresh read-only chain proof, red-proof reruns and the 7 items marked as needing Chenzo |
| [docs/audit/m192-claims-for-chenzo-2026-12-19.md](audit/m192-claims-for-chenzo-2026-12-19.md) | Normative | The m192 one-line commands and exact output lines for the 3 claims left for Chenzo in m187 (M176-12, M177-13, M177-15), the replacement of gate:100 by keeper status for the signer check, and the $0.01 wstETH dust rule for the m177 weETH-only count with the two dust balances |
| [docs/audit/m195-deeper-pool-verify-2026-12-19.md](audit/m195-deeper-pool-verify-2026-12-19.md) | Normative | The m195 second-method check of the deeper-pool net doc at block 26,667,058: cloudflare-eth and Tenderly gateway reads, pool-state simulation and Quoter V1 instead of QuoterV2, match per pool and account with the gaps, the flag pool N/A with 0 weETH, and the owner setPathAllowed gas 47,090 still right |
| [docs/audit/m200-baseline-verify-2026-12-19.md](audit/m200-baseline-verify-2026-12-19.md) | Normative | The m200 second-method check of the profit baseline snapshot at block 26,667,356: cloudflare-eth and Tenderly gateway reads, pool-state simulation and Quoter V1 instead of QuoterV2, match for the four tied largest gaps $90,418.58 and the smallest gap $5,453.48 with the gaps, and the floor, prices, Vault capacity and allowlist inputs confirmed |
| [docs/audit/m205-keeper-alive-audit-2026-12-19.md](audit/m205-keeper-alive-audit-2026-12-19.md) | Normative | The m205 second-method audit of the m199 keeper:alive proof at commit eb2268d in a scratch copy: exact output and exit code for a live pid, a dead pid, a missing lock, a stale heartbeat, a corrupt heartbeat, an unreadable lock and an unreadable heartbeat; no heartbeat age or ALIVE claim when the source cannot be read, and every failed read exits 1 with a loud FAILED reason line |
| [docs/audit/m198-phone-finish-claims-2026-12-19.md](audit/m198-phone-finish-claims-2026-12-19.md) | Normative | The m198 audit of the phone-finish commits 0a2f9db, b6e8d99 and 8f34921, their reports and docs/STATUS.md: each claim with its file and line proof, 24 proven and 19 unproven claims, the exact READINESS: PASS 40/40 wording gap, the 28 status proof references resolving with two content citation gaps, and what proof would settle each unproven claim |
| [docs/profit/mainnet-gap-2026-12-19.md](profit/mainnet-gap-2026-12-19.md) | Normative | The mainnet liquidation gap at block 26,664,058 and the refresh at block 26,665,344: 95 tracked accounts, failing readiness rows, the gap to the first real send, the smallest safe next step and the top 10 hot accounts by net after gas and fees |
| [docs/profit/swap-fee-2026-12-19.md](profit/swap-fee-2026-12-19.md) | Normative | The round-trip swap fee and keeper net at block 26,665,624 (m173): venues and pools, method and values, per-account swap fee, network fee and net after the 5% bonus, 30 bps slippage and gas, and whether any account pays today |
| [docs/profit/weeth-005-pool-case-2026-12-19.md](profit/weeth-005-pool-case-2026-12-19.md) | Normative | The deeper weETH/WETH 0.05% pool case at block 26,665,951 (m177): the two nearest weETH accounts, both pools, extra net, the exact owner transaction, its gas cost and the payback in days |
| [docs/profit/weeth-pool-selector-2026-12-19.md](profit/weeth-pool-selector-2026-12-19.md) | Normative | The weETH/WETH 0.05% selector rule at block 26,666,174 (m180): net per weETH account through both pools, the plain condition for when the deeper pool may and must never be used, the red then green proof, and the m185 wiring behind the off-by-default WEETH_DEEPER_POOL flag |
| [docs/profit/nearest-accounts-net-2026-12-19.md](profit/nearest-accounts-net-2026-12-19.md) | Normative | Fresh net after all fees for the two nearest accounts at block 26,666,546 (m186): wstETH/WETH 0.01% pool, round-trip quote both providers, floor comparison, send-candidate status and remaining send blockers; one-way fee bps corrected by m191 to the full-precision round trip (nets $39,829.14 and $64,448.98) |
| [docs/profit/deeper-pool-flag-net-2026-12-19.md](profit/deeper-pool-flag-net-2026-12-19.md) | Normative | Full-send pricing for the two nearest accounts at block 26,667,058 (m193): allowlisted wstETH/WETH 0.01% net, weETH/WETH 0.05% flag pool not applicable (0 weETH), separate wstETH/WETH 0.05% pool net lower, owner transaction fields and gas, and why turning WEETH_DEEPER_POOL on changes net by $0.00 today |
| [docs/profit/baseline-snapshot-2026-12-19.md](profit/baseline-snapshot-2026-12-19.md) | Normative | Profit baseline snapshot at block 26,667,356 (m196): best measured net after all fees, floor gas plus $0.01, gap, health and debt for all 23 hot accounts; empty profit ledger before the first real send |
| [docs/profit/health-velocity-2026-12-19.md](profit/health-velocity-2026-12-19.md) | Normative | Health velocity of the 23 hot accounts at block 26,667,731 (m201): health now, change per hour over 6.013 hours and the 5.356 hour tracked watch window, linear ETA to 1.00 for the 5 falling accounts, and no ETA for the 18 not falling |
| [REFERENCE.md](REFERENCE.md) | Generated | The API reference: every function, constructor argument, event and error of `FlashLiquidator`, the live and superseded addresses, and the numbers that matter — written from `spec/keeper.spec.json` |
| [ERRORS.md](ERRORS.md) | Generated | Every revert reason, the condition that raises it, and the one action that resolves it |
| [docs/WEBHOOKS.md](WEBHOOKS.md) | Normative | The keeper webhook: the relay URL, the token name, the eleven events, the dedupe and flood limits, the one-line curl, and what is deployed |
| [docs/PRICE-HOOK.md](PRICE-HOOK.md) | Normative | The price hook: the optimal range condition, the alerts and 12 h repeat guard, the send-path guards, and the polling fallback |
| [NAMES.md](NAMES.md) | Generated | Every name the system uses, A–Z, with where it is defined and who reads it, plus the API call budget |
| [CHANGELOG.md](CHANGELOG.md) | Normative | Dated entries for the contract, the keeper and the docs, each naming its evidence, with the spec version and digest the gate enforces |
| [GETTING-STARTED.md](GETTING-STARTED.md) | Guide | Fresh clone to a dry run in ten minutes, and the first thing that will bite a new reader |
| [docs/STATUS.md](STATUS.md) | Generated | The one-page status for Chenzo: a Do this first section at the top with the one-line finish command on one line, what is ready now, what is blocked and who unblocks it, and a file:line proof with California read time for every claim; written by scripts/status.mjs and checked by npm run check:status |
| [START-HERE.md](START-HERE.md) | Normative | The one page for the phone: what the keeper does, the start line, every alert and its action, stop, liveness, and when to call |
| [REBUILD.md](REBUILD.md) | Normative | How to rebuild the whole system from nothing after a wipe, and the one file that must be saved |
| [READINESS.md](READINESS.md) | Normative | The destination, the definition of done, the tiered checklist and the open items |
| [ACTIVATION.md](ACTIVATION.md) | Normative | The 16-step ramp, the runner, the telemetry board, the guide and the failure playbooks |
| [STANDARDS.md](STANDARDS.md) | Normative | The external standards this tree was audited against, the verdict per requirement, the gaps and what closes each |
| [TIMELINE.md](TIMELINE.md) | Normative | The two clocks, the six ordering laws, the send-path budget and the playbook-to-step map |
| [TIMING.md](TIMING.md) | Normative | The measurement's three clocks, the timing/location parameters, and the audit that closed every timing defect |
| [SERVER.md](SERVER.md) | Normative | The read-only dashboard server: device-only tokens, private binds, systemd units and what it cannot do |
| [COMPETITION.md](COMPETITION.md) | Normative | What winning a contested liquidation costs, when to stop chasing, and what this system still cannot do |
| [docs/VOCABULARY.md](VOCABULARY.md) | Normative | The index of the words that carry money, state or evidence: one definition each, the words shared with Chronos, and the words it must not redefine |
| [GLOSSARY.md](GLOSSARY.md) | Normative | Terms used across the code and docs, so "health factor" means one thing |
| [AUDIT-2026-12-06.md](AUDIT-2026-12-06.md) | Normative | The first-party audit: every finding, its fix, the accepted risks, and the funding verdict |
| [AUDIT-CANONICAL-537f581.md](AUDIT-CANONICAL-537f581.md) | Normative | The attacker's audit of the contract that ships at 537f581: the eight questions answered, the findings, and what must change before real money |
| [PROFIT-OPTIONS.md](PROFIT-OPTIONS.md) | Normative | Three profit tracks measured on Base, ranked, with the recommendation |
| [PROFIT-AUDIT-REAL.md](PROFIT-AUDIT-REAL.md) | Normative | Every revenue claim re-derived from 30 days of liquidations, with measured costs and the verdict |
| [MAKE-A-TRADE.md](MAKE-A-TRADE.md) | Normative | The floor, the speed and the venue measured over 30 days, the winnable count per floor, and the one change ranked first |
| [LIQUIDATION-SCOUT.md](LIQUIDATION-SCOUT.md) | Generated | The read-only Aave V3 mainnet scout: the borrowers with debt and their health-factor bands at one block, the hosts and read time, and the positions nearest the line |
| [MAINNET-DEPLOY.md](MAINNET-DEPLOY.md) | Normative | The Ethereum mainnet deploy: the addresses and the read that identified each, the exact one-line command, the five guards, the measured gas, what the deploy leaves behind, and the rollback |
| [docs/ROLLBACK.md](ROLLBACK.md) | Normative | Every deploy path in the repo with one exact rollback command: the CI and local contract deploy, the phone finish and install scripts, the systemd units, the database migration and mirror sync, and the Supabase sync |
| [MAINNET-GO-NO-GO.md](MAINNET-GO-NO-GO.md) | Normative | The readiness verdict for 10 December 2026: measured costs, opportunities, the break-even win rate and the free tiers |
| [docs/COMPETITION-MAINNET.md](COMPETITION-MAINNET.md) | Generated | The mainnet bar: who takes a position that crosses 1.00 and how many blocks they had, with every address shortened and every transaction hash in full |
| [EDGE-MEASUREMENT.md](EDGE-MEASUREMENT.md) | Normative | The reconciled three-day measurement: the tip shelf at 15 gwei, the latency-versus-gas split, cascade timing, and the log-completeness caveat that bounds it |
| [MONEY-HANDLING-STANDARD.md](MONEY-HANDLING-STANDARD.md) | Normative | The money-handling standard, clause by clause: double entry, intent before send, reconciliation, retention, authorisation and incidents |
| [LIQUIDATION.md](LIQUIDATION.md) | Normative | One row per flash-lender and swap requirement: the vendor document and its link, the requirement, the code anchor, the named test, and every open item with its safe behaviour |
| [flash-lender-conformance.md](flash-lender-conformance.md) | Normative | Every flash-lender rule the contract touches, the doc URL, the verdict, the line, and the test that proves it |
| [CONFORMANCE.md](CONFORMANCE.md) | Normative | The 10 Dec 2026 conformance audit: every claim the code no longer met, the file and line, the fix, and the test that pins it |
| [policy.json](../policy.json) | Normative data | The exact limits enforced at runtime; its digest is printed by every gate |

## Runtime records (not documentation)

| Path | What it is | Retention |
| --- | --- | --- |
| `logs/audit.jsonl` | Hash-chained decision and outcome trail | Keep; verify with `npm run audit:verify` |
| `logs/audit.jsonl.legacy-*` | Pre-chain logs sealed by digest | Keep byte-for-byte; never edit |
| `state/policy-state.json` | Daily budget, breaker and cooldown state | Needed across restarts |
| `state/ledger.jsonl` | Append-only double-entry books over the keeper's own funds | Keep; five years, shipped off the host. Verify with `npm run ledger:verify`, compare with the chain using `npm run reconcile` |
| `state/attempts.jsonl` | One line per real or dry-run send attempt, including every dry-run attempt: route, size, block, quote time and its California time, amounts, fees, L1 fee, net after L1, id, outcome, and the record time in UTC and California local time; a FAILED attempt carries its audit cause and change | Keep; every failed attempt is reviewed for a code or policy change |
| `state/watch-check.json` | The newest watch check: block, prices, gas, health, debt, net and readiness, each with its UTC read time | Rewritten whole on every keeper cycle (sweep, hot pass, push-served, empty hot list, all reads failed); a stale read is refused |
| `STOP` (file) | Kill switch checked by the keeper | Delete only after the incident is understood |

Ship copies of `logs/` off the host. The chain proves tampering inside a file; it
cannot prove the file still exists.
