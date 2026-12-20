# m238 live keeper diagnosis (2026-12-20)

[← docs map](../INDEX.md)

Reviewer: Freebuff for Chenzo (m238). This is read-only chain reading and code
reading, plus docs. No transaction was signed or sent, no money moved, no key
was read, and no live Supabase write was made. Code was read on `main` at
`e7aa0ae` after a fast-forward pull. The live keeper was reported running on
commit `7ddbb29`, pid 157437, readiness PASS 40/40. All California times are
America/Los_Angeles (PST, UTC-8 on this date).

This audit does not claim the keeper is healthy. It reports only what the code
files and the chain say.

## 1. Shared log head row and SUPABASE_URL

### Where the head row is written

The shared log row for a head is written by `emit()` in `src/index.ts:320-326`
inside the trigger `onHead` handler. The handler starts at `src/index.ts:308`.
A failed emit logs one warning line with the reason at `src/index.ts:328`.

```ts
// src/index.ts:308-332
onHead: (report) => {
  poke.wake('head');
  if (report.status === 'FAILED') {
    log.warn(
      `triggers: head ${report.block} FAILED (${report.error ?? 'unknown'}) — timer path carries the watchlist`,
    );
    return;
  }
  void emit(LOOP_PROJECT, 'head', 'info', cfg.flashLiquidator ?? 'keeper', {
    block: report.block,
    accounts: report.accountsRead,
    hot: report.hot,
    ms: report.ms,
    transport: report.transport,
  })
    .then((sent) => {
      if (!sent.ok) log.warn(`shared log head row not written: ${sent.reason}`);
    })
    .catch((err: unknown) => {
      log.warn(`shared log head row failed: ${err instanceof Error ? err.message.split('\n')[0] : String(err)}`);
    });
```

The same `emit()` is used for the startup heartbeat row at `src/index.ts:172-179`,
for the stop rows at `src/index.ts:433-439` and `src/index.ts:477-483`, and for
the revert and fill rows at `src/keeper.ts:1446` and `src/keeper.ts:1684`.

### Env names the shared log reads, in order

`src/loop.ts:53-54` fixes the names and the order. `firstSet()` at
`src/loop.ts:65-71` takes the first non-empty value. `target()` at
`src/loop.ts:74-94` resolves the URL first, then the key.

```ts
// src/loop.ts:53-54
const URL_NAMES = ['SUPABASE_URL', 'NEXT_PUBLIC_SUPABASE_URL'] as const;
const KEY_NAMES = ['SUPABASE_SECRET_KEY', 'SUPABASE_SERVICE_ROLE_KEY', 'SUPABASE_KEY'] as const;
```

```ts
// src/loop.ts:75-78 and 89-93
const rawUrl = firstSet(env, URL_NAMES);
if (rawUrl === undefined) {
  return { ok: false, reason: `no-url: set ${URL_NAMES[0]} or ${URL_NAMES[1]}` };
}
...
const key = firstSet(env, KEY_NAMES);
if (key === undefined) {
  return { ok: false, reason: `no-key: set ${KEY_NAMES.join(', ')}` };
}
return { ok: true, target: { url: parsed.origin, key } };
```

- URL order: 1. `SUPABASE_URL`, 2. `NEXT_PUBLIC_SUPABASE_URL`.
- Key order: 1. `SUPABASE_SECRET_KEY`, 2. `SUPABASE_SERVICE_ROLE_KEY`,
  3. `SUPABASE_KEY`.
- The URL must be `https:` (`src/loop.ts:86-88`). A blank value counts as unset.
- The shared log path does not use `SUPABASE_SERVICE_KEY`. That name is in the
  fee-ledger path, not in `src/loop.ts`.

### Env layers and the keeper start env

`loadEnvLayers()` in `src/secrets.ts:141-176` fills only names that are still
unset. The order is:

1. the real environment (highest priority, never overwritten);
2. the user file `~/.config/aave-keeper/secrets.env` (or
   `$XDG_CONFIG_HOME/aave-keeper/secrets.env`);
3. the project `.env` in the checkout;
4. `.env.example` defaults.

Blank values and placeholder values are skipped (`src/secrets.ts:145-166`).

The keeper start env comes from `scripts/keeper-command.ts`:

- `scripts/keeper-command.ts:698` calls `loadEnvLayers()` before the command
  switch, so `status`, `start` and `live` all see the file layers in
  `process.env`.
- `scripts/keeper-command.ts:365` spawns the keeper child with
  `env: keeperStartEnv(process.env, mode)`.
- `keeperStartEnv()` is defined at `src/phone-command.ts:127-133`:

```ts
// src/phone-command.ts:127-133
export function keeperStartEnv(base: NodeJS.ProcessEnv, mode: KeeperMode): NodeJS.ProcessEnv {
  return {
    ...base,
    ...MAINNET_KEEPER_ENV,
    DRY_RUN: mode === 'live' ? 'false' : 'true',
  };
}
```

`MAINNET_KEEPER_ENV` (`src/phone-command.ts:20-31`) sets chain, RPC, poll, owner,
operator and alert names. It does not set or delete any `SUPABASE_*` name. The
spread `...base` keeps every name the parent already has. The child also calls
`loadConfig()` -> `loadDotEnv()` -> `loadEnvLayers()` at `src/config.ts:641-642`
and `src/config.ts:340-342`, so the child reads the same layers itself.

Answer: yes, `keeperStartEnv` passes `SUPABASE_URL`,
`NEXT_PUBLIC_SUPABASE_URL`, `SUPABASE_SECRET_KEY`,
`SUPABASE_SERVICE_ROLE_KEY` and `SUPABASE_KEY` through to the child unchanged.
It does not filter them.

### Why the live error says no-url

`.env.example:340-353` documents the `SUPABASE_*` names only as comments. No
value is in the tracked file. This workspace has no `.env` and no user secrets
file. The code returns `no-url: set SUPABASE_URL or NEXT_PUBLIC_SUPABASE_URL`
at `src/loop.ts:77` only when both URL names are missing or empty in the
process env. The reported live error is `no-url: set SUPABASE_URL`, so the
laptop keeper sees neither URL name in any layer.

Cause: the laptop start env has no `SUPABASE_URL` and no key. The pass-through
code is correct. Every head row, heartbeat row, stop row, fill row and revert
row therefore fails with `no-url`, and nothing the keeper sees reaches the
shared log.

## 2. Heartbeat file

### Where it is written

The path default is `state/keeper-heartbeat.json` at `src/heartbeat.ts:18`.
`KEEPER_HEARTBEAT_FILE` overrides the path at `src/heartbeat.ts:28-31`.
`writeHeartbeat()` at `src/heartbeat.ts:35-40` writes the JSON to `<file>.tmp`
and then renames it over the file, so a reader sees the old object or the new
one. The object has `pid`, `at`, `pass` and `dryRun`.

The keeper writes it with `beat()` at `src/keeper.ts:944-956`:

```ts
// src/keeper.ts:944-956
const beat = (beatPass: number): void => {
  try {
    writeHeartbeat(heartbeatPath(), { pid: process.pid, at: Date.now(), pass: beatPass, dryRun: cfg.dryRun });
  } catch (err) {
    log.warn(
      `could not write the heartbeat: ${err instanceof Error ? err.message.split('\n')[0] : String(err)}`,
    );
  }
  hub.beat(beatPass);
};
```

### When the beat is written

- Once at startup, before the first full sweep: `beat(0); await sweep();` at
  `src/keeper.ts:3324-3325`. The comment at `src/keeper.ts:3321-3323` says the
  first sweep can take minutes.
- In the main loop, at most once per 5 seconds: the check
  `startedAt - lastBeatFile >= 5_000` at `src/keeper.ts:3623`, then `beat(pass)`
  at `src/keeper.ts:3625`. `pass += 1` is at the top of the loop at
  `src/keeper.ts:3553`.
- In `--once` mode only, `beat(1)` at `src/keeper.ts:3543` after the single
  pass.

It is not written per head and not per decision. The head rows in
`src/index.ts:308-332` do not call `beat()`. The trigger lane's own
`scheduleHeartbeat()` at `src/triggers.ts:727-736` is a socket liveness timer.
It does not write `state/keeper-heartbeat.json`.

Pass 0 means the first pass has not finished the initial sweep. The `pass`
counter increments only in the main loop (`src/keeper.ts:3553`), after
`await sweep()` at `src/keeper.ts:3325` returns.

### Is a stale beat while heads are read a fault?

Heads are read by the trigger runner, which starts before `runKeeper` at
`src/index.ts:390-393`. The `onHead` handler logs live heads while `runKeeper`
is still blocked at `await sweep()` (`src/keeper.ts:3325`). The heartbeat file
stays at the startup `beat(0)` value until the sweep ends and the main loop
reaches `src/keeper.ts:3623`. The stale threshold is 120000 ms
(`src/self-repair.ts:100`, `restartAfterMs: 120_000`). A first sweep that lasts
more than two minutes makes the file stale while the process is alive and the
socket is reading heads. The reported 53225 ms host read makes the startup
delay longer, but a normal two-minute sweep already crosses 120 seconds.

Verdict: reporting gap. The keeper is alive and reading heads. The heartbeat
file only measures the main loop, and the main loop is waiting for the first
sweep. This is not a dead keeper and not a missing write path.

## 3. The operator status line

### Where the line comes from

`keeper status` runs `statusCommand()` at `scripts/keeper-command.ts:178`.
`readChainStatus()` at `scripts/keeper-command.ts:133-159` reads chain id,
block, `owner()`, `operator()` and `paused()` in one `Promise.all`
(`scripts/keeper-command.ts:143-147`), then reads the operator balance. Any
error is caught at `scripts/keeper-command.ts:152-157` and returns `ok: false`.
`statusCommand()` then passes `onChain: undefined` to `formatOperatorStatus` at
`scripts/keeper-command.ts:212-224`.

`formatOperatorStatus()` is at `src/phone-command.ts:430-452`:

```ts
// src/phone-command.ts:433-441
const rotationDone = input.onChain !== undefined && same(input.onChain, input.rotationTarget);
if (input.onChain === undefined) {
  lines.push(`operator now      : FAILED — ${input.onChainError ?? 'could not read operator()'}`);
} else {
  lines.push(`operator now      : ${input.onChain} (on chain)`);
}
lines.push(
  `operator expected : ${input.rotationTarget} (rotation target; ${rotationDone ? 'rotation is done' : 'NOT the operator yet'})`,
);
```

The rotation target and the baked start env operator are both
`0x7e0E77002DDb8482707086F9e3d97c8F9cd1350f`:

```ts
// src/phone-command.ts:28 and 34
OPERATOR_ADDRESS: '0x7e0E77002DDb8482707086F9e3d97c8F9cd1350f',
export const ROTATION_OPERATOR = '0x7e0E77002DDb8482707086F9e3d97c8F9cd1350f' as const;
```

When the chain read fails, `onChain` is undefined, so `rotationDone` is false,
and line 440 still prints `NOT the operator yet`. The line does not separate a
failed read from a proven mismatch.

`mainnetClient()` at `scripts/keeper-command.ts:101-110` uses
`MAINNET_KEEPER_ENV.RPC_URL` (`https://ethereum-rpc.publicnode.com` then
`https://rpc.flashbots.net`, `src/phone-command.ts:22`) with an 8000 ms timeout
and `retryCount: 0`. The reported `eth_call` failures, the 53225 ms read on one
host and the dead `wss://eth.drpc.org` socket (`src/phone-command.ts:23`) are
read failures. A failed role read drops all three roles and operator balance
together, and the status line turns into the false negative above. The RPC
failures were reported by Chenzo and were not read from laptop logs here.

### Chain read of operator() at chain head

Contract: `0xeD36Fb8eb38804bf3E9685aeEc9190E36BDeC0Fa` on chain 1. Call data
`0x570ca735` is the `operator()` selector.

| Read | Result | Source | Time (America/Los_Angeles) |
| --- | --- | --- | --- |
| chain id | `0x1` (ethereum mainnet) | `eth_chainId`, `https://ethereum-rpc.publicnode.com` | 2026-12-20 10:46:22 PST |
| block at head | `0x1970141` = 26673473 | `eth_blockNumber`, same host | 2026-12-20 10:46:22 PST |
| `operator()` at block 26673473 | `0x0000000000000000000000007e0e77002ddb8482707086f9e3d97c8f9cd1350f` = `0x7e0E77002DDb8482707086F9e3d97c8F9cd1350f` | `eth_call`, `https://ethereum-rpc.publicnode.com` | 2026-12-20 10:46:22 PST |
| `operator()` again at block 26673473 | same value `0x7e0E77002DDb8482707086F9e3d97c8F9cd1350f` | `eth_call`, `https://eth.drpc.org` | 2026-12-20 10:48:21 PST |
| `eth_getCode` at block 26673473 | non-empty, starts `0x6080604052...` | `eth_getCode`, `https://rpc.flashbots.net` | 2026-12-20 10:46:43 PST |

Failed reads seen during this audit, reported as failures and not as zero:

- `https://rpc.flashbots.net` `eth_call` at 10:46:43 PST returned
  `{"error":{"code":-32601,"message":"rpc method is not whitelisted"}}`.
- `https://eth.llamarpc.com` at 10:48:21 PST returned a Cloudflare challenge
  HTML page instead of JSON.
- `https://1rpc.io/eth` at 10:48:21 PST returned the text `forbidden`.

### Verdict on the status line

The chain says the operator is `0x7e0E77002DDb8482707086F9e3d97c8F9cd1350f` at
block 26673473. That equals `OPERATOR_ADDRESS` and `ROTATION_OPERATOR` in
`src/phone-command.ts`. The readiness rows that say the signer is that operator
agree with the chain. The status line `operator expected ... NOT the operator
yet` is not true. The target constants are not stale. The line is a wrong
message for an unknown or failed `operator()` read, so it is a reporting gap,
not a wrong chain value.

## 4. Findings and smallest fixes

| # | Finding | Class | Smallest fix (file and line) |
| --- | --- | --- | --- |
| 1 | Shared log head rows fail with `no-url: set SUPABASE_URL`, so nothing the keeper sees reaches the shared log | Real fault (missing live setting) | No code line is wrong. Set `SUPABASE_URL` and one key (`SUPABASE_SECRET_KEY`, `SUPABASE_SERVICE_ROLE_KEY` or `SUPABASE_KEY`) in `~/.config/aave-keeper/secrets.env` on the laptop; `loadEnvLayers()` at `src/secrets.ts:141-176` fills them and `keeperStartEnv()` at `src/phone-command.ts:127-133` passes them through. Optional startup guard: `src/index.ts:172`. |
| 2 | Heartbeat stayed at 10:06:00 with pass 0 and went stale past 120 s while live heads were read | Reporting gap | `src/keeper.ts:3324-3325`: keep writing the beat while the first sweep runs. Call `beat(0)` on a 5 s timer around `await sweep()` and clear the timer in `finally`. |
| 3 | `keeper status` prints `operator expected ... NOT the operator yet` for `0x7e0E...350f` on a failed read | Reporting gap (wrong text for a failed read) | `src/phone-command.ts:440`: print a separate `rotation state UNKNOWN: operator() read failed` when `input.onChain === undefined`, and keep `rotation is done` / `NOT the operator yet` only when a chain value exists. |

Smallest heartbeat change (not made in this task):

```ts
// src/keeper.ts:3324-3325
beat(0);
const startupBeat = setInterval(() => beat(0), 5_000);
try {
  await sweep();
} finally {
  clearInterval(startupBeat);
}
```

Smallest operator line change (not made in this task):

```ts
// src/phone-command.ts:440
`operator expected : ${input.rotationTarget} (rotation target; ${
  input.onChain === undefined
    ? 'rotation state UNKNOWN: operator() read failed'
    : rotationDone
      ? 'rotation is done'
      : 'NOT the operator yet'
})`,
```

No code change was made in this task. No live Supabase write was made. No key
was set or printed. The shared log fault is fixed by setting the two missing
values on the laptop, not by changing the pass-through code. The other two are
reporting gaps: the keeper is alive and reading heads, and the chain operator
already matches the baked operator. This audit does not claim the keeper is
healthy; it reports only code lines, chain reads and the symptoms Chenzo
reported from the laptop.

## 5. Checks

Run in this workspace on 2026-12-20 (PST) after the doc and the
`docs/INDEX.md` row were written:

| Command | Exit code | Output line |
| --- | --- | --- |
| `npm run check:docs` | 0 | `docs OK: 77 documents, links, anchors, fences, headings, phone commands, deploy rollbacks and npm scripts agree` |
| `npm run check:index` | 0 | `docs index OK: 129 entry(ies) resolve, 51 audit/profit doc(s) listed` |
| `npm run typecheck` | 0 | (no output, exit 0) |
