# Compliance staging

[← docs map](INDEX.md)

Which controls stay on permanently, which are deferred until the operation is
worth professionalising, and what switches each deferred item on.

This is an engineering staging plan, not legal advice. Jurisdiction decides the
details, and the two items marked **not deferrable** are the ones where delay
costs money rather than paperwork.

## The rule that decides everything

Compliance here is three different things, and they have opposite cost curves.

| Category | Cost today | Cost later | Decision |
| --- | --- | --- | --- |
| Controls already built into this repo | zero — they exist | a rewrite, or the risk they were built to remove | **keep on permanently** |
| Records of what happened | near zero — the keeper writes them | impossible: records cannot be reconstructed | **keep on permanently** |
| Business layer: entity, licensing, counsel, insurance, audited books | real money and time | same money, paid from profit | **defer to a trigger** |

The asymmetry is the whole argument: skipping the first two saves nothing and
destroys something that cannot be recovered. Deferring the third is what every
small operator does, and it becomes cheaper once there is revenue to pay for it.

## Permanent controls

These are enforced in code, visible in `preflight`, and pinned by
`tests/compliance.test.ts` so they cannot be turned off without a failing test.

| Control | Enforced by | Where it shows | Why it is permanent |
| --- | --- | --- | --- |
| Sanctions screening, fail-closed | `policy.blockSanctionedBorrowers`, `data/sanctions.txt` | `preflight` → `sanctions list`; audit lines carry the list digest | Liquidation means taking a borrower's collateral. OFAC's position is that digital-currency obligations match fiat: no dealings with blocked persons ([FAQ 560](https://ofac.treasury.gov/faqs/560)). Stablecoin issuers can freeze proceeds, so this protects the money, not just the licence |
| Payout verification | `policy.requirePayoutVerification` | `payout` audit line with `verified`, `failed` and `fault`, read against the contract's own `owner()`; a structural anomaly counts as a fault, a shortfall alerts without halting | An unverified payout is the one failure that silently loses principal — but a shortfall is already final, so halting the keeper would only forfeit the next liquidation |
| Flash funding only in live mode | `policy.requireFlashFunding` | `preflight` → `flash funding required` | No working capital parked in a hot wallet |
| Hash-chained audit trail | `appendAudit`, `audit:verify`, `audit:seal` | `preflight` → `audit chain intact` | It is the only record of what the keeper decided and why; it cannot be rebuilt after the fact |
| Owner / operator separation | `assessRoles`, deploy gate, `setOperator` | `preflight` → `deploy key is the deployer`, `owner separated from keeper` | A stolen hot key can liquidate but can never redirect a cent |
| Gas floor and money caps | `MIN_SIGNER_ETH`, `policy.json` limits | `preflight` → `keeper funded`, policy digest on every gate | A keeper that strands itself mid-incident becomes an unmanaged position |
| Cold deploy key not left behind | `assessDeployKeyResidue` | `preflight` → `cold deploy key removed` | The owner key must not live in the host that runs the keeper |

Changing any row above is a decision, not a config tweak: it needs an entry in
[INCIDENTS.md](INCIDENTS.md) and a passing `npm run verify` that deliberately
changed the test. The test failing is the point.

## Records: what is already captured, and the honest gap

The keeper writes one JSON line per event to `logs/audit.jsonl`, hash-chained so
deletion, reordering or editing is detectable (`npm run audit:verify`).

| Event | Fields that matter for a later filing |
| --- | --- |
| `candidate` / `skip` | `user`, `netUsd`, `debtUsd`, `reason`, `rule`, policy digest |
| `send` → `sent` → `executed` | `user`, transaction `hash`, `via`, `block`, timestamp |
| `payout` | `user`, `hash`, `verified`, `profit` |
| `failure`, `halted`, `kill-switch`, `oracle-move` | the reason, at the time it happened |

**What this gives you:** an authoritative index — address, transaction hash,
block, timestamp, and the profit the keeper measured. The chain itself is the
ledger of amounts and assets, and the hash in the audit line is how you find the
exact transaction months later.

**The export fills that in.** `npm run records:export` joins each `executed` line
to its on-chain `LiquidationCall` and the Aave oracle price at that block:

timestamp · block · transaction hash · borrower · collateral asset, symbol,
amount and USD · debt asset, symbol, amount and USD · gas used, price, ETH and
USD · payout verification · the raw profit the keeper recorded · a `note` column
for anything that could not be read.

USD is computed in 8-decimal **integers** (the oracle's own base unit), so a
total is exact and reproducible. A row is never dropped: an unreadable receipt,
a transaction with no `LiquidationCall`, or a missing symbol becomes a row with
the reason in `note`.

**What it still is not, stated plainly.** Those USD values are the protocol oracle
at that block, not an exchange statement or a realised sale price; the swap leg's
slippage is not priced separately. Cost-basis lots (FIFO or specific
identification) are not computed. A filing built from this file needs an
accountant's adjustments — but every number it consumes is on-chain and
verifiable, which is exactly the part that cannot be reconstructed later.

**Retention.** Keep the exported CSVs with `logs/`, off-host. OFAC transaction records must be kept at least ten years
(31 CFR 501.601, effective March 2025). Tax records must support the position
taken on a return, and the obligation starts with the first taxable transaction,
not with incorporation. Practical rule: copy `logs/` and `state/` off the host
monthly, keep the copies immutable, and never edit the original — seal it
(`npm run audit:seal`) rather than deleting it.

## Deferred business layer, with the trigger that ends the deferral

Nothing below is required to run the keeper on your own capital. Each has a
trigger; when the trigger fires, the item stops being deferrable.

| Item | Trigger | Action when it fires |
| --- | --- | --- |
| Accountant and a tax set-aside | first profitable month, or **$1,000** cumulative realised profit | Reconcile `logs/` against exchange and wallet statements; set aside the tax share |
| Entity (LLC or local equivalent) | **$10,000** cumulative profit, or any filing complexity | Form it before the next tax year; keep the keeper's wallets in its name or document the loan of capital |
| Counsel opinion on money transmission / licensing | **any** third-party funds, pooled capital, or a paid service to others — at any amount | Stop and get the opinion first. This is the line that is not about size |
| Legal review of the sanctions and record programme | before scaling capital, or on counsel's advice | Hand over this document, `policy.json` digest, audit log, contract address |
| Insurance, audited financials | only if a counterparty, exchange or investor requires it | Not before |
| Business KYC / onboarding as a customer | as each venue requires it | Complete honestly; the on-chain history is public either way |

Custody of other people's money is the bright line: trading your own capital in
a self-custodial wallet generally sits outside money-transmission rules, while
holding or pooling someone else's funds usually does not. That distinction is a
question for a lawyer in your jurisdiction, not a claim this document makes.

## If a counterparty becomes sanctioned mid-position

The bill is checked before anything is signed, so a sanctioned borrower is
refused at the decision, not discovered after the fact. If an address is
designated while a position is live:

1. The keeper refuses that user on the next pass (`skip`, rule recorded).
2. Do **not** liquidate it manually or work around the policy.
3. Write an entry in [INCIDENTS.md](INCIDENTS.md) with the address, the
   designation date, and the audit lines.
4. Ask counsel before touching the position or its collateral.

Do not remove the sanctions list or set `blockSanctionedBorrowers` to false to
get past it. That converts a refused trade into a potential sanctions breach.

## What to hand a professional

If and when a trigger fires, this is the pack — all of it already exists:

| Item | Path or command |
| --- | --- |
| Rules in force | `policy.json` and its digest (printed by `npm run preflight`) |
| What actually happened | `logs/audit.jsonl` plus sealed legacy files |
| Where the money moved | contract address, owner and operator addresses, transaction hashes from `executed` lines |
| Controls and their evidence | [SECURITY.md](SECURITY.md), `criticality.json` |
| This staging plan | this file |

## Sources

- OFAC, [FAQ 560 — digital currency obligations are the same as fiat](https://ofac.treasury.gov/faqs/560)
- OFAC record-keeping, 31 CFR 501.601 (ten-year retention, effective March 2025)
- IRS, [virtual currency FAQ Q42 — report for the year of the transaction, regardless of amount](https://www.irs.gov/individuals/international-taxpayers/frequently-asked-questions-on-virtual-currency-transactions)
- FATF, [Targeted report on regulatory challenges from DeFi (2026)](https://www.fatf-gafi.org/content/dam/fatf-gafi/reports/targeted-report-decentralised-finance-2026.pdf) — stablecoin issuers retain freeze and burn
- UK OFSI, [Cryptoassets threat assessment (2025)](https://assets.publishing.service.gov.uk/media/687e6362791bb4d8c309a06e/OFSI_Cryptoassets_Threat_Assessment.pdf) — DeFi interactions count as hops
