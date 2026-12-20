# m220 finish script key safety review (2026-12-20)

[← docs map](../INDEX.md)

Reviewer: Freebuff (read-only review, m220) for Chenzo. Target:
`deploy/termux/finish-mainnet.sh` on `main` and the files it calls, before
Chenzo runs it once on his phone and types the operator private key for
`0x7e0E77002DDb8482707086F9e3d97c8F9cd1350f` at its prompt.

No phone command was run. No real key, password or token was read, typed or
printed. No part of a key is recorded here. No transaction was sent and no
network call was made for this review. No code was changed; only this file and
its `docs/INDEX.md` row were added.

All California times are America/Los_Angeles (PST, UTC-8 on this date). Every
value names its source and read time.

## 1. Target, commit and hashes

- Branch and commit: `main` at
  `c78f407abafa3591be4d179751c33843ea74407c` (`2026-12-20 12:36:52 +0000`,
  `docs: quote exact PASS text in readiness blockers and add post-key checks`),
  read 2026-12-20 04:38:57 PST (12:38:57 UTC). `git pull --ff-only origin main`
  fast-forwarded from `7c82146` to `c78f407` with exit 0.
- Expected operator address: `FINISH_OPERATOR` at `src/finish-plan.mjs:11`:

```text
   11  export const FINISH_OPERATOR = '0x7e0E77002DDb8482707086F9e3d97c8F9cd1350f';
```

- SHA-256 of every file read, from `sha256sum` in the workspace at 2026-12-20
  04:39 PST:

| File | SHA-256 |
| --- | --- |
| `deploy/termux/finish-mainnet.sh` | `fc9f1b7472d20c050f9bfb6fdb6b628e44c09b76fa138b7b3220d4c16a45d6c1` |
| `scripts/finish-mainnet.ts` | `c7f6121bfa415341c614d81c698ed45907b3cee99a09bb737bad5fc4fed3e2bf` |
| `src/phone-finish.ts` | `3eb0ad7df1720ba8144cac27b17022aee01bd95297236444bb21ccfb1fd8b97a` |
| `src/hidden-input.ts` | `053a5cb4bc518ebe15ade6217b940d0119e458c745b6118d0621d65ca41d922f` |
| `src/config.ts` | `72327d85838c23011b2dc79e6ee45c9d013f881f1d7e08a4585095349ffe9a84` |
| `src/secrets.ts` | `4a4926b31f3c329a81db8c162e58baeb765493cf3cb13845dc2f26237b441040` |
| `src/readiness.ts` | `b8ff4694b74248b80a11a5364975e82e75c056c122d8dffe35723c494cf2d35f` |
| `.gitignore` | `8504816f76377425651d8d2389deda08cc83ef00c39963199f426c2458c85ac2` |

## 2. Call chain and quoted lines

The wrapper `deploy/termux/finish-mainnet.sh:40` runs
`scripts/finish-mainnet.ts`. That script loads the rules in `src/phone-finish.ts`
and the helper modules below. `src/phone-finish.ts` is the flow; the other
files are the terminal input, key parser, secret path, readiness row and
process wiring.

### 2.1 Shell wrapper

`deploy/termux/finish-mainnet.sh`:

```text
   13  set -euo pipefail
   20  if [ "$#" -gt 1 ] || { [ "$#" -eq 1 ] && [ "$1" != "--reset-keys" ]; }; then
   21    echo "finish: unknown argument. Run it with no arguments or only --reset-keys." >&2
   22    exit 2
   23  fi
   24  if [ "$#" -eq 1 ]; then
   25    export RESET_KEYS=1
   26  fi
   28  ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
   29  cd "$ROOT"
   40  exec node --import tsx scripts/finish-mainnet.ts
```

Three `echo` lines exist in the wrapper (lines 16, 21, 32, 36); each prints a
fixed guard or error sentence. None prints a variable or a typed value.

### 2.2 Node finisher

`scripts/finish-mainnet.ts`:

```text
   63  function writePrivateFile(file: string, text: string, tightenDir: boolean): number {
   73      if (tightenDir) chmodSync(dir, 0o700);
   75      mkdirSync(dir, { recursive: true, mode: 0o700 });
   86    const temp = join(dir, `.${basename(file)}.tmp-${process.pid}-${Date.now()}`);
   87    writeFileSync(temp, text, { mode: 0o600, flag: 'wx' });
   88    chmodSync(temp, 0o600);
   89    renameSync(temp, file);
   90    chmodSync(file, 0o600);
   91    return statSync(file).mode & 0o777;
   94  function writeSecretUpdate(update: (current: string) => string): { file: string; mode: number } {
   95    const file = userSecretsPath();
  107    const mode = writePrivateFile(file, next, true);
```

```text
  201  function loadWrittenSecrets(): void {
  206    const projectEnv = join(ROOT, '.env');
  210      const next = updateSecretText(text, ['KEYSTORE_FILE', 'KEYSTORE_PASSWORD', 'KEYSTORE_PASSWORD_FILE'], {});
  211      if (next !== text) writePrivateFile(projectEnv, next, false);
  213    loadEnvLayers();
```

```text
  256  async function sendFunding(input: {
  257    ownerKey: `0x${string}`;
  269    const account = privateKeyToAccount(input.ownerKey);
  270    const wallet = createWalletClient({
  273      transport: http(RPC_URL, { timeout: 60_000, retryCount: 0 }),
```

```text
  345      readSecret: (label) => readHiddenLine(label),
  348      parsePrivateKey: (raw, name) => privateKeyFromEnv(raw, name),
  349      addressOf: (key) => privateKeyToAccount(key).address,
  359      runPreflight: () => spawnOutput(['--import', 'tsx', 'scripts/preflight.ts'], keeperStartEnv(process.env, 'dry'), 180_000),
  360      runKeeperLive: () => spawnOutput(['--import', 'tsx', 'scripts/keeper-command.ts', 'live'], process.env, 300_000),
  366      log: (line) => console.log(line),
  368    const code = await runFinishMainnet(deps);
  369    if (code !== 0) process.exitCode = code;
  372  main().catch((error: unknown) => {
  373    console.error(`finish: ${error instanceof Error ? error.message.split(/\r?\n/)[0] ?? error.message : String(error)}`);
  374    process.exitCode = 1;
```

### 2.3 Flow rules

`src/phone-finish.ts`:

```text
  396    const logLine = (line: string): void => {
  397      const clean = redactSecrets(line, secrets);
  398      for (const part of clean.split(/\r?\n/)) deps.log(part);
  403    const fail = (message: string): number => {
  404      logLine(`finish: ${message}`);
  405      return 1;
```

```text
  566          secrets.push(parsedSaved);
  568          if (savedAddress.toLowerCase() === FINISH_OPERATOR.toLowerCase()) {
  569            operatorKey = parsedSaved;
  581      if (operatorKey === undefined) {
  582        const typedOperator = await deps.readSecret('Operator private key (hidden; paste or type, then Enter): ');
  584          operatorKey = deps.parsePrivateKey(typedOperator, 'PRIVATE_KEY');
  586          return fail(
  587            `operator key refused: ${plainMessage(error)}. Nothing was sent and nothing was written.`,
  590        if (operatorKey === undefined) {
  591          return fail('no operator key was typed. Nothing was sent and nothing was written.');
  593        secrets.push(operatorKey);
  595      const operatorAddress = deps.addressOf(operatorKey);
  596      if (operatorAddress.toLowerCase() !== FINISH_OPERATOR.toLowerCase()) {
  597        return fail(
  598          `that key controls ${operatorAddress}, not the operator ${FINISH_OPERATOR}. Nothing was sent and nothing was written.`,
```

```text
  692      const operatorWrite = deps.writeSecretUpdate((current) =>
  696          { PRIVATE_KEY: operatorKey },
  699      logLine(
  700        `finish: step 1 — wrote PRIVATE_KEY for ${operatorAddress} to ${operatorWrite.file} (mode ${operatorWrite.mode.toString(8)}); removed old keeper keystore names. Key not printed.`,
  713      const deployKeyCleanup = deps.cleanDeployKeyFiles();
  716      deps.loadSecretsIntoEnv();
  752      const keeperLog = redactSecrets(deps.readKeeperLog(), secrets);
```

### 2.4 Hidden input, key parser, secret path and preflight row

`src/hidden-input.ts`:

```text
  111    if (stdin.isTTY !== true || typeof stdin.setRawMode !== 'function') {
  112      throw new Error(
  113        'no terminal for a hidden prompt: run this command in the phone terminal, not a pipe or a file',
  114      );
  115    }
  116    stderr.write(label);
  117    stdin.setRawMode(true);
  118    stdin.resume();
  122      const finish = (): void => {
  123        stdin.setRawMode?.(false);
  124        stdin.pause();
  125        stdin.off('data', onData);
  126        stderr.write('\n');
  127      };
  135        if (feed.done) {
  136          finish();
  137          resolve(feed.value);
  138        }
```

`src/config.ts`:

```text
  393  export function privateKeyFromEnv(raw: string | undefined, label = 'PRIVATE_KEY'): Hex | undefined {
  394    const trimmed = raw?.trim();
  395    if (trimmed === undefined || trimmed === '') return undefined;
  396    const body = trimmed.replace(/^0x/i, '');
  397    if (!/^[0-9a-fA-F]{64}$/.test(body)) {
  398      throw new Error(`${label} must be a 32-byte hex string: 64 hex chars, with or without a 0x prefix`);
  399    }
  400    return `0x${body.toLowerCase()}` as Hex;
```

`src/secrets.ts`:

```text
   50  export const SECRET_FILE_MODE = 0o600;
   51  export const USER_DIR_MODE = 0o700;
   58  /**
   59   * The user-level file: one per machine, outside every checkout, so `git clone`
   60   * never asks for credentials and no clone can commit it.
   62  export function userSecretsPath(options: SecretPathOptions = {}): string {
   63    const xdg = options.xdgConfigHome ?? process.env.XDG_CONFIG_HOME;
   64    const base =
   65      xdg !== undefined && xdg.trim() !== '' ? xdg.trim() : join(options.home ?? homedir(), '.config');
   66    return join(base, USER_CONFIG_DIR, USER_SECRETS_NAME);
```

`src/readiness.ts` and `scripts/preflight.ts` (the signer row printed by the
readiness gate):

```text
  641    return {
  642      name,
  643      ok: true,
  644      detail: `loaded from ${input.source ?? 'none'}, address ${input.address ?? 'unknown'}`,
  645    };
  292      const signerRow = signerKeyRow({ hasPrivateKey: true, address: account.address, source: keeperSource });
```

`.gitignore`:

```text
    2  *.deploy-key.bak
    5  .env
    8  logs/
   16  secrets.env
   17  secrets.env.bak
```

## 3. Findings a to f

| Item | Finding |
| --- | --- |
| a | TRUE — no echo, no print, and no command line argument |
| b | TRUE — echo off and no shell history entry |
| c | TRUE — mode 600 set by the script itself; owner is the running user |
| d | TRUE — bad length, non-hex and wrong address all refuse with exit 1 |
| e | TRUE — the operator key is never sent over the network |
| f | TRUE — the key is written only to the user secret file and never to the repo, a tracked file, or a log |

### (a) Never echoes, never prints, never passes the key as a command line argument

Verdict: **TRUE**.

- The prompt writes only the fixed label to stderr before raw mode
  (`src/hidden-input.ts:116-117`). Incoming characters go to
  `filter.push(chunk)` and never to an output stream
  (`src/hidden-input.ts:128-138`).
- The wrapper has no `echo` of any variable; it prints fixed sentences only
  (`deploy/termux/finish-mainnet.sh:16,21,32,36`).
- Every finisher line goes through `logLine`, which runs `redactSecrets` with
  the collected secrets (`src/phone-finish.ts:396-398,268-275`). The typed key
  is added to that list at `src/phone-finish.ts:593` before any later log line.
  The success line prints the address, file path and mode only:
  `Key not printed.` (`src/phone-finish.ts:699-700`). The readiness signer row
  prints the source and address only (`src/readiness.ts:641-645`).
- The key is never in `process.argv` or a child argument list. Child calls use
  fixed argument arrays (`scripts/finish-mainnet.ts:359-364`); the key travels
  only in the child process environment after `loadSecretsIntoEnv()`
  (`scripts/finish-mainnet.ts:201-213`, `src/phone-finish.ts:716`), which is not
  a command line argument.
- On a parse refusal the thrown message is the fixed text at
  `src/config.ts:398`; it contains the label and the rule, not the typed value.
- Boundary: same-user processes can still read a child's environment through
  `/proc/<pid>/environ` on systems that expose it. The key is not on a command
  line and is not echoed or printed.

### (b) Reads the key with echo off; the terminal keeps no shell history entry

Verdict: **TRUE**.

- `readHiddenLine` refuses a pipe or file and requires a TTY
  (`src/hidden-input.ts:111-115`), writes only the label
  (`src/hidden-input.ts:116`), then turns on terminal raw mode before reading
  (`src/hidden-input.ts:117`) and restores it when Enter or Ctrl+C arrives
  (`src/hidden-input.ts:122-138`). The terminal driver does not echo typed
  characters in raw mode and Node writes nothing back for them.
- The finisher is wired to that hidden reader at
  `scripts/finish-mainnet.ts:345`; the operator prompt is at
  `src/phone-finish.ts:582`.
- The key is typed into the Node prompt on stdin, not into the shell. Shell
  history stores shell command lines; the documented command line has no key
  (`deploy/termux/finish-mainnet.sh:4-6`), and the wrapper rejects any argument
  other than `--reset-keys` (`deploy/termux/finish-mainnet.sh:20-23`).

### (c) File is mode 600, owned by Chenzo, and the script sets the mode itself

Verdict: **TRUE**.

- The write target for `PRIVATE_KEY` is `userSecretsPath()` through
  `writeSecretUpdate` (`scripts/finish-mainnet.ts:94-95,107`).
- The writer creates a new temp file with mode 600 and exclusive create, then
  sets 600 explicitly on both the temp file and the final file after rename
  (`scripts/finish-mainnet.ts:86-91`); it does not trust the process umask.
- The parent directory is set to mode 700 (`scripts/finish-mainnet.ts:73,75`;
  `scripts/finish-mainnet.ts:107` passes `tightenDir = true`), and a symlink
  at the directory or file path is refused (`scripts/finish-mainnet.ts:67-84`).
- The new file is created by the process that runs the command, so its owner
  is Chenzo when he runs the script in his Termux shell; the rename replaces
  any old file with that new one (`scripts/finish-mainnet.ts:87-90`). The
  script does not call `chown`, so running it as another account (for example
  under `sudo`) would give ownership to that account.

### (d) Refuses loudly with exit 1 on wrong length, non-hex, or wrong address

Verdict: **TRUE**.

- Wrong length or non-hex: `privateKeyFromEnv` strips an optional prefix and
  checks exactly 64 hex characters, then throws the fixed refusal
  (`src/config.ts:396-399`). The operator path catches that error and returns
  `fail(...)` (`src/phone-finish.ts:584-588`).
- Right shape but wrong address: the derived address must equal
  `FINISH_OPERATOR` (case-insensitive); otherwise `fail(...)` returns 1 with
  the actual and expected addresses (`src/phone-finish.ts:595-599`). The same
  address check exists for a saved key (`src/phone-finish.ts:566-577`).
- Empty input returns 1 as well (`src/phone-finish.ts:590-591`).
- `fail` prints `finish: <reason>` and returns 1 (`src/phone-finish.ts:403-406`).
  `main` copies that code to `process.exitCode` (`scripts/finish-mainnet.ts:368-369`).
  The wrapper ends with `exec node ...` (`deploy/termux/finish-mainnet.sh:40`),
  so the shell exits with the Node status, not 0.
- Both checks run before any funding send and before either secret write: the
  address check ends at `src/phone-finish.ts:600`; the write starts at
  `src/phone-finish.ts:692`. The refusal text says
  `Nothing was sent and nothing was written.`
- Note: `deps.log` is `console.log` (`scripts/finish-mainnet.ts:366`), so these
  refusal lines are printed on stdout, not stderr. They are visible and the
  exit code is non-zero.

### (e) Never sends the key anywhere over the network

Verdict: **TRUE**.

- The operator key is read from the hidden prompt, parsed, and then used in
  exactly two places: the local address derivation
  `deps.addressOf(operatorKey)` (`src/phone-finish.ts:595`;
  `privateKeyToAccount(key).address` at `scripts/finish-mainnet.ts:349`) and
  the local file write (`src/phone-finish.ts:692-698`). It is not passed to any
  HTTP client in the finisher.
- The only wallet client in the finisher is `sendFunding`, and it is built
  from `input.ownerKey`, not the operator key
  (`scripts/finish-mainnet.ts:256-275`). That client is used only when the
  owner must fund the operator, and it signs a transaction locally; the signed
  transaction, not the key, goes to the RPC URL.
- After the write, `loadSecretsIntoEnv()` loads the saved key into
  `process.env` for the child preflight and keeper (`src/phone-finish.ts:716`,
  `scripts/finish-mainnet.ts:359-360,201-213`). Preflight derives the address
  and prints only the address (`scripts/preflight.ts:292`,
  `src/readiness.ts:641-645`); the keeper uses the key locally to sign. Nothing
  in the finish path sends the key as a request field, header, URL or body.

### (f) Never writes the key into the repo, a git-tracked file, or a log

Verdict: **TRUE**.

- The only write of `PRIVATE_KEY` is `{ PRIVATE_KEY: operatorKey }` through
  `writeSecretUpdate` (`src/phone-finish.ts:692-698`) to `userSecretsPath()`
  (`scripts/finish-mainnet.ts:94-95`). That path is
  `$XDG_CONFIG_HOME/aave-keeper/secrets.env` or
  `~/.config/aave-keeper/secrets.env` (`src/secrets.ts:58-67`), outside every
  checkout by default. `.gitignore` also ignores `secrets.env`, `secrets.env.bak`,
  `.env`, `*.deploy-key.bak` and `logs/` (`.gitignore:2,5,8,16,17`), and the
  repo's secret gate refuses a user file inside the checkout when it is not
  ignored (`scripts/secrets-check.ts:87`).
- The repo `.env` is read and rewritten only to strip old keystore names
  (`scripts/finish-mainnet.ts:206-211`); no `PRIVATE_KEY` line is added there.
  The DEPLOY_KEY cleanup moves only `DEPLOY_KEY` lines to a mode 600
  `.deploy-key.bak` and strips them (`scripts/finish-mainnet.ts:124-171`);
  that key is the deploy key, not the operator key typed at this prompt.
- Terminal output is redacted by `logLine` (`src/phone-finish.ts:396-398`); the
  key is added to the secret list at `src/phone-finish.ts:593`, and the write
  confirmation prints the address, path and mode only
  (`src/phone-finish.ts:699-700`). The child keeper log that the finisher reads
  back is redacted before printing (`src/phone-finish.ts:752`). The finisher
  itself writes no other file containing the key; state and logs are written
  by the keeper process, not by the key writer.

## 4. Limits

- This was a static read-only review of the files on `main` at `c78f407`. The
  wrapper is Termux-only, so it was not run here, and no real key was typed.
- The runtime facts that follow from the code (hidden prompt, exit 1, mode 600
  file) were proven earlier with synthetic keys in the m208 and m209 records;
  this review re-read the exact lines and did not repeat those runs.
- The keeper's own live behaviour after startup (signing and logs written by
  `src/index.ts`) was read only where the finisher calls it
  (`scripts/keeper-command.ts`, `scripts/preflight.ts`). A full runtime scan of
  the live keeper log was not part of this review.
- No code change is requested by any finding: all six items are true.
