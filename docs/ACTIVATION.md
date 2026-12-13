# Activation, telemetry and failure playbooks

The code was finished before the system could run: a green tree is not a funded
keeper. Activation is the ramp between them, written as a graph so that a failure
freezes one branch instead of stopping the whole thing.

## The ramp

Sixteen steps in six phases. The plan lives in `src/activation.ts` (16 `id:`
entries, `tests/activation.test.ts`); the runner is `scripts/activate.ts`; the
human walkthrough is `scripts/guide.ts`. All three read the same plan and the same
state file, `logs/activation.json` (`ACTIVATION_STATE_FILE` in
`src/activation-state.ts`), so they cannot disagree about what is left.

| Phase | Steps | Ends when |
| --- | --- | --- |
| Prove the tree | `gates`, `policy` | `npm run verify` exits 0 and the policy digest is the one you approved |
| Readiness and keys | `config`, `preflight` | every named check is PASS or FAIL, and the failures are external |
| Fund the wallets | `fund` | both addresses hold more than their floors on Base |
| Deploy and verify | `deploy`, `source`, `operator` | an address exists, the source matches, the keeper is the on-chain operator |
| Observe, mirror, alert | `alerts`, `mirror`, `sync`, `monitor`, `dryrun` | a human is reachable, the mirror works, one dry pass over real Base state is clean |
| Live, then trusted | `burnin24`, `live`, `burnin7` | 24 hours dry, then seven days live with no unrecorded failure |

Each step names the trigger that starts it, the steps it requires, the single
command that proves it, and the playbook that handles its failure.

## Commands

```bash
npm run activate                       # the ramp, run nothing
npm run activate -- --status           # the same, with the last failure detail
npm run activate -- --run              # every step that is ready
npm run activate -- --run --only dryrun
npm run activate -- --run --from fund
npm run activate -- --run --confirm    # include steps that need a person or spend money
npm run activate -- --done alerts --confirm   # mark a human step complete
npm run activate -- --reset --confirm  # clear the record, not the chain
npm run guide                          # the same ramp, one prompt at a time
npm run telemetry                      # keys used, latency, audit tail and the ramp
npm run telemetry -- --follow          # refresh every two seconds
```

## What a failure does

1. The step's own result is written to `logs/activation.json` with its attempts,
   the message, and the time. The write is atomic: temp file, then rename.
2. The failure is classified by `src/playbooks.ts`, which prints what it means,
   what already happened automatically, the ordered human steps and the links.
3. If the playbook says the retry is safe, the runner backs off and retries up to
   its attempt limit. A retry that could spend money is never automatic.
4. The step is frozen, its dependents are skipped, and **every independent step
   still runs**. The ramp resumes from the failed step.
5. A blocked or resolved notice is written to the state file, and delivered on
   the alert channel when `--notify` is passed and a channel exists.

The catalogue covers a missing key, a rejected key, insufficient gas, the wrong
chain, an unreachable RPC, a missing contract, an unauthorised operator, a locked
keystore, a missing alert channel, an unreachable mirror, a broken audit chain, a
policy refusal, a failed gate, and an unknown failure that asks for the log line
instead of guessing. That is 14 codes in `src/playbooks.ts`, and
`tests/playbooks.test.ts` proves each one answers.

## Telemetry

`logs/telemetry.jsonl` is append-only JSON lines. One record per outbound call:

```json
{"event":"usage","ts":"2026-12-05T20:14:04.658Z","lane":"rpc","key":"base","op":"dryrun (attempt 1)","ok":true,"ms":1840}
```

Three properties are enforced in code, not by convention:

- **A key is a label.** `usageKey` refuses anything that looks like a private
  key, an API key, a bot token or a credentialed URL, and the refusal names the
  shape rather than the value.
- **Telemetry never breaks the thing it observes.** `recordUsage` returns a
  result instead of throwing; a full disk cannot turn a delivered alert into a
  failed one.
- **Reading is total.** A line that does not decode is counted, never guessed at.

The board pairs the usage table with the activation ramp and the audit tail, so
"which key did what, and how far did the ramp get" is one screen.

## The guide

`npm run guide` is interactive by design: it refuses to run without a terminal.
For each step it prints why the step exists, what proves it, the exact command,
and the links that unblock it (clickable in a modern terminal). It accepts
`run`, `done`, `skip`, `help` and `quit`.

`done` requires a typed `yes`, because only a person can know that money arrived.
`run` delegates to the runner, so there is one executor and one state file.

## What is not automatic

- Funding a wallet, creating a bot, copying a webhook URL, approving a live pass
  and commissioning an audit are human steps. The runner prints exactly what it
  needs and waits.
- A step marked `spends` never runs without `--confirm`.
- The seven-day burn-in is waiting, not work, and the ramp reports it separately
  so a week of wall clock is never mistaken for a week of engineering.
