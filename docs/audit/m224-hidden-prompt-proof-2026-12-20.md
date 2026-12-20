# m224 hidden prompt proof on a real pseudo-terminal (2026-12-20)

[← docs map](../INDEX.md)

Read-only runtime proof for Chenzo of the m220 claim about the hidden prompt in
the phone finish script. One m220 claim was proved by running it: if the user
types a bad key at the hidden prompt, the script refuses and exits 1, and the
bad key never shows up in terminal output.

No real key, password or token was read, typed or printed. Only two fake
values were used: the malformed string `0xnotakey123` and a throwaway
structurally valid 32-byte hex value called FAKE-HEX-32 in this record, which
is never written down here or in the repository. No transaction was sent. No
network call carried a key: the only RPC was a local fake JSON-RPC server on
`127.0.0.1` in the scratch copy. No phone command was run.

All California times are America/Los_Angeles (PST, UTC-8 on this date). Every
claim names its source and read time.

## 1. Base and sources

- Base: `main` at commit
  `fa7780cb12dd728932684af18d0587e9fd1c08d5`
  (`docs: record m222 preflight quote check (m222)`), read in this workspace at
  2026-12-20 05:48 PST. Node v24.22.1. `script` from util-linux 2.39.3.
- Scratch copy: `/tmp/m224-scratch/repo`, made with `git archive HEAD` from
  that commit, with `node_modules` symlinked from the workspace. The proof
  harness and its log live only in `/tmp/m224-scratch`; the repository checkout
  has no scratch file.
- Source hashes at the proof run (2026-12-20 05:51 to 05:52 PST, `sha256sum`):

| File | SHA-256 |
| --- | --- |
| `deploy/termux/finish-mainnet.sh` | `fc9f1b7472d20c050f9bfb6fdb6b628e44c09b76fa138b7b3220d4c16a45d6c1` |
| `scripts/finish-mainnet.ts` | `c7f6121bfa415341c614d81c698ed45907b3cee99a09bb737bad5fc4fed3e2bf` |
| `src/phone-finish.ts` | `3eb0ad7df1720ba8144cac27b17022aee01bd95297236444bb21ccfb1fd8b97a` |
| `src/hidden-input.ts` | `053a5cb4bc518ebe15ade6217b940d0119e458c745b6118d0621d65ca41d922f` |
| `src/config.ts` | `72327d85838c23011b2dc79e6ee45c9d013f881f1d7e08a4585095349ffe9a84` |
| `tests/hidden-prompt-refusal.test.ts` | `7287723a9e93e2b4aa97a4363415f8ca175ee8df5d28c1b1d273bb9c40e2b37c` |

## 2. Claim and method

Claim under test (m220 finding (a) and (d)): if the user types a bad key at the
hidden prompt, the script refuses and exits 1, and the bad key never shows up
in terminal output.

The harness ran the real files from the scratch copy: the real
`deploy/termux/finish-mainnet.sh` wrapper, the real `scripts/finish-mainnet.ts`
wiring, the real `src/phone-finish.ts` flow, the real `src/hidden-input.ts`
prompt and the real `src/config.ts` key parser. A local fake JSON-RPC server on
`127.0.0.1` answered chain reads with chain id 1, the real mainnet owner and
operator addresses, an operator balance of `6881669985099840` wei (above the
`5000000000000000` wei target, so the funding plan sends `0` wei), an owner
balance of `182879385719561` wei and gas price `20000000000` wei. It recorded
every `eth_sendRawTransaction` call. The environment was `LIVE=1`,
`TERMUX_VERSION=1`, `RPC_URL` pointing at that local server, and a fresh
temporary `HOME` and `XDG_CONFIG_HOME` with no saved secrets file. No
`PRIVATE_KEY`, `DEPLOY_KEY`, keystore or webhook variable was set.

The command ran under util-linux `script` to give the child a real
pseudo-terminal:

```text
script -qec "bash deploy/termux/finish-mainnet.sh" /dev/null
```

The harness read stdout and stderr, waited for the exact prompt label
`Operator private key (hidden; paste or type, then Enter): ` to appear, waited
250 ms (like a person typing after seeing the prompt, so raw mode is already
on), then wrote the fake value and a carriage return to the pty. It captured
every byte the terminal printed and the exit code. Source:
`/tmp/m224-scratch/proof.mjs` and `/tmp/m224-scratch/proof-out.txt`, run at
2026-12-20 05:51:30 PST.

## 3. Refusal case: malformed fake key

Fake value typed at the prompt: `0xnotakey123` (not a key; 12 characters).
Exit code: **1**. The exit code is 1.

Captured bytes that follow the prompt (raw JSON string from the harness):

```text
"\r\nfinish: operator key refused: PRIVATE_KEY must be a 32-byte hex string: 64 hex chars, with or without a 0x prefix. Nothing was sent and nothing was written.\r\n"
```

The same terminal output, from the prompt label to the end:

```text
Operator private key (hidden; paste or type, then Enter): 
finish: operator key refused: PRIVATE_KEY must be a 32-byte hex string: 64 hex chars, with or without a 0x prefix. Nothing was sent and nothing was written.
```

Between the prompt label and the newline there are zero characters. The fake
key never appears. The harness checked the entire captured stdout and stderr
with `output.includes("0xnotakey123")` and got `FAKE_KEY_IN_OUTPUT=false`.
No redaction was applied anywhere: the value is simply absent. Other harness
values from the same run: `PROMPT_SEEN=true`, `SENDS=0`. No secret file was
written (the flow returned before the write step) and the run exited before
any readiness or keeper step.

The lines printed before the prompt were the usual LIVE plan lines: mode LIVE
(will send at most 0.005 ETH and write the phone env), chain 1 OK, contract
`0xeD36Fb8eb38804bf3E9685aeEc9190E36BDeC0Fa` with 5 bytes of fake code OK,
owner `0xbdf5cC5F73e81E5BE2d495f04BAc1A864372407a` OK, operator
`0x7e0E77002DDb8482707086F9e3d97c8F9cd1350f` OK, balances, the zero-send
funding plan, `owner balance check — OK`, the four step lines and
`finish: saved operator key is missing; replacing it with a prompt.` They
contain no typed value.

## 4. Structurally valid fake key: FAKE-HEX-32

FAKE-HEX-32 is a `0x`-prefixed 32-byte hex value built at runtime inside the
scratch harness from a repeated hex pattern. It is not funded, is not a real
wallet key, and is never printed in this record, in the repository, in a log
or in chat. It is referred to only as FAKE-HEX-32.

- **Finish script run (same real hidden prompt, same fake RPC).** The harness
  typed FAKE-HEX-32 at `Operator private key (hidden; paste or type, then
  Enter): `. Exit code: **1**. Captured bytes that follow the prompt (raw JSON
  string):

  ```text
  "\r\nfinish: that key controls 0x1C5A77d9FA7eF466951B2F01F724BCa3A5820b63, not the operator 0x7e0E77002DDb8482707086F9e3d97c8F9cd1350f. Nothing was sent and nothing was written.\r\n"
  ```

  Harness values: `FAKE_HEX_32_IN_OUTPUT=false` (the value appears nowhere in
  the terminal output), `FORMAT_REFUSAL=false` (no 32-byte-format refusal),
  `ADDRESS_REFUSAL=true`, `SENDS=0`. This shows the hidden prompt and the real
  parser accepted FAKE-HEX-32 as a well-formed 32-byte key and derived its
  address; the script then refused it at the operator-address check because it
  is not the operator key. The value was never echoed or printed.

- **Acceptance probe with the real hidden reader and parser.** A scratch Node
  probe imported the real `readHiddenLine` from `src/hidden-input.ts` and the
  real `privateKeyFromEnv` from `src/config.ts`, ran on the same pty, and typed
  FAKE-HEX-32. Exit code: **0**. Complete captured output (raw JSON string):

  ```text
  "Probe private key (hidden): \r\nACCEPTED=true\r\nKEY_HEX_CHARS=64\r\nKEY_ADDRESS=0x1C5A77d9FA7eF466951B2F01F724BCa3A5820b63\r\n"
  ```

  `ACCEPTED=true` and `KEY_HEX_CHARS=64` show the parser accepted the value
  and returned a 32-byte key; `KEY_ADDRESS` is the address derived from it.
  `FAKE_HEX_32_IN_OUTPUT=false`: the value never appears in the output. The
  probe printed only the acceptance flag, the key length and the derived
  address.

Plain statement: the hidden-input path accepts FAKE-HEX-32 as a structurally
valid 32-byte key, and the finish script's parser accepts it too; the value
never appears in terminal output. The finish script then refuses it with exit
1 because it does not control the operator address.

## 5. Repo test and red then green proof

New test file: `tests/hidden-prompt-refusal.test.ts`.

- Test 1 (`exits 1, prints the refusal, and never shows the typed fake key`)
  builds a temporary fixture from the real `deploy/termux/finish-mainnet.sh`,
  `scripts/finish-mainnet.ts` and `src/`, starts a local fake JSON-RPC server,
  runs the real wrapper under `script` on a real pty, types `0xnotakey123`
  250 ms after the prompt appears, and asserts: the prompt appears, the exit
  code is 1, the exact refusal line is printed, the fake key is absent from
  the full terminal output, the refusal follows the prompt with no echo, no
  secret file exists and the fake RPC recorded 0 sends.
- Test 2 (`refuses the same malformed key in the shared parser and keeps it
  intact through the filter`) asserts `HiddenInputFilter` passes the typed
  fake value through and `privateKeyFromEnv` rejects it with the exact
  32-byte hex message.

Focused command, run in the cloud workspace (Node v24.22.1):

```text
node --import tsx --test tests/hidden-prompt-refusal.test.ts
```

Green before the break: 2 tests, 2 pass, 0 fail, exit 0.

### Red: refusal check broken

At 2026-12-20 05:52:28 PST, the shape check in `src/config.ts` line 396 was
temporarily changed from
`if (!/^[0-9a-fA-F]{64}$/.test(body)) {` to `if (false) {`. Broken sha256:
`97bfc35ee558fdd422bff2386a5cbe3e0bc3bf92b44e76110bf6c629bc99b5f5`
(not committed; the file was restored immediately). The focused run exited 1
with 2 tests, 0 pass, 2 fail. Source: `/tmp/m224-red.log`.

```text
▶ the hidden prompt refuses a malformed key on a real pseudo-terminal
  ✖ exits 1, prints the refusal, and never shows the typed fake key (1157.399886ms)
  ✖ refuses the same malformed key in the shared parser and keeps it intact through the filter (0.475982ms)
✖ the hidden prompt refuses a malformed key on a real pseudo-terminal (1159.318881ms)
ℹ tests 2
ℹ suites 1
ℹ pass 0
ℹ fail 2
ℹ cancelled 0
ℹ skipped 0
ℹ todo 0
ℹ duration_ms 1955.203734

✖ failing tests:

test at tests/hidden-prompt-refusal.test.ts:1:5911
✖ exits 1, prints the refusal, and never shows the typed fake key (1157.399886ms)
  AssertionError [ERR_ASSERTION]: the exact refusal line must be printed: finish: mode LIVE (will send at most 0.005 ETH and write the phone env)
  finish: chain 1 (Ethereum mainnet) — OK
  finish: contract 0xeD36Fb8eb38804bf3E9685aeEc9190E36BDeC0Fa — 5 bytes of code — OK
  finish: owner 0xbdf5cC5F73e81E5BE2d495f04BAc1A864372407a — OK
  finish: operator 0x7e0E77002DDb8482707086F9e3d97c8F9cd1350f — OK
  finish: owner balance 182879385719561 wei (0.000182879385719561 ETH) at 0xbdf5cC5F73e81E5BE2d495f04BAc1A864372407a
  finish: operator balance 6881669985099840 wei (0.00688166998509984 ETH) at 0x7e0E77002DDb8482707086F9e3d97c8F9cd1350f
  finish: owner needs 0 wei = 0 wei send + 0 wei gas (operator already holds 6881669985099840 wei, at or above the 5000000000000000 wei target; nothing will be sent)
  finish: funding plan: send 0 wei from owner to operator (at most 5000000000000000 wei)
  finish: owner balance check — OK
  finish: step 1 — operator key: require address 0x7e0E77002DDb8482707086F9e3d97c8F9cd1350f; reuse the saved key in /tmp/hidden-prompt-home-gdzahN/config/aave-keeper/secrets.env when valid, otherwise hidden prompt; write PRIVATE_KEY to /tmp/hidden-prompt-home-gdzahN/config/aave-keeper/secrets.env at mode 600; remove KEYSTORE_FILE, KEYSTORE_PASSWORD and KEYSTORE_PASSWORD_FILE.
  finish: step 2 — funding: send 0 wei from owner 0xbdf5cC5F73e81E5BE2d495f04BAc1A864372407a to operator 0x7e0E77002DDb8482707086F9e3d97c8F9cd1350f (target 0.005 ETH; at most 0.005 ETH).
  finish: step 3 — webhook: reuse the saved relay token and webhook URL in /tmp/hidden-prompt-home-gdzahN/config/aave-keeper/secrets.env when valid, otherwise hidden prompt; write KEEPER_WEBHOOK_URL and KEEPER_WEBHOOK_TOKEN to /tmp/hidden-prompt-home-gdzahN/config/aave-keeper/secrets.env at mode 600. The token value is never printed.
  finish: step 4 — readiness: run preflight, print each row, require PASS 40/40, then keeper live and verify status and live log.
  finish: saved operator key is missing; replacing it with a prompt.
  Operator private key (hidden; paste or type, then Enter): 
  finish: stopped: invalid private key, expected hex or 32 bytes, got string
  
      at TestContext.<anonymous> (/workspace/chats/20542283addc5115a412e2dc/tests/hidden-prompt-refusal.test.ts:203:14)
      at process.processTicksAndRejections (node:internal/process/task_queues:104:5)
      at async Test.run (node:internal/test_runner/test:1409:7)
      at async Promise.all (index 0)
      at async Suite.run (node:internal/test_runner/test:1905:7)
      at async startSubtestAfterBootstrap (node:internal/test_runner/harness:387:3) {
    generatedMessage: false,
    code: 'ERR_ASSERTION',
    actual: false,
    expected: true,
    operator: '==',
    diff: 'simple'
  }

test at tests/hidden-prompt-refusal.test.ts:1:7247
✖ refuses the same malformed key in the shared parser and keeps it intact through the filter (0.475982ms)
  AssertionError [ERR_ASSERTION]: Missing expected exception.
      at TestContext.<anonymous> (/workspace/chats/20542283addc5115a412e2dc/tests/hidden-prompt-refusal.test.ts:230:12)
      at Test.runInAsyncScope (node:async_hooks:227:14)
      at Test.run (node:internal/test_runner/test:1402:25)
      at Suite.processPendingSubtests (node:internal/test_runner/test:974:18)
      at Test.postRun (node:internal/test_runner/test:1542:19)
      at Test.run (node:internal/test_runner/test:1467:12)
      at process.processTicksAndRejections (node:internal/process/task_queues:104:5)
      at async Promise.all (index 0)
      at async Suite.run (node:internal/test_runner/test:1905:7)
      at async startSubtestAfterBootstrap (node:internal/test_runner/harness:387:3) {
    generatedMessage: false,
    code: 'ERR_ASSERTION',
    actual: undefined,
    expected: /PRIVATE_KEY must be a 32-byte hex string: 64 hex chars, with or without a 0x prefix/,
    operator: 'throws',
    diff: 'simple'
  }
```

The first failure shows the bad key went past the parser and reached a
lower-level `invalid private key` error instead of the fixed refusal line; the
second failure is the missing expected exception from `privateKeyFromEnv`.

### Restore and green

The exact before line was restored. `sha256sum src/config.ts` matched the
before hash `72327d85838c23011b2dc79e6ee45c9d013f881f1d7e08a4585095349ffe9a84`
after the restore. At 2026-12-20 05:52:30 PST the same focused command exited
0 with 2 tests, 2 pass, 0 fail. Source: `/tmp/m224-green.log`.

```text
▶ the hidden prompt refuses a malformed key on a real pseudo-terminal
  ✔ exits 1, prints the refusal, and never shows the typed fake key (1137.024742ms)
  ✔ refuses the same malformed key in the shared parser and keeps it intact through the filter (0.6299ms)
✔ the hidden prompt refuses a malformed key on a real pseudo-terminal (1138.58731ms)
ℹ tests 2
ℹ suites 1
ℹ pass 2
ℹ fail 0
ℹ cancelled 0
ℹ skipped 0
ℹ todo 0
ℹ duration_ms 1820.381719
```

## 6. Checks and files changed

Final files added or changed for m224: `tests/hidden-prompt-refusal.test.ts`
(new), `criticality.json` (one tier 3 test ledger entry for the new file, so
the inventory stays complete), `docs/CRITICALITY.md` (regenerated by
`node scripts/criticality-check.mjs --write`), this record, and its
`docs/INDEX.md` row. No production source or script is changed in the final
tree; `src/config.ts` is byte-for-byte the base file.

`node scripts/criticality-check.mjs` exited 0 at 2026-12-20 05:53 PST:
`criticality OK: inventory complete, evidence two-way, dependency law holds,
doc fresh`.

- `node scripts/docs-check.mjs` (the same check as `npm run check:docs`) exited 0
  at 2026-12-20 05:56:01 PST: `docs OK: 76 documents, links, anchors, fences,
  headings, phone commands, deploy rollbacks and npm scripts agree`.
- `node scripts/index-check.mjs` (the same check as `npm run check:index`) exited
  0 at 2026-12-20 05:56:01 PST: `docs index OK: 115 entry(ies) resolve, 38
  audit/profit doc(s) listed`.

## 7. Limits

- Offline proof only. No phone (Termux) run, no real key, no funded key and no
  mainnet transaction. The fake RPC was on `127.0.0.1` and recorded 0 sends in
  every case.
- The input was written 250 ms after the prompt appeared, like a person
  typing. Bytes written to the pty before the program switches raw mode on are
  echoed by the terminal driver; that window is before the prompt is ready for
  typing and is outside this claim.
- FAKE-HEX-32 is built at runtime in the scratch harness and is never written
  to the repository, this record, a log or chat. It is a throwaway patterned
  value, not a funded key.
- The repo test needs util-linux `script` to allocate the pseudo-terminal. It
  was present here at `/usr/bin/script` version 2.39.3.
- The refusal line is printed on stdout (the finisher's `console.log`), as the
  m220 review noted. Captured stdout and stderr were searched together.
