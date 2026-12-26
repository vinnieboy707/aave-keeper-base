# Operations Reporting and Scheduling Research Record

<style>
@media print { @page { margin: 28mm 24mm 28mm 24mm; } }
article, main { max-width: 72rem; margin-left: auto; margin-right: auto; padding: 3rem 4rem; background: white; }
</style>

[← Documentation map](../INDEX.md) · [← Schedule guide](../ops-schedule.md)

Research date: 2026-12-26, America/Los_Angeles. This record answers Chenzo's instruction to study the whole reporting, audit and scan system from a distance and up close before building anything. It covers what the repository already has, what other DeFi operations and standards publish, the section list every report must hold, the proper build order and the gap map. No money moved, no contract changed and no key was read or printed.

Page style rule applied to this document: wide white margins on all four sides, at least 24 mm in print and 3 rem on screen, with a centred content column. Every heading, table column title and section name is a full phrase of at least five words. No charts are used here; tables carry every comparison and every column title is a full phrase.

## Research Scope, Method and Reading Limits

The repository was read on 2026-12-26 by listing every npm script whose name starts with audit, check, verify, report, reconcile, ledger, records, db, telemetry, integrity, criticality, controls, caps, loops, matrix, stats, complete, profit-track, known-errors, site or docs. That gave 74 npm scripts. Each one was mapped to its source file under `scripts/`, and each file was read for its inputs, its writes, its exit behavior and whether it leaves a durable dated report. The schedule files under `deploy/systemd/`, the three GitHub workflows under `.github/workflows/`, the seven m363 operations commands and reports, the existing generated reports under `reports/`, `logs/`, `state/`, `jobs/` and `data/`, and the relevant docs under `docs/` were also read.

Two limits apply. First, this was a static code and file read plus a read of reports already generated on 2026-12-26 by m363; no new live chain call was made for this research. Second, the cloud wake settings that send the scheduled commands to this chat are outside the repository. Their existence is known from Chenzo's message, but their stored configuration cannot be read here and is marked as a live fact outside reach.

## External Reporting Practices from DeFi Operations

The external sources below were selected because they show how live DeFi operations and infrastructure operators structure periodic reports, audit trails, incident reviews, profit and loss, reconciliation, backups, key and access review and change logs. All URLs were checked on 2026-12-26. Where a page has no single publication date, the read date is stated and the edition or report period is named.

| Source Name and Publishing Organization | Source URL and Publication Date | What This Source Contributes to Our Reporting Design | What Fits a One-Person Operation and What We Leave Out |
| --- | --- | --- | --- |
| DeFi Collective Reporting Policy v1.3 | <https://deficollective.org/reporting-policy> published 2024-12-12, read 2026-12-26 | Seven written reporting policies; monthly and quarterly treasury reports; a stated two-week reporting delta; accounting logic published beside the numbers. | Keep a written policy, fixed cadence, stated report deadline and published accounting rules. Leave out a separate grants committee and multi-wallet treasury narrative. |
| DeFi Collective Turtle Mode announcement and H1 2026 report | <https://deficollective.org/blog/turtle-mode-announcement> and <https://deficollective.org/blog/biannual-financial-report-h1-2026> both published 2026-07-23, read 2026-12-26 | Shows that cadence may change with operating activity; the report states revenue, expenses, earnings and period covered. | Keep the explicit cadence rule and period boundary. Leave out a biannual cadence because a keeper needs daily and weekly control. |
| Lido DAO Q1 2026 Financial Report | <https://lido.fi/ldo-hub/reports/q1-2026> published 2026-03-31, read 2026-12-26 | Quarterly profit and loss with monthly columns, revenue deductions, operating expenses, treasury balance, projected costs and subsequent events. | Keep quarterly profit and loss, ledger tie-out and subsequent-event notes. Leave out token-holder reward accounting and treasury projections. |
| Lido DAO Interim Financial Report January to October 2026 | <https://lido.fi/ldo-hub/reports/jan-oct-2026> published 2026-10-31, read 2026-12-26 | Shows quarterly columns, restated prior-period note and explicit unaudited status. | Keep prior-period restatement and honest unaudited status. Leave out large-entity statements and GAAP note sets. |
| Aave Treasury Reports and Financial Metrics thread | <https://governance.aave.com/t/aave-dao-financial-reports-financial-metrics/5575> read 2026-12-26; thread opened 2021 | Monthly treasury reports with financial statements per reserve, expenses and a linked live dashboard. | Keep per-asset income and expense rows and a link to source data. Leave out token governance proposals and DAO-wide budget commentary. |
| Aave Insights quarterly dashboard | <https://insights.aave.com/dashboard> read 2026-12-26 | Quarterly revenue, expenses and net income table with quarter-to-date marker and prior-quarter columns. | Keep quarter-to-date versus closed-quarter labels and compact profit and loss columns. Leave out protocol-wide market statistics. |
| Valigator Open Transparency Reports | <https://www.valigator.tech/transparency-reports> read 2026-12-26; 2026 monthly reports linked | Monthly fixed template with scope, validator status, commission policy, operational changes and incidents or postmortems. | Keep fixed monthly template and an explicit incident section. Validator uptime and commission policy do not apply to a liquidation keeper. |
| KPK Monthly Treasury Report June 2026 | <https://kpk.io/blog/monthly-treasury-report-june-2026> published 2026-07-27, read 2026-12-26 | Monthly performance, allocation, notable activity and results by managed mandate. | Keep period summary and notable activity. Leave out multi-client mandate comparisons because this keeper has one operator. |
| Filecoin Solstice Quarterly Review and Runbook | <https://github.com/filecoin-project/Solstice-Governance/blob/main/docs/04-quarterly-review-and-runbook.md> read 2026-12-26 | Fixed quarterly report template and an explicit rule that failure to file is a removal trigger. | Keep a fixed template and a missed-report failure rule. Leave out multi-orchestrator admission and removal governance. |
| 3F Audits and Operational Security page | <https://docs.3f.xyz/protocol/audits> read 2026-12-26; latest listed review 2026-11-19 | Separates contract audits from an independent operational security audit. | Keep annual or quarterly operational security review of keys, access and backups. Leave out public audit procurement details. |
| ether.fi Audits registry | <https://etherfi.gitbook.io/etherfi/security/security-and-risks/audits> read 2026-12-26; latest major review 2026-07 | Continuous review history: every report is public, dated and tied to a release. | Keep the change-to-review link and dated registry. Leave out large multi-auditor program management. |
| Google SRE Book chapter Postmortem Culture: Learning from Failure | <https://sre.google/sre-book/postmortem-culture/> book chapter read 2026-12-26 | A postmortem records incident, impact, mitigation, root cause and follow-up actions; triggers include data loss and manual intervention. | Keep blameless factual review and follow-up actions. Leave out large-team meeting and review bureaucracy. |
| Google SRE Incident Management Guide | <https://sre.google/resources/practices-and-processes/incident-management-guide> read 2026-12-26 | Incident write-up begins after resolution and records impact, response, what went well and what to improve. | Keep one incident record and follow-up owner. Leave out multi-role incident command roles that one operator cannot staff. |
| NIST SP 800-61 Revision 3 Incident Response Recommendations | <https://csrc.nist.gov/pubs/sp/800/61/r3/final> published 2025-04-03, read 2026-12-26 | Aligns incident response with CSF 2.0 Govern, Identify, Protect, Detect, Respond and Recover; includes lessons learned and reporting. | Keep preparation, detection, response, recovery and post-incident activity. Leave out formal external notification timelines that do not apply to self-custodied funds. |
| AICPA 2017 Trust Services Criteria with Revised Points of Focus 2022 | <https://aicpa-cima.com/resources/download/2017-trust-services-criteria-with-revised-points-of-focus-2022> listing dated 2023-09-30, criteria revised 2022, read 2026-12-26 | SOC 2 control families: Security common criteria CC1 to CC9, Availability A1, Processing Integrity PI1, Confidentiality C1 and Privacy P1 to P8. | Use it as a control checklist, not a claim of certification. Leave out independent examination and privacy notices where no client data exists. |
| ISO/IEC 27001:2022 Annex A control themes | <https://www.iso.org/standard/27001> and preview <https://preview.sist.si/sist-preview/82875/726bcf58250e43d9a666b4d929c8fbdb/ISO-IEC-27001-2022.pdf> edition 2022-10, read 2026-12-26 | Annex A has 93 controls in four themes: 37 organizational, 8 people, 14 physical and 34 technological. | Keep policies, access, incident, backup, logging, change, supplier and device controls that fit one operator. Leave out screening, disciplinary process and large-site physical controls. |
| NIST Cybersecurity Framework 2.0 CSWP 29 | <https://www.nist.gov/publications/nist-cybersecurity-framework-csf-20> published 2024-02-26, read 2026-12-26 | Six functions: Govern, Identify, Protect, Detect, Respond and Recover; core table dated 2024-03-22 lists categories and subcategories. | Keep all six functions at one-person scale; they map directly to report types and self-healing. Leave out formal tier and profile workshops. |

## Standards Mapping for a One-Person Operation

The table below takes only the control families that fit a one-person liquidation keeper that holds its own gas money, receives profit to an owner wallet and has no client funds. It does not claim certification or legal compliance. The report types in the last column are the ones this repository will keep.

| Standard or Framework Family Name | Source URL and Publication Date | Control Families Worth Keeping and Why Needed | Control Families Trimmed and Reason Left Out |
| --- | --- | --- | --- |
| SOC 2 Trust Services Criteria common criteria | <https://aicpa-cima.com/resources/download/2017-trust-services-criteria-with-revised-points-of-focus-2022> revised 2022, listing 2023-09-30, read 2026-12-26 | CC7 system operations for monitoring, incident triage, response and recovery; CC8 change management for tested commits, gates and deploy records; CC2 communication for one clear report path. | CC1 control environment and CC4 monitoring sign-off become a short written owner decision, not a board committee. CC9 vendor risk stays a short source register. |
| SOC 2 Availability and Processing Integrity criteria | <https://aicpa-cima.com/resources/download/2017-trust-services-criteria-with-revised-points-of-focus-2022> revised 2022, read 2026-12-26 | A1 availability requires backup, recovery and incident recovery evidence; PI1 processing integrity requires complete, valid and timely processing evidence. These fit daily reconciliation, weekly ZIP and restore drill. | Confidentiality and Privacy families are trimmed because the keeper stores no client personal data and takes no deposits. Formal uptime service levels are replaced by active-listening heartbeats. |
| ISO/IEC 27001:2022 Organizational Annex A controls | <https://www.iso.org/standard/27001> edition 2022-10, read 2026-12-26; Annex A counts from <https://www.iso.org/standard/27001> and <https://iso27001partners.co.uk/iso-27001-annex-a-controls> published 2026-09-20 | A.5 policies, roles, segregation of owner and operator, asset inventory, access control and access review, supplier and cloud services, incident management, continuity and legal record retention. | A.5 supplier contract negotiation and large organizational communication are trimmed to a named provider list and a source date. |
| ISO/IEC 27001:2022 People and Physical Annex A controls | <https://www.iso.org/standard/27001> edition 2022-10, read 2026-12-26; themes from <https://committee.iso.org/files/live/sites/jtc1sc27/files/resources/ISO-IECJTC1-SC27_N22394_SC%2027%20Journal%20Volume%202%2C%20Issue%202%20-%20Special%20issue%20on%20ISO-IEC%2027002.pdf> read 2026-12-26 | A.6 awareness, reporting and remote working; A.7 device protection and secure disposal of the phone or laptop that holds keys or state. | Screening, employment terms, disciplinary process, office entry and data-centre physical controls are trimmed because there is one operator and no staff or office. |
| ISO/IEC 27001:2022 Technological Annex A controls | <https://www.iso.org/standard/27001> edition 2022-10, read 2026-12-26; theme list at <https://controlstack.au/controls/iso27001-annex-a-8-13-information-backup> read 2026-12-26 | A.8.13 information backup and restore test; A.8.15 logging; A.8.16 monitoring; A.8.17 clock sync with UTC and Pacific times; A.8.24 key use and separation; A.8.32 change management; A.8.8 vulnerability patching. | A.8.7 malware tooling and A.8.21 network security are trimmed to host patching, no secret exposure and existing HTTPS-only endpoints. |
| NIST CSF 2.0 Govern and Identify functions | <https://www.nist.gov/publications/nist-cybersecurity-framework-csf-20> published 2024-02-26, read 2026-12-26 | Govern maps to policy, schedule, roles and sign-off; Identify maps to asset, chain, contract, wallet and key inventory. | Formal risk appetite statements and tier workshops are trimmed to the policy file and the open-items table. |
| NIST CSF 2.0 Protect and Detect functions | <https://www.nist.gov/publications/nist-cybersecurity-framework-csf-20> published 2024-02-26, read 2026-12-26 | Protect maps to owner and operator separation, access and key hygiene, change gates and backups; Detect maps to chain reads, audit log checks, reconciliation and weekly scan. | Enterprise identity providers and SOC tooling are trimmed; local host permissions and recorded checks fit this operation. |
| NIST CSF 2.0 Respond and Recover functions | <https://www.nist.gov/publications/nist-cybersecurity-framework-csf-20> published 2024-02-26 and <https://csrc.nist.gov/pubs/sp/800/61/r3/final> published 2025-04-03, read 2026-12-26 | Respond maps to incident record, alert, repair action and escalation; Recover maps to restore drill, books reopening and yearly close. | Formal crisis communications and external regulator filing are trimmed to Chenzo-facing loud reports and the incident log. |

## Repository Inventory of Reporting Audit Scripts

This inventory covers all 74 npm scripts selected by the name filter. Each row states what the script reads, what it writes, what it exits on and whether it leaves a durable dated report. Check gates normally write nothing and exit 1 on a mismatch; the exceptions and write modes are named. No secret values are included.

### Whole-Suite Verification and Main Gate Commands

| Npm Script Name and Command Family | Files and Sources That the Command Reads | Files and Records That the Command Writes | Exit Codes and Failure Behavior Observed | Durable Dated Report Created by the Command |
| --- | --- | --- | --- | --- |
| `verify` | Whole repository: lint rules, TypeScript sources, contract sources and artifacts, tests, configs, policies, ledger, audit log, docs, stats, criticality and derived docs. | Build and test artifacts such as `contracts/build/`; no single report file. | Stops at the first failing chained command and exits 1; exits 0 only when every gate passes. | No durable dated report. |
| `verify:strict` | Same full gate plus lint, typecheck, strict standard, env canon, known errors, complete check, profit track, tests, stats and docs. | Same build and test artifacts as `verify`; no report file. | Stops at the first failing command and exits non-zero; exits 0 only when all pass. | No durable dated report. |
| `verify:universal` | UniversalExecutor contract artifact and chain or explorer verification inputs. | No local report file; sends verification request only when commanded by its own flow. | Exits 1 on missing input or failed verification. | No durable dated report. |
| `verify:chains` | Chain config and chain RPC or explorer reads. | No local report file. | Exits 1 on failed chain read or mismatch. | No durable dated report. |
| `verify:contract` | Contract source, build artifact and explorer or RPC inputs. | No local report file; verification action only. | Exits 1 on missing source, missing artifact or failed verification. | No durable dated report. |

### Report Export Ledger and Reconciliation Commands

| Npm Script Name and Command Family | Files and Sources That the Command Reads | Files and Records That the Command Writes | Exit Codes and Failure Behavior Observed | Durable Dated Report Created by the Command |
| --- | --- | --- | --- | --- |
| `records:export` | `logs/audit.jsonl`, Base config and RPC, `LiquidationCall` logs and Aave oracle price at each execution block. | `logs/records-<UTC-stamp>.csv` by default, or a chosen `--out` path; `--json` prints only. | Exits 1 on missing audit log or failed export; a failed row read is written as a row with a note, not dropped. | Yes: timestamped CSV in `logs/`. |
| `report` | `logs/audit.jsonl`, Base config and RPC, policy and roll state. | Writes no file; prints the current roll, lifetime summary and last 100-transaction window. | Exits non-zero on thrown read or argument error; a missing field prints `not recorded`. | No durable dated report. |
| `profit:report` | `state/profit-track.jsonl`, else `state/attempts.jsonl`; optional `--ledger` path. | Writes no file; prints attempts, wins, losses, net USD and break-even. | Exits 1 on malformed JSON line; can print zero attempts when no ledger exists. | No durable dated report; `daily:profit-scan` is the dated version. |
| `ledger:verify` | `state/ledger.jsonl` hash chain and postings. | Writes no file; prints integrity and posted balances. | Exits 1 when the ledger is broken; exits 0 with a named absence message when no ledger exists yet. | No durable dated report. |
| `ledger:open` | Base RPC, contract owner, signer address, wallet ETH and Aave reserve holdings, existing ledger. | Appends one balanced opening entry to `state/ledger.jsonl`. | Exits 1 when no signer, nothing to open or a read fails. | No dated filename; writes the durable ledger. |
| `reconcile` | `state/ledger.jsonl`, Base RPC, owner, signer, ETH and reserve holdings at one block. | Writes no file; prints per-currency chain and book amounts and tolerance result. | Exits 1 on broken ledger, discrepancy, missing signer or failed read. | No durable dated report; `daily:reconcile` is the dated read-only version. |
| `audit:verify` | `logs/audit.jsonl` hash chain. | Writes no file. | Exit 2 on unknown argument; exit 1 on broken chain, missing log with `--require`, or empty log with `--require`. | No durable dated report. |
| `audit:seal` | `logs/audit.jsonl` legacy lines. | Renames old file to a timestamped sibling and starts new hash chain anchored to its digest. | Exits 0 when nothing to seal; throws and exits 1 on seal error. | Durable timestamped sealed audit file, not a periodic report. |

### Database Telemetry and Integrity Commands

| Npm Script Name and Command Family | Files and Sources That the Command Reads | Files and Records That the Command Writes | Exit Codes and Failure Behavior Observed | Durable Dated Report Created by the Command |
| --- | --- | --- | --- | --- |
| `db:migrate` | `db/schema.sql` and database URL and key from secret store. | Applies keeper schema to Supabase only with `--confirm`; dry run writes nothing. | Exits 1 on missing URL or key or failed statement; refuses without confirmation. | No local dated report; schema change is durable in Supabase. |
| `db:sync` | `logs/audit.jsonl`, Supabase mirror tables and cursor; optional `--archive`. | Mirrors audit and execution rows to Supabase and stores archive copy when `--archive` is set. | Exits 1 on missing schema, missing URL or failed write. | No local dated report; optional database archive row is durable. |
| `db:check` | Same as `db:sync` with `--dry-run`. | Writes nothing; prints planned rows and archive digest. | Exits 1 on missing schema, URL or read failure. | No durable dated report. |
| `telemetry` | `logs/audit.jsonl`, `logs/telemetry.jsonl` and `logs/activation.json`. | Writes no file; prints board, follows every two seconds with `--follow` or prints JSON with `--json`. | Exits 0 normally; exits non-zero on unhandled read failure. | No durable dated report. |
| `integrity` | Module map, `data/integrity-ledger.json`, source exports and test calls, catalog leg. | Writes nothing by default; `--write` regenerates `data/api-map.json` and `docs/MAP.md`; `--write-ledger` records debt. | Exit 1 on contradiction, drift, new dead export, untested function or live catalog failure; exit 0 otherwise. | No durable dated report; map and ledger are durable non-dated files. |
| `integrity:sync` | Same as `integrity` with `--write`. | Regenerates `data/api-map.json` and `docs/MAP.md`. | Exit 1 on failures after writing the map. | No durable dated report. |

### Configuration Contract and Security Gate Commands

| Npm Script Name and Command Family | Files and Sources That the Command Reads | Files and Records That the Command Writes | Exit Codes and Failure Behavior Observed | Durable Dated Report Created by the Command |
| --- | --- | --- | --- | --- |
| `check:config` | `src/config.ts`, config files and env names. | Writes nothing. | Exits 1 on missing config field or mismatch. | No durable dated report. |
| `check:contracts` | Contract sources, build output and expected contract list. | Writes nothing. | Exits 1 on missing or stale contract artifact. | No durable dated report. |
| `check:contract-address` | `data/mainnet-deployment.json`, `data/executor-deployment.json`, `src/config.ts` and chain address pins. | Writes nothing. | Exits 1 on address or chain-read mismatch. | No durable dated report. |
| `check:criticality` | `criticality.json`, source tree, tests and `docs/CRITICALITY.md`. | Writes nothing; sibling `criticality:sync` writes `docs/CRITICALITY.md`. | Exits 1 on untiered file, missing evidence or stale doc. | No durable dated report. |
| `criticality:sync` | Same as `check:criticality` with `--write`. | Regenerates `docs/CRITICALITY.md`. | Exits 1 on any remaining criticality violation. | No durable dated report. |
| `check:security` | `package.json`, `package-lock.json`, dependencies and advisory state. | Writes nothing. | Exits 1 on hard failure; advisory WARN is printed. | No durable dated report. |
| `check:secrets` | `.gitignore`, tracked files and local secret-store names. | Writes nothing. | Exits 1 on a likely secret in tracked content or wrong ignore rule. | No durable dated report. |
| `check:controls` | `controls.json`, `policy.json`, source anchors, tests and `docs/CONTROLS.md`. | Writes nothing; sibling `controls:sync` writes `docs/CONTROLS.md`. | Exits 1 on unanchored control, missing test or stale doc. | No durable dated report. |
| `controls:sync` | Same as `check:controls` with `--write`. | Regenerates the control table in `docs/CONTROLS.md`. | Exits 1 on remaining control violation. | No durable dated report. |
| `check:caps` | `policy.json` and cap fields in source. | Writes nothing. | Exits 1 on cap mismatch or missing cap. | No durable dated report. |
| `check:chains` | `config/chains/*.json`, `src/chains.ts` and scout target registry. | Writes nothing. | Exits 1 on chain config mismatch. | No durable dated report. |
| `check:api-routes` | `data/api-map.json`, source route table and env canon. | Writes nothing; offline. | Exits 1 on dead API marked ready, key leak or route drift. | No durable dated report. |
| `check:model-fallback` | Model fallback source, provider registry and test scenarios. | Writes nothing; offline. | Exits 1 on silent provider error, missing reason or wrong key state. | No durable dated report. |
| `check:posture` | `state/posture.json`, gate results and current checks. | Writes updated peak score to `state/posture.json`; `--stdout` prints only. | Exit 1 on any drop below peak or failing gate; exit 0 on pass. | Durable state file, not a dated report. |

### Documentation Site and Specification Gate Commands

| Npm Script Name and Command Family | Files and Sources That the Command Reads | Files and Records That the Command Writes | Exit Codes and Failure Behavior Observed | Durable Dated Report Created by the Command |
| --- | --- | --- | --- | --- |
| `check:docs` | `README.md`, `AGENTS.md`, all `docs/*.md`, package scripts and machine tags. | Writes nothing. | Exits 1 on heading, link, fence, npm-script, phone-command or machine-tag failure. | No durable dated report. |
| `check:site` | Docs site source, search index and built `docs-site/dist`. | Writes nothing. | Exits 1 on missing or stale built page. | No durable dated report. |
| `check:runbook-sources` | `docs/runbook/phone-lines-2026-12-21.md`. | Writes nothing. | Exits 1 when a row lacks source or Pacific read time. | No durable dated report. |
| `check:doc-scripts` | `README.md`, `AGENTS.md`, all `docs/**/*.md` and `package.json`. | Writes nothing. | Exits 1 when a doc names an npm script absent from `package.json`. | No durable dated report. |
| `check:layout` | `README.md`, `docs/INDEX.md`, `docs/NAMES.md`, source tree and package. | Writes nothing; sibling `layout:sync` writes README map and NAMES. | Exits 1 on stale map, unreachable doc or unallowlisted root file. | No durable dated report. |
| `docs:gen` | `spec/keeper.spec.json`, contract artifact and generated doc templates. | Regenerates spec and `docs/REFERENCE.md` and `docs/ERRORS.md` unless `--check`; `--check` writes nothing. | Exits 1 on stale generated output or missing spec. | Generated docs are durable but not dated. |
| `docs:site` | `docs/`, `docs-site/` templates and assets. | Builds `docs-site/dist` HTML, search index and assets. | Exits 0 on success; throws and exits non-zero on build failure. | Built site is durable but not dated. |
| `docs:site` alias note | No alias exists; the single command is `docs:site` and its gate is `check:site`. | No additional writes. | No additional exit path. | No additional durable dated report. |
| `check:index` | `docs/INDEX.md` and linked docs. | Writes nothing. | Exits 1 on missing or broken index link. | No durable dated report. |
| `check:constants` | Doc constants register, `policy.json` and source constants. | Writes nothing. | Exit 2 on usage error; exit 1 on constant mismatch. | No durable dated report. |
| `check:spec` | `spec/keeper.spec.json`, generated docs, `docs/CHANGELOG.md` and address references. | Writes nothing. | Exits 1 on spec drift, generated-doc drift or changelog mismatch. | No durable dated report. |
| `check:vocabulary` | Vocabulary canon file and all tracked text files. | Writes nothing; `--write` mode exists in the script source for canon updates. | Exits 1 on a used term without definition or stale occurrence line. | No durable dated report. |
| `check:cited` | `docs/CITED.md` and `docs/audit/m326-findings.md`. | Writes nothing. | Exits 1 on uncited claim or unknown citation id. | No durable dated report. |
| `check:canon` | `docs/canon/policies.md`, `docs/canon/claims.md` and `policy.json`. | Writes nothing. | Exits 1 on policy key or claim gap. | No durable dated report. |
| `check:runbook-lock` | `docs/runbook/lock.json`, runbook sections, inventory and policy. | Writes nothing. | Exits 1 on changed section, count, token, table or passed gate. | No durable dated report. |

### Scheduling Proof Status and Support Gate Commands

| Npm Script Name and Command Family | Files and Sources That the Command Reads | Files and Records That the Command Writes | Exit Codes and Failure Behavior Observed | Durable Dated Report Created by the Command |
| --- | --- | --- | --- | --- |
| `check:agent-rules` | `AGENTS.md`, `docs/skills/`, `scripts/AGENTS.md`, `src/AGENTS.md` and rule mapping. | Writes nothing. | Exits 1 when a rule or local rule file disagrees with the tree. | No durable dated report. |
| `check:commands` | All docs with fenced shell blocks. | Writes nothing. | Exits 1 on multi-line phone command, trailing continuation, heredoc, history-expansion `!` or wrong machine tag. | No durable dated report. |
| `check:rule-tests` | Skills rules, `AGENTS.md`, `docs/skills/rule-tests.json` and tests. | Writes nothing. | Exits 1 when a rule has no test that can fail. | No durable dated report. |
| `check:agent-boards` | Agent board store, `data/agent-boards.json` and root `AGENTS.md`. | Writes nothing. | Exits 1 on missing board, missing overseer, broken tier link or approval skip. | No durable dated report. |
| `check:error-ladders` | `docs/skills/retry-ladder.json`, error records and source. | Writes nothing. | Exits 1 on dropped error, closed error without lesson or skipped ladder rung. | No durable dated report. |
| `check:swallowed-errors` | Source and script files. | Writes nothing. | Exits 1 on empty catch, silent fallback or unrecorded error. | No durable dated report. |
| `check:proof-register` | `docs/PROOF-REGISTER.json`, source and tests. | Writes nothing. | Exits 1 on missing quote, source line or test proof. | No durable dated report. |
| `check:fleet` | Fleet state file, default `state/fleet-state.json`, agent limits and package wiring. | Writes nothing; read-only. | Exits 1 on limit breach, missing state or invalid config. | No durable dated report. |
| `check:queue-floor` | Supabase `public.queue_rows` via GET, code floor from `src/finish-plan.mjs` and local env names. | Writes nothing; network read only. | Exits 1 on mismatched floor, missing key or failed read; absent key is named. | No durable dated report. |
| `check:status` | `scripts/status.mjs` generated page and `docs/STATUS.md`. | Writes nothing with `--check`. | Exits 1 when status page differs or required status input is missing. | `status:page` writes `docs/STATUS.md`, durable but not dated. |
| `check:stats` | `data/stats.json`, source files and pointers, test files, criticality declarations and address provenance. | Writes nothing. | Exits 1 on figure drift, test count mismatch, missing address chain read or criticality disagreement. | No durable dated report. |
| `check:liquidation` | `docs/LIQUIDATION.md`, contract source, configs and tests. | Writes nothing. | Exits 1 on broken link, missing code anchor, test proof or open item rule. | No durable dated report. |
| `check:matrix` | `data/lender-chain-matrix.json`, `docs/research/lender-chain-coverage-matrix-2026-12-25.md`, `docs/LIQUIDATION.md` and configs. | Writes nothing; script `--write` regenerates matrix doc block. | Exits 1 on matrix drift or missing provider row. | No durable dated report. |
| `check:active-listening` | Listener source, `docs/ACTIVE-LISTENING.md` and heartbeat requirements. | Writes nothing. | Exits 1 when a listener part lacks heartbeat, retry or auto-restart guard. | No durable dated report. |
| `check:webhook-routing` | `data/webhook-routing.json` and `src/webhook.ts`. | Writes nothing. | Exits 1 on unrouted event, wrong sender or wrong receiver file. | No durable dated report. |
| `check:process-order` | `package.json`, deploy workflow, deploy script, readiness rows, keeper, SQL order and chain configs. | Writes nothing. | Exits 1 when a step is scheduled before its dependency. | No durable dated report. |
| `check:money-plan` | `docs/plan/money-plan-2026-12-23.md`. | Writes nothing. | Exits 1 on blocker without resolving source, Pacific read time or owner. | No durable dated report. |
| `check:workflows` | `.github/workflows/*.yml`, package scripts, runner vars and optional actionlint. | Writes nothing. | Exits 1 on workflow rule, unknown npm script or actionlint error. | No durable dated report. |
| `check:dive` | Dive board fixtures, scripts, `package.json`, docs and watch data. | Writes nothing; offline gate. | Exits 1 on trigger math, price, failed-read or watcher coverage error. | No durable dated report. |
| `check:strict` | `strictness.json`, source, scripts and tests. | Writes nothing. | Exits 1 on silent catch, fallback, un-awaited promise, suppression, marker or count mismatch. | No durable dated report. |
| `check:loops` | Source imports, script list, tests, docs reachability, activation steps and playbooks. | Writes nothing. | Exits 1 on an open loop, unreachable doc or untested wiring. | No durable dated report. |
| `check:env-canon` | `.env.example`, `data/env-canon.json`, config and env names. | Writes nothing. | Exits 1 on missing, extra or undocumented env name. | No durable dated report. |
| `check:known-errors` | `docs/KNOWN-ERRORS.md`, `docs/TEST-RED-PROOFS.md` and named tests. | Writes nothing. | Exits 1 on orphan row, missing fault row or missing test title. | No durable dated report. |
| `check:complete` | `OPEN-WORK.json`, handoff logs from 2026-12-25T13:00Z, changelog and completion reports. | Writes nothing. | Exits 1 when a done claim hides a doable item or lacks Chenzo-only reason. | No durable dated report. |
| `check:profit-track` | `logs/audit.jsonl`, `state/profit-track.jsonl`, `state/attempts.jsonl` and optional paths. | Writes nothing. | Exits 1 on incomplete profit row or a loss with no matching audit line. | No durable dated report. |
| `check:strict-standard` | `AGENTS.md`, strict-standard docs, env canon, known errors, profit track, `verify:strict` and tests. | Writes nothing. | Exits 1 when the strict standard or its gate chain is incomplete. | No durable dated report. |
| `audit:connections` | Live Ethereum reads of contract connections and ABIs, script source. | Writes `data/contract-connections-2026-12-23.json` or the path argument. | Exits 1 on failed RPC read or missing input; all reads record host, block and Pacific time. | Yes: dated data file with fixed date name, not a daily report. |

## Existing Reports Schedules Workflows and Tests Gap Map

### Existing Durable Reports and Runtime Data Files

| Existing Component and Exact Location | What It Does Today | Gap Status: Works, Stub or Missing | Gap and Next Build Need |
| --- | --- | --- | --- |
| `reports/audit-2026-12-26.md` and `daily:audit` | Writes run date, generated UTC and Pacific time, PASS or FAIL result, check table and details. | Works | Live run passed on 2026-12-26; no code change needed. |
| `reports/profit-scan-2026-12-26.md` and `daily:profit-scan` | Summarises profit ledger or attempts, audit lines, contract state and wallet balances; writes PASS or FAIL. | Works with empty ledger named | No profit rows yet; report states zero attempts and names the absent ledger. |
| `reports/daily-ops-2026-12-26.md` and `daily:ops` | Reads three chains, mainnet contract, audit log, ledger and local folders. | Works | No active keeper process check and no alert channel check; add in next brief if needed. |
| `reports/reconcile-2026-12-26.md` and `daily:reconcile` | Compares opened ledger to Ethereum and Base holdings within tolerance; names missing books. | Works but currently FAIL | `state/ledger.jsonl` is absent, so ETH missing-from-books is reported and exit is 1. |
| `reports/weekly/<year>-week-<NN>.zip` and `.md` with `weekly:zip` | Builds 21-report archive plus records CSV and summary; missing dates fail loudly. | Works for complete weeks; currently incomplete | Current week archive has no ZIP because daily reports started 2026-12-26. |
| `reports/weekly-scan-2026-12-26.md` and `weekly:scan` | Checks 21 daily reports, profit summary and live pool, oracle, gas and flash-fee reads for three chains. | Stub for deep weekly review | Missing weekly profit and loss, self-heal summary, incident review and backup check; currently fails on missing daily reports. |
| `reports/monthly-audit-2026-11.md` and `monthly:audit` | Checks every daily report, each week ending in month, weekly archives and live audit checks. | Works but currently FAIL | November reports are absent, so it names every date and exits 1. |
| `reports/lenders/*.md` | Drafts written by past-auto-heal escalation for lender, venue or chain faults; marked DRAFT and not sent. | Works as escalation drafts | No regular report section links these drafts; quarterly audit should list them. |
| `reports/quarterly/` and `reports/yearly/` | No files, no command, no folder writer exist. | Missing | Build `quarterly:audit` and `yearly:close` in next brief; paths are named in `config/ops-schedule.json`. |
| `logs/audit.jsonl` | Hash-chained event log currently with 10 refusal lines from 2026-12-26. | Works | No trade lines yet; audit verify and daily reports read it. |
| `logs/records-<UTC-stamp>.csv` | Timestamped records export from audit log and Base oracle reads. | Works in code, not yet scheduled | Wire Monday 00:01 in schedule file; first dated CSV still to be generated. |
| `state/ledger.jsonl` | Double-entry books opened from live holdings by `ledger:open`. | Missing | Needs Chenzo or host action to open books; no code can invent opening balances. |
| `state/profit-track.jsonl`, `state/attempts.jsonl` | Profit ledger or attempt source used by profit scan and profit report. | Missing | No attempts have run yet; reports name the absence. |
| `state/auto-heal-reports.jsonl`, `state/repair-state.json`, `state/repair-history.json` | Runtime self-heal records and escalation ledger. | Missing until repair runs | No repair timer installed; no durable dated report command. |
| `docs/CRITICALITY.md`, `docs/CONTROLS.md`, `docs/STATUS.md`, `data/api-map.json`, `docs/MAP.md` | Generated durable reference pages, refreshed by sync or write modes. | Works | Not dated reports; update through their owning commands. |

### Existing Schedule Files Cron Lines and Cloud Wakes

| Existing Schedule Item and Exact Location | What It Does Today | Gap Status: Works, Stub or Missing | Gap and Next Build Need |
| --- | --- | --- | --- |
| `config/ops-schedule.json` | One machine-readable list of existing jobs, times, paths, calendar rules, retention, backup root and planned gaps. | Works as configuration only | No validator command exists yet; next brief adds `check:schedule`. |
| `docs/DAILY-OPS.md` cron lines | Documents phone Termux and laptop one-line crontab install commands for the seven operations jobs. | Works as documentation | Not installed in this workspace; Chenzo must run on each host if local cron is wanted. |
| `deploy/systemd/aave-keeper-jobs.timer` and service | Runs `job:accountability` and `job:profit-report` every 15 minutes. | Works config, not installed here | Needs Supabase URL and service key on host; no local dated report. |
| `deploy/systemd/aave-keeper-crossing-watch.timer` and service | Runs `crossing:watch -- --append-history` hourly. | Works config, not installed here | Writes history and crossing report; no dated daily report yet. |
| `deploy/systemd/keeper-review.timer` and service | Runs `review:idle -- --once` every 5 minutes. | Works config, not installed here | Writes stdout or host log only; no dated report. |
| `deploy/systemd/keeper.service` and `keeper-dashboard.service` | Run the keeper and read-only dashboard; no schedule timer of their own. | Works host unit files | Host paths and keys live outside this workspace. |
| Cloud wakes outside this repository | Chenzo states wakes exist for midnight, 3 a.m., 4 a.m., 6 a.m., Monday 00:05 zip, Monday 01:00 scan, 1st 02:00 monthly and quarterly audits; they send this chat the matching command. | Live fact outside reach | Cannot inspect stored wake config or prove delivery from this repo; quarterly wake has no real command yet. |
| `.github/workflows/verify.yml` | Runs verification on push and pull request. | Works workflow config | Not a scheduled report; no dated report artifact beyond logs. |
| `.github/workflows/deploy.yml` | Manual deploy workflow with dry-run and deploy input. | Works workflow config | Not scheduled; needs repository environment secrets for real deploy. |
| `.github/workflows/self-heal.yml` | Manual self-heal fixer workflow: reproduce red, patch with model, prove green, push branch, upload JSON report artifact. | Works workflow config, manual only | No timer, no repository schedule, not wired to repair state or reporting. |

### Existing GitHub Workflows and Self-Healing Components

| Existing Component and Exact Location | What It Does Today | Gap Status: Works, Stub or Missing | Gap and Next Build Need |
| --- | --- | --- | --- |
| `scripts/repair.ts` with `src/self-repair.ts` | Measures keeper health and decides five rules: restart keeper, switch RPC, pause swaps, resend alert, prune logs. Dry run default; `--execute` acts. | Works | No timer in `deploy/systemd/`; no durable dated report; restart needs `KEEPER_UNIT` or `PM2_APP_NAME`. |
| `src/death-loop.ts`, `src/past-auto-heal.ts` | Detect action loops and escalate faults past auto-heal with `state/auto-heal-reports.jsonl`, alert and draft lender report. | Works | No daily or weekly summary report; quarterly audit must include these records. |
| `deploy/termux/keeper-supervisor.sh` | Restarts keeper and stops on death loop with report. | Works phone supervisor | No date-stamped report path check in ops schedule; host-specific. |
| `cloud-brain/scripts/self-heal.ts` and `cloud-brain/src/self-heal.ts` | Clones or reads repo, reproduces failing check, drafts patch, proves red then green, commits branch and writes JSON report. | Works manual CLI and manual workflow | Needs model API key in workflow secrets; not scheduled; report artifact is transient GitHub artifact, not in `reports/`. |
| `scripts/posture.mjs` | Tracks posture peak in `state/posture.json` and refuses drops for merge or deploy. | Works | Not scheduled in `config/ops-schedule.json`; used by verification and deploy gates. |
| `scripts/keeper-alive.ts` | Checks keeper liveness against self-repair restart threshold. | Works manual command | Not a scheduled report; daily ops could call it in next brief. |

### Existing Tests That Guard Reporting and Scheduling

| Existing Test File and Guarded Area | What It Guards Today | Gap Status: Works, Stub or Missing | Gap and Next Build Need |
| --- | --- | --- | --- |
| `tests/daily-ops.test.ts` | Week boundaries, date validation, report guard, idempotence, ZIP contents and CRC, missing dates, stale ZIP removal. | Works: 9 tests pass | No tests for quarterly audit, yearly close, schedule file validator or backup restore because those commands do not exist. |
| `tests/records-export.test.ts` | Execution parsing, CSV columns and totals. | Works | No dated scheduled run test; command check by hand. |
| `tests/reconcile.test.ts` | Books versus chain comparison and tolerance. | Works | No multi-chain daily reconcile CLI test; live task report tested it. |
| `tests/ledger.test.ts` | Double-entry balance, append refusal and hash chain. | Works | Opening ledger needs live data, not a code gap. |
| `tests/audit-chain.test.ts` | Audit hash chain, tamper detection and sealing. | Works | No scheduled audit verify report file. |
| `tests/self-repair.test.ts` and `tests/death-loop.test.ts` | Repair rule decisions, death-loop detection, pause file and cooldown. | Works | No durable self-heal report test. |
| `tests/keeper-supervisor-death-loop.test.ts` | Phone supervisor death-loop stop report. | Works | Host timer install not covered. |
| `tests/ops.test.ts` | Deterministic monitor findings and proposal allowlist. | Works | Monitor DB path needs Supabase and worker; no scheduled local report. |
| `tests/loops-check.test.ts`, `tests/workflows-check.test.ts`, `tests/check-stats.test.ts`, `tests/complete-check.test.ts`, `tests/controls-check.test.ts` | Gate and workflow wiring regressions. | Works | Schedule file has no validator test yet. |

## Report Section List in Required Build Order

Every report below is listed in the order its data becomes available. The section tables state why each section exists, when the report is produced and what happens when a section is missing. A missing mandatory section always writes FAIL or refuses the archive; no section is silently dropped and no failed read becomes zero.

### Daily Audit Report Required Sections and Rules

Produced every day at 00:00 Pacific at `reports/audit-YYYY-MM-DD.md`.

| Required Section Name in the Report | Why This Section Is Needed and What It Proves | Pass or Fail Rule and Missing Section Behavior |
| --- | --- | --- |
| Report date, generation time and result line | Anchors the audit to a Pacific day and gives UTC and Pacific generation time; result is PASS only when every check passes. | Missing date, time or result fails the report guard and the command writes FAIL and exits 1. |
| Policy and configuration check table | Proves policy file, three chain configs and all scheduled scripts exist and parse. | Any missing or unparseable file is FAIL with file name and exit 1. |
| Audit log and ledger integrity lines | Proves local audit hash chain is readable and ledger is intact or explicitly absent. | Malformed audit line or broken ledger is FAIL; absent ledger is named, not zero. |
| Live chain head and gas table | Proves Ethereum, Base and Arbitrum RPC answer with the expected chain id, block and gas price. | Failed RPC read is FAIL with chain name; no fallback to zero. |
| Mainnet contract state line | Proves code exists at the contract address and owner, operator, paused flag and minimum profit basis points read correctly. | Missing code, paused contract, zero role or equal owner and operator is FAIL. |
| Read-only boundary statement | States that nothing was signed, sent or moved. | Missing boundary statement fails document review; command still exits 0 only on PASS. |

### Daily Profit Scan Report Required Sections and Rules

Produced every day at 03:00 Pacific at `reports/profit-scan-YYYY-MM-DD.md`.

| Required Section Name in the Report | Why This Section Is Needed and What It Proves | Pass or Fail Rule and Missing Section Behavior |
| --- | --- | --- |
| Report date, generation time and result line | Fixes the scan to one Pacific day and states PASS or FAIL. | Missing line fails report guard; command exits 1. |
| Profit ledger source and totals table | Names profit-track or attempts ledger and shows attempts, wins, losses, net USD and break-even. | Malformed ledger line is FAIL; an absent ledger is explicitly named as zero attempts, not a failed read. |
| Audit event count section | Counts audit lines and event kinds and names the newest timestamp. | Unreadable audit line is FAIL; absent audit log is named. |
| Mainnet contract state line | Proves contract code, roles, pause flag and minimum profit basis points at the scan block. | Failed or unsafe state is FAIL. |
| Owner and operator wallet balance table | Shows ETH, WETH and USDC holdings at one block for both custody addresses. | Failed balance read is FAIL with wallet and token named. |
| Cash-flow finding and break-even note | States whether the attempt history pays back its costs or needs more profit. | Missing finding fails report completeness; no profit claim without ledger rows. |

### Daily Operations Snapshot Required Sections and Rules

Produced every day at 04:00 Pacific at `reports/daily-ops-YYYY-MM-DD.md`.

| Required Section Name in the Report | Why This Section Is Needed and What It Proves | Pass or Fail Rule and Missing Section Behavior |
| --- | --- | --- |
| Report date, generation time and result line | Anchors the snapshot and states PASS or FAIL. | Missing line fails report guard and exits 1. |
| Three chain head and gas table | Proves RPC health, expected chain id, block height and gas price on Ethereum, Base and Arbitrum. | Failed chain read is FAIL with chain and reason. |
| Mainnet contract health line | Proves contract code, owner and operator separation, pause state and minimum profit setting. | Any failed or unsafe read is FAIL. |
| Audit log and ledger summary lines | Shows local event counts and ledger integrity or named absence. | Malformed log or broken ledger is FAIL. |
| Local folder and clock check lines | Proves logs, state and reports directories exist or are created and records Pacific read time. | Missing required directory write or failed clock format is FAIL. |
| Keeper process and alert health note | States whether live keeper heartbeat and alert channel were checked. | Currently absent; daily ops marks this as a planned section and cannot pass silently as a complete operations check. |

### Daily Reconciliation Report Required Sections and Rules

Produced every day at 06:00 Pacific at `reports/reconcile-YYYY-MM-DD.md`.

| Required Section Name in the Report | Why This Section Is Needed and What It Proves | Pass or Fail Rule and Missing Section Behavior |
| --- | --- | --- |
| Report date, generation time and result line | Anchors the reconciliation day and states PASS or FAIL. | Missing line fails report guard and exits 1. |
| Ledger integrity and opening status line | Proves hash chain is intact and says whether books exist. | Broken ledger is FAIL; absent books are explicitly named, not zero. |
| Chain block, wallet address and tolerance section | Names each chain block, profit wallet, gas wallet and tolerance in basis points. | Failed contract owner or operator read is FAIL. |
| Per-currency chain versus books table | Lists each currency held in books or on chain with chain amount and book amount. | Any discrepancy outside tolerance is FAIL with currency and kind named. |
| Reserve holding coverage note | States which Aave reserve holdings were read for each wallet and any zero-address chain skipped. | Failed reserve read or missing chain coverage is FAIL; placeholder chain is named and skipped with reason. |
| Provisional or missing-records statement | Says whether the result is provisional because books are absent or a chain read failed. | Missing statement hides the limitation and fails review; command writes FAIL and exits 1. |

### Weekly Records Export Required Sections and Rules

Produced every Monday at 00:01 Pacific at `logs/records-<UTC-stamp>.csv` before the weekly archive ZIP.

| Required Section Name in the Report | Why This Section Is Needed and What It Proves | Pass or Fail Rule and Missing Section Behavior |
| --- | --- | --- |
| Header with time, block and transaction fields | Gives every execution a fixed filing schema with UTC time, block, transaction hash, borrower and assets. | Missing header or file cannot be parsed and export fails. |
| Execution amount and USD valuation columns | Shows collateral and debt amounts and protocol oracle USD values at the execution block. | Failed oracle or receipt read is kept as a row with reason in the note, not dropped. |
| Gas and payout verification columns | Records gas used, gas price, ETH and USD gas, payout verification and raw profit. | Missing fields make the row incomplete and check:profit-track or filing review fails. |
| Note column with read failure reason | Carries any failed receipt, missing event, missing symbol or ordinary explanation. | Silent omission is forbidden; a failed row must keep its reason text. |
| Source and disclaimer footer | States oracle price source, audit line skipped and duplicate counts. | Missing source and disclaimer fails filing review. |
| Dated export filename and path | Keeps the raw export beside logs and makes the week visible. | Missing dated file is a failed weekly export; archive still builds its own CSV from audit log and names the export result. |

### Weekly Archive Zip Required Sections and Rules

Produced every Monday at 00:05 Pacific at `reports/weekly/<year>-week-<NN>.zip` and `.md` for the week that just ended.

| Required Section Name in the Report | Why This Section Is Needed and What It Proves | Pass or Fail Rule and Missing Section Behavior |
| --- | --- | --- |
| Week range and status line | States Monday-to-Sunday dates, week label, generated Pacific time and COMPLETE or INCOMPLETE. | Missing daily report makes status INCOMPLETE, writes markdown naming dates, writes no ZIP and exits 1. |
| Missing report list with dates and kinds | Names every missing audit, profit-scan or reconcile report by date and path. | Any missing entry means no ZIP; stale ZIP for that week is removed. |
| Twenty-one daily report files | Holds seven audit reports, seven profit scans and seven reconciliations for the week. | ZIP count other than 23 entries including CSV and summary fails validation. |
| Weekly records export file | Holds `records-export.csv` built from audit log rows whose Pacific date is inside the week. | Unreadable audit log line fails archive build; absent audit log is named in CSV note. |
| One-page summary file | Repeats week scope, status, file list, sizes, records row count, source and Pacific generation time. | Missing summary fails archive contents check. |
| Markdown file list with byte sizes | Lists every archive member and ZIP size for human verification. | Missing file, size or Pacific time fails weekly markdown review. |

### Weekly Deep Scan Required Sections and Rules

Produced every Monday at 01:00 Pacific at `reports/weekly-scan-YYYY-MM-DD.md`. The market and coverage parts exist today; the deep sections below are the missing build.

| Required Section Name in the Report | Why This Section Is Needed and What It Proves | Pass or Fail Rule and Missing Section Behavior |
| --- | --- | --- |
| Week range, run date and result line | Anchors the scan to the completed Monday-to-Sunday week and states PASS or FAIL. | Missing line fails report guard and exits 1. |
| Daily report coverage count | Proves all 21 daily reports for the completed week exist. | Any missing report names every date and fails with exit 1. |
| Profit and loss review table | Summarises attempts, wins, losses, fees, gas, net and break-even for the week. | Missing profit ledger is named; missing section fails deep scan completeness. |
| Market pool, oracle and fee table | Shows each executable pair's block, gas, flash fee, WETH oracle price, pool liquidity and spot gap against round-trip fees. | Failed read is FAIL with source named; spot gap is labeled observation, never a profit claim. |
| Self-healing and incident summary | Counts repair actions, refusals, death-loop stops and past-auto-heal reports for the week. | Missing repair records are named; missing section fails weekly deep scan. |
| Backup and restore verification line | States whether weekly archive and backup copy passed and when restore was last tested. | Missing backup or restore proof is FAIL in the deep scan. |

### Monthly Audit Report Required Sections and Rules

Produced on day 1 at 02:00 Pacific for the previous month at `reports/monthly-audit-YYYY-MM.md`.

| Required Section Name in the Report | Why This Section Is Needed and What It Proves | Pass or Fail Rule and Missing Section Behavior |
| --- | --- | --- |
| Audit month, generation time and result line | Anchors the month and states PASS or FAIL. | Missing line fails report guard and exits 1. |
| Daily report coverage table by kind | Names every missing date for audit, profit-scan, reconcile and daily-ops. | Any missing date fails, lists all dates and exits 1. |
| Weekly archive coverage table | Names every week ending in the month and checks both zip and markdown exist. | Missing weekly zip or markdown fails and names week label. |
| Live audit check summary | Repeats policy, chain config, audit log, ledger, chain head and mainnet contract checks. | Any failed check is FAIL. |
| Monthly discrepancy and open-item summary | Lists open reconciliation discrepancies, failed reads and Chenzo decisions from the month. | Missing summary hides open issues and fails completeness. |
| Retention and backup status line | States whether monthly backup copy was made to the configured path and whether restore was tested. | Missing backup or untested restore is FAIL or explicitly marked missing, never implied pass. |

### Quarterly Audit Report Required Sections and Rules

Planned for the first day of January, April, July and October at 02:00 Pacific at `reports/quarterly/<year>-q<1-4>.md`. The command is missing and must be built after weekly archives and monthly audits exist.

| Required Section Name in the Report | Why This Section Is Needed and What It Proves | Pass or Fail Rule and Missing Section Behavior |
| --- | --- | --- |
| Quarter label and thirteen-week range | Fixes the quarter to 13 numbered weeks: Q1 weeks 01-13, Q2 14-26, Q3 27-39, Q4 40-52. | Missing week label or wrong week range fails; missing week zip or markdown names every week and fails. |
| Three monthly audit summaries | Carries the monthly audit results inside the quarter. | Missing monthly audit or FAIL monthly audit fails the quarter. |
| Quarterly profit and loss statement | Summarises attempts, wins, losses, fees, gas, net and break-even from ledger and records. | Missing ledger or incomplete row fails; failed read never becomes zero. |
| Reconciliation and books status table | States opening books, monthly discrepancies, unresolved items and ledger integrity. | Any unresolved discrepancy is FAIL unless a written owner decision is recorded. |
| Key, access and role review section | Records owner and operator separation, key locations by name only, host access changes and any rotation event. | Missing review or key value exposure fails; key names only, never values. |
| Incident, self-heal and change-log review section | Lists incidents, self-heal actions, death-loop stops, emergency changes and follow-up owners. | Missing incident or change review fails the quarter. |
| Backup and restore drill result section | Records backup copies made and at least one restore test into a scratch folder with result and time. | Missing backup or restore drill fails the quarter; an untested backup is not a pass. |

### Yearly Close Report Required Sections and Rules

Planned for January 2 at 03:00 Pacific at `reports/yearly/<year>-close.md`. The command is missing and must be built after four quarterly audits and 52 weekly archives exist.

| Required Section Name in the Report | Why This Section Is Needed and What It Proves | Pass or Fail Rule and Missing Section Behavior |
| --- | --- | --- |
| Year range, close time and final result line | Anchors the Pacific calendar year and states final PASS or FAIL. | Missing line fails report guard and exits 1. |
| Fifty-two week archive index | Lists every week 01 to 52 with zip, markdown, size and status. | Missing week archive or duplicate week label fails and names the week. |
| Four quarterly audit index | Carries each quarter result and links to its quarterly audit. | Missing or failed quarter fails the close. |
| Annual profit and loss statement | Sums ledger, attempts and records for the year with fees, gas, net, break-even and unresolved adjustments. | Missing ledger, incomplete rows or unreconciled books fail; no estimate fills a missing value. |
| Annual reconciliation and tax record index | Ties books to chain, names records exports and states where original records are kept. | Missing records export or reconciliation fails; ten-year retention paths must be named. |
| Annual key, access and vendor review | Confirms owner and operator separation, key custody, host access, provider list and any rotation decisions. | Missing review fails; observed key material fails immediately without printing it. |
| Annual backup, restore and incident sign-off | Records backup copies, restore test, incident follow-ups and sign-off by owner. | Missing backup, restore test, incident list or sign-off fails the close. |

### Self-Healing Layer Required Sections and Rules

Produced on every repair pass and on every past-auto-heal escalation. Existing `repair` writes state and logs; the durable dated report `self-heal-YYYY-MM-DD.md` is planned.

| Required Section Name in the Report | Why This Section Is Needed and What It Proves | Pass or Fail Rule and Missing Section Behavior |
| --- | --- | --- |
| Observation time, heartbeat age and keeper status | Proves the layer measured a real keeper heartbeat and process state, not an assumption. | Missing heartbeat or dead process is named; restart rule requires supervisor name. |
| Rule decision table with fire or refuse verdict | Lists each of the five rules, its inputs, verdict and reason code. | Missing rule row or silent skip fails the report; refusal is recorded, not hidden. |
| Action performed or refusal reason | Records restart, RPC switch, swap pause, alert resend or log prune, with target and evidence. | Failed action writes a named failure; no money, trade, send or contract change is allowed. |
| Death-loop guard status | Shows action history, repeat counts and stop decision when a storm or bounce threshold is crossed. | Missing guard or an action after a loop stop fails the self-heal layer. |
| Alert delivery and escalation record | Shows which alert channel was tried, succeeded or failed, and whether Chenzo was notified. | Missing alert result fails loud reporting; a half-set alert pair is refused. |
| Past-auto-heal report and follow-up owner | Records `state/auto-heal-reports.jsonl` row, ant focus and any draft lender report marked not sent. | Missing escalation fails; no draft may be sent without Chenzo's yes. |

## Gap Map and Next Build Order

The gap map has two kinds of rows: pieces that work but need real data or host installation, and commands that do not exist. This task configured only what already exists and wrote the missing items in order for the next brief.

| Build Order and Work Item Name | Current Gap Status | What It Depends On and What Must Be Built Next |
| --- | --- | --- |
| Step 1: validate the single schedule file | Missing validator command | Add `check:schedule` that reads `config/ops-schedule.json` and `package.json`, fails on unknown npm script, missing path, bad cron line or wrong report name, and prove it red then green. |
| Step 2: open books and restore daily reconciliation | Data gap only: daily command works | Chenzo or a host action runs `ledger:open`; then `daily:reconcile` has books and wallet reads to compare. No code can invent opening balances. |
| Step 3: confirm daily report flow | Commands work; history missing | Let daily audit, profit scan, ops and reconcile write reports; first complete week and month follow from real days. |
| Step 4: records export before weekly ZIP | Existing commands work; schedule wired | `records:export` runs Monday 00:01 and `weekly:zip` runs Monday 00:05; archive also builds its own records CSV from audit log. |
| Step 5: weekly deep scan sections | Stub with basic market scan | Extend `weekly:scan` with weekly profit and loss, self-heal summary, incident summary and backup verification after daily reports and ZIP inputs exist. |
| Step 6: quarterly audit command | Missing command | Build `quarterly:audit` over 13 weekly zip and markdown pairs, 3 monthly audits, ledger and reconciliation, key review, incident review and restore drill; test missing week and missing restore fail. |
| Step 7: yearly close command | Missing command | Build `yearly:close` over 4 quarterly audits, 52 weekly archives, annual profit and loss, tax record index, annual key and vendor review and owner sign-off. |
| Step 8: self-heal durable report and timer | Partial: repair works, no dated report or timer | Add `self-heal:report` that turns state and escalation records into `reports/self-heal-YYYY-MM-DD.md`; then Chenzo installs a timer after deciding supervisor names. |
| Step 9: backup copy and restore drill | Path configured; command and drill missing | Add `backup:ops` to copy configured paths to `$HOME/aave-keeper-backups/aave-keeper-base`, mark immutable, and prove one restore into a scratch folder. |
| Step 10: quarterly and yearly cloud wake command names | External wake exists; commands missing | Chenzo's cloud wake must call the real quarterly command once built; yearly wake is not yet stated and needs Chenzo to set or confirm it. |

## Source List with URLs and Read Dates

All external sources below were read on 2026-12-26 America/Los_Angeles. Where a publisher supplies a publication date or version date, it is listed. This list is the citation record for the external tables above.

| Source Short Name and Citation Key | Complete Source URL and Access Note | Publication Date or Version Date |
| --- | --- | --- |
| AICPA Trust Services Criteria | <https://aicpa-cima.com/resources/download/2017-trust-services-criteria-with-revised-points-of-focus-2022> | Criteria 2017, revised points of focus 2022, listing dated 2023-09-30. |
| AICPA SOC 2 guidance summary | <https://assets.ctfassets.net/rb9cdnjh59cm/2paxzm46AxmwDDSZGkdtFS/c01813c67d26de154898653c121a92ea/AAGSOP22E.pdf> | 2022-09-30. |
| NIST CSF 2.0 | <https://www.nist.gov/publications/nist-cybersecurity-framework-csf-20> and <https://nvlpubs.nist.gov/nistpubs/CSWP/NIST.CSWP.29.pdf> | 2024-02-26, NIST CSWP 29. |
| NIST CSF 2.0 core category table | <https://www.nist.gov/system/files/documents/2024/03/25/The_NIST_CSF_2-0_Core_With_Withdrawn_CSF_1-1_Elements.pdf> | 2024-03-22. |
| NIST SP 800-61 Revision 3 | <https://csrc.nist.gov/pubs/sp/800/61/r3/final> | Published 2025-04-03. |
| ISO/IEC 27001:2022 | <https://www.iso.org/standard/27001> and <https://preview.sist.si/sist-preview/82875/726bcf58250e43d9a666b4d929c8fbdb/ISO-IEC-27001-2022.pdf> | Edition 2022-10. |
| ISO/IEC 27001 Annex A theme counts and titles | <https://iso27001partners.co.uk/iso-27001-annex-a-controls> and <https://committee.iso.org/files/live/sites/jtc1sc27/files/resources/ISO-IECJTC1-SC27_N22394_SC%2027%20Journal%20Volume%202%2C%20Issue%202%20-%20Special%20issue%20on%20ISO-IEC%2027002.pdf> | Read 2026-12-26; 2022 edition. |
| Google SRE Postmortem Culture | <https://sre.google/sre-book/postmortem-culture/> | Book chapter, read 2026-12-26. |
| Google SRE Incident Management Guide | <https://sre.google/resources/practices-and-processes/incident-management-guide> | Read 2026-12-26. |
| DeFi Collective Reporting Policy | <https://deficollective.org/reporting-policy> | v1.3, 2024-12-12. |
| DeFi Collective Turtle Mode announcement | <https://deficollective.org/blog/turtle-mode-announcement> | 2026-07-23. |
| DeFi Collective H1 2026 report | <https://deficollective.org/blog/biannual-financial-report-h1-2026> | 2026-07-23. |
| Lido DAO Q1 2026 report | <https://lido.fi/ldo-hub/reports/q1-2026> | 2026-03-31. |
| Lido DAO January to October 2026 report | <https://lido.fi/ldo-hub/reports/jan-oct-2026> | 2026-10-31. |
| Aave Treasury Reports thread | <https://governance.aave.com/t/aave-dao-financial-reports-financial-metrics/5575> | Thread opened 2021, read 2026-12-26. |
| Aave Insights dashboard | <https://insights.aave.com/dashboard> | Live quarter-to-date at read time 2026-12-26. |
| Valigator Transparency Reports | <https://www.valigator.tech/transparency-reports> | Monthly archive 2026, read 2026-12-26. |
| KPK Monthly Treasury Report June 2026 | <https://kpk.io/blog/monthly-treasury-report-june-2026> | 2026-07-27. |
| Filecoin Solstice Quarterly Review and Runbook | <https://github.com/filecoin-project/Solstice-Governance/blob/main/docs/04-quarterly-review-and-runbook.md> | Read 2026-12-26. |
| 3F Audits and Operational Security | <https://docs.3f.xyz/protocol/audits> | Latest listed review 2026-11-19, read 2026-12-26. |
| ether.fi Audits registry | <https://etherfi.gitbook.io/etherfi/security/security-and-risks/audits> | Latest major review July 2026, read 2026-12-26. |
