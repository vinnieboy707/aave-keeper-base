# Money-Handling Standard

This is the standard this repository is held to when it touches money. It is
written from the primary sources — the FCA Handbook, legislation.gov.uk, the
eCFR, the PCI Security Standards Council's own document library — and read on
**7 December 2026**. Every clause number below was taken from the source text on
that date, not from a summary, an article or a previous version of this file.

Two halves, and both are normative:

- **The code** that enforces what can be enforced (`src/ledger.ts`,
  `src/caps.ts`, `src/reconcile.ts`, and the guards in `src/prepared.ts` and
  `src/keeper.ts`).
- **The procedure** that cannot be, stated as procedure rather than dressed up
  as automation.

If this document and the code disagree, one of them is a bug. `npm run verify`
is what keeps the code honest; nothing keeps the document honest except being
read against the tree, which is why every control below names the file and the
function that implements it.

## Scope: whose money this is

The keeper is a **self-custodied liquidation bot**. It runs under one operator's
own key, on one operator's own ETH, against Aave V3 on Base. It borrows inside a
single transaction (a flash loan) and repays inside the same transaction. It
never holds money for anyone else, never takes a deposit, never issues a payment
instrument, and never sees a card number.

The consequence, stated plainly rather than implied:

| Regime | Why it does not apply here |
| --- | --- |
| FCA CASS 7 / CASS 15 | They govern a firm holding **client** money or **client** assets. This system has no client and no client account. |
| PSR 2017 reg 23 / EMRs 2011 reg 20 | They safeguard **relevant funds** held in connection with a payment service. There is no payment service and no payer. |
| 31 CFR 1020.410 / 1022.410 | They impose recordkeeping on banks, MSBs and funds-transfer transmitters. This operator is none of those, and transacts in crypto assets, not in funds transfers of $3,000 or more. |
| PCI DSS 4.0.1 | It protects **account data**: the PAN and sensitive authentication data. No card data exists anywhere in this tree — not in code, not in config, not in a log line. |

**This repository does not claim to be a regulated payment institution, and
nothing here should be read as a compliance claim.** What follows is the
engineering substance of those regimes, adopted voluntarily because it is what
stops a money system from losing money quietly. Where a requirement cannot apply,
the reason is given; where it applies by analogy, the analogy is named; where it
applies and is not enforced, it says **manual**.

The one regime that does apply to the operator is the one that applies to every
taxpayer: records sufficient to account for gains and losses. That is the reason
the retention rules below are not merely good practice here.

## The chart of accounts

`src/ledger.ts` defines four accounts and refuses anything else by construction:

| Account | Meaning |
| --- | --- |
| `keeper:<SYMBOL>` | What the keeper wallet holds of one currency, in that currency's base units |
| `income:liquidation` | Realised profit from liquidation, credited when it arrives |
| `expense:gas` | Gas burned, debited when a transaction is mined |
| `equity:opening` | The counterparty to the single opening entry |

There is deliberately **no `client:` account**. Segregation here is not achieved
by keeping two sets of books; it is achieved by never letting anyone else's money
reach the wallet. A chart of accounts with no client account is the honest
description of a self-custodied keeper, and inventing one would be a control that
looks stronger than the system it describes.

## Requirement 1 — Double entry, and balance before writing

**Clause.** Companies Act 2006 s.386(2)(a)–(c) requires entries to show and
explain the company's transactions and disclose its financial position with
reasonable accuracy at any time; s.386(3)(a) requires day-to-day entries of sums
received and expended, and s.386(3)(b) a record of assets and liabilities. 31 CFR
1022.410(b)(9) requires a system of books that enables an accurate balance sheet
and income statement to be prepared.

The practice that satisfies "accurately at any time" is double entry: every
movement debits one account and credits another by the same amount, so the books
cannot lose value without one side of the entry moving.

**What this tree does.** `assertBalanced()` in `src/ledger.ts` refuses a posting
list unless it has at least two postings, every amount is a positive base-unit
integer, and **debits equal credits in each currency separately**. The last part
matters: equal totals across two different currencies is not balance, and a
checker that summed everything into one number would accept it.

Amounts are decimal strings of base units (wei, 6-decimal USDC units). Floating
point in a ledger is a rounding error with a receipt attached.

The check runs **before** anything is appended. A refused transaction leaves no
line to clean up, which is pinned by a test that asserts the file still has zero
lines after the refusal.

| Enforced in code | Tested | Manual |
| --- | --- | --- |
| `src/ledger.ts` — `assertBalanced`, called by `appendLedger` for every `opening`, `intent` and `outcome` | `tests/ledger.test.ts` (unbalanced rejection, per-currency rejection, zero posting, nothing written) | — |

## Requirement 2 — Intent before movement, outcome after

**Clause.** CASS 7.15.3R requires records to be accurate, complete and kept up to
date, with an **audit trail**; CASS 15.8.3R and 15.8.6R require records that are
accurate and kept up to date; PSR 2017 reg 23(11) requires a record of funds
segregated. 31 CFR 1020.410(a)(1)(i)(A)–(F) requires a funds transfer of $3,000
or more to be recorded with, among other things, the amount, the date of
execution, the instructions and the beneficiary's identifiers — that is, the
record describes the transfer *as instructed*, and 1020.410(a)(4) requires it to
be retrievable.

The engineering reading: an instruction and its result are two different facts,
and a record written only after the outcome cannot distinguish "we planned this"
from "this happened and we wrote a plan to match".

**What this tree does.** Every movement is one `id` with up to three entries:

1. `intent` — written while the transaction is still only proposed. It carries
   the postings the movement is authorised for: the policy profit floor and the
   worst-case gas the bid allows.
2. `outcome` — written after the chain answers. It carries the **transaction
   hash**, the profit the contract reported and the gas the receipt says was
   burned. Only an `outcome` (or an `opening`) posts to a balance.
3. `void` — closes a proposal that produced no transaction (a simulation
   refused, no sender, a broadcast that returned nothing).

Three refusals make the order structural rather than conventional:

- an `outcome` or `void` whose `id` has no `intent` is refused;
- a second `outcome` or `void` for the same `id` is refused;
- an `outcome` without a 32-byte transaction hash is refused.

An `intent` posts nothing. That is deliberate: an estimate that moved the books
would be a forecast masquerading as a fact, and the outcome is the only entry
that knows what actually happened.

A missing receipt is its own case: `status: 'unconfirmed'` records that the
transaction was broadcast and its fate is unknown, posts nothing, and must state
why. `npm run reconcile` is what turns that into a visible difference rather than
a silent hope.

| Enforced in code | Tested | Manual |
| --- | --- | --- |
| `src/ledger.ts` — `appendLedger` (intent/outcome pairing, hash requirement); `src/keeper.ts` — `propose`, `discard`, `broadcast`, `confirm` | `tests/ledger.test.ts` (outcome without intent, double outcome, missing hash, unconfirmed) | The operator's review that every live send appears in the ledger with a hash |

## Requirement 3 — Reconciliation against the chain

**Clause.** CASS 7.15.15R(1)(a) requires an **internal** reconciliation as often
as necessary, and at least daily, of the firm's records with its own records;
CASS 7.15.20R and 7.15.22R require an **external** reconciliation with a third
party at least every month; CASS 7.15.27R requires the comparison to be made
**currency by currency**; CASS 7.15.29R requires discrepancies to be resolved
promptly. The investment-firm regime says the same in CASS 15.8.10R, 15.8.19R (at
least one reconciliation on each day on which a reconciliation is required),
15.8.47R and 15.8.50R–15.8.51R. 31 CFR 1020.410(c)(2) requires a ledger or
statement showing each transaction.

Double entry proves the books are internally consistent. It cannot prove they
describe reality: a movement that never reached the books leaves them perfectly
balanced and perfectly wrong. Only a comparison with an outside source can catch
that, and for this system the outside source is the chain.

**What this tree does.** `npm run reconcile` reads two wallets, because the books
hold two kinds of custody and they are not the same address: the contract's
immutable owner receives every profit, and the keeper's signer pays gas. Native
ETH is read at the signer, every non-zero pool reserve at the owner (plus the
signer, summed per currency, when one key holds both), and the result is compared
with the `keeper:` postings. The split is `custodyAddresses()` in
`src/reconcile.ts`, so the two commands and the tests cannot disagree about it.
The command **exits non-zero** when any currency differs by more than the stated
tolerance. Reconciling only the signer would report every earned profit as
missing; reconciling only the owner would lose the gas wallet.

The tolerance is stated, not implied:

```text
allowed = max(|chain balance| × 10 bps, one millionth of a unit)
```

Ten basis points is 0.1%. The floor is one base unit for a 6-decimal token and
10^12 wei (0.000001 ETH) for an 18-decimal asset, so it is scale-free. It exists
because a wallet is not a ledger — dust arrives, a token rounds — and a reconcile
that always passes because the tolerance is "a bit" is decoration.

Comparison is **per currency**, as CASS 7.15.27R requires. A currency on only one
side is a discrepancy, not a rounding difference: a token the chain holds and the
books have never heard of is exactly the failure the command is for. The one
exemption is the dust floor: an amount inside it is agreement, on either side of
the comparison, because a difference that small is a rounding artefact and not a
missing movement.

| Enforced in code | Tested | Manual |
| --- | --- | --- |
| `src/reconcile.ts` — `compareBooks`, `allowanceFor`, `custodyAddresses`, `httpRpcUrl`; `scripts/reconcile.ts` | `tests/reconcile.test.ts` (tolerance, dust floor, each discrepancy kind, the payee/gas split, ws/wss to https RPC URL and missing URL refusal) | **Manual:** running it. It is not on a timer, and the daily cadence CASS 7.15.15R describes is an operator obligation here, not a cron job in this tree. |

## Requirement 4 — Retention and immutability

**Clause.** CASS 7.15.5R(1) requires records to be retained for **five years**;
CASS 7.13.50R and 7.13.66R repeat it for the client-money records; CASS
15.8.8R(3) sets five years for the investment-firm records; CASS 15.8.9R requires
a record of each reconciliation including its time and date, the action taken and
the outcome. 31 CFR 1020.410(a)(4) requires retention in a form retrievable by the
originator; 1022.410(b)(2) requires daily work records.

An audit trail that can be edited is not an audit trail. The standard's answer is
not "we would never" — it is a structure that makes the edit visible.

**What this tree does.** Both record files are hash-chained. Every line carries
`seq`, `ts`, `prev` (the previous line's hash) and `hash` over all of it:

- `logs/audit.jsonl` — decisions and outcomes, verified by `npm run audit:verify`;
- `state/ledger.jsonl` — the books, verified by `npm run ledger:verify`.

`verifyLedger()` recomputes every digest and returns the **first** broken line, not
a boolean, because "the books are untrustworthy from line 41" is the fact an
operator can act on. Editing a line, deleting one, or reordering two is reported
by line number. Both commands are in `npm run verify`, so a chain broken on a
developer's machine fails the gate before it can reach a host.

**The honest gap.** Immutability inside a file is not retention of the file. Both
`logs/` and `state/` are gitignored — deliberately, they are runtime output and
can contain addresses — so the five-year obligation is met only if the operator
ships copies off the host. That is a **manual** procedure, named in the runbook,
and it is the weakest link in this whole standard. The chain proves nobody edited
the copy you have; it cannot prove the copy still exists.

| Enforced in code | Tested | Manual |
| --- | --- | --- |
| `src/ledger.ts` — `verifyLedger`; `src/policy.ts` — `verifyAuditChain` | `tests/ledger.test.ts` (edited line, deleted line); `npm run audit:verify` | **Manual:** off-host shipment and five-year retention of `logs/` and `state/` |

## Requirement 5 — Segregation of user money from operating funds

**Clause.** CASS 7.13.6R requires client money to be held in a client bank
account, and CASS 7.13.41R the prudent segregation of client money from the
firm's own; PSR 2017 reg 23(5) requires relevant funds to be segregated from all
other funds, reg 23(6) a separate account by the end of the next business day,
reg 23(7)(a)–(b) that the account be designated and used only for safeguarding,
reg 23(8) that no third party has an interest in it, and reg 23(14) that
segregated funds are not available to creditors on insolvency. EMRs 2011 reg
20(1) imposes the safeguarding duty, reg 20(2)/(2A) the choice between the
insurance and the segregation method, and reg 20(6) applies PSR reg 23 with
modifications.

**This requirement does not apply to this keeper, and the reason is structural.**
There is no user money in it. The wallet's ETH pays gas; the tokens that arrive
are the operator's own realised profit. There is nothing to segregate because
there is no second party.

What survives by analogy is the rule that made those clauses exist: **the wallet
that holds value is never the same thing as the account that decides what to
spend it**. Here that separation is between the books (`state/ledger.jsonl`, which
records and cannot send) and the signer (which sends and cannot rewrite the
books). Neither can do the other's job:

- the ledger has no key and no RPC client;
- the keeper's send path never writes a posting directly — it goes through
  `appendLedger`, which refuses anything unbalanced.

Two further separations are enforced in policy rather than in law: flash funding
only (`requireFlashFunding`), so no working capital sits in the hot wallet, and
operator/owner separation (`requireOperatorSeparation`), so the key that signs is
never the key that sets the contract's profit floor.

| Enforced in code | Tested | Manual |
| --- | --- | --- |
| `policy.json` — `requireFlashFunding`, `requireOperatorSeparation`; `src/ledger.ts` has no signing capability by construction | `tests/policy.test.ts`, `npm run check:caps` | **Manual:** keeping the operator and owner keys on separate machines; `npm run keys:check` |

## Requirement 6 — Who may authorise what, at what size

**Clause.** PSR 2017 reg 23(17) requires organisational arrangements to protect
relevant funds against fraud, misuse and negligence. CASS 15.8.9R requires the
record of a reconciliation to state the action taken. Neither regime assumes a
single person; both assume that the answer to "who may do this" is written down.

**The authority matrix for this operator.** The honest version has one human in
it, so there is no second-person control and none is claimed:

| Action | Size | Authority | Enforced? |
| --- | --- | --- | --- |
| A liquidation inside every cap | ≤ `maxDebtToCoverUsd` per send, ≤ `maxDailyRepayUsd` per UTC day | The keeper, autonomously, within `policy.json` | **Code:** `evaluate()` before the send, `checkCaps()` again at the signing boundary |
| A liquidation above a per-transaction cap | > `maxDebtToCoverUsd` or > `maxGasUsd` | The operator, by a code change passing `override: true` — a reviewed diff | **Code:** the type, not a setting. No environment variable, flag or config key produces an override. |
| A liquidation above a daily cap | > `maxDailyRepayUsd` or > `maxDailyGasUsd` | Nobody. Not overridable, by design | **Code:** `checkCaps` ignores the override for daily caps; `npm run check:caps` proves it |
| Changing a limit | Any | The operator, in `policy.json`, with a test — never in prose | **Code:** `loadPolicy` refuses a malformed or inconsistent file; `npm run check:controls` requires every key to be automated |
| Sweeping profit out | Any non-zero reserve | The operator, with `--confirm` | **Code:** `npm run sweep` sends nothing without it |
| Deploying or upgrading the contract | Any | The operator, with the cold owner key, after `npm run verify` | **Code:** the deploy gate refuses a signer that is not the owner |

**What "at the signing boundary" means for gas.** The per-trade and daily gas caps
are checked against the bid that will be signed — `maxFeePerGas` over the whole
`GAS_LIMIT` — not against the gas quote that selected the opportunity. The quote
is cached for fifteen seconds and excludes the tip a competitive bid may add, so
checking it alone let a trade pass the $25 cap that was in force at the time while
signing several times that in worst case (`maxGasUsd` is `60` today; the defect was
the unit, not the number). `bidFor` and `broadcast` in `src/keeper.ts` both call `checkCaps` with
`bid.worstCaseGasUsd`, and the pre-signed path re-checks at broadcast because the
day's counter can move between signing and the crossing.

The override is deliberately awkward. A setting you can flip at 3 a.m. is not an
authorisation control; a diff that has to be written, reviewed and merged is.
The daily caps have no override at all, because a limit that survives a runaway
loop is the only limit that matters.

| Enforced in code | Tested | Manual |
| --- | --- | --- |
| `src/caps.ts` — `checkCaps`, `requireCaps`, `authorizedLiquidation`; `src/prepared.ts` — the `AuthorizedLiquidation` parameter; `src/keeper.ts` — `checkCaps` on `bid.worstCaseGasUsd` in `bidFor` and `broadcast` | `tests/caps.test.ts`; `npm run check:caps` | **Manual:** the review of any diff that passes `override: true`, and the separation of the two keys |

## Requirement 7 — What happens on a mismatch

**Clause.** CASS 7.15.29R requires a discrepancy to be resolved promptly, and CASS
15.8.50R–15.8.51R require discrepancies to be investigated and, where they cannot
be resolved, treated as a shortfall; PSR 2017 reg 23(14) makes an unresolved
shortfall the operator's problem on insolvency.

**The procedure, which the code does not attempt to automate:**

1. **Stop.** Do not run another send until the difference is understood. A
   reconcile failure means the books are wrong about the wallet, and every
   subsequent decision is derived from the books.
2. **Do not edit the ledger.** It is append-only evidence. Editing it to make the
   command pass destroys the only proof of what went wrong, and `verifyLedger`
   will report the line you touched.
3. **Locate the movement.** Three cases, and they are distinguishable:
   an `intent` with no `outcome` (a send whose result was never recorded), an
   `outcome` with `status: 'unconfirmed'`, or a chain balance with no entry at all
   (a transfer in or out that the keeper did not make).
4. **Add the missing entry**, balanced, with a `ref` naming the transaction hash
   and the block. A correction is a new entry; history is not rewritten.
5. **Reconcile again** and keep the output.
6. **Record it** in [INCIDENTS.md](INCIDENTS.md), with the numbers, the cause and
   the guard that would have caught it.

**Code behaviour on a mismatch:** `npm run reconcile` exits non-zero, prints each
discrepancy with its currency, direction and the tolerance it exceeded, and tells
the operator not to edit the ledger. It does not halt the keeper; that is the
operator's decision, and the kill switch (`STOP`) is the mechanism.

| Enforced in code | Tested | Manual |
| --- | --- | --- |
| `scripts/reconcile.ts` — non-zero exit and the instruction not to edit | `tests/reconcile.test.ts` | **Manual:** every step from 1 to 6 |

## Requirement 8 — Recording an incident

**Clause.** PSR 2017 reg 23(17) (organisational arrangements against fraud,
misuse and negligence); CASS 15.8.9R (each reconciliation's date, action and
outcome); 31 CFR 1022.410(b)(2) (daily work records).

**What this tree does.** `docs/INCIDENTS.md` is the register: every defect found in
production or by a gate, its cause, its fix and its guard. A money-handling event
is recorded there even when it was caught by a test, because the test is the
evidence and the register is the memory. The `logs/audit.jsonl` chain carries the
machine record — `start`, `candidate`, `skip`, `send`, `sent`, `executed`,
`payout`, `stale-bid`, `failure`, `halted`, `kill-switch`, `stop` — and the ledger
carries the accounting record. The incident
entry is what connects the two to a decision a person made.

| Enforced in code | Tested | Manual |
| --- | --- | --- |
| `docs-check` requires the file to exist and be linked; `appendAudit` writes the machine record | `npm run audit:verify` | **Manual:** writing the entry, and writing it while the facts are fresh |

## Card data: PCI DSS 4.0.1

PCI DSS v4.0.1 (June 2024, PCI Security Standards Council) is listed here to show
the applicability decision was made deliberately, not skipped. **No requirement of
it applies to this system, because no account data is ever present.** The clauses
that would matter if card data ever appeared:

| Clause (v4.0.1) | What it requires | Why it cannot apply |
| --- | --- | --- |
| 3.2.1 | Account data storage limited to what is required, with a documented retention period and secure disposal (tests 3.2.1.a–b) | Nothing in this tree accepts, stores or forwards a PAN |
| 3.3.1 | Sensitive authentication data is not stored after authorisation, even if encrypted | No card is ever authorised here |
| 3.5.1 | PAN rendered unreadable wherever it is stored | There is no PAN to render |
| 4.2.1 | Strong cryptography protecting the PAN during transmission over open, public networks | No PAN is transmitted; RPC and the chain carry addresses and amounts |
| 10.2.1 | Audit logs are enabled and active for all system components and cardholder data | The equivalent obligation is met by `logs/audit.jsonl`, but on the basis of CASS 7.15.3R, not PCI |
| 10.5.1 | Audit log history retained for at least 12 months, with the most recent three immediately available | This tree retains for five years by the CASS analogy, which exceeds the PCI floor — but the retention itself is manual, as Requirement 4 says |

The moment anything here started handling card data, this section would be wrong
and the tree would be out of scope for its own standard. It is written down so
that change would be visible in a diff.

## What is real now, and what is not

| Control | State |
| --- | --- |
| Double entry, refused before writing | **Real.** `src/ledger.ts`, tested |
| Intent before send, outcome after with the hash | **Real.** `src/keeper.ts`, tested |
| Per-transaction and per-day caps at the signing boundary | **Real.** `src/caps.ts`, `src/prepared.ts`, tested and checked in `verify` |
| An over-cap transaction cannot be signed without the explicit flag | **Real.** The type of `signLiquidation`'s third parameter; `npm run check:caps` proves the refusal and the flag |
| Hash-chained, append-only records for both books and decisions | **Real.** `verifyLedger`, `verifyAuditChain`, both in `verify` |
| Reconciliation against live Base balances, failing beyond tolerance | **Real command**, manual cadence. `npm run reconcile` |
| Opening the books against the real balance | **Real command**, run once. `npm run ledger:open` |
| Daily reconciliation | **Manual.** CASS 7.15.15R sets the cadence; nothing in this tree schedules it |
| Five-year retention | **Manual.** Depends on shipping `logs/` and `state/` off the host |
| Second-person authorisation of a large trade | **Does not exist.** One operator, and the standard says so rather than implying otherwise |
| Segregation of client money | **Not applicable.** There is no client money; the wallet is the operator's own |

## What a crypto keeper usually gets wrong

Five things, each of which is the point of a clause above.

1. **It reconciles nothing.** The common keeper logs sends and trusts its own
   daily counter. There is no comparison with the chain, so a transfer out, a
   direct-mode send that never posted, or a payout that arrived in the wrong
   asset is invisible until the operator looks at the wallet. CASS 7.15.15R and
   7.15.29R exist because internal records agreeing with internal records proves
   only that the bookkeeping is consistent, not that it is true.

2. **It records the outcome and calls it the plan.** Writing "liquidated X for Y"
   after the receipt cannot distinguish an authorised trade from an
   unauthorised one, and it is the failure mode 31 CFR 1020.410(a)(1) is written
   against: the record must describe the instruction. An intent written before
   the signature is the difference between an audit trail and a narrative.

3. **It has caps in the wrong place.** Caps checked where an opportunity is
   chosen do not constrain the transaction that is built. A pre-signed payload is
   built from one read and broadcast against another; a script bypasses the
   chooser entirely. `authorizedLiquidation` is the only constructor of the value
   `signLiquidation` accepts, so the cap runs where the calldata is made — the
   same reason PSR 2017 reg 23(17) is about *arrangements* rather than good
   intentions.

4. **It lets the ledger be edited "just to fix the number".** A mutable ledger is a
   spreadsheet with extra steps. Append-only plus a hash chain makes the edit
   visible, which is what CASS 7.15.3R's audit trail means in practice, and what
   makes the five-year retention in 7.15.5R(1) worth anything.

5. **It overrides its own limits in a config file.** An override that is a setting
   is a limit that does not exist. Here the per-transaction override is a code
   change and the daily caps have none, so the only limit that survives a runaway
   loop is the one no flag can lift.

## Sources, and the date they were read

All read **7 December 2026**.

| Source | Clauses used |
| --- | --- |
| FCA Handbook, CASS 7.13 (client money: segregation) | 7.13.6R, 7.13.41R, 7.13.50R, 7.13.66R |
| FCA Handbook, CASS 7.15 (records, accounts and reconciliation) | 7.15.2R, 7.15.3R, 7.15.5R(1), 7.15.15R(1)(a), 7.15.20R, 7.15.22R, 7.15.27R, 7.15.29R |
| FCA Handbook, CASS 15.8 (records, accounts and reconciliation for investment firms) | 15.8.3R, 15.8.6R, 15.8.8R(3), 15.8.9R, 15.8.10R, 15.8.19R, 15.8.47R, 15.8.50R, 15.8.51R |
| Payment Services Regulations 2017 (SI 2017/752), reg 23 | 23(1), 23(5), 23(6), 23(7)(a)–(b), 23(8), 23(11), 23(14), 23(17) |
| Electronic Money Regulations 2011 (SI 2011/99), reg 20 | 20(1), 20(2)/(2A), 20(4), 20(6) |
| 31 CFR 1020.410 (records for funds transfers) | (a) threshold, (a)(1)(i)(A)–(F), (a)(4), (c)(2) |
| 31 CFR 1022.410 (records to be made and retained by MSBs) | (a)(1), (b)(2), (b)(3), (b)(9) |
| Companies Act 2006, s.386 (duty to keep accounting records) | 386(2)(a)–(c), 386(3)(a), 386(3)(b) |
| PCI DSS v4.0.1, June 2024 (PCI Security Standards Council) | 3.2.1, 3.3.1, 3.5.1, 4.2.1, 10.2.1, 10.5.1 — recorded as not applicable |

The PCI DSS v4.0.1 PDF (June 2024) was read from the Council's document library. The wording of 3.2.1, 10.2.1 and 10.5.1 above is taken from the requirement text; 3.3.1, 3.5.1 and 4.2.1 were read at requirement level from the same version's control list. No PCI requirement is claimed as satisfied or partially satisfied anywhere in this tree, because none applies on its face. A keeper that started taking card payments would need a separate assessment, not an edit to this table.

## Where this is enforced

Every control above has a row in [CONTROLS.md](CONTROLS.md), generated from
`controls.json`, with the anchor in the code that implements it and the test or
gate that proves it. `npm run check:controls` fails if an anchor no longer exists,
if a control claims a test that does not import the module it names, or if a
`policy.json` key is automated by nothing.

The operator procedure that goes with this standard — opening the books, the
reconciliation cadence, what to do on a mismatch — is in
[RUNBOOK.md](RUNBOOK.md). The limits themselves are in [POLICY.md](POLICY.md).
