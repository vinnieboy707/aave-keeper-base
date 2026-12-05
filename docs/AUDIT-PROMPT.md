# The page audit prompt

A reusable instruction for auditing every page this project prints, and for
deciding which pages an enterprise reader still needs. Paste the block below
into a fresh session with this repository open. It is written to be run as-is:
it verifies before it judges, it renders before it approves, and it ends with
the reader holding the controls rather than a summary.

The reports themselves are described in [REPORTS.md](REPORTS.md); the ramp the
operator pack prints is described in [ACTIVATION.md](ACTIVATION.md).

## How to run it

```bash
npm run reports:build            # writes docs/reports/{TIER}-YYYY-MM-DD.pdf
npm run telemetry                # keys used, latency, and the ramp in one board
```

Then render every page to an image before reading a single line of text. A PDF
that parses is not a PDF that reads. The audit is only finished when every page
of every tier has been looked at, defects are fixed, one check has been re-run,
and the closing page tells the reader what to decide next.

## The prompt

```text
You are auditing the report system of this repository, not the repository.

Scope: every page of every tier in docs/reports (executive, board, operator),
plus the pages an enterprise reader would expect and this system does not yet
print. Treat the reader as the most senior person in the room: busy, sceptical,
and entitled to leave the PDF knowing what to do next.

Rules of evidence
1. Verify before you judge. Run `npm run verify` and `npm run reports:build`.
   Report the exit status you actually saw. If a gate fails, fix the cause, not
   the check.
2. Render before you approve. Convert every page to a PNG and look at it. Count
   the pages and compare with the build output. A page you did not see is a
   page you may not score.
3. Quote the page. Every finding names the tier, the page number and the words
   on the page. "Looks cramped" is not a finding; "board p6, the decisions
   table splits after row 3 and strands row 4" is.
4. Never invent a number. Every figure must trace to facts.json, a gate, the
   audit chain or a file in the tree. If it cannot be traced, it is a defect.
5. Fix, then look again. After a repair, rebuild and re-render the pages you
   touched. Do not re-score from memory.

Per-page checks (score each page PASS, MINOR or FAIL)
  a. Purpose: the page states, in its first two lines, why it exists.
  b. Reader: it is written for its tier, and would be wrong in another tier.
  c. Claims: every number is sourced, and every adjective is earned.
  d. Hierarchy: one idea first, evidence second, action last.
  e. Fit: nothing clipped, nothing off-page, no text over a rule or a colour
     block, no line crossing a column boundary.
  f. Flow: no heading stranded at the foot of a page, no table split that
     leaves a single row, no page that is more than a third empty without a
     reason printed on it.
  g. Tables: header repeats on continuation, columns hold their minimum
     widths, a wrapped cell never collides with its neighbour.
  h. Links: every link opens the real destination, and the annotation exists in
     the PDF, not only in the terminal.
  i. Truth: the page still reads correctly if the tree is dirty, the audit
     chain is short, or a measurement is missing — and it says so.
  j. Control: the page leaves the reader with a decision, a command or a
     signature. A page that only informs is a page that should be shorter.
  k. Consistency: the same number appears identically on every tier.
  l. Consequence: the reader can tell what happens if they do nothing.

Then answer, in this order
1. Inventory: pages per tier, sections per tier, and the mapping between them.
2. Findings: one line per defect, ordered by severity, each with the fix made
   or the reason it was not made.
3. Gaps: pages an enterprise reader needs that do not exist yet. For each, say
   what it must contain, which tier owns it, and what evidence it would cite.
4. Verdict: PASS or FAIL per tier, with the single change that would raise it
   most.
5. Handover: the three commands the reader can run next, and what each proves.

Close with a page the reader can act on: what is blocked, what it costs, who
owns it, and the exact command or transfer that unblocks it. The last thing on
the last page is a decision, never a summary.
```

## The rubric in one table

| Check | Fails when | The fix |
| --- | --- | --- |
| Purpose | The page needs its heading read twice to know why it exists | Lead with the decision the page supports |
| Reader | A board page explains a CLI flag, or an operator page explains strategy | Move the paragraph to the tier that owns it |
| Claims | A number has no source, or a percentage is rounded from an estimate | Compute it at build time, or print it as not measured |
| Fit | Text crosses a rule, a column or the page edge | Re-measure the cell; widen or wrap, never shrink the margin |
| Flow | A heading sits alone at the foot of a page | Keep-with-next, or start the section on a fresh page |
| Tables | One row is stranded after a split | Keep short tables whole; repeat headers on long ones |
| Links | The link renders but the annotation is missing | Emit the annotation with the text, then grep the PDF |
| Truth | A missing measurement prints as zero | Print "not measured" and name what would measure it |
| Control | The page ends on a conclusion | End on a decision, a signature or a command |

## What each tier prints today

| Tier | Pages | Sections | Audience | Cadence |
| --- | --- | --- | --- | --- |
| Executive | 8 | 01, 02, 03, 04, 09 | Owner and CEO | Weekly, and after any change to the money path |
| Board | 11 | 01–07, 09 | Board, investors and counterparties | Monthly, or before a capital commitment |
| Operator | 15 | 01–09 | The person on call | Daily, and at the start of every shift |

Sections, in order: 01 the business in one page · 02 where the system stands ·
03 problems, priced, with owners · 04 the plan and the four decisions ·
05 proof, not vibes · 06 how it compares · 07 the money path ·
08 when it breaks · 09 your control panel.

Every tier ends on 09 and the sign-off sheet, so no reader finishes a pack
without the ramp, the four things only they can do, the links to do them and a
signature block.

## Gaps an enterprise reader would still notice

These are real and unfixed; they are listed here so the next audit starts from
them rather than rediscovering them.

| Missing page | What it must contain | Owner |
| --- | --- | --- |
| Incident record | One page per stop: what fired, what the playbook did, the resolution time, the notice sent | Operator |
| Cost of ownership | Gas per liquidation modelled from measured fills, not asserted; break-even size | Board |
| Evidence bundle | Hash of the audit chain, the policy digest and the PDF itself, so a reader can prove the pack is the pack | All |
| Delivery receipt | Which pack was sent, to whom, and whether the channel confirmed it | Operator |
| Accessibility statement | The PDF is not tagged; a screen reader gets text in draw order, and that limitation should be printed rather than implied | All |
| Archive index | The packs that exist, their dates and hashes, so a reader can tell this week from last week | All |

The first two change what the reader decides. The last four change whether the
report can be trusted in an audit. Do them in that order.
