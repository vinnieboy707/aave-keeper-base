# Documentation map

Two kinds of document live here, and mixing them up is how a decision gets made
from a vendor page instead of from this project's own rules.

**Normative** documents describe what this system does and must be true. If code
and a normative document disagree, one of them is a bug.

**Reference** is ingested from providers. It is useful for exact endpoint shapes
and error text, it is never authority for our rules, and it goes stale.

| Document | Kind | What it answers |
| --- | --- | --- |
| [SECURITY.md](SECURITY.md) | Normative | Threat-to-control matrix, evidence per control, and the honest "not covered" list |
| [POLICY.md](POLICY.md) | Normative | Every money rule, the measured gas floor, and the one-command deploy gate |
| [CRITICALITY.md](CRITICALITY.md) | Normative | The five tiers, the dependency law, the generated inventory and connection matrix |
| [KEYS.md](KEYS.md) | Normative | What each key is for, key separation, rotation, and what a free Etherscan key can do |
| [RUNBOOK.md](RUNBOOK.md) | Normative | The procedures: deploy, start, pause, rotate, top up, respond to an incident |
| [INCIDENTS.md](INCIDENTS.md) | Normative | Every defect found in production or by a gate, its cause, its fix and its guard |
| [COMPLIANCE.md](COMPLIANCE.md) | Normative | Which controls are permanent, which are deferred, and the trigger that ends each deferral |
| [STRICT.md](STRICT.md) | Normative | What "no silent error" means, the rules that enforce it, the fatal path, and its limits |
| [CONTROLS.md](CONTROLS.md) | Normative | Every automated control, the code anchor that enforces it, its evidence, and its failure outcome |
| [REFERENCE.md](REFERENCE.md) | Normative | Every name the system uses, A–Z, with where it is defined and who reads it, plus the API call budget |
| [READINESS.md](READINESS.md) | Normative | The destination, the definition of done, the tiered checklist and the open items |
| [REPORTS.md](REPORTS.md) | Normative | The three report tiers, their cadence, what is measured versus judged, and how a pack is built |
| [ACTIVATION.md](ACTIVATION.md) | Normative | The 16-step ramp, the runner, the telemetry board, the guide and the failure playbooks |
| [AUDIT-PROMPT.md](AUDIT-PROMPT.md) | Normative | The reusable page audit: per-page checks, the current page inventory, and the enterprise pages still missing |
| [STANDARDS.md](STANDARDS.md) | Normative | The external standards this tree was audited against, the verdict per requirement, the gaps and what closes each |
| [TIMELINE.md](TIMELINE.md) | Normative | The two clocks, the six ordering laws, the send-path budget and the playbook-to-step map |
| [COMPETITION.md](COMPETITION.md) | Normative | What winning a contested liquidation costs, when to stop chasing, and what this system still cannot do |
| [GLOSSARY.md](GLOSSARY.md) | Normative | Terms used across the code and docs, so "health factor" means one thing |
| [AUDIT-2026-12-06.md](AUDIT-2026-12-06.md) | Normative | The first-party audit: every finding, its fix, the accepted risks, and the funding verdict |
| [PROFIT-OPTIONS.md](PROFIT-OPTIONS.md) | Normative | Three profit tracks measured on Base, ranked, with the recommendation |
| [policy.json](../policy.json) | Normative data | The exact limits enforced at runtime; its digest is printed by every gate |
| [api/](api/README.md) | Reference | Ingested Aave, Balancer, Base and Uniswap documentation |
| [etherscan/](etherscan/INDEX.md) | Reference | Ingested Etherscan documentation and API pages |
| [google/](google/) | Reference | Ingested material used for provider and key handling research |

## How reference is refreshed

| Corpus | Command | Source |
| --- | --- | --- |
| Aave, Balancer, Base, Uniswap | `npm run docs:api` | Each provider's published documentation |
| Etherscan | `npm run docs:etherscan` | Etherscan's documentation and API reference |

Reference is committed so a decision can be reproduced offline. It is not
consulted at runtime by any code path.

## Runtime records (not documentation)

| Path | What it is | Retention |
| --- | --- | --- |
| `logs/audit.jsonl` | Hash-chained decision and outcome trail | Keep; verify with `npm run audit:verify` |
| `logs/audit.jsonl.legacy-*` | Pre-chain logs sealed by digest | Keep byte-for-byte; never edit |
| `state/policy-state.json` | Daily budget, breaker and cooldown state | Needed across restarts |
| `STOP` (file) | Kill switch checked by the keeper | Delete only after the incident is understood |

Ship copies of `logs/` off the host. The chain proves tampering inside a file; it
cannot prove the file still exists.
