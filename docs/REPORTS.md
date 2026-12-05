# Reports: three tiers, one source of truth

A report that is written by hand goes stale the moment the next commit lands.
These are generated from the tree and the audit chain instead, so a number in a
PDF is either measured at build time or printed with the time it was measured.

## The three tiers

| Tier | Audience | Cadence | What it answers |
| --- | --- | --- | --- |
| Executive | Owner and CEO | Weekly, and after any change to the money path | What is the business doing, what is blocked, what do I decide? |
| Board | Board, investors, counterparties | Monthly, or before any capital commitment | What is proven, what is asserted, what are the controls, where is the risk? |
| Operator | The person on call | Daily, and at the start of a shift | Where is the ramp, which key did what, and what is the command for this state? |

Every tier ends with a control panel: the ramp, the four items only the owner can
do, a decision table, a sign-off block, and a place for notes. No pack ends with
a page that leaves the reader wondering what happens next.

## Build

```bash
npm run reports:facts     # measure the gate, the tests, preflight and balances into docs/reports/facts.json
npm run reports:build     # build all three PDFs into docs/reports/
npm run reports:build -- --tier executive
npm run reports:build -- --deliver   # send them on the configured Telegram channel
```

`reports:build` needs no network and no secrets. `reports:facts` needs an RPC (it
reads the two wallet balances) and writes the timestamp that the packs print
beside every live figure. It exits non-zero when the gate or the test run it
measured failed, so a scheduled build cannot record a red tree as a green run;
preflight is recorded as measured, not treated as a failure. `--deliver` needs `TELEGRAM_BOT_TOKEN` and
`TELEGRAM_CHAT_ID`; it refuses to pretend it delivered when they are absent.

## What is measured, and what is judged

| Kind | Source | How it appears |
| --- | --- | --- |
| Commit, branch, tree state | `git` at build time | Cover meta grid and every footer |
| Policy keys and digest | `policy.json`, SHA-256 of the parsed file | Cover, section 02, section 09 |
| Controls, strictness keys, tiers | `controls.json`, `strictness.json`, `criticality.json` | Section 05 and the appendix |
| File and line counts | the tree, at build time | Appendix |
| Money moved | `executed` lines in `logs/audit.jsonl` | Cover, KPI tiles |
| Gate, test pass count, preflight, balances | `docs/reports/facts.json`, with `measuredAt` | Printed with the measurement time, or "not measured" |
| Component percentages | the rubric in section 02 | Always labelled a judgement |

Nothing in a pack is a projection, and no figure is carried over from an earlier
build: if a number cannot be measured on the build host, the report says so.

## Layout rules the engine enforces

- A section heading reserves room for its first block; a heading never lands in
  the bottom fifth of a page.
- A table row is never split, and a table that continues repeats its header.
- A column is widened rather than allowed to collide with its header label.
- The contents page numbers come from a real second layout pass, not from an
  estimate.
- The cover is one page, the contents is one page, and the sign-off is one page
  with room for a signature and for notes.

## Schedule

`.github/workflows/reports.yml` builds the packs weekly and on demand, and
uploads them as build artifacts. If the Telegram secrets exist in the
repository, it delivers them as documents; if they do not, it says so and stops
with the artifacts built.

## Limits

The packs describe a system that has not traded. Every performance and
reliability statement is about design, not observed behaviour, and the comparison
with other systems is architectural and based on public descriptions. The
percentages are a shared vocabulary for what is left, not measurements; the only
exact figure is the money moved.
