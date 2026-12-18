# Phone complete steps

[← docs map](INDEX.md)

The four steps to finish the mainnet keeper on the Android phone in Termux. Run
one line at a time, from the project folder. Each line starts with `cd` so a
wrong shell folder cannot break it. Never paste a key or token into chat, a file
in this tree, or a command line.

The readiness code and the finish code use two different money floors. The
readiness row `keeper funded` and the `keeper live` gate use the `MIN_SIGNER_ETH`
floor, which is `0.005` ETH by default (`signerFloorWei` in
`src/phone-command.ts`). The operator balance `0.00688166998509984` ETH is above
that floor, so loading the operator key in Step 1 clears all five failing
readiness rows and the readiness line becomes `PASS 40/40`. The `0.125` ETH
figure is the finish target (`FINISH_TARGET_WEI`, `125000000000000000` wei) that
the one-paste finish command funds and that one full send at the policy ceiling
(`2,500,000` gas at `50` gwei) can cost. Step 2 funds the operator to that
target from the owner, `21,000` gas times the gas price above `0.125` ETH for
the owner.

Open [phone-finish.html](phone-finish.html) for the same four steps as an offline
page with status boxes, expandable help and copy buttons.

## One-line finish command

`deploy/termux/finish-mainnet.sh` runs the checks and all four steps in one
paste. It is read-only unless `LIVE=1` is set; `DRY_RUN=1` forces read-only even
when both are set.

Check first (reads only, sends nothing, writes nothing):

```bash
cd "$HOME/aave-keeper-base" && git pull --ff-only && DRY_RUN=1 RPC_URL=https://ethereum-rpc.publicnode.com bash deploy/termux/finish-mainnet.sh
```

### What you should see today

Read-only dry run on 2026-12-18 at 02:17:41 UTC from
`https://ethereum-rpc.publicnode.com` (chain 1, block 26,654,194). No key,
password or token was set. The owner is short, so the script prints this output,
exits 1, and stops before any prompt, write or send. Gas price moves, so the gas
reserve and shortfall numbers can change. The format and the `finish: STOP —`
line stay the same.

```text
finish: mode DRY RUN (reads only; nothing is sent or written)
finish: chain 1 (Ethereum mainnet) — OK
finish: contract 0xeD36Fb8eb38804bf3E9685aeEc9190E36BDeC0Fa — 7678 bytes of code — OK
finish: owner 0xbdf5cC5F73e81E5BE2d495f04BAc1A864372407a — OK
finish: operator 0x7e0E77002DDb8482707086F9e3d97c8F9cd1350f — OK
finish: owner balance 182879385719561 wei (0.000182879385719561 ETH) at 0xbdf5cC5F73e81E5BE2d495f04BAc1A864372407a
finish: operator balance 6881669985099840 wei (0.00688166998509984 ETH) at 0x7e0E77002DDb8482707086F9e3d97c8F9cd1350f
finish: owner needs 125001141645344000 wei = 125000000000000000 wei target (0.125 ETH) + 1141645344000 wei gas reserve (21000 gas x 54364064 wei gas price)
finish: funding plan: send 118118330014900160 wei from owner to operator (at most 125000000000000000 wei)
finish: STOP — owner balance is short by 124818262259624439 wei: holds 182879385719561 wei, needs 125001141645344000 wei (125000000000000000 wei target + 1141645344000 wei gas). Fund 0xbdf5cC5F73e81E5BE2d495f04BAc1A864372407a first. Nothing was sent and nothing was written.
```

Finish the four steps (sends at most 0.125 ETH from the owner to the operator):

```bash
cd "$HOME/aave-keeper-base" && git pull --ff-only && LIVE=1 RPC_URL=https://ethereum-rpc.publicnode.com bash deploy/termux/finish-mainnet.sh
```

What it checks and refuses:

- Before any prompt, write or send it checks chain id 1, contract code at
  `0xeD36Fb8eb38804bf3E9685aeEc9190E36BDeC0Fa`, owner
  `0xbdf5cC5F73e81E5BE2d495f04BAc1A864372407a`, operator
  `0x7e0E77002DDb8482707086F9e3d97c8F9cd1350f`, and that the owner holds
  `0.125` ETH plus `21,000` gas times the RPC gas price in wei for gas. A short
  owner balance stops on a `finish: STOP —` line with the exact shortfall in wei
  before any prompt, write or send.
- Live mode asks for the operator key, then the relay keeper token, then the
  owner key (the saved owner keystore password, or the hidden owner key when no
  keystore exists) with echo off, all before it moves money. It sends only the
  shortfall from the owner to the operator to reach `0.125` ETH, at most
  `0.125` ETH; when the operator already holds `0.125` ETH it asks for no owner
  key and sends nothing.
- It then writes `PRIVATE_KEY` (removing old keeper keystore names) and the
  `KEEPER_WEBHOOK_URL` / `KEEPER_WEBHOOK_TOKEN` pair to
  `~/.config/aave-keeper/secrets.env` at mode 600. It never prints or logs a
  key, password or token, and puts none on a command line.
- It runs the readiness check, prints every row, refuses unless the line is
  `READINESS: PASS 40/40`, then runs `keeper live` and verifies `keeper status`
  shows `UP — pid <number>` and `READY — readiness PASS 40/40 and the operator
  is funded`, and the live log shows keeper starting in `"mode":"LIVE"`.
- Any failed check exits non-zero with a plain message and no further action.

## Read-only status command

The status command reads only. It signs nothing, sends nothing and writes no
file. Every value line names the source URL and the UTC time it was read. It
exits 0 when every read succeeds, even when the owner is short or readiness has
FAIL rows. Any failed read prints `FAILED — <reason>` and exits 1, never zero.
The shortfall uses the same shared funding helper as the finish command.

```bash
cd "$HOME/aave-keeper-base" && RPC_URL=https://ethereum-rpc.publicnode.com npm run status:mainnet
```

The readiness line runs the same read-only `scripts/preflight.ts` check as
`keeper status`. It prints the pass count, the fail count and each failing row
name. Both this command and `npm run gate:100` run preflight with the baked
mainnet env (`mainnetPreflightEnv`): chain 1, roles, dry run and the phone alert
channel, so `alert configuration` passes as it does under `keeper status`.

### Status sample today

Read-only status run on 2026-12-18 at 02:17:40–02:17:41 UTC, source
`https://ethereum-rpc.publicnode.com`, chain 1, block 26,654,194. No signer key
was loaded, so the five failing rows are the signer rows. It sent nothing, wrote
nothing and exited 0 because every read succeeded. Gas price moves, so the
target and shortfall numbers can change; the format stays the same. If a key for
another address is loaded (for example the old operator `0xB2B3…13A0`),
`roles configured` replaces `owner separated from keeper` in the five failing
rows.

```text
mainnet status: read-only — signs nothing, sends nothing, writes nothing. Every value line names its source URL and UTC read time.
chain id             : 1 (Ethereum mainnet) — source https://ethereum-rpc.publicnode.com — read 2026-12-18 02:17:40 UTC
block                : 26654194 — source https://ethereum-rpc.publicnode.com — read 2026-12-18 02:17:40 UTC
owner                : 0xbdf5cC5F73e81E5BE2d495f04BAc1A864372407a — source https://ethereum-rpc.publicnode.com — read 2026-12-18 02:17:40 UTC
owner balance        : 182879385719561 wei (0.000182879385719561 ETH at 0xbdf5cC5F73e81E5BE2d495f04BAc1A864372407a) — source https://ethereum-rpc.publicnode.com — read 2026-12-18 02:17:40 UTC
operator             : 0x7e0E77002DDb8482707086F9e3d97c8F9cd1350f — source https://ethereum-rpc.publicnode.com — read 2026-12-18 02:17:40 UTC
operator balance     : 6881669985099840 wei (0.00688166998509984 ETH at 0x7e0E77002DDb8482707086F9e3d97c8F9cd1350f) — source https://ethereum-rpc.publicnode.com — read 2026-12-18 02:17:40 UTC
operator nonce       : 2 — source https://ethereum-rpc.publicnode.com — read 2026-12-18 02:17:40 UTC
owner funding target : 125001141645344000 wei = 125000000000000000 wei target (0.125 ETH) + 1141645344000 wei gas reserve (21000 gas x 54364064 wei gas price) — source https://ethereum-rpc.publicnode.com — read 2026-12-18 02:17:40 UTC
owner shortfall      : 124818262259624439 wei (owner holds 182879385719561 wei; needs 125001141645344000 wei) — source https://ethereum-rpc.publicnode.com — read 2026-12-18 02:17:40 UTC
readiness            : FAIL 35/40 — pass 35, fail 5 — failing rows: signer key, keeper funded, signer is the contract operator, keeper authorised, owner separated from keeper — source https://ethereum-rpc.publicnode.com via scripts/preflight.ts — read 2026-12-18 02:17:41 UTC
```

## 100/100 gate command

The gate command reads only. It prints twelve gate lines as PASS or FAIL with
the exact value, source and UTC read time, then a summary count. It exits
non-zero if any line fails. A missing optional env value prints `NOT LOADED`
and is not a failure. It sends nothing, reads no key and writes no file.

```bash
cd "$HOME/aave-keeper-base" && RPC_URL=https://ethereum-rpc.publicnode.com npm run gate:100
```

The lines cover chain id, contract code, owner address, operator address,
signer check, operator balance against 0.125 ETH, readiness 40-check count with
each failing row named, full verify exit code, strict problems count, proof
header against proof rows, webhook env pair and the docs rollback section. Its
readiness line uses the same baked mainnet preflight env as `status:mainnet`, so
the alert channel passes there too.

The four manual steps below are the same work one step at a time.

## Step 1 — Load the operator key for 0x7e0E77002DDb8482707086F9e3d97c8F9cd1350f

The command reads the key with echo off, refuses any address other than the
on-chain operator, removes `KEYSTORE_FILE` and its password names from
`~/.config/aave-keeper/secrets.env`, and writes `PRIVATE_KEY` to that file at
mode 600. If `keeper status` reports two signing sources, comment out the old
`KEYSTORE_FILE` line in `$HOME/aave-keeper-base/.env` and run the command again.

```bash
cd "$HOME/aave-keeper-base" && node --import tsx --input-type=module -e "import { writeFileSync, readFileSync, existsSync, mkdirSync, chmodSync } from 'node:fs'; import { dirname } from 'node:path'; import { privateKeyFromEnv } from './src/config.ts'; import { privateKeyToAccount } from 'viem/accounts'; import { readHiddenLine } from './src/hidden-input.ts'; import { userSecretsPath } from './src/secrets.ts'; const raw = await readHiddenLine('Operator private key (hidden; paste or type, then Enter): '); const pk = privateKeyFromEnv(raw, 'PRIVATE_KEY'); if (pk === undefined) throw new Error('no key was typed; nothing was saved'); const a = privateKeyToAccount(pk).address; const target = '0x7e0E77002DDb8482707086F9e3d97c8F9cd1350f'; if (a.toLowerCase() === target.toLowerCase()) { const f = userSecretsPath(); mkdirSync(dirname(f), { recursive: true, mode: 0o700 }); let s = existsSync(f) ? readFileSync(f, 'utf8') : ''; const drop = ['PRIVATE_KEY=', 'KEYSTORE_FILE=', 'KEYSTORE_PASSWORD=', 'KEYSTORE_PASSWORD_FILE=']; s = s.split('\n').filter((l) => drop.every((p) => l.startsWith(p) === false)).join('\n'); s = s.trimEnd() + '\nPRIVATE_KEY=' + pk + '\n'; writeFileSync(f, s, { mode: 0o600 }); chmodSync(f, 0o600); console.log('saved PRIVATE_KEY for ' + a + ' to ' + f + ' (mode 600)'); } else { throw new Error('that key controls ' + a + ', not the operator ' + target + '; nothing was saved'); }"
```

Proof: run the status line below. The readiness `keeper funded` row uses the
`MIN_SIGNER_ETH` floor (`0.005` ETH by default). The operator balance
`0.00688166998509984` ETH (`6881669985099840` wei) is above that floor, so
loading this key clears all five failing rows (`signer key`, `keeper funded`,
`signer is the contract operator`, `keeper authorised`, `owner separated from
keeper`) and the readiness line must show `PASS 40/40`. The missing webhook
stays a warning, not one of the 40 rows. If the balance is below 0.005 ETH,
only `keeper funded` may remain failed. The rows `signer key`, `roles
configured`, `signer is the contract operator`, `keeper authorised` and
`owner separated from keeper` must pass.

```bash
cd "$HOME/aave-keeper-base" && keeper status
```

## Step 2 — Fund the operator to 0.125 ETH from owner 0xbdf5cC5F73e81E5BE2d495f04BAc1A864372407a

The command reads the operator balance and sends only the shortfall from the
owner to the operator to reach the `0.125` ETH target
(`125000000000000000` wei), at most `125000000000000000` wei. It uses the saved
owner keystore at `~/.config/aave-keeper/owner-keystore.json` and asks for its
password, or asks for the owner key with echo off when no keystore exists. It
refuses a wrong owner key and refuses when the owner cannot pay the amount plus
`21000` gas times the gas price. This `0.125` ETH target is the finish script
figure, not the readiness floor: readiness `keeper funded` and `keeper live` use
the `0.005` ETH floor, which the operator balance `6881669985099840` wei
(`0.00688166998509984` ETH) already meets.

At 2026-12-18 02:17:40 UTC the owner held `182879385719561` wei
(`0.000182879385719561` ETH) and the operator held `6881669985099840` wei, so
the shortfall to `0.125` ETH was `118118330014900160` wei. The owner needs
`125001141645344000` wei = `125000000000000000` wei target + `1141645344000` wei
gas reserve at `54364064` wei gas price, so the owner was short
`124818262259624439` wei. Send ETH to the owner address
`0xbdf5cC5F73e81E5BE2d495f04BAc1A864372407a` from an exchange or another wallet
first.

```bash
cd "$HOME/aave-keeper-base" && node --import tsx --input-type=module -e "import { readFileSync, existsSync } from 'node:fs'; import { createPublicClient, createWalletClient, formatEther, getAddress, http, parseEther } from 'viem'; import { mainnet } from 'viem/chains'; import { privateKeyToAccount } from 'viem/accounts'; import { privateKeyFromEnv } from './src/config.ts'; import { readHiddenLine } from './src/hidden-input.ts'; import { decryptKeystore } from './src/signer.ts'; import { ownerKeystorePath } from './src/phone-command.ts'; const owner = '0xbdf5cC5F73e81E5BE2d495f04BAc1A864372407a'; const operator = '0x7e0E77002DDb8482707086F9e3d97c8F9cd1350f'; const rpc = 'https://ethereum-rpc.publicnode.com'; const client = createPublicClient({ chain: mainnet, transport: http(rpc) }); const target = parseEther('0.125'); const before = await client.getBalance({ address: getAddress(operator) }); if (before >= target) { console.log('operator already holds ' + formatEther(before) + ' ETH at ' + operator + ' (target 0.125 ETH); nothing was sent'); } else { const amount = target - before; const file = ownerKeystorePath(); let key; if (existsSync(file)) { const password = (await readHiddenLine('Owner keystore password (hidden): ')).trim(); if (password === '') throw new Error('no password was typed; nothing was sent'); const k = decryptKeystore(readFileSync(file, 'utf8'), password); if (k.address.toLowerCase() === owner.toLowerCase()) key = k.privateKey; else throw new Error('that keystore controls ' + k.address + ', not the owner ' + owner + '; nothing was sent'); } else { const raw = await readHiddenLine('Owner private key (hidden; paste or type, then Enter): '); const pk = privateKeyFromEnv(raw, 'OWNER_KEY'); if (pk === undefined) throw new Error('no owner key was typed; nothing was sent'); const a = privateKeyToAccount(pk).address; if (a.toLowerCase() === owner.toLowerCase()) key = pk; else throw new Error('that key controls ' + a + ', not the owner ' + owner + '; nothing was sent'); } const ownerBefore = await client.getBalance({ address: getAddress(owner) }); const gasPrice = await client.getGasPrice(); const fee = gasPrice * 21000n; if (ownerBefore < amount + fee) throw new Error('owner ' + owner + ' holds ' + formatEther(ownerBefore) + ' ETH, short for ' + formatEther(amount) + ' ETH plus about ' + formatEther(fee) + ' ETH gas; nothing was sent'); const wallet = createWalletClient({ account: privateKeyToAccount(key), chain: mainnet, transport: http(rpc) }); const hash = await wallet.sendTransaction({ to: getAddress(operator), value: amount }); console.log('sent ' + formatEther(amount) + ' ETH from owner to operator; tx ' + hash); const receipt = await client.waitForTransactionReceipt({ hash }); if (receipt.status === 'success') { console.log('confirmed in block ' + receipt.blockNumber + '; operator balance now ' + formatEther(await client.getBalance({ address: getAddress(operator) })) + ' ETH'); } else { throw new Error('transaction ' + hash + ' reverted'); } }"
```

Proof: run the status line below. After the transfer the operator balance line
must show `0.125` ETH or more at `0x7e0E77002DDb8482707086F9e3d97c8F9cd1350f`,
and with Step 1 done the readiness line must show `PASS 40/40`.

```bash
cd "$HOME/aave-keeper-base" && keeper status
```

## Step 3 — Set KEEPER_WEBHOOK_URL and KEEPER_WEBHOOK_TOKEN

The command asks for the relay keeper token with echo off and writes both names
to `~/.config/aave-keeper/secrets.env` at mode 600, with
`KEEPER_WEBHOOK_URL=https://honeycomb-relay.chronos707.workers.dev/keeper`. It
never prints the token.

```bash
cd "$HOME/aave-keeper-base" && node --import tsx --input-type=module -e "import { writeFileSync, readFileSync, existsSync, mkdirSync, chmodSync } from 'node:fs'; import { dirname } from 'node:path'; import { readHiddenLine } from './src/hidden-input.ts'; import { userSecretsPath } from './src/secrets.ts'; const t = (await readHiddenLine('Relay keeper token (hidden; paste or type, then Enter): ')).trim(); if (t === '') throw new Error('no token was typed; nothing was saved'); const f = userSecretsPath(); mkdirSync(dirname(f), { recursive: true, mode: 0o700 }); let s = existsSync(f) ? readFileSync(f, 'utf8') : ''; const drop = ['KEEPER_WEBHOOK_URL=', 'KEEPER_WEBHOOK_TOKEN=']; s = s.split('\n').filter((l) => drop.every((p) => l.startsWith(p) === false)).join('\n'); s = s.trimEnd() + '\nKEEPER_WEBHOOK_URL=https://honeycomb-relay.chronos707.workers.dev/keeper\nKEEPER_WEBHOOK_TOKEN=' + t + '\n'; writeFileSync(f, s, { mode: 0o600 }); chmodSync(f, 0o600); console.log('saved KEEPER_WEBHOOK_URL and KEEPER_WEBHOOK_TOKEN to ' + f + ' (value not printed, mode 600)');"
```

Proof: run `keeper status`. The line `warning: keeper webhook` must be gone
from below the readiness line.

## Step 4 — Start the keeper in live mode

`keeper live` refuses unless the readiness line is `PASS 40/40` with no skip and
the operator holds at least the `0.005` ETH `MIN_SIGNER_ETH` floor. It does not
require the `0.125` ETH finish target. On success it starts the keeper with
`DRY_RUN=false`.

```bash
cd "$HOME/aave-keeper-base" && keeper live
```

Proof: `keeper status` must show `UP — pid <number>` on the `keeper process`
line and `READY — readiness PASS 40/40 and the operator is funded` on the
`live mode` line. The log from `keeper logs live` must contain `keeper starting`
with `"mode":"LIVE"`.

```bash
cd "$HOME/aave-keeper-base" && keeper logs live
```

## Fresh readiness snapshot

Read-only run on 2026-12-18 at 02:17:40–02:17:41 UTC, source
`https://ethereum-rpc.publicnode.com`, chain 1, block 26,654,194. No signer key
was loaded. No key was used to sign and nothing was sent.

`READINESS: FAIL 35/40 (policy a0ec54052d81)`

| Failing check | Detail |
| --- | --- |
| `signer key` | no signing source: set KEYSTORE_FILE + password (preferred) or PRIVATE_KEY |
| `keeper funded` | cannot check without a signer |
| `signer is the contract operator` | no signer |
| `keeper authorised` | no signer |
| `owner separated from keeper` | owner 0xbdf5cC5F73e81E5BE2d495f04BAc1A864372407a, keeper none |

Warning: `keeper webhook  KEEPER_WEBHOOK_URL or KEEPER_WEBHOOK_TOKEN is missing — alerts will not reach the phone`.

Other reads at the same block: contract `0xeD36Fb8eb38804bf3E9685aeEc9190E36BDeC0Fa`
with 7,678 bytes and `operator()` `0x7e0E77002DDb8482707086F9e3d97c8F9cd1350f`;
operator balance `6881669985099840` wei (`0.00688166998509984` ETH), above the
`0.005` ETH floor; owner balance `182879385719561` wei
(`0.000182879385719561` ETH); `keeper status` reports the missing webhook as a
warning only.

After Step 1 loads the key for `0x7e0E77002DDb8482707086F9e3d97c8F9cd1350f`, all
five rows pass and `keeper status` shows `PASS 40/40`; the webhook warning stays
until Step 3.
