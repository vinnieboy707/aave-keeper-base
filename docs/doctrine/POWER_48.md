# The 48 Laws of Power — lawful operating doctrine

Added 2026-12-31 on Chenzo's direction. The law names are Robert Greene's; the
rules below are this repository's own wording for lawful business strategy in
software, trading, negotiation, sales and property.

This file is a policy document. `tests/power48.test.ts` fails when any of the 48
entries loses its rule, guardrail, application or check, or when this file stops
being cited by the shared vocabulary and the policy gate.

## The lawful boundary

The boundary sits above every law below. It wins over any reading of a law.

1. **No deception of counterparties.** Material facts are disclosed. A trade, a
   sale, a loan, a grant or a job application never rests on a false statement
   or a concealed conflict.
2. **No breaking contracts, securities law or tax law.** Caps, terms of service,
   licenses, sanctions, record-keeping and tax rules are obeyed in full.
3. **No fake claims to buyers, lenders, grantors or employers.** Every number
   carries what it measures, `n`, `window`, `source`, `bound` and a read time.
   A failed read is reported as FAILED, never as zero or as success.
4. **No harming third parties.** No sabotage, no abuse of a weakness, no
   impersonation, no coercion, no market manipulation, no use of another
   person's data or funds without authority.
5. **No unlawful concealment.** "Conceal intentions" means keys, strategy and
   unexecuted trade intent stay private. It never means lying when asked a
   material question or hiding a duty to disclose.
6. **When a rule breaks the boundary, refuse.** Refusing out loud is correct.
   Log the refusal, name the reason, and stop.

## The 48 laws, mapped

### Law 1 — Never outshine the master
- **Lawful rule:** Respect the protocol, the lender, the venue and the market. Trade inside their rules and the policy caps, not around them.
- **Guardrail:** A clever route that needs a rule bent is not a win. Do not outwit Aave, a borrower or a regulator.
- **Applies here:** `policy.json` and `evaluate()` in `src/policy.ts`; the enforcement order in `docs/POLICY.md`; the health-factor band.
- **Checked by:** `tests/power48.test.ts`; `tests/policy.test.ts`.

### Law 2 — Never put too much trust in friends; learn how to use enemies
- **Lawful rule:** Verify, do not trust. Adversarial review and red tests are cheaper than a friend's reassurance.
- **Guardrail:** "Use enemies" means use hostile review and outside checks. It never means attacking a person.
- **Applies here:** `tests-red/`, `scripts/mutation-check.mjs`, the "Not covered" list in `docs/SECURITY.md`, immutable owner and revocable operator.
- **Checked by:** `tests/power48.test.ts`; `npm run test:red`; `npm run test:mutation`.

### Law 3 — Conceal your intentions
- **Lawful rule:** Keep keys, strategy and unexecuted trade intent private. Sign only when the policy gate passes and the calldata is ready.
- **Guardrail:** Privacy is not deception. Disclose material facts to counterparties, lenders, grantors and authorities when the law or contract requires it.
- **Applies here:** `src/prepared.ts` (pre-signed call held off the tick path), `src/alerts.ts` redaction, `docs/KEYS.md`; never print a key or secret to a log.
- **Checked by:** `tests/power48.test.ts`; `tests/prepared.test.ts`; `tests/alerts.test.ts`.

### Law 4 — Always say less than necessary
- **Lawful rule:** Keep the public surface small. Docs and logs state only what a source proves, with its read time.
- **Guardrail:** Do not over-promise returns, timelines or grant outcomes. Silence never hides a loss or a failed check.
- **Applies here:** `docs/READINESS.md` (open items named), `docs/STRICT.md`, `docs/GLOSSARY.md` section 4; the dashboard shows declared facts separately from live reads.
- **Checked by:** `tests/power48.test.ts`; `tests/dashboard.test.ts`.

### Law 5 — So much depends on reputation; guard it with your life
- **Lawful rule:** Keep every claim true and every promise kept. A payout is reported only after the receipt and the owner's balance confirm it.
- **Guardrail:** Never buy attention with an inflated number, a fake testimonial or a hidden loss.
- **Applies here:** `src/payout.ts` (`verifyPayout`), hash-chained `logs/audit.jsonl` in `src/policy.ts`, `docs/COMPLIANCE.md` records.
- **Checked by:** `tests/power48.test.ts`; `tests/payout.test.ts`; `tests/audit-chain.test.ts`; `npm run audit:verify`.

### Law 6 — Court attention at all costs
- **Lawful rule:** Make real work easy to find: honest docs, a public dashboard, a working checkout page and a clear repo.
- **Guardrail:** No spam, no astroturfing, no fake urgency, no purchased praise.
- **Applies here:** `docs/dashboard/index.html`; the live Chronos command center; `docs/INDEX.md`; honest `README.md` status lines.
- **Checked by:** `tests/power48.test.ts`; `tests/dashboard.test.ts`; `npm run check:layout`.

### Law 7 — Get others to do the work for you, but always take the credit
- **Lawful rule:** Let agents, scripts and CI gates do the repeating work. Take ownership of the result and give credit accurately.
- **Guardrail:** Do not claim another person's work, a vendor's proof or a simulation as your own live result.
- **Applies here:** `scripts/` gates, `criticality.json`, `docs/CONTROLS.md`; each proof carries its command and output.
- **Checked by:** `tests/power48.test.ts`; `npm run check:controls`; `npm run check:criticality`.

### Law 8 — Make other people come to you; use bait if necessary
- **Lawful rule:** Offer real value that is easy to try: a free tier, clear docs, a sample route, a published checkout.
- **Guardrail:** No bait-and-switch, no hidden charge, no locked-in trap. The price and the exit are clear before payment.
- **Applies here:** `chronos-api-product` checkout and capability registry; the dashboard's funding options; `docs/POLICY.md` fee statements.
- **Checked by:** `tests/power48.test.ts`; `tests/dashboard.test.ts`.

### Law 9 — Win through your actions, never through argument
- **Lawful rule:** Prove with receipts, chain reads, tests and runnable scripts. Stop arguing when a command can settle it.
- **Guardrail:** A test that cannot fail proves nothing. Do not present a plan or a quote as a result.
- **Applies here:** `npm run verify`, `npm run ready`, `src/records.ts` export; the `definition of done` in `docs/READINESS.md`.
- **Checked by:** `tests/power48.test.ts`; `tests/records-export.test.ts`; `npm run audit:verify`.

### Law 10 — Infection: avoid the unhappy and the unlucky
- **Lawful rule:** Screen counterparties and venues for real risk: sanctions, poisoned addresses, dead routes, failing relays, unmaintained repos.
- **Guardrail:** Risk screening is about conduct and data, never about a protected class, a personal dislike or a rumor.
- **Applies here:** `src/sanctions.ts` fail-closed OFAC screen; `data/sanctions.txt`; `scripts/keys-check.ts`; the vault/relay status reads.
- **Checked by:** `tests/power48.test.ts`; `tests/sanctions.test.ts`; `npm run check:config`.

### Law 11 — Learn to keep people dependent on you
- **Lawful rule:** Earn repeat business by being reliable and worth the price. Dependence must come from delivered value.
- **Guardrail:** No hostage tactics, no data lock-in, no breaking a customer's exit. Customers keep their keys and their data.
- **Applies here:** the paid API product and its checkout; the owner/operator design lets the owner revoke and rotate; `docs/COMPLIANCE.md`.
- **Checked by:** `tests/power48.test.ts`; `tests/dashboard.test.ts`.

### Law 12 — Use selective honesty and generosity to disarm your victim
- **Lawful rule:** Be candid early and give real value first: free diagnostics, clear limits, full disclosure of material facts.
- **Guardrail:** Honesty is never a trick. "Selective" cannot mean omitting a material fact. There is no victim in a lawful sale.
- **Applies here:** `docs/COMPLIANCE.md` open gaps; `docs/SECURITY.md` "Not covered"; `docs/READINESS.md` open items; `docs/dashboard/declared.json`.
- **Checked by:** `tests/power48.test.ts`; `tests/dashboard.test.ts`.

### Law 13 — When asking for help, appeal to self-interest, not to mercy
- **Lawful rule:** Frame a request in the counterparty's interest, using true numbers and a real outcome: a grant funder's mission, a lender's terms, an employer's problem.
- **Guardrail:** No emotional pressure, no invented urgency, no false promises about what the funder or employer gets.
- **Applies here:** the grant and job rows in `docs/dashboard/declared.json`; the product description in `chronos-api-product/README.md`; `docs/dashboard/index.html`.
- **Checked by:** `tests/power48.test.ts`; `tests/dashboard.test.ts`.

### Law 14 — Pose as a friend, work as a spy
- **Lawful rule:** Do lawful diligence: read the public record, the contract, the docs and the counterparty's stated needs before you commit.
- **Guardrail:** Never impersonate, never misstate who you are, never misrepresent a connection to get information.
- **Applies here:** `docs/COMPLIANCE.md` "What to hand a professional"; reading chain state in `src/market.ts`; `scripts/live-analysis.ts`; the dashboard's named sources.
- **Checked by:** `tests/power48.test.ts`; `tests/market.test.ts`.

### Law 15 — Crush your enemy totally
- **Lawful rule:** Close a risk completely: remove the root cause, revoke the exposed key, seal the old log, fix the failing gate and prove the fix.
- **Guardrail:** The enemy is a defect or a risk, never a person. No sabotage, no retaliation, no collateral harm.
- **Applies here:** `docs/INCIDENTS.md`; `scripts/audit-seal.ts`; operator revocation in `contracts/FlashLiquidator.sol`; `docs/COMPLIANCE.md` "Permanent controls".
- **Checked by:** `tests/power48.test.ts`; `tests/audit-chain.test.ts`; `npm run check:security`.

### Law 16 — Use absence to increase respect and honor
- **Lawful rule:** Keep a low public profile and let the work speak. Do not disclose position size, strategy or unexecuted intent.
- **Guardrail:** No manufactured scarcity, no ghosting a customer or counterparty, no vanishing act on an obligation.
- **Applies here:** `docs/KEYS.md`; `docs/POLICY.md` pre-signed sends; alert payloads that redact secrets (`src/alerts.ts`).
- **Checked by:** `tests/power48.test.ts`; `tests/alerts.test.ts`; `tests/prepared.test.ts`.

### Law 17 — Keep others in suspended terror; cultivate unpredictability
- **Lawful rule:** Randomize what is safe to randomize: poll jitter, retry jitter, patrol timing and pre-signed TTL. Never give a rival a fixed pattern to camp on.
- **Guardrail:** Unpredictability is defence, not intimidation. No threats, no manipulation of a counterparty, no harm.
- **Applies here:** `src/gas-bid.ts` bounded escalation; `src/prepared.ts` short TTL; `scripts/strict-check.mjs` and retry backoff.
- **Checked by:** `tests/power48.test.ts`; `tests/gas-bid.test.ts`; `tests/prepared.test.ts`.

### Law 18 — Do not build fortresses; isolation is dangerous
- **Lawful rule:** Do not depend on one channel. Use multiple RPC endpoints, more than one alert channel, more than one venue or route, and more than one income path.
- **Guardrail:** Redundancy never means a second unguarded key or a bypass of policy. Every channel obeys the same gate.
- **Applies here:** `RPC_URL` failover in `src/chain.ts`; `src/alerts.ts` validated channels; the dashboard's project list; `chronos` venue coverage.
- **Checked by:** `tests/power48.test.ts`; `tests/alerts.test.ts`; `tests/dashboard.test.ts`.

### Law 19 — Know who you are dealing with; do not offend the wrong person
- **Lawful rule:** Verify the address, the chain, the contract, the counterparty and the signer before any commitment. Check EIP-55 checksums and chain id.
- **Guardrail:** No insults, no public accusations without evidence. Verification is not permission to harass.
- **Applies here:** `src/sanctions.ts`; `scripts/deploy.ts` (owner is the signer, chain 8453); `src/signer.ts` operator match; `docs/KEYS.md`.
- **Checked by:** `tests/power48.test.ts`; `tests/signer.test.ts`; `tests/sanctions.test.ts`.

### Law 20 — Do not commit to anyone
- **Lawful rule:** Keep optionality: multiple RPCs, multiple venues, no lock-in, no exclusivity you cannot exit. Commit only where a contract requires it, then honour it in full.
- **Guardrail:** Optionality is not a licence to break a standing contract, a grant condition or a customer promise.
- **Applies here:** multi-chain reads in `src/multichain.ts`; venue coverage in `chronos-console`; `docs/COMPLIANCE.md` deferred business layer.
- **Checked by:** `tests/power48.test.ts`; `tests/multichain.test.ts`.

### Law 21 — Play a sucker to catch a sucker; seem dumber than your mark
- **Lawful rule:** Listen more than you talk. Ask basic questions, read the docs, and let the other side reveal their facts before you price or sign.
- **Guardrail:** Never pretend to be ignorant to trick a counterparty, never act incompetent to avoid an obligation, never bait a person.
- **Applies here:** the pause before a deploy in `docs/RUNBOOK.md`; `docs/dashboard/index.html` showing "not recorded" instead of a guessed value.
- **Checked by:** `tests/power48.test.ts`; `tests/dashboard.test.ts`.

### Law 22 — Use the surrender tactic: transform weakness into power
- **Lawful rule:** Cut a losing position early, pause the keeper, cancel a bad order and record the loss. A small stopped loss protects the capital to fight again.
- **Guardrail:** Surrender is a trade decision, not an excuse to hide a loss or skip an obligation to a counterparty.
- **Applies here:** `STOP` kill switch and `halted` state in `src/policy.ts`; `maxConsecutiveFailures`; the GO / NO-GO document pattern in `docs/MAINNET-GO-NO-GO.md` (remote repo).
- **Checked by:** `tests/power48.test.ts`; `tests/policy.test.ts`; `tests/fatal.test.ts`.

### Law 23 — Concentrate your forces
- **Lawful rule:** Concentrate effort where the measured edge pays: one strategy per keeper, one best route per trade, one next action at the top of the dashboard.
- **Guardrail:** Concentration never justifies exceeding a cap, correlating all capital in one venue, or ignoring another live risk.
- **Applies here:** `src/gas-bid.ts` profit floor; `src/market.ts` best pair; `docs/dashboard/index.html` single next action; `policy.json` per-trade caps.
- **Checked by:** `tests/power48.test.ts`; `tests/gas-bid.test.ts`; `tests/dashboard.test.ts`.

### Law 24 — Play the perfect courtier
- **Lawful rule:** Learn and follow the conventions of each venue and protocol: ABI shapes, EIP-1559 fields, token decimals, EIP-55 checksums, the lender's own docs.
- **Guardrail:** Convention is not flattery or politics. Do not bend a venue's rules through a personal connection.
- **Applies here:** `src/abi.ts`; `src/config.ts` units; `src/flash.ts` path encoding; `docs/GLOSSARY.md` venue terms.
- **Checked by:** `tests/power48.test.ts`; `tests/flash.test.ts`; `tests/config-private-key.test.ts`.

### Law 25 — Re-create yourself
- **Lawful rule:** Rebuild from a clean tree when the old one is compromised or stale. Rotate roles and keys with `setOperator`, reseal logs, version migrations.
- **Guardrail:** Re-creation never erases evidence. Do not rewrite history or delete an audit trail.
- **Applies here:** `scripts/audit-seal.ts`; `setOperator` in `contracts/FlashLiquidator.sol`; `docs/KEYS.md` rotation; `docs/INCIDENTS.md`.
- **Checked by:** `tests/power48.test.ts`; `tests/audit-chain.test.ts`; `tests/signer.test.ts`.

### Law 26 — Keep your hands clean
- **Lawful rule:** Separate duties: the hot operator can start a liquidation, the cold owner receives profit and can pause or revoke. No pooled third-party funds.
- **Guardrail:** No touching client money without the license and the written opinion; no self-dealing hidden from the record.
- **Applies here:** `contracts/FlashLiquidator.sol` immutable owner / revocable operator; `src/signer.ts`; `docs/COMPLIANCE.md` "Permanent controls".
- **Checked by:** `tests/power48.test.ts`; `tests/signer.test.ts`; `tests/compliance.test.ts`; `tests/policy.test.ts`.

### Law 27 — Play on people's need to believe to create a cultlike following
- **Lawful rule:** Give people evidence they can check: receipts, open tests, a live dashboard, a named source for every row. Trust is earned on facts.
- **Guardrail:** Do not build a cult, a hype loop or a fake following. Never exploit belief or sell a fantasy return.
- **Applies here:** `docs/SECURITY.md` evidence matrix; `docs/CONTROLS.md`; `docs/dashboard/index.html` source column; `docs/GLOSSARY.md` section 4.
- **Checked by:** `tests/power48.test.ts`; `tests/dashboard.test.ts`; `npm run check:controls`.

### Law 28 — Enter action with boldness
- **Lawful rule:** When the policy gate passes and the quotes are fresh, act at once and without hedging. A hesitant send loses the block.
- **Guardrail:** Boldness lives inside the caps, the profit floor and the simulation. Outside them, the answer is a refusal, not a bigger bet.
- **Applies here:** `src/execute.ts`; `src/prepared.ts`; `src/gas-bid.ts`; `docs/POLICY.md` pre-signed sends.
- **Checked by:** `tests/power48.test.ts`; `tests/execute.test.ts`; `tests/prepared.test.ts`.

### Law 29 — Plan all the way to the end
- **Lawful rule:** Write the endgame before starting: the definition of done, the exit, the stop, the payout path and the repair path.
- **Guardrail:** No plan that depends on a hope, a hidden assumption or a party who has not agreed.
- **Applies here:** `docs/READINESS.md` definition of done and road; `policy.json` `requirePayoutVerification`; the on-chain `minProfit` guard; the dashboard's next actions.
- **Checked by:** `tests/power48.test.ts`; `tests/compliance.test.ts`; `tests/execute.test.ts`.

### Law 30 — Make your accomplishments seem effortless
- **Lawful rule:** Do the hard checks off the hot path: pre-arm the signature, precompute the route, pre-write the runbook. Show the result with its evidence.
- **Guardrail:** Never fake ease, never hide the work or the cost, never present a rehearsal as a live result.
- **Applies here:** `src/prepared.ts` arming band; `src/keeper.ts` hot watchlist; `src/oracle-feed.ts` fast path; `docs/READINESS.md` proof column.
- **Checked by:** `tests/power48.test.ts`; `tests/prepared.test.ts`; `tests/oracle-feed.test.ts`.

### Law 31 — Control the options: get others to play with the cards you deal
- **Lawful rule:** Design the choice set: default-deny allowlists, caps, route selection among measured options, a dashboard that gives one next action and clear alternatives.
- **Guardrail:** Do not remove a counterparty's real options with fine print, hidden fees or a fake menu. Deal fair cards.
- **Applies here:** `policy.json` `allowedDebtAssets`, `allowedCollateralAssets`, `requireFlashFunding`; `src/market.ts` best pair; `docs/dashboard/index.html` funding options.
- **Checked by:** `tests/power48.test.ts`; `tests/policy.test.ts`; `tests/market.test.ts`.

### Law 32 — Play to people's fantasies
- **Lawful rule:** Sell a real outcome at a real price with a clear path: a working API at its listed price, an honest grant proposal, a true property record.
- **Guardrail:** No fantasy returns, no inflated projections, no impossible guarantee to a buyer, lender, grantor or employer.
- **Applies here:** `docs/dashboard/declared.json` (API price marked declared, not verified in code); `chronos-api-product/README.md`; `docs/COMPLIANCE.md` (no return claims).
- **Checked by:** `tests/power48.test.ts`; `tests/dashboard.test.ts`.

### Law 33 — Discover each man's thumbscrew
- **Lawful rule:** Understand what each stakeholder needs and fears: what a borrower owes, what a lender charges, what a funder funds, what a customer pays to solve.
- **Guardrail:** Never turn a weakness, a fear or personal information into leverage, pressure or harm.
- **Applies here:** `src/market.ts` health factor and bonus reads; `src/borrowers.ts` borrower index; the `n`, `window`, `source` rules in `docs/GLOSSARY.md`.
- **Checked by:** `tests/power48.test.ts`; `tests/market.test.ts`; `tests/audit-chain.test.ts`.

### Law 34 — Be royal in your own fashion: act like a king to be treated like one
- **Lawful rule:** Set fair terms and keep them. Price the product honestly, state the terms plainly, and do not beg for a deal you cannot afford.
- **Guardrail:** Dignity is not arrogance. No misleading prestige claims, no fake credentials, no pressuring a counterparty.
- **Applies here:** `docs/COMPLIANCE.md` deferred business layer; `chronos-api-product` price and checkout; job and grant rows in `docs/dashboard/declared.json`.
- **Checked by:** `tests/power48.test.ts`; `tests/dashboard.test.ts`.

### Law 35 — Master the art of timing
- **Lawful rule:** Ship before the deadline, bid inside the reachable block, wait when gas is above the ceiling, and act when the window opens.
- **Guardrail:** No artificial deadline pressure on a counterparty, no last-second miss on a real filing, no trading on a stale quote.
- **Applies here:** `src/gas-bid.ts` fresh base fee; `src/prepared.ts` TTL; `docs/dashboard/index.html` NLnet due date; the `first action` on the dashboard.
- **Checked by:** `tests/power48.test.ts`; `tests/gas-bid.test.ts`; `tests/dashboard.test.ts`.

### Law 36 — Disdain things you cannot have: ignoring them is the best revenge
- **Lawful rule:** Drop what is gone: a missed trade, a dead route, a sunk repo. Spend effort only on what the live state says is reachable.
- **Guardrail:** Detachment is not spite. No revenge trading, no vendetta, no stalking a competitor or a rival.
- **Applies here:** `src/outcomes.ts` lost-race accounting; `src/policy.ts` breaker and halt; the dashboard's "not built" and "unwatched" states.
- **Checked by:** `tests/power48.test.ts`; `tests/outcomes.test.ts`; `tests/dashboard.test.ts`.

### Law 37 — Create compelling spectacles
- **Lawful rule:** Make the real evidence visible: a dashboard on the phone, an audit trail, a chain read, a test count with its command.
- **Guardrail:** Never stage a fake proof, a paper profit or a demo that skips the live check.
- **Applies here:** `docs/dashboard/index.html`; the Chronos command center (`chronos-docs/app/`); `docs/CONTROLS.md`; `docs/READINESS.md`.
- **Checked by:** `tests/power48.test.ts`; `tests/dashboard.test.ts`; `tests/records-export.test.ts`.

### Law 38 — Think as you like but behave like others
- **Lawful rule:** Innovate inside the standard: use standard ABIs, checksums, EIP-1559 fees and the venue's own entry point; keep the unconventional strategy behind a standard interface.
- **Guardrail:** Fitting in never means hiding who you are, colluding or disguising a transaction to deceive.
- **Applies here:** `src/abi.ts`; `src/chain.ts`; `src/gas-bid.ts`; `src/flash.ts`; `docs/GLOSSARY.md` execution terms.
- **Checked by:** `tests/power48.test.ts`; `tests/gas-bid.test.ts`; `tests/flash.test.ts`.

### Law 39 — Stir up waters to catch fish
- **Lawful rule:** Test the market and the counterparties with small, honest probes: a dry run, a shadow test, a tiny quote, a public listing.
- **Guardrail:** No market manipulation, no wash trading, no baited offers, no provoking a rival or a regulator.
- **Applies here:** `DRY_RUN` gate in `src/config.ts`; `npm run once`; the Chronos shadow mode; `src/live-analysis.ts` (read-only).
- **Checked by:** `tests/power48.test.ts`; `tests/config-private-key.test.ts`; `tests/dashboard.test.ts`.

### Law 40 — Despise the free lunch
- **Lawful rule:** Price the whole cost: flash fee, gas, slippage, failed sends, time, taxes and the strings on a grant or free tier. Nothing is free.
- **Guardrail:** Never treat grant money, a free API or a no-fee promo as profit. Read the terms; do not hide a cost from a buyer or funder.
- **Applies here:** `policy.json` `maxFlashFeeBps`, `maxGasUsd`, `minNetProfitUsd`; `src/gas-bid.ts`; `docs/POLICY.md` "What the floor buys"; grant rows in the dashboard.
- **Checked by:** `tests/power48.test.ts`; `tests/gas-bid.test.ts`; `tests/payout.test.ts`.

### Law 41 — Avoid stepping into a great man's shoes
- **Lawful rule:** Build your own measured edge from your own reads. Copy a pattern, not a person's identity or a rival's claimed profit.
- **Guardrail:** No impersonation, no cloned brand, no copying private code or credentials, no claims of being someone else.
- **Applies here:** `chronos-console-v2` clean copy under the same owner; `docs/dashboard/index.html` naming its source per row; `src/records.ts` own-receipt accounting.
- **Checked by:** `tests/power48.test.ts`; `tests/dashboard.test.ts`; `tests/records-export.test.ts`.

### Law 42 — Strike the shepherd and the sheep will scatter
- **Lawful rule:** Fix the root cause and the single point of failure: one key, one RPC, one machine, one alert channel, one untested gate.
- **Guardrail:** Target a dependency or a defect, never a person or a third party's system. No DoS, no sabotage, no interference.
- **Applies here:** `docs/INCIDENTS.md`; `docs/SECURITY.md` "Not covered" single point list; `RPC_URL` failover; owner/operator split; `docs/READINESS.md` road.
- **Checked by:** `tests/power48.test.ts`; `tests/signer.test.ts`; `tests/fatal.test.ts`.

### Law 43 — Work on the hearts and minds of others
- **Lawful rule:** Explain the why. Teach the rule, show the check, and let people verify. Earn trust by being useful and clear.
- **Guardrail:** No manipulation, no guilt, no exploiting emotion. Persuasion rests on true information and a real benefit.
- **Applies here:** `README.md` plain-language guide (remote repo); `docs/INDEX.md`; the "why" sections in `docs/POLICY.md`; the dashboard's next-action reasons.
- **Checked by:** `tests/power48.test.ts`; `tests/dashboard.test.ts`.

### Law 44 — Disarm and infuriate with the mirror effect
- **Lawful rule:** Mirror the counterparty's terms, format and stated concern in a negotiation. Show their own numbers back with the source.
- **Guardrail:** Mirroring is not mocking, baiting or provocation. Never use a counterparty's words to humiliate or trap them.
- **Applies here:** `docs/GLOSSARY.md` measured/declared/derived; the dashboard source column; `src/balance-report.ts` honest wording; `docs/COMPLIANCE.md` "What to hand a professional".
- **Checked by:** `tests/power48.test.ts`; `tests/balance-report.test.ts`; `tests/dashboard.test.ts`.

### Law 45 — Preach the need for change, but never reform too much at once
- **Lawful rule:** Ship one small, verified change at a time on a money path. Keep old state files readable; seal old logs instead of rewriting them.
- **Guardrail:** No drive-by refactors or cap changes beside a money change. Never break a counterparty's live integration without notice.
- **Applies here:** `docs/CONTROLS.md` "How to add a control"; `src/policy.ts` `loadState` backward compatibility; `tests/audit-chain.test.ts` legacy seal; `docs/INCIDENTS.md`.
- **Checked by:** `tests/power48.test.ts`; `tests/audit-chain.test.ts`; `tests/policy.test.ts`.

### Law 46 — Never appear too perfect
- **Lawful rule:** State the gaps. Say what is not covered, what is unproven, what failed this run, and what needs a human key or signature.
- **Guardrail:** No fake completeness, no hidden failed read, no claim of "bank grade" without an audit. A failed read is FAILED.
- **Applies here:** `docs/SECURITY.md` "Not covered"; `docs/COMPLIANCE.md` honest gaps; `docs/dashboard/index.html` declared-vs-live labels; `docs/STRICT.md`.
- **Checked by:** `tests/power48.test.ts`; `tests/dashboard.test.ts`; `tests/fatal.test.ts`.

### Law 47 — Do not go past the mark you aimed for; in victory, learn when to stop
- **Lawful rule:** Set the target and stop: take profit, honour the daily cap, halt on the breaker, use the kill switch, and close a task when its proof passes.
- **Guardrail:** Greed is a bug. Never widen a cap mid-run or "make back" a loss by raising size.
- **Applies here:** `STOP` kill switch and `maxDailyRepayUsd` / `maxDailyGasUsd` in `src/policy.ts`; `maxConsecutiveFailures`; `src/outcomes.ts`; the dashboard's priority tiers.
- **Checked by:** `tests/power48.test.ts`; `tests/policy.test.ts`; `tests/outcomes.test.ts`.

### Law 48 — Assume formlessness
- **Lawful rule:** Stay adaptable: no hardcoded single venue, token, RPC or route; discover reserves and venues at run time; fail over; re-read live state before every claim.
- **Guardrail:** Flexibility never means skipping the policy gate, hiding a change or abandoning a lawful obligation.
- **Applies here:** `src/market.ts` reads the reserve list; `src/holdings.ts` walks `getReservesList()`; `src/multichain.ts`; `src/chain.ts` failover; the refreshable dashboard snapshot.
- **Checked by:** `tests/power48.test.ts`; `tests/market.test.ts`; `tests/multichain.test.ts`; `tests/dashboard.test.ts`.

## From laws to code: where the doctrine binds

| Law | Binding rule in this repo | Anchor |
| --- | --- | --- |
| 3, 16 | Strategy, keys and unexecuted intent stay private; secrets are redacted from alerts and never logged | `src/alerts.ts`, `docs/KEYS.md`, `src/prepared.ts` |
| 5, 9, 27, 46 | Results are proven by receipts and tests; gaps are named; no claim without a source | `src/payout.ts`, `docs/CONTROLS.md`, `docs/SECURITY.md` |
| 15, 26, 42 | Custody is split; the hot key cannot redirect a cent; a defect is closed at the root | `contracts/FlashLiquidator.sol`, `docs/INCIDENTS.md` |
| 23, 28, 29, 35, 47 | Concentrate on the measured edge, act inside policy, plan the exit, honour timing and stop at the mark | `policy.json`, `src/gas-bid.ts`, `src/policy.ts` |
| 31, 40 | Default-deny choices; count the full cost of every "free" input | `src/policy.ts`, `src/gas-bid.ts`, `docs/POLICY.md` |
| 18, 20, 48 | No single channel, venue, RPC or machine; re-read live state; fail over | `src/chain.ts`, `src/multichain.ts`, `src/holdings.ts` |
| 10, 19 | Screen counterparties and verify address, chain and signer before commitment | `src/sanctions.ts`, `src/signer.ts`, `scripts/deploy.ts` |

## How this file is enforced

- `tests/power48.test.ts` parses this document and fails when any of the 48 laws
  is missing, unnumbered, duplicated, or loses its rule, guardrail, application
  or check.
- The same test fails when this file stops being cited by `docs/GLOSSARY.md`,
  `docs/POLICY.md` or the `D-04` control in `controls.json`.
- `npm run check:controls` fails when the `D-04` anchor line leaves this file.
- The dashboard test fails when a row loses its named source or its California
  read time.

## Change rule

A law is not deleted to make a test pass. To change a law, change its text, its
guardrail and its check together, and say why in the commit. The boundary in this
file wins over every convenience.
